/* KomunitiPDF — shared page behaviour: theme toggle (persisted in localStorage)
   plus KPDF helpers reused by every tool page (drop zone, sizes, downloads). */
(function () {
  'use strict';

  /* ---- theme ---- */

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

  /* ---- shared helpers for tool pages ---- */

  function fmtSize(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(0) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  }

  function stamp() {
    var d = new Date();
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes());
  }

  function wait(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  /* %PDF- magic must appear near the start of the file. */
  function isPdfFile(file) {
    return file.slice(0, 1024).arrayBuffer().then(function (buf) {
      var b = new Uint8Array(buf);
      for (var i = 0; i + 4 < b.length; i++) {
        if (b[i] === 0x25 && b[i + 1] === 0x50 && b[i + 2] === 0x44 && b[i + 3] === 0x46) return true; // %PDF
      }
      return false;
    });
  }

  /* JPEG magic: FF D8 FF. */
  function isJpegFile(file) {
    return file.slice(0, 3).arrayBuffer().then(function (buf) {
      var b = new Uint8Array(buf);
      return b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF;
    });
  }

  /* Wire a drop zone + hidden file input to an onFiles callback. */
  function wireDrop(zone, input, onFiles) {
    zone.addEventListener('click', function () { input.click(); });
    zone.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); }
    });
    input.addEventListener('change', function () {
      onFiles(input.files);
      input.value = '';
    });
    ['dragenter', 'dragover'].forEach(function (ev) {
      zone.addEventListener(ev, function (e) { e.preventDefault(); zone.classList.add('drag'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      zone.addEventListener(ev, function (e) { e.preventDefault(); zone.classList.remove('drag'); });
    });
    zone.addEventListener('drop', function (e) {
      if (e.dataTransfer && e.dataTransfer.files) onFiles(e.dataTransfer.files);
    });
  }

  function downloadBlob(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
    return name;
  }

  /* Friendly error for pdf-lib load failures. */
  function readError(name, err) {
    if (err && (err.name === 'EncryptedPDFError' || /encrypt/i.test(String(err && err.message)))) {
      return new Error('"' + name + '" is password-protected. Password-protected PDFs are not supported.');
    }
    return new Error('Could not read "' + name + '": ' + (err && err.message ? err.message : 'unknown error'));
  }

  /* Minimal file row for single-file tool pages. */
  function renderFileRow(container, file, extraText) {
    container.textContent = '';
    var row = document.createElement('div');
    row.className = 'file';

    var num = document.createElement('span');
    num.className = 'idx';
    num.textContent = '01';

    var icon = document.createElement('span');
    icon.setAttribute('data-icon', 'file');
    icon.className = 'idx';

    var name = document.createElement('span');
    name.className = 'n';
    name.textContent = file.name;
    name.title = file.name;

    var size = document.createElement('span');
    size.className = 's';
    size.textContent = fmtSize(file.size) + (extraText ? ' · ' + extraText : '');

    var rm = document.createElement('button');
    rm.type = 'button';
    rm.textContent = '✕';
    rm.setAttribute('aria-label', 'Remove file');
    rm.addEventListener('click', function () { container.dispatchEvent(new Event('kpdf:remove')); });

    row.appendChild(num);
    row.appendChild(icon);
    row.appendChild(name);
    row.appendChild(size);
    row.appendChild(rm);
    container.appendChild(row);
    if (window.kpdfDrawIcons) kpdfDrawIcons(container);
  }

  /* Parse "1-3, 7, 10-12" into a sorted, unique, 1-based page list. */
  function parseRanges(str, max) {
    var out = [];
    String(str || '').split(',').forEach(function (part) {
      part = part.trim();
      if (!part) return;
      var m = part.match(/^(\d+)\s*-\s*(\d+)$/);
      if (m) {
        var a = +m[1], b = +m[2];
        if (a > b) { var t = a; a = b; b = t; }
        for (var i = a; i <= b; i++) out.push(i);
      } else if (/^\d+$/.test(part)) {
        out.push(+part);
      } else {
        throw new Error('Cannot understand "' + part + '" in the page range.');
      }
    });
    if (!out.length) throw new Error('Enter at least one page number, e.g. 1-3, 7.');
    var uniq = out.filter(function (v, i) { return out.indexOf(v) === i; }).sort(function (a, b) { return a - b; });
    var bad = uniq.filter(function (v) { return v < 1 || v > max; });
    if (bad.length) throw new Error('Page ' + bad[0] + ' is out of range (1–' + max + ').');
    return uniq;
  }

  /* Render one PDF page into a canvas, fitted to cssWidth CSS pixels, crisp
     on high-DPI screens. Requires pdf.js (window.pdfjsLib) on the page.
     Resolves { viewport, dpr } — canvas device px = CSS px * dpr, and
     viewport.convertToPdfPoint(canvasX, canvasY) maps back to PDF points. */
  function renderPdfPage(pdf, pageNum, canvas, cssWidth) {
    var dpr = window.devicePixelRatio || 1;
    return pdf.getPage(pageNum).then(function (page) {
      var base = page.getViewport({ scale: 1 });
      var cssScale = cssWidth / base.width;
      var viewport = page.getViewport({ scale: cssScale * dpr });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.style.width = '100%';
      return page.render({ canvasContext: canvas.getContext('2d'), viewport: viewport }).promise.then(function () {
        page.cleanup();
        return { viewport: viewport, dpr: dpr, cssWidth: cssWidth };
      });
    });
  }

  window.KPDF = {
    fmtSize: fmtSize,
    stamp: stamp,
    wait: wait,
    isPdfFile: isPdfFile,
    isJpegFile: isJpegFile,
    wireDrop: wireDrop,
    downloadBlob: downloadBlob,
    readError: readError,
    renderFileRow: renderFileRow,
    parseRanges: parseRanges,
    renderPdfPage: renderPdfPage
  };
})();
