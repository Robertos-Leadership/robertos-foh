// ══════════════════════════════════════════════════════════════════════════
// FOH EQUIPMENT — BREAKAGE OF THE MONTH. The fourth section of Equipment, next
// to Restaurant & Lounge, Bar and Sommelier. Asked for by Alessandro Longhi
// through "Send feedback", 29 Dec 2026 (inbox 4b74e8f1).
//
// One list for the whole restaurant: pick the piece from the same shelf the
// count uses, say how many broke, and the month adds itself up. A list kept in
// Excel can be loaded too, through the reader stock-take.js already has
// (stParseBreakRows). It never touches a count and never shows one, so the
// anchoring rule in foh-equipment.js is untouched.
//
// Table: foh_equipment_breakage (schema: foh-equipment-breakage-schema.sql).
// `price` is what the piece cost WHEN it was written down; null = no price, and
// a line without a price is said out loud, never added in as zero.
// Nothing is deleted: a line taken off is marked removed and can be put back.
// ══════════════════════════════════════════════════════════════════════════

var EQB = 'foh_equipment_breakage';
var eqbMonth = null;     // last day of the month on screen
var eqbRows  = [];       // every line of the month, removed ones included
var eqbErr   = '';
var eqbQ     = '';
var eqbPick  = null;     // { id, name, section, price } — id null = not on the list
var eqbBusy  = false;
var eqbFile  = null;     // { name, items, text, warn } waiting for a yes
var eqbGone  = false;    // the removed lines are folded open

