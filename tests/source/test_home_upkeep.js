// A home's upkeep (HomeUpkeep.js, #274): a chore with a Home is that home's job, counted from the day it
// was last done at any pace; a different pace in some months; only in some months; one linked Task per
// job (ticking it logs the job and makes the next; ✓ Done ticks it); the calendar reset and the flags
// leave home jobs alone; starter lists by renting / owning; the one-time tidy (adopt hand-made Tasks,
// merge duplicates, fix stray spaces, the landlord's jobs on a rental); routes and the nightly step.
// Every name and date is invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const HU = read('HomeUpkeep.js'), HM = read('Homes.js'), HF = read('HomeFront.js'), CH = read('Chores.js'), TI = read('TripIdeas.js'), WEB = read('WebApp.js'), NR = read('NightlyRunner.js'), CODE = read('Co' + 'de.js');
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
const TASKH = ['ID', 'Task', 'Added Date', 'Due Date', 'Status', 'Recurring', 'Notes', 'Flagged', 'Completed'];
const CHH = ['ID', 'Chore', 'Cadence', 'Sort', 'Checked', 'Checked At', 'Added Date', 'Last Done', 'Due By'];
const HMH = ['ID', 'Name', 'Nickname', 'Kind', 'How', 'Address', 'Since', 'Until', 'Victoria', 'Weather', 'Notes', 'Updated', 'Neighborhood'];
let TODAY = '2026-12-13';
const STORE = {};
function reset() {
  STORE.Homes = [HMH, ['H1', 'Maple Flat', '', 'main', 'Renting', '4 Maple Ct', '2026-04-01', '', 'Yes', 'No', '', '', ''], ['H2', 'Lake Cabin', '', 'second', 'Own', '9 Lake Rd', '', '', 'No', 'No', '', '', ''], ['H0', 'Old Place', '', 'past', 'Renting', '1 Old St', '', '', 'No', 'No', '', '', '']];
  STORE.Chores = [CHH,
    ['c1', 'Vacuum all rooms', 'Weekly', '', true, '', '2026-01-01', '', ''],
    ['c2', 'Change Air Filters', 'Monthly', '', false, '', '2026-01-01', '', ''],
    ['c3', 'Replace HVAC filter', 'Quarterly', '', false, '', '2026-12-10', '', ''],
    ['c4', 'Test smoke & CO detectors', 'Seasonal', '', false, '', '2026-01-01', '', ''],
    ['c5', 'Test smoke & CO alarms', 'Semiannually', '', false, '', '2026-12-10', '', ''],
    ['c6', 'Fertilize Plants', 'Annually ', '', false, '', '2026-01-01', '', ''],
    ['c7', 'Clean the gutters', 'Seasonal', '', false, '', '2026-12-10', '', '2027-11-30'],
    ['c8', 'Furnace check before heating season', 'Seasonal', '', false, '', '2026-12-10', '', '2027-10-01'],
    ['c9', 'Clean Air Purifiers', 'Bimonthly', '', false, '', '2026-01-01', '', '']];
  STORE.Tasks = [TASKH,
    ['T1', 'Water Plants', '2026-12-03', '2026-12-15', 'Open', 'Weekly', '', '', ''],
    ['T0', 'Water Plants', '2026-11-18', '2026-12-01', 'Done', 'Weekly', '', '', '2026-12-03'],
    ['T2', 'Change Air Filter', '2026-11-15', '2026-12-15', 'Open', 'Every 2 Months', '', '', ''],
    ['T3', 'Empty Humidifier', '2026-12-03', '2026-12-22', 'Open', 'Bi-Weekly', '', '', ''],
    ['T4', 'Empty Humidifier', '2026-11-24', '2026-12-08', 'Done', 'Bi-Weekly', '', '', '2026-12-03'],
    ['T5', 'Take Out Trash', '2026-11-30', '2026-12-13', 'Open', 'Every Sunday', 'VERA home trash:H1|Sun', '', ''],
    ['T6', 'Call the dentist', '2026-12-01', '2026-12-20', 'Open', '', '', '', ''],
    ['T7', 'Call grandma', '2026-12-01', '2026-12-20', 'Open', 'Weekly', '', '', '']];
}
reset();
function fakeSheet(name) {
  const grid = () => STORE[name];
  const cell = (r, c) => { const row = grid()[r - 1] || []; const v = row[c - 1]; return v == null ? '' : v; };
  return { getName: () => name, getLastRow: () => grid().length, getLastColumn: () => Math.max(...grid().map(r => r.length)), getMaxColumns: () => 40,
    insertColumnsAfter() {},
    getDataRange: () => ({ getValues: () => { const w = Math.max(...grid().map(r => r.length)); return grid().map(r => Array.from({ length: w }, (_, j) => r[j] == null ? '' : r[j])); } }),
    getRange: (r, c, nr, nc) => { const rng = {
      getValues: () => Array.from({ length: nr || 1 }, (_, i) => Array.from({ length: nc || 1 }, (_, j) => cell(r + i, c + j))),
      getValue: () => cell(r, c),
      setValues: v => { v.forEach((row, i) => row.forEach((x, j) => { while (grid().length < r + i) grid().push([]); grid()[r - 1 + i][c - 1 + j] = x; })); return rng; },
      setValue: x => { while (grid().length < r) grid().push([]); grid()[r - 1][c - 1] = x; return rng; },
      setNumberFormat() { return rng; }, setFontWeight() { return rng; }, setBackground() { return rng; }, setFontColor() { return rng; } }; return rng; },
    appendRow: row => { grid().push(row.slice()); }, deleteRow: r => { grid().splice(r - 1, 1); }, setFrozenRows() {} };
}
const ss = { getSheetByName: n => STORE[n] ? fakeSheet(n) : null, insertSheet: n => { STORE[n] = []; return fakeSheet(n); } };
const S = {
  getSpreadsheet: () => ss, TABS: { TASKS: 'Tasks', CHORES: 'Chores', FLAGS: 'Flags' }, TASK_HEADERS: TASKH, CHORES_HEADERS: CHH,
  Session: { getScriptTimeZone: () => 'UTC' }, Utilities: { formatDate: () => TODAY, getUuid: () => 'u' },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }, Logger: { log() {} },
  veraLocked_: fn => fn(), taskNextId_: (sh, key) => 'TASK-' + key + '-' + String(STORE.Tasks.length).padStart(2, '0'),
  getConfigValues: () => ({}),
};
vm.createContext(S);
vm.runInContext(extractFn(CODE, 'ensureSheet'), S);
['tiSchema_', 'tiRows_', 'tiRowOf_', 'tiMintId_', 'tiLocked_'].forEach(n => vm.runInContext(extractFn(TI, n), S));
vm.runInContext(extractFn(CH, 'chCol_'), S);
vm.runInContext(HM, S); vm.runInContext(HF, S); vm.runInContext(HU, S);
vm.runInContext('hfToday_ = function() { return Utilities.formatDate(); };', S);
const run = (expr, vars) => { Object.assign(S, vars || {}); return vm.runInContext(expr, S); };
const job = (o) => Object.assign({ ID: 'j', Chore: 'Job', Cadence: 'Weekly', Home: 'H1', 'Added Date': '2026-12-01', 'Last Done': '', 'Due By': '' }, o);
const st = (o) => run('huState_(R, T)', { R: job(o), T: TODAY });

