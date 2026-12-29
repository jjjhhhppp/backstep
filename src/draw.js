// SPDX-License-Identifier: MIT
/* backstep, draw: the tabs, the list and the exports, drawn from the page's state. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.backstep = Object.assign(root.backstep || {}, factory(root.backstep || {}));
})(typeof globalThis !== 'undefined' ? globalThis : this, function (bs) {
  'use strict';

  var LAMPS = bs.LAMPS,
    rowsFor = bs.rowsFor,
    backlog = bs.backlog,
    inBacklog = bs.inBacklog,
    backlogShort = bs.backlogShort,
    backlogNote = bs.backlogNote,
    leftNote = bs.leftNote,
    fileCounts = bs.fileCounts,
    lampName = bs.lampName,
    completion = bs.completion,
    completionLine = bs.completionLine,
    alsoChoices = bs.alsoChoices,
    sortRows = bs.sortRows,
    filterRows = bs.filterRows,
    toCsv = bs.toCsv,
    toJson = bs.toJson,
    searchUrl = bs.searchUrl,
    pageParts = bs.pageParts;

  var COLS = [
    { key: 'difficulty', label: 'Chart', cls: 'nw', combined: true },
    { key: 'title', label: 'Song Title' },
    { key: 'artist', label: 'Artist' },
    { key: 'level', label: 'Level', cls: 'nw' },
    { key: 'lamp', label: 'Lamp', cls: 'nw' },
    { key: 'score', label: 'Best', cls: 'nw' },
    { key: 'grade', label: 'Grade', cls: 'nw' },
    { key: 'bpm', label: 'BPM', cls: 'nw' },
    { key: 'genre', label: 'Genre' },
    { key: 'added', label: 'Released', cls: 'nw' }
  ];
  var VIEWS = { backlog: null, all: LAMPS }; // backlog: the picked one (ui.bl)
  var EXPORT_COLS = ['difficulty', 'title', 'artist', 'level', 'lamp', 'score', 'grade', 'bpm', 'genre', 'added'];

  function byId(id) { return document.getElementById(id); }
  function el(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt !== undefined) e.textContent = txt;
    return e;
  }
  function gradeNamer(src) {
    return function (g) {
      if (g === null || g === undefined) return '';
      for (var i = 0; i < src.grades.length; i++) if (src.grades[i].id === g) return src.grades[i].name;
      return String(g);
    };
  }
  function shownKinds(ui) {
    return ui.src.kinds.filter(function (k) { return k === ui.kind || ui.extra[k]; });
  }

  // where the tabs scroll sideways (phones), the chosen one is brought into the middle when it's out of view
  function tabInView(strip, tab) {
    var s = strip.getBoundingClientRect(), t = tab.getBoundingClientRect();
    if (t.left < s.left || t.right > s.right) strip.scrollLeft += (t.left + t.right) / 2 - (s.left + s.right) / 2;
  }

  // "show together with": rebuilt for the current tab, which drops out of the ticked set
  function drawAlso(ui) {
    var a = alsoChoices(ui.src.kinds, ui.kind, Object.keys(ui.extra).filter(function (k) { return ui.extra[k]; }));
    ui.extra = {};
    a.ticked.forEach(function (k) { ui.extra[k] = true; });
    if (ui.alsoFor === ui.kind) return; // same tab: keep the boxes (and the focus)
    ui.alsoFor = ui.kind;
    ui.also.textContent = '';
    ui.also.appendChild(ui.alsoHead);
    a.offer.forEach(function (k) {
      var lab = el('label', 'also');
      var box = lab.appendChild(el('input'));
      box.type = 'checkbox';
      box.value = k;
      box.checked = !!ui.extra[k];
      box.addEventListener('change', function () { ui.extra[k] = box.checked; ui.onChange(); });
      lab.appendChild(document.createTextNode(' ' + k));
      ui.also.appendChild(lab);
    });
  }

  // the tab counts, the heading, the column headers and the completion line
  function drawHead(ui, have, view, combined) {
    var src = ui.src;
    src.kinds.forEach(function (k) {
      // a threshold type with none picked has no list yet, so no count
      var n = have && ui.bl ? backlog(rowsFor(ui.songs, ui.charts, ui.recs, [k], src.game), ui.bl).length : null;
      ui.links[k].text.textContent = k + (n !== null ? ' (' + n + ')' : '');
      ui.links[k].radio.checked = k === ui.kind;
    });
    // lowercase like the rest of the page; the game's own kind names keep their case
    var name = view === 'backlog' ? backlogShort(ui.bItem) : view === 'all' ? 'all' : view;
    // a source with modes: the list is of one of them, and the heading says which
    ui.head.textContent = have ? name + ' ' + (ui.modeName ? ui.modeName + ' ' : '') + shownKinds(ui).join(', ') + ' charts for ' + ui.player.name : 'charts';
    Object.keys(ui.ths).forEach(function (k) {
      if (k === ui.sort) ui.ths[k].setAttribute('aria-sort', ui.desc ? 'descending' : 'ascending');
      else ui.ths[k].removeAttribute('aria-sort');
    });
    COLS.forEach(function (c) { if (c.combined) ui.ths[c.key].style.display = combined ? '' : 'none'; });
    tabInView(ui.tabs, ui.links[ui.kind].radio.parentNode);
    var sel = byId('sortsel');
    if (sel) {
      sel.value = ui.sort + ':' + (ui.desc ? 'desc' : 'asc');
      if (sel.value !== ui.sort + ':' + (ui.desc ? 'desc' : 'asc')) sel.selectedIndex = -1; // a column order the list doesn't name
    }
  }

  function drawRow(ui, r, combined, gradeName) {
    var tr = el('tr', 'lamp-' + r.lamp + (ui.picked === r.uid ? ' picked' : ''));
    tr.setAttribute('data-chart', r.id);
    if (ui.picked === r.uid) ui.pickedRow = tr;
    var vals = { difficulty: r.difficulty, title: r.title, artist: r.artist, level: r.level === null ? '?' : r.level, lamp: lampName(r, ui.src.backlogs),
      score: r.score === null ? '' : r.score, grade: gradeName(r.grade), bpm: r.bpm, genre: r.genre, added: r.added };
    COLS.forEach(function (col) {
      if (col.combined && !combined) return;
      var td = el('td', col.cls || '', String(vals[col.key]));
      td.setAttribute('data-label', col.label);
      if (col.key === 'title') {
        var span = el('span', 'yt');
        span.appendChild(ytLink(r, '', '▶ YouTube', 'Search YouTube for ' + r.title, ui.src.gameName));
        span.appendChild(ytLink(r, 'gameplay', 'gameplay', 'Search YouTube for ' + r.title + ' ' + ui.src.gameName + ' gameplay', ui.src.gameName));
        td.appendChild(span);
      }
      tr.appendChild(td);
    });
    return tr;
  }

  function draw(ui) {
    var src = ui.src;
    drawAlso(ui);
    // while a player is looked up (ui.looking) no list shows: not the player before's, which the box, the address and the
    // status no longer name, nor a part of the new one's
    var have = !!(ui.player && ui.songs && ui.charts && ui.recs) && !ui.looking;
    var parts = pageParts(have);
    byId('list').hidden = !parts.list;
    // a file is read once, when it is picked: no read again and no notifications
    byId('fresh').hidden = !parts.fresh || !!src.local;
    byId('notifybar').hidden = !parts.notify || !!src.local;
    // what was and wasn't read of the file, for the player shown
    byId('filecounts').textContent = have && ui.data && ui.data.file ? fileCounts(ui.data.file, src.local.lacks) : '';
    var view = VIEWS[ui.view.value] ? ui.view.value : 'backlog';
    var kinds = shownKinds(ui);
    var combined = kinds.length > 1;
    drawHead(ui, have, view, combined);
    var all = have ? rowsFor(ui.songs, ui.charts, ui.recs, kinds, src.game) : [];
    if (have) {
      ui.comp.textContent = completionLine(completion(all), src.has, ui.bl ? backlog(all, ui.bl).length : null);
    } else ui.comp.textContent = '';
    var left = ui.left ? leftNote(ui.left) : '';
    byId('blnote').textContent = (ui.bItem ? backlogNote(ui.bItem, src.gameName, ui.among.value, !!ui.bl, src.name, !!src.local) : '') + (left ? ' ' + left : '');
    var rows = all.filter(function (r) { return view === 'backlog' ? inBacklog(r, ui.bl) : VIEWS[view].indexOf(r.lamp) >= 0; });
    rows = sortRows(filterRows(rows, ui.q.value, ui.lo.value, ui.hi.value, { smin: ui.smin.value, smax: ui.smax.value }),
      ui.sort, ui.desc, ui.rank);
    var frag = document.createDocumentFragment();
    var gradeName = gradeNamer(src);
    ui.pickedRow = null;
    rows.forEach(function (r) { frag.appendChild(drawRow(ui, r, combined, gradeName)); });
    ui.tbody.textContent = '';
    ui.tbody.appendChild(frag);
    ui.shown = rows;
  }

  function ytLink(r, mode, text, label, game) {
    var a = el('a', 'ytlink', text);
    a.href = searchUrl(r, mode, game);
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.setAttribute('aria-label', label);
    a.title = label;
    return a;
  }

  // the rows shown, as a file
  function download(ui, kind) {
    var src = ui.src;
    if (!ui.shown || !ui.player) { ui.status.textContent = 'nothing to export yet'; return; }
    var gradeName = gradeNamer(src);
    var text = kind === 'csv' ? toCsv(ui.shown, EXPORT_COLS, gradeName, src.game, src.backlogs)
      : toJson(ui.shown, EXPORT_COLS, gradeName, src.game, src.backlogs);
    var blob = new Blob([text], { type: kind === 'csv' ? 'text/csv;charset=utf-8' : 'application/json' });
    var a = el('a');
    a.href = URL.createObjectURL(blob);
    a.download = ('backstep-' + src.game + '-' + (ui.modeName ? ui.modeName + '-' : '') + ui.player.name + '-' + ui.kind + '-' + (ui.view.value || 'backlog') + '.' + kind)
      .replace(/[^\w.+-]+/g, '_');
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.parentNode.removeChild(a); }, 1000);
  }

  return {
    COLS: COLS,
    byId: byId,
    el: el,
    gradeNamer: gradeNamer,
    draw: draw,
    download: download
  };
});
