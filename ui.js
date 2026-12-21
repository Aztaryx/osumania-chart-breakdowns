(function () {
  'use strict';
  var E = ManiaEngine, Z = ManiaZip;
  var BIN = E.BIN, SK = E.SKILLS;
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function f1(x) { return x.toFixed(1); }
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function mmss(ms, dec) {
    var s = Math.max(0, ms) / 1000, m = Math.floor(s / 60), r = s - m * 60;
    return m + ':' + (r < 10 ? '0' : '') + (dec ? r.toFixed(1) : Math.floor(r));
  }

  /* synced with :root CSS tokens */
  var COLORS = { stream: '#4fc0ff', js: '#ff8547', hs: '#38e2b5', jack: '#f6c433', cj: '#ff4f9a', none: '#7a7093' };
  var CLS_NAMES = { stream: 'Stream', js: 'Jumpstream', hs: 'Handstream', jack: 'Jack', cj: 'Chordjack', none: 'Sparse' };

  /* osu! difficulty-spectrum-inspired strain heat (lifted above 8★ so peak stays bright on dark plum) */
  var STOPS = [
    [0,   [32, 27, 45]],
    [1.2, [34, 88, 166]],
    [2.2, [79, 192, 255]],
    [3.0, [79, 255, 213]],
    [4.0, [138, 242, 88]],
    [5.0, [246, 240, 92]],
    [6.0, [255, 128, 104]],
    [7.0, [255, 60, 113]],
    [8.2, [142, 106, 240]],
    [9.0, [240, 234, 255]]
  ];
  function heat(v) {
    if (v >= 9) return 'rgb(240,234,255)';
    for (var i = 1; i < STOPS.length; i++) {
      if (v <= STOPS[i][0]) {
        var a = STOPS[i - 1], b = STOPS[i], t = (v - a[0]) / (b[0] - a[0]);
        return 'rgb(' + [0, 1, 2].map(function (k) { return Math.round(a[1][k] + (b[1][k] - a[1][k]) * t); }).join(',') + ')';
      }
    }
    return 'rgb(240,234,255)';
  }

  /* official osu! star difficulty colour spectrum (gamma 2.2 interpolation) */
  var DIFF_STOPS = [
    [0.1,  [170, 170, 170]],
    [1.5,  [79, 192, 255]],
    [2.0,  [79, 255, 213]],
    [2.5,  [124, 255, 79]],
    [3.25, [246, 240, 92]],
    [4.5,  [255, 128, 104]],
    [6.0,  [255, 60, 113]],
    [7.0,  [101, 99, 222]],
    [8.0,  [46, 39, 175]]
  ];
  function diffRgb(sr) {
    if (sr <= DIFF_STOPS[0][0]) return DIFF_STOPS[0][1];
    if (sr >= DIFF_STOPS[DIFF_STOPS.length - 1][0]) return DIFF_STOPS[DIFF_STOPS.length - 1][1];
    for (var i = 1; i < DIFF_STOPS.length; i++) {
      if (sr <= DIFF_STOPS[i][0]) {
        var a = DIFF_STOPS[i - 1], b = DIFF_STOPS[i], t = (sr - a[0]) / (b[0] - a[0]);
        return [0, 1, 2].map(function (k) {
          return Math.round(Math.pow(Math.pow(a[1][k], 2.2) + (Math.pow(b[1][k], 2.2) - Math.pow(a[1][k], 2.2)) * t, 1 / 2.2));
        });
      }
    }
    return DIFF_STOPS[DIFF_STOPS.length - 1][1];
  }
  function diffCss(rgb) { return 'rgb(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ')'; }
  function diffInk(rgb) {
    var lin = rgb.map(function (c) { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
    var lum = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
    return lum > 0.22 ? '#120f1e' : '#ffffff';
  }

  function pulseReveal() {
    var main = document.querySelector('main'), mark = document.querySelector('.lz-mark');
    [main, mark].forEach(function (el) {
      if (!el) return;
      el.classList.remove('is-fresh');
      void el.offsetWidth;
      el.classList.add('is-fresh');
    });
  }

  var state = { files: [], cur: 0, rate: 1, speedMode: 'sv', a: null, parsed: null, view: [0, 1], hover: null, hlSkill: null, demo: false, title: '', dragging: false, userSelected: false };
  var drawHooks = [], runHooks = [], radarExtras = [];   // addon.js subscribes through window.__mania

  /* ---------------- loading ---------------- */
  function notice(msg, err) { var n = $('notice'); n.textContent = msg; n.className = 'notice' + (err ? ' err' : ''); n.hidden = !msg; }

  async function loadFiles(list) {
    var job = window.__fx && Array.prototype.some.call(list, function (f) { return !/\.osr$/i.test(f.name); }) && __fx.start('Reading file'), ok = false;
    try { if (job) await job.painted; await readFiles(list); ok = !$('notice').classList.contains('err'); }
    finally { if (job) job.end(ok ? 'Chart ready' : ''); }
  }
  async function readFiles(list) {
    notice('');
    if (Array.prototype.some.call(list, function (f) { return !/\.osr$/i.test(f.name); })) window.dispatchEvent(new CustomEvent('mania-load-start'));   // a replay-only drop keeps the chart and its audio
    var entries = [], replays = [], sentAudio = {};
    for (var i = 0; i < list.length; i++) {
      var f = list[i];
      try {
        if (/\.osr$/i.test(f.name)) { replays.push(f); continue; }   // replays go to the judging panel (addon.js)
        if (/\.osz$/i.test(f.name)) (await Z.readOsz(await f.arrayBuffer())).forEach(function (x) {
          // one audio file is shared by every difficulty in a set, so announce each file once
          if (x.audioBytes && !sentAudio[x.audioName]) {
            sentAudio[x.audioName] = 1;
            window.dispatchEvent(new CustomEvent('mania-audio-bytes', { detail: { name: x.audioName, bytes: x.audioBytes.buffer.slice(x.audioBytes.byteOffset, x.audioBytes.byteOffset + x.audioBytes.byteLength) } }));
          }
          entries.push(x);
        });
        else if (/\.osu$/i.test(f.name)) entries.push({ name: f.name, text: await f.text() });
        else notice('Skipped ' + f.name + ': only .osz, .osu and .osr files are read.', true);
      } catch (err) { notice(f.name + ': ' + err.message, true); }
    }
    function sendReplay() { if (replays.length) window.dispatchEvent(new CustomEvent('mania-replay-file', { detail: replays })); }
    if (!entries.length) {
      if (replays.length) { sendReplay(); return; }   // replay only: keep the chart that is already loaded
      if (!$('notice').textContent) notice('No .osu difficulties found in that file.', true);
      return;
    }
    setEntries(entries, false);
    sendReplay();
  }

  function setEntries(entries, demo) {
    state.files = entries.map(function (e) { var p = E.parseOsu(e.text); return { name: e.name, text: e.text, parsed: p, info: E.chartInfo(p), audioName: e.audioName || '' }; });
    state.demo = demo;
    var first = state.files.findIndex(function (f) { return f.info.ok; });
    var sel = $('diff'); sel.innerHTML = '';
    state.files.forEach(function (f, i) {
      var o = document.createElement('option');
      o.value = i; o.disabled = !f.info.ok;
      o.textContent = (f.info.version || f.name) + (f.info.ok ? '  (4K)' : f.info.mode !== 3 ? '  (not mania)' : '  (' + f.info.keys + 'K, unsupported)');
      sel.appendChild(o);
    });
    sel.hidden = state.files.length < 2;
    if (first < 0) {
      var ks = state.files.map(function (f) { return f.info.mode === 3 ? f.info.keys + 'K' : 'non-mania'; }).join(', ');
      notice('No 4K osu!mania difficulty in this file (found: ' + ks + '). Only 4K is supported for now.', true);
      return;
    }
    sel.value = first;
    choose(first);
  }

  function renderDiffPanels() {
    var box = $('diffPanels');
    var valid = state.files.map(function (f, i) { return { file: f, index: i }; }).filter(function (x) { return x.file.info.ok; });
    box.hidden = valid.length < 2;
    if (!valid.length) { box.innerHTML = ''; return; }
    box.innerHTML = valid.map(function (x) {
      var f = x.file, active = x.index === state.cur;
      return '<button class="diff-panel' + (active ? ' active' : '') + '" type="button" data-diff="' + x.index + '" aria-pressed="' + active + '"><span class="diff-name">' + esc(f.info.version || f.name) + '</span><b>' + (active && state.a ? f1(state.a.composite) + '★' : '4K') + '</b><small>' + f.info.totalObjects + ' objects</small></button>';
    }).join('');
  }
  $('diffPanels').addEventListener('click', function (e) { var b = e.target.closest('[data-diff]'); if (b) choose(+b.getAttribute('data-diff'), true); });

  function choose(i, explicit) { state.cur = i; state.userSelected = !!explicit; state.parsed = state.files[i].parsed; run(true, true); }

  function run(fit, animate) {
    try {
      state.a = E.analyze(state.parsed, state.rate, { speedMode: state.speedMode });
    } catch (err) { notice(err.message, true); return; }
    if (!$('notice').className.includes('err')) notice('');
    state.hover = null; state.hlSkill = null;
    renderAll();
    runHooks.forEach(function (fn) { fn(state.a); });
    if (animate) pulseReveal();
    if (fit) fitView(); else draw();
  }

  /* ---------------- text panels ---------------- */
  function renderAll() {
    var a = state.a, s = a.stats, inf = a.info;
    $('mTitle').textContent = inf.title;
    $('mDemo').hidden = !state.demo;
    $('mSub').textContent = inf.artist + (inf.version ? '  ·  ' + inf.version : '') + (inf.creator ? '  ·  mapped by ' + inf.creator : '') + (a.rate !== 1 ? '  ·  ' + a.rate.toFixed(2) + 'x' : '');
    var bpm = s.minBpm === s.maxBpm ? Math.round(s.mainBpm) : Math.round(s.minBpm) + '–' + Math.round(s.maxBpm);
    renderDiffPanels();
    $('mChips').innerHTML = [
      ['BPM', bpm], ['Length', mmss(s.length)], ['Notes', s.total], ['LN', Math.round(s.lnPct * 100) + '%'],
      ['Avg notes/s', f1(s.avgNps)], ['Peak notes/s', s.peakNps], ['OD', inf.od]
    ].map(function (c) { return '<div class="chip"><b>' + c[1] + '</b><span>' + c[0] + '</span></div>'; }).join('');
    state.title = inf.artist + ' - ' + inf.title + (inf.version ? ' [' + inf.version + ']' : '');

    var max = scaleMax(a);   // skill bars scale to the chart's own ratings, not to overlays
    renderRadar();
    var top = a.skills.filter(function (k) { return k.id !== 'stamina'; }).reduce(function (m, k) { return k.rating > m.rating ? k : m; });
    $('skills').innerHTML = '<div class="skill-head"><span>Skill</span><span>Sustained rating</span><span>★</span><span>Peak</span><span>Active</span></div>' +
      a.skills.map(function (k) {
        var rgb = diffRgb(k.rating), col = diffCss(rgb), glow = 'rgba(' + rgb.join(',') + ',0.32)';
        return '<div class="skill" data-id="' + k.id + '" style="--sr-col:' + col + ';--sr-glow:' + glow + '" title="' + esc(k.how) + '">' +
          '<div class="nm">' + k.name + (k.id === top.id ? '<span class="top-tag">TOP</span>' : '') + '<small>' + esc(k.how.split('.')[0]) + '</small></div>' +
          '<div class="bar"><i style="width:' + clamp(k.rating / max * 100, 0, 100) + '%"></i><em style="left:calc(' + clamp(k.peak / max * 100, 0, 100) + '% - 1px)"></em></div>' +
          '<div class="v big">' + f1(k.rating) + '</div>' +
          '<div class="v dim"><a data-peak="' + k.peakAt + '" title="Jump to peak at ' + mmss(k.peakAt, true) + '">' + f1(k.peak) + '</a></div>' +
          '<div class="v dim">' + (k.activeSec < 1 ? '–' : Math.round(k.activeSec) + 's') + '</div></div>';
      }).join('');

    var cRgb = diffRgb(a.composite), compEl = $('compNum');
    compEl.textContent = f1(a.composite) + '★';
    compEl.style.setProperty('--sr-bg', diffCss(cRgb));
    compEl.style.setProperty('--sr-fg', diffInk(cRgb));
    compEl.style.setProperty('--sr-glow', 'rgba(' + cRgb.join(',') + ',0.42)');
    $('read').innerHTML = a.read.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('');

    // sections
    $('secs').innerHTML = a.sections.map(function (c, i) {
      return '<button class="sec" type="button" data-i="' + i + '"><span class="rk">' + (i + 1) + '</span>' +
        '<span><span class="w">' + c.dominant + '</span><br><span class="d">' + mmss(c.t0, true) + ' – ' + mmss(c.t1, true) + '  ·  ' + f1(c.nps) + ' notes/s</span></span>' +
        '<span class="sv">' + f1(c.mean) + '<small>strain</small></span></button>';
    }).join('');

    // patterns
    var ids = ['stream', 'js', 'hs', 'jack', 'cj', 'none'];
    $('stack').innerHTML = ids.filter(function (k) { return s.shares[k] > 0.002; }).map(function (k) {
      return '<i style="flex:' + s.shares[k] + ';background:' + COLORS[k] + '" title="' + CLS_NAMES[k] + ' ' + Math.round(s.shares[k] * 100) + '%"></i>';
    }).join('');
    $('patList').innerHTML = ids.map(function (k) {
      var n = Math.round(s.shares[k] * s.total);
      return '<div class="rl"><i style="background:' + COLORS[k] + '"></i><span>' + CLS_NAMES[k] + '</span><span class="num dim">' + n + '</span><span class="num">' + (s.shares[k] * 100).toFixed(1) + '%</span></div>';
    }).join('');
    var sm = Math.max.apply(null, s.snapLabels.map(function (l) { return s.snapCount[l]; })) || 1;
    $('snaps').innerHTML = s.snapLabels.filter(function (l) { return s.snapCount[l] > 0 || ['1/1', '1/2', '1/4'].indexOf(l) >= 0; }).map(function (l) {
      return bar(l, s.snapCount[l] / sm, s.snapCount[l], l === 'other' && s.snapCount[l] ? 'b' : '');
    }).join('');

    // columns & chords
    var cm = Math.max.apply(null, s.colCounts) || 1;
    $('cols').innerHTML = s.colCounts.map(function (n, c) {
      return '<div class="brow"><span>Col ' + (c + 1) + '</span><div class="tr"><i style="width:' + n / cm * 100 + '%"></i><i class="l" style="width:' + s.colLn[c] / cm * 100 + '%"></i></div><span class="num">' + n + '</span></div>';
    }).join('');
    var chm = Math.max.apply(null, s.chord) || 1;
    $('chords').innerHTML = s.chord.map(function (n, i) { return bar(['Single', 'Jump', 'Hand', 'Quad'][i], n / chm, n, ''); }).join('');

    // density
    var hm = Math.max.apply(null, s.npsHist) || 1;
    $('npsHist').innerHTML = s.npsHist.map(function (v, i) {
      return bar(i === 7 ? '28+' : (i * 4) + '–' + (i * 4 + 4), v / hm, Math.round(v) + 's', '');
    }).join('');
    $('npsFacts').innerHTML = fact('Average over drain', f1(s.avgNps)) + fact('95th percentile', s.p95Nps) + fact('Peak, 1 s window', s.peakNps);

    // facts
    var bpmEq = function (dt) { return Math.round(15000 / dt) + ' BPM at 1/4'; };
    $('facts').innerHTML =
      fact('Main BPM', Math.round(s.mainBpm * 10) / 10) +
      fact('BPM changes', s.bpmChanges) +
      fact('SV changes', s.svChanges) +
      fact('Scroll speed range', s.svChanges ? s.svMin.toFixed(2) + 'x – ' + s.svMax.toFixed(2) + 'x' : 'none') +
      fact('Speed model', a.speedMode === 'bpm*sv' ? 'BPM × SV' : 'SV only') +
      fact('Hand strain balance', 'L ' + Math.round(s.handBalance.left * 100) + '% / R ' + Math.round(s.handBalance.right * 100) + '%') +
      fact('Fastest row gap', isFinite(s.minDt) ? Math.round(s.minDt) + ' ms, ' + bpmEq(s.minDt) : 'none') +
      fact('Fastest jack', isFinite(s.minJack) ? Math.round(s.minJack) + ' ms, ' + bpmEq(s.minJack) : 'none') +
      fact('Longest jack run', s.maxRun >= 2 ? s.maxRun + ' notes' : 'none') +
      fact('Longest dense run', s.dense.rows ? s.dense.rows + ' rows, ' + f1(s.dense.ms / 1000) + ' s' : 'none') +
      fact('Breaks over 5 s', s.breaks.length) +
      fact('Drain time', mmss(s.drain));
  }
  function bar(label, frac, val, cls) {
    return '<div class="brow"><span>' + label + '</span><div class="tr"><i class="' + cls + '" style="width:' + clamp(frac * 100, 0, 100) + '%"></i></div><span class="num">' + val + '</span></div>';
  }
  function fact(k, v) { return '<div class="fact"><span>' + k + '</span><b>' + v + '</b></div>'; }
  function scaleMax(a, withExtras) {
    var vals = a.skills.map(function (k) { return Math.max(k.rating, 0); });
    if (withExtras) radarExtras.forEach(function (x) { x.values.forEach(function (v) { vals.push(Math.max(v, 0)); }); });
    return Math.max(6, Math.ceil(Math.max.apply(null, vals) / 2) * 2);
  }
  function renderRadar() { if (state.a) $('radar').innerHTML = radarSvg(state.a, scaleMax(state.a, true)); }
  function setRadarExtras(list) { radarExtras = list || []; renderRadar(); }

  function radarSvg(a, max) {
    var cx = 190, cy = 168, R = 112, n = a.skills.length, out = [];
    function pt(i, v, extra) { var ang = -Math.PI / 2 + i * 2 * Math.PI / n, r = R * v / max + (extra || 0); return [cx + Math.cos(ang) * r, cy + Math.sin(ang) * r, ang]; }
    for (var ring = max; ring >= 2; ring -= 2) {
      var fill = (ring / 2) % 2 === 0 ? 'rgba(255,255,255,.022)' : 'none';
      out.push('<polygon points="' + a.skills.map(function (_, i) { return pt(i, ring).slice(0, 2).map(function (v) { return v.toFixed(1); }).join(','); }).join(' ') + '" fill="' + fill + '" stroke="#342e47" stroke-width="1"/>');
      out.push('<text x="' + (cx + 4) + '" y="' + (cy - R * ring / max - 2) + '" fill="#8c82a8" font-size="9" font-family="IBM Plex Mono, monospace">' + ring + '</text>');
    }
    a.skills.forEach(function (k, i) {
      var p = pt(i, max), l = pt(i, max, 16), c = Math.cos(l[2]);
      out.push('<line x1="' + cx + '" y1="' + cy + '" x2="' + p[0].toFixed(1) + '" y2="' + p[1].toFixed(1) + '" stroke="#342e47"/>');
      out.push('<text x="' + l[0].toFixed(1) + '" y="' + (l[1] + 4).toFixed(1) + '" fill="#dcd6ec" font-size="11.5" font-weight="700" font-family="Torus, system-ui, sans-serif" text-anchor="' + (Math.abs(c) < 0.2 ? 'middle' : c > 0 ? 'start' : 'end') + '">' + k.name + '</text>');
    });
    var poly = a.skills.map(function (k, i) { return pt(i, Math.min(k.rating, max)).slice(0, 2).map(function (v) { return v.toFixed(1); }).join(','); }).join(' ');
    out.push('<polygon points="' + poly + '" fill="rgba(255,102,170,.22)" stroke="#ff66aa" stroke-width="2" stroke-linejoin="round"/>');
    // extra outlines: line style tells them apart (colors already mean skills)
    radarExtras.forEach(function (x) {
      var pts = x.values.map(function (v, i) { return pt(i, Math.min(Math.max(v, 0), max)); });
      var path = pts.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ');
      out.push('<polygon points="' + path + '" fill="none" stroke="#f4f1fa" stroke-width="' + (x.width || 2) + '" stroke-dasharray="' + x.dash + '" stroke-linecap="round" stroke-linejoin="round"/>');
      pts.forEach(function (p, i) {
        var hollow = x.hollow && x.hollow[i], tip = esc(x.label + ' · ' + a.skills[i].name + ' ' + f1(x.values[i]) + '★' + (hollow ? ' (not enough data)' : ''));
        if (x.marker === 'diamond') out.push('<path d="M' + p[0].toFixed(1) + ' ' + (p[1] - 5).toFixed(1) + 'l5 5l-5 5l-5 -5z" fill="' + (hollow ? '#1e1a29' : '#f4f1fa') + '" stroke="#f4f1fa" stroke-width="1.5"><title>' + tip + '</title></path>');
        else out.push('<rect x="' + (p[0] - 3.5).toFixed(1) + '" y="' + (p[1] - 3.5).toFixed(1) + '" width="7" height="7" fill="#1e1a29" stroke="#f4f1fa" stroke-width="1.6"><title>' + tip + '</title></rect>');
      });
    });
    a.skills.forEach(function (k, i) {
      var p = pt(i, Math.min(k.rating, max)), dot = diffCss(diffRgb(k.rating));
      out.push('<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="4" fill="' + dot + '" stroke="#1e1a29" stroke-width="2"><title>' + k.name + ' ' + f1(k.rating) + '★</title></circle>');
    });
    return '<svg viewBox="0 0 380 336" role="img"><title>Skill ratings</title>' + out.join('') + '</svg>';
  }

  /* ---------------- timeline (keep G.L / G.R / G.compY / G.compH unchanged for addon.js) ---------------- */
  var tl = $('tl'), ov = $('ov'), tip = $('tip');
  var G = { L: 116, R: 14, axisH: 24, compY: 28, compH: 104, npsY: 144, npsH: 56, heatY: 210, rowH: 17, trackH: 11, laneH: 13, svH: 64 };
  G.heatH = SK.length * G.rowH;
  G.handY = G.heatY + G.heatH + 8; G.handH = 2 * G.trackH;
  G.colY = G.handY + G.handH + 8; G.colH = 4 * G.trackH;
  G.lanesY = G.colY + G.colH + 12; G.svY = G.lanesY + 4 * G.laneH + 14; G.H = G.svY + G.svH + 8;
  function tEnd() { return state.a ? state.a.nb * BIN : 1000; }
  function plotW() { return tl.clientWidth - G.L - G.R; }
  function tx(t) { return G.L + (t - state.view[0]) / (state.view[1] - state.view[0]) * plotW(); }
  function xt(x) { return state.view[0] + (x - G.L) / plotW() * (state.view[1] - state.view[0]); }

  function setView(v0, v1) {
    var total = tEnd(), span = clamp(v1 - v0, Math.min(3000, total), total);
    if (v0 < 0) v0 = 0;
    if (v0 + span > total) v0 = total - span;
    state.view = [v0, v0 + span]; schedule();
  }
  function fitView() { if (!state.a) return; setView(Math.max(0, state.a.firstT - 2000), Math.min(tEnd(), state.a.lastT + 2000)); }
  function focusOn(t0, t1) { setView(t0 - 600, t1 + 600); }

  var pending = false;
  function schedule() { if (!pending) { pending = true; requestAnimationFrame(function () { pending = false; draw(); drawOverview(); }); } }

  function prep(cv, h) {
    var dpr = Math.min(window.devicePixelRatio || 1, 2), w = cv.clientWidth;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.height = h + 'px'; }
    var g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    return g;
  }
  function niceStep(spanMs, px) {
    var steps = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
    for (var i = 0; i < steps.length; i++) if (steps[i] * 1000 / spanMs * px >= 80) return steps[i] * 1000;
    return 600000;
  }
  var FONT = '11px "IBM Plex Mono", ui-monospace, monospace', FONT_S = '700 11px "Torus", system-ui, sans-serif';

  function draw() {
    var a = state.a; if (!a) return;
    var narrow = tl.clientWidth < 600; G.L = narrow ? 80 : 116;     // phones give the chart more of the width
    var g = prep(tl, G.H), w = tl.clientWidth, PW = plotW(), v0 = state.view[0], v1 = state.view[1], span = v1 - v0, pxms = PW / span;
    var b0 = Math.max(0, Math.floor(v0 / BIN) - 1), b1 = Math.min(a.nb - 1, Math.ceil(v1 / BIN) + 1);
    function rowBg(y, h) { g.fillStyle = '#1b1727'; g.fillRect(G.L, y, PW, h); }
    function label(txt, y, color, align, x) { g.fillStyle = color || '#a9a1be'; g.font = FONT_S; g.textAlign = align || 'left'; g.textBaseline = 'middle'; g.fillText(txt, x == null ? 10 : x, y); }

    // backgrounds
    rowBg(G.compY, G.compH); rowBg(G.npsY, G.npsH); rowBg(G.heatY, G.heatH); rowBg(G.handY, G.handH); rowBg(G.colY, G.colH); rowBg(G.lanesY, 4 * G.laneH); rowBg(G.svY, G.svH);

    // time ticks and vertical grid
    var step = niceStep(span, PW), tStart = Math.ceil(v0 / step) * step;
    g.font = FONT; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (var t = tStart; t <= v1; t += step) {
      var x = tx(t);
      g.strokeStyle = '#2d2640'; g.lineWidth = 1; g.beginPath(); g.moveTo(Math.round(x) + .5, G.compY); g.lineTo(Math.round(x) + .5, G.svY + G.svH); g.stroke();
      g.fillStyle = '#a9a1be'; g.fillText(mmss(t, step < 1000), x, 12);
    }

    // beat lines in the note lanes when zoomed in
    a.reds.forEach(function (red, i) {
      var bl = 60000 / red.bpm, endT = i + 1 < a.reds.length ? a.reds[i + 1].t : tEnd();
      if (bl * pxms < 22) return;
      var k0 = Math.max(0, Math.ceil((v0 - red.t) / bl)), n = 0;
      for (var k = k0; red.t + k * bl <= Math.min(v1, endT) && n < 600; k++, n++) {
        var x2 = Math.round(tx(red.t + k * bl)) + .5;
        g.strokeStyle = k % 4 === 0 ? 'rgba(255,255,255,.19)' : 'rgba(255,255,255,.07)';
        g.beginPath(); g.moveTo(x2, G.lanesY); g.lineTo(x2, G.lanesY + 4 * G.laneH); g.stroke();
      }
    });

    // section bands
    a.sections.forEach(function (c, i) {
      var xa = tx(c.t0), xb = tx(c.t1);
      if (xb < G.L || xa > w - G.R) return;
      var xa2 = Math.max(G.L, xa), xb2 = Math.min(w - G.R, xb);
      g.fillStyle = 'rgba(255,102,170,.085)'; g.fillRect(xa2, G.compY, xb2 - xa2, G.svY + G.svH - G.compY);
      g.fillStyle = '#ff99c7'; g.font = FONT; g.textAlign = 'left'; g.fillText('#' + (i + 1), xa2 + 4, G.compY + 10);
    });

    // composite strain
    var cmax = Math.max(4, Math.ceil(Math.max.apply(null, a.comp) / 2) * 2);
    state.cmax = cmax;   // overlays (compare line) share this scale
    for (var gv = 0; gv <= cmax; gv += (cmax > 10 ? 4 : 2)) {
      var gy = G.compY + G.compH - gv / cmax * G.compH;
      g.strokeStyle = '#2d2640'; g.beginPath(); g.moveTo(G.L, Math.round(gy) + .5); g.lineTo(G.L + PW, Math.round(gy) + .5); g.stroke();
      label(gv + '★', gy, '#8c82a8', 'right', G.L - 8);
    }
    label(narrow ? 'Strain' : 'Composite', G.compY + 9, '#f4f1fa', 'left', 10);
    function areaLine(arr, y0, h, vmax, fill, stroke, lw) {
      g.beginPath();
      for (var b = b0; b <= b1; b++) { var xx = clamp(tx((b + 0.5) * BIN), G.L, G.L + PW), yy = y0 + h - clamp(arr[b] / vmax, 0, 1) * h; if (b === b0) g.moveTo(xx, yy); else g.lineTo(xx, yy); }
      var lastX = clamp(tx((b1 + 0.5) * BIN), G.L, G.L + PW), firstX = clamp(tx((b0 + 0.5) * BIN), G.L, G.L + PW);
      g.strokeStyle = stroke; g.lineWidth = lw; g.lineJoin = 'round'; g.stroke();
      g.lineTo(lastX, y0 + h); g.lineTo(firstX, y0 + h); g.closePath(); g.fillStyle = fill; g.fill();
    }
    g.save(); g.beginPath(); g.rect(G.L, G.compY, PW, G.compH); g.clip();
    areaLine(a.comp, G.compY, G.compH, cmax, 'rgba(244,241,250,.10)', '#f4f1fa', 1.6); g.restore();

    // notes per second
    var nmax = Math.max(10, Math.ceil(Math.max.apply(null, a.nps) / 10) * 10);
    [0, nmax / 2, nmax].forEach(function (v) {
      var gy2 = G.npsY + G.npsH - v / nmax * G.npsH;
      g.strokeStyle = '#2d2640'; g.beginPath(); g.moveTo(G.L, Math.round(gy2) + .5); g.lineTo(G.L + PW, Math.round(gy2) + .5); g.stroke();
      label(String(v), gy2, '#8c82a8', 'right', G.L - 8);
    });
    label('Notes/s', G.npsY + 9, '#66ccff', 'left', 10);
    g.save(); g.beginPath(); g.rect(G.L, G.npsY, PW, G.npsH); g.clip();
    areaLine(a.nps, G.npsY, G.npsH, nmax, 'rgba(102,204,255,.20)', '#66ccff', 1.3); g.restore();

    // skill heat strips
    SK.forEach(function (sk, i) {
      if (window.__maniaHiddenSkills && window.__maniaHiddenSkills.indexOf(sk.id) >= 0) return;
      var y = G.heatY + i * G.rowH, arr = a.series[sk.id], hl = state.hlSkill === sk.id;
      for (var b = b0; b <= b1; b++) {
        var v = arr[b]; if (v < 0.05) continue;
        var xa = Math.max(G.L, tx(b * BIN)), xb = Math.min(G.L + PW, tx((b + 1) * BIN));
        if (xb <= xa) continue;
        g.fillStyle = heat(v); g.fillRect(xa, y + 1, Math.max(1, xb - xa + 0.6), G.rowH - 2);
      }
      if (hl) { g.strokeStyle = '#ff99c7'; g.lineWidth = 1; g.strokeRect(G.L + .5, y + .5, PW - 1, G.rowH - 1); }
      label(sk.name, y + G.rowH / 2, hl ? '#ff99c7' : '#dcd6ec', 'left', 10);
      if (narrow) return;
      g.font = FONT; g.fillStyle = hl ? '#ff99c7' : '#a9a1be'; g.textAlign = 'right'; g.fillText(f1(a.skills[i].rating), G.L - 8, y + G.rowH / 2);
    });

    // per-hand and per-column strain (diagnostic only; excluded from composite)
    function drawTrackRows(keys, names, y) {
      keys.forEach(function (key, i) {
        var yy = y + i * G.trackH, arr = a.series[key];
        label(names[i], yy + G.trackH / 2, '#dcd6ec', 'left', 10);
        for (var b = b0; b <= b1; b++) {
          var v = arr[b]; if (v < 0.05) continue;
          var xa = Math.max(G.L, tx(b * BIN)), xb = Math.min(G.L + PW, tx((b + 1) * BIN));
          if (xb <= xa) continue;
          g.fillStyle = heat(v); g.fillRect(xa, yy + 1, Math.max(1, xb - xa + 0.6), G.trackH - 2);
        }
      });
    }
    label('Hand strain', G.handY - 3, '#a9a1be', 'left', 10);
    drawTrackRows(['handL', 'handR'], ['Left hand', 'Right hand'], G.handY);
    label('Column strain', G.colY - 3, '#a9a1be', 'left', 10);
    drawTrackRows(['col1', 'col2', 'col3', 'col4'], ['Col 1', 'Col 2', 'Col 3', 'Col 4'], G.colY);

    // note lanes
    var nw = clamp(pxms * 60, 2, 16);
    for (var c = 0; c < 4; c++) label('Column ' + (c + 1), G.lanesY + c * G.laneH + G.laneH / 2, '#a9a1be', 'left', 10);
    g.save(); g.beginPath(); g.rect(G.L, G.lanesY, PW, 4 * G.laneH); g.clip();
    a.notes.forEach(function (n) {
      var xa = tx(n.t), xe = n.ln ? tx(n.e) : xa;
      if (xe < G.L - 20 || xa > G.L + PW + 20) return;
      var y = G.lanesY + n.col * G.laneH + 1.5, col = COLORS[n.cls] || COLORS.none;
      if (n.ln) { g.globalAlpha = 0.42; g.fillStyle = col; g.fillRect(xa, y, Math.max(2, xe - xa), G.laneH - 3); g.globalAlpha = 1; g.fillRect(xe - 2, y, 2, G.laneH - 3); }
      g.fillStyle = col; g.fillRect(xa - nw / 2, y, nw, G.laneH - 3);
    });
    g.restore();

    // SV
    var sMid = G.svY + G.svH / 2, sAmp = G.svH / 2 - 5;
    function sy(sv) { return sMid - clamp(Math.log2(sv), -2, 2) / 2 * sAmp; }
    [[0.5, '0.5x'], [1, '1x'], [2, '2x']].forEach(function (tk) {
      g.strokeStyle = tk[0] === 1 ? '#41385c' : '#262038'; g.beginPath(); g.moveTo(G.L, Math.round(sy(tk[0])) + .5); g.lineTo(G.L + PW, Math.round(sy(tk[0])) + .5); g.stroke();
      label(tk[1], sy(tk[0]), '#8c82a8', 'right', G.L - 8);
    });
    label('Scroll', G.svY + 9, '#a184ff', 'left', 10);
    g.save(); g.beginPath(); g.rect(G.L, G.svY, PW, G.svH); g.clip();
    g.strokeStyle = '#a184ff'; g.lineWidth = 1.85; g.beginPath();
    var cur = 1;
    a.svs.forEach(function (e) { if (e.t <= v0) cur = e.sv; });
    g.moveTo(G.L, sy(cur));
    a.svs.forEach(function (e) {
      if (e.t <= v0 || e.t > v1) return;
      var xx = tx(e.t); g.lineTo(xx, sy(cur)); g.lineTo(xx, sy(e.sv)); cur = e.sv;
    });
    g.lineTo(G.L + PW, sy(cur)); g.stroke();
    g.restore();
    a.reds.forEach(function (red, i) {
      if (red.t < v0 || red.t > v1 || (i === 0 && a.reds.length === 1)) return;
      var xx = Math.round(tx(red.t)) + .5;
      g.strokeStyle = '#ffcc22'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(xx, G.svY); g.lineTo(xx, G.svY + G.svH); g.stroke(); g.setLineDash([]);
      g.fillStyle = '#ffcc22'; g.font = FONT; g.textAlign = 'left'; g.fillText(Math.round(red.bpm) + ' BPM', xx + 4, G.svY + 8);
    });

    // hover crosshair
    if (state.hover != null) {
      var hx = Math.round(tx(state.hover)) + .5;
      if (hx >= G.L && hx <= G.L + PW) { g.strokeStyle = 'rgba(255,153,199,.78)'; g.lineWidth = 1; g.beginPath(); g.moveTo(hx, G.compY); g.lineTo(hx, G.svY + G.svH); g.stroke(); }
    }
    drawHooks.forEach(function (fn) { fn(); });
  }

  function drawOverview() {
    var a = state.a; if (!a) return;
    var h = 46, g = prep(ov, h), w = ov.clientWidth, total = tEnd(), PW = w - G.L - G.R;
    function x(t) { return G.L + t / total * PW; }
    var cmax = Math.max.apply(null, a.comp) || 1;
    g.fillStyle = '#a9a1be'; g.font = FONT_S; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText('Whole song', 10, h / 2);
    g.beginPath(); g.moveTo(x(0), h - 4);
    for (var b = 0; b < a.nb; b++) g.lineTo(x((b + 0.5) * BIN), h - 4 - a.comp[b] / cmax * (h - 12));
    g.lineTo(x(total), h - 4); g.closePath(); g.fillStyle = 'rgba(244,241,250,.22)'; g.fill();
    a.sections.forEach(function (c) { g.fillStyle = 'rgba(102,204,255,.28)'; g.fillRect(x(c.t0), 2, x(c.t1) - x(c.t0), h - 4); });
    var xa = x(state.view[0]), xb = x(state.view[1]);
    g.strokeStyle = '#ff66aa'; g.lineWidth = 1.6; g.fillStyle = 'rgba(255,102,170,.14)';
    g.fillRect(xa, 1, xb - xa, h - 2); g.strokeRect(xa + .5, 1.5, Math.max(2, xb - xa - 1), h - 3);
  }

  /* hover and pointer handling */
  function hoverAt(x, y, ev) {
    var a = state.a; if (!a) return;
    if (x < G.L || x > G.L + plotW()) { state.hover = null; tip.hidden = true; setHl(null); schedule(); return; }
    var t = xt(x); state.hover = t;
    var hlId = null;
    if (y >= G.heatY && y < G.heatY + G.heatH) hlId = SK[clamp(Math.floor((y - G.heatY) / G.rowH), 0, SK.length - 1)].id;
    setHl(hlId);
    var b = clamp(Math.floor(t / BIN), 0, a.nb - 1);
    var red = a.reds[0]; a.reds.forEach(function (r) { if (r.t <= t) red = r; });
    var svv = 1; a.svs.forEach(function (e) { if (e.t <= t) svv = e.sv; });
    var near = null, nd = 350; a.rows.forEach(function (r) { var d = Math.abs(r.t - t); if (d < nd) { nd = d; near = r; } });
    var vals = SK.map(function (k) { return { k: k, v: a.series[k.id][b] }; }).sort(function (p, q) { return q.v - p.v; });
    var html = '<div class="t">' + mmss(t, true) + '</div>' +
      '<div class="r"><span>BPM / speed</span><b>' + Math.round(red.bpm) + ' / ' + svv.toFixed(2) + 'x</b></div>' +
      '<div class="r"><span>Notes/s</span><b>' + a.nps[b] + '</b></div>' +
      '<div class="r"><span>Composite</span><b>' + f1(a.comp[b]) + '★</b></div>' +
      '<div class="r"><span>Hand strain</span><b>L ' + f1(a.series.handL[b]) + ' / R ' + f1(a.series.handR[b]) + '</b></div>';
    if (near) html += '<div class="r"><span>Nearest row</span><b>' + CLS_NAMES[near.cls] + ', ' + near.n + (near.n > 1 ? ' notes' : ' note') + '</b></div>';
    html += '<hr>';
    if (hlId) { var hv = vals.filter(function (p) { return p.k.id === hlId; })[0]; html += '<div class="r hl"><span>' + hv.k.name + '</span><b>' + f1(hv.v) + '★</b></div>'; }
    vals.filter(function (p) { return p.k.id !== hlId && p.v >= 0.5; }).slice(0, hlId ? 2 : 3).forEach(function (p) { html += '<div class="r"><span>' + p.k.name + '</span><b>' + f1(p.v) + '★</b></div>'; });
    if (!vals.some(function (p) { return p.v >= 0.5; })) html += '<div class="r"><span>No skill above 0.5★</span></div>';
    tip.innerHTML = html; tip.hidden = false;
    var wrap = $('tlWrap').getBoundingClientRect(), wx = ev.clientX - wrap.left, wy = ev.clientY - wrap.top;
    var tw = tip.offsetWidth, th = tip.offsetHeight;
    tip.style.left = (wx + 16 + tw > wrap.width ? wx - 16 - tw : wx + 16) + 'px';
    tip.style.top = clamp(wy - th / 2, 4, wrap.height - th - 4) + 'px';
    schedule();
  }
  function setHl(id) {
    if (state.hlSkill === id) return;
    state.hlSkill = id;
    document.querySelectorAll('.skill').forEach(function (el) { el.classList.toggle('hl', el.getAttribute('data-id') === id); });
  }

  var drag = null;
  tl.addEventListener('pointerdown', function (e) { state.dragging = true; drag = { x: e.clientX, y: e.clientY, v: state.view.slice(), moved: false }; tl.classList.add('dragging'); tl.setPointerCapture(e.pointerId); tip.hidden = true; });
  tl.addEventListener('pointermove', function (e) {
    var r = tl.getBoundingClientRect();
    if (drag) { if (Math.abs(e.clientX - drag.x) > 3) drag.moved = true; var dt = -(e.clientX - drag.x) / plotW() * (drag.v[1] - drag.v[0]); setView(drag.v[0] + dt, drag.v[1] + dt); return; }
    hoverAt(e.clientX - r.left, e.clientY - r.top, e);
  });
  function endDrag(e) {
    if (drag) {
      var clickX = !drag.moved && e && e.type === 'pointerup' ? e.clientX - tl.getBoundingClientRect().left : -1;
      drag = null; state.dragging = false; tl.classList.remove('dragging');
      if (clickX >= G.L && clickX <= G.L + plotW()) window.dispatchEvent(new CustomEvent('mania-seek', { detail: xt(clickX) }));   // a click, not a drag: move the playhead
    }
  }
  tl.addEventListener('pointerup', endDrag); tl.addEventListener('pointercancel', endDrag);
  tl.addEventListener('pointerleave', function () { if (!drag) { state.hover = null; tip.hidden = true; setHl(null); schedule(); } });
  tl.addEventListener('dblclick', fitView);
  tl.addEventListener('wheel', function (e) {
    e.preventDefault();
    var r = tl.getBoundingClientRect(), x = e.clientX - r.left, v0 = state.view[0], v1 = state.view[1];
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { var d = e.deltaX / plotW() * (v1 - v0); setView(v0 + d, v1 + d); return; }
    var f = Math.exp(e.deltaY * 0.0016), at = clamp(xt(x), v0, v1), k = (at - v0) / (v1 - v0);
    var ns = (v1 - v0) * f; setView(at - k * ns, at + (1 - k) * ns);
  }, { passive: false });
  var pinch = null;
  tl.addEventListener('touchstart', function (e) {
    if (e.touches.length !== 2) return;
    var r = tl.getBoundingClientRect(), x = (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left;
    var dx = e.touches[0].clientX - e.touches[1].clientX, dy = e.touches[0].clientY - e.touches[1].clientY;
    pinch = { distance: Math.sqrt(dx * dx + dy * dy), at: clamp(xt(x), state.view[0], state.view[1]), ratio: (clamp(xt(x), state.view[0], state.view[1]) - state.view[0]) / (state.view[1] - state.view[0]) };
    drag = null; state.dragging = false; tl.classList.remove('dragging'); e.preventDefault();
  }, { passive: false });
  tl.addEventListener('touchmove', function (e) {
    if (!pinch || e.touches.length !== 2) return;
    var dx = e.touches[0].clientX - e.touches[1].clientX, dy = e.touches[0].clientY - e.touches[1].clientY;
    var distance = Math.max(20, Math.sqrt(dx * dx + dy * dy)), span = (state.view[1] - state.view[0]) * pinch.distance / distance;
    setView(pinch.at - pinch.ratio * span, pinch.at + (1 - pinch.ratio) * span); e.preventDefault();
  }, { passive: false });
  tl.addEventListener('touchend', function (e) { if (e.touches.length < 2) pinch = null; });
  tl.addEventListener('keydown', function (e) {
    var v0 = state.view[0], v1 = state.view[1], s = v1 - v0, mid = (v0 + v1) / 2;
    if (e.key === 'ArrowLeft') setView(v0 - s * 0.15, v1 - s * 0.15);
    else if (e.key === 'ArrowRight') setView(v0 + s * 0.15, v1 + s * 0.15);
    else if (e.key === '+' || e.key === '=') setView(mid - s * 0.35, mid + s * 0.35);
    else if (e.key === '-') setView(mid - s * 0.7, mid + s * 0.7);
    else if (e.key === '0') fitView(); else return;
    e.preventDefault();
  });
  function ovMove(e) {
    var r = ov.getBoundingClientRect(), PW = ov.clientWidth - G.L - G.R, t = (e.clientX - r.left - G.L) / PW * tEnd(), s = state.view[1] - state.view[0];
    setView(t - s / 2, t + s / 2);
  }
  var ovDrag = false;
  ov.addEventListener('pointerdown', function (e) { ovDrag = true; ov.setPointerCapture(e.pointerId); ovMove(e); });
  ov.addEventListener('pointermove', function (e) { if (ovDrag) ovMove(e); });
  ov.addEventListener('pointerup', function () { ovDrag = false; });
  $('fit').addEventListener('click', fitView);
  window.addEventListener('resize', schedule);

  /* ---------------- other wiring ---------------- */
  $('secs').addEventListener('click', function (e) {
    var b = e.target.closest('.sec'); if (!b || !state.a) return;
    var c = state.a.sections[+b.getAttribute('data-i')]; focusOn(c.t0, c.t1);
    $('h-tl').scrollIntoView({ block: 'start' });
  });
  $('skills').addEventListener('click', function (e) {
    var el = e.target.closest('[data-peak]'); if (!el) return;
    var t = +el.getAttribute('data-peak'); focusOn(t - 3500, t + 3500); $('h-tl').scrollIntoView({ block: 'start' });
  });
  $('skills').addEventListener('mouseover', function (e) { var r = e.target.closest('.skill'); setHlFromTable(r ? r.getAttribute('data-id') : null); });
  $('skills').addEventListener('mouseleave', function () { setHlFromTable(null); });
  function setHlFromTable(id) { if (state.hlSkill !== id) { state.hlSkill = id; schedule(); } }

  $('pick').addEventListener('click', function () { $('file').click(); });
  $('file').addEventListener('change', function (e) { if (e.target.files.length) loadFiles(Array.prototype.slice.call(e.target.files)); e.target.value = ''; });
  $('diff').addEventListener('change', function (e) { choose(+e.target.value, true); });
  $('speedMode').addEventListener('change', function (e) { state.speedMode = e.target.value; if (state.parsed) run(true, false); });

  var depth = 0;
  window.addEventListener('dragenter', function (e) { e.preventDefault(); depth++; $('drop').classList.add('on'); });
  window.addEventListener('dragover', function (e) { e.preventDefault(); });
  window.addEventListener('dragleave', function () { depth = Math.max(0, depth - 1); if (!depth) $('drop').classList.remove('on'); });
  window.addEventListener('drop', function (e) {
    e.preventDefault(); depth = 0; $('drop').classList.remove('on');
    if (e.dataTransfer && e.dataTransfer.files.length) loadFiles(Array.prototype.slice.call(e.dataTransfer.files));
  });

  var rateTimer = null;
  function setRate(r, silent) {
    state.rate = r; $('rate').value = r;
    var ro = $('rateOut'); ro.textContent = r.toFixed(2) + 'x';
    var mode = r < 0.99 ? 'ht' : r > 1.01 ? 'dt' : 'nm';
    document.documentElement.setAttribute('data-rate-mode', mode);
    document.documentElement.style.setProperty('--tempo', (1 / Math.sqrt(r)).toFixed(2));
    document.querySelectorAll('[data-rate]').forEach(function (b) { b.setAttribute('aria-pressed', Math.abs(+b.getAttribute('data-rate') - r) < 0.001 ? 'true' : 'false'); });
    if (!silent) { ro.classList.remove('mod-pop'); void ro.offsetWidth; ro.classList.add('mod-pop'); }
    clearTimeout(rateTimer); rateTimer = setTimeout(function () { if (state.parsed) run(true, false); }, 60);
  }
  $('rate').addEventListener('input', function (e) { setRate(+e.target.value, false); });
  document.querySelectorAll('[data-rate]').forEach(function (b) { b.addEventListener('click', function () { setRate(+b.getAttribute('data-rate'), false); }); });

  $('copy').addEventListener('click', function () {
    var a = state.a; if (!a) return;
    var lines = [state.title + (a.rate !== 1 ? ' (' + a.rate.toFixed(2) + 'x)' : ''), 'Composite ' + f1(a.composite) + '★ (rough)'];
    a.skills.forEach(function (k) { lines.push(k.name + ': ' + f1(k.rating) + '★ (peak ' + f1(k.peak) + ')'); });
    lines.push('Notes ' + a.stats.total + ', LN ' + Math.round(a.stats.lnPct * 100) + '%, avg ' + f1(a.stats.avgNps) + ' notes/s, peak ' + a.stats.peakNps);
    var txt = lines.join('\n'), btn = $('copy');
    function done(ok) {
      btn.textContent = ok ? 'Copied' : 'Copy failed';
      if (ok) btn.setAttribute('data-copied', 'true');
      setTimeout(function () { btn.textContent = 'Copy summary'; btn.removeAttribute('data-copied'); }, 1400);
    }
    try { navigator.clipboard.writeText(txt).then(function () { done(true); }, function () { done(false); }); } catch (err) { done(false); }
  });

  /* ---------------- boot ---------------- */
  function boot() {
    $('grad').style.background = 'linear-gradient(90deg,' + STOPS.map(function (s) { return heat(s[0]) + ' ' + (s[0] / 9 * 100) + '%'; }).join(',') + ')';
    $('legend').innerHTML = ['stream', 'js', 'hs', 'jack', 'cj', 'none'].map(function (k) { return '<span><i style="background:' + COLORS[k] + '"></i>' + CLS_NAMES[k] + '</span>'; }).join('');
    $('speedMode').value = state.speedMode;   // browsers can restore an old dropdown value on reload
    setRate(1, true);
    setEntries([{ name: 'demo.osu', text: makeDemoOsu() }], true);
  }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(schedule);
  boot();
  window.__mania = {
    state: state, loadFiles: loadFiles, setView: setView, colors: COLORS, setRadarExtras: setRadarExtras,
    onDraw: function (fn) { drawHooks.push(fn); }, onRun: function (fn) { runHooks.push(fn); },
    // plot geometry the overlays need; the timeline owns these numbers
    geom: function () { return { L: G.L, R: G.R, w: tl.clientWidth, compY: G.compY, compH: G.compH, cmax: state.cmax || 4, H: G.H, view: state.view, total: tEnd(), ovW: ov.clientWidth }; },
    setRate: setRate, choose: choose
  };
})();
