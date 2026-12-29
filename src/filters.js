// SPDX-License-Identifier: MIT
/* backstep, filters: sorting, searching and filtering rows, and the random pick. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.backstep = Object.assign(root.backstep || {}, factory(root.backstep || {}));
})(typeof globalThis !== 'undefined' ? globalThis : this, function (bs) {
  'use strict';

  var LAMPS = bs.LAMPS;

  // one row at random; rnd() gives [0, 1)
  function pick(rows, rnd) {
    if (!rows.length) return null;
    return rows[Math.min(rows.length - 1, Math.floor(rnd() * rows.length))];
  }

  function topBpm(s) {
    var n = String(s || '').match(/\d+(?:\.\d+)?/g);
    return n ? Math.max.apply(null, n.map(Number)) : null;
  }

  var collator = typeof Intl !== 'undefined'
    ? new Intl.Collator(undefined, { sensitivity: 'base', numeric: true }) : null;
  function cmpText(a, b) {
    return collator ? collator.compare(a, b) : a < b ? -1 : a > b ? 1 : 0;
  }

  // unknown values last both ways; ties by title, then artist. gradeRank: grade id to its place, best first
  function sortRows(rows, key, desc, gradeRank) {
    var get = key === 'level' || key === 'score' ? function (r) { return r[key] === undefined ? null : r[key]; }
      : key === 'bpm' ? function (r) { return topBpm(r.bpm); }
      : key === 'lamp' ? function (r) { return LAMPS.indexOf(r.lamp); }
      : key === 'grade' ? function (r) {
        if (r.grade === null || r.grade === undefined) return null;
        return gradeRank && gradeRank[r.grade] !== undefined ? -gradeRank[r.grade] : null;
      }
      : function (r) { return r[key] || null; };
    var num = key === 'level' || key === 'bpm' || key === 'score' || key === 'lamp' || key === 'grade';
    return rows.slice().sort(function (a, b) {
      var x = get(a), y = get(b);
      if (x === null || y === null) {
        if (x !== y) return x === null ? 1 : -1;
      } else {
        var c = num ? x - y : cmpText(x, y);
        if (c) return desc ? -c : c;
      }
      return cmpText(a.title, b.title) || cmpText(a.artist, b.artist);
    });
  }

  function fold(s) {
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  }

  function num(v) {
    return v === '' || v === null || v === undefined || isNaN(v) ? null : +v;
  }

  // every word in title, artist or genre; a level or score bound drops charts without one. the backlog is not here
  // (backlog.js)
  function filterRows(rows, query, min, max, opts) {
    var words = fold(query).split(/\s+/).filter(Boolean);
    var lo = num(min), hi = num(max);
    var o = opts || {};
    var smin = num(o.smin), smax = num(o.smax);
    return rows.filter(function (r) {
      if (smin !== null || smax !== null) {
        if (r.score === null || r.score === undefined) return false;
        if (smin !== null && r.score < smin) return false;
        if (smax !== null && r.score > smax) return false;
      }
      if (lo !== null || hi !== null) {
        if (r.level === null) return false;
        if (lo !== null && r.level < lo) return false;
        if (hi !== null && r.level > hi) return false;
      }
      var hay = fold(r.title + ' ' + r.artist + ' ' + r.genre);
      return words.every(function (w) { return hay.indexOf(w) >= 0; });
    });
  }

  return {
    pick: pick,
    topBpm: topBpm,
    sortRows: sortRows,
    filterRows: filterRows
  };
});
