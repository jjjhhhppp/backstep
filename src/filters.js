// SPDX-License-Identifier: MIT
/* backstep, filters: sorting, searching and filtering rows, the random pick, and the filters in the address. */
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

  // every word in title, artist or genre; a level or score bound drops charts without one. the backlog is not here (model.js)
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

  // the view in the address: #game=smx&source=smx-api&player=name&kind=wild&view=all&q=…; game, source and kind are
  // always written, empty values and the default view and sort are left out. mode: for a source with modes
  // ([{id, name}]), the one the address names, else its first; '' for a source without
  var STATE = ['game', 'source', 'mode', 'player', 'kind', 'also', 'view', 'q', 'lo', 'hi', 'smin', 'smax', 'backlog', 'among', 'below', 'bscore', 'sort', 'desc'];
  var VIEW_NAMES = ['backlog', 'all', 'hidden'];
  var SORT_KEYS = ['difficulty', 'title', 'artist', 'level', 'lamp', 'score', 'grade', 'bpm', 'genre', 'added'];

  function readState(h, kinds, def, modes) {
    var out = {};
    String(h || '').replace(/^#/, '').split('&').forEach(function (p) {
      var i = p.indexOf('=');
      if (i > 0) {
        try { out[p.slice(0, i)] = decodeURIComponent(p.slice(i + 1)); } catch (e) {}
      }
    });
    var s = function (k) { return out[k] === undefined ? '' : out[k]; };
    var kind = kinds.indexOf(out.kind) >= 0 ? out.kind : def;
    var ids = (modes || []).map(function (m) { return m.id; });
    return {
      mode: ids.indexOf(out.mode) >= 0 ? out.mode : ids[0] || '',
      game: s('game'),
      source: out.source === undefined ? null : out.source, // null: the link names none; '': none is picked yet
      player: s('player'),
      kind: kind,
      also: s('also').split(',').filter(function (k) { return kinds.indexOf(k) >= 0 && k !== kind; }),
      view: VIEW_NAMES.indexOf(out.view) < 0 ? 'backlog' : out.view,
      q: s('q'), lo: s('lo'), hi: s('hi'), smin: s('smin'), smax: s('smax'),
      backlog: s('backlog'),
      among: ['played', 'cleared'].indexOf(out.among) >= 0 ? out.among : '',
      below: s('below'), bscore: s('bscore'),
      sort: SORT_KEYS.indexOf(out.sort) >= 0 ? out.sort : 'title',
      desc: out.desc === '1'
    };
  }

  function writeState(st, def) {
    var parts = [];
    STATE.forEach(function (k) {
      var v = st[k];
      if (k === 'also') v = (v || []).filter(function (x) { return x !== st.kind; }).join(',');
      if (k === 'view' && v === 'backlog') v = '';
      if (k === 'sort' && v === 'title') v = '';
      if (k === 'desc') v = v ? '1' : '';
      if (v === undefined || v === null || v === '') return;
      parts.push(k + '=' + encodeURIComponent(v));
    });
    return '#' + parts.join('&');
  }

  // which game to open: the one the address names; null: the chooser waits with nothing picked
  function chooseGame(asked, games) {
    var has = function (id) { return games.some(function (g) { return g.id === id; }); };
    if (asked) {
      if (has(asked)) return { id: asked, note: '' };
      return { id: null, note: 'this link is for a game backstep doesn\'t have (' + asked + '); pick one of ' +
        games.map(function (g) { return g.name; }).join(', ') + '.' };
    }
    return { id: null, note: '' };
  }

  // which of a game's sources opens. asked: the address's source. null: the link names none (a link from before
  // sources), and the game's first opens. '': the game was picked on the page, so several sources wait for a pick.
  // a game's only source is always picked. id null: the source step waits
  function noSource(asked, game) {
    return 'this link is for a source ' + game.name + ' doesn\'t have (' + asked + ')';
  }
  function chooseSource(asked, game) {
    var ids = game.sources;
    if (asked && ids.indexOf(asked) >= 0) return { id: asked, note: '' };
    if (ids.length === 1) return { id: ids[0], note: asked ? noSource(asked, game) + '.' : '' };
    if (asked === null) return { id: ids[0], note: '' };
    return { id: null, note: asked ? noSource(asked, game) + '; pick one.' : '' };
  }

  // the address a pick on the page makes: the game, and its source or none yet. nothing else, so the player and the
  // list are gone with the old source
  function pickHash(game, source) {
    return '#game=' + encodeURIComponent(game) + '&source=' + encodeURIComponent(source || '');
  }

  // a source is open (open: its game and id) and the address changed. 'reload': it names another game backstep has, or
  // another source of the open game, and a fresh page opens it. 'fix': it names a game or source backstep doesn't
  // have (the note says so), or leaves one out: the open source stays and the address is put right. else 'stay'
  function hashOpen(st, open, games) {
    var g = games.filter(function (x) { return x.id === (st.game || open.game); })[0];
    if (!g) return { act: 'fix', note: 'this link is for a game backstep doesn\'t have (' + st.game + ').' };
    if (g.id !== open.game) return { act: 'reload', note: '' };
    if (st.source && st.source !== open.id) {
      return g.sources.indexOf(st.source) >= 0 ? { act: 'reload', note: '' } : { act: 'fix', note: noSource(st.source, g) + '.' };
    }
    return { act: st.game && st.source ? 'stay' : 'fix', note: '' };
  }

  return {
    chooseGame: chooseGame,
    chooseSource: chooseSource,
    pickHash: pickHash,
    hashOpen: hashOpen,
    pick: pick,
    topBpm: topBpm,
    sortRows: sortRows,
    filterRows: filterRows,
    readState: readState,
    writeState: writeState
  };
});
