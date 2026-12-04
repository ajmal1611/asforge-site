/* AS Forge pointer effects: card tilt and glow. Decoration only; no data leaves the page. */
(function () {
  'use strict';
  var calm = window.matchMedia && matchMedia('(prefers-reduced-motion:reduce)').matches;
  var fine = window.matchMedia && matchMedia('(hover:hover) and (pointer:fine)').matches;
  if (calm || !fine) return;
  var cards = document.querySelectorAll('.tcard'), raf = 0;
  Array.prototype.forEach.call(cards, function (c) {
    c.addEventListener('pointermove', function (e) {
      if (raf) return; var x = e.clientX, y = e.clientY;
      raf = requestAnimationFrame(function () {
        raf = 0; var r = c.getBoundingClientRect(), px = (x - r.left) / r.width, py = (y - r.top) / r.height;
        c.style.setProperty('--mx', (px * 100).toFixed(1) + '%'); c.style.setProperty('--my', (py * 100).toFixed(1) + '%');
        if (c.tagName === 'A') c.style.transform = 'rotateX(' + ((0.5 - py) * 9).toFixed(2) + 'deg) rotateY(' + ((px - 0.5) * 11).toFixed(2) + 'deg) translateY(-4px)';
      });
    });
    c.addEventListener('pointerleave', function () { c.style.transform = ''; });
  });
})();
