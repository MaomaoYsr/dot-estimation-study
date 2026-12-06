/**
 * Backend for the anchoring dot-estimation study.
 *
 * Paste this whole file into a Google Sheet: Extensions → Apps Script → Code.gs,
 * then Deploy → New deployment → Web app (Execute as: Me, Who has access: Anyone).
 * The web-app URL (ending in /exec) goes into CONFIG.DATA_URL in index.html.
 *
 * Tabs it fills in the sheet (created automatically):
 *   summary       live count per group: finished, passed the attention check, in progress, still needed
 *   trials        one row per picture per participant (9 rows each: 1 practice + 8 test)
 *   participants  one row per finished participant
 *   assignments   which group each participant was given when they opened the page
 *
 * How exactly 30 / 30 / 30 VALID participants is reached (valid = finished and passed the attention check):
 *   - A group is "full" when valid finishers + people still in progress reach QUOTA_PER_GROUP.
 *   - Someone who finishes but fails the attention check does not use a place, so the group keeps recruiting.
 *   - Opening the page reserves a place in the least-filled open group for HOLD_MINUTES.
 *     If the person leaves without finishing, the place is released after that time.
 *   - When all three groups are full, new visitors see "This study is full".
 * Test runs (?debug=1 or ?cond=...) never use a place and are marked is_test = 1.
 */

var QUOTA_PER_GROUP = 30;
var HOLD_MINUTES = 20;

var CONDITIONS = ['low', 'control', 'high'];
var EXAMPLE = { low: 'e.g., 40', control: '(no example)', high: 'e.g., 300' };

var TRIAL_COLS = ['received_at', 'is_test', 'submission_id', 'participant_id', 'source', 'study_id', 'session_id',
  'condition', 'anchor_value', 'assignment_source', 'image_id', 'is_practice', 'trial_position',
  'true_count', 'estimate', 'signed_pct_error', 'displayed_ms', 'rt_ms', 'tab_hidden'];

var PEOPLE_COLS = ['received_at', 'is_test', 'within_quota', 'submission_id', 'participant_id', 'source', 'study_id',
  'session_id', 'condition', 'anchor_value', 'assignment_source', 'attention_answer', 'attention_pass', 'strategy',
  'n_trials', 'started_at', 'consented_at', 'finished_at', 'screen', 'window', 'user_agent'];

var ASSIGN_COLS = ['assigned_at', 'participant_id', 'condition', 'is_test', 'assigned_ms'];

/**
 * GET ?action=assign&pid=...&test=0|1
 *   → {"ok":true,"condition":"low"}   the least-filled group that still has room
 *   → {"ok":true,"completed":true}    this participant already finished (real runs only)
 *   → {"ok":true,"full":true}         all three groups are full
 */
function doGet(e) {
  var p = (e && e.parameter) || {};
  if (p.action === 'assign') return json_(withLock_(function () { return assign_(String(p.pid || ''), p.test === '1'); }));
  return json_({ ok: true, message: 'The study backend is running.' });
}

/** POST {session, survey, trials, finished_at} → writes the rows. */
function doPost(e) {
  return json_(withLock_(function () {
    var d = JSON.parse(e.postData.contents);
    var s = d.session || {}, sv = d.survey || {}, trials = d.trials || [];
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var people = sheet_(ss, 'participants', PEOPLE_COLS);

    // Ignore a repeat of a submission we already stored (e.g. a retry after a slow answer).
    var subCol = PEOPLE_COLS.indexOf('submission_id') + 1;
    if (s.submission_id && columnValues_(people, subCol).indexOf(String(s.submission_id)) !== -1) {
      return { ok: true, duplicate: true };
    }
    var isTest = String(s.is_test) === '1';
    var st = state_(ss);
    // within_quota = 1 for the first QUOTA_PER_GROUP real finishers of each group who passed the attention check.
    // These are the participants to analyse. Failed checks and late extras get 0 (their data is still saved).
    var passed = String(sv.attention_pass) === '1';
    var withinQuota = isTest ? '' : (passed && (st.passed[s.condition] || 0) < QUOTA_PER_GROUP ? 1 : 0);

    var now = new Date().toISOString();
    var trialSheet = sheet_(ss, 'trials', TRIAL_COLS);
    var rows = trials.map(function (t) {
      return TRIAL_COLS.map(function (c) { return c === 'received_at' ? now : clean_(t[c] !== undefined ? t[c] : s[c]); });
    });
    if (rows.length) trialSheet.getRange(trialSheet.getLastRow() + 1, 1, rows.length, TRIAL_COLS.length).setValues(rows);

    var person = { received_at: now, within_quota: withinQuota, n_trials: trials.length, finished_at: d.finished_at };
    people.appendRow(PEOPLE_COLS.map(function (c) {
      var v = person[c] !== undefined ? person[c] : (sv[c] !== undefined ? sv[c] : s[c]);
      return c === 'received_at' ? v : clean_(v);
    }));
    writeSummary_(ss);
    return { ok: true, saved: rows.length, within_quota: withinQuota };
  }));
}

