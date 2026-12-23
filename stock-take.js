// ══════════════════════════════════════════════════════════════════════════
// FOH STOCK TAKE MODULE — monthly inventory count, by SECTION.
// The FOH twin of the Kitchen stock take. Aung (cost controller) sends one Excel
// per bar section each month-end; each is its own list, flipped by the section
// buttons at the top — each is its own dept, own totals, own Excel back to Aung.
// SECTIONS (10 Jul 2026, at Aung's request — the old single "Beverage" list was
// split into five so each section is uploaded/counted/sent on its own):
//   Bar Food · Non Alcoholic · Alcoholic · Wine · Coffee & Tea · Tobacco.
// Items + prices come from the cost controller's monthly Excels (uploaded
// in-app); staff enter quantities live, gated by employee ID.
//
// Tables (FOH project paoaivwtkzujmrgrfjuq): stock_take_sheets / _items / _counts.
// NO schema change was needed — `dept` is free text (unique on venue+dept+month),
// so adding sections is purely this array. The old dept='beverage' rows stay in
// the DB as history (just no button), and dept='tobacco' carries over unchanged.
// Scale-ready: every row carries venue_id + dept(section key) + month.
//
// FOH integration: a single-page "Stock Take" tab (like Revenue / Operations),
// reached via enterApp('stocktake'). renderMain() writes a STABLE shell
// (#st-root); this module owns everything inside it (so realtime ticks elsewhere
// never clobber a count in progress). Reuses FOH globals: sb, SUPABASE_URL,
// SUPABASE_KEY, state.currentTab, toast().
//
// NOTE: no yield logic here — the Kitchen's 30% wild-seafood/tenderloin gross-up
// is food-only and deliberately omitted.
// ══════════════════════════════════════════════════════════════════════════

var STOCK_VENUE = 'robertos-difc';
// One entry per section = one upload/count/email each. `key` is the DB dept value
// (NEVER rename a key once live — it strands that section's history). `tobacco`
// kept as-is so its existing months carry over. Order = button order on screen.
// `fileHint` gates the uploader so the wrong section's Excel can't be loaded into
// the wrong tab (see stFileMatchesDept) — `notAny` stops "Alcoholic" swallowing
// the "Non Alcoholic" file, since one label is a substring of the other.
var STOCK_DEPTS = [
  { key:'barfood',   label:'Bar Food',      fileHint:{ any:['bar food'] } },
  { key:'nonalc',    label:'Non Alcoholic', fileHint:{ any:['non alcoholic','non-alcoholic'] } },
  { key:'alcoholic', label:'Alcoholic',     fileHint:{ any:['alcoholic'], notAny:['non alcoholic','non-alcoholic'] } },
  { key:'wine',      label:'Wine',          fileHint:{ any:['wine'] } },
  { key:'coffeetea', label:'Coffee & Tea',  fileHint:{ any:['coffee'] } },
  { key:'tobacco',   label:'Tobacco',       fileHint:{ any:['tobacco'] } },
  // Breakage (added 23 Dec 2026, asked for by Alessandro through Tell us): the
  // month's broken glass / crockery / equipment, uploaded from a file. It is NOT
  // stock — it stays out of the "also on another section" warnings and out of
  // the home stock-take tile. The file carries the quantities, so the upload
  // brings them in as counts (see stParseBreakRows / stApplyUpload).
  { key:'breakage',  label:'Breakage',      fileHint:{ any:['breakage','broken','breakages'] }, kind:'breakage' }
];
function stIsBreak(){ var d=STOCK_DEPTS.find(function(x){ return x.key===stDept; }); return !!(d && d.kind==='breakage'); }
// What the sheet is called on screen, in the email, the Excel and the print.
function stSheetName(){ return stIsBreak() ? 'Breakage' : stDeptLabel()+' Stock Take'; }
// Breakage is uploaded by whoever keeps the month's breakage list, not only
// the admin codes. Replacing a list that has numbers in it still needs
// "Clear all counts" first, which stays admin-only (anti-wipe guard).
function stCanUpload(){ return stIsSuper() || (!!stUser && stIsBreak()); }

// Review & send recipients (FOH). To Aung; cc Asarudeen.
// ⚠ This list is hardcoded, so a leaver keeps receiving the venue's stock take
// until someone edits it here — there is no screen for it. Jad Ballout removed
// 12 Sep 2026 when he left; his login was banned the same day. Manuel Petrosino
// removed 24 Sep 2026 when he left, same day as his login.
var STOCK_EMAIL_TO = 'ahtwe@robertos.ae';
var STOCK_EMAIL_CC = ['amohamed@robertos.ae'];

// Super-user passcodes — grant stock-take access on their own, NOT linked to any
// employee/roster record (so the holder never appears on the FOH schedule). Used
// by Francesco + shared with the cost controller as an admin code. Beta: security
// deferred, so this lives client-side. Counts are attributed to this label.
var STOCK_SUPER = { '1212': 'Stock Take Admin', '0000': 'Cost Controller', '2468': 'Stock Take Supervisor' };
var stMasterIds = {};   // codes added to STOCK_SUPER by the database's master-code check
// Destructive actions (Clear all counts, Upload/replace the month's list) are
// limited to these admin codes so a regular counter can't wipe a live count.
function stIsSuper(){ return !!(stUser && STOCK_SUPER[stUser.emp_id]); }
// Locking/unlocking a finalized month is Aung's call alone (his code, 0000) —
// not shared with the other admin codes, so it can't be triggered by mistake.
function stCanLock(){ return !!(stUser && (stUser.emp_id==='0000' || stUser.master)); }
// The month-vs-month comparison is a cost-controller tool, not a counting tool:
// only Aung's code (0000) sees it, so a counter is never shown last month's
// number while counting (which would anchor them into "confirming" it).
function stCanCompare(){ return !!(stUser && (stUser.emp_id==='0000' || stUser.master)); }

// ── history fallback for the July 2026 section split ──────────────────────
// Until June 2026 the whole bar was counted on ONE list, stored under the old
// combined dept 'beverage' ("Stock Take List -R's Bar 30.06.2026.xls", 884
// items, locked). In July it was split into Alcoholic / Non Alcoholic / Wine /
// Coffee & Tea. Those four therefore have NO earlier sheet under their own
// dept, and without this map the comparison would say "no earlier stock take"
// for them forever — even though June's numbers are sitting right there.
//
// Matching is by article code, so the combined sheet lines up item-for-item.
// Verified against the live data 1 Aug 2026: of this month's items, Wine finds
// a June count for 385 of 424, Alcoholic 327 of 342, Non Alcoholic 28 of 60.
// Bar Food and Coffee & Tea find none — they were not on June's bar list — so
// they are deliberately left out and keep saying there is nothing to compare.
//
// CRITICAL: when the fallback is used, June rows that belong to a DIFFERENT
// section are dropped (see stLoadPrevMonth). Otherwise Wine would inherit
// hundreds of alcoholic lines as "not on this month's list", and the "June
// closing" figure would be the whole bar's value shown against Wine alone.
var STOCK_PREV_FALLBACK = { wine:'beverage', alcoholic:'beverage', nonalc:'beverage' };
var STOCK_DEPT_LEGACY_LABEL = { beverage:"R's Bar — the one combined bar list" };

// Previous-month reference (the grey "Last month: …" line + last-month closing
// total) is BUILT but hidden for now. Flip to true to switch it back on — planned
// for July once June's inventory is done. When false, no prior-month data is even
// loaded, so the display naturally shows nothing.
var STOCK_SHOW_PREV = false;

// ══ COUNT KEY — a stock take is identified by the DATE it was counted ══════
// The `month` column is the count's KEY, not a calendar month. It holds a full
// date, 'YYYY-MM-DD', so a section can be counted at ANY cadence — the bar runs
// twice a month, the kitchen monthly, and weekly/daily/bi-monthly would need no
// further change. Each date is its own record: uploading a list for a NEW date
// starts a new count and cannot touch an earlier one.
//
// Rows created before August 2026 carry the old month label ('YYYY-MM'). Both
// forms are accepted everywhere below, and a month label is treated as that
// month's LAST DAY — which is what it always meant — so old and new sort and
// compare correctly even before the relabelling migration is run. Keep this
// tolerance: it is what stops a half-migrated database showing "Invalid Date".
function stKeyIsDate(k){ return /^\d{4}-\d{2}-\d{2}$/.test(String(k||'')); }
function stKeyIsMonth(k){ return /^\d{4}-\d{2}$/.test(String(k||'')); }
// the real calendar date a key stands for (month label -> that month's last day)
function stKeyDate(k){
  k = String(k||'');
  if(stKeyIsDate(k)) return new Date(k+'T12:00:00');
  if(stKeyIsMonth(k)){ var p=k.split('-'); return new Date(+p[0], +p[1], 0, 12); }   // day 0 of next month = last day of this one
  return null;
}
// "31 July 2026" for a dated count, "July 2026" for an old month-labelled one
function stPeriodLabel(k){
  var d = stKeyDate(k); if(!d) return String(k||'');
  return stKeyIsDate(k)
    ? d.toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'})
    : d.toLocaleDateString('en-GB',{month:'long',year:'numeric'});
}
function stPeriodShort(k){
  var d = stKeyDate(k); if(!d) return String(k||'');
  return stKeyIsDate(k)
    ? d.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'})
    : d.toLocaleDateString('en-GB',{month:'short',year:'numeric'});
}
// whole days between two keys — used to say "15 days" instead of implying a month
function stKeyGapDays(a, b){
  var da=stKeyDate(a), db=stKeyDate(b);
  if(!da||!db) return null;
  return Math.round(Math.abs(da-db)/86400000);
}

// ── state ──
var stDept    = 'barfood';   // current section (see STOCK_DEPTS keys)
var stSheet   = null;        // { month, status, ... }
var stMonth   = null;        // the current count's key — 'YYYY-MM-DD' (or legacy 'YYYY-MM')
var stItems   = [];          // [{id,item_group,code,name,unit,price,units,is_added}]
var stCounts  = {};          // item_id -> { qty, unit, counted_by, counted_by_name }
var stUser    = null;        // { emp_id, name }  (null until signed in; persists across dept switch)
var stSearch  = '';
var stCatFilters = [];       // [] = all categories, else list of item_group names to show
var stCountFilter = '';      // '' | 'counted' | 'uncounted' — which items to show
var stKindFilter = '';       // '' = everything | 'ingredient' | 'batch' (see stMatchesKind)
var stSortBy = '';           // '' | 'value' — highest value first, to spot mis-entries fast
var stUnitSel = {};          // item_id -> chosen unit (for 2-unit items)
var stChannel = null;
var stLoading = false;

// ── previous-month reference (read-only): what each item closed at last month ──
var stPrevRef   = {};        // ref-key -> { qty, unit, value }
var stPrevTotal = 0;         // previous month's closing total value
var stPrevMonth = null;      // 'YYYY-MM' of the previous sheet (null if none)
var stPrevLabel = '';        // e.g. 'May 2026'
var stPrevSrcDept  = null;   // which dept the prior sheet actually came from
var stPrevFallback = false;  // true = pulled from the old combined list, not this section's own history
var stPrevMatched  = 0;      // how many of THIS month's items found a prior count
var stPrevOptions  = [];     // every earlier count available to compare against, newest first
var stPrevChoice   = null;   // { key, dept } when Aung picked one himself (else the most recent)

function stActive(){ return typeof state==='object' && state && state.currentTab==='stocktake'; }
function stDeptLabel(){ var d=STOCK_DEPTS.find(function(x){return x.key===stDept;}); return d?d.label:stDept; }
// Does the picked file's name look like THIS section's Excel? Soft guard so the
// wrong section file can't be loaded into the wrong tab (the six files Aung sends
// are near-identical apart from the section in the name). Never blocks — it only
// warns + asks — so a differently-named file still gets through if that's intended.
function stFileMatchesDept(filename){
  var d = STOCK_DEPTS.find(function(x){ return x.key===stDept; });
  var h = d && d.fileHint; if(!h) return true;               // no hint = don't gate
  var n = String(filename||'').toLowerCase();
  if(h.notAny && h.notAny.some(function(s){ return n.indexOf(s)>-1; })) return false;
  if(h.any) return h.any.some(function(s){ return n.indexOf(s)>-1; });
  return true;
}
function stMoney(n){ return 'AED ' + (Number(n)||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}); }
function stEsc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

// price/unit for an item given the currently-chosen unit
function stItemPrice(it){
  var u = stUnitSel[it.id];
  if(u && Array.isArray(it.units)){
    var hit = it.units.find(function(x){ return x.unit===u; });
    if(hit) return Number(hit.price)||0;
  }
  return Number(it.price)||0;
}
function stItemUnit(it){ return stUnitSel[it.id] || it.unit || ''; }

// price for a given item + a specific unit (used for previous-month history,
// independent of the current session's unit picks)
function stPriceForUnit(it, unit){
  if(unit && Array.isArray(it.units)){
    var hit = it.units.find(function(x){ return x.unit===unit; });
    if(hit) return Number(hit.price)||0;
  }
  return Number(it.price)||0;
}
// stable identity across monthly re-uploads: article code if present, else name
function stRefKey(it){
  var c = (it.code==null?'':String(it.code)).trim();
  if(c) return 'c:'+c.toLowerCase();
  return 'n:'+String(it.name||'').trim().toLowerCase();
}
// the small grey "Last month: …" line under an item (empty if no prior count).
// Still gated on STOCK_SHOW_PREV even though the comparison tool now loads the
// same data for Aung — he gets the numbers in the compare panel, NOT next to the
// count boxes, so nothing on the counting screen changes for anybody.
function stPrevText(it){
  if(!STOCK_SHOW_PREV) return '';
  var r = stPrevRef[stRefKey(it)];
  if(!r) return '';
  return '<div class="st-prev">Last month: '+stEsc(String(r.qty))+(r.unit?' '+stEsc(r.unit):'')+' · '+stMoney(r.value)+'</div>';
}

// ── data load (scoped to the current dept) ──
// The LATEST count for this section. Sorted by the real calendar date, NOT by
// the key as text: a legacy month label ('2026-07') means 31 July but sorts
// BEFORE a mid-month count of the same month ('2026-07-15'), so plain text
// ordering would open the wrong count. Sorting on stKeyDate is correct whether
// or not the relabelling migration has been run — which is what makes the
// migration a tidy-up rather than a prerequisite.
function stSortKeysDesc(rows){
  return (rows||[]).slice().sort(function(a,b){
    var da=stKeyDate(a.month), db=stKeyDate(b.month);
    return (db?db.getTime():0) - (da?da.getTime():0);
  });
}
async function stLoadSheet(){
  var res = await sb.from('stock_take_sheets').select('*')
    .eq('venue_id',STOCK_VENUE).eq('dept',stDept);
  if(res.error && typeof toast==='function')
    toast('Could not load the stock take — check connection and reopen.', true);
  stSheet = stSortKeysDesc(res.data)[0] || null;
  stMonth = stSheet ? stSheet.month : null;
}
// Page through PostgREST's 1000-rows-per-request cap. WITHOUT this, a dept+month
// with more than 1000 items (or counts) silently loads only the first 1000 — no
// error — and the rest vanish from the totals, Excel and email. Each page rebuilds
// the query (a range can't be reused across awaits); we stop on the first short
// page. A stable secondary sort on id keeps pages from overlapping/skipping rows.
async function stFetchAllPaged(makeQuery){
  var out=[], from=0, PAGE=1000;
  for(;;){
    var res = await makeQuery().range(from, from+PAGE-1);
    if(res && res.error) return { data:out, error:res.error };
    var batch = (res && res.data) || [];
    out = out.concat(batch);
    if(batch.length < PAGE) break;
    from += PAGE;
  }
  return { data:out, error:null };
}
async function stLoadItems(){
  if(!stMonth){ stItems = []; return; }
  var res = await stFetchAllPaged(function(){
    return sb.from('stock_take_items').select('*')
      .eq('venue_id',STOCK_VENUE).eq('dept',stDept).eq('month',stMonth)
      .eq('active',true).order('sort_order').order('id');
  });
  stItems = res.data || [];
  if(res.error && typeof toast==='function')
    toast('Not all items loaded ('+stItems.length+' so far) — the total may be incomplete. Reopen Stock Take.', true);
}
// ── same article on another section's list ──
// The six section lists come from the cost controller's Excel files and some
// articles sit on two of them (teas, milk, coffee on Bar Food AND Coffee & Tea).
// Each list is counted on its own, so the stock gets counted — and valued —
// twice, sometimes in a different unit (2.92 packets on one, 2.9 KILOGRAM on the
// other = 4x the value). We can't know which list is right, so every such row
// says where else it is and what was counted there. Read-only.
var stOther = {};   // ref-key -> [{ dept, label, qty, unit, value }]
async function stLoadOtherDepts(){
  stOther = {};
  if(!stMonth || !stItems.length || stIsBreak()) return;
  var sh = await sb.from('stock_take_sheets').select('dept,month').eq('venue_id',STOCK_VENUE).neq('dept',stDept);
  if(sh.error) return;
  var latest = {};
  // only the six live sections — the retired combined list is history, not a second count
  var live = {}; STOCK_DEPTS.forEach(function(x){ if(x.kind!=='breakage') live[x.key] = 1; });
  stSortKeysDesc(sh.data).forEach(function(r){ if(live[r.dept] && !latest[r.dept]) latest[r.dept] = r.month; });
  var mine = {}; stItems.forEach(function(it){ mine[stRefKey(it)] = 1; });
  var depts = Object.keys(latest);
  for(var i=0;i<depts.length;i++){
    var d = depts[i];
    var it2 = await stFetchAllPaged(function(){
      return sb.from('stock_take_items').select('id,code,name,unit,price,units')
        .eq('venue_id',STOCK_VENUE).eq('dept',d).eq('month',latest[d]).eq('active',true).order('id');
    });
    var hits = (it2.data||[]).filter(function(x){ return mine[stRefKey(x)]; });
    if(!hits.length) continue;
    var cn = await sb.from('stock_take_counts').select('item_id,qty,unit')
      .eq('venue_id',STOCK_VENUE).eq('dept',d).eq('month',latest[d])
      .in('item_id', hits.map(function(x){ return x.id; }));
    var byId = {}; ((cn && cn.data)||[]).forEach(function(c){ byId[c.item_id] = c; });
    var lbl = (STOCK_DEPTS.find(function(x){ return x.key===d; })||{}).label || d;
    hits.forEach(function(x){
      var c = byId[x.id], q = c && c.qty!=null ? Number(c.qty) : null;
      var u = (c && c.unit) || x.unit || '';
      var k = stRefKey(x);
      (stOther[k] = stOther[k] || []).push({ dept:d, label:lbl, qty:q, unit:u,
        value: q==null ? 0 : Math.round(stPriceForUnit(x, u)*q*100)/100 });
    });
  }
}
function stOtherText(it){
  var o = stOther[stRefKey(it)]; if(!o || !o.length) return '';
  return '<div class="st-dup">⚠ Also on the '+o.map(function(x){
    return '<b>'+stEsc(x.label)+'</b> list'+(x.qty==null ? ' (not counted there)' : ' — counted there: '+stEsc(String(x.qty))+' '+stEsc(x.unit)+' · '+stMoney(x.value));
  }).join('; ')+'. Count it in one section only, or it is valued twice.</div>';
}
function stOtherBanner(){
  var n = 0, val = 0;
  stItems.forEach(function(it){ var o = stOther[stRefKey(it)]; if(o && o.length){ n++; val += stLineValue(it); } });
  if(!n) return '';
  return '<div class="st-dupbar">⚠ <b>'+n+' article'+(n===1?' is':'s are')+' also on another section\'s list</b> — '+
    stMoney(val)+' of this section\'s total may be counted twice. Each one is marked below.</div>';
}

