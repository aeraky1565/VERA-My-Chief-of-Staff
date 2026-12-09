// Drives the REAL Tests page's release-3 folders — Connections and Dry runs — over a stubbed
// fetch, at phone and desktop widths. Invented data only.
//
// What matters: Connections lists each service with a dot and a fix link, shows this morning's
// check and asks again on Check again; Dry runs: the flag dry run asks first (it uses Claude)
// and shows what would be raised, held and dropped, and what it doesn't cover; the wish-list
// and birthday read shows each list and what tonight's sync would add or correct; the email
// parser lists recent emails (or a pasted one), asks first, and says what it would do; the
// ARIA round trip shows each step and when ARIA last ran.
const { chromium } = require('playwright');
const path = require('path');
const ROOT = process.env.VERA_PAGES_ROOT || process.env.VERA_ROOT || path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const wait = ms => new Promise(r => setTimeout(r, ms));

const CONN = [{ key: 'calendar', title: 'Google Calendar', lvl: 'ok', detail: 'reads fine · 4 calendars', fix: '' }, { key: 'slack', title: 'Slack', lvl: 'bad', detail: 'refused: invalid_auth', fix: 'conn' },
  { key: 'ai', title: 'AI (Claude, Gemini)', lvl: 'ok', detail: 'last call worked · not called now (it costs)', fix: '' }];
const READY = { ok: true, day: '2026-12-09', checkedAt: '2026-12-09T11:05:00Z', auto: true, items: [
  { key: 'conn', group: 'conn', title: 'Google, Slack, AI, weather, ARIA sheet, wish list docs', lvl: 'bad', why: 'Slack: refused: invalid_auth', fix: 'conn', next: '', sched: 'asked each morning', checks: [{ lvl: 'bad', text: 'Slack: refused: invalid_auth', fix: 'conn' }], rows: CONN }] };

