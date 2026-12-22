// ============================================================
// VERA — Reminders.js
// Anticipator (rule-based hourly nudges) + Explorer (daily AI discovery)
// ============================================================
//
// DELIVERY:
//   sendNudge_() routes to Slack (#vera-notifications) if SLACK_BOT_TOKEN is set,
//   falls back to email (CONFIG.MORNING_NUDGE_EMAIL) if not.
//
// STATE:
//   Every sent reminder is logged to the 'Reminders Memory' sheet tab.
//   wasRecentlySent_(key, mins) reads this tab to enforce cooldowns,
//   preventing repeated nudges within the cooldown window.
//
// SETUP:
//   1. Run addRemindersMemoryTab() once to create the sheet tab
//      (or run setupVERA() / createSheetTabs() if starting fresh).
//   2. Run setupTriggers() to install the hourly trigger.
//   3. Optionally seed Config tab with any of these keys:
//
//   Config key              | Default | Description
//   ------------------------|---------|------------------------------
//   reminders_enabled       | true    | Master switch for Anticipator
//   explorer_enabled        | true    | Master switch for Explorer
//   explorer_interests      | (see default below) | Interests injected into Explorer prompt
//   ergonomic_interval_min  | 60      | Ergonomic break target interval
//   hydration_interval_min  | 120     | Hydration reminder interval
//   mobility_reminder_hour  | 20      | 24h hour for evening mobility nudge
// ============================================================

// ============================================================
// HOURLY TRIGGER ENTRY POINT
// ============================================================

/**
 * Called every hour by a time-based trigger (installed by setupTriggers()).
 * Evaluates all Anticipator rules and sends nudges when eligible.
 * Exits early outside active windows — guard logic lives here since
 * Apps Script everyHours() doesn't support conditional hour ranges.
 */
function hourlyCheck() {
  try { runLogStart_('hourlyCheck', arguments[0]); } catch (rlErr) {}   // RunLog.js
  // ARIA's flags (Aria.js) ride on this trigger, ahead of the reminders switch: turning
  // reminders off must not silence a Book now. It never throws.
  maybeSyncAriaFlags_(new Date());
  // A settled trip idea links to its calendar trip once the event lands (TripIdeas.js).
  try { tiLinkSettled_(); } catch (tiErr) { Logger.log('tiLinkSettled_ (non-fatal): ' + tiErr.message); }
  // The USPS scan's own trigger missed a day (MailCounter.js): run it from here instead.
  uspsCatchUp_(new Date());
  // A workout that ended at 7:30 pm gets its "Did you go?" the same evening, not after the
  // nightly run (GymTracker.js; it skips sessions already in the Gym Log).
  try { gymEveningCheck_(new Date()); } catch (gymErr) { Logger.log('gymEveningCheck_ (non-fatal): ' + gymErr.message); }
  // VERA's own decision deadlines to #vera-act-now (Notify.js, #250). Never throws.
  try { if (typeof featureResumePaused_ === 'function') featureResumePaused_(); } catch (frErr) {}   // "off until" dates that have come (#254)
  try { actNowVeraSync_(new Date()); } catch (anErr) {}
  try { actNowAgentsSync_(new Date()); } catch (anErr) {}   // HAILEY and TESS, read only (Notify.js)
  try {
    var cfg = getConfigValues();
    // System › Checks › Tests: the morning check, once a day from 6:00 (TestsPage.js). Reads only,
    // and before the reminders switch below: a switched-off hourly check is one of the things it reports.
    try { if (typeof trMorningCheck_ === 'function') trMorningCheck_(new Date()); } catch (trErr) { Logger.log('trMorningCheck_ (non-fatal): ' + trErr.message); }
    if (String(cfg['reminders_enabled'] || 'true').toLowerCase() === 'false') {
      Logger.log('hourlyCheck: reminders_enabled=false, skipping.');
      return;
    }

    var now       = new Date();
    var hour      = now.getHours();
    var day       = now.getDay(); // 0=Sun, 1-5=Mon-Fri, 6=Sat
    var isWeekday = day >= 1 && day <= 5;

    Logger.log('hourlyCheck: hour=' + hour + ', isWeekday=' + isWeekday);
    runAnticipatorRules_(now, hour, isWeekday, cfg);
    // A promise due tomorrow gets one nudge the evening before (Ahead.js, #269).
    try { if (typeof ahPromiseNudges_ === 'function') ahPromiseNudges_(now, hour); } catch (pnErr) { Logger.log('ahPromiseNudges_ (non-fatal): ' + pnErr.message); }
    // Tomorrow's doctor visits: prep and brief at 7 PM to whoever the visit is for (ApptBrief.js, #288).
    try { if (typeof abEvening_ === 'function') abEvening_(now, hour); } catch (abErr) { Logger.log('abEvening_ (non-fatal): ' + abErr.message); }

    // Weekend Planner — Wednesday ~8am by default; day and hour are settings (Feature Flags, #254)
    if (day === schedWeekday_('weekend_planner_day', 3, cfg) && hour === schedHour_('weekend_planner_hour', 8, cfg)) {
      try {
        runWeekendPlanner_();
      } catch (wpErr) {
        Logger.log('runWeekendPlanner_ error (non-fatal): ' + wpErr.message);
        veraLog_('runWeekendPlanner', 'Planning', 'Failed', '', 0, wpErr.message);
      }
    }

  } catch (e) {
    Logger.log('hourlyCheck error: ' + e.message + '\n' + e.stack);
    try { sendSlackLog_('❌ *hourlyCheck* [Reminders] — Failed — ' + e.message); } catch (se) {}
  } finally {
    // In finally, not at the end of the try: this function returns early when
    // reminders_enabled is false, and a disabled feature is still a trigger that
    // fired. Recording only on the long path would report working code as dead.
    try { recordHeartbeat_('hourlyCheck'); } catch (hbErr) {}
    // A second, independent place the watchdog runs from. If the nightly run is
    // the thing that died, it cannot be the thing that notices.
    //
    // RECORDED FIRST, AND THAT ORDER IS LOAD-BEARING. This is why hourlyCheck passes
    // no exclusion while morningNudge must: its own heartbeat is already fresh by the
    // time it asks, so it cannot report itself as dead. morningNudge cannot copy the
    // trick — its heartbeat lives in a finally so that a TERMINATED run leaves none,
    // which is the only reason a six-minute kill is detectable at all.
    //
    // Swapping these two lines would quietly bring the self-report back here.
    try { runWatchdog_(); } catch (wdErr) { Logger.log('hourlyCheck: watchdog error — ' + wdErr.message); }
    try { flushSystemLog_(); } catch (flErr) {}
  }
}

