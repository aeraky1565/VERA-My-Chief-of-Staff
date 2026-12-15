// Home chores while you're away (HomeAway.js): the away window (a trip you're on, else Away mode);
// upkeep due during it moves to the day after you're back (and stays there once home, follows a new
// end date); trash nights during it are skipped by default; the dashboard folds home chores into one
// paused line. Every name and date is invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const HA = read('HomeAway.js'), HU = read('HomeUpkeep.js'), HM = read('Homes.js'), HF = read('HomeFront.js'), CH = read('Chores.js'), TI = read('TripIdeas.js'), WEB = read('WebApp.js'), APP = read('docs/app.js'), CODE = read('Co' + 'de.js');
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
const CHH = ['ID', 'Chore', 'Cadence', 'Sort', 'Checked', 'Checked At', 'Added Date', 'Last Done', 'Due By', 'Home'];
const HMH = ['ID', 'Name', 'Nickname', 'Kind', 'How', 'Address', 'Since', 'Until', 'Victoria', 'Weather', 'Notes', 'Updated', 'Neighborhood'];
const TRH = ['Home', 'Stream', 'Days', 'Bins Out', 'Holiday Rule', 'Holidays', 'Skip While Away'];
let TODAY = '2026-12-15';
const STORE = {};
const UP = 'VERA home upkeep:H1|';
function reset(skip) {
  STORE.Homes = [HMH, ['H1', 'Maple Flat', '', 'main', 'Renting', '4 Maple Ct', '2026-04-01', '', 'Yes', 'No', '', '', '']];
  STORE['Home Trash'] = [TRH, ['H1', '*', '', '', 'skip', '', skip], ['H1', 'Trash', 'Mon, Thu', '', 'skip', '', 'Yes'], ['H1', 'Recycling', 'Wed', '', 'skip', '', 'Yes']];
  STORE.Chores = [CHH,
    ['u1', 'Water the plants', 'Weekly', '', false, '', '2026-11-01', '2026-12-13', '', 'H1'],        // next Dec 20: during the trip
    ['u2', 'Change the air filter', 'Bimonthly', '', false, '', '2026-11-01', '2026-12-13', '', 'H1'], // next Feb 13: after
    ['u3', 'Empty the humidifier', 'Biweekly', '', false, '', '2026-11-01', '2026-11-24', '', 'H1']];  // next Dec 8: before you left
  STORE.Tasks = [TASKH,
    ['T1', 'Water the plants', '2026-12-13', '2026-12-20', 'Open', '', UP + 'u1 (from Household › Homes › Upkeep)', '', ''],
    ['T2', 'Change the air filter', '2026-12-13', '2027-02-13', 'Open', '', UP + 'u2 (from Household › Homes › Upkeep)', '', ''],
    ['T3', 'Empty the humidifier', '2026-11-24', '2026-12-08', 'Open', '', UP + 'u3 (from Household › Homes › Upkeep)', '', ''],
    ['T4', 'Take Out Recycling', '2026-12-03', '2026-12-15', 'Open', 'Every Tuesday', 'VERA home trash:H1|Tue (from Household › Homes › Trash)', '', ''],
    ['T5', 'Take Out Trash', '2026-12-14', '2026-12-27', 'Open', 'Every Sunday', 'VERA home trash:H1|Sun (from Household › Homes › Trash)', '', ''],
    ['T6', 'Take Out Trash', '2026-12-03', '2026-12-09', 'Open', 'Every Tuesday', 'VERA home trash:H1|Wed (from Household › Homes › Trash)', '', ''],
    ['T7', 'Call the dentist', '2026-12-01', '2026-12-20', 'Open', '', '', '', '']];
}
reset('No');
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
  getSpreadsheet: () => ss, TABS: { TASKS: 'Tasks', CHORES: 'Chores', FLAGS: 'Flags' }, TASK_HEADERS: TASKH, CHORES_HEADERS: CHH.slice(0, 9),
  Session: { getScriptTimeZone: () => 'UTC' }, Utilities: { formatDate: () => TODAY, getUuid: () => 'u' },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }, Logger: { log() {} },
  veraLocked_: fn => fn(), taskNextId_: (sh, key) => 'TASK-' + key + '-' + String(STORE.Tasks.length).padStart(2, '0'),
  getConfigValues: () => ({}),
};
vm.createContext(S);
vm.runInContext(extractFn(CODE, 'ensureSheet'), S);
['tiSchema_', 'tiRows_', 'tiRowOf_', 'tiMintId_', 'tiLocked_'].forEach(n => vm.runInContext(extractFn(TI, n), S));
vm.runInContext(extractFn(CH, 'chCol_'), S);
vm.runInContext(HM, S); vm.runInContext(HF, S); vm.runInContext(HU, S); vm.runInContext(HA, S);
vm.runInContext('hfToday_ = function() { return Utilities.formatDate(); };', S);
const run = (expr, vars) => { Object.assign(S, vars || {}); return vm.runInContext(expr, S); };
const TRIP = { start: '2026-12-13', end: '2027-01-02', label: 'Invented Chicago trip' };
const setWin = w => run('HA_WINDOW_CACHE_ = W', { W: w });
const task = id => STORE.Tasks.find(r => r[0] === id);

