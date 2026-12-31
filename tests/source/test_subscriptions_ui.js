// Home Front › Savings › Subscriptions (SubscriptionsTab, shared verbatim) in BOTH real pages at phone
// and desktop width, on invented data: where it lives; the totals band and the Verizon line; Needs you
// with its buttons (stop reminding, keep, set to cancel, dismiss); the chips; a subscription opened;
// paid by others shown as $0 to you; the credit meters and coming up; the add form (a known service
// filled in, "someone else" asking who, save); an edit keeping the login unsent; no sideways scroll.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_PAGES_ROOT || process.env.VERA_ROOT || REPO;
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const wait = ms => new Promise(r => setTimeout(r, ms));
const APP = fs.readFileSync(path.join(ROOT, 'docs/app.js'), 'utf8'), LITE = fs.readFileSync(path.join(ROOT, 'docs/dashboard-lite.html'), 'utf8');
const START = '// ---- SubscriptionsTab (Home Front › Savings › Subscriptions) — SHARED VERBATIM', END = '// ---- /SubscriptionsTab ----';
const block = s => { const a = s.indexOf(START), b = s.indexOf(END); return a === -1 || b === -1 ? '' : s.slice(a, b + END.length); };
console.log('\nthe shared block and where it lives');
check('the list says which are on the Bills calendar, and which have no date yet', /tag\('📅 On the Bills calendar'\)/.test(APP) && /'No date yet: not on the calendar'/.test(APP));
check('both dashboards carry it, word for word', block(APP).length > 3000 && block(APP) === block(LITE));
check('Subscriptions is first in Home Front › Savings, in both', [APP, LITE].every(s => s.indexOf("{id:'savings',label:'Savings',icon:'💰',items:['subscriptions','coupons','giftcards','resell']}") !== -1));
check('the full dashboard offers and draws it', /\{id:'subscriptions',label:'📺 Subscriptions'\}/.test(APP) && /sub==='subscriptions'&&React\.createElement\(SubscriptionsTab,\{apiUrl:apiUrl,apiToken:apiToken\}\)/.test(APP));
check('…and the lite one', /\{ id:'subscriptions',\s+label:'📺 Subscriptions'\s+\}/.test(LITE) && /sub === 'subscriptions' && \(\s*<SubscriptionsTab apiUrl=\{apiUrl\} apiToken=\{apiToken\} \/>/.test(LITE));

const row = o => Object.assign({ category: 'Streaming', plan: '', includes: '', billing: 'Monthly', nextCharge: '', paidThrough: 'Card', card: '', perk: '', bill: '', paidBy: '', account: '', users: '', login: '',
  endKind: '', endDate: '', thenPrice: null, manageUrl: '', notes: '', status: 'Active', tellIfEnds: false, state: 'active', after: undefined, other: false, included: false, phone: false, counted: true,
  covered: 0, warn: '', perkName: '', perkCard: '', next: '' }, o, { priceNow: o.priceNow != null ? o.priceNow : o.price, monthly: o.monthly != null ? o.monthly : o.price, net: o.net != null ? o.net : (o.monthly != null ? o.monthly : o.price) - (o.covered || 0) });
const D = { ok: true, today: '2026-11-28', owner: true,
  rows: [
    row({ id: 'S1', service: 'Peacock', plan: 'Premium', includes: 'NBC next day, live sports', price: 10.99, card: 'AMEX Platinum', perk: 'CP-7', perkName: 'Streaming Credit', perkCard: 'AMEX Platinum', covered: 10.99, next: '2026-12-07', account: 'Ahmed', bill: 'Peacock Subscription', login: 'pat@example.test', manageUrl: 'https://example.test/peacock' }),
    row({ id: 'S2', service: 'Paramount+', price: 5.5, card: 'AMEX Platinum', perk: 'CP-7', perkName: 'Streaming Credit', covered: 5.5 }),
    row({ id: 'S3', service: 'Walmart+', category: 'Memberships', price: 12.95, card: 'AMEX Platinum', perk: 'CP-8', perkName: 'Walmart+ Credit', covered: 12.95 }),
    row({ id: 'S4', service: 'Netflix & HBO Max', price: 10, paidThrough: 'Verizon perk', phone: true, counted: false }),
    row({ id: 'S5', service: 'Amazon Prime', category: 'Memberships', price: 14.99, paidThrough: 'Someone else', paidBy: 'my brother', other: true, counted: false, tellIfEnds: true }),
    row({ id: 'S6', service: 'Apple TV+', price: 12.99, priceNow: 0, monthly: 0, net: 0, card: 'AMEX Gold', state: 'trial', endKind: 'Trial', endDate: '2026-12-01', after: 12.99, thenPrice: 12.99 }),
    row({ id: 'S7', service: 'Starz', price: 9.99, card: 'AMEX Gold', state: 'ending', endKind: 'Cancel', endDate: '2027-01-12', next: '2026-12-12' }),
    row({ id: 'S8', service: 'Old Thing', price: 3, state: 'ended', counted: false })],
  totals: { list: 39.43, covered: 29.44, pay: 9.99, yearly: 120, count: 5, others: 1, creditCount: 2, phone: 10, phoneCount: 1 },
  meters: [{ id: 'CP-7', perk: 'Streaming Credit', card: 'AMEX Platinum', credit: 25, used: 16.49, left: 8.51, subs: [{ service: 'Paramount+', covered: 5.5 }, { service: 'Peacock', covered: 10.99 }], quiet: false },
    { id: 'CP-19', perk: 'Disney Bundle Credit', card: 'AMEX Blue Cash Everyday', credit: 7, used: 0, left: 7, subs: [], quiet: false }],
  needs: [{ key: 'trial|S6|2026-12-01', sev: 'amber', icon: '⏳', subId: 'S6', title: 'Apple TV+ trial ends in 3 days', detail: 'Then $12.99 a month on AMEX Gold.', actions: ['keep', 'cancel'] },
    { key: 'unused|CP-19', sev: 'green', icon: '💡', perkId: 'CP-19', title: 'The AMEX Blue Cash Everyday Disney Bundle Credit ($7 a month) goes unused', detail: 'No subscription here…', actions: ['quiet'] },
    { key: 'left|CP-7', sev: 'green', icon: '💡', perkId: 'CP-7', title: '$8.51 a month of the AMEX Platinum Streaming Credit goes unused', detail: 'Peacock and Paramount+ use $16.49 of $25.' }],
  coming: [{ date: '2026-12-01', kind: 'trial', service: 'Apple TV+', amount: 12.99 }, { date: '2026-12-07', kind: 'charge', service: 'Peacock', amount: 10.99, covered: true }, { date: '2027-01-12', kind: 'ending', service: 'Starz', amount: 9.99 }],
  cards: ['AMEX Platinum', 'AMEX Gold', 'AMEX Blue Cash Everyday'], perks: [{ id: 'CP-7', card: 'AMEX Platinum', perk: 'Streaming Credit', monthly: 25 }, { id: 'CP-1', card: 'AMEX Gold', perk: 'Dining Credit', monthly: 10 }],
  bills: ['Peacock Subscription'], known: [{ name: 'Spotify', category: 'Streaming', includes: 'Ad-free music, offline downloads', url: 'https://www.spotify.com/account/' }],
  categories: ['Streaming', 'Software', 'News', 'Memberships', 'Other'], paid: ['Card', 'Verizon perk', 'Included', 'Someone else'] };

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
    await page.waitForFunction(() => typeof SubscriptionsTab === 'function', null, { timeout: 15000 }).catch(() => {});
    await page.evaluate(D => {
      window.__posts = []; window.__gets = 0;
      window.apiGet = (u, t, p) => { window.__gets++; return Promise.resolve(JSON.parse(JSON.stringify(p.action === 'subscriptions' ? D : { ok: false }))); };
      window.apiPost = (u, t, b) => { window.__posts.push(JSON.parse(JSON.stringify(b))); return Promise.resolve({ ok: true, id: b.id || 'S9' }); };
      document.querySelectorAll('#sbprobe').forEach(n => n.remove());
      const host = document.createElement('div'); host.id = 'sbprobe'; host.style.padding = '0 12px'; document.body.prepend(host);
      ReactDOM.createRoot(host).render(React.createElement(SubscriptionsTab, { apiUrl: 'https://vera.test/exec', apiToken: 't' }));
    }, D);
    await wait(400);
    const txt = s => page.$eval('#sbprobe ' + s, n => n.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');
    const clickText = (s, t) => page.$$eval('#sbprobe ' + s, (ns, t) => { const n = ns.find(x => x.innerText.replace(/\s+/g, ' ').trim().indexOf(t) === 0); if (n) n.click(); return !!n; }, t);
    const posts = () => page.evaluate(() => window.__posts.splice(0));
    const band = await txt('.sb-band');
    check(L + ': the band: list price, what credits cover, what you pay, a year', /List price \$39\.43\/mo 5 you pay for · 1 paid by others/.test(band) && /Card credits cover −\$29\.44 2 credits/.test(band) && /You pay \$9\.99\/mo \$120 a year/.test(band), band);
    check(L + ': Verizon perks said apart: in the phone bill, $0 to the Budget', /Plus \$10\/mo of 1 Verizon perk already in your phone bill: \$0 to the Budget, no bill reminders/.test(await txt('.sb-phone')));
    const needs = await txt('.sb-needs');
    check(L + ': Needs you · 3, in order', /^Needs you · 3 ⏳ Apple TV\+ trial ends in 3 days/i.test(needs) && /Disney Bundle Credit/.test(needs), needs);
    await clickText('.sb-need button', 'Stop reminding me'); await wait(150);
    let p = await posts();
    check(L + ': "Stop reminding me" quiets that credit', p.length === 1 && p[0].action === 'sub_dismiss' && p[0].key === 'unused|CP-19' && p[0].quietPerk === 'CP-19', JSON.stringify(p));
    await clickText('.sb-need button', 'Set to cancel'); await wait(150);
    p = await posts();
    check(L + ': "Set to cancel" on the trial ends it on its trial date', p.length === 1 && p[0].action === 'sub_end' && p[0].id === 'S6' && p[0].kind === 'Cancel' && p[0].date === '2026-12-01', JSON.stringify(p));
    await page.$$eval('#sbprobe .sb-need', ns => { const b = [...ns[2].querySelectorAll('button')].find(x => x.innerText.trim() === 'Dismiss'); b.click(); }); await wait(150);
    p = await posts();
    check(L + ': Dismiss hides one by its key', p.length === 1 && p[0].action === 'sub_dismiss' && p[0].key === 'left|CP-7' && !p[0].quietPerk);
    const chips = await page.$$eval('#sbprobe [aria-label="Show"] button', ns => ns.map(n => n.innerText.replace(/\s+/g, ' ').trim()));
    check(L + ': chips: All, the categories you have, Verizon perks, paid by others, ending soon, ended', JSON.stringify(chips) === JSON.stringify(['All 7', '📺 Streaming 4', '🛒 Memberships 1', '📱 Verizon perks 1', '🤝 Paid by others 1', 'Ending soon 2', 'Ended 1']), JSON.stringify(chips));
    const groups = await page.$$eval('#sbprobe .sb-group h3', ns => ns.map(n => n.innerText.trim()));
    check(L + ': groups: yours by category, then Verizon perks, then paid by others', JSON.stringify(groups.map(g => g.toLowerCase())) === JSON.stringify(['📺 streaming', '🛒 memberships', '📱 verizon plan perks', '🤝 paid by others']), JSON.stringify(groups));
    const list = await txt('.sb-list');
    check(L + ': Peacock covered in full: list crossed out, $0, the credit named', /Peacock Premium · NBC next day, live sports \$10\.99 \$0 a month 💳 Streaming Credit/.test(list), list.slice(0, 300));
    check(L + ': the Verizon perk shows its price “in the phone bill”', /Netflix & HBO Max \$10 in the phone bill 📱 Verizon perk/.test(list));
    check(L + ': your brother’s Prime: $0 to you, his price, “not in your totals”', /Amazon Prime \$0 to you \$14\.99 paid by my brother/.test(list) && /PAID BY OTHERS not in your totals|Paid by others not in your totals/i.test(list));
    check(L + ': the trial shows $0 then its price; set-to-cancel shows its end', /Apple TV\+ \$0 then \$12\.99 ⏳ Trial ends Dec 1/.test(list) && /Set to cancel · ends Jan 12/.test(list));
    check(L + ': the ended one is only under Ended', !/Old Thing/.test(list));
    await clickText('[aria-label="Show"] button', '📱 Verizon perks'); await wait(120);
    check(L + ': the Verizon chip shows only Verizon perks', (await page.$$eval('#sbprobe .sb-sub', ns => ns.length)) === 1 && /Netflix/.test(await txt('.sb-list')));
    await clickText('[aria-label="Show"] button', 'All'); await wait(120);
    await clickText('.sb-sub > button', 'Peacock'); await wait(120);
    const det = await txt('.sb-detail');
    check(L + ': opened: what’s included, how it’s paid, the credit marked used, the account, the login, the linked bill, manage link', /Paid through AMEX Platinum · Streaming Credit covers \$10\.99\/mo, marked used in Card Perks each month/.test(det) && /Login pat@example\.test/.test(det) && /Bills row Peacock Subscription \(linked\)/.test(det) && /Manage at the provider/.test(det), det);
    await clickText('.sb-detail button', 'Edit'); await wait(120);
    check(L + ': Edit opens the form filled in', /Edit Peacock/i.test(await txt('.sb-form')) && await page.$eval('#sbprobe .sb-form input[aria-label="Price"]', n => n.value) === '10.99');
    check(L + ': a credit pays it: no calendar box, it says which payment event lists it', /Listed in AMEX Platinum’s payment event on the Bills calendar, under its credit\./.test(await txt('.sb-form')) && !(await page.$('#sbprobe .sb-oncal')), await txt('.sb-incal'));
    check(L + ': “Next charge” is “Renews on”, with its hint (no date yet: no repeat line)', !!(await page.$('#sbprobe .sb-form input[aria-label="Renews on"]')) && /Renews on Enter the next one; VERA moves it forward\. Paid through/.test(await txt('.sb-form')), await txt('.sb-form'));
    await clickText('.sb-form button', 'Save'); await wait(150);
    p = await posts();
    check(L + ': saving an edit sends the row but never the login it didn’t show', p.length === 1 && p[0].action === 'sub_save' && p[0].id === 'S1' && p[0].perk === 'CP-7' && !('login' in p[0]), JSON.stringify(p));
    const meters = await txt('.sb-meters');
    check(L + ': meters: $16.49 of $25 with who uses it and what’s left; the Disney credit nothing uses', /AMEX Platinum · Streaming Credit \$16\.49 of \$25 Paramount\+ \$5\.50 · Peacock \$10\.99 · \$8\.51 unused/.test(meters) && /Disney Bundle Credit \$0 of \$7 Nothing here uses it/.test(meters), meters);
    check(L + ': coming up, by date', /Dec 1 ?Apple TV\+ trial ends · then \$12\.99 Dec 7 ?Peacock \$10\.99 · covered by a credit Jan 12 ?Starz ends \(you cancelled\)/.test(await txt('.sb-coming')), await txt('.sb-coming'));
    await clickText('.sb-list button', '＋ Add a subscription'); await wait(120);
    await page.fill('#sbprobe .sb-form input[aria-label="Service"]', 'Spotify'); await wait(80);
    check(L + ': a known service fills in what’s included and the manage link', await page.$eval('#sbprobe .sb-form input[aria-label="What’s included"]', n => n.value) === 'Ad-free music, offline downloads' && await page.$eval('#sbprobe .sb-form input[aria-label="Manage link"]', n => n.value) === 'https://www.spotify.com/account/');
    check(L + ': a new card subscription offers "Also add it to Bills", ticked', await page.$eval('#sbprobe .sb-form input[type="checkbox"]', n => n.checked));
    await page.selectOption('#sbprobe .sb-form select >> nth=4', 'none').catch(() => {}); await wait(80);
    check(L + ': separate on a card, no date yet: the calendar box is off and says why', await page.$eval('#sbprobe .sb-oncal input', n => n.disabled && !n.checked).catch(() => false) && /Add a Renews on date first: no date, no event\./.test(await txt('.sb-oncal')), await txt('.sb-oncal'));
    await page.fill('#sbprobe .sb-form input[aria-label="Renews on"]', '2027-01-04'); await wait(80);
    check(L + ': with a date: ticked, and says when', await page.$eval('#sbprobe .sb-oncal input', n => !n.disabled && n.checked).catch(() => false) && /An all-day event on the 4th of every month\./.test(await txt('.sb-oncal')), await txt('.sb-oncal'));
    await page.selectOption('#sbprobe .sb-form select >> nth=2', 'Someone else'); await wait(80);
    check(L + ': "Someone else pays" asks who, offers "Tell me if it ends", and drops the card and Bills', !!(await page.$('#sbprobe .sb-form input[aria-label="Who pays"]')) && /Tell me if it ends/.test(await txt('.sb-form')) && !/Also add it to Bills/.test(await txt('.sb-form')) && /in no total/.test(await txt('.sb-form')));
    await page.fill('#sbprobe .sb-form input[aria-label="Who pays"]', 'my brother');
    await page.fill('#sbprobe .sb-form input[aria-label="Price"]', '11.99');
    await clickText('.sb-form button', 'Add Spotify'); await wait(150);
    p = await posts();
    check(L + ': Add sends it', p.length === 1 && p[0].action === 'sub_save' && p[0].service === 'Spotify' && p[0].paidThrough === 'Someone else' && p[0].paidBy === 'my brother' && p[0].price === '11.99' && !p[0].id, JSON.stringify(p));
    check(L + ': no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
    check(L + ': no page errors', errs.length === 0, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
