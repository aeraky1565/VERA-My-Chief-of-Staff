// ============================================================
// VERA — WorkDays.js
// Office or home days (Dec 30, full dashboard, Ahmed only): plan the week, confirm the day.
// ============================================================
//
//   * Your usual week (Tue–Thu office, the rest home) fills the next 4 weeks, rolling. Every
//     weekday on the strip is a 9–5 event on the Verizon calendar: "🏢 Office (planned)" /
//     "🏠 WFH (planned)" in Graphite until confirmed, then "🏢 Office" (Blueberry, at the
//     office address) / "🏠 WFH" (Lavender). Changing a day changes its event.
//   * Away days fill themselves in and are never asked about: PTO, holidays and vacation → Off,
//     no event; a Working Trip day you work → "💻 Remote · place" (Peacock); a Business Trip day
//     → "🏢 Office · place (business trip)". Travel days and days off on a trip → Off.
//   * Each workday at 7:30 Slack asks "Office today, as planned?" (with the live drive time on
//     an office day); Home asks the same. Not while you're away. A day nobody answered waits
//     in "Did you go?" for 3 days, then keeps its plan (marked not confirmed).
//   * The days live in the "Work Days" tab; events are found again by their id (Event ID).
//     Nothing before office_days_start (2027-01-01) is planned: the old series covers it.
// ============================================================

var WD_TAB_ = 'Work Days';
var WD_HEADERS_ = ['Date', 'Plan', 'Actual', 'Confirmed', 'Source', 'Place', 'Event ID', 'Updated'];
var WD_START_DEFAULT_ = '2027-01-01';
var WD_WEEKS_ = 4;
var WD_KEEP_DAYS_ = 3;                     // unanswered days keep their plan after this many days
var WD_USUAL_DEFAULT_ = 'tue,wed,thu';     // office days in a usual week
var WD_COLORS_ = { planned: '8', office: '9', home: '1', remote: '7' };   // Graphite, Blueberry, Lavender, Peacock
var WD_DOW_ = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

// ---- pure ------------------------------------------------------------------------------

function wdText_(v) { return String(v == null ? '' : v).trim(); }
function wdIso_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime()))
    return typeof Utilities !== 'undefined' ? Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd') : v.toISOString().slice(0, 10);
  return wdText_(v).slice(0, 10);
}
function wdAdd_(iso, n) { var p = iso.split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2] + n)).toISOString().slice(0, 10); }
function wdDow_(iso) { var p = iso.split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay(); }
function wdMonday_(iso) { var d = wdDow_(iso); return wdAdd_(iso, d === 0 ? -6 : 1 - d); }
/** Pure: the usual week's office days, from "tue,wed,thu" → {tue:true, ...}. */
function wdUsualSet_(v) { var o = {}; wdText_(v || WD_USUAL_DEFAULT_).toLowerCase().split(/[\s,]+/).forEach(function(d) { d = d.slice(0, 3); if (WD_DOW_.indexOf(d) > 0 && WD_DOW_.indexOf(d) < 6) o[d] = true; }); return o; }

/**
 * Pure: what a weekday is by itself, from PTO, holidays and Ahmed's trips, or null (an ordinary day).
 * ctx: { holidays:{iso:label}, pto:[[from,to]], trips:[{start, end, kind:'remote'|'business'|'', place, works:[iso]}] }
 * → { kind:'off'|'remote'|'office', source, place, label }
 */
function wdAuto_(iso, ctx) {
  ctx = ctx || {};
  if (ctx.holidays && ctx.holidays[iso]) return { kind: 'off', source: 'holiday', place: '', label: ctx.holidays[iso] };
  if ((ctx.pto || []).some(function(r) { return iso >= r[0] && iso <= r[1]; })) return { kind: 'off', source: 'pto', place: '', label: 'PTO' };
  var t = (ctx.trips || []).filter(function(x) { return iso >= x.start && iso <= x.end; })[0];
  if (!t) return null;
  var works = (t.works || []).indexOf(iso) !== -1;
  if (works && t.kind === 'remote') return { kind: 'remote', source: 'trip', place: t.place, label: t.place };
  if (works && t.kind === 'business') return { kind: 'office', source: 'business', place: t.place, label: t.place };
  return { kind: 'off', source: 'trip', place: t.place, label: t.place };
}

