/* FOH Staff incentives (7 Dec 2026, Alessandro) — the door. The section itself is incentives.html (Employee ID, or a
   manager's app login; everything else is decided in the `inc` edge function from the Simphony sales read every
   morning). This file only opens it full screen from its Home tile, the same way Learning opens. Loaded after foh-core.js. */
(function(){
  var wrap = null;
  window.fohIncentivesOpen = function(){
    if(wrap){ wrap.remove(); wrap = null; }
    wrap = document.createElement('div');
    wrap.id = 'incentives-view';
    wrap.style.cssText = 'position:fixed;inset:0;z-index:9500;background:#2b0104;display:flex;flex-direction:column';
    wrap.innerHTML =
      '<div style="flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 14px;background:#6B1F2A;border-bottom:2px solid #C9A84C;color:#F8F4EC">'
      + '<div style="font-family:\'Playfair Display\',serif;font-size:15px">Staff incentives</div>'
      + '<button id="incentives-close" style="background:none;border:1px solid #C9A84C;color:#C9A84C;font-size:12px;letter-spacing:.06em;padding:6px 12px;min-height:36px;cursor:pointer">Close</button></div>'
      + '<iframe title="Staff incentives" src="incentives.html?embed=1&v=20261218leads" style="flex:1 1 auto;width:100%;border:0;background:#F6F1EA"></iframe>';
    document.body.appendChild(wrap);
    document.getElementById('incentives-close').onclick = function(){ wrap.remove(); wrap = null; };
  };
})();
