// #261 / #262 in the browser, on one phone (one storage): the owner's version pill on both
// dashboards (Full, Lite, Guest preview › pick a guest), switching keeps the sign-in and is
// remembered; Victoria (Lite) gets no pill; a Full person on Lite and a guest anywhere are sent
// to their own version; People & access grouped Full / Lite / Guests with Add a guest, Text the
// link, End now, Renew; and docs/guest.html: the link signs in, House · Jobs · Stay, a tick
// counts, an ended link says so, the owner's preview never ticks. Invented names and codes.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const LITE = read('docs/dashboard-lite.html'), IDX = read('docs/index.html'), GUEST = read('docs/guest.html');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;

const WHO = {
  'OWNER-TOKEN': { ok: true, name: 'Ahmed', owner: true, view: 'full', canSwitch: true, hidden: [] },
  'VICK-CODE-0001': { ok: true, name: 'Victoria', owner: false, view: 'lite', canSwitch: false, hidden: [] },
  'KITT-CODE-0001': { ok: true, name: 'Kit', owner: false, view: 'full', canSwitch: false, hidden: [] },
  'GUES-CODE-0001': { ok: true, name: 'Sitter – Dec trip', owner: false, view: 'guest', canSwitch: false, hidden: [] },
};
const GUESTS = [
  { name: 'Sitter – Dec trip', owner: false, view: 'guest', codes: 1, lastSeen: '', visible: 0, total: 0, from: '2026-12-14', ends: '2030-12-23', ended: false, sees: ['house', 'jobs', 'stay'], jobs: ['Take in the parcel'], code: 'GUES-CODE-0001' },
  { name: 'Mum’s visit', owner: false, view: 'guest', codes: 1, lastSeen: '', visible: 0, total: 0, from: '2026-11-20', ends: '2026-11-30', ended: true, sees: ['stay'], jobs: [], code: 'MUMS-CODE-0001' }];
