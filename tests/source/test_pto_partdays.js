// Part vacation days (Dec 28). Harness from test_ptoyearend.js.
const fs = require('fs'), vm = require('vm');
const REPO = require('path').join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const PTO = fs.readFileSync(ROOT + '/PTO.js', 'utf8');

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n))
                             : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));

function extractFn(src, name) {
  const start = src.indexOf('function ' + name + '(');
  if (start === -1) throw new Error('not found: ' + name);
  let depth = 0;
  for (let j = src.indexOf('{', start); j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}' && --depth === 0) return src.slice(start, j + 1);
  }
  throw new Error('unbalanced: ' + name);
}

const ymd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const allDay = (title, s, eExcl) => ({ title, allDay: true, start: ymd(s), end: ymd(eExcl) });
const timed = (title, s, h1, h2) => ({ title, allDay: false,
  start: new Date(ymd(s).getTime() + h1 * 3600000), end: new Date(ymd(s).getTime() + h2 * 3600000) });

function scan(events, year) {
  const calls = [];
  const cal = { getEvents: (from, to) => {
    calls.push([from, to]);
    // Google's rule: an event is returned when it overlaps [from, to).
    return events.filter(e => e.start < to && e.end > from).map(e => ({
      getTitle: () => e.title, isAllDayEvent: () => e.allDay,
      getAllDayStartDate: () => e.start, getAllDayEndDate: () => e.end,
      getStartTime: () => e.start, getEndTime: () => e.end }));
  } };
  const ctx = { Date, Math, String, Number, Object, Array, JSON, Set, RegExp, Error,
    Logger: { log: () => {} }, Session: { getScriptTimeZone: () => 'UTC' },
    Utilities: { formatDate: d => { const p = n => String(n).padStart(2, '0');
      return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); } },
    getCalendarByName_: () => cal };
  vm.createContext(ctx);
  vm.runInContext([extractFn(PTO, 'countWeekdays_'), extractFn(PTO, 'ptoDays_'), extractFn(PTO, 'ptoTimedVacationDays_'), extractFn(PTO, 'getPTOEvents_')].join('\n'), ctx);
  ctx.__cfg = { calendarName: 'Work', year, ignoreKeywords: ['pay day'], holidayKeywords: ['day', 'holiday'] };
  return { res: vm.runInContext('getPTOEvents_(__cfg)', ctx), calls };
}


// Part vacation days (Dec 28): a timed "Vacation" event counts its hours ÷ 8 (4 h → 0.5, 2 h → 0.25), never
// more than a day per weekday; days show with no decimal when whole (4) and with them when not (4.5, 4.25).
// Invented events, in a past year so all read as Used.
console.log('\na timed vacation is part of a day');
{
  const { res } = scan([
    allDay('Vacation: Lake', '2025-06-16', '2025-06-21'),          // Mon–Fri, 5
    timed('Vacation', '2025-12-15', 14, 18),                        // 4 h → 0.5
    timed('Vacation - dentist', '2025-12-16', 9, 11),               // 2 h → 0.25
    timed('Vacation', '2025-12-17', 8, 18),                         // 10 h → capped at 1
    timed('Vacation', '2025-12-20', 9, 13),                         // a Saturday → nothing
    timed('PTO', '2025-12-18', 9, 12),                              // personal time stays in hours
    timed('Team sync', '2025-12-18', 13, 14),
  ], 2025);
  const vac = res.events.filter(e => e.type === 'Vacation');
  const by = d => vac.find(e => e.startDate === d) || {};
  check('4 hours is half a day', by('2025-12-15').weekdays === 0.5 && by('2025-12-15').hours === 4, JSON.stringify(by('2025-12-15')));
  check('2 hours is a quarter day', by('2025-12-16').weekdays === 0.25, by('2025-12-16').weekdays);
  check('a long timed day is one day, not more', by('2025-12-17').weekdays === 1, by('2025-12-17').weekdays);
  check('a weekend timed vacation counts nothing', !vac.some(e => e.startDate === '2025-12-20'));
  check('part days are vacation, Used once past, not all-day', by('2025-12-15').status === 'Used' && by('2025-12-15').isAllDay === false);
  const used = vac.reduce((s, e) => s + e.weekdays, 0);
  check('they add to the full days: 5 + 0.5 + 0.25 + 1 = 6.75', used === 6.75, used);
  const pto = res.events.filter(e => e.type === 'PTO-Personal');
  check('timed PTO still comes off personal hours', pto.length === 1 && pto[0].hours === 3, JSON.stringify(pto));
}

console.log('\nhow days show');
{
  const c = { Math, Number }; vm.createContext(c); vm.runInContext(extractFn(PTO, 'ptoDays_') + '\n' + extractFn(PTO, 'ptoTimedVacationDays_'), c);
  check('a whole number shows as is: 4', String(c.ptoDays_(23 - 17 - 2)) === '4');
  check('a part day shows its decimal: 4.5', String(c.ptoDays_(23 - 17.5 - 1)) === '4.5');
  check('quarters keep two decimals: 4.25', String(c.ptoDays_(23 - 17.75 - 1)) === '4.25');
  check('adding tenths leaves no float noise', String(c.ptoDays_(0.1 + 0.2)) === '0.3');
  check('6 hours over two weekdays is 0.75', c.ptoTimedVacationDays_(6, 2) === 0.75);
  check('the stats round used, planned and left', /usedVacDays = ptoDays_\(usedVacDays\); plannedVacDays = ptoDays_\(plannedVacDays\);/.test(PTO) && /var remVacDays   = ptoDays_\(totalVacDays - usedVacDays  - plannedVacDays\);/.test(PTO));
  check('Victoria’s days from hours keep two decimals', /daysNow: ptoDays_\(now \/ 8\)/.test(PTO));
  const APP = fs.readFileSync(ROOT + '/docs/app.js', 'utf8');
  check('the pace card drops a trailing .0', /function ptoD_\(n,p\)\{var m=Math\.pow\(10,p==null\?2:p\);return String\(Math\.round\(\(Number\(n\)\|\|0\)\*m\)\/m\);\}/.test(APP) && /ptoD_\(\(bd\?\.actualUsedToDate\|\|0\),1\)\+'d'/.test(APP) && !/\(bd\?\.actualUsedToDate\|\|0\)\.toFixed\(1\)/.test(APP));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