// ============================================================
// ANTICIPATOR — Rule engine
// ============================================================

/**
 * Evaluates all Anticipator rules in sequence.
 * Each rule is self-contained — errors in one don't block the others.
 */
function runAnticipatorRules_(now, hour, isWeekday, cfg) {
  var rules = [
    // Movement (Notify.js, #250) replaces the desk break, water break and free-calendar-block
    // nudges: one rule, at set times on workdays, capped. Those three no longer run.
    function() { checkMovement_(now, cfg); },
    function() { checkEveningMobility_(now, hour, cfg); },
    // Issue #24 — Active Intelligence Anticipators
    function() { checkBillsDue_(now, hour, cfg); },
    function() { checkTripPackingReminder_(now, hour, cfg); },
    function() { checkGoalCheckin_(now, hour, cfg); },
    function() { checkHomeServiceDue_(now, hour, cfg); },
    // Feature 12 — Morning wellness check-in
    function() { checkMorningWellnessCheckin_(now, hour, cfg); },
  ];

  rules.forEach(function(rule) {
    try {
      rule();
    } catch (e) {
      Logger.log('Anticipator rule error: ' + e.message);
    }
  });
}

// The desk break, water break and free-calendar-block rules were replaced by one movement
// rule (checkMovement_, Notify.js, #250). findNextFreeWindow_ stays: the morning email uses it.

/**
 * Scans today's timed events and finds the next contiguous free window
 * of at least minMinutes starting from now (rounded up to the next hour).
 *
 * @param {Date}   now        - Current time
 * @param {Array}  events     - Today's timed events (daysUntil === 0, not all-day)
 * @param {number} minMinutes - Minimum free window size in minutes
 * @returns {Date|null} Start of the free window, or null if none found before 6pm
 */
function findNextFreeWindow_(now, events, minMinutes) {
  // Sort events by start time
  var sorted = events.slice().sort(function(a, b) {
    return new Date(a.start) - new Date(b.start);
  });

  // Start cursor at the next full hour
  var cursor = new Date(now);
  cursor.setMinutes(0, 0, 0);
  cursor.setHours(cursor.getHours() + 1);

  // End of work day
  var endOfDay = new Date(now);
  endOfDay.setHours(18, 0, 0, 0);

  for (var i = 0; i <= sorted.length; i++) {
    var nextEventStart = i < sorted.length ? new Date(sorted[i].start) : endOfDay;

    if (cursor >= endOfDay) break;

    var gapMinutes = (nextEventStart - cursor) / 60000;
    if (gapMinutes >= minMinutes) {
      return cursor; // Free window found
    }

    // Advance cursor past this event's end time
    if (i < sorted.length) {
      var evEnd = new Date(sorted[i].end);
      if (evEnd > cursor) cursor = evEnd;
    }
  }

  return null;
}

// ---- Rule: Evening mobility nudge -----------------------------------------

/**
 * Fires once at a configured hour (default 8pm) to ask if Ahmed got
 * movement in today. Keyed by date so it fires at most once per day.
 */
function checkEveningMobility_(now, hour, cfg) {
  // evening_checkin_time (20:00), to the minute (#250); the 15-minute check-in tick and the
  // hourly run both ask, and it goes once a day.
  var tz      = Session.getScriptTimeZone();
  var minute  = parseInt(Utilities.formatDate(now, tz, 'H'), 10) * 60 + parseInt(Utilities.formatDate(now, tz, 'm'), 10);
  if (!checkinDue_(minute, checkinAt_('evening', cfg, false))) return;

  var dateStr = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
  var ruleKey = 'mobility_' + dateStr;

  if (wasRecentlySent_(ruleKey, 1440)) return; // Once per day

  if (notifDelivery_('gym_checkin') === 'off') {
    Logger.log('checkEveningMobility_: skipped — gym_checkin off');
    return;
  }
  if (typeof awayHolds_ === 'function' && awayHolds_('gym_checkin')) {   // Away mode (#246)
    Logger.log('checkEveningMobility_: held — away');
    return;
  }
  var dayOff = typeof mvDayOff_ === 'function' ? mvDayOff_(dateStr, 'Ahmed') : '';   // Movement.js: trips, PTO, holidays go quiet
  if (dayOff) {
    Logger.log('checkEveningMobility_: skipped — day off (' + dayOff + ')');
    markSent_(ruleKey, 'skipped: day off');
    return;
  }
  try { notifBump_('checkin'); } catch (e) {}

  // Evening check-in goes to #vera-chat (bidirectional) with Yes/No buttons when Slack is configured
  if (isSlackConfigured_()) {
    sendEveningCheckinSlack_(typeof eveningContext_ === 'function' ? eveningContext_(now) : null);
    markSent_(ruleKey, 'evening_checkin');
    Logger.log('sendNudge_ [Slack chat]: ' + ruleKey);
  } else {
    sendNudge_(
      ruleKey,
      'Evening mobility check',
      '🧘 Evening check-in: did you get your mobility or movement session in today?\n\n' +
      'Even 10 minutes of stretching counts. Make it happen before the night winds down!',
      'evening_mobility'
    );
  }
}

