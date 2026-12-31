// ============================================================
// VERA — WeekendPlanner.js
// Proactive Weekend Planner — Issue #20
//
// Fires every Monday ~8am via hourlyCheck() guard in Reminders.js.
// Delivers a "Weekend Decision Memo" with three archetypes:
//   THE EXTENSION  — goal-anchored activity
//   THE CONTRAST   — rest/recharge (weighted if high intensity)
//   THE PROTOTYPE  — new experience not in Interest Ledger
//
// DELIVERY:
//   1. Slack (#vera-notifications) or email — Monday morning
//   2. All-day Google Calendar event on the upcoming Saturday
//
// SETUP:
//   Run addWeekendPlannerConfig() once to seed Config tab defaults.
//   No new triggers, tabs, or OAuth scopes required.
//
// CONFIG KEYS (Config tab):
//   weekend_planner_enabled       — true/false master switch (default true)
//   weekend_planner_lookahead_days — days to scan for clear windows (default 21)
//   weekend_planner_hour          — 24h hour to fire on Monday (default 8)
//   weekend_planner_home_city     — base city for weather, local events and driving-radius framing. No default: blank means nothing geocodes.
//   weekend_planner_narrative_calendars — comma-separated calendar names allowed
//     to shape the memo's prose/events list (default: your own default calendar and
//     AE&VV - Our Joint Chaos). Other calendars are still used for scheduling
//     awareness (capacity/intensity, window detection) but never described in the memo.
// ============================================================

// ============================================================
// MAIN ORCHESTRATOR
// ============================================================

/**
 * Restricts events to calendars whose content should shape the memo's
 * narrative — the user's own calendar(s) and the shared household one — as
 * opposed to every calendar VERA can see for scheduling awareness. A
 * "conference trip" or similar from an unrelated calendar (extended family,
 * work calendars other than the user's own) must never be woven into the
 * memo's prose as if it's the user's business; those calendars stay visible
 * to capacity/intensity classification and window detection, just not to
 * what Claude writes about.
 *
 * Config-driven via weekend_planner_narrative_calendars (comma-separated
 * calendar names, case-insensitive exact match against event.calendarName).
 * Fails open (returns the unfiltered list) if the config value is somehow
 * empty — an empty memo is worse than an over-broad one.
 *
 * @param {Array}  events  From getUpcomingEvents() — every calendar
 * @param {Object} cfg     From getConfigValues()
 * @returns {Array} events whose calendarName is in the allowed list
 */
function filterToNarrativeCalendars_(events, cfg) {
  var raw = String(
    (cfg && cfg['weekend_planner_narrative_calendars']) ||
    veraMeCalNames_().concat(['Ahmed ElEraky', 'AE&VV - Our Joint Chaos']).join(',')   // your default calendar, by the name it has now (Calendar.js)
  );
  var allowed = raw.split(',')
    .map(function(s) { return s.trim().toLowerCase(); })
    .filter(function(s) { return s; });
  if (allowed.length === 0) return events;

  return events.filter(function(ev) {
    return allowed.indexOf(String(ev.calendarName || '').toLowerCase()) !== -1;
  });
}

/**
 * Runs the Weekend Planner. Called from hourlyCheck() in Reminders.js
 * when day===3 (WEDNESDAY) && hour===weekend_planner_hour (default 8).
 *
 * Wednesday is not arbitrary: OpenWeather's free forecast reaches ~5 days, so a
 * Wednesday run covers both Saturday and Sunday. A Monday run would put Sunday
 * outside the window and silently lose half the weather.
 *
 * Generates a Weekend Decision Memo via Claude and delivers it via:
 *   - Telegram push / email (sendNudge_)
 *   - All-day Google Calendar event on the upcoming Saturday
 */
function runWeekendPlanner_(opts) {
  var _wpStart = Date.now();
  // dryRun exercises the SAME path the scheduled send takes — gathering,
  // prompt, Claude, assembly — and suppresses only the side effects. A separate
  // "build the memo" function would be easier to write and worth nothing: it
  // would drift from the code that actually runs on a Wednesday.
  var dryRun = !!(opts && opts.dryRun);
  // test (System › Checks › Tests): the same path again, but the memo is emailed to you as
  // "TEST · …". Like a dry run it writes nothing — no calendar event, no planner history, no
  // cooldown entry — and it goes even while the memo is switched off, so you can see it.
  var isTest = !!(opts && opts.test);
  if (isTest) dryRun = true;
  try {
  Logger.log('runWeekendPlanner_: starting' + (dryRun ? ' (DRY RUN — nothing will be sent)' : ''));

  var cfg = getConfigValues();

  // Master switch
  if (!isTest && String(cfg['weekend_planner_enabled'] || 'true').toLowerCase() === 'false') {
    Logger.log('runWeekendPlanner_: disabled (weekend_planner_enabled=false)');
    veraLog_('runWeekendPlanner', 'Planning', 'Skipped', 'weekend_planner_enabled=false', Date.now() - _wpStart);
    return;
  }

  // Weekly cooldown — ~6.25 days (9000 min) prevents double-send.
  // A dry run ignores it: being able to look at this week's memo again is the
  // entire reason the dry run exists.
  if (!dryRun && wasRecentlySent_('weekend_planner', 9000)) {
    Logger.log('runWeekendPlanner_: already sent recently, skipping');
    veraLog_('runWeekendPlanner', 'Planning', 'Skipped', 'Already sent recently (cooldown)', Date.now() - _wpStart);
    return;
  }

  var today          = new Date();
  var lookAheadDays  = parseInt(cfg['weekend_planner_lookahead_days'] || '21', 10);

  Logger.log('runWeekendPlanner_: lookAheadDays=' + lookAheadDays);

  // ---- Gather data -----------------------------------------------------------
  var ptoCfg    = readPTOConfig_();
  var gapCals   = getGapCalendars_(ptoCfg);
  var windows   = getWeekendWindows_(gapCals, today, lookAheadDays);

  // events is intentionally kept broad — every calendar VERA can see — because
  // computeIntensitySignal_() below is a scheduling-awareness use (how full is
  // the week), not a narrative one. narrativeEvents is the narrower set that
  // actually gets described in the memo's prose and events list; see
  // filterToNarrativeCalendars_ for why the split exists.
  var events          = getUpcomingEvents(21);
  var narrativeEvents = filterToNarrativeCalendars_(events, cfg);
  var tasks     = getOpenTasks();
  var activeFlags = readActiveFlagsForPlanner_();
  var intensity = computeIntensitySignal_(activeFlags, tasks, events);
  var goals     = getGoals_();
  var ledger    = getSharedInterestLedger_().slice(0, 15);

  var ptoResult = getPTOEvents_(ptoCfg);
  var ptoStats  = computePTOStats_(ptoResult, ptoCfg, today);

  var travelCtx   = getTravelContextForPlanner_();

  // Away on Wednesday and still away on that same trip all weekend: no memo, one log line (Dec 24).
  // Home by Friday, or back on Saturday or Sunday, still gets one; so does a trip that starts later.
  // Only Ahmed's trips count: the memo is his.
  if (!isTest) {
    var wpTz0 = Session.getScriptTimeZone(), wpSat0 = computeNextSaturday_(today);
    var stillAway = wpAwayAllWeekend_((travelCtx && travelCtx.allTrips) || [], Utilities.formatDate(today, wpTz0, 'yyyy-MM-dd'),
      Utilities.formatDate(wpSat0, wpTz0, 'yyyy-MM-dd'), Utilities.formatDate(new Date(wpSat0.getTime() + 86400000), wpTz0, 'yyyy-MM-dd'), wpAhmedOnTrip_);
    if (stillAway) {
      var why = 'Away through the weekend (' + (stillAway.label || 'trip') + ', back ' + stillAway.endDate + '), so no weekend memo this week';
      Logger.log('runWeekendPlanner_: ' + why + (dryRun ? ' (dry run)' : ''));
      veraLog_('runWeekendPlanner', 'Planning', 'Skipped', why, Date.now() - _wpStart);
      return;
    }
  }
  var planHistory = readPlannerHistory_();

  Logger.log('runWeekendPlanner_: windows=' + windows.length +
             ', events=' + events.length + ' (narrative-scoped: ' + narrativeEvents.length + ')' +
             ', tasks=' + tasks.length +
             ', flags=' + activeFlags.length +
             ', intensity=' + intensity.level);

  // ---- Where will he actually be? -------------------------------------------
  // Everything below depends on this. Weather and the event search used to take
  // the home city unconditionally, so a weekend spent in Tampa still came back
  // with Virginia weather and Virginia events.
  var homeCity = String(cfg['weekend_planner_home_city'] || '').trim();
  if (!homeCity) {
    Logger.log('runWeekendPlanner_: WARNING — weekend_planner_home_city is blank in Config. ' +
               'Nothing can be geocoded, so there will be no weather and no local events.');
  }
  var wpSat    = computeNextSaturday_(today);
  var wpSun    = new Date(wpSat.getTime() + 86400000);

  var itinRowsForPlan = [];
  try {
    var itinSheet = getSpreadsheet().getSheetByName(TABS.ITINERARY);
    if (itinSheet && itinSheet.getLastRow() >= 2) {
      itinRowsForPlan = itinSheet
        .getRange(2, 1, itinSheet.getLastRow() - 1, ITINERARY_HEADERS.length).getValues();
    }
  } catch (itErr) {
    Logger.log('runWeekendPlanner_: itinerary read failed — ' + itErr.message);
  }

  var wpApiKey = PropertiesService.getScriptProperties().getProperty('WEATHER_API_KEY');
  var locationPlan = getWeekendLocationPlan_(travelCtx, itinRowsForPlan, wpSat, wpSun,
                                             homeCity, wpApiKey);
  Logger.log('runWeekendPlanner_: locationPlan — ' +
             (describeWeekendLocation_(locationPlan) || 'home all weekend') +
             (locationPlan.unknownDestination ? ' — destination unknown, weather falls back to home' : '') +
             (locationPlan.homeUnknown ? ' — home city "' + homeCity + '" did not geocode' : ''));

  // ---- Fetch contextual sections (weather, events, continuity) ---------------
  var weatherData          = getWeekendWeather_(locationPlan);
  // Raw, unfiltered web-search candidates — Claude curates these into the
  // render-ready list below (claudeResult.localEvents), it does not go
  // straight to the memo/email/calendar event.
  //
  // An away weekend with no resolvable destination searches NOTHING: suggesting
  // things near home for a weekend spent elsewhere is the reported bug, and a
  // guessed city would only replace it with a different wrong answer.
  var eventCity            = eventSearchCityFor_(locationPlan, homeCity);
  var localEventCandidates = eventCity ? searchLocalEvents_(eventCity, today) : [];
  Logger.log('runWeekendPlanner_: event search city = ' + (eventCity || '(none — away, destination unknown)'));
  var carryNote            = getCarryForwardNote_();
  // On your radar: the next 3 weeks, nothing already past (#279).
  var radarDates           = getRadarDatesForWeekendMemo_(21).filter(function(r) { return r.daysAway >= 0; });

  // The weekend's trip, from its own details (#280): what it's for and how full it is.
  var wpTrip = null, wpPurpose = null;
  try {
    var wpTz = Session.getScriptTimeZone();
    wpTrip = weekendTripFor_(travelCtx.allTrips, Utilities.formatDate(wpSat, wpTz, 'yyyy-MM-dd')) ||
             weekendTripFor_(travelCtx.allTrips, Utilities.formatDate(wpSun, wpTz, 'yyyy-MM-dd'));
    if (wpTrip && !wpTrip.isExtendedFamily && typeof tripDetails_ === 'function') {
      wpPurpose = tripDetails_(wpTrip.startDate + '|' + wpTrip.label);
      wpPurpose.label = wpTrip.label;
      if (!wpPurpose.context && !wpPurpose.notes && wpPurpose.pace === 'open') wpPurpose = null;   // nothing known: the trip details flag asks
    }
  } catch (tpErr) { Logger.log('runWeekendPlanner_: trip details (non-fatal) — ' + tpErr.message); }

  Logger.log('runWeekendPlanner_: weatherData=' +
             (weatherData
                ? 'ok (sat ' + ((weatherData.sat && weatherData.sat.basis) || 'none') +
                  ', sun ' + ((weatherData.sun && weatherData.sun.basis) || 'none') + ')'
                : 'null — reason logged above') +
             ', localEventCandidates=' + localEventCandidates.length +
             ', carryNote=' + (carryNote ? 'yes' : 'none') +
             ', radarDates=' + radarDates.length);
  localEventCandidates.forEach(function(c, i) {
    Logger.log('runWeekendPlanner_: raw candidate ' + (i + 1) + ' — "' + c.title + '" — ' +
               c.snippet.substring(0, 120));
  });

  // ---- Build prompt + call Claude -------------------------------------------
  var weekendCal      = getWeekendCalendarEvents_();
  var weekendCapacity = classifyWeekend_(weekendCal, travelCtx, locationPlan);

  if (weekendCapacity.type === 'house_guests') {
    var stayDetail = getHouseGuestStayDetail_();
    if (stayDetail) {
      weekendCapacity.houseGuestDetail = 'Week ' + stayDetail.weekNumber + ' of ' + stayDetail.totalWeeks;
      weekendCapacity.note += ' (' + weekendCapacity.houseGuestDetail + ')';
    }
  }

  Logger.log('runWeekendPlanner_: weekendCapacity.type=' + weekendCapacity.type +
             ', eventCount=' + weekendCapacity.eventCount +
             (weekendCapacity.houseGuestDetail ? ', houseGuestDetail=' + weekendCapacity.houseGuestDetail : ''));

  // ---- The open-time memo (Dec 30) -------------------------------------------
  // Open time first: each free window with its weather and 1–3 ideas, one line for what's on,
  // and Don't miss (Tasks due within a week, ★ favorites' birthdays within 10 days).
  var wotTz = Session.getScriptTimeZone();
  var wotSatIso = Utilities.formatDate(wpSat, wotTz, 'yyyy-MM-dd'), wotSunIso = Utilities.formatDate(wpSun, wotTz, 'yyyy-MM-dd');
  var wotDaysList = wotDays_(locationPlan, (travelCtx && travelCtx.allTrips) || [], wotSatIso, wotSunIso);
  // VERA's own events (✦: workouts, office days) are neither plans nor a reason a window isn't open (Dec 31).
  var wotWeekendEvents = narrativeEvents.filter(function(e) { var d = String(e.start || '').slice(0, 10); return (d === wotSatIso || d === wotSunIso) && !/^\s*✦/.test(String(e.title || '')); });
  var wotOpen = wotWindows_(wotWeekendEvents, wotDaysList);

  var prompt = buildWeekendPlannerPrompt_({
    windows:          windows,
    events:           narrativeEvents,
    tasks:            tasks,
    intensity:        intensity,
    goals:            goals,
    ledger:           ledger,
    ptoStats:         ptoStats,
    today:            today,
    travelCtx:        travelCtx,
    planHistory:      planHistory,
    weekendCal:       weekendCal,
    weekendCapacity:  weekendCapacity,
    weatherData:      weatherData,
    locationPlan:     locationPlan,
    localEvents:      localEventCandidates,
    carryNote:        null,
    tripPurpose:      wpPurpose,
    openWindows:      wotOpen,
    weekendWishes:    (function() { try { return lfWeekendWishLines_(); } catch (e) { return []; } })(),   // Life.js
  });

  // No windows: nothing to ask the AI. AI off or failing: the windows still go, with their weather.
  var claudeResult = wotOpen.length ? wotCallAi_(prompt) : { windows: [], activities: [], tripQuestions: [] };
  if (!claudeResult) {
    Logger.log('runWeekendPlanner_: no ideas came back from the AI; the memo goes with its open time and weather only');
    claudeResult = { windows: [], activities: [], tripQuestions: [] };
  }

  var wotFavNames = [];
  try { var wotBook = webGetAddressBook_(); wotFavNames = wotFavNames_(abFavorites_(), (wotBook && wotBook.people) || []); }
  catch (fvErr) { Logger.log('runWeekendPlanner_: favorites (non-fatal) — ' + fvErr.message); }
  var wotDates = [];
  try { wotDates = getRadarDatesForWeekendMemo_(10).map(function(r) { return { person: r.person, label: r.label, daysAway: r.daysAway, iso: Utilities.formatDate(r.date, wotTz, 'yyyy-MM-dd') }; }); }
  catch (rdErr) { Logger.log('runWeekendPlanner_: dates (non-fatal) — ' + rdErr.message); }
  // The Career OS Sunday session, when it's due (#308): a Don't miss line on Sunday.
  var wotExtra = [];
  try { if (typeof cosMemoLineFor_ === 'function') { var wotCareer = cosMemoLineFor_(wotSunIso); if (wotCareer) wotExtra.push({ days: Math.round((wpSun - new Date(today.getFullYear(), today.getMonth(), today.getDate())) / 86400000), icon: '🧭', text: String(wotCareer).replace(/^Career:\s*/, 'Career: ').replace(/\.$/, ''), action: 'Sunday' }); } }
  catch (coErr) { Logger.log('runWeekendPlanner_: career line (non-fatal) — ' + coErr.message); }   // CareerOs.js (#308)
  var wotM = wotMemo_({ weatherData: weatherData, days: wotDaysList, events: wotWeekendEvents, rawEvents: localEventCandidates, aiResult: claudeResult,
    tasks: tasks, dates: wotDates, favNames: wotFavNames, extraMiss: wotExtra, todayIso: Utilities.formatDate(today, wotTz, 'yyyy-MM-dd'), homeCity: homeCity, tz: wotTz,
    sunset: (weatherData && weatherData.sunset) || '', datesLabel: Utilities.formatDate(wpSat, wotTz, 'EEE MMM d') + ' – ' + Utilities.formatDate(wpSun, wotTz, 'EEE MMM d'),
    dow: function(iso) { return Utilities.formatDate(new Date(iso + 'T12:00:00'), wotTz, 'EEE'); } });

  // Anti-repeat record (not on a dry run: it would make next week avoid ideas never sent).
  if (!dryRun) writePlannerHistory_(wotM.text, wotM.activities);

  // What the ideas needed to know about the trip and its notes don't say: asked on the trip's flag (#280).
  if (!dryRun && wpTrip && (claudeResult.tripQuestions || []).length && typeof tdAskTrip_ === 'function') {
    try { tdAskTrip_(wpTrip.startDate + '|' + wpTrip.label, wkTripQuestions_(claudeResult.tripQuestions).map(function(q) { return { id: wkQuestionId_(q), q: q }; })); }
    catch (tqErr) { Logger.log('runWeekendPlanner_: trip questions (non-fatal) — ' + tqErr.message); }
  }

  var memoSubject = wotM.subject, description = wotM.text;
  var saturday = (windows.length > 0 && windows[0].weekendStart) ? parseDateStr_(windows[0].weekendStart) : computeNextSaturday_(today);

  // ---- Test: the email only, to you, marked TEST ------------------------------
  if (isTest) {
    var testSubject = 'TEST \u00B7 ' + memoSubject;
    sendVeraEmail_(CONFIG.MORNING_NUDGE_EMAIL, testSubject, description, { name: 'VERA', htmlBody: wotM.html }, 'test_weekend_memo');
    veraLog_('runWeekendPlanner', 'Planning', 'Test', 'Test memo emailed to you (' + wotM.windows.length + ' open window(s), ' + wotM.activities.length + ' idea(s)), nothing else written', Date.now() - _wpStart);
    opts.result = { ok: true, subject: testSubject, windows: windows.length };
    return;
  }

  // ---- Dry run: show the work, deliver nothing -------------------------------
  if (dryRun) {
    Logger.log('===== DRY RUN — PROMPT SENT TO CLAUDE =====\n' + prompt);
    Logger.log('===== DRY RUN — ASSEMBLED MEMO =====\n' + description);
    Logger.log('===== DRY RUN — NOT SENT =====');
    Logger.log('  no calendar event on ' + Utilities.formatDate(saturday, wotTz, 'yyyy-MM-dd'));
    Logger.log('  no email to ' + CONFIG.MORNING_NUDGE_EMAIL);
    Logger.log('  no Slack ping, no cooldown entry, no planner history');
    veraLog_('runWeekendPlanner', 'Planning', 'Dry run', wotM.windows.length + ' open window(s), ' + wotM.activities.length + ' idea(s), nothing delivered', Date.now() - _wpStart);
    return;
  }

  // ---- Deliver ---------------------------------------------------------------
  var calendarLink = createWeekendMemoEvent_(saturday, description);
  Logger.log('runWeekendPlanner_: calendar event created on ' + Utilities.formatDate(saturday, wotTz, 'yyyy-MM-dd') + (calendarLink ? '' : ' (no link returned)'));
  // By email only (#250): Where = Off stops it.
  if (typeof notifGate_ !== 'function' || notifGate_('weekend_memo', 'Weekend memo')) {
    sendVeraEmail_(CONFIG.MORNING_NUDGE_EMAIL, memoSubject, description, { name: 'VERA', htmlBody: wotM.html }, 'weekend_memo');
    Logger.log('runWeekendPlanner_: open-time memo emailed (' + wotM.windows.length + ' window(s), ' + wotM.activities.length + ' idea(s), ' + wotM.miss.length + ' don’t-miss)');
  }

  // Bypassing sendNudge_ for this dual-channel delivery, so record the
  // cooldown/history entry directly — same dedup contract as before.
  markSent_('weekend_planner', description);

  veraLog_('runWeekendPlanner', 'Planning', 'Success',
    wotM.windows.length + ' open window(s), ' + wotM.activities.length + ' idea(s), ' + wotM.miss.length + ' don’t-miss',
    Date.now() - _wpStart);
  } catch (err) {
    Logger.log('runWeekendPlanner_ FATAL: ' + err.message + '\n' + (err.stack || ''));
    veraLog_('runWeekendPlanner', 'Planning', 'Failed', '', Date.now() - _wpStart, err.message);
    if (isTest) opts.result = { ok: false, error: err.message };
  }
}

