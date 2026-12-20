// ============================================================
// VERA — Ramadan.js
// Ramadan mode (#302): on by itself from Ramadan's first day to Eid, off again after.
// ============================================================
//
// Dates: HP_RAMADAN_STARTS_ (HomePurchases.js; expected, a day either way by moon sighting), 30 days,
// then Eid. "Start a day later / earlier" (owner) shifts a year by a day: Config ramadan_shift_<year>.
// Config ramadan_mode = off turns it all off. Who fasts: Config ramadan_fasting (default Ahmed).
//
// What it does:
//  - Joint Chaos, a year ahead with catch-up: one multi-day "✦ 🌙 Ramadan" event and "✦ 🎉 Eid al-Fitr"
//    (#309 color "ramadan"). A shifted year moves both.
//  - Suhoor ends (Fajr) and iftar (Maghrib), ISNA, from the free Aladhan prayer-times service by
//    address: home (weather_location) or, on a trip, the stay's city. A month is fetched once and kept.
//  - Home (both dashboards) and the morning email: the day of Ramadan, both times, tonight's iftar.
//  - Meal plan: dinner is iftar; each day shows "Suhoor by · Iftar"; Config ramadan_suhoor_note.
//  - Movement (#307): sessions of a plan for someone fasting (or Both) move to iftar + 90 minutes
//    (Config ramadan_gym_after_iftar_min), same length.
//  - Slack stays quiet from 15 minutes before iftar to 30 after (ramadan_quiet_before / _after).
//    The evening check-in already waits for a session to end, so it follows the session.
//  - Zakat al-Fitr: a week before Eid a flag and a Task ($15 a person × 2: zakat_fitr_per_person,
//    zakat_fitr_people); "Paid it" logs it in Life › Giving and closes both.
// Every save and change says what happened (#293).
// ============================================================

var RM_DAYS_ = 30;
var RM_FLAG_PREFIX_ = 'RAMADAN|ZAKAT|';
var RM_TASK_TAG_ = 'VERA zakat:';

// ---- pure ------------------------------------------------------------------------------------
function rmText_(v) { return String(v == null ? '' : v).trim(); }
function rmAdd_(iso, n) { var p = iso.split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n)); return d.toISOString().slice(0, 10); }
function rmDays_(a, b) { var u = function(s) { return Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)); }; return Math.round((u(b) - u(a)) / 86400000); }
function rmNum_(v, def, lo, hi) { var n = parseInt(v, 10); return isFinite(n) && n >= lo && n <= hi ? n : def; }
function rmShort_(iso) { var M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], D = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], p = iso.split('-');
  return D[new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay()] + ' ' + M[+p[1] - 1] + ' ' + (+p[2]); }