// ---- Rule: Morning wellness check-in (Feature 12) -------------------------

/**
 * Fires once each morning at morning_checkin_time (06:30 on workdays) or
 * morning_checkin_weekend_time (08:30), to the minute (#250), and sends the rating
 * message to #vera-chat. Keyed by date so it fires at most once per day.
 *
 * Sleep: Google Fit is gone (its API is being retired, #250). Until a watch can be read,
 * the check-in asks for last night's sleep with one tap (≤5 h · 6 · 7 · 8 · 9 h+).
 */
function checkMorningWellnessCheckin_(now, hour, cfg) {
  if (String(cfg['wellness_log_enabled'] || 'true').toLowerCase() === 'false') return;

  var tz      = Session.getScriptTimeZone();
  var minute  = parseInt(Utilities.formatDate(now, tz, 'H'), 10) * 60 + parseInt(Utilities.formatDate(now, tz, 'm'), 10);
  var weekend = now.getDay() === 0 || now.getDay() === 6;
  if (!checkinDue_(minute, checkinAt_('morning', cfg, weekend))) return;
  if (notifDelivery_('morning_checkin') === 'off') return;

  var dateStr = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
  var ruleKey = 'wellness_' + dateStr;

  if (wasRecentlySent_(ruleKey, 1440)) return; // Once per day
  if (typeof awayHolds_ === 'function' && awayHolds_('morning_checkin')) return;   // Away mode (#246)

  var sleepHours = null;   // asked for with one tap in the message (Wellness.js)
  var steps = null;
  try { notifBump_('checkin'); } catch (e) {}

  if (isSlackConfigured_()) {
    sendMorningWellnessSlack_(sleepHours, steps);
    markSent_(ruleKey, 'morning_wellness_checkin');
    if (typeof rlNoteCheckinSent_ === 'function') rlNoteCheckinSent_(now, weekend);   // when you answer, for a better time (Learning.js)
    Logger.log('checkMorningWellnessCheckin_: sent for ' + dateStr);
  }
}

// ---- Rule: Bills due soon (Issue #24) -------------------------------------

/**
 * Fires once daily in the morning window when an unpaid bill is due within 5 days.
 * Checks signal suppression before sending — if the user has consistently ignored
 * bill reminders, the pattern will be suppressed.
 */
function checkBillsDue_(now, hour, cfg) {
  if (hour < 8 || hour > 9) return; // Morning window only (8–9am)

  var tz        = Session.getScriptTimeZone();
  var dateStr   = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
  var today     = new Date(now); today.setHours(0, 0, 0, 0);
  var dayOfMonth = today.getDate();

  var ss    = getSpreadsheet();
  var currMonth    = Utilities.formatDate(now, tz, 'yyyy-MM');
  // The tracker and Bill Schedule (BillSchedule.js); the old Bills sheet only when the tracker can't be read.
  var data = (typeof bsBillRows_ === 'function' && bsBillRows_(currMonth));
  if (!data) {
    var sheet = ss.getSheetByName(TABS.BILLS);
    if (!sheet || sheet.getLastRow() < 2) return;
    data = sheet.getRange(2, 1, sheet.getLastRow() - 1, BILL_HEADERS.length).getValues();
  }
  var suppressed   = [];
  try { suppressed = getSuppressedKeyPatterns_(); } catch(e) {}

  data.forEach(function(row) {
    var billName = String(row[0] || '').trim();
    if (!billName) return;
    // Income is not a bill — nudging about a paycheck as though it were due is noise.
    if (isIncomeBillRow_(row[8])) return;

    var dueDay   = row[2] !== '' ? Number(row[2]) : null;
    var amount   = row[1] !== '' ? Number(row[1]) : null;
    var paidVal  = String(row[6] || '').trim();
    var paid     = paidVal === currMonth;
    // How often it's due (BillSchedule.js): not due this month → no nudge; every 2 weeks → the next date.
    if (typeof bsRowDue_ === 'function') {
      var rd = bsRowDue_(row, currMonth, dayOfMonth);
      if (!rd.due) return;
      dueDay = rd.day; paid = rd.paid;
    }

    if (paid || dueDay === null) return;

    var daysUntilDue = dueDay - dayOfMonth;
    if (daysUntilDue < 0) daysUntilDue += new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
    if (daysUntilDue > 5) return;

    // Build rule key and check suppression
    var ruleKey = 'bill_due_' + billName.toLowerCase().replace(/[^a-z0-9]+/g, '_') + '_' + dateStr;
    var pattern = 'bill_due_' + billName.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    if (suppressed.indexOf(pattern) !== -1) {
      Logger.log('checkBillsDue_: suppressed — ' + pattern);
      return;
    }
    if (wasRecentlySent_(ruleKey, 1440)) return; // Once per day per bill

    var money  = fmtMoney_(amount);
    var amtStr = money ? ' (' + money + ')' : '';
    var dayStr = daysUntilDue === 0 ? 'DUE TODAY' : 'due in ' + daysUntilDue + ' day' + (daysUntilDue === 1 ? '' : 's');

    var dueIso = Utilities.formatDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() + daysUntilDue), Session.getScriptTimeZone(), 'yyyy-MM-dd');
    sendNudge_(
      ruleKey,
      'Bill reminder: ' + billName,
      '💰 Bill reminder: ' + billName + amtStr + ' is ' + dayStr + '.\n\nMark it paid in VERA once done.',
      'bill_due',
      dueIso   // while away, it comes through only if due before you're back (#246)
    );
  });
}