/**
 * Pure: the days from `from` to `to` (weekdays only) as they should be: away days by themselves,
 * your own choices kept, everything else from the usual week.
 * rows: {iso: {plan, actual, confirmed, source, place, eventId}} → [{date, plan, actual, confirmed, source, place, eventId}]
 */
function wdPlanDays_(rows, from, to, usual, ctx) {
  var out = [];
  for (var d = from, g = 0; d <= to && g < 400; d = wdAdd_(d, 1), g++) {
    var w = wdDow_(d); if (w === 0 || w === 6) continue;
    var r = rows[d] || {}, a = wdAuto_(d, ctx), x = { date: d, actual: r.actual || '', confirmed: r.confirmed || '', eventId: r.eventId || '' };
    if (a) { x.plan = a.kind; x.source = a.source; x.place = a.place; x.actual = a.kind; x.confirmed = 'auto'; }
    else if (r.source === 'you' || (r.confirmed && r.confirmed !== 'auto')) { x.plan = r.plan; x.source = r.source || 'you'; x.place = ''; }
    else { x.plan = usual[WD_DOW_[w]] ? 'office' : 'home'; x.source = 'usual'; x.place = ''; if (r.confirmed === 'auto') { x.actual = ''; x.confirmed = ''; } }
    out.push(x);
  }
  return out;
}

/** Pure: the event a day wants, or null (an Off day has none). cfg: {office_address}. */
function wdEventFor_(x, cfg) {
  var kind = x.actual || x.plan, done = !!(x.actual && x.confirmed);
  if (!kind || kind === 'off') return null;
  var loc = '', title, color;
  if (kind === 'remote') { title = '💻 Remote' + (x.place ? ' · ' + x.place : ''); color = WD_COLORS_.remote; loc = x.place || ''; }
  else if (kind === 'office' && x.source === 'business') { title = '🏢 Office' + (x.place ? ' · ' + x.place : '') + ' (business trip)'; color = WD_COLORS_.office; loc = x.place || ''; }
  else if (kind === 'office') { title = '🏢 Office' + (done ? '' : ' (planned)'); color = done ? WD_COLORS_.office : WD_COLORS_.planned; loc = wdText_((cfg || {}).office_address); }
  else { title = '🏠 WFH' + (done ? '' : ' (planned)'); color = done ? WD_COLORS_.home : WD_COLORS_.planned; }
  var desc = done ? 'Set by VERA · Office days.' : 'Planned from your usual week. Confirm it in VERA or Slack in the morning; “(planned)” drops off. Set by VERA · Office days.';
  return { title: title, color: color, location: loc, description: desc };
}

/** Pure: a past day nobody answered keeps its plan after WD_KEEP_DAYS_ (marked not confirmed). */
function wdKeepOld_(x, today) {
  if (x.date < today && !x.actual && x.date <= wdAdd_(today, -WD_KEEP_DAYS_)) { x.actual = x.plan; x.confirmed = 'kept'; }
  return x;
}

/** Pure: the office count for a week: { done, planned, goal, met }. */
function wdWeekCount_(days, goal) {
  var done = 0, planned = 0;
  days.forEach(function(x) { var k = x.actual || x.plan; if (k !== 'office') return; if (x.actual && x.confirmed) done++; else planned++; });
  return { done: done, planned: planned, goal: goal, met: done + planned >= goal };
}

// ---- the tab and the calendar -----------------------------------------------------------

function wdSheet_() { return tiSchema_(ensureSheet(getSpreadsheet(), WD_TAB_, WD_HEADERS_), WD_HEADERS_); }
function wdCfg_() { try { return getConfigValues() || {}; } catch (e) { return {}; } }
function wdToday_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function wdState_() { try { return veraStateGet_('WORKDAYS') || {}; } catch (e) { return {}; } }
function wdUsual_() { return wdUsualSet_(wdState_().WD_USUAL || WD_USUAL_DEFAULT_); }
function wdGoal_() { var g = parseInt(wdState_().WD_GOAL, 10); return g >= 0 && g <= 5 ? g : 3; }
function wdStart_(cfg) { var s = wdText_((cfg || {}).office_days_start); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : WD_START_DEFAULT_; }

