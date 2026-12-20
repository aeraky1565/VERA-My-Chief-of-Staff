// Routines (#310): Routine.js, the routine routes in WebApp.js and the Routines block shared by both
// dashboards. Pins:
//  - a third set, Evening; an item with no set stays on the two mornings, not the evening;
//  - each person has their own items (Owner column; blank = Ahmed), and the viewer decides, never the
//    request: the read, add, tick, delete, move and ✨ generate only touch the viewer's own items;
//  - one start time per set, in Config (routine_start_<who>_<set>), checked as a time;
//  - holidays, PTO and Away count as weekend (moveDayOff_);
//  - "Also today": Ahmed's open Tasks due today or earlier; Victoria's chores due now (hers or
//    Either's, not a home job, not ticked), ticked through their own routes;
//  - the screen (full and lite): opens on the server's today, the start time, Evening, "Also today".
// Every name and date is invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const MR = read('Routine.js'), WEB = read('WebApp.js'), CH = read('Chores.js'), APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
function fnSrc(src, name) { const a = src.indexOf('function ' + name + '('); if (a === -1) throw new Error('not found: ' + name); let d = 0, j = src.indexOf('{', src.indexOf(')', a)); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); }
const blockOf = (src, a, b) => { const i = src.indexOf(a), j = src.indexOf(b); return i === -1 || j === -1 ? '' : src.slice(i, j); };
const HDR = ['ID', 'Item', 'Source', 'Sort', 'Checked', 'Checked At', 'Added Date', 'List', 'Owner'];
function sheetOf(rows) { let cols = Math.max(9, rows[0].length); const pad = r => { while (r.length < cols) r.push(''); return r; }; rows.forEach(pad);
  return { rows, getLastRow: () => rows.length, getMaxColumns: () => cols, getLastColumn: () => cols, insertColumnsAfter: (a, n) => { cols += n; rows.forEach(pad); }, deleteRow: r => rows.splice(r - 1, 1),
    getDataRange: () => ({ getValues: () => rows.map(r => r.slice()) }),
    getRange: (r, c, nr, nc) => ({ getValues: () => Array.from({ length: nr || 1 }, (_, i) => Array.from({ length: nc || 1 }, (_, j) => (rows[r - 1 + i] || [])[c - 1 + j] ?? '')),
      getValue: () => (rows[r - 1] || [])[c - 1] ?? '', setValue: x => { rows[r - 1][c - 1] = x; },
      setValues: v => v.forEach((row, i) => { while (rows.length < r + i) rows.push(pad([])); row.forEach((x, j) => { rows[r - 1 + i][c - 1 + j] = x; }); }) }) }; }
const TODAY = '2026-12-22';
function ctx(sheets, o) {
  o = o || {};
  const c = { String, Number, Math, JSON, Date, Object, parseInt, Array, RegExp, Logger: { log() {} }, TABS: { MORNING_ROUTINE: 'M', TASKS: 'T', CHORES: 'C' }, prompts: [], config: {},
    getSpreadsheet: () => ({ getSheetByName: n => sheets[n] || null }), Session: { getScriptTimeZone: () => 'UTC' },
    Utilities: { formatDate: (d, tz, f) => f === 'yyyyMMdd' ? TODAY.replace(/-/g, '') : f === "yyyy-MM-dd'T'HH:mm:ss" ? TODAY + 'T07:00:00' : TODAY },
    getConfigValues: () => c.config, setConfigRow_: (k, v) => { c.config[k] = v; return true; },
    hfYmd_: v => /^\d{4}-\d{2}-\d{2}/.test(String(v || '')) ? String(v).slice(0, 10) : '', schedWeekday_: (k, d) => d };
  if (o.who) c._veraWho_ = o.who;
  if (o.dayOff !== undefined) c.moveDayOff_ = () => o.dayOff;
  c.callClaudeJson_ = p => { c.prompts.push(p); return o.gen || []; };
  vm.createContext(c);
  vm.runInContext(CH + '\n' + MR + '\n' +
    ['webGenerateMorningRoutine_', 'webGetMorningRoutine_', 'webAddMorningRoutineItem_', 'webToggleMorningRoutineItem_', 'webDeleteMorningRoutineItem_', 'webMoveMorningRoutineItem_', 'mrMine_', 'findMorningRoutineRow_'].map(n => fnSrc(WEB, n)).join('\n'), c);
  return c;
}
const V = { name: 'Victoria', owner: false };
const routine = () => sheetOf([HDR.slice(),
  ['A1', 'Water', 'manual', 1, false, '', '', '', ''], ['A2', 'Old VERA step', 'vera', 2, false, '', '', 'Weekday', ''], ['A3', 'Read 10 pages', 'manual', 3, false, '', '', 'Evening', 'Ahmed'],
  ['V1', 'Lemon water', 'manual', 4, false, '', '', '', 'Victoria'], ['V2', 'VERA stretch', 'vera', 5, false, '', '', 'Weekday', 'Victoria'], ['V3', 'Skincare', 'manual', 6, false, '', '', 'Evening', 'Victoria']]);