// ---- Rule: Trip packing reminder (Issue #24) --------------------------------

/**
 * Fires once daily if an upcoming trip within 7 days has an empty packing list.
 * Suppression-aware.
 */
function checkTripPackingReminder_(now, hour, cfg) {
  if (hour < 8 || hour > 9) return; // Morning window only

  var tz      = Session.getScriptTimeZone();
  var today   = new Date(now); today.setHours(0, 0, 0, 0);
  var dateStr = Utilities.formatDate(now, tz, 'yyyy-MM-dd');

  var suppressed = [];
  try { suppressed = getSuppressedKeyPatterns_(); } catch(e) {}

  var travelTrips = [];
  try {
    var travelCfg = readPTOConfig_();
    travelTrips   = getUpcomingTravel_(travelCfg);
  } catch(e) {
    Logger.log('checkTripPackingReminder_: could not read trips — ' + e.message);
    return;
  }

  var ss        = getSpreadsheet();
  var packSheet = ss.getSheetByName(TABS.PACKING_ITEMS);

  travelTrips.forEach(function(trip) {
    var daysAway = trip.daysAway !== undefined ? trip.daysAway
      : (trip.startDate ? Math.round((new Date(trip.startDate) - today) / 86400000) : null);

    if (daysAway === null || daysAway > 7 || daysAway < 0) return;

    var tripKey = trip.startDate + '|' + trip.label;
    var pattern = 'packing_not_started';
    if (suppressed.indexOf(pattern) !== -1) return;

    // Count packing items for this trip
    var packCount = 0;
    if (packSheet && packSheet.getLastRow() >= 2) {
      var packData = packSheet.getRange(2, 1, packSheet.getLastRow() - 1, PACKING_ITEM_HEADERS.length).getValues();
      packData.forEach(function(r) { if (tripRowIs_(r[1], r[PACKING_ITEM_HEADERS.length - 1], tripKey)) packCount++; });
    }

    if (packCount > 0) return; // Already has items

    var ruleKey = 'trip_packing_' + tripKey.replace(/[^a-z0-9]/gi, '_').toLowerCase() + '_' + dateStr;
    if (wasRecentlySent_(ruleKey, 1440)) return;

    sendNudge_(
      ruleKey,
      trip.label + ' — packing list empty',
      '🧳 Your ' + trip.label + ' trip is in ' + daysAway + ' day' + (daysAway === 1 ? '' : 's') + '.\n\n' +
      'Packing list isn\'t started yet! Open VERA chat and say "generate packing list for ' + trip.label + '" to get started.',
      'packing_reminder'
    );
  });
}

// ---- Rule: Goal check-in (Issue #24) ----------------------------------------

/**
 * Fires once weekly on Monday morning for any goal in 'Doing' status
 * that was created in a prior month (potentially stalling).
 * Suppression-aware.
 */
function checkGoalCheckin_(now, hour, cfg) {
  var day = now.getDay(); // 0=Sun, 1=Mon
  // Mondays at 8 by default; its own day and hour now (Feature Flags › Goal check-in, #254),
  // falling back to the weekend planner's hour it used to share.
  if (day !== schedWeekday_('goal_checkin_day', 1, cfg)) return;
  if (hour !== schedHour_('goal_checkin_hour', schedHour_('weekend_planner_hour', 8, cfg), cfg)) return;

  var tz      = Session.getScriptTimeZone();
  var dateStr = Utilities.formatDate(now, tz, 'yyyy-MM-dd');

  var suppressed = [];
  try { suppressed = getSuppressedKeyPatterns_(); } catch(e) {}

  if (suppressed.indexOf('goal_stall') !== -1) return;

  // Skip during active trips — goal-stalling nags are tone-deaf on vacation
  try { if (isInVacationMode_()) { Logger.log('checkGoalCheckin_: vacation mode active, skipping'); return; } } catch(e) {}

  var currentYear  = now.getFullYear();
  var currentMonth = now.getMonth(); // 0-indexed

  var goals = [];
  try { goals = getGoals_(); } catch(e) {
    Logger.log('checkGoalCheckin_: could not read goals — ' + e.message);
    return;
  }

  var stalledGoals = goals.filter(function(g) {
    if (g.year !== currentYear) return false;
    if (g.status !== 'Doing' && g.status !== 'In Progress') return false;

    // Extract creation month from ID (format GOAL-YYYYMMDD-NN)
    var idMatch = g.id.match(/GOAL-(\d{4})(\d{2})\d{2}/);
    if (!idMatch) return true; // Unknown creation date — flag conservatively
    var goalYear  = parseInt(idMatch[1], 10);
    var goalMonth = parseInt(idMatch[2], 10) - 1; // 0-indexed
    return (goalYear === currentYear && goalMonth < currentMonth) || (goalYear < currentYear);
  });

  if (stalledGoals.length === 0) return;

  var ruleKey = 'goal_checkin_' + dateStr;
  if (wasRecentlySent_(ruleKey, 10080)) return; // Once per week (7 days * 1440 min)

  var goalList = stalledGoals.slice(0, 3).map(function(g) {
    return '• ' + g.title + (g.category ? ' [' + g.category + ']' : '');
  }).join('\n');

  sendNudge_(
    ruleKey,
    'Goal check-in: ' + stalledGoals.length + ' goal(s) stalling',
    '🎯 Goal check-in!\n\n' +
    'These goal' + (stalledGoals.length === 1 ? '' : 's') + ' have been in progress for a while:\n\n' +
    goalList + '\n\n' +
    'Make any moves this week? Open VERA chat to update progress or add tasks.',
    'goal_checkin'
  );
}

