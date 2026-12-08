// The year rollover on screen, in both dashboards at phone and desktop width:
//   - PtoYearClose: December's preview (nothing saved), January's recap with Provisional/Final
//     and Change → pto_close_set; lite shows Victoria's row only and no preview.
//   - The HSA card in a new year that isn't set up: "2027 isn't set up yet" + Set up 2027,
//     and the "2026 limit, 2027 not set" note.
//   - Goals (full): year chips, this year by default, and January's review of last year.
//   - Budget's HSA editor: "not set up yet" and a "Set up <year>" button (shared block, both files).
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_PAGES_ROOT || process.env.VERA_ROOT || REPO;
const APP = fs.readFileSync(path.join(ROOT, 'docs/app.js'), 'utf8'), LITE = fs.readFileSync(path.join(ROOT, 'docs/dashboard-lite.html'), 'utf8');

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const wait = ms => new Promise(r => setTimeout(r, ms));

console.log('\nThe blocks and the wiring');
{
  const blk = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); return i === -1 || j === -1 ? '' : s.slice(i, j); };
  const pyc = s => blk(s, '// PtoYearClose:', '// ---- end PtoStrategyView ----');
  check('PtoYearClose is in the shared PtoStrategyView block, the same in both', pyc(APP).length > 500 && pyc(APP) === pyc(LITE));
  check('full: the PTO tab shows it above every subtab', /React\.createElement\(PtoYearClose,\{apiUrl:apiUrl,apiToken:apiToken\}\),ptoCur==='ahmed'/.test(APP));
  check('lite: Today shows Victoria’s, above the Time off card', /\{activeTab === 'overview' && <PtoYearClose apiUrl=\{apiUrl\} apiToken=\{apiToken\} me="victoria" \/>\}\s*\n\s*\{activeTab === 'overview' && <PtoStrategyView/.test(LITE));
  const bud = s => (s.match(/x\.annual!=null\?'Edit':'Set up '\+x\.year/g) || []).length;
  check('Budget’s HSA editor offers "Set up <year>" in both', bud(APP) === 1 && bud(LITE) === 1 && APP.includes("'not set up yet'") && LITE.includes("'not set up yet'"));
  const ha = s => blk(s, '// ---- HealthAcct (Finances: FSA & HSA)', '// ---- /HealthAcct ----');
  check('the HSA card block is still the same in both', ha(APP).length > 1000 && ha(APP) === ha(LITE));
  check('Config › Time off has Victoria’s carryover limit', /key:'victoria_pto_max_carryover',unit:'days'/.test(APP));
}

const RECAP = { ok: true, mode: 'recap', year: 2026, people: [
  { id: 'ahmed', name: 'Ahmed', closed: true, carry: '8', final: false, note: '', limit: null },
  { id: 'victoria', name: 'Victoria', closed: true, carry: '0', final: true, note: '', limit: 0 }] };
const PREVIEW = { ok: true, mode: 'preview', year: 2026, people: [
  { id: 'ahmed', name: 'Ahmed', year: 2026, carry: 8, total: 23, used: 15, limit: null, forfeit: 0, writes: ['pto_rollover_days → 8', 'pto_year → 2027'] },
  { id: 'victoria', name: 'Victoria', year: 2026, carry: 0, hours: 0, left: 4.7, limit: 0, forfeit: 4.7, used: 2, writes: ['victoria_pto_rollover_days → 0', 'victoria_pto_year → 2027'] }] };
const HSA = { ok: true, today: '2027-01-04', fsa: [], sheetLinked: true, limits: {}, hsa: { type: 'HSA', year: 2026, ids: ['h1'], accounts: 1, coverage: 'family', limit: 8750, balance: 5000, you: 4000, employer: 750,
  employerName: 'Verizon', plan: 4750, soFar: 4750, youSoFar: 4000, employerSoFar: 750, toCome: 0, paid: 26, perYear: 26, perPaycheck: 153.85, started: true, room: 4000, over: 0,
  balanceAsOf: '2026-12-30', stale: false, edits: [{ id: 'h1' }], notSetUp: 2027, limitNote: '' } };
const HSA_NOTE = JSON.parse(JSON.stringify(HSA)); HSA_NOTE.hsa.notSetUp = undefined; HSA_NOTE.hsa.year = 2027; HSA_NOTE.hsa.limitNote = '2026 limit, 2027 not set';

