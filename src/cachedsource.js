// SPDX-License-Identifier: MIT
/* backstep, cachedsource: a game's lists and a player's scores, through the browser cache, with an older copy when
   offline. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.backstep = Object.assign(root.backstep || {}, factory(root.backstep || {}));
})(typeof globalThis !== 'undefined' ? globalThis : this, function (bs) {
  'use strict';

  var FormatError = bs.FormatError,
    net = bs.net,
    DAY = bs.DAY,
    MIN15 = bs.MIN15,
    cget = bs.cget,
    cset = bs.cset,
    cdel = bs.cdel,
    flagLamps = bs.flagLamps;

  // plays, none of them of a chart in the list: the ids don't fit (a re-keyed list, say)
  function strangers(charts, plays) {
    if (!charts || !plays.length) return false;
    var known = {};
    charts.forEach(function (c) { known[c.id] = true; });
    return !plays.some(function (r) { return known[r.chart]; });
  }

  // a source's answer as the page keeps it. for a source whose plays are all of listed charts, plays that fit none
  // are an answer backstep can't read, not a player with everything still to do
  function kept(src, charts, got) {
    if (src.playsInCharts && strangers(charts, got.plays)) {
      throw new FormatError('scores: none of the ' + got.plays.length + ' charts played is in the chart list');
    }
    var slim = function (r) {
      var o = { chart: r.chart, score: r.score, cleared: r.cleared, grade: r.grade, fullCombo: r.fullCombo };
      if (r.lamps) o.lamps = r.lamps;
      return o;
    };
    return { clears: got.clears.map(slim), plays: got.plays.map(slim), at: Date.now() };
  }

  // offline, a copy kept before lamps is still the last list there is: each play gets the rungs its flags prove
  function lampless(src, v) {
    if (!v || !src.lamped || !Array.isArray(v.plays)) return v;
    var f = function (r) { return r && !r.lamps ? Object.assign({}, r, { lamps: flagLamps(r, src.backlogs) }) : r; };
    return Object.assign({}, v, { clears: Array.isArray(v.clears) ? v.clears.map(f) : v.clears, plays: v.plays.map(f) });
  }

  // where a list is kept: a chart list read from static files has the files' addresses in its key, so a copy made before a file
  // was added, or before a pin moved, is not used. the old key ages out with the rest
  function listKey(src, name) {
    var req = src.def && src.def.requests && src.def.requests[name];
    if (name !== 'charts' || !req || !req.url) return src.id + ':' + name;
    var s = [req.url].concat((req.also || []).map(function (a) { return a.url; })).join(' '), h = 5381;
    for (var i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
    return src.id + ':' + name + ':' + h.toString(36);
  }

  // a list as it is kept: the field names once, then each row as an array of its values, in a form with a mark of its
  // own ({p: 1}), so a list kept before it (a bare array) is never read as one. a row that doesn't fit the fields (other
  // keys, a missing value) stays as it is, and a list of anything but plain rows is kept as it is, with no fields
  function plain(r) { return !!r && typeof r === 'object' && !Array.isArray(r); }
  function packList(list) {
    var f = list.length && list.every(plain) ? Object.keys(list[0]) : [];
    var fits = function (r) {
      var k = Object.keys(r);
      return k.length === f.length && f.every(function (n) { return Object.prototype.hasOwnProperty.call(r, n) && r[n] !== undefined; });
    };
    return { p: 1, f: f, r: !f.length ? list.slice() : list.map(function (r) { return fits(r) ? f.map(function (n) { return r[n]; }) : r; }) };
  }
  // the list a kept form holds, or null for anything else (an older kept list, a damaged one)
  function unpackList(v) {
    if (!v || v.p !== 1 || !Array.isArray(v.f) || !Array.isArray(v.r)) return null;
    if (!v.f.length) return v.r.slice();
    return v.r.map(function (r) {
      if (!Array.isArray(r)) return r;
      var o = {};
      v.f.forEach(function (n, i) { o[n] = r[i]; });
      return o;
    });
  }

  // a source whose charts sit inside its song list (src.nested): that answer is asked for once and kept once, a day,
  // and the songs and each mode's charts are made from it. it is kept with its time, so a tab left open reads it
  // again after a day; two reads at once share the one request
  function cachedSongFile(src, say) {
    var file = null, flying = null, fk = src.id + ':file';
    return function () {
      if (!file) file = cget(fk, DAY);
      if (file && Date.now() - file.at < DAY) return Promise.resolve(file.d);
      if (flying) return flying;
      say('reading the song list');
      var mine = flying = src.songFile(net).then(function (d) {
        if (!src.songsOf(d).length) throw new FormatError('songs: none');
        file = { at: Date.now(), d: d };
        cset(fk, file);
        return d;
      }).catch(function (e) {
        var old = cget(fk, Infinity); // offline: an older copy beats nothing, and the next read asks again
        if (e.name !== 'NetError' || !old) throw e;
        return old.d;
      });
      var end = function () { if (flying === mine) flying = null; };
      mine.then(end, end);
      return mine;
    };
  }

  // the song and chart lists, read once a day. chartsOf(mode): the charts as last read
  function cachedLists(src, say) {
    var seen = {}; // the lists as last read, for checks against them
    var seenAt = {}; // when each was read: a list read this visit, less than a day ago, is not read or parsed again
    var left = {}; // how many records each list left out when it was read: kept beside the list, which can't carry it
    var list = function (name, what) {
      if (seen[name] && Date.now() - seenAt[name] < DAY) return Promise.resolve(seen[name]);
      var lk = src.id + ':left:' + name, k = listKey(src, name);
      var kept = unpackList(cget(k, DAY));
      var fetch = function () {
        say('reading the ' + what + ' list');
        return src[name](net);
      };
      var got = kept && kept.length ? Promise.resolve(kept) : fetch().then(function (d) {
        if (!d.length) throw new FormatError(name + ': none');
        cset(lk, { count: d.left ? d.left.count : 0 });
        cset(k, packList(d));
        return d;
      }, function (e) {
        var old = unpackList(cget(k, Infinity)); // offline: an older copy beats nothing
        if (e.name === 'NetError' && old && old.length) return old;
        throw e;
      });
      return got.then(function (d) {
        left[name] = (cget(lk, Infinity) || { count: 0 }).count;
        seenAt[name] = Date.now();
        return (seen[name] = d);
      });
    };
    var songFile = cachedSongFile(src, say);
    function songs() {
      if (!src.nested) return list('songs', 'song');
      return songFile().then(function (d) {
        var s = src.songsOf(d);
        left.songs = s.left.count;
        return (seen.songs = s);
      });
    }
    // mode: the mode's id, for a source that has modes; each mode's charts are a list of their own
    function charts(mode) {
      if (!src.nested) return list('charts', 'chart');
      return songFile().then(function (d) {
        var c = src.chartsOf(d, mode);
        if (!c.length) throw new FormatError('charts: none');
        left.charts = c.left.count;
        return (seen['charts:' + mode] = c);
      });
    }
    var chartsOf = function (mode) { return src.nested ? seen['charts:' + mode] : seen.charts; };
    return {
      songs: songs,
      charts: charts,
      left: function () { return { songs: left.songs || 0, charts: left.charts || 0 }; },
      chartsOf: chartsOf
    };
  }

  // a player by name, the lookup kept a day
  function cachedPlayer(src, say) {
    var pk = function (name) { return src.id + ':player:' + name.toLowerCase(); };
    // heard: given, heard.either is set when the api's none can also be a player with nothing in this game
    function player(name, mode, heard) {
      // a file's player is found in the file as picked: nothing of it is looked up or kept
      if (src.local) return src.player(net, name);
      var k = pk(name);
      var v = cget(k, DAY);
      if (v) return Promise.resolve(v);
      say('looking up ' + name);
      return src.player(net, name, mode, heard).then(function (p) {
        if (p) cset(k, p);
        return p;
      }, function (e) {
        var old = cget(k, Infinity);
        if (e.name === 'NetError' && old) return old;
        throw e;
      });
    }
    return {
      player: player,
      // a name whose player is gone: the lookup kept for it is dropped, so the next search asks again
      forget: function (name) { cdel(pk(name)); }
    };
  }

  // a player's scores, kept a quarter of an hour. chartsOf(mode): the chart list they are read against
  function cachedScores(src, say, chartsOf) {
    // the scores as kept: when the clears are the source's cleared plays, the plays only, and the clears made again
    // a source with modes keeps each mode's scores apart
    var key = function (p, mode) { return src.id + ':plays:' + (mode ? mode + ':' : '') + p.id; };
    // a copy kept before lamps were stored has none: a source with ladders reads it as missing, and reads the scores again
    var unpack = function (v) {
      if (v && src.lamped && [].concat(v.clears || [], v.plays || []).some(function (r) { return !r.lamps; })) return null;
      return v && src.clearsOf ? { clears: src.clearsOf(v.plays), plays: v.plays, at: v.at } : v;
    };
    function save(p, d, mode) {
      cset(key(p, mode), src.clearsOf ? { plays: d.plays, at: d.at } : d);
    }
    // a player's best clears and best plays, in one mode; fresh: past the cache. a lookup that brought the scores with
    // it (p.held) is newer than any copy kept. a player the api no longer has is an error (GoneError), never kept as
    // a player with no plays
    function scores(p, fresh, mode) {
      // a file's scores are made from the file in memory on every read and never kept, so a reload asks for the
      // file again. file: what was and wasn't read of it (the reader's counts)
      if (src.local) {
        return src.scores(net, p, chartsOf(mode)).then(function (got) {
          return Object.assign(kept(src, chartsOf(mode), got), { file: got.counts });
        });
      }
      var k = key(p, mode);
      var v = fresh || p.held ? null : unpack(cget(k, MIN15));
      if (v) return Promise.resolve(v);
      say('reading ' + p.name + '\'s scores');
      return src.scores(net, p, chartsOf(mode), mode).then(function (got) {
        var d = kept(src, chartsOf(mode), got);
        // no scores is not kept, and an older copy goes: the next search asks again, and offline shows no old list
        if (d.clears.length + d.plays.length) save(p, d, mode);
        else cdel(k);
        return d;
      }).catch(function (e) {
        // offline: the last scores kept in this browser, marked as old (never as no plays)
        var old = fresh ? null : unpack(lampless(src, cget(k, Infinity)));
        if (e.name !== 'NetError' || !old) throw e;
        old.failed = { e: e, at: Date.now() };
        return old;
      });
    }
    return { scores: scores, save: save };
  }

  // src: the opened source; say(msg): the status line
  function cachedSource(src, say) {
    var lists = cachedLists(src, say), who = cachedPlayer(src, say), scores = cachedScores(src, say, lists.chartsOf);
    return {
      songs: lists.songs,
      charts: lists.charts,
      left: lists.left,
      player: who.player,
      forget: who.forget,
      scores: scores.scores,
      save: scores.save
    };
  }

  return {
    cachedSource: cachedSource,
    listKey: listKey,
    packList: packList,
    unpackList: unpackList
  };
});
