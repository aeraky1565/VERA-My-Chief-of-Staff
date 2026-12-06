// Kitchen › Pantry (#265), the screen in both dashboards: the same PantryView block word for word,
// lite's Kitchen › Pantry showing it, Not sure answered in place, and an item's details sending
// what you usually buy, how long that lasts and a size for this time only (pantry_size). Invented items.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const APP = fs.readFileSync(path.join(ROOT, 'docs/app.js'), 'utf8'), LITE = fs.readFileSync(path.join(ROOT, 'docs/dashboard-lite.html'), 'utf8');
const blk = s => { const a = s.indexOf('// ---- PantryView (Kitchen › Pantry, #265)'), b = s.indexOf('// ---- /PantryView ----'); return a === -1 || b === -1 ? '' : s.slice(a, b); };
check('one Pantry, word for word in both dashboards', blk(APP).length > 1000 && blk(APP) === blk(LITE));
check('lite’s Kitchen › Pantry shows it (not the old purchase list)', /\{sub === 'pantry' && <PantryView apiUrl=\{apiUrl\} apiToken=\{apiToken\} \/>\}/.test(LITE) && !/sub === 'pantry' && purchaseHistory === null/.test(LITE));

const ITEMS = [
  { normalized: 'chocolate chips', aisle: 'Pantry', avgDays: 30, lastDate: '2026-10-27', lastStore: 'Wegmans', daysUntil: -10, keepsLong: true, confidence: 'learning' },
  { normalized: 'rice', aisle: 'Pantry', avgDays: 30, lastDate: '2026-11-21', lastStore: 'Costco', daysUntil: 15, confidence: 'calibrated' },
  { normalized: 'eggs', aisle: 'Dairy & Eggs', avgDays: 14, lastDate: '2026-12-01', lastStore: 'Costco', daysUntil: 9, confidence: 'calibrated', size: '18', lasts: 14 }];

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const vendor = { 'react.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react.min.js'), 'utf8'), 'react-dom.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react-dom.min.js'), 'utf8'),
    'babel.min.js': fs.readFileSync(require.resolve('@babel/standalone/babel.min.js'), 'utf8') };
  for (const [kind, width] of (process.env.VERA_CTL_FAST ? [['full', 390]] : [['full', 390], ['lite', 390], ['full', 1280]])) {
    console.log('\n' + kind + ' @' + width);
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    if (kind === 'full') await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'load' });
    else {
      await page.route('**/*', route => { const u = route.request().url();
        if (u.startsWith('https://vera.test/')) return route.fulfill({ contentType: 'text/html', body: LITE });
        for (const n of Object.keys(vendor)) if (u.includes(n)) return route.fulfill({ contentType: 'application/javascript', body: vendor[n] });
        return route.fulfill({ contentType: 'application/json', body: '{"ok":false}' }); });
      await page.addInitScript(() => { localStorage.setItem('vera_url', 'https://vera.test/exec'); localStorage.setItem('vera_token', 't'); });
      await page.goto('https://vera.test/dashboard-lite.html', { waitUntil: 'networkidle' });
    }
    await page.evaluate(({ items }) => {
      window.__ev = [];
      window.apiGet = (u, t, p) => { window.__ev.push(p);
        if (p.action === 'pantry') return Promise.resolve({ ok: true, items: items.map(i => Object.assign({}, i, paState_(i, 7))), daysAhead: 7, onHand: [] });
        if (p.action === 'pantry_lists') return Promise.resolve({ ok: true, onList: {}, stores: ['Costco'] });
        if (p.action === 'pantry_size') return Promise.resolve({ ok: true, name: p.name, size: p.size || '20 lb bag', lasts: p.lasts ? +p.lasts : 0, thisTime: p.thisTime || '', avgDays: p.lasts ? +p.lasts : 30, daysUntil: 160, estimatedNext: '2027-05-19' });
        if (p.action === 'pantry_used') return Promise.resolve({ ok: true, date: '2026-12-06', daysUntil: 20, estimatedNext: '2026-12-26', avgDays: 47 });
        return Promise.resolve({ ok: true }); };
      document.body.innerHTML = '<div id="pa" style="padding:0 16px"></div>';
      ReactDOM.createRoot(document.getElementById('pa')).render(React.createElement(PantryView, { apiUrl: 'u', apiToken: 't' }));
    }, { items: ITEMS });
    await page.waitForTimeout(300);
    const L = kind + ' ' + width + ': ';
    check(L + 'a passed guess is asked under Not sure, not shown as out', /Not sure · 1/i.test(await page.$eval('#pa', n => n.innerText)) && !!(await page.$('#pa .pa-unsure .pa-row[data-item="chocolate chips"] .pa-have')) && !(await page.$('#pa .pa-row.out')));
    await page.click('#pa .pa-unsure .pa-have'); await page.waitForTimeout(80);
    check(L + 'Still have some: it leaves Not sure and VERA says it learns', J((await page.evaluate(() => window.__ev)).pop()) === J({ action: 'pantry_used', name: 'chocolate chips', kind: 'have' }) && !(await page.$('#pa .pa-unsure')) && /VERA learns from it/.test(await page.$eval('#pa', n => n.innerText)));
    await page.click('#pa .pa-fold >> text=/Pantry ·/'); await page.waitForTimeout(40);
    await page.click('#pa .pa-row[data-item="rice"] .pa-main'); await page.waitForTimeout(40);
    const det = await page.$eval('#pa .pa-row[data-item="rice"] .pa-detail', n => n.innerText);
    check(L + 'tapping an item opens its details: last bought, how long it lasts, sizes', /Last bought/.test(det) && /Nov 21, Costco/.test(det) && /~1 month · high confidence/.test(det) && /We usually buy/.test(det) && /This time only/.test(det) && /usually lasts/.test(det), det.slice(0, 200));
    await page.fill('#pa .pa-row[data-item="rice"] .pa-size', '20 lb bag');
    await page.click('#pa .pa-row[data-item="rice"] .pa-lasts [data-lasts="180"]'); await page.waitForTimeout(80);
    const sent = (await page.evaluate(() => window.__ev)).filter(e => e.action === 'pantry_size');
    check(L + 'the size and "6 months+" go to pantry_size together', sent.length >= 1 && J(sent[sent.length - 1]) === J({ action: 'pantry_size', name: 'rice', lasts: 180, size: '20 lb bag' }), J(sent));
    check(L + '…the chip shows chosen and the row says so', (await page.$eval('#pa .pa-row[data-item="rice"] [data-lasts="180"]', n => n.getAttribute('aria-pressed'))) === 'true' && /lasts ~6 months/.test(await page.$eval('#pa', n => n.innerText)));
    await page.fill('#pa .pa-row[data-item="rice"] .pa-thistime', '5 lb');
    await page.$eval('#pa .pa-row[data-item="rice"] .pa-thistime', n => n.blur()); await page.waitForTimeout(80);
    check(L + 'this time only: sent on its own, the usual size kept', J((await page.evaluate(() => window.__ev)).pop()) === J({ action: 'pantry_size', name: 'rice', thisTime: '5 lb' }));
    await page.click('#pa .pa-row[data-item="rice"] .pa-lasts [data-lasts="0"]'); await page.waitForTimeout(80);
    check(L + '"Let VERA learn" clears how long it lasts', (await page.evaluate(() => window.__ev)).pop().lasts === '');
    check(L + 'no sideways scroll, no page errors', !(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)) && !errs.length, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  FAIL crashed — ' + e.message); process.exit(1); });
