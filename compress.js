/* KomunitiPDF — Compress PDF tool. 100% client-side.
   Honest raster-mode: each page is rendered by pdf.js at the chosen
   resolution, encoded as JPEG at the chosen quality, and rebuilt by
   pdf-lib as a new PDF of full-page images at the original page size.
   The tool compares old vs new size and reports the truth either way. */

(function () {
  'use strict';

  var pdfjsLib = window.pdfjsLib;
  if (pdfjsLib && pdfjsLib.GlobalWorkerOptions) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'pdf.worker.min.js';
  }
  var PDFLibCtor = window.PDFLib;

  var drop = document.getElementById('drop');
  var fileInput = document.getElementById('fileInput');
  var fileRow = document.getElementById('fileRow');
  var level = document.getElementById('level');
  var note = document.getElementById('note');
  var goBtn = document.getElementById('goBtn');
  var status = document.getElementById('status');

  var state = { file: null, numPages: 0 };
  var busy = false;

  var WARN_BYTES = 50 * 1024 * 1024;
  var STOP_BYTES = 100 * 1024 * 1024;

  /* level → render scale + JPEG quality */
  var LEVELS = {
    strong: { scale: 1.0, quality: 0.5 },
    balanced: { scale: 1.5, quality: 0.7 },
    gentle: { scale: 2.0, quality: 0.85 }
  };

  function setStatus(text, kind) {
    status.textContent = text || '';
    status.className = 'status' + (kind ? ' ' + kind : '');
  }

  function guardLibs() {
    if (!pdfjsLib || !pdfjsLib.getDocument) {
      setStatus('ERROR: pdf.js failed to load. Reload the page and try again.', 'err');
      return false;
    }
    if (!PDFLibCtor) {
      setStatus('ERROR: pdf-lib failed to load. Reload the page and try again.', 'err');
      return false;
    }
    return true;
  }

  function loadErrorMessage(name, err) {
    var msg = String(err && err.message || err);
    if (err && (err.name === 'PasswordException' || /password/i.test(msg))) {
      return '"' + name + '" is password-protected. Password-protected PDFs are not supported.';
    }
    return 'Could not read "' + name + '": ' + msg;
  }

  function clear() {
    state.file = null;
    state.numPages = 0;
    fileRow.textContent = '';
    note.textContent = 'no file loaded';
    update();
  }

  fileRow.addEventListener('kpdf:remove', function () {
    clear();
    setStatus('');
  });

  async function loadFile(file) {
    if (!guardLibs()) return;
    if (file.size > STOP_BYTES) {
      setStatus('REJECTED: ' + file.name + ' — above the 100 MB limit.', 'err');
      return;
    }
    setStatus('WORKING: reading ' + file.name + '…');
    try {
      var ok = await KPDF.isPdfFile(file);
      if (!ok) throw new Error('not a PDF file');
      var buf = await file.arrayBuffer();
      var pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
      state.file = file;
      state.numPages = pdf.numPages;
      KPDF.renderFileRow(fileRow, file, pdf.numPages + (pdf.numPages === 1 ? ' page' : ' pages'));
      note.textContent = file.name + ' · ' + KPDF.fmtSize(file.size) + ' · ' + pdf.numPages + ' pages';
      if (file.size > WARN_BYTES) {
        setStatus('WARNING: large file — this may take a while on mobile browsers.', 'err');
      } else {
        setStatus('');
      }
      update();
    } catch (err) {
      clear();
      setStatus('ERROR: ' + loadErrorMessage(file.name, err), 'err');
    }
  }

  KPDF.wireDrop(drop, fileInput, function (files) {
    if (files && files.length) loadFile(files[0]);
  });

  function update() {
    goBtn.disabled = busy || !state.file;
  }

  async function run() {
    if (busy || !state.file || !guardLibs()) return;
    var file = state.file;
    var cfg = LEVELS[level.value] || LEVELS.balanced;

    busy = true;
    goBtn.disabled = true;

    var canvas = document.createElement('canvas');
    var ctx = canvas.getContext('2d');

    try {
      var buf = await file.arrayBuffer();
      var pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
      var out = await PDFLibCtor.PDFDocument.create();

      for (var i = 1; i <= pdf.numPages; i++) {
        setStatus('WORKING: converting page ' + i + ' of ' + pdf.numPages + '…');
        var page = await pdf.getPage(i);
        var viewport = page.getViewport({ scale: cfg.scale });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        await page.render({ canvasContext: ctx, viewport: viewport }).promise;
        page.cleanup();

        var jpg = await new Promise(function (resolve, reject) {
          canvas.toBlob(function (b) { b ? resolve(b) : reject(new Error('JPEG encode failed on page ' + i + '.')); },
            'image/jpeg', cfg.quality);
        });
        var jpgBytes = new Uint8Array(await jpg.arrayBuffer());

        /* rebuild the page at its original size (visual, rotation applied) */
        var base = page.getViewport({ scale: 1 });
        var newPage = out.addPage([base.width, base.height]);
        var img = await out.embedJpg(jpgBytes);
        newPage.drawImage(img, { x: 0, y: 0, width: base.width, height: base.height });
      }

      canvas.width = 0;
      canvas.height = 0;

      setStatus('WORKING: saving…');
      var saved = await out.save();
      var blob = new Blob([saved], { type: 'application/pdf' });

      var oldSize = file.size, newSize = blob.size;
      var pct = Math.round((1 - newSize / oldSize) * 100);
      if (newSize < oldSize) {
        var name = KPDF.downloadBlob(blob, 'komunitipdf-compressed-' + KPDF.stamp() + '.pdf');
        setStatus('COMPRESS COMPLETE → ' + name + '. ' + KPDF.fmtSize(oldSize) + ' → ' +
          KPDF.fmtSize(newSize) + ' (−' + pct + '%). Saved to your downloads.', 'ok');
      } else {
        var name2 = KPDF.downloadBlob(blob, 'komunitipdf-compressed-' + KPDF.stamp() + '.pdf');
        setStatus('HONEST RESULT: this document did not shrink — ' + KPDF.fmtSize(oldSize) + ' → ' +
          KPDF.fmtSize(newSize) + ' (' + (newSize === oldSize ? 'same size' : '+' + Math.abs(pct) + '%') +
          '). It was already well compressed. File saved anyway; you decide which to keep.', 'err');
      }
    } catch (err) {
      setStatus('ERROR: ' + (err && err.message ? err.message : 'compression failed.'), 'err');
    }
    busy = false;
    update();
  }

  goBtn.addEventListener('click', run);
  update();
})();
