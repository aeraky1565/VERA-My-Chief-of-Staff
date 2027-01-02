// ============================================================
// VERA — PTO.js
// PTO Planner — reads Verizon Calendar, computes vacation/personal
// time stats, writes three types of events to the Vera calendar.
//
// HOW TO USE:
//   1. Seed Config tab with pto_* rows (see plan for full list)
//   2. Add PTO events to "Verizon Calendar":
//      - All-day + title contains "Vacation" → vacation days (pool of 20)
//      - All-day + title contains "PTO"      → personal time (8 hrs, pool of 48)
//      - Timed   + title contains "PTO"      → personal hours (actual duration)
//      - All-day + no keyword                → company holiday (auto-detected)
//      - Events matching pto_ignore_keywords (default: "Pay Day") → skipped entirely
//   3. testPTO() — verify stats in Logger
//   4. Push + redeploy WebApp
// ============================================================

// ---- Config -----------------------------------------------------------------

// Day of the month the monthly vacation accrual posts (Jan-Oct only).
//
// One constant rather than a literal at each use site: readPTOConfig_ and
// computeAccrualCapStatus_ each applied their own fallback, so changing the
// date in one place left the other disagreeing with it silently.
//
// A pto_accrual_day row in Config overrides this. That row is not seeded by
// setupVERA, so on a sheet that has never had one added by hand, this value is
// what actually governs.
var PTO_DEFAULT_ACCRUAL_DAY_ = 16;

// Per-execution memo of the Config tab's RAW ROWS. GAS gives every execution a fresh
// global scope, so this lives exactly as long as one run.
//
// The morning run read this full range three times — Weather.js (isTodayOnATrip_, via
// the weather ticker), buildMorningIntelligence_'s travel block, and the guest ticker
// — for a tab that cannot change between them.
//
// ONLY THE ROWS ARE CACHED. Every caller still builds its own object, because the one
// readPTOConfig_ returns holds arrays (milestoneKeywords, travelExtraCalendars,
// guestKeywords) and a single caller among 40-odd that pushed to one would corrupt it
// for every later caller — the same hazard _upcomingTravelCache_'s .slice() prevents.
//
// The WRITERS below deliberately do NOT read through this. They need row indices to
// write back against, and a memo taken before an append would point at the wrong row.
// They read directly and invalidate afterwards.
var _ptoConfigRows_ = null;

/** Drops the row memo. Called by every Config writer. */
function invalidatePTOConfigRows_() {
  _ptoConfigRows_ = null;
}

/**
 * The Config tab's rows, read once per execution.
 * Throws 'Config tab not found' exactly as the readers did inline.
 */
function readPTOConfigRows_() {
  if (_ptoConfigRows_) return _ptoConfigRows_;
  var sheet = getSpreadsheet().getSheetByName(TABS.CONFIG);
  if (!sheet) throw new Error('Config tab not found');
  _ptoConfigRows_ = sheet.getDataRange().getValues();
  return _ptoConfigRows_;
}

/**
 * Reads all pto_* keys from the Config tab.
 * @returns {Object} structured config
 */
function readPTOConfig_() {
  var data    = readPTOConfigRows_();
  var raw     = {};
  var allKeys = {};
  for (var i = 0; i < data.length; i++) {
    var key = String(data[i][0]).trim();
    var val = String(data[i][1]).trim();
    allKeys[key] = val; // keep full key for non-pto_ settings
    if (key.indexOf('pto_') === 0) {
      raw[key.substring(4)] = val; // strip 'pto_' prefix
    }
  }

  return {
    calendarName:      raw['calendar_name']      || 'Verizon Calendar',
    veraCalendarName:  raw['vera_calendar']       || 'Vera',
    vacationDays:      parseInt(raw['vacation_days']  || '20', 10),
    personalHours:     parseInt(raw['personal_hours'] || '48', 10),
    // Personal time that resets each year (the default) or carries over in full (a banked balance).
    personalResets:    !/^(false|no|0)$/i.test(String(raw['personal_resets'] == null ? 'TRUE' : raw['personal_resets']).trim()),
    // The year comes from today's date (PTOYear.js), never from Config: VERA writes pto_year
    // so you can see which year it is on, and a stale row can't hold the tab on an old year.
    year:              typeof ptoYearNow_ === 'function' ? ptoYearNow_() : new Date().getFullYear(),
    rolloverDays:      parseFloat(raw['rollover_days']  || '0') || 0,
    bufferDays:        parseInt(raw['buffer_days']    || '3',  10),
    // Day of month Verizon posts the monthly vacation accrual (Jan-Oct only).
    // Override per household with pto_accrual_day in Config; a row there wins
    // over the default below.
    accrualDay:        parseInt(raw['accrual_day'] || String(PTO_DEFAULT_ACCRUAL_DAY_), 10),
    gapCalendarsRaw:   raw['gap_calendars'] || 'Verizon Calendar,AE&VV - Our Joint Chaos',
    milestoneKeywords: (raw['milestone_keywords'] || 'Wedding,Graduation,Trip,Travel,Concert,Birthday')
                       .split(',').map(function(k) { return k.trim().toLowerCase(); }),
    // Only all-day events whose titles contain one of these strings are treated
    // as company holidays. Everything else that isn't Vacation/PTO is ignored.
    // Covers: Memorial Day, Independence Day, Labor Day, Thanksgiving Day,
    // Christmas Day, New Year's Day, MLK Day, Presidents' Day, Veterans Day,
    // Juneteenth, Columbus Day, Company Holiday, Floating Holiday, etc.
    holidayKeywords:       (raw['holiday_keywords'] || 'Day,Holiday,Floating,Closure,New Year')
                           .split(',').map(function(k) { return k.trim().toLowerCase(); }).filter(Boolean),
    // Events in the work calendar whose titles contain any of these strings are
    // completely skipped — not counted as PTO or company holidays.
    ignoreKeywords:        (raw['ignore_keywords'] || 'Pay Day')
                           .split(',').map(function(k) { return k.trim().toLowerCase(); }).filter(Boolean),
    // Multi-day events on gap calendars whose titles contain any of these strings
    // are excluded from the "Upcoming Travel" section (religious observances, etc.)
    travelIgnoreKeywords:  (raw['travel_ignore_keywords'] || 'Ramadan,Eid,Lent,Holiday,Observance,Fast,Hanukkah,Diwali,Passover')
                           .split(',').map(function(k) { return k.trim().toLowerCase(); }).filter(Boolean),
    // When set, only multi-day events whose titles contain at least one of these
    // keywords are included as trips. Empty = include all multi-day events (old behaviour).
    travelRequireKeywords: (raw['travel_require_keywords'] || '')
                           .split(',').map(function(k) { return k.trim().toLowerCase(); }).filter(Boolean),
    // Extra calendars scanned ONLY for trip detection (not for clear-window blocking or milestones).
    // Use for extended family / shared calendars whose events shouldn't block Ahmed's scheduling windows.
    travelExtraCalendars: (raw['travel_extra_calendars'] || '')
                          .split(',').map(function(s) { return s.trim(); }).filter(Boolean),
    // Keywords in event title OR description that identify inbound guest visits on gap calendars.
    // Uses the top-level 'house_guest_keywords' Config key (not pto_* prefixed).
    guestKeywords: (allKeys['house_guest_keywords'] || 'Visit,Staying,Guests')
                   .split(',').map(function(k) { return k.trim().toLowerCase(); }).filter(Boolean),
  };
}

// ---- Victoria PTO Config ----------------------------------------------------

/**
 * Reads all victoria_pto_* keys from the Config tab for Victoria's PTO.
 * Falls back to shared gap/milestone/travel settings from Ahmed's config.
 * @returns {Object} structured config (same shape as readPTOConfig_())
 */
function readVictoriaPTOConfig_() {
  var data    = readPTOConfigRows_();
  var raw     = {};
  var shared  = {};
  var allKeys2 = {};
  for (var i = 0; i < data.length; i++) {
    var key = String(data[i][0]).trim();
    var val = String(data[i][1]).trim();
    allKeys2[key] = val; // keep full key for non-pto_ settings
    if (key.indexOf('victoria_pto_') === 0) {
      raw[key.substring(13)] = val; // strip 'victoria_pto_' prefix
    }
    // Also read shared pto_ keys as fallbacks
    if (key.indexOf('pto_') === 0) {
      shared[key.substring(4)] = val;
    }
  }

  // Fall back to Ahmed's gap calendars, milestone keywords, etc. for shared sections
  return {
    calendarName:      raw['calendar_name']      || 'Westat Calendar',
    veraCalendarName:  raw['vera_calendar']       || shared['vera_calendar'] || 'Vera',
    vacationDays:      parseInt(raw['vacation_days']  || '15', 10),
    // Sick / personal: with victoria_pto_personal_resets FALSE it's a banked balance at the start of the
    // year that carries over in full (the year close re-anchors it), shown but never planned with.
    personalHours:     parseFloat(raw['personal_hours'] || '0') || 0,
    personalResets:    !/^(false|no|0)$/i.test(String(raw['personal_resets'] == null ? 'TRUE' : raw['personal_resets']).trim()),
    year:              typeof ptoYearNow_ === 'function' ? ptoYearNow_() : new Date().getFullYear(),   // from the date, as Ahmed's (PTOYear.js)
    rolloverDays:      parseFloat(raw['rollover_days']  || '0') || 0,
    // The most days she may carry into a new year: blank means no limit, 0 means none.
    maxCarryover:      typeof ptoMaxCarry_ === 'function' ? ptoMaxCarry_(raw['max_carryover']) : null,
    bufferDays:        parseInt(raw['buffer_days']    || '3',  10),
    // #264: she accrues vacation in hours on set days of the month, from a balance you enter.
    accrualHours:      parseFloat(raw['accrual_hours'] || '6.6'),
    accrualDays:       String(raw['accrual_days'] || '6,20'),
    balanceHours:      raw['balance_hours'] == null ? '' : String(raw['balance_hours']),
    balanceDate:       raw['balance_date'] == null ? '' : String(raw['balance_date']),
    // Shared settings — fall back to Ahmed's gap calendar config
    gapCalendarsRaw:   shared['gap_calendars'] || 'AE&VV - Our Joint Chaos',
    milestoneKeywords: (shared['milestone_keywords'] || 'Wedding,Graduation,Trip,Travel,Concert,Birthday')
                       .split(',').map(function(k) { return k.trim().toLowerCase(); }),
    holidayKeywords:   (raw['holiday_keywords'] || shared['holiday_keywords'] || 'Day,Holiday,Floating,Closure,New Year')
                       .split(',').map(function(k) { return k.trim().toLowerCase(); }).filter(Boolean),
    ignoreKeywords:    (raw['ignore_keywords'] || shared['ignore_keywords'] || 'Pay Day')
                       .split(',').map(function(k) { return k.trim().toLowerCase(); }).filter(Boolean),
    travelIgnoreKeywords: (shared['travel_ignore_keywords'] || 'Ramadan,Eid,Lent,Holiday,Observance,Fast,Christmas,Hanukkah,Diwali,Passover')
                          .split(',').map(function(k) { return k.trim().toLowerCase(); }).filter(Boolean),
    travelRequireKeywords: (shared['travel_require_keywords'] || '')
                           .split(',').map(function(k) { return k.trim().toLowerCase(); }).filter(Boolean),
    travelExtraCalendars: (shared['travel_extra_calendars'] || '')
                          .split(',').map(function(s) { return s.trim(); }).filter(Boolean),
    // Keywords in event title OR description that identify inbound guest visits on gap calendars.
    // Uses the top-level 'house_guest_keywords' Config key (not pto_* prefixed).
    guestKeywords: (allKeys2['house_guest_keywords'] || 'Visit,Staying,Guests')
                   .split(',').map(function(k) { return k.trim().toLowerCase(); }).filter(Boolean),
  };
}

// ---- Victoria's accrual (#264) ---------------------------------------------------
//
// Victoria accrues vacation in hours on set days of the month (Config victoria_pto_accrual_hours,
// default 6.6, on victoria_pto_accrual_days, default "6,20"). Her balance is entered by hand
// with the date it was true on (victoria_pto_balance_hours, victoria_pto_balance_date). VERA adds
// every accrual after that date and takes off the vacation she has taken since (8 h a weekday,
// from her work calendar). Until the balance is entered, nothing is guessed.

/** Pure: the accrual days of the month, from "6,20" (1–31, sorted, no repeats). */
function vpaDays_(txt) {
  var out = [];
  String(txt || '').split(/[,\s]+/).forEach(function(x) { var n = parseInt(x, 10); if (n >= 1 && n <= 31 && out.indexOf(n) === -1) out.push(n); });
  return out.sort(function(a, b) { return a - b; });
}

