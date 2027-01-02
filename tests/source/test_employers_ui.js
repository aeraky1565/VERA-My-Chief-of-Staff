// Career › Employers (CarEmployers) and the Resources employer grouping in the full dashboard, at
// phone and desktop width, on invented profiles: the cards (active, no calendar, side hustle), Past
// folded, the edit form's CONFIG fields, the pay schedule buttons, a new job needing its start date,
// the save message (green, or amber when it went wrong), adding and unlinking a policy link, the
// Resources groups and picker, and no sideways scroll. Every company, calendar and value is invented.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_PAGES_ROOT || process.env.VERA_ROOT || REPO;

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n))
                             : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const wait = ms => new Promise(r => setTimeout(r, ms));

const link = { id: 'RES-1', name: 'Leave policy', url: 'https://example.com/leave', kind: 'leave', tags: 'Parental, emp:EMP01, kind:leave', category: 'HR & Benefits', appliesTo: 'Ahmed' };
const PAYLOAD = { ok: true, today: '2027-01-02', calendars: ['Northwind Calendar', 'Joint Calendar'], people: ['Ahmed', 'Victoria'], employers: [
  { id: 'EMP01', person: 'Ahmed', kind: 'Employer', company: 'Northwind Labs', title: 'Senior Manager', started: '2024-03-04', ended: '', schedule: 'biweekly', payFrom: '2027-01-15', rule: 'before',
    status: 'active', values: { calendar: 'Northwind Calendar', office: '200 Harbor Way', officeDays: '3', checkin: '07:30', vacation: '20', personal: '48', resets: true, accrual: '16' },
    schedText: 'Every other Friday', calendar: 'Northwind Calendar', calendarStatus: 'ok', nextPaydays: ['2027-01-15', '2027-01-29'], paydayCount: 26, onCalendar: 26, links: [link] },
  { id: 'EMP02', person: 'Victoria', kind: 'Employer', company: 'Bluebird Health', title: 'Program Lead', started: '2021-08-02', ended: '', schedule: 'semimonthly', pay1: '6', pay2: '20', rule: 'before',
    status: 'active', values: { calendar: '', vacation: '22', personal: '817.07', resets: false, accrual: '6, 20', accrualHours: '6.6' },
    schedText: '6th and 20th', calendar: '', calendarStatus: 'none', nextPaydays: ['2027-01-06'], paydayCount: 24, onCalendar: 0, links: [] },
  { id: 'EMP03', person: 'Ahmed', kind: 'Side hustle', company: 'Weekend photo shoots', started: '2026-06-01', status: 'side', values: {}, account: 'a separate account', calendar: '', calendarStatus: 'none', nextPaydays: [], links: [] },
  { id: 'EMP04', person: 'Ahmed', kind: 'Employer', company: 'Contoso Partners', started: '2019-01-07', ended: '2024-03-01', status: 'past', values: { vacation: '15' }, schedText: 'No pay schedule', calendar: '', calendarStatus: 'none', nextPaydays: [], links: [] }] };

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  for (const width of [390, 1280]) {
    const L = 'full ' + width;
    console.log('\nfull dashboard @ ' + width + 'px');
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    page.on('dialog', d => d.accept());
    await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof CarEmployers === 'function', null, { timeout: 15000 }).catch(() => {});
    await page.evaluate(PAYLOAD => {
      window.__posts = []; window.__gets = []; window.__reply = { ok: true, saved: 'Saved Northwind Labs. CONFIG updated: vacation days (pto_vacation_days).' };
      window.apiGet = (u, t, p) => { window.__gets.push(JSON.parse(JSON.stringify(p))); return Promise.resolve(p.action === 'employers' ? JSON.parse(JSON.stringify(PAYLOAD)) : { ok: true, id: 'RES-9', resource: {} }); };
      window.apiPost = (u, t, b) => { window.__posts.push(JSON.parse(JSON.stringify(b))); return Promise.resolve(window.__reply); };
      const host = document.createElement('div'); host.id = 'emprobe'; host.style.padding = '0 12px'; document.body.prepend(host);
      ReactDOM.createRoot(host).render(React.createElement(CarEmployers, { apiUrl: 'https://vera.test/exec', apiToken: 't' }));
    }, PAYLOAD);
    await wait(400);
    const txt = sel => page.$eval('#emprobe ' + sel, n => n.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');
    const click = sel => page.evaluate(sel => { const n = document.querySelector('#emprobe ' + sel); if (n) n.click(); return !!n; }, sel);
    const cards = await page.$$eval('#emprobe .emp-list .emp-card', ns => ns.map(n => n.innerText.replace(/\s+/g, ' ').trim()));
    check(L + ': Career’s Direction tile lists Employers, so the tab can be reached', await page.evaluate(() => typeof vnGroupOf_ === 'function' && vnGroupOf_('career', 'employers') === 'direction'));
    check(L + ': three live cards (two employers, a side hustle); Past folded', cards.length === 3 && await page.$('#emprobe .emp-past') !== null && !/Contoso Partners Past/.test(await txt('.emp-list')), JSON.stringify(cards));
    check(L + ': Ahmed’s card: calendar, paydays, office, PTO, policies', /Northwind Labs Active/.test(cards[0]) && /Work calendar 📅 Northwind Calendar/.test(cards[0]) && /Every other Friday · next Fri Jan 15/.test(cards[0])
      && /200 Harbor Way · 3 days a week/.test(cards[0]) && /20 days vacation/.test(cards[0]) && /1 link → Resources/.test(cards[0]) && /Leave policy/.test(cards[0]), cards[0]);
    check(L + ': Victoria’s card says no paydays go on a calendar until you pick hers', /Work calendar Not set/.test(cards[1]) && /not on any calendar until you pick hers/.test(cards[1]) && /6th and 20th · next Wed Jan 6/.test(cards[1]), cards[1]);
    check(L + ': the side hustle has no paydays and shows its account', /Side hustle/.test(cards[2]) && /None · no paydays/.test(cards[2]) && /a separate account/.test(cards[2]), cards[2]);
    await click('.emp-past-toggle'); await wait(80);
    check(L + ': Past opens on a tap', /Contoso Partners/.test(await txt('.emp-past')) && (await page.$$('#emprobe .emp-past .emp-card')).length === 1);
    // Edit Ahmed's
    await page.evaluate(() => document.querySelector('#emprobe .emp-list .emp-card .emp-edit').click()); await wait(100);
    check(L + ': the form opens filled from CONFIG, marked CONFIG', await page.$eval('#emprobe .emp-vacation', n => n.value) === '20' && await page.$eval('#emprobe .emp-calendar', n => n.value) === 'Northwind Calendar'
      && /CONFIG/.test(await txt('.emp-form')) && /saving writes them back/.test(await txt('.emp-form')));
    check(L + ': every 2 weeks asks for a real payday', await page.$('#emprobe .emp-payfrom') !== null && await page.$('#emprobe .emp-pay2') === null);
    await click('.emp-sched-semimonthly'); await wait(60);
    check(L + ': twice a month asks for two dates', await page.$('#emprobe .emp-pay1') !== null && await page.$('#emprobe .emp-pay2') !== null);
    await click('.emp-sched-biweekly'); await wait(60);
    await page.fill('#emprobe .emp-vacation', '22'); await wait(40);
    await click('.emp-save'); await wait(200);
    let posts = await page.evaluate(() => window.__posts);
    check(L + ': Save sends the profile with its CONFIG fields', posts[0] && posts[0].action === 'employer_save' && posts[0].id === 'EMP01' && posts[0].vacation === '22' && posts[0].calendar === 'Northwind Calendar' && !('mode' in posts[0]), JSON.stringify(posts[0]));
    check(L + ': …and says what changed, in green', /CONFIG updated: vacation days/.test(await txt('.emp-msg')) && await page.$('#emprobe .emp-msg-bad') === null);
    // A new job
    await page.evaluate(() => document.querySelector('#emprobe .emp-list .emp-card .emp-newjob').click()); await wait(100);
    check(L + ': + New job explains the switch', /ends the day before this one starts and moves to Past/.test(await txt('.emp-form')));
    await page.fill('#emprobe .emp-company', 'Fabrikam'); await wait(40);
    check(L + ': …and won’t save without a start date', await page.$eval('#emprobe .emp-save', n => n.disabled));
    await page.fill('#emprobe .emp-started', '2027-04-05'); await wait(40);
    await page.evaluate(() => { window.__reply = { ok: true, bad: true, saved: 'Saved Fabrikam. Paydays saved, but VERA can’t find the calendar “Fabrikam Calendar”.' }; });
    await click('.emp-save'); await wait(200);
    posts = await page.evaluate(() => window.__posts);
    check(L + ': the new job is sent with its person and start', posts[1] && posts[1].person === 'Ahmed' && posts[1].company === 'Fabrikam' && posts[1].started === '2027-04-05' && !posts[1].id, JSON.stringify(posts[1]));
    check(L + ': a save that half-worked shows in amber', await page.$('#emprobe .emp-msg-bad') !== null && /can’t find the calendar/.test(await txt('.emp-msg')));
    // Links
    await page.evaluate(() => document.querySelector('#emprobe .emp-list .emp-card:nth-child(2) .emp-addlink').click()); await wait(80);
    await page.fill('#emprobe .emp-link-name', 'Benefits guide'); await page.fill('#emprobe .emp-link-url', 'example.com/benefits'); await wait(40);
    await click('.emp-link-save'); await wait(200);
    let gets = await page.evaluate(() => window.__gets.filter(g => g.action !== 'employers'));
    check(L + ': + Link adds a Resources row tagged with the job and its kind', gets[0] && gets[0].action === 'add_resource' && gets[0].tags === 'emp:EMP02, kind:leave' && gets[0].appliesTo === 'Victoria' && gets[0].url === 'https://example.com/benefits', JSON.stringify(gets[0]));
    check(L + ': …and says where it went', /Added “Benefits guide” to Bluebird Health and to Resources/.test(await txt('.emp-msg')));
    await click('.emp-unlink'); await wait(200);
    gets = await page.evaluate(() => window.__gets.filter(g => g.action !== 'employers'));
    check(L + ': Unlink keeps the row, drops only the job tags', gets[1] && gets[1].action === 'update_resource' && gets[1].id === 'RES-1' && gets[1].tags === 'Parental', JSON.stringify(gets[1]));
    check(L + ': buttons big enough to tap', await page.$$eval('#emprobe .emp-sched button', ns => ns.length === 0 || ns.every(n => n.getBoundingClientRect().height >= 36)));
    check(L + ': no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
    // Resources: grouped by employer, past folded, the picker
    await page.evaluate(PAYLOAD => {
      document.getElementById('emprobe').remove();
      const host = document.createElement('div'); host.id = 'resprobe'; document.body.prepend(host);
      const RES = [{ id: 'RES-2', name: 'County trash', category: 'Other', appliesTo: 'Both', url: 'https://example.com/t', tags: 'Housing' },
        { id: 'RES-1', name: 'Leave policy', category: 'HR & Benefits', appliesTo: 'Ahmed', url: 'https://example.com/leave', tags: 'Parental, emp:EMP01, kind:leave' },
        { id: 'RES-3', name: 'Old handbook', category: 'HR & Benefits', appliesTo: 'Ahmed', url: 'https://example.com/old', tags: 'emp:EMP04, kind:handbook' },
      ];
      window.__updates = [];
      ReactDOM.createRoot(host).render(React.createElement(ResourcesView, { apiUrl: 'x', apiToken: 't', resources: RES, loading: false, busy: false, onAdd: () => Promise.resolve(), onUpdate: (id, f) => { window.__updates.push({ id, f }); return Promise.resolve(); }, onDelete: () => {} }));
    }, PAYLOAD);
    await wait(300);
    const rtxt = await page.$eval('#resprobe', n => n.innerText.replace(/\s+/g, ' ').trim());
    check(L + ': Resources: the employer group first, your own links after', /^.*NORTHWIND LABS · AHMED’S EMPLOYER.*Leave policy.*OTHER.*County trash/i.test(rtxt) && rtxt.search(/NORTHWIND/i) < rtxt.search(/County trash/), rtxt.slice(0, 300));
    check(L + ': …the job tags hidden, your own shown', /Parental/.test(rtxt) && !/emp:EMP01/.test(rtxt));
    check(L + ': …Past employers folded', /PAST EMPLOYERS \(1\)/i.test(rtxt) && !/Old handbook/.test(rtxt));
    await page.evaluate(() => Array.from(document.querySelectorAll('#resprobe button')).find(b => b.textContent === '✏').click()); await wait(100);
    check(L + ': editing shows the employer picker set to the job, and its kind', await page.$eval('#resprobe .res-emp', n => n.value) === 'EMP01' && await page.$eval('#resprobe .res-kind', n => n.value) === 'leave');
    await page.selectOption('#resprobe .res-emp', ''); await wait(50);
    await page.evaluate(() => Array.from(document.querySelectorAll('#resprobe button')).find(b => b.textContent === 'Save Changes').click()); await wait(150);
    const up = await page.evaluate(() => window.__updates);
    check(L + ': taking the employer off saves plain tags', up[0] && up[0].id === 'RES-1' && up[0].f.tags === 'Parental' && !('emp' in up[0].f), JSON.stringify(up));
    // The ladder: banner, prompt and apply (career data passed in), then the map's company, Show past and Before.
    await page.evaluate(PAYLOAD => {
      document.getElementById('resprobe').remove();
      window.__posts = []; window.__reply = { ok: true, saved: 'Ladder updated: Senior Manager reached; Senior Manager at Northwind Labs is your current rung; 1 closed.' };
      const CAREER = { ok: true, employer: 'Northwind Labs', tracks: [{ id: 'fpa', name: 'FP&A' }, { id: 'pmo', name: 'Program & Project Management' }], readiness: {}, package: {}, constraints: { values: {} },
        ladder: [{ id: 'R1', title: 'Analyst', status: 'reached', track: 'fpa', company: 'Contoso', start: '2016', end: '2019' },
          { id: 'R2', title: 'Senior Analyst', status: 'current', track: 'fpa', company: 'Contoso', moveType: 'internal' },
          { id: 'R3', title: 'Manager', status: 'next', track: 'fpa', company: 'Contoso', moveType: 'internal' },
          { id: 'R4', title: 'Director', status: 'future', track: 'fpa', company: 'Contoso', moveType: 'internal' },
          { id: 'R5', title: 'Director, Programs', status: 'future', track: 'pmo', company: '', moveType: 'external' },
          { id: 'R6', title: 'Old Lead', status: 'closed', track: 'pmo', company: 'Fabrikam', moveType: 'internal' },
          { id: 'R7', title: 'Director, Growth', status: 'future', track: 'fpa', company: '', moveType: 'either' }] };
      window.__career = CAREER;
      const host = document.createElement('div'); host.id = 'ladprobe'; document.body.prepend(host);
      ReactDOM.createRoot(host).render(React.createElement(CarEmployers, { apiUrl: 'x', apiToken: 't', career: CAREER, onCareerReload: () => { window.__reloaded = true; } }));
    }, PAYLOAD);
    await wait(400);
    const ltxt = sel => page.$eval('#ladprobe ' + sel, n => n.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');
    check(L + ': a banner when the ladder still shows another company', /The ladder still shows you at Contoso, but you’re at Northwind Labs now\./.test(await ltxt('.emp-ladder-banner')), await ltxt('.emp-ladder-banner'));
    await page.evaluate(sel => document.querySelector(sel).click(), '#ladprobe .emp-ladder-open'); await wait(120);
    const rungs = await page.$$eval('#ladprobe .emp-ladder-rung', ns => ns.map(n => n.innerText.replace(/\s+/g, ' ').trim()));
    check(L + ': the prompt lists the old company’s unreached rungs and ones with no company, never outside ones', rungs.length === 3 && /^Manager/.test(rungs[0]) && /^Director · future/.test(rungs[1]) && /^Director, Growth/.test(rungs[2]), JSON.stringify(rungs));
    check(L + ': …says what happens to the current rung and the new one', /Senior Analyst · Contoso becomes reached/.test(await ltxt('.emp-ladder')) && /Senior Manager · Northwind Labs becomes your current rung/.test(await ltxt('.emp-ladder')));
    await page.evaluate(() => document.querySelectorAll('#ladprobe .emp-ladder-rung')[1].querySelector('.emp-ladder-target').click()); await wait(60);
    await page.evaluate(sel => document.querySelector(sel).click(), '#ladprobe .emp-ladder-apply'); await wait(200);
    let lp = await page.evaluate(() => window.__posts);
    check(L + ': Apply sends the switch, close by default and the one you changed', lp[0] && lp[0].action === 'career_ladder_switch' && lp[0].title === 'Senior Manager' && lp[0].company === 'Northwind Labs' && lp[0].oldCompany === 'Contoso' && lp[0].employerId === 'EMP01' && JSON.stringify(lp[0].choices) === JSON.stringify({ R4: 'target' }), JSON.stringify(lp[0]));
    check(L + ': …says what changed and reloads the career data', /Ladder updated/.test(await ltxt('.emp-msg')) && await page.evaluate(() => !!window.__reloaded));
    const card0 = await page.$eval('#ladprobe .emp-list .emp-card', n => n.innerText.replace(/\s+/g, ' ').trim());
    check(L + ': the active card has its ladder line (no-company rungs count)', /Ladder at Northwind Labs 1 internal rung · next: Director, Growth/.test(card0), card0);
    // the map
    await page.evaluate(() => {
      document.getElementById('ladprobe').remove();
      window.apiGet = () => Promise.resolve({ ok: true, marketStations: [], benchmarks: [] });
      const host = document.createElement('div'); host.id = 'mapprobe'; host.style.width = '100%'; document.body.prepend(host);
      ReactDOM.createRoot(host).render(React.createElement(CarMap, { data: window.__career, apiUrl: 'x', apiToken: 't', onAdd: () => {} }));
    });
    await wait(400);
    const mtxt = () => page.$eval('#mapprobe', n => n.innerText.replace(/\s+/g, ' ').trim());
    check(L + ': the map names the company (on You or its panel)', /Senior Analyst · Northwind Labs/.test(await mtxt()), (await mtxt()).slice(0, 200));
    check(L + ': past folded: a Before line, no closed station', /▸ Before · 1 reached rung/.test(await mtxt()) && await page.$('#mapprobe .car-map-st.closed') === null);
    await page.evaluate(sel => document.querySelector(sel).click(), '#mapprobe .car-map-past'); await wait(150);
    check(L + ': Show past: Before lists what you reached, closed rungs faded on their track', /BEFORE · REACHED Analyst · Contoso · 2016–2019/.test(await mtxt()) && await page.$('#mapprobe .car-map-st.closed') !== null
      && await page.$eval('#mapprobe .car-map-st.closed', n => n.getAttribute('opacity')) === '0.38');
    check(L + ': no sideways scroll with the map', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
    check(L + ': no page errors', errs.length === 0, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
