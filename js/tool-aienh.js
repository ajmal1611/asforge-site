/* AS Forge AI Photo Enhancer page. The AI (Real-ESRGAN via ONNX Runtime Web) runs in a worker on this device. Nothing is uploaded. */
(function () {
  'use strict';
  var root = document.getElementById('tl'); if (!root || !document.getElementById('go')) return;
  var $ = function (id) { return document.getElementById(id); };
  var MODEL = '/models/realesr-general-x4v3.onnx', ENGINE = '/js/vendor/ort-1.22.0/ort.webgpu.min.mjs', MAXPX = 2.0e6;
  var inputs = Array.prototype.slice.call(root.querySelectorAll('[data-opt]')), file = null, src = null, worker = null, ready = false, running = false, outUrl = null, ready0 = false;
  var preset = {}; try { preset = JSON.parse(root.getAttribute('data-preset') || '{}'); } catch (e) {}
  inputs.forEach(function (n) { var k = n.getAttribute('data-opt'); if (preset[k] != null) n.value = preset[k]; });
  function opts() { var o = {}; inputs.forEach(function (n) { o[n.getAttribute('data-opt')] = n.value; }); return o; }
  function syncChips() { var o = opts(); Array.prototype.forEach.call(root.querySelectorAll('.chip[data-set]'), function (c) { var p = c.getAttribute('data-set').split('='); c.setAttribute('aria-pressed', String(String(o[p[0]]) === p[1])); }); }
  Array.prototype.forEach.call(root.querySelectorAll('.chip[data-set]'), function (c) { c.addEventListener('click', function () { var p = c.getAttribute('data-set').split('='), i = root.querySelector('[data-opt="' + p[0] + '"]'); if (i) { i.value = p[1]; syncChips(); } }); });
  inputs.forEach(function (n) { n.addEventListener('change', syncChips); }); syncChips();
  function say(t) { $('live').textContent = t; }
  function fmtSize(b) { return b >= 1e6 ? (b / 1e6).toFixed(2).replace(/\.?0+$/, '') + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB'; }

  /* ---------- can this browser and this site run it? ---------- */
  var supported = typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined' && typeof createImageBitmap !== 'undefined';
  function head(url) { return fetch(url, { method: 'HEAD', cache: 'no-store' }).then(function (r) { return r.ok && !/text\/html/i.test(r.headers.get('content-type') || ''); }, function () { return false; }); }
  if (!supported) { $('unsup').hidden = false; $('work').hidden = true; }
  else Promise.all([head(MODEL), head(ENGINE)]).then(function (r) { ready0 = r[0] && r[1]; if (!ready0) { $('missing').hidden = false; } update(); });
  function update() { $('go').disabled = !(file && src && ready0 && !running); }

  /* ---------- choosing a picture ---------- */
  function pick(f) {
    if (!f || !/^image\//.test(f.type || '') && !/\.(jpe?g|png|webp|avif|gif|bmp)$/i.test(f.name || '')) { $('meta').textContent = 'Please choose a picture file (JPG, PNG, WebP).'; return; }
    reset(); $('meta').textContent = 'Reading the picture…'; file = f; src = null; update();
    createImageBitmap(f).then(function (bmp) {
      var w = bmp.width, h = bmp.height, note = '', k = 1;
      if (w * h > MAXPX) { k = Math.sqrt(MAXPX / (w * h)); note = ' It is large, so it was reduced to fit before the AI runs. Big pictures are already sharp: the normal Image Upscaler is better for them.'; }
      var tw = Math.max(1, Math.round(w * k)), th = Math.max(1, Math.round(h * k)), c = document.createElement('canvas'); c.width = tw; c.height = th;
      var x = c.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#fff'; x.fillRect(0, 0, tw, th); x.imageSmoothingQuality = 'high'; x.drawImage(bmp, 0, 0, tw, th);
      if (bmp.close) bmp.close();
      src = { w: tw, h: th, canvas: c, data: x.getImageData(0, 0, tw, th), ow: w, oh: h };
      $('meta').textContent = (f.name || 'Picture') + ': ' + w + ' × ' + h + ' pixels, ' + fmtSize(f.size) + '.' + note; update();
    }, function () { file = null; src = null; $('meta').textContent = 'This picture could not be opened.'; update(); });
  }
  $('file').addEventListener('change', function () { pick(this.files && this.files[0]); this.value = ''; });
  var dz = $('dz');
  ['dragenter', 'dragover'].forEach(function (e) { dz.addEventListener(e, function (ev) { ev.preventDefault(); dz.classList.add('over'); }); });
  ['dragleave', 'drop'].forEach(function (e) { dz.addEventListener(e, function (ev) { ev.preventDefault(); dz.classList.remove('over'); }); });
  dz.addEventListener('drop', function (ev) { pick(ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0]); });
  dz.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); $('file').click(); } });
  document.addEventListener('paste', function (ev) { var fs = ev.clipboardData && ev.clipboardData.files; if (fs && fs[0]) pick(fs[0]); });

  function reset() { $('result').hidden = true; $('prog').hidden = true; $('badge').hidden = true; if (outUrl) { URL.revokeObjectURL(outUrl); outUrl = null; } }

  /* ---------- the worker ---------- */
  function startWorker() {
    try { worker = new Worker('/js/ai-worker.js', { type: 'module' }); } catch (e) { worker = null; return false; }
    ready = false; worker.onmessage = onMsg; worker.onerror = function () { fail('WORKER'); }; return true;
  }
  var ERR = {
    ENGINE: 'The AI engine could not start in this browser. Please use a recent Chrome or Edge, or try our normal Image Upscaler.',
    MODEL: 'The AI model could not be downloaded. Check your connection and try again.',
    SESSION: 'This device could not start the AI. Please try Chrome or Edge on a computer, or use our normal Image Upscaler.',
    RUN: 'The AI stopped while working. The picture may be too big for this device. Try a smaller picture.',
    BADOUT: 'The AI gave an unexpected result. Please try again.', WORKER: 'The AI could not start in this browser. Please use a recent Chrome or Edge.'
  };
  function fail(code, detail) {
    running = false; if (worker) { try { worker.terminate(); } catch (e) {} worker = null; } ready = false;
    $('prog').hidden = true; $('stop').hidden = true; $('badge').hidden = true; $('go').hidden = false; $('meta').textContent = (ERR[code] || 'Something went wrong. Please try again.') + (detail ? ' (Technical detail: ' + String(detail).slice(0, 220) + ')' : ''); update();
  }
  function bar(p, t) { $('bar').style.width = Math.max(0, Math.min(100, p)) + '%'; if (t) { $('pt').textContent = t; say(t); } }
  function eta(ms) { var s = Math.max(1, Math.round(ms / 1000)); return s >= 90 ? 'about ' + Math.round(s / 60) + ' min left' : 'about ' + s + ' s left'; }
  var BADGE = { webgpu: 'Running on your graphics chip (fast).', wasm: 'Running on your processor (slower, but it works). Chrome or Edge on a computer with a graphics chip is much faster.' };
  function onMsg(ev) {
    var m = ev.data;
    if (m.t === 'status') bar(+$('bar').style.width.replace('%', '') || 3, m.text);
    else if (m.t === 'dl') bar(3 + (m.len ? m.got / m.len * 12 : 6), 'Downloading the AI (first time only)… ' + (m.len ? Math.round(m.got / m.len * 100) + '%' : fmtSize(m.got)));
    else if (m.t === 'ready') { ready = true; $('badge').textContent = BADGE[m.backend] || ''; $('badge').hidden = !m.backend; bar(15, 'Enhancing…'); }
    else if (m.t === 'backend') { $('badge').textContent = BADGE[m.backend]; }
    else if (m.t === 'progress') { bar(15 + m.done / m.total * 80, 'Enhancing… ' + Math.round(m.done / m.total * 100) + '%' + (m.eta ? ', ' + eta(m.eta) : '')); }
    else if (m.t === 'done') finish(m);
    else if (m.t === 'error') fail(m.code, m.message);
  }

  $('go').addEventListener('click', function () {
    if (!src || running) return; reset(); running = true; update();
    $('go').hidden = true; $('stop').hidden = false; $('prog').hidden = false; $('meta').textContent = ''; bar(2, 'Starting…');
    if (!worker && !startWorker()) { fail('WORKER'); return; }
    var buf = new Uint8ClampedArray(src.data.data).buffer;
    worker.postMessage({ cmd: 'run', rgba: buf, w: src.w, h: src.h }, [buf]);
  });
  $('stop').addEventListener('click', function () {
    if (worker) { try { worker.terminate(); } catch (e) {} worker = null; ready = false; }
    running = false; $('prog').hidden = true; $('stop').hidden = true; $('go').hidden = false; $('badge').hidden = true; $('meta').textContent = 'Cancelled.'; update();
  });

  /* ---------- finishing: size, blend, save ---------- */
  function canvasOf(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function finish(m) {
    bar(97, 'Saving…');
    var o = opts(), W4 = m.w, H4 = m.h, ai = canvasOf(W4, H4);
    ai.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(m.out), W4, H4), 0, 0);
    var tw = W4, th = H4;
    if (o.out === '2') { tw = src.w * 2; th = src.h * 2; } else if (o.out === '4k') { var k = 3840 / Math.max(W4, H4); tw = Math.round(W4 * k); th = Math.round(H4 * k); }
    var fin = ai;
    if (tw !== W4) { fin = canvasOf(tw, th); var fx = fin.getContext('2d'); fx.imageSmoothingQuality = 'high'; fx.drawImage(ai, 0, 0, tw, th); }
    if (fin !== ai) { ai.width = 1; ai.height = 1; } /* free memory */
    var mix = (+o.mix || 100) / 100;
    if (mix < 0.99) { /* blend toward a plain smooth enlargement for a more natural look */
      var base = canvasOf(tw, th), bx = base.getContext('2d'); bx.imageSmoothingQuality = 'high'; bx.drawImage(src.canvas, 0, 0, tw, th);
      var fc = fin.getContext('2d'), a = fc.getImageData(0, 0, tw, th), b = bx.getImageData(0, 0, tw, th).data, d = a.data, i;
      for (i = 0; i < d.length; i += 4) { d[i] = b[i] + (d[i] - b[i]) * mix; d[i + 1] = b[i + 1] + (d[i + 1] - b[i + 1]) * mix; d[i + 2] = b[i + 2] + (d[i + 2] - b[i + 2]) * mix; }
      fc.putImageData(a, 0, 0);
    }
    var mime = o.format === 'jpeg' ? 'image/jpeg' : o.format === 'webp' ? 'image/webp' : 'image/png', ext = mime === 'image/jpeg' ? 'jpg' : mime === 'image/webp' ? 'webp' : 'png';
    fin.toBlob(function (blob) {
      running = false; $('stop').hidden = true; $('go').hidden = false; $('prog').hidden = true; update();
      if (!blob) { fail('RUN'); return; }
      outUrl = URL.createObjectURL(blob);
      var base0 = String(file.name || 'picture').replace(/\.[^.]*$/, '').replace(/[\\/:*?"<>|]+/g, '_');
      var dl = $('dl'); dl.href = outUrl; dl.download = base0 + '-ai-' + tw + 'x' + th + '.' + ext;
      $('ca').src = URL.createObjectURL(file); $('cb').src = outUrl; $('cbox').style.aspectRatio = tw + ' / ' + th; $('cr').value = 50; setSplit();
      $('rtext').textContent = src.ow + ' × ' + src.oh + ' → ' + tw + ' × ' + th + ' pixels · ' + fmtSize(blob.size);
      $('result').hidden = false; say('Done. ' + $('rtext').textContent);
    }, mime, 0.95);
  }
  function setSplit() { $('cb').style.clipPath = 'inset(0 0 0 ' + $('cr').value + '%)'; $('cline').style.left = $('cr').value + '%'; }
  $('cr').addEventListener('input', setSplit);
})();
