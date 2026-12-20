// ============================================================
// VERA — Chores.js
// Columns after Due By on the Chores tab: Owner (Ahmed, Victoria or Either), Checked By and For Sitter (#261: on every
// sitter's Jobs page, GuestPage.js). Checked By
// (who ticked it, from the sign-in). Chores stay on the Chores screen: no nudges, not on Today.
// ============================================================

var CH_OWNERS_ = ['Ahmed', 'Victoria', 'Either'];

/** Pure: an owner cell or param as Ahmed / Victoria / Either (blank or anything else is Either). */
function chOwner_(v) {
  var s = String(v == null ? '' : v).trim().toLowerCase();
  for (var i = 0; i < CH_OWNERS_.length; i++) if (CH_OWNERS_[i].toLowerCase() === s) return CH_OWNERS_[i];
  return 'Either';
}

/** The column index (0-based) of a header, adding and naming Owner / Checked By on a tab made before them. */
function chCol_(sheet, name) {
  var hdrs = sheet.getRange(1, 1, 1, Math.max(1, sheet.getLastColumn())).getValues()[0];
  var i = hdrs.indexOf(name);
  if (i !== -1) return i;
  var at = hdrs.length;
  while (at > 0 && String(hdrs[at - 1]).trim() === '') at--;
  if (sheet.getMaxColumns() < at + 1) sheet.insertColumnsAfter(sheet.getMaxColumns(), at + 1 - sheet.getMaxColumns());
  sheet.getRange(1, at + 1).setValue(name);
  return at;
}

/** Who is ticking: the signed-in person's name, else ''. */
function chWho_() { try { return (typeof _veraWho_ !== 'undefined' && _veraWho_ && _veraWho_.name) ? String(_veraWho_.name) : ''; } catch (e) { return ''; } }

// ── Chores ↔ Tasks (#306) ─────────────────────────────────────────────────────
// Opt-in per chore, in its ⋯ menu: "Tie to Tasks" Off (blank, the default) · When due · Always.
// A tied chore that isn't ticked gets one open Task, "🧹 <chore>" (+ "(Victoria)"/"(Ahmed)" unless
// it's Either's), due when its window ends, tagged "VERA chore:<id>" in Notes:
//   - When due: made in the window's last 2 days (or once an upkeep chore is overdue);
//   - Always:   made as soon as the window opens.
// Ticking the Task ticks the chore (webCompleteTask_ → chTaskDone_); ticking the chore closes the Task
// (webToggleChore_). A Task whose window ended unticked is removed, so missed weeks don't pile up.
// Turning the tie Off removes its open Task. Tasks are Ahmed's screen; Victoria ticks on Chores.
var CH_TIE_COL_ = 'Tie to Tasks';
var CH_TASK_TAG_ = 'VERA chore:';

/** Pure: a tie cell as '' (off) | 'When due' | 'Always'. */
function chTie_(v) {
  var s = String(v == null ? '' : v).trim().toLowerCase();
  if (s === 'always') return 'Always';
  if (s === 'when due' || s === 'whendue' || s === 'due') return 'When due';
  return '';
}

/** Pure: yyyy-MM-dd ± n days. */
function chAddDays_(iso, n) {
  var p = String(iso).split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n));
  return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
}

/** Pure: ISO week number of a yyyy-MM-dd (as resetChoresByCadence_ counts it). */
function chIsoWeek_(iso) {
  var p = String(iso).split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  var y0 = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d - y0) / 86400000 + 1) / 7);
}

/**
 * Pure: the last day of a chore's current window (the day its reset clears it), as resetChoresByCadence_
 * runs: Daily today; Weekly the reset weekday; Biweekly the reset weekday in an even ISO week; Monthly
 * the month's end; Bimonthly the end of an even month (Feb, Apr…); upkeep cadences their Due By. '' if unknown.
 */
function chWindowEnd_(cadence, today, resetDow, dueBy) {
  var c = String(cadence || '').trim(), dow = function(iso) { var p = iso.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay(); };
  var monthEnd = function(iso) { var p = iso.split('-'); var d = new Date(Date.UTC(+p[0], +p[1], 0)); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0'); };
  if (c === 'Daily') return today;
  if (c === 'Weekly' || c === 'Biweekly') {
    for (var i = 0; i < 29; i++) { var d = chAddDays_(today, i); if (dow(d) === resetDow && (c === 'Weekly' || chIsoWeek_(d) % 2 === 0)) return d; }
    return '';
  }
  if (c === 'Monthly') return monthEnd(today);
  if (c === 'Bimonthly') { var e = monthEnd(today); return (+e.slice(5, 7)) % 2 === 0 ? e : monthEnd(chAddDays_(e, 1)); }
  return /^\d{4}-\d{2}-\d{2}$/.test(String(dueBy || '')) ? String(dueBy) : '';
}

/** Pure: should a tied, unticked chore have a Task on `today`? */
function chTaskDueNow_(tie, end, today) {
  if (!tie || !end) return false;
  if (tie === 'Always') return true;
  return today >= chAddDays_(end, -1);   // the last 2 days of the window, or overdue
}

/** Pure: the Task's text for a chore. */
function chTaskText_(name, owner) {
  var o = chOwner_(owner);
  return '🧹 ' + String(name || '').trim() + (o === 'Either' ? '' : ' (' + o + ')');
}

/** The day the nightly plans for: after 6 PM it's tomorrow (the nightly runs late, after the reset). */
function chPlanDay_(now) {
  now = now || new Date();
  var tz = Session.getScriptTimeZone(), iso = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
  return Number(Utilities.formatDate(now, tz, 'H')) >= 18 ? chAddDays_(iso, 1) : iso;
}

/** Reads the Chores tab as objects with _row. */
function chRows_(sheet) {
  if (!sheet || sheet.getLastRow() < 2) return [];
  var rows = sheet.getRange(1, 1, sheet.getLastRow(), Math.max(1, sheet.getLastColumn())).getValues(), hd = rows[0];
  return rows.slice(1).map(function(r, i) {
    var o = { _row: i + 2 };
    hd.forEach(function(h, j) { if (String(h).trim()) o[String(h).trim()] = r[j]; });
    return o;
  }).filter(function(o) { return String(o.ID || '').trim(); });
}

/** Pure: the chore id in a Task's notes ('' when it isn't a chore's Task). */
function chTagOf_(notes) {
  var m = String(notes || '').match(/VERA chore:(\S+)/);
  return m ? m[1] : '';
}

/**
 * Keeps one open Task per tied, unticked chore; removes missed and untied ones.
 * day: the yyyy-MM-dd to plan for (default chPlanDay_()); onlyId: just that chore. → {made, removed, missed, kept}
 */
function chSyncTasks_(day, onlyId) {
  var out = { made: 0, removed: 0, missed: 0, kept: 0 };
  var chSheet = getSpreadsheet().getSheetByName(TABS.CHORES), tasks = getSpreadsheet().getSheetByName(TABS.TASKS);
  if (!chSheet || !tasks) return out;
  day = day || chPlanDay_();
  var resetDow = typeof schedWeekday_ === 'function' ? schedWeekday_('chores_reset_day', 5) : 5;
  var chores = {};
  chRows_(chSheet).forEach(function(c) { if (String(c.Home || '').trim()) return; chores[String(c.ID).trim()] = c; });   // a home's job has its own Task (HomeUpkeep.js)
  var have = {};
  var last = tasks.getLastRow(), rows = last >= 2 ? tasks.getRange(2, 1, last - 1, TASK_HEADERS.length).getValues() : [];
  for (var i = rows.length - 1; i >= 0; i--) {
    var cid = chTagOf_(rows[i][6]);
    if (!cid || String(rows[i][4]).trim() !== 'Open' || (onlyId && cid !== onlyId)) continue;
    var c = chores[cid], tie = c ? chTie_(c[CH_TIE_COL_]) : '';
    var due = rows[i][3] instanceof Date ? hfYmd_(rows[i][3]) : String(rows[i][3] || '').slice(0, 10);
    var upkeep = c && typeof hfIsUpkeep_ === 'function' && hfIsUpkeep_(c.Cadence);
    if (!c || !tie || have[cid] || c.Checked === true) { tasks.deleteRow(i + 2); out.removed++; continue; }
    if (!upkeep && due && due < day) { tasks.deleteRow(i + 2); out.missed++; Logger.log('chSyncTasks_: “' + c.Chore + '” wasn’t done by ' + due + '; its Task is removed.'); continue; }
    have[cid] = true; out.kept++;
    var text = chTaskText_(c.Chore, c.Owner), end = chWindowEnd_(c.Cadence, day, resetDow, hfYmd_(c['Due By']));
    if (String(rows[i][1]) !== text) tasks.getRange(i + 2, 2).setValue(text);
    if (end && due !== end && !upkeep) tasks.getRange(i + 2, 4).setValue(end);
  }
  Object.keys(chores).forEach(function(cid) {
    if (onlyId && cid !== onlyId) return;
    var c = chores[cid], tie = chTie_(c[CH_TIE_COL_]);
    if (!tie || have[cid] || c.Checked === true) return;
    var end = chWindowEnd_(c.Cadence, day, resetDow, hfYmd_(c['Due By']));
    if (!chTaskDueNow_(tie, end, day)) return;
    veraLocked_(function() {
      var id = taskNextId_(tasks, day.replace(/-/g, ''));
      tasks.getRange(tasks.getLastRow() + 1, 1, 1, TASK_HEADERS.length).setValues([[id, chTaskText_(c.Chore, c.Owner), day, end, 'Open', '',
        CH_TASK_TAG_ + cid + ' (from Home › Chores; ticking either one ticks both)', '', '']]);
    });
    out.made++;
  });
  return out;
}

/** A chore's Task was ticked: tick the chore (Checked, Checked At, Checked By, Last Done). → the chore's name, or ''. */
function chTaskDone_(notes) {
  var cid = chTagOf_(notes);
  if (!cid) return '';
  var sheet = getSpreadsheet().getSheetByName(TABS.CHORES);
  var c = chRows_(sheet).filter(function(x) { return String(x.ID).trim() === cid; })[0];
  if (!c) return '';
  var col = function(h) { return chCol_(sheet, h) + 1; };
  sheet.getRange(c._row, col('Checked')).setValue(true);
  sheet.getRange(c._row, col('Checked At')).setValue(new Date().toISOString());
  sheet.getRange(c._row, col('Checked By')).setValue(chWho_() || 'Tasks');
  sheet.getRange(c._row, col('Last Done')).setValue(Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'));
  return String(c.Chore || '').trim();
}

/** A chore was ticked: its open Task is done too. → true when one was closed. */
function chCloseTask_(cid) {
  var tasks = getSpreadsheet().getSheetByName(TABS.TASKS);
  if (!tasks || tasks.getLastRow() < 2) return false;
  var rows = tasks.getRange(2, 1, tasks.getLastRow() - 1, TASK_HEADERS.length).getValues();
  var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'), closed = false;
  rows.forEach(function(r, i) {
    if (chTagOf_(r[6]) !== cid || String(r[4]).trim() !== 'Open') return;
    tasks.getRange(i + 2, 5).setValue('Done');
    tasks.getRange(i + 2, TASK_HEADERS.indexOf('Completed') + 1).setValue(today);
    closed = true;
  });
  return closed;
}
