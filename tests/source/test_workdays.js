// Office or home days (WorkDays.js, Dec 30): the usual week, PTO / holiday / trip days by themselves,
// the Verizon calendar events (titles, colours, the office location), confirming, Did you go?, the
// 7:30 Slack question with the drive time, Away, and the wiring. Every name, date and place is invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const PTS_DATES_ = (() => { const P = require('fs').readFileSync(require('path').join(process.env.VERA_ROOT || require('path').join(__dirname, '..', '..'), 'PTOStrategy.js'), 'utf8'); const f = n => { const s = P.indexOf('function ' + n + '('); return P.slice(s, P.indexOf('\n', s)); }; return 'var _ptsAddMemo_ = {}, _ptsDowMemo_ = {};\n' + f('ptsAdd_') + '\n' + f('ptsDays_'); })();   // the shared date helpers (PTOStrategy.js)
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const WD = read('WorkDays.js'), NB = read('Neighborhood.js'), TI = read('TripIdeas.js'), WEB = read('WebApp.js'), SL = read('Slack.js'), NO = read('Notify.js'), NR = read('NightlyRunner.js'), FE = read('Features.js'), ST = read('Settings.js'), CODE = read('Code.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
function fnSrc(src, name) { const a = src.indexOf('function ' + name + '('); if (a === -1) return 'function ' + name + '(){ throw new Error("missing ' + name + '"); }'; let d = 0, j = src.indexOf('{', src.indexOf(')', a)); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); }
const pad = n => String(n).padStart(2, '0');
const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());

// ---- a world: the Work Days tab, a Verizon calendar, PTO, trips, Away, Slack ----
let NOW = new Date(2027, 0, 6, 7, 31);   // Wed Jan 6, 2027, 7:31
const TAB = [], EVENTS = {}, SENT = [], STATE = {};
let seq = 0, CTX = { holidays: { '2027-01-18': 'MLK Day' }, pto: [['2027-01-14', '2027-01-14']], trips: [] }, AWAY = false, DRIVE = 34;
const sheet = { getLastRow: () => TAB.length, appendRow: r => TAB.push(r.map(v => typeof v === 'string' && v[0] === "'" ? v.slice(1) : v)),
  getRange: (r, c, nr, nc) => ({ getValues: () => Array.from({ length: nr || 1 }, (_, i) => Array.from({ length: nc || 1 }, (_, j) => ((TAB[r - 1 + i] || [])[c - 1 + j]) ?? '')),
    setValues: v => v.forEach((row, i) => { TAB[r - 1 + i] = TAB[r - 1 + i] || []; row.forEach((x, j) => { TAB[r - 1 + i][c - 1 + j] = typeof x === 'string' && x[0] === "'" ? x.slice(1) : x; }); }) }) };
