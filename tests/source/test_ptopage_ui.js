// The PTO page after the Dec 30 cleanup, on the real docs/index.html at phone and desktop width:
// Ahmed's Time off | Office days switch, the top boxes and the accrual cap as before, the Next line,
// the Plan fold (3-2-1, the plan, suggested windows, burn-down, buffer, Days off together) with its
// summary and deadline badge, Your year (By month as columns | Events | Holidays), no Upcoming travel,
// and lite: Days off together on Today above the Time off box. Every date and name is invented.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const ROOT = process.env.VERA_PAGES_ROOT || process.env.VERA_ROOT || path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const wait = ms => new Promise(r => setTimeout(r, ms));
const APP = fs.readFileSync(path.join(ROOT, 'docs/app.js'), 'utf8'), LITE = fs.readFileSync(path.join(ROOT, 'docs/dashboard-lite.html'), 'utf8');
const blk = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); return i === -1 || j === -1 ? '' : s.slice(i, j); };

console.log('\nthe wiring');
const dot = s => blk(s, '// ---- DaysOffTogether', '// ---- end DaysOffTogether ----');
check('Days off together is one shared block, the same in both dashboards', dot(APP).length > 1500 && dot(APP) === dot(LITE));
check('lite: on Today, right above the Time off box', /\{activeTab === 'overview' && <DaysOffTogether apiUrl=\{apiUrl\} apiToken=\{apiToken\} \/>\}\s*\n\s*\{activeTab === 'overview' && <PtoStrategyView apiUrl=\{apiUrl\} apiToken=\{apiToken\} compact=\{true\} me="victoria" \/>\}/.test(LITE));
check('full: Ahmed’s Time off | Office days switch; Office days only behind it', /ptoCur==='ahmed'&&React\.createElement\(PtoAhmedSwitch,/.test(APP) && /ptoCur==='ahmed'&&ahView==='office'&&React\.createElement\(OfficeDaysCard,/.test(APP) && !/ptoCur==='victoria'&&React\.createElement\(PtoAhmedSwitch/.test(APP));
check('Upcoming travel is gone from the PTO page', !/Upcoming Travel \(Shared Chaos\)/.test(APP));

const STATS = () => ({
  year: 2027,
  config: { vacationDays: 20, rolloverDays: 3, personalHours: 48, bufferDays: 3 },
  used: { vacationDays: 1, personalHours: 8 }, planned: { vacationDays: 5, personalHours: 8 }, remaining: { vacationDays: 17, personalHours: 32 },
  burnDown: { idealUsedToDate: 0.5, actualUsedToDate: 1, paceGap: 0.5, paceStatus: 'ahead', projectedYearEnd: 20, projectedUnused: 0 },
  threeToOneStatus: { longWeekends: { target: 3, used: 1, planned: 0 }, midSizeWeeks: { target: 2, used: 0, planned: 1 }, bigPivot: { target: 1, used: 0, planned: 0 } },
  bufferStatus: { total: 3, remaining: 2 },
  nextPTO: { label: 'Vacation', startDate: '2027-03-08', daysUntil: 9 },
  events: [
    { type: 'Vacation', label: 'Vacation', startDate: '2027-03-08', endDate: '2027-03-12', weekdays: 5, status: 'Planned' },
    { type: 'PTO-Personal', label: 'PTO', startDate: '2027-02-05', endDate: '2027-02-05', weekdays: 1, hours: 8, status: 'Used' },
    { type: 'Vacation', label: 'Vacation', startDate: '2027-01-08', endDate: '2027-01-08', weekdays: 1, status: 'Used' }],
  holidays: [{ date: '2099-05-31', label: 'Memorial Day' }, { date: '2099-07-05', label: 'Independence Day' }],
  clearWindows: [{ startDate: '2027-04-01', endDate: '2027-04-05', workdays: 1 }], milestones: [],
  upcomingTravel: [{ label: 'Example Trip', startDate: '2027-04-10', endDate: '2027-04-15', daysAway: 40 }],
  accrualCap: { currentBalanceHrs: 120, capHrs: 200, capPct: 0.6, nextAccrualDate: '2027-01-31', atRisk: false, suggestedDaysToTake: 0 },
  plan: { breaks: [{ id: 'b1', label: 'Memorial Day long weekend', start: '2027-05-22', end: '2027-05-26', days: 2, onCalendar: false }], pending: 2, slots: { longWeekend: 1, midSizeWeek: 0, bigPivot: 0 } },
});
const DAYS_OFF = { ok: true, from: '2027-02-27', to: '2027-08-29', items: [
  { start: '2027-03-06', end: '2027-03-14', label: 'Sat Mar 6 – Sun Mar 14', who: 'ahmed', status: 'booked', pto: 5, days: '5 PTO days · 9 days off', note: 'Victoria is working', hint: '' },
  { start: '2027-04-02', end: '2027-04-05', label: 'Fri Apr 2 – Mon Apr 5', who: 'both', status: 'booked', pto: 3, days: '4 days', note: '✓ both off: 4 days together', hint: '' },
  { start: '2027-05-14', end: '2027-05-17', label: 'Fri May 14 – Mon May 17', who: 'victoria', status: 'booked', pto: 2, days: '2 PTO days · 4 days off', note: 'Ahmed is working', hint: '💡 Ahmed could take Fri May 14 – Mon May 17 (2 days) to be off together' },
  { start: '2027-05-22', end: '2027-05-25', label: 'Sat May 22 – Tue May 25', who: 'ahmed', status: 'planned', pto: 2, days: '2 PTO days · 4 days off', note: 'Victoria is working', hint: '' }] };

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  for (const width of [390, 1280]) {
    const L = 'full ' + width; console.log('\n' + L + 'px');
    const page = await browser.newPage({ viewport: { width, height: 1200 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof PTOTab === 'function', null, { timeout: 15000 }).catch(() => {});
    const mount = (stats, clear) => page.evaluate(([stats, days, clear]) => {
      if (clear) { try { localStorage.clear(); } catch (e) {} }
      window.__calls = []; window.__days = days;
      window.apiGet = (u, t, p) => { window.__calls.push(p.action); return Promise.resolve(p.action === 'pto_days_off' ? JSON.parse(JSON.stringify(window.__days)) : p.action === 'work_days' ? { ok: false, error: 'not in this test' } : { ok: false }); };
      document.querySelectorAll('.modal-overlay').forEach(n => n.remove());
      document.querySelectorAll('#pp').forEach(n => n.remove());
      const host = document.createElement('div'); host.id = 'pp'; host.style.padding = '0 12px'; document.body.prepend(host);
      ReactDOM.createRoot(host).render(React.createElement(PTOTab, { ahmedStats: stats, victoriaStats: Object.assign({}, stats, { accrualCap: null, plan: { breaks: [], pending: 0 } }), busy: false, apiUrl: 'https://vera.test/exec', apiToken: 't' }));
    }, [stats, DAYS_OFF, clear]).then(() => wait(500));
    const txt = sel => page.$eval('#pp ' + sel, n => n.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');
    const click = sel => page.evaluate(sel => { const n = document.querySelector('#pp ' + sel); if (n) n.click(); return !!n; }, sel);
    const has = async sel => !!(await page.$('#pp ' + sel));

    await mount(STATS(), true);
    check(L + ': Ahmed opens on Time off, with the switch', /🌴 Time off/.test(await txt('.pto-ahmed-switch')) && (await page.$eval('#pp .pto-av-timeoff', b => b.getAttribute('aria-pressed'))) === 'true' && !(await has('.od-card')));
    check(L + ': the top boxes and the accrual cap are there as before', /🏖️ Vacation/i.test(await txt('.pto-grid-2')) && /17/.test(await txt('.pto-grid-2')) && /☀️ Personal Time/i.test(await txt('.pto-grid-2')) && /Accrual Cap/i.test(await page.evaluate(() => document.querySelector('#pp').innerText)));
    check(L + ': the Next line under them', /🌴 Next: Vacation · .* in 9 days/.test(await txt('.pto-next')), await txt('.pto-next'));
    const plan = await txt('.pto-plan-fold');
    check(L + ': Plan: open, with its summary and the deadline badge', /▾ Plan/.test(plan) && /ahead of pace · 2 buffer left/.test(await txt('.pto-plan-fold .pto-fold-sum')) && (await txt('.pto-plan-fold .pto-fold-badge')) === '2 to request', plan.slice(0, 160));
    check(L + ': …the 3-2-1 strategy, the plan, suggested windows, burn-down and buffer days in it', ['3-2-1 PTO Strategy', 'From your plan', 'VERA-Suggested PTO Windows', 'Burn-Down Pace', 'Buffer Days', 'Trigger a Buffer Day'].every(t => plan.toLowerCase().indexOf(t.toLowerCase()) !== -1), plan.slice(0, 400));
    check(L + ': …and Days off together, inside the Plan card', /Days off together/i.test(await txt('.pto-plan-fold .dot-card')) && (await page.$$('#pp .pto-plan-fold .dot-row')).length === 3 && /Show all 4/.test(await txt('.pto-plan-fold .dot-more')));
    check(L + ': burn-down no longer carries the Next PTO line', !/Next PTO:/.test(plan));
    check(L + ': no Upcoming travel', !/Upcoming Travel|Example Trip/.test(await page.evaluate(() => document.querySelector('#pp').innerText)));
    check(L + ': Your year: its summary, By month first, as 12 columns', /1 days · 5 booked ahead|6 days · 5 booked ahead/.test(await txt('.pto-year-fold .pto-fold-sum')) && (await page.$eval('#pp .pto-yv-month', b => b.getAttribute('aria-pressed'))) === 'true' && (await page.$$('#pp .pto-month-cols .pto-month-row')).length === 12, await txt('.pto-year-fold .pto-fold-sum'));
    const geo = await page.evaluate(() => { const rows = [...document.querySelectorAll('#pp .pto-month-cols .pto-month-row')]; const r = rows.map(x => x.getBoundingClientRect()); const bar = rows[2].querySelector('.pto-month-bar').getBoundingClientRect(), seg = rows[2].querySelector('.pto-month-seg');
      return { sameRow: r.every(x => Math.abs(x.top - r[0].top) < 2), leftToRight: r.every((x, i) => !i || x.left > r[i - 1].left), tall: bar.height > bar.width, fill: seg ? seg.getBoundingClientRect().height / bar.height : null, segW: seg ? Math.abs(seg.getBoundingClientRect().width - bar.width) < 1 : false,
        label: rows[0].querySelector('.pto-month-label').getBoundingClientRect().top > rows[0].querySelector('.pto-month-bar').getBoundingClientRect().top, val: rows[0].querySelector('.pto-month-val').getBoundingClientRect().top < rows[0].querySelector('.pto-month-bar').getBoundingClientRect().top,
        vacGold: getComputedStyle(document.querySelector('#pp .seg-vac-plan') || document.body).backgroundImage.indexOf('201, 168, 76') !== -1, persBlue: getComputedStyle(document.querySelector('#pp .seg-pers-used') || document.body).backgroundColor === 'rgb(92, 158, 255)' }; });
    check(L + ': the months sit side by side, Jan to Dec, each bar taller than wide', geo.sameRow && geo.leftToRight && geo.tall, JSON.stringify(geo));
    check(L + ': …a bar fills upward to its share of the scale (Mar: 5 of 5 days), full width', geo.fill !== null && Math.abs(geo.fill - 1) < 0.02 && geo.segW, JSON.stringify(geo));
    check(L + ': …the month name below its bar, the total above it', geo.label && geo.val, JSON.stringify(geo));
    check(L + ': …vacation still gold, personal still blue', geo.vacGold && geo.persBlue, JSON.stringify(geo));
    await click('.pto-yv-events'); await wait(120);
    check(L + ': Events: the PTO events list', (await page.$$('#pp .pto-year-fold .pto-events .pto-row')).length === 3 && !(await has('.pto-month-cols')));
    await click('.pto-yv-holidays'); await wait(120);
    check(L + ': Holidays: the company holidays left', /Memorial Day/.test(await txt('.pto-year-fold .pto-hols')) && /Independence Day/.test(await txt('.pto-year-fold .pto-hols')));
    await click('.pto-plan-fold .pto-fold-head'); await wait(120);
    check(L + ': folding Plan leaves one line with the summary and badge', !(await has('.pto-plan-fold .pto-fold-body')) && (await txt('.pto-plan-fold .pto-fold-badge')) === '2 to request' && /ahead of pace/.test(await txt('.pto-plan-fold')));
    await mount(STATS(), false);
    check(L + ': folds and the year view are remembered', !(await has('.pto-plan-fold .pto-fold-body')) && (await page.$eval('#pp .pto-yv-holidays', b => b.getAttribute('aria-pressed'))) === 'true');
    await click('.pto-av-office'); await wait(300);
    check(L + ': Office days: the office card only, no time-off cards', (await has('.od-card')) && !(await has('.pto-grid-2')) && !(await has('.pto-plan-fold')));
    await mount(STATS(), false);
    check(L + ': …and it stays on Office days next time', (await page.$eval('#pp .pto-av-office', b => b.getAttribute('aria-pressed'))) === 'true');
    await mount(Object.assign(STATS(), { plan: { breaks: [], pending: 0 }, accrualCap: Object.assign(STATS().accrualCap, { atRisk: true, suggestedDaysToTake: 2 }) }), true);
    check(L + ': nothing to request but the accrual cap close: that’s the badge', (await txt('.pto-plan-fold .pto-fold-badge')) === 'accrual cap close');
    await mount(Object.assign(STATS(), { plan: { breaks: [], pending: 0 }, nextPTO: null }), true);
    check(L + ': no deadline: no badge; no time off: says so', !(await has('.pto-plan-fold .pto-fold-badge')) && /No time off booked yet/.test(await txt('.pto-next')));
    await page.evaluate(() => { document.querySelectorAll('.lite-tab, [class*="tab"]').forEach(() => {}); });
    await click('.pto-av-timeoff');
    // Victoria's view: no Office days switch
    await page.evaluate(() => { const b = [...document.querySelectorAll('button, .pto-sub-tab, [role=tab]')].find(x => /^Victoria$/.test(x.textContent.trim())); if (b) b.click(); }); await wait(300);
    check(L + ': Victoria’s view: the same layout, no Office days switch', (await has('.pto-plan-fold')) && (await has('.pto-year-fold')) && !(await has('.pto-ahmed-switch')));
    if (width === 390) await page.screenshot({ path: path.join(__dirname, 'zz_ptopage.png'), fullPage: true });
    check(L + ': no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    check(L + ': no page errors', !errs.length, errs.join(' | '));
    await page.close();
  }

  console.log('\nlite 390px');
  const page = await browser.newPage({ viewport: { width: 390, height: 1000 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  const vendor = { 'react.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react.min.js'), 'utf8'), 'react-dom.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react-dom.min.js'), 'utf8'),
    'babel.min.js': fs.readFileSync(require.resolve('@babel/standalone/babel.min.js'), 'utf8') };
  await page.route('**/*', route => { const url = route.request().url();
    if (url.startsWith('https://vera.test/dashboard-lite.html')) return route.fulfill({ contentType: 'text/html', body: LITE });
    for (const n of Object.keys(vendor)) if (url.includes(n)) return route.fulfill({ contentType: 'application/javascript', body: vendor[n] });
    return route.fulfill({ contentType: 'application/json', body: '{"ok":false}' }); });
  await page.goto('https://vera.test/dashboard-lite.html', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => typeof DaysOffTogether === 'function', null, { timeout: 20000 }).catch(() => {});
  const lmount = d => page.evaluate(d => { window.__d = d; window.apiGet = (u, t, p) => Promise.resolve(p.action === 'pto_days_off' ? JSON.parse(JSON.stringify(window.__d)) : { ok: false });
    document.querySelectorAll('#lp').forEach(n => n.remove()); const host = document.createElement('div'); host.id = 'lp'; document.body.prepend(host);
    ReactDOM.createRoot(host).render(React.createElement(DaysOffTogether, { apiUrl: 'https://vera.test/exec', apiToken: 't' })); }, d).then(() => wait(400));
  const lt = sel => page.$eval('#lp ' + sel, n => n.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');
  await lmount(DAYS_OFF);
  check('lite: the card, the next 3, and Show all 4', /🗓 Days off together/.test(await lt('.dot-title')) && (await page.$$('#lp .dot-row')).length === 3 && /Show all 4/.test(await lt('.dot-more')));
  const r0 = await lt('.dot-row');
  check('lite: a line: dates, who, PTO vs days off, booked, and the other one', /Sat Mar 6 – Sun Mar 14/.test(r0) && /Ahmed/.test(r0) && /5 PTO days · 9 days off/.test(r0) && /on the work calendar/.test(r0) && /Victoria is working/.test(r0), r0);
  check('lite: both of you: the green chip and the days together', /Both of you/.test(await lt('.dot-both')) && /✓ both off: 4 days together/.test(await lt('.dot-both')));
  check('lite: the 💡 hint shows', /💡 Ahmed could take Fri May 14 – Mon May 17/.test(await lt('.dot-hint')));
  await page.evaluate(() => document.querySelector('#lp .dot-more').click()); await wait(120);
  check('lite: Show all: the planned break, marked “planned, not booked yet”', (await page.$$('#lp .dot-row')).length === 4 && /planned, not booked yet/.test(await lt('.dot-planned')));
  await page.evaluate(() => document.querySelector('#lp .dot-f-victoria').click()); await wait(120);
  check('lite: Victoria: hers and the both-of-you line', (await page.$$('#lp .dot-row')).length === 2 && !(await page.$('#lp .dot-ahmed')));
  await page.evaluate(() => document.querySelector('#lp .dot-f-ahmed').click()); await wait(120);
  check('lite: Ahmed: his and the both-of-you line', (await page.$$('#lp .dot-row')).length === 3 && !(await page.$('#lp .dot-victoria')));
  await lmount({ ok: true, items: [] });
  check('lite: nothing coming up: says so', /Neither of you has days off in the next 6 months/.test(await lt('.dot-none')));
  await lmount({ ok: false, error: 'The work calendar didn’t answer.' });
  check('lite: an error says what went wrong', /The work calendar didn’t answer/.test(await lt('.dot-unavailable')));
  check('lite: no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  check('lite: no page errors', !errs.length, errs.join(' | '));
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
