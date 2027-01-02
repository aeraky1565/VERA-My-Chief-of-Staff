// Career › Employer profiles (Employers.js): the pay schedule (weekly, every 2 weeks, twice a month,
// monthly), weekend and bank-holiday moves, the calendar plan, the active job's fields being the
// CONFIG rows, Pay Day events on the work calendar (none without one), switching jobs (now and on a
// later start), policy links from Resources tags, and the wiring (routes, nightly, Family Planning,
// Career, the Resources picker). Every company, calendar and value here is invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const EMP = read('Employers.js'), PTS = read('PTOStrategy.js'), WEB = read('WebApp.js'), NR = read('NightlyRunner.js'),
  FP = read('FamilyPlanning.js'), CAR = read('Career.js'), NB = read('Neighborhood.js'), APP = read('docs/app.js');

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
function extractFn(src, name) {
  const start = src.indexOf('function ' + name + '(');
  if (start === -1) throw new Error('not found: ' + name);
  let depth = 0;
  for (let j = src.indexOf('{', start); j < src.length; j++) { if (src[j] === '{') depth++; else if (src[j] === '}' && --depth === 0) return src.slice(start, j + 1); }
  throw new Error('unbalanced: ' + name);
}
const PTS_DATES = 'var _ptsAddMemo_ = {}, _ptsDowMemo_ = {};\n' + ['ptsAdd_', 'ptsDow_', 'ptsDays_', 'ptsIsIso_', 'ptsYmd_', 'ptsNthDow_'].map(n => extractFn(PTS, n)).join('\n');