// When the count is in a unit other than the article's own (e.g. Kilogram for a
// 250 g packet), say what that is in the article's own unit — 2.9 Kilogram of a
// 250 g tea is 11.6 packets, which the person can see is not what is on the shelf.
function stConvText(it){
  var c = stCounts[it.id], u = stItemUnit(it);
  if(!c || c.qty==null || !it.unit || u===it.unit) return '';
  var pu = stPriceForUnit(it, u), pb = Number(it.price)||0;
  if(!pu || !pb) return '';
  var eq = Math.round(Number(c.qty)*pu/pb*100)/100;
  return '= '+eq+' × '+it.unit;
}

async function stLoadCounts(){
  stCounts = {};
  if(!stMonth) return;
  var res = await stFetchAllPaged(function(){
    return sb.from('stock_take_counts').select('*')
      .eq('venue_id',STOCK_VENUE).eq('dept',stDept).eq('month',stMonth).order('id');
  });
  if(res.error && typeof toast==='function')
    toast('Not all counts loaded — reopen Stock Take to be sure the total is right.', true);
  (res.data||[]).forEach(function(r){
    stCounts[r.item_id] = { qty:r.qty, unit:r.unit, counted_by:r.counted_by, counted_by_name:r.counted_by_name };
    if(r.unit) stUnitSel[r.item_id] = r.unit;
  });
}

// ── previous-month reference: load the most recent EARLIER sheet (same dept) and
// build a per-item lookup of what it closed at. Read-only history — no realtime. ──
// Every earlier count for this section, newest first. The section's OWN history
// always comes first; the old combined bar list is only offered behind it (and
// only for the sections that were split out of it), so a section stops leaning
// on the fallback the moment it has one count of its own.
async function stLoadPrevOptions(){
  stPrevOptions = [];
  if(!stMonth) return;
  // "Earlier" is decided on the real date too — see stSortKeysDesc. A .lt() on
  // the text would treat 15 July as later than the July month-end.
  var now = stKeyDate(stMonth); if(!now) return;
  var earlier = function(rows, dept, fallback){
    stSortKeysDesc(rows).forEach(function(s){
      var d = stKeyDate(s.month);
      if(d && d.getTime() < now.getTime()) stPrevOptions.push({ key:s.month, dept:dept, fallback:fallback });
    });
  };
  var own = await sb.from('stock_take_sheets').select('month').eq('venue_id',STOCK_VENUE).eq('dept',stDept);
  earlier(own.data, stDept, false);
  var fb = STOCK_PREV_FALLBACK[stDept];
  if(fb){
    var fres = await sb.from('stock_take_sheets').select('month').eq('venue_id',STOCK_VENUE).eq('dept',fb);
    earlier(fres.data, fb, true);
  }
  // a choice left over from another section would silently compare the wrong list
  if(stPrevChoice && !stPrevOptions.some(function(o){ return o.key===stPrevChoice.key && o.dept===stPrevChoice.dept; })) stPrevChoice = null;
}
async function stLoadPrevMonth(){
  stPrevRef = {}; stPrevTotal = 0; stPrevMonth = null; stPrevLabel = '';
  stPrevSrcDept = null; stPrevFallback = false; stPrevMatched = 0;
  // Loaded when the per-item reference is switched on (STOCK_SHOW_PREV) OR when
  // Aung is signed in and needs the compare panel. Nobody else pays for the
  // extra two queries, and no prior number reaches the counting screen.
  // Scoped to stDept like everything else, so each section compares against its
  // OWN last month — switching section reloads this via stOpen().
  if(!STOCK_SHOW_PREV && !stCanCompare()) return;
  if(!stMonth) return;
  await stLoadPrevOptions();
  // Default = the count immediately before this one, whatever the gap: month-end
  // to month-end for the kitchen, 15 days for the bar. Aung can pick any earlier
  // count instead (e.g. the last month-end rather than the mid-month one).
  var chosen = null;
  if(stPrevChoice) chosen = stPrevOptions.find(function(o){ return o.key===stPrevChoice.key && o.dept===stPrevChoice.dept; });
  if(!chosen) chosen = stPrevOptions[0];
  if(!chosen) return;
  var srcDept = chosen.dept, fallback = chosen.fallback;
  stPrevMonth = chosen.key;
  stPrevSrcDept = srcDept; stPrevFallback = fallback;
  stPrevLabel = stPeriodLabel(stPrevMonth);
  var ires = await stFetchAllPaged(function(){
    return sb.from('stock_take_items').select('id,code,name,item_group,unit,price,units')
      .eq('venue_id',STOCK_VENUE).eq('dept',srcDept).eq('month',stPrevMonth).eq('active',true);
  });
  var cres = await stFetchAllPaged(function(){
    return sb.from('stock_take_counts').select('item_id,qty,unit')
      .eq('venue_id',STOCK_VENUE).eq('dept',srcDept).eq('month',stPrevMonth);
  });
  // On the fallback path the source sheet covers the WHOLE bar, so keep only the
  // articles that are on this section's list. Without this filter Wine would show
  // every alcoholic line as "not on this month's list", and the June closing
  // figure would be the whole bar's value presented as Wine's.
  var keep = null;
  if(fallback){ keep = {}; stItems.forEach(function(it){ keep[stRefKey(it)] = 1; }); }
  var countByItem = {};
  (cres.data||[]).forEach(function(c){ if(c.qty!=null) countByItem[c.item_id] = c; });
  (ires.data||[]).forEach(function(it){
    var c = countByItem[it.id]; if(!c) return;
    var k = stRefKey(it);
    if(keep && !keep[k]) return;                 // belongs to another section
    // rounded per line, same as stLineValue, so the prior-month side of every
    // comparison ties to the fil too
    var val = Math.round(stPriceForUnit(it, c.unit) * Number(c.qty) * 100)/100;
    // name/group carried too: an item counted last month can be MISSING from this
    // month's uploaded list entirely, and the compare panel still has to name it.
    var ex = stPrevRef[k];
    if(ex){ ex.qty = Number(ex.qty)+Number(c.qty); ex.value += val; }   // same article twice in a list — sum, never overwrite
    else stPrevRef[k] = { qty:c.qty, unit:c.unit||it.unit||'', value:val, name:it.name||'', group:it.item_group||'Other' };
    stPrevTotal += val;
  });
  stPrevMatched = Object.keys(stPrevRef).length;
}
// One line naming exactly where the "last month" numbers came from. Shown in the
// panel and written into the Excel — a comparison against a differently-shaped
// sheet must never look like a like-for-like one.
function stPrevSourceNote(){
  if(!stPrevMonth) return '';
  if(!stPrevFallback) return '';
  var lbl = STOCK_DEPT_LEGACY_LABEL[stPrevSrcDept] || stPrevSrcDept;
  return 'Before the sections were split, '+stDeptLabel()+' was counted inside '+lbl+
         '. '+stPrevMatched+' of this month\'s '+stItems.length+' items were found on that sheet and are compared below; the rest show as new.';
}

// ── realtime: live multi-person counting (per dept + month) ──
function stSubscribe(){
  if(stChannel){ sb.removeChannel(stChannel); stChannel = null; }
  if(!stMonth) return;
  stChannel = sb.channel('stock_take_'+stDept+'_'+stMonth)
    .on('postgres_changes', { event:'*', schema:'public', table:'stock_take_counts', filter:'month=eq.'+stMonth },
      function(payload){
        var r = payload.new || payload.old; if(!r) return;
        if(r.dept && r.dept!==stDept) return;           // ignore the other list's changes
        if(payload.eventType==='DELETE'){ delete stCounts[r.item_id]; }
        else { stCounts[r.item_id] = { qty:r.qty, unit:r.unit, counted_by:r.counted_by, counted_by_name:r.counted_by_name }; }
        if(stActive()){ stUpdateRowUI(r.item_id); stRenderTotals(); }
      })
    .on('postgres_changes', { event:'*', schema:'public', table:'stock_take_items', filter:'month=eq.'+stMonth },
      function(){ if(stActive()){ stLoadItems().then(function(){ if(stActive()) stSafeRenderRows(); }); } })
    .on('postgres_changes', { event:'UPDATE', schema:'public', table:'stock_take_sheets', filter:'month=eq.'+stMonth },
      function(payload){
        // an admin locked/unlocked this sheet on another device — freeze/unfreeze here too, instantly
        var r = payload.new; if(!r || r.dept!==stDept || !stSheet || r.id!==stSheet.id) return;
        var wasLocked = !!stSheet.locked;
        stSheet = r;
        if(!!r.locked!==wasLocked && stActive()) stRender();
      })
    .subscribe();
}

// ── employee-ID gate (validated against the FOH staff list) ──
async function stSignIn(){
  var inp = document.getElementById('st-empid');
  var id = inp ? (inp.value||'').trim() : '';
  if(!id){ if(inp) inp.focus(); return; }
  // super-user passcode (e.g. 1212) — access without any staff/roster record
  if(!STOCK_SUPER[id]){ var mn = await fohMasterName(id); if(mn){ STOCK_SUPER[id] = mn; stMasterIds[id] = true; } }
  if(STOCK_SUPER[id]){
    stUser = { emp_id:id, name:STOCK_SUPER[id], master:!!stMasterIds[id] };
    // Aung's compare panel needs last month's sheet for THIS section, which
    // wasn't loaded before he identified himself. Fetch it once, here, then draw.
    if(stCanCompare() && !stPrevMonth) await stLoadPrevMonth();
    stRender(); return;
  }
  var res = await sb.from('foh_staff').select('id,name,emp_id').eq('emp_id', id).eq('active', true).limit(1);
  var staff = res.data && res.data[0];
  if(!staff){
    toast('Employee ID '+id+' not recognised — check and try again.', true);
    return;
  }
  stUser = { emp_id:id, name:staff.name };
  stRender();
}
function stSignOut(){ stUser = null; stRender(); }

// ── write one item's count (upsert / delete on empty), optimistic + rollback ──
async function stSetQty(itemId, value){
  if(!stUser) return;
  if(stIsLocked()){ toast('This month is locked — counts can no longer be changed.', true); stUpdateRowUI(itemId); return; }
  var prev = stCounts[itemId] ? Object.assign({}, stCounts[itemId]) : null;
  var it = stItems.find(function(x){ return x.id===itemId; });
  var unit = it ? stItemUnit(it) : null;
  // normalise: trim + accept a decimal comma ("4,5" -> "4.5"). Only a BLANK box
  // clears the count; garbage (letters, "4,5,6", negatives) is rejected WITHOUT
  // touching the saved number — never silently delete a real count.
  var raw = (value==null?'':String(value)).trim().replace(',', '.');
  var res;
  if(raw === ''){
    delete stCounts[itemId];
    res = await sb.from('stock_take_counts').delete().eq('item_id', itemId);
  } else {
    var qty = Number(raw);
    if(isNaN(qty) || qty < 0){
      toast('"'+value+'" is not a valid number — count left unchanged.', true);
      stUpdateRowUI(itemId);   // put the saved value back in the box
      return res || {};
    }
    stCounts[itemId] = { qty:qty, unit:unit, counted_by:stUser.emp_id, counted_by_name:stUser.name };
    var row = { item_id:itemId, venue_id:STOCK_VENUE, dept:stDept, month:stMonth,
                qty:qty, unit:unit, counted_by:stUser.emp_id, counted_by_name:stUser.name,
                updated_at:new Date().toISOString() };
    res = await sb.from('stock_take_counts').upsert(row, { onConflict:'item_id' });
  }
  if(res && res.error){
    if(prev) stCounts[itemId] = prev; else delete stCounts[itemId];
    toast('That count did NOT save — check the connection and tap again.', true);
    console.warn('stock_take_counts save failed', res.error);
  }
  stUpdateRowUI(itemId);
  stRenderTotals();
  return res || {};
}

// ── ADD to a count (the "+ add" box): sum what you just found onto the running
// total. The add happens ATOMICALLY on the server (stock_take_add RPC) so two
// people adding at the same moment never lose a bottle. We show the change
// optimistically, then trust the server's returned running total. ──
async function stAddQty(itemId, value){
  if(!stUser) return;
  if(stIsLocked()){ toast('This month is locked — counts can no longer be changed.', true); var b=document.getElementById('st-add-'+itemId); if(b) b.value=''; return; }
  var addBox = document.getElementById('st-add-'+itemId);
  var raw = (value==null?'':String(value)).trim().replace(',', '.');   // accept "2,5"
  var delta = Number(raw);
  if(raw==='' || isNaN(delta) || delta===0){ if(addBox) addBox.value=''; return; }
  var it = stItems.find(function(x){ return x.id===itemId; });
  var unit = it ? stItemUnit(it) : null;
  var prev = stCounts[itemId] ? Object.assign({}, stCounts[itemId]) : null;
  // optimistic: bump the local running total straight away
  var base = (prev && prev.qty!=null) ? Number(prev.qty) : 0;
  stCounts[itemId] = { qty:base+delta, unit:unit, counted_by:stUser.emp_id, counted_by_name:stUser.name };
  stUpdateRowUI(itemId); stRenderTotals();
  var res = await sb.rpc('stock_take_add', {
    p_item_id:itemId, p_venue_id:STOCK_VENUE, p_dept:stDept, p_month:stMonth,
    p_delta:delta, p_unit:unit, p_counted_by:stUser.emp_id, p_counted_by_name:stUser.name });
  if(res && res.error){
    if(prev) stCounts[itemId]=prev; else delete stCounts[itemId];
    stUpdateRowUI(itemId); stRenderTotals();
    toast('That add did NOT save — check the connection and try again.', true);
    console.warn('stock_take_add failed', res.error);
    return;
  }
  // server is the source of truth for the running total
  if(res && res.data!=null){
    stCounts[itemId].qty = Number(res.data);
    stUpdateRowUI(itemId); stRenderTotals();
  }
  if(addBox){ addBox.value=''; }   // clear, ready for the next person
}

