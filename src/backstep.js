// SPDX-License-Identifier: MIT
/* backstep: every module in one object, for node. the page loads the
   modules itself, in this order, from index.html. */
'use strict';
var ORDER = ['errors', 'storage', 'net', 'model', 'hide', 'filters', 'words', 'live', 'load', 'draw', 'notify', 'page',
  'steps'];
var bs = {};
ORDER.forEach(function (m) { Object.assign(bs, require('./' + m + '.js')(bs)); });
bs.ORDER = ORDER;
module.exports = bs;
