// ============================================================
// VERA — Movement.js
// Movement plans (#307): gym, walks, yoga, wellness and special sessions for Ahmed, Victoria or
// Both, kept on Joint Chaos. Garmin keeps the record of what was done; a plan only puts sessions
// on the calendar and reminds you (the evening check-in stays the one "did you go?").
// ============================================================
//
// A plan: a name, a type (its icon and color, #309 feature "movement"), who (Ahmed · Victoria ·
// Both), a start, an optional end, paused or not, "skip trips, PTO and holidays" (on by default),
// and one session per weekday it runs: a time, minutes, a title and the exercises (free text, one
// per line). Tab "Movement Plans": one row per session; the plan's own fields repeat on each row.
//
// A plan's days that share a time and length are ONE repeating event (a series), also for Both:
// "✦ 🏋️ Ahmed: Strength" every Tue and Thu at 6:30 PM (its description lists each day's exercises under
// the day); a day with its own time is its own series, titled for that day ("Gym Day C"). No end date
// unless the plan has one, through veraCreateSeries_ (Neighborhood.js), so the calendar sends one "new
// event" note per series, once. Tab "Movement Events" keeps a row per series (Key plan|group|SERIES,
// Note = what it shows, Calendar = where) and, for the next MV_WINDOW_DAYS_,
// a row per day VERA handled: on a day off (trip, PTO, holiday) the session stays on the calendar
// but goes quiet (its calendar reminder is removed; GymTracker skips "Did you go?" and the evening
// check-in skips the day, through mvDayOff_); a cancelled trip puts the reminder back. A Ramadan day
// is moved to after iftar on that day only, and an overlap is flagged. A missed night fixes itself. Single events made before the series are
// replaced once (future only). The
// event's description lists the exercises; for Ahmed's and Both sessions it starts with EXERCISE,
// so GymTracker.js logs it and the evening check-in asks; Victoria's own sessions don't land in
// Ahmed's gym log. A session that would overlap something already on the calendar is still added,
// and a self-closing flag says so (Key MOVE-…). Saving a change, pausing or removing a plan ends its
// series at yesterday (the past stays) and, when it still runs, starts a new one from today; saving
// with nothing changed touches nothing. One Slack note a month says how many series were added.
//
// Import: the repeating workout events of the next two weeks (wkIsWorkout_, Workouts.js) become a
// draft plan with their days, times and workout text. After the plan is saved VERA offers to end
// the old repeats: their instances from today on are deleted (the past stays).
//
// Victoria (lite) makes, edits and pauses her own plans and Both plans; Ahmed's are view only.
// Every save, pause and import says what happened (#293).
// ============================================================

var MV_TAB_ = 'Movement Plans';
var MV_HEADERS_ = ['Session ID', 'Plan ID', 'Plan', 'Type', 'Who', 'Day', 'Time', 'Minutes', 'Title', 'Exercises', 'Start', 'End', 'Paused', 'Skip Days Off', 'Added', 'Shared', 'Days Off'];
var MVE_TAB_ = 'Movement Events';
var MVE_HEADERS_ = ['Key', 'Plan ID', 'Session ID', 'Date', 'Event ID', 'Clash', 'Added', 'Time', 'Note', 'Calendar'];
var MV_WEEKDAYS_ = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
var MV_WINDOW_DAYS_ = 35;
var MV_FLAG_PREFIX_ = 'MOVE-';
var MV_TYPES_ = { Gym: '🏋️', Walk: '🚶', Yoga: '🧘', Wellness: '🌿', Special: '⭐' };
var MV_WHO_ = ['Ahmed', 'Victoria', 'Both'];
var MV_DAYS_ = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// ---- pure ------------------------------------------------------------------------------------
function mvText_(v) { return String(v == null ? '' : v).trim(); }
function mvYmd_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var s = mvText_(v); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '';
}
function mvTime_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'HH:mm');
  var m = mvText_(v).replace(/^'/, '').match(/^(\d{1,2}):(\d{2})/); return m && +m[1] < 24 && +m[2] < 60 ? String(+m[1]).padStart(2, '0') + ':' + m[2] : '';
}
function mvDay_(v) { var s = mvText_(v).slice(0, 3).toLowerCase(); for (var i = 0; i < 7; i++) if (MV_DAYS_[i].toLowerCase() === s) return MV_DAYS_[i]; return ''; }
function mvType_(v) { var s = mvText_(v).toLowerCase(); for (var k in MV_TYPES_) if (k.toLowerCase() === s) return k; return ''; }
function mvWho_(v) { var s = mvText_(v).toLowerCase(); for (var i = 0; i < MV_WHO_.length; i++) if (MV_WHO_[i].toLowerCase() === s) return MV_WHO_[i]; return ''; }
function mvYes_(v) { return v === true || /^(true|yes|on|1)$/i.test(mvText_(v)); }
function mvAddDays_(iso, n) { var p = iso.split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n)); return d.toISOString().slice(0, 10); }
function mvDow_(iso) { var p = iso.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay(); }
function mvShort_(iso) { var M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], p = String(iso || '').split('-'); return p.length === 3 ? M[+p[1] - 1] + ' ' + (+p[2]) : String(iso || ''); }
function mvNiceTime_(t) { var m = String(t || '').match(/^(\d{2}):(\d{2})$/); if (!m) return ''; var h = +m[1], ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return h + ':' + m[2] + ' ' + ap; }
/** Pure: the exercises as lines (blank lines and stray bullets dropped). */
function mvLines_(text) { return mvText_(text).split(/\r?\n/).map(function(l) { return l.replace(/^\s*[-•*]\s*/, '').trim(); }).filter(Boolean); }

/** Pure: the event's title, before ✦ (veraTitle_ adds it): "🏋️ Ahmed: Gym Day A". */
function mvTitle_(plan, s) { return (MV_TYPES_[plan.type] || '💪') + ' ' + plan.who + ': ' + (mvText_(s.title) || plan.name); }

