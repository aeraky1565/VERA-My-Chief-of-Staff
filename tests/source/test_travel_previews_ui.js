// #316 Travel, on screen: who's going and picking an option ask first, with the "What happens when you
// save" card filled from the server's preview; Save sends the real request; the packing Remake shows the
// card above its button. Both real pages, phone and desktop widths. Invented trip and options.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const wait = ms => new Promise(r => setTimeout(r, ms));
// Marked by the server's own engine (TripDecisions.js), as webGetItinerary_ would send them.
const ITEMS = [
  { id: 'O1', tripKey: '2026-12-30|Lisbon', type: 'dining', title: 'Tasca do Rio (option)', date: '2027-01-02', startTime: '20:00', endTime: '22:00', location: '', notes: '', metadata: '{}' },
  { id: 'O2', tripKey: '2026-12-30|Lisbon', type: 'dining', title: 'Rooftop Alma (option)', date: '2027-01-02', startTime: '19:30', endTime: '21:30', location: '', notes: '', metadata: '{}' }];
{ const vm = require('vm'), c = { JSON, String, Number, Math, parseInt, Object, Array, RegExp }; vm.createContext(c); vm.runInContext(fs.readFileSync(path.join(ROOT, 'TripDecisions.js'), 'utf8'), c); c.annotateOptionGroups_(ITEMS); }
const GROUP = JSON.parse(ITEMS[0].metadata).optionGroup;

