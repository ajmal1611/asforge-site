/* AS Forge theme picker. Loads in <head> so the saved theme is applied before the page paints (no flash).
   Only stores one word (the theme name) in this browser. Nothing is sent anywhere. */
(function () {
  'use strict';
  var KEY = 'asf-theme', root = document.documentElement;
  var THEMES = [
    { id: 'violet', name: 'Nebula', sw: ['#0B0720', '#9D71E8', '#FF69B4'] },
    { id: 'aqua', name: 'Aqua', sw: ['#05161A', '#0F969C', '#6DA5C0'] },
    { id: 'emerald', name: 'Emerald', sw: ['#051F20', '#235347', '#8EB69B'] },
    { id: 'rose', name: 'Rose', sw: ['#26000F', '#C21A5D', '#FF69B4'] },
    { id: 'slate', name: 'Slate', sw: ['#06141B', '#4A5C6A', '#9BA8AB'] },
    { id: 'mono', name: 'Mono', sw: ['#0B0B0B', '#6B6B6B', '#FFFFFF'] },
    { id: 'pastel', name: 'Pastel (light)', sw: ['#F1F7F7', '#BDD7D8', '#F7CBCA'] }
  ];
  function read() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function save(id) { try { localStorage.setItem(KEY, id); } catch (e) {} }
  function valid(id) { return THEMES.some(function (t) { return t.id === id; }); }
  function apply(id) {
    if (id === 'violet') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', id);
    var m = document.querySelector('meta[name=theme-color]');
    if (m && document.body) { var c = getComputedStyle(root).getPropertyValue('--bg0').trim(); if (c) m.setAttribute('content', c); }
  }
  var current = read(); if (!valid(current)) current = 'violet';
  apply(current);

  function build() {
    var nav = document.querySelector('.nav'); if (!nav || document.getElementById('tp-btn')) return;
    apply(current);
    var wrap = document.createElement('div'); wrap.className = 'tp';
    var btn = document.createElement('button'); btn.type = 'button'; btn.id = 'tp-btn'; btn.className = 'tp-btn';
    btn.setAttribute('aria-haspopup', 'true'); btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', 'tp-menu'); btn.setAttribute('aria-label', 'Choose colour theme');
    btn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2"/><circle cx="8.5" cy="10" r="1.6" fill="currentColor"/><circle cx="12" cy="7.5" r="1.6" fill="currentColor"/><circle cx="15.5" cy="10" r="1.6" fill="currentColor"/><path d="M12 21c-2 0-2-2-1-3s0-3-2-3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
    var menu = document.createElement('div'); menu.id = 'tp-menu'; menu.className = 'tp-menu'; menu.setAttribute('role', 'menu'); menu.hidden = true;
    var title = document.createElement('div'); title.className = 'tp-t'; title.textContent = 'Colour theme'; menu.appendChild(title);
    THEMES.forEach(function (t) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'tp-o'; b.setAttribute('role', 'menuitemradio'); b.setAttribute('data-id', t.id);
      b.setAttribute('aria-checked', String(t.id === current));
      var dots = document.createElement('span'); dots.className = 'tp-d';
      t.sw.forEach(function (c) { var d = document.createElement('i'); d.style.background = c; dots.appendChild(d); });
      var label = document.createElement('span'); label.textContent = t.name;
      b.appendChild(dots); b.appendChild(label);
      b.addEventListener('click', function () {
        current = t.id; apply(current); save(current);
        Array.prototype.forEach.call(menu.querySelectorAll('.tp-o'), function (x) { x.setAttribute('aria-checked', String(x === b)); });
      });
      menu.appendChild(b);
    });
    wrap.appendChild(btn); wrap.appendChild(menu);
    var cta = nav.querySelector('.b3d'); nav.insertBefore(wrap, cta || null);
    function close() { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); }
    function open() { menu.hidden = false; btn.setAttribute('aria-expanded', 'true'); var f = menu.querySelector('[aria-checked=true]'); if (f) f.focus(); }
    btn.addEventListener('click', function (e) { e.stopPropagation(); menu.hidden ? open() : close(); });
    document.addEventListener('click', function (e) { if (!wrap.contains(e.target)) close(); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !menu.hidden) { close(); btn.focus(); }
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !menu.hidden) {
        e.preventDefault(); var items = Array.prototype.slice.call(menu.querySelectorAll('.tp-o')), i = items.indexOf(document.activeElement);
        items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
      }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
})();
