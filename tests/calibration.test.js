const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../engine.js');
const C = require('../calibration.js');
const { makeDemoOsu } = require('../demo.js');

test('calibration fits five class reference values from trusted chart ranks', () => {
  const parsed = E.parseOsu(makeDemoOsu());
  const result = C.fit([
    { parsed, rank: 1, label: 'easy' },
    { parsed, rank: 2, label: 'middle' },
    { parsed, rank: 3, label: 'hard' }
  ], E);
  assert.equal(result.charts, 3);
  E.CLASS_IDS.forEach(id => assert.ok(result.refs[id] > 0));
  assert.equal(result.order.length, 3);
});

test('calibration rejects too little reference data', () => {
  assert.throws(() => C.fit([], E), /at least three/);
});
