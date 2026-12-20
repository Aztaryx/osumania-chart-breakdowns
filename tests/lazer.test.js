/* osu!lazer judging. The rule tests are synthetic. The fixture test uses a real lazer replay (version 30000019,
   OD 7.2, 431 long notes) and checks our counts against the counts the game stored in the file. It skips if the
   fixture files are not there. */
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const E = require('../engine.js'), R = require('../replay.js'), J = require('../judge.js');

const W = J.lazerWindows(8, 0);                      // OD 8: MAX 16.1, 300 40, 200 73, 100 103, 50 127, miss 164

test('lazer Perfect window follows OD', () => {
  assert.ok(Math.abs(J.lazerWindows(8, 0).MAX - 16.1) < 1e-9);
  assert.ok(Math.abs(J.lazerWindows(4, 0).MAX - 20) < 1e-9);
  assert.strictEqual(J.lazerWindows(8, 0)['300'], 40);
});

test('a long note gives two judgements: head and tail', () => {
  const out = J.judgeColumnLazer([{ t: 1000, e: 2000 }], [1000], [2000], W);
  assert.strictEqual(out[0].g, 'MAX'); assert.strictEqual(out[0].tailG, 'MAX');
  assert.strictEqual(out[0].judgements, 2);
});

test('the tail window is 1.5x wider than the head window', () => {
  // 55 ms off is a 200 on a head (window 40 < 55 <= 73) but a 300 on a tail (55/1.5 = 37 <= 40)
  const head = J.judgeColumnLazer([{ t: 1000, e: -1 }], [1055], [], W);
  const tail = J.judgeColumnLazer([{ t: 1000, e: 2000 }], [1000], [2055], W);
  assert.strictEqual(head[0].g, '200'); assert.strictEqual(tail[0].tailG, '300');
});

test('letting go before the tail window is MEH, not a miss', () => {
  const out = J.judgeColumnLazer([{ t: 1000, e: 2000 }], [1000], [1500], W);
  assert.strictEqual(out[0].g, 'MAX'); assert.strictEqual(out[0].tailG, '50');
});

test('a missed head also misses the tail, and no release at all misses the tail', () => {
  const a = J.judgeColumnLazer([{ t: 1000, e: 2000 }], [], [], W);
  assert.strictEqual(a[0].g, 'miss'); assert.strictEqual(a[0].tailG, 'miss');
  const b = J.judgeColumnLazer([{ t: 1000, e: 2000 }], [1000], [], W);
  assert.strictEqual(b[0].tailG, 'miss');
});

test('lazer rate comes from mod settings when present', () => {
  assert.strictEqual(R.rateFromLazerMods([], 1), 1);
  assert.strictEqual(R.rateFromLazerMods([{ acronym: 'DT', settings: {} }], 1), 1.5);
  assert.strictEqual(R.rateFromLazerMods([{ acronym: 'DT', settings: { speed_change: 1.3 } }], 1.5), 1.3);
  assert.strictEqual(R.rateFromLazerMods([{ acronym: 'HT', settings: {} }], 1), 0.75);
});

const dir = path.join(__dirname, 'fixtures', 'lazer');
const osr = path.join(dir, 'macropolis-hard.osr'), osu = path.join(dir, 'macropolis-hard.osu');
const haveFixture = fs.existsSync(osr) && fs.existsSync(osu);

test('real lazer replay reconciles with the counts stored in the file', { skip: !haveFixture }, async () => {
  const rep = await R.loadReplay(fs.readFileSync(osr));
  assert.strictEqual(rep.header.isLazer, true);
  assert.strictEqual(rep.header.lazer.statistics.perfect, rep.header.nMax);      // the JSON block agrees with the header
  const a = E.analyze(E.parseOsu(fs.readFileSync(osu, 'utf8')), 1, { speedMode: 'sv' });
  const lns = a.notes.filter(n => n.ln).length;
  const stored = rep.header.nMax + rep.header.n300 + rep.header.n200 + rep.header.n100 + rep.header.n50 + rep.header.nMiss;
  assert.strictEqual(stored, a.notes.length + lns, 'header counts heads and tails separately');
  const r = J.judgeReplay(a, rep), rec = J.reconcile(r.counts, rep.header);
  assert.strictEqual(r.mode, 'lazer');
  assert.strictEqual(r.judgements, stored);
  assert.ok(rec.pct < 0.005, 'within 0.5% of the stored counts, got ' + (rec.pct * 100).toFixed(2) + '%');
  const stable = J.reconcile(J.judgeReplay(a, rep, { mode: 'stable' }).counts, rep.header);
  assert.ok(stable.pct > 0.1, 'the stable rules do not fit a lazer replay');
  const bins = J.binOutcomes(a, r.per);
  assert.strictEqual(bins.n.reduce((s, x) => s + x, 0), stored, 'every judgement lands in a bin');
});