/** The tab → {rows:{iso: day}, at:{iso: sheet row}}. */
function wdRead_() {
  var sh = wdSheet_(), rows = {}, at = {};
  tiRows_(sh, WD_HEADERS_.length).forEach(function(r, i) {
    var d = wdIso_(r[0]); if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
    rows[d] = { plan: wdText_(r[1]), actual: wdText_(r[2]), confirmed: wdText_(r[3]), source: wdText_(r[4]), place: wdText_(r[5]), eventId: wdText_(r[6]) };
    at[d] = i + 2;
  });
  return { sheet: sh, rows: rows, at: at };
}
function wdWrite_(t, x) {
  var line = ["'" + x.date, x.plan || '', x.actual || '', x.confirmed || '', x.source || '', x.place || '', x.eventId || '', tiNow_()];
  if (t.at[x.date]) t.sheet.getRange(t.at[x.date], 1, 1, line.length).setValues([line]);
  else { t.sheet.appendRow(line); t.at[x.date] = t.sheet.getLastRow(); }
  t.rows[x.date] = { plan: x.plan, actual: x.actual, confirmed: x.confirmed, source: x.source, place: x.place, eventId: x.eventId };
}

/** PTO, holidays and Ahmed's trips → the ctx wdAuto_ reads. Each part is skipped (with a log) when it can't be read. */
function wdContext_(from, to) {
  var ctx = { holidays: {}, pto: [], trips: [] };
  var years = {}; years[from.slice(0, 4)] = 1; years[to.slice(0, 4)] = 1;
  Object.keys(years).forEach(function(y) {
    try { var v = ptsPerson_({ id: 'ahmed', name: 'Ahmed' }, Number(y), wdToday_()); Object.assign(ctx.holidays, v.holidays || {}); ctx.pto = ctx.pto.concat(v.booked || []); }
    catch (e) { Logger.log('WorkDays: PTO and holidays not read for ' + y + ': ' + e.message); }
  });
  try {
    var who = tripPeopleIndex_();
    (getUpcomingTravel_(readPTOConfig_()) || []).forEach(function(t) {
      if (!t.startDate || !t.endDate || t.endDate < from || t.startDate > to) return;
      var key = t.tripKey || (t.startDate + '|' + t.label), p = who(key);
      if (p.travellers.indexOf('Ahmed') === -1) return;
      var works = p.workers.indexOf('Ahmed') !== -1 ? wtWorkingDays_(t.startDate, t.endDate, ctx.holidays, ctx.pto) : [];
      ctx.trips.push({ start: t.startDate, end: t.endDate, kind: p.kind, place: wdText_(t.label).replace(/^[^\w\u00C0-\u024F]+/, '').slice(0, 40), works: works });
    });
  } catch (e) { Logger.log('WorkDays: trips not read: ' + e.message); }
  return ctx;
}

function wdCal_(cfg) {
  var name = wdText_(cfg.calendar_name) || wdText_(cfg.pto_calendar_name) || 'Verizon Calendar';
  var cal = getCalendarByName_(name);
  if (!cal) throw new Error('Couldn’t find the “' + name + '” calendar.');
  return cal;
}
function wdStartEnd_(iso) { var p = iso.split('-').map(Number); return { start: new Date(p[0], p[1] - 1, p[2], 9, 0, 0), end: new Date(p[0], p[1] - 1, p[2], 17, 0, 0) }; }

/** Makes, changes or removes one day's event so it matches the day. → the event id ('' for none). */
function wdSyncEvent_(cal, x, cfg) {
  var want = wdEventFor_(x, cfg), ev = null;
  if (x.eventId) { try { ev = cal.getEventById(x.eventId); } catch (e) { ev = null; } }
  if (!want) { if (ev) { try { ev.deleteEvent(); } catch (e) { Logger.log('WorkDays: delete ' + x.date + ': ' + e.message); } } return ''; }
  var t = veraTitle_(want.title);
  if (!ev) {
    var se = wdStartEnd_(x.date);
    var made = veraCreateEvent_('workdays', { cal: cal, title: want.title, start: se.start, end: se.end, location: want.location, description: want.description });
    try { made.event.setColor(want.color); } catch (e) {}
    return made.id;
  }
  try { if (ev.getTitle() !== t) ev.setTitle(t); } catch (e) {}
  try { if (String(ev.getColor()) !== want.color) ev.setColor(want.color); } catch (e) {}
  try { if (wdText_(ev.getLocation()) !== want.location) ev.setLocation(want.location); } catch (e) {}
  try { if (wdText_(ev.getDescription()) !== veraDesc_(want.description)) ev.setDescription(veraDesc_(want.description)); } catch (e) {}
  return x.eventId;
}

