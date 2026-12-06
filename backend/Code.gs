/**
 * Backend for the anchoring dot-estimation study.
 *
 * Paste this whole file into a Google Sheet: Extensions → Apps Script → Code.gs,
 * then Deploy → New deployment → Web app (Execute as: Me, Who has access: Anyone).
 * The web-app URL (ending in /exec) goes into CONFIG.DATA_URL in index.html.
 *
 * The script fills three tabs in the sheet (created automatically):
 *   trials        one row per picture per participant (9 rows each: 1 practice + 8 test)
 *   participants  one row per finished participant
 *   assignments   which group each participant was put in when they opened the page
 */

var CONDITIONS = ['low', 'control', 'high'];

var TRIAL_COLS = ['received_at', 'is_test', 'submission_id', 'participant_id', 'source', 'study_id', 'session_id',
  'condition', 'anchor_value', 'assignment_source', 'image_id', 'is_practice', 'trial_position',
  'true_count', 'estimate', 'signed_pct_error', 'displayed_ms', 'rt_ms', 'tab_hidden'];

var PEOPLE_COLS = ['received_at', 'is_test', 'submission_id', 'participant_id', 'source', 'study_id', 'session_id',
  'condition', 'anchor_value', 'assignment_source', 'attention_answer', 'attention_pass', 'strategy',
  'n_trials', 'started_at', 'consented_at', 'finished_at', 'screen', 'window', 'user_agent'];

var ASSIGN_COLS = ['assigned_at', 'participant_id', 'condition', 'is_test'];

/**
 * GET ?action=assign&pid=...&test=0|1
 *   → {"ok":true,"condition":"low"}: the group with the fewest real (non-test) participants so far.
 *   → {"ok":true,"completed":true}: this participant already finished the study (real runs only).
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
    if (s.submission_id && columnValues_(people, 3).indexOf(String(s.submission_id)) !== -1) {
      return { ok: true, duplicate: true };
    }
    var now = new Date().toISOString();
    var trialSheet = sheet_(ss, 'trials', TRIAL_COLS);
    var rows = trials.map(function (t) {
      return TRIAL_COLS.map(function (c) { return c === 'received_at' ? now : clean_(t[c] !== undefined ? t[c] : s[c]); });
    });
    if (rows.length) trialSheet.getRange(trialSheet.getLastRow() + 1, 1, rows.length, TRIAL_COLS.length).setValues(rows);

    var person = { received_at: now, n_trials: trials.length, finished_at: d.finished_at };
    people.appendRow(PEOPLE_COLS.map(function (c) {
      var v = person[c] !== undefined ? person[c] : (sv[c] !== undefined ? sv[c] : s[c]);
      return c === 'received_at' ? v : clean_(v);
    }));
    return { ok: true, saved: rows.length };
  }));
}

function assign_(pid, isTest) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = sheet_(ss, 'assignments', ASSIGN_COLS);
  var data = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues() : [];
  var real = data.filter(function (r) { return String(r[3]) !== '1'; });
  if (pid && !isTest) {
    // Already finished? (Look only at real, non-test submissions.)
    var people = sheet_(ss, 'participants', PEOPLE_COLS);
    if (people.getLastRow() > 1) {
      var rows = people.getRange(2, 2, people.getLastRow() - 1, 3).getValues();   // is_test, submission_id, participant_id
      for (var k = 0; k < rows.length; k++) {
        if (String(rows[k][0]) !== '1' && String(rows[k][2]) === pid) return { ok: true, completed: true };
      }
    }
    // Same person reloading the page keeps the same group.
    for (var i = 0; i < real.length; i++) if (String(real[i][1]) === pid) return { ok: true, condition: real[i][2], repeat: true };
  }
  var counts = { low: 0, control: 0, high: 0 };
  real.forEach(function (r) { if (counts.hasOwnProperty(r[2])) counts[r[2]]++; });
  var min = Math.min(counts.low, counts.control, counts.high);
  var pool = CONDITIONS.filter(function (c) { return counts[c] === min; });
  var cond = pool[Math.floor(Math.random() * pool.length)];
  sh.appendRow([new Date().toISOString(), clean_(pid), cond, isTest ? 1 : 0]);
  return { ok: true, condition: cond };
}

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
function columnValues_(sh, col) {
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, col, sh.getLastRow() - 1, 1).getValues().map(function (r) { return String(r[0]); });
}
/** Text from the browser must never be read as a spreadsheet formula. */
function clean_(v) {
  if (v === undefined || v === null) return '';
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  v = String(v).slice(0, 500);
  return /^[=+\-@]/.test(v) ? "'" + v : v;
}
function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
