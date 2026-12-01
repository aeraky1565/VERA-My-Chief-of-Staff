// ============================================================
// VERA — Memory.js
// Longitudinal event log + weekly metric snapshots (Issue #9)
//
// appendMemoryEvent_(type, who, title, detail, context)
//   — append-only writer called from WebApp, Chat, Pacing,
//     GymTracker, and PostTripCapture
//
// writeWeeklySnapshot_()
//   — called from nightlyRun() on the configured snapshot day
//     (default Sunday); appends one row per metric to MEMORY_SNAPSHOT
//
// pruneMemoryLog_()
//   — called from nightlyRun() nightly; deletes rows older than
//     memory_log_retention_months (default 12)
//
// getMemoryContext_(days)
//   — returns a plain-text block for injection into chat prompts;
//     reads the last `days` days of events + last 8 weekly snapshots
// ============================================================

// ── Event types (kept as constants for consistency across callers) ────────────
var MEMORY_TYPE = {
  FLAG_ACKNOWLEDGED: 'flag_acknowledged',
  FLAG_SNOOZED:      'flag_snoozed',
  FLAG_RESOLVED:     'flag_resolved',
  TASK_COMPLETED:    'task_completed',
  GOAL_UPDATED:      'goal_updated',
  GYM_SESSION:       'gym_session',
  CAREER_WIN:        'career_win',
  PACING_ACTIVATED:  'pacing_activated',
  VACATION_STARTED:  'vacation_started',
  VACATION_ENDED:    'vacation_ended',
  TRIP_COMPLETED:    'trip_completed',
  // A rule learned from a trip that already happened, to be applied to trips that
  // have not. Unlike every other type here it is not a thing that occurred at a
  // moment — it is a standing instruction — which is why it carries Scope and
  // Category and why pruneMemoryLog_ leaves it alone.
  TRIP_LESSON:       'trip_lesson',
};

// ── Trip lesson scopes ───────────────────────────────────────────────────────
//
// A lesson is only useful if it comes back on the right trip, so each one records
// WHEN it applies as '<scope>:<value>':
//
//   trait:beach             any trip marked with that characteristic  <- PREFER THIS
//   always:*                every trip
//   context:Family          trips with that Trip Context (who/why)
//   activity:beach          trips with an itinerary row of that type
//   destination:florida     trips to that place
//
// Scope choice is not cosmetic, and 'trait' exists because the first three were
// all wrong for the case that prompted this.
//
// The hat-and-water-bottle lesson has nothing to do with Florida — it is about
// BEACH TRIPS, and should fire for Hawaii or Greece too; destination:florida only
// helps on a return visit. activity:beach would have missed the original trip for
// exactly the reason the packing hint did, since both read itinerary row types and
// no row was typed 'beach'. And Context is who you are with, not where you are.
//
// So: trait is the axis a lesson usually generalises over. destination survives
// because some lessons really are about a place — "leave 30 min earlier for ORD",
// "tipping works differently in Japan" — but the debrief now offers trait first.
var TRIP_LESSON_SCOPES = ['trait', 'always', 'destination', 'context', 'activity'];

// What reads the lesson back. Packing lessons reach the packing prompt, Dining and
// Activities reach the recommendations prompt; anything else is captured and shown
// in chat but not injected, so a vague lesson cannot quietly distort a generator.
var TRIP_LESSON_CATEGORIES = ['Packing', 'Dining', 'Activities', 'Logistics', 'Other'];

// ── Append a single event row ─────────────────────────────────────────────────

/**
 * Ensures the Memory Log has the Scope and Category columns, adding whichever is
 * missing. MEMORY_LOG_HEADERS grew after the live sheet was seeded, and
 * ensureSheet() only writes headers into a BLANK sheet — so an existing tab never
 * picks up new columns on its own. Same self-healing shape as
 * ensureCardPerkColumns_ (Code.js).
 *
 * @returns {Object} header name -> 1-based column index, for every header present
 */
function ensureMemoryColumns_(sheet) {
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var header  = sheet.getRange(1, 1, 1, lastCol).getValues()[0]
                  .map(function(h) { return String(h || '').trim(); });

  MEMORY_LOG_HEADERS.forEach(function(name) {
    if (header.indexOf(name) !== -1) return;
    header.push(name);
    sheet.getRange(1, header.length).setValue(name);
  });

  var map = {};
  header.forEach(function(name, i) { if (name) map[name] = i + 1; });
  return map;
}

/**
 * Appends one row to the Memory Log tab.
 * Silent no-op if memory_log_enabled = false.
 *
 * @param {string} type    - One of MEMORY_TYPE values
 * @param {string} who     - 'Ahmed' | 'Victoria' | 'Both' | 'System'
 * @param {string} title   - Short summary line (≤ 80 chars recommended)
 * @param {string} detail  - Optional longer context
 * @param {string} context - Optional free-form tag or source label
 * @param {Object} [opts]  - { scope, category } — trip_lesson rows only. Every
 *                           other type leaves both blank, and the five existing
 *                           callers pass no opts at all.
 */