console.log('\nThe away window');
check('the trip you’re on: its first to last day', J(run('haWindow_(T, null, "2026-12-15")', { T: [TRIP] })) === J({ start: '2026-12-13', end: '2027-01-02', label: 'Invented Chicago trip' }));
check('a trip not started yet, or over, isn’t away', run('haWindow_(T, null, "2026-12-12")', { T: [TRIP] }) === null && run('haWindow_(T, null, "2027-01-03")', { T: [TRIP] }) === null);
check('no trip: Away mode, from when it started to its until date', J(run('haWindow_([], A, "2026-12-15")', { A: { on: true, until: '2026-12-20', started: '2026-12-14', trip: '' } })) === J({ start: '2026-12-14', end: '2026-12-20', label: 'Away mode' }));
check('the trip you’re on wins over Away mode', run('haWindow_(T, A, "2026-12-15")', { T: [TRIP], A: { on: true, until: '2026-12-20', started: '2026-12-14' } }).end === '2027-01-02');
check('the trips are yours: not Victoria-only (the clash check’s list)', /clTrips_\(today\)/.test(HA));

console.log('\nUpkeep: moved to the day after you’re back');
const due = (next, win, from, stored) => run('haUpkeepDue_(N, W, F, D)', { N: next, W: win, F: from, D: stored });
check('due during the trip → the day after you’re back, noting where from', J(due('2026-12-20', TRIP, '', '2026-12-20')) === J({ due: '2027-01-03', from: '2026-12-20' }));
check('due before you left, or after you’re back: left alone', due('2026-12-08', TRIP, '', '').due === '2026-12-08' && due('2027-02-13', TRIP, '', '').due === '2027-02-13');
check('the trip runs longer: it follows the new end', due('2026-12-20', Object.assign({}, TRIP, { end: '2027-01-06' }), '2026-12-20', '2027-01-03').due === '2027-01-07');
check('the trip is cut short (now ends before it): back to its own date', due('2026-12-20', Object.assign({}, TRIP, { end: '2026-12-18' }), '2026-12-20', '2027-01-03').due === '2026-12-20');
check('home again: the moved date stays (it isn’t sent back to the past)', J(due('2026-12-20', null, '2026-12-20', '2027-01-03')) === J({ due: '2027-01-03', from: '2026-12-20' }));
check('…until the job is done or changed: then its own date again', J(due('2027-01-10', null, '2026-12-20', '2027-01-03')) === J({ due: '2027-01-10', from: '' }));
check('Away mode with no end date: nothing moves', due('2026-12-20', { start: '2026-12-14', end: '', label: 'Away mode' }, '', '').due === '2026-12-20');
check('the note reads “· Moved from 2026-12-20: away”, and comes off again', run('haNotesWithMove_("X", "2026-12-20")') === 'X · Moved from 2026-12-20: away'
  && run('haNotesWithMove_("X · Moved from 2026-12-20: away", "")') === 'X' && run('haMovedFrom_("X · Moved from 2026-12-20: away")') === '2026-12-20');

reset('No'); setWin(TRIP);
run('huSyncTasks_()');
check('the sync: plants (Dec 20) move to Jan 3 with the note; the filter (Feb 13) and the humidifier (overdue before you left) don’t', task('T1')[3] === '2027-01-03' && /· Moved from 2026-12-20: away$/.test(task('T1')[6])
  && task('T2')[3] === '2027-02-13' && !/Moved/.test(task('T2')[6]) && task('T3')[3] === '2026-12-08', J([task('T1')[3], task('T1')[6], task('T2')[3], task('T3')[3]]));
