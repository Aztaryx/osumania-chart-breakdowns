const test = require('node:test');
const assert = require('node:assert/strict');
const I = require('../insights.js');

test('lazer mania health has no passive drain and follows HP formulas', () => {
  assert.ok(Math.abs(I.healthDelta('MAX', 5) - 0.003) < 1e-12);
  assert.ok(Math.abs(I.healthDelta('300', 5) - (0.0025)) < 1e-12);
  assert.ok(Math.abs(I.healthDelta('200', 5) - (0.002)) < 1e-12);
  assert.ok(Math.abs(I.healthDelta('100', 5) - (0)) < 1e-12);
  assert.ok(Math.abs(I.healthDelta('50', 5) - (-0.0096)) < 1e-12);
  assert.ok(Math.abs(I.healthDelta('miss', 5, false) - (-0.045)) < 1e-12);
  assert.ok(Math.abs(I.healthDelta('miss', 5, true) - (-0.0225)) < 1e-12);
});

test('health graph applies long-note heads and tails in time order', () => {
  const a = { notes: [{ t: 100, e: 300, ln: true }, { t: 200, e: -1, ln: false }] };
  const per = [{ lazer: true, g: 'MAX', tailG: '50' }, { lazer: true, g: 'miss', tailG: null }];
  const out = I.healthGraph(a, per, 5);
  assert.equal(out.points.length, 4);
  assert.equal(out.points[1].grade, 'MAX');
  assert.equal(out.points[2].grade, 'miss');
  assert.equal(out.points[3].grade, '50');
  assert.equal(out.failed, false);
});

test('health graph identifies a fail without passive decay', () => {
  const a = { notes: Array.from({ length: 30 }, (_, i) => ({ t: i * 100, e: -1, ln: false })) };
  const per = Array.from({ length: 30 }, () => ({ lazer: true, g: 'miss', tailG: null }));
  const out = I.healthGraph(a, per, 10);
  assert.equal(out.failed, true);
  assert.ok(out.failedAt !== null);
});

test('fatigue accumulates during load and recovers during rest', () => {
  const a = { nb: 100, binMs: 250, series: { handL: new Float32Array(100), handR: new Float32Array(100) } };
  a.series.handL.fill(6, 0, 40); a.series.handR.fill(3, 0, 40);
  const f = I.fatigue(a);
  assert.ok(f.left[39] > f.left[70]);
  assert.ok(f.maxLeft > f.maxRight);
});

test('outcome spread predicts grade distribution and uncertainty', () => {
  const ceil = [6], samples = [];
  for (let i = 0; i < 120; i++) samples.push({ v: [i % 2 ? 2 : 8], grade: i % 2 ? 'MAX' : 'miss' });
  const model = I.fitOutcomes(samples, ceil);
  const out = I.predictSpread(model, { ceil }, [new Float32Array([2, 8])], [10, 10], 'lazer', 250);
  assert.equal(out.noteCount, 20);
  assert.ok(out.bins[0][0] > out.bins[1][0]);
  assert.ok(out.low <= out.accuracy && out.high >= out.accuracy);
  assert.ok(out.expectedMiss > 0);
});
