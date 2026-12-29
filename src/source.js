// SPDX-License-Identifier: MIT
/* backstep, source: opens a game's source file (sources/<id>.json) as the calls the page makes, the same for every
   source, with its scores from the api (requests.js) or from a file the player picks (localfile.js). nothing here
   knows one game. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    var sourceParts = Object.assign({}, require('./fields.js'), require('./requests.js'), require('./sourcecheck.js'));
    module.exports = factory(require('./errors.js')({}), sourceParts, require('./localfile.js'));
  } else {
    root.backstepSource = Object.assign(root.backstepSource || {},
      factory(root.backstep, root.backstepSource, root.backstepFile));
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (bs, sourceParts, files) {
  'use strict';

  var FormatError = bs.FormatError, GoneError = bs.GoneError;
  var MODEL = sourceParts.MODEL, get = sourceParts.get, fill = sourceParts.fill, mapItem = sourceParts.mapItem,
    joinPlays = sourceParts.joinPlays;
  var REQUESTS = sourceParts.REQUESTS, url = sourceParts.url, holds = sourceParts.holds, mapList = sourceParts.mapList,
    absentOf = sourceParts.absentOf, ask = sourceParts.ask, rowsOf = sourceParts.rowsOf,
    readList = sourceParts.readList, keepRows = sourceParts.keepRows, leftOf = sourceParts.leftOf,
    modeVars = sourceParts.modeVars, nestedCharts = sourceParts.nestedCharts, gameIdsOf = sourceParts.gameIdsOf;
  var validate = sourceParts.validate;
  var isObj = function (x) { return !!x && typeof x === 'object' && !Array.isArray(x); };

  // a request that says whether a play is a clear: maps cleared, or sets it
  function hasClear(r) {
    return isObj(r) && r.from === undefined && ((isObj(r.fields) && r.fields.cleared !== undefined) || (isObj(r.set) && r.set.cleared !== undefined));
  }

  // the backlog types a source offers, in the page's order. a ladder type carries its rungs worst first; grades are best
  // first in the source, so they are reversed here
  var BACKLOG_ORDER = ['unplayed', 'cleared', 'fullCombo', 'perfect', 'grade', 'score'];
  function rungsOf(list) { return (list || []).map(function (r) { return { id: String(r.id), name: r.name }; }); }
  function backlogList(def) {
    var b = def.backlogs || {}, lad = def.ladders || {};
    return BACKLOG_ORDER.filter(function (t) { return t === 'unplayed' || b[t]; }).map(function (t) {
      var e = b[t] || {}, o = { type: t, note: e.note || '' };
      if (t === 'grade') o.rungs = rungsOf(def.grades.slice().reverse());
      else if (t === 'score') { o.unit = e.unit; if (e.max !== undefined) o.max = e.max; }
      else if (t !== 'unplayed') {
        o.ladder = e.ladder;
        o.rungs = rungsOf(lad[e.ladder]);
        if (e.atLeast !== undefined) o.at = String(e.atLeast);
      }
      return o;
    });
  }

  // a request for one player, in one mode. charts: the chart list, for plays that join on gameId and slot or ask for
  // {gameIds}. a player just looked up through this request brings its answer along (p.held): it is read once from
  // there, with no second request. lookup: the request whose answer is the player lookup too (player.from). its none
  // is no such player
  function withPlayer(def, name, modeOf) {
    var r = def.requests[name], lookup = def.requests.player.from;
    var joins = isObj(r) && isObj(r.fields) && r.fields.gameId !== undefined;
    var wants = JSON.stringify(r && r.body === undefined ? null : r && r.body).indexOf('{gameIds}') >= 0;
    return function (net, p, charts, mode) {
      if (wants && !charts) return Promise.reject(new FormatError(name + ': needs the chart list to ask for its ids'));
      var m = modeOf(mode), held = name === lookup && p.held && p.held.mode === m ? p.held.got : null;
      var vars = Object.assign({ player: p.id, gameIds: wants ? gameIdsOf(charts) : undefined }, modeVars(m));
      if (held) p.held = null;
      return (held ? Promise.resolve(held) : ask(net, def, name, vars)).then(function (got) {
        // the player was found before: no such player now is a player gone or renamed, never one with no plays
        if (got.answer === undefined && (name === lookup || got.heard.gone)) throw new GoneError(name + ': no player ' + p.id);
        var rows = rowsOf(def, name, got, vars);
        if (!joins) return rows;
        var found = joinPlays(rows, charts);
        // every play is of a listed chart, the source says, and not one of these is: the two lists don't fit
        if (def.playsInCharts && rows.length && !found.length) {
          throw new FormatError(name + ': none of the ' + rows.length + ' charts played is in the chart list');
        }
        return found;
      });
    };
  }

  // the player a name finds, or null. heard: given, heard.either is set when the api's none can also be a player with
  // nothing in this game
  function playerLookup(def, modeOf) {
    var lookup = def.requests.player.from;
    var reserved = (def.requests.player.reserved || []).map(function (n) { return String(n).toLowerCase(); });
    var same = function (p, name) {
      var want = String(name).toLowerCase();
      return String(p.name).toLowerCase() === want || String(p.id).toLowerCase() === want;
    };
    return function (net, name, mode, heard) {
      // a name of only dots would be another route once the address is normalised, and a reserved name needs a login: none, no request
      if (/^\.+$/.test(String(name)) || reserved.indexOf(String(name).toLowerCase()) >= 0) return Promise.resolve(null);
      if (lookup) {
        // the lookup is the scores' own answer, in the mode asked for: the player's fields are read from its top
        var m = modeOf(mode);
        return ask(net, def, lookup, Object.assign({ player: name }, modeVars(m))).then(function (got) {
          if (got.answer === undefined) return null;
          if (!isObj(got.answer)) throw new FormatError('player: not one object');
          var p = mapItem(got.answer, def.requests.player.fields, 'player');
          if (!same(p, name)) return null;
          Object.defineProperty(p, 'held', { value: { mode: m, got: got }, writable: true });
          return p;
        });
      }
      var byId = /^\d+$/.test(name) && !!def.requests.player.queryById;
      return readList(net, def, 'player', { name: name, id: byId ? +name : name }, byId).then(function (list) {
        if (list.either && heard) heard.either = true;
        return list.filter(function (p) { return same(p, name); })[0] || null;
      });
    };
  }

  // the live channel, when the source has one: its address for a player, and a message as a play (null: not a play)
  function socketOf(def) {
    var s = def.live && def.live.socket;
    return {
      url: s ? function (p) {
        return def.base.replace(/^https:/, 'wss:') + s.path + '?q=' + encodeURIComponent(JSON.stringify(fill(s.query, { player: p.id }))) +
          '&heartbeat=' + s.heartbeat;
      } : null,
      heartbeat: s ? s.heartbeat : 0,
      item: function (m) {
        if (!m || typeof m !== 'object' || m._heartbeat) return null;
        try { return mapItem(m, def.live.socket.fields, 'livePlay', undefined, def.ladders || {}); } catch (e) { return null; }
      }
    };
  }

  // what the page uses: the same calls for every source. game: its entry in games.json ({id, name}), which must be
  // the game the file names; left out, the game's id stands in for its name
  function open(def, game) {
    var problems = validate(def);
    if (game && game.id !== def.game) problems.push('game: the file says ' + def.game + ', games.json lists it under ' + game.id);
    if (problems.length) throw new FormatError('source ' + def.id + ': ' + problems.join('; '));
    if (def.file !== undefined) return openFile(def, game);
    // the modes, and the one an id names: the first for no id or one the source doesn't have; null without modes
    var modes = (def.modes || []).map(function (m) { return { id: m.id, name: m.name }; });
    var modeOf = function (id) { return modes.filter(function (m) { return m.id === id; })[0] || modes[0] || null; };
    var nested = def.requests.charts.from !== undefined; // the charts sit inside the song list
    var songFile = function (net) { return ask(net, def, 'songs', {}).then(function (got) { return got.answer; }); };
    var songsOf = function (answer) { return rowsOf(def, 'songs', { answer: answer, heard: {} }, {}); };
    var chartsOf = function (answer, mode) { return nestedCharts(def, answer, modeOf(mode)); };
    var plays = def.requests.plays ? withPlayer(def, 'plays', modeOf) : null;
    var from = def.requests.clears.from; // clears are the cleared plays of one read of the plays route
    var clears = from ? function (net, p, charts, mode) { return plays(net, p, charts, mode).then(function (rows) { return keepRows(rows, def.requests.clears.keep); }); }
      : withPlayer(def, 'clears', modeOf);
    var socket = socketOf(def);
    return Object.assign(shared(def, game), {
      // the modes a player's scores are read by, one read each ({id, name}); none for most sources
      modes: modes,
      // nested: the charts are made from the song list's own answer. songFile reads that answer, once for the songs and
      // every mode's charts; songsOf and chartsOf make the lists from it
      nested: nested,
      songFile: nested ? songFile : null,
      songsOf: nested ? songsOf : null,
      chartsOf: nested ? chartsOf : null,
      local: null, // the scores come from the api, not from a file the player picks
      live: def.live || { method: 'none' },
      playsInCharts: !!def.playsInCharts, // every play is of a listed chart: plays where none is are a format error
      socketUrl: socket.url,
      heartbeat: socket.heartbeat,
      liveItem: socket.item,
      songs: function (net) { return readList(net, def, 'songs', {}); },
      charts: function (net, mode) {
        return nested ? songFile(net).then(function (answer) { return chartsOf(answer, mode); }) : readList(net, def, 'charts', {});
      },
      player: playerLookup(def, modeOf),
      clears: clears,
      plays: plays,
      // the clears made from a list of plays, when that is how the source reads them (null: a request of their own)
      clearsOf: from ? function (rows) { return keepRows(rows, def.requests.clears.keep); } : null,
      // a player's clears and plays together; one request when the clears come from the plays
      scores: function (net, p, charts, mode) {
        if (from) {
          return plays(net, p, charts, mode).then(function (rows) {
            return { clears: keepRows(rows, def.requests.clears.keep), plays: rows };
          });
        }
        return clears(net, p, charts, mode).then(function (c) {
          return (plays ? plays(net, p, charts, mode) : Promise.resolve([])).then(function (pl) { return { clears: c, plays: pl }; });
        });
      },
      probe: def.requests.probe ? function (net) { return readList(net, def, 'probe', {}); } : null
    });
  }

  // what every opened source has, whatever its scores come from
  function shared(def, game) {
    return {
      id: def.id,
      name: def.name, // the source's own name; gameName is the game's
      game: def.game,
      gameName: game ? game.name : def.game,
      def: def,
      kinds: def.difficulties,
      defaultKind: def.defaultDifficulty,
      backlogs: backlogList(def),
      backlogDefault: def.defaultBacklog || 'unplayed',
      backlogNotes: def.backlogNotes || [],
      // what the source file expects its lists to leave out (check.left): {songs, charts, noSong}
      left: leftOf(def),
      // the counts the game has, for the completion line: a full combo count, a count of failed plays
      has: { fc: [def.requests.plays, def.requests.clears].some(function (r) { return isObj(r) && isObj(r.fields) && r.fields.fullCombo !== undefined; }),
        failed: !!def.requests.plays && hasClear(def.requests.plays), clears: hasClear(def.requests.plays) || hasClear(def.requests.clears) },
      lamped: isObj(def.ladders) && Object.keys(def.ladders).length > 0, // plays carry lamps: a kept copy without them is out of date
      grades: def.grades || [],
      accent: def.accent || null
    };
  }

  // a source whose scores come from a file the player picks (def.file, localfile.js): the same calls as any source,
  // and only the song and chart lists are asked of the net. local: {name, note, lacks, max, read(text), picked()}:
  // read takes the file's text and answers {players: [{label, scores}], skipped, nobody}, picked answers the same for
  // the file last read (null: none yet). the file stays in memory, inside this source, until another is read. a
  // player is found by its label there, and scores answers {clears, plays, counts}; with no file, or no such player
  // in it, both are a FileError whose message is for the player
  function openFile(def, game) {
    var held = files.fileReader(def);
    var soon = function (fn) {
      return function (net, a, charts) { return Promise.resolve().then(function () { return fn(a, charts); }); };
    };
    var scores = function (p, charts) { return held.scores(p.id, charts); };
    return Object.assign(shared(def, game), {
      modes: [], nested: false, songFile: null, songsOf: null, chartsOf: null,
      local: held.local,
      live: { method: 'none' }, // a file doesn't change while the page is open
      playsInCharts: false,     // the reader refuses a file whose scores fit no chart itself
      socketUrl: null, heartbeat: 0,
      songs: function (net) { return readList(net, def, 'songs', {}); },
      charts: function (net) { return readList(net, def, 'charts', {}); },
      player: soon(held.player),
      clears: soon(function (p, charts) { return scores(p, charts).clears; }),
      plays: soon(function (p, charts) { return scores(p, charts).plays; }),
      clearsOf: null,
      scores: soon(scores),
      probe: null
    });
  }

  return { MODEL: MODEL, REQUESTS: REQUESTS, get: get, holds: holds, fill: fill, url: url, mapItem: mapItem, mapList: mapList,
    absentOf: absentOf, readList: readList, joinPlays: joinPlays, validate: validate, open: open };
});
