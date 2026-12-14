// ── COTOLETTA NIGHT (Monday) + SUNDAY SOCIAL (Sunday) — 14 Dec 2026 ──────────
// Asked by Alessandro Longhi (inbox c012d383): the two new weekly activations, beside
// Business Lunch and Moda Night. One screen, two tabs: 'cotoletta' and 'sundaysocial'.
//
// WHERE THE NUMBERS COME FROM: fn_act_nights() (activation-nights-schema.sql) over the daily
// 09:00 Simphony read (inc_sim_items), which is only stored when it matches the day's net.
// NOT from the bookings: SevenRooms' copy of a check keeps moved checks and never shows a
// comp. On 13 Dec 2026 it read 100 Sunday Social packages; Simphony has 46, all comped.
// On the till: `Costoletta` = one Cotoletta; `SundayBR@199` / `SundayBR@299` = one Sunday
// Social package (price on the SB Fd / N-Alc / Alc / Wine lines, the rest is what they had).
// Money comes back empty from the database without the Revenue permission.

var AN = { data: null, state: 'idle', pick: {} };
var AN_DEF = {
  cotoletta:    { key:'cotoletta', title:'Cotoletta Night', kicker:'Luned&igrave; &egrave; Cotoletta &middot; every Monday', dow:0, unit:'cotoletta', units:'cotolette', every:'Every Cotoletta Night', inside:'Potatoes they chose', room:'venue-mural.jpg' },
  sundaysocial: { key:'sunday', title:'Sunday Social', kicker:'Every Sunday', dow:6, unit:'package', units:'packages', every:'Every Sunday Social', inside:'What they had', room:'venue-foliage.jpg' }
};
var AN_NAMES = { 'lemon r.potato':'Lemon', 'mustard r.potato':'Mustard', 'paprika r.potato':'Paprika', 'truffle r.potato':'Truffle' };

