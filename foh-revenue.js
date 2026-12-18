// ══════════════════════════════════════════════
//  foh-revenue.js — FOH Revenue module (slice 3 of the FOH file split)
//  Extracted verbatim from index.html (was lines ~4388-5016).
//  PURE relocation, zero renames. Functions stay GLOBAL so inline onclick
//  handlers keep working. Loaded AFTER the main inline <script> but BEFORE
//  foh-closing.js / foh-ops.js (they call revInit/revMoney). Uses sb,
//  state, renderMain from the main script (resolved at call time, post-load).
// ══════════════════════════════════════════════
// ══════════════════════════════════════════════
//  REVENUE MODULE — native rebuild of Daily Budget.xlsx
//  (Leader page · finance · authenticated-only)
// ══════════════════════════════════════════════
function revInit(){ if(!state.rev) state.rev={ rates:{}, daily:[], targets:{}, budgets:{}, proposals:{}, propSeq:0, loaded:false, loading:false, period:null, view:'month', tablesMissing:false }; return state.rev; }
// rev_daily grows one row per trading day. Page it so the 1000-row PostgREST cap
// can never silently drop rows — and because it's ordered ascending, an unpaged
// truncation would drop the NEWEST month (the one everyone looks at) first.
async function revFetchAllDaily(){
  var all=[], from=0, size=1000;
  for(;;){
    var r=await sb.from('rev_daily').select('*').order('service_date').range(from, from+size-1);
    if(r.error) return { data:null, error:r.error };
    var rows=r.data||[]; all=all.concat(rows);
    if(rows.length<size) break;   // last (short) page reached
    from+=size;
  }
  return { data:all, error:null };
}
// A missing table (module never set up) surfaces a distinct Postgres code —
// any other error (network, RLS, timeout) is a real fetch failure and must not
// be shown as "setup needed", or staff go looking for a setup problem that
// doesn't exist.
function revIsMissingTableError(e){ return !!e && (e.code==='42P01' || /does not exist/i.test(e.message||'')); }
// Schedules a retry like loadFohAccess does (timer kept on R.retryT, same way
// loadFohAccess keeps its own on state.accessRetryT). R.loading is left TRUE
// across the wait — renderRevenue()'s "if(!R.loading) loadRevenue()" guard
// would otherwise re-enter loadRevenue() on every render in the meantime,
// spamming both the network and the toast instead of waiting out the backoff.
function revScheduleRetry(R){
  clearTimeout(R.retryT);
  R.retryT=setTimeout(function(){ R.loading=false; loadRevenue(); }, 10000);
}
async function loadRevenue(){
  var R=revInit(); if(R.loading) return; R.loading=true;
  try{
    var res=await Promise.all([
      sb.from('rev_rates').select('*'),
      revFetchAllDaily(),
      sb.from('rev_targets').select('*'),
      // Monthly history. One row per MONTH, so 1000 rows is 83 years — this one
      // cannot silently truncate the way an unpaged daily read can.
      sb.from('rev_monthly').select('*')
    ]);
    var errs=[res[0].error,res[1].error,res[2].error].filter(Boolean);
    if(errs.length && !errs.every(revIsMissingTableError)){
      // Real failure, not a missing table — retry instead of parking on a
      // misleading "setup needed" screen.
      console.error('Revenue load error:', errs[0]);
      toast('Could not load Revenue data — retrying…', true);
      revScheduleRetry(R);
      if(state.currentTab==='revenue') renderMain();
      return;
    }
    R.tablesMissing = errs.length>0;
    R.rates={}; (res[0].data||[]).forEach(function(r){ R.rates[r.weekday]=r; });
    R.daily=res[1].data||[];
    R.targets={}; R.budgets={}; (res[2].data||[]).forEach(function(t){ R.targets[t.period]=Number(t.monthly_target)||0; if(t.monthly_budget!=null) R.budgets[t.period]=Number(t.monthly_budget); });
    // rev_monthly is OPTIONAL — its absence is not a broken module, just no history.
    // Deliberately kept out of tablesMissing so the whole Revenue tab does not fall
    // back to the setup screen on an app that shipped before rev-monthly-schema.sql ran.
    R.monthly={}; if(!res[3].error) (res[3].data||[]).forEach(function(m){ R.monthly[String(m.period).slice(0,7)]=m; });
    // Open on the month the venue is trading NOW (Dubai operational clock), not the last
    // month that has filed nights. On the 1st, before tonight's closing report exists, the
    // old rule reopened the month that had just ENDED and read as if the app were stuck.
    // The empty current month is not a blank screen: the full-month forecast projects from
    // the recent weekday run-rate and says so, and no night is flagged unfiled until it ends.
    // Fails safe: revNowPeriod() falls back to the latest month with data when RC is absent.
    if(!R.period) R.period=revNowPeriod();
    R.loaded=true;
    clearTimeout(R.retryT);
    R.loading=false;
  }catch(e){
    console.error('Revenue load error:', e);
    toast('Could not load Revenue data — retrying…', true);
    revScheduleRetry(R);
    if(state.currentTab==='revenue') renderMain();
    return;
  }
  if(state.currentTab==='revenue') renderMain();
}
// helpers
function revPeriodOf(d){ return String(d).slice(0,7); }
function revLatestPeriod(){ var R=revInit(); var ps=R.daily.map(function(d){return revPeriodOf(d.service_date);}); if(ps.length) return ps.sort().slice(-1)[0]; var n=new Date(); return n.getFullYear()+'-'+String(n.getMonth()+1).padStart(2,'0'); }
function revWeekday(ds){ return new Date(ds+'T12:00:00').toLocaleDateString('en-US',{weekday:'long'}); }
function revDailyMap(){ var m={}; revInit().daily.forEach(function(d){ m[String(d.service_date).slice(0,10)]=d; }); return m; }
// A weekday row carries its CURRENT pattern plus an optional next_* pattern that takes over from period next_from
// (Oct 2026: Sunday opens and the week is re-shaped). Earlier months keep reading the current pattern, so history never re-splits.
function revRateFor(ds){ var r=revInit().rates[revWeekday(ds)]; if(!r) return null; if(r.next_from && revPeriodOf(ds)>=r.next_from) return {cover_target:r.next_cover_target, avg_spend:r.next_avg_spend}; return r; }
function revRatesBudget(ds){ var r=revRateFor(ds); if(!r) return 0; return (Number(r.cover_target)||0)*(Number(r.avg_spend)||0); }
// A Sunday trades when the pattern in force for that month gives it a weight. DATA decides, not a hardcoded date.
function revSunOpen(ds){ return revWeekday(ds)==='Sunday' && revRatesBudget(ds)>0; }
// First Sunday of period p that trades, or null — used to size Sunday off Monday where Sunday has no history yet.
function revSunWeightRatio(p){ var dim=revDaysInMonth(p), sun=null, mon=null; for(var d=1; d<=dim&&(!sun||!mon); d++){ var ds=p+'-'+String(d).padStart(2,'0'), wd=revWeekday(ds); if(wd==='Sunday'&&!sun) sun=ds; if(wd==='Monday'&&!mon) mon=ds; } if(!sun||!mon||!revSunOpen(sun)) return 0; var m=revRatesBudget(mon); return m?revRatesBudget(sun)/m:0; }   // weekday pattern weight = cover_target × avg_spend
function revMonthlyBudget(p){ var R=revInit(); return (R.budgets&&R.budgets[p]!=null)?Number(R.budgets[p]):null; }
function revPatternTotal(p){ var dim=revDaysInMonth(p), s=0; for(var d=1; d<=dim; d++){ s+=revRatesBudget(p+'-'+String(d).padStart(2,'0')); } return s; }
// Auto daily budget: if a monthly budget is set, scale the weekday pattern to hit it exactly; else fall back to the rates pattern.
function revAutoBudget(ds){ var p=revPeriodOf(ds); var B=revMonthlyBudget(p); if(B==null) return revRatesBudget(ds); var tot=revPatternTotal(p); if(!tot) return 0; return B*revRatesBudget(ds)/tot; }
function revBudget(ds){ var row=revDailyMap()[ds]; if(row&&row.budget_override!=null) return Number(row.budget_override); return revAutoBudget(ds); }
function revDaysInMonth(p){ var a=p.split('-').map(Number); return new Date(a[0],a[1],0).getDate(); }
function revAddMonths(p,n){ var a=p.split('-').map(Number); var d=new Date(a[0],a[1]-1,1); d.setMonth(d.getMonth()+n); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'); }
function revPrevPeriod(p){ return revAddMonths(p,-1); }
function revMoney(n){ return 'AED '+Math.round(Number(n)||0).toLocaleString(); }
function revPct(n){ if(n===''||n==null||!isFinite(n)) return '—'; return (n>=0?'+':'')+(n*100).toFixed(1)+'%'; }
function revPctClass(n){ if(n===''||n==null||!isFinite(n)) return ''; return n>=0?'rev-pos':'rev-neg'; }
function revMonthLabel(p){ var a=p.split('-').map(Number); return new Date(a[0],a[1]-1,1).toLocaleDateString('en-GB',{month:'long',year:'numeric'}); }
function revYearOf(p){ return p.split('-')[0]; }
function revChg(c,prev){ return prev? (c-prev)/prev : ''; }
// Which month is "now" on the Dubai operational clock. Compared as YYYY-MM strings only —
// no Date arithmetic — so a device in another timezone can never shift the answer.
// Fails safe: no RC → fall back to the latest month that has data.
function revNowPeriod(){
  var t=(typeof RC!=='undefined'&&RC.dubaiBusinessDate)?RC.dubaiBusinessDate(new Date()):null;
  return t?t.slice(0,7):revLatestPeriod();
}
// 'closed'  — the month has ended: every night is due, so it is measured against its FULL budget.
// 'current' — still in service: measured against budget-to-date, which is the honest pace comparison.
// 'future'  — not started: nothing is due yet, so it never counts toward YTD.
function revMonthState(p){ var now=revNowPeriod(); return p<now?'closed':(p===now?'current':'future'); }
// The budget a month must be judged against. budgetToDate stops at the last FILED night
// (windowDay, set in revMonthData) — so a CLOSED month missing its final nights keeps all of
// its revenue but drops those nights' budget, and reads on-budget when it is actually short.
// Only the month still in service has a legitimate claim to budget-to-date.
function revBudgetBasis(m,st){ return st==='closed' ? m.budgetTotal : m.budgetToDate; }
// ── Monthly history (rev_monthly) ──
// Months before the app existed have no nightly detail — only the finance file's monthly
// total. They live one-row-per-month and are NEVER expanded into invented nights.
// rev_daily always wins: a month with real nights ignores its monthly row completely.
function revMonthlyRow(p){ var R=revInit(); return (R.monthly&&R.monthly[p])||null; }
function revIsClosedMonth(p){ var r=revMonthlyRow(p); return !!(r&&r.status==='closed'); }
// The one place that decides what a month IS. Everything downstream reads this, so the
// Year view, the Month view and the AI briefing can never disagree about a month.
//   'daily'   — real nights entered; the normal case, full detail
//   'monthly' — a finance total only, no nightly detail
//   'closed'  — the venue did not trade; NOT missing data
//   'future'  — not started
//   'hole'    — elapsed, and nothing at all is recorded. This is the one that must shout.
function revMonthKind(p){
  var m=revMonthData(p);
  if(m.tradingDays>0) return 'daily';
  var r=revMonthlyRow(p);
  if(r&&r.status==='closed') return 'closed';
  if(r&&r.net_actual!=null) return 'monthly';
  return revMonthState(p)==='future' ? 'future' : 'hole';
}
// Food/Beverage/Tobacco ACTUALLY ENTERED for a month with nights. Never the estimated
// 48/51/1 mix (revFnbSplit) — an estimate must not sit in a table of finance figures.
// Returns null when no night has a split entered.
function revFnbEntered(p){
  var map=revDailyMap(), dim=revDaysInMonth(p), o={food:0,bev:0,tob:0}, any=false;
  for(var d=1; d<=dim; d++){
    var row=map[p+'-'+String(d).padStart(2,'0')]; if(!row) continue;
    if(row.food_net!=null||row.bev_net!=null||row.tobacco_net!=null){
      any=true; o.food+=Number(row.food_net||0); o.bev+=Number(row.bev_net||0); o.tob+=Number(row.tobacco_net||0);
    }
  }
  return any?o:null;
}
// One row of the Year table, whatever the month's kind. net is the figure to trust;
// budget is null unless a REAL monthly budget was set for that period — the weekday rates
// pattern describes today's trading, so applying it to 2019 would invent a benchmark.
function revYearRow(p){
  var kind=revMonthKind(p), m=revMonthData(p), st=revMonthState(p);
  if(kind==='daily'){
    return {kind:kind, net:m.mtdNet, budget:revBudgetBasis(m,st), toDate:(st==='current'),
            days:m.tradingDays, fnb:revFnbEntered(p), source:null};
  }
  if(kind==='monthly'||kind==='closed'){
    var r=revMonthlyRow(p), mb=revMonthlyBudget(p);
    // trading_days is only ever a KNOWN count (Jan 2026 = the single reopening night).
    // Null stays null — it is never inferred from the calendar, and never used to derive
    // a per-night average from a monthly total.
    return {kind:kind, net:Number(r.net_actual)||0, budget:mb, toDate:false,
            days:(r.trading_days!=null?Number(r.trading_days):null),
            fnb:(r.food_net!=null||r.bev_net!=null)?{food:Number(r.food_net||0),bev:Number(r.bev_net||0),tob:Number(r.tobacco_net||0)}:null,
            source:r.source||null, note:r.note||null};
  }
  return {kind:kind, net:null, budget:null, toDate:false, days:null, fnb:null, source:null, note:null};
}

function revMonthData(p){
  var R=revInit(), map=revDailyMap(), dim=revDaysInMonth(p), days=[];
  var mtdNet=0, budgetTotal=0, coversAct=0, tradingDays=0, windowDay=0;
  for(var d=1; d<=dim; d++){
    var ds=p+'-'+String(d).padStart(2,'0'); var wd=revWeekday(ds); var closed=(wd==='Sunday' && !revSunOpen(ds));
    var row=map[ds]||null; var budget=revBudget(ds);
    var net=(row&&row.net_actual!=null)?Number(row.net_actual):null;
    var rc=(row&&row.rest_covers_actual!=null)?Number(row.rest_covers_actual):null;
    var lc=(row&&row.lounge_covers_actual!=null)?Number(row.lounge_covers_actual):null;
    var tot=(rc!=null||lc!=null)?((rc||0)+(lc||0)):null;
    budgetTotal+=budget;   // budget is 0 for closed Sundays unless an override is set
    if(net!=null){ mtdNet+=net; tradingDays++; windowDay=d; if(tot!=null) coversAct+=tot; }
    days.push({d:d,date:ds,weekday:wd,closed:closed,budget:budget,net:net,restCov:rc,lounCov:lc,totalCov:tot,vsBudget:net!=null?net-budget:null,avgCover:(net!=null&&tot)?net/tot:null});
  }
  var budgetToDate=0; days.forEach(function(x){ if(x.d<=windowDay) budgetToDate+=x.budget; });
  return {period:p,days:days,mtdNet:mtdNet,budgetTotal:budgetTotal,budgetToDate:budgetToDate,coversAct:coversAct,tradingDays:tradingDays,windowDay:windowDay};
}
// What each remaining night must take for the month to land on its budget. The gap
// (month budget - net so far) is spread over the nights still to come IN PROPORTION TO THEIR
// OWN BUDGET, so the weekday pattern holds: a Saturday carries five times a Monday.
// Only the month in service gets this - a closed month has no nights left, a future one no gap.
// Remaining = tonight onward (Dubai operational night), not yet filed, with a budget. A night
// that has already ended unfiled gets no figure: revUnfiledBanner chases it, and the gap
// recalculates once it is filed. Display-only: the stored budget is never touched.
function revRequired(p,m){
  if(revMonthState(p)!=='current' || !m.budgetTotal) return null;
  var todayIso=(typeof RC!=='undefined'&&RC.dubaiBusinessDate)?RC.dubaiBusinessDate(new Date()):null;
  var fromDay=(todayIso&&todayIso.slice(0,7)===p)?Number(todayIso.slice(8,10)):m.windowDay+1;
  var rem=m.days.filter(function(x){ return x.d>=fromDay && x.net==null && x.budget>0; });
  if(!rem.length) return null;
  var remBudget=0; rem.forEach(function(x){ remBudget+=x.budget; });
  var gap=m.budgetTotal-m.mtdNet, f=gap/remBudget, byDay={};
  rem.forEach(function(x){ byDay[x.d]=gap>0?x.budget*f:0; });
  return {gap:gap,nights:rem.length,remBudget:remBudget,factor:f,byDay:byDay,met:gap<=0};
}
function revRequiredBanner(q,m){
  if(!q) return '';
  var box='border-radius:6px;padding:10px 14px;margin:0 0 12px;font-size:13px;line-height:1.5;';
  if(q.met) return '<div style="'+box+'background:rgba(41,110,72,.08);border:1px solid rgba(41,110,72,.35);color:#296E48">'
    +'&#10003; <b>Month budget reached</b> &mdash; '+revMoney(-q.gap)+' over '+revMoney(m.budgetTotal)+', with '+q.nights+' trading night'+(q.nights>1?'s':'')+' still to come.</div>';
  var pct=Math.round((q.factor-1)*100);
  var pctTxt=(pct>=0?'+':'&minus;')+Math.abs(pct)+'% on plan';
  return '<div style="'+box+'background:rgba(107,31,42,.06);border:1px solid rgba(107,31,42,.30);color:var(--vino,#6B1F2A)">'
    +'<b>'+revMoney(q.gap)+' still needed</b> for the '+revMoney(m.budgetTotal)+' month budget &middot; '
    +q.nights+' trading night'+(q.nights>1?'s':'')+' left &middot; <b>each remaining night needs '+pctTxt+'</b>'
    +' (see <b>Required</b> below).</div>';
}
// Trading nights in this month that have ALREADY ENDED but have no revenue entered.
// An unfiled night silently drops out of MTD while its budget still counts, so the
// month reads "behind" when it isn't — a silent, misleading gap. This NEVER alters a
// stored figure; it only surfaces the gap so the number is either complete or says it isn't.
// "Ended" is measured against the Dubai operational night (RC), not the device clock, and
// tonight (still in service) is never counted as missing. Fails safe: no RC → flag nothing.
function revUnfiledNights(p){
  var map=revDailyMap(), dim=revDaysInMonth(p);
  var todayIso=(typeof RC!=='undefined'&&RC.dubaiBusinessDate)?RC.dubaiBusinessDate(new Date()):null;
  if(!todayIso) return [];
  var curP=todayIso.slice(0,7), lastDay;
  if(p===curP) lastDay=Number(todayIso.slice(8,10))-1;   // this month — tonight isn't closed yet
  else if(p<curP) lastDay=dim;                           // a past month — every night should be in
  else return [];                                        // future month — nothing due yet
  var out=[];
  for(var d=1; d<=Math.min(lastDay,dim); d++){
    var ds=p+'-'+String(d).padStart(2,'0');
    var row=map[ds];
    // Sundays are normally closed, so an empty Sunday is expected, not missing. But a Sunday
    // someone gave a budget to was PLANNED to trade (a buyout) — if it has no revenue that is
    // a real gap, and it is chased like any other night. A Sunday that traded with no budget
    // set and no row entered leaves NO signal anywhere in the data, so this cannot claim to
    // catch every unfiled Sunday — only the ones that were planned.
    var plannedSun=(row && row.budget_override!=null && Number(row.budget_override)>0);
    if(revWeekday(ds)==='Sunday' && !revSunOpen(ds) && !plannedSun) continue;
    if(!row || row.net_actual==null) out.push(d);
  }
  return out;
}
// Plain-language banner naming the missing nights (empty string when nothing is missing,
// so it is safe to drop straight into the render output).
// withMonth names the month in the banner — the Year view stacks one of these per month, so
// without it you cannot tell which month the nights belong to. The Month view omits it.
function revUnfiledBanner(p, withMonth){
  var u=revUnfiledNights(p); if(!u.length) return '';
  var names=u.slice(0,6).map(function(d){ return revWeekday(p+'-'+String(d).padStart(2,'0')).slice(0,3)+' '+d; });
  var extra=u.length>6?(' +'+(u.length-6)+' more'):'', n=u.length;
  var who=withMonth?(revMonthLabel(p).split(' ')[0]+': '):'';
  // A month that has ended is missing from its TOTAL, not from a month-to-date.
  var what=(revMonthState(p)==='closed')?'the month total is':'month-to-date is';
  return '<div style="background:rgba(179,64,47,.08);border:1px solid rgba(179,64,47,.35);color:#AB3D2D;border-radius:6px;padding:10px 14px;margin:0 0 12px;font-size:13px;line-height:1.5">'
    +'&#9888; <b>'+who+n+' trading night'+(n>1?'s':'')+' not yet filed</b> ('+names.join(', ')+extra+') &mdash; '+what+' incomplete until '+(n>1?'those closing reports are':'that closing report is')+' added.</div>';
}
// Nights that booked revenue against a ZERO budget — in practice a Sunday buyout, because
// rev_rates seeds Sunday at avg_spend 0 x cover_target 0 so Sundays carry no budget at all.
// The revenue is real and stays in the month untouched; the problem is that vs-budget compares
// it against nothing, so the month reads better than like-for-like. This alters no figure —
// it names the distortion and sizes it.
function revNoBudgetNights(p){
  var m=revMonthData(p), out=[];
  m.days.forEach(function(x){ if(x.net!=null && x.net>0 && !x.budget) out.push(x); });
  return out;
}
function revNoBudgetBanner(p){
  var nb=revNoBudgetNights(p); if(!nb.length) return '';
  var m=revMonthData(p), net=0; nb.forEach(function(x){ net+=x.net; });
  var names=nb.map(function(x){ return x.weekday.slice(0,3)+' '+x.d; }), n=nb.length;
  // Flattery in percentage points = the un-budgeted net as a share of the month's budget:
  // vs-budget with these nights minus vs-budget without them reduces to exactly this.
  var pts=m.budgetTotal?(net/m.budgetTotal*100):0;
  return '<div style="background:rgba(201,168,76,.10);border:1px solid rgba(201,168,76,.45);color:#775E1B;border-radius:6px;padding:10px 14px;margin:0 0 12px;font-size:13px;line-height:1.5">'
    +'&#9888; <b>'+n+' night'+(n>1?'s':'')+' traded with no budget</b> ('+names.join(', ')+') &mdash; '+revMoney(net)+' of net measured against AED 0.'
    +(m.budgetTotal?' The month reads '+pts.toFixed(1)+' points better than a like-for-like comparison.':'')
    +' Sundays carry no budget because they are normally closed &mdash; open the night and set its budget to compare fairly.</div>';
}
function revAreaMTD(p){
  var map=revDailyMap(), dim=revDaysInMonth(p);
  var o={restNet:0,restCov:0,lounNet:0,lounCov:0,totNet:0,totCov:0,rlNet:0,rlCov:0,rdNet:0,rdCov:0,llNet:0,llCov:0,ldNet:0,ldCov:0};
  for(var d=1; d<=dim; d++){ var ds=p+'-'+String(d).padStart(2,'0'); var row=map[ds];
    if(row&&row.net_actual!=null){
      o.restNet+=Number(row.rest_net||0); o.restCov+=Number(row.rest_covers_actual||0);
      o.lounNet+=Number(row.lounge_net||0); o.lounCov+=Number(row.lounge_covers_actual||0);
      o.totNet+=Number(row.net_actual||0); o.totCov+=(Number(row.rest_covers_actual||0)+Number(row.lounge_covers_actual||0));
      // Same convention as the day editor (revEditDay): if a day has no Lunch/Dinner split,
      // treat its area totals as Dinner (lunch is closed) so the daypart MTD covers ALL traded days.
      var hasDP=(row.rest_lunch_net!=null||row.rest_dinner_net!=null||row.lounge_lunch_net!=null||row.lounge_dinner_net!=null||row.rest_dinner_covers!=null||row.lounge_dinner_covers!=null);
      if(hasDP){
        o.rlNet+=Number(row.rest_lunch_net||0); o.rlCov+=Number(row.rest_lunch_covers||0);
        o.rdNet+=Number(row.rest_dinner_net||0); o.rdCov+=Number(row.rest_dinner_covers||0);
        o.llNet+=Number(row.lounge_lunch_net||0); o.llCov+=Number(row.lounge_lunch_covers||0);
        o.ldNet+=Number(row.lounge_dinner_net||0); o.ldCov+=Number(row.lounge_dinner_covers||0);
      } else {
        o.rdNet+=Number(row.rest_net||0); o.rdCov+=Number(row.rest_covers_actual||0);
        o.ldNet+=Number(row.lounge_net||0); o.ldCov+=Number(row.lounge_covers_actual||0);
      }
    } }
  return o;
}
function revWindowSum(p, W){
  var map=revDailyMap(), dim=revDaysInMonth(p);
  var o={net:0,covers:0,tdays:0,restNet:0,restCov:0,lounNet:0,lounCov:0};
  for(var d=1; d<=Math.min(W,dim); d++){
    var ds=p+'-'+String(d).padStart(2,'0'); var row=map[ds];
    if(row&&row.net_actual!=null){ o.net+=Number(row.net_actual); o.tdays++; o.covers+=(Number(row.rest_covers_actual||0)+Number(row.lounge_covers_actual||0)); o.restNet+=Number(row.rest_net||0); o.restCov+=Number(row.rest_covers_actual||0); o.lounNet+=Number(row.lounge_net||0); o.lounCov+=Number(row.lounge_covers_actual||0); }
  }
  return o;
}
function revWeekdayAvgs(p){
  var map=revDailyMap(), dim=revDaysInMonth(p), acc={};
  for(var d=1; d<=dim; d++){ var ds=p+'-'+String(d).padStart(2,'0'); var row=map[ds]; if(row&&row.net_actual!=null){ var wd=revWeekday(ds); (acc[wd]=acc[wd]||[]).push(Number(row.net_actual)); } }
  var out={}; Object.keys(acc).forEach(function(wd){ var a=acc[wd]; out[wd]=a.reduce(function(x,y){return x+y;},0)/a.length; }); return out;
}
function revReview(p){
  var cur=revMonthData(p), W=cur.windowDay||0, prevP=revPrevPeriod(p);
  var cW=revWindowSum(p,W), pW=revWindowSum(prevP,W);
  var cAvg=revWeekdayAvgs(p), pAvg=revWeekdayAvgs(prevP);
  // Projection rate per weekday: use THIS month's average where we already have a
  // real sample for that weekday; otherwise fall back to the recent ~10-week run-rate
  // (same source the Forecast tab uses). Without this, weekdays this month hasn't
  // logged yet project as 0 — collapsing the full-month forecast early in every month.
  var fcW=revFcWeekdayAvgs(p), fcAvg=fcW.avg;
  function projRate(wd){ return (cAvg[wd]!=null)?cAvg[wd]:(fcAvg[wd]||0); }
  // usedWindow: at least one remaining night is priced off the pre-period window rather than
  // this month's own trading. That is what the basis line under the forecast must say out loud —
  // a forecast built from May–July nights must never read as if this month produced it.
  var dim=revDaysInMonth(p), proj=0, remaining=0, usedWindow=false;
  for(var d=W+1; d<=dim; d++){ var wd=revWeekday(p+'-'+String(d).padStart(2,'0')); if(wd==='Sunday' && !revSunOpen(p+'-'+String(d).padStart(2,'0'))) continue; if(cAvg[wd]==null) usedWindow=true; proj+=projRate(wd); remaining++; }
  var forecast=cur.mtdNet+proj;
  function ac(o){ return o.tdays?o.net/o.tdays:0; }
  return {
    period:p, prevPeriod:prevP, windowDay:W,
    net:{cur:cW.net,prev:pW.net,chg:revChg(cW.net,pW.net)},
    tradingDays:{cur:cW.tdays,prev:pW.tdays},
    avgDay:{cur:ac(cW),prev:ac(pW),chg:revChg(ac(cW),ac(pW))},
    covers:{cur:cW.covers,prev:pW.covers,chg:revChg(cW.covers,pW.covers)},
    spendCover:{cur:cW.covers?cW.net/cW.covers:0,prev:pW.covers?pW.net/pW.covers:0,chg:revChg(cW.covers?cW.net/cW.covers:0,pW.covers?pW.net/pW.covers:0)},
    venueRest:{cur:cW.restCov?cW.restNet/cW.restCov:0,prev:pW.restCov?pW.restNet/pW.restCov:0,chg:revChg(cW.restCov?cW.restNet/cW.restCov:0,pW.restCov?pW.restNet/pW.restCov:0)},
    venueLoun:{cur:cW.lounCov?cW.lounNet/cW.lounCov:0,prev:pW.lounCov?pW.lounNet/pW.lounCov:0,chg:revChg(cW.lounCov?cW.lounNet/cW.lounCov:0,pW.lounCov?pW.lounNet/pW.lounCov:0)},
    weekdays:['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'].map(function(wd){ return {wd:wd,cur:cAvg[wd]||0,prev:pAvg[wd]||0,chg:revChg(cAvg[wd]||0,pAvg[wd]||0),proj:projRate(wd)}; }),
    mtd:cur.mtdNet, projected:proj, remaining:remaining, forecast:forecast,
    window:fcW, usedWindow:usedWindow,
    budgetTotal:cur.budgetTotal, vsBudget:forecast-cur.budgetTotal, vsBudgetPct:cur.budgetTotal?(forecast-cur.budgetTotal)/cur.budgetTotal:''
  };
}
// ── Where the forecast comes from, in plain words ──
// The forecast is mostly PAST trading until a month is well under way, and a number whose
// source isn't stated gets read as fact. These two helpers are the single wording for it —
// the month card, the projection block, the printed report and the AI briefing all call them,
// so the figure can never be described one way on screen and another way in an email.
function revShortDate(ds){ return new Date(ds+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short'}); }
function revFcWindowSpan(rv){ var w=(rv&&rv.window)||{}; return (w.from&&w.to)?revShortDate(w.from)+' – '+revShortDate(w.to):''; }
function revForecastBasis(rv){
  var span=revFcWindowSpan(rv), filed=(rv.tradingDays&&rv.tradingDays.cur)||0;
  if(!rv.remaining) return filed?('Final — all '+filed+' night'+(filed>1?'s':'')+' filed'):'';   // month complete: nothing is projected
  if(!filed) return span?('Based on trading '+span):'';                                          // no actuals yet: 100% past trading
  return filed+' night'+(filed>1?'s':'')+' so far + '
       + (rv.usedWindow&&span ? 'trading '+span : rv.remaining+' projected from this month');
}
function revProjRateLabel(rv){
  var span=revFcWindowSpan(rv);
  return (rv.usedWindow&&span)?('weekday run-rate from trading '+span):'this month\'s weekday run-rate';
}

// ══════════════════════════════════════════════
//  SCENARIO ENGINE — deterministic what-if math (the AI never computes; it only
//  parameterises this and narrates the result). Mirrors revBudget() exactly,
//  with a per-weekday multiplier on the rates pattern, so all budget modes
//  (override / monthly-budget distribution / rates pattern) stay correct.
// ══════════════════════════════════════════════
function revScenarioBudget(p, mul){
  var map=revDailyMap(), dim=revDaysInMonth(p), B=revMonthlyBudget(p);
  function w(ds){ return revRatesBudget(ds)*mul(revWeekday(ds)); }   // scenario pattern weight
  var totW=0,d,ds; for(d=1; d<=dim; d++){ totW+=w(p+'-'+String(d).padStart(2,'0')); }
  var sum=0;
  for(d=1; d<=dim; d++){
    ds=p+'-'+String(d).padStart(2,'0'); var row=map[ds];
    if(row&&row.budget_override!=null){ sum+=Number(row.budget_override); continue; }  // fixed manual day
    if(B!=null){ sum += totW? B*w(ds)/totW : 0; continue; }                              // monthly-budget distribution
    sum += w(ds);                                                                         // rates pattern
  }
  return sum;
}
// params: { metric:'avg_spend'|'covers', changePct:Number, scope:'all'|<Weekday>, period? }
function revScenario(params){
  var R=revInit(), p=(params&&params.period)||R.period;
  var pct=Number(params&&params.changePct)||0, f=1+pct/100;
  var scope=(params&&params.scope)||'all';
  var metric=(params&&params.metric)||'avg_spend';
  function mul(wd){ return (scope==='all'||scope===wd)?f:1; }
  var baseBudget=revScenarioBudget(p, function(){return 1;});
  var scenBudget=revScenarioBudget(p, mul);
  var rv=revReview(p);
  // Forecast: actuals already booked (MTD) are history and never change. The change
  // re-rates only the REMAINING days' projected revenue (covers× or spend× both scale revenue linearly).
  var projScen;
  if(scope==='all'){ projScen=rv.projected*f; }
  else {
    var dim=revDaysInMonth(p), add=0, wAvg=(rv.weekdays.filter(function(x){return x.wd===scope;})[0]||{proj:0}).proj;
    for(var d=rv.windowDay+1; d<=dim; d++){ if(revWeekday(p+'-'+String(d).padStart(2,'0'))===scope) add += wAvg*(f-1); }
    projScen=rv.projected+add;
  }
  var scenForecast=rv.mtd+projScen;
  var target=(R.targets&&R.targets[p])||0;   // monthly target (rev_targets) — the fixed benchmark
  // ALL derived figures pre-computed here so the model never subtracts: gap to target (base & scenario), abs + %.
  var gap={ target:target,
    baseToTarget:rv.forecast-target, scenarioToTarget:scenForecast-target,
    baseToTargetPct: target?(rv.forecast-target)/target:0, scenarioToTargetPct: target?(scenForecast-target)/target:0 };
  return {
    period:p, periodLabel:revMonthLabel(p), metric:metric, changePct:pct, scope:scope,
    budget:{ base:baseBudget, scenario:scenBudget, deltaAbs:scenBudget-baseBudget, deltaPct: baseBudget?(scenBudget-baseBudget)/baseBudget:0 },
    forecast:{ base:rv.forecast, scenario:scenForecast, deltaAbs:scenForecast-rv.forecast, deltaPct: rv.forecast?(scenForecast-rv.forecast)/rv.forecast:0,
               mtd:rv.mtd, projectedBase:rv.projected, projectedScenario:projScen,
               basis:'Booked actuals (MTD '+Math.round(rv.mtd)+') unchanged; only the '+(scope==='all'?'remaining-day':scope+' remaining-day')+' projection is re-rated.' },
    gap:gap
  };
}

// ── Navigation ──
function revSetPeriod(p){ revInit().period=p; renderMain(); }
function revStep(n){ var R=revInit(); revSetPeriod(revAddMonths(R.period,n)); }
function revAddMonth(){ var R=revInit(); R.period=revAddMonths(revLatestPeriod(),1); renderMain(); }
function revSetView(v){ revInit().view=v; renderMain(); }
// Set the monthly budget for the current period (empty = clear → back to rates pattern). Distributes across days by weekday pattern.
async function revSaveMonthlyBudget(){
  var R=revInit(), p=R.period, v=revNum('rev-monthly-budget');
  var had=(p in R.budgets), prev=R.budgets[p];   // snapshot for revert on failure
  if(v!=null) R.budgets[p]=v; else delete R.budgets[p];
  renderMain();
  var res=await sb.from('rev_targets').upsert({period:p, monthly_budget:v},{onConflict:'period'});
  if(res.error){
    if(had) R.budgets[p]=prev; else delete R.budgets[p];   // put the budget back so the screen never shows an unsaved figure as real
    renderMain();
    console.error('rev monthly budget',res.error);
    alert('Could not save monthly budget — NOT stored (reverted on screen): '+res.error.message+(res.error.code==='PGRST204'?'\n\nRun revenue-monthly-budget.sql in Supabase first.':''));
  }
  else { if(typeof toast==='function') toast('Saved ✓'); }
}

// Set the monthly TARGET for the period on screen. The Forecast tab has a target box too, but it
// is clamped to the month AFTER the current one (revFcFirstPeriod), so the month actually being
// traded could not be corrected anywhere in the app - a stale target just sat on the card. The
// budget box beside this one never had that clamp; the asymmetry was accidental. Empty clears it.
async function revSaveMonthlyTarget(){
  var R=revInit(), p=R.period, v=revNum('rev-monthly-target');
  var had=(p in R.targets), prev=R.targets[p];   // snapshot for revert on failure
  if(v!=null) R.targets[p]=v; else delete R.targets[p];
  renderMain();
  var res=await sb.from('rev_targets').upsert({period:p, monthly_target:v},{onConflict:'period'});
  if(res.error){
    if(had) R.targets[p]=prev; else delete R.targets[p];   // never leave an unsaved figure looking real
    renderMain();
    console.error('rev monthly target',res.error);
    alert('Could not save monthly target — NOT stored (reverted on screen): '+res.error.message);
  }
  else { if(typeof toast==='function') toast('Saved ✓'); }
}

// ── Edit a day (Restaurant/Lounge x Lunch/Dinner) ──
function revNum(id){ var el=document.getElementById(id); if(!el) return null; var v=el.value.trim(); if(v==='') return null; v=Number(v.replace(/[^0-9.\-]/g,'')); return isFinite(v)?v:null; }
function revEditDay(ds){
  var map=revDailyMap(); var row=map[ds]||{};
  document.getElementById('rev-edit-date').value=ds;
  document.getElementById('rev-edit-title').textContent=new Date(ds+'T12:00:00').toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  var defB=revAutoBudget(ds);
  document.getElementById('rev-edit-budget').value=(row.budget_override!=null?row.budget_override:(defB?Math.round(defB):''));
  var defEl=document.getElementById('rev-edit-budget-def'); if(defEl) defEl.textContent='default '+revMoney(defB)+(defB===0?' (closed)':'');
  function setv(id,v){ document.getElementById(id).value=(v!=null?v:''); }
  var hasDaypart=(row.rest_lunch_net!=null||row.rest_dinner_net!=null||row.lounge_lunch_net!=null||row.lounge_dinner_net!=null||row.rest_dinner_covers!=null||row.lounge_dinner_covers!=null);
  if(hasDaypart){
    setv('rev-rl-net',row.rest_lunch_net); setv('rev-rl-cov',row.rest_lunch_covers);
    setv('rev-rd-net',row.rest_dinner_net); setv('rev-rd-cov',row.rest_dinner_covers);
    setv('rev-ll-net',row.lounge_lunch_net); setv('rev-ll-cov',row.lounge_lunch_covers);
    setv('rev-ld-net',row.lounge_dinner_net); setv('rev-ld-cov',row.lounge_dinner_covers);
  } else {
    // legacy/seeded rows hold only area totals -> show under Dinner (lunch was closed)
    setv('rev-rl-net',null); setv('rev-rl-cov',null); setv('rev-rd-net',row.rest_net); setv('rev-rd-cov',row.rest_covers_actual);
    setv('rev-ll-net',null); setv('rev-ll-cov',null); setv('rev-ld-net',row.lounge_net); setv('rev-ld-cov',row.lounge_covers_actual);
  }
  setv('rev-food-net',row.food_net); setv('rev-bev-net',row.bev_net); setv('rev-tob-net',row.tobacco_net); setv('rev-misc-net',row.other_net);
  revRecalc();
  document.getElementById('rev-edit-modal').style.display='flex';
}
function revCloseEdit(e){ if(e&&e.target!==document.getElementById('rev-edit-modal')) return; document.getElementById('rev-edit-modal').style.display='none'; }
function revRecalc(){
  function avg(net,cov){ return (net!=null&&cov)?revMoney(net/cov).replace('AED ',''):'—'; }
  var rl=revNum('rev-rl-net'),rlc=revNum('rev-rl-cov'),rd=revNum('rev-rd-net'),rdc=revNum('rev-rd-cov');
  var ll=revNum('rev-ll-net'),llc=revNum('rev-ll-cov'),ld=revNum('rev-ld-net'),ldc=revNum('rev-ld-cov');
  document.getElementById('rev-rl-avg').textContent=avg(rl,rlc);
  document.getElementById('rev-rd-avg').textContent=avg(rd,rdc);
  document.getElementById('rev-ll-avg').textContent=avg(ll,llc);
  document.getElementById('rev-ld-avg').textContent=avg(ld,ldc);
  var restNet=(rl||0)+(rd||0), lounNet=(ll||0)+(ld||0), tot=restNet+lounNet;
  var restCov=(rlc||0)+(rdc||0), lounCov=(llc||0)+(ldc||0), totCov=restCov+lounCov;
  var box=document.getElementById('rev-edit-totals');
  if(box) box.innerHTML='<div><span>Restaurant</span><b>'+revMoney(restNet)+' · '+restCov+' cov · '+(tot?Math.round(restNet/tot*100):0)+'%</b></div>'
    +'<div><span>Scala Lounge &amp; Bar</span><b>'+revMoney(lounNet)+' · '+lounCov+' cov · '+(tot?Math.round(lounNet/tot*100):0)+'%</b></div>'
    +'<div class="rev-edit-tot-total"><span>Total</span><b>'+revMoney(tot)+' · '+totCov+' cov · avg '+(totCov?revMoney(tot/totCov).replace('AED ',''):'—')+'</b></div>';
  // F&B split reconciliation hint
  // Miscellaneous (flowers, cake, corkage) is charged to the guest, so it belongs inside
  // net with the other categories — leaving it out made the reconciliation read "off by"
  // the exact misc amount on every night that had one.
  var fb=revNum('rev-food-net')||0, bv=revNum('rev-bev-net')||0, tb=revNum('rev-tob-net')||0, ms=revNum('rev-misc-net')||0, fbSum=fb+bv+tb+ms;
  var chk=document.getElementById('rev-fnb-check');
  if(chk){
    if(fbSum===0){ chk.style.color='var(--text-light)'; chk.textContent='Not entered — AI will estimate Food 48% / Bev 51% / Tobacco 1% of net.'; }
    else { var diff=fbSum-tot; chk.style.color=''; chk.innerHTML='Split total '+revMoney(fbSum)+' vs net '+revMoney(tot)+' · '+(Math.abs(diff)<1?'<b style="color:#296E48">matches</b>':'<b style="color:#AB3D2D">off by '+revMoney(Math.abs(diff)).replace('AED ','')+'</b>'); }
  }
}
async function revSaveDay(){
  var ds=document.getElementById('rev-edit-date').value;
  var rl=revNum('rev-rl-net'),rlc=revNum('rev-rl-cov'),rd=revNum('rev-rd-net'),rdc=revNum('rev-rd-cov');
  var ll=revNum('rev-ll-net'),llc=revNum('rev-ll-cov'),ld=revNum('rev-ld-net'),ldc=revNum('rev-ld-cov');
  function sum(a,b){ return (a==null&&b==null)?null:((a||0)+(b||0)); }
  var restNet=sum(rl,rd), restCov=sum(rlc,rdc), lounNet=sum(ll,ld), lounCov=sum(llc,ldc);
  var net=(restNet==null&&lounNet==null)?null:((restNet||0)+(lounNet||0));
  var bIn=revNum('rev-edit-budget'), defB=revAutoBudget(ds);
  var budgetOverride=(bIn==null||Math.abs(bIn-defB)<1)?null:bIn;   // store only if changed from the auto (distributed) default
  var food=revNum('rev-food-net'), bev=revNum('rev-bev-net'), tob=revNum('rev-tob-net'), misc=revNum('rev-misc-net');
  var payload={ service_date:ds, budget_override:budgetOverride,
    rest_lunch_net:rl, rest_lunch_covers:rlc, rest_dinner_net:rd, rest_dinner_covers:rdc,
    lounge_lunch_net:ll, lounge_lunch_covers:llc, lounge_dinner_net:ld, lounge_dinner_covers:ldc,
    rest_net:restNet, rest_covers_actual:restCov, lounge_net:lounNet, lounge_covers_actual:lounCov,
    food_net:food, bev_net:bev, tobacco_net:tob, other_net:misc,
    net_actual:net, updated_at:new Date().toISOString() };
  var R=revInit(); var i=R.daily.findIndex(function(x){ return String(x.service_date).slice(0,10)===ds; });
  var prevRow=(i>=0)?R.daily[i]:null;   // snapshot for revert on failure
  if(i>=0) R.daily[i]=Object.assign({},R.daily[i],payload); else R.daily.push(payload);
  document.getElementById('rev-edit-modal').style.display='none'; renderMain();
  var res=await sb.from('rev_daily').upsert(payload,{onConflict:'service_date'});
  if(res.error){
    // Put the grid back to the saved value so it never shows an unsaved figure as real.
    if(prevRow){ R.daily[i]=prevRow; }
    else { var j=R.daily.findIndex(function(x){ return String(x.service_date).slice(0,10)===ds; }); if(j>=0) R.daily.splice(j,1); }
    renderMain();
    console.error('rev save',res.error);
    alert('Could not save — the figure was NOT stored (reverted on screen): '+res.error.message+(res.error.code==='PGRST204'?'\n\nRun revenue-daypart-columns.sql in Supabase first.':''));
  }
  else { if(typeof toast==='function') toast('Saved ✓'); }
}

// ── AI report agent (mirrors Kitchen survey-assistant pattern) ──
var REV_AI_URL='https://paoaivwtkzujmrgrfjuq.supabase.co/functions/v1/revenue-assistant';
// Standard DSR sales mix — used to ESTIMATE F&B when a day's split hasn't been entered.
var REV_FNB_MIX={food:0.48, bev:0.51, tob:0.01};
function revFnbSplit(row){
  var net=Number(row.net_actual)||0;
  if(row.food_net!=null||row.bev_net!=null||row.tobacco_net!=null||row.other_net!=null)
    return {food:Number(row.food_net||0), bev:Number(row.bev_net||0), tob:Number(row.tobacco_net||0), other:Number(row.other_net||0), est:false};
  return {food:Math.round(net*REV_FNB_MIX.food), bev:Math.round(net*REV_FNB_MIX.bev), tob:Math.round(net*REV_FNB_MIX.tob), other:0, est:true};
}
// Comprehensive grounding: the FULL dataset (every entered day + F&B actual/estimate) plus
// rates, budgets and the computed analysis — so the agent can answer about any day or metric.
function revBriefing(){
  var R=revInit(), p=R.period, L=[];
  var nowD=new Date(), tD=new Date(nowD.getTime()+nowD.getTimezoneOffset()*60000+4*3600000);
  var todayStr=tD.getFullYear()+'-'+String(tD.getMonth()+1).padStart(2,'0')+'-'+String(tD.getDate()).padStart(2,'0');
  L.push('ROBERTO\'S DIFC — REVENUE DATA (all figures AED). Currently viewing '+revMonthLabel(p)+'. Today (Dubai): '+todayStr+'.');
  L.push('Venues: Restaurant and Scala Lounge & Bar. Lunch is normally closed (dinner only).');
  L.push('F&B split: "actual" = entered from the DSR; "est" = estimated at Food '+(REV_FNB_MIX.food*100)+'% / Bev '+(REV_FNB_MIX.bev*100)+'% / Tobacco '+(REV_FNB_MIX.tob*100)+'% of net. Always label estimates as estimates.');
  L.push('Sales categories sum to net: Food + Beverage + Tobacco + Other income. "Other" = non-F&B revenue (events/packages), shown only when present.');
  // The weekday rates are a SHAPE, not a budget. revAutoBudget() scales that shape so the month
  // sums to the monthly budget, and the Revenue table shows the SCALED figure. Handing the model
  // the raw pattern made it quote a different budget than the screen beside it: on 20 Aug 2026 it
  // answered "Wed 19 Aug budget 61,875, vs budget -11,059" while the table read 54,173 and -3,357
  // — the same day, the same app, a 14% gap, out of a panel that exports a board summary.
  // Every day's real budget now travels on its own DAILY ACTUALS line below.
  L.push('\nWEEKDAY PATTERN (a SHAPE only = cover_target × avg_spend. NEVER quote a pattern weight as a day\'s budget):');
  ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'].forEach(function(wd){ var r=R.rates[wd]; if(r) L.push('  '+wd+': avg_spend '+Number(r.avg_spend)+', cover_target '+Number(r.cover_target)+', pattern weight '+(Number(r.cover_target)*Number(r.avg_spend))+(r.next_from?' | FROM '+r.next_from+': avg_spend '+Number(r.next_avg_spend)+', cover_target '+Number(r.next_cover_target)+', pattern weight '+(Number(r.next_cover_target)*Number(r.next_avg_spend)):'')); });
  L.push('A day\'s REAL budget = this pattern scaled so the month sums to the monthly budget below (or the manual override, when one is set). The scaled figure is on each DAILY ACTUALS line as "budget" — quote THAT, never the pattern weight, and never scale it yourself.');
  L.push('\nMONTHLY TARGETS / BUDGETS:');
  Object.keys(R.targets||{}).sort().forEach(function(per){ L.push('  '+per+': target '+Math.round(R.targets[per]||0)+((R.budgets&&R.budgets[per]!=null)?', monthly budget '+Math.round(R.budgets[per]):'')); });
  L.push('\nDAILY ACTUALS (every entered day; ? = not split out):');
  R.daily.slice().sort(function(a,b){return String(a.service_date).localeCompare(String(b.service_date));}).forEach(function(row){
    if(row.net_actual==null) return;
    var ds=String(row.service_date).slice(0,10), wd=revWeekday(ds), f=revFnbSplit(row);
    var rc=(row.rest_covers_actual!=null?row.rest_covers_actual:'?'), lc=(row.lounge_covers_actual!=null?row.lounge_covers_actual:'?');
    // The exact figures the Revenue table prints for this day — budget after scaling, override
    // respected — so the model quotes the screen instead of re-deriving a second answer.
    var bud=Math.round(revBudget(ds)), vsB=Math.round((Number(row.net_actual)||0)-bud);
    L.push('  '+ds+' ('+wd.slice(0,3)+'): net '+Math.round(row.net_actual)
      +' | budget '+bud+', vs budget '+(vsB>=0?'+':'')+vsB
      +' | Restaurant '+Math.round(row.rest_net||0)+'/'+rc+'cov | Scala '+Math.round(row.lounge_net||0)+'/'+lc+'cov'
      +' | F&B('+(f.est?'est':'actual')+') food '+f.food+' bev '+f.bev+' tob '+f.tob+(f.other?' other '+f.other:''));
  });
  // Pre-computed monthly + weekday averages for EVERY month with data — exact app math,
  // so the model never derives an average from the raw rows itself (it is forbidden to).
  var perMonth={};
  R.daily.forEach(function(row){ if(row.net_actual==null) return; var per=revPeriodOf(row.service_date); (perMonth[per]=perMonth[per]||[]).push(row); });
  L.push('\nPRE-COMPUTED AVERAGES (exact app math — quote verbatim; for ANY other derived figure call compute_stats):');
  Object.keys(perMonth).sort().forEach(function(per){
    var rows=perMonth[per], tn=0, tc=0, cd=0, cnet=0, wk={};
    rows.forEach(function(row){
      var ds=String(row.service_date).slice(0,10), wd2=revWeekday(ds), net=Number(row.net_actual)||0;
      var rc2=(row.rest_covers_actual!=null)?Number(row.rest_covers_actual):null;
      var lc2=(row.lounge_covers_actual!=null)?Number(row.lounge_covers_actual):null;
      var cov=(rc2!=null||lc2!=null)?((rc2||0)+(lc2||0)):null;
      tn+=net; if(cov!=null){ tc+=cov; cd++; cnet+=net; }
      var b=(wk[wd2]=wk[wd2]||{n:0,net:0,cd:0,cov:0}); b.n++; b.net+=net; if(cov!=null){ b.cd++; b.cov+=cov; }
    });
    L.push('  '+per+': '+rows.length+' trading days, total net '+Math.round(tn)+', avg net/day '+Math.round(tn/rows.length)
      +(cd?(', avg covers/day '+(tc/cd).toFixed(1)+(cd<rows.length?' ('+cd+' of '+rows.length+' days have covers)':'')+', avg spend/cover '+(tc?(cnet/tc).toFixed(2):'—')):', covers not entered'));
    ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'].forEach(function(wd2){
      var b=wk[wd2]; if(!b) return;
      L.push('    '+wd2+': '+b.n+' days, avg net '+Math.round(b.net/b.n)+(b.cd?(', avg covers '+(b.cov/b.cd).toFixed(1)+(b.cd<b.n?' ('+b.cd+' of '+b.n+' days have covers)':'')):', covers not entered'));
    });
  });
  // Monthly history. Without this the model is blind to everything before the app existed and
  // would tell the board "there is no data for 2025" while the Year view shows 14.7M.
  var MO=R.monthly||{}, mks=Object.keys(MO).sort();
  if(mks.length){
    L.push('\nMONTHLY HISTORY (months that pre-date the app — ONE finance figure each, NO nightly detail).');
    L.push('These are real Simphony net sales (Food+Beverage+Tobacco) from the finance record. Rules for these months:');
    L.push('  - Quote the monthly figure verbatim. NEVER divide it by days to invent a daily average, and never state covers or spend-per-cover for them — none was recorded.');
    L.push('  - A month marked CLOSED did not trade. It is not missing data; say the venue was closed.');
    L.push('  - A note in [square brackets] is the RECORDED reason that month reads as it does. When a month is far off trend, quote its note as the reason — never invent an explanation, and never call it a performance problem when the note says otherwise.');
    L.push('  - compute_stats and compute_scenario work on NIGHTLY data only, so they return nothing for these months. That is correct, not an error.');
    var byY={};
    mks.forEach(function(k){ (byY[k.slice(0,4)]=byY[k.slice(0,4)]||[]).push(k); });
    Object.keys(byY).sort().forEach(function(y){
      var yn=0, ct=0, cl=0, line=[];
      byY[y].forEach(function(k){
        var r=MO[k], mn=revMonthLabel(k).split(' ')[0].slice(0,3);
        // The note is why the month reads as it does. Without it the model is left to
        // invent a reason for a figure far off trend — exactly what it must never do.
        var nt=r.note?(' [' + r.note + ']'):'';
        if(r.status==='closed'){ cl++; line.push(mn+' CLOSED'+nt); return; }
        var n=Number(r.net_actual)||0; yn+=n; ct++;
        line.push(mn+' '+Math.round(n)+(r.trading_days!=null?(' over '+r.trading_days+' trading night'+(Number(r.trading_days)===1?'':'s')):'')
          +(r.food_net!=null?(' (food '+Math.round(r.food_net)+', bev '+Math.round(r.bev_net||0)+', tob '+Math.round(r.tobacco_net||0)+')'):'')+nt);
      });
      L.push('  '+y+': '+line.join(' | '));
      L.push('    '+y+' recorded total '+Math.round(yn)+' over '+ct+' trading month'+(ct===1?'':'s')+(cl?(', '+cl+' month'+(cl===1?'':'s')+' closed'):'')+'.');
    });
    L.push('  NOTE: a year here is only complete if all 12 months appear above. Any month absent from this list AND absent from the daily actuals has no figure at all — say so rather than implying the year total is the full year.');
  }
  var rv=revReview(p), m=revMonthData(p);
  var pk=revMonthKind(p);
  if(pk==='monthly'||pk==='closed'){
    var mr=revMonthlyRow(p);
    L.push('\nANALYSIS — '+revMonthLabel(p)+': this is a MONTHLY-TOTAL month'+(pk==='closed'?' (CLOSED — the venue did not trade)':'')+'.');
    if(pk!=='closed') L.push('  Net sales '+Math.round(Number(mr.net_actual)||0)+'. No nightly detail, no covers, no budget, no forecast exists for it. Do not compute a daily average or a projection from it.');
    var od0=revOpsDigest(); if(od0) L.push(od0);
    return L.join('\n');
  }
  L.push('\nANALYSIS — '+revMonthLabel(p)+' (through day '+rv.windowDay+'):');
  L.push('  MTD net '+Math.round(rv.mtd)+' over '+rv.tradingDays.cur+' trading days; budget-to-date '+Math.round(m.budgetToDate)+'.');
  L.push('  Vs '+revMonthLabel(rv.prevPeriod)+' matched window: net '+revPct(rv.net.chg)+', covers '+revPct(rv.covers.chg)+', avg spend/cover '+revPct(rv.spendCover.chg)+'.');
  L.push('  Weekday avg net: '+rv.weekdays.map(function(w){return w.wd.slice(0,3)+' '+Math.round(w.cur);}).join(', ')+'.');
  var fcB=revForecastBasis(rv);
  L.push('  Full-month forecast '+Math.round(rv.forecast)+' vs budget '+Math.round(rv.budgetTotal)+' ('+revPct(rv.vsBudgetPct)+').'+(fcB?' Forecast basis: '+fcB+'.':''));
  var T=(R.targets&&R.targets[p])||0;
  if(T>0){ var reqRem=T-rv.mtd, upl=rv.projected?(reqRem/rv.projected-1):null;
    L.push('  Target '+Math.round(T)+'. Forecast vs target: '+Math.round(rv.forecast-T)+' ('+revPct(T?(rv.forecast-T)/T:0)+'). To hit target, the remaining days must deliver '+Math.round(reqRem)+' vs projected '+Math.round(rv.projected)+(upl!=null?' = a '+(upl>=0?'+':'')+(upl*100).toFixed(1)+'% uplift on the current run-rate':'')+'.'); }
  var od=revOpsDigest(); if(od) L.push(od);
  return L.join('\n');
}
// What-if tool. The analyst never does arithmetic itself — it parameterises
// this, the app computes the exact result (revScenario), and the model narrates the figures.
var REV_TOOL_SCENARIO={
  name:'compute_scenario',
  description:'Compute an EXACT what-if on the revenue model (budget + forecast). You MUST call this for ANY question about the impact of changing average spend or covers (e.g. "+2% avg spend → final budget", "Fridays +5% covers"). Never calculate yourself — call this and report only its exact numbers.',
  input_schema:{ type:'object', properties:{
    metric:{ type:'string', enum:['avg_spend','covers'], description:'Lever to change: avg_spend (spend per cover) or covers.' },
    changePct:{ type:'number', description:'Percent change. 2 means +2%, -5 means -5%.' },
    scope:{ type:'string', description:'"all" for every trading day, or a single weekday name (Monday..Saturday) to change only that weekday. Default "all".' },
    period:{ type:'string', description:'Month as YYYY-MM. Default = the month currently being viewed.' }
  }, required:['metric','changePct'] }
};
function revScenRound(r){ return {
  period:r.periodLabel, metric:r.metric, changePct:r.changePct, scope:r.scope,
  budget:{ base:Math.round(r.budget.base), scenario:Math.round(r.budget.scenario), change:Math.round(r.budget.deltaAbs), changePct:+(r.budget.deltaPct*100).toFixed(2) },
  forecast:{ base:Math.round(r.forecast.base), scenario:Math.round(r.forecast.scenario), change:Math.round(r.forecast.deltaAbs), changePct:+(r.forecast.deltaPct*100).toFixed(2), note:r.forecast.basis },
  gap_to_target:{ target:Math.round(r.gap.target), base:Math.round(r.gap.baseToTarget), scenario:Math.round(r.gap.scenarioToTarget), basePct:+(r.gap.baseToTargetPct*100).toFixed(2), scenarioPct:+(r.gap.scenarioToTargetPct*100).toFixed(2) }
}; }
function revScenarioCardHTML(r){
  function chip(o){ return '<b class="'+revPctClass(o.deltaPct)+'">'+(o.deltaAbs>=0?'+':'−')+revMoney(Math.abs(o.deltaAbs)).replace('AED ','')+' ('+revPct(o.deltaPct)+')</b>'; }
  var title=(r.metric==='avg_spend'?'Average spend':'Covers')+' '+(r.changePct>=0?'+':'')+r.changePct+'%'+(r.scope&&r.scope!=='all'?' · '+r.scope+' only':'')+' — '+r.periodLabel;
  return '<div class="rev-scen-card"><div class="rev-scen-h">Scenario · '+title+'</div>'
    +'<table class="rev-scen-tbl"><thead><tr><th></th><th>Now</th><th>Scenario</th><th>Change</th></tr></thead><tbody>'
    +'<tr><td>Monthly budget</td><td>'+revMoney(r.budget.base)+'</td><td>'+revMoney(r.budget.scenario)+'</td><td>'+chip(r.budget)+'</td></tr>'
    +'<tr><td>Full-month forecast</td><td>'+revMoney(r.forecast.base)+'</td><td>'+revMoney(r.forecast.scenario)+'</td><td>'+chip(r.forecast)+'</td></tr>'
    +(r.gap.target?('<tr><td>Forecast vs target ('+revMoney(r.gap.target)+')</td><td class="'+(r.gap.baseToTarget>=0?'rev-pos':'rev-neg')+'">'+revMoney(r.gap.baseToTarget).replace('AED ','')+'</td><td class="'+(r.gap.scenarioToTarget>=0?'rev-pos':'rev-neg')+'">'+revMoney(r.gap.scenarioToTarget).replace('AED ','')+'</td><td>'+chip(r.forecast)+'</td></tr>'):'')
    +'</tbody></table><div class="rev-scen-note">'+r.forecast.basis+'</div></div>';
}
// ── STATS ENGINE — deterministic historical aggregates. Same contract as the scenario
//    engine: the AI never averages/sums raw rows; it filters via this tool, the APP does
//    the arithmetic, and the model narrates the exact returned figures. Closes the class
//    of error where a figure absent from the briefing tempted the model to compute it.
var REV_TOOL_STATS={
  name:'compute_stats',
  description:'Compute EXACT historical statistics from the entered daily revenue data: totals, averages, counts, best/worst day — filtered by month, weekday and venue. You MUST call this for ANY derived figure not printed verbatim in the DATA block (e.g. "average Friday covers in June", "total Scala net this month", "avg spend per cover on Saturdays vs last month" = two calls, one per month). NEVER average, sum, subtract or compute percentages yourself — call this and quote only its exact numbers.',
  input_schema:{ type:'object', properties:{
    period:{ type:'string', description:'Month as YYYY-MM. Default = the month currently being viewed.' },
    weekday:{ type:'string', description:'"all" or one weekday name (Monday..Sunday) to include only that weekday. Default "all".' },
    venue:{ type:'string', enum:['all','restaurant','scala'], description:'Venue filter: restaurant, scala (the lounge), or all (both). Default "all".' }
  }, required:[] }
};
function revStats(q){
  var R=revInit(), p=(q&&q.period)||R.period;
  var wd=(q&&q.weekday&&q.weekday!=='all')?q.weekday:'all';
  var venue=(q&&q.venue&&q.venue!=='all')?q.venue:'all';
  var map=revDailyMap(), dim=revDaysInMonth(p), days=[];
  for(var d=1; d<=dim; d++){
    var ds=p+'-'+String(d).padStart(2,'0'), w=revWeekday(ds);
    if(wd!=='all' && w!==wd) continue;
    var row=map[ds]; if(!row||row.net_actual==null) continue;
    var rc=(row.rest_covers_actual!=null)?Number(row.rest_covers_actual):null;
    var lc=(row.lounge_covers_actual!=null)?Number(row.lounge_covers_actual):null;
    var net,cov;
    if(venue==='restaurant'){ net=Number(row.rest_net||0); cov=rc; }
    else if(venue==='scala'){ net=Number(row.lounge_net||0); cov=lc; }
    else { net=Number(row.net_actual)||0; cov=(rc!=null||lc!=null)?((rc||0)+(lc||0)):null; }
    days.push({date:ds, weekday:w, net:net, covers:cov});
  }
  var n=days.length, totNet=0, covDays=0, totCov=0, netCovDays=0, minD=null, maxD=null;
  days.forEach(function(x){ totNet+=x.net;
    if(x.covers!=null){ covDays++; totCov+=x.covers; netCovDays+=x.net; }
    if(!minD||x.net<minD.net) minD=x; if(!maxD||x.net>maxD.net) maxD=x; });
  return { period:p, periodLabel:revMonthLabel(p), weekday:wd, venue:venue, days:days,
    n:n, covDays:covDays, totNet:totNet, totCov:totCov,
    avgNet:n?Math.round(totNet/n):null,
    avgCov:covDays?+(totCov/covDays).toFixed(1):null,
    avgSpend:totCov?+(netCovDays/totCov).toFixed(2):null,
    minD:minD, maxD:maxD };
}
// Model-facing payload: every derived figure pre-computed so the model only quotes.
function revStatsRound(r){
  if(!r.n){
    // "No nightly rows" and "no data" are different answers. A pre-app month HAS a real
    // figure, just not a nightly one — saying the data isn't entered would be false.
    var mk=revMonthKind(r.period), mr=revMonthlyRow(r.period);
    if(mk==='closed') return { period:r.periodLabel, filter:{weekday:r.weekday, venue:r.venue}, trading_days:0,
      note:'The venue was CLOSED this month and did not trade. This is not missing data — say the venue was closed.' };
    if(mk==='monthly') return { period:r.periodLabel, filter:{weekday:r.weekday, venue:r.venue}, trading_days:0,
      month_net_sales:Math.round(Number(mr.net_actual)||0),
      food_net:(mr.food_net!=null?Math.round(mr.food_net):null), bev_net:(mr.bev_net!=null?Math.round(mr.bev_net):null), tobacco_net:(mr.tobacco_net!=null?Math.round(mr.tobacco_net):null),
      note:'This month pre-dates the app: it has a MONTHLY TOTAL only (shown above, a real Simphony net figure) and NO nightly detail. Quote month_net_sales verbatim. There are no covers, no per-day or per-weekday figures and no spend-per-cover for it — do NOT divide by days or estimate any of them.' };
    return { period:r.periodLabel, filter:{weekday:r.weekday, venue:r.venue}, trading_days:0, note:'No entered days match this filter — say the data is not entered; do NOT estimate.' };
  }
  return { period:r.periodLabel, filter:{weekday:r.weekday, venue:r.venue},
    days_used:r.days.map(function(x){ return {date:x.date, weekday:x.weekday, net:Math.round(x.net), covers:(x.covers!=null?x.covers:'not entered')}; }),
    trading_days:r.n, days_with_covers:r.covDays, days_missing_covers:r.n-r.covDays,
    total:{ net:Math.round(r.totNet), covers:r.totCov },
    average:{ net_per_day:r.avgNet, covers_per_day:r.avgCov, spend_per_cover:r.avgSpend },
    best_day:r.maxD?{date:r.maxD.date, net:Math.round(r.maxD.net)}:null,
    worst_day:r.minD?{date:r.minD.date, net:Math.round(r.minD.net)}:null,
    note:(r.covDays<r.n?'covers_per_day averages only the '+r.covDays+' days with covers entered; spend_per_cover = net of those days / their covers.':'all days have covers entered.') };
}
// Authoritative result card — the app draws the numbers, so what the user sees
// cannot be altered by the model (same guarantee as the scenario cards).
function revStatsCardHTML(r){
  var f=[]; if(r.weekday!=='all') f.push(r.weekday+'s only'); if(r.venue!=='all') f.push(r.venue==='scala'?'Scala only':'Restaurant only');
  var title='Stats · '+r.periodLabel+(f.length?' · '+f.join(' · '):'');
  if(!r.n) return '<div class="rev-scen-card"><div class="rev-scen-h">'+title+'</div><div class="rev-scen-note">No entered days match this filter.</div></div>';
  var body=r.days.map(function(x){ return '<tr><td>'+x.weekday.slice(0,3)+' '+Number(x.date.slice(8))+'</td><td>'+revMoney(x.net)+'</td><td>'+(x.covers!=null?x.covers:'&mdash;')+'</td></tr>'; }).join('');
  var agg='<tr><td><b>Total ('+r.n+' day'+(r.n===1?'':'s')+')</b></td><td><b>'+revMoney(r.totNet)+'</b></td><td><b>'+r.totCov+'</b></td></tr>'
    +'<tr><td><b>Average</b></td><td><b>'+(r.avgNet!=null?revMoney(r.avgNet):'&mdash;')+'</b></td><td><b>'+(r.avgCov!=null?r.avgCov:'&mdash;')+'</b></td></tr>';
  return '<div class="rev-scen-card"><div class="rev-scen-h">'+title+'</div>'
    +'<table class="rev-scen-tbl"><thead><tr><th>Day</th><th>Net</th><th>Covers</th></tr></thead><tbody>'+body+agg+'</tbody></table>'
    +'<div class="rev-scen-note">App-computed from the entered days'+(r.avgSpend!=null?' · avg spend/cover '+revMoney(r.avgSpend):'')+(r.covDays<r.n?' · covers averaged over '+r.covDays+' of '+r.n+' days (rest not entered)':'')+'</div></div>';
}
// ── Apply-on-approval: the AI PROPOSES a budget/rate change; the user approves; the app writes it. ──
var REV_TOOL_PROPOSE={
  name:'propose_change',
  description:'Propose an EXACT change to the revenue config (monthly budget, a weekday average spend, or a weekday cover target) for the user to APPROVE before anything is written. Use when the user asks to set/change/apply such a value (e.g. "set July budget to 1.6M", "apply +2% avg spend to Friday", "raise Saturday cover target to 270"). Give the final ABSOLUTE value. You never apply it yourself — the app shows an Approve button; tell the user to review and approve.',
  input_schema:{ type:'object', properties:{
    action:{ type:'string', enum:['set_monthly_budget','set_avg_spend','set_cover_target'], description:'What to change.' },
    period:{ type:'string', description:'For set_monthly_budget: month YYYY-MM (default the viewed month).' },
    weekday:{ type:'string', description:'For set_avg_spend / set_cover_target: weekday name Monday..Sunday.' },
    value:{ type:'number', description:'New ABSOLUTE value (AED for budget/avg_spend; cover count for cover_target).' },
    reason:{ type:'string', description:'One short line explaining why, shown to the user.' }
  }, required:['action','value'] }
};
function revProposalPreview(a){
  var R=revInit();
  if(a.action==='set_monthly_budget'){ var p=a.period||R.period, cur=revMonthlyBudget(p);
    return { title:'Set monthly budget — '+revMonthLabel(p), rows:[['Monthly budget', cur!=null?revMoney(cur):'rates pattern', revMoney(a.value)]] }; }
  if(a.action==='set_avg_spend'){ var r=R.rates[a.weekday]||{}, ct=Number(r.cover_target)||0;
    return { title:'Set average spend — '+a.weekday, rows:[['Avg spend', revMoney(r.avg_spend||0), revMoney(a.value)], ['Daily budget ('+a.weekday+')', revMoney((Number(r.avg_spend)||0)*ct), revMoney(a.value*ct)]] }; }
  if(a.action==='set_cover_target'){ var r2=R.rates[a.weekday]||{}, av=Number(r2.avg_spend)||0;
    return { title:'Set cover target — '+a.weekday, rows:[['Cover target', String(r2.cover_target||0), String(a.value)], ['Daily budget ('+a.weekday+')', revMoney((Number(r2.cover_target)||0)*av), revMoney(a.value*av)]] }; }
  return { title:'Change', rows:[] };
}
function revProposalCardHTML(id){
  var pr=revInit().proposals[id]; if(!pr) return '';
  var rows=pr.preview.rows.map(function(r){return '<tr><td>'+clEsc(r[0])+'</td><td>'+r[1]+'</td><td style="color:#4F4535">&rarr;</td><td><b>'+r[2]+'</b></td></tr>';}).join('');
  var foot;
  if(pr.status==='applied') foot='<div class="rev-prop-done rev-pos">&#10003; Applied</div>';
  else if(pr.status==='rejected') foot='<div class="rev-prop-done rev-mut">Dismissed</div>';
  else if(pr.status==='applying') foot='<div class="rev-prop-done rev-mut">Applying…</div>';
  else if(pr.status==='error') foot='<div class="rev-prop-done rev-neg">Failed: '+clEsc(pr.error||'')+'</div>';
  else foot='<div class="rev-prop-actions"><button class="rev-prop-no" onclick="revReject(\''+id+'\')">Dismiss</button><button class="rev-prop-yes" onclick="revApprove(\''+id+'\')">Approve &amp; apply</button></div>';
  return '<div class="rev-prop-card"><div class="rev-prop-h">&#9888;&#65039; Proposed change · '+clEsc(pr.preview.title)+'</div>'+(pr.action.reason?'<div class="rev-prop-reason">'+clEsc(pr.action.reason)+'</div>':'')+'<table class="rev-prop-tbl"><thead><tr><th></th><th>Now</th><th></th><th>Proposed</th></tr></thead><tbody>'+rows+'</tbody></table>'+foot+'</div>';
}
async function revApplyAction(a){
  var R=revInit();
  if(a.action==='set_monthly_budget'){ var p=a.period||R.period; var res=await sb.from('rev_targets').upsert({period:p, monthly_budget:a.value},{onConflict:'period'}); if(res.error) return res.error.message; R.budgets[p]=a.value; return null; }
  if(a.action==='set_avg_spend'){ if(!R.rates[a.weekday]) return 'Unknown weekday'; var res2=await sb.from('rev_rates').update({avg_spend:a.value}).eq('weekday',a.weekday); if(res2.error) return res2.error.message; R.rates[a.weekday].avg_spend=a.value; return null; }
  if(a.action==='set_cover_target'){ if(!R.rates[a.weekday]) return 'Unknown weekday'; var res3=await sb.from('rev_rates').update({cover_target:a.value}).eq('weekday',a.weekday); if(res3.error) return res3.error.message; R.rates[a.weekday].cover_target=a.value; return null; }
  return 'Unknown action';
}
async function revApprove(id){
  var pr=revInit().proposals[id]; if(!pr||pr.status!=='pending') return;
  pr.status='applying'; revChatRender();
  var err=await revApplyAction(pr.action);
  if(err){ pr.status='error'; pr.error=err; } else { pr.status='applied'; if(state.currentTab==='revenue') renderMain(); }
  revChatRender();
}
function revReject(id){ var pr=revInit().proposals[id]; if(pr&&pr.status==='pending'){ pr.status='rejected'; revChatRender(); } }
async function revAiReport(){
  var q=prompt('Ask the revenue analyst (e.g. "F&B split on 12 May", "if avg spend +2%, what\'s the final budget?", "Fridays +5% covers"):','If average spend increased 2%, what would the final budget and forecast look like?');
  if(q===null) return;
  var box=document.getElementById('rev-ai-out'); if(box){ box.style.display='block'; box.textContent='Analysing…'; }
  var SYS='You are a precise F&B revenue analyst for Roberto\'s DIFC. HARD RULE — ZERO ARITHMETIC: never add, average, subtract or compute a percentage yourself, not even from two numbers in front of you. Every figure you state must appear VERBATIM in the DATA block or in a tool result. For any historical total/average/count/comparison not printed in DATA (e.g. "average Friday covers in June") you MUST call compute_stats — once per month/filter being compared. For ANY what-if about changing average spend or covers you MUST call compute_scenario; its result already contains every derived figure (deltas, gap_to_target, percentages). Quote tool values verbatim. If neither DATA nor a tool can produce a figure, say the app cannot compute it — never approximate. When F&B figures are marked "est", state they are estimates from the standard mix, not actuals. Be concise, board-ready, in AED; call out risks and notable swings.';
  var messages=[{role:'user', content:q+'\n\nDATA:\n'+revBriefing()}], cardHTML='';
  try{
    for(var step=0; step<5; step++){
      var resp=await fetch(REV_AI_URL,{ method:'POST', headers:{'Content-Type':'application/json','Authorization':'Bearer '+SUPABASE_KEY,'apikey':SUPABASE_KEY}, body:JSON.stringify({ action:'chat', model:'claude-sonnet-4-6', max_tokens:1600, system:SYS, tools:[REV_TOOL_SCENARIO, REV_TOOL_STATS], messages:messages }) });
      var data=await resp.json();
      if(!resp.ok) throw new Error(data.error||('HTTP '+resp.status));
      var content=data.content||[];
      messages.push({role:'assistant', content:content});
      var toolUses=content.filter(function(b){return b.type==='tool_use';});
      if(data.stop_reason==='tool_use' && toolUses.length){
        var results=toolUses.map(function(tu){
          if(tu.name==='compute_stats'){ var st=revStats(tu.input); cardHTML+=revStatsCardHTML(st); return {id:tu.id, round:revStatsRound(st)}; }
          var r=revScenario(tu.input); cardHTML+=revScenarioCardHTML(r); return {id:tu.id, round:revScenRound(r)}; });
        if(box) box.innerHTML=cardHTML+'<div class="rev-scen-think">Writing analysis…</div>';
        messages.push({role:'user', content:results.map(function(x){ return {type:'tool_result', tool_use_id:x.id, content:JSON.stringify(x.round)}; })});
        continue;
      }
      var text=content.filter(function(b){return b.type==='text';}).map(function(b){return b.text;}).join('\n').trim() || data.text || '';
      if(box){ box.innerHTML=cardHTML+'<div class="rev-ai-text"></div>'; box.querySelector('.rev-ai-text').textContent=text; }
      return;
    }
    if(box) box.innerHTML=cardHTML+'<div class="rev-scen-think">Reached the scenario step limit.</div>';
  }catch(err){ if(box) box.textContent='Analyst not available yet ('+(err.message||err)+'). Make sure the revenue-assistant Edge Function is deployed with tool support (v2).'; }
}

// ══════════════════════════════════════════════
//  AI CHAT / REPORTS — full-screen module. Multi-turn, quick-report chips,
//  same deterministic engine (the model never computes; it parameterises + narrates).
// ══════════════════════════════════════════════
var REV_CHAT_SYS='You are a precise F&B revenue analyst for Roberto\'s DIFC. HARD RULE — ZERO ARITHMETIC: never add, average, subtract or compute a percentage yourself, not even from two numbers in front of you. Every figure you state must appear VERBATIM in the DATA block or in a tool result. For any historical total/average/count/comparison not printed in DATA (e.g. "average Friday covers in June", "total Scala net last month") you MUST call compute_stats — once per month/filter being compared; an authoritative stats card is shown to the user with each call. For ANY what-if about changing average spend or covers you MUST call compute_scenario; the tool result already contains every derived figure (deltas, gap_to_target, percentages) — quote tool values verbatim. If neither DATA nor a tool can produce a figure, say the app cannot compute it — never approximate. When F&B figures are marked "est", say they are estimates from the standard mix, not actuals. An OPERATIONS LOG (closing reports) may be provided — when asked about patterns/themes, mine it for recurring shift challenges, comps trends, and comment themes, and quantify how often each recurs. When the user asks to SET / CHANGE / APPLY a monthly budget, a weekday average spend, or a weekday cover target, call propose_change with the final value — NEVER claim it has been applied; the app shows the user an Approve button they must click. Be a clear, board-ready analyst: use short headings, tables and bullets; lead with the answer; call out risks and notable swings. Keep follow-ups in context.\n\nVISUALS: When a chart makes the answer clearer (a trend, a comparison or a split), insert a chart token on its OWN line. The app draws the chart from the real data for the month being viewed — you NEVER supply the numbers, you only choose which chart. Available tokens: [[chart:net-vs-budget]] (daily net vs budget bars), [[chart:mtd-cumulative]] (cumulative net vs budget — are we ahead?), [[chart:venue-split]] (Restaurant vs Lounge share), [[chart:weekday]] (avg net by weekday vs last month), [[chart:daypart]] (lunch/dinner by venue). Use at most 2–3 per answer, each on its own line, and refer to them in your text. The user can export any answer to PDF.';
function revChatInit(){ var R=revInit(); if(!R.chat) R.chat={thread:[], api:[], busy:false}; return R.chat; }
function revChatOpen(){ revChatInit(); document.getElementById('rev-chat-modal').style.display='flex'; revChatRender(); var inp=document.getElementById('rev-chat-input'); if(inp) setTimeout(function(){inp.focus();},60); }
function revChatClose(){ document.getElementById('rev-chat-modal').style.display='none'; }
function revChatClear(){ var c=revChatInit(); c.thread=[]; c.api=[]; revChatRender(); }
function revChatKey(e){ if(e.key==='Enter' && !e.shiftKey){ e.preventDefault(); revChatSubmit(); } }
function revChatSubmit(){ var inp=document.getElementById('rev-chat-input'); if(!inp) return; var t=inp.value.trim(); if(!t) return; inp.value=''; inp.style.height='auto'; revChatSend(t); }
function revChatChip(type){
  var ml=revMonthLabel(revInit().period);
  var q={
    board:'Give me a board-ready summary of '+ml+': performance vs last month, full-month forecast vs budget, and the key risks.',
    whatif:'What happens to the budget and forecast for '+ml+' if average spend rises 2%? Does it close the gap to target?',
    day:'Give me the full breakdown — net, Restaurant vs Scala, daypart, covers, average spend and F&B — for the most recent trading day.',
    gap:'How far is '+ml+' from the target, and what uplift in the remaining days would be needed to close the gap?',
    patterns:'Looking across the closing reports (the OPERATIONS LOG), what recurring patterns, issues and themes come up — in shift challenges, comps, and the good/bad comments? Summarise the top themes, how often each appears, and any link to weak nights.',
    dashboard:'Build me a visual dashboard for '+ml+'. Include the charts [[chart:net-vs-budget]], [[chart:mtd-cumulative]], [[chart:venue-split]] and [[chart:weekday]] (each on its own line), and under each give a one-line read of what it shows. Finish with the headline: forecast vs budget and the gap to target.'
  }[type];
  if(q) revChatSend(q);
}
async function revChatSend(text){
  var c=revChatInit(); if(c.busy) return;
  c.thread.push({role:'user', text:text}); c.api.push({role:'user', content:text});
  c.busy=true; revChatRender();
  if(!revInit().closingsLoaded) await clLoadHistory();
  var SYS=REV_CHAT_SYS+'\n\nDATA:\n'+revBriefing();
  var cardsHTML='', propIds=[];
  try{
    for(var step=0; step<6; step++){
      var resp=await fetch(REV_AI_URL,{ method:'POST', headers:{'Content-Type':'application/json','Authorization':'Bearer '+SUPABASE_KEY,'apikey':SUPABASE_KEY}, body:JSON.stringify({ action:'chat', model:'claude-sonnet-4-6', max_tokens:1800, system:SYS, tools:[REV_TOOL_SCENARIO, REV_TOOL_STATS, REV_TOOL_PROPOSE], messages:c.api }) });
      var data=await resp.json();
      if(!resp.ok) throw new Error(data.error||('HTTP '+resp.status));
      var content=data.content||[];
      c.api.push({role:'assistant', content:content.length?content:[{type:'text',text:(data.text||'')}]});
      var toolUses=content.filter(function(b){return b.type==='tool_use';});
      if(data.stop_reason==='tool_use' && toolUses.length){
        var trs=toolUses.map(function(tu){
          if(tu.name==='propose_change'){
            var pid='p'+(++revInit().propSeq);
            revInit().proposals[pid]={action:tu.input, preview:revProposalPreview(tu.input), status:'pending'};
            propIds.push(pid);
            return {type:'tool_result', tool_use_id:tu.id, content:JSON.stringify({status:'awaiting_user_approval', note:'A proposal card with an Approve button is now shown to the user. Ask them to review and approve to apply — do NOT claim it has been applied.', preview:revProposalPreview(tu.input)})};
          }
          if(tu.name==='compute_stats'){ var st=revStats(tu.input); cardsHTML+=revStatsCardHTML(st);
            return {type:'tool_result', tool_use_id:tu.id, content:JSON.stringify(revStatsRound(st))}; }
          var r=revScenario(tu.input); cardsHTML+=revScenarioCardHTML(r);
          return {type:'tool_result', tool_use_id:tu.id, content:JSON.stringify(revScenRound(r))};
        });
        c.api.push({role:'user', content:trs});
        revChatRender(); continue;
      }
      var textOut=content.filter(function(b){return b.type==='text';}).map(function(b){return b.text;}).join('\n').trim() || data.text || '';
      c.thread.push({role:'assistant', text:textOut, cards:cardsHTML, props:propIds}); c.busy=false; revChatRender(); return;
    }
    c.thread.push({role:'assistant', text:'Reached the analysis step limit — try narrowing the question.', cards:cardsHTML, props:propIds}); c.busy=false; revChatRender();
  }catch(err){ c.busy=false; c.thread.push({role:'assistant', text:'⚠️ Analyst unavailable: '+(err.message||err), cards:cardsHTML, props:propIds}); revChatRender(); }
}
// markdown-lite → HTML (headings, tables, bullets, bold/italic/code). Escapes first.
function revMd(s){
  s=String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  function inl(t){ return t.replace(/\*\*([^*]+)\*\*/g,'<b>$1</b>').replace(/`([^`]+)`/g,'<code>$1</code>'); }
  var lines=s.split('\n'), out=[], i=0;
  function cells(r){ return r.replace(/^\s*\|/,'').replace(/\|\s*$/,'').split('|').map(function(x){return x.trim();}); }
  while(i<lines.length){
    var ln=lines[i];
    var cm=ln.match(/^\s*\[\[chart:([a-z\-]+)\]\]\s*$/);   // AI-embedded chart token → app-drawn SVG (real data)
    if(cm){ var cv=revChartSvg(cm[1]); if(cv) out.push('<div class="rev-chart-embed">'+cv+'</div>'); i++; continue; }
    if(/\|/.test(ln) && i+1<lines.length && /^[\s|:\-]+$/.test(lines[i+1]) && /-/.test(lines[i+1])){
      var th=cells(ln).map(function(x){return '<th>'+inl(x)+'</th>';}).join(''); i+=2; var trs=[];
      while(i<lines.length && /\|/.test(lines[i])){ trs.push('<tr>'+cells(lines[i]).map(function(x){return '<td>'+inl(x)+'</td>';}).join('')+'</tr>'); i++; }
      out.push('<table class="rev-md-tbl"><thead><tr>'+th+'</tr></thead><tbody>'+trs.join('')+'</tbody></table>'); continue;
    }
    if(/^#{1,4}\s+/.test(ln)){ out.push('<div class="rev-md-h">'+inl(ln.replace(/^#+\s+/,''))+'</div>'); i++; continue; }
    if(/^\s*---+\s*$/.test(ln)){ out.push('<hr class="rev-md-hr">'); i++; continue; }
    if(/^\s*[-*]\s+/.test(ln)){ var items=[]; while(i<lines.length && /^\s*[-*]\s+/.test(lines[i])){ items.push('<li>'+inl(lines[i].replace(/^\s*[-*]\s+/,''))+'</li>'); i++; } out.push('<ul class="rev-md-ul">'+items.join('')+'</ul>'); continue; }
    if(ln.trim()===''){ out.push('<div class="rev-md-sp"></div>'); i++; continue; }
    out.push('<div class="rev-md-p">'+inl(ln)+'</div>'); i++;
  }
  return out.join('');
}
function revChatRender(){
  var c=revChatInit(), box=document.getElementById('rev-chat-thread'); if(!box) return;
  function esc(t){ return String(t).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
  var h='';
  if(!c.thread.length){ h+='<div class="rev-chat-empty"><div class="rev-chat-empty-t">Ask anything about your revenue</div><div class="rev-chat-empty-s">e.g. "compare June to May", "show me a visual dashboard", "chart net vs budget", "Fridays +5% covers" — answers can include charts, and any answer exports to PDF. Or tap a quick report below.</div></div>'; }
  c.thread.forEach(function(m){
    if(m.role==='user'){ h+='<div class="rev-chat-row rev-chat-u"><div class="rev-chat-bub rev-chat-ub">'+esc(m.text)+'</div></div>'; }
    else { h+='<div class="rev-chat-row rev-chat-a"><div class="rev-chat-bub rev-chat-ab">'+(m.cards||'')+(m.props||[]).map(revProposalCardHTML).join('')+'<div class="rev-chat-md">'+revMd(m.text)+'</div></div></div>'; }
  });
  if(c.busy){ h+='<div class="rev-chat-row rev-chat-a"><div class="rev-chat-bub rev-chat-ab rev-chat-think"><span></span><span></span><span></span></div></div>'; }
  box.innerHTML=h; box.scrollTop=box.scrollHeight;
}

// ══════════════════════════════════════════════
//  CHART ENGINE — inline SVG, no libraries. Charts are drawn from the SAME
//  real data the tables use (the AI never supplies numbers — it only picks
//  WHICH chart to show via a [[chart:name]] token). Brand palette is literal
//  hex so charts also render correctly in the print/PDF window.
// ══════════════════════════════════════════════
var REV_CC={net:'#6B1F2A',budget:'#C9A84C',neg:'#c0392b',prev:'#d4c5b4',grid:'rgba(107,31,42,0.12)',txt:'#8B7355',ink:'#2C1810'};
function revK(n){ n=Number(n)||0; var a=Math.abs(n); if(a>=1e6) return (n/1e6).toFixed(a>=1e7?0:1)+'M'; if(a>=1e3) return Math.round(n/1e3)+'k'; return String(Math.round(n)); }
function revSvgOpen(w,h){ return '<svg class="rev-chart-svg" viewBox="0 0 '+w+' '+h+'" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg" font-family="Inter,Arial,sans-serif">'; }
function revChartBox(title,svg,legend){ return '<div class="rev-chart"><div class="rev-chart-t">'+title+'</div><div class="rev-chart-c">'+svg+'</div>'+(legend?'<div class="rev-chart-lg">'+legend+'</div>':'')+'</div>'; }
function revChartEmpty(title,msg){ return '<div class="rev-chart"><div class="rev-chart-t">'+title+'</div><div class="rev-chart-empty">'+msg+'</div></div>'; }
function revLg(c,t){ return '<span class="rev-lg"><i style="background:'+c+'"></i>'+t+'</span>'; }
function revYAxis(top,padL,padT,plotH,W,padR){ var s=''; for(var g=0; g<=4; g++){ var gv=top*g/4, gy=padT+plotH-(gv/top*plotH); s+='<line x1="'+padL+'" y1="'+gy+'" x2="'+(W-padR)+'" y2="'+gy+'" stroke="'+REV_CC.grid+'"/><text x="'+(padL-6)+'" y="'+(gy+3)+'" font-size="9" fill="'+REV_CC.txt+'" text-anchor="end">'+revK(gv)+'</text>'; } return s; }

// Daily net vs budget — two bars per trading day
function revChartNetBudget(p){
  var m=revMonthData(p), days=m.days.filter(function(d){return d.net!=null;});
  if(!days.length) return revChartEmpty('Daily net vs budget — '+revMonthLabel(p),'No trading days entered yet.');
  var W=Math.max(360,days.length*30+60),H=230,padL=46,padR=12,padT=16,padB=32,plotW=W-padL-padR,plotH=H-padT-padB;
  var max=0; days.forEach(function(d){ max=Math.max(max,d.net||0,d.budget||0); }); var top=(max||1)*1.1, base=padT+plotH;
  function Y(v){ return padT+plotH-(v/top*plotH); }
  var gw=plotW/days.length, bw=Math.min(13,gw/2-2), every=Math.ceil(days.length/16);
  var s=revSvgOpen(W,H)+revYAxis(top,padL,padT,plotH,W,padR);
  days.forEach(function(d,idx){ var cx=padL+gw*idx+gw/2;
    s+='<rect x="'+(cx-bw-1)+'" y="'+Y(d.net)+'" width="'+bw+'" height="'+(base-Y(d.net))+'" fill="'+(d.net>=d.budget?REV_CC.net:REV_CC.neg)+'" rx="1.5"/>';
    s+='<rect x="'+(cx+1)+'" y="'+Y(d.budget)+'" width="'+bw+'" height="'+(base-Y(d.budget))+'" fill="'+REV_CC.budget+'" opacity="0.85" rx="1.5"/>';
    if(idx%every===0||days.length<=16) s+='<text x="'+cx+'" y="'+(H-padB+14)+'" font-size="8.5" fill="'+REV_CC.txt+'" text-anchor="middle">'+d.d+'</text>';
  });
  return revChartBox('Daily net vs budget — '+revMonthLabel(p),s+'</svg>',revLg(REV_CC.net,'Net (actual)')+revLg(REV_CC.budget,'Budget')+revLg(REV_CC.neg,'Net below budget'));
}
// Cumulative net vs budget — two lines, "are we ahead?"
function revChartCumulative(p){
  var m=revMonthData(p); if(!m.windowDay) return revChartEmpty('Cumulative net vs budget — '+revMonthLabel(p),'No trading days entered yet.');
  var rows=[],cn=0,cb=0; for(var d=1; d<=m.windowDay; d++){ var day=m.days[d-1]; cb+=day.budget; if(day.net!=null) cn+=day.net; rows.push({d:d,net:cn,bud:cb}); }
  var W=Math.max(360,rows.length*14+60),H=230,padL=48,padR=14,padT=16,padB=28,plotW=W-padL-padR,plotH=H-padT-padB;
  var max=0; rows.forEach(function(r){ max=Math.max(max,r.net,r.bud); }); var top=(max||1)*1.08;
  function X(i){ return padL+(rows.length<=1?plotW/2:plotW*i/(rows.length-1)); }
  function Y(v){ return padT+plotH-(v/top*plotH); }
  var s=revSvgOpen(W,H)+revYAxis(top,padL,padT,plotH,W,padR);
  s+='<polyline points="'+rows.map(function(r,i){return X(i)+','+Y(r.bud);}).join(' ')+'" fill="none" stroke="'+REV_CC.budget+'" stroke-width="2.5" stroke-dasharray="5 4"/>';
  s+='<polyline points="'+rows.map(function(r,i){return X(i)+','+Y(r.net);}).join(' ')+'" fill="none" stroke="'+REV_CC.net+'" stroke-width="2.5"/>';
  var last=rows[rows.length-1]; s+='<circle cx="'+X(rows.length-1)+'" cy="'+Y(last.net)+'" r="3.2" fill="'+REV_CC.net+'"/>';
  [0,Math.floor((rows.length-1)/2),rows.length-1].forEach(function(i){ if(rows[i]) s+='<text x="'+X(i)+'" y="'+(H-padB+14)+'" font-size="9" fill="'+REV_CC.txt+'" text-anchor="middle">'+rows[i].d+'</text>'; });
  return revChartBox('Cumulative net vs budget — '+revMonthLabel(p),s+'</svg>',revLg(REV_CC.net,'Net cumulative')+revLg(REV_CC.budget,'Budget cumulative'));
}
// Restaurant vs Lounge share — donut
function revChartVenue(p){
  var a=revAreaMTD(p); if(!a.totNet) return revChartEmpty('Revenue share — Restaurant vs Lounge','No venue split entered yet.');
  var rF=a.restNet/a.totNet,lF=1-rF,r=54,cx=82,cy=82,sw=24,C=2*Math.PI*r;
  var s=revSvgOpen(164,164);
  s+='<g transform="rotate(-90 '+cx+' '+cy+')"><circle cx="'+cx+'" cy="'+cy+'" r="'+r+'" fill="none" stroke="'+REV_CC.budget+'" stroke-width="'+sw+'"/><circle cx="'+cx+'" cy="'+cy+'" r="'+r+'" fill="none" stroke="'+REV_CC.net+'" stroke-width="'+sw+'" stroke-dasharray="'+(rF*C)+' '+C+'"/></g>';
  s+='<text x="'+cx+'" y="'+(cy-1)+'" font-size="21" font-weight="700" fill="'+REV_CC.ink+'" text-anchor="middle">'+Math.round(rF*100)+'%</text><text x="'+cx+'" y="'+(cy+14)+'" font-size="9" fill="'+REV_CC.txt+'" text-anchor="middle">Restaurant</text>';
  return revChartBox('Revenue share — Restaurant vs Lounge',s+'</svg>',revLg(REV_CC.net,'Restaurant '+revMoney(a.restNet)+' ('+Math.round(rF*100)+'%)')+revLg(REV_CC.budget,'Scala Lounge '+revMoney(a.lounNet)+' ('+Math.round(lF*100)+'%)'));
}
// Avg net by weekday — this month vs last
function revChartWeekday(p){
  var rv=revReview(p), wks=rv.weekdays.filter(function(w){return w.cur>0||w.prev>0;});
  if(!wks.length) return revChartEmpty('Avg net by weekday','No weekday data yet.');
  var W=Math.max(360,wks.length*64+50),H=220,padL=46,padR=12,padT=16,padB=28,plotW=W-padL-padR,plotH=H-padT-padB;
  var max=0; wks.forEach(function(w){ max=Math.max(max,w.cur,w.prev); }); var top=(max||1)*1.1, base=padT+plotH;
  function Y(v){ return padT+plotH-(v/top*plotH); }
  var gw=plotW/wks.length, bw=Math.min(18,gw/2-4);
  var s=revSvgOpen(W,H)+revYAxis(top,padL,padT,plotH,W,padR);
  wks.forEach(function(w,idx){ var cx=padL+gw*idx+gw/2;
    s+='<rect x="'+(cx-bw-1)+'" y="'+Y(w.prev)+'" width="'+bw+'" height="'+(base-Y(w.prev))+'" fill="'+REV_CC.prev+'" rx="1.5"/>';
    s+='<rect x="'+(cx+1)+'" y="'+Y(w.cur)+'" width="'+bw+'" height="'+(base-Y(w.cur))+'" fill="'+REV_CC.net+'" rx="1.5"/>';
    s+='<text x="'+cx+'" y="'+(H-padB+14)+'" font-size="9" fill="'+REV_CC.txt+'" text-anchor="middle">'+w.wd.slice(0,3)+'</text>';
  });
  return revChartBox('Avg net by weekday',s+'</svg>',revLg(REV_CC.prev,revMonthLabel(rv.prevPeriod).split(' ')[0])+revLg(REV_CC.net,revMonthLabel(p).split(' ')[0]));
}
// Daypart revenue (MTD) — only meaningful once lunch/dinner split is entered
function revChartDaypart(p){
  var a=revAreaMTD(p), cats=[['Rest·Lunch',a.rlNet,REV_CC.net],['Rest·Dinner',a.rdNet,REV_CC.net],['Scala·Lunch',a.llNet,REV_CC.budget],['Scala·Dinner',a.ldNet,REV_CC.budget]];
  if(!cats.some(function(c){return c[1]>0;})) return revChartEmpty('Daypart revenue (MTD)','No daypart split entered yet.');
  var W=420,H=210,padL=48,padR=12,padT=14,padB=34,plotW=W-padL-padR,plotH=H-padT-padB;
  var max=0; cats.forEach(function(c){max=Math.max(max,c[1]);}); var top=(max||1)*1.14, base=padT+plotH;
  function Y(v){ return padT+plotH-(v/top*plotH); }
  var gw=plotW/cats.length, bw=Math.min(46,gw-22);
  var s=revSvgOpen(W,H)+revYAxis(top,padL,padT,plotH,W,padR);
  cats.forEach(function(c,idx){ var cx=padL+gw*idx+gw/2;
    s+='<rect x="'+(cx-bw/2)+'" y="'+Y(c[1])+'" width="'+bw+'" height="'+(base-Y(c[1]))+'" fill="'+c[2]+'" rx="2"/>';
    s+='<text x="'+cx+'" y="'+(Y(c[1])-4)+'" font-size="8.5" fill="'+REV_CC.txt+'" text-anchor="middle">'+revK(c[1])+'</text>';
    s+='<text x="'+cx+'" y="'+(H-padB+14)+'" font-size="8.5" fill="'+REV_CC.txt+'" text-anchor="middle">'+c[0]+'</text>';
  });
  return revChartBox('Daypart revenue (MTD)',s+'</svg>',revLg(REV_CC.net,'Restaurant')+revLg(REV_CC.budget,'Scala Lounge'));
}
// Dispatcher — used both by the on-page dashboard and by AI [[chart:name]] tokens.
function revChartSvg(name){
  var p=revInit().period;
  switch(String(name)){
    case 'net-vs-budget': return revChartNetBudget(p);
    case 'mtd-cumulative': return revChartCumulative(p);
    case 'venue-split': return revChartVenue(p);
    case 'weekday': return revChartWeekday(p);
    case 'daypart': return revChartDaypart(p);
    default: return '';
  }
}
function revToggleCharts(){ var R=revInit(); R.showCharts=(R.showCharts===false); renderMain(); }
function revDashboard(p){
  var R=revInit();
  if(R.showCharts===false) return '<div class="rev-section-h">Dashboard<button class="rev-btn rev-btn-sm" onclick="revToggleCharts()">Show charts</button></div>';
  var a=revAreaMTD(p), anyDP=(a.rlNet+a.rdNet+a.llNet+a.ldNet)>0;
  var parts=[revChartNetBudget(p),revChartCumulative(p),revChartVenue(p),revChartWeekday(p)];
  if(anyDP) parts.push(revChartDaypart(p));
  return '<div class="rev-section-h">Dashboard<button class="rev-btn rev-btn-sm" onclick="revToggleCharts()">Hide</button><button class="rev-btn rev-btn-sm" onclick="revExportMonth()">&#128190; Export PDF</button></div><div class="rev-dash">'+parts.join('')+'</div>';
}

// ══════════════════════════════════════════════
//  EXPORT — open a branded print window; the user picks "Save as PDF".
//  SVG charts and HTML tables both render in the print window.
// ══════════════════════════════════════════════
function revPrintCss(){
  return 'body{font-family:Inter,Arial,sans-serif;color:#2C1810;margin:0;padding:28px 32px;background:#fff}'
    +'.rep-hd{display:flex;align-items:center;justify-content:space-between;border-bottom:3px solid #6B1F2A;padding-bottom:12px;margin-bottom:18px}'
    +'.rep-hd .b{font-family:Georgia,serif;font-size:22px;font-weight:700;color:#6B1F2A;letter-spacing:.5px}'
    +'.rep-hd .s{font-size:12px;color:#4F4535}.rep-hd .t{text-align:right;font-size:13px;color:#5C3D2E}'
    +'h2{font-size:16px;color:#6B1F2A;margin:18px 0 10px}'
    +'.rep-kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:8px}'
    +'.rep-kpi{border:1px solid rgba(107,31,42,.15);border-radius:8px;padding:10px 12px}'
    +'.rep-k{font-size:10px;text-transform:uppercase;letter-spacing:.5px;color:#4F4535}.rep-v{font-size:18px;font-weight:700;margin:3px 0}.rep-s{font-size:11px;color:#5C3D2E}'
    +'.rep-charts{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin:12px 0}'
    +'.rev-chart{border:1px solid rgba(107,31,42,.15);border-radius:8px;padding:10px 12px}'
    +'.rev-chart-t{font-weight:600;font-size:12px;color:#5C3D2E;margin-bottom:6px}.rev-chart-svg{width:100%;height:auto;display:block}'
    +'.rev-chart-lg{display:flex;flex-wrap:wrap;gap:10px;margin-top:6px;font-size:10px;color:#4F4535}'
    +'.rev-lg{display:inline-flex;align-items:center;gap:4px}.rev-lg i{width:10px;height:10px;border-radius:2px;display:inline-block}'
    +'.rev-chart-empty{padding:20px;text-align:center;color:#4F4535;font-size:11px}'
    +'table{width:100%;border-collapse:collapse;font-size:12px;margin:6px 0 14px}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid rgba(107,31,42,.1)}th{color:#4F4535;font-size:10px;text-transform:uppercase;letter-spacing:.4px}'
    +'.rev-md-h{font-weight:700;color:#6B1F2A;margin:12px 0 6px;font-size:14px}.rev-md-ul{margin:6px 0 6px 18px}.rev-md-p{margin:4px 0;font-size:13px;line-height:1.5}.rev-md-tbl td,.rev-md-tbl th{font-size:12px}'
    +'.rev-chart-embed{max-width:460px;margin:10px 0}.rev-scen-card{border:1px solid rgba(107,31,42,.15);border-radius:8px;padding:8px 10px;margin:8px 0;font-size:12px}'
    +'@media print{.rep-charts{grid-template-columns:1fr 1fr}}';
}
function revPrintReport(title,bodyHTML){
  var w=window.open('','_blank'); if(!w){ alert('Allow pop-ups for this site to export to PDF.'); return; }
  var base=location.origin+location.pathname.replace(/[^/]*$/,'');
  var when=new Date().toLocaleString('en-GB',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
  var hd='<div class="rep-hd"><div><img src="'+base+'robertos-logo-burgundy.svg" style="height:34px" onerror="this.style.display=\'none\'"><div class="b">ROBERTO\'S DIFC</div><div class="s">Revenue report</div></div><div class="t">'+title+'<br><span class="s">Generated '+when+'</span></div></div>';
  w.document.write('<!doctype html><html><head><meta charset="utf-8"><title>'+title+'</title><style>'+revPrintCss()+'</style></head><body>'+hd+bodyHTML+'</body></html>');
  w.document.close(); setTimeout(function(){ try{ w.focus(); w.print(); }catch(e){} },350);
}
function revExportMonth(){
  var p=revInit().period, m=revMonthData(p), rv=revReview(p), a=revAreaMTD(p);
  var toB=m.budgetToDate?Math.round(m.mtdNet/m.budgetToDate*100):0;
  function kpi(k,v,s){ return '<div class="rep-kpi"><div class="rep-k">'+k+'</div><div class="rep-v">'+v+'</div><div class="rep-s">'+s+'</div></div>'; }
  var fcBasis=revForecastBasis(rv);
  var kpis='<div class="rep-kpis">'+kpi('MTD net sales',revMoney(m.mtdNet),m.tradingDays+' trading days')+kpi('Budget to date',revMoney(m.budgetToDate),toB+'% achieved')+kpi('Full-month forecast',revMoney(rv.forecast),revPct(rv.vsBudgetPct)+' vs budget'+(fcBasis?' &middot; '+fcBasis:''))+kpi('Avg spend / cover',revMoney(rv.spendCover.cur),revPct(rv.spendCover.chg)+' vs last month')+'</div>';
  var anyDP=(a.rlNet+a.rdNet+a.llNet+a.ldNet)>0;
  var charts='<div class="rep-charts">'+revChartNetBudget(p)+revChartCumulative(p)+revChartVenue(p)+revChartWeekday(p)+(anyDP?revChartDaypart(p):'')+'</div>';
  var rPct=a.totNet?Math.round(a.restNet/a.totNet*100):0;
  var areaTbl='<h2>By area (MTD)</h2><table><thead><tr><th>Area</th><th>Revenue</th><th>Share</th><th>Covers</th><th>Avg/cover</th></tr></thead><tbody>'
    +'<tr><td>Restaurant</td><td>'+revMoney(a.restNet)+'</td><td>'+rPct+'%</td><td>'+a.restCov+'</td><td>'+(a.restCov?revMoney(a.restNet/a.restCov).replace('AED ',''):'—')+'</td></tr>'
    +'<tr><td>Scala Lounge &amp; Bar</td><td>'+revMoney(a.lounNet)+'</td><td>'+(100-rPct)+'%</td><td>'+a.lounCov+'</td><td>'+(a.lounCov?revMoney(a.lounNet/a.lounCov).replace('AED ',''):'—')+'</td></tr>'
    +'<tr><td><b>Total</b></td><td><b>'+revMoney(a.totNet)+'</b></td><td>100%</td><td>'+a.totCov+'</td><td>'+(a.totCov?revMoney(a.totNet/a.totCov).replace('AED ',''):'—')+'</td></tr></tbody></table>';
  var proj='<h2>Full-month projection</h2><table><tbody><tr><td>Actual MTD</td><td>'+revMoney(rv.mtd)+'</td></tr><tr><td>Projected ('+rv.remaining+' remaining days &mdash; '+revProjRateLabel(rv)+')</td><td>'+revMoney(rv.projected)+'</td></tr><tr><td><b>Forecast — full month</b></td><td><b>'+revMoney(rv.forecast)+'</b></td></tr><tr><td>vs Budget ('+revMoney(rv.budgetTotal)+')</td><td>'+revMoney(rv.vsBudget)+' · '+revPct(rv.vsBudgetPct)+'</td></tr></tbody></table>';
  revPrintReport(revMonthLabel(p),'<h2>'+revMonthLabel(p)+' — overview</h2>'+revUnfiledBanner(p)+kpis+charts+areaTbl+proj);
}
function revChatLastAssistant(){ var c=revChatInit(); for(var i=c.thread.length-1;i>=0;i--){ if(c.thread[i].role==='assistant') return c.thread[i]; } return null; }
function revChatExport(){
  var last=revChatLastAssistant();
  if(!last){ alert('Ask the analyst something first, then export.'); return; }
  revPrintReport('Revenue analysis — '+revMonthLabel(revInit().period),(last.cards||'')+'<div>'+revMd(last.text)+'</div>');
}
function revChatCopy(){
  var last=revChatLastAssistant();
  if(!last){ alert('Ask the analyst something first.'); return; }
  var t=last.text||'';
  function ok(){ var b=document.getElementById('rev-chat-copy'); if(b){ var o=b.textContent; b.textContent='Copied'; setTimeout(function(){b.textContent=o;},1400); } }
  if(navigator.clipboard&&navigator.clipboard.writeText){ navigator.clipboard.writeText(t).then(ok,function(){ alert('Copy failed — select the text manually.'); }); }
  else { var ta=document.createElement('textarea'); ta.value=t; document.body.appendChild(ta); ta.select(); try{document.execCommand('copy');ok();}catch(e){} document.body.removeChild(ta); }
}

// CLOSING REPORT module (cl* functions) extracted to foh-closing.js — loaded via <script> after this one.
// ── Operations page (ops*) extracted to foh-ops.js — loaded via <script> after foh-closing.js. ──

// ── Render ──
function renderRevenue(){
  var R=revInit();
  if(!R.loaded){ if(!R.loading) loadRevenue(); return '<div class="loading">Loading revenue…</div>'; }
  if(R.tablesMissing){ return '<div class="rev-wrap"><div class="rev-setup"><div class="rev-h">Revenue module — setup needed</div><p>The revenue tables aren\'t in the database yet. In the Supabase SQL Editor (project paoaivwtkzujmrgrfjuq) run <b>revenue-schema.sql</b> then <b>revenue-seed-history.sql</b>, then reopen this tab.</p></div></div>'; }
  if(R.view==='year') return revRenderYear();
  if(R.view==='forecast') return revRenderForecast();
  return revRenderMonth();
}
function revBar(pct){ var w=Math.max(0,Math.min(100,Math.round(pct))); return '<div class="rev-bar"><div class="rev-bar-fill" style="width:'+w+'%"></div></div>'; }
// A month with no nights but a finance total. The normal Month view is built entirely out of
// nightly rows — MTD, the grid, the review, the projection, the charts — so rendering it here
// would print "AED 0" over a month that really took millions, and a forecast built from
// nothing. It gets its own panel: the figures we have, named for exactly what they are.
function revRenderMonthlyOnly(p){
  var r=revMonthlyRow(p), h=[];
  h.push('<div class="rev-wrap">');
  h.push('<div class="rev-toolbar"><div class="rev-nav"><button class="rev-btn" onclick="revStep(-1)">&#8592;</button><span class="rev-period">'+revMonthLabel(p)+'</span><button class="rev-btn" onclick="revStep(1)">&#8594;</button></div>'
    +'<div class="rev-views"><button class="rev-vtab active" onclick="revSetView(\'month\')">Month</button><button class="rev-vtab" onclick="revSetView(\'year\')">Year</button><button class="rev-vtab" onclick="revSetView(\'forecast\')">Forecast</button><button class="rev-btn rev-ai-btn" onclick="revChatOpen()">&#9733; Ask / Reports</button></div></div>');
  if(r.status==='closed'){
    h.push('<div class="rev-setup"><div class="rev-h">'+revMonthLabel(p)+' &mdash; closed</div>'
      +'<p>The venue did not trade this month, so there is no revenue to show. This is not missing data.</p>'
      +(r.note?'<p>'+clEsc(r.note)+'</p>':'')
      +(r.source?'<p class="rev-mut" style="font-size:12px">Source: '+clEsc(r.source)+'</p>':'')+'</div></div>');
    return h.join('');
  }
  var net=Number(r.net_actual)||0, f=Number(r.food_net||0), b=Number(r.bev_net||0), t=Number(r.tobacco_net||0);
  var hasSplit=(r.food_net!=null||r.bev_net!=null);
  // The reason first — before the figure, so it is read before the number is judged.
  if(r.note) h.push('<div style="background:rgba(107,31,42,.06);border-left:3px solid #6B1F2A;border-radius:4px;padding:10px 14px;margin:0 0 12px;font-size:13px;line-height:1.5"><b>'+clEsc(r.note)+'</b></div>');
  h.push('<div style="background:rgba(201,168,76,.10);border:1px solid rgba(201,168,76,.45);color:#775E1B;border-radius:6px;padding:10px 14px;margin:0 0 12px;font-size:13px;line-height:1.5">'
    +'&#9888; <b>Monthly total only &mdash; no night-by-night detail.</b> This month pre-dates the app, so it has one figure from the finance record rather than a filed closing report for each night. '
    +'There is no daily grid, no covers, no average spend and no forecast for it, because none of that was ever recorded.</div>');
  h.push('<div class="rev-cards">');
  h.push('<div class="rev-card"><div class="rev-k">Net sales &mdash; month</div><div class="rev-v">'+revMoney(net)+'</div><div class="rev-sub">'+revMonthLabel(p)+(r.trading_days!=null?(' &middot; '+r.trading_days+' trading night'+(Number(r.trading_days)===1?'':'s')):'')+'</div></div>');
  if(hasSplit){
    h.push('<div class="rev-card"><div class="rev-k">Food</div><div class="rev-v">'+revMoney(f)+'</div><div class="rev-sub">'+(net?Math.round(f/net*100):0)+'% of net</div></div>');
    h.push('<div class="rev-card"><div class="rev-k">Beverage</div><div class="rev-v">'+revMoney(b)+'</div><div class="rev-sub">'+(net?Math.round(b/net*100):0)+'% of net</div></div>');
    h.push('<div class="rev-card"><div class="rev-k">Tobacco</div><div class="rev-v">'+revMoney(t)+'</div><div class="rev-sub">'+(net?(t/net*100).toFixed(1):0)+'% of net</div></div>');
  }
  h.push('</div>');
  if(hasSplit){
    h.push('<div class="rev-section-h">Sales mix &mdash; '+revMonthLabel(p)+'</div>');
    h.push('<div class="rev-grid-wrap"><table class="rev-grid"><thead><tr><th>Category</th><th>Net sales</th><th>Share</th></tr></thead><tbody>');
    [['Food',f],['Beverage',b],['Tobacco',t]].forEach(function(x){
      h.push('<tr><td class="rev-day">'+x[0]+'</td><td>'+revMoney(x[1])+'</td><td>'+(net?Math.round(x[1]/net*100)+'%':'&mdash;')+'</td></tr>');
    });
    h.push('<tr class="rev-total"><td>Total net</td><td>'+revMoney(f+b+t)+'</td><td>100%</td></tr>');
    h.push('</tbody></table></div>');
  }
  h.push('<div class="rev-alloc rev-mut" style="display:block;margin:10px 0 0;font-size:12px">Source: <b>'+clEsc(r.source||'not recorded')+'</b>. Net sales are Simphony\'s VAT-exclusive figure &mdash; the same basis as the months the app records itself.</div>');
  h.push('</div>');
  return h.join('');
}
function revRenderMonth(){
  var R=revInit(), p=R.period, m=revMonthData(p), rv=revReview(p);
  // No nights, but a finance total exists → the monthly panel. Checked before anything else,
  // because everything below this line assumes nightly rows.
  var kind=revMonthKind(p);
  if(kind==='monthly'||kind==='closed') return revRenderMonthlyOnly(p);
  var toBudget = m.budgetToDate? Math.round(m.mtdNet/m.budgetToDate*100):0;
  var h=[];
  h.push('<div class="rev-wrap">');
  // toolbar
  h.push('<div class="rev-toolbar"><div class="rev-nav"><button class="rev-btn" onclick="revStep(-1)">&#8592;</button><span class="rev-period">'+revMonthLabel(p)+'</span><button class="rev-btn" onclick="revStep(1)">&#8594;</button><button class="rev-btn" onclick="revAddMonth()">+ Add month</button></div>'
    +'<div class="rev-views"><button class="rev-vtab active" onclick="revSetView(\'month\')">Month</button><button class="rev-vtab" onclick="revSetView(\'year\')">Year</button><button class="rev-vtab" onclick="revSetView(\'forecast\')">Forecast</button><button class="rev-btn rev-ai-btn" onclick="revChatOpen()">&#9733; Ask / Reports</button></div></div>');
  // monthly budget — enter once, auto-distributes across days by weekday pattern (editable per day)
  var mb=revMonthlyBudget(p), allocD=m.budgetTotal-(mb||0), onBudget=(mb!=null&&Math.abs(allocD)<1);
  h.push('<div class="rev-budget-bar">'
    +'<label class="rev-lbl" style="margin:0">Monthly budget</label>'
    +'<input id="rev-monthly-budget" type="number" inputmode="decimal" class="rev-inp" style="width:150px" value="'+(mb!=null?mb:'')+'" placeholder="e.g. 2000000" onkeydown="if(event.key===\'Enter\')revSaveMonthlyBudget()">'
    +'<button class="rev-btn" onclick="revSaveMonthlyBudget()">Set</button>'
    +(mb!=null
      ? (onBudget
          ? '<span class="rev-alloc rev-pos">Allocated '+revMoney(m.budgetTotal)+' = budget &#10003;</span>'
          : '<span class="rev-alloc">Allocated '+revMoney(m.budgetTotal)+' / budget '+revMoney(mb)+' <b>('+(allocD>=0?'+':'−')+revMoney(Math.abs(allocD)).replace('AED ','')+')</b></span>')
      : '<span class="rev-alloc rev-mut">Distributes across days by weekday pattern. Leave empty to use the rates pattern.</span>')
    +'</div>');
  // Monthly target, beside the budget. revMonthlyTargetBar - the Forecast tab cannot reach the
  // month in service, so without this the running month's target is unreachable from the app.
  var mt=(R.targets&&R.targets[p])||0;
  h.push('<div class="rev-budget-bar">'
    +'<label class="rev-lbl" style="margin:0">Monthly target</label>'
    +'<input id="rev-monthly-target" type="number" inputmode="decimal" class="rev-inp" style="width:150px" value="'+(mt>0?mt:'')+'" placeholder="e.g. 2000000" onkeydown="if(event.key===&#39;Enter&#39;)revSaveMonthlyTarget()">'
    +'<button class="rev-btn" onclick="revSaveMonthlyTarget()">Set</button>'
    +(mt>0
      ? '<span class="rev-alloc rev-mut">The internal stretch. The <b>budget</b> above is what the month is judged on.</span>'
      : '<span class="rev-alloc rev-mut">No target set for this month. Leave empty to keep it that way.</span>')
    +'</div>');
  // Trust guard: name any ended nights with no closing report, so MTD is never silently short.
  h.push(revUnfiledBanner(p));
  // Trust guard: name any night that booked revenue against a zero budget (a Sunday buyout),
  // so its "outperformance" is never read as real.
  h.push(revNoBudgetBanner(p));
  // Catch-up: what the rest of the month must take to land on budget, weekday-weighted.
  var req=revRequired(p,m);
  h.push(revRequiredBanner(req,m));
  // summary cards
  h.push('<div class="rev-cards">');
  h.push('<div class="rev-card"><div class="rev-k">MTD net sales</div><div class="rev-v">'+revMoney(m.mtdNet)+'</div><div class="rev-sub">'+m.tradingDays+' trading days</div></div>');
  h.push('<div class="rev-card"><div class="rev-k">Budget to date</div><div class="rev-v">'+revMoney(m.budgetToDate)+'</div>'+revBar(toBudget)+'<div class="rev-sub '+(m.mtdNet>=m.budgetToDate?'rev-pos':'rev-neg')+'">'+toBudget+'% of budget</div></div>');
  var fcBasis=revForecastBasis(rv);
  h.push('<div class="rev-card"><div class="rev-k">Full-month forecast</div><div class="rev-v">'+revMoney(rv.forecast)+'</div><div class="rev-sub '+revPctClass(rv.vsBudgetPct)+'">'+revPct(rv.vsBudgetPct)+' vs budget</div>'+(fcBasis?'<div class="rev-sub" style="margin-top:2px">'+fcBasis+'</div>':'')+'</div>');
  h.push('<div class="rev-card"><div class="rev-k">Avg spend / cover</div><div class="rev-v">'+revMoney(rv.spendCover.cur)+'</div><div class="rev-sub '+revPctClass(rv.spendCover.chg)+'">'+revPct(rv.spendCover.chg)+' vs '+revMonthLabel(rv.prevPeriod).split(' ')[0]+'</div></div>');
  h.push('</div>');
  // visual dashboard (charts) — collapsible
  h.push(revDashboard(p));
  // by area (MTD) — Restaurant vs Scala, with % share
  var area=revAreaMTD(p);
  var rPct=area.totNet?Math.round(area.restNet/area.totNet*100):0, lPct=area.totNet?(100-rPct):0;
  function share(net){ return area.totNet?Math.round(net/area.totNet*100)+'%':'—'; }
  function arow(name,net,cov){ return '<tr><td class="rev-day">'+name+'</td><td>'+revMoney(net)+'</td><td>'+share(net)+'</td><td>'+cov+'</td><td>'+(cov?revMoney(net/cov).replace('AED ',''):'—')+'</td></tr>'; }
  h.push('<div class="rev-section-h">By area — '+revMonthLabel(p)+' (MTD) · Lounge vs Restaurant</div>');
  if(area.totNet) h.push('<div class="rev-split"><div class="rev-split-r" style="width:'+rPct+'%">Restaurant '+rPct+'%</div><div class="rev-split-l" style="width:'+lPct+'%">Lounge '+lPct+'%</div></div>');
  h.push('<div class="rev-grid-wrap"><table class="rev-grid"><thead><tr><th>Area</th><th>Revenue</th><th>Share</th><th>Covers</th><th>Avg / cover</th></tr></thead><tbody>');
  h.push(arow('Restaurant',area.restNet,area.restCov));
  h.push(arow('Scala Lounge &amp; Bar',area.lounNet,area.lounCov));
  h.push('<tr class="rev-total"><td>Total venue</td><td>'+revMoney(area.totNet)+'</td><td>100%</td><td>'+area.totCov+'</td><td>'+(area.totCov?revMoney(area.totNet/area.totCov).replace('AED ',''):'—')+'</td></tr>');
  h.push('</tbody></table></div>');
  // by area & daypart (only once daypart data is entered)
  var anyDP=(area.rlNet+area.rdNet+area.llNet+area.ldNet+area.rlCov+area.rdCov+area.llCov+area.ldCov)>0;
  if(anyDP){
    function drow(name,net,cov){ return '<tr><td class="rev-day">'+name+'</td><td>'+revMoney(net)+'</td><td>'+share(net)+'</td><td>'+cov+'</td><td>'+(cov?revMoney(net/cov).replace('AED ',''):'—')+'</td></tr>'; }
    h.push('<div class="rev-section-h">By area &amp; daypart (MTD)</div>');
    h.push('<div class="rev-grid-wrap"><table class="rev-grid"><thead><tr><th>Area · daypart</th><th>Revenue</th><th>Share</th><th>Covers</th><th>Avg / cover</th></tr></thead><tbody>');
    h.push(drow('Restaurant · Lunch',area.rlNet,area.rlCov));
    h.push(drow('Restaurant · Dinner',area.rdNet,area.rdCov));
    h.push(drow('Scala · Lunch',area.llNet,area.llCov));
    h.push(drow('Scala · Dinner',area.ldNet,area.ldCov));
    h.push('</tbody></table></div>');
  }
  // month grid
  h.push('<div class="rev-section-h">Daily — '+revMonthLabel(p)+'</div>');
  h.push('<div class="rev-grid-wrap rev-grid-scroll"><table class="rev-grid"><thead><tr><th>Day</th><th>Net (actual)</th><th>Budget</th>'+(req?'<th>Required</th>':'')+'<th>vs Budget</th><th>Covers</th><th>Avg/cover</th></tr></thead><tbody>');
  m.days.forEach(function(d){
    var sun=d.closed; // Sunday — normally closed, but enterable if opened (e.g. private event)
    var noBudget=(sun && d.budget===0);
    var vsCls=(!noBudget && d.vsBudget!=null)?(d.vsBudget>=0?'rev-pos':'rev-neg'):'';
    var netCell=d.net!=null?revMoney(d.net):'<span class="rev-add">+ enter'+(sun?' (Sun)':'')+'</span>';
    var budgetCell=noBudget?'<span class="rev-mut">—</span>':revMoney(d.budget);
    var vsCell=(noBudget||d.vsBudget==null)?'—':((d.vsBudget>=0?'+':'')+revMoney(d.vsBudget).replace('AED ',''));
    h.push('<tr onclick="revEditDay(\''+d.date+'\')"'+(sun?' class="rev-sun"':'')+'>'
      +'<td class="rev-day">'+d.weekday.slice(0,3)+' '+d.d+'</td>'
      +'<td>'+netCell+'</td>'
      +'<td class="rev-mut">'+budgetCell+'</td>'
      +(req?'<td style="font-weight:600;color:var(--vino,#6B1F2A)">'+(req.byDay[d.d]==null?'<span class="rev-mut" style="font-weight:400">—</span>':(req.met?'<span class="rev-pos">met</span>':revMoney(req.byDay[d.d])))+'</td>':'')
      +'<td class="'+vsCls+'">'+vsCell+'</td>'
      +'<td>'+(d.totalCov!=null?d.totalCov:'—')+'</td>'
      +'<td>'+(d.avgCover!=null?revMoney(d.avgCover).replace('AED ',''):'—')+'</td></tr>');
  });
  // The MTD row compares like with like: in the month in service, net so far against the budget
  // of the nights up to the last filed one (budgetToDate) - never against the full month.
  var mst=revMonthState(p), toDateRow=(mst==='current' && m.tradingDays>0);
  var mtdBudget=toDateRow?m.budgetToDate:m.budgetTotal;
  var mtdVs=(mst!=='future' && m.tradingDays>0)?(m.mtdNet-mtdBudget):null;
  h.push('<tr class="rev-total"><td>MTD</td><td>'+revMoney(m.mtdNet)+'</td><td>'+revMoney(mtdBudget)+'</td>'
    +(req?'<td>'+(req.met?'met':revMoney(req.gap))+'</td>':'')
    +'<td class="'+(mtdVs==null?'':(mtdVs>=0?'rev-pos':'rev-neg'))+'">'+(mtdVs==null?'':((mtdVs>=0?'+':'')+revMoney(mtdVs).replace('AED ','')))+'</td><td colspan="2"></td></tr>');

  h.push('</tbody></table></div>');
  if(toDateRow){
    var lastD=m.days[m.windowDay-1];
    h.push('<div class="rev-mut" style="font-size:12px;margin:6px 2px 0;line-height:1.5">MTD budget runs through '+lastD.weekday.slice(0,3)+' '+lastD.d+', the last night filed. Month budget '+revMoney(m.budgetTotal)+' = '+revMoney(m.budgetToDate)+' to date + '+revMoney(m.budgetTotal-m.budgetToDate)+' still to come.</div>');
  }
  // Review
  h.push('<div class="rev-section-h">Review — '+revMonthLabel(p)+' vs '+revMonthLabel(rv.prevPeriod)+' (matched window, through day '+rv.windowDay+')</div>');
  function rrow(label,o,money){ return '<tr><td>'+label+'</td><td>'+(money?revMoney(o.prev):Math.round(o.prev).toLocaleString())+'</td><td>'+(money?revMoney(o.cur):Math.round(o.cur).toLocaleString())+'</td><td class="'+revPctClass(o.chg)+'">'+revPct(o.chg)+'</td></tr>'; }
  h.push('<div class="rev-grid-wrap"><table class="rev-grid"><thead><tr><th>Metric</th><th>'+revMonthLabel(rv.prevPeriod).split(' ')[0]+'</th><th>'+revMonthLabel(p).split(' ')[0]+'</th><th>Change</th></tr></thead><tbody>');
  h.push('<tr><td>Trading days</td><td>'+rv.tradingDays.prev+'</td><td>'+rv.tradingDays.cur+'</td><td class="'+(rv.tradingDays.cur===rv.tradingDays.prev?'rev-mut':'rev-neg')+'">'+(rv.tradingDays.cur===rv.tradingDays.prev?'matched':'not matched')+'</td></tr>');
  h.push(rrow('Net sales',rv.net,true));
  h.push(rrow('Avg net / day',rv.avgDay,true));
  h.push(rrow('Covers',rv.covers,false));
  h.push(rrow('Avg spend / cover',rv.spendCover,true));
  h.push(rrow('Restaurant spend/cover',rv.venueRest,true));
  h.push(rrow('Lounge spend/cover',rv.venueLoun,true));
  h.push('</tbody></table></div>');
  if(rv.tradingDays.cur!==rv.tradingDays.prev) h.push('<div class="rev-alloc rev-mut" style="display:block;margin:8px 2px 0;font-size:12px">The two windows do not hold the same number of trading nights (<b>'+rv.tradingDays.prev+'</b> vs <b>'+rv.tradingDays.cur+'</b>) &mdash; Sundays and any closed night are not counted. <b>Net sales</b> and <b>Covers</b> above are raw totals over unequal nights, so read <b>Avg net / day</b> and <b>Avg spend / cover</b> as the like-for-like comparison.</div>');
  // weekday averages
  h.push('<div class="rev-section-h">Avg net by weekday (apples-to-apples)</div>');
  h.push('<div class="rev-grid-wrap"><table class="rev-grid"><thead><tr><th>Weekday</th><th>'+revMonthLabel(rv.prevPeriod).split(' ')[0]+' avg</th><th>'+revMonthLabel(p).split(' ')[0]+' avg</th><th>Change</th></tr></thead><tbody>');
  rv.weekdays.forEach(function(w){ h.push('<tr><td>'+w.wd+'</td><td>'+revMoney(w.prev)+'</td><td>'+revMoney(w.cur)+'</td><td class="'+revPctClass(w.chg)+'">'+revPct(w.chg)+'</td></tr>'); });
  h.push('</tbody></table></div>');
  // projection
  h.push('<div class="rev-section-h">Full-month projection</div>');
  h.push('<div class="rev-proj">'
    +'<div class="rev-proj-row"><span>Actual MTD</span><b>'+revMoney(rv.mtd)+'</b></div>'
    +'<div class="rev-proj-row"><span>Projected — '+rv.remaining+' remaining days ('+revProjRateLabel(rv)+')</span><b>'+revMoney(rv.projected)+'</b></div>'
    +'<div class="rev-proj-row rev-proj-fore"><span>Forecast — full month</span><b>'+revMoney(rv.forecast)+'</b></div>'
    +'<div class="rev-proj-row"><span>vs Budget ('+revMoney(rv.budgetTotal)+')</span><b class="'+revPctClass(rv.vsBudgetPct)+'">'+revMoney(rv.vsBudget)+' · '+revPct(rv.vsBudgetPct)+'</b></div>');
  // Monthly target — the internal stretch. The BUDGET is the benchmark the board judges the
  // month on (Francesco, 17 Jul 2026), so the target sits beneath it as a quieter second line
  // rather than competing with it. It lives in rev_targets alongside monthly_budget, but was
  // only ever visible in the Forecast tab and the AI chat — so a month could be running half a
  // million short of target with the Month view showing nothing at all.
  var T=(R.targets&&R.targets[p])||0;
  if(T>0){
    var vsT=rv.forecast-T, vsTPct=T?vsT/T:'';
    h.push('<div class="rev-proj-row"><span>vs Target ('+revMoney(T)+') <span class="rev-mut">· internal</span></span><b class="'+revPctClass(vsTPct)+'">'+revMoney(vsT)+' · '+revPct(vsTPct)+'</b></div>');
  }
  h.push('</div>');
  // Reconcile the two benchmarks in words. They are different numbers in the same table and
  // nothing on screen has ever said how they relate, so the gap between them is spelled out.
  if(T>0 && mb!=null && Math.abs(T-mb)>=1){
    h.push('<div class="rev-alloc rev-mut" style="display:block;margin:8px 2px 0;font-size:12px">The target is <b>'+revMoney(Math.abs(T-mb)).replace('AED ','')+'</b> '+(T>mb?'above':'below')+' the monthly budget. The <b>budget</b> is the benchmark the month is judged on; the <b>target</b> is the internal stretch.</div>');
  } else if(T>0 && mb!=null){   // revTgtEqBudget — target and budget are the SAME figure this
    // month, so the two rows above print an identical number. Without a line here that reads as
    // a copy-paste error on screen, which is exactly what the reconciliation sentence exists to
    // prevent. Say they match rather than hiding the target row: a benchmark that silently
    // disappears is worse than one that repeats.
    h.push('<div class="rev-alloc rev-mut" style="display:block;margin:8px 2px 0;font-size:12px">The <b>target</b> matches the monthly budget this month, so both rows above show the same figure. The <b>budget</b> is the benchmark the month is judged on; the <b>target</b> is the internal stretch.</div>');
  } else if(T>0 && mb==null){
    h.push('<div class="rev-alloc rev-mut" style="display:block;margin:8px 2px 0;font-size:12px">No monthly budget is set, so the budget above comes from the weekday rates pattern. The <b>target</b> is the internal stretch.</div>');
  }
  h.push('<div id="rev-ai-out" class="rev-ai-out" style="display:none"></div>');
  h.push('</div>');
  return h.join('');
}
function revRenderYear(){
  var R=revInit(), year=revYearOf(R.period); var h=[];
  h.push('<div class="rev-wrap">');
  h.push('<div class="rev-toolbar"><div class="rev-nav"><button class="rev-btn" onclick="revSetPeriod(\''+(parseInt(year)-1)+'-01\')">&#8592;</button><span class="rev-period">'+year+'</span><button class="rev-btn" onclick="revSetPeriod(\''+(parseInt(year)+1)+'-01\')">&#8594;</button></div>'
    +'<div class="rev-views"><button class="rev-vtab" onclick="revSetView(\'month\')">Month</button><button class="rev-vtab active" onclick="revSetView(\'year\')">Year</button><button class="rev-vtab" onclick="revSetView(\'forecast\')">Forecast</button></div></div>');
  // Trust guards, same as the Month view. This is the view leadership actually opens, so it
  // carries the completeness warnings too: nights not yet filed, month by month.
  // Only for months that have SOME data. A month with nothing entered is a hole — it gets a
  // row of its own and a line under the total — and bannering all 27 of its nights here buries
  // the case this guard is actually for: a month that looks filed but is quietly short.
  var guards=[];
  for(var gm=1; gm<=12; gm++){
    var gp=year+'-'+String(gm).padStart(2,'0');
    if(revMonthData(gp).tradingDays>0) guards.push(revUnfiledBanner(gp, true));
  }
  h.push(guards.join(''));
  var ytdNet=0, ytdBudget=0, ytdBudgetedNet=0, holes=[], counted=0, elapsed=0;
  var closedCount=0, monthlyCount=0, budgetedCount=0, anyFnb=false;
  h.push('<div class="rev-section-h">'+year+' — month by month</div>');
  h.push('<div class="rev-grid-wrap"><table class="rev-grid"><thead><tr><th>Month</th><th>Net sales</th><th>Food</th><th>Beverage</th><th>Budget</th><th>vs Budget</th><th>Trading days</th></tr></thead><tbody>');
  for(var mo=1; mo<=12; mo++){
    var p=year+'-'+String(mo).padStart(2,'0'), st=revMonthState(p), row=revYearRow(p);
    var name=new Date(parseInt(year),mo-1,1).toLocaleDateString('en-GB',{month:'long'});
    if(st!=='future') elapsed++;
    var click=' onclick="revSetView(\'month\');revSetPeriod(\''+p+'\')"';
    // EVERY month gets a row. A month with no data used to be skipped entirely — it vanished
    // from the table AND from the YTD total, with nothing on screen to say so, and the year
    // still called itself YTD. A hole must look like a hole.
    if(row.kind==='future'){
      h.push('<tr class="rev-sun"><td class="rev-day rev-mut">'+name+'</td><td colspan="5" class="rev-mut">not started</td><td class="rev-mut">&mdash;</td></tr>');
      continue;
    }
    if(row.kind==='hole'){
      holes.push(name);
      h.push('<tr class="rev-sun"'+click+'><td class="rev-day">'+name+'</td><td colspan="6" class="rev-neg">&#9888; No revenue entered &mdash; this month is missing from the YTD total below.</td></tr>');
      continue;
    }
    // A closed month is ACCOUNTED FOR, not missing: it belongs in the count so the YTD
    // coverage line does not accuse the team of failing to file a month that never traded.
    if(row.kind==='closed'){
      counted++; closedCount++;
      h.push('<tr class="rev-sun"'+click+'><td class="rev-day rev-mut">'+name+'</td><td colspan="6" class="rev-mut">Closed &mdash; the venue did not trade'+(row.note?' &middot; '+clEsc(row.note):'')+'</td></tr>');
      continue;
    }
    counted++;
    if(row.kind==='monthly') monthlyCount++;
    ytdNet+=row.net;
    // vs Budget only where a REAL budget exists. Summing net for 12 months against a budget
    // that covers 3 of them would be the exact lie this module was cleaned up to kill.
    var vs='';
    if(row.budget){ ytdBudget+=row.budget; ytdBudgetedNet+=row.net; budgetedCount++; vs=(row.net-row.budget)/row.budget; }
    if(row.fnb) anyFnb=true;
    var tag = row.kind==='monthly' ? ' <span class="rev-mut">· monthly total</span>'
            : (st==='current' ? ' <span class="rev-mut">· in progress</span>' : '');
    // The reason a month reads the way it does, on the row itself. Jan-Mar 2026 look like a
    // collapse next to 2025 and are nothing of the sort — a reopening, a soft opening and a
    // war. A figure this far off trend without its reason beside it misleads by omission.
    if(row.note) tag += '<div class="rev-mut" style="font-size:11px;font-weight:400;margin-top:2px;white-space:normal">'+clEsc(row.note)+'</div>';
    h.push('<tr'+click+'><td class="rev-day">'+name+tag+'</td>'
      +'<td>'+revMoney(row.net)+'</td>'
      +'<td class="rev-mut">'+(row.fnb?revMoney(row.fnb.food):'&mdash;')+'</td>'
      +'<td class="rev-mut">'+(row.fnb?revMoney(row.fnb.bev):'&mdash;')+'</td>'
      +'<td class="rev-mut">'+(row.budget?(revMoney(row.budget)+(row.toDate?' <span class="rev-mut">to date</span>':'')):'&mdash;')+'</td>'
      +'<td class="'+revPctClass(vs)+'">'+(row.budget?revPct(vs):'&mdash;')+'</td>'
      +'<td>'+(row.days!=null?row.days:'<span class="rev-mut">&mdash;</span>')+'</td></tr>');
  }
  // The YTD vs-budget compares ONLY the months that have a budget — against those same
  // months' net, never against the full-year net.
  var ytdVs=ytdBudget?(ytdBudgetedNet-ytdBudget)/ytdBudget:'';
  var ytdLbl='YTD'+(elapsed?' <span class="rev-mut">· '+counted+' of '+elapsed+' month'+(elapsed>1?'s':'')+'</span>':'');
  var ytdFood=0, ytdBev=0, ytdFnbOk=true;
  for(var fm=1; fm<=12; fm++){
    var fr=revYearRow(year+'-'+String(fm).padStart(2,'0'));
    if(fr.kind==='daily'||fr.kind==='monthly'){ if(fr.fnb){ ytdFood+=fr.fnb.food; ytdBev+=fr.fnb.bev; } else ytdFnbOk=false; }
  }
  h.push('<tr class="rev-total"><td>'+ytdLbl+'</td><td>'+revMoney(ytdNet)+'</td>'
    +'<td>'+(ytdFnbOk&&ytdFood?revMoney(ytdFood):'<span class="rev-mut">&mdash;</span>')+'</td>'
    +'<td>'+(ytdFnbOk&&ytdBev?revMoney(ytdBev):'<span class="rev-mut">&mdash;</span>')+'</td>'
    +'<td>'+(ytdBudget?revMoney(ytdBudget):'<span class="rev-mut">&mdash;</span>')+'</td>'
    +'<td class="'+revPctClass(ytdVs)+'">'+(ytdBudget?revPct(ytdVs):'<span class="rev-mut">&mdash;</span>')+'</td><td></td></tr>');
  h.push('</tbody></table></div>');
  // Name the holes under the total. The figure above is only the year to date if every
  // elapsed month is in it — when it isn't, say so rather than let the label imply it.
  if(holes.length){
    h.push('<div style="background:rgba(179,64,47,.08);border:1px solid rgba(179,64,47,.35);color:#AB3D2D;border-radius:6px;padding:10px 14px;margin:12px 0 0;font-size:13px;line-height:1.5">'
      +'&#9888; <b>YTD is missing '+holes.length+' month'+(holes.length>1?'s':'')+'</b> ('+holes.join(', ')+') &mdash; no revenue has been entered for '+(holes.length>1?'them':'it')+'. '
      +'The YTD figure above covers '+counted+' of '+elapsed+' elapsed month'+(elapsed>1?'s':'')+' only. Read it as a '+counted+'-month total, not as the year to date.</div>');
  }
  // Say plainly what the reader is looking at. A monthly total and a month built from filed
  // nights are both true, but they are not the same thing, and the difference has to be on
  // the screen rather than in someone's head.
  var notes=[];
  if(monthlyCount) notes.push('<b>'+monthlyCount+' month'+(monthlyCount>1?'s are':' is')+' a monthly total</b> from the finance record (Simphony net sales, Food + Beverage + Tobacco) &mdash; real figures, but with no night-by-night detail behind them, so they carry no trading-day count.');
  if(closedCount) notes.push('<b>'+closedCount+' month'+(closedCount>1?'s were':' was')+' closed</b> &mdash; the venue did not trade. That is not missing data, so '+(closedCount>1?'they are':'it is')+' counted as accounted for.');
  if(ytdBudget && budgetedCount<counted) notes.push('<b>vs Budget covers the '+budgetedCount+' month'+(budgetedCount>1?'s':'')+' that '+(budgetedCount>1?'have':'has')+' a budget</b>, compared against '+(budgetedCount>1?'their':'its')+' own net &mdash; not against the full-year net above. The other months pre-date the budget, and the weekday rates describe today\'s trading, so applying them backwards would invent a benchmark.');
  else if(!ytdBudget && counted) notes.push('<b>No budget exists for this year</b>, so there is nothing to measure against &mdash; the net sales are shown on their own.');
  notes.push('A month that has ended is measured against its <b>full monthly budget</b>. The month still in service is measured against <b>budget to date</b> &mdash; its pace so far.');
  h.push('<div class="rev-alloc rev-mut" style="display:block;margin:10px 0 0;font-size:12px;line-height:1.6">'+notes.join('<br>')+'</div>');
  h.push('</div>');
  return h.join('');
}

// ══════════════════════════════════════════════
//  FORECAST — forward projection of a FUTURE month (no actuals yet).
//  Pure math, app-side: each trading day = the recent weekday run-rate from
//  ACTUAL till data × a seasonality factor the user sets (Dubai summer etc.).
//  Sundays closed until the pattern opens them (rev_rates.next_from). Shows forecast vs target and the Mon–Wed "weak night" lever.
// ══════════════════════════════════════════════
function revDateMinusDays(ds,n){ var d=new Date(ds+'T12:00:00'); d.setDate(d.getDate()-n); return d.toISOString().slice(0,10); }
// Recent weekday averages (net/night) from actuals strictly BEFORE period p, within ~10 weeks of the latest actual.
function revFcWeekdayAvgs(p){
  var first=p+'-01';
  var rows=revInit().daily.filter(function(r){ return r.net_actual!=null && String(r.service_date).slice(0,10)<first; });
  rows.sort(function(a,b){ return String(a.service_date)<String(b.service_date)?1:-1; });   // newest first
  var acc={}, counts={}, used=[];
  if(rows.length){
    var cutoff=revDateMinusDays(String(rows[0].service_date).slice(0,10),70);
    rows.forEach(function(r){ var ds=String(r.service_date).slice(0,10); if(ds<cutoff) return; var wd=revWeekday(ds); acc[wd]=(acc[wd]||0)+Number(r.net_actual); counts[wd]=(counts[wd]||0)+1; used.push(ds); });
  }
  var avg={}; Object.keys(acc).forEach(function(wd){ avg[wd]=acc[wd]/counts[wd]; });
  // A Sunday that trades this month but has no history yet is sized off Monday by the budget pattern's own Sunday:Monday ratio.
  var sunProxy=false; if(avg.Sunday==null && avg.Monday!=null){ var q=revSunWeightRatio(p); if(q>0){ avg.Sunday=avg.Monday*q; sunProxy=true; } }
  used.sort();
  return {avg:avg, counts:counts, sunProxy:sunProxy, from:used[0]||null, to:used[used.length-1]||null, days:used.length};
}
function revForecastData(p, seasonPct){
  var W=revFcWeekdayAvgs(p), avg=W.avg, dim=revDaysInMonth(p), f=1+(Number(seasonPct)||0)/100;
  var order=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday']; if(revSunWeightRatio(p)>0) order.push('Sunday');
  var rows={}; order.forEach(function(wd){ rows[wd]={wd:wd,count:0,avg:avg[wd]||0,adj:(avg[wd]||0)*f,subtotal:0}; });
  var trend=0, season=0, trading=0;
  for(var d=1; d<=dim; d++){ var ds=p+'-'+String(d).padStart(2,'0'); var wd=revWeekday(ds); if(wd==='Sunday' && !revSunOpen(ds)) continue; trading++; var a=avg[wd]||0; rows[wd].count++; rows[wd].subtotal+=a*f; trend+=a; season+=a*f; }
  var weak=rows.Monday.subtotal+rows.Tuesday.subtotal+rows.Wednesday.subtotal;
  var strong=rows.Thursday.subtotal+rows.Friday.subtotal+rows.Saturday.subtotal;
  var target=(revInit().targets&&revInit().targets[p])||0;
  var gap=target?target-season:0;
  var weakNights=rows.Monday.count+rows.Tuesday.count+rows.Wednesday.count;
  return {period:p, season:Number(seasonPct)||0, window:W, dim:dim, trading:trading, rows:order.map(function(wd){return rows[wd];}),
    sunProxy:!!W.sunProxy, trend:trend, seasonTotal:season, weak:weak, strong:strong, target:target, gap:gap,
    weakNights:weakNights, weakUpliftPct:(weak&&gap>0)?gap/weak:0, weakPerNight:(weakNights&&gap>0)?gap/weakNights:0};
}
// ── Forecast nav/state ──
// This tab projects a month with NO actuals yet (see the header note above): its basis,
// revFcWeekdayAvgs, reads only nights STRICTLY BEFORE the period. Point it at a month that has
// already traded and it presents a projection built from pre-period data while ignoring the
// actuals that exist — June "forecasts" 1.56M off May alone when June actually did 1.61M.
// The month currently in service is the Month view's job (it forecasts from its own MTD), so
// the earliest month this tab can honestly forecast is the one AFTER the current Dubai month.
// The clamp lives in revFcPeriod, not just revFcStep: the default is latest-month-with-data + 1,
// which lands on a PAST month on its own whenever entry has fallen behind.
function revFcFirstPeriod(){ return revAddMonths(revNowPeriod(),1); }
function revFcPeriod(){ var R=revInit(); if(!R.fcPeriod) R.fcPeriod=revAddMonths(revLatestPeriod(),1); var min=revFcFirstPeriod(); if(R.fcPeriod<min) R.fcPeriod=min; return R.fcPeriod; }
function revFcSeasonVal(){ var R=revInit(); if(R.fcSeason==null) R.fcSeason=-18; return R.fcSeason; }
function revFcStep(n){ var R=revInit(); var np=revAddMonths(revFcPeriod(),n), min=revFcFirstPeriod(); R.fcPeriod=(np<min)?min:np; renderMain(); }
function revFcSeason(v){ revInit().fcSeason=Number(v)||0; renderMain(); }
function revFcCustom(){ var el=document.getElementById('rev-fc-season'); if(el) revFcSeason(el.value.trim()===''?0:Number(el.value)); }
async function revFcSaveTarget(){
  var R=revInit(), p=revFcPeriod(), v=revNum('rev-fc-target');
  var had=(p in R.targets), prev=R.targets[p];
  if(v!=null) R.targets[p]=v; else delete R.targets[p];
  renderMain();
  var res=await sb.from('rev_targets').upsert({period:p, monthly_target:v},{onConflict:'period'});
  if(res.error){ if(had) R.targets[p]=prev; else delete R.targets[p]; renderMain(); console.error('rev target',res.error); alert('Could not save target — NOT stored (reverted on screen): '+res.error.message); }
  else { if(typeof toast==='function') toast('Saved ✓'); }
}
function revRenderForecast(){
  var R=revInit(), p=revFcPeriod(), sp=revFcSeasonVal(), fc=revForecastData(p,sp);
  var h=[]; h.push('<div class="rev-wrap">');
  // toolbar + view tabs. Stepping back stops at the first forecastable month — an earlier
  // month has already traded, so a "forecast" of it would ignore its own actuals.
  var atMin=(p<=revFcFirstPeriod());
  h.push('<div class="rev-toolbar"><div class="rev-nav"><button class="rev-btn" onclick="revFcStep(-1)"'+(atMin?' disabled title="'+revMonthLabel(p)+' is the earliest month that can be forecast. Earlier months have already traded — the Month and Year views show their real figures."':'')+'>&#8592;</button><span class="rev-period">'+revMonthLabel(p)+'</span><button class="rev-btn" onclick="revFcStep(1)">&#8594;</button></div>'
    +'<div class="rev-views"><button class="rev-vtab" onclick="revSetView(\'month\')">Month</button><button class="rev-vtab" onclick="revSetView(\'year\')">Year</button><button class="rev-vtab active" onclick="revSetView(\'forecast\')">Forecast</button><button class="rev-btn rev-ai-btn" onclick="revChatOpen()">&#9733; Ask / Reports</button></div></div>');
  if(atMin) h.push('<div class="rev-alloc rev-mut" style="display:block;margin:0 0 10px;font-size:12px">'+revMonthLabel(p)+' is the earliest month that can be forecast &mdash; it is the first with no actuals yet. For a month that has already traded, use <b>Month</b> or <b>Year</b>: they show what it really did.</div>');
  if(!fc.window.days){ h.push('<div class="rev-setup"><p>No actual revenue is recorded before '+revMonthLabel(p)+' yet, so there is nothing to project the forecast from. Enter some daily actuals first.</p></div></div>'); return h.join(''); }
  // basis
  h.push('<div class="rev-alloc rev-mut" style="display:block;margin:0 0 10px">Projected from your <b>real till data</b> — the recent run-rate per weekday over '+fc.window.days+' trading days ('+revMonthLabel(revPeriodOf(fc.window.from)).split(' ')[0]+'&nbsp;'+Number(fc.window.from.slice(8))+' → '+revMonthLabel(revPeriodOf(fc.window.to)).split(' ')[0]+'&nbsp;'+Number(fc.window.to.slice(8))+').'+(fc.rows.some(function(r){return r.wd==='Sunday';})?(fc.sunProxy?' Sunday has no trading history yet, so it is sized off Monday by the budget pattern.':''):' Sundays closed.')+'</div>');
  // seasonality control
  var presets=[['Flat',0],['Mild −10%',-10],['Summer −18%',-18],['Deep −25%',-25]];
  h.push('<div class="rev-budget-bar"><label class="rev-lbl" style="margin:0">Seasonality</label>');
  presets.forEach(function(x){ h.push('<button class="rev-vtab'+(sp===x[1]?' active':'')+'" onclick="revFcSeason('+x[1]+')">'+x[0]+'</button>'); });
  h.push('<input id="rev-fc-season" type="number" inputmode="decimal" class="rev-inp" style="width:80px" value="'+sp+'" onkeydown="if(event.key===\'Enter\')revFcCustom()"><span class="rev-lbl" style="margin:0">% vs run-rate</span>'
    +'<button class="rev-btn" onclick="revFcCustom()">Apply</button></div>');
  h.push('<div class="rev-alloc rev-mut" style="display:block;margin:-4px 0 10px;font-size:12px">Set how much demand changes vs the recent run-rate. Default −18% reflects the typical Dubai deep-summer dip — this is an <b>assumption you control</b>, not from your own July history.</div>');
  // target control
  var hasT=fc.target>0;
  h.push('<div class="rev-budget-bar"><label class="rev-lbl" style="margin:0">Monthly target</label>'
    +'<input id="rev-fc-target" type="number" inputmode="decimal" class="rev-inp" style="width:150px" value="'+(hasT?fc.target:'')+'" placeholder="1800000" onkeydown="if(event.key===\'Enter\')revFcSaveTarget()">'
    +'<button class="rev-btn" onclick="revFcSaveTarget()">Set</button>'
    +(hasT?'<span class="rev-alloc rev-mut">Target for '+revMonthLabel(p).split(' ')[0]+'</span>':'<span class="rev-alloc rev-mut">Enter the target (e.g. 1,800,000) to see the gap.</span>')+'</div>');
  // cards
  h.push('<div class="rev-cards">');
  h.push('<div class="rev-card"><div class="rev-k">Pure-trend forecast</div><div class="rev-v">'+revMoney(fc.trend)+'</div><div class="rev-sub">'+fc.trading+' trading days · run-rate only</div></div>');
  h.push('<div class="rev-card"><div class="rev-k">Adjusted forecast</div><div class="rev-v">'+revMoney(fc.seasonTotal)+'</div><div class="rev-sub '+(fc.season<0?'rev-neg':(fc.season>0?'rev-pos':''))+'">'+(fc.season>0?'+':'')+fc.season+'% seasonality</div></div>');
  h.push('<div class="rev-card"><div class="rev-k">Target</div><div class="rev-v">'+(hasT?revMoney(fc.target):'—')+'</div><div class="rev-sub">'+(hasT?'monthly':'set above')+'</div></div>');
  h.push('<div class="rev-card"><div class="rev-k">Gap to target</div><div class="rev-v '+(hasT?(fc.gap>0?'rev-neg':'rev-pos'):'')+'">'+(hasT?((fc.gap>0?'−':'+')+revMoney(Math.abs(fc.gap)).replace('AED ','')):'—')+'</div><div class="rev-sub">'+(hasT?(fc.gap>0?'short of target':'ahead of target'):'')+'</div></div>');
  h.push('</div>');
  // weekday-mix table
  h.push('<div class="rev-section-h">'+revMonthLabel(p)+' — by weekday (run-rate × seasonality)</div>');
  h.push('<div class="rev-grid-wrap"><table class="rev-grid"><thead><tr><th>Weekday</th><th>Nights</th><th>Run-rate / night</th><th>Adjusted / night</th><th>Subtotal</th></tr></thead><tbody>');
  fc.rows.forEach(function(w){ var weakNight=(w.wd==='Monday'||w.wd==='Tuesday'||w.wd==='Wednesday'); h.push('<tr'+(weakNight?' class="rev-sun"':'')+'><td class="rev-day">'+w.wd+(weakNight?' ·weak':'')+'</td><td>'+w.count+'</td><td class="rev-mut">'+revMoney(w.avg)+'</td><td>'+revMoney(w.adj)+'</td><td>'+revMoney(w.subtotal)+'</td></tr>'); });
  h.push('<tr class="rev-total"><td>Total</td><td>'+fc.trading+'</td><td colspan="2" class="rev-mut">Sun closed</td><td>'+revMoney(fc.seasonTotal)+'</td></tr>');
  h.push('</tbody></table></div>');
  // the lever
  var weakPct=fc.seasonTotal?Math.round(fc.weak/fc.seasonTotal*100):0;
  h.push('<div class="rev-section-h">The lever — Monday–Wednesday</div>');
  h.push('<div class="rev-proj">'
    +'<div class="rev-proj-row"><span>Strong nights (Thu·Fri·Sat)</span><b>'+revMoney(fc.strong)+'</b></div>'
    +'<div class="rev-proj-row"><span>Weak nights (Mon·Tue·Wed) — '+fc.weakNights+' nights, '+weakPct+'% of forecast</span><b>'+revMoney(fc.weak)+'</b></div>');
  if(hasT && fc.gap>0){
    h.push('<div class="rev-proj-row rev-proj-fore"><span>To close the '+revMoney(fc.gap).replace('AED ','')+' gap on Mon–Wed alone</span><b>+'+Math.round(fc.weakUpliftPct*100)+'% (≈ '+revMoney(fc.weakPerNight).replace('AED ','')+' more / weak night)</b></div>');
    h.push('<div class="rev-alloc rev-mut" style="display:block;margin:8px 2px 0;font-size:12px">Strong nights are near capacity — the gap is closed by filling the quiet Mon–Wed (Vinyl / Jazz / Comedy nights), not by pushing the weekend.</div>');
  } else if(hasT){
    h.push('<div class="rev-proj-row rev-proj-fore"><span>On this forecast you are AT or ABOVE target</span><b>'+revMoney(-fc.gap).replace('AED ','')+' clear</b></div>');
  } else {
    h.push('<div class="rev-alloc rev-mut" style="display:block;margin:8px 2px 0;font-size:12px">Set a monthly target above to see the Mon–Wed uplift needed to close the gap.</div>');
  }
  h.push('</div>');
  h.push('</div>');
  return h.join('');
}
