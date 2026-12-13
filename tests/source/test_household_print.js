// Household › Cheat sheet, #271 part 2: the fridge sheet (built only from each line's Section / Section-Order:
// the box it prints in and its place there, from HouseholdInfo and the neighborhood; no keyword matching; never
// a private value; the guest Wi-Fi as a QR that decodes to the standard join code; "Welcome to <nickname>";
// one page, whatever is on it), the full copy (every number, after "I understand"),
// empty lines keeping their slot, the out-of-date notice, the person filter, folding, the new lines and the
// Kids / Pets / Sitter blocks. The screen at phone and desktop width. Invented lines.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_PAGES_ROOT || process.env.VERA_ROOT || REPO;
const APP = fs.readFileSync(path.join(ROOT, 'docs/app.js'), 'utf8');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
function fnSrc(src, name) { const a = src.indexOf('function ' + name + '('); if (a === -1) throw new Error('not found: ' + name); let d = 0, j = src.indexOf('{', src.indexOf(')', a)); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); }
const varSrc = name => { const a = APP.indexOf('var ' + name + '='); let d = 0, j = APP.indexOf('=', a) + 1; for (; j < APP.length; j++) { const ch = APP[j]; if ('[{('.includes(ch)) d++; else if (']})'.includes(ch)) d--; else if (ch === ';' && d === 0) break; } return APP.slice(a, j + 1); };
const U = {}; vm.createContext(U);
// The QR library and the helpers these use, straight from the page.
const qa = APP.indexOf('var qrcode = function()'), qb = APP.indexOf('  return qrcode;\n}();');
vm.runInContext(APP.slice(qa, qb + '  return qrcode;\n}();'.length), U);
['hfGuideSensitive_', 'hfGuidePrivate_', 'hfGuideMask_'].forEach(n => { try { vm.runInContext(fnSrc(APP, n), U); } catch (e) {} });
['HH_FRIDGE_BOXES_', 'HH_FRIDGE_KEYS_', 'HH_BLOCKS_', 'HH_PRINT_CSS_'].forEach(n => vm.runInContext(varSrc(n), U));
['ppQrRows_', 'hhPhone_', 'hhFridgeVal_', 'hhIsPrivate_', 'hhRows_', 'hhFridgeModel_', 'hhBoxBySection_', 'hhFridgeLines_', 'hhWifiCode_', 'hhQrSvg_', 'hhEsc_', 'hhFridgeSig_', 'hhFridgeHtml_', 'hhFullHtml_', 'hhPeople_', 'hhForPerson_'].forEach(n => vm.runInContext(fnSrc(APP, n), U));

const DATA = { sections: [
  { section: 'Home base', subsections: [{ subsection: '', rows: [{ rowNum: 2, label: 'Address', value: '12 Elm Ct, Springfield', fridge: 'Address', fridgeOrder: 1 }, { rowNum: 3, label: 'Landlord', value: 'Pat Lee · 555-0101', fridge: 'Call', fridgeOrder: 2 }, { rowNum: 4, label: 'Spare key', value: 'With Sam (brother)', fridge: 'Around the house', fridgeOrder: 2 }, { rowNum: 40, label: 'After hours', value: 'Gate code 4411', private: true }] }] },
  { section: 'Emergency contacts', subsections: [{ subsection: '', rows: [{ rowNum: 5, label: 'Name', value: 'Sam Lee · 555-0110', fridge: 'Call', fridgeOrder: 1 }] }] },
  { section: 'Internet', subsections: [{ subsection: '', rows: [{ rowNum: 6, label: 'Wi-Fi network', value: 'ElmHome' }, { rowNum: 7, label: 'Wi-Fi password', value: 'secret;pw', private: true, fridge: 'Around the house', fridgeOrder: 9 },
    { rowNum: 8, label: 'Guest Wi-Fi network', value: 'Elm,Guest', fridge: 'Guest Wi-Fi', fridgeOrder: 1 }, { rowNum: 9, label: 'Guest Wi-Fi password', value: 'welcome:2027', private: true, fridge: 'Guest Wi-Fi', fridgeOrder: 2 }] }] },
  { section: 'Shut-offs', subsections: [{ subsection: '', rows: [{ rowNum: 10, label: 'Water shut-off', value: 'Utility closet', fridge: 'Shut-offs & safety', fridgeOrder: 1 }, { rowNum: 11, label: 'Electrical panel', value: 'Hall closet' }] }] },
  { section: 'Nearby Help', subsections: [{ subsection: '', rows: [{ rowNum: 12, label: 'Nearest ER', value: 'County General · 555-0900', fridge: 'Nearby help', fridgeOrder: 1 }, { rowNum: 13, label: 'Police (non-emergency)', value: '555-0911' }] }] },
  { section: 'Medical', subsections: [{ subsection: 'Health – Pat', rows: [{ rowNum: 14, label: 'Allergies', value: 'Penicillin' }, { rowNum: 15, label: 'Doctor', value: 'Dr. Iris' }] }, { subsection: 'Health – Sam', rows: [{ rowNum: 16, label: 'Allergies', value: 'None' }, { rowNum: 41, label: 'Urgent care', value: 'Kids clinic on Oak' }] }] },
  { section: 'Insurance', subsections: [{ subsection: 'Auto – Pat', rows: [{ rowNum: 17, label: 'Policy number', value: 'POL-2208' }] }] }] };
