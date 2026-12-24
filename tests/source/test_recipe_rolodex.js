// Kitchen › Recipes › Rolodex (RecipeBook in both dashboards). Pins:
//  - the full dashboard opens on Rolodex with a Cards | Rolodex switch; lite (rolodexOnly) has no switch;
//  - divider tabs: All, each cuisine A–Z, Other for none, with counts; cards A–Z inside a tab;
//  - the front: cuisine, n of N, photo or plate, name, time, servings, last made; a tap flips it;
//  - the back: ingredients scaled with − / +, Add to the list (scaled), Cooking mode, Full recipe
//    (that card's detail, then back to the rolodex), Plan it (full only), Edit (the form, filled in);
//  - moving: Next / Previous, wrap-around, ← → on the card box, a swipe; the search narrows the box.
// Invented recipes.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const APP = read('docs/app.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const block = s => s.slice(s.indexOf('// ---- RecipeBook (Kitchen'), s.indexOf('// ---- /RecipeBook ----'));

console.log('\nthe tabs and the order');
const U = { String, Number, Math, JSON, Date, RegExp, isNaN, Object, Array }; vm.createContext(U);
const fn = name => { const a = APP.indexOf('function ' + name + '('); let d = 0, j = APP.indexOf('{', APP.indexOf(')', a)); for (; j < APP.length; j++) { if (APP[j] === '{') d++; else if (APP[j] === '}' && --d === 0) break; } return APP.slice(a, j + 1); };
vm.runInContext("var RB_ROLO_COLS=['a','b','c','d','e','f','g','h'];\n" + ['rbRoloCuisine_', 'rbRoloTabs_', 'rbRoloList_', 'rbRoloSlot_'].map(fn).join('\n'), U);
const R = [{ row: 2, name: 'Shawarma bowls', cuisine: 'Lebanese' }, { row: 3, name: 'Pasta e ceci', cuisine: 'Italian' }, { row: 4, name: 'Lentil soup', cuisine: 'Lebanese' },
  { row: 5, name: 'Toast', cuisine: '' }, { row: 6, name: 'Arancini', cuisine: ' Italian ' }];
check('tabs: All, cuisines A–Z, Other last, with counts', J(U.rbRoloTabs_(R)) === J([{ name: 'All', n: 5 }, { name: 'Italian', n: 2 }, { name: 'Lebanese', n: 2 }, { name: 'Other', n: 1 }]), J(U.rbRoloTabs_(R)));
check('no Other tab when every recipe has a cuisine', !U.rbRoloTabs_(R.slice(0, 3)).some(t => t.name === 'Other'));
check('cards A–Z inside a tab; blank cuisine is Other', J(U.rbRoloList_(R, 'All').map(r => r.row)) === '[6,4,3,2,5]' && J(U.rbRoloList_(R, 'Lebanese').map(r => r.row)) === '[4,2]' && J(U.rbRoloList_(R, 'Other').map(r => r.row)) === '[5]');
check('a cuisine keeps the same colour', U.rbRoloSlot_('Italian') === U.rbRoloSlot_('Italian') && U.rbRoloSlot_('Italian') >= 0 && U.rbRoloSlot_('Italian') < 8);
check('the two dashboards share the block word for word', block(APP).length > 1000 && block(APP) === block(read('docs/dashboard-lite.html')));
check('lite shows it Rolodex only', /<RecipeBook apiUrl=\{apiUrl\} apiToken=\{apiToken\} rolodexOnly=\{true\} \/>/.test(read('docs/dashboard-lite.html')));

