// Tax returns on Money › Tax (Dec 29): the CPA's numbers against what lands, the same section in the
// full and lite dashboards. Waiting / possible / matched / different, drafts for a new year, and every
// save says what happened. Invented numbers.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || process.env.VERA_PAGES_ROOT || REPO;
const APP = fs.readFileSync(path.resolve(ROOT, 'docs/app.js'), 'utf8');
const LITE = fs.readFileSync(path.resolve(ROOT, 'docs/dashboard-lite.html'), 'utf8');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const block = s => { const a = s.indexOf('// ---- TaxReturnsSection'), b = s.indexOf('// ---- end TaxReturnsSection ----'); return a === -1 || b === -1 ? null : s.slice(a, b); };
console.log('\nwhere it sits');
check('the block is word for word the same in both dashboards', !!block(APP) && block(APP) === block(LITE));
check('full: under the preparer card on the Tax page', APP.indexOf("h(TaxReturnsSection,{apiUrl:apiUrl,apiToken:apiToken,year:year}),") !== -1);
check('lite: the same', LITE.indexOf('<TaxReturnsSection apiUrl={apiUrl} apiToken={apiToken} year={year} />') !== -1);
const R = (id, ret, whose, kind, amount, status, extra) => Object.assign({ id, taxYear: '2025', ret, whose, kind, amount, filedOn: '2026-04-24', status, candidates: [], notIt: [] }, extra || {});
const DATA = { ok: true, year: '2025', bank: 'linked', drafts: [], totals: { back: 564, owed: 203, settled: 2, total: 4 }, returns: [
  R('f', 'Federal', 'Joint', 'refund', 393, 'waiting'),
  R('v', 'Virginia', 'Ahmed', 'refund', 171, 'possible', { candidates: [{ key: '2026-06-02|Online Transfer / Payment: Credit|171.00', date: '2026-06-02', desc: 'Online Transfer / Payment: Credit', account: 'Joint Checking', amount: 171, exact: true }] }),
  R('m', 'Maryland', 'Victoria', 'due', 203, 'matched', { matchedKey: 'k', matchedAmount: -203, matchedOn: '2026-05-26', matchedAccount: 'Joint Checking' }),
  R('d', 'DC', 'Joint', 'refund', 120, 'different', { matchedKey: 'k2', matchedAmount: 100, matchedOn: '2026-06-10', matchedAccount: 'Joint Checking' })] };
const EMPTY = { ok: true, year: '2026', bank: 'not linked', returns: [], totals: { back: 0, owed: 0, settled: 0, total: 0 },
  drafts: [{ draft: true, taxYear: '2026', ret: 'Federal', whose: 'Joint', kind: 'refund' }, { draft: true, taxYear: '2026', ret: 'Virginia', whose: 'Joint', kind: 'refund' }] };
