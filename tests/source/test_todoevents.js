// #304 To-do events → Tasks (TodoEvents.js): an upcoming all-day event whose title starts with a
// to-do word gets one Low flag: Make it a task (due that day; the event stays unless Remove is ticked),
// ✎ Edit first, or Not a to-do (remembered). Ahmed's calendars and Joint Chaos; never VERA's ✦
// events, timed events, birthdays, holidays or skipped calendars. A to-do naming Victoria becomes
// "Victoria: …" and stays on Joint Chaos. Invented titles and dates.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const J = JSON.stringify;

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n))
                             : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const pad = n => String(n).padStart(2, '0');
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmt = (d, tz, f) => f === 'EEE MMM d' ? DOW[d.getDay()] + ' ' + MON[d.getMonth()] + ' ' + d.getDate() : f.replace('yyyy', d.getFullYear()).replace('MM', pad(d.getMonth() + 1)).replace('dd', pad(d.getDate()));
const day = n => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n); return d; };

function ev(id, title, start, o) {
  o = o || {};
  const e = { id, title, start, deleted: false, getId: () => id, getTitle: () => title, getStartTime: () => start,
    isAllDayEvent: () => o.timed ? false : true, isRecurringEvent: () => !!o.series, deleteEvent: () => { if (o.failDelete) throw new Error('nope'); e.deleted = true; } };
  return e;
}
function cal(name, evs) { return { getName: () => name, getId: () => name + '@cal.test', getEvents: (a, b) => evs.filter(e => e.start >= a && e.start < b), getEventById: id => evs.find(e => e.id === id) || null }; }
function fakeFlags() {
  const HEAD = ['ID', 'Date', 'Source', 'Flag', 'Reason', 'Urgency', 'Acknowledged', 'Snoozed', 'Resolved', 'Key', 'Snoozed Until', 'Due'];
  const grid = [HEAD];
  return { grid, getLastRow: () => grid.length, getLastColumn: () => HEAD.length,
    getRange: (r, c, nr, nc) => ({ getValues: () => grid.slice(r - 1, r - 1 + (nr || 1)).map(x => { const o = []; for (let i = 0; i < (nc || 1); i++) o.push(x[c - 1 + i] == null ? '' : x[c - 1 + i]); return o; }),
      setValue: v => { grid[r - 1][c - 1] = v; } }) };
}
function ctx(cals, o) {
  o = o || {};
  const store = {}, flags = fakeFlags(), raised = [], tasks = [];
  const c = { String, Number, Math, Object, Date, JSON, Array, RegExp, isNaN, Logger: { log() {} },
    Session: { getScriptTimeZone: () => 'X' }, Utilities: { formatDate: fmt },
    CalendarApp: { getCalendarById: id => cals.find(x => x.getId() === id) || null },
    atCalendars_: () => cals.filter(x => (o.skip || []).indexOf(x.getName()) === -1),
    veraSharedCal_: () => cals.find(x => x.getName() === 'Joint Chaos') || null,
    getSpreadsheet: () => ({ getSheetByName: () => flags }),
    TABS: { FLAGS: 'Flags' }, FLAG_HEADERS: flags.grid[0],
    veraStoreGet_: k => (k in store ? store[k] : null), veraStoreSet_: (k, v) => { store[k] = String(v); return true; },
    veraNoteGet_: k => (k in store ? store[k] : null), veraNoteSet_: (k, v) => { store[k] = String(v); return true; },
    upsertKeyedFlags_: (sh, prefix, source, wanted) => { raised.push({ prefix, source, wanted }); Object.keys(wanted).forEach(k => { if (!flags.grid.some(r => r[9] === k)) flags.grid.push(['F' + flags.grid.length, '', source, wanted[k].flag, wanted[k].reason, wanted[k].urgency, 'No', '', 'No', k, '', wanted[k].due]); }); },
    webAddTask_: e => { if (o.taskFails) throw new Error('Tasks sheet not found'); tasks.push(e.parameter); return { ok: true, id: 'TASK-' + tasks.length }; },
  };
  c.__store = store; c.__flags = flags; c.__raised = raised; c.__tasks = tasks;
  vm.createContext(c);
  vm.runInContext(read('TodoEvents.js'), c);
  return c;
}
const resolved = (c, key) => c.__flags.grid.some(r => r[9] === key && r[8] === 'Yes');

