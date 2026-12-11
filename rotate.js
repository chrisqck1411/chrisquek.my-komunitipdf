/* KomunitiPDF — Rotate PDF tool. 100% client-side via pdf-lib (vendored). */

(function () {
  'use strict';

  var PDFLib = window.PDFLib;

  var drop = document.getElementById('drop');
  var fileInput = document.getElementById('fileInput');
  var fileRow = document.getElementById('fileRow');
  var angle = document.getElementById('angle');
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

  async function run() {
    if (busy || !state.doc) return;
    busy = true;
    goBtn.disabled = true;
    try {
      var delta = +angle.value;
      var pages = state.doc.getPages();
      setStatus('WORKING: rotating ' + pages.length + ' pages by ' + delta + '°…');
      pages.forEach(function (page) {
        var current = page.getRotation().angle || 0;
        page.setRotation(PDFLib.degrees((current + delta) % 360));
      });
      var bytes = await state.doc.save();
      var name = KPDF.downloadBlob(new Blob([bytes], { type: 'application/pdf' }),
        'komunitipdf-rotated-' + KPDF.stamp() + '.pdf');
      setStatus('ROTATE COMPLETE → ' + name + '. Saved to your downloads.', 'ok');
    } catch (err) {
      setStatus('ERROR: ' + (err && err.message ? err.message : 'rotate failed.'), 'err');
    }
    busy = false;
    update();
  }

  function update() {
    goBtn.disabled = busy || !state.doc;
  }

  goBtn.addEventListener('click', run);
  update();
})();
