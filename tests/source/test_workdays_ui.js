// Office or home days on the full dashboard (Dec 30): the Home box (Today + Did you go?, hidden while
// away) and the PTO page strip (weeks, planned vs confirmed, locked away days, tap to change, the count,
// your usual week, the month). On the real page at phone and desktop width. Every date is invented.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const ROOT = process.env.VERA_PAGES_ROOT || process.env.VERA_ROOT || path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const wait = ms => new Promise(r => setTimeout(r, ms));
const APP = fs.readFileSync(path.join(ROOT, 'docs/app.js'), 'utf8'), LITE = fs.readFileSync(path.join(ROOT, 'docs/dashboard-lite.html'), 'utf8');
console.log('\nthe wiring');
check('Home shows the box under the Ramadan card; the PTO page (Ahmed) shows the strip; not on lite',
  APP.indexOf("React.createElement(RamadanCard,{apiUrl:apiUrl,apiToken:apiToken}),React.createElement(OfficeTodayBox,{apiUrl:apiUrl,apiToken:apiToken})") !== -1
  && APP.indexOf("ptoCur==='ahmed'&&ahView==='office'&&React.createElement(OfficeDaysCard,{apiUrl:apiUrl,apiToken:apiToken})") !== -1 && !/OfficeTodayBox|OfficeDaysCard/.test(LITE));