const NB = [{ section: 'Numbers', label: 'Police (non-emergency)', value: '555-0911', fridge: 'Nearby help', fridgeOrder: 1 }, { section: 'Rules', label: 'Trash & recycling', value: 'Trash Mon & Thu\nRecycling Wed · bins out after dark', fridge: 'Around the house', fridgeOrder: 1 }];
const HOMES = { homes: [{ kind: 'main', nickname: 'The Mews', nbCheat: NB, trash: { streams: [{ stream: 'Trash', days: [2] }] } }] };

console.log('\nthe fridge sheet');
const M = U.hhFridgeModel_(DATA, NB, 'The Mews');
const labels = box => M.boxes[box].map(l => l[0]);
check('only lines with a box print, in their box, by their order', J(labels('call')) === J(['Name', 'Landlord']) && J(labels('shut')) === J(['Water shut-off']) && M.address === '12 Elm Ct, Springfield');
check('no keyword matching: a line with no box never prints, whatever its label (the electrical panel, the police line in the sheet)', !labels('shut').includes('Electrical panel') && !/Police/.test(J(DATA.sections.flatMap(x => x.subsections).flatMap(x => x.rows).filter(r => r.fridge && /Police/.test(r.label)))));
check('the neighborhood’s lines join their boxes; on the same order number, Household first', J(labels('near')) === J(['Nearest ER', 'Police (non-emergency)']) && J(labels('house')) === J(['Trash & recycling', 'Spare key']));
{ const tie = U.hhFridgeModel_({ sections: [{ section: 'X', subsections: [{ subsection: '', rows: [{ rowNum: 2, label: 'Ours', value: 'a', fridge: 'Call', fridgeOrder: 1 }, { rowNum: 3, label: 'Blank order', value: 'b', fridge: 'Call' }] }] }] }, [{ label: 'Theirs', value: 'c', fridge: 'Call', fridgeOrder: 1 }], '');
  check('…and a line with no order goes after the numbered ones', J(tie.boxes.call.map(l => l[0])) === J(['Ours', 'Theirs', 'Blank order']), J(tie.boxes.call)); }
check('a private line never prints, even with a box', !labels('house').includes('Wi-Fi password'));
check('Guest Wi-Fi: its first line is the network, its second the password (private or not)', M.wifi.ssid === 'Elm,Guest' && M.wifi.pw === 'welcome:2027');
{ const W = U.hhFridgeModel_({ sections: [{ section: 'Internet', subsections: [{ subsection: '', rows: [{ rowNum: 2, label: 'Guest Wi-Fi password', value: 'pw-2', fridge: 'Guest Wi-Fi', fridgeOrder: 2 }, { rowNum: 3, label: 'Guest Wi-Fi network', value: 'Net-1', fridge: 'Guest Wi-Fi', fridgeOrder: 1 }] }] }] }, [], '');
  check('…by its order, not its place in the sheet or its label', W.wifi.ssid === 'Net-1' && W.wifi.pw === 'pw-2'); }