// ---- Rule: Home service due (Issue #24) -------------------------------------

/**
 * Fires once daily in the morning window when a home item service is overdue
 * or due within 7 days.
 * Suppression-aware.
 */
function checkHomeServiceDue_(now, hour, cfg) {
  if (hour < 8 || hour > 9) return; // Morning window only

  var tz      = Session.getScriptTimeZone();
  var today   = new Date(now); today.setHours(0, 0, 0, 0);
  var dateStr = Utilities.formatDate(now, tz, 'yyyy-MM-dd');

  var suppressed = [];
  try { suppressed = getSuppressedKeyPatterns_(); } catch(e) {}

  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.HOME_ITEMS);
  if (!sheet || sheet.getLastRow() < 2) return;

  var data = sheet.getRange(2, 1, sheet.getLastRow() - 1, HOME_ITEM_HEADERS.length).getValues();

  data.forEach(function(row) {
    var itemName = String(row[0] || '').trim();
    if (!itemName) return;

    var serviceDays = null;
    if (row[5]) {
      try { serviceDays = Math.round((new Date(row[5]) - today) / 86400000); } catch(e2) {}
    }

    if (serviceDays === null) return;
    if (serviceDays > 7) return; // Not due soon enough

    var pattern = 'home_service_' + itemName.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    if (suppressed.indexOf(pattern) !== -1) return;
    if (suppressed.indexOf('home_service') !== -1) return;

    var ruleKey  = pattern + '_' + dateStr;
    if (wasRecentlySent_(ruleKey, 1440)) return;

    var statusStr;
    if (serviceDays < 0) {
      statusStr = '⚠ service is ' + Math.abs(serviceDays) + ' day' + (Math.abs(serviceDays) === 1 ? '' : 's') + ' OVERDUE';
    } else if (serviceDays === 0) {
      statusStr = 'service is DUE TODAY';
    } else {
      statusStr = 'service due in ' + serviceDays + ' day' + (serviceDays === 1 ? '' : 's');
    }

    sendNudge_(
      ruleKey,
      'Home maintenance: ' + itemName,
      '🔧 Home maintenance reminder: ' + itemName + ' — ' + statusStr + '.\n\n' +
      'Open VERA chat and say "record service for ' + itemName + '" once done.',
      'home_service'
    );
  });
}

// ============================================================
// EXPLORER — Daily AI discovery
// ============================================================

/**
 * Calls Claude with a "discovery mode" prompt and sends the result via sendNudge_.
 * Called from nightlyRun() as Step 0c.
 * Non-fatal — errors are logged but do not interrupt the nightly pipeline.
 */
function runExplorer_() {
  var cfg = getConfigValues();
  if (String(cfg['explorer_enabled'] || 'true').toLowerCase() === 'false') {
    Logger.log('runExplorer_: explorer_enabled=false, skipping.');
    return;
  }

  var tz      = Session.getScriptTimeZone();
  var dateStr = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var ruleKey = 'explorer_' + dateStr;

  if (wasRecentlySent_(ruleKey, 1440)) {
    Logger.log('runExplorer_: already sent today, skipping.');
    return;
  }

  var goals     = getGoals_();
  var tasks     = getOpenTasks();
  // Cached: this is context for a Claude prompt, and it is the fourth step in one
  // nightly run to scan the same window. See getUpcomingEventsCached_ (Calendar.js).
  var events    = getUpcomingEventsCached_();
  var summaries = getSummaries();
  var interests = cfg['explorer_interests'] ||
    'specialty coffee, Egyptian culture, boutique fitness, local events, home improvement';
  var ledger    = getSharedInterestLedger_().slice(0, 20); // top 20 active entries

  var travelCtx       = getTravelContextForPlanner_();
  var explorerHistory = readExplorerHistory_();

  var prompt    = buildExplorerPrompt_(goals, tasks, events, summaries, interests, ledger, travelCtx, explorerHistory);
  var discovery = callClaudeExplorer_(prompt);

  if (!discovery) {
    Logger.log('runExplorer_: no content returned from Claude, skipping send.');
    return;
  }

  sendNudge_(ruleKey, 'Daily Discovery', discovery, 'daily_discovery');
  Logger.log('runExplorer_: discovery sent (' + discovery.length + ' chars).');
  writeExplorerHistory_(discovery);
}

/**
 * Builds the Claude prompt for the Explorer mode.
 * Injects goals, tasks, calendar, summaries, interests, Shared Interest Ledger,
 * travel context, bucket list inspiration, and anti-recycle history.
 *
 * @param {Array}  goals           - From getGoals_()
 * @param {Array}  tasks           - From getOpenTasks()
 * @param {Array}  events          - From getUpcomingEvents()
 * @param {Array}  summaries       - From getSummaries()
 * @param {string} interests       - Config string of general interests
 * @param {Array}  ledger          - From getSharedInterestLedger_() (top 20 active entries)
 * @param {Object} travelCtx       - From getTravelContextForPlanner_() (optional)
 * @param {Array}  explorerHistory - From readExplorerHistory_() (optional)
 */
