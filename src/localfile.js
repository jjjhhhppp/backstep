// SPDX-License-Identifier: MIT
/* backstep, localfile: a source whose scores come from a file the player picks, the save of their own local server.
   the text is read by the page, handed to read() here, held in memory for the visit and never stored or sent.
   nothing here knows one game or one server: a source file's `file` block names the format, which records are
   scores, whose they are and how one record holds its plays. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./errors.js')({}), require('./fields.js'));
  } else root.backstepFile = factory(root.backstep, root.backstepSource);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (bs, fields) {
  'use strict';

  var FileError = bs.FileError;
  var get = fields.get, mapItem = fields.mapItem, joinPlays = fields.joinPlays;
  var MAX = 64 * 1024 * 1024; // the largest file read: its size in bytes before it is read, its length after
  var CORRUPT = 0.1;          // NeDB's own default: more lines than this share that don't read, and the file is refused

  // what the player is told when a file can't be used: fixed words, with counts and names from the source file.
  // the parser's own message and the file's values never go in, as either could quote a card number or a pin
  var TEXT = {
    big: 'that file is over 64 MiB, more than backstep reads.',
    empty: 'that file is empty.',
    corrupt: 'more than a tenth of that file\'s lines don\'t read: it is damaged, or it isn\'t a save file of this kind.',
    notJson: 'that file isn\'t one JSON object, so it isn\'t a save file of this kind.',
    noTable: function (t) { return 'that file has no ' + [].concat(t).join(' or ') + ' table: it is another server\'s file, or this game was never played on it.'; },
    none: function (name) { return 'that file holds no score record of this game: is it ' + name + '?'; },
    unread: function (n) {
      return 'none of this player\'s ' + n + ' score record' + (n === 1 ? '' : 's') + ' reads as a score of this game: is the file another game\'s save?';
    },
    strange: function (n, lacks) {
      return 'none of the ' + n + ' score' + (n === 1 ? '' : 's') + ' read is of a chart in the chart list: is the file another game\'s save?' +
        (lacks ? ' the list has no ' + lacks + ', so a save with nothing else reads like this too.' : '');
    },
    other: function (name) { return 'that file isn\'t an export of this game: is it ' + name + '?'; },
    again: 'pick the save file again: backstep keeps no copy of it.',
    noPlayer: function (label) { return 'no ' + label + ' in the file picked: pick a player from the list.'; }
  };

  var isObj = function (x) { return !!x && typeof x === 'object' && !Array.isArray(x); };
  var isKey = function (x) { return (typeof x === 'string' && x !== '') || typeof x === 'number'; };
  var own = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };

  // a name as the page may show it, or '' for none: control characters dropped, cut to 32 characters, and one that
  // reads like a number label ("player 2") is none
  function clean(n) {
    if (typeof n !== 'string') return '';
    n = n.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 32);
    return !n || /^player \d+$/i.test(n) ? '' : n;
  }
  // the first of a list of paths that holds a text with more than spaces and control characters in it
  function firstName(o, paths, get) {
    var n;
    [].concat(paths).some(function (p) { n = get(o, p); return typeof n === 'string' && /\S/.test(n.replace(/[\x00-\x1f\x7f]/g, '')); });
    return n;
  }

  // the formats. each takes the file's text (and the file block and the path reader) and answers {skipped,
  // rows(table)}: skipped counts the lines or records that didn't read and were left out, rows gives the records of a
  // table (null: the file has no such table). one: the file is one player's, name: their name ('' for none)
  var FORMATS = {
    // NeDB (Asphyxia CORE): one JSON document a line, appended to. the last line with an _id stands for that document,
    // a line with $$deleted takes it away, and a line without an _id (an index) is not a document. a line that isn't a
    // JSON object doesn't read: such lines are skipped and counted, up to a tenth of the file as in NeDB itself. there
    // are no tables: every document is a row
    nedb: function (text) {
      var docs = Object.create(null), lines = 0, bad = 0;
      text.split('\n').forEach(function (line) {
        if (!/\S/.test(line)) return;
        lines++;
        var doc = null;
        try { doc = JSON.parse(line); } catch (e) {}
        if (!isObj(doc)) { bad++; return; }
        if (!isKey(doc._id)) return;
        if (doc.$$deleted === true) delete docs[doc._id]; else docs[doc._id] = doc;
      });
      if (!lines) throw new FileError(TEXT.empty);
      if (bad / lines > CORRUPT) throw new FileError(TEXT.corrupt);
      var all = Object.keys(docs).map(function (k) { return docs[k]; });
      return { skipped: bad, rows: function () { return all; } };
    },
    // TinyDB (MonkeyBusiness): one JSON object of table name to {document id: document}, the ids counting up
    tinydb: function (text) {
      if (!/\S/.test(text)) throw new FileError(TEXT.empty);
      var db = null;
      try { db = JSON.parse(text); } catch (e) {}
      if (!isObj(db)) throw new FileError(TEXT.notJson);
      var out = { skipped: 0, rows: function (table) {
        var t = Object.prototype.hasOwnProperty.call(db, table) ? db[table] : null;
        if (!isObj(t)) return null;
        var all = Object.keys(t).map(function (k) { return t[k]; });
        var good = all.filter(isObj);
        out.skipped += all.length - good.length;
        return good;
      } };
      return out;
    },
    // one JSON object that is one player's export: lists of records under top-level keys (file.table), and fields of
    // its own (file.is) that it must hold with one of their values, before anything else is read. only those lists
    // and the player's name (file.names.name, paths from the top) are kept: the rest of the file is let go here, so
    // nothing else of it reaches the reader
    json: function (text, f, get) {
      if (!/\S/.test(text)) throw new FileError(TEXT.empty);
      var top = null;
      try { top = JSON.parse(text); } catch (e) {}
      if (!isObj(top)) throw new FileError(TEXT.notJson);
      if (!Object.keys(f.is).every(function (k) { return own(top, k) && f.is[k].indexOf(top[k]) >= 0; })) throw new FileError(TEXT.other(f.name));
      var lists = Object.create(null);
      [].concat(f.table).forEach(function (t) { if (own(top, t) && Array.isArray(top[t])) lists[t] = top[t]; });
      var name = f.names ? clean(firstName(top, f.names.name, get)) : '';
      top = null;
      var out = { skipped: 0, one: true, name: name, rows: function (table) {
        if (!lists[table]) return null;
        var good = lists[table].filter(isObj);
        out.skipped += lists[table].length - good.length;
        return good;
      } };
      return out;
    }
  };

  // one record as its plays. with no steps the record is the one play, and the fields are read from it. each step
  // {path, as, with} opens what sits at path (an object, one item per key, or a list, one per index): the item is the
  // context so far ({record} at first) plus the value under `as` and its key under `as` + "Key". with: {name: path}
  // adds, under each name, what another object or list at that path holds for the same key (lists that run side by
  // side). split: {by, into}: a key made of parts ("12:3") is cut at `by` into the names in `into`, which are read
  // under `as` + "Parts"; a key that doesn't cut into exactly those parts leaves them empty. empty: {name: [values]}
  // drops an item whose named fields (`as` or a `with` name) each hold one of their values: a slot nobody played, not
  // a score, and not counted. a field the item lacks is never one of them. a path with nothing to open gives no plays.
  // table: the name of the table the record came from, where the file reads a list of them. the record is then read as
  // {record, table}, with or without steps, so a field can come from the table's name
  function spread(rec, steps, get, table) {
    var first = table === undefined ? { record: rec } : { record: rec, table: table };
    if (!steps) return [table === undefined ? rec : first];
    var list = [first];
    steps.forEach(function (s) {
      var next = [];
      list.forEach(function (ctx) {
        var held = get(ctx, s.path);
        if (!held || typeof held !== 'object') return;
        Object.keys(held).forEach(function (k) {
          var o = Object.assign({}, ctx);
          o[s.as] = held[k];
          o[s.as + 'Key'] = Array.isArray(held) ? +k : k;
          if (s.split) {
            var cut = k.split(s.split.by), parts = {};
            if (cut.length === s.split.into.length && cut.every(function (p) { return p !== ''; })) {
              s.split.into.forEach(function (name, i) { parts[name] = cut[i]; });
            }
            o[s.as + 'Parts'] = parts;
          }
          Object.keys(s.with || {}).forEach(function (w) {
            var other = get(ctx, s.with[w]);
            o[w] = other && typeof other === 'object' ? other[k] : undefined;
          });
          var none = Object.keys(s.empty || {});
          if (none.length && none.every(function (n) { return s.empty[n].indexOf(o[n]) >= 0; })) return;
          next.push(o);
        });
      });
      list = next;
    });
    return list;
  }

  // the names a file gives its players, by player key: read only where the source file names a plain field for it
  // (file.names; MonkeyBusiness's DDR source has one). without it no table but the scores' is opened. a list of paths
  // is read in order: the first that holds a text is the name, for a file that keeps one name a version.
  // a name is cut to 32 characters and loses its control characters. one that reads like a number label
  // ("player 2") is not used, and a player the file gives two names has none
  function namesOf(rows, sel, get) {
    var out = Object.create(null);
    rows.forEach(function (r) {
      var k = get(r, sel.player), n = clean(firstName(r, sel.name, get));
      if (!isKey(k) || !n) return;
      out[k] = out[k] === undefined || out[k] === n ? n : '';
    });
    return out;
  }

  // one item as a play row. the two fields that name its chart have to read, or it is no play (null). any other
  // field that doesn't read (a value its map lacks, a score that isn't a number) stays empty and the row is marked
  // partial: the play still counts, so a played chart never reads as unplayed
  function play(item, def) {
    var fields = def.requests.plays.fields, ladders = def.ladders || {};
    var one = function (extra, lad) {
      return mapItem(item, Object.assign({ gameId: fields.gameId, slot: fields.slot }, extra), 'play', undefined, lad || {});
    };
    var soft = function (fn) {
      try { return fn(); } catch (e) {
        if (e.name !== 'FormatError') throw e;
        return undefined;
      }
    };
    var row = soft(function () { return one({}); });
    if (!row || row.gameId === null || row.slot === null) return null;
    Object.keys(fields).forEach(function (k) {
      if (k === 'gameId' || k === 'slot' || k === 'lamps') return;
      var o = {};
      o[k] = fields[k];
      var got = soft(function () { return one(o)[k]; });
      if (got === undefined) row.partial = true; else row[k] = got;
    });
    if (Object.keys(ladders).length) row.lamps = {};
    Object.keys(ladders).forEach(function (name) {
      var spec = (fields.lamps || {})[name], s = {}, l = {};
      row.lamps[name] = null;
      if (spec === undefined) return;
      s[name] = spec;
      l[name] = ladders[name];
      var got = soft(function () { return one({ lamps: s }, l).lamps[name]; });
      if (got === undefined) row.partial = true; else row.lamps[name] = got;
    });
    return row;
  }

  // two rows of one chart as one: the higher score's row, a clear or a full combo that either has, and the better
  // rung of each ladder (worst first, as in the source file)
  function better(a, b, ladders) {
    var num = function (r) { return typeof r.score === 'number' ? r.score : -Infinity; };
    var out = Object.assign({}, num(b) > num(a) ? b : a);
    ['cleared', 'fullCombo'].forEach(function (k) {
      out[k] = a[k] === true || b[k] === true ? true : a[k] === false || b[k] === false ? false : null;
    });
    if (a.lamps) {
      out.lamps = {};
      Object.keys(ladders).forEach(function (n) {
        var ids = ladders[n].map(function (r) { return String(r.id); });
        out.lamps[n] = ids.indexOf(String(b.lamps[n])) > ids.indexOf(String(a.lamps[n])) ? b.lamps[n] : a.lamps[n];
      });
    }
    return out;
  }
  // one row a chart
  function merge(rows, ladders) {
    var at = Object.create(null), out = [];
    rows.forEach(function (r) {
      var row = Object.assign({}, r), i = at[r.chart];
      delete row.partial;
      if (i === undefined) { at[r.chart] = out.length; out.push(row); } else out[i] = better(out[i], row, ladders);
    });
    return out;
  }

  // the players of a file's score records, each with their plays, in an order that stays when a player is added: by
  // the smallest `order` value among their records where the source file names one (a creation time), then by their
  // key; else as the file lists them. a player is "player N" by that order, or, where a source file has file.names
  // (MonkeyBusiness's DDR source does), the file's own name for them when one reads and no other player has it (reader). nobody: the plays of records that name no player
  // one: the file is one player's (json), whose records name nobody
  function playersOf(recs, f, get, from, one) {
    var by = Object.create(null), players = [], nobody = 0;
    recs.forEach(function (rec, i) {
      var k = one ? 1 : get(rec, f.player), list = spread(rec, f.each, get, Array.isArray(f.table) ? from[i] : undefined);
      if (!isKey(k)) { nobody += list.length; return; }
      if (!list.length) return;
      if (!by[k]) players.push(by[k] = { key: String(k), items: [], at: Infinity });
      Array.prototype.push.apply(by[k].items, list);
      var at = f.order ? get(rec, f.order) : null;
      if (typeof at === 'number' && at < by[k].at) by[k].at = at;
    });
    if (f.order) players.sort(function (a, b) { return a.at - b.at || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0); });
    return { players: players, nobody: nobody };
  }

  // the records of one or more tables (nedb: of the file) that have the where values, in table order. from, if
  // given, gets each record's table name at the same index. null: the file has none of the tables
  function select(db, sel, get, from) {
    var out = null;
    [].concat(sel.table).forEach(function (t) {
      var rows = db.rows(t);
      if (!rows) return;
      out = out || [];
      rows.forEach(function (r) {
        if (!isObj(r) || !Object.keys(sel.where || {}).every(function (k) {
          var w = sel.where[k], v = get(r, k);
          return w === null ? v == null : Array.isArray(w) ? w.indexOf(v) >= 0 : v === w;
        })) return;
        out.push(r);
        if (from) from.push(t);
      });
    });
    return out;
  }

  // the picked file of one source. the file is held here, in memory, from one read() to the next
  function fileReader(def) {
    var f = def.file, held = null;
    var summary = function () {
      return held && { players: held.players.map(function (p) { return { label: p.label, scores: p.items.length }; }),
        skipped: held.skipped, nobody: held.nobody };
    };
    function read(text) {
      held = null;
      if (typeof text !== 'string' || text.length > MAX) throw new FileError(TEXT.big);
      var db = FORMATS[f.format](text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text, f, get);
      // skipped is of the score records: a names table's rows that don't read are not scores left out
      var from = [], recs = select(db, f, get, from), skipped = db.skipped;
      if (!recs) throw new FileError(TEXT.noTable(f.table));
      var got = playersOf(recs, f, get, from, db.one);
      if (!got.players.length) throw new FileError(TEXT.none(f.name));
      var names = db.one ? { 1: db.name } : f.names ? namesOf(select(db, f.names, get) || [], f.names, get) : {}, uses = Object.create(null);
      got.players.forEach(function (p) { if (names[p.key]) uses[names[p.key]] = (uses[names[p.key]] || 0) + 1; });
      got.players.forEach(function (p, i) { p.label = names[p.key] && uses[names[p.key]] === 1 ? names[p.key] : 'player ' + (i + 1); });
      held = { players: got.players, skipped: skipped, nobody: got.nobody };
      return summary();
    }
    function find(label) {
      if (!held) throw new FileError(TEXT.again);
      var p = held.players.filter(function (x) { return x.label === String(label); })[0];
      if (!p) throw new FileError(TEXT.noPlayer(String(label).slice(0, 40)));
      return p;
    }
    // a player's plays, joined to the chart list, with the counts of what was and wasn't read: scores (in the file
    // for this player), unread (no play: its chart couldn't be told), outside (of a chart the list lacks), partial (a
    // value left empty), charts (shown), and the file's skipped and nobody. scores that fit no chart at all are
    // another game's save or a list that doesn't fit: an error, never a player with everything still to play
    function scores(label, charts) {
      var who = find(label), rows = [];
      var n = { scores: who.items.length, unread: 0, outside: 0, partial: 0, charts: 0, skipped: held.skipped, nobody: held.nobody };
      who.items.forEach(function (item) {
        var row = play(item, def);
        if (row) rows.push(row); else n.unread++;
      });
      if (!rows.length) throw new FileError(TEXT.unread(n.scores));
      var found = joinPlays(rows, charts);
      n.outside = rows.length - found.length;
      if (!found.length) throw new FileError(TEXT.strange(rows.length, f.lacks));
      n.partial = found.filter(function (r) { return r.partial; }).length;
      var plays = merge(found, def.ladders || {});
      n.charts = plays.length;
      return { clears: plays.filter(function (r) { return r.cleared === true; }), plays: plays, counts: n };
    }
    return {
      local: { name: f.name, note: f.note || '', lacks: f.lacks || '', max: MAX, tooBig: TEXT.big, again: TEXT.again, read: read, picked: summary },
      player: function (label) {
        var p = find(label);
        return { id: p.label, name: p.label, private: null };
      },
      scores: scores
    };
  }

  // the file block of a source file, for the schema (sourcecheck.js validate)
  var isPath = function (x) { return typeof x === 'string' && !!x; };
  var isScalar = function (x) { return ['string', 'number', 'boolean'].indexOf(typeof x) >= 0; };
  var KEYS = ['format', 'name', 'note', 'lacks', 'table', 'where', 'is', 'player', 'order', 'each', 'names'];
  function checkFileBlock(def, bad) {
    var f = def.file;
    if (!isObj(f)) { bad('file', 'an object: format, name, player, and where or table'); return; }
    var one = f.format === 'json'; // one player's file: no player key, and its own fields to hold (is)
    var flat = function (w) {
      return isObj(w) && Object.keys(w).length > 0 && Object.keys(w).every(function (k) {
        return isScalar(w[k]) || w[k] === null || (Array.isArray(w[k]) && w[k].length > 0 && w[k].every(isScalar));
      });
    };
    // which records: a table for tinydb and json (and fixed values if any), fixed values for nedb, which has no tables
    var tables = function (t) {
      return isPath(t) || (Array.isArray(t) && t.length > 0 && t.every(function (x, i) { return isPath(x) && t.indexOf(x) === i; }));
    };
    var which = function (o, k) {
      var tabled = f.format === 'tinydb' || one;
      if (tabled ? !tables(o.table) : o.table !== undefined) {
        bad(k + '.table', 'the table\'s name, or a list of names once each: needed for tinydb and json, not for nedb');
      }
      if (tabled ? o.where !== undefined && !flat(o.where) : !flat(o.where)) {
        bad(k + '.where', 'fields with the fixed value (text, number, true or false), or a list of them, a record has, or null for a field it lacks: needed for nedb');
      }
    };
    Object.keys(f).forEach(function (k) { if (KEYS.indexOf(k) < 0) bad('file.' + k, 'not a file setting (' + KEYS.join(', ') + ')'); });
    if (!Object.prototype.hasOwnProperty.call(FORMATS, f.format)) bad('file.format', 'one of ' + Object.keys(FORMATS).join(', '));
    if (!isPath(f.name)) bad('file.name', 'the file\'s usual name, as the page says it');
    ['note', 'lacks'].forEach(function (k) { if (f[k] !== undefined && !isPath(f[k])) bad('file.' + k, 'text'); });
    which(f, 'file');
    if (one ? f.player !== undefined : !isPath(f.player)) bad('file.player', 'the dotted path to whose record it is: not for json, one player\'s file');
    if (one ? f.order !== undefined : f.order !== undefined && !isPath(f.order)) {
      bad('file.order', 'the dotted path to a number the players are put in order by: not for json, one player\'s file');
    }
    var lists = function (w) {
      return isObj(w) && Object.keys(w).length > 0 && Object.keys(w).every(function (x) {
        return Array.isArray(w[x]) && w[x].length > 0 && w[x].every(isScalar);
      });
    };
    if (one ? !lists(f.is) : f.is !== undefined) {
      bad('file.is', 'the file\'s own fields and the values one of which each must hold, as lists: needed for json, not for the others');
    }
    checkEach(f, bad);
    if (f.names === undefined) return;
    var named = function (x) { return isPath(x) || (Array.isArray(x) && x.length > 0 && x.every(isPath)); };
    if (one) {
      if (!isObj(f.names) || !named(f.names.name) || Object.keys(f.names).length !== 1) {
        bad('file.names', '{name}: the dotted path, or a list of them, to the player\'s name in a json file');
      }
      return;
    }
    if (!isObj(f.names) || !isPath(f.names.player) || !(isPath(f.names.name) || (Array.isArray(f.names.name) && f.names.name.length > 0 && f.names.name.every(isPath))) ||
      Object.keys(f.names).some(function (x) { return ['table', 'where', 'player', 'name'].indexOf(x) < 0; })) {
      bad('file.names', '{player, name} as dotted paths (name may be a list of them, the first that reads), and where or table');
      return;
    }
    which(f.names, 'file.names');
  }

  // file.each: the steps from a record to its plays (spread)
  function checkEach(f, bad) {
    var splits = function (p) {
      return isObj(p) && isPath(p.by) && Array.isArray(p.into) && p.into.length >= 2 && Object.keys(p).length === 2 &&
        p.into.every(function (x, i) { return /^[a-z][A-Za-z0-9]*$/.test(x || '') && p.into.indexOf(x) === i; });
    };
    var empties = function (s) {
      return isObj(s.empty) && Object.keys(s.empty).length > 0 && Object.keys(s.empty).every(function (n) {
        var l = s.empty[n];
        return (n === s.as || Object.prototype.hasOwnProperty.call(s.with || {}, n)) && Array.isArray(l) && l.length > 0 && l.every(isScalar);
      });
    };
    if (f.each !== undefined && (!Array.isArray(f.each) || !f.each.length || f.each.some(function (s) {
      return !isObj(s) || !isPath(s.path) || !/^[a-z][A-Za-z0-9]*$/.test(s.as || '') || s.as === 'record' ||
        (s.with !== undefined && (!isObj(s.with) || Object.keys(s.with).some(function (w) { return !isPath(s.with[w]); }))) ||
        (s.split !== undefined && !splits(s.split)) || (s.empty !== undefined && !empties(s)) ||
        Object.keys(s).some(function (x) { return ['path', 'as', 'with', 'split', 'empty'].indexOf(x) < 0; });
    }))) {
      bad('file.each', 'a list of {path, as, with, split, empty}: as a name of letters and digits, with a name to a path, ' +
        'split {by, into}: the text between the parts, and their names, and empty {name: [values]}: names of as or with, ' +
        'and the text, numbers, true or false that mean nothing was played');
    }
  }

  return { MAX: MAX, CORRUPT: CORRUPT, TEXT: TEXT, FORMATS: FORMATS, spread: spread, checkFileBlock: checkFileBlock, fileReader: fileReader };
});
