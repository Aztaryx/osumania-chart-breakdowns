/* Named pattern finder. Reads the engine's rows (chords) and returns spans you can list and jump to.
   Works in the browser (global ManiaPatterns) and in node. */
(function (root) {
  'use strict';

  var LABELS = { trill: 'Trill', roll: 'Roll', anchor: 'Anchor', minijack: 'Minijack', jack: 'Jack run', burst: 'Chord burst' };
  var CLOSE = 260;                                 // ms: rows further apart than this do not belong to one pattern

  function span(type, rows, i0, i1, extra) {
    var o = { type: type, i0: i0, i1: i1, t0: rows[i0].t, t1: rows[i1].t, rows: i1 - i0 + 1 };
    for (var k in extra) o[k] = extra[k];
    return o;
  }

  function findPatterns(a) {
    var rows = a.rows, N = rows.length, out = [], i, j;
    function tight(x) { return x > 0 && rows[x].t - rows[x - 1].t <= CLOSE; }

    // trill: two shapes taking turns (A B A B ...), at least 4 rows. Works for jumptrills as well.
    for (i = 0; i + 3 < N;) {
      j = i + 1;
      if (rows[i].mask === rows[j].mask || !tight(j)) { i++; continue; }
      while (j + 1 < N && tight(j + 1) && rows[j + 1].mask === rows[j - 1].mask) j++;
      if (j - i + 1 >= 4) { out.push(span('trill', rows, i, j, {})); i = j; } else i++;
    }

    // roll: single notes stepping one column at a time in one direction (0 1 2 3 0 1 ... or 3 2 1 0 ...), at least 5 notes
    function col(r) { return r.n === 1 ? Math.log2(r.mask) : -1; }
    for (i = 0; i + 4 < N;) {
      var c0 = col(rows[i]), c1 = col(rows[i + 1]), step = c0 < 0 || c1 < 0 ? 0 : (c1 - c0 + 4) % 4;
      if (step !== 1 && step !== 3 || !tight(i + 1)) { i++; continue; }
      j = i + 1;
      while (j + 1 < N && tight(j + 1) && col(rows[j + 1]) >= 0 && (col(rows[j + 1]) - col(rows[j]) + 4) % 4 === step) j++;
      if (j - i + 1 >= 5) { out.push(span('roll', rows, i, j, { dir: step === 1 ? 'right' : 'left' })); i = j; } else i++;
    }

    // jacks and minijacks: one column hit again and again. 2-3 hits is a minijack, 4+ is a jack run.
    for (var c = 0; c < 4; c++) {
      for (i = 0; i < N;) {
        if (!(rows[i].mask >> c & 1)) { i++; continue; }
        j = i;
        while (j + 1 < N && tight(j + 1) && (rows[j + 1].mask >> c & 1)) j++;
        var len = j - i + 1;
        if (len >= 2) out.push(span(len >= 4 ? 'jack' : 'minijack', rows, i, j, { col: c, hits: len }));
        i = j + 1;
      }
    }

    // anchor: one column hit every other row (X a X b X c X ...) while the rest of the hand moves, at least 4 hits
    for (c = 0; c < 4; c++) {
      for (i = 0; i + 6 < N;) {
        var hit = rows[i].mask >> c & 1, gap = rows[i + 1].mask >> c & 1;
        if (!hit || gap) { i++; continue; }
        j = i;
        while (j + 2 < N && tight(j + 1) && tight(j + 2) && (rows[j + 2].mask >> c & 1) && !(rows[j + 1].mask >> c & 1)) j += 2;
        if ((j - i) / 2 + 1 >= 4) { out.push(span('anchor', rows, i, j, { col: c })); i = j + 1; } else i++;
      }
    }

    // chord burst: four or more rows in a row that each have 2+ notes and sit within 150 ms of each other
    for (i = 0; i < N;) {
      if (rows[i].n < 2) { i++; continue; }
      j = i;
      while (j + 1 < N && rows[j + 1].n >= 2 && rows[j + 1].t - rows[j].t <= 150) j++;
      if (j - i + 1 >= 4) out.push(span('burst', rows, i, j, {}));
      i = j + 1;
    }

    out.sort(function (x, y) { return x.t0 - y.t0 || y.rows - x.rows; });
    return out;
  }

  function summarize(list) {
    var by = {};
    list.forEach(function (p) { var s = by[p.type] || (by[p.type] = { type: p.type, count: 0, rows: 0 }); s.count++; s.rows += p.rows; });
    return by;
  }

  var api = { findPatterns: findPatterns, summarize: summarize, LABELS: LABELS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ManiaPatterns = api;
})(typeof self !== 'undefined' ? self : this);
