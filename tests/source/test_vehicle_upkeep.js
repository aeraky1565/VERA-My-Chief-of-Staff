// Vehicle upkeep (#290; VehicleUpkeep.js). Pins:
//  - a job repeats every N months and/or N miles; whichever comes first makes it due; due / soon (14 days
//    or 500 mi) / ok / never logged; "Monthly", "Every 6 months or 5,000 mi", "Every 7,500 mi";
//  - one open Task per job, "🚗 Car wash · Civic", due on its next date, with the job's note;
//    a miles-only job gets one only within 500 mi; ticking the Task logs the job and moves it on;
//    a stopped job's Task goes;
//  - logging a visit: date, miles, cost, where; a job's last done/miles move; an oil change, service
//    or tire change also updates the car's own fields; higher miles update the car; "repeat it" makes
//    a job from a one-off visit; Undo takes it back; future dates and missing names are refused;
//  - get_vehicles carries each car's upkeep and last visits; routes and the nightly step are wired;
//  - the car card (both dashboards, the same code): the Upkeep rows, Done…, the add sheet, Undo.
// Invented cars.
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const VU = read('VehicleUpkeep.js'), WEB = read('WebApp.js'), CODE = read('Co' + 'de.js'), NR = read('NightlyRunner.js'), APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
function fnSrc(src, name) { const a = src.indexOf('function ' + name + '('); if (a === -1) throw new Error('not found: ' + name); let d = 0, j = src.indexOf('{', src.indexOf(')', a)); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); }
const VEHICLE_HEADERS = eval(CODE.match(/const VEHICLE_HEADERS\s*=\s*(\[[^\]]*\])/)[1]);
const TASK_HEADERS = ['ID', 'Task', 'Added Date', 'Due Date', 'Status', 'Recurring', 'Notes', 'Flagged', 'Completed'];

function fakeSheet(rows) {
  const grid = rows.map(r => r.slice());
  return { grid, getLastRow: () => grid.length, getLastColumn: () => Math.max(...grid.map(r => r.length)), getMaxColumns: () => Math.max(...grid.map(r => r.length)),
    getRange: (r, c, nr, nc) => ({
      getValues: () => Array.from({ length: nr || 1 }, (_, i) => Array.from({ length: nc || 1 }, (_, j) => ((grid[r - 1 + i] || [])[c - 1 + j]) ?? '')),
      getValue: () => ((grid[r - 1] || [])[c - 1]) ?? '',
      setValues: v => v.forEach((row, i) => { grid[r - 1 + i] = grid[r - 1 + i] || []; row.forEach((x, j) => { grid[r - 1 + i][c - 1 + j] = x; }); }),
      setValue: x => { grid[r - 1] = grid[r - 1] || []; grid[r - 1][c - 1] = x; } }),
    appendRow: row => grid.push(row.slice()), deleteRow: n => grid.splice(n - 1, 1) };
}
function car(o) { return VEHICLE_HEADERS.map(h => o[h] !== undefined ? o[h] : ''); }
function ctx(now) {
  const sheets = { Vehicles: fakeSheet([VEHICLE_HEADERS, car({ ID: 'veh_1', Nickname: 'Civic', 'Current Mileage': 41820 })]), Tasks: fakeSheet([TASK_HEADERS]) };
  let seq = 0;
  const c = { String, Number, Math, JSON, Date, Object, Array, parseInt, parseFloat, isNaN, Logger: { log() {} }, VEHICLE_HEADERS, TASK_HEADERS,
    TABS: { VEHICLES: 'Vehicles', TASKS: 'Tasks' }, Session: { getScriptTimeZone: () => 'UTC' }, Utilities: { formatDate: (d, tz, f) => new Date(d).toISOString().slice(0, 10) },
    getSpreadsheet: () => ({ getSheetByName: n => sheets[n] || null }), ensureSheet: (ss, name, headers) => sheets[name] || (sheets[name] = fakeSheet([headers])), tiSchema_: sh => sh,
    veraNewId_: p => p + '-' + (++seq), veraLocked_: fn => fn(), taskNextId_: () => 'TASK-' + (++seq), sheets };
  vm.createContext(c);
  vm.runInContext(VU + '\n' + fnSrc(WEB, '_vehicleSetFields_'), c);
  const at = now || '2026-12-22T15:00:00Z';
  c.Date = class extends Date { constructor(...a) { if (!a.length) super(at); else super(...a); } static now() { return new Date(at).getTime(); } };
  return c;
}
const openTasks = c => c.sheets.Tasks.grid.slice(1).filter(r => r[4] === 'Open');
const carCol = (c, h) => c.sheets.Vehicles.grid[1][VEHICLE_HEADERS.indexOf(h)];