console.log('\nthe pace and the dates');
check('cadences read loosely: "Annually " · "Bi-Weekly" · "Every 2 Months" · "Weekly" · nonsense', J(['Annually ', 'Bi-Weekly', 'Every 2 Months', 'weekly', 'every sunday', 'Twice a year', 'soon'].map(x => run('huCadence_(X)', { X: x }))) === J(['Annually', 'Biweekly', 'Bimonthly', 'Weekly', 'Weekly', 'Semiannually', '']));
check('months: "4-10" · "Nov–Mar" wraps · "4,6" · blank = all year', (m => m.filter(Boolean).length === 7 && m[3] && m[9] && !m[10])(run('huMonths_("4-10")')) && (m => m[10] && m[0] && m[2] && !m[3])(run('huMonths_("Nov–Mar")')) && (m => m[3] && m[5] && !m[4])(run('huMonths_("4,6")')) && run('huMonths_("")') === null);
check('counted from when it was last done: weekly, done Dec 8 → Dec 15', st({ 'Last Done': '2026-12-08' }).next === '2026-12-15');
check('…every 2 months, done Oct 15 → Dec 15; a month adds months, not 30 days', st({ Cadence: 'Bimonthly', 'Last Done': '2026-10-15' }).next === '2026-12-15' && st({ Cadence: 'Monthly', 'Last Done': '2027-01-31' }).next === '2027-02-28');
check('never done: one pace after the day it was added', st({ Cadence: 'Biweekly', 'Added Date': '2026-12-10' }).next === '2026-12-24');
check('a Due By wins (a seasonal job "by Oct 1")', st({ Cadence: 'Seasonal', 'Due By': '2027-10-01', 'Last Done': '2026-10-03' }).next === '2027-10-01');
check('a different pace in some months: every 2 weeks, weekly Apr–Oct (by the month it was last done)', st({ Cadence: 'Biweekly', 'Busy Cadence': 'Weekly', 'Busy Months': '4-10', 'Last Done': '2026-12-03' }).next === '2026-12-17'
  && st({ Cadence: 'Biweekly', 'Busy Cadence': 'Weekly', 'Busy Months': '4-10', 'Last Done': '2027-05-03' }).next === '2027-05-10' && st({ Cadence: 'Biweekly', 'Busy Cadence': 'Weekly', 'Busy Months': '4-10', 'Last Done': '2027-05-03' }).pace === 'Weekly');
