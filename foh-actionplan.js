// ──────────────────────────────────────────────────────────────────────────
// ROBERTO'S 3.0 ACTION PLAN (ap*) — 16 Oct 2026.
//
// Amin's 10 points, the steps under each, who and when, and how we check every
// week that it is working. Built to the approved mock-up in
// "Robertos-3.0-Action-Plan.pptx" (16 Oct): overview, point page, Wednesday email.
//
// WHO SEES IT: the four emails in ap_settings.members (Francesco, Ouafaa, Amin,
// Justin). The LOCK is in the database — every ap_* table has RLS keyed on the
// signed-in email (actionplan-001-schema.sql). The 'actionplan' grant in
// app_users.modules only shows the card. Anyone else who reaches this screen
// reads zero rows and is told "No access".
//
// THE RULES (same in the email, ap-weekly):
//   point % = steps done ÷ steps in the point · plan % = all done ÷ all steps
//   Done = every step done · Late = an open step whose date has passed ·
//   Due this week = an open step due in the next 7 days · Not started = nothing
//   done and no date set · On track = otherwise.
//   A late step's date can only move with a reason (ap_move_date writes it as a
//   comment). Only Amin (ap_settings.approver) approves changes and the week.
//
// NUMBERS: never typed, except measures whose source is "Manual". The live ones
// are computed by the ap-weekly edge function (SevenRooms through the Kitchen
// sevenrooms-sync, rev_daily, google_reviews_daily) and stored in ap_measures +
// ap_snapshots, so the screen and the email always show the same figure.
// ──────────────────────────────────────────────────────────────────────────

var AP = { loaded: false, loading: false, noAccess: false, err: null, open: null, filter: 'dash',
           settings: null, points: [], steps: [], measures: [], snaps: [], results: [], comments: [], changes: [], weeks: [],
           busy: {}, moving: null, msg: null, refreshing: false,
           files: [], askFiles: null, upBusy: {} };   // files on steps (10 Nov 2026)

var AP_NAMES = { 'fguarracino@robertos.ae': 'Francesco', 'onafid@robertos.ae': 'Ouafaa', 'akadrie@skelmore.com': 'Amin', 'justin@skelmore.com': 'Justin', 'asacchi@skelmore.com': 'Andrea', 'ndragan@robertos.ae': 'Nicole', 'musti@robertos.ae': 'Mustafa' };
var AP_GROUPS = ['Standards', 'People', 'Business growth', 'Relaunch'];

function apEsc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; }); }
// Step detail (27 Nov 2026): `how` = "Enrico 3/5: his comment" NEWLINE "the action".
// One-line notes (older points) stay hidden, as before.
function apHowParts(st){ var t = String(st.how || '').trim(), i = t.indexOf(String.fromCharCode(10)); if(i === -1) return null; return { said: t.slice(0, i).trim(), act: t.slice(i + 1).trim() }; }
// Shown as two labelled rows, "What Enrico said" (score as a badge) and "How we fix it" (27 Nov 2026,
// Francesco picked it from a mock-up: the first version showed his words in small grey italics).
function apHowSaid(h){ var m = h.said.match(/^Enrico\s+(\d)\/5\s*:?\s*([\s\S]*)$/); return m ? { lbl: 'What Enrico said', score: m[1] + '/5', txt: m[2] } : { lbl: 'What was said', score: '', txt: h.said }; }
function apHowBlock(st){ var h = apHowParts(st); if(!h) return ''; var w = apHowSaid(h);
  return '<div class="ap-how">' + (w.txt ? '<div class="ap-how-row"><div class="ap-how-lbl">' + w.lbl + (w.score ? ' <span class="ap-how-score">' + apEsc(w.score) + '</span>' : '') + '</div><div class="ap-how-txt">' + apEsc(w.txt) + '</div></div>' : '')
    + (h.act ? '<div class="ap-how-row ap-how-fix"><div class="ap-how-lbl">How we fix it</div><div class="ap-how-txt">' + apEsc(h.act) + '</div></div>' : '') + '</div>'; }
function apHowPrint(st){ var h = apHowParts(st); if(!h) return ''; var w = apHowSaid(h);
  return (w.txt ? '<b>' + w.lbl + (w.score ? ' (' + apEsc(w.score) + ')' : '') + ':</b> ' + apEsc(w.txt) + '<br>' : '') + (h.act ? '<b>How we fix it:</b> ' + apEsc(h.act) : ''); }
// Grouped by audit area (27 Nov 2026): Does (owner) → Checks (checker confirms) → Approves (Justin, spend).
function apCanConfirm(s){ var me = String(apName(apMe()) || '').toLowerCase(); return (!!s.checker && !!me && String(s.checker).toLowerCase() === me) || (typeof fohIsAdmin === 'function' && fohIsAdmin()); }
// Point 11 costed steps (30 Nov 2026, DEV, Francesco). The ACCOUNTABLE person on every point 11 step is
// management: Ouafaa (GM) for the floor, Francesco for the kitchen (stored in the step's "Checks" field).
// The team member in "Owner" prepares the work but has no access to the plan; the manager ticks it.
// A step with someone in "Approves" costs money: the team prepares the proposal and quote, the manager
// approves it and sends it to Justin, Justin approves for Finance, the LPO is issued with the expected
// delivery date, the manager ticks Delivered. Nothing after delivery.
function apSpend(s){ return !!s.approver; }
function apFinWho(s){ return s.approver || 'Justin'; }
function apMgrWho(s){ return s.checker || 'Ouafaa'; }
function apAccountable(s){ return s.area ? apMgrWho(s) : (s.owner || ''); }
function apMoneyStage(s){
  if(!apSpend(s)) return '';
  if(s.done_at) return 'delivered';
  if(s.money_answer === 'no') return 'no';
  if(s.money_answer === 'yes') return s.lpo_at ? 'delivery' : 'lpo';
  if(s.quote_amount == null || s.money_answer === 'change') return 'quote';
  return 'fin';
}
function apAed(n){ return 'AED ' + Number(n).toLocaleString('en-GB'); }
function apDaysSince(ts){ return ts ? Math.max(0, Math.round((new Date(apToday() + 'T12:00:00Z') - new Date(String(ts).slice(0, 10) + 'T12:00:00Z')) / 864e5)) : 0; }
function apIsMe(name){ var me = String(apName(apMe()) || '').toLowerCase(); return (!!me && me === String(name || '').toLowerCase()) || (typeof fohIsAdmin === 'function' && fohIsAdmin()); }
function apMoneyBlock(s){
  var g = apMoneyStage(s), own = apEsc(s.owner || 'The team'), mgr = apEsc(apMgrWho(s)), fin = apEsc(apFinWho(s));
  var box = function(n, head, body, on, ok){ return '<div class="ap-mb' + (on ? ' ap-mb-on' : '') + (ok ? ' ap-mb-ok' : '') + '"><b>' + n + ' &middot; ' + head + '</b><div>' + body + '</div></div>'; };
  var changed = s.money_answer === 'change' ? '<span class="ap-red">' + fin + ' asked for a change' + (s.money_note ? ': ' + apEsc(s.money_note) : '') + '</span><br>' : '';
  var b1 = g !== 'quote'
    ? mgr + ' approved and sent it ' + apDoneDate(s.quote_at) + ': <b>' + apAed(s.quote_amount) + '</b>'
    : changed + own + ' prepares it. ' + mgr + ' approves it and sends it to ' + fin + '.'
      + (apIsMe(apMgrWho(s)) ? '<br>AED <input id="ap-q-' + s.id + '" class="ap-in ap-qin" type="text" inputmode="decimal" placeholder="quote amount"> <button class="ap-btn ap-btn-main" onclick="apMoneyQuote(\'' + s.id + '\')">Approve and send to ' + fin + '</button>' : '')
      + '<br><span class="ap-small">Attach the proposal and the quote with + Add file</span>';
  var b2 = g === 'quote' ? 'Once ' + mgr + ' sends it'
    : g === 'fin' ? 'Waiting ' + apDaysSince(s.quote_at) + ' days' + (apIsMe(apFinWho(s))
        ? '<input id="ap-mn-' + s.id + '" class="ap-in ap-note" placeholder="Note (if Change it or No)"><div class="ap-btns">'
          + '<button class="ap-btn ap-btn-main" onclick="apMoneyAnswer(\'' + s.id + '\',\'yes\')">Approve</button>'
          + '<button class="ap-btn" onclick="apMoneyAnswer(\'' + s.id + '\',\'change\')">Change it</button>'
          + '<button class="ap-btn" onclick="apMoneyAnswer(\'' + s.id + '\',\'no\')">No</button></div>' : '')
    : g === 'no' ? '<span class="ap-red">Said no ' + apDoneDate(s.money_at) + (s.money_note ? ': ' + apEsc(s.money_note) : '') + '</span>'
    : 'Approved ' + apDoneDate(s.money_at);
  var b3 = g === 'lpo' ? 'LPO no. <input id="ap-lpo-' + s.id + '" class="ap-in ap-qin" placeholder="LPO"><br>Delivery expected <input id="ap-rb-' + s.id + '" class="ap-in" type="date"><div class="ap-btns"><button class="ap-btn ap-btn-main" onclick="apMoneyLpo(\'' + s.id + '\')">Save</button></div>'
    : g === 'delivery' ? 'LPO ' + apEsc(s.lpo_no || '-') + ' &middot; expected <b>' + (s.ready_by ? apDate(s.ready_by) : 'no date') + '</b><br>' + mgr + ' ticks <b>Delivered</b> when it arrives'
    : g === 'delivered' ? 'Delivered ' + apDoneDate(s.done_at) + (s.lpo_no ? ' &middot; LPO ' + apEsc(s.lpo_no) : '')
    : 'After ' + fin + ' approves';
  return '<div class="ap-money">'
    + box(1, 'Proposal and quote', b1, g === 'quote', g !== 'quote')
    + box(2, fin + ' approves (Finance)', b2, g === 'fin', s.money_answer === 'yes')
    + box(3, 'LPO and delivery', b3, g === 'lpo' || g === 'delivery', g === 'delivered') + '</div>';
}
function apMoneyStatus(s){
  var g = apMoneyStage(s), late = apStepLate(s);
  if(g === 'delivered') return '<span class="ap-st ap-st-ok">Delivered ' + apDoneDate(s.done_at) + '</span>';
  if(g === 'no') return '<span class="ap-st ap-st-late">' + apEsc(apFinWho(s)) + ' said no</span>';
  if(g === 'fin') return '<span class="ap-st ap-st-money">Waiting for ' + apEsc(apFinWho(s)) + ' to approve &middot; ' + apDaysSince(s.quote_at) + ' days</span>';
  if(g === 'lpo') return '<span class="ap-st ap-st-wait">Approved &middot; LPO to issue</span>';
  if(g === 'delivery') return '<span class="ap-st ap-st-wait">LPO issued &middot; ' + (s.ready_by ? 'delivery expected ' + apDate(s.ready_by) : 'no delivery date') + '</span>';
  return '<span class="ap-st">Proposal and quote to send &middot; </span>' + (s.due_date ? (late ? '<span class="ap-st ap-st-late">Late &middot; was due ' + apDate(s.due_date) + '</span>' : '<span class="ap-st">Due ' + apDate(s.due_date) + '</span>') : '<span class="ap-st ap-st-late">No date yet</span>');
}
function apAreaStep(s){
  var p = apHowParts(s), w = p ? apHowSaid(p) : null, late = apStepLate(s), sc = w && w.score ? parseInt(w.score, 10) : 0, st, spend = apSpend(s), g = apMoneyStage(s);
  if(spend) st = apMoneyStatus(s);
  else if(s.done_at) st = '<span class="ap-st ap-st-ok">Done ' + apDoneDate(s.done_at) + '</span>';
  else st = s.due_date ? (late ? '<span class="ap-st ap-st-late">Late &middot; was due ' + apDate(s.due_date) + '</span>' : '<span class="ap-st">Due ' + apDate(s.due_date) + '</span>') : '<span class="ap-st ap-st-late">No date yet</span>';
  var who = '<span class="ap-who ap-who-acc">Accountable: <b>' + apEsc(apAccountable(s)) + '</b></span>'
    + (s.owner ? '<span class="ap-who">Team: <b>' + apEsc(s.owner) + '</b></span>' : '')
    + (spend ? '<span class="ap-who ap-who-j">Finance: <b>' + apEsc(apFinWho(s)) + '</b></span>' : '');
  var canTick = !spend || g === 'delivery' || g === 'delivered';
  return '<div class="ap-step ap-astep"><input type="checkbox" class="ap-check" ' + (s.done_at ? 'checked ' : '') + (canTick ? '' : 'disabled title="Ticked when it is delivered" ') + 'onchange="apTick(\'' + s.id + '\',this.checked)" aria-label="' + (spend ? 'Delivered' : 'Done') + '">'
    + '<div class="ap-sbody"><div class="ap-astop"><div class="ap-stitle">' + apEsc(s.title) + apClip(apStepFiles(s.id).length) + '</div>' + (sc ? '<span class="ap-sc ap-sc' + sc + '">' + sc + '/5</span>' : '') + '</div>'
    + (p ? (w.txt ? '<div class="ap-asaid"><b>What Enrico said:</b> <i>' + apEsc(w.txt) + '</i></div>' : '') + (p.act ? '<div class="ap-afix"><b>How we fix it:</b> ' + apEsc(p.act) + '</div>' : '') : '')
    + '<div class="ap-awho">' + who + '</div><div class="ap-astatus">' + st + '</div>'
    + (spend ? apMoneyBlock(s) : '')
    + apActBlock(s) + apFilesBlock(s, false) + apEditors(s) + apMovePanel(s) + '</div></div>';
}
async function apMoneySave(id, o, said){
  var s = AP.steps.filter(function(x){ return x.id === id; })[0]; if(!s) return;
  var r = await sb.from('ap_steps').update(o).eq('id', id).select();
  if(r.error || !r.data || !r.data.length) return apFail('Could not save', r.error || 'no row changed');
  Object.assign(s, r.data[0]); apSay(said);
}
function apMoneyQuote(id){
  var el = document.getElementById('ap-q-' + id), v = el ? String(el.value).replace(/[\s,]/g, '') : '';
  if(!/^\d+(\.\d+)?$/.test(v)) return apFail('Not sent', { message: 'type the quote amount in AED, numbers only' });
  var now = new Date().toISOString();
  apMoneySave(id, { quote_amount: Number(v), quote_at: now, quote_by: apMe(), mgr_answer: 'yes', mgr_by: apMe(), mgr_at: now, mgr_note: null, money_answer: null, money_by: null, money_at: null, money_note: null }, 'Sent to Finance');
}
function apMoneyAnswer(id, ans){
  var el = document.getElementById('ap-mn-' + id), note = (ans !== 'yes' && el) ? (el.value.trim() || null) : null;
  apMoneySave(id, { money_answer: ans, money_by: apMe(), money_at: new Date().toISOString(), money_note: note }, ans === 'yes' ? 'Approved' : ans === 'no' ? 'Said no' : 'Change asked');
}
function apMoneyLpo(id){
  var n = document.getElementById('ap-lpo-' + id), d = document.getElementById('ap-rb-' + id);
  var no = n ? n.value.trim() : '', dt = d ? d.value : '';
  if(!no) return apFail('Not saved', { message: 'type the LPO number' });
  if(!dt) return apFail('Not saved', { message: 'pick the expected delivery date' });
  apMoneySave(id, { lpo_no: no, lpo_at: new Date().toISOString(), ready_by: dt }, 'LPO saved');
}
// The top of point 11: four plain lines, each opens to the steps with the accountable name (what Amin reads).
function apP11Summary(st){
  var free = st.filter(function(s){ return !apSpend(s); }), pay = st.filter(apSpend), stg = function(g){ return pay.filter(function(s){ return apMoneyStage(s) === g; }); };
  var fdone = free.filter(function(s){ return s.done_at; }), flate = free.filter(apStepLate);
  var wait = stg('fin'), ord = stg('lpo').concat(stg('delivery')), quote = stg('quote'), deliv = stg('delivered'), no = stg('no');
  var tot = wait.reduce(function(a, s){ return a + Number(s.quote_amount || 0); }, 0), old = wait.reduce(function(a, s){ return Math.max(a, apDaysSince(s.quote_at)); }, 0);
  var li = function(arr, f){ return arr.map(function(s){ return '<div class="ap-p11-mini"><span>' + apEsc(s.title) + ' &middot; <b>' + apEsc(apAccountable(s)) + '</b></span><span>' + f(s) + '</span></div>'; }).join(''); };
  var due = function(s){ return s.due_date ? (apStepLate(s) ? '<b class="ap-red">late, was due ' + apDate(s.due_date) + '</b>' : 'due ' + apDate(s.due_date)) : '<b class="ap-red">no date</b>'; };
  var row = function(n, cls, head, sub, inner){ return '<details class="ap-p11-row"><summary><span class="ap-p11-n ' + cls + '">' + n + '</span><span><b>' + head + '</b><br><span class="ap-small">' + sub + '</span></span></summary><div class="ap-p11-in">' + (inner || '<span class="ap-small">Nothing here yet.</span>') + '</div></details>'; };
  var lateBy = function(arr){ var a = []; arr.forEach(function(s){ var n = apAccountable(s); if(a.indexOf(n) === -1) a.push(n); }); return a.map(function(n){ return apEsc(n) + ' ' + arr.filter(function(s){ return apAccountable(s) === n; }).length; }).join(' &middot; '); };
  var qlate = quote.filter(function(s){ return apStepLate(s) || !s.due_date; });
  return '<style>' + AP_P11_CSS + '</style><div class="ap-card ap-p11"><div class="ap-p11-top">Summary</div>'
    + row(fdone.length + '/' + free.length, flate.length ? 'ap-p11-a' : 'ap-p11-g', 'Fixes with no cost', fdone.length + ' done' + (flate.length ? ' &middot; late: ' + lateBy(flate) : ' &middot; nothing late'),
        li(flate, due) + li(free.filter(function(s){ return !s.done_at && !apStepLate(s); }), due) + li(fdone, function(s){ return 'done ' + apDoneDate(s.done_at); }))
    + row(quote.length, qlate.length ? 'ap-p11-a' : 'ap-p11-g', 'Proposals and quotes to send', quote.length ? quote.length + ' to send' + (qlate.length ? ' &middot; late or no date: ' + lateBy(qlate) : '') : 'all sent', li(quote, due))
    + row(wait.length, 'ap-p11-b', 'Waiting for Justin (Finance)', wait.length ? wait.length + ' quote' + (wait.length > 1 ? 's' : '') + ' &middot; ' + apAed(tot) + ' &middot; oldest ' + old + ' days' : 'none waiting',
        li(wait, function(s){ return apAed(s.quote_amount) + ' &middot; ' + apDaysSince(s.quote_at) + ' days'; }))
    + row(ord.length, 'ap-p11-a', 'Approved, waiting for delivery', ord.length ? ord.map(function(s){ return apEsc(s.title) + (apMoneyStage(s) === 'lpo' ? ', LPO to issue' : s.ready_by ? ', expected ' + apDate(s.ready_by) : ''); }).join(' &middot; ') : 'nothing on order',
        li(ord, function(s){ return apMoneyStage(s) === 'lpo' ? '<b class="ap-red">LPO to issue</b>' : 'LPO ' + apEsc(s.lpo_no || '-') + ' &middot; expected ' + (s.ready_by ? apDate(s.ready_by) : 'no date'); }))
    + ((deliv.length || no.length) ? '<div class="ap-small ap-p11-foot">' + (deliv.length ? deliv.length + ' delivered' : '') + (no.length ? (deliv.length ? ' &middot; ' : '') + no.length + ' said no' : '') + '</div>' : '')
    + '</div>';
}
var AP_P11_CSS = '.ap-p11{padding:6px 0}.ap-p11-top{font-family:var(--font-serif);font-size:20px;color:var(--vino);padding:6px 14px 2px}'
  + '.ap-p11-row{border-top:1px solid var(--border,#E6DFE0)}.ap-p11-row>summary{list-style:none;cursor:pointer;display:flex;gap:12px;align-items:center;padding:10px 14px}.ap-p11-row>summary::-webkit-details-marker{display:none}'
  + '.ap-p11-n{flex:none;min-width:46px;height:46px;border-radius:23px;display:grid;place-items:center;font-weight:700;font-size:14px;padding:0 6px}'
  + '.ap-p11-g{background:#E3F0E6;color:#1F5A34}.ap-p11-a{background:#FFF3D6;color:#6B4A00}.ap-p11-b{background:#E1EAF4;color:#244A73}'
  + '.ap-p11-in{padding:0 14px 10px 72px}.ap-p11-mini{display:flex;justify-content:space-between;gap:10px;font-size:14px;border-top:1px dashed var(--border,#E6DFE0);padding:5px 0}.ap-p11-mini span:last-child{text-align:right;white-space:nowrap}'
  + '.ap-p11-foot{padding:6px 14px 4px}.ap-sec2{font-family:var(--font-serif);font-size:22px;color:var(--vino);margin:26px 0 2px}.ap-sec2-sub{font-size:14px;color:var(--text-light);margin-bottom:4px}'
  + '.ap-money{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:10px}.ap-mb{border:1px solid var(--border,#E6DFE0);border-radius:8px;padding:7px 9px;font-size:13px;min-width:0}'
  + '.ap-mb>b{display:block;font-size:12px;color:var(--text-light);margin-bottom:3px}.ap-mb-on{border-color:var(--vino);background:#FBF6F1}.ap-mb-on>b{color:var(--vino)}.ap-mb-ok{background:#EEF6F0;border-color:transparent}'
  + '.ap-who-acc{border-color:var(--vino)!important;background:#FBF6F1}.ap-qin{width:120px}.ap-note{width:100%;margin-top:6px}.ap-st-money{background:#E1EAF4;color:#244A73;border-radius:999px;padding:3px 10px}.ap-red{color:#B3261E}'
  + '@media(max-width:700px){.ap-money{grid-template-columns:1fr}.ap-p11-in{padding-left:14px}}';
