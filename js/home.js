/* AS Forge motion kit. No libraries. Add data attributes to your HTML and these effects switch on:
   data-reveal   fade and rise when scrolled into view (data-d="1..6" staggers)
   data-split    headline words slide up one by one
   data-lit      paragraph words light up as you scroll
   data-count    number counts up (data-dec, data-pre, data-suf)
   data-tilt     card tilts toward the pointer
   data-magnetic button leans toward the pointer
   data-par      parallax drift (value = strength, for example 0.15)
   data-prog     sets --p (0 to 1) while the element crosses the screen
   data-pin      sticky story: sets --pin (0 to 1) and data-step on the element (data-steps="3")
   .spot         soft light that follows the pointer
   Everything switches off when the visitor prefers reduced motion. */
(function () {
  'use strict';
  var d = document, de = d.documentElement, rm = matchMedia('(prefers-reduced-motion: reduce)').matches, fine = matchMedia('(hover:hover) and (pointer:fine)').matches;
  de.classList.add('js'); if (rm) de.classList.add('rm');
  function $$(s, r) { return Array.prototype.slice.call((r || d).querySelectorAll(s)); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* ----- palettes ----- */
  var PAL = [['violet', 'Nebula', '#9D71E8'], ['aqua', 'Aqua', '#0F969C'], ['emerald', 'Emerald', '#2F9C79'], ['rose', 'Rose', '#E0457F'], ['slate', 'Slate', '#6DA5C0'], ['mono', 'Mono', '#D9D9D9'], ['pastel', 'Pastel', '#E8909F']];
  var KEY = 'asf-theme';
  function getTheme() { return de.getAttribute('data-theme') || ''; }
  function setTheme(k, save) {
    if (k && k !== 'violet') de.setAttribute('data-theme', k); else de.removeAttribute('data-theme');
    if (save) { try { localStorage.setItem(KEY, k); } catch (e) {} }
    $$('.sw button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-k') === k)); });
    d.dispatchEvent(new CustomEvent('asm-theme'));
  }
  try { var saved = localStorage.getItem(KEY); if (saved !== null && PAL.some(function (p) { return p[0] === saved; })) { if (saved && saved !== 'violet') de.setAttribute('data-theme', saved); else de.removeAttribute('data-theme'); } } catch (e) {}
  function buildSwitcher() {
    if (d.querySelector('.sw')) return;
    var s = d.createElement('div'); s.className = 'sw'; s.setAttribute('role', 'group'); s.setAttribute('aria-label', 'Colour palette');
    s.innerHTML = '<span>Palette</span>';
    PAL.forEach(function (p) {
      var b = d.createElement('button'); b.type = 'button'; b.setAttribute('data-k', p[0]); b.style.setProperty('--c', p[2]); b.setAttribute('aria-label', p[1] + ' palette'); b.title = p[1];
      b.addEventListener('click', function () { setTheme(p[0], true); }); s.appendChild(b);
    });
    d.body.appendChild(s); setTheme(getTheme(), false);
    if (d.body.hasAttribute('data-back')) { var a = d.createElement('a'); a.className = 'back'; a.href = d.body.getAttribute('data-back'); a.textContent = 'All templates'; d.body.appendChild(a); }
  }

  /* ----- colour helper for canvas and WebGL: ASM.rgb('--a1') -> [r,g,b] 0..255 ----- */
  var probe;
  function rgb(v) {
    if (!probe) { probe = d.createElement('i'); probe.style.cssText = 'position:absolute;width:0;height:0;visibility:hidden'; d.body.appendChild(probe); }
    probe.style.color = 'var(' + v + ')';
    var c = getComputedStyle(probe).color, m;
    if ((m = c.match(/color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/))) return [m[1] * 255, m[2] * 255, m[3] * 255];
    if ((m = c.match(/rgba?\(([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/))) return [+m[1], +m[2], +m[3]];
    return [128, 128, 128];
  }
  window.ASM = { reduced: rm, fine: fine, rgb: rgb, theme: getTheme, onTheme: function (fn) { d.addEventListener('asm-theme', fn); } };

  /* ----- reveal, split, count ----- */
  function setup() {
    buildSwitcher();
    $$('[data-split]').forEach(function (el) {
      var t = el.textContent.replace(/\s+/g, ' ').trim(), words = t.split(' ');
      el.setAttribute('aria-label', t); el.innerHTML = '';
      words.forEach(function (w, i) {
        var s = d.createElement('span'); s.className = 'w'; s.setAttribute('aria-hidden', 'true');
        var n = d.createElement('i'); n.textContent = w; n.style.setProperty('--i', i); s.appendChild(n); el.appendChild(s); if (i < words.length - 1) el.appendChild(d.createTextNode(' '));
      });
    });
    var lits = $$('[data-lit]');
    lits.forEach(function (el) {
      var t = el.textContent.replace(/\s+/g, ' ').trim(); el.setAttribute('aria-label', t); el.innerHTML = '';
      t.split(' ').forEach(function (w, i, a) { var s = d.createElement('span'); s.className = 'lw'; s.setAttribute('aria-hidden', 'true'); s.textContent = w; el.appendChild(s); if (i < a.length - 1) el.appendChild(d.createTextNode(' ')); });
      el._w = $$('.lw', el);
    });
    var targets = $$('[data-reveal],[data-split],[data-count]');
    $$('[data-d]').forEach(function (e) { e.style.setProperty('--d', e.getAttribute('data-d')); });
    function run(el) {
      el.classList.add('in');
      if (el.hasAttribute('data-count') && !rm) count(el);
    }
    if (!('IntersectionObserver' in window) || rm) { targets.forEach(function (e) { e.classList.add('in'); }); }
    else {
      var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { run(e.target); io.unobserve(e.target); } }); }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
      targets.forEach(function (e) { io.observe(e); });
    }
    lits.forEach(function (el) { el._lit = true; });
  }
  function count(el) {
    var end = parseFloat(el.getAttribute('data-count')), dec = +(el.getAttribute('data-dec') || 0), pre = el.getAttribute('data-pre') || '', suf = el.getAttribute('data-suf') || '', t0 = performance.now(), dur = 1500;
    function f(now) { var p = clamp((now - t0) / dur, 0, 1), e = p === 1 ? 1 : 1 - Math.pow(2, -10 * p); el.textContent = pre + (end * e).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) + suf; if (p < 1) requestAnimationFrame(f); }
    requestAnimationFrame(f);
  }

  /* ----- pointer effects ----- */
  function pointer() {
    $$('.spot').forEach(function (el) { el.addEventListener('pointermove', function (e) { var r = el.getBoundingClientRect(); el.style.setProperty('--mx', (e.clientX - r.left) + 'px'); el.style.setProperty('--my', (e.clientY - r.top) + 'px'); }); });
    if (!fine || rm) return;
    $$('[data-tilt]').forEach(function (el) {
      el.addEventListener('pointermove', function (e) { var r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5; el.style.transition = 'transform .08s linear'; el.style.transform = 'perspective(900px) rotateX(' + (-y * 9).toFixed(2) + 'deg) rotateY(' + (x * 11).toFixed(2) + 'deg) translateZ(0)'; });
      el.addEventListener('pointerleave', function () { el.style.transition = 'transform .5s cubic-bezier(.2,.7,.2,1)'; el.style.transform = ''; });
    });
    $$('[data-magnetic]').forEach(function (el) {
      el.addEventListener('pointermove', function (e) { var r = el.getBoundingClientRect(); el.style.transform = 'translate3d(' + ((e.clientX - r.left - r.width / 2) * .28).toFixed(1) + 'px,' + ((e.clientY - r.top - r.height / 2) * .35).toFixed(1) + 'px,0)'; });
      el.addEventListener('pointerleave', function () { el.style.transform = ''; });
    });
  }

  /* ----- scroll-linked values ----- */
  var progs, pins, pars, lits2, ticking = false;
  function frame() {
    ticking = false; var vh = innerHeight;
    progs.forEach(function (el) { var r = el.getBoundingClientRect(); if (r.bottom < -300 || r.top > vh + 300) return; el.style.setProperty('--p', clamp((vh - r.top) / (vh + r.height), 0, 1).toFixed(4)); });
    pins.forEach(function (el) {
      var r = el.getBoundingClientRect(), span = r.height - vh; if (span <= 0 || r.bottom < -300 || r.top > vh + 300) return;
      var p = clamp(-r.top / span, 0, 1), n = +(el.getAttribute('data-steps') || 0);
      el.style.setProperty('--pin', p.toFixed(4)); if (n) el.setAttribute('data-step', String(Math.min(n - 1, Math.floor(p * n))));
    });
    if (!rm) pars.forEach(function (el) { var r = el.getBoundingClientRect(); if (r.bottom < -300 || r.top > vh + 300) return; el.style.setProperty('--py', ((r.top + r.height / 2 - vh / 2) * -(+el.getAttribute('data-par') || .1)).toFixed(1) + 'px'); });
    lits2.forEach(function (el) {
      var r = el.getBoundingClientRect(), p = clamp((vh * .85 - r.top) / (vh * .55 + r.height * .6), 0, 1), k = Math.round(p * el._w.length);
      if (rm) k = el._w.length; el._w.forEach(function (w, i) { w.classList.toggle('on', i < k); });
    });
  }
  function req() { if (!ticking) { ticking = true; requestAnimationFrame(frame); } }
  function start() {
    setup(); pointer();
    progs = $$('[data-prog]'); pins = $$('[data-pin]'); pars = $$('[data-par]'); lits2 = $$('[data-lit]');
    pars.forEach(function (e) { e.style.translate = '0 var(--py,0px)'; });
    addEventListener('scroll', req, { passive: true }); addEventListener('resize', req); frame();
  }
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', start); else start();
})();

