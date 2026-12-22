// Ramadan mode (#302): Ramadan.js, and where it reaches: Movement (#307), quiet hours (Notify.js), the
// meal plan, the morning email, the nightly run, and the RamadanCard block shared by both dashboards.
// Pins:
//  - on by itself from Ramadan's first day (HP_RAMADAN_STARTS_) for 30 days, Eid the day after;
//    ramadan_mode off turns it off; a moon-sighting shift moves a year by a day (two at most);
//  - ISNA times by address (home, or the trip's city), a month fetched once and kept;
//  - Joint Chaos a year ahead: one multi-day "🌙 Ramadan" and "🎉 Eid al-Fitr", never twice, moved
//    with a shift;
//  - Zakat al-Fitr a week before Eid: a flag and one Task; "Paid it" logs it in Life › Giving and
//    closes both; Ahmed only;
//  - sessions of a plan for someone fasting move to iftar + 90 minutes; Slack quiet 15 before to 30
//    after iftar; the email's box; the meal board's line; the Home card (full and lite).
// Every name, place and time is invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const RM = read('Ramadan.js'), MV = read('Movement.js'), ME = read('MorningEmail.js'), WEB = read('WebApp.js'), NR = read('NightlyRunner.js'), NT = read('Notify.js'), FT = read('FlagsTasks.js'),
  NB = read('Neighborhood.js'), CODE = read('Co' + 'de.js'), APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
function fnSrc(src, name) { const a = src.indexOf('function ' + name + '('); if (a === -1) throw new Error('not found: ' + name); let d = 0, j = src.indexOf('{', src.indexOf(')', a)); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); }
const blockOf = (src, a, b) => { const i = src.indexOf(a), j = src.indexOf(b); return i === -1 || j === -1 ? '' : src.slice(i, j); };
const STARTS = ['2026-02-18', '2027-02-08', '2028-01-28'];
const pad = n => String(n).padStart(2, '0');
const fmt = (d, f) => f === 'H' ? String(d.getHours()) : f === 'm' ? String(d.getMinutes()) : f === 'HH:mm' ? pad(d.getHours()) + ':' + pad(d.getMinutes()) : d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
// Aladhan's month: invented times, Fajr 05:40 minus a minute every two days, Maghrib 17:41 plus a minute a day.
function month(y, m) { const n = new Date(y, m, 0).getDate(), data = []; for (let d = 1; d <= n; d++) data.push({ date: { gregorian: { date: pad(d) + '-' + pad(m) + '-' + y } }, timings: { Fajr: '05:' + pad(40 - Math.floor(d / 2)) + ' (CST)', Maghrib: '17:' + pad(40 + d) + ' (CST)' } }); return { code: 200, data }; }

