// #269 step 2: the Ahead page in the full dashboard over a stubbed server — Week, Decisions,
// deciding with a note, the next step as a Task, Ask me tomorrow, Good call?, Swap and Block, and
// the Home card. Invented data throughout.
const { chromium } = require('playwright');
const path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_PAGES_ROOT || process.env.VERA_ROOT || REPO;

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const wait = ms => new Promise(r => setTimeout(r, ms));
const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const add = n => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
const TODAY = add(0);

const DEC = [
  { key: 'return|PP1|' + add(4), kind: 'return', title: 'Keep or return Invented headphones', deadline: add(4), days: 4, options: ['Keep it', 'Return it'], from: 'Planned purchases' },
  { key: 'contract|con_1|x', kind: 'contract', title: 'Invented lease: renew or give notice', deadline: add(17), days: 17, options: ['Renew', 'Give notice', 'Not sure yet'], from: 'Contracts' },
];
const AHEAD = { ok: true, today: TODAY, decisions: DEC, counts: { decisions: 1, clashes: 1, promises: 1 },
  week: { decisions: [DEC[0]], clashes: [{ id: 'F9', flag: '💊 Invented refill due, during Invented Chicago', due: add(3) }], promises: [{ id: 'T1', text: 'Send Sam the photos', due: add(4) }],
    priorities: [{ text: 'Sort the clash: Invented refill', kind: 'clash', by: add(3) }, { text: 'Decide: Keep or return Invented headphones', kind: 'decide', by: add(4) },
                 { text: 'Keep a promise: Send Sam the photos', kind: 'promise', by: add(4) }, { text: 'Invented fourth priority', kind: 'task', by: add(5) }],
    glance: { meetings: 9, busiest: 'Tue', bills: 2, trips: ['Invented Chicago Sat'] } },
  log: [{ id: 'DEC-1', title: 'Invented CD matures', choice: 'Roll it over', note: 'rates look good', decided: add(-35), goodCall: '', askGoodCall: true }] };

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  for (const width of (process.env.VERA_CTL_FAST ? [390] : [390, 1280])) {
    const L = '@' + width;
    console.log('\nfull dashboard ' + L);
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.addInitScript(({ AHEAD }) => {
      try { localStorage.setItem('vera_url', 'https://vera.test/exec'); localStorage.setItem('vera_token', 't'); } catch (e) {}
      window.__calls = [];
      window.fetch = function(url) {
        let p = {}; try { const u = new URL(url); u.searchParams.forEach((v, k) => { p[k] = v; }); } catch (e) {}
        window.__calls.push(p);
        const a = p.action;
        const body = a === 'ahead' ? AHEAD : a === 'flags' ? { ok: true, flags: [] } : a === 'tasks' ? { ok: true, tasks: [], doneThisWeek: [] } : a === 'status' ? { ok: true, activeFlags: 0, features: {} }
          : a === 'ahead_decide' ? (p.later === '1' ? { ok: true, later: true, next: null } : { ok: true, next: { title: 'Return Invented headphones', due: AHEAD.decisions[0].deadline } })
          : a === 'add_task' ? { ok: true, id: 'TASK-1' } : a === 'ahead_block' ? { ok: true } : a === 'ahead_good_call' ? { ok: true }
          : { ok: true, rows: [], items: [], tasks: [], flags: [], summaries: [] };
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
      };
    }, { AHEAD });
    await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.ahead-card', { timeout: 15000 }).catch(() => {});
    const calls = a => page.evaluate(x => window.__calls.filter(c => c.action === x), a);
    check(L + ': the Home card shows the counts', /🧭 Ahead · 1 decision this week · 1 clash · 1 promise open →/.test(await page.$eval('.ahead-card', n => n.textContent).catch(() => '')));
    await page.click('.ahead-card'); await page.waitForSelector('.ahead-view', { timeout: 5000 }).catch(() => {});
    check(L + ': it opens the Ahead page, on Week', !!(await page.$('.ahead-view .ah-week')));
    const secs = await page.$$eval('.ah-week .ah-sec', ns => ns.map(n => n.className.replace('ah-sec ', '')));
    check(L + ': Week: decisions, clashes, promises, priorities, the glance — in that order', secs.join() === 'ah-sec-dec,ah-sec-clash,ah-sec-prom,ah-sec-pri,ah-sec-glance', secs.join());
    check(L + ': 3 priorities, each with Block', (await page.$$('.ah-pri')).length === 3 && (await page.$$('.ah-pri .ah-block')).length === 3);
    await page.click('.ah-swap'); await wait(80);
    check(L + ': Swap shows the next ones', /Invented fourth priority/.test(await page.$eval('.ah-sec-pri', n => n.textContent)));
    await page.click('.ah-pri .ah-block'); await wait(150);
    const b = (await calls('ahead_block'))[0] || {};
    check(L + ': Block puts it on the calendar for a day before it’s due', b.title === 'Invented fourth priority' && b.date === add(4) && b.minutes === '30', JSON.stringify(b));
    check(L + ': the glance reads as a sentence', /9 meetings · Tue is the busiest · 2 bills due · leaving: Invented Chicago Sat/.test(await page.$eval('.ah-sec-glance', n => n.textContent)));
    // Decide, with a note; then the next step.
    await page.click('.ah-sec-dec .ah-decide'); await wait(60);
    await page.fill('.ah-sec-dec .ah-note', 'Invented: it doesn’t fit');
    await page.click('.ah-sec-dec .ah-opt:nth-child(2)'); await wait(200);
    const d = (await calls('ahead_decide'))[0] || {};
    check(L + ': a choice is one tap, with the note', d.key === DEC[0].key && d.choice === 'Return it' && d.note === 'Invented: it doesn’t fit', JSON.stringify(d));
    check(L + ': VERA offers the next step as a Task', /＋ Task: Return Invented headphones/.test(await page.$eval('.ah-next', n => n.textContent).catch(() => '')));
    await page.click('.ah-next-task'); await wait(200);
    const t = (await calls('add_task'))[0] || {};
    check(L + ': …which makes it, due on the decide-by day', t.task === 'Return Invented headphones' && t.dueDate === DEC[0].deadline, JSON.stringify(t));
    // Decisions tab: Ask me tomorrow, the log, Good call?
    await page.click('.ah-tab:nth-child(2)'); await wait(100);
    check(L + ': Decisions lists both, soonest first', (await page.$$eval('.ah-decisions .ah-dec', ns => ns.map(n => n.dataset.key))).join() === DEC.map(x => x.key).join());
    await page.click('.ah-decisions .ah-dec:nth-child(3) .ah-decide').catch(() => page.click('.ah-decisions .ah-dec:last-child .ah-decide')); await wait(60);
    await page.click('.ah-decisions .ah-later'); await wait(200);
    check(L + ': Ask me tomorrow sends later', (await calls('ahead_decide')).some(c => c.later === '1' && c.key === 'contract|con_1|x'));
    check(L + ': the log shows the choice and the note', /Roll it over · Invented CD matures · “rates look good”/.test(await page.$eval('.ah-log', n => n.textContent)));
    await page.click('.ah-good-yes'); await wait(150);
    check(L + ': Good call? 👍 is saved', (await calls('ahead_good_call')).some(c => c.id === 'DEC-1' && c.good === 'yes'));
    check(L + ': no sideways scroll', !(await page.evaluate(() => Array.from(document.querySelectorAll('.ahead-view *')).some(n => n.getBoundingClientRect().right > window.innerWidth + 1))));
    check(L + ': no page errors', errs.length === 0, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  FAIL crashed: ' + (e && e.stack || e)); console.log('\n' + pass + ' passed, ' + (fail + 1) + ' failed'); process.exit(2); });
