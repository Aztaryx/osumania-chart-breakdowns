const test = require('node:test');
const assert = require('node:assert/strict');
const Store = require('../store.js');

test('map store round trips text in non-browser memory mode', async () => {
  await Store.putMap('abc', '[HitObjects]');
  assert.equal((await Store.getMap('abc')).text, '[HitObjects]');
});

test('profile store round trips a player profile', async () => {
  await Store.putProfile('test-player', { ceil: [1, 2] });
  assert.deepEqual((await Store.getProfile('test-player')).profile, { ceil: [1, 2] });
});
