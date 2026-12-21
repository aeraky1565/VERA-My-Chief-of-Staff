// A task's linked copies: Google Tasks (#313) and Joint Chaos (#297). Pins:
//  - add_task with gtList puts a copy in that Google list (due date, "VERA task:<id>" in its notes) and
//    records "<list>/<id>"; "default" uses Config google_tasks_default_list; a Google failure still saves
//    the VERA task and the reply says so; the reply names the list;
//  - ticking in VERA ticks the Google copy; a repeating task's next one gets a fresh Google copy;
//    ticking in Google completes the VERA task nightly (without patching Google again); deleting removes it;
//    editing the title or date updates it; VERA's copies don't show twice in get_google_tasks;
//  - On Calendar: an open task with a due date keeps one "✦ ✅ <task>" all-day event on Joint Chaos;
//    a date or text edit moves it; done, delete or Off removes it; the next repeat gets its own;
//    no due date says so; no Joint Chaos says so and the task is still saved; the nightly puts back an
//    event deleted by hand; a home upkeep job's On Calendar carries to its Task.
// Invented tasks and lists.
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const WEB = read('WebApp.js'), NB = read('Neighborhood.js'), GT = read('GoogleTasks.js'), TC = read('TaskCalendar.js'), CH = read('Chores.js'), HU = read('HomeUpkeep.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
function fnSrc(src, name) { const a = src.indexOf('function ' + name + '('); if (a === -1) throw new Error('not found: ' + name); let d = 0, j = src.indexOf('{', src.indexOf(')', a)); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); }
const block = src => src.slice(src.indexOf('// ── CadenceRules'), src.indexOf('// ── end CadenceRules'));
const TASK_HEADERS = ['ID', 'Task', 'Added Date', 'Due Date', 'Status', 'Recurring', 'Notes', 'Flagged', 'Completed'];
const JOINT = 'AE&VV - Our Joint Chaos';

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

function ctx(opts) {
  opts = opts || {};
  const tasks = fakeSheet(opts.rows || [TASK_HEADERS]);
  const chores = fakeSheet(opts.chores || [['ID', 'Chore', 'Cadence', 'Sort', 'Checked', 'Checked At', 'Added Date', 'Last Done', 'Due By']]);
  const g = { lists: [{ id: 'L1', title: 'My Tasks' }, { id: 'L2', title: 'Errands' }], items: {}, n: 0, calls: [], fail: opts.gtFail };
  const Tasks = {
    Tasklists: { list: () => ({ items: g.lists }) },
    Tasks: {
      insert: (body, listId) => { if (g.fail) throw new Error('Quota exceeded'); const id = 'G' + (++g.n); g.items[listId + '/' + id] = Object.assign({ id, status: 'needsAction' }, body); g.calls.push(['insert', listId, id]); return { id }; },
      patch: (body, listId, id) => { g.calls.push(['patch', listId, id, J(body)]); Object.assign(g.items[listId + '/' + id] || {}, body); return {}; },
      get: (listId, id) => g.items[listId + '/' + id],
      remove: (listId, id) => { g.calls.push(['remove', listId, id]); delete g.items[listId + '/' + id]; },
      list: (listId) => ({ items: Object.keys(g.items).filter(k => k.indexOf(listId + '/') === 0).map(k => g.items[k]) }) } };
  const cal = { events: {}, n: 0 };
  const mkEv = (id) => ({ getId: () => id, getTitle: () => cal.events[id].title, getAllDayStartDate: () => cal.events[id].date, getStartTime: () => cal.events[id].date,
    setTitle: t => { cal.events[id].title = t; }, setAllDayDate: d => { cal.events[id].date = d; }, deleteEvent: () => { delete cal.events[id]; } });
  const joint = { getName: () => JOINT, createAllDayEvent: (t, d, o) => { const id = 'E' + (++cal.n); cal.events[id] = { title: t, date: d, desc: o && o.description }; return mkEv(id); },
    getEventById: id => cal.events[id] ? mkEv(id) : null };
  const cals = opts.noJoint ? [{ getName: () => 'Ahmed' }] : [{ getName: () => 'Ahmed' }, joint];
  const c = { String, Number, Math, JSON, Date, Object, Array, parseInt, isNaN, Logger: { log() {} }, TASK_HEADERS,
    TABS: { TASKS: 'Tasks', CHORES: 'Chores' }, Tasks, CalendarApp: { getAllCalendars: () => cals },
    Session: { getScriptTimeZone: () => 'UTC' }, Utilities: { formatDate: (d, tz, f) => f === 'H' ? String(new Date(d).getUTCHours()) : f === 'yyyyMMdd' ? new Date(d).toISOString().slice(0, 10).replace(/-/g, '') : new Date(d).toISOString().slice(0, 10) },
    getSpreadsheet: () => ({ getSheetByName: n => n === 'Tasks' ? tasks : n === 'Chores' ? chores : null }),
    getConfigValues: () => ({ google_tasks_default_list: opts.defaultList || '' }),
    ftCompletedHeader_() {}, ftCompletedCol_: () => 9, ftToday_: () => '2026-12-22', ftFlaggedCol_: () => 8, ftSettleFlagFor_: () => '',
    taskNextId_: (sh, key) => 'TASK-' + key + '-' + String(sh.getLastRow()).padStart(2, '0'), veraLocked_: fn => fn(), _veraWho_: null, schedWeekday_: (k, d) => d,
    tasks, chores, g, cal };
  vm.createContext(c);
  vm.runInContext(NB + '\n' + CH + '\n' + GT + '\n' + TC + '\n' + block(WEB) + '\nvar DAY_NAMES_ = ["sunday","monday","tuesday","wednesday","thursday","friday","saturday"];\n'
    + ['findTaskRow_', 'parseDayOfWeek_', 'nextWeekday_', 'isWeekdayAnchored_', 'parseCadence_', 'cadenceProblem_', 'addMonthsClamped_', 'computeNextDueDate_',
       'webCompleteTask_', 'webDeleteTask_', 'webAddTask_', 'webUpdateTask_', 'webGetGoogleTasks_'].map(n => fnSrc(WEB, n)).join('\n')    + '\nfunction hfYmd_(v){ if (v instanceof Date) return v.toISOString().slice(0,10); var s=String(v||""); return /^\\d{4}-\\d{2}-\\d{2}/.test(s)?s.slice(0,10):""; }\nfunction hfIsUpkeep_(c){ return ["Quarterly","Annually","Seasonal"].indexOf(String(c))!==-1; }', c);
  c.Date = class extends Date { constructor(...a) { if (!a.length) super('2026-12-22T15:00:00Z'); else super(...a); } static now() { return new Date('2026-12-22T15:00:00Z').getTime(); } };
  return c;
}
const hdr = (sh, name) => sh.grid[0].indexOf(name);
const col = (sh, row, name) => sh.grid[row - 1][hdr(sh, name)];
const add = (c, p) => c.webAddTask_({ parameter: p });