function mkEv(id, title, start, end, opts) {
  const e = { id, title, start, end, loc: opts.location || '', desc: opts.description || '', color: '' };
  return Object.assign(e, { getId: () => e.id, getTitle: () => e.title, setTitle: t => { e.title = t; }, getColor: () => e.color, setColor: c => { e.color = String(c); },
    getLocation: () => e.loc, setLocation: l => { e.loc = l; }, getDescription: () => e.desc, setDescription: d => { e.desc = d; }, deleteEvent: () => { delete EVENTS[e.id]; } });
}
const CAL = { getName: () => 'Verizon Calendar', getEventById: id => EVENTS[id] || null, createEvent: (t, s, e, o) => { const id = 'ev' + (++seq); EVENTS[id] = mkEv(id, t, s, e, o || {}); return EVENTS[id]; } };
let CFG = { calendar_name: 'Verizon Calendar', office_address: '1 Example Way, Ashburn, VA', home_address: '2 Sample St' };
const c = {
  Object, String, Number, Math, JSON, Date, Array, RegExp, isNaN, parseInt,
  Utilities: { formatDate: (d, tz, p) => p === 'yyyy-MM-dd' ? iso(d) : p === 'EEE MMM d' ? d.toDateString().slice(0, 10) : p === 'yyyyMMddHH' ? iso(d).replace(/-/g, '') + pad(d.getHours()) : iso(d) },
  Session: { getScriptTimeZone: () => 'UTC' }, Logger: { log() {} }, CacheService: { getScriptCache: () => ({ get: () => null, put() {} }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  getSpreadsheet: () => ({}), ensureSheet: () => sheet, getConfigValues: () => CFG,
  getCalendarByName_: n => n === 'Verizon Calendar' ? CAL : null,
  veraStateGet_: () => Object.assign({}, STATE), veraStateSet_: (b, p) => { if (b !== 'WORKDAYS') throw new Error('bundle'); Object.assign(STATE, p); },
  ptsPerson_: () => ({ holidays: CTX.holidays, booked: CTX.pto }), readPTOConfig_: () => ({}),
  getUpcomingTravel_: () => CTX.trips.map(t => ({ label: t.label, startDate: t.start, endDate: t.end, tripKey: t.key })),
  tripPeopleIndex_: () => key => { const t = CTX.trips.find(x => x.key === key) || {}; return { kind: t.kind || '', travellers: t.travellers || ['Ahmed'], workers: t.kind ? ['Ahmed'] : [] }; },
  wtWorkingDays_: (a, b, hol, pto) => { const out = []; for (let d = a; d <= b; d = vm.runInContext('ptsAdd_', c)(d, 1)) { const w = vm.runInContext('wdDow_', c)(d); if (w && w < 6 && !hol[d] && !pto.some(r => d >= r[0] && d <= r[1])) out.push(d); } return out; },
  awayStatus_: () => ({ on: AWAY }), getTravelLegsApiKey_: () => 'k', adFetch_: () => ({ minutes: DRIVE }),
  sendNudge_: (key, subj, msg, notif, due, blocks) => SENT.push({ key, msg, notif, blocks }),
};
vm.createContext(c);
vm.runInContext(['tiSchema_', 'tiRows_', 'tiNow_', 'tiLocked_'].map(n => fnSrc(TI, n)).join('\n'), c);
vm.runInContext(NB.slice(NB.indexOf('var VERA_MARK_'), NB.indexOf('/** GET event_colors')), c);
vm.runInContext(PTS_DATES_, c);
vm.runInContext(WD, c);
c.Date = class extends Date { constructor(...a) { if (!a.length) super(NOW.getTime()); else super(...a); } static now() { return NOW.getTime(); } };
const run = (e, v) => { Object.assign(c, v || {}); return vm.runInContext(e, c); };
const evOn = d => Object.values(EVENTS).filter(e => iso(e.start) === d);

console.log('\nthe days by themselves');
check('the usual week: Tue, Wed, Thu in the office', J(Object.keys(run('wdUsualSet_("")'))) === J(['tue', 'wed', 'thu']));
const A = (d, ctx) => run('wdAuto_(D, X)', { D: d, X: ctx }) || {};
check('a holiday and a PTO day are Off', A('2027-01-18', CTX).kind === 'off' && A('2027-01-18', CTX).source === 'holiday' && A('2027-01-14', CTX).source === 'pto');
const trips = [{ start: '2027-01-25', end: '2027-01-29', kind: 'remote', place: 'Lisbon', works: ['2027-01-26', '2027-01-27'] }, { start: '2027-02-02', end: '2027-02-03', kind: 'business', place: 'Basking Ridge', works: ['2027-02-02', '2027-02-03'] }];
check('a Working Trip day you work is remote, with the place', A('2027-01-26', { trips }).kind === 'remote' && A('2027-01-26', { trips }).place === 'Lisbon');
check('…a travel day on it is Off', A('2027-01-25', { trips }).kind === 'off');
check('a Business Trip day counts as office, with the place', A('2027-02-02', { trips }).kind === 'office' && A('2027-02-02', { trips }).source === 'business');
check('an ordinary day is nothing by itself', run('wdAuto_(D, X)', { D: '2027-01-12', X: { trips } }) === null);
let P = run('wdPlanDays_({}, "2027-01-04", "2027-01-10", wdUsualSet_(""), X)', { X: CTX });
check('weekdays only, Mon/Fri home and Tue–Thu office', J(P.map(x => x.date.slice(8) + x.plan)) === J(['04home', '05office', '06office', '07office', '08home']));
P = run('wdPlanDays_(R, "2027-01-11", "2027-01-15", wdUsualSet_(""), X)', { R: { '2027-01-12': { plan: 'home', source: 'you' }, '2027-01-14': { plan: 'office', source: 'you' } }, X: CTX });
check('your own change is kept; a PTO day wins over it and is filled in, locked', P[1].plan === 'home' && P[1].source === 'you' && P[3].plan === 'off' && P[3].confirmed === 'auto');
P = run('wdPlanDays_(R, "2027-01-11", "2027-01-15", wdUsualSet_(""), {})', { R: { '2027-01-14': { plan: 'off', actual: 'off', confirmed: 'auto', source: 'pto' } } });
check('PTO taken back: the day goes back to the usual week, unconfirmed', P[3].plan === 'office' && P[3].source === 'usual' && !P[3].actual && !P[3].confirmed, J(P[3]));

console.log('\nthe calendar events');
const E = x => run('wdEventFor_(X, C)', { X: x, C: CFG });
let e = E({ plan: 'office', source: 'usual' });
check('planned office: “🏢 Office (planned)”, Graphite, at the office', e.title === '🏢 Office (planned)' && e.color === '8' && e.location === CFG.office_address);
e = E({ plan: 'office', actual: 'office', confirmed: 'yes' });
check('confirmed office: “🏢 Office”, Blueberry', e.title === '🏢 Office' && e.color === '9');
check('home: “🏠 WFH (planned)” Graphite, then “🏠 WFH” Lavender, no location', E({ plan: 'home' }).title === '🏠 WFH (planned)' && E({ plan: 'home' }).color === '8' && E({ plan: 'home', actual: 'home', confirmed: 'yes' }).color === '1' && !E({ plan: 'home' }).location);
check('Working Trip day: “💻 Remote · Lisbon”, Peacock', E({ plan: 'remote', actual: 'remote', confirmed: 'auto', place: 'Lisbon' }).title === '💻 Remote · Lisbon' && E({ plan: 'remote', actual: 'remote', confirmed: 'auto', place: 'Lisbon' }).color === '7');
check('Business Trip: “🏢 Office · Basking Ridge (business trip)”, Blueberry, at the place', E({ plan: 'office', actual: 'office', confirmed: 'auto', source: 'business', place: 'Basking Ridge' }).title === '🏢 Office · Basking Ridge (business trip)' && E({ plan: 'office', actual: 'office', confirmed: 'auto', source: 'business', place: 'Basking Ridge' }).location === 'Basking Ridge');
check('an Off day has no event', E({ plan: 'off', actual: 'off', confirmed: 'auto' }) === null);
check('a day nobody answered keeps its plan after 3 days, marked kept', run('wdKeepOld_({date:"2027-01-01",plan:"home"}, "2027-01-06")').confirmed === 'kept' && !run('wdKeepOld_({date:"2027-01-05",plan:"home"}, "2027-01-06")').actual);
check('the week count: done, planned, goal met', J(run('wdWeekCount_(L, 3)', { L: [{ plan: 'office', actual: 'office', confirmed: 'yes' }, { plan: 'office' }, { plan: 'office' }, { plan: 'home' }] })) === J({ done: 1, planned: 2, goal: 3, met: true }));

console.log('\nsyncing the calendar (nightly)');
let r = run('wdSync_()');
const jan12 = evOn('2027-01-12')[0] || {};
check('the next weeks go on the Verizon calendar, 9–5, with VERA’s mark', r.ok && r.synced > 15 && jan12 && jan12.title === '✦ 🏢 Office (planned)' && jan12.start.getHours() === 9 && jan12.end.getHours() === 17 && jan12.color === '8', J(r));
check('nothing before 2027 (the old series covers it)', !Object.values(EVENTS).some(x => iso(x.start) < '2027-01-01'));
check('PTO and holidays get no event', !evOn('2027-01-14').length && !evOn('2027-01-18').length);
const before = Object.keys(EVENTS).length;
check('a second run changes nothing', run('wdSync_()').synced === 0 && Object.keys(EVENTS).length === before);
CTX.trips = [{ key: 'T1', label: '✈️ Lisbon', start: '2027-01-25', end: '2027-01-27', kind: 'remote' }, { key: 'T2', label: 'Beach week', start: '2027-02-01', end: '2027-02-02', kind: '' }];
run('wdSync_()');
check('a Working Trip added later: its weekdays turn “💻 Remote · Lisbon” in Peacock', (evOn('2027-01-26')[0] || {}).title === '✦ 💻 Remote · Lisbon' && (evOn('2027-01-26')[0] || {}).color === '7' && (evOn('2027-01-25')[0] || {}).title === '✦ 💻 Remote · Lisbon');
check('…a vacation trip’s days lose their events (Off)', !evOn('2027-02-01').length && !evOn('2027-02-02').length);

console.log('\nconfirming and changing');
r = run('webWorkDaySet_({ date: "2027-01-06", kind: "home" })');
check('today: confirmed as home, the event becomes “🏠 WFH” in Lavender, and it says so', r.ok && (evOn('2027-01-06')[0] || {}).title === '✦ 🏠 WFH' && (evOn('2027-01-06')[0] || {}).color === '1' && /Saved: 🏠 WFH today/.test(r.saved), r.saved);
r = run('webWorkDaySet_({ date: "2027-01-13", kind: "home" })');
check('a future day: planned (still Graphite, still “(planned)”)', r.ok && (evOn('2027-01-13')[0] || {}).title === '✦ 🏠 WFH (planned)' && /^Planned:/.test(r.saved));
r = run('webWorkDaySet_({ date: "2027-01-15", kind: "off" })');
check('Off removes the event', r.ok && !evOn('2027-01-15').length);
check('a PTO day, a weekend or a day before 2027 is refused', !run('webWorkDaySet_({ date: "2027-01-14", kind: "office" })').ok && !run('webWorkDaySet_({ date: "2027-01-09", kind: "office" })').ok && !run('webWorkDaySet_({ date: "2026-12-30", kind: "office" })').ok);
r = run('webWorkDays_()');
check('the page: today answered, Mon and Tue waiting in Did you go?, this week counted', r.ok && r.today.actual === 'home' && r.ask === true && J(r.pending.map(x => x.date)) === J(['2027-01-04', '2027-01-05']) && r.weeks.some(w => w.start === '2027-01-04') && r.goal === 3);
NOW = new Date(2027, 0, 8, 12, 0);
r = run('webWorkDays_()');
check('Did you go?: yesterday’s unanswered office day, with the plan', r.pending.some(x => x.date === '2027-01-07' && x.plan === 'office'), J(r.pending));
r = run('webWorkDaysConfirm_({ dates: ["2027-01-07"] })');
check('…confirming as planned turns its event “🏢 Office” in Blueberry', r.ok && (evOn('2027-01-07')[0] || {}).title === '✦ 🏢 Office' && (evOn('2027-01-07')[0] || {}).color === '9' && /Confirmed 1 day/.test(r.saved));
{
  const reads = { tab: 0, ctx: 0 }, oRead = c.wdRead_, oCtx = c.wdContext_, oSync = c.wdSyncEvent_;
  c.wdRead_ = function() { reads.tab++; return oRead.apply(this, arguments); };
  c.wdContext_ = function() { reads.ctx++; return oCtx.apply(this, arguments); };
  c.wdSyncEvent_ = function(cal, x, cfg) { if (x.date === '2027-01-05') throw new Error('Calendar is busy'); return oSync.apply(this, arguments); };
  const rc = run('webWorkDaysConfirm_({ dates: ["2027-01-04", "2027-01-05"] })');
  check('“All as planned” reads the tab and PTO/trips once for all the days', reads.tab === 1 && reads.ctx === 1, J(reads));
  check('…a day that fails is named, with why, and the rest still save', rc.ok && /^Confirmed 1 day as planned\. Not saved: \S+ Jan 0?5 \(Calendar is busy\)\.$/.test(rc.saved), J(rc));
  c.wdSyncEvent_ = function() { throw new Error('Calendar is busy'); };
  const rz = run('webWorkDaysConfirm_({ dates: ["2027-01-05"] })');
  check('…and when none save it says so, not “Confirmed 0 days”', rz.ok === false && /^Not saved: /.test(rz.error) && !/Confirmed 0/.test(rz.saved || ''), J(rz));
  c.wdRead_ = oRead; c.wdContext_ = oCtx; c.wdSyncEvent_ = oSync;
}
AWAY = true;
check('away: no Home box and no Did you go?', (r = run('webWorkDays_()')).away === true && r.ask === false && !r.pending.length);
AWAY = false;
r = run('webWorkUsualSet_({ days: ["mon","tue","wed"], goal: 2 })');
check('a new usual week re-plans the planned days ahead', r.ok && STATE.WD_USUAL === 'mon,tue,wed' && (evOn('2027-01-11')[0] || {}).title === '✦ 🏢 Office (planned)' && /goal 2 a week/.test(r.saved), r.saved);
run('webWorkUsualSet_({ days: ["tue","wed","thu"], goal: 3 })');

console.log('\nthe 7:30 question');
NOW = new Date(2027, 0, 12, 7, 15); SENT.length = 0;
run('wdTick_(new Date())');
check('not before 7:30', !SENT.length);
NOW = new Date(2027, 0, 12, 7, 31); run('wdTick_(new Date())');
check('at 7:30 on an office day: the question, with the live drive time, and two buttons', SENT.length === 1 && SENT[0].notif === 'office_day' && SENT[0].msg === '🏢 Office today, as planned? · drive 34 min right now (traffic)' && J(SENT[0].blocks[1].elements.map(b => b.action_id)) === J(['workday_office', 'workday_home']), J(SENT[0] && SENT[0].msg));
run('wdTick_(new Date())');
check('once a day', SENT.length === 1);
NOW = new Date(2027, 0, 11, 7, 45); STATE.WD_SENT = ''; SENT.length = 0; run('wdTick_(new Date())');
check('a home day: no drive time', SENT.length === 1 && SENT[0].msg === '🏠 Home today, as planned?');
NOW = new Date(2027, 0, 13, 7, 45); STATE.WD_SENT = ''; SENT.length = 0; AWAY = true; run('wdTick_(new Date())');
check('away: no question', !SENT.length);
AWAY = false; CFG.office_address = ''; STATE.WD_SENT = ''; run('wdTick_(new Date())');
check('no office address: the question without the drive time', SENT.length === 1 && !/drive/.test(SENT[0].msg));
CFG.office_address = '1 Example Way, Ashburn, VA';
NOW = new Date(2027, 0, 14, 7, 45); STATE.WD_SENT = ''; SENT.length = 0; run('wdTick_(new Date())');
check('a PTO day: no question', !SENT.length);
// PTO added this morning, after the nightly run: the row still says office, the calendar says PTO.
NOW = new Date(2027, 0, 13, 7, 45); STATE.WD_SENT = ''; SENT.length = 0; CTX.pto.push(['2027-01-13', '2027-01-13']); run('wdTick_(new Date())');
check('PTO added this morning: no question, the day turns Off and its event goes', !SENT.length && (run('wdRead_().rows')['2027-01-13'] || {}).plan === 'off' && !evOn('2027-01-13').length, J(SENT[0] && SENT[0].msg));
CTX.pto.pop();
NOW = new Date(2027, 0, 12, 8, 0);
check('the Slack tap confirms the day', /^✓ Saved: 🏢 Office today/.test(run('wdTap_("office", "2027-01-12")')) && (evOn('2027-01-12')[0] || {}).color === '9');

console.log('\nwired in');
check('routes', ["case 'work_days':", "case 'work_day_set':", "case 'work_days_confirm':", "case 'work_usual_set':"].every(x => WEB.indexOf(x) !== -1));
check('…the three saves are yours only (the owner check first)', ['webWorkDaySet_', 'webWorkDaysConfirm_', 'webWorkUsualSet_'].every(f => WEB.indexOf('return jsonOut_(peopleOwnerOnly_() || ' + f + '(body));') !== -1));
check('the Slack buttons', /actionId === 'workday_office' \|\| actionId === 'workday_home'/.test(SL) && /wdTap_\(actionId === 'workday_office' \? 'office' : 'home', value\)/.test(SL));
check('the 15-minute tick asks (after the reminders switch)', /if \(String\(cfg\['reminders_enabled'\][^\n]*\n\s*var now = new Date\(\);\n\s*try \{ if \(typeof wdTick_ === 'function'\) wdTick_\(now\); \}/.test(NO));
check('the nightly sync', /S\('wdSync_', 3, function\(\) \{ wdSync_\(\); \}\)/.test(NR) && /'wdSync_', 'importCardCredits_'/.test(FE));
check('its notification (held while away) and its state', /key: 'office_day',[^\n]*whileAway: 'hold'/.test(CODE) && /WORKDAYS:\s+\['WD_USUAL', 'WD_GOAL', 'WD_SENT'\]/.test(ST));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
