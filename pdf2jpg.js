/* KomunitiPDF — PDF → JPG tool. 100% client-side via pdf.js (Apache-2.0)
   and JSZip (MIT), both vendored. Rendering happens on a canvas in this tab;
   nothing is uploaded anywhere. */

(function () {
  'use strict';

  var pdfjsLib = window.pdfjsLib;
  if (pdfjsLib && pdfjsLib.GlobalWorkerOptions) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'pdf.worker.min.js';
  }

  var JSZipCtor = window.JSZip;

  var drop = document.getElementById('drop');
  var fileInput = document.getElementById('fileInput');
  var fileRow = document.getElementById('fileRow');
  var format = document.getElementById('format');
  var scale = document.getElementById('scale');
  var pages = document.getElementById('pages');
  var rangeOpt = document.getElementById('rangeOpt');
  var range = document.getElementById('range');
  var note = document.getElementById('note');
  var goBtn = document.getElementById('goBtn');
  var status = document.getElementById('status');

  var state = { file: null, numPages: 0 };
  var busy = false;

  var WARN_BYTES = 50 * 1024 * 1024;
  var STOP_BYTES = 100 * 1024 * 1024;

  function setStatus(text, kind) {
    status.textContent = text || '';
    status.className = 'status' + (kind ? ' ' + kind : '');
  }

  function guardLibs() {
    if (!pdfjsLib || !pdfjsLib.getDocument) {
      setStatus('ERROR: pdf.js failed to load. Reload the page and try again.', 'err');
      return false;
    }
    if (!JSZipCtor) {
      setStatus('ERROR: JSZip failed to load. Reload the page and try again.', 'err');
      return false;
    }
    return true;
  }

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
        setStatus('WARNING: large file — rendering may be slow on mobile browsers.', 'err');
      } else {
        setStatus('');
      }
      update();
    } catch (err) {
      clear();
      setStatus('ERROR: ' + loadErrorMessage(file.name, err), 'err');
    }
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

  KPDF.wireDrop(drop, fileInput, function (files) {
    if (files && files.length) loadFile(files[0]);
  });

  function update() {
    rangeOpt.hidden = pages.value !== 'range';
    goBtn.disabled = busy || !state.file;
  }

  pages.addEventListener('change', update);

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  async function run() {
    if (busy || !state.file || !guardLibs()) return;
    var file = state.file;

    var pageList1based;
    if (pages.value === 'range') {
      try {
        pageList1based = KPDF.parseRanges(range.value, state.numPages);
      } catch (err) {
        setStatus('ERROR: ' + err.message, 'err');
        return;
      }
    } else {
      pageList1based = [];
      for (var i = 1; i <= state.numPages; i++) pageList1based.push(i);
    }

    var s = +scale.value;
    var isJpg = format.value === 'jpg';
    var mime = isJpg ? 'image/jpeg' : 'image/png';
    var ext = isJpg ? '.jpg' : '.png';

    busy = true;
    goBtn.disabled = true;

    var zip = new JSZipCtor();
    var canvas = document.createElement('canvas');
    var ctx = canvas.getContext('2d');

    try {
      var buf = await file.arrayBuffer();
      var pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;

      for (var j = 0; j < pageList1based.length; j++) {
        var pageNum = pageList1based[j];
        setStatus('WORKING: rendering page ' + (j + 1) + ' of ' + pageList1based.length +
          ' at ' + s + '×…');

        var page = await pdf.getPage(pageNum);
        var viewport = page.getViewport({ scale: s });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        await page.render({ canvasContext: ctx, viewport: viewport }).promise;
        page.cleanup();

        var blob = await new Promise(function (resolve) {
          canvas.toBlob(resolve, mime, isJpg ? 0.92 : undefined);
        });
        if (!blob) throw new Error('canvas export failed on page ' + pageNum + '.');
        zip.file('page-' + pad2(pageNum) + ext, blob);
      }

      setStatus('WORKING: packing zip…');
      var zipBlob = await zip.generateAsync({ type: 'blob' });
      var name = KPDF.downloadBlob(zipBlob, 'komunitipdf-pdf2jpg-' + KPDF.stamp() + '.zip');
      setStatus('CONVERT COMPLETE → ' + name + ' (' + pageList1based.length +
        (pageList1based.length === 1 ? ' image' : ' images') + '). Saved to your downloads.', 'ok');
    } catch (err) {
      setStatus('ERROR: ' + (err && err.message ? err.message : 'conversion failed.'), 'err');
    }

    canvas.width = 0;
    canvas.height = 0;
    busy = false;
    update();
  }

  goBtn.addEventListener('click', run);
  update();
})();