const TODAY = '2027-01-02';
let STORE, STATE, CALS, CFG, NOTES, RES, nextEv;
const HEAD = ['ID', 'Person', 'Kind', 'Company', 'Title', 'Started', 'Ended', 'Pay Schedule', 'Pay Day 1', 'Pay Day 2', 'Pay From', 'Weekend Rule', 'Work Calendar', 'Account', 'Office Address', 'Office Days', 'Saved Settings', 'Payday Events', 'Notes', 'Updated'];
function fakeCal(name) {
  const evs = {};
  return { name, evs, getName: () => name,
    createAllDayEvent: (title, day, opts) => { const id = 'ev' + (++nextEv); evs[id] = { title, day: day.toISOString().slice(0, 10), desc: (opts || {}).description || '', deleted: false, reminders: true }; return { getId: () => id, removeAllReminders: () => { evs[id].reminders = false; } }; },
    getEventById: id => evs[id] && !evs[id].deleted ? { deleteEvent: () => { evs[id].deleted = true; } } : null,
    live: () => Object.values(evs).filter(e => !e.deleted) };
}
function reset(cals) {
  STORE = { Employers: [HEAD.slice()], Config: [['Setting', 'Value', 'Note'], ['pto_calendar_name', 'Northwind Calendar', ''], ['pto_vacation_days', '20', ''], ['pto_personal_hours', '48', ''],
    ['pto_personal_resets', 'TRUE', ''], ['victoria_pto_calendar_name', 'Bluebird Calendar', ''], ['victoria_pto_vacation_days', '22', ''], ['victoria_pto_personal_hours', '817.07', ''], ['victoria_pto_personal_resets', 'FALSE', '']] };
  STATE = { WORKDAYS: { WD_USUAL: 'tue,wed,thu', WD_GOAL: '3' } }; NOTES = []; nextEv = 0;
  CALS = {}; (cals || ['Northwind Calendar']).forEach(n => { CALS[n] = fakeCal(n); });
  RES = [{ id: 'RES-1', name: 'Leave policy', category: 'HR & Benefits', appliesTo: 'Ahmed', url: 'https://example.com/leave', tags: 'Parental Leave, emp:EMP01, kind:leave' },
    { id: 'RES-2', name: 'County trash', category: 'Other', appliesTo: 'Both', url: 'https://example.com/t', tags: 'Housing' }];
}
function cfgObj() { const o = {}; STORE.Config.slice(1).forEach(r => { o[r[0]] = r[1]; }); return o; }
function fakeSheet(name) {
  const grid = STORE[name];
  const range = (r, c, nr, nc) => ({
    getValues: () => Array.from({ length: nr || 1 }, (_, i) => Array.from({ length: nc || 1 }, (_, j) => ((grid[r - 1 + i] || [])[c - 1 + j]) ?? '')),
    setValues: v => { v.forEach((row, i) => row.forEach((x, j) => { while (grid.length < r + i) grid.push([]); grid[r - 1 + i][c - 1 + j] = x; })); },
    setValue: x => { while (grid.length < r) grid.push([]); grid[r - 1][c - 1] = x; } });
  return { getLastRow: () => grid.length, getRange: (r, c, nr, nc) => range(r, c, nr, nc), appendRow: row => { grid.push(row.slice()); }, deleteRow: r => { grid.splice(r - 1, 1); } };
}
function ctx() {
  const c = vm.createContext({ console, JSON, Math, Date, Object, String, Number, Array, RegExp, isNaN,
    Logger: { log() {} }, Session: { getScriptTimeZone: () => 'America/New_York' },
    Utilities: { formatDate: d => d.toISOString().slice(0, 10) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    CalendarApp: { getCalendarsByName: n => CALS[n] ? [CALS[n]] : [], getAllCalendars: () => Object.values(CALS) },
    TABS: { CONFIG: 'Config' } });
  vm.runInContext(PTS_DATES + '\n' + EMP + `
    function getSpreadsheet() { return { getSheetByName: n => STORE_FN(n) }; }
    function ensureSheet(ss, name, headers) { if (!STORE_HAS(name)) STORE_INIT(name, headers); return STORE_FN(name); }
    function tiSchema_(sh) { return sh; }
    function tiRows_(sheet, width) { return sheet.getLastRow() < 2 ? [] : sheet.getRange(2, 1, sheet.getLastRow() - 1, width).getValues(); }
    function tiLocked_(fn) { return fn(); }
    function getConfigValues() { return CFG_FN(); }
    function setConfigRow_(key, value, note) { return SET_CFG(key, value, note); }
    function veraStateSet_(b, patch) { STATE_SET(b, patch); }
    function wdState_() { return STATE_GET('WORKDAYS'); }
    function wdGoal_() { return parseInt(STATE_GET('WORKDAYS').WD_GOAL, 10); }
    function veraNextSeqId_(prefix, ids, width) { var max = 0; ids.forEach(function(s) { var n = parseInt(String(s).slice(prefix.length), 10); if (n > max) max = n; }); var x = String(max + 1); while (x.length < width) x = '0' + x; return prefix + x; }
    function veraCreateEvent_(feature, o) { if (feature !== 'paydays') throw new Error('wrong feature ' + feature); var ev = o.cal.createAllDayEvent(o.title, o.day, { description: o.description }); return { event: ev, id: ev.getId() }; }
    function webGetResources_() { return { ok: true, resources: RES_FN() }; }
    empToday_ = function() { return TODAY_FN(); };
  `, c);
  c.STORE_FN = n => STORE[n] ? fakeSheet(n) : null; c.STORE_HAS = n => !!STORE[n]; c.STORE_INIT = (n, h) => { STORE[n] = [h.slice()]; };
  c.CFG_FN = cfgObj; c.RES_FN = () => RES; c.TODAY_FN = () => c.__today || TODAY;
  c.SET_CFG = (k, v, note) => { const row = STORE.Config.find(r => r[0] === k); if (row) row[1] = v; else STORE.Config.push([k, v, note]); return true; };
  c.STATE_SET = (b, p) => { STATE[b] = Object.assign({}, STATE[b] || {}, p); }; c.STATE_GET = b => STATE[b] || {};
  return c;
}
const run = (c, expr, vars) => { Object.assign(c, vars || {}); return vm.runInContext(expr, c); };

// ---------------------------------------------------------------- the schedule
console.log('\nBank holidays (Federal Reserve rules)');
{
  reset(); const c = ctx(); const h = run(c, 'empBankHolidays_(2027)');
  check('New Year’s Day (a Friday) is one', !!h['2027-01-01']);
  check('July 4 on a Sunday is observed Monday the 5th', !!h['2027-07-05'] && !h['2027-07-04']);
  check('Christmas on a Saturday: no weekday holiday (banks open Friday)', !h['2027-12-24'] && !h['2027-12-25'], J(Object.keys(h)));
  check('MLK Day, Thanksgiving and Columbus Day are in', !!h['2027-01-18'] && !!h['2027-11-25'] && !!h['2027-10-11']);
}

console.log('\nTwice a month on the 6th and 20th (Victoria’s kind of schedule)');
{
  reset(); const c = ctx();
  const S = { schedule: 'semimonthly', pay1: '6', pay2: '20', rule: 'before' };
  const d = run(c, 'empPaydays_(S, "2027-01-01", "2027-12-31")', { S });
  check('24 paydays in 2027', d.length === 24, d.length);
  check('starts Wed Jan 6, Wed Jan 20', d[0] === '2027-01-06' && d[1] === '2027-01-20', d.slice(0, 2));
  check('Sat Feb 6 moves to Fri Feb 5, Sat Feb 20 to Fri Feb 19', d.includes('2027-02-05') && d.includes('2027-02-19') && !d.includes('2027-02-06'));
  const after = run(c, 'empPaydays_(S2, "2027-02-01", "2027-02-28")', { S2: Object.assign({}, S, { rule: 'after' }) });
  check('“after” moves Sat Feb 6 to Mon Feb 8', after[0] === '2027-02-08', J(after));
  const none = run(c, 'empPaydays_(S3, "2027-02-01", "2027-02-28")', { S3: Object.assign({}, S, { rule: 'none' }) });
  check('“leave it” keeps Sat Feb 6', none[0] === '2027-02-06', J(none));
  check('in words: “6th and 20th”', run(c, 'empSchedText_(S)') === '6th and 20th');
}

console.log('\nEvery 2 weeks, counted from one real payday');
{
  reset(); const c = ctx();
  const S = { schedule: 'biweekly', payFrom: '2027-01-15', rule: 'before' };
  const d = run(c, 'empPaydays_(S, "2026-12-28", "2027-02-28")', { S });
  check('counts back before the anchor too: Fri Jan 1 is a holiday → Thu Dec 31', d[0] === '2026-12-31', J(d));
  check('then Jan 15, Jan 29, Feb 12, Feb 26', J(d.slice(1)) === J(['2027-01-15', '2027-01-29', '2027-02-12', '2027-02-26']), J(d));
  check('26 in a year', run(c, 'empPaydays_(S, "2027-01-02", "2028-01-01")').length === 26);
  check('in words: “Every other Friday”', run(c, 'empSchedText_(S)') === 'Every other Friday');
  check('no anchor → a plain problem', /real payday/.test(run(c, 'empSchedProblem_({ schedule: "biweekly", payFrom: "" })')));
}

console.log('\nWeekly and monthly');
{
  reset(); const c = ctx();
  check('weekly on Friday: 5 in Jan 2027 minus none moved', J(run(c, 'empPaydays_({ schedule: "weekly", pay1: "fri", rule: "before" }, "2027-01-01", "2027-01-31")')) === J(['2026-12-31', '2027-01-08', '2027-01-15', '2027-01-22', '2027-01-29'].filter(x => x >= '2027-01-01')) , J(run(c, 'empPaydays_({ schedule: "weekly", pay1: "fri", rule: "before" }, "2027-01-01", "2027-01-31")')));
  check('monthly on the last business day: Jan 2027 → Fri Jan 29', J(run(c, 'empPaydays_({ schedule: "monthly", pay1: "last business day", rule: "before" }, "2027-01-01", "2027-01-31")')) === J(['2027-01-29']));
  check('monthly on the 31st in February lands on the last day (then moves off the weekend)', J(run(c, 'empPaydays_({ schedule: "monthly", pay1: "31", rule: "before" }, "2027-02-01", "2027-02-28")')) === J(['2027-02-26']));
  check('“last” means the month’s last day (not read as a number)', J(run(c, 'empPaydays_({ schedule: "semimonthly", pay1: "15", pay2: "last", rule: "before" }, "2027-04-01", "2027-04-30")')) === J(['2027-04-15', '2027-04-30']));
  check('twice a month with the same date twice is refused', /different dates/.test(run(c, 'empSchedProblem_({ schedule: "semimonthly", pay1: "15", pay2: "15th" })')));
}

// ---------------------------------------------------------------- pure: plans and CONFIG
console.log('\nThe calendar plan');
{
  reset(); const c = ctx();
  const stored = { cal: 'A', ev: { '2026-12-31': 'old', '2027-01-15': 'x1', '2027-01-29': 'x2' } };
  const p = run(c, 'empSyncPlan_(st, "A", ["2027-01-15", "2027-02-12"], "2027-01-02")', { st: stored });
  check('keeps what still matches, and past ones so they aren’t made twice', J(p.keep) === J({ '2026-12-31': 'old', '2027-01-15': 'x1' }), J(p.keep));
  check('drops a date no longer wanted', p.drop.length === 1 && p.drop[0].id === 'x2');
  check('adds the new one', J(p.add) === J(['2027-02-12']));
  check('never touches a past payday', !p.drop.some(x => x.id === 'old'));
  const q = run(c, 'empSyncPlan_(st, "B", ["2027-01-15"], "2027-01-02")', { st: stored });
  check('a different calendar: every future event on the old one goes, new ones are added', q.drop.length === 2 && J(q.add) === J(['2027-01-15']));
  const none = run(c, 'empSyncPlan_(st, "", [], "2027-01-02")', { st: stored });
  check('no calendar: the future ones go, nothing is added', none.drop.length === 2 && none.add.length === 0);
}
console.log('\nThe active job’s fields are the CONFIG rows');
{
  reset(); const c = ctx(); const cfg = cfgObj();
  const ch = run(c, 'empCfgChanges_("Ahmed", { vacation: "20", personal: "40", resets: true, calendar: "Northwind Calendar" }, CFG)', { CFG: cfg });
  check('only what changed is written (personal hours)', J(ch) === J([{ field: 'personal', key: 'pto_personal_hours', value: '40' }]), J(ch));
  const v = run(c, 'empCfgView_("Victoria", CFG, null)', { CFG: cfg });
  check('Victoria’s view reads her rows (banked hours, no reset)', v.personal === '817.07' && v.resets === false && v.calendar === 'Bluebird Calendar', J(v));
  check('a field with no CONFIG row for that person is not written (Victoria’s office)', !('office' in run(c, 'empWantVals_("Victoria", { office: "1 Main St", vacation: "22" })')));
  check('Ahmed’s office days a week go with his fields', run(c, 'empWantVals_("Ahmed", { officeDays: "3" })').officeDays === '3');
}
console.log('\nWhich job is active');
{
  reset(); const c = ctx();
  const L = [{ id: 'A', person: 'Ahmed', kind: 'Employer', started: '2020-01-01', ended: '2027-03-31' }, { id: 'B', person: 'Ahmed', kind: 'Employer', started: '2027-04-01', ended: '' },
    { id: 'S', person: 'Ahmed', kind: 'Side hustle', started: '2026-06-01', ended: '' }];
  check('before the new start: the old job', run(c, 'empActive_(L, "Ahmed", "2027-01-02").id', { L }) === 'A');
  check('from the new start: the new one', run(c, 'empActive_(L, "Ahmed", "2027-04-01").id') === 'B');
  check('a side hustle is never the active employer', run(c, 'empActive_([L[2]], "Ahmed", "2027-01-02")') === null);
  check('links come from Resources tags, with their kind', J(run(c, 'empLinksFor_(R, "EMP01").map(function(l){return l.id+":"+l.kind;})', { R: RES })) === J(['RES-1:leave']));
}

// ---------------------------------------------------------------- saving
console.log('\nSaving Ahmed’s profile');
{
  reset(); const c = ctx();
  const r = run(c, 'webEmployerSave_(B)', { B: { person: 'Ahmed', kind: 'Employer', company: 'Northwind Labs', title: 'Senior Manager', started: '2024-03-04',
    schedule: 'biweekly', payFrom: '2027-01-15', rule: 'before', calendar: 'Northwind Calendar', vacation: '20', personal: '40', resets: true, officeDays: '4' } });
  check('saved', r.ok, J(r));
  check('CONFIG got only the changed row, with its note', cfgObj().pto_personal_hours === '40' && cfgObj().pto_vacation_days === '20', J(STORE.Config));
  check('the office-days goal moved to 4 (the usual week kept)', STATE.WORKDAYS.WD_GOAL === '4' && STATE.WORKDAYS.WD_USUAL === 'tue,wed,thu', J(STATE));
  const live = CALS['Northwind Calendar'].live();
  check('26 Pay Day events on the work calendar, 12 months ahead', live.length === 26, live.length);
  check('titled “Pay Day · Northwind Labs” (Pay Day is what PTO skips)', live.every(e => /Pay Day · Northwind Labs/.test(e.title)), live[0] && live[0].title);
  check('the message names the CONFIG rows and the events', /CONFIG updated: personal hours \(pto_personal_hours\), office days a week/.test(r.saved) && /26 Pay Day events on Northwind Calendar/.test(r.saved), r.saved);
  const again = run(c, 'webEmployerSave_({ id: "EMP01", person: "Ahmed", company: "Northwind Labs" })');
  check('saving again adds nothing twice', CALS['Northwind Calendar'].live().length === 26 && /No CONFIG changes/.test(again.saved), again.saved + " live=" + CALS["Northwind Calendar"].live().length + " rows=" + J(STORE.Employers.map(r=>r[0])));
  const list = run(c, 'webEmployers_()');
  const a = list.employers[0];
  check('the list shows it active, with CONFIG’s values and its link', a.status === 'active' && a.values.personal === '40' && a.links.length === 1 && a.links[0].kind === 'leave', J(a));
  check('…and the next paydays', a.nextPaydays[0] === '2027-01-15', J(a.nextPaydays));
}
console.log('\nVictoria: no calendar → no events');
{
  reset(['Northwind Calendar']); const c = ctx();
  const r = run(c, 'webEmployerSave_(B)', { B: { person: 'Victoria', kind: 'Employer', company: 'Bluebird Health', schedule: 'semimonthly', pay1: '6', pay2: '20', calendar: '', accrual: '6, 20' } });
  check('saved', r.ok, J(r));
  check('her calendar row was cleared in CONFIG (none yet) and her accrual days added', cfgObj().victoria_pto_calendar_name === '' && cfgObj().victoria_pto_accrual_days === '6, 20', J(cfgObj()));
  check('no events anywhere', Object.values(CALS).every(k => k.live().length === 0));
  check('the message says none go on a calendar until you pick hers', /none on a calendar until you pick hers/.test(r.saved), r.saved);
  const r2 = run(c, 'webEmployerSave_({ id: "EMP01", person: "Victoria", company: "Bluebird Health", calendar: "Bluebird Calendar" })');
  check('a calendar VERA can’t find: saved, said plainly, flagged amber', r2.ok && r2.bad && /can’t find the calendar “Bluebird Calendar”/.test(r2.saved), r2.saved);
  const v = run(c, 'webEmployers_()').employers[0];
  check('the list marks it not found', v.calendarStatus === 'not-found', v.calendarStatus);
}
console.log('\nSwitching jobs');
{
  reset(['Northwind Calendar', 'Contoso Calendar']); const c = ctx();
  run(c, 'webEmployerSave_(B)', { B: { person: 'Ahmed', company: 'Northwind Labs', started: '2024-03-04', schedule: 'biweekly', payFrom: '2027-01-15', calendar: 'Northwind Calendar' } });
  const nope = run(c, 'webEmployerSave_({ person: "Ahmed", company: "Contoso" })');
  check('a new job needs its start date', !nope.ok && /start date/.test(nope.error), J(nope));
  // A later start: the old job ends the day before; the new values wait.
  const r = run(c, 'webEmployerSave_(B2)', { B2: { person: 'Ahmed', company: 'Contoso', started: '2027-04-05', schedule: 'semimonthly', pay1: '15', pay2: 'last', calendar: 'Contoso Calendar', vacation: '25' } });
  check('saved, the old one ends Apr 4', r.ok && /Northwind Labs ends Sun Apr 4 and moves to Past/.test(r.saved), J(r));
  check('CONFIG is untouched until the start', cfgObj().pto_vacation_days === '20' && cfgObj().pto_calendar_name === 'Northwind Calendar');
  check('…and the message says when', /settings go into CONFIG on Mon Apr 5/.test(r.saved), r.saved);
  const nw = CALS['Northwind Calendar'].live().map(e => e.day);
  check('the old job’s Pay Days after Apr 4 are gone', nw.length && nw.every(d => d <= '2027-04-04'), J(nw));
  const ct = CALS['Contoso Calendar'].live().map(e => e.day).sort();
  check('the new job’s start on or after its first day', ct.length && ct[0] >= '2027-04-05', ct[0]);
  // The start date comes: the nightly run applies the pending values and the old job keeps a copy.
  c.__today = '2027-04-05';
  run(c, 'empNightly_()');
  check('on Apr 5 CONFIG follows the new job', cfgObj().pto_vacation_days === '25' && cfgObj().pto_calendar_name === 'Contoso Calendar', J(cfgObj()));
  const L = run(c, 'webEmployers_()').employers;
  const old = L.find(e => e.company === 'Northwind Labs'), nu = L.find(e => e.company === 'Contoso');
  check('the old job is Past and kept a copy of its settings', old.status === 'past' && old.values.vacation === '20' && old.values.calendar === 'Northwind Calendar', J(old.values));
  check('the new one is active and no longer pending', nu.status === 'active' && !nu.pending, J(nu));
}
console.log('\nThe event itself, and history from the first paycheck');
{
  reset(['Verizon-like Calendar']); const c = ctx();
  const r = run(c, 'webEmployerSave_(B)', { B: { person: 'Ahmed', company: 'Northwind Labs', started: '2022-10-24', schedule: 'biweekly', payFrom: '2022-11-11', rule: 'none', calendar: 'Verizon-like Calendar' } });
  const cal = CALS['Verizon-like Calendar'];
  let days = cal.live().map(e => e.day).sort();
  check('the first night adds 60: every upcoming one, then the newest history', days.length === 60 && days.includes('2027-12-31') && days.includes('2027-01-15') && days[0] > '2022-11-11', days.length + ' ' + days[0]);
  check('…and says the earlier ones follow', /75 earlier ones go on over the next nights/.test(r.saved), r.saved);
  run(c, 'empNightly_()'); run(c, 'empNightly_()');
  days = cal.live().map(e => e.day).sort();
  check('the next nights finish it: every payday from Fri Nov 11, 2022, none twice', days.length === 135 && days[0] === '2022-11-11' && new Set(days).size === days.length, days.length + ' ' + days[0]);
  check('nothing before the first paycheck (no Oct 28, 2022)', !days.includes('2022-10-28'));
  check('always the Friday, holidays included (Jan 1, 2027 stays)', days.includes('2027-01-01') && days.includes('2022-11-11'));
  const ev = d => cal.live().find(e => e.day === d);
  check('Jan 15, 2027: 1 of 2 in January, 1 of 26 in 2027', /^Paycheck 1 of 2 in January\nPaycheck 1 of 26 in 2027\nEvery other Friday · always on the day\nFrom Career › Employer profiles\.$/.test(ev('2027-01-15').desc), J(ev('2027-01-15').desc));
  check('Jan 1, 2027 counts toward the year before: 3 of 3 in December, 27 of 27 in 2026', /^Paycheck 3 of 3 in December\nPaycheck 27 of 27 in 2026/.test(ev('2027-01-01').desc), J(ev('2027-01-01').desc));
  check('the first paycheck: 1 of 2 in November, 1 of 4 in 2022', /^Paycheck 1 of 2 in November\nPaycheck 1 of 4 in 2022/.test(ev('2022-11-11').desc), J(ev('2022-11-11').desc));
  check('a quiet marker: no notification on any of them', cal.live().every(e => e.reminders === false));
  check('the title names the company', ev('2027-01-15').title === '💵 Pay Day · Northwind Labs');
}
check('Pay Days default to Blueberry', /\{ k: 'paydays', l: 'Pay days \(Employer profiles\)', d: '9' \}/.test(NB));

console.log('\nSide hustles and removing');
{
  reset(); const c = ctx();
  const r = run(c, 'webEmployerSave_({ person: "Ahmed", kind: "Side hustle", company: "Weekend photo shoots", schedule: "weekly", pay1: "fri", account: "a separate account" })');
  check('a side hustle saves with no pay schedule and no events', r.ok && CALS['Northwind Calendar'].live().length === 0 && !/CONFIG/.test(r.saved), r.saved);
  const v = run(c, 'webEmployers_()').employers[0];
  check('it lists as a side hustle with its account', v.status === 'side' && v.account === 'a separate account' && v.schedule === '', J(v));
  run(c, 'webEmployerSave_({ person: "Ahmed", company: "Northwind Labs", started: "2024-03-04", schedule: "biweekly", payFrom: "2027-01-15", calendar: "Northwind Calendar" })');
  const del = run(c, 'webEmployerDelete_({ id: "EMP02" })');
  check('removing a job removes its upcoming Pay Days and says CONFIG is unchanged', del.ok && CALS['Northwind Calendar'].live().length === 0 && /CONFIG is unchanged/.test(del.saved), del.saved);
  check('a bad profile is refused in plain words', /company’s name/.test(run(c, 'webEmployerSave_({ person: "Ahmed" })').error));
}

// ---------------------------------------------------------------- the ladder
console.log('\nA new job on the ladder');
{
  const c = vm.createContext({ console, JSON, Object, String, Number, Array });
  vm.runInContext(['carSwitchLadder_', 'carIsOldInside_', 'carSwitchSaid_'].map(n => extractFn(CAR, n)).join('\n'), c);
  const L = [{ id: 'R1', title: 'Analyst', status: 'reached', track: 'fpa', company: 'Contoso', moveType: 'internal' },
    { id: 'R2', title: 'Senior Manager', status: 'current', track: 'fpa', company: 'Northwind', moveType: 'internal', end: '' },
    { id: 'R3', title: 'Director FP&A', status: 'next', track: 'fpa', company: 'Northwind', moveType: 'internal' },
    { id: 'R4', title: 'VP FP&A', status: 'future', track: 'fpa', company: 'Northwind', moveType: 'internal' },
    { id: 'R5', title: 'Director, Programs', status: 'future', track: 'pmo', company: '', moveType: 'internal' },
    { id: 'R6', title: 'CFO', status: 'future', track: 'fpa', company: '', moveType: 'external' },
    { id: 'R7', title: 'Director, Elsewhere', status: 'next', track: 'fpa', company: 'Fabrikam', moveType: 'internal' },
    { id: 'R8', title: 'Associate Director', status: 'next', track: 'fpa', company: '', moveType: 'either' }];
  c.L = L; c.P = { title: 'Director of Planning', company: 'Fabrikam', startYm: '2027-04', endYm: '2027-04', oldCompany: 'Northwind', choices: { R4: 'target', R5: 'delete' } };
  const r = vm.runInContext('carSwitchLadder_(L, P)', c), by = id => r.rungs.find(x => x.id === id);
  check('the current rung becomes reached, ended the day before', by('R2').status === 'reached' && by('R2').end === '2027-04');
  check('an inside rung left alone is closed (kept)', by('R3').status === 'closed');
  check('“keep as a target elsewhere” makes it outside with no company, still future', by('R4').moveType === 'external' && by('R4').company === '' && by('R4').status === 'future');
  check('“delete” removes an inside rung with no company', !by('R5') && J(r.del) === J(['R5']));
  check('a rung with no company (either) is the current employer’s: closed, and it keeps whose it was', by('R8').status === 'closed' && by('R8').company === 'Northwind', J(by('R8')));
  check('outside rungs and another company’s rungs are untouched', by('R6').status === 'future' && by('R7').status === 'next' && by('R1').status === 'reached');
  check('the new job is the current rung at its company, on the old track', J(r.add) === J({ title: 'Director of Planning', company: 'Fabrikam', track: 'fpa', status: 'current', moveType: 'internal', start: '2027-04' }));
  check('the words say what changed', vm.runInContext('carSwitchSaid_({ reached: "Senior Manager", closed: 1, targets: 1, deleted: 1 }, "Director of Planning", "Fabrikam")', c) === 'Ladder updated: Senior Manager reached; Director of Planning at Fabrikam is your current rung; 1 closed; 1 kept as a target elsewhere; 1 deleted.');
}
console.log('\nWhen the switch is written');
{
  const calls = [];
  const c = vm.createContext({ console, JSON, Object, String, Number, Array, calls });
  vm.runInContext(PTS_DATES + '\n' + extractFn(CAR, 'webCareerLadderSwitch_') + `
    function empToday_() { return '2027-01-02'; } function empNice_(d) { return 'Mon Apr 5'; }
    function empSetPendingLadder_(id, plan) { calls.push(['pending', id, plan.startYm, plan.endYm]); return true; }
    function carApplyLadderSwitch_(plan) { calls.push(['now', plan.title, plan.endYm]); return { reached: 'Senior Manager', closed: 2, targets: 0, deleted: 0 }; }
    function carSwitchSaid_(o, t, co) { return 'Ladder updated: ' + t + ' at ' + co + '.'; }`, c);
  const later = vm.runInContext('webCareerLadderSwitch_({ title: "Director of Planning", company: "Fabrikam", start: "2027-04-05", oldCompany: "Northwind", employerId: "EMP02" })', c);
  check('a later start waits on the new job’s profile', later.ok && J(calls[0]) === J(['pending', 'EMP02', '2027-04', '2027-04']) && /switches to Director of Planning at Fabrikam on Mon Apr 5/.test(later.saved), J(calls) + later.saved);
  const now = vm.runInContext('webCareerLadderSwitch_({ title: "Director of Planning", company: "Fabrikam", start: "2027-01-02", oldCompany: "Northwind", employerId: "EMP02" })', c);
  check('a start today is written now, the old job ended the day before', now.ok && J(calls[1]) === J(['now', 'Director of Planning', '2027-01']) && /^Ladder updated/.test(now.saved), J(calls));
  check('no title: a plain refusal', /title and company/.test(vm.runInContext('webCareerLadderSwitch_({ company: "Fabrikam" })', c).error));
}
console.log('\nThe reminder flag and the start date');
{
  reset(['Northwind Calendar']); const c = ctx();
  const A = { id: 'EMP02', company: 'Fabrikam', started: '2027-04-05' };
  const f = run(c, 'empLadderFlags_(A, { company: "Northwind" }, "2027-04-05")', { A });
  check('a flag when the ladder still shows the old company', J(Object.keys(f)) === J(['LADDER|EMP02']) && /Update your ladder for Fabrikam/.test(f['LADDER|EMP02'].flag) && /still shows you at Northwind/.test(f['LADDER|EMP02'].reason), J(f));
  check('none once it matches (case aside), or with no company on the rung', J(run(c, 'empLadderFlags_(A, { company: "fabrikam" }, "2027-04-05")')) === '{}' && J(run(c, 'empLadderFlags_(A, { company: "" }, "2027-04-05")')) === '{}');
  // A pending ladder switch is written the day the new job starts.
  const applied = [];
  c.carApplyLadderSwitch_ = p => { applied.push(p.title); return {}; };
  run(c, 'webEmployerSave_(B)', { B: { person: 'Ahmed', company: 'Northwind Labs', started: '2024-03-04' } });
  run(c, 'webEmployerSave_(B2)', { B2: { person: 'Ahmed', company: 'Fabrikam', title: 'Director of Planning', started: '2027-04-05' } });
  check('the switch can wait on the new job', run(c, 'empSetPendingLadder_("EMP02", { title: "Director of Planning" })') === true);
  run(c, 'empNightly_()');
  check('…not before the start date', applied.length === 0);
  c.__today = '2027-04-05'; run(c, 'empNightly_()');
  check('…and is written on it', J(applied) === J(['Director of Planning']), J(applied));
}

// ---------------------------------------------------------------- wiring
console.log('\nWiring');
check('GET employers is routed', /case 'employers':\s+return jsonOut_\(webEmployers_\(\)\)/.test(WEB));
check('saving and removing are owner only', /case 'employer_save':\s+return jsonOut_\(peopleOwnerOnly_\(\) \|\| webEmployerSave_\(body\)\)/.test(WEB) && /case 'employer_delete':\s+return jsonOut_\(peopleOwnerOnly_\(\) \|\| webEmployerDelete_\(body\)\)/.test(WEB));
check('the nightly run keeps the Pay Days topped up', /S\('empNightly_', 3, function\(\) \{ empNightly_\(\); \}\)/.test(NR));
check('Pay Day events have their own color setting', /k: 'paydays'/.test(NB));
check('Family Planning falls back to the active employer’s Leave link', /empLeaveLinkId_\(p\)/.test(extractFn(FP, 'fpReadSettings_')) && /String\(out\['policyDoc_' \+ p\] \|\| ''\)\.trim\(\)/.test(extractFn(FP, 'fpReadSettings_')));
check('the job agent’s excluded company follows the active employer', /var company = String\(activeEmployer \|\| ''\)\.trim\(\) \|\| \(cur && cur\.company\)/.test(extractFn(CAR, 'carAgentSettingsCells_')) && /empActiveCompany_\('Ahmed'\)/.test(extractFn(CAR, 'webCareerSyncAgent_')));
check('closed is a rung status, ranked after future', /var CAR_RUNG_STATUSES_\s*= \['reached', 'current', 'next', 'future', 'closed'\]/.test(CAR) && /closed: 4 \}/.test(CAR));
check('the career data says who the active employer is', /employer: typeof empActiveCompany_ === 'function' \? empActiveCompany_\('Ahmed'\) : ''/.test(extractFn(CAR, 'webGetCareer_')));
check('the ladder switch is owner only', /case 'career_ladder_switch':\s+return jsonOut_\(peopleOwnerOnly_\(\) \|\| webCareerLadderSwitch_\(body\)\)/.test(WEB));
check('the ladder flag is a known automatic kind', /prefix: 'LADDER\|'/.test(read('FlagsTasks.js')));
check('the map: the company on You, Show past, closed rungs faded, Before', /coName\?' · '\+coName:''/.test(APP) && /var coName=data\.employer\|\|\(cur&&cur\.company\)\|\|'';/.test(APP) && /className:'btn car-map-past'/.test(APP) && /opacity:s\.closed\?0\.38:undefined/.test(APP) && /'BEFORE · REACHED'/.test(APP) && /carMapStations\(ladder,market,osMap\.stations,past\)/.test(APP));
check('the switch names the employer', /\['ladder','Ladder · '\+\(data\.employer\|\|'this company'\)\]/.test(APP));
check('the Ladder list folds closed rungs into Earlier', /var reached=ladder\.filter\(function\(r\)\{return r\.status==='reached'\|\|r\.status==='closed';\}\);/.test(APP));
check('closed stations only with Show past', (() => { const cc = vm.createContext({}); vm.runInContext('var CAR_MAP_COL={fpa:"#f00"};function carLevelOfTitle(){return "";}' + extractFn(APP, 'carMapStations'), cc);
  cc.LAD = [{ id: 'a', track: 'fpa', title: 'Director', status: 'next' }, { id: 'b', track: 'fpa', title: 'VP', status: 'closed', company: 'Northwind' }];
  const off = vm.runInContext('carMapStations(LAD,[],[],false)', cc), on = vm.runInContext('carMapStations(LAD,[],[],true)', cc);
  return off.length === 1 && on.length === 2 && on[1].closed === true && /\(closed · Northwind\)/.test(on[1].title); })());
check('Career has an Employers sub-tab', /\{id:'employers',label:'🏢 Employers'\}/.test(APP) && /sub==='employers'&&carH\(CarEmployers,/.test(APP));
check('Resources groups links by employer and offers the picker', /empResOf\(r,emps\)/.test(APP) && /res-emp/.test(APP) && /empTagsWith\(form\.tags,form\.emp,form\.kind\)/.test(APP));
{
  const c = vm.createContext({}); vm.runInContext(['empTagsClean', 'empTagVal', 'empTagsWith'].map(n => extractFn(APP, n)).join('\n'), c);
  check('the picker writes emp:/kind: tags and keeps your own', vm.runInContext('empTagsWith("Benefits, emp:OLD, kind:x", "EMP01", "leave")', c) === 'Benefits, emp:EMP01, kind:leave');
  check('…and clears them when the employer is taken off', vm.runInContext('empTagsWith("Benefits, emp:EMP01, kind:leave", "", "leave")', c) === 'Benefits');
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
