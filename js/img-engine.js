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
  var SHARP = { off: 0, light: 0.6, medium: 1.0, strong: 1.6 };
  function upscale(file, o, say, onThumb) {
    say = say || function () {};
    var inType = file.type || '', bmp, W, H;
    say('Reading image…');
    return decode(file).then(function (b) {
      bmp = b; W = b.width; H = b.height;
      if (onThumb) return thumb(bmp, 160).then(function (t) { onThumb(t); });
    }).then(function () { return supports('image/webp'); }).then(function (canWebp) {
      var f = Math.max(1, Math.min(8, +o.factor || 2)), cap = 50e6, note = '';
      if (W * f * H * f > cap) { var f2 = Math.floor(Math.sqrt(cap / (W * H)) * 100) / 100; if (f2 < 1.25) throw new Error('TOOBIG'); note = 'Made ' + f2 + 'x instead of ' + f + 'x so it fits in this browser.'; f = f2; }
      var tw = Math.round(W * f), th = Math.round(H * f), fmt = o.format || 'auto', mime;
      if (fmt === 'jpeg') mime = 'image/jpeg'; else if (fmt === 'png') mime = 'image/png'; else if (fmt === 'webp') mime = canWebp ? 'image/webp' : 'image/jpeg';
      else mime = inType === 'image/png' ? 'image/png' : 'image/jpeg';
      say('Enlarging…');
      var cur = bmp, cw = W, ch = H, canvas = null, first = true;
      while (cw < tw || ch < th) {
        var nw = Math.min(tw, Math.round(cw * 1.6)), nh = Math.min(th, Math.round(ch * 1.6));
        if (nw === cw && nh === ch) break;
        var c2 = makeCanvas(nw, nh), x2 = c2.getContext('2d');
        if (first && o.denoise) { try { x2.filter = 'blur(0.5px)'; } catch (e) {} }
        x2.imageSmoothingQuality = 'high'; x2.drawImage(cur, 0, 0, cw, ch, 0, 0, nw, nh);
        cur = c2; cw = nw; ch = nh; canvas = c2; first = false;
      }
      if (!canvas) canvas = render(bmp, tw, th, false);
      var amt = SHARP[o.sharpness] != null ? SHARP[o.sharpness] : SHARP.medium;
      if (amt > 0) { say('Sharpening…'); unsharp(canvas, amt, f >= 3 ? 2 : 1); }
      if (mime === 'image/jpeg') { var c3 = makeCanvas(canvas.width, canvas.height), x3 = c3.getContext('2d'); x3.fillStyle = '#fff'; x3.fillRect(0, 0, c3.width, c3.height); x3.drawImage(canvas, 0, 0); canvas = c3; }
      return toBlob(canvas, mime, Math.min(0.98, Math.max(0.5, +o.quality || 0.92))).then(function (blob) {
        var ext = EXT[mime] || 'jpg';
        return { blob: blob, name: baseName(file.name) + '-' + (Math.round(f * 100) / 100) + 'x-' + canvas.width + 'x' + canvas.height + '.' + ext,
          meta: { inW: W, inH: H, outW: canvas.width, outH: canvas.height, inSize: file.size, outSize: blob.size, mime: mime, kept: false, fits: true, note: note, colors: 0, q: 0, psnr: null, grow: true } };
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
