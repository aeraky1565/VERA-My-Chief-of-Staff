// PTO Planner › 📅 Next year (#248) and lite's Time off card, in both dashboards at phone and
// desktop width, over a plan made by the real planner (PTOStrategy.js) on invented calendars.
// Strategy pills, Advanced, the budget with the "take by" line, the filter pills and the
// date-ordered picks with whose-break pills, Accept / Skip, an accepted break's follow-ons,
// the year grid, Use it before Dec 31, the lite card, and each person's own plan card.
const { chromium } = require('playwright');
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_PAGES_ROOT || process.env.VERA_ROOT || REPO;
const APP = fs.readFileSync(path.join(ROOT, 'docs/app.js'), 'utf8'), LITE = fs.readFileSync(path.join(ROOT, 'docs/dashboard-lite.html'), 'utf8');

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n))
                             : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const wait = ms => new Promise(r => setTimeout(r, ms));

// The year grid never paints a weekend as a holiday: weekends cost no PTO.
{
  const fnSrc = (src, name) => { const a = src.indexOf('function ' + name + '('); let d = 0, j = src.indexOf('{', src.indexOf(')', a)); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); };
  [['docs/app.js', APP], ['docs/dashboard-lite.html', LITE]].forEach(([label, src]) => {
    const G = { Date, Object, Array, String, Number }; vm.createContext(G);
    vm.runInContext(['psD_', 'psAdd_', 'psDays_', 'psShows_', 'psWeekend_', 'psMarks_', 'psPto_', 'psNice_', 'psShort_', 'psWhy_'].map(n => fnSrc(src, n)).join('\n') + '\n' + (src.match(/var PS_RANK=\{[^}]*\};/) || [''])[0] + '\n' + (src.match(/var PS_MON=\[[^\]]*\],PS_DOW=\[[^\]]*\];/) || [''])[0], G);
    const m = G.psMarks_({ people: [{ id: 'ahmed', holidays: { '2027-11-25': 'Thanksgiving', '2027-11-27': 'Saturday thing', '2027-12-26': 'Sunday thing' } }], picks: [], locked: [], reserves: [] }, 'joint');
    check(label + ': a holiday on a Saturday or Sunday isn’t painted; a weekday one is', m['2027-11-25'] === 'h' && !m['2027-11-27'] && !m['2027-12-26'], JSON.stringify(m));
    const t = G.psMarks_({ people: [], picks: [], locked: [{ start: '2027-04-16', end: '2027-04-19', who: null, work: [] }], reserves: [{ start: '2027-06-25', end: '2027-06-28' }] }, 'joint');
    check(label + ': a trip or a hold over a weekend marks only the weekdays', JSON.stringify(Object.keys(t).sort()) === JSON.stringify(['2027-04-16', '2027-04-19', '2027-06-25', '2027-06-28']), JSON.stringify(t));
    const pt = G.psPto_({ people: [{ id: 'ahmed', name: 'Ahmed', pto: { '2027-07-02': 'b', '2027-07-03': 'b', '2027-07-04': 'b', '2027-07-05': 'b' } }] }, 'all');
    check(label + ': PTO on the work calendar skips the weekend too', JSON.stringify(Object.keys(pt).sort()) === JSON.stringify(['2027-07-02', '2027-07-05']), JSON.stringify(Object.keys(pt)));
    const plan = { people: [{ id: 'ahmed', name: 'Ahmed', holidays: { '2027-11-25': 'Thanksgiving' }, pto: { '2027-03-03': 'b' } }, { id: 'victoria', name: 'Victoria', assumed: true, holidays: { '2027-11-25': 'Thanksgiving', '2027-11-11': 'Veterans Day' } }],
      locked: [{ label: 'Lisbon', start: '2027-04-16', end: '2027-04-19', who: null, work: [] }, { label: 'Expo', start: '2027-05-03', end: '2027-05-04', who: ['ahmed'], work: ['ahmed'] }],
      reserves: [{ label: 'Beach week', start: '2027-06-25', end: '2027-06-28' }], picks: [{ label: 'A long weekend in January', who: 'joint', status: 'suggested', pto: { ahmed: ['2027-01-08'], victoria: ['2027-01-08'] } }] };
    const why = d => G.psWhy_(plan, 'joint', d);
    check(label + ': why — a shared holiday names it and says both of you (assumed if either is)', /Thanksgiving \(both of you\)/.test(why('2027-11-25')) && /Assumed holiday/.test(why('2027-11-25')), why('2027-11-25'));
    check(label + ': why — one person’s holiday names that person', /Veterans Day \(Victoria\)/.test(why('2027-11-11')), why('2027-11-11'));
    check(label + ': why — a trip, working away, a hold, a pick, PTO on the work calendar, a weekend', /Trip: Lisbon/.test(why('2027-04-16')) && /Working away: Expo \(no PTO\)/.test(why('2027-05-03')) && /Held for a pencilled trip: Beach week/.test(why('2027-06-25')) &&
      /Suggested day off: A long weekend in January \(together\)/.test(why('2027-01-08')) && /PTO booked on the work calendar \(Ahmed\)/.test(why('2027-03-03')) && /Weekend: never costs PTO/.test(why('2027-04-17')) && /nothing planned/.test(why('2027-03-10')));
  });
}