console.log('\nwhat counts as a to-do');
{
  const c = ctx([]), m = t => c.teMatch_(t);
  check('"Bake or pick up a cake for Al" → his task, words kept', J(m('Bake or pick up a cake for Al')) === J({ task: 'Bake or pick up a cake for Al', who: 'Ahmed' }));
  check('the listed words, any case, two-word ones too', ['Buy milk', 'call the bank', 'Pick up dry cleaning', 'Drop off books', 'Book flights', 'Pay rent', 'Order filters', 'Return jacket', 'Send card', 'Email Sam', 'Schedule plumber', 'Cancel gym', 'Mail form', 'Submit claim', 'Fix the gate'].every(t => !!m(t)));
  check('not when the word only starts another word, or is in the middle', m('Payday') === null && m('Fixture list') === null && m('Booker prize night') === null && m('Lunch then buy milk') === null);
  check('never VERA’s own ✦ events', m('✦ ✅ Buy milk') === null);
  check('names Victoria → “Victoria: …” without her name', J(m('Renew Victoria’s passport')) === J({ task: 'Victoria: Renew passport', who: 'Victoria' }) && m('Call the dentist for Vic').task === 'Victoria: Call the dentist', J(m('Call the dentist for Vic')));
}

console.log('\nthe nightly look');
{
  const A = cal('Ahmed', [
    ev('E1', 'Bake or pick up a cake for Al', day(3)),
    ev('E2', 'Call with Sam', day(2), { timed: true }),
    ev('E3', 'Buy milk', day(-2)),
    ev('E4', 'Renew car registration', day(40)),
    ev('E5', 'Dinner at Lia’s', day(4)),
    ev('E6', '✦ ✅ Pay rent', day(5))]);
  const JC = cal('Joint Chaos', [ev('E7', 'Renew Victoria’s passport', day(10))]);
  const B = cal('Birthdays', [ev('E8', 'Call Mom (birthday)', day(6))]);
  const S = cal('Work', [ev('E9', 'Submit expenses', day(6))]);
  const c = ctx([A, JC, B, S], { skip: ['Work'] });
  const r = c.teScan_(), keys = Object.keys(c.__raised[0].wanted);
  check('only upcoming all-day to-dos on his calendars and Joint Chaos', r.flags === 2 && J(keys) === '["TODOEV|E1","TODOEV|E7"]', J(keys));
  const w = c.__raised[0].wanted['TODOEV|E1'];
  check('a Low flag in Tasks, due that day, saying the event stays', c.__raised[0].source === 'Tasks' && w.urgency === 'Low' && w.flag === '✅ Looks like a to-do: “Bake or pick up a cake for Al”' && /The event stays unless you tick Remove\./.test(w.reason) && /^\d{4}-\d{2}-\d{2}$/.test(w.due));
  check('the card info', J(c.teFlagInfo_('TODOEV|E7')) === J({ title: 'Renew Victoria’s passport', task: 'Victoria: Renew passport', who: 'Victoria', date: c.__raised[0].wanted['TODOEV|E7'].due, calName: 'Joint Chaos' }));
  check('not a to-do: remembered, flag resolved, not asked again', c.webTodoEventSkip_({ id: 'TODOEV|E1' }).ok && resolved(c, 'TODOEV|E1') && (c.teScan_(), !('TODOEV|E1' in c.__raised[1].wanted)));
}

