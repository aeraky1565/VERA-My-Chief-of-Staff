// People › address book redesign (AbBook, shared by both dashboards), at phone and desktop width:
// one search, A–Z with a letter rail, By group, Rolodex, the filters (★, Recently opened, Needs a
// check, each group), Coming up, and the household card: address first (copy, label, map, Still
// right), people (call, text, email, copy, edit, remove), dates, gift ideas (full only), cards, notes.
const { chromium } = require('playwright');
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_PAGES_ROOT || process.env.VERA_ROOT || REPO;
const APP = fs.readFileSync(path.join(ROOT, 'docs/app.js'), 'utf8'), LITE = fs.readFileSync(path.join(ROOT, 'docs/dashboard-lite.html'), 'utf8');
const WEB = fs.readFileSync(path.join(ROOT, 'WebApp.js'), 'utf8'), SET = fs.readFileSync(path.join(ROOT, 'Settings.js'), 'utf8');

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const wait = ms => new Promise(r => setTimeout(r, ms));
const blk = s => { const a = s.indexOf('// ---- AbBook'), b = s.indexOf('// ---- end AbBook ----'); return a === -1 || b === -1 ? '' : s.slice(a, b); };

console.log('\nThe block, the wiring and the pure parts');
{
  check('AbBook is the same in both dashboards', blk(APP).length > 5000 && blk(APP) === blk(LITE));
  check('full: People uses it, with dates and gift ideas', /!event && abTab !== 'runs' && React\.createElement\(AbBook, \{data: data, dates: dates, ideas: ideas, busy: busy, write: write,/.test(APP));
  check('lite: Family › Address book uses it', /\{!event && abTab !== 'runs' && <AbBook data=\{data\} busy=\{busy\} write=\{write\}/.test(LITE));
  check('the old per-group lists are gone from both', !/groupNames\.map\(g =>/.test(APP) && !/\{!event && groupNames\.map\(g =>/.test(LITE));
  check('server: address_book sends favorites and dates; address_fav saves ★', /favorites: favorites, dates: dates,\s+runs: runs, cardDays: cardDays \}/.test(WEB) && /case 'address_fav':\s+return jsonOut_\(webAddressFav_\(body\)\)/.test(WEB) && /ADDRESS:\s+\['AB_FAVS'\]/.test(SET));
  const C = { console }; vm.createContext(C); vm.runInContext(blk(APP).replace(/function AbBook\(props\)[\s\S]*$/, ''), C);
  check('files under the name: "The Alvarez Family" → A, "Grandma Ruth" → R', C.abkLetter_({ household: 'The Alvarez Family' }) === 'A' && C.abkLetter_({ household: 'Grandma Ruth' }) === 'R' && C.abkLetter_({ household: '42 Club' }) === '#');
  check('needs a check: never confirmed or over a year old', C.abkStale_({}, '2026-12-08') && C.abkStale_({ addressConfirmed: '2025-12-07' }, '2026-12-08') && !C.abkStale_({ addressConfirmed: '2025-12-08' }, '2026-12-08'));
  check('the envelope lines', JSON.stringify(C.abkLines_({ address1: '1 A St', address2: 'Apt 2', city: 'Reston', state: 'VA', postalCode: '20190', country: '' })) === JSON.stringify(['1 A St', 'Apt 2', 'Reston, VA 20190']));
  const W = { console, JSON, String, Array }; vm.createContext(W);
  const fnSrc = (src, name) => { const a = src.indexOf('function ' + name + '('); let d = 0, j = src.indexOf('{', a); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); };
  vm.runInContext(fnSrc(WEB, 'abFavToggle_'), W);
  check('★ on puts it first once; ★ off removes it', JSON.stringify(W.abFavToggle_(['b', 'a'], 'a', true)) === '["a","b"]' && JSON.stringify(W.abFavToggle_(['b', 'a'], 'a', false)) === '["b"]');
}

const BOOK = { ok: true, configured: true, events: ['Christmas card'], favorites: ['h2'],
  households: [
    { id: 'h1', household: 'The Alvarez Family', address1: '214 Maple Ridge Dr', city: 'Columbus', state: 'OH', postalCode: '43215', relationship: 'Family', addressConfirmed: '2026-11-02', notes: 'Gate code 4410' },
    { id: 'h2', household: 'Grandma Ruth', address1: '88 Harbor View Ln', address2: 'Apt 3B', city: 'Annapolis', state: 'MD', postalCode: '21401', relationship: 'Family', addressConfirmed: '2023-06-10' },
    { id: 'h3', household: 'Chen & Patel', address1: '1020 Linden St', city: 'Arlington', state: 'VA', postalCode: '22201', relationship: 'Friends', addressConfirmed: '2026-09-21' },
    { id: 'h4', household: 'Jonah Fields', relationship: 'Friends' }],
  people: [
    { id: 'p1', householdId: 'h1', name: 'Marco Alvarez', phone: '555-0142', email: 'marco@example.com', memberType: 'Adult' },
    { id: 'p2', householdId: 'h1', name: 'Sofi Alvarez', memberType: 'Child' },
    { id: 'p3', householdId: 'h2', name: 'Ruth Bennett', phone: '555-0198', memberType: 'Adult' },
    { id: 'p4', householdId: 'h3', name: 'Wei Chen', email: 'wei@example.com', memberType: 'Adult' },
    { id: 'p5', householdId: 'h4', name: 'Jonah Fields', phone: '555-0188', memberType: 'Adult' }],
  mailings: [{ id: 'm1', householdId: 'h1', event: 'Christmas card', sent: '2025-12-03' }, { id: 'm2', householdId: 'h2', event: 'Christmas card', sent: '' }],
  dates: [{ Person: 'Sofi', Label: 'Sofi turns 7', nextDate: '2026-12-19', daysUntil: 11 }, { Person: 'Ruth Bennett', Label: 'Ruth turns 81', nextDate: '2027-01-08', daysUntil: 31 }] };
const IDEAS = [{ Person: 'Marco', Idea: 'Book' }, { Person: 'Sofi', Idea: 'Dino kit' }, { Person: 'Sofi', Idea: 'Old', 'Given On': '2025-12-25' }];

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
  await page.waitForFunction(() => typeof AbBook === 'function', null, { timeout: 20000 }).catch(() => {});
  return { page, errs };
}
async function render(page, props) {
  await page.evaluate(({ props }) => {
    const root = document.getElementById('root'); if (root) root.style.display = 'none';
    const old = document.getElementById('ab'); if (old) old.remove();
    try { localStorage.removeItem('vera_ab_view'); localStorage.removeItem('vera_ab_recent'); } catch (e) {}
    window.__writes = []; window.__calls = [];
    const host = document.createElement('div'); host.id = 'ab'; host.style.padding = '0 12px'; document.body.prepend(host);
    const cb = n => function(x) { window.__calls.push([n, x && (x.id || x)]); };
    ReactDOM.createRoot(host).render(React.createElement(AbBook, Object.assign({ write: b => { window.__writes.push(b); return Promise.resolve(true); },
      onAddHousehold: cb('addHousehold'), onEditHousehold: cb('editHousehold'), onDeleteHousehold: cb('deleteHousehold'), onAddPerson: cb('addPerson'),
      onEditPerson: cb('editPerson'), onDeletePerson: cb('deletePerson'), onDeleteMailing: cb('deleteMailing') }, props)));
  }, { props });
  await wait(250);
}
const text = (page, sel) => page.$eval(sel, n => n.innerText).catch(() => '');
const names = page => page.$$eval('#ab .abk-row .abk-nm', ns => ns.map(n => n.textContent.replace(/^★ /, '')));

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  for (const file of ['index.html', 'dashboard-lite.html']) for (const width of (process.env.VERA_CTL_FAST ? [390] : [390, 1280])) {
    const L = (file === 'index.html' ? 'Full ' : 'Lite ') + width;
    console.log('\n' + L);
    const { page, errs } = await open(browser, file, width);
    await render(page, { data: BOOK, ideas: file === 'index.html' ? IDEAS : undefined, today: '2026-12-08' });
    check(L + ': A–Z by the name they file under, with letter headings', (await names(page)).join('|') === 'The Alvarez Family|Chen & Patel|Jonah Fields|Grandma Ruth' && (await page.$$eval('#ab .abk-sech', ns => ns.map(n => n.firstChild.textContent))).join('') === 'ACJR', (await names(page)).join('|'));
    check(L + ': the letter rail marks letters with people', (await page.$$eval('#ab .abk-rail button.has', ns => ns.map(n => n.textContent))).join('') === 'ACJR');
    check(L + ': ★ shows on a favorite; a birthday soon and an old address are tagged', /★ Grandma Ruth/.test(await text(page, '#ab .abk-row[data-id="h2"]')) && /🎂 in 11d/.test(await text(page, '#ab .abk-row[data-id="h1"]')) && /Check address/.test(await text(page, '#ab .abk-row[data-id="h2"]')));
    check(L + ': Coming up lists the next dates', /Sofi turns 7[\s\S]*Dec 19 · in 11 days · The Alvarez Family/.test(await text(page, '#ab .abk-soon')) && /Ruth turns 81/.test(await text(page, '#ab .abk-soon')));
    await page.fill('#ab .abk-search input', '555-0188'); await wait(100);
    check(L + ': search finds a phone number', (await names(page)).join('|') === 'Jonah Fields');
    await page.fill('#ab .abk-search input', 'annapolis'); await wait(100);
    check(L + ': …and a city', (await names(page)).join('|') === 'Grandma Ruth');
    await page.fill('#ab .abk-search input', ''); await wait(80);
    await page.click('#ab [data-chip="fav"]'); await wait(80);
    check(L + ': ★ Favorites filter', (await names(page)).join('|') === 'Grandma Ruth');
    await page.click('#ab [data-chip="stale"]'); await wait(80);
    check(L + ': Needs a check: never confirmed or over a year', (await names(page)).join('|') === 'Jonah Fields|Grandma Ruth' && /Needs a check · 2/.test(await text(page, '#ab [data-chip="stale"]')));
    await page.click('#ab [data-chip="rel:friends"]'); await wait(80);
    check(L + ': a group filter', (await names(page)).join('|') === 'Chen & Patel|Jonah Fields');
    await page.click('#ab [data-chip="all"]'); await wait(80);
    // By group and Rolodex.
    await page.click('#ab .abk-seg button:nth-child(2)'); await wait(80);
    check(L + ': By group: Family then Friends, with counts', (await page.$$eval('#ab .abk-sech.grp', ns => ns.map(n => n.innerText.split('\n')[0]))).join('|') === 'Family · 2|Friends · 2');
    await page.click('#ab .abk-sech.grp'); await wait(80);
    check(L + ': …a group folds', (await names(page)).join('|') === 'Chen & Patel|Jonah Fields');
    await page.click('#ab .abk-seg button:nth-child(3)'); await wait(80);
    check(L + ': Rolodex: a card per household, with a letter tab and the address', (await page.$$('#ab .abk-rc')).length === 4 && /88 Harbor View Ln[\s\S]*Apt 3B/.test(await text(page, '#ab .abk-rc[data-id="h2"]')) && (await text(page, '#ab .abk-rc[data-id="h2"] .t')) === 'R');
    check(L + ': …the view is remembered on the device', (await page.evaluate(() => localStorage.getItem('vera_ab_view'))) === '"rolo"');
    // The Rolodex card: slate, the group bookmark, the address in a typewriter face; a carousel that flips.
    const ink = await page.$eval('#ab .abk-rc[data-id="h2"]', n => [getComputedStyle(n.querySelector('.abk-rf.fr')).backgroundColor, getComputedStyle(n.querySelector('.abk-rhd b')).color, getComputedStyle(n.querySelector('.ad')).fontFamily]);
    check(L + ': Rolodex cards are slate with light text, the address in the label face', ink[0] === 'rgb(36, 50, 72)' && ink[1] === 'rgb(238, 241, 247)' && /Courier Prime/.test(ink[2]), JSON.stringify(ink));
    check(L + ': …a bookmark in the group colour, with its mark', (await page.$eval('#ab .abk-rc[data-id="h1"] .abk-bm', n => n.style.getPropertyValue('--g') + '|' + n.textContent)) === '#e05a6f|♥' && (await page.$eval('#ab .abk-rc[data-id="h4"] .abk-bm', n => n.style.getPropertyValue('--g'))) === '#4f8ef7');
    await wait(150);
    const ctr = () => page.$eval('#ab .abk-rc.ctr', n => n.dataset.id).catch(() => '');
    check(L + ': the carousel opens on the first card, its neighbours smaller', (await ctr()) === 'h1' && Number(await page.$eval('#ab .abk-rc[data-id="h3"]', n => n.style.getPropertyValue('--s'))) < 0.95);
    check(L + ': …with a dot per card', (await page.$$('#ab .abk-rdots button')).length === 4 && (await page.$$('#ab .abk-rdots button.on')).length === 1);
    await page.click('#ab .abk-rolo-next'); await wait(700);
    check(L + ': Next brings the next card to the middle', (await ctr()) === 'h3');
    await page.$eval('#ab .abk-rc[data-id="h1"] .abk-rhd', n => n.click()); await wait(700);   // in place: a real tap on the peeking card
    check(L + ': a tap on a side card brings it to the middle, unflipped', (await ctr()) === 'h1' && !(await page.$('#ab .abk-rc.flip')));
    await page.click('#ab .abk-rc[data-id="h1"] .ad'); await wait(700);
    check(L + ': a tap on the middle card flips it', !!(await page.$('#ab .abk-rc[data-id="h1"].flip')));
    const bk = await text(page, '#ab .abk-rc[data-id="h1"] .abk-rf.bk');
    check(L + ': the back: card runs, dates, the last card', /Card runs[\s\S]*Christmas card[\s\S]*sent Dec 3, 2025/i.test(bk) && /Sofi turns 7[\s\S]*Dec 19 · in 11 d/i.test(bk) && /Last card[\s\S]*Christmas card · Dec 3, 2025/i.test(bk), bk);
    check(L + (file === 'index.html' ? ': …and the open gift ideas' : ': …no gift ideas in lite'), file === 'index.html' ? /Gift ideas[\s\S]*Book · Marco[\s\S]*Dino kit · Sofi/i.test(bk) && !/Old/.test(bk) : !/Gift ideas/i.test(bk), bk);
    check(L + ': this year\'s open row reads "to write"', /Christmas card\s*to write/.test(await text(page, '#ab .abk-rc[data-id="h2"] .abk-rf.bk')));
    const hitBack = await page.$eval('#ab .abk-rc[data-id="h1"] .abk-rback', n => { const r = n.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return t && t.closest('.abk-rf.bk') ? true : (t ? t.className + '@' + ((t.closest('.abk-rc') || {}).dataset || {}).id : 'none'); });
    check(L + ': flipped, a tap lands on the back', hitBack === true, hitBack);
    await page.click('#ab .abk-rc[data-id="h1"] .abk-rback'); await wait(700);
    const hitFront = await page.$eval('#ab .abk-rc[data-id="h1"] .abk-ra.mail', n => { const r = n.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return t && t.closest('.abk-rf.fr') ? true : (t ? t.className + '@' + ((t.closest('.abk-rc') || {}).dataset || {}).id : 'none'); });
    check(L + ': …and turned back, on the front again (the hidden face takes no taps)', hitFront === true, hitFront);
    const sizes = await page.$$eval('#ab .abk-rc[data-id="h1"] .abk-ra', ns => ns.map(n => getComputedStyle(n).fontSize));
    check(L + ': the card\'s buttons and links are one size', sizes.length === 4 && sizes.every(x => x === '11.5px'), JSON.stringify(sizes));
    check(L + ': ↻ Back turns it round', !(await page.$('#ab .abk-rc.flip')));
    const acts = await page.$$eval('#ab .abk-rc[data-id="h1"] .abk-ra', ns => ns.map(n => n.textContent.replace(/^\W+/, '') + (n.classList.contains('off') ? '(off)' : '')));
    check(L + ': not a phone: Copy phone, Email, Map, Label (no Call or Text)', JSON.stringify(acts) === JSON.stringify(['Copy phone', 'Email', 'Map', 'Label']), JSON.stringify(acts));
    check(L + ': …Email mails the household', (await page.getAttribute('#ab .abk-rc[data-id="h1"] a.abk-ra.mail', 'href')) === 'mailto:marco@example.com');
    await page.evaluate(() => { const mm = window.matchMedia.bind(window); window.matchMedia = q => /coarse/.test(q) ? { matches: true, addListener() {}, removeListener() {} } : mm(q); });
    await page.click('#ab .abk-seg button:nth-child(1)'); await page.click('#ab .abk-seg button:nth-child(3)'); await wait(250);
    const pacts = await page.$$eval('#ab .abk-rc[data-id="h1"] .abk-ra', ns => ns.map(n => n.textContent.replace(/^\W+/, '')));
    if (width < 700) check(L + ': on a phone: Call, Text, Email, Map, Label', JSON.stringify(pacts) === JSON.stringify(['Call', 'Text', 'Email', 'Map', 'Label']) && (await page.getAttribute('#ab .abk-rc[data-id="h1"] a.abk-ra.call', 'href')) === 'tel:5550142' && (await page.getAttribute('#ab .abk-rc[data-id="h1"] a.abk-ra.text', 'href')) === 'sms:5550142', JSON.stringify(pacts));
    else check(L + ': a touch screen this wide is not a phone', !pacts.includes('Call'), JSON.stringify(pacts));
    await page.click('#ab .abk-rc[data-id="h1"] .abk-rmore'); await wait(100);
    await page.click('#ab .abk-rc[data-id="h1"] .abk-rc-open'); await wait(150);
    // The card.
    const card = await text(page, '#ab .abk-card');
    check(L + ': the card: name, group, people count', /The Alvarez Family/.test(card) && /Family/.test(card) && /2 people/.test(card));
    check(L + ': …address first, confirmed date', /214 Maple Ridge Dr[\s\S]*Columbus, OH 43215/.test(card) && /Confirmed Nov 2, 2026/.test(card));
    check(L + ': …copy address, copy label, map', (await page.$$('#ab .abk-copy, #ab .abk-label, #ab .abk-map')).length === 3 && /maps\/search\/\?api=1&query=214%20Maple/.test(await page.getAttribute('#ab .abk-map', 'href')));
    check(L + ': …each person with phone, email, type', /Marco Alvarez[\s\S]*Adult[\s\S]*555-0142[\s\S]*marco@example\.com/.test(card) && /Sofi Alvarez[\s\S]*Child[\s\S]*No phone or email/.test(card) && (await page.getAttribute('#ab .abk-pp a[href^="tel:"]', 'href')) === 'tel:555-0142');
    check(L + ': …dates, cards sent, notes', /Sofi turns 7/.test(card) && /Christmas card[\s\S]*Sent Dec 3, 2025/.test(card) && /Gate code 4410/.test(card));
    check(L + (file === 'index.html' ? ': …gift ideas still open (2)' : ': …no gift ideas section in lite'), file === 'index.html' ? /Gift ideas[\s\S]*2 ideas/.test(card) : !/Gift ideas/.test(card), card.slice(0, 400));
    await page.evaluate(() => { window.__copied = []; try { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: t => { window.__copied.push(t); return Promise.resolve(); } } }); } catch (e) {} });
    await page.click('#ab .abk-copy'); await page.click('#ab .abk-label'); await wait(80);
    const copied = await page.evaluate(() => window.__copied);
    check(L + ': Copy address and Copy mailing label (with the household name first)', JSON.stringify(copied) === JSON.stringify(['214 Maple Ridge Dr\nColumbus, OH 43215', 'The Alvarez Family\n214 Maple Ridge Dr\nColumbus, OH 43215']), JSON.stringify(copied));
    await page.click('#ab .abk-confirm'); await page.click('#ab .abk-fav'); await page.click('#ab .abk-addp'); await page.click('#ab .abk-edit'); await page.click('#ab .abk-del'); await wait(120);
    const w = await page.evaluate(() => window.__writes), c = await page.evaluate(() => window.__calls);
    check(L + ': Still right and ★ write; add person, edit and delete call back', JSON.stringify(w) === JSON.stringify([{ action: 'confirm_address', id: 'h1' }, { action: 'address_fav', id: 'h1', on: true }]) && JSON.stringify(c) === JSON.stringify([['addPerson', 'h1'], ['editHousehold', 'h1'], ['deleteHousehold', 'h1']]), JSON.stringify([w, c]));
    if (width === 390) {
      check(L + ': on a phone the card slides up over the list', await page.$eval('#ab .abk-card', n => getComputedStyle(n).position === 'fixed'));
      await page.click('#ab .abk-close'); await wait(100);
      check(L + ': ✕ closes it', (await page.$$('#ab .abk-card')).length === 0);
    } else check(L + ': on a computer the card sits beside the list', await page.$eval('#ab .abk-shell', n => getComputedStyle(n).gridTemplateColumns.split(' ').length === 2));
    await page.click('#ab .abk-seg button:nth-child(1)'); await wait(60);
    await page.click('#ab [data-chip="recent"]'); await wait(80);
    check(L + ': Recently opened remembers who you opened', (await names(page)).join('|') === 'The Alvarez Family');
    check(L + ': no sideways scroll', !(await page.evaluate(() => Array.from(document.querySelectorAll('#ab *')).some(n => n.getBoundingClientRect().right > innerWidth + 1 && !n.closest('.abk-rolo,.abk-chips,.abk-soon')))));
    await render(page, { data: Object.assign({}, BOOK, { households: [], people: [] }), today: '2026-12-08' });
    check(L + ': an empty book offers + Household', /Add the people you send cards to/.test(await text(page, '#ab')) && (await page.$$('#ab .abk-btn.gold')).length === 1);
    check(L + ': no page errors', errs.length === 0, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
