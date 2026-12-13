// Getting to the airport in the browser, both dashboards at phone and desktop widths: the card in the
// REAL TripSummaryView (verdict, bars with the Uber Cash stripe, break-even, factors, fare source, the
// three-way choice saving, the reserve link, Dropped off with who), the reserve line in Needs
// attention, a receipt upload, and the travel-day panel (the reservation on the day you leave; where
// you parked first on the day you're back; Got the car). Everything here is invented.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const wait = ms => new Promise(r => setTimeout(r, ms));
const APP = fs.readFileSync(path.join(ROOT, 'docs/app.js'), 'utf8'), LITE = fs.readFileSync(path.join(ROOT, 'docs/dashboard-lite.html'), 'utf8');
const block = s => { const a = s.indexOf('// ---- TripSummaryView (itinerary redesign)'), b = s.indexOf('// ---- /TripSummaryView ----'); return a === -1 || b === -1 ? '' : s.slice(a, b); };
check('the card lives in the shared trip summary block, word for word in both', /function TsAirportRide\(/.test(block(APP)) && /function ArTravelDay\(/.test(block(APP)) && block(APP) === block(LITE));
check('the travel-day box mounts it in both', [APP, LITE].every(s => s.indexOf("typeof ArTravelDay==='function'&&React.createElement(ArTravelDay,{trip:trip,day:displayDay,apiUrl:apiUrl,apiToken:apiToken})") !== -1));

const iso = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const OUT = iso(5), BACK = iso(9);
const TRIP = { tripKey: OUT + '|Denver', tripId: 'TR-9', label: 'Denver', startDate: OUT, endDate: BACK };
const ITEMS = [{ id: 'f1', type: 'flight', title: 'UA 1 · IAD → DEN', date: OUT, startTime: '07:30', endTime: '09:40', location: 'IAD', metadata: '{}' },
  { id: 'h1', type: 'hotel', title: 'Hotel', date: OUT, location: 'Denver, CO', metadata: JSON.stringify({ checkoutDate: BACK }) },
  { id: 'f2', type: 'flight', title: 'UA 2 · DEN → IAD', date: BACK, startTime: '12:00', endTime: '18:15', location: 'DEN', metadata: '{}' }];
const AR = (o) => Object.assign({ ok: true, key: 'TR-9', applies: true, spot: null,
  legs: { airport: 'IAD', outDate: OUT, outTime: '07:30', backDate: BACK, backTime: '18:15', days: 4 },
  cfg: { airport: 'IAD', rate: 21, lot: 'Garage 1/2', book: 'https://reserve.flydulles.com/book/IAD/Parking?parkingCmd=collectParkingDetails', site: 'reserve.flydulles.com (official IAD booking)' },
  result: { verdict: 'close', park: 84, uberList: 115.9, uber: 90.9, cashUsed: 25, each: 57.95, back: 57.95, breakEven: 54, title: 'Close call: park unless the Uber is under $54 a leg',
    why: 'IAD Garage 1/2 is about $84; two Ubers are about $91 after Uber Cash.', factors: [{ lean: 'uber', text: 'Snow is forecast: no clearing the car after the flight.' }, { lean: 'none', text: 'Just you: an UberX is fine.' }] },
  fareSource: 'From your Uber ride to IAD on Nov 6 ($57.95). One ride so far, so it firms up as more come in.', cash: 25, choice: null, res: null,
  rateCheck: { at: iso(-1), ok: true, note: 'Rate unchanged at $21/day.' }, reserveBy: iso(-2), moved: '' }, o || {});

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
    await page.waitForFunction(() => typeof TripSummaryView === 'function' && typeof ArTravelDay === 'function', null, { timeout: 15000 }).catch(() => {});
    const mount = (comp, props, ar) => page.evaluate(([comp, props, ar]) => {
      window.__posts = window.__posts || []; window.__gets = []; window.__ar = ar;
      window.apiGet = (u, t, p) => { window.__gets.push(p.action);
        if (p.action === 'airport_ride') return Promise.resolve(JSON.parse(JSON.stringify(window.__ar)));
        if (p.action === 'ar_spot_photo') return Promise.resolve({ ok: true, dataUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' });
        return Promise.resolve({ ok: false }); };
      window.apiPost = (u, t, b) => { window.__posts.push(JSON.parse(JSON.stringify(b)));
        if (b.action === 'ar_choice') window.__ar.choice = b.mode ? { mode: b.mode, who: b.who || '' } : null;
        if (b.action === 'ar_spot_clear') window.__ar.spot = null;
        if (b.action === 'ar_read_receipt') return Promise.resolve({ ok: true, read: 3, added: 1, skipped: 2, note: 'Rides before May 1 or not to an airport were left out.' });
        return Promise.resolve({ ok: true }); };
      document.querySelectorAll('#arprobe').forEach(n => n.remove());
      const host = document.createElement('div'); host.id = 'arprobe'; host.style.padding = '0 12px'; document.body.prepend(host);
      ReactDOM.createRoot(host).render(React.createElement(window[comp], Object.assign({ apiUrl: 'https://vera.test/exec', apiToken: 't' }, props)));
    }, [comp, props, ar]);
    const txt = s => page.$eval('#arprobe ' + s, n => n.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');
    const click = s => page.$eval('#arprobe ' + s, n => n.click());

    // ---- the trip summary card
    await mount('TripSummaryView', { trip: { tripKey: TRIP.tripKey, tripId: TRIP.tripId, label: TRIP.label, startDate: OUT, endDate: BACK }, items: ITEMS, legs: [], meta: {} }, AR());
    await wait(500);
    const card = await txt('.ts-airport');
    check(L + ': the card shows in the trip summary', /Getting to the airport · IAD/i.test(card), card.slice(0, 120));
    check(L + ': close call with the threshold, and why', /Close call: park unless the Uber is under \$54 a leg/.test(card) && /Garage 1\/2 is about \$84; two Ubers are about \$91 after Uber Cash/.test(card));
    check(L + ': both bars with their sums; the Uber Cash striped', /Park \$84/.test(card) && /Uber \$91/.test(card) && /\$21\/day × 4 days/.test(card) && /less \$25 Uber Cash/.test(card));
    check(L + ': the break-even line', /Take the Uber only if each leg is under \$54\./.test(await txt('.ar-be')));
    check(L + ': factors with their lean', /→ Uber Snow is forecast/.test(card) && /neutral Just you/.test(card));
    check(L + ': where the fare came from and the rates check', /From your Uber ride to IAD on Nov 6/.test(card) && /Rate unchanged at \$21\/day/.test(card));
    check(L + ': VERA suggests Drive & park on a close call; nothing chosen yet', /VERA suggests/.test(await txt('.ar-pick-park')) && (await page.$$eval('#arprobe .ar-pick[aria-pressed="true"]', n => n.length)) === 0);
    check(L + ': no Needs attention line before you choose (a close call)', !/Reserve parking/.test(await txt('section[aria-label="Needs attention"]')));
    await click('.ar-pick-park'); await wait(300);
    let last = await page.evaluate(() => window.__posts[window.__posts.length - 1]);
    check(L + ': Drive & park saves the choice on the trip', last.action === 'ar_choice' && last.mode === 'park' && last.tripId === 'TR-9' && last.back === BACK, JSON.stringify(last));
    check(L + ': …the card reloads and shows it chosen', (await page.$eval('#arprobe .ar-pick-park', n => n.getAttribute('aria-pressed'))) === 'true');
    const book = await page.$eval('#arprobe .ar-book', n => ({ href: n.href, target: n.target, rel: n.rel, text: n.innerText })).catch(() => null);
    check(L + ': the official reserve link opens in a new tab', book && /reserve\.flydulles\.com\/book\/IAD\/Parking/.test(book.href) && book.target === '_blank' && /noopener/.test(book.rel) && /Reserve at IAD Garage 1\/2/.test(book.text), JSON.stringify(book));
    check(L + ': …and Needs attention says reserve by', /Reserve parking at IAD Garage 1\/2 by/.test(await txt('section[aria-label="Needs attention"]')) && /clears when the confirmation email arrives/.test(await txt('section[aria-label="Needs attention"]')));
    await click('.ar-pick-dropoff'); await wait(300);
    check(L + ': Dropped off: no reminder, an optional who', /Someone is dropping you off/.test(await txt('.ar-who')) && !(await page.$('#arprobe .ar-book')));
    await page.fill('#arprobe .ar-who input', 'Victoria'); await page.$eval('#arprobe .ar-who', f => f.requestSubmit()); await wait(300);
    last = await page.evaluate(() => window.__posts[window.__posts.length - 1]);
    check(L + ': …who is saved with it', last.action === 'ar_choice' && last.mode === 'dropoff' && last.who === 'Victoria', JSON.stringify(last));
    await click('.ar-pick-dropoff'); await wait(300);
    check(L + ': tapping the chosen one again clears it', (await page.evaluate(() => window.__posts[window.__posts.length - 1])).mode === '');
    const fileOk = await page.$('#arprobe .ar-receipt input[type=file]');
    if (fileOk) { await fileOk.setInputFiles({ name: 'uber.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 fake') }); await wait(500); }
    last = await page.evaluate(() => window.__posts.filter(p => p.action === 'ar_read_receipt').pop());
    check(L + ': a receipt PDF is sent to be read', last && last.imageMimeType === 'application/pdf' && last.imageBase64.length > 0);
    check(L + ': …and says what it learned', /Learned 1 ride/.test(await txt('.ar-msg')) && /left out/.test(await txt('.ar-msg')));
    check(L + ': no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));

    // a trip whose card doesn't apply shows nothing
    await mount('TripSummaryView', { trip: { tripKey: 'x|Other', label: 'Other', startDate: OUT, endDate: BACK }, items: ITEMS, legs: [], meta: {} }, { ok: true, applies: false, key: 'x', spot: null });
    await wait(400);
    check(L + ': DCA out and IAD back (no card from the server): nothing shown', !(await page.$('#arprobe .ts-airport')));

    // ---- the travel-day box
    const RES = { conf: 'IAD-3HX9WP', lot: 'Garage 2', entry: OUT + ' 05:30', exit: BACK + ' 20:00', cancel: 'Free to cancel until 1 hour before entry', paid: 84, from: 'Nov 28' };
    await mount('ArTravelDay', { trip: TRIP, day: OUT }, AR({ choice: { mode: 'park' }, res: RES }));
    await wait(400);
    let box = await txt('.ar-travelday');
    check(L + ': day you leave: the reservation first', /Your parking · IAD/i.test(box) && /IAD-3HX9WP/.test(box) && /Free to cancel/.test(box) && box.toLowerCase().indexOf('your parking') < box.indexOf('Where you parked'), box.slice(0, 200));
    check(L + ': …the tab says which day', (await page.$eval('#arprobe .ar-day-out', n => n.getAttribute('aria-pressed'))) === 'true');
    await page.fill('#arprobe .ar-spot-text', 'Level 3, row F'); await click('.ar-spot form button[type=submit]'); await wait(300);
    last = await page.evaluate(() => window.__posts[window.__posts.length - 1]);
    check(L + ': where you parked is saved on the trip', last.action === 'ar_spot' && last.text === 'Level 3, row F' && last.tripId === 'TR-9' && last.back === BACK, JSON.stringify(last));
    await mount('ArTravelDay', { trip: TRIP, day: BACK }, AR({ choice: { mode: 'park' }, res: RES, spot: { text: 'Level 3, row F', at: OUT, photo: true } }));
    await wait(500);
    box = await txt('.ar-travelday');
    check(L + ': day you\'re back: where you parked comes first, with the photo', box.indexOf('Where you parked') < box.toLowerCase().indexOf('your parking') && /Level 3, row F/.test(box) && !!(await page.$('#arprobe .ar-spot img')), box.slice(0, 200));
    check(L + ': …highlighted', /201, 168, 76/.test(await page.$eval('#arprobe .ar-spot', n => getComputedStyle(n).borderColor)));
    await click('.ar-spot-clear'); await wait(300);
    check(L + ': Got the car clears it', (await page.evaluate(() => window.__posts[window.__posts.length - 1])).action === 'ar_spot_clear' && !/Got the car/.test(await txt('.ar-travelday')));
    await mount('ArTravelDay', { trip: TRIP, day: iso(7) }, AR({ choice: { mode: 'uber' } }));
    await wait(400);
    check(L + ': a day in the middle of the trip, with Uber chosen: no panel', !(await page.$('#arprobe .ar-travelday')));
    await mount('ArTravelDay', { trip: TRIP, day: OUT }, AR({ choice: { mode: 'uber' } }));
    await wait(400);
    check(L + ': the day you leave, taking an Uber: no “where you parked” box', !(await page.$('#arprobe .ar-spot')));
    await mount('ArTravelDay', { trip: { tripKey: 'x|Road Trip', label: 'Road Trip', startDate: OUT, endDate: BACK }, day: OUT }, { ok: true, applies: false, key: 'x', spot: null });
    await wait(400);
    check(L + ': a road trip (no flight from home): no “where you parked” box, the day you leave or the day you’re back', !(await page.$('#arprobe .ar-travelday')));
    await mount('ArTravelDay', { trip: Object.assign({}, TRIP, { tripId: 'TR-10' }), day: BACK }, { ok: true, applies: false, key: 'TR-10', spot: { text: 'Hertz lot, row 12', at: OUT, photo: false } });
    await wait(400);
    check(L + ': a rental (no airport card): where you parked still shows', /Hertz lot, row 12/.test(await txt('.ar-travelday')) && !/Your parking/i.test(await txt('.ar-travelday')));
    check(L + ': no sideways scroll in the travel-day box', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    check(L + ': no page errors', errs.length === 0, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
