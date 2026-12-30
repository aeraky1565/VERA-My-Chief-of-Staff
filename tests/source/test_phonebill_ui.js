// Money › Phone plan · Next bill (Dec 30, full dashboard): the status line, the folding Next bill card,
// ① upload and Read them, ② account-wide items with a multi-choice Who pays, the check, Write, and
// fixing the last bill (Replace). On the real full page at phone and desktop width. Invented figures.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), vm = require('vm');
const { phoneTracker } = require('./budget_fixture.js');
const ROOT = process.env.VERA_PAGES_ROOT || process.env.VERA_ROOT || path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const wait = ms => new Promise(r => setTimeout(r, ms));
const APP = fs.readFileSync(path.join(ROOT, 'docs/app.js'), 'utf8'), LITE = fs.readFileSync(path.join(ROOT, 'docs/dashboard-lite.html'), 'utf8');
const PPS = fs.readFileSync(path.join(ROOT, 'PhonePlan.js'), 'utf8');
console.log('\nthe wiring');
check('full only: the Phone plan page mounts the card and the Next bill card', /sub==='phone'&&React\.createElement\(PhonePlanFull,/.test(APP) && !/PhoneBillUpdate|PhonePlanFull/.test(LITE));
const E = vm.createContext({}); vm.runInContext(PPS.slice(PPS.indexOf('function phnText_'), PPS.indexOf("/** The phone tracker's first tab")), E);
E.G = phoneTracker(); const plan = vm.runInContext('phnParse_(G, "2026-11-02", ["Pat", "Sam"])', E); plan.name = 'Example Mobile';
const PEOPLE = ['Pat', 'Sam', 'Robin', 'Lee', 'Kim'];
const NEXT = { ok: true, label: 'Bill due 12/13', written: false, lastLabel: 'Bill due 11/13', people: PEOPLE, lastPayers: ['Robin'], lastInsurance: 50 };
const READ = { ok: true, lines: [{ label: "Pat's phone", amount: 30, person: 'Pat' }, { label: 'Sam', amount: 31, person: 'Sam' }, { label: 'Robin', amount: 32, person: 'Robin' }, { label: 'Lee', amount: 33, person: 'Lee' }, { label: 'Line 5', amount: 34, person: '' }],
  items: [{ name: 'Insurance', amount: 50 }], total: 210, unsure: [] };
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  for (const width of [390, 1280]) {
    const L = 'full ' + width; console.log('\n' + L + 'px');
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof PhonePlanFull === 'function', null, { timeout: 15000 }).catch(() => {});
    await page.evaluate(([PLAN, NEXT, READ]) => {
      window.__posts = []; window.__gets = []; window.__said = [];
      window.sfSay_ = o => window.__said.push(o.msg);
      window.apiGet = (u, t, p) => { window.__gets.push(p.action); return Promise.resolve(p.action === 'phone_plan' ? { ok: true, configured: true, plan: JSON.parse(JSON.stringify(PLAN)), received: {} } : p.action === 'phone_bill_next' ? JSON.parse(JSON.stringify(NEXT)) : { ok: false }); };
      window.apiPost = (u, t, b) => { window.__posts.push(JSON.parse(JSON.stringify(b)));
        if (b.action === 'phone_bill_read') return Promise.resolve(JSON.parse(JSON.stringify(READ)));
        if (b.action === 'phone_bill_write') return Promise.resolve(b.redo && !b.replace ? { ok: false, error: 'x' } : { ok: true, saved: (b.redo ? 'Replaced ' : 'Saved ') + b.label + ' in the phone tracker.' });
        return Promise.resolve({ ok: true }); };
      window.resizeImage = () => Promise.resolve({ base64: 'QUJD' });
      document.querySelectorAll('#pbprobe').forEach(n => n.remove());
      const host = document.createElement('div'); host.id = 'pbprobe'; host.style.padding = '0 12px'; document.body.prepend(host);
      ReactDOM.createRoot(host).render(React.createElement(PhonePlanFull, { apiUrl: 'https://vera.test/exec', apiToken: 't' }));
    }, [plan, NEXT, READ]);
    await wait(500);
    const txt = sel => page.$eval('#pbprobe ' + sel, n => n.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');
    const click = sel => page.evaluate(sel => { const n = document.querySelector('#pbprobe ' + sel); if (n) n.click(); return !!n; }, sel);
    check(L + ': the status line under the tiles', /Next bill due Dec 13 · not uploaded yet/.test(await txt('.pp-status')), await txt('.pp-status'));
    check(L + ': Next bill is one closed line most of the month', /Next bill · Dec 13 Not uploaded yet Upload new bill ▸/.test(await txt('.pbu')) && !(await page.$('#pbprobe .pbu-body')), await txt('.pbu'));
    await click('.pbu-toggle'); await wait(150);
    check(L + ': open: ① Upload new bill with circled numbers, for the next column', /^1 Upload new bill/.test(await txt('.pbu-s1')) && /For: Bill due 12\/13 \(the next column in the tracker\)/.test(await txt('.pbu-s1')) && !!(await page.$('#pbprobe .pbu-num')));
    check(L + ': Read them waits for a screenshot', await page.$eval('#pbprobe .pbu-read', b => b.disabled));
    await page.setInputFiles('#pbprobe .pbu-add input', { name: 'bill.png', mimeType: 'image/png', buffer: Buffer.from('x') }); await wait(200);
    check(L + ': the screenshot is listed', /bill\.png/.test(await txt('.pbu-file')));
    await click('.pbu-read'); await wait(250);
    const rp = await page.evaluate(() => window.__posts.filter(p => p.action === 'phone_bill_read').slice(-1)[0]);
    check(L + ': Read them sends the screenshots', rp && rp.files.length === 1 && rp.files[0].imageBase64 === 'QUJD', JSON.stringify(rp));
    check(L + ': ② Account-wide charges & credits: Insurance with Who pays = last month’s (Robin)', /^2 Account-wide charges & credits/.test(await txt('.pbu-s2 .pbu-step:last-of-type')) && /Who pays: Robin/.test(await txt('.pbu-who')), await txt('.pbu-who'));
    check(L + ': a line VERA couldn’t match blocks Write and names who’s missing', /No line for Kim/.test(await txt('.pbu-check')) && await page.$eval('#pbprobe .pbu-write', b => b.disabled), await txt('.pbu-check'));
    await page.selectOption('#pbprobe .pbu-row:nth-of-type(5) select', 'Kim').catch(async () => { await page.$$eval('#pbprobe .pbu-row select', ss => { const s = ss[4]; s.value = 'Kim'; s.dispatchEvent(new Event('change', { bubbles: true })); }); });
    await wait(150);
    let sel = await page.$$eval('#pbprobe .pbu-row select', ss => ss.map(s => s.value));
    if (sel[4] !== 'Kim') { await page.$$('#pbprobe .pbu-row select').then(ss => ss[4].selectOption('Kim')); await wait(150); sel = await page.$$eval('#pbprobe .pbu-row select', ss => ss.map(s => s.value)); }
    check(L + ': picking whose line it is clears it, and the check passes', sel[4] === 'Kim' && /✓ Lines \+ account-wide = Verizon total \(\$210\.00\)/.test(await txt('.pbu-check')), await txt('.pbu-check'));
    check(L + ': the preview: Robin carries the insurance', /Robin \$82\.00/.test(await txt('.pbu-preview')) && /Total Plan Due \$210\.00/.test(await txt('.pbu-preview')), await txt('.pbu-preview'));
    await click('.pbu-who'); await wait(120);
    check(L + ': Who pays is a multi-choice list: Everyone plus each person', (await page.$$('#pbprobe .pbu-who-list input[type=checkbox]')).length === 6 && /Everyone \(all 5\) · \$10\.00 each/.test(await txt('.pbu-who-list')));
    await page.$$eval('#pbprobe .pbu-who-list input[type=checkbox]', bs => bs[1].click()); await wait(120);
    check(L + ': ticking a second person splits it evenly', /Who pays: Robin, Pat/.test(await txt('.pbu-who')) && /Pat \$55\.00/.test(await txt('.pbu-preview')) && /Robin \$57\.00/.test(await txt('.pbu-preview')), await txt('.pbu-preview'));
    await page.$$eval('#pbprobe .pbu-who-list input[type=checkbox]', bs => bs[0].click()); await wait(120);
    check(L + ': Everyone ticks all', /Who pays: Everyone \(all 5\)/.test(await txt('.pbu-who')));
    await page.fill('#pbprobe .pbu-total', '211'); await wait(120);
    check(L + ': a total that doesn’t add up turns Write off', /add up to \$210\.00, the Verizon total is \$211\.00/.test(await txt('.pbu-check')) && await page.$eval('#pbprobe .pbu-write', b => b.disabled), await txt('.pbu-check'));
    await page.fill('#pbprobe .pbu-total', '210'); await wait(120);
    await click('.pbu-write'); await wait(300);
    const wp = await page.evaluate(() => window.__posts.filter(p => p.action === 'phone_bill_write').slice(-1)[0]);
    check(L + ': Write sends the lines, the items with who pays, and the total', wp && wp.label === 'Bill due 12/13' && !wp.redo && wp.lines.length === 5 && wp.lines[4].person === 'Kim' && wp.items[0].payers.length === 5 && wp.total === 210, JSON.stringify(wp));
    check(L + ': it says what it saved, folds up, and reloads the card', (await page.evaluate(() => window.__said.slice(-1)[0])) === 'Saved Bill due 12/13 in the phone tracker.' && !(await page.$('#pbprobe .pbu-body'))
      && (await page.evaluate(() => window.__gets.filter(a => a === 'phone_plan').length)) >= 2);
    await click('.pbu-toggle'); await wait(120); await click('.pbu-redo'); await wait(120);
    check(L + ': fixing the last bill warns it replaces what’s there', /Bill due 11\/13 is already in the sheet/.test(await txt('.pbu-already')) && /replacing what’s there/.test(await txt('.pbu-s1')));
    await click('.pbu-type'); await wait(150);
    check(L + ': no screenshots? Type the numbers instead fills every person and last month’s insurance', (await page.$$('#pbprobe .pbu-row')).length === 5 && /Who pays: Robin/.test(await txt('.pbu-who')) && (await page.$$eval('#pbprobe .pbu-item input', is => is[1].value)) === '50');
    check(L + ': …and its buttons are Replace and Keep', /Replace Bill due 11\/13/.test(await txt('.pbu-write')) && /Keep the one in the sheet/.test(await txt('.pbu-keep')));
    check(L + ': no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    check(L + ': no page errors', !errs.length, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
