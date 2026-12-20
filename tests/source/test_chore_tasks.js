// Chores tied to Tasks (#306), opt-in per chore. Pins:
//  - Tie to Tasks reads Off (blank, anything else) / When due / Always;
//  - each cadence's window ends when its reset clears it: Daily today, Weekly the reset weekday,
//    Biweekly that weekday in an even ISO week, Monthly the month's end, Bimonthly an even month's end,
//    upkeep its Due By;
//  - the nightly plans for tomorrow when it runs in the evening;
//  - When due makes the Task in the window's last 2 days, Always at once; untied chores never get one;
//    one Task per chore, "🧹 <chore>" with "(Victoria)"/"(Ahmed)" unless Either's, due at the window end;
//  - ticking the Task ticks the chore (who, when, Last Done); ticking the chore closes the Task;
//  - a Task whose window ended unticked is removed (missed weeks don't pile up); untying removes it;
//    a ticked chore's open Task goes; a home's upkeep job is left to HomeUpkeep.js;
//  - update_chore with tie saves it, makes or removes the Task at once, and says so;
//    toggle_chore says "Done in both". Invented chores.
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const WEB = read('WebApp.js'), NB = read('Neighborhood.js'), GT = read('GoogleTasks.js'), TC = read('TaskCalendar.js'), CH = read('Chores.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
function fnSrc(src, name) { const a = src.indexOf('function ' + name + '('); if (a === -1) throw new Error('not found: ' + name); let d = 0, j = src.indexOf('{', src.indexOf(')', a)); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); }
const block = src => src.slice(src.indexOf('// ── CadenceRules'), src.indexOf('// ── end CadenceRules'));
const TASK_HEADERS = ['ID', 'Task', 'Added Date', 'Due Date', 'Status', 'Recurring', 'Notes', 'Flagged', 'Completed'];
const CH_HEAD = ['ID', 'Chore', 'Cadence', 'Sort', 'Checked', 'Checked At', 'Added Date', 'Last Done', 'Due By', 'Owner', 'Tie to Tasks', 'Home'];