// ============================================================
// WINDOW DETECTION
// ============================================================

/**
 * Finds clear workday windows in the next lookAheadDays days,
 * then filters to only those that touch or wrap a weekend.
 *
 * @param {Array}  gapCalendars - from getGapCalendars_()
 * @param {Date}   today
 * @param {number} lookAheadDays
 * @returns {Array} enriched window objects
 */
function getWeekendWindows_(gapCalendars, today, lookAheadDays) {
  var rawWindows = findClearWindows_(gapCalendars, today, lookAheadDays, 1);
  var windows = filterWeekendWindows_(rawWindows);
  // Breaks accepted in PTO Planner › Next year are windows too (#248).
  if (typeof ptsPlanWindows_ === 'function') { try { windows = ptsMergeWindows_(windows, ptsPlanWindows_(today, lookAheadDays)); } catch (e) { Logger.log('weekend windows: the PTO plan couldn’t be read'); } }
  return windows;
}

/**
 * Filters raw workday windows to only those touching a Friday or Monday,
 * then enriches each with bridgeType, weekendStart, weekendEnd, and totalCalDays.
 *
 * findClearWindows_() counts workday runs — a Mon–Wed window has no weekend value.
 * We only keep windows that:
 *   - Contain a Friday  → bridgeType: 'friday-bridge'  (extends into Sat/Sun ahead)
 *   - Contain a Monday  → bridgeType: 'monday-bridge'  (extends from Sat/Sun behind)
 *   - Contain both Fri + Mon → bridgeType: 'full-wrap' (entire weekend bridged)
 *
 * @param {Array} rawWindows - [{ startDate, endDate, workdays }] (dates as 'yyyy-MM-dd' strings)
 * @returns {Array} enriched objects, or [] if no windows qualify
 */
function filterWeekendWindows_(rawWindows) {
  if (!rawWindows || rawWindows.length === 0) return [];

  var tz = Session.getScriptTimeZone();
  var result = [];

  for (var i = 0; i < rawWindows.length; i++) {
    var w = rawWindows[i];
    var startDate = parseDateStr_(w.startDate);
    var endDate   = parseDateStr_(w.endDate);

    var hasFriday = false;
    var hasMonday = false;
    var fridayDate = null;
    var mondayDate = null;

    // Walk every day in the window (start→end inclusive) to find Fri/Mon
    var d = new Date(startDate.getTime());
    while (d <= endDate) {
      var dow = d.getDay();
      if (dow === 5) { hasFriday = true; fridayDate = new Date(d.getTime()); }
      if (dow === 1) { hasMonday = true; mondayDate = new Date(d.getTime()); }
      d.setDate(d.getDate() + 1);
    }

    if (!hasFriday && !hasMonday) continue; // skip — no weekend bridge

    var bridgeType;
    var weekendStart;
    var weekendEnd;

    if (hasFriday && hasMonday) {
      bridgeType = 'full-wrap';
      // Weekend is the Sat+Sun between the Friday and Monday
      weekendStart = new Date(fridayDate.getTime());
      weekendStart.setDate(weekendStart.getDate() + 1); // Saturday after Friday
      weekendEnd = new Date(mondayDate.getTime());
      weekendEnd.setDate(weekendEnd.getDate() - 1);     // Sunday before Monday
    } else if (hasFriday) {
      bridgeType = 'friday-bridge';
      weekendStart = new Date(fridayDate.getTime());
      weekendStart.setDate(weekendStart.getDate() + 1); // Saturday after Friday
      weekendEnd = new Date(weekendStart.getTime());
      weekendEnd.setDate(weekendEnd.getDate() + 1);     // Sunday
    } else {
      bridgeType = 'monday-bridge';
      weekendEnd = new Date(mondayDate.getTime());
      weekendEnd.setDate(weekendEnd.getDate() - 1);     // Sunday before Monday
      weekendStart = new Date(weekendEnd.getTime());
      weekendStart.setDate(weekendStart.getDate() - 1); // Saturday
    }

    // Total calendar days from window start through weekend end (or window end, whichever later)
    var span = Math.max(endDate.getTime(), weekendEnd.getTime());
    var totalCalDays = Math.round((span - startDate.getTime()) / (24 * 60 * 60 * 1000)) + 1;

    result.push({
      startDate:    Utilities.formatDate(startDate, tz, 'yyyy-MM-dd'),
      endDate:      Utilities.formatDate(endDate, tz, 'yyyy-MM-dd'),
      workdays:     w.workdays,
      bridgeType:   bridgeType,
      weekendStart: Utilities.formatDate(weekendStart, tz, 'yyyy-MM-dd'),
      weekendEnd:   Utilities.formatDate(weekendEnd, tz, 'yyyy-MM-dd'),
      totalCalDays: totalCalDays,
    });
  }

  return result;
}

// ============================================================
// INTENSITY SIGNAL
// ============================================================

/**
 * Infers how intense the current work period is, using what VERA already knows.
 * No new data sources.
 *
 * Thresholds for HIGH:
 *   - Active unresolved flags ≥ 4
 *   - Overdue tasks ≥ 2
 *   - Meetings in next 5 days (non-all-day) ≥ 8
 *
 * level = 'high'   if 2+ thresholds breached
 * level = 'medium' if 1 threshold breached
 * level = 'low'    otherwise
 *
 * @param {Array} activeFlags - from readActiveFlagsForPlanner_()
 * @param {Array} tasks       - from getOpenTasks()
 * @param {Array} events      - from getUpcomingEvents()
 * @returns {{ level, activeFlagCount, overdueTaskCount, meetingCount }}
 */
function computeIntensitySignal_(activeFlags, tasks, events) {
  var activeFlagCount = (activeFlags || []).length;

  // Overdue tasks: due date is set and in the past, status is not done
  var now = new Date();
  var overdueTaskCount = (tasks || []).filter(function(t) {
    var status = String(t.status || '').toLowerCase();
    if (status === 'done' || status === 'complete' || status === 'completed') return false;
    if (!t.dueDate) return false;
    var due = new Date(t.dueDate);
    return !isNaN(due.getTime()) && due < now;
  }).length;

  // Meetings in next 5 days: timed (non-all-day) events
  var fiveDaysOut = new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000);
  var meetingCount = (events || []).filter(function(ev) {
    if (ev.allDay) return false;
    var start = new Date(ev.start);
    return !isNaN(start.getTime()) && start >= now && start <= fiveDaysOut;
  }).length;

  var thresholdsBreach = 0;
  if (activeFlagCount >= 4)  thresholdsBreach++;
  if (overdueTaskCount >= 2) thresholdsBreach++;
  if (meetingCount >= 8)     thresholdsBreach++;

  var level = thresholdsBreach >= 2 ? 'high' : thresholdsBreach === 1 ? 'medium' : 'low';

  Logger.log('computeIntensitySignal_: flags=' + activeFlagCount +
             ', overdue=' + overdueTaskCount +
             ', meetings=' + meetingCount +
             ', breaches=' + thresholdsBreach +
             ', level=' + level);

  return {
    level:           level,
    activeFlagCount: activeFlagCount,
    overdueTaskCount: overdueTaskCount,
    meetingCount:    meetingCount,
  };
}

// ============================================================
// PROMPT BUILDER
// ============================================================

/**
 * Builds the Claude prompt for the Weekend Decision Memo.
 *
 * @param {Object} ctx - { windows, events, tasks, intensity, goals, ledger, ptoStats, isTelegram, today }
 * @returns {string}
 */
