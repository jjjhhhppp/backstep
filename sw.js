// SPDX-License-Identifier: MIT
/* backstep, service worker: lets the page show a notification where the browser only allows it through a worker (Chrome
   for Android). it shows nothing itself, keeps no data, caches nothing and makes no request: there is no fetch
   handler, so every request goes to the network as if it weren't here. */
'use strict';
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
// what an address says after its #: game, source, player and the rest, as written there
function named(url) {
  var o = {};
  String(url).split('#').slice(1).join('#').split('&').forEach(function (kv) {
    var i = kv.indexOf('=');
    if (i > 0) o[kv.slice(0, i)] = kv.slice(i + 1);
  });
  return o;
}
// a tap on a note brings up a tab of this page on the note's game, the one on its source and player first, whether
// the worker controls the tab or not. with no tab on that game the page opens at the note's address. the filters in
// the address aren't compared: they change while the note waits
self.addEventListener('notificationclick', function (e) {
  var url = (e.notification.data && e.notification.data.url) || '', want = named(url);
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    var tab = null, best = 0;
    list.forEach(function (c) {
      if (c.url.indexOf(self.registration.scope) !== 0) return; // another page of the same origin
      var has = named(c.url), n = 1;
      if (want.game) n = has.game !== want.game ? 0 : 2 + (has.source === want.source ? 2 : 0) + (has.player === want.player ? 1 : 0);
      if (n > best) { tab = c; best = n; }
    });
    if (tab && tab.focus) return tab.focus();
    if (url && self.clients.openWindow) return self.clients.openWindow(url);
  }));
});