function world(o) {
  o = o || {};
  const RealDate = Date, NOW = o.now || '2027-02-19T14:38:00';
  class FD extends RealDate { constructor(...a) { if (!a.length) super(NOW); else super(...a); } static now() { return new RealDate(NOW).getTime(); } }
  const tasks = { rows: [['ID', 'Task', 'Added', 'Due', 'Status', 'Recurring', 'Notes', 'Flagged', 'Completed']] };
  tasks.getLastRow = () => tasks.rows.length; tasks.appendRow = r => tasks.rows.push(r.slice());
  tasks.getRange = (r, c, nr, nc) => ({ getValues: () => Array.from({ length: nr || 1 }, (_, i) => Array.from({ length: nc || 1 }, (_, j) => (tasks.rows[r - 1 + i] || [])[c - 1 + j] ?? '')), setValue: v => { tasks.rows[r - 1][c - 1] = v; } });
  const events = [];
  const cal = { getEventById: id => events.find(e => e.id === id && !e.gone) || null };
  const c = { String, Number, Math, JSON, Date: FD, Object, parseInt, Array, RegExp, isFinite, encodeURIComponent, Logger: { log() {} }, TABS: { TASKS: 'Tasks', FLAGS: 'Flags' },
    Session: { getScriptTimeZone: () => 'UTC' }, Utilities: { formatDate: (d, tz, f) => fmt(d, f) },
    HP_RAMADAN_STARTS_: STARTS, cfg: Object.assign({ weather_location: 'Springfield, IL' }, o.cfg || {}), store: {}, fetches: [], flags: null, giving: [],
    getSpreadsheet: () => ({ getSheetByName: n => n === 'Tasks' ? tasks : n === 'Flags' ? {} : null }),
    veraStoreGet_: k => c.store[k] || '', veraStoreSet_: (k, v) => { c.store[k] = v; }, setConfigRow_: (k, v) => { c.cfg[k] = v; return true; },
    UrlFetchApp: { fetch: url => { c.fetches.push(url); const m = url.match(/calendarByAddress\/(\d{4})\/(\d{1,2})\?/); return { getResponseCode: () => 200, getContentText: () => J(month(+m[1], +m[2])) }; } },
    wxStayToday_: () => o.stay || '', veraSharedCal_: () => cal,
    veraCreateEvent_: (feature, x) => { const e = { id: 'e' + (events.length + 1), feature, title: '✦ ' + x.title, day: fmt(x.day), endDay: x.endDay ? fmt(x.endDay) : '', desc: x.description }; events.push(e); return { id: e.id, event: { deleteEvent() {} } }; },
    upsertKeyedFlags_: (sh, prefix, source, wanted) => { c.flags = { prefix, source, wanted }; },
    taskNextId_: () => 'TASK-' + (tasks.rows.length), webLifeGivingSave_: b => { c.giving.push(b.entry); return { ok: true }; },
    getMealPlanWeek_: () => [{ date: '2027-02-19', mealName: 'Lentil soup & dates' }], getCurrentWeekStart_: () => '2027-02-15', events, tasks };
  c.getConfigValues = () => c.cfg;
  cal.getEventById = id => { const e = events.find(x => x.id === id && !x.gone); return e ? { deleteEvent: () => { e.gone = true; } } : null; };
  if (o.who) c._veraWho_ = o.who;
  vm.createContext(c);
  vm.runInContext(RM, c);
  return c;
}
const V = { name: 'Victoria', owner: false };

console.log('\nthe dates');
{
  const c = world();
  const p = c.rmPeriods_(STARTS, {})[1];
  check('Ramadan 2027: 30 days from Feb 8, Eid Mar 10', p.start === '2027-02-08' && p.end === '2027-03-09' && p.eid === '2027-03-10');
  const on = c.rmOn_('2027-02-19', STARTS, {});
  check('Feb 19 is day 12 of 30', on && on.day === 12 && on.of === 30);
  check('not on the day before, nor on Eid', c.rmOn_('2027-02-07', STARTS, {}) === null && c.rmOn_('2027-03-10', STARTS, {}) === null && c.rmOn_('2027-03-09', STARTS, {}).day === 30);
  check('ramadan_mode off turns it off', c.rmOn_('2027-02-19', STARTS, { ramadan_mode: 'off' }) === null);
  const s = c.rmOn_('2027-02-19', STARTS, { ramadan_shift_2027: '1' });
  check('moon sighting: a day later moves the whole month and Eid', s.start === '2027-02-09' && s.eid === '2027-03-11' && s.day === 11);
  check('…two days at most', c.rmPeriods_(STARTS, { ramadan_shift_2027: '5' })[1].start === '2027-02-08');
  check('the settings and their defaults', J(c.rmSettings_({})) === J({ on: true, fasting: ['Ahmed'], gymAfter: 90, quietBefore: 15, quietAfter: 30, perPerson: 15, people: 2, suhoorNote: '' }));
}

