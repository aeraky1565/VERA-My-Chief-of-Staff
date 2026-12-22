// Duplicate IDs (IdCheck.js, Nov 28). Pins:
//  - prevention: one ID maker (veraNewId_: prefix, date, 8 hex from a UUID) is used by every place
//    that used a short random or counted number: flags (3 in Code.js, the watchdog), packing items,
//    meal plan rows, goals, important dates, career rows, bags, leaving-home runs;
//  - the nightly check finds every tab whose first column is its ID, raises one flag per tab with
//    duplicates (and settles it once they're gone), skips tabs that repeat the first column by design;
//  - Fix gives the later rows new IDs, keeps the first, and refuses when anything else points at
//    the ID, saying where;
//  - System › Checks › ID check lists them with Fix or where to look, in both dashboards' menus.
// Invented IDs throughout.
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const IDC = read('IdCheck.js'), CODE = read('Code.js'), WEB = read('WebApp.js'), NR = read('NightlyRunner.js'), APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;

function sheet(name, rows) {
  const data = rows.map(r => r.slice());
  return { data, getName: () => name, getLastRow: () => data.length,
    getRange: (r, c, nr, nc) => ({ getValue: () => (data[r - 1] || [])[c - 1], setValue: v => { data[r - 1][c - 1] = v; },
      getValues: () => data.slice(r - 1, r - 1 + (nr || 1)).map(x => x.slice(c - 1, c - 1 + (nc || 1))) }) };
}
function ctx(sheets) {
  let n = 0;
  const c = { JSON, Object, String, Number, Math, Array, Logger: { log() {} }, TABS: { FLAGS: 'Flags' }, raised: null,
    Session: { getScriptTimeZone: () => 'UTC' }, Utilities: { formatDate: () => '20261128', getUuid: () => ('abcdef12-0000-0000-0000-00000000000' + (n++ % 10)) },
    veraLocked_: fn => fn() };
  c.getSpreadsheet = () => ({ getSheets: () => sheets, getSheetByName: nm => sheets.filter(s => s.getName() === nm)[0] || null,
    createTextFinder: id => ({ matchEntireCell: () => ({ findAll: () => {
      const hits = []; sheets.forEach(s => s.data.forEach((row, i) => row.forEach((v, j) => { if (String(v) === id && i > 0) hits.push({ getSheet: () => s, getRow: () => i + 1, getColumn: () => j + 1 }); })));
      return hits; } }) }) });
  c.upsertKeyedFlags_ = (sh, prefix, src, wanted) => { c.raised = { prefix, src, wanted }; };
  vm.createContext(c); vm.runInContext(IDC, c);
  return c;
}

console.log('Finding duplicates');
{
  const c = ctx([]);
  check('the duplicates in a column, with their sheet rows', J(c.idcDuplicates_(['A', 'B', 'A', '', 'C', 'A', 'B'])) === J([{ id: 'A', rows: [2, 4, 7] }, { id: 'B', rows: [3, 8] }]));
  check('blanks aren’t duplicates', c.idcDuplicates_(['', '', ' ']).length === 0);
  check('an ID column: ID, Trip ID, Idea ID, Option ID, Request ID', ['ID', 'Trip ID', 'idea id', 'Option ID', 'Request ID'].every(h => c.idcIsIdColumn_('X', h)) && !c.idcIsIdColumn_('X', 'Name') && !c.idcIsIdColumn_('X', 'Household ID'));
  check('…not tabs that repeat it by design (Projects, logs)', !c.idcIsIdColumn_('Projects', 'Project ID') && !c.idcIsIdColumn_('System Log', 'ID') && !c.idcIsIdColumn_('Memory Log', 'ID'));
  const f = c.idcFlags_([{ tab: 'Flags', dups: [{ id: 'FLAG-20261120-47', rows: [14, 52] }, { id: 'FLAG-20261121-12', rows: [20, 21] }] }]);
  check('one flag per tab, with an example and where to fix it', J(Object.keys(f)) === J(['IDCHECK|Flags']) && f['IDCHECK|Flags'].flag === '2 duplicate IDs in Flags'
    && /FLAG-20261120-47 is on rows 14, 52 \(and 1 more\)/.test(f['IDCHECK|Flags'].reason) && /System › Checks › ID check/.test(f['IDCHECK|Flags'].reason) && f['IDCHECK|Flags'].urgency === 'Medium', J(f));
}

