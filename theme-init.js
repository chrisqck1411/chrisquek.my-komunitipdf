/* KomunitiPDF — applies the theme before first paint (no flash).
   Light is the default. If the visitor picks a theme with the toggle,
   the choice is remembered in localStorage (key: kpdf-theme). */
(function () {
  'use strict';
  var saved = null;
  try { saved = localStorage.getItem('kpdf-theme'); } catch (e) { /* storage unavailable */ }
  var theme = (saved === 'light' || saved === 'dark') ? saved : 'light';
  document.documentElement.setAttribute('data-theme', theme);
})();
