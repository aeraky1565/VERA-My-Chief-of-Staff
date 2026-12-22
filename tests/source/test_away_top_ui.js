// Away mode on Home: while on, the card is the first thing under the top bar, tinted yellow, and the
// tile shows "Away until … · tap to end" (it asks first, #281); while off, only the tile shows. Turning on from the tile moves the
// card to the top, and ending it brings the tile back, with no reload. The real AwayBanner from
// docs/app.js runs in the page over a stand-in server. At 390 and 1280 px. Every value is invented.
const fs = require('fs'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_PAGES_ROOT || process.env.VERA_ROOT || REPO;

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n))
                             : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const wait = ms => new Promise(r => setTimeout(r, ms));

const APP = fs.readFileSync(path.join(ROOT, 'docs/app.js'), 'utf8');
const a = APP.indexOf('function awayNice_('), b = APP.indexOf('\n// ---- NeedsYou', a);
const SFB = (function() { const x = APP.indexOf('// ---- SaveFeedback ('), y = APP.indexOf('// ---- /SaveFeedback ----'); return x === -1 || y === -1 ? '' : APP.slice(x, y) + '\n'; })();   // #293: the toast it says things with
const SRC = a === -1 || b === -1 ? '' : SFB + APP.slice(a, b);
console.log('\nthe source');
check('the Away banner and its helpers are found', SRC.indexOf('function AwayBanner(') !== -1);

let chromium = null;
try { chromium = require('playwright').chromium; } catch (e) {}
if (!chromium || process.env.PLAYWRIGHT_BROWSERS_PATH === '/nonexistent') {
  console.log('\n(no browser: skipped the screen checks)');
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
}

const page_ = on => `
function iso(n) { var d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
var STATE = ${on ? "{ ok: true, on: true, until: iso(6), trip: 'Lisbon in Spring', started: iso(-2), held: { flags: 2, reminders: 1 } }" : "{ ok: true, on: false }"};
var POSTS = [];
function apiGet(u, t, q) { return Promise.resolve(JSON.parse(JSON.stringify(STATE))); }
function apiPost(u, t, body) { POSTS.push(body); STATE = body.on ? { ok: true, on: true, until: body.until, trip: body.trip, started: iso(0), held: {} } : { ok: true, on: false }; return Promise.resolve(JSON.parse(JSON.stringify(STATE))); }
${SRC}
function Home() {
  return React.createElement('div', { className: 'fh-home' },
    React.createElement(AwayBanner, { apiUrl: 'u', apiToken: 't', slot: 'top' }),
    React.createElement('div', { className: 'fh-hello' }, 'Good morning'),
    React.createElement('div', { className: 'fh-acts' },
      React.createElement('button', { className: 'grocery' }, 'Log a grocery run'),
      React.createElement(AwayBanner, { apiUrl: 'u', apiToken: 't', variant: 'tile', slot: 'tile' })));
}
ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(Home));`;

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const vendor = { 'react.js': fs.readFileSync(path.resolve(ROOT, 'docs/react.min.js'), 'utf8'), 'react-dom.js': fs.readFileSync(path.resolve(ROOT, 'docs/react-dom.min.js'), 'utf8') };
  for (const W of [390, 1280]) {
    const L = W + 'px';
    for (const on of [true, false]) {
      const page = await browser.newPage({ viewport: { width: W, height: 900 } });
      const errs = []; page.on('pageerror', e => errs.push(e.message));
      await page.route('**/*', r => { const f = r.request().url().split('/').pop(); if (vendor[f]) return r.fulfill({ contentType: 'text/javascript', body: vendor[f] });
        return r.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><meta charset="utf-8"><script src="/react.js"></script><script src="/react-dom.js"></script></head><body style="background:#060e24;color:#dde1f0;font-family:sans-serif"><div id="root"></div><script>' + page_(on) + '</script></body></html>' }); });
      await page.goto('http://vera.test/');
      await wait(300);
      const s = await page.evaluate(() => { const h = document.querySelector('.fh-home'); const c = document.querySelector('.away-on-card'); const cs = c && getComputedStyle(c);
        return { first: h && h.firstElementChild && h.firstElementChild.className, card: !!c, bg: cs && cs.backgroundColor, border: cs && cs.borderTopColor,
          title: c && c.querySelector('h3') && c.querySelector('h3').textContent, tile: !!document.querySelector('.fh-away-tile'), inActs: !!document.querySelector('.fh-acts .fh-away-tile'),
          wide: document.documentElement.scrollWidth > window.innerWidth }; });
      if (on) {
        check(L + ' on: the card is the first thing on Home', s.first === 'away-on-card', JSON.stringify(s));
        check(L + ' on: tinted yellow, with a gold border', s.bg === 'rgb(42, 34, 8)' && s.border === 'rgb(184, 145, 42)', s.bg + ' ' + s.border);
        check(L + ' on: it says until when; the tile stays and shows it (#281)', /^Away mode on until /.test(s.title || '') && s.inActs && /Away until .* · tap to end/.test(await page.textContent('.fh-acts .fh-away-tile')), JSON.stringify(s));
        page.once('dialog', d => d.dismiss());
        await page.click('.fh-acts .fh-away-tile'); await wait(150);
        check(L + ' on: the tile asks before ending, and No keeps it on', !!(await page.$('.away-on-card')));
        const sub = await page.evaluate(() => document.querySelector('.away-on-card p').textContent);
        check(L + ' on: the trip and the day of the trip', /^Lisbon in Spring · day 3 of 9\. /.test(sub), sub);
        await page.click('text=End away mode'); await wait(200);
        const t = await page.evaluate(() => ({ card: !!document.querySelector('.away-on-card'), inActs: !!document.querySelector('.fh-acts .fh-away-tile') }));
        check(L + ' ending it: the card goes and the tile is back in the row, no reload', !t.card && t.inActs, JSON.stringify(t));
      } else {
        check(L + ' off: no card at the top, the tile is in the row', !s.card && s.inActs && s.first === 'fh-hello', JSON.stringify(s));
        await page.click('.fh-away-tile'); await wait(100);
        await page.click('[role=dialog] button:has-text("Tomorrow")'); await wait(50);
        check(L + ' off: Tonight and Tomorrow set the date in one tap', await page.inputValue('[role=dialog] input[type=date]') === await page.evaluate(() => iso(1)));
        await page.fill('input[type=date]', await page.evaluate(() => iso(5))); await page.fill('input[type=text]', 'Lisbon in Spring');
        await page.click('[role=dialog] button:has-text("Turn on")'); await wait(200);
        const t = await page.evaluate(() => { const h = document.querySelector('.fh-home'); return { first: h.firstElementChild.className, tile: !!document.querySelector('.fh-away-tile') }; });
        check(L + ' turning on from the tile: the card moves to the top, the tile shows it’s on', t.first === 'away-on-card' && t.tile && !!(await page.$('.fh-acts .fh-away-on')), JSON.stringify(t));
        if (W === 390) await page.screenshot({ path: path.join(__dirname, 'zz_away_top.png') }).catch(() => {});
      }
      check(L + (on ? ' on' : ' off') + ': no errors, no sideways scroll', !errs.length && !s.wide, errs.join(' | '));
      await page.close();
    }
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  FAIL crashed — ' + e.message); process.exit(1); });