/** Pure: the event's description. Ahmed's and Both sessions start with EXERCISE (the gym log reads it). */
function mvDesc_(plan, s) {
  var lines = mvLines_(s.exercises);
  var head = plan.who === 'Victoria' ? 'Exercises' : 'EXERCISE';
  return (lines.length ? head + '\n' + lines.join('\n') : head) + '\n\nFrom the “' + plan.name + '” plan (' + plan.who + '). Garmin keeps the record.';
}

/** Pure: what a plan does with its days off: 'keep' (on the calendar, quiet) or 'remove' (off the calendar). */
function mvOffMode_(v) { return /^remove$/i.test(mvText_(v)) ? 'remove' : 'keep'; }

/** Pure: is a day one to skip for this plan? off: {trips:[{start,end,who}], pto:[{startDate,endDate}], holidays:{iso:true}} */
function mvSkip_(plan, iso, off) {
  if (!plan.skip || !off) return '';
  var trip = (off.trips || []).filter(function(t) {
    if (!(t.start <= iso && iso <= t.end)) return false;
    var w = mvText_(t.who).toLowerCase();
    return plan.who === 'Both' || !w || w === 'both' || w === plan.who.toLowerCase();
  })[0];
  if (trip) return 'trip';
  if (plan.who !== 'Victoria' && (off.pto || []).some(function(e) { var s = mvYmd_(e.startDate), en = mvYmd_(e.endDate) || s; return s && s <= iso && iso <= en; })) return 'pto';
  if ((off.holidays || {})[iso]) return 'holiday';
  return '';
}

/** Pure: the sessions a plan wants from `from` through `to` (inclusive), days off left out. */
function mvWanted_(plan, from, to, off) { return mvDays_(plan, from, to, off).filter(function(w) { return !w.skip; }); }

/** Pure: every session day from `from` through `to`, days off included. → [{key, plan, session, date, time, ramadan, skip}] */
function mvDays_(plan, from, to, off) {
  var out = [];
  if (!plan || plan.paused || !plan.sessions || !plan.sessions.length) return out;
  var a = plan.start && plan.start > from ? plan.start : from, b = plan.end && plan.end < to ? plan.end : to;
  for (var d = a, n = 0; d <= b && n < 400; d = mvAddDays_(d, 1), n++) {
    var dow = MV_DAYS_[mvDow_(d)];
    plan.sessions.forEach(function(s) {
      if (s.day !== dow || !s.time) return;
      var skip = mvSkip_(plan, d, off);
      // Ramadan (#302): a plan for someone fasting moves to after iftar that day, same length.
      var rt = !skip && off && off.ramadan && off.ramadan[d] && off.fasts && off.fasts(plan.who) ? off.ramadan[d] : '';
      out.push({ key: plan.id + '|' + s.id + '|' + d, plan: plan, session: s, date: d, time: rt || s.time, ramadan: !!rt, skip: skip });
    });
  }
  return out;
}

/** Pure: a plan from the screen, checked. who: the viewer; owner: Ahmed's dashboard. → {plan} | {error} */
function mvClean_(p, today, who, owner) {
  p = p || {};
  var plan = { id: mvText_(p.id), name: mvText_(p.name).slice(0, 60), type: mvType_(p.type), who: mvWho_(p.who), start: mvYmd_(p.start) || today, end: mvYmd_(p.end),
    paused: mvYes_(p.paused), skip: p.skip === undefined ? true : mvYes_(p.skip), offMode: mvOffMode_(p.offMode), shared: mvYes_(p.shared), sessions: [] };
  if (!plan.name) return { error: 'Name the plan.' };
  if (/^[=+@]/.test(plan.name)) return { error: 'A plan’s name can’t start with =, + or @.' };
  if (!plan.type) return { error: 'Pick a kind: Gym, Walk, Yoga, Wellness or Special.' };
  if (!plan.who) return { error: 'Pick who it’s for.' };
  if (!owner && plan.who === 'Ahmed') return { error: 'You can make plans for yourself or for both of you.' };
  if (plan.end && plan.end < plan.start) return { error: 'It ends before it starts.' };
  var seen = {};
  (p.sessions || []).forEach(function(s) {
    var c = { id: mvText_(s.id), day: mvDay_(s.day), time: mvTime_(s.time), minutes: Math.round(Number(s.minutes) || 0), title: mvText_(s.title).slice(0, 60), exercises: mvText_(s.exercises).slice(0, 2000) };
    if (!c.day && !c.time && !c.title) return;
    if (!c.day) { plan.error = 'Pick a day for each session.'; return; }
    if (seen[c.day]) { plan.error = 'One session per day: ' + c.day + ' is there twice.'; return; }
    if (!c.time) { plan.error = 'Give ' + c.day + ' a time.'; return; }
    if (c.minutes < 5 || c.minutes > 300) { plan.error = c.day + ': how long, between 5 and 300 minutes?'; return; }
    if (/^[=+@]/.test(c.title) || /^[=+@]/.test(c.exercises)) { plan.error = 'A title or exercise can’t start with =, + or @.'; return; }
    seen[c.day] = true; plan.sessions.push(c);
  });
  if (plan.error) return { error: plan.error };
  if (!plan.sessions.length) return { error: 'Add at least one day.' };
  plan.sessions.sort(function(a, b) { return MV_DAYS_.indexOf(a.day) - MV_DAYS_.indexOf(b.day); });
  return { plan: plan };
}

/** Pure: may the viewer change this plan? Ahmed: any. Victoria: hers and Both. */
function mvCanEdit_(plan, who, owner) { return !!owner || (!!plan && (plan.who === 'Both' || plan.who === who)); }