// The plan, from the real planner.
const P = { console }; vm.createContext(P); vm.runInContext(fs.readFileSync(path.join(ROOT, 'PTOStrategy.js'), 'utf8'), P);
const FED = P.ptsFederalHolidays_(2027), AH = Object.assign({}, FED, { '2027-11-26': 'Day after Thanksgiving' });
const first = P.ptsPlan_({ year: 2027, today: '2026-11-26', settings: P.ptsSettings_({}), locked: [{ label: 'Lisbon', start: '2027-04-09', end: '2027-04-18' }],
  pencilled: [{ label: 'Beach week', months: ['2027-08'], days: 8, who: ['ahmed', 'victoria'] }], saved: {},
  people: [{ id: 'ahmed', name: 'Ahmed', holidays: AH, busy: [], budget: { vacation: 20, carry: 20, personal: 6, booked: 0, buffer: 2, capCarry: 23, accrual: { annual: 20, day: 16, cap: 25 } } },
           { id: 'victoria', name: 'Victoria', holidays: FED, assumed: true, busy: [], budget: { vacation: 15, carry: 2, personal: 0, booked: 0, buffer: 2, capCarry: null } }] });
const thx = first.picks.find(c => c.who === 'joint' && /Christmas/.test(c.label)) || first.picks.find(c => c.who === 'joint');
const PLAN = JSON.parse(JSON.stringify(first));
PLAN.picks.forEach(c => { if (c.id === thx.id) { c.status = 'accepted'; c.away = false; } });
const useIt = P.ptsUseItBefore_([{ id: 'ahmed', name: 'Ahmed', holidays: Object.assign(P.ptsFederalHolidays_(2026), { '2026-11-27': 'Day after' }), busy: [], blackouts: [], personalLeft: 2, vacationLeft: 26, capCarry: 23 }], '2026-11-13');
const presets = {}; Object.keys(P.PTS_PRESETS_).forEach(k => { presets[k] = { label: P.PTS_PRESETS_[k].label, about: P.PTS_PRESETS_[k].about }; });
const RESP = { ok: true, today: '2026-11-26', defaultYear: 2027, years: [2026, 2027], plan: PLAN, useIt: JSON.parse(JSON.stringify(useIt)), presets, settings: PLAN.settings };

// The current year (2026, today Nov 16): PTO taken and booked from the work calendars.
const H26 = P.ptsFederalHolidays_(2026), T26 = '2026-11-16';
const BK26 = { ahmed: [['2026-04-06', '2026-04-10'], ['2026-11-25', '2026-11-25'], ['2026-12-28', '2026-12-31']], victoria: [['2026-04-06', '2026-04-10'], ['2026-11-25', '2026-11-25'], ['2026-12-24', '2026-12-24']] };
const PLAN26 = JSON.parse(JSON.stringify(P.ptsPlan_({ year: 2026, today: T26, settings: P.ptsSettings_({}), locked: [], pencilled: [], saved: {},
  people: ['ahmed', 'victoria'].map(id => ({ id, name: id === 'ahmed' ? 'Ahmed' : 'Victoria', holidays: H26, busy: BK26[id], pto: P.ptsPtoDays_({ holidays: H26 }, BK26[id], 2026, T26),
    budget: { vacation: 20, carry: id === 'ahmed' ? 4 : 2, personal: id === 'ahmed' ? 6 : 0, booked: id === 'ahmed' ? 18 : 15, taken: 13, ahead: id === 'ahmed' ? 5 : 2, buffer: 2, capCarry: id === 'ahmed' ? 25 : null } })) })));
