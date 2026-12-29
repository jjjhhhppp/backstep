// SPDX-License-Identifier: MIT
/* backstep, fields: one item of an api's answer as one row of backstep's model, read the way a request's fields say.
   the same for every source, and for a file the player picks (localfile.js). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./errors.js')({}));
  else root.backstepSource = Object.assign(root.backstepSource || {}, factory(root.backstep));
})(typeof globalThis !== 'undefined' ? globalThis : this, function (bs) {
  'use strict';

  var FormatError = bs.FormatError;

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

  // gameId and slot name a chart the way the game does (its own id for the song, its own number for the difficulty): a
  // source whose plays carry them and no chart id joins them to the chart list on both, exactly. they are in a row only
  // when the request maps them
  var JOINED = { gameId: 1, slot: 1 };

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

  return { MODEL: MODEL, get: get, fill: fill, pick: pick, mapItem: mapItem, ladderIds: ladderIds, joinPlays: joinPlays };
});
