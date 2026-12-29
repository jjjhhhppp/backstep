// SPDX-License-Identifier: MIT
/* backstep, model: records, lamps, rows and completion: what a player has played, the same for any game. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.backstep = Object.assign(root.backstep || {}, factory(root.backstep || {}));
})(typeof globalThis !== 'undefined' ? globalThis : this, function (bs) {
  'use strict';

  // one row per chart of this kind the player hasn't cleared
  function unplayed(songs, charts, clearedIds, kind) {
    var done = {};
    clearedIds.forEach(function (id) { done[id] = 1; });
    var byId = {};
    songs.forEach(function (s) { byId[s.id] = s; });
    var rows = [];
    charts.forEach(function (c) {
      var s = byId[c.song];
      if (c.difficulty !== kind || done[c.id] || !s) return;
      rows.push({ id: c.id, kind: kind, title: s.title, artist: s.artist, genre: s.genre, bpm: s.bpm,
        added: s.added, level: c.level });
    });
    return rows;
  }

  // how many charts have no song in the song list: no row shows them
  function noSong(songs, charts) {
    var byId = {};
    songs.forEach(function (s) { byId[s.id] = 1; });
    return charts.filter(function (c) { return !byId[c.song]; }).length;
  }

  function counts(songs, charts, clearedIds, kinds) {
    var out = {};
    kinds.forEach(function (k) { out[k] = unplayed(songs, charts, clearedIds, k).length; });
    return out;
  }

  // lamps, worst first: never played, played but never cleared, played where the source has no clears (never failed),
  // cleared, cleared with a full combo
  var LAMPS = ['unplayed', 'failed', 'played', 'cleared', 'fc'];

  // per chart: the best clear if there is one, else the best play; no entry: never played
  // a chart id is only unique within its game: records and rows are keyed game:id when a game is named
  function recKey(game, id) { return game ? game + ':' + id : id; }
  // a play's lamps travel with it when its source has ladders (p.lamps present), and not otherwise
  function withLamps(o, p) { if (p && p.lamps) o.lamps = p.lamps; return o; }
  // two answers' lamps for one chart: the better rung of each ladder (ladders: name to rungs, worst first). with no
  // ladders to rank by, the later one stands
  function bestLamps(a, b, ladders) {
    if (!a || !ladders) return b || a;
    if (!b) return a;
    var out = {};
    Object.keys(a).concat(Object.keys(b)).forEach(function (n) {
      var rungs = (ladders[n] || []).map(function (r) { return String(r.id); });
      var x = rungs.indexOf(String(a[n])), y = rungs.indexOf(String(b[n]));
      out[n] = x < 0 && y < 0 ? null : x >= y ? a[n] : b[n];
    });
    return out;
  }
  // a source may answer with a row per chart and grade and combo, so a chart's lamps are the best over its rows.
  // noClears: the source has no clears (its has.clears is false), so a play is never failed
  function records(clears, plays, game, ladders, noClears) {
    var out = {}, lamps = {};
    var note = function (p) {
      var k = recKey(game, p.chart);
      if (p.lamps) lamps[k] = bestLamps(lamps[k], p.lamps, ladders);
    };
    (plays || []).forEach(function (p) {
      out[recKey(game, p.chart)] = { played: true, cleared: p.cleared === true, score: p.score, grade: p.grade,
        fullCombo: p.cleared === true && p.fullCombo === true };
      // a source with no clears says nothing of them, and a full combo stands without one. never failed. a source that
      // has clears and leaves one out of a row still reads that play as not cleared
      if (noClears) {
        out[recKey(game, p.chart)].noClear = true;
        out[recKey(game, p.chart)].fullCombo = p.fullCombo === true;
      }
      note(p);
    });
    (clears || []).forEach(function (p) {
      out[recKey(game, p.chart)] = { played: true, cleared: true, score: p.score, grade: p.grade, fullCombo: p.fullCombo === true };
      note(p);
    });
    Object.keys(lamps).forEach(function (k) { out[k].lamps = lamps[k]; });
    return out;
  }

  function lampOf(rec) {
    if (!rec) return 'unplayed';
    if (rec.noClear && !rec.cleared) return rec.fullCombo ? 'fc' : 'played';
    return !rec.cleared ? 'failed' : rec.fullCombo ? 'fc' : 'cleared';
  }

  // one row per chart of these difficulties, with its lamp, best score and grade
  function rowsFor(songs, charts, recs, kinds, game) {
    var byId = {};
    songs.forEach(function (s) { byId[s.id] = s; });
    var rows = [];
    charts.forEach(function (c) {
      var s = byId[c.song];
      if (!s || kinds.indexOf(c.difficulty) < 0) return;
      var r = recs[recKey(game, c.id)];
      rows.push(withLamps({ id: c.id, game: game || null, uid: recKey(game, c.id), song: s.id, difficulty: c.difficulty, title: s.title, artist: s.artist, genre: s.genre, bpm: s.bpm,
        added: s.added, level: c.level, lamp: lampOf(r), score: r ? r.score : null, grade: r ? r.grade : null }, r));
    });
    return rows;
  }

  // the backlog the page shows. bl: {type, ladder, rungs (worst first, {id, name}), at (a rung id), score} from pickBacklog.
  // a chart is in it when its value sits below the rung (lamps, grades) or under the score; no value counts as below
  function rungIndex(rungs, v) {
    if (v === null || v === undefined) return -1;
    for (var i = 0; i < rungs.length; i++) if (rungs[i].id === String(v)) return i;
    return -1;
  }
  // among: the threshold types can count only the charts played ('played'), or only those cleared ('cleared')
  var AMONG = ['', 'played', 'cleared'];
  function among(row, scope) {
    if (scope === 'played') return row.lamp !== 'unplayed';
    if (scope === 'cleared') return row.lamp === 'cleared' || row.lamp === 'fc';
    return true;
  }
  function inBacklog(row, bl) {
    if (!bl) return false;
    if (bl.type === 'unplayed') return row.lamp === 'unplayed';
    if (!among(row, bl.among)) return false;
    if (bl.type === 'score') return row.score === null || row.score === undefined || row.score < bl.score;
    var v = bl.type === 'grade' ? row.grade : (row.lamps || {})[bl.ladder]; // a shortcut: the rung of its ladder
    return rungIndex(bl.rungs, v) < rungIndex(bl.rungs, bl.at);
  }
  // the page's pick from the offered types: a lamp or grade needs its rung, a score its number (else null: nothing in it)
  // scope: among which charts a threshold type counts: '' all, 'played', 'cleared'
  function pickBacklog(offered, type, at, score, scope) {
    var it = offered.filter(function (b) { return b.type === type; })[0];
    if (!it) return null;
    if (type === 'unplayed') return { type: type, rungs: [] };
    var am = AMONG.indexOf(scope) >= 0 && scope ? scope : '';
    if (type === 'cleared' && am === 'cleared') am = ''; // not cleared among cleared charts: always empty, so all
    if (type === 'score') {
      return score === null || score === undefined || score === '' || isNaN(score) ? null : { type: type, score: +score, among: am };
    }
    if (type === 'grade') {
      return at === '' || at === null || at === undefined ? null
        : { type: type, ladder: it.ladder, rungs: it.rungs, at: String(at), among: am };
    }
    return { type: type, ladder: it.ladder, rungs: it.rungs, at: it.at, among: am };
  }
  // a play kept before lamps were stored, shown offline: per ladder, the lowest rung its cleared and fullCombo prove.
  // a perfect is never assumed (no flag says it), so such a chart stays under "no perfect" until the scores are read again
  function flagLamps(row, offered) {
    var out = {};
    (offered || []).forEach(function (b) {
      if (!b.ladder || !b.rungs || !b.rungs.length) return;
      if (out[b.ladder] === undefined) out[b.ladder] = b.rungs[0].id;
      var proved = row.cleared === true && (b.type === 'cleared' || (b.type === 'fullCombo' && row.fullCombo === true));
      if (proved && rungIndex(b.rungs, b.at) > rungIndex(b.rungs, out[b.ladder])) out[b.ladder] = b.at;
    });
    return out;
  }
  // the backlog: the rows in the picked backlog
  function backlog(rows, bl) {
    return rows.filter(function (r) { return inBacklog(r, bl); });
  }

  function completion(rows) {
    var n = { total: rows.length, cleared: 0, fc: 0, failed: 0, unplayed: 0, pct: 0 };
    rows.forEach(function (r) {
      if (r.lamp === 'cleared' || r.lamp === 'fc') n.cleared++;
      if (r.lamp === 'fc') n.fc++;
      if (r.lamp === 'failed') n.failed++;
      if (r.lamp === 'unplayed') n.unplayed++;
    });
    n.pct = n.total ? Math.floor(n.cleared * 1000 / n.total) / 10 : 0;
    return n;
  }

  // the kinds offered under "show together with": every kind but the current tab, which is always shown
  function alsoChoices(kinds, current, ticked) {
    var offer = kinds.filter(function (k) { return k !== current; });
    return { offer: offer, ticked: ticked.filter(function (k) { return offer.indexOf(k) >= 0; }) };
  }

  // what to say about a player lookup, only what the service said. an empty answer can be a typo or a private profile
  // (the api serves neither), so it never shows a backlog; a record marked private shows nothing from it; a player
  // found with no scores for the game shows no list either. at: {service, game, name: as typed, mode: its name or '',
  // unsure: the lookup's none can also be a player with nothing in this game, the api's words say, file: the scores are a file's}
  function playerNote(p, nRecords, at) {
    var game = at.game + (at.mode ? ' ' + at.mode : '');
    if (!p && at.unsure) {
      return { show: false, msg: at.service + ' has no ' + game + ' scores for ' + at.name + ': either the name isn\'t on ' +
        at.service + ', or it has no ' + game + ' scores there.' };
    }
    if (!p) {
      return { show: false, msg: at.service + ' has no public player named ' + at.name +
        '. the name may be misspelled, or the profile may be private.' };
    }
    if (p.private === true) return { show: false, msg: 'this profile is private, so nothing from it is shown.' };
    if (at.file) return { show: true, msg: nRecords ? '' : 'no plays yet' };
    if (!nRecords) {
      return { show: false, msg: p.name + ' is on ' + at.service + ', but has no ' + game + ' scores there yet.' };
    }
    return { show: true, msg: '' };
  }

  // live: a new score into the saved data, the way a read would have it (best score per chart, clears apart). the
  // kept row has the higher score's score and grade, and the best of both for the clear, the full combo and each
  // ladder's rung (ladders: name to rungs, worst first), so a higher score with a lower lamp never takes a lamp away
  function mergePlay(d, p, at, ladders) {
    var slim = withLamps({ chart: p.chart, score: p.score, cleared: p.cleared === true, grade: p.grade, fullCombo: p.fullCombo === true }, p);
    var better = function (list) {
      var out = [], seen = false;
      list.forEach(function (r) {
        if (r.chart !== slim.chart) { out.push(r); return; }
        seen = true;
        var hi = (r.score || 0) >= (slim.score || 0) ? r : slim;
        if (hi === r && slim.fullCombo && slim.score === r.score) hi = slim;
        var keep = Object.assign({}, hi, { cleared: r.cleared === true || slim.cleared, fullCombo: r.fullCombo === true || slim.fullCombo });
        if (r.lamps || slim.lamps) keep.lamps = bestLamps(r.lamps, slim.lamps, ladders);
        out.push(keep);
      });
      if (!seen) out.push(slim);
      return out;
    };
    return { clears: slim.cleared ? better(d.clears) : d.clears.slice(), plays: better(d.plays), at: at };
  }

  // the charts that were in a backlog before and are not in it now
  function leftBacklog(before, after, bl) {
    var was = {};
    before.forEach(function (r) { if (inBacklog(r, bl)) was[r.uid] = true; });
    return after.filter(function (r) { return was[r.uid] && !inBacklog(r, bl); });
  }
  // notifications mean one thing per source, whatever backlog is on screen: 'cleared' where the source declares
  // clears (a chart reached the game's normal clear or better; an assist clear sits below it), else 'played'
  // (a chart got its first score)
  function noteKind(offered) {
    return (offered || []).some(function (b) { return b.type === 'cleared'; }) ? 'cleared' : 'played';
  }
  function noteRows(before, after, offered) {
    var bl = noteKind(offered) === 'cleared' ? pickBacklog(offered, 'cleared') : { type: 'unplayed', rungs: [] };
    return leftBacklog(before, after, bl);
  }

  return {
    unplayed: unplayed,
    counts: counts,
    noSong: noSong,
    LAMPS: LAMPS,
    AMONG: AMONG,
    recKey: recKey,
    records: records,
    lampOf: lampOf,
    rowsFor: rowsFor,
    backlog: backlog,
    inBacklog: inBacklog,
    pickBacklog: pickBacklog,
    flagLamps: flagLamps,
    completion: completion,
    alsoChoices: alsoChoices,
    playerNote: playerNote,
    mergePlay: mergePlay,
    leftBacklog: leftBacklog,
    noteKind: noteKind,
    noteRows: noteRows
  };
});