check('only in some months: a date outside them moves to the first day it runs again', st({ Cadence: 'Weekly', Months: '11-3', 'Last Done': '2027-03-28' }).next === '2027-11-01' && st({ Cadence: 'Weekly', Months: '11-3', 'Last Done': '2027-01-04' }).next === '2027-01-11');
check('overdue · soon (a weekly job: within 2 days; longer ones: 14) · ok', st({ 'Last Done': '2026-12-01' }).status === 'overdue' && st({ 'Last Done': '2026-12-08' }).status === 'soon' && st({ Cadence: 'Monthly', 'Last Done': '2026-12-08' }).status === 'ok' && st({ Cadence: 'Quarterly', 'Last Done': '2026-09-20' }).status === 'soon');
check('a chore with no Home isn’t a home job; HomeFront hands a home job to it', run('huState_(R, T)', { R: job({ Home: '' }), T: TODAY }) === null && run('hfUpkeepState_(R, T).pace', { R: job({ Cadence: 'Weekly', 'Last Done': '2026-12-08' }), T: TODAY }) === 'Weekly' && run('hfUpkeepState_(R, T)', { R: { Cadence: 'Weekly' }, T: TODAY }) === null);
check('"Annually " with a space now counts as yearly upkeep', !!run('hfUpkeepState_(R, T)', { R: { Cadence: 'Annually ', 'Last Done': '2026-01-01' }, T: TODAY }));
check('the same job under two names meets: air filter, smoke, plants; a purifier isn’t the air filter; fertilizing isn’t watering', J(['Replace HVAC filter', 'Change Air Filters', 'Change Air Filter', 'Test smoke & CO detectors', 'Test smoke & CO alarms', 'Water Plants', 'Fertilize Plants', 'Change Air Purifiers Filters', 'Clean Air Purifiers'].map(x => run('huKey_(X)', { X: x })))
  === J(['air-filter', 'air-filter', 'air-filter', 'smoke', 'smoke', 'water-plants', 'n:fertilize plants', 'purifier-filter', 'n:clean air purifiers']));