check('the boxes are one fixed list, the same as the server’s', J(U.HH_FRIDGE_BOXES_) === J(['Address', 'Call', 'Nearby help', 'Shut-offs & safety', 'Guest Wi-Fi', 'Around the house'])
  && /var HH_FRIDGE_BOXES_ = \['Address', 'Call', 'Nearby help', 'Shut-offs & safety', 'Guest Wi-Fi', 'Around the house'\];/.test(fs.readFileSync(path.join(ROOT, 'HouseholdInfo.js'), 'utf8')));
check('another home’s own sheet (no box column): its lines boxed by their section’s name, else Around the house', (b => J(b.sections.map(x => x.subsections[0].rows[0].fridge)) === J(['Call', 'Around the house']))(U.hhBoxBySection_({ sections: [{ section: 'call', subsections: [{ rows: [{ label: 'Caretaker', value: 'x' }] }] }, { section: 'House rules', subsections: [{ rows: [{ label: 'Quiet', value: 'y' }] }] }] })));
check('every entry in one format: the name in bold, the detail small under it, the phone on its own line', U.hhFridgeVal_('County General · 12 Main St · 555-0900') === '<b>County General</b><small>12 Main St</small><em class="ph">555-0900</em>'
  && U.hhFridgeVal_('1-800-222-1222') === '<em class="ph">1-800-222-1222</em>' && U.hhFridgeVal_('Utility closet') === '<b>Utility closet</b>' && U.hhFridgeVal_('Pat Lee — (202) 555-0101') === '<b>Pat Lee</b><em class="ph">(202) 555-0101</em>');
check('a value of several lines prints each line in that format', U.hhFridgeLines_('Trash Mon & Thu\nRecycling Wed · bins out after dark') === '<b>Trash Mon &amp; Thu</b><span class="br"></span><b>Recycling Wed</b><small>bins out after dark</small>');
const html = U.hhFridgeHtml_(M, '2026-12-10');
check('…and no entry printed bigger than the rest', !/\.ln\.big/.test(U.HH_PRINT_CSS_) && !/class="ln[^"]*big/.test(html));
check('never a private value, a policy number or a health line', !/secret;pw|POL-2208|Penicillin|Dr\. Iris|Gate code 4411|Kids clinic/.test(html));
check('“Welcome to” the nickname; the address for 911; printed date', /Welcome to The Mews/.test(html) && /12 Elm Ct, Springfield/.test(html) && /Printed 2026-12-10/.test(html));
{ const g = U.hhFridgeHtml_(U.hhFridgeModel_({ sections: [{ section: 'X', subsections: [{ subsection: '', rows: [{ rowNum: 2, label: 'Out-of-area contact', value: '', fridge: 'Call', fridgeOrder: 1 }] }] }] }, [], ''), 'x');
  check('a line with a box but nothing in it keeps its slot and prints nothing visible', (g.match(/class="ln gap"/g) || []).length === 1 && /\.ln\.gap\{visibility:hidden\}/.test(g)); }
check('Around the house runs in two columns; the boxes size to what’s in them', /<div class="box wide"><h2>Around the house<\/h2><div class="two">/.test(html) && /grid-auto-rows:auto/.test(html) && !/grid-template-rows:/.test(html));
check('one page, always: the type steps down until it fits, and if it still can’t, the screen says so (not the printout)', /while\(pg\.scrollHeight>pg\.clientHeight\+1&&k>0\.76\)/.test(html) && /This doesn’t fit on one page/.test(html) && /@media print\{\.nofit\{display:none\}\}/.test(html) && !/<script>/.test(APP));
check('without a nickname it says “Our home”', /🏡 Our home/.test(U.hhFridgeHtml_(U.hhFridgeModel_(DATA, [], ''), 'x')));
check('the Wi-Fi join code escapes ; , : " and \\', U.hhWifiCode_({ ssid: 'Elm,Guest', pw: 'welcome:2027' }) === 'WIFI:T:WPA;S:Elm\\,Guest;P:welcome\\:2027;H:false;;' && U.hhWifiCode_({ ssid: 'Open' }) === 'WIFI:T:nopass;S:Open;P:;H:false;;');
check('the QR is drawn on the device as an SVG', /^<svg[^>]+viewBox="0 0 \d+ \d+"/.test(U.hhQrSvg_('WIFI:T:WPA;S:x;P:y;H:false;;')) && /<rect x="\d+" y="\d+" width="1" height="1"\/>/.test(html));
check('the signature changes when a line on the sheet changes, including a neighborhood one', U.hhFridgeSig_(M) !== U.hhFridgeSig_(U.hhFridgeModel_(DATA, [NB[0]], 'The Mews')) && U.hhFridgeSig_(M) === U.hhFridgeSig_(U.hhFridgeModel_(DATA, NB, 'The Mews')));

