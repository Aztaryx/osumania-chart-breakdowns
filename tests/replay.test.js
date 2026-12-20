/* Builds a fake .osr from the demo chart, then reads it back through replay.js and judge.js.
   Needs the xz command (to make an LZMA stream). Uses the bundled decoder. Skipped without xz. */
const test = require('node:test'), assert = require('node:assert');
const { execSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const E = require('../engine.js'), { makeDemoOsu } = require('../demo.js');
const R = require('../replay.js'), J = require('../judge.js');

let hasXz = true;
try { execSync('xz --version', { stdio: 'ignore' }); } catch (e) { hasXz = false; }

function buildOsr(frames) {
  const tmp = path.join(os.tmpdir(), 'mania-test-' + process.pid + '.txt');
  fs.writeFileSync(tmp, frames.join(','));
  const data = execSync('xz --format=lzma -k -f -c ' + tmp, { maxBuffer: 1 << 26 });
  const parts = [];
  const w8 = v => parts.push(Buffer.from([v]));
  const w16 = v => { const b = Buffer.alloc(2); b.writeUInt16LE(v); parts.push(b); };
  const w32 = v => { const b = Buffer.alloc(4); b.writeInt32LE(v); parts.push(b); };
  const ws = s => { if (!s) return w8(0); w8(0x0b); w8(s.length); parts.push(Buffer.from(s)); };
  w8(3); w32(20240101); ws('mapmd5'); ws('tester'); ws('replaymd5');
  for (let i = 0; i < 6; i++) w16(0);
  w32(0); w16(0); w8(0); w32(0); ws('');
  const ticks = Buffer.alloc(8); ticks.writeBigUInt64LE(638000000000000000n); parts.push(ticks);
  w32(data.length); parts.push(data);
  return new Uint8Array(Buffer.concat(parts));
}

// presses for every note (optionally skipping some), released on time for long notes
function framesFor(a, skip, jitter) {
  const ev = [];
  a.notes.forEach((n, i) => {
    if (skip(i)) return;
    const j = jitter(i);
    ev.push([n.to + j, n.col, 1]);
    ev.push([(n.ln ? Math.round(n.e * a.rate) : n.to + 40) + j, n.col, 0]);
  });
  ev.sort((x, y) => x[0] - y[0] || x[2] - y[2]);
  const frames = ['0|256|-500|0', '-1|256|-500|0'];
  let mask = 0, t = -1;
  ev.forEach(([tt, c, d]) => { mask = d ? mask | 1 << c : mask & ~(1 << c); frames.push((tt - t) + '|' + mask + '|0|0'); t = tt; });
  frames.push('-12345|0|0|1234');
  return frames;
}

test('a perfect replay judges as all MAX', { skip: !hasXz }, async () => {
  const a = E.analyze(E.parseOsu(makeDemoOsu()), 1);
  const rep = await R.loadReplay(buildOsr(framesFor(a, () => false, () => 0)));
  const r = J.judgeReplay(a, rep);
  assert.strictEqual(r.counts.MAX, a.notes.length);
  assert.strictEqual(r.acc, 1);
});

test('skipped notes become misses and every note lands in a bin', { skip: !hasXz }, async () => {
  const a = E.analyze(E.parseOsu(makeDemoOsu()), 1);
  const rep = await R.loadReplay(buildOsr(framesFor(a, i => i % 5 === 0, i => (i * 7) % 21 - 10)));
  const r = J.judgeReplay(a, rep);
  const total = Object.values(r.counts).reduce((s, x) => s + x, 0);
  assert.strictEqual(total, a.notes.length);
  assert.ok(r.counts.miss >= Math.floor(a.notes.length / 5), 'at least the skipped notes are misses');
  const bins = J.binOutcomes(a, r.per);
  assert.strictEqual(bins.n.reduce((s, x) => s + x, 0), a.notes.length);
});

test('header fields come through', { skip: !hasXz }, async () => {
  const a = E.analyze(E.parseOsu(makeDemoOsu()), 1);
  const rep = await R.loadReplay(buildOsr(framesFor(a, () => false, () => 0)));
  assert.strictEqual(rep.header.player, 'tester');
  assert.strictEqual(rep.header.mapMd5, 'mapmd5');
  assert.strictEqual(rep.header.rate, 1);
});
