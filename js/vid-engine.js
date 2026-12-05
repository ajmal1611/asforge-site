/* AS Forge video engine: plays your video into a WebGL canvas and records the result with MediaRecorder. Everything stays on your device.
   Recording runs in real time (a 1 minute video takes about 1 minute) and needs this tab to stay open and visible. */
(function (root) {
  'use strict';
  var LOOKS = {
    none: {}, vivid: { sat: 1.35, contrast: 1.08, sharp: 0.15 }, warm: { warm: 0.05, sat: 1.1, bright: 0.015 }, cool: { warm: -0.05, sat: 1.05 },
    cinematic: { contrast: 1.18, sat: 0.9, vig: 0.7, warm: 0.02, bright: -0.02 }, bw: { bw: 1, contrast: 1.12 }, fade: { fl: 0.7, sat: 0.85, bright: 0.01 }
  };
  var MIMES = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  function pickMime() { if (typeof MediaRecorder === 'undefined') return ''; for (var i = 0; i < MIMES.length; i++) if (MediaRecorder.isTypeSupported(MIMES[i])) return MIMES[i]; return ''; }
  function even(n) { n = Math.round(n); return Math.max(2, n - (n % 2)); }
  function supported() { return typeof MediaRecorder !== 'undefined' && !!pickMime() && !!document.createElement('canvas').captureStream; }

  function probe(file) {
    return new Promise(function (res, rej) {
      var v = document.createElement('video'), u = URL.createObjectURL(file); v.preload = 'metadata'; v.muted = true; v.playsInline = true;
      var t = setTimeout(function () { rej(new Error('UNSUPPORTED')); URL.revokeObjectURL(u); }, 15000);
      v.onloadedmetadata = function () { clearTimeout(t); if (!isFinite(v.duration) || !v.videoWidth) { URL.revokeObjectURL(u); return rej(new Error('UNSUPPORTED')); } res({ url: u, duration: v.duration, w: v.videoWidth, h: v.videoHeight }); };
      v.onerror = function () { clearTimeout(t); URL.revokeObjectURL(u); rej(new Error('UNSUPPORTED')); };
      v.src = u;
    });
  }
  /* plan a size-limited encode */
  function planCompress(info, o) {
    var tStart = Math.max(0, o.trimStart || 0), tEnd = o.trimEnd > 0 ? Math.min(info.duration, o.trimEnd) : info.duration, speed = o.speed || 1, D = Math.max(0.5, (tEnd - tStart) / speed);
    var abps = o.mute ? 0 : (o.targetMB < 8 ? 64000 : 96000), total = (o.targetMB * 1e6 * 8 * 0.85) / D, vbps = total - abps;
    var maxH = o.maxH > 0 ? Math.min(o.maxH, info.h) : info.h, heights = [2160, 1440, 1080, 720, 540, 480, 360, 270, 180], fps = vbps < 700000 ? 24 : 30, h = heights[heights.length - 1];
    for (var i = 0; i < heights.length; i++) { var cand = heights[i]; if (cand > maxH) continue; var w2 = cand * info.w / info.h; if (vbps >= 0.055 * w2 * cand * fps) { h = cand; break; } }
    if (h > info.h) h = info.h; if (maxH < h) h = maxH;
    var w = even(h * info.w / info.h); h = even(h);
    return { w: w, h: h, fps: fps, vbps: Math.max(120000, Math.round(vbps)), abps: abps, seconds: D, tooSmall: vbps < 120000 };
  }
  function planEnhance(info, o) {
    var h = o.outH > 0 ? o.outH : info.h, w = even(h * info.w / info.h); h = even(h); var fps = 30;
    return { w: w, h: h, fps: fps, vbps: Math.round(Math.min(45e6, Math.max(2e6, w * h * fps * 0.11))), abps: o.mute ? 0 : 128000 };
  }
  function fxFrom(o) {
    var f = {}, look = LOOKS[o.look] || {}, k;
    for (k in look) f[k] = look[k];
    var sh = { off: 0, light: 0.5, medium: 0.9, strong: 1.5 }[o.sharpness]; if (sh != null) f.sharp = (f.sharp || 0) + sh;
    var dn = { off: 0, light: 0.5, strong: 1.2 }[o.denoise]; if (dn) f.denoise = dn;
    var dt = { natural: { sharp: 0.7, clarity: 0.18 }, crisp: { sharp: 1.1, clarity: 0.3 }, ultra: { sharp: 1.6, clarity: 0.42 } }[o.detail];
    if (dt) { f.sharp = (f.sharp || 0) + dt.sharp - (sh || 0); f.clarity = dt.clarity; }
    if (o.haze) f.haze = 1; if (o.portrait) f.portrait = 1;
    if (o.vignette) f.vig = (f.vig || 0) + o.vignette / 100; if (o.warm) f.warm = (f.warm || 0) + o.warm / 800;
    if (o.sharpAdj) f.sharp = Math.max(0, (f.sharp || 0) + o.sharpAdj / 50);
    if (o.zoom > 100) { f.zoom = o.zoom / 100; f.panx = (o.panx || 0) / 100; f.pany = (o.pany || 0) / 100; }
    if (o.rotate) f.rotate = 1; if (o.flip) f.flip = 1;
    if (o.bright) f.bright = (f.bright || 0) + o.bright / 100; if (o.contrast) f.contrast = (f.contrast == null ? 1 : f.contrast) * (1 + o.contrast / 100); if (o.sat) f.sat = (f.sat == null ? 1 : f.sat) * (1 + o.sat / 100);
    return f;
  }
  function makeText(o, W, H) {
    if (!o.text || !String(o.text).trim()) return null;
    var c = document.createElement('canvas'); c.width = W; c.height = H; var x = c.getContext('2d'), size = Math.round(H * (o.textSize || 0.06)), pad = size * 0.5;
    x.font = '700 ' + size + 'px Inter, system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    var words = String(o.text).slice(0, 140).split(/\s+/), lines = [], cur = '', maxW = W * 0.84;
    words.forEach(function (w) { var t = cur ? cur + ' ' + w : w; if (x.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }); if (cur) lines.push(cur);
    var lh = size * 1.25, bh = lines.length * lh + pad, bw = 0; lines.forEach(function (l) { bw = Math.max(bw, x.measureText(l).width); }); bw += pad * 2;
    var cy = o.textPos === 'top' ? H * 0.14 : o.textPos === 'middle' ? H * 0.5 : H * 0.84;
    var style = o.textStyle || 'white';
    if (style !== 'plain') { x.fillStyle = style === 'yellow' ? 'rgba(0,0,0,.6)' : style === 'dark' ? 'rgba(255,255,255,.9)' : 'rgba(0,0,0,.55)'; var rx = W / 2 - bw / 2, ry = cy - bh / 2, r = size * 0.35; x.beginPath(); x.moveTo(rx + r, ry); x.arcTo(rx + bw, ry, rx + bw, ry + bh, r); x.arcTo(rx + bw, ry + bh, rx, ry + bh, r); x.arcTo(rx, ry + bh, rx, ry, r); x.arcTo(rx, ry, rx + bw, ry, r); x.fill(); }
    x.fillStyle = style === 'yellow' ? '#FFD84D' : style === 'dark' ? '#101018' : '#FFFFFF';
    lines.forEach(function (l, i) { x.fillText(l, W / 2, cy - (lines.length - 1) * lh / 2 + i * lh); });
    return c;
  }

  function loadImg(src) { return new Promise(function (res) { if (!src) return res(null); if (typeof src === 'string') { var im = new Image(); im.onload = function () { res(im); }; im.onerror = function () { res(null); }; im.src = src; } else createImageBitmap(src).then(res, function () { res(null); }); }); }
  function makeFrame(job, W, H) {
    var kind = job.frame || 'none', hasLogo = !!job.logoImg, hasOv = !!job.overlayImg;
    if (kind === 'none' && !hasLogo && !hasOv) return null;
    var c = document.createElement('canvas'); c.width = W; c.height = H; var x = c.getContext('2d'), u = Math.min(W, H) / 100;
    if (kind === 'border' || kind === 'gold') { x.strokeStyle = kind === 'gold' ? '#E8C766' : '#FFFFFF'; x.lineWidth = u * 1.6; x.strokeRect(u * 2.2, u * 2.2, W - u * 4.4, H - u * 4.4); if (kind === 'gold') { x.lineWidth = u * 0.5; x.strokeRect(u * 3.6, u * 3.6, W - u * 7.2, H - u * 7.2); } }
    else if (kind === 'cinema') { x.fillStyle = '#000'; var bh = H * 0.1; x.fillRect(0, 0, W, bh); x.fillRect(0, H - bh, W, bh); }
    else if (kind === 'polaroid') { x.fillStyle = '#F7F4EE'; var m = u * 4; x.fillRect(0, 0, W, m); x.fillRect(0, 0, m, H); x.fillRect(W - m, 0, m, H); x.fillRect(0, H - u * 14, W, u * 14); }
    else if (kind === 'brackets') { x.strokeStyle = '#FFFFFF'; x.lineWidth = u * 1.1; var L = u * 9, mg = u * 4; [[mg, mg, 1, 1], [W - mg, mg, -1, 1], [mg, H - mg, 1, -1], [W - mg, H - mg, -1, -1]].forEach(function (k) { x.beginPath(); x.moveTo(k[0], k[1] + k[3] * L); x.lineTo(k[0], k[1]); x.lineTo(k[0] + k[2] * L, k[1]); x.stroke(); }); }
    else if (kind === 'neon') { x.shadowColor = '#FF3DCB'; x.shadowBlur = u * 3; x.strokeStyle = '#FF7AE0'; x.lineWidth = u * 0.9; x.strokeRect(u * 2.5, u * 2.5, W - u * 5, H - u * 5); x.shadowColor = '#19E8FF'; x.strokeStyle = '#7DEBFF'; x.strokeRect(u * 3.8, u * 3.8, W - u * 7.6, H - u * 7.6); }
    if (hasOv) { var io = job.overlayImg; x.drawImage(io, 0, 0, io.width || io.naturalWidth, io.height || io.naturalHeight, 0, 0, W, H); }
    if (hasLogo) { var lg = job.logoImg, lw = (lg.width || lg.naturalWidth), lh = (lg.height || lg.naturalHeight), sc = (W * (job.logoSize || 0.18)) / lw, w2 = lw * sc, h2 = lh * sc, mg2 = u * 3, pos = job.logoPos || 'br';
      var lx = /l/.test(pos) ? mg2 : W - w2 - mg2, ly = /t/.test(pos) ? mg2 : H - h2 - mg2; x.globalAlpha = job.logoOpacity == null ? 1 : job.logoOpacity; x.drawImage(lg, lx, ly, w2, h2); x.globalAlpha = 1; }
    return c;
  }

  /* job: {file, info, plan{w,h,fps,vbps,abps}, fx, fit, trimStart, trimEnd, speed, fadeIO, mute, text.., textFor}  -> {promise, cancel} */
  function render(job, onProgress) {
    var cancelled = false, cleanup = [], rec, stopFn = null;
    var promise = new Promise(function (resolve, reject) {
      var P = job.plan, mime = pickMime(), canvas = document.createElement('canvas'); canvas.width = P.w; canvas.height = P.h;
      var gl; try { gl = root.ASGL.create(canvas); } catch (e) { return reject(new Error('NOGL')); }
      gl.setText(makeText(job, P.w, P.h)); gl.setFrame(makeFrame(job, P.w, P.h));
      var stream = canvas.captureStream(P.fps), actx = null, wake = null, isSlides = job.kind === 'slides', chunks = [], v = null, imgs = [], t0 = 0, total = 0, started = false, done = false;
      try { if (navigator.wakeLock) navigator.wakeLock.request('screen').then(function (w) { wake = w; }, function () {}); } catch (e) {}
      function finishAll(err, ok) {
        if (done) return; done = true;
        try { if (rec && rec.state !== 'inactive') rec.stop(); } catch (e) {}
        cleanup.forEach(function (fn) { try { fn(); } catch (e) {} }); try { wake && wake.release(); } catch (e) {}
        if (err) reject(err);
      }
      stopFn = function () { cancelled = true; finishAll(new Error('CANCELLED')); };
      function startRec() {
        try { rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: P.vbps, audioBitsPerSecond: P.abps || 96000 }); } catch (e) { return finishAll(new Error('NOREC')); }
        rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
        rec.onstop = function () { if (cancelled) return; var type = mime.split(';')[0], blob = new Blob(chunks, { type: type }); resolve({ blob: blob, ext: /mp4/.test(type) ? 'mp4' : 'webm', mime: type, seconds: (performance.now() - t0) / 1000 }); };
        rec.onerror = function () { finishAll(new Error('NOREC')); };
        rec.start(1000); t0 = performance.now();
      }
      function fadeAt(sec, dur) { if (!job.fadeIO) return 1; return Math.max(0, Math.min(1, sec / 0.6, (dur - sec) / 0.6)); }
      function textAlpha(sec, dur) { if (!job.text) return 0; if (job.textFor > 0 && sec > job.textFor + 0.4) return 0; var a = Math.min(1, sec / 0.4); if (job.textFor > 0) a = Math.min(a, Math.max(0, (job.textFor + 0.4 - sec) / 0.4)); return a; }
      function audioDest() { var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; actx = new AC(); cleanup.push(function () { actx.close(); }); return actx.createMediaStreamDestination(); }

      if (!isSlides) {
        v = document.createElement('video'); v.playsInline = true; v.preload = 'auto'; v.src = job.info.url; cleanup.push(function () { v.pause(); v.removeAttribute('src'); v.load(); });
        var end = job.trimEnd > 0 ? Math.min(job.info.duration, job.trimEnd) : job.info.duration, start = Math.max(0, Math.min(end - 0.5, job.trimStart || 0)), speed = job.speed || 1;
        v.onerror = function () { finishAll(new Error('UNSUPPORTED')); };
        v.onloadeddata = function () {
          var musicStart = null;
          if (!job.mute || job.musicBuf) { var d = audioDest(); if (d) { try {
            if (!job.mute) { var src = actx.createMediaElementSource(v), vg = actx.createGain(); vg.gain.value = job.volume == null ? 1 : job.volume; src.connect(vg); vg.connect(d); }
            if (job.musicBuf) { var ms = actx.createBufferSource(); ms.buffer = job.musicBuf; ms.loop = true; var mg = actx.createGain(); mg.gain.value = job.musicVol == null ? 0.6 : job.musicVol; ms.connect(mg); mg.connect(d); musicStart = function () { ms.start(); }; cleanup.push(function () { try { ms.stop(); } catch (e) {} }); }
            d.stream.getAudioTracks().forEach(function (t) { stream.addTrack(t); }); } catch (e) {} } }
          v.onseeked = function () {
            v.onseeked = null; if (cancelled) return; startRec(); started = true; if (musicStart) musicStart(); v.playbackRate = speed;
            var pr = v.play(); if (pr && pr.catch) pr.catch(function () { finishAll(new Error('BLOCKED')); });
            var stall = setInterval(function () { if (started && !done && (v.ended || v.currentTime >= end - 0.03)) end2(); }, 400); cleanup.push(function () { clearInterval(stall); });
            sched();
          };
          v.currentTime = start;
        };
        var lastP = 0;
        var ending = false, end2 = function () { if (done || ending) return; ending = true; onProgress && onProgress(1); setTimeout(function () { try { rec.stop(); } catch (e) {} cleanup.forEach(function (fn) { try { fn(); } catch (e) {} }); try { wake && wake.release(); } catch (e) {} done = true; }, 250); };
        var frame = function () {
          if (done || cancelled) return;
          var ct = v.currentTime, dur = end - start, sec = Math.max(0, (ct - start) / speed), outDur = dur / speed;
          gl.draw(v, v.videoWidth, v.videoHeight, job.fit || 'cover', Object.assign({}, job.fx, { fade: fadeAt(sec, outDur) }), textAlpha(sec, outDur));
          var p = Math.min(1, (ct - start) / dur); if (p - lastP > 0.004) { lastP = p; onProgress && onProgress(p); }
          if (ct >= end - 0.03 || v.ended) return end2(); sched();
        };
        var sched = function () { if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(frame); else requestAnimationFrame(frame); };
        v.load();
      } else {
        var S = job.slides, per = S.seconds, tr = S.cut ? 0 : Math.min(0.7, per / 3); total = S.files.length * per;
        var cv = document.createElement('canvas'); cv.width = P.w; cv.height = P.h; var cx = cv.getContext('2d');
        var loadAll = S.files.reduce(function (ch, f) { return ch.then(function () { return createImageBitmap(f).then(function (b) { imgs.push(b); }); }); }, Promise.resolve());
        loadAll.then(function () {
          cleanup.push(function () { imgs.forEach(function (b) { b.close && b.close(); }); });
          var musicP = Promise.resolve();
          if (S.music && !job.mute) {
            var d = audioDest(); musicP = d ? S.music.arrayBuffer().then(function (ab) { return actx.decodeAudioData(ab); }).then(function (buf) { var src = actx.createBufferSource(); src.buffer = buf; src.loop = true; var g = actx.createGain(); src.connect(g); g.connect(d); cleanup.push(function () { try { src.stop(); } catch (e) {} }); d.stream.getAudioTracks().forEach(function (t) { stream.addTrack(t); }); return function () { src.start(); g.gain.setValueAtTime(1, actx.currentTime + Math.max(0.1, total - 1.2)); g.gain.linearRampToValueAtTime(0, actx.currentTime + total); }; }).catch(function () { return null; }) : Promise.resolve(null);
          }
          return musicP;
        }).then(function (startMusic) {
          if (cancelled) return; startRec(); started = true; if (typeof startMusic === 'function') startMusic(); var tStart = performance.now(), lastP = 0;
          function drawImg(b, k, alpha) {
            var s = Math.max(P.w / b.width, P.h / b.height) * (S.zoom ? 1 + 0.1 * k : 1), w = b.width * s, h = b.height * s;
            cx.globalAlpha = alpha; cx.drawImage(b, (P.w - w) / 2, (P.h - h) / 2, w, h); cx.globalAlpha = 1;
          }
          function step() {
            if (done || cancelled) return; var sec = (performance.now() - tStart) / 1000;
            if (sec >= total) { onProgress && onProgress(1); return setTimeout(function () { try { rec.stop(); } catch (e) {} cleanup.forEach(function (fn) { try { fn(); } catch (e) {} }); try { wake && wake.release(); } catch (e) {} done = true; }, 300); }
            var i = Math.min(imgs.length - 1, Math.floor(sec / per)), lt = sec - i * per; cx.fillStyle = '#000'; cx.fillRect(0, 0, P.w, P.h);
            if (i > 0 && tr > 0 && lt < tr) { drawImg(imgs[i - 1], 1, 1); drawImg(imgs[i], lt / per, lt / tr); } else drawImg(imgs[i], lt / per, 1);
            gl.draw(cv, P.w, P.h, 'cover', Object.assign({}, job.fx, { fade: fadeAt(sec, total) }), textAlpha(sec, total));
            var p = sec / total; if (p - lastP > 0.004) { lastP = p; onProgress && onProgress(p); } requestAnimationFrame(step);
          }
          step();
        }).catch(function () { finishAll(new Error('UNSUPPORTED')); });
      }
    });
    return { promise: promise, cancel: function () { stopFn && stopFn(); } };
  }
  root.ASVid = { supported: supported, probe: probe, planCompress: planCompress, planEnhance: planEnhance, fxFrom: fxFrom, render: render, loadImg: loadImg, even: even, pickMime: pickMime };
})(window);
