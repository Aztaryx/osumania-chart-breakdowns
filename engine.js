/* osu!mania 4K chart analysis engine. Pure functions, no DOM.
   Works in the browser (global ManiaEngine) and in node (module.exports). */
(function (root) {
  'use strict';

  var BIN = 250;          // ms per series bin
  var GAP = 450;          // ms: rows further apart than this are not one pattern
  var SNAPS = [1, 2, 3, 4, 6, 8, 12, 16];
  var SNAP_LABELS = ['1/1', '1/2', '1/3', '1/4', '1/6', '1/8', '1/12', '1/16', 'other'];

  // order matters: similar skills sit next to each other on the radar
  var SKILLS = [
    { id: 'stream',  name: 'Stream',     how: 'Single notes that never repeat a column, scored on local notes per second.' },
    { id: 'js',      name: 'Jumpstream', how: 'Singles mixed with two-note jumps, no repeated columns.' },
    { id: 'hs',      name: 'Handstream', how: 'Three- and four-note chords mixed with other rows, no repeated columns.' },
    { id: 'cj',      name: 'Chordjack',  how: 'Chords that reuse the same columns on the next row.' },
    { id: 'jack',    name: 'Jack',       how: 'Single notes repeated on one column. Longer runs score higher.' },
    { id: 'stamina', name: 'Stamina',    how: 'Highest notes per second held over a window of about 10 seconds.' },
    { id: 'ln',      name: 'Long notes', how: 'Pressing other notes while long notes are held. More held columns score higher.' },
    { id: 'rel',     name: 'Release',    how: 'How densely long notes end, and how close each release is to another press or release.' },
    { id: 'sv',      name: 'SV',         how: 'Scroll speed multiplier changes near notes: size of the swing and how often it changes.' },
    { id: 'rhythm',  name: 'Rhythm',     how: 'Uneven gaps between rows and notes that sit off the beat grid.' }
  ];
  var CLASS_IDS = ['stream', 'js', 'hs', 'jack', 'cj'];
  var CLASS_PARAMS = {
    stream: { ref: 12, p: 1.2 },
    js:     { ref: 16, p: 1.2 },
    hs:     { ref: 22, p: 1.2 },
    jack:   { ref: 9,  p: 1.35 },
    cj:     { ref: 13, p: 1.25 }
  };
  var TAU = { stream: 1500, js: 1500, hs: 1500, jack: 1500, cj: 1500, ln: 2000, rel: 2500, rhythm: 2000, sv: 2500 };
  var STAMINA_TAU = 10000;
  var REL_REF = 10; // releases/s baseline (matches the stream/stamina NPS scale instead of 4)

  function pop(m) { return (m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1) + ((m >> 3) & 1); }
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function upper(arr, x) { // first index with arr[i] > x
    var lo = 0, hi = arr.length;
    while (lo < hi) { var m = (lo + hi) >> 1; if (arr[m] <= x) lo = m + 1; else hi = m; }
    return lo;
  }

  /* ---------------- parsing ---------------- */
  function parseOsu(text) {
    text = text.replace(/^\uFEFF/, '');
    var lines = text.split(/\r?\n/);
    var sec = '';
    var o = { general: {}, meta: {}, diff: {}, timing: [], objs: [] };
    for (var li = 0; li < lines.length; li++) {
      var line = lines[li].trim();
      if (!line || line.indexOf('//') === 0) continue;
      if (line.charAt(0) === '[') { sec = line.slice(1, line.indexOf(']')); continue; }
      if (sec === 'General' || sec === 'Metadata' || sec === 'Difficulty') {
        var k = line.indexOf(':'); if (k < 0) continue;
        var key = line.slice(0, k).trim(), val = line.slice(k + 1).trim();
        (sec === 'General' ? o.general : sec === 'Metadata' ? o.meta : o.diff)[key] = val;
      } else if (sec === 'TimingPoints') {
        var p = line.split(',');
        if (p.length < 2) continue;
        var bl = +p[1];
        o.timing.push({ t: +p[0], bl: bl, unin: p.length > 6 ? p[6].trim() === '1' : bl > 0, i: o.timing.length });
      } else if (sec === 'HitObjects') {
        var h = line.split(',');
        if (h.length < 5) continue;
        var type = +h[3], end = -1;
        if (type & 128) end = parseInt(h[5], 10);
        o.objs.push({ x: +h[0], t: +h[2], type: type, end: end });
      }
    }
    return o;
  }

  function chartInfo(parsed) {
    var mode = +(parsed.general.Mode || 0);
    var keys = Math.round(+(parsed.diff.CircleSize || 0));
    return {
      mode: mode, keys: keys,
      ok: mode === 3 && keys === 4,
      title: parsed.meta.TitleUnicode || parsed.meta.Title || 'Untitled',
      artist: parsed.meta.ArtistUnicode || parsed.meta.Artist || 'Unknown',
      version: parsed.meta.Version || '',
      creator: parsed.meta.Creator || '',
      od: +(parsed.diff.OverallDifficulty || 0),
      hp: +(parsed.diff.HPDrainRate || 0),
      totalObjects: parsed.objs.length
    };
  }

  /* ---------------- generic helpers ---------------- */
  // time-weighted moving average of per-row difficulty, sampled every BIN ms
  function ema(ev, tau, cap, nb) {
    var out = new Float32Array(nb), y = 0, tl = 0, k = 0;
    for (var b = 0; b < nb; b++) {
      var tb = (b + 1) * BIN;
      while (k < ev.length && ev[k].t <= tb) {
        var e = ev[k], gap = Math.max(0, e.t - tl);
        y = y * Math.exp(-gap / tau) + e.d * (1 - Math.exp(-Math.min(gap, cap) / tau));
        tl = e.t; k++;
      }
      out[b] = y * Math.exp(-(tb - tl) / tau);
    }
    return out;
  }

  // sustained rating: weighted mean of the hardest bins, weights 0.96^rank over the whole map
  function sustained(series) {
    var s = Array.prototype.slice.call(series).sort(function (a, b) { return b - a; });
    var num = 0, den = 0, w = 1;
    for (var i = 0; i < s.length; i++) { num += w * s[i]; den += w; w *= 0.96; }
    return den ? num / den : 0;
  }
  function pnorm(vals, p) {
    var s = 0; for (var i = 0; i < vals.length; i++) s += Math.pow(Math.max(0, vals[i]), p);
    return Math.pow(s, 1 / p);
  }
  function fmtTime(ms) {
    var s = Math.max(0, ms) / 1000, m = Math.floor(s / 60), r = s - m * 60;
    return m + ':' + (r < 10 ? '0' : '') + r.toFixed(1);
  }

  /* ---------------- main analysis ---------------- */
  // options.speedMode: 'bpm*sv' (default) includes BPM changes; 'sv' keeps legacy SV-only behavior.
  function analyze(parsed, rate, options) {
    rate = rate || 1;
    options = options || {};
    var speedMode = options.speedMode === 'sv' ? 'sv' : 'bpm*sv';
    var info = chartInfo(parsed);
    if (info.mode !== 3) throw new Error('This difficulty is not osu!mania.');
    if (info.keys !== 4) throw new Error('This is a ' + info.keys + 'K chart. Only 4K is supported for now.');

    /* timing */
    var tps = parsed.timing.slice().sort(function (a, b) { return a.t - b.t || a.i - b.i; });
    var reds = [], svRaw = [], sv = 1;
    tps.forEach(function (p) {
      if (p.unin && p.bl > 0) reds.push({ to: p.t, bl: p.bl });
    });
    if (!reds.length) reds.push({ to: 0, bl: 500 });

    // Pick the beat length that occupies the most chart time. The final red line
    // runs through the last object (including an LN tail), not just to itself.
    var chartEndOriginal = 0;
    parsed.objs.forEach(function (o) {
      var end = (o.type & 128) && isFinite(+o.end) ? +o.end : +o.t;
      if (end > chartEndOriginal) chartEndOriginal = end;
    });
    var bpmDurOriginal = {};
    reds.forEach(function (red, ix) {
      var end = ix + 1 < reds.length ? reds[ix + 1].to : Math.max(chartEndOriginal, red.to);
      var key = String(red.bl);
      bpmDurOriginal[key] = (bpmDurOriginal[key] || 0) + Math.max(0, end - red.to);
    });
    var mainBl = +Object.keys(bpmDurOriginal).sort(function (a, b) { return bpmDurOriginal[b] - bpmDurOriginal[a]; })[0];
    if (!(mainBl > 0)) mainBl = reds[0].bl;

    var curBl = reds[0].bl;
    tps.forEach(function (p) {
      if (p.unin && p.bl > 0) { curBl = p.bl; sv = 1; }
      else if (!p.unin && p.bl < 0) { sv = clamp(-100 / p.bl, 0.1, 10); }
      else return;
      var speed = clamp(sv * (speedMode === 'bpm*sv' ? mainBl / curBl : 1), 0.1, 10);
      if (svRaw.length && svRaw[svRaw.length - 1].to === p.t) svRaw[svRaw.length - 1].sv = speed;
      else svRaw.push({ to: p.t, sv: speed });
    });
    var svs = [];
    svRaw.forEach(function (e) { if (!svs.length || Math.abs(Math.log2(e.sv / svs[svs.length - 1].sv)) > 0.001) svs.push({ t: e.to / rate, to: e.to, sv: e.sv }); });
    var svT = svs.map(function (e) { return e.t; }), svL = svs.map(function (e) { return Math.log2(e.sv); });
    function svLogAt(t) { var i = upper(svT, t) - 1; return i < 0 ? 0 : svL[i]; }

    /* notes */
    var notes = [];
    parsed.objs.forEach(function (o) {
      var col = clamp(Math.floor(o.x * 4 / 512), 0, 3);
      var isLn = (o.type & 128) && o.end > o.t;
      notes.push({ to: o.t, t: o.t / rate, col: col, e: isLn ? o.end / rate : -1, ln: !!isLn });
    });
    notes.sort(function (a, b) { return a.to - b.to || a.col - b.col; });
    notes = notes.filter(function (n, i) { return i === 0 || n.to !== notes[i - 1].to || n.col !== notes[i - 1].col; });
    if (notes.length < 20) throw new Error('Too few notes to analyze (' + notes.length + ').');

    /* rows (chords) */
    var rows = [];
    notes.forEach(function (n, idx) {
      n.id = idx;
      var last = rows[rows.length - 1];
      if (last && n.to - last.to <= 4 && !(last.mask & (1 << n.col))) {
        last.mask |= 1 << n.col; last.n++; if (n.ln) last.lnMask |= 1 << n.col; last.notes.push(n);
      } else rows.push({ t: n.t, to: n.to, mask: 1 << n.col, n: 1, lnMask: n.ln ? 1 << n.col : 0, notes: [n] });
    });
    var N = rows.length;

    var lnEnd = [-1, -1, -1, -1];
    rows.forEach(function (r) {
      var h = 0;
      for (var c = 0; c < 4; c++) if (lnEnd[c] > r.t + 1) h |= 1 << c;
      r.held = h;
      r.notes.forEach(function (n) { if (n.ln) lnEnd[n.col] = n.e; });
    });

    var run = [0, 0, 0, 0];
    rows.forEach(function (r, i) {
      var p = rows[i - 1];
      r.dt = p ? r.t - p.t : Infinity;
      var near = p && r.dt <= GAP;
      r.l = near ? pop(r.mask & p.mask) : 0;
      var mr = 0;
      for (var c = 0; c < 4; c++) {
        if ((r.mask >> c) & 1) { run[c] = (near && ((p.mask >> c) & 1)) ? run[c] + 1 : 1; if (run[c] > mr) mr = run[c]; }
        else run[c] = 0;
      }
      r.run = mr;
    });

    /* snap grid (uses original, unscaled times) */
    var redTo = reds.map(function (x) { return x.to; });
    var snapCount = {}; SNAP_LABELS.forEach(function (l) { snapCount[l] = 0; });
    rows.forEach(function (r) {
      var ri = Math.max(0, upper(redTo, r.to + 1) - 1), red = reds[ri];
      var d = r.to - red.to, lab = 'other';
      for (var s = 0; s < SNAPS.length; s++) {
        var step = red.bl / SNAPS[s], kk = Math.round(d / step);
        if (Math.abs(d - kk * step) <= 5) { lab = '1/' + SNAPS[s]; break; }
      }
      r.snap = lab; snapCount[lab]++;
    });

    /* per-row difficulty events */
    var ev = { stream: [], js: [], hs: [], jack: [], cj: [], ln: [], rhythm: [], sv: [] };
    var evHand = { L: [], R: [] }, evCol = [[], [], [], []];
    var clsNotes = { stream: 0, js: 0, hs: 0, jack: 0, cj: 0, none: 0 };
    for (var i = 0; i < N; i++) {
      var r = rows[i];
      var lo = i; while (lo > 0 && i - lo < 3 && rows[lo].t - rows[lo - 1].t <= GAP) lo--;
      var hi = i; while (hi < N - 1 && hi - i < 3 && rows[hi + 1].t - rows[hi].t <= GAP) hi++;
      var W = hi - lo + 1, c1 = 0, c2 = 0, c3 = 0, j1 = 0, jc = 0, nin = 0, off = 0, kc = 0, kn = 0;
      for (var j = lo; j <= hi; j++) {
        var rj = rows[j];
        if (rj.n === 1) c1++; else if (rj.n === 2) c2++; else c3++;
        if (rj.snap === 'other') off++;
        if (j > lo) {
          nin += rj.n;
          if (rj.l >= 1) { if (rj.n === 1) j1++; else jc++; }
          if (j > lo + 1) {
            var ratio = rj.dt / rows[j - 1].dt;
            kn++; if (Math.abs(Math.log2(ratio)) > 0.15) kc++;
          }
        }
      }
      var span = W >= 2 ? Math.max(30, rows[hi].t - rows[lo].t) : 0;
      var nps = W >= 2 ? Math.min(40, nin / span * 1000) : 0;
      var cls = 'none';
      if (W >= 3) {
        var jl = j1 + jc;
        if (jl >= Math.max(2, Math.ceil(0.35 * (W - 1)))) cls = jc >= j1 ? 'cj' : 'jack';
        else if (c3 >= 2) cls = 'hs';
        else if (c2 + c3 >= 2) cls = 'js';
        else cls = 'stream';
      }
      r.cls = cls; r.nps = nps; clsNotes[cls] += r.n;
      r.notes.forEach(function (n) { n.cls = cls; });

      var rowD = 0;
      CLASS_IDS.forEach(function (id) {
        var d = 0;
        if (id === cls && nps >= 2) {
          var cp = CLASS_PARAMS[id];
          var ref = options.classRefs && options.classRefs[id] > 0 ? options.classRefs[id] : cp.ref;
          d = 4 * Math.pow(nps / ref, cp.p);
          if (id === 'jack' || id === 'cj') d *= 1 + 0.04 * Math.min(12, Math.max(0, r.run - 1));
        }
        ev[id].push({ t: r.t, d: d });
        if (d > rowD) rowD = d;
      });

      // Diagnostic views only: split the row's existing difficulty by the
      // share of notes assigned to each hand/column. Never add these to composite.
      var leftCount = pop(r.mask & 3), rightCount = pop((r.mask >> 2) & 3);
      evHand.L.push({ t: r.t, d: rowD * leftCount / r.n });
      evHand.R.push({ t: r.t, d: rowD * rightCount / r.n });
      for (var col = 0; col < 4; col++) {
        evCol[col].push({ t: r.t, d: (r.mask & (1 << col)) ? rowD / r.n : 0 });
      }

      var dln = 0;
      if (r.held) {
        var h = pop(r.held);
        dln = 4 * Math.pow((Math.max(nps, 2) * (1 + 0.35 * h)) / 14, 1.15);
      }
      ev.ln.push({ t: r.t, d: dln });

      var drh = 0;
      if (W >= 3 && kn > 0) {
        var kfrac = kc / kn, offFrac = off / W, rwin = (W - 1) / span * 1000;
        drh = 5 * Math.pow(Math.max(rwin, 2) / 10, 0.9) * Math.min(1.5, kfrac + 0.5 * offFrac);
      }
      ev.rhythm.push({ t: r.t, d: drh });

      var dsv = 0;
      if (svs.length) {
        var t0 = r.t - 1500, t1 = r.t + 1500;
        var base = svLogAt(t0), mn = base, mx = base, cnt = 0, prev = base;
        for (var q = upper(svT, t0); q < svT.length && svT[q] <= t1; q++) {
          if (Math.abs(svL[q] - prev) > 0.04) cnt++;
          prev = svL[q]; if (svL[q] < mn) mn = svL[q]; if (svL[q] > mx) mx = svL[q];
        }
        var M = mx - mn;
        if (M >= 0.05 && cnt >= 1) dsv = 2.5 * Math.pow(Math.max(nps, 2) / 10, 0.8) * Math.min(2, M) * Math.min(1.5, 0.5 + cnt / 6);
      }
      ev.sv.push({ t: r.t, d: dsv });
    }

    /* release events */
    var all = [];
    notes.forEach(function (n) { all.push({ t: n.t, id: n.id }); if (n.ln) all.push({ t: n.e, id: n.id, rel: true, len: n.e - n.t }); });
    all.sort(function (a, b) { return a.t - b.t; });
    var relT = all.filter(function (a) { return a.rel; }).map(function (a) { return a.t; });
    ev.rel = [];
    for (var k = 0; k < all.length; k++) {
      var a = all[k]; if (!a.rel) continue;
      var g = Infinity, jj;
      for (jj = k - 1; jj >= 0; jj--) { if (all[jj].id !== a.id) { g = Math.min(g, a.t - all[jj].t); break; } }
      for (jj = k + 1; jj < all.length; jj++) { if (all[jj].id !== a.id) { g = Math.min(g, all[jj].t - a.t); break; } }
      var rn = upper(relT, a.t + 1000) - upper(relT, a.t - 1001);
      var prox = g <= 15 ? 0.8 : g <= 120 ? 1.4 : 1.0;
      var shortLn = a.len < 120 ? 1.15 : 1;
      ev.rel.push({ t: a.t, d: 4 * Math.pow(Math.max(rn / 2, 0.5) / REL_REF, 1.15) * prox * shortLn });
    }

    /* series */
    var lastT = rows[N - 1].t;
    notes.forEach(function (n) { if (n.e > lastT) lastT = n.e; });
    var firstT = rows[0].t;
    var nb = Math.ceil((lastT + 1000) / BIN);
    var series = {};
    CLASS_IDS.concat(['ln', 'rel', 'rhythm', 'sv']).forEach(function (id) {
      series[id] = ema(ev[id], TAU[id], id === 'rel' ? 1500 : GAP, nb);
    });
    series.handL = ema(evHand.L, 1500, GAP, nb);
    series.handR = ema(evHand.R, 1500, GAP, nb);
    for (var colSeries = 0; colSeries < 4; colSeries++) {
      series['col' + (colSeries + 1)] = ema(evCol[colSeries], 1500, GAP, nb);
    }
    var st = new Float32Array(nb), yq = 0, tl = 0, ki = 0;
    for (var b = 0; b < nb; b++) {
      var tb = (b + 1) * BIN;
      while (ki < N && rows[ki].t <= tb) { yq = yq * Math.exp(-(rows[ki].t - tl) / STAMINA_TAU) + rows[ki].n / (STAMINA_TAU / 1000); tl = rows[ki].t; ki++; }
      var yv = yq * Math.exp(-(tb - tl) / STAMINA_TAU);
      st[b] = 4 * Math.pow(yv / 14, 1.1);
    }
    series.stamina = st;

    var nps = new Float32Array(nb);
    var nt = notes.map(function (n) { return n.t; });
    for (b = 0; b < nb; b++) { var c = (b + 0.5) * BIN; nps[b] = upper(nt, c + 500) - upper(nt, c - 500 - 1e-9); }

    var comp = new Float32Array(nb);
    for (b = 0; b < nb; b++) { var vs = SKILLS.map(function (s) { return series[s.id][b] * (s.id === 'stamina' ? 0.85 : 1); }); comp[b] = pnorm(vs, 6); }

    /* skill summary */
    var bStart = Math.floor(firstT / BIN), bEnd = Math.min(nb, Math.ceil(lastT / BIN)), activeBins = Math.max(1, bEnd - bStart);
    var skills = SKILLS.map(function (s) {
      var arr = series[s.id], pk = 0, pkAt = 0, act = 0;
      for (var q = 0; q < nb; q++) { if (arr[q] > pk) { pk = arr[q]; pkAt = q; } if (q >= bStart && q < bEnd && arr[q] >= 1) act++; }
      return { id: s.id, name: s.name, how: s.how, rating: sustained(arr), peak: pk, peakAt: (pkAt + 0.5) * BIN, activeSec: act * BIN / 1000, activePct: act / activeBins };
    });
    var composite = pnorm(skills.map(function (s) { return s.rating * (s.id === 'stamina' ? 0.85 : 1); }), 6);

    /* hardest sections: 8 s windows */
    var WB = 32, sections = [], cand = [];
    for (b = 0; b + WB <= nb; b += 4) {
      var m = 0; for (var q2 = b; q2 < b + WB; q2++) m += comp[q2];
      cand.push({ b: b, mean: m / WB });
    }
    cand.sort(function (x, y) { return y.mean - x.mean; });
    cand.forEach(function (cd) {
      if (sections.length >= 5) return;
      if (sections.some(function (s) { return Math.abs(s.b - cd.b) < WB; })) return;
      var best = null, bestV = -1, ms = {};
      SKILLS.forEach(function (s) {
        var m2 = 0; for (var q3 = cd.b; q3 < cd.b + WB; q3++) m2 += series[s.id][q3];
        m2 /= WB; ms[s.id] = m2;
        if (s.id !== 'stamina' && m2 > bestV) { bestV = m2; best = s; }
      });
      var cnt2 = upper(nt, (cd.b + WB) * BIN) - upper(nt, cd.b * BIN - 1e-9);
      sections.push({ b: cd.b, t0: cd.b * BIN, t1: (cd.b + WB) * BIN, mean: cd.mean, dominant: best.name, dominantId: best.id, dominantVal: bestV, nps: cnt2 / (WB * BIN / 1000), skills: ms });
    });
    sections.sort(function (x, y) { return y.mean - x.mean; });

    /* stats */
    var tapCount = notes.filter(function (n) { return !n.ln; }).length, lnCount = notes.length - tapCount;
    var colCounts = [0, 0, 0, 0], colLn = [0, 0, 0, 0];
    notes.forEach(function (n) { colCounts[n.col]++; if (n.ln) colLn[n.col]++; });
    var chord = [0, 0, 0, 0];
    rows.forEach(function (r) { chord[r.n - 1]++; });
    var breaks = 0, bks = [];
    var prevEnd = rows[0].t;
    rows.forEach(function (r, ix) {
      if (ix === 0) return;
      var gap = r.t - prevEnd;
      if (gap > 5000) { breaks += gap; bks.push([prevEnd, r.t]); }
      prevEnd = Math.max(prevEnd, r.t); rows[ix].notes.forEach(function (n) { if (n.e > prevEnd) prevEnd = n.e; });
    });
    var drain = Math.max(1000, lastT - firstT - breaks);
    var npsArr = Array.prototype.slice.call(nps, bStart, bEnd).sort(function (x, y) { return x - y; });
    var p95 = npsArr.length ? npsArr[Math.floor(npsArr.length * 0.95)] : 0;
    var peakNps = npsArr.length ? npsArr[npsArr.length - 1] : 0;
    var hist = []; for (q = 0; q < 8; q++) hist.push(0);
    for (q = bStart; q < bEnd; q++) hist[Math.min(7, Math.floor(nps[q] / 4))] += BIN / 1000;
    var minDt = Infinity, minJack = Infinity, maxRun = 0, denseRun = 0, denseBest = { rows: 0, ms: 0 }, curRows = 0, curStart = 0;
    rows.forEach(function (r, ix) {
      if (r.dt >= 15 && r.dt < minDt) minDt = r.dt;
      if (r.l >= 1 && r.dt >= 15 && r.dt < minJack) minJack = r.dt;
      if (r.run > maxRun) maxRun = r.run;
      if (r.dt <= 150) { if (curRows === 0) curStart = rows[ix - 1].t; curRows++; if (curRows > denseBest.rows) denseBest = { rows: curRows, ms: r.t - curStart }; }
      else curRows = 0;
    });
    var bpmList = reds.map(function (x, ix) {
      var end = ix + 1 < reds.length ? reds[ix + 1].to : Math.max(lastT * rate, x.to);
      return { to: x.to, t: x.to / rate, bpm: 60000 / x.bl * rate, dur: Math.max(0, end - x.to) };
    });
    var bpmDur = {};
    bpmList.forEach(function (x) { var key = x.bpm.toFixed(1); bpmDur[key] = (bpmDur[key] || 0) + x.dur; });
    var mainBpm = Object.keys(bpmDur).sort(function (x, y) { return bpmDur[y] - bpmDur[x]; })[0];
    var bpms = bpmList.map(function (x) { return x.bpm; });

    var svMin = 1, svMax = 1;
    svs.forEach(function (e) { if (e.sv < svMin) svMin = e.sv; if (e.sv > svMax) svMax = e.sv; });
    var handLTotal = 0, handRTotal = 0;
    for (var handBin = bStart; handBin < bEnd; handBin++) {
      handLTotal += series.handL[handBin];
      handRTotal += series.handR[handBin];
    }
    var handTotal = handLTotal + handRTotal;

    // share of notes per pattern class
    var total = notes.length;
    var shares = {};
    Object.keys(clsNotes).forEach(function (k2) { shares[k2] = clsNotes[k2] / total; });

    // plain-language read
    var ranked = skills.filter(function (s) { return s.id !== 'stamina'; }).slice().sort(function (x, y) { return y.rating - x.rating; });
    var patt = CLASS_IDS.slice().sort(function (x, y) { return shares[y] - shares[x]; });
    var nameOf = {}; SKILLS.forEach(function (s) { nameOf[s.id] = s.name.toLowerCase(); });
    var read = [];
    read.push('Hardest skill is ' + ranked[0].name.toLowerCase() + ' at ' + ranked[0].rating.toFixed(1) + '★' + (ranked[1] && ranked[1].rating > ranked[0].rating * 0.75 ? ', with ' + ranked[1].name.toLowerCase() + ' close behind at ' + ranked[1].rating.toFixed(1) + '★' : '') + '.');
    if (shares[patt[0]] > 0.15) read.push(Math.round(shares[patt[0]] * 100) + '% of notes read as ' + nameOf[patt[0]] + (shares[patt[1]] > 0.15 ? ' and ' + Math.round(shares[patt[1]] * 100) + '% as ' + nameOf[patt[1]] : '') + '.');
    if (lnCount / total > 0.05) read.push('Long notes make up ' + Math.round(lnCount / total * 100) + '% of the chart.');
    if (sections[0]) read.push('The hardest 8 seconds start at ' + fmtTime(sections[0].t0) + ' (mostly ' + sections[0].dominant.toLowerCase() + ', about ' + sections[0].nps.toFixed(1) + ' notes/s).');
    if (svs.length > 3) read.push('Scroll speed changes ' + svs.length + ' times.');

    return {
      info: info, rate: rate, speedMode: speedMode, mainBeatLength: mainBl,
      notes: notes, rows: rows, reds: bpmList, svs: svs, binMs: BIN, nb: nb,
      series: series, nps: nps, comp: comp, skills: skills, composite: composite, sections: sections,
      firstT: firstT, lastT: lastT, read: read,
      stats: {
        total: total, taps: tapCount, lns: lnCount, lnPct: lnCount / total, rows: N, chord: chord,
        colCounts: colCounts, colLn: colLn, drain: drain, length: lastT - firstT, avgNps: total / (drain / 1000),
        peakNps: peakNps, p95Nps: p95, npsHist: hist, minDt: minDt, minJack: minJack, maxRun: maxRun, dense: denseBest,
        snapCount: snapCount, snapLabels: SNAP_LABELS, shares: shares, breaks: bks,
        mainBpm: +mainBpm, minBpm: Math.min.apply(null, bpms), maxBpm: Math.max.apply(null, bpms), bpmChanges: bpmList.length - 1,
        svChanges: Math.max(0, svs.length - 1), svMin: svMin, svMax: svMax,
        handBalance: { left: handTotal ? handLTotal / handTotal : 0.5, right: handTotal ? handRTotal / handTotal : 0.5 }
      }
    };
  }

  var api = { parseOsu: parseOsu, chartInfo: chartInfo, analyze: analyze, SKILLS: SKILLS, CLASS_IDS: CLASS_IDS, CLASS_PARAMS: CLASS_PARAMS, fmtTime: fmtTime, BIN: BIN };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ManiaEngine = api;
})(typeof self !== 'undefined' ? self : this);
