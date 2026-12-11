/* KomunitiPDF — applies the theme before first paint (no flash).
   Follows the device setting until the visitor picks a theme, then
   remembers the choice in localStorage (key: kpdf-theme). Default: dark. */
(function () {
  'use strict';
  var saved = null;
  try { saved = localStorage.getItem('kpdf-theme'); } catch (e) { /* storage unavailable */ }
  var theme;
  if (saved === 'light' || saved === 'dark') {
    theme = saved;
  } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
    theme = 'light';
  } else {
    theme = 'dark';
  }
  document.documentElement.setAttribute('data-theme', theme);
})();