// ── derived ──
// ── ingredients vs batches ───────────────────────────────────────────────
// The cost controller's list already separates them: an in-house preparation
// sits in an item group starting "Batch Recipe" (the Alcoholic section carries
// 27 "Batch Recipe (Bar)" — cordials, infusions, syrups). Everything else is a
// bought ingredient. Splitting the two means someone counting bottles isn't
// scrolling past the preps to find them.
//
// ADDED ITEMS APPEAR IN BOTH VIEWS. The "+ Add missing item" ones were typed in
// by hand and nobody classified them, so guessing would drop items off whichever
// list they were guessed out of. An item nobody sees is an item nobody counts:
// showing one twice costs a glance, missing one costs the count.
function stIsBatch(it){ return /^batch recipe/i.test(String(it.item_group||'')); }
function stMatchesKind(it){
  if(stKindFilter==='batch')      return stIsBatch(it) || !!it.is_added;
  if(stKindFilter==='ingredient') return !stIsBatch(it);
  return true;
}
// only offer the toggle where the list actually has both kinds
function stSheetHasBatches(){ return stItems.some(stIsBatch); }
// how much of the CURRENT view is done — "18 of 27 counted" beats a whole-list
// number when someone is working through just the batches.
function stKindProgress(){
  var shown=0, done=0;
  stItems.forEach(function(it){
    if(!stMatchesKind(it)) return;
    if(stCatFilters.length && stCatFilters.indexOf(it.item_group||'Other')===-1) return;
    shown++;
    var c=stCounts[it.id]; if(c && c.qty!=null) done++;
  });
  return { shown:shown, counted:done };
}
function stFilteredItems(){
  var q = stSearch.toLowerCase();
  var out = stItems.filter(function(it){
    if(!stMatchesKind(it)) return false;
    if(stCatFilters.length && stCatFilters.indexOf(it.item_group||'Other')===-1) return false;
    var c=stCounts[it.id], counted = !!(c && c.qty!=null);
    if(stCountFilter==='counted' && !counted) return false;
    if(stCountFilter==='uncounted' && counted) return false;
    if(q && it.name.toLowerCase().indexOf(q)===-1 && String(it.code||'').indexOf(q)===-1) return false;
    return true;
  });
  if(stSortBy==='value') out = out.slice().sort(function(a,b){ return stLineValue(b)-stLineValue(a); });
  return out;
}
function stCats(){ return Array.from(new Set(stItems.map(function(i){ return i.item_group||'Other'; }))); }
// Line value = EXACTLY the Excel line (qty × price, rounded to fils per line), so
// the screen, the email, the Excel and the compare panel all agree to the fil.
// It was unrounded here while the Excel already rounded per line, so a long list
// drifted a couple of fils between the two — and in the compare panel the per-item
// differences did not add up to the headline difference (Wine: 6,422.01 of rows
// against a 6,422.03 header, 1 Aug 2026). Matches Kitchen, which fixed this first.
function stLineValue(it){ var c = stCounts[it.id]; if(!c||c.qty==null) return 0; return Math.round(stItemPrice(it)*Number(c.qty)*100)/100; }
function stGrandTotal(){ var t=0; stItems.forEach(function(it){ t+=stLineValue(it); }); return t; }
function stCountedCount(){ var n=0; stItems.forEach(function(it){ var c=stCounts[it.id]; if(c&&c.qty!=null) n++; }); return n; }
// Total for what the category + ingredient/batch filters are showing, so the
// number under the toolbar always describes the list underneath it.
function stCategoryTotal(){ var t=0; stItems.forEach(function(it){ if(!stMatchesKind(it)) return; if(!stCatFilters.length||stCatFilters.indexOf(it.item_group||'Other')>-1) t+=stLineValue(it); }); return t; }
// label for the category bar: "All categories" · a single name · "N categories"
// The line under the toolbar: what you are looking at, and how much of THIS
// list is done. The whole-list counter at the top can't answer that once
// someone is working through only the batches.
function stViewLabelText(){
  var kind = stKindFilter==='batch' ? 'Batches' : stKindFilter==='ingredient' ? 'Ingredients' : '';
  var base = [kind, stCatLabelText()].filter(Boolean).join(' · ');
  var p = stKindProgress();
  return base + ' · ' + p.counted + ' of ' + p.shown + ' counted';
}
function stCatLabelText(){
  if(!stCatFilters.length) return 'All categories';
  if(stCatFilters.length===1) return stCatFilters[0];
  return stCatFilters.length+' categories';
}
// once the cost controller finalizes a month, it's locked — no more entering/adjusting/clearing counts
function stIsLocked(){ return !!(stSheet && stSheet.locked); }

// ── self-contained CSS (no dependency on FOH's own button/card classes) ──
function stInjectCss(){
  if(document.getElementById('st-css')) return;
  var s = document.createElement('style'); s.id='st-css';
  s.textContent =
    '#st-root{padding:0 0 70px;max-width:920px;margin:0 auto}'+
    // six sections: a responsive grid that wraps — ~3 per row on a phone, all six
    // in a row on a wide screen. Buttons centre + allow a 2-line label so
    // "Non Alcoholic" / "Coffee & Tea" never clip.
    '.st-deptbar{display:grid;grid-template-columns:repeat(auto-fit,minmax(104px,1fr));gap:8px;padding:14px 14px 4px}'+
    '.st-deptbtn{display:flex;align-items:center;justify-content:center;text-align:center;min-height:44px;padding:4px 6px;border:1px solid #c9a84c;background:#fff;color:#7a1218;font-weight:700;font-size:13px;line-height:1.15;border-radius:10px;cursor:pointer}'+
    '.st-deptbtn.active{background:#410207;color:#f5ede0;border-color:#410207}'+
    '.st-title{padding:12px 14px 0;font-family:Georgia,serif;color:#410207;font-size:20px;font-weight:700}'+
    '.st-sub{padding:0 14px;color:#4F4535;font-size:12px}'+
    '.st-gate{margin:12px 14px;padding:12px;background:#fbe7d8;border:1px solid #e3c79a;border-radius:10px}'+
    '.st-gate b{color:#7a1218}'+
    '.st-who{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:12px 14px;font-size:13px;color:#4F4535}'+
    '.st-who b{color:#410207}'+
    '.st-cards{display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:8px 14px 0}'+
    '.st-card{background:#fff;border:1px solid #e8ddc9;border-radius:12px;padding:12px}'+
    '.st-card.dark{background:#410207;border-color:#410207}'+
    '.st-card.dark .st-num{color:#f5ede0}.st-card.dark .st-label{color:#d8c7a8}'+
    '.st-num{font-size:20px;font-weight:800;color:#410207;font-variant-numeric:tabular-nums}'+
    '.st-label{font-size:11px;color:#4F4535;text-transform:uppercase;letter-spacing:1px;margin-top:2px}'+
    '.st-toolbar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:10px 14px 2px}'+
    '.st-input,.st-select{height:38px;border:1px solid #c9a84c;border-radius:8px;padding:0 10px;font-size:14px;background:#fff}'+
    '.st-kindbar{display:flex;gap:8px;padding:8px 14px 0}'+
    '.st-kindbtn{flex:1;min-height:42px;border:1px solid #c9a84c;background:#fff;color:#7a1218;font-weight:700;font-size:13px;border-radius:10px;cursor:pointer;padding:4px 6px}'+
    '.st-kindbtn.active{background:#410207;color:#f5ede0;border-color:#410207}'+
    '.st-catbar{display:flex;align-items:center;justify-content:space-between;padding:8px 14px 2px;font-size:13px;gap:10px;flex-wrap:wrap}'+
    '.st-catbar b{color:#410207}'+
    '.st-muted{font-size:12px;color:#4F4535}'+
    '.st-cat{background:#410207;color:#f5ede0;font-size:11px;letter-spacing:1.2px;text-transform:uppercase;padding:6px 14px;margin-top:6px}'+
    '.st-actions{display:flex;gap:8px;padding:8px 14px 4px;flex-wrap:wrap}'+
    '.st-btn{flex:1;min-width:108px;height:40px;border:1px solid #c9a84c;background:#fff;color:#410207;font-weight:700;font-size:13px;border-radius:9px;cursor:pointer;padding:0 12px}'+
    '.st-btn:hover{background:#fbf4e6}'+
    '.st-btn.danger{color:#7a1218;border-color:#d98a8a}'+
    '.st-row{padding:9px 14px;border-bottom:1px solid #e8ddc9;transition:background .12s}'+
    '.st-row.locked{opacity:.55}'+
    '.st-row.active{background:#fbe7cf}'+
    '.st-main{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:12px}'+
    '.st-namecol{min-width:0}'+
    '.st-name{font-size:14px;font-weight:600;color:#2a1a10;line-height:1.25}'+
    '.st-tag{font-size:10px;font-weight:700;color:#7a4a00;background:#f6d79a;border-radius:5px;padding:1px 6px;margin-left:6px}'+
    '.st-meta{margin-top:4px}'+
    '.st-prev{margin-top:3px;font-size:11px;color:#4F4535;font-style:italic}'+
    '.st-conv{font-size:12px;font-weight:700;color:#7A2E00}.st-conv:empty{display:none}'+
    '.st-dup{margin-top:4px;padding:5px 8px;border-radius:6px;background:#FFF1D6;color:#5A2600;font-size:12px;line-height:1.35}'+
    '.st-dupbar{margin:10px 14px 0;padding:9px 12px;border-radius:8px;background:#FFF1D6;border:1px solid #E0B060;color:#5A2600;font-size:13px;line-height:1.4}'+
    '.st-prevtotal{padding:6px 14px 0;font-size:12px;color:#4F4535}'+
    '.st-prevtotal b{color:#410207}'+
    '.st-lockbanner{margin:10px 14px 0;padding:10px 12px;background:#f3eee6;border:1px solid #c9a84c;border-radius:10px;font-size:13px;color:#5a4a2a;line-height:1.4}'+
    '.st-qtywrap{justify-self:center;display:flex;flex-direction:column;align-items:center;gap:4px}'+
    '.st-qty{width:76px;height:38px;text-align:center;border:1px solid #c9a84c;border-radius:8px;font-size:16px;background:#fff}'+
    '.st-add{width:76px;height:30px;text-align:center;border:1px dashed #1d7a4a;border-radius:8px;font-size:13px;color:#1B6F44;background:#f3faf5}'+
    '.st-add::placeholder{color:#3E6B51}'+
    '.st-unit{height:30px;background:#e1d3c2;border:1px solid #cbb892;border-radius:6px;font-size:12px;color:#4F4535;max-width:min(180px,100%);padding:0 4px}'+
    '.st-line{justify-self:end;min-width:96px;text-align:right;font-weight:700;color:#410207;font-size:13px;font-variant-numeric:tabular-nums}'+
    '.st-addbtn{margin:14px;width:calc(100% - 28px);height:42px;border:1px dashed #c9a84c;background:#fff;color:#410207;font-weight:700;border-radius:10px;cursor:pointer}'+
    '.st-nodata{padding:26px 14px;text-align:center;color:#4F4535;font-size:13px}'+
    '.st-modal{position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:99999}'+
    '.st-modal-box{background:#fff;border-radius:12px;padding:18px;width:90%;max-width:360px}'+
    '.st-modal input{width:100%;height:38px;border:1px solid #c9a84c;border-radius:8px;padding:0 10px;font-size:14px;box-sizing:border-box}'+
    // ── month-vs-month comparison panel (cost controller only) ──
    '.st-cmp-wrap{position:fixed;inset:0;background:rgba(0,0,0,.5);display:flex;align-items:flex-start;justify-content:center;z-index:99999;padding:16px;overflow:auto}'+
    '.st-cmp-box{background:#faf5ec;border-radius:12px;width:100%;max-width:1000px;padding:16px;box-sizing:border-box}'+
    '.st-cmp-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:12px}'+
    '.st-cmp-title{font-family:Georgia,serif;font-size:20px;color:#410207}'+
    '.st-cmp-sub{font-size:12px;color:#4F4535;margin-top:3px;line-height:1.45;max-width:640px}'+
    '.st-cmp-sub b{color:#410207}'+
    '.st-cmp-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:10px}'+
    '.st-cmp-card{background:#fff;border:1px solid #e3d5bb;border-radius:10px;padding:10px 12px}'+
    '.st-cmp-card.up{background:#f1f8f3;border-color:#bcd9c6}'+
    '.st-cmp-card.down{background:#fdf1f1;border-color:#e3bcbc}'+
    '.st-cmp-num{font-family:Georgia,serif;font-size:19px;color:#410207;font-variant-numeric:tabular-nums}'+
    '.st-cmp-lbl{font-size:11px;letter-spacing:.8px;text-transform:uppercase;color:#4F4535;margin-top:2px}'+
    '.st-cmp-warn{background:#fdf6e3;border:1px solid #d9c07a;border-radius:9px;padding:9px 11px;font-size:12px;color:#5a4a2a;line-height:1.45;margin-bottom:10px}'+
    '.st-cmp-ctrl{display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin-bottom:6px;font-size:13px;color:#5a4a2a}'+
    '.st-cmp-ctrl label{display:flex;align-items:center;gap:6px}'+
    '.st-cmp-ctrl .st-input{width:90px;height:32px}'+
    '.st-cmp-ctrl .st-btn{flex:none}'+
    '.st-cmp-count{font-size:12px;color:#4F4535;margin-bottom:8px}'+
    '.st-cmp-scroll{overflow-x:auto;border:1px solid #e3d5bb;border-radius:10px;background:#fff}'+
    '.st-cmp-tbl{border-collapse:collapse;width:100%;font-size:13px;min-width:640px}'+
    '.st-cmp-tbl th{text-align:left;font-size:10px;letter-spacing:1px;text-transform:uppercase;color:#f5ede0;background:#410207;padding:7px 9px;position:sticky;top:0}'+
    '.st-cmp-tbl th.r,.st-cmp-tbl td.r{text-align:right}'+
    '.st-cmp-tbl td{padding:7px 9px;border-bottom:1px solid #eee2cf;vertical-align:top;font-variant-numeric:tabular-nums}'+
    '.st-cmp-tbl tr.lvl-big td{background:#fdf0f0}'+
    '.st-cmp-tbl tr.lvl-big td:first-child{box-shadow:inset 4px 0 0 #7a1218}'+
    '.st-cmp-tbl tr.lvl-watch td{background:#fdf8ea}'+
    '.st-cmp-tbl tr.lvl-watch td:first-child{box-shadow:inset 4px 0 0 #c9a84c}'+
    '.st-cmp-name{font-weight:600;color:#2a1a10}'+
    '.st-cmp-grp{font-size:11px;color:#4F4535;margin-top:2px}'+
    '.st-cmp-note{color:#7a1218}'+
    '.st-cmp-sm{font-size:11px;color:#4F4535}'+
    '.st-cmp-tbl td.neg b{color:#7a1218}'+
    '.st-cmp-tbl td.pos b{color:#1B6F44}';
  document.head.appendChild(s);
}

