// The trip list card on the REAL TripSummaryView, in both dashboards, at phone and desktop width:
// hidden with only "+ Trip list" until the first item; both parts in order; a late date red;
// "Also add to packing" on Buy rows; ticking, adding (with the trip's cities), Give it a time,
// Done folded; someone else's items named; no sideways scroll. Then lite's Needs you row and
// Discover's "+ List". The API is a stand-in; everything is invented.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), vm = require('vm');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const iso = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const D = i => iso(20 + i);
const FX = {
  trip: { tripKey: 'fx|Vacation: Lisbon & Porto', label: 'Vacation: Lisbon & Porto', startDate: D(0), endDate: D(7) },
  items: [
    { id: 'f1', type: 'flight', title: 'TP 204 · IAD → LIS', date: D(0), startTime: '18:05', endTime: '06:40', location: 'IAD', metadata: '{}' },
    { id: 'h1', type: 'hotel', title: 'Alfama hotel', date: D(1), location: 'Rua X 12, 1100-001 Lisboa, Portugal', metadata: JSON.stringify({ checkoutDate: D(4) }) },
    { id: 'h2', type: 'hotel', title: 'Ribeira hotel', date: D(4), location: 'Cais 1, 4050-510 Porto, Portugal', metadata: JSON.stringify({ checkoutDate: D(7) }) },
    { id: 'f2', type: 'flight', title: 'TP 205 · OPO → IAD', date: D(7), startTime: '11:20', endTime: '15:55', location: 'OPO', metadata: '{}' },
  ],
  list: [
    { id: 'TL-1', part: 'before', item: 'Renew driving permit', byDate: iso(-2), city: '', done: false, addedBy: 'Ahmed', source: 'typed', task: true },
    { id: 'TL-2', part: 'before', item: 'Buy travel adapter', byDate: '', city: '', done: false, addedBy: 'Ahmed', source: 'typed' },
    { id: 'TL-3', part: 'before', item: 'Order euros', byDate: iso(2), city: '', done: false, addedBy: 'Victoria', source: 'typed' },
    { id: 'TL-4', part: 'while', item: 'Chocolate shop in Chiado', byDate: '', city: 'Lisboa', done: false, addedBy: 'Ahmed', source: 'typed' },
    { id: 'TL-5', part: 'while', item: 'Custard tarts', byDate: '', city: 'Lisboa', done: false, addedBy: 'Ahmed', source: 'discover' },
    { id: 'TL-6', part: 'before', item: 'Book Sintra tickets', byDate: '', city: '', done: true, doneBy: 'Ahmed', addedBy: 'Ahmed', source: 'typed' },
  ],
};

