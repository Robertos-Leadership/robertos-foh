// foh-dashboard.js — "Tonight at Roberto's", the FOH dashboard (28 Dec 2026).
//
// Francesco approved the mock-up on 28 Dec 2026 ("Build FOH first"). One page that
// answers: how many guests, who is in, what needs someone now, where the money is.
//
// Rules this file keeps:
//  * READ ONLY. It never writes to a table and asks nobody to type anything.
//  * It owns no figure. Every number comes from the module that owns it (SevenRooms,
//    Schedule, Checklists, Revenue, Closing Report, Events, Guest Reviews).
//  * A read that fails shows a dash and says so. Never a 0, never an old figure as live.
//  * Any signed-in manager can open the page; each block follows its module's own
//    permission (reservations, revenue, privateevents, reviews).
var DSH = { day:null, src:{}, open:{}, back:false, timer:null };
var DSH_FAST = 60*1000, DSH_SLOW = 5*60*1000;
var DSH_AREAS = ['Restaurant','Housekeeping'];
var DSH_QUOTE_DAYS = 3;          // a quotation is listed after 3 days with no answer
var DSH_OPENING_DUE = 14*60;     // openings are signed around 12:00-13:30; ask from 14:00

function dshEsc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function dshNum(n){ return Math.round(Number(n)||0).toLocaleString('en-US'); }
function dshShift(iso, n){ var d=new Date(iso+'T12:00:00Z'); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10); }
function dshDay(iso, o){ return new Date(iso+'T12:00:00').toLocaleDateString('en-GB', o||{weekday:'short',day:'numeric',month:'short'}); }
function dshMins(t){ var m=String(t||'').match(/(\d{1,2}):(\d{2})/); return m ? Number(m[1])*60+Number(m[2]) : null; }
function dshPlural(n, one, many){ return n+' '+(n===1?one:(many||one+'s')); }
// Minutes since 00:00 of the operational day; 01:00 at night is 25:00 of the day before.
function dshNow(){
  var w=RC.dubaiWallClock(new Date()), m=w.getHours()*60+w.getMinutes();
  return w.getHours()<6 ? m+1440 : m;
}
function dshCan(m){ return !fohBlocked(m); }

// ── READS ─────────────────────────────────────────────────────────────────
function dshOk(r){ if(r && r.error) throw r.error; return (r && r.data) || []; }

async function dshReadBook(day){
  if(dshCan('reservations')){
    var j=await resFetchDaysheet(day), t=j.totals||{}, lunch=0, dinner=0, all=0;
    j.reservations.forEach(function(r){ var n=resHeads(r); all+=n; if(r.shift==='Lunch') lunch+=n; else dinner+=n; });
    return { booked:all, lunch:lunch, dinner:dinner, seated:t.seated, upcoming:t.upcoming, rows:j.reservations };
  }
  // Without Reservations access: the same counts the Management page shows, no names.
  var r=await fetch(KITCHEN_URL+'/functions/v1/sevenrooms-sync?upcoming='+day, { method:'POST',
    headers:{ 'Content-Type':'application/json', 'Authorization':'Bearer '+KITCHEN_KEY, 'x-proxy-secret':KITCHEN_PROXY_SECRET } });
  if(!r.ok) throw new Error('HTTP '+r.status);
  var u=await r.json();
  if(!u || !u.ok || u.booked==null) throw new Error('no data');
  return { booked:Number(u.booked), lunch:u.booked_day, dinner:u.booked_night, seated:u.seated!=null?u.seated:u.here, upcoming:u.upcoming, rows:null };
}

