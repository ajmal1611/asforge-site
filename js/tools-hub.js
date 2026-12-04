/* AS Forge tools hub: instant search and category filter. Without JavaScript every tool card stays visible. */
(function () {
  'use strict';
  var input = document.getElementById('ts'), grid = document.getElementById('tgrid'), none = document.getElementById('tnone');
  if (!input || !grid) return;
  var data = [];
  try { data = JSON.parse(document.getElementById('tools-data').textContent); } catch (e) {}
  var cards = {}; Array.prototype.forEach.call(grid.children, function (c) { cards[c.getAttribute('data-slug')] = c; });
  var cat = 'all';
  function norm(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  function score(t, q) {
    var name = norm(t.name), hay = norm([t.name, t.short, (t.keywords || []).join(' ')].join(' ')), s = 0;
    if (!q) return 1;
    var toks = q.split(' ');
    for (var i = 0; i < toks.length; i++) {
      var k = toks[i]; if (!k) continue;
      var tk = k.replace(/s$/, '');
      if (name.indexOf(k) >= 0) s += 6; else if (hay.indexOf(k) >= 0) s += 3; else if (tk.length > 2 && hay.indexOf(tk) >= 0) s += 2; else return 0;
    }
    return s;
  }
  function run() {
    var q = norm(input.value), shown = 0, scored = [];
    data.forEach(function (t) {
      var sc = (cat === 'all' || t.cat === cat) ? score(t, q) : 0; scored.push([t.slug, sc]);
    });
    scored.sort(function (a, b) { return b[1] - a[1]; });
    scored.forEach(function (p) { var c = cards[p[0]]; if (!c) return; c.hidden = p[1] === 0; if (p[1]) { shown++; grid.appendChild(c); } });
    none.style.display = shown ? 'none' : 'block';
    var qs = document.getElementById('tq'); if (qs) qs.textContent = input.value;
  }
  input.addEventListener('input', run);
  Array.prototype.forEach.call(document.querySelectorAll('.cat'), function (b) {
    b.addEventListener('click', function () {
      cat = b.getAttribute('data-cat');
      Array.prototype.forEach.call(document.querySelectorAll('.cat'), function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      run();
    });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '')) { e.preventDefault(); input.focus(); }
  });
  var m = /[?&]q=([^&]*)/.exec(location.search); if (m) { input.value = decodeURIComponent(m[1].replace(/\+/g, ' ')); run(); }
})();
