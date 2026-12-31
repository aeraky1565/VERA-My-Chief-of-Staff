// People › Important Dates › 📞 Reach out (ReachOutCard, full dashboard only) at phone and desktop width, on invented
// data: the occasions with their next day and people; Edit an occasion (pick from People, Call/Text, add, remove,
// Save sends the list and says what happens); Add an occasion (name and date needed); personal dates listed; the
// date form's Reach out pick; no sideways scroll.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_PAGES_ROOT || process.env.VERA_ROOT || REPO;
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const wait = ms => new Promise(r => setTimeout(r, ms));
const APP = fs.readFileSync(path.join(ROOT, 'docs/app.js'), 'utf8'), LITE = fs.readFileSync(path.join(ROOT, 'docs/dashboard-lite.html'), 'utf8');
console.log('\nwhere it lives');
check('full only: the card in Important Dates; lite has none', /function ReachOutCard\(props\)/.test(APP) && !/ReachOutCard/.test(LITE));

const P = (id, name, phone) => ({ id, name, phone });
const DATA = { ok: true, today: '2026-12-31', people: [P('P1', 'Mona Example', '+20 1'), P('P2', 'Samir Example', '+20 2'), P('P3', 'Lina Sample', '+20 3')],
  occasions: [
    { key: 'new_year', name: 'New Year’s', icon: '🎆', rule: '01-01', custom: false, next: '2027-01-01', nextNice: 'Fri Jan 1', people: [{ personId: 'P1', name: 'Mona Example', how: 'Call', phone: '+20 1' }, { personId: 'P3', name: 'Lina Sample', how: 'Text', phone: '+20 3' }] },
    { key: 'easter', name: 'Easter', icon: '🐣', rule: 'easter +0d', custom: false, next: '2027-03-28', nextNice: 'Sun Mar 28', people: [] }],
  dates: [{ id: 'D1', label: 'Samir’s Birthday', person: 'Samir Example', how: 'Call', next: '2027-01-27' }] };

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  for (const width of [390, 1280]) {
    const L = 'full ' + width; console.log('\n' + L);
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof ImportantDatesView === 'function', null, { timeout: 15000 }).catch(() => {});
    await page.evaluate(({ data }) => {
      window.__posts = []; window.__data = data;
      window.apiGet = (u, t, p) => Promise.resolve(JSON.parse(JSON.stringify(p.action === 'reach_out' ? window.__data : { ok: true })));
      window.apiPost = (u, t, b) => { window.__posts.push(JSON.parse(JSON.stringify(b))); return Promise.resolve({ ok: true, message: 'Saved New Year’s: 2 people. VERA adds a Google Task on Fri Jan 1.' }); };
      const host = document.createElement('div'); host.id = 'rprobe'; host.style.padding = '0 12px'; document.body.prepend(host);
      ReactDOM.createRoot(host).render(React.createElement(React.Fragment, null, React.createElement(ReachOutCard, { apiUrl: 'x', apiToken: 't' }), React.createElement(ImportantDatesView, { apiUrl: 'x', apiToken: 't', dates: [], loading: false, busy: false, onAdd() {}, onDelete() {}, onUpdate() {}, onPreviewCalendar() {}, onImportCalendar() {}, calPreviews: [], calPreviewLoading: false })));
    }, { data: DATA });
    await wait(400);
    const txt = s => page.$eval('#rprobe ' + s, n => n.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');
    const click = s => page.$eval('#rprobe ' + s, n => n.click()).catch(e => errs.push('click ' + s));
    const last = () => page.evaluate(() => window.__posts.slice(-1)[0] || {});
    const setVal = (sel, v, i) => page.$$eval('#rprobe ' + sel, (ns, a) => { const n = ns[a.i || 0]; if (!n) return; const proto = n.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(n, a.v); n.dispatchEvent(new Event(n.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); }, { v, i }).catch(() => errs.push('set ' + sel));
    const occ = await page.$$eval('#rprobe .ro-occ', ns => ns.map(n => n.innerText.replace(/\s+/g, ' ').trim()));
    check(L + ': each occasion with its next day and people (call, then text)', /🎆 New Year’s Fri Jan 1 · Mona Example \(call\) · Lina Sample \(text\)/.test(occ[0] || '') && /🐣 Easter Sun Mar 28 · No one yet/.test(occ[1] || ''), J(occ));
    check(L + ': personal dates picked are listed', /Personal dates: Samir’s Birthday \(call\)/.test(await txt('.ro-dates')));
    await page.$$eval('#rprobe .ro-edit-btn', ns => ns[0].click()); await wait(100);
    check(L + ': Edit shows each person with Call/Text', (await page.$$eval('#rprobe .ro-person', ns => ns.length)) === 2);
    await click('.ro-addp'); await wait(60);
    await setVal('.ro-person select[aria-label="Person"]', 'P2', 2); await setVal('.ro-person select[aria-label="How"]', 'Text', 2); await wait(50);
    await page.$$eval('#rprobe .ro-person button', ns => ns[0].click()); await wait(50);
    await click('.ro-save'); await wait(200);
    const sv = await last();
    check(L + ': Save sends the occasion with its people (one removed, one added)', sv.action === 'reach_out_save' && sv.occasion === 'new_year' && JSON.stringify(sv.people) === JSON.stringify([{ personId: 'P3', name: 'Lina Sample', how: 'Text' }, { personId: 'P2', name: 'Samir Example', how: 'Text' }]), JSON.stringify(sv));
    check(L + ': …and says what happens', /Saved New Year’s: 2 people\. VERA adds a Google Task on Fri Jan 1\./.test(await txt('.ro-msg')));
    await click('.ro-add-occ'); await wait(80);
    check(L + ': a new occasion needs a name and a date', await page.$eval('#rprobe .ro-save', n => n.disabled).catch(() => false));
    await setVal('input[aria-label="Occasion name"]', 'Coptic Christmas'); await setVal('input[aria-label="Occasion date"]', '01-07'); await setVal('.ro-person select[aria-label="Person"]', 'P1'); await wait(60);
    await click('.ro-save'); await wait(200);
    const cu = await last();
    check(L + ': Add an occasion sends its name, date and people', cu.occasion === 'custom' && cu.name === 'Coptic Christmas' && cu.rule === '01-07' && cu.people.length === 1 && cu.people[0].personId === 'P1', JSON.stringify(cu));
    check(L + ': no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
    await page.$$eval('#rprobe button', ns => { const b = ns.find(x => /Add Date/.test(x.innerText)); b && b.click(); }); await wait(150);
    const opts = await page.$$eval('select[aria-label="Reach out"] option', ns => ns.map(n => n.textContent)).catch(() => []);
    check(L + ': the date form has the Reach out pick: None, Call, Text', opts.length === 3 && /None/.test(opts[0]) && /📞 Call/.test(opts[1]) && /💬 Text/.test(opts[2]), JSON.stringify(opts));
    check(L + ': no page errors', !errs.length, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
function J(x) { return JSON.stringify(x); }