/** Pure: "yyyy-MM-dd" plus n days. */
function vpaAddDays_(iso, n) { var d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

/**
 * Pure: the accrual dates after `after` up to and including `upTo` (both "yyyy-MM-dd").
 * A day past the end of a short month (the 31st in April) falls on its last day.
 */
function vpaDates_(days, after, upTo) {
  var out = [];
  if (!days.length || !after || !upTo || upTo <= after) return out;
  var y = +after.slice(0, 4), m = +after.slice(5, 7) - 1;
  for (var guard = 0; guard < 600; guard++) {
    var last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    var seen = {};
    for (var i = 0; i < days.length; i++) {
      var dd = Math.min(days[i], last);
      if (seen[dd]) continue;
      seen[dd] = true;
      var iso = y + '-' + String(m + 1).padStart(2, '0') + '-' + String(dd).padStart(2, '0');
      if (iso > upTo) return out;
      if (iso > after) out.push(iso);
    }
    m++; if (m > 11) { m = 0; y++; }
  }
  return out;
}

/**
 * Pure (#264): Victoria's vacation balance. cfg: { balanceHours, balanceDate, accrualHours,
 * accrualDays }; events: her PTO events ({type, status, startDate, weekdays}); today and
 * yearEnd: "yyyy-MM-dd". → { needsBalance } until the balance is entered, else
 * { hoursNow, daysNow, accrued, accruals, taken, nextDate, nextHours, planned, yearEndHours, ... }.
 */
function victoriaAccrual_(cfg, events, todayIso, yearEndIso) {
  var days = vpaDays_(cfg.accrualDays), per = Number(cfg.accrualHours);
  if (!(per > 0)) per = 0;
  var base = { perAccrual: per, days: days, needsBalance: false };
  var bal = String(cfg.balanceHours == null ? '' : cfg.balanceHours).trim(), asOf = String(cfg.balanceDate || '').trim().slice(0, 10);
  if (bal === '' || isNaN(Number(bal)) || !/^\d{4}-\d{2}-\d{2}$/.test(asOf)) { base.needsBalance = true; return base; }
  var r1 = function(x) { return Math.round(x * 10) / 10; };
  var acc = vpaDates_(days, asOf, todayIso);
  var taken = 0, planned = 0;
  (events || []).forEach(function(ev) {
    if (!ev || ev.type !== 'Vacation') return;
    var h = (Number(ev.weekdays) || 0) * 8;
    if (ev.status === 'Used') { if (String(ev.startDate) > asOf) taken += h; }
    else planned += h;
  });
  var now = Number(bal) + acc.length * per - taken;
  var next = vpaDates_(days, todayIso, vpaAddDays_(todayIso, 62))[0] || '';
  var rest = vpaDates_(days, todayIso, yearEndIso || todayIso);
  return { perAccrual: per, days: days, needsBalance: false, balanceHours: Number(bal), balanceDate: asOf,
           accruals: acc.length, accrued: r1(acc.length * per), taken: r1(taken), hoursNow: r1(now), daysNow: ptoDays_(now / 8),
           nextDate: next, nextHours: per, planned: r1(planned), yearEndHours: r1(now + rest.length * per - planned) };
}

// ---- Buffer remaining -------------------------------------------------------

/**
 * Reads pto_buffer_remaining from Config tab.
 * Falls back to cfg.bufferDays if not set.
 */
function readPTOBufferRemaining_(cfg) {
  // try/catch preserves the old `if (!sheet) return cfg.bufferDays` exactly —
  // readPTOConfigRows_ throws where this function returned the fallback.
  var data;
  try { data = readPTOConfigRows_(); } catch (e) { return cfg.bufferDays; }
  for (var i = 0; i < data.length; i++) {
    if (String(data[i][0]).trim() === 'pto_buffer_remaining') {
      var v = parseInt(String(data[i][1]).trim(), 10);
      return isNaN(v) ? cfg.bufferDays : v;
    }
  }
  return cfg.bufferDays;
}

/**
 * Writes pto_buffer_remaining to Config tab (creates row if missing).
 */
function setPTOBufferRemaining_(newVal) {
  setConfigRow_('pto_buffer_remaining', Math.max(0, newVal));   // locked, Settings.js (#242)
}

/**
 * Reads victoria_pto_buffer_remaining from Config tab.
 */
function readVictoriaPTOBufferRemaining_(cfg) {
  var data;
  try { data = readPTOConfigRows_(); } catch (e) { return cfg.bufferDays; }
  for (var i = 0; i < data.length; i++) {
    if (String(data[i][0]).trim() === 'victoria_pto_buffer_remaining') {
      var v = parseInt(String(data[i][1]).trim(), 10);
      return isNaN(v) ? cfg.bufferDays : v;
    }
  }
  return cfg.bufferDays;
}

/**
 * Writes victoria_pto_buffer_remaining to Config tab (creates row if missing).
 */
function setVictoriaPTOBufferRemaining_(newVal) {
  setConfigRow_('victoria_pto_buffer_remaining', Math.max(0, newVal));   // locked, Settings.js (#242)
}

/**
 * Writes an arbitrary key/value pair to the Config tab (creates the row if
 * missing, overwrites if present). Generic version of the pattern above —
 * used by the year close (PTOYear.js) to write the year rows and the
 * rollover rows without a dedicated function per key.
 */
function setPTOConfigValue_(key, value) {
  setConfigRow_(key, value);   // locked, Settings.js (#242); it also clears the PTO row memo
}

// ---- Calendar helpers -------------------------------------------------------

// Per-execution memo of name → Calendar. GAS gives every execution a fresh global
// scope, so this lives exactly as long as one run.
//
// CalendarApp.getCalendarsByName was called SEVEN times for FIVE distinct names in one
// writePTOSnapshot_: getPTOEvents_ resolves the work calendar and discards the handle,
// getUpcomingTravel_ resolves the travel calendars and discards them, then
// getGapCalendars_ resolves two of the same names again a few lines later.
//
// hasOwnProperty, not truthiness, so a name that does not resolve is remembered as a
// miss. A calendar that is absent is absent for the whole run, and re-asking per caller
// costs a round trip AND repeats the "calendar not found" line once per caller.
var _calendarByName_ = {};

/** Drops the memo. For a caller that has just created or renamed a calendar. */
function invalidateCalendarByName_() {
  _calendarByName_ = {};
}

/**
 * Returns the first CalendarApp.Calendar matching the given name.
 * Logs a warning and returns null if not found.
 */
function getCalendarByName_(name) {
  var key = String(name == null ? '' : name).trim();
  if (Object.prototype.hasOwnProperty.call(_calendarByName_, key)) {
    return _calendarByName_[key];
  }
  var cals = CalendarApp.getCalendarsByName(key);
  if (!cals || cals.length === 0) {
    Logger.log('PTO: calendar not found: "' + name + '"');
    _calendarByName_[key] = null;
    return null;
  }
  _calendarByName_[key] = cals[0];
  return cals[0];
}

// How far ahead the gap analysis looks. ONE constant, because findClearWindows_ took
// its window as a parameter while getMilestones_ hardcoded the same number — equal by
// coincidence, which is exactly why nobody noticed they were fetching the same events
// from the same calendars, back to back, twice.
var PTO_GAP_SCAN_DAYS_ = 90;

/**
 * One fetch per gap calendar, shared by findClearWindows_ and getMilestones_.
 *
 * Returns an array parallel to gapCalendars: scanned[c] is that calendar's events for
 * the window. Both consumers walk the same list rather than asking the Calendar service
 * for it twice — the duplicate was two of the ten getEvents calls in a snapshot that
 * ran for four minutes and was killed at the six-minute ceiling.
 */
function scanGapCalendars_(gapCalendars, today) {
  var end = new Date(today.getTime() + PTO_GAP_SCAN_DAYS_ * 24 * 60 * 60 * 1000);
  return (gapCalendars || []).map(function(cal) {
    try {
      return cal.getEvents(today, end);
    } catch (err) {
      // One unreadable calendar must not cost the other calendars' windows. The
      // consumers fall back to their own fetch for a null entry, so this degrades to
      // the old behaviour for that calendar alone.
      Logger.log('scanGapCalendars_: ' + err.message);
      return null;
    }
  });
}

/**
 * Returns an array of Calendar objects for the gap analysis calendars.
 */
function getGapCalendars_(cfg) {
  var names  = cfg.gapCalendarsRaw.split(',');
  var result = [];
  for (var i = 0; i < names.length; i++) {
    var cal = getCalendarByName_(names[i].trim());
    if (cal) result.push(cal);
  }
  return result;
}

/**
 * Counts workdays between startDate and endDate (inclusive),
 * excluding weekends and dates in holidaySet.
 * @param {Date}       startDate
 * @param {Date}       endDate
 * @param {Set<string>} holidaySet - Set of 'yyyy-MM-dd' strings
 * @returns {number}
 */
function countWeekdays_(startDate, endDate, holidaySet) {
  var tz    = Session.getScriptTimeZone();
  var count = 0;
  var d     = new Date(startDate.getTime());
  d.setHours(0, 0, 0, 0);
  var end = new Date(endDate.getTime());
  end.setHours(0, 0, 0, 0);

  while (d <= end) {
    var dow     = d.getDay();
    var dateStr = Utilities.formatDate(d, tz, 'yyyy-MM-dd');
    if (dow !== 0 && dow !== 6 && !holidaySet.has(dateStr)) count++;
    d.setDate(d.getDate() + 1);
  }
  return count;
}

// ---- PTO event reading ------------------------------------------------------

/**
 * Reads all PTO-related events from the Verizon Calendar for the configured year.
 * Pass 1: collects company holidays.
 * Pass 2: classifies 'Vacation' and 'PTO-Personal' events.
 *
 * @param {Object} cfg - from readPTOConfig_()
 * @returns {{ events: Array, holidays: Array, holidaySet: Set<string> }}
 */
/**
 * Pure (Dec 28): a timed vacation event in days. Its hours ÷ 8, never more than a full day for each
 * weekday it covers (weekdays: working days in its span, holidays out), to two decimals: 4 h → 0.5, 2 h → 0.25.
 */
function ptoTimedVacationDays_(hours, weekdays) {
  var d = Math.max(0, Number(hours) || 0) / 8, cap = Math.max(0, Number(weekdays) || 0);
  return ptoDays_(Math.min(d, cap));
}

/** Pure (Dec 28): a number of days to two decimals, so 4 shows as 4, 4.5 as 4.5 and 4.25 as 4.25. */
function ptoDays_(n) { return Math.round((Number(n) || 0) * 100) / 100; }

function getPTOEvents_(cfg) {
  var cal = getCalendarByName_(cfg.calendarName);
  if (!cal) return { events: [], holidays: [], holidaySet: new Set() };

  var tz    = Session.getScriptTimeZone();
  var start = new Date(cfg.year, 0, 1);    // Jan 1
  // Up to the START of next Jan 1. This was `new Date(year, 11, 31)`, the
  // first moment of Dec 31, and getEvents only returns events that begin
  // before the end of the window — so a Dec 31 vacation (or PTO, or holiday)
  // was never read, in any year.
  var end   = new Date(cfg.year + 1, 0, 1);
  // A block that crosses New Year counts only its days in this year.
  var yearFirst = new Date(cfg.year, 0, 1);
  var yearLast  = new Date(cfg.year, 11, 31);

  var allEvents  = cal.getEvents(start, end);
  // ONE read of each getter per event, not one per pass. The two passes below each
  // called getTitle() and isAllDayEvent() on every event in a 365-day window, so a
  // year on a busy work calendar paid for both twice. Apps Script event getters are
  // round trips to the Calendar service, not property reads.
  var prepared = allEvents.map(function(e) {
    var t = e.getTitle().trim();
    return { ev: e, title: t, tLower: t.toLowerCase(), allDay: e.isAllDayEvent() };
  });
  var holidays   = [];
  var holidaySet = new Set();
  var ptoEvents  = [];
  var today      = new Date();
  today.setHours(0, 0, 0, 0);
  var yesterday  = new Date(today.getTime() - 24 * 60 * 60 * 1000);

  var ignoreKws  = cfg.ignoreKeywords  || [];
  var holidayKws = cfg.holidayKeywords || ['day', 'holiday', 'floating', 'closure'];

  /** Returns true if the event title should be completely skipped (ignore list). */
  function isIgnored_(titleLower) {
    for (var k = 0; k < ignoreKws.length; k++) {
      if (ignoreKws[k] && titleLower.indexOf(ignoreKws[k]) !== -1) return true;
    }
    return false;
  }

  /** Returns true if the title looks like a company holiday (allowlist). */
  function isHoliday_(titleLower) {
    // A pay day is never a holiday, though "Day" is a holiday keyword.
    if (/\bpay[\s-]?day\b/.test(titleLower)) return false;
    for (var k = 0; k < holidayKws.length; k++) {
      if (holidayKws[k] && titleLower.indexOf(holidayKws[k]) !== -1) return true;
    }
    return false;
  }

  // ---- Pass 1: collect company holidays -----------------------------------
  // Only all-day events that match holidayKeywords are treated as holidays.
  // Events matching ignoreKeywords (e.g. "Pay Day") are dropped first.
  // Everything else (STI payout, grants, performance reviews, etc.) is ignored.
  for (var i = 0; i < prepared.length; i++) {
    var p      = prepared[i];
    var ev     = p.ev;
    var title  = p.title;
    var tLower = p.tLower;
    if (!p.allDay) continue;
    if (isIgnored_(tLower)) continue;                        // "Pay Day(V)" etc. — drop entirely
    if (tLower.indexOf('vacation') !== -1) continue;         // handled in Pass 2
    if (tLower.indexOf('pto')      !== -1) continue;         // handled in Pass 2
    if (!isHoliday_(tLower)) continue;                       // not a holiday keyword — ignore

    var hDate    = ev.getAllDayStartDate();
    var hDateStr = Utilities.formatDate(hDate, tz, 'yyyy-MM-dd');
    if (!holidaySet.has(hDateStr)) {
      holidaySet.add(hDateStr);
      holidays.push({ label: title, date: hDateStr });
    }
  }

  // ---- Pass 2: classify PTO events ----------------------------------------
  for (var j = 0; j < prepared.length; j++) {
    var p2     = prepared[j];
    var ev2    = p2.ev;
    var title2 = p2.title;
    var tLow2  = p2.tLower;
    if (isIgnored_(tLow2)) continue;                      // skip ignored events in all passes

    if (p2.allDay) {
      if (tLow2.indexOf('vacation') !== -1) {
        // Full vacation day(s)
        var vStart   = ev2.getAllDayStartDate();
        var vEndExcl = ev2.getAllDayEndDate(); // exclusive
        var vEndIncl = new Date(vEndExcl.getTime() - 24 * 60 * 60 * 1000);
        if (vStart < yearFirst)  vStart   = yearFirst;
        if (vEndIncl > yearLast) vEndIncl = yearLast;

        if (vEndIncl < today) {
          // Entirely past → Used
          ptoEvents.push({
            type:      'Vacation',
            label:     title2,
            startDate: Utilities.formatDate(vStart,   tz, 'yyyy-MM-dd'),
            endDate:   Utilities.formatDate(vEndIncl, tz, 'yyyy-MM-dd'),
            isAllDay:  true,
            weekdays:  countWeekdays_(vStart, vEndIncl, holidaySet),
            hours:     null,
            status:    'Used',
          });
        } else if (vStart < today) {
          // In-progress: started before today, ends today or later → split at today boundary
          var vUsedDays    = countWeekdays_(vStart,     yesterday, holidaySet);
          var vPlannedDays = countWeekdays_(today,      vEndIncl,  holidaySet);
          if (vUsedDays > 0) {
            ptoEvents.push({
              type:      'Vacation',
              label:     title2,
              startDate: Utilities.formatDate(vStart,    tz, 'yyyy-MM-dd'),
              endDate:   Utilities.formatDate(yesterday, tz, 'yyyy-MM-dd'),
              isAllDay:  true,
              weekdays:  vUsedDays,
              hours:     null,
              status:    'Used',
            });
          }
          ptoEvents.push({
            type:      'Vacation',
            label:     title2,
            startDate: Utilities.formatDate(today,    tz, 'yyyy-MM-dd'),
            endDate:   Utilities.formatDate(vEndIncl, tz, 'yyyy-MM-dd'),
            isAllDay:  true,
            weekdays:  vPlannedDays,
            hours:     null,
            status:    'Planned',
          });
        } else {
          // Entirely future → Planned
          ptoEvents.push({
            type:      'Vacation',
            label:     title2,
            startDate: Utilities.formatDate(vStart,   tz, 'yyyy-MM-dd'),
            endDate:   Utilities.formatDate(vEndIncl, tz, 'yyyy-MM-dd'),
            isAllDay:  true,
            weekdays:  countWeekdays_(vStart, vEndIncl, holidaySet),
            hours:     null,
            status:    'Planned',
          });
        }

      } else if (tLow2.indexOf('pto') !== -1) {
        // All-day PTO = 8 hrs per calendar day
        var pStart   = ev2.getAllDayStartDate();
        var pEndExcl = ev2.getAllDayEndDate();
        var pEndIncl = new Date(pEndExcl.getTime() - 24 * 60 * 60 * 1000);
        if (pStart < yearFirst)  pStart   = yearFirst;
        if (pEndIncl > yearLast) pEndIncl = yearLast;

        /** Count calendar days from d1 to d2 inclusive. */
        function countCalDays_(d1, d2) {
          var d = new Date(d1.getTime()); d.setHours(0, 0, 0, 0);
          var e = new Date(d2.getTime()); e.setHours(0, 0, 0, 0);
          var n = 0;
          while (d <= e) { n++; d.setDate(d.getDate() + 1); }
          return n;
        }

        if (pEndIncl < today) {
          // Entirely past → Used
          var pDays = countCalDays_(pStart, pEndIncl);
          ptoEvents.push({
            type:      'PTO-Personal',
            label:     title2,
            startDate: Utilities.formatDate(pStart,   tz, 'yyyy-MM-dd'),
            endDate:   Utilities.formatDate(pEndIncl, tz, 'yyyy-MM-dd'),
            isAllDay:  true,
            weekdays:  pDays,
            hours:     pDays * 8,
            status:    'Used',
          });
        } else if (pStart < today) {
          // In-progress → split at today boundary
          var pUsedDays    = countCalDays_(pStart,     yesterday);
          var pPlannedDays = countCalDays_(today,      pEndIncl);
          if (pUsedDays > 0) {
            ptoEvents.push({
              type:      'PTO-Personal',
              label:     title2,
              startDate: Utilities.formatDate(pStart,    tz, 'yyyy-MM-dd'),
              endDate:   Utilities.formatDate(yesterday, tz, 'yyyy-MM-dd'),
              isAllDay:  true,
              weekdays:  pUsedDays,
              hours:     pUsedDays * 8,
              status:    'Used',
            });
          }
          ptoEvents.push({
            type:      'PTO-Personal',
            label:     title2,
            startDate: Utilities.formatDate(today,    tz, 'yyyy-MM-dd'),
            endDate:   Utilities.formatDate(pEndIncl, tz, 'yyyy-MM-dd'),
            isAllDay:  true,
            weekdays:  pPlannedDays,
            hours:     pPlannedDays * 8,
            status:    'Planned',
          });
        } else {
          // Entirely future → Planned
          var pDays = countCalDays_(pStart, pEndIncl);
          ptoEvents.push({
            type:      'PTO-Personal',
            label:     title2,
            startDate: Utilities.formatDate(pStart,   tz, 'yyyy-MM-dd'),
            endDate:   Utilities.formatDate(pEndIncl, tz, 'yyyy-MM-dd'),
            isAllDay:  true,
            weekdays:  pDays,
            hours:     pDays * 8,
            status:    'Planned',
          });
        }
      }
      // else: holiday — already captured in pass 1

    } else {
      // Timed event
      if (tLow2.indexOf('vacation') !== -1) {
        // Part of a vacation day (Dec 28): its hours ÷ 8, at most a day per weekday it covers.
        var vtStart = ev2.getStartTime(), vtEnd = ev2.getEndTime();
        var vtDays  = ptoTimedVacationDays_((vtEnd.getTime() - vtStart.getTime()) / 3600000,
                        countWeekdays_(vtStart, new Date(vtEnd.getTime() - 1), holidaySet));
        if (vtDays > 0) ptoEvents.push({
          type:      'Vacation',
          label:     title2,
          startDate: Utilities.formatDate(vtStart, tz, 'yyyy-MM-dd'),
          endDate:   Utilities.formatDate(vtEnd,   tz, 'yyyy-MM-dd'),
          isAllDay:  false,
          weekdays:  vtDays,
          hours:     Math.round(vtDays * 8 * 100) / 100,
          status:    vtEnd < today ? 'Used' : 'Planned',
        });
      } else if (tLow2.indexOf('pto') !== -1) {
        var tStart  = ev2.getStartTime();
        var tEnd    = ev2.getEndTime();
        var tHours  = Math.round(((tEnd.getTime() - tStart.getTime()) / 3600000) * 10) / 10;
        var tStatus = tEnd < today ? 'Used' : 'Planned';
        ptoEvents.push({
          type:      'PTO-Personal',
          label:     title2,
          startDate: Utilities.formatDate(tStart, tz, 'yyyy-MM-dd'),
          endDate:   Utilities.formatDate(tEnd,   tz, 'yyyy-MM-dd'),
          isAllDay:  false,
          weekdays:  null,
          hours:     tHours,
          status:    tStatus,
        });
      }
      // else: regular work meeting — ignore
    }
  }

  // Sort by start date
  ptoEvents.sort(function(a, b) {
    return a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0;
  });
  // Sort holidays by date
  holidays.sort(function(a, b) { return a.date < b.date ? -1 : 1; });

  return { events: ptoEvents, holidays: holidays, holidaySet: holidaySet };
}

// ---- Shared Chaos travel ----------------------------------------------------

// ---- Cruise Detection -------------------------------------------------------

/**
 * Keywords identifying cruise boarding events (title must START with one of these).
 * Ordered longest-first so e.g. "embarking" is checked before "embark".
 */
var CRUISE_BOARD_KEYWORDS    = ['embarking', 'boarding', 'embark', 'board'];
var CRUISE_DISEMBARK_KEYWORDS = ['disembarking', 'disembarkation', 'disembark'];

/** Returns true if the event title starts with a cruise boarding keyword. */
function isBoardingEvent_(title) {
  var low = title.toLowerCase();
  return CRUISE_BOARD_KEYWORDS.some(function(kw) {
    return low === kw || low.indexOf(kw + ' ') === 0;
  });
}

/** Returns true if the event title starts with a cruise disembarkation keyword. */
function isDisembarkEvent_(title) {
  var low = title.toLowerCase();
  return CRUISE_DISEMBARK_KEYWORDS.some(function(kw) {
    return low === kw || low.indexOf(kw + ' ') === 0;
  });
}

/**
 * Extracts the cruise/ship name from a boarding or disembarkation event title
 * by stripping the leading keyword and optional "the".
 *
 * Examples:
 *   "Board Norwegian Bliss"        → "Norwegian Bliss"
 *   "Boarding the Carnival Vista"  → "Carnival Vista"
 *   "Embarking on Celebrity Edge"  → "on Celebrity Edge" (kept — user chose that phrasing)
 *   "Disembarking Norwegian Bliss" → "Norwegian Bliss"
 *
 * @param {string} title
 * @returns {string}
 */
function extractCruiseName_(title) {
  var low    = title.toLowerCase();
  var allKw  = CRUISE_BOARD_KEYWORDS.concat(CRUISE_DISEMBARK_KEYWORDS);
  var result = title;
  for (var i = 0; i < allKw.length; i++) {
    var kw = allKw[i];
    if (low.indexOf(kw + ' ') === 0) {
      result = title.substring(kw.length).trim();
      break;
    }
    if (low === kw) { result = ''; break; }
  }
  // Strip optional leading "the "
  result = result.replace(/^the\s+/i, '').trim();
  return result;
}

/**
 * Scans raw Google Calendar events to detect cruise trips from
 * boarding / disembarkation event pairs.
 *
 * Detection logic:
 *   a) "Board*" / "Embark*" event followed by a "Disembark*" event
 *      within 30 days → paired into one cruise span.
 *   b) "Board*" / "Embark*" event that is multi-day (≥2 days) with
 *      no matching Disembark → treated as a self-contained cruise
 *      (the event itself spans the whole trip).
 *   c) Single-day "Board*" event with no Disembark → skipped
 *      (can't determine cruise end date).
 *
 * @param {Array}  rawEvents  - All Google Calendar event objects to scan
 * @param {string} tz         - Script timezone
 * @param {Date}   today      - Today at midnight local time
 * @returns {{ cruises: Array, skipKeys: Object, spans: Array }}
 *   cruises  — synthetic trip objects with isCruise: true
 *   skipKeys — { "title|startStr": true } — events to omit from regular travel
 *   spans    — [{ startStr, endStr }] date ranges for suppressing in-cruise events
 */
function detectCruises_(rawEvents, tz, today) {
  var boardings     = [];
  var disembarkings = [];

  rawEvents.forEach(function(ev) {
    if (!ev.isAllDayEvent()) return;
    var title    = ev.getTitle().trim();
    var startD   = ev.getAllDayStartDate();
    var endExcl  = ev.getAllDayEndDate();
    var endIncl  = new Date(endExcl.getTime() - 86400000);
    var dur      = Math.round((endExcl.getTime() - startD.getTime()) / 86400000);
    var startStr = Utilities.formatDate(startD,  tz, 'yyyy-MM-dd');
    var endStr   = Utilities.formatDate(endIncl, tz, 'yyyy-MM-dd');

    // The event id is carried so the trip registry can key a cruise on the
    // events it is built from. A cruise is SYNTHETIC — two events become one
    // trip — so without this there is no event to point at and the id would
    // have to be re-derived from the label every time.
    var evId = '';
    try { evId = ev.isRecurringEvent() ? '' : String(ev.getId() || ''); } catch (idErr) { evId = ''; }

    if (isBoardingEvent_(title)) {
      boardings.push({ title: title, start: startD, startStr: startStr, endStr: endStr, dur: dur, id: evId });
    } else if (isDisembarkEvent_(title)) {
      disembarkings.push({ title: title, start: startD, startStr: startStr, endStr: endStr, dur: dur, id: evId });
    }
  });

  var cruises  = [];
  var skipKeys = {};
  var spans    = [];

  boardings.forEach(function(b) {
    var shipName = extractCruiseName_(b.title);

    // Find the nearest Disembark event that occurs AFTER this boarding (within 30 days)
    var matchD = null;
    disembarkings.forEach(function(d) {
      if (d.start.getTime() <= b.start.getTime()) return;
      var daysDiff = Math.round((d.start.getTime() - b.start.getTime()) / 86400000);
      if (daysDiff > 30) return;
      if (!matchD || d.start.getTime() < matchD.start.getTime()) matchD = d;
    });

    var cruiseEndStr;
    if (matchD) {
      // Paired: use the disembarkation day as the inclusive end
      cruiseEndStr = matchD.endStr;
      skipKeys[matchD.title + '|' + matchD.startStr] = true;
    } else if (b.dur >= 2) {
      // No disembark found — the boarding event itself spans the full cruise
      cruiseEndStr = b.endStr;
    } else {
      // Single-day boarding with no matching Disembark — skip
      Logger.log('detectCruises_: boarding "' + b.title +
                 '" has no Disembark within 30 days and is single-day — skipping');
      return;
    }

    skipKeys[b.title + '|' + b.startStr] = true;

    var daysAway = Math.round((b.start.getTime() - today.getTime()) / 86400000);
    // Avoid doubling "Cruise" if the ship name already contains the word
    var label = shipName
      ? (/cruise/i.test(shipName) ? shipName : shipName + ' (Cruise)')
      : 'Cruise';

    cruises.push({
      label:        label,
      startDate:    b.startStr,
      endDate:      cruiseEndStr,
      daysAway:     daysAway,
      calendarName: '',
      isCruise:     true,
      // Both legs. Either one matching keeps the trip's id, so deleting the
      // Disembark event does not mint a second trip.
      eventIds:     [b.id, matchD ? matchD.id : ''].filter(function(x) { return !!x; }),
    });

    spans.push({ startStr: b.startStr, endStr: cruiseEndStr });
    Logger.log('detectCruises_: "' + label + '" ' + b.startStr + ' – ' + cruiseEndStr);
  });

  return { cruises: cruises, skipKeys: skipKeys, spans: spans };
}

// ---- Travel collection ------------------------------------------------------

/**
 * Reads multi-day all-day events from all gap calendars (excluding the work
 * PTO calendar itself) for the next 365 days so year-end trips (e.g. Christmas)
 * are always visible.
 * Gap calendars are config-driven via pto_gap_calendars (e.g. "AE&VV - Our Joint Chaos").
 * Cruise trips (Board* … Disembark* event pairs) are detected and returned as
 * synthetic entries with isCruise: true and a normalised label.
 * @returns {Array} [{ label, startDate, endDate, daysAway, calendarName, isCruise? }]
 */
// Per-execution memoization cache — every one of getUpcomingTravel_'s 11 call
// sites across the codebase builds its cfg via readPTOConfig_() with no
// per-caller variation, so within a single script execution this always scans
// the same 365-day, multi-calendar window for the same result. Without this,
// a single nightlyRun() was independently re-running the full scan 5-6 times
// (writePTOSnapshot_, generateFlags' prompt builder, checkPreTripBriefings_,
// checkFitnessConsistency_, checkFitnessTravelGap_, runExplorer_'s
// getTravelContextForPlanner_), which was expensive enough on its own to
// contribute to hitting the GAS 6-minute execution limit.
/**
 * Pure (Dec 28): why a calendar title is not a trip: 'ignored' (a skip word such as Ramadan or Eid, as a
 * whole word, and no trip word), 'nokeyword' (trip words are set and it has none), or '' (it is a trip).
 * A trip word wins over a skip word, so "Potential Trip - Eid in Egypt" and "Holiday in Spain" count;
 * whole words only, so "Heidelberg" is not Eid and "Breakfast" is not Fast.
 */
function ptoTravelSkip_(labelLow, ignore, require) {
  var t = String(labelLow || '').toLowerCase();
  var word = function(k) { var w = String(k || '').trim().toLowerCase(); if (!w) return false;
    return new RegExp('(^|[^a-z0-9])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^a-z0-9])').test(t); };
  var req = (require || []).filter(Boolean);
  var hasTrip = req.some(function(k) { return t.indexOf(String(k).toLowerCase()) !== -1; });
  if (hasTrip) return '';
  if ((ignore || []).some(word)) return 'ignored';
  return req.length ? 'nokeyword' : '';
}

var _upcomingTravelCache_ = null;

function getUpcomingTravel_(cfg) {
  var cacheKey = JSON.stringify({
    gapCalendarsRaw:       cfg.gapCalendarsRaw,
    calendarName:          cfg.calendarName,
    travelExtraCalendars:  cfg.travelExtraCalendars,
    travelIgnoreKeywords:  cfg.travelIgnoreKeywords,
    travelRequireKeywords: cfg.travelRequireKeywords,
  });
  if (_upcomingTravelCache_ && _upcomingTravelCache_.key === cacheKey) {
    // .slice() so a caller mutating the array (push/sort/splice) can't corrupt
    // the shared cache for every other caller in this execution. No current
    // caller does this (verified), but it's cheap insurance for future ones.
    return _upcomingTravelCache_.result.slice();
  }

  // Cross-request cache (survives across separate web-app executions, unlike
  // _upcomingTravelCache_ above). Every dashboard load hits action=pto, which
  // calls this function fresh each time — without this, the full multi-calendar
  // 365-day scan (including the user's own busy primary calendar) re-runs on
  // every single page load/reconnect. 10 min TTL: absorbs repeated dashboard
  // loads without letting a newly-added trip go stale for long.
  var scriptCacheKey = 'upcoming_travel_' + cacheKey.toLowerCase().replace(/[^a-z0-9]/g, '_').replace(/_+/g, '_').slice(0, 200);
  try {
    var cachedTravel = CacheService.getScriptCache().get(scriptCacheKey);
    if (cachedTravel) {
      var parsedTravel = JSON.parse(cachedTravel);
      _upcomingTravelCache_ = { key: cacheKey, result: parsedTravel };
      return parsedTravel.slice();
    }
  } catch (e_) {}

  var tz    = Session.getScriptTimeZone();
  var today = new Date();
  today.setHours(0, 0, 0, 0);
  var end = new Date(today.getTime() + 365 * 24 * 60 * 60 * 1000);

  // Use gap calendars from config, but skip the work/PTO calendar — travel
  // entries come from shared/family calendars plus the user's own primary
  // calendar (added below, in Phase 1), never the work calendar.
  var gapCalNames = (cfg.gapCalendarsRaw || '').split(',')
    .map(function(n) { return n.trim(); })
    .filter(function(n) { return n && n !== cfg.calendarName; });

  // Extra calendars scanned for trips only (not for clear-window blocking).
  // Typically extended family calendars that are shared with Ahmed.
  var extraCalNames = cfg.travelExtraCalendars || [];
  var extraCalSet   = {};
  extraCalNames.forEach(function(n) { extraCalSet[n] = true; });

  // Merged list: gap calendars + extra-only travel calendars (deduplicated)
  var travelCalNames = gapCalNames.slice();
  extraCalNames.forEach(function(n) {
    if (travelCalNames.indexOf(n) === -1) travelCalNames.push(n);
  });

  var travelIgnore  = cfg.travelIgnoreKeywords  || [];
  var travelRequire = cfg.travelRequireKeywords || []; // empty = no restriction

  // ---- Phase 1: Collect ALL events from all travel calendars (including single-day)
  // We need single-day events too so cruise Board/Disembark days can be detected.
  var allCalEvents = [];   // [{ ev, calName, isExtendedFamily }]

  // The user's own primary calendar is always scanned too — a trip added
  // there is just as real as one on a shared/family calendar. Not the same
  // concept as travelExtraCalendars (extended-family visibility), so it's
  // always isExtendedFamily: false. Guard against double-scanning in case
  // it's also (redundantly) named in gap/extra config.
  try {
    var personalCal = CalendarApp.getDefaultCalendar();
    if (personalCal && travelCalNames.indexOf(personalCal.getName()) === -1) {
      var personalEvs = personalCal.getEvents(today, end);
      for (var pi = 0; pi < personalEvs.length; pi++) {
        allCalEvents.push({ ev: personalEvs[pi], calName: personalCal.getName(), isExtendedFamily: false });
      }
    }
  } catch (personalCalErr) {
    Logger.log('getUpcomingTravel_: personal calendar scan failed — ' + personalCalErr.message);
  }

  for (var c = 0; c < travelCalNames.length; c++) {
    var calN = travelCalNames[c];
    var cal  = getCalendarByName_(calN);
    if (!cal) {
      Logger.log('getUpcomingTravel_: calendar not found — "' + calN + '"');
      continue;
    }
    var rawEvs          = cal.getEvents(today, end);
    // Gap calendar membership always wins — if a calendar is in both gapCalNames
    // and travelExtraCalendars (config mistake), treat it as trusted, not extended family.
    var isExtendedFam   = !!extraCalSet[calN] && gapCalNames.indexOf(calN) === -1;
    for (var i = 0; i < rawEvs.length; i++) {
      allCalEvents.push({ ev: rawEvs[i], calName: calN, isExtendedFamily: isExtendedFam });
    }
  }

  // ---- Phase 2: Detect cruise trips from Board*/Disembark* event pairs
  var rawOnly     = allCalEvents.map(function(e) { return e.ev; });
  var cruiseData  = detectCruises_(rawOnly, tz, today);

  // Seed the travel list with the synthetic cruise entries
  var travel = cruiseData.cruises.slice();
  var seen   = {};   // deduplicate regular events by "label|startStr"

  // ---- Phase 3: Collect regular multi-day non-cruise events
  var noKeyword = 0;
  for (var ei = 0; ei < allCalEvents.length; ei++) {
    var ev               = allCalEvents[ei].ev;
    var calName          = allCalEvents[ei].calName;
    var isExtFam         = allCalEvents[ei].isExtendedFamily || false;

    if (!ev.isAllDayEvent()) continue;

    var label    = ev.getTitle().trim();
    var labelLow = label.toLowerCase();

    // Skip religious observances and other non-travel events, and (when trip words are set) anything
    // without one. A trip word wins over a skip word (Dec 28: "Potential Trip - Eid in Egypt").
    var skipWhy = ptoTravelSkip_(labelLow, travelIgnore, travelRequire);
    if (skipWhy === 'ignored') continue;
    if (skipWhy === 'nokeyword') { noKeyword++; continue; }   // counted, logged once below (#256: dozens of lines a night)

    var evStart      = ev.getAllDayStartDate();
    var evEndExcl    = ev.getAllDayEndDate();
    var durationDays = (evEndExcl.getTime() - evStart.getTime()) / (24 * 60 * 60 * 1000);
    if (durationDays < 2) continue; // skip single-day events

    var evEndIncl = new Date(evEndExcl.getTime() - 24 * 60 * 60 * 1000);
    var daysAway  = Math.round((evStart.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));
    var startStr  = Utilities.formatDate(evStart, tz, 'yyyy-MM-dd');
    var endStr    = Utilities.formatDate(evEndIncl, tz, 'yyyy-MM-dd');
    var key       = label + '|' + startStr;

    // Skip events already captured as cruise components (Board / Disembark events)
    if (cruiseData.skipKeys[key]) continue;

    // Skip multi-day excursions or shore stays that fall entirely within a cruise span
    var withinCruise = cruiseData.spans.some(function(span) {
      return startStr >= span.startStr && endStr <= span.endStr;
    });
    if (withinCruise) {
      Logger.log('getUpcomingTravel_: suppressed "' + label + '" (' + startStr +
                 ' – ' + endStr + ') — falls within a cruise span');
      continue;
    }

    if (!seen[key]) {
      seen[key] = true;
      var tripEntry = {
        label:        label,
        startDate:    startStr,
        endDate:      endStr,
        daysAway:     daysAway,
        calendarName: calName,
      };
      // The calendar event this trip came from. Stable across date and title
      // edits, and the same event shared to a second calendar keeps one
      // iCalUID — so this is how a trip keeps its registry id when its dates
      // move. Blank for a recurring event, whose instance ids encode the start
      // time and would therefore change on exactly the edit we must survive.
      try {
        tripEntry.eventIds = ev.isRecurringEvent() ? [] : [String(ev.getId() || '')];
      } catch (idErr) {
        tripEntry.eventIds = [];
      }
      if (isExtFam) tripEntry.isExtendedFamily = true;
      travel.push(tripEntry);
    }
  }

  // Sort by start date
  travel.sort(function(a, b) { return a.startDate < b.startDate ? -1 : 1; });

  // Filter out sub-events (hotel stays, pre-trip accommodations, etc.) that are
  // adjacent to or contained within a longer trip on the same calendar period.
  travel = filterSubEvents_(travel);

  // Attach the immutable trip id BEFORE caching.
  //
  // This is the only place it can go. Resolving at each read site instead would
  // spread trip identity across sixteen call sites, which is exactly how the
  // startDate|label mess arose. And it has to precede the cache write, or a
  // cache hit would hand back trips with no id for the next ten minutes.
  //
  // The matcher is idempotent, so a cache miss re-resolves every trip to the id
  // it already has rather than minting a second one — the assertion the
  // registry tests exist to prove.
  try {
    travel = attachTripIds_(travel);
  } catch (tripIdErr) {
    // Never let identity bookkeeping take down travel itself. A trip with no id
    // still briefs, packs and flags; a thrown getUpcomingTravel_ breaks eleven
    // callers at once.
    Logger.log('getUpcomingTravel_: attachTripIds_ failed (non-fatal) — ' + tripIdErr.message);
  }

  // Store the untouched array in the cache and hand the caller a copy — same
  // reasoning as the cache-hit branch above: this call's array must never be
  // the same object a caller could mutate.
  _upcomingTravelCache_ = { key: cacheKey, result: travel };
  if (noKeyword) Logger.log('getUpcomingTravel_: ' + noKeyword + ' all-day event(s) skipped — no travel keyword match');
  try {
    // Only cache a fully-resolved array. A blank id cached here is a blank id
    // for the next ten minutes, including for whatever nightlyRun does next.
    var allResolved = travel.every(function(t) { return !!t.tripId; });
    if (allResolved) {
      CacheService.getScriptCache().put(scriptCacheKey, JSON.stringify(travel), 600);
    } else {
      Logger.log('getUpcomingTravel_: not caching — ' +
                 travel.filter(function(t) { return !t.tripId; }).length +
                 ' trip(s) have no id yet');
    }
  } catch (e_) {}
  return travel.slice();
}

/**
 * Suppresses shorter multi-day events that are adjacent to or overlapping
 * a STRICTLY longer event — removes hotel stays, pre-trip accommodations, etc.
 * from appearing as standalone trips when they are part of a larger journey.
 *
 * Adjacency tolerance: 1 day (handles check-out day N / check-in day N+1 patterns).
 * Equal-duration events are NEVER suppressed (two back-to-back trips of equal
 * length are both kept as separate entries).
 *
 * Algorithm:
 *   1. Sort by duration descending (longer trips first)
 *   2. For each event, if a STRICTLY longer accepted event is already nearby, suppress it
 *   3. Re-sort by startDate ascending for output
 *
 * @param {Array} trips - Sorted array of trip objects from getUpcomingTravel_()
 * @returns {Array} Filtered array with sub-events removed
 */
/**
 * Whether two yyyy-MM-dd ranges are close enough to be the same thing.
 *
 * Hoisted out of filterSubEvents_ so the trip registry's matcher and the
 * sub-event filter share ONE implementation of this arithmetic rather than two
 * copies that could drift. They pass different tolerances and mean different
 * things by "close": 1 day here (a hotel checking out the day a trip starts),
 * 14 in the registry (a rebooked flight moving a trip).
 *
 * @returns {boolean}
 */
function tripRangesNearby_(a, b, toleranceDays) {
  function parse(s) {
    var q = String(s || '').split('-');
    if (q.length < 3) return null;
    var d = new Date(parseInt(q[0], 10), parseInt(q[1], 10) - 1, parseInt(q[2], 10));
    return isNaN(d.getTime()) ? null : d;
  }
  var tol    = (typeof toleranceDays === 'number') ? toleranceDays : 1;
  var aStart = parse(a && a.startDate), aEnd = parse((a && a.endDate) || (a && a.startDate));
  var bStart = parse(b && b.startDate), bEnd = parse((b && b.endDate) || (b && b.startDate));
  if (!aStart || !bStart) return false;
  if (!aEnd) aEnd = aStart;
  if (!bEnd) bEnd = bStart;
  var gapAB = Math.round((bStart - aEnd) / 86400000);   // negative = overlap
  var gapBA = Math.round((aStart - bEnd) / 86400000);
  return gapAB <= tol && gapBA <= tol;
}

function filterSubEvents_(trips) {
  if (trips.length <= 1) return trips;

  // Parse a yyyy-MM-dd string into a local midnight Date (avoids TZ parsing issues)
  function parseDateStr(s) {
    var p = s.split('-');
    return new Date(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10));
  }

  // Inclusive duration in days (endDate is already stored as inclusive)
  function duration(t) {
    return Math.round((parseDateStr(t.endDate) - parseDateStr(t.startDate)) / 86400000) + 1;
  }

  // Overlapping, or separated by <= 1 day — which handles a hotel checking out
  // on day N immediately before a trip starting on day N+1. Shared with the trip
  // registry's matcher via tripRangesNearby_.
  function isNearby(a, b) { return tripRangesNearby_(a, b, 1); }

  // Sort by duration descending so longer "parent" trips are evaluated first
  var sorted = trips.slice().sort(function(a, b) {
    var dd = duration(b) - duration(a);
    if (dd !== 0) return dd;
    return a.startDate < b.startDate ? -1 : 1; // tie-break: earlier start first
  });

  var accepted = [];
  sorted.forEach(function(trip) {
    var dur = duration(trip);
    // Suppress only if a STRICTLY longer accepted trip is nearby
    // (equal-duration consecutive trips are kept — they are separate destinations)
    // Cruise entries are never suppressed — they are the primary representation
    // of the cruise period and have already absorbed their component events.
    var isSubEvent = !trip.isCruise && accepted.some(function(acc) {
      return duration(acc) > dur && isNearby(acc, trip);
    });

    if (isSubEvent) {
      Logger.log('getUpcomingTravel_: suppressed sub-event "' + trip.label +
                 '" (' + trip.startDate + ' – ' + trip.endDate + ', ' + dur + 'd)' +
                 ' — absorbed into a nearby longer trip');
    } else {
      accepted.push(trip);
    }
  });

  // Re-sort by startDate ascending for consistent output order
  accepted.sort(function(a, b) { return a.startDate < b.startDate ? -1 : 1; });
  return accepted;
}

