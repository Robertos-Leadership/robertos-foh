/* FOH Training calendar (30 Nov 2026) — the door. Alessandro Longhi's Send feedback idea (inbox b5d2fd17): each
   month's training calendar and the attendance of each training. The section itself is training-cal.html (Employee ID,
   or a manager's app login; everything that decides is in the `tcal` edge function). This file only opens it full
   screen from the "Training calendar" tile, next to SOPs & policies. Loaded after foh-core.js. */
(function(){
  var wrap = null;
  window.fohTcalOpen = function(){
    if(wrap){ wrap.remove(); wrap = null; }
    wrap = document.createElement('div');
    wrap.id = 'tcal-view';
    wrap.style.cssText = 'position:fixed;inset:0;z-index:9500;background:#2b0104;display:flex;flex-direction:column';
    wrap.innerHTML =
      '<div style="flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 14px;background:#6B1F2A;border-bottom:2px solid #C9A84C;color:#F8F4EC">'
      + '<div style="font-family:\'Playfair Display\',serif;font-size:15px">Training calendar</div>'
      + '<button id="tcal-close" style="background:none;border:1px solid #C9A84C;color:#C9A84C;font-size:12px;letter-spacing:.06em;padding:6px 12px;cursor:pointer">Close</button></div>'
      + '<iframe title="Training calendar" src="training-cal.html?embed=1&v=20261130tc" style="flex:1 1 auto;width:100%;border:0;background:#ede5d8"></iframe>';
    document.body.appendChild(wrap);
    document.getElementById('tcal-close').onclick = function(){ wrap.remove(); wrap = null; };
  };
})();
