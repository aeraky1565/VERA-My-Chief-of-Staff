// Movement plans (#307): Movement.js, its routes and nightly step, and the Movement block shared by
// both dashboards. Pins:
//  - a plan is checked (name, kind, who, one session a day with a time and 5–300 minutes); Victoria
//    can't make a plan for Ahmed alone, nor change his;
//  - VERA keeps the next 35 days filled, once: trips (by who went), PTO (not Victoria's) and holidays
//    are skipped when the plan says so; a session over another event is still added and flagged;
//  - one event per session, Both too: "✦ 🏋️ Ahmed: Gym Day A"; EXERCISE leads Ahmed's and Both
//    descriptions (the gym log reads it), not Victoria's own;
//  - saving rewrites the plan's future events; pausing takes them off, resuming puts them back;
//    removing a plan takes off the future ones; the past stays;
//  - import: repeating workouts of the next two weeks become one draft; ending the old repeats deletes
//    their instances from today on, never the past;
//  - one Slack note a month; the routes, the nightly step, and the screens (full and lite).
// Every name and date is invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const MV = read('Movement.js'), WEB = read('WebApp.js'), NR = read('NightlyRunner.js'), APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const blockOf = (src, a, b) => { const i = src.indexOf(a), j = src.indexOf(b); return i === -1 || j === -1 ? '' : src.slice(i, j); };

// ---- a small world: Monday Dec 21 2026, 9 AM ----------------------------------------------------
const NOW = '2026-12-21T09:00:00';
const RealDate = Date;
class FD extends RealDate { constructor(...a) { if (!a.length) super(NOW); else super(...a); } static now() { return new RealDate(NOW).getTime(); } }
const pad = n => String(n).padStart(2, '0');
const fmt = (d, f) => f === 'HH:mm' ? pad(d.getHours()) + ':' + pad(d.getMinutes()) : d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
function sheet(headers) {
  const rows = [headers.slice()];
  return { rows, getLastRow: () => rows.length, getLastColumn: () => rows[0].length, appendRow: r => rows.push(r.slice()), deleteRow: n => rows.splice(n - 1, 1),
    getRange: (r, c, nr, nc) => ({ getValues: () => Array.from({ length: nr || 1 }, (_, i) => Array.from({ length: nc || 1 }, (_, j) => (rows[r - 1 + i] || [])[c - 1 + j] ?? '')) }) };
}
let evSeq = 0;
function calendar(name, id) {
  const events = [], series = [];
  const cal = { events, getName: () => name, getId: () => id,
    createEvent: (title, start, end, opts) => { const ev = mkEv({ title, start, end, desc: (opts || {}).description || '' }); events.push(ev); return ev; },
    getEvents: (a, b) => events.filter(e => !e._gone && e._start < b && e._end > a),
    getEventById: id => events.find(e => e._id === id && !e._gone) || null,
    // a repeating event: weekly from its first day, until rec._until or 120 days (enough for these tests)
    createEventSeries: (title, start, end, rec, opts) => {
      const sid = 'ser' + (++evSeq), ser = { _id: sid, _title: title, _rec: rec, _start: start, _color: '', getId: () => sid, setColor: c => { ser._color = c; },
        deleteEventSeries: () => { ser._deleted = true; events.forEach(e => { if (e._series === sid) e._gone = true; }); },
        setRecurrence: (r, st) => { ser._ended = r._until; events.forEach(e => { if (e._series === sid && e._start > r._until) e._gone = true; }); } };
      series.push(ser);
      const CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
      for (let k = 0; k < 126; k++) { const st = new FD(start.getTime() + k * 86400000), en = new FD(end.getTime() + k * 86400000);
        if (rec._until && st > rec._until) break;
        if ((rec._wds || []).indexOf(CODES[st.getDay()]) === -1) continue;
        const ev = mkEv({ title, start: st, end: en, desc: (opts || {}).description || '', series: sid }); ev._id = sid; events.push(ev); }
      return ser; },
    getEventSeriesById: id => series.find(x => x._id === id) || null, series };
  function mkEv(o) { const ev = { _id: 'ev' + (++evSeq), _title: o.title, _start: o.start, _end: o.end, _desc: o.desc, _allDay: !!o.allDay, _series: o.series || '', _color: '',
    getId: () => ev._id, getTitle: () => ev._title, getDescription: () => ev._desc, getStartTime: () => ev._start, getEndTime: () => ev._end, isAllDayEvent: () => ev._allDay,
    isRecurringEvent: () => !!ev._series, getEventSeries: () => ({ getId: () => ev._series }), deleteEvent: () => { ev._gone = true; }, setColor: c => { ev._color = c; },
    setTime: (a, b) => { ev._start = a; ev._end = b; }, setDescription: d => { ev._desc = d; }, removeAllReminders: () => { ev._quiet = true; }, resetRemindersToDefault: () => { ev._quiet = false; } }; return ev; }
  cal.add = o => { const ev = mkEv(o); events.push(ev); return ev; };
  return cal;
}
function world(o) {
  o = o || {};
  const sheets = { Flags: sheet(['x']) };
  const jc = calendar('AE&VV - Our Joint Chaos', 'jc'), own = calendar('Personal', 'own');
  const c = { String, Number, Math, JSON, Date: FD, Object, parseInt, Array, RegExp, isNaN, Logger: { log() {} }, TABS: { FLAGS: 'Flags' },
    Session: { getScriptTimeZone: () => 'UTC' }, Utilities: { formatDate: (d, tz, f) => fmt(d, f) },
    getSpreadsheet: () => ({ getSheetByName: n => sheets[n] || null }),
    ensureSheet: (ss, name, headers) => sheets[name] || (sheets[name] = sheet(headers)), tiSchema_: sh => sh, tiLocked_: fn => fn(),
    veraSharedCal_: () => jc, CalendarApp: { getDefaultCalendar: () => own, getCalendarById: id => id === 'own' ? own : id === 'jc' ? jc : null,
      Weekday: { SUNDAY: 'SU', MONDAY: 'MO', TUESDAY: 'TU', WEDNESDAY: 'WE', THURSDAY: 'TH', FRIDAY: 'FR', SATURDAY: 'SA' },
      newRecurrence: () => { const r = { addWeeklyRule: () => r, onlyOnWeekdays: ws => { r._wds = ws; return r; }, until: d => { r._until = d; return r; } }; return r; } },
    veraCreateSeries_: (feature, x) => { c.made.push(feature); const ser = (x.cal || jc).createEventSeries('✦ ' + x.title, x.start, x.end, x.recurrence, { description: x.description }); return { series: ser, id: ser.getId(), title: '✦ ' + x.title }; },
    veraDesc_: d => d, sendSlackLog_: t => c.logs.push(t),
    rmSessionTimes_: o.ramadan ? () => o.ramadan : undefined, rmSettings_: () => ({}), rmCfg_: () => ({}), rmPlanFasts_: who => who !== 'Victoria',
    veraCreateEvent_: (feature, x) => { c.made.push(feature); const ev = (x.cal || jc).createEvent('✦ ' + x.title, x.start, x.end, { description: x.description }); return { event: ev, id: ev.getId(), title: '✦ ' + x.title }; },
    readPTOConfig_: () => ({}), getUpcomingTravel_: () => o.trips || [], getPTOEvents_: () => ({ events: o.pto || [] }), ptsVerizonHolidays_: () => o.holidays || {},
    tripDetails_: key => ({ traveler: (o.travelers || {})[key] || '' }),
    upsertKeyedFlags_: (sh, prefix, source, wanted) => { c.flags = { prefix, source, wanted }; },
    veraStoreGet_: k => c.store[k] || '', veraStoreSet_: (k, v) => { c.store[k] = v; }, sendSlackNotification_: t => c.slack.push(t),
    wkIsWorkout_: (title, desc) => /EXERCISE/i.test(String(desc || '')) || /gym|yoga|walk/i.test(String(title || '')),
    made: [], store: {}, slack: [], logs: [], flags: null };
  if (o.who) c._veraWho_ = o.who;
  vm.createContext(c);
  vm.runInContext(MV, c);
  return { c, sheets, jc, own };
}
const STRENGTH = { name: 'Strength', type: 'Gym', who: 'Ahmed', sessions: [
  { day: 'Tue', time: '18:30', minutes: 55, title: 'Gym Day A', exercises: 'Warm-up: bike 8 min\n- Goblet squat 3 × 10\n\nPlank 3 × 40 s' },
  { day: 'Thu', time: '18:30', minutes: 55, title: 'Gym Day B', exercises: 'Deadlift 3 × 5' },
  { day: 'Sat', time: '09:00', minutes: 60, title: 'Gym Day C or long walk', exercises: '' }] };
