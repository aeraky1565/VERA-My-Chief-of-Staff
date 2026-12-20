// A trip's Money (#289): TripMoney.js, its routes, the trip summary counting spends, Share on the
// trip card, and the TripMoney block shared by both dashboards. Pins:
//  - a line's spent = what it had (itinerary bookings or an amount typed before) + its spends;
//  - a spend is checked; one in the trip's currency is converted at that day's rate (kept once fetched);
//  - settle-up: by household (one transfer; never between Ahmed and Victoria), or Everyone (per person);
//    By household / Per person / Just us splits; a payback marked paid settles it;
//  - Victoria adds spends and removes her own; lines, people, who-paid-a-booking and Mark paid are Ahmed's;
//  - a receipt is read (amount, place, currency, date) and nothing is saved;
//  - every save says what happened; the screens (full and lite).
// Every name, place and amount is invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const TM = read('TripMoney.js'), WEB = read('WebApp.js'), APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const blockOf = (src, a, b) => { const i = src.indexOf(a), j = src.indexOf(b); return i === -1 || j === -1 ? '' : src.slice(i, j); };
const KEY = '2027-01-08|Harbor Town';
function sheet(headers, rows) {
  const r = [headers.slice()].concat((rows || []).map(x => x.slice()));
  return { rows: r, getLastRow: () => r.length, getLastColumn: () => r[0].length, appendRow: x => r.push(x.slice()), deleteRow: n => r.splice(n - 1, 1), getDataRange: () => ({ getValues: () => r.map(x => x.slice()) }),
    getRange: (a, c, nr, nc) => ({ getValues: () => Array.from({ length: nr || 1 }, (_, i) => Array.from({ length: nc || 1 }, (_, j) => (r[a - 1 + i] || [])[c - 1 + j] ?? '')),
      setValues: v => v.forEach((row, i) => row.forEach((x, j) => { r[a - 1 + i][c - 1 + j] = x; })) }) };
}
function world(o) {
  o = o || {};
  const budget = sheet(['ID', 'Trip Key', 'Category', 'Label', 'Budgeted', 'Actual', 'Notes', 'Trip ID'], [
    ['B1', KEY, 'flights', 'Flights', 520, 506, 'VERA: from 2 bookings', ''], ['B2', KEY, 'lodging', 'Lodging · Cottage', 1000, 980, '', ''],
    ['B3', KEY, 'food', 'Food', 480, '', '', ''], ['B4', '2027-05-01|Elsewhere', 'food', 'Food', 300, 50, '', '']]);
  const sheets = { 'Trip Budget': budget };
  const FD = o.fixedClock ? class extends Date { static now() { return 1797840000000; } } : Date;
  const c = { String, Number, Math, JSON, Date: FD, Object, Array, RegExp, isFinite, Logger: { log() {} }, TABS: { TRIP_BUDGET: 'Trip Budget' }, TRIP_ACTUALS_NOTE_: 'VERA: from ',
    Session: { getScriptTimeZone: () => 'UTC' }, Utilities: { formatDate: () => '2027-01-09' },
    getSpreadsheet: () => ({ getSheetByName: n => sheets[n] || null }), ensureSheet: (ss, n, h) => sheets[n] || (sheets[n] = sheet(h)), tiSchema_: sh => sh, tiLocked_: fn => fn(),
    store: {}, fetches: [], veraStoreGet_: k => c.store[k] || '', veraStoreSet_: (k, v) => { c.store[k] = v; },
    UrlFetchApp: { fetch: u => { c.fetches.push(u); const ok = /from=EUR/.test(u); return { getResponseCode: () => ok ? 200 : 404, getContentText: () => J({ rates: { USD: 1.08 } }) }; } },
    tripActualsOnView_: () => {}, webGetTripMeta_: () => ({ tripBudget: 2400 }), sheets };
  if (o.who) c._veraWho_ = o.who;
  vm.createContext(c); vm.runInContext(TM, c);
  return c;
}
const V = { name: 'Victoria', owner: false };
const MOMDAD = [{ name: 'Ahmed', household: 'Us' }, { name: 'Victoria', household: 'Us' }, { name: 'Mom', household: 'Mom & Dad' }, { name: 'Dad', household: 'Mom & Dad' }];

