const test = require('node:test'), assert = require('node:assert'), crypto = require('crypto');
const md5 = require('../md5.js');

test('md5 matches node crypto around block boundaries', () => {
  [0, 1, 3, 55, 56, 57, 63, 64, 65, 119, 120, 1000, 70000].forEach(n => {
    const b = crypto.randomBytes(n);
    assert.strictEqual(md5(new Uint8Array(b)), crypto.createHash('md5').update(b).digest('hex'), 'length ' + n);
  });
});
