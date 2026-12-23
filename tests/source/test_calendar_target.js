// Where VERA writes calendar events. Pins:
//  - Ahead › Block time, a service's next-service reminder, a doctor visit (Ahmed's, and Victoria's
//    without her calendar), Chat's create_calendar_event and apply_day_plan, and the flyer "Add to
//    calendar" all go on the shared Joint Chaos calendar, never Ahmed's own (getDefaultCalendar);
//  - every title starts with ✦ (VERA's mark), exactly once, and the description ends "Added by VERA.";
//  - no Joint Chaos calendar: a plain-words error, nothing is quietly put on Ahmed's calendar;
//  - each reply says which calendar it went on (#293);
//  - VERA's "✦ DR: …" visits are still read back as appointments. Invented data.
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const NB = read('Neighborhood.js'), WEB = read('WebApp.js'), AH = read('Ahead.js'), HT = read('HealthTracker.js'), CHAT = read('Chat.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
function fnSrc(src, name) { const a = src.indexOf('function ' + name + '('); if (a === -1) throw new Error('not found: ' + name); let d = 0, j = src.indexOf('{', src.indexOf(')', a)); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); }
const JOINT = 'AE&VV - Our Joint Chaos';

function ctx(opts) {
  opts = opts || {};
  const made = [];
  const events = opts.events || [];
  const mk = name => ({ getName: () => name,
    createEvent: (t, s, e, o) => { made.push({ cal: name, t, s, e, o }); return { getId: () => 'EV' + made.length }; },
    createAllDayEvent: (t, d, o) => { made.push({ cal: name, t, d, o, allDay: true }); return { getId: () => 'EV' + made.length }; },
    getEvents: () => name === JOINT ? events : [] });
  const cals = (opts.cals || ['Ahmed', JOINT, 'Victoria Personal']).map(mk);
  const grid = [['Item', 'Cat', 'Bought', 'Warranty', 'Last', 'Next', 'Interval'], ['HVAC filter', 'HVAC', '', '', '', '', 3]];
  const sheet = { getRange: (r, c) => ({ setValue: v => { grid[r - 1][c - 1] = v; }, getValue: () => grid[r - 1][c - 1] }) };
  const c = { String, Number, Math, JSON, Date, parseInt, isNaN, Object, Array, Logger: { log() {} },
    TABS: { HOME_ITEMS: 'Home Items' }, Session: { getScriptTimeZone: () => 'UTC' },
    Utilities: { formatDate: d => new Date(d).toISOString().slice(0, 10) },
    veraMineCalendars_: () => cals,   // Calendar.js: Mine (the test's calendars are all Ahmed's or joint)
    CalendarApp: { getAllCalendars: () => cals, getDefaultCalendar: () => mk('Ahmed (default)'), getCalendarsByName: n => cals.filter(x => x.getName().toLowerCase() === String(n).toLowerCase()) },
    getSpreadsheet: () => ({ getSheetByName: () => sheet }), hsSyncTask_: () => {},
    getConfigValues: () => ({ victoria_calendars: opts.vicCals == null ? 'Victoria Personal' : opts.vicCals, skip_calendars: '' }),
    made, grid };
  vm.createContext(c);
  vm.runInContext(NB + '\n' + fnSrc(AH, 'ahIso_') + '\n' + fnSrc(AH, 'ahText_') + '\n' + fnSrc(AH, 'webAheadBlock_') + '\n'
    + ['webRecordService_', 'webLogHealthVisit_', 'webFlyerToCalendar_'].map(n => fnSrc(WEB, n)).join('\n') + '\n'
    + HT, c);
  return c;
}
const isVera = t => /^✦ /.test(t) && !/^✦ ✦/.test(t);

