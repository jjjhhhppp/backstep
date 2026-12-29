// SPDX-License-Identifier: MIT
/* backstep, net: requests to the api: one at a time, a second apart, each with a timeout. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.backstep = Object.assign(root.backstep || {}, factory(root.backstep || {}));
})(typeof globalThis !== 'undefined' ? globalThis : this, function (bs) {
  'use strict';

  var FormatError = bs.FormatError,
    NetError = bs.NetError,
    PFX = bs.PFX;

  var GAP_MS = 1000;      // between two requests
  var TIMEOUT_MS = 30000; // per request: until the answer starts, and between two pieces of it
  var FILE_MS = 120000;   // the same for a static file of a few MB
  var TOTAL_MS = 300000;  // a whole request, however steadily it trickles in

  // ---- network: one request at a time, a gap between them, a timeout on each ----

  var lastAt = 0;
  // the gap between requests holds across a reload too
  try { lastAt = +sessionStorage.getItem(PFX + 'lastAt') || 0; } catch (e) {}
  // the page says what a wait is for
  var hooks = { onWait: function () {} };
  var chain = Promise.resolve();
  var AGAIN = {}; // a 429's answer: the try after the wait stands in for it

  function sleep(ms) {
    return new Promise(function (r) { setTimeout(r, ms); });
  }

  // the answer's text, read piece by piece where the browser can: tick() on each piece, so a slow link isn't a stall
  function body(r, tick) {
    if (!r.body || !r.body.getReader || typeof TextDecoder === 'undefined') return r.text();
    var reader = r.body.getReader(), dec = new TextDecoder(), out = '';
    var step = function () {
      return reader.read().then(function (c) {
        if (c.done) return out + dec.decode();
        tick();
        out += dec.decode(c.value, { stream: true });
        return step();
      });
    };
    return step();
  }

  // the clocks of one request: giveUp runs when nothing came for ms (tick() starts that wait again), or after total
  function watch(ms, total, giveUp) {
    var timer, cap = setTimeout(giveUp, total);
    var w = {
      tick: function () {
        clearTimeout(timer);
        timer = setTimeout(giveUp, ms);
      },
      stop: function () {
        clearTimeout(timer);
        clearTimeout(cap);
      }
    };
    w.tick();
    return w;
  }

  // absent: a status that means none, or {status, says(answer, text), saysText(text)}: none only when says is true of the
  // answer or its text, or, for an answer that isn't JSON, saysText of the text. none resolves
  // undefined, which no JSON answer is (a 200 with the body null still resolves null)
  // ms: how long the answer may stall, before it starts or between two pieces. total: how long it may take in all
  // init: the fetch options of a request that isn't a plain GET ({method, headers, body}); a 429's second try sends it again
  function getJson(u, fetchFn, absent, ms, total, init) {
    var f = fetchFn || fetch;
    var p = chain.then(function () {
      return sleep(Math.max(0, lastAt + GAP_MS - Date.now()));
    }).then(function go(retried) {
      lastAt = Date.now();
      try { sessionStorage.setItem(PFX + 'lastAt', String(lastAt)); } catch (e) {}
      var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var w;
      // the clocks run until the body is read: a download that stalls halfway is cancelled too
      var late = new Promise(function (res, rej) {
        w = watch(ms || TIMEOUT_MS, total || TOTAL_MS, function () {
          if (ctl) ctl.abort();
          rej(new NetError('timed out'));
        });
      });
      var none = absent && absent.status ? absent : { status: absent };
      var again = null;
      var lost = function (e) {
        throw new NetError(e && e.name === 'AbortError' ? 'timed out' : 'unreachable (' + (e && e.message) + ')');
      };
      var read = f(u, Object.assign({}, init, ctl ? { signal: ctl.signal } : {})).then(function (r) {
        if (absent && r.status === none.status) {
          if (!none.says) return; // the answer is that there is none
          // the same status for a route the api doesn't have must not read as none: the answer has to say it
          return body(r, w.tick).then(function (t) {
            var a = null;
            try { a = JSON.parse(t); } catch (e) {}
            if (a !== null ? none.says(a, t) : none.saysText && none.saysText(t)) return;
            throw new FormatError('HTTP ' + r.status + ', not the answer for none: ' + t.slice(0, 120));
          }, lost);
        }
        if (r.status === 429 && retried !== true) {
          w.stop(); // the wait and the next try have their own time
          var ra = parseInt(r.headers.get('Retry-After'), 10);
          var wait = Math.min(120, ra >= 0 ? ra : 30);
          hooks.onWait(wait);
          again = sleep(wait * 1000).then(function () { return go(true); });
          return AGAIN;
        }
        if (r.status >= 500 || r.status === 429) throw new NetError('HTTP ' + r.status);
        if (!r.ok) throw new FormatError('HTTP ' + r.status);
        return body(r, w.tick).then(function (t) {
          try { return JSON.parse(t); } catch (e) { throw new FormatError('not JSON'); }
        }, lost);
      }, lost);
      return Promise.race([read, late]).then(function (v) {
        w.stop();
        return v === AGAIN ? again : v;
      }, function (e) {
        w.stop();
        throw e;
      });
    });
    chain = p.catch(function () {});
    return p;
  }

  // every page of a paged query; mk(skip) gives the address of one page, pick(answer) its list (default: the answer)
  function getAll(mk, page, fetchFn, pick) {
    var all = [];
    var step = function (skip) {
      return getJson(mk(skip), fetchFn).then(function (a) {
        var d = pick ? pick(a) : a;
        if (!Array.isArray(d)) throw new FormatError('a page that is not a list');
        all = all.concat(d);
        return d.length < page ? all : step(skip + page);
      });
    };
    return step(0);
  }
  var net = {
    // file: a static file, which gets longer than an api answer
    getJson: function (u, absent, file, init) { return getJson(u, null, absent, file ? FILE_MS : TIMEOUT_MS, undefined, init); },
    getAll: function (mk, page, pick) { return getAll(mk, page, null, pick); },
    FormatError: FormatError
  };

  return {
    getJson: getJson,
    getAll: getAll,
    net: net,
    hooks: hooks
  };
});
