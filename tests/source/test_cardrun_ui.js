// The card run screen (AbRun, shared by both dashboards) at phone and desktop width: receive-by
// and "post the first ones by", progress, To write / Written / Sent / Everyone tabs sorted by
// post-by day, ✍ Written, ✓ Sent today, 📅 sent on another day, undo, Copy label, tick several,
// add one or a whole group, take off; and Export in Tools.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_PAGES_ROOT || process.env.VERA_ROOT || REPO;
const LITE = fs.readFileSync(path.join(ROOT, 'docs/dashboard-lite.html'), 'utf8');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const wait = ms => new Promise(r => setTimeout(r, ms));

const DATA = { ok: true, configured: true,
  households: [
    { id: 'h1', household: 'The Alvarez Family', address1: '214 Maple Ridge Dr', city: 'Columbus', state: 'OH', postalCode: '43215', relationship: 'Family' },
    { id: 'h2', household: 'Grandma Ruth', address1: '88 Harbor View Ln', city: 'Annapolis', state: 'MD', postalCode: '21401', relationship: 'Family' },
    { id: 'h3', household: 'Chen & Patel', address1: '1020 Linden St', city: 'Arlington', state: 'VA', postalCode: '22201', relationship: 'Friends' },
    { id: 'h4', household: 'The Moreaus', address1: '12 Rue Fictive', city: 'Lyon', country: 'France', relationship: 'Family' },
    { id: 'h5', household: 'Jonah Fields', relationship: 'Friends' },
    { id: 'h6', household: 'Dana Whitfield', address1: '5 Pier Rd', city: 'Baltimore', state: 'MD', relationship: 'Work' },
    { id: 'h7', household: 'Theo Lambert', city: 'Alexandria', state: 'VA', relationship: 'Work' }],
  people: [],
  mailings: [
    { id: 'm1', householdId: 'h1', event: 'Christmas card', sent: '2026-12-03' },
    { id: 'm2', householdId: 'h2', event: 'Christmas card', sent: '', written: '2026-12-06' },
    { id: 'm3', householdId: 'h3', event: 'Christmas card', sent: '2025-12-04' },
    { id: 'm4', householdId: 'h4', event: 'Christmas card', sent: '' },
    { id: 'm5', householdId: 'h5', event: 'Christmas card', sent: '' }],
  runs: [{ id: 'r1', event: 'Christmas card', receiveBy: '2026-12-21' }],
  cardDays: { homeState: 'VA', same: 2, near: 3, domestic: 5, international: 21, december: 2, holidays: ['2026-11-26', '2026-12-25'],
    zones: { h1: 'domestic', h2: 'near', h3: 'same', h4: 'international', h5: 'unknown', h6: 'near', h7: 'same' } } };