/* Lumen: a full-screen fragment shader (domain-warped noise) tinted by the current palette.
   It follows the pointer, drifts with scroll, pauses when the tab is hidden, and draws one still frame for reduced motion. */
(function () {
  'use strict';
  var cv = document.getElementById('gl');
  var gl = null; try { gl = cv.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' }); } catch (e) {}
  if (!gl) { document.documentElement.classList.add('nogl'); cv.remove(); return; }
  var VS = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
  var FS = [
    '#ifdef GL_FRAGMENT_PRECISION_HIGH', 'precision highp float;', '#else', 'precision mediump float;', '#endif',
    'uniform vec2 r;uniform float t;uniform vec2 m;uniform float s;uniform vec3 c0;uniform vec3 c1;uniform vec3 c2;uniform vec3 c3;',
    'float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}',
    'float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1.,0.)),f.x),mix(h(i+vec2(0.,1.)),h(i+vec2(1.,1.)),f.x),f.y);}',
    'float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=a*n(p);p=p*2.02+vec2(1.7,9.2);a*=.5;}return v;}',
    'void main(){',
    ' vec2 uv=gl_FragCoord.xy/r;vec2 p=(gl_FragCoord.xy-.5*r)/r.y;vec2 mm=(m-.5*r)/r.y;',
    ' float d=length(p-mm);p+=(p-mm)*.22*exp(-d*3.2);p.y+=s*.35;',
    ' float tt=t*.07;',
    ' vec2 q=vec2(fbm(p*1.5+tt),fbm(p*1.5+vec2(5.2,1.3)-tt));',
    ' vec2 w=vec2(fbm(p*1.5+3.*q+vec2(1.7,9.2)+tt*1.4),fbm(p*1.5+3.*q+vec2(8.3,2.8)-tt));',
    ' float f=fbm(p*1.5+3.*w);',
    ' vec3 col=mix(c0,c1,smoothstep(.15,.7,f));',
    ' col=mix(col,c2,smoothstep(.35,.95,length(q))*.85);',
    ' col=mix(col,c3,smoothstep(.55,1.1,w.x*f*2.)*.7);',
    ' col+=c3*.2*exp(-d*d*9.);',
    ' col*=1.-.4*dot(uv-.5,uv-.5)*2.;',
    ' col+=(h(gl_FragCoord.xy+t)-.5)*.018;',
    ' gl_FragColor=vec4(col,1.);}'
  ].join('\n');
  function sh(type, src) { var o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) { throw new Error(gl.getShaderInfoLog(o)); } return o; }
  var prog;
  try { prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('link'); }
  catch (e) { document.documentElement.classList.add('nogl'); cv.remove(); return; }
  gl.useProgram(prog);
  var buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  var loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  var U = {}; ['r', 't', 'm', 's', 'c0', 'c1', 'c2', 'c3'].forEach(function (k) { U[k] = gl.getUniformLocation(prog, k); });
  function mix(a, b, k) { return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]; }
  function colours() {
    var bg = ASM.rgb('--bg0'), pn = ASM.rgb('--pn'), a2 = ASM.rgb('--a2'), a3 = ASM.rgb('--a3'), a1 = ASM.rgb('--a1');
    var c = [bg, mix(bg, pn, .85), mix(pn, a2, .45), mix(mix(a3, a1, .35), pn, .4)];
    c.forEach(function (v, i) { gl.uniform3f(U['c' + i], v[0] / 255, v[1] / 255, v[2] / 255); });
  }
  var cache = null;
  function drift(t) {
    if (ASM.reduced) return;
    if (!cache) cache = { bg: ASM.rgb('--bg0'), pn: ASM.rgb('--pn'), a1: ASM.rgb('--a1'), a2: ASM.rgb('--a2'), a3: ASM.rgb('--a3'), a4: ASM.rgb('--a4') };
    var bg = cache.bg, pn = cache.pn, a1 = cache.a1, a2 = cache.a2, a3 = cache.a3, a4 = cache.a4;
    var k = .5 + .5 * Math.sin(t * .11), j = .5 + .5 * Math.sin(t * .07 + 2);
    var c = [bg, mix(bg, pn, .85), mix(pn, a2, .38 + k * .2), mix(mix(a3, a4, j), pn, .4 + k * .12)];
    c.forEach(function (v, i) { gl.uniform3f(U['c' + i], v[0] / 255, v[1] / 255, v[2] / 255); });
  }
  var W = 0, H = 0, mx = 0, my = 0, tx = 0, ty = 0, sy = 0, t0 = performance.now(), running = true, raf = 0;
  function size() {
    var sc = Math.min(devicePixelRatio || 1, 2) * (window.ASQ || 1) * .55; W = Math.max(2, Math.floor(innerWidth * sc)); H = Math.max(2, Math.floor(innerHeight * sc));
    cv.width = W; cv.height = H; gl.viewport(0, 0, W, H); gl.uniform2f(U.r, W, H); if (!mx) { mx = tx = W * .68; my = ty = H * .55; }
  }
  function draw(now) {
    mx += (tx - mx) * .06; my += (ty - my) * .06; sy += (scrollY / innerHeight - sy) * .08;
    drift((now - t0) / 1000);
    gl.uniform1f(U.t, ASM.reduced ? 12 : (now - t0) / 1000); gl.uniform2f(U.m, mx, my); gl.uniform1f(U.s, sy);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  var ft = [], lastT = 0, lowCount = 0;
  function guard(now) {
    /* speed guard: if the page runs slowly, lower the background quality, then freeze it */
    if (lastT) { ft.push(now - lastT); if (ft.length > 90) { var avg = ft.reduce(function (a, b) { return a + b; }, 0) / ft.length; ft = []; if (avg > 40) { lowCount++; window.ASQ = Math.max(.45, (window.ASQ || 1) * .7); size(); if (lowCount >= 3) { running = false; document.documentElement.classList.add('slow'); } } } }
    lastT = now;
  }
  function loop(now) { guard(now); draw(now); if (running && !ASM.reduced) raf = requestAnimationFrame(loop); }
  addEventListener('pointermove', function (e) { var sc = W / innerWidth; tx = e.clientX * sc; ty = (innerHeight - e.clientY) * sc; });
  addEventListener('resize', function () { size(); draw(performance.now()); });
  document.addEventListener('visibilitychange', function () { running = !document.hidden; if (running) { cancelAnimationFrame(raf); raf = requestAnimationFrame(loop); } });
  ASM.onTheme(function () { cache = null; colours(); draw(performance.now()); });
  size(); colours(); raf = requestAnimationFrame(loop);
})();

