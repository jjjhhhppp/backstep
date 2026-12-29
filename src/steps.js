// SPDX-License-Identifier: MIT
/* backstep, steps: the two steps before the search: the game chooser, then the game's sources. a pick or the address
   opens a source, and the page (page.js) takes it from there. neither choice is stored. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.backstep = Object.assign(root.backstep || {}, factory(root.backstep || {}));
})(typeof globalThis !== 'undefined' ? globalThis : this, function (bs) {
  'use strict';

  var $ = bs.byId,
    el = bs.el,
    readAddress = bs.readAddress,
    chooseGame = bs.chooseGame,
    chooseSource = bs.chooseSource,
    pickHash = bs.pickHash,
    creditParts = bs.creditParts,
    fileIntro = bs.fileIntro,
    onColour = bs.onColour,
    start = bs.start,
    PFX = bs.PFX;

  var games = [];  // the chooser's list
  var open = null; // the id of the source the search runs on
  var turn = 0;    // counts the games shown: a source file that arrives for an earlier pick is dropped

  // a file of the page's own, with a timeout like any request
  function getStatic(u) {
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 30000);
    return fetch(u, ctl ? { signal: ctl.signal } : {}).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (d) { clearTimeout(timer); return d; }, function (e) { clearTimeout(timer); throw e; });
  }

  // one choice of a step: a radio button in a card
  function card(group, value, text, onPick) {
    var lab = el('label', 'game');
    var r = lab.appendChild(el('input'));
    r.type = 'radio';
    r.name = group;
    r.value = value;
    r.addEventListener('change', onPick);
    lab.appendChild(el('span', '', text));
    return lab;
  }

  // step one: the games. the one the address names opens at once, else the chooser waits
  function boot() {
    var note = $('gamenote');
    // backstep keeps no game: the key an older visit left is removed
    try { localStorage.removeItem(PFX + 'set:game'); } catch (e) {}
    return getStatic('sources/games.json').then(function (list) {
      games = list;
      var st = readAddress(location.hash, [], '');
      var c = chooseGame(st.game, games);
      note.textContent = c.note;
      var named = null;
      games.forEach(function (g) {
        var lab = $('games').appendChild(card('game', g.id, g.name, function () { pickGame(g); }));
        lab.firstChild.checked = g.id === c.id;
        if (g.id === c.id) named = g;
      });
      if (named) return showGame(named, st.source);
    }, function (e) { note.textContent = 'could not read the game list: ' + e.message; });
  }

  // another game or source than the open one: a fresh page opens it, with no player and no list
  function fresh(game, source) {
    location.hash = pickHash(game, source);
    location.reload();
  }
  function pickGame(g) {
    $('gamenote').textContent = '';
    if (open) { fresh(g.id, ''); return; }
    // in place: an address naming another of the games (one with several sources writes its own while it waits for a
    // pick) now names this one, so this game's source doesn't read the earlier game there and reload onto it. any other
    // address, such as a link to a game backstep doesn't have, is left for the source to fix, keeping the rest of it
    var was = readAddress(location.hash, [], '').game;
    var other = was && was !== g.id && games.some(function (x) { return x.id === was; });
    if (other && window.history && history.replaceState) history.replaceState(null, '', pickHash(g.id, ''));
    showGame(g, '');
  }

  // step two: the game's sources, each with its own name and credit. it shows in every game: a game's only source is
  // already picked, several wait for a pick unless the address names one (address.js, chooseSource)
  function showGame(g, asked) {
    var mine = ++turn;
    var box = $('sources');
    $('game').textContent = g.name;
    $('sourcenote').textContent = '';
    box.textContent = '';
    $('choosesource').hidden = false;
    return Promise.all(g.sources.map(function (id) {
      return getStatic('sources/' + id + '.json').then(function (def) {
        return globalThis.backstepSource.open(def, g);
      }).then(null, function (e) { return { id: id, name: id, failed: 'could not open ' + id + ': ' + e.message }; });
    })).then(function (list) {
      if (mine !== turn) return;
      var c = chooseSource(asked, g);
      $('sourcenote').textContent = c.note;
      var picked = null;
      list.forEach(function (s) {
        box.appendChild(sourceCard(g, s, s.id === c.id));
        if (s.id === c.id && !s.failed) picked = s;
      });
      if (picked) openSource(picked);
      // waiting for a pick: the address says the game, and that no source is picked yet
      else if (!c.id && window.history && history.replaceState) history.replaceState(null, '', pickHash(g.id, ''));
    });
  }
  function sourceCard(g, s, picked) {
    var div = el('div', 'source');
    var lab = div.appendChild(card('source', s.id, s.name, function () { pickSource(g, s); }));
    lab.firstChild.checked = picked && !s.failed;
    lab.firstChild.disabled = !!s.failed;
    var p = div.appendChild(el('p', 'credit', s.failed || ''));
    if (s.failed || !s.def.credit) return div;
    creditParts(s.def.credit).forEach(function (part) {
      if (!part.url) { p.appendChild(document.createTextNode(part.text)); return; }
      p.appendChild(el('a', '', part.text)).href = part.url;
    });
    return div;
  }
  function pickSource(g, s) {
    $('sourcenote').textContent = '';
    if (open) fresh(g.id, s.id);
    else openSource(s);
  }

  // step three, the search, is the page's: the source brings its game's name and at most one accent colour
  function openSource(s) {
    open = s.id;
    // a file source says what is read and that it stays in this browser; a name search needs no words beyond its box
    $('intro').textContent = s.local ? fileIntro(s.local) : '';
    if (s.accent) {
      var r = document.documentElement.style;
      r.setProperty('--accent-dark', s.accent.dark);
      r.setProperty('--accent-light', s.accent.light);
      r.setProperty('--on-accent-dark', onColour(s.accent.dark));
      r.setProperty('--on-accent-light', onColour(s.accent.light));
    }
    start(s, games);
  }

  return {
    boot: boot
  };
});