async function open(browser, file, width) {
  const page = await browser.newPage({ viewport: { width, height: 1000 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  if (file === 'index.html') await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'load' });
  else {
    const vendor = { 'react.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react.min.js'), 'utf8'), 'react-dom.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react-dom.min.js'), 'utf8'),
      'babel.min.js': fs.readFileSync(require.resolve('@babel/standalone/babel.min.js'), 'utf8') };
    await page.route('**/*', route => { const url = route.request().url();
      if (url.startsWith('https://vera.test/dashboard-lite.html')) return route.fulfill({ contentType: 'text/html', body: LITE });
      for (const n of Object.keys(vendor)) if (url.includes(n)) return route.fulfill({ contentType: 'application/javascript', body: vendor[n] });
      return route.fulfill({ contentType: 'application/json', body: '{"ok":false}' }); });
    await page.goto('https://vera.test/dashboard-lite.html', { waitUntil: 'networkidle' });
  }
  await page.waitForFunction(() => typeof PtoYearClose === 'function', null, { timeout: 20000 }).catch(() => {});
  return { page, errs };
}

// Renders a component by name into #yr with a fake fetch answering by action.
async function render(page, comp, props, answers) {
  await page.evaluate(({ comp, props, answers }) => {
    const root = document.getElementById('root'); if (root) root.style.display = 'none';
    const old = document.getElementById('yr'); if (old) old.remove();
    window.__calls = [];
    window.fetch = (url, opts) => { const p = Object.fromEntries(new URL(url).searchParams); if (opts && opts.body) Object.assign(p, JSON.parse(opts.body)); window.__calls.push(p);
      const key = p.action === 'pto_close' && p.preview ? 'pto_close_preview' : p.action;
      return Promise.resolve({ json: () => Promise.resolve(JSON.parse(JSON.stringify(answers[key] || { ok: true }))) }); };
    const host = document.createElement('div'); host.id = 'yr'; host.style.padding = '0 12px'; document.body.prepend(host);
    ReactDOM.createRoot(host).render(React.createElement(window[comp] || eval(comp), Object.assign({ apiUrl: 'https://vera.test/exec', apiToken: 't' }, props)));
  }, { comp, props, answers });
  await wait(350);
}
const text = (page, sel) => page.$eval(sel, n => n.innerText).catch(() => '');
const sideways = page => page.evaluate(() => Array.from(document.querySelectorAll('#yr *')).some(n => n.getBoundingClientRect().right > window.innerWidth + 1));

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  for (const file of ['index.html', 'dashboard-lite.html']) for (const width of (process.env.VERA_CTL_FAST ? [390] : [390, 1280])) {
    const L = (file === 'index.html' ? 'Full ' : 'Lite ') + width;
    console.log('\n' + L);
    const { page, errs } = await open(browser, file, width);
    const answers = { pto_close: RECAP, pto_close_preview: PREVIEW, pto_close_set: Object.assign({}, RECAP, { people: [Object.assign({}, RECAP.people[0], { carry: '9', final: true }), RECAP.people[1]] }), health_accounts: HSA };

    // December: the preview.
    await render(page, 'PtoYearClose', { today: '2026-12-08' }, answers);
    check(L + ': December shows "Closing 2026" and asks nothing until you preview', /Closing 2026/.test(await text(page, '#yr .pyc-preview')) && (await page.evaluate(() => window.__calls.length)) === 0);
    await page.click('#yr .pyc-go'); await wait(250);
    const pv = await text(page, '#yr .pyc-preview');
    check(L + ': the preview: Ahmed carries 8 days (23 − 15 used)', /Carries 8 days into 2027 \(23 − 15 used\)/.test(pv), pv);
    check(L + ': …Victoria: has 4.7, limit 0, 4.7 lost', /Carries 0 days into 2027 \(has 4\.7 days, limit 0 days, 4\.7 days lost\)/.test(pv), pv);
    check(L + ': …what it would write', /Writes pto_rollover_days → 8 · pto_year → 2027/.test(pv));
    check(L + ': …and only a GET with preview, nothing saved', JSON.stringify(await page.evaluate(() => window.__calls)) === JSON.stringify([{ action: 'pto_close', token: 't', preview: '1' }]) || (await page.evaluate(() => window.__calls.every(c => c.action === 'pto_close' && c.preview === '1'))));
    check(L + ': no sideways scroll', !(await sideways(page)));
    await render(page, 'PtoYearClose', { today: '2026-12-08', me: 'victoria' }, answers);
    check(L + ': with me set (lite), no preview in December', (await page.$$('#yr .pyc')).length === 0);
    await render(page, 'PtoYearClose', { today: '2027-03-08' }, answers);
    check(L + ': March: nothing, and nothing asked', (await page.$$('#yr .pyc')).length === 0 && (await page.evaluate(() => window.__calls.length)) === 0);

    // January: the recap.
    await render(page, 'PtoYearClose', { today: '2027-01-04' }, answers);
    const rc = await text(page, '#yr .pyc-recap');
    check(L + ': January: "2026 final" with both of you', /2026 final/.test(rc) && /Ahmed/.test(rc) && /Victoria/.test(rc), rc);
    check(L + ': …8 days carried, Provisional; Victoria 0 (limit 0), Final', /8 days carried over/.test(rc) && /Provisional/.test(rc) && /0 days carried over \(limit 0 days\)/.test(rc) && /Final/.test(rc), rc);
    await page.click('#yr .pyc-fix'); await wait(80);
    await page.fill('#yr .pyc-in', '9'); await page.click('#yr .pyc-save'); await wait(300);
    const sent = await page.evaluate(() => window.__calls.filter(c => c.action === 'pto_close_set'));
    check(L + ': Change → Save sends pto_close_set for that person', sent.length === 1 && sent[0].person === 'ahmed' && String(sent[0].carry) === '9', JSON.stringify(sent));
    check(L + ': …and the row turns Final, 9 days', /9 days carried over/.test(await text(page, '#yr .pyc-recap')) && /final now/.test(await text(page, '#yr .pyc-recap')));
    await render(page, 'PtoYearClose', { today: '2027-01-04', me: 'victoria' }, answers);
    const mine = await text(page, '#yr .pyc-recap');
    check(L + ': with me = victoria, only her row', /Victoria/.test(mine) && !/Ahmed/.test(mine), mine);
    check(L + ': no sideways scroll', !(await sideways(page)));

    // The HSA card in January, not set up.
    await render(page, 'HealthAcctTab', {}, answers);
    const hs = await text(page, '#yr .ha-hsa');
    check(L + ': HSA: "2027 isn’t set up yet, so this is 2026, finished."', /2027 isn’t set up yet, so this is 2026, finished\./.test(hs), hs.slice(0, 200));
    check(L + ': …with Set up 2027, which opens the form', /Set up 2027/.test(await text(page, '#yr .ha-setup-btn')) && (await page.click('#yr .ha-setup-btn'), await wait(120), (await page.$$('#yr form, #yr .ha-form')).length > 0 || /Save/.test(await text(page, '#yr'))));
    await render(page, 'HealthAcctTab', {}, Object.assign({}, answers, { health_accounts: HSA_NOTE }));
    check(L + ': a limit carried from 2026 says so', /Using the 2026 limit, 2027 not set/.test(await text(page, '#yr .ha-limit-note')) && (await page.$$('#yr .ha-setup')).length === 0);

    // Goals (full only).
    if (file === 'index.html') {
      const goals = [{ id: 'g1', title: 'Run a half', status: 'Done', year: 2026, progress: 100 }, { id: 'g2', title: 'Learn Spanish', status: 'Doing', year: 2026, progress: 40 },
        { id: 'g3', title: 'Read 20 books', status: 'To Do', year: 2027, progress: 0 }];
      const noop = '() => {}';
      await page.evaluate(({ goals }) => { window.__goals = goals; }, { goals });
      const gprops = { goals, onDragStart: null, onDragOver: null, onDrop: null, onAddGoal: null, onEditGoal: null, onDeleteGoal: null, busy: false };
      await render(page, 'GoalsTab', Object.assign({}, gprops, { today: '2027-01-04' }), {});
      const titles = await page.$$eval('#yr .goal-card-title', ns => ns.map(n => n.textContent));
      check(L + ': Goals in January open on 2027', titles.join() === 'Read 20 books', titles.join());
      check(L + ': …year chips 2027 and 2026', (await page.$$eval('#yr .goal-year', ns => ns.map(n => n.textContent))).join() === '2027,2026');
      const ly = await text(page, '#yr .goal-lastyear');
      check(L + ': …and 2026’s goals under the board, with how each ended', /2026 goals: how each ended/.test(ly) && /Run a half/.test(ly) && /✓ Done/.test(ly) && /Learn Spanish/.test(ly) && /Doing · 40%/.test(ly), ly);
      await render(page, 'GoalsTab', Object.assign({}, gprops, { today: '2027-02-04' }), {});
      check(L + ': in February the review is gone; 2026 is behind its chip', (await page.$$('#yr .goal-lastyear')).length === 0);
      await page.click('#yr .goal-year:nth-of-type(2)'); await wait(120);
      const t26 = await page.$$eval('#yr .goal-card-title', ns => ns.map(n => n.textContent).sort());
      check(L + ': …the 2026 chip shows 2026’s goals', t26.join() === 'Learn Spanish,Run a half', t26.join());
    }
    // The lite Time off card (shared PtoStrategyView, compact): this year, open by default, folds.
    const thisYear = new Date().getFullYear();
    const PS = { ok: true, today: thisYear + '-12-08', defaultYear: thisYear + 1, years: [thisYear, thisYear + 1], settings: {}, presets: {},
      plan: { year: thisYear, picks: [], people: [], locked: [], reserves: [], settings: {} }, useIt: { year: thisYear, picks: [] } };
    await page.evaluate(() => { try { localStorage.removeItem('vera_lite_timeoff_open'); } catch (e) {} });
    await render(page, 'PtoStrategyView', { compact: true, me: 'victoria' }, { pto_strategy: PS });
    const asked = await page.evaluate(() => window.__calls.filter(c => c.action === 'pto_strategy'));
    check(L + ': lite Time off asks for this year, not next', asked.length === 1 && String(asked[0].year) === String(thisYear), JSON.stringify(asked));
    check(L + ': …titled "Time off in ' + thisYear + '", open by default', new RegExp('▾ 🌴 Time off in ' + thisYear).test(await text(page, '#yr .ps-lite-head')) && (await page.getAttribute('#yr .ps-lite-head', 'aria-expanded')) === 'true');
    check(L + ': …nothing left this year says so (the card doesn’t vanish)', new RegExp('Nothing left to plan for ' + thisYear).test(await text(page, '#yr .ps-lite')));
    check(L + ': …the year grid stays closed', (await page.getAttribute('#yr .ps-grid-toggle', 'aria-expanded')) === 'false');
    await page.click('#yr .ps-lite-head'); await wait(80);
    check(L + ': …tapping the title folds it, and it’s remembered', (await page.$$('#yr .ps-lite-none, #yr .ps-grid-toggle')).length === 0 && (await page.evaluate(() => localStorage.getItem('vera_lite_timeoff_open'))) === '0');

    // The PTO person view (full: Ahmed and Victoria share it).
    if (file === 'index.html') {
      const stats = { year: 2026, config: { vacationDays: 20, rolloverDays: 0, personalHours: 48 }, used: { vacationDays: 5, personalHours: 0 }, planned: { vacationDays: 0, personalHours: 0 },
        remaining: { vacationDays: 15, personalHours: 48 }, burnDown: {}, events: [{ type: 'Vacation', label: 'Beach', startDate: '2026-07-06', endDate: '2026-07-10', weekdays: 5, status: 'Used' }],
        holidays: [{ date: '2099-12-25', label: 'Christmas Day' }], clearWindows: [], milestones: [{ label: 'Wedding', calendarName: 'Family', daysUntil: 30 }],
        upcomingTravel: [{ label: 'Lisbon', startDate: '2099-04-01', endDate: '2099-04-08', daysAway: 100 }] };
      await page.evaluate(() => { try { localStorage.removeItem('vera_pto_events_open'); } catch (e) {} });
      await render(page, 'PTOPersonView', { stats: stats, busy: false }, {});
      const titles = await page.$$eval('#yr .pto-section-title', ns => ns.map(n => n.textContent));
      const at = re => titles.findIndex(t => re.test(t));
      check(L + ': PTO: no Upcoming Milestones', at(/Milestones/) === -1 && !/Wedding/.test(await text(page, '#yr')), titles.join(' | '));
      check(L + ': PTO: Remaining Company Holidays above Upcoming Travel', at(/Company Holidays/) !== -1 && at(/Company Holidays/) < at(/Upcoming Travel/), titles.join(' | '));
      const nest = await page.evaluate(() => {
        const secs = [...document.querySelectorAll('#yr .pto-section')];
        const of = re => secs.find(s => re.test((s.querySelector('.pto-section-title') || {}).textContent || ''));
        const hol = of(/Company Holidays/i), trv = secs.find(s => /Upcoming Travel/i.test(s.textContent) && !/Company Holidays/i.test(s.textContent));
        return { nested: secs.filter(s => s.parentElement && s.parentElement.closest('.pto-section')).length, siblings: !!(hol && trv && hol.parentElement === trv.parentElement && !hol.contains(trv)) };
      });
      check(L + ': PTO: Holidays and Travel are separate cards, nothing nested', nest.nested === 0 && nest.siblings, JSON.stringify(nest));
      check(L + ': PTO: Events folded by default, with the count', /PTO Events \(2026\)[\s\S]*1[\s\S]*▼/i.test(await text(page, "#yr .pto-events")) && !/Beach/.test(await text(page, '#yr .pto-events')));
      await page.click('#yr .pto-events .pto-collapse-btn'); await wait(80);
      check(L + ': PTO: tapping opens the events, remembered', /Beach/.test(await text(page, '#yr .pto-events')) && (await page.evaluate(() => localStorage.getItem('vera_pto_events_open'))) === '1');
    }
    check(L + ': no page errors', errs.length === 0, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
