/* AS Forge document reducer: shrinks the pictures inside .docx, .pptx and .xlsx files. Runs in the browser only. */
(function (root) {
  'use strict';
  var LEVELS = { balanced: { d: 2000, q: 0.82 }, small: { d: 1400, q: 0.7 }, smallest: { d: 1000, q: 0.55 } };
  var MAX_FILE = 200e6, MAX_ENTRIES = 20000, dec = new TextDecoder('utf-8'), enc = new TextEncoder();
  var T = null;
  function crc32(u8) {
    if (!T) { T = new Uint32Array(256); for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; T[n] = c >>> 0; } }
    var r = 0xFFFFFFFF; for (var i = 0; i < u8.length; i++) r = T[(r ^ u8[i]) & 255] ^ (r >>> 8); return (r ^ 0xFFFFFFFF) >>> 0;
  }
  function readZip(buf) {
    var dv = new DataView(buf), u8 = new Uint8Array(buf), eocd = -1;
    for (var i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('NOTZIP');
    var n = dv.getUint16(eocd + 10, true), off = dv.getUint32(eocd + 16, true);
    if (n === 0xFFFF || off === 0xFFFFFFFF) throw new Error('ZIP64');
    if (n > MAX_ENTRIES) throw new Error('TOOMANY');
    var out = [], p = off;
    for (var k = 0; k < n; k++) {
      if (p + 46 > buf.byteLength || dv.getUint32(p, true) !== 0x02014b50) throw new Error('NOTZIP');
      var flags = dv.getUint16(p + 8, true), method = dv.getUint16(p + 10, true), time = dv.getUint16(p + 12, true), date = dv.getUint16(p + 14, true);
      var crc = dv.getUint32(p + 16, true), csz = dv.getUint32(p + 20, true), usz = dv.getUint32(p + 24, true);
      var nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
      var name = dec.decode(u8.subarray(p + 46, p + 46 + nl));
      if (flags & 1) throw new Error('ENCRYPTED');
      if (lo + 30 > buf.byteLength) throw new Error('NOTZIP');
      var lnl = dv.getUint16(lo + 26, true), lel = dv.getUint16(lo + 28, true), ds = lo + 30 + lnl + lel;
      if (ds + csz > buf.byteLength) throw new Error('NOTZIP');
      out.push({ name: name, method: method, time: time, date: date, crc: crc, csz: csz, usz: usz, flags: flags & 0x0800, raw: u8.subarray(ds, ds + csz), dir: /\/$/.test(name) });
      p += 46 + nl + el + cl;
    }
    return out;
  }
  function inflate(raw) {
    var ds = new DecompressionStream('deflate-raw');
    return new Response(new Blob([raw]).stream().pipeThrough(ds)).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }
  function writeZip(entries) {
    var parts = [], central = [], off = 0;
    entries.forEach(function (e) {
      var nm = enc.encode(e.name), lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, e.method, true); lh.setUint16(10, e.time, true); lh.setUint16(12, e.date, true);
      lh.setUint32(14, e.crc, true); lh.setUint32(18, e.raw.length, true); lh.setUint32(22, e.usz, true); lh.setUint16(26, nm.length, true); lh.setUint16(28, 0, true);
      parts.push(new Uint8Array(lh.buffer), nm, e.raw);
      var ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, e.method, true); ch.setUint16(12, e.time, true); ch.setUint16(14, e.date, true);
      ch.setUint32(16, e.crc, true); ch.setUint32(20, e.raw.length, true); ch.setUint32(24, e.usz, true); ch.setUint16(28, nm.length, true); ch.setUint32(42, off, true);
      central.push(new Uint8Array(ch.buffer), nm);
      off += 30 + nm.length + e.raw.length;
    });
    var cs = 0; central.forEach(function (c) { cs += c.length; });
    var end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true); end.setUint32(12, cs, true); end.setUint32(16, off, true);
    return new Blob(parts.concat(central, [new Uint8Array(end.buffer)]));
  }
  var MIME = { docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  function reduce(file, o, say) {
    say = say || function () {};
    var m = /\.(docx|pptx|xlsx)$/i.exec(file.name || ''); if (!m) return Promise.reject(new Error('UNSUPPORTED'));
    if (file.size > MAX_FILE) return Promise.reject(new Error('TOOBIG'));
    var ext = m[1].toLowerCase(), lv = LEVELS[o.level] || LEVELS.balanced;
    say('Opening document…');
    return file.arrayBuffer().then(function (buf) {
      var entries = readZip(buf), total = 0; entries.forEach(function (e) { total += e.usz; });
      if (total > 2e9) throw new Error('TOOBIG');
      var imgs = entries.filter(function (e) { return !e.dir && /^(word|ppt|xl)\/media\/[^\/]+\.(jpe?g|png)$/i.test(e.name) && e.usz > 30000; });
      var done = 0, changed = 0;
      return imgs.reduce(function (chain, e) {
        return chain.then(function () {
          say('Shrinking picture ' + (++done) + ' of ' + imgs.length + '…');
          return (e.method === 0 ? Promise.resolve(e.raw) : inflate(e.raw)).then(function (data) {
            var isPng = /\.png$/i.test(e.name), f = new File([data], e.name.split('/').pop(), { type: isPng ? 'image/png' : 'image/jpeg' });
            return ASImg.resize(f, { mode: 'px', w: lv.d, h: lv.d, fit: 'inside', noEnlarge: true, format: 'auto', quality: lv.q }).then(function (r) {
              if (r.blob.size < data.length * 0.95) {
                return r.blob.arrayBuffer().then(function (b) { var u = new Uint8Array(b); e.raw = u; e.method = 0; e.usz = u.length; e.crc = crc32(u); changed++; });
              }
            });
          }).catch(function () { /* leave this picture as it was */ });
        });
      }, Promise.resolve()).then(function () {
        say('Saving…');
        var blob = writeZip(entries), keep = blob.size >= file.size;
        var out = keep ? new Blob([buf]) : blob;
        var base = String(file.name).replace(/\.[^.]*$/, '').replace(/[\\/:*?"<>|]+/g, '_');
        var note = imgs.length === 0 ? 'No large pictures were found, so this file is mostly text and is already small.' : keep ? 'We could not make this one smaller, so the original is kept.' : changed + ' of ' + imgs.length + ' large pictures were shrunk.';
        return { blob: new Blob([out], { type: MIME[ext] }), name: base + (keep ? '-copy' : '-smaller') + '.' + ext, meta: { inSize: file.size, outSize: out.size, kept: keep, fits: true, note: note, mime: MIME[ext], line: imgs.length + ' large picture' + (imgs.length === 1 ? '' : 's') + ' checked' } };
      });
    });
  }
  root.ASDoc = { reduce: reduce };
})(typeof self !== 'undefined' ? self : this);
