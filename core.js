/* KomunitiPDF — shared page behaviour: theme toggle (persisted in localStorage). */
(function () {
  'use strict';

  var KEY = 'kpdf-theme';
  var META_COLORS = { dark: '#06070D', light: '#F1F0F7' };

  function current() {
    return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  }

  function apply(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', META_COLORS[theme]);
    var btn = document.getElementById('themeBtn');
    if (btn) btn.textContent = 'THEME: ' + theme.toUpperCase();
  }

  document.addEventListener('DOMContentLoaded', function () {
    apply(current());
    var btn = document.getElementById('themeBtn');
    if (!btn) return;
    btn.addEventListener('click', function () {
      var next = current() === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(KEY, next); } catch (e) { /* storage unavailable */ }
      apply(next);
    });
  });
})();
