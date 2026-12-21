/* Lazer-style triangles (TrianglesV2: size 100, speed 50, normal spread) and click flash.
   Each triangle is its own transform animation, so it runs on the compositor, even while a chart loads. */
(function () {
  'use strict';
  var layer = document.createElement('div'), width = 0, still = matchMedia('(prefers-reduced-motion: reduce)');
  layer.className = 'triangles'; layer.setAttribute('aria-hidden', 'true'); document.body.prepend(layer);
  function build() {
    if (innerWidth === width) return;            // a tab switch fires resize too
    width = innerWidth; layer.textContent = '';
    var travel = Math.max(innerHeight, screen.height) + 87;
    for (var i = 0, n = Math.round(width * 0.02); i < n; i++) {
      var t = document.createElement('i'), gauss = Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.sin(2 * Math.PI * Math.random());
      var speed = 50 * Math.max(0.5, 0.5 + 0.16 * gauss);
      t.style.left = (Math.random() * width - 50) + 'px'; t.style.opacity = 0.2 + Math.random() * 0.3;
      layer.append(t);
      if (still.matches) { t.style.transform = 'translateY(' + Math.random() * innerHeight + 'px)'; continue; }
      t.animate([{ transform: 'translateY(' + (travel - 87) + 'px)' }, { transform: 'translateY(-87px)' }],
        { duration: travel / speed * 1000, delay: -Math.random() * travel / speed * 1000, iterations: Infinity });
    }
  }
  addEventListener('resize', build); build();
  document.addEventListener('click', function (e) {
    var b = e.target.closest('.btn, .nav-list button');
    if (b && !still.matches) b.animate([{ filter: 'brightness(1.8)' }, { filter: 'brightness(1)' }], { duration: 500, easing: 'cubic-bezier(.22,1,.36,1)' });
  });
})();