async function mount(page) {
  await page.evaluate(({ READY, CONN }) => {
    document.querySelectorAll('#root, .modal-overlay, #tsprobe').forEach(n => n.remove());
    window.__calls = []; window.__go = [];
    window.fetch = (url) => { const q = new URL(url).searchParams, a = q.get('action'), o = {}; q.forEach((v, k) => { if (k !== 'token') o[k] = v; }); window.__calls.push(o);
      let body = { ok: true };
      if (a === 'tests_ready') body = READY;
      if (a === 'test_connections') body = { ok: true, rows: CONN.map(r => r.key === 'slack' ? Object.assign({}, r, { lvl: 'ok', detail: 'VERA’s app answers', fix: '' }) : r) };
      if (a === 'test_flags_dry') body = { ok: true, raised: [{ flag: 'Book airport parking', urgency: 'High', reason: 'Trip in 13 days', key: 'park_chi' }], held: [{ flag: 'Pack for Chicago', key: 'pack', why: 'a repeat of an open or quiet topic' }],
        dupes: [{ flag: 'Pay the tax', key: 'tax', why: 'already raised before' }], notCovered: 54 };
      if (a === 'test_dates_read') body = { ok: true, wish: { year: 2026, people: [{ person: 'Kit', wishes: 0, gifts: 3, unclaimed: 3, started: true }, { person: 'Pat', wishes: 4, gifts: 4, unclaimed: 0, started: true }, { person: 'Sam', error: 'can’t open the doc' }] },
        birthdays: { matched: [{ person: 'Lucas', mmdd: '02-06' }], add: [{ person: 'Luca', mmdd: '12-04' }], fix: [{ person: 'Sam', from: '01-08', to: '01-09' }] } };
      if (a === 'test_email_list') body = { ok: true, emails: [{ id: 'm1', subject: 'Your stay at Hotel Lisbon', from: 'Hotels', date: 'Dec 2', done: true }, { id: 'm2', subject: 'Flight confirmation', from: 'Airline', date: 'Nov 30', done: false }] };
      if (a === 'test_email_parse') body = { ok: true, subject: 'x', vendor: 'Hotel Lisbon', date: '2027-05-30', type: 'hotel', confidence: 0.96, route: 'enrich', words: 'A booking that matches “Hotel Lisbon” on 2027-05-30: it would add the details to that itinerary item.' };
      if (a === 'test_aria_roundtrip') body = { ok: true, steps: [{ ok: true, label: 'Opened ARIA Requests in VERA’s sheet', ms: 300 }, { ok: true, label: 'Wrote a test request (status Test, so ARIA ignores it)', ms: 800 }, { ok: true, label: 'Read it back the way the requests are read', ms: 400 }, { ok: true, label: 'Removed it', ms: 300 }], aria: { level: 'ok', text: 'ARIA ran 6:52 AM' } };
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) }); };
    const host = document.createElement('div'); host.id = 'tsprobe'; host.style.padding = '12px'; document.body.appendChild(host);
    ReactDOM.createRoot(host).render(React.createElement(TestsPage, { apiUrl: 'https://vera.example.test/exec', apiToken: 'tok', go: s => window.__go.push(s) }));
  }, { READY, CONN });
  await wait(350);
}
const txt = (page, sel) => page.evaluate(s => { const n = document.querySelector('#tsprobe ' + s); return n ? n.innerText.replace(/\s+/g, ' ').trim() : null; }, sel);
const click = (page, sel) => page.evaluate(s => { const n = document.querySelector('#tsprobe ' + s); if (!n) throw new Error('no ' + s); n.click(); }, sel);
const calls = (page, a) => page.evaluate(a => window.__calls.filter(c => c.action === a), a);

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  for (const width of [390, 1280]) {
    console.log('\nConnections and Dry runs @ ' + width + 'px');
    const page = await browser.newPage({ viewport: { width, height: 1400 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'domcontentloaded' });
    await mount(page);
    check('six folders: Connections red, Dry runs with no dot', JSON.stringify(await page.$$eval('#tsprobe .test-folder', ns => ns.map(n => n.dataset.f + ':' + (n.querySelector('.test-dot') ? n.querySelector('.test-dot').className.replace(/.*test-dot-/, '') : '')))) === '["overview:","emails:","slack:","jobs:","conn:bad","dry:"]');
    await click(page, '.test-row[data-key="conn"]'); await wait(250);
    check('the Connections row opens Connections, with this morning’s rows', /Connections/.test(await txt(page, '.test-folder[aria-selected="true"]') || '') && JSON.stringify(await page.$$eval('#tsprobe .test-conn-row', ns => ns.map(n => n.dataset.key + ':' + n.dataset.lvl))) === '["calendar:ok","slack:bad","ai:ok"]' && /From this morning’s check/.test(await txt(page, '.test-conn-at')));
    check('…a paid one says it isn’t called now', /not called now \(it costs\)/.test(await txt(page, '.test-conn-row[data-key="ai"]')));
    await click(page, '.test-conn-row[data-key="slack"] .test-fix');
    check('…a red one links to where to fix it', JSON.stringify(await page.evaluate(() => window.__go)) === '["api_health"]');
    await click(page, '.test-conn-check'); await wait(250);
    check('Check again asks each one now', (await calls(page, 'test_connections')).length === 1 && /reads fine|answers/.test(await txt(page, '.test-conn-row[data-key="slack"]')) && /Checked at/.test(await txt(page, '.test-conn-at')));

    await click(page, '.test-folder[data-f="dry"]'); await wait(200);
    await click(page, '.test-dry-flags'); await wait(80);
    check('the flag dry run asks first: it uses Claude', !!(await page.$('#tsprobe #tc-flags .test-cost')) && (await calls(page, 'test_flags_dry')).length === 0);
    await click(page, '#tc-flags .test-cost-go'); await wait(250);
    check('…what would be raised, held back and dropped', /1 would be raised · 1 held back as repeats · 1 dropped as duplicates/.test(await txt(page, '.test-dry-sum') || '') && /Book airport parking/.test(await txt(page, '.test-dry-flag')) && (await page.$$('#tsprobe .test-dry-drop')).length === 2);
    check('…and what it doesn’t cover', /the 54 rule checks that write their own flags/.test(await txt(page, '.test-dry-cover') || ''));
    await click(page, '.test-dry-dates'); await wait(250);
    check('the wish lists: each one, unclaimed or all claimed, and a doc that won’t open', /3/.test(await txt(page, '.test-dry-person[data-person="Kit"]')) && /all claimed/.test(await txt(page, '.test-dry-person[data-person="Pat"]')) && /can’t open the doc/.test(await txt(page, '.test-dry-person[data-person="Sam"]')));
    check('…the birthdays: tonight would add Luca and correct Sam', /Tonight would add: Luca \(Dec 4\)/.test(await txt(page, '.test-dry-add') || '') && /Sam Jan 8 → Jan 9/.test(await txt(page, '.test-dry-fix') || '') && /1 already in Important Dates/.test(await txt(page, '.test-dry-bdays')));
    await click(page, '.test-dry-emails'); await wait(250);
    check('the parser lists recent emails, the first picked, and says which were already read', JSON.stringify(await page.$$eval('#tsprobe .test-dry-email', ns => ns.map(n => n.dataset.id))) === '["m1","m2","paste"]' && /already read/.test(await txt(page, '.test-dry-email[data-id="m1"]')) && await page.$eval('#tsprobe .test-dry-email[data-id="m1"]', n => n.getAttribute('aria-pressed')) === 'true');
    await click(page, '.test-dry-email[data-id="m2"]'); await click(page, '.test-dry-parse'); await wait(80);
    check('…reading one asks first (it uses Claude)', !!(await page.$('#tsprobe #tc-parse .test-cost')) && (await calls(page, 'test_email_parse')).length === 0);
    await click(page, '#tc-parse .test-cost-go'); await wait(250);
    check('…then reads the email picked and says what it would do', JSON.stringify((await calls(page, 'test_email_parse')).map(c => c.id)) === '["m2"]' && /would add the details to that itinerary item/.test(await txt(page, '.test-dry-parsed') || ''));
    await click(page, '.test-dry-email[data-id="paste"]'); await wait(80);
    check('…a pasted one needs some text first', !!(await page.$('#tsprobe .test-dry-paste')) && await page.$eval('#tsprobe .test-dry-parse', b => b.disabled));
    await click(page, '.test-dry-aria'); await wait(250);
    check('the ARIA round trip shows each step and when ARIA last ran', (await page.$$('#tsprobe .test-dry-step')).length === 4 && /Removed it/.test(await txt(page, '.test-dry-aria-out')) && /ARIA ran 6:52 AM/.test(await txt(page, '.test-dry-aria-health')));
    if (width === 390) check('no sideways scroll at phone width', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    check('no page errors', errs.length === 0, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