async function dshReadTeam(day){
  var a=await Promise.all([
    sb.from('foh_staff').select('id,name,emp_id,section,in_schedule').eq('active',true),
    sb.from('foh_roster').select('staff_id,shift_start').eq('work_date',day).eq('status','working'),
    sb.from('foh_sections').select('section_key,label,sort_order').order('sort_order'),
    sbKitchen.from('attendance').select('emp_id,first_in,punches').eq('att_date',day).limit(1000),
    sbKitchen.from('attendance').select('synced_at').not('synced_at','is',null).order('synced_at',{ascending:false}).limit(1),
    sb.from('foh_roster').select('staff_id').eq('work_date',dshShift(day,-1)).eq('status','working').limit(1)
  ]);
  var staff={}, att={}, now=dshNow();
  dshOk(a[0]).forEach(function(s){ if(s.in_schedule!==false) staff[s.id]=s; });
  dshOk(a[3]).forEach(function(x){ att[x.emp_id]=x; });
  var seenRow=dshOk(a[4])[0], seenAt=seenRow?Date.parse(seenRow.synced_at):0;
  var midnight=Date.parse(day+'T00:00:00+04:00');
  var out={ total:0, inn:0, late:[], waiting:0, later:0, seenAt:seenAt, sections:[], yesterdayOpen:dshOk(a[5]).length>0 }, sec={};
  dshOk(a[1]).forEach(function(r){
    var s=staff[r.staff_id]; if(!s) return;
    var k=s.section||'Other', g=sec[k]||(sec[k]={ k:k, total:0, inn:0 });
    out.total++; g.total++;
    var x=s.emp_id?att[s.emp_id]:null;
    // A punch before 05:00 is last night's clock-out, not an arrival.
    var came=x && ((x.punches&&x.punches.length)?x.punches:[x.first_in]).some(function(p){ var m=dshMins(p); return m!=null && m>=300; });
    if(came){ out.inn++; g.inn++; return; }
    var st=dshMins(r.shift_start);
    if(st==null || now<=st+15){ out.later++; return; }
    // The clock sends its punches in batches: only "not clocked in" once it has
    // reported after this person was due.
    if(seenAt < midnight+(st+15)*60000){ out.waiting++; return; }
    out.late.push({ name:s.name, section:k, start:String(r.shift_start).slice(0,5) });
  });
  dshOk(a[2]).forEach(function(s){ if(sec[s.section_key]){ sec[s.section_key].label=s.label; out.sections.push(sec[s.section_key]); delete sec[s.section_key]; } });
  Object.keys(sec).forEach(function(k){ out.sections.push(sec[k]); });
  out.late.sort(function(p,q){ return p.start<q.start?-1:1; });
  return out;
}

async function dshReadChecks(day){
  var y=dshShift(day,-1), got={};
  dshOk(await sb.from('foh_checklists').select('check_date,shift_type,area,verified_at').in('check_date',[day,y]))
    .forEach(function(c){ if(c.verified_at) got[String(c.check_date).slice(0,10)+'|'+c.shift_type+'|'+(c.area||'Restaurant')]=1; });
  function miss(d,t){ return DSH_AREAS.filter(function(x){ return !got[d+'|'+t+'|'+x]; }); }
  return { opening:miss(day,'opening'), closing:miss(y,'closing') };
}

async function dshReadEvents(day){
  var rows=dshOk(await sb.from('events_desk').select('id,event_date,status,client_name,company,time_from,area,guests,signed_at')
    .in('status',['sent','confirmed','deposit']).is('removed_at',null).order('event_date',{ascending:true}).limit(500));
  var sent=rows.filter(function(e){ return e.status==='sent' && !e.signed_at; }), when={};
  if(sent.length){
    dshOk(await sb.from('event_log').select('event_id,action,detail,created_at').in('event_id',sent.map(function(e){return e.id;}))
      .in('action',['status','email']).order('created_at',{ascending:true}).limit(1000)).forEach(function(l){
        var d=String(l.detail||'');
        if((l.action==='email' && /^proposal/i.test(d)) || (l.action==='status' && /→\s*sent$/.test(d))) when[l.event_id]=l.created_at;
      });
  }
  var quotes=[], past=0;
  sent.forEach(function(e){
    var ed=e.event_date?String(e.event_date).slice(0,10):null;
    if(ed && ed<day){ past++; return; }
    var at=when[e.id]?Date.parse(when[e.id]):null, days=at?Math.floor((Date.now()-at)/86400000):null;
    if(days==null || days>=DSH_QUOTE_DAYS) quotes.push({ e:e, days:days });
  });
  quotes.sort(function(a,b){ return (b.days||0)-(a.days||0); });
  return { quotes:quotes, past:past, coming:rows.filter(function(e){ return e.status!=='sent' && e.event_date && String(e.event_date).slice(0,10)>=day; }) };
}