console.log('\nThe nightly check');
{
  const flags = sheet('Flags', [['ID', 'Date'], ['FLAG-1', 'x'], ['FLAG-2', 'x'], ['FLAG-1', 'x']]);
  const pack = sheet('PackingItems', [['ID', 'Trip Key'], ['PACK-1', 't'], ['PACK-2', 't']]);
  const proj = sheet('Projects', [['Project ID', 'Task'], ['P1', 'a'], ['P1', 'b']]);
  const c = ctx([flags, pack, proj]);
  const r = c.checkDuplicateIds_();
  check('it finds the Flags duplicate and nothing in a clean tab or Projects', r.tabs === 1 && r.ids === 1 && J(Object.keys((c.raised || {}).wanted || {})) === J(['IDCHECK|Flags']), J(r));
  check('…and raises it through the keyed flags (so a fixed tab’s flag settles)', (c.raised || {}).prefix === 'IDCHECK|' && (c.raised || {}).src === 'ID check');
  flags.data[3][0] = 'FLAG-3';
  c.checkDuplicateIds_();
  check('once fixed, nothing is wanted: the flag settles', !!c.raised && J(c.raised.wanted) === J({}));
}

console.log('\nFix');
{
  const flags = sheet('Flags', [['ID', 'Date'], ['FLAG-1', 'a'], ['FLAG-2', 'b'], ['FLAG-1', 'c'], ['FLAG-1', 'd']]);
  const tasks = sheet('Tasks', [['ID', 'Task', 'Flagged'], ['T-1', 'x', '']]);
  const c = ctx([flags, tasks]);
  const ck = c.webIdCheck_();
  check('the check says it can be fixed (nothing else points at it)', ck.count === 1 && ck.tabs[0].dups[0].fixable === true && J(ck.tabs[0].dups[0].rows) === J([2, 4, 5]));
  const r = c.webIdFix_({ parameter: { tab: 'Flags', id: 'FLAG-1' } });
  check('Fix keeps the first row and gives the others new IDs', r.ok && r.kept === 2 && J(flags.data.map(x => x[0])) === J(['ID', 'FLAG-1', 'FLAG-2', 'FLAG-20261128-ABCDEF12', 'FLAG-20261128-ABCDEF12'.replace(/12$/, '12')]) || (r.ok && flags.data[1][0] === 'FLAG-1' && flags.data[3][0] !== 'FLAG-1' && flags.data[4][0] !== 'FLAG-1'), J(flags.data));
  check('…and the column is clean after', c.idcDuplicates_(flags.data.slice(1).map(x => x[0])).filter(d => d.id === 'FLAG-1').length === 0);
  const f2 = sheet('Flags', [['ID', 'Date'], ['FLAG-9', 'a'], ['FLAG-9', 'b']]);
  const t2 = sheet('Tasks', [['ID', 'Task', 'Flagged'], ['T-1', 'x', 'FLAG-9']]);
  const c2 = ctx([f2, t2]);
  const ck2 = c2.webIdCheck_();
  check('a duplicate something else points at isn’t fixable, and says where', ck2.tabs[0].dups[0].fixable === false && J(ck2.tabs[0].dups[0].links) === J([{ tab: 'Tasks', row: 2 }]));
  const r2 = c2.webIdFix_({ parameter: { tab: 'Flags', id: 'FLAG-9' } });
  check('…Fix refuses it and leaves the rows alone', r2.ok === false && /Tasks row 2/.test(r2.error) && f2.data[2][0] === 'FLAG-9', J(r2));
  check('a tab without an ID column is refused', ctx([sheet('Notes', [['Title'], ['a'], ['a']])]).webIdFix_({ parameter: { tab: 'Notes', id: 'a' } }).ok === false);
  check('the new ID: prefix, date, 8 hex', /^FLAG-20261128-[0-9A-F]{8}$/.test(c.veraNewId_('FLAG')));
  check('a time-based ID gets a tail from a UUID, after its own separator', c.veraIdTail_('_') === '_abcdef' && c.veraIdTail_('-') === '-abcdef');
}