// ---- 3-2-1 classification ---------------------------------------------------

/**
 * Classifies a vacation block by duration.
 * @param {number} weekdays
 * @param {string} startDate 'yyyy-MM-dd'
 * @param {string} endDate   'yyyy-MM-dd' (inclusive)
 * @returns {'longWeekend'|'midSizeWeek'|'bigPivot'}
 */
function classifyPTOBlock_(weekdays, startDate, endDate) {
  var start    = new Date(startDate);
  var end      = new Date(endDate);
  var calDays  = Math.round((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000)) + 1;
  if (weekdays <= 3 && calDays <= 5) return 'longWeekend';
  if (weekdays <= 7)                 return 'midSizeWeek';
  return 'bigPivot';
}

// ---- House Guests -----------------------------------------------------------

/**
 * Reads multi-day all-day events from gap calendars (shared chaos) whose
 * title OR description contains at least one guest keyword.
 * Used for the Guests subtab and morning email ticker (Issue #150).
 *
 * @param  {Object} cfg  From readPTOConfig_()
 * @param  {number} [backDays]  Also look this many days back (the Guests screen's past stays); default 0.
 * @returns {Array} [{ label, arrivalDate, departureDate, durationDays, daysAway, calendarName }]
 */
function getUpcomingGuests_(cfg, backDays) {
  var guestKeywords = cfg.guestKeywords || [];
  if (guestKeywords.length === 0) return []; // safety: never return everything without a keyword filter

  var tz    = Session.getScriptTimeZone();
  var today = new Date();
  today.setHours(0, 0, 0, 0);
  var end = new Date(today.getTime() + 180 * 24 * 60 * 60 * 1000);
  var from = new Date(today.getTime() - (Math.max(0, parseInt(backDays, 10) || 0)) * 24 * 60 * 60 * 1000);

  // Scan gap calendars only (excludes work/PTO calendar)
  var gapCalNames = (cfg.gapCalendarsRaw || '').split(',')
    .map(function(n) { return n.trim(); })
    .filter(function(n) { return n && n !== cfg.calendarName; });

  var results = [];
  var seen    = {};

  for (var c = 0; c < gapCalNames.length; c++) {
    var cal = getCalendarByName_(gapCalNames[c]);
    if (!cal) continue;

    var events = cal.getEvents(from, end);
    for (var i = 0; i < events.length; i++) {
      var ev = events[i];
      if (!ev.isAllDayEvent()) continue;

      var evStart      = ev.getAllDayStartDate();
      var evEndExcl    = ev.getAllDayEndDate();
      var durationDays = Math.round((evEndExcl.getTime() - evStart.getTime()) / (24 * 60 * 60 * 1000));
      if (durationDays < 2) continue; // single-day events are not guest stays

      var title    = ev.getTitle().trim();
      var descRaw  = '';
      try { descRaw = ev.getDescription() || ''; } catch (de) {}
      var titleLow = title.toLowerCase();
      var descLow  = descRaw.toLowerCase();

      // Must match at least one guest keyword in title OR description
      var matched = false;
      for (var ki = 0; ki < guestKeywords.length; ki++) {
        if (guestKeywords[ki] && (titleLow.indexOf(guestKeywords[ki]) !== -1 || descLow.indexOf(guestKeywords[ki]) !== -1)) {
          matched = true;
          break;
        }
      }
      if (!matched) continue;

      var evEndIncl = new Date(evEndExcl.getTime() - 24 * 60 * 60 * 1000);
      var startStr  = Utilities.formatDate(evStart,   tz, 'yyyy-MM-dd');
      var endStr    = Utilities.formatDate(evEndIncl, tz, 'yyyy-MM-dd');
      var key       = title + '|' + startStr;
      if (seen[key]) continue;
      seen[key] = true;

      var daysAway = Math.round((evStart.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));

      results.push({
        label:        title,
        arrivalDate:  startStr,
        departureDate: endStr,
        durationDays: durationDays,
        daysAway:     daysAway,
        calendarName: gapCalNames[c],
      });
    }
  }

  results.sort(function(a, b) { return a.arrivalDate < b.arrivalDate ? -1 : 1; });
  return results;
}