console.log('\nthe sets and the start times');
{
  const c = ctx({ M: routine() });
  check('Evening is a set', c.mrList_('evening') === 'Evening' && c.MR_LISTS_.join() === 'Weekday,Weekend,Evening');
  check('no set = both mornings, not the evening', c.mrInList_('', 'Weekday') && c.mrInList_('', 'Weekend') && !c.mrInList_('', 'Evening') && c.mrInList_('Evening', 'Evening') && !c.mrInList_('Evening', 'Weekday'));
  check('a blank owner is Ahmed', c.mrOwnerOf_('') === 'Ahmed' && c.mrOwnerOf_(' Victoria ') === 'Victoria');
  check('a start time reads as HH:MM, or nothing', c.mrTime_('6:15') === '06:15' && c.mrTime_('21:30') === '21:30' && c.mrTime_('25:00') === '' && c.mrTime_('soon') === '' && c.mrTime_('') === '');
  check('each person’s start times come from Config', J(c.mrStarts_({ routine_start_victoria_weekend: '08:30', routine_start_ahmed_weekend: '07:00' }, 'Victoria')) === J({ Weekday: '', Weekend: '08:30', Evening: '' }));
  check('the evening prompt is its own, with no times', /EVENING/.test(c.mrPrompt_('Evening')) && /no times/.test(c.mrPrompt_('Evening')) && !/EVENING/.test(c.mrPrompt_('Weekday')));
  const cv = ctx({ M: routine() }, { who: V });
  let r = cv.webMorningRoutineStart_({ parameter: { list: 'Weekend', time: '8:30' } });
  check('saving a start time: the viewer’s key, and it says so', r.ok && cv.config.routine_start_victoria_weekend === '08:30' && r.message === 'Weekend morning starts at 08:30.', J([r, cv.config]));
  check('…a bad time or set is refused; blank clears it', cv.webMorningRoutineStart_({ parameter: { list: 'Weekend', time: 'later' } }).ok === false && cv.webMorningRoutineStart_({ parameter: { list: 'Lunch', time: '12:00' } }).ok === false
    && cv.webMorningRoutineStart_({ parameter: { list: 'Evening', time: '' } }).message === 'Evening has no start time now.');
  check('today: a holiday, PTO or Away day is a weekend morning', ctx({ M: routine() }, { dayOff: true }).mrTodayFor_(new Date(2026, 11, 22)) === 'Weekend' && ctx({ M: routine() }, { dayOff: false }).mrTodayFor_(new Date(2026, 11, 22)) === 'Weekday');
  check('…and with no day-off reader, Saturday and Sunday', ctx({ M: routine() }).mrTodayFor_(new Date(2026, 11, 19)) === 'Weekend');
}

