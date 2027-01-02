// A trip's People to tell (TripTellBox) in the full dashboard at phone and desktop width, on invented
// notes: each note with its day and names (matched, pick one of two, not in People), adding a note
// (when buttons, a date only for "on a date"), picking between two people, ticking, "+ Add to People"
// opening the usual People form with the name filled in, the save messages, and no sideways scroll.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_PAGES_ROOT || process.env.VERA_ROOT || REPO;

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const wait = ms => new Promise(r => setTimeout(r, ms));

const NOTES = { ok: true, notes: [
  { id: 'TT-1', note: 'tell Sarah, Peter and Mike I’m in town', when: 'land', whenText: 'When I land', date: '', due: '2027-03-11', done: false, names: [
    { text: 'Sarah', status: 'matched', person: { id: 'P1', name: 'Sarah Lind', phone: '555-0142' } },
    { text: 'Peter', status: 'matched', person: { id: 'P2', name: 'Peter Osei', phone: '' } },
    { text: 'Mike', status: 'ambiguous', options: [{ id: 'P3', name: 'Mike Tan' }, { id: 'P4', name: 'Mike Alvarez' }] }] },
  { id: 'TT-2', note: 'let Jo know I land Thursday', when: 'few', whenText: 'A few days before', date: '', due: '2027-03-08', done: false, names: [{ text: 'Jo', status: 'unmatched' }, { text: 'Sarah Nader', status: 'unmatched', maybe: [{ id: 'P1', name: 'Sarah Lind' }] }] },
  { id: 'TT-3', note: 'ask Dana about dinner', when: 'week', whenText: 'A week before', date: '', due: '2027-03-04', done: true, names: [] }] };

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  for (const width of [390, 1280]) {
    const L = 'full ' + width;
    console.log('\nfull dashboard @ ' + width + 'px');
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    page.on('dialog', d => d.accept());
    await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof TripTellBox === 'function', null, { timeout: 15000 }).catch(() => {});
    await page.evaluate(NOTES => {
      window.__posts = []; window.__gets = [];
      window.apiGet = (u, t, p) => { window.__gets.push(p); return Promise.resolve(JSON.parse(JSON.stringify(NOTES))); };
      window.apiPost = (u, t, b) => { window.__posts.push(JSON.parse(JSON.stringify(b))); return Promise.resolve({ ok: true, saved: b.action === 'trip_tell_add_person' ? 'Added Jo to People with their number.' : 'Saved. “x” will be a flag on Mon Mar 8.' }); };
      const host = document.createElement('div'); host.id = 'ttprobe'; host.style.padding = '0 12px'; document.body.prepend(host);
      ReactDOM.createRoot(host).render(React.createElement(TripTellBox, { trip: { tripId: 'TRIP-1', tripKey: '2027-03-11|Lakeview Weekend', label: 'Lakeview Weekend' }, apiUrl: 'x', apiToken: 't' }));
    }, NOTES);
    await wait(350);
    const txt = sel => page.$eval('#ttprobe ' + sel, n => n.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');
    const click = sel => page.evaluate(sel => { const n = document.querySelector('#ttprobe ' + sel); if (n) n.click(); return !!n; }, sel);
    check(L + ': it reads this trip’s notes by ID and key', JSON.stringify(await page.evaluate(() => window.__gets[0])) === JSON.stringify({ action: 'trip_tell', tripId: 'TRIP-1', tripKey: '2027-03-11|Lakeview Weekend' }));
    const items = await page.$$eval('#ttprobe .tt-item', ns => ns.map(n => n.innerText.replace(/\s+/g, ' ').trim()));
    check(L + ': each note with its day', items.length === 3 && /When I land · Thu Mar 11/.test(items[0]) && /A few days before · Mon Mar 8/.test(items[1]), JSON.stringify(items));
    check(L + ': names: a number ✓, no number, pick one of two', /Sarah Lind ✓/.test(items[0]) && /Peter Osei · no number/.test(items[0]) && /Mike: 2 in People, pick one/.test(items[0]), items[0]);
    check(L + ': a name not in People offers + Add to People', /Jo/.test(items[1]) && /\+ Add to People/.test(items[1]));
    check(L + ': a full name not in People shows whole, with Add and “or Sarah Lind?”', /Sarah Nader/.test(items[1]) && /or Sarah Lind\?/.test(items[1]) && !/Nader \+ Add/.test(items[0]), items[1]);
    check(L + ': a done note is ticked and struck through', await page.$eval('#ttprobe .tt-done .tt-tick', n => n.checked) && /line-through/.test(await page.$eval('#ttprobe .tt-done span', n => n.style.textDecoration)));
    check(L + ': it says only you see these', /the shared itinerary leaves them out/.test(await txt('.tt-box')));
    // pick between the two Mikes
    await page.selectOption('#ttprobe .tt-pick', 'P4'); await wait(150);
    let posts = await page.evaluate(() => window.__posts);
    check(L + ': picking a Mike saves it on the note, keeping the others', posts[0] && posts[0].action === 'trip_tell_save' && posts[0].id === 'TT-1' && JSON.stringify(posts[0].picks) === JSON.stringify({ Sarah: 'P1', Peter: 'P2', Mike: 'P4' }), JSON.stringify(posts[0]));
    await page.evaluate(() => document.querySelector('#ttprobe .tt-maybe').click()); await wait(150);
    posts = await page.evaluate(() => window.__posts);
    check(L + ': “or Sarah Lind?” saves that pick on the note', posts[1] && posts[1].action === 'trip_tell_save' && posts[1].id === 'TT-2' && JSON.stringify(posts[1].picks) === JSON.stringify({ 'Sarah Nader': 'P1' }), JSON.stringify(posts[1]));
    posts.splice(1, 1); await page.evaluate(() => window.__posts.splice(1, 1));
    // tick
    await page.evaluate(() => document.querySelector('#ttprobe .tt-item .tt-tick').click()); await wait(150);
    posts = await page.evaluate(() => window.__posts);
    check(L + ': ticking sends done', posts[1] && posts[1].action === 'trip_tell_done' && posts[1].id === 'TT-1' && posts[1].done === true, JSON.stringify(posts[1]));
    // add a note
    await click('.tt-add'); await wait(100);
    await page.fill('#ttprobe .tt-note', 'tell Dana I’m around'); await wait(40);
    check(L + ': no date field unless “on a date”', await page.$('#ttprobe .tt-date') === null);
    await click('.tt-when-date'); await wait(60);
    check(L + ': …“on a date” asks for it and waits for it', await page.$('#ttprobe .tt-date') !== null && await page.$eval('#ttprobe .tt-save', n => n.disabled));
    await click('.tt-when-week'); await wait(60);
    await click('.tt-save'); await wait(150);
    posts = await page.evaluate(() => window.__posts);
    const last = posts[posts.length - 1];
    check(L + ': + Add sends the note with the trip and when', last.action === 'trip_tell_save' && last.tripId === 'TRIP-1' && last.tripKey === '2027-03-11|Lakeview Weekend' && last.note === 'tell Dana I’m around' && last.when === 'week' && !last.id, JSON.stringify(last));
    check(L + ': …and says when the flag comes', /will be a flag on Mon Mar 8/.test(await txt('.tt-msg')));
    // + Add to People
    await click('.tt-addperson'); await wait(150);
    const nameVal = await page.evaluate(() => { const inp = Array.from(document.querySelectorAll('input')).find(i => i.value === 'Jo'); return inp ? inp.value : ''; });
    check(L + ': + Add to People opens the People form with the name filled in', /Add person/.test(await page.evaluate(() => document.body.innerText)) && nameVal === 'Jo');
    await page.evaluate(() => Array.from(document.querySelectorAll('button')).find(b => /^Save$/.test(b.textContent.trim())).click()); await wait(200);
    posts = await page.evaluate(() => window.__posts);
    const ap = posts[posts.length - 1];
    check(L + ': …and Save adds them to People, then says so', ap.action === 'trip_tell_add_person' && ap.name === 'Jo' && /Added Jo to People/.test(await txt('.tt-msg')), JSON.stringify(ap));
    check(L + ': buttons big enough to tap', await page.$$eval('#ttprobe .tt-tick, #ttprobe .tt-add, #ttprobe .tt-edit', ns => ns.every(n => n.getBoundingClientRect().height >= 20)));
    check(L + ': no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
    check(L + ': no page errors', errs.length === 0, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