console.log('\nthe one-time tidy (a rented main residence)');
const H1 = () => run('huHome_("H1")');
let plan = run('huTidyPlan_(H, C, T)', { H: H1(), C: run('huReadChores_(getSpreadsheet().getSheetByName("Chores"))'), T: run('hmTaskRows_()') });
const kinds = k => plan.filter(p => p.kind === k);
check('adopts the 3 hand-made upkeep Tasks (not the trash Task, not the dentist, not a weekly call)', J(kinds('adopt').map(p => [p.chore, p.cadence, p.taskId])) === J([['Water Plants', 'Weekly', 'T1'], ['Change Air Filter', 'Bimonthly', 'T2'], ['Empty Humidifier', 'Biweekly', 'T3']]), J(kinds('adopt')));
check('…with when each was last done (its last ticked Task)', kinds('adopt')[0].last === '2026-12-03' && kinds('adopt')[2].last === '2026-12-03' && kinds('adopt')[1].last === '');
check('…the air filter folds in both Chores entries', J(kinds('adopt')[1].merge) === J(['c2', 'c3']));
check('merges the two smoke alarm chores, keeping the more frequent (twice a year)', kinds('merge').length === 1 && kinds('merge')[0].keep === 'c5' && J(kinds('merge')[0].drop) === J(['c4']));
check('fixes "Annually " with a space', J(kinds('trim').map(p => p.id)) === J(['c6']));
check('renting: the gutters go, the furnace becomes ask-the-landlord', J(kinds('remove').map(p => p.id)) === J(['c7']) && J(kinds('landlord').map(p => p.id)) === J(['c8']));
check('an owned home: no removals, no landlord jobs', (p => !p.some(x => x.kind === 'remove' || x.kind === 'landlord'))(run('huTidyPlan_(H, C, T)', { H: run('huHome_("H2")'), C: run('huReadChores_(getSpreadsheet().getSheetByName("Chores"))'), T: run('hmTaskRows_()') })));
let r = run('webHomeUpkeepTidy_({ home: "H1" })');
const chores = () => run('huReadChores_(getSpreadsheet().getSheetByName("Chores"))');
const homeJobs = () => chores().filter(c => String(c.Home || '') === 'H1');
const tasks = () => STORE.Tasks.slice(1);
check('Do it: 3 jobs adopted, the smoke chore and the furnace given to the home; duplicates, the gutters gone', r.ok && J(homeJobs().map(c => c.Chore).sort()) === J(['Change Air Filter', 'Empty Humidifier', 'Furnace check before heating season', 'Test smoke & CO alarms', 'Water Plants'])
  && !chores().some(c => ['c2', 'c3', 'c4', 'c7'].indexOf(c.ID) !== -1) && chores().find(c => c.ID === 'c6').Cadence === 'Annually' && chores().find(c => c.ID === 'c8').Landlord === 'Yes', J(homeJobs()));
check('…a routine chore is left alone (vacuuming, the purifier)', chores().some(c => c.ID === 'c1' && !c.Home) && chores().some(c => c.ID === 'c9' && !c.Home));
const tagged = (id) => tasks().find(t => t[0] === id);
check('…the adopted Tasks are linked (tagged), their Recurring cleared, still open; no duplicate Task made for them', /^VERA home upkeep:H1\|ch_/.test(tagged('T1')[6]) && tagged('T1')[5] === '' && tagged('T1')[4] === 'Open' && /^VERA home upkeep:H1\|/.test(tagged('T3')[6])
  && tasks().filter(t => /VERA home upkeep:/.test(t[6]) && t[4] === 'Open').length === 5, J(tasks()));
check('…and re-dated from when each was last done: plants Dec 10, humidifier Dec 17', tagged('T1')[3] === '2026-12-10' && tagged('T3')[3] === '2026-12-17');
check('…the two jobs with no Task got one: smoke, and “Ask the landlord: Furnace…” by Oct 1', tasks().some(t => t[1] === 'Test smoke & CO alarms' && t[4] === 'Open' && /VERA home upkeep:H1\|c5 /.test(t[6])) && tasks().some(t => t[1] === 'Ask the landlord: Furnace check before heating season' && t[3] === '2027-10-01'));
check('the tidy has nothing left to offer', run('huTidyPlan_(H, C, T)', { H: H1(), C: chores(), T: run('hmTaskRows_()') }).length === 0);

