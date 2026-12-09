// Drives the REAL WishListsView in BOTH dashboards, at phone and desktop widths, over a
// stubbed get_wish_lists. Invented people and gifts only.
//
// What matters: it opens on the upcoming Christmas with earlier years as chips; the ribbon
// switches people (Everyone, each person, Ours to buy, Table); each wish says where it is —
// not claimed / claimed by / bought / wrapped, ours, ⚠ two people buying it, needs a buyer;
// a gift is shown once (on its wish, or under Also getting / Stocking); linked entries open
// their page with a shop chip; last year's ideas nudge; the table filters by person and
// buyer; a failed load says so; nothing scrolls sideways on a phone.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_PAGES_ROOT || REPO;

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n))
                             : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));

const G = (item, names, ours, purchased, wrapped, stocking, forWish, url) => ({ item, names, ours, purchased, wrapped, stocking: !!stocking, forWish: !!forWish, url: url || '', purchaserRaw: names.join(' ') });
const M = g => ({ item: g.item, url: g.url, names: g.names, purchased: g.purchased, wrapped: g.wrapped, stocking: g.stocking, ours: g.ours });
const yoga = G('Yoga Mat', ['Victoria'], true, true, false, false, true), garlic = G('Garlic press', ['Ahmed'], true, true, true, false, true),
      lamp1 = G('Reading lamp', ['Jordan'], false, false, false, false, true), lamp2 = G('Brass lamp', ['Victoria'], true, false, false, false, true),
      light = G('Night light', [], false, false, false, false, true);
const DATA = {
  ok: true, upcomingYear: 2026, unmappedInitials: ['QX'],
  people: [
    { person: 'Robin', docUrl: 'https://docs.google.com/document/d/DOC123/edit', years: [2026, 2025], notStarted: false, error: null, sections: {
      2026: { wishlist: [
          { text: 'Ceramic Teapot', url: 'https://www.potterybarn.com/teapot', guessed: false, done: false, claimed: false, state: 'open', match: null, matches: [] },
          { text: 'Yoga Matt', done: true, claimed: true, state: 'claimed', match: M(yoga), matches: [M(yoga)] },
          { text: 'Shower seat', done: true, claimed: true, state: 'bought', match: null, matches: [] },
          { text: 'Garlic press', done: false, claimed: true, state: 'claimed', match: M(garlic), matches: [M(garlic)] },
          { text: 'LEGO Creator Medieval Castle 31120', url: 'https://www.amazon.com/LEGO-Creator-Medieval-Castle-31120/dp/B0B', guessed: true, done: false, claimed: false, state: 'open', match: null, matches: [] },
          { text: 'Lamp', done: false, claimed: true, state: 'claimed', match: M(lamp1), matches: [M(lamp1), M(lamp2)] },
          { text: 'Night light', done: false, claimed: true, state: 'claimed', match: M(light), matches: [M(light)] }],
        gifts: [yoga, garlic, lamp1, lamp2, light, G('Scarf', ['Jordan'], false, false, false), G('Hiking Socks', ['Ahmed'], true, false, false, true)],
        ideas: ['Pottery class'] },
      2025: { wishlist: [], gifts: [G('Old Lamp', ['QX'], false, true, true)], ideas: ['Teapot', 'A cooking class'] } } },
    { person: 'Sam', years: [2025], notStarted: true, error: null, sections: {
      2025: { wishlist: [{ text: 'A very long wish that goes on and on and on and on and on', done: false, claimed: false, state: 'open', matches: [] }],
              gifts: [G('Candle', ['Ahmed', 'Victoria'], true, true, true)], ideas: [] } } },
  ],
};

