/* KomunitiPDF — Sign PDF tool. 100% client-side.
   Phase 1: draw signature on a canvas (finger/stylus, pointer events).
   Phase 2: pdf.js renders the chosen page; tap to place, drag to move,
   slider to resize the signature overlay.
   Phase 3: pdf-lib embeds the trimmed signature PNG at the exact spot
   via viewport.convertToPdfPoint (rotation-safe mapping). */

(function () {
  'use strict';

  var pdfjsLib = window.pdfjsLib;
  if (pdfjsLib && pdfjsLib.GlobalWorkerOptions) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'pdf.worker.min.js';
  }
  var PDFLibCtor = window.PDFLib;

  /* ---- DOM ---- */
  var pad = document.getElementById('pad');
  var padNote = document.getElementById('padNote');
  var clearBtn = document.getElementById('clearBtn');
  var drop = document.getElementById('drop');
  var fileInput = document.getElementById('fileInput');
  var fileRow = document.getElementById('fileRow');
  var prevBtn = document.getElementById('prevBtn');
  var nextBtn = document.getElementById('nextBtn');
  var pgInfo = document.getElementById('pgInfo');
  var viewer = document.getElementById('viewer');
  var pageCanvas = document.getElementById('pageCanvas');
  var sigOv = document.getElementById('sigOv');
  var size = document.getElementById('size');
  var note = document.getElementById('note');
  var goBtn = document.getElementById('goBtn');
  var status = document.getElementById('status');

  var WARN_BYTES = 50 * 1024 * 1024;
  var STOP_BYTES = 100 * 1024 * 1024;

  /* ---- state ---- */
  var sig = null;          /* { blob, aspect, url } */
  var strokes = [];        /* pad redraw data */
  var doc = null;          /* { file, pdf, numPages, cur } */
  var view = null;         /* { viewport, dpr, cssWidth } from last render */
  var placed = false;      /* signature placed on current page? */
  var busy = false;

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

  /* ================= signature pad ================= */

  var pctx = pad.getContext('2d');
  var padW = 0, padH = 0, padDpr = 1;

  function sizePad() {
    var rect = pad.getBoundingClientRect();
    padDpr = window.devicePixelRatio || 1;
    var prevW = padW;
    padW = Math.max(1, Math.round(rect.width));
    padH = Math.round(rect.height || 220);
    pad.width = padW * padDpr;
    pad.height = padH * padDpr;
    pctx = pad.getContext('2d');
    redrawPad(prevW > 0 ? padW / prevW : 1);
  }

  function redrawPad(xScale) {
    pctx.clearRect(0, 0, pad.width, pad.height);
    pctx.lineWidth = 2.6 * padDpr;
    pctx.lineCap = 'round';
    pctx.lineJoin = 'round';
    pctx.strokeStyle = '#101018';
    strokes.forEach(function (s) {
      if (s.length < 2) return;
      pctx.beginPath();
      pctx.moveTo(s[0][0] * xScale * padDpr, s[0][1] * padDpr);
      for (var i = 1; i < s.length; i++) {
        pctx.lineTo(s[i][0] * xScale * padDpr, s[i][1] * padDpr);
      }
      pctx.stroke();
    });
  }

  var drawing = false, cur = null;

  function padPoint(e) {
    var r = pad.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  pad.addEventListener('pointerdown', function (e) {
    if (e.button !== undefined && e.button !== 0) return;
    drawing = true;
    try { pad.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    cur = [padPoint(e)];
    strokes.push(cur);
    setStatus('');
  });
  pad.addEventListener('pointermove', function (e) {
    if (!drawing) return;
    var p = padPoint(e);
    var last = cur[cur.length - 1];
    if (Math.abs(p[0] - last[0]) + Math.abs(p[1] - last[1]) < 2) return;
    cur.push(p);
    pctx.lineWidth = 2.6 * padDpr;
    pctx.lineCap = 'round';
    pctx.lineJoin = 'round';
    pctx.strokeStyle = '#101018';
    pctx.beginPath();
    pctx.moveTo(last[0] * padDpr, last[1] * padDpr);
    pctx.lineTo(p[0] * padDpr, p[1] * padDpr);
    pctx.stroke();
  });
  function endStroke() {
    if (!drawing) return;
    drawing = false;
    exportSignature();
  }
  pad.addEventListener('pointerup', endStroke);
  pad.addEventListener('pointercancel', endStroke);

  clearBtn.addEventListener('click', function () {
    strokes = [];
    if (sig) { URL.revokeObjectURL(sig.url); }
    sig = null;
    placed = false;
    sigOv.hidden = true;
    redrawPad(1);
    padNote.textContent = 'sign here with your finger or stylus — like a courier app';
    update();
  });

  /* Scan the pad pixels, crop to the ink, export a transparent PNG. */
  function exportSignature() {
    var w = pad.width, h = pad.height;
    var data = pctx.getImageData(0, 0, w, h).data;
    var minX = w, minY = h, maxX = -1, maxY = -1;
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3] > 12) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) { /* blank pad */ sig = null; update(); return; }
    var padPx = Math.round(6 * padDpr);
    minX = Math.max(0, minX - padPx); minY = Math.max(0, minY - padPx);
    maxX = Math.min(w - 1, maxX + padPx); maxY = Math.min(h - 1, maxY + padPx);
    var cw = maxX - minX + 1, ch = maxY - minY + 1;
    var out = document.createElement('canvas');
    out.width = cw; out.height = ch;
    out.getContext('2d').drawImage(pad, minX, minY, cw, ch, 0, 0, cw, ch);
    out.toBlob(function (blob) {
      if (sig) URL.revokeObjectURL(sig.url);
      sig = { blob: blob, aspect: cw / ch, url: URL.createObjectURL(blob) };
      sigOv.src = sig.url;
      padNote.textContent = 'signature ready — tap the page preview to place it';
      update();
    }, 'image/png');
  }

  /* ================= document load ================= */

  function loadErrorMessage(name, err) {
    var msg = String(err && err.message || err);
    if (err && (err.name === 'PasswordException' || /password/i.test(msg))) {
      return '"' + name + '" is password-protected. Password-protected PDFs are not supported.';
    }
    return 'Could not read "' + name + '": ' + msg;
  }

  function clearDoc() {
    doc = null; view = null; placed = false;
    sigOv.hidden = true;
    viewer.hidden = true;
    fileRow.textContent = '';
    pgInfo.textContent = 'no document';
    update();
  }

  fileRow.addEventListener('kpdf:remove', function () {
    clearDoc();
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
      doc = { file: file, pdf: pdf, numPages: pdf.numPages, cur: 1 };
      KPDF.renderFileRow(fileRow, file, pdf.numPages + (pdf.numPages === 1 ? ' page' : ' pages'));
      viewer.hidden = false;
      await showPage(1);
      if (file.size > WARN_BYTES) {
        setStatus('WARNING: large file — pages may render slowly on mobile browsers.', 'err');
      } else {
        setStatus('');
      }
    } catch (err) {
      clearDoc();
      setStatus('ERROR: ' + loadErrorMessage(file.name, err), 'err');
    }
  }

  KPDF.wireDrop(drop, fileInput, function (files) {
    if (files && files.length) loadFile(files[0]);
  });

  /* ================= page viewer + placement ================= */

  async function showPage(n) {
    if (!doc) return;
    doc.cur = n;
    placed = false;
    sigOv.hidden = true;
    pgInfo.textContent = 'PAGE ' + n + ' / ' + doc.numPages;
    prevBtn.disabled = n <= 1;
    nextBtn.disabled = n >= doc.numPages;
    var cssWidth = Math.min(viewer.clientWidth || 640, 700);
    setStatus('WORKING: rendering page ' + n + '…');
    view = await KPDF.renderPdfPage(doc.pdf, n, pageCanvas, cssWidth);
    setStatus('');
    update();
  }

  prevBtn.addEventListener('click', function () { if (doc && doc.cur > 1) showPage(doc.cur - 1); });
  nextBtn.addEventListener('click', function () { if (doc && doc.cur < doc.numPages) showPage(doc.cur + 1); });

  /* place: tap on the page puts the signature centred at that point */
  pageCanvas.addEventListener('pointerdown', function (e) {
    if (!sig || !view) return;
    var r = pageCanvas.getBoundingClientRect();
    var cssW = r.width, cssH = r.height;
    var ovW = cssW * (+size.value / 100);
    var ovH = ovW / sig.aspect;
    var x = e.clientX - r.left - ovW / 2;
    var y = e.clientY - r.top - ovH / 2;
    x = Math.max(0, Math.min(x, cssW - ovW));
    y = Math.max(0, Math.min(y, cssH - ovH));
    sigOv.style.width = ovW + 'px';
    sigOv.style.left = x + 'px';
    sigOv.style.top = y + 'px';
    sigOv.hidden = false;
    placed = true;
    update();
  });

  /* drag the placed signature */
  var drag = null;
  sigOv.addEventListener('pointerdown', function (e) {
    if (sigOv.hidden) return;
    e.stopPropagation();
    try { sigOv.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    var r = sigOv.getBoundingClientRect();
    drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
  });
  sigOv.addEventListener('pointermove', function (e) {
    if (!drag) return;
    var pr = pageCanvas.getBoundingClientRect();
    var ovW = sigOv.offsetWidth, ovH = sigOv.offsetHeight;
    var x = Math.max(0, Math.min(e.clientX - drag.dx - pr.left, pr.width - ovW));
    var y = Math.max(0, Math.min(e.clientY - drag.dy - pr.top, pr.height - ovH));
    sigOv.style.left = x + 'px';
    sigOv.style.top = y + 'px';
  });
  function endDrag() { drag = null; }
  sigOv.addEventListener('pointerup', endDrag);
  sigOv.addEventListener('pointercancel', endDrag);

  /* resize: keep the top-left anchored */
  size.addEventListener('input', function () {
    if (!sig || !view || sigOv.hidden) return;
    var cssW = pageCanvas.getBoundingClientRect().width;
    sigOv.style.width = (cssW * (+size.value / 100)) + 'px';
  });

  /* ================= stamp and save ================= */

  async function run() {
    if (busy || !sig || !doc || !placed || !view || !guardLibs()) return;
    busy = true;
    goBtn.disabled = true;
    try {
      setStatus('WORKING: signing page ' + doc.cur + '…');
      var bytes = await doc.file.arrayBuffer();
      var out = await PDFLibCtor.PDFDocument.load(bytes);
      var png = await out.embedPng(await sig.blob.arrayBuffer());
      var page = out.getPage(doc.cur - 1);

      /* overlay position (CSS px) → canvas device px → PDF points */
      var dpr = view.dpr;
      var xCanvas = sigOv.offsetLeft * dpr;
      var yCanvas = (sigOv.offsetTop + sigOv.offsetHeight) * dpr; /* bottom-left corner */
      var pt = view.viewport.convertToPdfPoint(xCanvas, yCanvas);
      var wPdf = (sigOv.offsetWidth * dpr) / view.viewport.scale;
      var hPdf = (sigOv.offsetHeight * dpr) / view.viewport.scale;
      page.drawImage(png, { x: pt[0], y: pt[1], width: wPdf, height: hPdf });

      var saved = await out.save();
      var blob = new Blob([saved], { type: 'application/pdf' });
      var name = KPDF.downloadBlob(blob, 'komunitipdf-signed-' + KPDF.stamp() + '.pdf');
      setStatus('SIGN COMPLETE → ' + name + '. Saved to your downloads.', 'ok');
    } catch (err) {
      var msg = err && err.name === 'EncryptedPDFError'
        ? 'This PDF is encrypted and cannot be signed here.'
        : (err && err.message ? err.message : 'signing failed.');
      setStatus('ERROR: ' + msg, 'err');
    }
    busy = false;
    update();
  }

  goBtn.addEventListener('click', run);

  /* ================= shared state ================= */

  function update() {
    var bits = [];
    if (!sig) bits.push('draw a signature');
    if (!doc) bits.push('load a PDF');
    else if (!placed && sig) bits.push('tap the page to place it');
    note.textContent = bits.length ? bits.join(' · ') + ' to begin' : 'ready to sign';
    goBtn.disabled = busy || !sig || !doc || !placed;
  }

  window.addEventListener('resize', sizePad);
  sizePad();
  update();
})();
