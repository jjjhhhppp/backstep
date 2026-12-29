// SPDX-License-Identifier: MIT
/* backstep, storage: the cache in this browser: lists for a day, scores for 15 minutes, old versions pruned. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.backstep = Object.assign(root.backstep || {}, factory(root.backstep || {}));
})(typeof globalThis !== 'undefined' ? globalThis : this, function (bs) {
  'use strict';

  var DAY = 864e5;
  var MIN15 = 9e5;
  var PFX = 'backstep2:';
  var USED = PFX + 'used'; // when each cached entry was last read or written: the least used goes first when the store is full
  var BIG = 15e5;          // characters: an entry this long stays in memory only, so one can't push out all the others
  var lastUse = 0;

  // ---- cache in local storage ----

  function used() {
    try {
      var v = JSON.parse(localStorage.getItem(USED));
      return v && v.d && typeof v.d === 'object' ? v.d : {};
    } catch (e) { return {}; }
  }
  function touch(k) {
    lastUse = Math.max(Date.now(), lastUse + 1); // two uses in one millisecond still have an order
    try {
      var u = used();
      u[k] = lastUse;
      localStorage.setItem(USED, JSON.stringify({ t: Date.now(), d: u }));
      return true;
    } catch (e) { return !isQuota(e); } // false: the store is full
  }
  function cget(k, ttl) {
    try {
      var v = JSON.parse(localStorage.getItem(PFX + k));
      if (v && Date.now() - v.t < ttl) { touch(k); return v.d; }
    } catch (e) {}
    return null;
  }
  // an entry that must not be read again: a player who is gone
  function cdel(k) {
    try { localStorage.removeItem(PFX + k); } catch (e) {}
  }
  // a write failed because the store is full, not because the browser refuses writes
  function isQuota(e) {
    return !!e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014);
  }
  // when an entry was written, from its own text
  function wrote(k) {
    var m = /^\{"t":(\d+)/.exec(localStorage.getItem(k) || '');
    return m ? +m[1] : 0;
  }
  // what the store may drop to make room: our entries (an older version's too), never a setting, the usage list or keep
  function droppable(k, keep) {
    if (k === keep || k === USED || k.indexOf(PFX + 'set:') === 0) return false;
    return k.indexOf(PFX) === 0 || /^(?:smxu|backstep)\d+:/.test(k);
  }
  // the room dropOne could free for keep, in characters
  function freeable(keep) {
    var n = 0;
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (droppable(k, keep)) n += k.length + (localStorage.getItem(k) || '').length;
      }
    } catch (e) {}
    return n;
  }
  // the store is full: drop the least used entry of ours that isn't a setting (an older version's first). false: none left.
  // an entry without a use time (that write failed) counts from when it was written
  function dropOne(keep) {
    try {
      var u = used(), worst = null, at = Infinity;
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!droppable(k, keep)) continue;
        var when = k.indexOf(PFX) === 0 ? u[k.slice(PFX.length)] || wrote(k) : -1;
        if (when < at) { worst = k; at = when; }
      }
      if (worst === null) return false;
      localStorage.removeItem(worst);
      return true;
    } catch (e) { return false; }
  }
  function cset(k, d) {
    var s = JSON.stringify({ t: Date.now(), d: d });
    // the old copy goes first: when this write gives up, a reload must not show it as fresh
    try { localStorage.removeItem(PFX + k); } catch (e) {}
    if (s.length > BIG) return;
    for (;;) {
      try {
        localStorage.setItem(PFX + k, s);
        break;
      } catch (e) {
        // not a full store, or even dropping every entry of ours wouldn't hold it: nothing is dropped
        if (!isQuota(e) || freeable(PFX + k) < s.length || !dropOne(PFX + k)) return; // kept in memory only
      }
    }
    // its use time is kept with it: an entry without one would be the first to go
    while (!touch(k)) {
      if (!dropOne(PFX + k)) return;
    }
  }
  // a setting (its whole key, PFX + 'set:...'): cached data makes room for it. false: not saved
  function sset(key, value) {
    for (;;) {
      try {
        localStorage.setItem(key, value);
        return true;
      } catch (e) {
        if (!isQuota(e) || !dropOne(key)) return false;
      }
    }
  }
  // drop our entries older than maxAge, and every older version's; prune(0) drops the settings too
  function prune(maxAge) {
    var left = {};
    try {
      for (var i = localStorage.length - 1; i >= 0; i--) {
        var k = localStorage.key(i);
        if (maxAge > 0 && k.indexOf(PFX + 'set:') === 0) continue; // settings: only "forget" clears them
        if (k.indexOf(PFX) !== 0) {
          if (/^(?:smxu|backstep)\d+:/.test(k)) localStorage.removeItem(k);
          continue;
        }
        var v = null;
        try { v = JSON.parse(localStorage.getItem(k)); } catch (e) {}
        if (maxAge <= 0 || !v || Date.now() - v.t >= maxAge) localStorage.removeItem(k);
        else if (k !== USED) left[k.slice(PFX.length)] = 1;
      }
      // the usage list keeps only the names still there
      var u = used();
      Object.keys(u).forEach(function (n) { if (!left[n]) delete u[n]; });
      if (localStorage.getItem(USED) !== null) localStorage.setItem(USED, JSON.stringify({ t: Date.now(), d: u }));
    } catch (e) {}
  }
  // an empty answer isn't kept
  function cached(k, ttl, load) {
    var v = cget(k, ttl);
    if (v && v.length) return Promise.resolve(v);
    return load().then(function (d) {
      if (d && d.length) cset(k, d);
      return d;
    }, function (e) {
      var old = cget(k, Infinity); // offline: an older copy beats nothing
      if (e.name === 'NetError' && old && old.length) return old;
      throw e;
    });
  }

  return {
    DAY: DAY,
    MIN15: MIN15,
    PFX: PFX,
    cget: cget,
    cset: cset,
    cdel: cdel,
    sset: sset,
    isQuota: isQuota,
    prune: prune,
    cached: cached
  };
});