console.log('\neach person has their own');
{
  const sh = routine(), c = ctx({ M: sh }), cv = ctx({ M: sh }, { who: V });
  check('Ahmed reads his (blank and Ahmed)', J(c.webGetMorningRoutine_().items.map(i => i.id)) === J(['A1', 'A2', 'A3']));
  const rv = cv.webGetMorningRoutine_();
  check('Victoria reads hers, with today, her start times and who', J(rv.items.map(i => i.id)) === J(['V1', 'V2', 'V3']) && rv.who === 'Victoria' && rv.today && rv.starts && 'Evening' in rv.starts);
  cv.webAddMorningRoutineItem_({ parameter: { text: 'Call Mom', list: 'Weekend' } });
  c.webAddMorningRoutineItem_({ parameter: { text: 'Coffee', list: 'Weekday' } });
  check('adding: Victoria’s item is hers, Ahmed’s stays blank', sh.rows.some(r => r[1] === 'Call Mom' && r[8] === 'Victoria' && r[7] === 'Weekend') && sh.rows.some(r => r[1] === 'Coffee' && r[8] === ''), J(sh.rows.slice(-2)));
  check('ticking someone else’s item is refused', cv.webToggleMorningRoutineItem_({ parameter: { id: 'A1' } }).ok === false && sh.rows[1][4] === false);
  check('…your own ticks', cv.webToggleMorningRoutineItem_({ parameter: { id: 'V1' } }).checked === true && sh.rows[4][4] === true);
  check('removing someone else’s item is refused', cv.webDeleteMorningRoutineItem_({ parameter: { id: 'A3' } }).ok === false && sh.rows.some(r => r[0] === 'A3'));
  const before = sh.rows.find(r => r[0] === 'A1')[3];
  check('moving your first item up doesn’t swap with Ahmed’s before it', cv.webMoveMorningRoutineItem_({ parameter: { id: 'V1', dir: '-1', list: 'Weekday' } }).action === 'no_change' && sh.rows.find(r => r[0] === 'A2')[3] === 2 && sh.rows.find(r => r[0] === 'V1')[3] === 4);
  cv.webMoveMorningRoutineItem_({ parameter: { id: 'V2', dir: '-1', list: 'Weekday' } });
  check('moving swaps with your own item before it, not Ahmed’s', sh.rows.find(r => r[0] === 'V2')[3] === 4 && sh.rows.find(r => r[0] === 'V1')[3] === 5 && sh.rows.find(r => r[0] === 'A1')[3] === before, J(sh.rows.map(r => r[0] + ':' + r[3])));
  const cg = ctx({ M: sh }, { who: V, gen: ['Sunlight', 'Breakfast'] });
  cg.webGenerateMorningRoutine_({ parameter: { list: 'Weekday' } });
  check('✨ for Victoria replaces only her VERA items on that set; Ahmed’s VERA item stays', !sh.rows.some(r => r[1] === 'VERA stretch') && sh.rows.some(r => r[1] === 'Old VERA step') && sh.rows.filter(r => r[2] === 'vera' && r[8] === 'Victoria').map(r => r[1]).join() === 'Sunlight,Breakfast', J(sh.rows.map(r => r[1] + ':' + r[8])));
  const ce = ctx({ M: sh }, { gen: ['Lay out clothes'] });
  ce.webGenerateMorningRoutine_({ parameter: { list: 'Evening' } });
  check('✨ Evening uses the evening prompt and lands on Evening', /EVENING/.test(ce.prompts[0]) && sh.rows.some(r => r[1] === 'Lay out clothes' && r[7] === 'Evening' && r[8] === ''));
}

console.log('\nalso today');
{
  const TASKH = ['ID', 'Task', 'Added', 'Due Date', 'Status'];
  const tasks = sheetOf([TASKH.slice(), ['T1', 'Pay the water bill', '', TODAY, 'Open'], ['T2', 'Renew the passport', '', '2026-12-20', 'Open'], ['T3', 'Book the dentist', '', '2026-12-29', 'Open'], ['T4', 'Done thing', '', TODAY, 'Done'], ['T5', 'Someday', '', '', 'Open']]);
  const CHH = ['ID', 'Chore', 'Cadence', 'Sort', 'Checked', 'Checked At', 'Added Date', 'Last Done', 'Due By', 'Owner', 'Home'];
  // Dec 22 2026 is a Tuesday; the weekly reset is Friday (5), so weekly chores aren't due until Thu–Fri; daily ones are.
  const chores = sheetOf([CHH.slice(), ['c1', 'Water the plants', 'Daily', 1, false, '', '', '', '', 'Victoria', ''], ['c2', 'Mop floors', 'Weekly', 2, false, '', '', '', '', 'Victoria', ''],
    ['c3', 'Wipe counters', 'Daily', 3, false, '', '', '', '', 'Either', ''], ['c4', 'Take out recycling', 'Daily', 4, false, '', '', '', '', 'Ahmed', ''], ['c5', 'Feed the fish', 'Daily', 5, true, '', '', '', '', 'Victoria', ''],
    ['c6', 'Change the filter', 'Daily', 6, false, '', '', '', '', 'Victoria', 'h1']]);
  const c = ctx({ M: routine(), T: tasks, C: chores });
  const a = c.mrAlsoToday_('Ahmed', true, TODAY);
  check('Ahmed: open Tasks due today or earlier, oldest first; not later, not done, not undated', J(a.map(x => [x.kind, x.id, x.overdue])) === J([['task', 'T2', true], ['task', 'T1', false]]), J(a));
  const v = c.mrAlsoToday_('Victoria', false, TODAY);
  check('Victoria: her chores and Either’s due now; not Ahmed’s, not ticked, not a home job, not a weekly one days away', J(v.map(x => [x.kind, x.id])) === J([['chore', 'c1'], ['chore', 'c3']]), J(v));
  const rv = ctx({ M: routine(), T: tasks, C: chores }, { who: V }).webGetMorningRoutine_();
  check('the read carries it for the viewer', J(rv.alsoToday.map(x => x.id)) === J(['c1', 'c3']));
}

