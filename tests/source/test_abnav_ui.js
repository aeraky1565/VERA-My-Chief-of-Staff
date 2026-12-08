// People › People | Card runs (AbNav, shared by both dashboards) at phone and desktop width:
// the two tabs with counts, active runs on top on both tabs, earlier runs folded away, opening a
// run and coming back, and ＋ Card run (name, receive-by, who it starts with → card_run_start).
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), vm = require('vm');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_PAGES_ROOT || process.env.VERA_ROOT || REPO;
const APP = fs.readFileSync(path.join(ROOT, 'docs/app.js'), 'utf8'), LITE = fs.readFileSync(path.join(ROOT, 'docs/dashboard-lite.html'), 'utf8');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const blk = (s, a, b) => s.slice(s.indexOf(a), s.indexOf(b));
const NAV = s => blk(s, '// ---- AbNav', '// ---- end AbNav ----');

const DATA = { ok: true, configured: true,
  households: [
    { id: 'h1', household: 'The Alvarez Family', address1: '214 Maple Ridge Dr', city: 'Columbus', state: 'OH', relationship: 'Family' },
    { id: 'h2', household: 'Grandma Ruth', address1: '88 Harbor View Ln', city: 'Annapolis', state: 'MD', relationship: 'Family' },
    { id: 'h3', household: 'Chen & Patel', address1: '1020 Linden St', city: 'Arlington', state: 'VA', relationship: 'Friends' },
    { id: 'h4', household: 'The Moreaus', address1: '12 Rue Fictive', city: 'Lyon', country: 'France', relationship: 'Family' }],
  people: [], favorites: ['h2', 'h3'],
  mailings: [
    { id: 'm1', householdId: 'h1', event: 'Christmas card', sent: '2026-12-03' },
    { id: 'm2', householdId: 'h2', event: 'Christmas card', sent: '', written: '2026-12-06' },
    { id: 'm3', householdId: 'h3', event: 'Christmas card', sent: '' },
    { id: 'm4', householdId: 'h1', event: 'Baby shower thanks', sent: '2025-04-02' },
    { id: 'm5', householdId: 'h4', event: 'Baby shower thanks', sent: '2025-04-03' },
    { id: 'm6', householdId: 'h2', event: 'Wedding thanks', sent: '2026-06-01' }],
  events: ['Christmas card', 'Wedding thanks', 'Baby shower thanks'],
  runs: [{ id: 'r1', event: 'Christmas card', receiveBy: '2026-12-21' }, { id: 'r2', event: 'Valentines', receiveBy: '' }],
  cardDays: { homeState: 'VA', same: 2, near: 3, domestic: 5, international: 21, december: 2, holidays: ['2026-12-25'], zones: { h1: 'domestic', h2: 'near', h3: 'same', h4: 'international' } } };

console.log('\nThe block');
check('AbNav is the same in both dashboards', NAV(APP).length > 3000 && NAV(APP) === NAV(LITE));
{
  const R = { console, JSON, String, Number, Math, Date, Object, Array }; vm.createContext(R);
  vm.runInContext(blk(APP, '// ---- AbRun', '// ---- end AbRun ----') + NAV(APP), R);
  const runs = R.abnRuns_(DATA, '2026', '2026-12-08');
  check('active first: Christmas (open rows, post-by Mon Dec 14), then Valentines (just started, nobody yet)', J(runs.map(r => [r.event, r.active])) === J([['Christmas card', true], ['Valentines', true], ['Wedding thanks', false], ['Baby shower thanks', false]]), J(runs.map(r => [r.event, r.active, r.postBy])));
  const xm = runs[0];
  check('…with its counts: 1 sent, 1 written, 1 to write of 3', xm.onList === 3 && xm.sent === 1 && xm.written === 1 && xm.to === 1, J(xm));
  check('…and the earliest post-by of the ones not sent (Chen & Patel, VA: Fri Dec 11 → Mon Dec 14? the earliest)', !!xm.postBy && xm.postBy < '2026-12-21', J(xm));
  check('a run with every card sent this year is earlier, not active', runs[2].event === 'Wedding thanks' && !runs[2].active && runs[2].sent === 1);
  check('last year\'s run is earlier, most recent first', runs[3].event === 'Baby shower thanks' && runs[3].last === '2025-04-03');
}

