/**
 * Unit 4 · Data Converters: DAC and ADC: Google Sheet backend
 * -------------------------------------------------------------------
 * HOW TO INSTALL (5 minutes)
 *  1. Create a new Google Sheet (any name, e.g. "OpAmp Unit 4 Quiz Backend").
 *  2. Extensions > Apps Script. Delete the sample code, paste this whole file, Save.
 *  3. Run the function  setup  once (Run button). Approve the permissions.
 *     It creates the tabs and writes a TEACHER KEY into Project Settings > Script properties.
 *     (Change the key there whenever you like. Keep it private: it controls polls and uploads.)
 *  4. Deploy > New deployment > type "Web app".
 *       Execute as: Me      Who has access: Anyone
 *     Copy the Web app URL (ends with /exec).
 *  5. In the deck open  Tools > Google Sheet, paste the URL and your teacher key, press Test.
 *  After you change this code, use Deploy > Manage deployments > Edit > New version.
 *
 * TABS (created by setup)
 *   Results    one row per finished quiz / mock test (name, roll, module, score, time ...)
 *   Questions  the quiz bank the deck can load (edit it in the Sheet, students get it live)
 *   Poll       the single live-poll question that is currently open
 *   Votes      one row per student vote (a student can change the vote until the poll closes)
 *   Log        sign-in and activity log
 */
var VERSION = '1.0';
var TABS = {
  Results: ['Time', 'Name', 'Roll', 'Class', 'Mode', 'Module', 'Score', 'Total', 'Percent', 'Seconds', 'Wrong questions', 'Device'],
  Questions: ['Module', 'Question', 'A', 'B', 'C', 'D', 'Answer (A-D)', 'Explanation'],
  Poll: ['Poll ID', 'Question', 'A', 'B', 'C', 'D', 'Correct (A-D or blank)', 'Open', 'Opened at'],
  Votes: ['Time', 'Poll ID', 'Name', 'Roll', 'Choice'],
  Log: ['Time', 'Name', 'Roll', 'Class', 'Event', 'Device']
};
var MAXLEN = 400;

/* ------------------------------ set-up ------------------------------ */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(TABS).forEach(function (n) {
    var sh = ss.getSheetByName(n) || ss.insertSheet(n);
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, TABS[n].length).setValues([TABS[n]]).setFontWeight('bold').setBackground('#ede9fe');
      sh.setFrozenRows(1);
    }
  });
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('TEACHER_KEY')) {
    props.setProperty('TEACHER_KEY', Utilities.getUuid().replace(/-/g, '').slice(0, 10));
  }
  Logger.log('Teacher key: ' + props.getProperty('TEACHER_KEY'));
  return props.getProperty('TEACHER_KEY');
}

/* ------------------------------ helpers ------------------------------ */
function sheet_(name) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(name);
  if (!sh) { setup(); sh = ss.getSheetByName(name); }
  return sh;
}
function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
/* stops a typed "=1+1" or "@x" being run as a formula, trims length */
function clean_(v) {
  var s = String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, MAXLEN);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}
function num_(v, lo, hi) {
  var n = Number(v);
  if (!isFinite(n)) return 0;
  return Math.max(lo, Math.min(hi, n));
}
function isTeacher_(key) {
  var k = PropertiesService.getScriptProperties().getProperty('TEACHER_KEY');
  return !!k && String(key || '') === k;
}
function today_() { return new Date(); }

