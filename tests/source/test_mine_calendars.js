// Dec 23: whose calendar is it. "Mine" (Config life_calendars, else Ahmed's own calendar and Joint
// Chaos) is for things to do; the work calendar is awareness; every other shared calendar (family,
// holidays) is awareness only and never feeds events, health or the Today card. Office days and pay
// days stay out of the Today lists. PTO and free time keep their own settings, untouched.
// Invented calendars, titles and dates.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const J = JSON.stringify;
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const pad = n => String(n).padStart(2, '0');
const fmt = (d, tz, f) => f.replace('yyyy', d.getFullYear()).replace('MM', pad(d.getMonth() + 1)).replace('dd', pad(d.getDate()))
  .replace('h:mm a', d.getHours() + ':' + pad(d.getMinutes())).replace('HH', pad(d.getHours())).replace('mm', pad(d.getMinutes())).replace(' z', '');

const at = h => { const d = new Date(); d.setHours(h, 0, 0, 0); return d; };
function ev(title, start, allDay) {
  return { getTitle: () => title, getStartTime: () => start, getEndTime: () => new Date(start.getTime() + 3600000), isAllDayEvent: () => !!allDay,
    getLocation: () => '', getId: () => title, getMyStatus: () => null, getColor: () => '' };
}
function cal(name, evs) { return { getName: () => name, getId: () => name + '.cal.test', getEvents: () => evs }; }
const CALS = () => [
  cal('Ahmed Personal', [ev('Haircut', at(10))]),
  cal('Our Joint Chaos', [ev('Dinner with Sam', at(19)), ev('Haircut', at(10))]),
  cal('Work Calendar', [ev('Office-Schedule (V)', at(9)), ev('Pay Day (V)', at(0), true), ev('Quarterly review', at(14))]),
  cal('Cousins Family', [ev('Wedding: Lee & Ann', at(16))]),
  cal('Holidays in Nowhere', [ev('Founders Day', at(0), true)]),
];
function ctx(cfg, who) {
  const cals = CALS();
  const c = { String, Number, Math, Object, Date, JSON, Array, RegExp, isNaN, Set, Logger: { log(m) { if (process.env.DBG) console.log("LOG", m); } }, CONFIG: { CALENDAR_DAYS_AHEAD: 7 },
    Session: { getScriptTimeZone: () => 'X' }, Utilities: { formatDate: fmt },
    CalendarApp: { getAllCalendars: () => cals, getDefaultCalendar: () => cals[0], GuestStatus: {} },
    Calendar: { Events: { list: () => ({ items: [] }) } }, googleApiNotEnabled_: () => false, recordApiHealth_: () => {},
    getConfigValues: () => cfg, _veraWho_: who === undefined ? null : who };
  vm.createContext(c);
  vm.runInContext(read('Calendar.js'), c);
  const m = read('WebApp.js').match(/function webGetTodaysEvents_\(\) \{[\s\S]*?\n\}\n/);
  if (m) vm.runInContext(m[0], c);
  return c;
}
const CFG = { life_calendars: 'Ahmed Personal, Our Joint Chaos', calendar_name: 'Work Calendar', skip_calendars: 'Holidays in Nowhere' };

