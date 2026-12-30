// Days off together (DaysOff.js, Dec 30): both people's stretches off in the next 6 months on one list:
// booked vs planned, joined across weekends and holidays, "Both of you" when they overlap, the note about
// the other one, the 💡 hint, and the route. Every date and holiday is invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const PS = read('PTOStrategy.js'), DO = read('DaysOff.js'), WEB = read('WebApp.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
function fnSrc(src, name) { const a = src.indexOf('function ' + name + '('); if (a === -1) return 'function ' + name + '(){ throw new Error("missing ' + name + '"); }'; let d = 0, j = src.indexOf('{', src.indexOf(')', a)); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); }
let PEOPLE = {}, SAVED = {};
const c = { Object, String, Number, Math, JSON, Date, Array, RegExp, isNaN, parseInt,
  Utilities: { formatDate: () => '2027-01-04' }, Session: { getScriptTimeZone: () => 'UTC' }, Logger: { log() {} },
  ptsPerson_: (p, y) => { const x = PEOPLE[p.id] || {}; return { booked: (x.booked || []).filter(r => r[0].slice(0, 4) === String(y)), holidays: Object.fromEntries(Object.entries(x.holidays || {}).filter(([d]) => d.slice(0, 4) === String(y))) }; },
  ptsSaved_: () => SAVED };
vm.createContext(c);
vm.runInContext('var _ptsAddMemo_ = {};\nvar PTS_PEOPLE_ = [{ id: "ahmed", name: "Ahmed" }, { id: "victoria", name: "Victoria" }];\n' + ['ptsAdd_', 'ptsDays_'].map(n => fnSrc(PS, n)).join('\n'), c);
vm.runInContext(DO, c);
const run = (e, v) => { Object.assign(c, v || {}); return vm.runInContext(e, c); };

console.log('\none person’s stretches');
let S = run('doStretches_([["2027-06-04","2027-06-04"],["2027-06-07","2027-06-07"]], [], {})');
check('Fri + Mon join across the weekend: one stretch, 2 PTO days', S.length === 1 && S[0].start === '2027-06-04' && S[0].end === '2027-06-07' && S[0].pto === 2 && S[0].status === 'booked', J(S));
S = run('doStretches_([["2027-02-16","2027-02-19"]], [], { "2027-02-15": "Presidents’ Day" })');
check('a stretch widens over the holiday and weekend either side', S.length === 1 && S[0].start === '2027-02-13' && S[0].end === '2027-02-21' && S[0].pto === 4, J(S));
S = run('doStretches_([["2027-05-24","2027-05-24"]], [{ start: "2027-05-22", end: "2027-05-26", days: ["2027-05-24","2027-05-25"] }], {})');
check('a plan break with a day not booked yet is “planned”; its booked day isn’t counted twice', S.length === 1 && S[0].status === 'planned' && S[0].pto === 2, J(S));
S = run('doStretches_([["2027-05-24","2027-05-25"]], [{ start: "2027-05-22", end: "2027-05-26", days: ["2027-05-24","2027-05-25"] }], {})');
check('a plan break that is all booked is just “booked”', S.length === 1 && S[0].status === 'booked' && S[0].pto === 2, J(S));
S = run('doStretches_([["2027-03-02","2027-03-02"],["2027-03-04","2027-03-04"]], [], {})');
check('a workday in between keeps two stretches', S.length === 2, J(S));

console.log('\nboth of you, one list');
const P = () => [
  { id: 'ahmed', name: 'Ahmed', booked: [['2027-01-08', '2027-01-08'], ['2027-04-02', '2027-04-02'], ['2027-04-05', '2027-04-05'], ['2027-09-01', '2027-09-03']],
    planned: [{ start: '2027-05-22', end: '2027-05-26', days: ['2027-05-24', '2027-05-25'] }], holidays: { '2027-02-15': 'Presidents’ Day' } },
  { id: 'victoria', name: 'Victoria', booked: [['2027-02-15', '2027-02-19'], ['2027-04-02', '2027-04-02']], planned: [], holidays: {} }];
