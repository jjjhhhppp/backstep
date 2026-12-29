// SPDX-License-Identifier: MIT
// backstep: does every source's api still answer the way backstep reads it?
// node tests/live-check.js [id]. exit 0: fine, 1: the answers changed, 2: an api couldn't be reached.
// a few small requests per source (first pages only), a second apart, each with a timeout; only public data,
// no fixed player: the source's probe request names one, or its check names nobody.
// a source read from a file the player picks has no api: its song and chart lists are held to their own counts, and
// no file is read.
'use strict';
var fs = require('fs');
var path = require('path');
var bs = require('../src/backstep.js');
var source = require('../src/source.js');

var dir = path.join(__dirname, '..', 'sources');
// the real api, through the one queue
var asked = {}; // a plain GET asked once a run: two sources of a game can share a list
var real = {
  net: {
    // init: the options of a request that isn't a plain GET, which must reach the fetch
    getJson: function (u, absent, file, init) {
      if (init || absent) return bs.net.getJson(u, absent, file, init);
      return asked[u] || (asked[u] = bs.net.getJson(u, absent, file, init));
    },
    // the first page is enough here, picked out of its answer as net.js does
    getAll: function (mk, size, pick) { return bs.getJson(mk(0)).then(function (a) { return pick ? pick(a) : a; }); }
  },
  getJson: function (u) { return bs.getJson(u); },
  log: function (line) { console.log(line); }
};

function check(ok, what) {
  if (!ok) throw new bs.FormatError(what);
}

// the source files to check: every source of every game in games.json, or the one asked for
function defs(only) {
  var games = JSON.parse(fs.readFileSync(path.join(dir, 'games.json'), 'utf8'));
  var ids = [].concat.apply([], games.map(function (g) { return g.sources; })).filter(function (id) { return !only || id === only; });
  check(ids.length, only ? 'no source ' + only + ' in sources/games.json' : 'no sources in sources/games.json');
  return ids.map(function (id) { return JSON.parse(fs.readFileSync(path.join(dir, id + '.json'), 'utf8')); });
}

