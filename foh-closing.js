// foh-closing.js — Daily Closing Report module (extracted from index.html for build 2026-06-20.2).
// PURE RELOCATION of the cl* functions out of the index.html inline <script>. No renames.
// Classic (non-module) script: every function stays a global, so inline onclick="clX()" handlers
// and the ops* page (renderOperations/opsRecentHTML) keep calling them across files unchanged.
// Depends on globals defined in index.html: sb, KITCHEN_URL, KITCHEN_KEY, revInit, revMoney, state, renderMain.

// ══════════════════════════════════════════════
//  CLOSING REPORT (Daily Snapshot) — primary daily entry; rolls revenue fields into rev_daily.
// ══════════════════════════════════════════════
function clInit(){ var R=revInit(); if(!R.closing) R.closing={date:null, comps:[], good:[], bad:[], loadedRow:null}; return R.closing; }
// Business date for the closing report. Service runs past midnight and managers submit
// between 2–4 AM, so a report saved before 6 AM Dubai belongs to the PREVIOUS calendar day
// (the night that just ended). Shift Dubai time back 6 h, then take the date. The date field
// in the modal stays editable, so a manager can still override it for an unusual case.
function clToday(){ return RC.dubaiBusinessDate(new Date()); }   // shared operational-night helper (common.js) — one source of truth
function clNum(id){ var el=document.getElementById(id); if(!el) return null; var v=String(el.value||'').trim(); if(v==='') return null; v=Number(v.replace(/[^0-9.\-]/g,'')); return isFinite(v)?v:null; }
function clVal(id){ var el=document.getElementById(id); return el?String(el.value||'').trim():''; }
function clEsc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function clCoversLoad(ds){
  var C=clInit(); C.srCovers=null; C.srCoversError=false;
  fetch(KITCHEN_URL+'/functions/v1/sevenrooms-sync?covers_actual='+ds,{
    method:'POST', headers:{'Content-Type':'application/json','Authorization':'Bearer '+KITCHEN_KEY,'x-proxy-secret':KITCHEN_PROXY_SECRET}
  }).then(function(r){ if(!r.ok) throw new Error('HTTP '+r.status); return r.json(); }).then(function(sd){
    if(clInit().date!==ds) return;
    if(sd&&sd.ok&&typeof sd.covers==='number') C.srCovers={restaurant:Number(sd.restaurant_covers)||0, lounge:Number(sd.lounge_covers)||0, total:Number(sd.covers)||0};
    else C.srCoversError=true;   // reached the server but it didn't return usable covers
    clRecalc();
  }).catch(function(e){
    // Say the sync broke, rather than leave a blank line that looks like zero guests.
    console.warn('[closing] SevenRooms covers fetch failed', e);
    if(clInit().date===ds){ C.srCoversError=true; clRecalc(); }
  });
}
// Another day picked inside the form. Nothing typed yet: open that day. Something typed: it moves
// with the form, unless that day already has a report, which it would overwrite.
async function clDateChange(ds){
  var C=clInit(), el=document.getElementById('cl-date'), was=C.date;
  if(!ds || ds===was) { if(el) el.value=was; return; }
  if(!C.dirty){ clOpen(ds); return; }
  var res; try{ res=await sb.from('closing_reports').select('service_date').eq('service_date',ds).limit(1); }catch(e){ res={error:e}; }
  if(res.error || C.loadedRow || (res.data||[]).length){
    if(el) el.value=was;
    clMsg(res.error?'The date was not changed: the other day could not be checked. Try again.':'The date was not changed. Save or cancel this report first, then open the other day from the list.');
    return;
  }
  C.date=ds; C.loadFailed=null; C.reviews=null; C.revSig=null; C.guest.answers={};
  if(C.host){ C.host.first=[]; C.host.firstN=null; }
  clCoversLoad(ds); clReviewsLoad(ds); clHostLoad(ds); clRecalc();
}
async function clOpen(ds){
  var C=clInit(); ds=ds||clToday(); C.date=ds; C.dirty=false; C.reviews=null; C.revSig=null; clMsg('');
  var row=null;
  // A failed read must not look like "no report yet": saving the blank form would
  // overwrite the real night. Remember the failure and refuse to save that date.
  C.loadFailed=null;
  try{ var res=await sb.from('closing_reports').select('*').eq('service_date',ds).limit(1); if(res.error) C.loadFailed=ds; else if(res.data && res.data.length) row=res.data[0]; }catch(e){ C.loadFailed=ds; }
  if(C.loadFailed && typeof toast==='function') toast('Could not load the saved closing report for '+ds+' — close and reopen before saving.', true);
  C.loadedRow=row;
  C.comps=(row&&Array.isArray(row.comps))?row.comps.slice():[];
  C.good=(row&&Array.isArray(row.comments_good))?row.comments_good.slice():[];
  C.bad=(row&&Array.isArray(row.comments_bad))?row.comments_bad.slice():[];
  // Any issue on the shift? An old report has no answer saved: a written challenge means yes.
  C.issue={}; CL_SHIFTS.forEach(function(k){ var o=(row&&row.shifts&&row.shifts[k])||{}; C.issue[k]=(o.issue===true||o.issue===false)?o.issue:((o.challenges&&String(o.challenges).trim())?true:null); });
  clHostInit(row); clGuestInit(row);
  // SevenRooms covers SERVED — live from the Kitchen edge function (actual COMPLETE
  // bookings, split by venue: PIEMONTE = Restaurant, everything else = Scala Lounge).
  // Fetched non-blocking so the modal opens immediately; clRecalc re-runs when it lands.
  clCoversLoad(ds);
  // Manager(s) on duty — from the schedule (foh_staff Management + foh_roster working)
  C.onDuty=[]; C.mgrAll=[];
  // (clOnAt is defined at the foot of this file — "is this shift running at hh:mm?")
  try{
    var stf=await sb.from('foh_staff').select('id,name').eq('section','Management').eq('active',true);
    var byId={}; (stf.data||[]).forEach(function(s){byId[s.id]=s.name;}); var ids=Object.keys(byId);
    C.mgrAll=(stf.data||[]).map(function(s){return s.name;}).filter(Boolean).sort();   // the pick lists: who approved a comp, who hosted
    if(ids.length){
      var ros=await sb.from('foh_roster').select('staff_id,status,shift_start,shift_end').eq('work_date',ds).in('staff_id',ids);
      C.onDuty=(ros.data||[]).filter(function(r){return r.status==='working';}).map(function(r){return {name:byId[r.staff_id], start:r.shift_start, end:r.shift_end};}).filter(function(x){return x.name;});
    }
  }catch(e){}
  document.getElementById('cl-modal').style.display='flex';
  var delBtn=document.getElementById('cl-delete'); if(delBtn) delBtn.style.display = row ? '' : 'none';   // only deletable once saved
  clFill(row); clRenderComps(); clRenderIssues(); clHostRender(); clGuestRender();
  clHostLoad(ds);   // not awaited: the form opens at once, the first-time list lands when SevenRooms answers
  // Auto-fill manager on duty for a NEW report (never overwrite a saved one).
  //
  // A manager belongs to the service they were actually STANDING IN, not the one
  // their clock-in hour suggests. This used to split on shift START at 15:00 --
  // and Roberto's dinner managers come in at 14:00 and work to midnight, so they
  // were classed AM, PM came out empty, and a fallback then pasted the ENTIRE
  // on-duty list into the PM box. Six of the twelve reports to 29 Aug 2026 named
  // the same three managers for both services. (Francesco, 2 Sep 2026)
  //
  // Note the old asymmetry, which is what made it silent: AM was filled only
  // `if(am.length)`, but PM had no such guard and fell through to everybody.
  if(!row && C.onDuty.length){
    var am=C.onDuty.filter(function(x){return clOnAt(x,'13:00');}).map(function(x){return x.name;});
    var pm=C.onDuty.filter(function(x){return clOnAt(x,'20:00');}).map(function(x){return x.name;});
    var amEl=document.getElementById('cl-mgr-am'), pmEl=document.getElementById('cl-mgr-pm');
    // NO cross-fallback, in either direction. An empty side stays empty: "we do
    // not know who ran that service" must never be written down as "all of them",
    // which is the exact shape the old bug took. Somebody types it, or it is blank.
    if(amEl && !amEl.value && am.length) amEl.value=am.join(', ');
    if(pmEl && !pmEl.value && pm.length) pmEl.value=pm.join(', ');
  }
  var od=document.getElementById('cl-onduty'); if(od) od.innerHTML=C.onDuty.length?('From the schedule: <b>'+C.onDuty.map(function(x){return clEsc(x.name);}).join(', ')+'</b>'):'No managers on the schedule for this date.';
  clRecalc(); clOpenFirst(); clReviewsLoad(ds);
}
function clClose(){ clearTimeout(clInit().revTimer); document.getElementById('cl-modal').style.display='none'; }
// Delete a saved closing report (super-user only, e.g. 1212). Removes the report
// AND its revenue rollup in rev_daily for that date — both keyed by service_date.
async function clDeleteReport(){
  var C=clInit(); var ds=C.date;
  if(!ds || !C.loadedRow){ clMsg('There is no saved report for this date to delete.'); return; }
  var who = await fohRequireStaffId('delete the closing report for '+ds, null, { codeOnly:true, superOnly:true, title:'Manager code to delete' });
  if(!who) return;
  if(!(await clAsk('Delete the closing report for '+ds+'? This also removes that day’s revenue from the month. It cannot be undone.','Delete it'))) return;
  var r1=await sb.from('closing_reports').delete().eq('service_date',ds);
  if(r1.error){ clMsg('Could not delete the report: '+r1.error.message); return; }
  var r2=await sb.from('rev_daily').delete().eq('service_date',ds);
  if(r2.error){ clMsg('The report is deleted, but its revenue for '+ds+' could not be removed ('+r2.error.message+'). Clear it in Revenue.'); C.loadedRow=null; return; }
  if(typeof fohLogSend==='function') fohLogSend(who, 'closing_report_delete', ds);
  C.loadedRow=null; clClose();
  try{ if(typeof loadRevenue==='function') loadRevenue(); }catch(e){}
  try{ if(typeof renderMain==='function') renderMain(); }catch(e){}
  if(typeof toast==='function') toast('The closing report for '+ds+' has been removed.');
}
function clFill(row){
  row=row||{}; function set(id,v){ var el=document.getElementById(id); if(el) el.value=(v!=null?v:''); }
  set('cl-date',clInit().date);
  set('cl-rl-net',row.rest_lunch_net); set('cl-rl-cov',row.rest_lunch_covers);
  set('cl-rd-net',row.rest_dinner_net); set('cl-rd-cov',row.rest_dinner_covers);
  set('cl-ll-net',row.lounge_lunch_net); set('cl-ll-cov',row.lounge_lunch_covers);
  set('cl-ld-net',row.lounge_dinner_net); set('cl-ld-cov',row.lounge_dinner_covers);
  set('cl-food',row.food_net); set('cl-bev',row.bev_net); set('cl-tob',row.tobacco_net); set('cl-misc',row.other_net);
  set('cl-cc',row.cc_tips); set('cl-cash',row.cash_tips);
  set('cl-mgr-am',row.manager_am); set('cl-mgr-pm',row.manager_pm);
  var sh=row.shifts||{};
  set('cl-day-fb',(sh.day||{}).feedback); set('cl-day-ch',(sh.day||{}).challenges);
  set('cl-night-fb',(sh.night||{}).feedback); set('cl-night-ch',(sh.night||{}).challenges);
  set('cl-late-fb',(sh.late||{}).feedback); set('cl-late-ch',(sh.late||{}).challenges);
  set('cl-events',row.private_events); set('cl-support',row.support);
}
function clAvg(net,cov){ return (net!=null&&cov)?(Math.round(net/cov).toLocaleString('en-US')+' per guest'):''; }
function clHTML(id,h){ var el=document.getElementById(id); if(el) el.innerHTML=h; }
// The short word on the right of each section. cls: '' plain, 'cl-ok' done, 'cl-todo' something missing.
function clStat(id,txt,cls){ var el=document.getElementById('cl-s-'+id); if(el){ el.textContent=txt; el.className=cls||''; } }
function clMsg(t){ var el=document.getElementById('cl-msg'); if(!el) return; el.textContent=t||''; if(t && el.scrollIntoView) el.scrollIntoView({block:'nearest'}); }
// A yes/no question inside the form (no browser pop-ups). Resolves true only on the named button.
function clAsk(text,okLabel){
  return new Promise(function(resolve){
    var el=document.getElementById('cl-msg'); if(!el){ resolve(false); return; }
    el.textContent=text;
    var row=document.createElement('div'); row.style.cssText='display:flex;gap:10px;margin-top:10px';
    [['Keep it',false],[okLabel,true]].forEach(function(b){ var x=document.createElement('button'); x.type='button'; x.textContent=b[0]; x.onclick=function(){ el.textContent=''; resolve(b[1]); }; row.appendChild(x); });
    el.appendChild(row); if(el.scrollIntoView) el.scrollIntoView({block:'nearest'});
  });
}
function clTouched(ev){ if(ev && ev.target && ev.target.id==='cl-date') return; clInit().dirty=true; clStatus(); }
// One section open at a time. 'toggle' does not bubble, so it is caught on the way down.
document.addEventListener('toggle',function(ev){
  var d=ev.target; if(!d || !d.open || !d.classList) return;
  var k=d.classList.contains('cl-sec')?'cl-sec':(d.classList.contains('cl-comp')?'cl-comp':''); if(!k) return;
  Array.prototype.forEach.call(document.querySelectorAll('details.'+k+'[open]'),function(o){ if(o!==d) o.open=false; });
},true);
function clRecalc(){
  var rl=clNum('cl-rl-net'),rlc=clNum('cl-rl-cov'),rd=clNum('cl-rd-net'),rdc=clNum('cl-rd-cov');
  var ll=clNum('cl-ll-net'),llc=clNum('cl-ll-cov'),ld=clNum('cl-ld-net'),ldc=clNum('cl-ld-cov');
  clHTML('cl-rl-avg',clAvg(rl,rlc)); clHTML('cl-rd-avg',clAvg(rd,rdc)); clHTML('cl-ll-avg',clAvg(ll,llc)); clHTML('cl-ld-avg',clAvg(ld,ldc));
  var restNet=(rl||0)+(rd||0), lounNet=(ll||0)+(ld||0), tot=restNet+lounNet;
  var restCov=(rlc||0)+(rdc||0), lounCov=(llc||0)+(ldc||0), totCov=restCov+lounCov;
  function line(n,net,cov,each){ return '<div><span>'+n+'</span><b>'+revMoney(net)+', '+cov+' guests'+(each&&cov?(', '+Math.round(net/cov).toLocaleString('en-US')+' each'):'')+'</b></div>'; }
  clHTML('cl-tot',line('Restaurant',restNet,restCov)+line('Scala',lounNet,lounCov)+line('Total',tot,totCov,true));
  // Miscellaneous counts INTO the split: it is money the guest was charged (flowers,
  // cake, corkage), so it sits inside net alongside Food/Bev/Tobacco.
  var fb=(clNum('cl-food')||0)+(clNum('cl-bev')||0)+(clNum('cl-tob')||0)+(clNum('cl-misc')||0), gap=fb-tot;
  clHTML('cl-fnb-chk', fb===0?'Optional. If blank, the app estimates food 48%, beverage 51%, tobacco 1%.'
    :(Math.abs(gap)<1?'Matches the revenue ✓':'<span class="cl-bad-t">Split is '+revMoney(Math.abs(gap))+(gap>0?' over':' under')+'</span>'));
  clHTML('cl-tips-tot',revMoney((clNum('cl-cc')||0)+(clNum('cl-cash')||0)));
  var C=clInit(), ct=C.comps.reduce(function(s,c){return s+(Number(c.amount)||0);},0);
  clHTML('cl-comps-tot',C.comps.length?('Total '+revMoney(ct)+(tot?(', '+(ct/tot*100).toFixed(1)+'% of revenue'):'')):'');
  var sr=C.srCovers;
  function cmp(typed,served){ return !typed?'':(typed===served?' ✓':' <span class="cl-bad-t">(you typed '+typed+')</span>'); }
  clHTML('cl-sr-covers', sr?('Served in SevenRooms: Restaurant '+sr.restaurant+cmp(restCov,sr.restaurant)+', Scala '+sr.lounge+cmp(lounCov,sr.lounge)+', total '+sr.total+cmp(totCov,sr.total))
    :(C.srCoversError?'<span class="cl-bad-t">SevenRooms guests could not be read. Check the guests by hand.</span>':''));
  clStatus();
}
// Net typed without guests makes the average spend wrong on the Revenue page.
function clNoCovers(){
  return [['rl','Restaurant lunch'],['rd','Restaurant dinner'],['ll','Scala lunch'],['ld','Scala dinner']].filter(function(x){
    var a=clNum('cl-'+x[0]+'-net'), g=clNum('cl-'+x[0]+'-cov'); return a!=null && a!==0 && !(g>0); }).map(function(x){ return x[1]; });
}
// What is still missing, section by section, and the count at the top. A guide: it never blocks a save.
function clStatus(){
  var C=clInit(), left=0; function st(id,txt,todo){ clStat(id,txt,todo?'cl-todo':'cl-ok'); if(todo) left++; }
  var v=function(id){ return clNum(id)||0; };
  var net=v('cl-rl-net')+v('cl-rd-net')+v('cl-ll-net')+v('cl-ld-net'), cov=v('cl-rl-cov')+v('cl-rd-cov')+v('cl-ll-cov')+v('cl-ld-cov');
  var fb=v('cl-food')+v('cl-bev')+v('cl-tob')+v('cl-misc');
  if(!net) st('num','To fill in',true);
  else if(clNoCovers().length) st('num','Guests missing',true);
  else if(fb && Math.abs(fb-net)>=1) st('num','Split does not match',true);
  else st('num',revMoney(net)+', '+cov+' guests');
  var miss=C.comps.filter(function(c){ return (Number(c.amount)||0) && !String(c.reason||'').trim(); }).length, ct=C.comps.reduce(function(s,c){ return s+(Number(c.amount)||0); },0);
  if(miss) st('comp',miss+' with no reason',true); else if(C.comps.length) st('comp',C.comps.length+(C.comps.length===1?' comp, ':' comps, ')+revMoney(ct)); else clStat('comp','None');
  var cards=C.host?C.host.rows:[], hm=cards.filter(function(x){ return !String(x.name||'').trim() || !String(x.promised||'').trim() || !String(x.host||'').trim(); }).length;
  if(hm) st('host',hm+' not complete',true); else if(cards.length) st('host',cards.length+(cards.length===1?' card':' cards')+' given'); else clStat('host','None');
  var g=clGuestState();
  if(g.todo) st('fb',g.todo+' to fill in',true); else clStat('fb',g.label,g.done?'cl-ok':'');
  var sm=0; CL_SHIFTS.forEach(function(k){
    var is=(C.issue||{})[k], t=clVal('cl-'+k+'-fb'); if(is==null || (is===true && !clVal('cl-'+k+'-ch'))) sm++;
    var fbEl=document.getElementById('cl-'+k+'-fb'), ctEl=document.getElementById('cl-'+k+'-ct'); if(ctEl) ctEl.textContent=t.length+' of '+fbEl.maxLength;
  });
  st('sh',sm?(sm+(sm===1?' answer missing':' answers missing')):'Done',!!sm);
  var am=clVal('cl-mgr-am'), pm=clVal('cl-mgr-pm');
  if(!am && !pm) st('mgr','To fill in',true); else if(am && pm) st('mgr','Filled in'); else clStat('mgr',am?'PM is empty':'AM is empty');
  var ev=clVal('cl-events')||clVal('cl-support'); clStat('ev',ev?'Filled in':'Only if needed',ev?'cl-ok':'');
  clHTML('cl-left',left?(left+(left===1?' section':' sections')+' left to finish'):'Ready to send');
  return left;
}
// The first section with something missing opens by itself.
function clOpenFirst(){
  clStatus();
  var t=document.querySelector('#cl-win .cl-sec>summary .cl-todo'), d=t&&t.closest('details');
  Array.prototype.forEach.call(document.querySelectorAll('#cl-win .cl-sec'),function(x){ x.open=(x===d); });
}