const PAGE = {
  ok: true, name: 'Sitter – Dec trip', from: '2026-12-14', ends: '2030-12-23', ended: false, preview: false, owner: 'Ahmed',
  shows: { house: true, wifi: true, how: true, call: true, jobs: true, stay: true },
  house: { wifi: [{ label: 'Network', value: 'HomeNet' }, { label: 'Password', value: 'hunter22' }], how: [{ label: 'Thermostat', value: 'Hall, 68', notes: 'Eco at night' }], call: [{ label: 'Vet', value: '555 010 2030' }] },
  jobs: [{ id: 'ch1', text: 'Feed the cat', when: 'Daily', done: true, by: 'Ahmed', mine: false }, { id: 'gj1', text: 'Take in the parcel', when: '', done: false, by: '', mine: true }],
  stay: [{ label: 'Room', value: 'Upstairs, left' }, { label: 'Parking', value: 'Driveway' }] };

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const vendor = {
    'react.production.min.js': read('docs/react.min.js'), 'react-dom.production.min.js': read('docs/react-dom.min.js'),
    'babel.min.js': fs.readFileSync(require.resolve('@babel/standalone/babel.min.js'), 'utf8'),
  };
  const ctx = await browser.newContext({ viewport: { width: 390, height: 900 } });
  const sent = [];
  let people = [{ name: 'Ahmed', owner: true, view: 'full', codes: 0, lastSeen: '', visible: 70, total: 70 }, { name: 'Victoria', owner: false, view: 'lite', codes: 2, lastSeen: '', visible: 41, total: 41 }].concat(GUESTS.map(g => Object.assign({}, g)));
  let ended = false;
  await ctx.route('**/*', route => {
    const req = route.request(), u = req.url();
    for (const n of Object.keys(vendor)) if (u.includes(n)) return route.fulfill({ contentType: 'application/javascript', body: vendor[n] });
    if (u.indexOf('/exec') !== -1) {
      const p = new URL(u).searchParams; let a = p.get('action'), body = null; const tok = p.get('token');
      if (req.method() === 'POST') { try { body = JSON.parse(req.postData() || '{}'); a = body.action; } catch (e) {} }
      sent.push({ a, tok, p: Object.fromEntries(p.entries()), body });
      const out = x => route.fulfill({ contentType: 'application/json', body: J(x) });
      if (a === 'whoami') return out(WHO[tok] || { ok: false, error: 'Unauthorized' });
      if (a === 'people_list') return out({ ok: true, people, access: { rows: 70, listSaved: true, split: true } });
      if (a === 'get_chores') return out({ ok: true, chores: [{ ID: 'ch1', Chore: 'Feed the cat', Cadence: 'Daily', 'For Sitter': true }, { ID: 'ch2', Chore: 'Bins', Cadence: 'Weekly', 'For Sitter': 'TRUE' }, { ID: 'ch3', Chore: 'Bills', Cadence: 'Monthly', 'For Sitter': '' }] });
      if (a === 'people_add_guest') { people = people.concat([{ name: body.name, owner: false, view: 'guest', codes: 1, from: body.from, ends: body.ends, ended: false, sees: body.sees, jobs: body.jobs, code: 'NEWG-CODE-0001' }]); return out({ ok: true, name: body.name, code: 'NEWG-CODE-0001' }); }
      if (a === 'people_end') { people = people.map(x => x.name === body.name ? Object.assign({}, x, { ended: true }) : x); return out({ ok: true }); }
      if (a === 'people_guest_update') { people = people.map(x => x.name === body.name ? Object.assign({}, x, { ends: body.ends, ended: false, sees: body.sees, jobs: body.jobs }) : x); return out({ ok: true }); }
      if (a === 'guest_home') {
        if (ended) return out({ ok: true, name: 'Sitter – Dec trip', ended: true, owner: 'Ahmed' });
        if (tok === 'OWNER-TOKEN' && p.get('as')) return out(Object.assign({}, PAGE, { preview: true, name: p.get('as') }));
        if (tok === 'GUES-CODE-0001') return out(PAGE);
        return out({ ok: false, error: tok === 'VICK-CODE-0001' ? 'Guests only' : 'Unauthorized' });
      }
      if (a === 'guest_tick') return out(tok === 'GUES-CODE-0001' ? { ok: true, id: p.get('id'), done: p.get('done') === 'true' } : { ok: false, error: 'Previewing: nothing you tick here counts' });
      return out({ ok: true });
    }
    if (/dashboard-lite\.html/.test(u)) return route.fulfill({ contentType: 'text/html', body: LITE });
    if (/guest\.html/.test(u)) return route.fulfill({ contentType: 'text/html', body: GUEST });
    if (u.startsWith('https://vera.test/')) return route.fulfill({ contentType: 'text/html', body: IDX });
    return route.fulfill({ contentType: 'application/json', body: '{"ok":false}' });
  });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  page.on('dialog', d => d.accept());
  await page.goto('https://vera.test/blank-start', { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('vera_url', 'https://vera.test/exec'); localStorage.setItem('vera_token', 'OWNER-TOKEN'); localStorage.setItem('vera_install_tip_done', '1'); });
  const ls = k => page.evaluate(k => localStorage.getItem(k), k);
  const txt = sel => page.$eval(sel, n => n.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');
  const noSideways = async () => (await page.evaluate(() => document.documentElement.scrollWidth)) <= 390;

  console.log('\nThe owner on Full: the pill');
  await page.goto('https://vera.test/', { waitUntil: 'networkidle' });
  await page.waitForSelector('.vv-pill', { timeout: 15000 }).catch(() => {});
  check('a "Full ▾" pill in the header', (await txt('.header .vv-pill')) === 'Full ▾');
  check('whoami is asked as Full', sent.some(s => s.a === 'whoami' && s.p.dash === 'full'));
  await page.click('.vv-pill');
  const items = await page.$$eval('.vv-menu .vv-item', ns => ns.map(n => n.innerText.replace(/\s+/g, ' ').trim()));
  check('the menu: Full (ticked), Lite, Guest preview', items.length === 3 && /^✓ Full Everything/.test(items[0]) && /^Lite The everyday/.test(items[1]) && /^Guest preview .*pick which guest/.test(items[2]), J(items));
  check('…and the menu fits the phone', await noSideways());
  await page.click('.vv-menu .vv-preview');
  await page.waitForSelector('.vv-menu .vv-guest', { timeout: 5000 }).catch(() => {});
  const gl = await page.$$eval('.vv-menu .vv-guest', ns => ns.map(n => n.innerText.replace(/\s+/g, ' ').trim()));
  check('Guest preview: pick which guest, each with what they see, until when, Active or Ended', gl.length === 2 && /Sitter – Dec trip House · Jobs · Stay · until 2030-12-23 Active/.test(gl[0]) && /Mum’s visit Stay · ended 2026-11-30 Ended/.test(gl[1]), J(gl));
  await page.click('.vv-menu .vv-guest:has-text("Sitter")');
  await page.waitForURL(/guest\.html/, { timeout: 8000 }).catch(() => {});
  await page.waitForSelector('.banner', { timeout: 8000 }).catch(() => {});
  check('…opens that guest’s page as a preview, signed in as the owner', /guest\.html\?as=Sitter/.test(page.url()) && /Previewing as Sitter – Dec trip\. Nothing you tick here counts\./.test(await txt('.banner')) && sent.some(s => s.a === 'guest_home' && s.tok === 'OWNER-TOKEN' && s.p.as === 'Sitter – Dec trip'), page.url());
  check('…the boxes can’t be ticked in a preview', (await page.$$eval('.job input', ns => ns.every(n => n.disabled))) && (await page.$$('.job input')).length === 2);
  check('…the guest page has no sign-in of its own after a preview', (await ls('vera_token_guest')) === null);
  await page.click('.banner .gp-back');
  await page.waitForURL(/vera\.test\/(index\.html)?$/, { timeout: 8000 }).catch(() => {});
  await page.waitForSelector('.vv-pill', { timeout: 15000 }).catch(() => {});
  check('"Back to Full" returns to the full dashboard', /vera\.test\/(index\.html)?$/.test(page.url()) && (await txt('.header .vv-pill')) === 'Full ▾', page.url());

  console.log('\nSwitching to Lite: same sign-in, remembered');
  await page.click('.vv-pill'); await page.click('.vv-menu .vv-lite');
  await page.waitForURL(/dashboard-lite\.html/, { timeout: 8000 }).catch(() => {});
  await page.waitForSelector('.vv-pill', { timeout: 20000 }).catch(() => {});
  check('Lite opens, signed in as the owner (the code carried over), with a "Lite ▾" pill', /dashboard-lite\.html/.test(page.url()) && (await ls('vera_token_lite')) === 'OWNER-TOKEN' && (await txt('.header .vv-pill')) === 'Lite ▾', page.url());
  check('…and lite asks whoami as Lite', sent.some(s => s.a === 'whoami' && s.p.dash === 'lite'));
  check('…remembered on this device', (await ls('vera_home_version')) === 'lite');
  await page.goto('https://vera.test/', { waitUntil: 'domcontentloaded' });
  await page.waitForURL(/dashboard-lite\.html/, { timeout: 8000 }).catch(() => {});
  check('opening Full now goes to Lite (Lite is the owner’s home here)', /dashboard-lite\.html/.test(page.url()), page.url());
  await page.waitForSelector('.vv-pill', { timeout: 20000 }).catch(() => {});
  await page.click('.vv-pill'); await page.click('.vv-menu .vv-full');
  await page.waitForURL(/vera\.test\/index\.html$/, { timeout: 8000 }).catch(() => {});
  await page.waitForSelector('.vv-pill', { timeout: 15000 }).catch(() => {});
  check('switching back to Full stays on Full', /index\.html$/.test(page.url()) && (await ls('vera_home_version')) === 'full' && (await txt('.header .vv-pill')) === 'Full ▾', page.url());

  console.log('\nEveryone else stays on their own version');
  await page.evaluate(() => localStorage.setItem('vera_token_lite', 'VICK-CODE-0001'));
  await page.goto('https://vera.test/dashboard-lite.html', { waitUntil: 'networkidle' });
  await page.waitForSelector('.lite-bar', { timeout: 20000 }).catch(() => {}); await page.waitForTimeout(800);
  check('Victoria on Lite: no pill, no switch', (await page.$('.vv-pill')) === null && /dashboard-lite\.html/.test(page.url()));
  await page.evaluate(() => { localStorage.setItem('vera_token', 'KITT-CODE-0001'); localStorage.setItem('vera_home_version', 'lite'); });
  await page.goto('https://vera.test/', { waitUntil: 'networkidle' }); await page.waitForTimeout(1200);
  check('Kit (Full) on Full: no pill, and a remembered Lite home doesn’t move them', (await page.$('.vv-pill')) === null && !/dashboard-lite|guest/.test(page.url()), page.url());
  await page.evaluate(() => { localStorage.setItem('vera_token', 'OWNER-TOKEN'); localStorage.setItem('vera_home_version', 'full'); });
  await page.evaluate(() => localStorage.setItem('vera_token_lite', 'KITT-CODE-0001'));
  await page.goto('https://vera.test/dashboard-lite.html', { waitUntil: 'domcontentloaded' });
  await page.waitForURL(/index\.html$/, { timeout: 10000 }).catch(() => {});
  check('a Full person opening Lite is sent quietly to Full', /index\.html$/.test(page.url()), page.url());
  check('…carrying their sign-in only where there was none (the owner’s Full sign-in is kept)', (await ls('vera_token')) === 'OWNER-TOKEN');
  await page.evaluate(() => { localStorage.setItem('vera_token', 'GUES-CODE-0001'); });
  await page.goto('https://vera.test/', { waitUntil: 'domcontentloaded' });
  await page.waitForURL(/guest\.html/, { timeout: 10000 }).catch(() => {});
  check('a guest’s code on Full is sent to the guest page', /guest\.html$/.test(page.url()), page.url());
  await page.evaluate(() => { localStorage.setItem('vera_token', 'OWNER-TOKEN'); localStorage.setItem('vera_token_lite', 'OWNER-TOKEN'); localStorage.removeItem('vera_token_guest'); });

  console.log('\nPeople & access: Full, Lite, Guests');
  await page.goto('https://vera.test/', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => typeof SysPeople === 'function', null, { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => {
    const root = document.getElementById('root'); if (root) root.style.display = 'none';
    const host = document.createElement('div'); host.id = 'pp'; host.style.padding = '0 16px'; document.body.prepend(host);
    ReactDOM.createRoot(host).render(React.createElement(SysPeople, { apiUrl: 'https://vera.test/exec', apiToken: 'OWNER-TOKEN' }));
  });
  await page.waitForSelector('#pp .pp-group-guests', { timeout: 8000 }).catch(() => {});
  const heads = await page.$$eval('#pp .pp-group-h', ns => ns.map(n => n.innerText.trim()));
  check('grouped: Full dashboard · 1, Lite dashboard · 1, Guests · 2', J(heads.map(x => x.toUpperCase())) === J(['FULL DASHBOARD · 1', 'LITE DASHBOARD · 1', 'GUESTS · 2']), J(heads));
  check('the owner can switch', /can switch: Full · Lite · Guest preview/.test(await txt('#pp .pp-group-full .pp-person')));
  const g1 = await txt('#pp .pp-guest:not(.pp-guest-ended)');
  check('an active guest: what they see, the end date, Active, and their own jobs', /Sitter – Dec trip House info · Sitter jobs · Stay details · ends .*Dec 23 Active/.test(g1) && /Just for them: Take in the parcel/.test(g1), g1);
  check('…Text the link carries the link with the code, Preview, Edit and End now', /^sms:\?&body=.*guest\.html%23u%3D.*%26c%3DGUES-CODE-0001/.test(await page.$eval('#pp .pp-guest-text', n => n.getAttribute('href'))) && !!(await page.$('#pp .pp-guest-preview')) && !!(await page.$('#pp .pp-guest-end')));
  await page.click('#pp .pp-guest:not(.pp-guest-ended) .pp-guest-qr-btn');
  await page.waitForSelector('#pp .pp-guest-qr svg.pp-qr', { timeout: 5000 }).catch(() => {});
  const qr = await page.evaluate(() => {
    const link = ppGuestLink_(window.location.href, 'https://vera.test/exec', 'GUES-CODE-0001');
    const u = ppQrPng_(link, 600); const img = new Image(); img.src = u;
    return new Promise(res => { img.onload = () => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0); res({ link, w: c.width, h: c.height, data: Array.from(x.getImageData(0, 0, c.width, c.height).data) }); }; img.onerror = () => res(null); });
  });
  const decoded = qr && require('jsqr')(Uint8ClampedArray.from(qr.data), qr.w, qr.h);
  check('▦ QR code shows the link as a picture, and it scans back to exactly the guest’s link', !!(await page.$('#pp .pp-guest-qr svg.pp-qr')) && !!decoded && decoded.data === qr.link && /guest\.html#u=.*&c=GUES-CODE-0001$/.test(decoded.data), decoded && decoded.data);
  check('…with Save picture (a PNG) and what to do with it', /pointing|camera/.test(await txt('#pp .pp-guest-qr')) && (await page.$eval('#pp .pp-guest-qr-save', n => n.getAttribute('download'))) === 'VERA guest link – Sitter – Dec trip.png');
  check('…and the on-screen picture is the same code (same size grid)', await page.evaluate(() => { const svg = document.querySelector('#pp .pp-guest-qr svg'); const n = ppQrRows_(ppGuestLink_(window.location.href, 'https://vera.test/exec', 'GUES-CODE-0001')).length; return svg.getAttribute('viewBox') === '0 0 ' + (n + 8) + ' ' + (n + 8); }));
  check('an ended guest: greyed, with Renew only', /Mum’s visit Stay details · ended .*Nov 30 Ended/.test(await txt('#pp .pp-guest-ended')) && !!(await page.$('#pp .pp-guest-ended .pp-guest-renew')) && !(await page.$('#pp .pp-guest-ended .pp-guest-text')));
  await page.click('#pp .pp-add-guest');
  await page.waitForSelector('#pp .pp-guest-form', { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(300);
  check('Add a guest: who, From and Code ends after, House info and Sitter jobs picked', !!(await page.$('#pp .pp-gf-name')) && !!(await page.$('#pp .pp-gf-from')) && (await page.$eval('#pp .pp-gf-house', n => n.getAttribute('aria-pressed'))) === 'true' && (await page.$eval('#pp .pp-gf-jobbox', n => !!n)) && (await page.$eval('#pp .pp-gf-stay', n => n.getAttribute('aria-pressed'))) === 'false');
  check('…counts the chores marked For sitter', /2 chores marked 🧳 For sitter/.test(await txt('#pp .pp-gf-jobbox')), await txt('#pp .pp-gf-jobbox'));
  check('…Save waits for a name and an end date', await page.$eval('#pp .pp-gf-save', n => n.disabled));
  await page.fill('#pp .pp-gf-name', 'Sam the sitter');
  await page.fill('#pp .pp-gf-from', '2030-01-02'); await page.fill('#pp .pp-gf-ends', '2030-01-09');
  await page.fill('#pp .pp-gf-job-in', 'Water the fern'); await page.click('#pp .pp-gf-job-add');
  await page.click('#pp .pp-gf-stay');
  check('…Stay details says where they come from', /household cheat sheet’s guest lines/.test(await txt('#pp .pp-guest-form')));
  await page.click('#pp .pp-gf-save'); await page.waitForTimeout(400);
  const post = sent.filter(s => s.a === 'people_add_guest').slice(-1)[0];
  check('…posts the guest, dates, parts and extra jobs', post && J(post.body) === J({ action: 'people_add_guest', name: 'Sam the sitter', from: '2030-01-02', ends: '2030-01-09', sees: ['house', 'jobs', 'stay'], jobs: ['Water the fern'] }), J(post && post.body));
  check('…and the new guest is listed with Text the link', (await page.$$('#pp .pp-guest')).length === 3 && /Sam the sitter/.test(await txt('#pp .pp-group-guests')));
  await page.click('#pp .pp-guest:has-text("Sitter – Dec trip") .pp-guest-end'); await page.waitForTimeout(400);
  check('End now asks, then ends them', J(sent.filter(s => s.a === 'people_end').slice(-1)[0].body) === J({ action: 'people_end', name: 'Sitter – Dec trip' }) && !!(await page.$('#pp .pp-guest-ended:has-text("Sitter – Dec trip")')));
  await page.click('#pp .pp-guest-ended:has-text("Mum") .pp-guest-renew');
  await page.waitForSelector('#pp .pp-guest-form', { timeout: 5000 }).catch(() => {});
  check('Renew opens their form with an empty end date to pick', /Renew Mum’s visit/i.test(await txt('#pp .pp-guest-form')) && (await page.$eval('#pp .pp-gf-ends', n => n.value)) === '' && (await page.$eval('#pp .pp-gf-save', n => n.disabled)));
  await page.fill('#pp .pp-gf-ends', '2030-02-01'); await page.click('#pp .pp-gf-save'); await page.waitForTimeout(400);
  check('…and saves the new end date', (sent.filter(s => s.a === 'people_guest_update').slice(-1)[0] || {}).body.ends === '2030-02-01');
  check('no sideways scroll at 390', await noSideways());

  console.log('\nThe guest page');
  sent.length = 0;
  const link = 'https://vera.test/guest.html#u=' + encodeURIComponent('https://vera.test/exec') + '&c=GUES-CODE-0001';
  await page.goto(link, { waitUntil: 'networkidle' });
  await page.waitForSelector('.hi', { timeout: 8000 }).catch(() => {});
  check('the link signs in: the code is kept on this device and dropped from the address bar', (await ls('vera_token_guest')) === 'GUES-CODE-0001' && !/#/.test(page.url()) && sent.some(s => s.a === 'guest_home' && s.tok === 'GUES-CODE-0001'), page.url());
  check('a greeting with the end date', /Welcome You’re minding the house until .*Dec 23.*Thank you!/.test(await txt('.hi')), await txt('.hi'));
  check('House: Wi-Fi with Copy, how things work, who to call (a phone number calls)', /Network HomeNet/.test(await txt('.gp-wifi')) && (await page.$$('.gp-wifi .gp-copy')).length === 2 && /Thermostat Hall, 68 Eco at night/.test(await txt('.gp-how')) && (await page.$eval('.gp-call a', n => n.getAttribute('href'))) === 'tel:5550102030');
  check('Jobs: a sitter chore with how often, their own job marked "Just for you"', /Feed the cat Daily/.test(await txt('.job[data-id="ch1"]')) && /Take in the parcel Just for you/.test(await txt('.job[data-id="gj1"]')) && (await page.$eval('.job[data-id="ch1"] input', n => n.checked)));
  check('Stay: the dates, then the guest lines', /Dates Dec 14 – Dec 23 Room Upstairs, left Parking Driveway/.test(await txt('.gp-stay')), await txt('.gp-stay'));
  check('a bottom bar: House · Jobs · Stay', J(await page.$$eval('#bar a', ns => ns.map(n => n.innerText.replace(/\s+/g, ' ').trim()))) === J(['🏠 House', '✅ Jobs', '🛏 Stay']));
  await page.click('.job[data-id="gj1"]'); await page.waitForTimeout(300);
  const tick = sent.filter(s => s.a === 'guest_tick').slice(-1)[0];
  check('a tick is saved, as the guest', tick && tick.p.id === 'gj1' && tick.p.done === 'true' && tick.tok === 'GUES-CODE-0001' && (await page.$eval('.job[data-id="gj1"]', n => n.classList.contains('done'))));
  check('no sideways scroll at 390', await noSideways());
  ended = true;
  await page.goto('https://vera.test/guest.html', { waitUntil: 'networkidle' });
  await page.waitForSelector('.gp-ended', { timeout: 8000 }).catch(() => {});
  check('after the end date: "This link has ended", and nothing else', /This link has ended.*Ask Ahmed for a new link/.test(await txt('.gp-ended')) && !(await page.$('.job')) && !(await page.$('.hi')) && await page.$eval('#bar', n => n.hidden));
  ended = false;
  await page.evaluate(() => localStorage.removeItem('vera_token_guest'));
  await page.goto('https://vera.test/guest.html', { waitUntil: 'networkidle' });
  check('no code on this device: says the link isn’t complete', /This link isn’t complete/.test(await txt('#app')));
  check('no page errors', errs.length === 0, errs.join(' | '));

  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  FAIL crashed: ' + e.message); console.log('\n' + pass + ' passed, ' + (fail + 1) + ' failed'); process.exit(1); });
