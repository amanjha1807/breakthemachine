// Applied before the page paints, so there is no flash of the wrong theme.
(function () {
  var t = localStorage.getItem('btm.theme');
  if (!t) t = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', t);
})();