console.log('\nmaking the task');
{
  const mk = () => {
    const A = cal('Ahmed', [ev('E1', 'Bake or pick up a cake for Al', day(3)), ev('E3', 'Pay water bill', day(5), { series: true })]);
    const JC = cal('Joint Chaos', [ev('E7', 'Renew Victoria’s passport', day(10)), ev('E8', 'Buy paint', day(8))]);
    const c = ctx([A, JC]); c.teScan_(); return { c, A, JC };
  };
  let { c, A } = mk();
  const r = c.webTodoEventTask_({ id: 'TODOEV|E1' });
  const t = c.__tasks[0];
  check('kept by default: a task due that day, the event stays, no Joint Chaos copy', r.ok && t.task === 'Bake or pick up a cake for Al' && t.dueDate === fmt(day(3), '', 'yyyy-MM-dd') && t.onCalendar === '' && !A.getEventById('E1').deleted && resolved(c, 'TODOEV|E1'), J(t));
  check('the message says what happened', /^Made “Bake or pick up a cake for Al” a task, due \w{3} \w{3} \d+\. The event stays on Ahmed\.$/.test(r.message), r.message);
  check('the task notes where it came from', /From the calendar: Ahmed \(Bake or pick up a cake for Al\)/.test(t.notes));
  ({ c, A } = mk());
  const r2 = c.webTodoEventTask_({ id: 'TODOEV|E1', remove: 'true', task: 'Pick up cake for Al' });
  check('Remove ticked, from his calendar: event gone, edited words used, no Joint Chaos copy', r2.ok && A.getEventById('E1').deleted && c.__tasks[0].task === 'Pick up cake for Al' && c.__tasks[0].onCalendar === '' && /Removed the event from Ahmed\.$/.test(r2.message), r2.message);
  let JC; ({ c, JC } = mk());
  const r3 = c.webTodoEventTask_({ id: 'TODOEV|E8', remove: 'true' });
  check('removed from Joint Chaos: the task shows there instead', JC.getEventById('E8').deleted && c.__tasks[0].onCalendar === 'true' && /the task shows on Joint Chaos instead/.test(r3.message), r3.message);
  ({ c, JC } = mk());
  const r4 = c.webTodoEventTask_({ id: 'TODOEV|E7' });
  check('Victoria’s, kept: “Victoria: …”, still on Joint Chaos once (the event)', c.__tasks[0].task === 'Victoria: Renew passport' && c.__tasks[0].onCalendar === '' && !JC.getEventById('E7').deleted && /stays on Joint Chaos/.test(r4.message), r4.message);
  ({ c, A } = mk());
  const r5 = c.webTodoEventTask_({ id: 'TODOEV|E3', remove: 'true' });
  check('a repeating event is never deleted, and it says so', !A.getEventById('E3').deleted && c.__tasks.length === 1 && /It repeats, so the event stays on Ahmed\./.test(r5.message), r5.message);
  const bad = ctx([cal('Ahmed', [ev('E1', 'Buy milk', day(2))])], { taskFails: true }); bad.teScan_();
  const r6 = bad.webTodoEventTask_({ id: 'TODOEV|E1', remove: 'true' });
  check('the task couldn’t be saved: the event is untouched, the flag stays open', !r6.ok && /Couldn’t add the task/.test(r6.error) && !bad.CalendarApp.getCalendarById('Ahmed@cal.test').getEventById('E1').deleted && !resolved(bad, 'TODOEV|E1'), J(r6));
  ({ c } = mk());
  check('an = at the start is refused; a gone suggestion explains', !c.webTodoEventTask_({ id: 'TODOEV|E1', task: '=1+1' }).ok && /next nightly run/.test(c.webTodoEventTask_({ id: 'TODOEV|NOPE' }).error));
}

console.log('\nwired in');
{
  const WA = read('WebApp.js'), NR = read('NightlyRunner.js'), FT = read('FlagsTasks.js'), app = read('docs/app.js');
  check('routes', /case 'todo_event_task':\s+return jsonOut_\(webTodoEventTask_\(e\.parameter\)\)/.test(WA) && /case 'todo_event_skip':\s+return jsonOut_\(webTodoEventSkip_\(e\.parameter\)\)/.test(WA));
  check('the flags carry the card info', /f\.key\.indexOf\('TODOEV\|'\) === 0 && !f\.resolved\) \{ var ti = teFlagInfo_\(f\.key\); if \(ti\) f\.todoEvent = ti;/.test(WA));
  check('run nightly, after loose titles', /S\('atScan_'[^\n]*\n\s+S\('teScan_', 3, function\(\) \{ teScan_\(\); \}\)/.test(NR));
  check('its flag says how it clears', /prefix: 'TODOEV\|',\s+clears: 'Clears once it’s made a task, or marked not a to-do\.'/.test(FT));
  check('the card: Make it a task (with Remove), ✎ Edit first, Not a to-do', /onAction\('todo_event_task',flag\.key,null,null,null,\{task:tdEdit!=null\?tdEdit:todo\.task,remove:tdRemove\?'true':''\}\)/.test(app) && /'✎ Edit first'\),\n\s+main==='todo'&&h\("button",\{className:"btn btn-todo-skip"/.test(app) && /'Remove the calendar event'/.test(app) && /React\.useState\(false\);\n/.test(app.slice(app.indexOf('var todo=!isDone'), app.indexOf('var todo=!isDone') + 300)));
  check('the toast shows the server’s words', /todo_event_task:res&&res\.message\?res\.message:'✓ Task made'/.test(app));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