async function dshReadReviews(){
  var a=await Promise.all([
    sb.from('google_reviews_daily').select('snapshot_date,rating').eq('venue_key','robertos').order('snapshot_date',{ascending:false}).limit(1),
    sb.from('google_reviews_seen').select('rating,publish_time').eq('venue_key','robertos').gte('publish_time',new Date(Date.now()-7*86400000).toISOString()).limit(500)
  ]);
  var d=dshOk(a[0])[0], s=dshOk(a[1]);
  if(!d) throw new Error('no rating');
  return { rating:d.rating, date:String(d.snapshot_date).slice(0,10), fresh:s.length, low:s.filter(function(x){ return Number(x.rating)<=3; }).length };
}

async function dshReadDays(){
  // The Reservations week loader, so both screens show the same counts.
  await resWeekLoad(false);
  for(var i=0; RESW.loading && i<60; i++) await new Promise(function(r){ setTimeout(r,250); });
  if(RESW.from!==resWeekDates()[0]) throw new Error('week not read');
  return true;
}

// Money comes from the Revenue module's own functions, so it always equals that page.
async function dshReadMoney(day){
  var R=revInit(), before=R.daily;
  await loadRevenue();                                    // returns at once if a load is already running
  for(var i=0; R.daily===before && i<60; i++) await new Promise(function(r){ setTimeout(r,250); });
  // Still the old rows = the refresh failed. Say so, do not show them as today's.
  if(R.daily===before || !R.loaded || R.tablesMissing) throw new Error('revenue not loaded');
  var map=revDailyMap(), night=null, d=dshShift(day,-1);
  for(var k=0;k<7;k++){
    var net=map[d] && map[d].net_actual!=null;
    if(net || !(revWeekday(d)==='Sunday' && !revSunOpen(d))){ night=d; break; }   // skip only a closed Sunday
    d=dshShift(d,-1);
  }
  var rep=night ? dshOk(await sb.from('closing_reports').select('service_date,rest_lunch_net,rest_lunch_covers,rest_dinner_net,rest_dinner_covers,lounge_lunch_net,lounge_lunch_covers,lounge_dinner_net,lounge_dinner_covers,other_net').eq('service_date',night).limit(1))[0] : null;
  return { night:night, rep:rep||null };
}

var DSH_READ = {
  book:   { fn:dshReadBook,    ttl:DSH_FAST, name:'bookings' },
  team:   { fn:dshReadTeam,    ttl:DSH_FAST, name:'clock-ins' },
  checks: { fn:dshReadChecks,  ttl:DSH_FAST, name:'checklists' },
  days:   { fn:dshReadDays,    ttl:DSH_SLOW, name:'next days',  mod:'reservations' },
  events: { fn:dshReadEvents,  ttl:DSH_SLOW, name:'events',     mod:'privateevents' },
  money:  { fn:dshReadMoney,   ttl:DSH_SLOW, name:'revenue',    mod:'revenue' },
  reviews:{ fn:dshReadReviews, ttl:DSH_SLOW, name:'reviews',    mod:'reviews' }
};
function dshShowing(){
  var a=document.getElementById('app');
  return state.currentTab==='today' && a && a.style.display!=='none';
}
function dshPaint(){ if(dshShowing()) renderMain(); }
function dshLoad(force){
  if(!dshShowing()) return;
  var day=chkToday().iso;
  if(DSH.day!==day){ DSH.day=day; DSH.src={}; }          // 06:00: a new day starts empty
  var src=DSH.src;
  Object.keys(DSH_READ).forEach(function(k){
    var R=DSH_READ[k], s=src[k]||(src[k]={ at:0, data:null, err:null, busy:false });
    // The book is read two ways depending on access, so a change of access re-reads it.
    var acc=(k==='book') ? dshCan('reservations') : true;
    if(s.acc!==undefined && s.acc!==acc) s.at=0;
    if(R.mod && !dshCan(R.mod)) return;
    if(s.busy || (!force && Date.now()-s.at < (s.err?DSH_FAST:R.ttl))) return;
    s.busy=true; s.acc=acc;
    R.fn(day).then(function(d){ s.data=d; s.err=null; }, function(e){
      console.warn('[dashboard] '+k, e); s.data=null; s.err=String((e&&e.message)||e);
    }).then(function(){ s.at=Date.now(); s.busy=false; dshPaint(); });
  });
  if(!DSH.timer) DSH.timer=setInterval(function(){ if(!document.hidden) dshLoad(false); }, 30*1000);
}

