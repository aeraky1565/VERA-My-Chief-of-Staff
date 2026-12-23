// #291 The move checklist (MoveChecklist.js): when the main residence in Household › Homes changes,
// one flag lists where the address needs updating (each person's driver's license / Real ID, each
// car's registration, voter registration, USPS), ticked line by line on the card; it clears when
// every line is ticked. The first look only remembers the home (unless it started in the last 30
// days). Invented homes, people and cars.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const J = JSON.stringify;
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));

let TODAY, STORE, HOMES, ITEMS, CARS, FLAGS;
const S = { JSON, Math, Date, String, Number, Object, Array, RegExp, Logger: { log() {} },
  Utilities: { formatDate: () => TODAY }, Session: { getScriptTimeZone: () => 'America/New_York' },
  veraStoreGet_: k => (k in STORE ? STORE[k] : null), veraStoreSet_: (k, v) => { STORE[k] = String(v); return true; },
  hmHomes_: () => HOMES, hmMain_: h => (h || []).filter(x => x.kind === 'main')[0] || null,
  tpItems_: () => ITEMS, webGetVehicles_: () => ({ ok: true, vehicles: CARS }),
  getSpreadsheet: () => ({ getSheetByName: () => ({}) }), TABS: { FLAGS: 'Flags' },
  upsertKeyedFlags_: (sh, prefix, source, wanted) => FLAGS.push({ prefix, source, wanted: JSON.parse(J(wanted)) }) };
vm.createContext(S);
try { vm.runInContext(read('MoveChecklist.js'), S); } catch (e) { check('MoveChecklist.js loads', false, e.message); }
const reset = t => { TODAY = t; STORE = {}; FLAGS = []; ITEMS = []; CARS = [];
  HOMES = [{ id: 'HM-OLD', kind: 'main', name: 'Little Townhome', nickname: 'Our Home', address: '1 Test Lane, Exampleville, VA', since: '2026-04-01' }]; };
const st = () => JSON.parse(STORE.MOVE_CHECKLIST || '{}');
const last = () => (FLAGS[FLAGS.length - 1] || { wanted: {} }).wanted;

console.log('\nthe lines');
check('each person with a license, each car, voter registration, USPS', J(S.mvcLines_(['Ahmed', 'Victoria'], [{ id: 'V1', name: 'Civic' }]).map(l => l.label)) === J(['Driver’s license / Real ID · Ahmed', 'Driver’s license / Real ID · Victoria', 'Car registration · Civic', 'Voter registration', 'USPS mail forwarding']));
check('no license on file: the two of you; no car: one general line', J(S.mvcLines_([], []).map(l => l.id)) === J(['license_ahmed', 'license_victoria', 'cars', 'voter', 'usps']));

console.log('\nnoticing a move');
reset('2026-12-23');
S.mvcNightly_();
check('the first look only remembers the home: no checklist, no flag', !st().open && st().lastMain.id === 'HM-OLD' && !Object.keys(last()).length, STORE.MOVE_CHECKLIST);
reset('2026-12-23'); HOMES[0].since = '2026-12-10';
S.mvcNightly_();
check('…unless the main home started in the last 30 days', !!st().open && st().open.since === '2026-12-10');
reset('2027-04-03'); S.mvcNightly_();
ITEMS = [{ person: 'Ahmed', kind: 'drivers_license' }, { person: 'Victoria', kind: 'real_id' }, { person: 'Ahmed', kind: 'passport' }];
CARS = [{ ID: 'V1', Nickname: 'Civic' }, { ID: 'V2', Year: 2022, Make: 'BMW', Model: 'X3' }, { ID: 'V3', Nickname: 'Old car', Status: 'Sold' }];
HOMES = [{ id: 'HM-NEW', kind: 'main', name: 'Maple House', nickname: '', address: '9 Sample Rd, Exampleville, VA', since: '2027-04-01' }];
S.mvcNightly_();
const o = st().open;
check('a new main residence opens the checklist, from its Since date', o && o.key === 'MOVE|HM-NEW|2027-04-01' && o.homeName === 'Maple House' && o.since === '2027-04-01', J(o));
check('…its lines: the people with a license, the cars still owned, voter, USPS', o && J(o.lines.map(l => l.id)) === J(['license_ahmed', 'license_victoria', 'car_V1', 'car_V2', 'voter', 'usps']) && o.lines[3].label === 'Car registration · 2022 BMW X3', J(o && o.lines));
const f = last()['MOVE|HM-NEW|2027-04-01'];
check('one Medium flag, due 30 days after the move, naming what’s left', f && f.urgency === 'Medium' && f.due === '2027-05-01' && /You moved to Maple House on 2027-04-01/.test(f.reason) && /Virginia wants the DMV told within 30 days/.test(f.reason) && FLAGS[FLAGS.length - 1].prefix === 'MOVE|', J(f));
TODAY = '2027-04-25'; S.mvcNightly_();
check('High from three weeks after the move', last()['MOVE|HM-NEW|2027-04-01'].urgency === 'High');
check('the same home the next night: no second checklist', st().open.key === 'MOVE|HM-NEW|2027-04-01' && Object.keys(last()).length === 1);
const step = S.mvcStep_({ lastMain: { id: 'HM-NEW', address: '9 Sample Rd' } }, { id: 'HM-NEW', address: '11 Sample Rd', since: '2027-04-01' }, '2027-06-01', []);
check('the same home with a new address counts as a move', step.opened === true);
const fut = S.mvcStep_({ lastMain: { id: 'HM-OLD', address: 'x' } }, { id: 'HM-NEW', address: 'y', since: '2027-07-01' }, '2027-06-01', []);
check('a new main home that starts in the future waits for its Since date', fut.opened === false && fut.state.lastMain.id === 'HM-OLD');