/** Pure: a plan's days grouped by time and length, one repeating event each. → [{id, days, time, minutes, sessions}] */
function mvGroups_(plan) {
  var by = {}, out = [];
  ((plan && plan.sessions) || []).forEach(function(s) {
    if (!s.time) return;
    var k = s.time + '|' + s.minutes;
    if (!by[k]) { by[k] = { id: plan.id + '-at' + s.time.replace(':', '') + '-' + s.minutes, days: [], time: s.time, minutes: s.minutes, sessions: [] }; out.push(by[k]); }
    by[k].days.push(s.day); by[k].sessions.push(s);
  });
  return out;
}
/** Pure: the group a session is in, or null. */
function mvGroupOf_(plan, s) { return mvGroups_(plan).filter(function(g) { return g.sessions.some(function(x) { return x.id === s.id; }); })[0] || null; }
/** Pure: a group's title: one day keeps its own ("Gym Day C"); several take the plan's name ("Strength"). */
function mvGroupTitle_(plan, g) { return g.sessions.length === 1 ? mvTitle_(plan, g.sessions[0]) : mvTitle_(plan, { title: '' }); }
/** Pure: a group's description: EXERCISE first, then each day's title and exercises under the day. */
function mvGroupDesc_(plan, g) {
  if (g.sessions.length === 1) return mvDesc_(plan, g.sessions[0]);
  var lines = [plan.who === 'Victoria' ? 'Exercises' : 'EXERCISE'];
  g.sessions.forEach(function(s) { lines.push('', s.day + (mvText_(s.title) ? ' · ' + mvText_(s.title) : '')); mvLines_(s.exercises).forEach(function(l) { lines.push(l); }); });
  return lines.join('\n') + '\n\nFrom the “' + plan.name + '” plan (' + plan.who + '). Garmin keeps the record.';
}
/** Pure: a group's series' first day: one of its weekdays on or after today (or the plan's start). '' past the plan's end. */
function mvFirstDay_(plan, g, from) {
  var d = plan.start && plan.start > from ? plan.start : from;
  for (var i = 0; i < 7 && g.days.indexOf(MV_DAYS_[mvDow_(d)]) === -1; i++) d = mvAddDays_(d, 1);
  return plan.end && d > plan.end ? '' : d;
}
/** Pure: does a plan go on Joint Chaos? Both and Victoria's always; Ahmed's only when he ticks "show on the shared calendar". */
function mvShared_(plan) { return !plan || plan.who !== 'Ahmed' || !!plan.shared; }
/** Pure: what a session's series shows (and where). When it changes, the old series ends and a new one starts. */
function mvSig_(plan, g) { return JSON.stringify([mvGroupTitle_(plan, g), mvGroupDesc_(plan, g), g.days.join(','), g.time, g.minutes, plan.start || '', plan.end || ''].concat(mvShared_(plan) ? [] : ['own'])); }
/** Pure: the plan card's line: "Repeats Tue 6:30 PM, Sat 9:00 AM · no end date" (or "· until Mar 31"). */
function mvRepeats_(plan) {
  if (!plan || !plan.sessions || !plan.sessions.length) return '';
  return 'Repeats ' + plan.sessions.map(function(s) { return s.day + ' ' + mvNiceTime_(s.time); }).join(', ') + ' · ' + (plan.end ? 'until ' + mvShort_(plan.end) : 'no end date') + ' · ' + (mvShared_(plan) ? 'on Joint Chaos' : 'on Ahmed’s calendar');
}

/** Pure: repeating workout events → one draft plan. evs: [{title, desc, start: Date, end: Date, calendar, seriesId}] */
function mvDraftFrom_(evs, tz) {
  var by = {}, sessions = [], series = [];
  (evs || []).forEach(function(e) {
    var day = MV_DAYS_[e.start.getDay()], time = String(e.start.getHours()).padStart(2, '0') + ':' + String(e.start.getMinutes()).padStart(2, '0');
    var k = day + '|' + time;
    if (by[k]) return;
    by[k] = true;
    var ex = mvText_(e.desc).replace(/^\s*EXERCISE\s*:?\s*/i, '');
    sessions.push({ id: '', day: day, time: time, minutes: Math.max(5, Math.round((e.end - e.start) / 60000)), title: mvText_(e.title).replace(/^✦\s*/, '').slice(0, 60), exercises: ex.slice(0, 2000) });
    series.push({ seriesId: e.seriesId, calendar: e.calendar, title: mvText_(e.title), day: day, time: time });
  });
  sessions.sort(function(a, b) { return MV_DAYS_.indexOf(a.day) - MV_DAYS_.indexOf(b.day) || (a.time < b.time ? -1 : 1); });
  var seenDay = {}, uniq = sessions.filter(function(s) { if (seenDay[s.day]) return false; seenDay[s.day] = true; return true; });
  return { sessions: uniq, series: series };
}