console.log('\nroutes, the shared block and the screens');
check('the start-time route', /case 'morning_routine_start':\s+return jsonOut_\(webMorningRoutineStart_\(e\)\);/.test(WEB));
const A = blockOf(APP, '// ---- Routines (#310)', '// ---- /Routines ----'), L = blockOf(LITE, '// ---- Routines (#310)', '// ---- /Routines ----');
check('the Routines block is the same word for word in both dashboards', A.length > 2000 && A === L);
check('lite: Health › Body › My routine', /\{id:'body',label:'Body',icon:'💪',items:\['routine'(,'movement')?\]\}/.test(LITE) && /\{ id: 'routine', label: '☀️ My routine' \}/.test(LITE) && /sub === 'routine' \? <MorningRoutineTab apiUrl=\{apiUrl\} apiToken=\{apiToken\} \/>/.test(LITE));
check('full: the tab is Routines', /\{id:'morning_routine',label:'☀️ Routines',featureKey:'morning_routine'\}/.test(APP));
const U = { String, Number, Math, JSON, Date, RegExp, isNaN, Object, Array }; vm.createContext(U);
vm.runInContext(['mrShown_', 'mrSetName_', 'mrNiceTime_'].map(n => fnSrc(APP, n)).join('\n'), U);
const ITEMS = [{ id: 'a', sort: 1, list: '' }, { id: 'b', sort: 2, list: 'Evening' }, { id: 'c', sort: 3, list: 'Weekday' }];
check('the screen: Evening shows only evening items; mornings show the no-set ones', J(U.mrShown_(ITEMS, 'Evening').map(i => i.id)) === J(['b']) && J(U.mrShown_(ITEMS, 'Weekday').map(i => i.id)) === J(['a', 'c']));
check('…set names and times', U.mrSetName_('Evening') === 'Evening' && U.mrSetName_('Weekend') === 'Weekend morning' && U.mrNiceTime_('08:30') === '8:30 AM' && U.mrNiceTime_('21:05') === '9:05 PM');

