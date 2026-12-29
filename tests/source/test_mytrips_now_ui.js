// My Trips · Happening now (Dec 29): a trip whose dates include today gets its own section above
// Upcoming, with its day count, and the summary skips it for "next". Both dashboards. Invented trips.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || process.env.VERA_PAGES_ROOT || REPO;
const APP = fs.readFileSync(path.resolve(ROOT, 'docs/app.js'), 'utf8');
const LITE = fs.readFileSync(path.resolve(ROOT, 'docs/dashboard-lite.html'), 'utf8');

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n))
                             : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));

const block = s => { const a = s.indexOf('// ---- MyTripsPanel'), b = s.indexOf('// ---- end MyTripsPanel ----');
  return a === -1 || b === -1 ? null : s.slice(a, b); };
console.log('\nthe cards in each dashboard');
check('full: under-way cards show the day count, not the Active pill', /nowT\?React\.createElement\(MtNowLine,\{trip:t,today:mtT\}\):null,/.test(APP) && /nowT\?null:\/\*#__PURE__\*\/React\.createElement\("div",\{style:\{fontSize:13,color:'#5c9eff'/.test(APP));
check('lite: the same', /\{nowT && <MtNowLine trip=\{t\} today=\{mtT\} \/>\}/.test(LITE) && /\{!nowT && <DaysAwayChip daysAway=\{t\.daysAway\} \/>\}/.test(LITE));
check('the block still matches in both', block(APP) === block(LITE) && !!block(APP));
const T = (label, s, e, d) => ({ label, startDate: s, endDate: e, daysAway: d, tripKey: s + '|' + label, tentative: /maybe/i.test(label) });
const BASE = { ok: true, today: '2026-12-29', pencilled: [], strip: [], clashes: [], matches: [], past: [], ideas: [] };
const AWAY = Object.assign({}, BASE, { upcoming: [T('Winter in Denver', '2026-12-20', '2027-01-03', -9), T('Maybe: Lisbon', '2027-03-05', '2027-03-13', 66), T('Lake week', '2027-04-05', '2027-04-13', 97)] });
const TWO = Object.assign({}, BASE, { upcoming: [T('Family week', '2026-12-24', '2027-01-04', -5), T('Work stop', '2026-12-28', '2026-12-30', -1), T('Lake week', '2027-04-05', '2027-04-13', 97)] });
const HOME = Object.assign({}, BASE, { upcoming: [T('Lake week', '2027-04-05', '2027-04-13', 97)] });
const ONLY = Object.assign({}, BASE, { upcoming: [T('Winter in Denver', '2026-12-20', '2027-01-03', -9)] });
async function mount(page, resp) {
  return page.evaluate(resp => {
    document.querySelectorAll('#mtprobe').forEach(n => n.remove());
    if (typeof MyTripsPanel !== 'function') return { error: 'MyTripsPanel is not defined' };
    window.__calls = [];
    window.apiGet = () => Promise.resolve(JSON.parse(JSON.stringify(resp)));
    window.apiPost = () => Promise.resolve({ ok: true });
    const host = document.createElement('div'); host.id = 'mtprobe'; document.body.prepend(host);
    window.__root = ReactDOM.createRoot(host);
    window.__root.render(React.createElement(MyTripsPanel, { apiUrl: 'https://vera.test/exec', apiToken: 't',
      renderUpcoming: (list, which, today) => { window.__calls.push({ which, today, labels: list.map(t => t.label) });
        return React.createElement('div', { className: 'mt-probe-' + which }, list.map(t => React.createElement('div', { key: t.tripKey }, t.label, which === 'now' ? React.createElement(MtNowLine, { trip: t, today }) : null))); } }));
    return {};
  }, resp);
}
const txt = (page, sel) => page.evaluate(s => { const n = document.querySelector('#mtprobe ' + s); return n ? n.textContent : null; }, sel);
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const vendor = {
    'react.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react.min.js'), 'utf8'),
    'react-dom.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react-dom.min.js'), 'utf8'),
    'babel.min.js': fs.readFileSync(require.resolve('@babel/standalone/babel.min.js'), 'utf8'),
  };
  for (const [label, kind] of [['full dashboard', 'full'], ['dashboard-lite', 'lite']]) {
    for (const width of [390, 1280]) {
      console.log('\n' + label + ' @ ' + width + 'px');
      const page = await browser.newPage({ viewport: { width, height: 1000 } });
      const errors = []; page.on('pageerror', e => errors.push(e.message));
      if (kind === 'lite') {
        await page.route('**/*', r => { const u = r.request().url();
          for (const n of Object.keys(vendor)) if (u.includes(n)) return r.fulfill({ contentType: 'application/javascript', body: vendor[n] });
          if (u.startsWith('https://vera.test/')) return r.fulfill({ contentType: 'text/html', body: LITE });
          return r.fulfill({ contentType: 'application/json', body: '{"ok":false}' }); });
        await page.addInitScript(() => { localStorage.setItem('vera_url', 'https://vera.test/exec'); localStorage.setItem('vera_token', 't'); });
        await page.goto('https://vera.test/dashboard-lite.html', { waitUntil: 'networkidle' });
      } else {
        await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'domcontentloaded' });
      }
      const m = await mount(page, AWAY); await page.waitForTimeout(400);
      if (m.error) { fail++; console.log('  FAIL ' + m.error); await page.close(); continue; }
      const all = await txt(page, '');
      check('summary: on the trip now, back its last day, and next is the next one', /3 on the calendar · 0 pencilled in · on Winter in Denver now, back Jan 3 · next is Maybe: Lisbon in 66 days/.test(all), all && all.slice(0, 140));
      check('a Happening now section, above Upcoming', await page.evaluate(() => { const n = document.querySelector('#mtprobe .mt-now'), u = document.querySelector('#mtprobe .mt-upcoming'); return !!n && !!u && !!(n.compareDocumentPosition(u) & Node.DOCUMENT_POSITION_FOLLOWING); }));
      const calls = await page.evaluate(() => window.__calls.slice(-2));
      check('the trip under way is asked for as "now", the rest as "later", with the panel\'s today', calls.length === 2 && calls[0].which === 'now' && calls[0].labels.join() === 'Winter in Denver' && calls[1].which === 'later' && calls[1].labels.join() === 'Maybe: Lisbon,Lake week' && calls[0].today === '2026-12-29', JSON.stringify(calls));
      check('the card says the day and when you\'re back', /Day 10 of 15 · back Sun, Jan 3 \(5 days\)/.test(await txt(page, '.mt-now-line')), await txt(page, '.mt-now-line'));
      check('…with a bar two-thirds along', await page.evaluate(() => document.querySelector('#mtprobe .mt-now-line div div').style.width) === '67%');
      await mount(page, TWO); await page.waitForTimeout(400);
      const two = await page.evaluate(() => window.__calls.slice(-2));
      check('two trips at once: both under Happening now, soonest back first', two[0].which === 'now' && two[0].labels.join() === 'Work stop,Family week', JSON.stringify(two));
      check('…and both in the summary', /on Work stop and Family week now, back Dec 30 · next is Lake week/.test(await txt(page, '')));
      await mount(page, HOME); await page.waitForTimeout(400);
      check('not away: no Happening now section', !(await txt(page, '.mt-now')) && /next is Lake week in 97 days/.test(await txt(page, '')));
      await mount(page, ONLY); await page.waitForTimeout(400);
      check('away with nothing after: Upcoming says so', /Nothing else on the calendar yet\./.test(await txt(page, '.mt-upcoming')) && !/next is/.test(await txt(page, '')));
      const lastDay = await page.evaluate(() => { const h = React.createElement; const d = document.createElement('div'); document.body.appendChild(d); ReactDOM.flushSync(() => ReactDOM.createRoot(d).render(h(MtNowLine, { trip: { startDate: '2026-12-28', endDate: '2026-12-30' }, today: '2026-12-30' }))); const t = d.textContent; d.remove(); return t; });
      check('the last day says "back today"', /Day 3 of 3 · back today/.test(lastDay), lastDay);
      if (width === 390) check('no sideways scroll at phone width', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
      check('no page errors', errors.length === 0, errors.join(' | '));
      await page.close();
    }
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
