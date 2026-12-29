// SPDX-License-Identifier: MIT
/* backstep, requests: asks a source's api for one of its requests and reads the answer as model rows: the address, an
   answer that means none, paged lists, the records a list may leave out, and charts kept inside the song list. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./errors.js')({}), require('./fields.js'));
  } else root.backstepSource = Object.assign(root.backstepSource || {}, factory(root.backstep, root.backstepSource));
})(typeof globalThis !== 'undefined' ? globalThis : this, function (bs, fields) {
  'use strict';

  var FormatError = bs.FormatError;
  var get = fields.get, fill = fields.fill, pick = fields.pick, mapItem = fields.mapItem;
  var isObj = function (x) { return !!x && typeof x === 'object' && !Array.isArray(x); };

  // which model each request fills, and whether a source must have it
  var REQUESTS = {
    songs: { model: 'song', need: true },
    charts: { model: 'chart', need: true },
    player: { model: 'player', need: true },
    clears: { model: 'play', need: true },
    plays: { model: 'play', need: false },
    probe: { model: 'probe', need: false }
  };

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
  function listReader(def, name, fields) {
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
    var read = listReader(def, name), most = leftOf(def)[name];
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
  function readList(net, def, name, vars, byId) {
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
    var rows = mapEach(only ? items.filter(only) : items, listReader(def, 'charts', Object.assign({ id: 'id' }, req.fields)), 'charts', leftOf(def).charts);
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

  return { REQUESTS: REQUESTS, url: url, holds: holds, mapList: mapList, absentOf: absentOf, ask: ask, rowsOf: rowsOf, readList: readList,
    keepRows: keepRows, leftOf: leftOf, modeVars: modeVars, nestedCharts: nestedCharts, gameIdsOf: gameIdsOf };
});