function appendMemoryEvent_(type, who, title, detail, context, opts) {
  try {
    var cfg = getConfigValues();
    if ((cfg['memory_log_enabled'] || 'true') === 'false') return;

    var ss    = getSpreadsheet();
    var sheet = ss.getSheetByName(TABS.MEMORY_LOG);
    if (!sheet) return; // tab not set up — skip silently

    // Minted and appended under one lock, from the highest number in use (#242).
    veraLocked_(function() {
    var tz        = Session.getScriptTimeZone();
    var now       = new Date();
    var ts        = Utilities.formatDate(now, tz, 'yyyy-MM-dd HH:mm');
    var dateKey   = Utilities.formatDate(now, tz, 'yyyyMMdd');
    var lastRow   = sheet.getLastRow();

    var ids = lastRow >= 2 ? sheet.getRange(2, 1, lastRow - 1, 1).getValues() : [];
    var id  = veraNextSeqId_('MEM-' + dateKey + '-', ids, 3);

    // Written by header name rather than by position: a sheet seeded before Scope
    // and Category existed has seven columns, and a fixed-length array would put
    // the values in whichever cells happened to line up.
    var col    = ensureMemoryColumns_(sheet);
    var width  = Math.max.apply(null, Object.keys(col).map(function(k) { return col[k]; }));
    var values = new Array(width).fill('');
    function put(name, value) { if (col[name]) values[col[name] - 1] = value; }

    put('ID',        id);
    put('Timestamp', ts);
    put('Type',      type    || '');
    put('Who',       who     || 'System');
    put('Title',     title   || '');
    put('Detail',    detail  || '');
    put('Context',   context || '');
    put('Scope',     (opts && opts.scope)    || '');
    put('Category',  (opts && opts.category) || '');

    sheet.appendRow(values);
    });
  } catch (e) {
    Logger.log('appendMemoryEvent_ error (non-fatal): ' + e.message);
  }
}

// ── Weekly metric snapshot ────────────────────────────────────────────────────

/**
 * Appends one row per metric to MEMORY_SNAPSHOT.
 * Called from nightlyRun() only on the configured snapshot day.
 * Skips if already ran this week (dedup by Week key).
 */