console.log('\nthe pure parts');
{
  const c = world();
  check('people: Ahmed and Victoria are always Us; names unique', J(c.tmPeople_([{ name: 'Victoria', household: 'Other' }, { name: 'Mom', household: 'Mom & Dad' }, { name: 'mom', household: 'x' }])) === J([{ name: 'Ahmed', household: 'Us' }, { name: 'Victoria', household: 'Us' }, { name: 'Mom', household: 'Mom & Dad' }]));
  const people = c.tmPeople_(MOMDAD);
  const s = c.tmSettle_([{ amount: 184, paidBy: 'Dad', split: 'household' }, { amount: 980, paidBy: 'Dad', split: 'household' }, { amount: 506, paidBy: 'Ahmed', split: 'household' }, { amount: 110, paidBy: 'Ahmed', split: 'us' }], people, []);
  check('by household: shares halve; Just us stays with the payer’s household', J(s.households) === J([{ name: 'Us', paid: 616, share: 945, balance: -329 }, { name: 'Mom & Dad', paid: 1164, share: 835, balance: 329 }]), J(s.households));
  check('…one transfer, Us → Mom & Dad', J(s.transfers) === J([{ from: 'Us', to: 'Mom & Dad', amount: 329 }]));
  check('Everyone: each person’s paid, share and balance (a household’s share split between its people)', J(s.persons.map(p => [p.name, p.paid, p.share, p.balance])) === J([['Ahmed', 616, 472.5, 143.5], ['Victoria', 0, 472.5, -472.5], ['Mom', 0, 417.5, -417.5], ['Dad', 1164, 417.5, 746.5]]), J(s.persons));
  const five = c.tmPeople_(MOMDAD.concat([{ name: 'Sam', household: 'Us' }]));
  check('per person: each of five takes a fifth (Us has three)', J(c.tmSettle_([{ amount: 100, paidBy: 'Mom', split: 'person' }], five, []).households) === J([{ name: 'Us', paid: 0, share: 60, balance: -60 }, { name: 'Mom & Dad', paid: 100, share: 40, balance: 60 }]));
  check('a payback marked paid settles it', c.tmSettle_([{ amount: 184, paidBy: 'Dad', split: 'household' }], people, [{ from: 'Us', to: 'Mom & Dad', amount: 92 }]).transfers.length === 0);
  check('just the two of you: never an IOU', c.tmSettle_([{ amount: 300, paidBy: 'Ahmed' }, { amount: 20, paidBy: 'Victoria' }], c.tmPeople_([]), []).transfers.length === 0);
  const ctx = { today: '2027-01-09', who: 'Ahmed', people, defaultSplit: 'household', lineIds: ['B1', 'B3'], rate: 1.08 };
  const bad = [[{ amount: 5 }, 'Say what'], [{ what: 'x' }, 'Give the amount'], [{ what: '=x', amount: 5 }, 'can’t start'], [{ what: 'x', amount: 5, paidBy: 'Stranger' }, 'Pick who paid']];
  check('a spend is checked, in plain words', bad.every(([s, m]) => String(c.tmCleanSpend_(s, ctx).error || '').indexOf(m) !== -1));
  const eur = c.tmCleanSpend_({ what: 'Dinner', amount: '58.40', currency: 'EUR', lineId: 'B3' }, ctx).spend;
  check('in the trip’s currency: converted at the day’s rate, which is kept', eur.amount === 63.07 && eur.local === 58.4 && eur.currency === 'EUR' && eur.rate === 1.08 && eur.lineId === 'B3' && eur.split === 'household');
  check('…no rate: refused, with what to do', /Type the amount in dollars/.test(c.tmCleanSpend_({ what: 'x', amount: 5, currency: 'XYZ' }, Object.assign({}, ctx, { rate: 0 })).error));
  check('a line that isn’t the trip’s becomes Not planned', c.tmCleanSpend_({ what: 'x', amount: 5, lineId: 'B9' }, ctx).spend.lineId === '');
  const r = c.tmReadReceiptText_('TASCA DO BAIRRO\nRua 12\n2 Bacalhau 28,00\nTOTAL €58,40\nVAT summary\nSubtotal excl. VAT 54,00\n15/03/2027', '2027-03-16');
  check('a receipt read without AI: place, total, currency, date', J(r) === J({ what: 'TASCA DO BAIRRO', amount: 58.4, currency: 'EUR', date: '2027-03-15' }), J(r));
  check('…no total: nothing', c.tmReadReceiptText_('Thank you\nSee you soon', '2027-03-16') === null);
  check('money in words', c.tmMoney_(1866) === '$1,866' && c.tmMoney_(63.07) === '$63.07' && c.tmMoney_(-92) === '−$92');
}