const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
(async () => {
  if (!HAS_BROWSER) { console.log('\n(the screens: skipped, no browser here)\n\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }
  const { chromium } = require('playwright');
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  // The server's today is never the browser's, so opening on it is the server's doing (a weekday PTO, or a Saturday at work).
  const ST = [0, 6].indexOf(new Date().getDay()) !== -1 ? 'Weekday' : 'Weekend';
  const ITEMS2 = [{ id: 'w1', text: 'Water', sort: 1, list: '' }, { id: 'w2', text: 'Slow breakfast', sort: 2, list: ST }, { id: 'e1', text: 'Phone on the charger', sort: 3, list: 'Evening' }];
  for (const [name, lite] of [['full', false], ['lite', true]]) {
    console.log('\n' + name + ' @390');
    const page = await browser.newPage({ viewport: { width: 390, height: 950 } });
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
    await page.waitForFunction(() => typeof MorningRoutineTab === 'function', null, { timeout: 15000 }).catch(() => {});
    await page.evaluate(({ items, lite, st }) => {
      window.__ev = []; window.confirm = () => true;
      const also = lite ? [{ kind: 'chore', id: 'c1', text: 'Water the plants', due: '2026-12-22', overdue: false }] : [{ kind: 'task', id: 'T2', text: 'Renew the passport', due: '2026-12-20', overdue: true }];
      window.apiGet = async (u, t, p) => { window.__ev.push(p);
        if (p.action === 'morning_routine') return { ok: true, items: JSON.parse(JSON.stringify(items)), today: st, starts: { Weekday: st === 'Weekday' ? '08:30' : '', Weekend: st === 'Weekend' ? '08:30' : '', Evening: '' }, alsoToday: also, who: lite ? 'Victoria' : 'Ahmed' };
        if (p.action === 'morning_routine_start') return { ok: true, message: 'Evening starts at 21:30.' };
        return { ok: true }; };
      var rt = document.getElementById('root'); if (rt) rt.style.display = 'none'; var d = document.createElement('div'); d.id = 'mr'; d.style.padding = '0 16px'; document.body.appendChild(d);
      ReactDOM.createRoot(d).render(React.createElement(MorningRoutineTab, { apiUrl: 'u', apiToken: 't' }));
    }, { items: ITEMS2, lite, st: ST });
    await page.waitForTimeout(250);
    check(name + ': opens on the server’s today, not the browser’s, with its start time', (await page.$eval('#mr .mr-chip.on', n => n.textContent)) === ST + ' · today' && new RegExp(ST + ' morning · starts 8:30 AM').test(await page.$eval('#mr .mr-sum', n => n.innerText)));
    check(name + ': that morning shows the no-set items and its own', J(await page.$$eval('#mr .mr-list .mr-row', ns => ns.map(n => n.dataset.item))) === J(['w1', 'w2']));
    const alsoTxt = await page.$eval('#mr .mr-also', n => n.innerText).catch(() => '');
    check(name + ': Also today, ' + (lite ? 'her chores' : 'from Tasks'), lite ? /Also today · your chores/i.test(alsoTxt) && /Water the plants/.test(alsoTxt) : /Also today · from Tasks/i.test(alsoTxt) && /Renew the passport/.test(alsoTxt) && /overdue/.test(alsoTxt), alsoTxt);
    await page.click('#mr .mr-also-row .mr-check'); await page.waitForTimeout(80);
    const last = (await page.evaluate(() => window.__ev)).pop();
    check(name + ': ticking it goes through ' + (lite ? 'Chores' : 'Tasks') + ', and says so', (lite ? J(last) === J({ action: 'toggle_chore', id: 'c1', checked: 'true' }) : J(last) === J({ action: 'complete_task', id: 'T2' }))
      && new RegExp(lite ? 'Done: Water the plants, on Chores too\\.' : 'Done: Renew the passport, in Tasks too\\.').test(await page.$eval('#mr .mr-msg', n => n.innerText).catch(() => '')) && !(await page.$('#mr .mr-also-row')));
    await page.click('#mr .mr-chip >> text=/^Evening/'); await page.waitForTimeout(60);
    check(name + ': Evening shows only evening items, and no “both mornings” box', J(await page.$$eval('#mr .mr-list .mr-row', ns => ns.map(n => n.dataset.item))) === J(['e1']) && !(await page.$('#mr .mr-both')));
    await page.fill('#mr .mr-start-in', '21:30'); await page.click('#mr .mr-add-in'); await page.waitForTimeout(80);
    check(name + ': a start time saves for that set, and says so', J((await page.evaluate(() => window.__ev)).filter(p => p.action === 'morning_routine_start').pop()) === J({ action: 'morning_routine_start', list: 'Evening', time: '21:30' })
      && /Evening starts at 21:30\./.test(await page.$eval('#mr .mr-msg', n => n.innerText).catch(() => '')));
    await page.fill('#mr .mr-add-in', 'Floss'); await page.click('#mr .mr-add-btn'); await page.waitForTimeout(80);
    check(name + ': adding on Evening goes to Evening', J((await page.evaluate(() => window.__ev)).filter(p => p.action === 'morning_routine_add').pop()) === J({ action: 'morning_routine_add', text: 'Floss', source: 'manual', list: 'Evening' }));
    check(name + ': no page errors', errs.length === 0, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
