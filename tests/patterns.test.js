const test = require('node:test'), assert = require('node:assert');
const P = require('../patterns.js');

function rowsFrom(cols, step) {
  return cols.map((c, i) => ({ t: i * (step || 100), mask: [].concat(c).reduce((m, x) => m | 1 << x, 0), n: [].concat(c).length }));
}
function types(cols) { return P.findPatterns({ rows: rowsFrom(cols) }).map(p => p.type); }

test('trill',    () => assert.ok(types([0, 1, 0, 1, 0, 1]).includes('trill')));
test('roll',     () => assert.ok(types([0, 1, 2, 3, 0, 1, 2]).includes('roll')));
test('roll left', () => assert.ok(types([3, 2, 1, 0, 3, 2, 1]).includes('roll')));
test('minijack', () => assert.ok(types([1, 1, 1, 0, 2]).includes('minijack')));
test('jack run', () => assert.ok(types([2, 2, 2, 2, 2, 2]).includes('jack')));
test('anchor',   () => assert.ok(types([0, 1, 0, 2, 0, 3, 0, 1, 0]).includes('anchor')));
test('burst',    () => assert.ok(types([[0, 1], [2, 3], [0, 1], [2, 3], [1, 2]]).includes('burst')));
test('slow rows are not one pattern', () => {
  assert.deepStrictEqual(P.findPatterns({ rows: rowsFrom([0, 1, 0, 1, 0, 1], 400) }).filter(p => p.type === 'trill'), []);
});
test('jumptrill is labelled separately from single-note trills', () => {
  const x = P.findPatterns({ rows: rowsFrom([[0, 2], [1, 3], [0, 2], [1, 3], [0, 2]]) });
  assert.ok(x.some(p => p.type === 'jumptrill'));
});
test('split trills alternate hands', () => {
  const x = P.findPatterns({ rows: rowsFrom([0, 2, 0, 2, 0]) });
  assert.ok(x.some(p => p.type === 'splittrill'));
});
test('gluts are repeated multi-note chords', () => {
  const x = P.findPatterns({ rows: rowsFrom([[0, 1], [0, 1], [0, 1], [2, 3]]) });
  assert.ok(x.some(p => p.type === 'glut'));
});
test('shields hold both outer columns while inner shapes change', () => {
  const x = P.findPatterns({ rows: rowsFrom([[0, 3], [0, 1, 3], [0, 2, 3], [0, 1, 2, 3]]) });
  assert.ok(x.some(p => p.type === 'shield'));
});
test('inverse recognises a mirrored four-row phrase', () => {
  const x = P.findPatterns({ rows: rowsFrom([0, 3, 3, 0]) });
  assert.ok(x.some(p => p.type === 'inverse'));
});
