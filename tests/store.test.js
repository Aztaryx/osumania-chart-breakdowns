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

test('settings and recent charts round trip', async () => {
  await Store.putSetting('speedMode', 'sv');
  await Store.putRecentChart({ md5: 'recent-1', title: 'Recent song' });
  assert.equal(await Store.getSetting('speedMode', 'bpm*sv'), 'sv');
  assert.equal((await Store.listRecentCharts())[0].title, 'Recent song');
});

test('full backup preserves replay bytes and restores all stores', async () => {
  await Store.putPlay({ replayMd5: 'backup-play', player: 'backup-user', date: '2026-12-21', osr: new Uint8Array([0, 1, 2, 254]).buffer, osu: 'chart' });
  const backup = await Store.exportAll();
  const saved = backup.plays.find(x => x.id === 'backup-play');
  assert.equal(typeof saved.osrBase64, 'string');
  assert.equal('osr' in saved, false);
  await Store.importAll(backup);
  const play = await Store.getPlay('backup-play');
  assert.deepEqual(Array.from(new Uint8Array(play.osr)), [0, 1, 2, 254]);
});