function fakeSheet(rows) {
  const grid = rows.map(r => r.slice());
  const width = () => Math.max(...grid.map(r => r.length));
  const pad = () => { const w = width(); grid.forEach(r => { while (r.length < w) r.push(''); }); };
  pad();
  const cell = (r, c) => { while (grid.length < r) grid.push([]); while (grid[r - 1].length < c) grid[r - 1].push(''); };
  return { grid,
    getLastRow: () => grid.length, getLastColumn: () => { let w = 0; grid.forEach(r => { let n = r.length; while (n && r[n - 1] === '') n--; w = Math.max(w, n); }); return w; },
    getMaxColumns: () => width(), insertColumnsAfter: (a, n) => { grid.forEach(r => { for (let i = 0; i < n; i++) r.push(''); }); },
    getRange: (r, c, nr, nc) => ({
      getValues: () => Array.from({ length: nr || 1 }, (_, i) => Array.from({ length: nc || 1 }, (_, j) => ((grid[r - 1 + i] || [])[c - 1 + j]) ?? '')),
      getValue: () => ((grid[r - 1] || [])[c - 1]) ?? '',
      setValues: v => { v.forEach((row, i) => row.forEach((x, j) => { cell(r + i, c + j); grid[r - 1 + i][c - 1 + j] = x; })); pad(); },
      setValue: x => { cell(r, c); grid[r - 1][c - 1] = x; pad(); } }),
    deleteRow: n => grid.splice(n - 1, 1), appendRow: row => { grid.push(row.slice()); pad(); },
    getDataRange: () => ({ getValues: () => grid.map(r => r.slice()) }) };
}
const chore = (id, name, cad, o) => Object.assign({ ID: id, Chore: name, Cadence: cad, Sort: 1, Checked: false, 'Checked At': '', 'Added Date': '2026-12-01', 'Last Done': '', 'Due By': '', Owner: 'Either', 'Tie to Tasks': '', Home: '' }, o || {});
function ctx(choreList, now) {
  const tasks = fakeSheet([TASK_HEADERS]);
  const chores = fakeSheet([CH_HEAD].concat(choreList.map(c => CH_HEAD.map(h => c[h]))));
  let seq = 0;
  const c = { String, Number, Math, JSON, Date, Object, Array, parseInt, isNaN, Logger: { log() {} }, TASK_HEADERS,
    TABS: { TASKS: 'Tasks', CHORES: 'Chores' }, CONFIG: { SHEET_ID: 'x' }, CalendarApp: { getAllCalendars: () => [] },
    Session: { getScriptTimeZone: () => 'UTC' }, Utilities: { formatDate: (d, tz, f) => f === 'H' ? String(new Date(d).getUTCHours()) : new Date(d).toISOString().slice(0, 10) },
    getSpreadsheet: () => ({ getSheetByName: n => n === 'Tasks' ? tasks : n === 'Chores' ? chores : null }),
    SpreadsheetApp: { openById: () => ({ getSheetByName: n => n === 'Tasks' ? tasks : n === 'Chores' ? chores : null }) },
    getConfigValues: () => ({}), ftCompletedHeader_() {}, ftCompletedCol_: () => 9, ftToday_: () => '2026-12-22', ftFlaggedCol_: () => 8, ftSettleFlagFor_: () => '',
    taskNextId_: () => 'TASK-' + (++seq), veraLocked_: fn => fn(), _veraWho_: { name: 'Victoria' }, schedWeekday_: (k, d) => d,
    tasks, chores };
  vm.createContext(c);
  vm.runInContext(NB + '\n' + CH + '\n' + GT + '\n' + TC + '\n' + block(WEB) + '\nvar DAY_NAMES_ = ["sunday","monday","tuesday","wednesday","thursday","friday","saturday"];\n'
    + ['findTaskRow_', 'parseDayOfWeek_', 'nextWeekday_', 'isWeekdayAnchored_', 'parseCadence_', 'addMonthsClamped_', 'computeNextDueDate_', 'webCompleteTask_', 'webToggleChore_', 'webUpdateChore_'].map(n => fnSrc(WEB, n)).join('\n')
    + '\nfunction hfYmd_(v){ if (v instanceof Date) return v.toISOString().slice(0,10); var s=String(v||""); return /^\\d{4}-\\d{2}-\\d{2}/.test(s)?s.slice(0,10):""; }\nfunction hfIsUpkeep_(c){ return ["Quarterly","Annually","Seasonal"].indexOf(String(c))!==-1; }', c);
  const at = now || '2026-12-22T15:00:00Z';
  c.Date = class extends Date { constructor(...a) { if (!a.length) super(at); else super(...a); } static now() { return new Date(at).getTime(); } };
  return c;
}
const open = c => c.tasks.grid.slice(1).filter(r => r[4] === 'Open');