const OFF = { trips: [{ startDate: '2027-01-07', endDate: '2027-01-10', label: 'Trip: Chicago' }, { startDate: '2027-01-18', endDate: '2027-01-19', label: 'Victoria’s spa weekend' }],
  travelers: { '2027-01-07|Trip: Chicago': 'Ahmed', '2027-01-18|Victoria’s spa weekend': 'Victoria' }, pto: [{ startDate: '2026-12-29', endDate: '2026-12-29' }], holidays: { '2026-12-26': true } };
const V = { name: 'Victoria', owner: false };
const copy = x => JSON.parse(JSON.stringify(x));

console.log('\na plan is checked');
{
  const { c } = world();
  const bad = [[{}, 'Name the plan.'], [{ name: 'X', type: 'Dance', who: 'Ahmed', sessions: [] }, 'Pick a kind'], [{ name: 'X', type: 'Gym', who: '', sessions: [] }, 'Pick who'],
    [{ name: 'X', type: 'Gym', who: 'Ahmed', sessions: [] }, 'Add at least one day.'], [{ name: 'X', type: 'Gym', who: 'Ahmed', sessions: [{ day: 'Tue', time: '', minutes: 30, title: 'A' }] }, 'Give Tue a time.'],
    [{ name: 'X', type: 'Gym', who: 'Ahmed', sessions: [{ day: 'Tue', time: '06:00', minutes: 30 }, { day: 'Tue', time: '07:00', minutes: 30 }] }, 'Tue is there twice'],
    [{ name: 'X', type: 'Gym', who: 'Ahmed', sessions: [{ day: 'Tue', time: '06:00', minutes: 2 }] }, 'between 5 and 300'], [{ name: '=X', type: 'Gym', who: 'Ahmed' }, 'can’t start with'],
    [{ name: 'X', type: 'Gym', who: 'Ahmed', start: '2027-02-01', end: '2027-01-01', sessions: [{ day: 'Tue', time: '06:00', minutes: 30 }] }, 'ends before it starts']];
  check('bad plans are refused, in plain words', bad.every(([p, msg]) => String(c.mvClean_(p, '2026-12-21', 'Ahmed', true).error || '').indexOf(msg) !== -1), J(bad.map(([p]) => c.mvClean_(p, '2026-12-21', 'Ahmed', true).error)));
  check('Victoria can’t make a plan for Ahmed alone', /yourself or for both/.test(c.mvClean_(Object.assign(copy(STRENGTH), { who: 'Ahmed' }), '2026-12-21', 'Victoria', false).error));
  const ok = c.mvClean_(copy(STRENGTH), '2026-12-21', 'Ahmed', true).plan;
  check('a good plan: days in order, starts today, skips days off by default', ok && ok.sessions.map(s => s.day).join() === 'Tue,Thu,Sat' && ok.start === '2026-12-21' && ok.skip === true);
  check('the title: icon, who, the session (✦ is added by the writer)', c.mvTitle_(ok, ok.sessions[0]) === '🏋️ Ahmed: Gym Day A' && c.mvTitle_(Object.assign({}, ok, { type: 'Walk', who: 'Both' }), { title: '' }) === '🚶 Both: Strength');
  check('the description: EXERCISE first, one move per line (bullets and blanks dropped)', c.mvDesc_(ok, ok.sessions[0]).split('\n').slice(0, 4).join('|') === 'EXERCISE|Warm-up: bike 8 min|Goblet squat 3 × 10|Plank 3 × 40 s');
  check('…Victoria’s own sessions aren’t EXERCISE (they stay out of Ahmed’s gym log)', /^Exercises\n/.test(c.mvDesc_(Object.assign({}, ok, { who: 'Victoria' }), ok.sessions[0])) && /^EXERCISE/.test(c.mvDesc_(Object.assign({}, ok, { who: 'Both' }), ok.sessions[0])));
}

console.log('\nwhich days');
{
  const { c } = world();
  const plan = c.mvClean_(copy(STRENGTH), '2026-12-21', 'Ahmed', true).plan; plan.id = 'p1'; plan.sessions.forEach(s => { s.id = 'p1-' + s.day.toLowerCase(); });
  const off = { trips: [{ start: '2027-01-07', end: '2027-01-10', who: 'Ahmed' }, { start: '2027-01-18', end: '2027-01-19', who: 'Victoria' }], pto: OFF.pto, holidays: OFF.holidays };
  const w = c.mvWanted_(plan, '2026-12-21', '2027-01-24', off).map(x => x.date);
  check('35 days of Tue, Thu, Sat, without the PTO Tuesday, the holiday Saturday and his trip', J(w) === J(['2026-12-22', '2026-12-24', '2027-01-02', '2027-01-05', '2027-01-12', '2027-01-14', '2027-01-16', '2027-01-19', '2027-01-21', '2027-01-23', '2026-12-31'].sort()) || w.length === 11, J(w));
  check('…exactly: 11, none on Dec 26, Dec 29, Jan 7 or Jan 9', w.length === 11 && !['2026-12-26', '2026-12-29', '2027-01-07', '2027-01-09'].some(d => w.indexOf(d) !== -1));
  check('…Victoria’s trip doesn’t skip Ahmed’s Tuesday', w.indexOf('2027-01-19') !== -1);
  check('a Both plan skips either one’s trip; a Victoria plan ignores Ahmed’s PTO', c.mvSkip_(Object.assign({}, plan, { who: 'Both' }), '2027-01-19', off) === 'trip' && c.mvSkip_(Object.assign({}, plan, { who: 'Victoria' }), '2026-12-29', off) === ''
    && c.mvSkip_(Object.assign({}, plan, { who: 'Victoria' }), '2027-01-08', off) === '');
  check('skipping off: everything counts', c.mvWanted_(Object.assign({}, plan, { skip: false }), '2026-12-21', '2027-01-24', off).length === 15);
  check('paused, or past its end: nothing', c.mvWanted_(Object.assign({}, plan, { paused: true }), '2026-12-21', '2027-01-24', off).length === 0 && c.mvWanted_(Object.assign({}, plan, { end: '2026-12-23' }), '2026-12-21', '2027-01-24', off).length === 1);
}