console.log('\nwhose calendar');
{
  const c = ctx(CFG);
  check('Mine = the life_calendars list', c.veraIsMineCal_('Ahmed Personal', CFG, []) && c.veraIsMineCal_('our joint chaos', CFG, []) && !c.veraIsMineCal_('Cousins Family', CFG, []) && !c.veraIsMineCal_('Work Calendar', CFG, []));
  check('a skipped calendar is never Mine, even when listed', !c.veraIsMineCal_('X', { life_calendars: 'X', skip_calendars: 'X' }, []));
  check('with no list: Ahmed\'s own calendar and Joint Chaos only', c.veraIsMineCal_('Ahmed Personal', {}, ['Ahmed Personal']) && c.veraIsMineCal_('AE&VV - Our Joint Chaos', {}, []) && !c.veraIsMineCal_('Cousins Family', {}, ['Ahmed Personal']));
  check('the work calendar comes from calendar_name', c.veraIsWorkCal_('work calendar', CFG) && !c.veraIsWorkCal_('Our Joint Chaos', CFG) && c.veraIsWorkCal_('Verizon Calendar', {}));
  check('office days and pay days on the work calendar are quiet; other work events and other calendars aren\'t',
    c.veraWorkQuiet_('Office-Schedule (V)', 'Work Calendar', CFG) && c.veraWorkQuiet_('Pay Day (V)', 'Work Calendar', CFG) && c.veraWorkQuiet_('Office Schedule', 'Work Calendar', CFG)
    && !c.veraWorkQuiet_('Quarterly review', 'Work Calendar', CFG) && !c.veraWorkQuiet_('Pay Day', 'Our Joint Chaos', CFG));
  check('Mine calendars for health, gym, Life', J(c.veraMineCalendars_().map(x => x.getName())) === '["Ahmed Personal","Our Joint Chaos"]');
}

console.log('\nthe events VERA reasons over (morning email, flags)');
{
  const c = ctx(CFG);
  const evs = c.getUpcomingEvents(), cals = [...new Set(evs.map(e => e.calendarName))].sort();
  check('Mine and the work calendar only: no family or holiday calendars', J(cals) === '["Ahmed Personal","Our Joint Chaos","Work Calendar"]', J(cals));
  check('office days stay in the data, for the day plan', evs.some(e => /Office-Schedule/.test(e.title)));
}

console.log('\nthe Home Today card');
{
  const r = ctx(CFG, { owner: true }).webGetTodaysEvents_(), t = (r.events || []).map(e => e.title);
  check('Ahmed: his calendar, Joint Chaos and work events', r.ok && t.indexOf('Dinner with Sam') !== -1 && t.indexOf('Quarterly review') !== -1, J(r));
  check('…without office days, pay days, family or holiday events', !t.some(x => /Office|Pay Day|Wedding|Founders/.test(x)), J(t));
  check('…and one invite on two calendars shows once', t.filter(x => x === 'Haircut').length === 1, J(t));
  const v = ctx(CFG, { owner: false }).webGetTodaysEvents_(), vt = (v.events || []).map(e => e.title);
  check('Victoria: Joint Chaos only', J(vt.slice().sort()) === J(['Dinner with Sam', 'Haircut']), J(vt));
  const none = ctx({ life_calendars: 'Nope', calendar_name: 'Nope' }, { owner: true }).webGetTodaysEvents_();
  check('no calendars found: says so', none.ok && none.calendarFound === false);
}

console.log('\nthe readers that use Mine, and the ones left alone');
{
  const HT = read('HealthTracker.js'), AT = read('ApptTitles.js'), GT = read('GymTracker.js'), LG = read('LifeGrowth.js'), PT = read('PTO.js'), app = read('docs/app.js');
  check('health visits and loose titles read Mine', /veraMineCalendars_\(\)\.forEach\(function\(calendar\) \{/.test(HT) && /function atCalendars_\(\) \{ return veraMineCalendars_\(\); \}/.test(AT));
  check('gym sessions read Mine (both scans)', (GT.match(/var calendars = veraMineCalendars_\(\);/g) || []).length === 2 && !/CalendarApp\.getAllCalendars\(\);/.test(GT));
  check('Life reads Mine', /if \(want\.length\) return veraMineCalendars_\(\);/.test(LG));
  check('PTO, vacation and free time don\'t use Mine', !/veraMineCalendars_|veraIsMineCal_|veraWorkQuiet_/.test(PT));
  check('Settings › Config calls the Life column "Mine: things I do"', /\{k:'life_calendars',l:'Mine',s:'things I do'\}/.test(app));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