// ── ACTIONS ───────────────────────────────────────────────────────────────
function openToday(){ enterApp('today'); }
function dshToggle(k, el){ DSH.open[k]=!el.open; }        // runs on the tap, before the line opens
function dshSchedule(){
  DSH.back=true;                                          // Back returns here, not to the team page
  document.getElementById('app').style.display='none';
  openFohSchedule().then(function(){ fohSchedGoToday(); fohSchedSetView('day'); }).catch(function(e){ console.warn('[dashboard] schedule', e); });
}
function dshAfterSchedule(){
  if(!DSH.back) return;
  DSH.back=false;
  document.getElementById('foh-public').style.display='none';
  document.getElementById('foh-nav').style.display='none';
  document.getElementById('app').style.display='block';
  renderMain();
}
function dshChecklist(type, area){
  // Checklists always opens on TODAY. Last night's list is only in its History, so go
  // there: today's closing must not be ticked by someone who means last night's.
  openChecklists().then(function(){ chkSetArea(area); if(type==='closing') chkShowHistory(); else chkSetType('opening'); });
}

// ── PAGE ──────────────────────────────────────────────────────────────────
function dshS(k){ return DSH.src[k]||{ data:null, err:null }; }
function dshWait(k, what){ var s=dshS(k); return '<p class="dsh-note">'+(s.err ? 'Could not read '+what+' just now. Trying again.' : 'Loading&hellip;')+'</p>'; }
function dshLink(label, js){ return '<button class="dsh-link" onclick="'+js+'">'+label+' &rsaquo;</button>'; }
function dshLine(key, tag, title, body, first){
  var open = DSH.open[key]===undefined ? !!first : DSH.open[key];
  return '<details'+(open?' open':'')+'><summary onclick="dshToggle(\''+key+'\',this.parentNode)">'
    +(tag?'<span class="dsh-tag'+(tag==='Now'?' now':'')+'">'+tag+'</span>':'')+'<span>'+title+'</span></summary><div class="dsh-body">'+body+'</div></details>';
}
function dshP(s){ return '<p>'+s+'</p>'; }

function dshBand(){
  var b=dshS('book'), t=dshS('team'), d=b.data, x=t.data;
  function v(s, val){ return s.data ? (val==null?'&mdash;':val) : (s.err?'&mdash;':'&hellip;'); }
  function cell(n,l,s){ return '<div><b>'+n+'</b><span>'+l+'</span>'+(s?'<small>'+s+'</small>':'')+'</div>'; }
  var bad=b.err?'SevenRooms not answering':'';
  var team='';
  if(t.err) team='Clock-ins not read';
  else if(x){
    var bits=[];
    if(!x.total) bits.push('Nobody on the schedule');
    if(x.late.length) bits.push(x.late.length+' not clocked in');
    if(x.waiting) bits.push(x.waiting+' waiting for the clock');
    if(x.later) bits.push(x.later+' start later');
    team=bits.join(' &middot; ');
  }
  return '<div class="dsh-band">'
    +cell(v(b,d&&d.booked),'Guests booked', bad||(d&&d.lunch!=null?d.lunch+' lunch &middot; '+d.dinner+' dinner':''))
    +cell(v(b,d&&d.seated),'In now','')
    +cell(v(b,d&&d.upcoming),'Still to come','')
    +cell(v(t,x&&(x.inn+' of '+x.total)),'Team in',team)+'</div>';
}

