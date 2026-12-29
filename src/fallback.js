// SPDX-License-Identifier: MIT
// started from lucid.gay@bdac2d2 (js/fallback.js), by its author; changed for backstep
/**
 * fallback.js - Live-first resource loading with local mirrors.
 *
 * USAGE:
 * 1. Load this script in <head>, blocking. Do not add defer or async; the
 *    listener must be registered before the parser reaches <body>.
 * 2. Add data-fb="<local mirror>" to any <img> or <script> that loads from a
 *    remote host. If the remote copy fails, the mirror is used instead.
 *
 * SPECIAL CASES:
 * - <img data-fb> (empty value): no mirror exists. The image, and the link
 *   wrapping it if there is one, are replaced by its alt text in a
 *   <span class="prompt">. Nothing is left clickable.
 * - <script data-fb-cat="..."> : sets data-cat on the fallback script, for
 *   libraries that resolve assets relative to their own src (oneko).
 * - data-fb-box on any element: no mirror exists. If an <img> or <script>
 *   inside it fails, the whole element is removed. This also covers what
 *   the script writes into it (the view counter document.writes a second
 *   script).
 *
 * NOTES:
 * - Capture phase is required; error events on img and script do not bubble.
 * - data-fb is removed before retrying, so a dead mirror cannot loop; an image
 *   whose mirror fails too is replaced by its alt text, as with no mirror.
 * - e.target is window for uncaught runtime errors, hence the dataset guard.
 * - an <img data-fb> still not loaded FB_WAIT ms after the page is parsed is
 *   treated as failed, for a remote that stalls instead of failing.
 */
function fail(el) {
  var d = el.dataset;
  if (!d) return;

  if (d.fbTried !== undefined) { delete d.fbTried; altText(el); return; } // the mirror failed too

  var box = el.closest('[data-fb-box]');
  if (box) { box.remove(); return; }

  if (d.fb === undefined) return;

  var fb = d.fb;
  delete d.fb;

  if (el.tagName === 'IMG') {
    if (fb) { d.fbTried = ''; el.src = fb; return; }
    altText(el);
  } else {
    var s = document.createElement('script');
    s.src = fb;
    if (d.fbCat) s.dataset.cat = d.fbCat;
    document.body.appendChild(s);
  }
}
function altText(el) {
  var span = document.createElement('span');
  span.className = 'prompt';
  span.textContent = el.alt;
  (el.closest('a') || el).replaceWith(span);
}
addEventListener('error', function (e) { fail(e.target); }, true);

// a remote image that stalls (no error for a long time) gets its mirror after a
// wait. scripts are left to their error event: a late original would run twice.
var FB_WAIT = 4000;
function stalled() {
  document.querySelectorAll('img[data-fb]').forEach(function (el) {
    setTimeout(function () {
      if (el.dataset.fb !== undefined && !(el.complete && el.naturalWidth)) fail(el);
    }, FB_WAIT);
  });
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', stalled);
else stalled();
