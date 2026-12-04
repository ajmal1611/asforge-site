/* AS Forge Image Compressor: page logic. Files are processed in this browser and are never uploaded. */
(function () {
  'use strict';
  var root = document.getElementById('tl');
  if (!root) return;
  var $ = function (id) { return document.getElementById(id); };
  var preset = {};
  try { preset = JSON.parse(root.getAttribute('data-preset') || '{}'); } catch (e) {}

  var state = { mode: preset.mode || 'target', targetKB: preset.kb || 100, quality: 75, format: preset.format || 'auto', maxDim: 0, gen: 0 };
  var items = [], nextId = 1, queue = [], workers = [], useWorkers = false;

  /* ---------- helpers ---------- */
  function fmtSize(b) {
    if (b >= 1e6) return (b / 1e6).toFixed(b >= 1e7 ? 1 : 2).replace(/\.?0+$/, '') + ' MB';
    if (b >= 1e3) return (b / 1e3).toFixed(b >= 1e5 ? 0 : 1).replace(/\.0$/, '') + ' KB';
    return b + ' B';
  }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  var MIMES = { 'image/jpeg': 'JPG', 'image/png': 'PNG', 'image/webp': 'WebP' };
  function qLabel(p) { return p == null ? '' : p >= 40 ? 'Excellent' : p >= 35 ? 'Good' : p >= 31 ? 'Fair' : 'Low'; }
  function opts() {
    return { mode: state.mode, targetKB: state.targetKB, quality: state.quality / 100, format: state.format, maxDim: state.maxDim };
  }

  /* ---------- settings UI ---------- */
  var mT = $('m-target'), mQ = $('m-quality'), oT = $('o-target'), oQ = $('o-quality');
  var tVal = $('t-val'), tUnit = $('t-unit'), qIn = $('q'), qOut = $('q-out'), fmt = $('fmt'), maxd = $('maxdim');
  var timer = null;
  function changed() { clearTimeout(timer); timer = setTimeout(rerunAll, 350); }
  function setMode(m) {
    state.mode = m;
    mT.setAttribute('aria-checked', m === 'target'); mQ.setAttribute('aria-checked', m === 'quality');
    oT.hidden = m !== 'target'; oQ.hidden = m !== 'quality';
  }
  function syncChips() {
    Array.prototype.forEach.call(document.querySelectorAll('#chips .chip'), function (c) {
      c.setAttribute('aria-pressed', String(+c.getAttribute('data-kb') === state.targetKB));
    });
  }
  function setTarget(kb, fromInput) {
    if (!(kb > 0)) return;
    state.targetKB = kb; syncChips();
    if (!fromInput) { if (kb >= 1000 && kb % 1000 === 0) { tUnit.value = 'MB'; tVal.value = kb / 1000; } else { tUnit.value = 'KB'; tVal.value = kb; } }
  }
  function readTargetInput() {
    var v = parseFloat(tVal.value); if (!(v > 0)) return;
    setTarget(Math.max(1, Math.round(v * (tUnit.value === 'MB' ? 1000 : 1))), true); changed();
  }
  mT.addEventListener('click', function () { setMode('target'); changed(); });
  mQ.addEventListener('click', function () { setMode('quality'); changed(); });
  Array.prototype.forEach.call(document.querySelectorAll('#chips .chip'), function (c) {
    c.addEventListener('click', function () { setTarget(+c.getAttribute('data-kb')); changed(); });
  });
  tVal.addEventListener('input', readTargetInput); tUnit.addEventListener('change', readTargetInput);
  qIn.addEventListener('input', function () { state.quality = +qIn.value; qOut.textContent = qIn.value + '%'; changed(); });
  fmt.addEventListener('change', function () { state.format = fmt.value; changed(); });
  maxd.addEventListener('change', function () { state.maxDim = +maxd.value; changed(); });
  setMode(state.mode); setTarget(state.targetKB); fmt.value = state.format;

  /* ---------- job runner (Web Workers when available) ---------- */
  var cores = navigator.hardwareConcurrency || 2, mem = navigator.deviceMemory || 4, coarse = window.matchMedia && matchMedia('(pointer:coarse)').matches;
  var poolSize = coarse ? 1 : Math.max(1, Math.min(3, cores >= 8 && mem >= 8 ? 3 : cores >= 4 ? 2 : 1));
  try {
    if (typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined') {
      for (var i = 0; i < poolSize; i++) {
        var w = new Worker('/js/img-worker.js'); w.busy = null; w.onmessage = onWorkerMessage; w.onerror = onWorkerFail; workers.push(w);
      }
      useWorkers = true;
    }
  } catch (e) { useWorkers = false; workers = []; }
  var mainBusy = false;

  function onWorkerFail() {
    // The worker could not start (blocked or unsupported): fall back to the main thread.
    var pending = [];
    workers.forEach(function (w) { if (w.busy) pending.push(w.busy); try { w.terminate(); } catch (e) {} });
    workers = []; useWorkers = false;
    pending.forEach(function (job) { queue.unshift(job); });
    pump();
  }
  function onWorkerMessage(ev) {
    var m = ev.data, w = this, job = w.busy;
    if (!job || job.id !== m.id) return;
    if (m.type === 'progress') { if (job.gen === state.gen) setStatus(job.item, m.msg); }
    else if (m.type === 'thumb') { setThumb(job.item, m.blob); }
    else { w.busy = null; finish(job, m); pump(); }
  }
  function runMain(job) {
    mainBusy = true;
    ASImg.compress(job.file, job.opts, function (msg) { if (job.gen === state.gen) setStatus(job.item, msg); }, function (t) { setThumb(job.item, t); })
      .then(function (res) { return { type: 'done', blob: res.blob, name: res.name, meta: res.meta }; },
        function (err) { return { type: 'error', message: String(err && err.message || err) }; })
      .then(function (m) { mainBusy = false; finish(job, m); pump(); });
  }
  function pump() {
    while (queue.length) {
      var job = queue[0];
      if (job.gen !== state.gen || job.item.removed) { queue.shift(); continue; }
      if (useWorkers) {
        var free = workers.filter(function (w) { return !w.busy; })[0]; if (!free) return;
        queue.shift(); free.busy = job; job.item.state = 'work';
        free.postMessage({ id: job.id, file: job.file, opts: job.opts });
      } else {
        if (mainBusy) return; queue.shift(); job.item.state = 'work'; runMain(job);
      }
    }
  }
  function enqueue(item) {
    item.state = 'queued'; item.result = null; setStatus(item, 'Waiting…'); render(item);
    queue.push({ id: nextId++, item: item, file: item.file, opts: opts(), gen: state.gen });
    summary(); pump();
  }
  function rerunAll() {
    state.gen++; queue = [];
    workers.forEach(function (w) { if (w.busy) w.busy.gen = -1; });
    items.forEach(function (it) { if (!it.removed) enqueue(it); });
  }

  function finish(job, m) {
    var it = job.item; if (it.removed || job.gen !== state.gen) return;
    if (m.type === 'error') {
      it.state = 'error';
      it.error = m.message === 'UNSUPPORTED' ? 'This picture format cannot be opened here. Try a JPG, PNG or WebP.' : 'Could not process this image (it may be too large for this device).';
    } else {
      if (it.url) URL.revokeObjectURL(it.url);
      it.state = 'done'; it.result = { blob: m.blob, name: m.name, meta: m.meta }; it.url = URL.createObjectURL(m.blob);
    }
    render(it); summary();
  }

  /* ---------- list UI ---------- */
  var list = $('res'), sum = $('sum'), dzEl = $('dz'), fileIn = $('file');
  function setStatus(it, text) { it.status = text; var s = it.node && it.node.querySelector('.nt'); if (s && it.state !== 'done' && it.state !== 'error') s.textContent = text; }
  function setThumb(it, blob) {
    if (it.thumbUrl) URL.revokeObjectURL(it.thumbUrl);
    it.thumbUrl = URL.createObjectURL(blob);
    var img = it.node && it.node.querySelector('.th'); if (img) img.src = it.thumbUrl;
  }
  function render(it) {
    if (!it.node) {
      var li = el('li', 'it'); it.node = li;
      var th = el('img', 'th'); th.alt = ''; th.width = 64; th.height = 64; if (it.thumbUrl) th.src = it.thumbUrl;
      var inf = el('div', 'inf'), nm = el('div', 'nm', it.file.name || 'image'), sz = el('div', 'sz'), mt = el('div', 'mt'), nt = el('div', 'nt');
      inf.append(nm, sz, mt, nt);
      var ac = el('div', 'ac'), cmp = el('button', 'btn sm', 'Compare'), dl = el('a', 'btn sm pri', 'Download'), sh = el('button', 'btn sm', 'Share'), rm = el('button', 'x', '×');
      cmp.type = 'button'; sh.type = 'button'; rm.type = 'button'; rm.setAttribute('aria-label', 'Remove ' + (it.file.name || 'image'));
      cmp.addEventListener('click', function () { openCompare(it); });
      sh.addEventListener('click', function () { shareOne(it); });
      rm.addEventListener('click', function () { removeItem(it); });
      ac.append(cmp, dl, sh, rm);
      var bar = el('div', 'prog'); bar.setAttribute('aria-hidden', 'true');
      li.append(th, inf, ac, bar); list.appendChild(li);
    }
    var n = it.node; n.setAttribute('data-state', it.state);
    var sz2 = n.querySelector('.sz'), mt2 = n.querySelector('.mt'), nt2 = n.querySelector('.nt'), dl2 = n.querySelector('a.btn'), cmp2 = n.querySelectorAll('button.btn')[0], sh2 = n.querySelectorAll('button.btn')[1];
    sz2.textContent = ''; mt2.textContent = '';
    if (it.state === 'done') {
      var r = it.result, m = r.meta, saved = Math.round((1 - m.outSize / m.inSize) * 100);
      sz2.append(el('span', 'was', fmtSize(m.inSize)), document.createTextNode(' → '), el('b', null, fmtSize(m.outSize)));
      if (m.kept) sz2.append(el('span', 'pct keep', 'kept'));
      else sz2.append(el('span', 'pct' + (saved < 0 ? ' up' : ''), (saved >= 0 ? '−' : '+') + Math.abs(saved) + '%'));
      var bits = [];
      bits.push(m.inW === m.outW && m.inH === m.outH ? m.outW + '×' + m.outH : m.inW + '×' + m.inH + ' → ' + m.outW + '×' + m.outH);
      bits.push(MIMES[m.mime] || 'Image');
      if (m.psnr != null) bits.push('Quality: ' + qLabel(m.psnr));
      mt2.textContent = bits.join(' · ');
      nt2.textContent = m.note || ''; nt2.className = 'nt' + (m.fits ? '' : ' warn');
      dl2.href = it.url; dl2.download = r.name; dl2.hidden = false; cmp2.hidden = m.kept; sh2.hidden = !canShare();
    } else if (it.state === 'error') {
      sz2.textContent = it.file.size ? fmtSize(it.file.size) : ''; nt2.textContent = it.error; nt2.className = 'nt warn';
      dl2.hidden = true; cmp2.hidden = true; sh2.hidden = true;
    } else {
      sz2.textContent = fmtSize(it.file.size); nt2.textContent = it.status || 'Waiting…'; nt2.className = 'nt';
      dl2.hidden = true; cmp2.hidden = true; sh2.hidden = true;
    }
  }
  function summary() {
    var live = items.filter(function (i) { return !i.removed; });
    sum.hidden = live.length === 0; if (!live.length) return;
    var done = live.filter(function (i) { return i.state === 'done'; });
    var inT = 0, outT = 0; done.forEach(function (i) { inT += i.result.meta.inSize; outT += i.result.meta.outSize; });
    var busy = live.length - done.length - live.filter(function (i) { return i.state === 'error'; }).length;
    var t = $('sum-text');
    if (busy > 0) t.textContent = 'Working on ' + busy + ' of ' + live.length + ' image' + (live.length > 1 ? 's' : '') + '…';
    else if (done.length) t.textContent = done.length + ' image' + (done.length > 1 ? 's' : '') + ': ' + fmtSize(inT) + ' → ' + fmtSize(outT) + (outT < inT ? ' (saved ' + Math.round((1 - outT / inT) * 100) + '%)' : '');
    else t.textContent = 'Nothing could be processed.';
    $('zip').hidden = done.length < 2 || busy > 0;
  }
  function removeItem(it) {
    it.removed = true; if (it.node) it.node.remove();
    if (it.url) URL.revokeObjectURL(it.url); if (it.thumbUrl) URL.revokeObjectURL(it.thumbUrl);
    items = items.filter(function (i) { return i !== it; }); summary();
  }
  $('clear').addEventListener('click', function () { items.slice().forEach(removeItem); state.gen++; queue = []; });

  /* ---------- adding files ---------- */
  var MAX_FILES = 60;
  function addFiles(files) {
    var list2 = Array.prototype.filter.call(files, function (f) { return /^image\//.test(f.type) || /\.(jpe?g|png|webp|avif|gif|bmp)$/i.test(f.name); });
    if (!list2.length) { announce('Please choose picture files (JPG, PNG or WebP).'); return; }
    if (items.length + list2.length > MAX_FILES) { list2 = list2.slice(0, Math.max(0, MAX_FILES - items.length)); announce('Limit is ' + MAX_FILES + ' images at a time.'); }
    list2.forEach(function (f) { var it = { file: f, state: 'queued' }; items.push(it); enqueue(it); });
    sum.scrollIntoView && items.length === list2.length && setTimeout(function () { sum.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, 50);
  }
  function announce(t) { $('live').textContent = t; }
  fileIn.addEventListener('change', function () { addFiles(fileIn.files); fileIn.value = ''; });
  dzEl.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileIn.click(); } });
  ['dragenter', 'dragover'].forEach(function (n) { dzEl.addEventListener(n, function (e) { e.preventDefault(); dzEl.classList.add('drag'); }); });
  ['dragleave', 'drop'].forEach(function (n) { dzEl.addEventListener(n, function (e) { e.preventDefault(); dzEl.classList.remove('drag'); }); });
  dzEl.addEventListener('drop', function (e) { if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files); });
  document.addEventListener('paste', function (e) {
    var fs = []; var its = (e.clipboardData && e.clipboardData.items) || [];
    for (var i = 0; i < its.length; i++) if (its[i].kind === 'file') { var f = its[i].getAsFile(); if (f) fs.push(f); }
    if (fs.length) addFiles(fs);
  });

  /* ---------- download all / share ---------- */
  $('zip').addEventListener('click', function () {
    var btn = $('zip'); btn.disabled = true; btn.textContent = 'Preparing…';
    var entries = items.filter(function (i) { return i.state === 'done'; }).map(function (i) { return { name: i.result.name, blob: i.result.blob }; });
    ASZip.build(entries).then(function (z) {
      var u = URL.createObjectURL(z), a = document.createElement('a'); a.href = u; a.download = 'as-forge-compressed-images.zip';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 4000);
    }).then(function () { btn.disabled = false; btn.textContent = 'Download all (ZIP)'; }, function () { btn.disabled = false; btn.textContent = 'Download all (ZIP)'; announce('Could not create the ZIP file.'); });
  });
  function canShare() {
    try { return !!(navigator.canShare && coarse && navigator.canShare({ files: [new File([new Blob(['x'])], 'a.jpg', { type: 'image/jpeg' })] })); } catch (e) { return false; }
  }
  function shareOne(it) {
    var f = new File([it.result.blob], it.result.name, { type: it.result.blob.type });
    navigator.share({ files: [f] }).catch(function () {});
  }

  /* ---------- compare dialog ---------- */
  var dlg = $('cmp'), cOrig = $('cmp-a'), cNew = $('cmp-b'), cRange = $('cmp-r'), cBox = $('cmp-box'), cTitle = $('cmp-t');
  function setSplit() { cNew.style.clipPath = 'inset(0 0 0 ' + cRange.value + '%)'; $('cmp-line').style.left = cRange.value + '%'; }
  function openCompare(it) {
    if (!dlg || !dlg.showModal) return;
    var m = it.result.meta; cOrig.src = URL.createObjectURL(it.file); cNew.src = it.url;
    cTitle.textContent = it.file.name + ': ' + fmtSize(m.inSize) + ' → ' + fmtSize(m.outSize);
    cBox.style.aspectRatio = m.inW + ' / ' + m.inH; cRange.value = 50; setSplit(); dlg.showModal();
  }
  if (dlg) {
    cRange.addEventListener('input', setSplit);
    $('cmp-x').addEventListener('click', function () { dlg.close(); });
    dlg.addEventListener('close', function () { if (cOrig.src.indexOf('blob:') === 0) URL.revokeObjectURL(cOrig.src); cOrig.removeAttribute('src'); cNew.removeAttribute('src'); });
    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
  }
  root.setAttribute('data-ready', '1');
})();