function apAreaSteps(st){
  var out = [], areas = [];
  st.forEach(function(s){ var a = s.area || 'Other'; if(areas.indexOf(a) === -1) areas.push(a); });
  areas.forEach(function(a){
    var g = st.filter(function(s){ return (s.area || 'Other') === a; });
    var chk = g.map(function(s){ return s.checker; }).filter(Boolean), same = chk.length === g.length && chk.every(function(c){ return c === chk[0]; });
    var ok = g.filter(function(s){ return s.confirmed_at; }).length;
    out.push('<div class="ap-area-head"><h3>' + apEsc(a) + '</h3><span>' + g.length + (g.length === 1 ? ' item' : ' items') + (same ? ' &middot; accountable: ' + apEsc(chk[0]) : '') + ' &middot; ' + g.filter(function(s){ return s.done_at; }).length + ' done</span></div><div class="ap-card ap-steps">');
    g.forEach(function(s){ out.push(apAreaStep(s)); });
    out.push('</div>');
  });
  return out.join('');
}
function apPrintWho(s){ if(!s.checker) return apEsc(s.owner || ''); return 'Does ' + apEsc(s.owner || '-') + '<br>Checks ' + apEsc(s.checker) + (s.approver ? '<br>Approves ' + apEsc(s.approver) : ''); }
async function apConfirm(id, on){
  var s = AP.steps.filter(function(x){ return x.id === id; })[0]; if(!s) return;
  var r = await sb.from('ap_steps').update(on ? { confirmed_at: new Date().toISOString(), confirmed_by: apMe() } : { confirmed_at: null, confirmed_by: null }).eq('id', id).select();
  if(r.error || !r.data || !r.data.length) return apFail('Could not save', r.error || 'no row changed');
  Object.assign(s, r.data[0]); apSay(on ? 'Confirmed' : 'Confirmation removed');
}
function apMe(){ return String(state.userEmail || '').toLowerCase(); }
function apName(e){ e = String(e || '').toLowerCase(); return AP_NAMES[e] || e.split('@')[0]; }
function apToday(){ return new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10); }   // Dubai calendar date
function apAdd(d, n){ var x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
function apMonday(d){ var w = new Date(d + 'T12:00:00Z').getUTCDay(); return apAdd(d, -((w + 6) % 7)); }
function apDate(d){ if(!d) return ''; return new Date(String(d).slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }); }
function apDoneDate(ts){ return ts ? apDate(new Date(new Date(ts).getTime() + 4 * 3600e3).toISOString().slice(0, 10)) : ''; }
// ── My tasks ── who "me" is, by first name. An owner can be several people
// ("Andrea, Mustafa", "Andrea and Mustafa"), so each name in the box counts.
function apMyNames(){
  var out = [];
  [state.access && state.access.name, apName(apMe())].forEach(function(n){
    n = String(n || '').trim().toLowerCase().split(/\s+/)[0]; if(n && out.indexOf(n) === -1) out.push(n); });
  return out;
}
function apIsMine(s, mine){
  mine = mine || apMyNames(); var who = s.area ? (s.checker || '') : s.owner;   // point 11: the accountable manager (30 Nov 2026)
  if(!mine.length || !who) return false;
  return String(who).toLowerCase().split(/\s*(?:,|&|\/|\+|\band\b)\s*/).some(function(part){
    return mine.indexOf(part.trim().split(/\s+/)[0]) !== -1; });
}
function apMyOpen(){ var mine = apMyNames(); return AP.steps.filter(function(s){ return !s.done_at && apIsMine(s, mine); }); }
function apIsApprover(){ return !!(AP.settings && String(AP.settings.approver || '').toLowerCase() === apMe()); }
// A repaint rewrites the whole screen (renderMain). Anything half-typed would be
// lost — a comment draft, or an owner being typed when the auto-refresh lands —
// so every textarea draft, and the field that has focus, is carried across.
function apRepaint(){
  if(!(typeof state === 'object' && state.currentTab === 'actionplan' && typeof renderMain === 'function')) return;
  var keep = {}, act = document.activeElement, focusId = (act && act.id && act.id.indexOf('ap-') === 0) ? act.id : null, caret = null;
  document.querySelectorAll('.ap-wrap textarea[id^="ap-"]').forEach(function(el){ if(el.value) keep[el.id] = el.value; });
  if(focusId && act.tagName === 'INPUT'){ keep[focusId] = act.value; try{ caret = act.selectionStart; }catch(e){} }
  if(focusId && act.tagName === 'TEXTAREA'){ try{ caret = act.selectionStart; }catch(e){} }
  renderMain();
  Object.keys(keep).forEach(function(id){ var el = document.getElementById(id); if(el) el.value = keep[id]; });
  if(focusId){ var f = document.getElementById(focusId); if(f){ try{ f.focus(); if(caret != null && f.setSelectionRange) f.setSelectionRange(caret, caret); }catch(e){} } }
}

// ── status ────────────────────────────────────────────────────────────────
function apStepLate(s){ return !s.done_at && s.due_date && s.due_date < apToday(); }
function apStepSoon(s){ var t = apToday(); return !s.done_at && s.due_date && s.due_date >= t && s.due_date <= apAdd(t, 7); }
// Completed points (completed_at set) leave the working lists; they stay readable under Points -> Completed.
function apOpenPoints(){ return AP.points.filter(function(p){ return !p.completed_at; }).sort(function(a, b){ return a.num - b.num; }); }
function apDonePoints(){ return AP.points.filter(function(p){ return p.completed_at; }).sort(function(a, b){ return a.num - b.num; }); }
function apPointOpen(pid){ var p = AP.points.filter(function(x){ return x.id === pid; })[0]; return !(p && p.completed_at); }
function apCanClose(){ return apIsApprover() || (typeof fohIsAdmin === 'function' && fohIsAdmin()); }
async function apSetCompleted(pid, on){
  if(!apCanClose()) return;
  var p = AP.points.filter(function(x){ return x.id === pid; })[0]; if(!p) return;
  var st = apPointSteps(pid);
  if(on && st.some(function(s){ return !s.done_at; })){ AP.msg = { bad: true, text: 'Tick every step first. A point moves to Completed only when all its steps are done.' }; apRepaint(); return; }
  if(on && !confirm('Move point ' + p.num + ' to Completed? It leaves the working lists and can be brought back.')) return;
  var patch = on ? { completed_at: new Date().toISOString(), completed_by: apMe() } : { completed_at: null, completed_by: null };
  var r = await sb.rpc('ap_set_completed', { p_point: pid, p_on: !!on });
  if(r.error){ AP.msg = { bad: true, text: 'Not saved: ' + r.error.message }; apRepaint(); return; }
  Object.assign(p, patch);
  AP.msg = { text: on ? 'Point ' + p.num + ' moved to Completed' : 'Point ' + p.num + ' is back on the plan' };
  if(on){ AP.open = null; AP.filter = 'done'; }
  apRepaint();
}
function apPointSteps(pid){ return AP.steps.filter(function(s){ return s.point_id === pid; }).sort(function(a, b){ return a.sort - b.sort; }); }
function apPointStatus(steps){
  var done = steps.filter(function(s){ return s.done_at; }).length;
  if(steps.length && done === steps.length) return 'done';
  if(steps.some(apStepLate)) return 'late';
  if(steps.some(apStepSoon)) return 'soon';
  if(!done && !steps.some(function(s){ return s.due_date; })) return 'none';
  return 'ok';
}
var AP_PILL = { done: ['Done', 'ap-p-done'], late: ['Late', 'ap-p-late'], soon: ['Due this week', 'ap-p-soon'], ok: ['On track', 'ap-p-ok'], none: ['Not started', 'ap-p-none'] };
function apPill(st){ var p = AP_PILL[st]; return '<span class="ap-pill ' + p[1] + '">' + p[0] + '</span>'; }
function apPct(steps){ return steps.length ? Math.round(steps.filter(function(s){ return s.done_at; }).length / steps.length * 100) : 0; }
function apBar(pct){ return '<div class="ap-bar"><div style="width:' + pct + '%"></div></div>'; }

// ── load ──────────────────────────────────────────────────────────────────
async function apLoad(silent){
  if(AP.loading) return;
  AP.loading = true; if(!silent) AP.err = null;
  try{
    var r = await Promise.all([
      sb.from('ap_settings').select('*').eq('id', 1),
      sb.from('ap_points').select('*').order('num'),
      sb.from('ap_steps').select('*').order('sort'),
      sb.from('ap_measures').select('*').order('sort'),
      sb.from('ap_snapshots').select('*').order('week_start', { ascending: false }).limit(5000),
      sb.from('ap_results').select('*').order('created_at', { ascending: false }),
      sb.from('ap_comments').select('*').order('created_at', { ascending: false }),
      sb.from('ap_changes').select('*').order('created_at', { ascending: false }),
      sb.from('ap_weeks').select('*').order('week_start', { ascending: false })
    ]);
    var bad = r.filter(function(x){ return x.error; })[0];
    // Signed out (anon key) the tables refuse outright; that is the same answer.
    if(bad && (bad.error.code === '42501' || /permission denied/i.test(bad.error.message || ''))){ AP.noAccess = true; AP.loaded = true; return; }
    if(bad) throw new Error(bad.error.message);
    // RLS returns zero rows (not an error) to anyone not on the list.
    if(!r[0].data || !r[0].data.length){ AP.noAccess = true; AP.loaded = true; return; }
    AP.noAccess = false;
    AP.settings = r[0].data[0]; AP.points = r[1].data; AP.steps = r[2].data; AP.measures = r[3].data.filter(function(m){ return !m.hidden; });   // hidden = taken off the plan, kept in the table
    AP.snaps = r[4].data; AP.results = r[5].data; AP.comments = r[6].data; AP.changes = r[7].data; AP.weeks = r[8].data;
    try{
      var fr = await sb.from('ap_files').select('*').is('removed_at', null).order('created_at');
      if(!fr.error) AP.files = fr.data || [];
    }catch(e){}
    if(!AP.loaded && !AP.tabChosen) AP.filter = (AP_WANT_MINE || apMyOpen().length) ? 'mine' : 'dash';   // first open: straight to My tasks
    AP.loaded = true;
    setTimeout(apMaybeRefresh, 0);
    if(AP_WANT_FILE){ var wf = AP_WANT_FILE; AP_WANT_FILE = null; setTimeout(function(){ apOpenFileLink(wf); }, 0); }
  }catch(e){
    if(!silent || !AP.loaded) AP.err = (e && e.message) ? e.message : String(e);   // a failed background refresh keeps what is on screen
  }finally{
    AP.loading = false; apRepaint();
  }
}
function apFail(where, error){ AP.msg = { bad: true, text: where + ': ' + (error && error.message ? error.message : error) }; apRepaint(); }
function apDismiss(){ AP.msg = null; apRepaint(); }
function apSay(text, ms){ var m = { bad: false, text: text }; AP.msg = m; apRepaint(); setTimeout(function(){ if(AP.msg === m){ AP.msg = null; apRepaint(); } }, ms || 2500); }

// ── writes ────────────────────────────────────────────────────────────────
// Every write goes to the database first and the screen follows what it says.
async function apTick(id, on){
  var s = AP.steps.filter(function(x){ return x.id === id; })[0]; if(!s) return;
  var r = await sb.from('ap_steps').update(on ? { done_at: new Date().toISOString() } : { done_at: null, confirmed_at: null, confirmed_by: null }).eq('id', id).select();
  if(r.error || !r.data || !r.data.length) return apFail('Could not save the tick', r.error || 'no row changed');
  Object.assign(s, r.data[0]);
  if(on && !apIsApprover()) AP.askFiles = id; else if(!on && AP.askFiles === id) AP.askFiles = null;
  apSay(on ? 'Marked done' : 'Marked not done');
}