function buildExplorerPrompt_(goals, tasks, events, summaries, interests, ledger, travelCtx, explorerHistory) {
  var tz    = Session.getScriptTimeZone();
  var today = Utilities.formatDate(new Date(), tz, 'EEEE, MMMM d, yyyy');

  var goalLines = goals.length === 0
    ? '  (none)'
    : goals.slice(0, 10).map(function(g) {
        return '  - [' + g.status + '] ' + g.title + (g.category ? ' (' + g.category + ')' : '');
      }).join('\n');

  var taskLines = tasks.length === 0
    ? '  (none)'
    : tasks.slice(0, 10).map(function(t) {
        return '  - ' + t.task + (t.isOverdue ? ' [OVERDUE]' : '');
      }).join('\n');

  var eventLines = events.length === 0
    ? '  (none in next 7 days)'
    : events.slice(0, 10).map(function(e) {
        return '  - ' + e.title + ' (in ' + e.daysUntil + 'd)';
      }).join('\n');

  var summaryLines = summaries.length === 0
    ? '  (none)'
    : summaries.slice(0, 8).map(function(s) {
        return '  [' + s.source + '] ' + s.metric + ': ' + s.value;
      }).join('\n');

  var ledger_   = ledger || [];
  var ledgerLines = ledger_.length === 0
    ? '  (none logged yet)'
    : ledger_.map(function(i) {
        return '  - ' + i.person + ' wants/likes: ' + i.interest +
               ' (' + i.category + ', logged ' + i.date + ')';
      }).join('\n');

  // ---- Travel context block ---------------------------------------------------
  var tCtx = travelCtx || {};
  var travelLines = ['=== TRAVEL CONTEXT ==='];
  if (tCtx.currentTrip) {
    var ct = tCtx.currentTrip;
    var endParts = String(ct.endDate || '').split('-');
    var endDateObj = new Date(parseInt(endParts[0], 10), parseInt(endParts[1], 10) - 1, parseInt(endParts[2], 10));
    var endDateFmt = Utilities.formatDate(endDateObj, tz, 'MMM d');
    travelLines.push('Ahmed is currently traveling: ' + ct.label + ' (through ' + endDateFmt + ').');
    travelLines.push('Tailor ALL discoveries to this destination — local experiences, nearby attractions, things to do on the trip. Do NOT suggest home errands or Austin-based activities.');
    if (tCtx.currentTripOnBucketList) {
      travelLines.push('★ This destination is on Ahmed\'s bucket list — lean into once-in-a-trip discoveries.');
    }
  } else {
    travelLines.push('Ahmed is home. Suggestions may include local events, drivable day trips, or home-based discoveries.');
  }
  if (tCtx.upcomingTrips && tCtx.upcomingTrips.length > 0) {
    tCtx.upcomingTrips.forEach(function(t) {
      travelLines.push('Upcoming trip: ' + t.label + ' in ' + t.daysAway + ' day(s) — pre-trip discoveries (things to book, research, or prepare) are welcome.');
    });
  }
  var travelBlock = travelLines.join('\n');

  // ---- Bucket list inspiration block -----------------------------------------
  var bucketBlock = '';
  var bList = tCtx.bucketList || [];
  if (bList.length > 0 && !tCtx.currentTrip) {
    var bLines = [
      '=== DREAM DESTINATIONS (use as flavor — do not force) ===',
      'Unvisited destinations on Ahmed\'s bucket list. A discovery that\'s culturally adjacent counts (e.g. Japanese cooking class if Japan is listed). Do not contrive connections.',
    ];
    bList.forEach(function(b) {
      var starCount = Math.min(5, Math.max(1, Number(b['Stars']) || 1));
      var stars = '';
      for (var s = 0; s < starCount; s++) stars += '★';
      var line = stars + ' ' + b['City'] + ', ' + b['Country'];
      if (b['Target Year']) line += ' (target ' + b['Target Year'] + ')';
      if (b['Dream Trip']) line += ' — ' + b['Dream Trip'];
      bLines.push(line);
    });
    bucketBlock = bLines.join('\n');
  }

  // ---- Anti-recycle history block --------------------------------------------
  var historyBlock = '';
  var history = explorerHistory || [];
  if (history.length > 0) {
    var hLines = ['=== RECENT DISCOVERIES — DO NOT REPEAT ==='];
    history.forEach(function(h) {
      hLines.push(h.date + ': ' + h.text);
    });
    historyBlock = hLines.join('\n');
  }

  // ---- Assemble --------------------------------------------------------------
  var parts = [
    'You are VERA in "discovery mode". Today is ' + today + '.\n',
    'Ahmed\'s yearly goals:\n' + goalLines,
    '\nOpen tasks (top 10):\n' + taskLines,
    '\nUpcoming calendar (next 7 days):\n' + eventLines,
    '\nLife context (summaries):\n' + summaryLines,
    '\nAhmed\'s general interests: ' + interests,
    '\nShared Interest Ledger (specific things Ahmed and Victoria have mentioned wanting or liking):\n' + ledgerLines,
    '\n' + travelBlock,
  ];
  if (bucketBlock) parts.push('\n' + bucketBlock);
  if (historyBlock) parts.push('\n' + historyBlock);
  parts.push(
    '\nWhen surfacing discoveries, cross-reference the Shared Interest Ledger. ' +
    'If you find a match between a discovery and a logged interest, call it out naturally — ' +
    'e.g. "Victoria mentioned wanting to visit Round Rock — there\'s a farmers market there this weekend." ' +
    'Personalised connections are far more valuable than generic suggestions.\n' +
    '\nSurface 2-3 non-obvious, forward-looking observations or suggestions that:\n' +
    '- Connect dots across goals, tasks, and calendar in ways Ahmed might not immediately notice\n' +
    '- Are specific and actionable (not generic advice like "get enough sleep")\n' +
    '- Are opportunistic and forward-looking — save urgency for Flags\n' +
    '- When traveling, are rooted in the current destination\n' +
    '\nIMPORTANT — language rules:\n' +
    '- This message is generated at night for Ahmed to read tomorrow morning. Do NOT assume he is currently doing any activity.\n' +
    '- Calendar events listed as "in 0d" are scheduled for today but have NOT necessarily started. Never say "you\'re on the cruise", "you\'re stepping onto", or presuppose he is already mid-activity.\n' +
    '- Use only forward-looking language: "you have", "coming up", "today you\'re scheduled for", "this week". Never "you\'re currently".\n' +
    '- Only connect data points that are explicitly in the data above. Do not invent facts or assume details not present.\n' +
    '\nFormat as a short, warm message. Max 200 words. ' +
    'Start with exactly "🔍 Daily Discovery" on its own line. No markdown headers or code fences.'
  );
  return parts.join('');
}

