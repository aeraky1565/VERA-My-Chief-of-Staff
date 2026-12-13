// Home Front › Neighborhood (NeighborhoodsView, #273 part 1) in the full dashboard at phone and desktop width,
// on invented data: Home Front's Neighborhood opens it; Bring in from Config; the list (where you live first);
// a profile's Overview (homes in it), HOA & flyers (today's screen where you live), Rules & parking (📋 lines: the ones with a fridge-sheet box,
// passes with their dates), Documents (links), Around here; editing lines and saving; adding one; no sideways
// scroll. All invented.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_PAGES_ROOT || process.env.VERA_ROOT || REPO;
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const wait = ms => new Promise(r => setTimeout(r, ms));
const APP = fs.readFileSync(path.join(ROOT, 'docs/app.js'), 'utf8');
console.log('\nwhere it lives');
check('Home Front › Neighborhood opens the neighborhood profiles', /sub==='neighborhood_watch'&&\/\*#__PURE__\*\/React\.createElement\(NeighborhoodsView,\{apiUrl:apiUrl,apiToken:apiToken\}\)/.test(APP));

const EMPTY = { ok: true, today: '2026-12-10', neighborhoods: [], homes: [{ id: 'H1', name: 'Our townhouse', kind: 'main', neighborhood: '' }], book: [], sections: [], canImport: true };
const D = (n, sec, label, value, x) => Object.assign({ ng: n, section: sec, label, value, cheat: false, private: false, date: '', starts: '', link: '' }, x || {});
const FULL = { ok: true, today: '2026-12-10', canImport: false, book: [{ id: 'P2', name: 'Kim Diaz' }],
  homes: [{ id: 'H1', name: 'Our townhouse', kind: 'main', neighborhood: 'N1' }, { id: 'H2', name: 'Beach house', kind: 'second', neighborhood: 'N2' }],
  neighborhoods: [
    { id: 'N1', name: 'Oakwood Commons', nickname: '', area: 'Fairview, VA', hoaName: 'Oakwood HOA', hoaContact: 'Acme Management', hoaWebsite: 'https://www.example.org/', scanPages: '', here: true,
      homes: [{ id: 'H1', name: 'Our townhouse', kind: 'main' }], details: [D('N1', 'HOA', 'Dues', '$300 a quarter'), D('N1', 'Parking', 'Your spaces', '1 spot + 2 permit', { fridge: 'Around the house', fridgeOrder: 1 }),
        D('N1', 'Passes', 'Resident hangtags', '3 from your landlord', { date: '05-30', starts: '02-01' }), D('N1', 'Rules', 'Pets', 'Leashed'), D('N1', 'Numbers', 'Police (non-emergency)', '555-0131', { fridge: 'Nearby help', fridgeOrder: 2 }),
        D('N1', 'Documents', 'Parking regulations', 'amended 2022', { link: 'https://www.example.org/a.pdf' }), D('N1', 'Around here', 'Polling place', 'Central High'),
        D('N1', 'Alerts', 'Severe weather', 'on'), D('N1', 'Alerts', 'County alerts', 'on', { link: 'alerts@county.example' })],
      news: [{ date: '2026-12-10', flag: '🌀 Winter Storm Warning', reason: 'until Fri 6 PM', urgency: 'High' }, { date: '2026-12-08', flag: '[HOA] Board meeting', reason: 'Jan 12', urgency: 'Medium' }] },
    { id: 'N2', name: 'Dune Way', nickname: 'The Dunes', area: 'Seaside, NC', hoaName: '', hoaContact: '', hoaWebsite: '', scanPages: '', here: false, homes: [{ id: 'H2', name: 'Beach house', kind: 'second' }],
      details: [D('N2', 'Rules', 'Deck lights', 'Off after 11 PM', { fridge: 'Around the house' })], news: [{ date: '2026-12-09', flag: '🗑️ Trash service: no pickup Friday', reason: '', urgency: 'Medium' }] }] };

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  for (const width of [390, 1280]) {
    const L = 'full ' + width; console.log('\n' + L);
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('dialog', dl => dl.accept());
    await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof NeighborhoodsView === 'function', null, { timeout: 15000 }).catch(() => {});
    const mount = async data => { await page.evaluate(({ data }) => {
      window.__posts = []; window.__data = data;
      window.__gets = [];
      // Dated from today, so they stay upcoming whenever the test runs.
      const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
      const FLY = [{ _row: 2, ID: 'f1', Title: 'Coat drive', Type: 'Event', Date: day(2), Neighborhood: '' }, { _row: 3, ID: 'f2', Title: 'Beach cleanup', Type: 'Event', Date: day(3), Neighborhood: 'N2' }, { _row: 4, ID: 'f3', Title: 'Board meeting', Type: 'Event', Date: day(4), Neighborhood: 'N1' }];
      const SCANS = [{ 'Scanned At': '2026-12-07T09:00:00Z', 'Items Found': 3, 'New Flags': 1, Neighborhood: 'N1' }, { 'Scanned At': '2026-12-07T09:01:00Z', 'Items Found': 5, 'New Flags': 2, Neighborhood: 'N2' }];
      window.apiGet = (u, t, p) => { window.__gets.push(p); return Promise.resolve(JSON.parse(JSON.stringify(p.action === 'neighborhoods' ? window.__data : p.action === 'get_flyers' ? { ok: true, flyers: FLY } : p.action === 'get_hoa_scans' ? { ok: true, scans: SCANS } : p.action === 'get_hoa_config' ? { ok: true, url: 'https://hoa.example/' } : p.action === 'run_hoa_scan' ? { ok: true, itemsFound: 4, flagsWritten: 1 } : { ok: true }))); };
      window.apiPost = (u, t, b) => { window.__posts.push(JSON.parse(JSON.stringify(b))); return Promise.resolve(b.action === 'ng_import' ? { ok: true, id: 'N1', details: 19, removed: 22, placed: 'Our townhouse' } : { ok: true, id: b.id || 'N9' }); };
      document.querySelectorAll('#ngprobe').forEach(n => n.remove());
      const host = document.createElement('div'); host.id = 'ngprobe'; host.style.padding = '0 12px'; document.body.prepend(host);
      ReactDOM.createRoot(host).render(React.createElement(NeighborhoodsView, { apiUrl: 'https://vera.test/exec', apiToken: 't' }));
    }, { data }); await wait(350); };
    const txt = s => page.$eval('#ngprobe ' + s, n => n.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');
    const click = s => page.$eval('#ngprobe ' + s, n => n.click());
    const last = () => page.evaluate(() => window.__posts.slice(-1)[0] || {});
    const noScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);

    await mount(EMPTY);
    check(L + ': none yet: bring in the profile from Config', /Bring in your neighborhood/.test(await txt('.ng-import')) && /nb_… lines then leave Config/.test(await txt('.ng-import')));
    await click('.ng-import-go'); await wait(150);
    check(L + ': Make the profile sends it and says what happened', JSON.stringify(await last()) === '{"action":"ng_import"}' && /Brought in: 19 lines, Our townhouse placed in it; 22 Config lines removed/.test(await txt('.ng-msg')));
    check(L + ': with none yet, today’s Neighborhood screen is still there below', await page.$('#ngprobe .ng-import') !== null && (await page.$$('#ngprobe .ng-hood')).length === 0);

    await mount(FULL);
    const cards = await page.$$eval('#ngprobe .ng-hood', ns => ns.map(n => n.innerText.split('\n')[0]));
    check(L + ': the list: where you live first (pill), then the others with their nickname', /Oakwood Commons/.test(cards[0]) && /The Dunes · Dune Way/.test(cards[1]) && /Where you live/.test(await txt('.ng-here')), JSON.stringify(cards));
    const nw = await txt('.ng-news');
    check(L + ': What’s new across your neighborhoods: newest first, urgent marked, where it is when not where you live', /🌀 Winter Storm Warning\s+2026-12-10 · until Fri 6 PM\s*urgent/.test(nw) && /🗑️ Trash service: no pickup Friday\s+The Dunes · 2026-12-09/.test(nw) && nw.indexOf('Winter Storm') < nw.indexOf('Trash service') && nw.indexOf('Trash service') < nw.indexOf('Board meeting'), nw);
    check(L + ': no sideways scroll (list)', await noScroll());
    await page.$$eval('#ngprobe .ng-open', ns => ns[0].click()); await wait(150);
    const tabs = await page.$$eval('#ngprobe [role="tab"]', ns => ns.map(n => n.innerText));
    check(L + ': only the tabs with something in them (no Amenities, no Neighbors)', JSON.stringify(tabs) === '["Overview","HOA & flyers","Rules & parking","Documents","Around here","Alerts"]', JSON.stringify(tabs));
    check(L + ': Overview has this neighborhood’s What’s new', /What’s new 🌀 Winter Storm Warning/.test(await txt('.ng-own-news')));
    await click('.ng-tab-alerts'); await wait(80);
    const al = await txt('.ng-sec-Alerts');
    check(L + ': Alerts: what’s on and who sends it; where it goes, where you live', /Severe weather on/.test(al) && /County alerts on · alerts@county\.example/.test(al) && /urgent ones go to #vera-act-now/.test(al), al);
    await click('.ng-edit'); await wait(80); await click('.ng-tab-alerts'); await wait(80);
    check(L + ': editing Alerts offers the ones not set yet', JSON.stringify(await page.$$eval('#ngprobe .ng-alert-add', ns => ns.map(n => n.innerText))) === '["＋ Power outages","＋ Trash hauler"]');
    await page.$$eval('#ngprobe .ng-alert-add', ns => ns[0].click()); await wait(60);
    const ol = await page.$$('#ngprobe .ng-sec-Alerts .ng-edit-line');
    await (await ol[ol.length - 1].$('input[aria-label="Who sends them"]')).fill('outage@power.example');
    await click('.ng-save'); await wait(150);
    check(L + ': …saved with who sends them', (o => o.action === 'ng_save' && JSON.stringify(o.details.filter(x => x.section === 'Alerts').map(x => [x.label, x.value, x.link])) === JSON.stringify([['Severe weather', 'on', ''], ['County alerts', 'on', 'alerts@county.example'], ['Power outages', 'on', 'outage@power.example']]))(await last()), JSON.stringify((await last()).details));
    await click('.ng-tab-over'); await wait(60);
    const ov = await txt('.ng-over');
    check(L + ': Overview: homes here, the HOA, its manager and dues', /Homes here Our townhouse/.test(ov) && /HOA Oakwood HOA/.test(ov) && /Managed by Acme Management/.test(ov) && /Dues \$300 a quarter/.test(ov), ov);
    await page.$$eval('#ngprobe .ng-home', ns => ns.find(n => /Beach house/.test(n.innerText)).click()); await wait(120);
    check(L + ': putting a home in this neighborhood', JSON.stringify(await last()) === '{"action":"ng_home","home":"H2","neighborhood":"N1"}');
    await click('.ng-tab-rules'); await wait(100);
    const ru = await page.$eval('#ngprobe', n => n.innerText);
    check(L + ': Rules & parking: 📋 lines marked, the hangtags with when they’re due and come', /📋 Your spaces/.test(ru) && /📋 Police \(non-emergency\)/.test(ru) && /Resident hangtags\s+3 from your landlord · due 05-30 · come 02-01/.test(ru) && /Pets\s+Leashed/.test(ru), ru.slice(0, 600));
    await click('.ng-tab-docs'); await wait(80);
    check(L + ': Documents open the HOA’s copy', (await page.$eval('#ngprobe .ng-doc', n => n.getAttribute('href'))) === 'https://www.example.org/a.pdf');
    await click('.ng-edit'); await wait(80); await click('.ng-tab-rules'); await wait(80);
    await click('.ng-add-Rules'); await wait(60);
    const ins = await page.$$('#ngprobe .ng-sec-Rules .ng-edit-line');
    await (await ins[ins.length - 1].$('input[aria-label="Label"]')).fill('Quiet hours'); await (await ins[ins.length - 1].$('input[aria-label="Value"]')).fill('10 PM – 7 AM');
    const nl = ins[ins.length - 1];
    check(L + ': a new line isn’t on the fridge sheet until you pick a box; then its order shows', (await (await nl.$('.ng-fridge')).evaluate(n => n.value)) === '' && !(await nl.$('.ng-fridge-order')));
    await (await nl.$('.ng-fridge')).selectOption('Around the house'); await wait(60);
    const ord = await nl.$('.ng-fridge-order');
    check(L + ': …picking a box asks for its order', !!ord);
    if (ord) { await ord.fill('4'); await wait(40); }
    await click('.ng-save'); await wait(150);
    const sv = await last();
    check(L + ': editing: a new rule in a fridge box at its place, saved with every line (and the others keep theirs)', sv.action === 'ng_save' && sv.id === 'N1' && sv.details.length === 10 && JSON.stringify(sv.details.find(x => x.label === 'Quiet hours')) === JSON.stringify({ section: 'Rules', label: 'Quiet hours', value: '10 PM – 7 AM', cheat: false, private: false, date: '', starts: '', link: '', fridge: 'Around the house', fridgeOrder: '4' })
      && sv.details.find(x => x.label === 'Police (non-emergency)').fridge === 'Nearby help' && sv.details.find(x => x.label === 'Police (non-emergency)').fridgeOrder === 2 && sv.details.find(x => x.label === 'Pets').fridge === '' && sv.details.find(x => x.section === 'Passes').date === '05-30', JSON.stringify(sv.details.slice(-2)));
    await click('.ng-back'); await wait(80); await page.$$eval('#ngprobe .ng-open', ns => ns[1].click()); await wait(120);
    check(L + ': another neighborhood: its own HOA & flyers (snap one there too) and its own rules', JSON.stringify(await page.$$eval('#ngprobe [role="tab"]', ns => ns.map(n => n.innerText))) === '["Overview","HOA & flyers","Rules & parking"]');
    await click('.ng-tab-hoa'); await wait(250);
    const dn = await page.$eval('#ngprobe .nb', n => n.innerText);
    check(L + ': its flyers only, and no HOA site yet (set in its profile)', /Beach cleanup/.test(dn) && !/Coat drive|Board meeting/.test(dn) && /no link yet/.test(dn) && (await page.$eval('#ngprobe .nb-scan', n => n.disabled)), dn.slice(0, 300));
    await click('.ng-back'); await wait(80); await page.$$eval('#ngprobe .ng-open', ns => ns[0].click()); await wait(120); await click('.ng-tab-hoa'); await wait(250);
    const hr = await page.$eval('#ngprobe .nb', n => n.innerText);
    check(L + ': where you live: its flyers and the older ones with no neighborhood; its own scans', /Coat drive/.test(hr) && /Board meeting/.test(hr) && !/Beach cleanup/.test(hr) && /3 items found · 1 new flag/.test(hr), hr.slice(0, 400));
    await click('.nb-scan'); await wait(150);
    check(L + ': Scan now scans this neighborhood', (await page.evaluate(() => window.__gets)).some(p => p.action === 'run_hoa_scan' && p.ng === 'N1'));
    check(L + ': a flyer snapped here is saved with this neighborhood', /Object\.assign\(\{action:'save_flyer'\},draft,ng\?\{neighborhood:ng\.id\}:\{\}\)/.test(APP));
    await click('.ng-back'); await wait(80); await click('.ng-add'); await wait(80);
    const nameIn = await page.$('#ngprobe input[aria-label="Name"]');
    check(L + ': ＋ Add a neighborhood opens its form', !!nameIn);
    if (nameIn) { await page.fill('#ngprobe input[aria-label="Name"]', 'Pine Court'); await page.fill('#ngprobe input[aria-label="HOA website"]', 'https://pine.example'); await click('.ng-save'); await wait(150); }
    check(L + ': Add a neighborhood', (o => o.action === 'ng_save' && o.name === 'Pine Court' && o.hoaWebsite === 'https://pine.example' && !o.id)(await last()), JSON.stringify(await last()));
    check(L + ': no sideways scroll (profile)', await noScroll());
    check(L + ': buttons are big enough to tap', await page.$$eval('#ngprobe button', ns => ns.every(n => n.getBoundingClientRect().height >= 36)));
    check(L + ': no page errors', errs.length === 0, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
