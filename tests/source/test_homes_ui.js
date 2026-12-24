// Household › Homes (HomesView, #271 part 1) in the full dashboard at phone and desktop width, on invented
// data: the Cheat sheet | Homes switch; the first home from what VERA knows; the list (main first, past folded);
// a profile's Overview, Trash (found Tasks to link, the pickup days, the holiday rule, the linked Tasks and the
// lease), Contracts and People linked from their tabs; Make this the main residence; what Victoria sees; no
// sideways scroll. All invented.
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
check('lite carries HomesView and the guide word for word, with Homes beside its cheat sheet', blk(APP, '// ---- HomesView (Household › Homes, #271) — SHARED VERBATIM', '// ---- /HomesView ----').length > 5000 && blk(APP, '// ---- HomesView (Household › Homes, #271) — SHARED VERBATIM', '// ---- /HomesView ----') === blk(LITE, '// ---- HomesView (Household › Homes, #271) — SHARED VERBATIM', '// ---- /HomesView ----')
  && blk(APP, '// ---- HfNav (Home Front groups)', '// ---- /HfNav ----') === blk(LITE, '// ---- HfNav (Home Front groups)', '// ---- /HfNav ----') && /<HouseholdHomesLite apiUrl=\{apiUrl\} apiToken=\{apiToken\} \/>/.test(LITE) && /v === 'homes' \? <HomesView/.test(LITE));
check('Household shows the cheat sheet and Homes beside it', /React\.createElement\(HouseholdHomes,\{apiUrl:apiUrl,apiToken:apiToken,onPick:setSub,onOpenTab:onOpenTab\}\)/.test(APP) && /\[\['sheet','📋 Cheat sheet'\],\['homes','🏠 Homes'\]\]/.test(APP));

const EMPTY = { ok: true, today: '2026-12-10', homes: [], contracts: [], book: [], holidays: ['New Year’s Day', 'Labor Day', 'Christmas'],
  suggest: { address: '12 Elm Ct, Springfield, VA', lease: { id: 'C1', name: 'Apartment lease', start: '2026-04-01', end: '2027-03-31', counterparty: 'Pat Lee' },
    streams: [{ stream: 'Trash', days: 'Mon, Thu' }, { stream: 'Recycling', days: 'Wed' }], rule: 'skip', holidays: ['Labor Day', 'Christmas'] } };
const TRASH = { streams: [{ stream: 'Trash', days: [1, 4] }, { stream: 'Recycling', days: [3] }], binsOut: '8 PM', rule: 'skip', holidays: ['Labor Day', 'Christmas'], skipAway: false };
const MAIN = { id: 'H1', name: 'Elm Court', nickname: 'The Mews', kind: 'main', how: 'Renting', address: '12 Elm Ct, Springfield, VA', since: '2026-04-01', until: '', victoria: true, weather: false,
  people: [{ personId: 'P1', name: 'Pat Lee', role: 'Landlord', phone: '555-0101', email: '' }], contracts: [{ id: 'C1', name: 'Apartment lease', counterparty: 'Pat Lee', start: '2026-04-01', end: '2027-03-31', notice: '90', home: 'H1' }],
  lease: { id: 'C1', name: 'Apartment lease', end: '2027-03-31' }, trash: TRASH,
  linked: [{ id: 'T1', task: 'Take Out Trash', due: '2026-12-13', recurring: 'Every Sunday' }], found: [{ id: 'T2', task: 'Take Out Recycling', night: 2, tag: 'x' }, { id: 'T3', task: 'Take Out Trash', night: 3, tag: 'y' }],
  upkeep: [{ id: 'U1', chore: 'Water plants', cadence: 'Weekly', busyCadence: '', busyMonths: '', months: '', landlord: false, dueBy: '', last: '2026-12-08', next: '2026-12-15', days: 2, status: 'soon', pace: 'Weekly', task: { id: 'T9', due: '2026-12-15' } },
    { id: 'U2', chore: 'Empty the dehumidifier', cadence: 'Biweekly', busyCadence: 'Weekly', busyMonths: '4-10', months: '', landlord: false, dueBy: '', last: '2026-12-03', next: '2026-12-17', days: 4, status: 'soon', pace: 'Biweekly', task: null },
    { id: 'U3', chore: 'Furnace check', cadence: 'Seasonal', busyCadence: '', busyMonths: '', months: '', landlord: true, dueBy: '2027-10-01', last: '', next: '2027-10-01', days: 292, status: 'ok', pace: 'Seasonal', task: null },
    { id: 'U4', chore: 'Clean the dryer vent', cadence: 'Quarterly', busyCadence: '', busyMonths: '', months: '', landlord: false, dueBy: '', last: '2026-09-01', next: '2026-12-01', days: -12, status: 'overdue', pace: 'Quarterly', task: null }],
  upkeepTidy: [{ kind: 'adopt', text: 'Adopt “Water Plants” from Tasks', detail: 'Becomes one of Elm Court’s jobs, every week.' }] };