// ---- the sheets ---------------------------------------------------------------------------------
function mvSheet_() { return tiSchema_(ensureSheet(getSpreadsheet(), MV_TAB_, MV_HEADERS_), MV_HEADERS_); }
function mveSheet_() { return tiSchema_(ensureSheet(getSpreadsheet(), MVE_TAB_, MVE_HEADERS_), MVE_HEADERS_); }
function mvRows_(sh) {
  var last = sh.getLastRow(); if (last < 2) return [];
  var hd = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(mvText_);
  return sh.getRange(2, 1, last - 1, hd.length).getValues().map(function(r, i) { var o = { _row: i + 2 }; hd.forEach(function(h, j) { if (h) o[h] = r[j]; }); return o; });
}
/** Every plan, grouped from its session rows. */
function mvPlans_() {
  var plans = {}, order = [];
  mvRows_(mvSheet_()).forEach(function(r) {
    var id = mvText_(r['Plan ID']); if (!id) return;
    if (!plans[id]) { plans[id] = { id: id, name: mvText_(r.Plan), type: mvType_(r.Type) || 'Gym', who: mvWho_(r.Who) || 'Ahmed', start: mvYmd_(r.Start), end: mvYmd_(r.End),
      paused: mvYes_(r.Paused), skip: mvText_(r['Skip Days Off']) === '' ? true : mvYes_(r['Skip Days Off']), offMode: mvOffMode_(r['Days Off']), shared: mvYes_(r.Shared), sessions: [] }; order.push(id); }
    plans[id].sessions.push({ id: mvText_(r['Session ID']), day: mvDay_(r.Day), time: mvTime_(r.Time), minutes: Number(r.Minutes) || 30, title: mvText_(r.Title), exercises: mvText_(r.Exercises) });
  });
  return order.map(function(id) { var p = plans[id]; p.sessions.sort(function(a, b) { return MV_DAYS_.indexOf(a.day) - MV_DAYS_.indexOf(b.day); }); return p; });
}
function mvWrite_(plan) {
  var sh = mvSheet_(), rows = mvRows_(sh), today = mvToday_();
  for (var i = rows.length - 1; i >= 0; i--) if (mvText_(rows[i]['Plan ID']) === plan.id) sh.deleteRow(rows[i]._row);
  plan.sessions.forEach(function(s, n) {
    if (!s.id) s.id = plan.id + '-' + s.day.toLowerCase();
    var o = { 'Session ID': s.id, 'Plan ID': plan.id, Plan: plan.name, Type: plan.type, Who: plan.who, Day: s.day, Time: "'" + s.time, Minutes: s.minutes, Title: s.title, Exercises: s.exercises,
      Start: plan.start, End: plan.end, Paused: plan.paused ? 'Yes' : '', 'Skip Days Off': plan.skip ? 'Yes' : 'No', Added: today, Shared: plan.shared ? 'Yes' : '', 'Days Off': plan.offMode === 'remove' ? 'Remove' : '' };
    sh.appendRow(MV_HEADERS_.map(function(h) { return o[h] === undefined ? '' : o[h]; }));
  });
}
function mvToday_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function mvViewer_() { return (typeof _veraWho_ !== 'undefined' && _veraWho_ && _veraWho_.name) ? String(_veraWho_.name) : 'Ahmed'; }
function mvIsOwner_() { return typeof _veraWho_ === 'undefined' || !_veraWho_ || !!_veraWho_.owner; }

/** The days off the plans skip: trips (with who went), PTO and holidays, for the window. */
function mvOff_(from, to) {
  var off = { trips: [], pto: [], holidays: {} };
  try {
    var cfg = readPTOConfig_();
    off.trips = (getUpcomingTravel_(cfg) || []).filter(function(t) { return t && !t.isExtendedFamily && t.startDate && t.endDate && t.endDate >= from && t.startDate <= to; }).map(function(t) {
      var who = ''; try { who = typeof tripDetails_ === 'function' ? tripDetails_(t.startDate + '|' + t.label).traveler : ''; } catch (e) {}
      return { start: t.startDate, end: t.endDate, who: who, label: t.label };
    });
    off.pto = (getPTOEvents_(cfg) || {}).events || [];
  } catch (e) { Logger.log('mvOff_: ' + e.message); }
  try {   // Ramadan (#302): the session time on each Ramadan day, and whose plans follow it
    if (typeof rmSessionTimes_ === 'function') { off.ramadan = rmSessionTimes_(from, to); var rs = rmSettings_(rmCfg_()); off.fasts = function(who) { return rmPlanFasts_(who, rs); }; }
  } catch (e) { Logger.log('mvOff_ ramadan: ' + e.message); }
  try { if (typeof ptsVerizonHolidays_ === 'function') [+from.slice(0, 4), +to.slice(0, 4)].forEach(function(y) { var h = ptsVerizonHolidays_(y) || {}; Object.keys(h).forEach(function(k) { off.holidays[k] = true; }); }); } catch (e) {}
  return off;
}

/** Is a day one of this person's days off (trip, PTO, holiday)? → 'trip' | 'pto' | 'holiday' | ''. Never throws. */
function mvDayOff_(iso, who) {
  try { return mvSkip_({ skip: true, who: who || 'Ahmed' }, iso, mvOff_(iso, iso)); } catch (e) { return ''; }
}

function mvStartOf_(date, time) { var p = date.split('-'), t = time.split(':'); return new Date(+p[0], +p[1] - 1, +p[2], +t[0], +t[1]); }

/** What else is on the calendars at that time (timed events not made by a plan). → title or ''. */
function mvClashWith_(cals, start, end, mine) {
  for (var i = 0; i < cals.length; i++) {
    var evs = []; try { evs = cals[i].getEvents(start, end); } catch (e) { continue; }
    for (var j = 0; j < evs.length; j++) {
      var ev = evs[j];
      if (ev.isAllDayEvent() || mine[ev.getId()]) continue;
      return mvText_(ev.getTitle()) || 'another event';
    }
  }
  return '';
}