console.log('\nthe rules');
{
  const c = ctx();
  check('how often, in words', c.vuEvery_({ months: 1 }) === 'Monthly' && c.vuEvery_({ months: 6, miles: 5000 }) === 'Every 6 months or 5,000 mi' && c.vuEvery_({ miles: 7500 }) === 'Every 7,500 mi' && c.vuEvery_({ months: 12 }) === 'Yearly');
  const T = '2026-12-22';
  let s = c.vuState_({ months: 6, miles: 5000, lastDone: '2026-09-04', lastMiles: 38900 }, 41820, T);
  check('months or miles: the next date and miles, ok when neither is near', s.nextDate === '2027-03-04' && s.nextMiles === 43900 && s.status === 'ok' && /2027-03-04 · at 43,900 mi/.test(s.chip), J(s));
  s = c.vuState_({ months: 6, miles: 5000, lastDone: '2026-09-04', lastMiles: 37000 }, 41820, T);
  check('…whichever comes first: miles within 500 → soon', s.status === 'soon', J(s));
  s = c.vuState_({ months: 6, miles: 5000, lastDone: '2026-09-04', lastMiles: 36000 }, 41820, T);
  check('…miles past → due', s.status === 'due' && /past 41,000 mi/.test(s.chip), J(s));
  s = c.vuState_({ months: 1, lastDone: '2026-11-28' }, 0, T);
  check('a monthly wash due in 6 days → soon', s.nextDate === '2026-12-28' && s.status === 'soon' && /Due in 6 days/.test(s.chip), J(s));
  check('three weeks out is still ok (soon is 14 days)', c.vuState_({ months: 1, lastDone: '2026-12-12' }, 0, T).status === 'ok');
  s = c.vuState_({ months: 1, lastDone: '2026-11-15' }, 0, T);
  check('past its date → due', s.status === 'due' && /Due now/.test(s.chip));
  check('never logged: a dated job is due now; a miles-only one asks for the last one', c.vuState_({ months: 3 }, 0, T).status === 'due' && c.vuState_({ miles: 7500 }, 41820, T).status === 'new');
  check('the 31st keeps to the month’s end', c.vuAddMonths_('2027-01-31', 1) === '2027-02-28');
  check('a miles-only job gets a Task only within 500 mi', c.vuTaskDue_({ miles: 7500 }, c.vuState_({ miles: 7500, lastMiles: 37500 }, 41820, T), 41820, T) === '' && c.vuTaskDue_({ miles: 7500 }, c.vuState_({ miles: 7500, lastMiles: 34500 }, 41820, T), 41820, T) === T);
}

console.log('\njobs and their Tasks');
{
  const c = ctx();
  let r = c.webVehicleUpkeepSave_({ vehicleId: 'veh_1', kind: 'wash', job: 'Car wash', months: 1, note: 'Full detail $75 at Sparkle', lastDone: '2026-11-28' });
  check('a monthly wash, and the reply says so', r.ok && /Saved “Car wash” on the Civic · monthly\. Its Task is in your list\./.test(r.message), r.message);
  const t = openTasks(c);
  check('its Task: "🚗 Car wash · Civic", due on its next date, with the note', t.length === 1 && t[0][1] === '🚗 Car wash · Civic' && t[0][3] === '2026-12-28' && /^Full detail \$75 at Sparkle · VERA car upkeep:VU-/.test(t[0][6]), J(t));
  check('run again: no second Task', (c.vuSyncTasks_(), openTasks(c).length === 1));
  check('a job needs a name and how often', c.webVehicleUpkeepSave_({ vehicleId: 'veh_1', job: 'X' }).ok === false && c.webVehicleUpkeepSave_({ vehicleId: 'veh_1', kind: 'other', job: '', months: 1 }).ok === false && c.webVehicleUpkeepSave_({ vehicleId: 'nope', job: 'X', months: 1 }).ok === false);
  r = c.webVehicleUpkeepSave_({ vehicleId: 'veh_1', kind: 'tires', job: 'Tire rotation', miles: 7500, lastMiles: 37500 });
  check('a miles-only job far off gets no Task yet', r.ok && openTasks(c).length === 1);
  const taskRow = c.sheets.Tasks.grid.findIndex(x => x[1] === '🚗 Car wash · Civic');
  c.sheets.Tasks.grid[taskRow][4] = 'Done'; c.sheets.Tasks.grid[taskRow][8] = '2026-12-22';
  const s = c.vuSyncTasks_();
  const wash = c.vuJobs_().find(j => j.job === 'Car wash');
  check('ticking the Task logs the job and makes the next one', s.logged === 1 && wash.lastDone === '2026-12-22' && openTasks(c).length === 1 && openTasks(c)[0][3] === '2027-01-22' && c.vuLog_().length === 1, J([s, wash, openTasks(c)]));
  r = c.webVehicleUpkeepDelete_({ id: wash.id });
  check('stopping a job: its Task goes, its visits stay', r.ok && openTasks(c).length === 0 && c.vuLog_().length === 1 && /Stopped “Car wash”/.test(r.message));
  check('…and it leaves the card', !c.vuForVehicle_('veh_1', 41820, '2026-12-22').upkeep.some(j => j.job === 'Car wash'));
}

