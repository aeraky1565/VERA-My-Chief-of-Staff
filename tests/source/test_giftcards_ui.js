// Home Front › Savings › Gift cards (GiftCardsTab, shared verbatim) in BOTH real pages at phone and
// desktop width, on invented data: where it lives; the band; Needs you (used up, update balance, Gmail
// Add it / Not a gift card, dismiss); numbers masked until Show (gc_reveal), hidden again; Copy fetching
// the number; Update balance; Mark used up; Given; Used up & given folded; the add form (type, a present
// hidden from the person by default, photo, Chat tips); an edit not sending the number; GcStoreNote on the
// shopping list, the grocery run and Which card (balances only); no sideways scroll.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_PAGES_ROOT || process.env.VERA_ROOT || REPO;
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const wait = ms => new Promise(r => setTimeout(r, ms));
const APP = fs.readFileSync(path.join(ROOT, 'docs/app.js'), 'utf8'), LITE = fs.readFileSync(path.join(ROOT, 'docs/dashboard-lite.html'), 'utf8');
const START = '// ---- GiftCardsTab (Home Front › Savings › Gift cards) — SHARED VERBATIM', END = '// ---- /GiftCardsTab ----';
const block = s => { const a = s.indexOf(START), b = s.indexOf(END); return a === -1 || b === -1 ? '' : s.slice(a, b + END.length); };
console.log('\nthe shared block and where it lives');
check('both dashboards carry it, word for word', block(APP).length > 3000 && block(APP) === block(LITE));
check('Gift cards sits after Coupons in Home Front › Savings, in both', [APP, LITE].every(s => s.indexOf("{id:'savings',label:'Savings',icon:'💰',items:['subscriptions','coupons','giftcards','resell']}") !== -1));
check('the full dashboard offers and draws it', /\{id:'giftcards',label:'🎁 Gift cards'\}/.test(APP) && /sub==='giftcards'&&React\.createElement\(GiftCardsTab,\{apiUrl:apiUrl,apiToken:apiToken\}\)/.test(APP));
check('…and the lite one', /\{ id:'giftcards',\s+label:'🎁 Gift cards'\s+\}/.test(LITE) && /sub === 'giftcards' && \(\s*<GiftCardsTab apiUrl=\{apiUrl\} apiToken=\{apiToken\} \/>/.test(LITE));
check('the shopping list shows it per store (shared ShopList, both)', [APP, LITE].every(s => s.indexOf("h(GcStoreNote,{apiUrl:props.grocery.apiUrl,apiToken:props.grocery.apiToken,store:current.storeName,variant:'chip',onOpen:props.onOpenGiftCards||null})") !== -1));
check('the grocery run shows it once a store is picked (shared GroceryRun, both)', [APP, LITE].every(s => s.indexOf("f.store&&typeof GcStoreNote==='function'?h(GcStoreNote,{key:'gc',apiUrl:props.apiUrl,apiToken:props.apiToken,store:f.store,variant:'line'}):null") !== -1));
check('Which card leads with it, in both', APP.indexOf("React.createElement(GcStoreNote,{apiUrl:apiUrl,apiToken:apiToken,variant:'which'}),React.createElement(CardWhich,") !== -1 && LITE.indexOf('<GcStoreNote apiUrl={apiUrl} apiToken={apiToken} variant="which" /><CardWhich') !== -1);
check('the full shopping list chip opens Gift cards', /onOpenGiftCards:function\(\)\{VERA_GOTO_\['home_front'\]='giftcards';openMainTab\('home_front'\);\}/.test(APP));

const C = o => Object.assign({ kind: 'Gift card', hasPin: true, pinLabel: 'PIN', original: null, expires: '', holder: 'Ahmed', forPerson: '', occasion: '', hideFrom: '', giftId: '', status: 'Active', checked: '2026-11-22',
  balanceUrl: '', source: 'Typed', notes: '', doneOn: '', daysLeft: null, expired: false, stale: false, usedPct: 0 }, o);
const D = { ok: true, today: '2026-11-29', viewer: 'Ahmed', people: ['Ahmed', 'Victoria'], kinds: ['Gift card', 'Bonus card', 'Prepaid', 'Store credit'], known: ['Target', 'Costco', 'REI'],
  cards: [
    C({ id: 'G1', store: 'Costco', last4: '••••0063', balance: 85, original: 100, usedPct: 15, expires: '2026-12-20', daysLeft: 21, balanceUrl: 'https://example.test/costco' }),
    C({ id: 'G2', store: 'Starbucks', kind: 'Bonus card', last4: '••••2290', balance: 10, original: 10, holder: 'Victoria', expires: '2026-12-04', daysLeft: 5 }),
    C({ id: 'G3', store: 'Target', last4: '••••4417', balance: 26.6, original: 50, usedPct: 47 }),
    C({ id: 'G4', store: 'Visa prepaid', kind: 'Prepaid', pinLabel: 'CVV', last4: '••••5540', balance: 62.15, original: 100, usedPct: 38 }),
    C({ id: 'G5', store: 'Amazon', last4: '••••7MZ3', hasPin: false, balance: 132, original: 150, stale: true, checked: '2026-04-30' })],
  toGive: [C({ id: 'G6', store: 'Sephora', last4: '••••3333', balance: 50, original: 50, holder: 'To give', forPerson: 'Victoria', occasion: 'Birthday', hideFrom: 'Victoria', giftId: 'gi_9' })],
  done: [C({ id: 'G7', store: 'Chipotle', last4: '••••0001', balance: 0, original: 25, status: 'Used up', doneOn: '2026-10-30' })],
  totals: { balance: 315.75, count: 5, stores: 5, prepaid: 1, expiring: 95, expiringCount: 2, soonest: { store: 'Starbucks', expires: '2026-12-04', kind: 'Bonus card' }, toGive: 50, toGiveCount: 1 },
  needs: [{ key: 'exp|G2|2026-12-04', sev: 'red', icon: '⏳', cardId: 'G2', title: 'Starbucks bonus card ends in 5 days', detail: '$10.00 left · use by 2026-12-04.', actions: ['used', 'balance'] },
    { key: 'found|m1', sev: 'blue', icon: '@', foundKey: 'm1', title: 'Found in Gmail: $50.00 Amazon e-gift card', detail: 'From Mom · Nov 27', actions: ['add', 'notcard'] },
    { key: 'stale|G5|2026-04-30', sev: 'blue', icon: '?', cardId: 'G5', title: 'Amazon balance last checked 7 months ago', detail: 'It says $132.00.', actions: ['check', 'balance'] }] };
const NUDGES = { ok: true, stores: [{ store: 'Costco', key: 'costco', balance: 85, count: 1, kind: 'Gift card', anyStore: false, soonest: '2026-12-20' }, { store: 'Target', key: 'target', balance: 26.6, count: 1, kind: 'Gift card', anyStore: false, soonest: '' },
  { store: 'Prepaid card', key: '*prepaid', balance: 62.15, count: 1, kind: 'Prepaid', anyStore: true, soonest: '' }] };

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const vendor = { 'react.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react.min.js'), 'utf8'), 'react-dom.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react-dom.min.js'), 'utf8'),
    'babel.min.js': fs.readFileSync(require.resolve('@babel/standalone/babel.min.js'), 'utf8') };
  for (const kind of ['full', 'lite']) for (const width of [390, 1280]) {
    const L = kind + ' ' + width; console.log('\n' + kind + ' dashboard @ ' + width + 'px');
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    if (kind === 'lite') {
      await page.route('**/*', r => { const u = r.request().url();
        for (const n of Object.keys(vendor)) if (u.includes(n)) return r.fulfill({ contentType: 'application/javascript', body: vendor[n] });
        if (u.startsWith('https://vera.test/')) return r.fulfill({ contentType: 'text/html', body: LITE });
        return r.fulfill({ contentType: 'application/json', body: '{"ok":false}' }); });
      await page.addInitScript(() => { localStorage.setItem('vera_url', 'https://vera.test/exec'); localStorage.setItem('vera_token', 't'); });
      await page.goto('https://vera.test/dashboard-lite.html', { waitUntil: 'networkidle' });
    } else await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof GiftCardsTab === 'function', null, { timeout: 15000 }).catch(() => {});
    await page.evaluate(([D, N]) => {
      window.__posts = []; window.__gets = [];
      window.apiGet = (u, t, p) => { window.__gets.push(p.action); return Promise.resolve(JSON.parse(JSON.stringify(p.action === 'gift_cards' ? D : p.action === 'gc_nudges' ? N : { ok: false }))); };
      window.apiPost = (u, t, b) => { window.__posts.push(JSON.parse(JSON.stringify(b)));
        if (b.action === 'gc_reveal') return Promise.resolve({ ok: true, id: b.id, number: b.id === 'G3' ? '0412 7789 3301 4417' : '7015 2234 9981 0063', pin: b.id === 'G3' ? '8820' : '4471' });
        if (b.action === 'gc_extract') return Promise.resolve({ ok: true, extracted: { store: 'Target', kind: 'Gift card', number: '0412 0000 0000 9999', pin: '1111', balance: 50, expires: '' } });
        return Promise.resolve({ ok: true, id: b.id || 'G9' }); };
      window.__copied = []; try { Object.defineProperty(navigator, 'clipboard', { value: { writeText: t => { window.__copied.push(t); return Promise.resolve(); } }, configurable: true }); } catch (e) {}
      document.querySelectorAll('#gcprobe').forEach(n => n.remove());
      const host = document.createElement('div'); host.id = 'gcprobe'; host.style.padding = '0 12px'; document.body.prepend(host);
      ReactDOM.createRoot(host).render(React.createElement(GiftCardsTab, { apiUrl: 'https://vera.test/exec', apiToken: 't' }));
    }, [D, NUDGES]);
    await wait(400);
    const txt = s => page.$eval('#gcprobe ' + s, n => n.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');
    const clickText = (s, t) => page.$$eval('#gcprobe ' + s, (ns, t) => { const n = ns.find(x => x.innerText.replace(/\s+/g, ' ').trim().indexOf(t) === 0); if (n) n.click(); return !!n; }, t);
    const posts = () => page.evaluate(() => window.__posts.splice(0));
    const tap = sel => page.$eval(sel, n => n.click());
    const band = await txt('.gc-band');
    check(L + ': the band: on your cards, ending in 30 days, to give', /On your cards \$315\.75 5 cards at 5 stores · 1 prepaid/.test(band) && /Ending in 30 days \$95\.00 Starbucks, Dec 4/.test(band) && /To give \$50\.00 1 card set aside/.test(band), band);
    const page1 = await page.$eval('#gcprobe', n => n.innerText);
    check(L + ': no number or PIN on the page before Show', !/7789|8820|0063 |4471/.test(page1) && /••••4417/.test(page1));
    const needs = await txt('.gc-needs');
    check(L + ': Needs you · 3: ending first, the Gmail find, the stale balance', /^Needs you · 3 ⏳ Starbucks bonus card ends in 5 days/i.test(needs) && /Found in Gmail: \$50\.00 Amazon e-gift card/.test(needs) && /7 months ago/.test(needs), needs);
    await clickText('.gc-need button', 'Mark used up'); await wait(150);
    let p = await posts();
    check(L + ': Mark used up from Needs you', p.length === 1 && p[0].action === 'gc_status' && p[0].id === 'G2' && p[0].status === 'Used up', JSON.stringify(p));
    await clickText('.gc-need button', 'Add it'); await wait(150);
    p = await posts();
    check(L + ': Add it saves the Gmail find', p.length === 1 && p[0].action === 'gc_found' && p[0].key === 'm1' && p[0].add === true, JSON.stringify(p));
    await clickText('.gc-need button', 'Not a gift card'); await wait(150);
    p = await posts();
    check(L + ': Not a gift card drops it', p.length === 1 && p[0].action === 'gc_found' && p[0].add === false);
    const needBtns = await page.$$eval('#gcprobe .gc-need', ns => ns.map(n => [...n.querySelectorAll('button')].map(b => b.innerText.trim()).join('|')));
    check(L + ': a Gmail find has no Dismiss (its own buttons decide)', needBtns[1] === 'Add it|Not a gift card' && /Dismiss/.test(needBtns[0]), JSON.stringify(needBtns));
    await page.$$eval('#gcprobe .gc-need', ns => { [...ns[2].querySelectorAll('button')].find(x => x.innerText.trim() === 'Dismiss').click(); }); await wait(150);
    p = await posts();
    check(L + ': Dismiss by key', p.length === 1 && p[0].action === 'gc_dismiss' && p[0].key === 'stale|G5|2026-04-30');
    // Show / Hide / Copy
    const tcard = '.gc-card:nth-child(3)';
    check(L + ': cards in order, Target third, with its tags', /^Target/.test(await txt(tcard)) && /••••4417/.test(await txt(tcard + ' .gc-number')) && (await txt(tcard + ' .gc-pin')) === '••••');
    await tap('#gcprobe ' + tcard + ' .gc-show'); await wait(200);
    p = await posts();
    check(L + ': Show asks gc_reveal for that card only, as a POST', p.length === 1 && p[0].action === 'gc_reveal' && p[0].id === 'G3');
    check(L + ': …and shows the number and PIN', (await txt(tcard + ' .gc-number')) === '0412 7789 3301 4417' && (await txt(tcard + ' .gc-pin')) === '8820' && (await txt(tcard + ' .gc-show')) === 'Hide');
    await tap('#gcprobe ' + tcard + ' .gc-copy'); await wait(150);
    check(L + ': Copy # uses the shown number without asking again, no spaces', (await posts()).length === 0 && JSON.stringify(await page.evaluate(() => window.__copied.splice(0))) === JSON.stringify(['041277893301 4417'.replace(/\s/g, '')]));
    await tap('#gcprobe ' + tcard + ' .gc-show'); await wait(150);
    check(L + ': Hide masks it again', /••••4417/.test(await txt(tcard + ' .gc-number')) && (await txt(tcard + ' .gc-pin')) === '••••');
    await tap('#gcprobe .gc-card:nth-child(1) .gc-copy-pin'); await wait(250);
    p = await posts();
    check(L + ': Copy PIN on a hidden card fetches it, then copies', p.length === 1 && p[0].action === 'gc_reveal' && p[0].id === 'G1' && (await page.evaluate(() => window.__copied.splice(0)))[0] === '4471');
    check(L + ': a prepaid card says CVV', /Copy CVV/.test(await txt('.gc-card:nth-child(4)')) && /CVV/.test(await txt('.gc-card:nth-child(4) .gc-secret')));
    check(L + ': a card with no PIN says so and has no Copy PIN', /none on this card/.test(await txt('.gc-card:nth-child(5) .gc-pin')) && !(await txt('.gc-card:nth-child(5)')).includes('Copy PIN'));
    check(L + ': tags: kind, holder, ending, stale check', /Bonus card/.test(await txt('.gc-card:nth-child(2)')) && /Victoria/.test(await txt('.gc-card:nth-child(2)')) && /Ends Dec 4 · 5d/.test(await txt('.gc-card:nth-child(2)')) && /⚠ Checked Apr 30/.test(await txt('.gc-card:nth-child(5)')));
    // Balance
    await tap('#gcprobe .gc-card:nth-child(3) .gc-update'); await wait(100);
    await page.fill('#gcprobe .gc-card:nth-child(3) .gc-bal-edit input', '20');
    await tap('#gcprobe .gc-card:nth-child(3) .gc-bal-edit button[type=submit]'); await wait(150);
    p = await posts();
    check(L + ': Update balance sends the typed balance', p.length === 1 && p[0].action === 'gc_balance' && p[0].id === 'G3' && p[0].balance === '20', JSON.stringify(p));
    await tap('#gcprobe .gc-card:nth-child(3) .gc-usedup'); await wait(150);
    p = await posts();
    check(L + ': Mark used up on a card', p.length === 1 && p[0].action === 'gc_status' && p[0].status === 'Used up' && p[0].id === 'G3');
    // To give
    const give = await txt('.gc-give');
    check(L + ': To give · 1: Sephora, for Victoria, hidden from her', /To give · 1/i.test(give) && /Sephora/.test(give) && /For Victoria · Birthday/.test(give) && /Hidden from Victoria/.test(give), give);
    await tap('#gcprobe .gc-give .gc-given'); await wait(150);
    p = await posts();
    check(L + ': Given', p.length === 1 && p[0].action === 'gc_status' && p[0].id === 'G6' && p[0].status === 'Given');
    // Used up & given
    await clickText('.gc-done button', '▸ Used up & given · 1'); await wait(100);
    check(L + ': Used up & given folds open with Put back', /Chipotle · \$25\.00 · Oct 30/.test(await txt('.gc-done')));
    await clickText('.gc-done button', 'Put back'); await wait(150);
    p = await posts();
    check(L + ': Put back', p.length === 1 && p[0].action === 'gc_status' && p[0].id === 'G7' && p[0].status === 'Active');
    // Chips
    const chips = await page.$$eval('#gcprobe [aria-label="Show"] button', ns => ns.map(n => n.innerText.replace(/\s+/g, ' ').trim()));
    check(L + ': chips: All, each holder, Ending soon', JSON.stringify(chips) === JSON.stringify(['All 5', 'Ahmed 4', 'Victoria 1', 'Ending soon 2']), JSON.stringify(chips));
    await clickText('[aria-label="Show"] button', 'Victoria'); await wait(100);
    check(L + ': the Victoria chip shows her card only', (await page.$$('#gcprobe .gc-list .gc-card')).length === 1);
    await clickText('[aria-label="Show"] button', 'All'); await wait(100);
    // Add: type, a present
    await tap('#gcprobe .gc-add'); await wait(100);
    check(L + ': the add form: photo or file, type, chat', (await page.$$eval('#gcprobe .gc-way', ns => ns.map(n => n.innerText.trim()))).join('|') === '📷 Photo or file|⌨️ Type it|💬 In Chat');
    const setField = (label, v) => page.$$eval('#gcprobe .gc-form label', (ls, [label, v]) => { const l = ls.find(x => x.firstChild && x.firstChild.textContent === label); const el = l.querySelector('input,select');
      const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); }, [label, v]);
    await setField('Store', 'Lego'); await setField('Balance', '40'); await setField('Card number', '1234 5678'); await setField('Held by', 'To give'); await wait(100);
    await setField('For', 'Victoria'); await setField('Occasion', 'Christmas'); await wait(100);
    check(L + ': a present for Victoria: "Hide this card from Victoria", ticked', await page.$eval('#gcprobe .gc-hide', n => n.checked).catch(() => null) === true);
    check(L + ': …and says it goes on her Gift Ideas', /added to People › Gift Ideas for Victoria/.test(await txt('.gc-form')));
    await tap('#gcprobe .gc-save'); await wait(150);
    p = await posts();
    check(L + ': save sends the card, hidden from Victoria', p.length === 1 && p[0].action === 'gc_save' && p[0].store === 'Lego' && p[0].balance === '40' && p[0].number === '1234 5678' && p[0].holder === 'To give' && p[0].forPerson === 'Victoria' && p[0].hideFrom === 'Victoria' && p[0].occasion === 'Christmas', JSON.stringify(p));
    // Add: photo
    await tap('#gcprobe .gc-add'); await wait(100);
    await tap('#gcprobe .gc-way-photo'); await wait(100);
    await page.setInputFiles('#gcprobe .gc-pic-front', { name: 'f.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64') });
    await wait(100); await tap('#gcprobe .gc-read'); await wait(600);
    p = await posts();
    check(L + ': Read the card sends the photo to gc_extract', p.length === 1 && p[0].action === 'gc_extract' && !!p[0].imageBase64, JSON.stringify(p.map(x => x.action)));
    const filled = await page.$$eval('#gcprobe .gc-form input', ns => ns.map(n => n.value));
    check(L + ': …and fills the form to check', filled.includes('Target') && filled.includes('0412 0000 0000 9999') && filled.includes('1111') && filled.includes('50') && /Check it before saving/.test(await txt('.gc-form')), JSON.stringify(filled));
    await clickText('.gc-form button', 'Cancel'); await wait(100);
    await tap('#gcprobe .gc-add'); await wait(100); await tap('#gcprobe .gc-way-photo'); await wait(100);
    const fileIn = await page.$eval('#gcprobe .gc-pic-file', n => ({ accept: n.getAttribute('accept'), capture: n.hasAttribute('capture') }));
    const camIn = await page.$eval('#gcprobe .gc-pic-front', n => ({ accept: n.getAttribute('accept'), capture: n.getAttribute('capture') }));
    check(L + ': upload a file takes pictures and PDFs, from Files or Photos (no camera forced)', fileIn.accept === 'image/*,application/pdf' && fileIn.capture === false && camIn.capture === 'environment', JSON.stringify([fileIn, camIn]));
    check(L + ': the way is called Photo or file, and says nothing is kept', /Photo or file/.test(await txt('.gc-way-photo')) && /screenshot or the PDF from an e-gift email/.test(await txt('.gc-photo')) && /Nothing is kept/.test(await txt('.gc-photo')));
    await page.setInputFiles('#gcprobe .gc-pic-file', { name: 'egift.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 test') });
    await wait(100);
    check(L + ': the chosen file is named', /egift\.pdf/.test(await txt('.gc-pick-file')));
    await tap('#gcprobe .gc-read'); await wait(600);
    p = await posts();
    check(L + ': a PDF goes to gc_extract as itself (application/pdf, not resized), with no back', p.length === 1 && p[0].action === 'gc_extract' && p[0].imageMimeType === 'application/pdf' && p[0].imageBase64 === Buffer.from('%PDF-1.4 test').toString('base64') && !p[0].backBase64, JSON.stringify(p.map(x => [x.action, x.imageMimeType])));
    check(L + ': …and fills the form, saying it was read from the file', (await page.$$eval('#gcprobe .gc-form input', ns => ns.map(n => n.value))).includes('0412 0000 0000 9999') && /read this from the file/.test(await txt('.gc-form')));
    await clickText('.gc-form button', 'Cancel'); await wait(100);
    await tap('#gcprobe .gc-add'); await wait(100); await tap('#gcprobe .gc-way-chat'); await wait(100);
    check(L + ': In Chat shows what to say', /I used \$23\.40 of the Target card/.test(await txt('.gc-chat-tip')));
    await clickText('.gc-form button', 'Cancel'); await wait(100);
    // Edit
    await clickText('.gc-card:nth-child(3) button', 'Edit'); await wait(100);
    check(L + ': editing says to leave the number blank to keep it', /Leave blank to keep it/.test(await page.$$eval('#gcprobe .gc-form input', ns => ns.map(n => n.placeholder).join('|'))));
    await tap('#gcprobe .gc-save'); await wait(150);
    p = await posts();
    check(L + ': an untouched edit doesn’t send the number or PIN', p.length === 1 && p[0].id === 'G3' && !('number' in p[0]) && !('pin' in p[0]), JSON.stringify(p));
    check(L + ': no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    // Store notes
    await page.evaluate(() => { GCB_NUDGE_.at = 0; const host = document.getElementById('gcprobe'); host.innerHTML = ''; const r = ReactDOM.createRoot(host);
      r.render(React.createElement('div', null, React.createElement(GcStoreNote, { apiUrl: 'https://vera.test/exec', apiToken: 't', store: 'Costco Wholesale', variant: 'chip' }),
        React.createElement(GcStoreNote, { apiUrl: 'https://vera.test/exec', apiToken: 't', store: 'Target', variant: 'line' }),
        React.createElement(GcStoreNote, { apiUrl: 'https://vera.test/exec', apiToken: 't', store: 'Wegmans', variant: 'chip' }),
        React.createElement(GcStoreNote, { apiUrl: 'https://vera.test/exec', apiToken: 't', variant: 'which' }))); });
    await wait(300);
    check(L + ': the shopping list chip: "$85.00 Costco gift card · use by Dec 20"', (await txt('.gc-chip')) === '🎁 $85.00 Costco gift card · use by Dec 20', await txt('.gc-chip'));
    check(L + ': no note for a store without a card', (await page.$$('#gcprobe .gc-chip')).length === 1);
    check(L + ': the grocery run line', /You have a \$26\.60 Target gift card\. Used it\? Set the new balance/.test(await txt('.gc-line')));
    const which = await txt('.gc-which');
    check(L + ': Which card: use a gift card first, prepaid anywhere', /Use a gift card first/.test(which) && /At Costco \$85\.00/.test(which) && /Anywhere: prepaid card \$62\.15/.test(which), which);
    check(L + ': the notes fetched balances once, together', (await page.evaluate(() => window.__gets.filter(a => a === 'gc_nudges').length)) === 1);
    check(L + ': no page errors', errs.length === 0, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