// ── FILES ON STEPS (10 Nov 2026) ──────────────────────────────────────────
// The owner ticks a step done and adds the file that shows it (the proposal,
// a photo, a menu). Amin sees a paperclip on the step, the point and the
// dashboard card, and opens the file here, page by page. Built to the mock-up
// "Plan Step Files" (claude.ai artifact, 10 Nov).
// Storage: private bucket 'ap-files', one row per file in ap_files. RLS: plan
// members read and add; only the person who added a file, or an Admin, can
// remove it, and remove only sets removed_at (the file stays in storage).
// Links are signed for one hour, so a copied link stops working.
var AP_MAX_MB = 20;
var AP_FILE_ACCEPT = '.pdf,image/*,.doc,.docx,.xls,.xlsx,.ppt,.pptx';
var AP_MIME = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', heif: 'image/heif',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
var AP_CLIP_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5 12.6 19.9a5.5 5.5 0 0 1-7.8-7.8l8.5-8.5a3.7 3.7 0 0 1 5.2 5.2l-8.5 8.5a1.8 1.8 0 0 1-2.6-2.6l7.8-7.8"/></svg>';
function apStepFiles(sid){ return (AP.files || []).filter(function(f){ return f.step_id === sid; }); }
function apPointFiles(pid){ var ids = apPointSteps(pid).map(function(s){ return s.id; }); return (AP.files || []).filter(function(f){ return ids.indexOf(f.step_id) !== -1; }); }
function apClip(n){ return n ? ' <span class="ap-clip" title="' + n + ' file' + (n === 1 ? '' : 's') + '">' + AP_CLIP_SVG + n + '</span>' : ''; }
function apExt(name){ var m = String(name || '').match(/\.([a-z0-9]{1,5})$/i); return m ? m[1].toLowerCase() : ''; }
function apKind(f){ var e = apExt(f.name), t = String(f.mime || ''); if(e === 'pdf' || t === 'application/pdf') return 'pdf'; if(/^image\//.test(t) || /^(jpe?g|png|webp|gif)$/.test(e)) return 'image'; return 'other'; }
function apFileSize(b){ b = Number(b) || 0; return b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; }
function apCanRemove(f){ return String(f.added_by || '').toLowerCase() === apMe() || (typeof fohIsAdmin === 'function' && fohIsAdmin()); }
function apFileInput(sid){ return '<input type="file" multiple accept="' + AP_FILE_ACCEPT + '" onchange="apUpload(\'' + sid + '\',this)"' + (AP.upBusy[sid] ? ' disabled' : '') + '>'; }

// The files under a step, and the way to add one. compact = My tasks: the
// "Add file" link only shows on a done step (the ask box covers the tick).
function apFilesBlock(s, compact){
  var fs = apStepFiles(s.id), busy = !!AP.upBusy[s.id];
  var ask = AP.askFiles === s.id && !!s.done_at;
  var h = '';
  if(fs.length) h += '<div class="ap-files">' + fs.map(function(f){
    return '<button class="ap-file" onclick="apView(\'' + f.id + '\')" aria-label="Open ' + apEsc(f.name) + '"><span class="ap-file-ic">' + apEsc(apExt(f.name).toUpperCase() || 'FILE') + '</span>'
      + '<span class="ap-file-meta"><span class="ap-file-n">' + apEsc(f.name) + '</span><span class="ap-file-s">' + apFileSize(f.size) + ' &middot; ' + apEsc(apName(f.added_by)) + ', ' + apDoneDate(f.created_at) + '</span></span></button>';
  }).join('') + '</div>';
  if(apIsApprover()) return h;   // Amin reads; the owners add
  if(ask){
    h += '<div class="ap-ask"><div><b>Add the file that shows it.</b> The proposal, a photo, a menu. Amin sees it on this step.</div>'
      + '<div class="ap-btns"><label class="ap-btn ap-btn-main ap-filebtn">' + (busy ? 'Uploading&hellip;' : (fs.length ? 'Add another file' : 'Add file')) + apFileInput(s.id) + '</label>'
      + '<button class="ap-btn" onclick="apAskClose()">' + (fs.length ? 'Done' : 'No file') + '</button></div></div>';
  } else if(!compact || s.done_at || busy){
    h += '<div class="ap-fileadd"><label class="ap-linkbtn ap-filelink">' + (busy ? 'Uploading&hellip;' : '+ Add file') + apFileInput(s.id) + '</label></div>';
  }
  return h;
}
function apAskClose(){ AP.askFiles = null; apRepaint(); }

// ── ACTION TAKEN, ON EVERY STEP (21 Dec 2026, asked through Send feedback) ──
// A note under the step saying what was done. It is an ap_comments row with
// step_id set, and its text starts with the step's name, the same way
// ap_move_date writes "Date moved for ...": the PDF, the Excel, the dashboard
// and the Wednesday email print comments as they are, so each one says which
// step it is about. On the step itself the opening words are taken off.
var AP_ACT_RE = /^Action taken on "[\s\S]*?": /;
function apIsAct(c){ return !!c.step_id && AP_ACT_RE.test(String(c.body || '')); }
function apStepActs(sid){ return AP.comments.filter(function(c){ return c.step_id === sid && apIsAct(c); }); }   // newest first, as loaded
function apActBlock(s){
  var h = apStepActs(s.id).map(function(c){
    return '<div class="ap-act"><span class="ap-act-l">Action taken &middot; ' + apEsc(apName(c.author_email)) + ', ' + apDoneDate(c.created_at) + '</span>' + apEsc(String(c.body).replace(AP_ACT_RE, '')) + '</div>';
  }).join('');
  if(apIsApprover()) return h;   // Amin reads; the owners write (same as files)
  var busy = !!(AP.actBusy && AP.actBusy[s.id]);
  if(AP.actOpen && AP.actOpen[s.id]){
    h += '<div class="ap-act-new"><textarea id="ap-act-' + s.id + '" class="ap-in ap-ta" rows="2" placeholder="What was done" aria-label="Action taken: ' + apEsc(s.title) + '"></textarea>'
      + '<div class="ap-btns"><button class="ap-btn ap-btn-main" ' + (busy ? 'disabled ' : '') + 'onclick="apActSave(\'' + s.id + '\')">' + (busy ? 'Saving&hellip;' : 'Save') + '</button>'
      + '<button class="ap-btn" ' + (busy ? 'disabled ' : '') + 'onclick="apActToggle(\'' + s.id + '\',false)">Cancel</button></div></div>';
  } else h += '<div class="ap-fileadd"><button class="ap-linkbtn ap-actlink" onclick="apActToggle(\'' + s.id + '\',true)">+ Action taken</button></div>';
  return h;
}
function apActToggle(sid, on){
  AP.actOpen = AP.actOpen || {}; AP.actOpen[sid] = on; apRepaint();
  if(on){ var el = document.getElementById('ap-act-' + sid); if(el) el.focus(); }
}
async function apActSave(sid){
  AP.actBusy = AP.actBusy || {}; if(AP.actBusy[sid]) return;
  var s = AP.steps.filter(function(x){ return x.id === sid; })[0], el = document.getElementById('ap-act-' + sid);
  var txt = el ? el.value.trim() : ''; if(!s) return;
  if(!txt) return apFail('Not saved', { message: 'write what was done first' });
  AP.actBusy[sid] = true; apRepaint();
  var r;
  try{ r = await sb.from('ap_comments').insert({ point_id: s.point_id, step_id: sid, author_email: apMe(), body: 'Action taken on "' + s.title + '": ' + txt }).select(); }
  catch(e){ r = { error: e }; }
  AP.actBusy[sid] = false;
  if(r.error || !r.data || !r.data.length) return apFail('Could not save the action taken', r.error || 'nothing saved');   // the words stay in the box
  // The minute refresh may have brought this row in already.
  if(!AP.comments.some(function(c){ return c.id === r.data[0].id; })) AP.comments.unshift(r.data[0]);
  AP.actOpen[sid] = false; apSay('Action taken saved');
}

async function apUpload(sid, input){
  var files = Array.prototype.slice.call((input && input.files) || []);
  try{ input.value = ''; }catch(e){}
  if(!files.length) return;
  var big = files.filter(function(f){ return f.size > AP_MAX_MB * 1048576; })[0];
  if(big) return apFail('Not added', big.name + ' is ' + apFileSize(big.size) + '. The limit is ' + AP_MAX_MB + ' MB a file: save it smaller and add it again');
  var bad = files.filter(function(f){ return !(f.type in invertMime()) && !AP_MIME[apExt(f.name)]; })[0];
  if(bad) return apFail('Not added', bad.name + ' is a kind of file the plan cannot hold. Use PDF, a photo, Word, Excel or PowerPoint');
  AP.upBusy[sid] = true; apRepaint();
  var added = 0;
  try{
    for(var i = 0; i < files.length; i++){
      var f = files[i];
      var type = AP_MIME[apExt(f.name)] || f.type;
      var safe = String(f.name).replace(/[^\w.\-]+/g, '_').slice(-80);
      var path = sid + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '-' + safe;
      var up = await sb.storage.from('ap-files').upload(path, f, { contentType: type, upsert: false });
      if(up.error) throw up.error;
      var r = await sb.from('ap_files').insert({ step_id: sid, name: f.name, path: path, size: f.size, mime: type, added_by: apMe() }).select();
      if(r.error || !r.data || !r.data.length) throw (r.error || new Error('the file went up but was not saved on the step'));
      AP.files.push(r.data[0]); added++;
    }
    AP.upBusy[sid] = false;
    apSay(added === 1 ? 'File added' : added + ' files added');
  }catch(e){
    AP.upBusy[sid] = false;
    apFail('Could not add ' + (files[added] ? files[added].name : 'the file') + (added ? ' (' + added + ' added before it stopped)' : ''), e);
  }
}
function invertMime(){ var o = {}; Object.keys(AP_MIME).forEach(function(k){ o[AP_MIME[k]] = k; }); return o; }

// ── the viewer: PDFs page by page (pdf.js, already used by Events), photos
//    as they are, Word/Excel/PowerPoint open in a new tab ──
var APV = { f: null, url: null, pdf: null, page: 1, n: 0, back: null, rm: false, err: null };
function apLoadPdfJs(){
  if(typeof peLoadPdfJs === 'function') return peLoadPdfJs();
  return new Promise(function(res, rej){
    if(window.pdfjsLib) return res(window.pdfjsLib);
    var s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
    s.onload = function(){ window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js'; res(window.pdfjsLib); };
    s.onerror = function(){ rej(new Error('the PDF reader could not load. Check the connection')); };
    document.head.appendChild(s);
  });
}
function apFileWhere(f){
  var s = AP.steps.filter(function(x){ return x.id === f.step_id; })[0] || {};
  var p = AP.points.filter(function(x){ return x.id === s.point_id; })[0] || {};
  return { s: s, p: p };
}
function apViewShell(){
  var v = document.getElementById('ap-viewer');
  if(!v){
    v = document.createElement('div'); v.id = 'ap-viewer'; v.className = 'ap-viewer'; v.setAttribute('role', 'dialog'); v.setAttribute('aria-modal', 'true');
    v.addEventListener('click', function(e){ if(e.target === v) apViewClose(); });
    document.body.appendChild(v);
  }
  var f = APV.f, w = apFileWhere(f), kind = apKind(f);
  var body;
  if(APV.err) body = '<div class="ap-v-msg">This file could not be opened: ' + apEsc(APV.err) + '</div>';
  else if(!APV.url) body = '<div class="ap-v-msg">Opening&hellip;</div>';
  else if(kind === 'pdf') body = APV.pdf ? '<canvas id="ap-v-canvas" aria-label="Page ' + APV.page + ' of ' + APV.n + '"></canvas>' : '<div class="ap-v-msg">Opening&hellip;</div>';
  else if(kind === 'image') body = '<img src="' + apEsc(APV.url) + '" alt="' + apEsc(f.name) + '">';
  else body = '<div class="ap-v-msg"><b>' + apEsc(f.name) + '</b><br>Word, Excel and PowerPoint files open in their own app.<div class="ap-btns" style="justify-content:center"><a class="ap-btn ap-btn-main" href="' + apEsc(APV.url) + '" target="_blank" rel="noopener">Open the file</a></div></div>';
  var foot = '';
  if(kind === 'pdf' && APV.pdf) foot += '<button class="ap-btn" onclick="apViewPage(-1)"' + (APV.page <= 1 ? ' disabled' : '') + '>Previous</button><span class="ap-v-pg">' + APV.page + ' / ' + APV.n + '</span><button class="ap-btn" onclick="apViewPage(1)"' + (APV.page >= APV.n ? ' disabled' : '') + '>Next</button>';
  var right = (APV.url && kind !== 'other' ? '<a class="ap-linkbtn" href="' + apEsc(APV.url) + '" target="_blank" rel="noopener">Open in a new tab</a>' : '')
    + (apCanRemove(f) ? (APV.rm ? '<button class="ap-btn ap-v-rm" onclick="apFileRemove()">Tap again to remove</button><button class="ap-btn" onclick="APV.rm=false;apViewShell()">Keep it</button>'
                                : '<button class="ap-linkbtn ap-v-rmlink" onclick="APV.rm=true;apViewShell()">Remove</button>') : '');
  v.innerHTML = '<div class="ap-v-box"><div class="ap-v-head"><div class="ap-v-title"><div class="ap-v-name" id="ap-v-name">' + apEsc(f.name) + '</div>'
    + '<div class="ap-v-meta">Added by ' + apEsc(apName(f.added_by)) + ' &middot; ' + apDoneDate(f.created_at) + (w.p.num ? ' &middot; ' + w.p.num + '. ' + apEsc(w.p.title) + ': ' + apEsc(w.s.title || '') : '') + '</div></div>'
    + '<button class="ap-btn" id="ap-v-close" onclick="apViewClose()">Close</button></div>'
    + '<div class="ap-v-body" id="ap-v-body">' + body + '</div>'
    + '<div class="ap-v-foot"><div class="ap-v-nav">' + foot + '</div><div class="ap-v-right">' + right + '</div></div></div>';
  v.setAttribute('aria-labelledby', 'ap-v-name');
  if(kind === 'pdf' && APV.pdf) apViewDraw();
}
async function apView(fid){
  var f = (AP.files || []).filter(function(x){ return x.id === fid; })[0];
  if(!f) return apFail('Could not open the file', 'it is no longer on the plan');
  APV = { f: f, url: null, pdf: null, page: 1, n: 0, back: document.activeElement, rm: false, err: null };
  apCss(); apViewShell();
  document.addEventListener('keydown', apViewKeys);
  try{ var c = document.getElementById('ap-v-close'); if(c) c.focus(); }catch(e){}
  try{
    var r = await sb.storage.from('ap-files').createSignedUrl(f.path, 3600);
    if(r.error || !r.data) throw (r.error || new Error('no link'));
    if(APV.f !== f) return;
    APV.url = r.data.signedUrl;
    if(apKind(f) === 'pdf'){
      apViewShell();
      var lib = await apLoadPdfJs();
      var doc = await lib.getDocument({ url: APV.url }).promise;
      if(APV.f !== f) return;
      APV.pdf = doc; APV.n = doc.numPages;
    }
  }catch(e){ APV.err = (e && e.message) ? e.message : String(e); }
  if(APV.f === f) apViewShell();
}
async function apViewDraw(){
  var cv = document.getElementById('ap-v-canvas'), box = document.getElementById('ap-v-body');
  if(!cv || !APV.pdf) return;
  var want = APV.page, page = await APV.pdf.getPage(want);
  if(want !== APV.page) return;
  var base = page.getViewport({ scale: 1 });
  var maxW = Math.max(200, (box ? box.clientWidth : 800) - 24), maxH = Math.max(200, (box ? box.clientHeight : 600) - 24);
  var scale = Math.min(maxW / base.width, maxH / base.height);
  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  var vp = page.getViewport({ scale: scale * dpr });
  cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
  cv.style.width = Math.floor(vp.width / dpr) + 'px'; cv.style.height = Math.floor(vp.height / dpr) + 'px';
  await page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
}
function apViewPage(d){ var n = APV.page + d; if(n < 1 || n > APV.n) return; APV.page = n; apViewShell(); }
function apViewKeys(e){
  if(!document.getElementById('ap-viewer')) return;
  if(e.key === 'Escape') apViewClose();
  else if(e.key === 'ArrowRight') apViewPage(1);
  else if(e.key === 'ArrowLeft') apViewPage(-1);
}
function apViewClose(){
  var v = document.getElementById('ap-viewer'); if(v) v.remove();
  document.removeEventListener('keydown', apViewKeys);
  var back = APV.back; APV = { f: null, url: null, pdf: null, page: 1, n: 0, back: null, rm: false, err: null };
  try{ if(back && back.focus && document.body.contains(back)) back.focus(); }catch(e){}
}
async function apFileRemove(){
  var f = APV.f; if(!f) return;
  var r = await sb.from('ap_files').update({ removed_at: new Date().toISOString(), removed_by: apMe() }).eq('id', f.id).select();
  if(r.error || !r.data || !r.data.length){ APV.rm = false; apViewShell(); return apFail('Could not remove the file', r.error || 'only the person who added it, or an Admin, can remove it'); }
  AP.files = AP.files.filter(function(x){ return x.id !== f.id; });
  apViewClose(); apSay('File removed');
}
// The Wednesday email links straight to a file: #actionplan/file/<id>
function apOpenFileLink(fid){
  var f = (AP.files || []).filter(function(x){ return x.id === fid; })[0];
  if(!f) return apFail('Could not open the file', 'it is no longer on the plan, or this login cannot see it');
  var w = apFileWhere(f); if(w.p.id){ AP.open = w.p.id; apRepaint(); }
  apView(fid);
}
// Checks / Approves (27 Nov 2026). Changing the checker moves the Confirm button to them.
async function apSetRole(id, field, v){
  if(field !== 'checker' && field !== 'approver') return;
  var o = {}; o[field] = String(v || '').trim() || null;
  var r = await sb.from('ap_steps').update(o).eq('id', id).select();
  if(r.error || !r.data || !r.data.length) return apFail('Could not save', r.error || 'no row changed');
  var s = AP.steps.filter(function(x){ return x.id === id; })[0]; Object.assign(s, r.data[0]); apSay(field === 'checker' ? 'Checker saved' : 'Approver saved'); apRepaint();
}
async function apSetOwner(id, v){
  var r = await sb.from('ap_steps').update({ owner: String(v || '').trim() || null }).eq('id', id).select();
  if(r.error || !r.data || !r.data.length) return apFail('Could not save the owner', r.error || 'no row changed');
  var s = AP.steps.filter(function(x){ return x.id === id; })[0]; Object.assign(s, r.data[0]); apSay('Owner saved');
}
async function apSetDate(id, v){
  var s = AP.steps.filter(function(x){ return x.id === id; })[0]; if(!s) return;
  if(apStepLate(s)){ AP.moving = { id: id, date: v || '' }; apRepaint(); return; }   // late → needs a reason
  var r = await sb.from('ap_steps').update({ due_date: v || null }).eq('id', id).select();
  if(r.error || !r.data || !r.data.length) return apFail('Could not save the date', r.error || 'no row changed');
  Object.assign(s, r.data[0]); apSay('Date saved');
}
async function apMoveLate(){
  var m = AP.moving; if(!m) return;
  var d = document.getElementById('ap-move-date'), w = document.getElementById('ap-move-why');
  var date = d ? d.value : '', why = w ? w.value.trim() : '';
  if(!date){ return apFail('New date', 'pick the new date'); }
  if(!why){ return apFail('Reason', 'a late step needs a reason before its date can move'); }
  var r = await sb.rpc('ap_move_date', { p_step: m.id, p_date: date, p_reason: why });
  if(r.error) return apFail('Could not move the date', r.error);
  AP.moving = null; await apLoad(); apSay('Date moved and the reason saved as a comment.');
}
function apCancelMove(){ AP.moving = null; apRepaint(); }
async function apAddComment(pid){
  var el = document.getElementById('ap-c-' + pid); var body = el ? el.value.trim() : ''; if(!body) return;
  var r = await sb.from('ap_comments').insert({ point_id: pid, author_email: apMe(), body: body }).select();
  if(r.error || !r.data || !r.data.length) return apFail('Could not save the comment', r.error || 'nothing saved');
  if(el) el.value = ''; AP.comments.unshift(r.data[0]); apSay('Comment added');
}
async function apPropose(pid){
  var el = document.getElementById('ap-x-' + pid); var p = el ? el.value.trim() : ''; if(!p) return;
  var r = await sb.from('ap_changes').insert({ point_id: pid, proposal: p, proposed_by: apMe() }).select();
  if(r.error || !r.data || !r.data.length) return apFail('Could not save the proposal', r.error || 'nothing saved');
  if(el) el.value = ''; AP.changes.unshift(r.data[0]); apSay('Sent to Amin for his OK');
}
async function apDecide(id, status){
  var r = await sb.from('ap_changes').update({ status: status }).eq('id', id).select();
  if(r.error || !r.data || !r.data.length) return apFail('Could not record the decision', r.error || 'only Amin can decide');
  var c = AP.changes.filter(function(x){ return x.id === id; })[0]; Object.assign(c, r.data[0]); apRepaint();
}
async function apAddResult(pid){
  var el = document.getElementById('ap-r-' + pid); var note = el ? el.value.trim() : ''; if(!note) return;
  var r = await sb.from('ap_results').insert({ point_id: pid, week_start: apMonday(apToday()), note: note, author_email: apMe() }).select();
  if(r.error || !r.data || !r.data.length) return apFail('Could not save the note', r.error || 'nothing saved');
  if(el) el.value = ''; AP.results.unshift(r.data[0]); apSay('Added to this week');
}
async function apSetManual(mid, v){
  var n = String(v).trim() === '' ? null : Number(v);
  if(n !== null && !isFinite(n)) return apFail('Number', 'that is not a number');
  var r = await sb.from('ap_measures').update({ current: n, updated_at: new Date().toISOString() }).eq('id', mid).select();
  if(r.error || !r.data || !r.data.length) return apFail('Could not save the number', r.error || 'only manual measures can be typed');
  var m = AP.measures.filter(function(x){ return x.id === mid; })[0]; Object.assign(m, r.data[0]); apSay('Number saved');
}
async function apWeek(status){
  var el = document.getElementById('ap-week-note'); var note = el ? el.value.trim() : '';
  if(status === 'changes' && !note) return apFail('Request changes', 'say what needs to change in the note');
  var r = await sb.from('ap_weeks').upsert({ week_start: apMonday(apToday()), status: status, note: note || null }, { onConflict: 'week_start' }).select();
  if(r.error || !r.data || !r.data.length) return apFail('Could not record the week', r.error || 'only Amin can approve the week');
  AP.askChanges = false;
  AP.weeks = AP.weeks.filter(function(w){ return w.week_start !== r.data[0].week_start; }); AP.weeks.unshift(r.data[0]); apSay(status === 'approved' ? 'Week approved' : 'Changes requested');
}
// opts.olderThan: only re-read the sources if the numbers are older than this
// many minutes (the function enforces it, floor 2). opts.quiet: no toast unless
// it fails — used when the plan opens and refreshes itself.
async function apCallWeekly(mode, opts){
  opts = opts || {};
  if(AP.refreshing) return;
  AP.refreshing = mode; apRepaint();
  try{
    var body = { mode: mode };
    if(opts.olderThan) body.ifOlderThanMinutes = opts.olderThan;
    var r = await sb.functions.invoke('ap-weekly', { body: body });
    if(r.error) throw r.error;
    if(!r.data || !r.data.ok) throw new Error((r.data && r.data.error) || 'no answer');
    if(mode === 'send') apSay('Weekly email sent to ' + (r.data.to || []).join(', ') + '.', 5000);
    else if(r.data.skipped){ if(!opts.quiet) apSay('Numbers are already up to date (read ' + apAgo(r.data.updated_at) + ').'); }
    else if(!opts.quiet) apSay('Numbers updated from the sources.');
    if(!r.data.skipped) await apLoad(true);
  }catch(e){ apFail(mode === 'send' ? 'Email not sent' : 'Numbers not updated', e); }
  finally{ AP.refreshing = false; apRepaint(); }
}
function apAgo(ts){
  if(!ts) return 'never';
  var m = Math.round((Date.now() - new Date(ts).getTime()) / 60000);
  if(m < 1) return 'just now'; if(m < 60) return m + ' min ago';
  var h = Math.round(m / 60); if(h < 24) return h + ' h ago';
  return apDoneDate(ts) + ' ' + new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai' });
}
// Newest moment the automatic numbers were read from their sources.
function apAutoRead(){ return AP.measures.filter(function(m){ return m.input === 'auto' && m.updated_at; }).map(function(m){ return m.updated_at; }).sort().pop() || null; }
// Opening the plan pulls fresh automatic numbers if they are over 3 hours old.
var AP_STALE_MIN = 180;
function apMaybeRefresh(){
  if(AP.autoAsked || AP.noAccess || AP.refreshing) return;
  AP.autoAsked = true;
  var t = apAutoRead();
  if(!t || Date.now() - new Date(t).getTime() > AP_STALE_MIN * 60000) apCallWeekly('refresh', { olderThan: AP_STALE_MIN, quiet: true });
}
function apOpen(pid){ AP.open = pid; AP.moving = null; AP.msg = null; apRepaint(); try{ window.scrollTo(0, 0); }catch(e){} }
function apFilter(f){ AP.filter = f; AP.tabChosen = true; apRepaint(); }
// Late tile on the dashboard: straight to the late steps, scrolled into view.
function apShowLate(){ AP.open = null; apFilter('late'); setTimeout(function(){ var el = document.querySelector('.ap-subtabs'); if(el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 0); }

// ── render ────────────────────────────────────────────────────────────────
function renderActionPlan(){
  apCss();
  if(!AP.loaded && !AP.loading && !AP.err) setTimeout(apLoad, 0);
  if(AP.err) return '<div class="ap-wrap"><div class="ap-sheet"><div class="ap-card ap-msg-bad">The plan could not be read: ' + apEsc(AP.err) + ' <button class="ap-btn" onclick="AP.err=null;apLoad()">Try again</button></div></div></div>';
  if(!AP.loaded) return '<div class="ap-wrap"><div class="ap-sheet"><div class="loading">Reading the plan&hellip;</div></div></div>';
  if(AP.noAccess) return '<div class="ap-wrap"><div class="ap-head"><div class="ap-kick">FOH App &middot; Executive</div><div class="ap-title">No access</div>'
    + '<div class="ap-sub">The Roberto\'s 3.0 action plan is private. Your login is not on its list &mdash; ask Francesco if you should be.</div></div></div>';
  // Errors stay until closed; a "Saved" goes by itself.
  var msg = AP.msg ? '<div class="ap-toast ' + (AP.msg.bad ? 'ap-msg-bad' : 'ap-msg-ok') + '" role="status">' + apEsc(AP.msg.text)
    + (AP.msg.bad ? ' <button class="ap-x" onclick="apDismiss()" aria-label="Close">&times;</button>' : '') + '</div>' : '';
  return '<div class="ap-wrap">' + apOwnersList() + '<div class="ap-sheet">' + (AP.open ? apPointPage(AP.open, '') : apOverview('')) + '</div>' + msg + '</div>';
}

// The plan week: Monday–Sunday, numbered from ap_settings.plan_start.
function apWeekInfo(){
  var wk = apMonday(apToday()), start = (AP.settings && AP.settings.plan_start) || wk;
  var n = Math.floor((Date.parse(wk) - Date.parse(start)) / (7 * 86400e3)) + 1;
  var end = apAdd(wk, 6), a = new Date(wk + 'T12:00:00Z'), b = new Date(end + 'T12:00:00Z');
  var range = a.getUTCMonth() === b.getUTCMonth() ? a.getUTCDate() + '–' + apDate(end) : apDate(wk) + ' – ' + apDate(end);
  return { wk: wk, n: n, range: range, start: start, w: AP.weeks.filter(function(x){ return x.week_start === wk; })[0] };
}
function apWeekPill(){
  var W = apWeekInfo(), w = W.w;
  var st = w ? ({ approved: 'approved', changes: 'changes asked', pending: 'awaiting approval' }[w.status]) : 'awaiting approval';
  return '<span class="ap-weekpill' + (w && w.status === 'approved' ? '' : ' ap-weekpill-wait') + '">' + (W.n >= 1 ? 'Week ' + W.n : 'Before week 1') + ' &middot; ' + st + '</span>';
}
// One slim line: which week, whether it is approved. Amin (ap_settings.approver)
// gets the two buttons; the note box opens only when he asks for changes.
function apApproveBar(){
  var W = apWeekInfo(), w = W.w, who = apName((AP.settings && AP.settings.approver) || '');
  var txt = W.n >= 1 ? '<b>Week ' + W.n + '</b> &middot; ' + W.range + ' &middot; ' : '<b>Before week 1</b> &middot; the plan starts ' + apDate(W.start) + ' &middot; ';
  if(w && w.status === 'approved') txt += 'approved by ' + apEsc(apName(w.approved_by)) + ', ' + apDoneDate(w.approved_at) + (w.note ? ' &mdash; &ldquo;' + apEsc(w.note) + '&rdquo;' : '');
  else if(w && w.status === 'changes') txt += '<span class="ap-red">changes asked</span> by ' + apEsc(apName(w.approved_by)) + ', ' + apDoneDate(w.approved_at) + (w.note ? ' &mdash; &ldquo;' + apEsc(w.note) + '&rdquo;' : '');
  else txt += 'waiting for ' + apEsc(who) + '\'s approval';
  var btns = '';
  if(apIsApprover() && !(w && w.status === 'approved')){
    btns = AP.askChanges
      ? '<div class="ap-ab-ask"><input id="ap-week-note" class="ap-in" placeholder="What needs to change?" autocomplete="off"><button class="btn-q" onclick="AP.askChanges=false;apRepaint()">Cancel</button><button class="btn-q main" onclick="apWeek(\'changes\')">Send</button></div>'
      : '<div class="ap-ab-btns"><button class="btn-q" onclick="AP.askChanges=true;apRepaint();setTimeout(function(){var e=document.getElementById(\'ap-week-note\');if(e)e.focus();},0)">Request changes</button><button class="btn-q main" onclick="apWeek(\'approved\')">Approve week</button></div>';
  }
  return '<div class="ap-approve"><div>' + txt + '</div>' + btns + '</div>';
}

function apOverview(msg){
  var all = AP.steps, done = all.filter(function(s){ return s.done_at; }).length, pct = apPct(all);
  var late = all.filter(apStepLate).length;
  var since = new Date(Date.now() - 7 * 86400e3).toISOString();
  var thisWeek = all.filter(function(s){ return s.done_at && s.done_at >= since && s.done_by !== 'seed'; }).length;
  var rel = (AP.settings && AP.settings.relaunch_date) || '2026-11-02';
  var days = Math.round((Date.parse(rel) - Date.parse(apToday())) / 86400e3);
  var members = ((AP.settings && AP.settings.members) || []).map(apName).join(' &middot; ');
  var h = [];
  h.push('<div class="ap-head"><div class="ap-head-row"><div><div class="ap-kick">FOH App &middot; Executive</div><div class="ap-title">Roberto\'s 3.0 action plan</div>'
    + '<div class="ap-sub">Private: ' + members + '</div></div>' + apWeekPill() + '</div></div>');
  h.push(msg);
  h.push('<div class="ap-kpis">'
    + '<div class="ap-kpi"><div class="l">Plan progress</div><div class="v">' + pct + '%</div>' + apBar(pct) + '</div>'
    + '<div class="ap-kpi"><div class="l">Steps done</div><div class="v">' + done + ' / ' + all.length + '</div><div class="s">' + thisWeek + ' this week</div></div>'
    + (late ? '<button class="ap-kpi ap-kpi-btn" onclick="apShowLate()" aria-label="See the ' + late + ' late steps"><div class="l">Late</div><div class="v ap-red">' + late + '</div><div class="s">steps past their date &middot; <span class="ap-kpi-see">see them &rsaquo;</span></div></button>'
            : '<div class="ap-kpi"><div class="l">Late</div><div class="v">0</div><div class="s">steps past their date</div></div>')
    + '<div class="ap-kpi"><div class="l">Relaunch</div><div class="v">' + apDate(rel) + '</div><div class="s">'
    + (days > 0 ? days + ' day' + (days === 1 ? '' : 's') + ' to go' : (days === 0 ? 'today' : 'done')) + '</div></div></div>');
  h.push(apApproveBar());
  var f = AP.filter;
  var tab = (f === 'all' || f === 'late' || f === 'week' || f === 'done') ? 'points' : f;
  var myN = apMyOpen().length, myLate = apMyOpen().filter(apStepLate).length;
  h.push('<div class="ap-tabs" role="tablist">' + [['mine', 'My tasks'], ['dash', 'Dashboard'], ['points', 'Points'], ['plan', 'Owners &amp; dates'], ['numbers', 'Data']].map(function(x){
    var badge = x[0] === 'mine' && myN ? ' <span class="ap-tcount' + (myLate ? ' late' : '') + '">' + myN + '</span>' : '';
    return '<button role="tab" class="' + (tab === x[0] ? 'on' : '') + '" onclick="apFilter(\'' + (x[0] === 'points' ? 'all' : x[0]) + '\')">' + x[1] + badge + '</button>'; }).join('') + '</div>');
  if(tab === 'points'){
    h.push('<div class="ap-subtabs">' + [['all', 'Open'], ['late', 'Late'], ['week', 'This week'], ['done', 'Completed']].map(function(x){
      var n = x[0] === 'done' ? apDonePoints().length : 0;
      return '<button class="' + (f === x[0] ? 'on' : '') + '" onclick="apFilter(\'' + x[0] + '\')">' + x[1] + (n ? ' <span class="ap-tcount">' + n + '</span>' : '') + '</button>'; }).join('') + '</div>');
    if(f === 'all'){
      h.push('<div class="ap-card ap-list">');
      apOpenPoints().forEach(function(p){
        var st = apPointSteps(p.id), pc = apPct(st);
        h.push('<button class="ap-row" onclick="apOpen(\'' + p.id + '\')"><span class="ap-num">' + p.num + '</span><span class="ap-ptitle">' + apEsc(p.title) + apClip(apPointFiles(p.id).length)
          + '<span class="ap-gtag">' + apEsc(p.group) + '</span></span>'
          + '<span class="ap-rowbar">' + apBar(pc) + '</span><span class="ap-pct">' + pc + '%</span>' + apPill(apPointStatus(st)) + '</button>');
      });
      h.push('</div>');
    } else if(f === 'done'){
      h.push(apCompletedList());
    } else h.push(apStepList(f));
  } else if(f === 'mine'){
    h.push(apMyTasks());
  } else if(f === 'dash'){
    h.push(apDashboard());
  } else if(f === 'numbers'){
    h.push(apNumbersView() + apAdminStrip());
  } else if(f === 'plan'){
    h.push(apPlanList());
  }
  return h.join('');
}

// Owner is free text (a step can belong to anyone), but typing the same person
// three ways breaks "My steps", so the box suggests the plan's people and every
// name already used.
function apCompletedList(){
  var pts = apDonePoints();
  if(!pts.length) return '<div class="ap-card ap-empty">No point is completed yet. When every step of a point is done, open it and press <b>Move to Completed</b>.</div>';
  var h = ['<div class="ap-card ap-list">'];
  pts.forEach(function(p){
    var st = apPointSteps(p.id);
    h.push('<button class="ap-row" onclick="apOpen(\'' + p.id + '\')"><span class="ap-num">' + p.num + '</span><span class="ap-ptitle">' + apEsc(p.title) + apClip(apPointFiles(p.id).length)
      + '<span class="ap-gtag">Completed ' + apDoneDate(p.completed_at) + (p.completed_by ? ' &middot; ' + apEsc(apName(p.completed_by)) : '') + '</span></span>'
      + '<span class="ap-rowbar">' + apBar(100) + '</span><span class="ap-pct">' + st.length + '/' + st.length + '</span>' + apPill('done') + '</button>');
  });
  h.push('</div><div class="ap-small ap-done-note">Completed points leave the working lists. Their steps, files and notes stay here, and they still count in the plan figures at the top.</div>');
  return h.join('');
}
function apOwnersList(){
  var seen = {}, out = [];
  ((AP.settings && AP.settings.members) || []).map(apName).concat(AP.steps.map(function(s){ return s.owner; }))
    .forEach(function(n){ n = String(n || '').trim(); if(n && !seen[n.toLowerCase()]){ seen[n.toLowerCase()] = 1; out.push(n); } });
  return '<datalist id="ap-owners">' + out.map(function(n){ return '<option value="' + apEsc(n) + '">'; }).join('') + '</datalist>';
}
function apEditors(s){
  return '<div class="ap-sedit"><label>Owner <input id="ap-o-' + s.id + '" class="ap-in" list="ap-owners" autocomplete="off" value="' + apEsc(s.owner || '') + '" placeholder="Who" onchange="apSetOwner(\'' + s.id + '\',this.value)"></label>'
    + (s.area ? '<label class="ap-lbl-new">Checks <input id="ap-c-' + s.id + '" class="ap-in" list="ap-owners" autocomplete="off" value="' + apEsc(s.checker || '') + '" placeholder="Who confirms" onchange="apSetRole(\'' + s.id + '\',\'checker\',this.value)"></label>'
      + '<label class="ap-lbl-new">Approves <input id="ap-a-' + s.id + '" class="ap-in" list="ap-owners" autocomplete="off" value="' + apEsc(s.approver || '') + '" placeholder="Only if it costs" onchange="apSetRole(\'' + s.id + '\',\'approver\',this.value)"></label>' : '')
    + '<label>Date <input id="ap-d-' + s.id + '" class="ap-in" type="date" value="' + apEsc(s.due_date || '') + '" onchange="apSetDate(\'' + s.id + '\',this.value)"></label></div>';
}
function apMovePanel(s){
  if(!(AP.moving && AP.moving.id === s.id)) return '';
  return '<div class="ap-move"><div class="ap-small"><b>This step is late.</b> Give it a new date and say why. The reason is saved as a comment.</div>'
    + '<label>New date <input id="ap-move-date" class="ap-in" type="date" value="' + apEsc(AP.moving.date) + '"></label>'
    + '<textarea id="ap-move-why" class="ap-in ap-ta" rows="2" placeholder="Why it moved"></textarea>'
    + '<div class="ap-btns"><button class="ap-btn ap-btn-main" onclick="apMoveLate()">Move the date</button><button class="ap-btn" onclick="apCancelMove()">Cancel</button></div></div>';
}
// Every step on one page, so owners and dates can be filled in one sitting.
function apPlanList(){
  var open = AP.steps.filter(function(s){ return !s.done_at && apPointOpen(s.point_id); });
  var set = open.filter(function(s){ return s.owner && s.due_date; }).length;
  var h = ['<div class="ap-card ap-plan-head"><b>' + set + ' of ' + open.length + '</b> open steps have an owner and a date.'
    + (set < open.length ? ' <span class="ap-small">Each box saves as soon as you leave it.</span>' : '') + '</div>'];
  [0].forEach(function(){   // one pass, points in 1-10 order (same as the overview)
    apOpenPoints().forEach(function(p){
      h.push('<div class="ap-group">' + p.num + '. ' + apEsc(p.title) + '</div><div class="ap-card ap-steps">');
      apPointSteps(p.id).forEach(function(s){
        var late = apStepLate(s);
        h.push('<div class="ap-step"><div class="ap-sbody"><div class="ap-stitle">' + apEsc(s.title) + (s.is_app ? ' <span class="ap-app">App</span>' : '') + apClip(apStepFiles(s.id).length) + '</div>'
          + (s.done_at ? '<div class="ap-ssub">Done ' + apDoneDate(s.done_at) + '</div>'
                       : (late ? '<div class="ap-ssub"><b class="ap-red">Late &middot; was due ' + apDate(s.due_date) + '</b></div>' : '') + apEditors(s) + apMovePanel(s))
          + apActBlock(s)
          + '</div></div>');
      });
      h.push('</div>');
    });
  });
  return h.join('');
}

function apStepList(f){
  var t = apToday();
  var pick = AP.steps.filter(function(s){
    if(!apPointOpen(s.point_id)) return false;
    if(f === 'late') return apStepLate(s);
    if(f === 'week') return !s.done_at && s.due_date && s.due_date <= apAdd(t, 7);
    return true;
  });
  if(!pick.length){
    var none = { late: 'Nothing is late.', week: 'No open step is due in the next 7 days.', }[f];
    return '<div class="ap-card ap-empty">' + none + '</div>';
  }
  var h = ['<div class="ap-card ap-list">'];
  AP.points.forEach(function(p){
    pick.filter(function(s){ return s.point_id === p.id; }).sort(function(a, b){ return a.sort - b.sort; }).forEach(function(s){
      h.push('<div class="ap-srow"><input type="checkbox" class="ap-check" ' + (s.done_at ? 'checked ' : '') + 'onchange="apTick(\'' + s.id + '\',this.checked)" aria-label="Done">'
        + '<button class="ap-slink" onclick="apOpen(\'' + p.id + '\')"><span class="ap-stitle">' + apEsc(s.title) + apClip(apStepFiles(s.id).length) + '</span><span class="ap-ssub">' + p.num + '. ' + apEsc(p.title)
        + (s.owner ? ' &middot; ' + apEsc(s.owner) : '') + (s.due_date ? ' &middot; ' + (apStepLate(s) ? '<b class="ap-red">was due ' + apDate(s.due_date) + '</b>' : 'due ' + apDate(s.due_date)) : '') + '</span></button></div>');
    });
  });
  h.push('</div>');
  return h.join('');
}

// Your own open steps by date: late, this week, coming up; done in the last 7
// days underneath so a wrong tick can be undone. Tick = done (same apTick as
// everywhere); the title opens the point.
function apMyTasks(){
  var mine = apMyNames(), t = apToday(), wk = apAdd(t, 7);
  var since = new Date(Date.now() - 7 * 86400e3).toISOString();
  var all = AP.steps.filter(function(s){ return apIsMine(s, mine); });
  var byDate = function(a, b){ return String(a.due_date || '9999').localeCompare(String(b.due_date || '9999')) || (a.sort - b.sort); };
  var open = all.filter(function(s){ return !s.done_at; }).sort(byDate);
  var groups = [
    ['Late', open.filter(apStepLate)],
    ['This week', open.filter(function(s){ return !apStepLate(s) && s.due_date && s.due_date <= wk; })],
    ['Coming up', open.filter(function(s){ return !apStepLate(s) && !(s.due_date && s.due_date <= wk); })],
    ['Done in the last 7 days', all.filter(function(s){ return s.done_at && s.done_at >= since; }).sort(function(a, b){ return String(b.done_at).localeCompare(String(a.done_at)); })]
  ];
  var who = (mine[0] || '').replace(/^./, function(c){ return c.toUpperCase(); });
  var h = ['<div class="ap-my-head">' + (open.length ? '<b>' + open.length + '</b> open step' + (open.length === 1 ? '' : 's') + ' for ' + apEsc(who) : 'No open steps for ' + apEsc(who) + '.')
    + ' <span class="ap-small">&middot; <a href="' + apEsc(location.origin + location.pathname) + '#actionplan/mine" title="Bookmark this to open your tasks straight away">Your direct link</a></span></div>'];
  if(!all.length) h.push('<div class="ap-card ap-empty">No step has your name as owner yet. Owners are set in <b>Owners &amp; dates</b>.</div>');
  groups.forEach(function(g){
    if(!g[1].length) return;
    h.push('<div class="ap-group' + (g[0] === 'Late' ? ' ap-red' : '') + '">' + g[0] + '</div><div class="ap-card ap-list ap-my">');
    g[1].forEach(function(s){
      var p = AP.points.filter(function(x){ return x.id === s.point_id; })[0] || { num: '', title: '' };
      var others = s.area ? (s.owner ? ['team: ' + s.owner] : []) : String(s.owner || '').split(/\s*(?:,|&|\/|\+|\band\b)\s*/).filter(function(n){ return n && mine.indexOf(n.trim().toLowerCase().split(/\s+/)[0]) === -1; });
      var date = s.done_at ? 'done ' + apDoneDate(s.done_at) : (s.due_date ? (apStepLate(s) ? '<b class="ap-red">was due ' + apDate(s.due_date) + '</b>' : apDate(s.due_date)) : 'no date');
      h.push('<div class="ap-srow"><input type="checkbox" class="ap-check" ' + (s.done_at ? 'checked ' : '') + 'onchange="apTick(\'' + s.id + '\',this.checked)" aria-label="Done: ' + apEsc(s.title) + '">'
        + '<button class="ap-slink" onclick="apOpen(\'' + s.point_id + '\')"><span class="ap-stitle">' + apEsc(s.title) + apClip(apStepFiles(s.id).length) + '</span><span class="ap-ssub">' + p.num + '. ' + apEsc(p.title)
        + (others.length ? ' &middot; with ' + apEsc(others.join(', ')) : '') + '</span></button><span class="ap-mydate">' + date + '</span></div>');
      var fb = apActBlock(s) + apFilesBlock(s, true); if(fb) h.push('<div class="ap-srow-files">' + fb + '</div>');
    });
    h.push('</div>');
  });
  return h.join('');
}

function apWeekPanel(){
  var wk = apMonday(apToday());
  var w = AP.weeks.filter(function(x){ return x.week_start === wk; })[0];
  var said = w ? '<div class="ap-small">' + ({ approved: 'Approved', changes: 'Changes requested', pending: 'Pending' }[w.status]) + ' by ' + apEsc(apName(w.approved_by)) + ' &middot; '
    + apDoneDate(w.approved_at) + (w.note ? ' &mdash; &ldquo;' + apEsc(w.note) + '&rdquo;' : '') + '</div>' : '';
  if(!apIsApprover()) return w ? '<div class="ap-card ap-week">' + said + '</div>' : '';
  return '<div class="ap-card ap-week"><div class="ap-lbl">This week &middot; ' + apDate(wk) + '</div>' + said
    + '<textarea id="ap-week-note" class="ap-in ap-ta" rows="2" placeholder="Note (needed for Request changes)"></textarea>'
    + '<div class="ap-btns"><button class="ap-btn ap-btn-main" onclick="apWeek(\'approved\')">Approve week</button><button class="ap-btn" onclick="apWeek(\'changes\')">Request changes</button></div></div>';
}

function apAdminStrip(){
  var rec = ((AP.settings && AP.settings.recipients) || []).join(', ');
  var upd = AP.measures.map(function(m){ return m.updated_at; }).filter(Boolean).sort().pop();
  var h = '<details class="ap-more"><summary>Numbers and the Wednesday email</summary><div class="ap-small">'
    + 'Live numbers last updated ' + (upd ? apDoneDate(upd) + ' ' + new Date(upd).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai' }) : 'never') + '. '
    + 'They update every Wednesday at 09:00 before the email, or now with the button. '
    + 'The Wednesday email goes to: <b>' + apEsc(rec || 'nobody') + '</b>.</div><div class="ap-btns">'
    + '<button class="ap-btn" ' + (AP.refreshing ? 'disabled' : '') + ' onclick="apCallWeekly(\'refresh\')">' + (AP.refreshing === 'refresh' ? 'Updating&hellip;' : 'Update numbers now') + '</button>';
  if(typeof fohIsAdmin === 'function' && fohIsAdmin())
    h += '<button class="ap-btn" ' + (AP.refreshing ? 'disabled' : '') + ' onclick="apCallWeekly(\'send\')">' + (AP.refreshing === 'send' ? 'Sending&hellip;' : 'Send this week\'s email now') + '</button>';
  return h + '</div></details>';
}

// How a number gets onto the screen. Automatic = read by the app from the
// source named; Typed in = a person typed it here (and who, and when).
function apInputBadge(m){
  if(m.input === 'auto'){
    var read = m.updated_at ? 'read ' + apAgo(m.updated_at) : 'not read yet';
    return '<span class="ap-badge ap-auto">Automatic</span><div class="ap-small">' + apEsc(m.source || '') + ' &middot; ' + read + '</div>';
  }
  return '<span class="ap-badge ap-man">Typed in</span><div class="ap-small">'
    + (m.updated_by ? 'by ' + apEsc(apName(m.updated_by)) + ' &middot; ' + apAgo(m.updated_at) : 'nobody has typed it yet') + '</div>';
}
function apManualInput(m){
  return '<input class="ap-in ap-num-in" inputmode="decimal" value="' + (m.current == null ? '' : m.current) + '" placeholder="&mdash;" onchange="apSetManual(\'' + m.id + '\',this.value)">'
    + (m.current_label ? '<div class="ap-small">' + apEsc(m.current_label) + '</div>' : '');
}
// Every number in the plan on one page, so it can be pulled any time.
// ── Data ─────────────────────────────────────────────────────────────────
// Every figure in the plan, pulled whenever someone opens it. Three groups, so
// the live figures are not buried under measures that do not exist yet:
//   Live      — automatic and read at least once (a night with no closing
//               report shows "No data", never 0)
//   Typed in  — no system holds it; a plan member types it, the app says who
//   Coming    — automatic, but its module or its date has not arrived
function apMeasureKind(m){
  if(m.input !== 'auto') return 'manual';
  return m.updated_at ? 'live' : 'coming';
}
function apValue(m){
  if(m.current == null) return null;
  return apNumText(m, Number(m.current));
}
// One number in its unit. Money (point 7 from 19 Oct 2026) reads AED 25.0k.
function apNumText(m, v){
  var u = m.unit;
  if(u === 'AED') return 'AED ' + (Math.round(v / 100) / 10).toFixed(1) + 'k';
  return u === '%' ? (Math.round(v * 10) / 10) + '%' : (u === 'rating' ? v.toFixed(1) : String(Math.round(v * 10) / 10));
}
// One figure as a card. withPoint: show which of the 10 points it belongs to.
function apMeasureCard(m, withPoint){
  var kind = apMeasureKind(m), p = withPoint ? AP.points.filter(function(x){ return x.id === m.point_id; })[0] : null;
  var tag = kind === 'manual' ? '<span class="ap-mtag ap-tag-man">Typed in</span>' : '<span class="ap-mtag ap-tag-auto">Automatic</span>';
  var val = apValue(m), body;
  if(kind === 'manual'){
    body = '<div class="ap-mval"><input class="ap-in ap-mval-in" inputmode="decimal" value="' + (m.current == null ? '' : m.current) + '" placeholder="&mdash;" onchange="apSetManual(\'' + m.id + '\',this.value)" aria-label="' + apEsc(m.label) + '"></div>'
      + (m.current_label ? '<div class="ap-mctx">' + apEsc(m.current_label) + '</div>' : '');
  } else {
    body = val == null ? '<div class="ap-mval ap-mval-none">No data</div><div class="ap-mctx">' + apEsc(m.current_label || '') + '</div>'
      : '<div class="ap-mval">' + val + '</div>' + (m.current_label ? '<div class="ap-mctx">' + apEsc(m.current_label) + '</div>' : '') + apFigNextLine(m) + apChartSVG(m);
  }
  var src = kind === 'manual'
    ? (m.updated_by ? 'Typed in by ' + apEsc(apName(m.updated_by)) + ' &middot; ' + apAgo(m.updated_at) : 'Not typed in yet') + ' &middot; ' + apEsc((m.frequency || '').toLowerCase())
    : apEsc(m.source || '') + ' &middot; ' + apEsc((m.frequency || '').toLowerCase()) + ' &middot; read ' + apAgo(m.updated_at);
  var more = kind === 'live' ? '<button class="ap-mmore" onclick="apFigOpen(\'' + m.id + '\')">' + apFigMoreText(m) + ' &rsaquo;</button>' : '';
  return '<div class="ap-mcard' + (more ? ' ap-mcard-open' : '') + '"' + (more ? ' onclick="apFigCard(event,\'' + m.id + '\')"' : '') + '>'
    + '<div class="ap-mtop">' + (p ? '<button class="ap-mpoint" onclick="apOpen(\'' + p.id + '\')">' + p.num + ' &middot; ' + apEsc(p.title) + '</button>' : '<span></span>') + tag + '</div>'
    + '<div class="ap-mlabel">' + apEsc(m.label) + '</div>' + body
    + '<div class="ap-mfoot"><div><span>Target</span><b>' + apEsc(m.target || '&mdash;') + '</b></div><div><span>Baseline</span><b>' + apEsc(m.baseline || '&mdash;') + '</b></div></div>'
    + '<div class="ap-msrc">' + src + '</div>' + more + '</div>';
}
// ── One figure, opened (10 Nov 2026) ─────────────────────────────────────
// Francesco 10 Nov: the card is fine, "when I click I would like to see more".
// Tapping a live figure opens every stored week (or month) with the counts
// behind it, read from ap_snapshots — the same rows the chart draws.
var AP_HOW = {
  booked_share: 'Guests who came with a booking made ahead, out of all guests seated that Monday to Sunday (SevenRooms). A walk-in is a booking entered as “walk in”. Cancelled and no-show bookings are not counted. A week appears once its Sunday has passed.',
  walkin_share: 'Walk-in bookings out of all bookings that Monday to Sunday (SevenRooms). Cancelled and no-show bookings are not counted.',
  walkin_covers: 'Walk-in guests out of all guests that Monday to Sunday (SevenRooms). Cancelled and no-show bookings are not counted.',
  visits3: 'First-timers of a month: guests who came to Roberto\'s for the very first time that month (any earlier visit, however long ago, and they are not counted; from 27 Nov 2026, before that it was no visit in the 3 months before, which is how June and July were counted). They count as coming a 2nd time if they came back within 30 days of the 1st visit, and a 3rd time within 30 days of the 2nd. So a month can only be scored 60 days after it ends — the newest finished month is always about two months back.',
  monday_net: 'Net revenue of each Monday from that night’s closing report. The arrow on the card compares the average of the last 4 Mondays with the baseline, not one night.',
  sunday_net: 'Net revenue of each Sunday from that night’s closing report. Roberto’s opened on Sundays from October. The arrow on the card compares the average of the last 4 Sundays with the baseline, not one night.',
  monday_guests: 'Guests on each Monday from that night’s closing report (restaurant and lounge).',
  sunday_guests: 'Guests on each Sunday from that night’s closing report (restaurant and lounge). Roberto’s opened on Sundays from October.'
};
var AP_FIG = { id: null, back: null };
function apFigMoreText(m){ return apMonthly(m) ? 'Every month' : 'Every week'; }
function apFigCard(e, mid){
  var t = e && e.target;
  while(t && t !== e.currentTarget){ if(/^(BUTTON|INPUT|A|TEXTAREA|SELECT)$/.test(t.tagName)) return; t = t.parentNode; }
  apFigOpen(mid);
}
function apYm(d){ return String(d).slice(0, 7); }
function apYmNext(ym){ var y = +ym.slice(0, 4), mo = +ym.slice(5, 7); return mo === 12 ? (y + 1) + '-01' : y + '-' + (mo < 9 ? '0' : '') + (mo + 1); }
function apYmEnd(ym){ var y = +ym.slice(0, 4), mo = +ym.slice(5, 7); return new Date(Date.UTC(y, mo, 0, 12)).toISOString().slice(0, 10); }
function apYmName(ym){ return new Date(ym + '-15T12:00:00Z').toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' }); }
// ap-weekly scores a month once month end + 60 days is before "yesterday": the first day it can appear.
function apYmReady(ym){ return apAdd(apYmEnd(ym), 61); }
// visits3 months after the newest scored one, up to this month: still counting.
function apVisitsPending(m){
  var hs = apHist(m).filter(function(h){ return h.v != null; });
  var last = hs.length ? apYm(hs[hs.length - 1].d) : null, now = apYm(apToday()), out = [];
  if(!last) return out;
  for(var ym = apYmNext(last); ym <= now && out.length < 6; ym = apYmNext(ym)) out.push(ym);
  return out;
}
function apFigNextLine(m){
  if(m.key !== 'visits3') return '';
  var p = apVisitsPending(m); if(!p.length) return '';
  var o = apVisitsOpen(m, p[0]);
  if(o && o.first_timers) return '<div class="ap-mctx ap-mnext">' + apYmName(p[0]) + ' so far: ' + apInt(o.second) + ' of ' + apInt(o.first_timers) + ' came a 2nd time (' + apPctOf(o.second, o.first_timers) + ') &middot; final ' + apDate(o.final_on || apYmReady(p[0])) + '</div>';
  return '<div class="ap-mctx ap-mnext">' + apYmName(p[0]) + ' first-timers: ready ' + apDate(apYmReady(p[0])) + '</div>';
}
// ap-weekly's "so far" count for a month still inside its 60-day window (10 Nov 2026).
function apVisitsOpen(m, ym){ var o = (m.detail && m.detail.open) || []; return o.filter(function(x){ return x.month === ym; })[0] || null; }
function apInt(n){ return n == null || isNaN(n) ? '&mdash;' : Number(n).toLocaleString('en-GB'); }
function apPctOf(a, b){ return b ? (Math.round(a / b * 1000) / 10) + '%' : '&mdash;'; }
function apFigTable(m){
  var hs = AP.snaps.filter(function(s){ return s.measure_id === m.id && !(s.detail && s.detail.superseded); })
    .sort(function(a, b){ return a.week_start < b.week_start ? 1 : -1; });
  var head, rows = [], foot = null;
  var td = function(x, cls){ return '<td' + (cls ? ' class="' + cls + '"' : '') + '>' + x + '</td>'; };
  if(m.key === 'visits3'){
    head = ['Month', 'First-timers', '2nd visit', '3rd visit'];
    apVisitsPending(m).reverse().forEach(function(ym){
      var o = apVisitsOpen(m, ym);
      if(!o || !o.first_timers){ rows.push('<tr class="ap-ft-wait">' + td(apYmName(ym)) + '<td colspan="3">Still counting &middot; ready ' + apDate(apYmReady(ym)) + '</td></tr>'); return; }
      rows.push('<tr class="ap-ft-open">' + td(apYmName(ym) + '<small>' + (o.month_done ? 'so far &middot; final ' + apDate(o.final_on || apYmReady(ym)) : 'month not over') + '</small>')
        + td(apInt(o.first_timers) + (o.month_done ? '' : '<span>so far</span>'), 'n')
        + td(apInt(o.second) + ' <span>' + apPctOf(o.second, o.first_timers) + '</span>', 'n')
        + td(apInt(o.third) + ' <span>' + apPctOf(o.third, o.first_timers) + '</span>', 'n') + '</tr>');
    });
    var tn = 0, t2 = 0, t3 = 0;
    hs.forEach(function(s){
      var d = s.detail || {};
      if(s.value == null){ rows.push('<tr>' + td(apYmName(apYm(s.week_start))) + '<td colspan="3">' + apEsc(s.label || 'No data') + '</td></tr>'); return; }
      tn += d.first_timers || 0; t2 += d.second || 0; t3 += d.third || 0;
      rows.push('<tr>' + td(apYmName(apYm(s.week_start))) + td(apInt(d.first_timers), 'n')
        + td(apInt(d.second) + ' <span>' + apPctOf(d.second, d.first_timers) + '</span>', 'n')
        + td(apInt(d.third) + ' <span>' + apPctOf(d.third, d.first_timers) + '</span>', 'n') + '</tr>');
    });
    if(hs.filter(function(s){ return s.value != null; }).length > 1)
      foot = '<tr>' + td('Finished months') + td(apInt(tn), 'n') + td(apInt(t2) + ' <span>' + apPctOf(t2, tn) + '</span>', 'n') + td(apInt(t3) + ' <span>' + apPctOf(t3, tn) + '</span>', 'n') + '</tr>';
  } else if(hs.some(function(s){ return s.detail && s.detail.covers != null; })){
    var byCovers = m.key !== 'walkin_share';
    head = byCovers ? ['Week of', m.key === 'walkin_covers' ? '% walk-in' : '% ahead', 'Guests', 'Booked ahead', 'Walk-in']
                    : ['Week of', '% walk-in', 'Bookings', 'Walk-in'];
    hs.forEach(function(s){
      var d = s.detail || {};
      if(s.value == null){ rows.push('<tr>' + td(apDate(s.week_start)) + '<td colspan="' + (head.length - 1) + '">' + apEsc(s.label || 'No data') + '</td></tr>'); return; }
      rows.push(byCovers
        ? '<tr>' + td('Mon ' + apDate(s.week_start)) + td('<b>' + apNumText(m, Number(s.value)) + '</b>', 'n') + td(apInt(d.covers), 'n') + td(apInt(d.covers - d.walkin_covers), 'n') + td(apInt(d.walkin_covers), 'n') + '</tr>'
        : '<tr>' + td('Mon ' + apDate(s.week_start)) + td('<b>' + apNumText(m, Number(s.value)) + '</b>', 'n') + td(apInt(d.bookings), 'n') + td(apInt(d.walkins), 'n') + '</tr>');
    });
  } else if(m.unit === 'AED'){
    head = ['Night', 'Net revenue', 'Guests', 'Per guest'];
    hs.forEach(function(s){
      var d = s.detail || {}, night = d.date ? new Date(d.date + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) : apDate(s.week_start);
      if(s.value == null){ rows.push('<tr class="' + (d.closed ? 'ap-ft-wait' : '') + '">' + td(night) + '<td colspan="3">' + (d.closed ? 'Closed' : apEsc(s.label || 'No data')) + '</td></tr>'); return; }
      var v = Number(s.value);
      rows.push('<tr>' + td(night) + td('<b>AED ' + Math.round(v).toLocaleString('en-GB') + '</b>', 'n') + td(apInt(d.guests), 'n') + td(d.guests ? 'AED ' + Math.round(v / d.guests).toLocaleString('en-GB') : '&mdash;', 'n') + '</tr>');
    });
  } else {
    head = [apMonthly(m) ? 'Month' : 'Week of', m.short_label || m.label];
    hs.forEach(function(s){
      var d = s.detail || {};
      rows.push('<tr class="' + (d.closed ? 'ap-ft-wait' : '') + '">' + td(apMonthly(m) ? apYmName(apYm(s.week_start)) : apDate(s.week_start))
        + td(s.value == null ? (d.closed ? 'Closed' : apEsc(s.label || 'No data')) : '<b>' + apNumText(m, Number(s.value)) + '</b>' + (s.label ? ' <span>' + apEsc(s.label) + '</span>' : ''), s.value == null ? '' : 'n') + '</tr>');
    });
  }
  if(!rows.length) return '<div class="ap-small">Nothing stored yet.</div>';
  return '<div class="ap-ft-wrap"><table class="ap-ft"><thead><tr>' + head.map(function(h, i){ return '<th' + (i ? ' class="n"' : '') + '>' + h + '</th>'; }).join('') + '</tr></thead><tbody>'
    + rows.join('') + '</tbody>' + (foot ? '<tfoot>' + foot + '</tfoot>' : '') + '</table></div>';
}
function apFigShell(){
  var m = AP.measures.filter(function(x){ return x.id === AP_FIG.id; })[0];
  if(!m) return apFigClose();
  var v = document.getElementById('ap-figv');
  if(!v){
    v = document.createElement('div'); v.id = 'ap-figv'; v.className = 'ap-viewer'; v.setAttribute('role', 'dialog'); v.setAttribute('aria-modal', 'true'); v.setAttribute('aria-labelledby', 'ap-fig-name');
    v.addEventListener('click', function(e){ if(e.target === v) apFigClose(); });
    document.body.appendChild(v);
  }
  var p = AP.points.filter(function(x){ return x.id === m.point_id; })[0], val = apValue(m), how = AP_HOW[m.key];
  v.innerHTML = '<div class="ap-fig-box"><div class="ap-v-head"><div class="ap-v-title"><div class="ap-v-meta">' + (p ? p.num + ' &middot; ' + apEsc(p.title) : '') + '</div>'
    + '<div class="ap-v-name" id="ap-fig-name">' + apEsc(m.label) + '</div></div>'
    + '<button class="ap-btn" id="ap-fig-close" onclick="apFigClose()">Close</button></div>'
    + '<div class="ap-fig-body">'
    + '<div class="ap-fig-now"><div class="ap-mval">' + (val == null ? 'No data' : val) + '</div>' + (m.current_label ? '<div class="ap-mctx">' + apEsc(m.current_label) + '</div>' : '') + apFigNextLine(m) + '</div>'
    + '<div class="ap-fig-tb"><div><span>Target</span><b>' + apEsc(m.target || '&mdash;') + '</b></div><div><span>Baseline</span><b>' + apEsc(m.baseline || '&mdash;') + '</b></div></div>'
    + apChartSVG(m)
    + '<div class="ap-dsec">' + (apMonthly(m) ? 'Month by month' : 'Week by week') + '</div>'
    + apFigTable(m)
    + (m.key === 'visits3' && m.detail && m.detail.open && m.detail.open.length ? '<div class="ap-small ap-fig-note">Rows marked <i>so far</i> are still counting: first-timers are final once the month is over; 2nd and 3rd visits can still grow until the date shown. The headline figure uses finished months only.</div>' : '')
    + (how ? '<details class="ap-more"><summary>How it is counted</summary><div class="ap-small">' + apEsc(how) + '</div></details>' : '')
    + '<div class="ap-msrc">' + apEsc(m.source || '') + ' &middot; ' + apEsc((m.frequency || '').toLowerCase()) + ' &middot; read ' + apAgo(m.updated_at) + '</div>'
    + '</div></div>';
}
function apFigOpen(mid){
  AP_FIG = { id: mid, back: document.activeElement };
  apCss(); apFigShell();
  document.addEventListener('keydown', apFigKeys);
  try{ var c = document.getElementById('ap-fig-close'); if(c) c.focus(); }catch(e){}
}
function apFigKeys(e){ if(e.key === 'Escape' && document.getElementById('ap-figv')) apFigClose(); }
function apFigClose(){
  var v = document.getElementById('ap-figv'); if(v) v.remove();
  document.removeEventListener('keydown', apFigKeys);
  var back = AP_FIG.back; AP_FIG = { id: null, back: null };
  try{ if(back && back.focus && document.body.contains(back)) back.focus(); }catch(e){}
}
function apComingRow(m, withPoint){
  var p = AP.points.filter(function(x){ return x.id === m.point_id; })[0];
  return '<div class="ap-crow"><div><div class="ap-clabel">' + apEsc(m.label) + '</div>'
    + (withPoint && p ? '<div class="ap-small">' + p.num + ' &middot; ' + apEsc(p.title) + ' &middot; target ' + apEsc(m.target || '&mdash;') + '</div>' : '<div class="ap-small">Target ' + apEsc(m.target || '&mdash;') + '</div>') + '</div>'
    + '<div class="ap-cwhen">' + apEsc(m.current_label || 'Not available yet') + '</div></div>';
}
function apMeasureBlock(list, withPoint){
  var live = list.filter(function(m){ return apMeasureKind(m) === 'live'; });
  var man = list.filter(function(m){ return apMeasureKind(m) === 'manual'; });
  var coming = list.filter(function(m){ return apMeasureKind(m) === 'coming'; });
  var h = [];
  if(live.length) h.push((withPoint ? '<div class="ap-dsec">Live figures</div>' : '') + '<div class="ap-mgrid">' + live.map(function(m){ return apMeasureCard(m, withPoint); }).join('') + '</div>');
  if(man.length) h.push((withPoint ? '<div class="ap-dsec">Typed in</div>' : '') + '<div class="ap-mgrid">' + man.map(function(m){ return apMeasureCard(m, withPoint); }).join('') + '</div>');
  if(coming.length) h.push('<div class="ap-dsec">Coming soon</div><div class="ap-card ap-coming">' + coming.map(function(m){ return apComingRow(m, withPoint); }).join('') + '</div>');
  return h.join('');
}
function apNumbersView(){
  var t = apAutoRead();
  var ordered = [];
  apOpenPoints().forEach(function(p){
    AP.measures.filter(function(m){ return m.point_id === p.id; }).forEach(function(m){ ordered.push(m); });
  });
  var h = ['<div class="ap-datahead"><div><div class="ap-dtitle">Data</div>'
    + '<div class="ap-small">Live figures read ' + apAgo(t) + ' &middot; they refresh by themselves when the plan opens</div></div>'
    + '<button class="ap-btn" ' + (AP.refreshing ? 'disabled' : '') + ' onclick="apCallWeekly(\'refresh\')">' + (AP.refreshing === 'refresh' ? 'Reading&hellip;' : 'Refresh') + '</button></div>'];
  h.push(apMeasureBlock(ordered, true));
  h.push('<details class="ap-more"><summary>What is automatic and what is typed in</summary><div class="ap-small">'
    + '<b>Automatic</b>: the app reads it itself &mdash; SevenRooms (guests booked ahead, channels, guests coming back), the closing report (Monday and Sunday revenue and guests) and, as each module arrives, the FOH App (SOP sign-off, training, the audit score). Nobody types these. They refresh when the plan opens if they are over 3 hours old, and every Wednesday before the email.<br>'
    + '<b>Typed in</b>: roles filled, catering requests, and press and Instagram for the relaunch (Nicole) &mdash; no system holds them, so a plan member types the number and the app records who and when.<br>'
    + '<b>Steps, owners, dates, comments and approvals</b> are always people.</div></details>');
  return h.join('');
}

function apFmt(m){
  if(m.current == null) return '<span class="ap-nodata">' + apEsc(m.current_label || 'No data') + '</span>';
  var v = Number(m.current), u = m.unit;
  var s = u === '%' ? (Math.round(v * 10) / 10) + '%' : (u === 'rating' ? v.toFixed(1) : String(Math.round(v * 10) / 10));
  return '<b>' + s + '</b>' + (m.current_label ? '<div class="ap-small">' + apEsc(m.current_label) + '</div>' : '');
}

function apPointPage(pid, msg){
  var p = AP.points.filter(function(x){ return x.id === pid; })[0];
  if(!p){ AP.open = null; return apOverview(msg); }
  var st = apPointSteps(pid), pc = apPct(st), done = st.filter(function(s){ return s.done_at; }).length;
  var h = [];
  h.push('<button class="ap-back" onclick="' + (p.completed_at ? 'AP.filter=\'done\';' : '') + 'apOpen(null)">&lsaquo; ' + (p.completed_at ? 'Completed points' : 'All points') + '</button>');
  h.push('<div class="ap-head"><div class="ap-kick">Point ' + p.num + '</div><div class="ap-title">' + apEsc(p.title) + '</div><div class="ap-sub">' + done + ' of ' + st.length + ' steps done</div></div>');
  h.push(msg);
  h.push('<div class="ap-goal">' + apEsc(p.goal || '') + '</div>');
  if(p.lead) h.push('<div class="ap-lead"><span>Lead</span>' + apEsc(p.lead) + '</div>');
  if(p.completed_at) h.push('<div class="ap-donebar"><div><b>Completed</b> ' + apDoneDate(p.completed_at) + (p.completed_by ? ' by ' + apEsc(apName(p.completed_by)) : '') + '. Off the working lists.</div>'
    + (apCanClose() ? '<button class="btn-q" onclick="apSetCompleted(\'' + pid + '\',false)">Bring back to the plan</button>' : '') + '</div>');
  else if(st.length && done === st.length && apCanClose()) h.push('<div class="ap-donebar"><div><b>All ' + st.length + ' steps are done.</b> Move this point to Completed to make room on the plan.</div>'
    + '<button class="btn-q main" onclick="apSetCompleted(\'' + pid + '\',true)">Move to Completed</button></div>');
  h.push('<div class="ap-card"><div class="ap-head-row"><div class="ap-big">' + pc + '%</div>' + apPill(apPointStatus(st)) + '</div>' + apBar(pc) + '</div>');

  // Steps (grouped by audit area when the point has areas, 27 Nov 2026)
  if(st.some(function(s){ return s.area; })){
    var free = st.filter(function(s){ return !apSpend(s); }), pay = st.filter(apSpend);
    h.push(apP11Summary(st));
    h.push('<div class="ap-sec2">No cost</div><div class="ap-sec2-sub">' + free.length + ' steps &middot; the team does it, the accountable manager ticks it done</div>' + apAreaSteps(free));
    if(pay.length) h.push('<div class="ap-sec2">Costs money</div><div class="ap-sec2-sub">' + pay.length + ' steps &middot; 1 proposal and quote, approved by Ouafaa or Francesco &middot; 2 Justin approves &middot; 3 LPO and delivery, tick Delivered</div>' + apAreaSteps(pay));
  } else {
  h.push('<div class="ap-card ap-steps">');
  st.forEach(function(s){
    var late = apStepLate(s);
    var sub = s.done_at ? 'Done ' + apDoneDate(s.done_at) + (s.done_by && s.done_by !== 'seed' ? ' &middot; ' + apEsc(apName(s.done_by)) : '')
      : (s.due_date ? (late ? '<b class="ap-red">Late &middot; was due ' + apDate(s.due_date) + '</b>' : 'Due ' + apDate(s.due_date)) : 'No date yet');
    h.push('<div class="ap-step"><input type="checkbox" class="ap-check" ' + (s.done_at ? 'checked ' : '') + 'onchange="apTick(\'' + s.id + '\',this.checked)" aria-label="Done">'
      + '<div class="ap-sbody"><div class="ap-stitle">' + apEsc(s.title) + (s.is_app ? ' <span class="ap-app">App</span>' : '') + apClip(apStepFiles(s.id).length) + '</div><div class="ap-ssub">' + sub + '</div>' + apHowBlock(s)
      + apActBlock(s) + apFilesBlock(s, false) + apEditors(s) + apMovePanel(s));
    h.push('</div></div>');
  });
  h.push('</div>');
  }

  // How we check
  var ms = AP.measures.filter(function(m){ return m.point_id === pid; });
  h.push('<div class="ap-sec">How we check</div>' + apMeasureBlock(ms, false));

  // Weekly results log: the stored weekly numbers + what people wrote about the week.
  var mids = ms.map(function(m){ return m.id; });
  var weeks = {};
  AP.snaps.filter(function(s){ return mids.indexOf(s.measure_id) !== -1; }).forEach(function(s){ (weeks[s.week_start] = weeks[s.week_start] || { n: [], r: [] }).n.push(s); });
  AP.results.filter(function(r){ return r.point_id === pid; }).forEach(function(r){ (weeks[r.week_start] = weeks[r.week_start] || { n: [], r: [] }).r.push(r); });
  var wkeys = Object.keys(weeks).sort().reverse();
  h.push('<div class="ap-sec">Weekly results</div><div class="ap-card">');
  if(!wkeys.length) h.push('<div class="ap-small">Nothing logged yet.</div>');
  wkeys.forEach(function(w){
    var nums = weeks[w].n.map(function(s){
      var m = ms.filter(function(x){ return x.id === s.measure_id; })[0];
      return apEsc(m ? m.label : '') + ': <b>' + (s.value == null ? 'No data' : m ? apNumText(m, Number(s.value)) : String(Math.round(Number(s.value) * 10) / 10)) + '</b>';
    }).join(' &middot; ');
    h.push('<div class="ap-wk"><div class="ap-lbl">Week of ' + apDate(w) + '</div>' + (nums ? '<div>' + nums + '</div>' : '')
      + weeks[w].r.map(function(r){ return '<div class="ap-note">' + apEsc(r.note) + ' <span class="ap-small">&mdash; ' + apEsc(apName(r.author_email)) + '</span></div>'; }).join('') + '</div>');
  });
  h.push('<textarea id="ap-r-' + pid + '" class="ap-in ap-ta" rows="2" placeholder="This week: what worked, what didn\'t"></textarea><div class="ap-btns"><button class="ap-btn" onclick="apAddResult(\'' + pid + '\')">Add to this week</button></div></div>');

  // Proposed changes
  var ch = AP.changes.filter(function(c){ return c.point_id === pid; });
  h.push('<div class="ap-sec">Proposed changes</div><div class="ap-card">');
  if(!ch.length) h.push('<div class="ap-small">No changes proposed.</div>');
  ch.forEach(function(c){
    var stl = { pending: '<span class="ap-pill ap-p-soon">Waiting for Amin</span>', approved: '<span class="ap-pill ap-p-ok">Approved</span>', rejected: '<span class="ap-pill ap-p-late">Rejected</span>' }[c.status];
    h.push('<div class="ap-change"><div>' + apEsc(c.proposal) + '<div class="ap-small">' + apEsc(apName(c.proposed_by)) + ' &middot; ' + apDoneDate(c.created_at)
      + (c.decided_by ? ' &middot; decided by ' + apEsc(apName(c.decided_by)) + ' ' + apDoneDate(c.decided_at) : '') + '</div></div><div>' + stl
      + (c.status === 'pending' && apIsApprover() ? '<div class="ap-btns"><button class="ap-btn ap-btn-main" onclick="apDecide(\'' + c.id + '\',\'approved\')">Approve</button><button class="ap-btn" onclick="apDecide(\'' + c.id + '\',\'rejected\')">Reject</button></div>' : '')
      + '</div></div>');
  });
  h.push('<textarea id="ap-x-' + pid + '" class="ap-in ap-ta" rows="2" placeholder="Propose a change to this point"></textarea><div class="ap-btns"><button class="ap-btn" onclick="apPropose(\'' + pid + '\')">Propose</button></div></div>');

  // Comments
  var cm = AP.comments.filter(function(c){ return c.point_id === pid && !apIsAct(c); });   // actions taken show on their step
  h.push('<div class="ap-sec">Comments</div><div class="ap-card">');
  cm.forEach(function(c){ h.push('<div class="ap-comment"><div class="ap-lbl">Comment &middot; ' + apEsc(apName(c.author_email)) + ' &middot; ' + apDoneDate(c.created_at) + '</div><div>' + apEsc(c.body) + '</div></div>'); });
  h.push('<textarea id="ap-c-' + pid + '" class="ap-in ap-ta" rows="2" placeholder="Add a comment"></textarea><div class="ap-btns"><button class="ap-btn" onclick="apAddComment(\'' + pid + '\')">Comment</button></div></div>');
  return h.join('');
}

// ── The Wednesday email's "Open the plan" button: …/robertos-foh/#actionplan ──
// The app normally opens on the staff page, even when signed in, and a fresh
// sign-in lands on the module grid. So: remember the link here; if nobody is
// signed in, open the sign-in box straight away; once access has loaded
// (loadFohAccess calls apHashOpen) go straight into the plan.
var AP_WANT = false;
var AP_WANT_MINE = false;
var AP_WANT_FILE = null;
try{ AP_WANT = /^#actionplan(\/mine|\/file\/[0-9a-f-]{36})?$/.test(location.hash); AP_WANT_MINE = location.hash === '#actionplan/mine';
     var wfm = location.hash.match(/^#actionplan\/file\/([0-9a-f-]{36})$/); if(wfm) AP_WANT_FILE = wfm[1]; }catch(e){}
function apHashOpen(){
  if(!AP_WANT || !state || !state.access) return;
  AP_WANT = false;
  try{ history.replaceState(null, '', location.pathname + location.search); }catch(e){}
  ['foh-public', 'foh-nav'].forEach(function(id){ var el = document.getElementById(id); if(el) el.style.display = 'none'; });
  var lg = document.getElementById('login'); if(lg) lg.classList.remove('open');
  if(typeof fohBlocked === 'function' && fohBlocked('actionplan')){ showManagerLanding(); return; }
  enterApp('actionplan');
}
(function apHashBoot(){
  if(!AP_WANT) return;
  var go = async function(){
    try{
      var r = await sb.auth.getSession();
      if(!(r && r.data && r.data.session) && typeof showLogin === 'function') showLogin();
    }catch(e){}
  };
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function(){ setTimeout(go, 0); }, { once: true });
  else setTimeout(go, 0);
})();

// ── Keep the screen current while it is open ──
// Five people edit the same plan. While the plan is on screen and the tab is
// visible it re-reads every minute and whenever the tab comes back to the front.
// A failed refresh leaves the screen as it was (apLoad silent).
function apAutoRefresh(){
  if(typeof state === 'object' && state.currentTab === 'actionplan' && !document.hidden && AP.loaded && !AP.noAccess && !AP.loading) apLoad(true);
}
setInterval(apAutoRefresh, 60000);
document.addEventListener('visibilitychange', apAutoRefresh);

// ── DASHBOARD (18 Oct 2026) ─────────────────────────────────────────────────
// Francesco: Amin is data-driven — one screen, everything about THIS plan and
// its 10 points, easy to pull and download, with graphs and notes. Nothing
// here is a business-wide figure: every number belongs to one of the points.
// Each point: progress, status, next step, its figures with a trend line
// against target and baseline, what is still coming, and the latest note.
// The same chart geometry draws the screen (SVG), the PDF (SVG) and the Excel
// images (canvas), so the three can never show different lines.

// A figure's target and baseline as numbers, read from their own text, so
// nothing is typed twice. null when the target is words ("Up every week").
function apTargetNum(m){
  var t = String(m.target || ''), r = t.match(/^\s*([\d.]+)\s*%?\s*(\([^)]*\))?\s*$/);
  if(r) return Number(r[1]);
  // money: a target per month ("AED 30k by end Nov · 50k by Dec"). The one that
  // counts is the first whose month has not ended yet (Dubai date), so from
  // 1 Dec this reads 50000. 11 Dec 2026, Francesco: "Yes, fix it" — before,
  // it always took the first figure and kept judging December against 30k.
  if(m.unit === 'AED'){ var mt = apMoneyTarget(t); if(mt != null) return mt; }
  r = t.match(/\(([^)]*?)([\d.]+)%?\)/);
  return r ? Number(r[2]) : null;
}
function apMoneyTarget(t){
  var MON = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
  var segs = String(t).split(/\s*[·•|]\s*/), list = [];
  segs.forEach(function(sg){
    var v = sg.match(/([\d.]+)\s*k\b/i); if(!v) return;
    var mo = sg.toLowerCase().match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/);
    list.push({ v: Number(v[1]) * 1000, mo: mo ? MON.indexOf(mo[1]) : null });
  });
  if(!list.length) return null;
  var today = apToday(), y = Number(today.slice(0, 4)), cm = Number(today.slice(5, 7)) - 1;
  for(var i = 0; i < list.length; i++){
    var it = list[i]; if(it.mo == null) return it.v;          // no month: it holds from now on
    var yy = it.mo < cm - 6 ? y + 1 : (it.mo > cm + 5 ? y - 1 : y);   // nearest year to today
    var end = new Date(Date.UTC(yy, it.mo + 1, 0)).toISOString().slice(0, 10);
    if(end >= today) return it.v;
  }
  return list[list.length - 1].v;                              // every month passed: the last one holds
}
function apBaseNum(m){ var r = String(m.baseline || '').match(/(\d+(?:\.\d+)?)(\s*k\b)?/i); return r ? Number(r[1]) * (r[2] ? 1000 : 1) : null; }
// Stored weekly (or monthly) figures, oldest first. Closed nights stay in as gaps.
function apHist(m){
  return AP.snaps.filter(function(s){ return s.measure_id === m.id && !(s.detail && s.detail.superseded); })
    .sort(function(a, b){ return a.week_start < b.week_start ? -1 : 1; })
    .map(function(s){ return { d: s.week_start, v: s.value == null ? null : Number(s.value), closed: !!(s.detail && s.detail.closed), label: s.label || '' }; });
}
function apMonthly(m){ return /month/i.test(m.frequency || ''); }
function apPointLabel(m, d){
  var x = new Date(d + 'T12:00:00Z');
  return apMonthly(m) ? x.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }) : apDate(d);
}
// Better = moving towards the target from the baseline.
// Monday and Sunday guests: the baseline is an AVERAGE of many nights, so one
// night is compared like-for-like only through an average too — the change is
// worked on the last 4 nights recorded (18 Oct 2026: a single 97 read "▲ 31",
// the last-4 average of 76 is "▲ 10").
var AP_AVG4 = { monday_guests: 1, sunday_guests: 1, monday_net: 1, sunday_net: 1 };
function apAvg4(m){
  var vals = apHist(m).filter(function(h){ return h.v != null; }).map(function(h){ return h.v; }).slice(-4);
  return vals.length ? { avg: Math.round(vals.reduce(function(a, b){ return a + b; }, 0) / vals.length), n: vals.length } : null;
}
function apDelta(m){
  var v = m.current == null ? null : Number(m.current), b = apBaseNum(m), t = apTargetNum(m), basis = '';
  if(AP_AVG4[m.key]){ var a4 = apAvg4(m); if(a4){ v = a4.avg; basis = (a4.n === 1 ? '1 night' : 'last ' + a4.n + ' avg ' + apNumText(m, a4.avg)) + ' · '; } }
  if(v == null || b == null || m.unit === 'text') return null;
  var diff = Math.round((v - b) * 10) / 10;
  var lowerBetter = (t != null) ? t < b : false;
  var good = diff === 0 ? null : (lowerBetter ? diff < 0 : diff > 0);
  return { diff: diff, good: good, text: basis + (diff === 0 ? 'same as baseline' : (diff > 0 ? '▲ ' : '▼ ') + apDiffText(m, diff) + ' vs baseline') };
}
function apDiffText(m, diff){
  var a = Math.abs(diff);
  return m.unit === 'AED' ? (Math.round(a / 100) / 10).toFixed(1) + 'k' : a + (m.unit === '%' ? ' pts' : '');
}
function apChartGeom(m, W, H){
  var hs = apHist(m);
  while(hs.length && hs[0].v == null) hs.shift();   // start at the first recorded value
  var vals = hs.filter(function(p){ return p.v != null; }).map(function(p){ return p.v; });
  if(vals.length < 2) return null;
  var t = apTargetNum(m), b = apBaseNum(m), all = vals.slice();
  if(t != null) all.push(t); if(b != null) all.push(b);
  var lo = Math.min.apply(null, all), hi = Math.max.apply(null, all), pad = (hi - lo) * 0.12 || 1;
  lo = Math.max(0, lo - pad); hi = hi + pad;
  var L = 8, R = 8, T = 12, B = 18, n = hs.length;
  var X = function(i){ return L + (n === 1 ? (W - L - R) / 2 : i * (W - L - R) / (n - 1)); };
  var Y = function(v){ return T + (H - T - B) * (1 - (v - lo) / (hi - lo)); };
  return { pts: hs.map(function(p, i){ return { x: X(i), y: p.v == null ? null : Y(p.v), v: p.v, d: p.d, closed: p.closed }; }),
           tY: t == null ? null : Y(t), bY: b == null ? null : Y(b), W: W, H: H, B: B, first: hs[0].d, last: hs[n - 1].d };
}
function apChartSVG(m){
  var g = apChartGeom(m, 320, 96); if(!g) return '';
  var seg = [], cur = [];
  g.pts.forEach(function(p){ if(p.y == null){ if(cur.length) seg.push(cur); cur = []; } else cur.push(p.x.toFixed(1) + ',' + p.y.toFixed(1)); });
  if(cur.length) seg.push(cur);
  var last = null; g.pts.forEach(function(p){ if(p.y != null) last = p; });
  var s = '<svg class="ap-chart" viewBox="0 0 ' + g.W + ' ' + g.H + '" preserveAspectRatio="none" role="img" aria-label="' + apEsc(m.label) + ' trend">';
  if(g.bY != null) s += '<line x1="8" x2="' + (g.W - 8) + '" y1="' + g.bY.toFixed(1) + '" y2="' + g.bY.toFixed(1) + '" class="ap-ch-base"/>';
  if(g.tY != null) s += '<line x1="8" x2="' + (g.W - 8) + '" y1="' + g.tY.toFixed(1) + '" y2="' + g.tY.toFixed(1) + '" class="ap-ch-target"/>';
  seg.forEach(function(pp){ s += pp.length > 1 ? '<polyline points="' + pp.join(' ') + '" class="ap-ch-line"/>' : ''; });
  g.pts.forEach(function(p){ if(p.y != null) s += '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + (p === last ? 3.4 : 2) + '" class="' + (p === last ? 'ap-ch-last' : 'ap-ch-dot') + '"/>'; });
  s += '<text x="8" y="' + (g.H - 4) + '" class="ap-ch-x">' + apEsc(apPointLabel(m, g.first)) + '</text>';
  s += '<text x="' + (g.W - 8) + '" y="' + (g.H - 4) + '" text-anchor="end" class="ap-ch-x">' + apEsc(apPointLabel(m, g.last)) + '</text></svg>';
  return s + '<div class="ap-ch-key"><span class="k-line"></span>actual' + (g.tY != null ? '<span class="k-target"></span>target' : '') + (g.bY != null ? '<span class="k-base"></span>baseline' : '') + '</div>';
}
function apNextStep(p){
  var open = apPointSteps(p.id).filter(function(s){ return !s.done_at; });
  var dated = open.filter(function(s){ return s.due_date; }).sort(function(a, b){ return a.due_date < b.due_date ? -1 : 1; });
  return dated[0] || open[0] || null;
}
function apFigureBlock(m){
  var kind = apMeasureKind(m), v = apValue(m), dl = apDelta(m);
  return '<div class="ap-dfig"><div class="ap-dfig-top"><div class="ap-dfig-label">' + apEsc(m.label) + '</div>'
    + (kind === 'manual' ? '<span class="ap-mtag ap-tag-man">Typed in</span>' : '') + '</div>'
    + '<div class="ap-dfig-row"><div class="ap-dfig-val' + (v == null ? ' ap-mval-none' : '') + '">' + (v == null ? (kind === 'manual' ? '&mdash;' : 'No data') : v) + '</div>'
    + (dl ? '<div class="ap-delta ' + (dl.good === true ? 'good' : dl.good === false ? 'bad' : '') + '">' + dl.text + '</div>' : '') + '</div>'
    + (m.current_label ? '<div class="ap-mctx">' + apEsc(m.current_label) + '</div>' : '')
    + apFigNextLine(m) + apChartSVG(m)
    + (kind === 'live' ? '<button class="ap-mmore" onclick="apFigOpen(\'' + m.id + '\')">' + apFigMoreText(m) + ' &rsaquo;</button>' : '')
    + '<div class="ap-dfig-foot">Target <b>' + apEsc(m.target || '—') + '</b> &middot; Baseline <b>' + apEsc(m.baseline || '—') + '</b></div>'
    + '<div class="ap-msrc">' + (kind === 'manual' ? (m.updated_by ? 'Typed in by ' + apEsc(apName(m.updated_by)) + ' &middot; ' + apAgo(m.updated_at) : 'Not typed in yet')
        : apEsc(m.source || '') + ' &middot; ' + apEsc((m.frequency || '').toLowerCase()) + ' &middot; read ' + apAgo(m.updated_at)) + '</div></div>';
}
// One line per figure for the closed card: name, value, change. Nothing else.
function apFigureLine(m){
  var kind = apMeasureKind(m), v = apValue(m), dl = apDelta(m);
  return '<div class="ap-fline"><span class="ap-fl-lbl">' + apEsc(m.label) + '</span>'
    + '<span class="ap-fl-val">' + (v == null ? (kind === 'manual' ? '&mdash;' : 'No data') : v) + '</span>'
    + (dl ? '<span class="ap-delta ' + (dl.good === true ? 'good' : dl.good === false ? 'bad' : '') + '">' + dl.text + '</span>' : '<span></span>') + '</div>';
}
// The card stays short: title, status, progress, next step, one line per
// figure. Tapping it opens the detail in place — charts, target and baseline,
// source, what is coming, the latest note (Francesco 18 Oct: "keep the initial
// screen clean and tidy; if you click it gives the info"). Print = expanded.
function apDashToggle(pid){ AP.dashOpen = AP.dashOpen || {}; AP.dashOpen[pid] = !AP.dashOpen[pid]; apRepaint(); }
function apDashTile(p, forceOpen){
  var open = forceOpen || !!(AP.dashOpen && AP.dashOpen[p.id]);
  var st = apPointSteps(p.id), pc = apPct(st), done = st.filter(function(s){ return s.done_at; }).length;
  var nx = apNextStep(p), late = st.filter(apStepLate).length;
  var ms = AP.measures.filter(function(m){ return m.point_id === p.id; });
  var figs = ms.filter(function(m){ return apMeasureKind(m) !== 'coming'; });
  var coming = ms.filter(function(m){ return apMeasureKind(m) === 'coming'; });
  var note = AP.results.filter(function(r){ return r.point_id === p.id; })[0];
  var cm = AP.comments.filter(function(c){ return c.point_id === p.id; })[0];
  var h = '<div class="ap-tile' + (open ? ' open' : '') + '">'
    + '<button class="ap-tile-hit" onclick="apDashToggle(\'' + p.id + '\')" aria-expanded="' + open + '">'
    + '<span class="ap-tile-head"><span class="ap-tile-title"><span class="ap-num">' + p.num + '</span>' + apEsc(p.title) + '</span>' + apPill(apPointStatus(st)) + '</span>'
    + '<span class="ap-tile-prog">' + apBar(pc) + '<span>' + pc + '% &middot; ' + done + '/' + st.length + (late ? ' &middot; <b class="ap-red">' + late + ' late</b>' : '') + '</span></span>'
    + '<span class="ap-tile-next">' + (nx ? 'Next: ' + apEsc(nx.title) + (nx.due_date ? ' &middot; ' + (apStepLate(nx) ? '<b class="ap-red">was due ' + apDate(nx.due_date) + '</b>' : apDate(nx.due_date)) : '') : 'All steps done') + '</span>'
    + (figs.length ? '<span class="ap-tile-lines">' + figs.map(apFigureLine).join('') + '</span>' : '')
    + '<span class="ap-tile-more">' + (open ? 'Less ▴' : 'Details ▾') + '</span></button>';
  if(open){
    h += '<div class="ap-tile-detail">'
      + (nx ? '<div class="ap-tile-next2">Next step: <b>' + apEsc(nx.title) + '</b> &middot; ' + (nx.owner ? apEsc(nx.owner) : '<i>no owner</i>') + ' &middot; ' + (nx.due_date ? (apStepLate(nx) ? '<b class="ap-red">was due ' + apDate(nx.due_date) + '</b>' : 'due ' + apDate(nx.due_date)) : '<i>no date</i>') + '</div>' : '')
      + (figs.length ? '<div class="ap-tile-figs">' + figs.map(apFigureBlock).join('') + '</div>' : '')
      + (coming.length ? '<div class="ap-tile-coming">Coming: ' + coming.map(function(m){ return apEsc(m.label) + ' <i>(' + apEsc(m.current_label || 'not available yet') + ')</i>'; }).join(' &middot; ') + '</div>' : '')
      + (note ? '<div class="ap-tile-note"><span>Week of ' + apDate(note.week_start) + ' &middot; ' + apEsc(apName(note.author_email)) + '</span>' + apEsc(note.note) + '</div>'
        : cm ? '<div class="ap-tile-note"><span>Comment &middot; ' + apEsc(apName(cm.author_email)) + ' &middot; ' + apDoneDate(cm.created_at) + '</span>' + apEsc(cm.body) + '</div>' : '')
      + (forceOpen ? '' : '<button class="ap-linkbtn ap-tile-open" onclick="apOpen(\'' + p.id + '\')">Open point ' + p.num + ' &rsaquo;</button>')
      + '</div>';
  }
  return h + '</div>';
}
function apDashboard(){
  var pts = apOpenPoints(), nDone = apDonePoints().length;
  var h = ['<div class="ap-secbar"><div><div class="ap-sect">The ' + pts.length + ' open points</div><div class="ap-secsub">Tap a card for its charts and notes &middot; figures read ' + apAgo(apAutoRead())
    + (nDone ? ' &middot; <a href="#" onclick="apFilter(\'done\');return false">' + nDone + ' completed</a>' : '') + '</div></div>'
    + '<div class="ap-ab-btns"><button class="btn-q" ' + (AP.busyDl ? 'disabled' : '') + ' onclick="apExcel()">' + (AP.busyDl === 'xlsx' ? 'Building&hellip;' : 'Download Excel') + '</button>'
    + '<button class="btn-q" onclick="apPdf()">PDF</button></div></div>'];
  h.push('<div class="ap-cgrid">' + pts.map(apCard).join('') + '</div>');
  return h.join('');
}
// ── The card (mock-up B): every card the same size, the same four slots ──
//   title + status · progress · next step · one figure (or what is coming)
function apSpark(m){
  var hs = apHist(m); while(hs.length && hs[0].v == null) hs.shift();
  var vals = hs.filter(function(x){ return x.v != null; }).map(function(x){ return x.v; });
  if(vals.length < 2) return '';
  var t = apTargetNum(m), b = apBaseNum(m), all = vals.slice(); if(t != null) all.push(t); if(b != null) all.push(b);
  var lo = Math.min.apply(null, all), hi = Math.max.apply(null, all), pad = (hi - lo) * 0.12 || 1; lo -= pad; hi += pad;
  var W = 84, H = 28, n = hs.length;
  var X = function(i){ return 3 + i * (W - 6) / (n - 1); }, Y = function(v){ return 3 + (H - 6) * (1 - (v - lo) / (hi - lo)); };
  var seg = [], cur = [], last = null;
  hs.forEach(function(x, i){ if(x.v == null){ if(cur.length) seg.push(cur); cur = []; } else { cur.push(X(i).toFixed(1) + ',' + Y(x.v).toFixed(1)); last = [X(i), Y(x.v)]; } });
  if(cur.length) seg.push(cur);
  return '<svg class="ap-spark" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true">'
    + (t != null ? '<line x1="2" x2="' + (W - 2) + '" y1="' + Y(t).toFixed(1) + '" y2="' + Y(t).toFixed(1) + '" stroke="#C9A84C" stroke-dasharray="4 3" stroke-width="1"/>' : '')
    + seg.map(function(pp){ return pp.length > 1 ? '<polyline points="' + pp.join(' ') + '" fill="none" stroke="#6B1F2A" stroke-width="1.6"/>' : ''; }).join('')
    + (last ? '<circle cx="' + last[0].toFixed(1) + '" cy="' + last[1].toFixed(1) + '" r="2.4" fill="#6B1F2A"/>' : '') + '</svg>';
}
function apCardValue(m){
  if(m.input !== 'auto'){
    var of = String(m.target || '').match(/of\s+(\d+)/);
    return m.current == null ? '&mdash;' : (of ? Number(m.current) + ' of ' + of[1] : apValue(m));
  }
  if(AP_AVG4[m.key]){ var a4 = apAvg4(m); if(a4) return apNumText(m, a4.avg); }
  var v = apValue(m); return v == null ? 'No data' : v;
}
function apCardLabel(m){
  var l = m.short_label || m.label;
  if(m.key === 'visits3' && m.detail && m.detail.month) l += ' (' + new Date(m.detail.month + '-15T12:00:00Z').toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' }) + ')';
  return l;
}
function apCardFigure(p){
  var ms = AP.measures.filter(function(m){ return m.point_id === p.id; }).sort(function(a, b){ return (a.sort || 0) - (b.sort || 0); });
  var shown = ms.filter(function(m){ return apMeasureKind(m) !== 'coming'; });
  if(!shown.length){
    var coming = ms.filter(function(m){ return apMeasureKind(m) === 'coming'; });
    var t = coming.map(function(m){ return apEsc(m.short_label || m.label) + ' &middot; ' + apEsc(m.available_from || m.current_label || 'not yet'); }).join(' &middot; ');
    return '<span class="ap-cfig none">' + (t || 'No figure for this point') + '</span>';
  }
  var m = shown[0], two = shown[1], dl = apDelta(m);
  var d = m.input !== 'auto' ? '<span class="ap-cd muted">typed in</span>'
    : dl ? '<span class="ap-cd ' + (dl.good === true ? 'good' : dl.good === false ? 'bad' : 'muted') + '">' + (dl.diff === 0 ? '=' : (dl.diff > 0 ? '▲ ' : '▼ ') + apDiffText(m, dl.diff)) + '</span>' : '';
  var extra = two ? ' <span class="ap-c2">+ ' + apEsc(two.short_label || two.label) + ' ' + (apValue(two) == null ? '&mdash;' : apValue(two)) + '</span>' : '';
  return '<span class="ap-cfig"><span class="ap-cfig-l"><span class="t">' + apEsc(apCardLabel(m)) + extra + '</span><span class="v">' + apCardValue(m) + ' ' + d + '</span></span>' + apSpark(m) + '</span>';
}
function apCard(p){
  var st = apPointSteps(p.id), pc = apPct(st), done = st.filter(function(s){ return s.done_at; }).length, nx = apNextStep(p);
  var sub = nx ? (nx.owner ? apEsc(nx.owner) : 'No owner') + ' &middot; ' + (nx.due_date ? (apStepLate(nx) ? '<b class="ap-red">was due ' + apDate(nx.due_date) + '</b>' : 'due ' + apDate(nx.due_date)) : 'no date') : '';
  return '<button class="ap-c" onclick="apOpen(\'' + p.id + '\')" aria-label="Point ' + p.num + ': ' + apEsc(p.title) + '">'
    + '<span class="ap-c-top"><span class="ap-c-title"><span class="ap-num">' + p.num + '</span>' + apEsc(p.title) + apClip(apPointFiles(p.id).length) + '</span>' + apPill(apPointStatus(st)) + '</span>'
    + '<span class="ap-c-prog">' + apBar(pc) + '<span>' + pc + '% &middot; ' + done + '/' + st.length + '</span></span>'
    + '<span class="ap-c-next">' + (nx ? 'Next: ' + apEsc(nx.title) + '<small>' + sub + '</small>' : 'All steps done<small>&nbsp;</small>') + '</span>'
    + apCardFigure(p) + '</button>';
}

// ── Excel: summary, steps, figures, history, charts and notes ──────────────
function apStepStatus(s){ return s.done_at ? 'Done' : apStepLate(s) ? 'Late' : apStepSoon(s) ? 'Due this week' : s.due_date ? 'Open' : 'No date'; }
function apChartPNG(m){
  var g = apChartGeom(m, 640, 240); if(!g) return null;
  var c = document.createElement('canvas'); c.width = 640; c.height = 270;
  var x = c.getContext('2d'); x.fillStyle = '#FFFFFF'; x.fillRect(0, 0, 640, 270);
  x.font = 'bold 15px Arial'; x.fillStyle = '#6B1F2A'; x.fillText(m.label, 10, 20);
  x.save(); x.translate(0, 26);
  var line = function(y, col, dash){ if(y == null) return; x.setLineDash(dash || []); x.strokeStyle = col; x.lineWidth = 1.5; x.beginPath(); x.moveTo(8, y); x.lineTo(632, y); x.stroke(); x.setLineDash([]); };
  line(g.bY, '#B9A58C', [3, 4]); line(g.tY, '#C9A84C', [7, 5]);
  x.strokeStyle = '#6B1F2A'; x.lineWidth = 2.5; x.beginPath(); var on = false;
  g.pts.forEach(function(p){ if(p.y == null){ on = false; return; } if(!on){ x.moveTo(p.x, p.y); on = true; } else x.lineTo(p.x, p.y); });
  x.stroke(); x.fillStyle = '#6B1F2A';
  g.pts.forEach(function(p){ if(p.y != null){ x.beginPath(); x.arc(p.x, p.y, 3, 0, 7); x.fill(); } });
  x.font = '11px Arial'; x.fillStyle = '#8B7355';
  g.pts.forEach(function(p, i){ if(i === 0 || i === g.pts.length - 1 || g.pts.length <= 12){ x.textAlign = 'center'; x.fillText(apPointLabel(m, p.d), Math.min(612, Math.max(28, p.x)), 236); } });
  x.restore(); x.textAlign = 'left'; x.font = '11px Arial'; x.fillStyle = '#8B7355';
  x.fillText('Line: actual   Dashed gold: target ' + (m.target || '') + '   Dotted: baseline', 10, 266);
  return c.toDataURL('image/png');
}
async function apExcel(){
  if(AP.busyDl) return;
  AP.busyDl = 'xlsx'; apRepaint();
  try{
    if(typeof resLoadExcelJS !== 'function') throw new Error('the spreadsheet helper is not loaded');
    await resLoadExcelJS();
    var X = (typeof RES_XL === 'object') ? RES_XL : { VINO: '6B1F2A', SABBIA: 'F5F0E8', GOLD: 'C9A84C' };
    var wb = new ExcelJS.Workbook(); wb.creator = "Roberto's FOH App";
    var asOf = 'As of ' + apDate(apToday()) + ' ' + new Date().getFullYear() + ' · figures read ' + apAgo(apAutoRead());
    var mk = function(name, title, head, widths){
      var ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 3 }] });
      ws.columns = widths.map(function(w){ return { width: w }; });
      ws.getCell('A1').value = title; ws.getCell('A1').font = { bold: true, size: 14, color: { argb: 'FF' + X.VINO } };
      ws.getCell('A2').value = asOf; ws.getCell('A2').font = { size: 9, color: { argb: 'FF8B7355' } };
      var hr = ws.getRow(3); hr.values = head; hr.height = 20;
      hr.eachCell(function(c){ c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + X.VINO } }; c.alignment = { vertical: 'middle', wrapText: true }; });
      return ws;
    };
    var add = function(ws, vals){ var r = ws.addRow(vals); r.eachCell({ includeEmpty: true }, function(c){ c.alignment = { vertical: 'top', wrapText: true }; c.border = { bottom: { style: 'thin', color: { argb: 'FFE6DED2' } } }; }); return r; };
    var pts = AP.points.slice().sort(function(a, b){ return a.num - b.num; });
    var pt = function(id){ return AP.points.filter(function(p){ return p.id === id; })[0] || {}; };
    // 1. Summary
    var all = AP.steps, done = all.filter(function(s){ return s.done_at; }).length;
    var ws = mk('Summary', "Roberto's 3.0 action plan — summary", ['#', 'Point', 'Lead', 'Status', 'Progress', 'Steps done', 'Late', 'Next step', 'Owner', 'Due', 'Latest note'], [5, 32, 34, 14, 10, 11, 7, 34, 14, 12, 50]);
    pts.forEach(function(p){
      var st = apPointSteps(p.id), nx = apNextStep(p), note = AP.results.filter(function(r){ return r.point_id === p.id; })[0];
      var r = add(ws, [p.num, p.title, p.lead || '', AP_PILL[apPointStatus(st)][0], apPct(st) / 100, st.filter(function(s){ return s.done_at; }).length + ' of ' + st.length, st.filter(apStepLate).length,
        nx ? nx.title : 'All done', nx && nx.owner || '', nx && nx.due_date ? new Date(nx.due_date + 'T12:00:00') : '', note ? note.note : '']);
      r.getCell(5).numFmt = '0%'; r.getCell(10).numFmt = 'd mmm';
    });
    var tr = add(ws, ['', 'Whole plan', '', '', all.length ? done / all.length : 0, done + ' of ' + all.length, all.filter(apStepLate).length, '', '', '', '']);
    tr.font = { bold: true }; tr.getCell(5).numFmt = '0%';
    // 2. Steps
    ws = mk('Steps', 'Every step, with owner, date and status', ['#', 'Point', 'Step', 'Owner', 'Due', 'Status', 'Done on', 'Done by'], [5, 30, 44, 16, 12, 14, 12, 16]);
    pts.forEach(function(p){ apPointSteps(p.id).forEach(function(s){
      var r = add(ws, [p.num, p.title, s.title, s.owner || '', s.due_date ? new Date(s.due_date + 'T12:00:00') : '', apStepStatus(s), s.done_at ? new Date(s.done_at) : '', s.done_by && s.done_by !== 'seed' ? apName(s.done_by) : '']);
      r.getCell(5).numFmt = 'd mmm'; r.getCell(7).numFmt = 'd mmm';
      if(apStepLate(s)) r.getCell(6).font = { bold: true, color: { argb: 'FFB3261E' } };
    }); });
    // 3. Figures
    ws = mk('Figures', 'Figures: today, target, baseline and where each comes from', ['#', 'Point', 'Figure', 'Today', 'Detail', 'Target', 'Baseline', 'Change vs baseline', 'How it gets its number', 'Source', 'How often', 'Read / typed'], [5, 28, 34, 10, 40, 22, 30, 18, 16, 20, 12, 20]);
    pts.forEach(function(p){ AP.measures.filter(function(m){ return m.point_id === p.id; }).forEach(function(m){
      var kind = apMeasureKind(m), dl = apDelta(m);
      var r = add(ws, [p.num, p.title, m.label, m.current == null ? '' : Number(m.current), m.current_label || '', m.target || '', m.baseline || '', dl ? dl.text : '',
        kind === 'manual' ? 'Typed in' : kind === 'coming' ? 'Automatic — coming' : 'Automatic', m.source || '', m.frequency || '',
        kind === 'manual' ? (m.updated_by ? apName(m.updated_by) + ', ' + apAgo(m.updated_at) : 'not typed yet') : (m.updated_at ? apAgo(m.updated_at) : 'not read yet')]);
      if(m.unit === '%' && m.current != null){ r.getCell(4).value = Number(m.current) / 100; r.getCell(4).numFmt = '0.0%'; }
      if(m.unit === 'AED') r.getCell(4).numFmt = '"AED "#,##0';
    }); });
    // 4. History
    ws = mk('Weekly history', 'Weekly (and monthly) history of every figure',   // "History" is a reserved sheet name in Excel
    ['#', 'Point', 'Figure', 'Week / month', 'Value', 'Detail'], [5, 28, 34, 14, 10, 50]);
    pts.forEach(function(p){ AP.measures.filter(function(m){ return m.point_id === p.id; }).forEach(function(m){ apHist(m).forEach(function(h){
      var r = add(ws, [p.num, p.title, m.label, apMonthly(m) ? new Date(h.d + 'T12:00:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) : 'w/c ' + apDate(h.d),
        h.v == null ? '' : (m.unit === '%' ? h.v / 100 : h.v), h.closed ? 'Closed (Sundays until October)' : h.label]);
      if(m.unit === '%') r.getCell(5).numFmt = '0.0%';
      if(m.unit === 'AED') r.getCell(5).numFmt = '"AED "#,##0';
    }); }); });
    // 5. Charts
    ws = wb.addWorksheet('Charts'); ws.getCell('A1').value = 'Trend charts — actual against target and baseline'; ws.getCell('A1').font = { bold: true, size: 14, color: { argb: 'FF' + X.VINO } };
    ws.getCell('A2').value = asOf; ws.getCell('A2').font = { size: 9, color: { argb: 'FF8B7355' } };
    var row = 3;
    pts.forEach(function(p){ AP.measures.filter(function(m){ return m.point_id === p.id; }).forEach(function(m){
      var png = apChartPNG(m); if(!png) return;
      ws.getCell('A' + (row + 1)).value = p.num + '. ' + p.title; ws.getCell('A' + (row + 1)).font = { bold: true, color: { argb: 'FF8B7355' } };
      var id = wb.addImage({ base64: png, extension: 'png' });
      ws.addImage(id, { tl: { col: 0, row: row + 1 }, ext: { width: 640, height: 270 } });
      row += 16;
    }); });
    // 6. Notes
    ws = mk('Notes', 'Weekly notes, comments, proposed changes and approvals', ['#', 'Point', 'Type', 'Date', 'Who', 'Text', 'Status'], [5, 28, 16, 12, 14, 70, 22]);
    var notes = [];
    AP.results.forEach(function(r){ notes.push([r.point_id, 'Weekly note', r.week_start, r.author_email, r.note, '']); });
    AP.comments.forEach(function(c){ notes.push([c.point_id, 'Comment', String(c.created_at).slice(0, 10), c.author_email, c.body, '']); });
    AP.changes.forEach(function(c){ notes.push([c.point_id, 'Proposed change', String(c.created_at).slice(0, 10), c.proposed_by, c.proposal, c.status + (c.decided_by ? ' by ' + apName(c.decided_by) : '')]); });
    AP.weeks.forEach(function(w){ notes.push([null, 'Week ' + w.status, w.week_start, w.approved_by, w.note || '', '']); });
    notes.sort(function(a, b){ return (pt(a[0]).num || 0) - (pt(b[0]).num || 0) || (a[2] < b[2] ? -1 : 1); });
    if(!notes.length) add(ws, ['', '', '', '', '', 'Nothing written yet', '']);
    notes.forEach(function(n){ var p = pt(n[0]); var r = add(ws, [p.num || '', p.title || 'Whole plan', n[1], n[2] ? new Date(n[2] + 'T12:00:00') : '', apName(n[3]), n[4], n[5]]); r.getCell(4).numFmt = 'd mmm'; });
    var buf = await wb.xlsx.writeBuffer();
    var blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    var url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = "Roberto's 3.0 action plan " + apToday() + '.xlsx';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function(){ URL.revokeObjectURL(url); }, 1500);
    apSay('Excel downloaded.');
  }catch(e){ apFail('Excel not built', e); }
  finally{ AP.busyDl = false; apRepaint(); }
}