// ---- Clear window finder ----------------------------------------------------

/**
 * Finds runs of consecutive clear workdays across all gap calendars.
 * "Clear" = no events on that day in ANY gap calendar.
 * Weekends don't break a run but aren't counted toward it.
 *
 * @param {Array}  gapCalendars
 * @param {Date}   today
 * @param {number} lookAheadDays (default 90)
 * @param {number} minDays       (default 3)
 * @returns {Array} Up to 3 windows: [{ startDate, endDate, workdays }]
 */
/**
 * For the clear-window scan: true for a multi-day all-day event that is a trip only
 * other people are on (its TripMeta Traveller). Unknown trips count as everyone's.
 */
function ptoSkipOthersTrip_(name) {
  var peopleOf = null;
  try { peopleOf = tripPeopleIndex_(); } catch (e) { return null; }
  var tz = Session.getScriptTimeZone();
  return function(ev) {
    if (!ev.isAllDayEvent()) return false;
    var key = Utilities.formatDate(ev.getAllDayStartDate(), tz, 'yyyy-MM-dd') + '|' + ev.getTitle();
    var who = peopleOf(key).travellers;
    return who.length > 0 && who.indexOf(name) === -1;
  };
}

function findClearWindows_(gapCalendars, today, lookAheadDays, minDays, scannedEvents, skipEvent) {
  lookAheadDays = lookAheadDays || PTO_GAP_SCAN_DAYS_;
  minDays       = minDays       || 3;

  var tz      = Session.getScriptTimeZone();
  var scanEnd = new Date(today.getTime() + lookAheadDays * 24 * 60 * 60 * 1000);
  var blocked = {}; // dateStr → true

  // Collect all events across gap calendars → blocked days
  for (var c = 0; c < gapCalendars.length; c++) {
    // scannedEvents[c] is the SAME fetch getMilestones_ uses — see scanGapCalendars_.
    // Falls back to its own fetch when called standalone, which is cheap and bounded
    // (one getEvents over a 90-day window), unlike the all-calendar scan the morning
    // fix deliberately refuses to repeat.
    var events = (scannedEvents && scannedEvents[c]) || gapCalendars[c].getEvents(today, scanEnd);
    for (var e = 0; e < events.length; e++) {
      var ev = events[e];
      // A trip that's only someone else's (WorkTrips.js) leaves this person's days clear.
      if (skipEvent) { try { if (skipEvent(ev)) continue; } catch (skipErr) {} }
      if (ev.isAllDayEvent()) {
        var evStart  = ev.getAllDayStartDate();
        var evEndExcl = ev.getAllDayEndDate(); // exclusive
        var d = new Date(evStart.getTime());
        d.setHours(0, 0, 0, 0);
        while (d < evEndExcl) {
          blocked[Utilities.formatDate(d, tz, 'yyyy-MM-dd')] = true;
          d.setDate(d.getDate() + 1);
        }
      } else {
        // Timed event — block just its day
        var dateStr2 = Utilities.formatDate(ev.getStartTime(), tz, 'yyyy-MM-dd');
        blocked[dateStr2] = true;
      }
    }
  }

  // Walk forward, tracking runs of clear workdays
  var windows  = [];
  var runStart = null;
  var runLast  = null;
  var runDays  = 0;
  var d2 = new Date(today.getTime());
  d2.setDate(d2.getDate() + 1); // start tomorrow
  d2.setHours(0, 0, 0, 0);

  while (d2 <= scanEnd && windows.length < 3) {
    var dow     = d2.getDay();
    var dateStr = Utilities.formatDate(d2, tz, 'yyyy-MM-dd');

    if (dow === 0 || dow === 6) {
      // Weekend — skip (doesn't break or count toward run)

    } else if (blocked[dateStr]) {
      // Blocked workday — end the run
      if (runDays >= minDays) {
        windows.push({ startDate: runStart, endDate: runLast, workdays: runDays });
      }
      runStart = null;
      runLast  = null;
      runDays  = 0;

    } else {
      // Clear workday — extend the run
      if (!runStart) runStart = dateStr;
      runLast = dateStr;
      runDays++;
    }

    d2.setDate(d2.getDate() + 1);
  }

  // Capture final run if scan ended mid-run
  if (runDays >= minDays && windows.length < 3 && runStart) {
    windows.push({ startDate: runStart, endDate: runLast, workdays: runDays });
  }

  return windows;
}

