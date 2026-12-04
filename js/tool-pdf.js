/* AS Forge Photos to PDF: page logic. Files are processed in this browser and are never uploaded. */
(function () {
  'use strict';
  var root = document.getElementById('tl'); if (!root) return;
  var $ = function (id) { return document.getElementById(id); };
  var LEVELS = { best: { q: 0.92, d: 3000 }, good: { q: 0.82, d: 2480 }, small: { q: 0.62, d: 1600 } };
  var LADDER = [{ q: 0.82, d: 2480 }, { q: 0.7, d: 2000 }, { q: 0.62, d: 1600 }, { q: 0.5, d: 1280 }, { q: 0.42, d: 1000 }, { q: 0.36, d: 800 }, { q: 0.3, d: 640 }];
  var state = { size: 'a4', orient: 'auto', margin: 's', level: 'good', lim: false, limKB: 500, gen: 0 };
  var items = [], runner = ASRun.create(), cur = LEVELS.good, outUrl = null, MAX_FILES = 60;
  function fmtSize(b) {
    if (b >= 1e6) return (b / 1e6).toFixed(b >= 1e7 ? 1 : 2).replace(/\.?0+$/, '') + ' MB';
    if (b >= 1e3) return (b / 1e3).toFixed(b >= 1e5 ? 0 : 1).replace(/\.0$/, '') + ' KB';
    return b + ' B';
  }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function announce(t) { $('live').textContent = t; }

  /* ---------- settings ---------- */
  var sSize = $('p-size'), sOr = $('p-orient'), sMar = $('p-margin'), sLev = $('p-level'), cLim = $('p-lim'), vLim = $('p-limv'), uLim = $('p-limu');
  sSize.addEventListener('change', function () { state.size = sSize.value; $('p-orw').hidden = state.size === 'fit'; clearOut(); });
  sOr.addEventListener('change', function () { state.orient = sOr.value; clearOut(); });
  sMar.addEventListener('change', function () { state.margin = sMar.value; clearOut(); });
  var timer = null;
  sLev.addEventListener('change', function () { state.level = sLev.value; clearOut(); clearTimeout(timer); timer = setTimeout(prepAll, 300); });
  cLim.addEventListener('change', function () { state.lim = cLim.checked; $('p-limw').hidden = !state.lim; clearOut(); });
  function readLim() { var v = parseFloat(vLim.value); if (v > 0) state.limKB = Math.max(10, Math.round(v * (uLim.value === 'MB' ? 1000 : 1))); clearOut(); }
  vLim.addEventListener('input', readLim); uLim.addEventListener('change', readLim);

  /* ---------- preparing pictures ---------- */
  function prepItem(it, p) {
    return new Promise(function (resolve) {
      var gen = state.gen;
      it.state = 'work';
      runner.submit({
        kind: 'pdfprep', file: it.file, opts: { quality: p.q, maxDim: p.d },
        alive: function () { return !it.removed; },
        onStart: function () {}, onProgress: function () {}, onThumb: function (b) { if (!it.thumbUrl) { it.thumbUrl = URL.createObjectURL(b); var im = it.node && it.node.querySelector('img'); if (im) im.src = it.thumbUrl; } },
        onDone: function (m) {
          if (m.type === 'error') { it.state = 'error'; it.error = m.message === 'UNSUPPORTED' ? 'This picture format cannot be opened here.' : 'Could not open this picture.'; it.prep = null; }
          else { it.state = 'done'; it.prep = { blob: m.blob, w: m.meta.w, h: m.meta.h }; }
          draw(it); updateUI(); resolve();
        }
      });
    });
  }
  function prepAll() {
    cur = LEVELS[state.level]; clearOut();
    return Promise.all(items.filter(function (i) { return !i.removed; }).map(function (i) { return prepItem(i, cur); }));
  }

  /* ---------- list ---------- */
  var list = $('pg');
  function draw(it) {
    if (!it.node) { it.node = el('li'); list.appendChild(it.node); }
    var n = it.node; n.textContent = '';
    var idx = items.indexOf(it), no = el('span', 'no', String(idx + 1)), th = el('img'); th.alt = ''; th.width = 56; th.height = 56; if (it.thumbUrl) th.src = it.thumbUrl;
    var inf = el('div'), nm = el('div', 'nm', it.file.name || 'picture'), sz = el('div', 'sz');
    sz.textContent = it.state === 'done' ? it.prep.w + '×' + it.prep.h + ' · ' + fmtSize(it.prep.blob.size) : it.state === 'error' ? it.error : 'Preparing…';
    if (it.state === 'error') sz.style.color = '#FFC53D';
    inf.append(nm, sz);
    var ac = el('div', 'ac'), up = el('button', null, '↑'), dn = el('button', null, '↓'), rm = el('button', null, '×');
    [up, dn, rm].forEach(function (b) { b.type = 'button'; });
    up.setAttribute('aria-label', 'Move page up'); dn.setAttribute('aria-label', 'Move page down'); rm.setAttribute('aria-label', 'Remove ' + (it.file.name || 'picture'));
    up.disabled = idx === 0; dn.disabled = idx === items.length - 1;
    up.addEventListener('click', function () { move(it, -1); }); dn.addEventListener('click', function () { move(it, 1); }); rm.addEventListener('click', function () { removeItem(it); });
    ac.append(up, dn, rm); n.append(no, th, inf, ac);
  }
  function redrawAll() { items.forEach(draw); }
  function move(it, d) {
    var i = items.indexOf(it), j = i + d; if (j < 0 || j >= items.length) return;
    items.splice(i, 1); items.splice(j, 0, it);
    items.forEach(function (x) { list.appendChild(x.node); }); redrawAll(); clearOut();
    var b = it.node.querySelectorAll('.ac button')[d < 0 ? 0 : 1]; if (b && !b.disabled) b.focus(); else { var o = it.node.querySelectorAll('.ac button')[d < 0 ? 1 : 0]; o && o.focus(); }
  }
  function removeItem(it) {
    it.removed = true; if (it.node) it.node.remove(); if (it.thumbUrl) URL.revokeObjectURL(it.thumbUrl);
    items = items.filter(function (i) { return i !== it; }); redrawAll(); clearOut(); updateUI();
  }
  $('clear').addEventListener('click', function () { items.slice().forEach(removeItem); });
  function updateUI() {
    var ok = items.filter(function (i) { return i.state === 'done'; }).length, busy = items.filter(function (i) { return i.state === 'work' || !i.state; }).length;
    $('sum').hidden = items.length === 0;
    $('sum-text').textContent = busy ? 'Preparing ' + busy + ' of ' + items.length + ' picture' + (items.length > 1 ? 's' : '') + '…' : ok + ' page' + (ok === 1 ? '' : 's') + ' ready. Use the arrows to change the order.';
    $('make').disabled = !ok || !!busy;
  }

  /* ---------- adding ---------- */
  var dzEl = $('dz'), fileIn = $('file');
  function addFiles(files) {
    var l = Array.prototype.filter.call(files, function (f) { return /^image\//.test(f.type) || /\.(jpe?g|png|webp|avif|gif|bmp)$/i.test(f.name); });
    if (!l.length) { announce('Please choose picture files (JPG, PNG, WebP).'); return; }
    if (items.length + l.length > MAX_FILES) { l = l.slice(0, Math.max(0, MAX_FILES - items.length)); announce('Limit is ' + MAX_FILES + ' pictures at a time.'); }
    clearOut();
    l.forEach(function (f) { var it = { file: f, state: 'work' }; items.push(it); draw(it); prepItem(it, cur); });
    redrawAll(); updateUI();
  }
  fileIn.addEventListener('change', function () { addFiles(fileIn.files); fileIn.value = ''; });
  dzEl.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileIn.click(); } });
  ['dragenter', 'dragover'].forEach(function (n) { dzEl.addEventListener(n, function (e) { e.preventDefault(); dzEl.classList.add('drag'); }); });
  ['dragleave', 'drop'].forEach(function (n) { dzEl.addEventListener(n, function (e) { e.preventDefault(); dzEl.classList.remove('drag'); }); });
  dzEl.addEventListener('drop', function (e) { if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files); });
  document.addEventListener('paste', function (e) {
    var fs = [], its = (e.clipboardData && e.clipboardData.items) || [];
    for (var i = 0; i < its.length; i++) if (its[i].kind === 'file') { var f = its[i].getAsFile(); if (f) fs.push(f); }
    if (fs.length) addFiles(fs);
  });

  /* ---------- make the PDF ---------- */
  function clearOut() { $('out').hidden = true; if (outUrl) { URL.revokeObjectURL(outUrl); outUrl = null; } }
  function assemble() {
    var good = items.filter(function (i) { return i.state === 'done' && i.prep; });
    return Promise.all(good.map(function (i) { return i.prep.blob.arrayBuffer(); })).then(function (bufs) {
      var pages = good.map(function (i, k) { return { data: new Uint8Array(bufs[k]), w: i.prep.w, h: i.prep.h }; });
      return { blob: ASPdf.build(pages, { size: state.size, orient: state.orient, margin: state.margin }), n: pages.length };
    });
  }
  $('make').addEventListener('click', function () {
    var btn = $('make'); btn.disabled = true; btn.textContent = 'Creating…'; clearOut();
    var limit = state.lim ? state.limKB * 1000 : 0, steps = LADDER.filter(function (s) { return s.d < cur.d || s.q < cur.q; }), note = '';
    function attempt(res, k) {
      if (!limit || res.blob.size <= limit) return Promise.resolve(res);
      if (k >= steps.length) { note = 'This is the smallest we can make with these pictures.'; return Promise.resolve(res); }
      btn.textContent = 'Making it smaller…';
      return Promise.all(items.map(function (i) { return prepItem(i, steps[k]); })).then(assemble).then(function (r) { return attempt(r, k + 1); });
    }
    assemble().then(function (r) { return attempt(r, 0); }).then(function (r) {
      outUrl = URL.createObjectURL(r.blob);
      var t = r.n + ' page' + (r.n === 1 ? '' : 's') + ' · ' + fmtSize(r.blob.size) + (limit && r.blob.size <= limit ? ' (under ' + fmtSize(limit) + ')' : '') + (note ? '. ' + note : '');
      $('out-text').textContent = t; var a = $('out-dl'); a.href = outUrl; a.download = 'as-forge-photos.pdf'; $('out').hidden = false; announce('PDF ready. ' + t);
      $('out').scrollIntoView && $('out').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }).catch(function () { announce('Could not create the PDF.'); }).then(function () { btn.textContent = 'Create PDF'; updateUI(); });
  });
  root.setAttribute('data-ready', '1');
})();
