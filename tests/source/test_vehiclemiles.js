// Miles over time (VehicleMiles.js). Pins:
//  - a year of readings → "Last 12 months: N mi", read straight-line between readings;
//    2–12 months → "On pace for N mi a year"; under two months or one reading → no line;
//  - against a typical year (Config vehicle_typical_miles, else 12,000): within 10% reads
//    "about a typical year", else "N% under/over"; with two years, the year before the same way;
//  - a typo lower than an earlier reading is left out; one reading a day (the highest);
//  - every new Current Mileage is kept (Update miles, oil, tires, service, a new car), the
//    same miles twice are kept once, and an upkeep visit's miles aren't kept twice (the
//    upkeep log already has them, on the visit's day);
//  - the card shows the line and a Miles log in both dashboards; the insurance renewal flag
//    carries the line, the other flags don't.
// Every car, mile and date is invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const VM = read('VehicleMiles.js'), REN = read('Renewals.js'), WEB = read('WebApp.js'), VU = read('VehicleUpkeep.js'), APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;

// ---- a small world ------------------------------------------------------------------------
function world() {
  const rows = [];
  const tab = { rows, getLastRow: () => rows.length + 1, appendRow: r => rows.push(r.slice()),
    getRange: (r, c, nr, nc) => ({ getValues: () => rows.slice(r - 2, r - 2 + nr).map(x => x.slice(c - 1, c - 1 + nc)) }) };
  const c = vm.createContext({ console, Logger: { log() {} }, Session: { getScriptTimeZone: () => 'America/New_York' },
    Utilities: { formatDate: () => '2026-12-21T09:00' }, getSpreadsheet: () => ({ getSheetByName: n => n === 'Vehicle Miles' ? tab : null }),
    ensureSheet: () => tab, tiSchema_: s => s, getConfigValues: () => ({}) });
  vm.runInContext(REN + '\n' + VM, c);
  return { c, tab };
}
const { c, tab } = world();
const R = (date, miles, source) => ({ date, miles, source: source || '' });

console.log('\nthe line');
let s = c.vmSummary_([R('2025-12-01', 30000), R('2026-06-01', 34700), R('2026-12-01', 39400)], 12000);
check('a year of readings: last 12 months', s.kind === 'year' && s.miles === 9400 && s.line === 'Last 12 months: 9,400 mi · 22% under a typical year (12,000)', J(s));
s = c.vmSummary_([R('2025-11-01', 29000), R('2026-01-01', 31000), R('2026-12-01', 40000)], 12000);
check('the year’s start is read between readings', s.kind === 'year' && Math.abs(s.miles - (40000 - (29000 + 2000 * 30 / 61))) <= 1, J(s));
s = c.vmSummary_([R('2026-09-01', 50000), R('2026-12-01', 53000)], 12000);
check('three months: on pace for a year', s.kind === 'pace' && s.miles === Math.round(3000 / 91 * 365) && /^On pace for 12,033 mi a year · about a typical year \(12,000\)$/.test(s.line), J(s));
check('under two months: no line', c.vmSummary_([R('2026-11-01', 50000), R('2026-12-10', 51000)], 12000).line === '');
check('one reading: no line', c.vmSummary_([R('2026-12-01', 50000)], 12000).line === '');
s = c.vmSummary_([R('2024-12-01', 10000), R('2025-12-01', 19500), R('2026-12-01', 29000)], 12000);
check('two years: about the same as the year before', s.prior === 9500 && /· about the same as the year before$/.test(s.line), J(s));
s = c.vmSummary_([R('2024-12-01', 10000), R('2025-12-01', 18000), R('2026-12-01', 32000)], 12000);
check('…or how much more', s.prior === 8000 && s.line === 'Last 12 months: 14,000 mi · 17% over a typical year (12,000) · 75% more than the year before', s.line);
s = c.vmSummary_([R('2024-12-01', 10000), R('2025-12-01', 22000), R('2026-12-01', 30000)], 12000);
check('…or less', /· 33% less than the year before$/.test(s.line), s.line);
check('the typical year comes from Config', c.vmTypical_({ vehicle_typical_miles: '9,000' }) === 9000 && c.vmTypical_({}) === 12000 && c.vmTypical_({ vehicle_typical_miles: 'lots' }) === 12000);
check('…and is used', /under a typical year \(15,000\)/.test(c.vmSummary_([R('2025-12-01', 30000), R('2026-12-01', 39400)], 15000).line));

console.log('\ncleaning');
const cl = c.vmClean_([R('2026-03-01', 41000), R('2026-01-01', 40000), R('2026-02-01', 4100), R('2026-03-01', 40900), R('bad', 5), R('2026-04-01', 0)]);
check('oldest first, a typo lower than before left out, one a day (the highest), undated and zero dropped', J(cl.map(x => [x.date, x.miles])) === J([['2026-01-01', 40000], ['2026-03-01', 41000]]), J(cl));