// ---- Milestone finder -------------------------------------------------------

/**
 * Finds upcoming all-day events on gap calendars matching milestone keywords.
 * @param {Array}  gapCalendars
 * @param {Object} cfg
 * @param {Date}   today
 * @returns {Array} [{ label, date, daysUntil, calendarName }]
 */
/** Pure: a milestone countdown's title, "📍 Wedding · Sat Feb 13" (its date, which stays right; a day count goes stale). */
function ptoMilestoneTitle_(ms) {
  var p = String(ms.date || '').split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
  if (p.length !== 3 || isNaN(d.getTime())) return '📍 ' + ms.label;
  return '📍 ' + ms.label + ' · ' + ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()] + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()] + ' ' + d.getUTCDate();
}

function getMilestones_(gapCalendars, cfg, today, scannedEvents) {
  var tz       = Session.getScriptTimeZone();
  // Was a hardcoded 90 while findClearWindows_ took its 90 as a parameter — equal by
  // coincidence, not by agreement, which is what made the duplicate fetch invisible.
  var end      = new Date(today.getTime() + PTO_GAP_SCAN_DAYS_ * 24 * 60 * 60 * 1000);
  var keywords = cfg.milestoneKeywords;
  var results  = [];
  var seen     = {};

  for (var c = 0; c < gapCalendars.length; c++) {
    var calName = gapCalendars[c].getName();
    var events  = (scannedEvents && scannedEvents[c]) || gapCalendars[c].getEvents(today, end);
    for (var e = 0; e < events.length; e++) {
      var ev    = events[e];
      if (!ev.isAllDayEvent()) continue;
      var title = ev.getTitle().trim();
      var tLow  = title.toLowerCase();

      var match = false;
      for (var k = 0; k < keywords.length; k++) {
        if (tLow.indexOf(keywords[k]) !== -1) { match = true; break; }
      }
      if (!match) continue;

      var evDate   = ev.getAllDayStartDate();
      var dateStr  = Utilities.formatDate(evDate, tz, 'yyyy-MM-dd');
      var seenKey  = title + '|' + dateStr;
      if (seen[seenKey]) continue;
      seen[seenKey] = true;

      var daysUntil = Math.round((evDate.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));
      // An event already under way (a trip that started before today still overlaps the scan): nothing to count down to.
      if (daysUntil < 0) continue;
      results.push({ label: title, date: dateStr, daysUntil: daysUntil, calendarName: calName });
    }
  }

  results.sort(function(a, b) { return a.date < b.date ? -1 : 1; });
  return results;
}

// ---- Vacation accrual cap (Ahmed only — Verizon-specific) --------------------

// Verizon's vacation accrual cap drops from 150% to 125% of the annual
// vacation benefit on this date. Applies to Ahmed only — Victoria's PTO
// profile (readVictoriaPTOConfig_) has no accrual cap concept.
var ACCRUAL_CAP_SWITCH_DATE_ = '2026-12-31';

/**
 * Computes Ahmed's vacation accrual-cap status: current balance vs. the cap,
 * the next monthly accrual date, and whether he's on track to still be over
 * the cap on that date (in which case that month's accrual is permanently
 * lost, per Verizon's policy — missed accruals are not made up later).
 *
 * Accrual runs monthly Jan-Oct only (~10%/month); there is no accrual in
 * Nov/Dec, so the "next accrual date" rolls to next January during those
 * months.
 *
 * @param {Object} cfg          - from readPTOConfig_() (Ahmed only)
 * @param {number} usedVacDays  - vacation days already taken this year (stats.used.vacationDays)
 * @param {Array}  events       - ptoResult.events (from getPTOEvents_()) — used to net out
 *                                planned Vacation days landing before the next accrual date
 * @param {Date}   today
 * @returns {Object} accrual-cap status
 */