console.log('\nlogging a visit');
{
  const c = ctx();
  const oil = c.webVehicleUpkeepSave_({ vehicleId: 'veh_1', kind: 'oil', job: 'Oil change', months: 6, miles: 5000, lastDone: '2026-09-04', lastMiles: 38900 }).id;
  let r = c.webVehicleUpkeepLog_({ vehicleId: 'veh_1', jobId: oil, date: '2026-12-22', miles: 41850, cost: '64.99', where: 'Quick Lube' });
  const j = c.vuJobs_().find(x => x.id === oil), log = c.vuLog_()[0];
  check('the job moves on and the visit is logged', r.ok && j.lastDone === '2026-12-22' && j.lastMiles === 41850 && log.cost === 64.99 && log.where === 'Quick Lube' && log.prevDone === '2026-09-04' && log.prevMiles === 38900, J([j, log]));
  check('the reply says what, the cost and the next due', /Logged oil change on the Civic · \$64\.99 · next due 2027-06-22 or 46,850 mi/.test(r.message), r.message);
  check('the car’s own fields follow (oil change, higher miles)', carCol(c, 'Last Oil Change Date') === '2026-12-22' && carCol(c, 'Last Oil Change Mileage') === 41850 && carCol(c, 'Current Mileage') === 41850 && carCol(c, 'Mileage Updated') === '2026-12-22');
  const u = c.webVehicleUpkeepUndo_({ logId: r.logId });
  const j2 = c.vuJobs_().find(x => x.id === oil);
  check('Undo takes it back: the job’s last done and miles, and the car’s fields', u.ok && j2.lastDone === '2026-09-04' && j2.lastMiles === 38900 && carCol(c, 'Last Oil Change Date') === '' && carCol(c, 'Current Mileage') === 41820 && !c.vuLog_().length && /Taken back: Oil change on 2026-12-22/.test(u.message), J(j2));
  r = c.webVehicleUpkeepLog_({ vehicleId: 'veh_1', kind: 'service', job: 'Service (30k)', date: '2026-11-12', miles: 40100, cost: 340, where: 'Dealer' });
  check('a one-off visit: logged, no job made, Last Service set', r.ok && !c.vuJobs_().some(x => x.job === 'Service (30k)') && c.vuLog_().length === 1 && carCol(c, 'Last Service') === '2026-11-12' && carCol(c, 'Current Mileage') === 41820);
  r = c.webVehicleUpkeepLog_({ vehicleId: 'veh_1', kind: 'wash', job: 'Car wash', date: '2026-12-20', repeat: true, months: 1, note: 'Full detail $75' });
  const w = c.vuJobs_().find(x => x.job === 'Car wash');
  check('"repeat it" makes a job from the visit, and says so', r.ok && w && w.months === 1 && w.lastDone === '2026-12-20' && /it now repeats/.test(r.message), r.message);
  check('a future date or no name is refused', c.webVehicleUpkeepLog_({ vehicleId: 'veh_1', kind: 'other', job: 'x', date: '2027-01-30' }).ok === false && c.webVehicleUpkeepLog_({ vehicleId: 'veh_1', kind: 'other', job: '' }).ok === false);
  const view = c.vuForVehicle_('veh_1', 41820, '2026-12-22');
  check('the card’s data: last visits newest first', view.visits.length === 2 && view.visits[0].date > view.visits[1].date, J(view.visits));
  const rank = { due: 0, soon: 1, new: 2, ok: 3 };
  check('…jobs most urgent first', view.upkeep.every((x, i, a) => !i || rank[a[i - 1].status] <= rank[x.status]), J(view.upkeep.map(x => x.status)));
  check('…each with how often, its note and its chip', view.upkeep.find(x => x.job === 'Car wash').every === 'Monthly' && view.upkeep.find(x => x.job === 'Car wash').note === 'Full detail $75' && !!view.upkeep[0].chip && view.visits.length === 2, J(view));
}