// ── render the whole screen into #st-root ──
function stRender(){
  stInjectCss();
  var root = document.getElementById('st-root'); if(!root) return;
  var deptBar = '<div class="st-deptbar">'+ STOCK_DEPTS.map(function(d){
      return '<button class="st-deptbtn'+(d.key===stDept?' active':'')+'" onclick="stSetDept(\''+d.key+'\')">'+stEsc(d.label)+'</button>';
    }).join('') + '</div>';

  if(stLoading){
    root.innerHTML = deptBar + '<div class="st-nodata">Loading '+stEsc(stDeptLabel())+'…</div>';
    return;
  }
  if(!stMonth){
    root.innerHTML = deptBar +
      '<div class="st-title">'+stEsc(stSheetName())+'</div>'+
      '<div class="st-sub">'+(stIsBreak()?'No breakage uploaded yet':'No month loaded yet')+'</div>'+
      stGateHtml()+
      (stCanUpload()
        ? '<div style="padding:14px"><button class="st-btn" style="flex:none" onclick="stShowUpload()">'+(stIsBreak()?'Upload this month\'s breakage (.xls / .xlsx)':'Upload this month\'s list (.xls)')+'</button></div>'
        : stIsBreak()
          ? '<div class="st-nodata">Enter your employee ID, then upload the month\'s breakage file.</div>'
        : stUser
          ? '<div class="st-nodata">No list for this month yet — ask the cost controller or an admin (code 1212 / 0000 / 2468) to upload it.</div>'
          : '<div class="st-nodata">Enter your employee ID, then ask an admin to upload this month\'s list.</div>');
    return;
  }
  var monLabel = stPeriodLabel(stMonth);

  root.innerHTML =
    deptBar +
    '<div class="st-title">'+stEsc(stSheetName())+' · '+stEsc(monLabel)+'</div>'+
    '<div class="st-sub">'+(stIsBreak()
      ? stItems.length+' lines · from the uploaded file · tap a quantity to correct it'
      : stItems.length+' items · shared live · tap a quantity to count')+'</div>'+
    (stIsLocked() ? '<div class="st-lockbanner">🔒 This month is <b>locked</b>'+(stSheet.locked_by_name?' by '+stEsc(stSheet.locked_by_name):'')+' — counts can no longer be entered, added to, or cleared. Email/Excel/Print still work.</div>' : '')+
    stGateHtml()+
    '<div class="st-cards">'+
      '<div class="st-card dark"><div class="st-num" id="st-grand">'+stMoney(stGrandTotal())+'</div><div class="st-label">'+(stIsBreak()?'Breakage value':'Counted value (all)')+'</div></div>'+
      '<div class="st-card"><div class="st-num"><span id="st-counted">'+stCountedCount()+'</span> / '+stItems.length+'</div><div class="st-label">'+(stIsBreak()?'Lines with a quantity':'Items counted')+'</div></div>'+
    '</div>'+
    (STOCK_SHOW_PREV && stPrevTotal>0 ? '<div class="st-prevtotal">Last month ('+stEsc(stPrevLabel)+') closing value: <b>'+stMoney(stPrevTotal)+'</b> · shown per item below for reference</div>' : '')+
    '<div class="st-toolbar">'+
      '<input class="st-input" id="st-search" placeholder="Search items…" value="'+stEsc(stSearch)+'" oninput="stOnSearch(this.value)" style="flex:1;min-width:140px">'+
      '<button class="st-select" id="st-cat-btn" onclick="stShowCatFilter()" style="text-align:left;cursor:pointer">'+stEsc(stCatLabelText())+' ▾</button>'+
      '<select class="st-select" id="st-countfilter" onchange="stOnCountFilter(this.value)">'+
        '<option value=""'+(stCountFilter===''?' selected':'')+'>All items</option>'+
        '<option value="counted"'+(stCountFilter==='counted'?' selected':'')+'>Counted only</option>'+
        '<option value="uncounted"'+(stCountFilter==='uncounted'?' selected':'')+'>Not counted yet</option>'+
      '</select>'+
      '<select class="st-select" id="st-sortby" onchange="stOnSort(this.value)">'+
        '<option value=""'+(stSortBy===''?' selected':'')+'>List order</option>'+
        '<option value="value"'+(stSortBy==='value'?' selected':'')+'>Highest value first</option>'+
      '</select>'+
      (stCanUpload()?'<button class="st-btn" style="flex:none" onclick="stShowUpload()">'+(stIsBreak()?'Upload breakage':'Upload month')+'</button>':'')+
    '</div>'+
    // Ingredients / Batches — only where the list actually holds both kinds, so
    // a section without prep items never grows a control that does nothing.
    (stSheetHasBatches() ? '<div class="st-kindbar">'+
      [['','Everything'],['ingredient','Ingredients'],['batch','Batches']].map(function(k){
        return '<button class="st-kindbtn'+(stKindFilter===k[0]?' active':'')+'" onclick="stOnKind(\''+k[0]+'\')">'+k[1]+'</button>';
      }).join('')+
    '</div>' : '')+
    '<div class="st-catbar"><span id="st-catlabel">'+stEsc(stViewLabelText())+'</span>'+
      '<span class="st-muted">category total <b id="st-catsub">'+stMoney(stCategoryTotal())+'</b></span></div>'+
    (stUser? '<div class="st-actions">'+
        '<button class="st-btn" onclick="stReviewSend()">Email to Aung</button>'+
        '<button class="st-btn" onclick="stExportExcel()">Download Excel</button>'+
        '<button class="st-btn" onclick="stPrint()">Print</button>'+
        (stIsSuper() && !stIsLocked() ?'<button class="st-btn danger" onclick="stClearAllCounts()">Clear all counts</button>':'')+
        (stCanCompare() ? '<button class="st-btn" onclick="stShowCompare()">📊 Compare with previous count</button>' : '')+
        (stCanLock() ? (stIsLocked()
          ? '<button class="st-btn" onclick="stUnlockMonth()">🔓 Unlock this month</button>'
          : '<button class="st-btn" onclick="stLockMonth()">🔒 Lock this month</button>') : '')+
      '</div>' : '')+
    (stUser && !stIsLocked() && stVoiceSupported() ? '<div style="display:flex;gap:8px;margin:8px 14px 0">'+
        '<button class="st-btn" style="flex:1;background:#410207;color:#f5ede0;height:46px;font-size:15px" onclick="stVoiceStart()">🎤 Count by voice</button>'+
        '<select class="st-select" style="flex:none;height:46px" title="Voice language — set it to the section you are counting" onchange="stVoiceLang=this.value">'+
          ['en-GB','fr-FR','it-IT'].map(function(L){ var lbl={'en-GB':'EN','fr-FR':'FR','it-IT':'IT'}[L]; return '<option value="'+L+'"'+(stVoiceLang===L?' selected':'')+'>'+lbl+'</option>'; }).join('')+
        '</select></div>' : '')+
    (stUser && !stIsLocked() && stIsBreak() ?'<div style="padding:4px 14px 0;font-size:12px;color:#4F4535;line-height:1.4">The quantities came from the breakage file. Wrong number? Type the right one in the white box. Something missing? Use <b>+ Add missing item</b>.</div>':'')+
    (stUser && !stIsLocked() && !stIsBreak() ?'<div style="padding:4px 14px 0;font-size:12px;color:#4F4535;line-height:1.4">Type the <b>total</b> you counted in the white box. Use the green <b>+ add</b> box to add onto a count someone already started (e.g. a second person or the store-room).'+(stVoiceSupported()?' Or tap <b>🎤 Count by voice</b> and say the item and how many.':'')+'</div>':'')+
    stOtherBanner()+
    '<div id="st-rows"></div>'+
    '<button class="st-addbtn" onclick="stShowAdd()">+ Add missing item</button>';

  stRenderRows();
}

function stRenderRows(){
  var c = document.getElementById('st-rows'); if(!c) return;
  var items = stFilteredItems();
  if(!items.length){ c.innerHTML = '<div class="st-nodata">No items match your search.</div>'; return; }
  var disabled = !stUser || stIsLocked();   // no user signed in, OR this month is finalized/locked
  var flat = stSortBy==='value';   // sorted-by-value is a flat ranked list — category dividers would be meaningless, show the category inline instead
  var html = '';
  var lastCat = null;
  items.forEach(function(it){
    var cat = it.item_group||'Other';
    if(!flat && cat!==lastCat){ html += '<div class="st-cat">'+stEsc(cat)+'</div>'; lastCat = cat; }
    var c2 = stCounts[it.id];
    var qv = (c2&&c2.qty!=null) ? c2.qty : '';
    var multi = Array.isArray(it.units) && it.units.length>1;
    var unitCtl = multi
      ? '<select class="st-unit" '+(disabled?'disabled':'')+' onchange="stPickUnit(\''+it.id+'\',this.value)">'+
        it.units.map(function(u){ return '<option value="'+stEsc(u.unit)+'"'+(stItemUnit(it)===u.unit?' selected':'')+'>'+stEsc(u.unit)+' · '+stMoney(u.price)+'</option>'; }).join('')+'</select>'
      : '<span class="st-muted">'+stEsc(it.unit||'')+' · '+stMoney(stItemPrice(it))+'</span>';
    html +=
      '<div class="st-row'+(disabled?' locked':'')+'" id="st-row-'+it.id+'">'+
        '<div class="st-main">'+
          '<div class="st-namecol">'+
            '<div class="st-name">'+stEsc(it.name)+(it.is_added?'<span class="st-tag">added</span>':'')+'</div>'+
            (flat?'<div class="st-muted" style="margin-top:1px">'+stEsc(cat)+'</div>':'')+
            '<div class="st-meta">'+unitCtl+'</div>'+
            '<div class="st-conv" id="st-conv-'+it.id+'">'+stEsc(stConvText(it))+'</div>'+
            stPrevText(it)+
            stOtherText(it)+
          '</div>'+
          '<div class="st-qtywrap">'+
            '<input class="st-qty" inputmode="decimal" placeholder="0" value="'+qv+'" '+(disabled?'disabled':'')+
              ' onfocus="stFocusRow(\''+it.id+'\',true)" onblur="stFocusRow(\''+it.id+'\',false)" onchange="stSetQty(\''+it.id+'\',this.value)">'+
            '<input class="st-add" id="st-add-'+it.id+'" inputmode="decimal" placeholder="+ add" '+(disabled?'disabled':'')+
              ' title="Add what you just found — it sums onto the count" onfocus="stFocusRow(\''+it.id+'\',true)" onblur="stFocusRow(\''+it.id+'\',false)" onchange="stAddQty(\''+it.id+'\',this.value)">'+
          '</div>'+
          '<span class="st-line" id="st-line-'+it.id+'">'+stMoney(stLineValue(it))+'</span>'+
        '</div>'+
      '</div>';
  });
  c.innerHTML = html;
}

// A remote item-add rebuilds rows. Defer the rebuild while a quantity field is
// focused, so we never clear a number someone is mid-typing.
var stRowsTimer = null;
function stSafeRenderRows(){
  var ae = document.activeElement;
  if(ae && ae.classList && (ae.classList.contains('st-qty') || ae.classList.contains('st-add'))){
    clearTimeout(stRowsTimer);
    stRowsTimer = setTimeout(function(){ if(stActive()) stSafeRenderRows(); }, 400);
    return;
  }
  stRenderRows();
}

function stUpdateRowUI(itemId){
  var it = stItems.find(function(x){ return x.id===itemId; });
  if(!it) return;
  var line = document.getElementById('st-line-'+itemId);
  if(line) line.textContent = stMoney(stLineValue(it));
  var conv = document.getElementById('st-conv-'+itemId);
  if(conv) conv.textContent = stConvText(it);
  var row = document.getElementById('st-row-'+itemId);
  if(row){ var inp = row.querySelector('.st-qty'); var c=stCounts[itemId];
    if(inp && document.activeElement!==inp){ inp.value = (c&&c.qty!=null)?c.qty:''; } }
}
function stRenderTotals(){
  var g=document.getElementById('st-grand'); if(g) g.textContent = stMoney(stGrandTotal());
  var n=document.getElementById('st-counted'); if(n) n.textContent = stCountedCount();
  var s=document.getElementById('st-catsub'); if(s) s.textContent = stMoney(stCategoryTotal());
  // the view line carries the "x of y counted" progress, so it has to refresh
  // on every saved count, not just on a re-render
  var l=document.getElementById('st-catlabel'); if(l) l.textContent = stViewLabelText();
  var b=document.getElementById('st-cat-btn'); if(b) b.textContent = stCatLabelText()+' ▾';
}

// ── toolbar handlers ──
var stSearchTimer=null;
function stOnSearch(v){ stSearch=v; clearTimeout(stSearchTimer); stSearchTimer=setTimeout(stRenderRows,120); }
// ── category filter: pick as many categories as you like (checkbox popup) ──
function stShowCatFilter(){
  var old=document.getElementById('st-catf-modal'); if(old) old.remove();
  var cats = stCats();
  var box=document.createElement('div');
  box.id='st-catf-modal';
  box.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:9999';
  var rows = cats.map(function(c){
    var checked = stCatFilters.indexOf(c)>-1 ? ' checked' : '';
    return '<label style="display:flex;align-items:center;gap:8px;padding:7px 4px;font-size:14px;color:#2a1a10">'+
      '<input type="checkbox" class="st-catf-box" value="'+stEsc(c)+'"'+checked+'> '+stEsc(c)+'</label>';
  }).join('');
  box.innerHTML='<div style="background:#fff;border-radius:12px;padding:18px;width:90%;max-width:340px;max-height:80vh;display:flex;flex-direction:column" onclick="event.stopPropagation()">'+
    '<div style="font-weight:700;color:#410207;margin-bottom:10px">Filter by category</div>'+
    '<div style="overflow-y:auto;flex:1;border-top:1px solid #eee2cf;border-bottom:1px solid #eee2cf">'+rows+'</div>'+
    '<div style="display:flex;gap:8px;justify-content:space-between;margin-top:12px">'+
      '<button class="st-btn" onclick="stCatFilterSetAll(this)">Clear (show all)</button>'+
      '<div style="display:flex;gap:8px">'+
        '<button class="st-btn" onclick="document.getElementById(\'st-catf-modal\').remove()">Cancel</button>'+
        '<button class="st-btn" onclick="stApplyCatFilter(this)">Apply</button>'+
      '</div>'+
    '</div></div>';
  box.addEventListener('click', function(){ box.remove(); });
  document.body.appendChild(box);
}
function stCatFilterSetAll(btn){
  var box = btn.closest('#st-catf-modal');
  box.querySelectorAll('.st-catf-box').forEach(function(cb){ cb.checked=false; });
}
function stApplyCatFilter(btn){
  var box = btn.closest('#st-catf-modal');
  var checked = Array.prototype.slice.call(box.querySelectorAll('.st-catf-box:checked')).map(function(cb){ return cb.value; });
  stCatFilters = checked;
  box.remove();
  stRenderRows(); stRenderTotals();
}
function stOnCountFilter(v){ stCountFilter=v; stRenderRows(); }
function stOnKind(v){ stKindFilter=v; stRender(); }
function stOnSort(v){ stSortBy=v; stRenderRows(); }
function stFocusRow(itemId, on){ var r=document.getElementById('st-row-'+itemId); if(r) r.classList.toggle('active', on); }
function stPickUnit(itemId, unit){ stUnitSel[itemId]=unit; stUpdateRowUI(itemId); stRenderTotals(); if(stCounts[itemId]&&stCounts[itemId].qty!=null) stSetQty(itemId, stCounts[itemId].qty); }

// switch list (beverage <-> tobacco); keeps the signed-in person
async function stSetDept(dept){
  if(dept===stDept || stLoading) return;
  stDept = dept; stSearch=''; stCatFilters=[]; stUnitSel={};
  await stOpen();
}

// ── lock / unlock a finalized month: once locked, nobody can enter, add-to,
// clear, add-missing-item, or re-upload over this dept+month. Email/Excel/Print
// still work so the cost controller can re-send the final numbers any time. ──
async function stLockMonth(){
  if(!stCanLock()){ toast('Only Aung\'s code (0000) can lock a month.', true); return; }
  if(!stSheet){ return; }
  if(!confirm('Lock '+stDeptLabel()+' — '+stPeriodLabel(stMonth)+'?\n\nNobody will be able to enter, add, or clear counts until an admin unlocks it again.')) return;
  var res=await sb.from('stock_take_sheets').update({ locked:true, locked_by:stUser.emp_id, locked_by_name:stUser.name, locked_at:new Date().toISOString() }).eq('id', stSheet.id);
  if(res.error){ toast('Could not lock: '+res.error.message, true); return; }
  stSheet.locked=true; stSheet.locked_by_name=stUser.name;
  stRender();
  toast('🔒 '+stDeptLabel()+' '+stPeriodLabel(stMonth)+' is now locked.');
}
async function stUnlockMonth(){
  if(!stCanLock()){ toast('Only Aung\'s code (0000) can unlock a month.', true); return; }
  if(!stSheet){ return; }
  if(!confirm('Unlock '+stDeptLabel()+' — '+stPeriodLabel(stMonth)+'?\n\nCounts can be entered, added to, or cleared again until it is re-locked.')) return;
  var res=await sb.from('stock_take_sheets').update({ locked:false }).eq('id', stSheet.id);
  if(res.error){ toast('Could not unlock: '+res.error.message, true); return; }
  stSheet.locked=false;
  stRender();
  toast('🔓 '+stDeptLabel()+' '+stPeriodLabel(stMonth)+' unlocked.');
}

// wipe EVERY quantity entered for this dept+month (all counters) — confirmed first
async function stClearAllCounts(){
  if(!stUser){ toast('Enter your employee ID first.', true); return; }
  if(!stIsSuper()){ toast('Only an admin code (1212 / 0000 / 2468) can clear all counts.', true); return; }
  if(stIsLocked()){ toast('This month is locked — unlock it first to clear counts.', true); return; }
  if(!stCountedCount()){ toast('Nothing counted yet.'); return; }
  if(!confirm('Clear ALL counts for '+stDeptLabel()+' — '+stPeriodLabel(stMonth)+'?\n\nThis erases every quantity entered in this count — by everyone — and cannot be undone. The item list stays.')) return;
  var res=await sb.from('stock_take_counts').delete().eq('venue_id',STOCK_VENUE).eq('dept',stDept).eq('month',stMonth);
  if(res && res.error){ toast('Could not clear counts: '+res.error.message, true); return; }
  stCounts={};
  stRender();
  toast('✓ All counts cleared for '+stDeptLabel()+' '+stPeriodLabel(stMonth)+'.');
}