async function stub(page) {
  await page.evaluate(() => {
    window.__calls = []; window.__said = [];
    window.addEventListener('vera-say', e => window.__said.push(e.detail && e.detail.msg));
    const answer = p => {
      if (p.preview && p.action === 'set_trip_meta') return { ok: true, preview: true, lines: ['Away mode turns on for Dec 30 → Jan 4', { t: 'Clash: Dentist, during Lisbon', warn: true }] };
      if (p.preview && p.action === 'decide_trip_option') return { ok: true, preview: true, lines: ['“Tasca do Rio” is the pick; the open-decision reminder for it stops'] };
      if (p.preview && p.action === 'generate_packing') return { ok: true, preview: true, lines: ['Kept: 4 ticked items', 'Replaced: 2 unticked suggestions, by a new list for 5 nights'] };
      if (p.action === 'set_trip_meta') return { ok: true, lines: ['Away mode turns on for Dec 30 → Jan 4'] };
      return { ok: true, people: [], trips: [] };
    };
    window.apiGet = (u, t, p) => { window.__calls.push(JSON.parse(JSON.stringify(p))); return Promise.resolve(answer(p)); };
    window.apiPost = (u, t, b) => { window.__calls.push(JSON.parse(JSON.stringify(b))); return Promise.resolve(answer(b)); };
  });
}
const mount = (page, fn, arg) => page.evaluate(({ src, arg }) => {
  document.querySelectorAll('#tvprobe').forEach(n => n.remove());
  const host = document.createElement('div'); host.id = 'tvprobe'; host.style.padding = '0 12px'; document.body.prepend(host);
  ReactDOM.createRoot(host).render((new Function('arg', 'return (' + src + ')(arg)'))(arg));
}, { src: fn.toString(), arg });
const txt = (page, s) => page.$eval('#tvprobe ' + s, n => n.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');
const has = (page, s) => page.$('#tvprobe ' + s).then(Boolean);
const click = (page, s) => page.$eval('#tvprobe ' + s, n => n.click());
const calls = page => page.evaluate(() => window.__calls);
const noScroll = page => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const liteHtml = fs.readFileSync(path.resolve(ROOT, 'docs/dashboard-lite.html'), 'utf8');
  const vendor = { 'react.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react.min.js'), 'utf8'), 'react-dom.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react-dom.min.js'), 'utf8'),
    'babel.min.js': fs.readFileSync(require.resolve('@babel/standalone/babel.min.js'), 'utf8') };
  for (const kind of ['full', 'lite']) for (const width of [390, 1280]) {
    const L = kind + ' ' + width; console.log('\n' + L);
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    if (kind === 'lite') {
      await page.route('**/*', route => { const u = route.request().url();
        for (const n of Object.keys(vendor)) if (u.includes(n)) return route.fulfill({ contentType: 'application/javascript', body: vendor[n] });
        if (u.startsWith('https://vera.test/')) return route.fulfill({ contentType: 'text/html', body: liteHtml });
        return route.fulfill({ contentType: 'application/json', body: '{"ok":false}' }); });
      await page.addInitScript(() => { localStorage.setItem('vera_url', 'https://vera.test/exec'); localStorage.setItem('vera_token', 't'); });
      await page.goto('https://vera.test/dashboard-lite.html', { waitUntil: 'networkidle' });
    } else await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof SavePreview === 'function' && typeof PkStart === 'function', null, { timeout: 20000 }).catch(() => {});
    await stub(page);

    // Packing: Remake shows the card above the button.
    await mount(page, () => React.createElement(PkStart, { apiUrl: 'https://vera.test/exec', apiToken: 't', base: { tripKey: '2026-12-30|Lisbon', startDate: '2026-12-30', endDate: '2027-01-04' }, who: 'Ahmed', busy: false, onGenerate() {}, onChanged() {}, hasList: true }));
    await wait(1000);
    const pkc = await calls(page);
    check(L + ': packing: the card above Remake, from a preview that writes nothing', /Replaced: 2 unticked suggestions/.test(await txt(page, '.pk-start')) && pkc.some(c => c.action === 'generate_packing' && c.preview === '1') && !pkc.some(c => c.action === 'generate_packing' && !c.preview), JSON.stringify(pkc));

    await page.evaluate(i => { window.__items = i; }, JSON.stringify(ITEMS));
    if (kind === 'full') {
      // Who's going and the option pick, in the trip's itinerary view.
      await mount(page, () => { const saved = []; window.__tv = saved; window.__picked = [];
        return React.createElement(ItineraryView, { trip: { label: 'Lisbon', startDate: '2026-12-30', endDate: '2027-01-04', tripKey: '2026-12-30|Lisbon' }, itinerary: { items: JSON.parse(window.__items), tripMeta: { startDate: '2026-12-30', endDate: '2027-01-04' } }, loading: false, busy: false,
          tripContext: { traveler: 'Victoria' }, onSetTraveler: tv => { saved.push(tv); return Promise.resolve({ ok: true, lines: ['Away mode turns on for Dec 30 → Jan 4'] }); },
          onDecideOption: o => { window.__picked.push(o.id); return Promise.resolve(); }, onReopenDecision() {}, onSetContext() {}, onSetBriefing() {}, onSetMode() {}, onLoadContext() {}, onAdd() {}, onEdit() {}, onDelete() {}, apiUrl: 'https://vera.test/exec', apiToken: 't' }); }).catch(e => errs.push(String(e)));
    } else {
      await mount(page, () => { window.__picked = []; const items = JSON.parse(window.__items);
        return React.createElement('div', null, groupItineraryOptions(items).map(it => React.createElement(ItinItemRow, { key: it.id, item: it, onEdit() {}, onDelete() {}, onReopen() {},
          onDecide: o => { window.__picked.push(o.id); return Promise.resolve(); }, apiUrl: 'https://vera.test/exec', apiToken: 't',
          pickBody: o => ({ action: 'decide_trip_option', tripKey: '2026-12-30|Lisbon', groupKey: o && JSON.parse(o.metadata).optionGroup, itemId: o.id, startDate: '2026-12-30', endDate: '2027-01-04' }) }))); });
    }
    await wait(400);
    if (kind === 'full') {
      check(L + ': who’s going: no card until a chip is tapped', !(await has(page, '.it-tv-ask')));
      await click(page, '.it-traveler[data-tv="Both"]'); await wait(1000);
      const ask = await txt(page, '.it-tv-ask');
      check(L + ': tapping Both asks first, with the card and an amber clash, nothing saved yet', /Who’s going: Both/.test(ask) && /Away mode turns on for Dec 30 → Jan 4/.test(ask) && /Clash: Dentist/.test(ask) && (await page.evaluate(() => window.__tv.length)) === 0, ask);
      check(L + ': the amber line is amber', await page.$eval('#tvprobe .it-tv-ask .sf-warn', n => getComputedStyle(n).color === 'rgb(246, 210, 122)').catch(() => false));
      await click(page, '.it-tv-save'); await wait(300);
      check(L + ': Save sends Both, and the toast says what changed', JSON.stringify(await page.evaluate(() => window.__tv)) === '["Both"]' && (await page.evaluate(() => window.__said)).some(m => /^Done: Away mode turns on/.test(m || '')) && !(await has(page, '.it-tv-ask')));
      await click(page, '.it-traveler[data-tv="Ahmed"]'); await wait(200); await click(page, '.it-tv-cancel'); await wait(200);
      check(L + ': Keep closes the card and saves nothing', !(await has(page, '.it-tv-ask')) && (await page.evaluate(() => window.__tv.length)) === 1);
    }
    // Option pick: Confirm asks first (the full page shows options on its Agenda view).
    if (kind === 'full') { await page.evaluate(() => { const b = [...document.querySelectorAll('#tvprobe button')].find(x => /Agenda/.test(x.innerText)); if (b) b.click(); }); await wait(400); }
    await page.$eval('#tvprobe details.itin-hold-options', d => { d.open = true; }).catch(() => {});
    const btns = await page.$$('#tvprobe .itin-confirm-btn');
    check(L + ': the options offer Confirm', btns.length >= 2, btns.length);
    if (btns.length) { await page.$$eval('#tvprobe .itin-confirm-btn', ns => ns[0].click()); await wait(1000); }
    const pick = await txt(page, '.itin-pick-ask');
    check(L + ': Confirm asks first, with the card, nothing picked yet', /Pick /.test(pick) && /is the pick; the open-decision reminder for it stops/.test(pick) && (await page.evaluate(() => window.__picked.length)) === 0, pick);
    const pc = await calls(page);
    check(L + ': …from a preview of the same request', pc.some(c => c.action === 'decide_trip_option' && c.preview === '1' && c.groupKey === GROUP), JSON.stringify(pc.slice(-3)));
    if (await has(page, '.itin-pick-go')) { await click(page, '.itin-pick-go'); await wait(300); }
    check(L + ': Pick sends the choice and closes the card', (await page.evaluate(() => window.__picked.length)) === 1 && !(await has(page, '.itin-pick-ask')));
    check(L + ': no sideways scroll', await noScroll(page));
    check(L + ': no page errors', !errs.length, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
