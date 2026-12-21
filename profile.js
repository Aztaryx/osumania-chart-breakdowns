/* Player profile: how much strain each skill can take before this player's accuracy falls apart.
   One sample = one 250 ms bin: { v: strain of each skill, n: notes in the bin, pts: points earned there }.
   Works in the browser (global ManiaProfile) and in node. See PLAN.md section 9. */
(function (root) {
  'use strict';

  var FLOOR = 0.3;          // accuracy per note once a section is completely beyond the player
  var NEUTRAL = 6;          // breaking point assumed for skills the data says nothing about
  var PRIOR = 2;            // strength of the pull toward NEUTRAL
  var MIN_CEIL = 0.5;       // sanity clamp for fitted breaking points
  var MAX_CEIL = 12;
  var MIN_EVIDENCE = 150;   // weighted demanding notes required before trusting a skill limit

  // how close the hardest skills are to this player's breaking points. 1 = right at the edge.
  function load(v, ceil) {
    var s = 0;
    for (var k = 0; k < ceil.length; k++) s += Math.pow(v[k] / ceil[k], 6);
    return Math.pow(s, 1 / 6);
  }
  // expected points per note in a bin
  function predict(v, ceil, top, w) {
    return FLOOR + (top - FLOOR) / (1 + Math.exp((load(v, ceil) - 1) / w));
  }

  function loss(bins, ceil, top, w) {
    var s = 0, k;
    bins.forEach(function (b) { var d = b.pts / b.n - predict(b.v, ceil, top, w); s += b.n * d * d; });
    for (k = 0; k < ceil.length; k++) s += PRIOR * Math.pow(Math.log(ceil[k] / NEUTRAL), 2);
    return s;
  }

  // nudge each breaking point up and down with a shrinking step, keep what lowers the loss
  function fit(bins, K) {
    var ceil = new Array(K).fill(NEUTRAL), top = 0.97, w = 0.15, best = loss(bins, ceil, top, w), step = 0.4;
    while (step > 0.02) {
      var moved = false;
      for (var k = 0; k < K; k++) {
        [1, -1].forEach(function (dir) {
          var old = ceil[k]; ceil[k] = Math.max(MIN_CEIL, Math.min(MAX_CEIL, old * Math.exp(dir * step)));
          var l = loss(bins, ceil, top, w);
          if (l < best) { best = l; moved = true; } else ceil[k] = old;
        });
      }
      if (!moved) step /= 2;
    }
    return { ceil: ceil, top: top, w: w, loss: best, evidence: evidence(bins, ceil), minEvidence: MIN_EVIDENCE };
  }

  // how much of the demanding bins each skill accounted for. Low = the data says little about that skill.
  function evidence(bins, ceil) {
    var ev = new Array(ceil.length).fill(0);
    bins.forEach(function (b) {
      if (load(b.v, ceil) < 0.5) return;
      var parts = b.v.map(function (x, k) { return Math.pow(x / ceil[k], 6); });
      var tot = parts.reduce(function (p, q) { return p + q; }, 0) || 1;
      parts.forEach(function (p, k) { ev[k] += b.n * p / tot; });
    });
    return ev;
  }

  // apply a profile to a new chart. series = the engine's per-skill arrays, in skill order.
  function predictChart(profile, series, noteCounts) {
    var nb = noteCounts.length, out = new Float32Array(nb), limiter = new Int8Array(nb), num = 0, den = 0;
    for (var b = 0; b < nb; b++) {
      var v = series.map(function (s) { return s[b]; });
      out[b] = predict(v, profile.ceil, profile.top, profile.w);
      var worst = 0;
      for (var k = 1; k < v.length; k++) if (v[k] / profile.ceil[k] > v[worst] / profile.ceil[worst]) worst = k;
      limiter[b] = worst;
      num += out[b] * noteCounts[b]; den += noteCounts[b];
    }
    return { perBin: out, limiter: limiter, acc: den ? num / den : 0 };
  }

  var api = { load: load, predict: predict, loss: loss, fit: fit, evidence: evidence, predictChart: predictChart, MIN_EVIDENCE: MIN_EVIDENCE, MIN_CEIL: MIN_CEIL, MAX_CEIL: MAX_CEIL };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ManiaProfile = api;
})(typeof self !== 'undefined' ? self : this);
