// WILLA homes in the dashboard (#272), full dashboard at phone and desktop width, on invented data: a rental's
// 💰 Money tab (the year's figures, the month chart, renovations with the 90% warning, recent expenses, the
// mortgage, links back to WILLA), an owned main residence's 🔧 Upkeep (spending since moving in, by category),
// a rented main residence with neither tab, Money › Rentals, WILLA without the tabs yet, and no sideways scroll.
const { chromium } = require('playwright');
const path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_PAGES_ROOT || process.env.VERA_ROOT || REPO;
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const wait = ms => new Promise(r => setTimeout(r, ms));
const home = (id, name, kind, how) => ({ id, name, kind, how, address: '1 Example Rd', people: [], contracts: [], trash: { streams: [] }, linked: [], found: [] });
const HOMES = { ok: true, today: '2026-11-20', homes: [home('H-main', 'Maple Ridge', 'main', 'Owned'), home('H-oak', 'Oak Street', 'rental', 'Own, rented out'), home('H-elm', 'Elm Court', 'second', 'Renting')], contracts: [], book: [], holidays: [] };
const byMonth = [248, -92, 248, -3952, 248, 248, 248, 248, 248, 248, 248, 0];
const WILLA = { ok: true, configured: true, today: '2026-11-20', year: 2026, hasRentals: true, hasOurs: true,
  links: { rentals: 'https://docs.google.com/spreadsheets/d/x/edit#gid=1', ours: 'https://docs.google.com/spreadsheets/d/x/edit#gid=2' },
  rentals: { totals: { rent: 27500, cashFlow: 3088, renovations: 4200, equity: 107700, count: 1 }, properties: [{ id: 'H-oak', name: 'Oak Street', rent: 1900, value: 322000, equity: 107700,
    year: { months: 11, rent: 20900, mortgage: 16500, mgmt: 1672, expenses: 340, renovations: 4200, cashFlow: 2388, afterRenovations: -1812, byType: {}, byMonth },
    mortgage: { lender: 'First Example Bank', balance: 214300, rate: 6.1, payment: 1120, escrow: 380, fixedUntil: '2027-01-15', asOf: '2026-11-01' },
    renovations: [{ project: 'Kitchen refresh', budget: 10300, spent: 9400, used: 0.9126, status: 'Finishing', started: '2026-04-01', going: true, warn: true }, { project: 'Roof', budget: 14000, spent: 13800, used: 0.98, status: 'Done', going: false, warn: false }],
    recent: [{ date: '2026-04-10', type: 'Renovation', amount: 4200, notes: 'Kitchen: cabinets' }, { date: '2026-02-14', type: 'Repair', amount: 340, notes: 'Water heater valve' }] }] },
  ours: { mortgages: [{ home: 'H-main', lender: 'Coastal Example CU', balance: 500000, rate: 5.9, payment: 3040, escrow: 720, fixedUntil: '30-yr fixed' }],
    upkeep: { 'H-main': { total: 599, since: '2026-06-01', byCategory: { Yard: 410, Maintenance: 189 }, biggest: { what: 'Mulch & shrubs', category: 'Yard', amount: 410 }, items: [{ date: '2026-07-19', what: 'Mulch & shrubs', category: 'Yard', amount: 410, who: 'me' }, { date: '2026-06-14', what: 'HVAC tune-up', category: 'Maintenance', amount: 189 }] } } } };

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  for (const width of [390, 1280]) {
    const L = 'full ' + width; console.log('\n' + L);
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof HomesView === 'function' && typeof RentalsTab === 'function', null, { timeout: 15000 }).catch(() => {});
    const mount = async (comp, willa) => { await page.evaluate(({ comp, homes, willa }) => {
      window.__gets = []; _whCache_ = null;
      window.apiGet = (u, t, p) => { window.__gets.push(p.action); return Promise.resolve(JSON.parse(JSON.stringify(p.action === 'homes' ? homes : p.action === 'willa_homes' ? willa : { ok: false }))); };
      document.querySelectorAll('#whprobe').forEach(n => n.remove());
      const host = document.createElement('div'); host.id = 'whprobe'; host.style.padding = '0 12px'; document.body.prepend(host);
      ReactDOM.createRoot(host).render(React.createElement(window[comp], { apiUrl: 'https://vera.test/exec', apiToken: 't' }));
    }, { comp, homes: HOMES, willa }); await wait(350); };
    const txt = s => page.$eval('#whprobe ' + s, n => n.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');
    const has = s => page.$('#whprobe ' + s).then(Boolean);
    const openHome = async name => { await page.evaluate(name => { const c = [...document.querySelectorAll('#whprobe .hm-home')].find(n => n.innerText.indexOf(name) !== -1); c.querySelector('.hm-open').click(); }, name); await wait(200); };
    const noScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);

    await mount('HomesView', WILLA);
    check(L + ': WILLA isn’t read until a money tab opens', !(await page.evaluate(() => window.__gets.indexOf('willa_homes') !== -1)));
    await openHome('Oak Street');
    check(L + ': a rental has 💰 Money; its 🔧 Upkeep has jobs, no WILLA spending (#274)', await has('.hm-tab-money') && (await page.$eval('#whprobe .hm-tab-upkeep', n => n.click()), await wait(150), !(await has('.wh-upkeep-spend'))));
    await page.$eval('#whprobe .hm-tab-money', n => n.click()); await wait(300);
    if (process.env.DBG) console.log(await page.$eval('#whprobe', n => n.innerText.slice(0, 600)), errs);
    const y = await txt('.wh-year');
    check(L + ': the year: rent assumed paid, running costs, cash flow, equity', /2026 so far/.test(y) && /\$20,900/.test(y) && /assumed paid · \$1,900\/mo/.test(y) && /−\$18,512/.test(y) && /\$2,388/.test(y) && /\$107,700/.test(y) && /value \$322,000 − loan \$214,300/.test(y), y);
    check(L + ': a month chart, 12 bars, red where the kitchen landed', await page.$$eval('#whprobe .wh-bars > div', n => n.length) === 12 && await page.$eval('#whprobe .wh-bars > div:nth-child(4)', n => n.title) === 'Apr: −$3,952');
    const rn = await txt('.wh-renos');
    check(L + ': renovations: the one past 90% shows it, the done one says done', /Kitchen refresh/.test(rn) && /\$9,400 of \$10,300/.test(rn) && /91%/.test(rn) && /done/.test(rn) && await has('.wh-reno-warn'), rn);
    check(L + ': recent expenses and the mortgage', /Kitchen: cabinets/.test(await txt('.wh-recent')) && /−\$4,200/.test(await txt('.wh-recent')) && /First Example Bank/.test(await txt('.wh-loan')) && /6\.1% · \$1,120 \+ \$380 escrow/.test(await txt('.wh-loan')) && /Jan 15, 2027/.test(await txt('.wh-loan')));
    check(L + ': Open in WILLA and Log an expense link to the Rentals tab, in a new tab', await page.$eval('#whprobe .wh-open', n => n.href + '|' + n.target) === WILLA.links.rentals + '|_blank' && await page.$eval('#whprobe .wh-log', n => n.href) === WILLA.links.rentals);
    check(L + ': no sideways scroll on Money', await noScroll());

    await mount('HomesView', WILLA);
    await openHome('Maple Ridge');
    check(L + ': an owned main residence has 🔧 Upkeep and no 💰 Money', await has('.hm-tab-upkeep') && !(await has('.hm-tab-money')));
    await page.$eval('#whprobe .hm-tab-upkeep', n => n.click()); await wait(300);
    const up = await txt('.wh-upkeep-spend');
    check(L + ': Upkeep spending: since moving in, the biggest, by category, Log upkeep in WILLA', /\$599/.test(up) && /since Jun 1, 2026/.test(up) && /Mulch & shrubs/.test(up) && /Yard \$410/.test(up) && /Maintenance \$189/.test(up) && await page.$eval('#whprobe .wh-log-upkeep', n => n.href) === WILLA.links.ours, up);
    check(L + ': its mortgage, a text "fixed until" shown as typed', /Coastal Example CU/.test(await txt('.wh-home-loan')) && /30-yr fixed/.test(await txt('.wh-home-loan')));
    await mount('HomesView', WILLA);
    await openHome('Elm Court');
    check(L + ': a home you rent shows no money tab, and no WILLA spending under 🔧 Upkeep', !(await has('.hm-tab-money')) && (await page.$eval('#whprobe .hm-tab-upkeep', n => n.click()), await wait(150), !(await has('.wh-upkeep-spend'))));
    const rentedMain = JSON.parse(JSON.stringify(HOMES)); rentedMain.homes[0].how = 'Renting';
    await page.evaluate(h => { window.__h = h; }, rentedMain);
    await page.evaluate(() => { const g = window.apiGet; window.apiGet = (u, t, p) => p.action === 'homes' ? Promise.resolve(JSON.parse(JSON.stringify(window.__h))) : g(u, t, p); document.querySelectorAll('#whprobe').forEach(n => n.remove());
      const host = document.createElement('div'); host.id = 'whprobe'; document.body.prepend(host); ReactDOM.createRoot(host).render(React.createElement(HomesView, { apiUrl: 'https://vera.test/exec', apiToken: 't' })); }); await wait(350);
    await openHome('Maple Ridge');
    check(L + ': a rented main residence: no Upkeep spending', !(await has('.hm-tab-money')) && (await page.$eval('#whprobe .hm-tab-upkeep', n => n.click()), await wait(150), !(await has('.wh-upkeep-spend'))));

    await mount('RentalsTab', WILLA);
    const rt = await txt('.wh-rentals');
    check(L + ': Money › Rentals: totals and one line per property, the 90% renovation called out', /Rentals · 2026 so far/.test(rt) && /\$27,500/.test(rt) && /\$107,700/.test(rt) && /1 rental/.test(rt) && /Oak Street/.test(rt) && /🔨 Kitchen refresh at 91%/.test(rt), rt);
    check(L + ': no sideways scroll on Rentals', await noScroll());
    await mount('RentalsTab', Object.assign({}, WILLA, { hasRentals: false }));
    check(L + ': WILLA without the tab yet says so, and fills in later', /no “Rentals” tab yet/.test(await txt('.wh-notab')));
    await mount('RentalsTab', { ok: true, configured: false });
    check(L + ': WILLA not connected says how', /planner_sheet_id/.test(await txt('.wh-setup')));
    check(L + ': no page errors', errs.length === 0, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