function writeWeeklySnapshot_() {
  try {
    var cfg = getConfigValues();
    if ((cfg['memory_log_enabled'] || 'true') === 'false') {
      Logger.log('writeWeeklySnapshot_: disabled'); return;
    }
    var snapshotDay = parseInt(cfg['memory_snapshot_day'] || '0', 10); // 0=Sun
    var today       = new Date();
    if (today.getDay() !== snapshotDay) {
      Logger.log('writeWeeklySnapshot_: not snapshot day (today=' + today.getDay() + ' configured=' + snapshotDay + ')');
      return;
    }

    var tz      = Session.getScriptTimeZone();
    var weekKey = getWeekKey_(today); // e.g. "2026-W14" — reuses Fitness.js helper
    var dateStr = Utilities.formatDate(today, tz, 'yyyy-MM-dd');
    var ss      = getSpreadsheet();

    // ── Ensure snapshot sheet exists ──────────────────────────────────────────
    var snapSheet = ss.getSheetByName(TABS.MEMORY_SNAPSHOT);
    if (!snapSheet) return; // tab not set up — skip silently

    // ── Dedup: skip if this week already snapshotted ──────────────────────────
    if (snapSheet.getLastRow() >= 2) {
      var existingWeeks = snapSheet.getRange(2, 1, snapSheet.getLastRow() - 1, 1).getValues();
      for (var wi = 0; wi < existingWeeks.length; wi++) {
        if (String(existingWeeks[wi][0] || '') === weekKey) {
          Logger.log('writeWeeklySnapshot_: already ran for ' + weekKey); return;
        }
      }
    }

    var rows = [];

    // Helper to push a metric row
    function snap(metric, who, value) {
      rows.push([weekKey, metric, who, value, dateStr]);
    }

    // ── Flags ─────────────────────────────────────────────────────────────────
    var flagSheet = ss.getSheetByName(TABS.FLAGS);
    if (flagSheet && flagSheet.getLastRow() >= 2) {
      var flagData = flagSheet.getRange(2, 1, flagSheet.getLastRow() - 1, FLAG_HEADERS.length).getValues();
      var highCount = 0, medCount = 0, lowCount = 0;
      flagData.forEach(function(r) {
        if (String(r[8] || '').toLowerCase() === 'yes') return; // resolved
        if (String(r[6] || '').toLowerCase() === 'yes') return; // acknowledged
        var urg = String(r[5] || '').trim();
        if (urg === 'High')   highCount++;
        else if (urg === 'Medium') medCount++;
        else if (urg === 'Low')    lowCount++;
      });
      snap('active_flags_high',   'System', highCount);
      snap('active_flags_medium', 'System', medCount);
      snap('active_flags_low',    'System', lowCount);
    }

    // ── Tasks ─────────────────────────────────────────────────────────────────
    var taskSheet = ss.getSheetByName(TABS.TASKS);
    if (taskSheet && taskSheet.getLastRow() >= 2) {
      var taskData = taskSheet.getRange(2, 1, taskSheet.getLastRow() - 1, TASK_HEADERS.length).getValues();
      var openCount = 0, overdueCount = 0;
      var todayTs   = new Date(); todayTs.setHours(0, 0, 0, 0);
      taskData.forEach(function(r) {
        if (String(r[4] || '').trim() !== 'Open') return;
        openCount++;
        var due = r[3];
        if (due) {
          var d = new Date(due); d.setHours(0, 0, 0, 0);
          if (!isNaN(d.getTime()) && d < todayTs) overdueCount++;
        }
      });
      snap('open_tasks',    'System', openCount);
      snap('overdue_tasks', 'System', overdueCount);
    }

    // ── Projects ──────────────────────────────────────────────────────────────
    var projSheet = ss.getSheetByName(TABS.PROJECTS);
    if (projSheet && projSheet.getLastRow() >= 2) {
      ensureProjectsSchema_(projSheet); // the range below is PROJECT_HEADERS wide
      var projKeys = {};
      projSheet.getRange(2, 1, projSheet.getLastRow() - 1, PROJECT_HEADERS.length).getValues()
        .forEach(function(r) {
          var proj = String(r[0] || '').trim();
          if (proj) projKeys[proj] = true;
        });
      snap('active_projects', 'System', Object.keys(projKeys).length);
    }

    // ── Goals ─────────────────────────────────────────────────────────────────
    var goalSheet = ss.getSheetByName(TABS.GOALS);
    if (goalSheet && goalSheet.getLastRow() >= 2) {
      var openGoals = 0;
      goalSheet.getRange(2, 1, goalSheet.getLastRow() - 1, GOAL_HEADERS.length).getValues()
        .forEach(function(r) {
          var st = String(r[3] || '').trim(); // Status column (index 3)
          if (st !== 'Done' && st !== 'Paused') openGoals++;
        });
      snap('open_goals', 'System', openGoals);
    }

    // ── Gym sessions this week ────────────────────────────────────────────────
    try {
      var gymRows    = getGymLog_();
      var weekStart  = getMondayOfWeek_(today);
      var gymCount   = gymRows.filter(function(r) {
        if (r.attended !== 'Yes') return false;
        var d = new Date(r.date + 'T00:00:00');
        return d >= weekStart && d <= today;
      }).length;
      snap('gym_sessions_this_week', 'Ahmed', gymCount);
    } catch (gymErr) {
      Logger.log('writeWeeklySnapshot_ gym error (non-fatal): ' + gymErr.message);
    }

    // ── PTO remaining ─────────────────────────────────────────────────────────
    try {
      var ptoSnap = getPTOSnapshot_();
      if (ptoSnap && ptoSnap.remaining) {
        snap('pto_vacation_remaining', 'Ahmed',   ptoSnap.remaining.vacationDays    || 0);
        snap('pto_vacation_remaining', 'Victoria', ptoSnap.remaining.vicVacationDays || 0);
      }
    } catch (ptoErr) {
      Logger.log('writeWeeklySnapshot_ PTO error (non-fatal): ' + ptoErr.message);
    }

    // ── Bills unpaid ──────────────────────────────────────────────────────────
    try {
      // Bills not yet paid this month, money going out only. The tracker and Bill Schedule
      // (BillSchedule.js) when the tracker can be read, else the old Bills sheet.
      var monS = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM');
      var billRowsS = (typeof bsBillRows_ === 'function' && bsBillRows_(monS));
      var billSheet = billRowsS ? null : ss.getSheetByName(TABS.BILLS);
      if (!billRowsS && billSheet && billSheet.getLastRow() >= 2) billRowsS = billSheet.getRange(2, 1, billSheet.getLastRow() - 1, BILL_HEADERS.length).getValues();
      if (billRowsS) {
        var unpaidCount = 0;
        billRowsS.forEach(function(r) {
          if (!String(r[0] || '').trim() || /income/i.test(String(r[8] || ''))) return;
          if (String(r[6] || '').trim() !== monS) unpaidCount++; // Paid holds the month it was paid
        });
        snap('bills_unpaid', 'System', unpaidCount);
      }
    } catch (billErr) {
      Logger.log('writeWeeklySnapshot_ bills error (non-fatal): ' + billErr.message);
    }

    // ── Write all rows ────────────────────────────────────────────────────────
    if (rows.length) {
      snapSheet.getRange(snapSheet.getLastRow() + 1, 1, rows.length, MEMORY_SNAPSHOT_HEADERS.length)
               .setValues(rows);
      Logger.log('writeWeeklySnapshot_: wrote ' + rows.length + ' snapshot row(s) for ' + weekKey);
    }

  } catch (e) {
    Logger.log('writeWeeklySnapshot_ error (non-fatal): ' + e.message);
  }
}

