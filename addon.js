/* Page features layered on top of ui.js: transport and playhead, gameplay preview, compare and player
   profile drawn on the radar, named patterns, hit windows, replay judging, batch and export tools.
   ui.js owns the timeline; everything here talks to it through window.__mania (onDraw, onRun, geom, ...). */
(function () {
  'use strict';
  var M = window.__mania, S = M.state;
  var E = ManiaEngine, P = ManiaPatterns, R = ManiaReplay, J = ManiaJudge, PF = ManiaProfile, I = ManiaInsights, H = ManiaHealth;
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
    var d = Math.min(window.devicePixelRatio || 1, 2), W = Math.round(w * d), H = Math.round(h * d);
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
  var cmp = { b: null, label: '' }, cmpExternal = null, show = { b: true, p: true };
  var profile = null, profilePlayer = '', weak = [], predicted = null;
  var patterns = [], patternFilter = '';
  var judged = [], judgedFor = null, replayBuf = null, replayQueue = [];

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

  function setPlayLabel(on) { document.body.classList.toggle('playing', !!on); setLabel(on); }
  function setLabel(on) { $('tpPlay').textContent = $('gmPlay').textContent = on ? 'Pause' : 'Play'; }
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
    if (buf && from * S.rate / 1000 < buf.duration - 0.02) {      // past the end of the audio the clock runs silently
      var c = audioCtx(); if (c.state === 'suspended') c.resume();
      var src = c.createBufferSource(); src.buffer = buf; src.playbackRate.value = S.rate; src.connect(c.destination);
      src.start(0, Math.max(0, from * S.rate / 1000));           // file position = timeline time x rate
      src.onended = function () {                               // the audio ran out, maybe before the chart did
        if (T.src !== src) return;
        var t = nowMs();
        if (t >= songEnd() - 50) { finish(); return; }
        T.src = null; T.t0 = t; T.wall0 = performance.now();
      };
      T.src = src; T.ctxStart = c.currentTime;
    } else T.wall0 = performance.now();
    T.playing = true; setPlayLabel(true);
    if (!raf) raf = requestAnimationFrame(tick);
  }
  function pause() {
    if (!T.playing) return;
    T.t = clamp(nowMs(), 0, songEnd()); dropSource(); T.playing = false; setPlayLabel(false);
    cancelAnimationFrame(raf); raf = 0; frame(T.t);
  }
  function finish() { T.t = songEnd(); dropSource(); T.playing = false; setPlayLabel(false); cancelAnimationFrame(raf); raf = 0; frame(T.t); }
  function seekTo(t) {
    t = clamp(t, 0, songEnd()); T.touched = true;
    if (T.playing) play(t); else { T.t = t; frame(t); }
  }

  // follow = page flip: the timeline is only redrawn when the playhead nears the right edge, not every frame
  function follow(t) {
    if (!T.playing || S.dragging || !$('tpFollow').checked) return;
    var v = S.view, span = v[1] - v[0];
    if (t >= v[0] && t <= v[0] + span * 0.9) return;
    var v0 = clamp(t - span * 0.1, 0, Math.max(0, geo.total - span));
    if (Math.abs(v0 - v[0]) > 1) M.setView(v0, v0 + span);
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
  function frame(t) { moveHeads(t); moveHealthHead(t); readout(t); follow(t); if (hw.open && !$('gamePanel').classList.contains('sec-off')) drawHighway(t); }
  function tick() {
    raf = 0; if (!T.playing) return;
    var t = nowMs(); T.t = t;
    if (t >= songEnd()) { finish(); return; }
    frame(t);
    raf = requestAnimationFrame(tick);
  }

  $('tpPlay').addEventListener('click', function () { if (!S.a) return; if (T.playing) pause(); else play(T.t >= songEnd() - 50 ? 0 : T.t); });
  $('tpStop').addEventListener('click', function () { dropSource(); T.playing = false; T.t = 0; setPlayLabel(false); cancelAnimationFrame(raf); raf = 0; frame(0); });
  $('tpSeek').addEventListener('input', function () { seekTo(+this.value / 1000 * songEnd()); });
  window.addEventListener('mania-seek', function (e) { seekTo(e.detail); });
  document.addEventListener('keydown', function (e) {
    var el = document.activeElement;
    if (/SELECT|TEXTAREA|BUTTON/.test(el.tagName) || (el.tagName === 'INPUT' && !/range|checkbox/.test(el.type)) || el.closest('dialog') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Space') { e.preventDefault(); $('tpPlay').click(); }
    else if (e.key === 'f') $('fit').click();
  });

  // a mouse or touch click must not leave focus on a button or slider, or Space presses it again instead of playing
  document.addEventListener('click', function (e) { var b = e.detail > 0 && e.target.closest('button'); if (b && !b.closest('dialog')) b.blur(); });
  document.addEventListener('pointerup', function (e) { if (e.target.matches('input[type=range], input[type=checkbox]')) e.target.blur(); });

  // audio arrives from ui.js once per file in an .osz; decode now, in the background, keyed by file name
  window.addEventListener('mania-load-start', function () { audio.gen++; audio.buf = {}; dropSource(); T.playing = false; setPlayLabel(false); });
  window.addEventListener('mania-audio-bytes', function (e) {
    var gen = audio.gen, d = e.detail;
    var job = window.__fx && __fx.start('Loading audio'); $('tpPlay').classList.add('loading');
    audioCtx().decodeAudioData(d.bytes).finally(function () { $('tpPlay').classList.remove('loading'); if (job) job.end('Audio ready'); }).then(function (b) { if (gen === audio.gen) { audio.buf[d.name] = b; refreshStatus(); if (T.playing && !T.src && currentAudio() === b) play(nowMs()); } })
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
    hw.useReplay = rep; hw.hp = rep ? I.healthGraph(a, judged, a.info.hp || 5).points : null; hw.hs = new Float64Array(N); hw.he = new Float64Array(N); hw.ev = null;
    for (var i = 0; i < N; i++) {
      var note = n[i], o = rep ? judged[i] : null, hs, he;
      if (!rep) { hs = note.t; he = note.ln ? note.e : note.t; }
      else {
        hs = o.err == null || o.g === 'miss' ? NaN : note.t + o.err / a.rate;
        he = !note.ln ? hs : isNaN(hs) ? NaN : o.tailErr == null ? note.e : note.e + o.tailErr / a.rate;
      }
      hw.hs[i] = hs; hw.he[i] = he;
    }
    if (!rep) return;
    var ev = [];                                                  // every judgement with its time, for combo and running accuracy
    n.forEach(function (note, i) {
      var o = judged[i], hsT = isNaN(hw.hs[i]) ? note.t + 100 : hw.hs[i];
      if (o.lazer) { if (o.g) ev.push([hsT, o.g, o.headPts]); if (o.tailG) ev.push([isNaN(hw.he[i]) ? note.e + 100 : hw.he[i], o.tailG, o.tailPts]); }
      else if (o.final || o.g) ev.push([hsT, o.final || o.g, o.pts]);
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
      var judgedNote = hw.useReplay && !!judged[i].g;               // a partial replay leaves later notes unjudged
      var x = x0 + n.col * laneW + 6, nw = laneW - 12, yHead = hitY - (n.t - t) * ppm, litCol = hw.useReplay ? GRADE_COL[judged[i].g] : '#ffffff';
      if (n.ln) {
        if (hit && t > he) continue;
        var yTail = hitY - (n.e - t) * ppm, held = hit && t <= he, yb = held ? hitY : yHead;
        if (yTail < h && yb > 0) { g.globalAlpha = 0.45; g.fillStyle = col; g.fillRect(x + nw * 0.18, yTail, nw * 0.64, Math.max(2, yb - yTail)); g.globalAlpha = 1; g.fillRect(x, yTail - 3, nw, 6); }
        if (held) lit[n.col] = litCol;
        var gone = !hit && judgedNote && isNaN(hs) && t > n.t + 120;
        if (!hit || held) { g.globalAlpha = gone ? 0.35 : 1; g.fillStyle = gone ? '#ff556e' : col; g.fillRect(x, (held ? hitY : yHead) - 7, nw, 14); g.globalAlpha = 1; }
      } else {
        if (hit) { if (t - hs < 90) lit[n.col] = litCol; continue; }
        if (yHead < -10 || yHead > h) continue;
        var missed = judgedNote && isNaN(hs) && t > n.t + 120;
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

    // HP bar: the replay's simulated health, or the prediction
    var hpNow = hw.useReplay ? H.sampleAt(hw.hp, t, 'hp') : health ? H.sampleAt(health.points, t, 'mid') : null;
    if (hpNow != null) {
      var bx = Math.min(w - 12, x0 + laneW * 4 + 8), bh = hitY * 0.6;
      g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(bx, hitY - bh, 8, bh);
      g.fillStyle = hpColor(hpNow); g.fillRect(bx, hitY - bh * hpNow, 8, bh * hpNow);
      g.fillStyle = '#a9a1be'; g.font = MONO; g.textAlign = 'center'; g.textBaseline = 'top'; g.fillText('HP', bx + 4, hitY + 4);
    }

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
    if (on) {
      hwLayout(); hwHits();
      if (!T.touched && S.a) seekTo(Math.max(0, S.a.firstT - 1500));
      drawHighway(T.playing ? nowMs() : T.t); $('gamePanel').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  }
  $('gmPlay').addEventListener('click', function () { $('tpPlay').click(); });
  $('gmBack').addEventListener('click', function () { if (S.a) seekTo((T.playing ? nowMs() : T.t) - 5000); });
  $('gmFwd').addEventListener('click', function () { if (S.a) seekTo((T.playing ? nowMs() : T.t) + 5000); });
  $('gmCanvas').addEventListener('click', function () { $('tpPlay').click(); });
  function updateGameStatus() {
    var ok = replayReady(), opt = $('gmMode').querySelector('option[value="replay"]');
    opt.disabled = !ok; if (!ok && hw.mode === 'replay') { hw.mode = 'auto'; $('gmMode').value = 'auto'; }
    $('gmStatus').textContent = hw.mode === 'replay' && ok ? 'Watching the replay at ' + S.rate + 'x. Hits vanish when pressed; red notes were missed.' : ok ? 'A judged replay is ready: switch Hands to Replay to watch it.' : 'Autoplay hits every note perfectly. Judge a replay to watch it play.';
  }
  $('tpGame').addEventListener('click', function () { setGameOpen(!hw.open); });
  $('gmSpeed').addEventListener('input', function () { hw.speed = +this.value; $('gmSpeedOut').textContent = hw.speed + ' (' + Math.round(approachMs()) + ' ms)'; if (hw.open && !T.playing) drawHighway(T.t); });
  $('gmMode').addEventListener('change', function () { hw.mode = this.value; hwHits(); updateGameStatus(); if (hw.open && !T.playing) drawHighway(T.t); });
  $('gmSpeedOut').textContent = hw.speed + ' (' + Math.round(approachMs()) + ' ms)';

  /* ---------------- health prediction ---------------- */
  var health = null, healthTimer = 0, healthLevel = 6;
  try { healthLevel = +localStorage.getItem('mania-health-level') || 6; } catch (e) {}
  function hpColor(v) { return v > 0.5 ? '#a6e64c' : v > 0.2 ? '#ffcc22' : '#ff556e'; }
  function hasProfile() { return !!(profile && S.a && profile.ceil.length === S.a.skills.length); }
  function scheduleHealth() { health = null; clearTimeout(healthTimer); healthTimer = setTimeout(computeHealth, 80); }
  function computeHealth() {
    var a = S.a; if (!a) return;
    var mode = $('hpSource'), opt = mode.querySelector('option[value="profile"]');
    opt.disabled = !hasProfile(); if (opt.disabled) mode.value = 'level';
    var mine = mode.value === 'profile';
    $('hpLevel').disabled = mine; $('hpLevelOut').textContent = mine ? 'from profile' : healthLevel.toFixed(1) + '★';
    health = H.predict(a, { ceil: mine ? profile.ceil : a.skills.map(function () { return healthLevel; }), outcomes: mine ? profile.outcomes : null });
    var pct = health.failChance * 100;
    $('hpVerdict').innerHTML = 'Fail chance <b class="num" style="color:' + hpColor(1 - health.failChance) + '">' + (pct > 0 && pct < 1 ? '<1' : pct > 99 && pct < 100 ? '>99' : Math.round(pct)) + '%</b>' +
      (health.failAt != null ? ' (typically around ' + mmss(health.failAt) + ')' : '') + ' · typical lowest HP <b class="num">' + Math.round(health.medianMin * 100) + '%</b> · chart HP ' + health.hp;
    $('hpDanger').hidden = !health.worst;
    if (health.worst) $('hpDanger').textContent = 'Most draining stretch: ' + mmss(health.worst.t0) + '–' + mmss(health.worst.t1);
    $('hpMethod').textContent = 'An estimate from ' + health.runs + ' simulated attempts using the lazer mania health rules. ' +
      (mine ? (health.personal ? 'Judgement odds come from your saved replays, filled in with an assumed curve where they have little data.' : 'Uses your fitted skill limits with an assumed judgement curve.')
        : 'Assumes every skill limit equals the level above, with an assumed (not measured) judgement curve. Fit a player profile from replays for a personal prediction.');
    drawHealth(); if (hw.open && !T.playing) drawHighway(T.t);
  }
  function healthX(t, w) { return 34 + clamp(t / songEnd(), 0, 1) * (w - 42); }
  function drawHealth() {
    var cv = $('hpCanvas'), w = cv.clientWidth; if (!health || !w) return;
    var h = 150, g = sizeCanvas(cv, w, h), pts = health.points;
    function Y(v) { return 8 + (1 - v) * (h - 26); }
    g.font = MONO; g.textBaseline = 'middle'; g.textAlign = 'right';
    [0, 0.5, 1].forEach(function (v) { g.fillStyle = 'rgba(180,170,210,.2)'; g.fillRect(34, Y(v), w - 42, 1); g.fillStyle = '#a9a1be'; g.fillText(v * 100 + '%', 30, Y(v)); });
    if (health.worst) { g.fillStyle = 'rgba(255,85,110,.14)'; g.fillRect(healthX(health.worst.t0, w), Y(1), Math.max(2, healthX(health.worst.t1, w) - healthX(health.worst.t0, w)), Y(0) - Y(1)); }
    function path(key, reverse) { for (var i = 0; i < pts.length; i++) { var p = pts[reverse ? pts.length - 1 - i : i]; g.lineTo(healthX(p.t, w), Y(p[key])); } }
    g.beginPath(); path('high'); path('low', true); g.closePath(); g.fillStyle = 'rgba(113,200,255,.18)'; g.fill();
    g.beginPath(); path('mid'); g.strokeStyle = '#71c8ff'; g.lineWidth = 2; g.stroke();
    g.fillStyle = '#a9a1be'; g.textBaseline = 'alphabetic'; g.textAlign = 'left'; g.fillText('0:00', 34, h - 4); g.textAlign = 'right'; g.fillText(mmss(songEnd()), w - 8, h - 4);
    moveHealthHead(T.t);
  }
  function moveHealthHead(t) {
    var w = $('hpCanvas').clientWidth; $('hpHead').hidden = !(T.touched && w);
    if (T.touched && w) $('hpHead').style.transform = 'translateX(' + healthX(t, w).toFixed(1) + 'px)';
  }
  $('hpSource').addEventListener('change', computeHealth);
  $('hpLevel').value = healthLevel;
  $('hpLevel').addEventListener('input', function () {
    healthLevel = +this.value; $('hpLevelOut').textContent = healthLevel.toFixed(1) + '★';
    try { localStorage.setItem('mania-health-level', healthLevel); } catch (e) {}
    scheduleHealth();
  });
  $('hpCanvas').addEventListener('click', function (e) { var r = this.getBoundingClientRect(); seekTo((e.clientX - r.left - 34) / (r.width - 42) * songEnd()); });
  $('hpDanger').addEventListener('click', function () { var d = health && health.worst; if (!d) return; M.setView(d.t0 - 1000, d.t1 + 1000); seekTo(d.t0 - 1000); $('h-tl').scrollIntoView({ behavior: 'smooth' }); });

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
    }).join('') + ((profile && show.p && profile.evidence.some(function (v) { return v < minEv(); })) ? '<span class="method" style="font-size:11px;margin-left:4px">◇ = low data (&lt;' + minEv() + ' notes)</span>' : '');
  }
  function updateRadar() {
    var ex = [];
    if (cmp.b && show.b) ex.push({ label: cmp.label, values: cmp.b.skills.map(function (k) { return k.rating; }), dash: '7 5', marker: 'square', width: 2 });
    if (profile && show.p) ex.push({ label: 'Player limits', values: profile.ceil.slice(), dash: '1.5 5', marker: 'diamond', width: 2.4, hollow: profile.evidence.map(function (v) { return v < minEv(); }) });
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
    if (cmpExternal) opts += '<option value="external">' + esc(cmpExternal.info.version || cmpExternal.name) + ' (external)</option>';
    sel.innerHTML = opts;
    sel.value = sel.querySelector('option[value="' + old + '"]') ? old : '';
  }
  function computeCompare() {
    var v = $('cmpWith').value, rate = +$('cmpRate').value; cmp.b = null;
    var rateSel = $('cmpRate');
    if (rateSel) { rateSel.disabled = !v; if (rateSel.parentElement) rateSel.parentElement.style.opacity = v ? '' : '0.5'; }
    if (v && S.a) {
      var parsed = v === 'same' ? S.parsed : v === 'external' ? cmpExternal.parsed : S.files[+v].parsed;
      cmp.b = E.analyze(parsed, rate, { speedMode: S.speedMode });
      cmp.label = (v === 'same' ? 'This chart' : v === 'external' ? cmpExternal.info.version || cmpExternal.name : S.files[+v].info.version || 'Other') + ' @ ' + rate + 'x';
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
  function zoomView(factor) { var v = S.view, mid = (v[0] + v[1]) / 2, half = (v[1] - v[0]) * factor / 2; M.setView(mid - half, mid + half); }
  $('zoomIn').addEventListener('click', function () { zoomView(0.7); });
  $('zoomOut').addEventListener('click', function () { zoomView(1.4); });
  $('cmpFile').addEventListener('change', async function () {
    var f = this.files[0]; if (!f) return;
    try {
      var entries = /\.osz$/i.test(f.name) ? await ManiaZip.readOsz(await f.arrayBuffer()) : [{ name: f.name, text: await f.text() }];
      var found = null;
      entries.some(function (en) { var parsed = E.parseOsu(en.text), info = E.chartInfo(parsed); if (info.ok) { found = { name: en.name || f.name, parsed: parsed, info: info }; return true; } return false; });
      if (!found) throw new Error('No supported 4K mania difficulty found in that file.');
      cmpExternal = found; fillCompareSelect(); $('cmpWith').value = 'external'; computeCompare();
    } catch (e) { $('cmpResult').textContent = e.message; }
    this.value = '';
  });

  /* ---------------- player profile ---------------- */
  var ENGINE_VER = 'ln2-rel10-hp1', analyzeMem = {}, analyzeMemKeys = [], lastHistory = { mine: [], snapshots: [], names: [] };
  function analyzeCached(parsed, rate, speedMode, key) {
    if (!key) return E.analyze(parsed, rate, { speedMode: speedMode });
    var ck = key + '|' + (+rate || 1).toFixed(3) + '|' + speedMode;
    if (analyzeMem[ck]) return analyzeMem[ck];
    var res = E.analyze(parsed, rate, { speedMode: speedMode });
    analyzeMem[ck] = res; analyzeMemKeys.push(ck);
    if (analyzeMemKeys.length > 60) delete analyzeMem[analyzeMemKeys.shift()];
    return res;
  }
  var toastTimer = 0;
  function showToast(title, sub, pct, autoHideMs) {
    var el = $('bgToast'); if (!el) return;
    clearTimeout(toastTimer); el.hidden = false;
    el.querySelector('strong').textContent = title || '';
    el.querySelector('span').textContent = sub || '';
    var bar = el.querySelector('.import-bar'), fill = el.querySelector('.import-bar i');
    if (pct == null) bar.style.display = 'none'; else { bar.style.display = ''; fill.style.width = Math.max(0, Math.min(100, pct)) + '%'; }
    if (autoHideMs) toastTimer = setTimeout(function () { el.hidden = true; }, autoHideMs);
  }
  if ($('bgToast')) $('bgToast').addEventListener('click', function () { this.hidden = true; clearTimeout(toastTimer); });
  function fmtBytes(b) { if (!b) return '0 KB'; return b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; }
  function yieldToPage() { return new Promise(function (r) { setTimeout(r, 0); }); }
  function normTxt(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
  async function refreshLibStats() {
    var el = $('libStats'); if (!el || !window.ManiaStore || !ManiaStore.storageStats) return;
    try {
      var st = await ManiaStore.storageStats(), allP = await ManiaStore.listPlays();
      var unm = allP.filter(function (p) { return p.unmatched; }).length;
      el.textContent = st.library + ' charts · ' + st.plays + ' plays' + (unm ? ' (' + unm + ' unmatched)' : '') + ' · ' + st.cachedPlays + ' cached' + (st.usageBytes ? ' · ' + fmtBytes(st.usageBytes) : '');
    } catch (e) {}
  }
  function minEv() { return (profile && profile.minEvidence) || (PF && PF.MIN_EVIDENCE) || 150; }
  function binsFrom(plays) {
    var bins = [];
    plays.forEach(function (x) { for (var i = 0; i < x.bins.n.length; i++) if (x.bins.n[i]) bins.push({ v: x.vectors.map(function (arr) { return arr[i] || 0; }), n: x.bins.n[i], pts: x.bins.pts[i] }); });
    return bins;
  }
  function computeWeak() {
    weak = []; predicted = null; $('weakList').innerHTML = ''; $('playerVerdict').innerHTML = ''; $('playerVerdictMore').innerHTML = '';
    var a = S.a; if (!a || !profile || profile.ceil.length !== a.skills.length) return;
    var counts = noteCountsFor(a, profile.scoring);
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
    renderWeakList();
    $('playerVerdict').innerHTML = 'Predicted for <b>' + esc(profilePlayer || 'this player') + '</b>: <b class="num">' + (predicted.acc * 100).toFixed(1) + '%</b>' +
      (profile.scoring ? ' (' + profile.scoring + ' accuracy, profile curve)' : ' (older profile: fit again to get current scoring)') +
      (weak.length ? '. ' + weak.length + ' stretch' + (weak.length > 1 ? 'es' : '') + ' under 90%, mostly limited by ' + esc(a.skills[+main].name) + ' (shaded red on the timeline).' : '. No stretch is predicted under 90%.');
    var hasOutcomes = !!(profile.outcomes && profile.outcomes.total > 0);
    if (hasOutcomes) {
      var spread = I.predictSpread(profile.outcomes, profile, a.skills.map(function (k) { return a.series[k.id]; }), counts, profile.scoring, a.binMs);
      $('playerVerdictMore').innerHTML = 'Predicted grade <b>' + spread.grade + '</b> · judgement-based accuracy (from saved note spreads) <b>' + (spread.accuracy * 100).toFixed(2) + '%</b> (range ' + (spread.low * 100).toFixed(1) + '–' + (spread.high * 100).toFixed(1) + '%) · expected misses ' + spread.expectedMiss.toFixed(1) + ' · chance of at least one miss ' + (spread.anyMiss * 100).toFixed(1) + '%. Highest 8-second window miss risk: ' + (spread.worstWindowRisk * 100).toFixed(1) + '%. This is an empirical estimate from saved plays, not an official grade prediction.';
      var missingSkills = profile.evidence.map(function (v, i) { return v < minEv() ? i : -1; }).filter(function (i) { return i >= 0; });
      var choices = S.files.filter(function (f) { return f.info.ok; }).map(function (f, fi) {
        var ca = analyzeCached(f.parsed, S.rate, S.speedMode, (f.name || fi) + '|' + (f.info.version || '')), cc = noteCountsFor(ca, profile.scoring), series = ca.skills.map(function (k) { return ca.series[k.id]; });
        var cp = I.predictSpread(profile.outcomes, profile, series, cc, profile.scoring, ca.binMs);
        var coverage = missingSkills.length ? missingSkills.filter(function (k) { var peak = Math.max.apply(null, series[k]); return peak >= profile.ceil[k] * 0.75; }).length / missingSkills.length : 0.5;
        return { name: f.info.title + ' [' + f.info.version + ']', prediction: cp, skillCoverage: coverage };
      });
      var next = I.suggestNext(profile, choices, profile.scoring).slice(0, 3);
      if (next.length) $('playerVerdictMore').innerHTML += '<br><b>What to play next:</b> ' + next.map(function (x) { return esc(x.chart.name) + ' (' + x.prediction.grade + ', ' + (x.prediction.accuracy * 100).toFixed(1) + '%)'; }).join(' · ');
    } else {
      $('playerVerdictMore').innerHTML = 'Empirical grade, accuracy-range, and miss-risk estimates need at least one included, reconciled replay. Judge a replay within the 5% reconciliation threshold to enable these predictions.';
    }
    if (profile.evidence.some(function (v) { return v < minEv(); })) $('playerVerdictMore').innerHTML += '<br>Not enough evidence for: ' + a.skills.filter(function (k, i) { return profile.evidence[i] < minEv(); }).map(function (k) { return esc(k.name); }).join(', ') + '.';
  }
  function renderProfile() {
    computeWeak(); scheduleHealth();
    if (!profile) { $('profileResult').innerHTML = '<p class="method">No fitted profile yet. Judge one or more replays, then fit a profile; it shows up on the radar as the dotted outline.</p>'; updateRadar(); return; }
    var a = S.a;
    $('profileResult').innerHTML = '<table class="tool-table"><thead><tr><th>Skill</th><th title="Strain where predicted accuracy drops to ~63.5% (~90% accuracy occurs near 68% of this value)">Breaking point (~64% acc)</th><th>Evidence</th></tr></thead><tbody>' +
      a.skills.map(function (k, i) {
        var thin = profile.evidence[i] < minEv(), evTxt = profile.evidence[i].toFixed(0);
        return '<tr><td>' + esc(k.name) + '</td><td class="num">' + (thin ? 'not enough data' : profile.ceil[i].toFixed(2) + '★') + '</td><td class="num">' + evTxt + (evTxt === '1' ? ' note' : ' notes') + '</td></tr>';
      }).join('') + '</tbody></table>';
    updateRadar();
  }
  /* Rebuild profiles from stored replays so engine and judgement updates can be applied later. */
  var shown = 0, outcomeSamples = [];
  function drawHistory(mine) {
    var cv = $('profileHistory'), w = cv.clientWidth || 500, h = 100, d = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(w * d); cv.height = Math.round(h * d);
    var g = cv.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
    var xs = mine.slice().sort(function (a, b) { return a.date.localeCompare(b.date); }).slice(-50);
    if (!xs.length) { g.fillStyle = '#a9a1be'; g.font = '12px sans-serif'; g.fillText('Accuracy history appears after a replay is judged.', 10, 22); return; }
    g.strokeStyle = 'rgba(180,170,210,.25)'; g.lineWidth = 1; g.beginPath(); g.moveTo(8, 12); g.lineTo(8, h - 18); g.lineTo(w - 8, h - 18); g.stroke();
    g.strokeStyle = '#a6e64c'; g.lineWidth = 2; g.beginPath();
    xs.forEach(function (x, i) { var px = 10 + i * (w - 20) / Math.max(1, xs.length - 1), py = h - 18 - clamp((x.acc || 0), 0, 1) * (h - 30); if (!i) g.moveTo(px, py); else g.lineTo(px, py); });
    g.stroke();
    g.fillStyle = '#a9a1be'; g.font = '10px sans-serif'; g.fillText('100%', 10, 10); g.fillText((xs[0].date || '').slice(0, 10), 10, h - 4); g.textAlign = 'right'; g.fillText((xs[xs.length - 1].date || '').slice(0, 10), w - 10, h - 4);
  }
  function drawSkillHistory(snapshots, skillNames) {
    var cv = $('skillHistory'), legend = $('skillHistoryLegend'), w = cv.clientWidth || 500, h = 120, d = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(w * d); cv.height = Math.round(h * d);
    var g = cv.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
    var colors = ['#71c8ff','#ff83bd','#a6e64c','#ffc66e','#b79cff','#4fd1a5','#ff8a70','#d8d2e6','#93a4ff','#e5a3ff'];
    if (!snapshots.length) { g.fillStyle = '#a9a1be'; g.font = '12px sans-serif'; g.fillText('Skill-limit history needs several saved plays.', 10, 22); legend.textContent = ''; return; }
    g.strokeStyle = 'rgba(180,170,210,.25)'; g.beginPath(); g.moveTo(8, 8); g.lineTo(8, h - 18); g.lineTo(w - 8, h - 18); g.stroke();
    var max = Math.max(8, Math.max.apply(null, snapshots.reduce(function (a, x) { return a.concat(x.ceil); }, [])) * 1.12);
    skillNames.forEach(function (name, k) {
      g.strokeStyle = colors[k % colors.length]; g.lineWidth = 1.5; g.beginPath();
      snapshots.forEach(function (x, i) { var px = 10 + i * (w - 20) / Math.max(1, snapshots.length - 1), py = h - 18 - x.ceil[k] / max * (h - 30); if (!i) g.moveTo(px, py); else g.lineTo(px, py); });
      g.stroke();
    });
    legend.innerHTML = skillNames.map(function (name, i) { return '<span style="color:' + colors[i % colors.length] + '">■ ' + esc(name) + '</span>'; }).join(' · ');
  }
  function renderWeakList() {
    $('weakList').innerHTML = weak.map(function (w, i) {
      return '<button type="button" data-weak="' + i + '"><b>' + esc(w.skill) + '</b> · ' + mmss(w.t0) + '–' + mmss(w.t1) + ' · predicted ' + (w.acc * 100).toFixed(1) + '%</button>';
    }).join('');
  }
  $('weakList').addEventListener('click', function (e) {
    var b = e.target.closest('[data-weak]'); if (!b) return;
    var w = weak[+b.getAttribute('data-weak')]; if (w) { M.setView(w.t0 - 1000, w.t1 + 1000); $('h-tl').scrollIntoView({ behavior: 'smooth' }); }
  });

  function renderPlayerCard(mine, name) {
    var avg = mine.length ? mine.reduce(function (n, p) { return n + p.acc; }, 0) / mine.length : 0;
    var sorted = mine.slice().sort(function (a, b) { return b.acc - a.acc; }), best = sorted[0], groups = {}, grades = { MAX: 0, '300': 0, '200': 0, '100': 0, '50': 0, miss: 0 };
    mine.forEach(function (p) {
      if (p.mapMd5) { var key = p.mapMd5 + '|' + (+p.rate || 1).toFixed(3) + '|' + p.scoring; (groups[key] || (groups[key] = [])).push(p); }
      Object.keys(grades).forEach(function (g) { grades[g] += p.counts && p.counts[g] || 0; });
    });
    var cards = [
      ['Plays', mine.length], ['Average accuracy', (avg * 100).toFixed(2) + '%'],
      ['Best play', best ? (best.acc * 100).toFixed(2) + '%' : '—'],
      ['Recent activity', mine[0] ? new Date(mine[0].date).toLocaleDateString() : '—'],
      ['Charts played', Object.keys(groups).length]
    ].map(function (x) { return '<div class="player-stat"><b>' + esc(x[1]) + '</b><span>' + esc(x[0]) + '</span></div>'; }).join('');
    var bestList = sorted.slice(0, 3).map(function (p, i) { return '<li><b>' + (i + 1) + '.</b> ' + esc(p.title) + ' · ' + (p.acc * 100).toFixed(2) + '%</li>'; }).join('');
    var gradeLine = Object.keys(grades).map(function (g) { return '<span><b>' + g + '</b> ' + grades[g] + '</span>'; }).join(' · ');
    $('playerCard').innerHTML = cards + '<div class="player-extra"><div><b>Judgement counts</b><p>' + gradeLine + '</p></div><div><b>Best plays</b><ol>' + (bestList || '<li>No saved plays yet.</li>') + '</ol></div></div>';
  }
  function noteCountsFor(a, scoring) {
    var counts = new Array(a.nb).fill(0);
    a.notes.forEach(function (n) {
      var b = Math.min(a.nb - 1, Math.floor(n.t / a.binMs)); if (b >= 0) counts[b]++;
      if (scoring === 'lazer' && n.ln) { var tb = Math.min(a.nb - 1, Math.floor(n.e / a.binMs)); if (tb >= 0) counts[tb]++; }
    });
    return counts;
  }
  function collectOutcomeSamples(a, per, scoring) {
    var out = [], series = a.skills.map(function (k) { return a.series[k.id]; });
    a.notes.forEach(function (note, i) {
      var o = per[i], b = Math.min(a.nb - 1, Math.floor(note.t / a.binMs));
      if (!o || b < 0) return;
      var v = series.map(function (x) { return x[b] || 0; });
      if (o.lazer) {
        if (o.g) out.push({ v: v, grade: o.g });
        if (o.tailG) { var tb = Math.min(a.nb - 1, Math.floor(note.e / a.binMs)); out.push({ v: series.map(function (x) { return x[tb] || 0; }), grade: o.tailG }); }
      } else if (o.final) out.push({ v: v, grade: o.final });
    });
    return out;
  }
  async function showPlayer(name) {
    var turn = ++shown, allRaw = await ManiaStore.listPlays(), all = allRaw.filter(function (p) { return p.osr && !p.unmatched && (p.osu || p.mapMd5); });
    var storedProfiles = await ManiaStore.listProfiles();
    var names = Array.from(new Set(all.map(function (p) { return p.player; }).concat(storedProfiles.map(function (p) { return p.player; }))));
    if (names.indexOf(name) < 0) name = names[0];
    var mine = all.filter(function (p) { return p.player === name; }).sort(function (x, y) { return y.date.localeCompare(x.date); });
    var included = mine.filter(function (p) { return !p.excludeFit; });
    var bins = [], samples = [], playBins = [], skills = S.a.skills.length, used = 0, scoring = included.length ? included[0].scoring : (mine[0] ? mine[0].scoring : '');
    for (var i = 0; i < included.length; i++) {
      var pl = included[i];
      if (pl.scoring !== scoring) continue;
      try {
        var ck = (pl.replayMd5 || pl.id) + '|' + S.speedMode + '|' + ENGINE_VER;
        var cached = ManiaStore.getPlayCache ? await ManiaStore.getPlayCache(ck) : null;
        var piece, playSamples;
        if (cached && cached.piece && cached.samples) {
          piece = cached.piece; playSamples = cached.samples;
        } else {
          var osuTxt = pl.osu || (pl.mapMd5 ? ((await ManiaStore.getMap(pl.mapMd5)) || {}).text : '');
          if (!osuTxt) continue;
          var rep = await R.loadReplay(pl.osr);
          var a = analyzeCached(E.parseOsu(osuTxt), rep.header.rate, S.speedMode, pl.mapMd5 || pl.id);
          var judgedPlay = J.judgeReplay(a, rep), binData = J.binOutcomes(a, judgedPlay.per);
          piece = binsFrom([{ bins: binData, vectors: a.skills.map(function (k) { return a.series[k.id]; }) }]).map(function (b) {
            return { v: b.v.map(function (x) { return Math.round(x * 1000) / 1000; }), n: b.n, pts: b.pts };
          });
          playSamples = collectOutcomeSamples(a, judgedPlay.per, scoring).map(function (sm) {
            return { v: sm.v.map(function (x) { return Math.round(x * 100) / 100; }), grade: sm.grade };
          });
          if (ManiaStore.putPlayCache) ManiaStore.putPlayCache(ck, { piece: piece, samples: playSamples, speedMode: S.speedMode, engineVer: ENGINE_VER }).catch(function () {});
          await yieldToPage();
        }
        bins = bins.concat(piece); playBins.push({ date: pl.date, bins: piece });
        samples = samples.concat(playSamples);
        used++;
      } catch (e) { /* keep other valid plays; details remain visible in the saved-play list */ }
    }
    if (turn !== shown || !S.a) return;
    $('playerPick').innerHTML = names.map(function (n) { return '<option' + (n === name ? ' selected' : '') + '>' + esc(n) + '</option>'; }).join('') || '<option value="">No saved players</option>';
    var saved = name ? await ManiaStore.getProfile(name) : null;
    profile = bins.length ? PF.fit(bins, skills) : (saved && saved.profile ? saved.profile : null);
    profilePlayer = profile ? name : ''; outcomeSamples = samples;
    if (profile) {
      profile.scoring = scoring || profile.scoring || 'lazer';
      if (bins.length || !profile.outcomes) profile.outcomes = I.fitOutcomes(samples, profile.ceil);
      show.p = true;
      await ManiaStore.putProfile(name, profile).catch(function () {});
    }
    $('profileStatus').textContent = profile ? (bins.length ? 'Fitted from ' + used + ' of ' + included.length + ' included plays (' + mine.length + ' total).' : 'Using the imported saved profile; no included replay data to refit.') : '';
    $('playerCard').hidden = !mine.length;
    renderPlayerCard(mine, name || '');
    var orderedPlays = playBins.slice().reverse(), snapshots = [], cumulative = [], stride = Math.max(1, Math.ceil(orderedPlays.length / 6));
    var hFold = $('historyFold'), drawHistNow = !hFold || hFold.open;
    lastHistory = { mine: mine, orderedPlays: orderedPlays, skills: skills, stride: stride, names: S.a.skills.map(function (k) { return k.name; }), drawn: drawHistNow };
    if (drawHistNow) {
      drawHistory(mine);
      orderedPlays.forEach(function (x, i) { cumulative = cumulative.concat(x.bins); if ((i + 1) % stride === 0 || i === orderedPlays.length - 1) if (cumulative.length) snapshots.push({ date: x.date, ceil: PF.fit(cumulative, skills).ceil }); });
      drawSkillHistory(snapshots, lastHistory.names);
    }
    refreshLibStats();
    $('playList').innerHTML = mine.length ? '<table class="tool-table"><thead><tr><th>Saved play</th><th>Local rank</th><th>Rate</th><th>Accuracy</th><th>Fit</th><th></th></tr></thead><tbody>' +
      mine.map(function (p) { var same = all.filter(function (q) { return p.mapMd5 && q.mapMd5 === p.mapMd5 && (+q.rate || 1) === (+p.rate || 1) && q.scoring === p.scoring; }).sort(function (a, b) { return b.acc - a.acc; }), rank = same.length ? same.indexOf(p) + 1 : '—'; return '<tr><td>' + esc(p.title) + '</td><td class="num">#' + rank + '</td><td class="num">' + p.rate + 'x</td><td class="num">' + (p.acc * 100).toFixed(2) + '% ' + p.scoring + '</td><td><label><input type="checkbox" data-exclude="' + esc(p.id) + '" ' + (p.excludeFit ? '' : 'checked') + '> include</label></td><td><button class="btn" type="button" data-del="' + esc(p.id) + '">Remove</button></td></tr>'; }).join('') + '</tbody></table>' : '';
    renderProfile();
  }
  function profileError(e) { $('profileStatus').textContent = e.message; }
  $('fitProfile').addEventListener('click', function () { showPlayer($('playerPick').value).catch(profileError); });
  $('playerPick').addEventListener('change', function () { showPlayer(this.value).catch(profileError); });
  $('speedMode').addEventListener('change', function () { showPlayer($('playerPick').value).catch(profileError); });
  $('playList').addEventListener('click', function (e) {
    var id = e.target.getAttribute('data-del');
    if (id) ManiaStore.removePlay(id).then(function () { return showPlayer($('playerPick').value); }).catch(profileError);
    var ex = e.target.getAttribute('data-exclude');
    if (ex) ManiaStore.updatePlay(ex, { excludeFit: !e.target.checked }).then(function () { return showPlayer($('playerPick').value); }).catch(profileError);
  });
  setTimeout(function () { showPlayer().catch(profileError); }, 0);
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
      profile = p; profilePlayer = p.player || $('playerPick').value || 'Imported player'; show.p = true; ManiaStore.putProfile(profilePlayer, profile).catch(function () {}); $('playerPick').innerHTML = '<option selected>' + esc(profilePlayer) + '</option>' + Array.prototype.slice.call($('playerPick').options).map(function (o) { return '<option>' + esc(o.value) + '</option>'; }).join(''); $('profileStatus').textContent = 'Profile imported and saved locally.'; renderProfile();
    }).catch(function (e) { $('profileStatus').textContent = e.message; });
  });

  /* ---------------- replay: multiple files, automatic pairing, partial-play support ---------------- */
  function drawMetric(canvas, points, maxValue, series) {
    var w = canvas.clientWidth || 460, h = 110, d = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * d); canvas.height = Math.round(h * d);
    var g = canvas.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
    g.strokeStyle = 'rgba(180,170,210,.25)'; g.lineWidth = 1; g.beginPath(); g.moveTo(8, 8); g.lineTo(8, h - 8); g.lineTo(w - 8, h - 8); g.stroke();
    if (!points || !points.length) return;
    series.forEach(function (line, ix) {
      g.strokeStyle = line.color; g.lineWidth = 2; g.beginPath();
      line.values.forEach(function (v, i) {
        var x = 8 + (line.values.length <= 1 ? 0 : i * (w - 16) / (line.values.length - 1));
        var y = h - 8 - clamp(v / maxValue, 0, 1) * (h - 16);
        if (!i) g.moveTo(x, y); else g.lineTo(x, y);
      }); g.stroke();
    });
  }
  function renderReplayInsights(a, result) {
    $('replayInsights').hidden = false;
    var hp = I.healthGraph(a, result.per, a.info.hp != null ? a.info.hp : 5), fatigue = I.fatigue(a);
    drawMetric($('replayHealth'), hp.points, 1, [{ values: hp.points.map(function (p) { return p.hp; }), color: '#a6e64c' }]);
    drawMetric($('fatigueGraph'), fatigue.left, 1.5, [
      { values: Array.prototype.slice.call(fatigue.left), color: '#71c8ff' },
      { values: Array.prototype.slice.call(fatigue.right), color: '#ff83bd' }
    ]);
    $('healthSummary').textContent = (hp.failed ? 'Estimated health reaches zero at ' + mmss(hp.failedAt) + '. ' : 'No estimated fail point. ') + 'Lowest estimated HP ' + (hp.min * 100).toFixed(1) + '%. No passive drain; lazer ruleset simulation (HP mult ' + (hp.hpMultiplier || 1).toFixed(2) + '×).';
    $('fatigueSummary').textContent = 'Peak hand load: ' + (fatigue.peak * 100).toFixed(1) + '% (' + fatigue.dominant + ' hand, relative to a 6★ reference). The build/recovery time constants are a configurable heuristic, not an osu! mechanic.';
  }
  function replayChartMatch(rep) {
    var h = rep.header, stableHash = h.mapMd5 && !h.isLazer;
    if (stableHash && window.md5) {
      for (var i = 0; i < S.files.length; i++) {
        var md = window.md5(new TextEncoder().encode(S.files[i].text || ''));
        if (md.toLowerCase() === h.mapMd5.toLowerCase()) return { index: i, method: 'exact beatmap MD5' };
      }
    }
    var got = h.nMax + h.n300 + h.n200 + h.n100 + h.n50 + h.nMiss, candidates = [];
    S.files.forEach(function (f, i) {
      if (!f.info.ok) return;
      var a = E.analyze(f.parsed, h.rate, { speedMode: S.speedMode }), expected = a.notes.length + (h.isLazer ? a.notes.filter(function (n) { return n.ln; }).length : 0);
      if (expected === got) candidates.push(i);
    });
    if (candidates.indexOf(S.cur) >= 0) return { index: S.cur, method: 'judgement count' };
    if (candidates.length === 1) return { index: candidates[0], method: 'judgement count' };
    if (candidates.length > 1) return { index: -1, method: 'ambiguous judgement count' };
    // A partial replay cannot identify a lazer difficulty by count alone. Only use the selected chart
    // automatically when it is the sole loaded candidate; with multiple charts, ask the user to select it.
    var valid = S.files.map(function (f, i) { return f.info.ok ? i : -1; }).filter(function (i) { return i >= 0; });
    if (!S.demo && valid.indexOf(S.cur) >= 0 && (valid.length === 1 || S.userSelected)) {
      var current = E.analyze(S.files[S.cur].parsed, h.rate, { speedMode: S.speedMode });
      var currentExpected = current.notes.length + (h.isLazer ? current.notes.filter(function (n) { return n.ln; }).length : 0);
      if (got > 0 && got < currentExpected) return { index: S.cur, method: 'selected chart (partial replay)' };
    }
    return { index: -1, method: candidates.length ? 'ambiguous match' : 'no unambiguous match' };
  }
  async function takeReplays(files, auto) {
    replayQueue = [];
    if (!files || !files.length) return;
    try {
      for (var i = 0; i < files.length; i++) replayQueue.push({ name: files[i].name, buffer: await files[i].arrayBuffer() });
      replayBuf = replayQueue[0].buffer;
      $('judgeReplay').hidden = false;
      if (auto) openTab('replay');
      $('replayStatus').textContent = replayQueue.length + ' replay' + (replayQueue.length === 1 ? '' : 's') + ' loaded. Each will be matched to the available chart set and mod rate.';
      if (auto) { $('h-tools').scrollIntoView({ behavior: 'smooth', block: 'start' }); judgeQueue(); }
    } catch (e) { $('replayStatus').textContent = e.message; }
  }
  $('replayFile').addEventListener('change', function () { takeReplays(Array.prototype.slice.call(this.files), true); this.value = ''; });
  window.addEventListener('mania-replay-file', function (e) { takeReplays(Array.isArray(e.detail) ? e.detail : [e.detail], true); });

  async function judgeNow(buffer, quiet) {
    var job = window.__fx && __fx.start('Judging replay');
    if (job) await job.painted;
    try { return await judgeInner(buffer, quiet); } finally { if (job) job.end(); }
  }
  async function judgeInner(buffer, quiet) {
    var out = $('judgeResult');
    try {
      replayBuf = buffer || replayBuf;
      if (!replayBuf) throw new Error('Choose one or more .osr replays first.');
      var rep = await R.loadReplay(replayBuf);
      if (rep.header.mods & R.MODS.RANDOM) throw new Error('Random-mod replays cannot be mapped back to chart columns.');
      var pairing = replayChartMatch(rep), match = pairing.index;
      if (match < 0) throw new Error('Could not pair this replay with one loaded difficulty unambiguously. Select the matching difficulty panel, then judge again.');
      // A replay dictates the rate and (where identifiable) its chart; avoid making the player set either by hand.
      M.setRate(rep.header.rate, true);
      M.choose(match, false);
      var a = S.a, cur = S.files[S.cur], mapMd5 = window.md5 ? window.md5(new TextEncoder().encode(cur.text || '')) : '';
      var pairNote = ' Paired using ' + pairing.method + (rep.header.isLazer ? '; lazer may rewrite beatmap data on export.' : '.');
      if (window.ManiaStore && mapMd5) {
        await ManiaStore.putMap(mapMd5, cur.text).catch(function () {});
        if (ManiaStore.putLibrary) {
          var lnCnt = a.notes.filter(function (n) { return n.ln; }).length;
          await ManiaStore.putLibrary({ md5: mapMd5, title: a.info.title, artist: a.info.artist, version: a.info.version, creator: a.info.creator, noteCount: a.notes.length, lnCount: lnCnt, lazerCount: a.notes.length + lnCnt, bpm: a.stats.mainBpm, length: a.stats.length, od: a.info.od, hp: a.info.hp }).catch(function () {});
        }
      }
      var result = J.judgeReplay(a, rep), rec = J.reconcile(result.counts, rep.header);
      judged = result.per; judgedFor = { parsed: S.parsed, rate: S.rate }; hw.mode = 'replay'; $('gmMode').value = 'replay';
      hwBuild(); updateGameStatus(); if (hw.open) drawHighway(T.playing ? nowMs() : T.t);
      renderReplayInsights(a, result);
      var ok = rec.pct <= 0.05, won = rec.want, inGame = J.accuracy(won, result.mode) * 100;
      var prevPred = null;
      if (!result.partial && profile && profilePlayer === rep.header.player && profile.ceil.length === a.skills.length && (!profile.scoring || profile.scoring === result.mode)) {
        prevPred = PF.predictChart(profile, a.skills.map(function (k) { return a.series[k.id]; }), noteCountsFor(a, result.mode)).acc * 100;
      }
      var rank = inGame >= 99.95 ? 'SS' : inGame >= 95 ? 'S' : inGame >= 90 ? 'A' : inGame >= 80 ? 'B' : inGame >= 70 ? 'C' : 'D';
      var looks = [['Perfect', '--lz-blue'], ['Great', '--lz-blue'], ['Good', '--lz-lime'], ['Ok', '--lz-lime'], ['Meh', '--lz-yellow'], ['Miss', '--lz-red']];
      var totalStored = won.MAX + won['300'] + won['200'] + won['100'] + won['50'] + won.miss;
      var html = '<div class="res"><div class="res-ring" style="--p:' + inGame.toFixed(2) + '%"><b>' + rank + '</b></div><div class="res-main">' +
        '<div class="res-acc num">' + inGame.toFixed(2) + '%</div><p><b>' + esc(rep.header.player) + '</b> · ' + rep.header.date.toLocaleString() + ' · ' + rep.header.rate + 'x · ' + rep.header.maxCombo + 'x max combo' + (prevPred !== null ? ' · predicted ' + prevPred.toFixed(1) + '% (' + sign(inGame - prevPred, 2) + '%)' : '') + '</p>' +
        '<div class="res-grid">' + J.GRADES.map(function (g, i) { return '<div class="res-j" style="--c:var(' + looks[i][1] + ')"><span>' + looks[i][0] + '</span><b class="num">' + won[g] + '</b><small>page ' + result.counts[g] + '</small></div>'; }).join('') + '</div></div></div>' +
        '<p class="method">The replay header has ' + totalStored + ' judgements. The page judged ' + result.judgements + ', at ' + (result.acc * 100).toFixed(2) + '%; reconciliation differs by ' + rec.offBy + ' (' + (rec.pct * 100).toFixed(2) + '%). ' + (result.partial ? 'This appears to be a partial/failed play; notes after the replay ends are not counted as misses.' : 'The replay covers the full chart.') + '</p>' +
        '<p class="method">' + (result.mode === 'lazer' ? 'Lazer judging: long-note heads and tails count separately; MAX is 305.' : 'Stable judging: one result per long note; MAX and 300 have equal ScoreV1 accuracy weight.') + pairNote + '</p>' +
        '<p class="method">' + (ok ? 'Passed the 5% reconciliation check and is included in profile fitting. ' : 'Reconciliation exceeds 5%; saved and excluded from automatic profile fitting until you opt in. ') + 'Open Gameplay preview under the timeline to watch it.</p>';
      if (!quiet) out.innerHTML = html;
      status('Replay judged. Open Gameplay preview to watch it play.');
      await ManiaStore.putPlay({ replayMd5: rep.header.replayMd5, player: rep.header.player, osr: replayBuf, title: S.title, date: rep.header.date.toISOString(), rate: rep.header.rate, acc: inGame / 100, scoring: result.mode, mapMd5: mapMd5, maxCombo: rep.header.maxCombo, score: rep.header.score, counts: won, judgedCounts: result.counts, reconcilePct: rec.pct, excludeFit: !ok, partial: result.partial, unmatched: false });
      await showPlayer(rep.header.player);
      return html;
    } catch (e) {
      var msg = esc(e.message || e);
      if (!quiet) out.innerHTML = '<p class="method">' + msg + '</p>';
      return '<p class="method">' + msg + '</p>';
    }
  }
  async function judgeQueue() {
    if (!replayQueue.length) { await judgeNow(); return; }
    var out = $('judgeResult'), html = [];
    $('replayStatus').textContent = 'Judging ' + replayQueue.length + ' replay(s)…';
    for (var i = 0; i < replayQueue.length; i++) {
      var item = replayQueue[i];
      $('replayStatus').textContent = 'Judging ' + (i + 1) + ' / ' + replayQueue.length + ': ' + item.name;
      var resultHtml = await judgeNow(item.buffer, true);
      html.push('<section class="replay-result"><h3>' + esc(item.name) + '</h3>' + resultHtml + '</section>');
    }
    out.innerHTML = html.join('');
    $('replayStatus').textContent = 'Finished judging ' + replayQueue.length + ' replay(s).';
  }
  $('judgeReplay').addEventListener('click', judgeQueue);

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
    var a = S.a, w = J.lazerWindows(a.info.od, 0, S.rate), bl = 60000 / a.stats.mainBpm, rows = [['MAX', w.MAX], ['300', w['300']], ['200', w['200']], ['100', w['100']], ['50', w['50']], ['Miss', w.miss]];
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
          if (inf.ok) { var a = E.analyze(p, 1, { speedMode: S.speedMode }); rows.push({ name: inf.title + ' [' + inf.version + ']', fileName: en.name || f.name, text: en.text, composite: a.composite, len: a.stats.length, nps: a.stats.avgNps, skills: a.skills.map(function (k) { return k.rating; }) }); }
        });
      } catch (err) { rows.push({ name: f.name + ' — ' + err.message, composite: null }); }
      if (i % 5 === 4) await new Promise(function (r) { setTimeout(r, 0); });       // let the page breathe
    }
    var batchState = { rows: rows, key: 'composite', dir: -1 };
    function renderBatchTable() {
      var k = batchState.key, d = batchState.dir;
      batchState.rows.sort(function (a, b) {
        var av = k.indexOf('skill-') === 0 ? (a.skills ? a.skills[+k.slice(6)] : -Infinity) : a[k];
        var bv = k.indexOf('skill-') === 0 ? (b.skills ? b.skills[+k.slice(6)] : -Infinity) : b[k];
        if (typeof av === 'string') return av.localeCompare(bv) * d;
        return ((av == null ? -Infinity : av) - (bv == null ? -Infinity : bv)) * d;
      });
      $('batchTable').innerHTML = '<div style="overflow:auto"><table class="tool-table"><thead><tr><th data-sort="name">Chart ↕</th><th data-sort="composite">Composite ↕</th><th data-sort="len">Length ↕</th><th data-sort="nps">NPS ↕</th>' + E.SKILLS.map(function (k, i) { return '<th data-sort="skill-' + i + '">' + esc(k.name) + ' ↕</th>'; }).join('') + '</tr></thead><tbody>' +
        batchState.rows.map(function (r, i) { return '<tr data-open="' + i + '"' + (r.text ? ' title="Open this chart" style="cursor:pointer"' : '') + '><td>' + esc(r.name) + '</td><td class="num">' + (r.composite != null ? r.composite.toFixed(2) : '—') + '</td><td class="num">' + (r.composite != null ? (r.len / 1000).toFixed(0) + 's' : '—') + '</td><td class="num">' + (r.composite != null ? r.nps.toFixed(1) : '—') + '</td>' + (r.skills ? r.skills.map(function (v) { return '<td class="num">' + v.toFixed(2) + '</td>'; }).join('') : '') + '</tr>'; }).join('') + '</tbody></table></div>';
    }
    renderBatchTable();
    $('batchTable').onclick = function (e) {
      var th = e.target.closest('[data-sort]');
      if (th) { var key = th.getAttribute('data-sort'); batchState.dir = batchState.key === key ? -batchState.dir : (key === 'name' ? 1 : -1); batchState.key = key; renderBatchTable(); return; }
      var tr = e.target.closest('[data-open]'); if (!tr) return;
      var row = batchState.rows[+tr.getAttribute('data-open')]; if (row && row.text) M.loadFiles([new File([row.text], row.fileName || 'batch-chart.osu', { type: 'text/plain' })]);
    };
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

  /* ---------------- timeline extras: pinned tooltip, skill toggles, URL state ---------------- */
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



  // Local preferences and recent charts survive reloads. Chart text is stored once by content hash.
  async function refreshRecentCharts() {
    try {
      var recent = await ManiaStore.listRecentCharts();
      $('recentCharts').innerHTML = '<option value="">Choose a recent chart…</option>' + recent.map(function (x) { return '<option value="' + esc(x.md5) + '">' + esc(x.title || x.name || x.md5.slice(0, 8)) + '</option>'; }).join('');
    } catch (e) { $('backupStatus').textContent = e.message; }
  }
  $('restoreRecent').addEventListener('click', async function () {
    try {
      var id = $('recentCharts').value; if (!id) throw new Error('Choose a recent chart first.');
      var map = await ManiaStore.getMap(id); if (!map || !map.text) throw new Error('The chart text is not in this browser backup.');
      await M.loadFiles([new File([map.text], 'recent-chart.osu', { type: 'text/plain' })]);
    } catch (e) { $('backupStatus').textContent = e.message; }
  });
  $('backupAll').addEventListener('click', async function () {
    try { var data = await ManiaStore.exportAll(); download('mania-breakdown-backup.json', JSON.stringify(data), 'application/json'); $('backupStatus').textContent = 'Backup includes maps, plays, profiles, recent charts and preferences.'; }
    catch (e) { $('backupStatus').textContent = e.message; }
  });
  $('restoreAll').addEventListener('change', async function () {
    var f = this.files[0]; if (!f) return;
    try { await ManiaStore.importAll(JSON.parse(await f.text())); $('backupStatus').textContent = 'Backup restored.'; await refreshRecentCharts(); await showPlayer($('playerPick').value); }
    catch (e) { $('backupStatus').textContent = e.message; }
    this.value = '';
  });
  $('speedMode').addEventListener('change', function () { ManiaStore.putSetting('speedMode', this.value).catch(function () {}); });
  $('toolTabs').addEventListener('click', function (e) { var b = e.target.closest('[data-tab]'); if (b) ManiaStore.putSetting('toolTab', b.getAttribute('data-tab')).catch(function () {}); });
  $('shortcutHelp').addEventListener('click', function () { var d = $('shortcutDialog'); if (d && d.showModal) d.showModal(); });
  document.addEventListener('keydown', function (e) {
    if (e.key === '?' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); $('shortcutHelp').click(); }
  });
  ManiaStore.getSetting('speedMode', 'sv').then(function (v) {
    if (v === 'sv' || v === 'bpm*sv') { $('speedMode').value = v; if (S.speedMode !== v) $('speedMode').dispatchEvent(new Event('change')); }
  }).catch(function () {});
  ManiaStore.getSetting('toolTab', 'replay').then(function (v) { if (['replay', 'batch', 'export'].indexOf(v) >= 0) openTab(v); }).catch(function () {});
  refreshRecentCharts();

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
    dropSource(); T.playing = false; setPlayLabel(false); cancelAnimationFrame(raf); raf = 0;
    if (fresh) {
      T.t = 0; T.touched = false; head.hidden = true; headVis = false; ovHead.hidden = true; judged = []; judgedFor = null;
      if (hw.mode === 'replay') { hw.mode = 'auto'; $('gmMode').value = 'auto'; }
      try {
        var md = window.md5(new TextEncoder().encode(S.files[S.cur].text || ''));
        if (!S.demo && S.files[S.cur].info.ok && md) {
          Promise.all([
            ManiaStore.putMap(md, S.files[S.cur].text),
            ManiaStore.putRecentChart({ md5: md, name: S.files[S.cur].name, title: S.a.info.artist + ' - ' + S.a.info.title + (S.a.info.version ? ' [' + S.a.info.version + ']' : '') })
          ]).then(refreshRecentCharts).catch(function () {});
        }
      } catch (e) {}
    } else T.t = song / S.rate;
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
  /* ---------------- quiet background export library & auto-matcher ---------------- */
  if ($('historyFold')) $('historyFold').addEventListener('toggle', function () {
    if (this.open && !lastHistory.drawn && lastHistory.orderedPlays) {
      lastHistory.drawn = true; drawHistory(lastHistory.mine);
      var snaps = [], cum = [];
      lastHistory.orderedPlays.forEach(function (x, i) { cum = cum.concat(x.bins); if ((i + 1) % lastHistory.stride === 0 || i === lastHistory.orderedPlays.length - 1) if (cum.length) snaps.push({ date: x.date, ceil: PF.fit(cum, lastHistory.skills).ceil }); });
      drawSkillHistory(snaps, lastHistory.names);
    }
  });

  async function indexOsuText(text) {
    var parsed = E.parseOsu(text), info = E.chartInfo(parsed);
    if (!info.ok) return null;
    var md = window.md5 ? window.md5(new TextEncoder().encode(text)) : '';
    if (!md) return null;
    var existing = await ManiaStore.getLibrary(md);
    if (existing) return existing;
    var a = analyzeCached(parsed, 1, S.speedMode, md);
    var lnCnt = a.notes.filter(function (n) { return n.ln; }).length;
    var entry = { md5: md, title: info.title, artist: info.artist, version: info.version, creator: info.creator, noteCount: a.notes.length, lnCount: lnCnt, lazerCount: a.notes.length + lnCnt, bpm: a.stats.mainBpm, length: a.stats.length, od: info.od, hp: info.hp };
    await ManiaStore.putMap(md, text);
    await ManiaStore.putLibrary(entry);
    return entry;
  }
  function nameScore(entry, hint) {
    var h = normTxt(hint), s = 0;
    var t = normTxt(entry.title), v = normTxt(entry.version), ar = normTxt(entry.artist);
    if (t && h.indexOf(t) >= 0) s += 3;
    if (v && h.indexOf(v) >= 0) s += 4;
    if (ar && h.indexOf(ar) >= 0) s += 2;
    return s;
  }
  function pickFromLibrary(rep, fileName, lib) {
    var h = rep.header, got = h.nMax + h.n300 + h.n200 + h.n100 + h.n50 + h.nMiss;
    if (!h.isLazer && h.mapMd5) {
      var exact = lib.find(function (e) { return e.md5.toLowerCase() === h.mapMd5.toLowerCase(); });
      if (exact) return exact;
    }
    var cands = lib.filter(function (e) { return (h.isLazer ? e.lazerCount : e.noteCount) === got; });
    if (cands.length === 1) return cands[0];
    if (cands.length > 1) {
      cands.sort(function (a, b) { return nameScore(b, fileName) - nameScore(a, fileName); });
      if (nameScore(cands[0], fileName) > nameScore(cands[1], fileName)) return cands[0];
    }
    return null;
  }
  async function processReplayAgainstLib(buf, fileName, lib, knownMd5s) {
    var rep = await R.loadReplay(buf), h = rep.header;
    if (h.mods & R.MODS.RANDOM) return { status: 'skip', reason: 'random' };
    if (knownMd5s && knownMd5s[h.replayMd5]) return { status: 'dup', player: h.player };
    var entry = pickFromLibrary(rep, fileName, lib);
    if (!entry) {
      await ManiaStore.putPlay({ replayMd5: h.replayMd5, player: h.player, osr: buf, fileName: fileName, title: fileName.replace(/\.osr$/i, ''), date: h.date.toISOString(), rate: h.rate, acc: 0, scoring: h.isLazer ? 'lazer' : 'stable', mapMd5: h.mapMd5 || '', maxCombo: h.maxCombo, score: h.score, excludeFit: true, unmatched: true });
      if (knownMd5s) knownMd5s[h.replayMd5] = 1;
      return { status: 'unmatched', player: h.player };
    }
    var mapObj = await ManiaStore.getMap(entry.md5);
    if (!mapObj || !mapObj.text) return { status: 'unmatched', player: h.player };
    var a = analyzeCached(E.parseOsu(mapObj.text), h.rate, S.speedMode, entry.md5);
    var result = J.judgeReplay(a, rep), rec = J.reconcile(result.counts, h), ok = rec.pct <= 0.05;
    var inGame = J.accuracy(rec.want, result.mode), title = entry.artist + ' - ' + entry.title + (entry.version ? ' [' + entry.version + ']' : '');
    await ManiaStore.putPlay({ replayMd5: h.replayMd5, player: h.player, osr: buf, fileName: fileName, title: title, date: h.date.toISOString(), rate: h.rate, acc: inGame, scoring: result.mode, mapMd5: entry.md5, maxCombo: h.maxCombo, score: h.score, counts: rec.want, judgedCounts: result.counts, reconcilePct: rec.pct, excludeFit: !ok, partial: result.partial, unmatched: false });
    if (knownMd5s) knownMd5s[h.replayMd5] = 1;
    return { status: ok ? 'ok' : 'gap', player: h.player };
  }
  var importing = false;
  async function importExports(files) {
    if (importing || !files || !files.length) return;
    importing = true;
    var charts = files.filter(function (f) { return /\.(osz|osu)$/i.test(f.name); });
    var replays = files.filter(function (f) { return /\.osr$/i.test(f.name); });
    var totalSteps = charts.length + replays.length || 1, step = 0, indexed = 0, matched = 0, dups = 0, unmatched = 0, lastPlayer = '';
    try {
      showToast('Importing exports…', 'Indexing ' + charts.length + ' chart file(s)', 2);
      for (var i = 0; i < charts.length; i++) {
        var f = charts[i];
        showToast('Indexing charts…', (i + 1) + ' / ' + charts.length + ' · ' + f.name, Math.round(++step / totalSteps * 100));
        try {
          var entries = /\.osz$/i.test(f.name) ? await ManiaZip.readOsz(await f.arrayBuffer()) : [{ name: f.name, text: await f.text() }];
          for (var j = 0; j < entries.length; j++) { if (await indexOsuText(entries[j].text)) indexed++; await yieldToPage(); }
        } catch (e) {}
        await yieldToPage();
      }
      var lib = await ManiaStore.listLibrary();
      var existingPlays = await ManiaStore.listPlays(), known = {};
      existingPlays.forEach(function (p) { if (p.replayMd5 && !p.unmatched) known[p.replayMd5] = 1; });
      for (var r = 0; r < replays.length; r++) {
        var rf = replays[r];
        showToast('Matching replays…', (r + 1) + ' / ' + replays.length + ' · ' + rf.name, Math.round(++step / totalSteps * 100));
        try {
          var res = await processReplayAgainstLib(await rf.arrayBuffer(), rf.name, lib, known);
          if (res.player) lastPlayer = res.player;
          if (res.status === 'ok' || res.status === 'gap') matched++;
          else if (res.status === 'dup') dups++;
          else if (res.status === 'unmatched') unmatched++;
        } catch (e) {}
        await yieldToPage();
      }
      if (lastPlayer || matched) { showToast('Updating profile…', 'Fitting from cached play bins', 98); await showPlayer(lastPlayer || $('playerPick').value); }
      await refreshLibStats();
      showToast('Exports ready', indexed + ' 4K charts indexed · ' + matched + ' matched' + (dups ? ' · ' + dups + ' skipped' : '') + (unmatched ? ' · ' + unmatched + ' unmatched' : ''), null, 6000);
    } catch (e) { showToast('Import error', e.message || String(e), null, 6000); }
    finally { importing = false; }
  }
  if ($('exportImport')) $('exportImport').addEventListener('change', function () { var fs = Array.prototype.slice.call(this.files); this.value = ''; importExports(fs); });
  if ($('rematchPlays')) $('rematchPlays').addEventListener('click', async function () {
    var lib = await ManiaStore.listLibrary(), unm = (await ManiaStore.listPlays()).filter(function (p) { return p.unmatched && p.osr; });
    if (!unm.length) { showToast('Nothing to re-match', 'All saved replays are already paired.', null, 3500); return; }
    var ok = 0, lastPlayer = '';
    for (var i = 0; i < unm.length; i++) {
      showToast('Re-matching…', (i + 1) + ' / ' + unm.length, Math.round((i + 1) / unm.length * 100));
      try { var r = await processReplayAgainstLib(unm[i].osr, unm[i].fileName || unm[i].title || '', lib, null); if (r.status === 'ok' || r.status === 'gap') { ok++; lastPlayer = r.player || lastPlayer; } } catch (e) {}
      await yieldToPage();
    }
    if (ok) await showPlayer(lastPlayer || $('playerPick').value);
    await refreshLibStats();
    showToast('Re-match complete', ok + ' of ' + unm.length + ' replay(s) paired.', null, 4500);
  });
  if ($('clearLibCache')) $('clearLibCache').addEventListener('click', async function () {
    analyzeMem = {}; analyzeMemKeys = [];
    if (ManiaStore.clearPlayCache) await ManiaStore.clearPlayCache().catch(function () {});
    await refreshLibStats();
    showToast('Cache cleared', 'Next profile fit will recompute bins cleanly.', null, 3500);
  });
  // Capture mixed or multi-file export drops before ui.js so dropping a whole exports folder just works.
  window.addEventListener('drop', function (e) {
    if (!e.dataTransfer || !e.dataTransfer.files || e.dataTransfer.files.length <= 1) return;
    var files = Array.prototype.slice.call(e.dataTransfer.files);
    var hasChart = files.some(function (f) { return /\.(osz|osu)$/i.test(f.name); });
    var hasReplay = files.some(function (f) { return /\.osr$/i.test(f.name); });
    if (hasChart && hasReplay) {
      e.preventDefault(); e.stopImmediatePropagation();
      var dp = $('drop'); if (dp) dp.classList.remove('on');
      importExports(files);
    }
  }, true);
  window.ManiaAddon = { refresh: function () { M.setView(S.view[0], S.view[1]); }, importExports: importExports };
})();
