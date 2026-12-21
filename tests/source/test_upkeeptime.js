// An upkeep job's time slot: a home upkeep job (HomeUpkeep.js) can carry a Time and a Length.
// With a time, its Task's Joint Chaos event (TaskCalendar.js) is timed; without one it stays all
// day. Pins: reading times, lengths, the slot words, the event writer (made timed, made all day,
// moved between the two, kept when right), the save, and the form in both dashboards.
// Invented jobs and dates.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const J = JSON.stringify;

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n))
                             : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const extract = (src, name) => { const at = src.indexOf('function ' + name + '('); if (at === -1) return ''; const end = src.indexOf('\n}\n', at) + 3; return src.slice(at, end); };
const pad = n => String(n).padStart(2, '0');
const fmtLocal = (d, tz, f) => f.replace('yyyy', d.getFullYear()).replace('MM', pad(d.getMonth() + 1)).replace('dd', pad(d.getDate())).replace('HH', pad(d.getHours())).replace('mm', pad(d.getMinutes()));

const HU = read('HomeUpkeep.js');
const U = vm.createContext({ String, Number, Math, Object, Date, isNaN, Logger: { log() {} }, Session: { getScriptTimeZone: () => 'X' }, Utilities: { formatDate: fmtLocal } });
vm.runInContext(['huText_', 'huTime_', 'huLen_', 'huSlotText_'].map(f => extract(HU, f)).join('\n') + (HU.match(/var HU_LENGTHS_[^\n]*\nvar HU_LENGTH_DEFAULT_[^\n]*/) || [''])[0], U);

console.log('\nreading a time');
check('typed or picked times read as 24-hour', U.huTime_('10:00') === '10:00' && U.huTime_('9:5'.replace('5', '05')) === '09:05' && U.huTime_('10 AM') === '10:00' && U.huTime_('1:30 pm') === '13:30' && U.huTime_('12am') === '00:00' && U.huTime_('12:15 PM') === '12:15' && U.huTime_("'14:00") === '14:00');
check('blank or nonsense is no time', U.huTime_('') === '' && U.huTime_(null) === '' && U.huTime_('25:00') === '' && U.huTime_('soon') === '' && U.huTime_('10:75') === '');
check('a sheet time value reads in the script\'s zone', U.huTime_(new Date(2026, 0, 1, 15, 45)) === '15:45');
check('length: one of the picks, else 2 hours', U.huLen_(180) === 180 && U.huLen_('30') === 30 && U.huLen_('') === 120 && U.huLen_(7) === 120);
check('the slot in words', U.huSlotText_('10:00', 180) === '10:00 AM – 1:00 PM' && U.huSlotText_('11:30', 60) === '11:30 AM – 12:30 PM' && U.huSlotText_('23:00', 120) === '11:00 PM – 1:00 AM');