console.log('\nthe Money view');
{
  const c = world();
  let v = c.webTripMoney_({ parameter: { tripKey: KEY, start: '2027-01-08' } });
  check('the lines: planned, and spent from what each had', J(v.lines.map(l => [l.id, l.budgeted, l.spent, l.baseKind])) === J([['B1', 520, 506, 'itinerary'], ['B2', 1000, 980, 'typed'], ['B3', 480, 0, '']]), J(v.lines.map(l => [l.id, l.spent, l.baseKind])));
  check('…another trip’s lines aren’t here', !v.lines.some(l => l.id === 'B4'));
  check('totals against the trip budget, all before the trip so far', J(v.totals) === J({ budget: 2400, spent: 1486, left: 914, before: 1486, during: 0 }), J(v.totals));
  check('just the two of you: not shared', v.shared === false && J(v.households) === J(['Us']) && v.owner === true);
  let r = c.webTripMoneySpend_({ tripKey: KEY, spend: { what: 'Dinner at the pier', amount: 184, lineId: 'B3', date: '2027-01-09' } });
  check('adding a spend says where it went and what’s left', r.ok && r.message === 'Added $184 to Food · $296 left on Food.', r.message);
  v = r.view;
  check('…the line and totals move; it’s on the trip', v.lines[2].spent === 184 && v.lines[2].spends.length === 1 && v.totals.spent === 1670 && v.totals.during === 184);
  const id = r.id;
  check('Undo removes it, and says so', c.webTripMoneySpendDelete_({ id }).message === 'Removed “Dinner at the pier” ($184).' && c.webTripMoney_({ parameter: { tripKey: KEY } }).totals.spent === 1486);
  r = c.webTripMoneySpend_({ tripKey: KEY, spend: { what: 'Gelato', amount: 9 } });
  const z = world({ fixedClock: true }), z1 = z.webTripMoneySpend_({ tripKey: KEY, spend: { what: 'Taxi', amount: 20 } }), z2 = z.webTripMoneySpend_({ tripKey: KEY, spend: { what: 'Tram', amount: 3 } });
  check('two spends saved in the same millisecond never share an id', z1.id !== z2.id && z.webTripMoneySpendDelete_({ id: z2.id }).ok && z.webTripMoney_({ parameter: { tripKey: KEY } }).notPlanned.map(x => x.what).join() === 'Taxi');
  check('no line: Not planned', r.ok && /to Not planned\./.test(r.message) && c.webTripMoney_({ parameter: { tripKey: KEY } }).notPlanned.length === 1);
  check('the trip summary counts spends', c.tmSpendsTotal_(KEY) === 9 && /if \(typeof tmSpendsTotal_ === 'function'\) totalActual \+= tmSpendsTotal_\(tripKey, p\.tripId\);/.test(WEB));
}