// ── Guest feedback (28 Dec 2026, Francesco: "one read per day", for Stefanos' daily section) ──
// The server reads Google, SevenRooms and TripAdvisor once, at 23:59 Dubai, into review_nights.
// The form only shows that row; the manager writes what was done. His words are saved in
// shifts.guest, matched to a review by platform and id. The review texts are not copied there.
var CL_PLATS=[['google','Google'],['sevenrooms','SevenRooms'],['tripadvisor','TripAdvisor']];
function clGuestInit(row){
  var g=(row&&row.shifts&&row.shifts.guest)||{}; var C=clInit();
  C.guest={improve:g.improve||'', answers:{}};
  (Array.isArray(g.actions)?g.actions:[]).forEach(function(a){ C.guest.answers[a.platform+':'+a.id]={platform:a.platform,id:a.id,action:a.action||'',next:a.next||'',who:a.who||''}; });
}
// Read again every minute while the form is open and tonight's reviews are not all in.
async function clReviewsLoad(ds){
  var C=clInit(), row=null, err=false; clearTimeout(C.revTimer);
  try{ var res=await sb.from('review_nights').select('service_date,google,sevenrooms,tripadvisor').eq('service_date',ds).limit(1); if(res.error) err=true; else row=(res.data||[])[0]||null; }catch(e){ err=true; }
  if(clInit().date!==ds) return;
  var sig=JSON.stringify([ds,row,err]);
  if(sig!==C.revSig){ C.revSig=sig; C.reviews={row:row,err:err}; clGuestRender(); clStatus(); }
  var m=document.getElementById('cl-modal');
  if(m && m.style.display!=='none' && ds===clToday() && !CL_PLATS.every(function(p){ return row&&row[p[0]]&&row[p[0]].ok; }))
    C.revTimer=setTimeout(function(){ if(clInit().date===ds && m.style.display!=='none') clReviewsLoad(ds); },60000);
}
// 'wait' before 23:59, 'now' while the server reads and retries, 'over' after that.
function clReviewClock(ds){
  if(ds>clToday()) return 'wait'; if(ds<clToday()) return 'over';
  var d=new Date(Date.now()+4*3600e3), m=d.getUTCHours()*60+d.getUTCMinutes();
  return (m>=360 && m<1439)?'wait':((m>=1439 || m<50)?'now':'over');
}
function clReviewList(row){
  var out=[]; CL_PLATS.forEach(function(p){ var x=row&&row[p[0]]; if(x&&x.ok&&Array.isArray(x.reviews)) x.reviews.forEach(function(r){ out.push({platform:p[0],name:p[1],id:String(r.id),rating:r.rating==null?null:Number(r.rating),text:String(r.text||'').trim()}); }); });
  return out;
}
function clIsBad(r){ return r.rating!=null && r.rating<=2; }
function clIsMid(r){ return r.rating!=null && r.rating>2 && r.rating<4; }
function clStars(r){ return r.rating==null?'no stars':(r.rating+(r.rating===1?' star':' stars')); }
function clAnswer(r){ var A=clInit().guest.answers, k=r.platform+':'+r.id; return A[k]||(A[k]={platform:r.platform,id:r.id,action:'',next:'',who:''}); }
function clGuestState(){
  var C=clInit(), R=C.reviews, row=R&&R.row;
  if(!R) return {todo:0,label:'Reading',done:false};
  if(R.err) return {todo:0,label:'Not read',done:false};
  var got=CL_PLATS.filter(function(p){ return row&&row[p[0]]&&row[p[0]].ok; });
  if(!got.length){ var c=clReviewClock(C.date); return {todo:0,label:c==='wait'?'Arrive at 23:59':(c==='now'?'Being read now':'Not read'),done:false}; }
  var all=clReviewList(row), bad=all.filter(clIsBad), todo=0;
  bad.forEach(function(r){ var a=clAnswer(r); ['action','next','who'].forEach(function(k){ if(!String(a[k]||'').trim()) todo++; }); });
  if(bad.length && !String(C.guest.improve||'').trim()) todo++;
  return {todo:todo, label:all.length?(all.length+' new'):'Nothing new', done:got.length===CL_PLATS.length};
}
function clGuestField(k,f,v){ var a=clInit().guest.answers[k]; if(a) a[f]=v; }
function clGuestWho(sel,k){
  if(sel.value!=='__other'){ clGuestField(k,'who',sel.value); return; }
  clGuestField(k,'who',''); clInit().guest.answers[k]._typed=true; clGuestRender(k);
}
function clGuestRender(focusKey){
  var C=clInit(), box=document.getElementById('cl-fb'); if(!box) return;
  var R=C.reviews, row=R&&R.row, clock=clReviewClock(C.date), h='';
  if(!R){ box.innerHTML='<p>Reading the reviews…</p>'; return; }
  var any=CL_PLATS.some(function(p){ return row&&row[p[0]]&&row[p[0]].ok; }), all=clReviewList(row), bad=all.filter(clIsBad), mid=all.filter(clIsMid);
  if(R.err) h+='<p>The reviews could not be loaded. Close and open the report again.</p>';
  else if(!any) h+='<p>'+(clock==='wait'?'Reviews arrive at 23:59. Send the report after that, so they are in the email.':(clock==='now'?'The reviews are being read now. They appear here by themselves.':'No reviews were read for this day.'))+'</p>';
  else {
    h+='<p>'+(all.length?(all.length+' new '+(all.length===1?'review':'reviews')+' today, read automatically. '):'No new reviews today. ')
      +(bad.length===0?'Nothing to answer.':(bad.length===1?'Only the bad one needs you.':'Only the '+bad.length+' bad ones need you.'))+'</p>';
    h+='<ul class="cl-plats">'+CL_PLATS.map(function(p){ var x=row[p[0]];
      return '<li>'+p[1]+'<span>'+((x&&x.ok)?((x.rating==null?'':('rated '+Number(x.rating).toFixed(1)+', '))+(Number(x.new)||0)+' new'):(clock==='over'?'not read':'not read yet, it tries again by itself'))+'</span></li>'; }).join('')+'</ul>';
  }
  function quote(r){ return r.text?('<q>'+clEsc(r.text)+'</q>'):'<br>Stars only, no comment.'; }
  var mgrs=clMgrNames();
  bad.forEach(function(r){
    var k=r.platform+':'+r.id, a=clAnswer(r), q=clEsc(JSON.stringify(k)), typed=a._typed||(a.who&&mgrs.indexOf(a.who)<0)||!mgrs.length;
    h+='<div class="cl-bad"><b>'+r.name+', '+clStars(r)+'</b>'+quote(r)+'</div>'
      +'<label>What did you do?<textarea rows="2" oninput="clGuestField('+q+',\'action\',this.value)">'+clEsc(a.action)+'</textarea></label>'
      +'<label>What happens next?<input value="'+clEsc(a.next)+'" oninput="clGuestField('+q+',\'next\',this.value)"></label>'
      +'<label>Who follows up?'+(typed
        ?'<input'+(focusKey===k?' id="cl-fb-focus"':'')+' placeholder="Name" value="'+clEsc(a.who)+'" oninput="clGuestField('+q+',\'who\',this.value)">'
        :'<select onchange="clGuestWho(this,'+q+')"><option value="">Choose a name</option>'+mgrs.map(function(o){ return '<option'+(o===a.who?' selected':'')+'>'+clEsc(o)+'</option>'; }).join('')+'<option value="__other">Someone else…</option></select>')+'</label>';
  });
  mid.forEach(function(r){ h+='<div class="cl-bad cl-midr"><b>'+r.name+', '+clStars(r)+'</b>'+quote(r)+'</div>'; });
  if(any) h+='<label>One thing to improve'+(bad.length?'':' <small style="display:inline">(only if needed)</small>')+'<input value="'+clEsc(C.guest.improve)+'" oninput="clInit().guest.improve=this.value"></label>';
  box.innerHTML=h;
  var f=document.getElementById('cl-fb-focus'); if(f) f.focus();
}
function clGuestForSave(){
  var G=clInit().guest; if(!G) return null;
  var acts=Object.keys(G.answers).map(function(k){ var a=G.answers[k]; return {platform:a.platform,id:a.id,action:String(a.action||'').trim(),next:String(a.next||'').trim(),who:String(a.who||'').trim()}; }).filter(function(a){ return a.action||a.next||a.who; });
  var imp=String(G.improve||'').trim();
  return (acts.length||imp)?{actions:acts, improve:imp}:null;
}
// ── Tidy pass, 26 Nov 2026 (Francesco: "easy to fill and easy to read once we received it") ──
// Read off the 25 Nov report: 14 comps as loose rows, the Guest box empty on all 14, reasons
// typed three ways ("DRINK", "DRINKS", blank), manager names typed five ways, three long shift
// paragraphs that all said "no issues", and the five Host cards buried inside the dinner one.
// So: reason and manager are picked, a shift is one question and one line, and the Host
// programme is its own list. Old reports still open: a reason or a name that is not on the
// list is kept exactly as it was typed.
var CL_REASONS=['Dessert','Drinks','Side dish','Voucher','Business meeting','Complaint','Other'];
var CL_HOST_ITEMS=['Pistachio Tiramisu','Choc-Choc','Roberto’s Pizza','Bresaola','Mushroom risotto','Glass of Prosecco'];
// One name for the same reason, so the email can add them up. Anything it does not
// recognise is shown as it was typed, never forced into a group it may not belong to.
function clReasonGroup(c){
  var t=String((c&&c.reason)==null?'':c.reason).trim(); if(!t) return '';
  var l=t.toLowerCase();
  for(var i=0;i<CL_REASONS.length;i++) if(CL_REASONS[i].toLowerCase()===l){
    if(CL_REASONS[i]==='Other' && c.note && String(c.note).trim()) return 'Other: '+String(c.note).trim();
    return CL_REASONS[i];
  }
  if(l.indexOf('dessert')>=0) return 'Dessert';
  if(l.indexOf('drink')>=0) return 'Drinks';
  if(l.indexOf('side')>=0) return 'Side dish';
  if(l.indexOf('voucher')>=0) return 'Voucher';
  if(l.indexOf('meeting')>=0) return 'Business meeting';
  if(l.indexOf('complain')>=0) return 'Complaint';
  return t.charAt(0).toUpperCase()+t.slice(1).toLowerCase();
}
function clMgrNames(){
  var out=[], seen={};
  (clInit().mgrAll||[]).forEach(function(nm){ nm=String(nm||'').trim(); if(nm && !seen[nm]){ seen[nm]=1; out.push(nm); } });
  return out;
}
function clAddComp(){ var C=clInit(); C.dirty=true; C.comps.push({table:'',guest:'',amount:'',reason:'',manager:''}); clRenderComps(C.comps.length-1); clRecalc(); }
function clRemoveComp(i){ clInit().comps.splice(i,1); clInit().dirty=true; clRenderComps(); clRecalc(); }
function clCompField(i,f,v){ clInit().comps[i][f]=v; clCompLine(i); if(f==='amount') clRecalc(); }
function clCompReason(i,v){ clInit().comps[i].reason=v; clRenderComps(i); }
function clCompMgr(i,v){
  var c=clInit().comps[i];
  if(v==='__other'){ c._typed=true; c.manager=''; clRenderComps(i); var el=document.getElementById('cl-comp-mgr-'+i); if(el) el.focus(); return; }
  c.manager=v;
}
function clCompCells(c){
  var a=Number(c.amount)||0, r=clReasonGroup(c).replace(/^Other: /,'');
  return '<span>'+(clEsc(c.table)||'New')+'</span><span>'+(r?clEsc(r):(a?'<span class="cl-bad-t">No reason</span>':''))+'</span><span>'+(a?Math.round(a).toLocaleString('en-US'):'')+'</span>';
}
function clCompLine(i){ var el=document.getElementById('cl-comp-l-'+i); if(el) el.innerHTML=clCompCells(clInit().comps[i]); }
// One line per comp: table, reason, amount. A tap opens it to change it.
function clRenderComps(open){
  var C=clInit(), box=document.getElementById('cl-comps'); if(!box) return; var h='', mgrs=clMgrNames();
  C.comps.forEach(function(c,i){
    var r=String(c.reason==null?'':c.reason), inList=CL_REASONS.indexOf(r)>=0;
    var need=(c.table||c.amount) && !r.trim();
    var ro='<option value="">Reason</option>'
      +CL_REASONS.map(function(o){ return '<option'+(o===r?' selected':'')+'>'+clEsc(o)+'</option>'; }).join('')
      +((r && !inList)?'<option selected>'+clEsc(r)+'</option>':'');
    var m=String(c.manager==null?'':c.manager), typed=c._typed || (m && mgrs.indexOf(m)<0) || !mgrs.length;
    var mg= typed
      ? '<input id="cl-comp-mgr-'+i+'" aria-label="Approved by" placeholder="Approved by" value="'+clEsc(m)+'" oninput="clCompField('+i+',\'manager\',this.value)">'
      : '<select aria-label="Approved by" onchange="clCompMgr('+i+',this.value)"><option value="">Approved by</option>'
        +mgrs.map(function(o){ return '<option'+(o===m?' selected':'')+'>'+clEsc(o)+'</option>'; }).join('')
        +'<option value="__other">Someone else…</option></select>';
    h+='<details class="cl-comp"'+(i===open?' open':'')+'><summary id="cl-comp-l-'+i+'">'+clCompCells(c)+'</summary><div class="cl-ed">'
      +'<input aria-label="Table" placeholder="Table" value="'+clEsc(c.table)+'" oninput="clCompField('+i+',\'table\',this.value)">'
      +'<input aria-label="AED" placeholder="AED" type="number" inputmode="decimal" value="'+clEsc(c.amount)+'" oninput="clCompField('+i+',\'amount\',this.value)">'
      +'<select aria-label="Reason"'+(need?' class="cl-need"':'')+' onchange="clCompReason('+i+',this.value)">'+ro+'</select>'
      +mg
      +(r==='Other'?'<input class="cl-w" aria-label="What for" placeholder="What for" value="'+clEsc(c.note)+'" oninput="clCompField('+i+',\'note\',this.value)">':'')
      +'<button type="button" class="cl-rm cl-w" onclick="clRemoveComp('+i+')">Remove this comp</button>'
      +'</div></details>';
  });
  box.innerHTML=h;
}

