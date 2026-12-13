// Lite's Household cheat sheet (HouseholdLiteTab in docs/dashboard-lite.html), #276: like the full
// dashboard, every section starts folded, and a section's named subsections (Utilities › Electric,
// Medical › Sam…) show as cards in the insurance style, closed until tapped. The real page, at phone
// and desktop width. Every value here is invented.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_PAGES_ROOT || process.env.VERA_ROOT || REPO;
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const wait = ms => new Promise(r => setTimeout(r, ms));
const LITE = fs.readFileSync(path.join(ROOT, 'docs/dashboard-lite.html'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'docs/app.js'), 'utf8');

const fnSrc = (src, name) => { const a = src.indexOf('function ' + name + '('); if (a === -1) return ''; return src.slice(a, src.indexOf('\n', src.indexOf('return {title', a))); };
check('lite’s card helper is the full dashboard’s, word for word', fnSrc(LITE, 'hhInsCard_').length > 200 && fnSrc(LITE, 'hhInsCard_') === fnSrc(APP, 'hhInsCard_'));

const DATA = { ok: true, sections: [
  { section: 'Home Base', subsections: [{ subsection: '', rows: [{ rowNum: 2, section: 'Home Base', subsection: '', label: 'Address', value: '12 Elm Ct' }] }] },
  { section: 'Insurance', subsections: [{ subsection: 'Auto', rows: [{ rowNum: 6, section: 'Insurance', subsection: 'Auto', label: 'Provider', value: 'Harbor Mutual' }, { rowNum: 7, section: 'Insurance', subsection: 'Auto', label: 'Policy number', value: 'POL-2208' }] }] },
  { section: 'Utilities', subsections: [{ subsection: 'Electric', rows: [{ rowNum: 20, section: 'Utilities', subsection: 'Electric', label: 'Electric Co', value: 'Brightline Power' }, { rowNum: 21, section: 'Utilities', subsection: 'Electric', label: 'Account Number', value: '40017755' }] }] },
  { section: 'Medical', subsections: [{ subsection: '', rows: [{ rowNum: 24, section: 'Medical', subsection: '', label: 'Clinic hours', value: 'Mon–Fri 8–5' }] },
    { subsection: 'Sam', rows: [{ rowNum: 22, section: 'Medical', subsection: 'Sam', label: 'Primary Care', value: 'Dr. Lin · 555-0177' }, { rowNum: 23, section: 'Medical', subsection: 'Sam', label: 'Pharmacy', value: 'Corner Drug' }] }] }] };

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const vendor = {
    'react.production.min.js':     fs.readFileSync(path.resolve(ROOT, 'docs/react.min.js'), 'utf8'),
    'react-dom.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react-dom.min.js'), 'utf8'),
    'babel.min.js':                fs.readFileSync(require.resolve('@babel/standalone/babel.min.js'), 'utf8'),
  };
  try {
    for (const width of [390, 1280]) {
      const L = 'lite ' + width; console.log('\n' + L);
      const page = await browser.newPage({ viewport: { width, height: 1000 } });
      const errs = []; page.on('pageerror', e => errs.push(e.message));
      await page.route('**/*', r => {
        const u = r.request().url();
        for (const n of Object.keys(vendor)) if (u.includes(n)) return r.fulfill({ contentType: 'application/javascript', body: vendor[n] });
        if (u.startsWith('https://vera.test/')) return r.fulfill({ contentType: 'text/html', body: LITE });
        return r.fulfill({ contentType: 'application/json', body: '{"ok":false}' });
      });
      await page.addInitScript(() => { localStorage.setItem('vera_url', 'https://vera.test/exec'); localStorage.setItem('vera_token', 't'); });
      await page.goto('https://vera.test/dashboard-lite.html', { waitUntil: 'networkidle' });
      await page.waitForFunction(() => typeof HouseholdLiteTab === 'function', null, { timeout: 15000 }).catch(() => {});
      await page.evaluate(data => {
        window.apiGet = () => Promise.resolve(JSON.parse(JSON.stringify(data)));
        document.querySelectorAll('#hhl').forEach(n => n.remove());
        const host = document.createElement('div'); host.id = 'hhl'; host.style.padding = '0 12px'; document.body.prepend(host);
        ReactDOM.createRoot(host).render(React.createElement(HouseholdLiteTab, { apiUrl: 'https://vera.test/exec', apiToken: 't' }));
      }, DATA);
      await wait(400);
      const txt = () => page.$eval('#hhl', n => n.innerText);
      const openSec = name => page.$$eval('#hhl button', (ns, name) => { const b = ns.find(n => n.innerText.trim().startsWith(name)); if (b) b.click(); }, name);
      let t = await txt();
      check(L + ': every section starts folded', /Home Base/.test(t) && /Utilities/.test(t) && !/12 Elm Ct/.test(t) && !/Brightline/.test(t) && !(await page.$('#hhl .hh-icard')), t.slice(0, 200));
      await openSec('Utilities'); await openSec('Medical'); await openSec('Insurance'); await wait(120);
      const cards = await page.$$eval('#hhl .hh-icard', ns => ns.map(n => n.innerText.replace(/\s+/g, ' ')));
      check(L + ': named subsections are cards like insurance: the company or first line, the number masked', cards.length === 3 && cards.some(c => /Brightline Power/.test(c) && /••••7755/.test(c)) && cards.some(c => /Harbor Mutual/.test(c) && /••••2208/.test(c)) && cards.some(c => /Dr\. Lin/.test(c) && /Primary Care · \+1 more/.test(c)), cards.join(' | '));
      t = await txt();
      check(L + ': the cards start closed; a line with no subsection stays a line', (await page.$$eval('#hhl .hh-icard', ns => ns.every(n => n.getAttribute('aria-expanded') === 'false'))) && /Mon–Fri 8–5/.test(t) && !/Corner Drug/.test(t));
      await page.$$eval('#hhl .hh-icard', ns => ns.find(n => /Dr\. Lin/.test(n.innerText)).click()); await wait(100);
      check(L + ': tapping a card opens its lines, with edit and delete', /Corner Drug/.test(await txt()) && !!(await page.$('#hhl .hh-icard-rows .household-row')));
      check(L + ': no errors, no sideways scroll', !errs.length && await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), errs.join(' | '));
      await page.close();
    }
  } catch (e) { fail++; console.log('  FAIL crashed: ' + e.message); }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