const pad = n => String(n).padStart(2, '0'), now = new Date(2027, 0, 6, 12), iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const addD = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const mon = addD(now, -((now.getDay() + 6) % 7)), TODAY = iso(now);
const day = (d, plan, o) => Object.assign({ date: iso(d), plan, actual: '', confirmed: '', source: 'usual', place: '', eventId: 'e' }, o || {});
const wk = (start, list) => ({ start: iso(start), days: list, count: { done: list.filter(x => x.actual === 'office').length, planned: list.filter(x => !x.actual && x.plan === 'office').length, goal: 3, met: true } });
const W0 = [day(mon, 'home', { actual: 'home', confirmed: 'yes' }), day(addD(mon, 1), 'office', { actual: 'office', confirmed: 'yes' }), day(addD(mon, 2), 'office'), day(addD(mon, 3), 'office'), day(addD(mon, 4), 'home')];
const W1 = [day(addD(mon, 7), 'home'), day(addD(mon, 8), 'office'), day(addD(mon, 9), 'office'), day(addD(mon, 10), 'off', { actual: 'off', confirmed: 'auto', source: 'pto' }), day(addD(mon, 11), 'remote', { actual: 'remote', confirmed: 'auto', source: 'trip', place: 'Lisbon' })];
const WP = [day(addD(mon, -7), 'home', { actual: 'home', confirmed: 'yes' }), day(addD(mon, -6), 'office', { actual: 'office', confirmed: 'yes' }), day(addD(mon, -5), 'office', { actual: 'office', confirmed: 'yes' }), day(addD(mon, -4), 'office', { actual: 'office', confirmed: 'yes' }), day(addD(mon, -3), 'home', { actual: 'home', confirmed: 'yes' })];
const BASE = { ok: true, start: '2026-01-01', today: day(now, 'office'), ask: true, away: false, hasOffice: true, goal: 3, usual: ['tue', 'wed', 'thu'], month: { office: 6, home: 4, remote: 0, off: 1 }, monthLabel: TODAY.slice(0, 7),
  pending: [day(addD(now, -1), 'office'), day(addD(now, -2), 'home')], weeks: [wk(addD(mon, -7), WP), wk(mon, W0), wk(addD(mon, 7), W1)] };
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  for (const width of [390, 1280]) {
    const L = 'full ' + width; console.log('\n' + L + 'px');
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.clock.setFixedTime(now);   // a fixed Wednesday, so "this week" never depends on the day the test runs
    await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof OfficeDaysCard === 'function', null, { timeout: 15000 }).catch(() => {});
    const mount = async (comp, data) => page.evaluate(([comp, data]) => {
      window.__posts = []; window.__said = []; window.__data = data;
      window.sfSay_ = o => window.__said.push(o.msg);
      window.apiGet = (u, t, p) => Promise.resolve(p.action === 'work_days' ? JSON.parse(JSON.stringify(window.__data)) : { ok: false });
      window.apiPost = (u, t, b) => { window.__posts.push(JSON.parse(JSON.stringify(b))); return Promise.resolve({ ok: true, saved: 'Saved: ' + b.action }); };
      document.querySelectorAll('#odprobe').forEach(n => n.remove());
      const host = document.createElement('div'); host.id = 'odprobe'; host.style.padding = '0 12px'; document.body.prepend(host);
      ReactDOM.createRoot(host).render(React.createElement(window[comp], { apiUrl: 'https://vera.test/exec', apiToken: 't' }));
    }, [comp, data]).then(() => wait(400));
    const txt = sel => page.$eval('#odprobe ' + sel, n => n.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');
    const click = sel => page.evaluate(sel => { const n = document.querySelector('#odprobe ' + sel); if (n) n.click(); return !!n; }, sel);
    const last = () => page.evaluate(() => window.__posts.slice(-1)[0]);

    await mount('OfficeTodayBox', BASE);
    check(L + ': Home: Today with the plan, and Yes, office / Home today', /^Today · /.test(await txt('.od-ask')) && /Planned: 🏢 Office/.test(await txt('.od-ask')) && /🏢 Yes, office/.test(await txt('.od-office')) && /🏠 Home today/.test(await txt('.od-home')), await txt('.od-ask'));
    await click('.od-home'); await wait(150);
    check(L + ': tapping Home today confirms today as home, and says so', JSON.stringify(await last()) === JSON.stringify({ action: 'work_day_set', date: TODAY, kind: 'home' }) && (await page.evaluate(() => window.__said[0])) === 'Saved: work_day_set');
    check(L + ': Did you go?: the unanswered days with the plan picked', /Did you go\? 2 days not confirmed/.test(await txt('.od-pending')) && (await page.$$('#odprobe .od-pend-row')).length === 2);
    await page.$$eval('#odprobe .od-pend-row', rs => rs[0].querySelector('.od-pend-home').click()); await wait(150);
    check(L + ': …tap a day to change it', (await last()).kind === 'home' && (await last()).date === BASE.pending[0].date);
    await click('.od-confirm-all'); await wait(150);
    check(L + ': …or All as planned confirms them together', (await last()).action === 'work_days_confirm' && (await last()).dates.length === 2);
    await mount('OfficeTodayBox', Object.assign({}, BASE, { today: day(now, 'office', { actual: 'office', confirmed: 'yes' }) }));
    check(L + ': once answered: “In the office ✓”, either can still be tapped', /🏢 In the office ✓/.test(await txt('.od-done')) && /Tap the other one to change it/.test(await txt('.od-ask')));
    await mount('OfficeTodayBox', Object.assign({}, BASE, { away: true }));
    check(L + ': away: the box doesn’t show', !(await page.$('#odprobe .od-today')));
    await mount('OfficeTodayBox', Object.assign({}, BASE, { ask: false, pending: [] }));
    check(L + ': a PTO or trip day with nothing pending: no box', !(await page.$('#odprobe .od-today')));

    await mount('OfficeDaysCard', BASE);
    const weeks = await page.$$eval('#odprobe .od-week', ws => ws.map(w => w.innerText.split('\n')[0]));
    check(L + ': the strip opens on this week and next, with earlier weeks behind a link', weeks[0] === 'This week' && weeks.length === 2 && /Show earlier weeks/.test(await txt('.od-early')), JSON.stringify(weeks));
    check(L + ': confirmed days are solid, planned dashed', (await page.$$eval('#odprobe .od-week', ws => ws[0].querySelectorAll('.od-confirmed').length)) === 2 && (await page.$$eval('#odprobe .od-week', ws => ws[0].querySelectorAll('.od-planned').length)) === 3);
    check(L + ': PTO and trip days are filled in and locked', (await page.$$('#odprobe .od-locked')).length === 2 && /🌴 PTO/.test(await txt('.od-locked')) && await page.$$eval('#odprobe .od-locked', bs => bs.every(b => b.disabled)));
    check(L + ': a trip day shows its place', /💻 Lisbon/.test(await page.$$eval('#odprobe .od-locked', bs => bs.map(b => b.innerText).join(' '))));
    check(L + ': the week count against the goal', /1 done · 2 planned · goal 3 ✓/.test(await txt('.od-count')), await txt('.od-count'));
    const chipN = n => page.$$eval('#odprobe .od-week', (ws, n) => { const c = ws[0].querySelectorAll('.od-chip')[n]; return { cls: c.className, text: c.innerText.replace(/\s+/g, ' ') }; }, n);
    const tapN = n => page.$$eval('#odprobe .od-week', (ws, n) => ws[0].querySelectorAll('.od-chip')[n].click(), n);
    const daySets = () => page.evaluate(() => window.__posts.filter(p => p.action === 'work_day_set'));
    await tapN(2); await wait(150);
    check(L + ': a tap switches the box at once, before anything is sent', /od-home/.test((await chipN(2)).cls) && /Home/.test((await chipN(2)).text) && !(await daySets()).length, JSON.stringify(await chipN(2)));
    await wait(2100);
    check(L + ': …and saves it 2 seconds later', (await daySets()).length === 1 && (await last()).date === W0[2].date && (await last()).kind === 'home' && (await page.evaluate(() => window.__said.slice(-1)[0])) === 'Saved: work_day_set', JSON.stringify(await daySets()));
    await page.evaluate(() => { window.__posts = []; window.__said = []; });
    await tapN(3); await wait(300); await tapN(3); await wait(150);
    check(L + ': two quick taps: Office → Home → Off on the box, nothing sent yet', /od-off/.test((await chipN(3)).cls) && !(await daySets()).length, JSON.stringify(await chipN(3)));
    await wait(2100);
    check(L + ': …then one save, for where you stopped', (await daySets()).length === 1 && (await last()).date === W0[3].date && (await last()).kind === 'off', JSON.stringify(await daySets()));
    await page.evaluate(() => { window.__posts = []; window.__said = []; });
    await tapN(4); await wait(200); await tapN(4); await wait(200); await tapN(4); await wait(2200);
    check(L + ': tapping all the way round to where it was sends nothing, and says so', !(await daySets()).length && /^No change: .* stays Home\.$/.test(await page.evaluate(() => window.__said.slice(-1)[0] || '')), await page.evaluate(() => window.__said.join(' | ')));
    await page.evaluate(() => { window.__posts = []; window.__said = []; window.__apiPostKeep = window.apiPost; window.apiPost = () => Promise.resolve({ ok: false, error: 'The calendar was busy.' }); });
    await tapN(2); await wait(2300);
    check(L + ': a failed save puts the box back and says why', /od-office/.test((await chipN(2)).cls) && /^The calendar was busy\. .* is back to Office\.$/.test(await page.evaluate(() => window.__said.slice(-1)[0] || '')), JSON.stringify([await chipN(2), await page.evaluate(() => window.__said)]));
    await page.evaluate(() => { window.apiPost = window.__apiPostKeep; });
    await click('.od-early'); await wait(120);
    check(L + ': Show earlier weeks adds last week', (await page.$$('#odprobe .od-week')).length === 3);
    check(L + ': your usual week: Tue–Thu office', /🏢 Tue/.test(await txt('.od-usual-tue')) && /🏠 Mon/.test(await txt('.od-usual-mon')));
    await click('.od-usual-mon'); await wait(120); await page.selectOption('#odprobe .od-goal', '2'); await wait(120);
    await click('.od-usual-save'); await wait(200);
    const us = await last();
    check(L + ': changing it saves the days and the goal', us.action === 'work_usual_set' && JSON.stringify(us.days.sort()) === JSON.stringify(['mon', 'thu', 'tue', 'wed']) && us.goal === 2, JSON.stringify(us));
    check(L + ': this month’s totals', /🏢 Office 6 🏠 Home 4 💻 Remote 0 🌴 Off 1/.test(await txt('.od-month')), await txt('.od-month'));
    await mount('OfficeDaysCard', Object.assign({}, BASE, { hasOffice: false }));
    check(L + ': without office_address it says what to add', /Add office_address to Config/.test(await txt('.od-noaddr')));
    check(L + ': no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    check(L + ': no page errors', !errs.length, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
