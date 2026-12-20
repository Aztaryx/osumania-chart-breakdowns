/* Synthetic 4K demo chart, written as .osu text. Each section isolates one skill. */
(function (root) {
  'use strict';
  function makeDemoOsu(opts) {
    opts = opts || {};
    var bpm = opts.bpm || 180, bl = 60000 / bpm;
    var objs = [], greens = [];
    function at(beat) { return Math.round(beat * bl); }
    function X(c) { return 64 + 128 * c; }
    function tap(b, c) { objs.push({ t: at(b), line: X(c) + ',192,' + at(b) + ',1,0,0:0:0:0:' }); }
    function ln(b0, b1, c) { objs.push({ t: at(b0), line: X(c) + ',192,' + at(b0) + ',128,0,' + at(b1) + ':0:0:0:0:' }); }
    function row(b, cols) { cols.forEach(function (c) { tap(b, c); }); }

    var b = 0, i;
    // intro: quarter notes
    for (i = 0; i < 8; i++) tap(b + i, [0, 2, 1, 3][i % 4]);
    b += 8;
    // stream
    var st = [0, 2, 1, 3, 0, 3, 1, 2];
    for (i = 0; i < 128; i++) tap(b + i / 4, st[i % 8]);
    b += 32;
    // jumpstream
    var js = [[0, 3], [1], [2], [0, 3], [1, 2], [0], [3], [1, 2]];
    for (i = 0; i < 128; i++) row(b + i / 4, js[i % 8]);
    b += 32;
    // handstream
    var hs = [[0, 1, 3], [2], [0, 1, 3], [2], [0, 2, 3], [1], [0, 2, 3], [1]];
    for (i = 0; i < 96; i++) row(b + i / 4, hs[i % 8]);
    b += 24;
    // jacks
    for (i = 0; i < 64; i++) tap(b + i / 4, Math.floor(i / 3) % 4);
    b += 16;
    // chordjack
    var cj = [[0, 1], [0, 1], [2, 3], [2, 3], [0, 2], [0, 2], [1, 3], [1, 3]];
    for (i = 0; i < 96; i++) row(b + i / 4, cj[i % 8]);
    b += 24;
    // long notes with taps over them
    for (i = 0; i < 9; i++) {
      var c = i % 4, others = [0, 1, 2, 3].filter(function (x) { return x !== c; });
      ln(b + i * 2, b + i * 2 + 1.75, c);
      for (var k = 0; k < 7; k++) tap(b + i * 2 + k / 4 + 0.25, others[k % 3]);
    }
    b += 18;
    // SV swings with a mixed 1/3 and 1/4 rhythm
    greens.push([b + 2, 0.6], [b + 6, 1.5], [b + 10, 0.5], [b + 12, 2], [b + 14, 1], [b + 16, 1.8], [b + 18, 0.7], [b + 20, 1]);
    var cols = [0, 2, 1, 3, 1, 2];
    for (i = 0; i < 20; i++) {
      var trip = Math.floor(i / 4) % 2 === 0;
      for (k = 0; k < (trip ? 3 : 4); k++) tap(b + i + k / (trip ? 3 : 4), cols[(i * 4 + k) % 6]);
    }
    b += 20;
    // uneven rhythm: gaps of 1/4, 1/4, 1/2, 1/4, 3/4 and three triplet notes, repeated
    var gaps = [0.25, 0.25, 0.5, 0.25, 0.75, 1 / 3, 1 / 3, 1 / 3], pos = b, rc = [0, 3, 1, 2, 0, 2, 1, 3];
    for (i = 0; i < 32; i++) { tap(pos, rc[i % 8]); pos += gaps[i % 8]; }
    b += 12;
    // finale: fast stream with chord bursts
    for (i = 0; i < 80; i++) {
      var burst = (i % 16) >= 12;
      if (burst) row(b + i / 4, [(i % 2) ? 0 : 1, (i % 2) ? 3 : 2]);
      else tap(b + i / 4, st[i % 8]);
    }
    b += 20;

    objs.sort(function (a, z) { return a.t - z.t; });
    var tp = ['0,' + bl.toFixed(4) + ',4,1,0,100,1,0'];
    greens.forEach(function (g) { tp.push(at(g[0]) + ',' + (-100 / g[1]).toFixed(4) + ',4,1,0,100,0,0'); });
    return [
      'osu file format v14', '',
      '[General]', 'AudioFilename: demo.mp3', 'Mode: 3', '',
      '[Metadata]', 'Title:Synthetic demo chart', 'Artist:Mania Breakdown', 'Creator:generated', 'Version:Demo 4K', '',
      '[Difficulty]', 'HPDrainRate:7', 'CircleSize:4', 'OverallDifficulty:8', 'ApproachRate:5', 'SliderMultiplier:1.4', 'SliderTickRate:1', '',
      '[TimingPoints]'
    ].concat(tp, ['', '[HitObjects]'], objs.map(function (o) { return o.line; }), ['']).join('\n');
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { makeDemoOsu: makeDemoOsu }; else root.makeDemoOsu = makeDemoOsu;
})(typeof self !== 'undefined' ? self : this);
