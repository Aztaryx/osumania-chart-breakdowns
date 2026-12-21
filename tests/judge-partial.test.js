const test = require('node:test');
const assert = require('node:assert/strict');
const J = require('../judge.js');

test('partial replay leaves objects after the final frame unjudged', () => {
  const a = {
    rate: 1, info: { od: 5 }, nb: 5, binMs: 250,
    notes: [
      { to: 100, t: 100, e: -1, col: 0, ln: false },
      { to: 1000, t: 1000, e: -1, col: 0, ln: false }
    ]
  };
  const rep = {
    header: { isLazer: false, mods: 0, rate: 1, nMax: 1, n300: 0, n200: 0, n100: 0, n50: 0, nMiss: 0 },
    down: [[100], [], [], []], up: [[], [], [], []], duration: 150
  };
  const out = J.judgeReplay(a, rep);
  assert.equal(out.partial, true);
  assert.equal(out.per[0].final, 'MAX');
  assert.equal(out.per[1].final, null);
  assert.equal(out.counts.MAX, 1);
  assert.equal(out.judgements, 1);
  assert.equal(J.binOutcomes(a, out.per).n.reduce((x, y) => x + y, 0), 1);
});

test('lazer windows follow ManiaHitWindows OD ranges and half-ms rounding', () => {
  const base = J.lazerWindows(7, 0, 1);
  assert.equal(base.MAX, 17.5);
  assert.equal(base['300'], 43.5);
  assert.equal(base['200'], 76.5);
  assert.equal(base['100'], 106.5);
  assert.equal(base['50'], 130.5);
  assert.equal(base.miss, 167.5);
  const fast = J.lazerWindows(7, 0, 1.5);
  const hard = J.lazerWindows(7, 16, 1);
  const easy = J.lazerWindows(7, 2, 1);
  assert.equal(fast.MAX, 25.5);
  assert.equal(hard.MAX, 12.5);
  assert.equal(easy.MAX, 24.5);
});

test('lazer OD range interpolation works below, at, and above OD 5', () => {
  const low = J.lazerWindows(0, 0, 1);
  const middle = J.lazerWindows(5, 0, 1);
  const high = J.lazerWindows(10, 0, 1);
  assert.equal(low.MAX, 22.5);
  assert.equal(middle.MAX, 19.5);
  assert.equal(high.MAX, 13.5);
  assert.equal(low['300'], 64.5);
  assert.equal(middle['300'], 49.5);
  assert.equal(high['300'], 34.5);
});

test('partial stable long note is not scored before its tail', () => {
  const a = { rate: 1, info: { od: 5 }, nb: 5, binMs: 250, notes: [{ to: 100, t: 100, e: 1000, col: 0, ln: true }] };
  const rep = { header: { isLazer: false, mods: 0, rate: 1, nMax: 0, n300: 0, n200: 0, n100: 0, n50: 0, nMiss: 0 }, down: [[100], [], [], []], up: [[], [], [], []], duration: 150 };
  const out = J.judgeReplay(a, rep);
  assert.equal(out.partial, true);
  assert.equal(out.per[0].tailG, null);
  assert.equal(out.per[0].final, null);
  assert.equal(out.judgements, 0);
});

test('partial lazer long note keeps the head judgement but not an unseen tail', () => {
  const a = { rate: 1, info: { od: 5 }, nb: 5, binMs: 250, notes: [{ to: 100, t: 100, e: 1000, col: 0, ln: true }] };
  const rep = { header: { isLazer: true, mods: 0, rate: 1, nMax: 1, n300: 0, n200: 0, n100: 0, n50: 0, nMiss: 0 }, down: [[100], [], [], []], up: [[], [], [], []], duration: 150 };
  const out = J.judgeReplay(a, rep);
  assert.equal(out.partial, true);
  assert.equal(out.per[0].g, 'MAX');
  assert.equal(out.per[0].tailG, null);
  assert.equal(out.judgements, 1);
});

test('stable hit windows scale with rate but keep MAX fixed', () => {
  const base = J.windows(7, 0, 1), fast = J.windows(7, 0, 1.5);
  assert.equal(fast.MAX, 16);
  assert.ok(Math.abs(fast['300'] / base['300'] - 1.5) < 1e-9);
  assert.ok(J.windows(7, 16, 1)['300'] < base['300']);
  assert.ok(J.windows(7, 2, 1)['300'] > base['300']);
});
