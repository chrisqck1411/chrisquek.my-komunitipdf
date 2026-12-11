/* KomunitiPDF — Reorder Pages tool. 100% client-side via pdf-lib (vendored). */

(function () {
  'use strict';

  var PDFLib = window.PDFLib;

  var drop = document.getElementById('drop');
  var fileInput = document.getElementById('fileInput');
  var fileRow = document.getElementById('fileRow');
  var pageList = document.getElementById('pageList');
  var note = document.getElementById('note');
  var goBtn = document.getElementById('goBtn');
  var status = document.getElementById('status');

  var state = { file: null, doc: null };
  var order = []; // original 0-based page indices, in current order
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
      order = [];
      for (var i = 0; i < doc.getPageCount(); i++) order.push(i);
      KPDF.renderFileRow(fileRow, file, doc.getPageCount() + (doc.getPageCount() === 1 ? ' page' : ' pages'));
      if (file.size > WARN_BYTES) {
        setStatus('WARNING: large file — operations may be slow on mobile browsers.', 'err');
      } else {
        setStatus('');
      }
      render();
    } catch (err) {
      clear();
      setStatus('ERROR: ' + KPDF.readError(file.name, err).message, 'err');
    }
  }

  function clear() {
    state.file = null; state.doc = null;
    order = [];
    fileRow.textContent = '';
    pageList.textContent = '';
    render();
  }

  fileRow.addEventListener('kpdf:remove', function () {
    clear();
    setStatus('');
  });

  KPDF.wireDrop(drop, fileInput, function (files) {
    if (files && files.length) loadFile(files[0]);
  });

  function render() {
    pageList.textContent = '';
    var idx = 1;
    order.forEach(function (orig) {
      var row = document.createElement('div');
      row.className = 'file';

      var num = document.createElement('span');
      num.className = 'idx';
      num.textContent = (idx < 10 ? '0' : '') + idx;

      var icon = document.createElement('span');
      icon.setAttribute('data-icon', 'reorder');
      icon.className = 'idx';

      var name = document.createElement('span');
      name.className = 'n';
      name.textContent = 'Page ' + (orig + 1);

      var tag = document.createElement('span');
      tag.className = 's';
      tag.textContent = order.length + ' total';

      var up = mkBtn('↑', 'Move up', function () { move(orig, -1); });
      var down = mkBtn('↓', 'Move down', function () { move(orig, 1); });
      var rm = mkBtn('✕', 'Remove page', function () {
        order = order.filter(function (o) { return o !== orig; });
        render();
      });

      row.appendChild(num);
      row.appendChild(icon);
      row.appendChild(name);
      row.appendChild(tag);
      row.appendChild(up);
      row.appendChild(down);
      row.appendChild(rm);
      pageList.appendChild(row);
      idx++;
    });

    kpdfDrawIcons(pageList);

    note.textContent = state.file
      ? state.file.name + ' · ' + order.length + ' of ' + state.doc.getPageCount() + ' pages kept'
      : 'no file loaded';
    goBtn.disabled = busy || !state.doc || order.length < 1;
  }

  function mkBtn(label, aria, handler) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.setAttribute('aria-label', aria);
    b.addEventListener('click', handler);
    return b;
  }

  function move(orig, dir) {
    var i = order.indexOf(orig);
    var j = i + dir;
    if (i < 0 || j < 0 || j >= order.length) return;
    var tmp = order[i]; order[i] = order[j]; order[j] = tmp;
    render();
  }

  async function run() {
    if (busy || !state.doc || order.length < 1) return;
    busy = true;
    goBtn.disabled = true;
    try {
      setStatus('WORKING: rebuilding PDF with ' + order.length + ' pages…');
      var out = await PDFLib.PDFDocument.create();
      var copied = await out.copyPages(state.doc, order);
      copied.forEach(function (page) { out.addPage(page); });
      var bytes = await out.save();
      var name = KPDF.downloadBlob(new Blob([bytes], { type: 'application/pdf' }),
        'komunitipdf-reordered-' + KPDF.stamp() + '.pdf');
      setStatus('REORDER COMPLETE → ' + name + ' (' + order.length + ' pages). Saved to your downloads.', 'ok');
    } catch (err) {
      setStatus('ERROR: ' + (err && err.message ? err.message : 'reorder failed.'), 'err');
    }
    busy = false;
    render();
  }

  goBtn.addEventListener('click', run);
  render();
})();