/** Brings the tab and the calendar in line from office_days_start (or 3 weeks back) to 4 weeks ahead. Nightly and after each change. */
function wdSync_(onlyDates) {
  var cfg = wdCfg_(), today = wdToday_(), start = wdStart_(cfg);
  var from = [start, wdAdd_(wdMonday_(today), -14)].sort()[1], to = wdAdd_(wdMonday_(today), WD_WEEKS_ * 7 + 4);
  if (to < start) return { ok: true, synced: 0, note: 'Office days start ' + start + '.' };
  var t = wdRead_(), ctx = wdContext_(from, to), cal = wdCal_(cfg), n = 0;
  wdPlanDays_(t.rows, from, to, wdUsual_(), ctx).forEach(function(x) {
    if (onlyDates && onlyDates.indexOf(x.date) === -1) return;
    var old = t.rows[x.date] || {};
    if (x.date < today && x.source === 'usual' && old.plan && old.source === 'usual') x.plan = old.plan;   // a changed usual week doesn't re-plan the past
    wdKeepOld_(x, today);
    var id = wdSyncEvent_(cal, x, cfg);
    x.eventId = id;
    if (old.plan !== x.plan || old.actual !== x.actual || old.confirmed !== x.confirmed || old.source !== x.source || old.place !== x.place || old.eventId !== x.eventId) { wdWrite_(t, x); n++; }
  });
  return { ok: true, synced: n };
}

// ---- the morning question ----------------------------------------------------------------

/** Live drive minutes home → office right now, or null (no address, no key, or Maps didn't answer). Cached 20 minutes. */
function wdDrive_(cfg) {
  var home = wdText_(cfg.home_address), office = wdText_(cfg.office_address);
  if (!home || !office) return null;
  var cache = null, k = 'wd_drive_' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMddHH') + Math.floor(new Date().getMinutes() / 20);
  try { cache = CacheService.getScriptCache(); var hit = cache.get(k); if (hit) return Number(hit); } catch (e) {}
  try {
    var key = getTravelLegsApiKey_(); if (!key) return null;
    var r = adFetch_(home, office, 'driving', Math.floor(Date.now() / 1000), key);
    if (r.minutes != null && cache) cache.put(k, String(r.minutes), 1200);
    return r.minutes;
  } catch (e) { Logger.log('WorkDays: drive time: ' + e.message); return null; }
}
/** Pure: the question's line. */
function wdAskLine_(plan, mins) { return (plan === 'office' ? '🏢 Office' : '🏠 Home') + ' today, as planned?' + (plan === 'office' && mins ? ' · drive ' + mins + ' min right now (traffic)' : ''); }

/** Every 15 minutes (checkinTick_): the 7:30 Slack question on a workday that's planned, not answered, and not away. */
function wdTick_(now) {
  var cfg = wdCfg_(), tz = Session.getScriptTimeZone(), today = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
  if (today < wdStart_(cfg) || now.getDay() === 0 || now.getDay() === 6) return;
  var at = /^(\d{1,2}):(\d{2})$/.exec(wdText_(cfg.office_checkin_time) || '07:30'), min = now.getHours() * 60 + now.getMinutes();
  if (!at || min < Number(at[1]) * 60 + Number(at[2]) || min > 11 * 60) return;
  if (wdState_().WD_SENT === today) return;
  if (awayStatus_().on) return;
  var x = wdRead_().rows[today];
  if (!x || x.actual || (x.plan !== 'office' && x.plan !== 'home')) return;
  // PTO, a holiday or a trip added after the nightly run: look again right before asking.
  // An away day today → fill it in (Off, its event goes) and don't ask.
  var a = null; try { a = wdAuto_(today, wdContext_(today, today)); } catch (e) { Logger.log('WorkDays: same-morning check skipped: ' + e.message); }
  if (a) { veraStateSet_('WORKDAYS', { WD_SENT: today }); try { wdSync_([today]); } catch (e) { Logger.log('WorkDays: today not refreshed: ' + e.message); } return; }
  var line = wdAskLine_(x.plan, x.plan === 'office' ? wdDrive_(cfg) : null);
  var blocks = [{ type: 'section', text: { type: 'mrkdwn', text: line } }, { type: 'actions', block_id: 'workday_row', elements: [
    { type: 'button', text: { type: 'plain_text', text: '🏢 Office' }, style: x.plan === 'office' ? 'primary' : undefined, action_id: 'workday_office', value: today },
    { type: 'button', text: { type: 'plain_text', text: '🏠 Home' }, style: x.plan === 'home' ? 'primary' : undefined, action_id: 'workday_home', value: today }].map(function(b) { if (!b.style) delete b.style; return b; }) }];
  veraStateSet_('WORKDAYS', { WD_SENT: today });
  sendNudge_('workday_' + today, 'Office or home', line, 'office_day', null, blocks);
}

