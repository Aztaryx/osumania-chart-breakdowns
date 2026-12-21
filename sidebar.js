/* Sidebar: jump to a section, choose which sections show. Saved in this browser. */
(function () {
  'use strict';
  var main = document.querySelector('main'), shell = document.createElement('div'), side = document.createElement('aside');
  var KEY = 'mania-layout', st = { off: {}, closed: false }, boxes = {};
  try { Object.assign(st, JSON.parse(localStorage.getItem(KEY)) || {}); } catch (e) {}
  shell.className = 'shell'; side.className = 'side'; side.setAttribute('aria-label', 'Sections');
  main.parentNode.insertBefore(shell, main); shell.append(side, main);
  side.innerHTML = '<button class="btn" type="button"></button><input class="side-search" type="search" placeholder="Find a section…" aria-label="Find a section"><div class="side-body"></div>';
  var toggle = side.firstChild, search = side.querySelector('.side-search'), body = side.lastChild;

  function apply() {
    side.classList.toggle('closed', st.closed);
    toggle.textContent = st.closed ? 'Sections' : 'Hide sidebar';
    toggle.setAttribute('aria-expanded', String(!st.closed));
    Object.keys(boxes).forEach(function (id) {
      boxes[id].box.checked = !st.off[id];
      boxes[id].section.classList.toggle('sec-off', !!st.off[id]);
    });
  }
  function update() {
    apply();
    try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {}
    window.dispatchEvent(new Event('resize'));          // canvases redraw at their new width
  }
  main.querySelectorAll('section[aria-labelledby]:not(#gamePanel)').forEach(function (section) {
    var id = section.getAttribute('aria-labelledby'), h = document.getElementById(id);
    if (id === 'h-meta') return;
    var row = document.createElement('div'), box = document.createElement('input'), go = document.createElement('button');
    row.className = 'side-row'; box.type = 'checkbox'; go.type = 'button'; go.innerHTML = '<span class="side-icon" aria-hidden="true">' + ({'h-prof':'◈','h-tl':'⌁','h-sec':'▦','h-pat':'⌘','h-col':'▥','h-nps':'∿','h-fact':'◷','h-named':'◇','h-win':'±','h-tools':'⚙','h-how':'ⓘ'}[id] || '·') + '</span><span>' + h.textContent + '</span>';
    box.setAttribute('aria-label', 'Show ' + h.textContent);
    box.onchange = function () { st.off[id] = !box.checked; update(); };
    go.onclick = function () { st.off[id] = false; update(); section.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    row.append(box, go); body.append(row); boxes[id] = { box: box, section: section, row: row };
  });
  var all = document.createElement('button');
  all.className = 'btn'; all.type = 'button'; all.textContent = 'Show all';
  all.onclick = function () { st.off = {}; update(); };
  body.append(all);
  toggle.onclick = function () { st.closed = !st.closed; update(); };
  search.oninput = function () { var q = search.value.toLowerCase(); Object.keys(boxes).forEach(function (id) { var x = boxes[id], h = document.getElementById(id); x.row.hidden = q && h.textContent.toLowerCase().indexOf(q) < 0; }); };
  window.addEventListener('mania-replay-file', function () { st.off['h-tools'] = false; update(); });
  function mark() {                                      // the last section whose top has passed the upper third
    var on = '';
    Object.keys(boxes).forEach(function (id) { var s = boxes[id].section; if (!st.off[id] && s.getBoundingClientRect().top < innerHeight / 3) on = id; });
    Object.keys(boxes).forEach(function (id) { boxes[id].box.parentNode.classList.toggle('on', id === on); });
  }
  window.addEventListener('scroll', mark, { passive: true });
  apply(); mark(); window.dispatchEvent(new Event('resize'));
})();
