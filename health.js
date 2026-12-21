/* Health (HP) prediction: how a chart is likely to treat a player's HP bar before they have played it.
   Monte Carlo over the lazer mania health rules in insights.js. Pure: runs in the browser and in node. */
(function (root) {
  'use strict';
  var I = typeof require === 'function' && typeof module !== 'undefined' ? require('./insights.js') : root.ManiaInsights;
  var GRADES = I.GRADES;
  var PRIOR = 20;          // how many "generic" judgements the player's own data has to outweigh
  var FORM_SD = 0.07;      // run-to-run form: some attempts go better than others, so misses are not independent

  function logistic(x) { return 1 / (1 + Math.exp(-x)); }
  // Assumed judgement spread at a given load (1 = at the player's limit, about 91% accuracy). Not fitted to real data.
  function genericSpread(load) {
    var m = 0.001 + 0.25 * logistic((load - 1.25) / 0.12), s = logistic((load - 1.05) / 0.15);
    var meh = 0.4 * m, ok = 0.002 + 0.06 * s, good = 0.01 + 0.14 * s, rest = Math.max(0, 1 - m - meh - ok - good);
    var max = 0.75 - 0.3 * s;
    return [rest * max, rest * (1 - max), good, ok, meh, m];
  }
  function spreadFor(model, load) {
    var base = genericSpread(load);
    if (!model || !model.samples || !model.samples.length) return base;
    var width = model.width || 0.22, counts = base.map(function (p) { return p * PRIOR; }), total = PRIOR;
    model.samples.forEach(function (s) {
      var d = (s.load - load) / width;
      if (d > 4 || d < -4) return;
      var w = Math.exp(-0.5 * d * d); counts[s.grade] += w; total += w;
    });
    return counts.map(function (c) { return c / total; });
  }
  function rng(seed) {                 // mulberry32: the same chart and settings always give the same prediction
    return function () {
      seed = (seed + 0x6D2B79F5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function quantile(sorted, q) { return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))]; }

  // a = engine analysis. opts: { ceil: per-skill limits, outcomes: fitted outcome model or null, hp, runs, seed }
  function predict(a, opts) {
    var runs = opts.runs || 400, hp = opts.hp != null ? opts.hp : a.info.hp, model = opts.outcomes || null;
    var series = a.skills.map(function (k) { return a.series[k.id]; });
    var events = [];
    function add(t, holdPart) {
      var b = Math.max(0, Math.min(a.nb - 1, Math.floor(t / a.binMs)));
      events.push({ t: t, holdPart: holdPart, load: I.sampleLoad(series.map(function (s) { return s[b] || 0; }), opts.ceil) });
    }
    a.notes.forEach(function (n) { add(n.t, !!n.ln); if (n.ln) add(n.e, true); });
    events.sort(function (x, y) { return x.t - y.t; });

    var cache = {};                    // cumulative spread per load, in steps of 0.02
    function cumulative(load) {
      var key = Math.round(Math.min(load, 4) * 50);
      if (!cache[key]) { var acc = 0; cache[key] = spreadFor(model, key / 50).map(function (p) { return (acc += p); }); }
      return cache[key];
    }
    var deltas = GRADES.map(function (g) { return [I.healthDelta(g, hp, false), I.healthDelta(g, hp, true)]; });

    var N = events.length, step = Math.max(1, Math.ceil(N / 600)), marks = [];
    for (var i = 0; i < N; i += step) marks.push(Math.min(N - 1, i + step - 1));
    var at = marks.map(function () { return new Float32Array(runs); }), mins = new Float32Array(runs), fails = [];
    var rand = rng(opts.seed || 1);
    for (var r = 0; r < runs; r++) {
      var form = Math.exp(FORM_SD * Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand()));
      var h = 1, min = 1, m = 0, dead = false;
      for (var e = 0; e < N; e++) {
        if (!dead) {
          var cum = cumulative(events[e].load * form), u = rand(), g = 0;
          while (g < 5 && u > cum[g]) g++;
          h = Math.max(0, Math.min(1, h + deltas[g][events[e].holdPart ? 1 : 0]));
          if (h < min) min = h;
          if (h <= 0.000001) { dead = true; h = 0; fails.push(events[e].t); }
        }
        if (e === marks[m]) at[m++][r] = h;
      }
      mins[r] = min;
    }

    var points = marks.map(function (ix, k) {
      var s = at[k].sort();
      return { t: events[ix].t, low: quantile(s, 0.1), mid: quantile(s, 0.5), high: quantile(s, 0.9) };
    });
    if (N) points.unshift({ t: events[0].t, low: 1, mid: 1, high: 1 });

    // the 8 s stretch where an average attempt loses the most health (ignoring the 0..1 limits)
    var drift = events.map(function (ev) {
      var cum = cumulative(ev.load), prev = 0, sum = 0;
      for (var g = 0; g < 6; g++) { sum += (cum[g] - prev) * deltas[g][ev.holdPart ? 1 : 0]; prev = cum[g]; }
      return sum;
    });
    var worst = null, run = 0, lo = 0;
    for (var j = 0; j < N; j++) {
      run += drift[j];
      while (events[j].t - events[lo].t > 8000) run -= drift[lo++];
      if (run < 0 && (!worst || run < worst.loss)) worst = { t0: events[lo].t, t1: events[j].t, loss: run };
    }
    if (worst) worst.loss = -worst.loss;

    mins.sort(); fails.sort(function (x, y) { return x - y; });
    return { points: points, failChance: fails.length / runs, failAt: fails.length ? quantile(fails, 0.5) : null,
      medianMin: quantile(mins, 0.5), worst: worst, runs: runs, hp: hp, judgements: N, personal: !!(model && model.samples && model.samples.length) };
  }

  // last value at or before t, from a list of {t, ...} points
  function sampleAt(points, t, key) {
    var lo = 0, hi = points.length;
    while (lo < hi) { var m = (lo + hi) >> 1; if (points[m].t <= t) lo = m + 1; else hi = m; }
    return lo ? points[lo - 1][key] : 1;
  }

  var api = { predict: predict, genericSpread: genericSpread, spreadFor: spreadFor, sampleAt: sampleAt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ManiaHealth = api;
})(typeof self !== 'undefined' ? self : this);
