// One writer for every event VERA adds, with a color per feature (#309). Pins:
//  - veraCreateEvent_ marks the title (✦, once), adds "Added by VERA.", puts it on Joint Chaos unless
//    a calendar is given, and applies the feature's color; a color that won't set never stops the event;
//  - colors come from Config event_color_<feature>: blank → the default, a number or a name → that color,
//    "none" → the calendar's own, anything else → the default; Chat has no default color;
//  - every VERA writer goes through it with its feature (Ahead, service reminders, doctor visits,
//    flyers both ways, Chat both ways, tasks on Joint Chaos); nothing else calls createEvent /
//    createAllDayEvent directly except PTO on the VERA calendar and the writer itself;
//  - a kept task event takes a changed Tasks color overnight;
//  - event_colors returns the lists; Settings › Calendars lists each feature with its swatch, and a
//    change saves event_color_<feature>; the dashboard's lists match the server's. Invented events.
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const NB = read('Neighborhood.js'), WEB = read('WebApp.js'), APP = read('docs/app.js'), TC = read('TaskCalendar.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const JOINT = 'AE&VV - Our Joint Chaos';

function ctx(cfg, opts) {
  opts = opts || {};
  const made = [];
  const mkCal = name => ({ getName: () => name,
    createEvent: (t, s, e, o) => { const ev = { cal: name, t, s, e, o, color: '' }; made.push(ev); return ev.api = { getId: () => 'E' + made.length, setColor: c => { if (opts.colorThrows) throw new Error('no color'); ev.color = c; } }; },
    createAllDayEvent: (t, d, o) => { const ev = { cal: name, t, d, o, allDay: true, color: '' }; made.push(ev); return { getId: () => 'E' + made.length, setColor: c => { if (opts.colorThrows) throw new Error('no color'); ev.color = c; } }; } });
  const cals = opts.noJoint ? [mkCal('Ahmed')] : [mkCal('Ahmed'), mkCal(JOINT)];
  const c = { String, Number, Math, JSON, Date, Object, Array, Logger: { log() {} }, CalendarApp: { getAllCalendars: () => cals }, getConfigValues: () => cfg || {}, made, mkCal };
  vm.createContext(c);
  vm.runInContext(NB, c);
  return c;
}

console.log('\nthe writer');
{
  const c = ctx({});
  const r = c.veraCreateEvent_('upkeep', { title: '🔧 Service: HVAC filter', day: new Date('2027-03-01T12:00:00'), description: 'VERA scheduled service reminder' });
  const ev = c.made[0];
  check('on Joint Chaos, marked once, "Added by VERA."', ev.cal === JOINT && ev.t === '✦ 🔧 Service: HVAC filter' && /Added by VERA\.$/.test(ev.o.description) && r.calendarName === JOINT && r.title === ev.t && r.id === 'E1', J(ev));
  check('…in the feature’s default color (Upkeep: Graphite 8)', ev.color === '8' && r.color === '8');
  c.veraCreateEvent_('ahead', { title: '✦ 🧭 Already marked', start: new Date('2027-03-01T19:00:00'), end: new Date('2027-03-01T19:30:00'), location: 'Home' });
  check('timed events too, the mark never doubled, location kept', c.made[1].t === '✦ 🧭 Already marked' && !c.made[1].allDay && c.made[1].o.location === 'Home' && c.made[1].color === '2');
  const own = c.mkCal('Victoria Personal');
  c.veraCreateEvent_('appointments', { cal: own, title: 'DR: Victoria - Eye Exam', day: new Date('2027-03-02T12:00:00') });
  check('a given calendar is used (Victoria’s doctor visits)', c.made[2].cal === 'Victoria Personal' && c.made[2].color === '11');
  c.veraCreateEvent_('chat', { title: 'Dinner with Sam', day: new Date('2027-03-03T12:00:00') });
  check('Chat keeps the calendar’s own color', c.made[3].color === '');
  const c2 = ctx({}, { colorThrows: true });
  let r2 = {}; try { r2 = c2.veraCreateEvent_('tasks', { title: '✅ Pay HOA', day: new Date('2027-03-01T12:00:00') }); } catch (e) { r2 = { threw: e.message }; }
  check('a color that won’t set never stops the event', c2.made.length === 1 && r2.id === 'E1' && r2.color === '');
  const c3 = ctx({}, { noJoint: true });
  let err = ''; try { c3.veraCreateEvent_('tasks', { title: 'x', day: new Date() }); } catch (e) { err = e.message; }
  check('no Joint Chaos: a plain-words error, nothing made', /Joint Chaos/.test(err) && !c3.made.length);
}

console.log('\ncolors from Config');
{
  const c = ctx({ event_color_upkeep: '5', event_color_tasks: 'tomato', event_color_appointments: 'none', event_color_ahead: 'chartreuse', event_color_flyers: '' });
  check('a number, a name, "none", nonsense, blank', c.veraColorFor_('upkeep', c.getConfigValues()) === '5' && c.veraColorFor_('tasks', c.getConfigValues()) === '11' && c.veraColorFor_('appointments', c.getConfigValues()) === '' && c.veraColorFor_('ahead', c.getConfigValues()) === '2' && c.veraColorFor_('flyers', c.getConfigValues()) === '6');
  check('an unknown feature has no color', c.veraColorFor_('mystery', {}) === '');
  check('the 11 Google colors and 18 features (rent, card fees, bill payments and pay days too)', c.VERA_EVENT_COLORS_.length === 11 && c.VERA_EVENT_COLORS_.map(x => x.id).join() === '1,2,3,4,5,6,7,8,9,10,11' && c.VERA_EVENT_FEATURES_.length === 18);
  const w = c.webEventColors_();
  check('event_colors returns the lists and each choice', w.ok && w.colors.length === 11 && w.features.find(f => f.key === 'tasks').color === '11' && w.features.find(f => f.key === 'appointments').raw === 'none' && w.features.find(f => f.key === 'movement').color === '10', J(w.features.slice(0, 3)));
  check('event_colors is a route', /case 'event_colors':\s+return jsonOut_\(webEventColors_\(\)\);/.test(WEB));
}

console.log('\nevery writer goes through it');
{
  const files = ['Ahead.js', 'WebApp.js', 'Chat.js', 'Neighborhood.js', 'TaskCalendar.js'];
  const src = Object.fromEntries(files.map(f => [f, read(f)]));
  const uses = (f, feature, n) => (src[f].match(new RegExp("veraCreateEvent_\\('" + feature + "'", 'g')) || []).length >= (n || 1);
  check('Ahead blocks', uses('Ahead.js', 'ahead'));
  check('service reminders and doctor visits', uses('WebApp.js', 'upkeep') && uses('WebApp.js', 'appointments'));
  check('flyers, both ways', uses('WebApp.js', 'flyers') && uses('Neighborhood.js', 'flyers'));
  check('Chat events and the day plan', uses('Chat.js', 'chat', 3));
  check('tasks on Joint Chaos', uses('TaskCalendar.js', 'tasks'));
  const direct = [];
  fs.readdirSync(ROOT).filter(f => f.endsWith('.js')).forEach(f => read(f).split('\n').forEach((l, i) => {
    if (/\.(createEvent|createAllDayEvent)\(/.test(l) && f !== 'PTO.js' && f !== 'PTOStrategy.js' && !(f === 'Neighborhood.js' && /var ev = o\.day \? \(o\.endDay \? cal\.createAllDayEvent\(title, o\.day, o\.endDay, opts\) : cal\.createAllDayEvent\(title, o\.day, opts\)\) : cal\.createEvent\(title, o\.start, o\.end, opts\);/.test(l))) direct.push(f + ':' + (i + 1));
  }));
  check('perks, important dates and scheduled photos go through it too', /veraCreateEvent_\('perks', \{ cal: sharedCal,/.test(read('Co'+'de.js')) && /veraCreateEvent_\('dates', \{ cal: cal,/.test(read('ImportantDates.js')) && /veraCreateEvent_\('chat', \{ cal: cal, title: ev\.title/.test(read('Scheduler.js')));
  check('nothing else makes events directly (PTO on the VERA calendar aside)', !direct.length, J(direct));
  check('a kept task event takes a changed color overnight', /if \(ev\.getTitle\(\) === want\.title && when\) \{ tkCalRecolor_\(ev\);/.test(TC) && /if \(want && ev\.getColor && ev\.setColor && String\(ev\.getColor\(\)\) !== want\) ev\.setColor\(want\);/.test(TC));
}

console.log('\nthe dashboard’s lists');
{
  const c = ctx({});
  const C = { String, Number, JSON }; vm.createContext(C);
  vm.runInContext(APP.slice(APP.indexOf('var CF_EV_COLORS='), APP.indexOf('function cfEvName_(')), C);
  check('the same colors and features as the server', J(C.CF_EV_COLORS) === J(c.VERA_EVENT_COLORS_.map(x => [x.id, x.name, x.hex])) && J(C.CF_EV_FEATS) === J(c.VERA_EVENT_FEATURES_.map(x => [x.k, x.l, x.d])));
  check('…and reads Config the same way', ['', '5', 'tomato', 'none', 'chartreuse'].every(v => c.VERA_EVENT_FEATURES_.every(f => C.cfEvColor_(v, f.d) === c.veraColorFor_(f.k, { ['event_color_' + f.k]: v }))));
}

const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
(async () => {
  if (!HAS_BROWSER) { console.log('\n(the screen: skipped, no browser here)\n\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }
  const { chromium } = require('playwright');
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  for (const width of (process.env.VERA_CTL_FAST ? [390] : [390, 1280])) {
    console.log('\nSettings › Calendars @' + width);
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'load' });
    await page.evaluate(() => {
      window.__gets = [];
      window.apiGet = async (u, t, p) => { window.__gets.push(p);
        if (p.action === 'get_config_rows') return { ok: true, rows: [{ key: 'event_color_tasks', value: '11' }, { key: 'event_color_chat', value: 'none' }] };
        if (p.action === 'feature_flags') return { ok: true, features: [] };
        if (p.action === 'config_files') return { ok: true, files: {} };
        if (p.action === 'config_calendars') return { ok: true, calendars: [] };
        return { ok: true }; };
      document.body.innerHTML = '<div id="t" style="padding:0 16px"></div>';
      ReactDOM.createRoot(document.getElementById('t')).render(React.createElement(SysConfigPanel, { apiUrl: 'x', apiToken: 't', go() {} }));
    });
    await page.waitForTimeout(350);
    const rows = await page.$$eval('#cf_evcolors .cf-evrow', ns => ns.map(n => [n.dataset.feature, n.querySelector('.cf-evsel').value, getComputedStyle(n.querySelector('.cf-swatch')).backgroundColor]));
    check('one row per feature, each with its swatch', rows.length === 18 && rows[0][0] === 'movement' && rows[0][1] === '' && rows[0][2] === 'rgb(11, 128, 67)', J(rows.slice(0, 2)));
    check('a chosen color and "the calendar’s own" show as chosen', rows.find(r => r[0] === 'tasks')[1] === '11' && rows.find(r => r[0] === 'tasks')[2] === 'rgb(213, 0, 0)' && rows.find(r => r[0] === 'chat')[1] === 'none');
    const opts = await page.$$eval('#cf_evcolors .cf-evrow[data-feature="appointments"] option', ns => ns.map(n => n.textContent));
    check('the choices: default (named), the 11 colors, the calendar’s own', opts.length === 13 && opts[0] === 'Default (Tomato)' && opts[12] === 'The calendar’s own color' && opts.includes('Basil'));
    await page.selectOption('#cf_evcolors .cf-evrow[data-feature="appointments"] .cf-evsel', '3'); await page.waitForTimeout(150);
    const sent = (await page.evaluate(() => window.__gets)).filter(g => g.action === 'set_config_value').pop();
    check('a change saves event_color_<feature>', sent && sent.key === 'event_color_appointments' && sent.value === '3', J(sent));
    check('…and says what it means', /Doctor visits will be Grape saved/.test(await page.evaluate(() => document.body.innerText)));
    check('the note says old events keep their color', /Events already on the calendar keep theirs/.test(await page.$eval('#cf_evcolors', n => n.innerText)));
    check('no sideways scroll, no page errors', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1) && !errs.length, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  FAIL crashed: ' + e.message); console.log('\n' + pass + ' passed, ' + (fail + 1) + ' failed'); process.exit(1); });