function eqbLive(){ return eqbRows.filter(function(r){ return !r.removed_at; }); }
function eqbPiece(id){ return id ? eqShelf.filter(function(p){ return p.id === id; })[0] || null : null; }
function eqbNorm(s){ return String(s||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim(); }
function eqbVal(r){ return r.price == null ? null : Math.round(Number(r.price)*Number(r.qty)*100)/100; }
function eqbTotals(rows){
  var t = { qty:0, value:0, noPrice:0 };
  rows.forEach(function(r){ t.qty += Number(r.qty); var v = eqbVal(r); if (v == null) t.noPrice++; else t.value += v; });
  t.value = Math.round(t.value*100)/100;
  return t;
}
function eqbMonths(){
  var d = new Date(), out = [];
  for (var i = 0; i < 12; i++) out.push(eqMonthEnd(new Date(d.getFullYear(), d.getMonth()-i, 1)));
  return out;
}

// ── loading ──
async function eqbOpen(){
  var root = document.getElementById('eq-root'); if (!root) return;
  root.innerHTML = '<div class="eqwrap"><div class="eqnote">Opening Breakage…</div></div>';
  eqErr = ''; eqTakes = []; eqTake = null; eqShelf = [];
  eqbMonth = eqbMonth || eqMonthEnd();
  eqbQ = ''; eqbPick = null; eqbFile = null; eqbGone = false;
  var both = await Promise.all([
    sb.from('foh_equipment').select('id,section,grp,kind,name,price,sort_order')
      .eq('venue_id', EQ_VENUE).eq('archived', false).order('section').order('sort_order'),
    eqbLoad() ]);
  if (eqSection !== 'breakage') return;      // they moved to another section meanwhile
  if (both[0].error) eqErr = both[0].error.message;
  else eqShelf = both[0].data || [];
  eqRender();
  // the photographs are most of the weight, so the screen does not wait for them
  var t = await sb.from('foh_equipment').select('id,thumb').eq('venue_id', EQ_VENUE).eq('archived', false);
  if (t.error || eqSection !== 'breakage') return;
  var by = {}; (t.data || []).forEach(function(x){ by[x.id] = x.thumb; });
  eqShelf.forEach(function(p){ p.thumb = by[p.id] || ''; });
  eqbDrawFind(true); eqbDrawList();
}
async function eqbLoad(){
  var m = eqbMonth;
  var r = await sb.from(EQB).select('*').eq('venue_id', EQ_VENUE).eq('month', m).order('created_at', { ascending:false });
  if (m !== eqbMonth) return;
  // a failed read must never look like "nothing broke"
  eqbErr = r.error ? r.error.message : '';
  eqbRows = r.error ? [] : (r.data || []);
}
async function eqbSetMonth(m){ eqbMonth = m; eqbFile = null; eqbGone = false; await eqbLoad(); eqRender(); }

// ── writing a line ──
function eqbChoose(id){
  var p = eqbPiece(id);
  if (p) eqbPick = { id:p.id, name:p.name, section:p.section, price:p.price };
  else { var n = eqbQ.trim(); if (!n) return; eqbPick = { id:null, name:n, section:'', price:null }; }
  eqbDrawFind();
  var q = document.getElementById('eqb-qty'); if (q) q.focus();
}
function eqbCancel(){ eqbPick = null; eqbDrawFind(); }
async function eqbSave(){
  if (!eqUser){ eqToast('Enter your employee ID first.', true); return; }
  if (!eqbPick || eqbBusy) return;
  var txt = document.getElementById('eqb-qty').value.trim(), n = Number(txt);
  if (txt === '' || !isFinite(n) || n <= 0 || Math.round(n) !== n){ eqToast('How many broke? Write a whole number, 1 or more.', true); return; }
  var body = { venue_id:EQ_VENUE, month:eqbMonth, equipment_id:eqbPick.id, section:eqbPick.section, name:eqbPick.name,
    qty:n, price: Number(eqbPick.price) > 0 ? Number(eqbPick.price) : null,
    reason:document.getElementById('eqb-why').value.trim(), recorded_by:eqUser.emp_id, recorded_by_name:eqUser.name };
  var btn = document.getElementById('eqb-save');
  eqbBusy = true; if (btn) btn.disabled = true;
  var r = await sb.from(EQB).insert(body).select();
  eqbBusy = false; if (btn) btn.disabled = false;
  if (r.error){ eqToast('Not saved — '+r.error.message, true); return; }
  if (body.month === eqbMonth) eqbRows = (r.data || []).concat(eqbRows);
  eqbPick = null; eqbQ = '';
  eqToast(n+' × '+body.name+' added to '+eqMonthName(body.month)+'.');
  if (eqSection === 'breakage') eqRender();
}
async function eqbMark(ids, gone){
  if (!eqUser){ eqToast('Enter your employee ID first.', true); return; }
  if (eqbBusy || !ids.length) return;
  eqbBusy = true;
  var r = await sb.from(EQB).update({ removed_at: gone ? new Date().toISOString() : null,
    removed_by_name: gone ? eqUser.name : '', updated_at:new Date().toISOString() }).in('id', ids).select();
  eqbBusy = false;
  if (r.error || (r.data || []).length !== ids.length) eqToast('Not changed — '+(r.error ? r.error.message : 'reopen and try again'), true);
  (r.data || []).forEach(function(x){ eqbRows = eqbRows.map(function(o){ return o.id === x.id ? x : o; }); });
  if (eqSection === 'breakage') eqRender();
}
function eqbRemove(id){ return eqbMark([id], true); }
function eqbPutBack(id){ return eqbMark([id], false); }
function eqbFiles(){ return Array.from(new Set(eqbLive().map(function(r){ return r.source; }).filter(Boolean))); }
function eqbRemoveFile(i){
  var f = eqbFiles()[i];
  return eqbMark(eqbLive().filter(function(r){ return r.source === f; }).map(function(r){ return r.id; }), true);
}

// ── a list kept in Excel ──
async function eqbReadFile(input){
  var f = input.files && input.files[0]; if (!f) return;
  if (!eqUser){ input.value = ''; eqToast('Enter your employee ID first.', true); return; }
  if (eqbFiles().indexOf(f.name) > -1){
    input.value = '';
    eqToast('“'+f.name+'” is already in '+eqMonthName(eqbMonth)+'. Take its lines off first, then load it again.', true); return;
  }
  try {
    await stLoadXLSX();
    var p = stParseBreakRows(stReadRows(await f.arrayBuffer()));
    if (!p.items.length) throw new Error(p.error || 'no line has a name and a quantity above 0');
    // a name that is on the shelf exactly once takes that piece's photo and
    // area, and its price when the file gives none
    var by = {};
    eqShelf.forEach(function(s){ var k = eqbNorm(s.name); (by[k] = by[k] || []).push(s); });
    var found = 0, items = p.items.map(function(it){
      var hit = by[eqbNorm(it.name)] || [], s = hit.length === 1 ? hit[0] : null;
      if (s) found++;
      return { equipment_id: s ? s.id : null, section: s ? s.section : '', name: s ? s.name : it.name, qty: it.qty,
        price: it.price > 0 ? it.price : (s && Number(s.price) > 0 ? Number(s.price) : null),
        reason: it.item_group === 'Breakage' ? '' : it.item_group };
    });
    var t = eqbTotals(items);
    var bad = p.fileTotal != null && Math.abs(p.fileTotal - t.value) >= 0.005;
    eqbFile = { name:f.name, items:items, warn:bad || !!t.noPrice,
      text: items.length+' line'+(items.length===1?'':'s')+' · '+t.qty+' pieces · '+stMoney(t.value)+
        (p.fileTotal != null ? (bad ? ' · the file says '+stMoney(p.fileTotal)+', check it' : ' · matches the file’s total') : '')+
        ' · '+found+' found on the equipment list'+
        (t.noPrice ? ' · '+t.noPrice+' with no price, left out of the value' : '')+
        (p.skipped ? ' · '+p.skipped+' row'+(p.skipped===1?'':'s')+' skipped (no name or no quantity)' : '') };
  } catch(e){ eqbFile = null; eqToast('That file was not read — '+((e && e.message) || e), true); }
  if (eqSection === 'breakage') eqRender();
}
async function eqbSaveFile(){
  if (!eqUser || !eqbFile || eqbBusy) return;
  var f = eqbFile, m = eqbMonth;
  eqbBusy = true; eqRender();
  // one insert: either every line of the file is saved or none is
  var r = await sb.from(EQB).insert(f.items.map(function(it){
    return Object.assign({ venue_id:EQ_VENUE, month:m, source:f.name, recorded_by:eqUser.emp_id, recorded_by_name:eqUser.name }, it);
  })).select();
  eqbBusy = false;
  if (r.error) eqToast('Nothing was saved — '+r.error.message, true);
  else {
    eqbFile = null;
    if (m === eqbMonth) eqbRows = (r.data || []).concat(eqbRows);
    eqToast((r.data || []).length+' lines added to '+eqMonthName(m)+'.');
  }
  if (eqSection === 'breakage') eqRender();
}

// ── the month as an Excel ──
async function eqbExcel(){
  try {
    await eqLoadExcelJS();
    var rows = eqbLive(), t = eqbTotals(rows);
    var aoa = [["ROBERTO'S DIFC  —  BREAKAGE"], [eqMonthName(eqbMonth)], [],
      ['Area','Piece','Broken','Price (AED)','Value (AED)','How it broke','Written by','Date']];
    eqbGroups(rows).forEach(function(g){ g.rows.forEach(function(r){
      aoa.push([g.label, r.name, Number(r.qty), r.price == null ? 'no price' : Number(r.price), eqbVal(r) == null ? '' : eqbVal(r),
        r.reason, r.recorded_by_name, eqbDay(r.created_at)]); }); });
    aoa.push(['TOTAL','', t.qty, '', t.value, t.noPrice ? t.noPrice+' with no price, left out' : '', '', '']);
    var wb = new ExcelJS.Workbook(); wb.creator = "Roberto's DIFC";
    stXlSheet(wb, 'Breakage', aoa, [20,36,9,12,13,28,20,12]);
    stXlSave(await wb.xlsx.writeBuffer(), "Roberto's breakage "+eqMonthName(eqbMonth)+'.xlsx');
  } catch(e){ eqToast('Could not build the Excel: '+((e && e.message) || e), true); }
}

// ── drawing ──
function eqbDay(ts){ return new Date(ts).toLocaleDateString('en-GB', { day:'numeric', month:'short', timeZone:'Asia/Dubai' }); }
function eqbArea(k){ return k ? eqSecLabel(k) : 'Not on the equipment list'; }
function eqbGroups(rows){
  return EQ_SECTIONS.map(function(s){ return s.key; }).filter(function(k){ return k !== 'breakage'; }).concat('')
    .map(function(k){ return { label:eqbArea(k), rows:rows.filter(function(r){ return (r.section||'') === k; }) }; })
    .filter(function(g){ return g.rows.length; });
}
function eqbPic(p){ return p && p.thumb ? eqPic(p) : '<span class="eqpic eqnopic"></span>'; }

function eqbFindHtml(){
  if (!eqUser) return '';
  if (eqbPick){
    var p = eqbPiece(eqbPick.id);
    return '<div class="eqedit"><div class="eqbpick">'+eqbPic(p)+'<div class="eqnm"><b>'+eqEsc(eqbPick.name)+'</b><span>'+
      eqEsc(eqbArea(eqbPick.section))+' · '+(Number(eqbPick.price) > 0 ? stMoney(eqbPick.price)+' each' : 'no price yet')+'</span></div></div>'+
      '<div class="eqrow"><label>How many broke<input class="eqin" id="eqb-qty" inputmode="numeric" autocomplete="off" onkeydown="if(event.key===\'Enter\')eqbSave()"></label>'+
      '<label>How it broke (optional)<input class="eqin" id="eqb-why" autocomplete="off" onkeydown="if(event.key===\'Enter\')eqbSave()"></label></div>'+
      '<div class="eqrow"><button class="eqb" id="eqb-save" onclick="eqbSave()">Save</button><button class="eqb2" onclick="eqbCancel()">Cancel</button></div></div>';
  }
  var q = eqbQ.trim(), words = eqbNorm(q).split(' ').filter(Boolean), out = '';
  if (words.length){
    var hits = eqShelf.filter(function(p){
      var h = eqbNorm(p.name+' '+p.kind+' '+p.grp+' '+eqSecLabel(p.section));
      return words.every(function(w){ return h.indexOf(w) > -1; }); });
    out = hits.slice(0, 12).map(function(p){
      return '<div class="eqr">'+eqbPic(p)+'<div class="eqnm"><b>'+eqEsc(p.name)+'</b><span>'+eqEsc(eqSecLabel(p.section))+' · '+eqEsc(p.grp)+'</span></div>'+
        '<button class="eqb2" onclick="eqbChoose(\''+p.id+'\')">Choose</button></div>'; }).join('')+
      (hits.length > 12 ? '<div class="eqsmall eqbmore">'+(hits.length-12)+' more. Write more of the name.</div>' : '')+
      '<button class="eqb2 eqbown" onclick="eqbChoose(null)">Not on the list: write down “'+eqEsc(q)+'”</button>';
  }
  return '<input class="eqin eqbq" id="eqb-q" placeholder="What broke? Write the name…" aria-label="What broke" autocomplete="off" value="'+eqEsc(eqbQ)+
    '" oninput="eqbQ=this.value;eqbDrawHits()"><div id="eqb-hits">'+out+'</div>';
}
function eqbDrawFind(soft){ var e = document.getElementById('eqb-find'); if (!e) return;
  // photos arriving must not wipe a number somebody is typing
  var a = document.activeElement; if (soft && a && e.contains(a) && a.tagName === 'INPUT'){ if (!eqbPick) eqbDrawHits(); return; }
  e.innerHTML = eqbFindHtml(); }
function eqbDrawHits(){
  var box = document.getElementById('eqb-hits'); if (!box) return;
  var t = document.createElement('div'); t.innerHTML = eqbFindHtml();
  box.innerHTML = t.querySelector('#eqb-hits').innerHTML;
}
function eqbListHtml(){
  if (eqbErr) return '<div class="eqnote warn"><b>The breakage could not be read.</b> '+eqEsc(eqbErr)+'</div>';
  var rows = eqbLive(), t = eqbTotals(rows), gone = eqbRows.filter(function(r){ return r.removed_at; });
  var out = '<div class="eqsum"><h3>'+eqEsc(eqMonthName(eqbMonth))+'</h3><div class="eqfig">'+
    '<div><b id="eqb-pcs">'+t.qty+'</b><span>pieces broken</span></div>'+
    '<div><b id="eqb-aed">'+(rows.length && t.noPrice === rows.length ? '—' : stMoney(t.value))+'</b><span>value</span></div></div>'+
    (t.noPrice ? '<div class="eqsmall" style="margin-top:8px">'+t.noPrice+' line'+(t.noPrice===1?' has':'s have')+' no price, so '+(t.noPrice===1?'it is':'they are')+' not in the value.</div>' : '')+'</div>';
  if (!rows.length) out += '<div class="eqnote">Nothing written down for '+eqEsc(eqMonthName(eqbMonth))+' yet.</div>';
  eqbGroups(rows).forEach(function(g){
    out += '<div class="eqgh">'+eqEsc(g.label)+' · '+eqbTotals(g.rows).qty+'</div>';
    g.rows.forEach(function(r){
      var v = eqbVal(r);
      out += '<div class="eqr">'+eqbPic(eqbPiece(r.equipment_id))+'<div class="eqnm"><b>'+eqEsc(r.name)+'</b><span>'+
        (r.reason ? eqEsc(r.reason)+' · ' : '')+eqEsc(r.recorded_by_name)+', '+eqbDay(r.created_at)+' · '+(v == null ? 'no price' : stMoney(v))+'</span></div>'+
        '<div class="eqtot"><b>'+Number(r.qty)+'</b><span>broken</span></div>'+
        (eqUser ? '<button class="eqb2" onclick="eqbRemove(\''+r.id+'\')" aria-label="Remove '+eqEsc(r.name)+'">Remove</button>' : '')+'</div>';
    });
  });
  if (eqUser) eqbFiles().forEach(function(f, i){
    out += '<div class="eqwho"><span>Loaded from <b>'+eqEsc(f)+'</b></span><button class="eqb2" onclick="eqbRemoveFile('+i+')">Take its lines off</button></div>'; });
  if (gone.length){
    out += '<button class="eqb2" onclick="eqbGone=!eqbGone;eqbDrawList()">'+(eqbGone?'Hide':'Show')+' removed ('+gone.length+')</button>';
    if (eqbGone) out += '<div style="margin-top:10px">'+gone.map(function(r){
      return '<div class="eqr"><div class="eqnm"><b>'+Number(r.qty)+' × '+eqEsc(r.name)+'</b><span>Removed by '+eqEsc(r.removed_by_name)+', '+eqbDay(r.removed_at)+'</span></div>'+
        (eqUser ? '<button class="eqb2" onclick="eqbPutBack(\''+r.id+'\')">Put back</button>' : '')+'</div>'; }).join('')+'</div>';
  }
  return out;
}
function eqbDrawList(){ var e = document.getElementById('eqb-list'); if (e) e.innerHTML = eqbListHtml(); }

// everything under the section buttons; eqRender() in foh-equipment.js calls it
function eqbHtml(){
  var css = '<style>.eqbq{width:100%;margin-bottom:10px}.eqbown{width:100%;margin-bottom:12px;padding:8px 14px;text-align:left;overflow-wrap:anywhere}'+
    '.eqbmore{margin:0 0 10px}.eqbpick{display:flex;gap:12px;align-items:center}.eqbload{display:inline-flex;align-items:center;box-sizing:border-box}'+
    '.eqbload input{position:absolute;width:1px;height:1px;opacity:0}</style>';
  return css+'<div class="eqhd"><h2>Breakage of the month</h2><p>What broke, how many, and what it cost.</p></div>'+
    eqGateHtml()+
    '<div class="eqtools"><select class="eqin" id="eqb-month" aria-label="Which month" onchange="eqbSetMonth(this.value)">'+
      eqbMonths().map(function(m){ return '<option value="'+m+'"'+(m===eqbMonth?' selected':'')+'>'+eqEsc(eqMonthName(m))+'</option>'; }).join('')+'</select>'+
      (eqUser ? '<label class="eqb2 eqbload">Load an Excel list<input type="file" id="eqb-file" accept=".xls,.xlsx" onchange="eqbReadFile(this)"></label>' : '')+
      (eqbLive().length ? '<button class="eqb2" onclick="eqbExcel()">Excel</button>' : '')+
      '<button class="eqb2" onclick="window.print()">Print</button></div>'+
    (eqbFile ? '<div class="eqnote'+(eqbFile.warn?' warn':'')+'" id="eqb-confirm"><b>'+eqEsc(eqbFile.name)+'</b><br>'+eqEsc(eqbFile.text)+
      '<div class="eqrow" style="margin-top:8px"><button class="eqb" onclick="eqbSaveFile()"'+(eqbBusy?' disabled':'')+'>Add to '+eqEsc(eqMonthName(eqbMonth))+'</button>'+
      '<button class="eqb2" onclick="eqbFile=null;eqRender()">Cancel</button></div></div>' : '')+
    '<div id="eqb-find" class="eqbfind">'+eqbFindHtml()+'</div>'+
    '<div id="eqb-list">'+eqbListHtml()+'</div>';
}
