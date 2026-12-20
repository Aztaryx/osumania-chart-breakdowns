/* Small IndexedDB store for map text and replay/profile records. Falls back to memory in Node. */
(function (root) {
  'use strict';
  var memory = { maps: {}, plays: {}, profiles: {} }, dbPromise = null;
  function open() {
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      var req = indexedDB.open('mania-breakdown-v1', 1);
      req.onupgradeneeded = function () { var db = req.result; ['maps','plays','profiles'].forEach(function (name) { if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' }); }); };
      req.onsuccess = function () { resolve(req.result); }; req.onerror = function () { reject(req.error); };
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
        if (result && result.onsuccess !== undefined) { result.onsuccess = function () { resolve(result.result); }; result.onerror = function () { reject(result.error); }; }
      });
    });
  }
  function put(store, value) { return open().then(function(db){ if(!db){memory[store][value.id]=value;return value;} return request(store,'readwrite',function(os){return os.put(value);}); }); }
  function get(store, id) { return open().then(function(db){ if(!db)return memory[store][id]||null; return request(store,'readonly',function(os){return os.get(id);}); }); }
  function all(store) { return open().then(function(db){ if(!db)return Object.keys(memory[store]).map(function(k){return memory[store][k];}); return request(store,'readonly',function(os){return os.getAll();}); }); }
  var api = { putMap: function (md5, text) { return put('maps', {id:md5,md5:md5,text:text}); }, getMap: function (md5) { return get('maps',md5); },
    putPlay: function (play) { return put('plays', Object.assign({id:play.replayMd5 || (play.player+'-'+play.date)},play)); }, listPlays: function () { return all('plays'); },
    putProfile: function (player, profile) { return put('profiles',{id:player,player:player,profile:profile}); }, getProfile: function (player) { return get('profiles',player); } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ManiaStore = api;
})(typeof self !== 'undefined' ? self : this);