console.log('\nthe times');
{
  const c = world();
  check('Aladhan’s month, read', J(c.rmParseMonth_(month(2027, 2))['2027-02-19']) === J({ fajr: '05:31', maghrib: '17:59' }));
  const t = c.rmTimesOn_('2027-02-19', 'Springfield, IL');
  check('fetched by address with ISNA (method 2)', t && t.fajr === '05:31' && c.fetches.length === 1 && /calendarByAddress\/2027\/2\?method=2&address=Springfield%2C%20IL$/.test(c.fetches[0]), c.fetches[0]);
  c.rmTimesOn_('2027-02-25', 'Springfield, IL');
  check('…a month once, then kept', c.fetches.length === 1);
  check('the place: home, or the trip’s city', c.rmPlace_(c.cfg) === 'Springfield, IL' && world({ stay: 'Lakeview, MI' }).rmPlace_({ weather_location: 'Springfield, IL' }) === 'Lakeview, MI');
  const s = c.rmSettings_({});
  check('quiet from 15 before iftar to 30 after', !c.rmQuietAt_(17 * 60 + 43, '17:59', s) && c.rmQuietAt_(17 * 60 + 44, '17:59', s) && c.rmQuietAt_(18 * 60 + 28, '17:59', s) && !c.rmQuietAt_(18 * 60 + 29, '17:59', s));
  check('a session goes 90 min after iftar, on a 5-minute mark', c.rmSessionTime_('17:52', s) === '19:25' && c.rmSessionTime_('17:55', s) === '19:25');
  check('whose plans follow it: someone fasting, or Both', c.rmPlanFasts_('Ahmed', s) && c.rmPlanFasts_('Both', s) && !c.rmPlanFasts_('Victoria', s));
}

console.log('\nJoint Chaos, a year ahead');
{
  const c = world({ now: '2026-12-21T09:00:00' });
  let r = c.rmSyncCalendar_('2026-12-21');
  check('Ramadan 2027 and its Eid go on (2028 is more than a year away)', r.added === 1 && c.events.length === 2 && c.events[0].title === '✦ 🌙 Ramadan' && c.events[0].day === '2027-02-08' && c.events[0].endDay === '2027-03-10'
    && c.events[1].title === '✦ 🎉 Eid al-Fitr' && c.events[1].day === '2027-03-10' && c.events.every(e => e.feature === 'ramadan'), J(c.events));
  check('…“expected dates, a day either way”', /a day either way by moon sighting/.test(c.events[0].desc));
  r = c.rmSyncCalendar_('2026-12-21');
  check('never twice', r.added === 0 && r.moved === 0 && c.events.length === 2);
  c.cfg.ramadan_shift_2027 = '1';
  r = c.rmSyncCalendar_('2026-12-21');
  check('a shift moves both events', r.moved === 1 && c.events.filter(e => !e.gone).length === 2 && c.events.filter(e => !e.gone)[0].day === '2027-02-09' && c.events[0].gone && c.events[1].gone);
  check('off: nothing goes on', world({ now: '2026-12-21T09:00:00', cfg: { ramadan_mode: 'off' } }).rmSyncCalendar_('2026-12-21').added === 0);
}

