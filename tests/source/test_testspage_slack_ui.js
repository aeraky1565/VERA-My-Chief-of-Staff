// Drives the REAL Tests page's release-2 folders — Slack & check-ins, Scheduled jobs — over a
// stubbed fetch, at phone and desktop widths. Invented data only.
//
// What matters: Overview groups emails, Slack and jobs, and a row opens the right folder; a
// test check-in is sent as a DM and the page waits for your tap, then shows the round trip
// (or says no tap came back); a test push says where it went and what the gate would do now;
// a job that won't run says "Won't run fully"; Check its steps now lists tonight's steps with
// how each went last night; the other jobs show as a table.
const { chromium } = require('playwright');
const path = require('path');
const ROOT = process.env.VERA_PAGES_ROOT || process.env.VERA_ROOT || path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const wait = ms => new Promise(r => setTimeout(r, ms));

const it = (key, group, title, lvl, why, fix, next, sched, extra) => Object.assign({ key, group, title, lvl, why: why || '', fix: fix || '', next: next || '', sched: sched || '', checks: [{ lvl: lvl === 'ok' ? 'ok' : lvl, text: why || 'All fine' }] }, extra || {});
const READY = { ok: true, day: '2026-12-09', checkedAt: '2026-12-09T11:05:00Z', auto: true, items: [
  it('morning', 'emails', 'Morning email', 'ok', '', '', 'tomorrow 7:00 AM', 'every day · 7:00 AM'),
  it('ci_morning', 'slack', 'Morning check-in', 'ok', '', '', 'tomorrow 6:30 AM', 'weekdays 6:30 AM · weekends 8:30 AM'),
  it('ci_evening', 'slack', 'Evening check-in', 'warn', 'Away mode is on until Dec 12: it’s held till you’re back', '', 'today 8:00 PM', 'every evening · 8:00 PM'),
  it('pushes', 'slack', 'Pushes', 'ok', '', '', 'as they come', 'act now · flags · movement · leaving home'),
  it('nightly', 'jobs', 'Nightly run', 'bad', 'Last night: Cut off (2026-12-08 23:00)', 'runlog', 'today 11:00 PM', 'every night · 11:00 PM'),
  it('jobs', 'jobs', 'Hourly · flight status · email · USPS · HOA', 'ok', '', '', '', 'through the day', { rows: [
    { fn: 'hourlyCheck', label: 'Hourly check', when: 'every hour', last: 'Done · 12-09 09:00', lvl: 'ok' },
    { fn: 'scanHoaWebsite_', label: 'HOA website scan', when: 'weekly', last: 'no run yet', lvl: 'ok' }] })] };

