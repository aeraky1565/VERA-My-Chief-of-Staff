// Card runs: every press answers (People › a card run, AbRun, both dashboards). The stages read as a
// path (① To write → ② Written → ③ Sent); the pressed button spins while it saves; once saved the card
// is stamped and slides out, the stage it went to counts +1, and a toast says what happened with Undo;
// a failed save shakes the card and offers Retry, and nothing moves.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_PAGES_ROOT || process.env.VERA_ROOT || REPO;
const LITE = fs.readFileSync(path.join(ROOT, 'docs/dashboard-lite.html'), 'utf8');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify, wait = ms => new Promise(r => setTimeout(r, ms));
const DATA = { households: [
  { id: 'h1', household: 'The Alvarez Family', address1: '214 Maple Ridge Dr', city: 'Columbus', state: 'OH', relationship: 'Family' },
  { id: 'h2', household: 'Grandma Ruth', address1: '88 Harbor View Ln', city: 'Annapolis', state: 'MD', relationship: 'Family' },
  { id: 'h3', household: 'Chen & Patel', address1: '1020 Linden St', city: 'Arlington', state: 'VA', relationship: 'Friends' }],
  people: [], mailings: [{ id: 'm1', householdId: 'h1', event: 'Christmas card', sent: '' }, { id: 'm2', householdId: 'h2', event: 'Christmas card', sent: '', written: '2026-12-06' },
    { id: 'm3', householdId: 'h3', event: 'Christmas card', sent: '' }],
  runs: [{ id: 'r1', event: 'Christmas card', receiveBy: '2026-12-21' }], cardDays: { homeState: 'VA', same: 2, near: 3, domestic: 5, international: 21, december: 2, holidays: [], zones: {} } };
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
  await page.waitForFunction(() => typeof CardRunView === 'function', null, { timeout: 20000 }).catch(() => {});
  await page.evaluate(D => {
    const root = document.getElementById('root'); if (root) root.style.display = 'none';
    window.__w = []; window.__fail = false; window.__delay = 400;
    const host = document.createElement('div'); host.id = 'cr'; host.style.padding = '0 12px'; document.body.prepend(host);
    function Box() { const [d, setD] = React.useState(D);
      const write = async b => { window.__w.push(b); await new Promise(r => setTimeout(r, window.__delay)); if (window.__fail) { window.__fail = false; return false; }
        const n = JSON.parse(JSON.stringify(d)), open = n.mailings.find(m => m.householdId === b.householdId && !m.sent);
        if (b.action === 'mailing_written' && open) open.written = b.written;
        if (b.action === 'save_mailing' && b.id && b.planned) { const m = n.mailings.find(m => m.id === b.id); if (m) m.sent = ''; }
        else if (b.action === 'save_mailing' && !b.planned && open) open.sent = b.sent || '2026-12-09';
        setD(n); return true; };
      return React.createElement(CardRunView, { data: d, event: 'Christmas card', thisYear: '2026', today: '2026-12-09', busy: false, write, addingTo: false, setAddingTo() {} }); }
    ReactDOM.createRoot(host).render(React.createElement(Box));
  }, DATA);
  await page.waitForTimeout(250);
  return { page, errs };
}
const txt = (page, sel) => page.$eval(sel, n => n.innerText.replace(/\s+/g, ' ')).catch(() => '');
const count = (page, k) => page.$eval('#cr .abr-step.' + k + ' .k', n => n.textContent).catch(() => '');

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  for (const [file, L] of [['index.html', 'full'], ['dashboard-lite.html', 'lite']]) for (const width of (process.env.VERA_CTL_FAST ? [390] : [390, 1280])) {
    const T = L + '@' + width; console.log('\n' + T);
    const { page, errs } = await open(browser, file, width);
    try {
      const steps = await page.$$eval('#cr .abr-tabs > *', ns => ns.map(n => n.innerText.replace(/\s+/g, ' ').trim()));
      check(T + ': the stages read as a path: ① To write → ② Written → ③ Sent', /^① 2 To write/.test(steps[0]) && steps[1] === '→' && /^② 1 Written/.test(steps[2]) && steps[3] === '→' && /^③ 0 Sent in 2026/.test(steps[4]), J(steps));
      check(T + ': …with what to do next, and Everyone kept apart', /Write these, then tap ✍ Written/.test(await txt(page, '#cr .abr-stagehint')) && /Everyone on the list · 3/.test(await txt(page, '#cr .abr-every')));
      await page.click('#cr .abr-row[data-id="h3"] .abr-written'); await wait(120);
      check(T + ': the pressed button says Saving… at once', /Saving…/.test(await txt(page, '#cr .abr-row[data-id="h3"] .abr-written')) && (await page.getAttribute('#cr .abr-row[data-id="h3"] .abr-written', 'aria-busy')) === 'true');
      await wait(450);
      check(T + ': saved: the card is stamped and leaving, still in To write for a moment', /✍ WRITTEN/.test(await txt(page, '#cr .abr-row[data-id="h3"]')) && /leaving written/.test(await page.getAttribute('#cr .abr-row[data-id="h3"]', 'class')));
      check(T + ': …Written counts +1', (await count(page, 'written')) === '2' && (await count(page, 'to')) === '1' && /\+1/.test(await txt(page, '#cr .abr-step.written')));
      const t1 = await txt(page, '#cr .abr-toast');
      check(T + ': …and a toast says what happened and where it went, with Undo', /✍ Chen & Patel written/.test(t1) && /Moved to Written · 2 waiting to post/.test(t1) && /Undo/.test(t1), t1);
      await wait(900);
      check(T + ': the card has gone from To write', !(await page.$('#cr .abr-row[data-id="h3"]')));
      await page.click('#cr .abr-toast-btn'); await wait(600);
      check(T + ': Undo puts it back', (await count(page, 'to')) === '2' && J((await page.evaluate(() => window.__w)).slice(-1)) === J([{ action: 'mailing_written', householdId: 'h3', event: 'Christmas card', written: '' }]));
      await page.evaluate(() => { window.__fail = true; });
      await page.click('#cr .abr-row[data-id="h1"] .abr-sent'); await wait(650);
      check(T + ': a failed save shakes the card and nothing moves', /shake/.test(await page.getAttribute('#cr .abr-row[data-id="h1"]', 'class')) && (await count(page, 'to')) === '2' && (await count(page, 'sent')) === '0');
      const t2 = await txt(page, '#cr .abr-toast.bad');
      check(T + ': …with Retry', /Couldn’t save The Alvarez Family/.test(t2) && /Retry/.test(t2), t2);
      await page.click('#cr .abr-toast-btn'); await wait(1100);
      check(T + ': Retry saves it: Sent counts 1', (await count(page, 'sent')) === '1' && /✓ The Alvarez Family sent today/.test(await txt(page, '#cr .abr-toast')));
      await page.click('#cr [data-tab="sent"]'); await wait(80);
      await page.click('#cr .abr-row[data-id="h1"] .abr-undo'); await wait(150);
      check(T + ': the same on Sent: Undo spins', /Saving…/.test(await txt(page, '#cr .abr-row[data-id="h1"] .abr-undo')));
      await wait(500);
      check(T + ': …and says where the card went', /↺ The Alvarez Family not sent/.test(await txt(page, '#cr .abr-toast')) && /\+1/.test(await txt(page, '#cr .abr-step.to')));
      check(T + ': nothing scrolls sideways, no page errors', !(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)) && !errs.length, errs.join(' | '));
    } catch (e) { check(T + ': the screen runs', false, e.message.split('\n')[0]); }
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  FAIL crashed: ' + (e && e.stack || e)); console.log('\n' + pass + ' passed, ' + (fail + 1) + ' failed'); process.exit(1); });