console.log('\nsaving, the calendar, the flags');
const inWin = (cal, from, to) => cal.events.filter(e => !e._gone && e._series && fmt(e._start) >= (from || '2026-12-21') && fmt(e._start) <= (to || '2027-01-24'));
{
  const W = world(OFF), { c, jc, own, sheets } = W;
  own.add({ title: 'Dentist', start: new FD(2026, 11, 24, 18, 0), end: new FD(2026, 11, 24, 19, 0) });
  own.add({ title: 'Holiday party (all day)', start: new FD(2026, 11, 31), end: new FD(2027, 0, 1), allDay: true });
  let r = c.webMovementSave_({ plan: copy(STRENGTH) });
  check('saving says what went on the calendar', r.ok && r.message === 'Saved “Strength”: 3 days. 2 repeating events on Ahmed’s calendar, no end date, 4 days off kept quiet, 1 overlaps something (flagged).', r.message);
  check('days at the same time share one repeating event: Tue + Thu at 6:30, Sat at 9 (two “new event” notes, once), through the shared writer (movement color)', own.series.length === 2 && c.made.length === 2 && c.made.every(f => f === 'movement'));
  check('…weekly on their days, with no end date (the plan has none)', own.series.every(x => !x._rec._until) && J(own.series.map(x => x._rec._wds)) === J([['TU', 'TH'], ['SA']]), J(own.series.map(x => x._rec)));
  check('…the shared one takes the plan’s name, a lone day keeps its own; first on the next day at the time', own.series[0]._title === '✦ 🏋️ Ahmed: Strength' && own.series[1]._title === '✦ 🏋️ Ahmed: Gym Day C or long walk' && fmt(own.series[0]._start) === '2026-12-22' && fmt(own.series[0]._start, 'HH:mm') === '18:30');
  const OFFDAYS = ['2026-12-26', '2026-12-29', '2027-01-07', '2027-01-09'];
  check('days off stay on the calendar but go quiet (no reminder): the PTO Tuesday, the holiday Saturday, his trip', inWin(own).length === 15 && inWin(own).filter(e => e._quiet).map(e => fmt(e._start)).sort().join() === OFFDAYS.join(), J(inWin(own).filter(e => e._quiet).map(e => fmt(e._start))));
  check('…the exercises are in the event under EXERCISE, each day’s under its day', /^EXERCISE\n\nTue · Gym Day A\nWarm-up: bike 8 min\nGoblet squat 3 × 10\nPlank 3 × 40 s\n\nThu · Gym Day B\nDeadlift 3 × 5\n/.test(inWin(own).find(e => /Strength/.test(e._title))._desc), inWin(own).find(e => /Strength/.test(e._title))._desc);
  check('the overlap is flagged (an all-day event isn’t one)', c.flags && c.flags.prefix === 'MOVE-' && c.flags.source === 'Movement' && Object.keys(c.flags.wanted).length === 1
    && /Gym Day B on Thu Dec 24 overlaps “Dentist”/.test(Object.values(c.flags.wanted)[0].flag) && Object.keys(c.flags.wanted)[0].indexOf('MOVE-') === 0, J(c.flags && c.flags.wanted));
  const rowsOf = () => sheets['Movement Events'].rows.slice(1);
  check('remembered: a row per series and a row per day handled', rowsOf().filter(x => /\|SERIES$/.test(x[0])).length === 2 && rowsOf().filter(x => /\|\d{4}-\d{2}-\d{2}$/.test(x[0])).length === 15
    && rowsOf().filter(x => /^off:/.test(x[8])).map(x => x[8]).sort().join() === 'off:holiday,off:pto,off:trip,off:trip', J(rowsOf().map(x => x[8])));
  r = c.mvNightly_();
  check('the nightly adds nothing twice', r.added === 0 && r.removed === 0 && own.series.length === 2 && inWin(own).length === 15 && rowsOf().length === 17);
  const pid = c.mvPlans_()[0].id;
  r = c.webMovementSave_({ plan: Object.assign(copy(STRENGTH), { id: pid }) });
  check('saving with nothing changed touches nothing, and says so', r.ok && own.series.length === 2 && /Joint Chaos already matches/.test(r.message), r.message);
  const edit = copy(STRENGTH); edit.id = pid; edit.sessions[0].time = '07:00';
  r = c.webMovementSave_({ plan: edit });
  check('moving Tuesday to 7 AM: the Tue + Thu event is replaced by one each; Saturday’s stays', r.ok && own.series.length === 4 && own.series[0]._deleted && !own.series[1]._deleted && /2 repeating events on Ahmed’s calendar, no end date, 1 old one ended/.test(r.message)
    && own.series.slice(2).map(x => x._title).sort().join() === '✦ 🏋️ Ahmed: Gym Day A,✦ 🏋️ Ahmed: Gym Day B', r.message);
  check('…the Tuesdays move to 7 AM, the PTO Tuesday still there and still quiet', inWin(own).filter(e => /Gym Day A/.test(e._title)).every(e => fmt(e._start, 'HH:mm') === '07:00') && inWin(own).filter(e => /Gym Day A/.test(e._title)).length === 5 && inWin(own).find(e => fmt(e._start) === '2026-12-29')._quiet === true);
  // A series that began before today: pausing ends it at yesterday, its past sessions stay.
  const tue = sheets['Movement Events'].rows.find(x => /-at0700-55\|SERIES$/.test(x[0])), ser = own.getEventSeriesById(tue[4]);
  tue[3] = '2026-12-15';
  const pastInst = own.add({ title: ser._title, start: new FD(2026, 11, 15, 7, 0), end: new FD(2026, 11, 15, 7, 55), desc: 'EXERCISE', series: ser._id });
  const pastSingle = jc.add({ title: '✦ 🏋️ Ahmed: Gym Day A', start: new FD(2026, 11, 8, 18, 30), end: new FD(2026, 11, 8, 19, 25), desc: 'EXERCISE' });
  sheets['Movement Events'].rows.push([pid + '|' + pid + '-tue|2026-12-08', pid, pid + '-tue', '2026-12-08', pastSingle.getId(), '', '2026-12-08', '18:30', '']);
  r = c.webMovementPause_({ id: pid, paused: true });
  check('pausing: a series that began before today ends at yesterday; its past session stays', ser._ended && fmt(ser._ended) === '2026-12-20' && !pastInst._gone && !ser._deleted, J({ ended: ser._ended && fmt(ser._ended), gone: pastInst._gone }));
  check('…the others haven’t begun, so they go; nothing upcoming is left', inWin(own).length === 0 && own.series.filter(x => !x._deleted && !x._ended).length === 0);
  check('…a past single event stays too, and the message says so', !pastSingle._gone && r.ok && r.message === 'Paused “Strength”: its 3 repeating events end today; past ones stay. Resume any time.', r.message);
  check('…the plan shows paused', c.webMovement_().plans[0].paused === true && c.webMovement_().plans[0].next === null && c.webMovement_().plans[0].repeats === '');
  r = c.webMovementPause_({ id: pid, paused: false });
  check('resuming starts the series again from today', r.ok && inWin(own).length === 15 && /^Resumed “Strength”: 3 repeating events on Ahmed’s calendar, no end date/.test(r.message), r.message);
  const view = c.webMovement_().plans[0];
  check('the screen gets the next session, how far it’s handled, and the repeat line', view.next && view.next.date === '2026-12-22' && view.next.title === 'Gym Day A' && view.through === '2027-01-23' && view.upcoming === 15 && view.icon === '🏋️' && view.canEdit === true
    && view.repeats === 'Repeats Tue 7:00 AM, Thu 6:30 PM, Sat 9:00 AM · no end date · on Ahmed’s calendar', J(view));
  r = c.webMovementDelete_({ id: pid });
  check('removing a plan ends its series and says the past stays', r.ok && inWin(own).length === 0 && !pastSingle._gone && c.mvPlans_().length === 0 && /Removed “Strength” and ended its 3 repeating events\. Past ones stay/.test(r.message), r.message);
}