function anNice(n){
  if(AN_NAMES[n]) return AN_NAMES[n];
  var s = String(n||'').replace(/^(SB|BR)\s+/,'').replace(/^Piz(?=[A-Z])/,'Pizza ').replace(/\s+GL$/,' (glass)').replace(/\s+Bot$/,' (bottle)').replace(/\s+Jc$/,' juice').replace(/^Fr\./,'Fresh ');
  return s.replace(/([a-z])([A-Z])/g,'$1 $2').trim();
}
async function anLoad(){
  if(AN.state === 'loading') return;
  AN.state = 'loading'; anRepaint();
  try {
    var r = await sb.rpc('fn_act_nights');
    if(r.error) throw r.error;
    AN.data = r.data; AN.state = 'ok'; AN.day = blToday();
  } catch(e){ AN.state = 'failed'; }
  anRepaint();
}
function anRepaint(){ if(typeof state === 'object' && state && AN_DEF[state.currentTab] && typeof renderMain === 'function') renderMain(); }
function anPick(tab, d){ AN.pick[tab] = d; anRepaint(); }
// every date of that weekday from the first one sold to today, newest first; the ones
// Simphony has not been read for yet carry n = null
function anDates(D, set){
  var t = blToday(), d = blAdd(t, -((blDow(t) - D.dow + 7) % 7)), a = [], by = {};
  (set.nights||[]).forEach(function(n){ by[n.day] = n; });
  while(d >= set.first){ a.push({ day:d, n:by[d]||null }); d = blAdd(d, -7); }
  return a;
}
function anOff(n){                       // what was given away, in words that are always true
  if(!Number(n.sold)) return '';
  var s = n.off_share == null ? null : Number(n.off_share);
  if(s == null) return '';
  if(s >= 0.999) return 'all comped';
  if(s <= 0.001) return 'all paid';
  return Math.max(1, Math.min(99, Math.round(s*100)))+'% comped or discounted';
}
function renderActNight(tab){
  blCss(); anCss();
  var D = AN_DEF[tab], t = blToday();
  if(AN.state === 'idle' || (AN.state === 'ok' && AN.day !== t)) setTimeout(anLoad, 0);
  var h = ['<div class="res-wrap bl-wrap an-wrap" style="--room:url('+D.room+')">'];
  var set = AN.data && AN.data.nights && AN.data.nights[D.key], money = !!(AN.data && AN.data.money);
  var L = set ? anDates(D, set) : [];
  // open on the latest night that has figures, not on an empty one
  var i = L.findIndex(function(x){ return x.day === AN.pick[tab]; });
  if(i < 0) i = L.findIndex(function(x){ return x.n; });
  if(i < 0) i = 0;
  var cur = L[i], n = cur && cur.n;

  h.push('<div class="res-head"><div class="res-head-l"><div class="res-kicker">'+D.kicker+'</div><div class="res-title">'+D.title+'</div></div><div class="res-head-r">');
  if(cur){
    h.push('<button class="res-btn" onclick="anPick(\''+tab+'\',\''+(L[i+1]||cur).day+'\')"'+(i>=L.length-1?' disabled':'')+' aria-label="Earlier">&lsaquo;</button>');
    h.push('<span class="bl-week">'+blDayName(cur.day)+' '+blDateLabel(cur.day)+'</span>');
    h.push('<button class="res-btn" onclick="anPick(\''+tab+'\',\''+(L[i-1]||cur).day+'\')"'+(i<=0?' disabled':'')+' aria-label="Later">&rsaquo;</button>');
  }
  h.push('<button class="res-btn" onclick="anLoad()"'+(AN.state==='loading'?' disabled':'')+'>'+(AN.state==='loading'?'Reading&hellip;':'Refresh')+'</button></div></div>');

  if(AN.state === 'failed') h.push('<div class="rr-bad bl-bad">The figures could not be read. Press Refresh to try again.</div>');
  if(!cur){
    if(AN.state === 'ok') h.push('<div class="bl-empty">Nothing sold yet.</div>');
    else if(AN.state !== 'failed') h.push('<div class="bl-empty">Reading&hellip;</div>');
    h.push('</div>'); return h.join('');
  }

  var sold = n ? Number(n.sold) : null;
  h.push('<div class="rv2-hero '+(sold ? 'good' : 'empty')+'"><div class="rv2-tag">'+(cur.day===t ? 'Today' : blDayName(cur.day, true)+' '+blDateLabel(cur.day))+' &middot; '+D.units+' served</div>');
  if(n){
    var u = n.units || {}, uk = tab === 'sundaysocial' ? Object.keys(u).sort() : [];
    h.push('<div class="rv2-bignum"><span class="n">'+blN(sold)+'</span><span class="of">'
      + uk.map(function(k){ return '<b>'+blN(u[k])+'</b> at AED '+blEsc(k.split('@')[1]); }).concat(anOff(n) ? ['<b>'+anOff(n)+'</b>'] : []).join(' &middot; ')+'</span></div>');
  } else {
    h.push('<div class="rv2-bignum"><span class="n">&ndash;</span><span class="of">'+(cur.day===t ? 'the figures arrive tomorrow morning' : 'not read from Simphony yet')+'</span></div>');
  }
  h.push('</div>');
  if(n && money) h.push('<div class="rv2-stats">'
    + '<div class="rv2-stat"><div class="l">Paid, net</div><div class="v">'+blN(n.net)+'</div></div>'
    + '<div class="rv2-stat"><div class="l">Comped or discounted, net</div><div class="v">'+blN(n.off)+'</div></div>'
    + '<div class="rv2-stat"><div class="l">Whole restaurant that day, net</div><div class="v">'+blN(n.day_net)+'</div></div></div>');

  var mx = Math.max.apply(null, [1].concat(L.map(function(x){ return x.n ? Number(x.n.sold) : 0; })));
  h.push('<div class="bl-grid"><div class="bl-panel"><div class="rv2-mix-title">'+D.every+' <span class="bl-hint">&middot; tap one</span></div><div class="bl-bars an-bars">');
  L.slice(0, 8).reverse().forEach(function(x){
    var v = x.n ? Number(x.n.sold) : null;
    h.push('<button class="bl-bar'+(x.day===t?' today':'')+(x.day===cur.day?' on':'')+'" onclick="anPick(\''+tab+'\',\''+x.day+'\')"><span class="bl-bar-v">'+(v==null?'&ndash;':blN(v))+'</span>'
      + '<span class="bl-bar-col"><i style="height:'+(v?Math.max(4, Math.round(v/mx*100)):0)+'%"></i></span><span class="bl-bar-d">'+blEsc(blDateLabel(x.day))+'</span>'
      + '<span class="bl-bar-s">'+(x.n ? (money ? blN(x.n.net)+' net' : '&nbsp;') : 'not read yet')+'</span></button>');
  });
  h.push('</div></div>');
  var it = {};
  Object.keys((n && n.inside) || {}).forEach(function(k){ var m = anNice(k); it[m] = (it[m]||0) + Number(n.inside[k]); });
  var ks = Object.keys(it).sort(function(a,b){ return it[b]-it[a] || (a<b?-1:1); }), imx = ks.length ? it[ks[0]] : 1;
  h.push('<div class="bl-panel"><div class="rv2-mix-title">'+D.inside+'</div>');
  h.push(ks.length ? '<div class="bl-dishes">'+ks.map(function(k){ return '<div class="bl-dish"><span class="bl-dish-n">'+blEsc(k)+'</span><span class="bl-dish-b"><i style="width:'+Math.round(it[k]/imx*100)+'%"></i></span><span class="bl-dish-v">'+blN(it[k])+'</span></div>'; }).join('')+'</div>'
    : '<div class="bl-empty">'+(n ? 'Nothing on the checks.' : 'No figures yet.')+'</div>');
  h.push('</div></div>');

  h.push('<details class="bl-how"><summary>How these numbers are counted</summary><p>From Simphony, read once a day at about 9 in the morning for the day before, voids taken off. '
    + (tab==='cotoletta' ? 'One <b>Costoletta</b> on a Monday check is one cotoletta.' : 'One <b>SundayBR@199</b> or <b>SundayBR@299</b> on a Sunday check is one package.')
    + ' Bookings are not used: their copy of a check does not show comps.</p>'
    + (money ? '<p>Net is after discounts, without the 10% service and 5% VAT. &ldquo;Comped or discounted&rdquo; is the net value given away.</p>' : '')+'</details>');
  h.push('<div class="res-foot">Read-only from Simphony'+(money ? '' : ' &middot; money is hidden on your access')+'.</div></div>');
  return h.join('');
}
function anCss(){
  if(document.getElementById('an-css')) return;
  var s = document.createElement('style'); s.id = 'an-css';
  s.textContent = '.an-bars .bl-bar{max-width:96px}';
  document.head.appendChild(s);
}
