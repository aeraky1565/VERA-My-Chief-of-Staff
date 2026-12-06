// The Meal Plan page (the shared MealBoard block) in BOTH real dashboards, at phone and desktop
// width, driven as a person would: the two subtabs, the week card and day strip, past days folded,
// drag a dinner by its ⋮⋮ handle onto an open day (a move) and onto a planned day (a swap), Undo,
// tap ⋮⋮ to move into next week, ‹ › between weeks, Suggest naming its own week, What can I make,
// photos with the emoji fallback, ⋯ (Cooked, Remove + Undo), adding a dinner, and Ideas &
// groceries (picks, use soon, to try, ingredients by store). Then the Home Front Kitchen button
// that opens it, with the meal_planner flag off. Every value here is invented.
//
// Drag uses pointer events, not HTML5 drag-and-drop: `draggable` fires nothing on touch, and the
// phone is where this page is used. Playwright's mouse sends pointer events the same way.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_PAGES_ROOT || process.env.VERA_ROOT || REPO;

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const wait = ms => new Promise(r => setTimeout(r, ms));
const J = JSON.stringify;

// The two Mondays, worked out here so the page's answers are checked against something else.
const p2 = n => String(n).padStart(2, '0');
const isoOf = d => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
const _t = new Date(); _t.setHours(0, 0, 0, 0); const _dow = _t.getDay();
const _mon = new Date(_t); _mon.setDate(_t.getDate() + (_dow === 0 ? -6 : 1 - _dow));
const _nxt = new Date(_mon); _nxt.setDate(_mon.getDate() + 7);
const THIS_MONDAY = isoOf(_mon), NEXT_MONDAY = isoOf(_nxt);

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const LITE = fs.readFileSync(path.resolve(ROOT, 'docs/dashboard-lite.html'), 'utf8');
  const vendor = {
    'react.production.min.js':     fs.readFileSync(path.resolve(ROOT, 'docs/react.min.js'), 'utf8'),
    'react-dom.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react-dom.min.js'), 'utf8'),
    'babel.min.js':                fs.readFileSync(require.resolve('@babel/standalone/babel.min.js'), 'utf8'),
  };
  const QUICK = !!process.env.VERA_CTL_FAST;
  for (const kind of (QUICK ? ['full'] : ['full', 'lite'])) {
    for (const width of (QUICK ? [390] : [390, 1280])) {
      const L = kind + ' ' + width;
      console.log('\n' + kind + ' dashboard @ ' + width + 'px');
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      const errs = []; page.on('pageerror', e => errs.push(e.message));
      if (kind === 'lite') {
        await page.route('**/*', r => {
          const u = r.request().url();
          for (const n of Object.keys(vendor)) if (u.includes(n)) return r.fulfill({ contentType: 'application/javascript', body: vendor[n] });
          if (u.startsWith('https://vera.test/')) return r.fulfill({ contentType: 'text/html', body: LITE });
          return r.fulfill({ contentType: 'application/json', body: '{"ok":false}' });
        });
        await page.addInitScript(() => { localStorage.setItem('vera_url', 'https://vera.test/exec'); localStorage.setItem('vera_token', 't'); });
        await page.goto('https://vera.test/dashboard-lite.html', { waitUntil: 'networkidle' });
      } else {
        await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'domcontentloaded' });
      }
      await page.waitForFunction(() => typeof MealBoard === 'function' && typeof MealPlanSubTab === 'function', null, { timeout: 15000 }).catch(() => {});

      // A fixture built on the browser's own today: every day of this week planned (so what's
      // folded is decided by the date), next week with one dinner. apiGet / apiPost record.
      await page.evaluate(() => {
        try { localStorage.removeItem('vera_mb_tab'); } catch (e) {}
        // The page's own app (its sign-in screen) would sit over the probe and take the pointer.
        const app = document.getElementById('root'); if (app) app.style.display = 'none';
        window.__photo = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="#c63"/></svg>');
        const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
        const ws = mbMonday_(), d0 = new Date(ws + 'T00:00:00'); d0.setDate(d0.getDate() + 7); const WS2 = mbIso_(d0);
        const NAMES = ['Chili', 'Soup', 'Tacos', 'Ramen', 'Pizza', 'Roast', 'Curry'];
        window.__fixture = () => ({ ok: true, weeks: [
          { weekStart: ws, onHand: [{ id: 'OH-1', item: 'Spinach', status: 'on hand', useSoon: true }, { id: 'OH-2', item: 'Rice', status: 'on hand', useSoon: false }],
            days: DAYS.map((day, i) => ({ day, date: mbDateFor_(ws, day), mealName: NAMES[i], type: i === 2 ? 'Takeout' : 'Home Cooked', status: 'Planned', notes: '', uses: [],
              photo: i === 0 ? window.__photo : i === 1 ? 'https://img.test/broken.jpg' : '', mins: i === 0 ? '30' : '', ingredients: i === 0 ? { total: 6, onList: 4 } : undefined })) },
          { weekStart: WS2, days: [{ day: 'Mon', mealName: 'Pasta', type: 'Home Cooked', status: 'Planned', uses: [] }, { day: 'Tue', mealName: '', type: '', status: 'Planned' }] }] });
        window.__calls = []; window.__posts = [];
        const reply = (p) => {
          if (p.action === 'meal_plan') return window.__fixture();
          if (p.action === 'recipes') return { ok: true, recipes: [{ row: 2, name: 'Shakshuka', cuisine: 'Middle Eastern', prepTime: '30', lastMade: '', nextPlanned: '' }, { row: 3, name: 'Chili', lastMade: '2026-01-04' }] };
          if (p.action === 'suggest_week') return { ok: true, days: [{ day: 'Sun', meal: 'Shakshuka', type: 'Home Cooked', why: 'uses the spinach', uses: [] }, { day: 'Sat', meal: 'Pizza night', type: 'Home Cooked', why: '', uses: [] }], stillToBuy: [] };
          if (p.action === 'meal_cook') return { ok: true, recipes: [], open: [] };
          if (p.action === 'meal_ingredients') return { ok: true, toBuy: 2, lists: [{ tabId: 'k', store: 'Kroger' }, { tabId: 'c', store: 'Costco' }],
            stores: [{ store: 'Kroger', tabId: 'k', items: [{ name: 'feta', line: '4 oz feta', for: ['Chili'], onList: false }, { name: 'lemons', line: '2 lemons', for: ['Chili'], onList: true }, { name: 'eggs', line: '6 eggs', for: ['Chili'], onList: false }] },
                     { store: 'Costco', tabId: 'c', items: [{ name: 'beef', line: '1 lb beef', for: ['Chili'], onList: false }] }] };
          if (p.action === 'meal_ingredients_add') return { ok: true, added: 2, skipped: 0, perStore: { Kroger: 1, Costco: 1 } };
          return { ok: true };
        };
        window.apiGet = (u, t, p) => { window.__calls.push(p); return Promise.resolve(reply(p)); };
        window.apiPost = (u, t, b) => { window.__posts.push(b); return Promise.resolve(reply(b)); };
        window.__mount = () => { document.querySelectorAll('#mbprobe').forEach(n => n.remove()); const host = document.createElement('div'); host.id = 'mbprobe'; host.style.padding = '0 12px';
          document.body.prepend(host); window.__root = ReactDOM.createRoot(host); window.__root.render(React.createElement(MealPlanSubTab, { apiUrl: 'https://vera.test/exec', apiToken: 't' })); };
        window.__mount();
      });
      await wait(450);
      const H = '#mbprobe ';
      const txt = sel => page.$$eval(H + sel, ns => ns.map(n => n.innerText.replace(/\s+/g, ' ').trim()));
      const click = sel => page.evaluate(s => { const b = document.querySelector(s); if (b) b.click(); return !!b; }, H + sel);
      const clickText = (sel, re) => page.evaluate(({ s, re }) => { const b = Array.from(document.querySelectorAll(s)).find(x => new RegExp(re).test(x.innerText || x.getAttribute('aria-label') || '')); if (b) b.click(); return !!b; }, { s: H + sel, re });
      const calls = a => page.evaluate(a => window.__calls.filter(c => c.action === a), a);
      const reset = () => page.evaluate(() => { window.__calls = []; window.__posts = []; });

      // ---- the page ----
      check(L + ': opens on Plan, with Ideas & groceries beside it', (await page.$eval(H + '.mb-tab-plan', b => b.getAttribute('aria-pressed'))) === 'true' && /Ideas & groceries/.test((await txt('.mb-seg'))[0]));
      check(L + ': it asks for two weeks', (await calls('meal_plan'))[0] && (await calls('meal_plan'))[0].weeks === 2);
      const head = (await txt('.mp-week'))[0] || '';
      check(L + ': the week card: this week, 7 of 7, the strip', /This week/.test(head) && /7 of 7 dinners planned/.test(head) && (await page.$$(H + '.mb-sday')).length === 7 && (await page.$$(H + '.mb-dot.on')).length === 7, head.slice(0, 160));
      check(L + ': …with Suggest the rest of the week and What can I make?', /Suggest the rest of the week/.test(head) && /What can I make\?/.test(head));
      const dow = await page.evaluate(() => new Date().getDay());
      const past = dow === 1 ? 0 : dow === 0 ? 6 : dow - 1;
      check(L + ': days already behind you are folded', (await page.$$(H + '.mb-day')).length === 7 - past && (past === 0 || new RegExp(past + ' earlier day').test((await txt('.mp-past-toggle'))[0] || '')), past + ' past');
      if (past) await click('.mp-past-toggle'); await wait(150);
      check(L + ': …and open to all seven', (await page.$$(H + '.mb-day')).length === 7);
      check(L + ': a recipe photo shows on its dinner', (await page.$$(H + '#mb-d-Mon .mb-thumb img')).length === 1);
      await page.waitForFunction(h => !document.querySelector(h + '#mb-d-Tue .mb-thumb img'), H, { timeout: 5000 }).catch(() => {});
      check(L + ': …one with no photo, or one that fails to load, shows its emoji', (await txt('#mb-d-Wed .mb-thumb'))[0] === '🥡' && (await page.$$(H + '#mb-d-Tue .mb-thumb img')).length === 0 && (await txt('#mb-d-Tue .mb-thumb'))[0] === '🍲');
      const mon = (await txt('#mb-d-Mon .mb-meal'))[0] || '';
      check(L + ': a card shows kind, minutes and what’s on a list', /Home cooked/.test(mon) && /30 min/.test(mon) && /On list 4\/6/.test(mon), mon);

      // ---- drag onto a planned day: a swap ----
      const drag = async (fromDay, toDay) => {
        const g = await (await page.$(H + '#mb-d-' + fromDay + ' .mb-grip')).boundingBox();
        await page.$eval(H + '[data-mb-day="' + toDay + '"]', n => n.scrollIntoView({ block: 'center' }));
        await page.$eval(H + '#mb-d-' + fromDay, n => n.scrollIntoView({ block: 'center' }));
        const g2 = await (await page.$(H + '#mb-d-' + fromDay + ' .mb-grip')).boundingBox();
        await page.mouse.move(g2.x + g2.width / 2, g2.y + g2.height / 2); await page.mouse.down();
        await page.mouse.move(g2.x + 20, g2.y + 30, { steps: 4 });
        const t = await (await page.$(H + '[data-mb-day="' + toDay + '"]')).boundingBox();
        await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2, { steps: 12 });
        const over = await page.evaluate(() => ({ target: document.querySelectorAll('.mp-target').length, ghost: document.querySelectorAll('.mb-ghost').length }));
        await page.mouse.up(); await wait(250);
        return { g, over };
      };
      await reset();
      let r = await drag('Mon', 'Tue');
      check(L + ': while dragging, a ghost follows and the day under it lights up', r.over.ghost === 1 && r.over.target === 1, J(r.over));
      let mv = await calls('move_meal');
      check(L + ': dropping on a day sends one move_meal', mv.length === 1 && mv[0].fromDay === 'Mon' && mv[0].toDay === 'Tue' && mv[0].fromWeekStart === THIS_MONDAY && mv[0].toWeekStart === THIS_MONDAY, J(mv));
      check(L + ': …never a pair of set_meals', (await calls('set_meal')).length === 0);
      const toast = (await txt('.mb-toast'))[0] || '';
      check(L + ': the toast says it swapped, with Undo', /Swapped with Soup/.test(toast) && /Chili → Tuesday/.test(toast) && /Undo/.test(toast), toast);
      check(L + ': no ghost left behind', (await page.$$('.mb-ghost')).length === 0 && (await page.$$('.mp-target')).length === 0);
      await reset(); await click('.mb-undo'); await wait(200);
      mv = await calls('move_meal');
      check(L + ': Undo moves it back', mv.length === 1 && mv[0].fromDay === 'Tue' && mv[0].toDay === 'Mon', J(mv));

      // ---- tap ⋮⋮: pick a day, into next week ----
      await wait(600);   // past the guard that keeps a drop from also counting as a tap
      await reset(); await click('#mb-d-Thu .mb-grip'); await wait(200);
      check(L + ': tapping ⋮⋮ opens Move with both weeks', /Move Ramen/.test((await txt('.mp-sheet'))[0] || '') && (await page.$$(H + '.mb-pick')).length === 14);
      check(L + ': …a planned day offers a swap', /swap · Pasta/.test((await txt('.mb-pick[data-week="1"][data-day="Mon"]'))[0] || ''));
      await click('.mb-pick[data-week="1"][data-day="Tue"]'); await wait(200);
      mv = await calls('move_meal');
      check(L + ': picking next Tuesday moves it across the week', mv.length === 1 && mv[0].fromWeekStart === THIS_MONDAY && mv[0].toWeekStart === NEXT_MONDAY && mv[0].toDay === 'Tue', J(mv));

      // ---- next week; Suggest names its own week ----
      await click('.mb-next'); await wait(150);
      check(L + ': › shows next week, with its open nights to add', /Next week/.test((await txt('.mb-wklabel'))[0]) && (await page.$$(H + '.mb-empty')).length === 6);
      await reset(); await click('.mp-suggest'); await wait(250);
      const sg = await calls('suggest_week');
      check(L + ': Suggest on next week asks for next week', sg.length === 1 && sg[0].weekStart === NEXT_MONDAY, J(sg));
      await page.$eval(H + '.mp-sheet button[aria-label="Close"]', b => b.click()); await wait(100);

      // ---- add a dinner on an open night, then take it off with Undo ----
      await reset(); await click('#mb-d-Wed .mb-empty'); await wait(200);
      await page.fill(H + '.mb-add-name', 'Fish tacos'); await clickText('.mb-add .mb-chipbtn', 'Takeout'); await click('.mb-add-save'); await wait(200);
      let sm = await calls('set_meal');
      check(L + ': + Add dinner saves it, with its kind', sm.length === 1 && sm[0].mealName === 'Fish tacos' && sm[0].type === 'Takeout' && sm[0].day === 'Wed' && sm[0].weekStart === NEXT_MONDAY, J(sm));
      await click('.mb-prev'); await wait(150);
      if (past) { await click('.mp-past-toggle'); await wait(150); }

      // ---- ⋯ ----
      await reset(); await click('#mb-d-Fri .mb-more'); await wait(200);
      check(L + ': ⋯ offers move, cooked, skipped, kind, rename and remove', (await page.evaluate(h => ['.mb-more-move', '.mb-more-cooked', '.mb-more-skipped', '.mb-more-remove', '.mb-rename'].every(s => document.querySelector(h + s)), H)) && (await page.$$(H + '.mb-more-kind')).length === 4 && (await page.$$(H + '.mb-more-remove')).length === 1);
      await click('.mb-more-cooked'); await wait(200);
      const st = await calls('update_meal_status');
      check(L + ': Cooked marks it', st.length === 1 && st[0].status === 'Cooked' && st[0].day === 'Fri');
      await reset(); await click('#mb-d-Fri .mb-more'); await wait(150); await click('.mb-more-remove'); await wait(200);
      sm = await calls('set_meal');
      check(L + ': Remove clears the night', sm.length === 1 && sm[0].mealName === '' && sm[0].day === 'Fri', J(sm));
      await reset(); await click('.mb-undo'); await wait(200);
      sm = await calls('set_meal');
      check(L + ': …and Undo puts it back', sm.length === 1 && sm[0].mealName === 'Pizza' && sm[0].type === 'Home Cooked', J(sm));
      await reset(); await click('.mb-cook'); await wait(200);
      check(L + ': What can I make? opens its sheet', (await calls('meal_cook')).length === 1 && (await page.$$(H + '.mp-sheet')).length === 1);
      await page.$eval(H + '.mp-sheet button[aria-label="Close"]', b => b.click()); await wait(100);
      check(L + ': no sideways scroll on Plan', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));

      // ---- Ideas & groceries ----
      await reset(); await click('.mb-tab-ideas'); await wait(300);
      check(L + ': Ideas opens on VERA’s picks, asked once', (await calls('suggest_week')).length === 1 && (await page.$$(H + '.mb-pick-row')).length === 2);
      await click('.mb-pick-plan'); await wait(200);
      let po = await page.evaluate(() => window.__posts);
      check(L + ': Plan for saves that one pick', po.length === 1 && po[0].action === 'meal_apply' && po[0].picks.length === 1 && po[0].picks[0].meal === 'Shakshuka', J(po));
      await click('.mb-sub-soon'); await wait(200);
      check(L + ': Use soon lists what’s going off', (await txt('.mb-soon-row')).length === 1 && /Spinach/.test((await txt('.mb-soon-row'))[0]));
      await reset(); await click('.mb-soon-used'); await wait(200);
      const oh = await calls('onhand_set');
      check(L + ': …✓ Used marks it used', oh.length === 1 && oh[0].id === 'OH-1' && oh[0].status === 'used');
      await click('.mb-sub-try'); await wait(200);
      check(L + ': To try: recipes never made', J(await page.$$eval(H + '.mb-try-row .mb-name', ns => ns.map(n => n.textContent))) === '["Shakshuka"]');
      await click('.mb-try-plan'); await wait(150);
      check(L + ': …Plan it offers only open nights', (await page.$$(H + '.mb-pick:not([disabled])')).length >= 1 && (await page.$$(H + '.mb-pick[data-week="1"][data-day="Mon"][disabled]')).length === 1);
      await reset(); await click('.mb-pick[data-week="1"][data-day="Tue"]'); await wait(200);
      sm = await calls('set_meal');
      check(L + ': …and plans it there', sm.length === 1 && sm[0].mealName === 'Shakshuka' && sm[0].day === 'Tue' && sm[0].weekStart === NEXT_MONDAY, J(sm));
      await reset(); await click('.mb-sub-shop'); await wait(250);
      check(L + ': Ingredients: one card per store', J(await page.$$eval(H + '.mb-store .mb-storeh b', ns => ns.map(n => n.textContent))) === J(['🛒 Kroger', '🛒 Costco']));
      check(L + ': …what’s on a list already is ticked and fixed', (await page.$$(H + '.mb-have')).length === 1 && (await page.$$(H + '.mb-ing input[disabled]')).length === 1);
      check(L + ': …the button counts what it will add', /Add 3 to 2 lists/.test((await txt('.mb-ing-add'))[0] || ''), (await txt('.mb-ing-add'))[0]);
      await page.$eval(H + 'input[aria-label="Add eggs"]', n => n.click());
      await page.selectOption(H + 'select[aria-label="Store for beef"]', 'k'); await wait(100);
      check(L + ': …unticking one and changing a store updates it', /Add 2 to 1 list$/.test((await txt('.mb-ing-add'))[0] || ''), (await txt('.mb-ing-add'))[0]);
      await click('.mb-ing-add'); await wait(250);
      po = await page.evaluate(() => window.__posts);
      check(L + ': Add sends each item with its store', po.length === 1 && po[0].action === 'meal_ingredients_add' && J(po[0].items) === J([{ name: 'feta', tabId: 'k' }, { name: 'beef', tabId: 'k' }]), J(po));
      check(L + ': …and says where they went', /Added 2 to Kroger and Costco/.test((await txt('.mb-toast'))[0] || ''));
      check(L + ': no sideways scroll on Ideas', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
      await page.evaluate(() => window.__mount()); await wait(400);
      check(L + ': the tab chosen is remembered', (await page.$eval(H + '.mb-tab-ideas', b => b.getAttribute('aria-pressed'))) === 'true');

      // ---- reachable from Home Front › Kitchen, even with meal_planner off ----
      if (!QUICK) {
        const row = await page.evaluate(kind => { document.querySelectorAll('#hfprobe').forEach(n => n.remove()); const host = document.createElement('div'); host.id = 'hfprobe'; document.body.appendChild(host);
          window.apiGet = (u, t, p) => Promise.resolve(p && p.action === 'meal_plan' ? window.__fixture() : { ok: true, items: [], recipes: [], takeouts: [] });
          const Tab = kind === 'lite' ? HomeFrontLiteTab : HomeFrontTab;
          ReactDOM.createRoot(host).render(React.createElement(Tab, { apiUrl: 'https://vera.test/exec', apiToken: 't', features: { meal_planner: false, takeouts: true, pantry: true } }));
          return new Promise(r => setTimeout(() => { const k = Array.from(host.querySelectorAll('.hf-group')).find(b => b.textContent.indexOf('Kitchen') !== -1); if (k) k.click();
            setTimeout(() => { const btn = Array.from(host.querySelectorAll('.subtab-btn')).find(b => b.textContent.indexOf('Meal Plan') !== -1); if (btn) btn.click();
              setTimeout(() => r({ btn: !!btn, labels: Array.from(host.querySelectorAll('.subtab-btn')).map(b => b.textContent), weeks: host.querySelectorAll('.mp-week').length, seg: host.querySelectorAll('.mb-seg').length }), 600); }, 200); }, 500)); }, kind);
        check(L + ': Kitchen has Meal Plan with the flag off, next to Takeouts and Pantry', row.btn && row.labels.some(l => /Takeouts/.test(l)) && row.labels.some(l => /Pantry/.test(l)), J(row.labels));
        check(L + ': …and it opens the new page', row.seg === 1, J(row));
      }
      check(L + ': no page errors', errs.length === 0, errs.join(' | '));
      await page.close();
    }
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
