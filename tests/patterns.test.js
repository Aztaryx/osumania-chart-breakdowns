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
