// The screens for #306, #297 and #313. Pins:
//  - the task form: "Show on Joint Chaos (Victoria sees it)" saves onCalendar (and says it needs a due
//    date), "Also add to Google Tasks" loads the lists, picks the default and saves gtList; an edit opens
//    with its Joint Chaos switch and has no Google option; a list-reading failure shows why;
//  - a task row shows 📅 on Joint Chaos and G for a Google copy;
//  - chores: Tie to Tasks in the ⋯ menu (Off / When due / Always), 🔗 on tied chores, a "🔗 Tied" chip
//    that shows only those, untying asks first;
//  - the upkeep job form has the Joint Chaos chip and sends onCalendar (both dashboards);
//  - lite's chores show 🔗 on tied chores. Invented tasks and chores.
const fs = require('fs'), path = require('path');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;

console.log('\nwiring');
check('the task form gets the Google lists route, and the save sends both links', /loadGtLists:\(\)=>apiGet\(apiUrl,apiToken,\{action:'google_task_lists'\}\)/.test(APP) && /onCalendar:onCalendar\?'true':'',gtList:gtList\|\|''/.test(APP) && /if\(r&&r\.warning\)setError\(r\.warning\);/.test(APP));
check('the chores view gets Tie to Tasks', /onUpdateTie:onUpdateChoreTie\}/.test(APP) && /onUpdateChoreTie:handleUpdateChoreTie,/.test(APP) && /action:'update_chore',id,tie\}/.test(APP));
check('ticking a chore shows "Done in both" when it closed a Task', /if\(r&&r\.message\)showToast\('✓ '\+r\.message\);/.test(APP));
for (const [name, src] of [['full', APP], ['lite', LITE]]) {
  check(name + ': the upkeep job form has the Joint Chaos chip and sends it', /chip\(!!f\.onCalendar,'hm-up-oncal','📅 Show on Joint Chaos \(Victoria sees it\)'/.test(src) && /onCalendar:!!f\.onCalendar,lastDone/.test(src));
}
check('lite: tied chores show 🔗', /className="ch-tie-mark"/.test(LITE) && /\^\(always\|when due\)\$\/i\.test\(String\(ch\['Tie to Tasks'\]/.test(LITE));

const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
(async () => {
  if (!HAS_BROWSER) { console.log('\n(the screens: skipped, no browser here)\n\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }
  const { chromium } = require('playwright');
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  for (const width of (process.env.VERA_CTL_FAST ? [390] : [390, 1280])) {
    console.log('\nthe task form @' + width);
    const page = await browser.newPage({ viewport: { width, height: 950 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'load' });
    const mount = (task, fails) => page.evaluate(({ task, fails }) => { window.__saved = null; window.__loads = 0; document.body.innerHTML = '<div id="tf"></div>';
      const load = () => { window.__loads++; return Promise.resolve(fails ? { ok: false, error: 'Couldn’t read your Google Tasks lists: no access' } : { ok: true, lists: [{ id: 'L1', title: 'My Tasks' }, { id: 'L2', title: 'Errands' }], defaultList: 'L2' }); };
      ReactDOM.createRoot(document.getElementById('tf')).render(React.createElement(TaskFormModal, { task, loadGtLists: load, onSave: t => { window.__saved = t; }, onClose() {}, busy: false })); }, { task, fails });
    const saved = () => page.evaluate(() => window.__saved);
    await mount(null); await page.waitForTimeout(150);
    await page.fill('.modal input.form-input', 'Change the air filter');
    check('the switch says who it’s for', /Show on Joint Chaos \(Victoria sees it\)/.test(await page.$eval('.tk-oncal', n => n.innerText)));
    await page.click('.tk-oncal input'); await page.waitForTimeout(50);
    check('Show on Joint Chaos says it needs a due date', /needs a due date/.test(await page.$eval('.tk-oncal', n => n.innerText)));
    await page.fill('.modal input[type="date"]', '2027-01-03'); await page.waitForTimeout(50);
    check('…and stops saying so once there is one', !(await page.$('.tk-oncal-hint')));
    check('the Google lists aren’t read until asked', (await page.evaluate(() => window.__loads)) === 0);
    await page.click('.tk-gt-on'); await page.waitForTimeout(120);
    check('Also add to Google Tasks loads the lists and picks the default', (await page.evaluate(() => window.__loads)) === 1 && J(await page.$$eval('.tk-gt-list option', ns => ns.map(n => n.textContent))) === J(['My Tasks', 'Errands']) && (await page.$eval('.tk-gt-list', n => n.value)) === 'L2');
    await page.selectOption('.tk-gt-list', 'L1');
    await page.click('.modal .btn-primary'); await page.waitForTimeout(60);
    let s = await saved();
    check('it saves onCalendar and the chosen list', s && s.onCalendar === true && s.gtList === 'L1' && s.dueDate === '2027-01-03', J(s));
    await mount(null); await page.waitForTimeout(120);
    await page.fill('.modal input.form-input', 'Plain'); await page.click('.modal .btn-primary'); await page.waitForTimeout(60);
    s = await saved();
    check('left alone: no calendar, no Google', s && s.onCalendar === false && s.gtList === '', J(s));
    await mount(null, true); await page.waitForTimeout(120);
    await page.click('.tk-gt-on'); await page.waitForTimeout(120);
    check('a list-reading failure shows why', /no access/.test(await page.$eval('.tk-gt-err', n => n.innerText).catch(() => '')));
    await mount({ id: 'T1', task: 'Pay HOA', dueDate: '2027-01-01', notes: '', recurring: '', onCalendar: true }); await page.waitForTimeout(150);
    check('an edit opens with its Joint Chaos switch, and offers Google Tasks when it isn’t there yet', (await page.$eval('.tk-oncal input', n => n.checked)) === true && !!(await page.$('.tk-gt-on')));
    await page.click('.tk-oncal input'); await page.click('.modal .btn-primary'); await page.waitForTimeout(60);
    check('…switching it off saves onCalendar false (and no Google unless ticked)', (await saved()).onCalendar === false && (await saved()).gtList === '');
    await mount({ id: 'T1', task: 'Pay HOA', dueDate: '2027-01-01', notes: '', recurring: '', onCalendar: false }); await page.waitForTimeout(150);
    await page.click('.tk-gt-on'); await page.waitForTimeout(150);
    await page.click('.modal .btn-primary'); await page.waitForTimeout(60);
    check('…ticking it on an edit sends the list', (await saved()).id === 'T1' && !!(await saved()).gtList, J(await saved()));
    await mount({ id: 'T2', task: 'Pay rent', dueDate: '2027-01-01', notes: '', recurring: '', onCalendar: false, google: true }); await page.waitForTimeout(150);
    check('an edit of a task already in Google Tasks says so, with no box to tick', /In your Google Tasks/.test(await page.$eval('.tk-gt-linked', n => n.innerText).catch(() => '')) && !(await page.$('.tk-gt-on')));
    check('no sideways scroll, no page errors', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1) && !errs.length, errs.join(' | '));
    await page.close();

    console.log('\nchores @' + width);
    const p2 = await browser.newPage({ viewport: { width, height: 1000 } });
    const errs2 = []; p2.on('pageerror', e => errs2.push(e.message));
    await p2.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'load' });
    const CH = [{ ID: 'a', Chore: 'Vacuum all rooms', Cadence: 'Weekly', Checked: false, Owner: 'Either', 'Tie to Tasks': 'Always' },
      { ID: 'b', Chore: 'Mop floors', Cadence: 'Weekly', Checked: false, Owner: 'Victoria', 'Tie to Tasks': '' },
      { ID: 'c', Chore: 'Make the bed', Cadence: 'Daily', Checked: false, Owner: 'Either' }];
    await p2.evaluate(({ chores }) => {
      window.__ev = []; window.__ask = 0; window.confirm = () => { window.__ask++; return true; };
      document.body.innerHTML = '<div id="ch" style="padding:0 16px"></div>';
      const root = ReactDOM.createRoot(document.getElementById('ch'));
      root.render(React.createElement(ChoresView, { chores, loading: false, busy: false, onToggle() {}, onAdd() {}, onDelete() {}, onUpdateCadence() {}, onUpdateOwner() {}, onUpdateTie: (i, t) => window.__ev.push(['tie', i, t]) }));
    }, { chores: CH });
    await p2.waitForTimeout(200);
    await p2.click('#ch .ch-pills .ch-pill >> text=/^Weekly/'); await p2.waitForTimeout(60);
    check('tied chores show 🔗', J(await p2.$$eval('#ch .ch-row', ns => ns.map(n => [n.dataset.chore, !!n.querySelector('.ch-tie-mark')]))) === J([['a', true], ['b', false]]));
    await p2.click('#ch .ch-tied-only'); await p2.waitForTimeout(60);
    check('the 🔗 Tied chip shows only tied chores', J(await p2.$$eval('#ch .ch-row', ns => ns.map(n => n.dataset.chore))) === J(['a']));
    await p2.click('#ch .ch-tied-only'); await p2.waitForTimeout(40);
    await p2.click('#ch .ch-row[data-chore="b"] .ch-more'); await p2.waitForTimeout(60);
    check('the ⋯ menu has Tie to Tasks: Off, When due, Always', J(await p2.$$eval('#ch .ch-tie option', ns => ns.map(n => n.textContent))) === J(['Off', 'When due', 'Always']) && (await p2.$eval('#ch .ch-tie', n => n.value)) === '');
    await p2.selectOption('#ch .ch-tie', 'When due'); await p2.waitForTimeout(40);
    check('picking one sends it, without asking', J((await p2.evaluate(() => window.__ev)).pop()) === J(['tie', 'b', 'When due']) && (await p2.evaluate(() => window.__ask)) === 0);
    await p2.click('#ch .ch-row[data-chore="b"] .ch-more'); await p2.click('#ch .ch-row[data-chore="a"] .ch-more'); await p2.waitForTimeout(60);
    await p2.selectOption('#ch .ch-row[data-chore="a"] .ch-tie', ''); await p2.waitForTimeout(40);
    check('untying asks first, then sends Off', (await p2.evaluate(() => window.__ask)) === 1 && J((await p2.evaluate(() => window.__ev)).pop()) === J(['tie', 'a', '']));
    check('no sideways scroll, no page errors', await p2.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1) && !errs2.length, errs2.join(' | '));
    await p2.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  FAIL crashed: ' + e.message); console.log('\n' + pass + ' passed, ' + (fail + 1) + ' failed'); process.exit(1); });