console.log('\nwiring');
{
  check('get_vehicles carries upkeep and visits', /var vu = vuForVehicle_\(String\(v\['ID'\]\)\.trim\(\), curMi \|\| 0, todayIso\); v\.upkeep = vu\.upkeep; v\.visits = vu\.visits;/.test(WEB));
  check('routes', ['save', 'delete', 'log', 'undo'].every(k => new RegExp("case 'vehicle_upkeep_" + k + "':\\s+return jsonOut_\\(webVehicleUpkeep").test(WEB)));
  check('ticking a car Task syncs; the nightly too', /notes\.indexOf\('VERA car upkeep:'\) !== -1\) \{ try \{ vuSyncTasks_\(\);/.test(WEB) && /S\('vuSyncTasks_', 1,/.test(NR));
  const blk = s => { const a = s.indexOf('// ---- VehiclesView — SHARED VERBATIM'), b = s.indexOf('// ---- /VehiclesView'); return s.slice(a, b); };
  check('the car card is the same code on both dashboards, with Upkeep', blk(APP).length > 5000 && blk(APP) === blk(LITE) && /h\(VhUpkeep,\{v:v,apiUrl:props\.apiUrl,apiToken:props\.apiToken,onChanged:props\.onChanged\}\)/.test(blk(APP)));
}

const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
(async () => {
  if (!HAS_BROWSER) { console.log('\n(the card: skipped, no browser here)\n\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }
  const { chromium } = require('playwright');
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const V = { ID: 'veh_1', Nickname: 'Civic', name: 'Civic', Year: 2021, Make: 'Honda', Model: 'Civic', 'Current Mileage': 41820, comingUp: [{ key: 'reg', label: 'Registration', when: 'Aug 2027', chip: 'OK', status: 'ok', kind: 'renew' }], history: [],
    upkeep: [{ id: 'VU-1', job: 'Car wash', kind: 'wash', every: 'Monthly', note: 'Full detail $75 at Sparkle', lastDone: '2026-11-28', status: 'soon', chip: 'Due in 6 days', months: 1 },
      { id: 'VU-2', job: 'Oil change', kind: 'oil', every: 'Every 6 months or 5,000 mi', note: '', lastDone: '2026-09-04', lastMiles: 38900, status: 'ok', chip: '2027-03-04 · at 43,900 mi', months: 6, miles: 5000 }],
    visits: [{ id: 'VL-1', job: 'Service (30k)', date: '2026-11-12', miles: 40100, cost: 340, where: 'Dealer' }] };
  for (const [name, lite] of [['full', false], ['lite', true]]) {
    console.log('\nthe car card · ' + name);
    const page = await browser.newPage({ viewport: { width: 390, height: 1100 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    if (!lite) await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'load' });
    else {
      const vendor = { 'react.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react.min.js'), 'utf8'), 'react-dom.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react-dom.min.js'), 'utf8'), 'babel.min.js': fs.readFileSync(require.resolve('@babel/standalone/babel.min.js'), 'utf8') };
      await page.route('**/*', route => { const url = route.request().url();
        if (url.startsWith('https://vera.test/dashboard-lite.html')) return route.fulfill({ contentType: 'text/html', body: LITE });
        for (const n of Object.keys(vendor)) if (url.includes(n)) return route.fulfill({ contentType: 'application/javascript', body: vendor[n] });
        return route.fulfill({ contentType: 'application/json', body: '{"ok":false}' }); });
      await page.goto('https://vera.test/dashboard-lite.html', { waitUntil: 'networkidle' });
    }
    await page.waitForFunction(() => typeof VehiclesView === 'function', null, { timeout: 20000 }).catch(() => {});
    await page.evaluate(({ v }) => {
      window.__posts = []; window.__changed = 0; try { localStorage.setItem('vera_vh_open', JSON.stringify({ veh_1: true })); } catch (e) {}
      window.apiPost = async (u, t, b) => { window.__posts.push(b); return { ok: true, message: b.action === 'vehicle_upkeep_log' ? 'Logged car wash on the Civic · next due 2027-01-22 · Task made.' : 'Saved.', logId: b.action === 'vehicle_upkeep_log' ? 'VL-9' : '' }; };
      window.apiGet = async () => ({ ok: true });
      const rt = document.getElementById('root'); if (rt) rt.style.display = 'none';
      const d = document.createElement('div'); d.id = 'vh'; d.style.padding = '0 16px'; document.body.appendChild(d);
      ReactDOM.createRoot(d).render(React.createElement(VehiclesView, { vehicles: [v], apiUrl: 'x', apiToken: 't', onChanged: () => { window.__changed++; } }));
    }, { v: V });
    await page.waitForTimeout(300);
    const rows = await page.$$eval('#vh .vh-up-row', ns => ns.map(n => n.innerText.replace(/\s+/g, ' ')));
    check(name + ': each job with how often, its note, its last time and chip', rows.length === 2 && /Car wash Monthly · note: Full detail \$75 at Sparkle · last Nov 28, 2026 Due in 6 days/.test(rows[0]) && /Every 6 months or 5,000 mi · last Sep 4, 2026 at 38,900 mi/.test(rows[1]), J(rows));
    await page.click('#vh .vh-up-row[data-job="VU-1"] .vh-up-done'); await page.waitForTimeout(60);
    check(name + ': Done… opens the log with today and the car’s miles', (await page.$eval('#vh .vh-up-miles', n => n.value)) === '41820' && /^\d{4}-\d{2}-\d{2}$/.test(await page.$eval('#vh .vh-up-date', n => n.value)));
    await page.fill('#vh .vh-up-cost', '75'); await page.fill('#vh .vh-up-where', 'Sparkle'); await page.click('#vh .vh-up-save'); await page.waitForTimeout(100);
    const sent = (await page.evaluate(() => window.__posts)).pop();
    check(name + ': it logs that job with cost and place', sent.action === 'vehicle_upkeep_log' && sent.jobId === 'VU-1' && sent.cost === '75' && sent.where === 'Sparkle' && sent.miles === '41820', J(sent));
    check(name + ': the reply shows, with Undo, and the card reloads', /Logged car wash on the Civic/.test(await page.$eval('#vh .vh-up-msg', n => n.innerText)) && !!(await page.$('#vh .vh-up-undo')) && (await page.evaluate(() => window.__changed)) === 1);
    await page.click('#vh .vh-up-undo'); await page.waitForTimeout(80);
    check(name + ': Undo sends the visit back', J((await page.evaluate(() => window.__posts)).pop()) === J({ action: 'vehicle_upkeep_undo', logId: 'VL-9' }));
    await page.click('#vh .vh-up-add'); await page.waitForTimeout(60);
    check(name + ': the add sheet: kinds, log it on, repeat off', J(await page.$$eval('#vh .vh-up-kind', ns => ns.map(n => n.textContent))) === J(['Oil change', 'Service', 'Car wash', 'Tires', 'Other']) && (await page.$eval('#vh .vh-up-log', n => n.checked)) && !(await page.$eval('#vh .vh-up-repeat', n => n.checked)));
    await page.click('#vh .vh-up-kind >> text=Car wash'); await page.click('#vh .vh-up-log'); await page.click('#vh .vh-up-repeat'); await page.waitForTimeout(40);
    check(name + ': repeat only needs how often before Save', await page.$eval('#vh .vh-up-save', n => n.disabled));
    await page.fill('#vh .vh-up-months', '1'); await page.fill('#vh .vh-up-note', 'Full detail $75 at Sparkle'); await page.click('#vh .vh-up-save'); await page.waitForTimeout(80);
    check(name + ': …then it saves a repeating job with its note', J((await page.evaluate(() => window.__posts)).pop()) === J({ action: 'vehicle_upkeep_save', vehicleId: 'veh_1', kind: 'wash', job: 'Car wash', months: '1', miles: '', note: 'Full detail $75 at Sparkle' }));
    check(name + ': last visits fold away', /Last visits · 1/.test(await page.$eval('#vh .vh-up-visits summary', n => n.innerText)));
    check(name + ': no sideways scroll, no page errors', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1) && !errs.length, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  FAIL crashed: ' + e.message); console.log('\n' + pass + ' passed, ' + (fail + 1) + ' failed'); process.exit(1); });
