// Drives the REAL System › Checks › Tests page (TestsPage) and the Home tab's "won't go out"
// line and bottom-bar dot, over a stubbed fetch, at phone and desktop widths. Invented data.
//
// What matters: it opens on Overview with a dot, the next time and the one reason per email;
// a row opens its card under Emails; each card says Ready / Won't go out with its checklist
// and a link to fix it; Refresh now runs the checks again; the morning email and the weekend
// memo send a TEST to you; a test that calls Claude asks first, one that doesn't just sends;
// Home shows a red dot and one line only while something won't go out.
const { chromium } = require('playwright');
const path = require('path');
const ROOT = process.env.VERA_PAGES_ROOT || process.env.VERA_ROOT || path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const wait = ms => new Promise(r => setTimeout(r, ms));

const item = (key, title, lvl, why, fix, next, sched, checks) => ({ key, title, lvl, why: why || '', fix: fix || '', next: next || '', sched: sched || '', checks: checks || [{ lvl: 'ok', text: 'Its trigger is set' }] });
const READY = { ok: true, day: '2026-12-09', checkedAt: '2026-12-09T11:05:00Z', auto: true, items: [
  item('morning', 'Morning email', 'ok', '', '', 'tomorrow 7:00 AM', 'every day · 7:00 AM'),
  item('memo', 'Weekend memo', 'bad', 'Notifications › Weekend memo is Off', 'notifications', 'Wed Dec 16, 8:00 AM', 'Wednesdays · 8:00 AM', [{ lvl: 'ok', text: 'It runs from the hourly check' }, { lvl: 'bad', text: 'Notifications › Weekend memo is Off', fix: 'notifications' }]),
  item('travel', 'Travel day email', 'ok', '', '', 'Dec 22 · Chicago', 'each morning of a trip'),
  item('pre', 'Pre-trip emails', 'warn', 'Only 12 emails left in today’s quota', '', 'Dec 20 · Chicago', '48 h before · the night before'),
  item('post', 'Post-trip emails', 'ok', '', '', '', 'the day after · two days after')] };
// Two things you switched off yourself (#tests: grey, never an alert) and the rest ready.
const OFF = Object.assign({}, READY, { items: [
  item('morning', 'Morning email', 'ok', '', '', 'tomorrow 7:00 AM', 'every day · 7:00 AM'),
  item('memo', 'Weekend memo', 'off', 'Notifications › Weekend memo is Off', 'notifications', 'Wed Dec 16, 8:00 AM', 'Wednesdays · 8:00 AM', [{ lvl: 'ok', text: 'It runs from the hourly check' }, { lvl: 'off', text: 'Notifications › Weekend memo is Off', fix: 'notifications' }]),
  item('travel', 'Travel day email', 'off', 'Notifications › Travel day briefing is Off', 'notifications', '', 'each morning of a trip', [{ lvl: 'off', text: 'Notifications › Travel day briefing is Off', fix: 'notifications' }]),
  item('pre', 'Pre-trip emails', 'ok', '', '', 'Dec 20 · Chicago', '48 h before · the night before'),
  item('post', 'Post-trip emails', 'ok', '', '', '', 'the day after · two days after')] });
const GREEN = Object.assign({}, READY, { auto: false, items: READY.items.map(i => Object.assign({}, i, { lvl: 'ok', why: '', fix: '' })) });