// ── add a missing item (anyone signed in) ──
function stShowAdd(){
  if(!stUser){ toast('Enter your employee ID first.', true); return; }
  if(stIsLocked()){ toast('This month is locked — no items can be added.', true); return; }
  var old=document.getElementById('st-add-modal'); if(old) old.remove();
  var box=document.createElement('div');
  box.id='st-add-modal'; box.className='st-modal';
  box.innerHTML='<div class="st-modal-box" onclick="event.stopPropagation()">'+
    '<div style="font-weight:700;color:#410207;margin-bottom:10px">Add missing item — '+stEsc(stDeptLabel())+'</div>'+
    '<input id="st-add-name" placeholder="Item name" style="margin-bottom:8px">'+
    '<div style="display:flex;gap:8px;margin-bottom:8px"><input id="st-add-unit" placeholder="Unit (e.g. Each)" style="flex:1">'+
    '<input id="st-add-price" inputmode="decimal" placeholder="Price" style="width:90px"></div>'+
    '<div style="display:flex;gap:8px;justify-content:flex-end"><button class="st-btn" style="flex:none" onclick="document.getElementById(\'st-add-modal\').remove()">Cancel</button>'+
    '<button class="st-btn" style="flex:none" onclick="stAddItem()">Add</button></div></div>';
  box.addEventListener('click', function(){ box.remove(); });
  document.body.appendChild(box);
  setTimeout(function(){ var f=document.getElementById('st-add-name'); if(f) f.focus(); }, 50);
}
async function stAddItem(){
  var name=(document.getElementById('st-add-name').value||'').trim();
  if(!name){ document.getElementById('st-add-name').focus(); return; }
  var unit=(document.getElementById('st-add-unit').value||'').trim();
  var price=Number(document.getElementById('st-add-price').value)||0;
  var cat = stCatFilters.length===1 ? stCatFilters[0] : 'Added items';
  var maxSort = stItems.length ? Math.max.apply(null, stItems.map(function(i){ return i.sort_order||0; })) : 0;
  var res = await sb.from('stock_take_items').insert({
    venue_id:STOCK_VENUE, dept:stDept, month:stMonth, item_group:cat, code:'',
    name:name, unit:unit, price:price, units:[{unit:unit,price:price}],
    sort_order:maxSort+1, is_added:true, added_by:stUser.emp_id, active:true
  }).select().single();
  if(res.error){ toast('Could not add item: '+res.error.message, true); return; }
  stItems.push(res.data);
  stItems.sort(function(a,b){ return (a.sort_order||0)-(b.sort_order||0); });
  var m=document.getElementById('st-add-modal'); if(m) m.remove();
  stRenderRows();
}

// ── build printable / emailable HTML ──
function stReportHtml(){
  var monLabel = stPeriodLabel(stMonth);
  var byCat = {};
  stItems.forEach(function(it){ var c=stCounts[it.id]; if(!c||c.qty==null) return;
    (byCat[it.item_group||'Other']=byCat[it.item_group||'Other']||[]).push(it); });
  var cats = Object.keys(byCat);
  var grand = stGrandTotal();
  var body = cats.length ? cats.map(function(cat){
    var rows = byCat[cat].map(function(it){
      var c=stCounts[it.id];
      return '<tr><td style="padding:5px 8px;border-bottom:1px solid #ddd">'+stEsc(it.name)+'</td>'+
        '<td style="padding:5px 8px;border-bottom:1px solid #ddd;text-align:right">'+c.qty+' '+stEsc(stItemUnit(it))+'</td>'+
        '<td style="padding:5px 8px;border-bottom:1px solid #ddd;text-align:right">'+stMoney(stItemPrice(it))+'</td>'+
        '<td style="padding:5px 8px;border-bottom:1px solid #ddd;text-align:right;font-weight:bold">'+stMoney(stLineValue(it))+'</td></tr>';
    }).join('');
    var catTotal = byCat[cat].reduce(function(t,it){ return t+stLineValue(it); },0);
    return '<tr><td colspan="4" style="background:#410207;color:#f5ede0;font-size:11px;letter-spacing:1.2px;padding:6px 8px;text-transform:uppercase">'+stEsc(cat)+' — '+stMoney(catTotal)+'</td></tr>'+rows;
  }).join('') : '<tr><td colspan="4" style="padding:20px;text-align:center">Nothing counted yet.</td></tr>';
  return {
    countedLines: stCountedCount(),
    html: '<div style="font-family:Arial,Helvetica,sans-serif;color:#2a1a10;max-width:680px">'+
      '<h1 style="font-family:Georgia,serif;color:#410207;margin:0 0 2px">Roberto\'s — '+stEsc(stSheetName())+'</h1>'+
      '<div style="font-size:13px;color:#7a1218;margin-bottom:6px">'+stEsc(monLabel)+' · '+stCountedCount()+' of '+stItems.length+' items counted</div>'+
      '<div style="font-size:16px;color:#410207;font-weight:bold;margin-bottom:12px">'+(stIsBreak()?'Total breakage value: ':'Total stock value: ')+stMoney(grand)+'</div>'+
      '<table style="border-collapse:collapse;width:100%;font-size:13px"><thead><tr>'+
        '<th style="text-align:left;padding:5px 8px;border-bottom:2px solid #410207">Item</th>'+
        '<th style="text-align:right;padding:5px 8px;border-bottom:2px solid #410207">'+(stIsBreak()?'Broken':'Counted')+'</th>'+
        '<th style="text-align:right;padding:5px 8px;border-bottom:2px solid #410207">Price</th>'+
        '<th style="text-align:right;padding:5px 8px;border-bottom:2px solid #410207">Value</th></tr></thead>'+
        '<tbody>'+body+'</tbody></table>'+
      '<div style="font-size:11px;color:#4F4535;margin-top:14px">Sent from Roberto\'s FOH App · '+(stIsBreak()?'Breakage':'Stock Take')+'</div></div>'
  };
}

// ── Excel export (matches the cost controller's layout so it drops back in) ──
function stExcelAoa(){
  var monLabel = stPeriodLabel(stMonth);
  var aoa = [["ROBERTO'S DIFC"], [(stIsBreak()?'Breakage List — ':'Stock Take List - '+stDeptLabel()+' — ')+monLabel], [],
    ['Item Group','Article','Article Name','Unit','Ave.Price','Qty','Total Value']];
  var grand = 0;
  stItems.forEach(function(it){
    var c = stCounts[it.id];
    var qty = (c && c.qty!=null) ? Number(c.qty) : '';
    var price = stItemPrice(it);
    var val = qty==='' ? 0 : Math.round(qty*price*100)/100;
    grand += val;
    aoa.push([it.item_group||'', it.code||'', it.name, stItemUnit(it), price, qty, val]);
  });
  aoa.push([]);
  aoa.push(['','','','','','TOTAL', Math.round(grand*100)/100]);
  return aoa;
}
// Resolves to the finished file's bytes -- one builder for the download and
// the email, so the attachment can never look different from the download.
async function stExcelBook(){
  await stLoadExcelJS();
  var wb = new ExcelJS.Workbook(); wb.creator = "Roberto's DIFC";
  stXlSheet(wb, stDeptLabel(), stExcelAoa(), [22,12,42,18,10,8,12]);
  return wb.xlsx.writeBuffer();
}
function stExcelName(){ return "Roberto's "+stSheetName()+" "+stMonth+".xlsx"; }
async function stExportExcel(){
  try{
    stXlSave(await stExcelBook(), stExcelName());
  }catch(e){ toast('Could not build Excel: '+e.message, true); }
}

// ── print ──
function stPrint(){
  var out = stReportHtml();
  var w = window.open('','_blank');
  if(!w){ alert('Pop-up blocked — allow pop-ups to print.'); return; }
  w.document.write('<html><head><title>Roberto\'s '+stEsc(stSheetName())+'</title></head><body style="margin:28px">'+out.html+'</body></html>');
  w.document.close(); w.focus(); setTimeout(function(){ w.print(); }, 250);
}

// ── review & send: choose Excel attachment OR the in-app digital layout ──
function stReviewSend(){
  if(!stCountedCount()){ alert('Nothing counted yet — enter some quantities first.'); return; }
  var old=document.getElementById('st-send-modal'); if(old) old.remove();
  var box=document.createElement('div');
  box.id='st-send-modal'; box.className='st-modal';
  box.innerHTML='<div class="st-modal-box" onclick="event.stopPropagation()">'+
    '<div style="font-weight:700;color:#410207;margin-bottom:4px">Send '+stEsc(stIsBreak()?'breakage':stDeptLabel()+' stock take')+' to Aung</div>'+
    '<div style="font-size:12px;color:#4F4535;margin-bottom:14px">cc '+stEsc(STOCK_EMAIL_CC.join(', '))+'. Choose a format:</div>'+
    '<button class="st-btn" style="width:100%;margin-bottom:10px;text-align:left;height:auto;padding:10px 12px" onclick="stSendEmail(\'excel\')"><b>Excel file</b><br><span style="font-size:11px;color:#4F4535">attached spreadsheet — for Aung\'s system</span></button>'+
    '<button class="st-btn" style="width:100%;margin-bottom:14px;text-align:left;height:auto;padding:10px 12px" onclick="stSendEmail(\'digital\')"><b>Digital format</b><br><span style="font-size:11px;color:#4F4535">the in-app layout, inside the email</span></button>'+
    '<div id="st-send-status" style="font-size:12px;min-height:16px;color:#7a1218;margin-bottom:8px"></div>'+
    '<div style="display:flex;justify-content:flex-end"><button class="st-btn" style="flex:none" onclick="document.getElementById(\'st-send-modal\').remove()">Cancel</button></div></div>';
  box.addEventListener('click', function(){ box.remove(); });
  document.body.appendChild(box);
}
async function stSendEmail(mode){
  var statusEl=document.getElementById('st-send-status');
  var monLabel = stPeriodLabel(stMonth);
  var body={ to:STOCK_EMAIL_TO, cc:STOCK_EMAIL_CC, subject:stSheetName()+' — '+monLabel };
  try{
    if(statusEl){ statusEl.style.color='#8a7a55'; statusEl.textContent='Sending…'; }
    if(mode==='excel'){
      body.html='<p style="font-family:Arial,Helvetica,sans-serif;color:#2a1a10">Please find attached the '+stEsc(stSheetName())+' for '+monLabel+'.<br>'+(stIsBreak()?'Total breakage value':'Total stock value')+': <b>'+stMoney(stGrandTotal())+'</b> · '+stCountedCount()+' of '+stItems.length+' items counted.</p>';
      body.attachments=[{ filename:stExcelName(), content:stXlBase64(await stExcelBook()) }];
    } else {
      body.html=stReportHtml().html;
    }
    var r=await fetch(SUPABASE_URL+'/functions/v1/send-stock-take', { method:'POST', headers:{'Content-Type':'application/json','Authorization':'Bearer '+SUPABASE_KEY}, body:JSON.stringify(body) });
    var d=await r.json().catch(function(){return{};});
    if(r.ok && Array.isArray(d.failed) && d.failed.length){ if(statusEl){ statusEl.style.color='#7a1218'; statusEl.textContent='Sent, but not to: '+d.failed.map(function(f){ return (f&&f.to)||f; }).join(', '); } }
    else if(r.ok){ var m=document.getElementById('st-send-modal'); if(m) m.remove(); toast('✓ Sent to Aung ('+(mode==='excel'?'Excel':'digital')+').'); }
    else if(statusEl){ statusEl.style.color='#7a1218'; statusEl.textContent='Send failed: '+(d.error||r.status); }
  }catch(e){ if(statusEl){ statusEl.style.color='#7a1218'; statusEl.textContent='Send failed: '+e.message; } }
}

// ══════════════════════════════════════════════════════════════════════════
// COMPARE WITH LAST MONTH — cost controller only (code 0000).
//
// WHAT IT IS: last month's CLOSING count vs this month's CLOSING count, per
// item, ranked by the size of the money difference. It answers "what moved a
// lot, and what looks wrong?" so Aung can challenge a number BEFORE he keys the
// month into his system.
//
// WHAT IT IS NOT: usage, consumption, wastage or loss. This app holds counts
// only — no purchases and no sales — so a difference here is a MOVEMENT, not a
// variance. The panel says so in words, on screen and in the Excel, because a
// "shortage" read off a movement is exactly the kind of number that gets
// repeated in a meeting as fact.
//
// ALWAYS ONE SECTION AT A TIME: everything here reads the current stDept, so
// Wine is compared against Wine's own last month. Switching section re-runs
// stOpen(), which reloads the previous month for that section.
//
// Items are matched across months by article code (falling back to name), the
// same stable key the per-item reference line uses — so a monthly re-upload
// with new row ids still lines up. Three cases get called out by name rather
// than buried as a big minus:
//   · not counted  — on this month's list, counted last month, still blank now
//   · not on list  — counted last month, missing from this month's upload
//   · new          — counted this month with no last-month count to compare to
// ══════════════════════════════════════════════════════════════════════════

var stCmpMinAed = 500;        // money materiality: ignore movements smaller than this
var stCmpOnlyFlagged = true;  // show just the ones over the threshold

