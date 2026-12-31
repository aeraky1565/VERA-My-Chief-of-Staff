// The Lite Layout: each person's own tab order, top row, bottom bar and where Lite's screens sit
// (the "Lite Layout" tab in the VERA sheet, LiteLayout.js), and Lite's new Health tab. Pins:
//  - no layout: the standard Lite (no top row, the standard bar);
//  - the rules (in the page): every screen listed once, a moved screen sits under its new tab and
//    re-arranges both tabs, a hidden screen is left out wherever it sits, bar slots and the centre;
//  - the page: the top row in order, the bar from the layout, Money holding Which card (moved from
//    Shopping) with "Card perks" renamed, Shopping without it, All following the layout, Health with
//    Prescriptions, Coverage and Eyes, and Family without them. The REAL lite page, invented data.
const { chromium, devices } = require('playwright');
const fs = require('fs'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const PAGES = process.env.VERA_PAGES_ROOT || ROOT;
const LITE = fs.readFileSync(path.join(PAGES, 'docs/dashboard-lite.html'), 'utf8');
const APP = fs.readFileSync(path.join(PAGES, 'docs/app.js'), 'utf8');

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n))
                             : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;

// Victoria's layout: Money gets the cards (Which card moved from Shopping), Health on the top row.
const LAYOUT = {
  mains: [
    { id: 'overview', label: '', icon: '', order: 1, top: true, bar: 1 },
    { id: 'chat', label: '', icon: '', order: 2, top: true, bar: 3 },
    { id: 'shopping', label: '', icon: '', order: 3, top: true, bar: 2 },
    { id: 'finances', label: 'Money', icon: '💰', order: 4, top: true, bar: null },
    { id: 'health', label: '', icon: '', order: 5, top: true, bar: null },
    { id: 'travel', label: 'Trips', icon: '', order: 6, top: false, bar: 4 }],
  screens: [
    { screen: 'shopping/cheat', main: 'finances', group: 'Cards', order: 13, label: '' },
    { screen: 'finances/cards', main: 'finances', group: 'Cards', order: 12, label: 'Card perks' }],
};
const DATA = {
  whoami: { ok: true, name: 'Victoria', view: 'lite', hidden: [] },
  status: { ok: true, features: {}, rosterLinks: {} },
  shopping: { ok: true, stores: [{ tabId: 't1', storeName: 'Costco', items: [{ index: 0, text: 'Eggs', done: false }] }] },
  cards: { ok: true, cards: [{ id: 'CC-1', cardName: 'Gold', owner: 'Victoria', active: 'Yes', annualFee: 0, network: 'Amex' }],
    rewards: [{ cardName: 'Gold', category: 'Groceries', rate: '4', rateType: 'x points' }], programs: [], perks: [] },
  get_coupons: { ok: true, coupons: [] },
  prescriptions: { ok: true, prescriptions: [{ id: 'RX-1', person: 'Victoria', medication: 'Vitamin D', active: 'Yes', refillDate: '2027-01-28' }] },
  pto: { ok: true, ahmedStats: { upcomingTravel: [] } },
};