console.log('\nanother household, and the currency');
{
  const c = world();
  let r = c.webTripMoneySettings_({ tripKey: KEY, currency: 'eur', people: MOMDAD, defaultSplit: 'household' });
  check('Budget & people saves and says so', r.ok && r.message === 'Saved: 4 people in 2 households, spends in EUR.', r.message);
  check('…a bad currency is refused', c.webTripMoneySettings_({ tripKey: KEY, currency: 'EURO' }).ok === false);
  r = c.webTripMoneySpend_({ tripKey: KEY, spend: { what: 'Dinner', amount: '170.37', currency: 'EUR', lineId: 'B3', paidBy: 'Dad', date: '2027-01-09' } });
  check('a spend in euros: converted, and the payback in the reply (the bookings Us paid, halved, less half of Dad’s dinner)', r.ok && /^Added 170\.37 EUR \(\$184\) to Food · \$296 left on Food · Mom & Dad → Us \$651\.$/.test(r.message) && /frankfurter\.app\/2027-01-09\?from=EUR&to=USD/.test(c.fetches[0]), r.message);
  c.webTripMoneySpend_({ tripKey: KEY, spend: { what: 'Coffee', amount: 10, currency: 'EUR', paidBy: 'Ahmed', date: '2027-01-09' } });
  check('the day’s rate is fetched once', c.fetches.length === 1);
  let v = c.webTripMoney_({ parameter: { tripKey: KEY } });
  check('shared now: the bookings count as paid by Us', v.shared && v.settle.households[0].name === 'Us' && v.settle.households[0].paid === 1496.8 && v.settle.households[1].paid === 184, J(v.settle.households));
  r = c.webTripMoneyLinePayer_({ tripKey: KEY, lineId: 'B2', paidBy: 'Dad' });
  v = c.webTripMoney_({ parameter: { tripKey: KEY } });
  check('who paid a booking can be set (Dad paid the cottage)', r.ok && v.lines[1].payer.paidBy === 'Dad' && v.settle.households[1].paid === 1164, J(v.settle.households));
  const t = v.settle.transfers[0];
  r = c.webTripMoneyPaid_({ tripKey: KEY, from: t.from, to: t.to, amount: t.amount, how: 'Zelle' });
  check('Mark paid records it and says so; then it’s square', r.ok && /^Marked paid: Us → Mom & Dad \$\d+(\.\d+)? by Zelle, today\.$/.test(r.message) && c.webTripMoney_({ parameter: { tripKey: KEY } }).settle.transfers.length === 0, r.message);
}

console.log('\nVictoria');
{
  const c = world(), cv = world({ who: V });
  cv.sheets['Trip Budget'] = c.sheets['Trip Budget'];
  c.webTripMoneySettings_({ tripKey: KEY, people: MOMDAD });
  const a = c.webTripMoneySpend_({ tripKey: KEY, spend: { what: 'Boat tour', amount: 110, lineId: 'B3' } });
  cv.sheets['Trip Spends'] = c.sheets['Trip Spends']; cv.sheets['Trip Money'] = c.sheets['Trip Money'];
  const r = cv.webTripMoneySpend_({ tripKey: KEY, spend: { what: 'Coffee & pastries', amount: 22, lineId: 'B3' } });
  check('(a trip with another household)', cv.webTripMoney_({ parameter: { tripKey: KEY } }).shared === true);
  check('she adds a spend, paid by her by default', r.ok && cv.webTripMoney_({ parameter: { tripKey: KEY } }).lines[2].spends.some(s => s.what === 'Coffee & pastries' && s.paidBy === 'Victoria' && s.addedBy === 'Victoria'));
  check('…removes her own, not Ahmed’s', cv.webTripMoneySpendDelete_({ id: a.id }).ok === false && cv.webTripMoneySpendDelete_({ id: r.id }).ok === true);
  check('…and can’t set people, who paid a booking, or mark a payback', cv.webTripMoneySettings_({ tripKey: KEY, people: MOMDAD }).ok === false && cv.webTripMoneyLinePayer_({ tripKey: KEY, lineId: 'B2', paidBy: 'Ahmed' }).ok === false
    && cv.webTripMoneyPaid_({ tripKey: KEY, from: 'Us', to: 'Mom & Dad', amount: 5 }).ok === false && cv.webTripMoney_({ parameter: { tripKey: KEY } }).owner === false);
}