// ── PDF / Print: the dashboard, then one page per point ────────────────────
// Printed from a dedicated block so the app's bars, chips and buttons never
// reach the paper. "Save as PDF" in the print dialog gives the PDF.
function apPdf(){
  try{
    apCss();
    var pts = AP.points.slice().sort(function(a, b){ return a.num - b.num; });
    var all = AP.steps, done = all.filter(function(s){ return s.done_at; }).length;
    var h = '<div class="ap-print-head"><div class="ap-kick">Roberto\'s DIFC &middot; Executive</div><h1>Roberto\'s 3.0 action plan</h1>'
      + '<div>As of ' + apDate(apToday()) + ' ' + new Date().getFullYear() + ' &middot; plan progress <b>' + apPct(all) + '%</b> &middot; ' + done + ' of ' + all.length + ' steps done &middot; ' + all.filter(apStepLate).length + ' late</div></div>';
    h += '<div class="ap-tiles">' + pts.map(function(p){ return apDashTile(p, true); }).join('') + '</div>';
    pts.forEach(function(p){
      var hasHow = apPointSteps(p.id).some(function(s){ return !!apHowParts(s); });
      h += '<div class="ap-print-point"><h2>' + p.num + '. ' + apEsc(p.title) + '</h2><div class="ap-small">' + apEsc(p.goal || '') + '</div>' + (p.lead ? '<div class="ap-small"><b>Lead:</b> ' + apEsc(p.lead) + '</div>' : '')
        + '<table class="ap-print-table"><thead><tr><th>Step</th>' + (hasHow ? '<th>What Enrico said / how we fix it</th>' : '') + '<th>Owner</th><th>Due</th><th>Status</th></tr></thead><tbody>'
        + apPointSteps(p.id).map(function(s, i, arr){ return (s.area && (i === 0 || arr[i - 1].area !== s.area) ? '<tr class="ap-print-area"><td colspan="' + (hasHow ? 5 : 4) + '">' + apEsc(s.area) + '</td></tr>' : '') + '<tr><td>' + apEsc(s.title) + '</td>' + (hasHow ? '<td>' + apHowPrint(s) + '</td>' : '') + '<td>' + apPrintWho(s) + '</td><td>' + (s.due_date ? apDate(s.due_date) : '') + '</td><td>' + apStepStatus(s) + (s.done_at ? ' ' + apDoneDate(s.done_at) : '') + (s.confirmed_at ? '<br>Confirmed by ' + apEsc(apName(s.confirmed_by)) : (s.done_at && s.checker ? '<br>To confirm: ' + apEsc(s.checker) : '')) + '</td></tr>'; }).join('')
        + '</tbody></table>';
      var ns = AP.results.filter(function(r){ return r.point_id === p.id; }).map(function(r){ return '<li><b>Week of ' + apDate(r.week_start) + ', ' + apEsc(apName(r.author_email)) + ':</b> ' + apEsc(r.note) + '</li>'; })
        .concat(AP.comments.filter(function(c){ return c.point_id === p.id; }).map(function(c){ return '<li><b>' + apEsc(apName(c.author_email)) + ', ' + apDoneDate(c.created_at) + ':</b> ' + apEsc(c.body) + '</li>'; }));
      if(ns.length) h += '<div class="ap-print-notes"><b>Notes</b><ul>' + ns.join('') + '</ul></div>';
      h += '</div>';
    });
    var el = document.getElementById('ap-print');
    if(!el){ el = document.createElement('div'); el.id = 'ap-print'; document.body.appendChild(el); }
    el.innerHTML = h;
    // Only while the plan is printing: any other module's print stays as it was.
    document.body.classList.add('ap-printing');
    var done = function(){ document.body.classList.remove('ap-printing'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    setTimeout(function(){ window.print(); }, 50);
  }catch(e){ apFail('PDF not built', e); }
}

function apCss(){
  if(document.getElementById('ap-css')) return;
  var s = document.createElement('style'); s.id = 'ap-css';
  s.textContent = [
    // The room behind, a wine wash over it, everything on a cream sheet — the same
    // device as Private Events. Day room (light rooms only); a slow connection
    // shows the sand colour, never a grey hole.
    '.ap-wrap{max-width:1080px;margin:0 auto;padding:6px 0 48px;font-family:var(--font-sans);color:var(--text);position:relative;isolation:isolate}',
    '.ap-wrap::before,.ap-wrap::after{content:"";position:fixed;inset:0;pointer-events:none}',
    '.ap-wrap::before{z-index:-2;background:#cdbba6 url(venue-chandelier.jpg) center/cover}',
    '.ap-wrap::after{z-index:-1;background:linear-gradient(180deg,rgba(43,1,4,.58) 0,rgba(43,1,4,.42) 10%,rgba(43,1,4,.38) 62%,rgba(43,1,4,.56) 100%)}',
    '.ap-sheet{background:#F4EDE1;border-radius:16px;padding:20px 22px 24px;box-shadow:0 34px 76px -34px rgba(20,4,4,.94)}',
    '@media print{.ap-wrap::before,.ap-wrap::after{display:none}.ap-sheet{box-shadow:none}}',
    '.ap-head{background:var(--vino);color:#fff;border-radius:16px;padding:22px 26px;margin-bottom:16px}',
    '.ap-head-row{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}',
    '.ap-kick{font-size:12px;letter-spacing:.18em;text-transform:uppercase;color:var(--gold-light);font-weight:500}',
    '.ap-title{font-family:var(--font-serif);font-size:32px;line-height:1.15;margin-top:6px}',
    '.ap-sub{font-size:14px;color:#EBDCCB;margin-top:6px}',
    '.ap-weekpill{background:var(--gold-light);color:var(--text);border-radius:999px;padding:7px 16px;font-size:14px;font-weight:600;white-space:nowrap}',
    '.ap-weekpill-wait{background:#F3E7C6}',
    '.ap-cards{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin-bottom:16px}',
    '.ap-card{background:var(--surface);border:1px solid var(--border);border-radius:14px;padding:16px 20px;margin-bottom:14px}',
    '.ap-cards .ap-card{margin-bottom:0}',
    '.ap-lbl{font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--text-light);font-weight:500}',
    '.ap-big{font-family:var(--font-serif);font-size:34px;line-height:1.2;margin:6px 0 8px;color:var(--text)}',
    '.ap-red{color:#B3261E}',
    '.ap-small{font-size:13px;color:var(--text-light);margin-top:4px;line-height:1.5}',
    '.ap-bar{background:#EDE4D6;border-radius:4px;height:8px;overflow:hidden}',
    '.ap-bar div{background:var(--vino);height:8px;border-radius:4px}',
    '.ap-filters{display:flex;gap:8px;flex-wrap:wrap;margin:6px 0 12px}',
    '.ap-chip{border:1px solid var(--border-strong);background:var(--surface);color:var(--text);border-radius:999px;padding:8px 16px;font-size:14px;cursor:pointer;min-height:40px}',
    '.ap-chip.on{background:var(--vino);color:#fff;border-color:var(--vino)}',
    '.ap-group{font-size:12px;letter-spacing:.16em;text-transform:uppercase;color:var(--text-light);font-weight:600;margin:16px 4px 8px}',
    '.ap-list{padding:4px 0}',
    '.ap-row{display:grid;grid-template-columns:40px 1fr 220px 52px 128px;align-items:center;gap:12px;width:100%;background:none;border:0;border-bottom:1px solid var(--border);padding:14px 20px;text-align:left;cursor:pointer;font:inherit;color:inherit;min-height:56px}',
    '.ap-row:last-child{border-bottom:0}.ap-row:hover{background:var(--surface2)}',
    '.ap-num{font-family:var(--font-serif);font-size:22px;color:var(--vino)}',
    '.ap-ptitle{font-size:17px}.ap-pct{font-size:15px;color:var(--text-light)}',
    '.ap-gtag{display:block;font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--text-light);margin-top:3px}',
    '.ap-pill{display:inline-block;border-radius:999px;padding:5px 12px;font-size:13px;font-weight:600;white-space:nowrap;text-align:center}',
    '.ap-p-ok{background:#E3F0E6;color:#1E6B3A}.ap-p-done{background:#1E6B3A;color:#fff}.ap-p-soon{background:#FBEFD5;color:#8A5300}.ap-p-late{background:#F8E1E0;color:#A1231B}.ap-p-none{background:#EEE8DE;color:#5C4A36}',
    '.ap-week textarea{margin-top:10px}',
    '.ap-btns{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}',
    '.ap-btn{border:1px solid var(--border-strong);background:var(--surface);color:var(--vino);border-radius:10px;padding:10px 16px;font-size:14px;font-weight:600;cursor:pointer;min-height:44px}',
    '.ap-btn:disabled{opacity:.55;cursor:default}',
    '.ap-btn-main{background:var(--vino);color:#fff;border-color:var(--vino)}',
    '.ap-in{border:1px solid var(--border-strong);border-radius:8px;padding:9px 10px;font:inherit;font-size:15px;color:var(--text);background:#fff;min-height:42px}',
    '.ap-ta{width:100%;resize:vertical;margin-top:8px}',
    '.ap-back{background:none;border:0;color:var(--vino);font-size:15px;font-weight:600;padding:8px 0 12px;cursor:pointer;min-height:44px}',
    '.ap-goal{font-size:16px;color:var(--text-mid);margin:0 4px 14px;line-height:1.5}',
    '.ap-lead{font-size:14px;color:var(--text-dark,#2C1810);margin:-6px 4px 14px;line-height:1.45}.ap-lead span{font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#6B1F2A;margin-right:8px}',
    '.ap-steps{padding:6px 20px}',
    '.ap-how{margin-top:10px;border:1px solid rgba(107,31,42,.18);border-radius:10px;overflow:hidden;background:#fff}'
    + '.ap-how-row{display:grid;grid-template-columns:150px minmax(0,1fr);gap:12px;padding:9px 12px;font-size:14.5px;line-height:1.45}'
    + '.ap-how-fix{border-top:1px solid rgba(107,31,42,.12);background:#FBF7F0}'
    + '.ap-how-lbl{font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:#6B1F2A;padding-top:2px}.ap-how-fix .ap-how-lbl{color:#1E5B35}'
    + '.ap-how-score{display:inline-block;margin-left:4px;background:#6B1F2A;color:#fff;border-radius:5px;padding:0 6px;font-size:11.5px;letter-spacing:0}'
    + '.ap-how-txt{color:var(--text);overflow-wrap:anywhere}'
    + '@media(max-width:560px){.ap-how-row{grid-template-columns:1fr;gap:3px}}',
    '.ap-area-head{display:flex;justify-content:space-between;align-items:baseline;gap:10px;margin:22px 0 8px;border-bottom:2px solid var(--vino);padding-bottom:4px}.ap-area-head h3{font-family:var(--font-serif);font-weight:400;font-size:22px;margin:0;color:var(--vino)}.ap-area-head span{font-size:13px;color:var(--text-light)}'
    + '.ap-astop{display:flex;justify-content:space-between;align-items:flex-start;gap:10px}.ap-sc{flex:none;font-size:12.5px;font-weight:700;color:#fff;border-radius:6px;padding:1px 8px}.ap-sc1,.ap-sc2{background:#A32D2D}.ap-sc3{background:#B8860B}.ap-sc4,.ap-sc5{background:#5E8C61}'
    + '.ap-asaid{font-size:14px;color:var(--text-light);margin-top:4px;line-height:1.45}.ap-asaid i{color:var(--text)}.ap-afix{font-size:14px;margin-top:3px;line-height:1.45}'
    + '.ap-awho{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:9px;font-size:13px}.ap-who{border:1px solid var(--border-strong);border-radius:999px;padding:2px 10px;color:var(--text-light)}.ap-who b{color:var(--text)}.ap-who-j{background:#FBF1F2;border-color:#d9b3b9}.ap-arr{color:var(--text-light)}'
    + '.ap-astatus{margin-top:8px;font-size:13px}.ap-st{color:var(--text-light)}.ap-st-late{color:#B3261E;font-weight:600}.ap-st-wait{background:#FFF3D6;color:#6B4A00;border-radius:999px;padding:3px 10px}.ap-st-ok{background:#E6F2EA;color:#1E5B35;border-radius:999px;padding:3px 10px}'
    + '.ap-confirm{margin-left:6px;min-height:32px;padding:4px 14px}.ap-lnk{background:none;border:0;color:var(--vino);text-decoration:underline;cursor:pointer;font-size:13px}',
    '.ap-lbl-new{background:#EEF3FA;border-radius:8px;padding:2px 6px}',
    '.ap-step{display:flex;gap:14px;padding:14px 0;border-bottom:1px solid var(--border)}.ap-step:last-child{border-bottom:0}',
    '.ap-check{width:26px;height:26px;accent-color:#1E6B3A;flex:none;margin-top:2px;cursor:pointer}',
    '.ap-sbody{flex:1;min-width:0}.ap-stitle{font-size:17px}.ap-ssub{font-size:14px;color:var(--text-light);margin-top:3px}',
    '.ap-app{font-size:11px;letter-spacing:.08em;text-transform:uppercase;background:#F3E7C6;color:#7A5A12;border-radius:6px;padding:2px 6px;vertical-align:middle}',
    '.ap-sedit{display:flex;gap:12px;flex-wrap:wrap;margin-top:8px}.ap-sedit label,.ap-move label{font-size:13px;color:var(--text-light);display:flex;align-items:center;gap:6px}',
    '.ap-move{background:#FBF3EE;border:1px solid #EBC9C2;border-radius:10px;padding:12px;margin-top:10px}',
    '.ap-sec{font-family:var(--font-serif);font-size:21px;color:var(--vino);margin:20px 4px 10px}',
    '.ap-tablewrap{overflow-x:auto;padding:6px 10px}',
    '.ap-table{width:100%;border-collapse:collapse;font-size:14px;min-width:640px}',
    '.ap-table th{text-align:left;font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:var(--text-light);font-weight:600;padding:10px;border-bottom:1px solid var(--border)}',
    '.ap-table td{padding:12px 10px;border-bottom:1px solid var(--border);vertical-align:top}.ap-table tr:last-child td{border-bottom:0}',
    '.ap-num-in{width:90px}.ap-nodata{color:var(--text-light);font-style:italic}',
    '.ap-wk{padding:10px 0;border-bottom:1px solid var(--border)}.ap-note{margin-top:4px}',
    '.ap-change{display:flex;justify-content:space-between;gap:12px;padding:10px 0;border-bottom:1px solid var(--border);flex-wrap:wrap}',
    '.ap-comment{padding:10px 0;border-bottom:1px solid var(--border)}',
    '.ap-srow{display:flex;gap:12px;align-items:flex-start;padding:12px 20px;border-bottom:1px solid var(--border)}.ap-srow:last-child{border-bottom:0}',
    '.ap-slink{background:none;border:0;text-align:left;font:inherit;color:inherit;cursor:pointer;padding:0;display:flex;flex-direction:column}',
    '.ap-empty{color:var(--text-light)}',
    '.ap-msg-bad{background:#F8E1E0;color:#7E1A14;border-color:#EBC0BC}.ap-msg-ok{background:#E3F0E6;color:#1E5B33;border-color:#BFDCC8}',
    '.ap-toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:9000;max-width:min(560px,calc(100vw - 32px));border:1px solid;border-radius:12px;padding:12px 18px;font-size:15px;box-shadow:0 6px 24px rgba(44,24,16,.18);display:flex;gap:12px;align-items:center}',
    '.ap-x{background:none;border:0;font-size:22px;line-height:1;color:inherit;cursor:pointer;min-width:32px;min-height:32px}',
    '.ap-plan-head{font-size:15px}',
    '.ap-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-top:14px}',
    '.ap-kpi{background:#fff;border:1px solid #E9E1D6;border-radius:12px;padding:14px 18px;min-height:96px}',
    'button.ap-kpi-btn{display:block;width:100%;text-align:left;font:inherit;color:inherit;cursor:pointer}.ap-kpi-btn:hover{border-color:#C9A7A3}.ap-kpi-btn:focus-visible{outline:2px solid #B08A4A;outline-offset:2px}.ap-kpi-see{color:var(--vino);font-weight:600;white-space:nowrap}',
    '.ap-kpi .l{font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--text-light);font-weight:600}',
    '.ap-kpi .v{font-family:var(--font-serif);font-size:32px;line-height:1.1;margin-top:8px;color:var(--text);font-feature-settings:"lnum"}',
    '.ap-kpi .s{font-size:12px;color:var(--text-light);margin-top:4px}.ap-kpi .ap-bar{margin-top:10px;height:6px}.ap-kpi .ap-bar div{height:6px}',
    '.ap-approve{display:flex;justify-content:space-between;align-items:center;gap:12px;background:#fff;border:1px solid #E9E1D6;border-radius:12px;padding:12px 16px;margin-top:12px;font-size:14px;color:var(--text)}',
    '.ap-approve b{font-weight:600}.ap-ab-btns{display:flex;gap:8px;flex:none}.ap-ab-ask{display:flex;gap:8px;flex:1;max-width:520px}.ap-ab-ask .ap-in{flex:1;min-height:38px;font-size:14px}',
    '.btn-q{font:inherit;font-size:13px;font-weight:600;border-radius:9px;padding:9px 14px;border:1px solid #D9CBB9;background:#fff;color:var(--vino);cursor:pointer;white-space:nowrap;min-height:38px}',
    '.btn-q.main{background:var(--vino);border-color:var(--vino);color:#fff}.btn-q:disabled{opacity:.55;cursor:default}',
    '.ap-tabs{display:flex;gap:2px;background:#EDE5DA;border-radius:10px;padding:3px;margin-top:20px;width:max-content;max-width:100%;overflow-x:auto}',
    '.ap-tabs button{font:inherit;font-size:13px;padding:7px 14px;border-radius:8px;border:0;background:none;color:var(--text-mid);cursor:pointer;white-space:nowrap;min-height:34px}',
    '.ap-tcount{display:inline-block;min-width:18px;margin-left:5px;padding:0 6px;border-radius:999px;background:#EDE5DA;color:var(--text);font-size:11px;font-weight:600;line-height:18px}.ap-tcount.late{background:#F6D8D8;color:#8B1E1E}',
    '.ap-my-head{margin:16px 0 4px;font-size:14px}.ap-my-head a{color:var(--vino)}.ap-my .ap-slink{flex:1 1 auto;min-width:0}.ap-mydate{flex:none;font-size:13px;color:var(--text-mid);white-space:nowrap;padding-left:8px;align-self:center}',
    '.ap-tabs button.on{background:#fff;color:var(--text);font-weight:600;box-shadow:0 1px 2px rgba(0,0,0,.08)}',
    '.ap-donebar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;background:#F3EEE6;border:1px solid #DDD0BF;border-radius:12px;padding:12px 14px;margin:10px 0;font-size:13px}.ap-done-note{margin:8px 2px 0}.ap-secsub a{color:var(--vino);font-weight:600}',
    '.ap-subtabs{display:flex;gap:6px;margin:14px 0 10px;flex-wrap:wrap}.ap-subtabs button{font:inherit;font-size:12px;padding:6px 12px;border-radius:999px;border:1px solid #DDD0BF;background:#fff;color:var(--text-mid);cursor:pointer;min-height:32px}.ap-subtabs button.on{background:var(--vino);border-color:var(--vino);color:#fff}',
    '.ap-secbar{display:flex;justify-content:space-between;align-items:flex-end;gap:12px;margin:22px 2px 10px}',
    '.ap-sect{font-family:var(--font-serif);font-size:22px;color:var(--vino)}.ap-secsub{font-size:12px;color:var(--text-light);margin-top:2px}',
    '.ap-cgrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}',
    '.ap-c{all:unset;box-sizing:border-box;background:#fff;border:1px solid #E9E1D6;border-radius:12px;padding:16px 18px;display:grid;grid-template-rows:28px 22px 40px 64px;row-gap:8px;height:206px;cursor:pointer;min-width:0;transition:border-color .15s,box-shadow .15s}',
    '.ap-c:hover{border-color:#D9CBB9;box-shadow:0 6px 18px -10px rgba(44,24,16,.25)}.ap-c:focus-visible{outline:2px solid var(--gold);outline-offset:3px}',
    '.ap-c>*{min-width:0}',
    '.ap-c-top{display:flex;justify-content:space-between;align-items:center;gap:10px}',
    '.ap-c-title{font-family:var(--font-serif);font-size:18px;color:var(--text);display:flex;gap:10px;align-items:baseline;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}',
    '.ap-c-top .ap-pill{min-width:92px;flex:none}',
    '.ap-c-prog{display:grid;grid-template-columns:1fr 64px;gap:10px;align-items:center;font-size:12px;color:var(--text-light);text-align:right}.ap-c-prog .ap-bar{height:6px}.ap-c-prog .ap-bar div{height:6px}',
    '.ap-c-next{font-size:13px;color:var(--text-mid);border-top:1px solid #E9E1D6;padding-top:8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:block}',
    '.ap-c-next small{display:block;font-size:12px;color:var(--text-light);overflow:hidden;text-overflow:ellipsis}',
    '.ap-cfig{display:grid;grid-template-columns:minmax(0,1fr) 96px;align-items:center;gap:12px;background:#FBF8F3;border-radius:9px;padding:8px 12px;min-width:0}',
    '.ap-cfig-l{display:block;min-width:0}.ap-cfig .t{display:block;font-size:12px;color:var(--text-mid);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.ap-cfig .v{display:block;font-family:var(--font-serif);font-size:22px;line-height:1.15;color:var(--text);white-space:nowrap;font-feature-settings:"lnum"}',
    '.ap-cfig.none{display:flex;align-items:center;color:#A8957F;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.ap-c2{color:#A8957F}.ap-cd{font-family:var(--font-sans);font-size:12px;font-weight:600}.ap-cd.good{color:#1E6B3A}.ap-cd.bad{color:#A1231B}.ap-cd.muted{color:#A8957F;font-weight:500}',
    '.ap-spark{width:84px;height:28px;display:block;margin-left:auto}',
    '@media (max-width:820px){.ap-cgrid{grid-template-columns:minmax(0,1fr)}.ap-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}',
    '@media (max-width:600px){.ap-c{grid-template-rows:46px 22px 40px 64px;height:226px}.ap-c-title{white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;line-height:1.25;font-size:17px;align-items:flex-start}.ap-c-title .ap-num{flex:none;margin-right:8px}.ap-c2{display:none}.ap-cfig.none{white-space:normal;line-height:1.4}.ap-tabs{display:flex;width:100%;overflow:visible}.ap-tabs button{flex:1 1 auto;padding:7px 6px;font-size:12px;text-align:center}.ap-approve{flex-direction:column;align-items:stretch}.ap-ab-btns .btn-q{flex:1}.ap-ab-ask{max-width:none}.ap-secbar{flex-direction:column;align-items:flex-start}.ap-cfig{grid-template-columns:minmax(0,1fr) 70px}.ap-spark{width:70px}.ap-kpi .v{font-size:26px}.ap-kpi{min-height:86px}}',
    '.ap-dl{margin-top:0}',
    '.ap-tiles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;align-items:start}',
    '.ap-tile-hit{all:unset;box-sizing:border-box;display:flex;flex-direction:column;gap:9px;width:100%;cursor:pointer}',
    '.ap-tile-hit:focus-visible{outline:2px solid var(--gold);outline-offset:4px;border-radius:8px}',
    '.ap-tile-lines{display:flex;flex-direction:column;gap:6px;border-top:1px solid var(--border);padding-top:9px}',
    '.ap-fline{display:grid;grid-template-columns:1fr auto;column-gap:10px;align-items:baseline}',
    '.ap-fl-lbl{font-size:13px;color:var(--text-mid)}.ap-fl-val{font-family:var(--font-serif);font-size:20px;color:var(--text);text-align:right}',
    '.ap-fline .ap-delta{grid-column:1 / -1;font-size:11px;margin-top:-2px}',
    '.ap-tile-more{font-size:12px;color:var(--vino);font-weight:600;align-self:flex-end}',
    '.ap-tile-detail{display:flex;flex-direction:column;gap:12px;border-top:1px solid var(--border);padding-top:12px}',
    '.ap-tile-next2{font-size:13px;color:var(--text-mid);line-height:1.5}.ap-tile-open{font-size:13px;font-weight:600;align-self:flex-start}',
    '.ap-tile{background:#fff;border:1px solid var(--border);border-radius:14px;padding:16px 18px;display:flex;flex-direction:column;gap:10px;break-inside:avoid}',
    '.ap-tile-head{display:flex;justify-content:space-between;align-items:flex-start;gap:10px}',
    '.ap-tile-title{font-family:var(--font-serif);font-size:19px;color:var(--text);display:flex;gap:10px;align-items:baseline}',
    '.ap-tile-title .ap-num{font-size:20px}',
    '.ap-tile-prog{display:grid;grid-template-columns:1fr auto;gap:10px;align-items:center;font-size:13px;color:var(--text-light)}',
    '.ap-tile-next{font-size:13px;color:var(--text-mid);line-height:1.45;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.ap-tile-figs{display:flex;flex-direction:column;gap:14px}',
    '.ap-dfig-top{display:flex;justify-content:space-between;gap:8px;align-items:center}.ap-dfig-label{font-size:14px;color:var(--text-mid)}',
    '.ap-dfig-row{display:flex;align-items:baseline;gap:12px;flex-wrap:wrap}',
    '.ap-dfig-val{font-family:var(--font-serif);font-size:30px;line-height:1.15;color:var(--text)}',
    '.ap-delta{font-size:12px;font-weight:600;color:var(--text-light)}.ap-delta.good{color:#1E6B3A}.ap-delta.bad{color:#A1231B}',
    '.ap-chart{width:100%;height:84px;display:block;margin-top:6px}',
    '.ap-ch-line{fill:none;stroke:#6B1F2A;stroke-width:2;vector-effect:non-scaling-stroke}.ap-ch-dot{fill:#6B1F2A}.ap-ch-last{fill:#6B1F2A;stroke:#fff;stroke-width:1.5}',
    '.ap-ch-target{stroke:#C9A84C;stroke-width:1.5;stroke-dasharray:6 4;vector-effect:non-scaling-stroke}.ap-ch-base{stroke:#B9A58C;stroke-width:1;stroke-dasharray:2 3;vector-effect:non-scaling-stroke}',
    '.ap-ch-x{font-size:10px;fill:#8B7355;font-family:var(--font-sans)}',
    '.ap-ch-key{display:flex;gap:12px;align-items:center;font-size:11px;color:var(--text-light);margin-top:2px}.ap-ch-key span{display:inline-block;width:16px;margin-right:-6px;vertical-align:middle;border-top:2px solid #6B1F2A}.ap-ch-key .k-target{border-top:2px dashed #C9A84C}.ap-ch-key .k-base{border-top:2px dotted #B9A58C}',
    '.ap-dfig-foot{font-size:12px;color:var(--text-mid);margin-top:6px;line-height:1.5}.ap-dfig-foot b{font-weight:500;color:var(--text)}',
    '.ap-tile-coming{font-size:12px;color:var(--text-light);border-top:1px solid var(--border);padding-top:8px;line-height:1.5}',
    '.ap-tile-note{font-size:13px;color:var(--text);background:var(--surface2);border-radius:10px;padding:10px 12px;line-height:1.5}.ap-tile-note span{display:block;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--text-light);margin-bottom:2px}',
    '#ap-print{display:none}',
    '@media print{@page{size:A4;margin:12mm}body.ap-printing>*:not(#ap-print){display:none!important}body.ap-printing #ap-print{display:block!important;font-family:Arial,sans-serif;color:#2C1810}#ap-print .ap-tiles{grid-template-columns:1fr 1fr;gap:8px}#ap-print .ap-tile{border:1px solid #DDD3C6;padding:10px 12px;gap:6px}#ap-print .ap-tile-title{font-size:15px}#ap-print .ap-dfig-val{font-size:22px}#ap-print .ap-chart{height:60px}.ap-print-head{margin-bottom:10px}.ap-print-head h1{font-family:Georgia,serif;color:#6B1F2A;font-size:24px;margin:4px 0}.ap-print-point{break-inside:avoid;margin-top:16px}#ap-print .ap-tile-more{display:none}.ap-print-point h2{font-family:Georgia,serif;color:#6B1F2A;font-size:18px;margin:0 0 4px}.ap-print-table{width:100%;border-collapse:collapse;font-size:11px;margin-top:8px}.ap-print-table th{text-align:left;background:#6B1F2A;color:#fff;padding:5px 6px}.ap-print-table td{border-bottom:1px solid #E6DED2;padding:5px 6px;vertical-align:top}.ap-print-area td{background:#F4EDE1;color:#6B1F2A;font-weight:bold;font-size:12px;padding-top:8px}.ap-print-notes{font-size:11px;margin-top:10px}.ap-print-notes ul{margin:4px 0 0 16px}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}',
    '@media (max-width:820px){.ap-tiles{grid-template-columns:1fr}.ap-datahead{flex-wrap:wrap}}',
    '.ap-datahead{display:flex;justify-content:space-between;align-items:flex-end;gap:14px;margin:6px 2px 14px}',
    '.ap-dtitle{font-family:var(--font-serif);font-size:26px;color:var(--vino);line-height:1.1}',
    '.ap-dsec{font-size:12px;letter-spacing:.16em;text-transform:uppercase;color:var(--text-light);font-weight:600;margin:18px 4px 10px}',
    '.ap-mgrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin-bottom:6px}',
    '.ap-mcard{background:#fff;border:1px solid var(--border);border-radius:14px;padding:16px 18px 14px;display:flex;flex-direction:column}',
    '.ap-mtop{display:flex;justify-content:space-between;align-items:center;gap:10px;min-height:22px}',
    '.ap-mpoint{background:none;border:0;padding:0;font:inherit;font-size:12px;letter-spacing:.06em;color:var(--vino);cursor:pointer;text-align:left}',
    '.ap-mtag{font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;border-radius:999px;padding:3px 9px;white-space:nowrap}',
    '.ap-tag-auto{background:#EEF3F6;color:#2F5A73}.ap-tag-man{background:#FBF1DC;color:#7A4B00}',
    '.ap-mlabel{font-size:15px;color:var(--text-mid);margin-top:8px}',
    '.ap-mval{font-family:var(--font-serif);font-size:36px;line-height:1.15;color:var(--text);margin-top:4px}',
    '.ap-mval-none{font-size:22px;color:var(--text-light)}',
    '.ap-mval-in{font-family:var(--font-serif);font-size:24px;width:120px;margin-top:4px}',
    '.ap-mctx{font-size:13px;color:var(--text-light);margin-top:2px;line-height:1.45}',
    '.ap-mfoot{display:grid;grid-template-columns:1fr 1fr;gap:12px;border-top:1px solid var(--border);margin-top:14px;padding-top:10px}',
    '.ap-mfoot span{display:block;font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--text-light)}',
    '.ap-mfoot b{display:block;font-weight:500;font-size:13px;color:var(--text);margin-top:2px;line-height:1.4}',
    '.ap-msrc{font-size:12px;color:var(--text-light);margin-top:10px}',
    '.ap-coming{padding:4px 18px}',
    '.ap-crow{display:flex;justify-content:space-between;align-items:center;gap:14px;padding:12px 0;border-bottom:1px solid var(--border)}.ap-crow:last-child{border-bottom:0}',
    '.ap-clabel{font-size:15px;color:var(--text)}.ap-cwhen{font-size:13px;color:var(--text-light);text-align:right;max-width:46%}',
    '@media (max-width:820px){.ap-mgrid{grid-template-columns:1fr}.ap-sheet{padding:16px 14px 20px;border-radius:14px}}',
    '@media (max-width:480px){.ap-wrap{padding-top:0}.ap-crow{flex-direction:column;align-items:flex-start;gap:4px}.ap-cwhen{text-align:left;max-width:none}}',
    '.ap-badge{display:inline-block;border-radius:6px;padding:2px 8px;font-size:12px;font-weight:600;letter-spacing:.02em}',
    '.ap-auto{background:#E3EEF5;color:#1F4E6B}.ap-man{background:#FBEFD5;color:#7A4B00}',
    '.ap-numhead{display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap}',
    '.ap-numtable{min-width:900px}.ap-linkbtn{background:none;border:0;padding:0;font:inherit;color:var(--vino);cursor:pointer;text-align:left}',
    '.ap-more{margin-top:18px;padding:0 4px}.ap-more summary{cursor:pointer;color:var(--text-light);font-size:14px;min-height:40px;display:flex;align-items:center}',
    '@media (max-width:820px){.ap-cards{grid-template-columns:repeat(2,minmax(0,1fr))}.ap-row{grid-template-columns:32px 1fr auto;grid-template-areas:"n t p" "n b s"}.ap-num{grid-area:n}.ap-ptitle{grid-area:t}.ap-pct{grid-area:p;text-align:right}.ap-rowbar{grid-area:b}.ap-row .ap-pill{grid-area:s;justify-self:end}.ap-title{font-size:26px}}',
    // files on steps (10 Nov 2026)
    '.ap-clip{display:inline-flex;align-items:center;gap:3px;font-size:13px;font-weight:600;color:var(--vino);vertical-align:middle;white-space:nowrap}.ap-clip svg{flex:none}',
    '.ap-files{display:flex;flex-direction:column;gap:6px;margin-top:10px}',
    '.ap-file{display:flex;align-items:center;gap:10px;width:100%;min-width:0;text-align:left;font:inherit;color:inherit;background:#FBF7F2;border:1px solid var(--border);border-radius:10px;padding:8px 10px;cursor:pointer;min-height:52px}',
    '.ap-file:hover{border-color:var(--border-strong)}',
    '.ap-file-ic{flex:0 0 34px;height:40px;border-radius:5px;background:var(--vino);color:#fff;font-size:9px;font-weight:700;letter-spacing:.06em;display:flex;align-items:flex-end;justify-content:center;padding-bottom:5px}',
    '.ap-file-meta{min-width:0;flex:1;display:flex;flex-direction:column}',
    '.ap-file-n{font-size:15px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ap-file-s{font-size:12px;color:var(--text-light)}',
    '.ap-ask{border-top:1px dashed var(--border-strong);margin-top:10px;padding-top:10px;font-size:14px}',
    '.ap-filebtn,.ap-filelink{position:relative;display:inline-flex;align-items:center;cursor:pointer}',
    '.ap-filebtn input,.ap-filelink input{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}',
    '.ap-filebtn:focus-within,.ap-filelink:focus-within{outline:2px solid #B08A4A;outline-offset:2px}',
    '.ap-act{margin-top:8px;border-left:3px solid #1E6B3A;background:#F1F7F2;border-radius:0 8px 8px 0;padding:8px 12px;font-size:15px;line-height:1.45;white-space:pre-wrap;overflow-wrap:anywhere}.ap-act-l{display:block;font-size:12.5px;font-weight:600;color:#1E5B35;margin-bottom:2px}.ap-actlink{font-weight:600;min-height:32px}',
    '.ap-fileadd{margin-top:8px;font-size:14px}.ap-filelink{font-weight:600;min-height:32px}',
    '.ap-srow-files{padding:0 20px 12px 58px;border-bottom:1px solid var(--border);margin-top:-6px}.ap-srow-files .ap-files{margin-top:0}',
    '.ap-mcard-open{cursor:pointer}.ap-mcard-open:hover{border-color:#C9B7A2}',
    '.ap-mmore{align-self:flex-start;margin-top:10px;background:none;border:1px solid var(--border);border-radius:999px;padding:7px 14px;font:inherit;font-size:14px;font-weight:600;color:var(--vino);cursor:pointer;min-height:36px}.ap-mmore:hover{background:#F7F1EA}',
    '.ap-mnext{color:var(--vino)}',
    '.ap-fig-box{background:#fff;border-radius:16px;width:100%;max-width:760px;max-height:100%;display:flex;flex-direction:column;overflow:hidden}',
    '.ap-fig-body{overflow:auto;padding:16px 18px 18px;-webkit-overflow-scrolling:touch}',
    '.ap-fig-body .ap-chart{height:140px}',
    '.ap-fig-tb{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:12px 0 4px;padding-top:10px;border-top:1px solid var(--border)}.ap-fig-tb span{display:block;font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--text-light)}.ap-fig-tb b{font-weight:500;font-size:15px}',
    '.ap-ft-wrap{overflow-x:auto;border:1px solid var(--border);border-radius:12px}',
    '.ap-ft{width:100%;border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums}.ap-ft th{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--text-light);font-weight:600;text-align:left;padding:9px 12px;background:#FAF6F1;border-bottom:1px solid var(--border);white-space:nowrap}',
    '.ap-ft td{padding:9px 12px;border-bottom:1px solid #F0E9E2;white-space:nowrap}.ap-ft tbody tr:last-child td{border-bottom:0}.ap-ft .n{text-align:right}.ap-ft td span{color:var(--text-light);font-size:12px;margin-left:4px}',
    '.ap-ft-open td{background:#FCF8F3}.ap-ft td small{display:block;font-size:11px;color:var(--vino);font-style:italic}.ap-fig-note{margin-top:8px}',
    '.ap-ft tfoot td{border-top:2px solid var(--border);font-weight:600;background:#FAF6F1}.ap-ft-wait td{color:var(--text-light);font-style:italic}',
    '@media (max-width:600px){.ap-ft{font-size:13px}.ap-ft th{white-space:normal;letter-spacing:.04em}.ap-ft th,.ap-ft td{padding:8px 6px}.ap-ft td span{display:block;margin-left:0}.ap-fig-body{padding:12px}.ap-fig-body .ap-chart{height:110px}#ap-figv .ap-v-name{white-space:normal}}',
    '.ap-viewer{position:fixed;inset:0;z-index:9500;background:rgba(20,6,8,.78);display:flex;align-items:center;justify-content:center;padding:max(12px,env(safe-area-inset-top,0px)) max(12px,env(safe-area-inset-right,0px)) max(12px,env(safe-area-inset-bottom,0px)) max(12px,env(safe-area-inset-left,0px));font-family:var(--font-sans);color:var(--text)}',
    '.ap-v-box{background:#fff;border-radius:16px;width:100%;max-width:1000px;height:100%;max-height:900px;display:flex;flex-direction:column;overflow:hidden}',
    '.ap-v-head{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 14px;border-bottom:1px solid var(--border)}',
    '.ap-v-title{min-width:0}.ap-v-name{font-weight:600;font-size:16px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ap-v-meta{font-size:12px;color:var(--text-light)}',
    '.ap-v-body{flex:1;min-height:0;background:#F3ECE4;display:flex;align-items:center;justify-content:center;overflow:auto;padding:12px}',
    '.ap-v-body img,.ap-v-body canvas{max-width:100%;max-height:100%;background:#fff;box-shadow:0 2px 12px rgba(44,24,16,.18);border-radius:3px}',
    '.ap-v-msg{text-align:center;color:var(--text-mid);font-size:15px;line-height:1.6;max-width:420px}',
    '.ap-v-foot{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding:8px 14px;border-top:1px solid var(--border)}',
    '.ap-v-nav,.ap-v-right{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.ap-v-pg{font-variant-numeric:tabular-nums;color:var(--text-light);font-size:14px;min-width:54px;text-align:center}',
    '.ap-v-right a.ap-linkbtn{font-weight:600;text-decoration:underline}.ap-v-rmlink{color:#A1231B;font-weight:600}.ap-v-rm{background:#A1231B;border-color:#A1231B;color:#fff}',
    'a.ap-btn{display:inline-flex;align-items:center;text-decoration:none}',
    '@media (max-width:480px){.ap-srow-files{padding:0 14px 12px 52px}.ap-v-box{border-radius:12px}}',
    '@media (max-width:480px){.ap-head{padding:18px}.ap-card{padding:14px 16px}.ap-big{font-size:28px}.ap-row{padding:12px 14px;grid-template-columns:28px 1fr auto}.ap-steps{padding:4px 14px}}'
  ].join('\n');
  document.head.appendChild(s);
}