function rmNiceTime_(t) { var m = String(t || '').match(/^(\d{2}):(\d{2})$/); if (!m) return ''; var h = +m[1], ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return h + ':' + m[2] + ' ' + ap; }
function rmMinutes_(t) { var m = String(t || '').match(/^(\d{2}):(\d{2})$/); return m ? +m[1] * 60 + +m[2] : -1; }
function rmHm_(min) { min = ((min % 1440) + 1440) % 1440; return String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0'); }

/** Pure: the settings, with their defaults. */
function rmSettings_(cfg) {
  cfg = cfg || {};
  return { on: !/^(off|no|false)$/i.test(rmText_(cfg.ramadan_mode)),
    fasting: (rmText_(cfg.ramadan_fasting) || 'Ahmed').split(/[,&]/).map(rmText_).filter(Boolean),
    gymAfter: rmNum_(cfg.ramadan_gym_after_iftar_min, 90, 0, 240),
    quietBefore: rmNum_(cfg.ramadan_quiet_before, 15, 0, 120), quietAfter: rmNum_(cfg.ramadan_quiet_after, 30, 0, 180),
    perPerson: Number(rmText_(cfg.zakat_fitr_per_person) || 15) || 15, people: rmNum_(cfg.zakat_fitr_people, 2, 1, 20),
    suhoorNote: rmText_(cfg.ramadan_suhoor_note) };
}

/** Pure: each known Ramadan, shifted as set: [{year, start, end, eid, shift}] */
function rmPeriods_(starts, cfg) {
  return (starts || []).map(function(s) {
    var y = s.slice(0, 4), shift = rmNum_((cfg || {})['ramadan_shift_' + y], 0, -2, 2), start = rmAdd_(s, shift);
    return { year: y, start: start, end: rmAdd_(start, RM_DAYS_ - 1), eid: rmAdd_(start, RM_DAYS_), shift: shift };
  });
}
/** Pure: the Ramadan a day falls in → {…, day} or null. Off when ramadan_mode is off. */
function rmOn_(iso, starts, cfg) {
  if (!rmSettings_(cfg).on) return null;
  var p = rmPeriods_(starts, cfg).filter(function(x) { return x.start <= iso && iso <= x.end; })[0];
  return p ? Object.assign({ day: rmDays_(p.start, iso) + 1, of: RM_DAYS_ }, p) : null;
}
/** Pure: this Ramadan, or the next one (its Eid not passed). */
function rmCurrentOrNext_(iso, starts, cfg) { return rmPeriods_(starts, cfg).filter(function(x) { return x.eid >= iso; })[0] || null; }

/** Pure: "05:38 (CST)" → "05:38". */
function rmClock_(s) { var m = String(s || '').match(/(\d{1,2}):(\d{2})/); return m ? String(+m[1]).padStart(2, '0') + ':' + m[2] : ''; }
/** Pure: Aladhan's month → {iso: {fajr, maghrib}} */
function rmParseMonth_(json) {
  var out = {};
  ((json && json.data) || []).forEach(function(d) {
    var g = d && d.date && d.date.gregorian && d.date.gregorian.date, t = d && d.timings;   // "19-02-2027"
    var m = String(g || '').match(/^(\d{2})-(\d{2})-(\d{4})$/);
    if (!m || !t) return;
    out[m[3] + '-' + m[2] + '-' + m[1]] = { fajr: rmClock_(t.Fajr), maghrib: rmClock_(t.Maghrib) };
  });
  return out;
}

/** Pure: is a minute of the day inside the quiet window around iftar? */
function rmQuietAt_(minute, maghrib, s) { var m = rmMinutes_(maghrib); return m >= 0 && minute >= m - s.quietBefore && minute < m + s.quietAfter; }

/** Pure: the session's Ramadan time: iftar + the gap, on a 5-minute mark. */
function rmSessionTime_(maghrib, s) { var m = rmMinutes_(maghrib); return m < 0 ? '' : rmHm_(Math.ceil((m + s.gymAfter) / 5) * 5); }

/** Pure: does a plan for `who` follow Ramadan (someone fasting is in it)? */
function rmPlanFasts_(who, s) { return who === 'Both' ? s.fasting.length > 0 : s.fasting.indexOf(who) !== -1; }

// ---- reading ------------------------------------------------------------------------------------
function rmCfg_() { try { return getConfigValues() || {}; } catch (e) { return {}; } }
function rmStarts_() { return typeof HP_RAMADAN_STARTS_ !== 'undefined' ? HP_RAMADAN_STARTS_ : []; }
function rmToday_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function rmViewer_() { return (typeof _veraWho_ !== 'undefined' && _veraWho_ && _veraWho_.name) ? String(_veraWho_.name) : 'Ahmed'; }
function rmIsOwner_() { return typeof _veraWho_ === 'undefined' || !_veraWho_ || !!_veraWho_.owner; }

/** Where the times are for: the stay's city on a trip, else home. */
function rmPlace_(cfg) {
  var stay = ''; try { stay = typeof wxStayToday_ === 'function' ? rmText_(wxStayToday_()) : ''; } catch (e) {}
  return stay || rmText_((cfg || {}).weather_location);
}
/** A month's times for a place, fetched once (ISNA) and kept. → {iso: {fajr, maghrib}} */
function rmMonthTimes_(y, m, place) {
  if (!place) return {};
  var key = 'RMT|' + y + '-' + String(m).padStart(2, '0') + '|' + place.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 40);
  try { var kept = JSON.parse(veraStoreGet_(key) || 'null'); if (kept && Object.keys(kept).length) return kept; } catch (e) {}
  var out = {};
  try {
    var url = 'https://api.aladhan.com/v1/calendarByAddress/' + y + '/' + m + '?method=2&address=' + encodeURIComponent(place);
    var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    if (res.getResponseCode() === 200) out = rmParseMonth_(JSON.parse(res.getContentText()));
    if (Object.keys(out).length) veraStoreSet_(key, JSON.stringify(out));
  } catch (e) { Logger.log('rmMonthTimes_: ' + e.message); }
  return out;
}
function rmTimesOn_(iso, place) { return rmMonthTimes_(+iso.slice(0, 4), +iso.slice(5, 7), place)[iso] || null; }