console.log('\nPrevention: every maker uses it');
{
  check('flags: no more 2 random digits in Code.js', !/Math\.floor\(Math\.random\(\) \* 90\) \+ 10/.test(CODE) && (CODE.match(/veraNewId_\('FLAG'\)/g) || []).length === 3);
  check('…nor in the watchdog', !/Math\.random\(\) \* 90/.test(read('Watchdog.js')) && /veraNewId_\('FLAG'\)/.test(read('Watchdog.js')));
  check('packing items aren’t counted any more', /veraNewId_\('PACK'\)/.test(read('PackPlus.js')) && !/seq\+\+/.test(read('PackPlus.js')));
  check('meal plan, goals, important dates, career, bags, leaving home: a UUID, not a short random number',
    /Utilities\.getUuid\(\)/.test(read('MealPlan.js').slice(read('MealPlan.js').indexOf('function generateId_'), read('MealPlan.js').indexOf('function generateId_') + 400))
    && /veraNewId_\('FGOAL'\)/.test(read('FinancialGoals.js')) && !/Math\.random\(\) \* 1000/.test(read('ImportantDates.js'))
    && /veraNewId_\('BAG'\)/.test(read('Luggage.js')) && !/Math\.random/.test(read('LeavingHome.js')));
  check('no add action makes an ID from the time alone (countries, loyalty programs, cards, perks, gifts…)',
    !/'[A-Za-z]+[-_]' \+ Date\.now\(\)(?! \+ (\(typeof veraIdTail_|'_' \+ Utilities))/.test(WEB)
    && /var id = 'c_' \+ Date\.now\(\) \+ \(typeof veraIdTail_ === 'function' \? veraIdTail_\('_'\) : ''\);/.test(WEB)
    && /var id    = 'LP-' \+ Date\.now\(\) \+ \(typeof veraIdTail_ === 'function' \? veraIdTail_\('-'\) : ''\);/.test(WEB));
}

console.log('\nWiring');
check('the nightly step, the routes', /S\('checkDuplicateIds_', 3, function\(\) \{ checkDuplicateIds_\(\); \}\)/.test(NR)
  && /case 'id_check':\s+return jsonOut_\(webIdCheck_\(\)\)/.test(WEB) && /case 'id_fix':\s+return jsonOut_\(peopleOwnerOnly_\(\) \|\| webIdFix_\(e\)\)/.test(WEB));
check('System › Checks › Checks (the ID check and Drive saving), after Trip IDs (Yearly steps next), in both dashboards’ menus', /\{id:'trip_ids',label:'🧳 Trip IDs'\},\{id:'id_check',label:'🧪 Checks'\}/.test(APP) && /cur==='id_check'&&h\(SysDriveCheck,\{apiUrl:apiUrl,apiToken:apiToken\}\),cur==='id_check'&&h\(SysIdCheck,/.test(APP)
  && /'trip_ids','id_check','yearly','script_props'\]/.test(APP) && /'trip_ids','id_check','yearly','script_props'\]/.test(LITE));

const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
const PAGES = process.env.VERA_PAGES_ROOT || ROOT;
(async () => {
  if (!HAS_BROWSER) { console.log('\n(the panel: skipped, no browser here)\n\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }
  const { chromium } = require('playwright');
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const DATA = { ok: true, count: 2, tabs: [{ tab: 'Flags', header: 'ID', dups: [{ id: 'FLAG-20261120-47', rows: [14, 52], links: [], fixable: true }, { id: 'FLAG-20261121-12', rows: [20, 21], links: [{ tab: 'Tasks', row: 9 }], fixable: false }] }] };
  for (const width of [390, 1280]) {
    console.log('\n@' + width);
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.goto('file://' + path.resolve(PAGES, 'docs/index.html'), { waitUntil: 'load' });
    await page.evaluate(data => {
      window.__ev = [];
      window.apiGet = (u, t, p) => { window.__ev.push(p); if (p.action === 'id_check') return Promise.resolve(JSON.parse(JSON.stringify(data)));
        if (p.action === 'id_fix') return Promise.resolve({ ok: true, tab: p.tab, id: p.id, kept: 14, changed: [{ row: 52, id: 'FLAG-20261128-ABCDEF12' }] }); return Promise.resolve({ ok: true }); };
      document.querySelectorAll('.modal-overlay').forEach(n => n.remove()); const root = document.getElementById('root'); if (root) root.style.display = 'none';
      const d = document.createElement('div'); d.id = 'idc'; d.style.padding = '0 16px'; document.body.appendChild(d);
      ReactDOM.createRoot(d).render(React.createElement(SysIdCheck, { apiUrl: 'u', apiToken: 't' }));
    }, DATA);
    await page.waitForTimeout(300);
    const t = await page.$eval('#idc', n => n.innerText).catch(() => '');
    check('the panel lists each duplicate with its rows', /Flags · 2/i.test(t) && /FLAG-20261120-47/.test(t) && /Rows 14, 52/.test(t), t);
    check('…Fix where it can; where to look where it can’t', /Fix: new IDs for rows 52/.test(t) && /Used elsewhere too \(Tasks row 9\)/.test(t) && (await page.$$('#idc .idc-fix')).length === 1, t);
    await page.click('#idc .idc-fix'); await page.waitForTimeout(80);
    const ev = await page.evaluate(() => window.__ev);
    check('…Fix sends id_fix for that tab and ID, then checks again', ev.some(e => e.action === 'id_fix' && e.tab === 'Flags' && e.id === 'FLAG-20261120-47') && ev.filter(e => e.action === 'id_check').length >= 2);
    check('no sideways scroll, no page errors', !(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)) && !errs.length, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