function dshAllergies(d){
  return ((d&&d.rows)||[]).map(function(r){
    if(r.state==='completed' || r.status==='COMPLETE' || !resHeads(r)) return null;
    var n=resReadNote(r.notes), f=n.flags.filter(function(x){ return x.label==='ALLERGY'||x.label==='GLUTEN-FREE'; });
    return f.length ? { r:r, f:f, n:n } : null;
  }).filter(Boolean);
}
function dshNeeds(){
  var now=dshNow(), L=[], team=dshS('team').data, book=dshS('book').data, chk=dshS('checks').data, ev=dshS('events').data;
  if(team && team.late.length) L.push(['Now','late', dshPlural(team.late.length,'person','people')+' not clocked in',
    team.late.map(function(p){ return dshP('<b>'+dshEsc(p.name)+'</b>, '+dshEsc(p.section)+', due at '+p.start); }).join('')+dshLink('Open the schedule','dshSchedule()')]);
  if(book && dshCan('reservations')){
    var al=dshAllergies(book);
    if(al.length){
      var soon=al.some(function(a){ var m=dshMins(a.r.time); if(m==null) return true; if(m<360) m+=1440; return m-now<=120; });
      L.push([soon?'Now':'Today','allergy', dshPlural(al.length,'booking')+' with an allergy or gluten-free note', al.map(function(a){
        var tb=(a.r.tables||[]).join(', ');
        return dshP('<b>'+dshEsc(a.r.time||'No time')+'</b>, '+resHeads(a.r)+(resHeads(a.r)===1?' guest':' guests')+(tb?', table '+dshEsc(tb):'')+': '
          +dshEsc(a.f.map(function(x){return x.label.charAt(0)+x.label.slice(1).toLowerCase();}).join(', '))+(a.n.text?'. '+dshEsc(resClamp(a.n.text,200)):''));
      }).join('')+dshP('Only what the host wrote on the booking.')+dshLink('Open the book',"enterApp('reservations')")]);
    }
  }
  if(chk && team){
    if(team.yesterdayOpen && chk.closing.length) L.push(['Today','closing','Last night&rsquo;s closing checklist not signed: '+chk.closing.join(', '),
      dshP('Nobody signed it for '+dshDay(dshShift(DSH.day,-1))+'.')+dshLink('Open checklists',"dshChecklist('closing','"+chk.closing[0]+"')")]);
    if(team.total && now>=DSH_OPENING_DUE && chk.opening.length) L.push(['Today','opening','Opening checklist not signed: '+chk.opening.join(', '),
      dshLink('Open checklists',"dshChecklist('opening','"+chk.opening[0]+"')")]);
  }
  if(ev && ev.quotes.length && dshCan('privateevents')) L.push(['Today','quotes', dshPlural(ev.quotes.length,'event quotation')+' with no answer',
    ev.quotes.map(function(q){ var e=q.e;
      return dshP('<b>'+dshEsc(e.client_name||e.company||'No name')+'</b>'+(e.guests?', '+e.guests+' guests':'')+', '+(e.event_date?'for '+dshDay(String(e.event_date).slice(0,10)):'no date yet')
        +'. '+(q.days==null?'Sent date not recorded':'Sent '+dshPlural(q.days,'day')+' ago')+'.'); }).join('')
    +(ev.past?dshP(dshPlural(ev.past,'more quotation')+' still marked sent for a date already gone.'):'')
    +dshLink('Open Events',"enterApp('privateevents')")]);
  L.sort(function(a,b){ return (a[0]==='Now'?0:1)-(b[0]==='Now'?0:1); });
  var keys=['team','book','checks'].concat(dshCan('privateevents')?['events']:[]);
  var bad=keys.filter(function(k){ return dshS(k).err; }), wait=keys.some(function(k){ return !dshS(k).err && !dshS(k).data; });
  var h=L.map(function(l,i){ return dshLine(l[1],l[0],l[2],l[3],i===0); }).join('');
  if(bad.length) h+='<p class="dsh-note">Not checked: '+bad.map(function(k){ return DSH_READ[k].name; }).join(', ')+'. Trying again.</p>';
  else if(wait) h+='<p class="dsh-note">Checking&hellip;</p>';
  else if(!L.length) h='<p class="dsh-note">Nothing needs you right now.</p>';
  return h;
}