async function mount(page, opts) {
  await page.evaluate(({ READY, opts }) => {
    document.querySelectorAll('#root, .modal-overlay, #tsprobe').forEach(n => n.remove());
    window.__calls = []; window.__go = []; window.__tapped = false;
    window.fetch = (url) => { const q = new URL(url).searchParams, a = q.get('action'), o = {}; q.forEach((v, k) => { if (k !== 'token') o[k] = v; }); window.__calls.push(o);
      let body = { ok: true };
      if (a === 'tests_ready') body = READY;
      if (a === 'test_travel_trips') body = { ok: true, today: '2026-12-09', trips: [] };
      if (a === 'past_trips') body = { ok: true, trips: [] };
      if (a === 'test_checkin_send') body = opts.dmFail ? { ok: true, id: '777', where: 'logs', why: 'channel_not_found' } : { ok: true, id: '777', where: 'dm' };
      if (a === 'test_checkin_status') body = { ok: true, which: 'morning', reply: window.__tapped ? { at: '2026-12-09T14:21:00Z', label: '7 h' } : null };
      if (a === 'test_push_send') body = { ok: true, where: 'dm', gate: 'digest', gateWhy: 'quiet', words: 'A real one now would wait for tomorrow’s morning email (quiet hours).' };
      if (a === 'test_job_steps') body = { ok: true, last: { status: 'Cut off', started: '2026-12-08T23:00' }, steps: [
        { n: 'collect', off: '', last: 'ok' }, { n: 'carNightly_', off: 'career', last: 'off' }, { n: 'checkUpcomingEvents_', off: '', last: 'failed' }, { n: 'writePTOSnapshot_', off: '', last: 'skipped' }] };
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) }); };
    const host = document.createElement('div'); host.id = 'tsprobe'; host.style.padding = '12px'; document.body.appendChild(host);
    ReactDOM.createRoot(host).render(React.createElement(TestsPage, { apiUrl: 'https://vera.example.test/exec', apiToken: 'tok', go: s => window.__go.push(s) }));
  }, { READY, opts: opts || {} });
  await wait(350);
}
const txt = (page, sel) => page.evaluate(s => { const n = document.querySelector('#tsprobe ' + s); return n ? n.innerText.replace(/\s+/g, ' ').trim() : null; }, sel);
const click = (page, sel) => page.evaluate(s => { const n = document.querySelector('#tsprobe ' + s); if (!n) throw new Error('no ' + s); n.click(); }, sel);
const calls = (page, a) => page.evaluate(a => window.__calls.filter(c => c.action === a), a);

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  for (const width of [390, 1280]) {
    console.log('\nSlack & check-ins, Scheduled jobs @ ' + width + 'px');
    const page = await browser.newPage({ viewport: { width, height: 1400 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'domcontentloaded' });
    await mount(page);
    check('each folder with its worst dot (none when it has nothing to check)', JSON.stringify(await page.$$eval('#tsprobe .test-folder', ns => ns.map(n => n.dataset.f + ':' + ((n.querySelector('.test-dot') || {}).className || '').replace(/.*test-dot-/, '')))) === '["overview:","emails:ok","slack:warn","jobs:bad","conn:","dry:"]',
      JSON.stringify(await page.$$eval('#tsprobe .test-folder', ns => ns.map(n => n.dataset.f + ':' + ((n.querySelector('.test-dot') || {}).className || '')))));
    check('Overview groups emails, Slack and jobs', JSON.stringify(await page.$$eval('#tsprobe .test-group', ns => ns.map(n => n.dataset.g))) === '["emails","slack","jobs"]');
    await click(page, '.test-row[data-key="nightly"]'); await wait(300);
    check('a job’s row opens Scheduled jobs', /Scheduled jobs/.test(await txt(page, '.test-folder[aria-selected="true"]') || '') && !!(await page.$('#tsprobe #tc-nightly')));
    const nv = await txt(page, '#tc-nightly .test-verdict');
    check('…a job that won’t run fully says so, with the Run log link', /Won’t run fully/.test(nv) && /Cut off/.test(nv) && /Fix it in Run log/.test(nv), nv);
    await click(page, '.test-job-steps'); await wait(250);
    check('Check its steps now lists tonight’s steps, how each went', /4 steps · 1 fine · 1 failed · 1 skipped · 1 off/.test(await txt(page, '.test-steps-sum') || '') && JSON.stringify(await page.$$eval('#tsprobe .test-step', ns => ns.map(n => n.dataset.last))) === '["ok","off","failed","skipped"]');
    check('…a switched-off step names its feature', /career is off/.test(await txt(page, '.test-step[data-last="off"]') || ''));
    check('the other jobs, as a table', JSON.stringify(await page.$$eval('#tsprobe .test-job-row', ns => ns.map(n => n.dataset.fn))) === '["hourlyCheck","scanHoaWebsite_"]' && /Done · 12-09 09:00/.test(await txt(page, '.test-job-row[data-fn="hourlyCheck"]')));

    await click(page, '.test-folder[data-f="slack"]'); await wait(200);
    check('Slack says every test is a DM to you, and a tap records nothing', /DM marked 🧪 TEST/.test(await txt(page, '.test-slack') || '') && /a tap records nothing/.test(await txt(page, '.test-slack')));
    check('…the evening check-in is held while away', /Ready, with one thing to know/.test(await txt(page, '#tc-ci_evening .test-verdict') || '') && /held till you’re back/.test(await txt(page, '#tc-ci_evening .test-verdict')));
    await click(page, '#tc-ci_morning .test-ci-send'); await wait(200);
    check('a test check-in is sent, and the page waits for your tap', JSON.stringify((await calls(page, 'test_checkin_send')).map(c => c.which)) === '["morning"]' && /Waiting for your tap/.test(await txt(page, '#tc-ci_morning .test-ci-wait') || '') && /Sent to you as a DM/.test(await txt(page, '#tc-ci_morning .test-ci-wait')));
    await page.evaluate(() => { window.__tapped = true; }); await wait(4600);
    const done = await txt(page, '#tc-ci_morning .test-ci-done');
    check('…when you tap, the round trip shows, and says nothing was logged', /Round trip ✓/.test(done || '') && /You tapped “7 h”/.test(done) && /Nothing was logged/.test(done), done);
    check('…and it stops asking', (await calls(page, 'test_checkin_status')).length >= 1 && await page.evaluate(() => new Promise(r => { const n = window.__calls.length; setTimeout(() => r(window.__calls.length === n), 4500); })));
    await click(page, '#tc-ci_evening .test-ci-send'); await wait(200);
    await click(page, '#tc-ci_evening .test-ci-stop'); await wait(100);
    check('Stop waiting stops it', !(await page.$('#tsprobe #tc-ci_evening .test-ci-wait')));
    await click(page, '.test-push-kind[data-kind="move"]'); await click(page, '.test-push-send'); await wait(250);
    const ps = await txt(page, '#tc-pushes .test-push-sent');
    check('a test push goes to you, and says what the gate would do now', JSON.stringify((await calls(page, 'test_push_send')).map(c => c.kind)) === '["move"]' && /Sent to you as a DM/.test(ps || '') && /would wait for tomorrow’s morning email \(quiet hours\)/.test(ps), ps);
    if (width === 390) check('no sideways scroll at phone width', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    check('no page errors', errs.length === 0, errs.join(' | '));

    await mount(page, { dmFail: true });
    await click(page, '.test-folder[data-f="slack"]'); await wait(200);
    await click(page, '#tc-ci_morning .test-ci-send'); await wait(200);
    check('a DM Slack won’t open falls back to #vera-logs, and says why', /Couldn’t DM you \(channel_not_found\), so it went to #vera-logs/.test(await txt(page, '#tc-ci_morning .test-ci-wait') || ''));
    await click(page, '#tc-ci_morning .test-ci-stop');
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