// ── Prune old rows ────────────────────────────────────────────────────────────

/**
 * Deletes Memory Log and Memory Snapshot rows older than the retention window.
 * Called nightly from nightlyRun().
 */
/**
 * Deletes every row older than `cutoff`, in as few spreadsheet calls as possible.
 *
 * Reads all candidate rows in ONE getValues() and deletes contiguous runs with
 * deleteRows(start, count), rather than touching Sheets twice per row.
 *
 * That is not a micro-optimisation. The shape this replaces did two getValue()
 * round-trips PER ROW plus a deleteRow() per deleted row, inside nightlyRun. A log
 * of a few thousand rows therefore cost thousands of round-trips, and an execution
 * that overruns its time limit is TERMINATED — which skips nightlyRun's finally
 * block, so no heartbeat is recorded and the Watchdog reports the run as never
 * having happened. Modelled on pruneSystemLog_ (VERALog.js), which has always
 * pruned its log this way.
 *
 * @param {Sheet}    sheet
 * @param {number}   stampCol  1-based column holding the timestamp
 * @param {Date}     cutoff    rows strictly older than this go
 * @param {Function} [keep]    row array -> true to keep it whatever its age
 * @returns {number} rows deleted
 */
function deleteRowsOlderThan_(sheet, stampCol, cutoff, keep) {
  if (!sheet || sheet.getLastRow() < 2) return 0;

  var n     = sheet.getLastRow() - 1;
  var width = Math.max(sheet.getLastColumn(), stampCol);
  var rows  = sheet.getRange(2, 1, n, width).getValues();   // ONE read, not one per row

  // Collect the sheet rows to drop, collapsing neighbours into runs as we go.
  var runs = [];
  for (var i = 0; i < rows.length; i++) {
    var ts = rows[i][stampCol - 1];
    if (!ts) continue;
    if (keep && keep(rows[i])) continue;
    var d = new Date(ts);
    if (isNaN(d.getTime()) || d >= cutoff) continue;

    var rowNum = i + 2;
    var last   = runs.length ? runs[runs.length - 1] : null;
    if (last && last.start + last.count === rowNum) last.count++;
    else runs.push({ start: rowNum, count: 1 });
  }

  // Back to front: deleting a run shifts everything below it up, so taking the
  // LAST run first leaves the earlier runs' indices still correct. Front to back
  // would delete a row further down than intended on every run after the first.
  var deleted = 0;
  for (var r = runs.length - 1; r >= 0; r--) {
    sheet.deleteRows(runs[r].start, runs[r].count);
    deleted += runs[r].count;
  }
  return deleted;
}

function pruneMemoryLog_() {
  try {
    var cfg            = getConfigValues();
    if ((cfg['memory_log_enabled'] || 'true') === 'false') return;
    var retentionMonths = parseInt(cfg['memory_log_retention_months'] || '12', 10) || 12;

    var ss       = getSpreadsheet();
    var cutoff   = new Date();
    cutoff.setMonth(cutoff.getMonth() - retentionMonths);
    cutoff.setHours(0, 0, 0, 0);

    var pruned = 0;

    // Memory Log (col B = Timestamp, e.g. "2025-04-01 23:00")
    var logSheet = ss.getSheetByName(TABS.MEMORY_LOG);
    if (logSheet && logSheet.getLastRow() >= 2) {
      // Once, not once per row.
      var typeCol = ensureMemoryColumns_(logSheet)['Type'] || 3;
      pruned += deleteRowsOlderThan_(logSheet, 2, cutoff, function(row) {
        // Lessons are the one type that does not age out. Everything else here is
        // a record of something that happened, and a year on it has served its
        // purpose; a lesson is a standing rule, and deleting it on its first
        // birthday would silently undo the thing it was written for.
        return String(row[typeCol - 1] || '').trim() === MEMORY_TYPE.TRIP_LESSON;
      });
    }

    // Memory Snapshot (col E = As Of, e.g. "2025-04-06"). Nothing is exempt here.
    pruned += deleteRowsOlderThan_(ss.getSheetByName(TABS.MEMORY_SNAPSHOT), 5, cutoff, null);

    if (pruned > 0) Logger.log('pruneMemoryLog_: deleted ' + pruned + ' row(s) older than ' + retentionMonths + ' months.');
    else Logger.log('pruneMemoryLog_: nothing to prune.');

  } catch (e) {
    Logger.log('pruneMemoryLog_ error (non-fatal): ' + e.message);
  }
}

// ── Weekly Trend Review ───────────────────────────────────────────────────────

/**
 * Reads the last two weekly snapshots, computes week-over-week deltas, calls
 * Claude for a short narrative, then delivers via Slack / email.
 *
 * Guards:
 *  - weekly_trend_review_enabled (default true)
 *  - Only fires on the configured snapshot day (memory_snapshot_day, default 0 = Sunday)
 *  - Requires ≥2 weeks of snapshot data
 */
function sendWeeklyTrendReview_() {
  try {
    var cfg = getConfigValues();
    if ((cfg['weekly_trend_review_enabled'] || 'true') === 'false') {
      Logger.log('sendWeeklyTrendReview_: disabled'); return;
    }
    if (!isNotifEnabled_('weekly_trend_review')) {
      Logger.log('sendWeeklyTrendReview_: notif disabled'); return;
    }
    if (typeof awayHolds_ === 'function' && awayHolds_('weekly_trend_review')) {   // Away mode (#246)
      Logger.log('sendWeeklyTrendReview_: held — away'); return;
    }

    var snapshotDay = parseInt(cfg['memory_snapshot_day'] || '0', 10);
    var today       = new Date();
    if (today.getDay() !== snapshotDay) {
      Logger.log('sendWeeklyTrendReview_: not snapshot day'); return;
    }

    var ss        = getSpreadsheet();
    var snapSheet = ss.getSheetByName(TABS.MEMORY_SNAPSHOT);
    if (!snapSheet || snapSheet.getLastRow() < 2) {
      Logger.log('sendWeeklyTrendReview_: no snapshot data yet'); return;
    }

    var snapData = snapSheet.getRange(2, 1, snapSheet.getLastRow() - 1, MEMORY_SNAPSHOT_HEADERS.length).getValues();

    // Collect sorted unique week keys
    var weeksSeen = {};
    snapData.forEach(function(r) { if (r[0]) weeksSeen[String(r[0])] = true; });
    var weeks = Object.keys(weeksSeen).sort();
    if (weeks.length < 2) {
      Logger.log('sendWeeklyTrendReview_: need ≥2 weeks of data (have ' + weeks.length + ')'); return;
    }

    var thisWeek = weeks[weeks.length - 1];
    var lastWeek = weeks[weeks.length - 2];

    // Build metric map: 'metric_who' → value
    function buildMap(weekKey) {
      var map = {};
      snapData.filter(function(r) { return String(r[0]) === weekKey; }).forEach(function(r) {
        var label = String(r[1]) + (String(r[2]) !== 'System' ? '_' + String(r[2]).toLowerCase() : '');
        map[label] = parseFloat(r[3]) || 0;
      });
      return map;
    }

    var curr = buildMap(thisWeek);
    var prev = buildMap(lastWeek);
    var allKeys = Object.keys(Object.assign({}, curr, prev)).sort();

    // Friendly label map
    var LABELS = {
      active_flags_high:             'High flags',
      active_flags_medium:           'Medium flags',
      active_flags_low:              'Low flags',
      open_tasks:                    'Open tasks',
      overdue_tasks:                 'Overdue tasks',
      active_projects:               'Active projects',
      open_goals:                    'Open goals',
      gym_sessions_this_week_ahmed:  'Gym sessions (Ahmed)',
      pto_vacation_remaining_ahmed:  'Vacation days left (Ahmed)',
      pto_vacation_remaining_victoria: 'Vacation days left (Victoria)',
      bills_unpaid:                  'Unpaid bills',
    };

    var deltaLines = [];
    allKeys.forEach(function(k) {
      var c = curr[k] !== undefined ? curr[k] : null;
      var p = prev[k] !== undefined ? prev[k] : null;
      if (c === null && p === null) return;
      var d = (c !== null && p !== null) ? (c - p) : null;
      var ds = d === null ? '(no prior)' : (d > 0 ? '+' + d : (d < 0 ? String(d) : '±0'));
      var label = LABELS[k] || k.replace(/_/g, ' ');
      deltaLines.push(label + ': ' + (c !== null ? c : '?') + ' (' + ds + ')');
    });

    // Append wellness summary line if data exists (Feature 12)
    try {
      var wellnessLine = getHealthPerformanceSummaryLine_();
      if (wellnessLine) deltaLines.push(wellnessLine);
    } catch (wErr) { Logger.log('getHealthPerformanceSummaryLine_ error (non-fatal): ' + wErr.message); }

    // What VERA quieted this week (#260), with where to undo it.
    var learnedLine = '';
    try {
      var tzL = Session.getScriptTimeZone(), learned = slLearned_(slRows_(), Utilities.formatDate(new Date(), tzL, 'yyyy-MM-dd'));
      if (learned.newThisWeek.length) learnedLine = 'VERA quieted ' + learned.newThisWeek.length + ' kind' + (learned.newThisWeek.length === 1 ? '' : 's') + ' of flag this week (' +
        learned.newThisWeek.slice(0, 3).map(function(x) { return x.label; }).join(', ') + (learned.newThisWeek.length > 3 ? ', …' : '') + '): still in Flags; undo in System › Checks › What VERA learned';
    } catch (lErr) { Logger.log('sendWeeklyTrendReview_: learned line (non-fatal) — ' + lErr.message); }

    if (deltaLines.length === 0) { Logger.log('sendWeeklyTrendReview_: no deltas to report'); return; }

    // Call Claude for a brief narrative
    var narrative = '';
    try {
      var reviewPrompt =
        'You are VERA, Ahmed\'s Chief of Staff. It is Sunday. Here are week-over-week metrics (' + lastWeek + ' → ' + thisWeek + '):\n\n' +
        deltaLines.map(function(l) { return '  ' + l; }).join('\n') + '\n\n' +
        'Write exactly 3 sentences for Ahmed\'s weekly trend digest: ' +
        '(1) What improved this week? (2) What regressed or needs attention? (3) One concrete suggestion for next week. ' +
        'Be specific, data-driven, and direct. No filler. No headers.';
      var resp = veraAiFetch_('memory_map', {
        method:  'post',
        headers: {
          'x-api-key':         '',   // the gateway (AiGateway.js) supplies the key
          'anthropic-version': '2023-06-01',
          'content-type':      'application/json',
        },
        payload:             JSON.stringify({ model: CLAUDE_MODEL, max_tokens: 200, messages: [{ role: 'user', content: reviewPrompt }] }),
        muteHttpExceptions:  true,
      });
      if (resp.getResponseCode() === 200) {
        var body = JSON.parse(resp.getContentText());
        narrative = (body.content && body.content[0] && body.content[0].text) ? body.content[0].text.trim() : '';
      }
    } catch (aiErr) {
      Logger.log('sendWeeklyTrendReview_ Claude error (non-fatal): ' + aiErr.message);
    }
    // Without AI (#260 phase 5a): what improved, what slipped, one thing for next week (BriefNoAi.js).
    if (!narrative && typeof bnTrend_ === 'function') narrative = bnTrend_(curr, prev, LABELS);

    // Build message
    var tz       = Session.getScriptTimeZone();
    var dateStr  = Utilities.formatDate(today, tz, 'MMM d');
    var header   = '*📊 Weekly Trend Review — ' + dateStr + ' (' + thisWeek + ')*';
    var bullets  = deltaLines.map(function(l) { return '• ' + l; }).join('\n');
    var message  = header + '\n\n' + bullets + (narrative ? '\n\n_' + narrative + '_' : '') + (learnedLine ? '\n\n🧠 ' + learnedLine : '');

    // Deliver
    var ch = getNotifChannel_('weekly_trend_review');
    if (ch === 'email') {
      sendVeraEmail_(CONFIG.MORNING_NUDGE_EMAIL, 'VERA: Weekly Trend Review — ' + dateStr, message, { name: 'VERA' }, 'weekly_trend_review');
      Logger.log('sendWeeklyTrendReview_: sent via email');
    } else {
      sendSlack_(ch, message);
      Logger.log('sendWeeklyTrendReview_: sent via Slack/' + ch);
    }
    try { sendSlackLog_('📊 Weekly Trend Review sent — ' + thisWeek + ' vs ' + lastWeek); } catch (e) {}

  } catch (e) {
    Logger.log('sendWeeklyTrendReview_ error (non-fatal): ' + e.message);
  }
}

// ── Context builder for chat ──────────────────────────────────────────────────

/**
 * Returns a plain-text block summarising recent memory for chat context.
 * @param {number} days - How many days back to read (default 90)
 * @returns {string}
 */
function getMemoryContext_(days) {
  try {
    var cfg = getConfigValues();
    if ((cfg['memory_log_enabled'] || 'true') === 'false') return '';

    var ss       = getSpreadsheet();
    var lookback = days || 90;
    var cutoff   = new Date();
    cutoff.setDate(cutoff.getDate() - lookback);
    cutoff.setHours(0, 0, 0, 0);

    var lines = [];

    // ── Recent events ─────────────────────────────────────────────────────────
    var logSheet = ss.getSheetByName(TABS.MEMORY_LOG);
    if (logSheet && logSheet.getLastRow() >= 2) {
      var logData = logSheet.getRange(2, 1, logSheet.getLastRow() - 1, MEMORY_LOG_HEADERS.length).getValues();
      var recentEvents = [];
      logData.forEach(function(r) {
        var ts = new Date(r[1]);
        if (isNaN(ts.getTime()) || ts < cutoff) return;
        recentEvents.push({
          ts:      r[1],
          type:    String(r[2] || ''),
          who:     String(r[3] || ''),
          title:   String(r[4] || ''),
          detail:  String(r[5] || ''),
          context: String(r[6] || ''),
        });
      });

      if (recentEvents.length) {
        lines.push('=== MEMORY LOG (last ' + lookback + ' days, ' + recentEvents.length + ' events) ===');
        recentEvents.forEach(function(ev) {
          var line = ev.ts + ' [' + ev.type + '] ' + (ev.who && ev.who !== 'System' ? ev.who + ' — ' : '') + ev.title;
          if (ev.detail) line += ' | ' + ev.detail;
          lines.push(line);
        });
      }
    }

    // ── Weekly snapshots (last 8 weeks) ───────────────────────────────────────
    var snapSheet = ss.getSheetByName(TABS.MEMORY_SNAPSHOT);
    if (snapSheet && snapSheet.getLastRow() >= 2) {
      var snapData = snapSheet.getRange(2, 1, snapSheet.getLastRow() - 1, MEMORY_SNAPSHOT_HEADERS.length).getValues();

      // Collect unique weeks, most recent 8
      var weeksSeen = {};
      snapData.forEach(function(r) { if (r[0]) weeksSeen[r[0]] = true; });
      var weeks = Object.keys(weeksSeen).sort().slice(-8);

      if (weeks.length) {
        lines.push('\n=== WEEKLY SNAPSHOTS (last ' + weeks.length + ' weeks) ===');
        weeks.forEach(function(week) {
          var weekRows = snapData.filter(function(r) { return String(r[0]) === week; });
          var summary  = weekRows.map(function(r) {
            return r[2] !== 'System' ? r[1] + '(' + r[2] + ')=' + r[3] : r[1] + '=' + r[3];
          }).join(', ');
          lines.push(week + ': ' + summary);
        });
      }
    }

    return lines.length ? lines.join('\n') : '';

  } catch (e) {
    Logger.log('getMemoryContext_ error (non-fatal): ' + e.message);
    return '';
  }
}

// ── Trip lessons ─────────────────────────────────────────────────────────────
//
// Captured at the post-trip debrief, read back when the next trip is planned.
// Without the read-back half this is just a diary: the "anything you'd skip"
// answer has been captured since the debrief was written, into the Shared
// Interests ledger, and nothing that plans a trip has ever looked at it.

/**
 * Normalises a scope string to '<scope>:<value>', both lowercased.
 * Returns null for anything unrecognised — an unparseable scope means a lesson we
 * cannot place, and silently treating it as "applies to everything" would push it
 * into every prompt forever.
 */
function parseTripLessonScope_(raw) {
  var s = String(raw || '').trim().toLowerCase();
  if (!s) return null;
  var i = s.indexOf(':');
  if (i === -1) return null;
  var scope = s.substring(0, i).trim();
  var value = s.substring(i + 1).trim();
  if (TRIP_LESSON_SCOPES.indexOf(scope) === -1) return null;
  if (scope === 'always') return { scope: 'always', value: '*' };
  if (!value) return null;
  return { scope: scope, value: value };
}

/**
 * A trip's Characteristics as a lowercased array, from either an array or the
 * comma-separated string the TripMeta cell holds.
 *
 * Blank in, empty out — which means a trip with no characteristics set matches no
 * trait scope at all. That is correct but silent, and silence here looks exactly
 * like "not a beach trip", so callers surface the blank rather than relying on it
 * reading as a decision.
 */
function tripTraitList_(raw) {
  if (!raw) return [];
  var arr = Array.isArray(raw) ? raw : String(raw).split(',');
  return arr.map(function(s) { return String(s || '').trim().toLowerCase(); })
            .filter(function(s) { return !!s; });
}

/**
 * Does one lesson apply to this trip?
 *
 * @param {string} rawScope  the stored Scope cell
 * @param {Object} trip      { destination, context, activityTypes, traits }
 *                           activityTypes is the same { beach: true, ... } map the
 *                           packing prompt builds from itinerary row types;
 *                           traits is the trip's Characteristics, as an array or a
 *                           comma-separated string.
 */