function buildWeekendPlannerPrompt_(ctx) {
  var tz = Session.getScriptTimeZone();

  var todayStr = Utilities.formatDate(ctx.today, tz, 'EEEE, MMM d, yyyy');

  // Hoisted from "Block A: Travel context" below — the ledger section needs it
  // first. Referencing tCtx before this line used to crash every single run
  // (var hoisting gives you the declaration but not the assignment), which is
  // why the memo never generated: "Cannot read properties of undefined
  // (reading 'currentTrip')".
  var tCtx = ctx.travelCtx || {};

  // ---- Windows section -------------------------------------------------------
  var windowsSection;
  if (ctx.windows.length === 0) {
    windowsSection = 'No clear windows found in the next ' +
      (ctx.ptoStats && ctx.ptoStats.config ? '21' : '21') +
      ' days. Base suggestions on the nearest natural weekend.';
  } else {
    windowsSection = ctx.windows.map(function(w) {
      return '- ' + w.bridgeType + ': ' + w.startDate + ' → ' + w.endDate +
        ', ' + w.workdays + ' clear workday(s), ' + w.totalCalDays + ' total calendar days' +
        (w.weekendStart ? ' (weekend: ' + w.weekendStart + '–' + w.weekendEnd + ')' : '');
    }).join('\n');
  }

  // ---- Intensity section -----------------------------------------------------
  var intensitySection =
    'Level: ' + ctx.intensity.level.toUpperCase() + '\n' +
    'Active flags: ' + ctx.intensity.activeFlagCount +
    ' | Overdue tasks: ' + ctx.intensity.overdueTaskCount +
    ' | Upcoming meetings (5 days): ' + ctx.intensity.meetingCount;
  if (ctx.intensity.level === 'high') {
    intensitySection += '\n⚠️ High intensity week — the outing suggestion should lean toward rest and low-effort, not more activity.';
  }

  // ---- Ledger section --------------------------------------------------------
  var capForLedger    = ctx.weekendCapacity || { type: 'open' };
  var isAwayWeekend   = capForLedger.type === 'traveling' || capForLedger.type === 'pre_major_trip';
  var ledgerEntries   = Array.isArray(ctx.ledger) ? ctx.ledger : [];
  var ledgerSection   = ledgerEntries.length === 0
    ? 'No interests logged yet.'
    : ledgerEntries.map(function(i) {
        return '- ' + i.person + ': ' + i.interest + ' [' + i.category + ', logged ' + i.date + ']';
      }).join('\n');

  // Instruction header appended to the ledger so Claude knows the filtering rules
  var ledgerContextNote;
  if (capForLedger.type === 'traveling') {
    ledgerContextNote =
      '\nUSAGE RULE (traveling): Only reference interests that are directly achievable at ' +
      (tCtx.currentTrip ? tCtx.currentTrip.label : 'the current destination') +
      '. Skip any interest tied to a different location, language, home project, or business goal. ' +
      '"Learn French" is only relevant if the destination is France or a French-speaking region. ' +
      '"eBay store" is not relevant on vacation anywhere. Apply this logic to every item.';
  } else if (capForLedger.type === 'pre_major_trip') {
    ledgerContextNote =
      '\nUSAGE RULE (pre-departure): Avoid referencing business goals, learning programs, or anything requiring multi-session commitment. ' +
      'Only light, local interests are relevant this weekend.';
  } else if (capForLedger.type === 'house_guests') {
    ledgerContextNote =
      '\nUSAGE RULE (house guests): Prefer interests that work in a social setting or that guests can share. ' +
      'Skip solo learning interests, business goals, or anything that requires Ahmed to be alone.';
  } else {
    ledgerContextNote =
      '\nUSAGE RULE: Reference interests that are genuinely achievable this weekend. ' +
      'Language-learning interests are only relevant if there is a connection to the activity being suggested — ' +
      'do not surface "learn French" unless the suggestion directly involves French language, cuisine, or culture. ' +
      'Business and development interests are only relevant if the task paragraph is included.';
  }
  ledgerSection += ledgerContextNote;

  // ---- Goals section ---------------------------------------------------------
  var activeGoals = (ctx.goals || [])
    .filter(function(g) {
      var s = String(g.status || '').toLowerCase();
      return s !== 'done' && s !== 'archived' && s !== 'complete';
    })
    .slice(0, 8);
  var goalsSection = activeGoals.length === 0
    ? 'No active goals found.'
    : activeGoals.map(function(g) {
        return '- [' + g.status + '] ' + g.title + (g.category ? ' (' + g.category + ')' : '');
      }).join('\n');

  // ---- Calendar section ------------------------------------------------------
  var eventsSection = (ctx.events || []).slice(0, 15).map(function(ev) {
    return '- ' + ev.title + ' on ' + ev.date +
      (ev.daysUntil !== undefined ? ' (in ' + ev.daysUntil + ' days)' : '') +
      (ev.allDay ? ' [all-day]' : '');
  }).join('\n') || 'No upcoming events.';

  // ---- Tasks section ---------------------------------------------------------
  var openTasks = (ctx.tasks || [])
    .filter(function(t) {
      var s = String(t.status || '').toLowerCase();
      return s !== 'done' && s !== 'complete' && s !== 'completed';
    })
    .slice(0, 5);
  var tasksSection = openTasks.length === 0
    ? 'No open tasks.'
    : openTasks.map(function(t) {
        return '- ' + t.task + (t.dueDate ? ' (due: ' + t.dueDate + ')' : '') +
               (t.status ? ' [' + t.status + ']' : '');
      }).join('\n');

  // ---- PTO section -----------------------------------------------------------
  var ptoSection = 'PTO data unavailable.';
  try {
    if (ctx.ptoStats) ptoSection = ptoSummaryForClaude_(ctx.ptoStats);
  } catch (e) {
    Logger.log('buildWeekendPlannerPrompt_: ptoSummaryForClaude_ error: ' + e.message);
  }

  // ---- Block A: Travel context -----------------------------------------------
  // tCtx is hoisted to the top of the function — the ledger section above needs it too.
  var cap  = ctx.weekendCapacity || { type: 'open', note: '' };

  var travelLines = ['=== TRAVEL CONTEXT ==='];
  if (tCtx.currentTrip) {
    var ct = tCtx.currentTrip;
    var endParts = String(ct.endDate || '').split('-');
    var endDateObj = new Date(parseInt(endParts[0], 10), parseInt(endParts[1], 10) - 1, parseInt(endParts[2], 10));
    var endDateFmt = Utilities.formatDate(endDateObj, tz, 'MMM d');
    travelLines.push('Ahmed is currently traveling: ' + ct.label + ' (through ' + endDateFmt + ').');
    travelLines.push('CRITICAL: Do NOT suggest anything at home or requiring Ahmed to be home. Every suggestion must be at or near ' + ct.label + '.');
    if (tCtx.currentTripOnBucketList) {
      travelLines.push('★ This destination is on Ahmed\'s bucket list.');
    }
  } else {
    travelLines.push('Ahmed is home this weekend.');
  }
  if (tCtx.upcomingTrips && tCtx.upcomingTrips.length > 0) {
    tCtx.upcomingTrips.forEach(function(t) {
      travelLines.push('Upcoming trip: ' + t.label + ' departs in ' + t.daysAway + ' day(s).');
    });
  }
  var travelBlock = travelLines.join('\n');

  // ---- Block B: Bucket list — ONLY when traveling AND geographically matching -
  // Never surface at home: the match between home weekends and bucket list
  // destinations is too loose and leads to forced, irrelevant suggestions.
  var bucketBlock = '';
  if (tCtx.currentTrip) {
    var destLabel = String(tCtx.currentTrip.label || '').toLowerCase();
    var bList = (tCtx.bucketList || []).filter(function(b) {
      var city    = String(b['City']    || '').toLowerCase();
      var country = String(b['Country'] || '').toLowerCase();
      return (city    && destLabel.indexOf(city)    !== -1) ||
             (country && destLabel.indexOf(country) !== -1);
    });
    if (bList.length > 0) {
      var bLines = [
        '=== BUCKET LIST ITEMS AT THIS DESTINATION ===',
        'These are items on Ahmed\'s bucket list that match the current destination. Reference them specifically if they are directly achievable this weekend.',
      ];
      bList.forEach(function(b) {
        var starCount = Math.min(5, Math.max(1, Number(b['Stars']) || 1));
        var stars = '';
        for (var s = 0; s < starCount; s++) stars += '★';
        var line = stars + ' ' + b['City'] + ', ' + b['Country'];
        if (b['Dream Trip']) line += ' — ' + b['Dream Trip'];
        bLines.push(line);
      });
      bucketBlock = bLines.join('\n');
    }
  }

  // ---- Block C: Anti-recycle history -----------------------------------------
  var historyBlock = '';
  var history = ctx.planHistory || [];
  var allPastActivities = [];
  history.forEach(function(h) {
    (h.activities || []).forEach(function(a) {
      if (a && allPastActivities.indexOf(a) === -1) allPastActivities.push(a);
    });
  });
  if (allPastActivities.length > 0) {
    historyBlock =
      '=== RECENTLY SUGGESTED ACTIVITIES — DO NOT REPEAT, REPHRASE, OR SUGGEST NEARBY VARIANTS ===\n' +
      allPastActivities.map(function(a) { return '- ' + a; }).join('\n');
  }

  // ---- Weekend calendar block ------------------------------------------------
  var weekendCalSection = (ctx.weekendCal && ctx.weekendCal.length > 0)
    ? ctx.weekendCal.join('\n')
    : 'Nothing scheduled — both days appear clear.';

  // ---- Output instructions ---------------------------------------------------
  var sat = computeNextSaturday_(ctx.today);
  var satStr = Utilities.formatDate(sat, tz, 'MMM d');

  var travelNote = '';
  if (ctx.travelCtx && ctx.travelCtx.currentTrip) {
    travelNote = 'Ahmed is currently traveling — ' + ctx.travelCtx.currentTrip.label +
      '. ALL suggestions must be grounded in that destination. Do NOT suggest anything at home or requiring Ahmed to be home.\n\n';
  }

  var outputInstructions =
    'Write a Weekend Memo for the weekend of ' + satStr + '.\n\n' +
    travelNote +
    // ---- Capacity-specific instructions ----------------------------------------
    (function() {
      var capType = cap.type;
      var lines = [
        'FORMAT: 2–3 paragraphs of prose. No section labels. No headers. No bullets. No lists.',
        '',
        '=== WEEKEND STATE: ' + capType.toUpperCase() + ' ===',
        cap.note,
        '',
      ];

      // Paragraph 1 — always required
      lines.push(
        'PARAGRAPH 1 — MINDSET (always present, always first):',
        'Acknowledge what the week was and what the weekend should be. Use what VERA knows — but write in human terms, not a status report. Do NOT cite numbers ("N flags", "N overdue tasks"). Instead name the actual thing: a specific run of meetings, a specific project that has been sitting. 2–3 sentences.',
        ''
      );

      // Paragraph 2 — task — conditional on capacity
      if (capType === 'away' || capType === 'traveling' || capType === 'busy' || capType === 'pre_major_trip') {
        lines.push(
          'PARAGRAPH 2 — TASK: OMIT.',
          'Do not include a productivity suggestion; the weekend does not have room for one.',
          ''
        );
      } else {
        lines.push(
          'PARAGRAPH 2 — THE ONE THING (optional — omit entirely if not warranted):',
          'Include ONLY if there is a self-contained task that: (a) can be meaningfully advanced in 1–2 hours at home, (b) is genuinely overdue or tied to a stated goal, AND (c) fits this weekend given what is already on the calendar. If no such task exists, skip this paragraph. Do not manufacture one.',
          'When included: name the goal, name the specific action, say why this weekend not next.',
          ''
        );
      }

      // Paragraph 3 — outing — shaped by capacity type
      lines.push('PARAGRAPH 3 — WHAT TO DO (always present, always last):');
      if (capType === 'away') {
        // Without this branch 'away' fell through to the generic home case
        // below and asked for somewhere "20–40 min away" — near a home he will
        // not be in. Claude, handed a WEEKEND STATE: AWAY header and home-shaped
        // instructions, wrote about the contradiction instead of the weekend.
        lines.push(
          'One specific suggestion where he will actually be' +
            (cap.where ? ' (' + cap.where + ')' : '') + '.',
          'Do NOT suggest anything at or near home — he will not be there to do it.',
          'If the destination is not known, do not invent one: keep to what is already on the ' +
            'calendar and to how the weekend should feel. A shorter memo is correct here.'
        );
      } else if (capType === 'traveling') {
        lines.push(
          'One specific suggestion at or near the current destination (' + (tCtx.currentTrip ? tCtx.currentTrip.label : 'destination') + ').',
          'Do NOT suggest anything at home or requiring travel back. Reference the actual destination — its neighborhoods, culture, food, or geography.',
          'If a matching bucket list item exists (see above), you may reference it specifically.'
        );
      } else if (capType === 'pre_major_trip') {
        lines.push(
          'Something very short, local, and low-energy — under 2 hours, close to home. The weekend is pre-departure. Packing, logistics, and mental prep take priority.',
          'Do not suggest anything ambitious, a full-day trip, or anything that adds logistical complexity.'
        );
      } else if (capType === 'house_guests') {
        lines.push(
          'Something that works with guests — social, low-logistics, near home.',
          'Do not suggest solo activities, distant day trips, or anything that separates Ahmed from the guests.'
        );
      } else if (capType === 'busy') {
        lines.push(
          'The weekend is already full. If there is a genuine gap (see THIS WEEKEND\'S CALENDAR), suggest one very brief, low-friction thing to fill it. If there is no real gap, acknowledge the weekend is spoken for and skip any outing suggestion — the memo may end after paragraph 1.'
        );
      } else {
        lines.push(
          'One specific place, outing, or activity. It must:',
          '• Be appropriate for the current season and conditions (today is ' + todayStr + ')',
          '• Not appear in the recent suggested-activities history',
          '• Be distance-appropriate (easy Sunday morning = 20–40 min away; half-day = further is fine)',
          '• Connect naturally to a stated interest or goal — not forced',
          '• Be grounded in THIS specific weekend: say what makes now the right time',
          'Do not suggest anything already on the weekend calendar.'
        );
      }

      // The trip's own purpose (TripDetails.js, #280) comes before any interest-based idea.
      if (ctx.tripPurpose) lines.push.apply(lines, [''].concat(wkTripPurposeLines_(ctx.tripPurpose)));

      lines.push(
        '',
        'VOICE: warm, direct, specific. Trusted advisor who knows Ahmed well — not a corporate brief, not a travel blog. Short sentences. No padding.',
        '',
        'NEVER DESCRIBE THE MEMO ITSELF. Do not mention sections, what will or will not be ' +
        'shown, data that was unavailable, or anything that "could not be determined". The ' +
        'instructions above are for you, not for him — never repeat them, and never explain ' +
        'why something is missing. If a fact genuinely shapes his weekend (he is away, so ' +
        'there is nothing local worth flagging), state it as a plain fact in the flow of the ' +
        'prose. Write only about the weekend.',
        '',
        'TARGET LENGTH: 150–250 words. Longer only if the specificity earns it.',
        '',
        'LOCAL EVENTS CURATION: Look at RAW LOCAL SEARCH RESULTS above (if present) and pick out at ' +
        'most 2 that are a genuinely specific, dated event happening on ' + satStr + ' or the following ' +
        'day — not a category page, "things to do" listicle, or generic town/venue calendar. A real ' +
        'candidate names one identifiable happening (a concert, a market, a talk, a festival) with a ' +
        'date or day that falls on this weekend. If a result only gives a page title, a site name, or a ' +
        'list of many unrelated dates, it is not a candidate — skip it. If nothing in the raw results ' +
        'qualifies, return an empty array; do not invent an event or repurpose a page title as one.',
        '',
        'Return ONLY valid JSON — no preamble, no markdown fences:',
        '{',
        '  "memo": "Full memo text — the paragraphs, with a \'Weekend Memo — ' + satStr + '\' header on the first line",',
        '  "activities": ["Exact name of each place or activity suggested — used for anti-repeat tracking"],',
        '  "localEvents": [{ "day": "Sat, Sun, or Weekend", "title": "The actual event name — never a page title or site name", "detail": "One clean sentence you write yourself: venue, time, why it is worth knowing about — never a copied/truncated snippet" }],',
        '  "tripQuestions": ["Only when TRIP PURPOSE is given: at most 2 short questions about the trip that the memo needed answered and its notes do not say (who, when, what is already planned). [] when nothing is missing. Never guess the answer instead."]',
        '}'
      );

      return lines.join('\n');
    })();

  // ---- Assemble --------------------------------------------------------------
  var sections = [
    'You are VERA, a personal chief-of-staff operating in Weekend Planner mode.',
    // No 'Austin, TX' default. The same config key is read empty-means-empty at
    // the top of runWeekendPlanner_, so defaulting here told Claude he lives in
    // a city that nothing was ever geocoded against — a confident wrong answer
    // instead of a missing one.
    'Today is ' + todayStr + '.' +
      (String(getConfigValues()['weekend_planner_home_city'] || '').trim()
        ? ' Ahmed lives in ' + String(getConfigValues()['weekend_planner_home_city']).trim() + '.'
        : ''),
    '',
    '=== CLEAR WEEKEND WINDOWS (next 21 days) ===',
    windowsSection,
    '',
    '=== THIS WEEK\'S INTENSITY SIGNAL ===',
    intensitySection,
    '',
    '=== SHARED INTEREST LEDGER (top 15) ===',
    ledgerSection,
    '',
    '=== YEARLY GOALS (active) ===',
    goalsSection,
    '',
    '=== UPCOMING CALENDAR (21 days) ===',
    eventsSection,
    '',
    '=== OPEN TASKS (top 5) ===',
    tasksSection,
    '',
    '=== PTO STATUS ===',
    ptoSection,
    '',
    travelBlock,
    '',
    '=== THIS WEEKEND\'S CALENDAR (' + satStr + '–' + Utilities.formatDate(new Date(sat.getTime() + 86400000), tz, 'MMM d') + ') ===',
    weekendCalSection,
  ];
  if (bucketBlock) { sections.push(''); sections.push(bucketBlock); }
  if (historyBlock) { sections.push(''); sections.push(historyBlock); }

  // ---- Weather context -------------------------------------------------------
  if (ctx.weatherData) {
    var wLines = [];
    if (ctx.weatherData.sat) {
      var sw = ctx.weatherData.sat;
      var swLine = 'Saturday' + (sw.city ? ' in ' + sw.city : '') + ': ' + sw.temp + '°F, ' + sw.condition;
      if (sw.feelsLike && sw.feelsLike !== sw.temp) swLine += ', feels like ' + sw.feelsLike + '°';
      if (sw.note) swLine += ' — ' + sw.note;
      wLines.push(swLine);
    }
    if (ctx.weatherData.sun) {
      var uw = ctx.weatherData.sun;
      var uwLine = 'Sunday' + (uw.city ? ' in ' + uw.city : '') + ': ' + uw.temp + '°F, ' + uw.condition;
      if (uw.feelsLike && uw.feelsLike !== uw.temp) uwLine += ', feels like ' + uw.feelsLike + '°';
      if (uw.stormNote) uwLine += ' — ' + uw.stormNote;
      wLines.push(uwLine);
    }
    if (wLines.length > 0) {
      sections.push('');
      sections.push('=== THIS WEEKEND\'S WEATHER ===');
      // Whether these figures describe where he will be depends on the basis.
      // The old unconditional "the figures below are for where he will be"
      // became a lie the moment weather fell back to home, and it is exactly
      // the sentence Claude trusts most.
      var wd       = ctx.weatherData;
      var fellBack = (wd.sat && wd.sat.basis === 'home-fallback') ||
                     (wd.sun && wd.sun.basis === 'home-fallback');
      if (fellBack) {
        sections.push('DATA NOTE: at least one figure above is for HOME, not for where he will be. ' +
                      'He is away but the destination is not in the itinerary. State this plainly in ' +
                      'your own words if you mention the weather at all — one sentence, in the flow of ' +
                      'the memo. Never as a bracket, a caveat, or a note about missing data.');
      } else if (ctx.locationPlan && ctx.locationPlan.anyAway) {
        sections.push('DATA NOTE: these figures are for where he will actually be (' +
                      describeWeekendLocation_(ctx.locationPlan) + '), not for home.');
      }
      sections.push(wLines.join('\n'));
      if (ctx.weatherData.sun && ctx.weatherData.sun.stormNote) {
        sections.push('Important: Sunday outdoor window is limited. Factor this into your outing timing suggestion.');
      }
    }
  }

  // ---- Things we said we'd like to do on a weekend (Life › Add to a weekend) ----
  if (ctx.weekendWishes && ctx.weekendWishes.length) {
    sections.push('');
    sections.push('=== THINGS WE SAID WE\'D LIKE TO DO ON A WEEKEND ===');
    ctx.weekendWishes.forEach(function(w) { sections.push('- ' + w); });
    sections.push('If one of these fits this weekend\'s weather, place and capacity, suggest it by name. Never more than one, and never force it.');
  }

  // ---- Continuity from last week --------------------------------------------
  if (ctx.carryNote) {
    sections.push('');
    sections.push('=== CONTINUITY FROM LAST WEEK ===');
    sections.push(ctx.carryNote);
    sections.push('If this activity still fits the weekend and capacity supports it, reference it naturally in paragraph 3. Do not force it.');
  }

  // ---- Local events context -------------------------------------------------
  // Raw, unfiltered web-search candidates — a mix of real single events and
  // junk (category pages, "things to do" listicles, generic city calendars).
  // Curation happens below, in the localEvents field of the JSON response —
  // a string heuristic tried to do this here and consistently let junk
  // through, because an aggregator page reads as perfectly clean prose.
  if (ctx.localEvents && ctx.localEvents.length > 0) {
    sections.push('');
    sections.push('=== RAW LOCAL SEARCH RESULTS (' + satStr + '–' +
      Utilities.formatDate(new Date(sat.getTime() + 86400000), tz, 'MMM d') + ') ===');
    sections.push(
      'Unfiltered web search results for "events in the area this weekend." Most of these are ' +
      'NOT real events — they are category pages, "things to do" listicles, or generic town ' +
      'calendars that happen to mention many dates. Do not treat a page title or a site name as an ' +
      'event name.'
    );
    sections.push(ctx.localEvents.map(function(ev, i) {
      return (i + 1) + '. ' + ev.title + (ev.snippet ? ' — ' + ev.snippet : '');
    }).join('\n'));
  }

  sections.push('');
  sections.push('=== YOUR TASK ===');
  // The open-time memo (Dec 30, WeekendOpenTime.js): ideas for the free windows, not prose.
  sections.push(ctx.openWindows ? wotPromptTask_(ctx.openWindows, ctx.weatherData, ctx.tripPurpose ? wkTripPurposeLines_(ctx.tripPurpose) : [], satStr, String(getConfigValues()['weekend_planner_home_city'] || '').trim()) : outputInstructions);
  return sections.join('\n');
}

