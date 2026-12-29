// SPDX-License-Identifier: MIT
/* backstep, hide: the songs hidden from the backlog, one list per game in this browser. an entry is [song id, title]
   from the public song list, and hides a song only when both match. a write the browser refuses holds for the visit. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.backstep = Object.assign(root.backstep || {}, factory(root.backstep || {}));
})(typeof globalThis !== 'undefined' ? globalThis : this, function (bs) {
  'use strict';

  var PFX = bs.PFX,
    sset = bs.sset;

  var mem = {}; // game to its list, while the browser refuses to keep it

  function hideKey(game) { return PFX + 'set:' + game + ':hidden'; }
  function songKey(id, title) { return String(id) + '\n' + title; }

  // the game's list, read afresh: another tab may have changed it. anything that doesn't read is no list
  function hidden(game) {
    if (mem[game]) return mem[game];
    try {
      var v = JSON.parse(localStorage.getItem(hideKey(game)));
      if (!Array.isArray(v)) return [];
      return v.filter(function (e) { return Array.isArray(e) && e.length === 2 && typeof e[1] === 'string'; });
    } catch (e) { return []; }
  }
  // the list as a lookup for rows: song id and title
  function hideSet(list) {
    var o = {};
    list.forEach(function (e) { o[songKey(e[0], e[1])] = true; });
    return o;
  }
  function isHidden(set, row) { return !!set[songKey(row.song, row.title)]; }

  // false: the browser refused the write, and the list holds for this visit only
  function keep(game, list) {
    var ok;
    if (list.length) ok = sset(hideKey(game), JSON.stringify(list));
    else {
      try { localStorage.removeItem(hideKey(game)); ok = true; } catch (e) { ok = false; }
    }
    if (ok) delete mem[game];
    else mem[game] = list;
    return ok;
  }
  // song: {id, title}
  function without(game, song) {
    var k = songKey(song.id, song.title);
    return hidden(game).filter(function (e) { return songKey(e[0], e[1]) !== k; });
  }
  function hideSong(game, song) { return keep(game, without(game, song).concat([[song.id, song.title]])); }
  function showSong(game, song) { return keep(game, without(game, song)); }

  // "forget saved data": every game's list goes. the number of songs that show again
  function forgetHides() {
    var n = 0, seen = {};
    Object.keys(mem).forEach(function (g) { n += mem[g].length; seen[hideKey(g)] = true; });
    mem = {};
    try {
      for (var i = localStorage.length - 1; i >= 0; i--) {
        var k = localStorage.key(i);
        if (k.indexOf(PFX + 'set:') !== 0 || !/:hidden$/.test(k)) continue;
        if (!seen[k]) n += hidden(k.slice((PFX + 'set:').length, -':hidden'.length)).length;
        localStorage.removeItem(k);
      }
    } catch (e) {}
    return n;
  }

  return {
    hideKey: hideKey,
    hidden: hidden,
    hideSet: hideSet,
    isHidden: isHidden,
    hideSong: hideSong,
    showSong: showSong,
    forgetHides: forgetHides
  };
});