async function mount(page, data, year) {
  return page.evaluate(([data, year]) => {
    document.querySelectorAll('#trsprobe').forEach(n => n.remove());
    if (typeof TaxReturnsSection !== 'function') return { error: 'TaxReturnsSection is not defined' };
    window.__q = [];
    window.apiGet = (u, t, q) => { window.__q.push(q); if (q.action === 'get_tax_returns') return Promise.resolve(JSON.parse(JSON.stringify(data)));
      if (q.action === 'save_tax_return') return Promise.resolve({ ok: true, saved: 'Saved: ' + q.ret + ' refund $' + q.amount + ' for ' + q.taxYear });
      return Promise.resolve({ ok: true, saved: q.op === 'confirm' ? 'Matched: Virginia landed 2026-06-02' : q.op === 'notit' ? 'Noted: that line isn’t the Virginia refund' : 'Done' }); };
    const host = document.createElement('div'); host.id = 'trsprobe'; document.body.prepend(host);
    ReactDOM.createRoot(host).render(React.createElement(TaxReturnsSection, { apiUrl: 'https://vera.test/exec', apiToken: 't', year: year }));
    return {};
  }, [data, year]);
}
const q = (page, fn, arg) => page.evaluate(fn, arg);
const T = (page, sel) => q(page, s => { const n = document.querySelector('#trsprobe ' + s); return n ? n.textContent : null; }, sel);
const click = (page, sel) => q(page, s => document.querySelector('#trsprobe ' + s).click(), sel);
const type = (page, sel, v) => q(page, ([s, v]) => { const el = document.querySelector('#trsprobe ' + s); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); }, [sel, v]);
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const vendor = {
    'react.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react.min.js'), 'utf8'),
    'react-dom.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react-dom.min.js'), 'utf8'),
    'babel.min.js': fs.readFileSync(require.resolve('@babel/standalone/babel.min.js'), 'utf8'),
  };
  for (const [label, kind] of [['full dashboard', 'full'], ['dashboard-lite', 'lite']]) {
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
      let m = await mount(page, DATA, 2025); await page.waitForTimeout(300);
      if (m.error) { fail++; console.log('  FAIL ' + m.error); await page.close(); continue; }
      check('it asks for the year shown', (await q(page, () => window.__q.filter(x => x.action === 'get_tax_returns').map(x => x.year).join())) === '2025');
      check('tiles: coming back, owed, settled', (await T(page, '.trs-tiles')) === 'Coming back$564Owed$203Settled2 of 4', await T(page, '.trs-tiles'));
      check('waiting: into Joint, days since filing', /⏳ Waiting/.test(await T(page, '.trs-waiting')) && /into Joint · \d+ days since filing/.test(await T(page, '.trs-waiting .trs-note')), await T(page, '.trs-waiting'));
      check('a refund shows +, a due shows −', (await T(page, '.trs-waiting .trs-amt')) === '+$393 refund' && (await T(page, '.trs-matched .trs-amt')) === '−$203 due');
      check('possible: names the bank line and asks', /VERA found \+\$171 on Jun 2, 2026 in Joint Checking \("Online Transfer \/ Payment: Credit"\)\. Is this the refund\?/.test(await T(page, '.trs-cand')), await T(page, '.trs-cand'));
      check('matched: when, where and how much', /✓ Matched/.test(await T(page, '.trs-matched')) && (await T(page, '.trs-matched .trs-note')) === 'landed May 26, 2026 · Joint Checking · $203');
      check('different: how far off the CPA', (await T(page, '.trs-different .trs-note')) === '$100 landed Jun 10, 2026 · $20 less than the CPA said', await T(page, '.trs-different .trs-note'));
      await click(page, '.trs-possible .trs-yes'); await page.waitForTimeout(300);
      const conf = await q(page, () => window.__q.find(x => x.action === 'tax_return_match'));
      check('Yes confirms that exact line', conf && conf.op === 'confirm' && conf.id === 'v' && conf.key === '2026-06-02|Online Transfer / Payment: Credit|171.00' && conf.amount === 171, JSON.stringify(conf));
      check('…and says so', (await T(page, '.trs-msg')) === 'Matched: Virginia landed 2026-06-02');
      await click(page, '.trs-possible .trs-no'); await page.waitForTimeout(300);
      const no = await q(page, () => window.__q.filter(x => x.action === 'tax_return_match').pop());
      check('Not it hides that line', no && no.op === 'notit' && no.key === '2026-06-02|Online Transfer / Payment: Credit|171.00' && /Noted/.test(await T(page, '.trs-msg')));
      await click(page, '.trs-matched .trs-clear'); await page.waitForTimeout(300);
      check('Unmatch clears a match', (await q(page, () => window.__q.filter(x => x.action === 'tax_return_match').pop().op)) === 'clear');
      m = await mount(page, EMPTY, 2026); await page.waitForTimeout(300);
      check('a new year: Federal and Virginia (Joint) ready to fill in', (await q(page, () => [...document.querySelectorAll('#trsprobe .trs-draft')].map(n => n.textContent.split(' · ')[0]).join())) === 'Federal,Virginia');
      check('no transactions sheet: says it isn\'t linked', /isn’t linked in Settings/.test(await T(page, '.trs-nobank')));
      check('no tiles until there is a return', !(await T(page, '.trs-tiles')));
      await click(page, '.trs-draft .trs-fill'); await page.waitForTimeout(200);
      check('Fill in opens the form with Federal, Joint, Refund picked', await q(page, () => document.querySelector('#trsprobe .trs-in-ret').value === 'Federal' && !!document.querySelector('#trsprobe .trs-pick-whose.on') && document.querySelector('#trsprobe .trs-pick-whose.on').textContent === 'Joint' && document.querySelector('#trsprobe .trs-pick-kind.on').textContent === 'Refund'));
      await type(page, '.trs-in-amount', '393'); await type(page, '.trs-in-filedOn', '2027-04-10');
      await click(page, '.trs-save'); await page.waitForTimeout(300);
      const sv = await q(page, () => window.__q.find(x => x.action === 'save_tax_return'));
      check('Save sends the return', sv && sv.taxYear === '2026' && sv.ret === 'Federal' && sv.whose === 'Joint' && sv.kind === 'refund' && sv.amount === '393' && sv.filedOn === '2027-04-10' && !sv.id, JSON.stringify(sv));
      check('…and says what was saved', (await T(page, '.trs-msg')) === 'Saved: Federal refund $393 for 2026');
      if (width === 390) {
        m = await mount(page, DATA, 2025); await page.waitForTimeout(300);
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