// ============================================================
// CLAUDE API CALL
// ============================================================

/**
 * Calls Claude to generate the Weekend Decision Memo.
 * Returns { memo: string, activities: string[], localEvents: Array } or null on failure.
 *
 * @param {string} prompt
 * @returns {{ memo: string, activities: string[], localEvents: Array }|null}
 */
/** The open-time memo's AI call (Dec 30): { windows:[{key, ideas}], activities, tripQuestions } or null. */
function wotCallAi_(prompt) {
  var r = callClaudeJson_(prompt, null, { task: 'weekend_memo' });
  if (!r || typeof r !== 'object' || !Array.isArray(r.windows)) return null;
  if (!Array.isArray(r.activities)) r.activities = [];
  if (!Array.isArray(r.tripQuestions)) r.tripQuestions = [];
  return r;
}

function callClaudeWeekendPlanner_(prompt) {
  var result = callClaudeJson_(prompt, null, { task: 'weekend_memo' });
  if (!result || typeof result !== 'object' || !result.memo) return null;
  if (!Array.isArray(result.activities)) result.activities = [];
  result.localEvents = sanitizeCuratedLocalEvents_(result.localEvents);
  result.tripQuestions = wkTripQuestions_(result.tripQuestions);
  return result;
}

// ============================================================
// THE TRIP'S PURPOSE (#279 part 2, with #280)
// ============================================================

/**
 * Pure: the prompt lines for the weekend's trip, from its own details (tripDetails_):
 * {context, notes, pace, label}. The purpose leads; his interests fill in, at most one, optional.
 */
function wkTripPurposeLines_(p) {
  p = p || {};
  var out = ['TRIP PURPOSE — from the trip\'s own details. Plan around this FIRST:'];
  if (p.label) out.push('- Trip: ' + p.label);
  if (p.context) out.push('- Kind: ' + p.context + (/working/i.test(p.context) ? ' (he works on weekdays; the weekend is the free time)' : /business/i.test(p.context) ? ' (work comes first; evenings near where he stays)' : ''));
  if (p.notes) out.push('- Notes: "' + String(p.notes).slice(0, 600) + '"');
  out.push('- Pace: ' + (p.pace === 'full' ? 'the itinerary is already full; add nothing that competes with it.'
    : p.pace === 'some' ? 'a few things are planned; fit around them.'
    : 'nothing is booked, so the days are open for what the trip is for.'));
  out.push(
    'Lead with what serves that purpose. When the notes are about family (visiting, helping, a new baby), the ' +
      'weekend is family time: suggest help-shaped, family-first things (taking a meal off their hands, quiet time, ' +
      'a short outing that fits around them) before any outing for its own sake.',
    'Add at most ONE suggestion from his own interests, clearly marked optional, and say why it fits THIS trip ' +
      '(short, close by, no fixed time). If the purpose leaves no room, suggest nothing extra.',
    'Do not over-plan a trip that is meant for family or for work.');
  return out;
}

/** Pure: the AI's questions about the trip, cleaned — at most 2, one line each, ≤ 140 characters. */
function wkTripQuestions_(raw) {
  return (Array.isArray(raw) ? raw : []).map(function(q) { return String(q == null ? '' : q).replace(/\s+/g, ' ').trim().slice(0, 140); })
    .filter(function(q) { return q.length >= 8 && /\?$/.test(q); }).slice(0, 2);
}

/** Pure: a stable id for a question, so the same one isn't asked twice. */
function wkQuestionId_(q) { return 'memo-' + String(q || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40); }

/**
 * Pure: the subject says the weekend's shape. cap: classifyWeekend_; city: where you'll be;
 * purpose: the trip's details; radar: getRadarDatesForWeekendMemo_ items; satDaysAway: days to
 * Saturday. → "📅 Family weekend in Chicago · Thelma’s birthday Sunday"
 */
function wkSubject_(cap, city, purpose, radar, satDaysAway) {
  var type = (cap && cap.type) || 'open';
  var family = purpose && (/family|visiting/i.test(purpose.context || '') || /family|baby|visit/i.test(purpose.notes || ''));
  var shape = (type === 'away' || type === 'traveling')
    ? (family ? 'Family weekend' : 'Weekend') + (city ? ' in ' + city : ' away')
    : type === 'pre_major_trip' ? 'A short weekend before ' + String(cap.preTripLabel || 'your trip').replace(/^(vacation|trip)\s*[:\-]\s*/i, '')
    : type === 'house_guests' ? 'A weekend with guests'
    : type === 'busy' ? 'A full weekend'
    : type === 'light' ? 'Your weekend'
    : 'An open weekend';
  var bits = [];
  (radar || []).forEach(function(r) {
    if (satDaysAway == null || !/birthday|anniversary/i.test(r.label || '')) return;
    var d = r.daysAway - satDaysAway;
    if (d !== 0 && d !== 1) return;
    var who = r.person ? r.person + '’s ' + (/anniversary/i.test(r.label) ? 'anniversary' : 'birthday') : r.label;
    bits.push(who + (d === 0 ? ' Saturday' : ' Sunday'));
  });
  return '📅 ' + shape + (bits.length ? ' · ' + bits.slice(0, 2).join(' · ') : '');
}

/**
 * Validates Claude's curated localEvents array. Claude is the primary judge
 * of "is this a real event" (see buildWeekendPlannerPrompt_'s curation
 * instructions) — this is just a cheap last-resort safety net against a
 * stray scraped artifact leaking into Claude's own output, plus malformed
 * entries (missing title).
 *
 * @param {*} raw — whatever Claude returned for localEvents
 * @returns {Array} [{ day, title, detail }]
 */
function sanitizeCuratedLocalEvents_(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.filter(function(ev) {
    if (!ev || !ev.title) return false;
    var combined = String(ev.title) + ' ' + String(ev.detail || '');
    if (combined.indexOf('](') !== -1 || /#{2,}/.test(combined)) return false;
    return true;
  }).map(function(ev) {
    var day = (ev.day === 'Sat' || ev.day === 'Sun') ? ev.day : 'Weekend';
    return { day: day, title: String(ev.title).trim(), detail: ev.detail ? String(ev.detail).trim() : '' };
  }).slice(0, 2);
}

// ============================================================
// DELIVERY — Format + Calendar
// ============================================================


/**
 * Creates the "VERA Weekend Memo" all-day calendar event via the Advanced
 * Calendar Service (Calendar.Events.insert, already enabled — appsscript.json)
 * rather than basic CalendarApp — this returns the event's htmlLink directly
 * in the response, which the HTML email links back to. CalendarApp's
 * createAllDayEvent gives no link, and bridging its event ID over to the
 * Advanced Service afterward is an avoidable GAS interop quirk.
 *
 * @param {Date}   saturdayDate
 * @param {string} memo  Full plain-text calendar description (unchanged content)
 * @returns {string|null} the event's htmlLink, or null if creation failed
 */
function createWeekendMemoEvent_(saturdayDate, memo) {
  clearOldWeekendMemoEvents_();

  var ptoCfg = readPTOConfig_();
  var cal    = getCalendarByName_(ptoCfg.veraCalendarName);
  if (!cal) {
    Logger.log('createWeekendMemoEvent_: "' + ptoCfg.veraCalendarName + '" calendar not found — skipping event creation');
    return null;
  }

  var tz         = Session.getScriptTimeZone();
  var dateStr    = Utilities.formatDate(saturdayDate, tz, 'yyyy-MM-dd');
  // All-day events use an EXCLUSIVE end date (the day after the last day),
  // per the Calendar API — for a single-day event that's saturdayDate + 1.
  var nextDayStr = Utilities.formatDate(new Date(saturdayDate.getTime() + 86400000), tz, 'yyyy-MM-dd');

  try {
    var created = Calendar.Events.insert({
      summary:     'VERA Weekend Memo',
      description: memo,
      start: { date: dateStr },
      end:   { date: nextDayStr },
    }, cal.getId());

    Logger.log('createWeekendMemoEvent_: event created in "' + ptoCfg.veraCalendarName + '" on ' + dateStr);
    recordApiHealth_('googlecalendar-advanced', true, '', 0);
    return created.htmlLink || null;
  } catch (e) {
    // RECORDED, not just logged. This is a WRITE on the advanced service, and the catch
    // below has always swallowed it: with the Google Calendar API switched off the
    // insert threw every week, the memo went out with no event and no link back to it,
    // and nothing anywhere said so. Returning null still keeps the memo sending — the
    // point is that the failure is now visible, not that it becomes fatal.
    Logger.log('createWeekendMemoEvent_ error: ' + e.message);
    recordApiHealth_('googlecalendar-advanced', false, 'weekend memo event insert: ' + e.message, 0);
    return null;
  }
}

/**
 * Removes all "VERA Weekend Memo" events in a ±60-day window.
 * Prevents duplicate events from accumulating over time.
 */
function clearOldWeekendMemoEvents_() {
  var now   = new Date();
  var start = new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000);
  var end   = new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000);

  var ptoCfg = readPTOConfig_();
  var cal    = getCalendarByName_(ptoCfg.veraCalendarName);
  if (!cal) { return; }
  var events = cal.getEvents(start, end, { search: 'VERA Weekend Memo' });

  var removed = 0;
  for (var i = 0; i < events.length; i++) {
    if (events[i].getTitle() === 'VERA Weekend Memo') {
      events[i].deleteEvent();
      removed++;
    }
  }
  if (removed > 0) Logger.log('clearOldWeekendMemoEvents_: removed ' + removed + ' old event(s)');
}

// ============================================================
// DATA READERS
// ============================================================

/**
 * Reads the Flags tab and returns all unresolved, unacknowledged flags.
 * Light read — no API calls.
 *
 * @returns {Array} [{ flag, urgency, source, date }]
 */
function readActiveFlagsForPlanner_() {
  try {
    var ss    = getSpreadsheet();
    var sheet = ss.getSheetByName(TABS.FLAGS);
    if (!sheet || sheet.getLastRow() < 2) return [];

    var numRows = sheet.getLastRow() - 1;
    var data    = sheet.getRange(2, 1, numRows, FLAG_HEADERS.length).getValues();

    // FLAG_HEADERS: ID, Date, Source, Flag, Reason, Urgency, Acknowledged, Snoozed Until, Resolved, Key, Escalated
    // Col indices:   0    1      2      3      4        5         6               7             8      9      10
    return data.filter(function(row) {
      var id           = String(row[0] || '').trim();
      var acknowledged = String(row[6] || '').trim().toLowerCase();
      var resolved     = String(row[8] || '').trim().toLowerCase();
      return id !== '' && acknowledged !== 'yes' && resolved !== 'yes';
    }).map(function(row) {
      return {
        flag:    String(row[3] || ''),
        urgency: String(row[5] || ''),
        source:  String(row[2] || ''),
        date:    String(row[1] || ''),
      };
    });
  } catch (e) {
    Logger.log('readActiveFlagsForPlanner_ error: ' + e.message);
    return [];
  }
}

// ============================================================
// TRAVEL CONTEXT + PLAN HISTORY
// ============================================================

/**
 * Gathers travel state, bucket list, and trip proximity for the planner prompt.
 * Non-fatal — every sub-call is try/caught; returns safe defaults on failure.
 *
 * @returns {{ isOnVacation, currentTrip, upcomingTrips, bucketList, currentTripOnBucketList }}
 */
function getTravelContextForPlanner_() {
  var result = {
    isOnVacation:           false,
    currentTrip:            null,
    upcomingTrips:          [],
    // The UN-partitioned list. currentTrip/upcomingTrips answer "am I away
    // TODAY", but the memo plans a weekend days from now — so a trip starting
    // on Saturday lands in upcomingTrips and the weekend reads as "at home
    // about to leave". Keeping the whole list is what lets weekendTripFor_ ask
    // the question that actually matters: am I away on THAT day.
    allTrips:               [],
    bucketList:             [],
    currentTripOnBucketList: false,
  };

  try {
    result.isOnVacation = isInVacationMode_();
  } catch (e) {
    Logger.log('getTravelContextForPlanner_: isInVacationMode_ error: ' + e.message);
  }

  try {
    var ptoCfg   = readPTOConfig_();
    var allTrips = getUpcomingTravel_(ptoCfg);
    var todayMidnight = new Date();
    todayMidnight.setHours(0, 0, 0, 0);
    var tz = Session.getScriptTimeZone();
    var todayStr = Utilities.formatDate(todayMidnight, tz, 'yyyy-MM-dd');

    result.allTrips = allTrips.slice();

    allTrips.forEach(function(t) {
      if (t.startDate <= todayStr && t.endDate >= todayStr) {
        if (!result.currentTrip) result.currentTrip = t;
      } else if (t.startDate > todayStr && t.daysAway <= 21) {
        result.upcomingTrips.push(t);
      }
    });
  } catch (e) {
    Logger.log('getTravelContextForPlanner_: getUpcomingTravel_ error: ' + e.message);
  }

  try {
    var bRes     = webGetBucketList_();
    var bEntries = (bRes && bRes.entries) || [];
    result.bucketList = bEntries
      .filter(function(b) { return !b['Visited']; })
      .sort(function(a, b_) { return (Number(b_['Stars']) || 0) - (Number(a['Stars']) || 0); })
      .slice(0, 8);
  } catch (e) {
    Logger.log('getTravelContextForPlanner_: bucketList error: ' + e.message);
  }

  if (result.currentTrip && result.bucketList.length > 0) {
    var label = String(result.currentTrip.label || '').toLowerCase();
    result.currentTripOnBucketList = result.bucketList.some(function(b) {
      var city    = String(b['City']    || '').toLowerCase();
      var country = String(b['Country'] || '').toLowerCase();
      return (city    && label.indexOf(city)    !== -1) ||
             (country && label.indexOf(country) !== -1);
    });
  }

  Logger.log('getTravelContextForPlanner_: isOnVacation=' + result.isOnVacation +
             ', currentTrip=' + (result.currentTrip ? result.currentTrip.label : 'none') +
             ', upcomingTrips=' + result.upcomingTrips.length +
             ', bucketList=' + result.bucketList.length +
             ', onBucketList=' + result.currentTripOnBucketList);
  return result;
}

/**
 * Reads planner history from Script Properties.
 * Returns an array of { date, activities: string[] } entries.
 * Handles both old format ({ date, text }) and new format ({ date, activities }).
 *
 * @returns {Array} [{ date, activities: string[] }]
 */
function readPlannerHistory_() {
  try {
    var raw = veraStoreGet_('WKND_PLAN_HISTORY');   // the hidden VERA State tab (Settings.js)
    if (!raw) return [];
    var parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, 24).map(function(entry) {
      if (Array.isArray(entry.activities)) return entry;
      // Migrate old { date, text } format — no activity extraction possible
      return { date: entry.date || '', activities: [] };
    });
  } catch (e) {
    Logger.log('readPlannerHistory_: error: ' + e.message);
    return [];
  }
}

/**
 * Prepends the current plan to WKND_PLAN_HISTORY, keeping last 24 entries (~6 months).
 * Stores compact { date, activities[] } rather than full memo text.
 * Called only after successful plan delivery — not on Claude failure.
 *
 * @param {string}   planText   — full memo text (for legacy callers)
 * @param {string[]} activities — suggested activity/place names from Claude JSON response
 */
function writePlannerHistory_(planText, activities) {
  try {
    var dateLabel = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'MMM d, yyyy');
    var existing  = readPlannerHistory_();
    var entry     = {
      date:       dateLabel,
      activities: Array.isArray(activities) ? activities : [],
    };
    var updated = [entry].concat(existing).slice(0, 24);
    veraStoreSet_('WKND_PLAN_HISTORY', JSON.stringify(updated));
    Logger.log('writePlannerHistory_: saved ' + updated.length + ' entries (' + entry.activities.length + ' activities this week)');
  } catch (e) {
    Logger.log('writePlannerHistory_: error: ' + e.message);
  }
}

// ============================================================
// WEEKEND CAPACITY CLASSIFIER
// ============================================================

// Shared by classifyWeekend_ (detects a house-guest weekend from event
// titles) and getHouseGuestStayDetail_ (computes which week of a multi-week
// stay this weekend falls in, from the matched event's real dates).
/** Your own lodging on a trip: never read as house guests. */
var WKND_OWN_STAY_ = /^(stay at|staying at|airbnb|vrbo|hotel|check[- ]?in|check[- ]?out)\b/i;
// 'stay' is gone (#279): "Stay at Westmont duplex" is your own trip's lodging, not guests at home.
var GUEST_KEYWORDS_ = ['guest', 'guests', 'family', 'visit', 'visiting', 'in-law',
                        'parents', 'sister', 'brother', 'cousin', 'eraky', 'hosting'];

