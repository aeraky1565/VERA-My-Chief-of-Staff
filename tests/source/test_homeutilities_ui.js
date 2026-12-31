// Household › Homes › ⚡ Utilities (HmUtilities, full dashboard only) at phone and desktop width, on invented data:
// the tab and the Overview line; rows (company, autopay, days, account last 4, next payment, pay link; ended ones greyed);
// the gap flag on the Overview opening the tab; Add utility with a new company (sent to People with its numbers);
// a company used at another home offers the same account; the same type at another home offers to end it (a move);
// Delete asks first; the card form's payment day and autopay; the lite dashboard has no Utilities tab (checked in its
// source, as test_homes_ui.js does: lite loads React from a CDN); no sideways scroll.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_PAGES_ROOT || process.env.VERA_ROOT || REPO;
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const wait = ms => new Promise(r => setTimeout(r, ms));
const APP = fs.readFileSync(path.join(ROOT, 'docs/app.js'), 'utf8'), LITE = fs.readFileSync(path.join(ROOT, 'docs/dashboard-lite.html'), 'utf8');
const blk = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); return i === -1 || j === -1 ? '' : s.slice(i, j + b.length); };

console.log('\nwhere it lives');
check('full only: HmUtilities sits outside the shared HomesView block, and lite doesn’t have it', /function HmUtilities\(props\)/.test(APP) && !/function HmUtilities\(/.test(LITE)
  && blk(APP, '// ---- HomesView (Household › Homes, #271) — SHARED VERBATIM', '// ---- /HomesView ----').indexOf('function HmUtilities(') === -1);
check('the tab and the flag show only where HmUtilities exists', /typeof HmUtilities==='function'\?\[\['util','⚡ Utilities'\]\]:\[\]/.test(APP) && /typeof HmUtilities==='function'\?d\.utilityFlags/.test(APP));

const CO = [{ id: 'PC1', name: 'Bright Power Co', phone: '1-800-555-0101', contacts: [{ label: 'Outages (24/7)', value: '1-800-555-0199' }], website: 'brightpower.example', usedBy: [] },
  { id: 'PC2', name: 'Fiberline', phone: '1-800-555-0110', contacts: [], website: 'fiberline.example', usedBy: [] }];
const U = (o) => Object.assign({ id: 'U1', home: 'H1', type: 'Electric', companyId: 'PC1', company: CO[0], trackerLine: 'Electric', account: '2100-4821', payLink: '', dueDay: 15, payDay: 0, autopay: true, paidFrom: 'Joint Checking', cadence: 'Monthly', firstBill: '', starts: '2026-04-01', ends: '', notes: '', ended: false, nextPay: '2027-01-15' }, o);
const MAIN = { id: 'H1', name: 'Elm Court', kind: 'main', how: 'Renting', address: '12 Elm Ct, Springfield, VA', since: '2026-04-01', people: [], contracts: [], trash: { streams: [] }, linked: [], found: [],
  utilities: [U({}), U({ id: 'U2', type: 'Internet', companyId: 'PC2', company: CO[1], account: '457-7730', dueDay: 13, nextPay: '2027-01-13' }),
    U({ id: 'U0', type: 'Internet', companyId: 'PCX', company: { id: 'PCX', name: 'Old Cable', phone: '' }, account: '2201', dueDay: 5, starts: '2025-01-01', ends: '2026-03-31', ended: true, nextPay: '' })] };
const LAKE = { id: 'H2', name: 'Lake House', kind: 'second', how: 'Own', address: '9 Lake Rd', since: '2027-06-01', people: [], contracts: [], trash: { streams: [] }, linked: [], found: [], utilities: [] };
const DATA = { ok: true, today: '2026-12-31', homes: [MAIN, LAKE], contracts: [], book: [], holidays: [], companies: CO, utilityTypes: ['Electric', 'Internet', 'Water', 'Gas', 'Phone', 'Trash', 'Sewer', 'Other'],
  otherUtilities: [U({ id: 'UP', home: '', type: 'Phone', companyId: 'PC2', company: CO[1], account: '', dueDay: 13, trackerLine: 'Phone family plan', nextPay: '2027-01-13' })],
  utilityFlags: [{ home: 'H2', type: 'Electric', kind: 'gap', day: '2027-06-01', text: 'Lake House has no electric from Jun 1.' }] };

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  for (const width of [390, 1280]) {
    const L = 'full ' + width; console.log('\n' + L);
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof HomesView === 'function', null, { timeout: 15000 }).catch(() => {});
    await page.evaluate(({ data }) => {
      window.__posts = []; window.__data = data;
      window.apiGet = (u, t, p) => Promise.resolve(JSON.parse(JSON.stringify(p.action === 'homes' ? window.__data : { ok: true, sections: [], rows: [] })));
      window.apiPost = (u, t, b) => { window.__posts.push(JSON.parse(JSON.stringify(b))); return Promise.resolve(b.action === 'home_utility_save' ? { ok: true, id: 'U9', message: 'Added Internet · Fiberline at Lake House. Payment on Bills on the 13th (next: Jun 13).' } : { ok: true, message: 'Deleted Electric. Its payment days came off Bills.' }); };
      const host = document.createElement('div'); host.id = 'uprobe'; host.style.padding = '0 12px'; document.body.prepend(host);
      ReactDOM.createRoot(host).render(React.createElement(HomesView, { apiUrl: 'https://vera.test/exec', apiToken: 't' }));
    }, { data: DATA });
    await wait(400);
    const txt = s => page.$eval('#uprobe ' + s, n => n.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');
    const click = s => page.$eval('#uprobe ' + s, n => n.click()).catch(e => errs.push('click ' + s + ': ' + e.message));
    const last = () => page.evaluate(() => window.__posts.slice(-1)[0] || {});
    const noScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
    const setVal = (sel, v) => page.$eval('#uprobe ' + sel, (n, v) => { const proto = n.tagName === 'SELECT' ? HTMLSelectElement.prototype : n.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(n, v); n.dispatchEvent(new Event(n.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); }, v).catch(e => errs.push('set ' + sel));

    await page.$$eval('#uprobe .hm-open', ns => ns[0].click()); await wait(150);
    const ov = await txt('.hm-over');
    check(L + ': Overview lists the running utilities (not the ended one)', /Utilities ⚡ Electric · Bright Power Co · 🌐 Internet · Fiberline/.test(ov) && !/Old Cable/.test(ov), ov);
    check(L + ': a ⚡ Utilities tab', !!(await page.$('#uprobe .hm-tab-util')));
    await click('.hm-tab-util'); await wait(150);
    const rows = await page.$$eval('#uprobe .ut-row', ns => ns.map(n => n.innerText.replace(/\s+/g, ' ').trim()));
    check(L + ': rows: company, autopay, due day, from, since, account last 4, phone, next payment', rows.length === 4 && /⚡ Electric · Bright Power Co/.test(rows[0]) && /autopay/.test(rows[0]) && /due the 15th · Joint Checking · since Apr 1, 2026/.test(rows[0])
      && /Acct …4821 · 1-800-555-0101 · next payment Jan 15, 2027 \(Bills calendar\)/.test(rows[0]) && !/2100-4821/.test(rows[0]), rows[0]);
    const oth = await txt('.ut-other');
    check(L + ': the main home lists Not tied to a home apart (the phone plan), with its next payment', /Not tied to a home/i.test(oth) && /📱 Phone · Fiberline/.test(oth) && /next payment Jan 13, 2027/.test(oth) && rows.filter(r => /Phone/.test(r)).length === 1, oth);
    check(L + ': the pay link falls back to the company website', (await page.$eval('#uprobe .ut-row a', a => a.href).catch(() => '')) === 'https://brightpower.example/');
    check(L + ': ended ones stay, greyed, last of the home’s', /Old Cable/.test(rows[2]) && /ended/.test(rows[2]) && (await page.$$eval('#uprobe .hm-utilities > .ut-row', ns => +getComputedStyle(ns[ns.length - 1]).opacity).catch(() => 1)) < 1, rows[2]);
    check(L + ': no sideways scroll (utilities)', await noScroll());
    // Delete asks first
    await click('.ut-del'); await wait(80);
    check(L + ': Delete asks first, then sends', (await page.evaluate(() => window.__posts.length)) === 0 && !!(await page.$('#uprobe .ut-del-go')));
    await click('.ut-del-go'); await wait(150);
    check(L + ': …the delete, and it says so', (await last()).action === 'home_utility_delete' && (await last()).id === 'U1' && /Deleted Electric\. Its payment days came off Bills\./.test(await page.$eval('#uprobe', n => n.innerText)), JSON.stringify(await last()));

    // Lake House: the flag on its Overview opens Utilities; add internet from Fiberline (used at Elm Court) — same account and a move
    await page.$$eval('#uprobe .hm-open', ns => ns[1] && ns[1].click()).catch(() => {});
    await wait(150);
    if (!(await page.$('#uprobe .hm-util-flag'))) { await page.$$eval('#uprobe button', ns => { const b = ns.filter(n => /Homes|All homes|← /.test(n.innerText))[0]; b && b.click(); }); await wait(100); await page.$$eval('#uprobe .hm-open', ns => ns[1] && ns[1].click()); await wait(150); }
    const fl = await txt('.hm-util-flag');
    check(L + ': the gap shows on the Overview', /Lake House has no electric from Jun 1\. Add it →/.test(fl), fl);
    await click('.hm-util-flag'); await wait(150);
    check(L + ': …and opens the Utilities tab with the flag', /Lake House has no electric from Jun 1/.test(await txt('.hm-utilities')) && /No utilities yet/.test(await txt('.hm-utilities')));
    await click('.ut-add'); await wait(100);
    check(L + ': the form starts on the home’s move-in day', (await page.$eval('#uprobe .ut-f-starts input', n => n.value).catch(() => '')) === '2027-06-01');
    await setVal('.ut-f-type select', 'Internet'); await setVal('.ut-f-companyId select', 'PC2'); await wait(80);
    check(L + ': picking a company shows its shared numbers', (await page.$eval('#uprobe .ut-f-coPhone input', n => n.value).catch(() => '')) === '1-800-555-0110' && /shared by every home/.test(await txt('.ut-co')));
    check(L + ': it’s used at Elm Court: offers the same account', /Also at Elm Court \(acct …7730\)/.test(await txt('.ut-same')), await txt('.ut-same'));
    await click('.ut-copy'); await wait(80);
    check(L + ': Same account copies the account, days, autopay and from', (await page.$eval('#uprobe .ut-f-account input', n => n.value).catch(() => '')) === '457-7730' && (await page.$eval('#uprobe .ut-f-dueDay input', n => n.value).catch(() => '')) === '13' && /Same account copied/.test(await txt('.ut-same')) && !!(await page.$('#uprobe .ut-new-acct')));
    check(L + ': the same type runs at Elm Court: offers to end it (a move)', /Moving\? Also end Internet · Fiberline at Elm Court the day before this starts/.test(await txt('.ut-endother')), await txt('.ut-endother'));
    await page.$eval('#uprobe .ut-endother input', n => n.click()).catch(() => {}); await wait(50);
    await click('.ut-save'); await wait(200);
    const sv = await last();
    check(L + ': Save sends the row, the company with its numbers, and the move (ends May 31)', sv.action === 'home_utility_save' && sv.home === 'H2' && sv.type === 'Internet' && sv.companyId === 'PC2' && sv.account === '457-7730' && sv.dueDay === '13' && sv.autopay === true
      && sv.company && sv.company.name === 'Fiberline' && sv.company.phone === '1-800-555-0110' && sv.endOther && sv.endOther.id === 'U2' && sv.endOther.date === '2027-05-31', JSON.stringify(sv));
    check(L + ': the save says what happened', /Added Internet · Fiberline at Lake House\. Payment on Bills on the 13th/.test(await page.$eval('#uprobe', n => n.innerText)));
    // a brand-new company
    await click('.ut-add'); await wait(80);
    await setVal('.ut-f-type select', 'Water'); await setVal('.ut-f-companyId select', '__new'); await wait(60);
    check(L + ': a new company needs a name before Save', await page.$eval('#uprobe .ut-save', n => n.disabled).catch(() => false));
    await setVal('.ut-f-coName input', 'Lakeside Water'); await setVal('.ut-f-coPhone input', '1-800-555-0123'); await setVal('.ut-f-coContacts textarea', 'Emergencies: 1-800-555-0124'); await setVal('.ut-f-coWebsite input', 'lakesidewater.example');
    await setVal('.ut-f-cadence select', 'Quarterly'); await wait(50);
    check(L + ': quarterly asks for the first bill month', !!(await page.$('#uprobe .ut-f-firstBill input')));
    await setVal('.ut-f-firstBill input', '2027-08'); await setVal('.ut-f-dueDay input', '20');
    await click('.ut-save'); await wait(200);
    const nw = await last();
    check(L + ': a new company goes with its numbers as lines', nw.companyId === '' && nw.company && nw.company.id === '' && nw.company.name === 'Lakeside Water' && JSON.stringify(nw.company.contacts) === '[{"label":"Emergencies","value":"1-800-555-0124"}]' && nw.company.website === 'lakesidewater.example' && nw.cadence === 'Quarterly' && nw.firstBill === '2027-08', JSON.stringify(nw));
    await click('.ut-add'); await wait(80);
    await setVal('.ut-f-type select', 'Internet'); await setVal('.ut-f-companyId select', 'PC2'); await wait(50);
    await page.$eval('#uprobe .ut-nohome input', n => n.click()).catch(() => {}); await wait(50);
    check(L + ': Not tied to a home hides the move offer', !(await page.$('#uprobe .ut-endother')));
    await click('.ut-save'); await wait(200);
    const nh = await last();
    check(L + ': Not tied to a home sends no home', nh.action === 'home_utility_save' && nh.home === '' && nh.noHome === true && !nh.endOther, JSON.stringify(nh));
    check(L + ': no sideways scroll (form)', await noScroll());

    // the card form
    await page.evaluate(() => { document.querySelectorAll('#cprobe').forEach(n => n.remove()); const host = document.createElement('div'); host.id = 'cprobe'; document.body.prepend(host);
      window.__saved = null; ReactDOM.createRoot(host).render(React.createElement(CardModal, { mode: 'edit', card: { id: 'CC1', cardName: 'Gold Card', dueDay: 30, payDay: null, autopay: 'Yes', active: 'Yes' }, onSave: f => { window.__saved = f; }, onClose: () => {}, busy: false })); });
    await wait(150);
    check(L + ': the card form has a payment day and autopay (Yes shown)', !!(await page.$('#cprobe input[placeholder], #cprobe input')) && /Payment Day \(blank = due day\)/.test(await page.$eval('#cprobe', n => n.innerText)) && (await page.$eval('#cprobe .cc-autopay select', n => n.value).catch(() => '')) === 'Yes');
    check(L + ': no page errors', !errs.length, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
