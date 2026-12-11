/* KomunitiPDF — Watermark tool. 100% client-side via pdf-lib (vendored). */

(function () {
  'use strict';

  var PDFLib = window.PDFLib;

  var drop = document.getElementById('drop');
  var fileInput = document.getElementById('fileInput');
  var fileRow = document.getElementById('fileRow');
  var text = document.getElementById('text');
  var style = document.getElementById('style');
  var size = document.getElementById('size');
  var opacity = document.getElementById('opacity');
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
    var doc = state.doc;

    var stampText = (text.value || '').trim();
    if (!stampText) {
      setStatus('ERROR: enter some watermark text.', 'err');
      return;
    }
    var fontSize = Math.round(+size.value);
    if (!fontSize || fontSize < 8 || fontSize > 120) {
      setStatus('ERROR: font size must be between 8 and 120.', 'err');
      return;
    }
    var op = +opacity.value;
    if (isNaN(op) || op < 5 || op > 100) {
      setStatus('ERROR: opacity must be between 5 and 100.', 'err');
      return;
    }
    op = op / 100;

    busy = true;
    goBtn.disabled = true;
    try {
      var font = await doc.embedFont(PDFLib.StandardFonts.HelveticaBold);
      var pages = doc.getPages();
      var textWidth = font.widthOfTextAtSize(stampText, fontSize);
      setStatus('WORKING: stamping ' + pages.length + ' pages…');

      pages.forEach(function (page) {
        var size2 = page.getSize();
        var w = size2.width, h = size2.height;
        var rot = ((page.getRotation().angle || 0) % 360 + 360) % 360;
        var angle = (style.value === 'diagonal' ? 45 : 0) + rot;
        page.drawText(stampText, {
          x: (w - textWidth) / 2,
          y: h / 2 - fontSize / 2,
          size: fontSize,
          font: font,
          color: PDFLib.rgb(0.45, 0.45, 0.5),
          opacity: op,
          rotate: PDFLib.degrees(angle)
        });
      });

      var bytes = await doc.save();
      var name = KPDF.downloadBlob(new Blob([bytes], { type: 'application/pdf' }),
        'komunitipdf-watermarked-' + KPDF.stamp() + '.pdf');
      setStatus('WATERMARK COMPLETE → ' + name + '. Saved to your downloads.', 'ok');
    } catch (err) {
      setStatus('ERROR: ' + (err && err.message ? err.message : 'watermark failed.'), 'err');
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