/** A tap on 🏢 Office / 🏠 Home in Slack (Slack.js). → the reply line. */
function wdTap_(kind, date) {
  var r = webWorkDaySet_({ date: date, kind: kind });
  return r.ok ? '✓ ' + r.saved : (r.error || 'That didn’t save.');
}

// ---- routes ------------------------------------------------------------------------------

/** GET work_days → { ok, today, ask, pending, weeks:[{start, days, count}], usual, goal, month, away, start } */
function webWorkDays_() {
  var cfg = wdCfg_(), today = wdToday_(), start = wdStart_(cfg), mon = wdMonday_(today);
  var t = wdRead_(), usual = wdUsual_(), goal = wdGoal_(), from = wdAdd_(mon, -14), to = wdAdd_(mon, WD_WEEKS_ * 7 + 4);
  var ctx = wdContext_(from, to), days = wdPlanDays_(t.rows, from, to, usual, ctx).filter(function(x) { return x.date >= start; });
  var byDate = {}; days.forEach(function(x) { byDate[x.date] = x; });
  var weeks = [];
  for (var w = -2; w <= WD_WEEKS_; w++) {
    var s = wdAdd_(mon, w * 7), list = days.filter(function(x) { return x.date >= s && x.date <= wdAdd_(s, 4); });
    if (list.length) weeks.push({ start: s, days: list, count: wdWeekCount_(list, goal) });
  }
  var away = false; try { away = !!awayStatus_().on; } catch (e) {}
  var td = byDate[today] || null;
  var pending = days.filter(function(x) { return x.date < today && x.date > wdAdd_(today, -WD_KEEP_DAYS_ - 1) && !x.actual && (x.plan === 'office' || x.plan === 'home'); });
  var month = { office: 0, home: 0, remote: 0, off: 0 }, ym = today.slice(0, 7);
  Object.keys(t.rows).forEach(function(d) { var r = t.rows[d]; if (d.slice(0, 7) === ym && d <= today && r.actual) month[r.actual] = (month[r.actual] || 0) + 1; });
  return { ok: true, start: start, today: td, ask: !!(td && !away && (td.plan === 'office' || td.plan === 'home')), pending: away ? [] : pending, away: away,
    weeks: weeks, usual: Object.keys(usual), goal: goal, month: month, monthLabel: ym, hasOffice: !!wdText_(cfg.office_address) };
}

/** POST work_day_set {date, kind: office|home|off} → today or earlier confirms what happened; later changes the plan. */
function webWorkDaySet_(b) {
  b = b || {};
  var date = wdText_(b.date), kind = wdText_(b.kind);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: 'Which day?' };
  if (['office', 'home', 'off'].indexOf(kind) === -1) return { ok: false, error: 'Office, home or off?' };
  var w = wdDow_(date); if (w === 0 || w === 6) return { ok: false, error: 'That’s a weekend.' };
  var cfg = wdCfg_(), today = wdToday_();
  if (date < wdStart_(cfg)) return { ok: false, error: 'Office days start ' + wdStart_(cfg) + '.' };
  return tiLocked_(function() {
    var t = wdRead_(), ctx = wdContext_(date, date);
    return wdSetOne_(t, ctx, wdCal_(cfg), cfg, date, kind, today);
  });
}

