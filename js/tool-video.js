/* AS Forge video tools UI (compress, enhance, studio). The video is processed on this device and never uploaded. */
(function () {
  'use strict';
  var root = document.getElementById('tl'); if (!root || !root.getAttribute('data-vmode')) return;
  var $ = function (id) { return document.getElementById(id); };
  var mode = root.getAttribute('data-vmode'), V = window.ASVid, info = null, file = null, job = null, outUrl = null, slides = [], music = null, tab = 'edit';
  function fmtSize(b) { return b >= 1e6 ? (b / 1e6).toFixed(b >= 1e7 ? 1 : 2).replace(/\.?0+$/, '') + ' MB' : Math.round(b / 1e3) + ' KB'; }
  function fmtTime(s) { s = Math.round(s); var m = Math.floor(s / 60); return m + ':' + ('0' + (s % 60)).slice(-2); }
  function say(t) { $('live').textContent = t; }
  var preset = {}; try { preset = JSON.parse(root.getAttribute('data-preset') || '{}'); } catch (e) {}
  if (!V.supported()) { $('unsup').hidden = false; $('work').hidden = true; return; }

  /* ---------- options ---------- */
  var inputs = Array.prototype.slice.call(root.querySelectorAll('[data-opt]'));
  inputs.forEach(function (n) { var k = n.getAttribute('data-opt'); if (preset[k] != null) { if (n.type === 'checkbox') n.checked = !!preset[k]; else n.value = preset[k]; } });
  function opts() {
    var o = {}; inputs.forEach(function (n) { var k = n.getAttribute('data-opt'); o[k] = n.type === 'checkbox' ? n.checked : (n.type === 'number' || n.type === 'range') ? (parseFloat(n.value) || 0) : (/^-?\d+(\.\d+)?$/.test(n.value) && n.getAttribute('data-str') == null ? parseFloat(n.value) : n.value); });
    return o;
  }
  function syncUI() {
    var o = opts();
    Array.prototype.forEach.call(root.querySelectorAll('output[data-for]'), function (n) { var s = $(n.getAttribute('data-for')); if (s) n.textContent = s.value + (n.getAttribute('data-suffix') || ''); });
    Array.prototype.forEach.call(root.querySelectorAll('.chip[data-set]'), function (c) { var p = c.getAttribute('data-set').split('='), i = root.querySelector('[data-opt="' + p[0] + '"]'); c.setAttribute('aria-pressed', String(!!i && String(i.value) === p[1])); });
    estimate();
  }
  inputs.forEach(function (n) { n.addEventListener(n.tagName === 'SELECT' || n.type === 'checkbox' ? 'change' : 'input', syncUI); });
  Array.prototype.forEach.call(root.querySelectorAll('.chip[data-set]'), function (c) { c.addEventListener('click', function () { var p = c.getAttribute('data-set').split('='), i = root.querySelector('[data-opt="' + p[0] + '"]'); if (i) { i.value = p[1]; syncUI(); } }); });
  var tabs = Array.prototype.slice.call(root.querySelectorAll('[data-tab]'));
  tabs.forEach(function (b) { b.addEventListener('click', function () { tab = b.getAttribute('data-tab'); tabs.forEach(function (x) { x.setAttribute('aria-checked', String(x === b)); }); Array.prototype.forEach.call(root.querySelectorAll('[data-in-tab]'), function (n) { n.hidden = n.getAttribute('data-in-tab') !== tab; }); $('dz').hidden = tab === 'slides'; $('slidepick').hidden = tab !== 'slides'; estimate(); }); });

  /* ---------- plan ---------- */
  function currentPlan() {
    var o = opts();
    if (mode === 'compress') return V.planCompress(info, { targetMB: o.targetMB || 16, maxH: o.maxH, mute: o.mute, trimStart: 0, trimEnd: 0, speed: 1 });
    if (mode === 'enhance') return V.planEnhance(info, { outH: o.outH, mute: o.mute });
    var oh = o.shape === 'orig' ? info && info.h : null, W, H;
    if (tab === 'slides') { W = o.shape === 'tall' ? 1080 : o.shape === 'sq' ? 1080 : 1920; H = o.shape === 'tall' ? 1920 : o.shape === 'sq' ? 1080 : 1080; return { w: W, h: H, fps: 30, vbps: 8e6, abps: 128000 }; }
    if (o.shape === 'orig') { var hh = Math.min(info.h, 1080); return { w: V.even(hh * info.w / info.h), h: V.even(hh), fps: 30, vbps: 8e6, abps: 128000 }; }
    W = o.shape === 'tall' ? 1080 : o.shape === 'sq' ? 1080 : 1920; H = o.shape === 'tall' ? 1920 : o.shape === 'sq' ? 1080 : 1080; return { w: W, h: H, fps: 30, vbps: W * H > 2.5e6 ? 10e6 : 8e6, abps: 128000 };
  }
  function estimate() {
    var box = $('est'); if (!box) return; if (!info && !(mode === 'studio' && tab === 'slides')) { box.textContent = ''; return; }
    var o = opts(), p = currentPlan(), secs;
    if (mode === 'studio' && tab === 'slides') secs = slides.length * (o.slideSec || 3);
    else { var end = o.trimEnd > 0 ? Math.min(info.duration, o.trimEnd) : info.duration; secs = (end - (o.trimStart || 0)) / (o.speed || 1); }
    var t = p.w + '×' + p.h + ' at ' + (p.vbps / 1e6).toFixed(1) + ' Mbps';
    if (secs > 0) t += '. Takes about ' + fmtTime(secs) + ' (it records in real time).';
    if (mode === 'compress' && file && file.size <= (o.targetMB || 16) * 1e6) t += ' Note: this video is already under your limit.';
    if (p.tooSmall) t += ' That size is very small for a video this long. Quality will be low.';
    box.textContent = t; box.className = 'hint' + (p.tooSmall ? ' warn' : '');
    $('go').disabled = !(info || (tab === 'slides' && slides.length));
  }

  /* ---------- choose files ---------- */
  var dz = $('dz'), fileIn = $('file');
  function setVideo(f) {
    if (!f) return; if (!/^video\//.test(f.type) && !/\.(mp4|mov|m4v|webm|mkv|avi|3gp)$/i.test(f.name)) { say('Please choose a video file (MP4, MOV, WebM).'); return; }
    if (f.size > 2.5e9) { say('That video is too large for a browser (limit about 2.5 GB).'); return; }
    if (info) URL.revokeObjectURL(info.url); info = null; file = f; clearResult(); $('go').disabled = true; $('meta').textContent = 'Reading video…';
    V.probe(f).then(function (i) {
      info = i; var pv = $('pv'); pv.src = i.url; $('stage').hidden = false;
      $('meta').textContent = f.name + ' · ' + i.w + '×' + i.h + ' · ' + fmtTime(i.duration) + ' · ' + fmtSize(f.size);
      var te = $('o-trimEnd'); if (te && !te.value) te.placeholder = String(Math.round(i.duration)); syncUI();
    }, function () { $('meta').textContent = 'This browser cannot open that video. Try an MP4 (H.264) or WebM file.'; });
  }
  fileIn.addEventListener('change', function () { if (tab === 'slides') return; setVideo(fileIn.files[0]); fileIn.value = ''; });
  dz.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileIn.click(); } });
  ['dragenter', 'dragover'].forEach(function (n) { dz.addEventListener(n, function (e) { e.preventDefault(); dz.classList.add('drag'); }); });
  ['dragleave', 'drop'].forEach(function (n) { dz.addEventListener(n, function (e) { e.preventDefault(); dz.classList.remove('drag'); }); });
  dz.addEventListener('drop', function (e) { if (e.dataTransfer && e.dataTransfer.files[0]) setVideo(e.dataTransfer.files[0]); });
  var pics = $('pics'); if (pics) pics.addEventListener('change', function () {
    slides = Array.prototype.filter.call(pics.files, function (f) { return /^image\//.test(f.type); }).slice(0, 40); pics.value = '';
    $('slidelist').textContent = slides.length ? slides.length + ' picture' + (slides.length > 1 ? 's' : '') + ' chosen: ' + slides.map(function (f) { return f.name; }).slice(0, 4).join(', ') + (slides.length > 4 ? '…' : '') : ''; estimate();
  });
  var mus = $('music'); if (mus) mus.addEventListener('change', function () { music = mus.files[0] || null; $('musicname').textContent = music ? music.name : 'No music'; });

  /* ---------- run ---------- */
  function clearResult() { $('result').hidden = true; if (outUrl) { URL.revokeObjectURL(outUrl); outUrl = null; } $('rv').removeAttribute('src'); }
  var ERR = { NOGL: 'Your browser could not start graphics acceleration, which this tool needs.', NOREC: 'Your browser cannot record video here. Please use a recent Google Chrome.', UNSUPPORTED: 'This browser could not play that video. Try an MP4 (H.264) or WebM file.', BLOCKED: 'Your browser blocked playback. Tap Start again.' };
  $('go').addEventListener('click', function () {
    var o = opts(), isSlides = mode === 'studio' && tab === 'slides'; if (!isSlides && !info) return; if (isSlides && !slides.length) return;
    clearResult(); var p = currentPlan();
    var j = { kind: isSlides ? 'slides' : 'video', info: info, plan: p, fx: V.fxFrom(o), fit: o.fit || 'cover', trimStart: mode === 'studio' ? o.trimStart : 0, trimEnd: mode === 'studio' ? o.trimEnd : 0, speed: mode === 'studio' ? (o.speed || 1) : 1, fadeIO: !!o.fadeIO, mute: !!o.mute,
      text: mode === 'studio' ? o.text : '', textPos: o.textPos, textStyle: o.textStyle, textSize: o.textSize || 0.06, textFor: o.textFor || 0 };
    if (mode !== 'studio') { j.fx = V.fxFrom(o); if (mode === 'compress') { j.fx = {}; j.fit = 'cover'; } }
    if (isSlides) j.slides = { files: slides, seconds: o.slideSec || 3, cut: o.trans === 'cut', zoom: !!o.zoom2, music: music };
    if (mode === 'studio') { j.frame = o.frame; j.logoPos = o.logoPos; j.logoSize = (o.logoSize || 18) / 100; j.volume = o.volume == null ? 1 : o.volume / 100; j.musicVol = (o.musicVol == null ? 60 : o.musicVol) / 100; }
    var prep = [];
    if (mode === 'studio') {
      var lf = $('logo') && $('logo').files[0], of = $('overlay') && $('overlay').files[0];
      if (lf) prep.push(V.loadImg(lf).then(function (im) { j.logoImg = im; }));
      if (of) prep.push(V.loadImg(of).then(function (im) { j.overlayImg = im; })); else if (tplOverlay) prep.push(V.loadImg(tplOverlay).then(function (im) { j.overlayImg = im; }));
      if (music && !isSlides) prep.push(music.arrayBuffer().then(function (ab) { var AC = window.AudioContext || window.webkitAudioContext, c = new AC(); return c.decodeAudioData(ab).then(function (b) { j.musicBuf = b; c.close(); }); }).catch(function () {}));
    }
    $('go').hidden = true; $('stop').hidden = false; $('prog').hidden = false; $('bar').style.width = '0%'; $('pt').textContent = 'Starting…'; $('go').disabled = true; root.setAttribute('data-busy', '1');
    var startedAt = Date.now();
    job = { cancel: function () { cancelled0 = true; }, promise: Promise.resolve() }; var cancelled0 = false;
    Promise.all(prep).then(function () { if (cancelled0) { return Promise.reject(new Error('CANCELLED')); } var real = V.render(j, function (pr) { $('bar').style.width = Math.round(pr * 100) + '%'; var el = (Date.now() - startedAt) / 1000; $('pt').textContent = Math.round(pr * 100) + '% · keep this tab open and visible' + (pr > 0.05 ? ' · about ' + fmtTime(Math.max(0, el / pr - el)) + ' left' : ''); });
    job = real; return real.promise; }).then(function (r) {
      outUrl = URL.createObjectURL(r.blob); var rv = $('rv'); rv.src = outUrl; $('result').hidden = false;
      var base = isSlides ? 'slideshow' : String(file.name).replace(/\.[^.]*$/, '').replace(/[\\/:*?"<>|]+/g, '_'), sfx = mode === 'compress' ? '-small' : mode === 'enhance' ? '-enhanced' : '-edit';
      var a = $('dl'); a.href = outUrl; a.download = base + sfx + '.' + r.ext;
      var txt = fmtSize(r.blob.size) + ' · ' + p.w + '×' + p.h + (file && !isSlides ? ' (was ' + fmtSize(file.size) + ')' : '');
      if (mode === 'compress') { var lim = (o.targetMB || 16) * 1e6; txt += r.blob.size <= lim ? ' · under your limit' : ' · a little over your limit: pick a smaller limit and try again'; }
      if (r.ext === 'webm') txt += ' · saved as WebM because this browser cannot write MP4';
      $('rtext').textContent = txt; $('rtext').className = mode === 'compress' && r.blob.size > (o.targetMB || 16) * 1e6 ? 'warn' : ''; say('Done. ' + txt); $('result').scrollIntoView && $('result').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, function (e) { if (e.message !== 'CANCELLED') { $('pt').textContent = ERR[e.message] || 'Something went wrong while processing this video.'; $('prog').hidden = false; $('bar').style.width = '0%'; } else $('prog').hidden = true; })
      .then(function () { $('go').hidden = false; $('stop').hidden = true; $('go').disabled = false; root.removeAttribute('data-busy'); if (!$('result').hidden) $('prog').hidden = true; });
  });
  $('stop').addEventListener('click', function () { if (job) job.cancel(); });
  window.addEventListener('beforeunload', function (e) { if (root.getAttribute('data-busy')) { e.preventDefault(); e.returnValue = ''; } });
  /* ---------- templates ---------- */
  var tplOverlay = null, tplBox = $('tpls');
  if (tplBox) {
    var BUILTIN = [
      { id: 'clean-reel', name: 'Clean Reel', set: { shape: 'tall', fit: 'blur', look: 'none', textPos: 'bottom', textStyle: 'white', textFor: '3', fadeIO: true } },
      { id: 'vivid-story', name: 'Vivid Story', set: { shape: 'tall', fit: 'cover', look: 'vivid', frame: 'brackets', textPos: 'top', textStyle: 'plain', detail: 'crisp' } },
      { id: 'soft-portrait', name: 'Soft Portrait', set: { shape: 'tall', fit: 'blur', look: 'warm', portrait: true, haze: true, detail: 'natural', vignette: 15 } },
      { id: 'neon-night', name: 'Neon Night', set: { shape: 'tall', fit: 'cover', look: 'cool', frame: 'neon', sat: 20, contrast: 10, vignette: 25, textStyle: 'yellow' } },
      { id: 'cinematic-wide', name: 'Cinematic Wide', set: { shape: 'wide', fit: 'cover', look: 'cinematic', frame: 'cinema', vignette: 30, textPos: 'bottom', textStyle: 'plain', detail: 'natural' } },
      { id: 'black-white-drama', name: 'Black and White Drama', set: { shape: 'wide', fit: 'cover', look: 'bw', vignette: 40, contrast: 15, detail: 'crisp' } },
      { id: 'gold-premium', name: 'Gold Premium', set: { shape: 'wide', fit: 'cover', look: 'cinematic', frame: 'gold', textStyle: 'yellow', textPos: 'bottom', detail: 'natural' } },
      { id: 'polaroid-memory', name: 'Polaroid Memory', set: { shape: 'sq', fit: 'cover', look: 'fade', frame: 'polaroid', textStyle: 'dark', textPos: 'bottom' } },
      { id: 'photo-memories', name: 'Photo Memories (slideshow)', set: { tab: 'slides', shape: 'wide', look: 'warm', frame: 'border', textPos: 'bottom', trans: 'fade', zoom2: true } }
    ];
    var defaults = inputs.map(function (n) { return n.type === 'checkbox' ? n.checked : n.value; });
    var tpls = BUILTIN.slice();
    function tplApply(t, btn) {
      var set = t.set || {};
      inputs.forEach(function (n, i) { var k = n.getAttribute('data-opt'); if (k === 'text' && !('text' in set)) return; var v = k in set ? set[k] : defaults[i]; if (n.type === 'checkbox') n.checked = !!v; else n.value = String(v); });
      tplOverlay = (typeof t.overlay === 'string' && t.overlay.indexOf('/templates/') === 0) ? t.overlay : null;
      if (set.tab) { var tb = root.querySelector('[data-tab="' + set.tab + '"]'); tb && tb.click(); } else if (tab === 'slides') { var te = root.querySelector('[data-tab="edit"]'); te && te.click(); }
      if (typeof t.music === 'string' && t.music.indexOf('/templates/') === 0) { fetch(t.music).then(function (r) { return r.ok ? r.blob() : null; }).then(function (b) { if (b) { music = b; var mn = $('musicname'); if (mn) mn.textContent = 'Music from the template'; } }).catch(function () {}); }
      Array.prototype.forEach.call(tplBox.children, function (c) { c.setAttribute('aria-pressed', String(c === btn)); }); syncUI();
    }
    function drawTpls() {
      tplBox.textContent = '';
      tpls.forEach(function (t) { var b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.textContent = String(t.name || t.id).slice(0, 40); b.addEventListener('click', function () { tplApply(t, b); }); tplBox.appendChild(b); });
    }
    drawTpls();
    fetch('/templates/templates.json', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (j && Array.isArray(j.templates)) { j.templates.slice(0, 60).forEach(function (t) { if (t && typeof t === 'object' && t.set && typeof t.set === 'object') tpls.push(t); }); drawTpls(); }
    }).catch(function () {});
  }
  syncUI();
  if (preset.tab === 'slides') { var tb = root.querySelector('[data-tab="slides"]'); tb && tb.click(); }
  root.setAttribute('data-ready', '1');
})();