// io: {net, getJson, log}, the real ones or a test's
async function one(def, io) {
  var src = source.open(def);
  var raw = {}; // a file source's lists as they came, by address: their own counts are what backstep's are held to
  if (src.local) {
    var inner = io.net;
    io = Object.assign({}, io, { net: Object.assign({}, inner, { getJson: function (u, a, f, i) {
      return inner.getJson(u, a, f, i).then(function (r) { raw[u] = r; return r; });
    } }) });
  }
  var min = def.check || {};
  var songs, charts, mode = src.modes.length ? src.modes[0].id : undefined;
  var enough = function (list, what) {
    check(list.length >= (min.charts || 1), 'charts: only ' + list.length + ' of known difficulties' + what);
    var seen = {};
    list.forEach(function (c) { seen[c.difficulty] = 1; });
    var missing = def.difficulties.filter(function (d) { return !seen[d]; });
    check(!min.everyDifficulty || !missing.length, 'charts: no ' + missing.join(', ') + (what || ' on the first page'));
  };
  if (src.nested) {
    // the charts sit inside the song list: one request, and every mode's list is made from it. the list states no
    // total, so its own count per mode (every chart under the mode, whatever its name) is what backstep's must equal
    var raw = await src.songFile(io.net);
    songs = src.songsOf(raw);
    check(songs.length >= (min.songs || 1), 'songs: only ' + songs.length);
    io.log(def.id + ': songs ' + songs.length);
    (src.modes.length ? src.modes : [{ id: undefined, name: '' }]).forEach(function (m) {
      var list = src.chartsOf(raw, m.id), what = m.name ? ' in ' + m.name : '';
      io.log(def.id + ': the song list has ' + list.listed + ' charts' + what + ', backstep has ' + list.length);
      check(list.listed === list.length, 'charts: backstep has ' + list.length + what + ', the song list has ' + list.listed);
      enough(list, what);
      check(bs.noSong(songs, list) <= src.left.noSong, 'charts: ' + bs.noSong(songs, list) + what + ' have no song in the song list');
      if (m.id === mode) charts = list;
    });
  } else {
    songs = await src.songs(io.net);
    check(songs.length >= (min.songs || 1), 'songs: only ' + songs.length);
    charts = await src.charts(io.net);
    enough(charts, '');
    io.log(def.id + ': songs ' + songs.length + ', charts ' + charts.length + (min.chartCount || min.allCharts ? '' : ' (first pages)'));
  }
  if (min.allCharts) {
    // a list that comes whole and is all of one kind: every record of it must be a chart backstep shows
    io.log(def.id + ': the chart list has ' + charts.listed + ' charts, backstep has ' + charts.length);
    check(charts.listed === charts.length, 'charts: backstep has ' + charts.length + ', the chart list has ' + charts.listed);
  }
  if (src.local) {
    // the lists' own counts: every song, and every chart of a difficulty the source shows, is a row of backstep's or
    // one it left out and counted
    // (a chart list's own difficulty field may be read through a map, and requests.charts.also adds more files)
    var kind = function (x, f) { return typeof f === 'string' ? source.get(x, f) : f.map ? f.map[source.get(x, f.path)] : source.get(x, f.path); };
    var theirs = function (n) {
      var req = def.requests[n], l = req.list ? source.get(raw[req.url], req.list) : raw[req.url];
      if (n === 'songs') return l.length;
      // (and requests.charts.where drops the records that are not of the list)
      var count = function (list, fields) {
        return list.filter(function (x) {
          return (!req.where || source.holds(req.where, x)) && def.difficulties.indexOf(kind(x, fields.difficulty)) >= 0;
        }).length;
      };
      return (req.also || []).reduce(function (sum, a) {
        return sum + count(raw[a.url], Object.assign({}, req.fields, a.fields));
      }, count(l, req.fields));
    };
    var out = function (l) { return l.left ? l.left.count : 0; };
    var ts = theirs('songs'), tc = theirs('charts');
    io.log(def.id + ': the lists have ' + ts + ' songs and ' + tc + ' charts of its difficulties, backstep has ' + songs.length + ' and ' +
      charts.length + ', and left out ' + out(songs) + ' and ' + out(charts));
    check(songs.length + out(songs) === ts, 'songs: backstep has ' + songs.length + ' and left out ' + out(songs) + ', the list has ' + ts);
    check(charts.length + out(charts) === tc, 'charts: backstep has ' + charts.length + ' and left out ' + out(charts) + ', the list has ' + tc);
    // a file's score finds its chart by the game's own song id and difficulty number: two charts under one pair
    // would put a score on the wrong one
    // (a chart listed under several ids has each of them)
    var pairs = {}, twice = charts.filter(function (c) {
      return [].concat(c.gameId).filter(function (g) {
        var k = g + ' ' + c.slot, had = pairs[k];
        pairs[k] = 1;
        return had;
      }).length > 0;
    });
    check(!twice.length, 'charts: ' + twice.length + ' share a game id and difficulty with another chart (' + (twice[0] || {}).id + ')');
    io.log(def.id + ': scores come from a file the player picks, so there is no api to ask');
  }
  // records of the lists that don't read are left out, as many as the source file expects (check.left): more is an
  // error of the read itself (source.js). say how many, and the charts with no song in the list, which the page doesn't
  // show: more of those than the file expects is an error here. a paged list is read only in part, so there they aren't counted
  var none = { count: 0, first: '' }, ls = songs.left || none, lc = charts.left || none, exp = src.left;
  var songless = def.requests.songs.paged ? 0 : bs.noSong(songs, charts);
  if (ls.count || lc.count || songless) {
    io.log(def.id + ': left out, songs ' + ls.count + (ls.first ? ' (' + ls.first + ')' : '') + ', charts ' + lc.count +
      (lc.first ? ' (' + lc.first + ')' : '') + '; charts not shown, their song not in the list: ' + songless);
  }
  check(songless <= exp.noSong, 'charts: ' + songless + ' have no song in the song list, the source file expects ' + exp.noSong);
  if (ls.count < exp.songs || lc.count < exp.charts || (!def.requests.songs.paged && songless < exp.noSong)) {
    io.log(def.id + ': less is left out than check.left says (songs ' + exp.songs + ', charts ' + exp.charts + ', no song ' + exp.noSong +
      '): lower it');
  }
  if (min.chartCount) {
    // the api's own total, one request: backstep's list must be as long
    var said = await io.getJson(def.base + min.chartCount.path);
    var total = source.get(said, min.chartCount.field);
    io.log(def.id + ': the api says ' + total + ' charts, backstep has ' + charts.length);
    check(total === charts.length, 'charts: backstep has ' + charts.length + ', the api says ' + total);
  }
  if (min.chartIds) {
    // some charts as the api lists them, one request: each id must be one of backstep's, or no play would find its chart
    var known = {};
    charts.forEach(function (c) { known[c.id] = 1; });
    var some = source.get(await io.getJson(def.base + min.chartIds.path), min.chartIds.list);
    check(Array.isArray(some) && some.length, 'chart ids: the api lists none');
    var ids = some.map(function (c) { return source.get(c, min.chartIds.field); });
    var odd = ids.filter(function (id) { return !known[id]; });
    check(!odd.length, 'chart ids: ' + odd.length + ' of the ' + ids.length + ' the api lists are not in backstep\'s list (' + odd[0] + ')');
    io.log(def.id + ': all ' + ids.length + ' chart ids the api lists are in backstep\'s ' + charts.length);
  }
  if (min.noPlayer) {
    // a name nobody can have: both player routes must answer "none" in their own words. a route that is gone
    // answers differently, and that is an error here as it is on the page. a source with modes is asked in its first.
    // where the scores route is the lookup too, its none for a player asked for by id is "gone": that is the none here
    check(await src.player(io.net, min.noPlayer, mode) === null, 'player: found a player named ' + min.noPlayer);
    var rows = await (src.plays || src.clears)(io.net, { id: min.noPlayer }, charts, mode).then(null, function (e) {
      if (e.name === 'GoneError') return [];
      throw e;
    });
    check(rows.length === 0, 'plays: ' + rows.length + ' for a player that doesn\'t exist');
    io.log(def.id + ': the player and scores routes answer none for a name nobody has');
  }
  if (!src.probe) return;
  var probe = await src.probe(io.net);
  check(probe.length && probe[0].name, 'probe: no player name');
  var p = await src.player(io.net, probe[0].name);
  check(p, 'player: the probe\'s player not found');
  var clears = await src.clears(io.net, p);
  check(clears.length > 0, 'clears: none for a player the probe found');
  io.log(def.id + ': a public player, ' + clears.length + ' cleared charts on the first page');
}

async function main() {
  var list = defs(process.argv[2]);
  for (var i = 0; i < list.length; i++) await one(list[i], real);
}

module.exports = { defs: defs, one: one, real: real };

if (require.main === module) {
  main().then(function () {
    console.log('ok');
  }, function (e) {
    if (e && e.name === 'NetError') {
      console.log('unreachable: ' + e.message);
      process.exit(2);
    }
    console.log('format changed: ' + (e && e.message ? e.message : e));
    process.exit(1);
  });
}