console.log('\nthe linked Tasks');
const plantsId = homeJobs().find(c => c.Chore === 'Water Plants').ID;
TODAY = '2026-12-14';
STORE.Tasks.forEach(t => { if (t[0] === 'T1') { t[4] = 'Done'; t[8] = '2026-12-14'; } });
r = run('huSyncTasks_()');
const openPlants = () => tasks().filter(t => t[4] === 'Open' && t[6].indexOf('|' + plantsId + ' ') !== -1);
check('ticking a job’s Task logs it and makes the next, dated from that day', r.logged === 1 && r.made === 1 && homeJobs().find(c => c.ID === plantsId)['Last Done'] === '2026-12-14' && openPlants().length === 1 && openPlants()[0][3] === '2026-12-21', J(r));
check('…once: syncing again changes nothing', J(run('huSyncTasks_()')) === J({ made: 0, ended: 0, logged: 0 }));
TODAY = '2026-12-16';
r = run('webHomeUpkeepDone_({ id: P })', { P: plantsId });
check('✓ Done ticks its open Task (Completed today) and makes the next', r.ok && tasks().filter(t => t[6].indexOf('|' + plantsId + ' ') !== -1 && t[4] === 'Done').length === 2 && openPlants().length === 1 && openPlants()[0][3] === '2026-12-23' && homeJobs().find(c => c.ID === plantsId)['Last Done'] === '2026-12-16');
r = run('webUpkeepDone_({ parameter: { id: P } })', { P: plantsId });
check('…the same from Chores (chore_upkeep_done), which sends the job back as Chores shows it', r.ok && r.chore && r.chore.upkeep && r.chore.upkeep.pace === 'Weekly' && openPlants().length === 1, J(r));
r = run('webHomeUpkeepSave_(B)', { B: { home: 'H1', chore: 'Empty the dehumidifier', cadence: 'Biweekly', busyCadence: 'Weekly', busyMonths: '4-10', months: '', landlord: false, lastDone: '2026-12-03' } });
const dh = () => homeJobs().find(c => c.Chore === 'Empty the dehumidifier');
check('a new job: saved with its other pace (as text, so Sheets keeps "4-10"), and its Task made', r.ok && r.made === 1 && dh()['Busy Cadence'] === 'Weekly' && dh()['Busy Months'] === "'4-10" && tasks().some(t => t[1] === 'Empty the dehumidifier' && t[3] === '2026-12-17' && t[4] === 'Open'));
check('…bad input is refused: no name, no pace, other pace with no months, a formula, a future last-done, a gone home', [
  { home: 'H1', chore: '', cadence: 'Weekly' }, { home: 'H1', chore: 'X', cadence: '' }, { home: 'H1', chore: 'X', cadence: 'Weekly', busyCadence: 'Monthly', busyMonths: '' },
  { home: 'H1', chore: '=SUM(A1)', cadence: 'Weekly' }, { home: 'H1', chore: 'X', cadence: 'Weekly', lastDone: '2027-01-01' }, { home: 'H9', chore: 'X', cadence: 'Weekly' }].every(b => run('webHomeUpkeepSave_(B).ok', { B: b }) === false));