/** A group's weekly rule on its days, ending on untilIso (inclusive) when given; none = no end date. */
function mvRecurrence_(days, untilIso) {
  var r = CalendarApp.newRecurrence().addWeeklyRule().onlyOnWeekdays(days.map(function(d) { return CalendarApp.Weekday[MV_WEEKDAYS_[MV_DAYS_.indexOf(d)]]; }));
  if (untilIso) { var p = untilIso.split('-'); r = r.until(new Date(+p[0], +p[1] - 1, +p[2], 23, 59)); }
  return r;
}
/** The series' own instance on a day, or null. */
function mvInstance_(cal, seriesId, date) {
  var p = date.split('-'), evs = [];
  try { evs = cal.getEvents(new Date(+p[0], +p[1] - 1, +p[2]), new Date(+p[0], +p[1] - 1, +p[2] + 1)) || []; } catch (e) { return null; }
  for (var i = 0; i < evs.length; i++) { try { if (evs[i].isRecurringEvent() && evs[i].getEventSeries().getId() === seriesId) return evs[i]; } catch (e) {} }
  return null;
}
/** Ends a series: one that hasn't started is deleted; one that has ends at yesterday, and its past cut days stay cut. */
function mvEndSeries_(cal, row, today, rows) {
  var id = mvText_(row['Event ID']), first = mvYmd_(row.Date), ser = null;
  try { var at = mvText_(row.Calendar); if (at && at !== cal.getId()) cal = CalendarApp.getCalendarById(at) || cal; } catch (e) {}
  try { ser = cal.getEventSeriesById(id); } catch (e) {}
  if (!ser) return;
  try {
    if (!first || first >= today) { ser.deleteEventSeries(); return; }
    var sig = []; try { sig = JSON.parse(mvText_(row.Note)) || []; } catch (e) {}
    var time = mvTime_(row.Time) || sig[3] || '00:00', mins = Number(sig[4]) || 30, start = mvStartOf_(first, time);
    var days = String(sig[2] || '').split(',').filter(Boolean); if (!days.length) days = [MV_DAYS_[mvDow_(first)]];
    ser.setRecurrence(mvRecurrence_(days, mvAddDays_(today, -1)), start, new Date(start.getTime() + mins * 60000));
  } catch (e) { Logger.log('mvEndSeries_: ' + e.message); }
}

/**
 * Keeps every session's series in step with its plan, and handles each day of the window once,
 * for every plan or one (onlyId). → {added, removed, replaced, clashes, skipped: [why], through}
 */