check('…the job’s own pace isn’t touched (Chores unchanged)', STORE.Chores[1][7] === '2026-12-13' && STORE.Chores[1][8] === '');
const again = J(STORE.Tasks); run('huSyncTasks_()');
check('…syncing again changes nothing', J(STORE.Tasks) === again);
TODAY = '2027-01-03'; setWin(null); run('huSyncTasks_()');
check('back home on Jan 3: still due Jan 3 (due today, not overdue)', task('T1')[3] === '2027-01-03' && /Moved from 2026-12-20/.test(task('T1')[6]));
TODAY = '2026-12-15';
reset('No'); STORE.Tasks = STORE.Tasks.filter(r => r[0] !== 'T1'); setWin(TRIP); run('huSyncTasks_()');
const made = STORE.Tasks.find(r => /u1 /.test(r[6]) && r[4] === 'Open');
check('a new upkeep Task made during the trip is dated the same way', made && made[3] === '2027-01-03' && /Moved from 2026-12-20: away/.test(made[6]), J(made));

console.log('\nTrash: away nights skipped by default');
check('Skip while away: on unless turned Off (an old “No”, saved before it was the default, counts as on)', run('hmSkipAway_("No")') === true && run('hmSkipAway_("")') === true && run('hmSkipAway_("Yes")') === true && run('hmSkipAway_("Off")') === false);
check('saving writes Yes, or Off when you turn it off', /String\(b\.skipAway\) === 'false' \|\| b\.skipAway === false \? 'Off' : 'Yes'/.test(HM));
check('a home with no setting row skips too', (HM.match(/holidays: \[\], skipAway: true \}/g) || []).length === 2);
reset('No'); setWin(TRIP);
const moved = run('haTrashShift_()');
check('open trash Tasks for away nights move to the first pickup after you’re back; one from before you left stays', moved === 2 && task('T4')[3] === '2027-01-05' && task('T5')[3] === '2027-01-03' && task('T6')[3] === '2026-12-09', J([moved, task('T4')[3], task('T5')[3], task('T6')[3]]));
reset('Off'); setWin(TRIP);
check('…not when Skip while away is Off', run('haTrashShift_()') === 0 && task('T4')[3] === '2026-12-15');
reset('No'); setWin(null);
check('…and not when you’re home', run('haTrashShift_()') === 0);
check('new trash Tasks and the next one after ticking use the same window', (HM.match(/haTrashAway_\(haWindowNow_\(\)\)/g) || []).length === 2);
check('the nightly upkeep step shifts them', /s\.trashMoved = typeof haTrashShift_ === 'function' \? haTrashShift_\(\) : 0;/.test(HU));

console.log('\nThe dashboard: one paused line');
const TASKS = [{ id: 'T1', task: 'Water the plants', dueDate: '2026-12-20', notes: UP + 'u1' }, { id: 'T4', task: 'Take Out Recycling', dueDate: '2026-12-15', isOverdue: false, notes: 'VERA home trash:H1|Tue' },
  { id: 'T7', task: 'Call the dentist', dueDate: '2026-12-20', notes: '' }];
const sp = run('haSplitTasks_(K, W)', { K: TASKS, W: TRIP });
check('home chores leave the list (and its counts); others stay', J(sp.tasks.map(t => t.id)) === J(['T7']));
check('…folded into one line, soonest first, with the date each was due and when you’re back', J(sp.paused) === J({ label: 'Invented Chicago trip', back: 'Jan 2', items: [{ id: 'T4', task: 'Take Out Recycling', wasDue: '2026-12-15' }, { id: 'T1', task: 'Water the plants', wasDue: '2026-12-20' }] }));
check('home: nothing folded', run('haSplitTasks_(K, null)', { K: TASKS }).tasks.length === 3 && run('haSplitTasks_(K, null)', { K: TASKS }).paused === null);
check('the tasks route returns it', /split = haSplitTasks_\(tasks, haWindowNow_\(\)\);/.test(WEB) && /tasks: split\.tasks, paused: split\.paused/.test(WEB));
check('the Tasks tab shows the folded line', /setPausedChores\(t\.paused\|\|null\)/.test(APP) && /React\.createElement\(AwayPausedChores,\{paused:pausedChores\}\)/.test(APP) && /' ⏸ Paused while you’re away'/.test(APP));
check('no real names in HomeAway.js', !/Ahmed|Victoria|Eraky|Chicago/.test(HA));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
