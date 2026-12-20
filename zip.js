/* Minimal .osz (zip) reader. Only reads the central directory and inflates .osu entries. */
(function (root) {
  'use strict';
  function readZip(buf) {
    var u8 = new Uint8Array(buf), dv = new DataView(buf), e = -1, i;
    for (i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) { if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; } }
    if (e < 0) throw new Error('This file is not a valid .osz (zip) archive.');
    var total = dv.getUint16(e + 10, true), p = dv.getUint32(e + 16, true), out = [];
    for (i = 0; i < total; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      var method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      var nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), lho = dv.getUint32(p + 42, true);
      var name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nlen));
      out.push({ name: name, method: method, csize: csize, lho: lho });
      p += 46 + nlen + elen + clen;
    }
    return { u8: u8, dv: dv, entries: out };
  }
  async function extract(zip, ent) {
    var p = ent.lho, nlen = zip.dv.getUint16(p + 26, true), elen = zip.dv.getUint16(p + 28, true);
    var start = p + 30 + nlen + elen, data = zip.u8.subarray(start, start + ent.csize);
    if (ent.method === 0) return data;
    if (ent.method !== 8) throw new Error('Unsupported zip compression in ' + ent.name);
    var stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  async function readOsz(buf) {
    var zip = readZip(buf), out = [];
    var osus = zip.entries.filter(function (x) { return /\.osu$/i.test(x.name); });
    var all = zip.entries, decoded = [];
    for (var i = 0; i < osus.length; i++) {
      var text = new TextDecoder('utf-8').decode(await extract(zip, osus[i]));
      var m = text.match(/^AudioFilename:\s*(.+)\s*$/mi), audio = null;
      if (m) {
        var wanted = m[1].trim().replace(/\\/g, '/').toLowerCase();
        var ent = all.find(function (x) { return x.name.replace(/\\/g, '/').toLowerCase() === wanted || x.name.split('/').pop().toLowerCase() === wanted.split('/').pop(); });
        if (ent) audio = await extract(zip, ent);
      }
      decoded.push({ name: osus[i].name, text: text, audioBytes: audio, audioName: m ? m[1].trim() : '' });
    }
    return decoded;
  }
  var api = { readOsz: readOsz };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ManiaZip = api;
})(typeof self !== 'undefined' ? self : this);