function mvFill_(onlyId) {
  var out = { added: 0, removed: 0, replaced: 0, clashes: 0, skipped: [], cut: [], through: '', byWho: { Ahmed: 0, Victoria: 0, Both: 0 } };
  var today = mvToday_(), to = mvAddDays_(today, MV_WINDOW_DAYS_ - 1);
  var plans = mvPlans_(), byId = {};
  plans.forEach(function(p) { byId[p.id] = p; });
  var cal = null; try { cal = veraSharedCal_(); } catch (e) { Logger.log('mvFill_: ' + e.message); return Object.assign(out, { error: e.message }); }
  var ownCal = null; try { ownCal = CalendarApp.getDefaultCalendar(); } catch (e) {}
  // Where a plan's series lives: Ahmed's own calendar for his plans, Joint Chaos for Both and Victoria's (or when he ticks it).
  var calOf = function(p) { return mvShared_(p) || !ownCal ? cal : ownCal; };
  var calById = function(id) { if (!id || id === cal.getId()) return cal; if (ownCal && id === ownCal.getId()) return ownCal; try { return CalendarApp.getCalendarById(id) || cal; } catch (e) { return cal; } };
  var esh = mveSheet_(), rows = mvRows_(esh), gone = {}, add = [], mine = {};
  var inScope = function(pid) { return !onlyId || pid === onlyId; };
  var isSeries = function(r) { return /\|SERIES$/.test(mvText_(r.Key)); };
  rows.forEach(function(r) { mine[mvText_(r['Event ID'])] = true; });
  // 1. The switch-over: single events made before the series (no Note) go, from today on; the past stays.
  rows.forEach(function(r) {
    if (!inScope(mvText_(r['Plan ID'])) || isSeries(r) || mvText_(r.Note) || mvYmd_(r.Date) < today) return;
    try { var ev = cal.getEventById(mvText_(r['Event ID'])); if (ev) ev.deleteEvent(); } catch (e) { Logger.log('mvFill_ switch-over: ' + e.message); }
    gone[r._row] = true; out.replaced++;
  });
  // 2. Series that still match their session stay; the rest end (paused, edited, removed).
  var series = {};
  rows.forEach(function(r) {
    if (!isSeries(r) || gone[r._row]) return;
    var pid = mvText_(r['Plan ID']), sk = mvText_(r.Key).replace(/\|SERIES$/, '');
    if (!inScope(pid)) { series[sk] = r; return; }
    var p = byId[pid], g = p && !p.paused ? mvGroups_(p).filter(function(x) { return x.id === mvText_(r['Session ID']); })[0] : null;
    if (g && mvText_(r.Note) === mvSig_(p, g)) { series[sk] = r; return; }
    mvEndSeries_(calById(mvText_(r.Calendar)), r, today, rows);
    gone[r._row] = true; out.removed++;
    var old = {}; try { (JSON.parse(mvText_(r.Note))[2] || '').split(',').forEach(function(d) { old[d] = true; }); } catch (e) {}
    rows.forEach(function(d) {
      if (isSeries(d) || mvText_(d['Plan ID']) !== pid || mvYmd_(d.Date) < today || !(old[MV_DAYS_[mvDow_(mvYmd_(d.Date))]] || !Object.keys(old).length)) return;
      gone[d._row] = true;
      // A day put back after being taken off is its own single event: it goes with the series.
      var own = mvText_(d['Event ID']);
      if (own && own !== mvText_(r['Event ID'])) { try { var e1 = calById(mvText_(r.Calendar)).getEventById(own); if (e1) e1.deleteEvent(); } catch (e) { Logger.log('mvFill_ put-back day: ' + e.message); } }
    });
  });
  // 3. A series for every running group (days sharing a time) that has none: one "new event" note each.
  plans.forEach(function(p) {
    if (!inScope(p.id) || p.paused) return;
    mvGroups_(p).forEach(function(g) {
      var sk = p.id + '|' + g.id; if (series[sk]) return;
      var first = mvFirstDay_(p, g, today); if (!first) return;
      var start = mvStartOf_(first, g.time);
      var at = calOf(p);
      var made = veraCreateSeries_('movement', { cal: at, title: mvGroupTitle_(p, g), start: start, end: new Date(start.getTime() + g.minutes * 60000),
        recurrence: mvRecurrence_(g.days, p.end), description: mvGroupDesc_(p, g) });
      mine[made.id] = true;
      var row = { Key: sk + '|SERIES', 'Plan ID': p.id, 'Session ID': g.id, Date: first, 'Event ID': made.id, Clash: '', Added: today, Time: "'" + g.time, Note: mvSig_(p, g), Calendar: at.getId() };
      series[sk] = row; add.push(row); out.added++; out.byWho[p.who]++;
    });
  });
  // 4. Each day of the window, once: a day off goes quiet (and back), a Ramadan day moved (and back), an overlap flagged.
  var days = {}; rows.forEach(function(r) { if (!gone[r._row] && !isSeries(r)) days[mvText_(r.Key)] = r; });
  var off = mvOff_(today, to), cals = [cal];
  if (ownCal && ownCal.getId() !== cal.getId()) cals.push(ownCal);
  plans.forEach(function(p) {
    if (!inScope(p.id) || p.paused) return;
    mvDays_(p, today, to, off).forEach(function(w) {
      var grp = mvGroupOf_(p, w.session), ser = grp ? series[p.id + '|' + grp.id] : null; if (!ser || w.date < mvYmd_(ser.Date)) return;
      var sid = mvText_(ser['Event ID']), had = days[w.key], was = had ? mvText_(had.Note) : '';
      var want = w.skip ? (p.offMode === 'remove' ? 'cut:' : 'off:') + w.skip : w.ramadan ? 'ramadan' : 'ok';
      if (w.date > out.through) out.through = w.date;
      if (had && was === want) return;   // done already
      var scal = calById(mvText_(ser.Calendar)), own = had && mvText_(had['Event ID']) !== sid ? mvText_(had['Event ID']) : '';
      var inst = null; try { inst = own ? scal.getEventById(own) : mvInstance_(scal, sid, w.date); } catch (e) { inst = null; }
      var start = mvStartOf_(w.date, w.time), end = new Date(start.getTime() + w.session.minutes * 60000), clash = '', eid = own || sid;
      if (/^cut:/.test(want)) {
        // Off the calendar for this day only: the series keeps going.
        try { if (inst) inst.deleteEvent(); } catch (e) { Logger.log('mvFill_ take off: ' + e.message); }
        eid = sid; out.cut.push(w.skip);
      } else if (/^cut:/.test(was)) {
        // The day was taken off (a trip cancelled, or the plan now keeps days off): it comes back as a single event.
        try {
          var desc0 = mvGroupDesc_(p, grp) + (w.ramadan ? '\nMoved for Ramadan: after iftar (usually ' + mvNiceTime_(w.session.time) + ').' : '');
          var back = veraCreateEvent_('movement', { cal: scal, title: mvGroupTitle_(p, grp), start: start, end: end, description: desc0 });
          inst = back.event; eid = back.id; mine[back.id] = true;
        } catch (e) { Logger.log('mvFill_ put back: ' + e.message); }
      }
      if (/^cut:/.test(want)) {}
      else if (w.skip) { try { if (inst) inst.removeAllReminders(); } catch (e) { Logger.log('mvFill_ quiet: ' + e.message); } out.skipped.push(w.skip); }
      else {
        if (inst && /^(off|skip):/.test(was)) { try { inst.resetRemindersToDefault(); } catch (e) { Logger.log('mvFill_ reminders back: ' + e.message); } }
        if (inst && (want === 'ramadan' || was === 'ramadan')) {
          try {
            inst.setTime(start, end);
            var desc = mvGroupDesc_(p, grp) + (w.ramadan ? '\nMoved for Ramadan: after iftar (usually ' + mvNiceTime_(w.session.time) + ').' : '');
            inst.setDescription(typeof veraDesc_ === 'function' ? veraDesc_(desc) : desc);
          } catch (e) { Logger.log('mvFill_ Ramadan: ' + e.message); }
        }
        clash = mvClashWith_(cals, start, end, mine);
        if (clash) out.clashes++;
      }
      if (had) gone[had._row] = true;
      add.push({ Key: w.key, 'Plan ID': p.id, 'Session ID': w.session.id, Date: w.date, 'Event ID': eid, Clash: clash, Added: today, Time: "'" + w.time, Note: want });
    });
  });
  Object.keys(gone).map(Number).sort(function(a, b) { return b - a; }).forEach(function(n) { esh.deleteRow(n); });
  add.forEach(function(o) { esh.appendRow(MVE_HEADERS_.map(function(h) { return o[h] === undefined ? '' : o[h]; })); });
  if (out.replaced && !veraStoreGet_('MV_SERIES_SWITCH')) {
    veraStoreSet_('MV_SERIES_SWITCH', today);
    try { if (typeof sendSlackLog_ === 'function') sendSlackLog_('🏋️ Movement plans now use one repeating event per session: ' + out.replaced + ' upcoming single event' + (out.replaced === 1 ? '' : 's') + ' replaced.'); } catch (e) {}
  }
  mvFlags_(byId, today);
  return out;
}

