// Career map (North Star › Map). Pins:
//  - carTitleGroups_ groups TESS titles (case, spacing, notes ignored) for both the map and the snapshot;
//  - market stations: last 90 days, found 2+ times, Associate Director or above, on a track, not on the ladder, top 3 a track;
//  - the pipeline endpoint carries them; North Star opens on the Map, with a Ladder switch;
//  - stations per track, filters, the panel's readiness, pay (target or market median) and closest gaps;
//  - "+ Add to ladder" opens the rung form filled in; without TESS the map is the ladder only, and says so.
// Invented roles, people and figures only.
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const CAR = read('Career.js'), APP = read('docs/app.js'), INDEX = read('docs/index.html');
const { sandbox } = require('./career_fixtures.js')(read);
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;

console.log('market stations');
{
  const S = sandbox({});
  const row = (title, track, dateFound, salaryRange, status) => ({ title, track, dateFound, salaryRange: salaryRange || '', status: status || 'New' });
  S.R = [
    row('Director, Finance Transformation', 'tx', '2026-12-01', '$190k - $220k'),
    row('Director, Finance Transformation (Remote)', 'tx', '2026-11-10', '$200,000 - $240,000', 'Saved'),
    row('Associate Director, FP&A', 'fpa', '2026-12-10', '$160k-$180k'), row('associate  director, fp&a', 'fpa', '2026-12-12'),
    row('Senior Manager, FP&A', 'fpa', '2026-12-02'), row('Senior Manager, FP&A', 'fpa', '2026-12-03'),
    row('Director, PMO', 'pmo', '2026-08-01'), row('Director, PMO', 'pmo', '2026-08-02'),
    row('Director, Business Partnering', 'bp', '2026-12-05'),
    row('VP, Finance', 'unassigned', '2026-12-05'), row('VP, Finance', 'unassigned', '2026-12-06'),
    row('Director, Program Management', 'pmo', '2026-12-01'), row('Director, Program Management', 'pmo', '2026-12-02'),
    row('Director, Portfolio Office', 'pmo', '2026-12-01'), row('Director, Portfolio Office', 'pmo', '2026-12-02'), row('Director, Portfolio Office', 'pmo', '2026-12-03'),
    row('Senior Director, Programs', 'pmo', '2026-12-01'), row('Senior Director, Programs', 'pmo', '2026-12-02'),
    row('VP, Programs', 'pmo', '2026-12-01'), row('VP, Programs', 'pmo', '2026-12-02')];
  S.L = [{ title: 'Associate Director, FP&A', track: 'fpa', status: 'next' }];
  const G = vm.runInContext('carTitleGroups_(R)', S);
  const tx = G.find(g => g.track === 'tx');
  check('titles group across case, spacing and (notes), with count, range, saved', tx.n === 2 && tx.lo === 190000 && tx.hi === 240000 && tx.saved === 1 && G.filter(g => /associate director, fp&a/i.test(g.title)).length === 1, J(tx));
  const M = vm.runInContext('carMarketStations_(R, L, "2026-12-23")', S);
  const titles = M.map(m => m.track + ':' + m.title);
  check('found twice in 90 days, at Associate Director or above, on a track, not on the ladder', titles.includes('tx:Director, Finance Transformation') &&
        !titles.some(t => /Senior Manager|PMO$|Business Partnering|VP, Finance|Associate Director, FP&A/.test(t)), J(titles));
  check('top 3 a track, most found first', J(M.filter(m => m.track === 'pmo').map(m => m.title)) === J(['Director, Portfolio Office', 'Director, Program Management', 'Senior Director, Programs']), J(M.filter(m => m.track === 'pmo')));
  check('each station carries level, count and the pay range seen', J(M.find(m => m.track === 'tx')) === J({ track: 'tx', title: 'Director, Finance Transformation', level: 'Director', count: 2, lo: 190000, hi: 240000 }));
  check('the pipeline endpoint carries them, from the agent’s rows', /out\.marketStations = carMarketStations_\(rows\.filter\(function\(r\) \{ return r\.source === 'agent'; \}\), carReadLadder_\(\),/.test(CAR));
  check('both built files have the map and the switch', [APP, INDEX].every(t => t.indexOf('function CarMap({data,apiUrl,apiToken,onAdd})') !== -1 && t.indexOf("var[view,setView]=React.useState('map');") !== -1));
}

const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
(async () => {
  if (!HAS_BROWSER) { console.log('\n(the screen: skipped, no browser here)\n\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }
  const { chromium } = require('playwright');
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  for (const width of (process.env.VERA_CTL_FAST ? [390] : [390, 1280])) {
    console.log('\nNorth Star › Map @' + width);
    const page = await browser.newPage({ viewport: { width, height: 1100 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'load' });
    const render = (withTess) => page.evaluate((withTess) => {
      const crit = (id, status, name) => ({ id, status, name, group: 'tx', evidenceIds: [] });
      const data = { tracks: [{ id: 'fpa', name: 'FP&A' }, { id: 'pmo', name: 'Program & Project Management' }, { id: 'tx', name: 'Transformation' }, { id: 'bp', name: 'Business partner' }],
        ladder: [{ id: 'c', title: 'Senior Manager, FP&A', track: 'fpa', status: 'current', start: '2024' },
          { id: 'n', title: 'Associate Director, FP&A', track: 'fpa', status: 'next', moveType: 'internal', payTarget: '$175,000' },
          { id: 'f', title: 'Director, Finance Transformation', track: 'tx', status: 'future', moveType: 'external' },
          { id: 'e', title: 'Associate Director, Programs', track: 'pmo', status: 'future', moveType: 'either', payTarget: '$150k' }],
        readiness: { fpa: { pct: 70, verdict: 'stretch', criteria: [crit('a', 'proven', 'Planning'), crit('b', 'partial', 'Investment decisions'), crit('c', 'gap', 'People leadership')] },
          tx: { pct: 50, verdict: 'not-ready', criteria: [crit('d', 'gap', 'Data & AI enablement'), crit('e', 'partial', 'Change & adoption'), crit('f', 'partial', 'Automation roadmap'), crit('g', 'gap', 'Strategic direction')] },
          pmo: { pct: 40, verdict: 'not-ready', criteria: [] }, bp: { pct: 30, verdict: 'not-ready', criteria: [] } },
        package: { base: '148000' }, constraints: { values: { baseFloor: '160000' } }, intents: [], criteria: [],
        careerOs: withTess ? { map: { date: '2026-12-23', stations: [
          { track: 'fpa', title: 'VP, FP&A', level: 'VP', move: 'external', payLo: 260000, payHi: 320000, payBasis: 'DC area base, Dec 2026', criteria: ['People leadership', 'Investment decisions'], rubric: [{ name: 'Board-level reporting', from: 'industry standard', grade: 'gap' }, { name: 'AI-assisted forecasting', from: '7 postings', grade: '' }], why: 'Where the FP&A line tops out.' },
          { track: 'tx', title: 'Transformation Director · fintech', level: 'Director', move: 'external', stretch: true, industry: 'Fintech', criteria: [], why: 'Same skills, faster industry.' },
          { track: 'tx', title: 'Director, Finance Transformation', move: 'external', payLo: 200000, payHi: 240000, payBasis: 'DC area base, Dec 2026', criteria: [], why: 'Owns systems, data and process across Finance.' }],
          focus: { month: '2027-01', items: [{ trend: 'AI in the forecast cycle is expected.', evidence: '7 of 18 postings.', chase: 'A win where AI shortens a planning cycle you own.' }], sources: [{ name: 'Newsletter A', url: 'https://example.com/a' }, { name: 'TESS, last 30 days', url: '' }] } } } : { map: { stations: [] } } };
      const pipe = withTess ? { ok: true, configured: true, benchmarks: [{ track: 'tx', level: 'Director', count: 4, lo: 190000, hi: 230000, mid: 210000 }],
        marketStations: [{ track: 'tx', title: 'Senior Director, Transformation', level: 'Senior Director', count: 3, lo: 220000, hi: 260000 }, { track: 'fpa', title: 'VP, FP&A', level: 'VP', count: 3, lo: 270000, hi: 300000 }] } : { ok: true, configured: false };
      window.__posts = [];
      window.apiGet = (u, t, p) => Promise.resolve(p.action === 'career_pipeline' ? pipe : { ok: true });
      document.body.innerHTML = '<div id="t" style="padding:0 16px"></div>';
      window.__root && window.__root.unmount();
      window.__root = ReactDOM.createRoot(document.getElementById('t'));
      window.__root.render(React.createElement(CarNorthStar, { data, busy: false, apiUrl: 'x', apiToken: 't', post: (a, b) => { window.__posts.push({ a, b }); return Promise.resolve(true); } }));
    }, withTess);
    await render(true);
    await page.waitForTimeout(300);
    const txt = () => page.evaluate(() => document.body.innerText);
    check('North Star opens on the Map', await page.$eval('.car-ns-map', n => n.getAttribute('aria-pressed')) === 'true' && !!(await page.$('.car-map svg')));
    const ids = await page.$$eval('.car-map-st', ns => ns.map(n => n.dataset.id + ':' + (n.dataset.kind || 'you')));
    check('your three rungs (one with Career OS context), two Career OS roles, one market station and you', J(ids.sort()) === J(['m-0:market', 'o-0:os', 'o-1:os', 'r-e:rung', 'r-f:rung', 'r-n:rung', 'you:you']), J(ids));
    const dedupe = await page.evaluate(() => carMapStations([], [{ track: 'tx', title: 'Head of X (Remote)', count: 2 }], [{ track: 'tx', title: 'head of x' }]).map(x => x.kind));
    check('a Career OS role wins over the same TESS title', J(dedupe) === J(['os']), J(dedupe));
    check('you first: base and floor', /Senior Manager, FP&A/.test(await page.$eval('.car-map-panel', n => n.innerText)) && /\$148k/.test(await txt()) && /\$160k/.test(await txt()));
    await page.click('.car-map-st[data-id="o-0"]'); await page.waitForTimeout(80);
    let po = await page.$eval('.car-map-panel', n => n.innerText);
    check('a Career OS role: readiness on its rubric (graded rows only), and why', /17% ready/.test(po) && /Rubric · 4 criteria/i.test(po) && /Where the FP&A line tops out\./.test(po) && /From the Career OS map of 2026-12-23\. Not on your ladder\./.test(po), po);
    const rows = await page.$$eval('.car-map-rubric tr', ns => ns.map(n => n.innerText.replace(/\s+/g, ' ').trim()));
    check('…VERA criteria graded by VERA, Career OS criteria graded by the Career OS or not yet', rows.length === 4 && /People leadership VERA criterion · graded by VERA Gap/.test(rows[0]) && /Investment decisions VERA criterion · graded by VERA Partial/.test(rows[1]) &&
          /Board-level reporting Added by the Career OS · industry standard · graded by the Career OS Gap/.test(rows[2]) && /AI-assisted forecasting Added by the Career OS · 7 postings not graded/.test(rows[3]), J(rows));
    check('TESS wins on pay: its range for this title, with the Career OS estimate listed', /TESS range mid\s*\$285k/i.test(po) && /TESS: 3 postings for this title, \$270k–\$300k\./.test(po) && /Career OS estimate: \$260k–\$320k \(DC area base, Dec 2026\)\. TESS wins\./.test(po), po);
    await page.click(".car-map-os .car-map-add"); await page.waitForTimeout(120);
    const osForm = await page.evaluate(() => { const d = document.querySelector('.modal'); return d ? Array.from(d.querySelectorAll('input,select,textarea')).map(n => n.value) : null; });
    check('+ Add to ladder from a Career OS role: title, level, track, outside, its pay range, its why', osForm && osForm[0] === 'VP, FP&A' && osForm.includes('fpa') && osForm.includes('external') && osForm.includes('$260k–$320k') && osForm.includes('Where the FP&A line tops out.'), J(osForm));
    await page.click('.modal .btn-ghost:has-text("Cancel")'); await page.waitForTimeout(80);
    await page.click('.car-map-st[data-id="o-1"]'); await page.waitForTimeout(80);
    po = await page.$eval('.car-map-panel', n => n.innerText);
    check('a stretch shows as one, with its industry', /Stretch/.test(po) && /Fintech/.test(po), po);
    check('the map says which Career OS map it shows', /Career OS map: 2026-12-23 · 3 roles\./.test(await txt()));
    const focus = await page.$eval('.car-focus', n => n.innerText).catch(() => '');
    check('Focus this month: the month, each trend with what to chase, and the sources', /Focus this month · January 2027/.test(focus) && /AI in the forecast cycle is expected\. 7 of 18 postings\./.test(focus) && /Chase: A win where AI shortens a planning cycle you own\./.test(focus) && /Sources: Newsletter A · TESS, last 30 days/.test(focus) && await page.$eval('.car-focus a', a => a.href) === 'https://example.com/a', focus);
    await page.click('.car-map-st[data-id="r-n"]'); await page.waitForTimeout(80);
    let p = await page.$eval('.car-map-panel', n => n.innerText);
    check('a rung with a pay target: readiness, the target against base, the change', /70% ready/.test(p) && /Pay target \(yours\)\s*\$175k/i.test(p) && /\+18%/.test(p) && /Next on your ladder/.test(p) && /Inside/.test(p), p);
    check('…and the closest gaps, partial first, proven left out', J(await page.$$eval('.car-map-gaps li', ns => ns.map(n => n.innerText.trim()))).indexOf('Investment decisions') !== -1 && !/Planning/.test(p) && p.indexOf('Investment decisions') < p.indexOf('People leadership'), p);
    await page.click('.car-map-st[data-id="r-f"]'); await page.waitForTimeout(80);
    p = await page.$eval('.car-map-panel', n => n.innerText);
    check('your rung keeps its place and gains the Career OS context: why, its estimate', /\+ Career OS context/.test(p) && /Owns systems, data and process across Finance\./.test(p) && /On your ladder/.test(p), p);
    check('…and TESS’s median for its track and level wins over the estimate', /TESS median\s*\$210k/i.test(p) && /TESS: median of 4 postings for Transformation, Director \(\$190k–\$230k\)\./.test(p) && /Career OS estimate: \$200k–\$240k \(DC area base, Dec 2026\)\. TESS wins\./.test(p), p);
    check('at most 3 closest gaps', (await page.$$('.car-map-gaps li')).length === 3);
    await page.click('.car-map-st[data-id="r-e"]'); await page.waitForTimeout(80);
    p = await page.$eval('.car-map-panel', n => n.innerText);
    check('below the floor is said', /Below your floor of \$160k/.test(p), p);
    await page.click('.car-map-st[data-id="m-0"]'); await page.waitForTimeout(80);
    p = await page.$eval('.car-map-panel', n => n.innerText);
    check('a market station says what TESS saw', /TESS found it 3 times in the last 90 days, posted at \$220k–\$260k\. Not on your ladder\./.test(p) && /Seen in the market/.test(p), p);
    await page.click('.car-map-add'); await page.waitForTimeout(120);
    const form = await page.evaluate(() => { const d = document.querySelector('.modal'); if (!d) return null; const v = Array.from(d.querySelectorAll('input,select')).map(n => n.value); return { title: d.querySelector('h2').textContent, v }; });
    check('+ Add to ladder opens the rung form, filled in: title, level, track, future, outside', form && form.title === 'Add rung' && J(form.v.slice(0, 4)) === J(['Senior Director, Transformation', 'Senior Director', 'tx', 'future']) && form.v.includes('external'), J(form));
    await page.click('.modal .btn-primary'); await page.waitForTimeout(120);
    const sent = (await page.evaluate(() => window.__posts)).pop();
    check('saving sends it as a rung', sent && sent.a === 'career_save_rung' && sent.b.rung.title === 'Senior Director, Transformation' && sent.b.rung.moveType === 'external');
    await page.click('.car-map-f:has-text("Inside")'); await page.waitForTimeout(80);
    const dim = await page.$$eval('.car-map-st.dim', ns => ns.map(n => n.dataset.id).sort());
    check('Inside dims the outside, Career OS and market stations; either stays', J(dim) === J(['m-0', 'o-0', 'o-1', 'r-f']), J(dim));
    await page.click('.car-map-f:has-text("Outside")'); await page.waitForTimeout(80);
    check('Outside dims the inside ones', J(await page.$$eval('.car-map-st.dim', ns => ns.map(n => n.dataset.id).sort())) === J(['r-n']));
    await page.click('.car-ns-ladder'); await page.waitForTimeout(80);
    check('Ladder shows the rung cards, as before', !(await page.$('.car-map')) && /Associate Director, FP&A/.test(await txt()));
    check('no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
    await render(false); await page.waitForTimeout(250);
    check('no Career OS focus: no Focus card', !(await page.$('.car-focus')));
    check('without TESS: the ladder only, and it says so', !(await page.$('.car-map-st.market')) && /TESS isn’t connected, so only your ladder is on the map\./.test(await txt()));
    check('no Career OS map yet: it says where it comes from', /No Career OS map yet\. The first-Sunday session writes career-os\/outbox\/map\.md/.test(await txt()));
    check('no page errors', !errs.length, errs.join(' | '));
    await page.screenshot({ path: path.join(__dirname, 'zz_career_map_' + width + '.png'), fullPage: true });
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  FAIL crashed: ' + e.message); console.log('\n' + pass + ' passed, ' + (fail + 1) + ' failed'); process.exit(1); });
