// Is each card worth its fee? (Dec 29): the section on Money › Cards › Perks, full dashboard only.
// Credits back against the fee, the reading, what's left (minus "don't use" perks), and the credits to
// check, each action saying what happened. Invented cards and numbers.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || process.env.VERA_PAGES_ROOT || REPO;
const APP = fs.readFileSync(path.resolve(ROOT, 'docs/app.js'), 'utf8');
const LITE = fs.readFileSync(path.resolve(ROOT, 'docs/dashboard-lite.html'), 'utf8');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
console.log('\nwhere it sits');
check('on the Perks tab, after the fee payback', APP.indexOf('React.createElement(CardFeePayback,{cards:cards}),React.createElement(CardWorthSection,{apiUrl:apiUrl,apiToken:apiToken}),React.createElement(CardPerksAll,') !== -1);
check('full dashboard only', LITE.indexOf('CardWorthSection') === -1);
const DATA = { ok: true, year: '2026', cards: [
  { cardName: 'Test Platinum', fee: 500, feeMonth: 'July', back: 520, reading: 'even', lines: [{ perk: 'Streaming Credit', amount: 200, count: 10, guessed: false }, { perk: 'Airline Credit', amount: 150, count: 1, guessed: true }], onTable: [{ id: 'P2', perk: 'Hotel Credit', amount: 300 }, { id: 'P7', perk: 'Gym Credit', amount: 120 }], uberNotSeen: 4 },
  { cardName: 'Test Gold', fee: 250, feeMonth: 'November', back: 90, reading: 'behind', lines: [], onTable: [], uberNotSeen: 0 }],
  review: [{ key: 'K1', date: '2026-08-04', cardName: 'Test Platinum', amount: 150, desc: 'American Express', perkId: 'P3', perk: 'Airline Credit', source: 'guess' },
    { key: 'K2', date: '2026-09-01', cardName: 'Test Platinum', amount: 61, desc: 'American Express', perkId: '', perk: '', source: 'unassigned' }],
  perks: [{ id: 'P2', cardName: 'Test Platinum', perk: 'Hotel Credit', skip: false }, { id: 'P3', cardName: 'Test Platinum', perk: 'Airline Credit', skip: false }, { id: 'P9', cardName: 'Test Platinum', perk: 'Old Credit', skip: true }, { id: 'G1', cardName: 'Test Gold', perk: 'Ride Credit', skip: false }] };
