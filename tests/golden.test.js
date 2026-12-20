const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../engine.js');
const { makeDemoOsu } = require('../demo.js');
const gold = require('./golden.json');
const svOnlyGold = require('./golden-sv-only.json');

test('default demo ratings match the committed BPM × SV golden file', () => {
  const a = E.analyze(E.parseOsu(makeDemoOsu()), 1);
  a.skills.forEach(skill => {
    assert.ok(Math.abs(skill.rating - gold[skill.id]) < 0.05, `${skill.id}: expected ${gold[skill.id]}, got ${skill.rating}`);
  });
});

test('SV-only mode preserves the original engine ratings', () => {
  const a = E.analyze(E.parseOsu(makeDemoOsu()), 1, { speedMode: 'sv' });
  a.skills.forEach(skill => {
    assert.ok(Math.abs(skill.rating - svOnlyGold[skill.id]) < 0.00001, `${skill.id}: expected ${svOnlyGold[skill.id]}, got ${skill.rating}`);
  });
});
