/* Small IndexedDB store for map text, replay/profile records, recent charts and preferences.
   Falls back to a process-local memory store in Node for deterministic tests. */
(function (root) {
  'use strict';
  var NAMES = ['maps', 'plays', 'profiles', 'recentCharts', 'settings', 'library', 'playCache'];
  var memory = { maps: {}, plays: {}, profiles: {}, recentCharts: {}, settings: {}, library: {}, playCache: {} }, dbPromise = null;
  function open() {
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      // Open whatever version exists (another copy of the app may have raised it); upgrade only if a store is missing.
      function attempt(version) {
        var req = version ? indexedDB.open('mania-breakdown-v1', version) : indexedDB.open('mania-breakdown-v1');
        req.onupgradeneeded = function () {
          var db = req.result;
          NAMES.forEach(function (name) { if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' }); });
        };
        req.onsuccess = function () {
          var db = req.result;
          if (NAMES.some(function (name) { return !db.objectStoreNames.contains(name); })) { db.close(); attempt(db.version + 1); return; }
          db.onversionchange = function () { db.close(); dbPromise = null; };
          resolve(db);
        };
        req.onerror = function () { dbPromise = null; reject(req.error); };
      }
      attempt();
    });
    return dbPromise;
  }
  function request(store, mode, action) {
    return open().then(function (db) {
      if (!db) return action(memory[store], null);
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(store, mode), os = tx.objectStore(store), result;
        try { result = action(os, resolve); } catch (e) { reject(e); }
        tx.onerror = function () { reject(tx.error); };
        if (result && result.onsuccess !== undefined) {
          result.onsuccess = function () { resolve(result.result); };
          result.onerror = function () { reject(result.error); };
        }
      });
    });
  }
  function put(store, value) {
    return open().then(function (db) {
      if (!db) { memory[store][value.id] = value; return value; }
      return request(store, 'readwrite', function (os) { return os.put(value); }).then(function () { return value; });
    });
  }
  function get(store, id) { return open().then(function (db) { if (!db) return memory[store][id] || null; return request(store, 'readonly', function (os) { return os.get(id); }); }); }
  function all(store) { return open().then(function (db) { if (!db) return Object.keys(memory[store]).map(function (k) { return memory[store][k]; }); return request(store, 'readonly', function (os) { return os.getAll(); }); }); }

  function bytesOf(value) {
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    if (Array.isArray(value)) return new Uint8Array(value);
    return new Uint8Array(0);
  }
  function toBase64(value) {
    var bytes = bytesOf(value), binary = '', step = 0x8000;
    for (var i = 0; i < bytes.length; i += step) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
    if (typeof btoa === 'function') return btoa(binary);
    if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
    throw new Error('Base64 encoding is unavailable in this environment.');
  }
  function fromBase64(value) {
    var binary;
    if (typeof atob === 'function') binary = atob(value);
    else if (typeof Buffer !== 'undefined') binary = Buffer.from(value, 'base64').toString('binary');
    else throw new Error('Base64 decoding is unavailable in this environment.');
    var out = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out.buffer;
  }

  function remove(store, id) {
    return open().then(function (db) {
      if (!db) { delete memory[store][id]; return; }
      return request(store, 'readwrite', function (os) { return os.delete(id); });
    });
  }
  function clear(store) {
    return open().then(function (db) {
      if (!db) { memory[store] = {}; return; }
      return request(store, 'readwrite', function (os) { return os.clear(); });
    });
  }
  var api = {
    putMap: function (md5, text) { return put('maps', { id: md5, md5: md5, text: text }); },
    getMap: function (md5) { return get('maps', md5); },
    listMaps: function () { return all('maps'); },
    removeMap: function (md5) { return remove('maps', md5); },
    putLibrary: function (entry) { return put('library', Object.assign({ id: entry.md5, addedAt: new Date().toISOString() }, entry)); },
    getLibrary: function (md5) { return get('library', md5); },
    listLibrary: function () { return all('library'); },
    removeLibrary: function (md5) { return remove('library', md5); },
    clearLibrary: function () { return clear('library'); },
    putPlayCache: function (id, entry) { return put('playCache', Object.assign({ id: id }, entry)); },
    getPlayCache: function (id) { return get('playCache', id); },
    clearPlayCache: function () { return clear('playCache'); },
    storageStats: function () {
      return Promise.all([all('maps'), all('library'), all('plays'), all('playCache'), all('profiles'), all('recentCharts')]).then(function (sets) {
        var est = (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.estimate) ? navigator.storage.estimate().catch(function () { return null; }) : Promise.resolve(null);
        return est.then(function (q) {
          return { maps: sets[0].length, library: sets[1].length, plays: sets[2].length, cachedPlays: sets[3].length, profiles: sets[4].length, recentCharts: sets[5].length, usageBytes: q && q.usage || 0, quotaBytes: q && q.quota || 0 };
        });
      });
    },
    putPlay: function (play) { return put('plays', Object.assign({ id: play.replayMd5 || (play.player + '-' + play.date), excludeFit: false }, play)); },
    listPlays: function () { return all('plays'); },
    getPlay: function (id) { return get('plays', id); },
    updatePlay: function (id, patch) { return get('plays', id).then(function (p) { if (!p) return null; Object.keys(patch).forEach(function (k) { p[k] = patch[k]; }); return put('plays', p); }); },
    removePlay: function (id) { return remove('plays', id); },
    putProfile: function (player, profile) { return put('profiles', { id: player, player: player, profile: profile }); },
    getProfile: function (player) { return get('profiles', player); },
    listProfiles: function () { return all('profiles'); },
    putRecentChart: function (chart) { return put('recentCharts', Object.assign({ id: chart.md5, openedAt: new Date().toISOString() }, chart)); },
    listRecentCharts: function () { return all('recentCharts').then(function (xs) { return xs.sort(function (a, b) { return String(b.openedAt).localeCompare(String(a.openedAt)); }); }); },
    putSetting: function (key, value) { return put('settings', { id: key, value: value }); },
    getSetting: function (key, fallback) { return get('settings', key).then(function (x) { return x ? x.value : fallback; }); },
    exportAll: function () {
      return Promise.all(NAMES.map(function (name) { return all(name); })).then(function (sets) {
        var out = { format: 'mania-breakdown-backup', version: 3, exportedAt: new Date().toISOString() };
        NAMES.forEach(function (name, i) {
          out[name] = sets[i].map(function (item) {
            var copy = Object.assign({}, item);
            if (name === 'plays' && copy.osr) { copy.osrBase64 = toBase64(copy.osr); delete copy.osr; }
            return copy;
          });
        });
        return out;
      });
    },
    importAll: function (data) {
      if (!data || data.format !== 'mania-breakdown-backup' || !Array.isArray(data.plays) || !Array.isArray(data.maps)) return Promise.reject(new Error('This is not a supported Mania Breakdown backup.'));
      return open().then(function (db) {
        var jobs = [];
        NAMES.forEach(function (name) {
          (data[name] || []).forEach(function (item) {
            var copy = Object.assign({}, item);
            if (name === 'plays' && copy.osrBase64) { copy.osr = fromBase64(copy.osrBase64); delete copy.osrBase64; }
            jobs.push(put(name, copy));
          });
        });
        return Promise.all(jobs);
      });
    }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ManiaStore = api;
})(typeof self !== 'undefined' ? self : this);