console.log('\nroutes, Share, the screens');
check('the routes', /case 'trip_money':\s+return jsonOut_\(webTripMoney_\(e\)\);/.test(WEB) && ['spend', 'spend_delete', 'settings', 'line_payer', 'paid', 'receipt'].every(a => new RegExp("case 'trip_money_" + a + "':\\s+return jsonOut_\\(webTripMoney\\w+_\\(body\\)\\);").test(WEB)));
const A = blockOf(APP, '// ---- TripMoney (#289)', '// ---- /TripMoney ----'), L = blockOf(LITE, '// ---- TripMoney (#289)', '// ---- /TripMoney ----');
check('the TripMoney block is the same word for word in both dashboards', A.length > 4000 && A === L);
check('full: the trip’s 💰 Money tab, with Edit lines', /budget:'💰 Money'/.test(APP) && /renderBudget:function\(t\)\{return React\.createElement\(TripMoneyView,\{trip:Object\.assign\(\{\},t,\{tripKey:t\.startDate\+'\|'\+t\.label\}\),apiUrl:apiUrl,apiToken:apiToken,renderLines:function\(\)\{return React\.createElement\(TripBudgetPanel,/.test(APP));
check('lite: the trip’s 💰 Money tab, no line editing', /\['budget','💰 Money'\]/.test(LITE) && /<TripMoneyView trip=\{\{\.\.\.t,tripKey\}\} apiUrl=\{apiUrl\} apiToken=\{apiToken\} \/>/.test(LITE));
check('Share is on the trip card in both', /React\.createElement\(TsCardShare,\{trip:Object\.assign\(\{\},t,\{tripKey:tripKey\}\),who:'Both',apiUrl:apiUrl,apiToken:apiToken\}\)/.test(APP) && /<TsCardShare trip=\{\{\.\.\.t,tripKey\}\} who=\{traveler\} apiUrl=\{apiUrl\} apiToken=\{apiToken\} \/>/.test(LITE)
  && [APP, LITE].every(s => !/className:'ts-share-open',onClick:function\(\)\{setOpen\(true\);\}/.test(s)));

const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
(async () => {
  if (!HAS_BROWSER) { console.log('\n(the screens: skipped, no browser here)\n\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }
  const { chromium } = require('playwright');
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const people = MOMDAD;
  const VIEW = { ok: true, tripKey: KEY, currency: 'EUR', people, households: ['Us', 'Mom & Dad'], defaultSplit: 'household', shared: true, payments: [],
    totals: { budget: 2400, spent: 1866, left: 534, before: 1486, during: 380 },
    lines: [{ id: 'B1', label: 'Flights', budgeted: 520, base: 506, baseKind: 'itinerary', spent: 506, left: 14, spends: [], payer: null },
      { id: 'B3', label: 'Food', budgeted: 480, base: 0, baseKind: '', spent: 270, left: 210, payer: null, spends: [{ id: 'S1', date: '2027-01-09', what: 'Dinner at the pier', lineId: 'B3', amount: 184, paidBy: 'Dad', split: 'household', addedBy: 'Ahmed', currency: '', local: '' }, { id: 'S2', date: '2027-01-09', what: 'Coffee', lineId: 'B3', amount: 86, paidBy: 'Victoria', split: 'household', addedBy: 'Victoria', currency: 'EUR', local: 79.6 }] }],
    notPlanned: [], settle: { households: [{ name: 'Us', paid: 1118, share: 932, balance: 186 }, { name: 'Mom & Dad', paid: 748, share: 934, balance: -186 }], transfers: [{ from: 'Mom & Dad', to: 'Us', amount: 186 }],
      persons: [{ name: 'Ahmed', household: 'Us', paid: 1018, share: 466, balance: 552 }, { name: 'Victoria', household: 'Us', paid: 100, share: 466, balance: -366 }, { name: 'Mom', household: 'Mom & Dad', paid: 0, share: 467, balance: -467 }, { name: 'Dad', household: 'Mom & Dad', paid: 748, share: 467, balance: 281 }] } };
  for (const [name, lite] of [['full', false], ['lite', true]]) {
    console.log('\n' + name + ' @390');
    const page = await browser.newPage({ viewport: { width: 390, height: 1000 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    if (!lite) await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'load' });
    else {
      const vendor = { 'react.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react.min.js'), 'utf8'), 'react-dom.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react-dom.min.js'), 'utf8'),
        'babel.min.js': fs.readFileSync(require.resolve('@babel/standalone/babel.min.js'), 'utf8') };
      await page.route('**/*', route => { const url = route.request().url();
        if (url.startsWith('https://vera.test/dashboard-lite.html')) return route.fulfill({ contentType: 'text/html', body: LITE });
        for (const n of Object.keys(vendor)) if (url.includes(n)) return route.fulfill({ contentType: 'application/javascript', body: vendor[n] });
        return route.fulfill({ contentType: 'application/json', body: '{"ok":false}' }); });
      await page.goto('https://vera.test/dashboard-lite.html', { waitUntil: 'networkidle' });
    }
    await page.waitForFunction(() => typeof TripMoneyView === 'function', null, { timeout: 15000 }).catch(() => {});
    const view = Object.assign({}, VIEW, { owner: !lite, who: lite ? 'Victoria' : 'Ahmed' });
    await page.evaluate(({ view, lite }) => {
      window.__posts = []; window.confirm = () => true;
      window.apiGet = async (u, t, p) => p.action === 'trip_money' ? JSON.parse(JSON.stringify(view)) : { ok: true };
      window.apiPost = async (u, t, b) => { window.__posts.push(b);
        if (b.action === 'trip_money_receipt') return { ok: true, read: { what: 'Tasca do Bairro', amount: 58.4, currency: 'EUR', date: '2027-01-10' }, source: 'Read by AI', message: 'Read from the photo. Check it, then save.' };
        return { ok: true, id: 'S9', message: b.action === 'trip_money_spend' ? 'Added 58.4 EUR ($63.07) to Food · $147 left on Food · Mom & Dad → Us $154.47.' : b.action === 'trip_money_paid' ? 'Marked paid: Mom & Dad → Us $186 by Zelle, today.' : 'Saved.' }; };
      var rt = document.getElementById('root'); if (rt) rt.style.display = 'none'; var d = document.createElement('div'); d.id = 'tm'; d.style.padding = '0 16px'; document.body.appendChild(d);
      ReactDOM.createRoot(d).render(React.createElement(TripMoneyView, Object.assign({ trip: { startDate: '2027-01-08', endDate: '2027-01-12', label: 'Harbor Town', tripKey: '2027-01-08|Harbor Town' }, apiUrl: 'u', apiToken: 't' }, lite ? {} : { renderLines: () => React.createElement('div', { className: 'legacy-lines' }, 'the old line editor') })));
    }, { view, lite });
    await page.waitForTimeout(250);
    const sum = await page.$eval('#tm .tm-sum', n => n.innerText.replace(/\s+/g, ' ')).catch(() => '');
    check(name + ': spent of the budget, left, before and on the trip, the currency, each household', /Spent of the \$2,400 budget/.test(sum) && /\$1,866 \$534 left/.test(sum) && /Paid before the trip \$1,486 · On the trip \$380 · spends in EUR/.test(sum) && /Us paid \$1,118 · Mom & Dad paid \$748 · 4 people/.test(sum), sum);
    await page.click('#tm .tm-line[data-line="B3"] .tm-line-h'); await page.waitForTimeout(60);
    const sp = await page.$eval('#tm .tm-line[data-line="B3"] .tm-spends', n => n.innerText.replace(/\s+/g, ' ')).catch(() => '');
    check(name + ': a line opens to its spends: who paid, and the euro amount', /Dinner at the pier · 2027-01-09 · Dad paid \$184/.test(sp) && /79\.6 EUR · \$86/.test(sp), sp);
    await page.click('#tm .tm-line[data-line="B1"] .tm-line-h'); await page.waitForTimeout(60);
    check(name + ': a line’s booking total is one entry' + (lite ? '' : ', with who paid it'), /Bookings from the itinerary/.test(await page.$eval('#tm .tm-line[data-line="B1"] .tm-spends', n => n.innerText)) && (lite ? !(await page.$('#tm .tm-line-payer')) : !!(await page.$('#tm .tm-line[data-line="B1"] .tm-line-payer'))));
    await page.setInputFiles('#tm .tm-receipt-in', { name: 'r.png', mimeType: 'image/png', buffer: Buffer.from('89504e470d0a1a0a', 'hex') });
    await page.waitForTimeout(200);
    const rp = (await page.evaluate(() => window.__posts)).pop();
    check(name + ': a receipt is read and fills the form, nothing saved yet', rp.action === 'trip_money_receipt' && rp.imageMimeType === 'image/png' && (await page.$eval('#tm .tm-amount', n => n.value)) === '58.4' && (await page.$eval('#tm .tm-what', n => n.value)) === 'Tasca do Bairro'
      && (await page.$eval('#tm .tm-currency', n => n.value)) === 'EUR' && /Read from the photo/.test(await page.$eval('#tm .tm-msg', n => n.innerText)), J(rp));
    await page.click('#tm .tm-line-pick >> text=Food'); await page.click('#tm .tm-paid >> text=Mom'); await page.waitForTimeout(40);
    check(name + ': the split in words', /Us \$29\.20 · Mom & Dad \$29\.20/.test(await page.$eval('#tm .tm-split-words', n => n.innerText)));
    await page.click('#tm .tm-save'); await page.waitForTimeout(120);
    const sv = (await page.evaluate(() => window.__posts)).pop();
    check(name + ': Save sends it, and says where it went', sv.action === 'trip_money_spend' && J(sv.spend) === J({ what: 'Tasca do Bairro', amount: '58.4', currency: 'EUR', date: '2027-01-10', lineId: 'B3', paidBy: 'Mom', split: 'household', source: 'receipt' }) && /Added 58\.4 EUR \(\$63\.07\) to Food/.test(await page.$eval('#tm .tm-msg', n => n.innerText)), J(sv));
    await page.click('#tm .tm-undo'); await page.waitForTimeout(80);
    check(name + ': Undo removes it', J((await page.evaluate(() => window.__posts)).pop()) === J({ action: 'trip_money_spend_delete', id: 'S9' }));
    const st = await page.$eval('#tm .tm-settle', n => n.innerText.replace(/\s+/g, ' '));
    check(name + ': settle-up by household: one transfer', /Mom & Dad → Us \$186/.test(st) && (lite ? /🔒 Ahmed marks it paid/.test(st) && !(await page.$('#tm .tm-mark')) : !!(await page.$('#tm .tm-mark'))), st);
    if (!lite) { await page.fill('#tm .tm-how', 'Zelle'); await page.click('#tm .tm-mark'); await page.waitForTimeout(80);
      check('full: Mark paid, with how', J((await page.evaluate(() => window.__posts)).pop()) === J({ action: 'trip_money_paid', tripKey: KEY, tripId: '', from: 'Mom & Dad', to: 'Us', amount: 186, how: 'Zelle' })); }
    await page.click('#tm .tm-sv >> text=Everyone'); await page.waitForTimeout(60);
    const ev = await page.$$eval('#tm .tm-person-row', ns => ns.map(n => n.innerText.replace(/\s+/g, ' ')));
    check(name + ': Everyone: each person’s paid, share and balance', ev.length === 4 && /Victoria \$100 \$466 −\$366/.test(ev[1]) && /Dad \$748 \$467 \+\$281/.test(ev[3]), J(ev));
    if (lite) check('lite: no Budget & people, no Edit lines', !(await page.$('#tm .tm-open-settings')) && !(await page.$('#tm .tm-edit-lines')));
    else {
      await page.click('#tm .tm-edit-lines'); await page.waitForTimeout(40);
      check('full: Edit lines opens the line editor', /the old line editor/.test(await page.$eval('#tm .tm-lines-editor', n => n.innerText)));
      await page.click('#tm .tm-open-settings'); await page.waitForTimeout(40);
      await page.click('#tm .tm-add-person'); await page.waitForTimeout(30);
      const ins = await page.$$('#tm .tm-person'); const last = ins[ins.length - 1];
      await (await last.$('.tm-p-name')).fill('Sam'); await (await last.$('.tm-p-hh')).fill('Sam & Kim');
      await page.click('#tm .tm-settings-save'); await page.waitForTimeout(80);
      const ss = (await page.evaluate(() => window.__posts)).pop();
      check('full: Budget & people saves the currency, people and default split', ss.action === 'trip_money_settings' && ss.currency === 'EUR' && J(ss.people.map(p => p.name + '/' + p.household)) === J(['Ahmed/Us', 'Victoria/Us', 'Mom/Mom & Dad', 'Dad/Mom & Dad', 'Sam/Sam & Kim']) && ss.defaultSplit === 'household', J(ss));
    }
    check(name + ': no page errors', errs.length === 0, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