r = run('webHomeUpkeepSave_(B)', { B: { home: 'H1', id: dh().ID, chore: 'Empty the dehumidifier', cadence: 'Biweekly', busyCadence: '', busyMonths: '', months: '', landlord: true, lastDone: '2026-12-03' } });
check('editing it renames its open Task (the landlord’s job: “Ask the landlord: …”); no second Task', r.ok && tasks().filter(t => /dehumidifier/.test(t[1]) && t[4] === 'Open').length === 1 && tasks().some(t => t[1] === 'Ask the landlord: Empty the dehumidifier' && t[4] === 'Open'));
const dhId = dh().ID;
r = run('webHomeUpkeepDelete_({ id: X })', { X: dhId });
check('removing a job removes its open Task (done ones stay)', r.ok && !tasks().some(t => t[6].indexOf('|' + dhId + ' ') !== -1 && t[4] === 'Open') && !chores().some(c => c.ID === dhId));
STORE.Homes[1][3] = 'past';
r = run('huSyncTasks_()');
check('a home that becomes a past home drops its open upkeep Tasks', r.ended === 5 && !tasks().some(t => /VERA home upkeep:H1\|/.test(t[6]) && t[4] === 'Open'), J(r));
STORE.Homes[1][3] = 'main';
check('…and back as the main residence, they come back', run('huSyncTasks_()').made === 5);