/** For Movement (#307): {iso: 'HH:mm'} the session time on each Ramadan day from..to, at home. */
function rmSessionTimes_(from, to) {
  var cfg = rmCfg_(), s = rmSettings_(cfg), out = {}, place = rmText_(cfg.weather_location);
  if (!s.on || !place) return out;
  for (var d = from, n = 0; d <= to && n < 60; d = rmAdd_(d, 1), n++) {
    if (!rmOn_(d, rmStarts_(), cfg)) continue;
    var t = rmTimesOn_(d, place); if (t && t.maghrib) out[d] = rmSessionTime_(t.maghrib, s);
  }
  return out;
}
/** For Notify.js: quiet around iftar right now? Never throws. */
function rmQuietNow_(now) {
  try {
    var cfg = rmCfg_(), iso = Utilities.formatDate(now, Session.getScriptTimeZone(), 'yyyy-MM-dd');
    if (!rmOn_(iso, rmStarts_(), cfg)) return false;
    var t = rmTimesOn_(iso, rmPlace_(cfg)); if (!t) return false;
    var min = +Utilities.formatDate(now, Session.getScriptTimeZone(), 'H') * 60 + +Utilities.formatDate(now, Session.getScriptTimeZone(), 'm');
    return rmQuietAt_(min, t.maghrib, rmSettings_(cfg));
  } catch (e) { return false; }
}
/** For the meal plan: {iso: {suhoor, iftar}} for a week's Ramadan days. */
function rmWeekTimes_(weekStart) {
  var cfg = rmCfg_(), out = {}, place = rmPlace_(cfg);
  for (var i = 0; i < 7; i++) { var d = rmAdd_(weekStart, i); if (!rmOn_(d, rmStarts_(), cfg)) continue; var t = rmTimesOn_(d, place); out[d] = { suhoor: t ? t.fajr : '', iftar: t ? t.maghrib : '' }; }
  return out;
}

/** Tonight's iftar from the meal plan, or ''. */
function rmIftarMeal_(iso) {
  try { var w = getMealPlanWeek_(getCurrentWeekStart_()) || []; var m = w.filter(function(r) { return r.date === iso; })[0]; return m ? rmText_(m.mealName) : ''; } catch (e) { return ''; }
}

// ---- Zakat al-Fitr --------------------------------------------------------------------------
function rmZakatDue_(p, iso) { return !!p && iso >= rmAdd_(p.eid, -8) && iso < p.eid; }
function rmZakatPaid_(year) { try { return !!veraStoreGet_('RM_ZAKAT_' + year); } catch (e) { return false; } }
function rmZakatInfo_(p, iso, s) {
  if (!rmZakatDue_(p, iso)) return null;
  var amount = Math.round(s.perPerson * s.people * 100) / 100;
  return { year: p.year, amount: amount, per: s.perPerson, people: s.people, due: rmAdd_(p.eid, -1), eid: p.eid, paid: rmZakatPaid_(p.year) };
}
/** Nightly: the flag and the Task, while it's due and unpaid; both go once it's paid. */
function rmZakatSync_(iso) {
  var cfg = rmCfg_(), s = rmSettings_(cfg), p = rmCurrentOrNext_(iso, rmStarts_(), cfg), z = s.on ? rmZakatInfo_(p, iso, s) : null, want = {};
  if (z && !z.paid) {
    want[RM_FLAG_PREFIX_ + z.year] = { flag: '🤲 Pay Zakat al-Fitr: $' + z.amount + ' for ' + z.people, reason: '$' + z.per + ' a person, before Eid prayer (≈ ' + rmShort_(z.eid) + '). “Paid it” on Home logs it in Life › Giving.', urgency: 'Medium', due: z.due };
    var tasks = getSpreadsheet().getSheetByName(TABS.TASKS);
    if (tasks) {
      var last = tasks.getLastRow(), rows = last >= 2 ? tasks.getRange(2, 1, last - 1, 7).getValues() : [];
      if (!rows.some(function(r) { return String(r[6] || '').indexOf(RM_TASK_TAG_ + z.year) !== -1; })) {
        var id = typeof taskNextId_ === 'function' ? taskNextId_(tasks, iso.replace(/-/g, '')) : 'TASK-' + iso.replace(/-/g, '') + '-ZK';
        tasks.appendRow([id, '🤲 Pay Zakat al-Fitr ($' + z.amount + ')', iso, z.due, 'Open', '', RM_TASK_TAG_ + z.year + ' (Ramadan mode)', '', '']);
      }
    }
  }
  var flags = getSpreadsheet().getSheetByName(TABS.FLAGS);
  if (flags && typeof upsertKeyedFlags_ === 'function') upsertKeyedFlags_(flags, RM_FLAG_PREFIX_, 'Ramadan', want, iso);
  return z;
}

