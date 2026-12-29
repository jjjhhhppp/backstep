// SPDX-License-Identifier: MIT
/* backstep, address: what the address holds (#game=…&source=…), read and written, and which game and source a link
   or a pick opens. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.backstep = Object.assign(root.backstep || {}, factory(root.backstep || {}));
})(typeof globalThis !== 'undefined' ? globalThis : this, function (bs) {
  'use strict';

  // the view in the address: #game=smx&source=smx-api&player=name&kind=wild&view=all&q=…; game, source and kind are
  // always written, empty values and the default view and sort are left out. mode: for a source with modes
  // ([{id, name}]), the one the address names, else its first; '' for a source without
  var ADDRESS_KEYS = ['game', 'source', 'mode', 'player', 'kind', 'also', 'view', 'q', 'lo', 'hi', 'smin', 'smax', 'backlog', 'among', 'below', 'bscore', 'sort', 'desc'];
  var VIEW_NAMES = ['backlog', 'all', 'hidden'];
  var SORT_KEYS = ['difficulty', 'title', 'artist', 'level', 'lamp', 'score', 'grade', 'bpm', 'genre', 'added'];

  function readAddress(h, kinds, def, modes) {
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

  function writeAddress(st, def) {
    var parts = [];
    ADDRESS_KEYS.forEach(function (k) {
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
    readAddress: readAddress,
    writeAddress: writeAddress
  };
});