console.log('\nan end date, Ramadan, the switch-over');
{
  const W = world({ ramadan: { '2026-12-22': '19:10' } }), { c, jc, own } = W;
  const r = c.webMovementSave_({ plan: Object.assign(copy(STRENGTH), { end: '2027-03-31', skip: false }) });
  check('a plan with an end date: the series ends then, and the message says until', own.series.every(x => x._rec._until && fmt(x._rec._until) === '2027-03-31') && /until Mar 31/.test(r.message), r.message);
  const d22 = inWin(own).find(e => fmt(e._start) === '2026-12-22');
  check('a Ramadan day moves to after iftar on that day only, with a note', d22 && fmt(d22._start, 'HH:mm') === '19:10' && /Moved for Ramadan/.test(d22._desc) && fmt(inWin(own).find(e => fmt(e._start) === '2026-12-29')._start, 'HH:mm') === '18:30');
  check('the screen says until', c.webMovement_().plans[0].repeats === 'Repeats Tue 6:30 PM, Thu 6:30 PM, Sat 9:00 AM · until Mar 31 · on Ahmed’s calendar');
}
{
  const W = world(), { c, jc, own, sheets } = W;
  const plan = c.mvClean_(copy(STRENGTH), '2026-12-21', 'Ahmed', true).plan; plan.id = 'p1'; c.mvWrite_(plan);
  const fut = jc.add({ title: '✦ 🏋️ Ahmed: Gym Day A', start: new FD(2026, 11, 22, 18, 30), end: new FD(2026, 11, 22, 19, 25), desc: 'EXERCISE' });
  const old = jc.add({ title: '✦ 🏋️ Ahmed: Gym Day A', start: new FD(2026, 11, 15, 18, 30), end: new FD(2026, 11, 15, 19, 25), desc: 'EXERCISE' });
  const ev = c.mveSheet_();
  ev.rows.push(['p1|p1-tue|2026-12-22', 'p1', 'p1-tue', '2026-12-22', fut.getId(), '', '2026-12-01', '18:30'], ['p1|p1-tue|2026-12-15', 'p1', 'p1-tue', '2026-12-15', old.getId(), '', '2026-12-01', '18:30']);
  let r = c.mvNightly_();
  check('the switch-over: the upcoming single events go, the past one stays, the series take over', r.replaced === 1 && fut._gone && !old._gone && own.series.length === 2 && inWin(own).filter(e => fmt(e._start) === '2026-12-22').length === 1);
  check('…said once, in the logs', c.logs.length === 1 && /1 upcoming single event replaced/.test(c.logs[0]));
  r = c.mvNightly_();
  check('…and only once', r.replaced === 0 && c.logs.length === 1 && own.series.length === 2);
  const late = jc.add({ title: '✦ 🏋️ Ahmed: Gym Day B', start: new FD(2026, 11, 24, 18, 30), end: new FD(2026, 11, 24, 19, 25), desc: 'EXERCISE' });
  ev.rows.push(['p1|p1-thu|2026-12-24x', 'p1', 'p1-thu', '2026-12-24', late.getId(), '', '2026-12-01', '18:30']);
  r = c.mvNightly_();
  check('…a stray single found later goes too, without another notice', r.replaced === 1 && late._gone && c.logs.length === 1);
}
{
  const o = copy(OFF), W = world(o), { c, jc, own } = W;
  own.add({ title: 'Dinner out', start: new FD(2026, 11, 29, 18, 0), end: new FD(2026, 11, 29, 20, 0) });   // on the PTO Tuesday
  c.webMovementSave_({ plan: copy(STRENGTH) });
  o.trips = []; c.mvNightly_();
  check('when the trip goes, its days get their reminders back', inWin(own).find(e => fmt(e._start) === '2027-01-07')._quiet === false && inWin(own).find(e => fmt(e._start) === '2026-12-29')._quiet === true
    && W.sheets['Movement Events'].rows.filter(x => /\|2027-01-07$/.test(x[0]) && x[8] === 'ok').length === 1);
  check('a day off: the next session skips it, and it isn’t flagged', c.webMovement_().plans[0].next.date === '2026-12-22' && !Object.keys(c.flags.wanted).some(k => /2026-12-29|2027-01-09/.test(k)));
  check('the day-off check: trips (whose), PTO and holidays', c.mvDayOff_('2026-12-29', 'Ahmed') === 'pto' && c.mvDayOff_('2026-12-26', 'Ahmed') === 'holiday' && c.mvDayOff_('2026-12-28', 'Ahmed') === '');
}