console.log('\nZakat al-Fitr');
{
  const c = world({ now: '2027-03-01T09:00:00' });
  c.rmZakatSync_('2027-03-01');
  check('not yet nine days before Eid', c.flags && Object.keys(c.flags.wanted).length === 0 && c.tasks.rows.length === 1);
  const d = world({ now: '2027-03-02T09:00:00' });
  let z = d.rmZakatSync_('2027-03-02');
  const want = d.flags.wanted['RAMADAN|ZAKAT|2027'];
  check('a week before Eid: a flag, $15 × 2', z && z.amount === 30 && want && want.flag === '🤲 Pay Zakat al-Fitr: $30 for 2' && want.due === '2027-03-09' && d.flags.prefix === 'RAMADAN|ZAKAT|', J(d.flags));
  check('…and one Task, due the day before Eid', d.tasks.rows.length === 2 && d.tasks.rows[1][1] === '🤲 Pay Zakat al-Fitr ($30)' && d.tasks.rows[1][3] === '2027-03-09' && /VERA zakat:2027/.test(d.tasks.rows[1][6]));
  d.rmZakatSync_('2027-03-02');
  check('…not two Tasks', d.tasks.rows.length === 2);
  const v = world({ now: '2027-03-02T09:00:00', who: V });
  check('Victoria can’t log it', v.webRamadanZakatPaid_().ok === false);
  let r = d.webRamadanZakatPaid_();
  check('“Paid it” logs it in Life › Giving and says so', r.ok && d.giving.length === 1 && d.giving[0].organisation === 'Zakat al-Fitr' && d.giving[0].amount === 30 && d.giving[0].kind === 'donation'
    && r.message === 'Logged Zakat al-Fitr, $30, in Life › Giving. The reminder and its Task are closed.', J([r, d.giving]));
  check('…the Task is done and the flag closes', d.tasks.rows[1][4] === 'Done' && d.tasks.rows[1][8] === '2027-03-02' && Object.keys(d.flags.wanted).length === 0);
  check('…once', d.webRamadanZakatPaid_().message === 'Already logged for this Ramadan.' && d.giving.length === 1);
  const w = world({ now: '2027-03-02T09:00:00', cfg: { zakat_fitr_per_person: '12.5', zakat_fitr_people: '3' } });
  check('the amount follows the settings', w.rmZakatSync_('2027-03-02').amount === 37.5);
}