/**
 * classifyWeekend_(weekendCal, travelCtx)
 *
 * Reads the weekend's actual state before the memo is drafted.
 * Returns a capacity object the prompt uses to decide what kind of memo to write.
 *
 * Types:
 *   'traveling'      — Ahmed is currently on a trip; all suggestions must be at the destination
 *   'pre_major_trip' — A trip departs within 4 days of the weekend; this weekend is pre-departure
 *   'house_guests'   — Calendar signals guests or family visitors; social/near-home suggestions
 *   'busy'           — 4+ events on the weekend calendar; suggest nothing ambitious
 *   'light'          — 1–3 events; one meaningful suggestion appropriate
 *   'open'           — No events; full latitude
 *
 * @param {string[]} weekendCal  — output of getWeekendCalendarEvents_()
 * @param {Object}   travelCtx   — output of getTravelContextForPlanner_()
 * @returns {{ type, eventCount, preTripLabel, preTripDaysAway, hasHouseGuests, houseGuestDetail, note }}
 */
function classifyWeekend_(weekendCal, travelCtx, locationPlan) {
  var result = {
    type:             'open',
    eventCount:       (weekendCal || []).length,
    awayLabel:        null,
    where:            '',
    preTripLabel:     null,
    preTripDaysAway:  null,
    hasHouseGuests:   false,
    houseGuestDetail: null,
    note:             '',
  };

  // 1. A trip covers the weekend itself → destination-only.
  //
  // This runs BEFORE the pre-departure case, and that order is the whole fix. A
  // trip starting on Saturday is "upcoming" with daysAway <= 4, so it used to
  // fall through to case 2 and be told to suggest something "short, local, and
  // low-energy" — local to a home he would not be in. Asking whether the trip
  // COVERS the weekend has to come first, because a trip that covers it is not
  // a trip he is preparing for.
  if (locationPlan && locationPlan.anyAway) {
    result.type = 'away';
    result.awayLabel = (locationPlan.sat.tripLabel || locationPlan.sun.tripLabel || null);
    result.where     = describeWeekendLocation_(locationPlan);

    // Both notes are written as INSTRUCTIONS, not as finished sentences about
    // Ahmed. The previous wording ("the destination could not be determined")
    // was prose in the third person sitting inside a prompt, and Claude lifted
    // it straight into the memo — system register in the middle of a warm note.
    if (locationPlan.unknownDestination) {
      result.note = 'STATE: away' + (result.awayLabel ? ' (' + result.awayLabel + ')' : '') +
        '; destination not in the itinerary. Suggest nothing at or near home. Invent no ' +
        'destination. Keep to what is already on the calendar and to how the weekend should ' +
        'feel. Any weather figures you are given are home\'s, not his — treat them as ' +
        'background, never as a reason to suggest anything.';
    } else {
      result.note = 'STATE: away — ' + result.where + '. Ground every suggestion in where he ' +
        'actually is on the day in question. Nothing near home: he will not be there to do it.';
    }
    return result;
  }

  // 2. Currently traveling → destination-only.
  // Kept for the case where the memo is generated mid-trip and the location
  // plan is unavailable.
  if (travelCtx && travelCtx.currentTrip) {
    result.type = 'traveling';
    result.note = 'Ahmed is traveling: ' + travelCtx.currentTrip.label +
      '. Every suggestion must be grounded in that destination and its immediate surroundings.';
    return result;
  }

  // 3. Major trip departing AFTER the weekend ends (Mon–Thu following).
  //
  // Narrowed deliberately: `daysAway <= 4` on its own also matched trips
  // starting during the weekend, which is what sent the stay-local instruction
  // for a weekend spent in Tampa. Case 1 above now claims those, and a trip
  // that starts once the weekend is over is genuinely pre-departure.
  var upcoming = (travelCtx && travelCtx.upcomingTrips) ? travelCtx.upcomingTrips : [];
  var sundayStr = (locationPlan && locationPlan.sun) ? locationPlan.sun.date : '';
  var preTripMatch = null;
  upcoming.forEach(function(t) {
    if (t.daysAway === undefined || t.daysAway > 4) return;
    if (sundayStr && String(t.startDate) <= sundayStr) return; // starts during the weekend
    if (!preTripMatch || t.daysAway < preTripMatch.daysAway) preTripMatch = t;
  });
  if (preTripMatch) {
    result.type            = 'pre_major_trip';
    result.preTripLabel    = preTripMatch.label;
    result.preTripDaysAway = preTripMatch.daysAway;
    result.note = 'Trip to "' + preTripMatch.label + '" departs in ' + preTripMatch.daysAway +
      ' day(s). This weekend is pre-departure: suggest only something short, local, and low-energy. Packing and prep take priority. Do not suggest anything ambitious or time-consuming.';
    return result;
  }

  // 4. House guests — scan calendar event titles for guest/family signals.
  // GUEST_KEYWORDS_ is shared with getHouseGuestStayDetail_(), which computes
  // houseGuestDetail (a "Week N of M" figure) from the matched event's real
  // start/end dates — titles are never pre-annotated with that, so it can't
  // be extracted here via string matching.
  var calEvents = weekendCal || [];
  calEvents.forEach(function(ev) {
    var lower = ev.toLowerCase();
    if (WKND_OWN_STAY_.test(lower.replace(/^(saturday|sunday)\s*·\s*/, ''))) return;   // your own lodging
    GUEST_KEYWORDS_.forEach(function(kw) {
      if (lower.indexOf(kw) !== -1) result.hasHouseGuests = true;
    });
  });
  if (result.hasHouseGuests) {
    result.type = 'house_guests';
    result.note = 'Calendar signals house guests or family visitors this weekend. Suggestions should work with — not around — guests: social, local, low-logistics.';
    return result;
  }

  // 5. Capacity by event count
  var count = result.eventCount;
  if (count >= 4) {
    result.type = 'busy';
    result.note = 'The weekend already has ' + count + ' calendar events. Do not add more. If the weekend is this full, the memo may simply acknowledge it is spoken for and offer one very brief, low-friction note — or no outing suggestion at all.';
  } else if (count >= 1) {
    result.type = 'light';
    result.note = 'Weekend has ' + count + ' event(s). Room for one well-chosen suggestion that fits around what is already there.';
  } else {
    result.type = 'open';
    result.note = 'Weekend is clear — no calendar commitments. Full latitude for a meaningful suggestion.';
  }

  return result;
}

// ============================================================
// WEEKEND CALENDAR
// ============================================================

/**
 * Returns a flat list of calendar events for the upcoming Saturday and Sunday.
 * Used in the prompt so Claude knows what's already committed before making suggestions.
 *
 * @returns {string[]} e.g. ["Saturday · Family lunch (1:00 PM – 3:00 PM)", "Sunday · all day"]
 */
function getWeekendCalendarEvents_() {
  try {
    var tz  = Session.getScriptTimeZone();
    var sat = computeNextSaturday_(new Date());
    var mon = new Date(sat.getTime() + 2 * 24 * 60 * 60 * 1000);
    mon.setHours(0, 0, 0, 0);
    var sun = new Date(sat.getTime() + 24 * 60 * 60 * 1000);

    var results = [];
    var cals    = CalendarApp.getAllCalendars();
    cals.forEach(function(cal) {
      try {
        cal.getEvents(sat, mon).forEach(function(ev) {
          var title    = ev.getTitle() || '(untitled)';
          var dayLabel = ev.getStartTime() < sun ? 'Saturday' : 'Sunday';
          var timeStr;
          if (ev.isAllDayEvent()) {
            timeStr = 'all day';
          } else {
            timeStr = Utilities.formatDate(ev.getStartTime(), tz, 'h:mm a');
            var endT = Utilities.formatDate(ev.getEndTime(), tz, 'h:mm a');
            if (endT && endT !== timeStr) timeStr += ' – ' + endT;
          }
          results.push(dayLabel + ' · ' + title + ' (' + timeStr + ')');
        });
      } catch (calErr) {/* skip inaccessible calendars */}
    });

    return results;
  } catch (e) {
    Logger.log('getWeekendCalendarEvents_ error (non-fatal): ' + e.message);
    return [];
  }
}

/**
 * When this weekend falls inside a multi-day guest-stay calendar event (e.g.
 * "Guest Stay: Eraky Family", an all-day event spanning Jul 18 – Sep 1),
 * computes which full Saturday–Sunday weekend of the stay this one is.
 * There's no pre-written "week" label on these events — it has to be
 * computed from the event's real start/end dates, not extracted from text.
 *
 * Weekend 1 is the first full Sat–Sun contained in the stay (the arrival
 * weekend itself, if arrival lands on a Saturday). "totalWeeks" is the count
 * of such full weekends across the whole stay. A short (<8 day) guest event
 * — a single weekend visit, not a multi-week stay — returns null; it
 * doesn't need a week count.
 *
 * @returns {{ weekNumber: number, totalWeeks: number }|null}
 */
function getHouseGuestStayDetail_() {
  try {
    var sat = computeNextSaturday_(new Date());
    var mon = new Date(sat.getTime());
    mon.setDate(mon.getDate() + 2);
    mon.setHours(0, 0, 0, 0);

    var match = null;
    CalendarApp.getAllCalendars().forEach(function(cal) {
      if (match) return;
      try {
        cal.getEvents(sat, mon).forEach(function(ev) {
          if (match || !ev.isAllDayEvent()) return;
          var lower = (ev.getTitle() || '').toLowerCase();
          if (WKND_OWN_STAY_.test(lower)) return;   // your own lodging, not guests
          var isGuestEvent = GUEST_KEYWORDS_.some(function(kw) { return lower.indexOf(kw) !== -1; });
          if (!isGuestEvent) return;
          var start = ev.getAllDayStartDate();
          var end   = ev.getAllDayEndDate(); // exclusive
          var spanDays = Math.round((end.getTime() - start.getTime()) / 86400000);
          if (spanDays < 8) return; // single-weekend guest event — no week count needed
          match = { start: start, end: end };
        });
      } catch (calErr) { /* skip inaccessible calendars */ }
    });
    if (!match) return null;

    // Walk from the stay's start in 7-day (setDate-based, DST-safe)
    // increments, collecting every Saturday whose following Sunday still
    // falls within the stay.
    var weekends = [];
    var d = new Date(match.start.getTime());
    while (d.getDay() !== 6) d.setDate(d.getDate() + 1);
    while (d.getTime() < match.end.getTime()) {
      var wknSun = new Date(d.getTime());
      wknSun.setDate(wknSun.getDate() + 1);
      if (wknSun.getTime() < match.end.getTime()) weekends.push(d.getTime());
      d.setDate(d.getDate() + 7);
    }

    var idx = weekends.indexOf(sat.getTime());
    if (idx === -1 || weekends.length === 0) return null;
    return { weekNumber: idx + 1, totalWeeks: weekends.length };
  } catch (e) {
    Logger.log('getHouseGuestStayDetail_ error (non-fatal): ' + e.message);
    return null;
  }
}

// ============================================================
// DATE HELPERS
// ============================================================

/**
 * Parses a 'yyyy-MM-dd' string into a local-midnight Date object.
 *
 * @param {string} dateStr
 * @returns {Date}
 */
function parseDateStr_(dateStr) {
  var parts = String(dateStr).split('-');
  var d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
  d.setHours(0, 0, 0, 0);
  return d;
}

/**
 * Returns the Date of the next upcoming Saturday.
 * If today is Saturday, returns the Saturday one week away.
 *
 * @param {Date} today
 * @returns {Date}
 */
