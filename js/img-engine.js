/* AS Forge image engine.
   Runs inside a Web Worker (OffscreenCanvas) or on the main thread as a fallback. Never touches the network.
   Public API: ASImg.compress(file, opts, say, onThumb) -> { blob, name, meta } */
(function (root) {
  'use strict';
  var KB = 1000; // limits are counted with 1 KB = 1000 bytes, so results stay under the limit in both counting systems

  /* ---------- canvas helpers ---------- */
  function makeCanvas(w, h) {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
    var c = document.createElement('canvas'); c.width = w; c.height = h; return c;
  }
  function toBlob(c, mime, q) {
    if (c.convertToBlob) return c.convertToBlob({ type: mime, quality: q });
    return new Promise(function (res, rej) { c.toBlob(function (b) { b ? res(b) : rej(new Error('ENCODE')); }, mime, q); });
  }
  var _sup = {};
  function supports(mime) {
    if (mime in _sup) return Promise.resolve(_sup[mime]);
    return toBlob(makeCanvas(2, 2), mime, 0.8).then(function (b) { return (_sup[mime] = b.type === mime); }, function () { return (_sup[mime] = false); });
  }
  function decode(file) {
    return createImageBitmap(file, { imageOrientation: 'from-image' }).catch(function () {
      return createImageBitmap(file);
    }).catch(function () { throw new Error('UNSUPPORTED'); });
  }
  // Draw the bitmap at w x h. Big reductions are done in halving steps, which keeps text and edges sharp.
  function render(bmp, w, h, opaque) {
    var src = bmp, cw = bmp.width, ch = bmp.height;
    while (cw / 2 >= w && ch / 2 >= h) {
      var nw = Math.max(w, Math.round(cw / 2)), nh = Math.max(h, Math.round(ch / 2));
      var c2 = makeCanvas(nw, nh), x2 = c2.getContext('2d');
      x2.imageSmoothingQuality = 'high'; x2.drawImage(src, 0, 0, cw, ch, 0, 0, nw, nh);
      src = c2; cw = nw; ch = nh;
    }
    var c = makeCanvas(w, h), ctx = c.getContext('2d', { willReadFrequently: false });
    if (opaque) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); }
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, 0, 0, cw, ch, 0, 0, w, h);
    return c;
  }
  function detectAlpha(bmp) {
    var s = Math.min(1, 256 / Math.max(bmp.width, bmp.height));
    var w = Math.max(1, Math.round(bmp.width * s)), h = Math.max(1, Math.round(bmp.height * s));
    var c = makeCanvas(w, h), ctx = c.getContext('2d'); ctx.drawImage(bmp, 0, 0, w, h);
    var d = ctx.getImageData(0, 0, w, h).data;
    for (var i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
    return false;
  }

  /* ---------- palette PNG (colour quantiser + PNG writer, no libraries) ---------- */
  var _crc = null;
  function crcTable() {
    if (_crc) return _crc; _crc = new Uint32Array(256);
    for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; _crc[n] = c >>> 0; }
    return _crc;
  }
  function crc32(u8, start, end) {
    var t = crcTable(), c = 0xFFFFFFFF;
    for (var i = start; i < end; i++) c = t[(c ^ u8[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function deflate(u8) {
    var stream = new Blob([u8]).stream().pipeThrough(new CompressionStream('deflate'));
    return new Response(stream).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }
  function chunk(type, data) {
    var out = new Uint8Array(12 + data.length), dv = new DataView(out.buffer);
    dv.setUint32(0, data.length);
    for (var i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    dv.setUint32(8 + data.length, crc32(out, 4, 8 + data.length));
    return out;
  }

  // Histogram of colours, then median cut. Returns the palette and a lookup from colour bin to palette index.
  function buildPalette(rgba, nColors, hasAlpha) {
    var bits = hasAlpha ? 4 : 5, nch = hasAlpha ? 4 : 3, bins = 1 << (bits * nch);
    var cnt = new Uint32Array(bins), sum = [];
    for (var c = 0; c < nch; c++) sum.push(new Float64Array(bins));
    var n = rgba.length >> 2;
    for (var i = 0; i < n; i++) {
      var p = i << 2, r = rgba[p], g = rgba[p + 1], b = rgba[p + 2], a = rgba[p + 3];
      var key = hasAlpha ? (((r >> 4) << 12) | ((g >> 4) << 8) | ((b >> 4) << 4) | (a >> 4)) : (((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3));
      cnt[key]++; sum[0][key] += r; sum[1][key] += g; sum[2][key] += b; if (hasAlpha) sum[3][key] += a;
    }
    var ids = []; for (var k = 0; k < bins; k++) if (cnt[k]) ids.push(k);
    var mean = []; for (c = 0; c < nch; c++) { mean.push(new Float32Array(bins)); }
    for (k = 0; k < ids.length; k++) { var id = ids[k]; for (c = 0; c < nch; c++) mean[c][id] = sum[c][id] / cnt[id]; }
    var order = Int32Array.from(ids);
    function stats(bx) {
      var mn = [255, 255, 255, 255], mx = [0, 0, 0, 0], tot = 0;
      for (var j = bx.s; j < bx.e; j++) { var q = order[j]; tot += cnt[q]; for (var ch = 0; ch < nch; ch++) { var v = mean[ch][q]; if (v < mn[ch]) mn[ch] = v; if (v > mx[ch]) mx[ch] = v; } }
      var best = 0, br = -1; for (var ch2 = 0; ch2 < nch; ch2++) { var rg = mx[ch2] - mn[ch2]; if (rg > br) { br = rg; best = ch2; } }
      bx.count = tot; bx.ch = best; bx.range = br; return bx;
    }
    var boxes = [stats({ s: 0, e: order.length })];
    while (boxes.length < nColors) {
      var pick = -1, score = -1;
      for (var bi = 0; bi < boxes.length; bi++) {
        var bx = boxes[bi]; if (bx.e - bx.s < 2 || bx.range <= 0) continue;
        var sc = bx.range * Math.sqrt(bx.count); if (sc > score) { score = sc; pick = bi; }
      }
      if (pick < 0) break;
      var B = boxes[pick], m = mean[B.ch];
      order.subarray(B.s, B.e).sort(function (x, y) { return m[x] - m[y]; });
      var half = B.count / 2, acc = 0, cut = B.s + 1;
      for (var j = B.s; j < B.e - 1; j++) { acc += cnt[order[j]]; cut = j + 1; if (acc >= half) break; }
      boxes.splice(pick, 1, stats({ s: B.s, e: cut }), stats({ s: cut, e: B.e }));
    }
    var pal = new Uint8Array(boxes.length * 4), lut = new Int16Array(bins).fill(-1);
    for (var x = 0; x < boxes.length; x++) {
      var bb = boxes[x], tot = 0, acc4 = [0, 0, 0, 0];
      for (j = bb.s; j < bb.e; j++) { var q2 = order[j]; tot += cnt[q2]; lut[q2] = x; for (c = 0; c < nch; c++) acc4[c] += sum[c][q2]; }
      for (c = 0; c < 3; c++) pal[x * 4 + c] = Math.round(acc4[c] / tot);
      pal[x * 4 + 3] = hasAlpha ? Math.round(acc4[3] / tot) : 255;
    }
    return { pal: pal, lut: lut, hasAlpha: hasAlpha, bits: bits };
  }

  function mapPixels(rgba, w, h, P, dither) {
    var n = w * h, idx = new Uint8Array(n), hasA = P.hasAlpha, pal = P.pal, np = pal.length >> 2;
    function keyOf(r, g, b, a) { return hasA ? (((r >> 4) << 12) | ((g >> 4) << 8) | ((b >> 4) << 4) | (a >> 4)) : (((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)); }
    var near = new Int16Array(P.lut.length).fill(-1);
    function nearest(r, g, b, a) {
      var key = keyOf(r, g, b, a), v = near[key]; if (v >= 0) return v;
      var best = 0, bd = 1e12;
      for (var i = 0; i < np; i++) {
        var dr = r - pal[i * 4], dg = g - pal[i * 4 + 1], db = b - pal[i * 4 + 2], da = hasA ? a - pal[i * 4 + 3] : 0;
        var d = dr * dr + dg * dg + db * db + da * da; if (d < bd) { bd = d; best = i; }
      }
      return (near[key] = best);
    }
    if (!dither) {
      for (var i = 0; i < n; i++) {
        var p = i << 2, k = keyOf(rgba[p], rgba[p + 1], rgba[p + 2], rgba[p + 3]), v = P.lut[k];
        idx[i] = v >= 0 ? v : nearest(rgba[p], rgba[p + 1], rgba[p + 2], rgba[p + 3]);
      }
      return idx;
    }
    // Floyd-Steinberg error diffusion
    var nch = hasA ? 4 : 3, e0 = new Float32Array((w + 2) * nch), e1 = new Float32Array((w + 2) * nch);
    for (var y = 0; y < h; y++) {
      e1.fill(0);
      for (var x = 0; x < w; x++) {
        var q = (y * w + x) << 2, ex = (x + 1) * nch, c = [];
        for (var ch = 0; ch < nch; ch++) { var val = rgba[q + ch] + e0[ex + ch]; c[ch] = val < 0 ? 0 : val > 255 ? 255 : val; }
        var pi = nearest(c[0] | 0, c[1] | 0, c[2] | 0, hasA ? c[3] | 0 : 255); idx[y * w + x] = pi;
        for (ch = 0; ch < nch; ch++) {
          var err = c[ch] - pal[pi * 4 + ch];
          e0[ex + nch + ch] += err * 7 / 16; e1[ex - nch + ch] += err * 3 / 16; e1[ex + ch] += err * 5 / 16; e1[ex + nch + ch] += err / 16;
        }
      }
      var t = e0; e0 = e1; e1 = t;
    }
    return idx;
  }

  function writePng(w, h, idx, pal, hasAlpha) {
    var np = pal.length >> 2, raw = new Uint8Array((w + 1) * h);
    for (var y = 0; y < h; y++) raw.set(idx.subarray(y * w, (y + 1) * w), y * (w + 1) + 1);
    return deflate(raw).then(function (z) {
      var ihdr = new Uint8Array(13), dv = new DataView(ihdr.buffer);
      dv.setUint32(0, w); dv.setUint32(4, h); ihdr[8] = 8; ihdr[9] = 3;
      var plte = new Uint8Array(np * 3), trns = new Uint8Array(np);
      for (var i = 0; i < np; i++) { plte[i * 3] = pal[i * 4]; plte[i * 3 + 1] = pal[i * 4 + 1]; plte[i * 3 + 2] = pal[i * 4 + 2]; trns[i] = pal[i * 4 + 3]; }
      var parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('PLTE', plte)];
      if (hasAlpha) parts.push(chunk('tRNS', trns));
      parts.push(chunk('IDAT', z), chunk('IEND', new Uint8Array(0)));
      return new Blob(parts, { type: 'image/png' });
    });
  }

  function palettePng(canvas, nColors, hasAlpha, dither, cache) {
    var w = canvas.width, h = canvas.height;
    var data = canvas.getContext('2d').getImageData(0, 0, w, h).data;
    var hist = cache && cache.hist && cache.hist.n === nColors ? cache.hist : null;
    var P = buildPalette(data, nColors, hasAlpha);
    var idx = mapPixels(data, w, h, P, dither);
    return writePng(w, h, idx, P.pal, hasAlpha);
  }

  /* ---------- lossy search ---------- */
  function searchQuality(canvas, mime, target, qLo, qHi) {
    return toBlob(canvas, mime, qLo).then(function (low) {
      if (low.size > target) return { blob: low, q: qLo, fits: false };
      return toBlob(canvas, mime, qHi).then(function (top) {
        if (top.size <= target) return { blob: top, q: qHi, fits: true };
        var best = { blob: low, q: qLo, fits: true }, lo = qLo, hi = qHi, i = 0;
        function step() {
          if (i++ >= 7) return best;
          var mid = (lo + hi) / 2;
          return toBlob(canvas, mime, mid).then(function (m) {
            if (m.size <= target) { best = { blob: m, q: mid, fits: true }; lo = mid; } else hi = mid;
            return step();
          });
        }
        return step();
      });
    });
  }

  function fitLossy(bmp, W, H, scale, mime, target, opaque, say) {
    var floor = mime === 'image/webp' ? 0.55 : 0.6, hi = 0.92, pass = 0, last = null;
    function run() {
      var w = Math.max(1, Math.round(W * scale)), h = Math.max(1, Math.round(H * scale));
      say(pass ? 'Resizing to ' + w + '×' + h + '…' : 'Finding the best quality…');
      var canvas = render(bmp, w, h, opaque);
      return searchQuality(canvas, mime, target, floor, hi).then(function (r) {
        r.w = w; r.h = h; last = r;
        if (r.fits || Math.max(w, h) <= 48 || pass >= 11) return r;
        var f = Math.sqrt(target / r.blob.size) * 0.96; f = Math.min(0.9, Math.max(0.45, f));
        scale *= f; pass++;
        if (Math.max(W, H) * scale < 480) floor = 0.3;
        return run();
      });
    }
    return run();
  }

  function fitLossyFixed(bmp, W, H, scale, mime, q, opaque) {
    var w = Math.max(1, Math.round(W * scale)), h = Math.max(1, Math.round(H * scale));
    return toBlob(render(bmp, w, h, opaque), mime, q).then(function (b) { return { blob: b, q: q, fits: true, w: w, h: h }; });
  }

  function fitPng(bmp, W, H, scale, alpha, target, quality, say, allowShrink) {
    var ladder = target ? [256, 128, 64, 32, 16] : [quality >= 0.9 ? 0 : quality >= 0.7 ? 256 : quality >= 0.5 ? 128 : quality >= 0.3 ? 64 : 32];
    var pass = 0;
    function run() {
      var w = Math.max(1, Math.round(W * scale)), h = Math.max(1, Math.round(H * scale));
      var canvas = render(bmp, w, h, false), li = 0, best = null;
      function tryNext() {
        if (li >= ladder.length) return Promise.resolve(best);
        var n = ladder[li++];
        say(n ? 'Reducing colours to ' + n + '…' : 'Re-encoding…');
        var p = n ? palettePng(canvas, n, alpha, n <= 64) : toBlob(canvas, 'image/png');
        return p.then(function (blob) {
          best = { blob: blob, w: w, h: h, colors: n, fits: !target || blob.size <= target };
          if (best.fits) return best;
          return tryNext();
        });
      }
      return tryNext().then(function (r) {
        if (r.fits || !allowShrink || Math.max(w, h) <= 48 || pass >= 11) return r;
        scale *= Math.min(0.9, Math.max(0.45, Math.sqrt(target / r.blob.size) * 0.96)); pass++;
        return run();
      });
    }
    return run();
  }

  /* ---------- quality estimate (PSNR on a small copy) ---------- */
  function psnr(bmp, blob) {
    return createImageBitmap(blob).then(function (rb) {
      var s = Math.min(1, 320 / Math.max(bmp.width, bmp.height));
      var w = Math.max(1, Math.round(bmp.width * s)), h = Math.max(1, Math.round(bmp.height * s));
      function px(src) {
        var c = makeCanvas(w, h), x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h);
        x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, w, h); return x.getImageData(0, 0, w, h).data;
      }
      var a = px(bmp), b = px(rb), mse = 0, n = 0;
      for (var i = 0; i < a.length; i += 4) { for (var c = 0; c < 3; c++) { var d = a[i + c] - b[i + c]; mse += d * d; n++; } }
      if (rb.close) rb.close();
      mse /= n; return mse < 0.01 ? 99 : 10 * Math.log10(65025 / mse);
    }).catch(function () { return null; });
  }
  function thumb(bmp, size) {
    var s = Math.min(1, size / Math.max(bmp.width, bmp.height));
    var w = Math.max(1, Math.round(bmp.width * s)), h = Math.max(1, Math.round(bmp.height * s));
    return toBlob(render(bmp, w, h, true), 'image/jpeg', 0.7);
  }

  /* ---------- main entry ---------- */
  var EXT = { 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/png': 'png' };
  function baseName(n) { return String(n || 'image').replace(/\.[^.]*$/, '').replace(/[\\/:*?"<>|]+/g, '_') || 'image'; }
  function label(kb) { return kb >= 1000 ? (kb / 1000) + 'mb' : kb + 'kb'; }

  function compress(file, o, say, onThumb) {
    say = say || function () {};
    var inType = file.type || '', target = o.mode === 'target' ? Math.round(o.targetKB * KB) : 0;
    var bmp, W, H, alpha = false, mime, note = '', converted = false;
    say('Reading image…');
    return decode(file).then(function (b) {
      bmp = b; W = b.width; H = b.height;
      if (onThumb) return thumb(bmp, 160).then(function (t) { onThumb(t); });
    }).then(function () {
      alpha = inType === 'image/jpeg' ? false : detectAlpha(bmp);
      return Promise.all([supports('image/webp'), typeof CompressionStream !== 'undefined']);
    }).then(function (caps) {
      var canWebp = caps[0], canPng = caps[1], fmt = o.format || 'auto';
      if (fmt === 'jpeg') mime = 'image/jpeg';
      else if (fmt === 'webp') { mime = canWebp ? 'image/webp' : 'image/jpeg'; if (!canWebp) note = 'This browser cannot save WebP, so JPG was used.'; }
      else if (fmt === 'png') mime = 'image/png';
      else if (inType === 'image/png' || inType === 'image/gif') mime = 'image/png';
      else if (inType === 'image/webp' && canWebp) mime = 'image/webp';
      else mime = alpha ? (canWebp ? 'image/webp' : 'image/png') : 'image/jpeg';
      var scale = o.maxDim && Math.max(W, H) > o.maxDim ? o.maxDim / Math.max(W, H) : 1;
      var keep = false;
      if (fmt === 'auto' && scale === 1) {
        if (target && file.size <= target && (mime === inType)) keep = true;
      }
      if (keep) return { kept: true, note: 'Already under the target, so your original was kept.', w: W, h: H, blob: file };
      var jobP;
      if (mime === 'image/png') {
        var usePalette = canPng;
        if (!usePalette) { mime = 'image/jpeg'; note = 'This browser cannot reduce PNG colours, so JPG was used.'; }
        else jobP = fitPng(bmp, W, H, scale, alpha, target, o.quality, say, fmt === 'png').then(function (r) {
          if (target && !r.fits && fmt === 'auto') {
            mime = alpha && canWebp ? 'image/webp' : 'image/jpeg'; converted = true;
            return null;
          }
          r.mime = 'image/png'; return r;
        });
      }
      if (!jobP) jobP = Promise.resolve(null);
      return jobP.then(function (r) {
        if (r) return r;
        var opaque = mime === 'image/jpeg';
        var p = target ? fitLossy(bmp, W, H, scale, mime, target, opaque, say) : fitLossyFixed(bmp, W, H, scale, mime, o.quality, opaque);
        return p.then(function (x) { x.mime = mime; return x; });
      });
    }).then(function (r) {
      if (r.kept) return r;
      if (converted) note = 'A PNG cannot reach this size, so it was saved as ' + (r.mime === 'image/webp' ? 'WebP' : 'JPG') + '.';
      if (!target && o.format === 'auto' && r.blob.size >= file.size && r.w === W && r.h === H) {
        return { kept: true, note: 'This file is already well optimised, so your original was kept.', w: W, h: H, blob: file };
      }
      if (!target && r.mime === 'image/png' && !note && r.blob.size > file.size && inType !== 'image/png') note = 'PNG files are larger than JPG for photos. Choose JPG or WebP to make it smaller.';
      if (target && !r.fits) note = 'Could not get below the target without making the picture tiny. This is the smallest result.';
      return r;
    }).then(function (r) {
      var mt = r.kept ? inType : r.mime;
      var meta = { inW: W, inH: H, outW: r.w, outH: r.h, inSize: file.size, outSize: r.blob.size, mime: mt, kept: !!r.kept, fits: r.kept ? true : (target ? r.fits : true), note: r.note || note, colors: r.colors || 0, q: r.q || 0 };
      var name = r.kept ? file.name : baseName(file.name) + (target ? '-' + label(o.targetKB) : '-compressed') + '.' + (EXT[mt] || 'jpg');
      if (r.kept) { meta.psnr = null; return { blob: r.blob, name: name, meta: meta }; }
      say('Checking quality…');
      return psnr(bmp, r.blob).then(function (p) { meta.psnr = p; return { blob: r.blob, name: name, meta: meta }; });
    }).then(function (out) { if (bmp && bmp.close) bmp.close(); return out; }, function (e) { if (bmp && bmp.close) bmp.close(); throw e; });
  }

  /* ---------- resize / convert ---------- */
  function hexOk(c) { return /^#[0-9a-fA-F]{6}$/.test(c || '') ? c : '#ffffff'; }
  function resize(file, o, say, onThumb) {
    say = say || function () {};
    var inType = file.type || '', bmp, W, H;
    say('Reading image…');
    return decode(file).then(function (b) {
      bmp = b; W = b.width; H = b.height;
      if (onThumb) return thumb(bmp, 160).then(function (t) { onThumb(t); });
    }).then(function () {
      return supports('image/webp');
    }).then(function (canWebp) {
      var fmt = o.format || 'auto', mime;
      if (fmt === 'jpeg') mime = 'image/jpeg';
      else if (fmt === 'png') mime = 'image/png';
      else if (fmt === 'webp') mime = canWebp ? 'image/webp' : 'image/jpeg';
      else if (inType === 'image/png') mime = 'image/png';
      else if (inType === 'image/webp' && canWebp) mime = 'image/webp';
      else mime = (inType === 'image/jpeg' || !detectAlpha(bmp)) ? 'image/jpeg' : 'image/png';
      var note = fmt === 'webp' && !canWebp ? 'This browser cannot save WebP, so JPG was used.' : '';
      var tw, th, fit = o.fit || 'inside', bg = hexOk(o.bg);
      if (o.mode === 'percent') {
        var p = Math.max(1, Math.min(400, +o.percent || 100)) / 100; tw = Math.max(1, Math.round(W * p)); th = Math.max(1, Math.round(H * p)); fit = 'stretch';
      } else {
        var w = Math.round(+o.w || 0), h = Math.round(+o.h || 0);
        if (!w && !h) { tw = W; th = H; fit = 'stretch'; }
        else if (w && !h) { tw = w; th = Math.max(1, Math.round(H * w / W)); fit = 'stretch'; }
        else if (!w && h) { th = h; tw = Math.max(1, Math.round(W * h / H)); fit = 'stretch'; }
        else { tw = w; th = h; }
      }
      if (tw > 12000 || th > 12000 || tw * th > 100e6) throw new Error('TOOBIG');
      var sc, canvas;
      if (fit === 'inside') {
        sc = Math.min(tw / W, th / H); if (o.noEnlarge) sc = Math.min(1, sc); tw = Math.max(1, Math.round(W * sc)); th = Math.max(1, Math.round(H * sc));
        canvas = render(bmp, tw, th, mime === 'image/jpeg');
        if (mime === 'image/jpeg') { /* render() already filled white */ }
      } else if (fit === 'stretch') {
        canvas = render(bmp, tw, th, mime === 'image/jpeg');
      } else {
        sc = fit === 'cover' ? Math.max(tw / W, th / H) : Math.min(tw / W, th / H);
        var sw = Math.max(1, Math.round(W * sc)), sh = Math.max(1, Math.round(H * sc));
        var scaled = render(bmp, sw, sh, false);
        canvas = makeCanvas(tw, th); var ctx = canvas.getContext('2d');
        if (fit === 'pad' || mime === 'image/jpeg') { ctx.fillStyle = bg; ctx.fillRect(0, 0, tw, th); }
        ctx.drawImage(scaled, Math.round((tw - sw) / 2), Math.round((th - sh) / 2));
      }
      if (canvas.width > W || canvas.height > H) note = note || 'Enlarged: a picture can look softer when it is made bigger.';
      var q = Math.min(0.98, Math.max(0.3, +o.quality || 0.85));
      return toBlob(canvas, mime, q).then(function (blob) {
        var ext = EXT[mime] || 'jpg', oext = (String(file.name).split('.').pop() || '').toLowerCase().replace('jpeg', 'jpg');
        var same = canvas.width === W && canvas.height === H;
        var name = baseName(file.name) + (same ? (ext === oext ? '-copy' : '') : '-' + canvas.width + 'x' + canvas.height) + '.' + ext;
        return { blob: blob, name: name, meta: { inW: W, inH: H, outW: canvas.width, outH: canvas.height, inSize: file.size, outSize: blob.size, mime: mime, kept: false, fits: true, note: note, colors: 0, q: q, psnr: null } };
      });
    }).then(function (out) { if (bmp && bmp.close) bmp.close(); return out; }, function (e) { if (bmp && bmp.close) bmp.close(); throw e; });
  }

  /* ---------- prepare one picture for a PDF page ---------- */
  function pdfprep(file, o, say, onThumb) {
    var bmp;
    return decode(file).then(function (b) {
      bmp = b; if (onThumb) return thumb(bmp, 120).then(function (t) { onThumb(t); });
    }).then(function () {
      var W = bmp.width, H = bmp.height, s = Math.min(1, (o.maxDim || 2480) / Math.max(W, H));
      var w = Math.max(1, Math.round(W * s)), h = Math.max(1, Math.round(H * s));
      return toBlob(render(bmp, w, h, true), 'image/jpeg', o.quality || 0.85).then(function (b) {
        return { blob: b, name: file.name, meta: { w: w, h: h, inW: W, inH: H, inSize: file.size, outSize: b.size } };
      });
    }).then(function (out) { if (bmp && bmp.close) bmp.close(); return out; }, function (e) { if (bmp && bmp.close) bmp.close(); throw e; });
  }

  /* ---------- sharp enlarging (not AI): stepwise smooth scaling + unsharp mask ---------- */
  function boxBlur(src, w, h, r) {
    var tmp = new Uint8ClampedArray(src.length), out = new Uint8ClampedArray(src.length), d = r * 2 + 1, x, y, c, i, acc;
    for (c = 0; c < 3; c++) {
      for (y = 0; y < h; y++) {
        var row = y * w * 4 + c; acc = 0;
        for (x = -r; x <= r; x++) acc += src[row + Math.min(w - 1, Math.max(0, x)) * 4];
        for (x = 0; x < w; x++) {
          tmp[row + x * 4] = acc / d;
          acc += src[row + Math.min(w - 1, x + r + 1) * 4] - src[row + Math.max(0, x - r) * 4];
        }
      }
      for (x = 0; x < w; x++) {
        var col = x * 4 + c; acc = 0;
        for (y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w * 4 + col];
        for (y = 0; y < h; y++) {
          out[y * w * 4 + col] = acc / d;
          acc += tmp[Math.min(h - 1, y + r + 1) * w * 4 + col] - tmp[Math.max(0, y - r) * w * 4 + col];
        }
      }
    }
    return out;
  }
  function unsharp(canvas, amount, radius) {
    var w = canvas.width, h = canvas.height, ctx = canvas.getContext('2d'), img = ctx.getImageData(0, 0, w, h), d = img.data;
    var b1 = boxBlur(d, w, h, radius), b2 = boxBlur(b1, w, h, radius), b3 = boxBlur(b2, w, h, radius), i, c, v;
    for (i = 0; i < d.length; i += 4) for (c = 0; c < 3; c++) { v = d[i + c] + amount * (d[i + c] - b3[i + c]); d[i + c] = v < 0 ? 0 : v > 255 ? 255 : v; }
    ctx.putImageData(img, 0, 0);
  }
  /* ---------- pro enlarging (not AI): Lanczos resampling + adaptive detail + clarity + haze removal + portrait softening ---------- */
  function lz(x) { if (x === 0) return 1; if (x <= -3 || x >= 3) return 0; var px = Math.PI * x; return 3 * Math.sin(px) * Math.sin(px / 3) / (px * px); }
  function weights(sSize, dSize) {
    var sc = dSize / sSize, idx = new Int32Array(dSize * 6), wt = new Float32Array(dSize * 6), i, k;
    for (i = 0; i < dSize; i++) {
      var c = (i + 0.5) / sc - 0.5, l = Math.floor(c) - 2, sum = 0;
      for (k = 0; k < 6; k++) { var w = lz(l + k - c); wt[i * 6 + k] = w; sum += w; idx[i * 6 + k] = Math.min(sSize - 1, Math.max(0, l + k)); }
      for (k = 0; k < 6; k++) wt[i * 6 + k] /= sum;
    }
    return { idx: idx, wt: wt };
  }
  function lanczos(src, sw, sh, dw, dh) {
    var wx = weights(sw, dw), wy = weights(sh, dh), tmp = new Float32Array(dw * sh * 4), out = new Uint8ClampedArray(dw * dh * 4), x, y, k, c;
    for (y = 0; y < sh; y++) for (x = 0; x < dw; x++) {
      var o = (y * dw + x) * 4;
      for (c = 0; c < 4; c++) { var a = 0; for (k = 0; k < 6; k++) a += wx.wt[x * 6 + k] * src[(y * sw + wx.idx[x * 6 + k]) * 4 + c]; tmp[o + c] = a; }
    }
    for (y = 0; y < dh; y++) for (x = 0; x < dw; x++) {
      var o2 = (y * dw + x) * 4;
      for (c = 0; c < 4; c++) { var b = 0; for (k = 0; k < 6; k++) b += wy.wt[y * 6 + k] * tmp[(wy.idx[y * 6 + k] * dw + x) * 4 + c]; out[o2 + c] = b; }
    }
    return out;
  }

  /* ---------- Stage-1 quality upgrades ---------- */
  function area(src, sw, sh, dw, dh) { /* exact area-average downsample of RGBA bytes -> float RGB */
    var sx = sw / dw, sy = sh / dh, tmp = new Float32Array(dw * sh * 3), out = new Float32Array(dw * dh * 3), x, y, i, j, a, b, w, r, g, bl, p;
    for (y = 0; y < sh; y++) for (x = 0; x < dw; x++) {
      a = x * sx; b = a + sx; r = g = bl = 0;
      for (i = Math.floor(a); i < Math.min(sw, Math.ceil(b)); i++) { w = Math.min(b, i + 1) - Math.max(a, i); p = (y * sw + i) * 4; r += src[p] * w; g += src[p + 1] * w; bl += src[p + 2] * w; }
      p = (y * dw + x) * 3; tmp[p] = r / sx; tmp[p + 1] = g / sx; tmp[p + 2] = bl / sx;
    }
    for (x = 0; x < dw; x++) for (y = 0; y < dh; y++) {
      a = y * sy; b = a + sy; r = g = bl = 0;
      for (j = Math.floor(a); j < Math.min(sh, Math.ceil(b)); j++) { w = Math.min(b, j + 1) - Math.max(a, j); p = (j * dw + x) * 3; r += tmp[p] * w; g += tmp[p + 1] * w; bl += tmp[p + 2] * w; }
      p = (y * dw + x) * 3; out[p] = r / sy; out[p + 1] = g / sy; out[p + 2] = bl / sy;
    }
    return out;
  }
  function lanczosF(src, sw, sh, dw, dh) { /* Lanczos3 on float RGB (signed values allowed) */
    var wx = weights(sw, dw), wy = weights(sh, dh), tmp = new Float32Array(dw * sh * 3), out = new Float32Array(dw * dh * 3), x, y, k, c, o, a;
    for (y = 0; y < sh; y++) for (x = 0; x < dw; x++) { o = (y * dw + x) * 3; for (c = 0; c < 3; c++) { a = 0; for (k = 0; k < 6; k++) a += wx.wt[x * 6 + k] * src[(y * sw + wx.idx[x * 6 + k]) * 3 + c]; tmp[o + c] = a; } }
    for (y = 0; y < dh; y++) for (x = 0; x < dw; x++) { o = (y * dw + x) * 3; for (c = 0; c < 3; c++) { a = 0; for (k = 0; k < 6; k++) a += wy.wt[y * 6 + k] * tmp[(wy.idx[y * 6 + k] * dw + x) * 3 + c]; out[o + c] = a; } }
    return out;
  }
  /* iterative back-projection: makes the enlarged picture agree with the original pixels, which restores real edge detail without halos */
  function backproject(U, tw, th, S, W, H, iters, lam) {
    var it, i, n = W * H, E = new Float32Array(n * 3), D, up, c, v;
    for (it = 0; it < iters; it++) {
      D = area(U, tw, th, W, H);
      for (i = 0; i < n; i++) { E[i * 3] = S[i * 4] - D[i * 3]; E[i * 3 + 1] = S[i * 4 + 1] - D[i * 3 + 1]; E[i * 3 + 2] = S[i * 4 + 2] - D[i * 3 + 2]; }
      D = null; up = lanczosF(E, W, H, tw, th);
      for (i = 0; i < tw * th; i++) for (c = 0; c < 3; c++) { v = U[i * 4 + c] + lam * up[i * 3 + c]; U[i * 4 + c] = v < 0 ? 0 : v > 255 ? 255 : v; }
      up = null;
    }
  }
  function blur1(src, w, h, r) { /* single plane box blur x3 */
    var cur = src, pass, x, y, d = r * 2 + 1;
    for (pass = 0; pass < 3; pass++) {
      var t = new Float32Array(cur.length), o = new Float32Array(cur.length), acc;
      for (y = 0; y < h; y++) { acc = 0; for (x = -r; x <= r; x++) acc += cur[y * w + Math.min(w - 1, Math.max(0, x))]; for (x = 0; x < w; x++) { t[y * w + x] = acc / d; acc += cur[y * w + Math.min(w - 1, x + r + 1)] - cur[y * w + Math.max(0, x - r)]; } }
      for (x = 0; x < w; x++) { acc = 0; for (y = -r; y <= r; y++) acc += t[Math.min(h - 1, Math.max(0, y)) * w + x]; for (y = 0; y < h; y++) { o[y * w + x] = acc / d; acc += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x]; } }
      cur = o;
    }
    return cur;
  }
  function small(d, w, h, f) { /* luma + skin planes at 1/f scale */
    var sw = Math.max(1, Math.floor(w / f)), sh = Math.max(1, Math.floor(h / f)), L = new Float32Array(sw * sh), K = new Float32Array(sw * sh), x, y, i, j;
    for (y = 0; y < sh; y++) for (x = 0; x < sw; x++) {
      var r = 0, g = 0, b = 0, n = 0;
      for (j = 0; j < f; j += Math.max(1, f >> 1)) for (i = 0; i < f; i += Math.max(1, f >> 1)) { var q = (Math.min(h - 1, y * f + j) * w + Math.min(w - 1, x * f + i)) * 4; r += d[q]; g += d[q + 1]; b += d[q + 2]; n++; }
      r /= n; g /= n; b /= n; L[y * sw + x] = 0.299 * r + 0.587 * g + 0.114 * b;
      var cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b, cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
      K[y * sw + x] = (cb > 77 && cb < 127 && cr > 133 && cr < 173 && r > 60 && r > b) ? 1 : 0;
    }
    return { w: sw, h: sh, L: L, K: K };
  }
  function bil(p, pw, ph, x, y, w, h) { var fx = Math.min(pw - 1, Math.max(0, x * pw / w - 0.5)), fy = Math.min(ph - 1, Math.max(0, y * ph / h - 0.5)), x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(pw - 1, x0 + 1), y1 = Math.min(ph - 1, y0 + 1), tx = fx - x0, ty = fy - y0; return (p[y0 * pw + x0] * (1 - tx) + p[y0 * pw + x1] * tx) * (1 - ty) + (p[y1 * pw + x0] * (1 - tx) + p[y1 * pw + x1] * tx) * ty; }
  function autoLevels(d) {
    var hist = new Uint32Array(256), i, n = 0; for (i = 0; i < d.length; i += 4) { hist[(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) | 0]++; n++; }
    var lo = 0, hi = 255, a = 0; for (i = 0; i < 256; i++) { a += hist[i]; if (a > n * 0.004) { lo = i; break; } } a = 0; for (i = 255; i >= 0; i--) { a += hist[i]; if (a > n * 0.004) { hi = i; break; } }
    if (hi - lo < 40) return; lo = Math.min(lo, 60); hi = Math.max(hi, 195); var sc = 255 / (hi - lo), lut = new Uint8ClampedArray(256); for (i = 0; i < 256; i++) lut[i] = (i - lo) * sc;
    for (i = 0; i < d.length; i += 4) { d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]]; }
  }
  function denoise(d, w, h, t) { /* light edge-preserving blur */
    var o = new Uint8ClampedArray(d), k = 1 / (t * t * 2), x, y, c, q, nb = [-4, 4, -w * 4, w * 4];
    for (y = 1; y < h - 1; y++) for (x = 1; x < w - 1; x++) { q = (y * w + x) * 4; for (c = 0; c < 3; c++) { var v = d[q + c], s = v, ws = 1, n; for (n = 0; n < 4; n++) { var u = d[q + nb[n] + c], df = u - v, wg = Math.exp(-df * df * k); s += u * wg; ws += wg; } o[q + c] = s / ws; } }
    d.set(o);
  }
  var PRESETS = { natural: { amt: 0.7, clar: 0.18 }, crisp: { amt: 1.1, clar: 0.3 }, ultra: { amt: 1.6, clar: 0.42 } };
  function enhance(img, w, h, o, say) {
    var d = img.data, i, c, n = w * h, P = PRESETS[o.detail] || PRESETS.crisp, amt = P.amt * (o.amtScale == null ? 1 : o.amtScale), clar = P.clar * (o.amtScale == null ? 1 : o.amtScale), portrait = o.portrait ? 1 : 0;
    if (o.haze) { say('Removing haze…'); autoLevels(d); }
    say('Sharpening details…');
    var rs = w > 2600 ? 2 : 1, b = boxBlur(boxBlur(boxBlur(d, w, h, rs), w, h, rs), w, h, rs);
    var f = 4, sm = small(d, w, h, f), big = blur1(sm.L, sm.w, sm.h, Math.max(2, Math.round(Math.max(w, h) / f / 60)));
    var skin = portrait ? blur1(sm.K, sm.w, sm.h, 2) : null, bs = null;
    if (portrait) { say('Softening skin…'); bs = boxBlur(boxBlur(boxBlur(d, w, h, rs + 1), w, h, rs + 1), w, h, rs + 1); }
    var ov = o.ringOv == null ? 10 : o.ringOv, rowB = [null, null, null], ringOn = ov >= 0;
    function rowCopy(yy) { yy = yy < 0 ? 0 : yy >= h ? h - 1 : yy; return new Uint8ClampedArray(d.subarray(yy * w * 4, (yy + 1) * w * 4)); }
    if (ringOn) { rowB[0] = rowCopy(-1); rowB[1] = rowCopy(0); rowB[2] = rowCopy(1); }
    for (var y = 0; y < h; y++) {
      var cy = y;
      if (ringOn && y > 0) { rowB[0] = rowB[1]; rowB[1] = rowB[2]; rowB[2] = rowCopy(y + 1); }
      for (var x = 0; x < w; x++) {
        i = (y * w + x) * 4;
        var ox = i - y * w * 4, xl = ox > 0 ? ox - 4 : ox, xr = ox < (w - 1) * 4 ? ox + 4 : ox, lo0 = [0, 0, 0], hi0 = [0, 0, 0];
        if (ringOn) for (c = 0; c < 3; c++) { var mn = 255, mx = 0, rr, q2, rv; for (rr = 0; rr < 3; rr++) { q2 = rowB[rr]; rv = q2[xl + c]; if (rv < mn) mn = rv; if (rv > mx) mx = rv; rv = q2[ox + c]; if (rv < mn) mn = rv; if (rv > mx) mx = rv; rv = q2[xr + c]; if (rv < mn) mn = rv; if (rv > mx) mx = rv; } lo0[c] = mn - ov; hi0[c] = mx + ov; }
        var dl = 0.299 * (d[i] - b[i]) + 0.587 * (d[i + 1] - b[i + 1]) + 0.114 * (d[i + 2] - b[i + 2]), m = dl < 0 ? -dl : dl;
        var t = (m - 2) / 12; t = t < 0 ? 0 : t > 1 ? 1 : t; var ge = t * t * (3 - 2 * t), a = amt * (0.25 + 0.75 * ge);
        var lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2], cl = clar * (lum - bil(big, sm.w, sm.h, x, cy, w, h)), sw = 1;
        if (portrait) { var k = bil(skin, sm.w, sm.h, x, cy, w, h); k = k < 0 ? 0 : k > 1 ? 1 : k; sw = 1 - 0.55 * k * (1 - ge); a *= (1 - 0.5 * k * (1 - ge)); for (c = 0; c < 3; c++) { var base = d[i + c] * (1 - 0.5 * k * (1 - ge)) + bs[i + c] * (0.5 * k * (1 - ge)); var dd = a * (d[i + c] - b[i + c]); dd = dd < -45 ? -45 : dd > 45 ? 45 : dd; var v = base + dd + cl * 0.6; if (ringOn) { if (v < lo0[c]) v = lo0[c]; else if (v > hi0[c]) v = hi0[c]; } d[i + c] = v < 0 ? 0 : v > 255 ? 255 : v; } }
        else { for (c = 0; c < 3; c++) { var dd2 = a * (d[i + c] - b[i + c]); dd2 = dd2 < -45 ? -45 : dd2 > 45 ? 45 : dd2; var v2 = d[i + c] + dd2 + cl; if (ringOn) { if (v2 < lo0[c]) v2 = lo0[c]; else if (v2 > hi0[c]) v2 = hi0[c]; } d[i + c] = v2 < 0 ? 0 : v2 > 255 ? 255 : v2; } }
      }
    }
  }
  function upscale(file, o, say, onThumb) {
    say = say || function () {};
    var inType = file.type || '', bmp, W, H;
    say('Reading image…');
    return decode(file).then(function (b) {
      bmp = b; W = b.width; H = b.height;
      if (onThumb) return thumb(bmp, 160).then(function (t) { onThumb(t); });
    }).then(function () { return supports('image/webp'); }).then(function (canWebp) {
      var sz = String(o.size || o.factor || '2'), cap = 50e6, note = '', f;
      if (sz === '4k') { var target = 3840, long = Math.max(W, H); f = long >= target ? 1 : target / long; if (f === 1) note = 'This picture is already 4K or bigger, so it was only cleaned and sharpened.'; }
      else f = Math.max(1, Math.min(8, +sz || 2));
      if (W * f * H * f > cap) { var f2 = Math.floor(Math.sqrt(cap / (W * H)) * 100) / 100; if (f2 < 1.1) throw new Error('TOOBIG'); note = 'Made ' + f2 + 'x instead of ' + (Math.round(f * 100) / 100) + 'x so it fits in this browser.'; f = f2; }
      var tw = Math.round(W * f), th = Math.round(H * f), fmt = o.format || 'auto', mime;
      if (fmt === 'jpeg') mime = 'image/jpeg'; else if (fmt === 'png') mime = 'image/png'; else if (fmt === 'webp') mime = canWebp ? 'image/webp' : 'image/jpeg';
      else mime = inType === 'image/png' ? 'image/png' : 'image/jpeg';
      var c0 = makeCanvas(W, H), x0 = c0.getContext('2d', { willReadFrequently: true }); x0.drawImage(bmp, 0, 0);
      var src = x0.getImageData(0, 0, W, H);
      if (o.denoise) { say('Cleaning noise…'); denoise(src.data, W, H, 14); }
      say('Enlarging to ' + tw + '×' + th + '…');
      var srcD = src.data, out = f === 1 ? srcD : lanczos(srcD, W, H, tw, th);
      if (f > 1 && o.backproject !== false && tw * th <= 12e6) { say('Restoring real detail…'); try { backproject(out, tw, th, srcD, W, H, o.bpIter || 3, o.bpLam == null ? 1 : o.bpLam); if (o.amtScale == null) o.amtScale = 0.5; } catch (e) { /* not enough memory on this device: skip this step */ } }
      srcD = null; src = null;
      var img = new ImageData(out, tw, th);
      if (o.detail !== 'off') enhance(img, tw, th, o, say);
      var cv = makeCanvas(tw, th), cx = cv.getContext('2d'); if (mime === 'image/jpeg') { cx.fillStyle = '#fff'; cx.fillRect(0, 0, tw, th); var tmpc = makeCanvas(tw, th); tmpc.getContext('2d').putImageData(img, 0, 0); cx.drawImage(tmpc, 0, 0); } else cx.putImageData(img, 0, 0);
      say('Saving…');
      return toBlob(cv, mime, Math.min(0.98, Math.max(0.5, +o.quality || 0.93))).then(function (blob) {
        var ext = EXT[mime] || 'jpg';
        return { blob: blob, name: baseName(file.name) + '-' + (sz === '4k' ? '4k' : (Math.round(f * 100) / 100) + 'x') + '-' + tw + 'x' + th + '.' + ext,
          meta: { inW: W, inH: H, outW: tw, outH: th, inSize: file.size, outSize: blob.size, mime: mime, kept: false, fits: true, note: note, colors: 0, q: 0, psnr: null, grow: true } };
      });
    }).then(function (out) { if (bmp && bmp.close) bmp.close(); return out; }, function (e) { if (bmp && bmp.close) bmp.close(); throw e; });
  }

  function run(kind, file, o, say, onThumb) {
    if (kind === 'doc') return root.ASDoc.reduce(file, o, say);
    if (kind === 'pdfc') return root.ASPdfShrink.shrink(file, o, say);
    return (kind === 'resize' ? resize : kind === 'pdfprep' ? pdfprep : kind === 'upscale' ? upscale : compress)(file, o, say, onThumb);
  }

  root.ASImg = { compress: compress, resize: resize, upscale: upscale, pdfprep: pdfprep, run: run, supports: supports };
})(typeof self !== 'undefined' ? self : this);