function dshArrivals(){
  var d=dshS('book').data; if(!d || !d.rows) return dshWait('book','SevenRooms');
  var by={};
  d.rows.forEach(function(r){ var n=resHeads(r), m=dshMins(r.time); if(!n||m==null) return; if(m<360) m+=1440; var h=Math.floor(m/60); by[h]=(by[h]||0)+n; });
  var hs=Object.keys(by).map(Number).sort(function(a,b){return a-b;});
  if(!hs.length) return '<p class="dsh-note">No bookings for today.</p>';
  var max=Math.max.apply(null,hs.map(function(h){return by[h];})), full=hs.length<=7;
  return '<div class="dsh-flow">'+hs.map(function(h){
    var t=String(h%24).padStart(2,'0');
    return '<div title="'+t+':00 to '+t+':59, '+dshPlural(by[h],'guest')+'"><b>'+by[h]+'</b><i style="height:'+Math.max(3,Math.round(by[h]/max*68))+'%"></i>'+t+(full?':00':'')+'</div>';
  }).join('')+'</div>';
}

function dshAgainst(net, budget, what){
  if(!(budget>0)) return 'no budget set';
  var p=Math.round((net-budget)/budget*100);
  return p===0 ? 'on '+what : Math.abs(p)+'% '+(p>0?'above':'below')+' '+what;
}
function dshMoney(){
  var s=dshS('money').data; if(!s) return dshWait('money','Revenue');
  var p=revNowPeriod(), m=revMonthData(p), q=revRequired(p,m), row=s.night?revDailyMap()[s.night]:null;
  var yes=s.night===dshShift(DSH.day,-1), label=yes?'Last night':(s.night?dshDay(s.night):'Last night'), net=row&&row.net_actual!=null?Number(row.net_actual):null;
  var mon=dshDay(p+'-01',{month:'long'});
  function c(n,t){ return '<div><b>'+n+'</b><span>'+t+'</span></div>'; }
  var h='<div class="dsh-trio">'
    +c(net==null?'&mdash;':dshNum(net), label+(net==null?'<br>Closing report not in yet':', AED net<br>'+dshAgainst(net,revBudget(s.night),'budget')))
    +(m.tradingDays ? c(dshNum(m.mtdNet), mon+' so far, AED net<br>'+dshAgainst(m.mtdNet,m.budgetToDate,'budget to date')) : c('&mdash;', mon+' so far<br>No night filed yet'))
    +(!q ? c('&mdash;','Needed each night<br>'+(m.budgetTotal?'No nights left this month':'No budget set'))
      : q.met ? c('Reached','The '+mon+' budget of '+dshNum(m.budgetTotal)+' is already made')
      : c(dshNum(q.gap/q.nights),'Needed each night on average<br>'+dshPlural(q.nights,'night')+' left to reach '+dshNum(m.budgetTotal)))+'</div>';
  if(s.rep && net!=null){
    var rows=[['Restaurant, lunch','rest_lunch'],['Restaurant, dinner','rest_dinner'],['Lounge, lunch','lounge_lunch'],['Lounge, dinner','lounge_dinner']].map(function(x){
      var n=s.rep[x[1]+'_net'], v=Number(s.rep[x[1]+'_covers'])||0; if(!Number(n) && !v) return '';
      return '<tr><td>'+x[0]+'</td><td>'+dshNum(n)+'</td><td>'+(v||'&mdash;')+'</td><td>'+(v?dshNum(n/v):'&mdash;')+'</td></tr>';
    }).join('');
    if(Number(s.rep.other_net)) rows+='<tr><td>Other</td><td>'+dshNum(s.rep.other_net)+'</td><td>&mdash;</td><td>&mdash;</td></tr>';
    if(rows) h+=dshLine('night','',label+' in detail','<table><tr><th></th><th>AED net</th><th>Covers</th><th>Per guest</th></tr>'+rows+'</table>');
  }
  return h;
}