async function mount(page, list, me) {
  return page.evaluate(({ fx, list, me }) => {
    document.querySelectorAll('#tlprobe').forEach(n => n.remove());
    window.__calls = [];
    window.apiGet = (u, t, p) => { window.__calls.push(p);
      if (p.action === 'trip_list') return Promise.resolve({ ok: true, items: list, me: me.name, owner: me.owner });
      if (/^trip_list_/.test(p.action)) return Promise.resolve({ ok: true, item: { id: 'TL-9' } });
      return Promise.resolve({ ok: false }); };
    const host = document.createElement('div'); host.id = 'tlprobe'; document.body.appendChild(host);
    ReactDOM.createRoot(host).render(React.createElement(TripSummaryView, { trip: fx.trip, items: fx.items, apiUrl: 'https://vera.test/exec', apiToken: 't', who: me.name,
      onGoToPacking: () => {}, insights: { origin_code: 'IAD', dest_code: 'LIS', tz_offset_label: '+5h' } }));
    return new Promise(r => setTimeout(r, 400));
  }, { fx: FX, list, me });
}
const tap = (page, sel) => page.evaluate(s => { const n = document.querySelector(s); if (!n) throw new Error('no ' + s); n.click(); }, sel);
const setVal = (page, sel, v) => page.evaluate(([s, v]) => { const n = document.querySelector(s); const proto = n.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(n, v); n.dispatchEvent(new Event(n.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); }, [sel, v]);
const wait = ms => new Promise(r => setTimeout(r, ms));

async function assertCard(page, L, me) {
  // Empty: no card, the link in Before you go's header.
  await mount(page, [], me);
  check(L + ': no items → no Trip list card', !(await page.$('#tlprobe .tl-card')));
  const startIn = await page.$$eval('#tlprobe section[aria-label="Before you go"] .tl-start', ns => ns.length);
  check(L + ': …just "+ Trip list" in the Before you go header', startIn === 1);
  await tap(page, '#tlprobe .tl-start'); await wait(80);
  check(L + ': tapping it opens the add form', !!(await page.$('#tlprobe .tl-card .tl-form')));
  const opts = await page.$$eval('#tlprobe .tl-form select option', ns => ns.map(n => n.textContent));
  check(L + ': the city picker offers the trip\'s cities', J(opts) === J(['Any city', 'Lisboa', 'Porto']), J(opts));
  await setVal(page, '#tlprobe .tl-form input[type=text]', 'Pick up the tiles');
  await setVal(page, '#tlprobe .tl-form select', 'Porto');
  await tap(page, '#tlprobe .tl-save'); await wait(120);
  let add = (await page.evaluate(() => window.__calls)).filter(c => c.action === 'trip_list_add')[0];
  check(L + ': Add sends a stop in Porto', add && add.item === 'Pick up the tiles' && add.part === 'while' && add.city === 'Porto' && add.byDate === '', J(add));

  // In use.
  await mount(page, FX.list, me);
  const t = await page.$eval('#tlprobe .tl-card', n => n.innerText);
  check(L + ': both parts, before first; the count of open items', /TRIP LIST · 5/i.test(t) && t.indexOf('Before we go') < t.indexOf('While we’re there'), t.slice(0, 120));
  const rows = await page.$$eval('#tlprobe .tl-card .tl-row .tl-text', ns => ns.map(n => n.innerText.split('\n')[0]));
  check(L + ': rows in the server\'s order, done ones folded away', J(rows) === J(['Renew driving permit', 'Buy travel adapter', 'Order euros', 'Chocolate shop in Chiado', 'Custard tarts']), J(rows));
  const late = await page.$$eval('#tlprobe .tl-row', ns => ns.map(n => getComputedStyle(n.firstChild).borderColor));
  check(L + ': a late item has the red border', late[0] === 'rgb(122, 42, 51)' && late[1] !== late[0], J(late));
  check(L + ': "Also add to packing" only on the Buy row', (await page.$$('#tlprobe .tl-pack')).length === 1 && /Buy travel adapter/.test(await page.$eval('#tlprobe .tl-pack', n => n.closest('.tl-row').innerText)));
  check(L + ': Discover\'s item says so', /✨ saved from Discover/.test(t));
  check(L + ': someone else\'s item is named, your own aren\'t', me.name === 'Ahmed' ? /Order euros\nVictoria/.test(t) && !/Renew driving permit\nAhmed/.test(t) : /Renew driving permit\nAhmed/.test(t) && !/Order euros\nVictoria/.test(t));
  check(L + ': Done · 1, folded', /Done · 1/.test(t) && !(await page.$('#tlprobe .tl-donelist')));
  await tap(page, '#tlprobe .tl-done'); await wait(60);
  check(L + ': …opens to the struck-through item and who did it', /Book Sintra tickets · Ahmed/.test(await page.$eval('#tlprobe .tl-donelist', n => n.innerText)));

  await page.evaluate(() => { window.__calls = []; document.querySelector('#tlprobe .tl-row input[type=checkbox]').click(); });
  await wait(80);
  let up = (await page.evaluate(() => window.__calls)).filter(c => c.action === 'trip_list_update')[0];
  check(L + ': ticking sends done', up && up.id === 'TL-1' && up.done === 'true', J(up));

  await mount(page, FX.list, me);
  await page.evaluate(() => document.querySelectorAll('#tlprobe .tl-text')[3].click()); await wait(60);
  check(L + ': tapping an item opens its menu', /Edit[\s\S]*Give it a time[\s\S]*Add to packing[\s\S]*Delete/.test(await page.$eval('#tlprobe .tl-menu', n => n.innerText)));
  await tap(page, '#tlprobe .tl-time'); await wait(60);
  await setVal(page, '#tlprobe .tl-menu input[type=date]', D(2));
  await setVal(page, '#tlprobe .tl-menu input[type=time]', '15:00');
  await page.evaluate(() => { window.__calls = []; }); await tap(page, '#tlprobe .tl-move'); await wait(80);
  const mv = (await page.evaluate(() => window.__calls)).filter(c => c.action === 'trip_list_to_agenda')[0];
  check(L + ': Give it a time moves it to the Agenda on that day and time', mv && mv.id === 'TL-4' && mv.date === D(2) && mv.startTime === '15:00', J(mv));
  check(L + ': no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
}

(async () => {
  // The shared block is the same in both files (the trip summary test checks the whole block too).
  const APP = fs.readFileSync(path.join(ROOT, 'docs/app.js'), 'utf8'), LITE = fs.readFileSync(path.join(ROOT, 'docs/dashboard-lite.html'), 'utf8');
  const blk = s => { const a = s.indexOf('// ---- TripSummaryView (itinerary redesign)'), b = s.indexOf('// ---- /TripSummaryView ----'); return s.slice(a, b); };
  check('the trip list lives in the block both dashboards share, word for word', blk(APP).indexOf('function TripListCard(') !== -1 && blk(APP) === blk(LITE));

  // Needs you (both copies): the person's own dated items, 3 days ahead or late, tickable.
  const ny = s => { const a = s.indexOf('function liteNeedsYou_('), e = s.indexOf('// ---- /NeedsYou ----'); return s.slice(s.lastIndexOf('\n// ', s.lastIndexOf('function liteDays_(', a)) , e); };
  const c = { Date, String, Number, Math, Object, Array, JSON, RegExp, cvOpen_: () => true, chPerkUsed_: () => false, chPerkCycle_: () => ({}), chMoney_: x => x };
  vm.createContext(c); vm.runInContext(ny(LITE), c);
  const now = new Date(), d = n => { const x = new Date(now); x.setDate(x.getDate() + n); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
  const rows = c.liteNeedsYou_({ tripList: { items: [{ id: 'a', item: 'Order euros', byDate: d(3), trip: 'Lisbon & Porto' }, { id: 'b', item: 'Later', byDate: d(9) }, { id: 'c', item: 'Late', byDate: d(-1) }] } }, now);
  check('Needs you: dated trip list items 3 days ahead or late, tickable, opening Trips', J(rows.map(r => [r.kind, r.title, r.days, r.tick, r.go.join('/')])) === J([['triplist', 'Late', -1, true, 'travel/trips'], ['triplist', 'Order euros', 3, true, 'travel/trips']]) && rows[1].sub === 'Lisbon & Porto · trip list', J(rows));
  check('…the same rule in both dashboards', ny(APP).indexOf("kind: 'triplist'") !== -1 && ny(APP).replace(/\s+/g, '') === ny(LITE).replace(/\s+/g, ''));
  check('lite Today loads them and ticks them', /tripList: 'trip_list_due'/.test(LITE) && /n\.kind === 'triplist' \? \{ action: 'trip_list_update', id: n\.id, done: 'true' \}/.test(LITE) && /tripList: data\.tripList,/.test(LITE));
  check('Discover offers "+ List" in both, wired to trip_list_save_rec', [APP, LITE].every(s => /onSaveRec&&!isSaved&&/.test(s) && /action:\s*'trip_list_save_rec'/.test(s)));

  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const vendor = {
    'react.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react.min.js'), 'utf8'),
    'react-dom.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react-dom.min.js'), 'utf8'),
    'babel.min.js': fs.readFileSync(require.resolve('@babel/standalone/babel.min.js'), 'utf8'),
  };
  for (const width of (process.env.VERA_CTL_FAST ? [390] : [390, 1280])) {
    console.log('\nfull dashboard @ ' + width + 'px');
    let page = await browser.newPage({ viewport: { width, height: 900 } });
    await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'domcontentloaded' });
    await assertCard(page, 'full ' + width, { name: 'Ahmed', owner: true });
    await page.close();
    console.log('\ndashboard-lite @ ' + width + 'px');
    page = await browser.newPage({ viewport: { width, height: 900 } });
    await page.route('**/*', route => {
      const url = route.request().url();
      if (url.startsWith('https://vera.test/')) return route.fulfill({ contentType: 'text/html', body: LITE });
      for (const n of Object.keys(vendor)) if (url.includes(n)) return route.fulfill({ contentType: 'application/javascript', body: vendor[n] });
      return route.fulfill({ contentType: 'application/json', body: '{"ok":false}' });
    });
    await page.addInitScript(() => { localStorage.setItem('vera_url', 'https://vera.test/exec'); localStorage.setItem('vera_token', 'test-token'); });
    await page.goto('https://vera.test/dashboard-lite.html', { waitUntil: 'networkidle' });
    await assertCard(page, 'lite ' + width, { name: 'Victoria', owner: false });
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  FAIL crashed — ' + e.message); process.exit(1); });