function computeAccrualCapStatus_(cfg, usedVacDays, events, today) {
  var tz       = Session.getScriptTimeZone();
  var todayStr = Utilities.formatDate(today, tz, 'yyyy-MM-dd');

  var annualBenefitHrs = cfg.vacationDays * 8;
  var capPct = todayStr >= ACCRUAL_CAP_SWITCH_DATE_ ? 1.25 : 1.50;
  var capHrs = annualBenefitHrs * capPct;

  // Today's real balance: annual benefit + rollover, minus days actually
  // taken. Deliberately NOT subtracting planned-but-not-yet-taken days —
  // those don't reduce the real balance until they land.
  var currentBalanceHrs = (cfg.vacationDays + cfg.rolloverDays - usedVacDays) * 8;

  // ---- Next monthly accrual date (Jan-Oct only) ----------------------------
  var accrualDay = cfg.accrualDay || PTO_DEFAULT_ACCRUAL_DAY_;
  var y = today.getFullYear();
  var m = today.getMonth(); // 0-11
  var d = today.getDate();
  var candidateMonth = d > accrualDay ? m + 1 : m;
  var nextAccrualDate = (candidateMonth > 9)
    ? new Date(y + 1, 0, accrualDay)   // past Oct's accrual (or in Nov/Dec) — next accrual is next January
    : new Date(y, candidateMonth, accrualDay);
  var nextAccrualDateStr = Utilities.formatDate(nextAccrualDate, tz, 'yyyy-MM-dd');

  // Planned Vacation days landing before the next accrual date will reduce
  // the balance by then, same as if already taken.
  var plannedHrsBeforeAccrual = 0;
  for (var i = 0; i < events.length; i++) {
    var ev = events[i];
    if (ev.type === 'Vacation' && ev.status === 'Planned' && ev.startDate < nextAccrualDateStr) {
      plannedHrsBeforeAccrual += (ev.weekdays || 0) * 8;
    }
  }

  var projectedBalanceAtAccrual = currentBalanceHrs - plannedHrsBeforeAccrual;
  var atRisk                    = projectedBalanceAtAccrual > capHrs;
  var hoursToClearByAccrual     = atRisk ? (projectedBalanceAtAccrual - capHrs) : 0;
  var suggestedDaysToTake       = atRisk ? Math.ceil(hoursToClearByAccrual / 8) : 0;

  return {
    capPct:                    capPct,
    annualBenefitHrs:          annualBenefitHrs,
    capHrs:                    capHrs,
    currentBalanceHrs:         currentBalanceHrs,
    nextAccrualDate:           nextAccrualDateStr,
    projectedBalanceAtAccrual: projectedBalanceAtAccrual,
    atRisk:                    atRisk,
    hoursToClearByAccrual:     hoursToClearByAccrual,
    suggestedDaysToTake:       suggestedDaysToTake,
  };
}

/**
 * checkAccrualCapRisk_()
 * Called from writePTOSnapshot_() once accrualCap status is computed. Ahmed
 * only — Victoria's PTO profile has no accrual cap. Writes a High flag
 * (dashboard Flags tab + a Slack log ping) when Ahmed is on track to still be
 * over the accrual cap on the next monthly accrual date, meaning that
 * month's accrual would be permanently lost (Verizon does not make up missed
 * accruals). Deduplicated by writeFlags()'s key fingerprinting, keyed per
 * accrual date — so each at-risk month can flag independently rather than
 * firing once ever.
 *
 * @param {Object} accrualCapStatus - from computeAccrualCapStatus_()
 */
function checkAccrualCapRisk_(accrualCapStatus) {
  if (!accrualCapStatus || !accrualCapStatus.atRisk) return;

  var reason = 'Vacation balance is ' + Math.round(accrualCapStatus.currentBalanceHrs) +
    ' hrs, projected to still be over the ' + Math.round(accrualCapStatus.capHrs) +
    ' hr cap (' + Math.round(accrualCapStatus.capPct * 100) + '%) on ' +
    accrualCapStatus.nextAccrualDate + ' — take ' + accrualCapStatus.suggestedDaysToTake +
    ' more vacation day(s) before then to avoid losing that month\'s accrual.';

  var flag = {
    source:  'PTO',
    flag:    'Vacation accrual at risk — cap reached before next accrual',
    reason:  reason,
    urgency: 'High',
    key:     'pto_accrual_cap_risk_' + accrualCapStatus.nextAccrualDate,
  };

  var written = writeFlags([flag]);
  if (written > 0) {
    Logger.log('checkAccrualCapRisk_: wrote accrual-cap-risk flag for ' + accrualCapStatus.nextAccrualDate);
    try { sendSlackLog_('🏖️ Vacation accrual at risk — ' + reason); } catch (e) {}
  }
}

// ---- Stats computation ------------------------------------------------------

/**
 * Computes all PTO stats from events and config.
 * @param {{ events, holidays, holidaySet }} ptoResult - from getPTOEvents_()
 * @param {Object} cfg   - from readPTOConfig_()
 * @param {Date}   today
 * @returns {Object} full stats object
 */
function computePTOStats_(ptoResult, cfg, today) {
  var events   = ptoResult.events;
  var holidays = ptoResult.holidays;
  var tz       = Session.getScriptTimeZone();

  // ---- Used / Planned totals ----------------------------------------------
  var usedVacDays  = 0, plannedVacDays  = 0;
  var usedPersHrs  = 0, plannedPersHrs  = 0;

  for (var i = 0; i < events.length; i++) {
    var ev = events[i];
    if (ev.type === 'Vacation') {
      if (ev.status === 'Used') usedVacDays    += ev.weekdays;
      else                      plannedVacDays  += ev.weekdays;
    } else if (ev.type === 'PTO-Personal') {
      if (ev.status === 'Used') usedPersHrs     += ev.hours;
      else                      plannedPersHrs  += ev.hours;
    }
  }

  var totalVacDays = cfg.vacationDays + cfg.rolloverDays;
  var totalPersHrs = cfg.personalHours;
  usedVacDays = ptoDays_(usedVacDays); plannedVacDays = ptoDays_(plannedVacDays);   // part days add up cleanly (Dec 28)
  var remVacDays   = ptoDays_(totalVacDays - usedVacDays  - plannedVacDays);
  var remPersHrs   = totalPersHrs - usedPersHrs  - plannedPersHrs;

  // ---- Burn-down pace -----------------------------------------------------
  // Combine vacation days + PTO-Personal hours (÷8 per day) so that events
  // named "PTO" (personal pool) are included alongside "Vacation" events.
  // Banked sick / personal time (personalResets false) is shown, never counted toward the pace.
  var pk = cfg.personalResets === false ? 0 : 1;
  var usedAllDays    = Math.round((usedVacDays    + pk * usedPersHrs    / 8) * 10) / 10;
  var plannedAllDays = Math.round((plannedVacDays + pk * plannedPersHrs / 8) * 10) / 10;
  var totalAllDays   = Math.round((totalVacDays   + pk * totalPersHrs   / 8) * 10) / 10;

  var yearStart  = new Date(cfg.year, 0, 1);
  var dayOfYear  = Math.max(1, Math.round((today.getTime() - yearStart.getTime()) / (24 * 60 * 60 * 1000)));
  var totalDays  = 365;
  var idealUsed  = Math.round((dayOfYear / totalDays) * totalAllDays * 10) / 10;
  var paceGap    = Math.round((usedAllDays - idealUsed) * 10) / 10;
  var paceStatus = paceGap >= 1 ? 'ahead' : paceGap <= -2 ? 'behind' : 'on-track';
  var projYearEnd = usedAllDays + plannedAllDays;
  var projUnused  = totalAllDays - projYearEnd;

  // ---- 3-2-1 classification -----------------------------------------------
  var threeToOne = {
    longWeekends: { target: 3, used: 0, planned: 0 },
    midSizeWeeks:  { target: 2, used: 0, planned: 0 },
    bigPivot:      { target: 1, used: 0, planned: 0 },
  };

  for (var j = 0; j < events.length; j++) {
    var ev2 = events[j];
    if (ev2.type !== 'Vacation') continue;
    var cat   = classifyPTOBlock_(ev2.weekdays, ev2.startDate, ev2.endDate);
    var field = cat === 'longWeekend' ? 'longWeekends' : cat === 'midSizeWeek' ? 'midSizeWeeks' : 'bigPivot';
    if (ev2.status === 'Used') threeToOne[field].used++;
    else                       threeToOne[field].planned++;
  }

  // ---- Next PTO -----------------------------------------------------------
  var nextPTO = null;
  for (var k = 0; k < events.length; k++) {
    var ev3 = events[k];
    if (ev3.status === 'Planned') {
      var evDate   = new Date(ev3.startDate);
      var daysAway = Math.round((evDate.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));
      nextPTO = { daysUntil: daysAway, label: ev3.label, startDate: ev3.startDate, type: ev3.type };
      break;
    }
  }

  // ---- Buffer remaining ---------------------------------------------------
  var bufRemaining = readPTOBufferRemaining_(cfg);

  // ---- Remaining holidays -------------------------------------------------
  var todayStr = Utilities.formatDate(today, tz, 'yyyy-MM-dd');
  var remainHolidays = holidays.filter(function(h) { return h.date >= todayStr; });

  return {
    year:    cfg.year,
    config:  {
      vacationDays:  cfg.vacationDays,
      personalHours: cfg.personalHours,
      personalResets: cfg.personalResets !== false,
      personalLabel: cfg.personalResets === false ? 'Sick / personal' : 'Personal Time',
      rolloverDays:  cfg.rolloverDays,
      bufferDays:    cfg.bufferDays,
    },
    used:     { vacationDays: usedVacDays,   personalHours: usedPersHrs },
    planned:  { vacationDays: plannedVacDays, personalHours: plannedPersHrs },
    remaining:{ vacationDays: remVacDays,    personalHours: remPersHrs },
    burnDown: {
      dayOfYear:        dayOfYear,
      totalDays:        totalDays,
      idealUsedToDate:  idealUsed,
      actualUsedToDate: usedAllDays,
      paceGap:          paceGap,
      paceStatus:       paceStatus,
      projectedYearEnd: projYearEnd,
      projectedUnused:  projUnused,
    },
    threeToOneStatus: threeToOne,
    bufferStatus:     { total: cfg.bufferDays, remaining: bufRemaining },
    nextPTO:          nextPTO,
    events:           events,
    holidays:         remainHolidays,
    // clearWindows, milestones, upcomingTravel added by writePTOSnapshot_()
  };
}

// ---- VERA Calendar recommendations ------------------------------------------

// ---- Buffer day: when it's worth suggesting (Nov 28) -------------------------------------------

var PTO_BUFFER_NO_BREAK_DAYS_ = 42, PTO_BUFFER_BACKOFF_AFTER_ = 3;