function tripLessonApplies_(rawScope, trip) {
  var parsed = parseTripLessonScope_(rawScope);
  if (!parsed) return false;
  if (parsed.scope === 'always') return true;

  var t = trip || {};
  if (parsed.scope === 'trait') {
    // Deliberately NOT falling back to activityTypes. The two mean different
    // things — "this is a beach trip" versus "a beach is on the schedule" — and
    // blurring them would re-admit the failure trait exists to fix: a trip whose
    // itinerary happens to name a beach is not the same as one that is about one.
    return tripTraitList_(t.traits).indexOf(parsed.value) !== -1;
  }
  if (parsed.scope === 'activity') {
    var types = t.activityTypes || {};
    return !!types[parsed.value];
  }

  // Destination and context are free text on both sides ('Florida' vs 'Orlando,
  // Florida'), so match either way round rather than demanding equality.
  var hay = String((parsed.scope === 'destination' ? t.destination : t.context) || '')
              .trim().toLowerCase();
  if (!hay) return false;
  return hay.indexOf(parsed.value) !== -1 || parsed.value.indexOf(hay) !== -1;
}

/**
 * Lessons that apply to a trip, optionally filtered to one or more categories.
 *
 * @param {Object} trip        { destination, context, activityTypes }
 * @param {Array}  [categories] e.g. ['Packing'] — omit for all
 * @returns {Array} [{ title, detail, category, scope, date }]
 */
function getTripLessons_(trip, categories) {
  try {
    var ss    = getSpreadsheet();
    var sheet = ss.getSheetByName(TABS.MEMORY_LOG);
    if (!sheet || sheet.getLastRow() < 2) return [];

    var col = ensureMemoryColumns_(sheet);
    var n   = sheet.getLastRow() - 1;
    var w   = Math.max.apply(null, Object.keys(col).map(function(k) { return col[k]; }));
    var rows = sheet.getRange(2, 1, n, w).getValues();

    function cell(row, name) {
      return col[name] ? String(row[col[name] - 1] || '').trim() : '';
    }

    var wanted = (categories && categories.length)
      ? categories.map(function(c) { return String(c).toLowerCase(); })
      : null;

    var out = [];
    rows.forEach(function(row) {
      if (cell(row, 'Type') !== MEMORY_TYPE.TRIP_LESSON) return;
      var title = cell(row, 'Title');
      if (!title) return;
      var category = cell(row, 'Category') || 'Other';
      if (wanted && wanted.indexOf(category.toLowerCase()) === -1) return;
      if (!tripLessonApplies_(cell(row, 'Scope'), trip)) return;
      out.push({
        title:    title,
        detail:   cell(row, 'Detail'),
        category: category,
        scope:    cell(row, 'Scope'),
        date:     cell(row, 'Timestamp').substring(0, 10),
        trip:     cell(row, 'Context'),
      });
    });
    return out;
  } catch (e) {
    Logger.log('getTripLessons_ error (non-fatal): ' + e.message);
    return [];
  }
}

/**
 * The lessons block for a generator prompt, or '' when there are none.
 *
 * Returns '' rather than a header with nothing under it: an empty section invites
 * the model to fill it, and "no lessons recorded" is noise in a prompt that is
 * already long.
 */
function tripLessonsPromptBlock_(trip, categories) {
  var lessons = getTripLessons_(trip, categories);
  if (!lessons.length) return '';
  var lines = lessons.map(function(l) {
    return '• ' + l.title + (l.detail ? ' — ' + l.detail : '') +
           (l.trip ? '  (from ' + l.trip + ')' : '');
  });
  return '=== LESSONS FROM PAST TRIPS ===\n' +
         'Ahmed recorded these after earlier trips. Treat them as requirements, not suggestions.\n' +
         lines.join('\n') + '\n';
}

/**
 * Records a lesson. Thin wrapper over appendMemoryEvent_ so callers cannot forget
 * the type, and so an unparseable scope is rejected at the door rather than
 * written and silently ignored by every reader afterwards.
 *
 * @returns {Object} { ok, scope, category, reason }
 */
function logTripLesson_(lesson, scope, category, tripLabel, detail) {
  var text = String(lesson || '').trim();
  if (!text) return { ok: false, reason: 'lesson text is required' };

  var parsed = parseTripLessonScope_(scope);
  if (!parsed) {
    return { ok: false, reason: 'scope must be one of ' +
             TRIP_LESSON_SCOPES.join(', ') + ' as "<scope>:<value>" (e.g. destination:florida)' };
  }

  var cat = String(category || '').trim();
  var match = TRIP_LESSON_CATEGORIES.filter(function(c) {
    return c.toLowerCase() === cat.toLowerCase();
  })[0];
  if (!match) match = 'Other';

  var normalisedScope = parsed.scope + ':' + parsed.value;
  appendMemoryEvent_(
    MEMORY_TYPE.TRIP_LESSON,
    'Both',
    text,
    String(detail || '').trim(),
    String(tripLabel || '').trim(),
    { scope: normalisedScope, category: match }
  );
  return { ok: true, scope: normalisedScope, category: match };
}
