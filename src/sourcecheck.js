// SPDX-License-Identifier: MIT
/* backstep, sourcecheck: what is wrong with a source file (sources/<id>.json), checked when it is opened and by the
   tests. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./fields.js'), require('./requests.js'), require('./localfile.js'));
  } else {
    root.backstepSource = Object.assign(root.backstepSource || {},
      factory(root.backstepSource, root.backstepSource, root.backstepFile));
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (fields, requests, files) {
  'use strict';

  var MODEL = fields.MODEL, ladderIds = fields.ladderIds, REQUESTS = requests.REQUESTS;

  var ENCODE = ['q-json', 'params'];
  var METHODS = ['GET', 'POST'];
  var LIVE = ['poll', 'none'];

  var isObj = function (x) { return !!x && typeof x === 'object' && !Array.isArray(x); };
  var repeats = function (list) { return list.some(function (x, i) { return list.indexOf(x) !== i; }); };

  // a field: a dotted path, or {path, map}, {path, steps} or {path, div}: a value the model reads through a map, a
  // list of {min, id} steps, best first (a grade from a score), or a number divided
  var okSteps = function (s) {
    return Array.isArray(s) && s.length > 0 && s.every(function (x, i) {
      return isObj(x) && typeof x.min === 'number' && (typeof x.id === 'string' || typeof x.id === 'number') && x.id !== '' &&
        (i === 0 || x.min < s[i - 1].min);
    });
  };
  // a part of an add: a dotted path, or {path, map}
  var okPart = function (x) {
    return typeof x === 'string' || (isObj(x) && typeof x.path === 'string' && isObj(x.map) && Object.keys(x).length === 2);
  };
  var okField = function (s) {
    if (typeof s === 'string') return true;
    if (isObj(s) && s.add !== undefined) {
      return Object.keys(s).length === 1 && Array.isArray(s.add) && s.add.length === 2 &&
        s.add.every(okPart);
    }
    if (!isObj(s) || typeof s.path !== 'string') return false;
    var ways = ['map', 'steps', 'div'].filter(function (k) { return s[k] !== undefined; });
    if (s.floor !== undefined && (ways[0] !== 'div' || typeof s.floor !== 'number')) return false;
    if (ways.length !== 1 || Object.keys(s).some(function (k) { return k !== 'path' && k !== ways[0] && k !== 'floor'; })) return false;
    return ways[0] === 'map' ? isObj(s.map) : ways[0] === 'steps' ? okSteps(s.steps) : typeof s.div === 'number' && s.div > 0;
  };

  // the top fields: id, game, name, base, encode, difficulties
  function checkTop(def, bad) {
    if (typeof def.id !== 'string' || !/^[a-z0-9-]+$/.test(def.id)) bad('id', 'lowercase letters, digits and -');
    if (typeof def.game !== 'string' || !/^[a-z0-9-]+$/.test(def.game)) bad('game', 'the id of its game in games.json');
    if (typeof def.name !== 'string' || !def.name) bad('name', 'missing');
    // a file source (def.file) has no api: no base, no encode, no modes, and a file that fits no chart is always refused
    var local = def.file !== undefined;
    if (!local && (typeof def.base !== 'string' || !/^https:\/\/[^/]+$/.test(def.base))) bad('base', 'https://host, no path');
    if (!local && ENCODE.indexOf(def.encode) < 0) bad('encode', 'one of ' + ENCODE.join(', '));
    ['base', 'encode', 'modes', 'playsInCharts', 'live', 'page'].forEach(function (k) {
      if (local && def[k] !== undefined) bad(k, 'not with file: the scores come from a file, read once when it is picked');
    });
    var d = def.difficulties;
    if (!Array.isArray(d) || !d.length || d.some(function (x) { return typeof x !== 'string' || !x; }) || repeats(d)) {
      bad('difficulties', 'a list of names, each once');
    }
    if (!Array.isArray(d) || d.indexOf(def.defaultDifficulty) < 0) bad('defaultDifficulty', 'one of the difficulties');
    if (def.playsInCharts !== undefined && typeof def.playsInCharts !== 'boolean') bad('playsInCharts', 'true or false');
    var m = def.modes;
    if (m !== undefined && (!Array.isArray(m) || !m.length || m.some(function (x) {
      return !isObj(x) || typeof x.id !== 'string' || !/^[a-z0-9]+$/.test(x.id) || typeof x.name !== 'string' || !x.name;
    }) || repeats(m.map(function (x) { return x.id; })) || repeats(m.map(function (x) { return x.name; })))) {
      bad('modes', 'a list of {id, name}, the first the one a link without a mode opens: ids of lowercase letters and digits, each id and name once');
    }
  }

  // the optional parts: grades, check, accent, credit
  function checkExtras(def, bad) {
    if (def.grades !== undefined && (!Array.isArray(def.grades) || def.grades.some(function (g) {
      return !isObj(g) || g.id === undefined || typeof g.name !== 'string';
    }) || repeats(def.grades.map(function (g) { return g.id; })))) bad('grades', 'a list of {id, name}, best first, each id once');
    var c = def.check;
    if (isObj(c) && c.chartCount !== undefined && (!isObj(c.chartCount) || !/^\//.test(c.chartCount.path || '') ||
      typeof c.chartCount.field !== 'string')) bad('check.chartCount', '{path, field}: where the api states its chart total');
    if (isObj(c) && c.chartIds !== undefined && (!isObj(c.chartIds) || !/^\//.test(c.chartIds.path || '') ||
      typeof c.chartIds.list !== 'string' || typeof c.chartIds.field !== 'string')) {
      bad('check.chartIds', '{path, list, field}: a route that lists some charts, and the id in each');
    }
    if (isObj(c) && c.noPlayer !== undefined && (typeof c.noPlayer !== 'string' || !c.noPlayer)) {
      bad('check.noPlayer', 'a name no player can have');
    }
    if (c !== undefined && (!isObj(c) || ['songs', 'charts'].some(function (k) { return c[k] !== undefined && typeof c[k] !== 'number'; }) ||
      ['everyDifficulty', 'allCharts'].some(function (k) { return c[k] !== undefined && typeof c[k] !== 'boolean'; }))) {
      bad('check', 'an object: songs and charts as numbers, everyDifficulty and allCharts true or false');
    }
    if (isObj(c) && def.file !== undefined && ['chartCount', 'chartIds', 'noPlayer'].some(function (k) { return c[k] !== undefined; })) {
      bad('check', 'chartCount, chartIds and noPlayer ask an api, and a file source has none');
    }
    var hex = /^#[0-9a-fA-F]{6}$/;
    if (def.accent !== undefined && (!isObj(def.accent) || !hex.test(def.accent.light) || !hex.test(def.accent.dark))) {
      bad('accent', 'light and dark as #rrggbb');
    }
    var cr = def.credit;
    if (cr !== undefined && (!isObj(cr) || typeof cr.text !== 'string' || !/^https:\/\//.test(cr.url || '') ||
      (cr.note !== undefined && typeof cr.note !== 'string'))) bad('credit', 'text, an https url, and a note as text if any');
    if (isObj(cr) && cr.notWith !== undefined && (!Array.isArray(cr.notWith) || cr.notWith.some(function (n) {
      return typeof n !== 'string' || !n;
    }))) bad('credit.notWith', 'a list of names');
    if (isObj(cr) && cr.ideas !== undefined && (!Array.isArray(cr.ideas) || cr.ideas.some(function (i) {
      return !isObj(i) || typeof i.by !== 'string' || typeof i.text !== 'string' || !/^https:\/\//.test(i.url || '');
    }))) bad('credit.ideas', 'a list of {by, text, url} with https urls');
    // licence: the data's licence, linked after the name, or in the note when there is one
    if (isObj(cr) && cr.licence !== undefined && (!isObj(cr.licence) || typeof cr.licence.text !== 'string' || !cr.licence.text ||
      !/^https:\/\//.test(cr.licence.url || '') || (typeof cr.note === 'string' && cr.note !== '' && cr.note.indexOf(cr.licence.text) < 0))) {
      bad('credit.licence', '{text, url}: an https link, and a note, if any, names the text');
    }
  }

  // check.left: how many records the song and chart lists leave out, and how many charts have no song in the song list
  function checkLeft(def, bad) {
    var l = isObj(def.check) ? def.check.left : undefined;
    if (l !== undefined && (!isObj(l) || Object.keys(l).some(function (k) {
      return ['songs', 'charts', 'noSong'].indexOf(k) < 0 || typeof l[k] !== 'number' || l[k] < 0 || l[k] % 1 !== 0;
    }))) bad('check.left', '{songs, charts, noSong}: whole numbers, the records each list leaves out and the charts with no song');
  }

  // live: poll or none, and the socket for one player
  function checkLive(def, bad) {
    var l = def.live;
    if (l === undefined || def.file !== undefined) return;
    if (!isObj(l) || LIVE.indexOf(l.method) < 0 || (l.method === 'poll' && !(l.minutes >= 1))) {
      bad('live', 'method poll (minutes >= 1) or none');
    }
    var sock = l && l.socket;
    if (sock === undefined) return;
    if (!isObj(sock) || !/^\//.test(sock.path || '') || !isObj(sock.query) || !(sock.heartbeat >= 5 && sock.heartbeat <= 300) ||
      !isObj(sock.fields)) { bad('live.socket', 'path, query, heartbeat (5 to 300 s) and fields'); return; }
    if (JSON.stringify(sock.query).indexOf('{player}') < 0) bad('live.socket.query', 'names the player with {player}');
    Object.keys(MODEL.livePlay).forEach(function (k) {
      if (MODEL.livePlay[k].slice(-1) === '!' && !sock.fields[k]) bad('live.socket.fields', k + ' is required');
    });
  }

  // keep: model fields with fixed values
  function checkKeep(k, name, req, bad) {
    var m = MODEL[REQUESTS[name].model];
    if (req.keep !== undefined && !isObj(req.keep)) bad(k + '.keep', 'an object of fixed model values');
    Object.keys(isObj(req.keep) ? req.keep : {}).forEach(function (f) {
      if (!m[f]) bad(k + '.keep.' + f, 'not in the model');
    });
  }

  // absent: 404, or {status: 404, field, has, noScores, alsoNoScores, gone}: the texts that say none, looked for in the
  // answer's field (with no field, in the answer's text); noScores (player only): the texts that say the player has
  // nothing in this game. alsoNoScores (player only, without noScores): those of has that the api answers a player with
  // nothing in this game too. gone (plays only): the texts that say no such player; has may then be left out
  var texts = function (l) { return Array.isArray(l) && l.length > 0 && l.every(function (h) { return typeof h === 'string' && !!h; }); };
  function okAbsent(a, name) {
    if (a === 404) return true;
    return isObj(a) && a.status === 404 && (a.field === undefined || (typeof a.field === 'string' && !!a.field)) &&
      (texts(a.has) || (a.has === undefined && a.gone !== undefined)) &&
      (a.noScores === undefined || (name === 'player' && texts(a.noScores))) &&
      (a.alsoNoScores === undefined || (name === 'player' && texts(a.alsoNoScores) && a.noScores === undefined && Array.isArray(a.has) &&
        a.alsoNoScores.every(function (h) { return a.has.indexOf(h) >= 0; }))) &&
      (a.gone === undefined || (name === 'plays' && texts(a.gone)));
  }

  // lamps in a request: each ladder names a path (or {path, map}) that gives one of its rungs
  function okLamps(spec, ladders) {
    return isObj(spec) && Object.keys(spec).every(function (n) { return isObj(ladders) && !!ladders[n] && okField(spec[n]); });
  }
  function okFixedLamps(fixed, ladders) {
    return isObj(fixed) && Object.keys(fixed).every(function (n) {
      return isObj(ladders) && !!ladders[n] && ladderIds(ladders[n]).indexOf(String(fixed[n])) >= 0;
    });
  }

  // ladders: name to a list of {id, name}, worst first, each id once
  function checkLadders(def, bad) {
    var l = def.ladders;
    if (l === undefined) return;
    if (!isObj(l)) { bad('ladders', 'an object of name to rungs'); return; }
    Object.keys(l).forEach(function (name) {
      var r = l[name];
      if (!Array.isArray(r) || !r.length || r.some(function (x) {
        return !isObj(x) || (typeof x.id !== 'string' && typeof x.id !== 'number') || x.id === '' || typeof x.name !== 'string' || !x.name;
      }) || repeats(ladderIds(r))) bad('ladders.' + name, 'a list of {id, name}, worst first, each id once');
    });
  }

  // the backlog types a source offers. unplayed is always offered; the others only when declared. each needs the
  // ladder it names mapped by every play request, or the grade or score it reads
  var BACKLOG_TYPES = ['unplayed', 'cleared', 'fullCombo', 'perfect', 'grade', 'score'];
  var LADDER_TYPES = ['cleared', 'fullCombo', 'perfect'];
  // the type the page opens on: unplayed, or a shortcut the source declares (a threshold type has no number to start from)
  function checkDefault(def, bad) {
    var b = isObj(def.backlogs) ? def.backlogs : {};
    var ok = def.defaultBacklog === 'unplayed' || (['cleared', 'fullCombo', 'perfect'].indexOf(def.defaultBacklog) >= 0 && isObj(b[def.defaultBacklog]));
    if (def.defaultBacklog !== undefined && !ok) bad('defaultBacklog', 'unplayed, or a cleared, fullCombo or perfect type this source declares');
    var n = def.backlogNotes;
    if (n !== undefined && (!Array.isArray(n) || n.some(function (x) { return typeof x !== 'string' || !x; }))) {
      bad('backlogNotes', 'a list of text: remarks for the source file\'s readers, never shown');
    }
  }
  function checkBacklogs(def, bad) {
    checkDefault(def, bad);
    var b = def.backlogs;
    if (b === undefined) return;
    if (!isObj(b)) { bad('backlogs', 'an object of backlog types'); return; }
    var lad = isObj(def.ladders) ? def.ladders : {};
    var reqs = [def.requests.plays, def.requests.clears].filter(function (r) { return isObj(r) && r.from === undefined; });
    // the live socket gives plays too: it maps the ladders as well, or a live clear would stay in the backlog
    var sock = def.live && isObj(def.live.socket) && isObj(def.live.socket.fields) ? [{ fields: def.live.socket.fields }] : [];
    var lampMapped = function (name) {
      return reqs.concat(sock).every(function (r) {
        return (isObj(r.fields) && isObj(r.fields.lamps) && r.fields.lamps[name] !== undefined) ||
          (isObj(r.set) && isObj(r.set.lamps) && r.set.lamps[name] !== undefined);
      });
    };
    var carried = function (f) { return reqs.some(function (r) { return isObj(r.fields) && r.fields[f] !== undefined; }); };
    Object.keys(b).forEach(function (t) {
      var e = b[t], k = 'backlogs.' + t;
      if (BACKLOG_TYPES.indexOf(t) < 0) { bad(k, 'not a backlog type (' + BACKLOG_TYPES.join(', ') + ')'); return; }
      if (!isObj(e) || (e.note !== undefined && typeof e.note !== 'string')) { bad(k, 'an object, with note as text if any'); return; }
      var opts = Object.keys(e).filter(function (x) { return x !== 'note'; });
      if (t === 'unplayed') { if (opts.length) bad(k, 'takes no options: a chart with no play is always in it'); return; }
      if (t === 'grade') {
        if (opts.length) bad(k, 'takes no options');
        if (!(def.grades && def.grades.length) || !carried('grade')) bad(k, 'needs grades, and plays that carry a grade');
        return;
      }
      if (t === 'score') {
        if (e.unit !== 'points' && e.unit !== 'percent') bad(k + '.unit', 'points or percent');
        if (e.max !== undefined && !(e.max > 0)) bad(k + '.max', 'a number above 0');
        if (opts.some(function (x) { return ['unit', 'max'].indexOf(x) < 0; })) bad(k, 'only unit and max');
        if (!carried('score')) bad(k, 'needs plays that carry a score');
        return;
      }
      if (LADDER_TYPES.indexOf(t) < 0) return;
      if (opts.some(function (x) { return ['ladder', 'atLeast'].indexOf(x) < 0; })) bad(k, 'only ladder and atLeast');
      if (!lad[e.ladder]) { bad(k + '.ladder', 'a ladder in ladders'); return; }
      if (ladderIds(lad[e.ladder]).indexOf(String(e.atLeast)) < 0) bad(k + '.atLeast', 'a rung of ' + e.ladder);
      if (!lampMapped(e.ladder)) bad(k, 'the ladder ' + e.ladder + ' is not mapped to lamps by every play request');
    });
  }

  // one request: its address parts and its fields against the model
  // from: a request read out of another one's answer, with only these parts of its own. clears from plays: the plays'
  // rows, with keep. player from plays: the lookup is the scores' own answer, so a search is one request. charts from
  // songs: the charts sit inside the song list, at nested
  var FROM = { clears: { from: 'plays', own: ['keep'] }, player: { from: 'plays', own: ['fields', 'reserved'] },
    charts: { from: 'songs', own: ['nested', 'fields'] } };
  // false: nothing more of the request to check
  function checkFrom(name, req, bad, requests) {
    var k = 'requests.' + name, f = FROM[name], other = f && requests[f.from];
    if (!f || req.from !== f.from || !isObj(other) || other.from !== undefined) {
      bad(k + '.from', 'plays on clears or player, songs on charts, and that request is one of its own');
      return false;
    }
    Object.keys(req).forEach(function (x) { if (x !== 'from' && f.own.indexOf(x) < 0) bad(k + '.' + x, 'not with from'); });
    if (name === 'clears') { checkKeep(k, name, req, bad); return false; }
    if (other.paged) bad(k + '.from', 'not from a paged request');
    if (name === 'player' && (other.method === 'POST' || other.absent === undefined)) {
      bad(k + '.from', 'the plays request is a GET with absent: its none is no such player');
    }
    if (name === 'charts' && (typeof req.nested !== 'string' || !req.nested)) {
      bad(k + '.nested', 'a dotted path in a song to its charts, an object of difficulty name to chart');
    }
    if (name === 'charts' && isObj(req.fields) && req.fields.id !== undefined) {
      bad(k + '.fields.id', 'not mapped: it is made from the song, the mode and the name');
    }
    return true;
  }

  // where a request of its own goes: url or path, method and body, query, list, set
  function checkAddress(k, req, bad) {
    if (req.url !== undefined) {
      if (typeof req.url !== 'string' || !/^https:\/\/[^/?#]+\/[^?#]*$/.test(req.url) || req.path !== undefined || req.query !== undefined ||
        req.queryById !== undefined || req.paged) bad(k + '.url', 'an https address with no query, instead of path, query and paged');
    } else if (typeof req.path !== 'string' || req.path.charAt(0) !== '/') bad(k + '.path', 'starts with /');
    if (req.method !== undefined && METHODS.indexOf(req.method) < 0) bad(k + '.method', 'one of ' + METHODS.join(', '));
    if (req.body !== undefined && (req.method !== 'POST' || (typeof req.body !== 'object' && typeof req.body !== 'string'))) {
      bad(k + '.body', 'JSON (an object, a list or text), only with method POST');
    }
    if (req.method === 'POST' && (req.url !== undefined || req.paged)) bad(k + '.method', 'POST is for an api route, not a file or a paged one');
    if (req.query !== undefined && !isObj(req.query)) bad(k + '.query', 'an object');
    if (req.queryById !== undefined && !isObj(req.queryById)) bad(k + '.queryById', 'an object');
    if (req.list !== undefined && typeof req.list !== 'string') bad(k + '.list', 'a dotted path');
    if (req.set !== undefined && !isObj(req.set)) bad(k + '.set', 'an object of fixed model values');
  }

  // charts.also: [{url, fields}], more static files of the chart list. each has its own url, and fields that replace some of
  // the main fields (none new)
  function checkAlso(k, name, req, bad) {
    if (name !== 'charts' || req.url === undefined) { bad(k + '.also', 'only on charts with a url'); return; }
    if (!Array.isArray(req.also) || !req.also.length || req.also.some(function (a) {
      return !isObj(a) || Object.keys(a).some(function (x) { return x !== 'url' && x !== 'fields'; }) || !isObj(a.fields) ||
        typeof a.url !== 'string' || !/^https:\/\/[^/?#]+\/[^?#]*$/.test(a.url) || Object.keys(a.fields).length === 0 ||
        Object.keys(a.fields).some(function (f) { return !isObj(req.fields) || req.fields[f] === undefined || !okField(a.fields[f]); });
    })) bad(k + '.also', 'a list of {url, fields}: an https address with no query, and fields that replace fields of ' + k);
  }

  // charts.where: {dotted path: value}, a text, number, true, false or null, or a list of them (any of)
  function checkWhere(k, name, req, bad) {
    var one = function (x) { return x === null || ['string', 'number', 'boolean'].indexOf(typeof x) >= 0; };
    if (name !== 'charts' || req.url === undefined) { bad(k + '.where', 'only on charts with a url'); return; }
    if (!isObj(req.where) || !Object.keys(req.where).length || Object.keys(req.where).some(function (p) {
      var w = req.where[p];
      return !/^[^.\s]+(\.[^.\s]+)*$/.test(p) || (Array.isArray(w) ? !w.length || !w.every(one) : !one(w));
    })) {
      bad(k + '.where', 'dotted paths of a chart record, each with a value it must hold (text, number, true, false or null), ' +
        'or a list of them');
    }
  }

  // local: the source reads a file (def.file). its plays hold only the fields of one score, which names its chart by
  // gameId and slot, and its lists are static files
  function checkRequest(name, req, bad, requests, ladders, local) {
    var k = 'requests.' + name;
    if (!isObj(req)) { bad(k, 'not an object'); return; }
    if (local && name === 'plays') {
      Object.keys(req).forEach(function (x) { if (x !== 'fields') bad(k + '.' + x, 'not with file: only fields, read from one score of the file'); });
      if (isObj(req.fields) && req.fields.gameId === undefined) bad(k + '.fields.gameId', 'a file\'s scores name their chart by gameId and slot');
    } else if (req.from !== undefined) { if (!checkFrom(name, req, bad, requests)) return; } else checkAddress(k, req, bad);
    if (local && name !== 'plays' && req.from === undefined && req.url === undefined) bad(k + '.url', 'a file source has no api: its lists are static files');
    var m = MODEL[REQUESTS[name].model];
    if (req.single !== undefined && typeof req.single !== 'boolean') bad(k + '.single', 'true or false');
    if (req.also !== undefined) checkAlso(k, name, req, bad);
    if (req.where !== undefined) checkWhere(k, name, req, bad);
    if (req.reserved !== undefined && (name !== 'player' || !Array.isArray(req.reserved) ||
      req.reserved.some(function (n) { return typeof n !== 'string' || !n; }))) bad(k + '.reserved', 'on player: names no player can have');
    if (req.absent !== undefined && (!okAbsent(req.absent, name) || req.paged)) {
      bad(k + '.absent', '404 or {status: 404, field, has, noScores or alsoNoScores on player, gone on plays}, on a request that is ' +
        'not paged');
    }
    checkKeep(k, name, req, bad);
    if (!isObj(req.fields)) { bad(k + '.fields', 'missing'); return; }
    Object.keys(req.fields).forEach(function (f) {
      if (!m[f]) bad(k + '.fields.' + f, 'not in the model (' + Object.keys(m).join(', ') + ')');
      else if (f === 'lamps' ? !okLamps(req.fields[f], ladders) : !okField(req.fields[f])) bad(k + '.fields.' + f, 'a dotted path, or {path, map}, per ladder');
    });
    Object.keys(req.set || {}).forEach(function (f) {
      if (!m[f]) bad(k + '.set.' + f, 'not in the model');
      else if (f === 'lamps' && !okFixedLamps(req.set.lamps, ladders)) bad(k + '.set.lamps', 'ladder names with a rung of that ladder');
    });
    // gameId and slot go together: on a chart list, and on plays that name their chart by them instead of by its id
    var joined = req.fields.gameId !== undefined && req.fields.slot !== undefined;
    if ((req.fields.gameId === undefined) !== (req.fields.slot === undefined)) bad(k + '.fields.gameId', 'goes with slot, and slot with gameId');
    if (joined && name !== 'charts' && req.fields.chart !== undefined) bad(k + '.fields.chart', 'not with gameId and slot: they name the chart');
    if ((req.fields.gameId !== undefined || req.fields.slot !== undefined) && ['charts', 'plays', 'clears'].indexOf(name) < 0) {
      bad(k + '.fields.gameId', 'only on charts, plays and clears');
    }
    Object.keys(m).forEach(function (f) {
      if (m[f].slice(-1) === '!' && req.fields[f] === undefined && !(req.set && req.set[f] !== undefined) &&
        !(f === 'chart' && joined) && !(f === 'id' && name === 'charts' && req.from !== undefined)) {
        bad(k + '.fields.' + f, 'required');
      }
    });
  }

  var FILE_REQUESTS = { songs: 1, charts: 1, plays: 1 };
  function checkRequests(def, bad) {
    if (!isObj(def.requests)) { bad('requests', 'missing'); return; }
    var paged = false, local = def.file !== undefined;
    Object.keys(REQUESTS).forEach(function (name) {
      var req = def.requests[name];
      // a file source: the song and chart lists and the fields of a score. the player and the clears come out of the file
      if (local && !FILE_REQUESTS[name]) {
        if (req !== undefined) bad('requests.' + name, 'not with file: the player and the scores come out of the file');
        return;
      }
      if (req === undefined) { if (local || REQUESTS[name].need) bad('requests.' + name, 'missing'); return; }
      if (req && req.paged) paged = true;
      checkRequest(name, req, bad, def.requests, isObj(def.ladders) ? def.ladders : {}, local);
    });
    checkModes(def, bad);
    Object.keys(def.requests).forEach(function (name) {
      if (!REQUESTS[name]) bad('requests.' + name, 'not a known request (' + Object.keys(REQUESTS).join(', ') + ')');
    });
    // plays that name a chart by gameId and slot need a chart list that has them
    var cf = isObj(def.requests.charts) && isObj(def.requests.charts.fields) ? def.requests.charts.fields : {};
    ['plays', 'clears'].forEach(function (n) {
      var r = def.requests[n];
      if (isObj(r) && isObj(r.fields) && r.fields.gameId !== undefined && (cf.gameId === undefined || cf.slot === undefined)) {
        bad('requests.charts.fields.gameId', 'the charts need gameId and slot, for the plays that join on them');
      }
    });
    if (paged && (!isObj(def.page) || !(def.page.size >= 1) || typeof def.page.take !== 'string' ||
      typeof def.page.skip !== 'string')) bad('page', '{size, take, skip} for paged requests');
  }

  // {mode} and {modeName} are filled in where a player is asked for and in charts.nested, and only a source with modes
  // has them. modes that no request names would change nothing. the live socket is one channel, not one per mode
  function checkModes(def, bad) {
    var named = false;
    Object.keys(def.requests).forEach(function (name) {
      var r = def.requests[name];
      if (!/\{mode(Name)?\}/.test(JSON.stringify(r === undefined ? null : r))) return;
      named = true;
      if (!def.modes) bad('requests.' + name, '{mode} needs modes');
      else if (['player', 'plays', 'clears'].indexOf(name) < 0 && !(name === 'charts' && isObj(r) && r.from !== undefined && !/\{mode/.test(JSON.stringify(r.fields || null)))) {
        bad('requests.' + name, '{mode} is filled in only in player, plays and clears, and in charts.nested');
      }
    });
    if (def.modes !== undefined && !named) bad('modes', 'no request names {mode} or {modeName}');
    if (def.modes !== undefined && isObj(def.live) && def.live.socket !== undefined) bad('live.socket', 'not with modes');
  }

  // problems with a source file, empty when it's fine
  function validate(def) {
    if (!isObj(def)) return ['source: not an object'];
    var out = [];
    var bad = function (k, why) { out.push(k + ': ' + why); };
    [checkTop, checkExtras, checkLeft, checkLive, checkLadders, checkRequests, checkBacklogs].forEach(function (f) { f(def, bad); });
    if (def.file !== undefined) files.checkFileBlock(def, bad);
    return out;
  }

  return { validate: validate };
});