const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
(async () => {
  if (!HAS_BROWSER) { console.log('\n(the screen: skipped, no browser here)\n\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }
  const { chromium } = require('playwright');
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const LIST = [
    { row: 2, name: 'Shawarma bowls', cuisine: 'Lebanese', servings: '4', prepTime: '35 min', ingredients: '1 1/2 lb chicken; 2 cups rice; 3 cloves garlic', directions: 'Roast it', lastMade: 'recent', photo: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' },
    { row: 3, name: 'Pasta e ceci', cuisine: 'Italian', servings: '4', prepTime: '25 min', ingredients: '200 g pasta; 1 can chickpeas', directions: 'Boil' },
    { row: 4, name: 'Lentil soup', cuisine: 'Lebanese', prepTime: '1 hr', ingredients: '1 cup lentils', directions: 'Simmer' },
    { row: 5, name: 'Toast', cuisine: '', prepTime: '5', ingredients: '' }];
  for (const [mode, width] of [['full', 390], ['full', 1280], ['lite', 390]]) {
    const L = mode + ' @' + width;
    console.log('\n' + L);
    const page = await browser.newPage({ viewport: { width, height: 1000 }, hasTouch: width < 500 });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.addInitScript(({ list }) => {
      window.__calls = [];
      const t = new Date(), iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      window.__list = list.map(r => Object.assign({}, r, { lastMade: r.lastMade === 'recent' ? iso(new Date(t.getFullYear(), t.getMonth(), t.getDate() - 21)) : (r.lastMade || '') }));
      window.fetch = function(url, opt) {
        let p = {}; try { new URL(url).searchParams.forEach((v, k) => { p[k] = v; }); } catch (e) {}
        if (opt && opt.body) { try { Object.assign(p, JSON.parse(opt.body)); } catch (e) {} }
        window.__calls.push(p);
        const body = p.action === 'recipes' ? { ok: true, recipes: window.__list } : p.action === 'recipe_to_shopping' ? { ok: true, count: 3 } : { ok: true };
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
      };
    }, { list: LIST });
    if (mode === 'full') await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'load' });
    else {   // the real lite page, compiled by Babel as it runs
      const LITE = read('docs/dashboard-lite.html');
      const vendor = { 'react.production.min.js': read('docs/react.min.js'), 'react-dom.production.min.js': read('docs/react-dom.min.js'), 'babel.min.js': fs.readFileSync(require.resolve('@babel/standalone/babel.min.js'), 'utf8') };
      await page.route('**/*', route => { const url = route.request().url();
        if (url.startsWith('https://vera.test/dashboard-lite.html')) return route.fulfill({ contentType: 'text/html', body: LITE });
        for (const n of Object.keys(vendor)) if (url.includes(n)) return route.fulfill({ contentType: 'application/javascript', body: vendor[n] });
        return route.fulfill({ contentType: 'application/json', body: '{"ok":false}' }); });
      await page.goto('https://vera.test/dashboard-lite.html', { waitUntil: 'networkidle' });
    }
    await page.waitForFunction(() => typeof RecipeBook === 'function', null, { timeout: 20000 }).catch(() => {});
    await page.evaluate(lite => { document.body.innerHTML = '<div id="rc" style="padding:0 16px"></div>';
      ReactDOM.createRoot(document.getElementById('rc')).render(React.createElement(RecipeBook, { apiUrl: 'https://vera.test/exec', apiToken: 't', rolodexOnly: lite,
        PlanSheet: lite ? null : function() { return React.createElement('div', { className: 'plan-open' }, 'plan'); }, onPlan: () => {}, onLoadWeeks: () => Promise.resolve({ weeks: [] }) })); }, mode === 'lite');
    await page.waitForTimeout(400);
    const front = () => page.$eval('#rc .rbr-card', n => n.dataset.recipe);
    if (mode === 'full') check(L + ': opens on Rolodex, with a Cards | Rolodex switch', !!(await page.$('#rc .rbr')) && !(await page.$('#rc .rb-list')) && (await page.$eval('#rc .rb-view-rolo', n => n.getAttribute('aria-selected'))) === 'true');
    else check(L + ': Rolodex only, no switch, no grid', !!(await page.$('#rc .rbr')) && !(await page.$('#rc .rb-views')) && !(await page.$('#rc .rb-list')));
    check(L + ': Add a recipe stays', !!(await page.$('#rc .rb-add')));
    const tabs = await page.$$eval('#rc .rbr-tab', ns => ns.map(n => n.textContent));
    check(L + ': divider tabs with counts', J(tabs) === J(['All 4', 'Italian 1', 'Lebanese 2', 'Other 1']), J(tabs));
    check(L + ': the first card A–Z: Lentil soup, 1 of 4, a plate drawing, no chips', (await front()) === 'Lentil soup' && /1 of 4/.test(await page.$eval('#rc .rbr-pos', n => n.textContent)) && !!(await page.$('#rc .rbr-front svg')) && !(await page.$('#rc .rb-chips')));
    await page.click('#rc .rbr-next'); await page.waitForTimeout(40);
    check(L + ': Next moves A–Z', (await front()) === 'Pasta e ceci');
    await page.click('#rc .rbr-next'); await page.waitForTimeout(40);
    check(L + ': the front: cuisine, photo, time, servings, last made', (await front()) === 'Shawarma bowls' && (await page.$eval('#rc .rbr-cuisine', n => n.textContent)) === 'Lebanese' && !!(await page.$('#rc .rbr-front img'))
      && /35 min/.test(await page.$eval('#rc .rbr-front', n => n.textContent)) && /Serves 4/.test(await page.$eval('#rc .rbr-front', n => n.textContent)) && (await page.$eval('#rc .rbr-made', n => n.textContent)) === 'Made 3 weeks ago');
    await page.click('#rc .rbr-front'); await page.waitForTimeout(40);
    check(L + ': a tap flips it to the ingredients', !!(await page.$('#rc .rbr-back')) && J(await page.$$eval('#rc .rbr-ings li', ns => ns.map(n => n.textContent))) === J(['1 1/2 lb chicken', '2 cups rice', '3 cloves garlic']));
    await page.click('#rc .rbr-more'); await page.click('#rc .rbr-more'); await page.waitForTimeout(40);
    check(L + ': more servings scale the ingredients (4 → 6)', (await page.$eval('#rc .rbr-count', n => n.textContent)) === '6' && J(await page.$$eval('#rc .rbr-ings li', ns => ns.map(n => n.textContent))) === J(['2 1/4 lbs chicken', '3 cups rice', '4 1/2 cloves garlic']));
    await page.evaluate(() => { window.__calls = []; }); await page.click('#rc .rbr-shop'); await page.waitForTimeout(80);
    check(L + ': Add to the list sends the scaled lines and says so', (await page.evaluate(() => window.__calls)).some(x => x.action === 'recipe_to_shopping' && x.row === '2' && x.items === '2 1/4 lbs chicken;3 cups rice;4 1/2 cloves garlic')
      && /3 added to the list for Shawarma bowls/.test(await page.$eval('#rc .rb-msg', n => n.textContent)));
    check(L + (mode === 'lite' ? ': no Plan it on lite' : ': Plan it opens the week picker'), mode === 'lite' ? !(await page.$('#rc .rbr-plan')) : await (async () => { await page.click('#rc .rbr-plan'); await page.waitForTimeout(40); return !!(await page.$('.plan-open')); })());
    await page.click('#rc .rbr-cook'); await page.waitForTimeout(60);
    check(L + ': Cooking mode, at 6 servings', !!(await page.$('.rb-cook')) && /2 1\/4 lbs chicken/.test(await page.$eval('.rb-cook-ings', n => n.textContent)));
    await page.click('.rb-cook-close'); await page.waitForTimeout(40);
    await page.click('#rc .rbr-full'); await page.waitForTimeout(60);
    check(L + ': Full recipe opens that card\'s detail', !(await page.$('#rc .rbr')) && J(await page.$$eval('#rc .rb-card', ns => ns.map(n => n.dataset.recipe))) === J(['Shawarma bowls']) && !!(await page.$('#rc .rb-detail')));
    const backTxt = await page.$eval('#rc .rb-back-rolo', n => n.textContent);
    await page.click('#rc .rb-back-rolo'); await page.waitForTimeout(60);
    check(L + ': …and Back to the rolodex returns', !!(await page.$('#rc .rbr')) && backTxt === '‹ Back to the rolodex', backTxt);
    await page.click('#rc .rbr-tab[data-tab="Lebanese"]'); await page.waitForTimeout(40);
    check(L + ': a cuisine tab: its cards A–Z, from the first', (await front()) === 'Lentil soup' && /1 of 2/.test(await page.$eval('#rc .rbr-pos', n => n.textContent)));
    await page.click('#rc .rbr-prev'); await page.waitForTimeout(40);
    check(L + ': Previous wraps around', (await front()) === 'Shawarma bowls');
    await page.focus('#rc .rbr-stage'); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(40);
    check(L + ': → on the card box moves', (await front()) === 'Lentil soup');
    await page.keyboard.press(' '); await page.waitForTimeout(40);
    check(L + ': Space flips', !!(await page.$('#rc .rbr-back')));
    await page.click('#rc .rbr-flipback'); await page.waitForTimeout(40);
    if (width < 500) {
      const box = await page.$eval('#rc .rbr-stage', n => { const r = n.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + 200 }; });
      await page.evaluate(b => { const el = document.querySelector('#rc .rbr-stage'); const mk = (type, x) => { const t = new Touch({ identifier: 1, target: el, clientX: x, clientY: b.y }); el.dispatchEvent(new TouchEvent(type, { bubbles: true, touches: type === 'touchend' ? [] : [t], changedTouches: [t] })); }; mk('touchstart', b.x + 80); mk('touchend', b.x - 80); }, box);
      await page.waitForTimeout(40);
      check(L + ': a swipe left moves to the next card', (await front()) === 'Shawarma bowls');
    }
    await page.click('#rc .rbr-tab[data-tab="All"]'); await page.fill('#rc .rb-search', 'chickpea'); await page.waitForTimeout(60);
    check(L + ': the search narrows the box and its tabs', (await front()) === 'Pasta e ceci' && J(await page.$$eval('#rc .rbr-tab', ns => ns.map(n => n.textContent))) === J(['All 1', 'Italian 1']));
    await page.fill('#rc .rb-search', ''); await page.waitForTimeout(40);
    await page.click('#rc .rbr-front'); await page.waitForTimeout(40); await page.click('#rc .rbr-edit'); await page.waitForTimeout(60);
    check(L + ': Edit opens the form filled in', /Edit Lentil soup/.test(await page.$eval('#rc .rb-form', n => n.textContent)));
    await page.click('#rc .rb-cancel');
    if (mode === 'full') { await page.click('#rc .rb-view-cards'); await page.waitForTimeout(60); check(L + ': Cards shows the grid', !!(await page.$('#rc .rb-list')) && !(await page.$('#rc .rbr')) && !!(await page.$('#rc .rb-chips'))); }
    check(L + ': no sideways scroll, no page errors', !(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)) && !errs.length, errs.join(' | '));
    if (process.env.ZZ_SHOTS && width === 390 && mode === 'lite') await page.screenshot({ path: path.join(__dirname, 'zz_rolodex_lite.png') });
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  FAIL crashed: ' + (e && e.stack || e)); console.log('\n' + pass + ' passed, ' + (fail + 1) + ' failed'); process.exit(1); });
