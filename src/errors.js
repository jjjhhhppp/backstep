// SPDX-License-Identifier: MIT
/* backstep, errors: the four errors: an answer this version doesn't understand, an api that couldn't be reached, a
   player who was there before and isn't now, and a picked file that can't be used. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.backstep = Object.assign(root.backstep || {}, factory(root.backstep || {}));
})(typeof globalThis !== 'undefined' ? globalThis : this, function (bs) {
  'use strict';

  // an answer that isn't what this version expects
  function FormatError(msg) { this.name = 'FormatError'; this.message = msg; }
  FormatError.prototype = Object.create(Error.prototype);
  // the api couldn't be reached, timed out or failed on its side
  function NetError(msg) { this.name = 'NetError'; this.message = msg; }
  NetError.prototype = Object.create(Error.prototype);
  // the api says there is no such player, of one it was asked for scores: renamed or gone, never a player with no plays
  function GoneError(msg) { this.name = 'GoneError'; this.message = msg; }
  GoneError.prototype = Object.create(Error.prototype);
  // a file the player picked can't be used (too large, another format, another game's, no file picked yet). its
  // message is written for the player and shown as it is
  function FileError(msg) { this.name = 'FileError'; this.message = msg; }
  FileError.prototype = Object.create(Error.prototype);

  return {
    FormatError: FormatError,
    NetError: NetError,
    GoneError: GoneError,
    FileError: FileError
  };
});