console.log('\nkeeping readings');
check('a reading is kept', c.vmLog_('veh_1', '40,250', '2026-12-21', 'update') === true && J(tab.rows[0].slice(0, 4)) === J(['2026-12-21', 'veh_1', 40250, 'update']));
check('the same miles again: kept once', c.vmLog_('veh_1', 40250, '2026-12-22', 'update') === false && tab.rows.length === 1);
check('another car’s same miles: kept', c.vmLog_('veh_2', 40250, '2026-12-22', 'update') === true && tab.rows.length === 2);
check('no miles or no date: nothing', c.vmLog_('veh_1', '', '2026-12-22') === false && c.vmLog_('veh_1', 41000, '') === false && tab.rows.length === 2);
const card = c.vmForVehicle_({ ID: 'veh_1', 'Current Mileage': 52000, 'Mileage Updated': '2026-12-01' }, { veh_1: [R('2025-12-01', 40000, 'update'), R('2026-06-01', 46000, 'upkeep: Oil change')] }, 12000);
check('the card: the car’s own miles count, the log is newest first', card.line === 'Last 12 months: 12,000 mi · about a typical year (12,000)' && card.log[0].miles === 52000 && card.log[2].miles === 40000, J(card));

console.log('\nthe wiring');
check('every new Current Mileage is kept, except an upkeep visit’s', /if \(fields\['Current Mileage'\] !== undefined && fields\['Current Mileage'\] !== '' && !fields\._milesOn && typeof vmLog_ === 'function'\) vmLog_\(id, fields\['Current Mileage'\], fields\['Mileage Updated'\], 'update'\);/.test(WEB));
check('an upkeep visit marks its miles', /fields\['Current Mileage'\] = miles; fields\['Mileage Updated'\] = today; fields\._milesOn = date; \}/.test(VU));
check('upkeep visits with miles are read from the upkeep log', /vuLog_\(\)\.forEach\(function\(x\) \{ if \(x\.miles\) add\(x\.vehicle, x\.date, x\.miles, 'upkeep: ' \+ x\.job\); \}\)/.test(VM));
check('a new car’s miles are kept', /if \(p\['Current Mileage'\] && typeof vmLog_ === 'function'\) vmLog_\(id, p\['Current Mileage'\], p\['Mileage Updated'\], 'added'\);/.test(WEB));
check('get_vehicles adds the line and the log', /v\.milesLine = vm\.line; v\.milesLog = vm\.log;/.test(WEB) && /vmAll = vmReadings_\(\); vmTyp = vmTypical_\(getConfigValues\(\)\);/.test(WEB));

console.log('\nthe insurance renewal flag');
const v = { ID: 'veh_1', Nickname: 'Family SUV', 'Insurance Expiry': '2027-01-05', 'Registration Expiry': '2027-01-10', milesLine: 'Last 12 months: 9,400 mi · 22% under a typical year (12,000)' };
const w = c.renewalWantedFlags_([v], '2026-12-21');
const ins = Object.keys(w.renewals).find(k => /_insurance_/.test(k)), reg = Object.keys(w.renewals).find(k => /_registration_/.test(k));
check('the insurance flag carries the miles', ins && /Miles: Last 12 months: 9,400 mi · 22% under a typical year \(12,000\)\.$/.test(w.renewals[ins].reason), ins && w.renewals[ins].reason);
check('…the registration flag doesn’t', reg && !/Miles:/.test(w.renewals[reg].reason));
check('…and a car with no line adds nothing', !/Miles:/.test(c.renewalWantedFlags_([Object.assign({}, v, { milesLine: '' })], '2026-12-21').renewals[ins].reason));