function computeNextSaturday_(today) {
  var d    = new Date(today.getTime());
  var diff = (6 - d.getDay() + 7) % 7 || 7; // never 0 — always the next Saturday
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

// ============================================================
// WHERE WILL HE ACTUALLY BE?
// ============================================================

/**
 * The trip covering a given date, or null.
 *
 * This is the question the planner never asked. getTravelContextForPlanner_
 * sorts trips into "spans today" and "upcoming", which answers "am I away now"
 * — but the memo plans a weekend several days out, so a trip starting on
 * Saturday is merely "upcoming" and the weekend reads as time at home. That is
 * how a Tampa weekend came back with events in Virginia.
 *
 * @param {Array}  trips   - travelCtx.allTrips
 * @param {string} dateStr - yyyy-MM-dd
 */
/**
 * Pure: the trip Ahmed is on today that also covers the coming Saturday and Sunday, else null.
 * A trip of other family (isExtendedFamily) or one he isn't on (onTrip says no) doesn't count.
 * Dates are yyyy-MM-dd; endDate is inclusive, as getUpcomingTravel_ stores it.
 */
function wpAwayAllWeekend_(trips, todayStr, satStr, sunStr, onTrip) {
  var list = trips || [];
  for (var i = 0; i < list.length; i++) {
    var t = list[i];
    if (!t || !t.startDate || !t.endDate || t.isExtendedFamily) continue;
    if (!(String(t.startDate) <= todayStr && String(t.endDate) >= sunStr && String(t.endDate) >= satStr)) continue;
    if (onTrip && !onTrip(t)) continue;
    return t;
  }
  return null;
}

/** Is Ahmed on this trip? Its Traveler field (TripEmails.js); a trip with none set counts as both. */
function wpAhmedOnTrip_(t) {
  var who = [];
  try { who = typeof teTravellersForKey_ === 'function' ? teTravellersForKey_(String(t.startDate) + '|' + String(t.label)) : []; } catch (e) { who = []; }
  if (!who || !who.length) return true;
  return who.some(function(n) { return /^ahmed\b/i.test(String(n || '').trim()); });
}

function weekendTripFor_(trips, dateStr) {
  if (!dateStr) return null;
  var list = trips || [];
  for (var i = 0; i < list.length; i++) {
    var t = list[i];
    if (!t || !t.startDate || !t.endDate) continue;
    // endDate is stored inclusive, the same convention getUpcomingTravel_ uses.
    if (String(t.startDate) <= dateStr && String(t.endDate) >= dateStr) return t;
  }
  return null;
}

/**
 * The first place in a string that names several. "Puerto Plata / St Thomas /
 * Tortola" is a true statement about a cruise and a useless map query, so when
 * the whole string fails to geocode the first leg is tried instead.
 *
 * Deliberately does NOT split on a comma: "Fairfax, VA" and "Austin, TX" are
 * single places, and geocodeLocation_ specifically depends on the "City, ST"
 * form — it appends ",US" to it. Splitting there would break home weather.
 *
 * " and " is safe only because this is a RETRY: "Trinidad and Tobago" geocodes
 * on the first attempt, so the split never runs on it.
 */
function firstLocationSegment_(s) {
  return String(s || '').split(/\s*(?:\/|→|->|\||;|\band\b)\s*/i)[0].trim();
}

/**
 * Works out, for each weekend day, where he will be and whether a real place
 * can be put on a map.
 *
 * Destination comes from inferTripDestination_ (WebApp.js) — the canonical
 * resolver, which also reports HOW it knew: flight, hotel, locations, or label.
 * A weekend trip usually has no itinerary rows, so 'label' is the common case;
 * it is attempted rather than refused, because requiring hard evidence would
 * mean this never fires for exactly the trips it exists to catch. The guard is
 * that geocoding must succeed and the city is named everywhere it is used, so a
 * wrong guess is visible rather than quietly misleading.
 *
 * A day that is away with no geocodable destination still reports city:'' here
 * — that is what makes the event search refuse to run. WEATHER, however, falls
 * back to home and says so; see getWeekendWeather_. The asymmetry is deliberate:
 * weather is a fact about a place, an outing is a suggestion, and a suggestion
 * near a home he will not be in is the bug this whole path exists to prevent.
 *
 * `home` is carried so that fallback is possible at all, and is resolved lazily
 * — a weekend fully away with a known destination never asks for it.
 *
 * @returns {{sat:Object, sun:Object, anyAway:boolean, unknownDestination:boolean,
 *            home:?{city:string,coords:?Object,geocoded:boolean}, homeUnknown:boolean}}
 */
function getWeekendLocationPlan_(travelCtx, itinRows, sat, sun, homeCity, apiKey) {
  var tz = Session.getScriptTimeZone();
  var satStr = Utilities.formatDate(sat, tz, 'yyyy-MM-dd');
  var sunStr = Utilities.formatDate(sun, tz, 'yyyy-MM-dd');
  var trips  = (travelCtx && travelCtx.allTrips) ? travelCtx.allTrips : [];

  var geoCache = {};
  function geocode(city) {
    if (!city || !apiKey) return null;
    var key = String(city).toLowerCase();
    if (geoCache.hasOwnProperty(key)) return geoCache[key];
    var coords = null;
    try { coords = geocodeLocation_(city, apiKey); }
    catch (e) { Logger.log('getWeekendLocationPlan_: geocode "' + city + '" — ' + e.message); }
    geoCache[key] = coords || null;
    return geoCache[key];
  }

  /**
   * Two attempts, never more: the string as given, then its first segment —
   * and the second only when a separator is actually present. A one-city
   * destination costs exactly what it did before.
   *
   * Returns the city that ACTUALLY geocoded, so the memo names a place that
   * exists rather than the multi-city join nobody can put on a map.
   */
  function geocodeBest(city) {
    var coords = geocode(city);
    if (coords) return { city: city, coords: coords };
    var first = firstLocationSegment_(city);
    if (first && first !== city) {
      coords = geocode(first);
      if (coords) {
        Logger.log('getWeekendLocationPlan_: "' + city + '" did not geocode; using first segment "' + first + '"');
        return { city: first, coords: coords };
      }
    }
    return { city: '', coords: null };
  }

  function dayFor(dateStr) {
    var trip = weekendTripFor_(trips, dateStr);
    if (!trip) {
      var homeCoords = geocode(homeCity);
      return { date: dateStr, away: false, tripLabel: null,
               city: homeCity || '', source: 'home',
               coords: homeCoords, geocoded: !!homeCoords };
    }
    var tripKey = String(trip.startDate) + '|' + String(trip.label);
    var inferred = { value: '', source: '' };
    try { inferred = inferTripDestination_(itinRows || [], tripKey, trip.label) || inferred; }
    catch (e) { Logger.log('getWeekendLocationPlan_: inferTripDestination_ — ' + e.message); }

    var city = String(inferred.value || '').trim();
    var hit  = city ? geocodeBest(city) : { city: '', coords: null };
    // Nothing placed it: the city the trip is named for is good enough for weather and ideas (Dec 30).
    if (!hit.coords) { var named = wotTripCity_(trip.label); if (named && named !== city) { hit = geocodeBest(named); if (hit.coords) inferred.source = 'label'; } }
    // source stays as inferred: the EVIDENCE is still the itinerary, only the
    // map query was narrowed.
    return { date: dateStr, away: true, tripLabel: trip.label,
             city: hit.city, source: hit.coords ? (inferred.source || 'label') : 'unknown',
             coords: hit.coords, geocoded: !!hit.coords };
  }

  var satDay = dayFor(satStr);
  var sunDay = dayFor(sunStr);

  // Home, carried so weather can fall back to it — resolved from whichever day
  // is already at home, since that geocode has happened and geoCache memoizes
  // it anyway. Only looked up separately when BOTH days are away and at least
  // one of them could not be placed, which is the one path that previously
  // produced no weather at all. null means it was never needed.
  var homeInfo = null;
  if (!satDay.away) {
    homeInfo = { city: satDay.city, coords: satDay.coords, geocoded: satDay.geocoded };
  } else if (!sunDay.away) {
    homeInfo = { city: sunDay.city, coords: sunDay.coords, geocoded: sunDay.geocoded };
  } else if (!satDay.geocoded || !sunDay.geocoded) {
    var hc = geocode(homeCity);
    homeInfo = { city: homeCity || '', coords: hc, geocoded: !!hc };
  }

  return {
    sat: satDay,
    sun: sunDay,
    anyAway: satDay.away || sunDay.away,
    // Away, but nowhere we can name. Weather falls back to home and says so;
    // the event search still refuses to run.
    unknownDestination: (satDay.away && !satDay.geocoded) || (sunDay.away && !sunDay.geocoded),
    home: homeInfo,
    // The separate signal for a HOME day that could not be placed — invisible
    // before, because unknownDestination only ever inspects away days.
    homeUnknown: !!(homeInfo && !homeInfo.geocoded),
  };
}

/**
 * The city whose events are worth searching: the away destination when there is
 * one, otherwise home. Saturday wins a split weekend — that is where the
 * discretionary time is.
 */
function eventSearchCityFor_(plan, homeCity) {
  if (!plan) return homeCity || '';
  if (plan.sat.away) return plan.sat.geocoded ? plan.sat.city : '';
  if (plan.sun.away) return plan.sun.geocoded ? plan.sun.city : '';
  return homeCity || '';
}

/** One-line human summary of the weekend's whereabouts, or '' when simply home. */
function describeWeekendLocation_(plan) {
  if (!plan || !plan.anyAway) return '';
  var s = plan.sat, u = plan.sun;
  function where(d) {
    if (!d.away) return 'home';
    return d.geocoded ? d.city : (d.tripLabel + ' — destination unknown');
  }
  if (s.away && u.away && s.city === u.city && s.geocoded) {
    return 'Away all weekend in ' + s.city + ' (' + s.tripLabel + ')';
  }
  return 'Saturday: ' + where(s) + ' · Sunday: ' + where(u);
}

// ============================================================
// CONTEXTUAL DATA — Weather, Local Events, Continuity
// ============================================================

/**
 * Fetches OWM 5-day forecast and extracts Saturday + Sunday data.
 *
 * Each day resolves to one of three bases:
 *   'destination'   — away, and the place could be put on a map
 *   'home'          — at home
 *   'home-fallback' — away, but nowhere nameable, so these are HOME's numbers
 *
 * A fallback is not a silent substitution: `city` always names the place the
 * numbers actually describe, and both renderers are required to print the
 * explanatory sentence alongside them. Numbers without that sentence would be
 * indistinguishable from the original bug — Virginia weather for a weekend in
 * Tampa.
 *
 * Returns null only when there is genuinely nothing to show, and every such
 * exit logs its own reason via bail().
 *
 * @param {Object} locationPlan - from getWeekendLocationPlan_()
 * @returns {{sat, sun}|null} each day carrying {city, away, basis, tripLabel}
 */
function getWeekendWeather_(locationPlan) {
  // One greppable prefix for every way this can come back empty. Before this,
  // five different failures all surfaced as the same "weatherData=null".
  function bail(why) {
    Logger.log('getWeekendWeather_: no weather — ' + why);
    return null;
  }
  try {
    var apiKey = PropertiesService.getScriptProperties().getProperty('WEATHER_API_KEY');
    if (!apiKey)       return bail('WEATHER_API_KEY script property is not set');
    if (!locationPlan) return bail('no location plan was built');

    var tz  = Session.getScriptTimeZone();
    var sat = computeNextSaturday_(new Date());
    var sun = new Date(sat.getTime() + 86400000);
    var satStr = Utilities.formatDate(sat, tz, 'yyyy-MM-dd');
    var sunStr = Utilities.formatDate(sun, tz, 'yyyy-MM-dd');

    var home = locationPlan.home || null;

    // Which place's numbers a day gets, and on what basis. An away day that
    // could not be placed falls back to home rather than showing nothing.
    function basisFor(day) {
      if (!day) return null;
      if (day.geocoded && day.coords)          return { place: day,  basis: day.away ? 'destination' : 'home' };
      if (home && home.geocoded && home.coords) return { place: home, basis: day.away ? 'home-fallback' : 'home' };
      return null;
    }

    // One forecast per DISTINCT place, keyed on COORDINATES rather than city
    // name: an unresolved day has city '', so two of them would collide on the
    // same key and silently share one forecast.
    var byCoords = {};
    function forecastFor(place) {
      if (!place || !place.coords) return null;
      var key = place.coords.lat + ',' + place.coords.lon;
      if (byCoords.hasOwnProperty(key)) return byCoords[key];
      var url = 'https://api.openweathermap.org/data/2.5/forecast?' +
                'lat=' + place.coords.lat + '&lon=' + place.coords.lon +
                '&appid=' + encodeURIComponent(apiKey) +
                '&units=imperial&cnt=40';
      var r = fetchWithHealth_('openweathermap', url);
      var parsed = null;
      if (r) {
        try {
          var d = JSON.parse(r.getContentText());
          if (d && d.list && d.list.length) parsed = d;
        } catch (pe) { Logger.log('getWeekendWeather_: parse — ' + pe.message); }
      }
      byCoords[key] = parsed;
      return parsed;
    }

    var satRes = basisFor(locationPlan.sat);
    var sunRes = basisFor(locationPlan.sun);
    if (!satRes && !sunRes) {
      return bail('no geocodable place for either day — home ' +
                  (home ? 'did not geocode' : 'was not carried on the plan'));
    }

    var satData = satRes ? forecastFor(satRes.place) : null;
    var sunData = sunRes ? forecastFor(sunRes.place) : null;
    if (!satData && !sunData) {
      return bail('forecast fetch or parse failed for both days (sat=' +
                  ((satRes && satRes.place.city) || 'n/a') + ', sun=' +
                  ((sunRes && sunRes.place.city) || 'n/a') + ')');
    }

    function entriesFor(data, dayStr) {
      if (!data) return [];
      var out = [];
      data.list.forEach(function(entry) {
        if (Utilities.formatDate(new Date(entry.dt * 1000), tz, 'yyyy-MM-dd') === dayStr) out.push(entry);
      });
      return out;
    }
    var satEntries = entriesFor(satData, satStr);
    var sunEntries = entriesFor(sunData, sunStr);

    if (satEntries.length === 0 && sunEntries.length === 0) {
      // The 5-day horizon. cnt=40 × 3h reaches ~120h, so a run on a Sunday or
      // Monday asks for a Saturday 6–7 days out and gets a forecast that simply
      // does not cover it. Silent until now, and indistinguishable from a dead
      // API key.
      return bail('the forecast held no entries for ' + satStr + ' or ' + sunStr +
                  ' — the weekend is probably outside the 5-day window');
    }

    function closestToHour(entries, targetHour) {
      if (!entries || entries.length === 0) return null;
      var best = entries[0], bestDiff = 999;
      entries.forEach(function(e) {
        var h = parseInt(Utilities.formatDate(new Date(e.dt * 1000), tz, 'H'), 10);
        var diff = Math.abs(h - targetHour);
        if (diff < bestDiff) { bestDiff = diff; best = e; }
      });
      return best;
    }

    var result = { sat: null, sun: null };

    if (satEntries.length > 0) {
      var satNoon    = closestToHour(satEntries, 12);
      var satEarly   = closestToHour(satEntries, 9);
      var satEvening = closestToHour(satEntries, 18);
      if (satNoon) {
        var satTemp   = Math.round(satNoon.main.temp);
        var satFeels  = Math.round(satNoon.main.feels_like);
        var satCond   = (satNoon.weather && satNoon.weather[0]) ? satNoon.weather[0].main : '';
        var satNote   = '';
        if (satEarly) {
          var earlyTemp = Math.round(satEarly.main.temp);
          var earlyRain = Math.round((satEarly.pop || 0) * 100);
          if (earlyTemp >= 90 || earlyRain >= 30) satNote = 'Better in the morning';
        }
        if (satEvening) {
          var eveRain = Math.round((satEvening.pop || 0) * 100);
          if (eveRain < 20) satNote = satNote ? satNote + ' · Evening clears' : 'Evening clears';
        }
        // city is the place these numbers DESCRIBE — home on a fallback, never
        // '' and never the trip label.
        result.sat = { temp: satTemp, feelsLike: satFeels, condition: satCond, note: satNote,
                       parts: { am: wotPart_(closestToHour(satEntries, 10)), pm: wotPart_(closestToHour(satEntries, 15)), day: wotPart_(satNoon) },
                       city: (satRes && satRes.place.city) || '', away: !!locationPlan.sat.away,
                       basis: satRes ? satRes.basis : 'home',
                       tripLabel: locationPlan.sat.tripLabel || '' };
      }
    }

    if (sunEntries.length > 0) {
      var sunNoon      = closestToHour(sunEntries, 12);
      var sunAfternoon = closestToHour(sunEntries, 15);
      if (sunNoon) {
        var sunTemp   = Math.round(sunNoon.main.temp);
        var sunFeels  = Math.round(sunNoon.main.feels_like);
        var sunCond   = (sunNoon.weather && sunNoon.weather[0]) ? sunNoon.weather[0].main : '';
        var sunStorm  = '';
        if (sunAfternoon) {
          var aftRain = Math.round((sunAfternoon.pop || 0) * 100);
          if (aftRain >= 40) sunStorm = 'Storms likely after 2pm — morning is the outdoor window';
          else if (aftRain >= 20) sunStorm = 'Possible afternoon showers';
        }
        result.sun = { temp: sunTemp, feelsLike: sunFeels, condition: sunCond, stormNote: sunStorm,
                       parts: { am: wotPart_(closestToHour(sunEntries, 10)), pm: wotPart_(closestToHour(sunEntries, 15)), day: wotPart_(sunNoon) },
                       city: (sunRes && sunRes.place.city) || '', away: !!locationPlan.sun.away,
                       basis: sunRes ? sunRes.basis : 'home',
                       tripLabel: locationPlan.sun.tripLabel || '' };
      }
    }

    if (!result.sat && !result.sun) {
      return bail('forecast entries were present but held no usable midday reading');
    }
    // Sunset for the header (Dec 31): the forecast's city block, Sunday's place first, in that place's own time.
    try { var ssCity = ((sunData && sunData.city) || (satData && satData.city)) || null; result.sunset = ssCity ? wotSunset_(ssCity.sunset, ssCity.timezone) : ''; } catch (ssErr) { result.sunset = ''; }
    Logger.log('getWeekendWeather_: sat=' +
               (result.sat ? result.sat.city + '/' + result.sat.basis : 'none') + ', sun=' +
               (result.sun ? result.sun.city + '/' + result.sun.basis : 'none'));
    return result;
  } catch (e) {
    return bail('threw: ' + e.message);
  }
}

/**
 * Fetches raw local-events search candidates via doWebSearch_() for Claude to
 * curate — this does NOT decide what's a real event vs. a listing/aggregator
 * page. A string heuristic used to try that here and consistently let junk
 * through (a category page reads as clean prose — no markdown, no special
 * characters — right up until you realize it's not describing one specific
 * event). Claude, given these raw candidates plus the actual weekend dates,
 * is far better at that judgment; see buildWeekendPlannerPrompt_'s
 * "LOCAL EVENTS THIS WEEKEND" section and the localEvents field it returns.
 *
 * The query is scoped to the actual upcoming weekend's dates (e.g. "August
 * 1-2"), not the literal phrase "this weekend" — that phrase isn't a real
 * date to a search index, so it mostly surfaced evergreen SEO/aggregator
 * pages that happen to use the words "this weekend" in their copy, rather
 * than pages actually about that specific weekend. A dated query biases
 * results toward pages that mention those dates, giving the curation step
 * something real to find when it exists.
 *
 * @param {string} homeCity
 * @param {Date}   today
 * @returns {Array} up to 6 raw candidates: [{ title, snippet, link }]
 */
function searchLocalEvents_(homeCity, today) {
  try {
    if (!homeCity) return [];
    var tz  = Session.getScriptTimeZone();
    var sat = computeNextSaturday_(today || new Date());
    var sun = new Date(sat.getTime() + 86400000);
    var dateRange = (sat.getMonth() === sun.getMonth())
      ? Utilities.formatDate(sat, tz, 'MMMM d') + '-' + Utilities.formatDate(sun, tz, 'd')
      : Utilities.formatDate(sat, tz, 'MMMM d') + '-' + Utilities.formatDate(sun, tz, 'MMMM d');
    var raw = doWebSearch_('events in ' + homeCity + ' ' + dateRange, 6);
    if (!raw || raw.length === 0) return [];

    return raw.map(function(r) {
      return {
        title:   String(r.title   || '').replace(/\s+/g, ' ').trim().substring(0, 150),
        snippet: String(r.snippet || '').replace(/\s+/g, ' ').trim().substring(0, 300),
        link:    String(r.link    || '').trim(),
      };
    }).filter(function(r) { return !!r.title; });
  } catch (e) {
    Logger.log('searchLocalEvents_ error: ' + e.message);
    return [];
  }
}

/**
 * Checks whether last week's suggested activities appeared on the prior weekend's calendar.
 * Returns a carry-forward string for activities with no calendar match, or null if all matched.
 *
 * @returns {string|null}
 */
function getCarryForwardNote_() {
  try {
    var history = readPlannerHistory_();
    if (!history || history.length === 0) return null;

    var priorActivities = (history[0].activities || []).filter(function(a) { return !!a; });
    if (priorActivities.length === 0) return null;

    // Scan the prior weekend's calendar (last Saturday + Sunday)
    var tz = Session.getScriptTimeZone();
    var thisSat  = computeNextSaturday_(new Date());
    var priorSat = new Date(thisSat.getTime() - 7 * 24 * 60 * 60 * 1000);
    var priorMon = new Date(priorSat.getTime() + 2 * 24 * 60 * 60 * 1000);
    priorMon.setHours(0, 0, 0, 0);

    var calTitles = [];
    CalendarApp.getAllCalendars().forEach(function(cal) {
      try {
        cal.getEvents(priorSat, priorMon).forEach(function(ev) {
          var t = (ev.getTitle() || '').toLowerCase().trim();
          if (t) calTitles.push(t);
        });
      } catch (e) { /* skip inaccessible calendars */ }
    });

    var missed = priorActivities.filter(function(activity) {
      var actLower = activity.toLowerCase().trim();
      return !calTitles.some(function(calTitle) {
        return calTitle.indexOf(actLower) !== -1 || actLower.indexOf(calTitle) !== -1;
      });
    });

    return wkCarryLine_(missed);
  } catch (e) {
    Logger.log('getCarryForwardNote_ error: ' + e.message);
    return null;
  }
}

/** Chores and errands the AI sometimes lists as "activities": never a missed outing. */
var WKND_NOT_OUTING_ = /\b(trash|recycl\w*|water(ing)? (the )?plants?|plant watering|laundry|chores?|clean\w*|grocer\w*|packing|pack for|takeout|take-out|dinner in|coffee|errands?|tasks?|discovery)\b/i;

/**
 * Pure: last week in one line — only an outing that didn't happen, the first one.
 * missed: suggested last week, not on the calendar. → '' when none is an outing.
 */
function wkCarryLine_(missed) {
  var outing = (missed || []).filter(function(a) { return a && !WKND_NOT_OUTING_.test(String(a)); })[0];
  return outing ? 'Last week’s ' + String(outing).trim() + ' didn’t happen. Worth another look if it still appeals.' : null;
}

/**
 * Pure: the box that frames a weekend on a trip. day: meTripToday_ for Saturday; purpose:
 * tripDetails_; rows: the trip's Itinerary rows; iso: value → 'yyyy-MM-dd'.
 * → {title, lines:[], quote} or null.
 */
function wkTripBox_(day, purpose, rows, satIso, sunIso, iso) {
  if (!day) return null;
  var d1 = day.day, d2 = sunIso <= day.end ? day.day + 1 : day.day;
  var title = '✈️ ' + day.city + ', ' + (d2 > d1 ? 'days ' + d1 + '–' + d2 : 'day ' + d1) + ' of ' + day.of;
  var lines = [], p = purpose || {};
  if (/working/i.test(p.context || '')) lines.push('Working trip: weekdays are work, so the weekend is your free time');
  else if (/business/i.test(p.context || '')) lines.push('Business trip: work comes first');
  var stay = /^(hotel|arranged_stay|stay|airbnb|rental|lodging)$/i, move = /^(flight|train|bus|car|car_rental|transfer|ferry|drive|road_trip|parking)$/i;
  var plans = (rows || []).filter(function(r) { var t = String(r[2] || '').trim(); return t && !stay.test(t) && !move.test(t); });
  var weekend = plans.filter(function(r) { var x = iso(r[4]); return x === satIso || x === sunIso; });
  if (!weekend.length) lines.push('Nothing planned yet for either day');
  var next = plans.filter(function(r) { return iso(r[4]) > sunIso; }).sort(function(a, b) { return iso(a[4]) < iso(b[4]) ? -1 : 1; })[0];
  if (next) {
    var nd = iso(next[4]), dt = new Date(+nd.slice(0, 4), +nd.slice(5, 7) - 1, +nd.slice(8, 10));
    lines.push('Next fixed thing: ' + String(next[3] || '').trim() + ', ' + ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dt.getDay()] + ' ' +
      ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][dt.getMonth()] + ' ' + dt.getDate());
  }
  var notes = String(p.notes || '').trim();
  return { title: title, lines: lines, quote: notes ? (notes.length > 160 ? notes.slice(0, 157) + '…' : notes) : '' };
}

/**
 * The memo's time off: each person's days left to use by Dec 31 (Nov–Dec), then up to two
 * long-weekend ideas from the PTO plan. Weekly here, instead of every morning (#279).
 * → [{who, text}] (who: a name for the person chip, or '').
 */
function wkTimeOff_() {
  var out = [];
  if (typeof ptsToday_ !== 'function') return out;
  var today = ptsToday_(), m = today.slice(5, 7), st = ptsSettingsRead_();
  if (m === '11' || m === '12') {
    try { ptsUseItCard_(today, st).people.forEach(function(r) { if (r.total) out.push({ who: r.name, text: r.total + ' vacation day' + (r.total === 1 ? '' : 's') + ' to use by Dec 31' }); }); } catch (e) {}
  }
  try {
    var y = Number(today.slice(0, 4)), inputs = ptsInputs_(m === '11' || m === '12' ? y + 1 : y, today, st);
    ptsPlan_(inputs).picks.filter(function(c) { return c.status === 'suggested'; }).slice(0, 2).forEach(function(c) {
      out.push({ who: '', text: String(ptsEmailLine_(c)).replace(/<[^>]+>/g, '').replace(/&amp;/g, '&') });
    });
  } catch (e) {}
  return out;
}

/** Pure: a person chip — "A · Ahmed" as a small filled pill. */
function wkChip_(name) {
  var n = String(name || '').trim();
  if (!n) return '';
  var v = /^v/i.test(n);
  return '<span style="display:inline-block;background:' + (v ? '#f3e8f7' : '#e6eefb') + ';color:' + (v ? '#6b2d82' : '#1f3f7a') +
    ';font-size:11px;font-weight:700;border-radius:999px;padding:1px 8px 1px 2px;margin-right:6px;white-space:nowrap;">' +
    '<span style="display:inline-block;width:16px;height:16px;line-height:16px;text-align:center;border-radius:50%;background:' + (v ? '#6b2d82' : '#1f3f7a') +
    ';color:#fff;font-size:10px;margin-right:4px;">' + escapeHtmlWknd_(n.charAt(0).toUpperCase()) + '</span>' + escapeHtmlWknd_(n) + '</span>';
}

/**
 * Reads the Important Dates sheet and returns entries falling within the next N days.
 * Sorted by ascending date.
 *
 * @param {number} days
 * @returns {Array} [{ dateLabel, label, person, daysAway }]
 */
/**
 * Adapts the canonical getUpcomingImportantDates_() (ImportantDates.js) to the
 * { date, dateLabel, label, person, daysAway } shape formatRadarBlock_() expects.
 *
 * WeekendPlanner.js used to carry its own divergent reimplementation of
 * getUpcomingImportantDates_ — same name as the one in ImportantDates.js, a
 * silent collision in GAS's shared global namespace (undefined behavior over
 * which one actually ran). That copy also always treated every date as
 * year-agnostic recurring MM-DD, silently discarding the year on any
 * one-time YYYY-MM-DD entry. Deleted in favor of this thin adapter over the
 * one real implementation.
 *
 * @param {number} daysAhead
 * @returns {Array} [{ date, dateLabel, label, person, daysAway }]
 */
function getRadarDatesForWeekendMemo_(daysAhead) {
  var tz    = Session.getScriptTimeZone();
  var today = new Date();
  today.setHours(0, 0, 0, 0);
  return getUpcomingImportantDates_(daysAhead).map(function(e) {
    // getUpcomingImportantDates_ returns the RAW sheet cell in e['Date'] (often
    // just "MM-DD" with no year), not the resolved target date — parsing that
    // directly is a trap: new Date('08-02') silently resolves to year 2001 in
    // this runtime rather than throwing. Reconstruct the real date from
    // daysUntil instead, using the exact arithmetic the source already used.
    var date = new Date(today.getTime() + e['daysUntil'] * 86400000);
    return {
      date:      date,
      dateLabel: Utilities.formatDate(date, tz, 'MMM d'),
      label:     String(e['Label']  || '').trim(),
      person:    String(e['Person'] || '').trim(),
      daysAway:  e['daysUntil'],
    };
  });
}

// ============================================================
// PLAIN-TEXT SECTION FORMATTERS
// ============================================================

/**
 * @param {{sat, sun}|null} weatherData
 * @returns {string}
 */
/**
 * The sentence that has to accompany home-fallback numbers.
 *
 * THIS IS NOT DECORATION. A fallback cell reading "SATURDAY · FAIRFAX, VA ·
 * 61°F" on a weekend spent elsewhere is pixel-identical to the bug that started
 * all this — Virginia weather for a weekend in Tampa. The numbers are only
 * honest while this sentence is next to them, so both renderers call it and a
 * test asserts neither ships the numbers without it.
 *
 * Written as plain prose in the second person: it lands in a warm personal
 * email, not a log. No brackets, no "note:", no "unavailable".
 *
 * @returns {string} '' when no day fell back
 */
function weatherFallbackSentence_(weatherData) {
  if (!weatherData) return '';
  var s = weatherData.sat, u = weatherData.sun;
  var satBack = !!(s && s.basis === 'home-fallback');
  var sunBack = !!(u && u.basis === 'home-fallback');
  if (!satBack && !sunBack) return '';

  var label = (satBack && s.tripLabel) || (sunBack && u.tripLabel) || '';
  var trip  = label ? ' for ' + label : '';

  if (satBack && sunBack) {
    return 'You’re away' + trip + ' this weekend and I couldn’t work out where, ' +
           'so these are home’s numbers.';
  }
  var day = satBack ? 'Saturday' : 'Sunday';
  return day + '’s figures are for home — you’re away' + trip +
         ' and I couldn’t work out where.';
}

function formatWeatherBlock_(weatherData) {
  if (!weatherData) return '';
  var lines = [];
  if (weatherData.sat) {
    var s    = weatherData.sat;
    // The city is named even at home. "SAT · 78°F" was ambiguous whether or not
    // a trip was involved, and a label that appears only when travelling is one
    // you cannot trust when it is absent.
    var line = 'SAT · ' + (s.city ? s.city + ' · ' : '') + s.temp + '°F';
    if (s.condition) line += ' · ' + s.condition;
    if (s.feelsLike && s.feelsLike !== s.temp) line += ' · Feels like ' + s.feelsLike + '°';
    if (s.note) line += ' · ' + s.note;
    lines.push(line);
  }
  if (weatherData.sun) {
    var u    = weatherData.sun;
    var ul   = 'SUN · ' + (u.city ? u.city + ' · ' : '') + u.temp + '°F';
    if (u.condition) ul += ' · ' + u.condition;
    if (u.feelsLike && u.feelsLike !== u.temp) ul += ' · Feels like ' + u.feelsLike + '°';
    if (u.stormNote) ul += ' · ' + u.stormNote;
    lines.push(ul);
  }
  if (!lines.length) return '';
  var caveat = weatherFallbackSentence_(weatherData);
  if (caveat) lines.push(caveat);
  return lines.join('\n');
}

/**
 * @param {string|null} carryNote
 * @returns {string}
 */
function formatCarryBlock_(carryNote) {
  if (!carryNote) return '';
  return '↩ Last week: ' + carryNote;
}

/**
 * @param {Array} events — [{ day, title, detail }]
 * @returns {string}
 */
function formatLocalEventsBlock_(events) {
  if (!events || events.length === 0) return '';
  return events.map(function(ev) {
    var line = ev.day + ' · ' + ev.title;
    if (ev.detail) line += '\n     ' + ev.detail;
    return line;
  }).join('\n');
}

/**
 * @param {Array} upcomingDates — [{ dateLabel, label, person, daysAway }]
 * @returns {string}
 */
function formatRadarBlock_(upcomingDates) {
  if (!upcomingDates || upcomingDates.length === 0) return '';
  return upcomingDates.map(function(d) {
    var line = d.dateLabel + ' · ' + d.label;
    if (d.person && d.person.toLowerCase() !== d.label.toLowerCase()) line += ' (' + d.person + ')';
    line += ' · ' + (d.daysAway === 1 ? '1 day out' : d.daysAway + ' days out');
    return line;
  }).join('\n');
}

/**
 * Assembles the full calendar event description by wrapping Claude's prose memo
 * with weather, carry-forward, local events, and radar sections.
 *
 * @param {string}      memo         — Claude's raw memo text
 * @param {Object|null} weatherData  — from getWeekendWeather_()
 * @param {string|null} carryNote    — from getCarryForwardNote_()
 * @param {Array}       localEvents  — curated by Claude, from callClaudeWeekendPlanner_()'s result
 * @param {Array}       radarDates   — from getRadarDatesForWeekendMemo_()
 * @returns {string}
 */
function assembleWeekendMemoText_(memo, weatherData, carryNote, localEvents, radarDates, extras) {
  var parts   = [];
  var divider = '────────────────────────────────';
  extras = extras || {};

  var weatherBlock = formatWeatherBlock_(weatherData);
  if (weatherBlock) parts.push(weatherBlock);

  if (extras.trip) {
    parts.push(extras.trip.title);
    extras.trip.lines.forEach(function(l) { parts.push('  • ' + l); });
    if (extras.trip.quote) parts.push('  From your trip notes: “' + extras.trip.quote + '”');
  }

  var carryBlock = formatCarryBlock_(carryNote);
  if (carryBlock) parts.push(carryBlock);

  if (parts.length > 0) parts.push('');
  parts.push(memo);

  var eventsBlock = formatLocalEventsBlock_(localEvents);
  if (eventsBlock) {
    parts.push('');
    parts.push(divider);
    parts.push('IN THE AREA');
    parts.push(eventsBlock);
  }

  var radarBlock = formatRadarBlock_(radarDates);
  if (radarBlock) {
    parts.push('');
    parts.push(divider);
    parts.push('ON YOUR RADAR · NEXT 3 WEEKS');
    parts.push(radarBlock);
  }

  if ((extras.timeOff || []).length) {
    parts.push('');
    parts.push(divider);
    parts.push('TIME OFF');
    extras.timeOff.forEach(function(x) { parts.push((x.who ? x.who + ' · ' : '') + x.text); });
  }
  if (extras.career) { parts.push(''); parts.push('🧭 ' + extras.career); }

  parts.push('');
  parts.push(divider);
  parts.push('VERA · Chief of Staff');

  return parts.join('\n');
}

// ============================================================
// HTML EMAIL — polished rendering for the Weekend Memo email
// ============================================================
//
// Table-based, fully inline-styled markup — Gmail and Outlook strip or
// ignore CSS custom properties, flexbox/grid, and @media queries in email,
// so this is a deliberately different (safer) approach from a web artifact:
// no dark-mode variant, no CSS variables. One considered light palette,
// same structure as the plain-text calendar version (weather, continuity,
// memo, in the area, radar), same content — just rendered richly instead
// of as divider-separated plain text.

var WKND_EMAIL_COLORS_ = {
  ink:        '#1A1A1E',
  inkSoft:    '#72706B',
  canvas:     '#F5F3EF',
  card:       '#FFFFFF',
  accent:     '#2C3E55',
  rule:       '#E0DBD3',
  badgeBg:    '#EDE8DF',
  badgeText:  '#6B5C47',
  warn:       '#7A4F1E',
  carryBg:    '#FAF8F5',
  carryBorder:'#B8A99A',
};

/** Escapes text for safe inclusion in HTML — every piece of live content (memo prose, search results, sheet data) passes through this. */
function escapeHtmlWknd_(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Human-readable capacity badge text. Only shown for the four states that
 * are actually atypical — an ordinary open/light weekend gets no badge,
 * matching the mockup's use of the badge to flag something worth knowing,
 * not to label every weekend.
 * @param {Object} weekendCapacity — from classifyWeekend_()
 * @returns {string} badge text, or '' for open/light weekends
 */
function capacityBadgeLabel_(weekendCapacity) {
  if (!weekendCapacity) return '';
  switch (weekendCapacity.type) {
    // 'away' is a weekend a trip COVERS; 'traveling' is one already under way.
    // Both are worth a badge — omitting 'away' left a travel weekend looking
    // like any other.
    case 'away':
      return weekendCapacity.awayLabel ? 'Away — ' + weekendCapacity.awayLabel : 'Away';
    case 'traveling':      return 'Traveling';
    case 'pre_major_trip':
      return 'Trip in ' + weekendCapacity.preTripDaysAway +
             (weekendCapacity.preTripDaysAway === 1 ? ' day' : ' days');
    case 'house_guests':
      return weekendCapacity.houseGuestDetail
        ? 'House Guests (' + weekendCapacity.houseGuestDetail + ')'
        : 'House Guests';
    case 'busy':           return weekendCapacity.eventCount + ' events on the calendar';
    default:                return '';
  }
}

function htmlSectionLabel_(text) {
  return '<div style="font-size:10px;letter-spacing:0.15em;text-transform:uppercase;color:' +
    WKND_EMAIL_COLORS_.inkSoft + ';font-weight:600;margin-bottom:10px;">' + escapeHtmlWknd_(text) + '</div>';
}

function htmlDivider_() {
  return '<tr><td style="padding:0 24px;"><div style="border-top:1px solid ' + WKND_EMAIL_COLORS_.rule + ';margin:22px 0;"></div></td></tr>';
}

/** @param {{sat,sun}|null} weatherData @returns {string} '' or a full <tr> row */
function htmlWeatherBlock_(weatherData) {
  if (!weatherData || (!weatherData.sat && !weatherData.sun)) return '';
  var c = WKND_EMAIL_COLORS_;

  function dayCell(label, d) {
    if (!d) return '<td style="padding:12px 16px;"></td>';
    // The city sits in the day label — "SATURDAY · TAMPA, FL". Shown even at
    // home: a number with no place was ambiguous whether or not a trip was
    // involved, and a label that appears only when travelling is one you cannot
    // trust when it is missing.
    var heading = label + (d.city ? ' · ' + d.city : '');
    var lines =
      '<div style="font-size:10px;letter-spacing:0.1em;text-transform:uppercase;color:' + c.inkSoft + ';margin-bottom:4px;">' + escapeHtmlWknd_(heading) + '</div>' +
      '<div style="font-size:24px;font-weight:700;color:' + c.accent + ';line-height:1.1;">' + escapeHtmlWknd_(d.temp) + '&deg;F</div>' +
      (d.condition ? '<div style="font-size:12px;color:' + c.ink + ';margin-top:3px;">' + escapeHtmlWknd_(d.condition) +
        (d.feelsLike && d.feelsLike !== d.temp ? ' &middot; Feels like ' + escapeHtmlWknd_(d.feelsLike) + '&deg;' : '') + '</div>' : '') +
      (d.note ? '<div style="font-size:11px;color:' + c.inkSoft + ';margin-top:4px;font-style:italic;">' + escapeHtmlWknd_(d.note) + '</div>' : '') +
      (d.stormNote ? '<div style="font-size:11px;color:' + c.warn + ';margin-top:4px;font-style:italic;">' + escapeHtmlWknd_(d.stormNote) + '</div>' : '');
    return '<td width="50%" style="padding:12px 16px;">' + lines + '</td>';
  }

  // The fallback sentence ships INSIDE the same cell as the numbers, so there
  // is no layout in which one appears without the other.
  var caveat = weatherFallbackSentence_(weatherData);
  var caveatHtml = caveat
    ? '<div style="font-size:11px;color:' + c.inkSoft + ';margin-top:8px;font-style:italic;">' +
      escapeHtmlWknd_(caveat) + '</div>'
    : '';

  return '<tr><td style="padding:20px 24px 0;">' +
    '<table width="100%" cellpadding="0" cellspacing="0" style="background:' + c.badgeBg + ';border-radius:3px;"><tr>' +
    dayCell('Saturday', weatherData.sat) +
    '<td width="1" style="background:' + c.rule + ';"></td>' +
    dayCell('Sunday', weatherData.sun) +
    '</tr></table>' + caveatHtml + '</td></tr>';
}

/** The box that frames a weekend on a trip (wkTripBox_). @returns {string} '' or a full <tr> row */
function htmlTripBox_(box) {
  if (!box) return '';
  var c = WKND_EMAIL_COLORS_;
  return '<tr><td style="padding:16px 24px 0;"><div style="background:#EEF2F8;border-left:3px solid ' + c.accent + ';border-radius:0 3px 3px 0;padding:12px 14px;">' +
    '<div style="font-size:14px;font-weight:700;color:' + c.accent + ';">' + escapeHtmlWknd_(box.title) + '</div>' +
    (box.lines.length ? '<ul style="margin:6px 0 0;padding-left:18px;font-size:13px;color:' + c.ink + ';line-height:1.6;">' +
      box.lines.map(function(l) { return '<li>' + escapeHtmlWknd_(l) + '</li>'; }).join('') + '</ul>' : '') +
    (box.quote ? '<div style="font-size:12px;color:' + c.inkSoft + ';margin-top:6px;font-style:italic;">From your trip notes: “' + escapeHtmlWknd_(box.quote) + '”</div>' : '') +
    '</div></td></tr>';
}

/** Time off, with a person chip each (wkTimeOff_). @returns {string} '' or a full <tr> row */
function htmlTimeOffBlock_(items) {
  if (!items || !items.length) return '';
  var c = WKND_EMAIL_COLORS_;
  return '<tr><td style="padding:22px 24px 0;">' + htmlSectionLabel_('Time off') +
    items.map(function(x) {
      var t = escapeHtmlWknd_(x.text).replace(/(by Dec 31)/, '<span style="background:#fff3d6;color:#8a5a00;font-weight:700;border-radius:3px;padding:0 3px;">$1</span>');
      return '<div style="font-size:14px;color:' + c.ink + ';line-height:1.5;padding:6px 0;border-bottom:1px solid ' + c.rule + ';">' + wkChip_(x.who) + t + '</div>';
    }).join('') + '</td></tr>';
}

/** @param {string|null} carryNote @returns {string} '' or a full <tr> row */
function htmlCarryBlock_(carryNote) {
  if (!carryNote) return '';
  var c = WKND_EMAIL_COLORS_;
  return '<tr><td style="padding:16px 24px 0;">' +
    '<div style="border-left:2px solid ' + c.carryBorder + ';background:' + c.carryBg + ';padding:10px 12px;border-radius:0 2px 2px 0;">' +
    '<span style="font-size:10px;letter-spacing:0.1em;text-transform:uppercase;font-weight:600;color:' + c.inkSoft + ';">&#8617; Last week</span>' +
    '<div style="font-size:12.5px;color:' + c.inkSoft + ';line-height:1.55;margin-top:4px;">' + escapeHtmlWknd_(carryNote) + '</div>' +
    '</div></td></tr>';
}

/** @param {string} memo — Claude's raw memo text, paragraphs separated by blank lines */
function htmlMemoBlock_(memo) {
  var c = WKND_EMAIL_COLORS_;
  var paragraphs = String(memo || '').split(/\n\s*\n/).map(function(p) { return p.trim(); }).filter(Boolean);
  var html = paragraphs.map(function(p) {
    return '<p style="margin:0 0 16px;font-family:Georgia,\'Times New Roman\',serif;font-size:15.5px;line-height:1.75;color:' +
      c.ink + ';">' + escapeHtmlWknd_(p) + '</p>';
  }).join('');
  return '<tr><td style="padding:22px 24px 0;">' + htmlSectionLabel_('Memo') + html + '</td></tr>';
}

/** @param {Array} events — [{ day, title, detail }] from searchLocalEvents_() @returns {string} '' or a full <tr> row */
function htmlLocalEventsBlock_(events) {
  if (!events || events.length === 0) return '';
  var c = WKND_EMAIL_COLORS_;
  var rows = events.map(function(ev, i) {
    var last = i === events.length - 1;
    return '<tr>' +
      '<td width="40" valign="top" style="padding:10px 0;border-bottom:' + (last ? 'none' : '1px solid ' + c.rule) + ';font-size:11px;font-weight:700;color:' + c.accent + ';letter-spacing:0.04em;text-transform:uppercase;">' + escapeHtmlWknd_(ev.day) + '</td>' +
      '<td valign="top" style="padding:10px 0;border-bottom:' + (last ? 'none' : '1px solid ' + c.rule) + ';">' +
        '<div style="font-size:14px;color:' + c.ink + ';font-weight:500;line-height:1.4;">' + escapeHtmlWknd_(ev.title) + '</div>' +
        (ev.detail ? '<div style="font-size:12px;color:' + c.inkSoft + ';margin-top:2px;">' + escapeHtmlWknd_(ev.detail) + '</div>' : '') +
      '</td></tr>';
  }).join('');
  return '<tr><td style="padding:22px 24px 0;">' + htmlSectionLabel_('In the Area') +
    '<table width="100%" cellpadding="0" cellspacing="0">' + rows + '</table></td></tr>';
}

/** @param {Array} dates — [{ dateLabel, label, person, daysAway }] from getRadarDatesForWeekendMemo_() @returns {string} '' or a full <tr> row */
function htmlRadarBlock_(dates) {
  if (!dates || dates.length === 0) return '';
  var c = WKND_EMAIL_COLORS_;
  var rows = dates.map(function(d, i) {
    var last = i === dates.length - 1;
    // The person leads, in bold: "Thelma’s birthday", not "Birthday (Thelma)" (#279).
    var named = d.person && d.person.toLowerCase() !== d.label.toLowerCase();
    var what = named && /^(birthday|anniversary)$/i.test(d.label)
      ? '<strong>' + escapeHtmlWknd_(d.person) + '</strong>’s ' + escapeHtmlWknd_(d.label.toLowerCase())
      : escapeHtmlWknd_(d.label) + (named ? ' · <strong>' + escapeHtmlWknd_(d.person) + '</strong>' : '');
    var daysText = d.daysAway === 0 ? 'today' : d.daysAway === 1 ? '1 day out' : d.daysAway + ' days out';
    var wd = d.date instanceof Date ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.date.getDay()] : '';
    return '<tr>' +
      '<td width="64" valign="top" style="padding:9px 10px 9px 0;border-bottom:' + (last ? 'none' : '1px solid ' + c.rule) + ';white-space:nowrap;">' +
        (wd ? '<div style="font-size:10px;letter-spacing:0.06em;text-transform:uppercase;color:' + c.inkSoft + ';">' + wd + '</div>' : '') +
        '<div style="font-size:14px;font-weight:700;color:' + c.accent + ';">' + escapeHtmlWknd_(d.dateLabel) + '</div></td>' +
      '<td valign="top" style="padding:9px 0;border-bottom:' + (last ? 'none' : '1px solid ' + c.rule) + ';">' +
        '<div style="font-size:14px;color:' + c.ink + ';font-weight:500;">' + what + '</div>' +
        '<div style="font-size:12px;color:' + c.inkSoft + ';margin-top:2px;">' + daysText + '</div>' +
      '</td></tr>';
  }).join('');
  return '<tr><td style="padding:22px 24px 0;">' + htmlSectionLabel_('On Your Radar · next 3 weeks') +
    '<table width="100%" cellpadding="0" cellspacing="0">' + rows + '</table></td></tr>';
}

/**
 * Assembles the full HTML email body — same content and structure as
 * assembleWeekendMemoText_ (weather, continuity, memo, in the area, radar),
 * rendered richly instead of as plain divider-separated text. Includes a
 * link back to the calendar event, which holds the same content in plain
 * text form as a self-contained record.
 *
 * @param {string}      memo            Claude's raw memo text
 * @param {Object|null} weatherData     from getWeekendWeather_()
 * @param {string|null} carryNote       from getCarryForwardNote_()
 * @param {Array}       localEvents     curated by Claude, from callClaudeWeekendPlanner_()'s result
 * @param {Array}       radarDates      from getRadarDatesForWeekendMemo_()
 * @param {Object}      weekendCapacity from classifyWeekend_()
 * @param {Date}        saturdayDate    the upcoming Saturday
 * @param {string|null} calendarLink    htmlLink from createWeekendMemoEvent_(), or null
 * @returns {string} full HTML document
 */
function buildWeekendMemoHtml_(memo, weatherData, carryNote, localEvents, radarDates, weekendCapacity, saturdayDate, calendarLink, extras) {
  var c  = WKND_EMAIL_COLORS_;
  extras = extras || {};
  var tz = Session.getScriptTimeZone();
  var sundayDate = new Date(saturdayDate.getTime() + 86400000);
  var dateRange  = Utilities.formatDate(saturdayDate, tz, 'MMM d') + '&ndash;' + Utilities.formatDate(sundayDate, tz, 'd');
  var badge      = capacityBadgeLabel_(weekendCapacity);

  var rows = [];

  // Masthead
  rows.push(
    '<tr><td style="padding:0 24px 14px;border-bottom:1.5px solid ' + c.accent + ';">' +
    '<table width="100%" cellpadding="0" cellspacing="0"><tr>' +
    '<td style="font-family:Georgia,\'Times New Roman\',serif;font-size:21px;letter-spacing:0.1em;color:' + c.accent + ';text-transform:uppercase;">VERA</td>' +
    '<td align="right" style="font-size:11px;letter-spacing:0.13em;text-transform:uppercase;color:' + c.inkSoft + ';">Weekend Memo</td>' +
    '</tr></table></td></tr>'
  );

  // Meta row — date + optional capacity badge
  rows.push(
    '<tr><td style="padding:18px 24px 0;font-size:13px;font-weight:600;letter-spacing:0.03em;color:' + c.ink + ';">' +
    'Saturday &ndash; Sunday &middot; ' + dateRange +
    (badge ? '&nbsp;&nbsp;<span style="font-size:11px;letter-spacing:0.07em;text-transform:uppercase;background:' +
      c.badgeBg + ';color:' + c.badgeText + ';padding:3px 9px;border-radius:2px;font-weight:500;">' + escapeHtmlWknd_(badge) + '</span>' : '') +
    '</td></tr>'
  );

  rows.push(htmlWeatherBlock_(weatherData));
  rows.push(htmlTripBox_(extras.trip));
  rows.push(htmlCarryBlock_(carryNote));
  rows.push(htmlMemoBlock_(memo));

  var eventsBlock = htmlLocalEventsBlock_(localEvents);
  if (eventsBlock) { rows.push(htmlDivider_()); rows.push(eventsBlock); }

  var radarBlock = htmlRadarBlock_(radarDates);
  if (radarBlock) { rows.push(htmlDivider_()); rows.push(radarBlock); }

  var offBlock = htmlTimeOffBlock_(extras.timeOff);
  if (offBlock) { rows.push(htmlDivider_()); rows.push(offBlock); }
  if (extras.career) rows.push('<tr><td class="wk-career" style="padding:18px 24px 0;font-size:14px;color:' + c.ink + ';">🧭 ' + escapeHtmlWknd_(extras.career) + '</td></tr>');

  // Calendar link
  if (calendarLink) {
    rows.push(
      '<tr><td style="padding:26px 24px 0;">' +
      '<a href="' + calendarLink + '" style="display:inline-block;background:' + c.accent +
      ';color:' + c.canvas + ';font-size:13px;font-weight:600;letter-spacing:0.03em;padding:10px 20px;border-radius:3px;text-decoration:none;">' +
      'View on your calendar &rarr;</a></td></tr>'
    );
  }

  // Footer
  rows.push(
    '<tr><td style="padding:28px 24px 32px;border-top:1px solid ' + c.rule + ';margin-top:20px;font-size:11px;color:' +
    c.inkSoft + ';letter-spacing:0.05em;">VERA &middot; Chief of Staff</td></tr>'
  );

  return (
    '<!DOCTYPE html><html><body style="margin:0;padding:0;background:' + c.canvas +
    ';font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Arial,sans-serif;">' +
    '<table width="100%" cellpadding="0" cellspacing="0" style="background:' + c.canvas + ';padding:40px 0;">' +
    '<tr><td align="center">' +
    '<table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:' + c.canvas + ';">' +
    rows.join('') +
    '</table></td></tr></table></body></html>'
  );
}

// ============================================================
// TEST HELPERS — Run from Apps Script editor
// ============================================================

/**
 * Full end-to-end test run.
 * Clears the cooldown entry so the planner fires even if already sent this week.
 */
function testWeekendPlanner() {
  Logger.log('=== testWeekendPlanner: START ===');

  // Clear cooldown so we can re-test without waiting 6 days
  try {
    var sheet = getRemindersMemorySheet_();
    var data  = sheet.getDataRange().getValues();
    for (var i = data.length - 1; i >= 1; i--) {
      if (String(data[i][0] || '').indexOf('weekend_planner') === 0) {
        sheet.deleteRow(i + 1);
        Logger.log('testWeekendPlanner: cleared cooldown row at index ' + i);
      }
    }
  } catch (e) {
    Logger.log('testWeekendPlanner: could not clear cooldown (' + e.message + ') — continuing anyway');
  }

  runWeekendPlanner_();
  Logger.log('=== testWeekendPlanner: END ===');
}

/**
 * Logs the enriched weekend windows without calling Claude.
 */
function testWeekendWindows() {
  Logger.log('=== testWeekendWindows: START ===');
  var cfg     = readPTOConfig_();
  var gapCals = getGapCalendars_(cfg);
  var windows = getWeekendWindows_(gapCals, new Date(), 21);
  if (windows.length === 0) {
    Logger.log('No clear weekend windows found in next 21 days.');
  } else {
    windows.forEach(function(w, i) {
      Logger.log('Window ' + (i + 1) + ': ' + JSON.stringify(w));
    });
  }
  Logger.log('=== testWeekendWindows: END ===');
}

/**
 * Logs the intensity signal without calling Claude.
 */
function testIntensitySignal() {
  Logger.log('=== testIntensitySignal: START ===');
  var flags    = readActiveFlagsForPlanner_();
  var tasks    = getOpenTasks();
  var events   = getUpcomingEvents(7);
  var signal   = computeIntensitySignal_(flags, tasks, events);
  Logger.log('Intensity: ' + JSON.stringify(signal));
  Logger.log('=== testIntensitySignal: END ===');
}

/**
 * Logs the full prompt without calling Claude.
 */
function testWeekendPlannerPrompt() {
  Logger.log('=== testWeekendPlannerPrompt: START ===');
  var today     = new Date();
  var cfg       = readPTOConfig_();
  var gapCals   = getGapCalendars_(cfg);
  var windows   = getWeekendWindows_(gapCals, today, 21);
  var events    = getUpcomingEvents(21);
  var tasks     = getOpenTasks();
  var flags     = readActiveFlagsForPlanner_();
  var intensity = computeIntensitySignal_(flags, tasks, events);
  var goals     = getGoals_();
  var ledger    = getSharedInterestLedger_().slice(0, 15);
  var ptoResult = getPTOEvents_(cfg);
  var ptoStats  = computePTOStats_(ptoResult, cfg, today);

  var prompt = buildWeekendPlannerPrompt_({
    windows: windows, events: events, tasks: tasks,
    intensity: intensity, goals: goals, ledger: ledger,
    ptoStats: ptoStats, today: today,
    travelCtx: getTravelContextForPlanner_(),
    planHistory: readPlannerHistory_(),
  });
  Logger.log('PROMPT (' + prompt.length + ' chars):\n' + prompt);
  Logger.log('=== testWeekendPlannerPrompt: END ===');
}

/**
 * Manually generate this weekend's memo WITHOUT sending it.
 *
 * Run this from the Apps Script editor and read the execution log. It exercises
 * the real pipeline — calendar, trips, the location plan, weather, the web
 * search and one Claude call — then prints the prompt and the finished memo and
 * stops. Nothing is emailed, no calendar event is created, no Slack ping is
 * sent, the cooldown is neither checked nor written, and the anti-repeat
 * planner history is left alone.
 *
 * runWeekendPlanner_ itself ends in an underscore, which keeps it out of the
 * editor's Run menu; this is the handle for it, the way testExplorer() is for
 * runExplorer_().
 *
 * Costs one Claude call per run.
 */
function testWeekendMemo() {
  Logger.log('=== testWeekendMemo (dry run) ===');
  runWeekendPlanner_({ dryRun: true });
  Logger.log('=== testWeekendMemo: END — nothing was sent ===');
}