/**
 * Calls the Claude API in single-turn mode for the Explorer prompt.
 * Returns the response text, or null on failure.
 *
 * @param {string} prompt - The Explorer prompt
 * @returns {string|null}
 */
function callClaudeExplorer_(prompt) {
  var apiKey = getApiKey();
  var requestBody = {
    model:      CLAUDE_MODEL,
    max_tokens: 512,
    messages:   [{ role: 'user', content: prompt }],
  };

  var fetchOptions = {
    method:             'post',
    contentType:        'application/json',
    headers: {
      'x-api-key':         apiKey,
      'anthropic-version': '2023-06-01',
    },
    payload:            JSON.stringify(requestBody),
    muteHttpExceptions: true,
  };

  var response = veraAiFetch_('explorer', fetchOptions);
  if (response.getResponseCode() !== 200) {
    Logger.log('callClaudeExplorer_ HTTP ' + response.getResponseCode() + ': ' +
               response.getContentText().substring(0, 200));
    return null;
  }

  var json = JSON.parse(response.getContentText());
  if (!json.content || !json.content[0] || !json.content[0].text) return null;

  return json.content[0].text.trim();
}

/**
 * Reads the last 7 explorer discovery entries from Script Properties.
 * Returns [] on any error (non-fatal).
 *
 * @returns {Array} [{ date, text }]
 */
function readExplorerHistory_() {
  try {
    var raw = veraStoreGet_('EXPLORER_HISTORY');   // the hidden VERA State tab (Settings.js)
    if (!raw) return [];
    var parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 7) : [];
  } catch (e) {
    Logger.log('readExplorerHistory_: error: ' + e.message);
    return [];
  }
}

/**
 * Prepends the current discovery to EXPLORER_HISTORY, keeping only the last 7 entries.
 * Called only after successful delivery.
 *
 * @param {string} discoveryText
 */
function writeExplorerHistory_(discoveryText) {
  try {
    var dateLabel = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'MMM d');
    var existing  = readExplorerHistory_();
    var entry     = { date: dateLabel, text: String(discoveryText || '').substring(0, 200) };
    var updated   = [entry].concat(existing).slice(0, 7);
    veraStoreSet_('EXPLORER_HISTORY', JSON.stringify(updated));
    Logger.log('writeExplorerHistory_: saved ' + updated.length + ' entries');
  } catch (e) {
    Logger.log('writeExplorerHistory_: error: ' + e.message);
  }
}

// ============================================================
// DELIVERY — Slack (#vera-notifications) or email fallback
// ============================================================

/**
 * Sends a nudge message via Slack (#vera-notifications) if configured,
 * or plain-text email fallback (CONFIG.MORNING_NUDGE_EMAIL).
 * Always records the send to the Reminders Memory tab via markSent_().
 *
 * @param {string} ruleKey   - Unique key for this reminder (used for dedup)
 * @param {string} subject  - Email subject line (also used as log label)
 * @param {string} message  - Message body
 * @param {string} [notifKey] - NOTIF_REGISTRY key for channel routing (Issue #188)
 */
function sendNudge_(ruleKey, subject, message, notifKey, due, blocks) {
  // One gate for every push (Notify.js, #250): off, held for the morning email (its home,
  // quiet hours, or past the daily cap), or held while away (Away.js, #246). Remembered
  // either way, so a held nudge isn't asked about again every hour.
  if (notifKey && typeof notifGate_ === 'function') {
    if (!notifGate_(notifKey, subject + ': ' + String(message || '').split('\n').filter(String).slice(0, 2).join(' '), due)) {
      Logger.log('sendNudge_ [not pushed \u2014 ' + notifKey + ']: ' + ruleKey);
      markSent_(ruleKey, 'held: ' + subject);
      return;
    }
  } else if (notifKey) {   // the gate isn't loaded (a test, or a partial copy): on/off and Away, as before
    if (!isNotifEnabled_(notifKey)) { Logger.log('sendNudge_ [skipped \u2014 disabled]: ' + ruleKey); return; }
    if (typeof awayHolds_ === 'function' && awayHolds_(notifKey, due)) { Logger.log('sendNudge_ [held \u2014 away]: ' + ruleKey); return; }
  }
  var ch = notifKey ? getNotifChannel_(notifKey) : (isSlackConfigured_() ? 'vera-notifications' : 'email');
  var channel, delivered;
  if (ch === 'email') {
    sendVeraEmail_(CONFIG.MORNING_NUDGE_EMAIL, 'VERA: ' + subject, message, { name: 'VERA' }, notifKey || 'reminder');
    Logger.log('sendNudge_ [Email]: ' + ruleKey);
    channel = 'email';
    delivered = true;   // MailApp.sendEmail throws on failure rather than failing silently
  } else {
    delivered = sendSlack_(ch, message, blocks);   // blocks: buttons, when the message has them (Slack only)
    Logger.log('sendNudge_ [Slack/' + ch + ']: ' + ruleKey + (delivered ? '' : ' \u2014 FAILED'));
    channel = ch;
  }
  markSent_(ruleKey, message);
  // Only a failure is logged (#250): the nightly summary counts what went out instead of
  // a "Reminder sent" line per nudge. It used to log "sent" unconditionally, which is how
  // the getSlackChannelId_ prefix bug went unnoticed for three weeks, so a failure stays loud.
  if (!delivered) {
    try { sendSlackLog_('\u26a0\ufe0f Reminder FAILED to send \u2014 ' + subject + ' [' + channel + '] \u2014 channel did not resolve or Slack rejected it'); } catch (e) {}
  }
}