console.log('\na booked next date (e.g. the cleaner), then back to its pace');
TODAY = '2026-12-16';
r = run('webHomeUpkeepSave_(B)', { B: { home: 'H1', id: plantsId, chore: 'Water Plants', cadence: 'Monthly', lastDone: '2026-12-16', dueBy: '2027-01-09' } });
const plantsJob = () => homeJobs().find(c => c.ID === plantsId);
check('saving a Next date keeps it and says so', r.ok && plantsJob()['Due By'] === '2027-01-09' && /next on Jan 9, then monthly from that visit/.test(r.message), J(r));
check('…its open Task moves to that day', openPlants().length === 1 && openPlants()[0][3] === '2027-01-09', J(openPlants()));
check('…a next date in the past is refused', run('webHomeUpkeepSave_(B).ok', { B: { home: 'H1', id: plantsId, chore: 'Water Plants', cadence: 'Monthly', dueBy: '2026-12-01' } }) === false);
TODAY = '2027-01-09';
STORE.Tasks.forEach(t => { if (t[4] === 'Open' && t[6].indexOf('|' + plantsId + ' ') !== -1) { t[4] = 'Done'; t[8] = '2027-01-09'; } });
r = run('huSyncTasks_()');
check('once that visit is done, the date clears and the next is a month from it', r.logged === 1 && plantsJob()['Due By'] === '' && plantsJob()['Last Done'] === '2027-01-09' && openPlants().length === 1 && openPlants()[0][3] === '2027-02-09', J([plantsJob(), openPlants()]));
check('a Seasonal job keeps its day each year (it rolls on, not cleared)', /if \(dueBy && \(huCadence_\(c\.Cadence\) \|\| 'Annually'\) === 'Seasonal'\) \{ var d = dueBy[^]*?huAdd_\(d, 'Seasonal'\)/.test(extractFn(HU, 'huSyncTasks_')));
const APPJ = read('docs/app.js'), LITE = read('docs/dashboard-lite.html');
check('both dashboards: the job form has a Next date and Save sends it', [APPJ, LITE].every(s => /input\('Next date \(optional\)',f\.dueBy\|\|'',function\(v\)\{set\('dueBy',v\);\},\{type:'date',className:'hm-up-next',min:d\.today\}\)/.test(s) && /lastDone:f\.lastDone\|\|'',dueBy:f\.dueBy\|\|'',time:f\.time\|\|'',length:f\.time\?String\(f\.length\|\|120\):''\},function\(r\)\{setUf\(null\)/.test(s)));
TODAY = '2026-12-16';

console.log('\nmonths Sheets turned into a date');
check('a Busy Months cell that became Nov 1 reads back as 11-1, and the other pace works', run('huMonthsText_(D)', { D: new Date(2026, 10, 1) }) === '11-1' && run('huMonthsText_(\"4-10\")') === '4-10'
  && run('huState_(R, T).pace', { R: job({ Cadence: 'Monthly', 'Busy Cadence': 'Bimonthly', 'Busy Months': new Date(2026, 10, 1), 'Last Done': '2026-11-18' }), T: '2026-12-20' }) === 'Bimonthly');

console.log('\nstarter lists');
r = run('webHomeUpkeepStarter_({ home: "H2" })');
const cabin = () => chores().filter(c => c.Home === 'H2');
check('an owned home gets the owning list: gutters, sump pump, taps, furnace and AC as your own jobs', r.ok && r.added === 11 && cabin().some(c => c.Chore === 'Clean the gutters' && c['Due By'] === '2027-11-30') && !cabin().some(c => c.Landlord === 'Yes'), J(cabin().map(c => c.Chore)));
check('…again: nothing twice', run('webHomeUpkeepStarter_({ home: "H2" }).added') === 0);
r = run('webHomeUpkeepStarter_({ home: "H1" })');
const flat = () => chores().filter(c => c.Home === 'H1');
check('a rented home gets the renting list, skipping jobs it has (air filter, smoke, furnace); AC is ask-the-landlord', r.ok && r.added === 5 && !flat().some(c => /gutter|sump|taps/i.test(c.Chore)) && flat().some(c => c.Chore === 'AC service' && c.Landlord === 'Yes')
  && flat().filter(c => run('huKey_(X)', { X: c.Chore }) === 'air-filter').length === 1, J(flat().map(c => c.Chore)));

console.log('\nChores, flags and the calendar reset leave home jobs alone');
check('the nightly flags skip a home’s job (it has a Task instead)', (w => !Object.keys(w).some(k => /ch_|c5|c8/.test(k)))(run('hfUpkeepWanted_(C, T)', { C: chores(), T: TODAY })));
check('the calendar reset skips a chore with a Home', /var homeIdx = hdrs\.indexOf\('Home'\);[^]*?if \(homeIdx !== -1 && String\(rows\[i\]\[homeIdx\] \|\| ''\)\.trim\(\)\) continue;/.test(extractFn(CODE, 'resetChoresByCadence_')));
check('Chores sends the home’s name with a home job', /if \(String\(obj\.Home \|\| ''\)\.trim\(\)\) obj\.homeName = homeNames\[/.test(extractFn(WEB, 'webGetChores_')));

console.log('\nhomes, routes and the nightly step');
const hmSrc = extractFn(HM, 'webGetHomes_');
check('Homes sends each home’s jobs, and the tidy for the main residence', /upkeep: typeof huForHome_ === 'function' \? huForHome_\(h\.id, chores, rows, today\)/.test(hmSrc) && /upkeepTidy: h\.kind === 'main'/.test(hmSrc));
const fh = run('huForHome_("H1", C, R, T)', { C: chores(), R: run('hmTaskRows_()'), T: TODAY });
check('…a job as the tab shows it: its pace, last done, next, its Task', fh.length > 0 && fh.every(u => u.task && u.task.due === u.next && u.pace) && fh.some(u => u.landlord), J(fh[0]));
check('the changes are the owner’s; ✓ Done is anyone’s', ['save', 'delete', 'starter', 'tidy'].every(a => new RegExp("case 'home_upkeep_" + a + "':\\s+return jsonOut_\\(peopleOwnerOnly_\\(\\) \\|\\| webHomeUpkeep\\w+_\\(body\\)\\);").test(WEB)) && /case 'home_upkeep_done':\s+return jsonOut_\(webHomeUpkeepDone_\(body\)\);/.test(WEB));
check('ticking a linked Task in Tasks runs the sync', /notes\.indexOf\('VERA home upkeep:'\) !== -1\) \{ try \{ huSyncTasks_\(\);/.test(extractFn(WEB, 'webCompleteTask_')));
check('the nightly step runs after the upkeep reminders', /S\('hfSyncUpkeepReminders_', 3, function\(\) \{ hfSyncUpkeepReminders_\(\); \}\),\s*S\('huNightly_', 3, function\(\) \{ huNightly_\(\); \}\),/.test(NR));
check('no real names in HomeUpkeep.js', !/Ahmed|Victoria|Eraky|L[a-z]{3}le R[a-z]{2}er/.test(HU));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
