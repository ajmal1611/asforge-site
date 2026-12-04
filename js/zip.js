/* Tiny ZIP writer (store only, which is right for images that are already compressed). */
(function (root) {
  'use strict';
  var T = null;
  function table() {
    if (T) return T; T = new Uint32Array(256);
    for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; T[n] = c >>> 0; }
    return T;
  }
  function crc32(u8) { var t = table(), c = 0xFFFFFFFF; for (var i = 0; i < u8.length; i++) c = t[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function unique(name, used) {
    var base = name, n = 1, dot = name.lastIndexOf('.'), stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
    while (used[name.toLowerCase()]) name = stem + ' (' + (++n) + ')' + ext;
    used[name.toLowerCase()] = 1; return name;
  }
  function build(entries) {
    var d = new Date(), time = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xFFFF;
    var date = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xFFFF;
    var enc = new TextEncoder(), used = {}, parts = [], central = [], offset = 0;
    return entries.reduce(function (chain, e) {
      return chain.then(function () {
        return e.blob.arrayBuffer().then(function (buf) {
          var data = new Uint8Array(buf), name = enc.encode(unique(e.name, used)), crc = crc32(data);
          var lh = new DataView(new ArrayBuffer(30));
          lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
          lh.setUint16(10, time, true); lh.setUint16(12, date, true); lh.setUint32(14, crc, true);
          lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
          parts.push(new Uint8Array(lh.buffer), name, data);
          var ch = new DataView(new ArrayBuffer(46));
          ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
          ch.setUint16(12, time, true); ch.setUint16(14, date, true); ch.setUint32(16, crc, true);
          ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, name.length, true);
          ch.setUint32(42, offset, true);
          central.push(new Uint8Array(ch.buffer), name);
          offset += 30 + name.length + data.length;
        });
      });
    }, Promise.resolve()).then(function () {
      var size = central.reduce(function (s, p) { return s + p.length; }, 0);
      var end = new DataView(new ArrayBuffer(22));
      end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
      end.setUint32(12, size, true); end.setUint32(16, offset, true);
      return new Blob(parts.concat(central, [new Uint8Array(end.buffer)]), { type: 'application/zip' });
    });
  }
  root.ASZip = { build: build };
})(window);
