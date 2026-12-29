// Budget alerts on the dashboards (Dec 29): a banner at the top of Money › Budget and one line on
// Money › Summary, the same in the full and lite dashboards. Red / orange / amber, worst first; nothing
// flagged → nothing drawn. Invented numbers.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || process.env.VERA_PAGES_ROOT || REPO;
const APP = fs.readFileSync(path.resolve(ROOT, 'docs/app.js'), 'utf8');
const LITE = fs.readFileSync(path.resolve(ROOT, 'docs/dashboard-lite.html'), 'utf8');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));

const block = s => { const a = s.indexOf('// ---- Budget alerts (Money'), b = s.indexOf('function BudgetTab(props){', a); return a === -1 || b === -1 ? null : s.slice(a, b); };
console.log('\nwhere it sits');
check('the block is word for word the same in both dashboards', !!block(APP) && block(APP) === block(LITE));
const wire = s => s.indexOf('h(BudgetAlertsBanner,{apiUrl:props.apiUrl,apiToken:props.apiToken}),wiBar,') !== -1
  && s.indexOf("tiles,h(BudgetAlertsLine,{apiUrl:props.apiUrl,apiToken:props.apiToken,onOpen:function(){go('budget');}}),lines,") !== -1;
check('the banner opens the Budget page and the line sits under the Summary tiles, in both', wire(APP) && wire(LITE));

const AL = [
  { label: 'Restaurants & takeout', level: 'red', wording: 'way over the ceiling', amount: 900, ceiling: 640, floor: false },
  { label: 'Savings', level: 'red', wording: 'well below the floor', amount: 1900, ceiling: 2560, floor: true },
  { label: 'Groceries', level: 'orange', wording: 'slightly over the ceiling', amount: 1350, ceiling: 1280, floor: false },
  { label: 'Rent', level: 'amber', wording: 'too close to the ceiling', amount: 3700, ceiling: 3840, floor: false },
  { label: 'Card fees', level: 'amber', wording: 'too close to the ceiling', amount: 125, ceiling: 128, floor: false }];
const AMBER = AL.slice(3);
async function mount(page, comp, alerts, ok) {
  return page.evaluate(([comp, alerts, ok]) => {
    document.querySelectorAll('#bgaprobe').forEach(n => n.remove());
    if (typeof window[comp] !== 'function' && typeof eval(comp) !== 'function') return { error: comp + ' is not defined' };
    window.__asked = []; window.__opened = 0;
    window.apiGet = (u, t, q) => { window.__asked.push(q.action); return Promise.resolve(ok === false ? { ok: false } : { ok: true, rows: [], alerts }); };
    const host = document.createElement('div'); host.id = 'bgaprobe'; document.body.prepend(host);
    ReactDOM.createRoot(host).render(React.createElement(eval(comp), { apiUrl: 'https://vera.test/exec', apiToken: 't', onOpen: () => { window.__opened++; } }));
    return {};
  }, [comp, alerts, ok]);
}
const q = (page, fn) => page.evaluate(fn);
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
      let m = await mount(page, 'BudgetAlertsBanner', AL); await page.waitForTimeout(300);
      if (m.error) { fail++; console.log('  FAIL ' + m.error); await page.close(); continue; }
      const b = await q(page, () => { const r = document.querySelector('#bgaprobe .bga-banner'); return r ? { cls: r.className, head: r.querySelector('.bga-head').textContent,
        lines: [...r.querySelectorAll('.bga-line')].map(l => l.className.replace('bga-line ', '') + '|' + l.textContent), border: getComputedStyle(r).borderColor } : null; });
      const asked = await q(page, () => window.__asked);
      check('the banner reads the budget route once', asked.filter(a => a === 'budget').length === 1, asked.join());
      check('a banner, red when anything is red, counting every line', b && /bga-red/.test(b.cls) && b.head === '▲ 5 budget lines need a look', b && b.head);
      check('lines worst first: red, red, orange, amber, amber', b && b.lines.map(l => l.split('|')[0]).join() === 'bga-line-red,bga-line-red,bga-line-orange,bga-line-amber,bga-line-amber', b && b.lines.join(' / '));
      check('each line: category, your wording, and the dollars (no Ceiling %)', b && b.lines[0].split('|')[1] === 'Restaurants & takeoutway over the ceiling$900 a month · ceiling $640' && !/%/.test(b.lines.join('')), b && b.lines[0]);
      check('Savings says floor, not ceiling', b && /\$1,900 a month · floor \$2,560/.test(b.lines[1]), b && b.lines[1]);
      m = await mount(page, 'BudgetAlertsBanner', AMBER); await page.waitForTimeout(300);
      const amb = await q(page, () => { const r = document.querySelector('#bgaprobe .bga-banner'); return r ? r.className + '|' + r.querySelector('.bga-head').textContent : null; });
      check('only "too close" lines: an amber banner with ●', amb === 'bga-banner bga-amber|● 2 budget lines need a look', amb);
      m = await mount(page, 'BudgetAlertsBanner', []); await page.waitForTimeout(300);
      check('nothing flagged: no banner at all', await q(page, () => document.querySelector('#bgaprobe').innerHTML === ''));
      m = await mount(page, 'BudgetAlertsBanner', AL, false); await page.waitForTimeout(300);
      check('the tracker can\'t be read: no banner, no error shown', await q(page, () => document.querySelector('#bgaprobe').innerHTML === ''));
      m = await mount(page, 'BudgetAlertsLine', AL); await page.waitForTimeout(300);
      const ln = await q(page, () => { const r = document.querySelector('#bgaprobe .bga-sumline'); return r ? { t: r.textContent, cls: r.className, dot: getComputedStyle(r.firstChild).backgroundColor } : null; });
      check('Summary: one line, worst color, opens the Budget page', ln && ln.t === 'Budget: 3 over or under, 2 too closeSee Budget →' && /bga-sumline-red/.test(ln.cls) && ln.dot === 'rgb(255, 107, 94)', ln && JSON.stringify(ln));
      await q(page, () => document.querySelector('#bgaprobe .bga-sumline').click());
      check('…tapping it opens Money › Budget', await q(page, () => window.__opened) === 1);
      m = await mount(page, 'BudgetAlertsLine', AMBER); await page.waitForTimeout(300);
      check('only amber: "Budget: 2 too close" with an amber dot', await q(page, () => { const r = document.querySelector('#bgaprobe .bga-sumline'); return r && r.textContent === 'Budget: 2 too closeSee Budget →' && getComputedStyle(r.firstChild).backgroundColor === 'rgb(246, 210, 122)'; }));
      m = await mount(page, 'BudgetAlertsLine', []); await page.waitForTimeout(300);
      check('nothing flagged: no Summary line', await q(page, () => document.querySelector('#bgaprobe').innerHTML === ''));
      if (width === 390) {
        m = await mount(page, 'BudgetAlertsBanner', AL); await page.waitForTimeout(300);
        check('no sideways scroll at phone width', await q(page, () => document.documentElement.scrollWidth <= window.innerWidth + 1));
      }
      check('no page errors', errors.length === 0, errors.join(' | '));
      await page.close();
    }
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
