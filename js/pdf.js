/* AS Forge minimal PDF writer: one JPEG per page. No libraries. */
(function (root) {
  'use strict';
  var enc = new TextEncoder();
  var SIZES = { a4: [595, 842], letter: [612, 792] };
  var MARGINS = { none: 0, s: 18, m: 36 };
  function f(n) { return (Math.round(n * 100) / 100).toString(); }
  /* pages: [{data:Uint8Array(JPEG), w, h}], o: {size, orient, margin} -> Blob */
  function build(pages, o) {
    o = o || {};
    var parts = [], offs = [], len = 0, nObj = 2 + pages.length * 3;
    function push(x) { var u = typeof x === 'string' ? enc.encode(x) : x; parts.push(u); len += u.length; }
    function begin(n) { offs[n] = len; push(n + ' 0 obj\n'); }
    push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    begin(1); push('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    var kids = []; for (var i = 0; i < pages.length; i++) kids.push((3 + i * 3) + ' 0 R');
    begin(2); push('<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + pages.length + ' >>\nendobj\n');
    var m = MARGINS[o.margin] != null ? MARGINS[o.margin] : 18;
    pages.forEach(function (p, i) {
      var pn = 3 + i * 3, cn = pn + 1, im = pn + 2, pw, ph, x, y, dw, dh;
      if (o.size === 'fit') {
        dw = p.w * 72 / 150; dh = p.h * 72 / 150; pw = dw + 2 * m; ph = dh + 2 * m; x = m; y = m;
      } else {
        var b = SIZES[o.size] || SIZES.a4, land = o.orient === 'landscape' || (o.orient !== 'portrait' && p.w > p.h);
        pw = land ? b[1] : b[0]; ph = land ? b[0] : b[1];
        var aw = pw - 2 * m, ah = ph - 2 * m, s = Math.min(aw / p.w, ah / p.h);
        dw = p.w * s; dh = p.h * s; x = (pw - dw) / 2; y = (ph - dh) / 2;
      }
      begin(pn); push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + f(pw) + ' ' + f(ph) + '] /Resources << /XObject << /Im0 ' + im + ' 0 R >> >> /Contents ' + cn + ' 0 R >>\nendobj\n');
      var c = 'q ' + f(dw) + ' 0 0 ' + f(dh) + ' ' + f(x) + ' ' + f(y) + ' cm /Im0 Do Q';
      begin(cn); push('<< /Length ' + c.length + ' >>\nstream\n' + c + '\nendstream\nendobj\n');
      begin(im); push('<< /Type /XObject /Subtype /Image /Width ' + p.w + ' /Height ' + p.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + p.data.length + ' >>\nstream\n');
      push(p.data); push('\nendstream\nendobj\n');
    });
    var xr = len, x2 = 'xref\n0 ' + (nObj + 1) + '\n0000000000 65535 f \n';
    for (var k = 1; k <= nObj; k++) x2 += ('0000000000' + offs[k]).slice(-10) + ' 00000 n \n';
    push(x2 + 'trailer\n<< /Size ' + (nObj + 1) + ' /Root 1 0 R >>\nstartxref\n' + xr + '\n%%EOF\n');
    return new Blob(parts, { type: 'application/pdf' });
  }
  root.ASPdf = { build: build };
})(window);
