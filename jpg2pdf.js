/* KomunitiPDF — JPG → PDF tool. 100% client-side via pdf-lib (vendored). */

(function () {
  'use strict';

  var PDFLib = window.PDFLib;

  var drop = document.getElementById('drop');
  var fileInput = document.getElementById('fileInput');
  var fileList = document.getElementById('fileList');
  var pageMode = document.getElementById('pageMode');
  var note = document.getElementById('note');
  var goBtn = document.getElementById('goBtn');
  var status = document.getElementById('status');

  var files = []; // { file: File, id: number }
  var nextId = 1;
  var busy = false;

  var A4_PORTRAIT = { w: 595.28, h: 841.89 };
  var A4_LANDSCAPE = { w: 841.89, h: 595.28 };

  var WARN_BYTES = 50 * 1024 * 1024;
  var STOP_BYTES = 100 * 1024 * 1024;

  function totalBytes() {
    return files.reduce(function (n, f) { return n + f.file.size; }, 0);
  }

  function setStatus(text, kind) {
    status.textContent = text || '';
    status.className = 'status' + (kind ? ' ' + kind : '');
  }

  function addFiles(list) {
    var added = Array.prototype.slice.call(list);
    var pending = added.length;
    if (!pending) return;

    added.forEach(function (file) {
      KPDF.isJpegFile(file).then(function (ok) {
        if (!ok) {
          setStatus('REJECTED: ' + file.name + ' — not a JPG file (PNG and other formats are not supported).', 'err');
        } else if (totalBytes() + file.size > STOP_BYTES) {
          setStatus('REJECTED: ' + file.name + ' — total would exceed the 100 MB limit. Remove some files first.', 'err');
        } else {
          files.push({ file: file, id: nextId++ });
          render();
          if (totalBytes() > WARN_BYTES) {
            setStatus('WARNING: ' + KPDF.fmtSize(totalBytes()) + ' total — large conversions can be slow or fail on mobile browsers.', 'err');
          } else {
            setStatus('');
          }
        }
        if (--pending === 0) render();
      });
    });
  }

  function render() {
    var idx = 1;
    fileList.textContent = '';
    files.forEach(function (entry) {
      var row = document.createElement('div');
      row.className = 'file';

      var num = document.createElement('span');
      num.className = 'idx';
      num.textContent = (idx < 10 ? '0' : '') + idx;

      var icon = document.createElement('span');
      icon.setAttribute('data-icon', 'jpg2pdf');
      icon.className = 'idx';

      var name = document.createElement('span');
      name.className = 'n';
      name.textContent = entry.file.name;
      name.title = entry.file.name;

      var size = document.createElement('span');
      size.className = 's';
      size.textContent = KPDF.fmtSize(entry.file.size);

      var up = mkBtn('↑', 'Move up', function () { move(entry.id, -1); });
      var down = mkBtn('↓', 'Move down', function () { move(entry.id, 1); });
      var rm = mkBtn('✕', 'Remove', function () {
        files = files.filter(function (f) { return f.id !== entry.id; });
        render();
      });

      row.appendChild(num);
      row.appendChild(icon);
      row.appendChild(name);
      row.appendChild(size);
      row.appendChild(up);
      row.appendChild(down);
      row.appendChild(rm);
      fileList.appendChild(row);
      idx++;
    });

    kpdfDrawIcons(fileList);

    var n = files.length;
    note.textContent = '';
    var strong = document.createElement('span');
    strong.className = 'ac';
    strong.textContent = '0 bytes uploaded';
    note.textContent = n + (n === 1 ? ' file' : ' files') + ' · ' + KPDF.fmtSize(totalBytes()) + ' · ';
    note.appendChild(strong);

    goBtn.disabled = n < 1 || busy;
  }

  function mkBtn(label, aria, handler) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.setAttribute('aria-label', aria);
    b.addEventListener('click', handler);
    return b;
  }

  function move(id, dir) {
    var i = files.findIndex(function (f) { return f.id === id; });
    var j = i + dir;
    if (i < 0 || j < 0 || j >= files.length) return;
    var tmp = files[i]; files[i] = files[j]; files[j] = tmp;
    render();
  }

  async function run() {
    if (busy || files.length < 1) return;
    if (!PDFLib || !PDFLib.PDFDocument) {
      setStatus('ERROR: pdf-lib failed to load. Reload the page and try again.', 'err');
      return;
    }

    busy = true;
    goBtn.disabled = true;
    try {
      var out = await PDFLib.PDFDocument.create();
      for (var i = 0; i < files.length; i++) {
        setStatus('WORKING: adding image ' + (i + 1) + ' of ' + files.length + '…');
        var buf = await files[i].file.arrayBuffer();
        var img;
        try {
          img = await out.embedJpg(new Uint8Array(buf));
        } catch (err) {
          throw new Error('Could not read "' + files[i].file.name + '": ' +
            (err && err.message ? err.message : 'not a valid JPG'));
        }
        var iw = img.width, ih = img.height;

        if (pageMode.value === 'match') {
          var pw = iw * 0.75, ph = ih * 0.75; /* px → pt at 96 dpi */
          out.addPage([pw, ph]);
          out.getPages()[out.getPageCount() - 1].drawImage(img, { x: 0, y: 0, width: pw, height: ph });
        } else {
          var page = iw > ih ? A4_LANDSCAPE : A4_PORTRAIT;
          var s = Math.min(page.w / iw, page.h / ih);
          var w = iw * s, h = ih * s;
          out.addPage([page.w, page.h]);
          out.getPages()[out.getPageCount() - 1].drawImage(img, {
            x: (page.w - w) / 2, y: (page.h - h) / 2, width: w, height: h
          });
        }
      }

      setStatus('WORKING: writing PDF…');
      var bytes = await out.save();
      var name = KPDF.downloadBlob(new Blob([bytes], { type: 'application/pdf' }),
        'komunitipdf-jpg2pdf-' + KPDF.stamp() + '.pdf');
      setStatus('CONVERT COMPLETE → ' + name + ' (' + files.length + (files.length === 1 ? ' page' : ' pages') +
        '). Saved to your downloads.', 'ok');
    } catch (err) {
      setStatus('ERROR: ' + (err && err.message ? err.message : 'conversion failed.'), 'err');
    }
    busy = false;
    render();
  }

  KPDF.wireDrop(drop, fileInput, addFiles);
  goBtn.addEventListener('click', run);

  render();
})();
