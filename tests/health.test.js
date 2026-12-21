const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../health.js');
const E = require('../engine.js');
const demo = require('../demo.js');

const src = typeof demo === 'function' ? demo : demo.makeDemoOsu || globalThis.makeDemoOsu;
const chart = E.analyze(E.parseOsu(src()), 1, { speedMode: 'sv' });
const run = (level, extra) => H.predict(chart, Object.assign({ ceil: chart.skills.map(() => level), hp: 8 }, extra));

test('generic spread is a probability distribution that worsens with load', () => {
  let lastMiss = 0;
  for (let l = 0; l <= 4; l += 0.1) {
    const p = H.genericSpread(l);
    assert.ok(p.every((x) => x >= 0));
    assert.ok(Math.abs(p.reduce((a, b) => a + b, 0) - 1) < 1e-9);
    assert.ok(p[5] >= lastMiss); lastMiss = p[5];
  }
});

test('a stronger player fails less and keeps more health', () => {
  const weak = run(2), strong = run(12);
  assert.ok(weak.failChance > 0.95);
  assert.ok(strong.failChance < 0.01);
  assert.ok(strong.medianMin > weak.medianMin);
  for (const p of strong.points) assert.ok(0 <= p.low && p.low <= p.mid && p.mid <= p.high && p.high <= 1);
});

test('prediction is repeatable and follows the player data', () => {
  assert.deepEqual(run(6), run(6));
  const misses = { width: 0.22, samples: [] };
  for (let i = 0; i < 4000; i++) misses.samples.push({ load: (i % 200) / 100, grade: 5 });
  assert.ok(run(12, { outcomes: misses }).failChance > 0.95);
});
