// SPDX-License-Identifier: MIT
/* backstep, source: reads a game's source file (sources/<id>.json) and turns that game's api answers, or a file the
   player picks (localfile.js), into backstep's model. nothing here knows one game. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./errors.js')({}), require('./localfile.js'));
  else root.backstepSource = factory(root.backstep, root.backstepFile);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (core, files) {
  'use strict';

  var FormatError = core.FormatError, GoneError = core.GoneError;

  // the game-neutral model. a new field is one line here, then its use.
  // types: id (number or text), text, number, bool, date (yyyy-mm-dd); ! = required
  var MODEL = {
    song: { id: 'id!', title: 'text!', artist: 'text', genre: 'text', bpm: 'text', added: 'date' },
    chart: { id: 'id!', song: 'id!', difficulty: 'text!', level: 'number', gameId: 'id', slot: 'id' },
    player: { id: 'id!', name: 'text', private: 'bool' },
    play: { chart: 'id!', score: 'number', cleared: 'bool', grade: 'id', fullCombo: 'bool', lamps: 'lamps', gameId: 'id', slot: 'id' },
    probe: { name: 'text!' },
    livePlay: { player: 'id!', chart: 'id!', score: 'number', cleared: 'bool', grade: 'id', fullCombo: 'bool', lamps: 'lamps' }
  };
  // which model each request fills, and whether a source must have it
  var REQUESTS = {
    songs: { model: 'song', need: true },
    charts: { model: 'chart', need: true },
    player: { model: 'player', need: true },
    clears: { model: 'play', need: true },
    plays: { model: 'play', need: false },
    probe: { model: 'probe', need: false }
  };
  // gameId and slot name a chart the way the game does (its own id for the song, its own number for the difficulty): a
  // source whose plays carry them and no chart id joins them to the chart list on both, exactly. they are in a row only
  // when the request maps them
  var JOINED = { gameId: 1, slot: 1 };
  var ENCODE = ['q-json', 'params'];
  var METHODS = ['GET', 'POST'];
  var LIVE = ['poll', 'none'];

  function get(obj, p) {
    var parts = String(p).split('.');
    for (var i = 0; i < parts.length; i++) {
      if (obj === null || obj === undefined) return undefined;
      obj = obj[parts[i]];
    }
    return obj;
  }

  // "{x}" alone keeps the value's type; inside other text it's put in as text
  function fill(t, vars) {
    if (typeof t === 'string') {
      var whole = /^\{(\w+)\}$/.exec(t);
      if (whole) return vars[whole[1]];
      return t.replace(/\{(\w+)\}/g, function (m, k) { return vars[k] === undefined ? m : String(vars[k]); });
    }
    if (Array.isArray(t)) return t.map(function (x) { return fill(x, vars); });
    if (t && typeof t === 'object') {
      var o = {};
      Object.keys(t).forEach(function (k) { o[k] = fill(t[k], vars); });
      return o;
    }
    return t;
  }

  // "{x}" in a path is the value, escaped for one path segment; a name it doesn't have stays as written
  function fillPath(p, vars) {
    return p.replace(/\{(\w+)\}/g, function (m, k) { return vars[k] === undefined ? m : encodeURIComponent(String(vars[k])); });
  }

  // the address of one request; skip null for an unpaged one. a request with a url is a static file at that address
  function url(def, name, vars, skip, byId) {
    var req = def.requests[name];
    if (req.from) return url(def, req.from, vars, skip, byId);
    if (req.url) return req.url;
    var q = fill(byId && req.queryById ? req.queryById : req.query || {}, vars || {});
    if (req.paged && skip !== null && skip !== undefined) {
      q[def.page.take] = def.page.size;
      q[def.page.skip] = skip;
    }
    var base = def.base + fillPath(req.path, vars || {});
    if (def.encode === 'q-json') return base + '?q=' + encodeURIComponent(JSON.stringify(q));
    var parts = Object.keys(q).map(function (k) {
      var v = q[k];
      return encodeURIComponent(k) + '=' + encodeURIComponent(typeof v === 'object' ? JSON.stringify(v) : String(v));
    });
    return base + (parts.length ? '?' + parts.join('&') : '');
  }

  function coerce(type, v, where) {
    var t = type.replace('!', '');
    var missing = v === undefined || v === null || v === '';
    if (missing && type.slice(-1) === '!') throw new FormatError(where + ': missing');
    if (t === 'text') return missing ? '' : String(v);
    if (t === 'date') return missing ? '' : String(v).slice(0, 10);
    if (missing) return null;
    if (t === 'id') {
      if (typeof v !== 'number' && typeof v !== 'string') throw new FormatError(where + ': not an id');
      return v;
    }
    if (t === 'number') {
      if (typeof v !== 'number') throw new FormatError(where + ': not a number');
      return v;
    }
    if (t === 'bool') {
      if (typeof v !== 'boolean') throw new FormatError(where + ': not true or false');
      return v;
    }
    return v;
  }

  // a field's value: a dotted path, or an object with a path and one way to read it:
  //   map: the raw value is looked up in it, and a value it doesn't have is a FormatError
  //   steps: [{min, id}], best first: the id of the first step the raw number reaches (a number below every step is a FormatError)
  //   div: the raw number divided by it, floor: a raw number below it is it (a score a game marks failed as -1)
  //   add: [spec, spec], two fields or maps whose numbers are summed (a slot from a number and a mode's offset)
  function pick(item, spec, where) {
    if (typeof spec === 'string') return get(item, spec);
    if (spec.add) {
      var sum = 0;
      for (var j = 0; j < spec.add.length; j++) {
        var part = pick(item, spec.add[j], where);
        if (part === undefined || part === null) return part;
        if (typeof part !== 'number') throw new FormatError(where + ': not a number');
        sum += part;
      }
      return sum;
    }
    var raw = get(item, spec.path);
    if (raw === undefined || raw === null) return raw;
    if (spec.steps) {
      if (typeof raw !== 'number') throw new FormatError(where + ': not a number');
      for (var i = 0; i < spec.steps.length; i++) if (raw >= spec.steps[i].min) return spec.steps[i].id;
      throw new FormatError(where + ': ' + raw + ' is below every step');
    }
    if (spec.div) {
      if (typeof raw !== 'number') throw new FormatError(where + ': not a number');
      return Math.max(raw, typeof spec.floor === 'number' ? spec.floor : -Infinity) / spec.div;
    }
    if (!Object.prototype.hasOwnProperty.call(spec.map, raw)) throw new FormatError(where + ': ' + raw + ' is not in the map');
    return spec.map[raw];
  }

  // one answer item into one model row; a model field the source doesn't map is empty.
  // set: fixed values, e.g. cleared: true for a request that asks for cleared plays only
  function mapItem(item, fields, model, set, ladders) {
    var m = MODEL[model];
    var row = {};
    Object.keys(m).forEach(function (k) {
      if (JOINED[k] && fields[k] === undefined) return;
      if (m[k] === 'lamps') {
        if (fields[k] || (set && set[k]) || Object.keys(ladders || {}).length) row[k] = lampsOf(item, fields[k], set && set[k], model + '.lamps', ladders || {});
        return;
      }
      var v = set && set[k] !== undefined ? set[k] : fields[k] === undefined ? undefined : pick(item, fields[k], model + '.' + k);
      // a chart the game lists under several ids has them as a list, each joined to the plays; an empty list is no id
      if (model === 'chart' && k === 'gameId' && Array.isArray(v)) { row[k] = idsOf(v, model + '.' + k); return; }
      // a play that joins on gameId and slot has its chart id from the chart list, after the read
      var type = k === 'chart' && fields.gameId !== undefined && fields.chart === undefined ? 'id' : m[k];
      row[k] = coerce(type, v, model + '.' + k);
    });
    return row;
  }

  function idsOf(list, where) {
    var out = [];
    list.forEach(function (x) {
      var id = coerce('id!', x, where);
      if (out.map(String).indexOf(String(id)) < 0) out.push(id);
    });
    return out.length ? out : null;
  }

  function ladderIds(list) { return (list || []).map(function (r) { return String(r.id); }); }

  // a play's lamps: one rung per ladder, from the answer or fixed by the request (set). a rung the ladder lacks is a format error
  function lampsOf(item, spec, fixed, where, ladders) {
    var out = {};
    Object.keys(ladders).forEach(function (name) {
      var v = fixed && fixed[name] !== undefined ? fixed[name]
        : spec && spec[name] !== undefined ? pick(item, spec[name], where + '.' + name) : undefined;
      if (v === undefined || v === null) { out[name] = null; return; }
      if (ladderIds(ladders[name]).indexOf(String(v)) < 0) throw new FormatError(where + '.' + name + ': ' + v + ' is not a rung of ' + name);
      out[name] = String(v);
    });
    return out;
  }

  // keep: only the rows whose model fields have these fixed values (a route that answers every pb, say)
  function keepRows(rows, keep) {
    if (!keep) return rows;
    return rows.filter(function (r) { return Object.keys(keep).every(function (k) { return r[k] === keep[k]; }); });
  }

  // the song and chart lists: a record that doesn't read (a song whose title is empty, say) is left out and counted, so
  // it can't sink the whole list. the source file says how many each list leaves out (check.left, none where it says
  // nothing): more than that is a list that changed, an error. the count and the first reason ride on the list as
  // left: {count, first}, not as a row
  var LENIENT = { songs: 1, charts: 1 };
  function leftOf(def) {
    var l = isObj(def.check) && isObj(def.check.left) ? def.check.left : {};
    return { songs: l.songs || 0, charts: l.charts || 0, noSong: l.noSong || 0 };
  }
  function mapEach(list, fn, name, most) {
    var rows = [], count = 0, first = '';
    list.forEach(function (x) {
      if (!LENIENT[name]) { rows.push(fn(x)); return; }
      try { rows.push(fn(x)); } catch (e) {
        if (e.name !== 'FormatError') throw e;
        count++;
        first = first || e.message;
      }
    });
    if (count > (most || 0)) {
      throw new FormatError(name + ': ' + count + ' of ' + list.length + ' records don\'t read, the source file expects ' + (most || 0) +
        ' (' + first + ')');
    }
    Object.defineProperty(rows, 'left', { value: { count: count, first: first } });
    return rows;
  }

  // o.only: keeps the answer items it is true of, before they are mapped. o.read: one item as a row (mapItem, when left
  // out). o.name and o.most: the request and how many records it may leave out, for mapEach
  function mapList(answer, req, model, ladders, o) {
    o = o || {};
    var list = req.list ? get(answer, req.list) : answer;
    // single: the answer is one object; none is absent (req.absent), so anything else is a format error
    if (req.single) {
      if (!isObj(list)) throw new FormatError(model + ': not one object');
      return [mapItem(list, req.fields, model, req.set, ladders)];
    }
    if (!Array.isArray(list)) throw new FormatError(model + ': not a list');
    return mapEach(o.only ? list.filter(o.only) : list, o.read || function (x) { return mapItem(x, req.fields, model, req.set, ladders); },
      o.name, o.most);
  }

  // one answer item of a request as a row. where the plays find their chart by gameId and slot, a chart with one of them
  // missing could never have a play: it doesn't read, and is left out and counted like any other record
  function reader(def, name, fields) {
    var req = def.requests[name];
    var joined = name === 'charts' && ['plays', 'clears'].some(function (n) {
      var r = def.requests[n];
      return isObj(r) && isObj(r.fields) && r.fields.gameId !== undefined;
    });
    return function (x) {
      var row = mapItem(x, fields || req.fields, REQUESTS[name].model, req.set, def.ladders);
      if (joined && (row.gameId === null || row.slot === null)) {
        throw new FormatError('chart.' + (row.gameId === null ? 'gameId' : 'slot') + ': missing');
      }
      return row;
    };
  }

  // what a request's absent is for the net: the status, or {status, says}: says(answer, text) is true when the answer's
  // field holds one of the texts in has, or, with no field, when the answer's own text does (an answer that isn't JSON).
  // the same status with other words (a route the api doesn't have) is an error. noScores, on the player request: the
  // texts that say the player is there but has nothing in this game; heard sets heard.noScores. alsoNoScores, on the
  // player request: the texts of has that the api answers a player with nothing in this game too (heard.either).
  // gone, on the plays request: the texts that say there is no such player (heard.gone)
  function absentOf(req, heard) {
    var a = req.absent;
    if (!isObj(a)) return a;
    var hit = function (list, v) { return typeof v === 'string' && (list || []).some(function (h) { return v.indexOf(h) >= 0; }); };
    var has = function (v) {
      if (hit(a.noScores, v)) { if (heard) heard.noScores = true; return true; }
      if (hit(a.gone, v)) { if (heard) heard.gone = true; return true; }
      if (hit(a.alsoNoScores, v)) { if (heard) heard.either = true; return true; }
      return hit(a.has, v);
    };
    return { status: a.status,
      says: function (answer, text) { return has(a.field === undefined ? text : get(answer, a.field)); },
      saysText: function (text) { return a.field === undefined && has(text); } };
  }

  // one request's answer as the api gave it: {answer, heard}. answer undefined: the api said none (req.absent)
  function ask(net, def, name, vars, byId) {
    var req = def.requests[name];
    var p, heard = {};
    if (req.paged) {
      p = net.getAll(function (skip) { return url(def, name, vars, skip, byId); }, def.page.size,
        function (page) { return req.list ? get(page, req.list) : page; });
    } else if (req.method === 'POST') {
      // a JSON body, filled in like the query is
      p = net.getJson(url(def, name, vars, null, byId), absentOf(req, heard), false,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fill(req.body === undefined ? null : req.body, vars)) });
    } else p = net.getJson(url(def, name, vars, null, byId), absentOf(req, heard), !!req.url);
    return p.then(function (answer) { return { answer: answer, heard: heard }; });
  }
  // what ask() got, as the request's model rows
  function rowsOf(def, name, got, vars) {
    var req = def.requests[name], answer = got.answer;
    // absent: the api answered with the status named in req.absent (net.js). a player with nothing in this game is
    // the name as typed, found, with no plays
    if (answer === undefined) {
      if (got.heard.noScores) return [{ id: vars.name, name: String(vars.name), private: null }];
      var none = [];
      if (got.heard.either) Object.defineProperty(none, 'either', { value: true });
      return none;
    }
    var read = reader(def, name), most = leftOf(def)[name];
    var rows = req.paged ? mapEach([].concat(answer), read, name, most)
      : mapList(answer, req, REQUESTS[name].model, def.ladders, { only: name === 'charts' ? chartsOnly(def, req) : null, read: read, name: name, most: most });
    var left = rows.left;
    // listed: how many records a list that came whole has, of any kind, to compare with the count expected
    var all = req.paged ? null : req.list ? get(answer, req.list) : answer;
    if (Array.isArray(all) && name === 'charts' && req.where) all = all.filter(function (x) { return holds(req.where, x); });
    if (name === 'charts') rows = rows.filter(function (c) { return def.difficulties.indexOf(c.difficulty) >= 0; });
    rows = keepRows(rows, req.keep);
    if (left) Object.defineProperty(rows, 'left', { value: left });
    if (Array.isArray(all)) Object.defineProperty(rows, 'listed', { value: all.length });
    return rows;
  }
  // a request's own list, and the lists of requests.charts.also: more static files of the same chart list, each read like the
  // main one with its own fields over the main fields, key by key. their rows follow the main list's, and what the lists
  // left out and their own counts are summed
  function alsoOf(def, a) {
    var req = def.requests.charts;
    return Object.assign({}, def, { requests: Object.assign({}, def.requests, {
      charts: Object.assign({}, req, { url: a.url, also: undefined, fields: Object.assign({}, req.fields, a.fields) })
    }) });
  }
  function load(net, def, name, vars, byId) {
    var one = function (d) { return ask(net, d, name, vars, byId).then(function (got) { return rowsOf(d, name, got, vars); }); };
    var more = name === 'charts' && def.requests.charts.also;
    if (!more) return one(def);
    return Promise.all([one(def)].concat(more.map(function (a) { return one(alsoOf(def, a)); }))).then(function (lists) {
      var rows = [].concat.apply([], lists), first = '', count = 0, listed = 0;
      lists.forEach(function (l) {
        if (l.left) { count += l.left.count; first = first || l.left.first; }
        listed += l.listed || 0;
      });
      Object.defineProperty(rows, 'left', { value: { count: count, first: first } });
      Object.defineProperty(rows, 'listed', { value: listed });
      return rows;
    });
  }

  // what a mode fills into a request: {mode} is its id, {modeName} its name
  function modeVars(mode) { return mode ? { mode: mode.id, modeName: mode.name } : {}; }

  // charts kept inside the song list (charts.from songs): at the nested path each song holds an object of difficulty
  // name to chart, for one mode where the path names it. a chart is read from {song, key, chart}: the song it sits in, its
  // name there and its own object, so a chart's keys can never stand in for the song's. its id is made here, from the
  // song's id, the mode's and the name. listed: how many charts the list itself has for the mode, whatever their name
  function nestedCharts(def, answer, mode) {
    var sreq = def.requests.songs, req = def.requests.charts;
    var list = sreq.list ? get(answer, sreq.list) : answer;
    if (!Array.isArray(list)) throw new FormatError('chart: the song list is not a list');
    var at = fill(req.nested, modeVars(mode)), items = [];
    list.forEach(function (song) {
      var held = get(song, at);
      if (held === undefined || held === null) return; // a song with no chart in this mode
      if (!isObj(held)) throw new FormatError('chart: ' + at + ' is not an object of charts');
      var sid = pick(song, sreq.fields.id, 'song.id');
      Object.keys(held).forEach(function (key) {
        items.push({ song: song, key: key, chart: held[key], id: [sid].concat(mode ? [mode.id] : [], [key]).join(':') });
      });
    });
    var only = inKinds(def, req);
    var rows = mapEach(only ? items.filter(only) : items, reader(def, 'charts', Object.assign({ id: 'id' }, req.fields)), 'charts', leftOf(def).charts);
    var left = rows.left;
    rows = rows.filter(function (c) { return def.difficulties.indexOf(c.difficulty) >= 0; });
    Object.defineProperty(rows, 'left', { value: left });
    Object.defineProperty(rows, 'listed', { value: items.length });
    return rows;
  }

  // requests.charts.where: raw dotted paths with their fixed value (null for none, a list for any of; a path that holds a
  // list matches when any item does). a record it drops is not shown and not left out: it is not of this list
  function holds(where, x) {
    return Object.keys(where).every(function (p) {
      var v = get(x, p), have = Array.isArray(v) ? v : [v === undefined ? null : v];
      return have.some(function (h) { return [].concat(where[p]).indexOf(h) >= 0; });
    });
  }
  function chartsOnly(def, req) {
    var kind = inKinds(def, req), w = req.where;
    return !w ? kind : function (x) { return holds(w, x) && (!kind || kind(x)); };
  }
  // the charts of the difficulties the source lists, before their fields are read: a chart of another kind (a mode the
  // page doesn't show) needn't have fields that map
  function inKinds(def, req) {
    var f = req.fields.difficulty;
    if (typeof f !== 'string') return null;
    return function (x) { return def.difficulties.indexOf(get(x, f)) >= 0; };
  }

  // plays that name a chart by gameId and slot, as the chart it is in the chart list. a play of no listed chart (a mode or
  // a song the list lacks) is left out. two charts with one gameId and slot would make the join a guess: an error
  function joinPlays(rows, charts) {
    if (!charts) throw new FormatError('plays: need the chart list to find each chart');
    var at = {};
    charts.forEach(function (c) {
      [].concat(c.gameId).forEach(function (g) {
        var k = String(g) + ':' + String(c.slot);
        if (at[k] !== undefined) throw new FormatError('charts: ' + k + ' is two charts');
        at[k] = c.id;
      });
    });
    var out = [];
    rows.forEach(function (r) {
      var id = at[String(r.gameId) + ':' + String(r.slot)];
      if (id !== undefined) out.push(Object.assign({}, r, { chart: id }));
    });
    return out;
  }
  // the ids the game gives the songs of the chart list, once each: for a request that asks for those (body {gameIds})
  function gameIdsOf(charts) {
    var seen = {}, out = [];
    (charts || []).forEach(function (c) {
      [].concat(c.gameId).forEach(function (g) {
        if (g !== null && g !== undefined && !seen[g]) { seen[g] = 1; out.push(g); }
      });
    });
    return out.sort(function (a, b) { return a - b; });
  }

  // a request that says whether a play is a clear: maps cleared, or sets it
  function hasClear(r) {
    return isObj(r) && r.from === undefined && ((isObj(r.fields) && r.fields.cleared !== undefined) || (isObj(r.set) && r.set.cleared !== undefined));
  }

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
    if (def.file !== undefined) files.check(def, bad);
    return out;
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
    // lookup: the request whose answer is the player lookup too (player.from). its none is no such player
    var lookup = def.requests.player.from;
    // a request for one player, in one mode. charts: the chart list, for plays that join on gameId and slot or ask for
    // {gameIds}. a player just looked up through this request brings its answer along (p.held): it is read once from
    // there, with no second request
    var withPlayer = function (name) {
      var r = def.requests[name];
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
    };
    var nested = def.requests.charts.from !== undefined; // the charts sit inside the song list
    var file = function (net) { return ask(net, def, 'songs', {}).then(function (got) { return got.answer; }); };
    var songsOf = function (answer) { return rowsOf(def, 'songs', { answer: answer, heard: {} }, {}); };
    var chartsOf = function (answer, mode) { return nestedCharts(def, answer, modeOf(mode)); };
    var same = function (p, name) {
      var want = String(name).toLowerCase();
      return String(p.name).toLowerCase() === want || String(p.id).toLowerCase() === want;
    };
    var plays = def.requests.plays ? withPlayer('plays') : null;
    var reserved = (def.requests.player.reserved || []).map(function (n) { return String(n).toLowerCase(); });
    var from = def.requests.clears.from; // clears are the cleared plays of one read of the plays route
    var clears = from ? function (net, p, charts, mode) { return plays(net, p, charts, mode).then(function (rows) { return keepRows(rows, def.requests.clears.keep); }); }
      : withPlayer('clears');
    return Object.assign(shared(def, game), {
      // the modes a player's scores are read by, one read each ({id, name}); none for most sources
      modes: modes,
      // nested: the charts are made from the song list's own answer. file reads that answer, once for the songs and
      // every mode's charts; songsOf and chartsOf make the lists from it
      nested: nested,
      file: nested ? file : null,
      songsOf: nested ? songsOf : null,
      chartsOf: nested ? chartsOf : null,
      local: null, // the scores come from the api, not from a file the player picks
      live: def.live || { method: 'none' },
      playsInCharts: !!def.playsInCharts, // every play is of a listed chart: plays where none is are a format error
      // the live channel, when the source has one: its address for a player, and a message as a play (null: not a play)
      socketUrl: def.live && def.live.socket ? function (p) {
        var s = def.live.socket;
        return def.base.replace(/^https:/, 'wss:') + s.path + '?q=' + encodeURIComponent(JSON.stringify(fill(s.query, { player: p.id }))) +
          '&heartbeat=' + s.heartbeat;
      } : null,
      heartbeat: def.live && def.live.socket ? def.live.socket.heartbeat : 0,
      liveItem: function (m) {
        if (!m || typeof m !== 'object' || m._heartbeat) return null;
        try { return mapItem(m, def.live.socket.fields, 'livePlay', undefined, def.ladders || {}); } catch (e) { return null; }
      },
      songs: function (net) { return load(net, def, 'songs', {}); },
      charts: function (net, mode) {
        return nested ? file(net).then(function (answer) { return chartsOf(answer, mode); }) : load(net, def, 'charts', {});
      },
      // heard: given, heard.either is set when the api's none can also be a player with nothing in this game
      player: function (net, name, mode, heard) {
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
        return load(net, def, 'player', { name: name, id: byId ? +name : name }, byId).then(function (list) {
          if (list.either && heard) heard.either = true;
          return list.filter(function (p) { return same(p, name); })[0] || null;
        });
      },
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
      probe: def.requests.probe ? function (net) { return load(net, def, 'probe', {}); } : null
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
    var held = files.reader(def, { get: get, mapItem: mapItem, joinPlays: joinPlays });
    var soon = function (fn) {
      return function (net, a, charts) { return Promise.resolve().then(function () { return fn(a, charts); }); };
    };
    var scores = function (p, charts) { return held.scores(p.id, charts); };
    return Object.assign(shared(def, game), {
      modes: [], nested: false, file: null, songsOf: null, chartsOf: null,
      local: held.local,
      live: { method: 'none' }, // a file doesn't change while the page is open
      playsInCharts: false,     // the reader refuses a file whose scores fit no chart itself
      socketUrl: null, heartbeat: 0,
      songs: function (net) { return load(net, def, 'songs', {}); },
      charts: function (net) { return load(net, def, 'charts', {}); },
      player: soon(held.player),
      clears: soon(function (p, charts) { return scores(p, charts).clears; }),
      plays: soon(function (p, charts) { return scores(p, charts).plays; }),
      clearsOf: null,
      scores: soon(scores),
      probe: null
    });
  }

  return { MODEL: MODEL, REQUESTS: REQUESTS, get: get, holds: holds, fill: fill, url: url, mapItem: mapItem, mapList: mapList,
    absentOf: absentOf, load: load, joinPlays: joinPlays, validate: validate, open: open };
});
