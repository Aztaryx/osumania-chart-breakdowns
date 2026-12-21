/* osu!mania .osr reader. Needs an LZMA decoder (vendor/lzma-d-min.js) for the key frames.
   Works in the browser (global ManiaReplay) and in node. */
(function (root) {
  'use strict';

  var MODS = { NF: 1, EZ: 2, HD: 8, HR: 16, DT: 64, HT: 256, NC: 512, FL: 1024, RANDOM: 1 << 21, MIRROR: 1 << 30 };

  function Reader(buf) {
    this.u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    this.dv = new DataView(this.u8.buffer, this.u8.byteOffset, this.u8.byteLength);
    this.p = 0;
  }
  Reader.prototype.byte = function () { return this.dv.getUint8(this.p++); };
  Reader.prototype.short = function () { var v = this.dv.getUint16(this.p, true); this.p += 2; return v; };
  Reader.prototype.int = function () { var v = this.dv.getInt32(this.p, true); this.p += 4; return v; };
  Reader.prototype.long = function () { var v = this.dv.getBigUint64(this.p, true); this.p += 8; return v; };
  Reader.prototype.string = function () {            // 0x00 = empty, 0x0b = ULEB128 length + UTF-8
    var m = this.byte();
    if (m === 0) return '';
    if (m !== 0x0b) throw new Error('This does not look like a valid .osr file.');
    var len = 0, shift = 0, b;
    do { b = this.byte(); len |= (b & 0x7f) << shift; shift += 7; } while (b & 0x80);
    var s = new TextDecoder().decode(this.u8.subarray(this.p, this.p + len));
    this.p += len;
    return s;
  };

  function parseOsr(buf) {
    var r = new Reader(buf), h = {};
    h.mode = r.byte();
    h.version = r.int();
    h.mapMd5 = r.string();
    h.player = r.string();
    h.replayMd5 = r.string();
    // header order is 300, 100, 50, geki, katu, miss. In mania geki = MAX (320) and katu = 200.
    h.n300 = r.short(); h.n100 = r.short(); h.n50 = r.short();
    h.nMax = r.short(); h.n200 = r.short(); h.nMiss = r.short();
    h.score = r.int();
    h.maxCombo = r.short();
    h.perfect = r.byte();
    h.mods = r.int();
    h.lifeBarGraph = r.string();                     // time|health samples; useful for partial/failed legacy replays
    h.date = new Date(Number(r.long() / 10000n) - 62135596800000);   // .NET ticks -> unix ms
    var n = r.int();
    if (n < 0 || r.p + n > r.u8.length) throw new Error('Replay data is truncated.');
    h.data = r.u8.subarray(r.p, r.p + n);            // LZMA stream of key frames
    h.trailing = r.u8.subarray(r.p + n);             // online score id, then (lazer only) a score-info block
    if (h.mode !== 3) throw new Error('This replay is not osu!mania.');
    h.rate = (h.mods & (MODS.DT | MODS.NC)) ? 1.5 : (h.mods & MODS.HT) ? 0.75 : 1;
    h.isLazer = h.version >= 30000000;               // stable versions look like 20xxxxxx
    h.lazer = null;
    return h;
  }

  function inflate(data) {                           // LZMA wants a callback, so wrap it
    return new Promise(function (ok, bad) {
      var L = root.LZMA;
      if (!L && typeof require !== 'undefined') {
        var bundled = require('./vendor/lzma-d-min.js');
        L = bundled.LZMA || bundled;
      }
      if (!L) return bad(new Error('LZMA decoder is not loaded.'));
      L.decompress(data, function (text, err) {
        if (err || typeof text !== 'string') bad(new Error('Could not decompress the replay data.'));
        else ok(text);
      });
    });
  }

  // "w|x|y|z,w|x|y|z,..." where w is ms since the previous frame and x is the key bitmask (bit 0 = leftmost column).
  // The last frame has w = -12345 and carries the random seed, so it is skipped.
  function decodeFrames(text) {
    var out = [], t = 0, parts = text.split(',');
    for (var i = 0; i < parts.length; i++) {
      if (!parts[i]) continue;
      var f = parts[i].split('|');
      if (f.length < 4) continue;
      var w = +f[0];
      if (w === -12345) continue;
      t += w;
      out.push({ t: t, keys: (+f[1]) & 15 });        // & 15: only the four 4K bits. The opening skip frames have bit 8 set.
    }
    return out;
  }

  // turn key states into press and release times per column
  function keyEvents(frames) {
    var down = [[], [], [], []], up = [[], [], [], []], prev = 0;
    frames.forEach(function (f) {
      for (var c = 0; c < 4; c++) {
        var now = (f.keys >> c) & 1, was = (prev >> c) & 1;
        if (now && !was) down[c].push(f.t); else if (!now && was) up[c].push(f.t);
      }
      prev = f.keys;
    });
    return { down: down, up: up };
  }

  // lazer, version >= 30000001: after the key frames comes an 8-byte online score id, then an int length and an LZMA
  // stream holding JSON (client_version, mods with settings, statistics, ...). Layout read from a real lazer replay.
  async function readLazerBlock(h) {
    var t = h.trailing;
    if (!h.isLazer || !t || t.length < 13) return null;
    var dv = new DataView(t.buffer, t.byteOffset, t.byteLength), len = dv.getInt32(8, true);
    if (len <= 0 || 12 + len > t.length) return null;
    try { return JSON.parse(await inflate(t.subarray(12, 12 + len))); } catch (e) { return null; }
  }

  // Custom rates are not in the legacy mod int. Lazer keeps them as mod settings (speed_change). The setting name is
  // an assumption until a replay with a custom rate has been checked.
  function rateFromLazerMods(mods, fallback) {
    var rate = null;
    (mods || []).forEach(function (m) {
      var sc = m && m.settings && m.settings.speed_change, ac = m && m.acronym;
      if (typeof sc === 'number' && sc > 0) rate = sc;
      else if (rate === null && (ac === 'DT' || ac === 'NC')) rate = 1.5;
      else if (rate === null && (ac === 'HT' || ac === 'DC')) rate = 0.75;
    });
    return rate === null ? fallback : rate;
  }

  async function loadReplay(buf) {
    var header = parseOsr(buf);
    header.lazer = await readLazerBlock(header);
    if (header.lazer && Array.isArray(header.lazer.mods)) header.rate = rateFromLazerMods(header.lazer.mods, header.rate);
    var frames = decodeFrames(await inflate(header.data)), ev = keyEvents(frames);
    var duration = frames.length ? frames[frames.length - 1].t : 0;
    return { header: header, down: ev.down, up: ev.up, frames: frames, duration: duration, partial: false };
  }

  var api = { parseOsr: parseOsr, rateFromLazerMods: rateFromLazerMods, decodeFrames: decodeFrames, keyEvents: keyEvents, loadReplay: loadReplay, MODS: MODS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ManiaReplay = api;
})(typeof self !== 'undefined' ? self : this);