// ---- the calendar ---------------------------------------------------------------------------
/** Pure: which Ramadans belong on the calendar now: Eid not passed, start within a year. */
function rmToPlace_(iso, starts, cfg) { return rmPeriods_(starts, cfg).filter(function(p) { return p.eid >= iso && p.start <= rmAdd_(iso, 365); }); }
function rmDateOf_(iso) { return new Date(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)); }
/** Adds (or moves) "✦ 🌙 Ramadan" and "✦ 🎉 Eid al-Fitr" on Joint Chaos. → {added, moved} */
function rmSyncCalendar_(iso) {
  var cfg = rmCfg_(), out = { added: 0, moved: 0 };
  if (!rmSettings_(cfg).on) return out;
  var cal = veraSharedCal_();
  rmToPlace_(iso, rmStarts_(), cfg).forEach(function(p) {
    var key = 'RM_EV_' + p.year, was = null;
    try { was = JSON.parse(veraStoreGet_(key) || 'null'); } catch (e) {}
    if (was && was.start === p.start) return;
    if (was) { [was.ramadan, was.eid].forEach(function(id) { try { var ev = id && cal.getEventById(id); if (ev) ev.deleteEvent(); } catch (e) {} }); out.moved++; } else out.added++;
    var r = veraCreateEvent_('ramadan', { cal: cal, title: '🌙 Ramadan', day: rmDateOf_(p.start), endDay: rmDateOf_(p.eid),
      description: 'Expected dates, a day either way by moon sighting. Ramadan mode is on in VERA these days (suhoor and iftar times, iftar on the meal plan).' });
    var e = veraCreateEvent_('ramadan', { cal: cal, title: '🎉 Eid al-Fitr', day: rmDateOf_(p.eid), description: 'Expected; a day either way by moon sighting.' });
    veraStoreSet_(key, JSON.stringify({ start: p.start, ramadan: r.id, eid: e.id }));
  });
  return out;
}

/** Nightly: the calendar a year ahead, and Zakat. */
function rmNightly_() {
  var iso = rmToday_(), out = {};
  try { out.calendar = rmSyncCalendar_(iso); } catch (e) { out.calendarError = e.message; }
  try { out.zakat = rmZakatSync_(iso); } catch (e) { out.zakatError = e.message; }
  return out;
}

// ---- routes --------------------------------------------------------------------------------
/** GET ramadan → the Home card and the email's box. Off (or not Ramadan): {on:false, next}. */
function webRamadan_() {
  var cfg = rmCfg_(), s = rmSettings_(cfg), iso = rmToday_(), p = rmOn_(iso, rmStarts_(), cfg), who = rmViewer_(), owner = rmIsOwner_();
  var nx = rmCurrentOrNext_(iso, rmStarts_(), cfg);
  if (!p) return { ok: true, on: false, enabled: s.on, owner: owner, next: nx ? { start: nx.start, end: nx.end, eid: nx.eid } : null };
  var place = rmPlace_(cfg), t = rmTimesOn_(iso, place) || {}, tm = rmTimesOn_(rmAdd_(iso, 1), place) || {};
  var z = rmZakatInfo_(p, iso, s);
  return { ok: true, on: true, owner: owner, who: who, fasting: s.fasting, iFast: s.fasting.indexOf(who) !== -1, day: p.day, of: p.of, start: p.start, end: p.end, eid: p.eid, year: p.year,
    place: place, home: place === rmText_(cfg.weather_location), suhoor: t.fajr || '', iftar: t.maghrib || '', suhoorTomorrow: tm.fajr || '', iftarMeal: rmIftarMeal_(iso),
    gymAfter: s.gymAfter, quiet: t.maghrib ? { from: rmHm_(rmMinutes_(t.maghrib) - s.quietBefore), to: rmHm_(rmMinutes_(t.maghrib) + s.quietAfter) } : null,
    zakat: owner && z ? z : null };
}

