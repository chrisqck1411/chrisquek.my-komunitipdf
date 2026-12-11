/* KomunitiPDF — Page Numbers tool. 100% client-side via pdf-lib (vendored). */

(function () {
  'use strict';

  var PDFLib = window.PDFLib;

  var drop = document.getElementById('drop');
  var fileInput = document.getElementById('fileInput');
  var fileRow = document.getElementById('fileRow');
  var position = document.getElementById('position');
  var format = document.getElementById('format');
  var size = document.getElementById('size');
  var margin = document.getElementById('margin');
  var skipFirst = document.getElementById('skipFirst');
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

  function labelText(fmt, n, total) {
    switch (fmt) {
      case 'ofn': return n + ' / ' + total;
      case 'page': return 'Page ' + n;
      case 'pageofn': return 'Page ' + n + ' of ' + total;
      default: return String(n);
    }
  }

  async function run() {
    if (busy || !state.doc) return;
    var doc = state.doc;

    var fontSize = Math.round(+size.value);
    if (!fontSize || fontSize < 6 || fontSize > 36) {
      setStatus('ERROR: font size must be between 6 and 36.', 'err');
      return;
    }
    var m = Math.round(+margin.value);
    if (isNaN(m) || m < 0 || m > 100) {
      setStatus('ERROR: margin must be between 0 and 100.', 'err');
      return;
    }

    busy = true;
    goBtn.disabled = true;
    try {
      var font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
      var pages = doc.getPages();
      var total = pages.length;
      var skip = skipFirst.value === 'yes' && total > 1;
      setStatus('WORKING: numbering ' + (skip ? total - 1 : total) + ' of ' + total + ' pages…');

      pages.forEach(function (page, i) {
        if (skip && i === 0) return;
        var text = labelText(format.value, i + 1, total);
        var textWidth = font.widthOfTextAtSize(text, fontSize);
        var size2 = page.getSize();
        var w = size2.width, h = size2.height;
        var rot = ((page.getRotation().angle || 0) % 360 + 360) % 360;
        var draw = {
          size: fontSize,
          font: font,
          color: PDFLib.rgb(0.35, 0.36, 0.42),
          rotate: PDFLib.degrees(rot)
        };
        var pos = position.value;
        var x, y;
        if (rot === 0) {
          x = pos.indexOf('center') >= 0 ? (w - textWidth) / 2 : w - m - textWidth;
          y = pos.indexOf('bottom') >= 0 ? m : h - m - fontSize;
        } else {
          /* Rotated page: keep the number aligned with the page content,
             anchored near the page's origin corner. */
          x = pos.indexOf('center') >= 0 ? (w - textWidth) / 2 : m;
          y = pos.indexOf('bottom') >= 0 ? m : h - m - fontSize;
        }
        draw.x = x;
        draw.y = y;
        page.drawText(text, draw);
      });

      var bytes = await doc.save();
      var name = KPDF.downloadBlob(new Blob([bytes], { type: 'application/pdf' }),
        'komunitipdf-numbered-' + KPDF.stamp() + '.pdf');
      setStatus('NUMBERING COMPLETE → ' + name + '. Saved to your downloads.', 'ok');
    } catch (err) {
      setStatus('ERROR: ' + (err && err.message ? err.message : 'numbering failed.'), 'err');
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
