// #280: a trip details flag is answered on its card in the full dashboard — the kind of trip, one
// box per question, Save to the trip and Not needed — over a stubbed server. Invented data.
const { chromium } = require('playwright');
const path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_PAGES_ROOT || process.env.VERA_ROOT || REPO;

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const wait = ms => new Promise(r => setTimeout(r, ms));

const FLAGS = [
  { id: 'F1', date: '2026-12-14', source: 'Travel', flag: 'Invented Boston (Jan 12 – Jan 14): what’s this trip for?', reason: 'What kind of trip is it?', urgency: 'Medium', key: 'TRIPINFO|TRIP-B', due: '', auto: true, clears: 'Clears once you answer or mark it Not needed.',
    tripInfo: { label: 'Invented Boston', kinds: ['Working Trip', 'Business Trip', 'Family Trip'], qs: [{ id: 'notes', q: 'What’s it for? Who you’re seeing, and anything already planned.' }] } },
  { id: 'F2', date: '2026-12-14', source: 'Travel', flag: 'Invented Chicago (Dec 13 – Jan 2): 1 thing VERA doesn’t know', reason: 'Whose baby?', urgency: 'Medium', key: 'TRIPINFO|TRIP-C', due: '', auto: true, clears: '',
    tripInfo: { label: 'Invented Chicago', qs: [{ id: 'baby', q: 'Whose baby, and when is it due?' }] } },
];

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  for (const width of (process.env.VERA_CTL_FAST ? [390] : [390, 1280])) {
    const L = '@' + width;
    console.log('\nfull dashboard ' + L);
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.addInitScript(({ FLAGS }) => {
      try { localStorage.setItem('vera_url', 'https://vera.test/exec'); localStorage.setItem('vera_token', 't'); localStorage.setItem('vera_flag_groups', JSON.stringify({ travel: true })); } catch (e) {}
      window.__calls = [];
      window.fetch = function(url) {
        let p = {}; try { const u = new URL(url); u.searchParams.forEach((v, k) => { p[k] = v; }); } catch (e) {}
        window.__calls.push(p);
        const a = p.action;
        const body = a === 'flags' ? { ok: true, flags: FLAGS } : a === 'tasks' ? { ok: true, tasks: [], doneThisWeek: [] }
          : a === 'status' ? { ok: true, activeFlags: 2, features: {} } : a === 'trip_details_save' ? { ok: true, left: 0, notes: 'x', context: 'Working Trip' }
          : { ok: true, rows: [], items: [], tasks: [], flags: [], summaries: [] };
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
      };
    }, { FLAGS });
    await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Array.from(document.querySelectorAll('.tab-btn')).some(b => /Flags/.test(b.textContent)), null, { timeout: 15000 }).catch(() => {});
    await page.evaluate(() => { const b = Array.from(document.querySelectorAll('.tab-btn')).find(n => n.textContent.indexOf('Flags') !== -1); if (b) b.click(); });
    await wait(500);
    const head = await page.$('.flag-group[data-group="travel"] .flag-group-head');
    if (head && (await head.getAttribute('aria-expanded')) !== 'true') { await head.click(); await wait(150); }
    const B = '.flag-card[data-flag="F1"]', C = '.flag-card[data-flag="F2"]';
    const calls = () => page.evaluate(() => window.__calls.filter(c => c.action === 'trip_details_save'));
    check(L + ': the card asks the kind of trip, with a chip each', (await page.$$eval(B + ' .trip-kind', ns => ns.map(n => n.textContent))).join() === 'Working Trip,Business Trip,Family Trip');
    check(L + ': …and has a box for each question', (await page.$$eval(B + ' .trip-answer', ns => ns.map(n => n.dataset.q))).join() === 'notes');
    check(L + ': Save to the trip and Not needed instead of Resolve', !!(await page.$(B + ' .btn-trip-save')) && !!(await page.$(B + ' .btn-trip-skip')) && !(await page.$(B + ' .btn-resolve')));
    check(L + ': Save waits for an answer', await page.$eval(B + ' .btn-trip-save', n => n.disabled));
    check(L + ': no more than 4 buttons in the main row', (await page.$$eval(B + ' .flag-actions > button', ns => ns.length)) <= 4);
    await page.click(B + ' .trip-kind:nth-child(1)'); await wait(50);
    check(L + ': a picked kind shows as picked', (await page.$eval(B + ' .trip-kind:nth-child(1)', n => n.getAttribute('aria-pressed'))) === 'true');
    await page.fill(B + ' .trip-answer[data-q="notes"]', 'Invented: a client workshop, Tue–Wed');
    await page.click(B + ' .btn-trip-save'); await wait(200);
    const c1 = (await calls())[0] || {};
    check(L + ': Save sends the kind and the answers', c1.id === 'TRIPINFO|TRIP-B' && c1.kind === 'Working Trip' && JSON.parse(c1.answers || '{}').notes === 'Invented: a client workshop, Tue–Wed', JSON.stringify(c1));
    check(L + ': …and says where it went', /Saved to the trip/.test(await page.evaluate(() => document.body.innerText)));
    check(L + ': a question from another feature: no kind chips, its own box', !(await page.$(C + ' .trip-kind')) && (await page.$$eval(C + ' .trip-answer', ns => ns.map(n => n.dataset.q))).join() === 'baby');
    await page.evaluate(() => { window.__calls = []; });
    await page.click(C + ' .btn-trip-skip'); await wait(200);
    const c2 = (await calls())[0] || {};
    check(L + ': Not needed sends skip', c2.id === 'TRIPINFO|TRIP-C' && c2.skip === '1', JSON.stringify(c2));
    check(L + ': no sideways scroll', !(await page.evaluate(() => Array.from(document.querySelectorAll('.flag-card *')).some(n => n.getBoundingClientRect().right > window.innerWidth + 1))));
    check(L + ': no page errors', errs.length === 0, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  FAIL crashed: ' + (e && e.stack || e)); console.log('\n' + pass + ' passed, ' + (fail + 1) + ' failed'); process.exit(2); });
