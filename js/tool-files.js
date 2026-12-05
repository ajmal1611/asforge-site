/* AS Forge generic file tool: drop files, process them in this browser with a worker, download. Nothing is uploaded.
   Configured by data attributes on #tl: data-kind, data-accept (regex), data-zip, data-thumb, data-compare, data-max. Options are inputs with data-opt. */
(function () {
  'use strict';
  var root = document.getElementById('tl'); if (!root || !root.getAttribute('data-kind')) return;
  var $ = function (id) { return document.getElementById(id); };
  var kind = root.getAttribute('data-kind'), accept = new RegExp(root.getAttribute('data-accept') || '.', 'i'), zipName = root.getAttribute('data-zip') || 'as-forge-files.zip';
  var hasThumb = root.getAttribute('data-thumb') === '1', hasCmp = root.getAttribute('data-compare') === '1', MAX = +root.getAttribute('data-max') || 40;
  var noun = root.getAttribute('data-noun') || 'file', items = [], gen = 0, runner = ASRun.create(), timer = null;
  var coarse = window.matchMedia && matchMedia('(pointer:coarse)').matches;
  function fmtSize(b) {
    if (b >= 1e6) return (b / 1e6).toFixed(b >= 1e7 ? 1 : 2).replace(/\.?0+$/, '') + ' MB';
    if (b >= 1e3) return (b / 1e3).toFixed(b >= 1e5 ? 0 : 1).replace(/\.0$/, '') + ' KB';
    return b + ' B';
  }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function announce(t) { $('live').textContent = t; }

  /* ---------- options ---------- */
  var inputs = Array.prototype.slice.call(root.querySelectorAll('[data-opt]')), preset = {};
  try { preset = JSON.parse(root.getAttribute('data-preset') || '{}'); } catch (e) {}
  inputs.forEach(function (n) { var k = n.getAttribute('data-opt'); if (preset[k] != null) { if (n.type === 'checkbox') n.checked = !!preset[k]; else n.value = preset[k]; } });
  function opts() {
    var o = {};
    inputs.forEach(function (n) {
      var k = n.getAttribute('data-opt'), v = n.type === 'checkbox' ? n.checked : n.type === 'number' || n.type === 'range' ? parseFloat(n.value) : n.value;
      var u = n.getAttribute('data-unit'); if (u && $(u) && $(u).value === 'MB') v *= 1000;
      var sc = n.getAttribute('data-scale'); if (sc && typeof v === 'number') v = v / +sc;
      o[k] = v;
    });
    return o;
  }
  function syncShow() {
    var o = opts();
    Array.prototype.forEach.call(root.querySelectorAll('[data-show-if]'), function (n) { var p = n.getAttribute('data-show-if').split('='); n.hidden = String(o[p[0]]) !== p[1]; });
    Array.prototype.forEach.call(root.querySelectorAll('output[data-for]'), function (n) { var s = $(n.getAttribute('data-for')); if (s) n.textContent = s.value + (n.getAttribute('data-suffix') || ''); });
    Array.prototype.forEach.call(root.querySelectorAll('.chip[data-set]'), function (c) { var p = c.getAttribute('data-set').split('='), i = root.querySelector('[data-opt="' + p[0] + '"]'); c.setAttribute('aria-pressed', String(!!i && String(i.value) === p[1])); });
  }
  function changed() { syncShow(); clearTimeout(timer); timer = setTimeout(rerunAll, 400); }
  inputs.forEach(function (n) { n.addEventListener(n.tagName === 'SELECT' || n.type === 'checkbox' ? 'change' : 'input', changed); });
  Array.prototype.forEach.call(root.querySelectorAll('select[id]'), function (s) { if (inputs.some(function (n) { return n.getAttribute('data-unit') === s.id; })) s.addEventListener('change', changed); });
  Array.prototype.forEach.call(root.querySelectorAll('.chip[data-set]'), function (c) {
    c.addEventListener('click', function () {
      var p = c.getAttribute('data-set').split('='), i = root.querySelector('[data-opt="' + p[0] + '"]'); if (!i) return;
      i.value = p[1]; var su = c.getAttribute('data-unit-set'); if (su && $(su)) $(su).value = c.getAttribute('data-unit-val'); changed();
    });
  });
  syncShow();

  /* ---------- jobs ---------- */
  function enqueue(it) {
    it.state = 'queued'; it.result = null; setStatus(it, 'Waiting…'); render(it);
    var g = gen;
    runner.submit({
      kind: kind, file: it.file, opts: opts(),
      alive: function () { return g === gen && !it.removed; },
      onStart: function () { it.state = 'work'; }, onProgress: function (t) { setStatus(it, t); }, onThumb: function (b) { setThumb(it, b); },
      onDone: function (m) { finish(it, m); }
    });
    summary();
  }
  function rerunAll() { gen++; runner.flush(); items.forEach(function (it) { if (!it.removed) enqueue(it); }); }
  var ERR = { UNSUPPORTED: 'This file type cannot be opened here.', NOTZIP: 'This file looks damaged or is not a real document.', ENCRYPTED: 'This file is password protected, so it cannot be changed here.', PACKED: 'This PDF uses a packed format we cannot shrink yet. Try printing it to a new PDF first.', UNSUPPORTED_PDF: 'We could not read the structure of this PDF.', TOOBIG: 'This file is too large for a browser (limit about 200 MB), or the size you asked for is too big.', ZIP64: 'This file is too large for a browser.', TOOMANY: 'This file has too many parts.' };
  function finish(it, m) {
    if (it.removed) return;
    if (m.type === 'error') { it.state = 'error'; it.error = ERR[m.message] || 'Could not process this file (it may be too large for this device).'; }
    else { if (it.url) URL.revokeObjectURL(it.url); it.state = 'done'; it.result = { blob: m.blob, name: m.name, meta: m.meta }; it.url = URL.createObjectURL(m.blob); }
    render(it); summary();
  }

  /* ---------- list ---------- */
  var list = $('res'), sum = $('sum'), dzEl = $('dz'), fileIn = $('file');
  function setStatus(it, t) { it.status = t; var s = it.node && it.node.querySelector('.nt'); if (s && it.state !== 'done' && it.state !== 'error') s.textContent = t; }
  function setThumb(it, blob) { if (!hasThumb) return; if (it.thumbUrl) URL.revokeObjectURL(it.thumbUrl); it.thumbUrl = URL.createObjectURL(blob); var im = it.node && it.node.querySelector('img.th'); if (im) im.src = it.thumbUrl; }
  function extOf(n) { var m = /\.([a-z0-9]+)$/i.exec(n || ''); return m ? m[1].toUpperCase().slice(0, 4) : 'FILE'; }
  function render(it) {
    if (!it.node) {
      var li = el('li', 'it'); it.node = li;
      var th; if (hasThumb) { th = el('img', 'th'); th.alt = ''; th.width = 64; th.height = 64; if (it.thumbUrl) th.src = it.thumbUrl; } else { th = el('span', 'th ext', extOf(it.file.name)); }
      var inf = el('div', 'inf'), nm = el('div', 'nm', it.file.name || noun), sz = el('div', 'sz'), mt = el('div', 'mt'), nt = el('div', 'nt'); inf.append(nm, sz, mt, nt);
      var ac = el('div', 'ac'), cmp = el('button', 'btn sm', 'Compare'), dl = el('a', 'btn sm pri', 'Download'), rm = el('button', 'x', '×');
      cmp.type = 'button'; rm.type = 'button'; rm.setAttribute('aria-label', 'Remove ' + (it.file.name || noun));
      cmp.addEventListener('click', function () { openCompare(it); }); rm.addEventListener('click', function () { removeItem(it); });
      ac.append(cmp, dl, rm); var bar = el('div', 'prog'); bar.setAttribute('aria-hidden', 'true'); li.append(th, inf, ac, bar); list.appendChild(li);
    }
    var n = it.node; n.setAttribute('data-state', it.state);
    var sz2 = n.querySelector('.sz'), mt2 = n.querySelector('.mt'), nt2 = n.querySelector('.nt'), dl2 = n.querySelector('a.btn'), cmp2 = n.querySelector('button.btn');
    sz2.textContent = ''; mt2.textContent = ''; cmp2.hidden = true;
    if (it.state === 'done') {
      var r = it.result, m = r.meta, pct = Math.round((1 - m.outSize / m.inSize) * 100);
      sz2.append(el('span', 'was', fmtSize(m.inSize)), document.createTextNode(' → '), el('b', null, fmtSize(m.outSize)));
      if (m.kept) sz2.append(el('span', 'pct keep', 'kept')); else if (!m.grow) sz2.append(el('span', 'pct' + (pct < 0 ? ' up' : ''), (pct >= 0 ? '−' : '+') + Math.abs(pct) + '%'));
      mt2.textContent = m.line || (m.outW ? (m.inW === m.outW && m.inH === m.outH ? m.outW + '×' + m.outH : m.inW + '×' + m.inH + ' → ' + m.outW + '×' + m.outH) : '');
      nt2.textContent = m.note || ''; nt2.className = 'nt' + (m.fits === false ? ' warn' : '');
      dl2.href = it.url; dl2.download = r.name; dl2.hidden = false; cmp2.hidden = !(hasCmp && !m.kept);
    } else if (it.state === 'error') { sz2.textContent = it.file.size ? fmtSize(it.file.size) : ''; nt2.textContent = it.error; nt2.className = 'nt warn'; dl2.hidden = true; }
    else { sz2.textContent = fmtSize(it.file.size); nt2.textContent = it.status || 'Waiting…'; nt2.className = 'nt'; dl2.hidden = true; }
  }
  function summary() {
    var live = items.filter(function (i) { return !i.removed; }); sum.hidden = live.length === 0; if (!live.length) return;
    var done = live.filter(function (i) { return i.state === 'done'; }), err = live.filter(function (i) { return i.state === 'error'; }).length, busy = live.length - done.length - err, t = $('sum-text');
    var inT = 0, outT = 0; done.forEach(function (i) { inT += i.result.meta.inSize; outT += i.result.meta.outSize; });
    var pl = function (n) { return n + ' ' + noun + (n > 1 ? 's' : ''); };
    if (busy > 0) t.textContent = 'Working on ' + busy + ' of ' + pl(live.length) + '…';
    else if (done.length) t.textContent = pl(done.length) + ': ' + fmtSize(inT) + ' → ' + fmtSize(outT) + (outT < inT ? ' (saved ' + Math.round((1 - outT / inT) * 100) + '%)' : '') + (err ? ', ' + err + ' could not be opened' : '');
    else t.textContent = 'Nothing could be processed.';
    $('zip').hidden = done.length < 2 || busy > 0;
  }
  function removeItem(it) { it.removed = true; if (it.node) it.node.remove(); if (it.url) URL.revokeObjectURL(it.url); if (it.thumbUrl) URL.revokeObjectURL(it.thumbUrl); items = items.filter(function (i) { return i !== it; }); summary(); }
  $('clear').addEventListener('click', function () { items.slice().forEach(removeItem); gen++; runner.flush(); });

  /* ---------- adding ---------- */
  function addFiles(files) {
    var l = Array.prototype.filter.call(files, function (f) { return accept.test(f.name || '') || accept.test(f.type || ''); });
    if (!l.length) { announce('That file type is not supported here. ' + (root.getAttribute('data-hint') || '')); return; }
    if (items.length + l.length > MAX) { l = l.slice(0, Math.max(0, MAX - items.length)); announce('Limit is ' + MAX + ' files at a time.'); }
    l.forEach(function (f) { var it = { file: f, state: 'queued' }; items.push(it); enqueue(it); });
    items.length === l.length && setTimeout(function () { sum.scrollIntoView && sum.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, 50);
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
  $('zip').addEventListener('click', function () {
    var b = $('zip'), label = b.textContent; b.disabled = true; b.textContent = 'Preparing…';
    ASZip.build(items.filter(function (i) { return i.state === 'done'; }).map(function (i) { return { name: i.result.name, blob: i.result.blob }; })).then(function (z) {
      var u = URL.createObjectURL(z), a = document.createElement('a'); a.href = u; a.download = zipName; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 4000);
    }).then(function () { b.disabled = false; b.textContent = label; }, function () { b.disabled = false; b.textContent = label; announce('Could not create the ZIP file.'); });
  });

  /* ---------- compare (pictures only) ---------- */
  var dlg = $('cmp');
  if (dlg && hasCmp) {
    var cO = $('cmp-a'), cN = $('cmp-b'), cR = $('cmp-r'), cB = $('cmp-box');
    var setSplit = function () { cN.style.clipPath = 'inset(0 0 0 ' + cR.value + '%)'; $('cmp-line').style.left = cR.value + '%'; };
    window.openCompare = null;
    cR.addEventListener('input', setSplit); $('cmp-x').addEventListener('click', function () { dlg.close(); });
    dlg.addEventListener('close', function () { if (cO.src.indexOf('blob:') === 0) URL.revokeObjectURL(cO.src); cO.removeAttribute('src'); cN.removeAttribute('src'); });
    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
    var openCompareImpl = function (it) { if (!dlg.showModal) return; var m = it.result.meta; cO.src = URL.createObjectURL(it.file); cN.src = it.url; $('cmp-t').textContent = it.file.name + ': ' + fmtSize(m.inSize) + ' → ' + fmtSize(m.outSize); cB.style.aspectRatio = m.outW + ' / ' + m.outH; cR.value = 50; setSplit(); dlg.showModal(); };
    window.__cmp = openCompareImpl;
  }
  function openCompare(it) { if (window.__cmp) window.__cmp(it); }
  root.setAttribute('data-ready', '1');
})();