async function mount(page, data) {
  return page.evaluate(data => {
    document.querySelectorAll('#cwprobe').forEach(n => n.remove());
    if (typeof CardWorthSection !== 'function') return { error: 'CardWorthSection is not defined' };
    window.__q = [];
    window.apiGet = (u, t, q) => { window.__q.push(q); if (q.action === 'card_worth') return Promise.resolve(JSON.parse(JSON.stringify(data)));
      return Promise.resolve({ ok: true, saved: q.action === 'card_perk_skip' ? (q.skip === '1' ? 'Hidden: Hotel Credit (you don’t use it).' : 'Showing Old Credit again.') : q.action === 'card_worth_import' ? 'Found 3 new credits (1 to check).' : q.perkId === 'notperk' ? 'Saved: $61 on 2026-09-01 isn’t a perk.' : 'Saved: $150 on 2026-08-04 is the Airline Credit.' }); };
    const host = document.createElement('div'); host.id = 'cwprobe'; document.body.prepend(host);
    ReactDOM.createRoot(host).render(React.createElement(CardWorthSection, { apiUrl: 'https://vera.test/exec', apiToken: 't' }));
    return {};
  }, data);
}
const q = (page, fn, arg) => page.evaluate(fn, arg);
const T = (page, sel) => q(page, s => { const n = document.querySelector('#cwprobe ' + s); return n ? n.textContent : null; }, sel);
const click = (page, sel) => q(page, s => document.querySelector('#cwprobe ' + s).click(), sel);
const last = page => q(page, () => window.__q.filter(x => x.action !== 'card_worth').pop());
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const vendor = {
    'react.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react.min.js'), 'utf8'),
    'react-dom.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react-dom.min.js'), 'utf8'),
    'babel.min.js': fs.readFileSync(require.resolve('@babel/standalone/babel.min.js'), 'utf8'),
  };
  for (const [label, kind] of [['full dashboard', 'full']]) {
    for (const width of [390, 1280]) {
      console.log('\n' + label + ' @ ' + width + 'px');
      const page = await browser.newPage({ viewport: { width, height: 1000 } });
      const errors = []; page.on('pageerror', e => errors.push(e.message));
      if (kind === 'lite') {
        await page.route('**/*', r => { const u = r.request().url();
          for (const n of Object.keys(vendor)) if (u.includes(n)) return r.fulfill({ contentType: 'application/javascript', body: vendor[n] });
          if (u.startsWith('https://vera.test/')) return r.fulfill({ contentType: 'text/html', body: LITE });
          return r.fulfill({ contentType: 'application/json', body: '{"ok":false}' }); });
        await page.addInitScript(() => { localStorage.setItem('vera_url', 'https://vera.test/exec'); localStorage.setItem('vera_token', 't'); });
        await page.goto('https://vera.test/dashboard-lite.html', { waitUntil: 'networkidle' });
      } else {
        await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'domcontentloaded' });
      }
      let m = await mount(page, DATA); await page.waitForTimeout(300);
      if (m.error) { fail++; console.log('  FAIL ' + m.error); await page.close(); continue; }
      check('it asks for this year', (await q(page, () => window.__q[0].year)) === String(new Date().getFullYear()));
      check('each card: back, the reading, against the fee', /\$520 back/.test(await T(page, '.cw-even .cw-back')) && (await T(page, '.cw-even .cw-reading')) === '● About break-even (+$20)' && (await T(page, '.cw-behind .cw-reading')) === '▲ Behind (−$160)');
      check('lines by perk, a guess marked as one', /Streaming Credit · 10 times\$200/.test(await T(page, '.cw-lines')) && /Airline Credit · VERA’s guess\$150/.test(await T(page, '.cw-lines')));
      check('Uber months with no ride, not counted against it', /4 months with no ride seen/.test(await T(page, '.cw-uber')));
      check('still on the table, with "don\'t use"', /Still on the table: Hotel Credit \$300 × don’t use · Gym Credit \$120/.test(await T(page, '.cw-table')), await T(page, '.cw-table'));
      check('no credits: says so', /No credits seen this year/.test(await T(page, '.cw-behind')));
      await click(page, '.cw-skip'); await page.waitForTimeout(250);
      let l = await last(page);
      check('"don\'t use" hides that perk and says so', l && l.action === 'card_perk_skip' && l.perkId === 'P2' && l.skip === '1' && /Hidden: Hotel Credit/.test(await T(page, '.cw-msg')));
      check('credits to check: the guess and the unplaced one', (await T(page, '.cw-review')).indexOf('Credits to check (2)') === 0 && /VERA thinks: Airline Credit/.test(await T(page, '.cw-rv-guess')) && /couldn’t tell/.test(await T(page, '.cw-rv-unassigned')));
      await click(page, '.cw-rv-guess .cw-yes'); await page.waitForTimeout(250);
      l = await last(page);
      check('Looks right confirms the guessed perk', l.action === 'card_worth_assign' && l.key === 'K1' && l.perkId === 'P3' && /is the Airline Credit/.test(await T(page, '.cw-msg')));
      await click(page, '.cw-rv-unassigned .cw-not'); await page.waitForTimeout(250);
      l = await last(page);
      check('Not a perk', l.key === 'K2' && l.perkId === 'notperk' && /isn’t a perk/.test(await T(page, '.cw-msg')));
      await click(page, '.cw-rv-unassigned .cw-other'); await page.waitForTimeout(200);
      check('Pick the perk lists that card\'s perks', (await q(page, () => [...document.querySelectorAll('#cwprobe .cw-rv-unassigned .cw-pick')].map(b => b.textContent).join())) === 'Hotel Credit,Airline Credit,Old Credit');
      await click(page, '.cw-rv-unassigned .cw-pick'); await page.waitForTimeout(250);
      l = await last(page);
      check('…and picking one assigns it', l.key === 'K2' && l.perkId === 'P2');
      await click(page, '.cw-import'); await page.waitForTimeout(250);
      check('Look for new credits runs the import and says what it found', (await last(page)).action === 'card_worth_import' && (await T(page, '.cw-msg')) === 'Found 3 new credits (1 to check).');
      await click(page, '.cw-hidden-toggle'); await page.waitForTimeout(150);
      await click(page, '.cw-unskip'); await page.waitForTimeout(250);
      l = await last(page);
      check('hidden perks can be shown again', l.action === 'card_perk_skip' && l.perkId === 'P9' && l.skip === '0');
      await click(page, '.cw-year'); await page.waitForTimeout(250);
      check('the year chips load last year', (await q(page, () => window.__q.filter(x => x.action === 'card_worth').pop().year)) === String(new Date().getFullYear() - 1));
      if (width === 390) {
        m = await mount(page, DATA); await page.waitForTimeout(300);
        check('no sideways scroll at phone width', await q(page, () => document.documentElement.scrollWidth <= window.innerWidth + 1));
      }
      check('no page errors', errors.length === 0, errors.join(' | '));
      await page.close();
    }
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
