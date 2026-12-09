// SiteGrade lead form. Paste <script src="https://YOUR-SCANNER/embed.js" async></script> where the form should appear.
(function () {
  var s = document.currentScript; if (!s) return;
  var origin = new URL(s.src).origin;
  var f = document.createElement('iframe');
  f.src = origin + '/widget'; f.title = 'Free SEO audit'; f.loading = 'lazy';
  f.style.cssText = 'width:100%;max-width:560px;border:0;display:block;height:260px';
  s.parentNode.insertBefore(f, s);
  window.addEventListener('message', function (e) {
    if (e.origin === origin && e.source === f.contentWindow && e.data && e.data.sgHeight) f.style.height = Math.min(1600, Number(e.data.sgHeight) || 260) + 'px';
  });
})();