async function open(browser, file, width) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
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
  await page.waitForFunction(() => typeof AbNav === 'function', null, { timeout: 20000 }).catch(() => {});
  await page.evaluate(({ data }) => {
    const root = document.getElementById('root'); if (root) root.style.display = 'none';
    window.__w = []; window.__ev = [];
    const host = document.createElement('div'); host.id = 'nv'; host.style.padding = '0 12px'; document.body.prepend(host);
    function Box() { const [tab, setTab] = React.useState('people'), [ev, setEv] = React.useState(''), [tools, setTools] = React.useState(false);
      return React.createElement('div', null, React.createElement(AbNav, { data: data, year: '2026', today: '2026-12-08', tab: tab, event: ev, busy: false, toolsOpen: tools,
        onTools: () => setTools(!tools), onAddHousehold: () => window.__ev.push('add-household'),
        onTab: t => { setEv(''); setTab(t); }, onOpenRun: (e, add) => { window.__ev.push(['open', e, add]); setTab('runs'); setEv(e); },
        write: b => { window.__w.push(b); return Promise.resolve(true); } }), React.createElement('div', { id: 'below' }, ev ? 'RUN:' + ev : tab === 'runs' ? 'RUNS' : 'BOOK')); }
    ReactDOM.createRoot(host).render(React.createElement(Box));
  }, { data: DATA });
  await page.waitForTimeout(200);
  return { page, errs };
}
const txt = (page, sel) => page.$eval(sel, n => n.innerText.replace(/\s+/g, ' ')).catch(() => '');

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  for (const [file, L] of [['index.html', 'full'], ['dashboard-lite.html', 'lite']]) for (const width of [390, 1280]) {
    const T = L + '@' + width;
    console.log('\n' + T);
    const { page, errs } = await open(browser, file, width);
    try {
      check(T + ': two tabs with counts, People on', /👤 People 4/.test(await txt(page, '#nv .abn-seg')) && /Card runs 4/.test(await txt(page, '#nv .abn-seg')) && /People/.test(await txt(page, '#nv .abn-seg .on')));
      check(T + ': no address book dropdown', !(await page.$('#nv select')));
      check(T + ': the button beside them is ＋ Household', /＋ Household/.test(await txt(page, '#nv .abn-bar')) && !/＋ Card run/.test(await txt(page, '#nv .abn-bar')));
      check(T + ': active runs on top of People', J(await page.$$eval('#nv .abn-active .abn-run', ns => ns.map(n => n.dataset.run))) === J(['Christmas card', 'Valentines']));
      const c = await txt(page, '#nv .abn-run[data-run="Christmas card"]');
      check(T + ': a run card: counts, post-by and receive-by', /1 sent · 1 written · 1 to write/.test(c) && /Post by \w+ Dec \d+ · receive by Mon Dec 21/.test(c), c);
      check(T + ': a run with nobody yet says so', /0 sent · 0 written · 0 to write/.test(await txt(page, '#nv .abn-run[data-run="Valentines"]')) && /No receive-by date/.test(await txt(page, '#nv .abn-run[data-run="Valentines"]')));
      check(T + ': the book shows under it', (await txt(page, '#below')) === 'BOOK');
      await page.click('#nv .abn-lbl button'); await page.waitForTimeout(60);
      check(T + ': "All runs ›" goes to Card runs', /Card runs/.test(await txt(page, '#nv .abn-seg .on')) && (await txt(page, '#below')) === 'RUNS');
      check(T + ': …where the button is ＋ Card run', /＋ Card run/.test(await txt(page, '#nv .abn-bar')));
      check(T + ': earlier runs are folded away', !(await page.$('#nv .abn-row')) && /Earlier runs · 2/i.test(await txt(page, '#nv')));
      await page.click('#nv .abn-fold'); await page.waitForTimeout(40);
      const rows = await page.$$eval('#nv .abn-row', ns => ns.map(n => n.innerText.replace(/\s+/g, ' ')));
      check(T + ': …and open: last sent, the year when it was not this one', rows.length === 2 && /Wedding thanks/.test(rows[0]) && /last sent Mon Jun 1/.test(rows[0]) && /all sent/.test(rows[0]) && /Thu Apr 3 2025/.test(rows[1]) && /all sent/.test(rows[1]), J(rows));
      await page.click('#nv .abn-run[data-run="Christmas card"]'); await page.waitForTimeout(60);
      check(T + ': opening a run', (await txt(page, '#below')) === 'RUN:Christmas card' && !(await page.$('#nv .abn-active')));
      check(T + ': …no tab is lit, and the way back is there', !(await page.$('#nv .abn-seg .on')) && !!(await page.$('#nv .abn-back-runs')) && !!(await page.$('#nv .abn-back-people')));
      await page.click('#nv .abn-back-people'); await page.waitForTimeout(40);
      check(T + ': ‹ People goes back to the book', (await txt(page, '#below')) === 'BOOK' && /People/.test(await txt(page, '#nv .abn-seg .on')));
      await page.click('#nv [data-tab="runs"]'); await page.waitForTimeout(40);
      await page.click('#nv .abn-new'); await page.waitForTimeout(40);
      const opts = await page.$$eval('#nv .abn-in-from option', ns => ns.map(n => [n.value, n.textContent]));
      check(T + ': ＋ Card run: start with nobody, ★ favorites, or everyone on a run', opts[0][0] === '' && opts[1][0] === 'favorites' && /\(2\)/.test(opts[1][1]) && opts.some(o => o[0] === 'run:Christmas card' && /\(3\)/.test(o[1])), J(opts));
      await page.fill('#nv .abn-in-name', ' christmas CARD '); await page.click('#nv .abn-form button[type=submit]'); await page.waitForTimeout(40);
      check(T + ': a name already in use is refused, nothing is sent', /already a run called christmas CARD/.test(await txt(page, '#nv .abn-err')) && J(await page.evaluate(() => window.__w)) === '[]');
      await page.fill('#nv .abn-in-name', '2027 Valentines'); await page.fill('#nv .abn-in-rb', '2027-02-10'); await page.selectOption('#nv .abn-in-from', 'run:Christmas card');
      await page.click('#nv .abn-form button[type=submit]'); await page.waitForTimeout(80);
      check(T + ': create sends one card_run_start', J(await page.evaluate(() => window.__w)) === J([{ action: 'card_run_start', event: '2027 Valentines', receiveBy: '2027-02-10', from: 'run:Christmas card' }]), J(await page.evaluate(() => window.__w)));
      check(T + ': …and opens the new run (people already on it, so the pool stays shut)', J((await page.evaluate(() => window.__ev)).slice(-1)) === J([['open', '2027 Valentines', false]]) && (await txt(page, '#below')) === 'RUN:2027 Valentines');
      await page.click('#nv .abn-back-runs'); await page.click('#nv .abn-new'); await page.fill('#nv .abn-in-name', 'Thank yous');
      await page.click('#nv .abn-form button[type=submit]'); await page.waitForTimeout(80);
      check(T + ': starting with nobody opens it with the pool open', J((await page.evaluate(() => window.__ev)).slice(-1)) === J([['open', 'Thank yous', true]]));
      await page.click('#nv .abn-tools'); await page.waitForTimeout(30);
      check(T + ': ⚙ Tools toggles', /on/.test(await page.$eval('#nv .abn-tools', n => n.className)));
    } catch (e) { check(T + ': the screen runs', false, e.message.split('\n')[0]); }
    check(T + ': no sideways scroll, no page errors', !(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)) && !errs.length, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  FAIL crashed: ' + (e && e.stack || e)); console.log('\n' + pass + ' passed, ' + (fail + 1) + ' failed'); process.exit(1); });