async function mount(page, resp) {
  await page.evaluate(resp => {
    document.querySelectorAll('#wlprobe').forEach(n => n.remove());
    const host = document.createElement('div'); host.id = 'wlprobe'; document.body.appendChild(host);
    window.__wlCalls = 0;
    window.apiGet = function(url, tok, params) {
      window.__wlCalls++;
      return resp === 'fail' ? Promise.reject(new Error('down')) : Promise.resolve(JSON.parse(JSON.stringify(resp)));
    };
    ReactDOM.createRoot(host).render(React.createElement(WishListsView, { apiUrl: 'https://vera.test/exec', apiToken: 't' }));
  }, resp);
  await page.waitForTimeout(250);
}
const text = page => page.$eval('#wlprobe', n => n.innerText);
const count = (page, sel) => page.$$eval('#wlprobe ' + sel, ns => ns.length);
const click = (page, sel) => page.$eval('#wlprobe ' + sel, b => b.click());

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const liteHtml = fs.readFileSync(path.resolve(ROOT, 'docs/dashboard-lite.html'), 'utf8');
  const vendor = {
    'react.production.min.js':     fs.readFileSync(path.resolve(ROOT, 'docs/react.min.js'), 'utf8'),
    'react-dom.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react-dom.min.js'), 'utf8'),
    'babel.min.js':                fs.readFileSync(require.resolve('@babel/standalone/babel.min.js'), 'utf8'),
  };

  for (const [label, kind] of [['full dashboard', 'full'], ['dashboard-lite', 'lite']]) {
    for (const width of [390, 1280]) {
      console.log('\n' + label + ' @ ' + width + 'px');
      const page = await browser.newPage({ viewport: { width, height: 1400 } });
      if (kind === 'lite') {
        await page.route('**/*', r => {
          const u = r.request().url();
          for (const n of Object.keys(vendor)) if (u.includes(n)) return r.fulfill({ contentType: 'application/javascript', body: vendor[n] });
          if (u.startsWith('https://vera.test/')) return r.fulfill({ contentType: 'text/html', body: liteHtml });
          return r.fulfill({ contentType: 'application/json', body: '{"ok":false}' });
        });
        await page.addInitScript(() => { localStorage.setItem('vera_url', 'https://vera.test/exec'); localStorage.setItem('vera_token', 't'); });
        await page.goto('https://vera.test/dashboard-lite.html', { waitUntil: 'networkidle' });
      } else {
        await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'domcontentloaded' });
      }
      check('WishListsView is defined on the page', await page.evaluate(() => typeof WishListsView === 'function'));

      await mount(page, DATA);
      let t = await text(page);
      check('opens on the upcoming Christmas', (await page.$eval('#wlprobe .wl-title', n => n.innerText)) === '🎄 Christmas 2026', t.split('\n')[0]);
      check('…with the years as chips, upcoming first', (await page.$$eval('#wlprobe .wl-yr', ns => ns.map(n => n.innerText).join('|'))) === '2026 · upcoming|2025');
      check('the year at a glance: wishes, not claimed, doubled up, ours to buy and wrap', (await page.$eval('#wlprobe .wl-sum', n => n.innerText.replace(/\s+/g, ' '))) === '7 wishes 3 not claimed 1 doubled up 2 ours to buy 1 ours to wrap · by Dec 20', await page.$eval('#wlprobe .wl-sum', n => n.innerText.replace(/\s+/g, ' ')));
      check('the ribbon: Everyone, each person, Ours to buy, Table', (await page.$$eval('#wlprobe .wl-tag', ns => ns.map(n => n.dataset.tag).join(','))) === 'everyone,p:Robin,p:Sam,ours,table');
      check('…the first person is open, their tag says what needs doing', /Robin/.test(await page.$eval('#wlprobe .wl-tag.on', n => n.innerText)) && /doubled up/.test(await page.$eval('#wlprobe .wl-tag[data-tag="p:Robin"]', n => n.innerText)) && /not started/.test(await page.$eval('#wlprobe .wl-tag[data-tag="p:Sam"]', n => n.innerText)));
      const st = await page.$$eval('#wlprobe .wl-person .wl-wish', ns => ns.map(n => n.dataset.state).join(','));
      check('each wish says where it is', st === 'open,bought,bought,wrapped,open,claimed,open', st);
      t = await text(page);
      check('claimed by whom, "as" the table words it, and ours', /Yoga Matt[\s\S]{0,60}claimed by Victoria · as “Yoga Mat”[\s\S]{0,40}bought[\s\S]{0,10}ours/.test(t), t);
      check('crossed off with no table row: bought outside the table', /Shower seat\s*crossed off in the doc/.test(t));
      check('a gift row with nobody buying: needs a buyer', /Night light\s*in the gift table, nobody buying\s*needs a buyer/.test(t), t);
      check('two people on one wish: a warning naming both', /⚠ 2 people are buying this: Reading lamp \(Jordan\), Brass lamp \(Victoria\)/.test(t));
      check('a linked wish opens its page, with the shop', (await page.$eval('#wlprobe .wl-wish .wl-lk', a => a.getAttribute('href') + '|' + a.target + '|' + a.rel)) === 'https://www.potterybarn.com/teapot|_blank|noopener noreferrer' && /↗ potterybarn\.com/.test(t));
      check('…a link with no words is named from it, in italics', (await page.$$eval('#wlprobe .wl-lk.guess', ns => ns.map(n => n.textContent).join())) === 'LEGO Creator Medieval Castle 31120');
      check('gifts on a wish are not listed again', (await count(page, '.wl-gift')) === 2 && /Also getting · 1/.test(t) && /Scarf/.test(t) && /🧦 Stocking · 1/.test(t) && /Hiking Socks/.test(t));
      check('…our gift stands out', (await count(page, '.wl-gift.wl-ours')) === 1);
      check('ideas for next year, and last year’s as a nudge', /Ideas for next year/i.test(t) && /Pottery class/.test(t) && /Last year’s ideas for Robin: Teapot · A cooking class/.test(t));
      check('past years and who is buying, beside the card', /Robin in past years/.test(t) && /2025: Old Lamp/.test(t) && /Who’s buying for Robin in 2026/.test(t));
      check('Open doc goes to their Google Doc', (await page.$eval('#wlprobe .wl-doc', a => a.href)) === 'https://docs.google.com/document/d/DOC123/edit');
      check('the setup note names initials with no name yet', /Initials with no name yet: QX/.test(t));

      await click(page, '.wl-tag[data-tag="p:Sam"]'); await page.waitForTimeout(50);
      check('Sam: nothing for 2026 reads "Not started yet"', (await count(page, '.wl-notstarted')) === 1 && /Not started yet/.test(await text(page)));
      await click(page, '.wl-tag[data-tag="everyone"]'); await page.waitForTimeout(50);
      t = await text(page);
      check('Everyone: a card each, with what is open', (await count(page, '.wl-mini')) === 2 && /⚠ Ceramic Teapot/.test(t) && /⚠ Night light · needs a buyer/.test(t) && /⚠ Lamp · doubled up/.test(t));
      await click(page, '.wl-mini[data-person="Robin"]'); await page.waitForTimeout(50);
      check('…a card opens that person', /Robin/.test(await page.$eval('#wlprobe .wl-tag.on', n => n.innerText)));
      await click(page, '.wl-tag[data-tag="ours"]'); await page.waitForTimeout(50);
      t = await text(page);
      check('Ours to buy: by buyer, still-to-buy first', (await page.$$eval('#wlprobe .wl-ourcard', ns => ns.map(n => n.dataset.buyer).join())) === 'Ahmed,Victoria' && /Victoria is buying\s*1 to buy · 1 to wrap\s*Brass lamp for Robin\s*to buy\s*Yoga Mat for Robin\s*bought, wrap it/.test(t), t);

      // ---- an earlier year ----
      await click(page, '.wl-yr[data-year="2025"]'); await page.waitForTimeout(80);
      t = await text(page);
      check('2025 is a past year, with its gifts', /Christmas 2025\s*past year/.test(await page.$eval('#wlprobe .wl-title', n => n.innerText)) && /Candle/.test(t) && !/by Dec 20/.test(t), t.split('\n')[0]);

      // ---- the table ----
      await click(page, '.wl-yr[data-year="2026"]'); await click(page, '.wl-tag[data-tag="table"]'); await page.waitForTimeout(80);
      check('the table: every 2026 gift, nobody-buying first', (await count(page, '.wl-row')) === 7 && /Night light/.test(await page.$eval('#wlprobe .wl-row', n => n.innerText)));
      check('…saying which came from their list', /from their list/.test(await text(page)) && /not on their list/.test(await text(page)) && /🧦 stocking/.test(await text(page)));
      await click(page, '.wl-fbuyer-ours'); await page.waitForTimeout(50);
      check('…"Ours" keeps only what we’re buying', (await count(page, '.wl-row')) === 4);
      await click(page, '.wl-fbuyer-Ahmed'); await page.waitForTimeout(50);
      check('…"Ahmed" keeps only his', (await count(page, '.wl-row')) === 2 && /Hiking Socks/.test(await text(page)));
      await click(page, '.wl-fbuyer-nobody'); await page.waitForTimeout(50);
      check('…"Needs a buyer"', (await count(page, '.wl-row')) === 1 && /Night light/.test(await page.$eval('#wlprobe .wl-row', n => n.innerText)));
      await click(page, '.wl-fbuyer-all');
      await page.$eval('#wlprobe .wl-fperson', s => { const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(s, 'Sam'); s.dispatchEvent(new Event('change', { bubbles: true })); });
      await page.waitForTimeout(50);
      check('…a person with no 2026 gifts says so', (await count(page, '.wl-row')) === 0 && /No gifts for 2026 with these filters\./.test(await text(page)));

      // ---- failure, and setup ----
      await mount(page, 'fail');
      check('a failed load says so', (await text(page)).trim() === 'Couldn’t load the wish lists.', await text(page));
      await mount(page, { ok: true, upcomingYear: 2026, people: [], note: 'No wishlist_* keys found in Config tab.' });
      check('no lists set up: says how', /No wishlist_\* keys/.test(await text(page)) && /wishlist_mom/.test(await text(page)));

      // ---- asks only in the gift table (an empty Wishlist, rows with no buyer) ----
      const tea = G('Tea set', ['Ahmed'], true, false, false, false, true);
      await mount(page, { ok: true, upcomingYear: 2026, people: [
        { person: 'Kit', years: [2026], notStarted: false, error: null, sections: { 2026: { wishlist: [], ideas: [], gifts: [
          G('A link, no description', [], false, false, false, false, false, 'https://www.amazon.com/dp/B0X'),
          G('Two Packs Charcoal Filters', [], false, false, false, false, false, 'https://www.example-shop.com/products/two-packs-charcoal-filters'),
          G('Gaming mouse', [], false, false, false, false, false)] } } },
        { person: 'Pat', years: [2026], notStarted: false, error: null, sections: { 2026: { ideas: [], gifts: [tea],
          wishlist: [{ text: 'Tea set', done: false, claimed: true, state: 'claimed', match: M(tea), matches: [M(tea)] }] } } }] });
      const kitTag = await page.$eval('#wlprobe .wl-tag[data-tag="p:Kit"]', n => n.innerText.replace(/\s+/g, ' ')).catch(() => '');
      check('asks only in the gift table, nobody buying: the tag says 3 not claimed, never all claimed', /3 not claimed/.test(kitTag) && !/all claimed/.test(kitTag), kitTag);
      t = await text(page);
      check('…the card says 3 not claimed and lists them as asks in the gift table', /🎁 Kit\s*3 not claimed/.test(t) && /Asked for · 3 in the gift table/.test(t) && !/Also getting/.test(t) && (await count(page, '.wl-nbgroup .wl-gift')) === 3, t);
      check('…each needs a buyer', (await page.$$eval('#wlprobe .wl-nbgroup .wl-pill.open', ns => ns.length)) === 3);
      check('…the ring is empty, not full', /rgb\(34, 48, 79\) 0%, rgb\(34, 48, 79\) 100%/.test(await page.$eval('#wlprobe .wl-tag[data-tag="p:Kit"] .wl-ring', n => n.style.background)), await page.$eval('#wlprobe .wl-tag[data-tag="p:Kit"] .wl-ring', n => n.style.background));
      check('a list with every wish claimed still says all claimed', /all claimed/.test(await page.$eval('#wlprobe .wl-tag[data-tag="p:Pat"]', n => n.innerText)));
      await click(page, '.wl-tag[data-tag="everyone"]'); await page.waitForTimeout(50);
      const kitMini = await page.$eval('#wlprobe .wl-mini[data-person="Kit"]', n => n.innerText.replace(/\s+/g, ' ')).catch(() => '');
      check('Everyone: Kit\'s card says 3 not claimed, 3 in the gift table, and names each', /3 not claimed/.test(kitMini) && /3 in the gift table · nobody buying/.test(kitMini) && /⚠ Gaming mouse · needs a buyer/.test(kitMini), kitMini);

      // ---- phone width ----
      await mount(page, DATA);
      const ov = await page.evaluate(() => { const h = document.getElementById('wlprobe'); return { s: h.scrollWidth, c: h.clientWidth }; });
      check('never scrolls sideways', ov.s <= ov.c + 1, JSON.stringify(ov));
      await page.close();
    }
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