console.log('\nthe full copy');
const full = U.hhFullHtml_(DATA, '2026-12-10');
check('every section and line, every number shown', ['secret;pw', 'POL-2208', 'Penicillin', 'welcome:2027'].every(x => full.indexOf(x.replace(/&/g, '&amp;')) !== -1));
check('a red “Private · every number shown” label and the keep-it-safe line', /Private · every number shown/.test(full) && /shred older copies/.test(full));
check('the home Wi-Fi as a QR', /Home Wi-Fi/.test(full) && /<svg/.test(full));

console.log('\nwhose lines');
check('the people named in sections (two or more)', J(U.hhPeople_(DATA)) === '["Pat","Sam"]' && J(U.hhPeople_({ sections: [] })) === '[]');
const sam = U.hhForPerson_(DATA.sections, 'Sam', ['Pat', 'Sam']);
check('Sam: the shared lines and Sam’s, not Pat’s', sam.some(s => s.section === 'Home base') && J(sam.find(s => s.section === 'Medical').subsections.map(x => x.subsection)) === '["Health – Sam"]' && !sam.some(s => s.section === 'Insurance'));

const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
(async () => {
  if (!HAS_BROWSER) { console.log('\n(the screen: skipped, no browser here)\n\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }
  const { chromium } = require('playwright');
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  for (const width of [390, 1280]) {
    const L = '@' + width; console.log('\n' + L);
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'load' });
    const mount = async () => { await page.evaluate(({ data, homes }) => {
      window.__printed = []; window.__calls = [];
      window.open = () => { const w = { document: { _h: '', open() {}, write(x) { this._h += x; }, close() { window.__printed.push(this._h); } }, focus() {}, print() { window.__printCalls = (window.__printCalls || 0) + 1; } }; return w; };
      window.apiGet = (u, t, q) => { window.__calls.push(q); return Promise.resolve(JSON.parse(JSON.stringify(q.action === 'get_household_info' ? data : q.action === 'homes' ? homes : { ok: true, contracts: [] }))); };
      document.body.innerHTML = '<div id="hh" style="padding:0 16px"></div>';
      ReactDOM.createRoot(document.getElementById('hh')).render(React.createElement(HouseholdView, { apiUrl: 'https://vera.test/exec', apiToken: 't', onPick: () => {}, onOpenTab: () => {} }));
    }, { data: Object.assign({ ok: true }, DATA), homes: Object.assign({ ok: true }, HOMES) }); await page.waitForTimeout(400); };
    await page.evaluate(() => { try { localStorage.removeItem('vera_hh_fridge_sig'); } catch (e) {} });
    await mount();
    const txt = () => page.$eval('#hh', n => n.innerText);
    check(L + ': no out-of-date notice before anything is printed', !/out of date/.test(await txt()));
    await page.click('#hh .hh-print-fridge'); await page.waitForTimeout(400);
    const pr = await page.evaluate(() => window.__printed.slice(-1)[0] || '');
    check(L + ': 🧲 Fridge sheet opens the print view: welcome, the neighborhood’s trash line in its box, the guest QR, no private value', /Welcome to The Mews/.test(pr) && /Trash Mon &amp; Thu<\/b><span class="br"><\/span><b>Recycling Wed/.test(pr) && /<svg/.test(pr) && !/secret;pw|Penicillin/.test(pr) && (await page.evaluate(() => window.__printCalls)) >= 1);
    await mount();
    check(L + ': after printing, still no notice (nothing changed)', !/out of date/.test(await txt()));
    await page.evaluate(() => { try { localStorage.setItem('vera_hh_fridge_sig', '["old"]'); } catch (e) {} });
    await mount();
    check(L + ': a line on it changed since: “Your fridge sheet is out of date” with Reprint', /Your fridge sheet is out of date/.test(await txt()) && !!(await page.$('#hh .hh-reprint')));
    await page.click('#hh .hh-print-full'); await page.waitForTimeout(100);
    check(L + ': 📄 Full copy asks first: Print is off until “I understand”', !!(await page.$('#hh .hh-full-ask')) && (await page.$eval('#hh .hh-full-go', n => n.disabled)));
    await page.click('#hh .hh-understand'); await page.click('#hh .hh-full-go'); await page.waitForTimeout(150);
    const fp = await page.evaluate(() => window.__printed.slice(-1)[0] || '');
    check(L + ': …then prints every number', /POL-2208/.test(fp) && /secret;pw/.test(fp) && !(await page.$('#hh .hh-full-ask')));
    check(L + ': Both · Pat · Sam', JSON.stringify(await page.$$eval('#hh .hh-who-b', ns => ns.map(n => n.innerText))) === '["Both","Pat","Sam"]');
    await page.$$eval('#hh .hh-who-b', ns => ns.find(n => n.innerText === 'Sam').click()); await page.waitForTimeout(100);
    check(L + ': Sam’s lines only (and the shared ones)', !/Penicillin/.test(await page.$eval('#hh .hh-secs', n => n.innerText)) && /Home base/.test(await page.$eval('#hh .hh-secs', n => n.innerText)));
    await page.$$eval('#hh .hh-who-b', ns => ns.find(n => n.innerText === 'Both').click()); await page.waitForTimeout(80);
    check(L + ': sections start folded (#276)', (await page.$eval('#hh-sec-shut-offs .hh-fold', n => n.getAttribute('aria-expanded'))) === 'false');
    for (const b of await page.$$('#hh .hh-fold[aria-expanded="false"]')) await b.click();
    await page.waitForTimeout(80);
    await page.click('#hh-sec-shut-offs .hh-fold'); await page.waitForTimeout(80);
    check(L + ': a section folds', !/Utility closet/.test(await page.$eval('#hh-sec-shut-offs', n => n.innerText)) && (await page.$eval('#hh-sec-shut-offs .hh-fold', n => n.getAttribute('aria-expanded'))) === 'false');
    await page.click('#hh-sec-shut-offs .hh-fold'); await page.waitForTimeout(80);
    const sug = await page.$$eval('#hh .hh-miss .hh-k', ns => ns.map(n => n.innerText));
    check(L + ': the new lines are suggested when missing (First-aid kit, Poison Control, Fire extinguisher), each blank in its own section; not ones you have', sug.includes('First-aid kit') && sug.includes('Poison Control') && sug.includes('Fire extinguisher') && !sug.includes('Nearest ER')
      && /Poison Control/.test(await page.$eval('#hh-sec-nearby-help', n => n.innerText)), sug.join());
    await page.click('#hh .hh-miss-add[aria-label="Add Poison Control"]'); await page.waitForTimeout(80);
    check(L + ': adding Poison Control starts with the national number', (await page.$eval('#hh .hh-in-value', n => n.value)) === '1-800-222-1222' && (await page.$eval('#hh .hh-in-section', n => n.value)) === 'Nearby Help');
    await page.click('#hh .hh-sheet-wrap', { position: { x: 5, y: 5 } }); await page.waitForTimeout(80);
    check(L + ': a block (Pets) lists its lines; the microchip one starts private', JSON.stringify(await page.$$eval('#hh .hh-block-pets .hh-block-line', ns => ns.map(n => n.innerText))) === '["Vet","Emergency vet","Food","Medications","Microchip number 🔒"]'
      && (await page.$$eval('#hh .hh-block-pets .hh-block-line', ns => ns.find(n => /Microchip/.test(n.innerText)).click()), await page.waitForTimeout(80), await page.$eval('#hh .hh-tog-private', n => n.checked)));
    await page.click('#hh .hh-sheet-wrap', { position: { x: 5, y: 5 } }); await page.waitForTimeout(80);
    await page.click('#hh .hh-block-pets .hh-block-add'); await page.waitForTimeout(80);
    check(L + ': ＋ Add Pets starts its first line', (await page.$eval('#hh .hh-in-label', n => n.value)) === 'Vet' && (await page.$eval('#hh .hh-in-section', n => n.value)) === 'Pets');
    await page.click('#hh .hh-sheet-wrap', { position: { x: 5, y: 5 } }); await page.waitForTimeout(80);
    check(L + ': the search bar stays on top while scrolling', (await page.$eval('#hh .hh-findbar', n => getComputedStyle(n).position)) === 'sticky');
    check(L + ': no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
    check(L + ': no page errors', errs.length === 0, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
