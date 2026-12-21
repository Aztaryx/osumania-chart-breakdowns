const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const E = require('../engine.js');

function makeChart(times, timing, columns) {
  const lines = [
    'osu file format v14',
    '[General]', 'Mode: 3',
    '[Metadata]', 'Title: Engine test', 'Artist: Test', 'Version: fixture',
    '[Difficulty]', 'CircleSize: 4', 'OverallDifficulty: 8',
    '[TimingPoints]',
    ...timing.map(p => `${p.t},${p.bl},4,2,1,60,1,0`),
    '[HitObjects]',
    ...times.map((t, i) => `${[64, 192, 320, 448][columns ? columns[i] : 0]},192,${t},1,0,0:0:0:0:`)
  ];
  return E.parseOsu(lines.join('\n'));
}

function demo() {
  return makeChart(Array.from({ length: 40 }, (_, i) => 100 + i * 150), [
    { t: 0, bl: 500 },
    { t: 3000, bl: 250 }
  ]);
}

test('BPM changes contribute to scroll speed in BPM × SV mode', () => {
  const parsed = demo();
  const combined = E.analyze(parsed, 1, { speedMode: 'bpm*sv' });
  const svOnly = E.analyze(parsed, 1, { speedMode: 'sv' });
  const jump = combined.svs.find(x => x.to === 3000);

  assert.ok(jump, 'the BPM change creates a speed step');
  assert.ok(Math.abs(jump.sv - 2) < 0.001, 'a 2x BPM jump creates a 2x speed step');
  assert.ok(combined.skills.find(x => x.id === 'sv').rating > 0, 'the combined speed model registers the change');
  assert.strictEqual(svOnly.svs.length, 1, 'SV-only mode ignores BPM changes');
  assert.strictEqual(svOnly.skills.find(x => x.id === 'sv').rating, 0);
});

test('hand and column strain isolate notes to their lanes', () => {
  const parsed = makeChart(Array.from({ length: 40 }, (_, i) => 100 + i * 150), [
    { t: 0, bl: 500 }
  ]);
  const a = E.analyze(parsed, 1);

  assert.ok(a.series.handL.some(x => x > 0));
  assert.ok(a.series.col1.some(x => x > 0));
  assert.ok(a.series.handR.every(x => x === 0));
  assert.ok(a.series.col2.every(x => x === 0));
  assert.ok(a.series.col3.every(x => x === 0));
  assert.ok(a.series.col4.every(x => x === 0));
  assert.ok(a.stats.handBalance.left > 0.99);
  assert.ok(a.stats.handBalance.right < 0.01);
});

test('diagnostic hand and column series do not enter the composite', () => {
  const a = E.analyze(demo(), 1);
  const p6 = values => Math.pow(values.reduce((sum, value) => sum + Math.pow(value, 6), 0), 1 / 6);
  const expected = p6(a.skills.map(s => s.rating * (s.id === 'stamina' ? 0.85 : 1)));

  assert.ok(Math.abs(a.composite - expected) < 1e-9);
  assert.ok(a.series.handL && a.series.handR && a.series.col1 && a.series.col4);
});

test('LN-heavy charts do not blow up release or held-LN ratings', () => {
  const text = fs.readFileSync(path.join(__dirname, 'fixtures/lazer/macropolis-hard.osu'), 'utf8');
  const a = E.analyze(E.parseOsu(text), 1, { speedMode: 'sv' });
  const byId = Object.fromEntries(a.skills.map(s => [s.id, s.rating]));
  assert.ok(byId.rel < 3.5, `expected rel < 3.5, got ${byId.rel}`);
  assert.ok(byId.ln < 3.0, `expected ln < 3.0, got ${byId.ln}`);
  assert.ok(a.composite < 3.5, `expected composite < 3.5, got ${a.composite}`);
});
