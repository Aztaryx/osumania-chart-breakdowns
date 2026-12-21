/* Turns key presses into judgements, the way the game would, from the chart and a parsed replay.
   Works in the browser (global ManiaJudge) and in node. */
(function (root) {
  'use strict';

  var GRADES = ['MAX', '300', '200', '100', '50', 'miss'];
  var PTS = { MAX: 1, '300': 1, '200': 2 / 3, '100': 1 / 3, '50': 1 / 6, miss: 0 };   // stable (ScoreV1) accuracy weights: MAX and 300 count the same
  var LAZER_PTS = { MAX: 1, '300': 300 / 305, '200': 200 / 305, '100': 100 / 305, '50': 50 / 305, miss: 0 };   // lazer: MAX is 305

  function accuracy(counts, mode) {
    var w = mode === 'lazer' ? LAZER_PTS : PTS, n = 0, pts = 0;
    GRADES.forEach(function (g) { n += counts[g]; pts += counts[g] * w[g]; });
    return n ? pts / n : 0;
  }
  var TAIL = 1.5;                                  // long-note releases get wider windows. Check against a real replay.

  // ScoreV1 windows in ms. HR shrinks them, EZ widens them. Check how your game version scales these with rate.
  function windows(od, mods, rate) {
    var s = ((mods & 16) ? 1 / 1.4 : (mods & 2) ? 1.4 : 1) * (rate || 1), d = 3 * od;
    // Stable ScoreV1 keeps the 16 ms MAX window fixed; the other windows scale with rate and HR/EZ.
    return { MAX: 16, '300': (64 - d) * s, '200': (97 - d) * s, '100': (127 - d) * s, '50': (151 - d) * s, miss: (188 - d) * s };
  }
  function grade(abs, W) {
    return abs <= W.MAX ? 'MAX' : abs <= W['300'] ? '300' : abs <= W['200'] ? '200' : abs <= W['100'] ? '100' : abs <= W['50'] ? '50' : 'miss';
  }

  // notes: [{t, e}] for one column, sorted. e = long note end, or -1 for a tap.
  // downs, ups: sorted press and release times for that column.
  function judgeColumn(notes, downs, ups, W, partial, lastTime) {
    var out = notes.map(function () { return { err: null, g: null, tailErr: null, tailG: null }; });
    var ni = 0, ui = 0;
    for (var d = 0; d < downs.length; d++) {
      var p = downs[d];
      for (;;) {                                   // anything whose miss window already closed is a miss
        while (ni < notes.length && out[ni].g !== null) ni++;
        if (ni < notes.length && notes[ni].t + W.miss < p) { out[ni].g = 'miss'; ni++; } else break;
      }
      if (ni >= notes.length) break;
      var k = ni, err = p - notes[k].t;
      if (err < -W.miss) continue;                 // far too early: a stray tap that hits nothing
      var o = out[k]; o.err = err; o.g = grade(Math.abs(err), W); ni++;
      if (notes[k].e > 0) {                        // long note: find where this hold ended
        if (o.g === 'miss') { if (!partial || notes[k].e <= lastTime + W.miss * TAIL) o.tailG = 'miss'; continue; }
        while (ui < ups.length && ups[ui] <= p) ui++;
        if (ui >= ups.length) { if (!partial || notes[k].e <= lastTime + W.miss * TAIL) o.tailG = 'miss'; continue; }
        o.tailErr = ups[ui] - notes[k].e;
        o.tailG = Math.abs(o.tailErr) > W.miss * TAIL ? 'miss' : grade(Math.abs(o.tailErr) / TAIL, W);
      }
    }
    out.forEach(function (o, j) {
      var note = notes[j];
      if (o.g === null && (!partial || note.t <= lastTime + W.miss)) o.g = 'miss';
      if (note.e > 0 && o.tailG === null && o.g !== null && (!partial || note.e <= lastTime + W.miss * TAIL)) o.tailG = 'miss';
      if (o.g === null || (partial && note.e > 0 && o.tailG === null)) { o.final = null; o.pts = 0; return; }
      // A stable long note scores as its worse judged end. A partial replay can end before its tail.
      var worst = o.g;
      if (o.tailG && GRADES.indexOf(o.tailG) > GRADES.indexOf(worst)) worst = o.tailG;
      o.final = worst; o.pts = PTS[worst];
    });
    return out;
  }


  // ---- osu!lazer judging (replay game version >= 30000000) ----
  // Head and tail are judged as separate objects and the tail uses windows 1.5x wider. A hold let go too early can be
  // picked up again, for MEH at best; if it is not, the tail is a miss. Checked against two real lazer replays:
  // within 5 of 6132 and 2 of 1445 judgements.
  function difficultyRange(od, min, mid, max) {
    if (od > 5) return mid + (max - mid) * (od - 5) / 5;
    if (od < 5) return mid - (mid - min) * (5 - od) / 5;
    return mid;
  }
  function lazerWindow(value, scale) { return Math.floor(value * scale) + 0.5; }
  function lazerWindows(od, mods, rate) {
    var difficulty = (mods & 16) ? 1.4 : (mods & 2) ? 1 / 1.4 : 1;
    var scale = (rate || 1) / difficulty;
    // Mirrors the current default (non-Classic) ManiaHitWindows ranges and rounding.
    return {
      MAX: lazerWindow(difficultyRange(od, 22.4, 19.4, 13.9), scale),
      '300': lazerWindow(difficultyRange(od, 64, 49, 34), scale),
      '200': lazerWindow(difficultyRange(od, 97, 82, 67), scale),
      '100': lazerWindow(difficultyRange(od, 127, 112, 97), scale),
      '50': lazerWindow(difficultyRange(od, 151, 136, 121), scale),
      miss: lazerWindow(difficultyRange(od, 188, 173, 158), scale)
    };
  }
  function lgrade(abs, W) {
    abs = Math.round(abs);                                              // lazer rounds the hit error before comparing
    return abs <= W.MAX ? 'MAX' : abs <= W['300'] ? '300' : abs <= W['200'] ? '200' : abs <= W['100'] ? '100' : abs <= W['50'] ? '50' : 'miss';
  }
  // Presses and releases are replayed in time order, because a lazer long note can be let go and picked up again.
  function judgeColumnLazer(notes, downs, ups, W, partial, lastTime) {
    var out = notes.map(function () { return { err: null, g: null, tailErr: null, tailG: null }; });
    var broken = [], first = 0, held = -1;
    var events = downs.map(function (t) { return { t: t, down: 1 }; }).concat(ups.map(function (t) { return { t: t, down: 0 }; }))
      .sort(function (x, y) { return x.t - y.t || x.down - y.down; });
    function done(i) { return out[i].g !== null && (notes[i].e <= 0 || out[i].tailG !== null); }
    function expire(now) {                          // unjudged objects are missed once past the MEH window
      for (var i = first; i < notes.length && notes[i].t < now; i++) {
        if (out[i].g === null && notes[i].t + W['50'] < now) out[i].g = 'miss';
        if (notes[i].e > 0 && out[i].tailG === null && notes[i].e + W['50'] * TAIL < now) out[i].tailG = 'miss';
      }
      while (first < notes.length && done(first)) first++;
    }
    events.forEach(function (v) {
      var p = v.t, i, o;
      expire(p);
      if (v.down) {
        for (i = first; i < notes.length; i++) {
          if (done(i)) continue;
          o = out[i];
          if (p - notes[i].t < -W.miss) break;      // far too early: a stray tap that hits nothing
          if (o.g === null) {
            o.err = p - notes[i].t; o.g = lgrade(Math.abs(o.err), W);
            if (notes[i].e > 0) held = i;
          } else if (broken[i]) held = i;           // picking a dropped hold back up
          else continue;
          break;
        }
      } else if (held >= 0) {
        i = held; o = out[i]; held = -1;
        if (o.tailG !== null) return;
        var off = p - notes[i].e, g = Math.abs(off) > W.miss * TAIL ? null : lgrade(Math.abs(off) / TAIL, W);
        if (g === null && off > 0) return;
        if (g === null || g === 'miss') broken[i] = true;
        if (g !== null) {                           // a dropped or missed head caps the tail at MEH
          o.tailErr = off;
          o.tailG = g !== 'miss' && (broken[i] || o.g === 'miss') && GRADES.indexOf(g) < GRADES.indexOf('50') ? '50' : g;
        }
      }
    });
    out.forEach(function (o, j) {
      var note = notes[j];
      if (o.g === null && (!partial || note.t <= lastTime + W.miss)) o.g = 'miss';
      if (note.e > 0 && o.tailG === null && o.g !== null && (!partial || note.e <= lastTime + W.miss * TAIL)) o.tailG = 'miss';
      o.headPts = o.g ? LAZER_PTS[o.g] : 0; o.tailPts = o.tailG ? LAZER_PTS[o.tailG] : 0;
      o.judgements = (o.g ? 1 : 0) + (o.tailG ? 1 : 0); o.pts = o.headPts + o.tailPts; o.lazer = true;
      o.final = !o.g ? null : o.tailG && GRADES.indexOf(o.tailG) > GRADES.indexOf(o.g) ? o.tailG : o.g;
    });
    return out;
  }

  // a = ManiaEngine.analyze(...), rep = await ManiaReplay.loadReplay(...)
  // opts.mode: 'lazer' or 'stable'. Default follows the replay: game version >= 30000000 is lazer.
  function judgeReplay(a, rep, opts) {
    var h = rep.header, mirror = !!(h.mods & (1 << 30));
    var mode = (opts && opts.mode) || (h.isLazer ? 'lazer' : 'stable'), lz = mode === 'lazer';
    var W = lz ? lazerWindows(a.info.od, h.mods, h.rate) : windows(a.info.od, h.mods, h.rate);
    var expected = a.notes.length + (lz ? a.notes.filter(function (n) { return n.ln; }).length : 0);
    var stored = h.nMax + h.n300 + h.n200 + h.n100 + h.n50 + h.nMiss;
    var lastTime = typeof rep.duration === 'number' ? rep.duration : Infinity, chartEnd = 0;
    a.notes.forEach(function (n) { chartEnd = Math.max(chartEnd, n.to || 0, n.ln ? n.e * a.rate : 0); });
    var cutOff = lastTime < chartEnd - Math.max(W.miss * TAIL, 500);
    var partial = !!(opts && opts.partial) || (rep.partial === true) || stored < expected || cutOff;
    var cols = [[], [], [], []];
    a.notes.forEach(function (n, i) {              // chart times, not scaled by rate: replays are recorded in song time
      cols[mirror ? 3 - n.col : n.col].push({ i: i, t: n.to, e: n.ln ? Math.round(n.e * a.rate) : -1 });
    });
    var per = new Array(a.notes.length), counts = {}, pts = 0, judgements = 0;
    GRADES.forEach(function (g) { counts[g] = 0; });
    for (var c = 0; c < 4; c++) {
      var res = (lz ? judgeColumnLazer : judgeColumn)(cols[c], rep.down[c], rep.up[c], W, partial, lastTime);
      res.forEach(function (o, j) {
        per[cols[c][j].i] = o; pts += o.pts;
        if (lz) { if (o.g) { counts[o.g]++; judgements++; } if (o.tailG) { counts[o.tailG]++; judgements++; } }
        else if (o.final) { counts[o.final]++; judgements++; }
      });
    }
    return { per: per, counts: counts, acc: judgements ? pts / judgements : 0, windows: W, mode: mode, judgements: judgements, partial: partial };
  }

  // how far our judging is from the counts stored in the replay. Small gaps are normal, big ones mean a wrong assumption.
  function reconcile(counts, h) {
    var want = { MAX: h.nMax, '300': h.n300, '200': h.n200, '100': h.n100, '50': h.n50, miss: h.nMiss };
    var total = 0, off = 0;
    GRADES.forEach(function (g) { total += want[g]; off += Math.abs(want[g] - counts[g]); });
    return { want: want, got: counts, offBy: off / 2, pct: total ? off / 2 / total : 0 };
  }

  // roll the per-note results up into the engine's 250 ms bins so they line up with the strain series
  function binOutcomes(a, per) {
    var n = new Float32Array(a.nb), pts = new Float32Array(a.nb);
    a.notes.forEach(function (note, i) {
      var b = Math.min(a.nb - 1, Math.floor(note.t / a.binMs)), o = per[i];
      if (o.lazer) {                               // lazer: head and tail are separate judgements, each in its own bin
        if (o.g) { n[b]++; pts[b] += o.headPts; }
        if (o.tailG) { var tb = Math.min(a.nb - 1, Math.floor(note.e / a.binMs)); n[tb]++; pts[tb] += o.tailPts; }
      } else if (o.final) { n[b]++; pts[b] += o.pts; }
    });
    return { n: n, pts: pts };
  }

  var api = { windows: windows, lazerWindows: lazerWindows, judgeColumnLazer: judgeColumnLazer, judgeColumn: judgeColumn, accuracy: accuracy, LAZER_PTS: LAZER_PTS, judgeReplay: judgeReplay, reconcile: reconcile, binOutcomes: binOutcomes, GRADES: GRADES, PTS: PTS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ManiaJudge = api;
})(typeof self !== 'undefined' ? self : this);
