/* Simulate a player with known breaking points, then check the fit finds them again. */
const test = require('node:test'), assert = require('node:assert');
const E = require('../engine.js'), { makeDemoOsu } = require('../demo.js'), PR = require('../profile.js');

const IDS = E.SKILLS.map(s => s.id);                       // stream js hs cj jack stamina ln rel sv rhythm
const TRUTH = [5, 4, 3.2, 3, 3.5, 6, 4, 4.5, 4, 5];
let seed = 12345; function rnd() { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; }

function makeBins() {
  const bins = [];
  [1, 1.15, 1.3, 1.5].forEach(rate => {                    // different rates give the demo chart more variety
    const a = E.analyze(E.parseOsu(makeDemoOsu()), rate), cnt = new Float32Array(a.nb);
    a.notes.forEach(n => cnt[Math.min(a.nb - 1, Math.floor(n.t / a.binMs))]++);
    for (let b = 0; b < a.nb; b++) {
      if (!cnt[b]) continue;
      const v = IDS.map(id => a.series[id][b]);
      if (Math.max(...v) < 0.5) continue;
      const q = PR.predict(v, TRUTH, 0.97, 0.15) + (rnd() - 0.5) * 0.06;
      bins.push({ v, n: cnt[b], pts: Math.max(0, Math.min(1, q)) * cnt[b] });
    }
  });
  return bins;
}

test('fit recovers the main skills', () => {
  const p = PR.fit(makeBins(), IDS.length);
  ['stream', 'js', 'hs', 'jack', 'stamina', 'sv'].forEach(id => {
    const k = IDS.indexOf(id);
    assert.ok(Math.abs(p.ceil[k] - TRUTH[k]) < 0.5, id + ' fit ' + p.ceil[k].toFixed(2) + ' vs ' + TRUTH[k]);
  });
});

test('skills the data never tests report little evidence', () => {
  const p = PR.fit(makeBins(), IDS.length);
  const most = Math.max.apply(null, p.evidence);
  assert.ok(p.evidence[IDS.indexOf('rel')] < most * 0.5, 'release should have far less evidence than the best-covered skill');
});

test('prediction is lower on a harder chart', () => {
  const p = PR.fit(makeBins(), IDS.length);
  const a1 = E.analyze(E.parseOsu(makeDemoOsu()), 1), a2 = E.analyze(E.parseOsu(makeDemoOsu()), 1.5);
  const cnt = a => { const c = new Float32Array(a.nb); a.notes.forEach(n => c[Math.min(a.nb - 1, Math.floor(n.t / a.binMs))]++); return c; };
  const s = a => IDS.map(id => a.series[id]);
  assert.ok(PR.predictChart(p, s(a2), cnt(a2)).acc < PR.predictChart(p, s(a1), cnt(a1)).acc);
});