/** The clash flags, from every future event that overlapped something when it was added. */
function mvFlags_(byId, today) {
  var flagSheet = getSpreadsheet().getSheetByName(TABS.FLAGS);
  if (!flagSheet || typeof upsertKeyedFlags_ !== 'function') return;
  var want = {};
  mvRows_(mveSheet_()).forEach(function(r) {
    var clash = mvText_(r.Clash), date = mvYmd_(r.Date), p = byId[mvText_(r['Plan ID'])];
    if (!clash || date < today || !p) return;
    var s = p.sessions.filter(function(x) { return x.id === mvText_(r['Session ID']); })[0]; if (!s) return;
    var key = MV_FLAG_PREFIX_ + mvText_(r.Key).replace(/[^A-Za-z0-9_|-]+/g, '_');
    want[key] = { flag: mvTitle_(p, s) + ' on ' + MV_DAYS_[mvDow_(date)] + ' ' + mvShort_(date) + ' overlaps “' + clash + '”',
      reason: 'It’s on Joint Chaos at ' + mvNiceTime_(s.time) + ' all the same. Move one of them, or skip the session.', urgency: 'Low', due: date };
  });
  upsertKeyedFlags_(flagSheet, MV_FLAG_PREFIX_, 'Movement', want, today);
}

/** Nightly: fill the window; once a month, one Slack note with last month's count. */
function mvNightly_() {
  var r = mvFill_();
  try {
    var ym = mvToday_().slice(0, 7), st = JSON.parse(veraStoreGet_('MV_MONTH') || 'null') || { ym: ym, Ahmed: 0, Victoria: 0, Both: 0 };
    if (st.ym !== ym) {
      var total = st.Ahmed + st.Victoria + st.Both;
      if (total && typeof sendSlackNotification_ === 'function') {
        var parts = MV_WHO_.filter(function(w) { return st[w]; }).map(function(w) { return w + ' ' + st[w]; });
        sendSlackNotification_('🏋️ Movement plans: ' + total + ' session' + (total === 1 ? '' : 's') + ' added to Joint Chaos last month (' + parts.join(', ') + ').', null, 'low');
      }
      st = { ym: ym, Ahmed: 0, Victoria: 0, Both: 0 };
    }
    MV_WHO_.forEach(function(w) { st[w] += r.byWho[w] || 0; });
    veraStoreSet_('MV_MONTH', JSON.stringify(st));
  } catch (e) { Logger.log('mvNightly_ month: ' + e.message); }
  return r;
}

// ---- routes ----------------------------------------------------------------------------------
/** A plan as the screen shows it: its next session, how far it's filled, whether you can edit it. */
function mvView_(p, rows, today, who, owner) {
  var future = rows.filter(function(r) { return mvText_(r['Plan ID']) === p.id && mvYmd_(r.Date) >= today && !/\|SERIES$/.test(mvText_(r.Key)); }).map(function(r) { return { date: mvYmd_(r.Date), session: mvText_(r['Session ID']), off: /^(off|skip|cut):/.test(mvText_(r.Note)) }; })
    .sort(function(a, b) { return a.date < b.date ? -1 : 1; });
  var nx = future.filter(function(f) { return !f.off; })[0], s = nx ? p.sessions.filter(function(x) { return x.id === nx.session; })[0] : null;
  return Object.assign({}, p, { icon: MV_TYPES_[p.type] || '💪', canEdit: mvCanEdit_(p, who, owner), upcoming: future.length, repeats: p.paused ? '' : mvRepeats_(p), through: future.length ? future[future.length - 1].date : '',
    next: nx && s ? { date: nx.date, time: s.time, title: s.title || p.name, minutes: s.minutes } : null });
}

/** GET movement → every plan (Victoria sees Ahmed's as view only). */
function webMovement_() {
  var who = mvViewer_(), owner = mvIsOwner_(), today = mvToday_(), rows = mvRows_(mveSheet_());
  return { ok: true, who: who, owner: owner, types: Object.keys(MV_TYPES_).map(function(k) { return { key: k, icon: MV_TYPES_[k] }; }),
    plans: mvPlans_().map(function(p) { return mvView_(p, rows, today, who, owner); }) };
}

function mvSaid_(r, plan) {
  var bits = [];
  if (r.added) bits.push(r.added + ' repeating event' + (r.added === 1 ? '' : 's') + ' on ' + (mvShared_(plan) ? 'Joint Chaos' : 'Ahmed’s calendar') + ', ' + (plan && plan.end ? 'until ' + mvShort_(plan.end) : 'no end date'));
  if (r.removed) bits.push(r.removed + ' old one' + (r.removed === 1 ? '' : 's') + ' ended (the past stays)');
  if (r.skipped && r.skipped.length) bits.push(r.skipped.length + ' day' + (r.skipped.length === 1 ? '' : 's') + ' off kept quiet');
  if (r.cut && r.cut.length) bits.push(r.cut.length + ' day' + (r.cut.length === 1 ? '' : 's') + ' off taken off the calendar');
  if (r.clashes) bits.push(r.clashes + ' overlap' + (r.clashes === 1 ? 's' : '') + ' something (flagged)');
  return bits.join(', ');
}

/** POST movement_save { plan } — saves it and rewrites its sessions from today on. */
function webMovementSave_(body) {
  var who = mvViewer_(), owner = mvIsOwner_(), today = mvToday_();
  var c = mvClean_((body || {}).plan, today, who, owner);
  if (c.error) return { ok: false, error: c.error };
  var plan = c.plan, old = plan.id ? mvPlans_().filter(function(p) { return p.id === plan.id; })[0] : null;
  if (plan.id && !old) return { ok: false, error: 'That plan is gone.' };
  if (old && !mvCanEdit_(old, who, owner)) return { ok: false, error: 'That’s Ahmed’s plan: you can see it, not change it.' };
  if (!plan.id) {
    var taken = {}; mvPlans_().forEach(function(x) { taken[x.id] = true; });
    var base = 'mv_' + Date.now() + (typeof veraIdTail_ === 'function' ? veraIdTail_('_') : ''), n = 0;
    plan.id = base; while (taken[plan.id]) plan.id = base + '_' + (++n);   // never another plan's id
  }
  tiLocked_(function() { mvWrite_(plan); return true; });
  var r = mvFill_(plan.id);
  var said = r.error ? r.error : (mvSaid_(r, plan) || (old ? 'Joint Chaos already matches' : ''));
  return { ok: true, id: plan.id, added: r.added, removed: r.removed, clashes: r.clashes,
    message: 'Saved “' + plan.name + '”: ' + plan.sessions.length + ' day' + (plan.sessions.length === 1 ? '' : 's') + (plan.paused ? ', paused.' : said ? '. ' + said + '.' : '.') };
}

