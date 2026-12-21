/* Small interaction layer: expandable skill rows, a mini player, the header menu on phones. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };

  // skill descriptions open on demand, so ten skills fit on one screen
  function decorate() {
    document.querySelectorAll('#skills .skill').forEach(function (row) {
      row.tabIndex = 0; row.setAttribute('role', 'button'); row.setAttribute('aria-expanded', 'false');
      var small = row.querySelector('.nm small'), skill = row.getAttribute('data-id'), a = window.__mania.state.a;
      a.skills.forEach(function (k) { if (k.id === skill) small.textContent = k.how; });
    });
  }
  function toggleRow(row) { var open = !row.classList.contains('open'); row.classList.toggle('open', open); row.setAttribute('aria-expanded', String(open)); }
  $('skills').addEventListener('click', function (e) { var row = e.target.closest('.skill'); if (row && !e.target.closest('a')) toggleRow(row); });
  $('skills').addEventListener('keydown', function (e) {
    var row = e.target.closest('.skill');
    if (row && e.target === row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.stopPropagation(); toggleRow(row); }
  });
  window.__mania.onRun(decorate); decorate();

  $('mDemo').addEventListener('click', function () { $('file').click(); });
  $('moreBtn').addEventListener('click', function () {
    var open = document.querySelector('.top').classList.toggle('more');
    this.setAttribute('aria-expanded', String(open)); window.dispatchEvent(new Event('resize'));
  });

  // mini player: transport that follows you once the real one has scrolled away
  var mini = $('mini'), seen = { transport: true, game: false };
  function sync() {
    $('miniPlay').textContent = $('tpPlay').textContent;
    $('miniTime').textContent = $('tpTime').textContent;
    $('miniSeek').value = $('tpSeek').value;
    mini.hidden = $('playhead').hidden && $('tpTime').textContent === '0:00.0' || seen.transport || seen.game;
    document.body.classList.toggle('has-mini', !mini.hidden);
  }
  new MutationObserver(sync).observe($('tpTime'), { childList: true });
  new MutationObserver(sync).observe($('tpPlay'), { childList: true });
  if (window.IntersectionObserver) {
    var io = new IntersectionObserver(function (list) {
      list.forEach(function (x) { seen[x.target.id === 'transport' ? 'transport' : 'game'] = x.isIntersecting; });
      sync();
    }, { rootMargin: '-60px 0px 0px 0px' });
    io.observe($('transport')); io.observe($('gmCanvas'));
  }
  $('miniPlay').addEventListener('click', function () { $('tpPlay').click(); });
  $('miniSeek').addEventListener('input', function () { $('tpSeek').value = this.value; $('tpSeek').dispatchEvent(new Event('input')); });
  $('miniShow').addEventListener('click', function () {
    window.__tab('Timeline'); if ($('gamePanel').hidden) $('tpGame').click();
    $('gamePanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  sync();
})();
