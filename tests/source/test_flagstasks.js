// The Flags and Tasks tabs' server side (FlagsTasks.js and the routes in WebApp.js):
//  - automatic flags: every prefix a nightly check keeps (upsertKeyedFlags_) is known,
//    with what clears it; Resolve works on every flag (#258);
//  - the Flags read returns Due, Escalated, automatic and what clears it;
//  - snooze to a date (tomorrow at the earliest, a year at most) or for days;
//  - a task made from a flag (its ID in "Flagged", the flag's text and Due), once;
//  - checking it off stamps "Completed" and resolves a one-off flag, leaves an automatic one;
//  - Done this week, Reopen; every whole-row task write is the new width.
// Invented flags and tasks.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const FT = read('FlagsTasks.js'), WEB = read('WebApp.js'), CODE = read('Code.js'), TASKS = read('Tasks.js'), SETTINGS = read('Settings.js');

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n))
                             : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
function fn(src, name) {
  const start = src.indexOf('function ' + name + '(');
  if (start === -1) throw new Error('not found: ' + name);
  let depth = 0;
  for (let j = src.indexOf('{', start); j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}' && --depth === 0) return src.slice(start, j + 1);
  }
  throw new Error('unbalanced: ' + name);
}
const arr = n => JSON.parse(CODE.match(new RegExp('const ' + n + '\\s*=\\s*(\\[[^\\]]*\\]);'))[1].replace(/'/g, '"'));
const FLAG_HEADERS = arr('FLAG_HEADERS'), TASK_HEADERS = arr('TASK_HEADERS'), IDEA_HEADERS = arr('IDEA_HEADERS');
const TODAY = '2027-03-10';

// A sheet over rows (row 1 is the header), recording writes.
function sheet(name, header, rows) {
  const all = [header.slice()].concat(rows.map(r => r.slice()));
  const writes = [];
  const cell = (r, c) => { while (all.length < r) all.push([]); const row = all[r - 1]; while (row.length < c) row.push(''); return row; };
  return { _all: all, _writes: writes, getName: () => name,
    getLastRow: () => all.length, getLastColumn: () => header.length, getMaxColumns: () => 26,
    getRange: (r, c, nr, nc) => ({
      getValues: () => { const out = []; for (let i = 0; i < (nr || 1); i++) { const row = all[r - 1 + i] || []; const o = []; for (let k = 0; k < (nc || 1); k++) o.push(row[c - 1 + k] === undefined ? '' : row[c - 1 + k]); out.push(o); } return out; },
      getValue: () => { const row = all[r - 1] || []; return row[c - 1] === undefined ? '' : row[c - 1]; },
      setValue: v => { cell(r, c)[c - 1] = v; writes.push([r, c, v]); },
      setValues: v => { v.forEach((row, i) => row.forEach((x, k) => { cell(r + i, c + k)[c - 1 + k] = x; })); writes.push([r, c, v]); },
    }),
    deleteRow: r => { all.splice(r - 1, 1); writes.push(['delete', r]); },
    appendRow: row => { all.push(row.slice()); writes.push(['append', row]); } };
}
const flagRow = (o) => FLAG_HEADERS.map(h => ({ ID: o.id, Date: o.date || '2027-03-01', Source: o.source || 'Finance', Flag: o.flag || 'A flag', Reason: o.reason || '', Urgency: o.urgency || 'Low',
  Acknowledged: o.ack || 'No', 'Snoozed Until': o.snoozed || '', Resolved: o.resolved || 'No', Key: o.key || '', Escalated: o.escalated || '', Due: o.due || '' })[h]);
const taskRow = (o) => [o.id, o.task || 'A task', o.added || '2027-03-01', o.due || '', o.status || 'Open', o.recurring || '', o.notes || '', o.flagged || '', o.completed || ''];

function ctx(flags, tasks, ideas) {
  const sheets = { Flags: sheet('Flags', FLAG_HEADERS, flags || []), Tasks: sheet('Tasks', TASK_HEADERS, tasks || []), Ideas: sheet('Ideas', IDEA_HEADERS, ideas || []) };
  const c = { String, Number, Object, Array, Date, Math, JSON, RegExp, isNaN, parseInt, Error, Set,
    Logger: { log: () => {} }, Session: { getScriptTimeZone: () => 'UTC' },
    Utilities: { formatDate: (d, tz, f) => { const iso = new Date(d).toISOString(); return f === 'yyyyMMdd' ? '20270310' : f === 'yyyy-MM-dd' ? TODAY : iso; } },
    TABS: { FLAGS: 'Flags', TASKS: 'Tasks', IDEAS: 'Ideas' }, FLAG_HEADERS, TASK_HEADERS, IDEA_HEADERS,
    getSpreadsheet: () => ({ getSheetByName: n => sheets[n] || null }),
    veraLocked_: f => f(), recordFlagOutcome_: () => {}, getConfigValues: () => ({}),
    _sheets: sheets };
  vm.createContext(c);
  vm.runInContext(FT, c);
  ['findFlagRow_', 'findTaskRow_', 'webAcknowledge_', 'webSnooze_', 'webResolve_', 'webGetFlags_', 'webCompleteTask_', 'webDeleteTask_', 'webAddTask_', 'webUpdateTask_', 'webGetTasks_',
   'webAddIdea_', 'ideaAppend_', 'computeNextDueDate_', 'parseCadence_', 'cadenceProblem_', 'addMonthsClamped_', 'isWeekdayAnchored_', 'parseDayOfWeek_', 'nextWeekday_', 'formatDateVal_'].forEach(n => { try { vm.runInContext(fn(WEB, n), c); } catch (e) { if (n !== 'formatDateVal_') throw e; } });
  if (typeof c.formatDateVal_ !== 'function') c.formatDateVal_ = v => String(v || '');
  vm.runInContext('var DAY_NAMES_ = ["sunday","monday","tuesday","wednesday","thursday","friday","saturday"];', c);
  vm.runInContext(fn(CODE, 'flagDueCell_'), c);
  vm.runInContext(fn(SETTINGS, 'veraNextSeqId_'), c);
  ['getOpenTasks', 'parseFlexibleDate'].forEach(n => vm.runInContext(fn(TASKS, n), c));
  return c;
}

console.log('\nautomatic flags');
{
  const c = ctx();
  // Every prefix passed to upsertKeyedFlags_ anywhere, by literal or by constant.
  const files = fs.readdirSync(ROOT).filter(f => f.endsWith('.js'));
  const consts = {};
  files.forEach(f => { const s = read(f); let m; const re = /\b([A-Z][A-Z_]*_)\s*=\s*'([^']+)'/g; while ((m = re.exec(s))) consts[m[1]] = m[2]; });
  const prefixes = [], unknown = [];
  files.forEach(f => {
    const s = read(f); let m; const re = /upsertKeyedFlags_\(\s*\w+\s*,\s*('([^']*)'|([A-Z_]+_))/g;
    while ((m = re.exec(s))) { const p = m[2] !== undefined ? m[2] : consts[m[3]]; if (p === undefined) unknown.push(f + ':' + m[3]); else prefixes.push(p); }
  });
  const missing = prefixes.filter(p => !c.flagAutoOf_(p + 'x'));
  check('every prefix a nightly check keeps is known as automatic (' + new Set(prefixes).size + ')', prefixes.length >= 15 && !missing.length && !unknown.length, J({ missing, unknown }));
  check('…and each says what clears it', c.AUTO_FLAG_KINDS_.every(k => /^Clears /.test(k.clears)));
  check('a one-off key, or none, is not automatic', !c.flagAutoOf_('water_bill_nov') && !c.flagAutoOf_('') && !c.flagAutoOf_(null));
  check('a vehicle renewal is', !!c.flagAutoOf_('vehicle_renewal_VEH-1_service_2027-03-08'));
}

console.log('\nResolve, Snooze and the read');
{
  const flags = [flagRow({ id: 'F1', key: 'vehicle_renewal_VEH-1_service_2027-03-08', due: '2027-03-08', escalated: '3d' }), flagRow({ id: 'F2', key: 'water_bill_nov' }), flagRow({ id: 'F3' })];
  let c = ctx(flags);
  const r1 = c.webResolve_('F1');
  check('Resolve on an automatic flag resolves it too (#258: its check keeps it quiet, FlagQuiet.js)', r1.ok === true && c._sheets.Flags._all[1][8] === 'Yes', J(r1));
  const r2 = c.webResolve_('F2');
  check('a one-off flag still resolves', r2.ok === true && c._sheets.Flags._all[2][8] === 'Yes');
  const got = c.webGetFlags_({ parameter: {} }).flags;
  const f1 = got.find(f => f.id === 'F1');
  check('the read: due, escalated, automatic and what clears it', f1.due === '2027-03-08' && f1.escalated === '3d' && f1.auto === true && /Clears once/.test(f1.clears), J(f1));
  check('…a one-off flag: not automatic, nothing to clear', got.find(f => f.id === 'F3').auto === false && got.find(f => f.id === 'F3').clears === '');
  c = ctx(flags);
  let s = c.webSnooze_('F2', null, '2027-03-15');
  check('snooze until a date', s.ok !== false && s.snoozedUntil === '2027-03-15' && c._sheets.Flags._all[2][7] === '2027-03-15', J(s));
  s = c.webSnooze_('F2', 2);
  check('…or for days, as before', s.snoozedUntil === '2027-03-12');
  check('…2 days when nothing is said', c.webSnooze_('F2').snoozedUntil === '2027-03-12');
  check('today or earlier is refused', c.webSnooze_('F2', null, TODAY).ok === false && c.webSnooze_('F2', null, '2027-03-01').ok === false);
  check('more than a year out is refused', c.webSnooze_('F2', null, '2028-03-10').ok === false && c.webSnooze_('F2', null, '2028-03-09').ok !== false);
  check('a non-date is refused', c.webSnooze_('F2', null, 'Monday').ok === false && c.webSnooze_('F2', null, '2027-04-31').ok === false && /must be a date/.test(c.webSnooze_('F2', null, '2027-04-31').error));
  check('days are capped at a year', c.flagSnoozeUntil_('', 9999, TODAY).until === '2028-03-09');
}

console.log('\na task made from a flag');
{
  const flags = [flagRow({ id: 'F1', flag: 'Water bill not marked paid', key: 'water_bill_nov', due: '2027-03-14' }), flagRow({ id: 'F2', flag: 'Service the Civic', key: 'vehicle_renewal_VEH-1_service_2027-03-08' })];
  let c = ctx(flags, [taskRow({ id: 'TASK-20270310-01', task: 'Something else' })]);
  const r = c.webFlagToTask_({ id: 'F1' });
  const row = c._sheets.Tasks._all[2];
  check('it takes the flag’s text and Due, and keeps the flag’s ID in Flagged', r.ok && r.created && row[1] === 'Water bill not marked paid' && row[3] === '2027-03-14' && row[7] === 'F1' && row[4] === 'Open', J(row));
  check('…the next ID of the day, a whole row of the new width', r.id === 'TASK-20270310-02' && c._sheets.Tasks._writes.some(w => Array.isArray(w[2]) && w[2][0].length === TASK_HEADERS.length));
  const again = c.webFlagToTask_({ id: 'F1' });
  check('asked again, the same open task, not a second', again.ok && again.existing && again.id === r.id && c._sheets.Tasks._all.length === 3);
  check('an unknown flag is refused', c.webFlagToTask_({ id: 'F9' }).ok === false);
  check('the task shows its flag on the Tasks tab', (() => { const t = c.webGetTasks_().tasks.find(x => x.id === r.id); return t && t.flag && t.flag.flag === 'Water bill not marked paid' && t.flag.resolved === false; })());
  // check it off
  let done = c.webCompleteTask_(r.id);
  check('checking it off stamps the day', c._sheets.Tasks._all[2][8] === TODAY && c._sheets.Tasks._all[2][4] === 'Done', J(c._sheets.Tasks._all[2]));
  check('…and resolves a one-off flag', done.flag === 'resolved' && c._sheets.Flags._all[1][8] === 'Yes', J(done));
  c.webFlagToTask_({ id: 'F2' });
  const autoTask = c._sheets.Tasks._all[c._sheets.Tasks._all.length - 1][0];
  done = c.webCompleteTask_(autoTask);
  check('an automatic flag is left for its check', done.flag === 'left' && c._sheets.Flags._all[2][8] === 'No', J(done));
  check('a task with no flag says nothing about one', c.webCompleteTask_('TASK-20270310-01').flag === '');
  check('the Completed header is labelled on an older tab', c._sheets.Tasks._all[0][8] === 'Completed');
  // recurring
  c = ctx([], [taskRow({ id: 'T-R', task: 'Water plants', due: '2027-03-09', recurring: 'Weekly' })]);
  done = c.webCompleteTask_('T-R');
  const next = c._sheets.Tasks._all[2];
  check('a recurring task’s next one is a whole row of the new width', done.recurring && next && next.length >= TASK_HEADERS.length && next[4] === 'Open' && next[8] === '', J(next));
}

console.log('\na flag and its Task: one item, one place');
{
  const tasks = [
    { id: 'T1', title: 'Change billing to shared checking for AMEX Gold', due: '2027-03-17', done: false },
    { id: 'T2', title: 'Pay rent', due: '2027-03-01', done: true, completed: '2027-03-01' },
    { id: 'T3', title: 'Renew passport', due: '', done: true, completed: '2027-01-02' },
    { id: 'T4', title: 'Call the bank', due: '2027-03-12', done: false, flagged: 'F9' },
    { id: 'T5', title: 'Book dentist', done: false }, { id: 'T6', title: 'book dentist', done: false }];
  const c = ctx([], []);
  const L = (f) => c.ftLinkTask_(f, tasks, TODAY);
  const amex = L({ id: 'F1', flag: 'Change AMEX Gold billing to shared checking — due Dec 17', reason: "Task 'Change billing to shared checking for AMEX Gold' is due Mar 17 and you leave today." });
  check('a flag that names its Task in quotes is linked to it, with the due date', amex && amex.id === 'T1' && amex.due === '2027-03-17' && amex.done === false, J(amex));
  check('…“curly” and ‘curly’ quotes too, ignoring case', (L({ id: 'F2', flag: 'x', reason: '“change billing to shared checking for amex gold” is due' }) || {}).id === 'T1' && (L({ id: 'F2', flag: '‘Pay rent’ is late' }) || {}).id === 'T2');
  check('an apostrophe doesn’t swallow the quote', (L({ id: 'F3', flag: "Ahmed's reminder", reason: "Task 'Pay rent' is late" }) || {}).id === 'T2');
  check('a Task made from the flag wins, even if another is named', (L({ id: 'F9', flag: "'Pay rent' and more" }) || {}).id === 'T4');
  check('a Task done more than 30 days ago doesn’t count', L({ id: 'F4', flag: "'Renew passport' soon" }) === null);
  check('a name two Tasks share links neither', L({ id: 'F5', flag: "'Book dentist' this week" }) === null);
  check('a title merely mentioned, not quoted, isn’t a link', L({ id: 'F6', flag: 'Pay rent before you travel' }) === null);
  check('a done Task is linked as done', (L({ id: 'F7', flag: "'Pay rent' was due" }) || {}).done === true);
  const r = ctx([flagRow({ id: 'F1', flag: 'Change AMEX Gold billing', reason: "Task 'Change billing to shared checking for AMEX Gold' is due" }), flagRow({ id: 'F2', flag: 'Something else' })],
                [taskRow({ id: 'TASK-1', task: 'Change billing to shared checking for AMEX Gold', due: '2027-03-17' })]).webGetFlags_({ parameter: {} });
  const f1 = r.flags.find(f => f.id === 'F1'), f2 = r.flags.find(f => f.id === 'F2');
  check('the Flags read carries each flag’s Task', f1.task && f1.task.id === 'TASK-1' && f1.task.due === '2027-03-17' && !f2.task, J(f1.task));
  const d = ctx([flagRow({ id: 'F1', flag: 'Change AMEX Gold billing', reason: "Task 'Change billing to shared checking for AMEX Gold' is due" }), flagRow({ id: 'F2', flag: "'Change billing to shared checking for AMEX Gold' check", key: 'MEALPREP|x' })],
                [taskRow({ id: 'TASK-1', task: 'Change billing to shared checking for AMEX Gold', due: '2027-03-17' })]);
  const done = d.webCompleteTask_('TASK-1');
  check('ticking the Task resolves the one-off flag that names it', done.flag === 'resolved' && d._sheets.Flags._all[1][8] === 'Yes', J(done));
  check('…but not an automatic flag', d._sheets.Flags._all[2][8] !== 'Yes');
  const rows = [['F1', '', 'Finance', 'Change AMEX Gold billing', "Task 'Change billing to shared checking for AMEX Gold' is due"], ['F9', '', 'General', 'Something', '']];
  check('a Task a flag in the email covers isn’t listed again', c.ftCoveredByFlag_({ task: 'Change billing to shared checking for AMEX Gold' }, rows) && c.ftCoveredByFlag_({ task: 'Other', flagId: 'F9' }, rows) && !c.ftCoveredByFlag_({ task: 'Other' }, rows));
  check('the morning email skips covered Tasks, overdue and due today', /taskList\.filter\(function\(t\) \{ return t\.isOverdue && !\(out && out\.covers && out\.covers\(t\)\); \}\)/.test(CODE) && /t\.daysUntilDue === 0 && !meOut\.covers\(t\)/.test(CODE) && /meOut\.covers = function\(t\) \{ return \(!!meTrip && meIsHomeChore_\(t\)\) \|\| \(typeof ftCoveredByFlag_ === 'function' && ftCoveredByFlag_\(t, typeof surfaced !== 'undefined' \? surfaced : \[\]\)\); \};/.test(CODE));
}

console.log('\na flag kept as an idea');
{
  const c = ctx([flagRow({ id: 'F1', source: 'Home', flag: 'Think about a smart garden', reason: 'Spring planting starts in March' }), flagRow({ id: 'F2', source: 'Calendar', flag: 'Learn to sail' })],
                [], [['IDEA-20270310-01', '2027-03-10', 'Older idea', 'General', '', '', 'New']]);
  const r = c.webFlagToIdea_({ id: 'F1' });
  const ideas = c._sheets.Ideas._all;
  const row = ideas[ideas.length - 1];
  check('it adds an idea with the flag’s text, a new ID, today and New', r.ok && r.created && r.id === 'IDEA-20270310-02' && row[0] === r.id && row[1] === TODAY && row[2] === 'Think about a smart garden' && row[6] === 'New', J(row));
  check('…filed under the flag’s area, with its reason and where it came from', row[3] === 'Home' && row[5] === 'Spring planting starts in March (from flag F1, ' + TODAY + ')', J(row));
  check('…and the flag is resolved', c._sheets.Flags._all[1][8] === 'Yes' && r.resolved === true);
  const again = c.webFlagToIdea_({ id: 'F1' });
  check('a second tap adds nothing and returns the same idea', again.ok && again.existing && again.id === r.id && c._sheets.Ideas._all.length === ideas.length, J(again));
  const g = c.webFlagToIdea_({ id: 'F2' });
  const gr = c._sheets.Ideas._all[c._sheets.Ideas._all.length - 1];
  check('an area Ideas doesn’t have becomes General; no reason, just where it came from', g.created && gr[3] === 'General' && gr[5] === '(from flag F2, ' + TODAY + ')', J(gr));
  check('flag F1 isn’t mistaken for an idea kept from F12', (function() { const d = ctx([flagRow({ id: 'F1', flag: 'Another' })], [], [['IDEA-1', '', 'x', 'General', '', '(from flag F12, 2027-03-01)', 'New']]); return d.webFlagToIdea_({ id: 'F1' }).created === true; })());
  check('an unknown flag is refused', c.webFlagToIdea_({ id: 'F9' }).ok === false);
  check('the areas', c.ftIdeaCategory_('Finance') === 'Finance' && c.ftIdeaCategory_('Health') === 'Health' && c.ftIdeaCategory_('Career') === 'Career' && c.ftIdeaCategory_('Travel') === 'Travel' && c.ftIdeaCategory_('Home Front') === 'Home' && c.ftIdeaCategory_('') === 'General');
  const a = c.webAddIdea_({ parameter: { idea: ' Plant tomatoes ', category: 'Home', tags: 'garden', notes: 'by May' } });
  const ar = c._sheets.Ideas._all[c._sheets.Ideas._all.length - 1];
  check('add_idea still writes the same row through the shared writer', a.ok && a.action === 'created' && ar[2] === 'Plant tomatoes' && ar[3] === 'Home' && ar[4] === 'garden' && ar[5] === 'by May' && ar[6] === 'New' && /^IDEA-20270310-0\d$/.test(a.id), J(ar));
  check('the route', /case 'flag_to_idea':\s+return jsonOut_\(webFlagToIdea_\(e\.parameter\)\);/.test(WEB));
}

console.log('\na flag saved as a note');
{
  const mk = (notes) => { const c = ctx([flagRow({ id: 'F1', source: 'Travel', flag: 'Lisbon: ferry times change in May', reason: 'From the trip email' }), flagRow({ id: 'F2', source: 'Gym Tracker', flag: 'Try the climbing gym' })]);
    c.__notes = notes || []; c.__added = [];
    c.getNotesDocId_ = () => 'DOC'; c.readAllNotes_ = () => c.__notes;
    c.ntAdd_ = p => { c.__added.push(p); const id = 'N' + (c.__notes.length + 1); c.__notes.push({ id, title: p.title, content: p.content, category: p.category }); return id; };
    return c; };
  const c = mk();
  const r = c.webFlagToNote_({ id: 'F1' });
  const n = c.__added[0] || {};
  check('it saves a note: the flag’s text as the title, its reason and where it came from', r.ok && r.created && n.title === 'Lisbon: ferry times change in May' && n.content === 'From the trip email\n\nFrom flag F1, ' + TODAY, JSON.stringify(n));
  check('…filed under the flag’s area, tagged flag', n.category === 'Travel' && n.tags === 'flag', JSON.stringify(n));
  check('…and the flag is resolved', c._sheets.Flags._all[1][8] === 'Yes' && r.resolved);
  const again = c.webFlagToNote_({ id: 'F1' });
  check('a second tap adds nothing and returns the same note', again.existing && again.id === r.id && c.__added.length === 1, JSON.stringify(again));
  c.webFlagToNote_({ id: 'F2' });
  check('an area Notes doesn’t have becomes General; no reason, just where it came from', c.__added[1].category === 'General' && c.__added[1].content === 'From flag F2, ' + TODAY, JSON.stringify(c.__added[1]));
  const d = mk([{ id: 'N9', title: 'x', content: 'From flag F12, 2027-03-01' }]);
  check('flag F1 isn’t mistaken for a note kept from F12', d.webFlagToNote_({ id: 'F1' }).created === true);
  check('an unknown flag is refused', c.webFlagToNote_({ id: 'F9' }).ok === false);
  check('the route, owner only like add_note', /case 'flag_to_note':\s+return jsonOut_\(peopleOwnerOnly_\(\) \|\| webFlagToNote_\(e\.parameter\)\);/.test(WEB));
}

console.log('\nDone this week, Reopen, Delete');
{
  const rows = [taskRow({ id: 'A', task: 'Today', status: 'Done', completed: TODAY }), taskRow({ id: 'B', task: 'Six days ago', status: 'Done', completed: '2027-03-04' }),
    taskRow({ id: 'C', task: 'Seven days ago', status: 'Done', completed: '2027-03-03' }), taskRow({ id: 'D', task: 'Open', status: 'Open' }),
    taskRow({ id: 'E', task: 'Done long ago, no day', status: 'Done' }), taskRow({ id: 'F', task: 'Cancelled', status: 'Cancelled', completed: TODAY })];
  const c = ctx([], rows);
  const week = c.webGetTasks_().doneThisWeek;
  check('the last 7 days, newest first; nothing open, undated or cancelled', J(week.map(t => t.id)) === J(['A', 'B']), J(week));
  const r = c.webReopenTask_('A');
  check('Reopen: Open again, its day cleared', r.ok && c._sheets.Tasks._all[1][4] === 'Open' && c._sheets.Tasks._all[1][8] === '');
  check('…an unknown task is refused', c.webReopenTask_('Z').ok === false);
  c.webDeleteTask_('D');
  check('Delete removes the row (the existing route)', !c._sheets.Tasks._all.some(rw => rw[0] === 'D'));
}

console.log('\nthe shape of the Tasks tab');
{
  check('TASK_HEADERS ends in Flagged, Completed', TASK_HEADERS.slice(-2).join() === 'Flagged,Completed');
  const files = fs.readdirSync(ROOT).filter(f => f.endsWith('.js'));
  const short = [];
  files.forEach(f => { const s = read(f); let m; const re = /TASK_HEADERS\.length\)\s*\.setValues\(\[\[?([^\]]*)\]/g;
    while ((m = re.exec(s))) { let depth = 0, n = m[1].trim() ? 1 : 0; for (const ch of m[1]) { if (ch === '(') depth++; else if (ch === ')') depth--; else if (ch === ',' && depth === 0) n++; } if (m[1].trim() && n && n !== TASK_HEADERS.length && !/^row$/.test(m[1].trim())) short.push(f + ': ' + n); } });
  check('every whole-row task write has ' + TASK_HEADERS.length + ' values', !short.length, short.join(', '));
  check('the add route writes the new width', /\.setValues\(\[\[id, taskText, addedStr, dueDate, 'Open', recurring, notes, '', ''\]\]\);/.test(WEB));
  check('the routes', /case 'flag_to_task':\s+return jsonOut_\(webFlagToTask_\(e\.parameter\)\);/.test(WEB) && /case 'reopen_task':\s+return jsonOut_\(webReopenTask_\(id\)\);/.test(WEB)
    && /case 'snooze':\s+return jsonOut_\(webSnooze_\(id, days, e\.parameter\.until\)\);/.test(WEB));
}

console.log('\ntask IDs never repeat');
{
  // Today's 02 was deleted and 03 is still there: counting rows would hand out 03 again.
  const c = ctx([], [taskRow({ id: 'TASK-20270310-01' }), taskRow({ id: 'TASK-20270310-03', task: 'Water plants', recurring: 'Weekly', due: '2027-03-12' })]);
  const added = c.webAddTask_({ parameter: { task: 'New one' } });
  check('a new task takes one past the highest number used today, not a count of rows', added.id === 'TASK-20270310-04', added.id);
  const done = c.webCompleteTask_('TASK-20270310-03');
  check('…and so does the next copy of a recurring task', done.recurring && done.nextTaskId === 'TASK-20270310-05', JSON.stringify(done));
  const ids = c._sheets.Tasks._all.slice(1).map(r => r[0]);
  check('no two rows share an ID', new Set(ids).size === ids.length, JSON.stringify(ids));
  const fromFlag = ctx([flagRow({ id: 'F1', flag: 'Do the thing' })], [taskRow({ id: 'TASK-20270310-07' })]).webFlagToTask_({ id: 'F1' });
  check('a task made from a flag too', fromFlag.id === 'TASK-20270310-08', fromFlag.id);
  const src = WEB + FT;
  check('every task ID comes from taskNextId_, under the lock', !/'TASK-' \+ (dateKey|dateStr) \+ '-' \+ String\(seq\)/.test(src) && (src.match(/taskNextId_\((sheet|taskSheet), (dateKey|dateStr|Utilities)/g) || []).length === 5
        && /const newId = veraLocked_\(function\(\) \{\n    const nid = taskNextId_\(sheet, dateKey\);/.test(WEB) && /const taskId = veraLocked_\(function\(\) \{\n    const id = taskNextId_\(sheet, dateStr\);/.test(WEB)
        && /const taskId = veraLocked_\(function\(\) \{\n    const id = taskNextId_\(taskSheet, dateStr\);/.test(WEB));
}

console.log('\nGoogle Tasks: completing keeps the title');
{
  const calls = [];
  const lists = [{ id: 'L-MY' }, { id: 'L-HOME' }];
  const g = { String, Object, JSON, Logger: { log: () => {} },
    Tasks: { Tasklists: { list: () => ({ items: lists }) },
      Tasks: { get: (l, id) => { calls.push(['get', l, id]); if (l === 'L-HOME' && id === 'T2') return { id }; throw new Error('Not Found'); },
               patch: (body, l, id) => { calls.push(['patch', JSON.stringify(body), l, id]); return {}; },
               update: (body, l, id) => { calls.push(['update', JSON.stringify(body), l, id]); return {}; } } } };
  vm.createContext(g);
  vm.runInContext(fn(WEB, 'webCompleteGoogleTask_'), g);
  const r = g.webCompleteGoogleTask_({ parameter: { id: 'T1', listId: 'L-HOME' } });
  check('it patches only the status, so the title, notes and due date stay', r.ok && JSON.stringify(calls) === JSON.stringify([['patch', '{"status":"completed"}', 'L-HOME', 'T1']]), JSON.stringify(calls));
  check('…never a whole-task update', !/Tasks\.Tasks\.update\(/.test(fn(WEB, 'webCompleteGoogleTask_')));
  calls.length = 0;
  const r2 = g.webCompleteGoogleTask_({ parameter: { id: 'T2' } });
  check('no list given: the list that holds it is found, not just the first', r2.ok && calls.filter(x => x[0] === 'patch').length === 1 && calls.filter(x => x[0] === 'patch')[0][2] === 'L-HOME', JSON.stringify(calls));
  const r3 = g.webCompleteGoogleTask_({ parameter: { id: 'T9' } });
  check('a task in no list: says so, writes nothing', r3.ok === false && /wasn’t found/.test(r3.error) && !calls.some(x => x[3] === 'T9'));
  check('the list comes back with each task, and the dashboard sends it', /listId:\s+t\.__listId,/.test(WEB) && /t\.__listId = list\.id;/.test(WEB)
        && /'complete_google_task',gt\.listId\?\{id,listId:gt\.listId\}:\{id\}/.test(read('docs/app.js')));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