/* AS Forge particle engine (plain WebGL, no library).
   ASP.create(canvas, shapes, state) draws thousands of points that morph between shapes.
   Shapes can be drawn with the canvas 2D API (glyphs, paths, text) and are sampled into points.
   Pauses off screen. Fewer points on phones. One still frame for reduced motion. */
(function () {
  'use strict';
  var small = matchMedia('(max-width:860px)').matches;
  function rnd() { return Math.random(); }

  /* sample a 2D drawing into 3D points */
  function glyph(draw, n, thick) {
    var S = 320, c = document.createElement('canvas'); c.width = c.height = S;
    var x = c.getContext('2d', { willReadFrequently: true }); x.fillStyle = x.strokeStyle = '#fff'; x.lineJoin = x.lineCap = 'round'; draw(x, S);
    var d = x.getImageData(0, 0, S, S).data, all = [], edge = [], i, j;
    for (j = 1; j < S - 1; j++) for (i = 1; i < S - 1; i++) {
      var k = (j * S + i) * 4 + 3; if (d[k] < 120) continue;
      var e = d[k - 4] < 120 || d[k + 4] < 120 || d[k - S * 4] < 120 || d[k + S * 4] < 120;
      (e ? edge : all).push(i, j);
    }
    var out = new Float32Array(n * 3), p, q = 0;
    for (var m = 0; m < n; m++) {
      var useEdge = edge.length && rnd() < .3, arr = useEdge ? edge : (all.length ? all : edge);
      p = Math.floor(rnd() * (arr.length / 2)) * 2;
      out[q++] = ((arr[p] + rnd()) / S - .5) * 2; out[q++] = -((arr[p + 1] + rnd()) / S - .5) * 2; out[q++] = (rnd() - .5) * (thick || .18);
    }
    return out;
  }
  function sphere(n) { var a = new Float32Array(n * 3), g = Math.PI * (3 - Math.sqrt(5)); for (var i = 0; i < n; i++) { var y = 1 - 2 * (i + .5) / n, r = Math.sqrt(1 - y * y), t = g * i, k = .9 + rnd() * .1; a[i * 3] = Math.cos(t) * r * k; a[i * 3 + 1] = y * k; a[i * 3 + 2] = Math.sin(t) * r * k; } return a; }
  function heartPath(x, cx, cy, s) { x.beginPath(); for (var t = 0; t <= 6.2832; t += .03) { var px = 16 * Math.pow(Math.sin(t), 3), py = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t); if (t === 0) x.moveTo(cx + px * s, cy - py * s); else x.lineTo(cx + px * s, cy - py * s); } x.closePath(); }
  var SH = {
    sphere: function (n) { return sphere(n); },
    heartAS: function (n) { return glyph(function (x, S) { heartPath(x, S / 2, S * .47, 8.7); x.lineWidth = 11; x.stroke(); x.font = '900 150px "Arial Black",Impact,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('AS', S / 2, S * .47); }, n, .2); },
    bolt: function (n) { return glyph(function (x, S) { x.beginPath(); [[.58, .06], [.26, .56], [.47, .56], [.4, .94], [.76, .4], [.54, .4], [.64, .06]].forEach(function (p, i) { i ? x.lineTo(p[0] * S, p[1] * S) : x.moveTo(p[0] * S, p[1] * S); }); x.closePath(); x.fill(); }, n, .2); },
    shield: function (n) { return glyph(function (x, S) { x.beginPath(); x.moveTo(S * .5, S * .06); x.bezierCurveTo(S * .64, S * .15, S * .78, S * .18, S * .86, S * .2); x.lineTo(S * .86, S * .5); x.bezierCurveTo(S * .86, S * .74, S * .68, S * .88, S * .5, S * .96); x.bezierCurveTo(S * .32, S * .88, S * .14, S * .74, S * .14, S * .5); x.lineTo(S * .14, S * .2); x.bezierCurveTo(S * .22, S * .18, S * .36, S * .15, S * .5, S * .06); x.closePath(); x.lineWidth = 15; x.stroke(); x.beginPath(); x.moveTo(S * .32, S * .5); x.lineTo(S * .46, S * .65); x.lineTo(S * .70, S * .36); x.lineWidth = 24; x.stroke(); }, n, .2); },
    bubble: function (n) { return glyph(function (x, S) { x.beginPath(); x.moveTo(S * .22, S * .16); x.lineTo(S * .78, S * .16); x.quadraticCurveTo(S * .92, S * .16, S * .92, S * .3); x.lineTo(S * .92, S * .56); x.quadraticCurveTo(S * .92, S * .7, S * .78, S * .7); x.lineTo(S * .46, S * .7); x.lineTo(S * .26, S * .9); x.lineTo(S * .28, S * .7); x.lineTo(S * .22, S * .7); x.quadraticCurveTo(S * .08, S * .7, S * .08, S * .56); x.lineTo(S * .08, S * .3); x.quadraticCurveTo(S * .08, S * .16, S * .22, S * .16); x.closePath(); x.lineWidth = 14; x.stroke(); heartPath(x, S * .5, S * .43, 3.6); x.fill(); }, n, .2); }
  };

  var VS = ['attribute vec3 pa;attribute vec3 pb;attribute vec4 sd;',
    'uniform float f;uniform float t;uniform vec2 rot;uniform float asp;uniform float px;uniform vec2 ms;uniform float rep;',
    'varying float vc;varying float vs;',
    'void main(){float k=f*f*(3.-2.*f);vec3 p=mix(pa,pb,k);float mid=sin(k*3.14159);',
    ' vec3 sw=(sd.xyz-.5)*2.;p+=sw*mid*.6*sd.w;',
    ' p+=vec3(sin(t*.8+sd.x*20.),cos(t*.7+sd.y*20.),sin(t*.6+sd.z*20.))*.012;',
    ' float cy=cos(rot.x),sy=sin(rot.x),cx=cos(rot.y),sx=sin(rot.y);',
    ' p=vec3(cy*p.x+sy*p.z,p.y,-sy*p.x+cy*p.z);p=vec3(p.x,cx*p.y-sx*p.z,sx*p.y+cx*p.z);',
    ' float d=3.2-p.z;vec2 q=vec2(p.x*2.6/d/asp,p.y*2.6/d);',
    ' vec2 dv=(q-ms)*vec2(asp,1.);float l=length(dv);q+=normalize(dv+.0001)*exp(-l*l*16.)*.16*rep/vec2(asp,1.);',
    ' gl_Position=vec4(q,(p.z+1.)*.5,1.);gl_PointSize=px*(1.+sd.w*.9)*3./d*(1.+.8*mid);vc=sd.w;vs=clamp(.35+.65*(p.z+1.)*.5,0.,1.);}'].join('\n');
  var FS = 'precision mediump float;uniform vec3 c1;uniform vec3 c2;uniform vec3 c3;varying float vc;varying float vs;void main(){vec2 q=gl_PointCoord-.5;float r=dot(q,q);if(r>.25)discard;float a=smoothstep(.25,.0,r);vec3 col=vc<.5?mix(c1,c2,vc*2.):mix(c2,c3,(vc-.5)*2.);gl_FragColor=vec4(mix(col*.7,col,vs),min(1.,a*(.8+.5*vs)));}';

  function create(cv, names, N, state) {
    var gl = null; try { gl = cv.getContext('webgl', { antialias: false, alpha: true, premultipliedAlpha: false, powerPreference: 'low-power' }); } catch (e) {}
    if (!gl) return null;
    function sh(t, s) { var o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error('shader'); return o; }
    var pr; try { pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw 0; } catch (e) { return null; }
    gl.useProgram(pr); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    var bufs = names.map(function (nm) { var b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, SH[nm](N), gl.STATIC_DRAW); return b; });
    var seed = new Float32Array(N * 4); for (var q = 0; q < seed.length; q++) seed[q] = rnd();
    var sb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, sb); gl.bufferData(gl.ARRAY_BUFFER, seed, gl.STATIC_DRAW);
    var L = {}; ['pa', 'pb', 'sd'].forEach(function (k) { L[k] = gl.getAttribLocation(pr, k); gl.enableVertexAttribArray(L[k]); });
    var U = {}; ['f', 't', 'rot', 'asp', 'px', 'ms', 'rep', 'c1', 'c2', 'c3'].forEach(function (k) { U[k] = gl.getUniformLocation(pr, k); });
    gl.bindBuffer(gl.ARRAY_BUFFER, sb); gl.vertexAttribPointer(L.sd, 4, gl.FLOAT, false, 0, 0);
    function col(v, a) { gl.uniform3f(U[v], a[0] / 255, a[1] / 255, a[2] / 255); }
    function colours() { col('c1', ASM.rgb('--a5')); col('c2', ASM.rgb('--a1')); col('c3', ASM.rgb('--hi')); }
    var W, H, dpr, vis = false, raf = 0, t0 = performance.now(), mx = 0, my = 0, smx = 9, smy = 9, rx = 0, ry = 0, rep = 0;
    function size() { var r = cv.getBoundingClientRect(); dpr = Math.min(devicePixelRatio || 1, small ? 1.25 : 1.6); W = Math.max(2, Math.round(r.width * dpr)); H = Math.max(2, Math.round(r.height * dpr)); cv.width = W; cv.height = H; gl.viewport(0, 0, W, H); gl.uniform1f(U.asp, W / H); gl.uniform1f(U.px, 3.1 * dpr * (small ? 1.1 : 1)); }
    window.addEventListener('pointermove', function (e) { var r = cv.getBoundingClientRect(); mx = ((e.clientX - r.left) / r.width) * 2 - 1; my = -(((e.clientY - r.top) / r.height) * 2 - 1); rx = (e.clientX / innerWidth - .5) * .5; ry = (e.clientY / innerHeight - .5) * .35; rep = 1; });
    var sx = 0, sy = 0;
    function draw(now) {
      var s = state((now - t0) / 1000), t = ASM.reduced ? 5 : (now - t0) / 1000;
      sx += (rx - sx) * .06; sy += (ry - sy) * .06; smx += (mx - smx) * .25; smy += (my - smy) * .25; rep *= .995;
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufs[s.a]); gl.vertexAttribPointer(L.pa, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufs[s.b]); gl.vertexAttribPointer(L.pb, 3, gl.FLOAT, false, 0, 0);
      gl.uniform1f(U.f, s.f); gl.uniform1f(U.t, t); gl.uniform2f(U.ms, smx, smy); gl.uniform1f(U.rep, ASM.reduced ? 0 : (rep > .02 ? 1 : 0));
      var sway = s.spin ? t * .5 : Math.sin(t * .45) * (s.sway == null ? .35 : s.sway);
      gl.uniform2f(U.rot, ASM.reduced ? .2 : sway + sx, -.1 + sy);
      gl.drawArrays(gl.POINTS, 0, N); if (s.on) s.on(s);
    }
    function loop(now) { if (!vis) return; draw(now); if (!ASM.reduced) raf = requestAnimationFrame(loop); }
    var host = cv.closest('section') || cv;
    if ('IntersectionObserver' in window) new IntersectionObserver(function (e) { vis = e[0].isIntersecting; cancelAnimationFrame(raf); if (vis) { size(); raf = requestAnimationFrame(loop); } }, { rootMargin: '120px' }).observe(host); else { vis = true; raf = requestAnimationFrame(loop); }
    if (ASM.reduced) addEventListener('scroll', function () { if (vis) requestAnimationFrame(draw); }, { passive: true });
    addEventListener('resize', size); ASM.onTheme(colours); colours(); size();
    return { redraw: function () { requestAnimationFrame(draw); } };
  }
  window.ASP = { create: create, small: small };
})();