// ── Shifts: one question, one line. The second box only opens on Yes. ──
var CL_SHIFTS=['day','night','late'];
function clSetIssue(k,v){ var C=clInit(); if(!C.issue) C.issue={}; C.issue[k]=(C.issue[k]===v)?null:v; C.dirty=true; clRenderIssues(); clStatus(); }
function clRenderIssues(){
  var C=clInit(); if(!C.issue) C.issue={};
  CL_SHIFTS.forEach(function(k){
    var v=C.issue[k], box=document.getElementById('cl-'+k+'-issue'), ch=document.getElementById('cl-'+k+'-ch');
    if(box) box.innerHTML='<span>Any issue?</span>'
      +'<button type="button" class="cl-yn'+(v===false?' on-no':'')+'" aria-pressed="'+(v===false)+'" onclick="clSetIssue(\''+k+'\',false)">No</button>'
      +'<button type="button" class="cl-yn'+(v===true?' on-yes':'')+'" aria-pressed="'+(v===true)+'" onclick="clSetIssue(\''+k+'\',true)">Yes</button>';
    if(ch) ch.style.display=(v===true)?'':'none';
  });
}

// ── Host programme (ROB-SOP-GX-001): who got the card tonight, and what was promised. ──
// The list is tonight's guests SevenRooms shows no earlier visit for. It is a help, not a
// gate: a guest it misses is added by hand, and a guest it could not check is said so.
function clHostInit(row){
  var C=clInit(), saved=((row&&row.shifts&&row.shifts.host)||{}), cards=Array.isArray(saved.cards)?saved.cards:[];
  C.host={ status:'idle', unknown:0, firstN:(typeof saved.first_tables==='number'?saved.first_tables:null),
    by:(cards[0]&&cards[0].host)||'',
    first:[], rows:cards.map(function(x){ return {client:x.client||'', name:x.name||'', table:x.table||'', pax:x.pax||null, promised:x.promised||'', host:x.host||'', given:true, manual:!x.client}; }) };
}
// Cards as a share of tonight's first-time tables. A card added by hand is a first-time
// table SevenRooms did not list, so it counts on both sides and the share cannot pass 100%.
function clHostPct(cards,first,byHand){ var d=(Number(first)||0)+(Number(byHand)||0); return d>0 ? Math.round(cards/d*100) : null; }
function clHostShare(cards,first,byHand){ var p=clHostPct(cards,first,byHand); return p==null?'':(' (<b>'+p+'%</b>)'); }
function clHostKey(x){ return x.client ? ('c:'+x.client) : ('n:'+String(x.name||'').trim().toLowerCase()); }
async function clHostLoad(ds){
  var C=clInit(), H=C.host; if(!H) return;
  H.status='loading'; clHostRender();
  try{
    if(typeof resFetchDaysheet!=='function' || typeof rrProfiles!=='function' || typeof rrProf!=='function') throw new Error('reservations module not loaded');
    var j=await resFetchDaysheet(ds);
    if(clInit().date!==ds || clInit().host!==H) return;
    var seen={}, list=[], venue='';
    (j.reservations||[]).forEach(function(r){
      var st=String(r.state||r.status||'').toLowerCase();
      if(st.indexOf('cancel')>=0 || st.indexOf('no_show')>=0 || st.indexOf('noshow')>=0) return;
      if(r.venue && !venue) venue=r.venue;
      if(!r.client || seen[r.client]) return; seen[r.client]=1;
      list.push({client:r.client, name:String(r.name||'').trim(), table:Array.isArray(r.tables)?r.tables.join('–'):String(r.tables||''), pax:Number(r.pax)||null});
    });
    await rrProfiles(list.map(function(x){ return x.client; }), venue);
    if(clInit().date!==ds || clInit().host!==H) return;
    var first=[], unknown=0;
    list.forEach(function(x){ var p=rrProf(x.client); if(!p){ unknown++; return; } if((Number(p.visits)||0)<=1) first.push(x); });
    var have={}; H.rows.forEach(function(x){ have[clHostKey(x)]=x; });
    first.forEach(function(x){
      var old=have['c:'+x.client] || have['n:'+x.name.toLowerCase()];
      if(old){ old.client=x.client; old.manual=false; if(!old.table) old.table=x.table; if(!old.pax) old.pax=x.pax; }
    });
    // 25 first-time guests on 24 Nov: listing every one made the form three screens long.
    // Only the cards are rows; the rest wait in a pick list.
    H.first=first; H.firstN=first.length; H.unknown=unknown; H.status='ok';
  }catch(e){
    console.warn('[closing] first-time guests not read', e);
    if(clInit().host===H) H.status='err';
  }
  if(clInit().host===H) clHostRender();
}
function clHostAdd(){ var H=clInit().host; if(!H) return; clInit().dirty=true; H.rows.push({client:'', name:'', table:'', pax:null, promised:'', host:H.by||'', given:true, manual:true}); clHostRender(); }
function clHostField(i,f,v){ var H=clInit().host; if(H && H.rows[i]) H.rows[i][f]=v; }
function clHostPick(id){
  var H=clInit().host; if(!H || !id) return;
  var x=(H.first||[]).filter(function(f){ return f.client===id; })[0]; if(!x) return;
  H.rows.push({client:x.client, name:x.name, table:x.table, pax:x.pax, promised:'', host:H.by||'', given:true, manual:false});
  clHostRender();
  var el=document.getElementById('cl-host-item-'+(H.rows.length-1)); if(el) el.focus();
}
// Who gave the card. The last name chosen is offered on the next card, so one manager
// giving five cards picks the name once.
function clHostBy(i,v){
  var H=clInit().host; if(!H || !H.rows[i]) return;
  if(v==='__other'){ H.rows[i]._byTyped=true; H.rows[i].host=''; clHostRender(); var el=document.getElementById('cl-host-by-'+i); if(el) el.focus(); return; }
  H.rows[i].host=v; if(v) H.by=v; clHostRender();
}
function clHostByBox(x,i){
  var mgrs=clMgrNames(), v=String(x.host==null?'':x.host), typed=x._byTyped || (v && mgrs.indexOf(v)<0) || !mgrs.length, need=!v.trim();
  if(typed) return '<input id="cl-host-by-'+i+'" class="cl-host-by'+(need?' cl-need':'')+'" aria-label="Given by" placeholder="Given by" value="'+clEsc(v)+'" oninput="clHostField('+i+',\'host\',this.value);this.classList.remove(\'cl-need\')">';
  return '<select id="cl-host-by-'+i+'" class="cl-host-by'+(need?' cl-need':'')+'" aria-label="Given by" onchange="clHostBy('+i+',this.value)"><option value="">Given by</option>'
    +mgrs.map(function(o){ return '<option'+(o===v?' selected':'')+'>'+clEsc(o)+'</option>'; }).join('')
    +'<option value="__other">Someone else\u2026</option></select>';
}
// The promised item: pick one of the usual ones, or "Something else" to type it.
// (26 Nov 2026, Francesco: "need an option to pick by hand too". A typing box with
// suggestions already took any text, but it looked like a closed list.)
function clHostItem(i,v){
  var H=clInit().host; if(!H || !H.rows[i]) return;
  if(v==='__other'){ H.rows[i]._typed=true; H.rows[i].promised=''; clHostRender(); var el=document.getElementById('cl-host-item-'+i); if(el) el.focus(); return; }
  H.rows[i].promised=v; clHostRender();
}
function clHostItemList(i){ var H=clInit().host; if(!H || !H.rows[i]) return; H.rows[i]._typed=false; H.rows[i].promised=''; clHostRender(); }
function clHostItemBox(x,i,need){
  var p=String(x.promised==null?'':x.promised), typed=x._typed || (p && CL_HOST_ITEMS.indexOf(p)<0);
  if(typed) return '<span class="cl-pair"><input id="cl-host-item-'+i+'" aria-label="Promised for next visit" placeholder="Promised for next visit" value="'+clEsc(p)+'"'+(need?' class="cl-need"':'')
    +' oninput="clHostField('+i+',\'promised\',this.value);this.classList.remove(\'cl-need\')"><button type="button" onclick="clHostItemList('+i+')">List</button></span>';
  return '<select id="cl-host-item-'+i+'"'+(need?' class="cl-need"':'')+' aria-label="Promised for next visit" onchange="clHostItem('+i+',this.value)"><option value="">Promised for next visit</option>'
    +CL_HOST_ITEMS.map(function(o){ return '<option'+(o===p?' selected':'')+'>'+clEsc(o)+'</option>'; }).join('')
    +'<option value="__other">Something else…</option></select>';
}
function clHostRemove(i){ var H=clInit().host; if(!H) return; H.rows.splice(i,1); clInit().dirty=true; clHostRender(); }
function clHostRender(){
  var C=clInit(), H=C.host, box=document.getElementById('cl-host'), note=document.getElementById('cl-host-note'); if(!box || !H) return;
  var given=H.rows.filter(function(x){ return x.given; }).length;
  var byHand=H.rows.filter(function(x){ return x.given && !x.client; }).length;
  if(note){
    var t='', cards=given+(given===1?' card':' cards')+' given';
    if(H.status==='loading') t='Reading tonight’s first-time guests from SevenRooms…';
    else if(H.status==='err') t='<span class="cl-bad-t">SevenRooms could not be read. Add the guests who got a card by hand.</span>';
    else if(H.status==='ok') t=(H.firstN+byHand)+' first-time tables, '+cards+clHostShare(given,H.firstN,byHand)+(H.unknown?('. '+H.unknown+' guest'+(H.unknown>1?'s':'')+' could not be checked.'):'');
    note.innerHTML=t;
  }
  var h='';
  H.rows.forEach(function(x,i){
    var need=x.given && !String(x.promised||'').trim();
    h+='<div class="cl-card">'
      +(x.manual?'':'<b>'+clEsc(x.name||'Guest')+'</b>'+(x.pax?(', '+clEsc(x.pax)+' guests'):'')+(x.table?(', table '+clEsc(x.table)):''))
      +'<div class="cl-ed">'
      +(x.manual?'<input aria-label="Guest name" placeholder="Guest name" value="'+clEsc(x.name)+'" oninput="clHostField('+i+',\'name\',this.value)">'
        +'<input aria-label="Table" placeholder="Table" value="'+clEsc(x.table)+'" oninput="clHostField('+i+',\'table\',this.value)">':'')
      +clHostItemBox(x,i,need)
      +clHostByBox(x,i)
      +'<button type="button" class="cl-rm cl-w" onclick="clHostRemove('+i+')">Remove this card</button>'
      +'</div></div>';
  });
  var taken={}; H.rows.forEach(function(x){ if(x.client) taken[x.client]=1; });
  var left=(H.first||[]).filter(function(f){ return !taken[f.client]; });
  if(left.length) h+='<select class="cl-host-pick" aria-label="Add a first-time guest" onchange="clHostPick(this.value)"><option value="">Who got a card? Pick a first-time guest</option>'
    +left.map(function(f){ return '<option value="'+clEsc(f.client)+'">'+clEsc(f.name||'Guest')+(f.table?(', table '+clEsc(f.table)):'')+(f.pax?(', '+f.pax+' guests'):'')+'</option>'; }).join('')+'</select>';
  box.innerHTML=h;
  clStatus();
}
// What is saved with the report: only the cards given, plus how many first-time tables
// SevenRooms showed (null when it could not be read — unknown is never written as 0).
function clHostForSave(){
  var H=clInit().host; if(!H) return null;
  var cards=H.rows.filter(function(x){ return x.given && String(x.name||'').trim(); }).map(function(x){
    return {client:x.client||null, name:String(x.name).trim(), table:String(x.table||'').trim(), pax:x.pax||null, promised:String(x.promised||'').trim(), host:String(x.host||'').trim()};
  });
  if(!cards.length && H.firstN==null) return null;
  return {first_tables:H.firstN, cards:cards};
}
// Build the branded HTML email from a saved closing-report row.
// 28 Dec 2026: new layout (approved mock-up) with the Guest feedback section. Every block is a
// table row, because Outlook ignores padding on a div. A section with nothing in it is left out.
var CL_LOGO='https://robertos-leadership.github.io/robertos-foh/robertos-logo-email-light.png';
function clClip(s,max){ s=String(s==null?'':s).replace(/\s+/g,' ').trim(); if(s.length<=max) return s; var c=s.slice(0,max), i=c.lastIndexOf(' '); return (i>max*0.6?c.slice(0,i):c)+'…'; }
function clEmailHTML(c, ds){
  var W='#450207', MUT='#6B4A33', RED='#A3271B', SA='font-family:Arial,sans-serif;', SE='font-family:Georgia,serif;';
  function n(x){ return x==null?0:(Number(x)||0); }
  function num(x){ return Math.round(n(x)).toLocaleString('en-US'); }
  function m(x){ return 'AED '+num(x); }
  function e(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function para(s){ return e(s).replace(/\r?\n/g,'<br>'); }
  function red(t){ return '<span style="color:'+RED+';font-weight:bold;">'+t+'</span>'; }
  function pill(t,bg){ return '<span style="display:inline-block;background:'+bg+';color:#ffffff;border-radius:10px;padding:1px 10px;font-size:12px;font-weight:bold;">'+t+'</span>'; }
  function sm(t){ return '<div style="font-size:12px;line-height:1.5;color:'+MUT+';margin-top:3px;">'+t+'</div>'; }
  function ln(k,v){ return '<div style="margin-top:8px;"><b style="color:'+W+';">'+k+'</b> '+v+'</div>'; }
  function sec(t,body){ return '<tr><td style="padding:26px 24px 0;'+SA+'font-size:14px;line-height:1.5;color:#3A332C;"><div style="'+SE+'font-size:20px;color:'+W+';border-bottom:2px solid #C9A84C;padding-bottom:6px;margin-bottom:12px;">'+t+'</div>'+body+'</td></tr>'; }
  function box(body,top){ return '<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:separate;margin-top:12px;"><tr><td style="background:#ffffff;border:1px solid #D8C4AC;'+(top?'border-top:3px solid #FA4700;':'border-radius:6px;')+'padding:14px 16px;'+SA+'font-size:14px;line-height:1.5;color:#3A332C;">'+body+'</td></tr></table>'; }
  // rows of cells; first column left, the rest right (left:true = all left)
  function table(heads,rows,o){ o=o||{}; var k=heads.length;
    function pd(i){ return 'padding:9px '+(i===k-1?10:4)+'px 9px '+(i===0?10:4)+'px;text-align:'+((i===0||o.left)?'left':'right')+';vertical-align:top;'; }
    return '<table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;'+SA+'font-size:14px;line-height:1.5;color:#3A332C;"><tr style="background:'+W+';color:#FBF7F1;">'
      +heads.map(function(x,i){ return '<td style="'+pd(i)+'font-size:12px;vertical-align:middle;">'+x+'</td>'; }).join('')+'</tr>'
      +rows.map(function(r,j){ var tot=o.last&&j===rows.length-1; return '<tr style="'+(tot?('background:#E8D9C7;font-weight:bold;color:'+W+';'):'background:#ffffff;')+'">'+r.map(function(x,i){ return '<td style="border-top:1px solid #E3D5C2;'+pd(i)+'">'+x+'</td>'; }).join('')+'</tr>'; }).join('')+'</table>'; }

  var C=clInit(), sh=c.shifts||{}, comps=c.comps||[], host=sh.host||null, guest=sh.guest||{}, sr=C.srCovers;
  var rl=n(c.rest_lunch_net),rd=n(c.rest_dinner_net),ll=n(c.lounge_lunch_net),ld=n(c.lounge_dinner_net);
  var rc=n(c.rest_lunch_covers)+n(c.rest_dinner_covers), lc=n(c.lounge_lunch_covers)+n(c.lounge_dinner_covers);
  var net=rl+rd+ll+ld, cov=rc+lc, ct=comps.reduce(function(s,x){ return s+n(x.amount); },0);
  function per(a,b){ return b?num(a/b):'–'; } function z(x){ return x?num(x):'–'; }
  var rev=(C.reviews&&!C.reviews.err)?C.reviews.row:null, plats=rev?CL_PLATS.filter(function(p){ return rev[p[0]]; }):[];
  var list=clReviewList(rev), bad=list.filter(clIsBad), mid=list.filter(clIsMid), ans={};
  (Array.isArray(guest.actions)?guest.actions:[]).forEach(function(a){ ans[a.platform+':'+a.id]=a; });

  // ── Needs attention: only what is open or does not add up. Nothing, no box. ──
  var att=[]; function need(k,t){ att.push('<div style="margin-top:6px;"><b>'+k+'</b> '+t+'</div>'); }
  function said(r,max){ return r.text?('“'+e(clipQ(r.text,max))+'”'):'stars only, no comment'; }
  function clipQ(t,max){ return clClip(t,max).replace(/^["“”]+|["“”]+$/g,''); }
  bad.forEach(function(r){ var a=ans[r.platform+':'+r.id]; if(!a||!a.action) need(r.name+', '+clStars(r)+':', said(r,140)+'. No action written yet.'); });
  [['day','Day'],['night','Night'],['late','Late']].forEach(function(s){ var o=sh[s[0]]||{}; if(o.issue!==false && String(o.challenges||'').trim()) need(s[1]+' shift:', e(clClip(o.challenges,140))); });
  function off(a,b){ var d=Math.abs(a-b); return d>=5 && d>0.1*Math.max(a,b); }
  if(sr){
    var r1=off(rc,n(sr.restaurant)), l1=off(lc,n(sr.lounge));
    if(r1) need('Restaurant guests:', num(rc)+' typed, '+num(sr.restaurant)+' in SevenRooms.');
    if(l1) need('Scala guests:', num(lc)+' typed, '+num(sr.lounge)+' in SevenRooms.');
    if(!r1&&!l1&&off(cov,n(sr.total))) need('Guests:', num(cov)+' typed, '+num(sr.total)+' in SevenRooms.');
  }
  var noReason=comps.filter(function(x){ return n(x.amount) && !String(x.reason==null?'':x.reason).trim(); });
  if(noReason.length) need('Comps with no reason:', noReason.map(function(x){ return e(x.table||'no table')+', '+m(x.amount); }).join('; ')+'.');
  var split=n(c.food_net)+n(c.bev_net)+n(c.tobacco_net)+n(c.other_net);
  if(split>0 && Math.abs(split-net)>=1) need('Sales split:', m(Math.abs(split-net))+' '+(split>net?'over':'under')+' net revenue.');
  var cards=(host&&Array.isArray(host.cards))?host.cards:[];
  function names(a){ return a.map(function(x){ return e(x.name); }).join(', ')+'.'; }
  var noBy=cards.filter(function(x){ return !String(x.host||'').trim(); }), noItem=cards.filter(function(x){ return !String(x.promised||'').trim(); });
  if(noBy.length) need('Host cards with no name of who gave them:', names(noBy));
  if(noItem.length) need('Host cards with no item promised:', names(noItem));

  // ── The four numbers: four across, two by two on a phone ──
  function big(l,v){ return '<!--[if mso]><td width="148" valign="top"><![endif]--><div style="display:inline-block;width:25%;min-width:140px;vertical-align:top;"><table role="presentation" cellpadding="0" cellspacing="4" style="width:100%;"><tr><td style="background:#E8D9C7;border-radius:6px;text-align:center;padding:12px 4px;"><div style="'+SA+'font-size:12px;color:'+MUT+';">'+l+'</div><div style="'+SE+'font-size:19px;line-height:1.4;color:'+W+';font-weight:bold;white-space:nowrap;">'+v+'</div></td></tr></table></div><!--[if mso]></td><![endif]-->'; }

  // ── Revenue ──
  function hrs(t,h){ return t+'<br><span style="font-size:11px;white-space:nowrap;">'+h+'</span>'; }
  var revB=table(['AED',hrs('Lunch','12:00–17:00'),hrs('Dinner','17:01–close'),'Guests','Per guest'],[
    ['Restaurant',z(rl),z(rd),num(rc),per(rl+rd,rc)],['Scala',z(ll),z(ld),num(lc),per(ll+ld,lc)],['Total',z(rl+ll),z(rd+ld),num(cov),per(net,cov)]],{last:true});
  function nb(k,v){ return '<span style="white-space:nowrap;">'+k+' <b style="color:'+W+';">'+num(v)+'</b></span>'; }
  if(split>0) revB+='<div style="margin-top:10px;">'+[['Food',c.food_net],['Beverage',c.bev_net],['Tobacco',c.tobacco_net]].concat(n(c.other_net)?[['Miscellaneous',c.other_net]]:[]).map(function(x){ return nb(x[0],x[1]); }).join(' &nbsp; ')+'</div>';
  revB+='<div style="margin-top:4px;">'+nb('Tips',n(c.cc_tips)+n(c.cash_tips))+' (card '+num(c.cc_tips)+', cash '+num(c.cash_tips)+')</div>';
  if(sr) revB+='<div style="margin-top:4px;font-size:13px;color:'+MUT+';">Guests served in SevenRooms: Restaurant '+num(sr.restaurant)+', Scala '+num(sr.lounge)+', total '+num(sr.total)+'</div>';

  // ── Guest feedback ──
  var fb='';
  if(plats.length){
    var nr='<span style="color:'+MUT+';">not read</span>', noStars=0;
    fb=table(['Platform','Rating','New','4–5 star','1–2 star'],CL_PLATS.map(function(p){ var x=rev[p[0]]; if(!x||!x.ok) return [p[1],nr,'–','–','–'];
      noStars+=Math.max(0,n(x.new)-n(x.high)-n(x.mid)-n(x.low));
      return [p[1],x.rating==null?'–':Number(x.rating).toFixed(1),num(x.new),num(x.high),n(x.low)?red(num(x.low)):'0']; }));
    var foot=[]; if(mid.length) foot.push(mid.length+' with 3 stars, below.'); if(noStars) foot.push(noStars+' with no stars given.');
    if(rev.sevenrooms&&rev.sevenrooms.ok&&rev.sevenrooms.rating!=null) foot.push('SevenRooms rating: average of the last '+(rev.sevenrooms.window_days||30)+' days.');
    if(foot.length) fb+='<div style="font-size:12px;color:'+MUT+';margin-top:6px;">'+foot.join(' ')+'</div>';
    var quote=function(r){ return '<div style="'+SE+'font-size:17px;line-height:1.4;font-style:italic;color:'+W+';margin-top:8px;">'+(r.text?('“'+e(clipQ(r.text,400))+'”'):'Stars only, no comment')+'</div>'; };
    bad.forEach(function(r){ var a=ans[r.platform+':'+r.id]||{}, nx=[a.next?e(a.next):'',a.who?e(a.who):''].filter(Boolean).join(', ');
      fb+=box(pill(r.name+', '+clStars(r),RED)+quote(r)+ln('Action taken:',a.action?para(a.action):red('not written'))+ln('Follow-up and who:',nx||red('not written'))); });
    mid.forEach(function(r){ fb+=box(pill(r.name+', '+clStars(r),'#8A6A1F')+quote(r)); });
    var seen={}, liked=list.filter(function(r){ if(!(r.rating>=4) || !r.text) return false; var k=r.text.toLowerCase().replace(/[^a-z0-9؀-ۿ]/g,'').slice(0,80); if(k&&seen[k]) return false; seen[k]=1; return true; });
    if(liked.length) fb+=ln('Guests liked:','')+liked.slice(0,4).map(function(r){ return '<div style="margin-top:4px;">“'+e(clipQ(r.text,150))+'” <span style="color:'+MUT+';font-size:12px;white-space:nowrap;">'+r.name+', '+clStars(r)+'</span></div>'; }).join('')+(liked.length>4?sm('And '+(liked.length-4)+' more.'):'');
    if(guest.improve) fb+=ln('To improve:',para(guest.improve)); else if(bad.length) fb+=ln('To improve:',red('not written'));
  } else if(ds===clToday()) fb='<div>The reviews were not in yet when this report was sent. They are read at 23:59.</div>';
  // Reports from before 26 Nov 2026 carried typed comments: still shown if one is sent again.
  var good=c.comments_good||[], notGood=c.comments_bad||[];
  if(good.length) fb+=ln('What went well:',good.map(e).join('<br>'));
  if(notGood.length) fb+=ln('What didn’t:',notGood.map(e).join('<br>'));

  // ── Shifts: a mark, then the line. An old report with no answer shows no mark. ──
  var shB='';
  [['day','Day','12 to 7'],['night','Night','7 to 11'],['late','Late','11 to close']].forEach(function(s){
    var o=sh[s[0]]||{}, t=String(o.feedback||'').trim(), ch=String(o.challenges||'').trim(), is=(o.issue===true||o.issue===false)?o.issue:(ch?true:null);
    if(!t && !ch && is==null) return;
    shB+='<div style="padding:'+(shB?12:0)+'px 0 12px;'+(shB?'border-top:1px solid #E3D5C2;':'')+'"><div style="margin-bottom:3px;"><b style="'+SE+'font-size:16px;color:'+W+';">'+s[1]+'</b> <span style="font-size:13px;color:'+MUT+';">'+s[2]+'</span> &nbsp;'+(is===true?pill('Issue',RED):(is===false?pill('No issues','#1F5A3A'):''))+'</div>'+para(t)+(ch&&is!==false?('<div style="margin-top:5px;color:'+RED+';">'+para(ch)+'</div>'):'')+'</div>';
  });

  // ── Comps, added up by reason. The tables stay visible under each line. ──
  var groups={}, order=[];
  comps.forEach(function(x){ var k=clReasonGroup(x); if(!groups[k]){ groups[k]={n:0,amt:0,mgr:[],t:[]}; order.push(k); }
    var g=groups[k]; g.n++; g.amt+=n(x.amount); var mg=String(x.manager==null?'':x.manager).trim(); if(mg&&g.mgr.indexOf(mg)<0) g.mgr.push(mg);
    g.t.push('<span style="white-space:nowrap;">'+e(x.table||'No table')+': '+num(x.amount)+'</span>'); });
  order.sort(function(a,b){ return groups[b].amt-groups[a].amt; });
  var compB=table(['Reason','Comps','<span style="display:inline-block;width:52px;">AED</span>'],order.map(function(k){ var g=groups[k];
    return [(k?('<b>'+e(k.replace(/^Other: /,''))+'</b>'):red('No reason given'))+sm(g.t.join(' &nbsp; '))+sm(g.mgr.length?('Approved by '+e(g.mgr.join(', '))):'Approved by: not written'),g.n,num(g.amt)]; }).concat([['Total',comps.length,num(ct)]]),{last:true});

  // ── Host programme ──
  var hoB='';
  if(host && (cards.length || typeof host.first_tables==='number')){
    var byHand=cards.filter(function(x){ return !x.client; }).length, has=typeof host.first_tables==='number', pct=has?clHostPct(cards.length,host.first_tables,byHand):null;
    hoB='<div style="margin-bottom:10px;"><b style="color:'+W+';">'+cards.length+'</b> card'+(cards.length===1?'':'s')+' given, '+(has?('<b style="color:'+W+';">'+(host.first_tables+byHand)+'</b> first-time tables'+(pct!=null?(' ('+pct+'%)'):'')):'first-time tables not read from SevenRooms')+'</div>';
    if(cards.length) hoB+=table(['Guest','Table','Promised','Given by'],cards.map(function(x){ return [e(x.name)+(x.pax?(', '+e(x.pax)):''),e(x.table)||'–',e(x.promised)||red('not written'),e(x.host)||red('not written')]; }),{left:true});
  }

  var d=new Date(ds+'T12:00:00').toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:0;background:#E4DACB;">'
    +'<!--[if mso]><table role="presentation" width="640" align="center" cellpadding="0" cellspacing="0"><tr><td><![endif]-->'
    +'<table role="presentation" align="center" cellpadding="0" cellspacing="0" style="width:100%;max-width:640px;margin:0 auto;background:#FBF7F1;border-collapse:collapse;">'
    +'<tr><td align="center" style="background:'+W+';padding:30px 24px 26px;text-align:center;color:#FBF7F1;"><img src="'+CL_LOGO+'" width="230" height="19" alt="ROBERTO’S" style="display:block;margin:0 auto;border:0;color:#FBF7F1;'+SE+'font-size:20px;letter-spacing:6px;">'
    +'<table role="presentation" align="center" cellpadding="0" cellspacing="0" style="margin:18px auto 14px;"><tr><td style="width:54px;height:2px;background:#FA4700;font-size:0;line-height:0;">&nbsp;</td></tr></table>'
    +'<div style="'+SE+'font-size:26px;line-height:1.2;color:#FBF7F1;">Daily Closing Report</div><div style="'+SA+'font-size:14px;color:#E8D9C7;margin-top:6px;">'+d+'</div></td></tr>'
    +'<tr><td align="center" style="padding:20px 20px 0;font-size:0;text-align:center;"><!--[if mso]><table role="presentation" cellpadding="0" cellspacing="0"><tr><![endif]-->'
    +big('Net revenue',m(net))+big('Guests',num(cov))+big('Per guest',cov?m(net/cov):'–')+big('Comps',net?((ct/net*100).toFixed(1)+'%'):'–')+'<!--[if mso]></tr></table><![endif]--></td></tr>'
    +(att.length?('<tr><td style="padding:2px 24px 0;">'+box('<div style="'+SE+'font-size:18px;color:'+W+';">Needs attention</div>'+att.join(''),true)+'</td></tr>'):'')
    +sec('Revenue',revB)+(fb?sec('Guest feedback',fb):'')+(shB?sec('Shifts',shB):'')
    +(c.private_events?sec('Private events',para(c.private_events)):'')+(c.support?sec('Support needed',para(c.support)):'')
    +(comps.length?sec('Comps',compB):'')+(hoB?sec('Host programme',hoB):'')
    +'<tr><td style="padding:30px 0 0;font-size:0;line-height:0;">&nbsp;</td></tr><tr><td style="background:'+W+';padding:20px 24px 24px;'+SA+'font-size:13px;line-height:1.5;color:#E8D9C7;"><b style="color:#C9A84C;">Managers on duty</b><div style="margin-top:4px;">AM: '+(e(c.manager_am)||'–')+'</div><div style="margin-top:2px;">PM: '+(e(c.manager_pm)||'–')+'</div><div style="margin-top:12px;padding-top:12px;border-top:1px solid #6E3A3E;">Submitted by '+(e(c.created_by)||'–')+'</div></td></tr></table>'
    +'<!--[if mso]></td></tr></table><![endif]--></body></html>';
}
var CL_EMAIL_URL='https://paoaivwtkzujmrgrfjuq.supabase.co/functions/v1/send-closing-report';
async function clEmail(crow, ds){
  var subject="Roberto's DIFC — Daily Closing Report · "+new Date(ds+'T12:00:00').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',year:'numeric'});
  try{
    var resp=await fetch(CL_EMAIL_URL,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+SUPABASE_KEY,'apikey':SUPABASE_KEY},body:JSON.stringify({subject:subject, html:clEmailHTML(crow,ds)})});
    var data=await resp.json();
    if(!resp.ok) return {ok:false, msg:data.error||('HTTP '+resp.status)};
    return {ok:true};
  }catch(e){ return {ok:false, msg:String(e)}; }
}
// Load recent closing-report operational history (for the Analyst's pattern-reading).
async function clLoadHistory(){
  var R=revInit(); if(R.closingsLoaded) return;
  try{
    var res=await sb.from('closing_reports').select('service_date,manager_am,manager_pm,comps,shifts,comments_good,comments_bad,support,private_events').order('service_date',{ascending:false}).limit(60);
    if(res.error){ console.warn('[clLoadHistory] load failed — will retry next time', res.error); R.closings=[]; return; }   // leave closingsLoaded false so the AI never narrates from a failed (empty) load
    R.closings = res.data||[];
    R.closingsLoaded = true;   // only mark loaded once we actually have the data
  }catch(e){ console.warn('[clLoadHistory]', e); R.closings=[]; }
}
// Compact text digest of the operations log → appended to the Analyst briefing.
function revOpsDigest(){
  var cl=revInit().closings||[]; if(!cl.length) return '';
  var L=['\nOPERATIONS LOG (closing reports, newest first — use to spot recurring patterns/themes across nights):'];
  cl.slice(0,30).forEach(function(c){
    var ds=String(c.service_date).slice(0,10), sh=c.shifts||{}, ch=[];
    ['day','night','late'].forEach(function(k){ if((sh[k]||{}).challenges) ch.push(k+': '+sh[k].challenges); });
    var comps=c.comps||[], compTot=comps.reduce(function(s,x){return s+(Number(x.amount)||0);},0);
    var parts=[ds+' ('+revWeekday(ds).slice(0,3)+')'];
    var mgr=[c.manager_am,c.manager_pm].filter(Boolean).join('/'); if(mgr) parts.push('mgr '+mgr);
    if(comps.length) parts.push('comps '+comps.length+' (AED '+Math.round(compTot)+')');
    if(ch.length) parts.push('challenges — '+ch.join('; '));
    if((c.comments_good||[]).length) parts.push('good: '+c.comments_good.join('; '));
    if((c.comments_bad||[]).length) parts.push('bad: '+c.comments_bad.join('; '));
    if(c.support) parts.push('support: '+c.support);
    if(c.private_events) parts.push('events: '+c.private_events);
    L.push('  '+parts.join(' | '));
  });
  return L.join('\n');
}
async function clSave(andEmail){
  var C=clInit(), ds=C.date; clMsg('');
  if(C.loadFailed && C.loadFailed===ds){ clMsg('Not saved. The report already saved for '+ds+' could not be loaded, and saving could overwrite it. Close, open it again and retry.'); return; }
  function sum(a,b){ return (a==null&&b==null)?null:((a||0)+(b||0)); }
  var rl=clNum('cl-rl-net'),rlc=clNum('cl-rl-cov'),rd=clNum('cl-rd-net'),rdc=clNum('cl-rd-cov');
  var ll=clNum('cl-ll-net'),llc=clNum('cl-ll-cov'),ld=clNum('cl-ld-net'),ldc=clNum('cl-ld-cov');
  var food=clNum('cl-food'),bev=clNum('cl-bev'),tob=clNum('cl-tob'),misc=clNum('cl-misc');
  var restNet=sum(rl,rd), restCov=sum(rlc,rdc), lounNet=sum(ll,ld), lounCov=sum(llc,ldc);
  var net=(restNet==null&&lounNet==null)?null:((restNet||0)+(lounNet||0));
  // The issue box only counts when the answer is Yes; a No never carries an old challenge along.
  // Start from what is already saved, so a part this form does not know is never lost.
  var shifts=Object.assign({}, (C.loadedRow&&C.loadedRow.shifts)||{});
  CL_SHIFTS.forEach(function(k){ var is=(C.issue||{})[k]; shifts[k]={feedback:clVal('cl-'+k+'-fb'), challenges:(is===false?'':clVal('cl-'+k+'-ch')), issue:(is===true||is===false)?is:null}; });
  var hostSave=clHostForSave(); if(hostSave) shifts.host=hostSave; else delete shifts.host;
  var guestSave=clGuestForSave(); if(guestSave) shifts.guest=guestSave; else delete shifts.guest;
  var comps=C.comps.filter(function(c){return c.table||c.guest||c.amount||c.reason||c.manager;}).map(function(c){var o={table:c.table,guest:c.guest||'',amount:(Number(c.amount)||0),reason:c.reason,manager:c.manager}; if(c.reason==='Other'&&c.note&&String(c.note).trim()) o.note=String(c.note).trim(); return o;});
  var good=C.good.filter(function(t){return t&&t.trim();}), bad=C.bad.filter(function(t){return t&&t.trim();});
  var crow={ service_date:ds,
    rest_lunch_net:rl, rest_lunch_covers:rlc, rest_dinner_net:rd, rest_dinner_covers:rdc,
    lounge_lunch_net:ll, lounge_lunch_covers:llc, lounge_dinner_net:ld, lounge_dinner_covers:ldc,
    food_net:food, bev_net:bev, tobacco_net:tob, other_net:misc, cc_tips:clNum('cl-cc'), cash_tips:clNum('cl-cash'),
    manager_am:clVal('cl-mgr-am')||null, manager_pm:clVal('cl-mgr-pm')||null,
    comps:comps, shifts:shifts, private_events:clVal('cl-events')||null,
    comments_good:good, comments_bad:bad, support:clVal('cl-support')||null,
    created_by:(state.userEmail||null), updated_at:new Date().toISOString() };
  // Guard: revenue entered without covers would silently inflate spend-per-cover
  // on the board's MTD averages (net ÷ understated covers). Require covers for
  // any daypart that has a net figure.
  var missingCovers=clNoCovers();
  if(missingCovers.length){
    document.getElementById('cl-sec-num').open=true;
    clMsg('Not saved. Add the guests for: '+missingCovers.join(', ')+'. Without them the average spend is wrong on the Revenue page.');
    return;
  }
  // Block blank emails: don't fire a closing-report email to the team when the
  // snapshot has no real content (mirrors the kitchen blank-submit guard).
  var clSendWho = null;
  if(andEmail){
    var anyShiftNote=['day','night','late'].some(function(k){ return (shifts[k].feedback||'').trim() || (shifts[k].challenges||'').trim(); });
    var hasAny = net!=null || (hostSave&&hostSave.cards.length) || clVal('cl-mgr-am') || clVal('cl-mgr-pm') || good.length || bad.length || comps.length || clVal('cl-events') || clVal('cl-support') || anyShiftNote || guestSave;
    if(!hasAny){ clMsg('Nothing to email yet: this report is empty.'); return; }
    // Tonight's reviews may have come in while the form was open: read them once more, and if a
    // bad one just appeared let the manager answer it before the email leaves.
    var badBefore=clReviewList(C.reviews&&C.reviews.row).filter(clIsBad).length;
    await clReviewsLoad(ds);
    if(clReviewList(C.reviews&&C.reviews.row).filter(clIsBad).length>badBefore){
      document.getElementById('cl-sec-fb').open=true;
      clMsg('Not sent yet. A bad review just came in: open Guest feedback, write what was done, then send.'); return;
    }
  }
  // Traceable: require a validated Employee ID to EMAIL the team OR to EDIT an
  // already-saved report, so changing a past report is never anonymous. A brand-
  // new plain Save (no saved row yet) stays frictionless.
  var clIsEdit = !!C.loadedRow, clActor = null;
  if((andEmail || clIsEdit) && typeof fohRequireStaffId === 'function'){
    clActor = await fohRequireStaffId(andEmail ? 'email the closing report to the team' : ('edit the saved closing report for '+ds), 'closing_report');
    if(!clActor) return;
    if(andEmail) clSendWho = clActor;
  }
  var btns=[document.getElementById('cl-save'),document.getElementById('cl-save-email')];
  function setBusy(t){ btns.forEach(function(b){ if(b){ b.disabled=!!t; } }); var se=document.getElementById('cl-save-email'); if(se) se.textContent=t?(andEmail?'Saving and sending…':'Saving…'):'Save and email'; }
  setBusy(true);
  var res=await sb.from('closing_reports').upsert(crow,{onConflict:'service_date'});
  if(res.error){ setBusy(false); clMsg('The report was NOT saved: '+res.error.message+'. Try again.'); return; }
  if(clIsEdit && clActor && typeof fohLogSend==='function') fohLogSend(clActor, 'closing_report_edit', ds);
  C.dirty=false; C.loadedRow = crow;   // once saved, further saves this session count as traced edits
  // ── Rollup into rev_daily (revenue fields only) ──
  var revRow={ service_date:ds,
    rest_lunch_net:rl, rest_lunch_covers:rlc, rest_dinner_net:rd, rest_dinner_covers:rdc,
    lounge_lunch_net:ll, lounge_lunch_covers:llc, lounge_dinner_net:ld, lounge_dinner_covers:ldc,
    rest_net:restNet, rest_covers_actual:restCov, lounge_net:lounNet, lounge_covers_actual:lounCov,
    food_net:food, bev_net:bev, tobacco_net:tob, other_net:misc, net_actual:net, updated_at:new Date().toISOString() };
  var res2=await sb.from('rev_daily').upsert(revRow,{onConflict:'service_date'});
  var R=revInit();
  // Only mirror into the local cache when the DB write actually succeeded —
  // otherwise the Revenue view would show numbers that aren't in the database,
  // leaving a silent hole in MTD that only surfaces on the next reload.
  if(!res2.error){
    var idx=R.daily.findIndex(function(x){return String(x.service_date).slice(0,10)===ds;});
    if(idx>=0) R.daily[idx]=Object.assign({},R.daily[idx],revRow); else R.daily.push(revRow);
  }
  if(res2.error){
    // Closing report itself saved (source of truth), but the revenue rollup did not —
    // so the EMAIL DOES NOT GO OUT. Leadership must never receive figures the app's own
    // Revenue page can't back up (16 Jul 2026: the email went out, rev_daily stayed empty,
    // and the gap only surfaced on the unfiled-nights banner the next day). Keep the form
    // open so the manager can just press the button again — nothing needs re-typing.
    setBusy(false);
clMsg('Your report is saved, nothing is lost. But it could not be added to the Revenue page, so '+(andEmail?'the email was NOT sent':'Revenue was NOT updated')+'. Press '+(andEmail?'Save and email':'Save')+' once more. (Detail: '+res2.error.message+')');
    return;
  }
  if(andEmail){
    var em=await clEmail(crow, ds);
    if(!em.ok){ setBusy(false); clMsg('The report is saved, but the email was NOT sent: '+em.msg+'. Press Save and email once more.'); return; }
    if(clSendWho && typeof fohLogSend==='function') fohLogSend(clSendWho, 'closing_report_send', ds);
  }
  setBusy(false);
  clClose();
  revInit().opsRecentLoaded=false;
  if(state.currentTab==='revenue'||state.currentTab==='operations') renderMain();
  if(typeof toast==='function') toast(andEmail?'Closing report saved and emailed to the team.':'Closing report saved, revenue updated.');
}

// Is a shift running at hh:mm? Sounds trivial and is not: 1209 of the last sixty
// days' shifts END BEFORE THEY START (14:00–00:00, 16:00–02:00), so a plain
// `start <= t < end` range test gets every single one of them wrong. An open-ended
// shift is treated as running from its start; a shift with no start claims nothing,
// because a guess here is written into an accountability record.
function clOnAt(x, hhmm){
  var s = x && x.start, e = x && x.end;
  if(!s) return false;
  s = String(s).slice(0,5);
  e = e ? String(e).slice(0,5) : null;
  if(!e) return hhmm >= s;
  return (e > s) ? (hhmm >= s && hhmm < e)      // ordinary same-day shift
                 : (hhmm >= s || hhmm < e);     // runs past midnight
}
