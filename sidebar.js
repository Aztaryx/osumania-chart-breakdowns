/* Sidebar & progressive disclosure: clean focused start view, toggle detailed breakdowns anytime. */
(function () {
  'use strict';
  var main = document.querySelector('main'), shell = document.createElement('div'), side = document.createElement('aside');
  var KEY = 'mania-layout-v2', CORE = { 'h-prof': 1, 'h-tl': 1, 'h-tools': 1 };
  var st = { off: null, closed: true }, boxes = {}, extraIds = [];
  try { var saved = JSON.parse(localStorage.getItem(KEY)); if (saved && typeof saved === 'object') st = Object.assign(st, saved); } catch (e) {}

  // Tuck secondary timeline heat/lane toggles behind a clean disclosure without breaking any IDs.
  var skillToggles = document.getElementById('skillToggles');
  if (skillToggles && skillToggles.parentNode && !document.getElementById('tlFold')) {
    var tlBar = skillToggles.parentNode, heatkey = tlBar.querySelector('.heatkey'), legend = document.getElementById('legend');
    var fold = document.createElement('details'), sum = document.createElement('summary'), bodyFold = document.createElement('div');
    fold.className = 'clean-fold tl-fold'; fold.id = 'tlFold';
    sum.textContent = 'Lanes & legend'; bodyFold.className = 'fold-body tl-fold-body';
    if (heatkey) bodyFold.appendChild(heatkey);
    if (legend) bodyFold.appendChild(legend);
    bodyFold.appendChild(skillToggles);
    fold.append(sum, bodyFold);
    tlBar.parentNode.insertBefore(fold, tlBar.nextSibling);
  }

  shell.className = 'shell'; side.className = 'side'; side.setAttribute('aria-label', 'Sections');
  main.parentNode.insertBefore(shell, main); shell.append(side, main);
  side.innerHTML = '<button class="btn" type="button"></button><input class="side-search" type="search" placeholder="Find a section…" aria-label="Find a section"><div class="side-body"></div>';
  var toggle = side.firstChild, search = side.querySelector('.side-search'), body = side.lastChild;

  main.querySelectorAll('section[aria-labelledby]:not(#gamePanel)').forEach(function (section) {
    var id = section.getAttribute('aria-labelledby'), h = document.getElementById(id);
    if (id === 'h-meta' || !h) return;
    if (!CORE[id]) extraIds.push(id);
    var row = document.createElement('div'), box = document.createElement('input'), go = document.createElement('button');
    row.className = 'side-row'; box.type = 'checkbox'; go.type = 'button';
    go.innerHTML = '<span class="side-icon" aria-hidden="true">' + ({'h-prof':'◈','h-tl':'⌁','h-sec':'▦','h-pat':'⌘','h-col':'▥','h-nps':'∿','h-fact':'◷','h-named':'◇','h-win':'±','h-tools':'⚙','h-how':'ⓘ'}[id] || '·') + '</span><span>' + h.textContent + '</span>';
    box.setAttribute('aria-label', 'Show ' + h.textContent);
    box.onchange = function () { st.off[id] = !box.checked; update(box.checked ? id : ''); };
    go.onclick = function () { var wasOff = !!st.off[id]; st.off[id] = false; update(wasOff ? id : ''); section.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    row.append(box, go); body.append(row); boxes[id] = { box: box, section: section, row: row };
  });

  if (!st.off || typeof st.off !== 'object') {
    st.off = {};
    extraIds.forEach(function (id) { st.off[id] = true; });
  }

  var allBtn = document.createElement('button');
  allBtn.className = 'btn'; allBtn.type = 'button';
  var inlineBar = document.createElement('div'), inlineBtn = document.createElement('button');
  inlineBar.className = 'breakdown-toggle-bar';
  inlineBtn.className = 'btn'; inlineBtn.type = 'button';
  inlineBar.appendChild(inlineBtn);
  var grid = main.querySelector('.grid');
  if (grid) main.insertBefore(inlineBar, grid);

  function anyExtraShown() { return extraIds.some(function (id) { return !st.off[id]; }); }
  function flipExtras() {
    var hide = anyExtraShown();
    extraIds.forEach(function (id) { st.off[id] = hide; });
    update(hide ? '' : '__all__');
  }
  allBtn.onclick = flipExtras;
  inlineBtn.onclick = flipExtras;
  body.append(allBtn);

  function apply(revealId) {
    side.classList.toggle('closed', !!st.closed);
    toggle.textContent = st.closed ? 'Sections' : 'Hide sidebar';
    toggle.setAttribute('aria-expanded', String(!st.closed));
    Object.keys(boxes).forEach(function (id) {
      var off = !!st.off[id], s = boxes[id].section;
      boxes[id].box.checked = !off;
      s.classList.toggle('sec-off', off);
      if (!off && (revealId === id || (revealId === '__all__' && !CORE[id]))) {
        s.classList.remove('sec-reveal'); void s.offsetWidth; s.classList.add('sec-reveal');
      }
    });
    var shownAny = anyExtraShown();
    var label = shownAny ? 'Compact view (hide extra breakdown)' : 'Show full breakdown (+' + extraIds.length + ' sections)';
    allBtn.textContent = shownAny ? 'Compact view' : 'Show all';
    inlineBtn.textContent = label;
    inlineBtn.setAttribute('aria-expanded', String(shownAny));
  }
  function update(revealId) {
    apply(revealId);
    try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {}
    window.dispatchEvent(new Event('resize'));
  }
  toggle.onclick = function () { st.closed = !st.closed; update(); };
  search.oninput = function () { var q = search.value.toLowerCase(); Object.keys(boxes).forEach(function (id) { var x = boxes[id], h = document.getElementById(id); x.row.hidden = q && h.textContent.toLowerCase().indexOf(q) < 0; }); };
  window.addEventListener('mania-replay-file', function () { st.off['h-tools'] = false; update('h-tools'); });
  function mark() {
    var on = '';
    Object.keys(boxes).forEach(function (id) { var s = boxes[id].section; if (!st.off[id] && s.getBoundingClientRect().top < innerHeight / 3) on = id; });
    Object.keys(boxes).forEach(function (id) { boxes[id].box.parentNode.classList.toggle('on', id === on); });
  }
  window.addEventListener('scroll', mark, { passive: true });
  apply(); mark(); window.dispatchEvent(new Event('resize'));
})();