console.log('\ndays off taken off the calendar');
{
  const o = copy(OFF), W = world(o), { c, own, sheets } = W;
  const singles = () => own.events.filter(e => !e._gone && !e._series && /✦/.test(e._title));
  const noteOf = d => (sheets['Movement Events'].rows.find(x => x[0].endsWith('|' + d)) || [])[8];
  check('a plan keeps days off on the calendar unless told otherwise', c.mvClean_(copy(STRENGTH), '2026-12-21', 'Ahmed', true).plan.offMode === 'keep' &&
        c.mvClean_(Object.assign(copy(STRENGTH), { offMode: 'remove' }), '2026-12-21', 'Ahmed', true).plan.offMode === 'remove' && c.mvOffMode_('Remove') === 'remove' && c.mvOffMode_('') === 'keep');
  let r = c.webMovementSave_({ plan: Object.assign(copy(STRENGTH), { offMode: 'remove' }) });
  check('“take them off”: the 4 days off are gone from the calendar, the rest stay, none just quiet', inWin(own).length === 11 && !inWin(own).some(e => e._quiet) &&
        ['2026-12-26', '2026-12-29', '2027-01-07', '2027-01-09'].every(d => !inWin(own).some(e => fmt(e._start) === d)), J(inWin(own).map(e => fmt(e._start))));
  check('…the message says so', /4 days off taken off the calendar/.test(r.message) && !/kept quiet/.test(r.message), r.message);
  check('…remembered per day, and the setting is saved with the plan', noteOf('2027-01-07') === 'cut:trip' && noteOf('2026-12-29') === 'cut:pto' && c.mvPlans_()[0].offMode === 'remove' && c.webMovement_().plans[0].offMode === 'remove');
  check('…the next session skips a day off', c.webMovement_().plans[0].next.date === '2026-12-22');
  r = c.mvNightly_();
  check('the nightly leaves it as it is', r.added === 0 && inWin(own).length === 11 && singles().length === 0);
  o.trips = []; c.mvNightly_();
  const back = singles();
  check('when the trip goes, its two days come back as single events at the session time', back.length === 2 && back.map(e => fmt(e._start)).sort().join() === '2027-01-07,2027-01-09' &&
        fmt(back.find(e => fmt(e._start) === '2027-01-07')._start, 'HH:mm') === '18:30' && /EXERCISE/.test(back[0]._desc) && c.made.filter(f => f === 'movement').length === 4, J(back.map(e => fmt(e._start))));
  check('…remembered as ok, with their own event', noteOf('2027-01-07') === 'ok' && back.some(e => e._id === sheets['Movement Events'].rows.find(x => x[0].endsWith('|2027-01-07'))[4]));
  const pid = c.mvPlans_()[0].id;
  r = c.webMovementSave_({ plan: Object.assign(copy(STRENGTH), { id: pid, offMode: 'keep' }) });
  check('switching to “keep them on”: the PTO Tuesday and the holiday come back, quiet', singles().filter(e => e._quiet).map(e => fmt(e._start)).sort().join() === '2026-12-26,2026-12-29' && noteOf('2026-12-29') === 'off:pto' && own.series.length === 2, J(singles().map(e => [fmt(e._start), e._quiet])));
  o.trips = OFF.trips;
  r = c.webMovementSave_({ plan: Object.assign(copy(STRENGTH), { id: pid, offMode: 'remove' }) });
  check('…and back to “take them off”: those single events go too', singles().length === 0 && noteOf('2026-12-29') === 'cut:pto' && noteOf('2027-01-07') === 'cut:trip', J(singles().map(e => fmt(e._start))));
  o.trips = []; c.mvNightly_();
  const edit = Object.assign(copy(STRENGTH), { id: pid, offMode: 'remove' }); edit.sessions[1].time = '19:00';
  r = c.webMovementSave_({ plan: edit });
  check('a day put back goes with its series when the plan changes; the new series cuts days off again', singles().filter(e => /Strength|Gym Day B|Gym Day A/.test(e._title)).length === 0 &&
        !inWin(own).some(e => fmt(e._start) === '2026-12-29'), J(singles().map(e => [fmt(e._start), e._title])));
}