async function open(browser, opts, who) {
  const vendor = {
    'react.production.min.js': fs.readFileSync(path.join(PAGES, 'docs/react.min.js'), 'utf8'),
    'react-dom.production.min.js': fs.readFileSync(path.join(PAGES, 'docs/react-dom.min.js'), 'utf8'),
    'babel.min.js': fs.readFileSync(require.resolve('@babel/standalone/babel.min.js'), 'utf8'),
  };
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  const errors = [], calls = [];
  page.on('pageerror', e => errors.push(String(e.message || e)));
  await page.clock.setFixedTime(new Date(2027, 0, 25, 9, 0, 0));
  await page.route('**/*', route => {
    const u = route.request().url();
    for (const n of Object.keys(vendor)) if (u.includes(n)) return route.fulfill({ contentType: 'application/javascript', body: vendor[n] });
    if (u.indexOf('/exec') !== -1) {
      const p = new URL(u).searchParams, a = p.get('action');
      calls.push(a);
      let body = DATA[a] || { ok: true };
      if (a === 'whoami') body = Object.assign({}, body, who || {});
      return route.fulfill({ contentType: 'application/json', body: J(body) });
    }
    if (u.startsWith('https://vera.test/')) return route.fulfill({ contentType: 'text/html', body: LITE });
    return route.fulfill({ contentType: 'application/json', body: '{"ok":false}' });
  });
  await page.addInitScript(() => { localStorage.setItem('vera_url', 'https://vera.test/exec'); localStorage.setItem('vera_token', 't'); localStorage.setItem('vera_install_tip_done', '1'); });
  await page.goto('https://vera.test/dashboard-lite.html', { waitUntil: 'networkidle' });
  await page.waitForSelector('.lite-bar', { timeout: 15000 });
  await page.waitForTimeout(600);
  return { ctx, page, errors, calls };
}
const txt = (page, sel) => page.$$eval(sel, ns => ns.map(n => n.textContent.trim()));
const go = async (page, sel) => { await page.click(sel); await page.waitForTimeout(350); };
const noSideScroll = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });

  console.log('\nno layout: the standard Lite');
  {
    const { ctx, page, errors } = await open(browser, devices['iPhone 13']);
    check('no top row', (await page.$('.lite-top')) === null);
    check('the standard bar', J(await page.$$eval('.lite-bar-btn', ns => ns.map(n => n.dataset.bar))) === J(['overview', 'shopping', 'chat', 'travel', 'all']));
    await go(page, '.lite-bar-btn[data-bar="all"]');
    await go(page, '.lite-app[data-open="health/coverage"]');
    check('Health is a main tab: Care (Prescriptions, Coverage, Eyes) and Body (My routine, Movement, #310 #307)', (await page.$('.vn-lite_health')) !== null
      && J(await page.$$eval('.vn-lite_health .vn-tile', ns => ns.length)) === '2' && J(await txt(page, '.vn-lite_health .vn-chips .subtab-btn')) === J(['💊 Prescriptions', '🩺 Coverage', '👓 Eyes']), J(await txt(page, '.vn-lite_health .subtab-btn')));
    check('…and Coverage is open', await page.$eval('.vn-lite_health .subtab-btn[aria-selected="true"]', n => n.textContent).catch(() => '') === '🩺 Coverage');
    const fam = await page.evaluate(() => vnGroupsFor_('lite_family', LITE_FAMILY_TABS).map(g => g.label));
    check('Family is Planning, Gifts and Contacts (Health moved out)', J(fam) === J(['Planning', 'Gifts', 'Contacts']), J(fam));
    check('no script errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }


  console.log('\nAccess: every subtab listed, and hiding works for Home Front, Finances and PTO');
  {
    const { ctx, page } = await open(browser, { viewport: { width: 390, height: 800 } });
    const r = await page.evaluate(() => {
      const fullMains = [{ id: 'home', label: 'Home' }, { id: 'shopping', label: 'Shopping' }, { id: 'home_front', label: 'Home Front' }, { id: 'pto', label: 'PTO Planner' }, { id: 'travel', label: 'Travel' }, { id: 'finances', label: 'Finances' }];
      const full = veraAccessCatalog_('full', fullMains);
      const lite = veraAccessCatalog_('lite', TOP_TABS.map(t => ({ id: t.id, label: t.label })));
      const ids = full.map(c => c.id);
      VERA_ACCESS = { dash: 'full', hidden: { 'full:home_front/recipes': true, 'full:finances/budget': true } };
      const hf = hfGroupsFor_([{ id: 'meal_plan' }, { id: 'recipes' }, { id: 'pantry' }], HF_GROUPS, 'home_front').map(g => g.tabs.map(t => t.id).join('+'));
      const hfNoMenu = hfGroupsFor_([{ id: 'meal_plan' }, { id: 'recipes' }], HF_GROUPS).map(g => g.tabs.map(t => t.id).join('+'));
      const fin = finGroupsFor_([{ id: 'summary' }, { id: 'budget' }, { id: 'phone' }], FIN_GROUPS, 'finances').map(g => g.id + ':' + g.tabs.map(t => t.id).join('+'));
      VERA_ACCESS = { dash: 'lite', hidden: { 'lite:lite_finances/budget': true, 'lite:lite_home_front/pantry': true } };
      const lfin = finGroupsFor_(FINANCE_TABS, FIN_GROUPS_LITE, 'lite_finances')[0].tabs.map(t => t.id);
      const can = [liteCanOpen_('finances', 'fin_budget'), liteCanOpen_('finances', 'fin_phone'), liteCanOpen_('home_front', 'pantry'), liteCanOpen_('home_front', 'recipes'), liteCanOpen_('finances', 'tax')];
      VERA_ACCESS = null;
      return { ids, n: full.length, hf, hfNoMenu, fin, lfin, can,
        order: ids.indexOf('full:home_front/household') > ids.indexOf('full:finances') && ids.indexOf('full:pto/ahmed') > ids.indexOf('full:home_front/resell') && ids.indexOf('full:travel/ideas') > ids.indexOf('full:pto/nextyear') && ids.indexOf('full:finances/summary') > ids.indexOf('full:travel/gifts'),
        tab: (full.find(c => c.id === 'full:finances/budget') || {}).tab, pto: ids.filter(i => /^full:pto\//.test(i)),
        rx: lite.find(c => c.id === 'lite:lite_health/prescriptions'), oldRx: lite.some(c => c.id === 'lite:lite_family/prescriptions'),
        lite: ['lite:lite_home_front/meal_plan', 'lite:lite_finances/budget', 'lite:lite_health/eyes', 'lite:lite_health/coverage', 'lite:health'].every(i => lite.some(c => c.id === i)) };
    });
    check('Access · Full lists every Home Front, Finances and PTO subtab', ['full:home_front/household', 'full:home_front/resell', 'full:finances/summary', 'full:finances/tax'].every(i => r.ids.includes(i)) && J(r.pto) === J(['full:pto/ahmed', 'full:pto/victoria', 'full:pto/nextyear']), J(r.pto));
    check('…each section’s rows together, in the dashboard’s order', r.order);
    check('…labelled by group: "Day to day › budget"', r.tab === 'Day to day › budget', r.tab);
    check('Access · Lite lists Home, Money and Health screens', r.lite);
    check('Prescriptions moved to Health, keeping its ticks (was)', r.rx && r.rx.was === 'lite_family/prescriptions' && !r.oldRx, J(r.rx));
    check('a hidden Home Front section leaves its group', J(r.hf) === J(['meal_plan+pantry']), J(r.hf));
    check('…but only where the menu is named', J(r.hfNoMenu) === J(['meal_plan+recipes']), J(r.hfNoMenu));
    check('a hidden Finances subtab leaves its group', J(r.fin) === J(['overview:summary', 'day:phone']), J(r.fin));
    check('Lite’s Money and Home hide by their own rows (fin_ dropped)', !r.lfin.includes('fin_budget') && r.lfin.includes('fin_summary') && J(r.can) === J([false, true, false, true, true]), J([r.lfin, r.can]));
    check('PTO hides its hidden subtabs and opens the first one left', /\.filter\(function\(t\)\{return veraCan_\('pto\/'\+t\.id\);\}\);var ptoCur=subTabs\.some/.test(APP) && /ptoCur==='victoria'&&/.test(APP));
    check('the full dashboard names its menus (Home Front, Finances)', /React\.createElement\(HfNav,\{tabs:subTabs,menu:'home_front'/.test(APP) && /React\.createElement\(FinNav,\{tabs:subTabs,menu:'finances'/.test(APP));
    await ctx.close();
  }

  // Money opens on Summary and Home on the Meal Plan: hidden, each moves off to the first one left.
  for (const [tab, hid, sel, want] of [['finances', 'lite:lite_finances/summary', '.fin-tabs', '📊 Budget'], ['home_front', 'lite:lite_home_front/meal_plan', '.hf-tabs', '🍽️ Cookbook']]) {
    const { ctx, page, errors } = await open(browser, devices['iPhone 13'], { hidden: [hid], opensOn: tab });
    await page.waitForTimeout(400);
    const on = await page.$eval(sel + ' .subtab-btn[aria-selected="true"]', n => n.textContent).catch(() => '');
    check('a hidden ' + tab + ' screen moves off to the first one left (' + want + ')', on === want, on + ' / ' + J(await txt(page, sel + ' .subtab-btn')));
    check('…and has no button', !(await txt(page, sel + ' .subtab-btn')).some(t => /Summary|Meal Plan/.test(t)));
    check('no script errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  console.log('\nthe rules (in the page)');
  {
    const { ctx, page } = await open(browser, { viewport: { width: 390, height: 800 } });
    const r = await page.evaluate(L => {
      const all = liteScreens_();
      const p = liteLayoutPlan_(L, () => true);
      VERA_ACCESS = { dash: 'lite', hidden: { 'lite:lite_shopping/cheat': true } };
      const hid = liteLayoutPlan_(L, liteScreenCan_);
      VERA_ACCESS = null;
      const seeded = liteLayoutPlan_({ mains: [{ id: 'overview', order: 1, bar: 1 }], screens: all.map(s => ({ screen: s.key, main: s.tab, group: s.group.label, order: s.n })) }, () => true);
      return {
        n: all.length, keys: new Set(all.map(s => s.key)).size, none: liteLayoutPlan_(null), empty: liteLayoutPlan_({ mains: [], screens: [] }),
        money: p.tabs.finances.groups.map(g => [g.label, g.items]), shop: p.tabs.shopping.groups.map(g => g.items),
        changed: Object.keys(p.tabs).filter(t => p.tabs[t].changed), where: p.where['shopping/cheat'], label: p.tabs.finances.labels['finances/cards'],
        top: p.top.map(m => m.label), bar: liteBarItems_(p).map(b => b.id + (b.center ? '*' : '') + (b.sub ? '/' + b.sub : '')),
        hidMoney: hid.tabs.finances.groups.map(g => g.items), seededChanged: Object.keys(seeded.tabs).filter(t => seeded.tabs[t].changed),
        std: liteBarItems_(null) === LITE_BAR, allMoney: (liteAllGroups_(p).filter(g => g.label === 'Money')[0] || {}).items,
        keyOf: [liteScreenKey_('finances', 'fin_budget'), liteScreenKey_('finances', 'tax'), liteScreenKey_('shopping', ''), liteScreenKey_('health', 'eyes')],
      };
    }, LAYOUT);
    check('every Lite screen is listed once (My routine and Movement, #310 #307, make 45)', r.n === r.keys && r.n === 45, r.n + ' / ' + r.keys);
    check('no layout, or an empty one: the standard Lite', r.none === null && r.empty === null);
    check('Which card moved to Money › Cards, after Card perks', J(r.money[r.money.length - 2]) === J(['Cards', ['finances/cards', 'shopping/cheat']]) || J(r.money.find(g => g[0] === 'Cards')) === J(['Cards', ['finances/cards', 'shopping/cheat']]), J(r.money));
    check('…and left Shopping', J(r.shop) === J([['shopping/lists'], ['shopping/ourlists'], ['shopping/coupons']]), J(r.shop));
    check('both tabs are re-arranged; the others aren’t', J(r.changed) === J(['shopping', 'finances']), J(r.changed));
    check('it sits under Money; Card perks is renamed, keeping its icon', r.where === 'finances' && r.label === '📇 Card perks', r.where + ' ' + r.label);
    check('the top row in order, with its own labels', J(r.top) === J(['Today', 'Chat', 'Shopping', 'Money', 'Health']), J(r.top));
    check('the bar by slot, then All; the middle one in the centre; Lists and Trips open their screen', J(r.bar) === J(['overview', 'shopping/lists', 'chat*', 'travel/trips', 'all']), J(r.bar));
    check('a hidden screen is left out wherever it sits', !J(r.hidMoney).includes('shopping/cheat'), J(r.hidMoney));
    check('the layout VERA first writes (the standard places) changes nothing', J(r.seededChanged) === '[]', J(r.seededChanged));
    check('no layout: the standard bar', r.std);
    check('All follows the layout: Money lists Cards', J(r.allMoney).includes('Cards'), J(r.allMoney));
    check('screen keys: Money drops fin_, Tax keeps its id', J(r.keyOf) === J(['finances/budget', 'finances/tax', '', 'health/eyes']), J(r.keyOf));
    await ctx.close();
  }

  for (const [label, opts] of [['iPhone 13', devices['iPhone 13']], ['1280', { viewport: { width: 1280, height: 900 } }]]) {
    console.log('\nVictoria’s layout, on ' + label);
    const { ctx, page, errors, calls } = await open(browser, opts, { layout: LAYOUT });
    check('the top row: Today, Chat, Shopping, Money, Health', J(await txt(page, '.lite-top-btn')) === J(['🌅 Today', '💬 Chat', '🛒 Shopping', '💰 Money', '🩺 Health']), J(await txt(page, '.lite-top-btn')));
    check('the bar from the layout: Trips renamed, Chat in the centre', J(await txt(page, '.lite-bar-btn')) === J(['🌅Today', '🛒Shopping', '💬Chat', '✈️Trips', '▦All'])
      && await page.$eval('.lite-bar-btn.center', n => n.dataset.bar) === 'chat', J(await txt(page, '.lite-bar-btn')));
    check('no sideways scroll with the top row', await noSideScroll(page));
    await go(page, '.lite-top-btn[data-top="finances"]');
    check('Money is re-arranged: its own groups, Cards last', (await page.$('.lay-finances .vn-lay_finances')) !== null
      && J(await txt(page, '.vn-lay_finances .vn-tile')) === J(['🗓️This month', '🎯Saving', '🗂️Paperwork', '💳Cards']), J(await txt(page, '.vn-lay_finances .vn-tile')));
    await go(page, '.vn-lay_finances .vn-tile:has-text("Cards")');
    check('Cards: Card perks, then Which card', J(await txt(page, '.vn-lay_finances .vn-chips .subtab-btn')) === J(['📇 Card perks', '🥇 Which card']), J(await txt(page, '.vn-lay_finances .subtab-btn')));
    await go(page, '.vn-lay_finances .subtab-btn:has-text("Which card")');
    check('Which card opens under Money', (await page.$('.lay-finances .ch-which')) !== null && calls.includes('cards'));
    await go(page, '.lite-top-btn[data-top="shopping"]');
    check('Shopping lost Which card: Lists, Our lists and Coupons', J(await txt(page, '.vn-lay_shopping .vn-tile')) === J(['🛒Lists', '✅Our lists', '🎟️Coupons']), J(await txt(page, '.vn-lay_shopping .vn-tile')));
    check('…and Lists still works (the grocery run, the stores)', /grocery run/i.test(await page.textContent('.lay-shopping')) && /Costco/.test(await page.textContent('.lay-shopping')));
    await go(page, '.lite-bar-btn[data-bar="all"]');
    const sects = await txt(page, '.lite-all .lite-sect');
    check('All follows the layout: the tabs in her order, then More', J(sects.slice(0, 4)) === J(['Shopping', 'Money', 'Health', 'Trips']) && sects[sects.length - 1] === 'More', J(sects));
    check('…Which card isn’t under Shopping any more', !(await page.$('.lite-app[data-open="shopping/cheat"]')));
    await go(page, '.lite-app:has-text("Cards")');
    check('All › Cards opens Money at Card perks', (await page.$('.lay-finances')) !== null && await page.$eval('.vn-lay_finances .subtab-btn[aria-selected="true"]', n => n.textContent).catch(() => '') === '📇 Card perks');
    check('no script errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  console.log('\nhidden in Access · Lite, moved in the layout');
  {
    const { ctx, page, errors } = await open(browser, devices['iPhone 13'], { layout: LAYOUT, hidden: ['lite:lite_shopping/cheat', 'lite:health'] });
    await go(page, '.lite-top-btn[data-top="finances"]');
    await go(page, '.vn-lay_finances .vn-tile:has-text("Cards")');
    check('Which card stays hidden under Money', J(await txt(page, '.vn-lay_finances .subtab-btn')).indexOf('Which card') === -1, J(await txt(page, '.vn-lay_finances .subtab-btn')));
    check('a hidden main tab is off the top row', !(await txt(page, '.lite-top-btn')).some(t => /Health/.test(t)));
    check('no script errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