/* AS Forge Nova template: orbit hero with particle heart, particle promises, live log, gears turned by scroll, reactive node network, glow cursor, review notes. Sample data only. */
(function () {
  'use strict';
  var $ = function (s) { return document.querySelector(s); }, rnd = function (a, b) { return a + Math.random() * (b - a); }, clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };

  /* release terminal: types sample commands in a loop */
  var term = $('#term');
  if (term) {
    var script = [['$ forge build fetchly', ''], ['  installer packed', 'ok'], ['$ forge publish', ''], ['  AS Fetchly 0.8.1 is live', 'ok'], ['$ forge next', ''], ['  AS Guardian, in development', 'ok']], ti = 0;
    var line = function () { var l = script[ti % script.length], li = document.createElement('li'); li.className = l[1]; li.textContent = l[0]; term.appendChild(li); while (term.children.length > 8) term.removeChild(term.firstChild); ti++; };
    for (var z = 0; z < 6; z++) line();
    if (!ASM.reduced) setInterval(line, 1100);
  }
  if (ASM.reduced) document.querySelectorAll('.pr animate,.pu').forEach(function (n) { n.remove(); });

  /* orbit ticks */
  var tk = $('#ticks');
  if (tk) { var h = ''; for (var q = 0; q < 120; q++) { var an = q / 120 * 6.2832, r1 = 192, r2 = q % 5 ? 196 : 200; h += '<line x1="' + (200 + Math.cos(an) * r1).toFixed(1) + '" y1="' + (200 + Math.sin(an) * r1).toFixed(1) + '" x2="' + (200 + Math.cos(an) * r2).toFixed(1) + '" y2="' + (200 + Math.sin(an) * r2).toFixed(1) + '"/>'; } tk.innerHTML = h; }

  /* hero particles: a turning sphere inside the small orbit */
  var ease = function (x) { x = clamp(x, 0, 1); return 1 - Math.pow(1 - x, 3); };
  var hc = $('#hc');
  if (hc && window.ASP) {
    var okH = ASP.create(hc, ['sphere', 'sphere'], ASP.small ? 4500 : 9000, function () { return { a: 0, b: 1, f: 0, sway: .5 }; });
    if (!okH) hc.parentNode.classList.add('nogl');
  }
  /* promises: sphere > bolt > shield > heart holding AS, driven by scroll */
  var mf = $('#mf'), sec = $('#forge'), cap = $('#mcap'), CAPS = ['SPHERE', 'FAST', 'SECURE', 'PERSONAL'], lastCap = '';
  if (mf && sec && window.ASP) {
    var okM = ASP.create(mf, ['sphere', 'bolt', 'shield', 'heartAS'], ASP.small ? 4500 : 10000, function () {
      var pin = parseFloat(sec.style.getPropertyValue('--pin')) || 0;
      if (ASP.small) { var rr = sec.getBoundingClientRect(); pin = clamp((innerHeight * .8 - rr.top) / rr.height, 0, 1); }
      var u = pin * 3, i = Math.min(2, Math.floor(u)), f = u - i; if (pin >= 1) { i = 2; f = 1; }
      var nm = CAPS[f > .5 ? i + 1 : i]; if (cap && nm !== lastCap) { cap.textContent = nm; lastCap = nm; }
      return { a: i, b: i + 1, f: f, sway: .4 };
    });
    if (!okM) mf.parentNode.classList.add('nogl');
  }
  /* shield draws itself when seen */
  var shw = $('.shw');
  if (shw && 'IntersectionObserver' in window) new IntersectionObserver(function (e, o) { if (e[0].isIntersecting) { shw.classList.add('in'); o.disconnect(); } }, { threshold: .4 }).observe(shw); else if (shw) shw.classList.add('in');

  /* live log */
  var log = $('#log');
  if (log) {
    var lines = [['09:00:01', '✓', 'Daily run started, 3 accounts'], ['09:00:03', '›', 'Playlist resolved, 24 videos'], ['09:00:06', '›', 'Quality 1080p, MP4'], ['09:00:09', '✓', 'Saved: Video title one.mp4'], ['09:00:14', '✂', 'Cutting into 4 parts'], ['09:00:19', '✓', 'Saved: Video title two.mp4'], ['09:00:24', '♪', 'Audio extracted, MP3'], ['09:00:27', '⏸', 'Paused by you at 46%'], ['09:00:41', '▶', 'Resumed from 46%'], ['09:00:55', '✓', 'Saved: Video title three.mp4']], i = 0;
    var add = function () { var l = lines[i++ % lines.length], li = document.createElement('li'); li.innerHTML = '<em>' + l[0] + '</em>  <b>' + l[1] + '</b> ' + l[2]; log.appendChild(li); while (log.children.length > 8) log.removeChild(log.firstChild); };
    for (var k = 0; k < 8; k++) add();
    if (!ASM.reduced) setInterval(add, 1500);
  }

  /* gears: five meshing gears, turned by scroll */
  var gs = $('#gears'), box = gs && gs.closest('.gearbox'), chainLi = document.querySelectorAll('#chain li'), gearEls = [];
  if (gs) {
    var T = [14, 10, 16, 10, 14], M = 6.2, NS = 'http://www.w3.org/2000/svg', x = 0, pos = [];
    T.forEach(function (t, n) { var r = t * M / 2 * 2 / 2; r = t * M; var R = t * M * .5 * 2; /* pitch radius */ R = t * M; pos.push(0); });
    var rads = T.map(function (t) { return t * M * .5 * 2 / 2 * 1; }).map(function (_, n) { return T[n] * 6.1; });
    var total = rads.reduce(function (a, r) { return a + 2 * r; }, 0), sc = Math.min(1, 860 / total), cxs = 20 + rads[0] * sc, tot = 0;
    rads.forEach(function (r, n) {
      var R = r * sc, cxp = cxs, tt = T[n], step = Math.PI * 2 / tt, d = '', root = R - 9 * sc, tip = R + 8 * sc;
      for (var q = 0; q < tt; q++) { var a = q * step, p = [[a - .05 * step, root], [a + .14 * step, tip], [a + .4 * step, tip], [a + .58 * step, root]]; p.forEach(function (v, z) { d += (q === 0 && z === 0 ? 'M' : 'L') + (Math.cos(v[0]) * v[1]).toFixed(1) + ' ' + (Math.sin(v[0]) * v[1]).toFixed(1); }); }
      d += 'Z M' + (R * .3).toFixed(1) + ' 0 A' + (R * .3).toFixed(1) + ' ' + (R * .3).toFixed(1) + ' 0 1 0 ' + (-R * .3).toFixed(1) + ' 0 A' + (R * .3).toFixed(1) + ' ' + (R * .3).toFixed(1) + ' 0 1 0 ' + (R * .3).toFixed(1) + ' 0Z';
      var g = document.createElementNS(NS, 'g'); g.setAttribute('class', 'g'); g.setAttribute('transform', 'translate(' + cxp.toFixed(1) + ' 150)');
      var inner = document.createElementNS(NS, 'g'); inner.setAttribute('class', 'gi');
      var path = document.createElementNS(NS, 'path'); path.setAttribute('d', d); path.setAttribute('fill-rule', 'evenodd'); path.setAttribute('class', 'gb'); inner.appendChild(path);
      var ring = document.createElementNS(NS, 'circle'); ring.setAttribute('r', (R * .62).toFixed(1)); ring.setAttribute('fill', 'none'); ring.setAttribute('stroke', 'currentColor'); ring.setAttribute('style', 'color:color-mix(in srgb,var(--a1) 30%,transparent)'); ring.setAttribute('stroke-dasharray', '4 8'); inner.appendChild(ring);
      g.appendChild(inner); gs.appendChild(g);
      var tx2 = document.createElementNS(NS, 'text'); tx2.setAttribute('x', cxp.toFixed(1)); tx2.setAttribute('y', 150); tx2.textContent = String(n + 1); gs.appendChild(tx2);
      gearEls.push({ g: g, inner: inner, t: tt, dir: n % 2 ? -1 : 1, off: n % 2 ? 180 / tt : 0 });
      cxs += R + (rads[n + 1] || 0) * sc - 1.5;
    });
  }
  function gearFrame() {
    if (!box) return;
    var p = parseFloat(box.style.getPropertyValue('--p')) || 0, ang = (ASM.reduced ? .3 : p) * 760;
    gearEls.forEach(function (o, n) { o.inner.style.transform = 'rotate(' + (o.dir * ang * (14 / o.t) + o.off).toFixed(1) + 'deg)'; var on = p * 1.15 > (n + .2) / 5; o.g.classList.toggle('on', on); if (chainLi[n]) chainLi[n].classList.toggle('on', on); });
  }

  /* node network: reacts to the pointer */
  var nc = $('#net');
  if (nc) {
    var ctx = nc.getContext('2d'), nodes = [], W = 0, H = 0, mx = -999, my = -999, seen = false, dpr = 1;
    var sizeN = function () { var r = nc.getBoundingClientRect(); dpr = Math.min(devicePixelRatio || 1, 2); W = r.width; H = r.height; nc.width = W * dpr; nc.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
    sizeN(); var count = W < 400 ? 30 : 46;
    for (var a = 0; a < count; a++) nodes.push({ x: rnd(0, W), y: rnd(0, H), vx: rnd(-.25, .25), vy: rnd(-.25, .25), r: rnd(1.6, 3.2) });
    nc.addEventListener('pointermove', function (e) { var r = nc.getBoundingClientRect(); mx = e.clientX - r.left; my = e.clientY - r.top; });
    nc.addEventListener('pointerleave', function () { mx = my = -999; });
    var drawN = function () {
      var c1 = ASM.rgb('--a1'), c3 = ASM.rgb('--a3'); ctx.clearRect(0, 0, W, H);
      nodes.forEach(function (n) {
        if (!ASM.reduced) { n.x += n.vx; n.y += n.vy; if (n.x < 0 || n.x > W) n.vx *= -1; if (n.y < 0 || n.y > H) n.vy *= -1; var dx = mx - n.x, dy = my - n.y, d = Math.sqrt(dx * dx + dy * dy); if (d < 130 && d > 1) { n.x += dx / d * .7; n.y += dy / d * .7; } }
      });
      for (var i = 0; i < nodes.length; i++) for (var j = i + 1; j < nodes.length; j++) { var dx = nodes[i].x - nodes[j].x, dy = nodes[i].y - nodes[j].y, d = Math.sqrt(dx * dx + dy * dy); if (d < 100) { ctx.strokeStyle = 'rgba(' + c1 + ',' + (1 - d / 100) * .55 + ')'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(nodes[i].x, nodes[i].y); ctx.lineTo(nodes[j].x, nodes[j].y); ctx.stroke(); } }
      nodes.forEach(function (n) { ctx.fillStyle = 'rgb(' + c3 + ')'; ctx.beginPath(); ctx.arc(n.x, n.y, n.r, 0, 6.3); ctx.fill(); });
      if (seen && !ASM.reduced) requestAnimationFrame(drawN);
    };
    if ('IntersectionObserver' in window) new IntersectionObserver(function (e) { var was = seen; seen = e[0].isIntersecting; if (seen && !was) { sizeN(); requestAnimationFrame(drawN); } }).observe(nc); else { seen = true; drawN(); }
    drawN(); addEventListener('resize', sizeN);
  }

  /* scroll progress bar and glow cursor */
  var sp = $('#sp'), cur = $('#cur'), tick = false;
  function onScroll() { if (tick) return; tick = true; requestAnimationFrame(function () { tick = false; var h = document.documentElement.scrollHeight - innerHeight; if (sp) sp.style.setProperty('--sp', h > 0 ? (scrollY / h).toFixed(4) : 0); gearFrame(); }); }
  addEventListener('scroll', onScroll, { passive: true }); onScroll(); gearFrame();
  if (cur && ASM.fine && !ASM.reduced) { var cxp = 0, cyp = 0, tcx = innerWidth / 2, tcy = innerHeight / 3; addEventListener('pointermove', function (e) { tcx = e.clientX; tcy = e.clientY; cur.classList.add('on'); }); (function l() { cxp += (tcx - cxp) * .12; cyp += (tcy - cyp) * .12; cur.style.transform = 'translate3d(' + cxp.toFixed(1) + 'px,' + cyp.toFixed(1) + 'px,0)'; requestAnimationFrame(l); })(); }

  /* review notes */
  var rv = $('#rv');
  if (rv) rv.addEventListener('click', function () { var on = document.body.classList.toggle('rv-on'); rv.setAttribute('aria-pressed', on ? 'true' : 'false'); });
})();