console.log('\nthe Joint Chaos event');
function fakeTasks(row) {
  const grid = [['ID', 'Task', 'Added Date', 'Due Date', 'Status', 'Recurring', 'Notes', 'Flagged', 'Completed', 'Google Task', 'On Calendar', 'Calendar Event'], row];
  return { grid, getLastColumn: () => 12, getRange: (r, c, nr, nc) => ({
    getValues: () => grid.slice(r - 1, r - 1 + (nr || 1)).map(x => { const o = []; for (let i = 0; i < (nc || 1); i++) o.push(x[c - 1 + i] == null ? '' : x[c - 1 + i]); return o; }),
    setValue: v => { grid[r - 1][c - 1] = v; } }) };
}
function fakeCal() {
  const evs = {}; let n = 0;
  const mk = (title, o) => { const id = 'EV' + (++n); const e = { id, title, allDay: !!o.day, start: o.start || o.day, end: o.end || null, moves: [],
    getId: () => id, getTitle: () => e.title, setTitle: t => { e.title = t; }, isAllDayEvent: () => e.allDay,
    getStartTime: () => e.start, getEndTime: () => e.end, getAllDayStartDate: () => e.start,
    setTime: (s, en) => { e.allDay = false; e.start = s; e.end = en; e.moves.push('time'); }, setAllDayDate: d => { e.allDay = true; e.start = d; e.end = null; e.moves.push('day'); },
    getColor: () => '7', setColor() {}, deleteEvent: () => { delete evs[id]; } }; evs[id] = e; return e; };
  return { evs, mk, getName: () => 'Joint Chaos', getEventById: id => evs[id] || null };
}
function tkCtx(slot) {
  const cal = fakeCal();
  const c = { String, Number, Math, Object, Date, isNaN, RegExp, Logger: { log() {} },
    Session: { getScriptTimeZone: () => 'X' }, Utilities: { formatDate: fmtLocal },
    veraTitle_: t => '✦ ' + t, veraSharedCal_: () => cal,
    veraCreateEvent_: (f, o) => ({ event: cal.mk(o.title, o) }), veraEventColor_: () => '7',
    chCol_: (sheet, name) => sheet.grid[0].indexOf(name),
    huSlotOfNotes_: () => c.__slot };
  c.__slot = slot; c.__cal = cal;
  vm.createContext(c);
  vm.runInContext(read('TaskCalendar.js'), c);
  return c;
}
const ROW = () => ['TASK-1', 'Window Cleaning - Sparkle Co', '2026-12-21', '2027-01-13', 'Open', '', 'VERA home upkeep:HM-A|ch_win (from Household › Homes › Upkeep)', '', '', '', true, ''];
{
  const c = tkCtx({ time: '10:00', minutes: 180 }), sh = fakeTasks(ROW());
  const r = c.tkCalSync_(sh, 2);
  const ev = Object.values(c.__cal.evs)[0];
  check('with a time: a timed event, 10:00 to 1:00 on the due day', r.calendar === 'added' && ev && !ev.allDay && fmtLocal(ev.start, '', 'yyyy-MM-dd HH:mm') === '2027-01-13 10:00' && fmtLocal(ev.end, '', 'HH:mm') === '13:00', J(r));
  check('…kept as it is on the next run', c.tkCalSync_(sh, 2).calendar === 'kept' && ev.moves.length === 0);
  c.__slot = { time: '09:00', minutes: 180 };
  check('a new time moves it', c.tkCalSync_(sh, 2).calendar === 'moved' && fmtLocal(ev.start, '', 'HH:mm') === '09:00' && ev.moves[0] === 'time');
  c.__slot = null;
  check('time cleared: back to all day', c.tkCalSync_(sh, 2).calendar === 'moved' && ev.allDay && ev.moves[1] === 'day' && c.tkCalSync_(sh, 2).calendar === 'kept');
}
{
  const c = tkCtx(null), sh = fakeTasks(ROW());
  c.tkCalSync_(sh, 2);
  const ev = Object.values(c.__cal.evs)[0];
  check('no time: all day, as before', ev && ev.allDay && fmtLocal(ev.start, '', 'yyyy-MM-dd') === '2027-01-13');
  c.__slot = { time: '14:00', minutes: 60 };
  check('a time added later turns it into a timed event', c.tkCalSync_(sh, 2).calendar === 'moved' && !ev.allDay && fmtLocal(ev.start, '', 'HH:mm') === '14:00' && fmtLocal(ev.end, '', 'HH:mm') === '15:00');
}

console.log('\nwiring');
{
  check('the slot comes from the job, read once a run', /var m = huText_\(notes\)\.match\(\/VERA home upkeep:/.test(HU) && /if \(!_huSlotCache_\) \{/.test(HU) && /_huSlotCache_ = null;\n\s*var s = huSyncTasks_\(\);/.test(HU));
  check('the save checks the time and keeps it as text, blank = all day', /if \(huText_\(b\.time\) && !time\) return \{ ok: false, error: 'That time doesn’t read as a time \(e\.g\. 10:00 AM\)\.' \};/.test(HU)
    && /if \('time' in b\) \{ set\('Time', time \? "'" \+ time : ''\); set\('Length', time \? mins : ''\); \}/.test(HU));
  check('…and says when it shows on Joint Chaos', /\(time \? ', ' \+ huSlotText_\(time, mins\) : ', all day'\)/.test(HU));
  check('the job list gives the form its time and length', /time: huTime_\(c\.Time\), length: huTime_\(c\.Time\) \? huLen_\(c\.Length\) : '',/.test(HU));
  const app = read('docs/app.js'), lite = read('docs/dashboard-lite.html');
  [['full', app], ['lite', lite]].forEach(([n, src]) => {
    check(n + ': the form has Time, and How long once there\'s a time', /input\('Time \(optional\)',f\.time\|\|'',function\(v\)\{setUf\(Object\.assign\(\{\},f,\{time:v,length:v\?\(f\.length\|\|120\):''\}\)\);\},\{type:'time',className:'hm-up-time'\}\)/.test(src)
      && /f\.time\?sel\('How long',String\(f\.length\|\|120\),HM_UP_LENS_/.test(src));
    check(n + ': the save sends them', /dueBy:f\.dueBy\|\|'',time:f\.time\|\|'',length:f\.time\?String\(f\.length\|\|120\):''\}/.test(src));
  });
  const lens = s => (s.match(/var HM_UP_LENS_=[^\n]*/) || [''])[0];
  check('the lengths match the server\'s, word for word in both dashboards', lens(app) && lens(app) === lens(lite) && J([...lens(app).matchAll(/\['(\d+)'/g)].map(m => +m[1])) === J(vm.runInContext('HU_LENGTHS_', U)));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
