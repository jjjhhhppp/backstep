// SPDX-License-Identifier: MIT
/* backstep, notify: the desktop notification switch with its status line, and a note when a chart is cleared (or, for a
   source with no clears, first played). off unless switched on, and on only while notes can be shown: whenever they
   can't, the switch goes off by itself and the line says why. the status is worked out afresh on each visit, on focus
   and when the browser's permission changes; only the switch is stored. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.backstep = Object.assign(root.backstep || {}, factory(root.backstep || {}));
})(typeof globalThis !== 'undefined' ? globalThis : this, function (bs) {
  'use strict';

  var PFX = bs.PFX,
    sset = bs.sset,
    noteStatus = bs.noteStatus,
    noteText = bs.noteText,
    noteLabel = bs.noteLabel,
    noteKind = bs.noteKind,
    byId = bs.byId;

  // what this visit has seen, in memory only: nothing here is stored, so the next visit checks afresh
  // why: what turned the switch off by itself, said beside it until it is turned on or the permission changes
  var m = { src: null, wired: false, asking: false, seen: '', failed: '', shownAt: 0, checkedAt: 0, why: '',
    again: false, route: '', reg: null, routing: null, via: null, gen: 0, registering: null, swept: false };

  function noteKey(src) { return PFX + 'set:' + src.id + ':notify'; }
  function noteEnv() {
    var has = typeof Notification !== 'undefined';
    return { supported: has, secure: typeof window === 'undefined' || window.isSecureContext !== false,
      permission: has ? Notification.permission : 'default', ios: ios(), android: android() };
  }
  // any browser on Android: there a note comes only through a service worker (the constructor throws)
  function android() {
    return typeof navigator !== 'undefined' && /Android/.test(navigator.userAgent || '');
  }
  // iPhone and iPad, whatever the browser (they are all Safari underneath; an iPad asks for the desktop page as a Mac
  // with touch)
  function ios() {
    var n = typeof navigator !== 'undefined' ? navigator : {};
    return /iPhone|iPad|iPod/.test(n.userAgent || '') || (n.platform === 'MacIntel' && n.maxTouchPoints > 1);
  }
  function saved(src) {
    try { return localStorage.getItem(noteKey(src)) === '1'; } catch (e) { return false; }
  }
  function ready(e) { return e.supported && e.secure && e.permission === 'granted'; }
  function notesOn(src) { return saved(src) && ready(noteEnv()); }

  // the switch for any source is on: the worker is kept only while one is
  function anyOn() {
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k.indexOf(PFX + 'set:') === 0 && /:notify$/.test(k) && localStorage.getItem(k) === '1') return true;
      }
    } catch (e) {}
    return false;
  }
  function worker() { return typeof navigator !== 'undefined' ? navigator.serviceWorker : null; }

  // the way to show a note: a service worker's registration where there is one (the only way on Android, and fine
  // elsewhere), else the Notification constructor. m.route is 'pending' until it is found, for up to WAIT ms. off
  // Android a worker that comes later still takes over then; on Android the switch goes off at the end of the wait
  var WAIT = 10000;
  function findRoute() {
    var sw = worker();
    if (m.routing && m.via === sw) return m.routing;
    var gen = ++m.gen;
    m.via = sw;
    m.reg = null;
    if (!sw || !sw.register) { m.route = 'direct'; return (m.routing = Promise.resolve()); }
    m.route = 'pending';
    var timer, mine = function () { return gen === m.gen; };
    m.registering = Promise.resolve().then(function () { return sw.register('sw.js'); });
    var found = m.registering.then(active).then(function (reg) {
      if (!mine()) return;
      m.reg = reg;
      m.route = reg ? 'worker' : 'direct';
    }, function () { if (mine()) m.route = 'direct'; }).then(function () { clearTimeout(timer); if (mine()) paint(); });
    var late = new Promise(function (ok) {
      timer = setTimeout(function () { if (mine() && m.route === 'pending') { m.route = 'direct'; paint(); } ok(); }, WAIT);
    });
    return (m.routing = Promise.race([found, late]));
  }
  // the registration register() gave, once its worker is active; null where it can't show notes. not
  // navigator.serviceWorker.ready: after an unregister that can still hold the one that went
  function active(reg) {
    if (!reg || !reg.showNotification) return null;
    if (reg.active) return reg;
    var w = reg.installing || reg.waiting;
    return new Promise(function (ok, no) {
      if (!w) { no(); return; }
      w.addEventListener('statechange', function () {
        if (w.state === 'activated') ok(reg); else if (w.state === 'redundant') no();
      });
    });
  }
  // no switch is on: the worker goes, so nothing of the page stays in the browser but the switches. it waits for a
  // registration on its way, and gives up if a switch was turned on meanwhile
  function release() {
    m.gen++;
    m.routing = m.via = m.reg = null;
    m.route = '';
    var sw = worker(), on = m.registering || Promise.resolve();
    m.registering = null;
    if (!sw || !sw.getRegistration) return Promise.resolve();
    return on.then(null, function () {}).then(function () { return anyOn() ? null : sw.getRegistration(); })
      .then(function (reg) { if (reg && !anyOn()) return reg.unregister(); }).then(null, function () {});
  }

  // a source with several modes: its one switch tells of the mode on screen
  function perMode(src) { return (src.modes || []).length > 1; }
  // what noteStatus needs, as the page sees it now
  function look(src, on) {
    var e = noteEnv();
    return { on: on, kind: noteKind(src.backlogs), perMode: perMode(src), supported: e.supported, secure: e.secure, ios: e.ios,
      android: e.android, permission: e.permission, asking: m.asking, route: m.route, failed: m.failed,
      shownAt: m.shownAt, checkedAt: m.checkedAt, why: m.why, again: m.again };
  }
  function paint() {
    var src = m.src;
    if (!src) return;
    var on = saved(src), st = noteStatus(look(src, on));
    if (st.state === 'on') m.again = false;
    // on, but it can't work: off it goes, with the reason
    if (on && st.state === 'off') {
      switchOff(src, st.why);
      if (!saved(src)) { paint(); return; } // a store that can't remove it: the box still shows off
    }
    var box = byId('notify'), say = byId('notifystate'), when = byId('notifytime');
    if (box.checked !== (st.state !== 'off')) box.checked = st.state !== 'off';
    // only a change of state is announced: the time sits outside the live region
    if (say.textContent !== st.text) say.textContent = st.text;
    var t = st.when ? ', ' + st.when : '';
    if (when.textContent !== t) when.textContent = t;
  }
  // the status, read again: on a visit, when the page comes back into view and when the permission changes
  function check() {
    var e = noteEnv();
    if (e.permission !== m.seen) { m.failed = m.why = ''; m.seen = e.permission; }
    m.checkedAt = Date.now();
    if (m.src && saved(m.src) && ready(e)) findRoute();
    else if (!m.swept && !anyOn()) { m.swept = true; release(); } // one left from an earlier visit
    paint();
  }

  function shown() { m.shownAt = Date.now(); m.failed = ''; paint(); }
  function failed(e) {
    m.failed = String((e && e.message) || e || 'no reason given').replace(/\s+/g, ' ').slice(0, 160);
    paint();
  }
  function show(title, opts) {
    if (m.route === 'worker') { m.reg.showNotification(title, opts).then(shown, failed); return; }
    try {
      var n = new Notification(title, opts);
      n.onshow = shown; // a note counts when the browser says it was shown, not when it was made
      n.onerror = function () { failed('the browser did not show it'); };
      n.onclick = function () { try { window.focus(); } catch (x) {} n.close(); };
    } catch (e) { failed(e); }
  }
  // the charts cleared (or first played, for a source with no clears), as one notification, when the switch is on.
  // mode: the name of the mode they are of, said after the game's
  function notifyLeft(src, left, gradeName, mode) {
    if (!left.length || !notesOn(src)) return;
    var n = noteText(src.gameName + (mode ? ' ' + mode : ''), left, gradeName, noteKind(src.backlogs), src.backlogs);
    var opts = { body: n.body, tag: 'backstep-' + src.id, data: { url: location.href } };
    // a note waits while the way to show it is being found, and is dropped if the switch went off meanwhile
    (function send() {
      if (!notesOn(src)) return;
      var p = findRoute();
      if (m.route === 'pending') p.then(send); else show(n.title, opts);
    })();
  }
  // off, or forgotten: what the visit saw of notes goes too, so turning the switch on again checks afresh
  function cleared() { m.why = m.failed = ''; m.shownAt = 0; m.asking = m.again = false; }
  // off: nothing is stored for the switch, and the worker goes with the last one
  function unset(src) {
    try { localStorage.removeItem(noteKey(src)); } catch (e) {}
    cleared();
    return anyOn() ? Promise.resolve() : release();
  }
  // off by itself, because notes can't be shown: the reason stays beside the switch
  function switchOff(src, why) {
    var again = m.again;
    unset(src);
    m.why = why;
    m.again = again;
  }

  // the switch ticked: it tries afresh, and permission is asked only now. refused, or the question closed unanswered:
  // paint() turns it off again with why, as it does for anything else that stops notes
  function turnedOn(src) {
    var e = noteEnv();
    // turned on beside a reason: if it goes off again the line says still off, so the try is heard even when the
    // reason is the same
    var again = !!noteStatus(look(src, false)).why;
    sset(noteKey(src), '1');
    cleared();
    m.again = again;
    // a worker that didn't start is tried again
    if (m.route === 'direct') { m.gen++; m.routing = m.via = null; m.route = ''; }
    if (!e.supported || !e.secure || e.permission !== 'default') { check(); return; }
    m.asking = true;
    paint();
    var done = false;
    var answered = function () {
      if (done) return;
      done = true;
      m.asking = false;
      check();
    };
    try { // old browsers take a callback and return nothing
      var asked = Notification.requestPermission(answered);
      if (asked && asked.then) asked.then(answered, answered);
    } catch (x) { answered(); }
  }
  function wire() {
    m.wired = true;
    byId('notify').addEventListener('change', function () {
      var src = m.src;
      if (byId('notify').checked) { turnedOn(src); return; }
      unset(src);
      paint();
    });
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', function () { if (document.visibilityState !== 'hidden') check(); });
    // where the browser reports permission changes, the status follows at once
    try {
      navigator.permissions.query({ name: 'notifications' }).then(function (ps) { ps.addEventListener('change', check); }, function () {});
    } catch (e) {}
  }
  // the switch for a source: its label, and its status, checked now
  function noteSwitch(src) {
    if (m.src !== src) { m.why = m.failed = ''; m.again = false; } // a reason is said beside the switch it turned off
    m.src = src;
    byId('notifylabel').textContent = noteLabel(noteKind(src.backlogs), perMode(src));
    if (!m.wired) wire();
    check();
  }
  function noteForget(src) {
    var done = unset(src);
    paint();
    return done;
  }

  return {
    notesOn: notesOn,
    notifyLeft: notifyLeft,
    noteSwitch: noteSwitch,
    noteForget: noteForget
  };
});
