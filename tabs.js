/* Tabbed navigation and loading feedback. */
(function () {
  'use strict';
  var $ = function (i) { return document.getElementById(i); };
  var main = document.querySelector('main'), top = document.querySelector('.top'), shell = document.createElement('div'), nav = document.createElement('nav');
  var TABS = [['Skills', ['h-prof']], ['Timeline', ['h-tl', 'h-game']], ['Health', ['h-health']], ['Note types', ['h-sec', 'h-pat', 'h-col']],
    ['Patterns', ['h-named', 'h-nps', 'h-fact', 'h-win']], ['Replays', ['h-tools']], ['About', ['h-how']]];
  var cur = 0, closed = false, narrow = matchMedia('(max-width: 900px)'), still = matchMedia('(prefers-reduced-motion: reduce)');
  try { cur = Math.min(+localStorage.getItem('mania-tab') || 0, TABS.length - 1); closed = localStorage.getItem('mania-nav') === '1'; } catch (e) {}
  shell.className = 'shell'; nav.className = 'nav'; nav.setAttribute('aria-label', 'Sections');
  main.before(shell); shell.append(nav, main);
  nav.innerHTML = '<button class="btn nav-toggle" type="button"></button><div class="nav-list" role="tablist"><i class="nav-pill"></i>' +
    TABS.map(function (t) { return '<button type="button" role="tab">' + t[0] + '</button>'; }).join('') + '</div>';
  var toggle = nav.firstChild, list = nav.lastChild, pill = list.firstChild, btns = list.querySelectorAll('button');
  function place() {
    shell.classList.toggle('bar', closed || narrow.matches);
    toggle.textContent = closed ? 'Side panel' : 'Collapse';
    document.documentElement.style.setProperty('--top-h', top.offsetHeight + 'px');
    var b = btns[cur];
    pill.style.width = b.offsetWidth + 'px'; pill.style.height = b.offsetHeight + 'px';
    pill.style.transform = 'translate(' + b.offsetLeft + 'px,' + b.offsetTop + 'px)';
  }
  function show(n, user) {
    cur = n;
    TABS.forEach(function (t, i) {
      btns[i].setAttribute('aria-selected', String(i === n));
      t[1].forEach(function (id) {
        var s = $(id).closest('section'); s.classList.toggle('sec-off', i !== n);
        if (user && i === n && !still.matches) s.animate([{ opacity: 0, transform: 'translateX(28px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.22,1,.36,1)' });
      });
    });
    var g = main.querySelector('.grid'); g.classList.toggle('sec-off', !g.querySelector('section:not(.sec-off)'));
    place();
    if (user) { try { localStorage.setItem('mania-tab', n); } catch (e) {} scrollTo(0, 0); }
    dispatchEvent(new Event('resize'));          // canvases redraw
  }
  window.__tab = function (name) { TABS.forEach(function (t, i) { if (t[0] === name && i !== cur) show(i, true); }); };
  btns.forEach(function (b, i) { b.onclick = function () { show(i, true); }; });
  toggle.onclick = function () { closed = !closed; try { localStorage.setItem('mania-nav', closed ? '1' : '0'); } catch (e) {} place(); dispatchEvent(new Event('resize')); };
  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    if (+e.key >= 1 && +e.key <= TABS.length) show(e.key - 1, true);
  });
  addEventListener('resize', place);
  addEventListener('mania-replay-file', function () { window.__tab('Replays'); });
  // jumping to a moment in the song should show the timeline
  main.addEventListener('click', function (e) { if (e.target.closest('#secs button, #secs [tabindex], #patternRows button, #weakList button, #hpDanger')) window.__tab('Timeline'); });

  var box = document.createElement('div'), jobs = [];
  box.className = 'load'; box.setAttribute('role', 'status');
  box.innerHTML = '<div class="load-bar"><i></i></div><div class="load-card"><span class="load-icon"></span><span></span></div>';
  document.body.append(box);
  var text = box.querySelector('.load-card span:last-child'), timer = 0;
  window.__fx = {
    // returns a job; await job.painted before blocking work so the message is on screen
    start: function (msg) {
      var job = { msg: msg };
      jobs.push(job); clearTimeout(timer); text.textContent = msg; box.className = 'load on busy';
      job.painted = new Promise(function (ok) { requestAnimationFrame(function () { setTimeout(ok); }); setTimeout(ok, 100); });
      job.end = function (done) {
        jobs.splice(jobs.indexOf(job), 1);
        if (jobs.length) { text.textContent = jobs[jobs.length - 1].msg; return; }
        if (done) text.textContent = done;
        box.className = done ? 'load on' : 'load';
        timer = setTimeout(function () { box.className = 'load'; }, 1800);
      };
      return job;
    }
  };
  show(cur);
})();