console.log('\nGoogle Tasks: adding');
{
  const c = ctx();
  const r = add(c, { task: 'Book the dentist', dueDate: '2027-01-05', gtList: 'L2' });
  const ref = col(c.tasks, 2, 'Google Task');
  check('a copy goes into the chosen list, due that day, saying it’s VERA’s', /^L2\/G1$/.test(ref) && c.g.items['L2/G1'].title === 'Book the dentist' && c.g.items['L2/G1'].due === '2027-01-05T00:00:00.000Z' && /VERA task:TASK-/.test(c.g.items['L2/G1'].notes), J([ref, c.g.items]));
  check('the reply names the list', r.ok && /Added to Tasks and to Google Tasks › Errands\./.test(r.message) && !r.warning, J(r));
  const c2 = ctx({ defaultList: 'My Tasks' });
  add(c2, { task: 'Call the plumber', gtList: 'default' });
  check('"default" uses the Config list (by name or id)', /^L1\//.test(col(c2.tasks, 2, 'Google Task')));
  const c3 = ctx();
  const r3 = add(c3, { task: 'Call the plumber', gtList: 'default' });
  check('no default set: saved in VERA, and it says nothing went to Google', r3.ok && c3.tasks.grid.length === 2 && /No default Google Tasks list is set/.test(r3.warning) && !c3.g.n, J(r3));
  const c4 = ctx({ gtFail: true });
  const r4 = add(c4, { task: 'Renew the car tag', dueDate: '2027-01-05', gtList: 'L1' });
  check('Google fails: the VERA task is saved, and the reply says what Google said', r4.ok && c4.tasks.grid.length === 2 && /Saved in VERA; Google Tasks said: Quota exceeded/.test(r4.warning) && !col(c4.tasks, 2, 'Google Task'), J(r4));
  const c5 = ctx();
  const r5 = add(c5, { task: 'Just VERA' });
  check('without gtList nothing goes to Google', !c5.g.n && r5.message === 'Added to Tasks.' && hdr(c5.tasks, 'Google Task') === -1);
}

console.log('\nGoogle Tasks: ticking, editing, deleting');
{
  const c = ctx();
  add(c, { task: 'Pay the water bill', dueDate: '2026-12-22', gtList: 'L1', recurring: 'Monthly' });
  const id = c.tasks.grid[1][0];
  const r = c.webCompleteTask_(id);
  check('ticking in VERA ticks the Google copy', c.g.items['L1/G1'].status === 'completed' && /Done here and in Google Tasks\./.test(r.message), J([r, c.g.calls]));
  const nextRef = col(c.tasks, 3, 'Google Task');
  check('…and the repeating task’s next one gets a fresh Google copy on its date', /^L1\/G2$/.test(nextRef) && c.g.items['L1/G2'].due === '2027-01-22T00:00:00.000Z' && c.g.items['L1/G2'].status === 'needsAction', J([nextRef, c.g.items['L1/G2']]));
  const c2 = ctx();
  add(c2, { task: 'Return the library books', dueDate: '2026-12-28', gtList: 'L1' });
  c2.g.items['L1/G1'].status = 'completed'; c2.g.calls.length = 0;
  const s = c2.gtSyncDone_();
  check('ticked in Google: the nightly completes the VERA task, without patching Google again', s.completed === 1 && c2.tasks.grid[1][4] === 'Done' && !c2.g.calls.some(x => x[0] === 'patch'), J([s, c2.g.calls]));
  const c3 = ctx();
  add(c3, { task: 'Order filters', dueDate: '2026-12-28', gtList: 'L1' });
  const u = c3.webUpdateTask_({ parameter: { id: c3.tasks.grid[1][0], task: 'Order HVAC filters', dueDate: '2026-12-30' } });
  check('editing the title or date updates the Google copy', c3.g.items['L1/G1'].title === 'Order HVAC filters' && c3.g.items['L1/G1'].due === '2026-12-30T00:00:00.000Z' && /Google Tasks updated/.test(u.message), J([u, c3.g.items]));
  const c5 = ctx();
  add(c5, { task: 'Call the family', dueDate: '2026-12-22' });
  const e5 = c5.webUpdateTask_({ parameter: { id: c5.tasks.grid[1][0], task: 'Call the family', dueDate: '2026-12-22', gtList: 'L1' } });
  check('an existing task sent to Google from Edit: one copy, linked, and it says so', col(c5.tasks, 2, 'Google Task') === 'L1/G1' && c5.g.items['L1/G1'].title === 'Call the family' && /Google Tasks › /.test(e5.message), J([e5, c5.g.items]));
  c5.webUpdateTask_({ parameter: { id: c5.tasks.grid[1][0], task: 'Call the family', gtList: 'L1' } });
  check('…never twice', Object.keys(c5.g.items).length === 1);
  const d = c3.webDeleteTask_(c3.tasks.grid[1][0]);
  check('deleting removes the Google copy too', !c3.g.items['L1/G1'] && c3.tasks.grid.length === 1 && /Deleted here and in Google Tasks/.test(d.message), J(d));
  const c4 = ctx();
  add(c4, { task: 'Mine in VERA', dueDate: '2026-12-28', gtList: 'L1' });
  c4.g.items['L1/X9'] = { id: 'X9', title: 'Made in Google', status: 'needsAction' };
  const gl = c4.webGetGoogleTasks_();
  check('VERA’s copies don’t show twice in the Google list', gl.tasks.length === 1 && gl.tasks[0].title === 'Made in Google', J(gl.tasks.map(t => t.title)));
}

console.log('\nShow on Joint Chaos');
{
  const c = ctx();
  const r = add(c, { task: 'Change the air filter', dueDate: '2027-01-03', onCalendar: 'true' });
  const evId = col(c.tasks, 2, 'Calendar Event'), ev = c.cal.events[evId];
  check('an all-day "✦ ✅ <task>" on Joint Chaos on its due date', !!ev && ev.title === '✦ ✅ Change the air filter' && ev.date.toISOString().slice(0, 10) === '2027-01-03' && /Added by VERA\.$/.test(ev.desc) && col(c.tasks, 2, 'On Calendar') === true, J([evId, c.cal.events]));
  check('the reply says it went on Joint Chaos', /Added to Tasks and to AE&VV - Our Joint Chaos\./.test(r.message), J(r));
  const id = c.tasks.grid[1][0];
  let u = c.webUpdateTask_({ parameter: { id, task: 'Change the furnace filter', dueDate: '2027-01-10' } });
  check('a date or text edit moves the same event', Object.keys(c.cal.events).length === 1 && c.cal.events[evId].title === '✦ ✅ Change the furnace filter' && c.cal.events[evId].date.toISOString().slice(0, 10) === '2027-01-10' && /Moved on AE&VV/.test(u.message), J([u, c.cal.events]));
  u = c.webUpdateTask_({ parameter: { id, onCalendar: 'false' } });
  check('switching it Off takes the event off', !Object.keys(c.cal.events).length && col(c.tasks, 2, 'Calendar Event') === '' && /Taken off AE&VV/.test(u.message), J(u));
  c.webUpdateTask_({ parameter: { id, onCalendar: 'true' } });
  check('…and On puts it back', Object.keys(c.cal.events).length === 1);
  c.webCompleteTask_(id);
  check('done: the event comes off', !Object.keys(c.cal.events).length);
  const c2 = ctx();
  add(c2, { task: 'Water the plants', dueDate: '2026-12-22', onCalendar: 'true', recurring: 'Every Tue, Thu' });
  c2.webCompleteTask_(c2.tasks.grid[1][0]);
  const evs = Object.values(c2.cal.events);
  check('a repeating task’s next one gets its own event on its date', evs.length === 1 && evs[0].date.toISOString().slice(0, 10) === '2026-12-24' && col(c2.tasks, 3, 'On Calendar') === true, J(c2.cal.events));
  c2.webDeleteTask_(c2.tasks.grid[2][0]);
  check('deleting a task takes its event off', !Object.keys(c2.cal.events).length);
  const c3 = ctx();
  const r3 = add(c3, { task: 'Someday', onCalendar: 'true' });
  check('no due date: saved, and it says it needs one', r3.ok && !Object.keys(c3.cal.events).length && /needs a due date/.test(r3.warning), J(r3));
  const c4 = ctx({ noJoint: true });
  const r4 = add(c4, { task: 'Ask the landlord', dueDate: '2027-01-03', onCalendar: 'true' });
  check('no Joint Chaos: the task is saved, and the reply says the calendar part didn’t happen', r4.ok && c4.tasks.grid.length === 2 && /Not on the calendar: Couldn’t find the Joint Chaos calendar/.test(r4.warning), J(r4));
  const c5 = ctx();
  add(c5, { task: 'Pay HOA', dueDate: '2027-01-01', onCalendar: 'true' });
  c5.cal.events = {};
  const s = c5.tkCalSyncAll_();
  check('the nightly puts back an event deleted by hand', s.added === 1 && Object.values(c5.cal.events)[0].title === '✦ ✅ Pay HOA', J(s));
  c5.tasks.grid[1][3] = '2027-01-08';
  const s2 = c5.tkCalSyncAll_();
  check('…and moves one whose date was edited in the sheet', s2.moved === 1 && Object.values(c5.cal.events)[0].date.toISOString().slice(0, 10) === '2027-01-08', J(s2));
  const c6 = ctx();
  add(c6, { task: 'Not on the calendar', dueDate: '2027-01-01' });
  check('a task without the switch makes no event', !Object.keys(c6.cal.events).length && c6.tkCalSyncAll_().added === 0);
}

console.log('\nHome upkeep jobs');
{
  check('a job’s On Calendar carries to its Task', /function huCalFollow_\(tasks, row, c\)/.test(HU) && /var want = tkOn_\(c\['On Calendar'\]\);/.test(HU) && /huCalFollow_\(tasks, i \+ 2, c2\);/.test(HU) && /if \(newRow\) huCalFollow_\(tasks, newRow, c\);/.test(HU));
  check('the job form saves it, and the reply says so', /if \('onCalendar' in b\) set\('On Calendar'/.test(HU) && /'\. Its next Task shows on Joint Chaos' \+ \(time \? ', ' \+ huSlotText_\(time, mins\) : ', all day'\) \+ '\.'/.test(HU));
  const c = ctx();
  add(c, { task: 'Change the air filter', dueDate: '2027-01-03' });
  vm.runInContext(fnSrc(HU, 'huCalFollow_'), c);
  c.huCalFollow_(c.tasks, 2, { 'On Calendar': true });
  check('…which puts the Task on Joint Chaos', Object.values(c.cal.events).length === 1 && Object.values(c.cal.events)[0].title === '✦ ✅ Change the air filter');
  c.huCalFollow_(c.tasks, 2, { 'On Calendar': '' });
  check('…and off again when the job’s switch is off', !Object.keys(c.cal.events).length);
}

console.log('\nThe nightly and the routes');
{
  const NR = read('NightlyRunner.js');
  check('the nightly runs the three syncs after the chores reset', /S\('resetChoresByCadence_'[^\n]*\n\s*S\('chSyncTasks_'[^\n]*\n\s*S\('tkCalSyncAll_'[^\n]*\n\s*S\('gtSyncDone_'/.test(NR));
  check('google_task_lists is a route', /case 'google_task_lists':\s+return jsonOut_\(webGoogleTaskLists_\(\)\);/.test(WEB));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