let L = run('doTogether_(P, "2027-01-04", "2027-07-06")', { P: P() });
check('in date order, inside the 6 months only', J(L.map(r => r.start)) === J(['2027-01-08', '2027-02-13', '2027-04-02', '2027-05-22']), J(L.map(r => r.start)));
let r = L[0];
check('Ahmed alone: a Friday runs into the weekend: “1 PTO day · 3 days off”, booked, “Victoria is working”', r.who === 'ahmed' && r.days === '1 PTO day · 3 days off' && r.status === 'booked' && r.note === 'Victoria is working' && r.label === 'Fri Jan 8 – Sun Jan 10', J(r));
check('…and the hint names the day she’d take', r.hint === '💡 Victoria could take Fri Jan 8 (1 day) to be off together', r.hint);
r = L[1];
check('Victoria alone across Presidents’ Day: PTO vs days off, and Ahmed is working', r.who === 'victoria' && r.days === '5 PTO days · 9 days off' && r.note === 'Ahmed is working', J(r));
check('…the hint: the 4 days he’d take, and his holiday already off', r.hint === '💡 Ahmed could take Tue Feb 16 – Fri Feb 19 (4 days) to be off together; Presidents’ Day is already off', r.hint);
r = L[2];
check('overlapping stretches become one “Both of you” line with the days together', r.who === 'both' && r.label === 'Fri Apr 2 – Mon Apr 5' && r.note === '✓ both off: 3 days together' && !r.hint, J(r));
r = L[3];
check('a planned break shows as planned, over its PTO days and the weekend before', r.who === 'ahmed' && r.status === 'planned' && r.label === 'Sat May 22 – Tue May 25' && r.days === '2 PTO days · 4 days off', J(r));
L = run('doTogether_(P, "2027-01-04", "2027-07-06")', { P: [P()[0], Object.assign(P()[1], { planned: [{ start: '2027-05-22', end: '2027-05-26', days: ['2027-05-24', '2027-05-25'] }] })] });
check('both planned the same break: “Both of you”, planned, “once it’s booked”', L[3].who === 'both' && L[3].status === 'planned' && /once it’s booked$/.test(L[3].note), J(L[3]));
L = run('doTogether_(P, "2027-01-04", "2027-07-06")', { P: [P()[0], Object.assign(P()[1], { booked: [['2027-01-06', '2027-01-11']] })] });
check('one inside the other’s stretch: “Both of you”', L[0].who === 'both', J(L[0]));
L = run('doTogether_(P, "2027-08-01", "2027-09-30")', { P: [P()[0], Object.assign(P()[1], { booked: [['2027-08-30', '2027-09-10']] })] });
check('the other one is off the whole time anyway: “Both of you” as one line', L.length === 1 && L[0].who === 'both', J(L));
L = run('doTogether_(P, "2027-08-01", "2027-09-30")', { P: [P()[0], Object.assign(P()[1], { booked: [] })] });
check('a 3-day stretch: the hint lists 3 workdays', /could take Wed Sep 1 – Fri Sep 3 \(3 days\)/.test(L[0].hint), L[0].hint);
L = run('doTogether_(P, "2027-08-01", "2027-12-31")', { P: [Object.assign(P()[0], { booked: [['2027-10-04', '2027-10-15']] }), Object.assign(P()[1], { booked: [] })] });
check('more than 5 days to match: no hint', L.length && !L[0].hint, J(L[0]));
L = run('doTogether_(P, "2027-02-01", "2027-02-28")', { P: [{ id: 'ahmed', name: 'Ahmed', booked: [['2027-02-15', '2027-02-15']], planned: [], holidays: {} }, { id: 'victoria', name: 'Victoria', booked: [], planned: [], holidays: { '2027-02-15': 'Presidents’ Day' } }] });
check('the other one is off anyway (their holiday): “✓ … is off then too”, no hint', L.length === 1 && L[0].note === '✓ Victoria is off then too' && !L[0].hint, J(L));
L = run('doTogether_(P, "2027-01-04", "2027-07-06")', { P: [P()[0]] });
check('one person only: no note about the other', L.length === 3 && !L[0].note, J(L[0]));
check('dates only: no notes, no balances, no labels from the calendar', L.every(x => Object.keys(x).every(k => ['start', 'end', 'label', 'who', 'status', 'pto', 'note', 'hint', 'days'].includes(k))), J(Object.keys(L[0])));

console.log('\nthe route');
PEOPLE = { ahmed: { booked: [['2027-01-08', '2027-01-08'], ['2027-08-02', '2027-08-06']], holidays: {} }, victoria: { booked: [['2026-12-21', '2026-12-31']], holidays: {} } };
SAVED = { s1: { status: 'accepted', who: 'joint', year: 2027, start: '2027-03-12', end: '2027-03-15', pto: { ahmed: ['2027-03-12', '2027-03-15'], victoria: ['2027-03-12'] } },
  s2: { status: 'skipped', who: 'ahmed', year: 2027, start: '2027-04-12', end: '2027-04-16', pto: { ahmed: ['2027-04-12'] } } };
let R = run('webPtoDaysOff_()');
check('from today to 6 months ahead', R.ok && R.from === '2027-01-04' && R.to === '2027-07-06', J([R.from, R.to]));
check('a stretch that ended before today is gone; one after 6 months too', R.items.every(x => x.end >= '2027-01-04' && x.start <= '2027-07-06') && !R.items.some(x => x.start === '2027-08-02'), J(R.items.map(x => x.label)));
check('the joint accepted break is on it for both of you, planned; a skipped pick isn’t', R.items.some(x => x.start <= '2027-03-12' && x.end >= '2027-03-15' && x.who === 'both' && x.status === 'planned') && !R.items.some(x => x.start <= '2027-04-12' && x.end >= '2027-04-12'), J(R.items));
check('Ahmed’s booked day is on it', R.items.some(x => x.start === '2027-01-08' && x.who === 'ahmed'), J(R.items));
c.ptsPerson_ = () => { throw new Error('calendar down'); };
try { R = run('webPtoDaysOff_()'); } catch (e) { R = { ok: false, error: e.message }; }
check('a work calendar that can’t be read: still answers (plan breaks only)', R.ok && R.items.some(x => x.status === 'planned'), J(R));
check('wired: GET pto_days_off', /case 'pto_days_off':\s+return jsonOut_\(webPtoDaysOff_\(\)\);/.test(WEB));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