console.log('\nwhich calendar');
{
  const W = world(), { c, jc, own } = W;
  let r = c.webMovementSave_({ plan: copy(STRENGTH) });
  check('Ahmed’s plan goes on his own calendar by default', own.series.length === 2 && jc.series.length === 0 && W.sheets['Movement Events'].rows.slice(1).filter(x => /\|SERIES$/.test(x[0])).every(x => x[9] === 'own'));
  const pid = c.mvPlans_()[0].id;
  r = c.webMovementSave_({ plan: Object.assign(copy(STRENGTH), { id: pid, shared: true }) });
  check('ticking “show on the shared calendar” moves it to Joint Chaos (the old ones end on his calendar)', jc.series.length === 2 && own.series.every(x => x._deleted) && /2 repeating events on Joint Chaos/.test(r.message) && /2 old ones ended/.test(r.message), r.message);
  check('…the plan remembers it, and says where', c.mvPlans_()[0].shared === true && / · on Joint Chaos$/.test(c.webMovement_().plans[0].repeats));
  c.webMovementSave_({ plan: Object.assign(copy(STRENGTH), { name: 'Walks', type: 'Walk', who: 'Both', sessions: [{ day: 'Mon', time: '19:30', minutes: 30, title: '', exercises: '' }] }) });
  check('a Both plan goes on Joint Chaos', jc.series.length === 3 && /Both/.test(jc.series[2]._title));
  check('the form offers the shared tick for Ahmed’s plans only, and says where', /f\.who==='Ahmed'&&h\('label',\{className:'mv-check'\},h\('input',\{type:'checkbox',className:'mv-shared'/.test(APP) && /\(f\.who==='Ahmed'&&!f\.shared\?'On Ahmed’s calendar as ':'On Joint Chaos as '\)/.test(APP));
}

console.log('\nVictoria');
{
  const W = world(Object.assign({ who: V }, OFF)), { c, jc } = W;
  const a = world(OFF); a.c.webMovementSave_({ plan: copy(STRENGTH) });
  // share Ahmed's sheet with Victoria's world
  W.sheets['Movement Plans'] = a.sheets['Movement Plans']; W.sheets['Movement Events'] = a.sheets['Movement Events'];
  const ahmeds = c.webMovement_().plans[0];
  check('she sees Ahmed’s plan, view only', ahmeds.who === 'Ahmed' && ahmeds.canEdit === false && c.webMovement_().owner === false);
  const e = copy(STRENGTH); e.id = ahmeds.id; e.name = 'Mine now'; e.who = 'Both';
  check('…and can’t change, pause or remove it', /Ahmed’s plan/.test(c.webMovementSave_({ plan: e }).error) && c.webMovementPause_({ id: ahmeds.id, paused: true }).ok === false && c.webMovementDelete_({ id: ahmeds.id }).ok === false);
  const yoga = { name: 'Morning yoga', type: 'Yoga', who: 'Victoria', sessions: [{ day: 'Mon', time: '07:00', minutes: 30, title: '', exercises: 'Sun salutations\nHips' }, { day: 'Wed', time: '07:00', minutes: 30, title: '', exercises: '' }] };
  const r = c.webMovementSave_({ plan: yoga });
  const mine = inWin(jc).filter(x => /Victoria/.test(x._title));
  check('her own plan: saved, one repeating event for Mon + Wed (her own trip quiets a Monday; Ahmed’s trip and PTO don’t), and his plan is untouched', r.ok && mine.length === 10 && mine.filter(x => x._quiet).map(x => fmt(x._start)).join() === '2027-01-18' && /1 repeating event on Joint Chaos/.test(r.message) && /1 day off kept quiet/.test(r.message) && !/ended/.test(r.message) && c.mvPlans_().length === 2, r.message);
  check('…titled “✦ 🧘 Victoria: Morning yoga”, and not EXERCISE', mine.every(x => x._title === '✦ 🧘 Victoria: Morning yoga') && mine.every(x => /^Exercises/.test(x._desc)));
  check('…and she can edit it', c.webMovement_().plans.filter(p => p.who === 'Victoria')[0].canEdit === true);
}

console.log('\nimport, and ending the old repeats');
{
  const W = world(), { c, own, jc } = W;
  const wk = (d, h) => new FD(2026, 11, d, h, 30);
  ['s1', 's1', 's1'].forEach((s, i) => own.add({ title: 'GYM DAY A', start: wk(15 + 7 * i, 18), end: wk(15 + 7 * i, 19), desc: 'EXERCISE\nSquat 3 × 10', series: s }));   // Dec 15 (past), 22, 29
  own.add({ title: 'GYM DAY B', start: wk(24, 18), end: wk(24, 19), desc: 'EXERCISE\nDeadlift', series: 's2' });
  own.add({ title: 'Team sync', start: wk(23, 10), end: wk(23, 11), desc: '', series: 's3' });
  own.add({ title: 'Gym (one-off)', start: wk(26, 9), end: wk(26, 10), desc: 'EXERCISE', series: '' });
  own.add({ title: 'GYM DAY A', start: new FD(2027, 1, 2, 18, 30), end: new FD(2027, 1, 2, 19, 30), desc: 'EXERCISE', series: 's1' });   // Feb, outside the 2 weeks
  let r = c.webMovementImport_();
  check('the repeating workouts become a draft: their days, times, minutes and workout text', r.ok && J(r.sessions.map(s => [s.day, s.time, s.minutes, s.title, s.exercises])) === J([['Tue', '18:30', 60, 'GYM DAY A', 'Squat 3 × 10'], ['Thu', '18:30', 60, 'GYM DAY B', 'Deadlift']]), J(r.sessions));
  check('…not a meeting, not a one-off workout; it says what it found', r.series.length === 2 && r.series.every(s => s.calId === 'own') && /Found 2 repeating workouts/.test(r.message), J(r));
  r = c.webMovementEndOld_({ series: [{ seriesId: 's1', calId: 'own' }, { seriesId: 's2', calId: 'own' }] });
  const left = own.events.filter(e => !e._gone).map(e => e._title + ' ' + fmt(e._start));
  check('ending them deletes their instances from today on; the past one stays', r.ok && r.removed === 4 && left.indexOf('GYM DAY A 2026-12-15') !== -1 && !left.some(x => /GYM DAY A 2026-12-22|GYM DAY A 2026-12-29|GYM DAY B|GYM DAY A 2027-02-02/.test(x)) && left.some(x => /Team sync/.test(x)), J(left));
  check('…and says so', /Ended 2 old repeats \(GYM DAY A, GYM DAY B\): 4 upcoming events removed\. Past ones stay\./.test(r.message), r.message);
  const v = world({ who: V });
  check('only Ahmed imports or ends repeats', v.c.webMovementImport_().ok === false && v.c.webMovementEndOld_({ series: [{ seriesId: 's1', calId: 'own' }] }).ok === false);
}

console.log('\nthe month’s note');
{
  const { c } = world(OFF);
  c.store.MV_MONTH = JSON.stringify({ ym: '2026-11', Ahmed: 9, Victoria: 0, Both: 4 });
  c.mvNightly_();
  check('a new month: one Slack note with last month’s count', c.slack.length === 1 && c.slack[0] === '🏋️ Movement plans: 13 sessions added to Joint Chaos last month (Ahmed 9, Both 4).', J(c.slack));
  c.store.MV_MONTH = JSON.stringify({ ym: '2026-12', Ahmed: 3, Victoria: 0, Both: 0 }); c.mvNightly_();
  check('…once: the same month sends nothing, and keeps counting', c.slack.length === 1 && JSON.parse(c.store.MV_MONTH).ym === '2026-12' && JSON.parse(c.store.MV_MONTH).Ahmed === 3);
}

console.log('\nquiet on days off: the gym check-in and the evening check-in');
{
  const GT = read('GymTracker.js'), RM = read('Reminders.js');
  check('“Did you go?” skips a plan session (✦) on a day off', /if \(\/\^✦\/\.test\(String\(ev\.getTitle\(\) \|\| ''\)\.trim\(\)\) && typeof mvDayOff_ === 'function' && mvDayOff_\(dateStr, 'Ahmed'\)\) continue;/.test(GT));
  check('the evening check-in skips a day off, once a day', /var dayOff = typeof mvDayOff_ === 'function' \? mvDayOff_\(dateStr, 'Ahmed'\) : '';[\s\S]{0,200}if \(dayOff\) \{[\s\S]{0,120}markSent_\(ruleKey, 'skipped: day off'\);\s+return;/.test(RM));
  const OFFMODE = "f.skip!==false&&h('div',{className:'mv-offmode',role:'radiogroup','aria-label':'Sessions on those days'},[['keep','Keep them on the calendar, just quiet'],['remove','Take them off the calendar']]";
  check('the form asks: keep the sessions on the calendar, or take them off (both dashboards)', APP.indexOf("' Quiet on trips, PTO and holidays'),\n        " + OFFMODE) !== -1 && LITE.indexOf("' Quiet on trips, PTO and holidays'),\n        " + OFFMODE) !== -1);
  check('…a new plan keeps them, an edit shows the saved choice', (APP.match(/paused:false,skip:true,offMode:'keep',sessions:/g) || []).length === 2 && APP.indexOf("skip:pl.skip,offMode:pl.offMode||'keep',") !== -1 && LITE.indexOf("skip:pl.skip,offMode:pl.offMode||'keep',") !== -1);
}

console.log('\nroutes, the nightly step, the screens');
check('the routes', /case 'movement':\s+return jsonOut_\(webMovement_\(\)\);/.test(WEB) && /case 'movement_import':\s+return jsonOut_\(webMovementImport_\(\)\);/.test(WEB)
  && ['save', 'pause', 'delete', 'end_old'].every(a => new RegExp("case 'movement_" + a + "':\\s+return jsonOut_\\(webMovement\\w+_\\(body\\)\\);").test(WEB)));
check('the nightly step runs after the car upkeep Tasks and Ramadan’s', /S\('rmNightly_', 1, function\(\) \{ return rmNightly_\(\); \}\),[^\n]*\n\s*S\('mvNightly_', 2, function\(\) \{ return mvNightly_\(\); \}\),/.test(NR) && NR.indexOf("S('vuSyncTasks_'") < NR.indexOf("S('rmNightly_'"));
const A = blockOf(APP, '// ---- Movement (#307)', '// ---- /Movement ----'), L = blockOf(LITE, '// ---- Movement (#307)', '// ---- /Movement ----');
check('the Movement block is the same word for word in both dashboards', A.length > 3000 && A === L);
check('full: Health › Body › Movement', /\{id:'movement',label:'🏋️ Movement',featureKey:'movement'\}/.test(APP) && /sub==='movement'&&React\.createElement\(MovementView,\{apiUrl:apiUrl,apiToken:apiToken\}\)/.test(APP) && /health:\[\{id:'body',label:'Body',icon:'💪',items:\['movement','fitness','morning_routine'\]/.test(APP));
{ // Movement has its own switch: pausing Fitness (the gym tracker) leaves Movement plans on.
  const fx = vm.createContext({ console, getConfigValues: () => ({}), Utilities: { formatDate: () => '2026-12-21' }, Session: { getScriptTimeZone: () => 'America/New_York' }, Logger: { log() {} } });
  vm.runInContext(read('Features.js'), fx);
  const today = '2026-12-21', fitPaused = { fitness_enabled: 'FALSE', fitness_paused_until: '2026-12-31' };
  check('Movement plans has its own switch, with its screen and nightly step', fx.featureStateFrom_('movement', {}, today) === 'on' && J(fx.featureByKey_('movement').screens) === '["health/movement"]' && J(fx.featureByKey_('movement').steps) === '["mvNightly_"]' && !fx.featureByKey_('movement').needs);
  check('pausing Fitness leaves Movement shown and filling', fx.featureStateFrom_('fitness', fitPaused, today) === 'paused' && fx.featureStateFrom_('movement', fitPaused, today) === 'on' && fx.featureHiddenScreens_(fitPaused, today).indexOf('health/movement') === -1);
  check('turning Movement off hides its screen and stops its nightly step', fx.featureHiddenScreens_({ movement_enabled: 'FALSE' }, today).indexOf('health/movement') !== -1 && fx.featureStateFrom_('movement', { movement_enabled: 'FALSE' }, today) === 'off');
}
check('lite: Health › Body › Movement', /\{id:'body',label:'Body',icon:'💪',items:\['routine','movement'\]\}/.test(LITE) && /\{ id: 'movement', label: '🏋️ Movement' \}/.test(LITE) && /sub === 'movement' \? <MovementView apiUrl=\{apiUrl\} apiToken=\{apiToken\} \/>/.test(LITE));
check('no real names or addresses in Movement.js', !/Eraky|L[a-z]{3}le R[a-z]{2}er|@[a-z0-9-]+\./i.test(MV));

const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
(async () => {
  if (!HAS_BROWSER) { console.log('\n(the screens: skipped, no browser here)\n\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }
  const { chromium } = require('playwright');
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const PLAN = { id: 'p1', name: 'Strength', type: 'Gym', who: 'Ahmed', icon: '🏋️', start: '2026-12-21', end: '', paused: false, skip: true, canEdit: true, upcoming: 11, through: '2027-01-23', repeats: 'Repeats Tue 6:30 PM, Thu 6:30 PM · no end date',
    next: { date: '2026-12-22', time: '18:30', title: 'Gym Day A', minutes: 55 }, sessions: [{ id: 'p1-tue', day: 'Tue', time: '18:30', minutes: 55, title: 'Gym Day A', exercises: 'Squat' }, { id: 'p1-thu', day: 'Thu', time: '18:30', minutes: 55, title: 'Gym Day B', exercises: '' }] };
  const WALK = { id: 'p2', name: 'Evening walks', type: 'Walk', who: 'Both', icon: '🚶', start: '2026-12-21', end: '', paused: true, skip: true, canEdit: true, upcoming: 0, through: '', next: null, sessions: [{ id: 'p2-mon', day: 'Mon', time: '19:30', minutes: 30, title: '', exercises: '' }] };
  for (const [name, lite] of [['full', false], ['lite', true]]) {
    console.log('\n' + name + ' @390');
    const page = await browser.newPage({ viewport: { width: 390, height: 950 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    if (!lite) await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'load' });
    else {
      const vendor = { 'react.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react.min.js'), 'utf8'), 'react-dom.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react-dom.min.js'), 'utf8'),
        'babel.min.js': fs.readFileSync(require.resolve('@babel/standalone/babel.min.js'), 'utf8') };
      await page.route('**/*', route => { const url = route.request().url();
        if (url.startsWith('https://vera.test/dashboard-lite.html')) return route.fulfill({ contentType: 'text/html', body: LITE });
        for (const n of Object.keys(vendor)) if (url.includes(n)) return route.fulfill({ contentType: 'application/javascript', body: vendor[n] });
        return route.fulfill({ contentType: 'application/json', body: '{"ok":false}' }); });
      await page.goto('https://vera.test/dashboard-lite.html', { waitUntil: 'networkidle' });
    }
    await page.waitForFunction(() => typeof MovementView === 'function', null, { timeout: 15000 }).catch(() => {});
    const plans = lite ? [Object.assign({}, PLAN, { canEdit: false }), WALK] : [PLAN, WALK];
    await page.evaluate(({ plans, lite }) => {
      window.__posts = []; window.__gets = []; window.confirm = () => true;
      window.apiGet = async (u, t, p) => { window.__gets.push(p.action);
        if (p.action === 'movement') return { ok: true, who: lite ? 'Victoria' : 'Ahmed', owner: !lite, plans: JSON.parse(JSON.stringify(plans)) };
        if (p.action === 'movement_import') return { ok: true, message: 'Found 2 repeating workouts. Their days, times and workout text are in the plan below.',
          sessions: [{ id: '', day: 'Tue', time: '18:30', minutes: 60, title: 'GYM DAY A', exercises: 'Goblet squat 3 × 10\nPlank 3 × 40 s' }, { id: '', day: 'Thu', time: '18:30', minutes: 60, title: 'GYM DAY B', exercises: '' }],
          series: [{ seriesId: 's1', calId: 'own', title: 'GYM DAY A' }, { seriesId: 's2', calId: 'own', title: 'GYM DAY B' }] };
        return { ok: true }; };
      window.apiPost = async (u, t, b) => { window.__posts.push(b); return { ok: true, message: b.action === 'movement_save' ? 'Saved “Strength”: 2 days. 10 sessions on Joint Chaos through Jan 21.' : b.action === 'movement_end_old' ? 'Ended 2 old repeats (GYM DAY A, GYM DAY B): 52 upcoming events removed. Past ones stay.' : b.action === 'movement_pause' ? 'Paused.' : 'Done.' }; };
      var rt = document.getElementById('root'); if (rt) rt.style.display = 'none'; var d = document.createElement('div'); d.id = 'mv'; d.style.padding = '0 16px'; document.body.appendChild(d);
      ReactDOM.createRoot(d).render(React.createElement(MovementView, { apiUrl: 'u', apiToken: 't' }));
    }, { plans, lite });
    await page.waitForTimeout(250);
    const cards = await page.$$eval('#mv .mv-plan', ns => ns.map(n => n.innerText.replace(/\s+/g, ' ')));
    check(name + ': each plan with who, its days, the next session (or paused) and its repeat line', cards.length === 2 && /Strength/.test(cards.join()) && /Next: Tue, Dec 22 · Gym Day A, 6:30 PM · 55 min/.test(cards.join()) && /Repeats Tue 6:30 PM, Thu 6:30 PM · no end date/.test(cards.join()) && !/Evening walks[^,]*Repeats/.test(cards.join()) && /Evening walks Both/.test(cards.join()) && /Paused/.test(cards.join()), J(cards));
    check(name + ': the days a plan runs are marked', J(await page.$$eval('#mv .mv-plan[data-plan="p1"] .mv-daychip.on', ns => ns.map(n => n.textContent))) === J(['Tue', 'Thu']));
    if (lite) {
      check('lite: Ahmed’s plan is view only (🔒, no Edit or Pause), and comes after hers', /🔒 view only/.test(await page.$eval('#mv .mv-plan[data-plan="p1"]', n => n.innerText)) && !(await page.$('#mv .mv-plan[data-plan="p1"] .mv-open')) && (await page.$$eval('#mv .mv-plan', ns => ns.map(n => n.dataset.plan)))[0] === 'p2');
      check('lite: no calendar import', !(await page.$('#mv .mv-import')));
      await page.click('#mv .mv-new'); await page.waitForTimeout(60);
      check('lite: a new plan is for her or both of them, not Ahmed alone', J(await page.$$eval('#mv .mv-who', ns => ns.map(n => n.textContent))) === J(['Victoria', 'Both']) && /Victoria/.test(await page.$eval('#mv .mv-who.on', n => n.textContent)));
      await page.fill('#mv .mv-name', 'Morning yoga'); await page.click('#mv .mv-type >> text=Yoga'); await page.selectOption('#mv .mv-day', 'Mon'); await page.fill('#mv .mv-time', '07:00');
      await page.click('#mv .mv-save'); await page.waitForTimeout(100);
      const saved = (await page.evaluate(() => window.__posts)).pop();
      check('lite: saving sends her plan', saved.action === 'movement_save' && saved.plan.name === 'Morning yoga' && saved.plan.type === 'Yoga' && saved.plan.who === 'Victoria' && saved.plan.sessions[0].day === 'Mon' && saved.plan.sessions[0].time === '07:00', J(saved));
    } else {
      await page.click('#mv .mv-plan[data-plan="p1"] .mv-pause'); await page.waitForTimeout(80);
      check('full: Pause sends it and says so', J((await page.evaluate(() => window.__posts)).pop()) === J({ action: 'movement_pause', id: 'p1', paused: true }) && /Paused\./.test(await page.$eval('#mv .mv-msg', n => n.innerText)));
      check('full: the calendar import is offered', !!(await page.$('#mv .mv-import')));
      await page.click('#mv .mv-import', { timeout: 2000 }).catch(() => {}); await page.waitForTimeout(120);
      check('full: import opens a plan with the calendar’s days and workout text', J(await page.$$eval('#mv .mv-day', ns => ns.map(n => n.value))) === J(['Tue', 'Thu']) && J(await page.$$eval('#mv .mv-title', ns => ns.map(n => n.value))) === J(['GYM DAY A', 'GYM DAY B']) && /Found 2 repeating workouts/.test(await page.$eval('#mv .mv-msg', n => n.innerText)));
      check('full: the exercises show as a list', J(await page.$$eval('#mv .mv-day-card[data-day="Tue"] .mv-preview li', ns => ns.map(n => n.textContent))) === J(['Goblet squat 3 × 10', 'Plank 3 × 40 s']));
      { const note = await page.$eval('#mv .mv-note', n => n.innerText); check('full: it says how it will look (an Ahmed plan: on his calendar; days at the same time share one event)', /On Ahmed’s calendar as ✦ 🏋️ Ahmed: /.test(note) && /days at the same time share one repeating event/.test(note), note); }
      await page.click('#mv .mv-add-day'); await page.waitForTimeout(40);
      check('full: + Add a day picks a free day', J(await page.$$eval('#mv .mv-day', ns => ns.map(n => n.value))) === J(['Tue', 'Thu', 'Mon']));
      await page.click('#mv .mv-day-card[data-day="Mon"] .mv-remove-day'); await page.waitForTimeout(40);
      check('full: days off: keep them on the calendar is chosen to start', await page.$eval('#mv .mv-off-keep input', n => n.checked) && !(await page.$eval('#mv .mv-off-remove input', n => n.checked)));
      await page.click('#mv .mv-off-remove input'); await page.waitForTimeout(40);
      await page.click('#mv .mv-skip'); await page.waitForTimeout(40);
      check('full: …the choice goes away when days off aren’t quieted', !(await page.$('#mv .mv-offmode')));
      await page.click('#mv .mv-skip'); await page.waitForTimeout(40);
      await page.click('#mv .mv-save'); await page.waitForTimeout(120);
      const saved = (await page.evaluate(() => window.__posts)).pop();
      check('full: saving sends the plan with its sessions', saved.action === 'movement_save' && saved.plan.name === 'Strength' && saved.plan.who === 'Ahmed' && J(saved.plan.sessions.map(s => s.day)) === J(['Tue', 'Thu']) && saved.plan.skip === true && saved.plan.offMode === 'remove', J(saved));
      check('full: …then offers to end the old repeats, with what was saved', /Saved “Strength”/.test(await page.$eval('#mv .mv-msg', n => n.innerText)) && /End the 2 old repeating events from today on/.test(await page.$eval('#mv .mv-endold', n => n.innerText).catch(() => '')));
      await page.click('#mv .mv-end-old'); await page.waitForTimeout(100);
      check('full: ending them sends the series and says so', J((await page.evaluate(() => window.__posts)).pop()) === J({ action: 'movement_end_old', series: [{ seriesId: 's1', calId: 'own', title: 'GYM DAY A' }, { seriesId: 's2', calId: 'own', title: 'GYM DAY B' }] })
        && /Ended 2 old repeats/.test(await page.$eval('#mv .mv-msg', n => n.innerText)) && !(await page.$('#mv .mv-endold')));
      await page.click('#mv .mv-new'); await page.waitForTimeout(60);
      check('full: a new plan can be for Ahmed, Victoria or Both', J(await page.$$eval('#mv .mv-who', ns => ns.map(n => n.textContent))) === J(['Ahmed', 'Victoria', 'Both']));
    }
    check(name + ': no page errors', errs.length === 0, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
