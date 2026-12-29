// SPDX-License-Identifier: MIT
/* backstep, words: what the page says and exports: csv and json, notes, notifications, links and colour contrast. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.backstep = Object.assign(root.backstep || {}, factory(root.backstep || {}));
})(typeof globalThis !== 'undefined' ? globalThis : this, function (bs) {
  'use strict';

  // the rows as text: csv (a leading = + - @ is quoted so a spreadsheet doesn't run it) and json
  // the lamp is in the page's words, the same as the table shows (offered: the source's backlogs)
  function cell(r, k, gradeName, offered) {
    var v = k === 'grade' ? gradeName(r.grade) : k === 'lamp' && r.lamp ? lampName(r, offered) : r[k];
    return v === undefined ? null : v;
  }
  function toCsv(rows, cols, gradeName, game, offered) {
    var q = function (v) {
      var s = v === null || v === undefined ? '' : String(v);
      if (/^[=+\-@]/.test(s)) s = "'" + s;
      return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    var lines = [(game ? ['game'].concat(cols) : cols).join(',')];
    rows.forEach(function (r) {
      lines.push((game ? [q(game)] : []).concat(cols.map(function (k) { return q(cell(r, k, gradeName, offered)); })).join(','));
    });
    return lines.join('\r\n') + '\r\n';
  }
  function toJson(rows, cols, gradeName, game, offered) {
    var list = rows.map(function (r) {
      var o = {};
      cols.forEach(function (k) { o[k] = cell(r, k, gradeName, offered); });
      return o;
    });
    return JSON.stringify(game ? { game: game, rows: list } : list, null, 1);
  }

  function ago(at, now) {
    if (!at) return 'never';
    var m = Math.floor((now - at) / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return m + (m === 1 ? ' minute ago' : ' minutes ago');
    var h = Math.floor(m / 60);
    return h + (h === 1 ? ' hour ago' : ' hours ago');
  }

  // a YouTube search for a chart's song, opened by the player's click only; gameplay adds game, difficulty and level
  var SEARCH = 'https://www.youtube.com/results?search_query=';
  function searchUrl(r, mode, game) {
    var words = [r.title, r.artist];
    if (mode === 'gameplay') words = words.concat([game, r.difficulty, r.level]);
    return SEARCH + encodeURIComponent(words.filter(function (w) {
      return w !== null && w !== undefined && w !== '';
    }).join(' '));
  }

  // a read that failed: what, when, why, and how old the scores still shown are
  function hhmm(t) {
    var d = new Date(t);
    return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }
  // when the scores shown were read: the time today, with the day and month on any other day ("22 Dec 21:05")
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function readAt(at, now) {
    if (!at) return 'never';
    var d = new Date(at), n = new Date(now);
    var today = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
    return (today ? '' : d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ') + hhmm(at);
  }
  function staleNote(what, e, failAt, at, now) {
    var why = e && e.name === 'FormatError' ? 'an answer this version doesn\'t understand' : 'no connection, or no answer';
    return 'couldn\'t ' + what + ' at ' + hhmm(failAt) + ' (' + why + ')' +
      (at ? '; showing scores from ' + ago(at, now) + '.' : '.');
  }

  // WCAG contrast of two #rrggbb colours, and the black or white that reads best on a colour
  function lum(hex) {
    var c = [1, 3, 5].map(function (i) {
      var v = parseInt(hex.substr(i, 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function contrast(a, b) {
    var x = lum(a), y = lum(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }
  function onColour(hex) { return contrast(hex, '#000000') >= contrast(hex, '#ffffff') ? '#000000' : '#ffffff'; }
  var LAMP_LABEL = { unplayed: 'unplayed', failed: 'failed', played: 'played', cleared: 'cleared', fc: 'full combo' };
  // a row's lamp in the page's words: perfect where the source declares a perfect type (offered: the source's
  // backlogs) and the chart's rung reaches it, else one of the four lamps
  function lampName(r, offered) {
    var pf = r.lamp === 'fc' && offered ? bs.pickBacklog(offered, 'perfect') : null;
    if (pf && !bs.inBacklog(r, pf)) return 'perfect';
    return LAMP_LABEL[r.lamp] || r.lamp;
  }
  // a notification's words. kind: what the source's notifications mean, 'cleared' or 'played' (noteKind), the same
  // whatever backlog is on screen
  function noteText(game, rows, gradeName, kind, offered) {
    var played = kind === 'played';
    var line = function (r) {
      return [r.difficulty + (r.level === null || r.level === undefined ? '' : ' ' + r.level), lampName(r, offered), gradeName(r.grade)]
        .filter(function (x) { return x; }).join(' · ');
    };
    if (rows.length === 1) return { title: game + ': ' + rows[0].title + (played ? ' played' : ' cleared'), body: line(rows[0]) };
    var lines = rows.slice(0, 5).map(function (r) { return r.title + ', ' + line(r); });
    if (rows.length > 5) lines.push('and ' + (rows.length - 5) + ' more');
    return { title: game + ': ' + rows.length + (played ? ' new charts played' : ' charts cleared'), body: lines.join('\n') };
  }
  // what the switch tells of, the same kind as its label: a chart cleared, or one played for the first time
  // perMode: the source has several modes, and the page reads only the one on screen, so the notes are of that one
  function noteTell(kind, perMode) {
    return (kind === 'played' ? 'when a new chart is played' : 'when a chart is cleared') + (perMode ? ' in the mode on screen' : '');
  }
  // the switch's label says which of the two it is for the source
  function noteLabel(kind, perMode) { return 'tell me ' + noteTell(kind, perMode); }
  // a time of day as the player's clock shows it, 14:05
  function clock(ms) {
    var d = new Date(ms), two = function (n) { return (n < 10 ? '0' : '') + n; };
    return two(d.getHours()) + ':' + two(d.getMinutes());
  }
  // why notifications can't work now, and how to fix it, or '' when nothing stops them. o as for noteStatus. the
  // first four the page can see at any time; the rest only once the switch is on
  function noteProblem(o) {
    if (!o.supported && o.ios) {
      return 'on iPhone and iPad notifications come only from a page added to the home screen, and this page can\'t be ' +
        'added that way yet.';
    }
    if (!o.supported) return 'this browser can\'t show notifications: use another browser to turn this on.';
    if (!o.secure) return 'notifications need a secure page: open the page over https, then turn this on.';
    if (o.permission === 'denied') {
      return 'notifications are blocked for this page: allow them in the site settings, then turn this on.';
    }
    if (!o.on) return '';
    if (o.permission !== 'granted') {
      return o.asking ? '' : 'the browser didn\'t allow notifications for this page: turn this on to be asked again, or ' +
        'allow them in the site settings.';
    }
    if (o.failed) {
      return 'the browser couldn\'t show the last note (' + o.failed + '): check the browser\'s and the device\'s ' +
        'notification settings, then turn this on.';
    }
    if (o.android && o.route === 'direct') {
      return 'on Android notifications come only through the page\'s service worker, which didn\'t start: turn this on ' +
        'to try again, or use another browser.';
    }
    return '';
  }
  // the switch's status line, worked out from what the page sees now. o: on (the stored switch), kind (noteKind),
  // supported, secure, ios (an iPhone or iPad), android, permission ('default', 'granted' or 'denied'), asking (the
  // browser's question is open), route ('pending' while the way to show a note is being found, 'direct' for the
  // constructor), perMode (the notes are of the mode on screen), failed (why the last note this visit didn't show), shownAt (when a note was last shown, 0 if none),
  // checkedAt, why (what turned the switch off by itself this visit), again (it was just turned on and can't work).
  // state: 'on' (and working), 'wait' (on while the browser answers) or 'off'; with the switch stored on, 'off' means
  // it has to go off, for the reason in why. text: what is announced when it changes; when: the time of the last check
  // or note, shown beside it and not announced
  function noteStatus(o) {
    var why = o.on ? noteProblem(o) : o.why || noteProblem(o);
    if (why) return { state: 'off', text: (o.again ? 'still off. ' : 'off. ') + why, why: why };
    if (!o.on) return { state: 'off', text: 'off: turn this on to be told ' + noteTell(o.kind, o.perMode) + '.' };
    if (o.asking) return { state: 'wait', text: 'on, waiting for your answer to the browser\'s question' };
    if (o.route === 'pending') return { state: 'wait', text: 'on, checking that the browser can show notes' };
    return { state: 'on', text: 'on and working', when: o.shownAt ? 'last note at ' + clock(o.shownAt) : 'checked at ' + clock(o.checkedAt) };
  }

  // what to say about a player lookup, only what the service said. an empty answer can be a typo or a private profile
  // (the api serves neither), so it never shows a backlog; a record marked private shows nothing from it; a player
  // found with no scores for the game shows no list either. at: {service, game, name: as typed, mode: its name or '',
  // unsure: the lookup's none can also be a player with nothing in this game, the api's words say, file: the scores are a file's}
  function playerNote(p, nRecords, at) {
    var game = at.game + (at.mode ? ' ' + at.mode : '');
    if (!p && at.unsure) {
      return { show: false, msg: at.service + ' has no ' + game + ' scores for ' + at.name + ': either the name isn\'t on ' +
        at.service + ', or it has no ' + game + ' scores there.' };
    }
    if (!p) {
      return { show: false, msg: at.service + ' has no public player named ' + at.name +
        '. the name may be misspelled, or the profile may be private.' };
    }
    if (p.private === true) return { show: false, msg: 'this profile is private, so nothing from it is shown.' };
    if (at.file) return { show: true, msg: nRecords ? '' : 'no plays yet' };
    if (!nRecords) {
      return { show: false, msg: p.name + ' is on ' + at.service + ', but has no ' + game + ' scores there yet.' };
    }
    return { show: true, msg: '' };
  }

  // the backlog choice, in the page's words. the words are the same for every game: a game's own names for a rung
  // are mapped to them in its source file, and no rung name is shown
  function backlogLabel(it) {
    var t = it.type;
    return t === 'unplayed' ? 'not played yet' : t === 'cleared' ? 'not cleared yet' : t === 'fullCombo' ? 'no full combo yet'
      : t === 'perfect' ? 'no perfect yet' : t === 'grade' ? 'below a grade' : 'below a score';
  }
  // one word or two for the list's heading
  function backlogShort(it) {
    var t = it.type;
    return t === 'unplayed' ? 'unplayed' : t === 'cleared' ? 'not cleared' : t === 'fullCombo' ? 'no full combo' : t === 'perfect' ? 'no perfect' :
      t === 'grade' ? 'below a grade' : 'below a score';
  }
  // the one line under the list: what the list holds for the type, and where the data stops. among: '', 'played' or
  // 'cleared' (a threshold type counts only those charts); picked: the threshold has a value (else say what to pick);
  // source: the source's own name, where the scores come from (left out: the game's); file: they come from a picked file
  var THING = {
    grade: ['grade', 'is below the one picked', 'pick a grade to list the charts below it.'],
    score: ['score', 'is under the number typed', 'type a score to list the charts under it.'] };
  function backlogNote(it, game, among, picked, source, file) {
    var t = it.type, th = THING[t], text;
    if (t === 'unplayed') {
      text = file ? 'charts with no score in the file picked.'
        : 'charts with no score from ' + (source || game) + '. a play that was never uploaded looks the same.';
    }
    else if (t === 'cleared') text = among === 'played' ? 'played charts with no clear.' : 'charts with no clear: never played, or played and failed.';
    else if (t === 'fullCombo' || t === 'perfect') {
      var what = t === 'fullCombo' ? 'a full combo' : 'a perfect';
      text = among === 'played' || among === 'cleared' ? among + ' charts without ' + what + '.'
        : 'charts without ' + what + ': never played, or played without one.';
    }
    else if (!picked) text = th[2];
    else {
      var who = among === 'played' ? 'played charts' : among === 'cleared' ? 'cleared charts' : 'charts';
      text = who + ' whose best ' + th[0] + ' ' + th[1] + '.' + (among ? '' : ' a chart never played counts as below.') +
        (t === 'grade' ? ' grades are ' + game + '\'s own.' : '');
    }
    return text + (it.note ? ' ' + it.note : '');
  }

  // what the lists left out, said under the list. n: {songs, charts} records that couldn't be read, noSong: charts
  // whose song isn't in the song list. nothing left out: no words
  function leftNote(n) {
    var out = [];
    ['song', 'chart'].forEach(function (w) {
      var c = n[w + 's'];
      if (c) out.push(c + ' ' + w + (c === 1 ? '' : 's') + ' in the ' + w + ' list couldn\'t be read and ' + (c === 1 ? 'is' : 'are') + ' left out.');
    });
    if (n.noSong) {
      out.push(n.noSong + (n.noSong === 1 ? ' chart isn\'t shown: its' : ' charts aren\'t shown: their') + ' song isn\'t in the song list.');
    }
    return out.join(' ');
  }

  // a source read from a file the player picks. one player in the picker's list: the label and how many scores
  function some(n, one, many) { return n + ' ' + (n === 1 ? one : many || one + 's'); }
  function filePlayer(p) { return p.label + ' (' + some(p.scores, 'score') + ')'; }
  // what the search step says before a file is picked (local: the opened source's own, see source.js)
  function fileIntro(local) {
    // that it stays in this browser is the README's to say (the page stays lean)
    return 'pick ' + local.name + '.';
  }
  // the line under the picker: where the file is. what a file can't do (no notifications, no reading again) is the
  // README's to say (the page stays lean)
  function fileNote(local) {
    return local.note || '';
  }
  // what was and wasn't read of the file, for the player shown. n: the reader's counts {scores, charts, unread,
  // outside, partial, skipped, nobody}; lacks: what the chart list doesn't have, in the source file's words
  function fileCounts(n, lacks) {
    var same = n.scores - n.unread - n.outside - n.charts;
    var out = [some(n.scores, 'score') + ' in the file for this player, ' + some(n.charts, 'chart') + ' shown as played.'];
    if (n.outside) {
      out.push(some(n.outside, 'score is', 'scores are') + ' of a chart the list doesn\'t have' + (lacks ? ' (' + lacks + ', or a song not in it)' : '') +
        ' and ' + (n.outside === 1 ? 'isn\'t' : 'aren\'t') + ' shown.');
    }
    if (n.unread) out.push(some(n.unread, 'record doesn\'t', 'records don\'t') + ' read as a score and ' + (n.unread === 1 ? 'is' : 'are') + ' left out.');
    if (same) out.push(some(same, 'score is', 'scores are') + ' a second record of a chart: the better of the two is kept.');
    if (n.partial) {
      out.push(some(n.partial, 'score holds', 'scores hold') + ' a value backstep has no meaning for: ' + (n.partial === 1 ? 'it counts' : 'they count') +
        ' as played with that value empty, so ' + (n.partial === 1 ? 'it stays' : 'they stay') + ' in every backlog that needs the value.');
    }
    if (n.skipped) out.push(some(n.skipped, 'line or record of the file doesn\'t', 'lines or records of the file don\'t') + ' read and ' + (n.skipped === 1 ? 'was' : 'were') + ' skipped.');
    if (n.nobody) out.push(some(n.nobody, 'score names', 'scores name') + ' no player and ' + (n.nobody === 1 ? 'is' : 'are') + ' left out.');
    return out.join(' ');
  }

  // the line under the completion line while songs are hidden: their charts this backlog leaves out. songs: the
  // game's hidden songs in this song list, 0 only in the hidden view. charts null: no threshold picked, so no backlog
  function hideLine(charts, songs) {
    if (!songs) return 'no songs are hidden.';
    if (charts === null) return some(songs, 'song') + (songs === 1 ? ' is' : ' are') + ' hidden.';
    return some(charts, 'chart') + ' of ' + some(songs, 'hidden song') + (charts === 1 ? ' is' : ' are') +
      ' left out of this backlog.';
  }
  // a hide or a show again, in the status line. kept false: the browser refused the write
  function hideNote(title, hid, kept) {
    var said = hid ? 'hid ' + title : title + ' shows again';
    return said + (kept ? '' : ' for this visit only: the browser didn\'t keep it.');
  }
  // "forget saved data": n hidden songs came back
  function forgetNote(n) {
    return 'saved data cleared' + (n ? ', ' + some(n, 'hidden song') + (n === 1 ? ' shows' : ' show') + ' again' : '');
  }

  // the completion line: only the counts the game has (has: {fc, failed, clears}); n: the backlog's size, or null before a threshold is picked.
  // a source with no clears (has.clears false) counts the charts played, not cleared
  function completionLine(c, has, n) {
    var done = has.clears === false ? c.total - c.unplayed : c.cleared;
    var pct = has.clears === false ? (c.total ? Math.floor(done * 1000 / c.total) / 10 : 0) : c.pct;
    return done + ' of ' + c.total + (has.clears === false ? ' played (' : ' cleared (') + pct + '%)' + (has.fc ? ', ' + c.fc + ' full combo' : '') +
      (has.failed ? ', ' + c.failed + ' failed' : '') + ', ' + c.unplayed + ' unplayed' + (n === null ? '' : ', ' + n + ' in the backlog');
  }

  // "a", "a and b", "a, b and c"
  function joinNames(list, last) {
    return list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + ' ' + last + ' ' + list[list.length - 1];
  }
  // a source's credit line, as text and links: the data credit with its licence, where feature ideas came from, who it
  // isn't affiliated with, the source's note. a list of credits makes one line of them all
  function creditParts(crs) {
    // two sources can credit the same data: it is said once
    var said = {};
    crs = [].concat(crs).filter(function (cr) {
      var k = cr.text + ' ' + cr.url;
      return said[k] ? false : (said[k] = true);
    });
    var out = [{ text: 'data from ' }];
    crs.forEach(function (cr, n) {
      if (n) out.push({ text: n === crs.length - 1 ? ' and ' : ', ' });
      out.push({ text: cr.text, url: cr.url });
      // a licence with no note is said right after the name: "data from AquaDX, CC BY-NC-SA 4.0."
      if (cr.licence && !cr.note) out.push({ text: ', ' }, { text: cr.licence.text, url: cr.licence.url });
    });
    var ideas = [].concat.apply([], crs.map(function (cr) { return cr.ideas || []; }));
    ideas.forEach(function (i, n) {
      out.push({ text: n === 0 ? ', feature ideas come from ' : n === ideas.length - 1 ? ' and ' : ', ' });
      out.push({ text: i.by + ' ' }, { text: i.text, url: i.url });
    });
    out.push({ text: '.' });
    var notWith = [];
    crs.forEach(function (cr) {
      (cr.notWith || []).forEach(function (x) { if (notWith.indexOf(x) < 0) notWith.push(x); });
    });
    if (notWith.length) out.push({ text: ' not affiliated with ' + joinNames(notWith, 'or') + '.' });
    // the note, with the licence it names linked
    crs.forEach(function (cr) {
      if (!cr.note) return;
      var l = cr.licence, at = l ? cr.note.indexOf(l.text) : -1;
      if (at < 0) { out.push({ text: ' ' + cr.note + '.' }); return; }
      out.push({ text: ' ' + cr.note.slice(0, at) }, { text: l.text, url: l.url }, { text: cr.note.slice(at + l.text.length) + '.' });
    });
    return out;
  }

  return {
    creditParts: creditParts,
    backlogLabel: backlogLabel,
    backlogShort: backlogShort,
    backlogNote: backlogNote,
    leftNote: leftNote,
    filePlayer: filePlayer,
    fileIntro: fileIntro,
    fileNote: fileNote,
    fileCounts: fileCounts,
    completionLine: completionLine,
    hideLine: hideLine,
    hideNote: hideNote,
    forgetNote: forgetNote,
    playerNote: playerNote,
    toCsv: toCsv,
    toJson: toJson,
    ago: ago,
    readAt: readAt,
    searchUrl: searchUrl,
    staleNote: staleNote,
    noteText: noteText,
    noteLabel: noteLabel,
    lampName: lampName,
    clock: clock,
    noteStatus: noteStatus,
    contrast: contrast,
    onColour: onColour
  };
});