console.log('\nticking');
let r = S.webMoveCheck_({ id: 'MOVE|HM-NEW|2027-04-01', line: 'usps', on: 'true' });
check('a tick saves and says how many are left', r.ok && r.left === 5 && /USPS mail forwarding · 5 left/.test(r.message) && st().open.done.usps === '2027-04-25', J(r));
check('…and the flag drops that line', !/USPS/.test(last()['MOVE|HM-NEW|2027-04-01'].reason));
r = S.webMoveCheck_({ id: 'MOVE|HM-NEW|2027-04-01', line: 'usps', on: '' });
check('untick puts it back', r.ok && !st().open.done.usps && /Unticked/.test(r.message));
['license_ahmed', 'license_victoria', 'car_V1', 'car_V2', 'voter', 'usps'].forEach(l => { r = S.webMoveCheck_({ id: 'MOVE|HM-NEW|2027-04-01', line: l, on: 'true' }); });
check('every line ticked: the flag clears, and says so', r.left === 0 && /All updated · the flag is cleared/.test(r.message) && !Object.keys(last()).length);
check('a closed or unknown checklist, or a line not on it, is refused', S.webMoveCheck_({ id: 'MOVE|X|2027-01-01', line: 'usps', on: 'true' }).ok === false && S.webMoveCheck_({ id: 'MOVE|HM-NEW|2027-04-01', line: 'boat', on: 'true' }).ok === false);
check('the card info: home, date, lines with ticks', (() => { const i = S.mvcFlagInfo_('MOVE|HM-NEW|2027-04-01'); return i && i.home === 'Maple House' && i.lines.length === 6 && i.lines.every(l => l.done); })() && S.mvcFlagInfo_('MOVE|other') === null);

console.log('\nwiring');
const NR = read('NightlyRunner.js'), WA = read('WebApp.js'), FT = read('FlagsTasks.js'), APP = read('docs/app.js'), IDX = read('docs/index.html');
check('runs nightly', /S\('mvcNightly_', 3, function\(\) \{ mvcNightly_\(\); \}\)/.test(NR));
check('the route and the card info', /case 'move_check':\s+return jsonOut_\(webMoveCheck_\(e\.parameter\)\)/.test(WA) && /if \(mi\) f\.moveCheck = mi;/.test(WA));
check('the prefix is listed', /\{ prefix: 'MOVE\|',/.test(FT));
check('the card shows its own intro, not the long reason', /!clash&&!appt&&!todo&&!mvc&&h\("div",\{className:"flag-reason"\}/.test(APP) && /'You moved to '\+mvc\.home\+' on '/.test(APP));
check('the flag card ticks each line, and the toast says what happened', /var mvc=!isDone&&flag\.moveCheck\|\|null;/.test(APP) && /onAction\('move_check',flag\.key,null,null,null,\{line:l\.id,on:ev\.target\.checked\?'true':''\}\)/.test(APP) && /move_check:res&&res\.message\?res\.message:/.test(APP) && IDX.indexOf("className:'move-tick'") !== -1);

const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
(async () => {
  if (HAS_BROWSER) {
    console.log('\nthe flag card');
    const { chromium } = require('playwright');
    const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
    const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'domcontentloaded' });
    await new Promise(r => setTimeout(r, 300));
    await page.evaluate(() => {
      document.querySelectorAll('#root').forEach(n => n.remove()); window.__acts = [];
      const host = document.createElement('div'); host.id = 'mvprobe'; document.body.appendChild(host);
      const flag = { id: 'F7', key: 'MOVE|HM-NEW|2027-04-01', date: '2027-04-02', source: 'Household', urgency: 'Medium', auto: true, resolved: false, flag: '🏠 New address: update it in these places', reason: 'LONG REASON',
        moveCheck: { home: 'Maple House', since: '2027-04-01', lines: [{ id: 'license_ahmed', label: 'Driver’s license / Real ID · Ahmed', done: false }, { id: 'usps', label: 'USPS mail forwarding', done: true }] } };
      ReactDOM.createRoot(host).render(React.createElement(FlagCard, { flag, busy: false, today: '2027-04-02', onAction: function() { window.__acts.push([].slice.call(arguments)); }, onGoto() {}, notesOn: true }));
    });
    await new Promise(r => setTimeout(r, 200));
    const txt = await page.evaluate(() => document.querySelector('#mvprobe').innerText);
    check('the card: where you moved and when, the 30-day rule, each line (done ones struck), no long reason', /You moved to Maple House/.test(txt) && /within 30 days/.test(txt) && /Driver’s license \/ Real ID · Ahmed/.test(txt) && !/LONG REASON/.test(txt)
      && await page.evaluate(() => document.querySelector('#mvprobe .move-line.done') && getComputedStyle(document.querySelector('#mvprobe .move-line.done')).textDecorationLine === 'line-through'), txt);
    await page.click('#mvprobe .move-tick[data-line="license_ahmed"]');
    const a = await page.evaluate(() => window.__acts);
    check('ticking a line sends move_check with the line', a.length === 1 && a[0][0] === 'move_check' && a[0][1] === 'MOVE|HM-NEW|2027-04-01' && a[0][5].line === 'license_ahmed' && a[0][5].on === 'true', J(a));
    check('no page errors', !errs.length, errs.join(' | '));
    await browser.close();
  } else console.log('\n(the flag card: skipped, no browser here)');
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  FAIL crashed — ' + e.message); process.exit(1); });
