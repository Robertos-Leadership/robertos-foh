const SUPABASE_URL = 'https://paoaivwtkzujmrgrfjuq.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBhb2Fpdnd0a3p1am1yZ3JmanVxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEwNzAxMzAsImV4cCI6MjA5NjY0NjEzMH0.VynG9PBeIaqRG2lkMEuzskkcB11EhR-UfO9eGYsaUxk';

// ── DEV-site write protection (mirrors the Kitchen app) ──
// DEV (/robertos-foh-dev/) and LIVE (/robertos-foh/) are served from the SAME
// hostname and hit the SAME production databases, so testing on the dev site
// was silently writing real data. On the dev PATH every database write (both
// the FOH and the Kitchen project — hence matching '/rest/v1/') is blocked in
// the browser with a 403 unless deliberately unlocked via the DEV badge
// (schedule PIN). localhost (local preview) stays writable. Must run BEFORE
// createClient — supabase-js captures window.fetch when the client is created.
const FOH_IS_DEV_SITE = location.pathname.indexOf('/robertos-foh-dev/') === 0;
const FOH_DEV_READ_ONLY = FOH_IS_DEV_SITE && localStorage.getItem('foh-dev-writes') !== '1';
if (FOH_DEV_READ_ONLY) {
  const _realFetch = window.fetch.bind(window);
  window.fetch = function(url, opts) {
    const method = ((opts && opts.method) || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD' && String(url).indexOf('/rest/v1/') !== -1) {
      console.warn('[DEV read-only] blocked ' + method + ' ' + url);
      return Promise.resolve(new Response(
        JSON.stringify({ message: 'DEV site is read-only — tap the DEV badge (bottom-left) to enable test writes.' }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }));
    }
    return _realFetch(url, opts);
  };
}
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// Kitchen App Supabase — used only for public covers read
const KITCHEN_URL = 'https://zrpglswalgjbtghudmhu.supabase.co';
const KITCHEN_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpycGdsc3dhbGdqYnRnaHVkbWh1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODA5MTIyMjQsImV4cCI6MjA5NjQ4ODIyNH0.pfABN-so4xINK7nHxXUlVeTO4g0h0l6ILHVwpoKrbds';
// Shared with the Kitchen app's sevenrooms-sync / kitchen-events functions —
// must match their SEVENROOMS_PROXY_SECRET / KITCHEN_PROXY_SECRET env secrets.
const KITCHEN_PROXY_SECRET = '8c8223b1916d98aefb0d95018ac5e8e9fc11de64dec1ffc5';
const sbKitchen = supabase.createClient(KITCHEN_URL, KITCHEN_KEY);

// DEV badge: shows on the dev site only. Tap it to unlock test writes
// (schedule PIN) or to lock them again; the choice sticks per browser.
if (FOH_IS_DEV_SITE) {
  const devBadge = document.createElement('div');
  devBadge.textContent = FOH_DEV_READ_ONLY ? 'DEV · read-only' : 'DEV · WRITES ON';
  devBadge.style.cssText = 'position:fixed;bottom:8px;left:8px;z-index:99999;padding:5px 12px;border-radius:14px;' +
    'font:700 11px/1.3 Inter,system-ui,sans-serif;letter-spacing:.4px;cursor:pointer;color:#fff;' +
    'box-shadow:0 2px 8px rgba(0,0,0,.25);background:' + (FOH_DEV_READ_ONLY ? '#6B1F2A' : '#B00020');
  devBadge.onclick = async function() {
    if (FOH_DEV_READ_ONLY) {
      const p = prompt('DEV site is read-only.\nEnter a manager employee ID to enable TEST WRITES to the production database:');
      if (p === null) return;
      const who = await sb.rpc('foh_sched_check', { p_emp: p.trim() });
      if (!who.data) { alert('Not a manager employee ID.'); return; }
      localStorage.setItem('foh-dev-writes', '1');
    } else {
      localStorage.removeItem('foh-dev-writes');
    }
    location.reload();
  };
  document.body.appendChild(devBadge);
}

const TEAM = ['Francesco','Manuel','Alessandro','Nicole','Danilo','Alper'];  // Katerina left 28 Sep 2026
const CHAMPIONS = TEAM; // all team members can be champions
// Someone who has left is off the list above, so no NEW work can be given to them.
// But a task they already own must keep showing their name: if the name is simply
// missing from the dropdown the field falls back to blank, and the next save quietly
// wipes who owned it. So a departed owner stays selectable on their own records only,
// marked as having left, until someone deliberately hands the task over.
function teamOpts(list, current){
  var names = (current && list.indexOf(current) === -1) ? [current].concat(list) : list;
  return names.map(function(m){
    var gone = list.indexOf(m) === -1;
    return '<option value="'+m+'"'+(current===m?' selected':'')+'>'+m+(gone?' (left)':'')+'</option>';
  }).join('');
}
const PRIORITIES = {
  non_negotiable: { label:'Non-Negotiable', rank:0 },
  important: { label:'Important', rank:1 },
  enhancement: { label:'Enhancement', rank:2 }
};
const FB_COST_PCT = 0.27;
const STAGES = {
  plan: { label:'Plan', rank:0 },
  promote: { label:'Promote', rank:1 },
  prepare: { label:'Prepare', rank:2 },
  execute: { label:'Execute', rank:3 }
};
const STAGE_KEYS = Object.keys(STAGES);
const DAY_ORDER = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
const DUE_BY_TRACK = {
  marketing: -4,
  champion: -3,
  technical: -1,
  guest_revenue: -2,
  service: -1,
  documents: -3
};
const TRACKS = {
  marketing:     { icon:'', label:'Marketing' },
  champion:      { icon:'', label:'Champion' },
  technical:     { icon:'', label:'Technical' },
  guest_revenue: { icon:'', label:'Guest & Revenue' },
  service:       { icon:'', label:'Service' },
  finance:       { icon:'', label:'Finance' },
  documents:     { icon:'', label:'Documents' }
};
const TRACK_KEYS = Object.keys(TRACKS);

let state = {
  events: [],
  weeks: {},      // eventId -> array of weeks
  tasks: {},      // weekId -> array of tasks
  finance: {},    // weekId -> array of expenses
  currentWeek: {},// eventId -> weekId
  currentTab: 'dashboard',
  ownerFilter: 'All',
  leaderPriorityFilter: 'All',
  selectedStage: {},
  journeyView: {}
};

// -- UTILS --
function initials(name){ return name ? name.slice(0,2).toUpperCase() : '?'; }
function fmt(n){ return 'AED '+(n||0).toLocaleString(); }
function fmtDate(d){ if(!d) return '-'; return parseLocalDate(d).toLocaleDateString('en-GB',{day:'numeric',month:'short'}); }
function localISO(d){ return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
function todayISO(){ return localISO(new Date()); }
function parseLocalDate(dateStr){ const p=String(dateStr).slice(0,10).split('-').map(Number); return new Date(p[0], p[1]-1, p[2]); }
function isOverdue(d){ if(!d) return false; return String(d).slice(0,10) < todayISO(); }
function isDueToday(d){ if(!d) return false; return String(d).slice(0,10) === todayISO(); }
function isoDateFromOffset(dateStr, offsetDays){
  if(!dateStr) return null;
  const d = parseLocalDate(dateStr);
  d.setDate(d.getDate()+offsetDays);
  return localISO(d);
}
function daysUntil(dateStr){
  if(!dateStr) return null;
  const now = new Date(); now.setHours(0,0,0,0);
  return Math.round((parseLocalDate(dateStr)-now)/(1000*60*60*24));
}
function nextOccurrence(dayName){
  const days = {Monday:1,Tuesday:2,Wednesday:3,Thursday:4,Friday:5,Saturday:6,Sunday:0};
  const target = days[dayName];
  const now = new Date(); now.setHours(0,0,0,0);
  const cur = now.getDay();
  let diff = target - cur;
  if(diff <= 0) diff += 7;
  const next = new Date(now); next.setDate(now.getDate()+diff);
  return next;
}
function toast(msg, isError=false){
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'toast show' + (isError?' error':'');
  setTimeout(()=>{ t.className='toast'; }, 3000);
}

function parseTaskMeta(task){
  if(!task?.description) return {};
  try {
    const meta = JSON.parse(task.description);
    return meta && meta.__rlh ? meta : {};
  } catch(e){ return {}; }
}
function normalizeStage(stage){
  if(stage==='confirm') return 'prepare';
  if(stage==='review') return 'execute';
  return STAGES[stage] ? stage : 'prepare';
}
function taskDescription(priority, stage){
  return JSON.stringify({ __rlh:true, priority: priority || 'important', stage: normalizeStage(stage || 'prepare') });
}
function inferPriority(task){
  const title = (task?.title||'').toLowerCase();
  const nonNegotiable = [
    'selector','artist rotation','artist briefed','technical rider','sound check','equipment confirmed',
    'covers target','service leader','sequence of service','contract uploaded','permit/visa'
  ];
  const enhancement = ['ladies/atmosphere','casuals confirmed'];
  if(nonNegotiable.some(k=>title.includes(k))) return 'non_negotiable';
  if(enhancement.some(k=>title.includes(k))) return 'enhancement';
  return 'important';
}
function getPriority(task){
  return parseTaskMeta(task).priority || task.priority || inferPriority(task);
}
function inferStage(task){
  const title = (task?.title||'').toLowerCase();
  if(title.includes('sequence of service') || title.includes('service leader')) return 'execute';
  if(title.includes('launch date') || title.includes('recurrence') || title.includes('social') || title.includes('website') || title.includes('invitation') || title.includes('artist image') || title.includes('imagery') || title.includes('audio') || title.includes('music link') || title.includes('stage name')) return 'promote';
  if(title.includes('selector') || title.includes('artist rotation') || title.includes('contract') || title.includes('permit') || title.includes('technical rider') || title.includes('fee')) return 'prepare';
  if(task?.track==='marketing') return 'promote';
  if(task?.track==='champion' || task?.track==='documents') return 'prepare';
  if(task?.track==='service') return 'execute';
  if(task?.track==='finance') return 'prepare';
  return 'prepare';
}
function getStage(task){
  return normalizeStage(parseTaskMeta(task).stage || task.stage || inferStage(task));
}
function stageLabel(stage){ return STAGES[stage]?.label || 'Prepare'; }
function stageRank(task){ return STAGES[getStage(task)]?.rank ?? 3; }
function priorityLabel(task){ return PRIORITIES[getPriority(task)]?.label || 'Important'; }
function priorityRank(task){ return PRIORITIES[getPriority(task)]?.rank ?? 1; }
function taskSort(a,b){
  const aBlocked = a.status==='blocked' ? 0 : 1;
  const bBlocked = b.status==='blocked' ? 0 : 1;
  if(aBlocked!==bBlocked) return aBlocked-bBlocked;
  const as = stageRank(a), bs = stageRank(b);
  if(as!==bs) return as-bs;
  const ap = priorityRank(a), bp = priorityRank(b);
  if(ap!==bp) return ap-bp;
  const ao = isOverdue(a.due_date)?0:1;
  const bo = isOverdue(b.due_date)?0:1;
  if(ao!==bo) return ao-bo;
  return (a.due_date||'9999-12-31').localeCompare(b.due_date||'9999-12-31');
}
function ownerMatches(task, owner){
  return owner==='All' || task.assigned_to===owner || task.champion===owner;
}
function readinessForTasks(tasks){
  const non = tasks.filter(t=>getPriority(t)==='non_negotiable');
  const open = non.filter(t=>t.status!=='done');
  const blocked = non.filter(t=>t.status==='blocked');
  const allBlocked = tasks.filter(t=>t.status==='blocked');
  const done = non.length - open.length;
  const allDone = tasks.filter(t=>t.status==='done').length;
  const base = { nonTotal: non.length, nonDone: done, nonOpen: open.length, nonBlocked: blocked.length, blockedTotal: allBlocked.length };
  if(!tasks.length) return { status:'none', label:'\u2014', ...base };
  const overallPct = (allDone / tasks.length) * 100;
  // No non-negotiables defined: fall back to overall completion
  const nonPct = non.length ? (done / non.length) * 100 : overallPct;
  let status, label;
  if(blocked.length || nonPct < 50){ status='high_risk'; label='High Risk'; }
  else if(nonPct < 80 || (allBlocked.length && open.length)){ status='medium_risk'; label='Medium Risk'; }
  else if(open.length || (non.length===0 && overallPct < 90)){ status='low_risk'; label='Low Risk'; }
  else if(allBlocked.length){ status='medium_risk'; label='Medium Risk'; }
  else if(overallPct >= 100){ status='perfect'; label='Perfect'; }
  else if(overallPct >= 90 && non.length){ status='ready'; label='Ready'; }
  else { status='almost_ready'; label='Almost Ready'; }
  return { status, label, ...base };
}
function setOwnerFilter(owner){
  state.ownerFilter = owner;
  try{ localStorage.setItem('rl_owner', owner); }catch(e){}
  renderMain();
}
function setLeaderPriorityFilter(priority){
  state.leaderPriorityFilter = priority;
  try{ localStorage.setItem('rl_leader_priority', priority); }catch(e){}
  renderMain();
}
function setStage(eventId, stage){
  state.selectedStage[eventId] = stage;
  renderMain();
}
function setJourneyView(eventId, view){
  state.journeyView = state.journeyView || {};
  state.journeyView[eventId] = view;
  renderMain();
}
function goToReview(eventId){
  state.journeyView = state.journeyView || {};
  if(state.journeyView[eventId] !== 'full'){
    state.journeyView[eventId] = 'full';
    renderMain();
  }
  setTimeout(()=>{
    const el = document.getElementById('review-panel');
    if(el) el.scrollIntoView({behavior:'smooth', block:'start'});
    else toast('Select a week first to see its review');
  }, 60);
}
function openJourney(eventId, view){
  state.journeyView = state.journeyView || {};
  state.journeyView[eventId] = view;
  const ev = state.events.find(e=>e.id===eventId);
  if(ev) switchTab(eventTab(ev));
}
function eventTab(ev){ return 'event_'+ev.id; }
function tabEventId(tab){ return tab && tab.startsWith('event_') ? tab.slice(6) : null; }
function eventSort(a,b){ return (DAY_ORDER.indexOf(a.day_of_week)-DAY_ORDER.indexOf(b.day_of_week)) || a.name.localeCompare(b.name); }
function resolveTab(tab){
  if(tab==='dashboard' || tab==='leaders') return 'dashboard';
  if(tab==='listening'){
    const ev = state.events.find(e=>e.day_of_week==='Monday');
    return ev ? eventTab(ev) : 'dashboard';
  }
  if(tab==='jazz'){
    const ev = state.events.find(e=>e.day_of_week==='Tuesday');
    return ev ? eventTab(ev) : 'dashboard';
  }
  return tab || 'dashboard';
}
function renderNav(){
  const nav = document.getElementById('nav-tabs');
  if(!nav) return;
  const active = resolveTab(state.currentTab);
  // Module-scoped nav: Revenue and Operations are single pages reached from the Manager
  // landing — no cross-module links there. Only the Events module keeps its own sub-tabs.
  if(active==='revenue' || active==='operations' || active==='stocktake' || active==='admin' || active==='privateevents' || active==='reviews' || active==='reservations' || active==='resreports' || active==='bizlunch' || active==='modanight' || active==='cotoletta' || active==='sundaysocial' || active==='actionplan' || active==='audits' || active==='today'){ nav.innerHTML=''; return; }
  const eventTabs = state.events.slice().sort(eventSort).map(ev=>
    `<div class="nav-tab ${active===eventTab(ev)?'active':''}" data-tab="${eventTab(ev)}" onclick="switchTab('${eventTab(ev)}')">${ev.name}</div>`
  ).join('');
  nav.innerHTML = `<div class="nav-tab ${active==='dashboard'?'active':''}" data-tab="dashboard" onclick="switchTab('dashboard')">Leaders</div>${eventTabs}`;
}
function stageStats(tasks, stage){
  const stageTasks = tasks.filter(t=>getStage(t)===stage);
  const open = stageTasks.filter(t=>t.status!=='done');
  const blocked = stageTasks.filter(t=>t.status==='blocked');
  const nonOpen = open.filter(t=>getPriority(t)==='non_negotiable');
  let stateName = 'complete';
  if(blocked.length) stateName = 'blocked';
  else if(nonOpen.length || open.length) stateName = 'attention';
  return { total: stageTasks.length, done: stageTasks.length-open.length, open: open.length, blocked: blocked.length, nonOpen: nonOpen.length, stateName };
}
function currentStageForTasks(tasks){
  for(const stage of STAGE_KEYS){
    if(stageStats(tasks, stage).open > 0) return stage;
  }
  return 'execute';
}

// -- NAVIGATION --
// ── Per-user module access — driven by the app_users table (managed in the Admin module). ──
// state.access = { modules:[...], isAdmin:bool } for the logged-in user; loaded on sign-in.
function moduleOf(t){
  // Reservation Reports is its own SCREEN but not its own PERMISSION. Nicole
  // asked for it as a separate module (round res-reports, item f-module: "Keep
  // them in a separate Reports module") and it is one — its own card, its own
  // page, out of the hosts' way. But it reads exactly the same book the
  // Reservations screen reads and shows nothing the book does not already show,
  // so inventing a second permission key would have meant every existing user
  // silently losing access on the day it shipped until Francesco went and
  // re-ticked them one by one. Anyone who can see the book can see the reports;
  // money inside them is still gated on Revenue, separately, as everywhere else.
  if(t==='resreports') return 'reservations';
  if(t==='today') return 'today';   // the dashboard, foh-dashboard.js, 28 Dec 2026
  // Business Lunch took Activations' hub slot (7 Oct 2026) and rides on the same
  // permission, so nobody gains or loses access the day it ships.
  if(t==='bizlunch') return 'events';
  if(t==='modanight') return 'events';   // Moda Night: same permission, 7 Oct 2026
  if(t==='cotoletta' || t==='sundaysocial') return 'events';   // foh-actnights.js, 14 Dec 2026
  // Roberto's 3.0 Action Plan (16 Oct 2026): its own grant. The card follows it;
  // the lock is RLS on the ap_* tables (ap_settings.members) — see foh-actionplan.js.
  if(t==='actionplan') return 'actionplan';
  // Audits (22 Oct 2026): two grants, audit_send and audit_read — see fohBlocked and foh-audits.js.
  if(t==='audits') return 'audits';
  if(t==='revenue'||t==='operations'||t==='stocktake'||t==='admin'||t==='privateevents'||t==='reviews'||t==='reservations') return t;
  return 'events';   // dashboard, event_*, events => the Events module
}
// DEFAULT-DENY: a signed-in user with no app_users row (or whose access hasn't
// loaded) gets the day-to-day modules only. Revenue / Stock Take / Admin need an
// explicit grant in the Admin module — a missing row or a failed lookup must
// never silently expose the finance modules.
var FOH_DEFAULT_MODULES=['events','operations'];
// ── The NEW badge ──
// Per person, per device: it clears the first time THAT user opens the module,
// so it means "you haven't looked at this yet" rather than "this is recent".
// Keyed by email so a shared iPad doesn't clear Ouafaa's badge because
// Francesco opened it. Storage failing (private mode) just shows the badge.
function fohNewSeen(key){
  try{ return localStorage.getItem('foh_new_'+key+'_'+(state.userEmail||'')) === '1'; }catch(e){ return false; }
}
function fohMarkSeen(key){
  try{ localStorage.setItem('foh_new_'+key+'_'+(state.userEmail||''), '1'); }catch(e){}
}
// HR (is_hr) opens Admin too, but only the People screen: logins, employee IDs,
// module access. Admin and HR themselves are granted by an Admin only — the
// database enforces that (app_users RLS), this just keeps the screen honest.
function fohIsAdmin(){ return !!(state.access && state.access.isAdmin); }
function fohIsHrOnly(){ return !!(state.access && state.access.isHr && !state.access.isAdmin); }
function fohCanAdmin(){ return fohIsAdmin() || fohIsHrOnly(); }
function fohBlocked(module){
  var m=moduleOf(module);
  if(m==='admin') return !fohCanAdmin();
  if(m==='today') return false;   // open to every signed-in manager; each block checks its own module
  var mods=(state.access && state.access.modules) ? state.access.modules : FOH_DEFAULT_MODULES;
  if(m==='audits') return !(fohIsAdmin() || mods.indexOf('audit_send')!==-1 || mods.indexOf('audit_read')!==-1);
  return mods.indexOf(m)===-1;
}
// ── Activations is paused (7 Aug 2026). The card stays visible and still opens —
// nothing is taken away — it is just shaded back with a "Paused" badge so the
// team can see at a glance that no activations are running. One switch: flip
// this to [] and the card, its badge and its status line all come back.
// 7 Oct 2026: Moda Night (Wednesday, 8 PM - 1 AM, Scala) runs as an activation, so the
// module is no longer paused and its card is back beside Business Lunch. The four old
// nights (cancelled 28 Aug) are paused one by one in the events table instead.
var FOH_PAUSED_MODULES = [];
// Later on 7 Oct: Moda Night got its own module read from the checks (foh-modanight.js),
// like Business Lunch, so the Activations card (tasks/stages) is hidden again.
var FOH_HIDE_ACTIVATIONS = true;
function fohModulePaused(m){ return FOH_PAUSED_MODULES.indexOf(m) !== -1; }
function applyFohAccess(){
  ['events'].forEach(function(m){
    var c=document.getElementById('mod-card-'+m);
    if(c) c.classList.toggle('module-paused', fohModulePaused(m));
    var b=document.getElementById('mod-paused-'+m);
    if(b) b.style.display = fohModulePaused(m) ? '' : 'none';
  });
  ['events','operations','revenue','stocktake','privateevents','reviews'].forEach(function(m){
    var c=document.getElementById('mod-card-'+m);
    if(c) c.style.display = fohBlocked(m) ? 'none' : '';
  });
  // Reservation Reports rides on the 'reservations' permission (see moduleOf),
  // so it is keyed off the tab name rather than being in the list above.
  // Activations is HIDDEN (7 Oct 2026, Francesco) — Business Lunch shows in its
  // place on the same permission. Nothing is deleted: flip FOH_HIDE_ACTIVATIONS
  // to false and the Activations card is back exactly as it was.
  var evc=document.getElementById('mod-card-events');
  if(evc && FOH_HIDE_ACTIVATIONS) evc.style.display = 'none';
  var blc=document.getElementById('mod-card-bizlunch');
  if(blc) blc.style.display = fohBlocked('bizlunch') ? 'none' : '';
  var mnc=document.getElementById('mod-card-modanight');
  if(mnc) mnc.style.display = fohBlocked('modanight') ? 'none' : '';
  var mnn=document.getElementById('mod-new-modanight');
  if(mnn) mnn.style.display = fohNewSeen('modanight') ? 'none' : '';
  ['cotoletta','sundaysocial'].forEach(function(k){
    var c=document.getElementById('mod-card-'+k), nb=document.getElementById('mod-new-'+k);
    if(c) c.style.display = fohBlocked(k) ? 'none' : '';
    if(nb) nb.style.display = fohNewSeen(k) ? 'none' : '';
  });
  var bln=document.getElementById('mod-new-bizlunch');
  if(bln) bln.style.display = fohNewSeen('events') ? 'none' : '';
  var rrc=document.getElementById('mod-card-resreports');
  if(rrc) rrc.style.display = fohBlocked('resreports') ? 'none' : '';
  var rrn=document.getElementById('mod-new-resreports');
  if(rrn) rrn.style.display = fohNewSeen('reservations') ? 'none' : '';
  var auc=document.getElementById('mod-card-audits');
  if(auc) auc.style.display = fohBlocked('audits') ? 'none' : '';
  var apc=document.getElementById('mod-card-actionplan');
  if(apc) apc.style.display = fohBlocked('actionplan') ? 'none' : '';
  var ape=document.getElementById('sec-exec');
  if(ape) ape.style.display = fohBlocked('actionplan') ? 'none' : '';
  var ad=document.getElementById('mod-card-admin');
  if(ad) ad.style.display = fohCanAdmin() ? '' : 'none';
  // Roberto's Mare attendance (Porto Montenegro) lives on its own page,
  // mare.html. Only an EXPLICIT 'mare' grant (or Admin) shows the card — it is
  // never one of the default modules, and mare.html checks the grant again in
  // the database (mare_is_mgr), so this is the doorway, not the lock.
  var mc=document.getElementById('mod-card-mare');
  if(mc) mc.style.display = (state.access && (state.access.isAdmin || (state.access.modules||[]).indexOf('mare')!==-1)) ? '' : 'none';
  // Section labels hide when every module inside them is hidden for this user.
  var s1=document.getElementById('sec-daily');
  if(s1) s1.style.display = (!fohBlocked('operations') || !fohBlocked('events')) ? '' : 'none';
  var s2=document.getElementById('sec-business');
  if(s2) s2.style.display = (!fohBlocked('revenue') || !fohBlocked('stocktake') || !fohBlocked('audits')) ? '' : 'none';
  // The Guests column carries Events, Guest Reviews and Reservation Reports. It
  // only disappears when the user has NONE of them — holding just one still
  // shows the column. Reservation Reports had to be added here as well as to the
  // card itself: without it, a user who holds 'reservations' and nothing else in
  // this column would have their new card hidden by the column around it.
  var guests = !fohBlocked('privateevents') || !fohBlocked('reviews') || !fohBlocked('resreports');
  var s3=document.getElementById('sec-guests');
  if(s3) s3.style.display = guests ? '' : 'none';
  var col3=document.getElementById('col-guests');
  if(col3) col3.style.display = guests ? '' : 'none';
  var nb=document.getElementById('mod-new-reviews');
  if(nb) nb.style.display = fohNewSeen('reviews') ? 'none' : '';
  // ── The Live-now strip doubles as the way into the Reservations module.
  // Deliberately NOT a hub tile: the strip is already the "what's happening
  // tonight" object on this page, so the full book belongs behind it rather
  // than behind a second card saying the same thing. Users without the
  // 'reservations' permission see the strip exactly as before — no link, no
  // pointer, no hint that a screen they can't open exists.
  var lb=document.getElementById('live-tonight');
  if(lb){
    var canRes = !fohBlocked('reservations');
    lb.classList.toggle('livebar-open', canRes);
    lb.onclick = canRes ? function(){ enterApp('reservations'); } : null;
    lb.setAttribute('role', canRes ? 'button' : 'presentation');
    if(canRes) lb.setAttribute('tabindex','0'); else lb.removeAttribute('tabindex');
    lb.onkeydown = canRes ? function(e){ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); enterApp('reservations'); } } : null;
    var lc=document.getElementById('lt-cta');
    if(lc) lc.style.display = canRes ? '' : 'none';
  }
  var hd=document.getElementById('hub-date');
  if(hd) hd.textContent = new Date().toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long'});
  try{ fohLoadHubStats(); }catch(e){}
  try{ fohLoadLiveTonight(); }catch(e){}
  if(typeof dshPaint==='function') dshPaint();   // access arrives after a reload: show the right blocks
}
// ── Landing live stats: one small fact per module card. Cards render instantly;
// these fill in afterwards. Every stat is independent and fails silently — a
// broken query just leaves that card without a status line, never an error.
var _hubStatsAt = 0;
async function fohLoadHubStats(){
  if(Date.now() - _hubStatsAt < 60000) return;
  _hubStatsAt = Date.now();
  function setStat(key, dot, txt){
    var el = document.getElementById('hubstat-'+key);
    if(el) el.innerHTML = '<span class="dot" style="background:'+dot+'"></span><span>'+txt+'</span>';
  }
  try{
    var r = await sb.from('closing_reports').select('service_date,rest_lunch_net,rest_dinner_net,lounge_lunch_net,lounge_dinner_net').order('service_date',{ascending:false}).limit(1);
    if(!r.error && r.data && r.data[0]){
      var row = r.data[0];
      var net = Number(row.rest_lunch_net||0)+Number(row.rest_dinner_net||0)+Number(row.lounge_lunch_net||0)+Number(row.lounge_dinner_net||0);
      var y = new Date(RC.dubaiBusinessDate(new Date())+'T12:00:00'); y.setDate(y.getDate()-1);
      var fresh = String(row.service_date).slice(0,10) >= localISO(y);
      var dLbl = new Date(String(row.service_date).slice(0,10)+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short'});
      setStat('operations', fresh?'#2E6B34':'#B00020', (fresh?'Last night':'Last report '+dLbl)+' \u00b7 AED '+Math.round(net).toLocaleString('en-US'));
    }
  }catch(e){}
  // While the module is paused the card states that instead of querying for
  // tonight — "Nothing scheduled tonight" under a Paused badge would read as a
  // quiet night rather than a stopped module.
  if(fohModulePaused('events')){
    setStat('events', '#8B7355', 'Paused · no activations running');
  } else try{
    var wd = new Date(RC.dubaiBusinessDate(new Date())+'T12:00:00').toLocaleDateString('en-GB',{weekday:'long'});
    var r2 = await sb.from('events').select('name,day_of_week,status').limit(50);
    if(!r2.error && r2.data){
      var tonight = r2.data.filter(function(e){ return e.day_of_week===wd && (e.status||'active')!=='paused'; });
      if(tonight.length) setStat('events', '#A88930', 'Tonight: '+tonight.map(function(e){ return e.name; }).join(' \u00b7 '));
      else setStat('events', '#8B7355', 'Nothing scheduled tonight');
    }
  }catch(e){}
  try{
    var t = new Date(RC.dubaiBusinessDate(new Date())+'T12:00:00');   // operational night — MTD upper bound + month follow the night, not the wall clock
    var mStart = t.getFullYear()+'-'+String(t.getMonth()+1).padStart(2,'0')+'-01';
    var r3 = await sb.from('rev_daily').select('service_date,net_actual').gte('service_date',mStart).lte('service_date',localISO(t)).limit(400);
    if(!r3.error && r3.data && r3.data.length){
      var mtd = 0, has = false;
      r3.data.forEach(function(d){ if(d.net_actual!=null){ mtd += Number(d.net_actual); has = true; } });
      if(has) setStat('revenue', '#A88930', t.toLocaleDateString('en-GB',{month:'long'})+' to date \u00b7 AED '+Math.round(mtd).toLocaleString('en-US'));
    }
  }catch(e){}
  try{
    var pe = await sb.from('events_desk').select('event_date,status,client_name,company,time_from,area,guests').in('status',['draft','sent','confirmed','deposit']).is('removed_at',null).limit(200);
    if(!pe.error && pe.data){
      var openN = pe.data.length;
      var todayISO = localISO(new Date());
      // A private event happening TONIGHT is the one thing on this tile that
      // somebody needs to act on today, so it outranks the pipeline count. Without
      // it the floor had no way to learn there was an event on at all.
      var tonight = pe.data.filter(function(x){
        return String(x.event_date||'').slice(0,10) === todayISO &&
               ['confirmed','deposit'].indexOf(x.status) >= 0;
      });
      if(tonight.length){
        var ev0 = tonight[0];
        var bits = [(ev0.client_name || ev0.company || 'Private event')];
        if(ev0.time_from) bits.push(String(ev0.time_from));
        if(ev0.area) bits.push(String(ev0.area));
        if(ev0.guests) bits.push(ev0.guests + ' guests');
        setStat('privateevents', '#8A2A1A',
          'Tonight \u00b7 ' + bits.join(' \u00b7 ') + (tonight.length>1 ? ' \u00b7 +'+(tonight.length-1)+' more' : ''));
      } else {
        var future = pe.data.filter(function(x){ return x.event_date && String(x.event_date).slice(0,10) >= todayISO; })
          .sort(function(a,b){ return String(a.event_date).localeCompare(String(b.event_date)); });
        var nxt = future.length ? new Date(String(future[0].event_date).slice(0,10)+'T12:00:00').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'}) : null;
        var who = future.length ? (future[0].client_name || future[0].company || '') : '';
        setStat('privateevents', openN?'#A88930':'#8B7355', openN ? (openN+' open quotation'+(openN>1?'s':'')+(nxt?' \u00b7 next '+nxt+(who?' \u00b7 '+who.slice(0,24):''):'')) : 'No open quotations');
      }
    }
  }catch(e){}
  try{
    // Breakage (23 Dec 2026) lives in the same tables but is not stock — keep it out of this tile.
    var s = await sb.from('stock_take_sheets').select('month').eq('venue_id','robertos-difc').neq('dept','breakage').order('month',{ascending:false}).limit(1);
    if(!s.error && s.data && s.data[0]){
      var mo = s.data[0].month;
      var t2 = new Date();
      var eom = new Date(t2.getFullYear(), t2.getMonth()+1, 0);
      var left = Math.max(0, Math.ceil((eom - t2)/86400000));
      // aggregate ACROSS all sections for the latest month (no dept filter) —
      // stock take is now split Bar Food / Non Alcoholic / Alcoholic / Wine /
      // Coffee & Tea / Tobacco, so the home stat sums the whole count.
      var cRes = await sb.from('stock_take_counts').select('item_id',{count:'exact',head:true}).eq('venue_id','robertos-difc').eq('month',mo).neq('dept','breakage');
      var iRes = await sb.from('stock_take_items').select('id',{count:'exact',head:true}).eq('venue_id','robertos-difc').eq('month',mo).eq('active',true).neq('dept','breakage');
      var prog = (cRes.count!=null && iRes.count) ? Math.min(cRes.count, iRes.count)+'/'+iRes.count+' counted \u00b7 ' : '';
      setStat('stocktake', left<=3?'#B00020':'#A88930', prog+'month-end in '+left+(left===1?' day':' days'));
    }
  }catch(e){}
  // Guest Reviews: our latest Google rating + where that puts us in DIFC.
  // Reads the snapshot trail only — no Google call from the landing, so the
  // home screen never waits on their API. Blank until the first daily pull.
  try{
    if(!fohBlocked('reviews')){
      // ── Why this is ordered by venue and not just "newest 60" ──
      // It used to be .limit(60) ordered by date alone, then one row taken per
      // venue. Seven venues are tracked, one row each per day, so 60 rows was
      // about EIGHT DAYS of headroom. A venue that stopped being collected for
      // nine days would fall out of the window entirely, silently vanish from
      // the comparison, and improve Roberto's stated DIFC position for no
      // reason — with nothing on screen saying a competitor had dropped out.
      // Ordering by venue first means every venue's newest row is reached no
      // matter how stale it is, and the cap stops mattering.
      // The window is bounded by DATE, not by a row count, so it cannot overflow
      // as history accumulates: 7 venues x 90 days = ~630 rows, and even twenty
      // venues would be 1800 — under the cap for years. A flat row cap would have
      // quietly started truncating again around a year from now.
      var gvFrom = new Date(Date.now() - 90*86400000).toISOString().slice(0,10);
      var gv = await sb.from('google_reviews_daily').select('venue_key,snapshot_date,rating,user_rating_count')
        .gte('snapshot_date', gvFrom)
        .order('venue_key',{ascending:true}).order('snapshot_date',{ascending:false}).limit(2000);
      if(!gv.error && gv.data && gv.data.length){
        var latest = {};   // newest row per venue (rows arrive newest-first within each venue)
        gv.data.forEach(function(x){ if(!latest[x.venue_key]) latest[x.venue_key] = x; });
        var all = Object.keys(latest).map(function(k){ return latest[k]; });
        var me = latest['robertos'];
        if(me && me.rating!=null){
          var better = all.filter(function(x){ return Number(x.rating) > Number(me.rating); }).length;
          var same = all.filter(function(x){ return Number(x.rating) === Number(me.rating); }).length;
          var pos = better+1;
          var ord = pos===1?'1st':pos===2?'2nd':pos===3?'3rd':(pos+'th');
          var rk = (all.length>1) ? (' · '+(same>1?'joint ':'')+ord+' in DIFC') : '';
          setStat('reviews', '#5B7B9A', me.rating+' ★ · '+Number(me.user_rating_count||0).toLocaleString('en-US')+' ratings'+rk);
        }
      }
    }
  }catch(e){}
}
// ── LIVE TONIGHT strip — today's SevenRooms figures on the Management landing.
// Two live reads off the Kitchen sevenrooms-sync edge fn (same one the Closing
// Report uses): ?upcoming=DATE for guest counts, ?spend=DATE for money. Both are
// computed fresh from the SevenRooms API each call, so this is real-time for TODAY.
//   Guests booked  = booked covers (excl. cancel/no-show)
//   In now         = covers physically in the venue right now (arrived/seated, not yet
//                    completed/paid). Falls back to arrived-ever if the edge fn predates
//                    the `seated` field, so it degrades gracefully before a Kitchen deploy.
//   Still to come  = booked guests not yet arrived whose slot time is still ahead
//   Net spend      = SevenRooms gross check total ÷ 1.225 (the VERIFIED gross→net
//                    divisor: 10% service + 7% municipality on net, 5% VAT on net+SC)
//   Avg / guest    = net spend ÷ guests arrived tonight. Under-reads until the bar team
//                    open tabs on table numbers — a known coverage gap.
// Money figures are hidden for users without Revenue access (grid collapses to 3).
// Fails silently to a muted note; never blocks the landing.
var _liveTonightAt = 0;
var LT_GROSS_TO_NET = 1.225;
// From Wed 16 Sep 2026 menu prices no longer include the 7% DIFC Authority Fee —
// it is added to the bill (approved price list, Aung / Justin). A SevenRooms check
// SUBTOTAL is the menu-price total, so from that night it nets at ÷ 1.155 (10%
// service + 5% VAT), not ÷ 1.225. The check TOTAL used by the live strip above
// still carries the fee and still nets at ÷ 1.225. Shipped 16 Sep 14:10 Dubai BEFORE any
// real SevenRooms check had closed, on the Simphony test check (110.00 + fee 6.67 =
// 116.67, total ÷ subtotal 1.061); the 16:30 and 17 Sep 08:30 measurements confirm it.
var FOH_FEE_FROM = '2026-09-16';
function fohSubtotalToNetDiv(dateISO){
  var d = dateISO ? String(dateISO).slice(0,10) : '';
  return (d && d >= FOH_FEE_FROM) ? 1.155 : LT_GROSS_TO_NET;
}
var FOH_NET_RULE = 'Net = gross ÷ 1.225 up to 15 Sep 2026 (menu prices included service, the 7% DIFC fee and VAT); ÷ 1.155 from 16 Sep 2026 (menu prices include service and VAT, the 7% fee is added on top).';
async function fohLoadLiveTonight(){
  var bar = document.getElementById('live-tonight');
  if(!bar) return;
  if(Date.now() - _liveTonightAt < 60000) return;
  _liveTonightAt = Date.now();
  var note = document.getElementById('lt-note');
  var money = !fohBlocked('revenue');   // hide spend/avg from users without Revenue
  var fs = document.getElementById('lt-fig-spend'), fa = document.getElementById('lt-fig-avg');
  if(fs) fs.style.display = money ? '' : 'none';
  if(fa) fa.style.display = money ? '' : 'none';
  var figs = document.getElementById('lt-figs');   // 5 figures with money, 3 without
  if(figs) figs.style.gridTemplateColumns = 'repeat('+(money?5:3)+',1fr)';
  var d = chkToday().iso;   // operational night: before 06:00 Dubai counts as prior day
  var opts = { method:'POST', headers:{ 'Content-Type':'application/json', 'Authorization':'Bearer '+KITCHEN_KEY, 'x-proxy-secret':KITCHEN_PROXY_SECRET } };
  var url = KITCHEN_URL + '/functions/v1/sevenrooms-sync?';
  function jget(q){ return fetch(url+q+'='+d, opts).then(function(r){ if(!r.ok) throw new Error('HTTP '+r.status); return r.json(); }); }
  function setNum(id, html){ var el = document.getElementById(id); if(el) el.innerHTML = html; }
  function money0(n){ return '<small>AED </small>'+Math.round(n).toLocaleString('en-US'); }
  if(note) note.textContent = '';
  try{
    var res = await Promise.all([ jget('upcoming'), money ? jget('spend') : Promise.resolve(null) ]);
    var up = res[0], sp = res[1];
    if(!up || !up.ok) throw new Error('no upcoming data');
    setNum('lt-booked', String(up.booked||0));
    setNum('lt-seated', String((up.seated!=null ? up.seated : up.here)||0));
    setNum('lt-tocome', String(up.upcoming||0));
    if(money){
      var t = (sp && sp.ok && sp.totals) ? sp.totals : {};
      var gross = Number(t.pos_total) || Number(t.total_payment) || Number(t.total_gross_payment) || 0;
      var net = gross / LT_GROSS_TO_NET;
      var here = Number(up.here) || 0;
      setNum('lt-spend', gross>0 ? money0(net) : '<small>AED </small>0');
      setNum('lt-avg', (gross>0 && here>0) ? money0(net/here) : '&mdash;');
    }
  }catch(e){
    console.warn('[live tonight] fetch failed', e);
    setNum('lt-booked','&mdash;'); setNum('lt-seated','&mdash;'); setNum('lt-tocome','&mdash;');
    if(money){ setNum('lt-spend','&mdash;'); setNum('lt-avg','&mdash;'); }
    if(note) note.textContent = 'Live figures unavailable right now';
  }
}
// ── USAGE TRACKER — fire-and-forget adoption log (who signs in, which modules
// they open) for the Admin "Usage" view. Must NEVER block or break anything:
// the insert result is ignored and every error is swallowed, so the app works
// unchanged even if the app_activity table doesn't exist yet (foh-app-activity.sql).
// NOT logActivity — that name is the Events module's activity feed (foh-events.js).
var _actSeen={};   // per-session {module: lastLoggedMs} — one 'open' per module per ~5 min
function logAppUsage(action, module){
  try{
    if(action==='open'){
      var k=module||'?', now=Date.now();
      if(_actSeen[k] && (now-_actSeen[k])<300000) return;
      _actSeen[k]=now;
    }
    sb.from('app_activity').insert({
      user_email:(state.userEmail||'unknown'), action:action,
      module:module||null, venue_id:'robertos-difc'
    }).then(function(){},function(){});
  }catch(e){}
}
async function loadFohAccess(){
  state.access=null;
  var e=(state.userEmail||'').toLowerCase();
  if(e && !state._loginLogged){ state._loginLogged=true; logAppUsage('login'); }   // once per visit (fresh sign-in or restored session)
  if(e){
    try{
      var r=await sb.from('app_users').select('modules,is_admin,is_hr,name').eq('email',e).limit(1);
      if(r.error) throw r.error;
      if(r.data && r.data[0]) state.access={ modules:r.data[0].modules||[], isAdmin:!!r.data[0].is_admin, isHr:!!r.data[0].is_hr, name:r.data[0].name };
      else state.access={ modules:FOH_DEFAULT_MODULES.slice(), isAdmin:false, name:null };   // signed in but not in app_users yet
      // Last-known access for offline/flaky loads. Stamped with _at so the reader
      // can expire it — an unstamped cache (written before 7 Aug 2026) reads as
      // stale and falls back to the day-to-day modules, which is the safe way round.
      try{
        var toCache = { modules:state.access.modules, isAdmin:state.access.isAdmin, name:state.access.name, _at:Date.now() };
        localStorage.setItem('foh_access_'+e, JSON.stringify(toCache));
      }catch(e2){}
      clearTimeout(state.accessRetryT);
    }catch(err){
      // Lookup FAILED (network/API) — fall back to this email's LAST KNOWN access
      // instead of failing open, and retry until a live read succeeds.
      //
      // TIGHTENED 7 Aug 2026. Two things the cache must never do:
      //  1. Carry ADMIN. localStorage is typed by the user, so a cached
      //     {"isAdmin":true} was a way to open the Admin screen by hand. Admin
      //     now requires a LIVE read, every time. (What it protects behind that
      //     is another matter — that is the RLS work, not this.)
      //  2. Outlive a revocation indefinitely. Access removed in Admin used to
      //     survive for as long as the lookup kept failing. The cache is now
      //     good for 24h; after that the user drops to the day-to-day modules
      //     until a live read succeeds.
      try{
        var cached=localStorage.getItem('foh_access_'+e);
        if(cached){
          var c=JSON.parse(cached);
          var fresh = c && c._at && (Date.now()-c._at) < 86400000;
          state.access = fresh
            ? { modules:(c.modules||[]), isAdmin:false, name:(c.name||null) }
            : { modules:FOH_DEFAULT_MODULES.slice(), isAdmin:false, name:(c.name||null) };
        }
      }catch(e2){}
      clearTimeout(state.accessRetryT);
      state.accessRetryT=setTimeout(loadFohAccess, 10000);
    }
  }
  applyFohAccess();
  if(state.currentTab && fohBlocked(state.currentTab)){ try{ switchTab('dashboard'); }catch(e3){} }
  if(typeof apHashOpen==='function') apHashOpen();   // "Open the plan" link from the Wednesday email (foh-actionplan.js)
}
// ══════════════════════════════════════════════
//  ADMIN MODULE — manage logins + module access (notifications: phase 2). Admin-only.
// ══════════════════════════════════════════════
var SUPA_USERS_URL='https://supabase.com/dashboard/project/paoaivwtkzujmrgrfjuq/auth/users';
var ADMIN_MODULES=[{k:'events',n:'Business Lunch & weekly nights'},{k:'privateevents',n:'Events'},{k:'operations',n:'Closing Report'},{k:'revenue',n:'Revenue'},{k:'stocktake',n:'Stock Take'},{k:'reviews',n:'Guest Reviews'},{k:'reservations',n:'Reservations'},{k:'mare',n:'Roberto’s Mare'}];
// Every automatic email the app sends, and the notify key that decides who gets it.
// A person is on a list when that key is in their app_users.notify array — ticked
// here or on the Emails tab, never in code. The edge functions read the same keys,
// so adding someone takes effect on the next send with no deploy.
var ADMIN_NOTIFY=[
  {k:'closing_report',n:'FOH closing report'},
  {k:'closing_report_kitchen',n:'Kitchen closing report'},
  {k:'events_desk',   n:'Guest replies & signed agreements'},
  {k:'event_brief',   n:'Event brief to the team'},
  {k:'roster_foh',    n:'FOH roster to HR'},
  {k:'roster_kitchen',n:'Kitchen roster to HR'},
  {k:'market_order_kitchen',n:'Kitchen market order'},
  {k:'stocktake_kitchen',n:'Kitchen stock take'}
];
// Which send function answers "Check who really gets it" for each list, and
// whether that email has a fixed addressee (HR) that is not on this screen.
// Every function here reads app_users.notify live and has a check mode that
// returns the recipients without sending anything.
var ADM_MAIL_CHECK={
  roster_foh:            {fn:'send-roster',         body:{check:true, source:'FOH'},     hr:true,  what:'roster email'},
  roster_kitchen:        {fn:'send-roster',         body:{check:true, source:'KITCHEN'}, hr:true,  what:'roster email'},
  closing_report_kitchen:{fn:'send-closing-report', body:{check:true},                   hr:false, what:'Kitchen closing report'},
  market_order_kitchen:  {fn:'send-market-order',   body:{check:true},                   hr:false, what:'Kitchen market order'},
  stocktake_kitchen:     {fn:'send-stock-take',     body:{check:true, list:'stocktake_kitchen'}, hr:false, what:'Kitchen stock take'}
};
function admEsc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }
// ── Explainer text folds away ───────────────────────────────────────────────
// The standing rule (4 Aug 2026): prose that explains how something WORKS is
// read once and then it is furniture — it must sit behind a tap, not on the
// screen forever. Anything reporting the state of his own work stays visible.
// Admin was the worst offender left: the Emails tab alone carried five standing
// paragraphs, so answering "who gets the closing report?" meant scrolling past
// an essay each time.
//
// `key` must be stable — it is what lets an opened panel survive the re-render
// that every toggle on these screens triggers.
function admHowto(key, html, label){
  var open=!!(state.admHowto && state.admHowto[key]);
  return '<div class="adm-howto">'
    +'<button class="adm-howto-b'+(open?' open':'')+'" onclick="admHowtoToggle(\''+admEsc(key)+'\')" '
    +'aria-expanded="'+(open?'true':'false')+'">'+admEsc(label||'What this does')+'<i>&rsaquo;</i></button>'
    +(open?'<div class="adm-howto-p">'+html+'</div>':'')
    +'</div>';
}
function admHowtoToggle(k){
  state.admHowto=state.admHowto||{};
  state.admHowto[k]=!state.admHowto[k];
  renderMain();
}
function loadAdminUsers(){
  // The Admin "control centre" reads BOTH databases: app_users + foh_staff from this
  // (FOH) project, and the kitchen staff list from the kitchen project via sbKitchen.
  // Read-only — nothing is written or moved; the two apps keep working as-is.
  Promise.all([
    sb.from('app_users').select('*').order('name'),
    sb.from('foh_staff').select('*').eq('active',true),
    sbKitchen.from('staff').select('*').eq('active',true),
    sb.from('app_config').select('value').eq('key','signers').limit(1),
    sb.from('app_config').select('value').eq('key','vip_scan').limit(1),
    sb.from('app_config').select('value').eq('key','reviews_competitors').limit(1),
    sb.functions.invoke('manage-login',{ body:{ action:'list' } }).catch(function(e){ return { error:e }; })
  ]).then(function(res){
    // Who actually has a password login, and whose was removed. null = could not
    // be read, and the panel then says nothing rather than guessing.
    state.adminLogins=null;
    if(res[6] && res[6].data && res[6].data.ok){
      state.adminLogins={};
      (res[6].data.logins||[]).forEach(function(l){ state.adminLogins[l.email]=l; });
    }
    state.adminUsers   = res[0].error ? [] : (res[0].data||[]);
    state.adminFoh     = res[1].error ? [] : (res[1].data||[]);
    state.adminKitchen = res[2].error ? [] : (res[2].data||[]);
    state.adminSigners = (res[3] && res[3].data && res[3].data[0]) ? (res[3].data[0].value||{}) : {};
    // Missing row (the SQL has not been run yet) reads as OFF, not as broken:
    // the settings screen says so in words rather than showing a switch that
    // silently fails to save.
    state.admVipCfg    = (res[4] && res[4].data && res[4].data[0]) ? (res[4].data[0].value||{}) : null;
    // No row yet = the collector has never run under the timer. The settings
    // card then shows its own default (7 days) rather than reading as broken.
    state.admRevCfg    = (res[5] && res[5].data && res[5].data[0]) ? (res[5].data[0].value||{}) : null;
    state.adminLoaded  = true;
    if(res[0].error || res[1].error || res[2].error){
      console.error('Admin data load error:', res[0].error||res[1].error||res[2].error);
      toast('Could not load some admin lists — showing what loaded.', true);
    }
    if(state.currentTab==='admin'){ renderMain(); if((state.adminView||'overview')==='people') setTimeout(function(){ try{admApplyFilter();}catch(e){} },0); }
  });
}
function adminFind(email){ return (state.adminUsers||[]).find(function(u){return u.email===email;}); }
async function adminSave(u){
  var res=await sb.from('app_users').upsert({email:u.email,name:u.name,title:u.title||null,modules:u.modules,is_admin:u.is_admin,notify:u.notify||[],updated_at:new Date().toISOString()},{onConflict:'email'});
  if(res.error){ alert('Could not save: '+res.error.message); return false; }
  return true;
}
async function adminToggle(email, mod){
  var u=adminFind(email); if(!u || !admMayEdit(u)) return;
  u.modules=u.modules||[];
  var i=u.modules.indexOf(mod);
  if(i===-1) u.modules.push(mod); else u.modules.splice(i,1);
  renderMain();
  await adminSave(u);
  if(email===(state.userEmail||'').toLowerCase()) loadFohAccess();
}
// ── ACTION PLAN 3.0 in Admin → People (22 Oct 2026) ─────────────────────────
// Francesco: "in the admin I need the possibility to add or remove people from
// the action plan." The plan has TWO locks and both have to move together:
//   1. app_users.modules 'actionplan' — shows the card on the landing page.
//   2. ap_settings.members — the RLS lock on every ap_* table.
// The tile also adds/removes the person from ap_settings.recipients, so being
// on the plan always means getting the Wednesday 9:00 email. Admin only (not
// HR), and the approver (Amin) can't be removed here — without him nobody can
// approve the week. Not in ADMIN_MODULES on purpose: that list is what HR can
// grant, and the module count stays about the everyday modules.
function admApLoad(){
  if(state.admApLoading) return;
  state.admApLoading=true;
  sb.from('ap_settings').select('members,recipients,approver').eq('id',1).maybeSingle().then(function(r){
    state.admApLoading=false;
    state.admAp = (r && r.data) ? r.data : { members:[], recipients:[], approver:null, err:!!(r&&r.error) };
    if(state.currentTab==='admin') renderMain();
  });
}
function admApSection(email){
  if(!fohIsAdmin()) return '';
  if(!state.admAp){ admApLoad(); return '<div class="px-pslbl" style="margin-top:14px;">Action Plan 3.0</div><div class="px-dhint">Loading…</div>'; }
  var ap=state.admAp, e=String(email||'').toLowerCase();
  var low=function(a){ return (a||[]).map(function(x){ return String(x).toLowerCase(); }); };
  var on=low(ap.members).indexOf(e)>-1;
  var isApprover=String(ap.approver||'').toLowerCase()===e;
  var who=low(ap.members).map(function(m){ var u=adminFind(m); return (u&&u.name)?u.name.split(' ')[0]:m.split('@')[0]; }).join(' &middot; ');
  return '<div class="px-pslbl" style="margin-top:14px;">Action Plan 3.0</div>'
    +'<div class="px-accgrid"><button class="px-acc'+(on?' on':'')+'" onclick="admApToggle(\''+admEsc(e)+'\')">'
    +'<i>'+(on?'&#10003;':'')+'</i><span>Action Plan 3.0'+(isApprover?' &middot; approver':'')+'</span></button></div>'
    +'<div class="px-dhint">'+(on?'Sees the plan and gets the Wednesday 9:00 email.':'Tick to show the plan and send the Wednesday 9:00 email.')
    +' On the plan: '+(who||'nobody')+'.</div>';
}
async function admApToggle(email){
  if(!fohIsAdmin()) return;
  var ap=state.admAp; if(!ap) return;
  var e=String(email||'').toLowerCase();
  var low=function(a){ return (a||[]).map(function(x){ return String(x).toLowerCase(); }); };
  var members=low(ap.members), recips=low(ap.recipients);
  var on=members.indexOf(e)>-1;
  if(on && String(ap.approver||'').toLowerCase()===e){ toast('Amin approves the plan, so he can’t be removed here.', true); return; }
  if(on){ members=members.filter(function(x){return x!==e;}); recips=recips.filter(function(x){return x!==e;}); }
  else { members.push(e); if(recips.indexOf(e)===-1) recips.push(e); }
  var r=await sb.from('ap_settings').update({ members:members, recipients:recips, updated_at:new Date().toISOString() }).eq('id',1).select('members,recipients,approver');
  if(r.error || !r.data || !r.data.length){ toast('Could not change the plan list'+(r.error?': '+r.error.message:'.'), true); return; }
  state.admAp=r.data[0];
  var u=adminFind(e);
  if(u){
    u.modules=u.modules||[];
    var i=u.modules.indexOf('actionplan');
    if(on && i>-1) u.modules.splice(i,1);
    if(!on && i===-1) u.modules.push('actionplan');
    await adminSave(u);
  }
  toast(on?'Removed from the action plan.':'Added to the action plan.');
  renderMain();
  if(e===(state.userEmail||'').toLowerCase()) loadFohAccess();
}
async function adminToggleAdmin(email){
  if(!fohIsAdmin()) return;
  var u=adminFind(email); if(!u) return;
  u.is_admin=!u.is_admin; renderMain();
  await adminSave(u);
  if(email===(state.userEmail||'').toLowerCase()) loadFohAccess();
}
async function adminToggleNotify(email, key){
  var u=adminFind(email); if(!u || !admMayEdit(u)) return;
  u.notify=u.notify||[];
  var i=u.notify.indexOf(key);
  if(i===-1) u.notify.push(key); else u.notify.splice(i,1);
  renderMain();
  await adminSave(u);
}
// ── Events "create & send" capability ──────────────────────────────────────
// Who can EDIT the events desk (not just view). The founding editors (PE_EDITORS
// in foh-privateevents.js) are on by default; a marker in the modules array
// overrides that either way, so cover staff are added/removed from here — no
// code change. Kept in the modules array so it saves through the existing path
// (no new column, no SQL).
function admIsEventsEditor(login){
  if(!login) return false;
  var mods = login.modules||[];
  if(mods.indexOf('events_editor') >= 0) return true;
  if(mods.indexOf('events_editor_off') >= 0) return false;
  return (typeof PE_EDITORS!=='undefined') && PE_EDITORS.indexOf((login.email||'').toLowerCase()) >= 0;
}
async function adminToggleEventsEdit(email){
  var u=adminFind(email); if(!u || !admMayEdit(u)) return;
  var isCore = (typeof PE_EDITORS!=='undefined') && PE_EDITORS.indexOf((email||'').toLowerCase()) >= 0;
  var want = !admIsEventsEditor(u);
  // Clear both markers first so the row can never hold a contradictory pair,
  // then set only the one the desired state actually needs.
  u.modules = (u.modules||[]).filter(function(x){ return x!=='events_editor' && x!=='events_editor_off'; });
  if(isCore){ if(!want) u.modules.push('events_editor_off'); }   // founder switched off
  else if(want){ u.modules.push('events_editor'); }             // non-founder switched on
  renderMain();
  await adminSave(u);
  if(email===(state.userEmail||'').toLowerCase()) loadFohAccess();
}
async function adminAddUser(){
  var em=(document.getElementById('adm-new-email').value||'').trim().toLowerCase();
  var nm=(document.getElementById('adm-new-name').value||'').trim();
  if(!em){ alert('Type the email first.'); return; }
  if(adminFind(em)){ alert('That email is already in the list.'); return; }
  var u={email:em,name:nm||em,modules:['events','operations','revenue','stocktake'],is_admin:false};
  if(await adminSave(u)){ state.adminUsers.push(u); renderMain(); }
}
// Removing a login used to DELETE the app_users row — and a signed-in user with
// no row gets the default modules, so the person kept working. It now goes
// through manage-login: the login is blocked, signed out on every device, and
// the row stays with its modules and emails emptied.
async function adminDeleteUser(email){
  var u=adminFind(email); if(u && !admMayEdit(u)) return;
  if((email||'').toLowerCase()===(state.userEmail||'').toLowerCase()){ alert('You can’t remove your own login.'); return; }
  if(!confirm('Remove the login for '+email+'?\n\nThey are signed out on every device straight away and can no longer sign in. Their module access and email alerts are cleared. Their name and past records stay, and you can give them a login again later.')) return;
  var d=await admLoginCall({ action:'revoke', email:email });
  if(!d) return;
  admToast('Login removed');
  adminRefresh();
}
function adminIsLocked(u){ return !!u && (u.is_admin || u.is_hr) && !fohIsAdmin(); }
function admMayEdit(u){
  if(!adminIsLocked(u)) return true;
  alert('Only an Admin can change '+(u.name||u.email)+'’s access.');
  return false;
}
async function adminToggleHr(email){
  if(!fohIsAdmin()) return;
  var u=adminFind(email); if(!u) return;
  var want=!u.is_hr;
  var res=await sb.from('app_users').update({ is_hr:want, updated_at:new Date().toISOString() }).eq('email',email);
  if(res.error){ alert('Could not save: '+res.error.message); return; }
  u.is_hr=want; renderMain();
  admAfterRender(function(){ try{admApplyFilter();}catch(e){} });
}
// One door to the manage-login edge function. Returns the reply, or null after
// telling the person in words what went wrong.
async function admLoginCall(body){
  try{
    var res=await sb.functions.invoke('manage-login',{ body:body });
    var d=res.data;
    if(res.error && !d){ try{ d=await res.error.context.json(); }catch(e){} }
    if(!d || !d.ok){ alert((d && d.error) || 'Could not reach the login service. Check the connection and try again.'); return null; }
    return d;
  }catch(e){ alert('Could not reach the login service: '+((e && e.message) || e)); return null; }
}
// 'none' | 'active' | 'removed' | null when the status could not be read
function admLoginState(email){
  if(!state.adminLogins) return null;
  var l=state.adminLogins[(email||'').toLowerCase()];
  if(!l) return 'none';
  return l.banned ? 'removed' : 'active';
}
function admLoginLine(login){
  if(adminIsLocked(login)) return '<div class="px-dhint" style="margin:6px 0 10px;">Only an Admin can change an Admin or HR person’s access.</div>';
  var st=admLoginState(login.email), ee=admEsc(login.email), txt='', btn='Set a password';
  if(st==='none'){ txt='No password yet — they can’t sign in.'; btn='Create their login'; }
  else if(st==='removed'){ txt='Login removed — they can’t sign in.'; btn='Give them a login again'; }
  else if(st==='active'){ txt='Can sign in.'; btn='Set a new password'; }
  return '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:6px 0 10px;">'
    +(txt?'<span class="px-dhint" style="margin:0;">'+txt+'</span>':'')
    +'<button class="px-mini" onclick="admPasswordOpen(\''+ee+'\')">'+btn+'</button></div>';
}
function adminRefresh(){ state.adminLoaded=false; loadAdminUsers(); }
function adminOpenSupabase(){ window.open(SUPA_USERS_URL,'_blank','noopener'); }
// flex-wrap on .adm-toggle: five chips need ~450px and a phone gives ~390, and
// without wrapping they did not shrink — they made the whole Admin PAGE wider
// than the screen. Every tab was affected (the topbar's own buttons ran off the
// right edge too), which is why it read as "the app is broken on my phone".
var ADM_CSS='.adm-wrap{max-width:1100px;margin:0 auto;padding:18px 16px 90px;}'
  // ── Overview ────────────────────────────────────────────────────────────
  // The "needs you" band is the first thing on the screen and is allowed to be
  // the loudest thing on it. Three tints, and they mean three different things:
  // amber-red = already wrong or already costing money, amber = work waiting on
  // him, green = genuinely nothing. A band with no colour at all would read as
  // decoration and get skipped, which is what the old five-pill row did.
  +'.ov-att{background:#fff;border:1px solid #EADFCF;border-left:4px solid #C9A84C;'
    +'border-radius:12px;padding:15px 18px;margin:6px 0 18px;}'
  +'.ov-att-warn{border-left-color:#B3402F;}'
  +'.ov-att-clear{border-left-color:#5C9463;}'
  +'.ov-att-h{font-size:11px;letter-spacing:.09em;text-transform:uppercase;color:#4F4535;margin-bottom:10px;}'
  +'.ov-att-h span{color:#4F4535;letter-spacing:0;}'
  +'.ov-att-none{font-size:13px;color:#4a3b2a;line-height:1.55;}'
  +'.ov-att-row{display:flex;align-items:center;gap:11px;flex-wrap:wrap;'
    +'padding:10px 0;border-top:1px solid #F4EDE2;}'
  +'.ov-att-row:first-of-type{border-top:0;padding-top:0;}'
  +'.ov-att-t{flex:1;min-width:200px;font-size:13.5px;color:#4a3b2a;line-height:1.5;}'
  +'.ov-att-t b{color:#400207;}'
  // The action is a button, not a link: it is the whole point of the row, and on
  // a phone a text link is a 14px tap target.
  +'.ov-att-b{flex:none;font-size:12px;padding:7px 13px;min-height:36px;border-radius:8px;'
    +'border:1px solid #d8cbb6;background:#fff;color:#6B1F2A;cursor:pointer;font-family:inherit;white-space:nowrap;}'
  +'.ov-att-b:hover{border-color:#6B1F2A;background:#faf5ec;}'
  +'.ov-dot{width:9px;height:9px;border-radius:50%;flex:none;display:inline-block;}'
  +'.ov-dot-warn{background:#B3402F;}'
  +'.ov-dot-note{background:#C9A84C;}'
  // Tiles: two-up on a phone, five-up on a laptop. The minimum is 150px, not the
  // 165px this first shipped with, and the 15px matters: a 390px phone leaves the
  // grid 330px, and two 165px columns plus the 11px gap need 341. It missed by
  // eleven pixels and every tile stacked. Measured, not guessed.
  +'.ov-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:11px;}'
  +'.ov-tile{text-align:left;background:#fff;border:1px solid #EADFCF;border-radius:12px;'
    +'padding:14px 15px;cursor:pointer;font-family:inherit;display:flex;flex-direction:column;gap:5px;'
    +'transition:border-color .12s,background .12s;}'
  +'.ov-tile:hover{border-color:#C9A84C;background:#fdfbf6;}'
  +'.ov-tile.flag-note{border-color:#E9D2A6;background:#FFFDF8;}'
  +'.ov-tile.flag-warn{border-color:#EFCFC5;background:#FFFCFB;}'
  // Latest activity — a glance, so it is quieter than everything above it.
  +'.ov-act{background:#fff;border:1px solid #EADFCF;border-radius:12px;padding:14px 18px 6px;margin-top:14px;}'
  +'.ov-act-h{display:flex;align-items:center;justify-content:space-between;gap:12px;'
    +'font-size:11px;letter-spacing:.09em;text-transform:uppercase;color:#4F4535;margin-bottom:4px;}'
  +'.ov-act-all{font-size:11px;letter-spacing:0;text-transform:none;padding:5px 10px;min-height:32px;'
    +'border:1px solid #e3d5c2;background:#fff;border-radius:7px;color:#6B1F2A;cursor:pointer;font-family:inherit;}'
  +'.ov-act-all:hover{border-color:#6B1F2A;background:#faf5ec;}'
  +'.ov-act-row{display:flex;justify-content:space-between;gap:12px;padding:8px 0;'
    +'border-bottom:1px solid #F4EDE2;font-size:13px;color:#4a3b2a;}'
  +'.ov-act-row:last-child{border-bottom:0;}'
  +'.ov-act-row b{color:#400207;font-weight:600;}'
  +'.ov-act-ago{color:#4F4535;white-space:nowrap;flex:none;}'
  // ── The fold-away explainer ─────────────────────────────────────────────
  // Small, quiet, and clearly a control rather than a heading — it has to be
  // ignorable, because the whole point is that it is read once.
  +'.adm-howto{margin:2px 0 14px;}'
  +'.adm-howto-b{display:inline-flex;align-items:center;gap:6px;font-family:inherit;'
    +'font-size:10.5px;letter-spacing:.08em;text-transform:uppercase;color:#4F4535;'
    +'background:none;border:0;padding:6px 2px;min-height:32px;cursor:pointer;}'
  +'.adm-howto-b:hover{color:#6B1F2A;}'
  +'.adm-howto-b i{font-style:normal;font-size:14px;display:inline-block;transition:transform .14s;}'
  +'.adm-howto-b.open i{transform:rotate(90deg);}'
  +'.adm-howto-p{font-size:12.5px;color:#6B5B4A;line-height:1.6;max-width:70ch;'
    +'background:#FBF7F1;border:1px solid #EFE6D8;border-radius:10px;padding:12px 14px;margin-top:2px;}'
  // Inside a card the control sits between the card's own title and its list,
  // both of which bring their own spacing — the page-level margin would stack
  // on top of theirs and open a gap where nothing is.
  +'.adm-card .adm-howto{margin:0;}'
  // The empty-list warning is the last thing in its card and runs full-bleed to
  // the card's edges. Without a matching bottom it ended in a hard square corner
  // against the card's rounded one, which reads as the card being clipped.
  +'.adm-card>.adm-set-warn:last-child{padding-bottom:12px;margin-bottom:-18px;border-radius:0 0 11px 11px;}'
  // ── Usage ───────────────────────────────────────────────────────────────
  +'.us-strip{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:11px;margin:6px 0 14px;}'
  +'.us-stat{background:#fff;border:1px solid #EADFCF;border-radius:12px;padding:13px 15px;'
    +'display:flex;flex-direction:column;gap:3px;}'
  +'.us-stat.flag{border-color:#E9D2A6;background:#FFFDF8;}'
  +'.us-stat b{font-family:Georgia,serif;font-size:26px;line-height:1.1;color:#400207;font-weight:normal;}'
  +'.us-stat span{font-size:12.5px;color:#4a3b2a;}'
  +'.us-stat em{font-style:normal;font-size:11.5px;color:#4F4535;}'
  +'.us-h{font-size:11px;letter-spacing:.09em;text-transform:uppercase;color:#4F4535;margin-bottom:8px;}'
  +'.us-h span{letter-spacing:0;text-transform:none;color:#4F4535;}'
  +'.us-quiet{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;'
    +'padding:9px 0;border-bottom:1px solid #F4EDE2;font-size:13px;color:#4F4535;}'
  +'.us-quiet:last-child{border-bottom:0;}'
  +'.us-quiet b{color:#2c1810;font-weight:600;margin-right:7px;}'
  +'.us-tag{font-size:10.5px;letter-spacing:.04em;text-transform:uppercase;color:#4F4535;'
    +'background:#F3EBDF;border:1px solid #E3D5C2;border-radius:10px;padding:2px 9px;white-space:nowrap;flex:none;}'
  +'.us-tag-warn{color:#875812;background:#FBF1DF;border-color:#E9D2A6;}'
  // One row per person. The figures are fixed-width columns on a laptop and fold
  // under the name on a phone rather than squeezing — the same rule the inbox
  // rows already follow.
  +'.us-row{display:flex;align-items:center;gap:10px 14px;flex-wrap:wrap;'
    +'padding:11px 0;border-bottom:1px solid #F4EDE2;}'
  +'.us-row:last-child{border-bottom:0;}'
  +'.us-who{min-width:170px;flex:1;min-width:0;}'
  +'.us-who b{display:block;font-weight:600;color:#2c1810;font-size:14.5px;}'
  +'.us-who span{display:block;font-size:11.5px;color:#4F4535;word-break:break-all;}'
  +'.us-fig{min-width:104px;flex:none;font-size:12.5px;color:#6b5a44;}'
  +'.us-fig em{display:block;font-style:normal;font-size:11px;color:#4F4535;}'
  +'.us-fig b{color:#400207;}'
  +'.us-mods{flex:2;min-width:160px;display:flex;gap:5px;flex-wrap:wrap;}'
  +'.us-mod{font-size:11px;background:#E8D9C7;color:#400207;border-radius:10px;padding:2px 9px;white-space:nowrap;}'
  +'.us-none{font-size:12px;color:#4F4535;}'
  // On a phone the name takes its own line: sharing one with the first figure
  // squeezed it to a column narrow enough to break "Francesco Guarracino" over
  // three lines and split the address mid-word. Figures then sit two-by-two and
  // the module chips run full width underneath.
  +'@media(max-width:640px){.us-who{flex:1 1 100%;}.us-fig{min-width:0;flex:1 1 46%;}.us-mods{flex:1 1 100%;}}'
  // ── Reservation reports ─────────────────────────────────────────────────
  +'.rp-row{display:flex;align-items:center;gap:8px 14px;flex-wrap:wrap;'
    +'padding:12px 0;border-bottom:1px solid #F4EDE2;}'
  +'.rp-row:last-child{border-bottom:0;}'
  +'.rp-name{flex:1 1 230px;min-width:0;}'
  +'.rp-name b{display:block;font-weight:600;color:#2c1810;font-size:14px;line-height:1.35;}'
  +'.rp-name span{display:block;font-size:11.5px;color:#4F4535;line-height:1.45;margin-top:2px;}'
  // The bar carries the comparison; the numbers beside it carry the detail.
  +'.rp-bar{flex:0 0 96px;height:7px;border-radius:4px;background:#F0E7DA;overflow:hidden;}'
  +'.rp-bar i{display:block;height:100%;background:#6B1F2A;border-radius:4px;}'
  +'.rp-figs{display:flex;gap:14px;flex:none;}'
  +'.rp-figs span{font-size:12.5px;color:#6b5a44;min-width:56px;}'
  +'.rp-figs em{display:block;font-style:normal;font-size:10.5px;letter-spacing:.04em;'
    +'text-transform:uppercase;color:#4F4535;}'
  +'.rp-figs b{color:#400207;}'
  +'.rp-whos{flex:1 1 150px;display:flex;gap:5px;flex-wrap:wrap;}'
  +'.rp-who{font-size:11px;background:#E8D9C7;color:#400207;border-radius:10px;padding:2px 9px;white-space:nowrap;}'
  // Never-run reports are shown, but quietly — they are a list to act on, not
  // a failure to shout about.
  +'.rp-dead{padding:9px 0;border-bottom:1px solid #F4EDE2;}'
  +'.rp-dead:last-child{border-bottom:0;}'
  +'.rp-dead b{font-weight:600;color:#4F4535;font-size:13.5px;}'
  +'.rp-dead span{display:block;font-size:11.5px;color:#4F4535;margin-top:2px;}'
  +'@media(max-width:640px){.rp-bar{flex:1 1 100%;order:3;}.rp-figs{order:2;gap:12px;}.rp-whos{order:4;}}'
  // ── Emails: the who-gets-what grid ──────────────────────────────────────
  // Hidden below 900px rather than made to scroll sideways: five columns in a
  // 390px viewport is a scroller nobody reads, and the per-list cards below
  // already do the whole job on a phone.
  +'.ml-gridcard{display:none;}'
  +'@media(min-width:900px){.ml-gridcard{display:block;}.ml-listonly{display:none;}}'
  +'.ml-grid{display:grid;gap:1px;background:#F0E7DA;border:1px solid #F0E7DA;border-radius:10px;overflow:hidden;}'
  +'.ml-cnr{background:#fff;}'
  +'.ml-head{background:#FBF7F0;padding:9px 8px;text-align:center;display:flex;flex-direction:column;gap:3px;justify-content:flex-end;}'
  +'.ml-head-t{font-size:11px;color:#6b5a44;line-height:1.3;}'
  +'.ml-head-n{font-size:10.5px;letter-spacing:.05em;text-transform:uppercase;color:#4F4535;}'
  // A column with nobody on it is the failure this screen exists to catch, so
  // the header says so before you read a single row.
  +'.ml-head.empty{background:#FBEDE9;}'
  +'.ml-head.empty .ml-head-n{color:#8A2A12;font-weight:700;}'
  +'.ml-who{background:#fff;padding:9px 11px;display:flex;flex-direction:column;gap:2px;justify-content:center;}'
  +'.ml-who b{font-size:13px;font-weight:600;color:#2c1810;}'
  +'.ml-only{font-size:10px;letter-spacing:.04em;text-transform:uppercase;color:#4F4535;}'
  // The cell is the control. 38px keeps a finger-sized target even though this
  // grid only ever shows on a laptop.
  +'.ml-cell{background:#fff;border:0;min-height:38px;cursor:pointer;font-family:inherit;'
    +'font-size:14px;color:#fff;padding:0;transition:background .12s;}'
  +'.ml-cell:hover{background:#FAF5EC;}'
  +'.ml-cell.on{background:#6B1F2A;}'
  +'.ml-cell.on:hover{background:#8a2b38;}'
  +'.ml-cell:focus-visible{outline:2px solid #C9A84C;outline-offset:-2px;}'
  // ── People → the access panel ───────────────────────────────────────────
  +'.px-sum{font-size:12.5px;color:#6b5a44;margin:-2px 0 10px;display:flex;align-items:center;gap:7px;flex-wrap:wrap;}'
  +'.px-sum b{color:#400207;font-weight:700;}'
  +'.px-sum-sep{color:#cdbca4;}'
  +'.px-sum-adm{font-size:10.5px;letter-spacing:.05em;text-transform:uppercase;'
    +'background:#6B1F2A;color:#fff;border-radius:10px;padding:2px 9px;}'
  // Two fixed columns, so a module is in the same place on every person's
  // panel. The pill row it replaces reflowed with the name length.
  +'.px-accgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(178px,1fr));gap:6px;}'
  +'.px-acc{display:flex;align-items:center;gap:9px;text-align:left;font-family:inherit;'
    +'font-size:12.5px;color:#6b5a44;background:#fff;border:1px solid #e0d4bf;border-radius:8px;'
    +'padding:8px 11px;min-height:38px;cursor:pointer;transition:border-color .12s,background .12s;}'
  +'.px-acc:hover{border-color:#6B1F2A;}'
  +'.px-acc i{font-style:normal;flex:none;width:17px;height:17px;border-radius:5px;'
    +'border:1px solid #d8cbb6;background:#fff;color:#fff;font-size:11px;line-height:15px;text-align:center;}'
  +'.px-acc.on{background:#FBF7F1;border-color:#6B1F2A;color:#400207;font-weight:600;}'
  +'.px-acc.on i{background:#6B1F2A;border-color:#6B1F2A;}'
  +'.px-pow{display:flex;align-items:flex-start;gap:10px;width:100%;text-align:left;font-family:inherit;'
    +'background:#fff;border:1px solid #e0d4bf;border-radius:9px;padding:10px 12px;margin-bottom:6px;cursor:pointer;}'
  +'.px-pow:hover{border-color:#6B1F2A;}'
  +'.px-pow i{font-style:normal;flex:none;width:17px;height:17px;border-radius:5px;margin-top:1px;'
    +'border:1px solid #d8cbb6;background:#fff;color:#fff;font-size:11px;line-height:15px;text-align:center;}'
  +'.px-pow>span{flex:1;min-width:0;}'
  +'.px-pow b{display:block;font-size:13px;color:#2c1810;font-weight:600;}'
  +'.px-pow em{display:block;font-style:normal;font-size:11.5px;color:#4F4535;line-height:1.45;margin-top:2px;}'
  // The state is spelled out, not left to the tick alone — the disabled-button
  // lesson: never make someone infer a state from styling.
  +'.px-pow-st{flex:none;font-size:10.5px;letter-spacing:.05em;text-transform:uppercase;color:#4F4535;}'
  +'.px-pow.on{background:#FBF7F1;border-color:#6B1F2A;}'
  +'.px-pow.on i{background:#6B1F2A;border-color:#6B1F2A;}'
  +'.px-pow.on .px-pow-st{color:#6B1F2A;font-weight:700;}'
  +'.px-danger{display:flex;gap:8px;flex-wrap:wrap;margin-top:16px;padding-top:14px;border-top:1px solid #F0E7DA;}'
  +'.ov-tile-n{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#4F4535;'
    +'display:flex;align-items:center;gap:7px;}'
  +'.ov-tile-n .ov-dot{width:7px;height:7px;}'
  // Georgia for the number: the rest of Admin already uses it for headings, and a
  // figure this size in the body face reads as a form field rather than a fact.
  +'.ov-tile-big{font-family:Georgia,serif;font-size:27px;line-height:1.1;color:#400207;}'
  +'.ov-tile-big em{font-style:normal;font-family:inherit;font-size:12.5px;color:#4F4535;}'
  +'.ov-tile-sub{font-size:12px;color:#4F4535;line-height:1.45;}'
  // The nav chip's own marker, so "something is waiting in Emails" is visible
  // from any section without opening it.
  +'.adm-tabdot{width:6px;height:6px;border-radius:50%;background:#C9A84C;display:inline-block;margin-left:7px;vertical-align:middle;}'
  +'.adm-toggle button.on .adm-tabdot{background:#E8D9C7;}'
  // ── Inbox rows on a phone ──
  // On a laptop a message is one line: kind, what they wrote, who, which app,
  // where it has got to. On a phone those fixed columns cannot all fit, and as
  // fixed columns they did not give way — they pushed the row off the screen and
  // took the sender, the state and the photo marker with them.
  // Below 640px the same row becomes two lines: their words, then everything
  // about them underneath. Nothing is dropped; it is folded.
  +'.fbi-row{display:flex;align-items:center;gap:11px;flex:1;min-width:0;text-align:left;background:transparent;border:0;padding:11px 14px;cursor:pointer;font-family:inherit;}'
  +'.fbi-row .fbi-body{flex:1;min-width:0;font-size:13.5px;color:#4a3b2a;line-height:1.4;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}'
  +'.fbi-row .fbi-meta{display:flex;align-items:center;gap:10px;flex:none;}'
  +'@media(max-width:640px){'
  +  '.fbi-row{flex-wrap:wrap;align-items:flex-start;gap:8px 10px;}'
  +  '.fbi-row .fbi-bar{align-self:stretch;}'
  +  '.fbi-row .fbi-body{flex:1 1 100%;white-space:normal;overflow:visible;'
  +    'display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;}'
  +  '.fbi-row .fbi-meta{flex:1 1 100%;flex-wrap:wrap;justify-content:flex-start;font-size:11.5px;}'
  +  '.fbi-row .fbi-chev{display:none;}'   /* the whole row is the tap target */
  +'}'
  // ── Settings tab ────────────────────────────────────────────────────────
  // One card per switch, the explanation carrying more weight than the
  // control: an admin turning something on for the whole house should be able
  // to read what it does without leaving the row.
  +'.adm-card{background:#fff;border:1px solid #EADFCF;border-radius:12px;padding:18px 20px;margin-bottom:14px;}'
  +'.adm-set-row{display:flex;align-items:flex-start;gap:18px;}'
  +'.adm-set-txt{flex:1;min-width:0;}'
  +'.adm-set-t{font-weight:700;font-size:15px;color:#400207;margin-bottom:5px;}'
  +'.adm-set-d{font-size:12.5px;color:#6B5B4A;line-height:1.55;}'
  +'.adm-set-note{font-size:11.5px;color:#4F4535;margin-top:12px;padding-top:11px;border-top:1px solid #F0E7DA;line-height:1.5;}'
  +'.adm-set-note code{background:#F5F0E8;padding:1px 5px;border-radius:4px;font-size:11px;}'
  +'.adm-set-off{font-size:11px;font-weight:600;color:#875812;background:#FBF1DF;border:1px solid #E9D2A6;'
    +'border-radius:5px;padding:4px 9px;white-space:nowrap;flex:none;}'
  // A dropdown rather than a switch: this setting has five sensible positions,
  // not two. Sized to the touch target the rest of Admin uses on a phone.
  +'.adm-set-sel{flex:none;font:inherit;font-size:13px;color:#400207;background:#FFF;'
    +'border:1px solid #E0D3C2;border-radius:7px;padding:8px 10px;min-height:38px;cursor:pointer;}'
  +'.adm-set-sel:focus{outline:2px solid #96343D;outline-offset:1px;}'
  // The cost line turns to a warning when the chosen gap would overrun the
  // monthly allowance - the number alone would not read as a problem.
  +'.adm-set-warn{color:#8A2A12;background:#FBEDE9;border-top-color:#EFCFC5;'
    +'margin-left:-18px;margin-right:-18px;padding:11px 18px 0;}'
  // Admin > Emails: one row per recipient. Wraps to two lines on a phone rather
  // than squeezing the address, and the Remove button keeps a finger-sized tap
  // target on every screen - the 8px-arrow lesson from the schedule reorder.
  +'.adm-mail-list{margin-top:12px;border-top:1px solid #F0E7DA;}'
  +'.adm-mail-row{display:flex;align-items:center;gap:12px;flex-wrap:wrap;'
    +'padding:10px 0;border-bottom:1px solid #F0E7DA;}'
  +'.adm-mail-who{flex:1 1 240px;min-width:0;font-size:13.5px;color:#3A2A1E;line-height:1.45;}'
  +'.adm-mail-em{display:block;font-size:12px;color:#4F4535;word-break:break-all;}'
  +'.adm-mail-tag{display:inline-block;margin-top:3px;font-size:10.5px;letter-spacing:.4px;'
    +'text-transform:uppercase;color:#6B5A46;background:#F3EBDF;border:1px solid #E3D5C2;'
    +'border-radius:10px;padding:1px 8px;}'
  +'.adm-mail-row .px-mini{flex:none;min-height:34px;}'
  // A real switch, not a checkbox: this is a house-wide on/off and it should
  // read as one across the room.
  +'.adm-switch{position:relative;display:inline-block;width:46px;height:26px;flex:none;cursor:pointer;}'
  +'.adm-switch input{position:absolute;opacity:0;width:0;height:0;}'
  +'.adm-switch span{position:absolute;inset:0;background:#D8CDBC;border-radius:26px;transition:background .18s;}'
  +'.adm-switch span:before{content:"";position:absolute;height:20px;width:20px;left:3px;top:3px;'
    +'background:#fff;border-radius:50%;transition:transform .18s;}'
  +'.adm-switch input:checked+span{background:#400207;}'
  +'.adm-switch input:checked+span:before{transform:translateX(20px);}'
  +'.adm-switch input:focus-visible+span{outline:2px solid #400207;outline-offset:2px;}'
  // Feedback: the list and the open item sit side by side once there is room
  // for both. On a phone the panel simply follows the list.
  //
  // minmax(0,1fr), NOT 1fr. "1fr" means minmax(AUTO,1fr), and that auto minimum
  // is the column's min-content — so one unshrinkable row sets the floor for the
  // whole column. Andrea's note ("Assuming Valentina is teh only one handling…")
  // is previewed with white-space:nowrap, which made the list demand 913px and
  // crushed the panel to a 139px strip showing nothing but its own scrollbar.
  // minmax(0,…) lets the column shrink, and the ellipsis does its job.
  +'@media(min-width:900px){.fb-split{grid-template-columns:minmax(0,1fr) minmax(0,1fr) !important;}}'
  // Same trap one level down: a grid/flex child will not shrink past its content
  // unless it is told it may.
  +'.fb-split>*{min-width:0;}'
  +'.adm-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:6px;}'
  +'.adm-head h2{font-family:Georgia,serif;color:#400207;margin:0;font-size:22px;}'
  // On a phone the title and its buttons cannot share a line. As a single
  // space-between row the four People buttons wrapped AROUND the heading —
  // "Refresh / Paste codes" above it, "+ Add login" beside it, "+ Add person"
  // below — which read as broken rather than tight. Stacking gives the title its
  // own line and the buttons a row of their own that wraps predictably.
  +'@media(max-width:640px){'
  +  '.adm-head{flex-direction:column;align-items:stretch;gap:10px;}'
  +  '.adm-head>div{flex-wrap:wrap;}'
  +'}'
  +'.adm-note{font-size:13px;color:#6b5a44;line-height:1.5;margin:6px 0 14px;}'
  +'.adm-add{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px;}'
  +'.adm-add input{flex:1;min-width:160px;padding:9px 11px;border:1px solid #d8cbb6;border-radius:8px;font-size:14px;}'
  +'.adm-row{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;padding:12px 0;border-bottom:1px solid #e8ddc9;}'
  +'.adm-who b{display:block;color:#2c1810;font-size:15px;}.adm-who span{font-size:12px;color:#4F4535;}'
  +'.adm-ticks{display:flex;gap:14px;flex-wrap:wrap;}'
  +'.adm-tick{font-size:13px;color:#4a3b2a;display:flex;align-items:center;gap:5px;cursor:pointer;white-space:nowrap;}'
  +'.adm-tick.adm-admin{color:#8a1f2a;font-weight:bold;}'
  +'.adm-sep{flex-basis:100%;height:0;}'
  +'.adm-emails-lbl{font-size:12px;color:#4F4535;text-transform:uppercase;letter-spacing:.04em;align-self:center;}'
  +'.adm-tick.adm-notif{color:#2d6a4f;}'
  +'.adm-del{margin-left:10px;font-size:11px;color:#AB3D2D;background:none;border:1px solid #e3c9c4;border-radius:6px;padding:2px 8px;cursor:pointer;}'
  +'.adm-del:hover{background:#f7ecea;}'
  +'.adm-toggle{display:flex;flex-wrap:wrap;gap:6px;margin:2px 0 16px;}'
  +'.adm-toggle button{font-size:13px;padding:7px 15px;border:1px solid #d8cbb6;background:#fff;border-radius:20px;cursor:pointer;color:#6b5a44;}'
  +'.adm-toggle button.on{background:#400207;color:#fff;border-color:#400207;}'
  +'.ppl-sum{font-size:13px;color:#6b5a44;line-height:1.5;margin:2px 0 6px;}'
  +'.ppl-grp{margin:18px 0 2px;font-family:Georgia,serif;color:#400207;font-size:16px;font-weight:bold;border-bottom:1px solid #e8ddc9;padding-bottom:5px;}'
  +'.ppl-grp span{color:#4F4535;font-weight:normal;font-size:12.5px;}'
  +'.ppl-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:8px 2px;border-bottom:1px solid #f1e9da;}'
  +'.ppl-name{font-weight:bold;color:#2c1810;font-size:14px;min-width:160px;}'
  +'.ppl-code{font-size:12px;color:#6b5a44;font-family:ui-monospace,Menlo,monospace;min-width:60px;}'
  +'.ppl-role{font-size:12.5px;color:#6b5a44;flex:1;min-width:120px;}'
  +'.ppl-badge{font-size:10.5px;padding:2px 8px;border-radius:10px;white-space:nowrap;}'
  +'.ppl-login{background:#eadfcd;color:#6b4a2e;}.ppl-admin{background:#6B1F2A;color:#fff;}'
  +'.ppl-empty{color:#4F4535;font-size:13px;padding:14px 2px;}'
  +'.ppl-tools{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:10px 0 10px;}'
  +'.ppl-search{flex:1;min-width:180px;padding:10px 13px;border:1px solid #d8cbb6;border-radius:9px;font-size:14px;background:#fff;}'
  +'.ppl-search:focus{outline:none;border-color:#6B1F2A;}'
  +'.ppl-chips{display:flex;gap:7px;flex-wrap:wrap;margin-bottom:8px;}'
  +'.ppl-chip{font-size:12.5px;padding:6px 13px;border-radius:16px;border:1px solid #d8cbb6;background:#fff;color:#6b5a44;cursor:pointer;white-space:nowrap;}'
  +'.ppl-chip.on{background:#6B1F2A;color:#fff;border-color:#6B1F2A;}'
  +'.ppl-listhead{font-size:11.5px;color:#4F4535;text-transform:uppercase;letter-spacing:.05em;margin:6px 2px 2px;}'
  +'.ppl-row{display:flex;align-items:center;gap:8px 12px;flex-wrap:wrap;padding:10px 4px;border-bottom:1px solid #f1e9da;}'
  +'.ppl-row:hover{background:#faf5ec;}'
  +'.ppl-name{font-weight:600;color:#2c1810;font-size:14.5px;flex:1;min-width:140px;}'
  +'.ppl-code{font-size:12px;color:#6b5a44;font-family:ui-monospace,Menlo,monospace;min-width:62px;}'
  +'.ppl-code.miss{color:#AB3D2D;}'
  +'.ppl-role{font-size:12.5px;color:#6b5a44;min-width:110px;flex:1;}'
  +'.ppl-where{font-size:10.5px;color:#4F4535;background:#f0e8da;padding:2px 8px;border-radius:9px;white-space:nowrap;}'
  +'.ppl-act{display:flex;gap:6px;margin-left:auto;}'
  +'.ppl-edit,.ppl-del{font-size:11.5px;padding:4px 10px;border-radius:7px;cursor:pointer;border:1px solid #d8cbb6;background:#fff;color:#5a4a36;}'
  +'.ppl-edit:hover{border-color:#6B1F2A;color:#6B1F2A;}'
  +'.ppl-del{border-color:#e3c9c4;color:#AB3D2D;}.ppl-del:hover{background:#f7ecea;}'
  +'.pm-ovl{position:fixed;inset:0;background:rgba(40,2,7,.45);z-index:100000;display:flex;align-items:center;justify-content:center;padding:16px;}'
  +'.pm-box{background:#fff;border-radius:14px;max-width:440px;width:100%;padding:22px 22px 18px;box-shadow:0 14px 50px rgba(40,2,7,.3);max-height:90vh;overflow:auto;}'
  +'.pm-box h3{font-family:Georgia,serif;color:#6B1F2A;margin:0 0 8px;font-size:20px;}'
  +'.pm-field{margin:12px 0;}'
  +'.pm-field label{display:block;font-size:11.5px;color:#4F4535;text-transform:uppercase;letter-spacing:.04em;margin-bottom:5px;}'
  +'.pm-field input,.pm-field select{width:100%;padding:10px 12px;border:1px solid #d8cbb6;border-radius:9px;font-size:15px;box-sizing:border-box;background:#fff;}'
  +'.pm-field input:focus,.pm-field select:focus{outline:none;border-color:#6B1F2A;}'
  +'.pm-hint{font-size:12px;color:#4F4535;line-height:1.5;margin-top:4px;}'
  +'.pm-actions{display:flex;gap:8px;justify-content:flex-end;margin-top:18px;}'
  /* control-centre grid (frame with space, not boxes) */
  +'.px-bar{margin:10px 0 8px;}'
  +'.px-bulk{display:flex;align-items:center;gap:8px;flex-wrap:wrap;background:#f3ead8;border-radius:11px;padding:9px 13px;margin:4px 0 12px;font-size:13px;color:#5a4a36;}'
  +'.px-bulk b{color:#6B1F2A;}'
  +'.px-mini{font-size:11.5px;padding:5px 11px;border-radius:7px;border:1px solid #d8cbb6;background:#fff;color:#5a4a36;cursor:pointer;margin-right:6px;}'
  +'.px-mini:hover{border-color:#6B1F2A;color:#6B1F2A;}'
  +'.px-mini-red{border-color:#e3c9c4;color:#AB3D2D;}.px-mini-red:hover{background:#f7ecea;}'
  +'.px-tablewrap{overflow-x:auto;margin-top:4px;}'
  +'.px-tbl{width:100%;border-collapse:collapse;font-size:13.5px;}'
  +'.px-tbl th{position:sticky;top:0;background:#fbf7f0;text-align:left;font-weight:600;font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:#4F4535;padding:9px 10px;cursor:pointer;border-bottom:1px solid #e8ddc9;white-space:nowrap;user-select:none;z-index:2;}'
  +'.px-tbl th.sorted{color:#6B1F2A;}'
  +'.px-tbl th.px-selcol{cursor:default;}'
  +'.px-tbl td{padding:7px 10px;border-bottom:1px solid #f1e9da;vertical-align:middle;}'
  +'.px-selcol{width:34px;text-align:center;}'
  +'.px-row:hover{background:#faf6ee;}'
  +'.px-row.sel{background:#f3ead8;}'
  +'.px-cell{display:block;min-height:20px;border-radius:6px;padding:3px 6px;margin:-3px -6px;cursor:text;outline:none;color:#5a4a36;}'
  +'.px-cell:focus{box-shadow:inset 0 0 0 2px #C9A84C;background:#fff;}'
  +'.px-cell[data-col="name"]{font-weight:600;color:#2c1810;}'
  +'.px-cell.miss{color:#AB3D2D;}'
  +'.px-input{width:100%;box-sizing:border-box;border:1px solid #C9A84C;border-radius:6px;padding:3px 6px;font:inherit;color:#2c1810;}'
  +'.px-input:focus{outline:none;}'
  +'.px-where{font-size:10.5px;color:#4F4535;background:#f0e8da;padding:2px 8px;border-radius:9px;white-space:nowrap;}'
  +'.px-badge{font-size:10px;padding:1px 7px;border-radius:9px;margin-left:6px;white-space:nowrap;}'
  +'.px-login{background:#eadfcd;color:#6b4a2e;}.px-admin{background:#6B1F2A;color:#fff;}'
  +'.px-chev{background:none;border:none;cursor:pointer;color:#4F4535;font-size:14px;padding:3px 7px;display:inline-block;transition:transform .12s,color .12s;}'
  +'.px-chev:hover{color:#6B1F2A;}'
  +'.px-chev.open{color:#6B1F2A;transform:rotate(90deg);}'
  +'.px-detail{background:#faf6ef;border-left:3px solid #C9A84C;padding:13px 15px;margin:3px 0;border-radius:0 9px 9px 0;}'
  +'.px-dsec{margin-bottom:11px;}.px-dsec:last-child{margin-bottom:0;}'
  +'.px-dlbl{font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:#4F4535;margin-bottom:6px;}'
  +'.px-dhint{font-size:12.5px;color:#4F4535;margin-bottom:8px;line-height:1.5;}'
  +'.px-toast{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);background:#400207;color:#fff;padding:10px 18px;border-radius:11px;font-size:13px;z-index:100002;box-shadow:0 8px 30px rgba(40,2,7,.35);}'
  /* responsive control centre: cards on phone (A) → list+detail on wide (B) */
  +'.px2-flex{display:flex;gap:16px;align-items:flex-start;}'
  +'.px2-list{width:300px;flex:none;border:0.5px solid #e8ddc9;border-radius:12px;overflow:hidden;max-height:74vh;overflow-y:auto;}'
  +'.px2-grp{font-size:10px;text-transform:uppercase;letter-spacing:.06em;color:#4F4535;padding:8px 12px 4px;background:#fbf7f0;border-bottom:0.5px solid #f3ecdd;}'
  +'.px2-detailwrap{flex:1;min-width:0;}'
  +'.px2-row{width:100%;text-align:left;display:flex;align-items:center;gap:9px;padding:10px 11px;background:#fff;border:none;border-bottom:0.5px solid #f3ecdd;cursor:pointer;}'
  +'.px2-row:hover{background:#faf6ee;}'
  +'.px2-row.on{background:#f3ead8;}'
  +'.px2-rowtxt{min-width:0;flex:1;overflow:hidden;}'
  +'.px2-row .nm{font-size:13px;font-weight:600;color:#2c1810;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}'
  +'.px2-row .rl{font-size:11.5px;color:#4F4535;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}'
  +'.px-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;}'
  +'.px-card{text-align:left;background:#fff;border:0.5px solid #ece2d0;border-radius:12px;padding:12px;cursor:pointer;display:flex;flex-direction:column;gap:6px;}'
  +'.px-card:hover{border-color:#C9A84C;background:#fdfbf6;}'
  +'.px-card .nm{font-size:14px;font-weight:600;color:#2c1810;}'
  +'.px-card .rl{font-size:12px;color:#4F4535;}'
  +'.px-av{width:34px;height:34px;border-radius:50%;background:#E8D9C7;color:#6B1F2A;display:inline-flex;align-items:center;justify-content:center;font-size:12px;font-weight:600;flex:none;}'
  +'.px-av.lg{width:48px;height:48px;font-size:16px;}'
  +'.px-av.sm{width:28px;height:28px;font-size:11px;}'
  +'.px-rb{display:flex;flex-wrap:wrap;gap:4px;align-items:center;}'
  +'.px-rb .px-badge{margin-left:0;}'
  +'.px-sig{background:#C9A84C;color:#400207;}'
  +'.px-nc{background:#fbe9e6;color:#AB3D2D;}'
  +'.px-off{background:#eee7d8;color:#4F4535;}'
  +'.px-venue{font-size:10.5px;color:#4F4535;background:#f0e8da;padding:2px 8px;border-radius:9px;white-space:nowrap;}'
  +'.px-back{background:none;border:none;color:#6B1F2A;font-size:14px;cursor:pointer;padding:6px 0;margin-bottom:6px;}'
  +'.px-dempty{color:#4F4535;font-size:13px;padding:30px 14px;text-align:center;border:0.5px dashed #e0d4bf;border-radius:12px;}'
  +'.px-panel{background:#fff;border:0.5px solid #e8ddc9;border-radius:12px;padding:16px 18px;}'
  +'.px-phead{display:flex;gap:13px;align-items:center;margin-bottom:14px;}'
  +'.px-pname{font-size:18px;font-weight:600;color:#2c1810;font-family:Georgia,serif;}'
  +'.px-prole{font-size:12.5px;color:#4F4535;margin:3px 0 5px;}'
  +'.px-flds{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;}'
  +'.px-fld label{display:block;font-size:10.5px;text-transform:uppercase;letter-spacing:.04em;color:#4F4535;margin-bottom:5px;}'
  +'.px-fld input{width:100%;box-sizing:border-box;border:1px solid #d8cbb6;border-radius:8px;padding:9px 11px;font-size:14px;color:#2c1810;background:#fff;}'
  +'.px-fld input:focus{outline:none;border-color:#6B1F2A;}'
  +'.px-fld .ro{padding:9px 0;color:#4F4535;font-size:14px;}'
  +'.px-psec{margin-top:15px;}'
  +'.px-pslbl{font-size:10.5px;text-transform:uppercase;letter-spacing:.04em;color:#4F4535;margin-bottom:8px;}'
  +'.px-pill{font-size:12.5px;padding:7px 12px;border-radius:8px;border:1px solid #e0d4bf;background:#fff;color:#4F4535;cursor:pointer;margin:0 6px 6px 0;display:inline-block;}'
  +'.px-pill.on{background:#6B1F2A;color:#fff;border-color:#6B1F2A;}'
  +'.px-prm{font-size:12.5px;padding:7px 12px;border-radius:8px;border:1px solid #e9c7c2;background:#fff;color:#AB3D2D;cursor:pointer;}'
  +'.px-dhint{font-size:12.5px;color:#4F4535;margin-bottom:8px;line-height:1.5;}';

function admNorm(s){ return String(s==null?'':s).trim().toLowerCase(); }
// Build ONE unified people list from kitchen staff + FOH staff + office logins.
// Each entry: {src:'kitchen'|'foh'|'office', id, name, emp_id, role, where, section, login}.
// Used by the render, the search/filter, the emp_id collision check, and edit lookups.
function admBuildPeople(){
  var users=state.adminUsers||[];
  var byName={}; users.forEach(function(u){ if(u.name) byName[admNorm(u.name)]=u; });
  var matched={};
  // Link a staff record to its login by name. Staff names are sometimes first-name-only
  // ("Jad") while logins use the full name ("Jad Ballout"), so also match a leading-word prefix.
  function match(nm){ var s=admNorm(nm); if(!s) return null; if(byName[s]) return byName[s]; for(var k in byName){ if(k.indexOf(s+' ')===0) return byName[k]; } return null; }
  var out=[];
  (state.adminKitchen||[]).forEach(function(p){ var lg=match(p.name); if(lg) matched[lg.email]=true;
    out.push({src:'kitchen',id:p.id,name:p.name||'',emp_id:p.emp_id?String(p.emp_id):'',role:p.designation||'',section:p.station_key||'',where:'Kitchen',login:lg,in_schedule:p.in_schedule!==false}); });
  (state.adminFoh||[]).forEach(function(p){ var lg=match(p.name); if(lg) matched[lg.email]=true;
    out.push({src:'foh',id:p.id,name:p.name||'',emp_id:p.emp_id?String(p.emp_id):'',role:p.role||'',section:p.section||'',where:'FOH',login:lg,in_schedule:p.in_schedule!==false}); });
  users.filter(function(u){ return !matched[u.email]; }).forEach(function(u){
    out.push({src:'office',id:u.email,name:u.name||u.email,emp_id:'',role:u.title||'',section:'',where:'Office',email:u.email,login:u}); });
  return out;
}
// ── search + filter ──
function admSetWhere(w){ state.adminWhere=w; renderMain(); admAfterRender(function(){ try{admApplyFilter();}catch(e){} }); }
// Text search runs at the DOM level so typing keeps focus and never triggers a
// full re-render. The Where chips filter at render time (admGrid) so sort + count stay correct.
function admApplyFilter(){
  var inp=document.getElementById('ppl-search');
  if(inp) state.adminQuery=inp.value;
  var q=admNorm(inp?inp.value:(state.adminQuery||''));
  var items=document.querySelectorAll('#px-people .px-person'); var vis=0;
  for(var i=0;i<items.length;i++){ var r=items[i];
    var hay=r.getAttribute('data-hay')||'';
    var show=!q||hay.indexOf(q)!==-1; r.style.display=show?'':'none';
    if(show) vis++;
  }
  var c=document.getElementById('ppl-count'); if(c) c.textContent=vis+' shown';
}
// ── add / remove people + shared modal helpers (writes back to foh_staff via sb, kitchen staff via sbKitchen) ──
function admVal(id){ var e=document.getElementById(id); return e?(e.value||''):''; }
function admModalClose(){ var o=document.getElementById('pm-ovl'); if(o) o.remove(); }
function admModalOpen(title,body,actions){
  admModalClose();
  var o=document.createElement('div'); o.id='pm-ovl'; o.className='pm-ovl';
  o.onclick=function(e){ if(e.target===o) admModalClose(); };
  o.innerHTML='<div class="pm-box"><h3>'+admEsc(title)+'</h3>'+body+'<div class="pm-actions">'+actions+'</div></div>';
  document.body.appendChild(o);
  var f=o.querySelector('input,select'); if(f){ try{ f.focus(); }catch(e){} }
}
function admFieldText(id,label,val,hint){ return '<div class="pm-field"><label>'+admEsc(label)+'</label><input id="'+id+'" type="text" value="'+admEsc(val||'')+'">'+(hint?'<div class="pm-hint">'+hint+'</div>':'')+'</div>'; }
function admFieldSelect(id,label,opts){ return '<div class="pm-field"><label>'+admEsc(label)+'</label><select id="'+id+'">'+opts.map(function(o){ return '<option value="'+admEsc(o[0])+'">'+admEsc(o[1])+'</option>'; }).join('')+'</select></div>'; }
function admStaffRec(src,id){ var arr=src==='foh'?(state.adminFoh||[]):(state.adminKitchen||[]); return arr.find(function(p){ return String(p.id)===String(id); }); }
// returns the person already using a code (other than the one being edited), or null
function admCodeClash(code,src,id){
  if(!code) return null;
  return admBuildPeople().find(function(p){ return p.emp_id && admNorm(p.emp_id)===admNorm(code) && !(p.src===src && String(p.id)===String(id)); });
}
function admAddOpen(){
  admModalOpen('Add person',
    admFieldSelect('pm-where','Where do they work',[['foh','FOH (floor)'],['kitchen','Kitchen']])
    +admFieldText('pm-name','Full name','')
    +admFieldText('pm-code','Employee ID','','Optional — leave blank if they don’t have one yet.')
    +admFieldText('pm-role','Role','')
    +admFieldText('pm-section','Section / station','','e.g. Bar, Waiter, pasta, pass — optional.'),
    '<button class="btn btn-sm" onclick="admModalClose()">Cancel</button><button id="pm-save" class="btn btn-gold" onclick="admAddSave()">Add person</button>');
}
async function admAddSave(){
  var where=admVal('pm-where'), name=admVal('pm-name').trim(), code=admVal('pm-code').trim(), role=admVal('pm-role').trim(), section=admVal('pm-section').trim();
  if(!name){ alert('Name can’t be empty.'); return; }
  var clash=admCodeClash(code,null,null);
  if(clash){ alert('Employee ID '+code+' already belongs to '+clash.name+' ('+clash.where+'). Use a different code or leave it blank.'); return; }
  var btn=document.getElementById('pm-save'); if(btn){ btn.disabled=true; btn.textContent='Adding…'; }
  var client,table,payload;
  if(where==='foh'){ client=sb; table='foh_staff'; payload={name:name,emp_id:code||null,role:role,section:section||'Unassigned',active:true}; }
  else { client=sbKitchen; table='staff'; payload={name:name,emp_id:code||null,designation:role,station_key:section||'main',active:true}; }
  var res=await client.from(table).insert(payload);
  if(res.error){ alert('Could not add: '+res.error.message); if(btn){ btn.disabled=false; btn.textContent='Add person'; } return; }
  admModalClose(); adminRefresh();
}
async function admRemove(src,id){
  var rec=admStaffRec(src,id); if(!rec) return;
  if(!confirm('Remove '+(rec.name||'this person')+' from the '+(src==='kitchen'?'Kitchen':'FOH')+' staff list?\n\nThey stop appearing in rosters and lists. Their past records are kept, and you can re-add them later.')) return;
  var client=src==='foh'?sb:sbKitchen, table=src==='foh'?'foh_staff':'staff';
  var res=await client.from(table).update({active:false}).eq('id',id);
  if(res.error){ alert('Could not remove: '+res.error.message); return; }
  // "They stop appearing in rosters" has to be true. The FOH schedule keeps
  // anyone still holding a roster row in the week being drawn, so deactivating
  // alone leaves them standing on every week they were already booked into —
  // the defect Jins Thomas reported on 12 Sep 2026. Clear the days in FRONT of
  // them; past days are the record of hours worked and are never touched.
  // (Kitchen's grid filters on active, so its list needs no equivalent.)
  if(src==='foh'){
    var today=(typeof fohSchedTodayStr==='function') ? fohSchedTodayStr() : new Date().toISOString().slice(0,10);
    var fr=await fohRosterDelete({ids:[id],after:today});
    if(fr.error){ console.error('Leaver future-roster clear error:',fr.error); alert((rec.name||'They')+' was removed from the staff list, but their upcoming rostered days could NOT be cleared:\n'+fr.error.message+'\n\nThey will still show on those weeks — remove them from the schedule screen instead.'); }
  }
  adminRefresh();
}

/* ===================================================================
   ADMIN → OVERVIEW — the screen Admin now opens on.
   ------------------------------------------------------------------
   Admin used to open on People: a 25-row list, with the four other
   sections behind identical unlabelled pills. Everything was reachable
   and nothing was VISIBLE — to find out whether an email list had been
   emptied, or whether the team were waiting on something, you had to
   open all five and read them.

   So this screen answers one question before any other: is anything
   waiting on me? Two parts, in this order.

     1. What needs you. Only rows that are genuinely actionable, each one
        a tap to the exact place that fixes it. If nothing is wrong the
        band says so in a sentence — an empty list would read as broken.
     2. The five sections, each carrying its own headline number, so the
        state of the whole app is legible without opening anything.

   The counts come from the SAME functions the sections themselves use
   (admBuildPeople, admFbBuild, admNotifyList) — never a second sum, so
   this screen and the section it points at can never disagree.
   =================================================================== */

// How long a login may go unused before it is worth mentioning. A month is
// deliberately generous: this is "nobody is using what you gave them", not
// an attendance check, and a fortnight would fire on anyone who took leave.
var ADM_STALE_DAYS = 30;

function admDaysSince(ts){
  if(!ts) return null;
  var d=new Date(ts); if(isNaN(d)) return null;
  return Math.floor((Date.now()-d.getTime())/86400000);
}
// Someone who can actually sign in. A receive-only row (no modules, not an
// admin) holds notify ticks and nothing else, so counting it as an unused
// login would report HR as a problem every single day.
function admCanSignIn(u){ return !!u && (((u.modules||[]).length>0) || !!u.is_admin); }

// ── what needs him ──────────────────────────────────────────────────────
// Each item: {sev:'warn'|'note', text, cta, go}. 'warn' is something that is
// already wrong or already costing money; 'note' is work waiting on him.
// Anything whose data has not loaded yet is simply OMITTED rather than
// reported as zero — "nothing is waiting" must never be a loading state.
function admAttention(){
  var out=[];

  // People without an employee ID cannot sign a checklist or a closing report,
  // and cannot be matched to an attendance punch — so this is a real block.
  var people=admBuildPeople();
  var noCode=people.filter(function(p){ return !p.emp_id && p.src!=='office'; });
  if(noCode.length) out.push({ sev:'warn', go:'people',
    text:'<b>'+noCode.length+'</b> '+(noCode.length===1?'person has':'people have')+' no employee ID &mdash; '
       + (noCode.length===1?'they cannot':'they cannot')+' sign a checklist or be matched to a clock-in.',
    cta:'Show them' , act:'admGoMissingCode()'});

  // An empty notify list does NOT stop the email — it silently falls back to a
  // list written in code, which is the whole reason this screen exists.
  var empty=ADMIN_NOTIFY.filter(function(nt){ return !admNotifyList(nt.k).length; });
  if(empty.length) out.push({ sev:'warn', go:'emails',
    text: empty.length===1
      ? 'Nobody is on <b>&ldquo;'+admEsc(empty[0].n)+'&rdquo;</b> &mdash; that email is still going out, to a list written in code.'
      : '<b>'+empty.length+'</b> email lists have nobody on them &mdash; those emails are still going out, to lists written in code.',
    cta:'Set the recipients' });

  // Feedback: only counted once the rounds have loaded (admFbBuild returns null
  // until then), so this row appears when it is true, not before.
  var B=admFbBuild();
  if(B){
    var n=admFbBar(B.items).n, waiting=(n.open||0)+(n.prog||0);
    if(waiting) out.push({ sev:'note', go:'feedback',
      text:'<b>'+waiting+'</b> thing'+(waiting===1?'':'s')+' the team asked for '+(waiting===1?'is':'are')+' still waiting on you.',
      cta:'Open the list' });
  }
  if(state.fbInbox){
    var ib=admFbInboxOpenCount();
    if(ib) out.push({ sev:'note', go:'feedback',
      text:'<b>'+ib+'</b> message'+(ib===1?'':'s')+' sent through &ldquo;Tell us&rdquo; '+(ib===1?'has':'have')+' had no reply.',
      cta:'Open the inbox', act:'admGoInbox()' });
  }

  // Access granted and never used is the quiet failure this app has had before:
  // nobody complains, the module just goes unopened.
  if(state.usageSummary){
    var seen={};
    state.usageSummary.forEach(function(u){ seen[String(u.user_email||'').toLowerCase()]=u.last_seen; });
    var never=0, stale=0;
    (state.adminUsers||[]).filter(admCanSignIn).forEach(function(u){
      var ls=seen[String(u.email||'').toLowerCase()];
      if(!ls){ never++; return; }
      var d=admDaysSince(ls);
      if(d!==null && d>=ADM_STALE_DAYS) stale++;
    });
    if(never) out.push({ sev:'note', go:'usage',
      text:'<b>'+never+'</b> '+(never===1?'person has':'people have')+' access but '+(never===1?'has':'have')+' never opened the app.',
      cta:'See who' });
    if(stale) out.push({ sev:'note', go:'usage',
      text:'<b>'+stale+'</b> '+(stale===1?'person has':'people have')+' not opened the app in over a month.',
      cta:'See who' });
  }

  // A signer who has left cannot be un-ticked from their own page, because they
  // are not on it any more — so this band is the only place it can surface.
  var sgs = admSignersStale();
  if(sgs.loaded && sgs.n){
    if(sgs.emptied.length) out.push({ sev:'warn', go:'people',
      text:'Everyone approved to sign <b>' + admEsc(sgs.emptied.join('</b> and <b>')) + '</b> has left &mdash; so it is open to the whole team until somebody is ticked again.',
      cta:'Clear who has left', act:'admSignersTidy()' });
    else out.push({ sev:'note', go:'people',
      text:'<b>' + sgs.n + '</b> ' + (sgs.n===1?'person is':'people are') + ' still approved to tap-sign but ' + (sgs.n===1?'has':'have') + ' left &mdash; their tick cannot be reached from their own page any more.',
      cta:'Clear who has left', act:'admSignersTidy()' });
  }

  // Settings that are costing money or are not switched on at all.
  if(state.admVipCfg===null) out.push({ sev:'note', go:'settings',
    text:'Flagging public figures in Reservations is <b>not set up</b> &mdash; it needs its table creating once.',
    cta:'Read what to run' });
  var days=(state.admRevCfg && Number(state.admRevCfg.days)>=1) ? Math.round(Number(state.admRevCfg.days)) : 7;
  var cost=admCadenceCost(days);
  if(cost>250) out.push({ sev:'warn', go:'settings',
    text:'Collecting competitors&rsquo; reviews this often costs about <b>'+cost+'</b> of the 250 searches included &mdash; it would stop part-way through the month.',
    cta:'Change how often' });
  else if(cost>200) out.push({ sev:'warn', go:'settings',
    text:'Competitors&rsquo; reviews are set to use about <b>'+cost+'</b> of the 250 searches included &mdash; only '+(250-cost)+' spare, which one repeat collection would use up.',
    cta:'Change how often' });

  // Already-wrong before merely-waiting, always. The order these were pushed in
  // happens to be right today, but it is an accident of how this function reads
  // and a new check added in the middle would quietly bury a live problem.
  out.sort(function(a,b){ return (a.sev==='warn'?0:1)-(b.sev==='warn'?0:1); });
  return out;
}

// Jump straight to the thing, with the section's own filter already applied —
// "Show them" that lands you on an unfiltered 25-row list has not shown you
// anything. These set the destination screen's state BEFORE switching to it.
function admGoMissingCode(){ state.adminWhere='missing'; state.adminPick=null; admSetView('people'); }
function admGoInbox(){ state.fbLane='inbox'; admSetView('feedback'); }

// ── the five section tiles ──────────────────────────────────────────────
// Each carries the one number that says how that section is doing, plus a
// sub-line. `flag` puts an amber dot on the tile and its nav chip.
function admSections(){
  var people=admBuildPeople();
  var logins=(state.adminUsers||[]).filter(admCanSignIn).length;
  var noCode=people.filter(function(p){ return !p.emp_id && p.src!=='office'; }).length;

  var active7=null, usageSub='Not loaded yet';
  if(state.usageErr) usageSub='Could not be read';
  else if(state.usageSummary){
    active7=state.usageSummary.filter(function(u){ var d=admDaysSince(u.last_seen); return d!==null && d<7; }).length;
    usageSub='opened the app this week, of '+logins+' with access';
  }

  var fbN=null, fbSub='Not loaded yet';
  var B=admFbBuild();
  if(state.fbErr) fbSub='Could not be read';
  else if(B){
    var n=admFbBar(B.items).n;
    fbN=(n.open||0)+(n.prog||0);
    fbSub=fbN ? 'asked for and not done yet' : 'nothing waiting &mdash; all '+B.items.length+' done';
  }

  var emptyLists=ADMIN_NOTIFY.filter(function(nt){ return !admNotifyList(nt.k).length; }).length;
  var recips={};
  ADMIN_NOTIFY.forEach(function(nt){ admNotifyList(nt.k).forEach(function(u){ recips[u.email]=1; }); });

  var vipOn=!!(state.admVipCfg && state.admVipCfg.enabled), vipMissing=(state.admVipCfg===null);
  var days=(state.admRevCfg && Number(state.admRevCfg.days)>=1) ? Math.round(Number(state.admRevCfg.days)) : 7;
  var cadLabel=(ADM_CADENCE.filter(function(o){ return o.d===days; })[0]||{label:'every '+days+' days'}).label;

  // `flag` marks a section as needing something; `sev` says how badly, and must
  // agree with admAttention's own severity for the same fact — a red dot on the
  // tile over an amber row in the band is the screen contradicting itself.
  return [
    { k:'people', name:'People', big:String(people.length), unit:people.length===1?'person':'people',
      sub:logins+' can sign in &middot; '+noCode+' with no employee ID', flag:noCode>0, sev:'warn' },
    { k:'usage', name:'Usage', big:(active7===null?'&mdash;':String(active7)), unit:'active',
      sub:usageSub, flag:false, sev:'note' },
    { k:'feedback', name:'Feedback', big:(fbN===null?'&mdash;':String(fbN)), unit:fbN===1?'item':'items',
      sub:fbSub, flag:!!fbN, sev:'note' },
    { k:'emails', name:'Emails', big:String(ADMIN_NOTIFY.length), unit:'automatic emails',
      sub:(emptyLists?emptyLists+' with nobody on '+(emptyLists===1?'it':'them'):Object.keys(recips).length+' people receive them'), flag:emptyLists>0, sev:'warn' },
    { k:'settings', name:'Settings', big:(vipMissing?'1':(vipOn?'2':'1')), unit:'of 2 on',
      sub:(vipMissing?'Public-figure flagging is not set up':'Competitors&rsquo; reviews: '+cadLabel.toLowerCase()), flag:vipMissing, sev:'note' }
  ];
}

function admOverviewHTML(){
  var att=admAttention();
  var secs=admSections();
  var warn=att.filter(function(a){ return a.sev==='warn'; }).length;

  var h=['<div class="adm-wrap">'];

  // The button group is wrapped, exactly like every other adm-head on these
  // screens. Left bare it becomes the flex child that the phone rule stretches,
  // so Refresh spanned the whole width and read as a section banner.
  h.push('<div class="adm-head"><h2>Admin</h2><div style="display:flex;gap:8px;">'
    +'<button class="btn btn-sm" onclick="admOverviewRefresh()">Refresh</button></div></div>');

  // ── what needs you ──
  h.push('<div class="ov-att'+(warn?' ov-att-warn':(att.length?'':' ov-att-clear'))+'">');
  h.push('<div class="ov-att-h">'+(att.length
    ? 'Needs you <span>&middot; '+att.length+'</span>'
    : 'Nothing needs you')+'</div>');
  if(!att.length){
    h.push('<div class="ov-att-none">Every email has recipients, everyone has an employee ID, and nothing the team asked for is outstanding.</div>');
  } else {
    att.forEach(function(a){
      h.push('<div class="ov-att-row">'
        +'<span class="ov-dot ov-dot-'+a.sev+'"></span>'
        +'<span class="ov-att-t">'+a.text+'</span>'
        +'<button class="ov-att-b" onclick="'+(a.act||('admSetView(\''+a.go+'\')'))+'">'+admEsc(a.cta)+' &rarr;</button>'
        +'</div>');
    });
  }
  h.push('</div>');

  // ── the five sections ──
  h.push('<div class="ov-grid">');
  secs.forEach(function(s){
    h.push('<button class="ov-tile'+(s.flag?' flag flag-'+s.sev:'')+'" onclick="admSetView(\''+s.k+'\')">'
      +'<span class="ov-tile-n">'+admEsc(s.name)+(s.flag?'<i class="ov-dot ov-dot-'+s.sev+'"></i>':'')+'</span>'
      +'<span class="ov-tile-big">'+s.big+' <em>'+s.unit+'</em></span>'
      +'<span class="ov-tile-sub">'+s.sub+'</span></button>');
  });
  h.push('</div>');

  // ── what has just happened ──
  // The usage rows are already loaded for the counts above, so showing the last
  // few costs nothing and answers the other question an admin screen is opened
  // with: is anyone actually in here right now. Deliberately six lines and no
  // more — the full list is one tap away and this is a glance, not a log.
  var recent=(state.usageRecent||[]).slice(0,6);
  if(recent.length){
    h.push('<div class="ov-act"><div class="ov-act-h">Latest activity'
      +'<button class="ov-act-all" onclick="admSetView(\'usage\')">See all &rarr;</button></div>');
    recent.forEach(function(r){
      var what = r.action==='login' ? 'signed in'
        : 'opened <b>'+admEsc(admUsageModName(r.module))+'</b>';
      h.push('<div class="ov-act-row"><span>'+admEsc(admUsageWho(r.user_email))+' &middot; '+what+'</span>'
        +'<span class="ov-act-ago">'+admEsc(admUsageAgo(r.created_at))+'</span></div>');
    });
    h.push('</div>');
  }

  h.push('</div>');
  return h.join('');
}
// Pull everything the overview reads, so one button re-checks the whole screen
// rather than making him visit three sections to refresh three numbers.
function admOverviewRefresh(){
  adminRefresh();
  admUsageLoad();
  admFbLoad();
}

// ONE control centre — the People grid is the hub; access + signing live inside each
// person's expand panel (admDetailHTML). No more separate toggled screens.
var ADM_VIEWS=[
  {k:'overview',n:'Overview'},
  {k:'people',  n:'People'},
  {k:'usage',   n:'Usage'},
  {k:'feedback',n:'Feedback'},
  {k:'emails',  n:'Emails'},
  {k:'audits',  n:'Audits'},   // remove / put back an audit (22 Oct 2026) — foh-audits.js
  {k:'settings',n:'Settings'}
];
function renderAdmin(){
  if(!state.adminLoaded){ loadAdminUsers(); return '<div class="loading">Loading…</div>'; }
  window.__admWide = window.innerWidth>=760;
  var v=(state.adminView||'overview');
  if(fohIsHrOnly()){ v='people'; state.adminView='people'; }
  // Which sections have something waiting, so the nav itself says where the work
  // is. Without this the chips are six identical words and the only way to find
  // an empty email list is to open every one of them.
  var flag={};
  try{ admSections().forEach(function(s){ if(s.flag) flag[s.k]=1; }); }catch(e){}
  var tabs=fohIsHrOnly() ? '' : '<div class="adm-wrap" style="padding-bottom:0;"><div class="adm-toggle">'
    + ADM_VIEWS.map(function(t){
        return '<button class="'+(v===t.k?'on':'')+'" onclick="admSetView(\''+t.k+'\')">'
          + admEsc(t.n) + (flag[t.k]?'<i class="adm-tabdot"></i>':'') + '</button>';
      }).join('')
    +'</div></div>';
  var body = v==='overview' ? admOverviewHTML()
    : (v==='usage' ? admUsageHTML()
    : (v==='feedback' ? admFbHTML()
    : (v==='emails' ? admEmailsHTML()
    : (v==='settings' ? admSettingsHTML()
    : (v==='audits' && typeof admAuditsHTML==='function' ? admAuditsHTML() : admControlCentre())))));
  return '<style>'+ADM_CSS+'</style>'+tabs+body;
}
function admSetView(v){
  if(fohIsHrOnly()) v='people';
  state.adminView=v;
  // The overview READS usage and feedback, so it has to pull them itself. It is
  // the landing screen, so this is also what makes the other tabs feel instant.
  var wantUsage = (v==='usage'||v==='overview'), wantFb = (v==='feedback'||v==='overview');
  if(wantUsage && !state.usageSummary && !state.usageErr) admUsageLoad();
  if(wantFb && !state.fbRows && !state.fbErr) admFbLoad();
  renderMain();
  if(v==='people') admAfterRender(function(){ try{admApplyFilter();}catch(e){} });
}
// "Who can sign" — per-action authorized signers, now edited inline in each FOH
// person's detail panel (admDetailHTML). Saved to app_config via admSaveSigners.
/* ===================================================================
   ADMIN → SETTINGS — app-wide switches that are not about one person.
   Deliberately a short page. A switch belongs here only when it changes
   what the app DOES for everybody; anything per-person stays in People.
   =================================================================== */
/* ===================================================================
   ADMIN → EMAILS — who receives each automatic email.
   ------------------------------------------------------------------
   Every recipient of every automatic email lives in ONE place: the
   app_users.notify array. This screen is just a readable view of it, so a
   person can be added or dropped without a code change or a deploy. The
   edge functions (send-closing-report in both apps, send-roster,
   send-market-order, send-stock-take) read the same array at
   send time, so a tick here applies to the very next send.

   Two deliberate rules:
   - The HR mailbox on the roster emails is NOT listed here. hr@robertos.ae
     is the addressee ("Dear HR Team") and is fixed in the send function, so
     the roster can never be removed from HR by accident. Everyone shown here
     is a copy (Cc) on top of that.
   - A list with nobody on it is shown in red, because the send function then
     falls back to its original built-in list rather than emailing nobody —
     an empty list here does NOT mean the email stopped.
=================================================================== */
// A recipient who never signs in (HR staff, a director) still needs a row in
// app_users to hold their notify ticks. Such a row has no modules and is not an
// admin, so it grants nothing — it only receives. This tells the two apart.
function admIsMailOnly(u){
  return !!u && !(u.modules||[]).length && !u.is_admin;
}
function admNotifyList(key){
  return (state.adminUsers||[])
    .filter(function(u){ return ((u.notify)||[]).indexOf(key)!==-1; })
    .sort(function(a,b){ return String(a.name||a.email).localeCompare(String(b.name||b.email)); });
}
// What each list actually is, in his words — so the screen explains the
// consequence of a tick rather than just naming a database key.
var ADM_MAIL_ABOUT={
  closing_report:{
    when:'Every night after the FOH closing report is completed.',
    note:'Everyone here receives the full report.'
  },
  closing_report_kitchen:{
    when:'Every night when a chef submits the Kitchen closing report.',
    note:'Everyone here receives the full report. If the list is ever left empty it falls back to '
        +'Francesco, Andrea Falcone, Danilo and Antonio Stellacci, so the report never goes to nobody.'
  },
  market_order_kitchen:{
    when:'When someone presses “Email order” on the Kitchen market list.',
    note:'Everyone here receives the order. If the list is ever left empty it falls back to '
        +'Danilo and Antonio Stellacci.'
  },
  stocktake_kitchen:{
    when:'When someone sends the monthly Kitchen stock take (Excel or digital).',
    note:'Everyone here receives it. The Kitchen app shows these names on the send window. '
        +'If the list is ever left empty it falls back to Aung, Danilo, Antonio Stellacci, '
        +'Asarudeen and Francesco.'
  },
  events_desk:{
    when:'The moment a guest signs their agreement, or sends back their menu choices.',
    note:'This is the events desk itself — whoever is looking after enquiries. Everyone here is '
        +'told the moment a guest signs, and a guest replying to their proposal reaches this list. '
        +'If it is ever left empty the emails fall back to the reservations inbox, so a signature is never '
        +'announced to nobody.'
  },
  event_brief:{
    when:'When someone presses “Send the team brief” on a private event.',
    note:'The FOH and kitchen team who run the event. The sender is always included and can '
        +'still leave anyone out for one particular event before pressing send.'
  },
  roster_foh:{
    when:'When someone presses “Send to HR” on the FOH schedule.',
    note:'HR (hr@robertos.ae) is always the addressee. Everyone here is copied in.'
  },
  roster_kitchen:{
    when:'When someone presses “Send to HR” on the Kitchen schedule.',
    note:'HR (hr@robertos.ae) is always the addressee. Everyone here is copied in.'
  }
};
/* ── Admin → Emails: the grid ────────────────────────────────────────────
   Five separate lists could only ever answer one direction of the question.
   "Who gets the closing report?" was easy; "what does Justin actually
   receive?" meant reading all five cards and holding it in your head — and
   that is the question you ask before adding someone, or when a person leaves.

   So the grid is now the main control: everyone down the side, the five emails
   across the top, one tap per cell. It also makes the empty column visible as a
   column of nothing, which is the failure that matters most here (an empty list
   does not stop the email — it falls back to recipients written in code).

   The per-list cards stay underneath. They hold "+ Add someone", the words
   explaining each list, and the empty-list warning in full. Below 900px the
   grid would need a horizontal scroll to show five columns, so it is dropped
   and the cards carry the whole job exactly as they did before.
   ------------------------------------------------------------------------ */
function admMailGridHTML(){
  // Everyone worth a row: on at least one list, or able to sign in (so someone
  // who should be receiving but is not appears as an empty row rather than
  // being missing from the screen entirely).
  var rows=(state.adminUsers||[]).filter(function(u){
    return ((u.notify||[]).length>0) || admCanSignIn(u);
  }).sort(function(a,b){
    var an=(a.notify||[]).length, bn=(b.notify||[]).length;
    if(an!==bn) return bn-an;                       // the most-subscribed first
    return String(a.name||a.email).localeCompare(String(b.name||b.email));
  });
  if(!rows.length) return '';

  var h=['<div class="adm-card ml-gridcard"><div class="us-h">Who gets what <span>&middot; tap a cell to change it</span></div>'];
  h.push('<div class="ml-grid" style="grid-template-columns:minmax(150px,1.6fr) repeat('+ADMIN_NOTIFY.length+',minmax(0,1fr));">');

  // header
  h.push('<div class="ml-cnr"></div>');
  ADMIN_NOTIFY.forEach(function(nt){
    var n=admNotifyList(nt.k).length;
    h.push('<div class="ml-head'+(n?'':' empty')+'">'
      +'<span class="ml-head-t">'+admEsc(nt.n)+'</span>'
      +'<span class="ml-head-n">'+(n?n:'none')+'</span></div>');
  });

  rows.forEach(function(u){
    var em=String(u.email||'');
    h.push('<div class="ml-who"><b>'+admEsc(u.name||em)+'</b>'
      +(admIsMailOnly(u)?'<span class="ml-only">receives only</span>':'')+'</div>');
    ADMIN_NOTIFY.forEach(function(nt){
      var on=(u.notify||[]).indexOf(nt.k)!==-1;
      // Ticking is instant; unticking goes through admMailRemove so it keeps
      // the confirm AND the cleanup of a receive-only row that has nothing
      // left to receive. Same path the Remove button below already uses.
      var act=on ? 'admMailRemove(\''+admEsc(nt.k)+'\',\''+admEsc(em)+'\')'
                 : 'admMailAdd(\''+admEsc(nt.k)+'\',\''+admEsc(em)+'\')';
      h.push('<button class="ml-cell'+(on?' on':'')+'" onclick="'+act+'" '
        +'title="'+admEsc((on?'Stop sending ':'Send ')+nt.n+' to '+(u.name||em))+'" '
        +'aria-label="'+admEsc((u.name||em)+' — '+nt.n+' — '+(on?'on':'off'))+'">'
        +(on?'&#10003;':'')+'</button>');
    });
  });

  h.push('</div></div>');
  return h.join('');
}
// Tick a cell on. Adding is harmless and instantly undone by tapping again, so
// unlike removal it does not stop to confirm.
async function admMailAdd(key, email){
  var u=adminFind(email); if(!u || !admMayEdit(u)) return;
  if((u.notify||[]).indexOf(key)!==-1) return;
  u.notify=(u.notify||[]).concat([key]);
  renderMain();
  var ok=await adminSave(u);
  if(!ok){ u.notify=(u.notify||[]).filter(function(k){ return k!==key; }); renderMain(); return; }
  var nt=ADMIN_NOTIFY.filter(function(x){ return x.k===key; })[0];
  toast((u.name||email)+' now gets “'+(nt?nt.n:key)+'” ✓ — from the next send');
}
function admEmailsHTML(){
  var h=['<div class="adm-wrap">'];
  var empty=ADMIN_NOTIFY.filter(function(nt){ return !admNotifyList(nt.k).length; }).length;
  var recips={};
  ADMIN_NOTIFY.forEach(function(nt){ admNotifyList(nt.k).forEach(function(u){ recips[u.email]=1; }); });

  h.push('<div class="adm-head"><h2>Emails</h2></div>');
  h.push('<div class="us-strip">'
    + admUsStat(ADMIN_NOTIFY.length,'automatic emails','the app sends these on its own',false)
    + admUsStat(Object.keys(recips).length,'people receive them','across all five lists',false)
    + admUsStat(empty, empty===1?'list with nobody on it':'lists with nobody on them',
        empty?'still sending, to a list in code':'every list has recipients', empty>0)
    +'</div>');
  h.push(admHowto('emails','Add or remove anyone from any of these emails. '
    +'A change saves straight away and applies to the <b>next</b> send — nothing to deploy. '
    +'Someone who only needs to receive an email does <b>not</b> need a login: add them here and they '
    +'get the email without being able to sign in.','How these lists work'));

  h.push(admMailGridHTML());

  ADMIN_NOTIFY.forEach(function(nt){
    var about=ADM_MAIL_ABOUT[nt.k]||{when:'',note:''};
    var people=admNotifyList(nt.k);
    h.push('<div class="adm-card">');
    h.push('<div class="adm-set-row"><div class="adm-set-txt">');
    h.push('<div class="adm-set-t">'+admEsc(nt.n)+'</div>');
    // When it fires stays on screen — it is one short line and it is the thing
    // you check before adding someone. The paragraph explaining the list's
    // behaviour folds: it is the same words every time you open this tab.
    h.push('<div class="adm-set-d">'+admEsc(about.when)+'</div>');
    h.push(admHowto('mail-'+nt.k, admEsc(about.note), 'More about this list'));
    h.push('</div>');
    h.push('<button class="px-mini" onclick="admMailAddOpen(\''+admEsc(nt.k)+'\')">+ Add someone</button>');
    h.push('</div>');

    // The ticks above are what is in the database. That is NOT the same claim as
    // "this is who the email reaches", and for two weeks in Aug 2026 the two
    // disagreed: the roster email could not read this screen at all and quietly
    // used a list written in code, while this screen looked perfectly healthy.
    // Nothing here could have shown that, because everything here reads the same
    // database the screen is drawn from — it can only ever agree with itself.
    // So this asks the SEND FUNCTION instead, over the same key and the same
    // lookup a real send uses, and prints what it says. Nothing is emailed.
    if(ADM_MAIL_CHECK[nt.k]){
      h.push('<div class="adm-set-row" style="padding-top:0;">'
        +'<div class="adm-set-txt"><div class="adm-set-d">Ask the '+admEsc(ADM_MAIL_CHECK[nt.k].what)+' who it would actually reach. Sends nothing.</div></div>'
        +'<button class="px-mini" id="mlchk-btn-'+admEsc(nt.k)+'" onclick="admMailCheck(\''+admEsc(nt.k)+'\')">Check who really gets it</button>'
        +'</div>');
      h.push('<div id="mlchk-'+admEsc(nt.k)+'"></div>');
    }

    if(!people.length){
      h.push('<div class="adm-set-note adm-set-warn">Nobody is on this list. The email has <b>not</b> stopped — '
        +'with an empty list the send falls back to its original built-in recipients. '
        +'Add the people you want so this screen shows the truth.</div>');
    } else {
      // Wrapped in .ml-listonly: once the grid above is on screen (900px+) it
      // already shows exactly these names and exactly this count, and printing
      // them again turned this tab into five screens of scrolling. Below 900px
      // the grid is hidden, so these rows come back and carry the whole job.
      h.push('<div class="ml-listonly">');
      h.push('<div class="adm-mail-list">');
      people.forEach(function(u){
        var em=String(u.email||'');
        h.push('<div class="adm-mail-row">'
          +'<div class="adm-mail-who"><b>'+admEsc(u.name||em)+'</b>'
          +'<span class="adm-mail-em">'+admEsc(em)+'</span>'
          +(admIsMailOnly(u)?'<span class="adm-mail-tag">receives only</span>':'')
          +'</div>'
          +'<button class="px-mini px-mini-red" onclick="admMailRemove(\''+admEsc(nt.k)+'\',\''+admEsc(em)+'\')">Remove</button>'
          +'</div>');
      });
      h.push('</div>');
      h.push('<div class="adm-set-note">'+people.length+' '+(people.length===1?'person':'people')+' on this list.</div>');
      h.push('</div>');
    }
    h.push('</div>');
  });

  h.push('</div>');
  return h.join('');
}
/* ── "Check who really gets it" ──────────────────────────────────────────────
   Proves the chain end to end instead of asking the database to confirm itself.

   The roster email is sent by an edge function in the KITCHEN project, which
   reads this app's app_users over the network with its own key. Every link in
   that chain can break without a single error appearing anywhere: the read that
   failed in Aug 2026 returned HTTP 200 with an empty list, which the function
   read as "nobody is ticked" and answered with a list written in code. Two
   weeks of rosters went to the wrong people while this screen showed the right
   ones, and every send reported a green tick.

   So this asks the function what it would do, and shows the answer next to the
   ticks. If the two ever disagree again, it says so in one press. Nothing is
   emailed — the function's check mode returns before it ever reaches Resend.
=================================================================== */
async function admMailCheck(key){
  var box=document.getElementById('mlchk-'+key);
  var btn=document.getElementById('mlchk-btn-'+key);
  if(!box) return;
  var ck=ADM_MAIL_CHECK[key];
  if(!ck) return;
  if(btn){ btn.disabled=true; btn.textContent='Checking…'; }
  box.innerHTML='<div class="adm-set-note">Asking the '+admEsc(ck.what)+' who it would reach…</div>';
  try{
    var r=await fetch('https://zrpglswalgjbtghudmhu.supabase.co/functions/v1/'+ck.fn,{
      method:'POST',
      headers:{ 'Content-Type':'application/json', 'Authorization':'Bearer '+KITCHEN_KEY },
      body:JSON.stringify(ck.body)
    });
    var d=await r.json();
    if(!r.ok) throw new Error(d.error||d.message||('The check failed ('+r.status+').'));

    var got=(d.recipients||[]);
    // What this screen believes, so the two can be compared rather than trusted.
    var want=admNotifyList(key).map(function(u){ return String(u.email||'').toLowerCase(); }).sort();
    var have=got.map(function(e){ return String(e).toLowerCase(); }).sort();
    var agree = want.length===have.length && want.every(function(e,i){ return e===have[i]; });

    var rows='<div class="adm-mail-list">'
      +(ck.hr ? '<div class="adm-mail-row"><div class="adm-mail-who"><b>hr@robertos.ae</b>'
      +'<span class="adm-mail-em">always the addressee — cannot be removed here</span></div></div>' : '')
      +got.map(function(e){
          var u=(state.adminUsers||[]).filter(function(x){ return String(x.email||'').toLowerCase()===String(e).toLowerCase(); })[0];
          return '<div class="adm-mail-row"><div class="adm-mail-who"><b>'+admEsc((u&&u.name)||e)+'</b>'
            +'<span class="adm-mail-em">'+admEsc(e)+(ck.hr?' — copied':' — receives it')+'</span></div></div>';
        }).join('')
      +'</div>';

    if(d.usedFallback){
      box.innerHTML='<div class="adm-set-note adm-set-warn"><b>These ticks are being ignored.</b> '
        +'The '+admEsc(ck.what)+' could not read this screen'+(d.fallbackReason?' — '+admEsc(d.fallbackReason):'')
        +', so it is using a list written in code. Anyone added or removed here is having no effect. '
        +'The email itself is still going out, to these people:</div>'+rows;
    } else if(!agree){
      box.innerHTML='<div class="adm-set-note adm-set-warn"><b>This screen and the email disagree.</b> '
        +'The email read this list live, but it does not match what is ticked above. '
        +'Someone may have changed it in another window — reload and check again.</div>'+rows;
    } else {
      box.innerHTML='<div class="adm-set-note">✓ Checked just now. The '+admEsc(ck.what)+' read this list live and would reach '
        +'exactly the '+got.length+' '+(got.length===1?'person':'people')+' ticked above. Nothing was sent.</div>'+rows;
    }
  }catch(e){
    box.innerHTML='<div class="adm-set-note adm-set-warn">The check could not run: '+admEsc(e.message||String(e))
      +'. That does not mean the email is broken — it means this check could not reach it.</div>';
  }
  if(btn){ btn.disabled=false; btn.textContent='Check again'; }
}
// Adding someone is two different jobs behind one button: if the email is
// already known to the app we only tick the box (never touch their access);
// if it is new we create a receive-only row. Doing it in one place is what
// stops a second, drifting copy of the recipient list from appearing.
function admMailAddOpen(key){
  var nt=ADMIN_NOTIFY.filter(function(x){return x.k===key;})[0];
  var already=admNotifyList(key).map(function(u){return u.email;});
  var known=(state.adminUsers||[]).filter(function(u){ return already.indexOf(u.email)===-1; })
    .sort(function(a,b){ return String(a.name||a.email).localeCompare(String(b.name||b.email)); });
  var pick=known.length
    ? '<div class="pm-hint" style="margin-bottom:6px;">Someone already in the app:</div>'
      +'<select id="pm-mail-pick" class="adm-set-sel" style="width:100%;margin-bottom:12px;">'
      +'<option value="">— choose a person —</option>'
      +known.map(function(u){ return '<option value="'+admEsc(u.email)+'">'+admEsc(u.name||u.email)+' — '+admEsc(u.email)+'</option>'; }).join('')
      +'</select><div class="pm-hint" style="margin-bottom:6px;">…or somebody new, who only receives this email:</div>'
    : '<div class="pm-hint" style="margin-bottom:6px;">Add somebody who only receives this email — no login is created:</div>';
  admModalOpen('Add someone to “'+(nt?nt.n:key)+'”',
    pick
    +admFieldText('pm-mail-email','Email','','name@robertos.ae')
    +admFieldText('pm-mail-name','Full name','')
    +'<div class="pm-hint" style="margin-top:8px;">They start receiving it from the next send.</div>',
    '<button class="btn btn-sm" onclick="admModalClose()">Cancel</button>'
    +'<button id="pm-mail-save" class="btn btn-gold" onclick="admMailAddSave(\''+admEsc(key)+'\')">Add to list</button>');
}
async function admMailAddSave(key){
  var picked=(admVal('pm-mail-pick')||'').trim().toLowerCase();
  var typed=(admVal('pm-mail-email')||'').trim().toLowerCase();
  var em=picked||typed;
  var nm=(admVal('pm-mail-name')||'').trim();
  if(!em){ alert('Choose a person, or type an email address.'); return; }
  if(em.indexOf('@')===-1){ alert('“'+em+'” is not an email address.'); return; }
  var u=adminFind(em);
  if(u && ((u.notify)||[]).indexOf(key)!==-1){ alert((u.name||em)+' is already on this list.'); return; }
  var btn=document.getElementById('pm-mail-save'); if(btn){ btn.disabled=true; btn.textContent='Adding…'; }
  var isNew=!u;
  if(isNew){
    // Receive-only: no modules, not an admin. This grants no access at all —
    // without a Supabase Auth account they cannot sign in even if they try.
    u={email:em,name:nm||em,modules:[],is_admin:false,notify:[key]};
  } else {
    u.notify=(u.notify||[]).concat([key]);
    if(nm && !u.name) u.name=nm;
  }
  var ok=await adminSave(u);
  if(!ok){ if(btn){ btn.disabled=false; btn.textContent='Add to list'; } return; }
  if(isNew){ state.adminUsers=state.adminUsers||[]; state.adminUsers.push(u); }
  admModalClose(); renderMain();
  toast((u.name||em)+' added ✓ — they get the next “'+key.replace(/_/g,' ')+'” email');
}
// Removing takes them off THIS list only; their login and modules are untouched.
// A receive-only row with nothing left to receive is deleted rather than left
// behind, so the People screen doesn't fill up with empty rows over time.
async function admMailRemove(key,email){
  var u=adminFind(email); if(!u || !admMayEdit(u)) return;
  var nt=ADMIN_NOTIFY.filter(function(x){return x.k===key;})[0];
  if(!confirm('Stop sending “'+(nt?nt.n:key)+'” to '+(u.name||email)+'?\n\nThis only changes this email. Their access to the app is not touched.')) return;
  u.notify=(u.notify||[]).filter(function(k){ return k!==key; });
  var drop = admIsMailOnly(u) && !u.notify.length;
  var ok;
  if(drop){
    var res=await sb.from('app_users').delete().eq('email',u.email);
    ok=!res.error;
    if(!ok) alert('Could not remove: '+res.error.message);
    else state.adminUsers=(state.adminUsers||[]).filter(function(x){ return x.email!==u.email; });
  } else {
    ok=await adminSave(u);
  }
  if(!ok){ u.notify=(u.notify||[]).concat([key]); renderMain(); return; }
  renderMain();
  toast((u.name||email)+' removed from “'+(nt?nt.n:key)+'” ✓');
}
function admSettingsHTML(){
  var cfg = state.admVipCfg;
  var missing = (cfg === null);           // the SQL has not been run
  var on = !!(cfg && cfg.enabled);
  var h = ['<div class="adm-wrap">'];

  h.push('<div class="adm-card">');
  h.push('<div class="adm-set-row">');
  h.push('<div class="adm-set-txt">');
  h.push('<div class="adm-set-t">Flag possible public figures in Reservations</div>');
  h.push('<div class="adm-set-d">Checks tonight&rsquo;s guest names against public records and shows '
    + '&ldquo;possible public figure&rdquo; on the booking. A manager confirms or dismisses it &mdash; '
    + 'the app never decides on its own, because a matching name is not proof it is the same person. '
    + 'A confirmed guest shows as VIP on every future booking.</div>');
  h.push('</div>');
  if(missing){
    h.push('<span class="adm-set-off">Not set up</span>');
  } else {
    h.push('<label class="adm-switch"><input type="checkbox" '+(on?'checked':'')
      + ' onchange="admToggleVipScan(this.checked)"><span></span></label>');
  }
  h.push('</div>');

  if(missing){
    h.push('<div class="adm-set-note">Run <code>foh-vip-scan.sql</code> once on this project, then reload this page.</div>');
  } else if(on){
    h.push('<div class="adm-set-note">On. It only looks up guests it has not seen before, and only where '
      + 'SevenRooms gives a guest record &mdash; so most nights it checks a handful of names and shows nothing.</div>');
  } else {
    h.push('<div class="adm-set-note">Off. No guest name leaves the app while this is off.</div>');
  }
  h.push('</div>');

  h.push(admReviewsCadenceHTML());

  h.push('</div>');
  return h.join('');
}

/* ── How often we collect competitors' reviews ──────────────────────────
   Guest Reviews reads competitors through a paid search service with a
   250-a-month free allowance. Collecting all seven venues every night costs
   about 248 of those 250, which is why this dial exists: Roberto's is always
   nightly, the six competitors run on this timer. Changing it here takes
   effect on the next 23:59 collection — no redeploy, no code change.
   The running total is shown because the whole point of the setting is cost,
   and a setting whose consequence you cannot see is a guess. */
var ADM_CADENCE = [
  { d:1,  label:'Every night' },
  { d:2,  label:'Every 2 days' },
  { d:3,  label:'Every 3 days' },
  { d:7,  label:'Once a week' },
  { d:14, label:'Every 2 weeks' }
];
// Roberto's: 2 searches a night (page 1 + page 2). Competitors: 6 venues x 2
// pages per round. Same arithmetic the edge function bills against.
function admCadenceCost(days){
  return Math.round(2*30.4 + (6*2) * (30.4/Math.max(1,days)));
}
function admReviewsCadenceHTML(){
  var cfg  = state.admRevCfg;
  var days = (cfg && Number(cfg.days) >= 1) ? Math.round(Number(cfg.days)) : 7;
  var cost = admCadenceCost(days);
  // Three states, not two. "Under 250" is not the same as "safe": the setting
  // that caused the August overrun came to 243 of 250 — technically inside the
  // allowance, but one re-run or one manual test tipped it over with two weeks
  // still to go. Anything above 200 gets called tight, in those words.
  var over  = cost > 250;
  var tight = !over && cost > 200;
  var h = ['<div class="adm-card">'];
  h.push('<div class="adm-set-row">');
  h.push('<div class="adm-set-txt">');
  h.push('<div class="adm-set-t">How often to collect competitors&rsquo; reviews</div>');
  h.push('<div class="adm-set-d">Guest Reviews collects Roberto&rsquo;s own reviews <b>every night</b> &mdash; '
    + 'that never changes. The six competitors are collected on this timer instead, because collecting '
    + 'all seven every night costs more than the free monthly allowance. '
    + 'Collecting less often does not lose any review: each round still reads their whole last 7 days. '
    + 'It only means a competitor&rsquo;s review can take up to this long to appear.</div>');
  h.push('</div>');
  h.push('<select class="adm-set-sel" onchange="admSaveRevCadence(this.value)">'
    + ADM_CADENCE.map(function(o){
        return '<option value="'+o.d+'"'+(o.d===days?' selected':'')+'>'+o.label+'</option>';
      }).join('')
    + '</select>');
  h.push('</div>');

  h.push('<div class="adm-set-note'+(over||tight?' adm-set-warn':'')+'">'
    + 'At this setting the month costs about <b>'+cost+'</b> of the 250 searches included. '
    + (over  ? 'That is over the allowance &mdash; the collection would stop part-way through the month. Choose a longer gap.'
    : (tight ? 'That leaves only about '+(250-cost)+' spare, which is too thin &mdash; one repeat collection would use it up and the rest of the month would go uncollected. Choose a longer gap.'
             : 'That leaves about '+(250-cost)+' spare.'))
    + (cfg && cfg.last ? ' Competitors were last collected on <b>'+admEsc(admCadenceDate(cfg.last))+'</b>.' : '')
    + '</div>');
  h.push('</div>');
  return h.join('');
}
function admCadenceDate(d){
  try{ return new Date(String(d).slice(0,10)+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short'}); }
  catch(e){ return String(d||''); }
}
async function admSaveRevCadence(v){
  var days = Math.max(1, Math.min(30, Math.round(Number(v)||7)));
  // Keep whatever "last" is already recorded — it belongs to the collector,
  // not to this screen. Overwriting it here would either re-run the round
  // immediately or silently postpone it by up to two weeks.
  var next = Object.assign({}, state.admRevCfg||{}, { days: days });
  var res = await sb.from('app_config').upsert(
    { key:'reviews_competitors', value: next, updated_at: new Date().toISOString() }, { onConflict:'key' });
  if(res.error){ toast('Could not save that: '+res.error.message, true); return; }
  state.admRevCfg = next;
  var lab = (ADM_CADENCE.find(function(o){ return o.d===days; })||{label:'every '+days+' days'}).label;
  toast('Saved — competitors will be collected ' + lab.toLowerCase() + '.');
  renderMain();
}

async function admToggleVipScan(on){
  var next = Object.assign({}, state.admVipCfg||{}, { enabled: !!on });
  var res = await sb.from('app_config').upsert(
    { key:'vip_scan', value: next, updated_at: new Date().toISOString() }, { onConflict:'key' });
  if(res.error){ toast('Could not save that: '+res.error.message, true); return; }
  state.admVipCfg = next;
  // The Reservations screen caches its scan for the session, so clear it —
  // otherwise switching on here appears to do nothing until a reload.
  if(typeof RESV !== 'undefined'){ RESV.loaded = false; RESV.enabled = null; RESV.rows = {}; }
  toast(on ? 'On — Reservations will flag possible public figures.' : 'Off — no name checks will run.');
  renderMain();
}

// The actions that can be tap-signed. Was written out by hand in three places;
// a fourth action added to two of them would have been invisible to the stale
// check below, which is the one that has to know about all of them.
var ADM_SIGNER_ACTS = [['closing_report','Closing report'], ['roster','Roster to HR']];

// ── Who is still approved to sign but is no longer here ────────────────────
// This goes wrong on its own, quietly, and there was no way to see it: the tick
// lives inside a PERSON's panel on the People screen, and somebody who has left
// is not on that screen any more. So the last place the tick can be seen is the
// one place it can no longer be reached. Alessandro Viscardi sat in the
// closing-report list for months after leaving; nobody could have noticed.
//
// It matters because the gate fails OPEN, deliberately: if every approved signer
// has gone, fohPickPerson offers the WHOLE team rather than nobody, so the
// closing report can still be signed at 2am. Good behaviour — but it must not be
// silent, or a list that has quietly emptied looks exactly like a list nobody
// ever set.
//
// ⚠ Reads state.adminFoh, which is EMPTY until loadAdminUsers resolves. Without
// the loaded guard every signer reads as gone and this screen would announce the
// gate is wide open while it is perfectly fine.
function admSignersStale(){
  var sg = state.adminSigners || {};
  var loaded = !!(state.adminFoh && state.adminFoh.length);
  var live = {};
  (state.adminFoh || []).forEach(function(x){ live[String(x.id)] = 1; });
  var gone = {}, emptied = [], n = 0;
  if(loaded){
    ADM_SIGNER_ACTS.forEach(function(a){
      var ids = (sg[a[0]] || []).map(String);
      if(!ids.length) return;                 // not restricted at all — nothing can be stale
      var g = ids.filter(function(id){ return !live[id]; });
      if(!g.length) return;
      g.forEach(function(id){ gone[id] = 1; });
      n += g.length;
      if(g.length === ids.length) emptied.push(a[1]);   // every approved signer has left
    });
  }
  return { loaded:loaded, n:n, ids:Object.keys(gone), emptied:emptied };
}

// Clear ONLY the people who have left. Everyone still here keeps their tick —
// this must never read as "it wiped my signers".
async function admSignersTidy(){
  var st = admSignersStale();
  if(!st.loaded){ toast('Still loading the staff list — try that again in a second.', true); return; }
  if(!st.n){ toast('Nothing to clear — everyone who can tap-sign is still here.'); return; }
  if(!confirm('Clear ' + st.n + ' ' + (st.n===1?'person who has':'people who have') + ' left from the tap-sign lists?\n\n'
    + 'Only people who are no longer on the staff list are removed. Everyone still here keeps their tick.')) return;
  var sg = state.adminSigners || {}, live = {};
  (state.adminFoh || []).forEach(function(x){ live[String(x.id)] = 1; });
  var next = {};
  Object.keys(sg).forEach(function(k){
    next[k] = (sg[k] || []).map(String).filter(function(id){ return live[id]; });
  });
  var prev = state.adminSigners;
  state.adminSigners = next;                  // show it straight away
  var res = await sb.from('app_config').upsert(
    { key:'signers', value:next, updated_at:new Date().toISOString() }, { onConflict:'key' });
  if(res.error){
    state.adminSigners = prev;                // put the screen back — it must not claim a save that failed
    toast('Could not save that: ' + res.error.message, true);
    renderMain(); return;
  }
  toast(st.n + (st.n===1?' person':' people') + ' cleared — only people who are still here can tap-sign now.');
  renderMain();
}

async function admSaveSigners(){
  var res=await sb.from('app_config').upsert({key:'signers',value:state.adminSigners||{},updated_at:new Date().toISOString()},{onConflict:'key'});
  if(res.error) alert('Could not save: '+res.error.message+'\n\n(If this is the first time, run the app_config table SQL once.)');
}

/* ===================================================================
   ADMIN → USAGE — read-only adoption view fed by logAppUsage/app_activity.
   Shows, per person: last seen, sign-ins in the last 7 days, the modules
   they open most — plus a short recent-activity list. Admin-only (reached
   only through the admin tab, which fohBlocked already gates).
   =================================================================== */
// Built FROM ADMIN_MODULES rather than retyped beside it. As its own hand-written
// copy it had silently fallen two behind: Guest Reviews and Reservations shipped,
// nobody added them here, and every count for those two printed the raw database
// key — "reviews · 81", "reservations · 139" — on a screen that names everything
// else properly. It stayed invisible because the row only ever showed a person's
// top three modules; showing all of them put it on screen for most of the team.
// Adding a module to ADMIN_MODULES now names it here automatically.
var USAGE_MODULE_NAMES=(function(){
  var m={};
  (typeof ADMIN_MODULES!=='undefined'?ADMIN_MODULES:[]).forEach(function(x){ m[x.k]=x.n; });
  // Two that are real activity but are not grantable modules, so they are not in
  // ADMIN_MODULES: the Admin area itself, and the Reservation-reports sub-screen.
  m.admin='Admin';
  m.resreports='Reservation reports';
  m.actionplan='Action Plan 3.0';
  m.audits='Audits';
  return m;
})();
function admUsageModName(m){ return USAGE_MODULE_NAMES[m]||m||'—'; }
function admUsageWho(email){ var u=adminFind((email||'').toLowerCase()); return (u&&u.name)?u.name:(email||'unknown'); }
function admUsageAgo(ts){
  var d=new Date(ts); if(isNaN(d)) return '—';
  var mins=Math.floor((Date.now()-d.getTime())/60000);
  if(mins<1) return 'just now';
  if(mins<60) return mins+' min ago';
  var h=Math.floor(mins/60); if(h<24) return h+(h===1?' hour ago':' hours ago');
  var days=Math.floor(h/24); if(days<7) return days+(days===1?' day ago':' days ago');
  return d.toLocaleDateString('en-GB',{day:'numeric',month:'short'});
}
// Per-person totals are counted in the DB (view app_activity_summary), NOT here.
// This used to read the newest 500 raw rows and tally them in the browser, which
// quietly broke once the table outgrew that window: by 16 Jul it held 1,104 rows
// and 500 only reached back to 14 Jul, so anyone whose last visit was older simply
// vanished from the list (Danilo looked like he'd never signed in; Nicole's last
// visit on 11 Jul was invisible). Raising the number only moves the cliff — and
// PostgREST caps at 1000/request anyway — so the count belongs in SQL.
// The raw read below is ONLY the short "recent activity" ticker, where a limit is
// the actual intent rather than an accident.
async function admUsageLoad(){
  state.usageSummary=null; state.usageRecent=null; state.usageReports=null; state.usageErr=null;
  if(state.currentTab==='admin' && (state.adminView==='usage'||state.adminView==='overview')) renderMain();
  try{
    var s=await sb.from('app_activity_summary').select('user_email,last_seen,events,logins7,mods').order('last_seen',{ascending:false});
    if(s.error) throw s.error;
    state.usageSummary=s.data||[];
    var r=await sb.from('app_activity').select('user_email,action,module,created_at').order('created_at',{ascending:false}).limit(30);
    if(r.error) throw r.error;
    state.usageRecent=r.data||[];
    // Reservation-report actions (report:<id> = built, excel:<id> = downloaded).
    // Tallied in the browser, which the comment above forbids for the per-person
    // totals — deliberately accepted HERE because the Supabase access from this
    // session is read-only (no new SQL view without Francesco), and because a
    // report run costs minutes of pulling, so this window covers the latest
    // 1,000 report actions ≈ years of use, not days. If report volume ever
    // grows, move this into app_activity_summary's SQL like everything else.
    var rr=await sb.from('app_activity').select('user_email,action,created_at').eq('module','resreports').like('action','%:%').order('created_at',{ascending:false}).limit(1000);
    if(!rr.error) state.usageReports=rr.data||[];
  }catch(err){ state.usageErr=(err&&err.message)||'Could not load usage data.'; }
  if(state.currentTab==='admin' && (state.adminView==='usage'||state.adminView==='overview')) renderMain();
}
// The report breakdown lives behind a button, not inline — Francesco asked
// (12 Aug 2026): the who-ran-what lists only ever grow, and after a few months
// they would bury the person list the page exists for.
function admUsageReportsToggle(){ state.usageRepView=!state.usageRepView; renderMain(); }
function admUsageHTML(){
  var inRep=!!state.usageRepView;
  var head='<div class="adm-head"><h2>Usage</h2><div style="display:flex;gap:8px;">'
    +'<button class="btn btn-sm" onclick="admUsageReportsToggle()">'+(inRep?'&larr; Back to usage':'Reservation reports')+'</button>'
    +'<button class="btn btn-sm" onclick="admUsageLoad()">Refresh</button></div></div>'
    + (inRep ? admHowto('reports','Which reservation report gets used, and by whom. '
        +'<b>Built</b> = worked out on screen. <b>Excel</b> = took the spreadsheet away. '
        +'A report counted here was run at least once; the ones underneath have never been opened by anybody.','How to read this')
             : admHowto('usage','Every sign-in and every module open is recorded automatically. This screen is read-only &mdash; nothing here changes anyone&rsquo;s access, and removing a person from it is not possible because it is a record of what happened.','What this screen is'));
  if(inRep) return admUsageReportsHTML(head);
  if(state.usageErr) return '<div class="adm-wrap">'+head+'<div class="ppl-empty">Couldn&rsquo;t load the usage data — '+admEsc(state.usageErr)+'<br><br>If this is the first time, run <b>foh-app-activity.sql</b> once in Supabase, then tap Refresh.</div></div>';
  if(!state.usageSummary) return '<div class="adm-wrap">'+head+'<div class="loading">Loading…</div></div>';
  var people=state.usageSummary;
  if(!people.length) return '<div class="adm-wrap">'+head+'<div class="ppl-empty">Nothing recorded yet — usage starts counting from this build. Check back after the team has used the app.</div></div>';

  // ── the three numbers this screen exists to answer ──────────────────────
  // "Who is using the app" is not a list, it is a comparison: of the people you
  // gave access to, how many actually turned up. The list underneath could only
  // ever show the ones who DID — the people who never came are missing from it
  // by definition, which is exactly the group worth knowing about.
  var seen={};
  people.forEach(function(u){ seen[String(u.user_email||'').toLowerCase()]=u.last_seen; });
  var withAccess=(state.adminUsers||[]).filter(admCanSignIn);
  var active=0, stale=[], never=[];
  people.forEach(function(u){ var d=admDaysSince(u.last_seen); if(d!==null && d<7) active++; });
  withAccess.forEach(function(u){
    var ls=seen[String(u.email||'').toLowerCase()];
    if(!ls){ never.push(u); return; }
    var d=admDaysSince(ls);
    if(d!==null && d>=ADM_STALE_DAYS) stale.push(u);
  });
  var strip='<div class="us-strip">'
    + admUsStat(active, 'opened it this week', withAccess.length?('of '+withAccess.length+' with access'):'', false)
    + admUsStat(never.length, never.length===1?'has never opened it':'have never opened it', 'access granted, never used', never.length>0)
    + admUsStat(stale.length, 'not in over a month', 'last opened '+ADM_STALE_DAYS+'+ days ago', stale.length>0)
    +'</div>';

  // ── who has not been in ──
  // Named, not just counted: "2 people have never opened the app" is a fact he
  // can do nothing with until he knows which two.
  var quiet='';
  if(never.length || stale.length){
    quiet='<div class="adm-card"><div class="us-h">Not using it</div>';
    never.forEach(function(u){
      quiet+='<div class="us-quiet"><span><b>'+admEsc(u.name||u.email)+'</b> '+admEsc(u.email)+'</span>'
        +'<span class="us-tag us-tag-warn">never opened it</span></div>';
    });
    stale.forEach(function(u){
      var ls=seen[String(u.email||'').toLowerCase()];
      quiet+='<div class="us-quiet"><span><b>'+admEsc(u.name||u.email)+'</b> '+admEsc(u.email)+'</span>'
        +'<span class="us-tag">last in '+admEsc(admUsageAgo(ls))+'</span></div>';
    });
    quiet+='</div>';
  }

  // ── per-user summary (counted in SQL, complete for all time — see admUsageLoad) ──
  var rows=people.map(function(u){
    var mods=u.mods||{};
    // EVERY module the person has opened, most-used first — not the top three.
    // The cap was invisible: with real data most of the team hold seven modules
    // and several open all of them, so three chips silently hid more than half
    // of what this row is for. "Which modules does he use, and how much" is the
    // whole question the screen answers, and a truncated answer to it reads as
    // the missing ones never having been opened.
    var top=Object.keys(mods).sort(function(a,b){ return mods[b]-mods[a]; })
      .map(function(m){ return '<span class="us-mod">'+admEsc(admUsageModName(m))+' &middot; '+mods[m]+'</span>'; }).join('');
    return '<div class="us-row">'
      +'<div class="us-who"><b>'+admEsc(admUsageWho(u.user_email))+'</b><span>'+admEsc(u.user_email)+'</span></div>'
      +'<div class="us-fig"><em>Last seen</em><b>'+admEsc(admUsageAgo(u.last_seen))+'</b></div>'
      +'<div class="us-fig"><em>Sign-ins, 7 days</em><b>'+(u.logins7||0)+'</b></div>'
      +'<div class="us-fig"><em>Opens, all time</em><b>'+(u.events||0)+'</b></div>'
      +'<div class="us-mods">'+(top||'<span class="us-none">no modules opened yet</span>')+'</div></div>';
  }).join('');

  // ── short recent-activity list ──
  var recent=(state.usageRecent||[]).map(function(r){
    var what;
    if(r.action==='login') what='signed in';
    else if(r.action.indexOf('report:')===0 || r.action.indexOf('excel:')===0){
      var rid=r.action.slice(r.action.indexOf(':')+1);
      var rp=(typeof rrReport==='function')?rrReport(rid):null;
      what=(r.action.indexOf('excel:')===0?'downloaded':'built')+' <b>'+admEsc(rp?rp.name:rid)+'</b>';
    }
    else what='opened <b>'+admEsc(admUsageModName(r.module))+'</b>';
    return '<div class="ov-act-row"><span>'+admEsc(admUsageWho(r.user_email))+' &middot; '+what+'</span>'
      +'<span class="ov-act-ago">'+admEsc(admUsageAgo(r.created_at))+'</span></div>';
  }).join('');
  var totalEvents=people.reduce(function(a,u){ return a+(u.events||0); },0);
  return '<div class="adm-wrap">'+head+strip+quiet
    +'<div class="adm-card"><div class="us-h">By person <span>&middot; '+people.length+' people, '+totalEvents+' records all-time</span></div>'+rows+'</div>'
    +'<div class="adm-card"><div class="us-h">Recent activity</div>'+recent+'</div></div>';
}
function admUsStat(n, label, sub, flag){
  return '<div class="us-stat'+(flag?' flag':'')+'"><b>'+n+'</b><span>'+label+'</span>'
    + (sub?'<em>'+sub+'</em>':'') +'</div>';
}
// ── Reservation reports — its own page behind the button above (see
//    admUsageLoad for why this one tally lives in the browser) ──
function admUsageReportsHTML(head){
  if(!state.usageReports) return '<div class="adm-wrap">'+head+'<div class="loading">Loading…</div></div>';

  // Tally what was actually run.
  var byRep={};
  (state.usageReports||[]).forEach(function(r){
    var i=r.action.indexOf(':'), kind=r.action.slice(0,i), id=r.action.slice(i+1);
    if(kind!=='report' && kind!=='excel') return;
    var g=byRep[id]||(byRep[id]={runs:0,dl:0,who:{},last:r.created_at});
    if(kind==='report') g.runs++; else g.dl++;
    g.who[r.user_email]=(g.who[r.user_email]||0)+1;
    if(r.created_at>g.last) g.last=r.created_at;
  });

  // ── Start from the ELEVEN reports that exist, not from the rows in the table.
  // The old screen listed only reports somebody had already run, so a report
  // nobody has ever opened was invisible — and that is the one fact worth
  // having. Nicole picked these from a menu ([[reservations-reporting-nicole]]);
  // which of her picks went unused is the answer to "was it worth building".
  // Same defect class as the Usage list, which could only show people who came.
  var all=(typeof RR_REPORTS!=='undefined' && RR_REPORTS.length)
    ? RR_REPORTS.map(function(r){ return {id:r.id, name:r.name, blurb:r.blurb||''}; })
    // No registry loaded (foh-resreports.js absent) — fall back to what was run,
    // rather than claiming there are no reports.
    : Object.keys(byRep).map(function(id){ return {id:id, name:id, blurb:''}; });
  all.forEach(function(r){ var g=byRep[r.id]; r.runs=g?g.runs:0; r.dl=g?g.dl:0; r.who=g?g.who:{}; r.last=g?g.last:null; r.total=r.runs+r.dl; });

  var used=all.filter(function(r){ return r.total>0; }).sort(function(a,b){ return b.total-a.total; });
  var unused=all.filter(function(r){ return !r.total; });
  var peak=used.length?used[0].total:0;

  var strip='<div class="us-strip">'
    + admUsStat(used.length, 'of '+all.length+' ever used', (used.length?'the rest have never been opened':''), false)
    + admUsStat(unused.length, unused.length===1?'never run':'never run', 'built but not used', unused.length>0)
    + admUsStat(Object.keys((function(){var w={};all.forEach(function(r){Object.keys(r.who).forEach(function(e){w[e]=1;});});return w;})()).length,
        'people run them', 'across all reports', false)
    +'</div>';

  // A bar per report, scaled to the most-used one. The point of the bar is the
  // gap between the top report and the rest — a column of numbers hides it.
  var rows=used.map(function(r){
    var who=Object.keys(r.who).sort(function(a,b){ return r.who[b]-r.who[a]; })
      .map(function(e){ return '<span class="rp-who">'+admEsc(admUsageWho(e))+' &middot; '+r.who[e]+'</span>'; }).join('');
    return '<div class="rp-row">'
      +'<div class="rp-name"><b>'+admEsc(r.name)+'</b>'+(r.blurb?'<span>'+admEsc(r.blurb)+'</span>':'')+'</div>'
      +'<div class="rp-bar"><i style="width:'+(peak?Math.max(4,Math.round(r.total/peak*100)):0)+'%;"></i></div>'
      +'<div class="rp-figs">'
        +'<span><em>Built</em><b>'+r.runs+'</b></span>'
        +'<span><em>Excel</em><b>'+r.dl+'</b></span>'
        +'<span><em>Last used</em><b>'+admEsc(admUsageAgo(r.last))+'</b></span>'
      +'</div>'
      +'<div class="rp-whos">'+who+'</div></div>';
  }).join('');

  var unusedHTML='';
  if(unused.length){
    unusedHTML='<div class="adm-card"><div class="us-h">Never run <span>&middot; '+unused.length+' of '+all.length+'</span></div>'
      + unused.map(function(r){
          return '<div class="rp-dead"><b>'+admEsc(r.name)+'</b>'+(r.blurb?'<span>'+admEsc(r.blurb)+'</span>':'')+'</div>';
        }).join('')
      +'</div>';
  }

  // Ten, not thirty. The per-report table above already carries every total, so
  // this is only here to show the last few runs — at thirty rows it was longer
  // than the rest of the screen put together and buried the never-run list,
  // which is the part worth reading.
  var recent=(state.usageReports||[]).slice(0,10).map(function(r){
    var rid=r.action.slice(r.action.indexOf(':')+1);
    var rp=(typeof rrReport==='function')?rrReport(rid):null;
    var what=(r.action.indexOf('excel:')===0?'took the Excel of':'built')+' <b>'+admEsc(rp?rp.name:rid)+'</b>';
    return '<div class="ov-act-row"><span>'+admEsc(admUsageWho(r.user_email))+' &middot; '+what+'</span>'
      +'<span class="ov-act-ago">'+admEsc(admUsageAgo(r.created_at))+'</span></div>';
  }).join('');

  return '<div class="adm-wrap">'+head+strip
    + (used.length
        ? '<div class="adm-card"><div class="us-h">Used <span>&middot; most-run first</span></div>'+rows+'</div>'
        : '<div class="adm-card"><div class="ppl-empty">No report has been run yet — counting started 12 Aug 2026. All '+all.length+' are listed below.</div></div>')
    + unusedHTML
    + (recent?'<div class="adm-card"><div class="us-h">Recent report activity</div>'+recent+'</div>':'')
    +'</div>';
}

/* ===================================================================
   ADMIN → FEEDBACK — read what the team sent back from foh-feedback.html.
   One row per submission (app_feedback). Grouped by round, and within a round
   the answers that ask us to act are counted first, because that count IS the
   work list. Needs foh-app-feedback.sql run once; the tick and the "sent,
   nothing back yet" list additionally need foh-app-feedback-actions.sql.

   Rounds — their names, questions, labels and message copy — come from
   foh-rounds.js, shared with the questionnaire itself. This file used to hold
   its own half of that (FB_TOPIC_NAMES + FB_EMAIL) and could not see the other
   half, which is why the work list could only ever print a question NUMBER.
   =================================================================== */
var FB_ANSWER_COL={'Fix this':{bg:'#F7DED9',t:'#8A2A1A',b:'#D89C90'},
  "NO — there's a problem":{bg:'#F7DED9',t:'#8A2A1A',b:'#D89C90'},
  'Go ahead':{bg:'#DCE9F6',t:'#12456E',b:'#8FB6DA'},
  'Nice to have':{bg:'#FBF0D6',t:'#7A5500',b:'#DFC680'},
  'Not yet':{bg:'#FBF0D6',t:'#7A5500',b:'#DFC680'},
  'Agree, this is fine':{bg:'#E7F0E4',t:'#2E6B34',b:'#A8C6A4'},
  "Doesn't happen":{bg:'#EDE7DC',t:'#7A6B55',b:'#CBBBA2'},
  'Leave as is':{bg:'#EDE7DC',t:'#7A6B55',b:'#CBBBA2'}};
// A round we no longer have a definition for still has real answers in the
// table. Show its slug rather than hiding it: old feedback stays readable.
function admFbTopicName(t){ var r=FB_ROUNDS[t]; return (r&&r.name)||t||'—'; }
function admFbTopics(){ return Object.keys(FB_ROUNDS); }   // newest first — see foh-rounds.js
// ── Send a round ──
// The link is the whole product: foh-feedback.html?topic=<set>&who=<Name>. The
// "who" is only a label on their answers, so a typo is cosmetic, not broken.
// Send by email (the same edge function the Events module sends on) or open
// WhatsApp with the message written — WhatsApp needs a human to press send, so
// we never claim it has gone. See [[feedback-rounds-module]].
function admFbBase(){ return location.origin + location.pathname.replace(/[^\/]*$/, ''); }
function admFbUrl(topic, name){
  return admFbBase()+'foh-feedback.html?topic='+encodeURIComponent(topic)
    + (name ? '&who='+encodeURIComponent(name) : '');
}
// Default to the NEWEST round — the first key of FB_ROUNDS. This used to be
// hardcoded to 'events-20', so every send started by changing it away from the
// oldest, already-closed round.
function admFbS(){ state.fbSend = state.fbSend || { topic:admFbTopics()[0], email:'', phone:'' }; return state.fbSend; }
function admFbWho(){ var u=adminFind(admFbS().email); return (u&&u.name) ? u.name : ''; }
// Repaint ONLY the link line and the buttons — never re-render the card while
// he's typing in it.
function admFbPaintLink(){
  var el=document.getElementById('fb-link'); if(el) el.textContent = admFbUrl(admFbS().topic, admFbWho());
  var who=admFbWho(), why=document.getElementById('fb-why');
  ['fb-a-mail','fb-a-wa','fb-a-cp'].forEach(function(id){
    var b=document.getElementById(id); if(!b) return;
    b.disabled = !who;
    b.title = who ? '' : 'Choose a person first';
  });
  if(why) why.textContent = who
    ? 'Sending ' + admFbTopicName(admFbS().topic) + ' to ' + who + '.'
    : 'Choose a person first — the link carries their name, so their answers arrive with it.';
}
function admFbSet(f, v){ admFbS()[f]=v; admFbPaintLink(); }
function admFbSendHTML(){
  var s=admFbS();
  // The chosen person survives a re-render (it lives in state), so the buttons
  // must be painted from it HERE too — hardcoding disabled left them dead after
  // any repaint until he touched a dropdown again.
  var who=admFbWho();
  var dis=who?'':' disabled', tip=who?'':' title="Choose a person first"';
  var people=(state.adminUsers||[]).slice().sort(function(a,b){ return String(a.name||a.email).localeCompare(String(b.name||b.email)); });
  var topics=admFbTopics();
  var inp='width:100%;box-sizing:border-box;border:1.5px solid #e3d5c2;border-radius:8px;padding:9px 10px;font-family:inherit;font-size:13.5px;background:#fff;color:#2c1810;';
  var lbl='display:block;font-size:10.5px;letter-spacing:.08em;text-transform:uppercase;color:#4F4535;margin-bottom:4px;';
  return '<div style="background:#fbf7f1;border:1px solid #e3d5c2;border-radius:12px;padding:14px 16px;margin-bottom:18px;">'
    +'<div style="font-size:14.5px;font-weight:600;color:#400207;margin-bottom:2px;">Send a round</div>'
    +'<div style="font-size:12px;color:#4F4535;margin-bottom:11px;">They answer on their phone &mdash; no login. Their replies land below the moment they tap Send.</div>'
    +'<div style="display:flex;gap:10px;flex-wrap:wrap;">'
      +'<div style="flex:2;min-width:180px;"><label style="'+lbl+'" for="fb-topic">Which round</label>'
      +'<select id="fb-topic" style="'+inp+'" onchange="admFbSet(\'topic\',this.value)">'
      + topics.map(function(t){ return '<option value="'+admEsc(t)+'"'+(s.topic===t?' selected':'')+'>'+admEsc(admFbTopicName(t))+'</option>'; }).join('')
      +'</select></div>'
      +'<div style="flex:2;min-width:180px;"><label style="'+lbl+'" for="fb-who">Who</label>'
      +'<select id="fb-who" style="'+inp+'" onchange="admFbSet(\'email\',this.value)">'
      +'<option value="">Choose a person&hellip;</option>'
      + people.map(function(u){ return '<option value="'+admEsc(u.email)+'"'+(s.email===u.email?' selected':'')+'>'+admEsc(u.name||u.email)+'</option>'; }).join('')
      +'</select></div>'
      +'<div style="flex:1;min-width:150px;"><label style="'+lbl+'" for="fb-phone">Mobile <span style="text-transform:none;letter-spacing:0;">&mdash; for WhatsApp</span></label>'
      +'<input id="fb-phone" style="'+inp+'" value="'+admEsc(s.phone||'')+'" placeholder="05x xxx xxxx" onchange="admFbS().phone=this.value">'
      +'</div>'
    +'</div>'
    // Every send button is disabled until a person is chosen, and says why.
    // "Copy the link" used to be the odd one out — it skipped the check the
    // other two share, so copying without choosing anyone handed over a link
    // with no name on it and the answers arrived filed as "Anonymous".
    +'<div style="margin-top:11px;display:flex;gap:8px;flex-wrap:wrap;align-items:center;">'
      +'<button class="btn btn-sm" id="fb-a-mail" onclick="admFbEmail()"'+dis+tip+'>Send by email</button>'
      +'<button class="btn btn-sm" id="fb-a-wa" onclick="admFbWa()"'+dis+tip+'>Open WhatsApp</button>'
      +'<button class="btn btn-sm" id="fb-a-cp" onclick="admFbCopy()"'+dis+tip+'>Copy the link</button>'
      +'<span id="fb-why" style="font-size:11px;color:#4F4535;">'
        + admEsc(who ? 'Sending '+admFbTopicName(s.topic)+' to '+who+'.'
                     : 'Choose a person first — the link carries their name, so their answers arrive with it.')
      +'</span>'
    +'</div>'
    +'<div style="margin-top:9px;font-size:11px;color:#4F4535;word-break:break-all;" id="fb-link">'+admEsc(admFbUrl(s.topic, admFbWho()))+'</div>'
    +'</div>';
}
function admFbPickedOr(msg){
  var s=admFbS();
  // The link is built from whatever URL this page is open on, so sending from a
  // local preview mails out a http://localhost/... button that is DEAD in the
  // recipient's inbox. This is not hypothetical — it reached Valentina once
  // (16 Jul). Refuse here, at the choke point BOTH sends share, rather than
  // trusting anyone to notice which URL they happen to be on.
  if(/^(localhost|127\.|0\.0\.0\.0|\[?::1\]?$)/i.test(location.hostname)){
    toast('Not sent — you’re on the local preview, so the link would be dead on their phone. Open the real app and send from there.', true);
    return null;
  }
  if(!s.email){ toast(msg, true); var el=document.getElementById('fb-who'); if(el) el.focus(); return null; }
  var u=adminFind(s.email);
  return { email:s.email, name:(u&&u.name)||s.email, url:admFbUrl(s.topic, (u&&u.name)||''), topic:s.topic };
}
// A round MUST bring its own words. Both the email and the WhatsApp text were
// once hardcoded to "20 real enquiries" and sent with ANY round; that was fixed
// by giving every round its own copy — but the fix fell back to events-20's
// words for any round that had none, which quietly rebuilt the same bug for the
// next round written. There is no fallback now: no copy, no send, and it says so.
function admFbEmailFor(topic){ var r=FB_ROUNDS[topic]; return (r&&r.email)||null; }
function admFbEmailHTML(name, url, topic){
  var E=admFbEmailFor(topic);
  return '<div style="font-family:Georgia,serif;background:#F3EBDF;padding:26px 18px;">'
    +'<div style="max-width:520px;margin:0 auto;background:#FBF7F1;border:1px solid #E3D5C2;border-radius:16px;padding:28px 26px;">'
    +'<div style="font-size:19px;letter-spacing:6px;color:#400207;text-align:center;">R O B E R T O ’ S</div>'
    +'<p style="font-size:15px;color:#3A2A1E;line-height:1.6;margin:22px 0 0;">Ciao '+admEsc(String(name).split(' ')[0])+',</p>'
    + E.body.map(function(p){ return '<p style="font-size:14px;color:#3A2A1E;line-height:1.65;">'+p+'</p>'; }).join('')
    +'<div style="text-align:center;margin:24px 0 10px;"><a href="'+admEsc(url)+'" style="display:inline-block;background:#400207;color:#E8D9C7;padding:12px 30px;border-radius:22px;text-decoration:none;font-size:13.5px;letter-spacing:1px;">'+admEsc(E.cta)+'</a></div>'
    +'<p style="font-size:12px;color:#4F4535;text-align:center;">Tap an answer on each, then Send. You can stop and come back — nothing is lost.</p>'
    +'</div></div>';
}
// Record that a round went out, so the screen can tell him who has gone quiet.
// Best-effort and deliberately silent: the round HAS been sent by the time we
// get here, so a failure to log it must never be reported as a failure to send.
// If foh-app-feedback-actions.sql has not been run yet, this simply does nothing.
async function admFbLogSent(p, channel){
  try{
    await sb.from('app_feedback_sent').insert({
      topic:p.topic, who:p.name, email:p.email, channel:channel, sent_by:(state.userEmail||null)
    });
    admFbLoad();
  }catch(err){ /* never surfaced: the send itself already succeeded */ }
}
async function admFbEmail(){
  var p=admFbPickedOr('Choose who you’re sending to first'); if(!p) return;
  var E=admFbEmailFor(p.topic);
  if(!E){ toast('Not sent — this round has no email written for it yet. Add it to foh-rounds.js, or it would go out describing a different round.', true); return; }
  if(!confirm('Email the round to '+p.name+' ('+p.email+') now?')) return;
  var sender=state.userEmail||'fguarracino@robertos.ae';
  try{
    var r=await sb.functions.invoke('send-event-email', { body:{
      to:[p.email], reply_to:sender,
      subject:E.subject,
      html:admFbEmailHTML(p.name, p.url, p.topic)
    }});
    if(r.error || (r.data&&r.data.error)) throw (r.error||r.data.error);
    toast('Sent to '+p.email+' ✓ — their answers land here the moment they tap Send');
    admFbLogSent(p, 'email');
  }catch(err){
    toast('NOT sent — '+String(err&&err.message||err).slice(0,110), true);
  }
}
function admFbWa(){
  var p=admFbPickedOr('Choose who you’re sending to first'); if(!p) return;
  var E=admFbEmailFor(p.topic);
  if(!E){ toast('Not opened — this round has no message written for it yet. Add it to foh-rounds.js, or it would go out describing a different round.', true); return; }
  var d=String(admFbS().phone||'').replace(/[^0-9]/g,'');
  if(d.indexOf('00')===0) d=d.slice(2);
  if(d.length && d[0]==='0') d='971'+d.slice(1);
  if(d.length && d.length<=9) d='971'+d;
  var msg='Ciao '+String(p.name).split(' ')[0]+'! '+E.wa+'\n\n'
    +p.url+'\n\nTap an answer on each, then Send. A few minutes — Francesco';
  // No number on file just opens WhatsApp so he picks the chat himself. Either way
  // HE presses send in WhatsApp, so this never claims it has gone.
  window.open('https://wa.me/'+(d.length>=11?d:'')+'?text='+encodeURIComponent(msg), '_blank');
  toast(d.length>=11 ? 'WhatsApp opened for '+admFbS().phone+' — press send there to deliver it'
                     : 'WhatsApp opened — pick '+String(p.name).split(' ')[0]+' and press send');
  admFbLogSent(p, 'whatsapp');
}
function admFbCopy(){
  var p=admFbPickedOr('Choose who you’re sending to first — otherwise their answers arrive as “Anonymous”'); if(!p) return;
  (navigator.clipboard ? navigator.clipboard.writeText(p.url) : Promise.reject())
    .then(function(){ toast('Link for '+p.name+' copied — paste it wherever you like'); admFbLogSent(p, 'link'); })
    .catch(function(){ window.prompt('Copy this link:', p.url); admFbLogSent(p, 'link'); });
}
// Pages a .range() fetch past the 1000-row PostgREST cap — same shape as
// revFetchAllDaily / evFetchAllPaged elsewhere in the app. Without this, the
// admin feedback list (and the topic/who filters built from it) silently lost
// older survey rounds once total feedback passed a flat row cap.
async function admFbFetchAll(){
  var all=[], from=0, PAGE=1000;
  for(;;){
    var r=await sb.from('app_feedback').select('id,topic,who,answers,extra,created_at').order('created_at',{ascending:false}).range(from, from+PAGE-1);
    if(r.error) return { data:null, error:r.error };
    var rows=r.data||[];
    all=all.concat(rows);
    if(rows.length<PAGE) break;
    from+=PAGE;
  }
  return { data:all, error:null };
}
// The INBOX — what the team sent unprompted, through the "Tell us" button in
// EITHER app. Paged the same way and for the same reason: a flat cap is how
// this platform has lost rows three times, and this is the one table that only
// ever grows. See foh-app-feedback-inbox.sql and feedback-button.js.
async function admFbInboxFetchAll(){
  var all=[], from=0, PAGE=1000;
  for(;;){
    var r=await sb.from('app_feedback_inbox').select('id,app,screen,kind,body,who,build,device,shot,shots,created_at')
      .order('created_at',{ascending:false}).range(from, from+PAGE-1);
    if(r.error) return { data:null, error:r.error };
    var rows=r.data||[];
    all=all.concat(rows);
    if(rows.length<PAGE) break;
    from+=PAGE;
  }
  return { data:all, error:null };
}
async function admFbLoad(){
  state.fbRows=null; state.fbErr=null;
  if(state.currentTab==='admin' && (state.adminView==='feedback'||state.adminView==='overview')) renderMain();
  try{
    var r=await admFbFetchAll();
    if(r.error) throw r.error;
    state.fbRows=r.data||[];
  }catch(err){ state.fbErr=(err&&err.message)||'Could not load the feedback.'; }
  // The inbox is its own lane and its own failure. A missing table here (the
  // SQL not run yet) must never take the rounds down with it — the same rule
  // the work state and the send log already follow below.
  state.fbInbox=null; state.fbInboxErr=null;
  try{
    var ib=await admFbInboxFetchAll();
    if(ib.error) throw ib.error;
    state.fbInbox=ib.data||[];
  }catch(err){ state.fbInboxErr=(err&&err.message)||'Could not load the inbox.'; }
  // The work state and the send log are EXTRAS: if foh-app-feedback-status.sql
  // has not been run, the replies above still render exactly as they always did.
  // A missing table must never take the answers down with it.
  state.fbDone=null; state.fbSent=null; state.fbActionsErr=null;
  try{
    var d=await sb.from('app_feedback_work').select('topic,qkey,status,what_changed,commit_sha,build,check_line,verified_at,verified_by,verified_what,updated_at');
    if(d.error) throw d.error;
    state.fbDone=d.data||[];
    var s=await sb.from('app_feedback_sent').select('topic,who,email,sent_at').order('sent_at',{ascending:false});
    if(s.error) throw s.error;
    state.fbSent=s.data||[];
  }catch(err){ state.fbActionsErr=(err&&err.message)||'not available'; }
  // Questions we asked the sender, and their answers (foh-app-feedback-ask.sql).
  // Its own failure, like the extras above: a missing table hides the Ask box,
  // it never takes the inbox down with it.
  state.fbAsk=null;
  try{
    var qa=await sb.from('app_feedback_ask').select('id,topic,qkey,question,asked_by,asked_at,reply,replied_at').order('asked_at',{ascending:true});
    if(qa.error) throw qa.error;
    state.fbAsk=qa.data||[];
  }catch(err){ state.fbAsk=null; }
  if(state.currentTab==='admin' && (state.adminView==='feedback'||state.adminView==='overview')) renderMain();
}
function admFbDoneKey(t,q){ return t+'|'+q; }
function admFbWorkOf(t,q){
  var m=null;
  (state.fbDone||[]).forEach(function(d){ if(d.topic===t && String(d.qkey)===String(q)) m=d; });
  return m;
}
// ── "Done" was a claim ──────────────────────────────────────────────────────
// The old control was a tick: it asserted a thing was fixed and carried nothing
// behind it. Nothing else on this platform accepts a claim, and the team have no
// reason to believe this one either. So a fix now brings evidence, and the
// database refuses it otherwise (app_feedback_work_evidence_ck).
//
// What each state means, and what actually proves it:
//   progress — picked up. Claims nothing, so it needs nothing.
//   fixed    — shipped. Must say WHAT changed, WHICH build, and HOW to check it.
//              The app then compares that build against the one it is running,
//              so "live" is COMPUTED here, not claimed. That proves the code
//              SHIPPED. It does not prove the code WORKS.
//   verified — someone drove the real flow and saw it work. The only state that
//              claims it works, and it records what was driven so the claim can
//              be re-checked instead of taken on faith.
var FB_BUILD = (function(){
  var e = document.getElementById('foh-build');
  var m = e && /build\s+([0-9A-Za-z.\-]+)/.exec(e.textContent||'');
  return m ? m[1] : '';
})();
// "2026-07-17.2" -> comparable. Anything unparseable ranks lowest, so a bad
// stamp reads as "not live yet" rather than falsely claiming it is.
function admFbBuildRank(b){
  var m=/^(\d{4})-(\d{2})-(\d{2})\.(\d+)$/.exec(String(b||'').trim());
  return m ? (Number(m[1])*1e9+Number(m[2])*1e7+Number(m[3])*1e5+Number(m[4])) : -1;
}
function admFbIsLive(w){
  return !!w && admFbBuildRank(w.build)>-1 && admFbBuildRank(w.build)<=admFbBuildRank(FB_BUILD);
}
function admFbStatusPill(w){
  if(!w) return '';
  var st='font-size:10.5px;border-radius:10px;padding:2px 8px;white-space:nowrap;';
  if(w.status==='progress') return '<span style="'+st+'background:#FBF0D6;color:#7A5500;border:1px solid #DFC680;">in progress</span>';
  if(w.status==='verified') return admFbIsLive(w)
    ? '<span style="'+st+'background:#E7F0E4;color:#2E6B34;border:1px solid #A8C6A4;">&#10003; verified live &middot; '+admEsc(w.build)+'</span>'
    : '<span style="'+st+'background:#FBF0D6;color:#7A5500;border:1px solid #DFC680;">verified &middot; build '+admEsc(w.build||'?')+' not live yet</span>';
  return admFbIsLive(w)
    ? '<span style="'+st+'background:#DCE9F6;color:#12456E;border:1px solid #8FB6DA;">fixed &amp; live &middot; '+admEsc(w.build)+'</span>'
    : '<span style="'+st+'background:#EDE7DC;color:#4F4535;border:1px solid #CBBBA2;">fixed &middot; build '+admEsc(w.build||'?')+' not live yet</span>';
}
function admFbNeedsSQL(){
  if(state.fbActionsErr){ toast('Run foh-app-feedback-status.sql once in Supabase first — then this works.', true); return true; }
  return false;
}
// Recording a fix is a FORM in the panel (admFbPanelHTML), not a chain of three
// window.prompt boxes. The prompts asked for evidence about a question they did
// not show you, in a dialog you could not go back in, and told you off only
// after you had answered. The form keeps the question and their note on screen
// while you type, and Save says what is missing before you press it.
// Back to not-started. Our record of the work goes; what they said never does.
async function admFbReopen(topic, qkey, fromForm){
  if(admFbNeedsSQL()) return;
  if(!confirm('Put this back on the list as not started?\n\nWhat they said is untouched — only our record of the work goes, and it disappears from their status page.')) return;
  try{
    var r=await sb.from('app_feedback_work').delete().eq('topic',topic).eq('qkey',String(qkey));
    if(r.error) throw r.error;
    toast('Back on the list');
  }catch(err){ toast('Could not save that — '+String(err&&err.message||err).slice(0,90), true); }
  admFbLoad();
}
async function admFbSaveWork(row){
  row.done_by = state.userEmail||null;
  row.updated_at = new Date().toISOString();
  try{
    var r=await sb.from('app_feedback_work').upsert(row,{onConflict:'topic,qkey'});
    if(r.error) throw r.error;
    toast(row.status==='verified' ? 'Verified ✓ — they can see it, and how to check it'
        : row.status==='fixed' ? 'Recorded ✓ — it is on their status page now, with how to check it'
        : 'Marked as being worked on ✓');
  }catch(err){
    // The evidence constraint is the database refusing a claim. Say that, not a
    // Postgres string.
    var m=String(err&&err.message||err);
    toast(/evidence_ck/.test(m)
      ? 'Not saved — a fix needs what changed, the build, and how to check it. That is the whole point of it.'
      : 'Could not save that — '+m.slice(0,90), true);
  }
  admFbLoad();
}
// ── The fix brief ───────────────────────────────────────────────────────────
// Everything needed to DO the work already exists: the round, what they were
// asked, what the app does today, their note in their own words, and who asked.
// This assembles it into a brief that pastes straight to Claude, instead of
// Francesco retyping it out of two files.
// Notes go in VERBATIM, typos and all — the meaning is in their words.
// One item's part of a brief. Shared by the single-item and the many-item
// versions so they can never drift into describing the same work differently.
function admFbBriefBlock(topic, qkey, n){
  // An inbox item briefs from what they actually wrote plus the context the app
  // captured. Same shape as a round item's brief so a mixed batch reads as one
  // document — and the verbatim rule matters more here, not less: this is the
  // only description of the problem that exists.
  if(topic==='inbox'){
    var ib=admInboxRow(qkey);
    if(!ib) return null;
    var cur2=admFbWorkOf('inbox', qkey);
    var head2 = n ? ('--- ' + n + '. ' + String(ib.body||'').replace(/\s+/g,' ').slice(0,80) + ' ---')
                  : 'ITEM:  sent through the "Tell us" button';
    var o=[ head2,
      'SOURCE: the ' + (FB_APP_NAME[ib.app]||ib.app) + ' app, ' + (ib.kind==='problem'?'reported as a problem':'sent as an idea')
        + '   (record the fix against inbox / ' + ib.id + ')',
      '',
      'WHAT THEY WROTE (verbatim — their words, their spelling):',
      '  ' + String(ib.body||''),
      '',
      'WHO AND WHERE:',
      '  ' + (ib.who || 'anonymous') + ' — on ' + (ib.screen || 'an unnamed screen')
        + (ib.device?', '+ib.device:'') + (ib.build?', build '+ib.build:'') ];
    if(cur2 && cur2.status){
      o.push('', 'ALREADY RECORDED: ' + cur2.status + (cur2.build?' in build '+cur2.build:'')
        + (cur2.what_changed?' — "'+cur2.what_changed+'"':''));
    }
    return o.join('\n');
  }
  var round=FB_ROUNDS[topic];
  if(!round) return null;
  var it=round.items[fbKeyPos(round,qkey)];
  if(!it) return null;
  var strip=function(s){ return String(s||'').replace(/<[^>]+>/g,''); };
  var says=[];
  (state.fbRows||[]).forEach(function(r){
    if(r.topic!==topic) return;
    var a=(r.answers||{})[qkey];
    if(!a || !a.a || !FB_WORK_ANSWERS[a.a]) return;
    says.push('  - ' + (r.who||'someone') + ' answered "' + a.a + '"' + (a.note ? ' and wrote: "' + a.note + '"' : ''));
  });
  var cur=admFbWorkOf(topic,qkey);
  var head = n ? ('--- ' + n + '. ' + strip(it.label) + ' ---')
               : ('ITEM:  ' + strip(it.label));
  var out=[
    head,
    'ROUND: ' + (round.name||topic) + '   (record the fix against ' + topic + ' / ' + qkey + ')',
    '',
    'WHAT THEY WERE ASKED ABOUT:',
    '  ' + strip(it.said),
    '',
    'WHAT THE APP DOES TODAY (as the round describes it):',
    '  ' + strip(it.today),
    '',
    'WHAT THEY SAID (verbatim — their words, their spelling):',
    says.length ? says.join('\n') : '  (nobody flagged this one)'
  ];
  if(cur && cur.status){
    out.push('', 'ALREADY RECORDED: ' + cur.status + (cur.build?' in build '+cur.build:'')
      + (cur.what_changed?' — "'+cur.what_changed+'"':''));
  }
  return out.join('\n');
}
// The rules every brief ends with — said once, however many items it carries.
function admFbBriefRules(){
  return ['DONE MEANS, for each one:',
    '  1. Fixed, and proven by driving the real flow — not by a test that mocks it.',
    '  2. Live, with the build recorded against the round/item named above in',
    '     Admin -> Feedback (it refuses to save without what changed, the build,',
    '     and one line saying how they can check it).',
    '  3. That check-it line is what the person who asked sees on their status',
    '     page — it is what lets them catch us being wrong, so write it for them.',
    '',
    'HOUSE RULES: read the code and cite file:line; never ship an unverified',
    'number; never delete working capability to satisfy an audit.'].join('\n');
}
function admFbCopy2(txt, msg){
  (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject())
    .then(function(){ toast(msg); })
    .catch(function(){ window.prompt('Copy this:', txt); });
}
function admFbBrief(topic, qkey){
  var b=admFbBriefBlock(topic, qkey, 0);
  if(!b){ toast('That round is not in foh-rounds.js any more, so there is nothing to brief from.', true); return; }
  var txt=["Roberto's FOH — a fix the team asked for.", '', b, '', admFbBriefRules()].join('\n');
  (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject())
    .then(function(){ toast('Fix brief copied — paste it to Claude'); })
    .catch(function(){ window.prompt('Copy this brief:', txt); });
}
// ── Ticking several at once ─────────────────────────────────────────────────
// He fixes in batches, so briefing one item at a time meant pasting the same
// preamble over and over. Tick what you are taking on and get ONE prompt.
function admFbPickKey(t,q){ return t+'|'+q; }
function admFbPicked(){ state.fbPick = state.fbPick || {}; return state.fbPick; }
function admFbPickToggle(t,q,on){
  var p=admFbPicked(), k=admFbPickKey(t,q);
  if(on) p[k]={topic:t, qkey:q}; else delete p[k];
  admFbPaintPick();                    // NEVER renderMain() — see admFbPaintPick
}
function admFbPickClear(){
  state.fbPick={};
  var boxes=document.querySelectorAll('#fb-list input[type="checkbox"]');
  for(var i=0;i<boxes.length;i++) boxes[i].checked=false;
  admFbPaintPick();
}
// One builder, used both when the whole screen renders and when a tick updates
// the bar in place — so the two can never disagree about what is selected.
function admFbPickBarHTML(){
  var n=admFbPickList().length;
  if(!n) return '';
  return '<span style="font-size:13px;flex:1;min-width:150px;"><b>'+n+'</b> ticked'
      +(n===1?'':' &mdash; one brief, '+n+' separate fixes')+'</span>'
    +'<button class="btn btn-sm" style="text-transform:none;letter-spacing:0;background:#E8D9C7;color:#400207;border-color:#E8D9C7;" onclick="admFbBriefMany()">Copy one brief for all '+n+'</button>'
    +'<button class="btn btn-sm" style="text-transform:none;letter-spacing:0;background:transparent;color:#E8D9C7;border-color:rgba(232,217,199,.4);" onclick="admFbPickClear()">Clear</button>';
}
// Repaint ONLY the bar. Re-rendering the list on every tick threw away the
// checkbox the user was about to click next, so ticking two in a row registered
// one — the same trap as typing in the panel form.
function admFbPaintPick(){
  var bar=document.getElementById('fb-pickbar'); if(!bar) return;
  var inner=admFbPickBarHTML();
  bar.innerHTML=inner;
  bar.style.display = inner ? 'flex' : 'none';
}
function admFbPickList(){
  var p=admFbPicked(); return Object.keys(p).map(function(k){ return p[k]; });
}
// One brief from any set of items. Shared by the ticked-selection brief and the
// whole-round brief, so the two can never drift into saying different things.
function admFbBriefFrom(list, done){
  if(!list.length) return;
  // Same order as the screen, so the brief reads the way it looks.
  var blocks=[], n=0;
  list.forEach(function(x){
    var b=admFbBriefBlock(x.topic, x.qkey, n+1);
    if(b){ n++; blocks.push(b); }
  });
  if(!n){ toast('Nothing to brief — those rounds are no longer in foh-rounds.js.', true); return; }
  var txt=["Roberto's FOH — " + n + (n===1?" fix":" fixes") + " the team asked for, in one go.", '',
           'Each one below is a separate request with its own round and item. Fix them',
           'independently; do not merge them into one change.', '',
           blocks.join('\n\n'), '', admFbBriefRules()].join('\n');
  admFbCopy2(txt, done||(n+' items copied as one brief — paste it to Claude'));
}
function admFbBriefMany(){ admFbBriefFrom(admFbPickList()); }
// Every item in one round, in one tap. Ticking 14 boxes to brief a round he was
// always going to brief whole is work the screen should have done for him.
function admFbBriefRound(t){
  // Only what still needs doing. Briefing items that are already fixed and live
  // would ask for work that exists — the fastest way to undo something.
  var list=((state.fbItemsByTopic&&state.fbItemsByTopic[t])||[])
    .filter(function(i){ return i.st==='open'||i.st==='prog'; });
  if(!list.length){ toast('Nothing left to brief in that round — it is all fixed and live.', true); return; }
  admFbBriefFrom(list.map(function(i){ return {topic:i.topic, qkey:i.qkey}; }),
    list.length+' items copied as one brief — paste it to Claude');
}
// ── Their status link ───────────────────────────────────────────────────────
// One unguessable token per person, so they can look any time, without asking
// and without a login. Needs foh-app-feedback-status.sql.
async function admFbStatusUrl(who, create){
  var g=await sb.from('app_feedback_people').select('token').eq('who',who).limit(1);
  if(g.error) throw g.error;
  var tok=(g.data&&g.data[0]&&g.data[0].token)||null;
  if(!tok && create!==false){
    var ins=await sb.from('app_feedback_people').insert({who:who}).select('token');
    if(ins.error) throw ins.error;
    tok=ins.data&&ins.data[0]&&ins.data[0].token;
  }
  var url=tok ? admFbBase()+'foh-feedback-status.html?t='+encodeURIComponent(tok) : '';
  state.fbTok=state.fbTok||{}; state.fbTok[who]=url;
  return url;
}
async function admFbStatusLink(who){
  if(!who){ toast('No name on that reply, so there is nobody to give a link to.', true); return; }
  try{
    var url=await admFbStatusUrl(who);
    if(!url) throw new Error('no token came back');
    (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject())
      .then(function(){ toast(who+'’s status link copied — it stays current, they can keep it'); })
      .catch(function(){ window.prompt('Their status link:', url); });
  }catch(err){
    toast('Could not make that link — run foh-app-feedback-status.sql once, then try again.', true);
  }
}
function admFbPill(a){
  var c=FB_ANSWER_COL[a]||FB_ANSWER_COL["Doesn't happen"];
  return '<span style="font-size:11px;background:'+c.bg+';color:'+c.t+';border:1px solid '+c.b+';border-radius:10px;padding:2px 9px;white-space:nowrap;">'+admEsc(a)+'</span>';
}
// ── Who actually said what ──────────────────────────────────────────────────
// One person answering a round TWICE is normal: the page invites it ("reopen
// this page and send it again"), and stopping halfway on a phone and finishing
// later produces exactly that. Each send is its own row, so counting rows
// counted Andrea twice — the round showed "flagged by 2" with his name listed
// twice directly underneath it.
// Rows arrive newest-first, so the first row we see for a person is their
// latest: keep that, and mark the rest as superseded. Nothing is deleted —
// the older submission stays on screen, just not counted.
// ⚠ EXPECTS ROWS NEWEST-FIRST. It keeps the FIRST row it sees per person and
// marks the rest as superseded, so the ordering IS the "latest" rule — there is
// no date comparison here to fall back on. admFbLoad satisfies this with
// .order('created_at',{ascending:false}); change that sort and every person's
// OLDEST answer silently becomes their current one. That inverts the thing this
// screen exists to get right: someone who asked for a fix and later said "leave
// it" would stay on the work list forever, and someone who escalated would drop
// off it. Verified 18 Jul 2026 — feed it oldest-first and it does exactly that.
function admFbLatest(rows){
  var seen={}, out=[];
  rows.forEach(function(r){
    // Anonymous rows have no name to match on, so they can never be merged —
    // key them by row id and each one stands alone.
    var k = (r.who && String(r.who).trim()) ? 'w:'+String(r.who).trim().toLowerCase() : 'id:'+r.id;
    if(seen[k]){ out.push({row:r, latest:false, dupOf:seen[k]}); }
    else { seen[k]=r; out.push({row:r, latest:true, again:0}); }
  });
  var n={};
  out.forEach(function(o){ var k=(o.row.who&&String(o.row.who).trim())?String(o.row.who).trim().toLowerCase():null; if(k) n[k]=(n[k]||0)+1; });
  out.forEach(function(o){ var k=(o.row.who&&String(o.row.who).trim())?String(o.row.who).trim().toLowerCase():null; o.again = k?n[k]:1; });
  return out;
}

/* ── The screen ──────────────────────────────────────────────────────────────
   Two jobs, and they were fighting each other: SCAN (what does the team need
   from me?) and ACT (work one item). Everything used to be on one plane — every
   row carried four shouting buttons, forty on screen, and recording a fix meant
   three window.prompt boxes with the question you were answering about nowhere
   in sight.

   Now: a quiet list you read at a glance — the colour down the left IS the
   state, and there is not a single button on a row — and one item at a time in
   a panel, with a real form. Same pattern the Control Centre already uses for
   people: the row is a door, not a control surface.

   "Send a round" is a button, not a permanent card: he sends rarely and reads
   constantly, and that card was pushing the actual work below the fold.
   ────────────────────────────────────────────────────────────────────────── */
var FB_STATE_LABEL={ ok:'verified live', ship:'fixed, live', prog:'being worked on', open:'not started' };
// What the row says, in the words that are actually true for THIS item. A state
// derived from a follow-up round has no build behind it, so it must never
// borrow "verified live" — that would be the unearned claim we just removed.
// It says who confirmed it instead, which is stronger anyway: the person who
// asked, not us.
// `short` is the LIST's version: same words, without the build number. The build
// repeated identically down every row and is our vocabulary, not theirs — it
// belongs in the panel, where it can be read once and acted on.
function admFbStateLabel(t,q,short){
  if(admFbWorkOf(t,q)) return FB_STATE_LABEL[admFbStateOf(t,q)];
  var c=admFbClosed(t,q);
  if(c && c.rejected) return '⚠ '+admEsc(String(c.rejectedBy).split(' ')[0])+' says we got it wrong';
  if(c && c.confirmedBy) return '✓ '+admEsc(String(c.confirmedBy).split(' ')[0])+' confirmed it';
  var sh=(typeof fbShipped==='function') ? fbShipped(t,q) : null;
  if(sh && admFbIsLive(sh)) return short ? 'fixed, live' : 'fixed, live · '+admEsc(sh.build);
  if(c) return 'fixed — told them';
  return FB_STATE_LABEL.open;
}
var FB_STATE_COL={ ok:'#5C9463', ship:'#7FA6CC', prog:'#D9B45B', open:'#C9BBA3' };
// The app-wide .btn is uppercase with 0.15em tracking. This screen is written in
// sentences, and uppercase sentences read as shouting — every button here opts out.
var FB_NOSHOUT='text-transform:none;letter-spacing:0;font-size:12px;';
// What the person who ASKED said about the item that closed this one. Their
// latest submission only — the same rule everything else counts by.
function admFbAnswerTo(topic, qkey){
  var rows=(state.fbRows||[]).filter(function(r){ return r.topic===topic; });
  for(var i=0;i<rows.length;i++){                      // newest first
    var a=(rows[i].answers||{})[qkey];
    if(a && a.a) return { a:a.a, who:rows[i].who };
  }
  return null;
}
// Was this closed by a later round saying so — and did they agree?
// Nine of Andrea's eleven were fixed, shipped and described to him in round 2,
// and he answered "Agree, this is fine" on every one. The screen still called
// them "not started", because nothing linked the rounds. It does now (fixes:).
// The claim is never ours alone: if they answered "NO — there's a problem" it
// goes straight back to open, because they are the only ones who can say.
function admFbClosed(t,q){
  var c=(typeof fbClosedBy==='function') ? fbClosedBy(t,q) : null;
  if(!c) return null;
  var ans=admFbAnswerTo(c.topic, c.qkey);
  c.confirmedBy = (ans && ans.a===FB_A.FINE) ? (ans.who||'they') : null;
  // They looked at our fix and said we got it wrong. That outranks everything,
  // including a shipped: declaration — we do not get to keep calling it fixed.
  c.rejected    = !!(ans && ans.a===FB_A.PROB);
  c.rejectedBy  = c.rejected ? (ans.who||'they') : null;
  return c;
}
// One item's state. This is the ONLY place the four states are decided, so the
// list, the bar and the panel can never disagree.
// A recorded work row always WINS over what a round claims — an explicit fact
// beats an inferred one.
function admFbStateOf(t,q){
  var w=admFbWorkOf(t,q);
  if(w){
    if(w.status==='progress') return 'prog';
    if(w.status==='verified' && admFbIsLive(w)) return 'ok';
    return 'ship';                     // fixed, or verified-but-not-live-yet
  }
  // What the person who ASKED said about our fix outranks anything we declare
  // about ourselves. If they confirmed it, that is the strongest state there is;
  // if they told us we got it wrong, it goes back to open no matter what the
  // code claims. Only then do we fall back to our own shipped: declaration.
  var c=admFbClosed(t,q);
  if(c && c.rejected) return 'open';
  if(c && c.confirmedBy) return 'ok';
  // Fixed by shipped code (the item declares it, verified against the source).
  // No follow-up round has confirmed it yet — so "fixed, live", never "verified".
  var sh=(typeof fbShipped==='function') ? fbShipped(t,q) : null;
  if(sh && admFbIsLive(sh)) return 'ship';
  if(c) return 'ship';                                 // told them, no answer yet
  return 'open';
}
// The number a HUMAN reads for an item. The answer key may be a stable id like
// "lead-source" on newer rounds — that is plumbing and must never reach a screen.
// Falls back to the key itself for a round we no longer ship.
function admFbItemNo(topic, qkey){
  var r=FB_ROUNDS[topic];
  if(!r) return qkey;
  var i=fbKeyPos(r, qkey);
  return (i<9999) ? (i+1) : qkey;
}
function admFbSel(){ return state.fbSel||null; }
function admFbOpen(t,q){
  state.fbSel={topic:t, qkey:String(q)};
  var w=admFbWorkOf(t,q)||{};
  // The form is a draft held in state, so a repaint never loses what he typed.
  state.fbForm={
    status: w.status || 'open',
    what_changed: w.what_changed||'', check_line: w.check_line||'',
    build: w.build||'', verified_what: w.verified_what||''
  };
  renderMain();
}
function admFbClose(){ state.fbSel=null; state.fbForm=null; renderMain(); }
function admFbSetFilter(f){ state.fbFilter=f; state.fbSel=null; renderMain(); }
function admFbToggleSend(){ state.fbSendOpen=!state.fbSendOpen; renderMain(); }
// A round is one row until you ask for it. Rounds only grow, and a flat list of
// every item anyone ever asked for is an archive pretending to be a worklist.
// state holds the EXCEPTIONS to the default, so the default can keep changing
// (an item moving to "not started" opens its round) without fighting a stored
// open/shut flag from last week.
function admFbRoundShut(t){ return !!(state.fbRoundShut||{})[t]; }
function admFbRoundForced(t){ return !!(state.fbRoundOpen||{})[t]; }
function admFbToggleRound(t){
  var openNow=admFbRoundIsOpen(t);
  state.fbRoundShut=state.fbRoundShut||{}; state.fbRoundOpen=state.fbRoundOpen||{};
  if(openNow){ state.fbRoundShut[t]=1; delete state.fbRoundOpen[t]; }
  else { state.fbRoundOpen[t]=1; delete state.fbRoundShut[t]; }
  renderMain();
}
// Open by default when it needs him, or when the item he is working on lives
// here — never make him hunt for the row whose panel is already on screen.
function admFbRoundIsOpen(t){
  if(admFbRoundForced(t)) return true;
  if(admFbRoundShut(t)) return false;
  var sel=admFbSel(); if(sel && sel.topic===t) return true;
  return !!(state.fbNeedy||{})[t];
}
// The tick boxes were a permanent column for an occasional job. Leaving the mode
// clears the ticks too — a tick you cannot see is a tick you will forget you set.
function admFbToggleSelMode(){
  state.fbSelMode=!state.fbSelMode;
  if(!state.fbSelMode) state.fbPick={};
  renderMain();
}
// Move the item between states. Not typing, so a repaint is safe here.
function admFbSetStatus(k){
  var f=state.fbForm; if(!f) return;
  // Default the build to the one we are RUNNING the moment it is claimed fixed.
  // Without this the box shows a build while the value behind it is empty, so
  // Save says "needs the build" pointing at a filled-in field — the screen
  // arguing with itself. What is displayed and what is checked must be one value.
  if((k==='fixed'||k==='verified') && !String(f.build||'').trim()) f.build=FB_BUILD;
  f.status=k;
  renderMain();
}
// Typing must NEVER re-render the panel — it would throw him out of the box
// mid-sentence. Only the Save button and its reason repaint.
function admFbFormSet(field, v){
  if(!state.fbForm) return;
  state.fbForm[field]=v;
  admFbPaintSave();
}
// What is still missing before this stops being a claim. Returns [] when the
// evidence is complete — the same rule the database enforces, said in advance
// instead of after the fact.
function admFbMissing(){
  var f=state.fbForm||{}, m=[];
  if(f.status==='progress' || f.status==='open') return m;
  if(!String(f.what_changed||'').trim()) m.push('what changed');
  if(!String(f.check_line||'').trim()) m.push('how they check it');
  if(!String(f.build||'').trim()) m.push('the build');
  if(f.status==='verified' && !String(f.verified_what||'').trim()) m.push('what you drove');
  return m;
}
// Whether Save can do anything, and what to say either way. One place, so the
// button and its reason can never disagree — and so "Not started" on an item we
// never started means there is nothing to save, rather than a Save that fires a
// confirm dialog about removing work that does not exist.
function admFbSaveState(){
  var f=state.fbForm||{}, s=admFbSel();
  var w=s?admFbWorkOf(s.topic,s.qkey):null;
  if(f.status==='open'){
    return w ? {ok:true, why:'Saving puts it back on the list &mdash; what they said is untouched.'}
             : {ok:false, why:'Nothing to save yet &mdash; say where it&rsquo;s got to.'};
  }
  var m=admFbMissing();
  if(m.length) return {ok:false, why:'Needs '+admEsc(m.join(', '))+' &mdash; without it this is the tick we just removed.'};
  return {ok:true, why:'They see this the moment you save.'};
}
function admFbPaintSave(){
  var b=document.getElementById('fb-save'), why=document.getElementById('fb-why-save');
  if(!b) return;
  var v=admFbSaveState();
  b.disabled = !v.ok;
  b.title = v.ok ? '' : v.why.replace(/&[a-z]+;/g,'');
  if(why) why.innerHTML = '<span style="color:'+(v.ok?'#9c8a72':'#7A2430')+';">'+v.why+'</span>';
}
async function admFbSaveForm(){
  var s=admFbSel(), f=state.fbForm;
  if(!s || !f) return;
  if(admFbMissing().length) return;                 // the button is already off
  if(admFbNeedsSQL()) return;
  if(f.status==='open'){ await admFbReopen(s.topic, s.qkey, true); return; }
  var row={ topic:s.topic, qkey:s.qkey, status:f.status };
  if(f.status!=='progress'){
    row.what_changed=String(f.what_changed).trim();
    row.check_line=String(f.check_line).trim();
    row.build=String(f.build).trim();
  }
  if(f.status==='verified'){
    row.verified_what=String(f.verified_what).trim();
    row.verified_by=state.userEmail||null;
    row.verified_at=new Date().toISOString();
  }
  await admFbSaveWork(row);
}
function admFbBar(items){
  var n={ok:0,ship:0,prog:0,open:0}, t=items.length;
  items.forEach(function(i){ n[i.st]++; });
  if(!t) return {n:n, html:''};
  var bar='<div style="display:flex;height:7px;border-radius:4px;overflow:hidden;margin:13px 0 8px;background:#EDE7DC;">'
    + ['ok','ship','prog','open'].map(function(k){
        return n[k] ? '<i style="display:block;width:'+(n[k]/t*100)+'%;background:'+FB_STATE_COL[k]+';"></i>' : '';
      }).join('')
    + '</div>'
    // Only the states that actually exist, each carrying its count. Naming a
    // state that is empty teaches a word the screen never uses, and a legend
    // without numbers makes you count the bar by eye.
    + '<div style="display:flex;gap:14px;flex-wrap:wrap;font-size:11px;color:#4F4535;">'
    + ['ok','ship','prog','open'].filter(function(k){ return n[k]; }).map(function(k){
        return '<span style="display:inline-flex;align-items:center;gap:5px;"><i style="width:8px;height:8px;border-radius:2px;background:'+FB_STATE_COL[k]+';display:inline-block;"></i><b style="color:#4a3b2a;font-weight:600;">'+n[k]+'</b> '+FB_STATE_LABEL[k]+'</span>';
      }).join('')
    + '</div>';
  return {n:n, html:bar};
}
function admFbPanelHTML(){
  var s=admFbSel(); if(!s) return '';
  var isInbox = s.topic==='inbox';
  var ib = isInbox ? admInboxRow(s.qkey) : null;
  var round=isInbox?null:FB_ROUNDS[s.topic], f=state.fbForm||{};
  var it=round ? round.items[fbKeyPos(round,s.qkey)] : null;
  var strip=function(x){ return String(x||''); };
  var lbl='font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:#4F4535;margin:15px 0 4px;';
  var inp='width:100%;box-sizing:border-box;border:1.5px solid #e3d5c2;border-radius:8px;padding:8px 10px;font-family:Arial,sans-serif;font-size:12.5px;background:#fff;color:#2c1810;resize:vertical;';
  var hint='font-size:11px;color:#4F4535;margin-top:4px;line-height:1.45;';

  // Everyone who flagged it, and what they wrote.
  var says=[];
  (state.fbRows||[]).forEach(function(r){
    if(isInbox || r.topic!==s.topic) return;
    var a=(r.answers||{})[s.qkey];
    if(!a||!a.a||!FB_WORK_ANSWERS[a.a]) return;
    says.push({who:r.who||'someone', a:a.a, note:a.note});
  });

  // top:64px clears the app's own sticky .topbar (52px, z-index 100) — at
  // top:12px the panel slid UNDER it and the item's title and close button were
  // hidden behind the nav. max-height + overflow keep a long panel on screen
  // and scrolling inside itself instead of running off the bottom.
  // ── An inbox item ──
  // The panel's whole top half is "what we asked and what they answered". An
  // inbox item has no question: their sentence IS the item, so it becomes the
  // title, and the context the app captured (which screen, which app, which
  // build, which device) takes the place of the round's framing. Everything
  // below — the state, the evidence, Save — is the same code, on purpose.
  if(isInbox){
    if(!ib) return '<div style="background:#fbf7f1;border:1px solid #e3d5c2;border-radius:12px;padding:16px;">'
      +'<div style="font-size:13px;color:#4F4535;">That message is not in the list any more. <button class="btn btn-sm" style="'+FB_NOSHOUT+'" onclick="admFbClose()">Close</button></div></div>';
    var meta=[ (FB_APP_NAME[ib.app]||ib.app||'—')+' app', ib.screen||null, ib.device||null,
               ib.build?('build '+ib.build):null, admUsageAgo(ib.created_at) ].filter(Boolean);
    var hi='<div style="background:#fbf7f1;border:1px solid #e3d5c2;border-radius:12px;padding:16px;align-self:start;position:sticky;top:64px;max-height:calc(100vh - 80px);overflow-y:auto;">'
      +'<div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start;">'
        +'<div><div style="font-size:10.5px;letter-spacing:.1em;text-transform:uppercase;color:#4F4535;">'
        + (ib.kind==='problem'?'Something&rsquo;s wrong':'An idea') +' &middot; '+admEsc(ib.who||'Anonymous')+'</div>'
        +'<h3 style="font-size:15.5px;color:#400207;margin:5px 0 0;font-weight:600;line-height:1.45;white-space:pre-wrap;">'+admEsc(ib.body)+'</h3></div>'
        +'<button class="btn btn-sm" style="background:transparent;border-color:transparent;color:#4F4535;" onclick="admFbClose()" aria-label="Close">&#10005;</button>'
      +'</div>'
      +'<div style="'+lbl+'">Where they were</div>'
      +'<div style="font-size:12.5px;color:#4a3b2a;line-height:1.6;">'+admEsc(meta.join(' · '))+'</div>';
    // ── Their photo ──
    // The bucket is private, so there is no URL to print: the image arrives only
    // through a short-lived signed link this signed-in session mints. Fetched
    // after the panel paints (admFbShotPaint) rather than blocking the render on
    // a network call — the words are the point and must never wait on a picture.
    // Several since 17 Dec 2026 (inbox 7dda31d6): `shots` holds them all, `shot`
    // only the first. Rows sent before that have `shot` alone.
    var ibShots=admFbShotsOf(ib);
    if(ibShots.length){
      hi+='<div style="'+lbl+'">What they were looking at'+(ibShots.length>1?' &middot; '+ibShots.length+' photos':'')+'</div>'
        +ibShots.map(function(p,i){
          return '<div id="fb-shot-box-'+i+'" style="font-size:12px;color:#4F4535;'+(i?'margin-top:12px;':'')+'">Loading '+(ibShots.length>1?'photo '+(i+1):'the photo')+'&hellip;</div>';
        }).join('');
      ibShots.forEach(function(p,i){ admFbShotPaint(p,'fb-shot-box-'+i); });
    }
    if(!ib.who){
      hi+='<div style="'+hint+'">Sent without a name, so there is nobody to tell when it&rsquo;s fixed &mdash; and no status link. That was their choice to make.</div>';
    }
    // ── Delete ──
    // Everywhere else on this screen, what a person said is theirs and cannot be
    // removed — "Back on the list" only ever deletes OUR record of the work. This
    // is the one exception, and it exists for a plain reason: Francesco tests
    // this button himself, and his own test messages should not sit in the work
    // list forever pretending to be the team.
    // So it is a panel action behind a confirm, not a quiet ✕ on the row: the row
    // is a door, and a delete you can hit while scanning is a delete you will hit
    // by accident. The confirm names who sent it, because the moment it is not
    // one of his own tests, this is somebody's message.
    // ── Their status link ──
    // The check line we write is worth nothing if the person who asked cannot
    // reach it — and until now they could not. The only "Copy their status link"
    // button lived in the ROUNDS lane, beside someone who had answered a round.
    // Anyone who pressed "Tell us" never appears there, so every inbox sender
    // — the people most likely to ask again — had a status page with no door.
    // Found on 20 Aug when Jins asked for Reda on the closing report: the fix was
    // recorded with a check line he had no way of ever seeing.
    // Same function, same token, same link that stays current; only the door was
    // missing. Hidden when they sent it without a name, because then there is
    // nobody to give it to — which the line just above already says.
    var link = ib.who ? ('<div style="border-top:1px solid #f1e9da;margin-top:13px;padding-top:11px;">'
      +'<button class="btn btn-sm" style="'+FB_NOSHOUT+'" onclick="admFbStatusLink(\''+admEsc(ib.who)+'\')">Copy '+admEsc(String(ib.who).trim().split(/\s+/)[0])+'&rsquo;s status link</button>'
      +'<div style="'+hint+'">Their own page, no login needed. It shows what changed and how to check it, and it keeps itself current — send it once.</div>'
      +'</div>') : '';
    var del='<div style="border-top:1px solid #f1e9da;margin-top:13px;padding-top:11px;">'
      +'<button class="btn btn-sm" style="'+FB_NOSHOUT+'background:transparent;border:1px solid #E0C4BE;color:#8A2A1A;border-radius:8px;" onclick="admInboxDelete(\''+admEsc(ib.id)+'\')">Delete this message</button>'
      +'<div style="'+hint+'">For your own test messages. It cannot be undone, and if someone sent it, it goes from their status page too.</div>'
      +'</div>';
    return hi + admFbAskHTML(ib, lbl, inp, hint) + admFbStateFormHTML(s, f, lbl, inp, hint, link + del);
  }

  var h='<div style="background:#fbf7f1;border:1px solid #e3d5c2;border-radius:12px;padding:16px;align-self:start;position:sticky;top:64px;max-height:calc(100vh - 80px);overflow-y:auto;">'
    +'<div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start;">'
      +'<div><div style="font-size:10.5px;letter-spacing:.1em;text-transform:uppercase;color:#4F4535;">'+admEsc(admFbTopicName(s.topic))+' &middot; item '+admEsc(admFbItemNo(s.topic,s.qkey))+'</div>'
      +'<h3 style="font-size:16.5px;color:#400207;margin:5px 0 0;font-weight:600;line-height:1.35;">'+admEsc((it&&it.label)||('Question '+s.qkey))+'</h3></div>'
      +'<button class="btn btn-sm" style="background:transparent;border-color:transparent;color:#4F4535;" onclick="admFbClose()" aria-label="Close">&#10005;</button>'
    +'</div>';

  if(it){
    h+='<div style="'+lbl+'">What they were asked</div><p style="font-size:13px;color:#2c1810;line-height:1.5;margin:0;">'+strip(it.said)+'</p>'
      +'<div style="'+lbl+'">What the app does today</div><p style="font-size:12.5px;color:#4a3b2a;line-height:1.6;margin:0;">'+strip(it.today)+'</p>';
  }else{
    h+='<div style="'+lbl+'">This round is no longer in foh-rounds.js</div>'
      +'<p style="font-size:12.5px;color:#4F4535;line-height:1.6;margin:0;">Their answer is kept, but we can&rsquo;t say what the question was.</p>';
  }

  h+='<div style="'+lbl+'">What they said</div>';
  h+= says.length ? says.map(function(x){
        return '<div style="background:#f7f2e8;border-radius:8px;padding:9px 11px;margin-bottom:6px;font-size:12.5px;color:#4a3b2a;line-height:1.55;">'
          + (x.note?'&ldquo;'+admEsc(x.note)+'&rdquo;':'<i style="color:#4F4535;">No note.</i>')
          + '<span style="display:block;font-size:11px;color:#4F4535;margin-top:4px;">&mdash; '+admEsc(x.who)+', answered &ldquo;'+admEsc(x.a)+'&rdquo;</span></div>';
      }).join('') : '<div style="font-size:12px;color:#4F4535;">Nobody flagged this one.</div>';

  // ── Already fixed by shipped code? Say so, with the evidence ──
  // Valentina's nine were fixed in the Events module (verified in the source),
  // but she has no follow-up round to confirm in — so this is "fixed, live" and
  // the honest next step is to send her a round when you want her to check it.
  // Once they have answered on it, THEIR verdict is the story — not our
  // declaration — so the shipped box stands down and the box below takes over.
  var verdict=admFbWorkOf(s.topic,s.qkey) ? null : admFbClosed(s.topic,s.qkey);
  var answered=!!(verdict && (verdict.confirmedBy || verdict.rejected));
  var shp=(admFbWorkOf(s.topic,s.qkey) || answered) ? null : ((typeof fbShipped==='function') ? fbShipped(s.topic,s.qkey) : null);
  if(shp && admFbIsLive(shp)){
    h+='<div style="border-top:1px solid #f1e9da;margin-top:14px;padding-top:12px;">'
      +'<div style="background:#DCE9F6;border:1px solid #8FB6DA;border-radius:8px;padding:10px 12px;">'
      +'<div style="font-size:12.5px;color:#12456E;font-weight:600;">Fixed in the Events module &mdash; live now ('+admEsc(shp.build)+')</div>'
      +(shp.what?'<div style="font-size:12px;color:#4a3b2a;line-height:1.55;margin-top:5px;">'+admEsc(shp.what)+'</div>':'')
      +(shp.check?'<div style="font-size:11.5px;color:#6b5a44;margin-top:6px;"><b style="color:#12456E;">Check it:</b> '+admEsc(shp.check)+'</div>':'')
      +(shp.in?'<div style="font-size:10.5px;color:#4F4535;margin-top:6px;">shipped in '+admEsc(shp.in)+'</div>':'')
      +'</div>'
      +'<div style="font-size:11px;color:#4F4535;margin-top:8px;line-height:1.45;">She flagged this and it is done, but she has not been shown it. Send her an events-20 round when you want her to confirm &mdash; her answer will turn this into a confirmed tick. Set a state below only to override.</div>'
      +'</div>';
  }
  // ── Already closed by a later round? Say so, with THEIR words ──
  // Nine of Andrea's eleven were fixed and described to him in round 2, and he
  // agreed to each. Showing him an empty "not started" form for those was the
  // screen handing Francesco work he had already done.
  var closed=verdict;
  // They looked at our fix and said it is wrong. That is the most important
  // thing on the screen — never a green tick, and never buried.
  if(closed && closed.rejected){
    h+='<div style="border-top:1px solid #f1e9da;margin-top:14px;padding-top:12px;">'
      +'<div style="background:#F7DED9;border:1px solid #D89C90;border-radius:8px;padding:10px 12px;">'
      +'<div style="font-size:12.5px;color:#8A2A1A;font-weight:600;">'+admEsc(String(closed.rejectedBy).split(' ')[0])+' says we got this wrong</div>'
      +'<div style="font-size:12px;color:#4a3b2a;line-height:1.55;margin-top:5px;">We told them this was fixed in <b>'+admEsc(admFbTopicName(closed.topic))+'</b> and they answered &ldquo;'+admEsc(FB_A.PROB)+'&rdquo;. It is back on the list until we sort it out.</div>'
      +'<div style="font-size:11px;color:#6b5a44;margin-top:6px;">Read their note under &ldquo;What they said&rdquo; above &mdash; that is what to fix.</div>'
      +'</div></div>';
  } else if(closed){
    h+='<div style="border-top:1px solid #f1e9da;margin-top:14px;padding-top:12px;">'
      +'<div style="background:#E7F0E4;border:1px solid #A8C6A4;border-radius:8px;padding:10px 12px;">'
      +'<div style="font-size:12.5px;color:#2E6B34;font-weight:600;">'
      + (closed.confirmedBy
          ? '&#10003; Done &mdash; and '+admEsc(String(closed.confirmedBy).split(' ')[0])+' confirmed it'
          : 'Done &mdash; we told them in '+admEsc(admFbTopicName(closed.topic))+', waiting on their answer')
      +'</div>'
      +'<div style="font-size:12px;color:#4a3b2a;line-height:1.55;margin-top:5px;">'+String(closed.item.today||'')+'</div>'
      +'<div style="font-size:11px;color:#6b5a44;margin-top:6px;">Sent in <b>'+admEsc(admFbTopicName(closed.topic))+'</b>, item '+admEsc(admFbItemNo(closed.topic,closed.qkey))
      + (closed.confirmedBy?' &mdash; answered &ldquo;Agree, this is fine&rdquo;.':' &mdash; no answer back on it yet.')
      +'</div></div>'
      +'<div style="font-size:11px;color:#4F4535;margin-top:8px;line-height:1.45;">Nothing to record &mdash; this is already accounted for. Set a state below only if you need to override it.</div>'
      +'</div>';
  }

  return h + admFbStateFormHTML(s, f, lbl, inp, hint);
}
// ── Where it has got to, and the evidence ───────────────────────────────────
// ONE copy, used by a round item and an inbox item alike. Two copies would mean
// two definitions of what counts as proof, and the one that drifted would be
// the one quietly accepting a tick again.
// Returns the state block AND the panel's closing </div> — its callers open the
// panel, this closes it. `extra` is anything that belongs INSIDE the panel below
// the form (the inbox lane's Delete); a round item passes nothing, because a
// round answer is never deletable.
function admFbStateFormHTML(s, f, lbl, inp, hint, extra){
  var h='';
  var seg='display:flex;border:1.5px solid #e3d5c2;border-radius:8px;overflow:hidden;';
  var noshout='text-transform:none;letter-spacing:0;';
  var on='background:#400207;color:#E8D9C7;', off='background:#fbf7f1;color:#9c8a72;';
  var STATES=[['open','Not started'],['progress','Working on it'],['fixed','Fixed'],['verified','Verified']];
  var isFixed = f.status==='fixed'||f.status==='verified';
  h+='<div style="border-top:1px solid #f1e9da;margin-top:14px;padding-top:12px;">'
    +'<div style="'+lbl+'margin-top:0;">Where it has got to</div>'
    +'<div style="'+seg+'">'
    + STATES.map(function(st,ix){
        var sel=f.status===st[0];
        // Verified is only reachable once a fix is recorded — it is the one state
        // that claims the thing WORKS, and there is nothing to have driven yet.
        var dis=(st[0]==='verified' && !isFixed);
        return '<button class="btn" style="flex:1;border:0;border-right:'+(ix<3?'1px solid #e3d5c2':'0')+';border-radius:0;font-size:12px;padding:8px 4px;'+noshout+(sel?on:off)+(dis?'opacity:.4;':'')+'"'
          + (dis?' disabled title="Record the fix first — there is nothing to verify yet"':'')
          + ' onclick="admFbSetStatus(\''+st[0]+'\')">'+st[1]+'</button>';
      }).join('')
    +'</div>';

  if(f.status==='fixed' || f.status==='verified'){
    h+='<div style="margin-top:11px;"><div style="'+lbl+'margin-top:0;">What changed</div>'
      +'<textarea style="'+inp+'" rows="2" placeholder="In the words you&rsquo;d say to them&hellip;" oninput="admFbFormSet(\'what_changed\',this.value)">'+admEsc(f.what_changed||'')+'</textarea></div>'
      +'<div style="margin-top:11px;"><div style="'+lbl+'margin-top:0;">How they check it themselves</div>'
      +'<textarea style="'+inp+'" rows="2" placeholder="Open the Monthly report and click to August&hellip;" oninput="admFbFormSet(\'check_line\',this.value)">'+admEsc(f.check_line||'')+'</textarea>'
      +'<div style="'+hint+'">This is the line they see. It&rsquo;s what lets them catch us being wrong &mdash; which is the point.</div></div>'
      +'<div style="margin-top:11px;"><div style="'+lbl+'margin-top:0;">Shipped in build</div>'
      +'<input style="'+inp+'" value="'+admEsc(f.build||'')+'" oninput="admFbFormSet(\'build\',this.value)">'
      +'<div style="'+hint+'">Compared against the build the app is running, so &ldquo;live&rdquo; is worked out &mdash; never claimed.</div></div>';
    if(f.status==='verified'){
      h+='<div style="margin-top:11px;"><div style="'+lbl+'margin-top:0;">What you drove, and what you saw</div>'
        +'<textarea style="'+inp+'" rows="3" placeholder="Not &ldquo;it works&rdquo; &mdash; what you opened and what it showed&hellip;" oninput="admFbFormSet(\'verified_what\',this.value)">'+admEsc(f.verified_what||'')+'</textarea>'
        +'<div style="'+hint+'">The only state that claims it <b>works</b>. Everything else only proves the code shipped.</div></div>';
    }
  }

  var v=admFbSaveState();
  h+='<div style="display:flex;gap:8px;margin-top:13px;flex-wrap:wrap;align-items:center;">'
    +'<button class="btn btn-sm" id="fb-save" style="text-transform:none;letter-spacing:0;background:#400207;color:#E8D9C7;border-color:#400207;"'+(v.ok?'':' disabled title="'+admEsc(v.why.replace(/&[a-z]+;/g,''))+'"')+' onclick="admFbSaveForm()">Save</button>'
    +'<button class="btn btn-sm" style="text-transform:none;letter-spacing:0;" onclick="admFbBrief(\''+admEsc(s.topic)+'\',\''+admEsc(s.qkey)+'\')">Copy fix brief</button>'
    +'<span id="fb-why-save" style="font-size:11.5px;line-height:1.45;"><span style="color:'+(v.ok?'#9c8a72':'#7A2430')+';">'+v.why+'</span></span>'
    +'</div>';

  var w=admFbWorkOf(s.topic,s.qkey);
  if(w && w.status==='fixed'){
    h+='<div style="'+hint+'border-top:1px solid #f1e9da;margin-top:11px;padding-top:9px;">Shipped, but nobody has driven it yet &mdash; it still only has our word for it.</div>';
  }
  h+= extra || '';
  h+='</div></div>';
  return h;
}
/* ── THE INBOX ───────────────────────────────────────────────────────────────
   Two lanes, one screen. ROUNDS is the push loop: he writes a round and asks.
   INBOX is the pull lane: the team press "Tell us" in either app, whenever they
   like, and it lands here.

   They are deliberately NOT two screens. The whole reason this sits inside
   Admin → Feedback is that a second screen is a second habit, and the one he
   opened less often would be the one going unread — which is precisely how a
   feedback button dies.

   An inbox item's work state is an ordinary app_feedback_work row with
   topic='inbox' and qkey=<the row's id>. So "fixed, with what changed, which
   build and how to check it" — and the database constraint that refuses a bare
   tick — apply here exactly as they do to a round item, with no second state
   machine to keep in step. admFbStateOf / admFbWorkOf / admFbSaveForm all work
   on an inbox item untouched.
   ────────────────────────────────────────────────────────────────────────── */
function admFbLane(){ return state.fbLane==='inbox' ? 'inbox' : 'rounds'; }
function admFbSetLane(l){ state.fbLane=l; state.fbSel=null; state.fbForm=null; renderMain(); }
// How many inbox items still need him. Read by the lane toggle so a new message
// is visible from the Rounds lane — otherwise the only way to find out that
// somebody wrote to you is to go and look, which is how you stop looking.
function admFbInboxOpenCount(){
  var n=0;
  (state.fbInbox||[]).forEach(function(r){ var st=admFbStateOf('inbox', r.id); if(st==='open'||st==='prog') n++; });
  return n;
}
function admFbLaneHTML(){
  var lane=admFbLane(), waiting=admFbInboxOpenCount();
  var seg='display:inline-flex;border:1px solid #e3d5c2;border-radius:9px;overflow:hidden;margin-bottom:2px;';
  var mk=function(k,label,badge){
    var on=lane===k;
    return '<button class="btn btn-sm" style="border:0;border-radius:0;'+FB_NOSHOUT
      + (on?'background:#400207;color:#E8D9C7;':'background:#fff;color:#6b5a45;')
      + '" onclick="admFbSetLane(\''+k+'\')">'+label
      + (badge?'<span style="margin-left:6px;font-size:10.5px;padding:1px 7px;border-radius:10px;background:'+(on?'rgba(232,217,199,.22)':'#F7DED9')+';color:'+(on?'#E8D9C7':'#8A2A1A')+';">'+badge+'</span>':'')
      +'</button>';
  };
  return '<div style="'+seg+'">'
    + mk('rounds','Rounds &mdash; what you asked','')
    + mk('inbox','Inbox &mdash; what they sent', waiting||'')
    +'</div>';
}
var FB_APP_NAME={ kitchen:'Kitchen', foh:'FOH', mare:'Mare' };
function admInboxRowHTML(r){
  var sel=admFbSel(), isSel = sel && sel.topic==='inbox' && String(sel.qkey)===String(r.id);
  var st=admFbStateOf('inbox', r.id);
  var app=FB_APP_NAME[r.app]||r.app||'—';
  var line=String(r.body||'').replace(/\s+/g,' ');
  // The meta (who, which app, where it has got to) is ONE group, so on a phone it
  // folds to a second line together instead of three items scattering.
  return '<div style="display:flex;align-items:center;border-bottom:1px solid #f6efe4;background:'+(isSel?'#fbf7f1':'transparent')+';">'
    +'<button class="fbi-row" onclick="admFbOpen(\'inbox\',\''+admEsc(r.id)+'\')">'
    +'<span class="fbi-bar" style="width:3px;align-self:stretch;border-radius:2px;flex:none;background:'+FB_STATE_COL[st]+';"></span>'
    // The kind is a single character's worth of meaning; a coloured word for it
    // would compete with the state colour already down the left.
    +'<span style="font-size:11px;color:'+(r.kind==='problem'?'#8A2A1A':'#12456E')+';white-space:nowrap;flex:none;">'+(r.kind==='problem'?'wrong':'idea')+'</span>'
    +'<span class="fbi-body">'+admEsc(line)+'</span>'
    +'<span class="fbi-meta">'
      // A camera on the row, so a message that brought evidence is worth opening
      // first. Not the photo itself — forty thumbnails would turn a work list
      // into a gallery, and this screen is read at a glance.
      + (function(n){ return n?'<span title="'+(n>1?'Has '+n+' photos':'Has a photo')+'" style="font-size:12px;color:#4F4535;white-space:nowrap;">&#128247;'+(n>1?n:'')+'</span>':''; })(admFbShotsOf(r).length)
      + admFbAskMark(r.id, st)
      +'<span style="color:#4F4535;white-space:nowrap;">'+admEsc((r.who||'Anonymous').split(' ')[0])+' &middot; '+admEsc(app)+'</span>'
      +'<span style="white-space:nowrap;color:'+(st==='ok'?'#2E6B34':(st==='open'?'#8A2A1A':'#9c8a72'))+';">'+admFbStateLabel('inbox',r.id,true)+'</span>'
      +'<span class="fbi-chev" style="color:#e3d5c2;font-size:15px;">&rsaquo;</span>'
    +'</span>'
    +'</button></div>';
}
function admInboxHTML(){
  var h='<div class="adm-wrap">'
    +'<div style="display:flex;align-items:flex-start;justify-content:space-between;gap:14px;flex-wrap:wrap;">'
      +'<div><h2 style="font-size:19px;color:#400207;margin:0;font-weight:600;">Feedback</h2></div>'
      +'<div style="display:flex;gap:8px;flex-wrap:wrap;">'
        +'<button class="btn btn-sm" style="'+FB_NOSHOUT+'background:transparent;border-color:transparent;color:#4F4535;" onclick="admFbLoad()">Refresh</button>'
      +'</div>'
    +'</div>'
    +'<div style="margin-top:10px;">'+admFbLaneHTML()+'</div>';

  if(state.fbInboxErr){
    return h+'<div class="ppl-empty" style="margin-top:14px;">Couldn&rsquo;t load the inbox &mdash; '+admEsc(state.fbInboxErr)
      +'<br><br>If this is the first time, run <b>foh-app-feedback-inbox.sql</b> once in Supabase, then tap Refresh. '
      +'Until it has run, the button in both apps says it could not send &mdash; it never pretends it worked.</div></div>';
  }
  if(!state.fbInbox) return h+'<div class="loading">Loading&hellip;</div></div>';

  var rows=state.fbInbox.slice();
  var counts={ok:0,ship:0,prog:0,open:0};
  rows.forEach(function(r){ counts[admFbStateOf('inbox',r.id)]++; });
  var total=rows.length, waiting=counts.open+counts.prog;

  var answered=rows.filter(function(r){ return admFbAskMark(r.id, admFbStateOf('inbox',r.id)).indexOf('answered')>=0; }).length;
  var truth = !total
    ? 'Nothing sent yet. The button is bottom-right on every screen of both apps &mdash; theirs to press, no login.'
    : (waiting
        ? '<b>'+waiting+'</b> waiting on you &mdash; out of '+total+' the team have sent.'
        : 'Nothing waiting on you. All '+total+' sorted.')
    + (answered ? ' <b style="color:#2E6B34;">'+answered+'</b> answered your question &mdash; open the ones marked <b style="color:#2E6B34;">answered</b>.' : '');
  h+='<div style="font-size:12.5px;color:#4F4535;margin-top:9px;">'+truth+'</div>';

  if(!total){
    return h+'<div class="ppl-empty" style="margin-top:14px;">Nothing in the inbox yet.</div></div>';
  }

  h+=admFbBar(rows.map(function(r){ return {st:admFbStateOf('inbox',r.id)}; })).html;

  // Same filter vocabulary as the Rounds lane, so there is one set of words for
  // one set of states across the whole screen.
  var filter=state.fbInboxFilter || (counts.open ? 'open' : (counts.prog ? 'prog' : 'all'));
  var appF=state.fbInboxApp || 'all';
  var F=[['open','Needs you',counts.open],['prog','In progress',counts.prog],['all','Everything',total],['done','Done',counts.ok+counts.ship]];
  h+='<div style="display:flex;gap:7px;flex-wrap:wrap;margin-top:14px;">'
    + F.map(function(f){
        var on=filter===f[0];
        return '<button class="btn btn-sm" style="border-radius:20px;'+FB_NOSHOUT+(on?'background:#400207;color:#E8D9C7;border-color:#400207;':'background:#fff;border:1px solid #e3d5c2;color:#6b5a45;')+'" onclick="admInboxSetFilter(\''+f[0]+'\')">'
          + f[1]+' <b style="font-weight:400;opacity:.7;">'+f[2]+'</b></button>';
      }).join('')
    +'</div>';

  // Which app it came from. Only on screen once both apps have actually sent
  // something — a filter with one option is a control that teaches nothing.
  var apps={}; rows.forEach(function(r){ apps[r.app||'?']=(apps[r.app||'?']||0)+1; });
  var appKeys=Object.keys(apps);
  if(appKeys.length>1){
    h+='<div style="display:flex;gap:7px;flex-wrap:wrap;margin-top:8px;">'
      + [['all','Both apps',total]].concat(appKeys.map(function(k){ return [k,(FB_APP_NAME[k]||k),apps[k]]; })).map(function(f){
          var on=appF===f[0];
          return '<button class="btn btn-sm" style="border-radius:20px;'+FB_NOSHOUT+'font-size:11.5px;'+(on?'background:#6b5a45;color:#fff;border-color:#6b5a45;':'background:#fff;border:1px solid #ede2d2;color:#4F4535;')+'" onclick="admInboxSetApp(\''+admEsc(f[0])+'\')">'
            + admEsc(f[1])+' <b style="font-weight:400;opacity:.7;">'+f[2]+'</b></button>';
        }).join('')
      +'</div>';
  }

  var shown=rows.filter(function(r){
    if(appF!=='all' && r.app!==appF) return false;
    var st=admFbStateOf('inbox',r.id);
    if(filter==='all') return true;
    if(filter==='done') return st==='ok'||st==='ship';
    return st===filter;
  });

  var list = shown.length
    ? '<div style="border:1px solid #e8ddcd;border-radius:11px;background:#fff;overflow:hidden;margin-top:14px;">'+shown.map(admInboxRowHTML).join('')+'</div>'
    : (filter==='open'||filter==='prog')
      ? '<div style="background:#fff;border:1px solid #e8ddcd;border-radius:11px;padding:26px 20px;text-align:center;margin-top:16px;">'
        +'<div style="font-size:15.5px;color:#400207;font-weight:600;">Nothing is waiting on you.</div>'
        +'<div style="font-size:12.5px;color:#4F4535;margin-top:6px;">All '+total+' sorted.</div></div>'
      : '<div class="ppl-empty" style="padding:24px 8px;">Nothing here &mdash; try another filter.</div>';

  var sel=admFbSel();
  h+='<div style="display:grid;grid-template-columns:1fr;gap:16px;margin-top:6px;" class="'+(sel?'fb-split':'')+'">'
    +'<div id="fb-list">'+list+'</div>'
    + (sel?admFbPanelHTML():'')
    +'</div>';
  return h+'</div>';
}
function admInboxSetFilter(f){ state.fbInboxFilter=f; state.fbSel=null; renderMain(); }
function admInboxSetApp(a){ state.fbInboxApp=a; state.fbSel=null; renderMain(); }
// Delete one inbox message, and our record of the work on it. Both, or the work
// row is orphaned: topic='inbox' + qkey=<a row id that no longer exists> would
// sit in app_feedback_work forever, invisible and uncountable.
// The message goes first — if the second call fails, what is left behind is a
// stray work row, not a message we told him was gone and is not.
// Mint a signed link for one message's photo and drop it into the panel. The
// bucket is private on purpose (a photo can hold a roster, a guest name, a
// payslip), so this is the ONLY way the image is reachable — and only for
// someone already signed in to the app.
// Every photo path on an inbox row, first one first. `shots` (17 Dec 2026) when
// the sender attached several; otherwise the single `shot` older rows carry.
function admFbShotsOf(r){
  if(!r) return [];
  if(Array.isArray(r.shots) && r.shots.length) return r.shots.filter(Boolean);
  return r.shot ? [r.shot] : [];
}
async function admFbShotPaint(path, boxId){
  boxId=boxId||'fb-shot-box';
  setTimeout(async function(){
    var box=document.getElementById(boxId); if(!box) return;
    try{
      var r=await sb.storage.from('feedback-shots').createSignedUrl(path, 3600);
      if(r.error) throw r.error;
      var u=r.data && r.data.signedUrl;
      if(!u) throw new Error('no link came back');
      box=document.getElementById(boxId); if(!box) return;   // panel may have closed while we waited
      // Opens full size in a new tab: a screenshot of a spreadsheet is unreadable
      // at panel width, and that is exactly the kind of thing they photograph.
      box.innerHTML='<a href="'+admEsc(u)+'" target="_blank" rel="noopener" title="Open it full size">'
        +'<img src="'+admEsc(u)+'" alt="What they were looking at" style="max-width:100%;border-radius:9px;border:1px solid #e3d5c2;display:block;">'
        +'</a><div style="font-size:11px;color:#4F4535;margin-top:5px;">Tap to open it full size. The link is temporary &mdash; the picture is not public.</div>';
    }catch(err){
      box=document.getElementById(boxId); if(!box) return;
      box.innerHTML='<span style="color:#8A2A1A;">Couldn&rsquo;t load the photo &mdash; '
        +admEsc(String(err&&err.message||err).slice(0,80))+'</span>';
    }
  },0);
}
async function admInboxDelete(id){
  var r=admInboxRow(id);
  if(!r){ toast('That message is not in the list any more.', true); return; }
  var who=r.who ? r.who : 'someone who did not leave a name';
  var line=String(r.body||'').replace(/\s+/g,' ').slice(0,80);
  if(!confirm('Delete this message for good?\n\n“'+line+'”\n— '+who+', '+(FB_APP_NAME[r.app]||r.app)+'\n\nThis cannot be undone. If it was a real message, it disappears from their status page as well.')) return;
  try{
    var d=await sb.from('app_feedback_inbox').delete().eq('id', id);
    if(d.error) throw d.error;
    // supabase-js does not throw on a failed write, it RETURNS the error — the
    // trap this whole module was bitten by. Checked, not assumed.
    var w=await sb.from('app_feedback_work').delete().eq('topic','inbox').eq('qkey',String(id));
    if(w.error) throw w.error;
    if(state.fbAsk){ var qd=await sb.from('app_feedback_ask').delete().eq('topic','inbox').eq('qkey',String(id)); if(qd.error) throw qd.error; }
    // And the photo, or the image outlives the words it belonged to in a bucket
    // nobody ever looks in. Best-effort and last: the message is already gone, so
    // a storage hiccup must not report the delete as failed when it succeeded.
    var rShots=admFbShotsOf(r);
    if(rShots.length){ try{ await sb.storage.from('feedback-shots').remove(rShots); }catch(e){} }
    toast('Deleted');
  }catch(err){
    var m=String(err&&err.message||err);
    // No DELETE policy is the likeliest failure, and it is a one-line fix rather
    // than something to puzzle over.
    toast(/policy|permission|row-level/i.test(m)
      ? 'Not deleted — run foh-app-feedback-inbox-delete.sql once in Supabase first.'
      : 'Not deleted — '+m.slice(0,90), true);
  }
  state.fbSel=null; state.fbForm=null;
  admFbLoad();
}
// ── Asking the sender (7 Dec 2026) ──
// When a message is not clear enough to act on, we ask. The question shows on
// their status page with a box to answer, and their answer comes back here.
// Nothing is sent by itself: after asking, the panel offers a WhatsApp draft
// (and a copy) with the question and their link, and a person presses send.
function admFbAsksOf(qkey){ return (state.fbAsk||[]).filter(function(a){ return a.topic==='inbox' && String(a.qkey)===String(qkey); }); }
function admFbAskMark(qkey, st){
  var l=admFbAsksOf(qkey); if(!l.length) return '';
  if(l.some(function(a){ return !a.reply; })) return '<span style="font-size:11px;color:#7A5500;white-space:nowrap;">asked them</span>';
  return (st==='open'||st==='prog') ? '<span style="font-size:11px;color:#2E6B34;font-weight:600;white-space:nowrap;">answered</span>' : '';
}
function admFbFirst(who){ return String(who||'').trim().split(/\s+/)[0]; }
function admFbAskMsg(ib, a, url){
  var said=String(ib.body||'').replace(/\s+/g,' ').trim();
  if(said.length>140) said=said.slice(0,137)+'...';
  return 'Ciao '+admFbFirst(ib.who)+', a question about what you sent us:\n\u201C'+said+'\u201D\n\n'+a.question
    +'\n\nYou can answer here (your own page, no login): '+url;
}
function admFbAskUrlFetch(who){
  state.fbTokBusy=state.fbTokBusy||{};
  if(state.fbTokBusy[who]) return;
  state.fbTokBusy[who]=1;
  admFbStatusUrl(who, false).then(function(){ renderMain(); }).catch(function(){});
}
function admFbAskHTML(ib, lbl, inp, hint){
  if(!ib.who || state.fbAsk===null) return '';
  var first=admEsc(admFbFirst(ib.who));
  var asks=admFbAsksOf(ib.id);
  var h='<div style="'+lbl+'">Ask '+first+'</div>';
  asks.forEach(function(a){
    h+='<div style="background:#fff;border:1px solid #ede2d2;border-radius:8px;padding:9px 11px;margin-bottom:7px;font-size:12.5px;line-height:1.55;color:#2c1810;">'
      +'<div><b style="font-weight:600;color:#400207;">'+admEsc(admFbFirst(a.asked_by)||'We')+' asked</b> <span style="color:#4F4535;font-size:11px;">'+admEsc(admUsageAgo(a.asked_at))+'</span></div>'
      +'<div style="white-space:pre-wrap;">'+admEsc(a.question)+'</div>'
      +(a.reply
        ? '<div style="margin-top:7px;padding-top:7px;border-top:1px solid #f1e9da;"><b style="font-weight:600;color:#2E6B34;">'+first+' answered</b> <span style="color:#4F4535;font-size:11px;">'+admEsc(admUsageAgo(a.replied_at))+'</span>'
          +'<div style="white-space:pre-wrap;">'+admEsc(a.reply)+'</div></div>'
        : '<div style="margin-top:6px;color:#7A5500;font-size:12px;">No answer yet.</div>')
      +'</div>';
  });
  var waiting=asks.filter(function(a){ return !a.reply; });
  if(waiting.length){
    var url=(state.fbTok||{})[ib.who];
    if(url){
      var msg=admFbAskMsg(ib, waiting[waiting.length-1], url);
      h+='<div style="display:flex;gap:7px;flex-wrap:wrap;margin:0 0 4px;">'
        +'<a class="btn btn-sm" style="'+FB_NOSHOUT+'text-decoration:none;" target="_blank" rel="noopener" href="https://wa.me/?text='+encodeURIComponent(msg)+'">Send it on WhatsApp</a>'
        +'<button class="btn btn-sm" style="'+FB_NOSHOUT+'" onclick="admFbAskCopy(\''+admEsc(ib.id)+'\')">Copy the message</button></div>'
        +'<div style="'+hint+'margin-bottom:10px;">'+first+' only sees it if you send it: the message carries the question and their own link.</div>';
    }else if(url===''){
      h+='<div style="'+hint+'margin-bottom:10px;">'+first+' has no status page yet &mdash; use &ldquo;Copy '+first+'&rsquo;s status link&rdquo; below to make one.</div>';
    }else{
      h+='<div style="'+hint+'margin-bottom:10px;">Getting '+first+'&rsquo;s link&hellip;</div>';
      admFbAskUrlFetch(ib.who);
    }
  }
  h+='<textarea id="fb-ask-text" rows="2" maxlength="1000" style="'+inp+'" placeholder="What do you need to know before you can act on it?"></textarea>'
    +'<button class="btn btn-sm" style="'+FB_NOSHOUT+'margin-top:6px;" onclick="admFbAsk(\''+admEsc(ib.id)+'\')">'+(asks.length?'Ask '+first+' something else':'Ask '+first)+'</button>'
    +'<div style="'+hint+'">It shows on '+first+'&rsquo;s status page with a box to answer, and their answer comes back here.</div>';
  return h;
}
async function admFbAsk(id){
  var r=admInboxRow(id);
  if(!r || !r.who){ toast('Nobody to ask \u2014 it was sent without a name.', true); return; }
  var box=document.getElementById('fb-ask-text');
  var q=box ? box.value.trim() : '';
  if(!q){ toast('Write the question first', true); if(box) box.focus(); return; }
  if(q.length>1000){ toast('Keep it under 1,000 characters', true); return; }
  var me=(state.access&&state.access.name)||state.userEmail||null;
  var ins=await sb.from('app_feedback_ask').insert({topic:'inbox', qkey:String(id), question:q, asked_by:me}).select('id,topic,qkey,question,asked_by,asked_at,reply,replied_at');
  if(ins.error || !ins.data || !ins.data[0]){ toast('Question NOT saved \u2014 '+String((ins.error&&ins.error.message)||'nothing came back').slice(0,80), true); return; }
  state.fbAsk=(state.fbAsk||[]).concat(ins.data);
  try{ await admFbStatusUrl(r.who); }catch(e){}
  toast('Saved \u2014 now send it to '+admFbFirst(r.who)+' so they know');
  renderMain();
}
function admFbAskCopy(id){
  var r=admInboxRow(id); if(!r) return;
  var w=admFbAsksOf(id).filter(function(a){ return !a.reply; });
  var url=(state.fbTok||{})[r.who];
  if(!w.length || !url) return;
  admFbCopy2(admFbAskMsg(r, w[w.length-1], url), 'Copied \u2014 paste it to '+admFbFirst(r.who));
}
function admInboxRow(id){
  var out=null;
  (state.fbInbox||[]).forEach(function(r){ if(String(r.id)===String(id)) out=r; });
  return out;
}

// Every item anyone asked us to act on, flattened across every round, plus the
// per-round bookkeeping the cards need. Lifted out of admFbHTML so the Overview
// can COUNT what is waiting without rendering the whole Feedback screen — two
// screens deciding "waiting on you" from two different sums is exactly how they
// would drift apart. Returns null when the rounds have not loaded yet.
function admFbBuild(){
  if(!state.fbRows) return null;
  var sentRows=state.fbSent||[];
  var byTopic={}, order=[];
  state.fbRows.forEach(function(r){
    if(!byTopic[r.topic]){ byTopic[r.topic]=[]; order.push(r.topic); }
    byTopic[r.topic].push(r);
  });
  sentRows.forEach(function(s){ if(!byTopic[s.topic]){ byTopic[s.topic]=[]; order.push(s.topic); } });

  var items=[], perTopic={};
  order.forEach(function(t){
    var marked=admFbLatest(byTopic[t]), counted=marked.filter(function(m){ return m.latest; });
    var tally={};
    counted.forEach(function(m){
      var a=m.row.answers||{};
      Object.keys(a).forEach(function(q){
        var v=a[q]&&a[q].a; if(!v || !FB_WORK_ANSWERS[v]) return;
        tally[q]=tally[q]||{n:0,notes:[],whos:[]};
        tally[q].n++;
        // Who asked for it. The list never showed this — you had to scroll to the
        // bottom section to find out whose request a row was.
        if(m.row.who && tally[q].whos.indexOf(m.row.who)<0) tally[q].whos.push(m.row.who);
        if(a[q].note) tally[q].notes.push({who:m.row.who||'someone', note:a[q].note});
      });
    });
    var round=FB_ROUNDS[t];
    Object.keys(tally).sort(function(x,y){ return (tally[y].n-tally[x].n) || (fbKeyPos(round,x)-fbKeyPos(round,y)); })
      .forEach(function(q){
        items.push({ topic:t, qkey:q, n:tally[q].n, notes:tally[q].notes, whos:tally[q].whos,
                     label:fbLabel(t,q), st:admFbStateOf(t,q), pos:fbKeyPos(round,q) });
      });
    perTopic[t]={ marked:marked, counted:counted, dupes:marked.length-counted.length };
  });
  return { items:items, perTopic:perTopic, byTopic:byTopic, order:order, sentRows:sentRows };
}
function admFbHTML(){
  if(admFbLane()==='inbox') return admInboxHTML();
  var head='<div class="ppl-sum" style="margin:0;"></div>';
  // The lane toggle comes BEFORE the failure, not after it: rounds being broken
  // is no reason to lock him out of the inbox, which is a different table.
  if(state.fbErr) return '<div class="adm-wrap"><div class="adm-head"><h2>Feedback</h2><button class="btn btn-sm" onclick="admFbLoad()">Refresh</button></div>'
    +'<div style="margin-bottom:12px;">'+admFbLaneHTML()+'</div>'
    +'<div class="ppl-empty">Couldn&rsquo;t load the replies &mdash; '+admEsc(state.fbErr)+'<br><br>If this is the first time, run <b>foh-app-feedback.sql</b> once in Supabase, then tap Refresh.</div></div>';
  if(!state.fbRows) return '<div class="adm-wrap"><div class="adm-head"><h2>Feedback</h2></div><div class="loading">Loading&hellip;</div></div>';

  var B=admFbBuild();
  var sentRows=B.sentRows, byTopic=B.byTopic, order=B.order, items=B.items, perTopic=B.perTopic;

  var bar=admFbBar(items), n=bar.n, total=items.length;
  // Open on what needs him. Landing on "Everything" when nothing is waiting
  // opens the screen on the archive and makes him find the work himself.
  var filter=state.fbFilter || (n.open ? 'open' : (n.prog ? 'prog' : 'all'));
  // Which rounds have something waiting — read by admFbRoundIsOpen so those
  // rounds are already open when the screen paints.
  state.fbNeedy={};
  items.forEach(function(i){ if(i.st==='open'||i.st==='prog') state.fbNeedy[i.topic]=1; });
  // Every item of every round, unfiltered — what the one-tap round brief reads.
  state.fbItemsByTopic={};
  items.forEach(function(i){ (state.fbItemsByTopic[i.topic]=state.fbItemsByTopic[i.topic]||[]).push(i); });
  var match=function(i){
    if(filter==='all') return true;
    if(filter==='done') return i.st==='ok'||i.st==='ship';
    return i.st===filter;
  };
  var shown=items.filter(match);

  // ── header + the one line of truth ──
  var who=(function(){ var s={}; (state.fbRows||[]).forEach(function(r){ if(r.who) s[r.who]=1; }); return Object.keys(s); })();
  // Leads with what is waiting on him, because that is the only part he can act
  // on. The full tally still follows — it is just no longer the headline.
  var asked=(who.length===1?admEsc(who[0])+' asked':'The team asked')+' for <b>'+total+'</b> thing'+(total===1?'':'s')+'.';
  var truth = !total ? 'Nothing asked for yet.'
    : (n.open||n.prog)
      ? '<b>'+(n.open+n.prog)+'</b> waiting on you &mdash; '
        + [n.open?n.open+' not started':'', n.prog?n.prog+' being worked on':''].filter(Boolean).join(', ')
        + '. '+asked+' '+(n.ok+n.ship)+' fixed and live.'
      : 'Nothing waiting on you. '+asked+' All '+total+' fixed and live.';
  var h='<div class="adm-wrap">'
    +'<div style="display:flex;align-items:flex-start;justify-content:space-between;gap:14px;flex-wrap:wrap;">'
      +'<div><h2 style="font-size:19px;color:#400207;margin:0;font-weight:600;">Feedback</h2>'
      +'<div style="font-size:12.5px;color:#4F4535;margin-top:3px;">'+truth+'</div></div>'
      // .btn is UPPERCASE with 0.15em tracking app-wide. On a screen made of
      // sentences that reads as shouting, so these opt out — the same `noshout`
      // the panel's own buttons already use.
      +'<div style="display:flex;gap:8px;flex-wrap:wrap;">'
        +'<button class="btn btn-sm" style="'+FB_NOSHOUT+'" onclick="admFbToggleSend()">Send a round</button>'
        + (total?'<button class="btn btn-sm" style="'+FB_NOSHOUT+(state.fbSelMode?'background:#400207;color:#E8D9C7;border-color:#400207;':'')+'" onclick="admFbToggleSelMode()" title="Tick items across different rounds and brief them together">'+(state.fbSelMode?'Done picking':'Pick across rounds')+'</button>':'')
        +'<button class="btn btn-sm" style="'+FB_NOSHOUT+'background:transparent;border-color:transparent;color:#4F4535;" onclick="admFbLoad()">Refresh</button>'
      +'</div>'
    +'</div>'
    +'<div style="margin-top:10px;">'+admFbLaneHTML()+'</div>'
    + bar.html;

  if(!total && !state.fbRows.length){
    return h+'<div class="ppl-empty">Nothing back yet &mdash; send a round above and their answers land here the moment they tap Send.</div></div>';
  }

  // ── filters ──
  // Needs-you leads, because that is where the screen now opens.
  var F=[['open','Needs you',n.open],['prog','In progress',n.prog],['all','Everything',total],['done','Done',n.ok+n.ship]];
  h+='<div style="display:flex;gap:7px;flex-wrap:wrap;margin-top:14px;">'
    + F.map(function(f){
        var on=filter===f[0];
        return '<button class="btn btn-sm" style="border-radius:20px;'+FB_NOSHOUT+(on?'background:#400207;color:#E8D9C7;border-color:#400207;':'background:#fff;border:1px solid #e3d5c2;color:#6b5a45;')+'" onclick="admFbSetFilter(\''+f[0]+'\')">'
          + f[1]+' <b style="font-weight:400;opacity:.7;">'+f[2]+'</b></button>';
      }).join('')
    +'</div>';

  // Only on screen when it can actually do something, and it says what and
  // how many. Ticking is for briefing a batch — it never changes a status.
  // Painted from state here too, so a full re-render (opening an item, changing
  // filter) never loses what is already ticked.
  var pickInner=admFbPickBarHTML();
  h+='<div id="fb-pickbar" style="display:'+(pickInner?'flex':'none')+';align-items:center;gap:10px;flex-wrap:wrap;margin-top:12px;background:#400207;color:#E8D9C7;border-radius:10px;padding:9px 13px;">'+pickInner+'</div>';

  // ── the list ──
  // ── who replied, and who has gone quiet ──
  // Built per round and rendered INSIDE that round's card. As its own section at
  // the foot of the page it reprinted every round name a second time, in a
  // heavier serif than the cards above — the same three names twice on one
  // screen, which is most of what made this feel messy.
  var peopleByTopic={};
  order.forEach(function(t){
    var P=perTopic[t]; if(!P) return;
    var rows=P.marked.map(function(m){
      var r=m.row, a=r.answers||{}, counts={};
      Object.keys(a).forEach(function(q){ var v=a[q]&&a[q].a; if(v) counts[v]=(counts[v]||0)+1; });
      var pills=FB_ANSWER_ORDER.filter(function(k){ return counts[k]; }).map(function(k){ return admFbPill(k+' · '+counts[k]); }).join(' ');
      var sub=admEsc(admUsageAgo(r.created_at))
        + (m.again>1 ? (m.latest?' · answered '+(m.again===2?'twice':m.again+' times')+', this is the latest':' · an earlier answer, not counted') : '');
      return '<div style="display:flex;align-items:center;gap:10px 14px;flex-wrap:wrap;padding:10px 4px;border-bottom:1px solid #f1e9da;'+(m.latest?'':'opacity:.5;')+'">'
        +'<div style="min-width:150px;flex:1;"><div style="font-weight:600;color:#2c1810;font-size:13.5px;">'+admEsc(r.who||'Anonymous')+'</div>'
        +'<div style="font-size:11.5px;color:#4F4535;">'+sub+'</div>'
        + (m.latest&&r.who?'<button class="btn btn-sm" style="font-size:10.5px;padding:3px 7px;margin-top:4px;text-transform:none;letter-spacing:0;" onclick="admFbStatusLink(\''+admEsc(r.who)+'\')">Copy their status link</button>':'')
        +'</div>'
        +'<div style="flex:2;min-width:180px;display:flex;gap:5px;flex-wrap:wrap;">'+(pills||'<span style="font-size:12px;color:#4F4535;">no answers, note only</span>')+'</div>'
        + (r.extra?'<div style="flex-basis:100%;font-size:12.5px;color:#4a3b2a;background:#f7f2e8;border-radius:8px;padding:8px 10px;"><b style="color:#400207;">What we missed:</b> '+admEsc(r.extra)+'</div>':'')
        +'</div>';
    }).join('');
    var replied={}; byTopic[t].forEach(function(r){ if(r.who) replied[String(r.who).trim().toLowerCase()]=1; });
    var qs={}, quiet=[];
    sentRows.filter(function(s){ return s.topic===t; }).forEach(function(s){
      var k=String(s.who||'').trim().toLowerCase();
      if(!k||replied[k]||qs[k]) return; qs[k]=1; quiet.push(s);
    });
    var quietHTML=quiet.map(function(s){
      return '<div style="padding:8px 4px;border-bottom:1px solid #f1e9da;font-size:12.5px;color:#4F4535;">'+admEsc(s.who)+' &mdash; sent '+admEsc(admUsageAgo(s.sent_at))+', nothing back yet</div>';
    }).join('');
    if(!rows && !quietHTML) return;
    peopleByTopic[t]='<div style="border-top:1px solid #f1e9da;padding:12px 15px 4px;background:#fdfaf6;">'
      +'<div style="font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:#4F4535;margin-bottom:6px;">Who replied</div>'
      + (P.dupes?'<div style="background:#F7DED9;border:1px solid #D89C90;border-radius:8px;padding:8px 11px;font-size:12px;color:#8A2A1A;line-height:1.5;margin:0 0 8px;">'
        +(P.dupes===1?'Someone answered this round twice.':P.dupes+' answers here are repeats.')
        +' Counting each person once, using their latest &mdash; the earlier ones are still below, just not counted.</div>':'')
      + rows + quietHTML
      +'</div>';
  });

  var sel=admFbSel();
  var selMode=!!state.fbSelMode;

  // One row per item, inside its round.
  var rowHTML=function(i){
    var isSel = sel && sel.topic===i.topic && sel.qkey===i.qkey;
    var note = i.notes.length ? i.notes[0].note : '';
    var ticked = !!admFbPicked()[admFbPickKey(i.topic,i.qkey)];
    // Who asked, in the slot the repeating build number used to occupy. More
    // than one person and the count says more than the names would.
    var whoTxt = i.n>1 ? i.n+' people' : (i.whos&&i.whos[0] ? admEsc(String(i.whos[0]).split(' ')[0]) : '');
    // The tick sits OUTSIDE the row button — a checkbox inside a button is
    // unreachable by keyboard and fights the click that opens the item.
    return '<div style="display:flex;align-items:center;border-bottom:1px solid #f6efe4;background:'+(isSel?'#fbf7f1':'transparent')+';">'
      + (selMode?'<label style="display:flex;align-items:center;padding:0 9px 0 12px;cursor:pointer;" title="Tick to brief this one with others">'
        +'<input type="checkbox"'+(ticked?' checked':'')+' style="width:15px;height:15px;accent-color:#400207;cursor:pointer;" onchange="admFbPickToggle(&#39;'+admEsc(i.topic)+'&#39;,&#39;'+admEsc(i.qkey)+'&#39;,this.checked)">'
        +'</label>':'')
      +'<button style="display:flex;align-items:center;gap:11px;flex:1;min-width:0;text-align:left;background:transparent;border:0;padding:11px 14px 11px '+(selMode?'0':'14px')+';cursor:pointer;font-family:inherit;" onclick="admFbOpen(\''+admEsc(i.topic)+'\',\''+admEsc(i.qkey)+'\')">'
      +'<span style="width:3px;align-self:stretch;border-radius:2px;flex:none;background:'+FB_STATE_COL[i.st]+';"></span>'
      +'<span style="font-size:11.5px;color:#4F4535;min-width:18px;">'+admEsc(admFbItemNo(i.topic,i.qkey))+'.</span>'
      +'<span style="flex:1;min-width:0;font-size:13.5px;color:#4a3b2a;line-height:1.4;">'+admEsc(i.label||('Question '+i.qkey))
      + (note?'<span style="display:block;font-size:11.5px;color:#4F4535;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">&ldquo;'+admEsc(note)+'&rdquo;</span>':'')
      +'</span>'
      + (whoTxt?'<span style="font-size:11.5px;color:#4F4535;white-space:nowrap;flex:none;">'+whoTxt+'</span>':'')
      +'<span style="font-size:11.5px;white-space:nowrap;flex:none;color:'+(i.st==='ok'?'#2E6B34':(i.st==='open'?'#8A2A1A':'#9c8a72'))+';">'+admFbStateLabel(i.topic,i.qkey,true)+'</span>'
      +'<span style="color:#e3d5c2;font-size:15px;flex:none;">&rsaquo;</span>'
      +'</button></div>';
  };

  // ── one collapsible card per round ──
  var list='';
  if(!shown.length){
    // Not "nothing here, try another filter" — that makes an empty Needs-you
    // read like a dead end when it is the best news the screen can give.
    list = (filter==='open'||filter==='prog')
      ? '<div style="background:#fff;border:1px solid #e8ddcd;border-radius:11px;padding:26px 20px;text-align:center;margin-top:16px;">'
        +'<div style="font-size:15.5px;color:#400207;font-weight:600;">Nothing is waiting on you.</div>'
        +'<div style="font-size:12.5px;color:#4F4535;margin-top:6px;">All '+total+' thing'+(total===1?'':'s')+' the team asked for '+(total===1?'is':'are')+' fixed and live.</div>'
        +'<button class="btn btn-sm" style="margin-top:14px;'+FB_NOSHOUT+'background:#fff;border:1px solid #e3d5c2;color:#4a3b2a;border-radius:8px;" onclick="admFbSetFilter(\'all\')">Look through everything</button></div>'
      : '<div class="ppl-empty" style="padding:24px 8px;">Nothing here &mdash; try another filter.</div>';
  }else{
    var byRound={};
    shown.forEach(function(i){ (byRound[i.topic]=byRound[i.topic]||[]).push(i); });
    list='<div style="margin-top:14px;">'
      + order.filter(function(t){ return byRound[t]; }).map(function(t){
          var its=byRound[t], round=FB_ROUNDS[t], open=admFbRoundIsOpen(t);
          // Counted across the WHOLE round, not the filtered slice — a round
          // badge that changed with the filter would be lying about the round.
          var all=items.filter(function(x){ return x.topic===t; });
          var c={ok:0,ship:0,prog:0,open:0}; all.forEach(function(x){ c[x.st]++; });
          var pill = c.open ? '<span style="font-size:11px;padding:3px 10px;border-radius:20px;background:#F7DED9;color:#8A2A1A;white-space:nowrap;flex:none;">'+c.open+' not started</span>'
                   : c.prog ? '<span style="font-size:11px;padding:3px 10px;border-radius:20px;background:#FAF0DC;color:#7A5E17;white-space:nowrap;flex:none;">'+c.prog+' being worked on</span>'
                   : '<span style="font-size:11px;padding:3px 10px;border-radius:20px;background:#E7F0E5;color:#2E6B34;white-space:nowrap;flex:none;">all live</span>';
          var follows=(round&&round.follows&&FB_ROUNDS[round.follows])?' &middot; follow-up to '+admEsc(FB_ROUNDS[round.follows].name):'';
          var P=perTopic[t]||{}, newest=(P.counted&&P.counted[0]) ? P.counted[0].row : null;
          var whos=[]; (P.counted||[]).forEach(function(m){ if(m.row.who && whos.indexOf(m.row.who)<0) whos.push(m.row.who); });
          var meta = all.length+' item'+(all.length===1?'':'s')
            + follows
            + (whos.length?' &middot; '+admEsc(whos.slice(0,3).join(', '))+(whos.length>3?' +'+(whos.length-3):''):'')
            + (newest?' &middot; last reply '+admEsc(admUsageAgo(newest.created_at)):'');
          return '<div style="border:1px solid #e8ddcd;border-radius:11px;background:#fff;margin-bottom:9px;overflow:hidden;">'
            +'<button style="display:flex;align-items:center;gap:12px;width:100%;text-align:left;background:transparent;border:0;padding:13px 15px;cursor:pointer;font-family:inherit;" onclick="admFbToggleRound(\''+admEsc(t)+'\')">'
              +'<span style="color:#c9b79c;font-size:13px;flex:none;display:inline-block;'+(open?'transform:rotate(90deg);':'')+'">&rsaquo;</span>'
              +'<span style="flex:1;min-width:0;">'
                +'<span style="display:block;font-size:14.5px;color:#400207;font-weight:600;line-height:1.35;">'+admEsc(admFbTopicName(t))+'</span>'
                +'<span style="display:block;font-size:11.5px;color:#4F4535;margin-top:3px;">'+meta+'</span>'
              +'</span>'
              + pill
            +'</button>'
            // One tap to brief everything this round still needs. It was reachable
            // only by entering Select mode and ticking each row — a mode he had to
            // know existed, to do a thing he does for the whole round anyway.
            + (open?( (c.open+c.prog)
                      ? '<div style="border-top:1px solid #f1e9da;padding:10px 15px;background:#fdfaf6;display:flex;align-items:center;gap:10px;flex-wrap:wrap;">'
                        +'<button class="btn btn-sm" style="'+FB_NOSHOUT+'background:#400207;color:#E8D9C7;border-color:#400207;border-radius:8px;" onclick="event.stopPropagation();admFbBriefRound(\''+admEsc(t)+'\')">Copy brief for '+(c.open+c.prog===1?'this one':'all '+(c.open+c.prog))+'</button>'
                        +'<span style="font-size:11.5px;color:#4F4535;">One prompt for Claude, covering everything still open here.</span>'
                        +'</div>'
                      : '')
                    + '<div style="border-top:1px solid #f1e9da;">'+its.map(rowHTML).join('')+'</div>'
                    + (peopleByTopic[t]||'') : '')
          +'</div>';
        }).join('')
      +'</div>';
  }
  h+='<div style="display:grid;grid-template-columns:1fr;gap:16px;margin-top:6px;" class="'+(sel?'fb-split':'')+'">'
    +'<div id="fb-list">'+list+'</div>'
    + (sel?admFbPanelHTML():'')
    +'</div>';


  // "Send a round" opens OVER the screen. Inline, it pushed the actual work
  // below the fold on every visit for a job he does about once a week.
  if(state.fbSendOpen){
    h+='<div style="position:fixed;inset:0;background:rgba(44,24,16,.42);z-index:900;display:flex;align-items:flex-start;justify-content:center;padding:24px 14px;overflow:auto;" onclick="if(event.target===this)admFbToggleSend()">'
      +'<div style="width:100%;max-width:720px;background:#f9f4ee;border-radius:14px;box-shadow:0 18px 50px rgba(44,24,16,.28);padding:16px 16px 6px;">'
        +'<div style="display:flex;justify-content:flex-end;"><button class="btn btn-sm" style="background:transparent;border-color:transparent;color:#4F4535;font-size:18px;line-height:1;padding:2px 8px;" title="Close" onclick="admFbToggleSend()">&times;</button></div>'
        + admFbSendHTML()
      +'</div></div>';
  }

  return h+'</div>';
}

/* ===================================================================
   RESPONSIVE CONTROL CENTRE — "Person is the hub".
   Phone  (A): cards grid → tap a card → full-screen person panel (Back to return).
   Wide   (B): people list on the left + that person's panel on the right.
   Same panel (admDetailFull) in both; same data + write-back + guard as before.
   =================================================================== */
function admIni(n){ var p=String(n||'').trim().split(/\s+/); return ((p[0]||'')[0]||'')+((p[1]||'')[0]||''); }
function admSignsAny(p){ if(p.src!=='foh') return false; var s=state.adminSigners||{}; for(var k in s){ if((s[k]||[]).indexOf(p.id)>-1) return true; } return false; }
function admBadges(p){ var b='';
  if(p.login) b+= p.login.is_admin?'<span class="px-badge px-admin">admin</span>':'<span class="px-badge px-login">login</span>';
  if(admSignsAny(p)) b+='<span class="px-badge px-sig">signs</span>';
  if(!p.emp_id && p.src!=='office') b+='<span class="px-badge px-nc">no code</span>';
  if(p.src!=='office' && p.in_schedule===false) b+='<span class="px-badge px-off">off roster</span>';
  return b;
}
function admPeopleFiltered(){
  var people=admBuildPeople(), where=state.adminWhere||'all';
  var list=people.filter(function(p){ if(where==='all') return true; if(where==='missing') return !p.emp_id&&p.src!=='office'; if(where==='login') return !!p.login; return p.where===where; });
  list.sort(function(a,b){ return a.where.localeCompare(b.where)||admNorm(a.name).localeCompare(admNorm(b.name)); });
  return list;
}
function admResolvePick(list){ var keys=list.map(admKey); if(state.adminPick && keys.indexOf(state.adminPick)>-1) return state.adminPick; return keys[0]||null; }
function admBarHTML(){
  var all=admBuildPeople();
  var miss=all.filter(function(p){ return !p.emp_id&&p.src!=='office'; }).length;
  var logins=all.filter(function(p){ return !!p.login; }).length;
  var where=state.adminWhere||'all';
  var chipsDef=[['all','All · '+all.length],['Kitchen','Kitchen'],['FOH','FOH'],['Office','Office'],['missing','Missing code · '+miss],['login','Has login · '+logins]];
  var chipHTML=chipsDef.map(function(c){ return '<button class="ppl-chip'+(where===c[0]?' on':'')+'" data-w="'+c[0]+'" onclick="admSetWhere(\''+c[0]+'\')">'+admEsc(c[1])+'</button>'; }).join('');
  return '<div class="adm-head"><h2>People</h2><div style="display:flex;gap:8px;flex-wrap:wrap;"><button class="btn btn-sm" onclick="adminRefresh()">Refresh</button><button class="btn btn-sm" onclick="admPasteOpen()">Paste codes</button><button class="btn btn-sm" onclick="admAddLoginOpen(\'\')">+ Add login</button><button class="btn btn-gold" onclick="admAddOpen()">+ Add person</button></div></div>'
    // The count is state and stays; the instructions are the same every visit
    // and fold away.
    +'<div class="ppl-sum">Everyone who touches either app, in one place — <b>'+all.length+' people</b>.</div>'
    +admHowto('people','Tap a person to set their employee ID, app access and signing. '
      +'A code is optional — blank is fine for office &amp; freelance. Kitchen and FOH staff are read from '
      +'each app&rsquo;s own staff list; office people are logins with no staff record.','How this list works')
    +'<div class="px-bar"><input id="ppl-search" class="ppl-search" placeholder="Search name, code or role…" value="'+admEsc(state.adminQuery||'')+'" oninput="admApplyFilter()"></div>'
    +'<div class="ppl-chips">'+chipHTML+'</div>';
}
function admControlCentre(){
  var wide=window.innerWidth>=760;
  var list=admPeopleFiltered();
  var count='<div class="ppl-listhead"><span id="ppl-count">'+list.length+' shown</span></div>';
  if(wide){
    var pick=admResolvePick(list);
    var lastW='';
    var rows=list.map(function(p){ var h=''; if(p.where!==lastW){ lastW=p.where; h='<div class="px2-grp">'+admEsc(p.where)+'</div>'; } return h+admListRow(p,pick); }).join('') || '<div class="px-dempty" style="border:none;">No people found.</div>';
    var detail=pick?admDetailFull(admByKey(pick)):'<div class="px-dempty">Select a person on the left.</div>';
    return '<div class="adm-wrap">'+admBarHTML()
      +'<div class="px2-flex"><div class="px2-list" id="px-people">'+rows+'</div><div class="px2-detailwrap">'+detail+'</div></div>'
      +count+'</div>';
  }
  // narrow (phone): a tapped person shows full-screen; otherwise the cards grid
  if(state.adminPick && admByKey(state.adminPick)){
    return '<div class="adm-wrap"><button class="px-back" onclick="admBack()">← All people</button>'+admDetailFull(admByKey(state.adminPick))+'</div>';
  }
  var cards=list.map(admCard).join('') || '<div class="px-dempty">No people found.</div>';
  return '<div class="adm-wrap">'+admBarHTML()+'<div class="px-cards" id="px-people">'+cards+'</div>'+count+'</div>';
}
function admListRow(p,pick){
  var key=admKey(p);
  var hay=admNorm(p.name+' '+(p.emp_id||'')+' '+(p.role||'')+' '+(p.email||'')+' '+p.where);
  return '<button class="px-person px2-row'+(pick===key?' on':'')+'" data-hay="'+admEsc(hay)+'" onclick="admPick(\''+admEsc(key)+'\')">'
    +'<span class="px-av sm">'+admEsc(admIni(p.name))+'</span>'
    +'<span class="px2-rowtxt"><span class="nm">'+admEsc(p.name)+'</span><span class="rl">'+admEsc(p.role||p.email||p.where)+'</span></span>'
    +'<span class="px-rb">'+admBadges(p)+'</span></button>';
}
function admCard(p){
  var key=admKey(p);
  var hay=admNorm(p.name+' '+(p.emp_id||'')+' '+(p.role||'')+' '+(p.email||'')+' '+p.where);
  return '<button class="px-person px-card" data-hay="'+admEsc(hay)+'" onclick="admPick(\''+admEsc(key)+'\')">'
    +'<span style="display:flex;align-items:center;gap:9px;"><span class="px-av">'+admEsc(admIni(p.name))+'</span><span class="px-venue">'+admEsc(p.where)+'</span></span>'
    +'<span class="nm">'+admEsc(p.name)+'</span><span class="rl">'+admEsc(p.role||p.email||'')+'</span>'
    +'<span class="px-rb">'+admBadges(p)+'</span></button>';
}
function admPill(label,on,onclick){ return '<button class="px-pill'+(on?' on':'')+'" onclick="'+onclick+'">'+(on?'✓ ':'')+admEsc(label)+'</button>'; }
// A permission is not a module — it needs a sentence, because "Admin" on its
// own does not tell you it hands over everyone else's access too.
function admPowerRow(name, what, on, onclick){
  return '<button class="px-pow'+(on?' on':'')+'" onclick="'+onclick+'">'
    +'<i>'+(on?'&#10003;':'')+'</i>'
    +'<span><b>'+name+'</b><em>'+what+'</em></span>'
    +'<span class="px-pow-st">'+(on?'On':'Off')+'</span></button>';
}
function admDetailFull(p){
  if(!p) return '<div class="px-dempty">Select a person.</div>';
  var off=p.src==='office', key=admKey(p), ek=admEsc(key);
  var nameFld='<div class="px-fld"><label>Full name</label><input value="'+admEsc(p.name)+'" onchange="admPanelSave(\''+ek+'\',\'name\',this)"></div>';
  var codeFld=off
    ? '<div class="px-fld"><label>Employee ID</label><div class="ro">— office login —</div></div>'
    : '<div class="px-fld"><label>Employee ID</label><input value="'+admEsc(p.emp_id||'')+'" placeholder="— none —" onchange="admPanelSave(\''+ek+'\',\'code\',this)"></div>';
  var roleFld=off
    ? '<div class="px-fld"><label>Job title</label><input value="'+admEsc(p.role||'')+'" placeholder="e.g. General Manager" onchange="admPanelSave(\''+ek+'\',\'title\',this)"></div>'
    : '<div class="px-fld"><label>Role</label><input value="'+admEsc(p.role||'')+'" onchange="admPanelSave(\''+ek+'\',\'role\',this)"></div>';
  var emailFld=off?'<div class="px-fld"><label>Email</label><div class="ro">'+admEsc(p.email||'')+'</div></div>':'';
  var venueFld='<div class="px-fld"><label>Where</label><div class="ro">'+admEsc(p.where)+'</div></div>';
  var sectionFld=off?'':'<div class="px-fld"><label>'+(p.src==='foh'?'Section':'Station')+'</label><div class="ro">'+admEsc(p.section||'—')+'</div></div>';
  var schedSec='';
  if(p.src!=='office'){
    var inSch=p.in_schedule!==false;
    var sched_which=(p.src==='kitchen'?'Kitchen':'FOH');
    schedSec='<div class="px-psec"><div class="px-pslbl">'+sched_which+' weekly schedule (roster)</div>'
      +'<button class="px-pill'+(inSch?' on':'')+'" onclick="admScheduleToggle(\''+ek+'\')">'+(inSch?'✓ Shows in the schedule':'Hidden from the schedule')+'</button>'
      +admHowto('sched','Turn this off for people who shouldn’t appear on the weekly roster (office, freelance, on leave) — they stay in this list and keep their records.','What this does')
      +'</div>';
  }
  var loginSec='';
  if(p.login){
    var email=p.login.email, ee=admEsc(email);
    var mods=p.login.modules||[], notifs=p.login.notify||[];
    var nMod=ADMIN_MODULES.filter(function(m){ return mods.indexOf(m.k)>-1; }).length;

    // ── What this person actually has, in one line ──────────────────────
    // The panel used to open with nine identical pills for modules, then two
    // more for powers, then five for emails — sixteen chips in a row, and the
    // only way to read someone's access was to look at which were filled in.
    // The summary states it; the controls below stay for changing it.
    var sum=[];
    if(p.login.is_admin) sum.push('<span class="px-sum-adm">Admin</span>');
    if(p.login.is_hr) sum.push('<span class="px-sum-adm">HR</span>');
    sum.push('<b>'+nMod+'</b> of '+ADMIN_MODULES.length+' module'+(ADMIN_MODULES.length===1?'':'s'));
    if(admIsEventsEditor(p.login)) sum.push('can create &amp; send events');
    sum.push('<b>'+notifs.length+'</b> email'+(notifs.length===1?'':'s'));

    // Modules as a labelled grid rather than a pill wall: every module is on
    // the same line every time, so "does she have Revenue?" is a glance at a
    // fixed position instead of a scan of a reflowing row.
    var acc=ADMIN_MODULES.map(function(m){
      var on=mods.indexOf(m.k)>-1;
      return '<button class="px-acc'+(on?' on':'')+'" onclick="adminToggle(\''+ee+'\',\''+m.k+'\')">'
        +'<i>'+(on?'&#10003;':'')+'</i><span>'+admEsc(m.n)+'</span></button>';
    }).join('');

    // The two POWERS are not modules and never belonged in the same row as
    // them: one grants the whole admin area, the other lets someone send to a
    // guest. Each says what it means, because "Admin" alone does not.
    var powers=''
      +(fohIsAdmin() ? admPowerRow('Admin', 'Can open this Admin area and change anyone&rsquo;s access.',
          p.login.is_admin, 'adminToggleAdmin(\''+ee+'\')')
        +admPowerRow('HR', 'Can add and remove logins, set employee IDs and give any access except Admin. Sees People only in Admin.',
          p.login.is_hr, 'adminToggleHr(\''+ee+'\')') : '')
      +admPowerRow('Events: create &amp; send', 'Can build a private event and send proposals to guests, not just read them.',
          admIsEventsEditor(p.login), 'adminToggleEventsEdit(\''+ee+'\')');

    var notif=ADMIN_NOTIFY.map(function(nt){
      var on=notifs.indexOf(nt.k)>-1;
      return '<button class="px-acc'+(on?' on':'')+'" onclick="adminToggleNotify(\''+ee+'\',\''+nt.k+'\')">'
        +'<i>'+(on?'&#10003;':'')+'</i><span>'+admEsc(nt.n)+'</span></button>';
    }).join('');

    loginSec='<div class="px-psec">'
      +'<div class="px-pslbl">App access &middot; '+ee+'</div>'
      +'<div class="px-sum">'+sum.join('<span class="px-sum-sep">&middot;</span>')+'</div>'
      +admLoginLine(p.login)
      +'<div class="px-accgrid">'+acc+'</div>'
      +admApSection(email)
      +(typeof admAuditSection==='function' ? admAuditSection(email) : '')
      +'<div class="px-pslbl" style="margin-top:14px;">Permissions</div>'+powers
      +'<div class="px-pslbl" style="margin-top:14px;">Email alerts</div><div class="px-accgrid">'+notif+'</div>'
      +'</div>';
  } else if(!off){
    loginSec='<div class="px-psec"><div class="px-pslbl">App login</div><div class="px-dhint">No login — this person doesn’t sign in to the manager area. Add one only if they need access.</div><button class="px-pill" onclick="admAddLoginOpen(\''+ek+'\')">+ Add a login</button></div>';
  }
  var signSec='';
  if(p.src==='foh'){
    // Same control as the modules above it, for the same reason: this was the
    // last row of loose pills in the panel, and two different-looking things
    // that both mean "on/off" read as two different kinds of setting.
    var sg=state.adminSigners||{}, ACTS=ADM_SIGNER_ACTS;
    var st=ACTS.map(function(a){
      var on=(sg[a[0]]||[]).indexOf(p.id)>-1;
      return '<button class="px-acc'+(on?' on':'')+'" onclick="admSignerToggle(\''+a[0]+'\',\''+admEsc(String(p.id))+'\')">'
        +'<i>'+(on?'&#10003;':'')+'</i><span>'+admEsc(a[1])+'</span></button>';
    }).join('');
    signSec='<div class="px-psec"><div class="px-pslbl">Can tap-sign</div><div class="px-accgrid">'+st+'</div></div>';
  }
  // Both destructive actions together at the foot, behind a rule. "Remove login"
  // used to sit between Email alerts and Can tap-sign — a button that deletes
  // someone's access, placed mid-panel among toggles, one row from where the
  // thumb lands.
  var danger=[];
  if(p.login && admLoginState(p.login.email)!=='removed' && admLoginState(p.login.email)!=='none' && !adminIsLocked(p.login)) danger.push('<button class="px-prm" onclick="adminDeleteUser(\''+admEsc(p.login.email)+'\')">Remove login</button>');
  if(!off) danger.push('<button class="px-prm" onclick="admRemove(\''+p.src+'\',\''+admEsc(String(p.id))+'\')">Remove from '+(p.src==='kitchen'?'Kitchen':'FOH')+' staff</button>');
  var removeSec=danger.length?'<div class="px-danger">'+danger.join('')+'</div>':'';
  return '<div class="px-panel"><div class="px-phead"><span class="px-av lg">'+admEsc(admIni(p.name))+'</span><div style="min-width:0;"><div class="px-pname">'+admEsc(p.name)+'</div><div class="px-prole">'+admEsc(p.role||(off?'Office / HQ':''))+' · '+admEsc(p.where)+'</div><div class="px-rb">'+admBadges(p)+'</div></div></div>'
    +'<div class="px-flds">'+nameFld+codeFld+roleFld+venueFld+emailFld+sectionFld+'</div>'
    +schedSec+loginSec+signSec+removeSec+'</div>';
}
function admScheduleToggle(key){
  var p=admByKey(key); if(!p||p.src==='office') return;
  var cur=p.in_schedule!==false;
  admWrite(p,'in_schedule',!cur).then(function(ok){ if(!ok) return; renderMain(); admAfterRender(function(){ try{admApplyFilter();}catch(e){} }); admToast(cur?'Hidden from schedule':'Now shows in schedule'); });
}
function admPick(key){ state.adminPick=key; renderMain(); admAfterRender(function(){ try{admApplyFilter();}catch(e){} }); }
function admBack(){ state.adminPick=null; renderMain(); admAfterRender(function(){ try{admApplyFilter();}catch(e){} }); }
// save an edited field; writes back (foh_staff via sb / kitchen staff via sbKitchen / office name via app_users),
// runs the emp_id collision guard, reverts the box on clash or error. No full re-render = keeps typing smooth.
function admPanelSave(key,field,el){
  var p=admByKey(key); if(!p) return;
  var val=(el.value||'').trim();
  if(off_(p)&&field!=='name'&&field!=='title') return;
  if(field==='code'){ var c=admCodeClash(val,p.src,p.id); if(c){ alert('Employee ID '+val+' already belongs to '+c.name+' ('+c.where+').\n\nEach code must belong to one person — give this person a different code, or clear '+c.name+'’s first.'); el.value=p.emp_id||''; return; } }
  admWrite(p,field,val).then(function(ok){
    if(!ok){ el.value=(field==='code'?(p.emp_id||''):((field==='role'||field==='title')?(p.role||''):p.name)); return; }
    admToast('Saved');
    if(field==='title') renderMain();   // refresh the name-line under the header
  });
}
function off_(p){ return p.src==='office'; }
// re-render when the screen crosses the phone/wide breakpoint so the layout follows
if(typeof window!=='undefined' && !window.__admResizeBound){
  window.addEventListener('resize',function(){ if(state.currentTab!=='admin') return; var w=window.innerWidth>=760; if(w!==window.__admWide){ window.__admWide=w; renderMain(); admAfterRender(function(){ try{admApplyFilter();}catch(e){} }); } });
  window.__admResizeBound=true;
}
function admSignerToggle(action,id){
  var s=state.adminSigners||(state.adminSigners={});
  var arr=s[action]||(s[action]=[]);
  var i=arr.indexOf(id); if(i===-1) arr.push(id); else arr.splice(i,1);
  renderMain(); admSaveSigners();
}

/* ===================================================================
   CONTROL CENTRE — Excel-style People grid (the single hub).
   Reuses the existing data (admBuildPeople), the collision guard
   (admCodeClash), the write clients (sb / sbKitchen), signers
   (app_config via admSignerToggle) and logins (app_users). Nothing
   about write-back or the guard changes — this is presentation + power tools.
   =================================================================== */
function admKey(p){ return p.src+'|'+p.id; }
function admByKey(key){ var a=admBuildPeople(); for(var i=0;i<a.length;i++){ if(admKey(a[i])===key) return a[i]; } return null; }
function admAfterRender(fn){ setTimeout(fn,0); }
function admToast(msg){ var t=document.createElement('div'); t.className='px-toast'; t.textContent=msg; document.body.appendChild(t); setTimeout(function(){ if(t&&t.parentNode) t.parentNode.removeChild(t); },2200); }
function admClip(txt){ try{ if(navigator.clipboard&&navigator.clipboard.writeText){ navigator.clipboard.writeText(txt); return; } }catch(e){}
  var ta=document.createElement('textarea'); ta.value=txt; ta.style.position='fixed'; ta.style.opacity='0'; document.body.appendChild(ta); ta.focus(); ta.select(); try{ document.execCommand('copy'); }catch(e){} ta.remove(); }

function admSortVal(p,col){ if(col==='name') return admNorm(p.name); if(col==='code') return p.emp_id?admNorm(p.emp_id):'~~~~'; if(col==='role') return admNorm(p.role||p.email||''); return admNorm(p.where); }

// ── the grid ──
function admGrid(){
  var people=admBuildPeople();
  var miss=people.filter(function(p){ return !p.emp_id&&p.src!=='office'; }).length;
  var logins=people.filter(function(p){ return !!p.login; }).length;
  var where=state.adminWhere||'all';
  var chipsDef=[['all','All · '+people.length],['Kitchen','Kitchen'],['FOH','FOH'],['Office','Office / HQ'],['missing','Missing code · '+miss],['login','Has login · '+logins]];
  var chipHTML=chipsDef.map(function(c){ return '<button class="ppl-chip'+(where===c[0]?' on':'')+'" data-w="'+c[0]+'" onclick="admSetWhere(\''+c[0]+'\')">'+admEsc(c[1])+'</button>'; }).join('');
  var list=people.filter(function(p){ if(where==='all') return true; if(where==='missing') return !p.emp_id&&p.src!=='office'; if(where==='login') return !!p.login; return p.where===where; });
  var s=state.adminSort||{col:'where',dir:1};
  list.sort(function(a,b){ var v=admSortVal(a,s.col).localeCompare(admSortVal(b,s.col)); if(v===0&&s.col!=='name') v=admNorm(a.name).localeCompare(admNorm(b.name)); return v*s.dir; });
  var body=list.map(admRowHTML2).join('');
  function th(col,lbl){ var on=s.col===col; var ar=on?(s.dir>0?' ▲':' ▼'):''; return '<th class="'+(on?'sorted':'')+'" onclick="admSort(\''+col+'\')">'+admEsc(lbl)+ar+'</th>'; }
  var selN=Object.keys(state.adminSel||{}).length;
  var bulk= selN ? '<div class="px-bulk"><b>'+selN+' selected</b><button class="px-mini" onclick="admCopySelection()">Copy</button><button class="px-mini px-mini-red" onclick="admBulkRemove()">Remove selected</button><button class="px-mini" onclick="admClearSel()">Clear</button></div>' : '';
  return '<div class="adm-wrap">'
    +'<div class="adm-head"><h2>People — control centre</h2><div style="display:flex;gap:8px;flex-wrap:wrap;"><button class="btn btn-sm" onclick="adminRefresh()">Refresh</button><button class="btn btn-sm" onclick="admPasteOpen()">Paste codes</button><button class="btn btn-sm" onclick="admAddLoginOpen(\'\')">+ Add login</button><button class="btn btn-gold" onclick="admAddOpen()">+ Add person</button></div></div>'
    +'<div class="ppl-sum">Everyone who touches either app, in one place — <b>'+people.length+' people</b>. Click a cell to edit (Enter saves · Tab across · arrows move — like Excel). Tick rows for bulk Copy / Remove. Tap a row’s ▸ to set that person’s app access &amp; signing.</div>'
    +'<div class="px-bar"><input id="ppl-search" class="ppl-search" placeholder="Search name, code or role…" value="'+admEsc(state.adminQuery||'')+'" oninput="admApplyFilter()"></div>'
    +'<div class="ppl-chips">'+chipHTML+'</div>'
    +bulk
    +'<div class="px-tablewrap"><table class="px-tbl"><thead><tr><th class="px-selcol"><input type="checkbox" class="px-selall" onclick="admSelectAll(this)" title="Select all"></th>'
    +th('name','Name')+th('code','Code')+th('role','Role / email')+th('where','Where')+'<th></th></tr></thead>'
    +'<tbody id="px-body">'+(body||'<tr><td colspan="6" class="ppl-empty">No people found.</td></tr>')+'</tbody></table></div>'
    +'<div class="ppl-listhead"><span id="ppl-count">'+list.length+' shown</span></div>'
    +'</div>';
}
function admRowHTML2(p){
  var key=admKey(p), off=p.src==='office';
  var sel=!!(state.adminSel&&state.adminSel[key]);
  var open=state.adminExpanded===key;
  var codeTxt=p.emp_id?admEsc(p.emp_id):'—';
  var roleTxt=admEsc(p.role||'');
  var badge=p.login?(p.login.is_admin?'<span class="px-badge px-admin">admin</span>':'<span class="px-badge px-login">login</span>'):'';
  var hay=admNorm(p.name+' '+(p.emp_id||'')+' '+(p.role||'')+' '+(p.email||'')+' '+p.where);
  function cell(col,txt,editable,cls){
    if(editable) return '<td><span class="px-cell'+(cls?' '+cls:'')+'" tabindex="0" data-key="'+admEsc(key)+'" data-col="'+col+'" data-editable="1">'+txt+'</span></td>';
    return '<td><span'+(cls?' class="'+cls+'"':'')+'>'+txt+'</span></td>';
  }
  var tr='<tr class="px-row'+(sel?' sel':'')+'" data-key="'+admEsc(key)+'" data-where="'+admEsc(p.where)+'" data-src="'+p.src+'" data-hay="'+admEsc(hay)+'">'
    +'<td class="px-selcol"><input type="checkbox" class="px-sel" data-key="'+admEsc(key)+'" '+(sel?'checked':'')+' onclick="admToggleSel(this,event)"></td>'
    +cell('name',admEsc(p.name),true)
    +cell('code',codeTxt,!off,(p.emp_id?'':'miss'))
    +cell('role',roleTxt,true)
    +'<td><span class="px-where">'+admEsc(p.where)+'</span>'+badge+'</td>'
    +'<td style="text-align:right;"><button class="px-chev'+(open?' open':'')+'" onclick="admToggleExpand(\''+admEsc(key)+'\')" title="Access &amp; signing">▸</button></td>'
    +'</tr>';
  if(open) tr+='<tr class="px-detailrow"><td colspan="6">'+admDetailHTML(p)+'</td></tr>';
  return tr;
}
// per-person detail: app access (logins) + who-can-sign (FOH staff) + remove
function admDetailHTML(p){
  var parts=[];
  if(p.login){
    var email=p.login.email;
    var mods=ADMIN_MODULES.map(function(m){ var on=(p.login.modules||[]).indexOf(m.k)!==-1; return '<label class="adm-tick"><input type="checkbox" '+(on?'checked':'')+' onchange="adminToggle(\''+admEsc(email)+'\',\''+m.k+'\')"> '+m.n+'</label>'; }).join('');
    var canEditEv=admIsEventsEditor(p.login);
    var hasEventsMod=(p.login.modules||[]).indexOf('privateevents')!==-1;
    var editTick='<label class="adm-tick adm-editcap" title="Create events and send guest emails — not just view"><input type="checkbox" '+(canEditEv?'checked':'')+' onchange="adminToggleEventsEdit(\''+admEsc(email)+'\')"> Events: create &amp; send</label>'+((canEditEv&&!hasEventsMod)?'<span class="px-dhint" style="margin-left:2px">(also tick “Events” so they can open it)</span>':'');
    var adm=fohIsAdmin() ? '<label class="adm-tick adm-admin"><input type="checkbox" '+(p.login.is_admin?'checked':'')+' onchange="adminToggleAdmin(\''+admEsc(email)+'\')"> Admin</label>'
      +'<label class="adm-tick adm-admin"><input type="checkbox" '+(p.login.is_hr?'checked':'')+' onchange="adminToggleHr(\''+admEsc(email)+'\')"> HR</label>' : '';
    var notif=ADMIN_NOTIFY.map(function(nt){ var on=(p.login.notify||[]).indexOf(nt.k)!==-1; return '<label class="adm-tick adm-notif"><input type="checkbox" '+(on?'checked':'')+' onchange="adminToggleNotify(\''+admEsc(email)+'\',\''+nt.k+'\')"> '+nt.n+'</label>'; }).join('');
    parts.push('<div class="px-dsec"><div class="px-dlbl">App access — '+admEsc(email)+'</div><div class="adm-ticks">'+mods+editTick+adm+'</div><div class="adm-ticks" style="margin-top:7px;"><span class="adm-emails-lbl">Emails:</span>'+notif+'</div><div style="margin-top:9px;">'+admLoginLine(p.login)+((admLoginState(email)==='removed'||admLoginState(email)==='none'||adminIsLocked(p.login))?'':'<button class="px-mini px-mini-red" onclick="adminDeleteUser(\''+admEsc(email)+'\')">Remove login</button>')+'</div></div>');
  }
  if(p.src==='foh'){
    var sg=state.adminSigners||{}; var ACTS=ADM_SIGNER_ACTS;
    var ticks=ACTS.map(function(a){ var on=(sg[a[0]]||[]).indexOf(p.id)!==-1; return '<label class="adm-tick"><input type="checkbox" '+(on?'checked':'')+' onchange="admSignerToggle(\''+a[0]+'\',\''+admEsc(String(p.id))+'\')"> '+a[1]+'</label>'; }).join('');
    parts.push('<div class="px-dsec"><div class="px-dlbl">Can tap-sign</div><div class="adm-ticks">'+ticks+'</div></div>');
  }
  if(!p.login && p.src!=='office'){
    parts.push('<div class="px-dsec"><div class="px-dlbl">App login</div><div class="px-dhint">No login — this person doesn’t sign in to the manager area. Add one only if they need access.</div><button class="px-mini" onclick="admAddLoginOpen(\''+admEsc(admKey(p))+'\')">+ Add a login for '+admEsc(p.name)+'</button></div>');
  }
  if(p.src!=='office'){
    parts.push('<div class="px-dsec"><button class="px-mini px-mini-red" onclick="admRemove(\''+p.src+'\',\''+admEsc(String(p.id))+'\')">Remove from '+(p.src==='kitchen'?'Kitchen':'FOH')+' staff</button></div>');
  }
  return '<div class="px-detail">'+(parts.join('')||'<div class="px-dhint">Nothing to configure for this person.</div>')+'</div>';
}
function admToggleExpand(key){ state.adminExpanded=(state.adminExpanded===key?null:key); renderMain(); admAfterRender(function(){ try{admApplyFilter();}catch(e){} }); }
function admSort(col){ var s=state.adminSort||(state.adminSort={col:'where',dir:1}); if(s.col===col) s.dir=-s.dir; else { s.col=col; s.dir=1; } renderMain(); admAfterRender(function(){ try{admApplyFilter();}catch(e){} }); }

// ── multi-select + bulk actions ──
function admToggleSel(cb,ev){
  state.adminSel=state.adminSel||{};
  var key=cb.getAttribute('data-key');
  if(ev&&ev.shiftKey&&state._admLastSel){
    var rows=Array.prototype.slice.call(document.querySelectorAll('#px-body .px-row')).filter(function(r){ return r.style.display!=='none'; });
    var keys=rows.map(function(r){ return r.getAttribute('data-key'); });
    var a=keys.indexOf(state._admLastSel), b=keys.indexOf(key);
    if(a>-1&&b>-1){ var lo=Math.min(a,b), hi=Math.max(a,b); for(var i=lo;i<=hi;i++) state.adminSel[keys[i]]=true; }
  } else { if(cb.checked) state.adminSel[key]=true; else delete state.adminSel[key]; }
  state._admLastSel=key;
  renderMain(); admAfterRender(function(){ try{admApplyFilter();}catch(e){} });
}
function admSelectAll(cb){
  state.adminSel=state.adminSel||{};
  var rows=document.querySelectorAll('#px-body .px-row');
  for(var i=0;i<rows.length;i++){ var r=rows[i]; if(r.style.display==='none') continue; var k=r.getAttribute('data-key'); if(cb.checked) state.adminSel[k]=true; else delete state.adminSel[k]; }
  renderMain(); admAfterRender(function(){ try{admApplyFilter();}catch(e){} });
}
function admClearSel(){ state.adminSel={}; renderMain(); admAfterRender(function(){ try{admApplyFilter();}catch(e){} }); }
async function admBulkRemove(){
  var keys=Object.keys(state.adminSel||{}); if(!keys.length) return;
  if(!confirm('Remove '+keys.length+' selected '+(keys.length===1?'person':'people')+'?\n\nStaff are deactivated (their records are kept); office logins are blocked and signed out. You can re-add later.')) return;
  var people=admBuildPeople(), byKey={}; people.forEach(function(p){ byKey[admKey(p)]=p; });
  for(var i=0;i<keys.length;i++){ var p=byKey[keys[i]]; if(!p) continue;
    if(p.src==='office'){ var lu=adminFind(p.id); if(lu && adminIsLocked(lu)) continue; await admLoginCall({ action:'revoke', email:p.id }); }
    else { var client=p.src==='foh'?sb:sbKitchen, table=p.src==='foh'?'foh_staff':'staff'; await client.from(table).update({active:false}).eq('id',p.id); }
  }
  state.adminSel={}; adminRefresh();
}
function admCopySelection(){
  var people=admBuildPeople(), sel=state.adminSel||{};
  var chosen=people.filter(function(p){ return sel[admKey(p)]; });
  var txt;
  if(chosen.length){ txt='Name\tEmployee ID\tRole\tWhere\n'+chosen.map(function(p){ return [p.name,(p.emp_id||''),(p.role||p.email||''),p.where].join('\t'); }).join('\n'); }
  else { var c=document.activeElement; if(c&&c.classList&&c.classList.contains('px-cell')){ txt=c.textContent==='—'?'':c.textContent; } else { admToast('Tick some rows first, then Copy.'); return; } }
  admClip(txt); admToast(chosen.length?('Copied '+chosen.length+' '+(chosen.length===1?'person':'people')):'Copied cell');
}

// ── inline cell editing + keyboard navigation (Excel feel) ──
function admVisibleCells(){ return Array.prototype.slice.call(document.querySelectorAll('#px-body .px-cell[data-editable="1"]')).filter(function(c){ var r=c.closest?c.closest('.px-row'):null; return r&&r.style.display!=='none'; }); }
function admMoveFromCell(cell,dir){
  var cells=admVisibleCells(), idx=cells.indexOf(cell); if(idx<0) return;
  var col=cell.getAttribute('data-col'), t=null;
  if(dir==='right') t=cells[idx+1]; else if(dir==='left') t=cells[idx-1];
  else { var same=cells.filter(function(c){ return c.getAttribute('data-col')===col; }); var j=same.indexOf(cell); t=dir==='down'?same[j+1]:same[j-1]; }
  if(t) t.focus();
}
function admFocusKeyCol(key,col,move){
  var cell=document.querySelector('#px-body .px-cell[data-key="'+key.replace(/"/g,'')+'"][data-col="'+col+'"]');
  if(!cell) return;
  if(move&&move!=='self') admMoveFromCell(cell,move); else cell.focus();
}
function admBeginEdit(cell,seed){
  if(!cell||cell.getAttribute('data-editing')==='1'||cell.getAttribute('data-editable')!=='1') return;
  var cur=cell.textContent; if(cur==='—') cur='';
  var key=cell.getAttribute('data-key'), col=cell.getAttribute('data-col');
  cell.setAttribute('data-editing','1');
  var inp=document.createElement('input'); inp.className='px-input'; inp.value=(seed!=null?seed:cur);
  cell.textContent=''; cell.appendChild(inp); inp.focus();
  if(seed==null){ try{ inp.select(); }catch(e){} } else { try{ inp.setSelectionRange(seed.length,seed.length); }catch(e){} }
  var done=false;
  function finish(commit,move){
    if(done) return; done=true; cell.removeAttribute('data-editing');
    var v=inp.value;
    if(commit && v.trim()!==cur.trim()){ admInlineSave(key,col,v,move); }
    else { cell.textContent=cur||(col==='code'?'—':''); cell.focus(); if(move&&move!=='self') admMoveFromCell(cell,move); }
  }
  inp.addEventListener('keydown',function(e){
    if(e.key==='Enter'){ e.preventDefault(); finish(true,'down'); }
    else if(e.key==='Escape'){ e.preventDefault(); finish(false,'self'); }
    else if(e.key==='Tab'){ e.preventDefault(); finish(true,e.shiftKey?'left':'right'); }
    e.stopPropagation();
  });
  inp.addEventListener('blur',function(){ finish(true,null); });
}
// writes back: foh_staff via sb, kitchen staff via sbKitchen, office name via app_users.
// mutates the cached record so the next render shows the new value before adminRefresh.
function admWrite(p,col,val){
  if(p.src==='office'){
    // Office logins live in app_users, not a staff table — name + job title only.
    // 'role' is the grid's column name for the same field the panel calls 'title'.
    if(col!=='name' && col!=='title' && col!=='role') return Promise.resolve(false);
    var u=adminFind(p.id); if(!u) return Promise.resolve(false);
    var next={email:u.email,name:u.name,title:u.title||null,modules:u.modules,is_admin:u.is_admin,notify:u.notify||[]};
    if(col==='name') next.name=val; else next.title=val||null;
    return adminSave(next).then(function(ok){ if(ok){ if(col==='name') u.name=val; else u.title=val||''; } return ok; });
  }
  var client=p.src==='foh'?sb:sbKitchen, table=p.src==='foh'?'foh_staff':'staff', payload={};
  if(col==='name') payload.name=val;
  else if(col==='code') payload.emp_id=val||null;
  else if(col==='role') payload[p.src==='foh'?'role':'designation']=val;
  else if(col==='in_schedule') payload.in_schedule=(val===true||val==='true');
  return client.from(table).update(payload).eq('id',p.id).then(function(res){
    if(res.error){
      if(col==='in_schedule' && /in_schedule/.test(res.error.message||''))
        alert('To use “show in schedule”, run this once in Supabase ('+(p.src==='foh'?'FOH':'Kitchen')+' project):\n\nalter table '+table+' add column if not exists in_schedule boolean not null default true;\nnotify pgrst,\'reload schema\';');
      else alert('Could not save: '+res.error.message);
      return false;
    }
    var rec=admStaffRec(p.src,p.id);
    if(rec){ if(col==='name') rec.name=val; else if(col==='code') rec.emp_id=val||null; else if(col==='role'){ if(p.src==='foh') rec.role=val; else rec.designation=val; } else if(col==='in_schedule') rec.in_schedule=payload.in_schedule; }
    return true;
  });
}
function admInlineSave(key,col,val,move){
  var p=admByKey(key); if(!p) return;
  val=(val||'').trim();
  if(col==='code'){
    var clash=admCodeClash(val,p.src,p.id);
    if(clash){ alert('Employee ID '+val+' already belongs to '+clash.name+' ('+clash.where+').\n\nEach code must belong to one person — give this person a different code, or clear '+clash.name+'’s first.'); renderMain(); admAfterRender(function(){ admFocusKeyCol(key,col,'self'); }); return; }
  }
  admWrite(p,col,val).then(function(ok){ renderMain(); admAfterRender(function(){ try{admApplyFilter();}catch(e){} admFocusKeyCol(key,col, ok?move:'self'); }); });
}
// one delegated key handler for the whole grid (bound once)
function admGridKey(e){
  if(state.currentTab!=='admin') return;
  var cell=document.activeElement;
  if(!cell||!cell.classList||!cell.classList.contains('px-cell')) return;
  if(cell.getAttribute('data-editing')==='1') return;
  var k=e.key;
  if(k==='ArrowRight'){ e.preventDefault(); admMoveFromCell(cell,'right'); }
  else if(k==='ArrowLeft'){ e.preventDefault(); admMoveFromCell(cell,'left'); }
  else if(k==='ArrowDown'){ e.preventDefault(); admMoveFromCell(cell,'down'); }
  else if(k==='ArrowUp'){ e.preventDefault(); admMoveFromCell(cell,'up'); }
  else if(k==='Enter'||k==='F2'){ e.preventDefault(); if(cell.getAttribute('data-editable')==='1') admBeginEdit(cell,null); }
  else if((e.ctrlKey||e.metaKey)&&(k==='c'||k==='C')){ e.preventDefault(); admCopySelection(); }
  else if(k&&k.length===1&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&cell.getAttribute('data-editable')==='1'){ admBeginEdit(cell,k); }
}
if(typeof document!=='undefined' && typeof window!=='undefined' && !window.__admKeyBound){ document.addEventListener('keydown',admGridKey,true); window.__admKeyBound=true; }

// ── add a login (the old "Users & Access" add-flow, now a modal) ──
function admAddLoginOpen(key){
  var nm=''; if(key){ var p=admByKey(key); if(p) nm=p.name; }
  state.admPwEmail=null;
  admModalOpen('Add a login',
    '<div class="pm-hint" style="margin-bottom:6px;">Creates their sign-in straight away. Give them the email and the starting password in person or on WhatsApp — they can change it from the home screen. They start with Activations and Closing Report; tick anything else after.</div>'
    +admFieldText('pm-login-email','Work email','','name@robertos.ae')
    +admFieldText('pm-login-name','Full name',nm)
    +admFieldText('pm-login-pw','Starting password','','At least 8 characters.'),
    '<button class="btn btn-sm" onclick="admModalClose()">Cancel</button><button id="pm-save" class="btn btn-gold" onclick="admAddLoginSave()">Create login</button>');
  admPwNoAutofill();
}
function admPasswordOpen(email){
  var u=adminFind(email); if(u && !admMayEdit(u)) return;
  state.admPwEmail=email;
  var st=admLoginState(email);
  admModalOpen(st==='active' ? 'Set a new password' : 'Create their login',
    '<div class="pm-hint" style="margin-bottom:6px;"><b>'+admEsc(email)+'</b> — '
      +(st==='active' ? 'their old password stops working straight away.' : 'they can sign in as soon as you save.')
      +' Tell them the password in person or on WhatsApp; they can change it from the home screen.</div>'
    +admFieldText('pm-login-pw','Password','','At least 8 characters.'),
    '<button class="btn btn-sm" onclick="admModalClose()">Cancel</button><button id="pm-save" class="btn btn-gold" onclick="admAddLoginSave()">Save password</button>');
  admPwNoAutofill();
}
function admPwNoAutofill(){
  var i=document.getElementById('pm-login-pw');
  if(i){ i.setAttribute('autocomplete','off'); i.setAttribute('autocapitalize','off'); i.setAttribute('spellcheck','false'); }
}
async function admAddLoginSave(){
  var fixed=state.admPwEmail;
  var em=(fixed || admVal('pm-login-email')).trim().toLowerCase();
  var nm=admVal('pm-login-name').trim();
  var pw=admVal('pm-login-pw');
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)){ alert('Type their work email first.'); return; }
  if(pw.length<8){ alert('The password needs at least 8 characters.'); return; }
  var ex=adminFind(em); if(ex && !admMayEdit(ex)) return;
  var btn=document.getElementById('pm-save'), label=btn?btn.textContent:'';
  if(btn){ btn.disabled=true; btn.textContent='Saving…'; }
  var d=await admLoginCall({ action:'create', email:em, name:nm, password:pw, modules:FOH_DEFAULT_MODULES.slice() });
  if(!d){ if(btn){ btn.disabled=false; btn.textContent=label; } return; }
  state.admPwEmail=null;
  admModalClose();
  admToast(d.created ? 'Login created for '+em : 'Password set for '+em);
  adminRefresh();
}

// ── paste a column of employee IDs from Excel (Name [tab] Code) ──
function admPasteOpen(){
  admModalOpen('Paste employee IDs from Excel',
    '<div class="pm-hint" style="margin-bottom:8px;">Copy two columns from Excel — <b>Name</b> then <b>Employee ID</b> — and paste below. Each name is matched to a person and the code filled in. Clashing codes and unknown names are skipped.</div>'
    +'<textarea id="pm-paste" style="width:100%;height:150px;box-sizing:border-box;border:1px solid #d8cbb6;border-radius:9px;padding:10px;font:13px ui-monospace,Menlo,monospace;" placeholder="Jad Ballout&#9;100161&#10;Aung Htwe&#9;100200"></textarea>'
    +'<div id="pm-paste-preview"></div>',
    '<button class="btn btn-sm" onclick="admModalClose()">Cancel</button><button class="btn btn-gold" onclick="admPastePreview()">Preview</button>');
}
function admPastePreview(){
  var raw=(admVal('pm-paste')||'').split(/\r?\n/);
  var people=admBuildPeople();
  function findP(nm){ var s=admNorm(nm); if(!s) return null;
    var ex=people.filter(function(p){ return admNorm(p.name)===s; }); if(ex.length===1) return ex[0]; if(ex.length>1) return {ambig:true};
    var pre=people.filter(function(p){ var n=admNorm(p.name); return n.indexOf(s+' ')===0 || s.indexOf(n+' ')===0; }); if(pre.length===1) return pre[0]; if(pre.length>1) return {ambig:true};
    return null; }
  var plan=[];
  raw.forEach(function(line){ if(!line.trim()) return; var parts=line.split('\t'); if(parts.length<2) parts=line.split(/\s{2,}|,/);
    var nm=(parts[0]||'').trim(), code=(parts[1]||'').trim(); if(!nm) return;
    var p=findP(nm);
    if(!p){ plan.push({nm:nm,code:code,status:'unmatched'}); return; }
    if(p.ambig){ plan.push({nm:nm,code:code,status:'ambig'}); return; }
    if(p.src==='office'){ plan.push({nm:nm,code:code,status:'office'}); return; }
    if(!code){ plan.push({nm:nm,code:'',person:p,status:'blank'}); return; }
    if(admNorm(p.emp_id)===admNorm(code)){ plan.push({nm:nm,code:code,person:p,status:'same'}); return; }
    var clash=admCodeClash(code,p.src,p.id); if(clash){ plan.push({nm:nm,code:code,person:p,status:'clash',clash:clash}); return; }
    plan.push({nm:nm,code:code,person:p,status:'set'});
  });
  state.admPastePlan=plan;
  var setN=plan.filter(function(x){ return x.status==='set'; }).length;
  var ICON={set:'✓ will set',unmatched:'? no match',ambig:'? more than one match',office:'– office (no code field)',blank:'– blank, skipped',same:'– already set',clash:'✗ code clash'};
  var rowsHTML=plan.map(function(x){
    var note=ICON[x.status]||x.status; if(x.status==='clash') note='✗ '+x.code+' already on '+x.clash.name;
    var col=x.status==='set'?'#2d6a4f':(x.status==='clash'||x.status==='unmatched'||x.status==='ambig'?'#b3402f':'#9c8a72');
    return '<div style="display:flex;justify-content:space-between;gap:10px;font-size:12.5px;padding:3px 0;border-bottom:1px solid #f1e9da;"><span>'+admEsc(x.nm)+(x.code?' · '+admEsc(x.code):'')+'</span><span style="color:'+col+';white-space:nowrap;">'+admEsc(note)+'</span></div>';
  }).join('');
  document.getElementById('pm-paste-preview').innerHTML='<div class="pm-hint" style="margin:10px 0 4px;"><b>'+setN+'</b> code'+(setN===1?'':'s')+' will be filled in'+(plan.length-setN>0?(' · '+(plan.length-setN)+' skipped'):'')+'.</div><div style="max-height:160px;overflow:auto;margin-bottom:6px;">'+rowsHTML+'</div>'+(setN?'<div style="text-align:right;"><button class="btn btn-gold" onclick="admPasteApply()">Fill '+setN+' code'+(setN===1?'':'s')+'</button></div>':'');
}
function admPasteApply(){
  var plan=(state.admPastePlan||[]).filter(function(x){ return x.status==='set'; });
  if(!plan.length){ admModalClose(); return; }
  (async function(){
    var ok=0;
    for(var i=0;i<plan.length;i++){ var x=plan[i];
      var c=admCodeClash(x.code,x.person.src,x.person.id); if(c) continue;   // re-check live (cache updates as we go)
      var done=await admWrite(x.person,'code',x.code); if(done) ok++;
    }
    admModalClose(); adminRefresh(); admToast('Filled '+ok+' code'+(ok===1?'':'s'));
  })();
}
function enterApp(module){
  if(fohBlocked(module)){ showManagerLanding(); return; }   // access gate
  logAppUsage('open', moduleOf(module));                    // usage tracker (fire-and-forget)
  if(module==='cotoletta'||module==='sundaysocial') fohMarkSeen(module);
  fohMarkSeen(moduleOf(module));                            // clears this user's NEW badge
  if(module==='admin') state.adminLoaded=false;             // always pull the latest list on open
  document.getElementById('landing').style.display = 'none';
  document.getElementById('app').style.display = 'block';
  try{ localStorage.setItem('rl_inapp','1'); }catch(e){}
  // If the user reached the manager area via an existing session
  // (showManagerLanding) rather than a fresh login (startApp), the data was
  // never loaded — without this the events page sits on "Loading…" forever.
  if(!state.events.length){
    lastLoad = Date.now();
    loadAll();
    startRealtime();
    attachSyncListeners();
  }
  loadRevenue();
  // Land in the chosen module — Revenue/Operations go straight there; Events keeps the
  // current Events-family tab (Leaders or an event) but NEVER another module's tab.
  var cur=state.currentTab;
  var target=(module==='revenue'||module==='operations'||module==='stocktake'||module==='admin'||module==='privateevents'||module==='reviews'||module==='reservations'||module==='resreports'||module==='bizlunch'||module==='modanight'||module==='cotoletta'||module==='sundaysocial'||module==='actionplan'||module==='audits'||module==='today') ? module
    : ((cur==='dashboard' || (cur && cur.indexOf('event_')===0)) ? cur : 'dashboard');
  switchTab(target);
}
function showLanding(){
  document.getElementById('landing').style.display = 'grid';
  document.getElementById('app').style.display = 'none';
  document.getElementById('foh-public').style.display = 'none';
  document.getElementById('foh-nav').style.display = 'none';
  try{ localStorage.removeItem('rl_inapp'); }catch(e){}
  applyFohAccess();
}
function switchTab(tab){
  var rt = resolveTab(tab);
  if(fohBlocked(rt)) rt = 'dashboard';   // access gate
  state.currentTab = rt;
  try{ localStorage.setItem('rl_tab', state.currentTab); }catch(e){}
  renderNav();
  renderMain();
}

// ── EVENTS MODULE moved to foh-events.js (data loading, renderMain/renderNav,
//    dashboard + event pages, week/task/finance actions, activity, live sync).
//    Loaded after this script — see the FOH file split. ──

// -- AUTH --
function openChangePassword(){
  document.getElementById('modal-title').textContent = 'Change Password';
  document.getElementById('modal-body').innerHTML = `
    <div class="form-group">
      <label class="form-label">New Password (min 8 characters)</label>
      <input class="form-input" id="cp-new" type="password" autocomplete="new-password">
    </div>
    <div class="form-group">
      <label class="form-label">Repeat New Password</label>
      <input class="form-input" id="cp-confirm" type="password" autocomplete="new-password">
    </div>
    <div id="cp-error" style="color:var(--red);font-size:12px;min-height:16px"></div>`;
  document.getElementById('modal-footer').innerHTML = `
    <button class="btn btn-outline" onclick="closeModal()">Cancel</button>
    <button class="btn btn-gold" id="cp-save" onclick="saveChangePassword()">Update Password</button>`;
  document.getElementById('modal-overlay').classList.add('open');
}

async function saveChangePassword(){
  const p1 = document.getElementById('cp-new').value;
  const p2 = document.getElementById('cp-confirm').value;
  const errEl = document.getElementById('cp-error');
  if(p1.length < 8){ errEl.textContent = 'Password must be at least 8 characters.'; return; }
  if(p1 !== p2){ errEl.textContent = 'Passwords do not match.'; return; }
  const btn = document.getElementById('cp-save');
  btn.disabled = true; btn.textContent = 'Saving...';
  const { error } = await sb.auth.updateUser({ password: p1 });
  btn.disabled = false; btn.textContent = 'Update Password';
  if(error){ errEl.textContent = 'Could not update password. Try again.'; return; }
  closeModal(); toast('Password updated');
}

function showLogin(){
  document.getElementById('login').classList.add('open');
  fohResetPane('signin');
  document.getElementById('landing').style.display = 'none';
  document.getElementById('app').style.display = 'none';
  const err = document.getElementById('login-error');
  if(err) err.textContent = '';
}

function restoreSession(){
  try{
    const owner = localStorage.getItem('rl_owner');
    if(owner) state.ownerFilter = owner;
    const leaderPriority = localStorage.getItem('rl_leader_priority');
    if(leaderPriority) state.leaderPriorityFilter = leaderPriority;
    if(localStorage.getItem('rl_inapp')==='1'){
      const tab = localStorage.getItem('rl_tab') || 'dashboard';
      state.currentTab = tab;
      document.getElementById('landing').style.display = 'none';
      document.getElementById('app').style.display = 'block';
    } else {
      document.getElementById('landing').style.display = 'grid';
      document.getElementById('app').style.display = 'none';
    }
  }catch(e){
    document.getElementById('landing').style.display = 'grid';
  }
}

function startApp(){
  document.getElementById('login').classList.remove('open');
  restoreSession();
  lastLoad = Date.now();
  loadAll();
  loadRevenue();
  startRealtime();
  attachSyncListeners();
}

// ── REVENUE MODULE moved to foh-revenue.js (loaded after this script, before foh-closing.js). See FOH file split. ──

// ── FORGOT PASSWORD ────────────────────────────────────────────────────────
// Reported 10 Sep 2026 by Chef Andrea: "Forgot my log in credential, my usual
// password doesn't work." The login screen offered him nothing at all -- the
// only recovery that existed was Francesco running reset-foh-password.ps1 by
// hand, and nothing on screen told anyone even to ask.
//
// This deliberately does NOT use sb.auth.resetPasswordForEmail(). That call is
// broken three ways on this project and every one of them fails SILENTLY --
// all three read off the Management API on 12 Sep 2026:
//   1. smtp_host is null. With no custom SMTP, Supabase's own sender delivers
//      only to project TEAM MEMBERS, so a @robertos.ae address never gets it.
//   2. rate_limit_email_sent = 2 -- two auth emails per hour for the whole app.
//   3. site_url = http://localhost:3000 and uri_allow_list is empty, so the
//      link in the email would send the person to localhost:3000.
// The app would have said "check your email" and no email would ever arrive.
//
// So recovery runs through the `password-reset` edge function on Resend -- the
// transport that already delivers the closing report -- and uses a typed CODE
// rather than a clicked link. A code behaves the same on the phone, the tablet
// and the laptop, and no redirect setting can break it.
var FOH_RESET_EMAIL = '';

function fohResetPane(which){
  document.getElementById('login-form-signin').style.display = (which === 'signin') ? 'block' : 'none';
  document.getElementById('login-reset-ask').style.display   = (which === 'ask')    ? 'block' : 'none';
  document.getElementById('login-reset-set').style.display   = (which === 'set')    ? 'block' : 'none';
}

function fohResetNote(msg){
  var el = document.getElementById('login-note');
  if (!msg){ el.style.display = 'none'; el.textContent = ''; return; }
  el.innerHTML = msg;
  el.style.display = 'block';
}

function fohResetOpen(){
  // Carry over whatever they already typed -- making someone retype their own
  // email address straight after failing to log in is a small insult.
  document.getElementById('reset-email').value = (document.getElementById('login-email').value || '').trim();
  document.getElementById('reset-ask-error').textContent = '';
  fohResetNote('');
  fohResetPane('ask');
  document.getElementById('reset-email').focus();
}

function fohResetCancel(){
  document.getElementById('login-error').textContent = '';
  fohResetPane('signin');
}

// One place that talks to the function, so both steps fail the same way.
async function fohResetCall(payload){
  try {
    var r = await fetch(SUPABASE_URL + '/functions/v1/password-reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_KEY,
                 'Authorization': 'Bearer ' + SUPABASE_KEY },
      body: JSON.stringify(payload)
    });
    var data = await r.json().catch(function(){ return {}; });
    if (r.ok && data && data.ok) return { ok: true };
    return { ok: false, error: (data && data.error) || 'Something went wrong. Please try again.' };
  } catch (e) {
    // fetch only throws when the network itself failed -- say that, rather
    // than blaming the code they just typed.
    return { ok: false, error: 'No connection. Check the wifi and try again.' };
  }
}

async function fohResetSend(again){
  var email = again ? FOH_RESET_EMAIL : (document.getElementById('reset-email').value || '').trim();
  var errEl = document.getElementById(again ? 'reset-set-error' : 'reset-ask-error');
  var btn   = document.getElementById(again ? 'reset-set-btn' : 'reset-send-btn');
  var label = btn.textContent;
  errEl.textContent = '';
  if (!email || email.indexOf('@') === -1){
    errEl.textContent = 'Enter the email address you sign in with.';
    return;
  }
  btn.disabled = true; btn.textContent = 'Sending...';
  var res = await fohResetCall({ action: 'request', email: email });
  btn.disabled = false; btn.textContent = label;
  if (!res.ok){ errEl.textContent = res.error; return; }

  FOH_RESET_EMAIL = email;
  // Deliberately says "if". The function never reveals whether an address has
  // an account, and neither should the screen in front of it.
  document.getElementById('reset-sent-note').innerHTML =
    'If <strong>' + fohEsc(email) + '</strong> has an account, a 6-digit code is on its way. ' +
    'It works for 15 minutes. If it is not there in a minute, look in your junk folder.';
  if (!again){
    document.getElementById('reset-code').value = '';
    document.getElementById('reset-pw1').value  = '';
    document.getElementById('reset-pw2').value  = '';
    document.getElementById('reset-set-error').textContent = '';
    fohResetPane('set');
    document.getElementById('reset-code').focus();
  } else {
    // Already on this pane, so the note above is the only thing that can move.
    // Say so in the place they are looking, not in a corner toast.
    document.getElementById('reset-set-error').textContent = '';
    document.getElementById('reset-code').value = '';
    document.getElementById('reset-code').focus();
  }
}

async function fohResetConfirm(){
  var code = (document.getElementById('reset-code').value || '').replace(/\D/g, '');
  var p1 = document.getElementById('reset-pw1').value;
  var p2 = document.getElementById('reset-pw2').value;
  var errEl = document.getElementById('reset-set-error');
  var btn = document.getElementById('reset-set-btn');
  errEl.textContent = '';
  // Everything they can fix themselves is checked BEFORE a try is spent on
  // the code -- five wrong tries kills it, and a typo in the repeat box
  // should not cost one of them.
  if (code.length !== 6){ errEl.textContent = 'Enter the 6-digit code from the email.'; return; }
  if (p1.length < 8){ errEl.textContent = 'Password must be at least 8 characters.'; return; }
  if (p1 !== p2){ errEl.textContent = 'The two passwords do not match.'; return; }

  btn.disabled = true; btn.textContent = 'Setting...';
  var res = await fohResetCall({ action: 'confirm', email: FOH_RESET_EMAIL, code: code, password: p1 });
  btn.disabled = false; btn.textContent = 'Set new password';
  if (!res.ok){ errEl.textContent = res.error; return; }

  // Straight back to a sign-in that is already half done for them, and the
  // confirmation sits in the panel they are looking at rather than in a
  // corner toast that fades.
  document.getElementById('login-email').value = FOH_RESET_EMAIL;
  document.getElementById('login-password').value = '';
  document.getElementById('login-error').textContent = '';
  fohResetNote('Password changed. Sign in with your new one.');
  fohResetPane('signin');
  document.getElementById('login-password').focus();
}

// The note shows the address back to the person who typed it, so it must not
// be able to carry markup into the panel.
function fohEsc(s){
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
                  .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

async function signIn(){
  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;
  const errEl = document.getElementById('login-error');
  const btn = document.getElementById('login-btn');
  if(!email || !password){ errEl.textContent = 'Enter your email and password.'; return; }
  btn.disabled = true; btn.textContent = 'Signing in...';
  const { data: authData, error } = await sb.auth.signInWithPassword({ email, password });
  btn.disabled = false; btn.textContent = 'Sign In';
  if(!error) state.userEmail = authData?.user?.email || email;
  if(error){
    errEl.textContent = 'Wrong email or password. Please try again.';
    return;
  }
  errEl.textContent = '';
  document.getElementById('login-password').value = '';
  document.getElementById('foh-public').style.display = 'none';
  document.getElementById('foh-nav').style.display = 'none';
  await loadFohAccess();
  startApp();
}

// Note: sign-out is handled by fohSignOut() (wired to the UI). The former
// orphaned signOut() helper was removed in the June 2026 cleanup.

// ── Date / time helpers (ported from Kitchen App) ──
function formatDate(d){
  var dt = new Date(d);
  return dt.getFullYear()+'-'+String(dt.getMonth()+1).padStart(2,'0')+'-'+String(dt.getDate()).padStart(2,'0');
}
function getMonday(d){
  var dt = new Date(d); var day = dt.getDay();
  dt.setDate(dt.getDate()+(day===0?-6:1-day));
  dt.setHours(12,0,0,0); return dt;
}
function addDays(d,n){
  var dt = new Date(d); dt.setDate(dt.getDate()+n);
  dt.setHours(12,0,0,0); return dt;
}
function formatTime(t){ return t ? String(t).substring(0,5) : ''; }
function calcHours(start, end, start2, end2){
  if(!start||!end) return 0;
  var sp=start.split(':'), ep=end.split(':');
  var mins=(parseInt(ep[0])*60+parseInt(ep[1]||0))-(parseInt(sp[0])*60+parseInt(sp[1]||0));
  if(mins<=0) mins+=1440;
  if(start2&&end2){
    var sp2=start2.split(':'), ep2=end2.split(':');
    var mins2=(parseInt(ep2[0])*60+parseInt(ep2[1]||0))-(parseInt(sp2[0])*60+parseInt(sp2[1]||0));
    if(mins2<=0) mins2+=1440;
    mins+=mins2;
  }
  return Math.round(mins/6)/10;
}

// ══════════════════════════════════════════════
//  FOH PUBLIC LAYER
// ══════════════════════════════════════════════


const FOH_SECTIONS = [
  { key: 'Management',     label: 'Management' },
  { key: 'Restaurant',     label: 'Restaurant' },
  { key: 'Head Waiter',    label: 'Head Waiter' },
  { key: 'Waiter/Waitress',label: 'Waiter / Waitress' },
  { key: 'Runners',        label: 'Runners' },
  { key: 'Bar',            label: 'Bar' },
  { key: 'Hostess Desk',   label: 'Hostess Desk' },
  { key: 'Security',       label: 'Security' },
  { key: 'Housekeeping',   label: 'Housekeeping' },
  { key: 'Cashiers',       label: 'Cashiers' },
];

// Department band colours for the PRINTED roster — strong, distinct, readable with white text.
const FOH_SECTION_PRINT_COLOR = {
  'Management':'#ead9db', 'Restaurant':'#d9e3f3', 'Head Waiter':'#d8ecde',
  'Waiter/Waitress':'#f1e4cf', 'Runners':'#d6e9e6', 'Bar':'#e3dcf0',
  'Hostess Desk':'#f1dde7', 'Security':'#e0e3e8', 'Housekeeping':'#f1e0d3',
  'Cashiers':'#e3ecd2',
};

const FOH_STATUS_META = {
  working: { label: '',    bg: 'working' },
  off:     { label: 'OFF', bg: 'off' },
  wo:      { label: 'WO',  bg: 'wo' },
  sl:      { label: 'SL',  bg: 'sl' },
  ul:      { label: 'UL',  bg: 'ul' },
  al:      { label: 'AL',  bg: 'al' },
  ph:      { label: 'PH',  bg: 'ph' },
  em:      { label: 'EM',  bg: 'em' },
  tr:      { label: 'TR',  bg: 'tr' },
  cat:     { label: 'CAT', bg: 'cat' },
  fs:      { label: 'FS',  bg: 'fs' },
};

// Status colours for PRINT — mirror the on-screen .sch-shift.<bg> backgrounds (print
// can't read the CSS classes). Keep in sync with the .sch-shift.* rules in the stylesheet.
const FOH_STATUS_PRINT_COLOR = {
  off:'#7f1d1d', wo:'#1d4ed8', sl:'#d97706', ul:'#475569', al:'#047857',
  ph:'#6d28d9', em:'#dc2626', tr:'#0f766e', cat:'#c2410c', fs:'#334155',
};

// Note: the former hardcoded FOH_ROSTER (and the renderFohSchedule day-chip
// view that used it) were removed in the June 2026 cleanup. The live schedule
// is the Supabase-backed module (openFohSchedule → foh_staff / foh_roster).

const FOH_EVENTS = {
  Mon: 'Listening Bar',
  Tue: 'Jazz Night',
  Wed: 'Comedy Club',
  Thu: 'Scala (Event)',
  Fri: '',
  Sat: 'El Septimo',
  Sun: ''
};

const DAYS_SHORT = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const DAYS_FULL  = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];

function fohTodayShort(){
  // Operational night, not wall clock: 00:00–06:00 Dubai still belongs to the
  // night being finished, so "tonight's event" doesn't flip at midnight.
  return DAYS_SHORT[new Date(RC.dubaiBusinessDate(new Date())+'T12:00:00').getDay()];
}
function fohTomorrowShort(){
  const d = new Date(RC.dubaiBusinessDate(new Date())+'T12:00:00'); d.setDate(d.getDate()+1);
  return DAYS_SHORT[d.getDay()];
}
function fohDateLabel(short){
  const idx = DAYS_SHORT.indexOf(short);
  return DAYS_FULL[idx] || short;
}

// ── HOME TAB ──
async function renderFohHome(){
  const today = fohTodayShort();
  const tomorrow = fohTomorrowShort();
  const todayEvent = FOH_EVENTS[today]||'';
  const tomorrowEvent = FOH_EVENTS[tomorrow]||'';
  const now = new Date();

  // Update date display in hero
  const dateEl = document.getElementById('foh-date-display');
  if(dateEl) dateEl.textContent = now.toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long'});

  // Update tonight day label
  const dayEl = document.getElementById('foh-tn-day');
  if(dayEl) dayEl.textContent = fohDateLabel(today);

  // Fetch covers
  try{
    const t=RC.dubaiBusinessDate(new Date()), td=new Date(t+'T12:00:00'); td.setDate(td.getDate()+1); const tm=localISO(td);
    const {data,error}=await sbKitchen.from('covers').select('service_date,night_covers,day_covers,updated_at').in('service_date',[t,tm]);
    if(error) throw error;
    const tr=(data||[]).find(r=>String(r.service_date).slice(0,10)===t);
    const tmr=(data||[]).find(r=>String(r.service_date).slice(0,10)===tm);
    const tnEl=document.getElementById('foh-tn-count');
    const tmEl=document.getElementById('foh-tm-count');
    const syncEl=document.getElementById('foh-tn-sync');
    // Lunch AND dinner (6 Oct 2026). The sync used to write the whole day as night_covers
    // with day_covers a hard 0, and this strip said "Tonight" over a number that counted
    // the lunch guests too. It now splits SevenRooms' DAY shift from dinner, so the day's
    // total is day + night and the strip says "Today" with the split underneath.
    const dayTot=r=>r?(Number(r.night_covers)||0)+(Number(r.day_covers)||0):null;
    const splitTxt=(d,n)=>(d==null||n==null)?'':(d+' lunch · '+n+' dinner');
    const tnSplit=document.getElementById('foh-tn-split');
    const tmSplit=document.getElementById('foh-tm-split');
    if(tnEl) tnEl.textContent=tr?dayTot(tr):'—';
    if(tmEl) tmEl.textContent=tmr?dayTot(tmr):'—';
    if(tnSplit) tnSplit.textContent=tr?splitTxt(Number(tr.day_covers)||0,Number(tr.night_covers)||0):'';
    if(tmSplit) tmSplit.textContent=tmr?splitTxt(Number(tmr.day_covers)||0,Number(tmr.night_covers)||0):'';
    // The `covers` table is a CACHE, written by the last laptop sync — it is not live, and
    // captioning it "Live · SevenRooms" is what let this screen read 52 on 20 Aug while the
    // Management landing and the Reservations book both read 58. Ask SevenRooms directly for
    // tonight (counts only, the same ?upcoming= read the landing strip already makes), and if
    // that cannot be reached, show the cached number with the DAY it was taken — never "Live".
    if(syncEl) syncEl.textContent = 'Checking SevenRooms…';
    let liveBooked = null, liveDay = null, liveNight = null;
    try{
      const r = await fetch(KITCHEN_URL+'/functions/v1/sevenrooms-sync?upcoming='+t, { method:'POST',
        headers:{ 'Content-Type':'application/json', 'Authorization':'Bearer '+KITCHEN_KEY, 'x-proxy-secret':KITCHEN_PROXY_SECRET } });
      if(r.ok){ const j = await r.json(); if(j && j.ok && j.booked!=null){ liveBooked = j.booked; liveDay = j.booked_day ?? null; liveNight = j.booked_night ?? null; } }
    }catch(_){ /* offline or the function is down — the cached figure below still stands */ }
    if(liveBooked !== null){
      if(tnEl) tnEl.textContent = liveBooked;
      if(tnSplit) tnSplit.textContent = splitTxt(liveDay, liveNight);
      if(syncEl) syncEl.textContent = 'Live · SevenRooms';
    } else if(tr && tr.updated_at){
      const d = new Date(tr.updated_at);
      const hm = d.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});
      const sameDay = localISO(d) === localISO(new Date());
      if(syncEl) syncEl.textContent = 'Last synced '+(sameDay ? hm : d.toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'})+' '+hm)+' · not live';
    } else {
      if(syncEl) syncEl.textContent = 'Not synced';
    }
  }catch(e){
    const s=document.getElementById('foh-tn-sync');if(s)s.textContent='Could not load';
  }
}


// Note: the legacy day-chip schedule view (renderFohSchedule / fohSelectDay,
// backed by the hardcoded FOH_ROSTER) was removed in the June 2026 cleanup —
// it was unreachable. The nav and module box open the Supabase-backed module
// below via openFohSchedule().


// ══════════════════════════════════════════════
//  FOH SCHEDULE MODULE
// ══════════════════════════════════════════════

let fohSchedWeekStart  = null;
let fohSchedRoster     = {};
let fohSchedStaff      = [];
let fohSchedView       = 'week';
let fohSchedEditTarget = null;
let fohSchedRTChannel  = null;
let fohSchedAttendance = {};
let fohSchedLastSync   = '';
// The last moment the punch clock is KNOWN to have reported, and the newest day it
// reported for: { at: ms, newest: 'YYYY-MM-DD' }. null = not known.
let fohSchedClockAt    = null;
let fohSchedEvents     = {};    // date(YYYY-MM-DD) -> [{slot,name}] (max 2 per day)
let fohSchedEventDate  = null;  // day being edited in the events modal
let fohSchedEventSel   = [];    // names currently selected in the events modal (max 2)
const FOH_EVENT_PRESETS = ['Listening Night','Jazz Bar','Comedy Night','Cigar','Aperitivo','Breakfast','Private Event','Brunch','Cotoletta Night','Sunday Social'];
function fohEvEsc(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

// The schedule unlocks with a MANAGER EMPLOYEE ID (an active Management row in foh_staff, or the
// Admin code). The database re-checks that ID on every write (foh_roster_upsert / _delete), so a
// team member cannot edit by going round the screen. Everyone else can still read the schedule.
var fohSchedEditor = null;        // {emp_id,name} of the manager who unlocked; cleared on lock
var fohSchedAskResolve = null;    // resolves the fohSchedAsk() promise when the ID box closes
function fohSchedAsk(){           // opens the ID box for a write that did not come from a cell tap
  return new Promise(function(resolve){
    if(fohSchedEditor){ resolve(true); return; }
    fohSchedAskResolve = resolve;
    fohSchedPendingAction = function(){ var r=fohSchedAskResolve; fohSchedAskResolve=null; if(r) r(true); };
    fohSchedOpenPin();
  });
}
function fohSchedAskCancelled(){ var r=fohSchedAskResolve; fohSchedAskResolve=null; if(r) r(false); }
var FOH_SCHED_LOCKED_ERR = { message:'Editing is locked - a manager has to unlock it with their employee ID.' };
// ── Save safety net ─────────────────────────────────────────────────────────
// A schedule change that does not land must NEVER look as if it did (Giorgia, 30 Oct 2026: "the
// changes were not saving"). Every schedule write goes through fohRosterUpsert / fohRosterDelete
// below, so this is the one place that (1) reads the rows back to prove they are in the database,
// (2) keeps a red "NOT SAVED — Try again" bar on screen until the change lands or is dismissed,
// (3) marks the day red in the grid, and (4) logs the failure to reset_log so the cause can be read
// afterwards instead of asked for. opts.quiet = the caller reports its own failure (multi-step
// writes that roll back); opts.label = what to call the change in the bar.
var fohSchedFailed = [];          // [{id, op:'upsert'|'delete'|'note', arg, label, why}]
var fohSchedFailedKeys = {};      // 'staffId|date' -> true, drawn red by fohSchedDayCellHtml
var fohSchedFailSeq = 0;
function fohSchedFailWhy(err){
  var m = String((err && err.message) || err || '');
  if(/failed to fetch|networkerror|load failed|network request/i.test(m) || (typeof navigator!=='undefined' && navigator.onLine===false)) return 'No connection to the server.';
  return m || 'Unknown error.';
}
function fohSchedFailLabel(op, arg){
  if(op==='upsert'){
    var r=arg.rows||[], a=r[0]||{}, d=String(a.work_date||'').slice(0,10);
    return r.length===1 ? fohSchedStaffName(a.staff_id)+', '+fohSchedDayLabel(d) : r.length+' shifts (from '+fohSchedStaffName(a.staff_id)+', '+fohSchedDayLabel(d)+')';
  }
  if(arg.ids && arg.ids.length===1 && arg.from && arg.from===arg.to) return 'clearing '+fohSchedStaffName(arg.ids[0])+', '+fohSchedDayLabel(arg.from);
  return 'removing shifts'+(arg.from?' '+arg.from:'')+(arg.to&&arg.to!==arg.from?' to '+arg.to:'');
}
function fohSchedFailKeys(op, arg){
  var keys=[];
  if(op==='upsert') (arg.rows||[]).forEach(function(x){ keys.push(fohSchedRosterKey(x.staff_id, String(x.work_date).slice(0,10))); });
  else if(op==='delete' && arg.ids && arg.from && arg.from===arg.to) arg.ids.forEach(function(id){ keys.push(fohSchedRosterKey(id, arg.from)); });
  return keys;
}
function fohSchedLogFail(f, arg){
  try{
    var n = f.op==='upsert' ? (arg.rows||[]).length : ((arg && arg.ids) ? arg.ids.length : 0);
    var who = fohSchedEditor || {};
    var dev = /iPhone|iPad|Android/i.test(navigator.userAgent||'') ? 'mobile' : 'desktop';
    sb.from('reset_log').insert({ app:'foh', action:'sched_save_failed', scope:(f.label+' | '+f.why+' | '+dev).slice(0,300), item_count:n, emp_id:who.emp_id||'-', emp_name:who.name||'unknown' }).then(function(){},function(){});
  }catch(e){}
}
function fohSchedReportFail(op, arg, err, label){
  var f={ id:++fohSchedFailSeq, op:op, arg:arg, label:label||fohSchedFailLabel(op,arg), why:fohSchedFailWhy(err) };
  fohSchedFailed.push(f);
  fohSchedFailKeys(op,arg).forEach(function(k){ fohSchedFailedKeys[k]=true; });
  console.error('Schedule save failed:', f.label, err);
  fohSchedLogFail(f, arg);
  fohSchedRenderFailBar();
  return f;
}
function fohSchedDropFail(id){
  fohSchedFailed = fohSchedFailed.filter(function(x){ return x.id!==id; });
  fohSchedFailedKeys = {};
  fohSchedFailed.forEach(function(x){ fohSchedFailKeys(x.op,x.arg).forEach(function(k){ fohSchedFailedKeys[k]=true; }); });
  fohSchedRenderFailBar();
  try{ fohRenderSchedView(); }catch(e){}
}
function fohSchedDismissFail(id){ fohSchedDropFail(id); }
async function fohSchedRetryFail(id){
  var f=fohSchedFailed.find(function(x){ return x.id===id; }); if(!f || f.op==='note') return;
  fohSchedDropFail(id);
  var res = f.op==='upsert' ? await fohRosterUpsert(f.arg.rows, f.arg.overwrite, {label:f.label}) : await fohRosterDelete(f.arg, {label:f.label});
  if(!res.error){ toast('Saved — '+f.label); try{ await fohLoadSchedData(); fohRenderSchedView(); }catch(e){} }
}
function fohSchedRenderFailBar(){
  var bar=document.getElementById('foh-save-fail-bar');
  if(!fohSchedFailed.length){ if(bar) bar.remove(); return; }
  if(!bar){ bar=document.createElement('div'); bar.id='foh-save-fail-bar'; bar.setAttribute('role','alert'); document.body.appendChild(bar); }
  bar.style.cssText='position:fixed;top:0;left:0;right:0;z-index:100000;background:#8f1d12;color:#fff;padding:10px 14px;font:600 14px/1.4 Inter,system-ui,sans-serif;box-shadow:0 3px 12px rgba(0,0,0,.35);max-height:45vh;overflow:auto';
  var btn='style="min-height:36px;padding:6px 14px;border-radius:8px;border:1px solid #fff;font:700 13px Inter,system-ui,sans-serif;cursor:pointer;';
  bar.innerHTML = fohSchedFailed.map(function(f){
    return '<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:4px 0">'+
      '<div style="flex:1 1 220px"><b>NOT SAVED</b> — '+fohEvEsc(f.label)+'. '+fohEvEsc(f.why)+(f.op==='note'?'':' <span style="font-weight:400">The schedule still shows the old value.</span>')+'</div>'+
      (f.op==='note'?'':'<button type="button" onclick="fohSchedRetryFail('+f.id+')" '+btn+'background:#fff;color:#8f1d12">Try again</button>')+
      '<button type="button" onclick="fohSchedDismissFail('+f.id+')" '+btn+'background:transparent;color:#fff">Dismiss</button></div>';
  }).join('');
}
// Read the rows back: "no error" from the server is not proof they are there. Returns how many are
// missing or different; 0 when everything is there OR when the check itself could not run — a check
// that cannot run must never veto a save that worked.
async function fohSchedVerifyUpsert(rows, overwrite){
  try{
    var ids={}, dmin='9999-12-31', dmax='0000-01-01';
    rows.forEach(function(x){ ids[x.staff_id]=1; var d=String(x.work_date).slice(0,10); if(d<dmin) dmin=d; if(d>dmax) dmax=d; });
    var r=await sb.from('foh_roster').select('staff_id,work_date,status').in('staff_id',Object.keys(ids)).gte('work_date',dmin).lte('work_date',dmax);
    if(r.error || !r.data || r.data.length>=1000) return 0;   // PostgREST caps at 1000 — a truncated read proves nothing
    var have={}; r.data.forEach(function(x){ have[x.staff_id+'|'+String(x.work_date).slice(0,10)]=x.status; });
    var bad=0;
    rows.forEach(function(x){ var k=x.staff_id+'|'+String(x.work_date).slice(0,10); if(!(k in have) || (overwrite!==false && x.status && have[k]!==x.status)) bad++; });
    return bad;
  }catch(e){ return 0; }
}
async function fohSchedVerifyDelete(f){
  try{
    var q=sb.from('foh_roster').select('staff_id',{count:'exact',head:true});
    if(f.ids) q=q.in('staff_id',f.ids);
    if(f.from) q=q.gte('work_date',f.from);
    if(f.to) q=q.lte('work_date',f.to);
    if(f.after) q=q.gt('work_date',f.after);
    var r=await q; if(r.error) return 0; return r.count||0;
  }catch(e){ return 0; }
}
async function fohRosterUpsert(rows, overwrite, opts){
  opts = opts || {}; rows = [].concat(rows);
  var arg = { rows:rows, overwrite:overwrite };
  if(!fohSchedEditor && !(await fohSchedAsk())){
    if(!opts.quiet) fohSchedReportFail('upsert', arg, FOH_SCHED_LOCKED_ERR, opts.label);
    return { error:FOH_SCHED_LOCKED_ERR };
  }
  var r;
  try{ r = await sb.rpc('foh_roster_upsert', { p_emp:fohSchedEditor.emp_id, p_rows:rows, p_overwrite: overwrite!==false }); }
  catch(e){ r = { error:e }; }
  if(r.error && r.error.code==='42501'){ fohSchedLockNow(); r.error = { message:'That manager ID is no longer allowed to edit the schedule.' }; }
  if(!r.error && !opts.quiet){
    var miss = await fohSchedVerifyUpsert(rows, overwrite);
    if(miss) r.error = { message: miss+' of '+rows.length+' did not reach the database.' };
  }
  if(r.error && !opts.quiet) fohSchedReportFail('upsert', arg, r.error, opts.label);
  return { error:r.error };
}
// f = {ids:[uuid], from:'YYYY-MM-DD', to:'YYYY-MM-DD', after:'YYYY-MM-DD'} — at least one is required
async function fohRosterDelete(f, opts){
  opts = opts || {};
  if(!fohSchedEditor && !(await fohSchedAsk())){
    if(!opts.quiet) fohSchedReportFail('delete', f, FOH_SCHED_LOCKED_ERR, opts.label);
    return { error:FOH_SCHED_LOCKED_ERR };
  }
  var r;
  try{ r = await sb.rpc('foh_roster_delete', { p_emp:fohSchedEditor.emp_id, p_staff_ids:f.ids||null, p_from:f.from||null, p_to:f.to||null, p_after:f.after||null }); }
  catch(e){ r = { error:e }; }
  if(r.error && r.error.code==='42501'){ fohSchedLockNow(); r.error = { message:'That manager ID is no longer allowed to edit the schedule.' }; }
  if(!r.error && !opts.quiet){
    var left = await fohSchedVerifyDelete(f);
    if(left) r.error = { message: left+' shift'+(left===1?'':'s')+' are still in the database.' };
  }
  if(r.error && !opts.quiet) fohSchedReportFail('delete', f, r.error, opts.label);
  return { error:r.error };
}
const FOH_SCHED_LOCK_TIMEOUT = 5 * 60 * 1000;
let fohSchedUnlocked     = false;
let fohSchedClipboard    = null;   // copied shift {status,times…,srcStaff,srcDate,label}
let fohSchedPasteMode    = false;  // while true, tapping a cell pastes instead of opening the editor
let fohSchedLockTimer    = null;
let fohSchedPendingAction= null;
const FOH_ATT_START      = '2026-06-13';

// Auto-update guard hook: the ETag watcher and the service-worker reload (top of
// this file) must NOT reload the whole page while a manager is editing the
// schedule. Editing happens by tapping cells/buttons/native prompts, so the
// focus-based busy() check misses it and a mid-edit deploy would wipe the work.
// Expose an "editing now" signal: unlocked for edits, paste mode armed, or a
// schedule modal open. The reload is deferred until this returns false.
window.__schedEditing = function(){
  try{
    if(fohSchedUnlocked || fohSchedPasteMode) return true;
    // Any of these open = a manager is mid-edit; a deploy must not reload under them.
    // (schedule edit modals + the long closing-report form + the revenue day/budget editor)
    var ids = ['foh-sch-pin-modal','foh-sch-modal','foh-sch-ev-modal','cl-modal','rev-edit-modal'];
    for(var i=0;i<ids.length;i++){
      var m = document.getElementById(ids[i]);
      if(m && m.style.display !== 'none' && m.getClientRects().length) return true;   // offsetParent is always null on a fixed box, so it never saw them open
    }
  }catch(e){}
  return false;
};

// ── Traceable-send identity gate (validated against foh_staff) ──────────────
// Sends that leave the building (roster → HR, closing report → team) must carry
// who sent them. Prompt for an Employee ID, validate it against the active
// FOH staff list (super-user passcodes allowed, same as stock-take), return
// {emp_id,name} or null. Mirrors the kitchen resetIdentity() gate.
const FOH_SEND_SUPER = { '1212': 'Admin', '0000': 'Cost Controller' };
// MASTER CODE — a personal code that opens everything. Checked by the database (foh_master_check),
// never stored in a file. fohMasterInject adds a verified master code to one of the lookup maps so
// the existing checks accept it for the session.
async function fohMasterName(code){
  code = String(code==null?'':code).trim(); if(!code) return '';
  try{ var r = await sb.rpc('foh_master_check', { p_code: code }); return (r && r.data) || ''; }catch(e){ return ''; }
}
async function fohMasterInject(map, code){
  code = String(code==null?'':code).trim(); if(!code || map[code]) return false;
  var n = await fohMasterName(code); if(n){ map[code] = n; return true; } return false;
}
// TAP-YOUR-NAME picker. Shows ONLY the authorized signers for this action (set in
// Admin → Who can sign); if none are configured it falls back to all active staff.
// "I'm someone else" opens an on-brand keypad to enter an Employee ID / super-user
// code (1212/0000). Resolves to {emp_id,name} or null. actionKey e.g. 'closing_report'.
function fohPickPerson(actionLabel, actionKey, opts){
  opts=opts||{};
  return new Promise(function(resolve){
    var done=false, people=[], code='', fpkWarn='';
    function onKey(e){ if(e.key==='Escape') finish(null); }
    function finish(v){ if(done) return; done=true; var o=document.getElementById('fpk-ovl'); if(o) o.remove(); document.removeEventListener('keydown',onKey); resolve(v); }
    function box(){ return document.getElementById('fpk-box'); }
    function rankSec(sec){ var s=(sec||'').toLowerCase(); if(s.indexOf('manage')!==-1) return 0; if(s.indexOf('head')!==-1) return 1; return 2; }
    function initials(n){ var p=(n||'').trim().split(/\s+/); return (((p[0]||'')[0]||'')+((p[1]||'')[0]||'')).toUpperCase(); }
    var ov=document.createElement('div'); ov.id='fpk-ovl';
    ov.setAttribute('style','position:fixed;inset:0;z-index:100050;background:rgba(40,2,7,.5);display:flex;align-items:flex-start;justify-content:center;padding:22px 14px;overflow:auto;');
    ov.onclick=function(e){ if(e.target===ov) finish(null); };
    ov.innerHTML='<div id="fpk-box" style="background:#fff;border-radius:14px;max-width:520px;width:100%;padding:18px 18px 16px;box-shadow:0 14px 50px rgba(40,2,7,.3);"><div style="color:#4F4535;font-size:13px;padding:8px;">Loading…</div></div>';
    document.body.appendChild(ov);
    document.addEventListener('keydown',onKey);

    function showNames(filter){
      var b=box(); if(!b) return;
      var q=(filter||'').trim().toLowerCase();
      var useSearch=people.length>8;
      var html=people.filter(function(p){ return !q || (p.name||'').toLowerCase().indexOf(q)!==-1 || (p.role||'').toLowerCase().indexOf(q)!==-1; })
        .map(function(p){ var idx=people.indexOf(p);
          return '<button class="fpk-name" data-i="'+idx+'" style="display:flex;align-items:center;gap:9px;text-align:left;padding:9px 10px;border:1px solid #e4dccd;border-radius:9px;background:#fff;cursor:pointer;">'
            +'<span style="width:32px;height:32px;border-radius:50%;background:#eadfcd;color:#6b4a2e;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:600;flex:none;">'+admEsc(initials(p.name))+'</span>'
            +'<span style="min-width:0;"><span style="display:block;font-size:14px;font-weight:600;color:#2c1810;">'+admEsc(p.name||'')+'</span><span style="display:block;font-size:11.5px;color:#4F4535;">'+admEsc(p.role||'')+'</span></span></button>';
        }).join('');
      b.innerHTML='<div style="font-family:Georgia,serif;color:#6B1F2A;font-size:19px;">Who’s doing this?</div>'
        +'<div style="font-size:12.5px;color:#4F4535;margin:2px 0 12px;">Tap your name to '+admEsc(actionLabel)+'. It’s recorded.</div>'
        +fpkWarn
        +(useSearch?'<input id="fpk-search" placeholder="Search your name…" style="width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #d8cbb6;border-radius:9px;font-size:15px;margin-bottom:12px;">':'')
        +'<div id="fpk-list" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:9px;max-height:44vh;overflow:auto;">'+(html||'<div style="color:#4F4535;font-size:13px;padding:8px;">No match.</div>')+'</div>'
        +'<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:14px;border-top:0.5px solid #ece3d3;padding-top:12px;">'
          +'<button id="fpk-other" style="font-size:13px;color:#6B1F2A;border:0.5px solid #6B1F2A;background:transparent;border-radius:9px;padding:9px 13px;cursor:pointer;">I’m someone else — use my ID</button>'
          +'<button id="fpk-cancel" class="btn btn-sm">Cancel</button></div>';
      var s=document.getElementById('fpk-search'); if(s){ s.value=filter||''; s.oninput=function(){ showNames(s.value); }; setTimeout(function(){ try{s.focus();}catch(e){} },20); }
      var btns=b.querySelectorAll('.fpk-name'); for(var j=0;j<btns.length;j++){ btns[j].onclick=function(){ var pp=people[+this.getAttribute('data-i')]; finish({emp_id: pp.emp_id?String(pp.emp_id):null, name: pp.name}); }; }
      document.getElementById('fpk-other').onclick=function(){ code=''; showKeypad(); };
      document.getElementById('fpk-cancel').onclick=function(){ finish(null); };
    }
    function showKeypad(){
      var b=box(); if(!b) return;
      var cells='';
      for(var i=0;i<6;i++){ var ch=code[i]; var active=(i===code.length);
        cells+='<span style="width:34px;height:42px;border:'+(active?'1px solid #6B1F2A':'0.5px solid '+(ch?'#cbb89c':'#e4dccd'))+';border-radius:9px;display:flex;align-items:center;justify-content:center;font-size:20px;color:#2c1810;">'+(ch||(active?'<span style=\"color:#4F4535\">_</span>':''))+'</span>'; }
      function k(d){ return '<button class="fpk-k" data-d="'+d+'" style="padding:13px 0;font-size:18px;color:#2c1810;border:0.5px solid #e4dccd;border-radius:9px;background:#fff;cursor:pointer;">'+d+'</button>'; }
      var pad=''; ['1','2','3','4','5','6','7','8','9'].forEach(function(d){ pad+=k(d); });
      pad+='<button id="fpk-bk" style="padding:13px 0;font-size:20px;color:#4F4535;border:0.5px solid #e4dccd;border-radius:9px;background:#fff;cursor:pointer;">⌫</button>';
      pad+=k('0');
      pad+='<button id="fpk-ok" style="padding:13px 0;font-size:18px;color:#fff;background:#6B1F2A;border:0.5px solid #6B1F2A;border-radius:9px;cursor:pointer;">✓</button>';
      var ktitle=opts.title||'Enter your employee ID';
      b.innerHTML='<div style="font-family:Georgia,serif;color:#6B1F2A;font-size:19px;">'+admEsc(ktitle)+'</div>'
        +'<div style="font-size:12.5px;color:#4F4535;margin:2px 0 12px;">'+(opts.superOnly?'Manager / super-user code, to ':'Your ID or manager code, to ')+admEsc(actionLabel)+'.</div>'
        +'<div style="display:flex;gap:7px;justify-content:center;margin-bottom:12px;">'+cells+'</div>'
        +'<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;">'+pad+'</div>'
        +'<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:14px;border-top:0.5px solid #ece3d3;padding-top:12px;">'
          +(opts.codeOnly?'<span></span>':'<button id="fpk-back" style="font-size:13px;color:#6B1F2A;background:none;border:none;cursor:pointer;padding:0;">← Back to names</button>')
          +'<button id="fpk-cancel2" class="btn btn-sm">Cancel</button></div>';
      var ks=b.querySelectorAll('.fpk-k'); for(var j=0;j<ks.length;j++){ ks[j].onclick=function(){ if(code.length<6){ code+=this.getAttribute('data-d'); showKeypad(); } }; }
      document.getElementById('fpk-bk').onclick=function(){ code=code.slice(0,-1); showKeypad(); };
      document.getElementById('fpk-ok').onclick=submitCode;
      var bk2=document.getElementById('fpk-back'); if(bk2) bk2.onclick=function(){ showNames(''); };
      document.getElementById('fpk-cancel2').onclick=function(){ finish(null); };
    }
    async function submitCode(){
      var id=(code||'').trim(); if(!id) return;
      await fohMasterInject(FOH_SEND_SUPER, id);
      if(FOH_SEND_SUPER[id]){ finish({emp_id:id,name:FOH_SEND_SUPER[id]}); return; }
      if(opts.superOnly){ alert('That isn’t a manager / super-user code.'); code=''; showKeypad(); return; }
      sb.from('foh_staff').select('name,emp_id').eq('emp_id',id).eq('active',true).limit(1).then(function(r){
        var s=r.data&&r.data[0]; if(s) finish({emp_id:id,name:s.name}); else { alert('ID "'+id+'" was not found. Try again or tap Cancel.'); code=''; showKeypad(); }
      });
    }
    if(opts.codeOnly){ showKeypad(); return; }   // skip names, go straight to the keypad
    Promise.all([
      sb.from('foh_staff').select('id,name,emp_id,role,section').eq('active',true),
      actionKey ? sb.from('app_config').select('value').eq('key','signers').limit(1) : Promise.resolve({data:null})
    ]).then(function(res){
      if(res[0] && res[0].error){
        console.error('Staff picker load error:', res[0].error);
        toast('Could not load the staff list — try again.', true);
      }
      var all=(res[0]&&res[0].error)?[]:((res[0]&&res[0].data)||[]);
      var cfg=(res[1]&&res[1].data&&res[1].data[0])?(res[1].data[0].value||{}):{};
      var ids=(actionKey && cfg[actionKey] && cfg[actionKey].length)?cfg[actionKey]:null;
      people = ids ? all.filter(function(p){ return ids.indexOf(p.id)!==-1; }) : all;
      // Fails OPEN on purpose: a list that has emptied must never mean nobody can
      // sign the closing report at 2am. But it says so, because until now an
      // emptied list and a list nobody ever set looked identical — the picker
      // simply showed the whole team either way, for as long as that lasted.
      // Only when a list WAS set (ids) and everyone on it has gone.
      if(ids && !people.length){
        people = all;
        fpkWarn = '<div style="background:#FBF0E6;border:0.5px solid #E0C4BE;border-radius:9px;padding:9px 11px;margin:0 0 12px;font-size:12.5px;color:#6B1F2A;line-height:1.45;">'
          + '<b>Everyone is listed below.</b> The people approved for this have all left the team, so it is open to everyone tonight. '
          + 'It is already flagged on the Admin screen &mdash; carry on.</div>';
      }
      if(!people.length) people=all;
      people.sort(function(a,b){ return rankSec(a.section)-rankSec(b.section)||(a.name||'').localeCompare(b.name||''); });
      showNames('');
    });
  });
}
async function fohRequireStaffId(actionLabel, actionKey, opts){
  if(typeof fohPickPerson==='function') return await fohPickPerson(actionLabel, actionKey, opts);
  // Fallback: typed Employee ID (kept in case the picker fails to load).
  var id = (prompt('Enter your Employee ID to '+actionLabel+'.\n\nThis is recorded.')||'').trim();
  if(!id) return null;
  await fohMasterInject(FOH_SEND_SUPER, id);
  if(FOH_SEND_SUPER[id]) return { emp_id:id, name:FOH_SEND_SUPER[id] };
  var res = await sb.from('foh_staff').select('name,emp_id').eq('emp_id', id).eq('active', true).limit(1);
  var s = res.data && res.data[0];
  if(!s){ alert('Employee ID "'+id+'" was not found in the staff list.\nCancelled.'); return null; }
  return { emp_id:id, name:s.name };
}
// Best-effort audit — silent if the reset_log table isn't created in the FOH
// project yet; the ID gate above is the real protection either way.
async function fohLogSend(who, action, scope){
  try{ await sb.from('reset_log').insert({ app:'foh', action:action, scope:scope||null, item_count:null, emp_id:who.emp_id, emp_name:who.name }); }
  catch(e){ console.warn('[fohLogSend] not recorded', e); }
}

// ── Helpers (reuse same date utils already in file) ──
function fohSchedRosterKey(sid, date){ return sid + '|' + date; }
// "Today" on the DUBAI wall clock (via shared RC helpers), not the device clock —
// a phone on the wrong timezone must not shift the today column or absent flags.
function fohSchedTodayStr(){ return RC.localDateISO(RC.dubaiWallClock(new Date())); }
function fohSchedAttKey(empId, date){ return empId + '|' + date; }

// ── Lock ──
function fohSchedGuard(fn){
  if(fohSchedUnlocked){ fohSchedTouchLock(); return true; }
  fohSchedPendingAction = fn || null;
  fohSchedOpenPin(); return false;
}
function fohSchedTouchLock(){
  if(fohSchedLockTimer) clearTimeout(fohSchedLockTimer);
  fohSchedLockTimer = setTimeout(function(){
    // never lock under an open edit window: Save would then pop the ID box over a grid that already shows the change
    var open = ['foh-sch-modal','foh-sch-ev-modal'].some(function(id){ var m=document.getElementById(id); return m && getComputedStyle(m).display!=='none'; });
    if(open) fohSchedTouchLock(); else fohSchedLockNow();
  }, FOH_SCHED_LOCK_TIMEOUT);
}
function fohSchedLockNow(){
  fohSchedUnlocked = false; fohSchedEditor = null;
  if(fohSchedLockTimer){ clearTimeout(fohSchedLockTimer); fohSchedLockTimer=null; }
  fohSchedUpdateLockBtn();
  fohSchedUndoStack = []; if(typeof fohSchedRenderUndoBtn==='function') fohSchedRenderUndoBtn();   // locking ends the edit session — no stale undo
}
function fohSchedUpdateLockBtn(){
  var b = document.getElementById('foh-sch-lock-btn');
  if(!b) return;
  b.innerHTML = fohSchedUnlocked ? '&#128275; Editing' + (fohSchedEditor ? ' &middot; ' + fohSchedEditor.name.split(' ')[0] : '') : '&#128274; Locked';
  b.classList.toggle('unlocked', fohSchedUnlocked);
}
function fohSchedToggleLock(){
  if(fohSchedUnlocked) fohSchedLockNow();
  else fohSchedGuard(null);
}
function fohSchedOpenPin(){
  var inp = document.getElementById('foh-sch-pin-inp');
  inp.value = '';
  document.getElementById('foh-sch-pin-err').style.display = 'none';
  document.getElementById('foh-sch-pin-modal').style.display = 'flex';
  setTimeout(function(){ inp.focus(); }, 60);
}
function fohSchedClosePin(e){
  if(e && e.target !== document.getElementById('foh-sch-pin-modal')) return;
  document.getElementById('foh-sch-pin-modal').style.display = 'none';
  fohSchedPendingAction = null; fohSchedAskCancelled();
}
function fohSchedCancelPin(){
  document.getElementById('foh-sch-pin-modal').style.display = 'none';
  fohSchedPendingAction = null; fohSchedAskCancelled();
}
var fohSchedPinBusy = false;
async function fohSchedSubmitPin(){
  if(fohSchedPinBusy) return;
  var v = document.getElementById('foh-sch-pin-inp').value.trim();
  var name = null;
  if(v){
    fohSchedPinBusy = true;
    try{ var chk = await sb.rpc('foh_sched_check', { p_emp:v }); name = chk.data || null; }catch(e){ name = null; }
    fohSchedPinBusy = false;
  }
  if(name){
    fohSchedEditor = { emp_id:v, name:name };
    fohSchedUnlocked = true; fohSchedTouchLock(); fohSchedUpdateLockBtn();
    if(typeof fohSchedRenderUndoBtn==='function') fohSchedRenderUndoBtn();
    document.getElementById('foh-sch-pin-modal').style.display = 'none';
    var fn = fohSchedPendingAction; fohSchedPendingAction = null;
    if(fn) fn();
  } else {
    document.getElementById('foh-sch-pin-err').style.display = 'block';
    var inp = document.getElementById('foh-sch-pin-inp');
    inp.value = ''; inp.focus();
  }
}

// ── Data loading ──
async function fohLoadSchedData(){
  var weekEnd  = formatDate(addDays(fohSchedWeekStart, 13));
  var weekFrom = formatDate(addDays(fohSchedWeekStart, -7));
  var res = await Promise.all([
    // NOT filtered on active here -- see the filter below, which keeps anyone who
    // actually holds a roster row in the window being drawn.
    sb.from('foh_staff').select('*').order('sort_order'),
    sb.from('foh_roster').select('*').gte('work_date', weekFrom).lte('work_date', weekEnd).limit(5000),
    sb.from('foh_events').select('*').gte('event_date', weekFrom).lte('event_date', weekEnd).limit(2000)
  ]);
  // Staff/roster are required reads — a failed fetch must not render as a silent
  // empty schedule (indistinguishable from "nobody's scheduled"). Surface it, and
  // keep whatever was already on screen rather than wiping it to blank.
  if(res[0].error || res[1].error){
    console.error('Schedule load error:', res[0].error || res[1].error);
    toast('Could not load the schedule — showing the last loaded data.', true);
    return;
  }
  // ⚠ Deactivating someone used to erase them from every week they had ALREADY
  // worked. foh_roster rows are never deleted when a person leaves, but the grid
  // filtered staff on `active` alone, so a finished week rendered short — 30 of 31
  // rows every day of 24–30 Aug 2026, Iliaz Ismailov's five 16:00–02:00 shifts
  // simply absent — and the "Total hours" footer, which sums this same array, was
  // quietly short by them. No row, no marker, no message. Seven former staff hold
  // 83 working shifts in the last 45 days. (Francesco, 2 Sep 2026)
  //
  // Keep anyone who is active OR who holds a roster row in the window being drawn.
  // Nobody new appears in a future week: a leaver with no rows there is still gone.
  var fohRostered = {};
  (res[1].data || []).forEach(function(r){ fohRostered[r.staff_id] = 1; });
  fohSchedStaff = (res[0].data || []).filter(function(s){
    return s.in_schedule!==false && (s.active !== false || fohRostered[s.id]);
  });   // in_schedule = the Admin "show in schedule" toggle; null/absent = shown
  fohSchedRoster = {};
  (res[1].data || []).forEach(function(r){
    fohSchedRoster[fohSchedRosterKey(r.staff_id, String(r.work_date).slice(0,10))] = r;
  });
  // Events (table is optional — if it isn't created yet, res[2].error is set and we just show none)
  fohSchedEvents = {};
  if(res[2] && !res[2].error){
    (res[2].data || []).forEach(function(e){
      var d = String(e.event_date).slice(0,10);
      (fohSchedEvents[d] = fohSchedEvents[d] || []).push({ slot:e.slot||1, name:e.name });
    });
    Object.keys(fohSchedEvents).forEach(function(d){
      fohSchedEvents[d].sort(function(a,b){ return a.slot - b.slot; });
    });
  }
}

// ── Who belongs on the days being drawn ──
// fohLoadSchedData keeps a leaver in fohSchedStaff while they hold a roster row
// ANYWHERE in the loaded window (weekStart-7 .. +13), so that a finished week
// still shows the shifts they really worked. That window is wider than any one
// screen, so without this second test a leaver also stands on every other week
// in it — an empty row that nothing can shift, which is what "I tried to remove
// them from the schedule but couldn't" meant (Jins Thomas, 12 Sep 2026).
// Active people always show: you have to be able to roster an empty week.
function fohSchedHasRowIn(sid, dates){
  for(var i=0;i<dates.length;i++){
    if(fohSchedRoster[fohSchedRosterKey(sid, dates[i])]) return true;
    if(fohSchedPlanMode && typeof fohKplDraft!=='undefined' && fohKplDraft && fohKplDraft[sid+'|'+dates[i]]) return true;
  }
  return false;
}
function fohSchedVisibleIn(list, dates){
  return list.filter(function(s){ return s.active!==false || fohSchedHasRowIn(s.id, dates); });
}

async function fohLoadAttendance(){
  var from = formatDate(addDays(fohSchedWeekStart, -1));
  var to   = formatDate(addDays(fohSchedWeekStart, 8));
  var empIds = fohSchedStaff.filter(function(s){ return s.emp_id; }).map(function(s){ return s.emp_id; });
  if(!empIds.length) return;
  var res = await sbKitchen.from('attendance').select('*')
    .gte('att_date', from).lte('att_date', to).in('emp_id', empIds).limit(2000);
  // This reads the KITCHEN project, not ours — a second database, so it is the
  // most likely read in the app to fail. It used to ignore res.error entirely:
  // on a failure res.data is undefined, every clock-in and clock-out rendered
  // blank, and that is indistinguishable from a night nobody turned up. Say it
  // failed and keep whatever was already on screen — the same way the roster
  // load above does it.
  if(res.error){
    console.error('Attendance load error:', res.error);
    toast('Could not load clock-ins — showing the last loaded times.', true);
    return;
  }
  // Row cap: ~29 active staff over a 10-day window is ~290 rows, so 2000 has
  // real headroom. If it ever fills, punches are being dropped and the hours
  // undercount — which must not be a thing only the console knows.
  if((res.data || []).length >= 2000){
    console.warn('Attendance load hit the 2000-row cap — some punches may be missing.');
    toast('Too many clock-ins to show at once — hours may be short. Tell Francesco.', true);
  }
  fohSchedAttendance = {};
  (res.data || []).forEach(function(a){
    fohSchedAttendance[fohSchedAttKey(a.emp_id, String(a.att_date).slice(0,10))] = a;
  });
  await fohLoadClockSeen();
}

// Every attendance row carries the moment it arrived (synced_at). The newest one is
// the last time the clock is known to have reached us. When the clock is unreachable
// (12-13 Dec 2026: two whole days) nothing arrives for anybody, and the schedule used
// to print "no clock-in" under people who had clocked in. "Nobody told us" and "did
// not come" are different things, so the cells below ask this first.
async function fohLoadClockSeen(){
  var r = await Promise.all([
    sbKitchen.from('attendance').select('synced_at').not('synced_at','is',null).order('synced_at',{ascending:false}).limit(1),
    sbKitchen.from('attendance').select('att_date').order('att_date',{ascending:false}).limit(1)
  ]);
  if(r[0].error || r[1].error){ console.error('Clock last-seen load error:', r[0].error || r[1].error); return; }
  var s = (r[0].data||[])[0], d = (r[1].data||[])[0];
  var at = s ? Date.parse(s.synced_at) : NaN;
  fohSchedClockAt = (d && !isNaN(at)) ? { at:at, newest:String(d.att_date).slice(0,10) } : null;
}

// Has the clock reported for dateStr at or after `mins` minutes past that day's
// midnight, Dubai time? Not known at all -> true, i.e. the wording stays as it was.
function fohSchedClockSeen(dateStr, mins){
  if(!fohSchedClockAt) return true;
  if(dateStr > fohSchedClockAt.newest) return false;
  return fohSchedClockAt.at >= Date.parse(dateStr+'T00:00:00+04:00') + mins*60000;
}

// One line above the schedule, only while a cell on screen is waiting for the clock.
function fohSchedWaitNote(dates){
  if(fohSchedPlanMode || !fohSchedClockAt) return '';
  var waiting = fohSchedStaff.some(function(s){
    return dates.some(function(ds){
      var rr = fohSchedRoster[fohSchedRosterKey(s.id, ds)];
      if(rr && rr.status !== 'working') return false;
      return !!fohSchedAttState(s, ds).wait;
    });
  });
  if(!waiting) return '';
  var w = RC.dubaiWallClock(new Date(fohSchedClockAt.at));
  var when = w.toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'})+', '+
    String(w.getHours()).padStart(2,'0')+':'+String(w.getMinutes()).padStart(2,'0');
  return '<div class="sch-wait-note">Last clock times received: <b>'+when+'</b>. The missing ones fill in by themselves.</div>';
}

// Extract HH:MM from an attendance time value. The Kitchen `attendance` table
// stores first_in/last_out/manual_out as plain "HH:MM" strings (e.g. "16:02"),
// NOT full ISO timestamps — so the old .slice(11,16) returned "" and the
// clock-in/out time never showed. This handles both "HH:MM[:SS]" and ISO.
function attHHMM(t){
  if(!t) return '';
  var m = String(t).match(/(\d{2}):(\d{2})/);
  return m ? m[1] + ':' + m[2] : String(t).slice(0,5);
}
function fohSchedAttState(staff, dateStr){
  if(!staff.emp_id) return { kind:'none' };
  var rrow = fohSchedRoster[fohSchedRosterKey(staff.id, dateStr)];
  var scheduled = (!rrow || rrow.status === 'working');
  var a = fohSchedAttendance[fohSchedAttKey(staff.emp_id, dateStr)];
  var isToday = dateStr === fohSchedTodayStr();
  var isPast  = dateStr < fohSchedTodayStr();
  if(a && a.first_in){
    // Build worked segments from the full punch list. Split shifts carry >2 punches
    // (1st=in, 2nd=out, 3rd=in, 4th=out…); legacy rows with only first_in/last_out
    // fall back to a single segment. manual_out closes the final segment (manual wins).
    var rawP = (a.punches && a.punches.length >= 2) ? a.punches.map(attHHMM) : null;
    if(!rawP){
      var effOut0 = a.manual_out || a.last_out || null;
      rawP = effOut0 ? [attHHMM(a.first_in), attHHMM(effOut0)] : [attHHMM(a.first_in)];
    }
    var segs = [];
    for(var pi=0; pi<rawP.length; pi+=2){
      segs.push({ in: rawP[pi], out: (pi+1<rawP.length) ? rawP[pi+1] : null });
    }
    if(a.manual_out) segs[segs.length-1].out = attHHMM(a.manual_out);
    var lastSeg = segs[segs.length-1];
    var hrs = 0;
    segs.forEach(function(s){ if(s.in && s.out) hrs += calcHours(s.in, s.out); });
    hrs = Math.round(hrs*10)/10;
    var isSplit = segs.length > 1;
    if(lastSeg.out) return { kind:'done', in:attHHMM(a.first_in), out:lastSeg.out, segs:segs, split:isSplit, manual:!!a.manual_out, hours:hrs };
    if(isToday) return { kind:'in', in:attHHMM(a.first_in), segs:segs, split:isSplit, hours:hrs };
    var pe = rrow ? formatTime(rrow.shift_end) : '';
    // The night's clock-outs run to 05:00. If the clock has not reported since, the
    // out is missing on our side, not theirs. Still 'open', so a manager can close it.
    return { kind:'open', wait:!fohSchedClockSeen(dateStr, 29*60), in:attHHMM(a.first_in), segs:segs, split:isSplit, hours:hrs, plannedEnd:pe };
  }
  if(scheduled && (isPast||isToday) && dateStr >= FOH_ATT_START){
    if(isPast){
      // Known absent only if the clock reported after they were due in.
      var due = (rrow && rrow.shift_start) ? String(rrow.shift_start).slice(0,5).split(':') : null;
      return { kind:'absent', wait:!fohSchedClockSeen(dateStr, due ? parseInt(due[0])*60+parseInt(due[1]||0)+15 : 24*60) };
    }
    if(rrow && rrow.shift_start){
      var now = RC.dubaiWallClock(new Date());   // Dubai wall clock, device-timezone-proof
      var nowM = now.getHours()*60 + now.getMinutes();
      var sp = String(rrow.shift_start).slice(0,5).split(':');
      var startM = parseInt(sp[0])*60 + parseInt(sp[1]||0);
      if(nowM > startM+15 && nowM < startM+720) return { kind:'absent', wait:!fohSchedClockSeen(dateStr, startM+15) };
    }
  }
  return { kind:'none' };
}

function fohSchedEffHours(staff, dateStr){
  var rr = fohSchedRoster[fohSchedRosterKey(staff.id, dateStr)];
  if(rr && rr.status !== 'working') return 0;
  var att = fohSchedAttState(staff, dateStr);
  if(att.kind==='done') return att.hours;
  if(att.kind==='in'||att.kind==='open'||att.kind==='absent') return 0;
  var ts = rr ? formatTime(rr.shift_start) : '';
  var te = rr ? formatTime(rr.shift_end)   : '';
  if(!ts||!te) return 0;
  return calcHours(ts, te, rr?formatTime(rr.shift_start2):'', rr?formatTime(rr.shift_end2):'');
}

// ── Navigation ──
function fohSchedWeekOffset(n){
  fohSchedWeekStart = addDays(fohSchedWeekStart, n*7);
  fohLoadSchedData().then(fohLoadAttendance).then(fohRenderSchedView);
}
function fohSchedGoToday(){
  fohSchedWeekStart = getMonday(new Date());
  fohLoadSchedData().then(fohLoadAttendance).then(fohRenderSchedView);
}
function fohSchedSetView(v){
  fohSchedView = v;
  document.querySelectorAll('.foh-sch-vtab').forEach(function(b){ b.classList.remove('active'); });
  var el = document.getElementById('foh-svt-'+v);
  if(el) el.classList.add('active');
  fohRenderSchedView();
}

// ── Render ──
function fohRenderSchedView(){
  var days = []; for(var i=0;i<7;i++) days.push(addDays(fohSchedWeekStart,i));
  var opts = {day:'numeric',month:'short'};
  var lbl = document.getElementById('foh-sch-week-label');
  if(lbl) lbl.textContent = days[0].toLocaleDateString('en-GB',opts) + ' – ' + days[6].toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
  var wv = document.getElementById('foh-sch-week-view');
  var dv = document.getElementById('foh-sch-day-view');
  if(fohSchedView === 'week'){
    if(wv) wv.style.display='block';
    if(dv) dv.style.display='none';
    fohRenderSchedWeek();
  } else {
    if(wv) wv.style.display='none';
    if(dv) dv.style.display='block';
    fohRenderSchedDay();
  }
}

// ── Roster tool (planning sandbox) globals — inert while the tool is closed ──
var fohSchedPlanMode = false;   // true only inside the Roster tool overlay
var fohKplDraft = null;         // draft roster entries {sid|date: entry}
var fohKplStaff = null;         // live staff snapshot while planning (NEW-badge check)

// One day cell of the schedule grid — shared by the live schedule and the Roster
// tool so there is only ever ONE way a cell looks and edits. Returns {html,hours,days}.
function fohSchedDayCellHtml(staff, sid, ds2, today){
  var rrow = fohSchedRoster[fohSchedRosterKey(sid, ds2)];
  var isTod = ds2 === today;
  var planChg = (fohSchedPlanMode && fohKplDraft && fohKplDraft[fohSchedRosterKey(sid, ds2)]) ? ' sch-plan-changed' : '';
  var wHours = 0, wDays = 0, inner = '';
  if(!rrow || rrow.status === 'working'){
    var ts  = rrow ? formatTime(rrow.shift_start)  : '';
    var te  = rrow ? formatTime(rrow.shift_end)    : '';
    var ts2 = rrow ? formatTime(rrow.shift_start2) : '';
    var te2 = rrow ? formatTime(rrow.shift_end2)   : '';
    // In the Roster tool show the PLANNED shift only — attendance belongs on the
    // live schedule (otherwise a cleared plan still looks full of clock-ins).
    var att = fohSchedPlanMode ? { kind:'plan' } : fohSchedAttState(staff, ds2);
    if(att.kind==='done'){
      wHours+=att.hours; wDays++;
      if(att.split){
        inner+='<div class="sch-shift actual sch-split" title="Tap to change the status or the clock-out">'+
          att.segs.map(function(s){ return '<span class="sch-seg">'+s.in+'–'+(s.out||'·')+'</span>'; }).join('')+
          (att.manual?'<span class="sch-actual-tag">edited</span>':'')+'</div>';
      } else {
        inner+='<div class="sch-shift actual" title="Tap to change the status or the clock-out"><span>'+att.in+'</span><span>'+att.out+'</span>'+(att.manual?'<span class="sch-actual-tag">edited</span>':'')+'</div>';
      }
    } else if(att.kind==='in'){
      wDays++;
      inner+='<div class="sch-shift actual-live" title="Tap to change the status or the clock-out"><span>'+att.in+'</span><span class="sch-actual-open">working</span></div>';
    } else if(att.kind==='open'){
      wDays++;
      inner+='<div class="sch-shift '+(att.wait?'actual-wait':'actual-open-flag')+'" title="Tap to change the status or the clock-out"><span>'+att.in+'</span>'+(att.wait?'<span class="sch-actual-tag">waiting for clock</span>':'<span class="sch-actual-close">tap to close</span>')+'</div>';
    } else if(att.kind==='absent'){
      wDays++;
      inner+='<div class="sch-shift '+(att.wait?'actual-wait':'actual-absent')+'">'+(ts&&te?'<span>'+ts+'</span><span>'+te+'</span>':'')+'<span class="sch-actual-tag">'+(att.wait?'waiting for clock':'no clock-in')+'</span></div>';
    } else {
      if(ts&&te){ wHours+=calcHours(ts,te,ts2,te2); wDays++; }
      inner+='<div class="sch-shift working">'+(ts&&te?'<span>'+ts+'–'+te+'</span>'+((ts2&&te2)?'<span style="opacity:.8">'+ts2+'–'+te2+'</span>':''):'<span style="color:#bbb;font-size:10px">+ add</span>')+'</div>';
    }
  } else {
    var meta = FOH_STATUS_META[rrow.status] || { label:rrow.status.toUpperCase(), bg:'off' };
    if(rrow.status !== 'off') wDays++;
    inner+='<div class="sch-shift '+meta.bg+'">'+meta.label+'</div>';
  }
  var coverKey = rrow && rrow.station_override;
  if(coverKey && coverKey !== staff.section){ inner += '<div class="sch-cover-tag">&rarr; '+fohSchedSecLabel(coverKey)+'</div>'; }
  // Training / outside event for this person this day (the shift's note) — shown under
  // the shift on any status, so an OFF day with a training still says so.
  if(rrow && rrow.notes){ inner += '<div class="sch-duty-tag" title="'+fohEvEsc(rrow.notes)+'">'+fohEvEsc(rrow.notes)+'</div>'; }
  var html = '<td class="sch-cell'+(isTod?' sch-cell-today':'')+planChg+(fohSchedFailedKeys[fohSchedRosterKey(sid, ds2)]?' sch-cell-unsaved':'')+'" onclick="fohSchedOpenEdit(\''+sid+'\',\''+ds2+'\')">'+inner+'</td>';
  return { html: html, hours: wHours, days: wDays };
}

// The exact weekly grid the team already uses — reusable so the Roster tool renders
// the SAME grid. opts.moveCol adds a Move-to-section column (tool only);
// opts.showEmpty shows sections with no staff (tool only — new sections need it).
function fohSchedWeekTableHtml(weekStart, opts){
  opts = opts || {};
  var moveCol = !!opts.moveCol;
  var showEmpty = !!opts.showEmpty;
  var span = moveCol ? 11 : 10;
  var today = formatDate(new Date());
  var days = []; for(var i=0;i<7;i++) days.push(addDays(weekStart,i));
  var dayNames = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];

  var html = '<table class="sch-grid"><thead><tr>';
  html += '<th class="sch-th-name">Name</th><th class="sch-th-role">Role</th>';
  for(var di=0;di<days.length;di++){
    var ds = formatDate(days[di]);
    html += '<th class="'+(ds===today?'sch-th-today':'')+'">' + dayNames[di] +
      '<br><span style="font-size:10px;opacity:.8">' + days[di].toLocaleDateString('en-GB',{day:'numeric',month:'short'}) + '</span></th>';
  }
  html += '<th>Hrs</th><th>Days</th>' + (moveCol?'<th></th>':'') + '</tr></thead><tbody>';

  // Events strip — one cell per day, up to 2 events each
  html += '<tr class="sch-events-row"><td class="sch-events-label" colspan="2">Activations</td>';
  for(var ei=0;ei<days.length;ei++){
    var eds = formatDate(days[ei]);
    var evs = fohSchedEvents[eds] || [];
    html += '<td class="sch-events-cell'+(eds===today?' sch-cell-today':'')+'" onclick="fohSchedOpenEvents(\''+eds+'\')">';
    if(evs.length){
      evs.forEach(function(ev){ html += '<div class="sch-event-chip">'+fohEvEsc(ev.name)+'</div>'; });
    } else {
      html += '<div class="sch-event-add">+</div>';
    }
    html += '</td>';
  }
  html += '<td colspan="'+(moveCol?3:2)+'"></td></tr>';

  var fohVisDates = days.map(formatDate);
  FOH_SECTIONS.forEach(function(sec){
    var allStaff = fohSchedVisibleIn(fohSchedStaff.filter(function(s){ return s.section === sec.key; }), fohVisDates);
    if(!allStaff.length && !showEmpty) return;
    html += '<tr class="sch-station-hdr"><td colspan="'+span+'">' + sec.label + '</td></tr>';
    allStaff.forEach(function(staff, sidx){
      var sid = staff.id;
      var wHours=0, wDays=0;
      var upBtn = sidx>0 ? '<span class="sch-ord-btn" onclick="fohSchedMoveStaff(event,\''+sid+'\',-1)" title="Move up">▲</span>' : '<span class="sch-ord-btn sch-ord-off">▲</span>';
      var dnBtn = sidx<allStaff.length-1 ? '<span class="sch-ord-btn" onclick="fohSchedMoveStaff(event,\''+sid+'\',1)" title="Move down">▼</span>' : '<span class="sch-ord-btn sch-ord-off">▼</span>';
      html += '<tr>';
      html += '<td class="sch-td-name" style="cursor:pointer" onclick="fohSchedEditEmpId(event,\''+sid+'\')" title="Tap to set employee ID">' +
        '<span class="sch-ord">'+upBtn+dnBtn+'</span>' +
        '<span class="sch-del-btn" onclick="fohSchedConfirmDelete(event,\''+sid+'\')">×</span>' +
        staff.name +
        // Shown, but never mistaken for someone still on the team.
        (staff.active === false ? '<span title="No longer active — shown because they were rostered in this period" style="margin-left:6px;font-size:9.5px;letter-spacing:.06em;text-transform:uppercase;background:#E4DBCC;color:#4E4433;border-radius:8px;padding:2px 6px;font-weight:700;vertical-align:1px">left</span>' : '') +
        ((fohSchedPlanMode && fohKplStaff && !fohKplStaff.some(function(x){ return x.id === sid; })) ? '<span class="sch-plan-newbadge">NEW</span>' : '') +
        (staff.emp_id ? '<span class="sch-emp-id">'+staff.emp_id+'</span>' : '') + '</td>';
      html += '<td class="sch-td-role" onclick="fohSchedEditRole(event,\''+sid+'\')" style="cursor:pointer">' +
        staff.role + ' <span style="opacity:.3;font-size:10px">✎</span></td>';

      for(var dj=0;dj<days.length;dj++){
        var cell = fohSchedDayCellHtml(staff, sid, formatDate(days[dj]), today);
        html += cell.html; wHours += cell.hours; wDays += cell.days;
      }
      html += '<td class="sch-td-hours">'+(wHours>0?(Math.round(wHours*10)/10)+'h':'—')+'</td>';
      html += '<td class="sch-td-days">'+(wDays>0?wDays:'—')+'</td>';

      if(moveCol){
        var mpid = 'fsmp' + sid.replace(/-/g,'');
        var stOpts = '';
        FOH_SECTIONS.forEach(function(o){ stOpts += '<option value="'+fohEvEsc(o.key)+'"'+(o.key===staff.section?' selected':'')+'>'+o.label+'</option>'; });
        html += '<td class="sch-td-move">' +
          '<button class="sch-move-btn" onclick="fohSchedShowMove(\''+mpid+'\')">&#8596; Move</button>' +
          '<div class="sch-move-panel" id="'+mpid+'">' +
            '<span class="sch-move-label">Move to</span>' +
            '<select class="dish-move-select" id="'+mpid+'sel">'+stOpts+'</select>' +
            '<button class="dish-move-yes" onclick="fohSchedMoveStation(\''+sid+'\',\''+mpid+'\')">Move</button>' +
            '<button class="dish-move-no" onclick="fohSchedHideMove(\''+mpid+'\')">Cancel</button>' +
          '</div></td>';
      }
      html += '</tr>';
    });

    html += '<tr class="sch-add-row"><td colspan="'+span+'">' +
      '<button class="sch-add-staff-btn" onclick="fohSchedShowAddStaff(\''+sec.key+'\')">+ Add staff to '+sec.label+'</button>' +
      '<div class="sch-add-staff-panel" id="foh-sadd-'+sec.key.replace(/[^a-z0-9]/gi,'_')+'">' +
        '<input type="text" class="sch-add-name-inp" id="foh-sadd-name-'+sec.key.replace(/[^a-z0-9]/gi,'_')+'" placeholder="Full name" />' +
        '<input type="text" class="sch-add-role-inp" id="foh-sadd-role-'+sec.key.replace(/[^a-z0-9]/gi,'_')+'" placeholder="Role" />' +
        '<button class="dish-move-yes" onclick="fohSchedSaveNewStaff(\''+sec.key+'\')">Add</button>' +
        '<button class="dish-move-no" onclick="fohSchedHideAddStaff(\''+sec.key+'\')">Cancel</button>' +
        fohSchedMoveHereHtml(sec.key) +
      '</div>' +
    '</td></tr>';
  });

  html += '</tbody>';

  // Footer totals
  html += '<tfoot><tr class="sch-summary-row"><td class="sum-label">Total hours</td><td></td>';
  var grandTotal=0;
  for(var sumDi=0;sumDi<days.length;sumDi++){
    var sumDs = formatDate(days[sumDi]);
    var dayTotal=0;
    fohSchedStaff.forEach(function(s){ dayTotal += fohSchedEffHours(s, sumDs); });
    dayTotal = Math.round(dayTotal*10)/10;
    grandTotal += dayTotal;
    html += '<td>'+(dayTotal>0?dayTotal+'h':'—')+'</td>';
  }
  grandTotal = Math.round(grandTotal*10)/10;
  html += '<td>'+(grandTotal>0?grandTotal+'h':'—')+'</td><td>—</td>' + (moveCol?'<td></td>':'') + '</tr></tfoot>';
  html += '</table>';
  return html;
}

function fohRenderSchedWeek(){
  // In planning mode, record the change into the draft (never the live DB) first.
  if(fohSchedPlanMode) fohSchedPlanCapture();
  var tool = document.getElementById('foh-kpl-full');
  var toolOpen = tool && tool.style.display !== 'none';
  // While the Roster tool is open the real grid is hidden — don't render it (saves
  // work and avoids duplicate element ids for the Move/Add panels). Just sync the tool.
  if(toolOpen){ fohKrtRender(); return; }
  var wrap = document.getElementById('foh-sch-grid-wrap');
  var wkDates = []; for(var wi=0;wi<7;wi++) wkDates.push(formatDate(addDays(fohSchedWeekStart,wi)));
  if(wrap) wrap.innerHTML = fohSchedWaitNote(wkDates) + fohSchedWeekTableHtml(fohSchedWeekStart);
}

function fohRenderSchedDay(){
  var today = formatDate(new Date());
  var total=0, clockedIn=0;
  var sections='';
  FOH_SECTIONS.forEach(function(sec){
    var working = fohSchedVisibleIn(fohSchedStaff, [today]).filter(function(s){
      if(s.section !== sec.key) return false;
      var row = fohSchedRoster[fohSchedRosterKey(s.id, today)];
      return !row || row.status === 'working';
    });
    if(!working.length) return;
    total += working.length;
    working.sort(function(a,b){
      var ra = fohSchedRoster[fohSchedRosterKey(a.id,today)];
      var rb = fohSchedRoster[fohSchedRosterKey(b.id,today)];
      return (ra&&ra.shift_start?ra.shift_start:'99').localeCompare(rb&&rb.shift_start?rb.shift_start:'99');
    });
    sections += '<div class="sch-day-section"><div class="sch-day-section-title">'+sec.label+'</div>';
    working.forEach(function(staff){
      var row = fohSchedRoster[fohSchedRosterKey(staff.id, today)];
      var ts = row ? formatTime(row.shift_start) : '';
      var te = row ? formatTime(row.shift_end)   : '';
      var att = fohSchedAttState(staff, today);
      var attTxt='', attCls='';
      if(att.kind==='done'){ attTxt = att.split ? ('Worked '+att.segs.map(function(s){return s.in+'–'+(s.out||'·');}).join(', ')) : ('Worked '+att.in+'–'+att.out); attCls='sch-att-out'; }
      else if(att.kind==='in'){ attTxt='In '+att.in; attCls='sch-att-in'; }
      else if(att.kind==='open'){ attTxt='In '+att.in+(att.wait?' · waiting for clock':' · no clock-out'); attCls=att.wait?'sch-att-wait':'sch-att-miss'; }
      else if(att.kind==='absent'){ attTxt=att.wait?'Waiting for clock':'No clock-in'; attCls=att.wait?'sch-att-wait':'sch-att-miss'; }
      var hVal = att.kind==='done' ? att.hours : calcHours(ts,te);
      sections += '<div class="sch-day-row">'+
        '<span class="sch-day-name">'+staff.name+'</span>'+
        '<span class="sch-day-role">'+staff.role+'</span>'+
        '<span class="sch-day-shift">'+(ts&&te?ts+' – '+te:'<em style="color:#bbb">No time set</em>')+'</span>'+
        '<span class="sch-day-hours">'+(hVal>0?hVal+'h':'')+'</span>'+
        '<span class="sch-day-att'+(attTxt?' sch-att '+attCls:'')+'">'+(attTxt||'')+'</span>'+
        (row && row.notes ? '<span class="sch-duty-tag sch-day-duty">'+fohEvEsc(row.notes)+'</span>' : '')+
        '</div>';
    });
    sections += '</div>';
  });
  fohSchedStaff.forEach(function(s){
    if(!s.emp_id) return;
    var a = fohSchedAttendance[fohSchedAttKey(s.emp_id,today)];
    if(a && a.first_in && !a.last_out && !a.manual_out) clockedIn++;
  });
  var todayEvs = fohSchedEvents[today] || [];
  var evBanner = '<div onclick="fohSchedOpenEvents(\''+today+'\')" style="cursor:pointer;margin-bottom:12px;padding:10px 12px;background:var(--cream);border:1px solid var(--sabbia-dark);border-radius:6px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">'+
    '<span style="font-size:9px;letter-spacing:1px;text-transform:uppercase;color:var(--vino-light);font-weight:700">Today\'s activations</span>'+
    (todayEvs.length
      ? todayEvs.map(function(ev){ return '<span class="sch-event-chip" style="margin:0">'+fohEvEsc(ev.name)+'</span>'; }).join('')
      : '<span style="font-size:12px;color:var(--sabbia-dark)">+ tap to add</span>')+
    '</div>';
  var content = document.getElementById('foh-sch-day-content');
  if(content) content.innerHTML =
    fohSchedWaitNote([today]) + evBanner +
    '<div style="margin-bottom:12px;font-size:13px;color:var(--vino-light)">'+total+' staff on duty'+
    ' · <span style="color:#406B4D;font-weight:600">'+clockedIn+' clocked in</span>'+
    (fohSchedLastSync?' · <span style="opacity:.55;font-size:12px">'+fohSchedLastSync+'</span>':'')+
    '</div>' + sections;
}

// ── Edit modal ──
// "Working in section" picker — cover a different section for ONE day only.
function fohSchedSectionOptions(selKey){
  return FOH_SECTIONS.map(function(x){
    return '<option value="' + x.key + '"' + (x.key === selKey ? ' selected' : '') + '>' + x.label + '</option>';
  }).join('');
}
function fohSchedSecLabel(key){ var x = FOH_SECTIONS.find(function(s){ return s.key === key; }); return x ? x.label : key; }

function fohSchedOpenEdit(staffId, date){
  if(!fohSchedGuard(function(){ fohSchedOpenEdit(staffId,date); })) return;
  if(fohSchedPasteMode){ fohSchedPasteToCell(staffId, date); return; }   // paste mode: tap = paste
  fohSchedEditTarget = { staffId:staffId, date:date };
  var staff = fohSchedStaff.find(function(s){ return s.id===staffId; });
  var row = fohSchedRoster[fohSchedRosterKey(staffId,date)];
  var d = new Date(date+'T12:00:00');
  document.getElementById('foh-sch-modal-title').textContent =
    (staff?staff.name:'') + ' · ' + d.toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'});
  document.getElementById('foh-sch-status-sel').value = row ? row.status : 'working';
  var st = row&&row.shift_start ? formatTime(row.shift_start) : '14:00';
  var et = row&&row.shift_end   ? formatTime(row.shift_end)   : '00:00';
  var sp=st.split(':'), ep=et.split(':');
  document.getElementById('foh-sch-start-h').value = sp[0]||'14';
  document.getElementById('foh-sch-start-m').value = sp[1]||'00';
  document.getElementById('foh-sch-end-h').value   = ep[0]||'00';
  document.getElementById('foh-sch-end-m').value   = ep[1]||'00';
  document.getElementById('foh-sch-notes-inp').value = row&&row.notes?row.notes:'';
  var hasSplit = row&&row.shift_start2&&row.shift_end2;
  var s2 = hasSplit?formatTime(row.shift_start2):'18:00';
  var e2 = hasSplit?formatTime(row.shift_end2):'00:00';
  var s2p=s2.split(':'), e2p=e2.split(':');
  document.getElementById('foh-sch-start2-h').value=s2p[0]||'18';
  document.getElementById('foh-sch-start2-m').value=s2p[1]||'00';
  document.getElementById('foh-sch-end2-h').value  =e2p[0]||'00';
  document.getElementById('foh-sch-end2-m').value  =e2p[1]||'00';
  var sf = document.getElementById('foh-sch-split-fields');
  var st2 = document.getElementById('foh-sch-split-toggle');
  if(hasSplit){ sf.style.display='block'; st2.textContent='− Remove split shift'; st2.classList.add('active'); }
  else { sf.style.display='none'; st2.textContent='+ Add split shift'; st2.classList.remove('active'); }
  // "Working in section" — defaults to their home section; pick another to cover it for this day only.
  var homeSec = staff ? (staff.section || '') : '';
  var secSel = document.getElementById('foh-sch-section-sel');
  if(secSel){ secSel.innerHTML = fohSchedSectionOptions((row && row.station_override) ? row.station_override : homeSec); secSel.setAttribute('data-home', homeSec); }
  var tcb = document.getElementById('foh-sch-duty-team-cb'); if(tcb) tcb.checked = false;
  fohSchedRenderDutyPicks();
  fohSchedDutyTeamRefresh();
  fohSchedRenderPresets();
  fohSchedStatusChange();
  fohSchedRenderAttStrip(staff, date);
  document.getElementById('foh-sch-modal').style.display='flex';
}
// A day somebody clocked in on: say so at the top of the editor and keep the
// clock-out one tap away. The cell itself opens this editor (it used to open the
// clock-out box and nothing else, so a clocked-in day could never be set to UL,
// SL, off…). Changing the status never touches the clock-in record.
function fohSchedRenderAttStrip(staff, date){
  var title=document.getElementById('foh-sch-modal-title'); if(!title) return;
  var strip=document.getElementById('foh-sch-att-strip');
  if(!strip){
    strip=document.createElement('div'); strip.id='foh-sch-att-strip';
    strip.style.cssText='display:none;align-items:center;justify-content:space-between;gap:10px;margin:-6px 0 14px;padding:8px 10px;background:#e8f0e9;border:1px solid #a9c9b0;border-radius:4px;font-family:var(--font-sans);font-size:13px;color:#1f3d25;font-weight:600';
    title.parentNode.insertBefore(strip, title.nextSibling);
    // the editor is taller with this line in it: let it scroll inside the screen
    // instead of losing its title or its Save button off the edge on a short screen
    var card=title.parentNode;
    card.style.maxHeight=(window.CSS && CSS.supports && CSS.supports('height','94dvh')) ? '94dvh' : '94vh';
    card.style.overflowY='auto'; card.style.boxSizing='border-box';
  }
  var att=(fohSchedPlanMode || !staff) ? { kind:'none' } : fohSchedAttState(staff, date);
  if(att.kind!=='done' && att.kind!=='in' && att.kind!=='open'){ strip.style.display='none'; strip.innerHTML=''; return; }
  var out=att.kind==='done' ? att.out : '';
  strip.innerHTML='<span>Clocked in '+att.in+(out?' · out '+out:' · not clocked out')+'</span>'+
    '<button type="button" id="foh-sch-att-out-btn" onclick="fohSchedAttStripClockOut()" style="flex:none;min-height:38px;padding:8px 12px;background:#fff;border:1px solid var(--vino);border-radius:4px;cursor:pointer;font-family:var(--font-sans);font-size:13px;color:var(--vino);font-weight:700">'+(out?'Change clock-out':'Set clock-out')+'</button>';
  strip.style.display='flex';
}
function fohSchedAttStripClockOut(){
  var t=fohSchedEditTarget; if(!t) return;
  document.getElementById('foh-sch-modal').style.display='none';
  fohSchedEditTarget=null;
  fohSchedCloseShift({ stopPropagation:function(){} }, t.staffId, t.date);
}
// ── Training / outside event under a shift (stored in the shift's notes) ──
var FOH_DUTY_PICKS = ['Training','Outside event','Meeting','Villa shift'];
function fohSchedRenderDutyPicks(){
  var host=document.getElementById('foh-sch-duty-picks'); if(!host) return;
  host.innerHTML = FOH_DUTY_PICKS.map(function(p){
    return '<button type="button" class="sch-duty-pick" onclick="fohSchedPickDuty(\''+p.replace(/'/g,"\\'")+'\')">'+fohEvEsc(p)+'</button>';
  }).join('');
}
function fohSchedPickDuty(p){
  var inp=document.getElementById('foh-sch-notes-inp'); if(!inp) return;
  inp.value = p + ' ';
  inp.focus();
  fohSchedDutyTeamRefresh();
}
// The others in the same section who are WORKING that day — the people a team
// training or outside event is for. Their own times and status are never touched.
function fohSchedDutyTeam(staffId, date, secKey){
  return fohSchedVisibleIn(fohSchedStaff, [date]).filter(function(s){
    if(s.id === staffId) return false;
    var r = fohSchedRoster[fohSchedRosterKey(s.id, date)];
    if(!r || r.status !== 'working') return false;
    return (r.station_override || s.section) === secKey;
  });
}
function fohSchedDutyTeamRefresh(){
  var wrap=document.getElementById('foh-sch-duty-team'), txt=document.getElementById('foh-sch-duty-team-txt');
  if(!wrap || !txt || !fohSchedEditTarget) return;
  var inp=document.getElementById('foh-sch-notes-inp');
  var secSel=document.getElementById('foh-sch-section-sel');
  var secKey=secSel ? secSel.value : '';
  var team=fohSchedDutyTeam(fohSchedEditTarget.staffId, fohSchedEditTarget.date, secKey);
  if(!team.length || !inp || !inp.value.trim()){ wrap.style.display='none'; return; }
  txt.textContent = 'Also add to the '+team.length+' other'+(team.length===1?'':'s')+' working in '+fohSchedSecLabel(secKey)+' this day';
  wrap.style.display='flex';
}
function fohSchedToggleSplit(){
  var f=document.getElementById('foh-sch-split-fields');
  var b=document.getElementById('foh-sch-split-toggle');
  var open=f.style.display!=='none';
  if(open){ f.style.display='none'; b.textContent='+ Add split shift'; b.classList.remove('active'); }
  else { f.style.display='block'; b.textContent='− Remove split shift'; b.classList.add('active'); }
}
function fohSchedStatusChange(){
  var s=document.getElementById('foh-sch-status-sel').value;
  document.getElementById('foh-sch-time-fields').style.display=s==='working'?'block':'none';
  // Blank is not something to copy/paste — a pasted or filled blank would wipe whole days.
  var cb=document.getElementById('foh-sch-copy-btn'); if(cb) cb.style.display=s==='blank'?'none':'';
}
function fohSchedCloseModal(e){
  if(e && e.target!==document.getElementById('foh-sch-modal')) return;
  document.getElementById('foh-sch-modal').style.display='none';
  fohSchedEditTarget=null;
}
async function fohSchedSaveShift(){
  if(!fohSchedEditTarget) return;
  var staffId=fohSchedEditTarget.staffId, date=fohSchedEditTarget.date;
  var status=document.getElementById('foh-sch-status-sel').value;
  var start=document.getElementById('foh-sch-start-h').value+':'+document.getElementById('foh-sch-start-m').value;
  var end  =document.getElementById('foh-sch-end-h').value  +':'+document.getElementById('foh-sch-end-m').value;
  var hasSplit2=document.getElementById('foh-sch-split-fields').style.display!=='none';
  var start2=hasSplit2?document.getElementById('foh-sch-start2-h').value+':'+document.getElementById('foh-sch-start2-m').value:null;
  var end2  =hasSplit2?document.getElementById('foh-sch-end2-h').value  +':'+document.getElementById('foh-sch-end2-m').value  :null;
  var notes =document.getElementById('foh-sch-notes-inp').value.trim();
  var secSel=document.getElementById('foh-sch-section-sel');
  var homeSec=secSel?(secSel.getAttribute('data-home')||''):'';
  var chosenSec=secSel?secSel.value:'';
  var stationOverride=(status==='working' && chosenSec && chosenSec!==homeSec)?chosenSec:null;
  var teamCb=document.getElementById('foh-sch-duty-team-cb');
  var team=(notes && teamCb && teamCb.checked && document.getElementById('foh-sch-duty-team').style.display!=='none')
    ? fohSchedDutyTeam(staffId, date, chosenSec || homeSec) : [];
  document.getElementById('foh-sch-modal').style.display='none';
  var key=fohSchedRosterKey(staffId,date);
  // "Blank (+ add)" puts the day back to an empty cell — the row is removed, not
  // saved as a status, so it reads exactly like a day nobody filled in. Undoable.
  if(status==='blank'){ await fohSchedClearCell(staffId,date); fohSchedEditTarget=null; return; }
  var payload=Object.assign({},fohSchedRoster[key]||{},{
    staff_id:staffId, work_date:date, status:status,
    shift_start: status==='working'?(start||null):null,
    shift_end:   status==='working'?(end||null):null,
    shift_start2:status==='working'?(start2||null):null,
    shift_end2:  status==='working'?(end2||null):null,
    station_override:stationOverride,
    notes:notes||null, updated_at:new Date().toISOString()
  });
  var prevRow=fohSchedRoster[key];   // snapshot for revert on failure
  // "Also add to the team": the same note on each teammate working that day — only
  // their notes change, so it is one undo step and one write with this shift.
  var teamPrev={}, teamRows=team.map(function(s){
    var tk=fohSchedRosterKey(s.id,date); teamPrev[tk]=fohSchedRoster[tk];
    return Object.assign({},fohSchedRoster[tk],{ staff_id:s.id, work_date:date, notes:notes, updated_at:payload.updated_at });
  });
  var undoCells=[{staffId:staffId, date:date}].concat(team.map(function(s){ return {staffId:s.id, date:date}; }));
  fohSchedPushUndo(undoCells, 'edit '+((fohSchedStaff.find(function(x){return x.id===staffId;})||{}).name||'staff')+(team.length?' + '+team.length+' more':'')+', '+fohSchedDayLabel(date));   // snapshot BEFORE the write so this edit is undoable
  fohSchedRoster[key]=payload;
  teamRows.forEach(function(r){ fohSchedRoster[fohSchedRosterKey(r.staff_id,date)]=r; });
  fohRenderSchedWeek();
  if(fohSchedPlanMode){ fohSchedEditTarget=null; return; }   // planning: the render above captured it into the draft (fohKrtNextLabel set by fohSchedPushUndo) — no DB write
  var res=await fohRosterUpsert([payload].concat(teamRows));
  if(res.error){
    // Put the grid back to the saved value so it never shows an unsaved shift as real.
    if(prevRow) fohSchedRoster[key]=prevRow; else delete fohSchedRoster[key];
    Object.keys(teamPrev).forEach(function(tk){ if(teamPrev[tk]) fohSchedRoster[tk]=teamPrev[tk]; else delete fohSchedRoster[tk]; });
    fohRenderSchedWeek();
    console.error('Save error:',res.error);
  } else if(team.length){
    toast('Added to '+(team.length+1)+' people in '+fohSchedSecLabel(chosenSec || homeSec)+' — '+fohSchedDayLabel(date));
  }
  fohSchedEditTarget=null;
}

async function fohSchedClearCell(staffId,date){
  var key=fohSchedRosterKey(staffId,date);
  var prevRow=fohSchedRoster[key];
  if(!prevRow) return;   // already blank — nothing to undo, nothing to write
  fohSchedPushUndo([{staffId:staffId, date:date}], 'clear '+((fohSchedStaff.find(function(x){return x.id===staffId;})||{}).name||'staff')+', '+fohSchedDayLabel(date));
  delete fohSchedRoster[key];
  fohRenderSchedWeek();   // in the Roster tool this captures the blank into the plan, like any edit
  if(fohSchedPlanMode) return;
  var res=await fohRosterDelete({ids:[staffId],from:date,to:date});
  if(res.error){
    fohSchedRoster[key]=prevRow; fohRenderSchedWeek();
    console.error('Clear error:',res.error); toast('Day not cleared — check connection and tap the day again.', true);
  }
}

// ── Day events (up to 2 per day, shown at the top of the schedule) ──
function fohSchedOpenEvents(date){
  if(fohSchedPlanMode){ alert('Activations are set on the live schedule, not while planning shifts.'); return; }
  if(!fohSchedGuard(function(){ fohSchedOpenEvents(date); })) return;
  fohSchedEventDate = date;
  var evs = fohSchedEvents[date] || [];
  fohSchedEventSel = evs.map(function(e){ return e.name; }).slice(0,2);
  var d = new Date(date+'T12:00:00');
  document.getElementById('foh-sch-ev-title').textContent =
    d.toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'short'}) + ' · activations';
  document.getElementById('foh-sch-ev-custom').value = '';
  fohSchedRenderEventPicker();
  document.getElementById('foh-sch-ev-modal').style.display = 'flex';
}
function fohSchedRenderEventPicker(){
  document.getElementById('foh-sch-ev-presets').innerHTML = FOH_EVENT_PRESETS.map(function(p){
    var on = fohSchedEventSel.indexOf(p) >= 0;
    return '<button type="button" class="foh-ev-preset'+(on?' on':'')+'" onclick="fohSchedToggleEvent(\''+p+'\')">'+p+'</button>';
  }).join('');
  var sel = document.getElementById('foh-sch-ev-selected');
  if(fohSchedEventSel.length){
    sel.innerHTML = fohSchedEventSel.map(function(n,i){
      return '<span class="foh-ev-selchip">'+fohEvEsc(n)+'<span class="foh-ev-x" onclick="fohSchedRemoveEvent('+i+')">&times;</span></span>';
    }).join('');
  } else {
    sel.innerHTML = '<span style="font-size:11px;color:var(--vino-light)">No activations yet — tap up to 2.</span>';
  }
}
function fohSchedToggleEvent(name){
  var i = fohSchedEventSel.indexOf(name);
  if(i >= 0){ fohSchedEventSel.splice(i,1); }
  else {
    if(fohSchedEventSel.length >= 2){ alert('Up to 2 activations per day — remove one first.'); return; }
    fohSchedEventSel.push(name);
  }
  fohSchedRenderEventPicker();
}
function fohSchedRemoveEvent(i){ fohSchedEventSel.splice(i,1); fohSchedRenderEventPicker(); }
function fohSchedAddCustomEvent(){
  var inp = document.getElementById('foh-sch-ev-custom');
  var v = inp.value.trim();
  if(!v) return;
  if(fohSchedEventSel.length >= 2){ alert('Up to 2 activations per day — remove one first.'); return; }
  if(fohSchedEventSel.indexOf(v) < 0) fohSchedEventSel.push(v);
  inp.value = '';
  fohSchedRenderEventPicker();
}
function fohSchedEventCustomKey(e){ if(e && e.key==='Enter'){ e.preventDefault(); fohSchedAddCustomEvent(); } }
function fohSchedCloseEvents(e){
  if(e && e.target !== document.getElementById('foh-sch-ev-modal')) return;
  document.getElementById('foh-sch-ev-modal').style.display='none';
  fohSchedEventDate=null;
}
function fohSchedClearDayEvents(){ fohSchedEventSel=[]; fohSchedSaveEvents(); }
async function fohSchedSaveEvents(){
  if(!fohSchedEventDate) return;
  var date = fohSchedEventDate;
  // pull in any text left unsubmitted in the custom box
  var inp = document.getElementById('foh-sch-ev-custom');
  if(inp){ var pend = inp.value.trim(); if(pend && fohSchedEventSel.length<2 && fohSchedEventSel.indexOf(pend)<0) fohSchedEventSel.push(pend); }
  var names = fohSchedEventSel.slice(0,2);
  // optimistic local update + re-render
  if(names.length) fohSchedEvents[date] = names.map(function(n,i){ return {slot:i+1, name:n}; });
  else delete fohSchedEvents[date];
  document.getElementById('foh-sch-ev-modal').style.display='none';
  fohSchedEventDate=null;
  fohRenderSchedWeek();
  // persist: UPSERT the chosen slots first, then trim the leftover ones — never
  // delete-then-insert (a failed insert after the delete used to wipe the day).
  if(names.length){
    var rows = names.map(function(n,i){ return {event_date:date, slot:i+1, name:n, updated_at:new Date().toISOString()}; });
    var ins = await sb.from('foh_events').upsert(rows,{onConflict:'event_date,slot'});
    if(ins.error){
      console.error('Events save error:',ins.error);
      alert('Could not save events — NOT stored: '+ins.error.message + (ins.error.code==='42P01'?'\n\nCreate the foh_events table in Supabase first (run foh-events-schema.sql).':''));
      fohReloadEvents().then(fohRenderSchedWeek);   // put the strip back to what's actually saved
      return;
    }
  }
  var del = await sb.from('foh_events').delete().eq('event_date',date).gt('slot',names.length);
  if(del.error){
    console.error('Events trim error:',del.error);
    alert('Could not remove the old event: '+del.error.message);
    fohReloadEvents().then(fohRenderSchedWeek);
  }
}

// ── Copy / paste shifts (Excel-style: copy a cell, then tap others to paste) ──
function fohSchedCopyShift(){
  if(!fohSchedEditTarget) return;
  var status=document.getElementById('foh-sch-status-sel').value;
  var start=document.getElementById('foh-sch-start-h').value+':'+document.getElementById('foh-sch-start-m').value;
  var end  =document.getElementById('foh-sch-end-h').value  +':'+document.getElementById('foh-sch-end-m').value;
  var hasSplit2=document.getElementById('foh-sch-split-fields').style.display!=='none';
  var start2=hasSplit2?document.getElementById('foh-sch-start2-h').value+':'+document.getElementById('foh-sch-start2-m').value:null;
  var end2  =hasSplit2?document.getElementById('foh-sch-end2-h').value  +':'+document.getElementById('foh-sch-end2-m').value  :null;
  var working=status==='working';
  fohSchedClipboard={
    status:status,
    shift_start: working?start:null,  shift_end: working?end:null,
    shift_start2:working?start2:null, shift_end2:working?end2:null,
    srcStaff:fohSchedEditTarget.staffId, srcDate:fohSchedEditTarget.date,
    label: working ? (start+'–'+end+(start2&&end2?(' + '+start2+'–'+end2):''))
                   : ((FOH_STATUS_META[status]||{label:status}).label||status)
  };
  document.getElementById('foh-sch-modal').style.display='none';
  fohSchedEditTarget=null;
  fohSchedPasteMode=true;
  fohSchedWriteClipboard([{staffId:fohSchedClipboard.srcStaff, date:fohSchedClipboard.srcDate}]); // keep the source cell
  fohSchedShowPasteBar();   // "Copied … tap cells to paste"
}
// write the clipboard shift to a list of {staffId,date} cells — update, render, upsert (no banner)
async function fohSchedWriteClipboard(targets){
  if(!fohSchedClipboard || !targets.length) return 0;
  var c=fohSchedClipboard, now=new Date().toISOString(), payloads=[], prev={};   // prev = snapshot for revert on failure
  targets.forEach(function(t){
    var key=fohSchedRosterKey(t.staffId,t.date);
    prev[key]=fohSchedRoster[key];
    var payload=Object.assign({}, fohSchedRoster[key]||{}, {
      staff_id:t.staffId, work_date:t.date, status:c.status,
      shift_start:c.shift_start, shift_end:c.shift_end,
      shift_start2:c.shift_start2, shift_end2:c.shift_end2, updated_at:now
    });
    fohSchedRoster[key]=payload; payloads.push(payload);
  });
  fohRenderSchedWeek();
  if(fohSchedPlanMode) return payloads.length;   // planning: captured into the draft by the render — no DB write
  var res=await fohRosterUpsert(payloads);
  if(res.error){
    // Put every pasted cell back so the grid never shows unsaved shifts as real.
    Object.keys(prev).forEach(function(key){ if(prev[key]) fohSchedRoster[key]=prev[key]; else delete fohSchedRoster[key]; });
    fohRenderSchedWeek();
    console.error('Paste error:',res.error); return 0;
  }
  return payloads.length;
}
function fohSchedPasteToCell(staffId, date){
  fohSchedPushUndo([{staffId:staffId, date:date}], 'paste to '+fohSchedStaffName(staffId)+', '+fohSchedDayLabel(date));
  fohSchedWriteClipboard([{staffId:staffId, date:date}]).then(function(n){ if(n) fohSchedShowPasteBar(n); });
}
function fohSchedFillWeek(){
  if(!fohSchedClipboard) return;
  var t=[]; for(var i=0;i<7;i++) t.push({staffId:fohSchedClipboard.srcStaff, date:formatDate(addDays(fohSchedWeekStart,i))});
  fohSchedPushUndo(t, 'fill '+fohSchedStaffName(fohSchedClipboard.srcStaff)+'’s week');
  fohSchedWriteClipboard(t).then(function(n){ if(n) fohSchedShowPasteBar(n); });
}
function fohSchedFillDay(){
  if(!fohSchedClipboard) return;
  var t=fohSchedStaff.map(function(s){ return {staffId:s.id, date:fohSchedClipboard.srcDate}; });
  fohSchedPushUndo(t, 'fill whole day '+fohSchedDayLabel(fohSchedClipboard.srcDate));
  fohSchedWriteClipboard(t).then(function(n){ if(n) fohSchedShowPasteBar(n); });
}
function fohSchedShowPasteBar(pastedCount){
  var host=document.getElementById('foh-sched-fullscreen')||document.body;
  var bar=document.getElementById('foh-paste-bar');
  if(!bar){
    bar=document.createElement('div'); bar.id='foh-paste-bar';
    bar.style.cssText='position:fixed;left:50%;transform:translateX(-50%);bottom:18px;z-index:9500;background:var(--vino,#6B1F2A);color:#fff;padding:9px 12px;border-radius:10px;box-shadow:0 6px 24px rgba(0,0,0,.3);display:flex;align-items:center;gap:8px;font-family:var(--font-sans),sans-serif;font-size:13px;max-width:94vw;flex-wrap:wrap;justify-content:center';
    host.appendChild(bar);
  }
  var bs='padding:6px 11px;border:1px solid rgba(255,255,255,.55);background:rgba(255,255,255,.12);color:#fff;border-radius:6px;cursor:pointer;font:inherit;font-weight:600';
  var msg = pastedCount ? ('&#9989; Pasted to '+pastedCount+' cell'+(pastedCount===1?'':'s')+' &middot; keep tapping or Done')
                        : ('&#128203; Copied <b>'+(fohSchedClipboard?fohSchedClipboard.label:'')+'</b> &middot; tap cells to paste');
  bar.innerHTML='<span style="margin-right:2px">'+msg+'</span>'+
    '<button onclick="fohSchedFillWeek()" style="'+bs+'">Fill person’s week</button>'+
    '<button onclick="fohSchedFillDay()" style="'+bs+'">Fill whole day</button>'+
    '<button onclick="fohSchedEndPaste()" style="'+bs+';background:#fff;color:var(--vino,#6B1F2A)">Done</button>';
  bar.style.display='flex';
}
function fohSchedEndPaste(){
  fohSchedPasteMode=false; fohSchedClipboard=null;
  var bar=document.getElementById('foh-paste-bar'); if(bar) bar.style.display='none';
}
document.addEventListener('keydown', function(e){ if(e.key==='Escape' && fohSchedPasteMode) fohSchedEndPaste(); });

// ── Excel-style undo for the LIVE FOH schedule (direct grid) ──────────────────
// Mirrors the Kitchen schedule undo. Snapshots each cell's PRIOR foh_roster row
// before an edit / paste; undo restores it on screen AND in the DB (re-upsert the
// old shift, or delete a newly-created one). Clock-ins live in a SEPARATE
// 'attendance' table, so this only ever touches shift data — never attendance.
// In the planning tool the draft undo (fohKrtUndo) handles changes, so this
// no-ops there. Multi-level, newest-first, capped so memory can't grow forever.
var fohSchedUndoStack = [];
function fohSchedStaffName(id){ var s=(fohSchedStaff||[]).find(function(x){return x.id===id;}); return s?s.name:'staff'; }
function fohSchedDayLabel(ds){ try{ return new Date(ds+'T12:00:00').toLocaleDateString('en-GB',{weekday:'short',day:'numeric'}); }catch(e){ return ds; } }
function fohSchedPushUndo(targets, label){
  if(fohSchedPlanMode){ fohKrtNextLabel = label || fohKrtNextLabel; return; }   // in the tool, fohKrtUndo handles it
  var cells = targets.map(function(t){
    var key = fohSchedRosterKey(t.staffId, t.date);
    return { staffId:t.staffId, date:t.date, key:key, prev: fohSchedRoster[key] ? JSON.parse(JSON.stringify(fohSchedRoster[key])) : null };
  });
  fohSchedUndoStack.push({ label: label || 'last change', cells: cells });
  if(fohSchedUndoStack.length>25) fohSchedUndoStack.shift();
  fohSchedRenderUndoBtn();
}
async function fohSchedUndoLast(){
  if(!fohSchedUndoStack.length) return;
  var u = fohSchedUndoStack.pop();
  var upserts=[], deletes=[];
  u.cells.forEach(function(c){
    if(c.prev){ fohSchedRoster[c.key]=c.prev; upserts.push(c.prev); }
    else { delete fohSchedRoster[c.key]; deletes.push(c); }
  });
  if(u.resection){ var rsx=(fohSchedStaff||[]).find(function(s){ return s.id===u.resection.id; }); if(rsx){ rsx.section=u.resection.section; rsx.sort_order=u.resection.sort_order; } }
  fohRenderSchedWeek();
  fohSchedRenderUndoBtn();
  if(!FOH_DEV_READ_ONLY && !fohSchedPlanMode){
    try{
      if(upserts.length){ var r=await fohRosterUpsert(upserts,true,{quiet:true}); if(r.error) throw r.error; }
      for(var i=0;i<deletes.length;i++){ var d=deletes[i]; var dr=await fohRosterDelete({ids:[d.staffId],from:d.date,to:d.date},{quiet:true}); if(dr.error) throw dr.error; }
      // Undoing a "remove person" has to put the PERSON back, not only their days.
      if(u.reactivate){ var ra=await sb.from('foh_staff').update({active:true}).eq('id',u.reactivate); if(ra.error) throw ra.error; }
      if(u.resection){ var rsr=await sb.from('foh_staff').update({section:u.resection.section, sort_order:u.resection.sort_order}).eq('id',u.resection.id); if(rsr.error) throw rsr.error; }
    }catch(e){ console.error('Undo sync error',e); alert('Undo could not reach the server: '+(e.message||e)+'\nReopen the schedule to be sure it matches.'); }
    // The name may have left fohSchedStaff entirely, so rebuild from the database
    // rather than guess — the grid must show what was just written, not a patch of it.
    if(u.reload){ await fohLoadSchedData(); fohRenderSchedWeek(); fohSchedRenderUndoBtn(); }
  }
}
// Permanent toolbar button (in the schedule toolbar). Always visible — enabled with
// the last action in its tooltip when there's something to undo, clearly greyed when
// there isn't. Style is toggled inline so no extra CSS file is needed.
function fohSchedRenderUndoBtn(){
  var btn = document.getElementById('foh-sch-undo-btn');
  if(!btn) return;
  var unlocked = (typeof fohSchedUnlocked==='undefined' || fohSchedUnlocked);
  var has = fohSchedUndoStack.length>0 && unlocked;
  btn.disabled = !has;
  if(has){
    var last = fohSchedUndoStack[fohSchedUndoStack.length-1];
    btn.title = 'Undo: '+last.label+(fohSchedUndoStack.length>1?('  ('+fohSchedUndoStack.length+' changes can be undone)'):'');
    btn.innerHTML = '&#8630; Undo'+(fohSchedUndoStack.length>1?(' ('+fohSchedUndoStack.length+')'):'');
    btn.style.background='#fff'; btn.style.color='var(--vino,#6B1F2A)'; btn.style.cursor='pointer';
  } else {
    btn.title = unlocked ? 'Nothing to undo yet' : 'Unlock the schedule to edit, then Undo appears here';
    btn.innerHTML = '&#8630; Undo';
    btn.style.background='rgba(255,255,255,.5)'; btn.style.color='rgba(65,2,7,.45)'; btn.style.cursor='default';
  }
}
document.addEventListener('keydown', function(e){
  if((e.key==='z'||e.key==='Z') && (e.ctrlKey||e.metaKey) && !e.shiftKey && !e.altKey){
    if(fohSchedPlanMode) return;                        // the tool handles its own Ctrl+Z
    var btn = document.getElementById('foh-sch-undo-btn');
    if(!btn || btn.offsetParent===null) return;         // schedule not the visible surface
    var el = document.activeElement;
    if(el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
    if(!fohSchedUndoStack.length) return;
    e.preventDefault(); fohSchedUndoLast();
  }
});

// ── Inline edit emp_id ──
function fohSchedEditEmpId(event, staffId){
  event.stopPropagation();
  if(fohSchedPlanMode) return;   // employee IDs are managed on the live schedule, not in the plan
  if(!fohSchedGuard(function(){ fohSchedEditEmpId(event,staffId); })) return;
  var staff=fohSchedStaff.find(function(s){ return s.id===staffId; });
  if(!staff) return;
  var v=prompt('Employee ID (COSEC) for '+staff.name+'\nLeave empty = no clock-in tracking:', staff.emp_id||'');
  if(v===null) return;
  v=(v||'').trim(); staff.emp_id=v||null;
  fohRenderSchedWeek();
  sb.from('foh_staff').update({emp_id:v||null}).eq('id',staffId)
    .then(function(res){ if(res.error){ console.error('Emp ID error:',res.error); fohLoadSchedData().then(fohRenderSchedWeek); } });
}

// ── Inline edit role ──
function fohSchedEditRole(event, staffId){
  event.stopPropagation();
  if(!fohSchedGuard(null)) return;
  var staff=fohSchedStaff.find(function(s){ return s.id===staffId; });
  if(!staff) return;
  var td=event.currentTarget;
  td.innerHTML='<input type="text" class="sch-role-input" value="'+staff.role+'" '+
    'onblur="fohSchedSaveRole(\''+staffId+'\',this)" '+
    'onkeydown="if(event.key===\'Enter\')this.blur();if(event.key===\'Escape\')fohRenderSchedWeek()" '+
    'style="width:110px;padding:3px 6px;border:1px solid var(--vino);font-size:12px;background:var(--surface)"/>';
  td.querySelector('input').focus(); td.querySelector('input').select();
}
async function fohSchedSaveRole(staffId, input){
  var newRole=input.value.trim();
  var staff=fohSchedStaff.find(function(s){ return s.id===staffId; });
  if(!staff||!newRole||newRole===staff.role){ fohRenderSchedWeek(); return; }
  staff.role=newRole; fohRenderSchedWeek();
  if(fohSchedPlanMode) return;   // planning: role change captured into the draft — no DB write
  var res=await sb.from('foh_staff').update({role:newRole}).eq('id',staffId);
  if(res.error){ console.error('Role error:',res.error); fohLoadSchedData().then(fohRenderSchedWeek); }
}

// ── Close open shift ──
function fohSchedCloseShift(event, staffId, dateStr){
  event.stopPropagation();
  if(fohSchedPlanMode) return;   // closing a real clock-out is a live action, not planning
  if(!fohSchedGuard(function(){ fohSchedCloseShift(event,staffId,dateStr); })) return;
  var staff=fohSchedStaff.find(function(s){ return s.id===staffId; });
  if(!staff||!staff.emp_id) return;
  var rrow=fohSchedRoster[fohSchedRosterKey(staffId,dateStr)];
  var plannedEnd=rrow?formatTime(rrow.shift_end):'';
  var a=fohSchedAttendance[fohSchedAttKey(staff.emp_id,dateStr)];
  if(!a||!a.first_in) return;
  var machineOut = a.last_out ? attHHMM(a.last_out) : '(none)';
  var current    = a.manual_out ? attHHMM(a.manual_out) : (a.last_out ? attHHMM(a.last_out) : '');
  var out=prompt(
    'Clock-OUT for '+staff.name+' — '+dateStr+
    '\nClocked in: '+attHHMM(a.first_in)+'\nMachine clock-out: '+machineOut+
    '\n\nEnter a clock-out time (HH:MM) to set or OVERRIDE the machine.'+
    '\nType "-" to clear your override and use the machine value.',
    current||plannedEnd||'00:00');
  if(out===null) return;
  out=out.trim();
  if(out===''){ return; } // no change
  if(out==='-'){
    // Clear manual override -> fall back to the machine punch
    var prevOut0=a.manual_out;
    a.manual_out=null; fohRenderSchedView();
    fohSchedSendClockOut(staff, dateStr, null, a, prevOut0);
    return;
  }
  if(!/^\d{1,2}:\d{2}$/.test(out)){ alert('Please use HH:MM (24h), or "-" to clear.'); return; }
  var prevOut=a.manual_out;
  a.manual_out=out; fohRenderSchedView();
  fohSchedSendClockOut(staff, dateStr, out, a, prevOut);
}
// The attendance table only takes writes from the Kitchen's own kitchen-guard
// function (a direct update from here is refused without an error — that is why
// clock-outs set on this screen stopped saving in July 2026). Send it that way,
// then read the row back: the function answers ok even when it matched no row.
function fohSchedSendClockOut(staff, dateStr, out, a, prevOut){
  fetch(KITCHEN_URL+'/functions/v1/kitchen-guard', {
    method:'POST',
    headers:{ 'Content-Type':'application/json', 'Authorization':'Bearer '+KITCHEN_KEY, 'apikey':KITCHEN_KEY },
    body:JSON.stringify({ op:'manual_out', emp_id:staff.emp_id, att_date:dateStr, out:out })
  }).then(function(r){
    return r.json().catch(function(){ return {}; }).then(function(j){
      if(!r.ok || !j || !j.ok) throw new Error((j && j.error) || ('refused ('+r.status+')'));
      return sbKitchen.from('attendance').select('id,manual_out').eq('emp_id',staff.emp_id).eq('att_date',dateStr);
    });
  }).then(function(res){
    var rows=res.data||[];
    var want=out ? attHHMM(out) : '';
    var landed=!res.error && rows.length>0 && rows.every(function(r){ return (r.manual_out ? attHHMM(r.manual_out) : '')===want; });
    fohSchedClockOutSaved(landed ? { data:rows } : { error:res.error||null, data:[] }, a, prevOut, staff.name);
  }).catch(function(e){
    fohSchedClockOutSaved({ error:e, data:[] }, a, prevOut, staff.name);
  });
}
// A clock-out the database did not take must not stay on screen as if it had:
// no error AND no row back means nothing was written. Put the old time back and say so.
function fohSchedClockOutSaved(res, a, prevOut, name){
  if(!res.error && (res.data||[]).length) return;
  console.error('Clock-out not saved:', res.error || 'no row was updated');
  a.manual_out=prevOut; fohRenderSchedView();
  toast('Clock-out for '+name+' was NOT saved — the screen shows the last saved time.', true);
}

// ── Reorder staff within a department (↑/↓) ──
// Renumber a section's members to 1..N by array order; persist only the rows that changed.
async function fohSchedPersistSectionOrder(orderedMates){
  var updates=[];
  orderedMates.forEach(function(s,i){ var want=i+1; if(s.sort_order!==want){ s.sort_order=want; updates.push(s); } });
  for(var i=0;i<updates.length;i++){
    if(fohSchedPlanMode) continue;   // planning: reorder captured into the draft — no DB write
    var res=await sb.from('foh_staff').update({sort_order:updates[i].sort_order}).eq('id',updates[i].id);
    if(res.error){ console.error('Reorder error:',res.error); fohLoadSchedData().then(fohRenderSchedWeek); return; }
  }
}
function fohSchedMoveStaff(event, staffId, dir){
  event.stopPropagation();
  if(!fohSchedGuard(function(){ fohSchedMoveStaff(event,staffId,dir); })) return;
  var staff=fohSchedStaff.find(function(s){ return s.id===staffId; });
  if(!staff) return;
  var mates=fohSchedStaff.filter(function(s){ return s.section===staff.section; });
  var idx=mates.indexOf(staff), swapIdx=idx+dir;
  if(swapIdx<0 || swapIdx>=mates.length) return;   // already at the edge
  var other=mates[swapIdx];
  var gi=fohSchedStaff.indexOf(staff), gj=fohSchedStaff.indexOf(other);
  fohSchedStaff[gi]=other; fohSchedStaff[gj]=staff;   // swap their slots so render reflects it
  fohRenderSchedWeek();
  fohSchedPersistSectionOrder(fohSchedStaff.filter(function(s){ return s.section===staff.section; }));
}

// ── Delete staff ──
// ⚠ Removing someone used to do ONE thing: set foh_staff.active=false. That was
// enough while the grid filtered on `active` — but since 2 Sep the grid keeps
// anyone who still holds a roster row in the window being drawn, so that a
// finished week keeps the shifts they really worked (see fohLoadSchedData). The
// two together made Remove look like it did nothing: the name vanished for as
// long as the screen stayed up and was back on the next load, for ever, with no
// way to shift it. On 12 Sep 2026 Jad and Christiansen were BOTH already
// active=false and BOTH still standing on next week's grid, 9 rows each, because
// the roster rows out in front of them were never cleared. (Jins Thomas, Tell us.)
//
// Remove now does both halves: deactivate the person AND clear every roster row
// AFTER today, so they come off every future week. Today and every past day are
// untouched — those hours were really worked — and the person stays on screen
// wherever they still hold a row, carrying the LEFT tag. That is exactly what a
// reload renders, so the screen can no longer disagree with the database.
// Undoable: the cleared rows are snapshotted first.
function fohSchedConfirmDelete(event, staffId){
  event.stopPropagation();
  if(!fohSchedGuard(null)) return;
  var staff=fohSchedStaff.find(function(s){ return s.id===staffId; });
  if(!staff) return;
  if(fohSchedPlanMode){
    // In planning you can only remove a person you ADDED in this plan; a real
    // teammate is removed on the live schedule (and you can move them instead).
    var isNew = (fohKplNewStaff||[]).some(function(n){ return n.id === staffId; });
    if(!isNew){ alert('Removing a teammate from the roster is done on the live schedule, not while planning.\n\nIn the plan you can move ' + staff.name + ' to another section instead.'); return; }
    if(!confirm('Remove ' + staff.name + ' from your plan? (They were only added here — nothing on the live schedule changes.)')) return;
    fohSchedStaff = fohSchedStaff.filter(function(s){ return s.id !== staffId; });
    fohKplNewStaff = fohKplNewStaff.filter(function(n){ return n.id !== staffId; });
    Object.keys(fohKplDraft).forEach(function(k){ if(k.indexOf(staffId + '|') === 0) delete fohKplDraft[k]; });
    fohRenderSchedWeek(); fohSchedPlanSaveDraft();
    return;
  }
  fohSchedRemoveLeaver(staff);
}

// Clear a leaver off every day still in front of them. Read the rows FIRST (the
// count and the dates go in the question, and the rows go in the undo snapshot),
// then ask, then write. A failed read changes nothing and says so — the one thing
// this must never do is half-remove someone and leave the screen looking finished.
async function fohSchedRemoveLeaver(staff){
  var today = fohSchedTodayStr();   // Dubai wall clock, not the device's
  var sel = await sb.from('foh_roster').select('*').eq('staff_id', staff.id).gt('work_date', today).order('work_date');
  if(sel.error){
    console.error('Leaver lookup error:', sel.error);
    alert('Could not check ' + staff.name + '’s upcoming days: ' + sel.error.message + '\n\nNothing was changed — try again.');
    return;
  }
  var future = sel.data || [];
  var dstr = function(r){ return String(r.work_date).slice(0,10); };
  // Carry the month: a range like "Sun 13 – Sun 20" is unreadable across a month end.
  var dlab = function(ds){ try{ return new Date(ds+'T12:00:00').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'}); }catch(e){ return ds; } };
  var msg = 'Remove ' + staff.name + ' from the schedule?\n\n';
  if(future.length){
    var f=dstr(future[0]), l=dstr(future[future.length-1]);
    msg += '• Their ' + future.length + ' upcoming day' + (future.length===1?'':'s') + ' (' + dlab(f) + (l!==f?(' – '+dlab(l)):'') + ') will be cleared, so they come off every week from tomorrow on.\n';
  } else {
    msg += '• They have nothing booked ahead — there is nothing left to clear.\n';
  }
  msg += '• Today and every week they already worked stay exactly as they are, with a LEFT tag, so the hours stay right.\n\nYou can Undo this.';
  if(!confirm(msg)) return;

  // Snapshot BEFORE the writes so Undo can put every cleared day back — and the
  // person with them, if this is what took them off the team.
  fohSchedUndoStack.push({
    label: 'remove ' + staff.name + ' from the schedule',
    cells: future.map(function(r){ var d=dstr(r); return { staffId:staff.id, date:d, key:fohSchedRosterKey(staff.id,d), prev:JSON.parse(JSON.stringify(r)) }; }),
    reactivate: (staff.active!==false) ? staff.id : null,
    reload: true
  });
  if(fohSchedUndoStack.length>25) fohSchedUndoStack.shift();
  fohSchedRenderUndoBtn();

  future.forEach(function(r){ delete fohSchedRoster[fohSchedRosterKey(staff.id, dstr(r))]; });
  staff.active = false;
  // Keep the name only where they still hold a row in the window on screen — the
  // same test fohLoadSchedData applies. Dropping it outright is what made the
  // removal look like it worked and then undo itself on the next load.
  var stillHere = Object.keys(fohSchedRoster).some(function(k){ return k.indexOf(staff.id+'|')===0; });
  if(!stillHere) fohSchedStaff = fohSchedStaff.filter(function(s){ return s.id!==staff.id; });
  fohRenderSchedWeek();

  if(FOH_DEV_READ_ONLY) return;
  var up = await sb.from('foh_staff').update({active:false}).eq('id', staff.id);
  var del = future.length ? await fohRosterDelete({ids:[staff.id],after:today}) : {error:null};
  if(up.error || del.error){
    console.error('Remove staff error:', up.error || del.error);
    fohSchedUndoStack.pop(); fohSchedRenderUndoBtn();
    toast('Could not remove ' + staff.name + ' — putting the schedule back.', true);
    await fohLoadSchedData(); fohRenderSchedWeek();
    return;
  }
  toast(staff.name + ' removed' + (future.length?(' — ' + future.length + ' upcoming day' + (future.length===1?'':'s') + ' cleared'):'') + '. Past weeks keep their shifts.');
}

// ── Add staff ──
function fohSchedShowAddStaff(sectionKey){
  if(!fohSchedGuard(function(){ fohSchedShowAddStaff(sectionKey); })) return;
  document.querySelectorAll('.sch-add-staff-panel.show').forEach(function(p){ p.classList.remove('show'); });
  var sk=sectionKey.replace(/[^a-z0-9]/gi,'_');
  var panel=document.getElementById('foh-sadd-'+sk);
  if(panel){ fohSchedFillMoveHere(sectionKey); panel.classList.add('show'); panel.querySelector('.sch-add-name-inp').focus(); }
}
function fohSchedHideAddStaff(sectionKey){
  var sk=sectionKey.replace(/[^a-z0-9]/gi,'_');
  var panel=document.getElementById('foh-sadd-'+sk);
  if(panel) panel.classList.remove('show');
}
async function fohSchedSaveNewStaff(sectionKey){
  var sk=sectionKey.replace(/[^a-z0-9]/gi,'_');
  var nameInp=document.getElementById('foh-sadd-name-'+sk);
  var roleInp=document.getElementById('foh-sadd-role-'+sk);
  var name=nameInp?nameInp.value.trim():'';
  var role=roleInp?roleInp.value.trim():'';
  if(!name||!role){ alert('Please enter both name and role.'); return; }
  // Typing someone who is already on the team must not make a second copy of them
  // (Alessandro, 5 Dec 2026: he added Khun again under Restaurant to move him there).
  var twin = fohSchedSameName(name);
  if(twin && fohSchedAddAnyway !== sk){
    {
      var here = twin.section === sectionKey;
      fohSchedAddHint(sk, here
        ? fohEvEsc(twin.name)+' is already in this section.'
        : fohEvEsc(twin.name)+' is already on the schedule under '+fohEvEsc(fohSchedSectionLabel(twin.section))+'. '+
          '<button class="dish-move-yes" onclick="fohSchedMoveHere(\''+sectionKey+'\',\''+twin.id+'\')">Move '+fohEvEsc(twin.name)+' here</button> '+
          '<button class="dish-move-no" onclick="fohSchedAddAnyway=\''+sk+'\';fohSchedSaveNewStaff(\''+sectionKey+'\')">Add a different person</button>');
    }
    return;
  }
  fohSchedAddAnyway = null;
  fohSchedHideAddStaff(sectionKey);
  var sortOrder=fohSchedStaff.filter(function(s){ return s.section===sectionKey; }).length+1;
  var tempId='temp-'+Date.now();
  var newStaff={id:tempId,name:name,role:role,section:sectionKey,sort_order:sortOrder,active:true};
  fohSchedStaff.push(newStaff); fohRenderSchedWeek();
  if(fohSchedPlanMode) return;   // planning: the new person lives in the draft until Bring live inserts them
  var res=await sb.from('foh_staff').insert({name:name,role:role,section:sectionKey,sort_order:sortOrder,active:true}).select().single();
  if(res.error){
    console.error('Add staff error:',res.error);
    fohSchedStaff=fohSchedStaff.filter(function(s){ return s.id!==tempId; }); fohRenderSchedWeek();
  } else {
    var idx=fohSchedStaff.findIndex(function(s){ return s.id===tempId; });
    if(idx!==-1) fohSchedStaff[idx].id=res.data.id;
    fohRenderSchedWeek();
  }
}

// ══════════════════════════════════════════════════════════════════════════
//  FOH ROSTER TOOL — planning sandbox (ported from the live Kitchen tool).
//  The tool reuses the EXACT schedule grid + editors. While fohSchedPlanMode is
//  true every DB write is skipped (one guard at each write site), so edits live
//  only in memory; fohRenderSchedWeek() captures the difference vs the live copy
//  (fohKplLive/fohKplStaff) into a draft saved on this device. "Bring live"
//  publishes only the ticked weeks (snapshot first, so it can be undone).
// ══════════════════════════════════════════════════════════════════════════

// ── Move a person to another section (permanent move — used by the tool grid) ──
function fohSchedShowMove(mpid){
  if(!fohSchedGuard(function(){ fohSchedShowMove(mpid); })) return;
  document.querySelectorAll('.sch-move-panel.show').forEach(function(p){ p.classList.remove('show'); });
  var el=document.getElementById(mpid);
  if(el) el.classList.add('show');
}
function fohSchedHideMove(mpid){
  var el=document.getElementById(mpid);
  if(el) el.classList.remove('show');
}
async function fohSchedMoveStation(staffId, mpid){
  var sel=document.getElementById(mpid+'sel');
  if(!sel) return;
  var target=sel.value;
  fohSchedHideMove(mpid);
  var staff=fohSchedStaff.find(function(s){ return s.id===staffId; });
  if(!staff || target===staff.section) return;
  staff.section=target;   // optimistic local update
  fohRenderSchedWeek();
  if(!FOH_DEV_READ_ONLY && !fohSchedPlanMode){
    var res=await sb.from('foh_staff').update({section:target}).eq('id',staffId);
    if(res.error){ console.error('Move error:',res.error); fohLoadSchedData().then(fohRenderSchedWeek); }
  }
}

// ── Move someone into a section from its "+ Add staff" panel (everyday schedule) ──
// Until 7 Dec 2026 a section could only be changed inside Plan, so on the everyday
// grid the only way to "move" someone was to add them again, which made a copy
// with no shifts and no ID. This moves the SAME record: shifts, Employee ID and
// clock-ins go with the person. Past weeks show them in the new section too (the
// section is one value per person, as it always was with Plan's Move). Undoable.
var fohSchedAddAnyway = null;   // panel key whose "Add a different person" was pressed
function fohSchedNormName(n){ return String(n||'').toLowerCase().replace(/\s+/g,' ').trim(); }
function fohSchedSameName(name){
  var want = fohSchedNormName(name);
  return (fohSchedStaff||[]).find(function(s){ return s.active!==false && fohSchedNormName(s.name)===want; }) || null;
}
function fohSchedSectionLabel(key){ var f=FOH_SECTIONS.find(function(x){ return x.key===key; }); return f ? f.label : (key||'no section'); }
function fohSchedMoveHereHtml(sectionKey){
  var sk = sectionKey.replace(/[^a-z0-9]/gi,'_');
  // Capped at the screen width: on a phone the grid is far wider than the screen,
  // and a full-width line would put the list and its button off to the right.
  // The outer line is full width so it always wraps onto its own row; the inner box
  // carries the cap (a capped flex item would sit beside Cancel, off the screen).
  return '<div id="foh-sadd-hint-'+sk+'" style="display:none;flex-basis:100%;text-align:left;font-size:12px;color:var(--ink,#2B2118);margin:2px 0"></div>' +
    '<div style="flex-basis:100%">' +
    '<div style="max-width:calc(100vw - 32px);display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:2px">' +
      '<span style="font-size:12px;opacity:.75">or move someone here:</span>' +
      '<select class="dish-move-select" id="foh-sadd-mv-'+sk+'" style="flex:1 1 150px;min-width:0;max-width:260px"></select>' +
      '<button class="dish-move-yes" onclick="fohSchedMoveHere(\''+sectionKey+'\')">Move here</button>' +
    '</div></div>';
}
function fohSchedAddHint(sk, html){
  var h = document.getElementById('foh-sadd-hint-'+sk);
  if(!h) return;
  h.innerHTML = '<div style="max-width:calc(100vw - 32px)">'+html+'</div>';
  h.style.display = 'block';
}
function fohSchedFillMoveHere(sectionKey){
  var sk = sectionKey.replace(/[^a-z0-9]/gi,'_');
  var sel = document.getElementById('foh-sadd-mv-'+sk);
  var hint = document.getElementById('foh-sadd-hint-'+sk);
  if(hint){ hint.style.display='none'; hint.innerHTML=''; }
  fohSchedAddAnyway = null;
  if(!sel) return;
  var people = (fohSchedStaff||[]).filter(function(s){ return s.active!==false && s.section!==sectionKey && String(s.id).indexOf('temp-')!==0; })
    .sort(function(a,b){ return String(a.name).localeCompare(String(b.name)); });
  sel.innerHTML = '<option value="">Choose a person…</option>' + people.map(function(s){
    return '<option value="'+fohEvEsc(s.id)+'">'+fohEvEsc(s.name)+' — '+fohEvEsc(fohSchedSectionLabel(s.section))+'</option>';
  }).join('');
}
async function fohSchedMoveHere(sectionKey, staffId){
  if(!fohSchedGuard(function(){ fohSchedMoveHere(sectionKey, staffId); })) return;
  var sk = sectionKey.replace(/[^a-z0-9]/gi,'_');
  if(!staffId){ var sel=document.getElementById('foh-sadd-mv-'+sk); staffId = sel ? sel.value : ''; }
  if(!staffId){
    fohSchedAddHint(sk, 'Choose who to move first.');
    return;
  }
  var staff = (fohSchedStaff||[]).find(function(s){ return s.id===staffId; });
  if(!staff || staff.section===sectionKey){ fohSchedHideAddStaff(sectionKey); return; }
  var from = { id:staff.id, section:staff.section, sort_order:staff.sort_order };
  var newOrd = fohSchedStaff.filter(function(s){ return s.section===sectionKey && s.id!==staff.id; })
    .reduce(function(m,s){ return Math.max(m, Number(s.sort_order)||0); }, 0) + 1;
  fohSchedHideAddStaff(sectionKey);
  staff.section = sectionKey; staff.sort_order = newOrd;
  fohSchedStaff = fohSchedStaff.filter(function(s){ return s!==staff; }); fohSchedStaff.push(staff);   // last in the new section
  fohRenderSchedWeek();
  if(fohSchedPlanMode) return;   // planning: captured into the draft — Bring live writes it
  fohSchedUndoStack.push({ label:'move '+staff.name+' to '+fohSchedSectionLabel(sectionKey), cells:[], resection:from, reload:true });
  if(fohSchedUndoStack.length>25) fohSchedUndoStack.shift();
  fohSchedRenderUndoBtn();
  if(FOH_DEV_READ_ONLY){ toast(staff.name+' moved on screen only — this DEV page does not save.'); return; }
  var res = await sb.from('foh_staff').update({ section:sectionKey, sort_order:newOrd }).eq('id', staff.id).select('id');
  if(res.error || !res.data || !res.data.length){
    console.error('Move here error:', res.error || 'no row updated');
    fohSchedUndoStack.pop(); fohSchedRenderUndoBtn();
    toast('Could not move '+staff.name+' — nothing was changed.', true);
    await fohLoadSchedData(); fohRenderSchedWeek();
    return;
  }
  toast(staff.name+' moved to '+fohSchedSectionLabel(sectionKey)+'. Shifts and ID stay with them. You can Undo this.');
}

// ── Sections from the database (foh_sections) — falls back to the hardcoded 10 ──
async function loadFohSections(){
  try{
    var res = await sb.from('foh_sections').select('*').eq('active', true).order('sort_order');
    if(res.error || !res.data || !res.data.length) return;   // table missing/empty → keep defaults
    var loaded = res.data.map(function(r){ return { key:r.section_key, label:r.label }; });
    FOH_SECTIONS.length = 0; loaded.forEach(function(s){ FOH_SECTIONS.push(s); });
  }catch(e){ /* keep the hardcoded defaults */ }
}

// ── Quick-fill shift presets (shared with the team via foh_shift_presets) ──
var FOH_PRESET_DEFAULTS = [
  { slot:1, label:'Lunch',   status:'working', shift_start:'11:00', shift_end:'17:00', shift_start2:null,    shift_end2:null },
  { slot:2, label:'Dinner',  status:'working', shift_start:'17:00', shift_end:'01:00', shift_start2:null,    shift_end2:null },
  { slot:3, label:'Double',  status:'working', shift_start:'11:00', shift_end:'16:00', shift_start2:'18:00', shift_end2:'01:00' },
  { slot:4, label:'Day off', status:'off',     shift_start:null,    shift_end:null,    shift_start2:null,    shift_end2:null }
];
var fohShiftPresets = FOH_PRESET_DEFAULTS.map(function(p){ return Object.assign({}, p); });
async function loadFohShiftPresets(){
  try{
    var res = await sb.from('foh_shift_presets').select('*').order('slot');
    if(res.error || !res.data || !res.data.length) return;   // table not there yet → keep defaults
    var byslot={}; res.data.forEach(function(r){ byslot[r.slot]=r; });
    fohShiftPresets = [1,2,3,4].map(function(n){ var r=byslot[n]||FOH_PRESET_DEFAULTS[n-1]; return { slot:n, label:r.label, status:r.status||'working', shift_start:r.shift_start||null, shift_end:r.shift_end||null, shift_start2:r.shift_start2||null, shift_end2:r.shift_end2||null }; });
  }catch(e){}
}
function fohSchedPresetSub(p){
  if(p.status==='working'){ return (p.shift_start||'—')+'–'+(p.shift_end||'—') + (p.shift_start2&&p.shift_end2 ? ' · '+p.shift_start2+'–'+p.shift_end2 : ''); }
  return (FOH_STATUS_META[p.status] && FOH_STATUS_META[p.status].label) || String(p.status).toUpperCase();
}
function fohSchedRenderPresets(){
  var host=document.getElementById('foh-sch-preset-row'); if(!host) return;
  var html='<div class="sch-preset-hd"><span>Quick fill</span><button type="button" class="sch-preset-edit" onclick="fohSchedOpenPresetEditor()">&#9998; Edit</button></div><div class="sch-preset-grid">';
  fohShiftPresets.forEach(function(p, i){
    html += '<button type="button" class="sch-preset-btn" onclick="fohSchedApplyPreset('+i+')"><span class="nm">'+fohEvEsc(p.label)+'</span><span class="sub">'+fohEvEsc(fohSchedPresetSub(p))+'</span></button>';
  });
  html += '</div>';
  host.innerHTML=html;
}
function fohSchedSetHM(hid, mid, t){ if(!t) return; var parts=String(t).split(':'); var h=document.getElementById(hid), m=document.getElementById(mid); if(h) h.value=parts[0]; if(m) m.value=(parts[1]||'00'); }
// One tap: fill the editor from a preset AND save it (draft in the tool, live on the schedule).
function fohSchedApplyPreset(i){
  var p=fohShiftPresets[i]; if(!p || !fohSchedEditTarget) return;
  document.getElementById('foh-sch-status-sel').value = p.status;
  fohSchedStatusChange();
  if(p.status==='working'){
    fohSchedSetHM('foh-sch-start-h','foh-sch-start-m', p.shift_start||'14:00');
    fohSchedSetHM('foh-sch-end-h','foh-sch-end-m', p.shift_end||'00:00');
    var hasSplit=!!(p.shift_start2 && p.shift_end2);
    var sf=document.getElementById('foh-sch-split-fields'), tg=document.getElementById('foh-sch-split-toggle');
    if(sf) sf.style.display = hasSplit?'block':'none';
    if(tg){ tg.textContent = hasSplit?'− Remove split shift':'+ Add split shift'; tg.classList.toggle('active', hasSplit); }
    if(hasSplit){ fohSchedSetHM('foh-sch-start2-h','foh-sch-start2-m', p.shift_start2); fohSchedSetHM('foh-sch-end2-h','foh-sch-end2-m', p.shift_end2); }
  }
  fohSchedSaveShift();
}
// ── Edit the 4 presets (shared with the team) ──
function fohSchedOpenPresetEditor(){
  var host=document.getElementById('foh-sch-preset-editor');
  if(!host){ host=document.createElement('div'); host.id='foh-sch-preset-editor'; document.body.appendChild(host); }
  var STATS=[['working','Working'],['off','Day off'],['wo','Weekly off'],['sl','Sick leave'],['ul','Unpaid leave'],['al','Annual leave'],['ph','Public holiday'],['em','Emergency'],['tr','Training'],['cat','Catering'],['fs','Finishing']];
  function hOpts(sel){ var o=''; for(var h=0;h<24;h++){ var hh=(h<10?'0':'')+h; o+='<option value="'+hh+'"'+(hh===sel?' selected':'')+'>'+hh+'</option>'; } return o; }
  function mOpts(sel){ return ['00','15','30','45'].map(function(m){ return '<option value="'+m+'"'+(m===sel?' selected':'')+'>'+m+'</option>'; }).join(''); }
  function pt(t,part){ if(!t) return part==='h'?'14':'00'; var p=String(t).split(':'); return part==='h'?(p[0]||'14'):(p[1]||'00'); }
  function sOpts(sel){ return STATS.map(function(s){ return '<option value="'+s[0]+'"'+(s[0]===sel?' selected':'')+'>'+s[1]+'</option>'; }).join(''); }
  var rows=fohShiftPresets.map(function(p,i){
    var w=p.status==='working', hasSplit=!!(p.shift_start2&&p.shift_end2);
    return '<div class="sch-pe-row" data-i="'+i+'">'
      +'<input type="text" class="sch-pe-label" value="'+String(p.label||'').replace(/"/g,'&quot;')+'" placeholder="Name" />'
      +'<select class="sch-pe-status" onchange="fohSchedPresetEditorToggle('+i+')">'+sOpts(p.status)+'</select>'
      +'<div class="sch-pe-times" id="foh-sch-pe-times-'+i+'" style="display:'+(w?'block':'none')+'">'
        +'<div class="sch-pe-time"><span>Start</span><select class="sch-pe-sh">'+hOpts(pt(p.shift_start,'h'))+'</select>:<select class="sch-pe-sm">'+mOpts(pt(p.shift_start,'m'))+'</select>'
        +'<span style="margin-left:8px">End</span><select class="sch-pe-eh">'+hOpts(pt(p.shift_end,'h'))+'</select>:<select class="sch-pe-em">'+mOpts(pt(p.shift_end,'m'))+'</select></div>'
        +'<label class="sch-pe-splitlbl"><input type="checkbox" class="sch-pe-split-chk" '+(hasSplit?'checked':'')+' onchange="fohSchedPresetEditorToggle('+i+')"> split shift</label>'
        +'<div class="sch-pe-time sch-pe-split2" id="foh-sch-pe-split2-'+i+'" style="display:'+(hasSplit?'block':'none')+'"><span>Again</span><select class="sch-pe-s2h">'+hOpts(pt(p.shift_start2,'h'))+'</select>:<select class="sch-pe-s2m">'+mOpts(pt(p.shift_start2,'m'))+'</select>'
        +'<span style="margin-left:8px">to</span><select class="sch-pe-e2h">'+hOpts(pt(p.shift_end2,'h'))+'</select>:<select class="sch-pe-e2m">'+mOpts(pt(p.shift_end2,'m'))+'</select></div>'
      +'</div></div>';
  }).join('');
  host.innerHTML='<div class="sch-pe-ov" onclick="fohSchedClosePresetEditor(event)"><div class="sch-pe-box" onclick="event.stopPropagation()">'
    +'<div class="sch-pe-title">Edit quick-fill presets</div>'
    +'<div style="font-size:12px;color:var(--vino-light);margin-bottom:12px">These 4 buttons are shared with the whole team. Change the name, what it does, and the times.</div>'
    +rows
    +'<div class="sch-pe-actions"><button class="sch-modal-cancel" onclick="fohSchedClosePresetEditor()">Cancel</button><button class="sch-modal-save" onclick="fohSchedSavePresets()">Save presets</button></div>'
  +'</div></div>';
}
function fohSchedPresetEditorToggle(i){
  var row=document.querySelector('#foh-sch-preset-editor .sch-pe-row[data-i="'+i+'"]'); if(!row) return;
  var working=row.querySelector('.sch-pe-status').value==='working';
  document.getElementById('foh-sch-pe-times-'+i).style.display = working?'block':'none';
  var chk=row.querySelector('.sch-pe-split-chk');
  document.getElementById('foh-sch-pe-split2-'+i).style.display = (working && chk && chk.checked)?'block':'none';
}
function fohSchedClosePresetEditor(ev){ if(ev && ev.target && !ev.target.classList.contains('sch-pe-ov')) return; var h=document.getElementById('foh-sch-preset-editor'); if(h) h.innerHTML=''; }
async function fohSchedSavePresets(){
  var rows=document.querySelectorAll('#foh-sch-preset-editor .sch-pe-row'); var out=[];
  Array.prototype.forEach.call(rows, function(r,i){
    var label=(r.querySelector('.sch-pe-label').value||'').trim() || ('Preset '+(i+1));
    var status=r.querySelector('.sch-pe-status').value;
    var p={ slot:i+1, label:label, status:status, shift_start:null, shift_end:null, shift_start2:null, shift_end2:null };
    if(status==='working'){
      p.shift_start=r.querySelector('.sch-pe-sh').value+':'+r.querySelector('.sch-pe-sm').value;
      p.shift_end  =r.querySelector('.sch-pe-eh').value+':'+r.querySelector('.sch-pe-em').value;
      var chk=r.querySelector('.sch-pe-split-chk');
      if(chk && chk.checked){ p.shift_start2=r.querySelector('.sch-pe-s2h').value+':'+r.querySelector('.sch-pe-s2m').value; p.shift_end2=r.querySelector('.sch-pe-e2h').value+':'+r.querySelector('.sch-pe-e2m').value; }
    }
    out.push(p);
  });
  fohShiftPresets=out; fohSchedRenderPresets(); fohSchedClosePresetEditor();
  if(!FOH_DEV_READ_ONLY){
    var res=await sb.from('foh_shift_presets').upsert(out.map(function(p){ return { slot:p.slot, label:p.label, status:p.status, shift_start:p.shift_start, shift_end:p.shift_end, shift_start2:p.shift_start2, shift_end2:p.shift_end2, updated_at:new Date().toISOString() }; }), { onConflict:'slot' });
    if(res.error){ alert('Presets are set on this screen, but couldn’t be saved for the team: '+res.error.message+(res.error.code==='42P01'?'\n\nRun foh-shift-presets-schema.sql once first.':'')); }
  }
}

// ── Several weeks SIDE BY SIDE — one grid, one Name column, weeks flow left→right ──
function fohSchedMultiWeekTableHtml(weekStart, numWeeks){
  var today = formatDate(new Date());
  var dayNames = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
  var COLS = 1 + 7*numWeeks + 3;   // name(+role), all days, hrs, days, move
  var weeks = []; for(var w=0; w<numWeeks; w++) weeks.push(addDays(weekStart, w*7));

  var html = '<table class="sch-grid sch-multi"><thead>';
  html += '<tr><th class="sch-th-name" rowspan="2">Name</th>';
  weeks.forEach(function(ws){ var we=addDays(ws,6); var wmon=formatDate(ws);
    var lbl = 'Week of '+ws.toLocaleDateString('en-GB',{day:'numeric',month:'short'})+' &ndash; '+we.toLocaleDateString('en-GB',{day:'numeric',month:'short'});
    html += '<th class="sch-weekgroup" colspan="7"><div class="krt-wk-hd"><span>'+lbl+'</span><span class="krt-wk-actions">'+fohKrtWeekTabsHtml(wmon)+'</span></div></th>';
  });
  html += '<th rowspan="2">Hrs</th><th rowspan="2">Days</th><th rowspan="2"></th></tr><tr>';
  weeks.forEach(function(ws){ for(var d=0; d<7; d++){ var day=addDays(ws,d), ds=formatDate(day);
    html += '<th class="'+(ds===today?'sch-th-today':'')+(d===0?' sch-weekstart':'')+'">'+dayNames[d]+
      '<br><span style="font-size:10px;opacity:.8">'+day.toLocaleDateString('en-GB',{day:'numeric',month:'short'})+'</span></th>';
  }});
  html += '</tr></thead><tbody>';

  // Events strip across every week
  html += '<tr class="sch-events-row"><td class="sch-events-label" colspan="1">Activations</td>';
  weeks.forEach(function(ws){ for(var d=0; d<7; d++){ var eds=formatDate(addDays(ws,d)); var evs=fohSchedEvents[eds]||[];
    html += '<td class="sch-events-cell'+(eds===today?' sch-cell-today':'')+(d===0?' sch-weekstart':'')+'" onclick="fohSchedOpenEvents(\''+eds+'\')">';
    if(evs.length){ for(var evi=0; evi<evs.length; evi++) html += '<div class="sch-event-chip">'+fohEvEsc(evs[evi].name)+'</div>'; }
    else html += '<div class="sch-event-add">+</div>';
    html += '</td>';
  }});
  html += '<td colspan="3"></td></tr>';

  var fohKrtVisDates = [];
  weeks.forEach(function(ws){ for(var vd=0; vd<7; vd++) fohKrtVisDates.push(formatDate(addDays(ws,vd))); });
  FOH_SECTIONS.forEach(function(sec){
    var allStaff = fohSchedVisibleIn(fohSchedStaff.filter(function(s){ return s.section===sec.key; }), fohKrtVisDates);
    html += '<tr class="sch-station-hdr"><td colspan="'+COLS+'"><span class="krt-secband">'+sec.label+'</span></td></tr>';
    allStaff.forEach(function(staff, xi){
      var sid=staff.id, mpid='fsmpM'+String(sid).replace(/-/g,'');
      var wHours=0, wDays=0;
      var upBtn = xi>0 ? '<span class="sch-ord-btn" onclick="fohSchedMoveStaff(event,\''+sid+'\',-1)" title="Move up">&#9650;</span>' : '<span class="sch-ord-btn sch-ord-off">&#9650;</span>';
      var dnBtn = xi<allStaff.length-1 ? '<span class="sch-ord-btn" onclick="fohSchedMoveStaff(event,\''+sid+'\',1)" title="Move down">&#9660;</span>' : '<span class="sch-ord-btn sch-ord-off">&#9660;</span>';
      html += '<tr>';
      html += '<td class="sch-td-name sch-td-namemulti" onclick="fohSchedEditEmpId(event,\''+sid+'\')" title="Tap to set employee ID" style="cursor:pointer">' +
        '<span class="sch-ord">'+upBtn+dnBtn+'</span>' +
        '<span class="sch-del-btn" onclick="fohSchedConfirmDelete(event,\''+sid+'\')" title="Remove">×</span>' +
        '<span class="sch-multi-info"><span class="sch-multi-nm">'+staff.name+
          ((fohSchedPlanMode && fohKplStaff && !fohKplStaff.some(function(x){ return x.id===sid; })) ? '<span class="sch-plan-newbadge">NEW</span>' : '') +
          (staff.emp_id ? '<span class="sch-emp-id">'+staff.emp_id+'</span>' : '') + '</span>' +
          '<span class="sch-multi-role" onclick="fohSchedEditRole(event,\''+sid+'\')" title="Click to edit role">'+staff.role+' <span style="opacity:.3;font-size:9px">✎</span></span>' +
        '</span></td>';
      weeks.forEach(function(ws){ for(var d=0; d<7; d++){
        var cell = fohSchedDayCellHtml(staff, sid, formatDate(addDays(ws,d)), today);
        html += (d===0) ? cell.html.replace('class="sch-cell', 'class="sch-cell sch-weekstart') : cell.html;
        wHours += cell.hours; wDays += cell.days;
      }});
      html += '<td class="sch-td-hours">'+(wHours>0?(Math.round(wHours*10)/10)+'h':'—')+'</td>';
      html += '<td class="sch-td-days">'+(wDays>0?wDays:'—')+'</td>';
      var stOpts=''; FOH_SECTIONS.forEach(function(o){ stOpts += '<option value="'+fohEvEsc(o.key)+'"'+(o.key===staff.section?' selected':'')+'>'+o.label+'</option>'; });
      html += '<td class="sch-td-move"><button class="sch-move-btn" onclick="fohSchedShowMove(\''+mpid+'\')">&#8596; Move</button>' +
        '<div class="sch-move-panel" id="'+mpid+'"><span class="sch-move-label">Move to</span>' +
        '<select class="dish-move-select" id="'+mpid+'sel">'+stOpts+'</select>' +
        '<button class="dish-move-yes" onclick="fohSchedMoveStation(\''+sid+'\',\''+mpid+'\')">Move</button>' +
        '<button class="dish-move-no" onclick="fohSchedHideMove(\''+mpid+'\')">Cancel</button></div></td>';
      html += '</tr>';
    });
    html += '<tr class="sch-add-row"><td colspan="'+COLS+'">' +
      '<button class="sch-add-staff-btn" onclick="fohSchedShowAddStaff(\''+sec.key+'\')">+ Add staff to '+sec.label+'</button>' +
      '<div class="sch-add-staff-panel" id="foh-sadd-'+sec.key.replace(/[^a-z0-9]/gi,'_')+'">' +
        '<input type="text" class="sch-add-name-inp" id="foh-sadd-name-'+sec.key.replace(/[^a-z0-9]/gi,'_')+'" placeholder="Full name" />' +
        '<input type="text" class="sch-add-role-inp" id="foh-sadd-role-'+sec.key.replace(/[^a-z0-9]/gi,'_')+'" placeholder="Role" />' +
        '<button class="dish-move-yes" onclick="fohSchedSaveNewStaff(\''+sec.key+'\')">Add</button>' +
        '<button class="dish-move-no" onclick="fohSchedHideAddStaff(\''+sec.key+'\')">Cancel</button>' +
      '</div></td></tr>';
  });
  html += '</tbody></table>';
  return html;
}

// ── Sandbox state ──
var FOH_SCHED_PLAN_LS = 'fohRosterDraftV2';
var FOH_KPL_SNAP_LS   = 'fohRosterSnapshotV1';
var fohKplLive = {};        // 'staffId|date' -> live roster row (the "before")
var fohKplMode = 'preview';
var fohKplDirty = false;
var fohKplMins = {};        // sectionKey -> {wd,we} coverage minimums (defaults to 1)
var fohKplFrom = null;      // Monday of the publish span
var fohKplNumWeeks = 0;
var fohKplDraftSec = {};    // staffId -> overridden section (a move not yet live)
var fohKplDraftOrd = {};    // staffId -> order within its section (not yet live)
var fohKplNewStaff = [];    // brand-new people added in the plan
var fohKplNewSeq = 0;
var fohKrtWeeks = 1;        // weeks shown at once (1 = single)
var fohKrtSpanN = 4;        // remembered "several weeks" count
fohKplDraft = {};           // declared with the grid builders; the draft entries live here

function fohKplKey(sid, ds){ return sid + '|' + ds; }
function fohKplDateISO(wk, d){ return formatDate(addDays(fohKplFrom, wk*7 + d)); }
function fohKplEntry(sid, ds){ return fohKplMode==='draft' ? fohKplDraft[fohKplKey(sid,ds)] : fohKplLive[fohKplKey(sid,ds)]; }
function fohKplAllPeople(){ return (fohKplStaff||[]).concat(fohKplNewStaff); }
function fohKplEffSec(s){ return (fohKplMode==='draft' && fohKplDraftSec[s.id]) ? fohKplDraftSec[s.id] : s.section; }
function fohKplSections(){
  var list = FOH_SECTIONS.slice();
  var known = {}; list.forEach(function(s){ known[s.key]=1; });
  var extra = false;
  fohKplAllPeople().forEach(function(s){ var k=fohKplEffSec(s); if(k && !known[k]) extra = true; });
  if(extra) list = list.concat([{ key:'__other', label:'Other / Unassigned' }]);
  return list;
}
function fohKplStaffInSecAll(secKey){ return fohKplAllPeople().filter(function(s){ var sk=fohKplEffSec(s); return secKey==='__other' ? (!sk||!FOH_SECTIONS.some(function(x){return x.key===sk;})) : sk===secKey; }); }
function fohKplSecDay(people, ds){ var work=0, any=0; people.forEach(function(s){ var e=fohKplEntry(s.id,ds); if(e&&e.status){ any++; if(e.status==='working'&&e.shift_start&&e.shift_end) work++; } }); return {work:work, any:any}; }
function fohKplMinFor(secKey, weekend){ var m=fohKplMins[secKey]||{}; return weekend ? (m.we!=null?m.we:1) : (m.wd!=null?m.wd:1); }
function fohKplV(id){ var el=document.getElementById(id); return el?el.value:''; }

// ── Section add / rename / reorder / delete — held in the plan until Bring live ──
var fohKplSecLive   = null;
var fohKplSecRename = {};
var fohKplSecNew    = [];
var fohKplSecOrder  = [];
function fohSchedPlanSectionDiff(){
  var live = (fohKplSecLive||[]);
  var liveKeys = live.map(function(s){ return s.key; });
  var defaultOrder = liveKeys.concat((fohKplSecNew||[]).map(function(s){ return s.key; }));
  var order = (fohKplSecOrder && fohKplSecOrder.length) ? fohKplSecOrder.slice() : defaultOrder;
  var deletes = liveKeys.filter(function(k){ return order.indexOf(k) < 0; });
  var orderChanged = order.join(',') !== defaultOrder.filter(function(k){ return order.indexOf(k) >= 0; }).join(',');
  var renames = Object.keys(fohKplSecRename||{});
  return { order:order, deletes:deletes, orderChanged:orderChanged, renames:renames, adds:(fohKplSecNew||[]),
           total: renames.length + (fohKplSecNew||[]).length + deletes.length + (orderChanged ? 1 : 0) };
}
function fohKrtSectionKey(label){
  var base = (label||'sec').toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'').slice(0,24) || 'sec';
  var exists = function(kk){ return FOH_SECTIONS.some(function(s){return s.key===kk;}) || (fohKplSecLive||[]).some(function(s){return s.key===kk;}); };
  var k = base, n = 2; while(exists(k)){ k = base+'_'+n; n++; }
  return k;
}
function fohSchedPlanApplySections(){
  if(!fohKplSecLive) return;
  var liveByKey = {}; fohKplSecLive.forEach(function(s){ liveByKey[s.key]=s; });
  var newByKey  = {}; (fohKplSecNew||[]).forEach(function(s){ newByKey[s.key]=s; });
  var d = fohSchedPlanSectionDiff();
  FOH_SECTIONS.length = 0;
  d.order.forEach(function(key){
    if(!liveByKey[key] && !newByKey[key]) return;                 // gone (deleted) — skip
    var label = (fohKplSecRename[key]!=null) ? fohKplSecRename[key]
              : (newByKey[key] ? newByKey[key].label : liveByKey[key].label);
    FOH_SECTIONS.push({ key:key, label:label });
    if(!FOH_SECTION_PRINT_COLOR[key]) FOH_SECTION_PRINT_COLOR[key] = '#e5ded2';
  });
}
function fohSchedPlanRestoreLiveSections(){
  if(!fohKplSecLive) return;
  FOH_SECTIONS.length = 0; fohKplSecLive.forEach(function(s){ FOH_SECTIONS.push({ key:s.key, label:s.label }); });
}

function fohSchedPlanWeeksCount(){ return (fohKrtWeeks > 0) ? fohKrtWeeks : 1; }

// A single canonical signature per cell — an empty "working" cell and a blank cell
// count as the SAME, so only real differences show as changes.
function fohSchedPlanSig(row){
  if(!row) return 'EMPTY';
  var st = row.status || 'working';
  if(st === 'working'){
    var s=(row.shift_start||''), e=(row.shift_end||''), s2=(row.shift_start2||''), e2=(row.shift_end2||''), n=(row.notes||''), o=(row.station_override||'');
    if(!s && !e && !s2 && !e2 && !n && !o) return 'EMPTY';
    return 'W|'+s+'|'+e+'|'+s2+'|'+e2+'|'+n+'|'+o;
  }
  return st + '|' + (row.notes||'');
}
function fohSchedPlanEntry(row){
  return { status: row.status || 'working',
    shift_start: row.shift_start||null, shift_end: row.shift_end||null,
    shift_start2: row.shift_start2||null, shift_end2: row.shift_end2||null,
    station_override: row.station_override||null, notes: row.notes||null };
}
function fohSchedPlanRowFromEntry(sid, ds, e){
  return Object.assign({ staff_id: sid, work_date: ds }, e);
}

function fohSchedPlanSaveDraft(){ fohKrtScheduleCheckpoint(); fohSchedPlanPersist(); }
function fohSchedPlanPersist(){
  fohKplDirty = true;
  try{
    localStorage.setItem(FOH_SCHED_PLAN_LS, JSON.stringify({
      entries: fohKplDraft, secMoves: fohKplDraftSec, order: fohKplDraftOrd,
      newStaff: fohKplNewStaff, newSeq: fohKplNewSeq,
      secRename: fohKplSecRename, secNew: fohKplSecNew, secOrder: fohKplSecOrder, updatedAt: new Date().toISOString()
    }));
  }catch(e){ console.warn('plan draft save failed', e); }
  fohSchedPlanUpdateBadge();
}

// ── Comprehensive Excel-style undo for the Roster PLANNING tool ───────────────
// The tool is the sched grid in plan mode; every draft change — cell edit, paste,
// paint, fill, week copy/paste/clear, section add/rename/delete/move, add/move/
// remove person — funnels through fohSchedPlanSaveDraft. Snapshot the WHOLE draft
// there (coalesced to ONE step per action via a next-tick checkpoint) and undo
// restores it. Draft-only: nothing here touches the live DB (that's Bring live).
var fohKrtUndoStack = [];      // [{label, state}] newest last
var fohKrtUndoBase  = null;    // JSON snapshot as of the last checkpoint
var fohKrtUndoPending = false;
var fohKrtNextLabel = null;    // optional friendly label for the next checkpoint
function fohKrtStateSnap(){
  return JSON.stringify({
    d:fohKplDraft||{}, sec:fohKplDraftSec||{}, ord:fohKplDraftOrd||{},
    ns:fohKplNewStaff||[], nseq:fohKplNewSeq||0,
    sr:fohKplSecRename||{}, sn:fohKplSecNew||[], so:fohKplSecOrder||[]
  });
}
function fohKrtUndoReset(){ fohKrtUndoStack=[]; fohKrtUndoBase=fohKrtStateSnap(); fohKrtNextLabel=null; fohKrtUndoPending=false; fohKrtRenderUndoBtn(); }
function fohKrtUndoCheckpoint(){
  var cur = fohKrtStateSnap();
  if(fohKrtUndoBase===null){ fohKrtUndoBase=cur; fohKrtNextLabel=null; return; }
  if(cur!==fohKrtUndoBase){
    fohKrtUndoStack.push({ label: fohKrtNextLabel||'change', state: fohKrtUndoBase });
    if(fohKrtUndoStack.length>60) fohKrtUndoStack.shift();
    fohKrtUndoBase = cur;
  }
  fohKrtNextLabel = null;
  fohKrtRenderUndoBtn();
}
function fohKrtScheduleCheckpoint(){ if(fohKrtUndoPending) return; fohKrtUndoPending=true; setTimeout(function(){ fohKrtUndoPending=false; fohKrtUndoCheckpoint(); }, 0); }
function fohKrtUndoLast(){
  if(!fohKrtUndoStack.length) return;
  var u = fohKrtUndoStack.pop();
  var s; try{ s=JSON.parse(u.state); }catch(e){ return; }
  fohKplDraft=s.d||{}; fohKplDraftSec=s.sec||{}; fohKplDraftOrd=s.ord||{};
  fohKplNewStaff=s.ns||[]; fohKplNewSeq=s.nseq||0;
  fohKplSecRename=s.sr||{}; fohKplSecNew=s.sn||[]; fohKplSecOrder=s.so||[];
  fohKrtUndoBase = u.state;                 // baseline is now the restored state
  fohSchedPlanPersist();                    // persist WITHOUT re-checkpointing
  if(typeof fohSchedPlanApplySections==='function') fohSchedPlanApplySections();
  fohSchedPlanOverlay(); fohKrtRender(); fohSchedPlanUpdateBadge();
  fohKrtRenderUndoBtn();
}
// Excel-style: the Undo button lives permanently in the tool's top bar (part of
// FOH_KRT_SHELL). Always visible while planning — enabled with the last action in
// its tooltip when there's something to undo, greyed/disabled when there isn't.
function fohKrtRenderUndoBtn(){
  var btn = document.getElementById('foh-krt-undo-btn');
  if(!btn) return;
  var has = fohSchedPlanMode && fohKrtUndoStack.length>0;
  btn.disabled = !has;
  if(has){
    var last = fohKrtUndoStack[fohKrtUndoStack.length-1];
    btn.title = 'Undo: '+last.label+(fohKrtUndoStack.length>1?('  ('+fohKrtUndoStack.length+' changes can be undone)'):'');
    btn.innerHTML = '&#8630; Undo'+(fohKrtUndoStack.length>1?(' ('+fohKrtUndoStack.length+')'):'');
  } else {
    btn.title = 'Nothing to undo yet';
    btn.innerHTML = '&#8630; Undo';
  }
}
// Ctrl/Cmd+Z inside the FOH Roster tool — text fields keep native undo.
document.addEventListener('keydown', function(e){
  if ((e.key === 'z' || e.key === 'Z') && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey){
    if(!fohSchedPlanMode) return;
    var host = document.getElementById('foh-kpl-full');
    if(!host || host.style.display==='none') return;
    var el = document.activeElement;
    if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
    if(!fohKrtUndoStack.length) return;
    e.preventDefault(); fohKrtUndoLast();
  }
});
function fohSchedPlanLoadDraft(){ try{ return JSON.parse(localStorage.getItem(FOH_SCHED_PLAN_LS)||'null'); }catch(e){ return null; } }

function fohSchedPlanSnapshotLive(){
  fohKplLive = {}; Object.keys(fohSchedRoster).forEach(function(k){ fohKplLive[k] = Object.assign({}, fohSchedRoster[k]); });
  fohKplStaff = fohSchedStaff.map(function(s){ return Object.assign({}, s); });
}
function fohSchedPlanOverlay(){
  fohSchedStaff = fohKplStaff.map(function(s){ return Object.assign({}, s); });
  var byId = {}; fohSchedStaff.forEach(function(s){ byId[s.id] = s; });
  (fohKplNewStaff||[]).forEach(function(np){ if(!byId[np.id]){ var c = Object.assign({}, np); fohSchedStaff.push(c); byId[np.id] = c; } });
  Object.keys(fohKplDraftSec||{}).forEach(function(id){ if(byId[id]) byId[id].section = fohKplDraftSec[id]; });
  Object.keys(fohKplDraftOrd||{}).forEach(function(id){ if(byId[id]) byId[id].sort_order = fohKplDraftOrd[id]; });
  fohSchedStaff.sort(function(a,b){ return ((a.sort_order==null?9999:a.sort_order) - (b.sort_order==null?9999:b.sort_order)); });
  fohSchedRoster = {}; Object.keys(fohKplLive).forEach(function(k){ fohSchedRoster[k] = Object.assign({}, fohKplLive[k]); });
  Object.keys(fohKplDraft||{}).forEach(function(k){ var p = k.split('|'); fohSchedRoster[k] = fohSchedPlanRowFromEntry(p[0], p[1], fohKplDraft[k]); });
}
function fohSchedPlanReseedFromLive(){ fohSchedPlanSnapshotLive(); fohSchedPlanApplySections(); fohSchedPlanOverlay(); }

// Rebuild the draft from what's on screen vs the live copy (only the loaded dates).
function fohSchedPlanCapture(){
  var liveById = {}; fohKplStaff.forEach(function(s){ liveById[s.id] = s; });
  var newStaff = [], secMoves = {}, order = {};
  fohSchedStaff.forEach(function(s){
    var live = liveById[s.id];
    if(!live){ newStaff.push({ id:s.id, name:s.name, role:s.role, section:s.section, sort_order:s.sort_order, _new:true }); return; }
    if(s.section !== live.section) secMoves[s.id] = s.section;
    var so = (s.sort_order==null?null:s.sort_order), lso = (live.sort_order==null?null:live.sort_order);
    if(so !== lso && so != null) order[s.id] = s.sort_order;
  });
  fohKplNewStaff = newStaff; fohKplDraftSec = secMoves; fohKplDraftOrd = order;
  var winStart = addDays(fohSchedWeekStart, -7);
  var winDays  = fohSchedPlanWeeksCount()*7 + 14;
  for(var i=0;i<fohSchedStaff.length;i++){
    var sid = fohSchedStaff[i].id;
    for(var d=0; d<winDays; d++){
      var ds = formatDate(addDays(winStart, d)), k = fohSchedRosterKey(sid, ds);
      if(fohSchedPlanSig(fohSchedRoster[k]) !== fohSchedPlanSig(fohKplLive[k])) fohKplDraft[k] = fohSchedPlanEntry(fohSchedRoster[k] || {});
      else if(fohKplDraft[k]) delete fohKplDraft[k];
    }
  }
  fohSchedPlanSaveDraft();
}
function fohSchedPlanCountChanges(){
  return Object.keys(fohKplDraft||{}).length + (fohKplNewStaff||[]).length +
         Object.keys(fohKplDraftSec||{}).length + Object.keys(fohKplDraftOrd||{}).length +
         fohSchedPlanSectionDiff().total;
}
function fohSchedPlanUpdateBadge(){
  var n = fohSchedPlanCountChanges();
  var chip = document.getElementById('foh-krt-changecount');
  if(chip){ chip.textContent = n ? (n + ' change' + (n>1?'s':'') + ' not live') : 'No changes yet'; }
  var btn = document.getElementById('foh-krt-bringlive'); if(btn){ btn.style.opacity = n ? '1' : '.5'; }
}

function fohSchedPlanEnter(){
  fohSchedPlanMode = true;
  fohKplMode = 'draft';
  var saved = fohSchedPlanLoadDraft();
  fohKplDraft    = (saved && saved.entries)  || {};
  fohKplDraftSec = (saved && saved.secMoves) || {};
  fohKplDraftOrd = (saved && saved.order)    || {};
  fohKplNewStaff = (saved && saved.newStaff) || [];
  fohKplNewSeq   = (saved && saved.newSeq)   || 0;
  fohKplSecRename = (saved && saved.secRename) || {};
  fohKplSecNew    = (saved && saved.secNew)    || [];
  fohKplSecOrder  = (saved && saved.secOrder)  || [];
  fohKplSecLive   = FOH_SECTIONS.map(function(s){ return { key:s.key, label:s.label }; });  // live baseline
  fohSchedPlanReseedFromLive();
  fohSchedPlanUpdateBadge();
  fohKrtUndoReset();   // comprehensive draft undo — fresh baseline for this planning session
}

// ── Sections manager (in the tool) ──
function fohKrtSectionRowHtml(key, label, isNew){
  return '<div class="krt-sec-row" data-key="'+String(key||'')+'">' +
    '<span class="krt-sec-move"><button type="button" onclick="fohKrtSecMove(this,-1)" title="Move up">&#9650;</button>' +
    '<button type="button" onclick="fohKrtSecMove(this,1)" title="Move down">&#9660;</button></span>' +
    '<input type="text" class="krt-sec-inp" value="'+String(label||'').replace(/"/g,'&quot;')+'"'+(label?'':' placeholder="New section name (e.g. Terrace)"')+' />' +
    (isNew ? '<span class="krt-sec-tag">new</span>' : '') +
    '<button type="button" class="krt-sec-del" onclick="fohKrtSecDelete(this)" title="Delete this section">&times;</button>' +
    '</div>';
}
function fohKrtOpenSections(){
  fohKrtCloseActions();
  var rows = FOH_SECTIONS.map(function(s){
    return fohKrtSectionRowHtml(s.key, s.label, fohKplSecNew.some(function(n){ return n.key===s.key; }));
  }).join('');
  document.getElementById('foh-kpl-modalhost').innerHTML =
    '<div class="kpl-ov" onclick="fohKrtCloseModal(event)"><div class="kpl-modal" onclick="event.stopPropagation()">'
    + '<h3>Sections</h3>'
    + '<div style="font-size:12px;color:var(--vino-light);margin-bottom:12px">Type over a name to rename it, use <b>&#9650;&#9660;</b> to reorder, <b>&times;</b> to delete, or add a new one below. Nothing changes on the real schedule until you press <b>Bring live</b>.</div>'
    + '<div id="foh-krt-sec-list">'+rows+'</div>'
    + '<button class="kpl-btn" onclick="fohKrtAddSectionRow()" style="margin-top:10px">+ Add a section</button>'
    + '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px"><button class="kpl-btn" onclick="fohKrtCloseModal()">Cancel</button><button class="kpl-btn primary" onclick="fohKrtSaveSections()">Save to plan</button></div>'
    + '</div></div>';
}
function fohKrtAddSectionRow(){
  var list = document.getElementById('foh-krt-sec-list'); if(!list) return;
  list.insertAdjacentHTML('beforeend', fohKrtSectionRowHtml('', '', true));
  var inp = list.lastElementChild.querySelector('input'); if(inp) inp.focus();
}
function fohKrtSecMove(btn, dir){
  var row = btn.closest('.krt-sec-row'); if(!row) return; var list = row.parentElement;
  if(dir < 0 && row.previousElementSibling) list.insertBefore(row, row.previousElementSibling);
  else if(dir > 0 && row.nextElementSibling) list.insertBefore(row.nextElementSibling, row);
}
function fohKrtSecDelete(btn){
  var row = btn.closest('.krt-sec-row'); if(!row) return;
  var key = row.getAttribute('data-key');
  var name = (row.querySelector('input').value || '').trim() || 'this section';
  var count = key ? fohSchedStaff.filter(function(s){ return s.section === key; }).length : 0;
  if(count > 0){ alert('“'+name+'” has '+count+' '+(count===1?'person':'people')+' in it.\n\nMove them to another section first (the ↔ Move button on each person), then you can delete it.'); return; }
  if(key && !confirm('Delete the section “'+name+'”? It goes when you press Bring live — and you can still undo it.')) return;
  row.parentElement.removeChild(row);
}
function fohKrtSaveSections(){
  var liveByKey = {}; (fohKplSecLive||[]).forEach(function(s){ liveByKey[s.key]=s; });
  var rename = {}, adds = [], order = [];
  Array.prototype.forEach.call(document.querySelectorAll('#foh-krt-sec-list .krt-sec-row'), function(r){
    var key = r.getAttribute('data-key');
    var label = (r.querySelector('input').value || '').trim();
    if(!label) return;                                   // blank row = skip
    if(key && liveByKey[key]){                            // existing live section
      if(label !== liveByKey[key].label) rename[key] = label;
      order.push(key);
    } else {                                              // a new section (added this plan)
      var k = key || fohKrtSectionKey(label);
      adds.push({ key:k, label:label });
      order.push(k);
    }
  });
  fohKplSecRename = rename; fohKplSecNew = adds; fohKplSecOrder = order;
  fohSchedPlanApplySections();
  fohSchedPlanSaveDraft();
  fohRenderSchedWeek();
  fohKrtCloseModal();
}

// ── Copy / clear a whole week, on the week header ──
var fohKrtWeekClip = null;
function fohKrtWeekCopy(mon){ fohKrtWeekClip = mon; fohKrtRender(); }
function fohKrtWeekCancelCopy(){ fohKrtWeekClip = null; fohKrtRender(); }
function fohKrtWeekTabsHtml(wmon){
  var tab;
  if(!fohKrtWeekClip){ tab = '<button class="krt-wk-btn" onclick="fohKrtWeekCopy(\''+wmon+'\')" title="Copy this whole week">Copy</button>'; }
  else if(fohKrtWeekClip === wmon){ tab = '<span class="krt-wk-copied">Copied</span><button class="krt-wk-btn" onclick="fohKrtWeekCancelCopy()">Cancel</button>'; }
  else { tab = '<button class="krt-wk-btn paste" onclick="fohKrtWeekPaste(\''+wmon+'\')" title="Replace this week with the copied one">Paste here</button>'; }
  tab += '<button class="krt-wk-btn clear" onclick="fohKrtClearWeek(\''+wmon+'\')" title="Clear this week — remove all shifts, keep the names">Clear</button>';
  return tab;
}
function fohKrtWeekPaste(tgtMon){
  if(!fohKrtWeekClip || fohKrtWeekClip === tgtMon) return;
  var srcMon = getMonday(new Date(fohKrtWeekClip + 'T12:00:00'));
  var tMon   = getMonday(new Date(tgtMon        + 'T12:00:00'));
  var srcLabel = srcMon.toLocaleDateString('en-GB',{day:'numeric',month:'short'});
  var tLabel   = tMon.toLocaleDateString('en-GB',{day:'numeric',month:'short'});
  if(!confirm('Paste the week of '+srcLabel+' into the week of '+tLabel+'?\n\nIt replaces that week in your plan. (Nothing goes live until you Bring live.)')) return;
  for(var d=0; d<7; d++){
    var sds = formatDate(addDays(srcMon, d)), tds = formatDate(addDays(tMon, d));
    fohSchedStaff.forEach(function(s){
      var sk = fohSchedRosterKey(s.id, sds), tk = fohSchedRosterKey(s.id, tds);
      var src = fohSchedRoster[sk] || null;   // effective plan for the source week (live + your draft)
      var e = src ? { status:src.status||'working', shift_start:src.shift_start||null, shift_end:src.shift_end||null,
                      shift_start2:src.shift_start2||null, shift_end2:src.shift_end2||null, notes:src.notes||null }
                  : { status:'working', shift_start:null, shift_end:null, shift_start2:null, shift_end2:null, notes:null };
      if(fohSchedPlanSig(e) !== fohSchedPlanSig(fohKplLive[tk] || null)){ fohKplDraft[tk] = e; }
      else if(fohKplDraft[tk]){ delete fohKplDraft[tk]; }
    });
  }
  fohKrtWeekClip = null;
  fohKrtNextLabel = 'paste week of '+srcLabel+' → '+tLabel;
  fohSchedPlanSaveDraft(); fohSchedPlanApplySections(); fohSchedPlanOverlay(); fohKrtRender(); fohSchedPlanUpdateBadge();
}
function fohKrtClearWeek(mon){
  fohKrtCloseActions();
  var m = getMonday(new Date(mon + 'T12:00:00'));
  var mLabel = m.toLocaleDateString('en-GB',{day:'numeric',month:'short'});
  if(!confirm('Clear the whole week of '+mLabel+'?\n\nEvery shift that week is removed — the names stay, but the week is empty. This is in your plan; nothing goes live until Bring live, and you can undo.')) return;
  for(var d=0; d<7; d++){
    var ds = formatDate(addDays(m, d));
    fohSchedStaff.forEach(function(s){
      var k = fohSchedRosterKey(s.id, ds);
      if(fohSchedPlanSig(fohKplLive[k] || null) !== 'EMPTY'){ fohKplDraft[k] = { status:'working', shift_start:null, shift_end:null, shift_start2:null, shift_end2:null, notes:null }; }
      else if(fohKplDraft[k]){ delete fohKplDraft[k]; }
    });
  }
  fohKrtWeekClip = null;
  fohKrtNextLabel = 'clear week '+mLabel;
  fohSchedPlanSaveDraft(); fohSchedPlanApplySections(); fohSchedPlanOverlay(); fohKrtRender(); fohSchedPlanUpdateBadge();
}

// ── "Bring live" — publish dialog with week checkboxes + undo ──
function fohSchedPlanOpenPublish(){
  fohKrtCloseActions();
  if(!fohSchedPlanCountChanges()){ alert('There are no changes to bring live yet.\n\nPlan some shifts first — set times, days off, teams — then press Bring live.'); return; }
  fohKplMode = 'draft';
  fohKplFrom = fohSchedWeekStart;
  fohKplNumWeeks = fohSchedPlanWeeksCount();
  fohKplOpenPublish();
}
async function fohSchedPlanAfterWrite(){
  await loadFohSections();                 // pick up any section add/rename that just went live
  if(fohSchedPlanWeeksCount() > 1){ await fohKrtLoadRange(fohSchedPlanWeeksCount()); } else { await fohLoadSchedData(); }
  fohKplSecLive = FOH_SECTIONS.map(function(s){ return { key:s.key, label:s.label }; });   // new live baseline
  fohKplSecRename = {}; fohKplSecNew = []; fohKplSecOrder = [];   // section draft is now live
  fohSchedPlanSnapshotLive();
  fohSchedPlanApplySections();
  fohSchedPlanOverlay();
  fohSchedPlanCapture();
  fohKrtRender();
  fohSchedPlanUpdateBadge();
}
function fohKplOpenPublish(){
  var host=document.getElementById('foh-kpl-modalhost');
  var wkChecks=''; for(var w=0; w<fohKplNumWeeks; w++){ var ws=addDays(fohKplFrom,w*7),we=addDays(fohKplFrom,w*7+6); wkChecks+='<label style="display:flex;align-items:center;gap:6px;font-size:12px;margin:2px 0"><input type="checkbox" class="foh-kpl-pubwk" value="'+w+'" checked onchange="fohKplPubRecalc()"> W'+(w+1)+' &middot; '+ws.toLocaleDateString('en-GB',{day:'numeric',month:'short'})+' – '+we.toLocaleDateString('en-GB',{day:'numeric',month:'short'})+'</label>'; }
  var snap=fohKplReadSnap();
  var revertBtn = snap ? '<button class="kpl-btn" onclick="fohKplRevert()" style="border-color:#a8342a;color:#a8342a">&#8630; Undo the last send ('+snap.label+')</button>' : '';
  host.innerHTML = '<div class="kpl-ov" onclick="fohKplClosePublish(event)"><div class="kpl-modal" onclick="event.stopPropagation()">'
    + '<h3>&#10003; Put your plan on the real schedule</h3>'
    + '<div style="background:#fff7e6;border:1px solid #f0d98a;border-radius:8px;padding:8px 10px;font-size:12px;color:#7a5a12;margin-bottom:10px">This puts the weeks you tick onto the <b>real schedule</b> — the FOH team and HR will see them. It saves a copy of what was there first, so you can <b>undo</b> right after. Clock-ins are never overwritten.</div>'
    + '<div class="kpl-lbl" style="margin-bottom:2px">Weeks to publish</div>'+wkChecks
    + '<div id="foh-kpl-pub-short" style="margin-top:8px"></div>'
    + '<div id="foh-kpl-pub-status" style="font-size:12px;color:var(--vino-light);margin-top:8px"></div>'
    + '<div style="display:flex;justify-content:space-between;gap:8px;margin-top:14px">'+revertBtn+'<div style="display:flex;gap:8px;margin-left:auto"><button class="kpl-btn" onclick="fohKplClosePublish()">Cancel</button><button class="kpl-btn go" id="foh-kpl-pub-go" onclick="fohKplDoPublish()">Put these weeks on the schedule</button></div></div>'
    + '</div></div>';
  fohKplPubRecalc();
}
function fohKplPubSelectedWeeks(){ var weeks=[]; Array.prototype.forEach.call(document.querySelectorAll('.foh-kpl-pubwk'), function(c){ if(c.checked) weeks.push(parseInt(c.value,10)); }); return weeks; }
function fohKplShortNights(weeks){
  var out=[];
  fohKplSections().forEach(function(sec){
    var people=fohKplStaffInSecAll(sec.key); if(!people.length) return;
    weeks.forEach(function(w){ for(var d=0; d<7; d++){ var ds=fohKplDateISO(w,d); var c=fohKplSecDay(people, ds); var min=fohKplMinFor(sec.key,d>=5); if(c.any>0 && c.work<min) out.push({ds:ds, sec:sec.label, n:c.work, min:min}); } });
  });
  return out;
}
function fohKplPubRecalc(){
  var box=document.getElementById('foh-kpl-pub-short'); if(!box) return;
  var weeks=fohKplPubSelectedWeeks();
  if(!weeks.length){ box.innerHTML=''; return; }
  var shorts=fohKplShortNights(weeks);
  if(!shorts.length){ box.innerHTML='<div style="background:#e9f6ef;border:1px solid #a9d8bf;border-radius:8px;padding:6px 10px;font-size:12px;color:#0f5132">&#10003; Every section meets its minimum on the selected dates.</div>'; return; }
  var show=shorts.slice(0,6).map(function(s){ return '<li>'+s.sec+' — '+new Date(s.ds+'T12:00:00').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'})+': '+s.n+' working (min '+s.min+')</li>'; }).join('');
  var more=shorts.length>6?'<li>…and '+(shorts.length-6)+' more short slots</li>':'';
  box.innerHTML='<div style="background:#fbe4e1;border:1px solid #e6a79f;border-radius:8px;padding:6px 10px;font-size:12px;color:#a8342a"><b>&#9888; '+shorts.length+' short slot'+(shorts.length>1?'s':'')+' in the selected weeks</b> — you can still publish, just so you know:<ul style="margin:4px 0 0;padding-left:18px">'+show+more+'</ul></div>';
}
function fohKplClosePublish(ev){ if(ev && ev.target && !ev.target.classList.contains('kpl-ov')) return; document.getElementById('foh-kpl-modalhost').innerHTML=''; }
function fohKplReadSnap(){ try{ return JSON.parse(localStorage.getItem(FOH_KPL_SNAP_LS)||'null'); }catch(e){ return null; } }
function fohKplRosterRow(id, ds, e){
  return { staff_id:id, work_date:ds, status:e.status,
    shift_start:e.status==='working'?(e.shift_start||null):null, shift_end:e.status==='working'?(e.shift_end||null):null,
    shift_start2:e.status==='working'?(e.shift_start2||null):null, shift_end2:e.status==='working'?(e.shift_end2||null):null,
    station_override:e.status==='working'?(e.station_override||null):null,
    notes:e.notes||null, updated_at:new Date().toISOString() };
}
async function fohKplDoPublish(){
  var weeks=[]; Array.prototype.forEach.call(document.querySelectorAll('.foh-kpl-pubwk'), function(c){ if(c.checked) weeks.push(parseInt(c.value,10)); });
  var secDiff = fohSchedPlanSectionDiff();
  var secRenames = secDiff.renames;
  var newSecs = secDiff.adds.slice();
  var hasSecChanges = secDiff.total > 0;
  if(!weeks.length && !hasSecChanges){ alert('Nothing to bring live yet. Tick a week to publish, or make a change first.'); return; }
  var dates=[]; weeks.forEach(function(w){ for(var d=0; d<7; d++) dates.push(fohKplDateISO(w,d)); });
  var minD = dates.length ? dates.slice().sort()[0] : null;
  var maxD = dates.length ? dates.slice().sort()[dates.length-1] : null;
  var existingIds = fohKplStaff.map(function(s){return s.id;});
  var moves = Object.keys(fohKplDraftSec).filter(function(id){ var s=fohKplStaff.find(function(x){return x.id===id;}); return s && fohKplDraftSec[id]!==s.section; });
  var reorders = Object.keys(fohKplDraftOrd).filter(function(id){ var s=fohKplStaff.find(function(x){return x.id===id;}); return s && fohKplDraftOrd[id]!==s.sort_order; });
  var newPeople = fohKplNewStaff.slice();
  // The publish replaces the whole week range, so write the FULL plan: the draft where
  // a cell was changed, otherwise the untouched live row — unchanged shifts are preserved.
  var payloads=[];
  if(dates.length){ fohKplStaff.forEach(function(s){ dates.forEach(function(ds){
    var k=fohKplKey(s.id,ds), e=fohKplDraft[k];
    if(e && e.status){ payloads.push(fohKplRosterRow(s.id,ds,e)); }
    else { var lv=fohKplLive[k]; if(lv && lv.status){ payloads.push(fohKplRosterRow(s.id,ds,lv)); } }
  }); }); }
  var lbl = weeks.length ? ('W'+(weeks[0]+1)+(weeks.length>1?'–W'+(weeks[weeks.length-1]+1):'')) : 'section changes';
  var extra=[]; if(moves.length) extra.push(moves.length+' moved to a different section'); if(reorders.length) extra.push(reorders.length+' reordered'); if(newPeople.length) extra.push(newPeople.length+' new '+(newPeople.length===1?'person':'people')+' added');
  if(newSecs.length) extra.push(newSecs.length+' new section'+(newSecs.length>1?'s':'')+' ('+newSecs.map(function(s){return s.label;}).join(', ')+')');
  if(secRenames.length) extra.push(secRenames.length+' section'+(secRenames.length>1?'s':'')+' renamed');
  if(secDiff.deletes.length) extra.push(secDiff.deletes.length+' section'+(secDiff.deletes.length>1?'s':'')+' deleted');
  if(secDiff.orderChanged) extra.push('sections reordered');
  var extraTxt = extra.length ? '\n\nAlso going live: '+extra.join(' · ')+'.' : '';
  var rangeTxt = weeks.length ? (' ('+minD+' → '+maxD+')') : '';
  var mainTxt = weeks.length ? (payloads.length+' shift-days for the team will go onto the live schedule — the team and HR will see them.') : 'Your section changes will go onto the live schedule for everyone.';
  if(!confirm('Bring '+lbl+rangeTxt+' live?\n\n'+mainTxt+extraTxt+'\n\nYou can undo this straight after.')) return;
  var goBtn=document.getElementById('foh-kpl-pub-go'); if(goBtn){ goBtn.disabled=true; goBtn.textContent='Publishing…'; }
  var statusEl=document.getElementById('foh-kpl-pub-status');
  var rosterReplaced=false, snapRows=[];
  try{
    // 1) snapshot current live rows in range (for revert)
    if(dates.length){ var snapRes = await fohFetchAllPaged(function(){ return sb.from('foh_roster').select('*').gte('work_date',minD).lte('work_date',maxD).in('staff_id', existingIds).order('id'); }); if(snapRes.error) throw snapRes.error; snapRows = snapRes.data||[]; }
    var priorSections={}; moves.forEach(function(id){ var s=fohKplStaff.find(function(x){return x.id===id;}); priorSections[id]=s?s.section:null; });
    var priorOrders={}; reorders.forEach(function(id){ var s=fohKplStaff.find(function(x){return x.id===id;}); priorOrders[id]=s?s.sort_order:null; });
    // 2) sections FIRST (so people can sit in new ones)
    var secSnapRows=[]; var insertedSecKeys=[];
    if(hasSecChanges){
      var ssnap = await sb.from('foh_sections').select('*'); if(ssnap.error) throw ssnap.error; secSnapRows = ssnap.data||[];
      for(var ns=0; ns<newSecs.length; ns++){ var sc=newSecs[ns];
        var sres=await sb.from('foh_sections').insert({ section_key:sc.key, label:sc.label, sort_order:(secDiff.order.indexOf(sc.key)+1)||999, active:true }); if(sres.error) throw sres.error;
        insertedSecKeys.push(sc.key);
      }
      for(var rn=0; rn<secRenames.length; rn++){ var rk=secRenames[rn]; var rres=await sb.from('foh_sections').update({ label:fohKplSecRename[rk] }).eq('section_key',rk); if(rres.error) throw rres.error; }
      if(secDiff.deletes.length){ var sdd=await sb.from('foh_sections').update({ active:false }).in('section_key', secDiff.deletes); if(sdd.error) throw sdd.error; }
      for(var so=0; so<secDiff.order.length; so++){ var ok=secDiff.order[so]; var sor=await sb.from('foh_sections').update({ sort_order:so+1 }).eq('section_key',ok); if(sor.error) throw sor.error; }
    }
    // 3) insert the brand-new people, so their shifts get a real id
    var insertedIds=[];
    for(var i=0;i<newPeople.length;i++){ var np=newPeople[i];
      var res=await sb.from('foh_staff').insert({ name:np.name, role:np.role||null, section:np.section, active:true, in_schedule:true, sort_order:(fohKplDraftOrd[np.id]!=null?fohKplDraftOrd[np.id]:999) }).select().single();
      if(res.error) throw res.error;
      insertedIds.push(res.data.id);
      dates.forEach(function(ds){ var e=fohKplDraft[fohKplKey(np.id,ds)]; if(e && e.status){ payloads.push(fohKplRosterRow(res.data.id,ds,e)); } });
    }
    // 4) persist the undo snapshot
    localStorage.setItem(FOH_KPL_SNAP_LS, JSON.stringify({ label:lbl, minD:minD, maxD:maxD, staffIds:existingIds, rows:snapRows, priorSections:priorSections, priorOrders:priorOrders, insertedIds:insertedIds, secRows:secSnapRows, insertedSecKeys:insertedSecKeys, at:new Date().toISOString() }));
    // 5) apply section moves + reorders (team-list change)
    for(var m=0;m<moves.length;m++){ var mid=moves[m]; var mr=await sb.from('foh_staff').update({ section:fohKplDraftSec[mid] }).eq('id',mid); if(mr.error) throw mr.error; }
    for(var q=0;q<reorders.length;q++){ var rid=reorders[q]; var rr=await sb.from('foh_staff').update({ sort_order:fohKplDraftOrd[rid] }).eq('id',rid); if(rr.error) throw rr.error; }
    // 6) replace the roster rows in range, then insert the plan
    if(dates.length){
      var del = await fohRosterDelete({ids:existingIds,from:minD,to:maxD},{quiet:true});
      if(del.error) throw del.error;
      rosterReplaced = true;
      if(payloads.length){ var ins = await fohRosterUpsert(payloads, true, {quiet:true}); if(ins.error) throw ins.error; }
    }
    // applied — clear the draft team + section changes so they don't re-apply
    fohKplDraftSec={}; fohKplDraftOrd={}; fohKplNewStaff=[]; fohKplSecRename={}; fohKplSecNew=[]; fohSchedPlanSaveDraft();
    if(statusEl){ statusEl.style.color='#0f766e'; statusEl.textContent='✓ Brought live'+(weeks.length?(' '+payloads.length+' shift-days'):'')+(extra.length?' + '+extra.join(' + '):'')+'. The live schedule is updated'+(weeks.length?(' for '+minD+' → '+maxD):'')+'.'; }
    if(goBtn){ goBtn.textContent='✓ Live'; }
    await fohSchedPlanAfterWrite();
  }catch(err){
    console.error('Publish error', err);
    var putBack='';
    if(rosterReplaced){
      var rb=await fohRosterUpsert(snapRows, true, {quiet:true});
      putBack = (rb && !rb.error) ? ' The live schedule was put back exactly as it was.' : ' WARNING: the live schedule could not be put back and may be incomplete — check these weeks now.';
    }
    fohSchedReportFail('note',null,err,'Bring live'+putBack);
    if(statusEl){ statusEl.style.color='#a8342a'; statusEl.textContent='Could not publish: '+(err.message||err)+putBack; }
    if(goBtn){ goBtn.disabled=false; goBtn.textContent='Put these weeks on the schedule'; }
  }
}
async function fohKplRevert(){
  var snap=fohKplReadSnap(); if(!snap){ alert('Nothing to undo.'); return; }
  var extra=[]; if(snap.priorSections && Object.keys(snap.priorSections).length) extra.push('section moves'); if(snap.priorOrders && Object.keys(snap.priorOrders).length) extra.push('reordering'); if(snap.insertedIds && snap.insertedIds.length) extra.push(snap.insertedIds.length+' added '+(snap.insertedIds.length===1?'person':'people')); if(snap.secRows && snap.secRows.length) extra.push('section changes');
  var rangeTxt = snap.minD ? (' for '+snap.minD+' → '+snap.maxD) : '';
  if(!confirm('Undo the last Bring live ('+snap.label+')?\n\nThe live schedule'+rangeTxt+' goes back to exactly what it was before'+(extra.length?', and '+extra.join(' + ')+' are reversed':'')+'.')) return;
  try{
    if(snap.minD){
      var allIds = (snap.staffIds||[]).concat(snap.insertedIds||[]);
      var del = await fohRosterDelete({ids:allIds,from:snap.minD,to:snap.maxD},{quiet:true});
      if(del.error) throw del.error;
      if(snap.rows && snap.rows.length){ var rows=snap.rows.map(function(r){ return Object.assign({},r); }); var ins=await fohRosterUpsert(rows,true,{quiet:true}); if(ins.error) throw ins.error; }
    }
    var ps = snap.priorSections||{};
    for(var id in ps){ if(ps.hasOwnProperty(id)){ var r=await sb.from('foh_staff').update({ section:ps[id] }).eq('id',id); if(r.error) throw r.error; } }
    var po = snap.priorOrders||{};
    for(var oid in po){ if(po.hasOwnProperty(oid)){ var r2=await sb.from('foh_staff').update({ sort_order:po[oid] }).eq('id',oid); if(r2.error) throw r2.error; } }
    if(snap.secRows && snap.secRows.length){
      var srows = snap.secRows.map(function(r){ return Object.assign({}, r); });
      var sup = await sb.from('foh_sections').upsert(srows,{onConflict:'section_key'}); if(sup.error) throw sup.error;
    }
    if(snap.insertedSecKeys && snap.insertedSecKeys.length){ var sdel=await sb.from('foh_sections').update({ active:false }).in('section_key', snap.insertedSecKeys); if(sdel.error) throw sdel.error; }
    if(snap.insertedIds && snap.insertedIds.length){
      var rd=await fohRosterDelete({ids:snap.insertedIds},{quiet:true}); if(rd.error) throw rd.error;
      var sd=await sb.from('foh_staff').update({ active:false, in_schedule:false }).in('id', snap.insertedIds); if(sd.error) throw sd.error;
    }
    localStorage.removeItem(FOH_KPL_SNAP_LS);
    alert('Done — the live schedule'+(snap.minD?(' for '+snap.minD+' → '+snap.maxD):'')+' is back to how it was before you brought it live.');
    await fohSchedPlanAfterWrite(); fohKplClosePublish();
  }catch(err){ console.error('Revert error', err); alert('Could not undo: '+(err.message||err)); }
}

// ── Open / close / render / nav ──
function fohKplOpen(){
  var sview = document.getElementById('foh-sched-fullscreen'); if(sview) sview.style.display = 'none';
  // Empty the (hidden) live grid while the tool is open — its stale HTML carries the
  // same element ids (add-staff panels/inputs), so getElementById would hit the hidden
  // copy and the tool's own panels would never open. Re-rendered on close.
  var lgrid = document.getElementById('foh-sch-grid-wrap'); if(lgrid) lgrid.innerHTML = '';
  if(!fohSchedWeekStart) fohSchedWeekStart = getMonday(new Date());
  var el = document.getElementById('foh-kpl-full');
  if(!el){
    el = document.createElement('div');
    el.id = 'foh-kpl-full';
    el.style.cssText = 'position:fixed;inset:0;z-index:4000;display:flex;flex-direction:column;background:var(--cream);overflow:hidden';
    el.innerHTML = FOH_KRT_SHELL();
    document.body.appendChild(el);
    document.addEventListener('click', function(e){ var m=document.getElementById('foh-krt-actmenu'); if(m&&m.classList.contains('open')&&!(e.target.closest&&e.target.closest('.krt-act-wrap'))) m.classList.remove('open'); });
  } else { el.style.display='flex'; }
  document.getElementById('foh-krt-grid').innerHTML = '<div style="padding:40px;text-align:center;color:var(--vino-light);font-style:italic">Loading the schedule…</div>';
  fohKrtRender();
  loadFohShiftPresets();
  loadFohSections().then(fohLoadSchedData).then(function(){ fohSchedPlanEnter(); fohKrtRender(); });
}
function fohKrtWeekLabel(){
  var e = addDays(fohSchedWeekStart,6);
  return fohSchedWeekStart.toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'}) + ' – ' + e.toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',year:'numeric'});
}
function fohKrtRender(){
  var lbl = document.getElementById('foh-krt-weeklabel'); if(lbl) lbl.textContent = fohKrtWeekLabel();
  var s1=document.getElementById('foh-krt-seg-1'), sn=document.getElementById('foh-krt-seg-n');
  if(s1&&sn){ s1.classList.toggle('on', fohKrtWeeks===1); sn.classList.toggle('on', fohKrtWeeks>1); }
  var step=document.getElementById('foh-krt-stepper'); if(step) step.style.display = fohKrtWeeks>1 ? 'inline-flex' : 'none';
  var wrap = document.getElementById('foh-krt-grid'); if(!wrap) return;
  if(fohKrtWeeks===1){
    var ws1=fohSchedWeekStart, we1=addDays(ws1,6);
    var lbl1='Week of '+ws1.toLocaleDateString('en-GB',{day:'numeric',month:'short'})+' &ndash; '+we1.toLocaleDateString('en-GB',{day:'numeric',month:'short'});
    var bar='<div class="krt-oneweek-bar"><span>'+lbl1+'</span><span class="krt-wk-actions">'+fohKrtWeekTabsHtml(formatDate(ws1))+'</span></div>';
    wrap.innerHTML = bar + fohSchedWeekTableHtml(fohSchedWeekStart, {moveCol:true, showEmpty:true});   // the exact same grid, with the week bar on top
    return;
  }
  wrap.innerHTML = fohSchedMultiWeekTableHtml(fohSchedWeekStart, fohKrtWeeks);
}
function fohKrtBusy(){ document.getElementById('foh-krt-grid').innerHTML='<div style="padding:36px;text-align:center;color:var(--vino-light);font-style:italic">Loading…</div>'; }
function fohKrtLoad(){ return fohKrtWeeks>1 ? fohKrtLoadRange(fohKrtWeeks) : fohLoadSchedData(); }
// The server caps every read at 1,000 rows whatever .limit() asks for; a multi-week roster is ~290 rows a week,
// so a 4-week look back was silently cut short. Pages of 1,000 until a short page; makeQuery must carry a unique .order().
async function fohFetchAllPaged(makeQuery){
  var out=[], from=0, PAGE=1000;
  for(;;){
    var res=await makeQuery().range(from, from+PAGE-1);
    if(res && res.error) return { data:out, error:res.error };
    var batch=(res && res.data) || [];
    out=out.concat(batch);
    if(batch.length<PAGE) break;
    from+=PAGE;
  }
  return { data:out, error:null };
}
async function fohKrtLoadRange(numWeeks){
  var from = formatDate(addDays(fohSchedWeekStart,-7));
  var to   = formatDate(addDays(fohSchedWeekStart, numWeeks*7+6));
  var res = await Promise.all([
    // Same as fohLoadSchedData -- active is applied below, against the roster.
    sb.from('foh_staff').select('*').order('sort_order'),
    fohFetchAllPaged(function(){ return sb.from('foh_roster').select('*').gte('work_date',from).lte('work_date',to).order('id'); }),
    sb.from('foh_events').select('*').gte('event_date',from).lte('event_date',to).limit(3000)
  ]);
  // Same required-read guard as fohLoadSchedData — a failed fetch must not render
  // as a silent empty multi-week schedule (indistinguishable from "nobody's scheduled").
  if(res[0].error || res[1].error){
    console.error('Schedule range load error:', res[0].error || res[1].error);
    toast('Could not load the schedule — showing the last loaded data.', true);
    return;
  }
  // ⚠ Deactivating someone used to erase them from every week they had ALREADY
  // worked. foh_roster rows are never deleted when a person leaves, but the grid
  // filtered staff on `active` alone, so a finished week rendered short — 30 of 31
  // rows every day of 24–30 Aug 2026, Iliaz Ismailov's five 16:00–02:00 shifts
  // simply absent — and the "Total hours" footer, which sums this same array, was
  // quietly short by them. No row, no marker, no message. Seven former staff hold
  // 83 working shifts in the last 45 days. (Francesco, 2 Sep 2026)
  //
  // Keep anyone who is active OR who holds a roster row in the window being drawn.
  // Nobody new appears in a future week: a leaver with no rows there is still gone.
  var fohRostered = {};
  (res[1].data || []).forEach(function(r){ fohRostered[r.staff_id] = 1; });
  fohSchedStaff = (res[0].data || []).filter(function(s){
    return s.in_schedule!==false && (s.active !== false || fohRostered[s.id]);
  });
  fohSchedRoster = {}; (res[1].data||[]).forEach(function(r){ fohSchedRoster[fohSchedRosterKey(r.staff_id, String(r.work_date).slice(0,10))]=r; });
  fohSchedEvents = {}; if(res[2] && !res[2].error){ (res[2].data||[]).forEach(function(e){ var d=String(e.event_date).slice(0,10); (fohSchedEvents[d]=fohSchedEvents[d]||[]).push({slot:e.slot||1,name:e.name}); }); }
}
function fohKrtAfterLoad(){ if(fohSchedPlanMode) fohSchedPlanReseedFromLive(); fohKrtRender(); fohSchedPlanUpdateBadge(); }
function fohKrtSetWeeks(n){ n=parseInt(n,10)||1; fohKrtWeeks=n; if(n>1) fohKrtSpanN=n; fohKrtBusy(); fohKrtLoad().then(fohKrtAfterLoad); }
function fohKrtShift(n){ fohSchedWeekStart = addDays(fohSchedWeekStart, n*7); fohKrtBusy(); fohKrtLoad().then(fohKrtAfterLoad); }
function fohKrtToday(){ fohSchedWeekStart = getMonday(new Date()); fohKrtBusy(); fohKrtLoad().then(fohKrtAfterLoad); }

// Read-only coverage check — flags any section with people that has NOBODY on duty
// on a day the restaurant is otherwise open. A fully-closed day is skipped.
function fohKrtCoverage(){
  var weeks = fohKrtWeeks<1?1:fohKrtWeeks;
  var holes=[];
  var isWorking=function(sid, ds){ var r=fohSchedRoster[fohSchedRosterKey(sid,ds)]; return r && r.status==='working' && r.shift_start && r.shift_end; };
  for(var w=0; w<weeks; w++){
    for(var d=0; d<7; d++){
      var day=addDays(fohSchedWeekStart, w*7+d), ds=formatDate(day);
      var venueOpen=fohSchedStaff.some(function(s){ return isWorking(s.id, ds); });
      if(!venueOpen) continue;   // closed day — no point flagging every section
      FOH_SECTIONS.forEach(function(sec){
        var people=fohSchedStaff.filter(function(s){ return s.section===sec.key; });
        var working=people.filter(function(s){ return isWorking(s.id, ds); });
        if(people.length && working.length===0) holes.push({sec:sec.label, day:day});
      });
    }
  }
  function dfmt(dt){ return dt.toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'}); }
  var body = !holes.length
    ? '<div style="background:#eef3ec;border:1px solid #a9d8bf;border-radius:8px;padding:10px 12px;color:#0f5132">Every section has someone on duty every day.</div>'
    : '<div class="kpl-lbl" style="margin-bottom:5px">Sections with nobody on duty</div><ul style="margin:0;padding-left:18px;font-size:13px;color:#a8342a">'
        + holes.slice(0,14).map(function(h){ return '<li>'+h.sec+' — '+dfmt(h.day)+'</li>'; }).join('')
        + (holes.length>14?'<li>…and '+(holes.length-14)+' more</li>':'') + '</ul>';
  document.getElementById('foh-kpl-modalhost').innerHTML =
    '<div class="kpl-ov" onclick="fohKrtCloseModal(event)"><div class="kpl-modal" onclick="event.stopPropagation()">'
    + '<h3>Coverage — '+(weeks===1?'this week':weeks+' weeks')+'</h3>'
    + '<div style="font-size:12px;color:var(--vino-light);margin-bottom:12px">A quick read of the weeks on screen. Nothing changes — this just points out gaps.</div>'
    + body
    + '<div style="display:flex;justify-content:flex-end;margin-top:14px"><button class="kpl-btn primary" onclick="fohKrtCloseModal()">Close</button></div>'
    + '</div></div>';
}
function fohKrtCloseModal(ev){ if(ev && ev.target && !ev.target.classList.contains('kpl-ov')) return; document.getElementById('foh-kpl-modalhost').innerHTML=''; }

// ── One-tap planning helpers (into the draft while planning; confirm-gated) ──
function fohKrtWeekDates(weekStart){ var a=[]; for(var d=0;d<7;d++) a.push(formatDate(addDays(weekStart,d))); return a; }
function fohKrtSectionPeople(secKey){ return fohSchedStaff.filter(function(s){ return s.section===secKey; })
  .sort(function(a,b){ return ((a.sort_order==null?9999:a.sort_order)-(b.sort_order==null?9999:b.sort_order)) || (a.name||'').localeCompare(b.name||''); }); }
function fohKrtRosterPayload(sid, ds, status, s1, e1, s2, e2){
  var working = status==='working';
  return { staff_id:sid, work_date:ds, status:status,
    shift_start:working?(s1||null):null, shift_end:working?(e1||null):null,
    shift_start2:working?(s2||null):null, shift_end2:working?(e2||null):null,
    updated_at:new Date().toISOString() };
}
// Pure builders (no writes) — easy to reason about and to check.
function fohKrtBuildFillTeams(weekStart){
  var dates=fohKrtWeekDates(weekStart), payloads=[];
  FOH_SECTIONS.forEach(function(sec){
    fohKrtSectionPeople(sec.key).forEach(function(s, idx){
      dates.forEach(function(ds){
        if(idx===0) payloads.push(fohKrtRosterPayload(s.id, ds, 'working','11:00','16:00','18:00','01:00'));  // double: lunch + dinner
        else        payloads.push(fohKrtRosterPayload(s.id, ds, 'working','17:00','01:00', null, null));       // dinner
      });
    });
  });
  return payloads;
}
// TOP UP each person to 2 days off — only genuine days off count toward the 2
// (annual leave / PH are separate). New days off land on quiet days, never Thu–Sat.
var FOH_KRT_DAYSOFF_TARGET = 2;
function fohKrtBuildDaysOff(weekStart){
  var dates=fohKrtWeekDates(weekStart), payloads=[];
  var DAYOFF=['off','wo'];
  var quiet=[0,1,2,6];                       // Mon, Tue, Wed, Sun — never Thu(3)/Fri(4)/Sat(5)
  var gi=0;
  FOH_SECTIONS.forEach(function(sec){
    fohKrtSectionPeople(sec.key).forEach(function(s){
      var statusOn=function(di){ var r=fohSchedRoster[fohSchedRosterKey(s.id,dates[di])]; return (r&&r.status)||'working'; };
      var have=0; for(var d=0; d<7; d++){ if(DAYOFF.indexOf(statusOn(d))>=0) have++; }
      var need=FOH_KRT_DAYSOFF_TARGET - have;
      if(need<=0){ gi++; return; }
      var eligible=quiet.filter(function(di){ return statusOn(di)==='working'; });
      var start=gi % (eligible.length||1);
      for(var k=0; k<eligible.length && need>0; k++){ payloads.push(fohKrtRosterPayload(s.id, dates[eligible[(start+k)%eligible.length]], 'off')); need--; }
      gi++;
    });
  });
  return payloads;
}
// One full week off (Holiday) per person, spread section by section across the weeks
// on screen — no single week overloaded, no section gutted.
function fohKrtBuildWeekOff(){
  var payloads=[];
  var groups=[], known={};
  FOH_SECTIONS.forEach(function(sec){ known[sec.key]=1; groups.push(fohKrtSectionPeople(sec.key)); });
  var others=fohSchedStaff.filter(function(s){ return !known[s.section]; })
    .sort(function(a,b){ return ((a.sort_order==null?9999:a.sort_order)-(b.sort_order==null?9999:b.sort_order)); });
  if(others.length) groups.push(others);
  groups.forEach(function(people, si){
    people.forEach(function(s, j){
      var wk=(j + si) % fohKrtWeeks;
      var ws=addDays(fohSchedWeekStart, wk*7);
      fohKrtWeekDates(ws).forEach(function(ds){ payloads.push(fohKrtRosterPayload(s.id, ds, 'al')); });
    });
  });
  return payloads;
}
async function fohKrtWriteRoster(payloads){
  if(!payloads.length) return 0;
  payloads.forEach(function(p){ var k=fohSchedRosterKey(p.staff_id,p.work_date); fohSchedRoster[k]=Object.assign({}, fohSchedRoster[k]||{}, p); });
  if(fohSchedPlanMode){ fohSchedPlanCapture(); fohKrtRender(); return payloads.length; }   // planning: into the draft, not the live DB
  fohKrtRender();
  if(!FOH_DEV_READ_ONLY){
    var res = await fohRosterUpsert(payloads);
    if(res.error){ try{ await fohLoadSchedData(); fohRenderSchedView(); }catch(e){} return -1; }
  }
  return payloads.length;
}
async function fohKrtFillTeams(){
  fohKrtCloseActions();
  if(!fohSchedStaff.length) return;
  if(!confirm('Set lunch & dinner teams for '+fohKrtWeekLabel()+'?\n\nThis REPLACES everyone’s shifts that week — 1 person per section on the double (11:00–16:00 / 18:00–01:00), the rest on dinner (17:00–01:00), for '+fohSchedStaff.length+' people. Set days off afterwards with “Give everyone their days off”.')) return;
  await fohKrtWriteRoster(fohKrtBuildFillTeams(fohSchedWeekStart));
}
async function fohKrtGiveDaysOff(){
  fohKrtCloseActions();
  if(!fohSchedStaff.length) return;
  var payloads = fohKrtBuildDaysOff(fohSchedWeekStart);
  if(!payloads.length){ alert('Everyone already has their 2 days off in '+fohKrtWeekLabel()+' — nothing to add.'); return; }
  if(!confirm('Top everyone up to 2 days off in '+fohKrtWeekLabel()+'?\n\nOnly real days off count toward the 2 — annual leave and public holidays are left as they are. Anyone already on 2 gets nothing more. New days off land on the quiet days, never Thu–Sat. This adds '+payloads.length+' day(s) off across the team.')) return;
  await fohKrtWriteRoster(payloads);
}
async function fohKrtGiveWeekOff(){
  fohKrtCloseActions();
  if(fohKrtWeeks<2){ alert('Switch to “Several weeks” first — then everyone gets a staggered week off spread across those weeks.'); return; }
  if(!fohSchedStaff.length) return;
  if(!confirm('Give everyone a staggered week off across the '+fohKrtWeeks+' weeks on screen?\n\nEach person gets one full week marked as Annual leave, spread section by section so no section is left short in the same week. This replaces those days for '+fohSchedStaff.length+' people.')) return;
  await fohKrtWriteRoster(fohKrtBuildWeekOff());
}
function fohKrtToggleActions(ev){
  if(ev) ev.stopPropagation();
  var m=document.getElementById('foh-krt-actmenu'); if(!m) return;
  m.classList.toggle('open');
  if(m.classList.contains('open')){
    m.style.left=''; m.style.right='0';
    var r=m.getBoundingClientRect();
    if(r.left < 8){
      var wrap=m.parentElement.getBoundingClientRect();
      m.style.right='auto';
      m.style.left=(8 - wrap.left)+'px';
    }
  }
}
function fohKrtCloseActions(){ var m=document.getElementById('foh-krt-actmenu'); if(m) m.classList.remove('open'); }
function fohKrtClose(){
  fohSchedPlanMode = false;                 // back to live editing on the real schedule
  fohSchedPlanRestoreLiveSections();        // drop any draft section add/rename from the live list
  fohKrtUndoStack = []; fohKrtUndoBase = null; if(typeof fohKrtRenderUndoBtn==='function') fohKrtRenderUndoBtn();   // drop draft undo history + hide button
  var el=document.getElementById('foh-kpl-full'); if(el) el.style.display='none';
  var sview=document.getElementById('foh-sched-fullscreen'); if(sview) sview.style.display='flex';
  // Reload the untouched live data so the real schedule never shows the draft.
  if(fohSchedWeekStart) fohLoadSchedData().then(fohRenderSchedView);
  else fohRenderSchedView();
}
function FOH_KRT_SHELL(){
  return `
  <style>
  #foh-kpl-full *{box-sizing:border-box}
  #foh-kpl-full{font-family:var(--font-sans)}
  #foh-kpl-full .krt-top{background:var(--vino);color:#f6ece0;display:flex;align-items:center;gap:16px;padding:11px 18px;flex-shrink:0;border-bottom:3px solid var(--sabbia);flex-wrap:wrap}
  #foh-kpl-full .krt-back{background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.3);color:#f6ece0;padding:6px 12px;border-radius:7px;cursor:pointer;font-size:11px;letter-spacing:1px;text-transform:uppercase}
  #foh-kpl-full .krt-brand{display:flex;flex-direction:column;line-height:1.05}
  #foh-kpl-full .krt-brand .n{font-family:var(--font-serif);font-size:20px;letter-spacing:2px}
  #foh-kpl-full .krt-brand .s{font-size:10px;letter-spacing:3px;text-transform:uppercase;color:#d9c3ad;margin-top:2px}
  #foh-kpl-full .krt-nav{display:flex;align-items:center;gap:8px}
  #foh-kpl-full .krt-nav button{background:transparent;border:1px solid rgba(255,255,255,.28);color:#f6ece0;width:30px;height:30px;border-radius:7px;cursor:pointer;font-size:15px;line-height:1}
  #foh-kpl-full .krt-nav button:hover{background:rgba(255,255,255,.12)}
  #foh-kpl-full .krt-nav .today{width:auto;padding:0 10px;font-size:11px}
  #foh-kpl-full .krt-lbl{font-family:var(--font-serif);font-size:15px;min-width:220px;text-align:center}
  #foh-kpl-full .krt-seg{display:inline-flex;background:rgba(0,0,0,.16);border-radius:9px;padding:3px}
  #foh-kpl-full .krt-seg button{background:transparent;border:0;color:#e7d3bf;padding:6px 13px;border-radius:7px;cursor:pointer;font-size:12.5px}
  #foh-kpl-full .krt-seg button.on{background:var(--sabbia);color:var(--vino);font-weight:600}
  #foh-kpl-full .krt-stepper{display:none;align-items:center;gap:6px;color:#e7d3bf;font-size:12px}
  #foh-kpl-full .krt-stepper select{font-size:12.5px;padding:5px 7px;border:1px solid rgba(255,255,255,.3);border-radius:7px;color:var(--vino);background:var(--sabbia)}
  #foh-kpl-full .krt-act-wrap{position:relative}
  #foh-kpl-full .krt-act-btn{background:var(--sabbia);color:var(--vino);border:0;border-radius:8px;padding:8px 15px;font-size:13.5px;font-weight:600;cursor:pointer}
  #foh-kpl-full .krt-changed-chip{margin-left:auto;display:inline-flex;align-items:center;gap:7px;background:rgba(0,0,0,.16);color:#f6ece0;font-size:11.5px;padding:6px 11px;border-radius:20px;white-space:nowrap}
  #foh-kpl-full .krt-changed-chip::before{content:'';width:8px;height:8px;border-radius:50%;background:var(--gold)}
  #foh-kpl-full .krt-bring{background:var(--gold);color:#2a1a10;border:0;border-radius:8px;padding:9px 17px;font-size:13.5px;font-weight:700;cursor:pointer;letter-spacing:.3px}
  #foh-kpl-full .krt-undo{background:#fff;color:var(--vino);border:1.5px solid #fff;border-radius:8px;padding:8px 14px;font-size:13.5px;font-weight:700;cursor:pointer;white-space:nowrap}
  #foh-kpl-full .krt-undo:disabled{background:rgba(255,255,255,.5);color:rgba(65,2,7,.45);border-color:rgba(255,255,255,.55);cursor:default}
  #foh-kpl-full .krt-bring:hover{filter:brightness(1.06)}
  .sch-cell-unsaved{outline:3px solid #8f1d12!important;outline-offset:-3px;background:#fbe9e7!important}
  #foh-kpl-full .sch-plan-changed{position:relative}
  #foh-kpl-full .sch-plan-changed .sch-shift{box-shadow:0 0 0 2px var(--gold)}
  #foh-kpl-full .sch-plan-changed::after{content:'';position:absolute;top:3px;right:3px;width:9px;height:9px;background:var(--gold);border-radius:50%;border:2px solid var(--cream);z-index:2}
  #foh-kpl-full .sch-plan-newbadge{font-size:9px;background:var(--vino);color:#f6ece0;padding:1px 6px;border-radius:10px;margin-left:6px;vertical-align:middle;letter-spacing:.5px}
  #foh-kpl-full .sch-multi thead th{position:static}
  #foh-kpl-full .sch-multi thead th.sch-th-name{position:sticky;left:0;z-index:6;min-width:190px}
  #foh-kpl-full .sch-multi td.sch-td-name{position:sticky;left:0;z-index:3;min-width:190px;max-width:190px;background:var(--sabbia-light)}
  #foh-kpl-full .sch-multi .sch-events-label{z-index:3}
  #foh-kpl-full .sch-multi .sch-td-namemulti{display:flex;align-items:center;gap:3px}
  #foh-kpl-full .sch-multi .sch-multi-info{display:flex;flex-direction:column;line-height:1.15;min-width:0;overflow:hidden}
  #foh-kpl-full .sch-multi .sch-multi-nm{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  #foh-kpl-full .sch-multi .sch-multi-role{font-size:10px;color:var(--vino-light);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:400}
  #foh-kpl-full .sch-multi .sch-weekgroup{background:var(--vino);color:var(--cream);font-family:var(--font-serif);font-size:13px;letter-spacing:.4px;border-left:3px solid var(--sabbia)}
  #foh-kpl-full .sch-multi .sch-weekstart{border-left:3px solid var(--vino-light)}
  /* Wide grids centre cell text — on a full-width band that pushes the label off-screen.
     Left-align section bands + add-staff rows in the tool, and pin them to the visible
     edge in the several-weeks grid so they stay readable while scrolling across weeks. */
  #foh-kpl-full .sch-grid tr.sch-station-hdr td{text-align:left}
  #foh-kpl-full .sch-grid .sch-add-row td{text-align:left}
  #foh-kpl-full .sch-multi tr.sch-station-hdr .krt-secband{position:sticky;left:12px;display:inline-block}
  #foh-kpl-full .sch-multi .sch-add-row .sch-add-staff-btn{position:sticky;left:12px}
  #foh-kpl-full .sch-multi .sch-add-row .sch-add-staff-panel.show{position:sticky;left:12px;width:max-content;max-width:calc(100vw - 40px)}
  #foh-kpl-full .krt-sec-row{display:flex;align-items:center;gap:8px;margin:6px 0}
  #foh-kpl-full .krt-sec-row .krt-sec-inp{flex:1;font-size:14px;padding:8px 10px;border:1px solid rgba(74,21,32,.25);border-radius:8px;background:var(--cream);color:var(--ink);font-family:var(--font-sans)}
  #foh-kpl-full .krt-sec-tag{font-size:10px;background:var(--gold);color:#2a1a10;padding:2px 7px;border-radius:10px;font-weight:700;letter-spacing:.5px}
  #foh-kpl-full .krt-sec-move{display:inline-flex;flex-direction:column;line-height:.7}
  #foh-kpl-full .krt-sec-move button{background:transparent;border:0;color:var(--vino-light);cursor:pointer;font-size:11px;padding:1px 3px;border-radius:3px}
  #foh-kpl-full .krt-sec-move button:hover{color:#fff;background:var(--vino)}
  #foh-kpl-full .krt-sec-del{background:transparent;border:1px solid rgba(74,21,32,.2);color:var(--vino);cursor:pointer;font-size:16px;line-height:1;width:30px;height:32px;border-radius:8px;flex-shrink:0}
  #foh-kpl-full .krt-sec-del:hover{background:#7f1d1d;color:#fff;border-color:#7f1d1d}
  #foh-kpl-full .krt-oneweek-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;background:var(--vino);color:#f6ece0;font-family:var(--font-serif);font-size:15px;padding:8px 14px;border-radius:10px 10px 0 0;margin-bottom:0}
  #foh-kpl-full .krt-wk-hd{display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap}
  #foh-kpl-full .krt-wk-actions{display:inline-flex;align-items:center;gap:6px}
  #foh-kpl-full .krt-wk-btn{background:var(--sabbia);color:var(--vino);border:0;border-radius:6px;padding:3px 11px;font-size:11px;font-weight:600;cursor:pointer;font-family:var(--font-sans);text-transform:none;letter-spacing:0}
  #foh-kpl-full .krt-wk-btn:hover{filter:brightness(1.05)}
  #foh-kpl-full .krt-wk-btn.paste{background:var(--gold);color:#2a1a10}
  #foh-kpl-full .krt-wk-btn.clear{background:transparent;color:var(--sabbia);border:1px solid rgba(255,255,255,.4)}
  #foh-kpl-full .krt-wk-btn.clear:hover{background:#7f1d1d;color:#fff;border-color:#7f1d1d;filter:none}
  #foh-kpl-full .krt-wk-copied{font-size:11px;color:var(--sabbia);font-style:italic;text-transform:none;letter-spacing:0}
  #foh-kpl-full .krt-act-menu{position:absolute;right:0;top:calc(100% + 8px);width:250px;max-width:calc(100vw - 24px);background:var(--cream);border:1px solid var(--sabbia-dark);border-radius:12px;box-shadow:0 14px 40px rgba(74,21,32,.22);padding:8px;z-index:4300;display:none}
  #foh-kpl-full .krt-act-menu.open{display:block}
  #foh-kpl-full .krt-act-menu .grp{font-family:var(--font-serif);font-size:12px;letter-spacing:1.4px;text-transform:uppercase;color:var(--vino);padding:9px 12px 5px}
  #foh-kpl-full .krt-act-menu .item{padding:9px 12px;border-radius:8px;font-size:13.5px;color:var(--ink);cursor:pointer}
  #foh-kpl-full .krt-act-menu .item:hover{background:var(--sabbia-light)}
  #foh-kpl-full .krt-hint{font-size:12px;color:var(--vino-light);padding:9px 18px 0}
  #foh-kpl-full .krt-grid-wrap{flex:1;overflow:auto;-webkit-overflow-scrolling:touch;padding:12px 16px 30px}
  #foh-kpl-full .kpl-ov{position:fixed;inset:0;z-index:4400;background:rgba(30,10,10,.42);display:flex;align-items:center;justify-content:center;padding:16px}
  #foh-kpl-full .kpl-modal{background:var(--cream);border-radius:14px;max-width:520px;width:100%;max-height:88vh;overflow:auto;padding:20px;box-shadow:0 18px 50px rgba(0,0,0,.35)}
  #foh-kpl-full .kpl-modal h3{margin:0 0 10px;font-family:var(--font-serif);color:var(--vino);font-size:19px}
  #foh-kpl-full .kpl-btn{border:1px solid rgba(74,21,32,.28);background:var(--cream);color:var(--vino);border-radius:7px;padding:7px 13px;font-size:12.5px;cursor:pointer;font-weight:600}
  #foh-kpl-full .kpl-btn.primary{background:var(--vino);color:#fff;border-color:var(--vino)}
  #foh-kpl-full .kpl-btn.go{background:var(--gold);color:#2a1a10;border-color:var(--gold);font-weight:700}
  #foh-kpl-full .kpl-lbl{font-size:10px;letter-spacing:.5px;text-transform:uppercase;color:var(--vino-light)}
  #foh-kpl-full input[type=time],#foh-kpl-full input[type=text],#foh-kpl-full input[type=number]{font-family:var(--font-sans);font-size:14px;padding:8px 9px;border:1px solid rgba(74,21,32,.25);border-radius:8px;background:var(--cream);color:var(--ink)}
  </style>
  <div class="krt-top">
    <button class="krt-back" onclick="fohKrtClose()">&#8592; Schedule</button>
    <div class="krt-brand"><span class="n">ROBERTO'S</span><span class="s">FOH Roster &mdash; Planning</span></div>
    <div class="krt-nav">
      <button onclick="fohKrtShift(-1)" title="Previous week">&#8249;</button>
      <span class="krt-lbl" id="foh-krt-weeklabel"></span>
      <button onclick="fohKrtShift(1)" title="Next week">&#8250;</button>
      <button class="today" onclick="fohKrtToday()">This week</button>
    </div>
    <div class="krt-seg">
      <button id="foh-krt-seg-1" class="on" onclick="fohKrtSetWeeks(1)">One week</button>
      <button id="foh-krt-seg-n" onclick="fohKrtSetWeeks(fohKrtSpanN)">Several weeks</button>
    </div>
    <span class="krt-stepper" id="foh-krt-stepper">weeks&nbsp;<select onchange="fohKrtSetWeeks(this.value)"><option value="2">2</option><option value="3">3</option><option value="4" selected>4</option><option value="6">6</option></select></span>
    <span class="krt-changed-chip" id="foh-krt-changecount">No changes yet</span>
    <button class="krt-undo" id="foh-krt-undo-btn" onclick="fohKrtUndoLast()" disabled title="Nothing to undo yet">&#8630; Undo</button>
    <button class="krt-bring" id="foh-krt-bringlive" onclick="fohSchedPlanOpenPublish()" title="Put the week(s) you pick onto the real schedule the team sees">Bring live</button>
    <div class="krt-act-wrap">
      <button class="krt-act-btn" onclick="fohKrtToggleActions(event)">Actions &#9660;</button>
      <div class="krt-act-menu" id="foh-krt-actmenu">
        <div class="grp">Build</div>
        <div class="item" onclick="fohKrtFillTeams()">Fill lunch &amp; dinner teams</div>
        <div class="item" onclick="fohKrtGiveDaysOff()">Give everyone their days off</div>
        <div class="item" onclick="fohKrtGiveWeekOff()">Give everyone a week off</div>
        <div class="grp">Check</div>
        <div class="item" onclick="fohKrtCoverage();fohKrtCloseActions()">Coverage check</div>
        <div class="item" onclick="fohKplOpenCalc();fohKrtCloseActions()">How many people do I need?</div>
        <div class="grp">Sections</div>
        <div class="item" onclick="fohKrtOpenSections()">Add, rename or delete a section</div>
      </div>
    </div>
  </div>
  <div class="krt-hint">You're planning &mdash; the live schedule is untouched. Change anything you like (tap a day, <b>+ Add staff</b>, <b>&#8596; Move</b>, the arrows to plan weeks ahead). Nothing reaches the team until you press <b>Bring live</b>. Gold marks a change that isn't live yet.</div>
  <div class="krt-grid-wrap"><div id="foh-krt-grid"></div><div id="foh-kpl-modalhost"></div></div>`;
}

// ── "How many people do I need?" — pure math, no DB ──
function fohKplOpenCalc(){
  var secN=FOH_SECTIONS.length;
  var host=document.getElementById('foh-kpl-modalhost');
  function num(lbl,id,val,hint){ return '<div style="display:flex;align-items:center;gap:8px;margin:5px 0"><span class="kpl-lbl" style="width:210px">'+lbl+'</span><input type="number" min="0" id="'+id+'" value="'+val+'" style="width:70px">'+(hint?'<span style="font-size:11px;color:var(--vino-light)">'+hint+'</span>':'')+'</div>'; }
  host.innerHTML='<div class="kpl-ov" onclick="fohKplCloseCalc(event)"><div class="kpl-modal" onclick="event.stopPropagation()">'
    + '<h3>How many people do we need?</h3>'
    + '<div style="font-size:12px;color:var(--vino-light);margin-bottom:10px">A quick estimate for an operating plan (e.g. open 7 days, lunch &amp; dinner, everyone gets days off). Change the numbers to match what you want.</div>'
    + num('Open days per week','foh-kc-days','7','')
    + num('Services per day','foh-kc-serv','2','lunch + dinner = 2')
    + num('People needed per section, each service','foh-kc-min','1','')
    + num('Days off per person, per week','foh-kc-off','2','')
    + num('How many sections','foh-kc-sec',String(secN),'')
    + '<div style="display:flex;align-items:center;gap:8px;margin:8px 0"><input type="checkbox" id="foh-kc-double" style="width:16px;height:16px"><span style="font-size:12px">One person can cover <b>both</b> lunch &amp; dinner the same day (double shift)</span></div>'
    + '<div style="display:flex;justify-content:flex-end;gap:8px;margin:6px 0"><button class="kpl-btn primary" onclick="fohKplRunCalc()">Calculate</button></div>'
    + '<div id="foh-kc-result" style="margin-top:8px"></div>'
    + '<div style="display:flex;justify-content:flex-end;margin-top:12px"><button class="kpl-btn" onclick="fohKplCloseCalc()">Close</button></div>'
    + '</div></div>';
  fohKplRunCalc();
}
function fohKplCloseCalc(ev){ if(ev&&ev.target&&!ev.target.classList.contains('kpl-ov'))return; document.getElementById('foh-kpl-modalhost').innerHTML=''; }
function fohKplRunCalc(){
  var days=Math.max(1,parseInt(fohKplV('foh-kc-days'),10)||7), serv=Math.max(1,parseInt(fohKplV('foh-kc-serv'),10)||2), min=Math.max(1,parseInt(fohKplV('foh-kc-min'),10)||1), off=Math.min(6,Math.max(0,parseInt(fohKplV('foh-kc-off'),10)||2)), sec=Math.max(1,parseInt(fohKplV('foh-kc-sec'),10)||1);
  var dbl=document.getElementById('foh-kc-double') && document.getElementById('foh-kc-double').checked;
  var workDays=Math.max(1, 7-off);
  var shiftsPerSection = days*serv*min;
  var perPerson = workDays*(dbl?serv:1);
  var perSection = Math.ceil(shiftsPerSection/perPerson);
  var total = perSection*sec;
  var have = fohSchedStaff.length;
  var gap = total-have;
  var box=document.getElementById('foh-kc-result'); if(!box) return;
  box.innerHTML='<div style="background:#eef3ec;border:1px solid #a9d8bf;border-radius:8px;padding:10px 12px">'
    + '<div style="font-size:15px;color:#0f5132;font-weight:700">≈ '+perSection+' people per section &times; '+sec+' sections = '+total+' people</div>'
    + '<div style="font-size:12px;color:#356;margin-top:6px">Each person works '+workDays+' days/week and covers '+(dbl?'both services':'one service')+' a day. To open '+days+' days with '+min+' per section per service, that’s '+shiftsPerSection+' service-slots each week per section.</div>'
    + '<div style="font-size:12px;margin-top:6px;color:'+(gap>0?'#a8342a':'#0f5132')+'">You have '+have+' people now — '+(gap>0?('you’d need about '+gap+' more.'):(gap===0?'that’s exactly enough.':('that’s '+(-gap)+' to spare.')))+'</div>'
    + '</div>';
}

// ── Duplicate week ──
function fohSchedDuplicateWeek(){
  if(!fohSchedGuard(function(){ fohSchedDuplicateWeek(); })) return;
  var fmt=function(d){ return d.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}); };
  document.getElementById('foh-sch-dup-src').textContent=
    'Source: '+fmt(fohSchedWeekStart)+' – '+fmt(addDays(fohSchedWeekStart,6));
  document.getElementById('foh-sch-dup-date').value=formatDate(addDays(fohSchedWeekStart,7));
  document.getElementById('foh-sch-dup-overwrite').checked=false;
  document.getElementById('foh-sch-dup-modal').style.display='flex';
}
function fohSchedCloseDup(e){
  if(e && e.target!==document.getElementById('foh-sch-dup-modal')) return;
  document.getElementById('foh-sch-dup-modal').style.display='none';
}
function fohSchedCancelDup(){ document.getElementById('foh-sch-dup-modal').style.display='none'; }

async function fohSchedDeleteWeek(){
  if(!fohSchedGuard(function(){ fohSchedDeleteWeek(); })) return;
  var from=formatDate(fohSchedWeekStart), to=formatDate(addDays(fohSchedWeekStart,6));
  var fmt=function(d){ return d.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}); };
  if(!confirm('Delete ALL roster entries for '+fmt(fohSchedWeekStart)+' – '+fmt(addDays(fohSchedWeekStart,6))+'?\n\nStaff names stay — only shifts removed. Cannot be undone.')) return;
  Object.keys(fohSchedRoster).forEach(function(k){
    var d=k.split('|')[1]; if(d>=from && d<=to) delete fohSchedRoster[k];
  });
  fohRenderSchedView();
  var res=await fohRosterDelete({from:from,to:to});
  if(res.error){ console.error('Delete week error:',res.error); toast('Could not delete the week — restoring.', true); fohLoadSchedData().then(fohRenderSchedView); }
}

async function fohSchedConfirmDuplicate(){
  var v=document.getElementById('foh-sch-dup-date').value;
  if(!v){ alert('Pick a target week first.'); return; }
  var target=getMonday(new Date(v+'T12:00:00'));
  var tFrom=formatDate(target), tTo=formatDate(addDays(target,6));
  if(tFrom===formatDate(fohSchedWeekStart)){ alert('Target week is same as source.'); return; }
  var overwrite=document.getElementById('foh-sch-dup-overwrite').checked;
  document.getElementById('foh-sch-dup-modal').style.display='none';
  var offsetDays=Math.round((target-fohSchedWeekStart)/86400000);
  var days=[]; for(var i=0;i<7;i++) days.push(addDays(fohSchedWeekStart,i));
  var existingSet={};
  var dupSnap=null;
  if(overwrite){
    var sn=await sb.from('foh_roster').select('*').gte('work_date',tFrom).lte('work_date',tTo);
    if(sn.error){ fohSchedReportFail('note',null,sn.error,'Duplicate week — could not read the target week first, so nothing was changed'); return; }
    dupSnap=sn.data||[];
    var del=await fohRosterDelete({from:tFrom,to:tTo},{quiet:true});
    if(del.error){ console.error('Overwrite clear error:',del.error); fohSchedReportFail('note',null,del.error,'Duplicate week — could not clear the target week, nothing was changed'); return; }
  } else {
    var ex=await sb.from('foh_roster').select('staff_id,work_date').gte('work_date',tFrom).lte('work_date',tTo);
    (ex.data||[]).forEach(function(r){ existingSet[r.staff_id+'|'+String(r.work_date).slice(0,10)]=true; });
  }
  var upserts=[];
  fohSchedStaff.forEach(function(staff){
    days.forEach(function(d){
      var srcDate=formatDate(d), tgtDate=formatDate(addDays(d,offsetDays));
      var existing=fohSchedRoster[fohSchedRosterKey(staff.id,srcDate)];
      if(!existing) return;
      if(!overwrite && existingSet[staff.id+'|'+tgtDate]) return;
      upserts.push({staff_id:staff.id,work_date:tgtDate,status:existing.status,
        shift_start:existing.shift_start||null,shift_end:existing.shift_end||null,
        shift_start2:existing.shift_start2||null,shift_end2:existing.shift_end2||null,
        notes:existing.notes||null,updated_at:new Date().toISOString()});
    });
  });
  if(!upserts.length){ alert('Nothing to duplicate — source week is empty or target is fully set.'); return; }
  var res=await fohRosterUpsert(upserts, overwrite, {quiet:true});
  if(res.error){
    console.error('Duplicate error:',res.error);
    var back=null;
    if(dupSnap){ back=await fohRosterUpsert(dupSnap, true, {quiet:true}); }
    fohSchedReportFail('note',null,res.error, 'Duplicate week'+(dupSnap ? (back && !back.error ? ' — the target week was put back exactly as it was' : ' — the target week could NOT be restored and may be empty, check it') : ''));
    try{ await fohLoadSchedData(); fohRenderSchedView(); }catch(e){}
    return;
  }
  // Duplicate the day-events to the target week (best-effort; table is optional)
  try{
    var evRows=[];
    for(var ek=0;ek<7;ek++){
      var esd=formatDate(addDays(fohSchedWeekStart,ek));
      var etgt=formatDate(addDays(new Date(esd+'T12:00:00'),offsetDays));
      (fohSchedEvents[esd]||[]).forEach(function(ev){
        evRows.push({event_date:etgt, slot:ev.slot, name:ev.name, updated_at:new Date().toISOString()});
      });
    }
    if(overwrite) await sb.from('foh_events').delete().gte('event_date',tFrom).lte('event_date',tTo);
    if(evRows.length) await sb.from('foh_events').upsert(evRows,{onConflict:'event_date,slot',ignoreDuplicates:!overwrite});
  }catch(err){ console.error('Event duplicate error:',err); }
  fohSchedWeekStart=target;
  await fohLoadSchedData(); await fohLoadAttendance(); fohRenderSchedView();
}

// ── Print ──
function fohSchedPrint(){
  var today=formatDate(new Date());
  var days=[]; for(var i=0;i<7;i++) days.push(addDays(fohSchedWeekStart,i));
  var dayNames=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
  var weekStr=days[0].toLocaleDateString('en-GB',{day:'numeric',month:'short'})+' – '+
    days[6].toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
  var html='<div style="margin-bottom:6px"><h2 style="font-size:18px;color:#410207;margin:0 0 2px">Roberto\'s DIFC — FOH Roster: '+weekStr+'</h2>'+
    '<p style="font-size:10px;color:#4F4535;margin:0">Printed: '+new Date().toLocaleString('en-GB')+'</p></div>';
  html+='<table style="width:100%;border-collapse:collapse;font-size:14px;table-layout:fixed"><thead><tr>'+
    '<th style="background:#410207;color:#fff;padding:4px 5px;text-align:left;width:13%">Name</th>'+
    '<th style="background:#410207;color:#fff;padding:4px 5px;text-align:left;width:11%">Role</th>';
  for(var di=0;di<days.length;di++) html+='<th style="background:#410207;color:#fff;padding:4px 4px;font-size:13px">'+dayNames[di]+'<br><span style="font-size:11px;font-weight:400">'+days[di].toLocaleDateString('en-GB',{day:'numeric',month:'short'})+'</span></th>';
  html+='<th style="background:#410207;color:#fff;padding:4px 4px;width:6%">Hours</th><th style="background:#410207;color:#fff;padding:4px 4px;width:5%">Days</th></tr></thead><tbody>';
  // Events strip — one row across the top, up to 2 events per day
  html+='<tr><td colspan="2" style="background:#5e0a10;color:#fff;font-weight:700;font-size:12px;letter-spacing:1px;text-transform:uppercase;border:1px solid #d8cbb8;padding:3px 7px">Events</td>';
  for(var ev=0;ev<days.length;ev++){
    var evDs=formatDate(days[ev]);
    var dayEvs=fohSchedEvents[evDs]||[];
    html+='<td style="border:1px solid #ccc;padding:2px 4px;text-align:center;font-size:12px;font-weight:700;color:#410207;background:#f6eedd">'+
      (dayEvs.length?dayEvs.map(function(e){return fohEvEsc(e.name);}).join('<br>'):'')+'</td>';
  }
  html+='<td colspan="2" style="border:1px solid #ccc;background:#f6eedd"></td></tr>';
  FOH_SECTIONS.forEach(function(sec){
    var stStaff=fohSchedVisibleIn(fohSchedStaff.filter(function(s){ return s.section===sec.key; }), days.map(formatDate));
    if(!stStaff.length) return;
    var secColor = FOH_SECTION_PRINT_COLOR[sec.key] || '#ece3d3';
    html+='<tr><td colspan="11" style="background:'+secColor+';color:#2f2a28;font-weight:800;font-size:13px;letter-spacing:1px;text-transform:uppercase;border:1px solid #d8cbb8;padding:3px 8px">'+sec.label+'</td></tr>';
    stStaff.forEach(function(staff){
      var wh=0, wd=0;
      html+='<tr><td style="font-size:14px;font-weight:700;border:1px solid #ccc;border-left:5px solid '+secColor+'">'+staff.name+'</td>'+
        '<td style="font-size:12px;color:#1a1a1a;font-weight:700;border:1px solid #ccc">'+staff.role+'</td>';
      days.forEach(function(d){
        var ds=formatDate(d);
        var row=fohSchedRoster[fohSchedRosterKey(staff.id,ds)];
        if(!row||row.status==='working'){
          var ts=row?formatTime(row.shift_start):'', te=row?formatTime(row.shift_end):'';
          var ts2=row?formatTime(row.shift_start2):'', te2=row?formatTime(row.shift_end2):'';
          var h=calcHours(ts,te,ts2,te2); if(ts&&te){ wh+=h; wd++; }
          var cell = ts&&te ? (ts+'–'+te + (ts2&&te2 ? '<br><span style="font-size:12px;color:#444">'+ts2+'–'+te2+'</span>' : '')) : '';
          html+='<td style="padding:2px 4px;text-align:center;border:1px solid #ccc;font-size:14px;font-weight:600;white-space:nowrap">'+cell+'</td>';
        } else {
          var meta=FOH_STATUS_META[row.status]||{label:row.status.toUpperCase()};
          if(row.status!=='off') wd++;
          var pcol=FOH_STATUS_PRINT_COLOR[row.status]||'#777';
          html+='<td style="padding:2px 4px;text-align:center;border:1px solid #ccc;background:'+pcol+';color:#fff;font-weight:700;font-size:13px">'+meta.label+'</td>';
        }
      });
      html+='<td style="padding:2px 4px;text-align:center;font-weight:700;border:1px solid #ccc;font-size:14px">'+(wh>0?(Math.round(wh*10)/10)+'h':'—')+'</td>'+
        '<td style="padding:2px 4px;text-align:center;border:1px solid #ccc;font-size:14px">'+(wd||'—')+'</td></tr>';
    });
  });
  html+='</tbody></table>';
    var printDoc='<!doctype html><html><head><title>FOH Roster</title><style>@page{size:A3 landscape;margin:6mm}html,body{margin:0}body{font-family:Arial,sans-serif;font-size:14px}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}table{width:100%}td{line-height:1.1;word-wrap:break-word}tr{page-break-inside:avoid}</style></head><body>'+html+'</body></html>';
  var w=window.open('','_blank');

  if(!w){ alert('Pop-up blocked — allow pop-ups and try again.'); return; }
  w.document.open(); w.document.write(printDoc); w.document.close();
  w.focus(); setTimeout(function(){ w.print(); },150);
}

// ── Sync attendance ──
function fohSchedForceSync(){
  var btn=document.getElementById('foh-sch-sync-btn');
  if(btn){ btn.textContent='Syncing…'; btn.classList.remove('live','err'); }
  fohLoadAttendance().then(function(){
    fohSchedLastSync='Live · '+new Date().toTimeString().slice(0,5);
    if(btn){ btn.textContent=fohSchedLastSync; btn.classList.add('live'); }
    fohRenderSchedView();
  }).catch(function(){
    fohSchedLastSync='Offline';
    if(btn){ btn.textContent='Offline'; btn.classList.add('err'); }
  });
}

// ── Realtime subscription ──
function fohSubscribeSchedRealtime(){
  if(fohSchedRTChannel) return;
  fohSchedRTChannel = sb.channel('foh_roster_rt')
    .on('postgres_changes',{event:'*',schema:'public',table:'foh_roster'},function(payload){
      var r=payload.new||payload.old;
      if(!r) return;
      var workDate=String(r.work_date).slice(0,10);
      var k=fohSchedRosterKey(r.staff_id,workDate);
      if(payload.eventType==='DELETE') delete fohSchedRoster[k];
      else fohSchedRoster[k]=Object.assign({},payload.new,{work_date:workDate});
      fohSchedRealtimeRerender();
    })
    .on('postgres_changes',{event:'*',schema:'public',table:'foh_events'},function(){
      // Events change in slots; reload the visible range and re-render (debounced)
      if(fohSchedEvRTTimer) clearTimeout(fohSchedEvRTTimer);
      fohSchedEvRTTimer=setTimeout(function(){ fohReloadEvents().then(fohSchedRealtimeRerender); },200);
    }).subscribe();
}

// Defer the schedule rebuild while a manager is mid-typing in an inline panel
// (new-staff name/role, or the move-station select) so a teammate's roster/event
// change doesn't wipe their entry. State is already updated; only the visual
// rebuild waits. Mirrors the Kitchen scheduler + the hub's safeToRefresh().
var fohSchedRerenderTimer=null;
function fohSchedSafeToRerender(){
  var ae=document.activeElement;
  if(ae && (ae.tagName==='INPUT'||ae.tagName==='SELECT')){
    var wv=document.getElementById('foh-sch-week-view');
    var dv=document.getElementById('foh-sch-day-view');
    if((wv && wv.contains(ae)) || (dv && dv.contains(ae))) return false;
  }
  return true;
}
function fohSchedRealtimeRerender(){
  clearTimeout(fohSchedRerenderTimer);
  fohSchedRerenderTimer=setTimeout(function(){
    if(!fohSchedSafeToRerender()){ fohSchedRealtimeRerender(); return; }  // retry once idle
    fohRenderSchedView();
  },250);
}
let fohSchedEvRTTimer=null;
async function fohReloadEvents(){
  var weekEnd=formatDate(addDays(fohSchedWeekStart,13)), weekFrom=formatDate(addDays(fohSchedWeekStart,-7));
  var res=await sb.from('foh_events').select('*').gte('event_date',weekFrom).lte('event_date',weekEnd);
  fohSchedEvents={};
  if(!res.error){
    (res.data||[]).forEach(function(e){ var d=String(e.event_date).slice(0,10); (fohSchedEvents[d]=fohSchedEvents[d]||[]).push({slot:e.slot||1,name:e.name}); });
    Object.keys(fohSchedEvents).forEach(function(d){ fohSchedEvents[d].sort(function(a,b){return a.slot-b.slot;}); });
  }
}

// ── Open schedule page ──
async function openFohSchedule(){
  fohSchedEndPaste();   // clear any leftover paste mode from a previous visit
  // Take over the full screen — hide FOH public, show schedule as its own page
  document.getElementById('foh-public').style.display = 'none';
  document.getElementById('foh-nav').style.display = 'none';

  // Show or create the schedule container
  var sched = document.getElementById('foh-sched-fullscreen');
  if(!sched){
    sched = document.createElement('div');
    sched.id = 'foh-sched-fullscreen';
    sched.style.cssText = 'display:flex;flex-direction:column;min-height:100vh;background:var(--sabbia)';
    sched.innerHTML = `
      <div style="background:var(--sabbia);padding:10px 18px 0;border-bottom:2px solid var(--vino);position:sticky;top:0;z-index:50;flex-shrink:0">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:0">
          <div style="display:flex;align-items:center;gap:16px">
            <button onclick="closeFohSchedule()" style="background:rgba(65,2,7,.08);border:1px solid rgba(65,2,7,.2);color:var(--vino);padding:5px 12px;border-radius:4px;cursor:pointer;font-size:11px;font-family:var(--font-sans);letter-spacing:1px;text-transform:uppercase">&#8592; FOH</button>
            <span style="font-size:11px;color:var(--vino-light);letter-spacing:2px;text-transform:uppercase;font-family:var(--font-sans)">Scheduling</span>
          </div>
          <div style="font-size:11px;color:var(--vino);font-family:var(--font-serif);font-style:italic" id="foh-sched-date"></div>
        </div>
      </div>
      <div class="sch-toolbar">
        <div class="sch-nav">
          <button class="sch-nav-btn" onclick="fohSchedWeekOffset(-1)">&#8592;</button>
          <span id="foh-sch-week-label" class="sch-week-label"></span>
          <button class="sch-nav-btn" onclick="fohSchedWeekOffset(1)">&#8594;</button>
          <button class="sch-today-btn" onclick="fohSchedGoToday()">Today</button>
        </div>
        <div class="sch-view-tabs">
          <button class="foh-sch-vtab sch-vtab active" id="foh-svt-week" onclick="fohSchedSetView('week')">Week</button>
          <button class="foh-sch-vtab sch-vtab" id="foh-svt-day" onclick="fohSchedSetView('day')">Today</button>
          <button class="foh-sch-vtab sch-vtab" onclick="fohSchedPrint()">&#128438; Print</button>
        </div>
        <div class="sch-toolbar-actions">
          <button class="sch-copy-btn" id="foh-sch-sync-btn" onclick="fohSchedForceSync()">Live</button>
          <button class="sch-copy-btn" onclick="fohKplOpen()" title="Plan the roster freely — nothing reaches the team until you press Bring live" style="font-weight:600">&#128197; Roster tool</button>
          <button class="sch-copy-btn" onclick="fohSchedDuplicateWeek()">&#10697; Duplicate this week</button>
          <button class="sch-delweek-btn" onclick="fohSchedDeleteWeek()">&#128465; Delete week</button>
          <button class="sch-copy-btn" id="foh-svt-dl" onclick="fohSchedDownloadXlsx()" title="Download this week as an Excel file to print or share">&#11015; Excel</button>
          <button class="sch-copy-btn" id="foh-svt-hr" onclick="fohSchedSendToHR()" style="background:rgba(201,168,76,.2);border-color:rgba(201,168,76,.5);color:#e4c97a">&#128231; Send to HR</button>
          <button id="foh-sch-undo-btn" onclick="fohSchedUndoLast()" disabled title="Nothing to undo yet" style="padding:6px 12px;border-radius:4px;border:1.5px solid #fff;background:rgba(255,255,255,.5);color:rgba(65,2,7,.45);font-size:11px;letter-spacing:1px;text-transform:uppercase;font-family:var(--font-sans);font-weight:700;cursor:default">&#8630; Undo</button>
          <button class="sch-lock-btn" id="foh-sch-lock-btn" onclick="fohSchedToggleLock()">&#128274; Locked</button>
        </div>
      </div>
      <div id="foh-sch-week-view" style="flex:1;overflow:auto">
        <div id="foh-sch-grid-wrap" style="overflow-x:auto;-webkit-overflow-scrolling:touch"></div>
      </div>
      <div id="foh-sch-day-view" style="display:none;flex:1;overflow:auto;padding:16px">
        <div id="foh-sch-day-content"></div>
      </div>
      <div style="background:var(--cream);border-top:1px solid var(--sabbia-dark);padding:10px 18px;display:flex;align-items:center;justify-content:space-between;flex-shrink:0">
        <span style="font-size:11px;color:var(--vino-light);font-style:italic;font-family:var(--font-serif)">FOH · Roberto's DIFC</span>
        <button onclick="closeFohSchedule()" style="background:transparent;border:none;color:var(--vino);font-size:11px;cursor:pointer;font-family:var(--font-sans);letter-spacing:1px;text-transform:uppercase">&#8592; Back to FOH</button>
      </div>
    `;
    document.body.appendChild(sched);
    // Set date (after append so the element is in the document)
    var dateEl = document.getElementById('foh-sched-date');
    if(dateEl) dateEl.textContent = new Date().toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  } else {
    sched.style.display = 'flex';
  }

  if(!fohSchedWeekStart) fohSchedWeekStart = getMonday(new Date());
  await loadFohSections();      // section list (add/rename via the Roster tool) — before rendering
  loadFohShiftPresets();        // quick-fill presets for the shift editor (non-blocking)
  await fohLoadSchedData();
  await fohLoadAttendance();
  fohSubscribeSchedRealtime();
  fohSchedUpdateLockBtn();
  fohRenderSchedView();

  if(!window.fohAttTimer){
    window.fohAttTimer = setInterval(function(){
      fohLoadAttendance().then(function(){ fohRenderSchedView(); });
    }, 5*60*1000);
  }
}



// ── Download the roster as an Excel file (so the team can print from Excel, ──
// not only the A3 wall poster). Reuses the exact same branded workbook that
// Send to HR builds — fohSchedSendToHR(true) builds it and returns the file
// instead of emailing it.
async function fohSchedDownloadXlsx(){
  var dbtn = document.getElementById('foh-svt-dl');
  if(dbtn){ dbtn.textContent = '⏳ Building...'; dbtn.disabled = true; }
  try {
    var built = await fohSchedSendToHR(true);
    if(!built){ if(dbtn){ dbtn.innerHTML='&#11015; Excel'; dbtn.disabled=false; } return; }
    var blob = new Blob([built.xlsxBuffer], {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a'); a.href = url; a.download = built.fileName;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function(){ URL.revokeObjectURL(url); }, 1500);
    if(dbtn){ dbtn.textContent = '✓ Downloaded'; setTimeout(function(){ dbtn.innerHTML='&#11015; Excel'; dbtn.disabled=false; }, 2500); }
  } catch(err){
    console.error('FOH Download Excel error:', err);
    alert('Could not build the Excel file: ' + (err.message||err));
    if(dbtn){ dbtn.innerHTML='&#11015; Excel'; dbtn.disabled=false; }
  }
}

// ── Send to HR (uses Kitchen App edge function + ExcelJS) ──
// Pass _downloadOnly=true to build the workbook and return {xlsxBuffer,fileName,...}
// without emailing — used by the Download Excel button above.
// ── Where a Send-to-HR test goes ────────────────────────────────────────────
// On the local preview only, the roster email is addressed to one mailbox and
// nobody else — not HR, not the Cc list. The Edge Function has had a `testTo`
// for this since the recipients moved into Admin → Emails; nothing was wired to
// it, so the only way to see what the email looked like was to send a real one
// to HR. On robertos-foh-dev.pages.dev and on live this returns null and the
// send behaves exactly as it always has.
function fohRosterTestTo(){
  var h = location.hostname;
  return (h === 'localhost' || h === '127.0.0.1') ? 'fguarracino@robertos.ae' : null;
}

// ── "What changed in this roster?" ──────────────────────────────────────────
// Antonio asked for this from the Kitchen app on 10 Aug 2026: he had already
// sent the week to HR when a chef asked to swap his day off, so the sheet
// changed by two cells and the email had no way to say which. Re-sending it
// meant HR checking every person; a WhatsApp message instead is what actually
// happened, which puts the change outside the record entirely. Same email, same
// function, both apps — so it is the same fix here.
//
// The note is OPTIONAL. Resolves {note, update}, or null if cancelled.
function fohHRNoteAsk(wkStr, wasSent){
  return new Promise(function(resolve){
    var done=false, testTo=fohRosterTestTo();
    function onKey(e){ if(e.key==='Escape') finish(null); }
    function finish(v){ if(done) return; done=true; var o=document.getElementById('fhrn-ovl'); if(o) o.remove(); document.removeEventListener('keydown',onKey); resolve(v); }
    var ov=document.createElement('div'); ov.id='fhrn-ovl';
    ov.setAttribute('style','position:fixed;inset:0;z-index:100050;background:rgba(40,2,7,.5);display:flex;align-items:flex-start;justify-content:center;padding:22px 14px;overflow:auto;');
    ov.onclick=function(e){ if(e.target===ov) finish(null); };
    ov.innerHTML='<div style="background:#fff;border-radius:14px;max-width:540px;width:100%;padding:18px 18px 16px;box-shadow:0 14px 50px rgba(40,2,7,.3);">'
      +'<div style="font-family:Georgia,serif;color:#6B1F2A;font-size:19px;">Send the roster to HR</div>'
      +'<div style="font-size:12.5px;color:#4F4535;margin:2px 0 14px;">Week of '+admEsc(wkStr)+'.</div>'
      // Ticked for them when we already have a record of sending this week, but
      // still theirs to change: the record is only as good as what got logged.
      +'<label style="display:flex;gap:9px;align-items:flex-start;background:#faf7f2;border:1px solid #e4dccd;border-radius:9px;padding:11px 12px;cursor:pointer;">'
        +'<input type="checkbox" id="fhrn-upd" '+(wasSent?'checked':'')+' style="margin-top:2px;width:18px;height:18px;flex:none;">'
        +'<span style="font-size:13.5px;color:#2c1810;line-height:1.4;">This replaces a roster I already sent for this week'
          +'<span style="display:block;font-size:11.5px;color:#4F4535;margin-top:2px;">Adds a line telling HR to discard the earlier one.</span></span></label>'
      +'<div style="font-size:13.5px;color:#2c1810;font-weight:600;margin:15px 0 3px;">What changed? <span style="font-weight:400;color:#4F4535;">(optional)</span></div>'
      +'<div style="font-size:11.5px;color:#4F4535;margin-bottom:7px;">HR read this at the top of the email, so they don&rsquo;t have to check every person to find it.</div>'
      +'<textarea id="fhrn-note" rows="4" placeholder="e.g. Two closing shifts swapped on Friday. Everyone else is unchanged." '
        +'style="width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #e4dccd;border-radius:9px;font-size:15px;font-family:inherit;line-height:1.45;resize:vertical;"></textarea>'
      +'<div id="fhrn-count" style="font-size:11px;color:#4F4535;text-align:right;margin-top:3px;">&nbsp;</div>'
      +(testTo?'<div style="margin-top:10px;background:#fdeaea;border:1px solid #e0a9a9;border-radius:9px;padding:9px 11px;font-size:12.5px;color:#7f1d1d;">Local preview &mdash; this goes only to '+admEsc(testTo)+'. HR will not receive it.</div>':'')
      +'<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px;border-top:1px solid #e4dccd;padding-top:13px;">'
        +'<button id="fhrn-cancel" style="font-size:13px;color:#4F4535;border:1px solid #e4dccd;background:#fff;border-radius:9px;padding:10px 15px;cursor:pointer;">Cancel</button>'
        +'<button id="fhrn-send" style="font-size:13px;font-weight:600;color:#fff;background:#6B1F2A;border:1px solid #6B1F2A;border-radius:9px;padding:10px 17px;cursor:pointer;">'+(testTo?'Send test':'Send to HR')+'</button></div></div>';
    document.body.appendChild(ov);
    document.addEventListener('keydown',onKey);
    var ta=document.getElementById('fhrn-note'), cnt=document.getElementById('fhrn-count');
    // 2000 is the Edge Function's own limit. Saying so here means nothing is ever
    // silently cut off after they have pressed Send.
    ta.oninput=function(){ var n=ta.value.length; cnt.textContent = n>1700 ? (2000-n)+' characters left' : ' '; if(n>2000) ta.value=ta.value.slice(0,2000); };
    setTimeout(function(){ try{ ta.focus(); }catch(e){} }, 30);
    document.getElementById('fhrn-cancel').onclick=function(){ finish(null); };
    document.getElementById('fhrn-send').onclick=function(){
      finish({ note: ta.value.trim(), update: document.getElementById('fhrn-upd').checked });
    };
  });
}

async function fohSchedSendToHR(_downloadOnly){
  var _wkEnd = addDays(fohSchedWeekStart, 6);
  var _wkStr = fohSchedWeekStart.toLocaleDateString('en-GB',{day:'numeric',month:'short'}) + ' to ' + _wkEnd.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
  // The scope string reset_log actually stores for a roster send — the long form
  // built below from `days`. Built here too, because the dialog has to know
  // whether this week has been sent before it opens.
  var _fullWk = fohSchedWeekStart.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}) +
    ' to ' + _wkEnd.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
  var _note = '', _isUpdate = false;
  if(!_downloadOnly){
    var rosterWho = await fohRequireStaffId("email this week's roster (" + _wkStr + ") to HR", 'roster');
    if(!rosterWho) return;
    // Have we sent this week before? Only pre-ticks the box in the dialog — the
    // person sending decides, so a missing or unreadable log costs nothing.
    var _wasSent=false;
    try {
      var _prior=await sb.from('reset_log').select('id')
        .eq('app','foh').eq('action','roster_send').eq('scope',_fullWk).limit(1);
      _wasSent=!!(_prior && _prior.data && _prior.data.length);
    } catch(e){ console.warn('[roster] re-send check failed', e); }
    var _ask = await fohHRNoteAsk(_wkStr, _wasSent);
    if(!_ask) return;                        // Cancel means nothing is sent.
    _note = _ask.note; _isUpdate = _ask.update;
  }
  var btn = _downloadOnly ? null : document.getElementById('foh-svt-hr');
  if(btn){ btn.textContent = '⏳ Generating...'; btn.disabled = true; }
  try {
    var days = [];
    for(var i=0;i<7;i++) days.push(addDays(fohSchedWeekStart,i));
    var dayNames = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
    var weekStr = days[0].toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}) +
      ' to ' + days[6].toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});

    // Load ExcelJS
    await new Promise(function(resolve,reject){
      if(window.ExcelJS){ resolve(); return; }
      var s=document.createElement('script');
      s.src='https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
      s.onload=resolve; s.onerror=reject;
      document.head.appendChild(s);
    });

    var workbook = new ExcelJS.Workbook();
    workbook.creator = "Roberto's FOH";
    workbook.created = new Date();
    var sheet = workbook.addWorksheet('FOH Roster',{ pageSetup:{orientation:'landscape',fitToPage:true,fitToWidth:1} });

    var VINO='6B1F2A', SABBIA='F5F0E8', GOLD='C9A84C', DARK='3D0F15', LIGHT='F0EBE2';

    function vinoBorder(){
      return {top:{style:'thin',color:{argb:'FF'+GOLD}},bottom:{style:'thin',color:{argb:'FF'+GOLD}},left:{style:'thin',color:{argb:'FF'+GOLD}},right:{style:'thin',color:{argb:'FF'+GOLD}}};
    }
    function hairBorder(){
      return {top:{style:'hair',color:{argb:'FFDDDDDD'}},bottom:{style:'hair',color:{argb:'FFDDDDDD'}},left:{style:'hair',color:{argb:'FFDDDDDD'}},right:{style:'hair',color:{argb:'FFDDDDDD'}}};
    }

    sheet.columns = [{width:28},{width:22},{width:14},{width:14},{width:14},{width:14},{width:14},{width:14},{width:14},{width:13},{width:11}];
    var totalCols = 11;

    // Title
    var titleRow = sheet.addRow(["ROBERTO'S DIFC — FOH Roster: " + weekStr]);
    titleRow.height = 36;
    sheet.mergeCells(titleRow.number,1,titleRow.number,totalCols);
    titleRow.getCell(1).style = {
      font:{bold:true,size:16,color:{argb:'FF'+SABBIA},name:'Calibri'},
      fill:{type:'pattern',pattern:'solid',fgColor:{argb:'FF'+VINO}},
      alignment:{horizontal:'center',vertical:'middle'}
    };

    var subRow = sheet.addRow(["Generated: " + new Date().toLocaleString('en-GB') + "   |   Week: " + weekStr]);
    subRow.height = 18;
    sheet.mergeCells(subRow.number,1,subRow.number,totalCols);
    subRow.getCell(1).style = {
      font:{size:9,color:{argb:'FF'+VINO},italic:true,name:'Calibri'},
      fill:{type:'pattern',pattern:'solid',fgColor:{argb:'FF'+SABBIA}},
      alignment:{horizontal:'center',vertical:'middle'}
    };
    sheet.addRow([]);

    // Header row
    var hdrCells = ['Name','Role'];
    for(var di=0;di<days.length;di++) hdrCells.push(dayNames[di]+' '+days[di].toLocaleDateString('en-GB',{day:'numeric',month:'short'}));
    hdrCells.push('Total Hours','Days Worked');
    var hdrRow = sheet.addRow(hdrCells);
    hdrRow.height = 32;
    hdrRow.eachCell(function(cell){
      cell.style = {
        font:{bold:true,size:10,color:{argb:'FF'+SABBIA},name:'Calibri'},
        fill:{type:'pattern',pattern:'solid',fgColor:{argb:'FF'+VINO}},
        alignment:{horizontal:'center',vertical:'middle',wrapText:true},
        border:vinoBorder()
      };
    });

    // Data rows by section
    FOH_SECTIONS.forEach(function(sec){
      var stStaff = fohSchedVisibleIn(fohSchedStaff.filter(function(s){ return s.section===sec.key; }), days.map(formatDate));
      if(!stStaff.length) return;

      var stRow = sheet.addRow([sec.label.toUpperCase()]);
      stRow.height = 20;
      sheet.mergeCells(stRow.number,1,stRow.number,totalCols);
      stRow.getCell(1).style = {
        font:{bold:true,size:10,color:{argb:'FFFFFFF0'},name:'Calibri'},
        fill:{type:'pattern',pattern:'solid',fgColor:{argb:'FF'+DARK}},
        alignment:{horizontal:'left',vertical:'middle',indent:1}
      };

      stStaff.forEach(function(staff){
        var rowData = [staff.name, staff.role];
        var wHours=0, wDays=0;
        var cellStatuses=[];
        for(var dj=0;dj<days.length;dj++){
          var ds = formatDate(days[dj]);
          var entry = fohSchedRoster[fohSchedRosterKey(staff.id,ds)];
          if(!entry || entry.status==='working'){
            var ts=entry?formatTime(entry.shift_start):'', te=entry?formatTime(entry.shift_end):'';
            if(ts&&te){ var h=calcHours(ts,te); wHours+=h; wDays++; rowData.push(ts+'-'+te); cellStatuses.push('working'); }
            else { rowData.push(''); cellStatuses.push('empty'); }
          } else {
            var meta=FOH_STATUS_META[entry.status]||{label:entry.status.toUpperCase()};
            if(entry.status!=='off') wDays++;
            rowData.push(meta.label); cellStatuses.push(entry.status);
          }
        }
        rowData.push(wHours>0?(Math.round(wHours*10)/10)+'h':'', wDays||'');
        var dataRow=sheet.addRow(rowData);
        dataRow.height=18;
        dataRow.eachCell({includeEmpty:true},function(cell,colNumber){
          var baseFont={size:10,name:'Calibri'};
          var col=colNumber-1;
          var fills={working:'FFFFFFFF',off:'FFF5F5F5',wo:'FFDBEAFE',sl:'FFFFF3C7',al:'FFD1FAE5',ph:'FFEDE9FE',em:'FFFEE2E2',tr:'FFCCFBF1',cat:'FFFFEDD5',fs:'FFE2E8F0',empty:'FFFFFFFF'};
          var fgColors={working:'FF333333',off:'FF999999',wo:'FF1e40af',sl:'FF92400e',al:'FF065f46',ph:'FF5b21b6',em:'FF991b1b',tr:'FF134e4a',cat:'FF9a3412',fs:'FF334155',empty:'FFCCCCCC'};
          if(col===0){ cell.style={font:Object.assign({bold:true},baseFont),fill:{type:'pattern',pattern:'solid',fgColor:{argb:'FF'+SABBIA}},border:hairBorder(),alignment:{vertical:'middle'}}; }
          else if(col===1){ cell.style={font:Object.assign({italic:true,color:{argb:'FF888888'}},baseFont),fill:{type:'pattern',pattern:'solid',fgColor:{argb:'FF'+SABBIA}},border:hairBorder(),alignment:{vertical:'middle'}}; }
          else if(col>=rowData.length-2){ cell.style={font:Object.assign({bold:true,color:{argb:'FF'+VINO}},baseFont),fill:{type:'pattern',pattern:'solid',fgColor:{argb:'FF'+LIGHT}},border:hairBorder(),alignment:{horizontal:'center',vertical:'middle'}}; }
          else {
            var status=cellStatuses[col-2];
            cell.style={
              font:Object.assign({bold:status!=='working'&&status!=='empty',color:{argb:fgColors[status]||'FF333333'}},baseFont),
              fill:{type:'pattern',pattern:'solid',fgColor:{argb:fills[status]||'FFFFFFFF'}},
              border:hairBorder(),alignment:{horizontal:'center',vertical:'middle'}
            };
          }
        });
      });
      sheet.addRow([]);
    });

    var xlsxBuffer = await workbook.xlsx.writeBuffer();
    var fileName = 'FOH_Roster_'+formatDate(days[0])+'_to_'+formatDate(days[6])+'.xlsx';
    if(_downloadOnly){ return { xlsxBuffer:xlsxBuffer, fileName:fileName, weekStr:weekStr, days:days }; }
    var xlsxBase64 = btoa(String.fromCharCode.apply(null, new Uint8Array(xlsxBuffer)));

    if(btn) btn.textContent = '📧 Sending...';

    // "This replaces a roster I already sent" — read off the dialog above, where
    // the re-send record only pre-ticked the box. The person sending gets the
    // last word: they know whether HR has seen this week better than a log does.

    // Use Kitchen App edge function (same Resend setup, same recipients for now)
    var emailRes = await fetch('https://zrpglswalgjbtghudmhu.supabase.co/functions/v1/send-roster', {
      method:'POST',
      headers:{ 'Content-Type':'application/json', 'Authorization':'Bearer '+KITCHEN_KEY },
      body:JSON.stringify({ weekStr:weekStr, fileName:fileName, xlsxBase64:xlsxBase64, source:'FOH',
                            sentBy:rosterWho.name, update:_isUpdate, note:_note,
                            testTo: fohRosterTestTo() || undefined })
    });

    var emailData = await emailRes.json();
    if(!emailRes.ok) throw new Error(emailData.message||'Email failed: '+emailRes.status);
    // The function reports back how much of the note it actually printed. If we
    // typed one and it arrived empty, the tick must not say it went.
    if(_note && !emailData.noted) throw new Error('The roster was sent, but your note did not reach the email. Please tell HR the change directly.');

    fohLogSend(rosterWho, 'roster_send', weekStr);

    // The roster reached HR either way, so this is not a failure — but if the Cc
    // list did not come from Admin → Emails, then whoever was ticked or unticked
    // on that screen was ignored, and a green tick says the exact opposite of
    // what happened.
    //
    // This is not hypothetical. Between 1 and 14 Aug 2026 the key that reads that
    // screen was the wrong one, every roster went to a hardcoded list that
    // pre-dated Ouafaa, and the button said "✓ Sent to HR" every single time. The
    // function had been reporting usedFallback all along; nothing displayed it.
    // A flag nobody shows is the same as no flag at all.
    var fellBack = emailData.usedFallback === true;
    var copied   = (emailData.recipients || []);

    if(fellBack){
      alert('The roster WAS sent to HR — but the copy list did not come from Admin → Emails.\n\n'
        + (emailData.fallbackReason ? 'Reason: ' + emailData.fallbackReason + '.\n\n' : '')
        + 'The app used its built-in list instead, so these ' + copied.length + ' were copied:\n\n'
        + copied.join('\n')
        + '\n\nAnyone you have added or removed on Admin → Emails was ignored on this send. '
        + 'HR has the roster, so nothing needs re-sending — but please report this so the list can be fixed.');
    }

    if(btn){
      // Says who, not just that it went — the whole point of the screen is which
      // people got it, and that is the thing that was silently wrong.
      var okLabel = (_note ? '✓ Sent with your note' : '✓ Sent to HR')
                  + (copied.length ? ' · ' + copied.length + ' copied' : '');
      btn.textContent = fellBack ? '⚠ Sent — wrong copy list' : okLabel;
      if(fellBack){
        btn.style.background='rgba(180,83,9,.3)'; btn.style.borderColor='rgba(180,83,9,.7)'; btn.style.color='#f0b17a';
      } else {
        btn.style.background='rgba(45,122,79,.3)'; btn.style.borderColor='rgba(45,122,79,.6)'; btn.style.color='#7fc08e';
      }
      // A warning has to outlast a glance; a tick does not.
      setTimeout(function(){ btn.textContent='📧 Send to HR'; btn.style.background=''; btn.style.borderColor=''; btn.style.color=''; btn.disabled=false; }, fellBack ? 12000 : 3000);
    }
  } catch(err){
    console.error('FOH Send to HR error:',err);
    alert('Failed: '+(err.message||err));
    if(btn){ btn.textContent='📧 Send to HR'; btn.disabled=false; }
  }
}

function closeFohSchedule(){
  var sched = document.getElementById('foh-sched-fullscreen');
  if(sched) sched.style.display = 'none';
  document.getElementById('foh-public').style.display = 'flex';
  document.getElementById('foh-nav').style.display = 'flex';
  // Re-activate schedule nav button
  document.querySelectorAll('.foh-nav-btn').forEach(function(b){ b.classList.remove('active'); });
  document.getElementById('fnav-schedule').classList.add('active');
  // Stop background work so it doesn't accumulate across an all-day session
  if(window.fohAttTimer){ clearInterval(window.fohAttTimer); window.fohAttTimer = null; }
  if(fohSchedEvRTTimer){ clearTimeout(fohSchedEvRTTimer); fohSchedEvRTTimer = null; }
  if(fohSchedRTChannel){ try{ sb.removeChannel(fohSchedRTChannel); }catch(e){} fohSchedRTChannel = null; }
  if(typeof dshAfterSchedule==='function') dshAfterSchedule();   // opened from the dashboard: go back there
}

// ── TAB SWITCHING ──
function fohTab(tab){
  // Update nav buttons
  document.querySelectorAll('.foh-nav-btn').forEach(b => b.classList.remove('active'));
  const btn = document.getElementById('fnav-'+tab);
  if(btn) btn.classList.add('active');

  // Reset tab content constraints
  var tc = document.getElementById('foh-tab-content');
  if(tc){ tc.style.padding=''; tc.style.maxWidth=''; }

  if(tab === 'home'){
    renderFohHome();
  } else if(tab === 'schedule'){
    openFohSchedule();
  } else if(tab === 'manager'){
    // Check if already logged in
    sb.auth.getSession().then(({ data }) => {
      if(data && data.session){
        showManagerLanding();
      } else {
        showLogin();
      }
    });
  }
}

function showFohPublic(){
  document.getElementById('foh-public').style.display = 'flex';
  document.getElementById('foh-nav').style.display = 'flex';
  document.getElementById('login').classList.remove('open');
  document.getElementById('landing').style.display = 'none';
  document.getElementById('app').style.display = 'none';
  fohTab('home');
}

function showManagerLanding(){
  document.getElementById('foh-public').style.display = 'none';
  document.getElementById('foh-nav').style.display = 'none';
  document.getElementById('landing').style.display = 'grid';
  document.getElementById('app').style.display = 'none';
  document.getElementById('login').classList.remove('open');
  applyFohAccess();
  if(typeof apHashOpen==='function') apHashOpen();   // the Wednesday email's "Open the plan" link
}

function fohSignOut(){
  stopRealtime();
  try{ sb.auth.signOut(); }catch(e){}
  try{ localStorage.removeItem('rl_inapp'); }catch(e){}
  showFohPublic();
}

// ══════════════════════════════════════════════
//  RESTAURANT CHECKLISTS — public (no login). Tick-through + Employee-ID sign-off.
// ══════════════════════════════════════════════
var CHK_ITEMS={
  opening:[
    'Check cleanliness & tidiness of the restaurant (update Maintenance for any malfunctions).',
    'Turn ON all POS systems and printers and ensure they work correctly.',
    'Check that the 86 list is updated in the MICROS system.',
    'Ensure the main entrance door is open at 11 AM.',
    'Check that all tablecloths are clean and properly aligned.',
    'Verify that all table setups follow the restaurant standard.',
    'Prepare the table allocation according to the reservations.',
    'Iron all the tablecloths.',
    'Organize stations with all condiments (olive oil, balsamic, chilli oil, tabasco, ice & lemon, salt & pepper, mayo, ketchup & mustard).',
    'All menus (A la Carte, wine list, drinks) spotless; Business Lunch arranged.',
    'Card machine and bill folders arranged by the cashier on duty.',
    'Enough cutlery and plates arranged for service.',
    'Enough tablecloths and napkins for the operation.',
    'Check and adjust the setup in Cortina & Giardino (ashtrays, alignment).',
    'Open the Pergola in the Terrazza and Cortina before service.',
    'Lights in correct setup and music ON at the right volume.',
    'All lamps fully charged and tested before placing; planter lights in position, pointing away from guests.',
    'Re-check opening checklist.'
  ],
  closing:[
    // Lamp lines: Lamp Charging SOP from Alessandro Longhi, 22 Dec 2026.
    'Collect all table lamps (Restaurant and Outdoor) and planter lights once guests have left the area, and switch them off.',
    'Clean each lamp with a soft cloth and check it for damage.',
    'Sort the lamps by area and place them in their charging stations with the correct chargers.',
    'Check every lamp\u2019s charging light, one by one; cables tidy and charging stations clean.',
    'Report any damaged lamp, faulty charger or missing equipment to the closing manager.',
    'Return all lamp stands to the cabinet.',
    'Ensure all service stations are clean, organized and fully stocked for next day.',
    'Clean & sanitize side station.',
    'Reset all tables to the standard setup.',
    'Clean & wipe the Dono Dorato olive oil bottles; return to their position.',
    'Water glasses tilted on the table.',
    'Ice & lemon cleared and emptied for the following day.',
    'Wipe all condiments (olive oil, balsamic vinegar, chili oil, tabasco).',
    'Wiping and polishing duties done.',
    'POS and printers turned off.',
    'Close all umbrellas in Giardino.',
    'Close all curtains before leaving.',
    'Closing manager has seen every lamp collected and on charge.',
    'Re-check closing checklist.'
  ]
};
// Housekeeping — from the monthly opening/closing sheets Jins Thomas sent 16 Dec 2026.
// Same table (foh_checklists), same tick + Employee-ID sign-off; area='Housekeeping'.
// Each item is 'Task — what to do'; the part before ' — ' shows in bold.
var CHK_HK_ITEMS={
  opening:[
    'Office cleaning — Wipe desks, chairs and common surfaces; empty trash bins.',
    'Laundry receiving — Receive and check laundry items; sort and record linen; store laundry in the designated area.',
    'Plant maintenance — Water all plants; remove dry leaves; maintain plant appearance.',
    'Toilet arrangement & cleaning — Arrange toiletries neatly (hand towels, tissue and soap); mop floors and wipe mirrors.',
    'Guest towel preparation — Fold wet towels neatly for guest use; refill towel shelves as required.',
    'Staff cafeteria & locker room cleaning — Clean tables, chairs and pantry counters; wash sinks and wipe appliances; clean locker room benches; empty trash bins.',
    'Entrance monitoring — Check the entrance every 30 minutes; clean glass doors and handles; keep the entrance tidy and presentable.'
  ],
  closing:[
    'Linen & towels — Fold clean, dry towels neatly and store them in the designated area.',
    'Floor cleaning — Sweep all assigned floor areas thoroughly.',
    'Plant maintenance — Remove dry leaves from all plants; clean plant pots and surrounding floor area.',
    'Toilet cleaning & monitoring — Keep toilets clean, dry and odor-free; refill tissue paper, hand soap, hand towels and air freshener.',
    'Entrance monitoring — Check the main entrance every 30 minutes; ensure cleanliness, safety and proper closure.',
    'Cafeteria & locker room — After staff dinner, clean and sanitize tables, chairs and countertops; sweep and mop cafeteria floors; clean staff locker room floors.',
    'End-of-shift duties — Conduct a final inspection of all assigned areas.'
  ]
};
var CHK_AREAS={ Restaurant:CHK_ITEMS, Housekeeping:CHK_HK_ITEMS };
function chkInit(){ if(!state.checklist) state.checklist={date:null,type:'opening',area:'Restaurant',row:null,verifiers:null,channel:null,view:'checklist'}; if(!CHK_AREAS[state.checklist.area]) state.checklist.area='Restaurant'; return state.checklist; }
function chkList(){ var C=chkInit(); return CHK_AREAS[C.area][C.type]; }
function chkItemHtml(it){ var k=it.indexOf(' — '); return k>0 ? '<b>'+chkEsc(it.slice(0,k))+'</b> — '+chkEsc(it.slice(k+3)) : chkEsc(it); }
function chkSetArea(a){
  var C=chkInit(); if(!CHK_AREAS[a] || (C.area===a && C.view!=='history')) return;
  var wasHist=(C.view==='history'); C.area=a;
  chkAreaUI();
  if(wasHist){ chkShowHistory(); return; }
  C.view='checklist'; chkExitHistoryUI(); chkLoad(); chkSubscribe();
}
function chkAreaUI(){
  var C=chkInit();
  var ti=document.getElementById('chk-title'); if(ti) ti.textContent=C.area+' Checklist';
  var ar=document.getElementById('chk-area-rest'), ah=document.getElementById('chk-area-hk');
  if(ar) ar.className='chk-area'+(C.area==='Restaurant'?' active':'');
  if(ah) ah.className='chk-area'+(C.area==='Housekeeping'?' active':'');
}
function chkEsc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
// Operational night, matching the closing report (foh-closing.js clToday): service runs
// past midnight, so a closing signed before 6 AM Dubai belongs to the PREVIOUS calendar
// day (the night that just ended) — not the next day, when we may be closed. The date
// (iso) uses the 6 h rollback; the hour (for the Opening/Closing default tab) stays the
// real Dubai hour so the tab still flips to Closing in the evening as before.
function chkToday(){
  // Single source of truth: the shared operational-night helper (common.js / RC).
  // iso = the business night (6 h Dubai rollback); hour = real Dubai hour so the
  // Opening/Closing default tab still flips in the evening exactly as before.
  var n=new Date();
  return {iso:RC.dubaiBusinessDate(n), hour:RC.dubaiWallClock(n).getHours()};
}
async function openChecklists(){
  var C=chkInit(); var t=chkToday(); C.date=t.iso; C.type=(t.hour>=16?'closing':'opening');
  document.getElementById('chk-modal').style.display='flex';
  chkAreaUI();
  await chkLoadVerifiers(); await chkLoad(); chkSubscribe();
}
async function chkLoadVerifiers(){
  var C=chkInit(); if(C.verifiers) return;
  // Who may sign off the checklist: Management, Head Waiter, and Supervisors.
  // "Supervisor" is a ROLE (e.g. "Restaurant Supervisor"), not a section, so we
  // fetch active staff and match on section OR role (future-proof for any new
  // supervisor title). ~28 rows — cheap to filter client-side.
  try{
    var res=await sb.from('foh_staff').select('name,role,section,emp_id').eq('active',true);
    C.verifiers=(res.data||[]).filter(function(s){
      if(!s.emp_id) return false;
      var sec=String(s.section||''), role=String(s.role||'');
      return sec==='Management' || sec==='Head Waiter' || /supervisor/i.test(role) || /supervisor/i.test(sec);
    });
  }catch(e){ C.verifiers=[]; }
}
async function chkLoad(){
  var C=chkInit();
  C.loadFailed=false;
  var la=C.area, lt=C.type, lf=false, lrow=null;
  try{ var res=await sb.from('foh_checklists').select('*').eq('check_date',C.date).eq('shift_type',lt).eq('area',la).limit(1); if(res.error) lf=true; lrow=(res.data&&res.data.length)?res.data[0]:null; }catch(e){ lrow=null; lf=true; }
  if(C.area!==la || C.type!==lt) return; // switched while loading: the newer load paints
  C.row=lrow; C.loadFailed=lf;
  if(C.loadFailed) toast('Could not load this checklist — close and reopen before ticking, or the saved ticks could be overwritten.', true);
  chkRender();
}
function chkSetType(t){ var C=chkInit(); if(C.type===t && C.view!=='history') return; C.view='checklist'; C.type=t; chkExitHistoryUI(); chkLoad(); chkSubscribe(); }
async function chkToggle(i){
  var C=chkInit();
  if(C.loadFailed){ toast('Checklist did not load — close and reopen it before ticking.', true); return; }
  var hadRow=!!C.row;
  var prevChecked=Object.assign({}, (C.row&&C.row.checked)||{});
  var checked=Object.assign({}, prevChecked);
  if(checked[i]) delete checked[i]; else checked[i]=true;
  if(!C.row) C.row={check_date:C.date, shift_type:C.type, area:C.area, checked:checked}; else C.row.checked=checked;
  chkRenderItems();
  var saveArea=C.area, saveType=C.type;
  var res=await sb.from('foh_checklists').upsert({check_date:C.date, shift_type:saveType, area:saveArea, checked:checked, updated_at:new Date().toISOString()},{onConflict:'check_date,shift_type,area'});
  if(res.error){
    if(C.area!==saveArea || C.type!==saveType){ toast('Checklist not saved — check connection and tap again.', true); return; }
    console.error('chk save',res.error);
    // Revert the optimistic tick so the checklist matches the server — a failed
    // upsert (RLS/network) used to leave the box ticked though nothing saved.
    if(hadRow){ C.row.checked=prevChecked; } else { C.row=null; }
    chkRenderItems();
    if(res.error.code==='PGRST205'||res.error.code==='PGRST204'){ alert('Run foh-checklists-schema.sql in Supabase first.'); }
    else { toast('Checklist not saved — check connection and tap again.', true); }
  }
}
async function chkSign(){
  var C=chkInit(); var inp=document.getElementById('chk-empid'); var raw=(inp?inp.value:'').trim();
  var errEl=document.getElementById('chk-sign-err'); if(errEl) errEl.textContent='';
  if(!raw){ if(errEl) errEl.textContent='Enter your Employee ID.'; return; }
  await chkLoadVerifiers();
  var ri=parseInt(raw,10);
  var match=(C.verifiers||[]).filter(function(s){ return s.emp_id===raw || (!isNaN(ri) && parseInt(s.emp_id,10)===ri); })[0];
  if(!match){ var mn=await fohMasterName(raw); if(mn) match={ emp_id:raw, name:mn, role:'Master' }; }
  if(!match){ if(errEl) errEl.textContent='ID not recognised or not authorised to sign off.'; return; }
  var payload={ check_date:C.date, shift_type:C.type, area:C.area, checked:(C.row&&C.row.checked)||{}, verified_emp_id:match.emp_id, verified_name:match.name, verified_role:match.role, verified_at:new Date().toISOString(), updated_at:new Date().toISOString() };
  var res=await sb.from('foh_checklists').upsert(payload,{onConflict:'check_date,shift_type,area'});
  if(res.error){ if(errEl) errEl.textContent='Could not save: '+res.error.message; return; }
  C.row=Object.assign({}, C.row||{}, payload); chkRender();
  if(typeof toast==='function') toast('Signed off ✓');
}
function chkSubscribe(){
  var C=chkInit(); chkUnsub();
  try{ C.channel=sb.channel('chk-'+C.date+'-'+C.type+'-'+C.area).on('postgres_changes',{event:'*',schema:'public',table:'foh_checklists',filter:'check_date=eq.'+C.date}, function(p){ var r=p.new; if(r && r.shift_type===C.type && r.area===C.area){ C.row=r; if(C.view!=='history') chkRender(); } }).subscribe(); }catch(e){}
}
function chkUnsub(){ var C=chkInit(); if(C.channel){ try{ sb.removeChannel(C.channel); }catch(e){} C.channel=null; } }
function chkClose(){ chkUnsub(); document.getElementById('chk-modal').style.display='none'; }
function chkRenderItems(){
  var C=chkInit(), items=chkList(), checked=(C.row&&C.row.checked)||{}, done=0;
  var box=document.getElementById('chk-items'); if(!box) return;
  box.innerHTML=items.map(function(it,i){ var on=!!checked[i]; if(on) done++; return '<label class="chk-item'+(on?' chk-on':'')+'"><input type="checkbox" '+(on?'checked':'')+' onchange="chkToggle('+i+')"><span class="chk-box"></span><span class="chk-txt">'+chkItemHtml(it)+'</span></label>'; }).join('');
  var pe=document.getElementById('chk-progress'); if(pe) pe.textContent=done+' / '+items.length+' done';
}
function chkRender(){
  var C=chkInit();
  C.view='checklist'; chkExitHistoryUI();
  var de=document.getElementById('chk-date'); if(de) de.textContent=new Date(C.date+'T12:00:00').toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long'});
  var to=document.getElementById('chk-tab-open'), tc=document.getElementById('chk-tab-close');
  if(to) to.className='chk-tab'+(C.type==='opening'?' active':''); if(tc) tc.className='chk-tab'+(C.type==='closing'?' active':'');
  chkRenderItems();
  var so=document.getElementById('chk-signoff'); if(!so) return;
  if(C.row && C.row.verified_name){
    so.innerHTML='<div class="chk-signed">&#10003; Verified by <b>'+chkEsc(C.row.verified_name)+'</b> ('+chkEsc(C.row.verified_role||'')+(C.row.verified_emp_id?' &middot; ID '+chkEsc(C.row.verified_emp_id):'')+')<br><span>'+(C.row.verified_at?new Date(C.row.verified_at).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'')+'</span><div class="chk-resign" onclick="chkResign()">Re-sign</div></div>';
  } else if(!document.getElementById('chk-empid')){
    so.innerHTML='<div class="chk-sign-lbl">Manager / Head Waiter / Supervisor — sign off</div><div class="chk-sign-row"><input id="chk-empid" inputmode="numeric" placeholder="Employee ID" class="chk-empid"><button class="chk-sign-btn" onclick="chkSign()">Sign off</button></div><div id="chk-sign-err" class="chk-sign-err"></div>';
  }
}
function chkResign(){ var C=chkInit(); if(C.row){ C.row=Object.assign({},C.row,{verified_name:null}); } chkRender(); }
// --- Checklist history (read-only track record of the last 14 nights) ---
function chkExitHistoryUI(){
  var ib=document.getElementById('chk-items'); if(ib) ib.style.display='';
  var hb=document.getElementById('chk-history'); if(hb) hb.style.display='none';
  var fb=document.getElementById('chk-foot'); if(fb) fb.style.display='';
  var th=document.getElementById('chk-tab-hist'); if(th) th.className='chk-tab';
}
function chkDateMinus(iso,n){ var p=iso.split('-'); var d=new Date(+p[0], +p[1]-1, +p[2]-n); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
function chkHistDateLabel(iso){ var p=iso.split('-'); var d=new Date(+p[0], +p[1]-1, +p[2]); return d.toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'}); }
function chkHistTime(ts){ try{ return new Date(ts).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}); }catch(e){ return ''; } }
// Full date+time of the sign-off, so a closing signed in the early hours (after midnight)
// is plainly visible against the operational night it belongs to.
function chkSignStamp(ts){ try{ return new Date(ts).toLocaleString('en-GB',{weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}); }catch(e){ return ''; } }
function chkCountDone(row){ var c=(row&&row.checked)||{}, n=0; for(var k in c){ if(c[k]) n++; } return n; }
function chkHistCell(label,row,total){
  if(!row){ return '<div class="chk-h-cell chk-h-missing"><span class="chk-h-shift">'+label+'</span><span class="chk-h-prog">&mdash;</span><span class="chk-h-stat">Not started</span></div>'; }
  var done=chkCountDone(row), complete=done>=total, signed=!!row.verified_name;
  var cls=signed?'chk-h-signed':(complete?'chk-h-done':'chk-h-partial');
  var stat=signed?('&#10003; '+chkEsc(row.verified_name)+(row.verified_emp_id?' &middot; ID '+chkEsc(row.verified_emp_id):'')+(row.verified_at?'<br><span class="chk-h-when">Signed '+chkSignStamp(row.verified_at)+'</span>':'')):(complete?'Done &middot; not signed off':'Not signed off');
  return '<div class="chk-h-cell '+cls+'"><span class="chk-h-shift">'+label+'</span><span class="chk-h-prog">'+done+'/'+total+'</span><span class="chk-h-stat">'+stat+'</span></div>';
}
function chkRenderHistory(rows,todayISO){
  var byDate={};
  (rows||[]).forEach(function(r){ var d=String(r.check_date).slice(0,10); if(!byDate[d]) byDate[d]={}; byDate[d][r.shift_type]=r; });
  var C=chkInit(), openTot=CHK_AREAS[C.area].opening.length, closeTot=CHK_AREAS[C.area].closing.length, out=[];
  for(var i=0;i<14;i++){
    var d=chkDateMinus(todayISO,i), day=byDate[d]||{};
    out.push('<div class="chk-h-day"><div class="chk-h-date">'+chkHistDateLabel(d)+(i===0?' <span class="chk-h-today">Today</span>':'')+'</div>'+chkHistCell('Opening',day.opening,openTot)+chkHistCell('Closing',day.closing,closeTot)+'</div>');
  }
  document.getElementById('chk-history').innerHTML=out.join('');
}
async function chkShowHistory(){
  var C=chkInit(); C.view='history';
  var to=document.getElementById('chk-tab-open'), tc=document.getElementById('chk-tab-close'), th=document.getElementById('chk-tab-hist');
  if(to) to.className='chk-tab'; if(tc) tc.className='chk-tab'; if(th) th.className='chk-tab active';
  var ib=document.getElementById('chk-items'); if(ib) ib.style.display='none';
  var fb=document.getElementById('chk-foot'); if(fb) fb.style.display='none';
  var pe=document.getElementById('chk-progress'); if(pe) pe.textContent='';
  var de=document.getElementById('chk-date'); if(de) de.textContent='Last 14 nights';
  var box=document.getElementById('chk-history'); if(!box) return; box.style.display=''; box.innerHTML='<div class="chk-h-msg">Loading last 14 nights&hellip;</div>';
  var t=chkToday(), fromISO=chkDateMinus(t.iso,13), res, histArea=C.area;
  try{ res=await sb.from('foh_checklists').select('check_date,shift_type,checked,verified_name,verified_emp_id,verified_at').eq('area',C.area).gte('check_date',fromISO).lte('check_date',t.iso).order('check_date',{ascending:false}); }catch(e){ res={error:e}; }
  if(C.view!=='history' || C.area!==histArea) return;
  if(!res||res.error){ box.innerHTML='<div class="chk-h-msg">Couldn&rsquo;t load history &mdash; check the connection and tap History again.</div>'; return; }
  chkRenderHistory(res.data,t.iso);
}

// -- INIT --
(async function init(){
  try{
    // Wait for the sliced module scripts (foh-events.js etc.) to be parsed before
    // anything here can call into them (e.g. loadFohAccess → switchTab → renderMain).
    if(document.readyState==='loading') await new Promise(function(r){ document.addEventListener('DOMContentLoaded', r, {once:true}); });
    showFohPublic();
    try{ localStorage.removeItem('rl_inapp'); }catch(e){}
    const { data } = await sb.auth.getSession();
    if(data && data.session){
      state.userEmail = data.session.user?.email || null;
      loadFohAccess();
    }
    sb.auth.onAuthStateChange((event)=>{
      if(event==='SIGNED_OUT') showFohPublic();
    });
  }catch(e){
    showFohPublic();
  }
})();