console.log('\nThe helpers');
{
  const c = ctx();
  check('the shared calendar is Joint Chaos', c.veraSharedCal_().getName() === JOINT);
  check('✦ goes in front, once', c.veraTitle_('🧭 Call Mom') === '✦ 🧭 Call Mom' && c.veraTitle_('✦ 🧭 Call Mom') === '✦ 🧭 Call Mom');
  check('…and comes off for readers', c.veraUntitle_('✦ DR: Ahmed - Dentist') === 'DR: Ahmed - Dentist' && c.veraUntitle_('DR: Ahmed - Dentist') === 'DR: Ahmed - Dentist');
  check('the description ends "Added by VERA." once', c.veraDesc_('Blocked.') === 'Blocked.\n\nAdded by VERA.' && c.veraDesc_(c.veraDesc_('x')) === 'x\n\nAdded by VERA.' && c.veraDesc_('') === 'Added by VERA.');
  const c2 = ctx({ cals: ['Ahmed'] });
  let err = ''; try { c2.veraSharedCal_(); } catch (e) { err = e.message; }
  check('no Joint Chaos: a plain-words error', /Joint Chaos/.test(err) && /nothing was added/.test(err), err);
}

console.log('\nAhead › Block time');
{
  const c = ctx();
  const r = c.webAheadBlock_({ title: 'Book the plumber', date: '2027-01-12', minutes: 30 });
  check('on Joint Chaos, marked ✦ 🧭', r.ok && c.made.length === 1 && c.made[0].cal === JOINT && c.made[0].t === '✦ 🧭 Book the plumber' && /Added by VERA\.$/.test(c.made[0].o.description), J(c.made));
  check('the reply names the calendar', r.calendar === JOINT && /Added to AE&VV - Our Joint Chaos: ✦ 🧭 Book the plumber/.test(r.message), J(r));
  const c2 = ctx({ cals: ['Ahmed'] });
  const r2 = c2.webAheadBlock_({ title: 'Book the plumber', date: '2027-01-12', minutes: 30 });
  check('no Joint Chaos: it says so, and nothing lands on Ahmed’s calendar', r2.ok === false && /Joint Chaos/.test(r2.error) && c2.made.length === 0, J([r2, c2.made]));
}

console.log('\nService done → next-service reminder');
{
  const c = ctx();
  const r = c.webRecordService_({ parameter: { row: '2' } });
  check('the reminder is on Joint Chaos, marked ✦ 🔧', r.ok && c.made.length === 1 && c.made[0].cal === JOINT && c.made[0].allDay && c.made[0].t === '✦ 🔧 Service: HVAC filter' && /Added by VERA\.$/.test(c.made[0].o.description), J(c.made));
  check('the reply says the service is recorded and where the reminder went', /Service recorded for/.test(r.message) && /Reminder added to AE&VV - Our Joint Chaos: ✦ 🔧 Service: HVAC filter/.test(r.message) && !r.warning, J(r));
  const c2 = ctx({ cals: ['Ahmed'] });
  let r2; try { r2 = c2.webRecordService_({ parameter: { row: '2' } }); } catch (e) { r2 = { threw: e.message }; }
  check('no Joint Chaos: the service is still recorded, the reply warns, nothing on Ahmed’s', r2.ok && c2.grid[1][4] && c2.made.length === 0 && /reminder wasn’t added/.test(r2.warning) && /Joint Chaos/.test(r2.warning), J([r2, c2.made]));
}

console.log('\nDoctor visits');
{
  const c = ctx();
  const r = c.webLogHealthVisit_({ parameter: { person: 'Ahmed', type: 'Dentist', date: '2026-12-01' } });
  check('Ahmed’s goes on Joint Chaos as "✦ DR: Ahmed - Dentist"', r.ok && c.made.length === 1 && c.made[0].cal === JOINT && c.made[0].t === '✦ DR: Ahmed - Dentist', J(c.made));
  check('…and the reply names the calendar', r.calendarName === JOINT && /Added to AE&VV - Our Joint Chaos: ✦ DR: Ahmed - Dentist/.test(r.message), J(r));
  const r2 = c.webLogHealthVisit_({ parameter: { person: 'Victoria', type: 'Eye Exam', date: '2026-12-01' } });
  check('Victoria’s still goes on her own calendar', r2.ok && c.made[1].cal === 'Victoria Personal' && c.made[1].t === '✦ DR: Victoria - Eye Exam', J(c.made));
  const c3 = ctx({ vicCals: '' });
  c3.webLogHealthVisit_({ parameter: { person: 'Victoria', type: 'Eye Exam', date: '2026-12-01' } });
  check('…without her calendar set, Joint Chaos, not Ahmed’s', c3.made[0].cal === JOINT, J(c3.made));
  const c4 = ctx({ cals: ['Ahmed'] });
  let err = ''; try { c4.webLogHealthVisit_({ parameter: { person: 'Ahmed', type: 'Dentist' } }); } catch (e) { err = e.message; }
  check('no Joint Chaos: an error, nothing on Ahmed’s', /Joint Chaos/.test(err) && c4.made.length === 0, err);
}