/** For the morning email (Code.js): the box's data, or null. */
function rmEmailBox_(iso) {
  var cfg = rmCfg_(), p = rmOn_(iso, rmStarts_(), cfg);
  if (!p) return null;
  var place = rmPlace_(cfg), t = rmTimesOn_(iso, place) || {}, s = rmSettings_(cfg), z = rmZakatInfo_(p, iso, s);
  return { day: p.day, of: p.of, eid: p.eid, eidLabel: rmShort_(p.eid), last: p.day === p.of, suhoor: rmNiceTime_(t.fajr), iftar: rmNiceTime_(t.maghrib),
    away: place !== rmText_(cfg.weather_location) ? place.split(',')[0] : '', meal: rmIftarMeal_(iso), zakat: z && !z.paid ? '$' + z.amount + ' for ' + z.people + ', before Eid (≈ ' + rmShort_(z.eid) + ')' : '' };
}

/** POST ramadan_shift { dir: 1 | -1 } — moon sighting: this (or the next) Ramadan a day later or earlier. */
function webRamadanShift_(body) {
  if (!rmIsOwner_()) return { ok: false, error: 'Only Ahmed can move Ramadan’s dates.' };
  var dir = Number((body || {}).dir) > 0 ? 1 : -1, cfg = rmCfg_(), iso = rmToday_(), p = rmCurrentOrNext_(iso, rmStarts_(), cfg);
  if (!p) return { ok: false, error: 'VERA has no Ramadan dates ahead. Ask for the next year’s to be added.' };
  var shift = p.shift + dir;
  if (shift < -2 || shift > 2) return { ok: false, error: 'That’s as far as it moves: two days either way.' };
  setConfigRow_('ramadan_shift_' + p.year, String(shift), 'Ramadan mode (#302): days moved by moon sighting');
  var q = rmPeriods_(rmStarts_(), Object.assign({}, cfg, (function() { var o = {}; o['ramadan_shift_' + p.year] = shift; return o; })())).filter(function(x) { return x.year === p.year; })[0];
  var cal = {}; try { cal = rmSyncCalendar_(iso); } catch (e) { cal = { error: e.message }; }
  try { if (typeof mvFill_ === 'function') mvFill_(); } catch (e) {}
  return { ok: true, start: q.start, eid: q.eid, message: 'Moved Ramadan to ' + rmShort_(q.start) + ' – ' + rmShort_(q.end) + ', Eid ' + rmShort_(q.eid) + '.' +
    (cal.error ? ' The calendar couldn’t be updated: ' + cal.error : ' The Joint Chaos events, Eid and the Zakat reminder moved with it.') };
}

/** POST ramadan_zakat_paid — logs it in Life › Giving; the flag and the Task close. */
function webRamadanZakatPaid_() {
  if (!rmIsOwner_()) return { ok: false, error: 'Only Ahmed logs the Zakat.' };
  var cfg = rmCfg_(), s = rmSettings_(cfg), iso = rmToday_(), p = rmCurrentOrNext_(iso, rmStarts_(), cfg), z = p ? rmZakatInfo_(p, iso, s) : null;
  if (!z) return { ok: false, error: 'Zakat al-Fitr isn’t due yet.' };
  if (z.paid) return { ok: true, message: 'Already logged for this Ramadan.' };
  var g = webLifeGivingSave_({ entry: { kind: 'donation', organisation: 'Zakat al-Fitr', amount: z.amount, date: iso, notes: 'Ramadan ' + z.year + ': $' + z.per + ' × ' + z.people } });
  if (g && g.ok === false) return g;
  veraStoreSet_('RM_ZAKAT_' + z.year, iso);
  var tasks = getSpreadsheet().getSheetByName(TABS.TASKS);
  if (tasks && tasks.getLastRow() >= 2) {
    var rows = tasks.getRange(2, 1, tasks.getLastRow() - 1, 7).getValues();
    rows.forEach(function(r, i) { if (String(r[6] || '').indexOf(RM_TASK_TAG_ + z.year) !== -1 && String(r[4]).trim() === 'Open') { tasks.getRange(i + 2, 5).setValue('Done'); tasks.getRange(i + 2, 9).setValue(iso); } });
  }
  try { rmZakatSync_(iso); } catch (e) {}
  return { ok: true, message: 'Logged Zakat al-Fitr, $' + z.amount + ', in Life › Giving. The reminder and its Task are closed.' };
}