async function open(browser, file, width) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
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
  await page.waitForFunction(() => typeof AbRun === 'function', null, { timeout: 20000 }).catch(() => {});
  return { page, errs };
}
async function render(page, data) {
  await page.evaluate(({ data }) => {
    const root = document.getElementById('root'); if (root) root.style.display = 'none';
    const old = document.getElementById('cr'); if (old) old.remove();
    window.__w = []; window.confirm = () => true;
    const host = document.createElement('div'); host.id = 'cr'; host.style.padding = '0 12px'; document.body.prepend(host);
    function Box() { const [add, setAdd] = React.useState(false);
      return React.createElement(CardRunView, { data: data, event: 'Christmas card', thisYear: '2026', today: '2026-12-08', busy: false, addingTo: add, setAddingTo: setAdd,
        write: b => { window.__w.push(b); return Promise.resolve(true); } }); }
    ReactDOM.createRoot(host).render(React.createElement(Box));
  }, { data });
  await wait(250);
}
const text = (page, sel) => page.$eval(sel, n => n.innerText).catch(() => '');
const rows = page => page.$$eval('#cr .abr-row[data-stage]', ns => ns.map(n => n.dataset.id));
const writes = page => page.evaluate(() => window.__w.splice(0));

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  for (const file of ['index.html', 'dashboard-lite.html']) for (const width of (process.env.VERA_CTL_FAST ? [390] : [390, 1280])) {
    const L = (file === 'index.html' ? 'Full ' : 'Lite ') + width;
    console.log('\n' + L);
    const { page, errs } = await open(browser, file, width);
    await render(page, DATA);
    check(L + ': receive-by shows the run\'s date', (await page.$eval('#cr .abr-rb', n => n.value)) === '2026-12-21');
    const first = await text(page, '#cr .abr-first');
    check(L + ': "post the first ones by" is the earliest (France, already past)', /Wed Nov 25 · already past/.test(first), first);
    check(L + ': …and says when US cards can wait until', /The Moreaus \(abroad, 21 delivery days\)\. US cards can wait until Tue Dec 15/.test(await text(page, '#cr .abr-plan').then(t => t.replace(/\s+/g, ' '))), await text(page, '#cr .abr-plan'));
    check(L + ': progress: 1 of 5 sent in 2026, 1 written, 3 to write', /1 of 5 sent in 2026/.test(await text(page, '#cr .abr-n')) && /1 written, waiting · 3 to write/.test(await text(page, '#cr .abr-n')));
    check(L + ': To write, sorted by post-by day; no address goes last', (await rows(page)).join() === 'h4,h3,h5', (await rows(page)).join());
    check(L + ': each row: address and its post-by day with the reason', /12 Rue Fictive[\s\S]*Post by Wed Nov 25 · abroad, 21 days · past its day/.test(await text(page, '#cr .abr-row[data-id="h4"]')) && /No address on file, so no post-by day/.test(await text(page, '#cr .abr-row[data-id="h5"]')));
    check(L + ': a late row is marked', await page.$eval('#cr .abr-row[data-id="h4"]', n => n.classList.contains('late')));
    // Written / Sent today / another day.
    await page.click('#cr .abr-row[data-id="h3"] .abr-written'); await wait(60);
    await page.click('#cr .abr-row[data-id="h3"] .abr-sent'); await wait(60);
    await page.click('#cr .abr-row[data-id="h4"] .abr-pick'); await wait(60);
    await page.fill('#cr .abr-row[data-id="h4"] input[type=date]', '2026-12-01'); await page.click('#cr .abr-row[data-id="h4"] .abr-pick-save'); await wait(80);
    check(L + ': ✍ Written, ✓ Sent today and sent on a chosen day write the right thing', JSON.stringify(await writes(page)) === JSON.stringify([
      { action: 'mailing_written', householdId: 'h3', event: 'Christmas card', written: '2026-12-08' }, { action: 'save_mailing', householdId: 'h3', event: 'Christmas card' },
      { action: 'save_mailing', householdId: 'h4', event: 'Christmas card', sent: '2026-12-01' }]));
    // Tabs.
    await page.click('#cr [data-tab="written"]'); await wait(60);
    check(L + ': Written tab: Grandma Ruth, written Dec 6, with Undo', (await rows(page)).join() === 'h2' && /✍ Written Sun Dec 6/.test(await text(page, '#cr .abr-row[data-id="h2"]')));
    await page.click('#cr .abr-row[data-id="h2"] .abr-unwrite'); await wait(60);
    check(L + ': …Undo clears Written', JSON.stringify(await writes(page)) === JSON.stringify([{ action: 'mailing_written', householdId: 'h2', event: 'Christmas card', written: '' }]));
    await page.click('#cr [data-tab="sent"]'); await wait(60);
    check(L + ': Sent tab: sent this year only, Undo puts it back (never deletes)', (await rows(page)).join() === 'h1' && (await page.click('#cr .abr-undo'), await wait(60), JSON.stringify(await writes(page))) === JSON.stringify([{ action: 'save_mailing', id: 'm1', householdId: 'h1', event: 'Christmas card', planned: true }]));
    await page.click('#cr [data-tab="all"]'); await wait(60);
    check(L + ': Everyone on the list: all 5', (await rows(page)).length === 5);
    // Copy, tick several.
    await page.evaluate(() => { window.__copied = []; try { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: t => { window.__copied.push(t); return Promise.resolve(); } } }); } catch (e) {} });
    await page.click('#cr .abr-copyall'); await wait(60);
    check(L + ': Copy labels for everything not sent', JSON.stringify(await page.evaluate(() => window.__copied)) === JSON.stringify(['Grandma Ruth\n88 Harbor View Ln\nAnnapolis, MD 21401\n\nChen & Patel\n1020 Linden St\nArlington, VA 22201\n\nThe Moreaus\n12 Rue Fictive\nLyon\nFrance']), JSON.stringify(await page.evaluate(() => window.__copied)));
    await page.click('#cr [data-tab="to"]'); await wait(60);
    await page.click('#cr .abr-selall'); await wait(60);
    check(L + ': ticking shows the bar with a count', /3 selected/.test(await text(page, '#cr .abr-sel')));
    await page.click('#cr .abr-selw'); await wait(150);
    check(L + ': ✍ Written for the ticked ones, one at a time', (await writes(page)).map(w => w.action + ':' + w.householdId).join() === 'mailing_written:h3,mailing_written:h4,mailing_written:h5');
    // Add.
    await page.click('#cr .abr-addtoggle'); await wait(60);
    const addAt = await page.evaluate(() => { const p = document.querySelector('#cr .abr-pool'), r = document.querySelector('#cr .abr-row:not(.abr-pool .abr-row)'), t = document.querySelector('#cr .abr-addtoggle');
      return { above: !!(p && r && (p.compareDocumentPosition(r) & Node.DOCUMENT_POSITION_FOLLOWING)), label: t && t.textContent, pressed: t && t.getAttribute('aria-pressed') }; });
    check(L + ': + Add someone opens the list right under it, above the run, and turns into ✕ Done adding', addAt.above && addAt.label === '✕ Done adding' && addAt.pressed === 'true', JSON.stringify(addAt));
    check(L + ': not on the run: Dana and Theo, with Add all by group', /NOT ON CHRISTMAS CARD — 2/.test(await text(page, '#cr .abr-pool')) && (await page.$$eval('#cr .abr-addgroup', ns => ns.map(n => n.textContent))).join() === 'Add all Work · 2');
    await page.click('#cr .abr-addgroup'); await wait(150);
    check(L + ': Add all Work adds both as planned', (await writes(page)).map(w => w.householdId + ':' + w.planned).join() === 'h6:true,h7:true');
    await page.click('#cr .abr-row[data-id="h3"] .abr-off'); await wait(150);
    check(L + ': ✕ takes a household off (every row for the event)', JSON.stringify(await writes(page)) === JSON.stringify([{ action: 'delete_mailing', id: 'm3' }]));
    await page.fill('#cr .abr-rb', '2026-12-18'); await wait(80);
    check(L + ': changing receive-by saves it', JSON.stringify((await writes(page)).slice(-1)) === JSON.stringify([{ action: 'card_run_save', event: 'Christmas card', receiveBy: '2026-12-18' }]));
    check(L + ': no sideways scroll', !(await page.evaluate(() => Array.from(document.querySelectorAll('#cr *')).some(n => n.getBoundingClientRect().right > innerWidth + 1))));
    // A brand-new event.
    await render(page, Object.assign({}, DATA, { mailings: [], runs: [] }));
    check(L + ': a new event says nothing is saved yet and opens the add list', /Nothing is saved for Christmas card yet/.test(await text(page, '#cr')) && !!(await page.$('#cr .abr-pool')) && /Set it and VERA works out when each card has to go/.test(await text(page, '#cr .abr-plan')));
    // Export.
    await page.evaluate(() => { const old = document.getElementById('cr'); if (old) old.remove(); window.apiGet = async () => ({ ok: true, csv: 'A,B\r\n1,2', filename: 'address-book-2026-12-08.csv', households: 7, people: 9 });
      window.__dl = []; const oc = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function() { window.__dl.push(this.download); };
      const host = document.createElement('div'); host.id = 'cr'; document.body.prepend(host); ReactDOM.createRoot(host).render(React.createElement(AbExport, { apiUrl: 'x', apiToken: 't' })); });
    await wait(150); await page.click('#cr .ab-export-btn'); await wait(200);
    check(L + ': Export downloads the CSV and says what was in it', JSON.stringify(await page.evaluate(() => window.__dl)) === '["address-book-2026-12-08.csv"]' && /Downloaded 7 households, 9 people/.test(await text(page, '#cr')));
    check(L + ': no page errors', errs.length === 0, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
