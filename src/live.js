// SPDX-License-Identifier: MIT
/* backstep, live: keeping scores current: the poll interval and the live channel with its reconnect pauses. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.backstep = Object.assign(root.backstep || {}, factory(root.backstep || {}));
})(typeof globalThis !== 'undefined' ? globalThis : this, function (bs) {
  'use strict';

  // live refresh: a source's poll interval, only while the page is visible and the browser isn't saving data
  function dueRefresh(live, s) {
    if (!live || live.method !== 'poll' || !s.visible || s.saveData || s.online === false) return false;
    return s.now - s.at >= live.minutes * 60000;
  }
  // pauses between reconnects: 5 s, 15 s, 60 s, then 5 minutes
  function backoff(n) { return [5000, 15000, 60000][n] || 300000; }
  // one live connection: plays for one player go to onPlay; silence for two heartbeats or a drop reconnects
  function liveChannel(o) {
    var sock = null, tries = 0, timer = null, watch = null, st = 'connecting', stopped = false;
    var later = o.setTimeout || setTimeout, cancel = o.clearTimeout || clearTimeout;
    function quiet() {
      if (watch) cancel(watch);
      watch = later(function () { watch = null; if (sock) { var s = sock; sock = null; s.close(); retry(); } }, 2 * o.heartbeat * 1000);
    }
    function retry() {
      if (stopped || timer) return;
      if (watch) { cancel(watch); watch = null; }
      st = 'waiting';
      if (o.onState) o.onState(st);
      timer = later(function () { timer = null; connect(); }, backoff(tries++));
    }
    function connect() {
      if (stopped) return;
      st = 'connecting';
      var s;
      try { s = o.open(o.url); } catch (e) { retry(); return; }
      sock = s;
      s.onopen = function () { if (sock === s) quiet(); };
      s.onmessage = function (ev) {
        if (sock !== s) return;
        tries = 0;
        if (st !== 'live') { st = 'live'; if (o.onState) o.onState(st); }
        quiet();
        var m;
        try { m = JSON.parse(ev.data); } catch (e) { return; }
        var p = o.item(m);
        if (p && String(p.player) === String(o.player)) o.onPlay(p);
      };
      s.onclose = s.onerror = function () {
        if (sock !== s) return;
        sock = null;
        retry();
      };
    }
    connect();
    return {
      state: function () { return st; },
      stop: function () {
        stopped = true;
        st = 'stopped';
        if (timer) cancel(timer);
        if (watch) cancel(watch);
        timer = watch = null;
        if (sock) { var s = sock; sock = null; s.close(); }
      }
    };
  }

  return {
    dueRefresh: dueRefresh,
    backoff: backoff,
    liveChannel: liveChannel
  };
});