async function boot(page) {
  await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'domcontentloaded' });
}
async function mount(page, ready, refreshed, comp) {
  await page.evaluate(({ ready, refreshed, comp }) => {
    document.querySelectorAll('#root, .modal-overlay, #tsprobe').forEach(n => n.remove());
    window.__calls = []; window.__go = []; window.__opened = 0;
    if (typeof TR_ALERT_ !== 'undefined') { TR_ALERT_.p = null; TR_ALERT_.d = null; }
    if (!window.__lsn) { window.__lsn = 1; window.addEventListener('vera-open-tests', () => { window.__opened++; }); }
    window.fetch = (url) => { const q = new URL(url).searchParams, a = q.get('action'), o = {}; q.forEach((v, k) => { if (k !== 'token') o[k] = v; }); window.__calls.push(o);
      let body = { ok: true };
      if (a === 'tests_ready') body = q.get('refresh') === '1' ? refreshed : ready;
      if (a === 'test_travel_trips') body = { ok: true, today: '2026-12-09', trips: [] };
      if (a === 'past_trips') body = { ok: true, trips: [] };
      if (a === 'test_morning_send') body = q.get('edition') === 'away' ? { ok: true, subject: 'TEST · 🏝️ While you’re away', away: true } : { ok: true, subject: 'TEST · ☀️ Wednesday, Dec 9: 2 things need you' };
      if (a === 'test_memo_send') body = { ok: true, subject: 'TEST · VERA: Weekend Memo' };
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) }); };
    const host = document.createElement('div'); host.id = 'tsprobe'; host.style.padding = '12px'; document.body.appendChild(host);
    const P = { apiUrl: 'https://vera.example.test/exec', apiToken: 'tok' };
    if (comp === 'home') ReactDOM.createRoot(host).render(React.createElement('div', null, React.createElement(TestsHomeLine, P), React.createElement(FullBottomBar, Object.assign({ active: 'flags', onGo: () => {}, flagCount: 0, overdue: 0 }, P))));
    else ReactDOM.createRoot(host).render(React.createElement(TestsPage, Object.assign({ go: s => window.__go.push(s) }, P)));
  }, { ready, refreshed, comp });
  await wait(350);
}
const txt = (page, sel) => page.evaluate(s => { const n = document.querySelector('#tsprobe ' + s); return n ? n.innerText.replace(/\s+/g, ' ').trim() : null; }, sel);
const click = (page, sel) => page.evaluate(s => { const n = document.querySelector('#tsprobe ' + s); if (!n) throw new Error('no ' + s); n.click(); }, sel);
const calls = (page, a) => page.evaluate(a => window.__calls.filter(c => c.action === a), a);

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  for (const width of [390, 1280]) {
    console.log('\nthe Tests page @ ' + width + 'px');
    const page = await browser.newPage({ viewport: { width, height: 1400 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await boot(page);
    await mount(page, READY, GREEN);
    check('it opens on Overview', /Overview/.test(await txt(page, '.test-folder[aria-selected="true"]') || ''));
    check('…the Emails folder carries the worst dot (red)', !!(await page.$('#tsprobe .test-folder[data-f="emails"] .test-dot-bad')));
    check('…the counts', /3 ready/.test(await txt(page, '.test-overview') || '') && /1 to know/.test(await txt(page, '.test-overview')) && /1 won’t go out/.test(await txt(page, '.test-overview')));
    check('…checked this morning on its own, and free', /Checked automatically this morning at/.test(await txt(page, '.test-checked') || '') && /These checks are free/.test(await txt(page, '.test-overview')));
    const rows = await page.$$eval('#tsprobe .test-row', ns => ns.map(n => n.dataset.key + ':' + n.dataset.lvl));
    check('a row per email, in order, with its state', JSON.stringify(rows) === '["morning:ok","memo:bad","travel:ok","pre:warn","post:ok"]', JSON.stringify(rows));
    const memo = await txt(page, '.test-row[data-key="memo"]');
    check('a red row says why and when', /Won’t go out: Notifications › Weekend memo is Off/.test(memo) && /next: Wed Dec 16, 8:00 AM/.test(memo), memo);
    check('a green row says when it goes', /every day · 7:00 AM/.test(await txt(page, '.test-row[data-key="morning"]')) && /next: tomorrow 7:00 AM/.test(await txt(page, '.test-row[data-key="morning"]')));

    await click(page, '.test-row[data-key="memo"]'); await wait(300);
    check('a row opens its card under Emails', /Emails/.test(await txt(page, '.test-folder[aria-selected="true"]') || '') && !!(await page.$('#tsprobe #tc-memo')));
    const v = await txt(page, '#tc-memo .test-verdict');
    check('…the card says it won’t go out, why, and where to fix it', /Won’t go out/.test(v) && /Weekend memo is Off/.test(v) && /Fix it in Notifications/.test(v), v);
    check('…with the checklist open', await page.$eval('#tsprobe #tc-memo details.test-checks', d => d.open) && /1 of 2 checks needs a look/.test(v));
    await click(page, '#tc-memo .test-fix');
    check('…and the link opens Notifications', JSON.stringify(await page.evaluate(() => window.__go)) === '["notifications"]');
    check('a ready card reads Ready, with its next time, its checklist folded', /Ready · next: tomorrow 7:00 AM/.test(await txt(page, '#tc-morning .test-verdict') || '') && !(await page.$eval('#tsprobe #tc-morning details.test-checks', d => d.open)));
    check('a warning reads ready, with the one thing to know', /Ready, with one thing to know/.test(await txt(page, '#tc-pre .test-verdict') || '') && /12 emails left/.test(await txt(page, '#tc-pre .test-verdict')));

    await click(page, '.test-memo-send'); await wait(80);
    check('the memo test asks first (it uses Claude) and sends nothing yet', /costs a little/.test(await txt(page, '#tc-memo .test-cost') || '') && (await calls(page, 'test_memo_send')).length === 0);
    await click(page, '#tc-memo .test-cost-no'); await wait(50);
    check('…Cancel sends nothing', !(await page.$('#tsprobe #tc-memo .test-cost')) && (await calls(page, 'test_memo_send')).length === 0);
    await click(page, '.test-memo-send'); await click(page, '#tc-memo .test-cost-go'); await wait(250);
    const ms = await txt(page, '#tc-memo .test-sent');
    check('…Go ahead sends it to you, and says the real one still won’t go out', (await calls(page, 'test_memo_send')).length === 1 && /Sent at .* to you/.test(ms) && /TEST · VERA: Weekend Memo/.test(ms) && /real one still won’t go out/.test(ms), ms);

    await click(page, '.test-me-send'); await wait(80);
    check('the morning email (today’s) asks first too', !!(await page.$('#tsprobe #tc-morning .test-cost')));
    await click(page, '#tc-morning .test-cost-go'); await wait(250);
    check('…then sends today’s edition to you', JSON.stringify((await calls(page, 'test_morning_send')).map(c => c.edition)) === '["today"]' && /TEST · ☀️ Wednesday/.test(await txt(page, '#tc-morning .test-sent') || ''));
    await click(page, '.test-me-ed[data-ed="away"]'); await click(page, '.test-me-send'); await wait(250);
    check('the away edition uses no AI: it sends without asking', JSON.stringify((await calls(page, 'test_morning_send')).map(c => c.edition)) === '["today","away"]' && /While you’re away/.test(await txt(page, '#tc-morning .test-sent') || ''));

    await click(page, '.test-folder[data-f="overview"]'); await wait(100);
    await click(page, '.test-refresh'); await wait(300);
    check('Refresh now runs the checks again', (await calls(page, 'tests_ready')).some(c => c.refresh === '1') && !(await page.$('#tsprobe .test-row[data-lvl="bad"]')) && /^Checked at/.test(await txt(page, '.test-checked') || ''));
    if (width === 390) check('no sideways scroll at phone width', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    check('no page errors', errs.length === 0, errs.join(' | '));

    console.log('\nHome @ ' + width + 'px');
    await mount(page, READY, GREEN, 'home');
    const line = await txt(page, '.tests-home-line');
    check('Home says what won’t go out, in one line', /1 scheduled thing won’t go out or run: Weekend memo/.test(line || '') && /Open Tests/.test(line), line);
    check('…and the Home tab carries a red dot', !!(await page.$('#tsprobe [data-bar="home"] .full-bar-dot')) && !(await page.$('#tsprobe [data-bar="flags"] .full-bar-dot')));
    check('…from one shared read', (await calls(page, 'tests_ready')).length === 1, JSON.stringify(await calls(page, 'tests_ready')));
    await click(page, '.tests-home-line');
    check('…the line opens the Tests page', await page.evaluate(() => window.__opened) === 1);
    await mount(page, GREEN, GREEN, 'home');
    check('all ready: no line, no dot', !(await page.$('#tsprobe .tests-home-line')) && !(await page.$('#tsprobe .full-bar-dot')));
    await mount(page, OFF, OFF, 'home');
    check('only things you turned off: no Home line and no red dot', !(await page.$('#tsprobe .tests-home-line')) && !(await page.$('#tsprobe .full-bar-dot')));

    console.log('\nSwitched off by you @ ' + width + 'px');
    await mount(page, OFF, OFF);
    const ov = await txt(page, '.test-overview') || '';
    check('the counts keep them apart: "2 off", nothing "won’t go out"', /2 off/.test(ov) && /3 ready/.test(ov) && !/won’t go out/.test(ov), ov);
    check('…a grey row that says Off and why, not red', await page.$eval('#tsprobe .test-row[data-key="memo"]', n => n.dataset.lvl) === 'off' && /Off: Notifications › Weekend memo is Off/.test(await txt(page, '.test-row[data-key="memo"]')) && !!(await page.$('#tsprobe .test-row[data-key="memo"] .test-dot-off')) && !(await page.$('#tsprobe .test-dot-bad')));
    check('…and the Emails folder isn’t red', !(await page.$('#tsprobe .test-folder[data-f="emails"] .test-dot-bad')) && !!(await page.$('#tsprobe .test-folder[data-f="emails"] .test-dot-ok')));
    await click(page, '.test-row[data-key="memo"]'); await wait(300);
    const ov2 = await txt(page, '#tc-memo .test-verdict') || '';
    check('…its card says Off, you turned it off, with the way back, the checklist folded', /Off · you turned it off/.test(ov2) && /Turn it on in Notifications/.test(ov2) && !/Won’t go out/.test(ov2) && !(await page.$eval('#tsprobe #tc-memo details.test-checks', d => d.open)), ov2);
    await click(page, '.test-memo-send'); await click(page, '#tc-memo .test-cost-go'); await wait(250);
    check('…a TEST still goes, and says the real one is off', /real one is off: Notifications › Weekend memo is Off/.test(await txt(page, '#tc-memo .test-sent') || ''));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
