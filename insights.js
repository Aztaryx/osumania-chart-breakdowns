/* Replay insights layered on top of the core judge/profile model.
   Pure functions only: this file runs in both the browser and Node. */
(function (root) {
  'use strict';

  var GRADES = ['MAX', '300', '200', '100', '50', 'miss'];
  var ACC_LAZER = { MAX: 1, '300': 300 / 305, '200': 200 / 305, '100': 100 / 305, '50': 50 / 305, miss: 0 };
  var ACC_STABLE = { MAX: 1, '300': 1, '200': 2 / 3, '100': 1 / 3, '50': 1 / 6, miss: 0 };

  function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }
  function scoreOf(g, scoring) { return (scoring === 'lazer' ? ACC_LAZER : ACC_STABLE)[g] || 0; }
  function rangeGrade(acc) {
    if (acc >= 0.9995) return 'SS';
    if (acc >= 0.95) return 'S';
    if (acc >= 0.90) return 'A';
    if (acc >= 0.80) return 'B';
    if (acc >= 0.70) return 'C';
    return 'D';
  }

  /* Port of the current osu!lazer ManiaHealthProcessor rules. Mania has no passive drain;
     judgement results alone change health. HP is normalized to 0..10 (or 11 with DA). */
  function diffRange(d, mn, mid, mx) {
    return d < 5 ? mid + (mid - mn) * (d - 5) / 5 : mid + (mx - mid) * (d - 5) / 5;
  }
  /* Port of LegacyDrainingHealthProcessor.ComputeDrainRate() for ManiaHealthProcessor.
     Mania returns drainRate = 0, but still uses the computed HpMultiplierNormal on MAX/300/200. */
  function computeHpMultiplier(a, hp) {
    hp = clamp(+hp || 0, 0, 11);
    var rate = (a && a.rate) || 1;
    var objs = ((a && a.notes) || []).slice().sort(function (x, y) { return x.t - y.t; });
    if (!objs.length) return 1;
    var breaks = ((a && a.stats && a.stats.breaks) || []).map(function (b) { return [b[0] * rate, b[1] * rate]; });
    var lowestEver = diffRange(hp, 0.975, 0.8, 0.3);
    var lowestEnd = diffRange(hp, 0.99, 0.9, 0.4);
    var recAvail = diffRange(hp, 0.04, 0.02, 0);
    var maxInc = Math.max(0, 0.0055 - hp * 0.0005);
    var testDrop = 0.00025, mult = 1;
    for (var iter = 0; iter < 5000; iter++) {
      var cur = 1, unc = 1, last = objs[0].t * rate, bi = 0, fail = false;
      for (var i = 0; i < objs.length; i++) {
        var h = objs[i], st = h.t * rate, et = h.ln ? h.e * rate : st;
        while (bi < breaks.length && breaks[bi][1] <= st) { last = st; bi++; }
        var r1 = testDrop * (st - last);
        unc = Math.max(0, unc - r1); cur = Math.max(0, cur - r1);
        last = et;
        if (cur <= lowestEver) { fail = true; testDrop *= 0.96; break; }
        var r2 = testDrop * (et - st), overkill = Math.max(0, r2 - cur);
        unc = Math.max(0, unc - r2); cur = Math.max(0, cur - r2);
        if (h.ln) {
          var lnInc = mult * maxInc;
          unc += lnInc; cur = clamp(cur + lnInc, 0, 1);
          unc += lnInc; cur = clamp(cur + lnInc, 0, 1);
        }
        if (overkill > 0 && cur - overkill <= lowestEver) { fail = true; testDrop *= 0.96; break; }
        if (!h.ln) {
          var tapInc = mult * maxInc;
          unc += tapInc; cur = clamp(cur + tapInc, 0, 1);
        }
      }
      if (!fail && cur < lowestEnd) { fail = true; testDrop *= 0.94; mult *= 1.01; }
      var rec = (unc - 1) / objs.length;
      if (!fail && rec < recAvail) { fail = true; testDrop *= 0.96; mult *= 1.01; }
      if (!fail) return mult;
      if (!isFinite(mult) || mult > 1e6) return 1;
    }
    return mult;
  }
  function healthDelta(grade, hp, holdPart, hpMult) {
    hp = clamp(+hp || 0, 0, 11);
    var mult = hpMult == null ? 1 : hpMult;
    if (grade === 'MAX') return (0.0055 - hp * 0.0005) * mult;
    if (grade === '300') return (0.0050 - hp * 0.0005) * mult;
    if (grade === '200') return (0.0040 - hp * 0.0004) * mult;
    if (grade === '100') return 0;
    if (grade === '50') return -(hp + 1) * 0.0016;
    if (grade === 'miss') return -(hp + 1) * (holdPart ? 0.00375 : 0.0075);
    return 0;
  }
  function healthGraph(a, per, hp) {
    var events = [], h = 1, failedAt = null, min = 1, mult = computeHpMultiplier(a, hp);
    (a.notes || []).forEach(function (note, i) {
      var o = per[i];
      if (!o) return; // a partial replay may not have reached this object yet
      if (o.lazer) {
        if (o.g) events.push({ t: note.t, grade: o.g, holdPart: !!note.ln, order: i * 2 });
        if (note.ln && o.tailG) events.push({ t: note.e, grade: o.tailG, holdPart: true, order: i * 2 + 1 });
      } else {
        if (o.final || o.g) events.push({ t: note.t, grade: o.final || o.g, holdPart: false, order: i * 2 });
      }
    });
    events.sort(function (x, y) { return x.t - y.t || x.order - y.order; });
    var points = [{ t: events.length ? events[0].t : 0, hp: h }], applied = 0;
    events.forEach(function (ev) {
      if (failedAt !== null) return;
      h = clamp(h + healthDelta(ev.grade, hp, ev.holdPart && ev.grade === 'miss', mult), 0, 1);
      min = Math.min(min, h); applied++;
      points.push({ t: ev.t, hp: h, grade: ev.grade });
      if (h <= 0.000001) failedAt = ev.t;
    });
    return { points: points, min: min, failed: failedAt !== null, failedAt: failedAt, applied: applied, hp: clamp(+hp || 0, 0, 11), hpMultiplier: mult, model: 'osu!lazer ManiaHealthProcessor' };
  }

  /* A transparent heuristic, not a game mechanic: per-hand load rises over active sections
     and decays in breaks. Time constants are exposed so users can tune the estimate. */
  function fatigue(a, options) {
    options = options || {};
    var buildMs = Math.max(250, options.buildMs || 6500), recoverMs = Math.max(250, options.recoverMs || 8500);
    var left = a.series.handL, right = a.series.handR, dt = a.binMs, l = 0, r = 0;
    var L = new Float32Array(a.nb), R = new Float32Array(a.nb), maxL = 0, maxR = 0;
    for (var i = 0; i < a.nb; i++) {
      var lv = clamp((left[i] || 0) / 6, 0, 1.5), rv = clamp((right[i] || 0) / 6, 0, 1.5);
      var lt = lv > l ? buildMs : recoverMs, rt = rv > r ? buildMs : recoverMs;
      l += (lv - l) * (1 - Math.exp(-dt / lt));
      r += (rv - r) * (1 - Math.exp(-dt / rt));
      L[i] = clamp(l, 0, 1.5); R[i] = clamp(r, 0, 1.5);
      maxL = Math.max(maxL, L[i]); maxR = Math.max(maxR, R[i]);
    }
    var peak = Math.max(maxL, maxR), dominant = maxL >= maxR ? 'left' : 'right';
    return { left: L, right: R, maxLeft: maxL, maxRight: maxR, peak: peak, dominant: dominant, buildMs: buildMs, recoverMs: recoverMs, heuristic: true };
  }

  function sampleLoad(v, ceil) {
    var s = 0;
    for (var k = 0; k < ceil.length; k++) s += Math.pow((v[k] || 0) / Math.max(0.01, ceil[k]), 6);
    return Math.pow(s, 1 / 6);
  }

  /* Outcome model is kernel-smoothed over actual judged notes. It predicts the whole
     judgement spread, not merely average points. Samples are {v:[skill strains], grade}. */
  var OUT_BINS = 300, OUT_MAX = 3.0, OUT_STEP = OUT_MAX / OUT_BINS;
  function fitOutcomes(samples, ceil) {
    var counts = [0, 0, 0, 0, 0, 0], total = 0, width = 0.22;
    var hist = new Array(OUT_BINS + 1), active = [];
    samples.forEach(function (s) {
      var gi = GRADES.indexOf(s.grade);
      if (gi < 0 || !s.v || s.v.length !== ceil.length) return;
      var load = sampleLoad(s.v, ceil);
      var bi = Math.max(0, Math.min(OUT_BINS, Math.round(load / OUT_STEP)));
      if (!hist[bi]) { hist[bi] = [0, 0, 0, 0, 0, 0]; active.push(bi); }
      hist[bi][gi]++; counts[gi]++; total++;
    });
    // Precompute smoothed probabilities on fixed load buckets so predictSpread() is O(bins), not O(bins * notes).
    var table = new Array(OUT_BINS + 1), invW = 1 / width;
    for (var b = 0; b <= OUT_BINS; b++) {
      var bload = b * OUT_STEP, cs = [0.35, 0.35, 0.25, 0.2, 0.15, 0.2], sum = 1.5;
      for (var a = 0; a < active.length; a++) {
        var ai = active[a], d = (ai * OUT_STEP - bload) * invW;
        if (Math.abs(d) > 4.5) continue;
        var w = Math.exp(-0.5 * d * d), h = hist[ai];
        for (var g = 0; g < 6; g++) if (h[g]) { var wg = w * h[g]; cs[g] += wg; sum += wg; }
      }
      table[b] = cs.map(function (x) { return Math.round(x / sum * 10000) / 10000; });
    }
    return { counts: counts, total: total, width: width, step: OUT_STEP, table: table };
  }

  function distributionAt(model, load) {
    if (model && model.table && model.table.length) {
      var idx = Math.max(0, Math.min(model.table.length - 1, Math.round(load / (model.step || OUT_STEP))));
      return model.table[idx];
    }
    var counts = [0.35, 0.35, 0.25, 0.2, 0.15, 0.2], total = 1.5;
    if (model && model.samples && model.samples.length) {
      model.samples.forEach(function (s) {
        var d = (s.load - load) / (model.width || 0.22), w = Math.exp(-0.5 * d * d);
        counts[s.grade] += w; total += w;
      });
    }
    return counts.map(function (x) { return x / total; });
  }

  function predictSpread(model, profile, series, noteCounts, scoring, binMs) {
    var nBins = noteCounts.length, probs = new Array(nBins), accNum = 0, totalNotes = 0, variance = 0, missRisk = 0;
    var weights = scoring === 'lazer' ? ACC_LAZER : ACC_STABLE, expectedMiss = 0, survival = 1;
    var windowMiss = [], bestRisk = 0, bestAt = 0, binsPerWindow = Math.max(1, Math.round(8000 / (binMs || 250)));
    for (var b = 0; b < nBins; b++) {
      var n = noteCounts[b] || 0;
      if (!n) { probs[b] = [1, 0, 0, 0, 0, 0]; continue; }
      var v = series.map(function (s) { return s[b] || 0; }), load = sampleLoad(v, profile.ceil), p = distributionAt(model, load);
      probs[b] = p;
      var mean = 0, second = 0;
      GRADES.forEach(function (g, i) { mean += p[i] * weights[g]; second += p[i] * weights[g] * weights[g]; });
      accNum += mean * n; totalNotes += n; variance += Math.max(0, second - mean * mean) * n;
      expectedMiss += p[5] * n; survival *= Math.pow(Math.max(0, 1 - p[5]), n);
    }
    for (b = 0; b < nBins; b++) {
      var pm = 0, end = Math.min(nBins, b + binsPerWindow);
      for (var j = b; j < end; j++) pm += (noteCounts[j] || 0) * probs[j][5];
      var risk = 1 - Math.exp(-pm);
      if (risk > bestRisk) { bestRisk = risk; bestAt = b * (binMs || 250); }
    }
    var acc = totalNotes ? accNum / totalNotes : 0, sd = totalNotes ? Math.sqrt(variance / (totalNotes * totalNotes)) : 0;
    var margin = 1.96 * Math.sqrt(sd * sd + 0.00015);
    return { bins: probs, accuracy: acc, low: clamp(acc - margin, 0, 1), high: clamp(acc + margin, 0, 1), expectedMiss: expectedMiss,
      anyMiss: 1 - survival, worstWindowRisk: bestRisk, worstWindowStart: bestAt, grade: rangeGrade(acc), noteCount: totalNotes };
  }

  function suggestNext(profile, charts, scoring) {
    return (charts || []).map(function (c) {
      var minEv = (profile && profile.minEvidence) || 150;
      var p = c.prediction, lowEvidence = profile && profile.evidence ? profile.evidence.filter(function (v) { return v < minEv; }).length : 0;
      var target = p ? p.accuracy : 0.9, risk = p ? p.worstWindowRisk : 0.5;
      var usefulness = lowEvidence ? Math.min(1, c.skillCoverage || 0) : 0.5;
      return { chart: c, prediction: p, score: (1 - Math.abs(target - 0.88)) * 0.55 + usefulness * 0.25 + (1 - risk) * 0.2 };
    }).sort(function (a, b) { return b.score - a.score; });
  }

  var api = { computeHpMultiplier: computeHpMultiplier, healthDelta: healthDelta, healthGraph: healthGraph, fatigue: fatigue, sampleLoad: sampleLoad,
    fitOutcomes: fitOutcomes, distributionAt: distributionAt, predictSpread: predictSpread, rangeGrade: rangeGrade, suggestNext: suggestNext, GRADES: GRADES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ManiaInsights = api;
})(typeof self !== 'undefined' ? self : this);