console.log('\nthe card (both dashboards)');
const blk = src => { const i = src.indexOf('// ---- VehiclesView — SHARED VERBATIM'), j = src.indexOf('// ---- /VehiclesView'); return i === -1 || j === -1 ? '' : src.slice(i, j); };
check('the Vehicles block is the same word for word in both', blk(APP).length > 5000 && blk(APP) === blk(LITE));
check('the line sits under the card’s header', /v\.milesLine&&h\('div',\{className:'vh-miles-line'/.test(blk(APP)));
check('the Miles log folds under History', /\(v\.milesLog\|\|\[\]\)\.length>0&&fold\('Miles log'/.test(blk(APP)));

// Dec 30 bug: Update miles saved, then the card's refresh called loadVehicles, which Home Front can't see,
// and the save read "Couldn't save: loadVehicles is not defined". The page passes the refresh down instead.
{ const hf = (APP.match(/function HomeFrontTab\(\{[^}]*\}\)\{[\s\S]*?\n/) || [''])[0];
  console.log('\nthe refresh after a save (Dec 30)');
  check('Home Front gets the vehicles refresh from the page, and calls that', /onVehicleSafetyInspect,onReloadVehicles,coupons/.test(APP) && /onChanged:function\(\)\{if\(onReloadVehicles\)onReloadVehicles\(\);\}/.test(APP) && /onReloadVehicles:function\(\)\{loadVehicles\(apiUrl,apiToken\);\}/.test(APP));
  check('…and never calls loadVehicles itself (it isn’t in scope there)', hf.length > 100 && hf.indexOf('loadVehicles(') === -1);
  const call = "setMsg({id:id,text:okText||'Saved.'});try{if(props.onChanged)props.onChanged();}catch(e){}return r;})";
  check('a refresh that fails never turns a save into “Couldn’t save” (both dashboards)', APP.indexOf(call) !== -1 && LITE.indexOf(call) !== -1);
}
(async () => {
  let chromium = null; try { chromium = require('playwright').chromium; } catch (e) {}
  const exe = process.env.CHROMIUM_PATH;
  if (!chromium || !exe || !fs.existsSync(exe)) { console.log('\n(browser checks skipped: no browser here)'); return done(); }
  const browser = await chromium.launch({ executablePath: exe });
  const V = [{ ID: 'veh_1', name: 'Family SUV', Nickname: 'Family SUV', 'Current Mileage': 52000, milesAge: 3, milesStale: false, comingUp: [], history: [],
    milesLine: 'Last 12 months: 9,400 mi · 22% under a typical year (12,000)', milesLog: [{ date: '2026-12-01', miles: 52000, source: 'card' }, { date: '2026-06-01', miles: 46000, source: 'upkeep: Oil change' }] },
    { ID: 'veh_2', name: 'Commuter', Nickname: 'Commuter', 'Current Mileage': 1000, milesAge: 1, milesStale: false, comingUp: [], history: [], milesLine: '', milesLog: [] }];
  for (const file of ['index.html', 'dashboard-lite.html']) {
    const L = file === 'index.html' ? 'full' : 'lite';
    const page = await browser.newPage({ viewport: { width: 390, height: 1000 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    if (file === 'index.html') await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'load' });
    else {
      const vendor = { 'react.production.min.js': read('docs/react.min.js'), 'react-dom.production.min.js': read('docs/react-dom.min.js'), 'babel.min.js': fs.readFileSync(require.resolve('@babel/standalone/babel.min.js'), 'utf8') };
      await page.route('**/*', route => { const url = route.request().url();
        if (url.startsWith('https://vera.test/dashboard-lite.html')) return route.fulfill({ contentType: 'text/html', body: LITE });
        for (const n of Object.keys(vendor)) if (url.includes(n)) return route.fulfill({ contentType: 'application/javascript', body: vendor[n] });
        return route.fulfill({ contentType: 'application/json', body: '{"ok":false}' }); });
      await page.goto('https://vera.test/dashboard-lite.html', { waitUntil: 'networkidle' });
    }
    await page.waitForFunction(() => typeof VehiclesView === 'function', null, { timeout: 20000 }).catch(() => {});
    await page.evaluate(V => { const root = document.getElementById('root'); if (root) root.style.display = 'none';
      window.fetch = () => Promise.resolve({ json: () => Promise.resolve({ ok: true }) });
      const host = document.createElement('div'); host.id = 'vh'; document.body.prepend(host);
      ReactDOM.createRoot(host).render(React.createElement(VehiclesView, { vehicles: V, loading: false, apiUrl: 'https://vera.test/exec', apiToken: 't', onChanged: () => {} })); }, V);
    await new Promise(r => setTimeout(r, 300));
    for (const id of ['veh_1', 'veh_2']) { const open = await page.$('#vh [data-vid="' + id + '"] .vh-miles-line, #vh [data-vid="' + id + '"] .vh-fold'); if (!open) await page.click('#vh [data-vid="' + id + '"] .vh-head').catch(() => {}); }
    await new Promise(r => setTimeout(r, 200));
    const t = sel => page.$eval('#vh ' + sel, n => n.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');
    check(L + ': the card says the 12 months', (await t('[data-vid="veh_1"] .vh-miles-line')) === 'Last 12 months: 9,400 mi · 22% under a typical year (12,000)', await t('[data-vid="veh_1"] .vh-miles-line'));
    await page.click('#vh [data-vid="veh_1"] summary:has-text("Miles log")').catch(() => {});
    const log = await t('[data-vid="veh_1"] .vh-miles-log');
    check(L + ': the Miles log lists each reading, a visit by name', /Dec 1.*52,000 mi/.test(log) && /Jun 1.*46,000 mi · Oil change/.test(log), log);
    check(L + ': a car without a year has no line and no log', (await page.$('#vh [data-vid="veh_2"] .vh-miles-line')) === null && (await page.$('#vh [data-vid="veh_2"] .vh-miles-log')) === null);
    check(L + ': no page errors', errs.length === 0, J(errs));
    await page.close();
  }
  await browser.close();
  done();
})();
function done() { console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }
