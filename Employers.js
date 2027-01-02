// ============================================================
// VERA — Employers.js
// Career › Employer profiles: one active employer each for Ahmed and Victoria,
// past jobs with their dates, and side hustles.
// ============================================================
//
// CONFIG stays the one place features read. The active job's settings ARE the
// CONFIG rows (the work calendar, PTO allowances, the office address...): the
// profile shows what is there now and saving writes it back. Nothing is copied,
// so the two can't drift. The Employers tab holds only what CONFIG can't: the
// company, title, dates, pay schedule, and the past jobs (each keeps a copy of
// its CONFIG values from the day it ended).
//
// Paydays: all-day "Pay Day · <company>" events on the job's work calendar,
// 12 months ahead, topped up nightly. "Pay Day" is already in CONFIG's
// ignore_keywords, so PTO never reads them as time off. No work calendar, or
// one VERA can't find → no events (Victoria has none yet).
//
// Policy links are ordinary Resources rows tagged "emp:<ID>" (and "kind:leave"
// etc.), so the profile and the Resources tab show the same row.
//
// A new job for the same person ends the old one the day before it starts. If
// it starts today or earlier its values go into CONFIG now; a later start keeps
// them on the new row ("pending") and the nightly run applies them that day.
//
// Two layers, so the tests need no Google:
//   emp*_ (pure)     rows, the schedule, the bank holidays, the sync plan
//   webEmployer*_    the reads and writes
//
// Routes: GET employers; POST employer_save, employer_delete (WebApp.js).
// Nightly: empNightly_ (NightlyRunner.js).
// ============================================================

var EMP_TAB_ = 'Employers';
var EMP_HEADERS_ = ['ID', 'Person', 'Kind', 'Company', 'Title', 'Started', 'Ended', 'Pay Schedule', 'Pay Day 1', 'Pay Day 2',
  'Pay From', 'Weekend Rule', 'Work Calendar', 'Account', 'Office Address', 'Office Days', 'Saved Settings', 'Payday Events', 'Notes', 'Updated'];
var EMP_PEOPLE_ = ['Ahmed', 'Victoria'];
var EMP_KINDS_ = ['Employer', 'Side hustle'];
var EMP_SCHEDULES_ = ['weekly', 'biweekly', 'semimonthly', 'monthly'];
var EMP_RULES_ = ['before', 'after', 'none'];
var EMP_DOW_ = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
var EMP_DOW_NAMES_ = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
var EMP_MON_ = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
var EMP_AHEAD_DAYS_ = 365;
var EMP_MAX_ADDS_ = 60;   // Pay Day events made per job per run: upcoming first, then history over the next nights
var EMP_MONTHS_ = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
var EMP_NOTE_ = 'set from Career › Employer profiles';

// The profile fields that ARE CONFIG rows, per person. Anything not listed lives on the tab row.
var EMP_CFG_ = {
  Ahmed: { calendar: 'pto_calendar_name', office: 'office_address', checkin: 'office_checkin_time',
           vacation: 'pto_vacation_days', personal: 'pto_personal_hours', resets: 'pto_personal_resets', accrual: 'pto_accrual_day' },
  Victoria: { calendar: 'victoria_pto_calendar_name', vacation: 'victoria_pto_vacation_days', personal: 'victoria_pto_personal_hours',
              resets: 'victoria_pto_personal_resets', accrual: 'victoria_pto_accrual_days', accrualHours: 'victoria_pto_accrual_hours' }
};
// Office days a week is the office-days goal (WorkDays.js state), Ahmed's only.
var EMP_FIELDS_ = ['calendar', 'office', 'checkin', 'vacation', 'personal', 'resets', 'accrual', 'accrualHours', 'officeDays'];
var EMP_FIELD_LABELS_ = { calendar: 'work calendar', office: 'office address', checkin: 'check-in time', vacation: 'vacation days',
  personal: 'personal hours', resets: 'personal hours reset', accrual: 'accrual days', accrualHours: 'accrual hours', officeDays: 'office days a week' };

// ---- pure: small helpers ---------------------------------------------------------

