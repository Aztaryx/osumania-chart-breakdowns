/* Page features layered on top of ui.js: transport and playhead, gameplay preview, compare and player
   profile drawn on the radar, named patterns, hit windows, replay judging, batch and export tools.
   ui.js owns the timeline; everything here talks to it through window.__mania (onDraw, onRun, geom, ...). */
(function () {
  'use strict';
  var M = window.__mania, S = M.state;
  var E = ManiaEngine, P = ManiaPatterns, R = ManiaReplay, J = ManiaJudge, PF = ManiaProfile;
  var $ = function (id) { return document.getElementById(id); };

  /* ---------------- helpers ---------------- */
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function mmss(ms, tenths) { ms = Math.max(0, ms); var s = (ms / 1000 | 0) % 60; return (ms / 60000 | 0) + ':' + pad2(s) + (tenths ? '.' + ((ms % 1000 / 100) | 0) : ''); }
  function sign(x, d) { return (x >= 0 ? '+' : '') + x.toFixed(d); }
  function download(name, data, type) {
    var blob = data instanceof Blob ? data : new Blob([data], { type: type || 'application/octet-stream' });
    var url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; a.click();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  // size a canvas to CSS pixels x device pixels, and hand back a cleared context in CSS units. Only touches width/height when they change.
  function sizeCanvas(cv, w, h) {
    var d = window.devicePixelRatio || 1, W = Math.round(w * d), H = Math.round(h * d);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    cv.style.height = h + 'px';
    var g = cv.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
    return g;
  }
  var MONO = '10.5px "IBM Plex Mono", ui-monospace, monospace', SANS = '700 11px "Torus", system-ui, sans-serif';
  var GRADE_COL = { MAX: '#99ddff', '300': '#a6e64c', '200': '#4fd1a5', '100': '#ffcc22', '50': '#ff8547', miss: '#ff556e' };

  /* ---------------- shared state ---------------- */
  var tlCv = $('tl'), ovCv = $('ov'), wrap = $('tlWrap'), head = $('playhead'), ovHead = $('ovHead');
  var geo = M.geom();
  var cmp = { b: null, label: '' }, show = { b: true, p: true };
  var profile = null, profilePlays = [], profilePlayer = '', weak = [], predicted = null;
  var patterns = [], patternFilter = '';
  var judged = [], judgedFor = null, replayBuf = null;

  /* ---------------- overlay canvases (static annotations, redrawn with the timeline, not per frame) ---------------- */
  function overlay() { var c = document.createElement('canvas'); c.className = 'overlay'; wrap.appendChild(c); return c; }
  var noteCv = overlay(), ovNoteCv = overlay();

  function refreshGeo() {
    geo = M.geom();
    head.style.top = tlCv.offsetTop + 'px'; head.style.height = geo.H + 'px';
    ovHead.style.top = ovCv.offsetTop + 'px'; ovHead.style.height = ovCv.offsetHeight + 'px';
  }

  function drawNotes() {
    var a = S.a; if (!a) return;
    var g = sizeCanvas(noteCv, geo.w, geo.H); noteCv.style.top = tlCv.offsetTop + 'px';
    var v = S.view, span = v[1] - v[0], pw = geo.w - geo.L - geo.R;
    function X(t) { return geo.L + (t - v[0]) / span * pw; }
    if (show.p && weak.length) {                                  // where the player profile says accuracy falls under 90%
      weak.forEach(function (s) {
        var x0 = clamp(X(s.t0), geo.L, geo.L + pw), x1 = clamp(X(s.t1), geo.L, geo.L + pw);
        if (x1 <= x0) return;
        g.fillStyle = 'rgba(255,85,110,.13)'; g.fillRect(x0, geo.compY, x1 - x0, geo.H - geo.compY - 8);
        if (x1 - x0 > 70) { g.fillStyle = '#ff8da0'; g.font = MONO; g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.fillText(s.skill + ' ' + Math.round(s.acc * 100) + '%', x0 + 4, geo.compY + 22); }
      });
    }
    if (cmp.b && show.b) {                                        // compared chart's composite, lined up on the first note
      var B = cmp.b, shift = a.firstT - B.firstT, i0 = Math.max(0, Math.floor((v[0] - shift) / B.binMs) - 1), i1 = Math.min(B.comp.length - 1, Math.ceil((v[1] - shift) / B.binMs) + 1);
      g.save(); g.beginPath(); g.rect(geo.L, geo.compY, pw, geo.compH); g.clip();
      g.setLineDash([6, 4]); g.strokeStyle = '#f4f1fa'; g.lineWidth = 1.8; g.beginPath();
      for (var i = i0; i <= i1; i++) {
        var x = X((i + 0.5) * B.binMs + shift), y = geo.compY + geo.compH - Math.min(1, B.comp[i] / geo.cmax) * geo.compH;
        if (i === i0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.stroke(); g.restore();
    }
  }
  function drawOvNotes() {
    var a = S.a; if (!a) return;
    var w = ovCv.clientWidth, h = ovCv.clientHeight, g = sizeCanvas(ovNoteCv, w, h); ovNoteCv.style.top = ovCv.offsetTop + 'px';
    var pw = w - geo.L - geo.R;
    function X(t) { return geo.L + t / geo.total * pw; }
    if (show.p) { g.fillStyle = 'rgba(255,85,110,.85)'; weak.forEach(function (s) { g.fillRect(X(s.t0), 0, Math.max(2, X(s.t1) - X(s.t0)), 4); }); }
    g.fillStyle = 'rgba(255,153,199,.8)';                         // named pattern spans, honoring the type filter
    patterns.forEach(function (p) { if (!patternFilter || p.type === patternFilter) g.fillRect(X(p.t0), h - 5, Math.max(1.5, X(p.t1) - X(p.t0)), 3); });
  }

  /* ---------------- transport: one clock for playhead, audio and gameplay preview ---------------- */
  var T = { playing: false, t: 0, t0: 0, rate: 1, ctxStart: 0, wall0: 0, src: null, touched: false };
  var audio = { ctx: null, buf: {}, gen: 0 };
  var headVis = false, raf = 0, lastTime = '', lastSeek = -1;

  function audioCtx() { return audio.ctx || (audio.ctx = new (window.AudioContext || window.webkitAudioContext)()); }
  function currentAudio() { var f = S.files[S.cur]; return f && f.audioName ? audio.buf[f.audioName] : null; }
  function songEnd() { return S.a ? Math.max(S.a.lastT + 2500, 1000) : 1000; }
  function nowMs() {
    if (!T.playing) return T.t;
    if (T.src) {
      var lat = (audio.ctx.outputLatency || 0) * 1000;           // what you hear now was scheduled a moment ago
      return Math.max(T.t0, T.t0 + (audio.ctx.currentTime - T.ctxStart) * 1000 - lat);
    }
    return T.t0 + (performance.now() - T.wall0);
  }
  function dropSource() { if (T.src) { T.src.onended = null; try { T.src.stop(); } catch (e) {} T.src = null; } }

  function status(msg) { $('tpStatus').textContent = msg; }
  function refreshStatus() {
    var f = S.files[S.cur];
    status(currentAudio() ? 'Audio ready. Space plays and pauses; click the timeline to place the playhead.'
      : f && f.audioName && !S.demo ? 'Audio is still decoding, or missing from this file. The playhead runs silently meanwhile.'
      : 'No audio loaded (drop an .osz to hear it). The playhead runs silently.');
  }

  function play(from) {
    dropSource(); T.t0 = from; T.rate = S.rate; T.touched = true;
    var buf = currentAudio();
    if (buf) {
      var c = audioCtx(); if (c.state === 'suspended') c.resume();
      var src = c.createBufferSource(); src.buffer = buf; src.playbackRate.value = S.rate; src.connect(c.destination);
      src.start(0, Math.max(0, from * S.rate / 1000));           // file position = timeline time x rate
      src.onended = function () { if (T.src === src) finish(); };
      T.src = src; T.ctxStart = c.currentTime;
    } else T.wall0 = performance.now();
    T.playing = true; $('tpPlay').textContent = 'Pause';
    if (!raf) raf = requestAnimationFrame(tick);
  }
  function pause() {
    if (!T.playing) return;
    T.t = clamp(nowMs(), 0, songEnd()); dropSource(); T.playing = false; $('tpPlay').textContent = 'Play';
    cancelAnimationFrame(raf); raf = 0; frame(T.t);
  }
  function finish() { T.t = songEnd(); dropSource(); T.playing = false; $('tpPlay').textContent = 'Play'; cancelAnimationFrame(raf); raf = 0; frame(T.t); }
  function seekTo(t) {
    t = clamp(t, 0, songEnd()); T.touched = true;
    if (T.playing) play(t); else { T.t = t; frame(t); }
  }

  // follow = page flip: the timeline is only redrawn when the playhead nears the right edge, not every frame
  function follow(t) {
    if (!T.playing || S.dragging || !$('tpFollow').checked) return;
    var v = S.view, span = v[1] - v[0];
    if (t < v[0] || t > v[0] + span * 0.9) M.setView(t - span * 0.1, t - span * 0.1 + span);
  }
  function moveHeads(t) {
    if (!T.touched) return;
    var v = S.view, x = geo.L + (t - v[0]) / (v[1] - v[0]) * (geo.w - geo.L - geo.R), vis = x >= geo.L - 1 && x <= geo.w - geo.R + 1;
    if (vis !== headVis) { head.hidden = !vis; headVis = vis; }
    if (vis) head.style.transform = 'translate3d(' + x.toFixed(1) + 'px,0,0)';
    if (ovHead.hidden) ovHead.hidden = false;
    ovHead.style.transform = 'translate3d(' + (geo.L + clamp(t / geo.total, 0, 1) * (geo.ovW - geo.L - geo.R)).toFixed(1) + 'px,0,0)';
  }
  function readout(t) {
    var txt = mmss(t, true); if (txt !== lastTime) { lastTime = txt; $('tpTime').textContent = txt; }
    var sv = Math.round(clamp(t / songEnd(), 0, 1) * 1000); if (sv !== lastSeek) { lastSeek = sv; $('tpSeek').value = sv; }
  }
  function frame(t) { moveHeads(t); readout(t); follow(t); if (hw.open) drawHighway(t); }
  function tick() {
    raf = 0; if (!T.playing) return;
    var t = nowMs(); T.t = t;
    if (t >= songEnd()) { finish(); return; }
    frame(t);
    raf = requestAnimationFrame(tick);
  }

  $('tpPlay').addEventListener('click', function () { if (!S.a) return; if (T.playing) pause(); else play(T.t >= songEnd() - 50 ? 0 : T.t); });
  $('tpStop').addEventListener('click', function () { dropSource(); T.playing = false; T.t = 0; $('tpPlay').textContent = 'Play'; cancelAnimationFrame(raf); raf = 0; frame(0); });
  $('tpSeek').addEventListener('input', function () { seekTo(+this.value / 1000 * songEnd()); });
  window.addEventListener('mania-seek', function (e) { seekTo(e.detail); });
  document.addEventListener('keydown', function (e) {
    if (/INPUT|SELECT|TEXTAREA|BUTTON/.test(document.activeElement.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Space') { e.preventDefault(); $('tpPlay').click(); }
    else if (e.key === 'f') $('fit').click();
  });

  // audio arrives from ui.js once per file in an .osz; decode now, in the background, keyed by file name
  window.addEventListener('mania-load-start', function () { audio.gen++; audio.buf = {}; dropSource(); T.playing = false; $('tpPlay').textContent = 'Play'; });
  window.addEventListener('mania-audio-bytes', function (e) {
    var gen = audio.gen, d = e.detail;
    audioCtx().decodeAudioData(d.bytes).then(function (b) { if (gen === audio.gen) { audio.buf[d.name] = b; refreshStatus(); } })
      .catch(function (err) { if (gen === audio.gen) status('Audio decode failed: ' + err.message); });
  });

  /* ---------------- gameplay preview ---------------- */
  var hw = { cv: $('gmCanvas'), open: false, speed: 18, mode: 'auto', w: 0, order: [], maxLn: 0, hs: null, he: null, ev: null, useReplay: false };
  function approachMs() { return 11485 / hw.speed; }              // osu!mania scroll speed -> time a note takes to fall

  function hwBuild() {
    var a = S.a, n = a.notes;
    hw.order = n.map(function (_, i) { return i; }).sort(function (x, y) { return n[x].t - n[y].t || x - y; });
    hw.times = Float64Array.from(hw.order, function (j) { return n[j].t; });
    hw.maxLn = 0; n.forEach(function (x) { if (x.ln) hw.maxLn = Math.max(hw.maxLn, x.e - x.t); });
    hwHits();
  }
  function replayReady() { return judgedFor && judgedFor.parsed === S.parsed && judgedFor.rate === S.rate && S.a && judged.length === S.a.notes.length; }
  // when each note is pressed and released: perfectly (autoplay) or as the replay did it
  function hwHits() {
    var a = S.a, n = a.notes, N = n.length, rep = hw.mode === 'replay' && replayReady();
    hw.useReplay = rep; hw.hs = new Float64Array(N); hw.he = new Float64Array(N); hw.ev = null;
    for (var i = 0; i < N; i++) {
      var note = n[i], o = rep ? judged[i] : null, hs, he;
      if (!rep) { hs = note.t; he = note.ln ? note.e : note.t; }
      else {
        hs = o.err == null ? NaN : note.t + o.err / a.rate;
        he = !note.ln ? hs : isNaN(hs) ? NaN : o.tailErr == null ? note.e : note.e + o.tailErr / a.rate;
      }
      hw.hs[i] = hs; hw.he[i] = he;
    }
    if (!rep) return;
    var ev = [];                                                  // every judgement with its time, for combo and running accuracy
    n.forEach(function (note, i) {
      var o = judged[i], hsT = isNaN(hw.hs[i]) ? note.t + 100 : hw.hs[i];
      if (o.lazer) { ev.push([hsT, o.g, o.headPts]); if (o.tailG) ev.push([isNaN(hw.he[i]) ? note.e + 100 : hw.he[i], o.tailG, o.tailPts]); }
      else ev.push([hsT, o.final || o.g, o.pts]);
    });
    ev.sort(function (x, y) { return x[0] - y[0]; });
    var cum = 0, combo = 0;
    hw.ev = { t: new Float64Array(ev.length), g: [], acc: new Float64Array(ev.length), combo: new Int32Array(ev.length) };
    ev.forEach(function (e, k) {
      cum += e[2]; combo = e[1] === 'miss' ? 0 : combo + 1;
      hw.ev.t[k] = e[0]; hw.ev.g.push(e[1]); hw.ev.acc[k] = cum / (k + 1); hw.ev.combo[k] = combo;
    });
  }
  function upper(arr, key) { var lo = 0, hi = arr.length; while (lo < hi) { var m = (lo + hi) >> 1; if (arr[m] <= key) lo = m + 1; else hi = m; } return lo; }

  function hwLayout() { hw.w = hw.cv.clientWidth; }
  function drawHighway(t) {
    var a = S.a; if (!a) return;
    var w = hw.w || hw.cv.clientWidth, h = 460, g = sizeCanvas(hw.cv, w, h), colors = M.colors;
    var laneW = Math.min(78, (w - 24) / 4), x0 = (w - laneW * 4) / 2, hitY = h - 84, app = approachMs(), ppm = hitY / app;
    var c;
    for (c = 0; c < 4; c++) { g.fillStyle = c % 2 ? 'rgba(255,255,255,.028)' : 'rgba(255,255,255,.05)'; g.fillRect(x0 + c * laneW, 0, laneW, h); }
    g.fillStyle = 'rgba(255,255,255,.08)'; for (c = 0; c <= 4; c++) g.fillRect(Math.round(x0 + c * laneW) - 0.5, 0, 1, h);

    var notes = a.notes, order = hw.order, lit = [null, null, null, null], k, lo = 0, hi = order.length, key = t - hw.maxLn - 400;
    while (lo < hi) { var m = (lo + hi) >> 1; if (notes[order[m]].t < key) lo = m + 1; else hi = m; }
    var edge = t + app + 40;
    for (k = lo; k < order.length; k++) {
      var i = order[k], n = notes[i]; if (n.t > edge) break;
      var hs = hw.hs[i], he = hw.he[i], hit = hs <= t, col = colors[n.cls] || colors.none;
      var x = x0 + n.col * laneW + 6, nw = laneW - 12, yHead = hitY - (n.t - t) * ppm, litCol = hw.useReplay ? GRADE_COL[judged[i].g] : '#ffffff';
      if (n.ln) {
        if (hit && t > he) continue;
        var yTail = hitY - (n.e - t) * ppm, held = hit && t <= he, yb = held ? hitY : yHead;
        if (yTail < h && yb > 0) { g.globalAlpha = 0.45; g.fillStyle = col; g.fillRect(x + nw * 0.18, yTail, nw * 0.64, Math.max(2, yb - yTail)); g.globalAlpha = 1; g.fillRect(x, yTail - 3, nw, 6); }
        if (held) lit[n.col] = litCol;
        var gone = !hit && hw.useReplay && isNaN(hs) && t > n.t + 120;
        if (!hit || held) { g.globalAlpha = gone ? 0.35 : 1; g.fillStyle = gone ? '#ff556e' : col; g.fillRect(x, (held ? hitY : yHead) - 7, nw, 14); g.globalAlpha = 1; }
      } else {
        if (hit) { if (t - hs < 90) lit[n.col] = litCol; continue; }
        if (yHead < -10 || yHead > h) continue;
        var missed = hw.useReplay && isNaN(hs) && t > n.t + 120;
        g.globalAlpha = missed ? 0.35 : 1; g.fillStyle = missed ? '#ff556e' : col; g.fillRect(x, yHead - 7, nw, 14);
        if (!missed) { g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(x, yHead - 7, nw, 2); }
        g.globalAlpha = 1;
      }
    }
    for (c = 0; c < 4; c++) {                                     // receptors
      if (lit[c]) { var gr = g.createLinearGradient(0, hitY - 80, 0, hitY); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(1, lit[c]); g.globalAlpha = 0.4; g.fillStyle = gr; g.fillRect(x0 + c * laneW, hitY - 80, laneW, 80); g.globalAlpha = 1; }
      g.fillStyle = lit[c] || 'rgba(255,255,255,.16)'; g.fillRect(x0 + c * laneW + 5, hitY - 3, laneW - 10, 6);
    }
    g.fillStyle = 'rgba(255,255,255,.55)'; g.fillRect(x0, hitY + 3, laneW * 4, 1);

    // HUD
    g.fillStyle = '#a9a1be'; g.font = MONO; g.textAlign = 'left'; g.textBaseline = 'top'; g.fillText(mmss(t, true), 10, 10);
    g.textAlign = 'right';
    if (hw.useReplay && hw.ev) {
      var idx = upper(hw.ev.t, t);
      g.fillText((idx ? hw.ev.acc[idx - 1] * 100 : 100).toFixed(2) + '%', w - 10, 10);
      // combo and judgement sit under the hit line, clear of the falling notes
      g.textAlign = 'center'; g.fillStyle = '#f4f1fa'; g.font = '700 22px "Torus", system-ui, sans-serif'; g.fillText((idx ? hw.ev.combo[idx - 1] : 0) + 'x', w / 2, hitY + 40);
      if (idx) { var age = t - hw.ev.t[idx - 1]; if (age >= 0 && age < 600) { var gg = hw.ev.g[idx - 1]; g.globalAlpha = 1 - age / 600; g.fillStyle = GRADE_COL[gg]; g.font = '700 14px "Torus", system-ui, sans-serif'; g.fillText(gg === 'miss' ? 'MISS' : gg.toUpperCase(), w / 2, hitY + 14); g.globalAlpha = 1; } }
    } else {
      g.fillText('Autoplay · ' + upper(hw.times, t) + ' / ' + notes.length, w - 10, 10);
    }
  }
  function setGameOpen(on) {
    hw.open = on; $('gamePanel').hidden = !on; $('tpGame').setAttribute('aria-pressed', on ? 'true' : 'false');
    if (on) { hwLayout(); hwHits(); drawHighway(T.playing ? nowMs() : T.t); $('gamePanel').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  }
  function updateGameStatus() {
    var ok = replayReady(), opt = $('gmMode').querySelector('option[value="replay"]');
    opt.disabled = !ok; if (!ok && hw.mode === 'replay') { hw.mode = 'auto'; $('gmMode').value = 'auto'; }
    $('gmStatus').textContent = hw.mode === 'replay' && ok ? 'Watching the replay at ' + S.rate + 'x. Hits vanish when pressed; red notes were missed.' : ok ? 'A judged replay is ready: switch Hands to Replay to watch it.' : 'Autoplay hits every note perfectly. Judge a replay to watch it play.';
  }
  $('tpGame').addEventListener('click', function () { setGameOpen(!hw.open); });
  $('gmSpeed').addEventListener('input', function () { hw.speed = +this.value; $('gmSpeedOut').textContent = hw.speed + ' (' + Math.round(approachMs()) + ' ms)'; if (hw.open && !T.playing) drawHighway(T.t); });
  $('gmMode').addEventListener('change', function () { hw.mode = this.value; hwHits(); updateGameStatus(); if (hw.open && !T.playing) drawHighway(T.t); });
  $('gmSpeedOut').textContent = hw.speed + ' (' + Math.round(approachMs()) + ' ms)';

  /* ---------------- radar: compare chart and player limits ---------------- */
  function legendHtml() {
    var chips = [
      ['a', 'This chart', '<line x1="0" y1="4" x2="28" y2="4" stroke="#ff66aa" stroke-width="3" stroke-linecap="round"/>', true, true],
      ['b', cmp.b ? cmp.label : 'Compared chart', '<line x1="0" y1="4" x2="28" y2="4" stroke="#f4f1fa" stroke-width="2" stroke-dasharray="7 5"/>', show.b, !!cmp.b],
      ['p', profile ? (profilePlayer ? profilePlayer + "'s limits" : 'Player limits') : 'Player limits', '<line x1="0" y1="4" x2="28" y2="4" stroke="#f4f1fa" stroke-width="2.4" stroke-dasharray="1.5 5" stroke-linecap="round"/>', show.p, !!profile]
    ];
    return chips.filter(function (c) { return c[0] === 'a' || c[0] === 'p' || c[4]; }).map(function (c) {
      var dis = c[0] === 'a' ? ' disabled' : !c[4] ? ' disabled title="Judge a replay and fit a player profile to see where you break"' : '';
      return '<button type="button" class="lg-chip" data-k="' + c[0] + '" aria-pressed="' + (c[3] && c[4]) + '"' + dis + '><svg viewBox="0 0 28 8">' + c[2] + '</svg>' + esc(c[1]) + '</button>';
    }).join('');
  }
  function updateRadar() {
    var ex = [];
    if (cmp.b && show.b) ex.push({ label: cmp.label, values: cmp.b.skills.map(function (k) { return k.rating; }), dash: '7 5', marker: 'square', width: 2 });
    if (profile && show.p) ex.push({ label: 'Player limits', values: profile.ceil.slice(), dash: '1.5 5', marker: 'diamond', width: 2.4, hollow: profile.evidence.map(function (v) { return v < 10; }) });
    M.setRadarExtras(ex);
    $('radarLegend').innerHTML = legendHtml();
    drawNotes(); drawOvNotes();
  }
  $('radarLegend').addEventListener('click', function (e) {
    var b = e.target.closest('[data-k]'); if (!b || b.disabled) return;
    show[b.getAttribute('data-k')] = !show[b.getAttribute('data-k')]; updateRadar();
  });

  function fillCompareSelect() {
    var sel = $('cmpWith'), old = sel.value;
    var opts = '<option value="">Nothing</option><option value="same">This chart at another rate</option>';
    S.files.forEach(function (f, i) { if (i !== S.cur && f.info.ok) opts += '<option value="' + i + '">' + esc(f.info.version || f.name) + '</option>'; });
    sel.innerHTML = opts;
    sel.value = sel.querySelector('option[value="' + old + '"]') ? old : '';
  }
  function computeCompare() {
    var v = $('cmpWith').value, rate = +$('cmpRate').value; cmp.b = null;
    if (v && S.a) {
      var parsed = v === 'same' ? S.parsed : S.files[+v].parsed;
      cmp.b = E.analyze(parsed, rate, { speedMode: S.speedMode });
      cmp.label = (v === 'same' ? 'This chart' : S.files[+v].info.version || 'Other') + ' @ ' + rate + 'x';
    }
    renderCompare(); updateRadar();
  }
  function renderCompare() {
    var a = S.a, b = cmp.b;
    if (!a || !b) { $('cmpTable').innerHTML = ''; $('cmpResult').textContent = ''; return; }
    $('cmpResult').textContent = 'Composite ' + a.composite.toFixed(2) + ' → ' + b.composite.toFixed(2) + ' (' + sign(b.composite - a.composite, 2) + ')';
    $('cmpTable').innerHTML = '<table class="cmp-table"><thead><tr><th>Skill</th><th>A</th><th>B</th><th>Δ</th></tr></thead><tbody>' +
      a.skills.map(function (k, i) {
        var d = b.skills[i].rating - k.rating;
        return '<tr><td>' + esc(k.name) + '</td><td class="num">' + k.rating.toFixed(2) + '</td><td class="num">' + b.skills[i].rating.toFixed(2) + '</td><td class="num ' + (d > 0.05 ? 'up' : d < -0.05 ? 'down' : '') + '">' + sign(d, 2) + '</td></tr>';
      }).join('') + '</tbody></table>';
  }
  $('cmpWith').addEventListener('change', function () {
    if (this.value === 'same' && Math.abs(+$('cmpRate').value - S.rate) < 0.01) $('cmpRate').value = S.rate > 1.01 ? '1' : '1.5';
    computeCompare();
  });
  $('cmpRate').addEventListener('change', computeCompare);

  /* ---------------- player profile ---------------- */
  function binsFrom(plays) {
    var bins = [];
    plays.forEach(function (x) { for (var i = 0; i < x.bins.n.length; i++) if (x.bins.n[i]) bins.push({ v: x.vectors.map(function (arr) { return arr[i] || 0; }), n: x.bins.n[i], pts: x.bins.pts[i] }); });
    return bins;
  }
  function computeWeak() {
    weak = []; predicted = null; $('playerVerdict').innerHTML = '';
    var a = S.a; if (!a || !profile || profile.ceil.length !== a.skills.length) return;
    var counts = new Array(a.nb).fill(0);
    a.notes.forEach(function (n) { var b = Math.min(a.nb - 1, Math.floor(n.t / a.binMs)); if (b >= 0) counts[b]++; });
    predicted = PF.predictChart(profile, a.skills.map(function (k) { return a.series[k.id]; }), counts);
    var pb = predicted.perBin, start = -1, tally = {};
    for (var b = 0; b <= pb.length; b++) {
      var low = b < pb.length && pb[b] < 0.9;
      if (low && start < 0) start = b;
      if (!low && start >= 0) {
        var worst = start, lim = {};
        for (var j = start; j < b; j++) { if (pb[j] < pb[worst]) worst = j; lim[predicted.limiter[j]] = (lim[predicted.limiter[j]] || 0) + 1; }
        var top = predicted.limiter[worst];
        weak.push({ t0: start * a.binMs, t1: b * a.binMs, skill: a.skills[top].name, acc: pb[worst] });
        tally[top] = (tally[top] || 0) + (b - start); start = -1;
      }
    }
    var main = Object.keys(tally).sort(function (x, y) { return tally[y] - tally[x]; })[0];
    $('playerVerdict').innerHTML = 'Predicted for <b>' + esc(profilePlayer || 'this player') + '</b>: <b class="num">' + (predicted.acc * 100).toFixed(1) + '%</b>' +
      (weak.length ? '. ' + weak.length + ' stretch' + (weak.length > 1 ? 'es' : '') + ' under 90%, mostly limited by ' + esc(a.skills[+main].name) + ' (shaded red on the timeline).' : '. No stretch is predicted under 90%.');
  }
  function renderProfile() {
    computeWeak();
    if (!profile) { $('profileResult').innerHTML = '<p class="method">No fitted profile yet. Judge one or more replays, then fit a profile; it shows up on the radar as the dotted outline.</p>'; updateRadar(); return; }
    var a = S.a;
    $('profileResult').innerHTML = '<table class="tool-table"><thead><tr><th>Skill</th><th>Breaking point</th><th>Evidence</th></tr></thead><tbody>' +
      a.skills.map(function (k, i) {
        var thin = profile.evidence[i] < 10;
        return '<tr><td>' + esc(k.name) + '</td><td class="num">' + (thin ? 'not enough data' : profile.ceil[i].toFixed(2) + '★') + '</td><td class="num">' + profile.evidence[i].toFixed(0) + ' notes</td></tr>';
      }).join('') + '</tbody></table>';
    updateRadar();
  }
  $('fitProfile').addEventListener('click', function () {
    try {
      if (!profilePlays.length) throw new Error('Judge at least one replay that passes reconciliation first.');
      var last = profilePlays[profilePlays.length - 1], mine = profilePlays.filter(function (x) { return x.player === last.player && x.skills === last.skills; });
      var bins = binsFrom(mine);
      profile = PF.fit(bins, last.skills); profilePlayer = last.player; show.p = true;
      $('profileStatus').textContent = 'Fitted for ' + last.player + ' from ' + mine.length + ' replay' + (mine.length > 1 ? 's' : '') + ', ' + bins.length + ' bins.';
      if (window.ManiaStore) ManiaStore.putProfile(last.player, profile).catch(function () {});
      renderProfile();
    } catch (e) { $('profileStatus').textContent = e.message; }
  });
  $('exportProfile').addEventListener('click', function () {
    if (!profile) { $('profileStatus').textContent = 'Nothing to export yet.'; return; }
    $('profileStatus').textContent = 'Profile exported.';
    download('mania-player-profile.json', JSON.stringify(Object.assign({ player: profilePlayer }, profile), null, 2), 'application/json');
  });
  $('importProfile').addEventListener('change', function () {
    var f = this.files[0]; if (!f) return;
    f.text().then(function (t) {
      var p = JSON.parse(t);
      if (!p.ceil || p.ceil.length !== S.a.skills.length) throw new Error('Profile skill count does not match.');
      profile = p; profilePlayer = p.player || ''; show.p = true; $('profileStatus').textContent = 'Profile imported.'; renderProfile();
    }).catch(function (e) { $('profileStatus').textContent = e.message; });
  });

  /* ---------------- replay: load, pair with the chart, judge ---------------- */
  function takeReplay(f, auto) {
    replayBuf = null;
    if (!f) return;
    f.arrayBuffer().then(function (buf) {
      replayBuf = buf;
      if (auto) openTab('replay');
      if (auto && S.a) { $('replayStatus').textContent = f.name + ' loaded; judging.'; $('judgeReplay').click(); $('h-tools').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      else $('replayStatus').textContent = f.name + ' loaded; ' + (S.a ? 'press Judge replay.' : 'load its chart (.osz or .osu) first, then press Judge replay.');
    }).catch(function (e) { $('replayStatus').textContent = e.message; });
  }
  $('replayFile').addEventListener('change', function () { takeReplay(this.files[0], false); });
  window.addEventListener('mania-replay-file', function (e) { takeReplay(e.detail, true); });

  async function judgeNow() {
    var out = $('judgeResult');
    try {
      if (!replayBuf) throw new Error('Choose an .osr replay first.');
      var rep = await R.loadReplay(replayBuf), a = S.a, cur = S.files[S.cur];
      if (window.ManiaStore && !profile) {                        // bring back this player's saved profile
        var saved = await ManiaStore.getProfile(rep.header.player);
        if (saved && saved.profile && saved.profile.ceil.length === a.skills.length) { profile = saved.profile; profilePlayer = rep.header.player; renderProfile(); }
      }
      if (rep.header.mods & R.MODS.RANDOM) throw new Error('Random-mod replays cannot be mapped back to chart columns.');
      var mapMd5 = window.md5 ? window.md5(new TextEncoder().encode(cur.text || '')) : '', pairNote = '';
      if (rep.header.isLazer) {
        var lnCount = a.notes.filter(function (n) { return n.ln; }).length, want = a.notes.length + lnCount, h = rep.header, got = h.nMax + h.n300 + h.n200 + h.n100 + h.n50 + h.nMiss;
        if (got !== want) throw new Error('This replay has ' + got + ' judgements but the selected difficulty has ' + want + ' (' + a.notes.length + ' notes + ' + lnCount + ' long-note tails). Select the difficulty it was played on.');
        pairNote = ' Paired by judgement count: lazer re-saves charts on export, so the file hash cannot match.';
      } else if (rep.header.mapMd5 && mapMd5 && rep.header.mapMd5.toLowerCase() !== mapMd5.toLowerCase()) throw new Error('Replay map MD5 does not match the selected .osu difficulty. Load the exact map version.');
      if (window.ManiaStore) { var storeMd5 = rep.header.isLazer ? rep.header.mapMd5 : mapMd5; if (storeMd5) ManiaStore.putMap(storeMd5, cur.text).catch(function () {}); }
      if (Math.abs(rep.header.rate - a.rate) > 0.001) throw new Error('Replay uses ' + rep.header.rate + 'x; set the chart rate to ' + rep.header.rate + 'x before judging.');

      var result = J.judgeReplay(a, rep), rec = J.reconcile(result.counts, rep.header);
      judged = result.per; judgedFor = { parsed: S.parsed, rate: S.rate }; hw.mode = 'replay'; $('gmMode').value = 'replay';
      hwBuild(); updateGameStatus(); if (hw.open) drawHighway(T.playing ? nowMs() : T.t);
      var bins = J.binOutcomes(a, judged);
      if (window.ManiaStore) ManiaStore.putPlay({ replayMd5: rep.header.replayMd5, mapMd5: rep.header.mapMd5, player: rep.header.player, mods: rep.header.mods, rate: rep.header.rate, date: rep.header.date.toISOString(), errs: judged.map(function (x) { return x.err == null ? 32767 : x.err; }), tailErrs: judged.map(function (x) { return x.tailErr == null ? 32767 : x.tailErr; }), judging: result.mode }).catch(function () {});
      var ok = rec.pct <= 0.05;
      out.innerHTML = '<p><b>' + esc(rep.header.player) + '</b> · ' + rep.header.date.toLocaleString() + ' · ' + rep.header.rate + 'x</p>' +
        '<p class="num">Accuracy ' + (result.acc * 100).toFixed(2) + '% · reconcile gap ' + (rec.pct * 100).toFixed(2) + '% (' + rec.offBy + ' of ' + result.judgements + ' judgements)</p>' +
        '<p class="method">' + (result.mode === 'lazer' ? 'Lazer judging: long-note heads and tails count separately.' : 'Stable judging: one result per long note.') + pairNote + '</p>' +
        '<p>' + J.GRADES.map(function (g) { return g + ': ' + result.counts[g] + ' (header ' + rec.want[g] + ')'; }).join(' · ') + '</p>' +
        '<p class="method">' + (ok ? 'Replay passed the 5% reconciliation check and is eligible for profile fitting. ' : 'Reconciliation exceeds 5%; this replay is excluded from profile fitting. ') + 'Open Gameplay preview under the timeline to watch it.</p>';
      status('Replay judged. Open Gameplay preview to watch it play.');
      if (ok && !profilePlays.some(function (x) { return x.replayMd5 && x.replayMd5 === rep.header.replayMd5; })) {
        profilePlays.push({ bins: bins, vectors: a.skills.map(function (k) { return Array.from(a.series[k.id]); }), skills: a.skills.length, player: rep.header.player, rate: rep.header.rate, replayMd5: rep.header.replayMd5 });
      }
    } catch (e) { out.textContent = e.message; }
  }
  $('judgeReplay').addEventListener('click', judgeNow);

  /* ---------------- named patterns and hit windows ---------------- */
  function renderPatterns() {
    var list = patterns.filter(function (p) { return !patternFilter || p.type === patternFilter; }), sum = P.summarize(patterns), labels = P.LABELS;
    $('patternCounts').textContent = Object.keys(sum).map(function (k) { return labels[k] + ': ' + sum[k].count; }).join(' · ') || 'No named patterns found';
    $('patternRows').innerHTML = list.slice(0, 250).map(function (p, i) {
      return '<button class="sec" data-pattern="' + i + '" type="button"><span class="rk">' + (i + 1) + '</span><span><span class="w">' + labels[p.type] + '</span><br><span class="d">' + mmss(p.t0) + ' – ' + mmss(p.t1) + ' · ' + p.rows + ' rows</span></span><span class="sv">' + p.rows + '<small>rows</small></span></button>';
    }).join('') || '<p class="method">No patterns match this filter.</p>';
    drawOvNotes();
    var shown = list;
    $('patternRows').onclick = function (e) { var el = e.target.closest('[data-pattern]'); if (!el) return; var p = shown[+el.getAttribute('data-pattern')]; M.setView(p.t0 - 1000, p.t1 + 1000); $('h-tl').scrollIntoView({ behavior: 'smooth' }); };
  }
  $('patternType').addEventListener('change', function () { patternFilter = this.value; renderPatterns(); });
  function renderTiming() {
    var a = S.a, w = J.lazerWindows(a.info.od, 0), bl = 60000 / a.stats.mainBpm, rows = [['MAX', w.MAX], ['300', w['300']], ['200', w['200']], ['100', w['100']], ['50', w['50']], ['Miss', w.miss]];
    $('windowTable').innerHTML = '<table class="tool-table" style="margin-top:0"><thead><tr><th>Grade</th><th>±ms</th><th>LN release ±ms</th><th>1/4 snap ms</th></tr></thead><tbody>' +
      rows.map(function (x) { return '<tr><td>' + x[0] + '</td><td class="num">' + x[1].toFixed(1) + '</td><td class="num">' + (x[1] * 1.5).toFixed(1) + '</td><td class="num">' + (bl / 4).toFixed(1) + '</td></tr>'; }).join('') + '</tbody></table>';
  }

  /* ---------------- tabs, batch, export ---------------- */
  function openTab(name) {
    document.querySelectorAll('[data-tab]').forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-tab') === name ? 'true' : 'false'); });
    document.querySelectorAll('[data-pane]').forEach(function (p) { p.hidden = p.getAttribute('data-pane') !== name; });
  }
  $('toolTabs').addEventListener('click', function (e) { var b = e.target.closest('[data-tab]'); if (b) openTab(b.getAttribute('data-tab')); });

  $('batchRun').addEventListener('click', async function () {
    var files = Array.prototype.slice.call($('batchFiles').files), rows = [];      // keep only the numbers, not the analyses
    for (var i = 0; i < files.length; i++) {
      var f = files[i], entries = [];
      try {
        entries = /\.osz$/i.test(f.name) ? await ManiaZip.readOsz(await f.arrayBuffer()) : [{ name: f.name, text: await f.text() }];
        entries.forEach(function (en) {
          var p = E.parseOsu(en.text), inf = E.chartInfo(p);
          if (inf.ok) { var a = E.analyze(p, 1, { speedMode: S.speedMode }); rows.push({ name: inf.title + ' [' + inf.version + ']', composite: a.composite, len: a.stats.length, nps: a.stats.avgNps, skills: a.skills.map(function (k) { return k.rating; }) }); }
        });
      } catch (err) { rows.push({ name: f.name + ' — ' + err.message, composite: null }); }
      if (i % 5 === 4) await new Promise(function (r) { setTimeout(r, 0); });       // let the page breathe
    }
    rows.sort(function (x, y) { return (y.composite || 0) - (x.composite || 0); });
    $('batchTable').innerHTML = '<div style="overflow:auto"><table class="tool-table"><thead><tr><th>Chart</th><th>Composite</th><th>Length</th><th>NPS</th>' + E.SKILLS.map(function (k) { return '<th>' + esc(k.name) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r) { return '<tr><td>' + esc(r.name) + '</td><td class="num">' + (r.composite != null ? r.composite.toFixed(2) : '—') + '</td><td class="num">' + (r.composite != null ? (r.len / 1000).toFixed(0) + 's' : '—') + '</td><td class="num">' + (r.composite != null ? r.nps.toFixed(1) : '—') + '</td>' + (r.skills ? r.skills.map(function (v) { return '<td class="num">' + v.toFixed(2) + '</td>'; }).join('') : '') + '</tr>'; }).join('') + '</tbody></table></div>';
  });

  $('exportJson').addEventListener('click', function () {
    var a = S.a; download('mania-breakdown.json', JSON.stringify({ title: S.title, rate: a.rate, speedMode: a.speedMode, composite: a.composite, stats: a.stats, skills: a.skills, sections: a.sections, patterns: patterns }, null, 2), 'application/json');
  });
  $('exportPng').addEventListener('click', function () {
    var cvs = [tlCv, ovCv], w = Math.max(cvs[0].width, cvs[1].width), h = cvs.reduce(function (n, c) { return n + c.height; }, 0), c = document.createElement('canvas');
    c.width = w; c.height = h; var g = c.getContext('2d'); g.fillStyle = '#14111d'; g.fillRect(0, 0, w, h);
    var y = 0; cvs.forEach(function (x) { g.drawImage(x, 0, y); y += x.height; });
    c.toBlob(function (b) { download('mania-timeline.png', b, 'image/png'); });
  });
  $('practiceExport').addEventListener('click', function () {
    var v = S.view, src = S.files[S.cur].text;
    if (!src) { $('exportStatus').textContent = 'Original .osu text unavailable.'; return; }
    var start = Math.max(0, v[0] - 500), end = v[1] + 500, out = [], inHit = false;
    src.split(/\r?\n/).forEach(function (line) {
      if (/^\[HitObjects\]/.test(line)) { inHit = true; out.push(line); return; }
      if (/^\[/.test(line) && inHit) inHit = false;
      if (inHit) { var t = +line.split(',')[2]; if (t >= start && t <= end) out.push(line); } else out.push(line);
    });
    var txt = out.join('\n').replace(/^PreviewTime:.*$/m, 'PreviewTime: ' + Math.round(start));
    if (!/^PreviewTime:/m.test(txt)) txt = txt.replace(/^(\[General\])$/m, '$1\nPreviewTime: ' + Math.round(start));
    download('mania-practice-' + Math.round(start) + '-' + Math.round(end) + '.osu', txt, 'text/plain');
    $('exportStatus').textContent = 'Practice chart exported; original audio and timing retained.';
  });
  $('calibrate').addEventListener('click', function () {
    try {
      var charts = $('calibrationRanks').value.split(/\r?\n/).map(function (line) {
        var m = line.trim().match(/^(\d+)\s*,\s*(\d+(?:\.\d+)?)$/); if (!m) return null;
        var f = S.files[+m[1]]; if (!f || !f.info.ok) throw new Error('Invalid loaded difficulty index: ' + m[1]);
        return { parsed: f.parsed, rank: +m[2], label: f.info.title + ' [' + f.info.version + ']', rate: 1, speedMode: S.speedMode };
      }).filter(Boolean);
      var result = ManiaCalibration.fit(charts, E);
      download('mania-calibrated-class-refs.json', JSON.stringify(result, null, 2), 'application/json');
      $('exportStatus').textContent = 'Rank fit complete; loss ' + result.loss + '. Re-run golden tests before adopting refs.';
    } catch (e) { $('exportStatus').textContent = e.message; }
  });

  /* ---------------- timeline extras: pinned tooltip, skill toggles, URL state, low FX ---------------- */
  var tip = $('tip'), pinned = false;
  tip.style.pointerEvents = 'auto';
  tip.addEventListener('click', function () { pinned = !pinned; tip.style.borderColor = pinned ? 'var(--accent)' : 'var(--axis)'; });
  tlCv.addEventListener('pointerleave', function (e) { if (pinned) e.stopImmediatePropagation(); }, true);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { pinned = false; tip.hidden = true; } });

  $('skillToggles').innerHTML = E.SKILLS.map(function (k) { return '<label style="white-space:nowrap"><input type="checkbox" data-skill-toggle="' + k.id + '" checked> ' + esc(k.name) + '</label>'; }).join('');
  window.__maniaHiddenSkills = [];
  $('skillToggles').addEventListener('change', function (e) {
    var id = e.target.getAttribute('data-skill-toggle'); if (!id) return;
    var hidden = window.__maniaHiddenSkills, ix = hidden.indexOf(id);
    if (e.target.checked && ix >= 0) hidden.splice(ix, 1);
    if (!e.target.checked && ix < 0) hidden.push(id);
    M.setView(S.view[0], S.view[1]);
  });

  // view, rate and difficulty in the URL. replaceState once the view has settled: no history entry per pan, no work per frame
  var hashTimer = 0;
  function writeHash() { if (S.a) try { history.replaceState(null, '', '#t=' + Math.round(S.view[0]) + '-' + Math.round(S.view[1]) + '&r=' + S.rate + '&d=' + S.cur); } catch (e) {} }

  (function () {      // Low FX toggle. The CSS lives under html[data-quality="low"] in index.html; a script in <head> applies the saved choice early.
    var b = $('lowFx'), root = document.documentElement;
    if (!b) return;
    function apply(on) { if (on) root.setAttribute('data-quality', 'low'); else root.removeAttribute('data-quality'); b.setAttribute('aria-pressed', on ? 'true' : 'false'); }
    apply(root.getAttribute('data-quality') === 'low');
    b.addEventListener('click', function () {
      var on = root.getAttribute('data-quality') !== 'low'; apply(on);
      try { localStorage.setItem('mania-low-fx', on ? '1' : '0'); } catch (e) {}
    });
  })();

  /* ---------------- wiring to ui.js ---------------- */
  M.onDraw(function () {
    refreshGeo(); drawNotes();
    if (T.touched) moveHeads(T.t);
    clearTimeout(hashTimer); hashTimer = setTimeout(writeHash, 400);
  });

  var lastParsed = null, lastFiles = null, firstRun = true;
  M.onRun(function (a) {
    refreshGeo();
    var fresh = S.parsed !== lastParsed;
    if (S.files !== lastFiles) { lastFiles = S.files; $('cmpWith').value = ''; }     // a new file set invalidates the compare choice
    // a new rate rescales timeline time: keep the same spot in the song instead of the same number of ms
    var song = (T.playing ? nowMs() : T.t) * T.rate, was = T.playing;
    dropSource(); T.playing = false; $('tpPlay').textContent = 'Play'; cancelAnimationFrame(raf); raf = 0;
    if (fresh) { T.t = 0; T.touched = false; head.hidden = true; headVis = false; ovHead.hidden = true; judged = []; judgedFor = null; if (hw.mode === 'replay') { hw.mode = 'auto'; $('gmMode').value = 'auto'; } }
    else T.t = song / S.rate;
    T.rate = S.rate; lastParsed = S.parsed;

    patterns = P.findPatterns(a);
    fillCompareSelect(); computeCompare();
    renderPatterns(); renderTiming(); renderProfile();
    hwBuild(); updateGameStatus(); refreshStatus();
    refreshGeo();
    if (was && !fresh) play(T.t); else frame(T.t);

    if (firstRun) {                                              // restore a saved view/rate from the URL, once
      firstRun = false;
      var hm = location.hash.match(/t=(\d+)-(\d+)&r=([0-9.]+)&d=(\d+)/);
      if (hm) setTimeout(function () { if (Math.abs(+hm[3] - S.rate) > 0.001) M.setRate(+hm[3], true); setTimeout(function () { M.setView(+hm[1], +hm[2]); }, 140); }, 0);
    }
  });

  window.addEventListener('resize', function () { requestAnimationFrame(function () { refreshGeo(); hwLayout(); drawOvNotes(); drawNotes(); if (hw.open && !T.playing) drawHighway(T.t); if (T.touched) moveHeads(T.t); }); });
  window.ManiaAddon = { refresh: function () { M.setView(S.view[0], S.view[1]); } };
})();