const FULL = { ok: true, today: '2026-12-10', holidays: EMPTY.holidays,
  homes: [{ id: 'H2', name: 'Beach house', nickname: 'The Salty Dune', kind: 'second', how: 'Own', address: '9 Dune Way, Nags Head, NC', victoria: false, weather: true, people: [], contracts: [], lease: null,
      trash: { streams: [{ stream: 'Trash', days: [2] }], rule: 'none', holidays: [] }, linked: [], found: [] },
    MAIN, { id: 'H0', name: 'Old flat', kind: 'past', how: 'Renting', address: '3 Pine St', since: '2024-01-01', until: '2026-03-31', people: [], contracts: [], trash: { streams: [] }, linked: [], found: [] }],
  contracts: [{ id: 'C1', name: 'Apartment lease', home: 'H1' }, { id: 'C2', name: 'Renters insurance', category: 'Insurance', counterparty: 'Acme', end: '2027-04-01', home: '' }],
  book: [{ id: 'P1', name: 'Pat Lee' }, { id: 'P2', name: 'Kim Diaz' }] };

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  for (const width of [390, 1280]) {
    const L = 'full ' + width; console.log('\n' + L);
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    page.on('dialog', dl => dl.accept());
    await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof HomesView === 'function', null, { timeout: 15000 }).catch(() => {});
    const mount = async (data) => { await page.evaluate(({ data }) => {
      window.__posts = []; window.__data = data; window.__printed = [];
      window.__hh = { ok: true, sections: [{ section: 'Home Base', subsections: [{ subsection: '', rows: [{ rowNum: 2, label: 'Address', value: '12 Elm Ct', fridge: 'Address', fridgeOrder: 1 }, { rowNum: 3, label: 'Landlord', value: 'Pat Lee · 555-0101', fridge: 'Call', fridgeOrder: 1 }, { rowNum: 4, label: 'Spare key', value: 'Neighbor' }] }] }] };
      window.open = () => ({ document: { _h: '', open() {}, write(x) { this._h += x; }, close() { window.__printed.push(this._h); } }, focus() {}, print() {} });
      window.apiGet = (u, t, p) => Promise.resolve(JSON.parse(JSON.stringify(p.action === 'homes' ? window.__data : p.action === 'get_household_info' ? window.__hh : p.action === 'home_sheet' ? (p.home === 'H1' ? { ok: true, main: true, rows: [{ section: 'Home Base', label: 'Address', value: '12 Elm Ct' }] }
        : { ok: true, main: false, started: false, rows: [], template: [{ section: 'Check-in & check-out', label: 'Check-out', value: '' }, { section: 'House rules', label: 'Quiet hours', value: '' }, { section: 'Nearby Help', label: 'Poison Control', value: '1-800-222-1222' }] }) : { ok: false })));
      window.apiPost = (u, t, b) => { window.__posts.push(JSON.parse(JSON.stringify(b))); return Promise.resolve(b.action === 'home_setup' ? { ok: true, id: 'H1', linked: 3, made: 0 } : b.action === 'home_trash_link' ? { ok: true, linked: 2 } : b.action === 'home_trash_save' ? { ok: true, made: 1, ended: 0 } : { ok: true, id: 'H9' }); };
      document.querySelectorAll('#hmprobe').forEach(n => n.remove());
      const host = document.createElement('div'); host.id = 'hmprobe'; host.style.padding = '0 12px'; document.body.prepend(host);
      ReactDOM.createRoot(host).render(React.createElement(HomesView, { apiUrl: 'https://vera.test/exec', apiToken: 't' }));
    }, { data }); await wait(350); };
    const txt = s => page.$eval('#hmprobe ' + s, n => n.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');
    const click = s => page.$eval('#hmprobe ' + s, n => n.click());
    const last = () => page.evaluate(() => window.__posts.slice(-1)[0] || {});
    const noScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);

    await mount(EMPTY);
    const su = await txt('.hm-setup');
    check(L + ': no homes: set up the main residence from what VERA found (address, lease, your trash Tasks)', /Set up where you live/.test(su) && /Apartment lease/.test(su) && /Pat Lee · ends Mar 31, 2027/.test(su) && /Trash Mon, Thu · Recycling Wed · linked, not made again · holidays skipped/.test(su)
      && (await page.$eval('#hmprobe input[aria-label="Address"]', n => n.value)) === '12 Elm Ct, Springfield, VA', su);
    await page.fill('#hmprobe input[aria-label="Nickname (optional)"]', 'The Mews'); await click('.hm-setup-go'); await wait(200);
    const sp = await last();
    check(L + ': Make it the main residence sends the lease, the days as weekdays, the rule and Link', sp.action === 'home_setup' && sp.nickname === 'The Mews' && sp.leaseId === 'C1' && JSON.stringify(sp.streams) === '[{"stream":"Trash","days":[1,4]},{"stream":"Recycling","days":[3]}]' && sp.rule === 'skip' && sp.link === true, JSON.stringify(sp));

    await mount(FULL);
    const cards = await page.$$eval('#hmprobe .hm-home', ns => ns.map(n => n.innerText.split('\n')[0]));
    check(L + ': the list: main first with its nickname, then other homes; past homes folded', /The Mews · Elm Court/.test(cards[0]) && /The Salty Dune · Beach house/.test(cards[1]) && cards.length === 2 && /Past homes · 1/.test(await txt('.hm-past')), JSON.stringify(cards));
    check(L + ': kinds as pills', /Main residence/.test(await txt('.hm-main')) && /Second home/.test(await txt('.hm-home:nth-child(2)')));
    check(L + ': no sideways scroll (list)', await noScroll());
    await page.$$eval('#hmprobe .hm-open', ns => ns[0].click()); await wait(150);
    const ov = await txt('.hm-over');
    check(L + ': Overview: how it’s yours, since, the contract with notice, the landlord from People', /How it’s yours Renting/.test(ov) && /Since Apr 1, 2026/.test(ov) && /Apartment lease: ends Mar 31, 2027 · 90 days’ notice/.test(ov) && /Pat Lee \(Landlord\)/.test(ov), ov);
    await click('.hm-tab-trash'); await wait(120);
    check(L + ': Trash: the Tasks found by hand, to link', /Found 2 trash Tasks you made earlier/.test(await txt('.hm-found')) && /Take Out Recycling \(Tue\)/.test(await txt('.hm-found')));
    await click('.hm-trash-link'); await wait(150);
    check(L + ': Link them sends the home', JSON.stringify(await last()) === '{"action":"home_trash_link","home":"H1"}' && /Linked 2 Tasks to Elm Court/.test(await txt('.hm-msg')));
    const tr = await txt('.hm-trash');
    check(L + ': the schedule: each stream’s days, the holiday rule (Skipped) and its holidays', /Trash Mon & Thu/.test(tr) && /Recycling Wed/.test(tr) && /Yard waste no pickup/.test(tr) && /no pickup that day, no makeup day/.test(tr)
      && (await page.$eval('#hmprobe .hm-rule-skip', n => n.getAttribute('aria-pressed'))) === 'true' && JSON.stringify(await page.$$eval('#hmprobe .hm-hol[aria-pressed="true"]', ns => ns.map(n => n.innerText))) === '["Labor Day","Christmas"]', tr);
    check(L + ': nothing changed → Save is off', await page.$eval('#hmprobe .hm-trash-save', n => n.disabled));
    await click('.hm-day-Yardwaste-5'); await click('.hm-rule-shift'); await click('.hm-trash-save'); await wait(150);
    const ts = await last();
    check(L + ': adding yard waste on Friday and “a day later” saves the schedule', ts.action === 'home_trash_save' && ts.home === 'H1' && JSON.stringify(ts.streams[2]) === '{"stream":"Yard waste","days":[5]}' && ts.rule === 'shift' && JSON.stringify(ts.holidays) === '["Labor Day","Christmas"]' && /Saved: 1 Task made/.test(await txt('.hm-msg')), JSON.stringify(ts));
    const lk = await txt('.hm-linked');
    check(L + ': Linked Tasks: each one, and they run until the lease ends; renewal and lease end explained', /Take Out Trash Every Sunday · next due Dec 13, 2026/.test(lk) && /Runs until Mar 31, 2027 · the end of the Apartment lease/.test(lk) && /renewed, month to month, or moving\?/.test(lk), lk);
    check(L + ': no sideways scroll (trash)', await noScroll());
    await click('.hm-tab-contracts'); await wait(100); await click('.hm-link-open'); await wait(100);
    check(L + ': Contracts: the linked lease, and the ones not linked yet to pick', /Apartment lease Pat Lee · Apr 1, 2026 → Mar 31, 2027 · 90 days’ notice/.test(await txt('.hm-contracts')) && /Renters insurance Insurance · Acme · to Apr 1, 2027/.test(await txt('.hm-contracts')));
    await click('.hm-contracts .hm-link'); await wait(120);
    check(L + ': Link sends the contract and the home', JSON.stringify(await last()) === '{"action":"home_contract","id":"C2","home":"H1"}');
    await click('.hm-tab-people'); await wait(100); await click('.hm-person-open'); await wait(100);
    check(L + ': People: the linked landlord; the picker offers only people not linked yet', /Pat Lee · Landlord 555-0101/.test(await txt('.hm-people')) && JSON.stringify(await page.$$eval('#hmprobe select[aria-label="Person"] option', ns => ns.map(n => n.innerText))) === '["Pick from People…","Kim Diaz"]');
    await page.selectOption('#hmprobe select[aria-label="Person"]', 'P2'); await page.$$eval('#hmprobe .hm-role', ns => ns.find(n => n.innerText === 'Caretaker').click()); await click('.hm-person-save'); await wait(120);
    check(L + ': Link sends the person and role', JSON.stringify(await last()) === '{"action":"home_person","home":"H1","personId":"P2","role":"Caretaker"}');
    // #274: the home's upkeep jobs
    await click('.hm-tab-upkeep'); await wait(120);
    const up = await txt('.hm-upkeep');
    check(L + ': 🔧 Upkeep: each job, its pace, last done, its Task; the other pace in words', /4 jobs/.test(up) && /Water plants every week · last done Dec 8, 2026/.test(up) && /🔁 Task “Water plants” · due Dec 15, 2026/.test(up)
      && /Empty the dehumidifier every 2 weeks, every week Apr–Oct · last done Dec 3, 2026/.test(up) && /Clean the dryer vent/.test(up), up);
    check(L + ': …the landlord’s job, with the landlord from People; overdue in its own colour', /📞 Furnace check/.test(up) && /The landlord’s job: VERA reminds you to ask Pat Lee · 555-0101/.test(up) && /🔁 Task “Ask the landlord: Furnace check”/.test(up)
      && (await page.$eval('#hmprobe .hm-up-overdue .hm-up-when', n => n.innerText)) === 'overdue' && (await page.$eval('#hmprobe .hm-up-soon .hm-up-when', n => n.innerText)) === 'in 2 d');
    check(L + ': the one-time tidy is offered, nothing done until Do it', /Tidy your upkeep \(one time\)/.test(await txt('.hm-up-tidy')) && /Adopt “Water Plants” from Tasks/.test(await txt('.hm-up-tidy')));
    await click('.hm-up-tidy-go'); await wait(150);
    check(L + ': Do it sends the home', JSON.stringify(await last()) === '{"action":"home_upkeep_tidy","home":"H1"}');
    await page.$$eval('#hmprobe .hm-up-done', ns => ns[0].click()); await wait(150);
    check(L + ': ✓ Done sends the job', JSON.stringify(await last()) === '{"action":"home_upkeep_done","id":"U1"}' && /Done: Water plants\. The next one is set\. Its Task is ticked\./.test(await txt('.hm-msg')));
    await page.$$eval('#hmprobe .hm-up-edit', ns => ns[0].click()); await wait(80);
    await page.selectOption('#hmprobe .hm-up-busy', 'Weekly'); await wait(40);
    check(L + ': a different pace starts in Apr–Oct', (await page.$eval('#hmprobe .hm-up-busym-from', n => n.value)) === '4' && (await page.$eval('#hmprobe .hm-up-busym-to', n => n.value)) === '10');
    await click('.hm-up-save'); await wait(150);
    const ue = await last();
    check(L + ': Edit → Save sends the job with its other pace', ue.action === 'home_upkeep_save' && ue.id === 'U1' && ue.home === 'H1' && ue.cadence === 'Weekly' && ue.busyCadence === 'Weekly' && ue.busyMonths === '4-10' && ue.lastDone === '2026-12-08', JSON.stringify(ue));
    await click('.hm-up-add'); await wait(80);
    await page.fill('#hmprobe .hm-up-name', 'Descale the kettle'); await page.selectOption('#hmprobe .hm-up-cad', 'Monthly');
    await page.selectOption('#hmprobe .hm-up-months-from', '11'); await wait(30); await page.selectOption('#hmprobe .hm-up-months-to', '3'); await click('.hm-up-landlord'); await click('.hm-up-save'); await wait(150);
    const ua = await last();
    check(L + ': ＋ Add a job: only in Nov–Mar, the landlord’s job', ua.action === 'home_upkeep_save' && ua.id === '' && ua.chore === 'Descale the kettle' && ua.cadence === 'Monthly' && ua.months === '11-3' && ua.landlord === true && ua.busyCadence === '', JSON.stringify(ua));
    check(L + ': a rented home offers the renting list', /Add the renting list/.test(await txt('.hm-up-starter')) && (await click('.hm-up-starter'), await wait(150), JSON.stringify(await last()) === '{"action":"home_upkeep_starter","home":"H1"}'));
    check(L + ': no sideways scroll (upkeep)', await noScroll());
    await click('.hm-back'); await wait(100); await page.$$eval('#hmprobe .hm-open', ns => ns[1].click()); await wait(120);
    check(L + ': a second home’s trash is kept for reference', (await click('.hm-tab-trash'), await wait(100), /kept for reference/.test(await txt('.hm-trash'))) && (await page.$('#hmprobe .hm-linked')) === null);
    await click('.hm-tab-sheet'); await wait(150);
    const sh = await txt('.hm-sheet');
    check(L + ': another home’s cheat sheet starts from its template; empty lines say they print as blank space', /Started from the second home template/.test(sh) && /Check-in & check-out/.test(sh) && /House rules/.test(sh) && (await page.$eval('#hmprobe input[aria-label="Check-out"]', n => n.placeholder)) === 'Not filled in · prints as blank space', sh);
    await page.fill('#hmprobe input[aria-label="Check-out"]', '11 AM'); await page.$$eval('#hmprobe .hm-sheet-add', ns => ns[1].click()); await wait(60); await click('.hm-sheet-save'); await wait(150);
    const ss = await page.evaluate(() => window.__posts.filter(p => p.action === 'home_sheet_save').slice(-1)[0] || {});
    check(L + ': Save sends the whole sheet, the new line in its section', ss.home === 'H2' && ss.rows.length === 4 && ss.rows[0].value === '11 AM' && ss.rows[2].section === 'House rules' && ss.rows[2].label === 'New line', JSON.stringify(ss.rows));
    check(L + ': its own fridge sheet and full copy', !!(await page.$('#hmprobe .hm-sheet-fridge')) && !!(await page.$('#hmprobe .hm-sheet-full')));
    await click('.hm-tab-over'); await wait(80);
    await page.fill('#hmprobe .hm-move input[aria-label="Move date"]', '2027-06-01'); await click('.hm-move-go'); await wait(150);
    check(L + ': Plan the move sends the home and the date', JSON.stringify(await last()) === '{"action":"home_move_project","home":"H2","date":"2027-06-01"}');
    await click('.hm-make-main'); await wait(900);
    const asked = await page.evaluate(() => window.__posts.filter(x => x.action === 'home_make_main'));
    check(L + ': Make this the main residence asks first, with the card (a preview, nothing saved)', /Make it main/.test(await txt('.hm-make-main-confirm')) && asked.length >= 1 && asked.every(x => x.preview), JSON.stringify(asked));
    await click('.hm-make-main-go'); await wait(200);
    check(L + ': …then Make it main sends the home', JSON.stringify(await last()) === '{"action":"home_make_main","id":"H2"}' && /Beach house is now the main residence/.test(await txt('.hm-msg')));
    await click('.hm-back'); await wait(80); await page.$$eval('#hmprobe .hm-open', ns => ns[0].click()); await wait(100); await click('.hm-tab-sheet'); await wait(150);
    await click('.hm-sheet-fridge'); await wait(150);
    const fromHomes = await page.evaluate(() => window.__printed.slice(-1)[0] || '');
    const fromHousehold = await page.evaluate(() => { const hm = window.__data.homes.find(h => h.kind === 'main'); return hhFridgeHtml_(hhFridgeModel_(window.__hh, hm.nbCheat, hm.nickname), hmToday2_()); });
    check(L + ': the main residence’s 🧲 Fridge sheet is the very page Household prints (same lines, same boxes)', !!fromHomes && fromHomes === fromHousehold && /Pat Lee/.test(fromHomes) && !/Neighbor/.test(fromHomes), fromHomes.length + ' vs ' + fromHousehold.length);
    check(L + ': the main residence’s sheet is the Household cheat sheet’s home part, shown not edited here', /This is the home part of your Household cheat sheet/.test(await txt('.hm-sheet')) && /Address 12 Elm Ct/.test(await txt('.hm-sheet')) && !(await page.$('#hmprobe .hm-sheet-save')));
    await click('.hm-back'); await wait(80); await click('.hm-add'); await wait(80);
    await page.fill('#hmprobe .hm-form input[aria-label="Name"]', 'Oak Street'); await click('.hm-kp-rental'); await click('.hm-vic'); await click('.hm-save'); await wait(150);
    check(L + ': Add a home: name, kind, Victoria sees it', (o => o.action === 'home_save' && o.name === 'Oak Street' && o.kind === 'rental' && o.victoria === 'true')(await last()), JSON.stringify(await last()));
    await mount(Object.assign({}, FULL, { viewer: 'victoria', homes: [MAIN], book: [], contracts: [] }));
    await page.$$eval('#hmprobe .hm-open', ns => ns[0].click()); await wait(120);
    check(L + ': Victoria: the upkeep jobs and ✓ Done, but no editing, adding or tidy', (await click('.hm-tab-upkeep'), await wait(100), !!(await page.$('#hmprobe .hm-up-done'))) && !(await page.$('#hmprobe .hm-up-edit')) && !(await page.$('#hmprobe .hm-up-add')) && !(await page.$('#hmprobe .hm-up-tidy')));
    check(L + ': Victoria: no Add, no Settings, no linking; she still sees the schedule', (await page.$('#hmprobe .hm-tab-set')) === null && (await click('.hm-tab-trash'), await wait(80), (await page.$('#hmprobe .hm-trash-save')) === null && (await page.$('#hmprobe .hm-found')) === null) && /Trash Mon & Thu/.test(await txt('.hm-trash')));
    // #274: in Home Front › Chores, a home's job sits with the upkeep, with its home and pace, edited on the home's tab
    const hfc = await page.evaluate(() => { document.querySelectorAll('#hmprobe').forEach(n => n.remove()); const host = document.createElement('div'); host.id = 'hmprobe'; document.body.prepend(host);
      const chores = [{ ID: 'c1', Chore: 'Vacuum', Cadence: 'Weekly' }, { ID: 'c2', Chore: 'Water plants', Cadence: 'Weekly', Home: 'H1', homeName: 'The Mews', upkeep: { pace: 'Weekly', status: 'soon', next: '2026-12-15', last: '2026-12-08', days: 2 } },
        { ID: 'c3', Chore: 'Clean the gutters', Cadence: 'Seasonal', upkeep: { status: 'ok', next: '2027-11-30', last: '', days: 300 } }];
      ReactDOM.createRoot(host).render(React.createElement(HfUpkeep, { apiUrl: 'https://vera.test/exec', apiToken: 't', chores: chores, today: '2026-12-13' }));
      return { routine: hfRoutineChores_(chores).map(c => c.ID) }; });
    await wait(150);
    const hfu = await txt('.hf-upkeep-list');
    check(L + ': Chores: a home’s job is upkeep (not a weekly checkbox), with its home and pace; edited in Household › Homes', JSON.stringify(hfc.routine) === '["c1"]' && /Water plants/.test(hfu) && /🏠 The Mews · Every week · due Dec 15/.test(hfu) && /Edit in Household › Homes/.test(hfu)
      && (await page.$$eval('#hmprobe .hf-upkeep-edit', ns => ns.length)) === 1, hfu);
    // the guide: which home
    await page.evaluate(({ data }) => { document.querySelectorAll('#hmprobe').forEach(n => n.remove()); window.__data = data;
      window.apiGet = (u, t, p) => { window.__gets = (window.__gets || []).concat([p]); return Promise.resolve(JSON.parse(JSON.stringify(p.action === 'homes' ? data : p.action === 'home_sheet' ? { ok: true, rows: [{ section: 'House rules', label: 'Quiet hours', value: '10 PM' }] } : { ok: true, sections: [{ section: 'Internet', subsections: [{ subsection: '', rows: [{ label: 'Wi-Fi', value: 'Elm' }] }] }] }))); };
      const host = document.createElement('div'); host.id = 'hmprobe'; document.body.prepend(host); ReactDOM.createRoot(host).render(React.createElement(HfGuide, { apiUrl: 'https://vera.test/exec', apiToken: 't' })); }, { data: FULL });
    await wait(300);
    check(L + ': the guide offers where you live and the other homes', JSON.stringify(await page.$$eval('#hmprobe .hf-guide-home', ns => ns.map(n => n.innerText))) === '["Where you live","The Salty Dune"]');
    await page.$$eval('#hmprobe .hf-guide-home', ns => ns[1].click()); await wait(250);
    check(L + ': picking the beach house builds the guide from its own sheet', (await page.evaluate(() => window.__gets)).some(p => p.action === 'home_sheet' && p.home === 'H2') && /1 sections to choose from/.test(await page.$eval('#hmprobe', n => n.innerText)));
    check(L + ': buttons are big enough to tap', await page.$$eval('#hmprobe button', ns => ns.every(n => n.getBoundingClientRect().height >= 36)));
    check(L + ': no page errors', errs.length === 0, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
