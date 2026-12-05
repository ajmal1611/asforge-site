/* AS Forge PDF shrinker: re-compresses the large pictures inside a PDF. Runs in the browser only; no PDF library.
   It handles ordinary PDFs (scans, photos, exports). PDFs with encryption or packed object streams are refused safely. */
(function (root) {
  'use strict';
  var LADDER = [{ d: 2400, q: 0.8 }, { d: 1800, q: 0.7 }, { d: 1400, q: 0.6 }, { d: 1100, q: 0.5 }, { d: 900, q: 0.42 }, { d: 700, q: 0.35 }, { d: 550, q: 0.3 }];
  var START = { balanced: 1, small: 3, smallest: 5 }, MAX_FILE = 200e6, MIN_IMG = 20000;
  function toStr(u8) { var out = [], n = 16384; for (var i = 0; i < u8.length; i += n) out.push(String.fromCharCode.apply(null, u8.subarray(i, i + n))); return out.join(''); }
  function toBytes(s) { var u = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255; return u; }
  function jpegComps(u8) {
    var i = 2; while (i + 9 < u8.length) {
      if (u8[i] !== 0xFF) return 0; var m = u8[i + 1];
      if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) return u8[i + 9];
      if (m === 0xD8 || (m >= 0xD0 && m <= 0xD7) || m === 0x01) { i += 2; continue; }
      i += 2 + ((u8[i + 2] << 8) | u8[i + 3]);
    } return 0;
  }
  function parse(u8, str) {
    if (str.indexOf('/ObjStm') >= 0) throw new Error('PACKED');
    if (/\/Encrypt\s/.test(str.slice(-4096)) || /\/Encrypt\s*\d+\s+\d+\s+R/.test(str.slice(-4096))) throw new Error('ENCRYPTED');
    var objs = {}, order = [], re = /(?:^|[\r\n\s>\]])(\d{1,7})\s+(\d{1,5})\s+obj\b/g, m, SRE = /(?<!end)stream(?:\r\n|\n|\r)/g;
    while ((m = re.exec(str))) {
      var num = +m[1], start = m.index + m[0].length - (m[1].length + m[2].length + 4 + (m[0].length - m[0].trimStart().length === 0 ? 0 : 0));
      start = str.indexOf(m[1], m.index); var after = re.lastIndex, e1 = str.indexOf('endobj', after); if (e1 < 0) e1 = str.length;
      SRE.lastIndex = after; var sm = SRE.exec(str), o = { num: num, gen: +m[2], start: start, dict: '', stream: null };
      if (sm && sm.index < e1) {
        var ds = sm.index + sm[0].length, dict = str.slice(after, sm.index), L = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(dict), de = -1;
        if (L && ds + +L[1] <= str.length && /^\s*endstream/.test(str.substr(ds + +L[1], 12))) de = ds + +L[1];
        if (de < 0) { var es = str.indexOf('endstream', ds); if (es < 0) continue; de = es; if (str.charAt(de - 1) === '\n') de--; if (str.charAt(de - 1) === '\r') de--; }
        o.dict = dict; o.stream = [ds, de]; var es2 = str.indexOf('endstream', de); e1 = str.indexOf('endobj', es2 < 0 ? de : es2); if (e1 < 0) e1 = str.length;
      } else o.dict = str.slice(after, e1);
      o.end = e1 + 6; re.lastIndex = o.end;
      if (!objs[num]) order.push(num); objs[num] = o;
    }
    return { objs: objs, order: order };
  }
  function trailerInfo(str, P) {
    var t = str.lastIndexOf('trailer'), txt = t >= 0 ? str.slice(t, str.indexOf('startxref', t) > 0 ? str.indexOf('startxref', t) : t + 2000) : '', root = /\/Root\s+(\d+)\s+(\d+)\s+R/.exec(txt);
    var info = /\/Info\s+(\d+)\s+(\d+)\s+R/.exec(txt), id = /\/ID\s*\[[^\]]*\]/.exec(txt);
    if (!root) {
      P.order.forEach(function (n) { var o = P.objs[n]; if (/\/Type\s*\/XRef/.test(o.dict)) { var r = /\/Root\s+(\d+)\s+(\d+)\s+R/.exec(o.dict); if (r) { root = r; info = /\/Info\s+(\d+)\s+(\d+)\s+R/.exec(o.dict); id = /\/ID\s*\[[^\]]*\]/.exec(o.dict); } } });
    }
    if (!root) P.order.forEach(function (n) { if (/\/Type\s*\/Catalog/.test(P.objs[n].dict)) root = [0, n, P.objs[n].gen]; });
    if (!root) throw new Error('UNSUPPORTED_PDF');
    return { root: root[1] + ' ' + root[2] + ' R', info: info ? info[1] + ' ' + info[2] + ' R' : '', id: id ? id[0] : '' };
  }
  function candidates(u8, str, P) {
    var out = [];
    P.order.forEach(function (n) {
      var o = P.objs[n]; if (!o.stream || o.stream[1] - o.stream[0] < MIN_IMG) return; var d = o.dict;
      if (!/\/Subtype\s*\/Image\b/.test(d) || /\/ImageMask\s+true/.test(d) || /\/Mask\b/.test(d) || /\/Decode\s*\[/.test(d) || /\/JPXDecode|\/CCITT|\/JBIG2/.test(d)) return;
      var w = /\/Width\s+(\d+)/.exec(d), h = /\/Height\s+(\d+)/.exec(d); if (!w || !h) return;
      var f = /\/Filter\s*(\[[^\]]*\]|\/\w+)/.exec(d); if (!f) return; var fl = f[1].replace(/[\[\]\s]/g, '');
      var bpc = /\/BitsPerComponent\s+(\d+)/.exec(d), cs = /\/ColorSpace\s*(\[[^\]]*\]|\d+\s+\d+\s+R|\/\w+)/.exec(d);
      var csTxt = cs ? cs[1] : '', kind = null;
      if (fl === '/DCTDecode') {
        var comps = jpegComps(u8.subarray(o.stream[0], o.stream[1])); if (comps !== 1 && comps !== 3) return;
        if (!/^\/Device(RGB|Gray)$/.test(csTxt) && !/^\[\s*\/ICCBased\s+\d+\s+\d+\s+R\s*\]$/.test(csTxt)) return; kind = 'dct';
      } else if (fl === '/FlateDecode' && !/\/DecodeParms/.test(d) && bpc && +bpc[1] === 8 && /^\/Device(RGB|Gray)$/.test(csTxt)) kind = csTxt === '/DeviceRGB' ? 'rgb' : 'gray';
      else return;
      out.push({ o: o, kind: kind, w: +w[1], h: +h[1] });
    });
    return out;
  }
  function inflateZ(u8) {
    return new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }
  function mk(w, h) { if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h); var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function encodeImage(u8, str, c, step) {
    var raw = u8.subarray(c.o.stream[0], c.o.stream[1]), p;
    if (c.kind === 'dct') p = createImageBitmap(new Blob([raw], { type: 'image/jpeg' }));
    else p = inflateZ(raw).then(function (px) {
      var n = c.kind === 'rgb' ? 3 : 1; if (px.length < c.w * c.h * n) throw new Error('SHORT');
      var id = new ImageData(c.w, c.h), d = id.data, i, j;
      if (n === 3) for (i = 0, j = 0; i < c.w * c.h; i++) { d[j++] = px[i * 3]; d[j++] = px[i * 3 + 1]; d[j++] = px[i * 3 + 2]; d[j++] = 255; }
      else for (i = 0, j = 0; i < c.w * c.h; i++) { var v = px[i]; d[j++] = v; d[j++] = v; d[j++] = v; d[j++] = 255; }
      return createImageBitmap(id);
    });
    return p.then(function (bmp) {
      var s = Math.min(1, step.d / Math.max(bmp.width, bmp.height)), w = Math.max(1, Math.round(bmp.width * s)), h = Math.max(1, Math.round(bmp.height * s));
      var cv = mk(w, h), x = cv.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.imageSmoothingQuality = 'high'; x.drawImage(bmp, 0, 0, w, h); if (bmp.close) bmp.close();
      return (cv.convertToBlob ? cv.convertToBlob({ type: 'image/jpeg', quality: step.q }) : new Promise(function (r) { cv.toBlob(r, 'image/jpeg', step.q); })).then(function (b) { return b.arrayBuffer().then(function (ab) { return { data: new Uint8Array(ab), w: w, h: h }; }); });
    });
  }
  function newDict(dict, r) {
    return dict.replace(/\/Length\s+\d+(\s+\d+\s+R)?/, '/Length ' + r.data.length).replace(/\/Width\s+\d+/, '/Width ' + r.w).replace(/\/Height\s+\d+/, '/Height ' + r.h)
      .replace(/\/Filter\s*(\[[^\]]*\]|\/\w+)/, '/Filter /DCTDecode').replace(/\/DecodeParms\s*(<<[^>]*>>|\[[^\]]*\]|null)/, '')
      .replace(/\/ColorSpace\s*(\[[^\]]*\]|\d+\s+\d+\s+R|\/\w+)/, '/ColorSpace /DeviceRGB').replace(/\/BitsPerComponent\s+\d+/, '/BitsPerComponent 8');
  }
  function build(u8, str, P, T, repl) {
    var parts = [], len = 0, offs = {}, hdr = /^%PDF-\d\.\d/.exec(str.slice(0, 1024)), max = 0;
    function push(x) { var b = typeof x === 'string' ? toBytes(x) : x; parts.push(b); len += b.length; }
    push((hdr ? hdr[0] : '%PDF-1.5') + '\n%\xE2\xE3\xCF\xD3\n');
    P.order.forEach(function (n) {
      var o = P.objs[n]; if (/\/Type\s*\/XRef/.test(o.dict) || /\/Linearized\s/.test(o.dict)) return;
      offs[n] = len; if (n > max) max = n; var r = repl[n];
      if (r) { push(n + ' ' + o.gen + ' obj'); push(newDict(o.dict, r)); push('stream\n'); push(r.data); push('\nendstream\nendobj\n'); }
      else { push(u8.subarray(o.start, o.end)); push('\n'); }
    });
    var xr = len, x = 'xref\n0 ' + (max + 1) + '\n0000000000 65535 f \n';
    for (var k = 1; k <= max; k++) x += offs[k] != null ? ('0000000000' + offs[k]).slice(-10) + ' 00000 n \n' : '0000000000 00000 f \n';
    push(x + 'trailer\n<< /Size ' + (max + 1) + ' /Root ' + T.root + (T.info ? ' /Info ' + T.info : '') + (T.id ? ' ' + T.id : '') + ' >>\nstartxref\n' + xr + '\n%%EOF\n');
    return new Blob(parts, { type: 'application/pdf' });
  }
  function shrink(file, o, say) {
    say = say || function () {};
    if (file.size > MAX_FILE) return Promise.reject(new Error('TOOBIG'));
    say('Reading PDF…');
    return file.arrayBuffer().then(function (buf) {
      var u8 = new Uint8Array(buf); if (toStr(u8.subarray(0, 1024)).indexOf('%PDF-') < 0) throw new Error('UNSUPPORTED');
      var str = toStr(u8), P = parse(u8, str), T = trailerInfo(str, P), C = candidates(u8, str, P);
      var target = o.mode === 'target' ? Math.max(10, +o.targetKB || 0) * 1000 : 0, i0 = target ? 0 : (START[o.level] != null ? START[o.level] : 1);
      if (!C.length) return { blob: file, name: file.name, meta: { inSize: file.size, outSize: file.size, kept: true, fits: !target || file.size <= target, note: 'No large pictures were found, so this PDF is mostly text and is already small.', line: '0 large pictures', mime: 'application/pdf', keepName: true } };
      var best = null;
      function attempt(k) {
        var step = LADDER[k], repl = {}, done = 0;
        return C.reduce(function (chain, c) {
          return chain.then(function () {
            say('Shrinking picture ' + (++done) + ' of ' + C.length + (k > i0 ? ' (smaller pass)' : '') + '…');
            return encodeImage(u8, str, c, step).then(function (r) { if (r.data.length < (c.o.stream[1] - c.o.stream[0]) * 0.9) repl[c.o.num] = r; }, function () {});
          });
        }, Promise.resolve()).then(function () {
          var blob = build(u8, str, P, T, repl); best = { blob: blob, n: Object.keys(repl).length };
          if (target && blob.size > target && k + 1 < LADDER.length) return attempt(k + 1);
        });
      }
      return attempt(i0).then(function () {
        var keep = best.blob.size >= file.size * 0.97, out = keep ? file : best.blob;
        var base = String(file.name).replace(/\.[^.]*$/, '').replace(/[\\/:*?"<>|]+/g, '_');
        var note = keep ? 'We could not make this one smaller, so the original is kept.' : best.n + ' of ' + C.length + ' large pictures were shrunk.';
        if (target && out.size > target) note += ' It is still above your limit: the text and layout take the rest.';
        return { blob: out, name: base + (keep ? '-copy' : '-smaller') + '.pdf', meta: { inSize: file.size, outSize: out.size, kept: keep, fits: !target || out.size <= target, note: note, line: C.length + ' large picture' + (C.length === 1 ? '' : 's') + ' found', mime: 'application/pdf' } };
      });
    });
  }
  root.ASPdfShrink = { shrink: shrink };
})(typeof self !== 'undefined' ? self : this);
