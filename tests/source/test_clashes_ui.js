// #269: a clash on the Flags tab — its own group first, both sides, the You line, and ＋ Task that
// makes the suggested Task — over a stubbed server. Invented data.
const { chromium } = require('playwright');
const path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_PAGES_ROOT || process.env.VERA_ROOT || REPO;

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const wait = ms => new Promise(r => setTimeout(r, ms));

const FLAGS = [
  { id: 'F1', date: '2026-12-14', source: 'Clashes', flag: '💊 Invented-statin refill due Thu Dec 24, during Invented Chicago (Dec 19 – Jan 2)', reason: '🙋 You: Request the refill. Fix it by Fri Dec 18.', urgency: 'Medium', key: 'CLASH-refill-RX1-TRIP_C', due: '2026-12-18', auto: true, clears: 'Clears once one side moves, or it’s done.',
    clash: { a: { icon: '💊', text: 'Invented-statin refill due Thu Dec 24', area: 'Refills' }, b: { icon: '✈️', text: 'Invented Chicago, Dec 19 – Jan 2', area: 'Trips' }, you: 'Request the refill at Invented Pharmacy', task: { title: 'Refill Invented-statin before the trip', due: '2026-12-18' } } },
  { id: 'F2', date: '2026-12-14', source: 'Finance', flag: 'Invented other flag', reason: 'x', urgency: 'High', key: 'ai_x', due: '', auto: false, clears: '' },
];

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  for (const width of (process.env.VERA_CTL_FAST ? [390] : [390, 1280])) {
    const L = '@' + width;
    console.log('\nfull dashboard ' + L);
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.addInitScript(({ FLAGS }) => {
      try { localStorage.setItem('vera_url', 'https://vera.test/exec'); localStorage.setItem('vera_token', 't'); localStorage.setItem('vera_flag_groups', JSON.stringify({ clashes: true })); } catch (e) {}
      window.__calls = [];
      window.fetch = function(url) {
        let p = {}; try { const u = new URL(url); u.searchParams.forEach((v, k) => { p[k] = v; }); } catch (e) {}
        window.__calls.push(p);
        const a = p.action;
        const body = a === 'flags' ? { ok: true, flags: FLAGS } : a === 'tasks' ? { ok: true, tasks: [], doneThisWeek: [] }
          : a === 'status' ? { ok: true, activeFlags: 2, features: {} } : a === 'flag_to_task' ? { ok: true, id: 'TASK-9', created: true }
          : { ok: true, rows: [], items: [], tasks: [], flags: [], summaries: [] };
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
      };
    }, { FLAGS });
    await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Array.from(document.querySelectorAll('.tab-btn')).some(b => /Flags/.test(b.textContent)), null, { timeout: 15000 }).catch(() => {});
    await page.evaluate(() => { const b = Array.from(document.querySelectorAll('.tab-btn')).find(n => n.textContent.indexOf('Flags') !== -1); if (b) b.click(); });
    await wait(500);
    const head = await page.$('.flag-group[data-group="clashes"] .flag-group-head');
    if (head && (await head.getAttribute('aria-expanded')) !== 'true') { await head.click(); await wait(150); }
    const B = '.flag-card[data-flag="F1"]';
    const groups = await page.$$eval('.flag-group', ns => ns.map(n => n.dataset.group));
    check(L + ': the Clashes group comes first', groups[0] === 'clashes', groups.join());
    check(L + ': both sides, each with its area', (await page.$$eval(B + ' .clash-side', ns => ns.map(n => n.textContent))).join(' | ') === '💊 Invented-statin refill due Thu Dec 24Refills | ✈️ Invented Chicago, Dec 19 – Jan 2Trips');
    check(L + ': the You line', /🙋 You: Request the refill at Invented Pharmacy/.test(await page.$eval(B + ' .clash-you', n => n.textContent)));
    check(L + ': the reason isn’t repeated under it', !(await page.$(B + ' .flag-reason')));
    check(L + ': no more than 4 buttons in the main row', (await page.$$eval(B + ' .flag-actions > button', ns => ns.length)) <= 4);
    check(L + ': Resolve stays', !!(await page.$(B + ' .btn-resolve')));
    await page.evaluate(() => { window.__calls = []; });
    await page.click(B + ' .btn-clash-task'); await wait(200);
    const c1 = (await page.evaluate(() => window.__calls.filter(c => c.action === 'flag_to_task')))[0] || {};
    check(L + ': ＋ Task makes the suggested Task, due on the fix-by day, from this flag', c1.id === 'F1' && c1.task === 'Refill Invented-statin before the trip' && c1.dueDate === '2026-12-18', JSON.stringify(c1));
    check(L + ': …and says so', /Task added: .*The flag resolves when you tick it\./.test(await page.evaluate(() => document.body.innerText)));
    check(L + ': no sideways scroll', !(await page.evaluate(() => Array.from(document.querySelectorAll('.flag-card *')).some(n => n.getBoundingClientRect().right > window.innerWidth + 1))));
    check(L + ': no page errors', errs.length === 0, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  FAIL crashed: ' + (e && e.stack || e)); console.log('\n' + pass + ' passed, ' + (fail + 1) + ' failed'); process.exit(2); });