/** Pure: iso + n days. */
function ptoAddIso_(iso, n) { var d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

/**
 * Pure: whether one workday is worth a buffer day. ctx: {off: {iso: label} (PTO and holidays),
 * travel: [{from, to, label}], packed: {iso: true}, busyDays (Mon–Thu of the nearest Friday's
 * week), heavyMin, sinceOff, backoff}. nearest: the nearest Friday (heavy and no-break apply there).
 * → {date, why, kind: 'bridge'|'long'|'heavy'|'break'} or null.
 *   bridge: a workday between two days off (Tue PTO, Thu PTO → Wed), joining them into one break;
 *   long: a Friday with Thursday or Monday off, a Monday with Friday or Tuesday off (a 4-day weekend).
 */
function ptoBufferFor_(day, ctx, nearest) {
  var off = ctx.off || {}, travel = ctx.travel || [];
  var trip = function(iso) { var t = travel.filter(function(x) { return x.from && iso >= x.from && iso <= (x.to || x.from); })[0]; return t ? (t.label || 'your trip') : ''; };
  var offLabel = function(iso) { return off[iso] || trip(iso); };
  var dow = new Date(day + 'T12:00:00Z').getUTCDay();
  if (dow === 0 || dow === 6) return null;
  if (offLabel(day) || (ctx.packed || {})[day]) return null;     // already off, traveling, or a packed day
  var prevWork = ptoAddIso_(day, dow === 1 ? -3 : -1), nextWork = ptoAddIso_(day, dow === 5 ? 3 : 1);
  var before = offLabel(prevWork), after = offLabel(nextWork);
  if (before && after) return { date: day, kind: 'bridge', why: 'joins ' + before + ' and ' + after + ' into one break' };
  if (dow === 5 && after) return { date: day, kind: 'long', why: 'makes a 4-day weekend with ' + after + ' on Monday' };
  if (dow === 5 && before) return { date: day, kind: 'long', why: 'makes a 4-day weekend with ' + before + ' on Thursday' };
  if (dow === 1 && before) return { date: day, kind: 'long', why: 'makes a 4-day weekend with ' + before + ' on Friday' };
  if (dow === 1 && after) return { date: day, kind: 'long', why: 'makes a 4-day weekend with ' + after + ' on Tuesday' };
  if (!nearest) return null;
  if (ctx.backoff) return null;                                 // you deleted 3 in a row: only long weekends and bridges for now
  if ((ctx.busyDays || 0) >= (ctx.heavyMin || 3)) return { date: day, kind: 'heavy', why: 'a heavy week (' + ctx.busyDays + ' packed days before it)' };
  if ((ctx.sinceOff || 0) >= PTO_BUFFER_NO_BREAK_DAYS_) return { date: day, kind: 'break', why: 'no day off in ' + Math.floor(ctx.sinceOff / 7) + ' weeks' };
  return null;
}
/**
 * Pure: the day to suggest from the workdays ahead (earliest first): a bridge, then a 4-day
 * weekend, then this week's Friday if the week is heavy or there's been no break in 6 weeks.
 * isPacked(iso), when given, is asked only about a day that would otherwise be picked.
 */
function ptoBufferChoose_(days, ctx, isPacked) {
  var got = {}, firstFri = (days || []).filter(function(d) { return new Date(d + 'T12:00:00Z').getUTCDay() === 5; })[0];
  ctx.packed = ctx.packed || {};
  (days || []).forEach(function(d) {
    var r = ptoBufferFor_(d, ctx, d === firstFri);
    if (!r || got[r.kind]) return;
    if (isPacked && isPacked(d)) { ctx.packed[d] = true; return; }
    got[r.kind] = r;
  });
  return got.bridge || got.long || got.heavy || got['break'] || null;
}
/** Days off (PTO, holidays) and trips, from the PTO stats. */
function ptoBufferContext_(stats, cfg, today) {
  var off = {}, travel = [];
  (stats.events || []).forEach(function(e) {
    if (!e.startDate) return;
    for (var d = String(e.startDate).slice(0, 10), n = 0; d <= String(e.endDate || e.startDate).slice(0, 10) && n < 60; d = ptoAddIso_(d, 1), n++) off[d] = off[d] || (e.label || 'PTO');
  });
  (stats.holidays || []).forEach(function(h) { if (h && h.date) off[h.date] = off[h.date] || h.label || 'a holiday'; });
  try { var y = today.getFullYear(); [y, y + 1].forEach(function(yy) { var hs = ptsVerizonHolidays_(yy); Object.keys(hs).forEach(function(k) { off[k] = off[k] || hs[k]; }); }); } catch (e) {}
  (stats.upcomingTravel || []).forEach(function(t) { if (t && t.arrivalDate) travel.push({ from: String(t.arrivalDate).slice(0, 10), to: String(t.departureDate || t.arrivalDate).slice(0, 10), label: t.label }); });
  ((cfg && cfg.vacationBlocks) || []).forEach(function(b) { if (b && b.start) travel.push({ from: b.start, to: b.end || b.start, label: b.label || 'trip' }); });
  // The last day off before today (PTO, holiday, trip), for "no day off in 6 weeks".
  var todayIso = ptoAddIso_(today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0'), 0), last = '';
  Object.keys(off).forEach(function(d) { if (d < todayIso && d > last) last = d; });
  travel.forEach(function(t) { var end = t.to < todayIso ? t.to : (t.from < todayIso ? ptoAddIso_(todayIso, -1) : ''); if (end && end > last) last = end; });
  var since = last ? Math.round((Date.parse(todayIso + 'T12:00:00Z') - Date.parse(last + 'T12:00:00Z')) / 86400000) : 0;
  return { off: off, travel: travel, busyDays: 0, packed: {}, sinceOff: since, heavyMin: 3, backoff: false };
}
/** Pure: the packed days a heavy week needs: 2 in Oct–Dec when more buffer days are left than days to the year's end that make a long weekend or a bridge, else 3. */
function ptoBufferHeavyMin_(todayIso, remaining, ctx) {
  if (+String(todayIso).slice(5, 7) < 10) return 3;
  var end = String(todayIso).slice(0, 4) + '-12-31', n = 0;
  for (var d = ptoAddIso_(todayIso, 1); d <= end; d = ptoAddIso_(d, 1)) { var r = ptoBufferFor_(d, { off: ctx.off, travel: ctx.travel, packed: {} }, false); if (r) n++; }
  return (remaining || 0) > n ? 2 : 3;
}
/** That day has 3+ meetings or 3+ hours of them. */
function ptoDayPacked_(iso) {
  var day = new Date(iso + 'T00:00:00'), end = new Date(day.getTime() + 86400000), meetings = 0, mins = 0;
  CalendarApp.getAllCalendars().forEach(function(cal) { try { cal.getEvents(day, end).forEach(function(ev) { if (ev.isAllDayEvent()) return; meetings++; mins += (ev.getEndTime() - ev.getStartTime()) / 60000; }); } catch (e) {} });
  return meetings >= 3 || mins >= 180;
}
/** Heavy days Mon–Thu of a Friday's week: more than 4 meetings or 5 hours, as the capacity check counts them. */
function ptoWeekBusyDays_(fridayIso) {
  if (!fridayIso) return 0;
  var n = 0, cals = CalendarApp.getAllCalendars();
  for (var k = 4; k >= 1; k--) {
    var day = new Date(ptoAddIso_(fridayIso, -k) + 'T00:00:00'), end = new Date(day.getTime() + 86400000), meetings = 0, mins = 0;
    cals.forEach(function(cal) { try { cal.getEvents(day, end).forEach(function(ev) { if (ev.isAllDayEvent()) return; meetings++; mins += (ev.getEndTime() - ev.getStartTime()) / 60000; }); } catch (e) {} });
    if (meetings > 4 || mins > 300) n++;
  }
  return n;
}

// ============================================================
// PTO MEMORY — stateful suggestion store
// ============================================================

/**
 * Loads the PTO Memory tab into an array of objects.
 * Returns [] if the tab is missing or has no data rows.
 * Columns: Start Date | End Date | Workdays | GCal Event ID | Status | Suggested On
 */
function loadPTOMemory_(ss) {
  var sheet = ss.getSheetByName(TABS.PTO_MEMORY);
  if (!sheet || sheet.getLastRow() < 2) return [];
  var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 6).getValues();
  return rows
    .filter(function(r) { return r[0] !== ''; })
    .map(function(r) {
      return {
        startDate:   String(r[0]).trim(),
        endDate:     String(r[1]).trim(),
        workdays:    Number(r[2]) || 0,
        eventId:     String(r[3]).trim(),
        status:      String(r[4]).trim(),   // 'suggested' | 'declined'
        suggestedOn: String(r[5]).trim(),
      };
    });
}

/**
 * Persists PTO Memory back to the sheet.
 * Only writes `declined` entries — `suggested` entries are regenerated each run
 * so there is no need to persist them across nights.
 */
function savePTOMemory_(ss, entries) {
  var sheet = ss.getSheetByName(TABS.PTO_MEMORY);
  if (!sheet) return; // tab not created yet — silent skip

  // Clear existing data rows
  if (sheet.getLastRow() > 1) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 6).clearContent();
  }

  var toSave = entries.filter(function(e) { return e.status === 'declined'; });
  if (toSave.length === 0) return;

  var rows = toSave.map(function(e) {
    return [e.startDate, e.endDate, e.workdays, e.eventId, e.status, e.suggestedOn];
  });
  sheet.getRange(2, 1, rows.length, 6).setValues(rows);
}

/**
 * Writes (or refreshes) 3 types of events in the "Vera" calendar:
 *   Type 1 — PTO Suggestions (clear windows mapped to 3-2-1 needs)
 *   Type 2 — Buffer Day Alert (tentative Friday when trigger condition met)
 *   Type 3 — Milestone Countdowns (from gap calendars, keyword-matched)
 *
 * Clears previous VERA-managed events before rewriting.
 * Accepts optional `ss` (Spreadsheet) and `memory` (loaded PTO Memory) for
 * stateful declined-window tracking.
 */
function writeVERARecommendations_(stats, cfg, ss, memory) {
  var vera = getCalendarByName_(cfg.veraCalendarName);
  if (!vera) {
    Logger.log('PTO: "' + cfg.veraCalendarName + '" calendar not found — skipping recommendations.');
    return;
  }

  var tz    = Session.getScriptTimeZone();
  var today = new Date();
  today.setHours(0, 0, 0, 0);
  // Scan slightly into the past to catch stale events
  var scanFrom = new Date(today.getTime() - 3 * 24 * 60 * 60 * 1000);
  var scanTo   = new Date(today.getTime() + 120 * 24 * 60 * 60 * 1000);

  var existing = vera.getEvents(scanFrom, scanTo);

  // ---- Type 1: PTO Suggestions (stateful — respects declined windows) ------

  // a. Build set of GCal event IDs currently on the Vera calendar
  var currentEventIds = {};
  var todayStr = Utilities.formatDate(today, tz, 'yyyy-MM-dd');
  for (var ci = 0; ci < existing.length; ci++) {
    if (existing[ci].getTitle().indexOf('VERA Suggestion:') === 0) {
      currentEventIds[existing[ci].getId()] = true;
    }
  }

  // b. Reconcile memory: detect deletions (= user declined the suggestion)
  var workingMemory = memory ? memory.slice() : [];
  for (var mi = 0; mi < workingMemory.length; mi++) {
    var mem = workingMemory[mi];
    if (mem.status !== 'suggested') continue;          // already declined — skip
    if (mem.startDate < todayStr)   { workingMemory.splice(mi--, 1); continue; } // expired — drop
    if (!currentEventIds[mem.eventId]) {
      // Event is GONE — user deleted it → mark declined
      mem.status = 'declined';
      Logger.log('PTO Memory: window ' + mem.startDate + ' was declined (event deleted).');
    }
    // If still present → keep as 'suggested' (user has not acted on it yet)
  }

  // c. Build declined set from updated memory
  var declinedSet = {};
  for (var di = 0; di < workingMemory.length; di++) {
    if (workingMemory[di].status === 'declined') {
      declinedSet[workingMemory[di].startDate] = true;
    }
  }

  // d. Delete all existing suggestion events from calendar (clean slate for recreation)
  for (var i = 0; i < existing.length; i++) {
    if (existing[i].getTitle().indexOf('VERA Suggestion:') === 0) {
      try { existing[i].deleteEvent(); } catch(e) {}
    }
  }

  // e. Recreate suggestions — skip any window the user has declined
  var t31        = stats.threeToOneStatus;
  var longNeeded = Math.max(0, t31.longWeekends.target - t31.longWeekends.used - t31.longWeekends.planned);
  var midNeeded  = Math.max(0, t31.midSizeWeeks.target  - t31.midSizeWeeks.used  - t31.midSizeWeeks.planned);
  var bigNeeded  = Math.max(0, t31.bigPivot.target      - t31.bigPivot.used      - t31.bigPivot.planned);

  // Remove stale 'suggested' entries from previous run (they'll be re-added below with fresh IDs)
  workingMemory = workingMemory.filter(function(e) { return e.status === 'declined'; });

  var windows = stats.clearWindows || [];
  for (var w = 0; w < windows.length; w++) {
    var win    = windows[w];
    if (declinedSet[win.startDate]) {
      Logger.log('PTO Memory: skipping declined window ' + win.startDate);
      continue; // user said no — honour it
    }

    var days   = win.workdays;
    var type31 = days <= 3 ? 'Long Weekend' : days <= 7 ? 'Mid-Size Week' : 'Big Pivot';
    var needed = type31 === 'Long Weekend' ? longNeeded : type31 === 'Mid-Size Week' ? midNeeded : bigNeeded;
    var suffix = needed > 0 ? ' — ' + needed + ' remaining in plan' : ' — plan complete';
    var title  = 'VERA Suggestion: ' + type31 + suffix;

    var evStart = new Date(win.startDate + 'T00:00:00');
    var evEnd   = new Date(win.endDate   + 'T00:00:00');
    evEnd.setDate(evEnd.getDate() + 1); // exclusive end for createAllDayEvent

    try {
      var newEvent = vera.createAllDayEvent(title, evStart, evEnd);
      newEvent.setColor(CalendarApp.EventColor.SAGE);
      // f. Record new suggestion in memory
      workingMemory.push({
        startDate:   win.startDate,
        endDate:     win.endDate,
        workdays:    win.workdays,
        eventId:     newEvent.getId(),
        status:      'suggested',
        suggestedOn: todayStr,
      });
    } catch(e) {
      Logger.log('PTO: could not create suggestion event: ' + e.message);
    }
  }

  // g. Persist memory (only declined entries survive; suggested are ephemeral)
  if (ss) savePTOMemory_(ss, workingMemory);

  // ---- Type 2: Buffer Day Alert -------------------------------------------
  // Stateful: if user deletes the event, treat it as "declined for this week"
  // and don't re-suggest until the following week.
  var bProps         = veraStateProps_('PTO_BUFFER');   // one bundle, Settings.js
  var bEventId       = bProps.getProperty('PTO_BUFFER_EVENT_ID')       || '';
  var bEventDate     = bProps.getProperty('PTO_BUFFER_EVENT_DATE')      || '';
  var bDeclinedUntil = bProps.getProperty('PTO_BUFFER_DECLINED_UNTIL')  || '';

  // Detect if the tracked event was deleted by the user (= declined)
  if (bEventId && bEventDate) {
    var bFound = false;
    for (var i2c = 0; i2c < existing.length; i2c++) {
      if (existing[i2c].getId() === bEventId) { bFound = true; break; }
    }
    if (!bFound) {
      // User deleted it — suppress until next Monday so it can re-appear the following week
      var bDecline = new Date(bEventDate + 'T00:00:00');
      bDecline.setDate(bDecline.getDate() + ((8 - bDecline.getDay()) % 7 || 7)); // next Monday after that Friday
      bDeclinedUntil = Utilities.formatDate(bDecline, tz, 'yyyy-MM-dd');
      bProps.setProperty('PTO_BUFFER_DECLINED_UNTIL', bDeclinedUntil);
      // Three deleted in a row: for 30 days, only 4-day weekends are suggested.
      var bDeclines = (parseInt(bProps.getProperty('PTO_BUFFER_DECLINES'), 10) || 0) + 1;
      bProps.setProperty('PTO_BUFFER_DECLINES', String(bDeclines));
      if (bDeclines >= PTO_BUFFER_BACKOFF_AFTER_) bProps.setProperty('PTO_BUFFER_BACKOFF_UNTIL', ptoAddIso_(todayStr, 30));
      bProps.deleteProperty('PTO_BUFFER_EVENT_ID');
      bProps.deleteProperty('PTO_BUFFER_EVENT_DATE');
      bEventId   = '';
      bEventDate = '';
      Logger.log('PTO Buffer: event deleted by user — declined until ' + bDeclinedUntil);
    }
  }

  // A suggestion whose Friday has passed (you kept it): forget it, and the deletions start over.
  if (bEventId && bEventDate && bEventDate < todayStr) {
    bProps.deleteProperty('PTO_BUFFER_EVENT_ID'); bProps.deleteProperty('PTO_BUFFER_EVENT_DATE'); bProps.deleteProperty('PTO_BUFFER_DECLINES');
    bEventId = ''; bEventDate = '';
  }

  // Clear any stale VERA Buffer Day events that we no longer track (safety sweep)
  for (var i2 = 0; i2 < existing.length; i2++) {
    if (existing[i2].getTitle().indexOf('VERA Buffer Day') === 0 &&
        existing[i2].getId() !== bEventId) {
      try { existing[i2].deleteEvent(); } catch(e2) {}
    }
  }

  var buf = stats.bufferStatus;
  if (buf.remaining > 0) {
    // A buffer day is suggested only when it earns its keep (Nov 28): it bridges two days off,
    // makes a 4-day weekend (a Friday or Monday next to PTO or a holiday), or this week is heavy
    // or has had no break in 6 weeks. Never on a day already off, a holiday, a travel day or a packed day.
    var bCtx = ptoBufferContext_(stats, cfg, today);
    // The workdays of the next 3 weeks; the heavy-week and no-break rules use this week's Friday.
    var bDays = [], bd = new Date(today.getTime());
    for (var sb = 0; sb < 21; sb++) { bd.setDate(bd.getDate() + 1); if (bd.getDay() !== 0 && bd.getDay() !== 6) bDays.push(Utilities.formatDate(bd, tz, 'yyyy-MM-dd')); }
    var firstFri = bDays.filter(function(d) { return new Date(d + 'T12:00:00Z').getUTCDay() === 5; })[0];
    try { bCtx.busyDays = ptoWeekBusyDays_(firstFri); } catch (eb) { bCtx.busyDays = 0; }
    // Year end: more buffer days left than days that make a long weekend → a lighter heavy-week bar.
    bCtx.heavyMin = ptoBufferHeavyMin_(todayStr, buf.remaining, bCtx);
    bCtx.backoff = !!(bProps.getProperty('PTO_BUFFER_BACKOFF_UNTIL') && todayStr < bProps.getProperty('PTO_BUFFER_BACKOFF_UNTIL'));
    // A day that is itself packed isn't one you'd realistically take off (asked only of a day that qualifies).
    var pick = ptoBufferChoose_(bDays, bCtx, function(d) { try { return ptoDayPacked_(d); } catch (ep) { return false; } });
    if (pick && bDeclinedUntil && pick.date < bDeclinedUntil) pick = null;   // you deleted that week's suggestion

    if (pick && (!bEventId || bEventDate !== pick.date)) {
      // A new or different Friday: replace what was suggested before.
      if (bEventId) {
        for (var i2f = 0; i2f < existing.length; i2f++) { if (existing[i2f].getId() === bEventId) { try { existing[i2f].deleteEvent(); } catch (e2f) {} break; } }
      }
      var friday = new Date(pick.date + 'T00:00:00'), fridayEnd = new Date(friday.getTime());
      fridayEnd.setDate(fridayEnd.getDate() + 1);
      try {
        var bufEvent = vera.createAllDayEvent('VERA Buffer Day — ' + pick.why, friday, fridayEnd);
        bufEvent.setColor(CalendarApp.EventColor.YELLOW);
        bProps.setProperty('PTO_BUFFER_EVENT_ID',   bufEvent.getId());
        bProps.setProperty('PTO_BUFFER_EVENT_DATE',  pick.date);
        Logger.log('PTO Buffer: created for ' + pick.date + ' (' + pick.why + ')');
      } catch(e3) {
        Logger.log('PTO: could not create buffer event: ' + e3.message);
      }
    } else if (!pick) {
      // Nothing worth a buffer day now: remove any lingering tracked event.
      if (bEventId) {
        for (var i2d = 0; i2d < existing.length; i2d++) {
          if (existing[i2d].getId() === bEventId) {
            try { existing[i2d].deleteEvent(); } catch(e2d) {}
            break;
          }
        }
        bProps.deleteProperty('PTO_BUFFER_EVENT_ID');
        bProps.deleteProperty('PTO_BUFFER_EVENT_DATE');
      }
      if (bDeclinedUntil && todayStr >= bDeclinedUntil) bProps.deleteProperty('PTO_BUFFER_DECLINED_UNTIL');
    }
  } else {
    // No buffer remaining — clean up if anything was tracked
    if (bEventId) {
      for (var i2e = 0; i2e < existing.length; i2e++) {
        if (existing[i2e].getId() === bEventId) {
          try { existing[i2e].deleteEvent(); } catch(e2e) {}
          break;
        }
      }
      bProps.deleteProperty('PTO_BUFFER_EVENT_ID');
      bProps.deleteProperty('PTO_BUFFER_EVENT_DATE');
    }
    bProps.deleteProperty('PTO_BUFFER_DECLINED_UNTIL');
  }

  // ---- Type 3: Milestone Countdowns ---------------------------------------
  for (var i3 = 0; i3 < existing.length; i3++) {
    if (existing[i3].getTitle().indexOf('📍') === 0) {
      try { existing[i3].deleteEvent(); } catch(e4) {}
    }
  }

  var milestones = stats.milestones || [];
  for (var m = 0; m < milestones.length; m++) {
    var ms       = milestones[m];
    var msDate   = new Date(ms.date + 'T00:00:00');
    // Place on Monday of the milestone's week
    var dow      = msDate.getDay(); // 0=Sun
    var toMon    = dow === 0 ? -6 : 1 - dow; // days to go back to Monday
    var weekMon  = new Date(msDate.getTime());
    weekMon.setDate(weekMon.getDate() + toMon);
    weekMon.setHours(0, 0, 0, 0);

    // Don't create in the past
    if (weekMon < today) weekMon = new Date(today.getTime());

    var weekMonEnd = new Date(weekMon.getTime());
    weekMonEnd.setDate(weekMonEnd.getDate() + 1);

    // The event's own date, not a day count: a count is only right on the day the plan refreshed.
    var countdownTitle = ptoMilestoneTitle_(ms);
    try {
      var msEvent = vera.createAllDayEvent(countdownTitle, weekMon, weekMonEnd);
      msEvent.setColor(CalendarApp.EventColor.MAUVE);
    } catch(e5) {
      Logger.log('PTO: could not create milestone event: ' + e5.message);
    }
  }

  Logger.log('PTO: VERA calendar recommendations updated (' + windows.length + ' suggestions, ' + milestones.length + ' milestones).');
}