function empText_(v) { return v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); }
function empJson_(v) { try { var o = JSON.parse(String(v || '')); return o && typeof o === 'object' ? o : null; } catch (e) { return null; } }
function empYmd_(v, tz) {
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : (typeof Utilities !== 'undefined' ? Utilities.formatDate(v, tz || 'America/New_York', 'yyyy-MM-dd') : v.toISOString().slice(0, 10));
  var s = empText_(v); return ptsIsIso_(s) ? s : '';
}
function empNice_(ymd) { var p = String(ymd || '').split('-'); return p.length === 3 ? EMP_DOW_NAMES_[ptsDow_(ymd)].slice(0, 3) + ' ' + EMP_MON_[+p[1] - 1] + ' ' + (+p[2]) : ''; }
function empOrd_(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
function empLastDay_(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
function empYes_(v) { return v === true || /^(true|yes|y|1|on)$/i.test(empText_(v)); }

/** Pure: a Pay Day value for a date: 1–31, 'last' or 'lastbiz' ('' when not one). */
function empDayOf_(v) {
  var s = empText_(v).toLowerCase();
  if (s === 'last' || s === 'last day') return 'last';
  if (s === 'lastbiz' || s === 'last business day') return 'lastbiz';
  s = s.replace(/(st|nd|rd|th)$/, '');
  var n = Number(s); return n >= 1 && n <= 31 && Math.floor(n) === n ? String(n) : '';
}
/** Pure: a weekday value ('fri', 'Friday' → 'fri'; '' when not one). */
function empDowOf_(v) { var s = empText_(v).toLowerCase().slice(0, 3); return EMP_DOW_.indexOf(s) >= 0 ? s : ''; }

// ---- pure: rows ------------------------------------------------------------------

function empRow_(r, tz) {
  return { id: empText_(r[0]), person: empText_(r[1]), kind: empText_(r[2]) || 'Employer', company: empText_(r[3]), title: empText_(r[4]),
    started: empYmd_(r[5], tz), ended: empYmd_(r[6], tz), schedule: empText_(r[7]).toLowerCase(), pay1: empText_(r[8]), pay2: empText_(r[9]),
    payFrom: empYmd_(r[10], tz), rule: empText_(r[11]).toLowerCase() || 'before', workCalendar: empText_(r[12]), account: empText_(r[13]),
    officeAddress: empText_(r[14]), officeDays: empText_(r[15]), saved: empJson_(r[16]), events: empJson_(r[17]), notes: empText_(r[18]), updated: empText_(r[19]) };
}
function empToRow_(e) {
  return [e.id, e.person, e.kind, e.company, e.title, e.started, e.ended, e.schedule, e.pay1, e.pay2, e.payFrom, e.rule, e.workCalendar,
    e.account, e.officeAddress, e.officeDays, e.saved ? JSON.stringify(e.saved) : '', e.events ? JSON.stringify(e.events) : '', e.notes, e.updated];
}

/** Pure: is this an employer (not a side hustle) working on that day? */
function empIsActive_(e, day) {
  return !!e && e.kind === 'Employer' && (!e.started || e.started <= day) && (!e.ended || e.ended >= day);
}
/** Pure: the person's active employer on that day (the latest start wins), or null. */
function empActive_(list, person, day) {
  return (list || []).filter(function(e) { return e.person === person && empIsActive_(e, day); })
    .sort(function(a, b) { return String(b.started).localeCompare(String(a.started)); })[0] || null;
}
/** Pure: past = an employer that ended before the day. */
function empIsPast_(e, day) { return e.kind === 'Employer' && !!e.ended && e.ended < day; }

// ---- pure: the schedule -----------------------------------------------------------

/**
 * Pure: the bank holidays in a year (Federal Reserve rules) → {ymd: true}. A fixed-date holiday
 * on a Sunday is observed the Monday after; on a Saturday banks stay open the Friday before,
 * so it's no business-day holiday at all.
 */
function empBankHolidays_(y) {
  var out = {};
  var fixed = function(m, d) { var iso = ptsYmd_(y, m, d), w = ptsDow_(iso); if (w === 0) out[ptsAdd_(iso, 1)] = true; else if (w !== 6) out[iso] = true; };
  fixed(1, 1); fixed(6, 19); fixed(7, 4); fixed(11, 11); fixed(12, 25);
  [[1, 1, 3], [2, 1, 3], [5, 1, -1], [9, 1, 1], [10, 1, 2], [11, 4, 4]].forEach(function(x) { out[ptsNthDow_(y, x[0], x[1], x[2])] = true; });
  return out;
}
var _empHolMemo_ = {};
function empIsBiz_(iso) {
  var w = ptsDow_(iso); if (w === 0 || w === 6) return false;
  var y = iso.slice(0, 4); if (!_empHolMemo_[y]) _empHolMemo_[y] = empBankHolidays_(Number(y));
  return !_empHolMemo_[y][iso];
}
/** Pure: a payday on a weekend or bank holiday moves to the business day before ('before'), after ('after'), or stays ('none'). */
function empShift_(iso, rule) {
  if (rule === 'none') return iso;
  var step = rule === 'after' ? 1 : -1, d = iso;
  for (var i = 0; i < 10 && !empIsBiz_(d); i++) d = ptsAdd_(d, step);
  return d;
}

/** Pure: the schedule's dates before any shift, from..to (inclusive). */
function empRawPaydays_(s, from, to) {
  var out = [];
  if (!s || !from || !to || from > to) return out;
  if (s.schedule === 'weekly' || s.schedule === 'biweekly') {
    var gap = s.schedule === 'weekly' ? 7 : 14, d;
    if (s.schedule === 'biweekly') {
      if (!ptsIsIso_(s.payFrom)) return out;
      d = s.payFrom;
      var k = Math.floor(ptsDays_(d, from) / gap); d = ptsAdd_(d, k * gap);
    } else {
      var dow = EMP_DOW_.indexOf(empDowOf_(s.pay1)); if (dow < 0) return out;
      d = ptsAdd_(from, (dow - ptsDow_(from) + 7) % 7);
    }
    for (var n = 0; n < 1000 && d <= to; n++, d = ptsAdd_(d, gap)) if (d >= from) out.push(d);
    return out;
  }
  var days = s.schedule === 'semimonthly' ? [empDayOf_(s.pay1), empDayOf_(s.pay2)] : s.schedule === 'monthly' ? [empDayOf_(s.pay1)] : [];
  days = days.filter(String);
  if (!days.length) return out;
  var y = Number(from.slice(0, 4)), m = Number(from.slice(5, 7));
  for (var i = 0; i < 240; i++) {
    var last = empLastDay_(y, m);
    days.forEach(function(v) {
      var iso = v === 'last' || v === 'lastbiz' ? ptsYmd_(y, m, last) : ptsYmd_(y, m, Math.min(Number(v), last));
      if (v === 'lastbiz') iso = empShift_(iso, 'before');
      if (iso >= from && iso <= to) out.push(iso);
    });
    if (ptsYmd_(y, m, last) >= to) break;
    m++; if (m > 12) { m = 1; y++; }
  }
  return out.sort().filter(function(x, j, a) { return a.indexOf(x) === j; });
}
/** Pure: the paydays from..to after the weekend/holiday rule. */
function empPaydays_(s, from, to) {
  if (!s || !from || !to) return [];
  return empRawPaydays_(s, ptsAdd_(from, -7), ptsAdd_(to, 7)).map(function(d) { return empShift_(d, s.rule || 'before'); })
    .filter(function(d) { return d >= from && d <= to; }).sort().filter(function(x, j, a) { return a.indexOf(x) === j; });
}
/** Pure: the schedule in words ("Every other Friday", "6th and 20th"). */
function empSchedText_(s) {
  if (!s || !s.schedule) return 'No pay schedule';
  var dn = function(v) { var i = EMP_DOW_.indexOf(empDowOf_(v)); return i >= 0 ? EMP_DOW_NAMES_[i] : '?'; };
  var dd = function(v) { var x = empDayOf_(v); return x === 'last' ? 'last day' : x === 'lastbiz' ? 'last business day' : x ? empOrd_(Number(x)) : '?'; };
  if (s.schedule === 'weekly') return 'Every ' + dn(s.pay1);
  if (s.schedule === 'biweekly') return 'Every other ' + EMP_DOW_NAMES_[ptsIsIso_(s.payFrom) ? ptsDow_(s.payFrom) : 5];
  if (s.schedule === 'semimonthly') return dd(s.pay1) + ' and ' + dd(s.pay2);
  return 'Monthly on the ' + dd(s.pay1);
}
/** Pure: the pay year and month a payday counts toward: one on Jan 1 counts toward December of the year before. */
function empPayKey_(d) {
  var y = Number(d.slice(0, 4)), m = Number(d.slice(5, 7));
  return d.slice(5) === '01-01' ? { y: y - 1, m: 12 } : { y: y, m: m };
}
/** Pure: where a payday falls: { nMonth, ofMonth, month, nYear, ofYear, year }, counting only paydays from the job's first (from). */
function empPayCount_(s, d, from) {
  var k = empPayKey_(d);
  var all = empPaydays_(s, ptsYmd_(k.y, 1, 2) > from ? ptsYmd_(k.y, 1, 2) : from, ptsYmd_(k.y + 1, 1, 1));
  var yr = all.filter(function(x) { return empPayKey_(x).y === k.y; }), mo = yr.filter(function(x) { return empPayKey_(x).m === k.m; });
  return { nMonth: mo.indexOf(d) + 1, ofMonth: mo.length, month: EMP_MONTHS_[k.m - 1], nYear: yr.indexOf(d) + 1, ofYear: yr.length, year: k.y };
}
/** Pure: the Pay Day event's details. */
function empEventDesc_(e, d, from) {
  var c = empPayCount_(e, d, from);
  var rule = e.rule === 'none' ? 'always on the day' : e.rule === 'after' ? 'moved after a weekend or holiday' : 'moved before a weekend or holiday';
  return 'Paycheck ' + c.nMonth + ' of ' + c.ofMonth + ' in ' + c.month + '\nPaycheck ' + c.nYear + ' of ' + c.ofYear + ' in ' + c.year +
    '\n' + empSchedText_(e) + ' · ' + rule + '\nFrom Career › Employer profiles.';
}
/** Pure: the first day a job's paydays count from: its start (or today), and for every 2 weeks not before the payday given. */
function empFrom_(e, today) {
  var f = e.started || today;
  if (e.schedule === 'biweekly' && ptsIsIso_(e.payFrom) && e.payFrom > f) f = e.payFrom;
  return f;
}

/** Pure: what's wrong with a schedule ('' when it's fine or there's none). */
function empSchedProblem_(s) {
  if (!s.schedule) return '';
  if (EMP_SCHEDULES_.indexOf(s.schedule) < 0) return 'Pick weekly, every 2 weeks, twice a month or monthly.';
  if (s.schedule === 'weekly' && !empDowOf_(s.pay1)) return 'Pick the payday’s day of the week.';
  if (s.schedule === 'biweekly' && !ptsIsIso_(s.payFrom)) return 'Give one real payday to count every 2 weeks from.';
  if (s.schedule === 'semimonthly' && (!empDayOf_(s.pay1) || !empDayOf_(s.pay2) || empDayOf_(s.pay1) === 'lastbiz' || empDayOf_(s.pay2) === 'lastbiz')) return 'Give both dates (a number or “last”).';
  if (s.schedule === 'semimonthly' && empDayOf_(s.pay1) === empDayOf_(s.pay2)) return 'The two paydays need different dates.';
  if (s.schedule === 'monthly' && !empDayOf_(s.pay1)) return 'Give the date (a number, “last” or “last business day”).';
  if (EMP_RULES_.indexOf(s.rule || 'before') < 0) return 'Pick what happens on a weekend or bank holiday.';
  return '';
}

/**
 * Pure: the calendar plan for one job. stored: {cal, ev:{date:id}} | null; cal: the calendar now
 * ('' = none); wanted: the dates that should have events. Past dates are left alone.
 * → { drop: [{date, id, cal}], add: [date], keep: {date:id} }
 */
function empSyncPlan_(stored, cal, wanted, today) {
  var ev = (stored && stored.ev) || {}, oldCal = (stored && stored.cal) || '', drop = [], add = [], keep = {};
  var want = {}; (wanted || []).forEach(function(d) { want[d] = true; });
  Object.keys(ev).forEach(function(d) {
    if (d < today) { if (oldCal === cal) keep[d] = ev[d]; return; }   // already happened: never deleted; kept so it isn't made twice
    if (oldCal !== cal || !want[d]) drop.push({ date: d, id: ev[d], cal: oldCal });
    else keep[d] = ev[d];
  });
  // Upcoming first (soonest first), then history (newest first), so a capped run fills what matters most.
  var missing = Object.keys(want).filter(function(d) { return !keep[d]; });
  add = missing.filter(function(d) { return d >= today; }).sort().concat(missing.filter(function(d) { return d < today; }).sort().reverse());
  return { drop: drop, add: add, keep: keep };
}

/** Pure: the CONFIG rows a person's settings need: [{field, key, value}] for the fields that changed. */
function empCfgChanges_(person, wantVals, cfg) {
  var map = EMP_CFG_[person] || {}, out = [];
  Object.keys(map).forEach(function(f) {
    if (!(f in wantVals)) return;
    var v = f === 'resets' ? (empYes_(wantVals[f]) ? 'TRUE' : 'FALSE') : empText_(wantVals[f]);
    var have = f === 'resets' ? (empYes_(cfg[map[f]]) ? 'TRUE' : (empText_(cfg[map[f]]) === '' ? '' : 'FALSE')) : empText_(cfg[map[f]]);
    if (v !== have) out.push({ field: f, key: map[f], value: v });
  });
  return out;
}
/** Pure: the CONFIG-backed values for a person now → {calendar, vacation, ...}. */
function empCfgView_(person, cfg, goal) {
  var map = EMP_CFG_[person] || {}, out = {};
  Object.keys(map).forEach(function(f) { out[f] = f === 'resets' ? empYes_(cfg[map[f]]) : empText_(cfg[map[f]]); });
  if (person === 'Ahmed' && goal != null) out.officeDays = String(goal);
  return out;
}

/** Pure: the fields from a save body that belong to CONFIG (or the office-days goal). */
function empWantVals_(person, b) {
  var map = EMP_CFG_[person] || {}, out = {};
  Object.keys(map).forEach(function(f) { if (b[f] !== undefined) out[f] = b[f]; });
  if (person === 'Ahmed' && b.officeDays !== undefined) out.officeDays = b.officeDays;
  return out;
}

/** Pure: clean a save body into a row object. */
function empFromBody_(b, base, today) {
  b = b || {}; var e = {};
  Object.keys(base || {}).forEach(function(k) { e[k] = base[k]; });
  var set = function(k, v) { if (v !== undefined) e[k] = empText_(v); };
  set('person', b.person); set('kind', b.kind); set('company', b.company); set('title', b.title);
  set('schedule', b.schedule != null ? String(b.schedule).toLowerCase() : undefined); set('pay1', b.pay1); set('pay2', b.pay2);
  set('rule', b.rule != null ? String(b.rule).toLowerCase() : undefined); set('account', b.account); set('notes', b.notes);
  if (b.started !== undefined) e.started = empYmd_(b.started);
  if (b.ended !== undefined) e.ended = empYmd_(b.ended);
  if (b.payFrom !== undefined) e.payFrom = empYmd_(b.payFrom);
  if (b.workCalendar !== undefined) e.workCalendar = empText_(b.workCalendar);
  if (b.calendar !== undefined) e.workCalendar = empText_(b.calendar);
  if (b.officeAddress !== undefined) e.officeAddress = empText_(b.officeAddress);
  if (b.office !== undefined) e.officeAddress = empText_(b.office);
  if (b.officeDays !== undefined) e.officeDays = empText_(b.officeDays);
  e.kind = EMP_KINDS_.indexOf(e.kind) >= 0 ? e.kind : 'Employer';
  e.rule = e.rule || 'before';
  if (e.kind === 'Side hustle') { e.schedule = ''; e.pay1 = ''; e.pay2 = ''; e.payFrom = ''; }
  return e;
}
/** Pure: what's wrong with a profile ('' when fine). */
function empProblem_(e) {
  if (EMP_PEOPLE_.indexOf(e.person) < 0) return 'Pick who it’s for.';
  if (!e.company) return 'Give the company’s name.';
  if (e.started && e.ended && e.ended < e.started) return 'It can’t end before it starts.';
  return empSchedProblem_(e);
}

// ---- I/O: the tab -------------------------------------------------------------------

function empSheet_() { return tiSchema_(ensureSheet(getSpreadsheet(), EMP_TAB_, EMP_HEADERS_), EMP_HEADERS_); }
function empTz_() { try { return Session.getScriptTimeZone(); } catch (e) { return 'America/New_York'; } }
function empToday_() { return empYmd_(new Date(), empTz_()); }
function empRead_() {
  var sh = empSheet_(), tz = empTz_();
  return tiRows_(sh, EMP_HEADERS_.length).map(function(r, i) { var e = empRow_(r, tz); e.row = i + 2; return e; }).filter(function(e) { return e.id; });
}
function empWrite_(sh, e) {
  e.updated = new Date().toISOString();
  if (e.row) sh.getRange(e.row, 1, 1, EMP_HEADERS_.length).setValues([empToRow_(e)]);
  else { sh.appendRow(empToRow_(e)); e.row = sh.getLastRow(); }
}
function empCfg_() { try { return getConfigValues() || {}; } catch (e) { return {}; } }
function empGoal_() { try { return typeof wdGoal_ === 'function' ? wdGoal_() : null; } catch (e) { return null; } }
function empFindCal_(name) {
  var n = empText_(name); if (!n) return null;
  try { return CalendarApp.getCalendarsByName(n)[0] || null; } catch (e) { return null; }
}

/** A CONFIG row the profile manages says so in its note column (left alone when it already has a note). */
function empMarkCfgRow_(key) {
  try {
    var sh = getSpreadsheet().getSheetByName(TABS.CONFIG); if (!sh || sh.getLastRow() < 2) return;
    var rows = sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues();
    for (var i = 0; i < rows.length; i++) if (String(rows[i][0]).trim() === key) { if (!empText_(rows[i][2])) sh.getRange(i + 2, 3).setValue(EMP_NOTE_); return; }
  } catch (e) { Logger.log('empMarkCfgRow_: ' + e.message); }
}

/** Writes the CONFIG rows (and the office-days goal) a person's settings changed. → ["vacation days", ...] */
function empApplyCfg_(person, wantVals) {
  var cfg = empCfg_(), changes = empCfgChanges_(person, wantVals, cfg), said = [];
  changes.forEach(function(c) { if (setConfigRow_(c.key, c.value, EMP_NOTE_)) { said.push(EMP_FIELD_LABELS_[c.field] + ' (' + c.key + ')'); empMarkCfgRow_(c.key); } });
  if (person === 'Ahmed' && wantVals.officeDays !== undefined && wantVals.officeDays !== '') {
    var g = parseInt(wantVals.officeDays, 10), st = typeof wdState_ === 'function' ? wdState_() : {};
    if (g >= 0 && g <= 5 && String(g) !== String(empGoal_())) {
      veraStateSet_('WORKDAYS', { WD_USUAL: st.WD_USUAL || 'none', WD_GOAL: String(g) });
      said.push('office days a week');
    }
  }
  return said;
}
/** The person's CONFIG-backed values now (what a past job keeps when it ends). */
function empSnapshot_(person) { var v = empCfgView_(person, empCfg_(), person === 'Ahmed' ? empGoal_() : null); v.at = empToday_(); return v; }

/** Which calendar a job's paydays go on: the active job's is CONFIG's; a future one's is pending; a past one's is its own. */
function empCalFor_(e, list, today, cfg) {
  var act = empActive_(list, e.person, today);
  if (act && act.id === e.id) return empText_(cfg[(EMP_CFG_[e.person] || {}).calendar]) || e.workCalendar;
  if (e.saved && e.saved.pending && e.saved.values) return empText_(e.saved.values.calendar) || e.workCalendar;
  return e.workCalendar;
}

/** Brings one job's Pay Day events in line. → {added, removed, status: 'ok'|'no-calendar'|'not-found'|'no-schedule', cal} */
function empSyncOne_(e, list, today, cfg) {
  var calName = e.kind === 'Employer' && e.schedule ? empCalFor_(e, list, today, cfg) : '';
  var cal = calName ? empFindCal_(calName) : null;
  var from = empFrom_(e, today), to = ptsAdd_(today, EMP_AHEAD_DAYS_);
  if (e.ended && e.ended < to) to = e.ended;
  var wanted = cal && !empSchedProblem_(e) ? empPaydays_(e, from, to) : [];
  var plan = empSyncPlan_(e.events, cal ? calName : '', wanted, today);
  var removed = 0, added = 0, keep = plan.keep;
  plan.drop.forEach(function(x) {
    try { var c = x.cal === calName && cal ? cal : empFindCal_(x.cal), ev = c && c.getEventById(x.id); if (ev) { ev.deleteEvent(); removed++; } }
    catch (err) { Logger.log('empSyncOne_ remove ' + x.date + ': ' + err.message); }
  });
  plan.add.slice(0, EMP_MAX_ADDS_).forEach(function(d) {
    try {
      var r = veraCreateEvent_('paydays', { cal: cal, title: '💵 Pay Day · ' + e.company, day: new Date(d + 'T12:00:00'), description: empEventDesc_(e, d, from) });
      try { if (r.event && r.event.removeAllReminders) r.event.removeAllReminders(); } catch (er) {}   // a quiet marker: no notification
      keep[d] = r.id; added++;
    } catch (err) { Logger.log('empSyncOne_ add ' + d + ': ' + err.message); }
  });
  e.events = Object.keys(keep).length ? { cal: calName, ev: keep } : null;
  var status = e.kind !== 'Employer' || !e.schedule ? 'no-schedule' : !calName ? 'no-calendar' : !cal ? 'not-found' : 'ok';
  return { added: added, removed: removed, status: status, cal: calName, count: Object.keys(keep).length, later: Math.max(0, plan.add.length - EMP_MAX_ADDS_) };
}

/** Every job's paydays (and any pending settings that start today). Nightly and after a save. */
function empSyncAll_() {
  var sh = empSheet_(), list = empRead_(), today = empToday_(), out = { added: 0, removed: 0, applied: [] };
  EMP_PEOPLE_.forEach(function(p) {
    var act = empActive_(list, p, today);
    if (!act || !(act.saved && act.saved.pending)) return;
    // The new job started: the one before it keeps a copy of what CONFIG held, then the new values go in.
    var prev = list.filter(function(e) { return e.person === p && e.kind === 'Employer' && e.id !== act.id && e.ended && e.ended < today && !(e.saved && e.saved.values && !e.saved.pending); })
      .sort(function(a, b) { return String(b.ended).localeCompare(String(a.ended)); })[0];
    if (prev) { prev.saved = { values: empSnapshot_(p) }; prev.workCalendar = prev.workCalendar || prev.saved.values.calendar || ''; empWrite_(sh, prev); }
    var said = empApplyCfg_(p, act.saved.values || {});
    if (act.saved.ladder && typeof carApplyLadderSwitch_ === 'function') { try { carApplyLadderSwitch_(act.saved.ladder); said.push('the ladder'); } catch (e) { Logger.log('empSyncAll_ ladder: ' + e.message); } }
    act.saved = null; empWrite_(sh, act);
    out.applied.push(act.company + ': ' + (said.join(', ') || 'no changes'));
  });
  var cfg = empCfg_();
  list.forEach(function(e) {
    if (e.kind !== 'Employer') return;
    var before = JSON.stringify(e.events || null), r = empSyncOne_(e, list, today, cfg);
    out.added += r.added; out.removed += r.removed;
    if (JSON.stringify(e.events || null) !== before) empWrite_(sh, e);
  });
  return out;
}
function empNightly_() {
  var out = tiLocked_(function() { return empSyncAll_(); });
  try { empLadderFlag_(); } catch (e) { Logger.log('empLadderFlag_: ' + e.message); }
  return out;
}

/** Saves a ladder switch to apply on a later start date (on the new job's row). → true when saved. */
function empSetPendingLadder_(id, plan) {
  return tiLocked_(function() {
    var sh = empSheet_(), e = empRead_().filter(function(x) { return x.id === id; })[0];
    if (!e) return false;
    e.saved = e.saved || { pending: true, values: {} };
    e.saved.pending = true; e.saved.ladder = plan;
    empWrite_(sh, e);
    return true;
  });
}

var EMP_LADDER_PREFIX_ = 'LADDER|';
/** Pure: the "update your ladder" flag, when the active employer isn't the ladder's current company. */
function empLadderFlags_(act, current, today) {
  var out = {};
  if (!act || !current) return out;
  var a = empText_(act.company).toLowerCase(), c = empText_(current.company).toLowerCase();
  if (!a || !c || a === c) return out;
  out[EMP_LADDER_PREFIX_ + act.id] = { flag: '🪜 Update your ladder for ' + act.company,
    reason: 'You started at ' + act.company + (act.started ? ' on ' + empNice_(act.started) : '') + ', but the ladder still shows you at ' + current.company +
      '. Career › Employers › Update the ladder.', urgency: 'Medium', due: today };
  return out;
}
/** Raises or clears that flag. Ahmed's ladder only. */
function empLadderFlag_() {
  if (typeof carReadLadder_ !== 'function' || typeof upsertKeyedFlags_ !== 'function') return;
  var today = empToday_(), act = empActive_(empRead_(), 'Ahmed', today);
  var cur = carReadLadder_().filter(function(r) { return r.status === 'current'; })[0] || null;
  var sh = getSpreadsheet().getSheetByName(TABS.FLAGS);
  if (sh) upsertKeyedFlags_(sh, EMP_LADDER_PREFIX_, 'Employer profiles', empLadderFlags_(act, cur, today), today);
}

// ---- I/O: Resources links --------------------------------------------------------

/** Pure: the Resources rows tagged with a job → [{id, name, url, kind}]. */
function empLinksFor_(resources, id) {
  var tag = 'emp:' + String(id).toLowerCase();
  return (resources || []).filter(function(r) {
    return String(r.tags || '').toLowerCase().split(/[,\s]+/).indexOf(tag) >= 0;
  }).map(function(r) {
    var m = /(?:^|[,\s])kind:([a-z-]+)/i.exec(String(r.tags || ''));
    return { id: r.id, name: r.name, url: r.url, kind: m ? m[1].toLowerCase() : '', category: r.category, appliesTo: r.appliesTo, description: r.description, tags: r.tags };
  });
}
function empResources_() { try { return (webGetResources_() || {}).resources || []; } catch (e) { return []; } }

/** The Resources id of the person's active employer's leave policy ('' when none). Family Planning reads it. */
function empLeaveLinkId_(person) {
  try {
    var act = empActive_(empRead_(), person, empToday_()); if (!act) return '';
    var hit = empLinksFor_(empResources_(), act.id).filter(function(l) { return l.kind === 'leave'; })[0];
    return hit ? hit.id : '';
  } catch (e) { return ''; }
}
/** The person's active employer's company ('' when none). Career reads it. */
function empActiveCompany_(person) {
  try { var act = empActive_(empRead_(), person, empToday_()); return act ? act.company : ''; } catch (e) { return ''; }
}

// ---- endpoints -------------------------------------------------------------------

/** Pure: one job for the dashboard. */
function empView_(e, list, today, cfg, goal, resources, calNames) {
  var act = empActive_(list, e.person, today), isActive = !!act && act.id === e.id;
  var vals = isActive ? empCfgView_(e.person, cfg, e.person === 'Ahmed' ? goal : null)
    : (e.saved && e.saved.values) ? e.saved.values : {};
  if (e.person !== 'Ahmed' || !isActive) { if (!vals.office) vals.office = e.officeAddress; if (!vals.officeDays) vals.officeDays = e.officeDays; }
  if (!vals.calendar) vals.calendar = e.workCalendar;
  var calName = e.kind === 'Employer' ? (isActive ? vals.calendar : empCalFor_(e, list, today, cfg)) : e.workCalendar;
  var known = calNames ? calNames.indexOf(calName) >= 0 : null;
  var next = e.kind === 'Employer' && e.schedule && !empSchedProblem_(e) ? empPaydays_(e, empFrom_(e, today) > today ? empFrom_(e, today) : today, ptsAdd_(today, EMP_AHEAD_DAYS_)).filter(function(d) { return !e.ended || d <= e.ended; }) : [];
  return {
    id: e.id, person: e.person, kind: e.kind, company: e.company, title: e.title, started: e.started, ended: e.ended,
    schedule: e.schedule, pay1: e.pay1, pay2: e.pay2, payFrom: e.payFrom, rule: e.rule, account: e.account, notes: e.notes,
    status: e.kind !== 'Employer' ? 'side' : isActive ? 'active' : empIsPast_(e, today) ? 'past' : (e.started && e.started > today ? 'future' : 'inactive'),
    pending: !!(e.saved && e.saved.pending), values: vals, schedText: empSchedText_(e),
    calendar: calName, calendarStatus: !calName ? 'none' : known === false ? 'not-found' : 'ok',
    nextPaydays: next.slice(0, 4), paydayCount: next.length, onCalendar: e.events && e.events.ev ? Object.keys(e.events.ev).length : 0,
    links: empLinksFor_(resources, e.id)
  };
}

/** GET employers → { ok, today, employers:[...], calendars:[names], people } */
function webEmployers_() {
  var list = empRead_(), today = empToday_(), cfg = empCfg_(), goal = empGoal_(), resources = empResources_(), cals = null;
  try { cals = CalendarApp.getAllCalendars().map(function(c) { return c.getName(); }).sort(); } catch (e) { cals = null; }
  var order = { active: 0, future: 1, side: 2, inactive: 3, past: 4 };
  var views = list.map(function(e) { return empView_(e, list, today, cfg, goal, resources, cals); })
    .sort(function(a, b) { return EMP_PEOPLE_.indexOf(a.person) - EMP_PEOPLE_.indexOf(b.person) || order[a.status] - order[b.status] || String(b.started).localeCompare(String(a.started)); });
  return { ok: true, today: today, employers: views, calendars: cals || [], people: EMP_PEOPLE_ };
}

/**
 * POST employer_save {id?, person, kind, company, title, started, ended, schedule, pay1, pay2, payFrom, rule,
 * calendar, office, officeDays, checkin, vacation, personal, resets, accrual, accrualHours, account, notes}
 * Owner only. The active job's CONFIG-backed fields are written to CONFIG; a new job ends the old one.
 */
function webEmployerSave_(b) {
  b = b || {};
  var out = tiLocked_(function() {
    var sh = empSheet_(), list = empRead_(), today = empToday_(), id = empText_(b.id), base = null;
    if (id) { base = list.filter(function(e) { return e.id === id; })[0]; if (!base) return { ok: false, error: 'That profile no longer exists. Reload and try again.' }; }
    var e = empFromBody_(b, base || { id: '', person: '', kind: 'Employer', rule: 'before' }, today);
    var problem = empProblem_(e); if (problem) return { ok: false, error: problem };
    if (!base && e.kind === 'Employer' && empActive_(list, e.person, today) && !e.started) return { ok: false, error: 'Give the new job’s start date, so VERA knows when the current one ends.' };
    var said = [], cfgSaid = [];
    var wasActive = base ? (empActive_(list, base.person, today) || {}).id === base.id : false;
    var prevActive = empActive_(list, e.person, today);
    if (!e.id) e.id = veraNextSeqId_('EMP', list.map(function(x) { return x.id; }), 2);
    var wantVals = empWantVals_(e.person, b);
    // A new job for someone who has one: the old one ends the day before this starts.
    if (!base && e.kind === 'Employer' && prevActive && e.started && e.started > prevActive.started && !e.ended) {
      var endOld = ptsAdd_(e.started, -1);
      prevActive.ended = endOld;
      if (e.started <= today) { prevActive.saved = { values: empSnapshot_(e.person) }; prevActive.workCalendar = prevActive.workCalendar || prevActive.saved.values.calendar || ''; }
      empWrite_(sh, prevActive);
      said.push(prevActive.company + ' ends ' + empNice_(endOld) + ' and moves to Past');
    }
    var list2 = list.filter(function(x) { return x.id !== e.id; }).concat([e]);
    var nowActive = e.kind === 'Employer' && (empActive_(list2, e.person, today) || {}).id === e.id;
    if (nowActive) {
      cfgSaid = empApplyCfg_(e.person, wantVals);
      e.saved = null;
      if (wantVals.calendar !== undefined) e.workCalendar = empText_(wantVals.calendar);
    } else if (e.kind === 'Employer' && e.started && e.started > today) {
      e.saved = { pending: true, values: wantVals };   // applied the day it starts
      if (wantVals.calendar !== undefined) e.workCalendar = empText_(wantVals.calendar);
      said.push('its settings go into CONFIG on ' + empNice_(e.started));
    } else if (wasActive && !nowActive) {
      e.saved = { values: empSnapshot_(e.person) };
    } else if (e.saved && e.saved.values && !e.saved.pending) {
      Object.keys(wantVals).forEach(function(k) { e.saved.values[k] = wantVals[k]; });   // editing a past job's copy
    }
    empWrite_(sh, e);
    var cfg = empCfg_(), res = e.kind === 'Employer' ? empSyncOne_(e, list2, today, cfg) : null;
    if (res) empWrite_(sh, e);
    if (prevActive && prevActive.id !== e.id && prevActive.ended) { var r2 = empSyncOne_(prevActive, list2, today, cfg); if (r2.removed) { empWrite_(sh, prevActive); said.push(r2.removed + ' of its later Pay Day events removed'); } }
    return { ok: true, id: e.id, res: res, said: said, cfgSaid: cfgSaid, company: e.company, person: e.person, kind: e.kind };
  });
  if (!out.ok) return out;
  var msg = 'Saved ' + out.company + '.';
  if (out.cfgSaid.length) msg += ' CONFIG updated: ' + out.cfgSaid.join(', ') + '.';
  else if (out.kind === 'Employer') msg += ' No CONFIG changes.';
  if (out.res) {
    msg += out.res.status === 'ok' ? ' ' + out.res.count + ' Pay Day events on ' + out.res.cal + (out.res.added || out.res.removed ? ' (' + out.res.added + ' added, ' + out.res.removed + ' removed)' : '') +
        (out.res.later ? '; ' + out.res.later + ' earlier ones go on over the next nights.' : '.')
      : out.res.status === 'no-calendar' ? ' Paydays saved; none on a calendar until you pick ' + (out.person === 'Victoria' ? 'hers' : 'one') + '.'
      : out.res.status === 'not-found' ? ' Paydays saved, but VERA can’t find the calendar “' + out.res.cal + '”, so none are on a calendar yet.'
      : '';
  }
  if (out.said.length) msg += ' ' + out.said.map(function(s) { return s.charAt(0).toUpperCase() + s.slice(1); }).join('. ') + '.';
  return { ok: true, id: out.id, saved: msg, bad: !!(out.res && out.res.status === 'not-found') };
}

/** POST employer_delete {id} (owner only): removes a profile and its future Pay Day events. CONFIG is left as it is. */
function webEmployerDelete_(b) {
  var id = empText_((b || {}).id);
  return tiLocked_(function() {
    var sh = empSheet_(), list = empRead_(), e = list.filter(function(x) { return x.id === id; })[0];
    if (!e) return { ok: false, error: 'That profile no longer exists.' };
    var removed = 0, today = empToday_();
    if (e.events && e.events.ev) {
      var cal = empFindCal_(e.events.cal);
      Object.keys(e.events.ev).forEach(function(d) { if (d < today) return; try { var ev = cal && cal.getEventById(e.events.ev[d]); if (ev) { ev.deleteEvent(); removed++; } } catch (err) { Logger.log('webEmployerDelete_: ' + err.message); } });
    }
    sh.deleteRow(e.row);
    return { ok: true, saved: 'Removed ' + e.company + (removed ? ' and ' + removed + ' upcoming Pay Day events' : '') + '. CONFIG is unchanged.' };
  });
}