// ============================================================
// MEMORY — Reminders Memory sheet tab
// ============================================================

/**
 * Returns the Reminders Memory sheet.
 * Auto-creates the tab with headers if it somehow doesn't exist yet.
 *
 * @returns {Sheet}
 */
function getRemindersMemorySheet_() {
  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.REMINDERS_MEMORY);
  if (!sheet) {
    // Shouldn't happen after setup, but handle gracefully
    sheet = ss.insertSheet(TABS.REMINDERS_MEMORY);
    var headerRange = sheet.getRange(1, 1, 1, 3);
    headerRange.setValues([['Rule Key', 'Sent At', 'Message']]);
    headerRange.setFontWeight('bold').setBackground('#1a1a2e').setFontColor('#ffffff');
    sheet.setFrozenRows(1);
    Logger.log('getRemindersMemorySheet_: auto-created missing tab.');
  }
  return sheet;
}

/**
 * Returns true if the given ruleKey was sent within the last cooldownMinutes.
 * Scans the Reminders Memory tab from the bottom (most recent first).
 *
 * @param {string} ruleKey         - The rule identifier to look up
 * @param {number} cooldownMinutes - Number of minutes to consider "recently sent"
 * @returns {boolean}
 */
function wasRecentlySent_(ruleKey, cooldownMinutes) {
  var sheet = getRemindersMemorySheet_();
  if (sheet.getLastRow() < 2) return false;

  var numRows = sheet.getLastRow() - 1;
  var data    = sheet.getRange(2, 1, numRows, 2).getValues(); // Rule Key + Sent At
  var now     = new Date();

  // Scan from bottom (most recent) for efficiency
  for (var i = data.length - 1; i >= 0; i--) {
    if (String(data[i][0]).trim() === ruleKey) {
      var sentAt = new Date(data[i][1]);
      if (isNaN(sentAt.getTime())) continue;
      var elapsedMinutes = (now - sentAt) / 60000;
      return elapsedMinutes < cooldownMinutes;
    }
  }
  return false; // Never sent
}

/**
 * Appends a row to the Reminders Memory tab recording that this rule was triggered.
 * Called by sendNudge_() after successful delivery.
 *
 * @param {string} ruleKey - The rule identifier
 * @param {string} message - The message that was sent (first 100 chars stored)
 */
function markSent_(ruleKey, message) {
  var sheet   = getRemindersMemorySheet_();
  var preview = String(message || '').substring(0, 100);
  sheet.appendRow([ruleKey, new Date().toISOString(), preview]);
}

// ============================================================
// MANUAL TEST HELPERS — run from Apps Script editor
// ============================================================

/**
 * Manually trigger hourlyCheck() to test rules without waiting for the trigger.
 * Check the Execution Log for rule output and your email/Telegram for messages.
 */
function testHourlyCheck() {
  Logger.log('=== testHourlyCheck ===');
  hourlyCheck();
  Logger.log('=== Done ===');
}

/**
 * Manually trigger the Explorer to test the daily discovery bulletin.
 * Clears today's explorer entry from Reminders Memory first to force a send.
 */
function testExplorer() {
  Logger.log('=== testExplorer ===');
  // Clear today's explorer entry so it sends even if already sent today
  var tz      = Session.getScriptTimeZone();
  var dateStr = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var ruleKey = 'explorer_' + dateStr;
  clearReminderEntry_(ruleKey);
  runExplorer_();
  Logger.log('=== Done ===');
}

/**
 * Removes all rows from the Reminders Memory tab (reset state for testing).
 * Keeps the header row.
 */
function clearRemindersMemory() {
  var sheet = getRemindersMemorySheet_();
  if (sheet.getLastRow() > 1) {
    sheet.deleteRows(2, sheet.getLastRow() - 1);
  }
  Logger.log('Reminders Memory cleared.');
}

/**
 * Removes the most recent row for a given ruleKey from Reminders Memory.
 * Useful for testing individual rules without clearing everything.
 *
 * @param {string} ruleKey
 */
function clearReminderEntry_(ruleKey) {
  var sheet = getRemindersMemorySheet_();
  if (sheet.getLastRow() < 2) return;

  var numRows = sheet.getLastRow() - 1;
  var data    = sheet.getRange(2, 1, numRows, 1).getValues();

  for (var i = data.length - 1; i >= 0; i--) {
    if (String(data[i][0]).trim() === ruleKey) {
      sheet.deleteRow(i + 2); // +2 because data starts at row 2
      Logger.log('clearReminderEntry_: removed entry for ' + ruleKey);
      return;
    }
  }
  Logger.log('clearReminderEntry_: no entry found for ' + ruleKey);
}