function dshTeam(){
  var t=dshS('team').data; if(!t) return dshWait('team','the schedule');
  if(!t.total) return '<p class="dsh-note">Nobody is on the schedule today.</p>';
  var w=t.seenAt?RC.dubaiWallClock(new Date(t.seenAt)):null;
  return t.sections.map(function(s){
    return '<div class="dsh-row"><span>'+dshEsc(s.label||s.k)+'</span><b>'+s.inn+' of '+s.total+'</b><div class="dsh-track"><i style="width:'+Math.round(s.inn/s.total*100)+'%"></i></div></div>';
  }).join('')+(w?'<p class="dsh-note">Clocked in, of those on the schedule today. Clock last heard '+String(w.getHours()).padStart(2,'0')+':'+String(w.getMinutes()).padStart(2,'0')+'.</p>':'');
}

function dshDays(){
  var h='';
  if(dshCan('reservations')){
    if(!dshS('days').data) h=dshWait('days','SevenRooms');
    else h='<div class="dsh-days">'+resWeekDates().slice(1,6).map(function(d){
      var x=RESW.days[d], bad=!x||x.err;
      return '<div>'+dshDay(d,{weekday:'short',day:'numeric'})+'<b>'+(bad?'&mdash;':x.total)+'</b>'+(bad?'<small>not read</small>':'')+'</div>';
    }).join('')+'</div>';
  }
  if(dshCan('privateevents')){
    var e=dshS('events').data;
    if(!e) h+=dshWait('events','Events');
    else h+=dshLine('coming','', e.coming.length?'Events coming up: '+e.coming.length:'No confirmed events coming up',
      e.coming.slice(0,8).map(function(x){ return dshP('<b>'+dshDay(String(x.event_date).slice(0,10))+'</b>, '+dshEsc(x.client_name||x.company||'Private event')
        +(x.area?', '+dshEsc(x.area):'')+(x.guests?', '+x.guests+' guests':'')); }).join('')+dshP('Confirmed events only.')+dshLink('Open Events',"enterApp('privateevents')"));
  }
  return h;
}

function dshReviews(){
  var r=dshS('reviews').data; if(!r) return dshWait('reviews','the reviews');
  function row(a,b){ return '<div class="dsh-row"><span>'+a+'</span><b>'+b+'</b></div>'; }
  return row('Google rating'+(r.date<DSH.day?' on '+dshDay(r.date):''), r.rating+' &#9733;')+row('New reviews in 7 days',r.fresh)+row('3 stars or less, to read',r.low);
}

function renderToday(){
  setTimeout(function(){ dshLoad(false); }, 0);
  if(!DSH.day) DSH.day=chkToday().iso;
  function sec(w,t,link,body){ return '<section class="'+w+'"><h2>'+t+(link||'')+'</h2>'+body+'</section>'; }
  var left=(dshCan('revenue')?1:0)+(dshCan('reservations')||dshCan('privateevents')?1:0)+(dshCan('reviews')?1:0);   // cards beside the tall Team card
  var res=dshCan('reservations'), ev=dshCan('privateevents'), at=dshS('book').data?dshS('book').at:0, w=at?RC.dubaiWallClock(new Date(at)):null;
  return '<div class="dsh"><header><h1>Tonight at Roberto&rsquo;s</h1><p>'+dshDay(DSH.day,{weekday:'long',day:'numeric',month:'long'})
    +(w?' &middot; bookings read at '+String(w.getHours()).padStart(2,'0')+':'+String(w.getMinutes()).padStart(2,'0'):'')+'</p></header>'
    +dshBand()+'<div class="dsh-g">'
    +sec(res?'w7':'w12','Needs you now','',dshNeeds())
    +(res?sec('w5','Arrivals by time',dshLink('Book',"enterApp('reservations')"),dshArrivals()):'')
    +(dshCan('revenue')?sec('w7','Money',dshLink('Revenue',"enterApp('revenue')"),dshMoney()):'')
    +sec(left?'w5 r'+left:'w12','Team tonight',dshLink('Schedule','dshSchedule()'),dshTeam())
    +(res||ev?sec('w7',res?'Next 5 days, guests booked':'Events','',dshDays()):'')
    +(dshCan('reviews')?sec('w7','What guests say',dshLink('Reviews',"enterApp('reviews')"),dshReviews()):'')
    +'</div></div>';
}