console.log('\nthe pieces');
{
  const c = ctx([]);
  check('Tie to Tasks: Off / When due / Always', c.chTie_('') === '' && c.chTie_('nope') === '' && c.chTie_('When due') === 'When due' && c.chTie_('always') === 'Always');
  // Fri Dec 25 2026 is the reset day (Friday = 5); ISO week 52 (even).
  check('Daily: today', c.chWindowEnd_('Daily', '2026-12-22', 5, '') === '2026-12-22');
  check('Weekly: the reset weekday (today when it’s today)', c.chWindowEnd_('Weekly', '2026-12-22', 5, '') === '2026-12-25' && c.chWindowEnd_('Weekly', '2026-12-25', 5, '') === '2026-12-25' && c.chWindowEnd_('Weekly', '2026-12-26', 5, '') === '2027-01-01');
  check('Biweekly: that weekday in an even ISO week (as the reset counts, so 2026’s week 53 and 2027’s week 1 are skipped)', c.chWindowEnd_('Biweekly', '2026-12-22', 5, '') === '2026-12-25' && c.chWindowEnd_('Biweekly', '2026-12-26', 5, '') === '2027-01-15', c.chWindowEnd_('Biweekly', '2026-12-26', 5, ''));
  check('Monthly: the month’s end; Bimonthly: an even month’s end', c.chWindowEnd_('Monthly', '2027-02-10', 5, '') === '2027-02-28' && c.chWindowEnd_('Bimonthly', '2027-01-10', 5, '') === '2027-02-28' && c.chWindowEnd_('Bimonthly', '2027-02-10', 5, '') === '2027-02-28' && c.chWindowEnd_('Bimonthly', '2027-03-01', 5, '') === '2027-04-30');
  check('upkeep: its Due By', c.chWindowEnd_('Quarterly', '2026-12-22', 5, '2027-01-15') === '2027-01-15' && c.chWindowEnd_('Quarterly', '2026-12-22', 5, '') === '');
  check('When due: the last 2 days; Always: any day', !c.chTaskDueNow_('When due', '2026-12-25', '2026-12-23') && c.chTaskDueNow_('When due', '2026-12-25', '2026-12-24') && c.chTaskDueNow_('When due', '2026-12-25', '2026-12-25') && c.chTaskDueNow_('Always', '2026-12-25', '2026-12-19') && !c.chTaskDueNow_('', '2026-12-25', '2026-12-25'));
  check('the Task’s text names the owner unless it’s either', c.chTaskText_('Mop floors', 'Victoria') === '🧹 Mop floors (Victoria)' && c.chTaskText_('Mop floors', 'Either') === '🧹 Mop floors');
  check('the evening nightly plans for tomorrow', ctx([], '2026-12-25T23:00:00Z').chPlanDay_() === '2026-12-26' && ctx([], '2026-12-25T09:00:00Z').chPlanDay_() === '2026-12-25');
}

console.log('\nthe nightly makes and keeps Tasks');
{
  const list = [chore('c1', 'Mop floors', 'Weekly', { 'Tie to Tasks': 'When due', Owner: 'Victoria' }), chore('c2', 'Vacuum all rooms', 'Weekly', { 'Tie to Tasks': 'Always' }),
    chore('c3', 'Wipe mirrors', 'Weekly'), chore('c4', 'Clean the fridge', 'Monthly', { 'Tie to Tasks': 'When due' }), chore('c5', 'Gutters', 'Quarterly', { 'Tie to Tasks': 'When due', Home: 'h1', 'Due By': '2026-12-23' })];
  const c = ctx(list);
  let r = c.chSyncTasks_('2026-12-22');
  check('Tue: Always gets its Task at once; When due waits; untied and home jobs never', r.made === 1 && open(c).length === 1 && open(c)[0][1] === '🧹 Vacuum all rooms' && open(c)[0][3] === '2026-12-25' && /VERA chore:c2/.test(open(c)[0][6]), J(c.tasks.grid));
  r = c.chSyncTasks_('2026-12-24');
  check('Thu: When due’s Task appears in the last 2 days, with the owner in its text', r.made === 1 && open(c).map(x => x[1]).sort().join('|') === '🧹 Mop floors (Victoria)|🧹 Vacuum all rooms', J(open(c)));
  r = c.chSyncTasks_('2026-12-24');
  check('run again: nothing doubles', r.made === 0 && open(c).length === 2);
  c.chSyncTasks_('2026-12-29');
  check('the monthly one waits for its last 2 days', !open(c).some(x => /fridge/.test(x[1])));
  const c2 = ctx([chore('c4', 'Clean the fridge', 'Monthly', { 'Tie to Tasks': 'When due' })]);
  c2.chSyncTasks_('2026-12-30');
  check('…then appears, due on the 31st', open(c2).length === 1 && open(c2)[0][3] === '2026-12-31');
}