const RESP26 = Object.assign({}, RESP, { today: T26, plan: PLAN26, settings: PLAN26.settings });

console.log('\nthe block and the wiring');
{
  const blk = s => { const a = s.indexOf('// ---- PtoStrategyView'), b = s.indexOf('// ---- end PtoStrategyView ----'); return a === -1 ? '' : s.slice(a, b); };
  check('the shared block is byte-identical in both dashboards', blk(APP).length > 1000 && blk(APP) === blk(LITE));
  check('PTO Planner has a third subtab, Next year', /\{id:'nextyear',label:'📅 Next year'/.test(APP) && /ptoCur==='nextyear'&&React\.createElement\(PtoStrategyView,\{apiUrl:apiUrl,apiToken:apiToken\}\)/.test(APP));
  check('Go to it from a PTO plan flag lands there', /\['PTOPLAN\|','pto','nextyear'\]/.test(APP) && /veraTakeGoto_\('pto','ahmed'\)/.test(APP));
  check('lite: the Time off card on Today', /\{activeTab === 'overview' && <PtoStrategyView apiUrl=\{apiUrl\} apiToken=\{apiToken\} compact=\{true\} me="victoria" \/>\}/.test(LITE));
  check('each person’s own view shows their plan', /stats\.plan&&stats\.plan\.breaks&&stats\.plan\.breaks\.length>0&&React\.createElement\(PtoPersonPlan/.test(APP));
}

async function mount(browser, file, width, props, resp) {
  const page = await browser.newPage({ viewport: { width, height: 1100 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  if (file === 'index.html') await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'load' });
  else {
    const vendor = { 'react.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react.min.js'), 'utf8'), 'react-dom.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react-dom.min.js'), 'utf8'),
      'babel.min.js': fs.readFileSync(require.resolve('@babel/standalone/babel.min.js'), 'utf8') };
    await page.route('**/*', route => { const url = route.request().url();
      if (url.startsWith('https://vera.test/dashboard-lite.html')) return route.fulfill({ contentType: 'text/html', body: LITE });
      for (const n of Object.keys(vendor)) if (url.includes(n)) return route.fulfill({ contentType: 'application/javascript', body: vendor[n] });
      return route.fulfill({ contentType: 'application/json', body: '{"ok":false}' }); });
    await page.goto('https://vera.test/dashboard-lite.html', { waitUntil: 'networkidle' });
  }
  await page.waitForFunction(() => typeof PtoStrategyView === 'function', null, { timeout: 20000 }).catch(() => {});
  await page.evaluate(({ RESP, props }) => {
    const root = document.getElementById('root'); if (root) root.style.display = 'none';
    window.__calls = [];
    window.fetch = (url, opts) => { const p = Object.fromEntries(new URL(url).searchParams); if (opts && opts.body) Object.assign(p, JSON.parse(opts.body)); window.__calls.push(p);
      const body = p.action === 'pto_strategy' || p.action === 'pto_strategy_settings' ? RESP : { ok: true };
      return Promise.resolve({ json: () => Promise.resolve(JSON.parse(JSON.stringify(body))) }); };
    const host = document.createElement('div'); host.id = 'ps'; host.style.padding = '0 12px'; document.body.prepend(host);
    ReactDOM.createRoot(host).render(React.createElement(PtoStrategyView, Object.assign({ apiUrl: 'https://vera.test/exec', apiToken: 't' }, props)));
  }, { RESP: resp || RESP, props: props || {} });
  await wait(400);
  return { page, errs };
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  for (const file of ['index.html', 'dashboard-lite.html']) for (const width of (process.env.VERA_CTL_FAST ? [390] : [390, 1280])   /* a control checks one width */) {
    const L = (file === 'index.html' ? 'Full ' : 'Lite ') + width;
    console.log('\n' + L);
    let { page, errs } = await mount(browser, file, width);
    const calls = () => page.evaluate(() => window.__calls.filter(c => c.action !== 'pto_strategy'));
    const sideways = () => page.evaluate(() => Array.from(document.querySelectorAll('#ps *')).some(n => n.getBoundingClientRect().right > window.innerWidth + 1));
    check(L + ': it asks for the plan', (await page.evaluate(() => window.__calls.map(c => c.action).join())) === 'pto_strategy');
    const starts = await page.$$eval('#ps .ps-view > .ps-pick', ns => ns.map(n => n.getAttribute('data-pick')));
    check(L + ': picks in date order, one list', starts.length === PLAN.picks.length && starts.join() === PLAN.picks.slice().sort((a, b) => a.start < b.start ? -1 : 1).map(c => c.id).join(), starts.join());
    const whos = await page.$$eval('#ps .ps-view > .ps-pick .ps-who', ns => ns.map(n => n.textContent));
    check(L + ': each with a whose-break pill', whos.length === starts.length && whos.every(w => ['Together', 'Ahmed', 'Victoria'].indexOf(w) !== -1) && whos.indexOf('Together') !== -1);
    check(L + ': breaks that save an accrual say so', (await page.$$('#ps .ps-cap')).length === PLAN.picks.filter(c => c.reason === 'cap').length && PLAN.picks.some(c => c.reason === 'cap'));
    await page.click('#ps .ps-filter button:nth-of-type(4)'); await wait(80);   // Victoria
    const vic = await page.$$eval('#ps .ps-view > .ps-pick .ps-who', ns => ns.map(n => n.textContent));
    check(L + ': the Victoria pill shows hers and the shared ones', vic.length > 0 && vic.every(w => w !== 'Ahmed'), vic.join());
    await page.click('#ps .ps-filter button:nth-of-type(1)'); await wait(80);
    const tb = await page.$$eval('#ps .ps-takeby-step', ns => ns.map(n => n.textContent));
    check(L + ': “take by” steps for the capped balance, each ticked', tb.length > 0 && tb.every(t => /^✓ \d+ by [A-Z][a-z]{2} \d+$/.test(t)), tb.join(' | '));
    check(L + ': the budget names accruals lost', /Accruals lost at the cap/.test(await page.$eval('#ps .ps-budget', n => n.textContent)));
    check(L + ': Use it before Dec 31, with this year’s breaks', /Use it before Dec 31/.test(await page.$eval('#ps .ps-useit', n => n.textContent).catch(() => '')) && (await page.$$('#ps .ps-useit .ps-pick')).length === useIt.picks.length);
    check(L + ': 2027 has no PTO marks yet and no “before today”', (await page.$$('#ps .ps-grid .ps-pto, #ps .ps-grid .ps-past')).length === 0 && !/before today/.test(await page.$eval('#ps .ps-legend', n => n.textContent)) && /Already booked/.test(await page.$eval('#ps .ps-budget', n => n.textContent)));
    check(L + ': the year grid shows holidays, the locked trip, the reserve and the picks', (await page.$$('#ps .ps-grid .ps-h, #ps .ps-grid .ps-ha')).length >= 10 && (await page.$$('#ps .ps-grid .ps-l')).length === 6 && (await page.$$('#ps .ps-grid .ps-p')).length > 0 && (await page.$$('#ps .ps-grid .ps-k')).length > 0);
    check(L + ': the grid says to tap a day', /Tap a day to see why it’s marked/.test(await page.$eval('#ps .ps-why', n => n.innerText)));
    await page.click('#ps .ps-grid .ps-l'); await page.waitForTimeout(40);
    check(L + ': tapping a day says why it’s marked', /Trip: Lisbon/.test(await page.$eval('#ps .ps-why', n => n.innerText)) && /Trip: Lisbon/.test(await page.$eval('#ps .ps-grid .ps-l', n => n.title)));
    // Accept
    const open = PLAN.picks.find(c => c.status === 'suggested');
    await page.click('#ps .ps-pick[data-pick="' + open.id + '"] .ps-accept'); await wait(900);
    let c = await calls();
    check(L + ': Accept asks first: a preview of the same request, nothing saved yet (#316)', c.some(x => x.action === 'pto_plan_accept' && x.id === open.id && x.preview === '1') && !c.some(x => x.action === 'pto_plan_accept' && !x.preview) && !!(await page.$('#ps .ps-pick[data-pick="' + open.id + '"] .ps-accept-ask')), JSON.stringify(c));
    await page.click('#ps .ps-pick[data-pick="' + open.id + '"] .ps-accept-go'); await wait(300);
    c = await calls();
    check(L + ': Accept posts the pick', c.some(x => x.action === 'pto_plan_accept' && x.id === open.id && x.year === 2027 && !x.preview), JSON.stringify(c));
    await page.evaluate(() => { window.__calls = []; });
    await page.click('#ps .ps-pick[data-pick="' + open.id + '"] .ps-skip'); await wait(300);
    check(L + ': Skip posts the pick', (await calls()).some(x => x.action === 'pto_plan_skip' && x.id === open.id));
    // the accepted one
    const acc = '#ps .ps-pick[data-pick="' + thx.id + '"]';
    const follow = await page.$eval(acc + ' .ps-follow', n => n.textContent).catch(() => '');
    check(L + ': an accepted break: on the VERA calendar, and when to request it at work', /On the VERA calendar/.test(follow) && /Request it at work by [A-Z][a-z]{2} [A-Z][a-z]{2} \d+/.test(follow), follow.slice(0, 160));
    await page.evaluate(() => { window.__calls = []; });
    if (thx.days >= 5) { await page.click(acc + ' .ps-trip'); await wait(250); }
    await page.click(acc + ' .ps-away'); await wait(250);
    c = await calls();
    check(L + ': …pencil a trip (5+ days) and Away mode, through their routes', (thx.days < 5 || c.some(x => x.action === 'pto_plan_follow' && x.what === 'trip')) && c.some(x => x.action === 'pto_plan_follow' && x.what === 'away' && x.on === true), JSON.stringify(c));
    // strategies
    await page.evaluate(() => { window.__calls = []; });
    await page.click('#ps .ps-preset:nth-of-type(2)'); await wait(900);
    c = await calls();
    check(L + ': a strategy pill shows what changes first, nothing saved yet (#316)', c.some(x => x.action === 'pto_strategy_settings' && x.preset === 'value' && x.preview === '1') && !c.some(x => x.action === 'pto_strategy_settings' && !x.preview), JSON.stringify(c));
    await page.click('#ps .ps-preset-save'); await wait(300);
    c = await calls();
    check(L + ': a strategy pill saves and re-plans', c.some(x => x.action === 'pto_strategy_settings' && x.preset === 'value' && !x.preview), JSON.stringify(c));
    await page.click('#ps .ps-adv-wrap summary'); await wait(100);
    await page.fill('#ps #ps-maxPto', '3'); await page.fill('#ps #ps-blackouts-ahmed', '2027-03-22..2027-03-31');
    await page.evaluate(() => { window.__calls = []; });
    await page.click('#ps .ps-adv-save'); await wait(300);
    c = await calls();
    check(L + ': Advanced saves only what changed', c.some(x => x.action === 'pto_strategy_settings' && x.overrides && x.overrides.maxPto === 3 && x.overrides.blackouts && x.overrides.blackouts.ahmed === '2027-03-22..2027-03-31' && !('minRatio' in x.overrides)), JSON.stringify(c));
    check(L + ': no sideways scroll, no page errors', !(await sideways()) && !errs.length, errs.join(' | '));
    await page.close();
    // 2026: the year so far
    ({ page, errs } = await mount(browser, file, width, {}, RESP26));
    const cells = () => page.$$eval('#ps .ps-grid .ps-pto', ns => ns.map(n => [n.dataset.date, n.textContent, n.classList.contains('ps-pto-t') ? 't' : 'b', getComputedStyle(n).opacity]));
    let pc = await cells();
    const at = d => pc.find(x => x[0] === d) || [];
    check(L + ' 2026: PTO days by initials: both off is AV, taken solid', at('2026-04-06')[1] === 'AV' && at('2026-04-06')[2] === 't' && pc.length === 11, JSON.stringify(pc));
    check(L + ' 2026: …booked ahead outlined: Thanksgiving Wed both, his Dec 28–31, her Dec 24', at('2026-11-25')[1] === 'AV' && at('2026-11-25')[2] === 'b' && at('2026-12-28')[1] === 'A' && at('2026-12-24')[1] === 'V' && at('2026-12-24')[2] === 'b');
    check(L + ' 2026: …a taken day stays readable, other days before today are dimmed, today is marked', Number(at('2026-04-06')[3]) > 0.8 && (await page.$$eval('#ps .ps-grid .ps-past:not(.ps-pto)', ns => ns.length && ns.every(n => Number(getComputedStyle(n).opacity) < 0.5))) && (await page.$$('#ps .ps-grid .ps-today')).length === 1);
    const leg = await page.$eval('#ps .ps-legend', n => n.textContent);
    check(L + ' 2026: the legend: PTO taken (A / V / AV), booked ahead, before today', /PTO taken \(A \/ V \/ AV\)/.test(leg) && /PTO booked ahead/.test(leg) && /before today/.test(leg), leg);
    const bud = await page.$eval('#ps .ps-budget', n => n.textContent);
    check(L + ' 2026: the budget: taken so far and booked ahead, no “already booked”', /Taken so far−13−13/.test(bud) && /Booked ahead−5−2/.test(bud) && !/Already booked/.test(bud), bud.slice(0, 300));
    check(L + ' 2026: …and it lands on today’s balance, as the PTO tab', /= today’s balance \(Ahmed 12, Victoria 7\), the same as the PTO tab/.test(bud));
    check(L + ' 2026: nothing suggested before today', PLAN26.picks.every(k => k.start > T26) && (await page.$$('#ps .ps-grid .ps-past.ps-k')).length === 0);
    await page.click('#ps .ps-filter button:nth-of-type(2)'); await wait(80);   // Together
    pc = await cells();
    check(L + ' 2026: Together shows only the days you’re both off', pc.length === 6 && pc.every(x => x[1] === 'AV'), JSON.stringify(pc));
    await page.click('#ps .ps-filter button:nth-of-type(4)'); await wait(80);   // Victoria
    pc = await cells();
    check(L + ' 2026: Victoria shows hers', pc.length === 7 && pc.every(x => x[1].indexOf('V') !== -1));
    check(L + ' 2026: no sideways scroll, no page errors', !(await sideways()) && !errs.length, errs.join(' | '));
    await page.close();
    // the lite card
    ({ page, errs } = await mount(browser, file, width, { compact: true, me: 'victoria' }));
    const card = await page.$eval('#ps .ps-lite', n => n.textContent).catch(() => '');
    check(L + ': the Time off card: her breaks and the shared ones, nothing of his alone', /Time off in 2027/.test(card) && (await page.$$eval('#ps .ps-lite .ps-who', ns => ns.map(n => n.textContent))).every(w => w !== 'Ahmed'));
    check(L + ': …Accept only, and the assumed-holidays note', (await page.$$('#ps .ps-lite .ps-skip')).length === 0 && /holidays are assumed/.test(card));
    check(L + ': …no sideways scroll, no page errors', !(await page.evaluate(() => Array.from(document.querySelectorAll('#ps *')).some(n => n.getBoundingClientRect().right > window.innerWidth + 1))) && !errs.length, errs.join(' | '));
    await page.close();
  }
  // Each person's own card (full dashboard).
  console.log('\nAhmed’s own PTO view');
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'load' });
  await page.waitForFunction(() => typeof PtoPersonPlan === 'function', null, { timeout: 20000 }).catch(() => {});
  await page.evaluate(() => {
    const host = document.createElement('div'); host.id = 'pp'; document.body.prepend(host);
    ReactDOM.createRoot(host).render(React.createElement(PtoPersonPlan, { vacationLeft: 12, plan: { pending: 3, slots: { longWeekend: 1, midSizeWeek: 1, bigPivot: 0 },
      breaks: [{ id: 'a', label: 'Memorial weekend', start: '2027-05-28', end: '2027-05-31', days: 1, onCalendar: true }, { id: 'b', label: 'Thanksgiving week', start: '2027-11-20', end: '2027-11-28', days: 3, onCalendar: false }] } }));
  });
  await wait(200);
  const t = await page.$eval('#pp', n => n.textContent).catch(() => '');
  check('his breaks, which are on the work calendar and which still need requesting', /Memorial weekend/.test(t) && /on the work calendar/.test(t) && /still to request/.test(t));
  check('…and the balance once they’re taken, with the 3-2-1 they fill', /3 days still to request; 9 vacation days left once taken/.test(t) && /Fills: 1 long weekend · 1 mid-size week/.test(t), t);
  check('…no page errors', !errs.length, errs.join(' | '));
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  FAIL crashed: ' + (e && e.stack || e)); console.log('\n' + pass + ' passed, ' + (fail + 1) + ' failed'); process.exit(2); });
