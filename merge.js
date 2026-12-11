/* KomunitiPDF — Merge PDF tool. 100% client-side via pdf-lib (vendored).
   State lives in this tab's memory only; nothing is uploaded anywhere. */

(function () {
  'use strict';

  var WARN_BYTES = 50 * 1024 * 1024;   // warn above 50 MB total
  var STOP_BYTES = 100 * 1024 * 1024;  // refuse above 100 MB total

  var drop = document.getElementById('drop');
  var fileInput = document.getElementById('fileInput');
  var fileList = document.getElementById('fileList');
  var note = document.getElementById('note');
  var mergeBtn = document.getElementById('mergeBtn');
  var status = document.getElementById('status');

  var files = []; // { file: File, id: number }
  var nextId = 1;
  var busy = false;

  /* ---- helpers ---- */
  function fmtSize(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(0) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  }
  function totalBytes() {
    return files.reduce(function (n, f) { return n + f.file.size; }, 0);
  }
  function setStatus(text, kind) {
    status.textContent = text || '';
    status.className = 'status' + (kind ? ' ' + kind : '');
  }

  /* ---- validation ---- */
  function isPdf(file) {
    // Check the %PDF- magic appears near the start (spec allows a short prologue).
    return file.slice(0, 1024).arrayBuffer().then(function (buf) {
      var bytes = new Uint8Array(buf);
      for (var i = 0; i + 4 < bytes.length; i++) {
        if (bytes[i] === 0x25 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x44 && bytes[i + 3] === 0x46) return true; // %PDF
      }
      return false;
    });
  }

  /* ---- adding files ---- */
  function addFiles(list) {
    var added = Array.prototype.slice.call(list);
    var pending = added.length;
    if (!pending) return;

    added.forEach(function (file) {
      isPdf(file).then(function (ok) {
        if (!ok) {
          setStatus('REJECTED: ' + file.name + ' — not a PDF file', 'err');
        } else if (totalBytes() + file.size > STOP_BYTES) {
          setStatus('REJECTED: ' + file.name + ' — total would exceed the 100 MB limit. Remove some files first.', 'err');
        } else {
          files.push({ file: file, id: nextId++ });
          render();
          if (totalBytes() > WARN_BYTES) {
            setStatus('WARNING: ' + fmtSize(totalBytes()) + ' total — large merges can be slow or fail on mobile browsers.', 'err');
          } else {
            setStatus('');
          }
        }
        if (--pending === 0) { fileInput.value = ''; render(); }
      });
    });
  }

  /* ---- rendering ---- */
  function render() {
    var idx = 1;
    fileList.innerHTML = '';
    files.forEach(function (entry) {
      var row = document.createElement('div');
      row.className = 'file';

      var num = document.createElement('span');
      num.className = 'idx';
      num.textContent = (idx < 10 ? '0' : '') + idx;

      var icon = document.createElement('span');
      icon.setAttribute('data-icon', 'file');
      icon.className = 'idx';

      var name = document.createElement('span');
      name.className = 'n';
      name.textContent = entry.file.name;
      name.title = entry.file.name;

      var size = document.createElement('span');
      size.className = 's';
      size.textContent = fmtSize(entry.file.size);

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
    note.innerHTML = '';
    var strong = document.createElement('span');
    strong.className = 'ac';
    strong.textContent = '0 bytes uploaded';
    note.textContent = n + (n === 1 ? ' file' : ' files') + ' · ' + fmtSize(totalBytes()) + ' · ';
    note.appendChild(strong);

    mergeBtn.disabled = n < 2 || busy;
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

  /* ---- merge ---- */
  function merge() {
    if (busy || files.length < 2) return;
    busy = true;
    mergeBtn.disabled = true;
    setStatus('WORKING: reading ' + files.length + ' files…');

    var PDFLib = window.PDFLib;
    if (!PDFLib || !PDFLib.PDFDocument) {
      setStatus('ERROR: pdf-lib failed to load. Reload the page and try again.', 'err');
      busy = false; render(); return;
    }

    var out = PDFLib.PDFDocument.create();
    var chain = Promise.resolve();

    files.forEach(function (entry) {
      chain = chain.then(function () {
        return entry.file.arrayBuffer().then(function (buf) {
          return PDFLib.PDFDocument.load(buf, { ignoreEncryption: false });
        }).then(function (src) {
          return out.copyPages(src, src.getPageIndices());
        }).then(function (pages) {
          pages.forEach(function (page) { out.addPage(page); });
        }).catch(function (err) {
          var name = entry.file.name;
          if (err && (err.name === 'EncryptedPDFError' || /encrypt/i.test(String(err && err.message)))) {
            throw new Error('"' + name + '" is password-protected. Password-protected PDFs are not supported.');
          }
          throw new Error('Could not read "' + name + '": ' + (err && err.message ? err.message : 'unknown error'));
        });
      });
    });

    chain.then(function () {
      setStatus('WORKING: writing merged PDF…');
      return out.save();
    }).then(function (bytes) {
      var blob = new Blob([bytes], { type: 'application/pdf' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'komunitipdf-merged-' + stamp() + '.pdf';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
      setStatus('MERGE COMPLETE → ' + a.download + ' (' + fmtSize(blob.size) + '). Saved to your downloads.', 'ok');
    }).catch(function (err) {
      setStatus('ERROR: ' + (err && err.message ? err.message : 'merge failed.'), 'err');
    }).then(function () {
      busy = false;
      render();
    });
  }

  function stamp() {
    var d = new Date();
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes());
  }

  /* ---- events ---- */
  drop.addEventListener('click', function () { fileInput.click(); });
  drop.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); }
  });
  fileInput.addEventListener('change', function () { addFiles(fileInput.files); });

  ['dragenter', 'dragover'].forEach(function (ev) {
    drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('drag'); });
  });
  ['dragleave', 'drop'].forEach(function (ev) {
    drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('drag'); });
  });
  drop.addEventListener('drop', function (e) {
    if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files);
  });

  mergeBtn.addEventListener('click', merge);

  render();
})();