console.log('\nmissed, untied and ticked');
{
  const c = ctx([chore('c1', 'Mop floors', 'Weekly', { 'Tie to Tasks': 'When due' })]);
  c.chSyncTasks_('2026-12-24');
  const r = c.chSyncTasks_('2026-12-26');   // the reset cleared it Friday night; the Task wasn't done
  check('a Task whose window ended unticked is removed, not piled up', r.missed === 1 && open(c).length === 0, J([r, c.tasks.grid]));
  const c2 = ctx([chore('c1', 'Mop floors', 'Weekly', { 'Tie to Tasks': 'Always' })]);
  c2.chSyncTasks_('2026-12-22');
  c2.chores.grid[1][CH_HEAD.indexOf('Tie to Tasks')] = '';
  const r2 = c2.chSyncTasks_('2026-12-22');
  check('untied: its open Task is removed', r2.removed === 1 && open(c2).length === 0);
  const c3 = ctx([chore('c1', 'Gutters', 'Quarterly', { 'Tie to Tasks': 'When due', 'Due By': '2026-12-20' })]);
  c3.chSyncTasks_('2026-12-22');
  c3.chSyncTasks_('2026-12-23');
  check('an overdue upkeep chore keeps its Task (it isn’t reset)', open(c3).length === 1 && open(c3)[0][3] === '2026-12-20');
}

console.log('\nticking either one');
{
  const c = ctx([chore('c1', 'Mop floors', 'Weekly', { 'Tie to Tasks': 'Always', Owner: 'Victoria' })]);
  c.chSyncTasks_('2026-12-22');
  const r = c.webCompleteTask_(c.tasks.grid[1][0]);
  const row = c.chores.grid[1], H = n => row[c.chores.grid[0].indexOf(n)];
  check('ticking the Task ticks the chore, with who and when', H('Checked') === true && !!H('Checked At') && H('Checked By') === 'Victoria' && H('Last Done') === '2026-12-22' && /“Mop floors” ticked on Chores/.test(r.message), J([row, r]));
  check('…and no new Task while it’s ticked', (c.chSyncTasks_('2026-12-23'), open(c).length === 0));
  const c2 = ctx([chore('c1', 'Mop floors', 'Weekly', { 'Tie to Tasks': 'Always' })]);
  c2.chSyncTasks_('2026-12-22');
  const t = c2.webToggleChore_({ parameter: { id: 'c1', checked: 'true' } });
  check('ticking the chore closes its Task, and says "Done in both"', t.taskClosed === true && c2.tasks.grid[1][4] === 'Done' && c2.tasks.grid[1][8] === '2026-12-22' && /Done in both/.test(t.message), J([t, c2.tasks.grid]));
  const t2 = c2.webToggleChore_({ parameter: { id: 'c1', checked: 'false' } });
  check('unticking says nothing about Tasks', t2.taskClosed === false && !t2.message);
}

console.log('\nsetting the tie');
{
  const c = ctx([chore('c1', 'Vacuum all rooms', 'Weekly')]);
  let r = c.webUpdateChore_({ parameter: { id: 'c1', tie: 'Always' } });
  check('Always: saved, its Task made at once, and the reply says so', r.ok && r.tie === 'Always' && r.made === 1 && open(c).length === 1 && /Tied to Tasks: Vacuum all rooms \(always\)\. Its Task is in your list\./.test(r.message), J(r));
  r = c.webUpdateChore_({ parameter: { id: 'c1', tie: '' } });
  check('Off: its open Task removed, and it says so', r.tie === '' && r.removed === 1 && open(c).length === 0 && /Untied: Vacuum all rooms\. Its open Task is removed\./.test(r.message), J(r));
  r = c.webUpdateChore_({ parameter: { id: 'c1', tie: 'When due' } });
  check('When due early in the week: saved, the Task comes later', r.made === 0 && /appears near the end of its window/.test(r.message), J(r));
  r = c.webUpdateChore_({ parameter: { id: 'c1', cadence: 'Weekly' } });
  check('an edit without tie leaves it alone', r.ok && r.tie === undefined && c.chores.grid[1][CH_HEAD.indexOf('Tie to Tasks')] === 'When due');
}

console.log('\nthe dashboard wiring (the Chores screen crashed when the handler wasn’t passed down)');
{
  const APPJ = read('docs/app.js');
  check('App passes the tie handler to the Household tab', /onUpdateChoreTie:handleUpdateChoreTie[,}]/.test(APPJ));
  check('the Household tab takes it and hands it to the Chores list (no handler from App’s scope)', /onUpdateChoreSitter,onUpdateChoreTie,/.test(APPJ) && /onUpdateTie:onUpdateChoreTie\}/.test(APPJ) && !/onUpdateTie:handleUpdateChoreTie/.test(APPJ));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