console.log('\nVERA’s visits are still read back');
{
  const ev = (t, d) => ({ getTitle: () => t, getDescription: () => 'Added by VERA.', getStartTime: () => new Date(d) });
  const c = ctx({ events: [ev('✦ DR: Ahmed - Dentist', '2026-09-01T12:00:00Z'), ev('DR: Victoria - Physical', '2026-08-01T12:00:00Z'), ev('✦ 🧭 Book the plumber', '2026-09-02T19:00:00Z')] });
  const list = c.getHealthAppointments_();
  const keys = list.map(a => a.person + '|' + a.type).sort();
  check('"✦ DR: Ahmed - Dentist" counts as Ahmed’s dentist visit, and other ✦ events don’t', J(keys) === J(['Ahmed|Dentist', 'Victoria|Physical']), J(keys));
}

console.log('\nFlyer → Add to calendar');
{
  const c = ctx();
  const r = c.webFlyerToCalendar_({ parameter: { title: 'Block party', date: '2027-05-01', time: '14:00' } });
  check('on Joint Chaos, marked ✦, and the reply names it', r.ok && c.made[0].cal === JOINT && c.made[0].t === '✦ Block party' && /Added to AE&VV - Our Joint Chaos/.test(r.message), J([r, c.made]));
  const c2 = ctx({ cals: ['Ahmed'] });
  const r2 = c2.webFlyerToCalendar_({ parameter: { title: 'Block party', date: '2027-05-01' } });
  check('no Joint Chaos: an error, nothing on Ahmed’s', r2.ok === false && /Joint Chaos/.test(r2.error) && c2.made.length === 0, J([r2, c2.made]));
}

console.log('\nChat');
{
  const blk = (start, end) => { const a = CHAT.indexOf(start); const b = CHAT.indexOf(end, a + 1); return a === -1 || b === -1 ? '' : CHAT.slice(a, b); };
  const ev = blk("else if (type === 'create_calendar_event')", "// ---- Tasks (extended)");
  const dp = blk("else if (type === 'apply_day_plan')", "executed.push(dpMsg);");
  check('create_calendar_event goes on Joint Chaos through the one writer (marked, colored)', (ev.match(/veraCreateEvent_\('chat', \{ title: evTitle, /g) || []).length === 2 && !/getDefaultCalendar|getCalendarsByName|\.createEvent\(|\.createAllDayEvent\(/.test(ev), ev.slice(0, 200));
  check('…and its note says where it went', /added to ' \+ evMade\.calendarName/.test(ev));
  check('apply_day_plan uses Joint Chaos and marks each block', /veraSharedCal_\(\)/.test(dp) && /veraCreateEvent_\('chat', \{ title: '📌 '[^\n]*cal: dpCal \}\)/.test(dp) && !/getDefaultCalendar|getCalendarsByName/.test(dp) && /blocks added to ' \+ dpCal\.getName\(\)/.test(dp), dp.slice(0, 200));
}

console.log('\nNothing else writes to Ahmed’s own calendar');
{
  const writes = [];
  fs.readdirSync(ROOT).filter(f => f.endsWith('.js')).forEach(f => { read(f).split('\n').forEach((l, i) => { if (/getDefaultCalendar\(\)\s*\.\s*create/.test(l) || /\|\|\s*CalendarApp\.getDefaultCalendar\(\)/.test(l) || /:\s*CalendarApp\.getDefaultCalendar\(\)/.test(l)) writes.push(f + ':' + (i + 1)); }); });
  check('no create on getDefaultCalendar(), and no "|| default" fallback', writes.length === 0, J(writes));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