console.log('\nthe Home card and the email');
{
  const c = world();
  const r = c.webRamadan_();
  check('Ahmed, day 12: both times, tomorrow’s suhoor, tonight’s iftar meal', r.on && r.day === 12 && r.suhoor === '05:31' && r.iftar === '17:59' && r.suhoorTomorrow === '05:30' && r.iftarMeal === 'Lentil soup & dates' && r.home === true && r.iFast === true, J(r));
  check('…the quiet window and the gym gap', J(r.quiet) === J({ from: '17:44', to: '18:29' }) && r.gymAfter === 90 && r.owner === true && r.zakat === null);
  const v = world({ who: V }).webRamadan_();
  check('Victoria: both times too, and she isn’t fasting (Ahmed is); no Zakat', v.on && v.suhoor === '05:31' && v.iftar === '17:59' && v.iFast === false && J(v.fasting) === J(['Ahmed']) && v.owner === false && v.zakat === null);
  const off = world({ now: '2027-01-10T09:00:00' }).webRamadan_();
  check('outside Ramadan: off, with the next dates', off.on === false && off.next && off.next.start === '2027-02-08');
  const box = c.rmEmailBox_('2027-02-19');
  check('the email’s box: the day, both times, tonight’s iftar', box.day === 12 && box.suhoor === '5:31 AM' && box.iftar === '5:59 PM' && box.meal === 'Lentil soup & dates' && box.away === '' && box.last === false);
  check('…on a trip, the city', world({ stay: 'Lakeview, MI' }).rmEmailBox_('2027-02-19').away === 'Lakeview');
  check('…the last day says Eid is tomorrow', c.rmEmailBox_('2027-03-09').last === true && c.rmEmailBox_('2027-03-09').eidLabel === 'Wed Mar 10');
  const E = { String, Number, Math, JSON, Date, Object, Array, RegExp, encodeURIComponent }; vm.createContext(E); vm.runInContext(ME, E);
  const html = E.meRender_({ name: 'Ahmed', dateLabel: 'Friday, Feb 19', todayIso: '2027-02-19', ramadan: Object.assign({}, box, { zakat: '$30 for 2, before Eid (≈ Wed Mar 10)' }), needs: [] });
  const out = typeof html === 'string' ? html : J(html);
  check('the email shows it: day, suhoor, iftar, the meal, Zakat', /🌙 Ramadan · day 12/.test(out) && /Suhoor ends \(Fajr\)/.test(out) && /5:31 AM/.test(out) && /5:59 PM/.test(out) && /Lentil soup &amp; dates/.test(out) && /Zakat al-Fitr: \$30 for 2/.test(out));
  check('…and the plain-text email too', /🌙 RAMADAN · DAY 12/.test(out) && /Suhoor ends 5:31 AM · Iftar 5:59 PM · Lentil soup & dates/.test(out));
  check('the morning email hands it over', /ramadan: \(function\(\) \{ try \{ return typeof rmEmailBox_ === 'function' \? rmEmailBox_\(todayStr\) : null;/.test(CODE));
}

console.log('\nmoon sighting');
{
  const c = world({ now: '2026-12-21T09:00:00' });
  let r = c.webRamadanShift_({ dir: 1 });
  check('a day later: saved, the calendar moved, and it says so', r.ok && c.cfg.ramadan_shift_2027 === '1' && r.message === 'Moved Ramadan to Tue Feb 9 – Wed Mar 10, Eid Thu Mar 11. The Joint Chaos events, Eid and the Zakat reminder moved with it.', r.message);
  c.webRamadanShift_({ dir: 1 });
  check('…two days at most', c.webRamadanShift_({ dir: 1 }).ok === false && c.cfg.ramadan_shift_2027 === '2');
  check('Victoria can’t move it', world({ who: V }).webRamadanShift_({ dir: 1 }).ok === false);
}

console.log('\nMovement, quiet hours, meals, the run');
{
  const m = { String, Number, Math, JSON, Date, Object, Array, RegExp, isNaN, Logger: { log() {} }, Session: { getScriptTimeZone: () => 'UTC' }, Utilities: { formatDate: (d, t, f) => fmt(d, f) } };
  vm.createContext(m); vm.runInContext(MV, m);
  const plan = who => ({ id: 'p', name: 'Strength', who, type: 'Gym', start: '2027-02-15', end: '', paused: false, skip: true, sessions: [{ id: 's', day: 'Tue', time: '18:30', minutes: 55, title: 'Gym Day B' }] });
  const off = { trips: [], pto: [], holidays: {}, ramadan: { '2027-02-16': '19:25' }, fasts: w => w !== 'Victoria' };
  const w = who => m.mvWanted_(plan(who), '2027-02-15', '2027-02-23', off).map(x => x.date + ' ' + x.time + (x.ramadan ? ' R' : ''));
  check('a Ramadan Tuesday moves Ahmed’s and Both sessions after iftar; a Tuesday outside it doesn’t', J(w('Ahmed')) === J(['2027-02-16 19:25 R', '2027-02-23 18:30']) && J(w('Both')) === J(['2027-02-16 19:25 R', '2027-02-23 18:30']), J(w('Ahmed')));
  check('…Victoria’s own sessions stay (she isn’t fasting)', J(w('Victoria')) === J(['2027-02-16 18:30', '2027-02-23 18:30']));
  check('Movement asks Ramadan for the day’s session time, and redoes an event whose time moved', /off\.ramadan = rmSessionTimes_\(from, to\)/.test(MV) && /if \(inst && \(want === 'ramadan' \|\| was === 'ramadan'\)\) \{\s*try \{\s*inst\.setTime\(start, end\);/.test(MV) && /Moved for Ramadan: after iftar/.test(MV));
  check('Slack: quiet around iftar too', /quiet: notifQuietAt_\(minute, cfg\) \|\| \(typeof rmQuietNow_ === 'function' && rmQuietNow_\(now\)\)/.test(NT));
  check('the meal plan gets each Ramadan day’s times', /w\.ramadan = rmWeekTimes_\(w\.weekStart\)/.test(fnSrc(WEB, 'webGetMealPlan_')));
  check('the routes', /case 'ramadan':\s+return jsonOut_\(webRamadan_\(\)\);/.test(WEB) && /case 'ramadan_shift':\s+return jsonOut_\(webRamadanShift_\(body\)\);/.test(WEB) && /case 'ramadan_zakat_paid':\s+return jsonOut_\(webRamadanZakatPaid_\(\)\);/.test(WEB));
  check('the nightly step, before Movement’s', /S\('rmNightly_', 1, function\(\) \{ return rmNightly_\(\); \}\),[^\n]*\n\s*S\('mvNightly_'/.test(NR));
  check('Zakat’s flag is automatic', /prefix: 'RAMADAN\|ZAKAT\|'/.test(FT));
  check('the writer makes a multi-day event', /o\.endDay \? cal\.createAllDayEvent\(title, o\.day, o\.endDay, opts\)/.test(NB));
}

console.log('\nthe screens');
const A = blockOf(APP, '// ---- RamadanCard (#302)', '// ---- /RamadanCard ----'), L = blockOf(LITE, '// ---- RamadanCard (#302)', '// ---- /RamadanCard ----');
check('the RamadanCard block is the same word for word in both dashboards', A.length > 2000 && A === L);
check('full: on Home, under the Away banner', /React\.createElement\(AwayBanner,\{apiUrl:apiUrl,apiToken:apiToken,onNavigate:onNavigate,slot:'top'\}\),React\.createElement\(RamadanCard,\{apiUrl:apiUrl,apiToken:apiToken\}\)/.test(APP));
check('lite: at the top of Victoria’s home', /\{activeTab === 'overview' && <RamadanCard apiUrl=\{apiUrl\} apiToken=\{apiToken\} \/>\}\n\s+\{activeTab === 'overview' && \(\n\s+<OverviewLiteTab/.test(LITE));
const ml = "wk.ramadan&&wk.ramadan[iso]?h('div',{className:'mb-ram'},'🌙 Suhoor by '";
check('the meal board: suhoor and iftar on Ramadan days, "+ Add iftar", in both dashboards', [APP, LITE].every(s => s.indexOf(ml) !== -1 && s.indexOf("wk.ramadan&&wk.ramadan[iso]?'+ Add iftar':'+ Add dinner'") !== -1));
check('Settings: a Ramadan group in the Config editor', /\{label:'Ramadan',keys:\['ramadan_mode','ramadan_fasting','ramadan_gym_after_iftar_min','ramadan_quiet_before','ramadan_quiet_after','zakat_fitr_per_person','zakat_fitr_people','ramadan_suhoor_note'\]\}/.test(APP));

const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
(async () => {
  if (!HAS_BROWSER) { console.log('\n(the screens: skipped, no browser here)\n\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }
  const { chromium } = require('playwright');
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const DAY = { ok: true, on: true, day: 12, of: 30, start: '2027-02-08', end: '2027-03-09', eid: '2027-03-10', year: '2027', place: 'Springfield, IL', home: true, suhoor: '05:31', iftar: '23:58', suhoorTomorrow: '05:30',
    iftarMeal: 'Lentil soup & dates', gymAfter: 90, quiet: { from: '17:44', to: '18:29' }, fasting: ['Ahmed'] };
  for (const [name, lite] of [['full', false], ['lite', true]]) {
    console.log('\n' + name + ' @390');
    const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    if (!lite) await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'load' });
    else {
      const vendor = { 'react.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react.min.js'), 'utf8'), 'react-dom.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react-dom.min.js'), 'utf8'),
        'babel.min.js': fs.readFileSync(require.resolve('@babel/standalone/babel.min.js'), 'utf8') };
      await page.route('**/*', route => { const url = route.request().url();
        if (url.startsWith('https://vera.test/dashboard-lite.html')) return route.fulfill({ contentType: 'text/html', body: LITE });
        for (const n of Object.keys(vendor)) if (url.includes(n)) return route.fulfill({ contentType: 'application/javascript', body: vendor[n] });
        return route.fulfill({ contentType: 'application/json', body: '{"ok":false}' }); });
      await page.goto('https://vera.test/dashboard-lite.html', { waitUntil: 'networkidle' });
    }
    await page.waitForFunction(() => typeof RamadanCard === 'function', null, { timeout: 15000 }).catch(() => {});
    const data = lite ? Object.assign({}, DAY, { who: 'Victoria', owner: false, iFast: false, zakat: null }) : Object.assign({}, DAY, { who: 'Ahmed', owner: true, iFast: true, zakat: { year: '2027', amount: 30, per: 15, people: 2, due: '2027-03-09', paid: false } });
    await page.evaluate(({ data }) => {
      window.__posts = []; window.__data = data;
      window.apiGet = async (u, t, p) => p.action === 'ramadan' ? JSON.parse(JSON.stringify(window.__data)) : { ok: true };
      window.apiPost = async (u, t, b) => { window.__posts.push(b); return { ok: true, message: b.action === 'ramadan_zakat_paid' ? 'Logged Zakat al-Fitr, $30, in Life › Giving. The reminder and its Task are closed.' : 'Moved Ramadan to Tue Feb 9 – Wed Mar 10, Eid Thu Mar 11. The Joint Chaos events, Eid and the Zakat reminder moved with it.' }; };
      var rt = document.getElementById('root'); if (rt) rt.style.display = 'none'; var d = document.createElement('div'); d.id = 'rm'; d.style.padding = '0 16px'; document.body.appendChild(d);
      ReactDOM.createRoot(d).render(React.createElement(RamadanCard, { apiUrl: 'u', apiToken: 't' }));
    }, { data });
    await page.waitForTimeout(250);
    const txt = await page.$eval('#rm .rm-card', n => n.innerText.replace(/\s+/g, ' ')).catch(() => '');
    check(name + ': the day, both times, tomorrow’s suhoor, the countdown, tonight’s iftar', /🌙 Ramadan · day 12 of 30/.test(txt) && /Eid ≈ Wed, Mar 10/.test(txt) && /Suhoor ends · Fajr 5:31 AM tomorrow 5:30/.test(txt) && /Iftar · Maghrib 11:58 PM in /.test(txt) && /Iftar tonight · Lentil soup & dates/.test(txt), txt);
    if (lite) {
      check('lite: “Ahmed is fasting”; no quiet window, Zakat or day shift', /Ahmed is fasting\./.test(txt) && !/Slack stays quiet/.test(txt) && !(await page.$('#rm .rm-zakat')) && !(await page.$('#rm .rm-shift')));
    } else {
      check('full: the quiet window and the gym gap', /Slack stays quiet from 5:44 PM to 6:29 PM\. Gym and walks move to 90 min after iftar\./.test(txt));
      await page.click('#rm .rm-paid'); await page.waitForTimeout(100);
      check('full: Paid it, and it says what happened', J((await page.evaluate(() => window.__posts)).pop()) === J({ action: 'ramadan_zakat_paid' }) && /Logged Zakat al-Fitr, \$30/.test(await page.$eval('#rm .rm-msg', n => n.innerText)));
      await page.click('#rm .rm-later'); await page.waitForTimeout(100);
      check('full: moon sighting moves it a day later, and says so', J((await page.evaluate(() => window.__posts)).pop()) === J({ action: 'ramadan_shift', dir: 1 }) && /Moved Ramadan to Tue Feb 9/.test(await page.$eval('#rm .rm-msg', n => n.innerText)));
    }
    await page.evaluate(() => { window.__data = { ok: true, on: false }; var d = document.getElementById('rm'); d.remove(); var e = document.createElement('div'); e.id = 'rm'; document.body.appendChild(e); ReactDOM.createRoot(e).render(React.createElement(RamadanCard, { apiUrl: 'u', apiToken: 't' })); });
    await page.waitForTimeout(150);
    check(name + ': outside Ramadan, no card at all', !(await page.$('#rm .rm-card')));
    check(name + ': no page errors', errs.length === 0, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