/** POST movement_pause { id, paused } — paused takes its future sessions off; resuming puts them back. */
function webMovementPause_(body) {
  var who = mvViewer_(), owner = mvIsOwner_(), id = mvText_((body || {}).id), paused = mvYes_((body || {}).paused);
  var p = mvPlans_().filter(function(x) { return x.id === id; })[0];
  if (!p) return { ok: false, error: 'That plan is gone.' };
  if (!mvCanEdit_(p, who, owner)) return { ok: false, error: 'That’s Ahmed’s plan: you can see it, not change it.' };
  p.paused = paused;
  tiLocked_(function() { mvWrite_(p); return true; });
  var r = mvFill_(id);
  return { ok: true, paused: paused, message: paused ? 'Paused “' + p.name + '”: its ' + r.removed + ' repeating event' + (r.removed === 1 ? '' : 's') + ' end today; past ones stay. Resume any time.'
    : 'Resumed “' + p.name + '”: ' + (mvSaid_(r, p) || 'nothing to add') + '.' };
}

/** POST movement_delete { id } — the plan goes, and its sessions from today on. */
function webMovementDelete_(body) {
  var who = mvViewer_(), owner = mvIsOwner_(), id = mvText_((body || {}).id);
  var p = mvPlans_().filter(function(x) { return x.id === id; })[0];
  if (!p) return { ok: false, error: 'That plan is gone.' };
  if (!mvCanEdit_(p, who, owner)) return { ok: false, error: 'That’s Ahmed’s plan: you can see it, not change it.' };
  tiLocked_(function() { var sh = mvSheet_(), rows = mvRows_(sh); for (var i = rows.length - 1; i >= 0; i--) if (mvText_(rows[i]['Plan ID']) === id) sh.deleteRow(rows[i]._row); return true; });
  var r = mvFill_(id);
  return { ok: true, message: 'Removed “' + p.name + '” and ended its ' + r.removed + ' repeating event' + (r.removed === 1 ? '' : 's') + '. Past ones stay on the calendar.' };
}

/** GET movement_import — the repeating workouts of the next two weeks, as a draft plan (Ahmed's dashboard). */
function webMovementImport_() {
  if (!mvIsOwner_()) return { ok: false, error: 'Only Ahmed can import from his calendar.' };
  var start = new Date(), end = new Date(start.getTime() + 14 * 86400000), evs = [], mine = {};
  mvRows_(mveSheet_()).forEach(function(r) { mine[mvText_(r['Event ID'])] = true; });
  var cals = [];
  try { cals.push(CalendarApp.getDefaultCalendar()); } catch (e) {}
  try { var jc = veraSharedCal_(); if (!cals.length || jc.getId() !== cals[0].getId()) cals.push(jc); } catch (e) {}
  cals.forEach(function(cal) {
    (cal.getEvents(start, end) || []).forEach(function(ev) {
      if (ev.isAllDayEvent() || mine[ev.getId()] || !ev.isRecurringEvent()) return;
      if (typeof wkIsWorkout_ === 'function' ? !wkIsWorkout_(ev.getTitle(), ev.getDescription()) : !/EXERCISE/i.test(ev.getDescription())) return;
      var sid = ''; try { sid = ev.getEventSeries().getId(); } catch (e) {}
      evs.push({ title: ev.getTitle(), desc: ev.getDescription(), start: ev.getStartTime(), end: ev.getEndTime(), calendar: cal.getName(), calId: cal.getId(), seriesId: sid });
    });
  });
  var d = mvDraftFrom_(evs, Session.getScriptTimeZone());
  d.series.forEach(function(x) { var e = evs.filter(function(y) { return y.seriesId === x.seriesId; })[0]; if (e) x.calId = e.calId; });
  return { ok: true, sessions: d.sessions, series: d.series,
    message: d.sessions.length ? 'Found ' + d.series.length + ' repeating workout' + (d.series.length === 1 ? '' : 's') + '. Their days, times and workout text are in the plan below.' : 'No repeating workouts in the next two weeks.' };
}

/** POST movement_end_old { series: [{seriesId, calId}] } — deletes those repeats from today on (a year ahead); the past stays. */
function webMovementEndOld_(body) {
  if (!mvIsOwner_()) return { ok: false, error: 'Only Ahmed can change his calendar.' };
  var list = ((body || {}).series || []).filter(function(s) { return s && s.seriesId && s.calId; });
  if (!list.length) return { ok: false, error: 'Nothing to end.' };
  var from = new Date(), to = new Date(from.getTime() + 366 * 86400000), n = 0, titles = {};
  var t0 = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  list.forEach(function(s) {
    var cal = null; try { cal = CalendarApp.getCalendarById(s.calId); } catch (e) {}
    if (!cal) return;
    (cal.getEvents(t0, to) || []).forEach(function(ev) {
      var sid = ''; try { sid = ev.isRecurringEvent() ? ev.getEventSeries().getId() : ''; } catch (e) {}
      if (sid !== s.seriesId) return;
      titles[mvText_(ev.getTitle())] = true;
      try { ev.deleteEvent(); n++; } catch (e) { Logger.log('webMovementEndOld_: ' + e.message); }
    });
  });
  var names = Object.keys(titles);
  return { ok: true, removed: n, message: n ? 'Ended ' + names.length + ' old repeat' + (names.length === 1 ? '' : 's') + ' (' + names.join(', ') + '): ' + n + ' upcoming events removed. Past ones stay.' : 'Those repeats had nothing left to remove.' };
}