// per-item current + previous for the CURRENT section, unioned across both months
function stCompareRows(){
  var cur = {};
  stItems.forEach(function(it){
    var k = stRefKey(it);
    var e = cur[k];
    if(!e) e = cur[k] = { name:it.name||'', group:it.item_group||'Other', unit:stItemUnit(it), qty:0, val:0, counted:false };
    var c = stCounts[it.id];
    if(c && c.qty!=null){ e.qty += Number(c.qty)||0; e.val += stLineValue(it); e.counted = true; }
  });
  var keys = {};
  Object.keys(cur).forEach(function(k){ keys[k]=1; });
  Object.keys(stPrevRef).forEach(function(k){ keys[k]=1; });
  var rows = Object.keys(keys).map(function(k){
    var c = cur[k], p = stPrevRef[k];
    var prevVal = p ? p.value : 0;
    var curVal  = c ? c.val : 0;
    var d = Math.round((curVal - prevVal)*100)/100;
    var status = '';
    if(!c)                        status = 'notlist';   // counted last month, not in this month's upload
    else if(p && !c.counted)      status = 'notcount';  // on the list, counted last month, blank now
    else if(!p && c.counted)      status = 'new';       // nothing to compare against
    return {
      key:k,
      name: (c && c.name) || (p && p.name) || k,
      group:(c && c.group)|| (p && p.group)|| 'Other',
      unit: (c && c.unit) || (p && p.unit) || '',
      prevQty: p ? p.qty : null,  prevVal: prevVal,
      curQty:  (c && c.counted) ? c.qty : null,  curVal: curVal,
      dVal: d,
      dPct: prevVal>0 ? (d/prevVal)*100 : null,
      status: status
    };
  });
  rows.sort(function(a,b){ return Math.abs(b.dVal)-Math.abs(a.dVal); });
  return rows;
}
// '' = not worth Aung's time · 'watch' = over the threshold · 'big' = 3× over it.
// A missing count is judged on what the item was WORTH last month, not on the
// swing, so a forgotten AED 4,000 line can't hide behind a small percentage.
function stCmpLevel(r){
  var m = Number(stCmpMinAed)||0;
  if(r.status==='notcount' || r.status==='notlist') return r.prevVal>=m ? 'big' : (r.prevVal>0?'watch':'');
  var a = Math.abs(r.dVal);
  if(a >= m*3) return 'big';
  if(a >= m)   return 'watch';
  return '';
}
function stCmpNote(r){
  if(r.status==='notlist')  return 'not on this count\'s list';
  if(r.status==='notcount') return 'not counted this time';
  if(r.status==='new')      return 'no earlier count';
  return '';
}
function stCmpPct(r){
  if(r.dPct==null) return '—';
  var v = Math.round(r.dPct);
  return (v>0?'+':'')+v+'%';
}
// Say the real gap in words. With the bar counting twice a month and the kitchen
// once, "last month" would be wrong half the time — and a 15-day movement read as
// a monthly one is a doubled number.
function stCmpGapText(){
  var d = stKeyGapDays(stPrevMonth, stMonth);
  if(d==null) return '';
  if(d===0)  return 'Same day.';
  if(d===1)  return '1 day apart.';
  if(d<28)   return d+' days apart.';
  if(d<32)   return 'About a month apart ('+d+' days).';
  return d+' days apart ('+(Math.round(d/30.4*10)/10)+' months).';
}
function stCmpMoneySigned(n){
  var s = (n>0?'+':(n<0?'−':''));
  return s+'AED '+Math.abs(Number(n)||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
}

function stShowCompare(){
  if(!stCanCompare()){ toast('The month comparison is for the cost controller\'s code (0000).', true); return; }
  var old=document.getElementById('st-cmp-modal'); if(old) old.remove();
  var box=document.createElement('div');
  box.id='st-cmp-modal';
  box.className='st-cmp-wrap';
  if(!stPrevMonth){
    box.innerHTML='<div class="st-cmp-box" onclick="event.stopPropagation()">'+
      '<div class="st-cmp-head"><div><div class="st-cmp-title">'+stEsc(stDeptLabel())+' — compare with previous count</div></div>'+
      '<button class="st-btn" style="flex:none" onclick="document.getElementById(\'st-cmp-modal\').remove()">Close</button></div>'+
      '<div class="st-nodata">There is no earlier '+stEsc(stDeptLabel())+' stock take in the system yet, so there is nothing to compare '+stEsc(stPeriodLabel(stMonth))+' against. The comparison will work from the next count onwards.</div></div>';
  } else {
    box.innerHTML='<div class="st-cmp-box" onclick="event.stopPropagation()">'+
      '<div class="st-cmp-head">'+
        '<div><div class="st-cmp-title">'+stEsc(stDeptLabel())+' · '+stEsc(stPrevLabel)+' → '+stEsc(stPeriodLabel(stMonth))+'</div>'+
        '<div class="st-cmp-sub">'+stEsc(stCmpGapText())+' Count vs count, for <b>'+stEsc(stDeptLabel())+'</b> only. This is <b>movement</b>, not usage or loss — this app holds counts only, not purchases or sales.'+
          (stPrevFallback ? '<br><b>'+stEsc(stPrevSourceNote())+'</b>' : '')+'</div></div>'+
        '<button class="st-btn" style="flex:none" onclick="document.getElementById(\'st-cmp-modal\').remove()">Close</button>'+
      '</div>'+
      '<div id="st-cmp-body"></div>'+
    '</div>';
  }
  box.addEventListener('click', function(){ box.remove(); });
  document.body.appendChild(box);
  if(stPrevMonth) stRenderCompare();
}

function stRenderCompare(){
  var el = document.getElementById('st-cmp-body'); if(!el) return;
  var rows = stCompareRows();
  var curTotal = stGrandTotal();
  var dTotal = Math.round((curTotal - stPrevTotal)*100)/100;
  var dPct = stPrevTotal>0 ? Math.round((dTotal/stPrevTotal)*100) : null;
  var flagged = rows.filter(function(r){ return stCmpLevel(r)!==''; });
  var shown = stCmpOnlyFlagged ? flagged : rows;
  var uncounted = stItems.length - stCountedCount();

  var head =
    '<div class="st-cmp-cards">'+
      '<div class="st-cmp-card"><div class="st-cmp-num">'+stMoney(stPrevTotal)+'</div>'+
        '<div class="st-cmp-lbl">'+stEsc(stPrevLabel)+' closing'+(stPrevFallback?' · matched items only':'')+'</div></div>'+
      '<div class="st-cmp-card"><div class="st-cmp-num">'+stMoney(curTotal)+'</div><div class="st-cmp-lbl">This count so far</div></div>'+
      '<div class="st-cmp-card '+(dTotal<0?'down':'up')+'"><div class="st-cmp-num">'+stCmpMoneySigned(dTotal)+'</div>'+
        '<div class="st-cmp-lbl">Difference'+(dPct==null?'':' · '+(dPct>0?'+':'')+dPct+'%')+'</div></div>'+
    '</div>'+
    (uncounted>0 ? '<div class="st-cmp-warn">⚠ '+uncounted+' of '+stItems.length+' '+stEsc(stDeptLabel())+' items are still not counted, so the difference above will keep moving. Read the list below as work-in-progress until the count is finished.</div>' : '')+
    '<div class="st-cmp-ctrl">'+
      (stPrevOptions.length>1 ? '<label>Compare against '+
        '<select class="st-select" style="height:32px" onchange="stCmpSetPrev(this.value)">'+
          stPrevOptions.map(function(o,i){
            var sel = (o.key===stPrevMonth && o.dept===stPrevSrcDept) ? ' selected' : '';
            return '<option value="'+i+'"'+sel+'>'+stEsc(stPeriodShort(o.key))+(o.fallback?' (combined bar list)':'')+(i===0?' — previous count':'')+'</option>';
          }).join('')+
        '</select></label>' : '')+
      '<label>Flag movements of at least <input class="st-input" id="st-cmp-min" inputmode="decimal" value="'+stEsc(String(stCmpMinAed))+'" onchange="stCmpSetMin(this.value)"> AED</label>'+
      '<label><input type="checkbox" id="st-cmp-only"'+(stCmpOnlyFlagged?' checked':'')+' onchange="stCmpSetOnly(this.checked)"> Show flagged only</label>'+
      '<button class="st-btn" onclick="stCompareExcel()">Download comparison (Excel)</button>'+
    '</div>'+
    '<div class="st-cmp-count">'+flagged.length+' item'+(flagged.length===1?'':'s')+' over AED '+(Number(stCmpMinAed)||0).toLocaleString('en-US')+' · showing '+shown.length+' of '+rows.length+'</div>';

  var body = shown.length
    ? '<div class="st-cmp-scroll"><table class="st-cmp-tbl"><thead><tr>'+
        '<th>Item</th><th class="r">'+stEsc(stPeriodShort(stPrevMonth))+'</th><th class="r">'+stEsc(stPeriodShort(stMonth))+'</th><th class="r">Difference</th><th class="r">%</th></tr></thead><tbody>'+
      shown.map(function(r){
        var lvl = stCmpLevel(r), note = stCmpNote(r);
        return '<tr class="lvl-'+(lvl||'none')+'">'+
          '<td><div class="st-cmp-name">'+stEsc(r.name)+'</div>'+
            '<div class="st-cmp-grp">'+stEsc(r.group)+(note?' · <b class="st-cmp-note">'+stEsc(note)+'</b>':'')+'</div></td>'+
          '<td class="r">'+(r.prevQty==null?'—':stEsc(String(r.prevQty))+' '+stEsc(r.unit)+'<div class="st-cmp-sm">'+stMoney(r.prevVal)+'</div>')+'</td>'+
          '<td class="r">'+(r.curQty==null?'—':stEsc(String(r.curQty))+' '+stEsc(r.unit)+'<div class="st-cmp-sm">'+stMoney(r.curVal)+'</div>')+'</td>'+
          '<td class="r '+(r.dVal<0?'neg':'pos')+'"><b>'+stCmpMoneySigned(r.dVal)+'</b></td>'+
          '<td class="r">'+stCmpPct(r)+'</td>'+
        '</tr>';
      }).join('')+'</tbody></table></div>'
    : '<div class="st-nodata">Nothing moved by AED '+(Number(stCmpMinAed)||0).toLocaleString('en-US')+' or more in '+stEsc(stDeptLabel())+'. Lower the threshold, or untick "flagged only" to see every item.</div>';

  el.innerHTML = head + body;
}
function stCmpSetMin(v){
  var n = Number(String(v||'').replace(',','.'));
  if(isNaN(n) || n<0) toast('"'+v+'" is not a number — threshold left at AED '+stCmpMinAed+'.', true);
  else stCmpMinAed = n;
  stRenderCompare();
}
function stCmpSetOnly(on){ stCmpOnlyFlagged = !!on; stRenderCompare(); }
// Pick a different earlier count to compare against — re-reads that count's
// numbers, so the panel briefly says so rather than showing the old ones.
async function stCmpSetPrev(idx){
  var o = stPrevOptions[parseInt(idx,10)]; if(!o) return;
  stPrevChoice = { key:o.key, dept:o.dept };
  var el = document.getElementById('st-cmp-body');
  if(el) el.innerHTML = '<div class="st-nodata">Loading '+stEsc(stPeriodLabel(o.key))+'…</div>';
  await stLoadPrevMonth();
  var head = document.querySelector('#st-cmp-modal .st-cmp-title');
  if(head) head.textContent = stDeptLabel()+' · '+stPeriodLabel(stPrevMonth)+' → '+stPeriodLabel(stMonth);
  stRenderCompare();
}

// Excel of the comparison — every item in this section, flagged ones first,
// with the movement caveat written into the sheet so it can't travel without it.
function stCompareAoa(){
  var monLabel = stPeriodLabel(stMonth);
  var rows = stCompareRows();
  var curTotal = stGrandTotal();
  var aoa = [["ROBERTO'S DIFC"], [stDeptLabel()+' Stock Take — '+stPrevLabel+' vs '+monLabel],
    ['Closing count vs closing count. This is movement between two counts — NOT usage, wastage or loss.'],
    [stPrevFallback ? stPrevSourceNote() : ''], [],
    [stPrevLabel+' closing value'+(stPrevFallback?' (matched items only)':''), Math.round(stPrevTotal*100)/100],
    [monLabel+' counted value', Math.round(curTotal*100)/100],
    ['Difference', Math.round((curTotal-stPrevTotal)*100)/100],
    ['Flag threshold (AED)', Number(stCmpMinAed)||0],
    ['Items not yet counted', stItems.length-stCountedCount()], [],
    ['Flag','Item Group','Article Name','Unit',stPrevLabel+' Qty',stPrevLabel+' Value',monLabel+' Qty',monLabel+' Value','Difference','% Change','Note']];
  rows.forEach(function(r){
    var lvl = stCmpLevel(r);
    aoa.push([ lvl==='big'?'REVIEW':(lvl==='watch'?'watch':''), r.group, r.name, r.unit,
      r.prevQty==null?'':r.prevQty, Math.round(r.prevVal*100)/100,
      r.curQty==null?'':r.curQty,  Math.round(r.curVal*100)/100,
      r.dVal, r.dPct==null?'':Math.round(r.dPct), stCmpNote(r) ]);
  });
  return aoa;
}
async function stCompareExcel(){
  try{
    await stLoadExcelJS();
    var wb = new ExcelJS.Workbook(); wb.creator = "Roberto's DIFC";
    stXlSheet(wb, 'Comparison', stCompareAoa(), [8,20,42,16,12,14,12,14,14,10,26]);
    stXlSave(await wb.xlsx.writeBuffer(), "Roberto's "+stDeptLabel()+" Stock Take comparison "+stPrevMonth+" vs "+stMonth+".xlsx");
  }catch(e){ toast('Could not build the comparison Excel: '+e.message, true); }
}

// ── employee-ID gate / signed-in chip ──
function stGateHtml(){
  return stUser
    ? '<div class="st-who"><span><span style="color:#1B6F44">●</span> Counting as <b>'+stEsc(stUser.name)+'</b> · #'+stEsc(stUser.emp_id)+'</span>'+
      '<button class="st-btn" style="flex:none" onclick="stSignOut()">Switch</button></div>'
    : '<div class="st-gate"><div><b>Enter your employee ID to count</b></div>'+
      '<div style="display:flex;gap:8px;margin-top:8px"><input class="st-input" id="st-empid" inputmode="numeric" placeholder="e.g. 1042" style="flex:1;min-width:0" onkeydown="if(event.key===\'Enter\')stSignIn()">'+
      '<button class="st-btn" style="flex:none" onclick="stSignIn()">Start</button></div></div>';
}

// ══ Excel upload — anyone with a valid employee ID loads the new month's list ══
// ── Branded Excel ──
// ExcelJS, not SheetJS: SheetJS's free build cannot style a cell, so every stock
// take left the app as plain black-on-white. The cells stay EXACTLY where they
// were -- the cost controller keys this file into his system, and the upload
// below finds the header by its text -- only the look changes. Same palette as
// the roster export, so every file from the apps looks like one company's.
var ST_XL = { VINO:'6B1F2A', SABBIA:'F5F0E8', GOLD:'C9A84C', LIGHT:'FBF8F3', LINE:'E6DED2', MUTED:'8B7355', INK:'2C1810' };
function stLoadExcelJS(){
  if(window.ExcelJS) return Promise.resolve();
  var url='https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
  if(typeof lazyLoad==='function') return lazyLoad(url);
  return new Promise(function(res,rej){ var s=document.createElement('script'); s.src=url; s.onload=res; s.onerror=rej; document.body.appendChild(s); });
}
// One sheet from the same array the old file was made of. Row 1 is the title,
// row 2 the subtitle, the first row as wide as the table is the header; a short
// row between them is a caveat or a summary line; everything after is the table.
function stXlSheet(wb, name, aoa, widths){
  var C = ST_XL, n = widths.length;
  var hi = -1;
  for(var r=0; r<aoa.length; r++){ if((aoa[r]||[]).length >= n){ hi = r; break; } }
  var ws = wb.addWorksheet(String(name).replace(/[\\\/?*\[\]:]/g,' ').slice(0,31), {
    views: hi > -1 ? [{ state:'frozen', ySplit:hi+1 }] : [],
    pageSetup: { orientation:'landscape', fitToPage:true, fitToWidth:1, fitToHeight:0 }
  });
  ws.columns = widths.map(function(w){ return { width:w }; });
  var head = hi > -1 ? aoa[hi].map(function(h){ return String(h); }) : [];
  var fmt = head.map(function(h){
    if(/% change/i.test(h)) return '0"%"';
    if(/price|value|difference/i.test(h)) return '#,##0.00';
    return null;
  });
  var hair = { style:'thin', color:{argb:'FF'+C.LINE} };
  var band = 0;
  aoa.forEach(function(vals, i){
    vals = vals || [];
    var row = ws.getRow(i+1);
    vals.forEach(function(v, j){ if(v !== '' && v != null) row.getCell(j+1).value = v; });
    if(i === 0){
      ws.mergeCells(1, 1, 1, n); row.height = 32;
      row.getCell(1).style = { font:{name:'Calibri', size:16, bold:true, color:{argb:'FF'+C.SABBIA}},
        fill:{type:'pattern', pattern:'solid', fgColor:{argb:'FF'+C.VINO}}, alignment:{horizontal:'center', vertical:'middle'} };
    } else if(i === 1){
      ws.mergeCells(2, 1, 2, n); row.height = 20;
      row.getCell(1).style = { font:{name:'Calibri', size:11, bold:true, color:{argb:'FF'+C.VINO}},
        fill:{type:'pattern', pattern:'solid', fgColor:{argb:'FF'+C.SABBIA}}, alignment:{horizontal:'center', vertical:'middle'} };
    } else if(hi > -1 && i < hi){
      if(vals.length === 1){
        ws.mergeCells(i+1, 1, i+1, n);
        row.getCell(1).style = { font:{name:'Calibri', size:10, italic:true, color:{argb:'FF'+C.MUTED}}, alignment:{horizontal:'center', wrapText:true} };
      } else if(vals.length){
        row.getCell(1).font = { name:'Calibri', size:10.5, bold:true, color:{argb:'FF'+C.VINO} };
        // the label sits in the narrow first column -- widen it to fit rather than move it
        ws.getColumn(1).width = Math.max(ws.getColumn(1).width || 8, Math.min(34, String(vals[0]).length + 2));
        var v = row.getCell(2);
        v.font = { name:'Calibri', size:10.5, color:{argb:'FF'+C.INK} };
        if(typeof vals[1] === 'number' && /value|difference/i.test(vals[0])) v.numFmt = '#,##0.00';
      }
    } else if(i === hi){
      row.height = 30;
      for(var c=1; c<=n; c++){
        row.getCell(c).style = { font:{name:'Calibri', size:10, bold:true, color:{argb:'FFFFFFFF'}},
          fill:{type:'pattern', pattern:'solid', fgColor:{argb:'FF'+C.VINO}},
          alignment:{horizontal:'center', vertical:'middle', wrapText:true},
          border:{ top:{style:'thin', color:{argb:'FF'+C.GOLD}}, bottom:{style:'thin', color:{argb:'FF'+C.GOLD}} } };
      }
    } else if(vals.length){
      var total = vals.indexOf('TOTAL') > -1;
      band++;
      for(var k=1; k<=n; k++){
        var cell = row.getCell(k);
        cell.font = { name:'Calibri', size:10.5, bold:total, color:{argb:'FF'+(total ? C.VINO : C.INK)} };
        if(total) cell.fill = {type:'pattern', pattern:'solid', fgColor:{argb:'FF'+C.SABBIA}};
        else if(band % 2 === 0) cell.fill = {type:'pattern', pattern:'solid', fgColor:{argb:'FF'+C.LIGHT}};
        cell.border = total ? { top:{style:'thin', color:{argb:'FF'+C.VINO}} } : { bottom:hair };
        cell.alignment = { vertical:'top', wrapText: typeof cell.value === 'string' };
        if(fmt[k-1] && typeof cell.value === 'number') cell.numFmt = fmt[k-1];
      }
      if(vals[0] === 'REVIEW') row.getCell(1).font = { name:'Calibri', size:10.5, bold:true, color:{argb:'FFB3261E'} };
      else if(vals[0] === 'watch') row.getCell(1).font = { name:'Calibri', size:10.5, bold:true, color:{argb:'FF9A6A00'} };
    }
  });
  return ws;
}
function stXlSave(buf, name){
  var blob = new Blob([buf], { type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click();
  setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}
// Resend wants the attachment as base64. Chunked, because one apply() over a
// whole workbook overruns the argument limit on a long stock list.
function stXlBase64(buf){
  var b = new Uint8Array(buf), out = '';
  for(var i=0; i<b.length; i+=0x8000) out += String.fromCharCode.apply(null, b.subarray(i, i+0x8000));
  return btoa(out);
}
function stLoadXLSX(){
  if(window.XLSX) return Promise.resolve();
  var url='https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
  if(typeof lazyLoad==='function') return lazyLoad(url);
  return new Promise(function(res,rej){ var s=document.createElement('script'); s.src=url; s.onload=res; s.onerror=rej; document.body.appendChild(s); });
}
function stToday(){ var d=new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
// Guess the COUNT DATE from the dd.mm.yyyy the cost controller puts in the first
// rows (e.g. "as of 15.07.2026") — that date IS the count, so a mid-month sheet
// lands on its own day instead of colliding with the month-end one.
function stGuessDate(rows){
  for(var r=0;r<Math.min(6,rows.length);r++){
    var line=(rows[r]||[]).join(' ');
    var m=line.match(/(\d{2})[.\/](\d{2})[.\/](\d{4})/);
    if(m) return m[3]+'-'+m[2]+'-'+m[1];
  }
  return stToday();
}
function stShowUpload(){
  if(!stUser){ toast('Enter your employee ID first.', true); return; }
  if(!stCanUpload()){ toast('Only an admin code (1212 / 0000 / 2468) can upload/replace the month\'s list.', true); return; }
  var old=document.getElementById('st-up-modal'); if(old) old.remove();
  var box=document.createElement('div');
  box.id='st-up-modal'; box.className='st-modal';
  box.innerHTML='<div class="st-modal-box" onclick="event.stopPropagation()">'+
    '<div style="font-weight:700;color:#410207;margin-bottom:6px">Upload '+stEsc(stIsBreak()?'breakage':stDeptLabel()+' stock take')+'</div>'+
    (stIsBreak()
      ? '<div style="font-size:12px;color:#4F4535;margin-bottom:10px">Pick the month\'s breakage file (.xls or .xlsx). It needs a header row with the item name and the quantity broken; price or value, code, unit and reason are read if they are there. Each row comes in as one line, with its quantity.</div>'
      : '<div style="font-size:12px;color:#4F4535;margin-bottom:10px">Pick the Excel file the cost controller sent (.xls or .xlsx). It becomes the '+stEsc(stDeptLabel())+' count for the date below.</div>')+
    '<input type="file" id="st-up-file" accept=".xls,.xlsx" style="margin-bottom:10px" onchange="stUploadPreview()">'+
    '<label style="font-size:12px;color:#4F4535">'+(stIsBreak()?'Breakage up to (date)':'Date counted')+'</label>'+
    '<input id="st-up-month" type="date" style="margin:4px 0 4px">'+
    '<div style="font-size:11px;color:#4F4535;margin-bottom:10px;line-height:1.4">Each date is a separate count kept for good. Counting twice in a month? Use the real date of each one — the earlier count is never touched.</div>'+
    '<div id="st-up-status" style="font-size:12px;color:#7a1218;min-height:16px;margin-bottom:8px"></div>'+
    '<div style="display:flex;gap:8px;justify-content:flex-end"><button class="st-btn" style="flex:none" onclick="document.getElementById(\'st-up-modal\').remove()">Cancel</button>'+
    '<button class="st-btn" style="flex:none" id="st-up-go" onclick="stHandleUpload()">Upload</button></div></div>';
  box.addEventListener('click', function(){ box.remove(); });
  document.body.appendChild(box);
  document.getElementById('st-up-month').value=stToday();
}
async function stUploadPreview(){
  var statusEl=document.getElementById('st-up-status');
  var f=document.getElementById('st-up-file').files[0]; if(!f) return;
  try{
    statusEl.style.color='#8a7a55'; statusEl.textContent='Reading…';
    await stLoadXLSX();
    var rows=stReadRows(await f.arrayBuffer());
    var guess=stGuessDate(rows); var monthEl=document.getElementById('st-up-month'); if(guess) monthEl.value=guess;
    if(stIsBreak()){ stBreakPreview(statusEl, f, rows, monthEl.value); return; }
    var items=stParseRows(rows);
    if(items.length){
      var mism = !stFileMatchesDept(f.name);
      statusEl.style.color = mism ? '#b06a00' : '#8a7a55';
      statusEl.textContent = (mism ? '⚠ This file doesn’t look like the "'+stDeptLabel()+'" list — check you’re on the right section. ' : '')
        + items.length+' items found for '+stPeriodLabel(monthEl.value)+'.';
    } else {
      statusEl.style.color='#7a1218'; statusEl.textContent='No items found — is this the right file?';
    }
  }catch(e){ statusEl.style.color='#7a1218'; statusEl.textContent='Could not read: '+e.message; }
}
function stReadRows(buf){
  var wb=XLSX.read(new Uint8Array(buf), {type:'array'});
  var ws=wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json(ws, {header:1, raw:true, defval:''});
}
function stParseRows(rows){
  var hdr=-1;
  for(var r=0;r<rows.length;r++){
    var joined=(rows[r]||[]).join('|').toLowerCase();
    if(joined.indexOf('item group')>-1 && joined.indexOf('article')>-1){ hdr=r; break; }
  }
  var start=hdr>-1?hdr+1:0, items=[];
  for(var i=start;i<rows.length;i++){
    var c=rows[i]||[];
    var group=(c[0]==null?'':String(c[0])).trim();
    var code=(c[1]==null?'':String(c[1])).trim();
    var name=(c[2]==null?'':String(c[2])).trim();
    var unit=(c[3]==null?'':String(c[3])).trim();
    var price=Math.round((Number(c[4])||0)*100)/100;
    var isAlt=(code===''||code==='0')&&name==='';
    if(isAlt){ if(items.length) items[items.length-1].units.push({unit:unit,price:price}); continue; }
    if(name==='') continue;
    items.push({item_group:group,code:code,name:name,unit:unit,price:price,units:[{unit:unit,price:price}],sort_order:items.length+1});
  }
  return items;
}
// ── Breakage file reader ──
// There is no fixed breakage layout yet (23 Dec 2026), so this finds the header
// row by its words instead of by column position. It reads Aung's stock-take
// layout too (Item Group | Article | Article Name | Unit | Ave.Price | Qty |
// Total Value) with the Qty filled in. Rules:
//  · a line needs a name and a quantity above 0; anything else is skipped and counted
//  · TOTAL rows are skipped, so the file's own total is never added in twice
//  · with a value column the unit price is value ÷ qty (kept to 6 places), so the
//    app's total is the file's total to the fil; without one, the price column is used
//  · the reason, when there is one, becomes the group, so the report reads by reason
function stBreakHeader(rows){
  var want = {
    name:  [/^(article|item)\s*name$/, /^(item\s*)?description$/, /^item$/, /^name$/, /^article\s*description$/],
    code:  [/^article$/, /^(item|article)?\s*code$/, /^sku$/, /^article\s*(no|#|number)\.?$/],
    group: [/^item\s*group$/, /^group$/, /^category$/],
    unit:  [/^unit$/, /^uom$/, /^unit\s*of\s*measure$/],
    price: [/^ave\.?\s*price$/, /^(unit\s*)?(price|cost)(\s*\(?aed\)?)?$/, /^cost\s*aed$/, /^rate$/],
    qty:   [/^qty$/, /^quantity$/, /^(qty|no\.?)\s*broken$/, /^broken$/, /^qty\s*broken$/, /^no\.?\s*of\s*pcs$/],
    value: [/^total\s*value$/, /^value(\s*\(?aed\)?)?$/, /^total(\s*\(?aed\)?)?$/, /^amount(\s*\(?aed\)?)?$/, /^total\s*cost$/],
    reason:[/^reason$/, /^remarks?$/, /^cause$/, /^comments?$/, /^reason\s*for\s*breakage$/]
  };
  for(var r=0;r<Math.min(rows.length,40);r++){
    var cells=(rows[r]||[]).map(function(x){ return String(x==null?'':x).trim().toLowerCase().replace(/\s+/g,' '); });
    var col={};
    Object.keys(want).forEach(function(k){
      for(var p=0;p<want[k].length && col[k]==null;p++)
        for(var c=0;c<cells.length;c++){ if(cells[c] && want[k][p].test(cells[c]) && !Object.keys(col).some(function(o){ return col[o]===c; })){ col[k]=c; break; } }
    });
    if(col.name!=null && col.qty!=null) return { row:r, col:col };
  }
  return null;
}
function stParseBreakRows(rows){
  var h=stBreakHeader(rows);
  if(!h) return { items:[], error:'No header row with an item name and a quantity column (Qty / Quantity / Broken) was found.' };
  var col=h.col, items=[], skipped=0, fileTotal=null, noPrice=0;
  function cell(c,k){ return col[k]==null ? '' : (c[col[k]]==null ? '' : String(c[col[k]]).trim()); }
  function num(v){ if(v===''||v==null) return null; var n=Number(String(v).replace(/[^0-9.\-]/g,'')); return isFinite(n)?n:null; }
  for(var i=h.row+1;i<rows.length;i++){
    var c=rows[i]||[];
    var name=cell(c,'name');
    var first=(c.filter(function(x){ return String(x==null?'':x).trim()!==''; })[0]||'');
    if(/^(grand\s*)?total\b/i.test(name) || /^(grand\s*)?total\b/i.test(String(first).trim())){
      var tv=num(cell(c,'value')); if(tv!=null) fileTotal=tv; continue;
    }
    if(name===''){ if(c.some(function(x){ return String(x==null?'':x).trim()!==''; })) skipped++; continue; }
    var qty=num(cell(c,'qty'));
    if(qty==null || qty<=0){ skipped++; continue; }
    var value=num(cell(c,'value')), price=num(cell(c,'price'));
    var unitPrice = (value!=null && value>0) ? Math.round(value/qty*1e6)/1e6 : (price!=null && price>0 ? price : 0);
    if(!unitPrice) noPrice++;
    var unit=cell(c,'unit');
    var group=cell(c,'reason') || cell(c,'group') || 'Breakage';
    items.push({ item_group:group, code:cell(c,'code'), name:name, unit:unit, price:unitPrice,
      units:[{unit:unit,price:unitPrice}], sort_order:items.length+1, qty:qty, fileValue:value });
  }
  var appTotal=items.reduce(function(t,it){ return t+Math.round(it.price*it.qty*100)/100; },0);
  var rowSum=items.some(function(it){ return it.fileValue!=null; })
    ? items.reduce(function(t,it){ return t+(it.fileValue||0); },0) : null;
  return { items:items, skipped:skipped, noPrice:noPrice, appTotal:Math.round(appTotal*100)/100,
    fileTotal: fileTotal!=null ? fileTotal : (rowSum!=null ? Math.round(rowSum*100)/100 : null) };
}
// One sentence about what the file holds, and whether its total agrees with ours.
function stBreakSummary(p){
  var s=p.items.length+' line'+(p.items.length===1?'':'s')+' · total '+stMoney(p.appTotal);
  var warn=false;
  if(p.fileTotal!=null){
    if(Math.abs(p.fileTotal-p.appTotal)<0.005) s+=' · matches the file\'s total';
    else { s+=' · ⚠ the file says '+stMoney(p.fileTotal)+' — check the file before you send it'; warn=true; }
  }
  if(p.skipped) s+=' · '+p.skipped+' row'+(p.skipped===1?'':'s')+' skipped (no name or no quantity)';
  if(p.noPrice){ s+=' · ⚠ '+p.noPrice+' line'+(p.noPrice===1?' has':'s have')+' no price or value, so '+(p.noPrice===1?'it counts':'they count')+' as AED 0'; warn=true; }
  return { text:s, warn:warn };
}
function stBreakPreview(statusEl, f, rows, month){
  var p=stParseBreakRows(rows);
  if(!p.items.length){ statusEl.style.color='#7a1218'; statusEl.textContent=p.error||'No breakage lines found — each line needs a name and a quantity above 0.'; return; }
  var sm=stBreakSummary(p), mism=!stFileMatchesDept(f.name);
  statusEl.style.color=(sm.warn||mism)?'#b06a00':'#1B6F44';
  statusEl.textContent=(mism?'⚠ The file name doesn’t say breakage — check it is the right file. ':'')+sm.text+' · for '+stPeriodLabel(month)+'.';
}
async function stHandleUpload(){
  var statusEl=document.getElementById('st-up-status');
  var f=document.getElementById('st-up-file').files[0];
  if(!f){ statusEl.style.color='#7a1218'; statusEl.textContent='Choose a file first.'; return; }
  try{
    statusEl.style.color='#8a7a55'; statusEl.textContent='Reading file…';
    await stLoadXLSX();
    var rows=stReadRows(await f.arrayBuffer());
    var month=document.getElementById('st-up-month').value||stGuessDate(rows);
    var brk=stIsBreak() ? stParseBreakRows(rows) : null;
    var items=brk ? brk.items : stParseRows(rows);
    if(!items.length){ statusEl.style.color='#7a1218'; statusEl.textContent=(brk&&brk.error)||'No items found — is this the right file?'; return; }
    if(!stFileMatchesDept(f.name) && !confirm('This file is named "'+f.name+'", which doesn’t match the "'+stDeptLabel()+'" section you’re uploading to.\n\nLoad it into '+stDeptLabel()+' anyway?')){ statusEl.textContent='Cancelled — pick the '+stDeptLabel()+' file, or switch to the matching section first.'; return; }
    statusEl.textContent='Saving '+items.length+' items for '+stPeriodLabel(month)+'…';
    await stApplyUpload(month, items, f.name);
    var m=document.getElementById('st-up-modal'); if(m) m.remove();
    if(brk){ var sm=stBreakSummary(brk); toast((sm.warn?'⚠ ':'✓ ')+'Breakage for '+stPeriodLabel(month)+': '+sm.text, sm.warn); }
    else toast('✓ Loaded '+items.length+' '+stDeptLabel()+' items for '+stPeriodLabel(month)+'.');
  }catch(e){
    if(String(e.message)==='cancelled'){ statusEl.textContent='Cancelled.'; return; }
    statusEl.style.color='#7a1218'; statusEl.textContent='Upload failed: '+e.message;
  }
}
async function stApplyUpload(month, items, filename){
  var lbl = stPeriodLabel(month);
  var existing=await sb.from('stock_take_sheets').select('id,locked').eq('venue_id',STOCK_VENUE).eq('dept',stDept).eq('month',month).limit(1);
  if(existing.data && existing.data.length){
    if(existing.data[0].locked) throw new Error(lbl+' is LOCKED — an admin must unlock it before it can be replaced.');
    // ANTI-WIPE GUARD. Replacing a count that people have already entered numbers
    // into destroys their work, and a confirm dialog is not protection — it is one
    // tap on a busy night. Counted work can only be replaced by deliberately
    // clearing it first. If this is a SECOND count of the period (the bar counts
    // twice a month) the right answer is a different date, which keeps both.
    var cRes=await sb.from('stock_take_counts').select('id',{count:'exact',head:true})
      .eq('venue_id',STOCK_VENUE).eq('dept',stDept).eq('month',month);
    if(cRes.error) throw new Error('Could not check the existing count: '+cRes.error.message);
    if(cRes.count>0) throw new Error(
      lbl+' already has '+cRes.count+' quantities entered, so it will not be overwritten.\n\n'+
      'If this is a NEW count, change "Date counted" to the day it was counted — the '+lbl+' count is then kept as well.\n\n'+
      'If you really do mean to replace '+lbl+', use "Clear all counts" first.');
    if(!confirm('A '+stSheetName()+' for '+lbl+' already exists, with nothing counted yet. Replace its item list?')) throw new Error('cancelled');
  }
  // supabase-js never throws — check each destructive step's .error and abort
  // BEFORE the next one, so a blocked delete can't leave the month half-wiped
  // (new items against stale counts = wrong totals shown as real).
  var dC=await sb.from('stock_take_counts').delete().eq('venue_id',STOCK_VENUE).eq('dept',stDept).eq('month',month);
  if(dC.error) throw new Error('Could not clear old counts: '+dC.error.message);
  var dI=await sb.from('stock_take_items').delete().eq('venue_id',STOCK_VENUE).eq('dept',stDept).eq('month',month);
  if(dI.error) throw new Error('Could not clear old items: '+dI.error.message);
  var dS=await sb.from('stock_take_sheets').delete().eq('venue_id',STOCK_VENUE).eq('dept',stDept).eq('month',month);
  if(dS.error) throw new Error('Could not clear old sheet: '+dS.error.message);
  var iS=await sb.from('stock_take_sheets').insert({ venue_id:STOCK_VENUE, dept:stDept, month:month, status:'counting', source_filename:filename, item_count:items.length, uploaded_by:stUser.emp_id, uploaded_by_name:stUser.name });
  if(iS.error) throw new Error('Could not create the sheet: '+iS.error.message);
  var rowsToInsert=items.map(function(it){ return { venue_id:STOCK_VENUE, dept:stDept, month:month, item_group:it.item_group, code:it.code, name:it.name, unit:it.unit, price:it.price, units:it.units, sort_order:it.sort_order, active:true }; });
  var withQty = items.some(function(it){ return it.qty!=null; });   // breakage files carry quantities
  var countRows=[];
  for(var i=0;i<rowsToInsert.length;i+=500){
    var res=await (withQty
      ? sb.from('stock_take_items').insert(rowsToInsert.slice(i,i+500)).select('id,sort_order')
      : sb.from('stock_take_items').insert(rowsToInsert.slice(i,i+500)));
    if(res.error) throw new Error(res.error.message);
    if(withQty){
      var bySort={}; items.slice(i,i+500).forEach(function(it){ bySort[it.sort_order]=it; });
      (res.data||[]).forEach(function(row){ var it=bySort[row.sort_order]; if(it && it.qty!=null)
        countRows.push({ item_id:row.id, venue_id:STOCK_VENUE, dept:stDept, month:month, qty:it.qty, unit:it.unit||null,
          counted_by:stUser.emp_id, counted_by_name:stUser.name, updated_at:new Date().toISOString() }); });
    }
  }
  // The file's quantities, as counts by the person who uploaded it. If this
  // fails the list is there with nothing counted, so the same file can simply
  // be uploaded again (the anti-wipe guard only stops a list WITH numbers).
  for(var j=0;j<countRows.length;j+=500){
    var rc=await sb.from('stock_take_counts').insert(countRows.slice(j,j+500));
    if(rc.error) throw new Error('The lines were saved but their quantities were not ('+rc.error.message+'). Upload the same file again.');
  }
  if(withQty && countRows.length!==items.length) throw new Error('Only '+countRows.length+' of '+items.length+' quantities were saved. Clear and upload again.');
  stMonth=month; stUnitSel={};
  await stLoadItems(); await stLoadCounts(); await stLoadPrevMonth(); await stLoadOtherDepts();
  stSubscribe(); stRender();
}

// ── load the current dept then render (called on mount + on dept switch) ──
async function stOpen(){
  stLoading = true; stRender();
  await stLoadSheet();
  await stLoadItems();
  await stLoadCounts();
  await stLoadPrevMonth();
  await stLoadOtherDepts();
  stSubscribe();
  stLoading = false;
  stRender();
}

// ══════════════════════════════════════════════════════════════════════════
// VOICE COUNT (hands-free) — say "item + quantity", e.g. "Grey Goose four".
// ANDROID-ONLY: uses the Web Speech API (webkitSpeechRecognition), which Apple
// does NOT support in web apps — so the 🎤 button only renders where it works
// (feature-detected in stRender). iPhone users keep the keyboard mic.
// SAFETY: it NEVER saves on its own — it always shows a confirm card where the
// person checks/edits the item + quantity first (a mishear can't silently log to
// the wrong item). The quantity ADDS to the running count via the atomic +add.
// ══════════════════════════════════════════════════════════════════════════
function stVoiceSupported(){ return ('SpeechRecognition' in window) || ('webkitSpeechRecognition' in window); }

var ST_ONES={zero:0,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12,thirteen:13,fourteen:14,fifteen:15,sixteen:16,seventeen:17,eighteen:18,nineteen:19};
var ST_TENS={twenty:20,thirty:30,forty:40,fifty:50,sixty:60,seventy:70,eighty:80,ninety:90};
var ST_UNITS={bottles:1,bottle:1,btl:1,each:1,kg:1,kilo:1,kilos:1,piece:1,pieces:1,pcs:1,pc:1,unit:1,units:1,case:1,cases:1,box:1,boxes:1,can:1,cans:1,gram:1,grams:1,litre:1,litres:1,liter:1,liters:1,ltr:1,glass:1,glasses:1};
function stIsNumWord(t){ return (t in ST_ONES) || (t in ST_TENS) || t==='point' || /^\d+(\.\d+)?$/.test(t); }
function stIntWords(tokens){
  if(!tokens.length) return null;
  if(tokens.length===1 && /^\d+$/.test(tokens[0])) return parseInt(tokens[0],10);
  var total=0, any=false;
  for(var k=0;k<tokens.length;k++){ var w=tokens[k];
    if(w in ST_TENS){ total+=ST_TENS[w]; any=true; }
    else if(w in ST_ONES){ total+=ST_ONES[w]; any=true; }
    else if(/^\d+$/.test(w)){ total+=parseInt(w,10); any=true; }
    else if(w==='a'||w==='an'){ /* skip filler */ }
    else return null;
  }
  return any?total:null;
}
function stPhraseToNumber(tokens){
  if(!tokens || !tokens.length) return null;
  var pIdx=tokens.indexOf('point');
  if(pIdx>=0){
    var iv=stIntWords(tokens.slice(0,pIdx));
    var dec=tokens.slice(pIdx+1).map(function(x){ return (x in ST_ONES)?ST_ONES[x]:(/^\d$/.test(x)?+x:null); });
    if(dec.some(function(x){return x===null;})) return null;
    return (iv||0) + (dec.length?parseFloat('0.'+dec.join('')):0);
  }
  if(tokens.length===1 && /^\d+(\.\d+)?$/.test(tokens[0])) return parseFloat(tokens[0]);
  return stIntWords(tokens);
}
// pull a quantity + an item-name out of a spoken phrase (handles either order)
function stVoiceExtract(transcript){
  var s=(transcript||'').toLowerCase();
  s=s.replace(/\band a half\b/g,' point five').replace(/\band a quarter\b/g,' point two five').replace(/\band three quarters\b/g,' point seven five').replace(/\bhalf\b/g,' point five');
  s=s.replace(/[,]/g,' ');
  var toks=s.split(/\s+/).filter(Boolean).filter(function(t){ return !ST_UNITS[t]; });
  var qty=null, name='';
  // trailing number run
  var st=toks.length; while(st>0 && stIsNumWord(toks[st-1])) st--;
  var run=toks.slice(st);
  if(run.length){
    var hasPoint=run.indexOf('point')>=0 || run.some(function(x){return /\d\.\d/.test(x);});
    var tensOnes=run.length===2 && (run[0] in ST_TENS) && (run[1] in ST_ONES);
    if(run.length===1 || hasPoint || tensOnes){ qty=stPhraseToNumber(run); name=toks.slice(0,st).join(' '); }
    else { qty=stPhraseToNumber([run[run.length-1]]); name=toks.slice(0,toks.length-1).join(' '); }  // protect names with numbers (e.g. "Macallan 12")
  } else {
    // maybe number-first ("four grey goose")
    var ls=0; while(ls<toks.length && stIsNumWord(toks[ls])) ls++;
    if(ls>0 && ls<toks.length){ qty=stPhraseToNumber(toks.slice(0,ls)); name=toks.slice(ls).join(' '); }
    else name=toks.join(' ');
  }
  return { qty:qty, name:name.trim() };
}
// normalise an item name for matching (drop the trailing " -code", punctuation)
// normalise + DROP ACCENTS so a French/Italian name spoken in English still
// matches: château->chateau, gewürztraminer->gewurztraminer, espadón->espadon.
function stVoiceNorm(s){
  s=String(s||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'');
  return s.replace(/\s+-\s*\w+\s*$/,'').replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
}
// tiny edit-distance (capped) so a near-mishear still matches (montalchino~montalcino)
function stLev(a,b){ var m=a.length,n=b.length; if(Math.abs(m-n)>3) return 9; var d=[],i,j; for(i=0;i<=m;i++)d[i]=[i]; for(j=0;j<=n;j++)d[0][j]=j; for(i=1;i<=m;i++)for(j=1;j<=n;j++){ var c=a.charAt(i-1)===b.charAt(j-1)?0:1; d[i][j]=Math.min(d[i-1][j]+1,d[i][j-1]+1,d[i-1][j-1]+c);} return d[m][n]; }
// loose phonetic key so a sound-alike transcription still matches:
// "sassicaia" and "sasi kaya" both reduce to "sasikaia".
function stPhon(s){
  s=stVoiceNorm(s).replace(/[0-9]/g,'').replace(/\s+/g,'');
  s=s.replace(/ck/g,'k').replace(/q/g,'k').replace(/c/g,'k').replace(/x/g,'ks').replace(/ph/g,'f').replace(/z/g,'s').replace(/y/g,'i').replace(/h/g,'');
  return s.replace(/(.)\1+/g,'$1');
}
function stTokenHit(qt, nts, n){
  if(n.indexOf(qt)>=0) return true;                                        // substring
  var pq=stPhon(qt);
  for(var i=0;i<nts.length;i++){ var w=nts[i];
    if(w.length>=4 && qt.length>=4 && (w.indexOf(qt)===0||qt.indexOf(w)===0)) return true;   // prefix either way
    if(qt.length>=4 && stLev(qt,w)<=Math.max(1,Math.floor(qt.length/4))) return true;        // close mishear
    if(pq.length>=3){ var pw=stPhon(w);                                                       // sound-alike
      if(pw.length>=3 && (pw.indexOf(pq)>=0 || pq.indexOf(pw)===0 || stLev(pq,pw)<=1)) return true; }
  }
  return false;
}
// best item candidates for a spoken name, within the current dept's list
function stVoiceMatch(query){
  var q=stVoiceNorm(query); if(!q) return [];
  var qt=q.split(' ').filter(function(t){ return t.length>1; }); if(!qt.length) qt=[q];
  var scored=[];
  stItems.forEach(function(it){
    var n=stVoiceNorm(it.name); if(!n) return; var nts=n.split(' ');
    var hit=0; qt.forEach(function(t){ if(stTokenHit(t,nts,n)) hit++; });
    var score=hit/qt.length;
    if(n.indexOf(q)>=0) score+=0.5;
    if(nts[0]===qt[0]) score+=0.15;
    if(score>=0.5) scored.push({it:it,score:score});
  });
  scored.sort(function(a,b){ return b.score-a.score; });
  return scored.slice(0,30).map(function(x){ return x.it; });   // show ALL matches (e.g. every "juice"), not just the top few
}

var stRec=null, stVFinal='', stVInterim='', stVDone=false, stVoiceMode='full', stVoiceLang='en-GB';
var stVoiceCands=[];
// mode 'full' = item + quantity in one go; mode 'qty' = just the number, into the
// already-open confirm card (so you can say the product first, then the quantity).
function stVoiceStart(mode){
  if(!stUser){ toast('Enter your employee ID first.', true); return; }
  if(stIsLocked()){ toast('This month is locked — counts can no longer be changed.', true); return; }
  var SR=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!SR){ toast('Voice needs Android Chrome. On iPhone, tap a box and use the keyboard mic.', true); return; }
  stVoiceMode = (mode==='qty') ? 'qty' : 'full';
  if(stVoiceMode!=='qty'){ var old=document.getElementById('st-voice-modal'); if(old) old.remove(); }  // qty mode keeps the confirm card open
  try{ if(stRec) stRec.abort(); }catch(e){}
  stVFinal=''; stVInterim=''; stVDone=false;
  stVoiceShowListening(stVoiceMode);
  // continuous + interim: don't rush the speaker; show live text; act only on Done
  stRec=new SR(); stRec.lang=stVoiceLang; stRec.continuous=true; stRec.interimResults=true; stRec.maxAlternatives=1;
  stRec.onresult=function(e){
    stVFinal=''; stVInterim='';
    for(var i=0;i<e.results.length;i++){ var r=e.results[i]; if(r.isFinal) stVFinal+=r[0].transcript+' '; else stVInterim+=r[0].transcript; }
    var el=document.getElementById('st-listen-text'); if(el) el.textContent=(stVFinal+stVInterim).trim()||'…';
  };
  stRec.onerror=function(e){ if(e.error==='aborted') return; stVDone=true; stVoiceCloseListening();
    if(e.error==='not-allowed'||e.error==='service-not-allowed') toast('Allow microphone access to use voice.', true);
    else if(e.error==='no-speech') toast('Didn\'t catch anything — tap 🎤 and try again.', true);
    else toast('Voice error: '+e.error, true); };
  stRec.onend=function(){ if(stVDone) return; stVDone=true; stVoiceCloseListening(); var t=(stVFinal+' '+stVInterim).trim(); if(t) stVoiceRoute(t); };
  try{ stRec.start(); }catch(err){ stVoiceCloseListening(); toast('Could not start voice — try again.', true); }
}
function stVoiceStop(){ if(stVDone) return; stVDone=true; var t=(stVFinal+' '+stVInterim).trim(); try{ if(stRec) stRec.stop(); }catch(e){} stVoiceCloseListening(); if(t) stVoiceRoute(t); else toast('Didn\'t catch anything — tap 🎤 and try again.', true); }
function stVoiceRoute(t){ if(stVoiceMode==='qty') stVoiceFillQty(t); else stVoiceHandle(t); }
function stVoiceFillQty(transcript){
  var ex=stVoiceExtract(transcript); var q=ex.qty;
  if(q==null){ var n=parseFloat(String(transcript).replace(/[^0-9.]/g,'')); if(!isNaN(n)) q=n; }
  if(q==null || isNaN(q)){ toast('Didn\'t catch a number — say just the quantity, e.g. "twenty four".', true); return; }
  var box=document.getElementById('st-voice-qty'); if(box) box.value=q;
}
function stVoiceCancel(){ stVDone=true; try{ if(stRec) stRec.abort(); }catch(e){} stVoiceCloseListening(); }
function stVoiceShowListening(mode){
  var old=document.getElementById('st-listen-modal'); if(old) old.remove();
  var sub = (mode==='qty') ? 'Say just the quantity, e.g. "twenty four", then tap <b>Done</b>.' : 'Say the item and how many, then tap <b>Done</b>.';
  var b=document.createElement('div'); b.id='st-listen-modal'; b.className='st-modal';
  b.innerHTML='<div class="st-modal-box" style="text-align:center" onclick="event.stopPropagation()">'+
    '<div style="font-size:42px;line-height:1">🎤</div>'+
    '<div style="font-weight:700;color:#410207;margin:8px 0 4px">Listening… take your time</div>'+
    '<div style="font-size:12px;color:#4F4535;margin-bottom:8px">'+sub+'</div>'+
    '<div id="st-listen-text" style="min-height:22px;font-size:15px;color:#2a1a10;background:#f7f1e6;border-radius:8px;padding:8px;margin-bottom:12px">…</div>'+
    '<div style="display:flex;gap:8px;justify-content:center"><button class="st-btn" style="flex:none" onclick="stVoiceCancel()">Cancel</button>'+
    '<button class="st-btn" style="flex:none;background:#410207;color:#f5ede0" onclick="stVoiceStop()">Done</button></div></div>';
  document.body.appendChild(b);
}
function stVoiceCloseListening(){ var m=document.getElementById('st-listen-modal'); if(m) m.remove(); }
function stVoiceHandle(transcript){
  stVoiceCloseListening();
  var ex=stVoiceExtract(transcript);
  stVoiceCands=stVoiceMatch(ex.name);
  stVoiceShowConfirm(transcript, ex.qty, stVoiceCands);
}
// the CONFIRM card — nothing saves until the person taps Add here
function stVoiceShowConfirm(heard, qty, cands){
  var old=document.getElementById('st-voice-modal'); if(old) old.remove();
  var opts = cands.length
    ? cands.map(function(it,i){ var c=stCounts[it.id]; var now=(c&&c.qty!=null)?(' — now '+c.qty):''; return '<option value="'+i+'">'+stEsc(it.name)+now+'</option>'; }).join('')
    : '<option value="-1">No match — close and search by hand</option>';
  var qv = (qty==null||isNaN(qty)) ? '' : qty;
  var b=document.createElement('div'); b.id='st-voice-modal'; b.className='st-modal';
  b.innerHTML='<div class="st-modal-box" onclick="event.stopPropagation()">'+
    '<div style="font-weight:700;color:#410207;margin-bottom:4px">Check before saving</div>'+
    '<div style="font-size:12px;color:#4F4535;margin-bottom:12px">Heard: "'+stEsc(heard)+'"</div>'+
    '<label style="font-size:12px;color:#4F4535">Item'+(cands.length>1?' — '+cands.length+' matches, pick the right one':'')+'</label>'+
    '<select id="st-voice-item" class="st-select" style="width:100%;height:40px;margin:4px 0 12px">'+opts+'</select>'+
    '<label style="font-size:12px;color:#4F4535">Add this many</label>'+
    '<div style="display:flex;gap:8px;margin:4px 0 14px"><input id="st-voice-qty" class="st-input" inputmode="decimal" value="'+qv+'" placeholder="how many" style="flex:1;height:40px">'+
      '<button class="st-btn" style="flex:none" onclick="stVoiceStart(\'qty\')">🎤 Say number</button></div>'+
    '<div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap">'+
      '<button class="st-btn" style="flex:none" onclick="document.getElementById(\'st-voice-modal\').remove()">Cancel</button>'+
      '<button class="st-btn" style="flex:none" onclick="stVoiceStart()">🎤 Try again</button>'+
      '<button class="st-btn" style="flex:none;background:#410207;color:#f5ede0" onclick="stVoiceAdd()">Add</button>'+
    '</div></div>';
  document.body.appendChild(b);
}
function stVoiceAdd(){
  var sel=document.getElementById('st-voice-item'); if(!sel) return;
  var i=parseInt(sel.value,10);
  if(isNaN(i) || i<0 || !stVoiceCands[i]){ toast('No item picked — close and search by hand.', true); return; }
  var qty=parseFloat(((document.getElementById('st-voice-qty').value||'').trim()).replace(',', '.'));
  if(isNaN(qty) || qty<=0){ toast('Enter how many to add.', true); return; }
  var it=stVoiceCands[i];
  var m=document.getElementById('st-voice-modal'); if(m) m.remove();
  stAddQty(it.id, qty);                 // atomic +add path (server sums, realtime fans out)
  toast('✓ Added '+qty+' to '+it.name);
}

// ── FOH tab integration ──────────────────────────────────────────────────
// renderMain() writes this STABLE shell once; this module owns everything inside
// it, so realtime ticks from other screens (which re-call renderMain) hit the
// identical-HTML cache and never rewrite #st-root mid-count.
// #stk-mode + #eq-root carry the Equipment count (foh-equipment.js); the switch
// only hides #st-root, it never rewrites it, so a count in progress is untouched.
var ST_SHELL = '<div id="stk-mode"></div><div id="st-root"></div><div id="eq-root" style="display:none"></div>';
function renderStockTake(){
  Promise.resolve().then(stEnsureMounted);   // runs after renderMain writes the shell
  return ST_SHELL;
}
function stEnsureMounted(){
  var root=document.getElementById('st-root');
  if(!root || root.getAttribute('data-st')==='1') return;  // not on screen / already populated
  root.setAttribute('data-st','1');
  stInjectCss();
  stOpen();
  if (typeof eqMountSwitch === 'function') eqMountSwitch();
}
