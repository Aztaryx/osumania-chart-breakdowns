/* MD5 of a Uint8Array, as lowercase hex. WebCrypto has no MD5, and replays identify maps by MD5. */
(function (root) {
  'use strict';
  var S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21], K = new Int32Array(64);
  for (var i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0;

  function md5(u8) {
    var n = u8.length, len = ((n + 8) >>> 6 << 6) + 64, buf = new Uint8Array(len);
    buf.set(u8); buf[n] = 0x80;
    var dv = new DataView(buf.buffer);
    dv.setUint32(len - 8, (n << 3) >>> 0, true);
    dv.setUint32(len - 4, Math.floor(n / 536870912), true);
    var a0 = 0x67452301, b0 = 0xefcdab89 | 0, c0 = 0x98badcfe | 0, d0 = 0x10325476;
    for (var o = 0; o < len; o += 64) {
      var M = new Int32Array(16), A = a0, B = b0, C = c0, D = d0, F, g, j;
      for (j = 0; j < 16; j++) M[j] = dv.getInt32(o + j * 4, true);
      for (j = 0; j < 64; j++) {
        if (j < 16)      { F = (B & C) | (~B & D); g = j; }
        else if (j < 32) { F = (D & B) | (~D & C); g = (5 * j + 1) % 16; }
        else if (j < 48) { F = B ^ C ^ D;          g = (3 * j + 5) % 16; }
        else             { F = C ^ (B | ~D);       g = (7 * j) % 16; }
        F = (F + A + K[j] + M[g]) | 0;
        A = D; D = C; C = B;
        var s = S[(j >> 4) * 4 + (j & 3)];
        B = (B + ((F << s) | (F >>> (32 - s)))) | 0;
      }
      a0 = (a0 + A) | 0; b0 = (b0 + B) | 0; c0 = (c0 + C) | 0; d0 = (d0 + D) | 0;
    }
    var out = '';
    [a0, b0, c0, d0].forEach(function (v) { for (var k = 0; k < 4; k++) out += ('0' + ((v >>> (k * 8)) & 255).toString(16)).slice(-2); });
    return out;
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = md5; else root.md5 = md5;
})(typeof self !== 'undefined' ? self : this);