function assign_(pid, isTest) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = sheet_(ss, 'assignments', ASSIGN_COLS);
  var nowMs = Date.now();

  if (isTest) {   // test runs get a random group and never use a place
    var t = CONDITIONS[Math.floor(Math.random() * 3)];
    sh.appendRow([new Date(nowMs).toISOString(), clean_(pid), t, 1, nowMs]);
    return { ok: true, condition: t, test: true };
  }

  var st = state_(ss, nowMs);
  if (pid && st.finishedPids[pid]) return { ok: true, completed: true };

  // Someone reloading the page keeps their group, unless their hold expired and that group filled up meanwhile.
  var mine = pid ? st.latest[pid] : null;
  if (mine) {
    var holding = nowMs - mine.ms < HOLD_MINUTES * 60000;
    if (holding || load_(st, mine.cond) < QUOTA_PER_GROUP) {
      sh.appendRow([new Date(nowMs).toISOString(), clean_(pid), mine.cond, 0, nowMs]);   // refreshes the hold
      writeSummary_(ss, nowMs);
      return { ok: true, condition: mine.cond, repeat: true };
    }
  }

  var open = CONDITIONS.filter(function (c) { return load_(st, c) < QUOTA_PER_GROUP; });
  if (!open.length) return { ok: true, full: true };
  var min = Math.min.apply(null, open.map(function (c) { return load_(st, c); }));
  var pool = open.filter(function (c) { return load_(st, c) === min; });
  var cond = pool[Math.floor(Math.random() * pool.length)];
  sh.appendRow([new Date(nowMs).toISOString(), clean_(pid), cond, 0, nowMs]);
  writeSummary_(ss, nowMs);
  return { ok: true, condition: cond };
}

/** Counts of real (non-test) participants: finished, passed attention, and currently holding a place. */
// A group's load is what counts against its quota: valid (passed) finishers + people still in progress.
function state_(ss, nowMs) {
  nowMs = nowMs || Date.now();
  var st = { finished: {}, passed: {}, active: {}, finishedPids: {}, latest: {} };
  CONDITIONS.forEach(function (c) { st.finished[c] = 0; st.passed[c] = 0; st.active[c] = 0; });

  var people = sheet_(ss, 'participants', PEOPLE_COLS);
  readRows_(people, PEOPLE_COLS).forEach(function (r) {
    if (String(r.is_test) === '1') return;
    st.finishedPids[String(r.participant_id)] = true;
    if (st.finished.hasOwnProperty(r.condition)) {
      st.finished[r.condition]++;
      if (String(r.attention_pass) === '1') st.passed[r.condition]++;
    }
  });

  var assign = sheet_(ss, 'assignments', ASSIGN_COLS);
  readRows_(assign, ASSIGN_COLS).forEach(function (r) {
    if (String(r.is_test) === '1') return;
    st.latest[String(r.participant_id)] = { cond: r.condition, ms: Number(r.assigned_ms) || 0 };
  });
  Object.keys(st.latest).forEach(function (pid) {
    var a = st.latest[pid];
    if (!st.finishedPids[pid] && nowMs - a.ms < HOLD_MINUTES * 60000 && st.active.hasOwnProperty(a.cond)) st.active[a.cond]++;
  });
  return st;
}
function load_(st, c) { return st.passed[c] + st.active[c]; }

/** Rewrites the "summary" tab. You can also run refreshSummary() by hand from the Apps Script editor. */
function writeSummary_(ss, nowMs) {
  var st = state_(ss, nowMs);
  var sh = ss.getSheetByName('summary') || ss.insertSheet('summary', 0);
  var rows = [['Group', 'Example shown', 'Valid (passed attention check)', 'Failed attention check', 'In progress now', 'Valid still needed']];
  var tot = [0, 0, 0, 0];
  CONDITIONS.forEach(function (c) {
    var failed = st.finished[c] - st.passed[c];
    var need = Math.max(0, QUOTA_PER_GROUP - st.passed[c]);
    rows.push([c, EXAMPLE[c], st.passed[c], failed, st.active[c], need]);
    tot[0] += st.passed[c]; tot[1] += failed; tot[2] += st.active[c]; tot[3] += need;
  });
  rows.push(['Total', '', tot[0], tot[1], tot[2], tot[3]]);
  rows.push(['', '', '', '', '', '']);
  rows.push(['Valid target per group', QUOTA_PER_GROUP, 'Place held for (min)', HOLD_MINUTES, 'Updated', new Date().toISOString()]);
  rows.push(['Test runs are not counted. Analyse participants with is_test = 0 and within_quota = 1.', '', '', '', '', '']);
  sh.clearContents();
  sh.getRange(1, 1, rows.length, 6).setValues(rows);
  sh.setFrozenRows(1);
}
function refreshSummary() { writeSummary_(SpreadsheetApp.getActiveSpreadsheet()); }

/* ----------------------------- helpers ----------------------------- */
function withLock_(fn) {
  var lock = LockService.getScriptLock();
  try { lock.waitLock(25000); return fn(); }
  catch (err) { return { ok: false, error: String(err) }; }
  finally { try { lock.releaseLock(); } catch (e) {} }
}
function sheet_(ss, name, cols) {
  var sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); sh.appendRow(cols); sh.setFrozenRows(1); }
  return sh;
}
function readRows_(sh, cols) {
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, cols.length).getValues().map(function (v) {
    var o = {}; cols.forEach(function (c, i) { o[c] = v[i]; }); return o;
  });
}
function columnValues_(sh, col) {
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, col, sh.getLastRow() - 1, 1).getValues().map(function (r) { return String(r[0]); });
}
/** Text from the browser must never be read as a spreadsheet formula or turned into a number. */
function clean_(v) {
  if (v === undefined || v === null) return '';
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  v = String(v).slice(0, 500);
  // A leading apostrophe makes Sheets keep the value as plain text: no formulas, and IDs made of digits stay exact.
  return /^[=+\-@]/.test(v) || /^[\d.eE+\-]+$/.test(v) ? "'" + v : v;
}
function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