/** One day, with the tab, PTO/trips and the calendar already in hand (shared by the one-day save and "All as planned"). */
function wdSetOne_(t, ctx, cal, cfg, date, kind, today) {
  var a = wdAuto_(date, ctx);
  if (a) return { ok: false, error: 'That day is ' + (a.source === 'pto' ? 'PTO' : a.source === 'holiday' ? 'a holiday' : 'part of a trip') + ', so VERA fills it in.' };
  var old = t.rows[date] || {}, x = { date: date, plan: kind, source: 'you', place: '', eventId: old.eventId || '' };
  if (date <= today) { x.actual = kind; x.confirmed = 'yes'; } else { x.actual = ''; x.confirmed = ''; }
  x.eventId = wdSyncEvent_(cal, x, cfg);
  wdWrite_(t, x);
  var name = kind === 'office' ? '🏢 Office' : kind === 'home' ? '🏠 WFH' : '🌴 Off';
  var when = date === today ? 'today' : wdNiceDay_(date);
  return { ok: true, day: x, saved: (date <= today ? 'Saved: ' : 'Planned: ') + name + ' ' + when + (kind === 'off' ? ', the event removed.' : ' on your Verizon calendar.') };
}

function wdNiceDay_(date) { return Utilities.formatDate(new Date(date + 'T12:00:00'), Session.getScriptTimeZone(), 'EEE MMM d'); }

/**
 * POST work_days_confirm {dates:[]} → each as planned. The tab, PTO/trips and the calendar are read once for all
 * the days (not once a day), and a day that doesn't save is named with why, so the reply says what happened (#293).
 */
function webWorkDaysConfirm_(b) {
  var today = wdToday_();
  var dates = ((b && b.dates) || []).map(wdText_).filter(function(d) { return /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= today; }).slice(0, 10).sort();
  if (!dates.length) return { ok: false, error: 'Nothing to confirm.' };
  var cfg = wdCfg_();
  return tiLocked_(function() {
    var t = wdRead_(), ctx = wdContext_(dates[0], dates[dates.length - 1]), cal = wdCal_(cfg), done = 0, missed = [];
    dates.forEach(function(d) {
      var r = t.rows[d];
      if (!r || !r.plan || r.plan === 'off') return;
      var x;
      try { x = wdSetOne_(t, ctx, cal, cfg, d, r.plan, today); } catch (e) { x = { ok: false, error: e.message }; }
      if (x.ok) done++; else missed.push(wdNiceDay_(d) + ' (' + String(x.error || 'not saved').replace(/\.$/, '') + ')');
    });
    var said = done ? 'Confirmed ' + done + ' day' + (done === 1 ? '' : 's') + ' as planned.' : '';
    if (missed.length) said += (said ? ' ' : '') + 'Not saved: ' + missed.join('; ') + '.';
    if (!done && !missed.length) return { ok: false, error: 'None of those days has a plan to confirm.' };
    return { ok: done > 0, saved: said, error: done ? undefined : said, missed: missed };
  });
}

/** POST work_usual_set {days:['tue','wed','thu'], goal} → the usual week; future planned days follow it. */
function webWorkUsualSet_(b) {
  b = b || {};
  var days = (b.days || []).map(function(d) { return wdText_(d).toLowerCase().slice(0, 3); }).filter(function(d) { var i = WD_DOW_.indexOf(d); return i > 0 && i < 6; });
  var goal = parseInt(b.goal, 10); if (!(goal >= 0 && goal <= 5)) goal = wdGoal_();
  veraStateSet_('WORKDAYS', { WD_USUAL: days.join(',') || 'none', WD_GOAL: String(goal) });
  var r = { synced: 0 }; try { r = wdSync_(); } catch (e) { return { ok: true, saved: 'Saved your usual week. The calendar updates tonight (' + e.message + ').' }; }
  return { ok: true, saved: 'Saved: office on ' + (days.length ? days.map(function(d) { return d[0].toUpperCase() + d.slice(1); }).join(', ') : 'no days') + ', goal ' + goal + ' a week. ' + r.synced + ' planned day' + (r.synced === 1 ? '' : 's') + ' updated.' };
}
