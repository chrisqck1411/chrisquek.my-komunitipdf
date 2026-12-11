/* KomunitiPDF — Split & Extract tool. 100% client-side via pdf-lib (vendored).
   State lives in this tab's memory only; nothing is uploaded anywhere. */

(function () {
  'use strict';

  var PDFLib = window.PDFLib;

  var drop = document.getElementById('drop');
  var fileInput = document.getElementById('fileInput');
  var fileRow = document.getElementById('fileRow');
  var mode = document.getElementById('mode');
  var rangeOpt = document.getElementById('rangeOpt');
  var range = document.getElementById('range');
  var note = document.getElementById('note');
  var goBtn = document.getElementById('goBtn');
  var status = document.getElementById('status');

  var state = { file: null, doc: null };
  var busy = false;

  var WARN_BYTES = 50 * 1024 * 1024;
  var STOP_BYTES = 100 * 1024 * 1024;

  function setStatus(text, kind) {
    status.textContent = text || '';
    status.className = 'status' + (kind ? ' ' + kind : '');
  }

  /* ---- loading ---- */

  async function loadFile(file) {
    if (!PDFLib || !PDFLib.PDFDocument) {
      setStatus('ERROR: pdf-lib failed to load. Reload the page and try again.', 'err');
      return;
    }
    if (file.size > STOP_BYTES) {
      setStatus('REJECTED: ' + file.name + ' — above the 100 MB limit.', 'err');
      return;
    }
    setStatus('WORKING: reading ' + file.name + '…');
    try {
      var ok = await KPDF.isPdfFile(file);
      if (!ok) throw new Error('not a PDF file');
      var buf = await file.arrayBuffer();
      var doc = await PDFLib.PDFDocument.load(buf, { ignoreEncryption: false });
      state.file = file;
      state.doc = doc;
      KPDF.renderFileRow(fileRow, file, doc.getPageCount() + (doc.getPageCount() === 1 ? ' page' : ' pages'));
      note.textContent = file.name + ' · ' + KPDF.fmtSize(file.size) + ' · ' + doc.getPageCount() + ' pages';
      if (file.size > WARN_BYTES) {
        setStatus('WARNING: large file — operations may be slow on mobile browsers.', 'err');
      } else {
        setStatus('');
      }
      update();
    } catch (err) {
      state.file = null; state.doc = null;
      fileRow.textContent = '';
      note.textContent = 'no file loaded';
      update();
      setStatus('ERROR: ' + KPDF.readError(file.name, err).message, 'err');
    }
  }

  fileRow.addEventListener('kpdf:remove', function () {
    state.file = null; state.doc = null;
    fileRow.textContent = '';
    note.textContent = 'no file loaded';
    update();
    setStatus('');
  });

  KPDF.wireDrop(drop, fileInput, function (files) {
    if (files && files.length) loadFile(files[0]);
  });

  /* ---- range parsing ---- */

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

  /* ---- run ---- */

  async function run() {
    if (busy || !state.doc) return;
    var doc = state.doc;
    var total = doc.getPageCount();

    try {
      if (mode.value === 'extract') {
        var pages1based;
        try {
          pages1based = parseRanges(range.value, total);
        } catch (err) {
          setStatus('ERROR: ' + err.message, 'err');
          return;
        }
        busy = true; goBtn.disabled = true;
        setStatus('WORKING: extracting ' + pages1based.length + ' of ' + total + ' pages…');

        var out = await PDFLib.PDFDocument.create();
        var indices = pages1based.map(function (p) { return p - 1; });
        var copied = await out.copyPages(doc, indices);
        copied.forEach(function (page) { out.addPage(page); });
        var bytes = await out.save();
        var name = KPDF.downloadBlob(new Blob([bytes], { type: 'application/pdf' }),
          'komunitipdf-extract-' + KPDF.stamp() + '.pdf');
        setStatus('EXTRACT COMPLETE → ' + name + ' (' + pages1based.length + ' pages). Saved to your downloads.', 'ok');
      } else {
        busy = true; goBtn.disabled = true;
        setStatus('WORKING: splitting ' + total + ' pages…');
        for (var i = 0; i < total; i++) {
          var docOut = await PDFLib.PDFDocument.create();
          var copiedOne = await docOut.copyPages(doc, [i]);
          docOut.addPage(copiedOne[0]);
          var pageBytes = await docOut.save();
          var p2 = (i + 1 < 10 ? '0' : '') + (i + 1);
          KPDF.downloadBlob(new Blob([pageBytes], { type: 'application/pdf' }),
            'komunitipdf-split-p' + p2 + '.pdf');
          await KPDF.wait(350);
        }
        setStatus('SPLIT COMPLETE → ' + total + ' files. Allow multiple downloads if your browser asks.', 'ok');
      }
    } catch (err) {
      setStatus('ERROR: ' + (err && err.message ? err.message : 'split failed.'), 'err');
    }
    busy = false;
    update();
  }

  function update() {
    rangeOpt.style.display = mode.value === 'extract' ? '' : 'none';
    goBtn.disabled = busy || !state.doc;
  }

  mode.addEventListener('change', update);
  goBtn.addEventListener('click', run);
  update();
})();