/* ------------------------------ routes ------------------------------ */
function doGet(e) {
  var p = (e && e.parameter) || {};
  try {
    switch (p.action) {
      case 'ping': return out_({ ok: true, version: VERSION });
      case 'questions': return out_({ ok: true, questions: getQuestions_() });
      case 'leaderboard': return out_({ ok: true, rows: leaderboard_(p.module) });
      case 'poll': return out_({ ok: true, poll: getPoll_(false) });
      case 'pollresults':
        if (!isTeacher_(p.key)) return out_({ ok: false, error: 'Teacher key required' });
        return out_({ ok: true, poll: getPoll_(true), counts: pollCounts_() });
      case 'results':
        if (!isTeacher_(p.key)) return out_({ ok: false, error: 'Teacher key required' });
        return out_({ ok: true, rows: recent_('Results', 300) });
      default: return out_({ ok: false, error: 'Unknown action' });
    }
  } catch (err) { return out_({ ok: false, error: String(err) }); }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    switch (body.action) {
      case 'submit': return out_(submit_(body));
      case 'login': return out_(login_(body));
      case 'vote': return out_(vote_(body));
      case 'setpoll':
        if (!isTeacher_(body.key)) return out_({ ok: false, error: 'Teacher key required' });
        return out_(setPoll_(body));
      case 'closepoll':
        if (!isTeacher_(body.key)) return out_({ ok: false, error: 'Teacher key required' });
        return out_(closePoll_());
      case 'seed':
        if (!isTeacher_(body.key)) return out_({ ok: false, error: 'Teacher key required' });
        return out_(seed_(body));
      default: return out_({ ok: false, error: 'Unknown action' });
    }
  } catch (err) {
    return out_({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

/* ------------------------------ student actions ------------------------------ */
function submit_(b) {
  var total = num_(b.total, 1, 500), score = num_(b.score, 0, total);
  sheet_('Results').appendRow([
    today_(), clean_(b.name), clean_(b.roll), clean_(b.cls), clean_(b.mode || 'quiz'), clean_(b.module),
    score, total, Math.round(score / total * 1000) / 10, num_(b.secs, 0, 86400),
    clean_(Array.isArray(b.wrong) ? b.wrong.slice(0, 40).join(', ') : ''), clean_(b.device)
  ]);
  return { ok: true };
}
function login_(b) {
  sheet_('Log').appendRow([today_(), clean_(b.name), clean_(b.roll), clean_(b.cls), clean_(b.event || 'login'), clean_(b.device)]);
  return { ok: true };
}
function vote_(b) {
  var poll = getPoll_(true);
  if (!poll || !poll.open || String(poll.id) !== String(b.pollId)) return { ok: false, error: 'This poll is closed' };
  var choice = String(b.choice || '').toUpperCase();
  if (!/^[A-D]$/.test(choice)) return { ok: false, error: 'Bad choice' };
  var sh = sheet_('Votes'), n = sh.getLastRow();
  var who = clean_(b.roll || b.name).toLowerCase();
  if (!who) return { ok: false, error: 'Enter your name or roll number first' };
  if (n > 1) {
    var rows = sh.getRange(2, 1, n - 1, 5).getValues();
    for (var i = rows.length - 1; i >= 0; i--) {
      if (String(rows[i][1]) === String(poll.id) && String(rows[i][3] || rows[i][2]).toLowerCase() === who) {
        sh.getRange(i + 2, 1).setValue(today_());
        sh.getRange(i + 2, 5).setValue(choice);
        return { ok: true, changed: true };
      }
    }
  }
  sh.appendRow([today_(), poll.id, clean_(b.name), clean_(b.roll), choice]);
  return { ok: true };
}

/* ------------------------------ teacher actions ------------------------------ */
function setPoll_(b) {
  var sh = sheet_('Poll'), id = Date.now();
  var o = Array.isArray(b.opts) ? b.opts : [];
  var row = [id, clean_(b.q), clean_(o[0]), clean_(o[1]), clean_(o[2]), clean_(o[3]), /^[A-D]$/i.test(b.correct || '') ? String(b.correct).toUpperCase() : '', true, today_()];
  if (sh.getLastRow() < 2) sh.appendRow(row); else sh.getRange(2, 1, 1, row.length).setValues([row]);
  return { ok: true, id: id };
}
function closePoll_() {
  var sh = sheet_('Poll');
  if (sh.getLastRow() >= 2) sh.getRange(2, 8).setValue(false);
  return { ok: true };
}
function seed_(b) {
  var sh = sheet_('Questions'), q = Array.isArray(b.questions) ? b.questions.slice(0, 600) : [];
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, TABS.Questions.length).clearContent();
  var rows = q.map(function (r) {
    return [clean_(r.m), clean_(r.q), clean_(r.o && r.o[0]), clean_(r.o && r.o[1]), clean_(r.o && r.o[2]), clean_(r.o && r.o[3]),
      /^[A-D]$/i.test(r.a || '') ? String(r.a).toUpperCase() : 'A', clean_(r.why)];
  });
  if (rows.length) sh.getRange(2, 1, rows.length, rows[0].length).setValues(rows);
  return { ok: true, count: rows.length };
}

/* ------------------------------ readers ------------------------------ */
function getQuestions_() {
  var sh = sheet_('Questions'), n = sh.getLastRow();
  if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, 8).getValues().filter(function (r) { return r[1]; }).map(function (r) {
    return { m: String(r[0]), q: String(r[1]), o: [String(r[2]), String(r[3]), String(r[4]), String(r[5])], a: String(r[6] || 'A').toUpperCase(), why: String(r[7] || '') };
  });
}
function getPoll_(withAnswer) {
  var sh = sheet_('Poll');
  if (sh.getLastRow() < 2) return null;
  var r = sh.getRange(2, 1, 1, 9).getValues()[0];
  var open = r[7] === true || String(r[7]).toLowerCase() === 'true';
  var p = { id: String(r[0]), q: String(r[1]), opts: [r[2], r[3], r[4], r[5]].map(String), open: open };
  // the answer is only revealed once the poll is closed (or to the teacher)
  if (withAnswer || !open) p.correct = String(r[6] || '');
  return p;
}
function pollCounts_() {
  var poll = getPoll_(true), c = { A: 0, B: 0, C: 0, D: 0 };
  if (!poll) return c;
  var sh = sheet_('Votes'), n = sh.getLastRow();
  if (n < 2) return c;
  sh.getRange(2, 1, n - 1, 5).getValues().forEach(function (r) {
    if (String(r[1]) === poll.id && c[r[4]] !== undefined) c[r[4]]++;
  });
  return c;
}
function recent_(name, k) {
  var sh = sheet_(name), n = sh.getLastRow();
  if (n < 2) return [];
  var from = Math.max(2, n - k + 1);
  return sh.getRange(from, 1, n - from + 1, TABS[name].length).getValues().reverse();
}
/* best score per student (by roll, else name), optional module filter; names are shortened */
function leaderboard_(module) {
  var rows = recent_('Results', 2000), best = {};
  rows.forEach(function (r) {
    if (module && String(r[5]) !== String(module)) return;
    var key = String(r[2] || r[1]).toLowerCase();
    if (!key) return;
    var pct = Number(r[8]) || 0;
    if (!best[key] || pct > best[key].pct || (pct === best[key].pct && Number(r[9]) < best[key].secs)) {
      var nm = String(r[1] || 'Student').split(' ');
      best[key] = { name: nm[0] + (nm[1] ? ' ' + nm[1].charAt(0) + '.' : ''), pct: pct, secs: Number(r[9]) || 0, mode: String(r[4]) };
    }
  });
  return Object.keys(best).map(function (k) { return best[k]; })
    .sort(function (a, b) { return b.pct - a.pct || a.secs - b.secs; }).slice(0, 20);
}
