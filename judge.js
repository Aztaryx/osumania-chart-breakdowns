/* Turns key presses into judgements, the way the game would, from the chart and a parsed replay.
   Works in the browser (global ManiaJudge) and in node. */
(function (root) {
  'use strict';

  var GRADES = ['MAX', '300', '200', '100', '50', 'miss'];
  var PTS = { MAX: 1, '300': 1, '200': 2 / 3, '100': 1 / 3, '50': 1 / 6, miss: 0 };   // accuracy weights, same as the game
  var TAIL = 1.5;                                  // long-note releases get wider windows. Check against a real replay.

  // ScoreV1 windows in ms. HR shrinks them, EZ widens them. Check how your game version scales these with rate.
  function windows(od, mods) {
    var s = (mods & 16) ? 1 / 1.4 : (mods & 2) ? 1.4 : 1, d = 3 * od;
    return { MAX: 16, '300': (64 - d) * s, '200': (97 - d) * s, '100': (127 - d) * s, '50': (151 - d) * s, miss: (188 - d) * s };
  }
  function grade(abs, W) {
    return abs <= W.MAX ? 'MAX' : abs <= W['300'] ? '300' : abs <= W['200'] ? '200' : abs <= W['100'] ? '100' : abs <= W['50'] ? '50' : 'miss';
  }

  // notes: [{t, e}] for one column, sorted. e = long note end, or -1 for a tap.
  // downs, ups: sorted press and release times for that column.
  function judgeColumn(notes, downs, ups, W) {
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
        if (o.g === 'miss') { o.tailG = 'miss'; continue; }
        while (ui < ups.length && ups[ui] <= p) ui++;
        if (ui >= ups.length) { o.tailG = 'miss'; continue; }
        o.tailErr = ups[ui] - notes[k].e;
        o.tailG = Math.abs(o.tailErr) > W.miss * TAIL ? 'miss' : grade(Math.abs(o.tailErr) / TAIL, W);
      }
    }
    out.forEach(function (o, j) {
      if (o.g === null) o.g = 'miss';
      if (notes[j].e > 0 && o.tailG === null) o.tailG = 'miss';
      // a long note counts as the worse of its head and tail. Tune this until counts match the replay header.
      var worst = o.g;
      if (o.tailG && GRADES.indexOf(o.tailG) > GRADES.indexOf(worst)) worst = o.tailG;
      o.final = worst; o.pts = PTS[worst];
    });
    return out;
  }


  // ---- osu!lazer judging (replay game version >= 30000000) ----
  // Checked against a real lazer replay (OD 7.2, 431 long notes): head and tail are judged as separate objects,
  // the tail uses windows 1.5x wider, and releasing before the tail's MEH window (a hold break) gives MEH, not a miss.
  // That reproduced the replay's own counts to within 1 of 1445 judgements.
  function lazerWindows(od, mods) {
    var s = (mods & 16) ? 1 / 1.4 : (mods & 2) ? 1.4 : 1, d = 3 * od;   // HR/EZ scaling is carried over from stable, not checked on lazer
    var perfect = od <= 5 ? 22.4 - 0.6 * od : 24.9 - 1.1 * od;         // lazer's Perfect window follows OD
    return { MAX: perfect, '300': (64 - d) * s, '200': (97 - d) * s, '100': (127 - d) * s, '50': (151 - d) * s, miss: (188 - d) * s };
  }
  function lgrade(abs, W) {
    abs = Math.round(abs);                                              // lazer rounds the hit error before comparing
    return abs <= W.MAX ? 'MAX' : abs <= W['300'] ? '300' : abs <= W['200'] ? '200' : abs <= W['100'] ? '100' : abs <= W['50'] ? '50' : 'miss';
  }
  function judgeColumnLazer(notes, downs, ups, W) {
    var out = notes.map(function () { return { err: null, g: null, tailErr: null, tailG: null }; });
    var ni = 0, ui = 0;
    for (var d = 0; d < downs.length; d++) {
      var p = downs[d];
      for (;;) {
        while (ni < notes.length && out[ni].g !== null) ni++;
        if (ni < notes.length && notes[ni].t + W.miss < p) { out[ni].g = 'miss'; ni++; } else break;
      }
      if (ni >= notes.length) break;
      var k = ni, err = p - notes[k].t;
      if (err < -W.miss) continue;
      var o = out[k]; o.err = err; o.g = lgrade(Math.abs(err), W); ni++;
      if (notes[k].e > 0) {
        if (o.g === 'miss') { o.tailG = 'miss'; continue; }
        while (ui < ups.length && ups[ui] <= p) ui++;
        if (ui >= ups.length) { o.tailG = 'miss'; continue; }
        o.tailErr = ups[ui] - notes[k].e;
        if (o.tailErr < -W['50'] * TAIL) o.tailG = '50';               // let go in the body: hold break caps the tail at MEH
        else if (Math.abs(o.tailErr) > W.miss * TAIL) o.tailG = 'miss';
        else o.tailG = lgrade(Math.abs(o.tailErr) / TAIL, W);
      }
    }
    out.forEach(function (o, j) {
      if (o.g === null) o.g = 'miss';
      if (notes[j].e > 0 && o.tailG === null) o.tailG = 'miss';
      o.headPts = PTS[o.g]; o.tailPts = o.tailG ? PTS[o.tailG] : 0;
      o.judgements = o.tailG ? 2 : 1; o.pts = o.headPts + o.tailPts; o.lazer = true;
      o.final = o.tailG && GRADES.indexOf(o.tailG) > GRADES.indexOf(o.g) ? o.tailG : o.g;   // worst end, for anything that wants one label
    });
    return out;
  }

  // a = ManiaEngine.analyze(...), rep = await ManiaReplay.loadReplay(...)
  // opts.mode: 'lazer' or 'stable'. Default follows the replay: game version >= 30000000 is lazer.
  function judgeReplay(a, rep, opts) {
    var h = rep.header, mirror = !!(h.mods & (1 << 30));
    var mode = (opts && opts.mode) || (h.isLazer ? 'lazer' : 'stable'), lz = mode === 'lazer';
    var W = (lz ? lazerWindows : windows)(a.info.od, h.mods);
    var cols = [[], [], [], []];
    a.notes.forEach(function (n, i) {              // chart times, not scaled by rate: replays are recorded in song time
      cols[mirror ? 3 - n.col : n.col].push({ i: i, t: n.to, e: n.ln ? Math.round(n.e * a.rate) : -1 });
    });
    var per = new Array(a.notes.length), counts = {}, pts = 0, judgements = 0;
    GRADES.forEach(function (g) { counts[g] = 0; });
    for (var c = 0; c < 4; c++) {
      var res = (lz ? judgeColumnLazer : judgeColumn)(cols[c], rep.down[c], rep.up[c], W);
      res.forEach(function (o, j) {
        per[cols[c][j].i] = o; pts += o.pts;
        if (lz) { counts[o.g]++; judgements++; if (o.tailG) { counts[o.tailG]++; judgements++; } }
        else { counts[o.final]++; judgements++; }
      });
    }
    return { per: per, counts: counts, acc: pts / judgements, windows: W, mode: mode, judgements: judgements };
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
        n[b]++; pts[b] += o.headPts;
        if (o.tailG) { var tb = Math.min(a.nb - 1, Math.floor(note.e / a.binMs)); n[tb]++; pts[tb] += o.tailPts; }
      } else { n[b]++; pts[b] += o.pts; }
    });
    return { n: n, pts: pts };
  }

  var api = { windows: windows, lazerWindows: lazerWindows, judgeColumnLazer: judgeColumnLazer, judgeColumn: judgeColumn, judgeReplay: judgeReplay, reconcile: reconcile, binOutcomes: binOutcomes, GRADES: GRADES, PTS: PTS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ManiaJudge = api;
})(typeof self !== 'undefined' ? self : this);
