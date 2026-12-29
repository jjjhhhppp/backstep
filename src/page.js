// SPDX-License-Identifier: MIT
/* backstep, page: the search and the list, once steps.js has opened a source: holds its one state (ui), wires the controls,
   reads and keeps the scores current. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.backstep = Object.assign(root.backstep || {}, factory(root.backstep || {}));
})(typeof globalThis !== 'undefined' ? globalThis : this, function (bs) {
  'use strict';

  var records = bs.records,
    rowsFor = bs.rowsFor,
    playerNote = bs.playerNote,
    mergePlay = bs.mergePlay,
    noteRows = bs.noteRows,
    noSong = bs.noSong,
    pick = bs.pick,
    readState = bs.readState,
    writeState = bs.writeState,
    ago = bs.ago,
    readAt = bs.readAt,
    staleNote = bs.staleNote,
    DAY = bs.DAY,
    prune = bs.prune,
    dueRefresh = bs.dueRefresh,
    liveChannel = bs.liveChannel,
    hooks = bs.hooks,
    loader = bs.loader,
    draw = bs.draw,
    download = bs.download,
    COLS = bs.COLS,
    $ = bs.byId,
    el = bs.el,
    gradeNamer = bs.gradeNamer,
    notesOn = bs.notesOn,
    notifyLeft = bs.notifyLeft,
    noteSwitch = bs.noteSwitch,
    noteForget = bs.noteForget,
    pickBacklog = bs.pickBacklog,
    backlogLabel = bs.backlogLabel,
    hashOpen = bs.hashOpen,
    filePlayer = bs.filePlayer,
    fileNote = bs.fileNote,
    hideSong = bs.hideSong,
    showSong = bs.showSong,
    forgetHides = bs.forgetHides,
    hideNote = bs.hideNote,
    forgetNote = bs.forgetNote;

  var src = null; // the source the search runs on
  var games = []; // the chooser's list, to tell a game or source in the address from one backstep doesn't have
  var ui = null;  // the page's state: the only mutable state outside net and storage
  var load = null;

  function status(msg) {
    if (ui) ui.status.textContent = msg || '';
  }
  function render() {
    if (ui) draw(ui);
  }

  function buildUi() {
    ui = { src: src, status: $('status'), who: $('who'), q: $('q'), lo: $('lo'), hi: $('hi'), view: $('view'), tabs: $('tabs'),
      smin: $('smin'), smax: $('smax'), below: $('below'), also: $('also'), extra: {},
      head: $('head'), comp: $('comp'), thead: $('thead'), tbody: $('tbody'), links: {}, ths: {},
      kind: src.defaultKind, sort: 'title', desc: false, player: null, songs: null, charts: null, recs: null, busy: 0,
      backlog: $('backlog'), bscore: $('bscore'), among: $('among'), bType: null, bItem: null, bl: null,
      refreshing: null, looking: 0, note: '', fileRead: 0, rank: {}, onChange: changed,
      modes: $('modes'), modeLinks: {}, mode: null, modeName: '', modeHash: null, asked: '',
      onHide: onHide, undo: null, hideButtons: {} };
    ui.alsoHead = ui.also.firstChild;
    src.grades.forEach(function (g, i) { ui.rank[g.id] = i; });
    [['', 'any chart'], ['played', 'played charts only'], ['cleared', 'cleared charts only']].forEach(function (a) {
      var o = el('option', '', a[1]);
      o.value = a[0];
      ui.among.appendChild(o);
    });
    src.backlogs.forEach(function (it) {
      var o = el('option', '', 'backlog: ' + backlogLabel(it));
      o.value = it.type;
      ui.backlog.appendChild(o);
    });
    // a source with more than one mode gets a strip of them above the search: a read is of one mode
    ui.modes.hidden = src.modes.length < 2;
    src.modes.forEach(function (m) {
      var lab = el('label', 'tab');
      var r = el('input');
      r.type = 'radio';
      r.name = 'mode';
      r.addEventListener('change', function () { pickMode(m.id); });
      lab.appendChild(r);
      lab.appendChild(el('span', '', m.name));
      ui.modeLinks[m.id] = r;
      ui.modes.appendChild(lab);
    });
    // tabs are radio buttons: the browser gives them arrow keys and a checked state
    src.kinds.forEach(function (k) {
      var lab = el('label', 'tab');
      var r = el('input');
      r.type = 'radio';
      r.name = 'kind';
      r.addEventListener('change', function () { ui.kind = k; changed(); });
      lab.appendChild(r);
      ui.links[k] = { radio: r, text: lab.appendChild(el('span', '', k)) };
      ui.tabs.appendChild(lab);
    });
    var tr = el('tr');
    COLS.forEach(function (c) {
      var th = el('th');
      th.appendChild(el('button', 'sort', c.label)).type = 'button';
      th.firstChild.addEventListener('click', function () {
        ui.desc = ui.sort === c.key ? !ui.desc : c.key === 'added' || c.key === 'score';
        ui.sort = c.key;
        changed();
      });
      tr.appendChild(th);
      ui.ths[c.key] = th;
    });
    tr.appendChild(el('th', 'act')).setAttribute('aria-label', 'hide'); // over the hide buttons: named for screen readers
    ui.thead.appendChild(tr);
  }

  function bindControls() {
    [ui.q, ui.lo, ui.hi, ui.smin, ui.smax].forEach(function (x) { x.addEventListener('input', changed); });
    ui.view.addEventListener('change', changed);
    ui.backlog.addEventListener('change', function () { chooseBacklog(ui.backlog.value, '', '', ''); changed(); });
    [ui.below, ui.among].forEach(function (x) { x.addEventListener('change', changed); });
    ui.bscore.addEventListener('input', changed);
    $('form').addEventListener('submit', function (e) {
      e.preventDefault();
      var n = ui.who.value.trim();
      if (!n) return;
      var st = state();
      st.player = n;
      var h = writeState(st, src.defaultKind);
      if (location.hash !== h) { location.hash = h; return; }
      ui.modeHash = null; // a search, not the strip's pick, even at the address the pick made
      fromHash(); // the same name again: try again
    });
    $('pick').addEventListener('click', function () {
      var r = pick(ui.shown || [], Math.random);
      if (!r) { ui.picked = null; $('picked').textContent = 'nothing to pick from'; return; }
      ui.picked = r.uid;
      $('picked').textContent = 'try ' + r.title + ' (' + r.difficulty + (r.level === null ? '' : ' ' + r.level) + ')';
      render();
      if (ui.pickedRow && ui.pickedRow.scrollIntoView) ui.pickedRow.scrollIntoView({ block: 'center' });
    });
    $('csv').addEventListener('click', function () { download(ui, 'csv'); });
    $('json').addEventListener('click', function () { download(ui, 'json'); });
    $('forget').addEventListener('click', function () {
      var n = forgetHides();
      prune(0);
      noteForget(src);
      ui.undo = null;
      status(forgetNote(n));
      render();
    });
    $('undohide').addEventListener('click', function () {
      var song = ui.undo;
      if (!song) return;
      ui.undo = null;
      status(hideNote(song.title, false, showSong(src.game, song)));
      render();
      var r = (ui.shown || []).filter(function (x) { return sameSong(x, song); })[0];
      focusOn(r ? ui.hideButtons[r.uid] : $('seehidden'));
    });
    $('seehidden').addEventListener('click', function () {
      ui.view.value = ui.view.value === 'hidden' ? 'backlog' : 'hidden';
      changed();
    });
    $('refresh').addEventListener('click', refresh);
    if (src.local) bindFile();
    // where rows are cards there are no column headers: a list to sort by instead
    $('sortsel').addEventListener('change', function (e) {
      var v = e.target.value.split(':');
      ui.sort = v[0];
      ui.desc = v[1] === 'desc';
      changed();
    });
    if (!src.local) noteSwitch(src); // a file has nothing to notify about
  }

  // a source read from a file the player picks (src.local): the picker takes the place of the name form. the file
  // is read here as text and handed to the source, which holds it in memory: nothing of it is stored or sent, and
  // the input is emptied once it is read, so the page keeps no handle on the file and the same file can be picked again
  function bindFile() {
    $('form').hidden = true;
    $('filebox').hidden = false;
    $('filenote').textContent = fileNote(src.local);
    $('file').addEventListener('change', onFile);
    $('fileplayer').addEventListener('change', function () { if ($('fileplayer').value) goPlayer($('fileplayer').value); });
  }
  // the players of the file picked, to choose from when there are several (got: null when no file is held)
  function filePlayers(got) {
    var sel = $('fileplayer');
    sel.textContent = '';
    sel.hidden = !got || got.players.length < 2;
    if (!got) return;
    var none = el('option', '', 'pick a player');
    none.value = '';
    sel.appendChild(none);
    got.players.forEach(function (p) {
      var o = el('option', '', filePlayer(p));
      o.value = p.label;
      sel.appendChild(o);
    });
    sel.value = '';
  }
  // any list on screen is of the file before: it goes, and a read still on its way is dropped
  function fileGone(msg) {
    ui.busy++;
    ui.looking = 0;
    nobody(msg);
  }
  function onFile() {
    var input = $('file'), f = input.files && input.files[0];
    if (!f) return;
    var ticket = ++ui.fileRead;
    var fail = function (msg) { input.value = ''; filePlayers(null); fileGone(msg); };
    // too large is said before a byte is read
    if (f.size > src.local.max) { try { src.local.read(null); } catch (e) { fail(e.message); } return; }
    var fr = new FileReader();
    fr.onerror = function () { if (ticket === ui.fileRead) fail('that file could not be read.'); };
    fr.onload = function () {
      if (ticket !== ui.fileRead) return;
      var got;
      // a FileError carries the reader's fixed words. anything else is a bug in the read: its own text is not shown
      try { got = src.local.read(String(fr.result)); } catch (e) {
        fail(e.name === 'FileError' ? e.message : 'that file could not be read.');
        return;
      }
      input.value = '';
      filePlayers(got);
      // the player the address names, when the file has them (the file picked again after a reload), or the file's
      // only player, is shown at once. else the list waits for a pick, as backstep can't tell whose page this is
      var named = got.players.some(function (p) { return p.label === ui.asked; });
      if (named || got.players.length === 1) { fileGone(''); goPlayer(named ? ui.asked : got.players[0].label); }
      else fileGone('this file has ' + got.players.length + ' players: pick one.');
    };
    fileGone('reading the file');
    fr.readAsText(f);
  }
  // a player of the file: the address names them by their label, as a search names a player
  function goPlayer(label) {
    var st = state();
    st.player = label;
    var h = writeState(st, src.defaultKind);
    if (location.hash !== h) { location.hash = h; return; }
    fromHash();
  }
  // the address, for a file source: a player is shown only out of a file picked in this visit. a link or a reload
  // names a player and brings no file, so the page asks for the file again
  function fileHash(st) {
    var got = src.local.picked();
    if (!st.player || !got) {
      $('fileplayer').value = '';
      drop();
      nobody(st.player ? src.local.again : got && got.players.length > 1 ? 'this file has ' + got.players.length + ' players: pick one.' : '');
      return;
    }
    $('fileplayer').value = got.players.some(function (p) { return p.label === st.player; }) ? st.player : '';
    if (ui.player && ui.player.asked === st.player) { drop(); render(); return; }
    show(st.player);
  }

  // a row's hide or show again: the whole song, in every difficulty and mode of the game. undo takes back the last hide
  function sameSong(r, song) { return String(r.song) === String(song.id) && r.title === song.title; }
  function focusOn(b) { if (b && b.focus) b.focus(); }
  function onHide(r, hide) {
    var song = { id: r.song, title: r.title }, before = ui.shown || [], at = before.indexOf(r);
    var kept = hide ? hideSong(src.game, song) : showSong(src.game, song);
    if (hide) ui.undo = song;
    else if (ui.undo && String(ui.undo.id) === String(song.id) && ui.undo.title === song.title) ui.undo = null;
    status(hideNote(r.title, hide, kept));
    render();
    // the focus stays on the row when it is still shown, else the next row's button, else the line
    var on = {};
    ui.shown.forEach(function (x) { on[x.uid] = x; });
    var next = on[r.uid] || null;
    for (var i = at + 1; !next && i < before.length; i++) next = on[before[i].uid] || null;
    if (!next && ui.shown.length) next = ui.shown[ui.shown.length - 1];
    focusOn(next ? ui.hideButtons[next.uid] : $('undohide').hidden ? $('seehidden') : $('undohide'));
  }

  // the address, the clock, being in view and being online
  function bindPage() {
    // the filters panel starts closed on every screen; a link that needs it open opens it (fromHash)
    window.addEventListener('hashchange', function () { fromHash(); });
    setInterval(tick, 30000);
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('offline', function () {
      liveSync();
      if (ui.player && !src.local) status('offline: showing scores from ' + ago(ui.at, Date.now()) + '; they\'re read again when the connection is back.');
    });
    window.addEventListener('online', wake);
  }

  // steps.js opens a source and hands it over, with the chooser's list
  function start(source, list) {
    src = source;
    games = list;
    $('search').hidden = false;
    load = loader(src, status);
    // a wait the api asks for shows in the status line
    hooks.onWait = function (w) { status('the data service asked to wait ' + w + ' s'); };
    buildUi();
    prune(DAY);
    bindControls();
    bindPage();
    fromHash(true);
  }

  // the controls as a state, and back
  // the backlog choice: the type, its rung or grade, its number, and among which charts. it lives in the address only,
  // never in the browser's storage; an unknown type is the source's default
  function backlogNow() {
    ui.bl = pickBacklog(src.backlogs, ui.bType, ui.below.value, ui.bscore.value === '' ? null : Number(ui.bscore.value), ui.among.value);
  }
  function chooseBacklog(type, below, bscore, among) {
    var offered = src.backlogs;
    var t = offered.some(function (b) { return b.type === type; }) ? type : src.backlogDefault;
    ui.bType = t;
    ui.bItem = offered.filter(function (b) { return b.type === t; })[0];
    ui.backlog.value = t;
    var rungs = t === 'grade';
    ui.below.textContent = '';
    ui.below.hidden = !rungs;
    if (rungs) {
      var none = el('option', '', 'pick one');
      none.value = '';
      ui.below.appendChild(none);
      ui.bItem.rungs.forEach(function (r) {
        var o = el('option', '', r.name);
        o.value = r.id;
        ui.below.appendChild(o);
      });
    }
    var known = rungs && ui.bItem.rungs.some(function (r) { return r.id === below; });
    ui.below.value = known ? below : ''; // a type with no rungs keeps no threshold
    ui.bscore.hidden = t !== 'score';
    if (ui.bItem.max !== undefined) ui.bscore.max = String(ui.bItem.max);
    ui.bscore.value = t === 'score' ? bscore || '' : '';
    // every type but unplayed counts among all, played or cleared charts; not cleared among cleared ones would be empty
    ui.among.hidden = t === 'unplayed';
    var noCleared = t === 'cleared';
    // a source with no clears has no cleared charts to count among either
    noCleared = noCleared || src.has.clears === false;
    ui.among.children[2].hidden = ui.among.children[2].disabled = noCleared;
    ui.among.value = !ui.among.hidden && (among === 'played' || (among === 'cleared' && !noCleared)) ? among : '';
    backlogNow();
  }

  function state() {
    return { game: src.game, source: src.id, mode: ui.mode, player: ui.player ? ui.player.asked : ui.who.value.trim(), kind: ui.kind,
      backlog: ui.bType, among: ui.among.value, bscore: ui.bscore.value,
      also: src.kinds.filter(function (k) { return ui.extra[k] && k !== ui.kind; }), view: ui.view.value,
      q: ui.q.value, lo: ui.lo.value, hi: ui.hi.value, smin: ui.smin.value, smax: ui.smax.value, below: ui.below.value,
      sort: ui.sort, desc: ui.desc };
  }
  function apply(st) {
    chooseBacklog(st.backlog, st.below, st.bscore, st.among);
    ui.kind = st.kind;
    ui.extra = {};
    st.also.forEach(function (k) { ui.extra[k] = true; });
    ui.alsoFor = null;
    ui.view.value = st.view;
    ['q', 'lo', 'hi', 'smin', 'smax'].forEach(function (k) { ui[k].value = st[k]; });
    ui.sort = st.sort;
    ui.desc = st.desc;
    // the panel holds the backlog choice: a link to another backlog opens it, so what made the list is in view (phones)
    if (st.smin || st.smax || ui.below.value || st.also.length || ui.bType !== src.backlogDefault || ui.bscore.value || ui.among.value) $('more').open = true;
  }
  // a filter changed: redraw, and keep the address in step without a new history entry
  function changed() {
    backlogNow();
    render();
    if (ui.player && window.history && history.replaceState) {
      history.replaceState(null, '', writeState(state(), src.defaultKind));
    }
  }

  // the mode on screen. a list is of one mode: when the mode changes, the other mode's list goes at once, and a read
  // still on its way is dropped, so no chart or score ever shows under another mode's name
  function setMode(id) {
    if (id === ui.mode) return;
    ui.mode = id;
    ui.modeName = (src.modes.filter(function (m) { return m.id === id; })[0] || { name: '' }).name;
    Object.keys(ui.modeLinks).forEach(function (k) { ui.modeLinks[k].checked = k === id; });
    ui.busy++;
    ui.looking = 0;
    ui.player = ui.recs = ui.data = ui.songs = ui.charts = null;
    liveSync();
  }
  // a mode picked on the strip: the list goes at once, and the address says the mode in a new history entry, so back
  // returns to the mode before. the player in the address is read in it when the address has changed (fromHash)
  function pickMode(id) {
    if (id === ui.mode) return;
    var st = state();
    st.player = ui.asked;
    st.mode = id;
    setMode(id);
    render();
    ui.modeHash = writeState(st, src.defaultKind);
    location.hash = ui.modeHash;
  }

  // a lookup on its way, dropped: its answer is not drawn, and the status says again what it said of the list on screen
  function drop() {
    if (!ui.looking) return;
    ui.busy++;
    ui.looking = 0;
    status(ui.player && ui.data ? ui.note : '');
  }

  // first: this source was just opened, and the steps above have said what the link got wrong
  function fromHash(first) {
    // the address the strip's pick just made says what the controls already say: the note and the panel stay as the
    // visitor has them. any other address (a search, back, forward, a link) is read as ever. asked before the address
    // is fixed, as a link with a wrong source can become the pick's address
    var own = location.hash === ui.modeHash;
    var st = readState(location.hash, src.kinds, src.defaultKind, src.modes);
    var to = hashOpen(st, src, games);
    if (to.act === 'reload') { location.reload(); return; } // another game or source: a fresh page opens it
    if (to.act === 'fix') { // the open source stays, and the address names it and its game
      st.game = src.game;
      st.source = src.id;
      if (window.history && history.replaceState) history.replaceState(null, '', writeState(st, src.defaultKind));
    }
    if (!own) {
      ui.modeHash = null;
      if (!first) $('sourcenote').textContent = to.note;
      apply(st);
    }
    setMode(st.mode);
    ui.asked = st.player;
    if (src.local) { fileHash(st); return; }
    if (!st.player) { drop(); status(''); render(); return; }
    ui.who.value = st.player;
    // the player on screen, asked for again: nothing to read, unless the api no longer had them at the last read
    if (ui.player && ui.player.asked === st.player && !ui.player.gone) { drop(); render(); return; }
    show(st.player);
  }

  // what the notes about a player say: the service as the source step names it, the game, the name as typed and the mode.
  // unsure: the lookup's none can also be a player with nothing in this game, the api's words say
  function said(name, modeName, unsure) {
    return { service: src.name, game: src.gameName, name: name, mode: modeName || '', unsure: !!unsure,
      file: !!src.local };
  }
  // nobody to show: no list, and the note says why
  function nobody(msg) {
    ui.player = null;
    ui.recs = null;
    ui.data = null;
    tick(); // the live channel closes, and the time of the last read goes with the list
    status(msg);
    render();
  }
  // a read is of the mode on screen when it starts. its lists, player and scores go on screen together at the end,
  // and only if no other read or mode was asked for meanwhile. until then no list shows, and one that fails brings back
  // the list before
  function show(name) {
    var ticket = ++ui.busy, mode = ui.mode, modeName = ui.modeName, inMode = modeName ? ' in ' + modeName : '';
    ui.looking = ticket;
    render();
    var done = function () { if (ui.looking === ticket) ui.looking = 0; };
    var lists, heard = {};
    Promise.all([load.songs(), load.charts(mode)]).then(function (sc) {
      lists = sc;
      return load.player(name, mode, heard);
    }).then(function (p) {
      if (ticket !== ui.busy) return;
      var note = playerNote(p, 1, said(name, modeName, heard.either));
      if (!note.show) { done(); nobody(note.msg); return; }
      return load.scores(p, false, mode).then(function (d) {
        if (ticket !== ui.busy) return;
        done();
        // found, with no scores for the game: said, and no list
        var none = playerNote(p, d.clears.length + d.plays.length, said(name, modeName));
        if (!none.show) { nobody(none.msg); return; }
        ui.songs = lists[0];
        ui.charts = lists[1];
        // what the lists left out, for the line under the list
        ui.left = Object.assign(load.left(), { noSong: noSong(lists[0], lists[1]) });
        ui.player = { id: p.id, name: p.name, asked: name, mode: mode };
        ui.data = d;
        ui.recs = records(d.clears, d.plays, src.game, src.def.ladders, !src.has.clears);
        ui.at = d.at;
        ui.failedAt = d.failed ? d.failed.at : 0;
        tick();
        // ui.note: what the status says of the list on screen, kept for a lookup that is dropped
        ui.note = d.failed ? staleNote('read new scores', d.failed.e, d.failed.at, d.at, Date.now())
          : none.msg;
        status(ui.note);
        render();
      });
    }).catch(function (e) {
      if (ticket !== ui.busy) return;
      done();
      // a player kept from an earlier lookup that the api no longer has: none, and the next search asks afresh
      if (e.name === 'GoneError') { load.forget(name); nobody(playerNote(null, 0, said(name, modeName)).msg); return; }
      // the file reader's own words: no file picked in this visit, no such player in it, or scores that fit no chart
      if (e.name === 'FileError') { nobody(e.message); return; }
      // the list before (if any) comes back; the note says what failed
      var on = ui.player;
      var still = on && on.asked !== name ? ' still showing ' + on.name + '\'s list.' : '';
      // a read again that ended during the lookup found the player on screen gone
      if (on && on.gone) still += ' ' + on.name + ' is no longer found, and the list shown is from ' + ago(ui.at, Date.now()) + '.';
      status(staleNote('look up ' + name + inMode, e, Date.now(), null, Date.now()) + still);
      render();
    });
  }

  // every 30 s: say when the scores were read, and read them again when the source's interval is up
  function tick() {
    if (!ui) return;
    var up = $('updated');
    liveSync();
    up.textContent = ui.player ? 'scores read: ' + readAt(ui.at, Date.now()) + (ui.live && ui.live.state() === 'live' ? ' · live' : '') : '';
    var conn = typeof navigator !== 'undefined' && navigator.connection;
    if (ui.player && !ui.player.gone && ui.refreshing !== ui.player && dueRefresh(src.live, { visible: document.visibilityState !== 'hidden',
      saveData: !!(conn && conn.saveData), online: navigator.onLine !== false,
      at: Math.max(ui.at || 0, ui.failedAt || 0), now: Date.now() })) refresh();
  }
  // the live channel: open while a player is shown, the page is in view, online and not saving data
  function liveSync() {
    var conn = typeof navigator !== 'undefined' && navigator.connection;
    var want = !!(ui.player && src.socketUrl && typeof WebSocket !== 'undefined' && document.visibilityState !== 'hidden' &&
      navigator.onLine !== false && !(conn && conn.saveData));
    if (ui.live && (!want || ui.liveFor !== ui.player.id)) { ui.live.stop(); ui.live = null; }
    if (!want || ui.live) return;
    var p = ui.player;
    ui.liveFor = p.id;
    ui.live = liveChannel({ url: src.socketUrl(p), heartbeat: src.heartbeat, player: p.id, item: src.liveItem,
      open: function (u) { return new WebSocket(u); },
      onState: function () { tick(); },
      onPlay: function (play) {
        if (ui.player !== p || !ui.data) return;
        ui.data = mergePlay(ui.data, play, Date.now(), src.def.ladders);
        load.save(p, ui.data, p.mode);
        updateRecs(records(ui.data.clears, ui.data.plays, src.game, src.def.ladders, !src.has.clears));
        ui.at = ui.data.at;
        render();
        tick();
      } });
  }
  // the same player's scores, read again or live: a note for the charts cleared, whatever backlog is on screen
  function updateRecs(recs) {
    var old = ui.recs;
    ui.recs = recs;
    if (!old || !ui.songs || !ui.charts || !notesOn(src)) return;
    notifyLeft(src, noteRows(rowsFor(ui.songs, ui.charts, old, src.kinds, src.game),
      rowsFor(ui.songs, ui.charts, recs, src.kinds, src.game), src.backlogs), gradeNamer(src), ui.modeName);
  }

  // back in view or online: read at once when the last read is over a minute old or failed
  function wake() {
    if (!ui || !ui.player || ui.player.gone || src.local) return; // a file is read once
    liveSync();
    if (document.visibilityState === 'hidden' || navigator.onLine === false) return;
    if (/^offline/.test(ui.status.textContent)) status('');
    if ((ui.failedAt || 0) > (ui.at || 0) || Date.now() - (ui.at || 0) > 60000) refresh();
    else tick();
  }

  // read the shown player's scores again, in the mode they are shown in; one at a time per player, another player's
  // read doesn't block it, and none while another player is being looked up. the list on screen is another one by the
  // time the answer comes (another player, or another mode): it is kept in the browser and not drawn
  function refresh() {
    var p = ui.player;
    if (!p || p.gone || src.local || ui.refreshing === p || ui.looking) return;
    ui.refreshing = p;
    var done = function () { if (ui.refreshing === p) ui.refreshing = null; };
    load.scores(p, true, p.mode).then(function (d) {
      done();
      if (ui.player !== p) return;
      var note = playerNote(p, d.clears.length + d.plays.length, said(p.asked, ui.modeName));
      ui.note = note.msg;
      // the service now has no scores for the player: no list, and no more reads until the name is searched for
      if (!note.show) {
        if (!ui.looking) { nobody(note.msg); return; }
        ui.player = ui.recs = ui.data = null;
        liveSync();
        return;
      }
      ui.data = d;
      updateRecs(records(d.clears, d.plays, src.game, src.def.ladders, !src.has.clears));
      ui.at = d.at;
      ui.failedAt = 0;
      if (ui.looking) return; // another player is looked up: the status says so until that read ends
      status(ui.note);
      render();
      tick();
    }, function (e) {
      done();
      if (ui.player !== p) return;
      ui.failedAt = Date.now(); // try again after the next interval, not every 30 s
      // the api no longer has the player (renamed or gone): said, and not read again until the name is searched for
      if (e.name === 'GoneError') {
        p.gone = true;
        load.forget(p.asked);
        ui.note = playerNote(null, 0, said(p.asked, ui.modeName)).msg + ' the list shown is from ' +
          ago(ui.at, Date.now()) + '.';
        if (!ui.looking) status(ui.note);
        return;
      }
      ui.note = staleNote('read new scores', e, ui.failedAt, ui.at, Date.now());
      if (!ui.looking) status(ui.note);
    });
  }

  return {
    start: start
  };
});