/**
 * checkPTOYearRollover_() — the nightly step (name kept for the Run Log and Feature Flags).
 * Writes this year into pto_year / victoria_pto_year, closes any year not closed yet for
 * Ahmed and Victoria, and keeps last year's carryover up to date through January.
 * The work is in PTOYear.js (ptoYearTick_).
 */
function checkPTOYearRollover_() {
  ptoYearTick_({ nightly: true });
}

// ---- Snapshot (nightly) ------------------------------------------------------

/**
 * Main PTO nightly function — called from nightlyRun().
 * Reads all data, computes stats, writes PTO tab, updates Vera calendar.
 * @returns {Object} stats object for passing to Claude
 */
function writePTOSnapshot_() {
  // TIMED PER BLOCK, because this step ran for 4m 06s of a 6-minute ceiling and the
  // live log was silent for 155 consecutive seconds inside it — the ~60 lines you can
  // see from getUpcomingTravel_ are its cheap tail. Every number anyone had about this
  // function was inferred from its structure. Same sub_ shape as the morning
  // intelligence breakdown, and deliberately not nightlyStep_: that writes a Script
  // Property per call, its timings would be double-counted inside this step's own
  // total, and its budget guard would start skipping blocks here.
  //
  // Declared FIRST. sub_ is hoisted but ptoSubs is not — var leaves it undefined until
  // its initialiser runs, so the first sub_ call above this point would push onto
  // undefined and take the whole snapshot down.
  var ptoSubs = [];
  function sub_(label, fn) {
    var t0 = Date.now();
    try { return fn(); }
    finally { ptoSubs.push({ name: label, ms: Date.now() - t0 }); }
  }

  var cfg   = readPTOConfig_();
  var today = new Date();
  today.setHours(0, 0, 0, 0);
  var tz    = Session.getScriptTimeZone();
  var ss    = getSpreadsheet();

  // Load PTO Memory early — needed to filter declined windows from all outputs
  var memory      = sub_('memory', function() { return loadPTOMemory_(ss); });
  var declinedSet = {};
  for (var mi = 0; mi < memory.length; mi++) {
    if (memory[mi].status === 'declined') declinedSet[memory[mi].startDate] = true;
  }

  // Collect data
  var ptoResult  = sub_('ptoEvents', function() { return getPTOEvents_(cfg); });
  var travel     = sub_('travel',    function() { return getUpcomingTravel_(cfg); });
  var gapCals    = sub_('gapCals',   function() { return getGapCalendars_(cfg); });
  // ONE fetch per gap calendar for the two consumers below. They were handed the same
  // array object and computed the same window, so each calendar was fetched twice.
  var gapScan    = sub_('gapScan',   function() { return scanGapCalendars_(gapCals, today); });
  var allWindows = sub_('clearWindows', function() {
    return findClearWindows_(gapCals, today, PTO_GAP_SCAN_DAYS_, 3, gapScan, ptoSkipOthersTrip_('Ahmed'));
  });
  var milestones = sub_('milestones', function() {
    return getMilestones_(gapCals, cfg, today, gapScan);
  });
  var stats      = sub_('stats', function() { return computePTOStats_(ptoResult, cfg, today); });

  // Filter out windows the user has declined — dashboard + Claude also see the filtered list
  var windows = allWindows.filter(function(w) { return !declinedSet[w.startDate]; });

  // Attach computed extras
  stats.clearWindows   = windows;
  stats.milestones     = milestones;
  stats.upcomingTravel = travel;
  stats.accrualCap     = sub_('accrual', function() {
    return computeAccrualCapStatus_(cfg, stats.used.vacationDays, ptoResult.events, today);
  });
  try { checkAccrualCapRisk_(stats.accrualCap); } catch (accrualErr) {
    Logger.log('writePTOSnapshot_: checkAccrualCapRisk_ error (non-fatal): ' + accrualErr.message);
  }

  // Write PTO sheet tab
  var sheet = ss.getSheetByName(TABS.PTO);
  if (!sheet) {
    sheet = ss.insertSheet(TABS.PTO);
  }

  // Header row
  if (sheet.getLastRow() < 1) {
    sheet.getRange(1, 1, 1, PTO_HEADERS.length).setValues([PTO_HEADERS]);
    sheet.getRange(1, 1, 1, PTO_HEADERS.length).setFontWeight('bold');
  }

  // Clear existing data rows
  if (sheet.getLastRow() > 1) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, PTO_HEADERS.length).clearContent();
  }

  // Write PTO event rows
  var rows = ptoResult.events.map(function(ev) {
    return [
      ev.type,
      ev.label,
      ev.startDate,
      ev.endDate,
      ev.weekdays !== null ? ev.weekdays : '',
      ev.hours    !== null ? ev.hours    : '',
      ev.status,
    ];
  });
  if (rows.length > 0) {
    sheet.getRange(2, 1, rows.length, PTO_HEADERS.length).setValues(rows);
  }

  // Update Vera calendar (pass ss + memory for stateful declined-window tracking)
  sub_('veraRecs', function() {
    try {
      writeVERARecommendations_(stats, cfg, ss, memory);
    } catch(e) {
      Logger.log('PTO: writeVERARecommendations_ error: ' + e.message);
    }
  });

  Logger.log('PTO snapshot done: ' + ptoResult.events.length + ' PTO events, ' +
             windows.length + ' windows (of ' + allWindows.length + ' found, ' +
             Object.keys(declinedSet).length + ' declined), ' + milestones.length + ' milestones.');
  // Carried on the returned object rather than posted from here: this function is on
  // the hot path and must not make a Slack call. nightlyRun emits it beside the
  // slowest-steps line, through the same formatter.
  stats.subTimings = ptoSubs;
  return stats;
}

// ---- Claude summary ---------------------------------------------------------

/**
 * Formats a concise PTO status block for the Claude prompt.
 * @param {Object} stats - from computePTOStats_()
 * @returns {string}
 */
function ptoSummaryForClaude_(stats) {
  var b   = stats.burnDown;
  var t31 = stats.threeToOneStatus;
  var buf = stats.bufferStatus;

  var paceLabel =
    b.paceStatus === 'ahead'  ? 'AHEAD by ' + Math.abs(b.paceGap) + ' days' :
    b.paceStatus === 'behind' ? 'BEHIND by ' + Math.abs(b.paceGap) + ' days' :
                                 'on track';

  var nextLine = stats.nextPTO
    ? 'Next PTO: "' + stats.nextPTO.label + '" on ' + stats.nextPTO.startDate +
      ' (' + stats.nextPTO.daysUntil + ' days away).'
    : 'No upcoming PTO scheduled.';

  var travelLine = (stats.upcomingTravel && stats.upcomingTravel.length > 0)
    ? 'Shared family/travel (Shared Chaos): ' +
      stats.upcomingTravel.slice(0, 3).map(function(tr) {
        return '"' + tr.label + '" in ' + tr.daysAway + 'd';
      }).join(', ') + '.'
    : '';

  var windowLine = (stats.clearWindows && stats.clearWindows.length > 0)
    ? 'Clear PTO windows: ' +
      stats.clearWindows.map(function(w) {
        return w.startDate + ' to ' + w.endDate + ' (' + w.workdays + ' workdays)';
      }).join('; ') + '.'
    : 'No clear windows found in next 90 days.';

  var projLine = stats.burnDown.projectedUnused > 0
    ? ' (On current plan, ' + stats.burnDown.projectedUnused + ' vacation days may go unused.)'
    : '';

  return (
    'PTO STATUS (' + stats.year + '): ' +
    'Vacation: ' + stats.used.vacationDays + ' used / ' + stats.planned.vacationDays + ' planned / ' +
    stats.remaining.vacationDays + ' remaining of ' +
    (stats.config.vacationDays + stats.config.rolloverDays) + ' days' +
    (stats.config.rolloverDays > 0
      ? ' (' + stats.config.vacationDays + ' annual + ' + stats.config.rolloverDays + ' carried over from prior year)'
      : '') + '. ' +
    'Burn-down pace: ' + paceLabel + '.' + projLine + ' ' +
    'Personal time: ' + stats.used.personalHours + ' hrs used / ' +
    stats.remaining.personalHours + ' hrs remaining of ' + stats.config.personalHours + ' hrs. ' +
    '3-2-1 plan: ' +
    (t31.longWeekends.used + t31.longWeekends.planned) + '/' + t31.longWeekends.target + ' long weekends, ' +
    (t31.midSizeWeeks.used  + t31.midSizeWeeks.planned)  + '/' + t31.midSizeWeeks.target  + ' mid-size weeks, ' +
    (t31.bigPivot.used      + t31.bigPivot.planned)      + '/' + t31.bigPivot.target      + ' big pivot. ' +
    'Buffer: ' + buf.remaining + '/' + buf.total + ' days available. ' +
    nextLine +
    (travelLine ? ' ' + travelLine : '') + ' ' +
    windowLine
  );
}

// ---- Test -------------------------------------------------------------------

/**
 * Debug helper — run from Apps Script editor to verify PTO logic.
 * Logs full stats and Claude summary.
 */
function testPTO() {
  Logger.log('=== Running PTO test ===');
  var stats = writePTOSnapshot_();
  Logger.log('=== PTO STATS ===');
  Logger.log(JSON.stringify(stats, null, 2));
  Logger.log('=== CLAUDE SUMMARY ===');
  Logger.log(ptoSummaryForClaude_(stats));
  Logger.log('=== PTO test complete ===');
}
