// Lists (#284, #292; MyLists.js). Pins:
//  - make a list Just me or Shared; Just me lists only show to whoever made it, Shared to both;
//    only the owner can delete one or make it private again; a deleted list is gone for both;
//  - add one item or several (lines, commas; "call the vet Fri" gets Friday); a single item keeps its
//    note, day, time and who it's for; edit, tick (who ticked it), untick, remove;
//  - export copies the open items into a Google Tasks list once, owner only, and says it's a copy;
//  - Quick list's loose pile becomes a Just me list, and Undo / ticks reach its items;
//  - Sort this list: filed items leave the list;
//  - routes are wired; Life › Lists and lite's Our lists show it; Home no longer lists Quick lists.
// Invented lists.
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const ML = read('MyLists.js'), LISTS = read('Lists.js'), WEB = read('WebApp.js'), APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const blockOf = (src, start, end) => { const a = src.indexOf(start), b = src.indexOf(end, a); return a === -1 || b === -1 ? '' : src.slice(a, b + end.length); };

function fakeSheet(headers) {
  const grid = [headers.slice()];
  return { grid, getLastRow: () => grid.length, getLastColumn: () => headers.length,
    getRange: (r, c, nr, nc) => ({
      getValues: () => Array.from({ length: nr || 1 }, (_, i) => Array.from({ length: nc || 1 }, (_, j) => ((grid[r - 1 + i] || [])[c - 1 + j]) ?? '')),
      setValues: v => v.forEach((row, i) => { grid[r - 1 + i] = grid[r - 1 + i] || []; row.forEach((x, j) => { grid[r - 1 + i][c - 1 + j] = x; }); }),
      setValue: x => { grid[r - 1] = grid[r - 1] || []; grid[r - 1][c - 1] = x; }, setNumberFormat: () => {} }),
    appendRow: row => grid.push(row.slice()), deleteRow: n => grid.splice(n - 1, 1) };
}
function ctx(opts) {
  opts = opts || {};
  const sheets = {}, g = { items: {}, n: 0, fail: opts.gtFail };
  let seq = 0;
  const c = { String, Number, Math, JSON, Date, Object, Array, parseInt, isNaN, Logger: { log() {} },
    Session: { getScriptTimeZone: () => 'UTC' }, Utilities: { formatDate: (d) => new Date(d).toISOString().slice(0, 10) },
    getSpreadsheet: () => ({ getSheetByName: n => sheets[n] || null }),
    ensureSheet: (ss, name, headers) => sheets[name] || (sheets[name] = fakeSheet(headers)), tiSchema_: sh => sh,
    veraNewId_: p => p + '-' + (++seq), veraLocked_: fn => fn(), _veraWho_: { name: 'Ahmed', owner: true },
    gtInsert_: (listId, t) => { if (g.fail) throw new Error('Quota'); const id = 'G' + (++g.n); g.items[listId + '/' + id] = t; return { id }; }, gtListName_: () => 'My Tasks',
    sheets, g };
  vm.createContext(c);
  vm.runInContext(blockOf(LISTS, '// ---- QlRules', '// ---- /QlRules ----') + '\n' + ML, c);
  c.Date = class extends Date { constructor(...a) { if (!a.length) super('2026-12-22T15:00:00Z'); else super(...a); } static now() { return new Date('2026-12-22T15:00:00Z').getTime(); } };
  c.as = (name, owner) => { c._veraWho_ = { name, owner: !!owner }; };
  return c;
}

console.log('\nlists: just me or shared');
{
  const c = ctx();
  let r = c.webMyListSave_({ title: 'Work admin', shared: false });
  check('a Just me list, and the reply says so', r.ok && /Made “Work admin”, just for you\./.test(r.message), J(r));
  const work = r.id;
  r = c.webMyListSave_({ title: 'House', shared: true });
  check('a Shared list', r.ok && /shared with Victoria/.test(r.message));
  const house = r.id;
  check('a list needs a name', c.webMyListSave_({ title: '  ' }).ok === false);
  let v = c.webMyLists_();
  check('Ahmed sees both', J(v.lists.map(l => l.title).sort()) === J(['House', 'Work admin']) && v.lists.every(l => l.mine));
  c.as('Victoria');
  v = c.webMyLists_();
  check('Victoria sees only the shared one', J(v.lists.map(l => l.title)) === J(['House']) && v.lists[0].mine === false && v.lists[0].owner === 'Ahmed' && v.who === 'Victoria' && v.owner === false);
  check('…can’t open the other', c.webMyListAdd_({ listId: work, text: 'peek' }).ok === false);
  check('…can’t delete Ahmed’s list or make it private', c.webMyListDelete_({ id: house }).ok === false && c.webMyListSave_({ id: house, title: 'House', shared: false }).ok === false);
  r = c.webMyListSave_({ title: 'Gift ideas' });
  check('her own Just me list stays hers', (c.as('Ahmed'), !c.webMyLists_().lists.some(l => l.title === 'Gift ideas')));
  r = c.webMyListDelete_({ id: house });
  check('the owner deletes it, for both', r.ok && /Deleted “House”/.test(r.message) && !c.webMyLists_().lists.some(l => l.id === house) && (c.as('Victoria'), !c.webMyLists_().lists.some(l => l.id === house)));
}

console.log('\nitems');
{
  const c = ctx();
  const id = c.webMyListSave_({ title: 'Saturday errands', shared: true }).id;
  let r = c.webMyListAdd_({ listId: id, text: 'milk, eggs\ncall the vet Fri' });
  const items = () => c.webMyLists_().lists[0].items;
  check('several at once: commas and lines; a day at the end is its date', r.ok && r.added.length === 3 && /Added 3 items to Saturday errands\./.test(r.message) && items().find(i => i.text === 'call the vet').due === '2026-12-25', J(items()));
  r = c.webMyListAdd_({ listId: id, text: 'Sort toys to donate', note: 'two bags', due: '2026-12-23', time: '17:00', for: 'victoria' });
  const toys = items().find(i => i.text === 'Sort toys to donate');
  check('one item keeps its note, day, time and who it’s for', toys.note === 'two bags' && toys.due === '2026-12-23' && toys.time === '17:00' && toys.who === 'Victoria' && /Added “Sort toys to donate”/.test(r.message), J(toys));
  check('nothing to add says so', c.webMyListAdd_({ listId: id, text: ' , ' }).ok === false);
  r = c.webMyListItem_({ id: toys.id, text: 'Sort toys', for: 'Both', time: '7pm' });
  const t2 = items().find(i => i.id === toys.id);
  check('editing: text and who; a bad time is cleared', r.ok && t2.text === 'Sort toys' && t2.who === 'Both' && t2.time === '', J(t2));
  c.as('Victoria');
  r = c.webMyListTick_({ id: toys.id, done: true });
  const t3 = items().find(i => i.id === toys.id);
  check('ticking says who did it; done items go last', r.ok && t3.done && t3.doneBy === 'Victoria' && /Done: Sort toys/.test(r.message) && items()[items().length - 1].id === toys.id, J(items().map(i => i.text)));
  r = c.webMyListTick_({ id: toys.id, done: false });
  check('…and unticking puts it back', !items().find(i => i.id === toys.id).done && /Back on the list/.test(r.message));
  const milk = items().find(i => i.text === 'milk');
  r = c.webMyListRemove_({ id: milk.id });
  check('removing an item', r.ok && !items().some(i => i.id === milk.id) && /Removed “milk”/.test(r.message));
  const l = c.webMyLists_().lists[0];
  check('the counts', l.open === 3 && l.done === 0 && c.mlCounts_(l) === '3 open');
}

console.log('\nexport to Google Tasks');
{
  const c = ctx();
  const id = c.webMyListSave_({ title: 'House', shared: true }).id;
  c.webMyListAdd_({ listId: id, text: 'Fix the closet door', for: 'Both', due: '2026-12-27', note: 'hinge' });
  c.webMyListAdd_({ listId: id, text: 'Replace the porch bulb' });
  c.webMyListTick_({ id: c.webMyLists_().lists[0].items.find(i => i.text === 'Replace the porch bulb').id, done: true });
  let r = c.webMyListExport_({ listId: id, gtList: 'L1' });
  const copies = Object.values(c.g.items);
  check('only the open items, with the day and notes', r.ok && r.exported === 1 && copies.length === 1 && copies[0].title === 'Fix the closet door' && copies[0].due === '2026-12-27' && /hinge · For Both · From the VERA list “House”/.test(copies[0].notes), J(copies));
  check('the reply says where, and that it’s a copy', /Exported 1 open item to Google Tasks › My Tasks\. It’s a copy: changes here won’t update it\./.test(r.message), r.message);
  check('a list must be picked', c.webMyListExport_({ listId: id }).ok === false);
  c.as('Victoria');
  check('Victoria can’t export (VERA writes to Ahmed’s account)', /Ahmed’s dashboard only/.test(c.webMyListExport_({ listId: id, gtList: 'L1' }).error));
  const c2 = ctx({ gtFail: true });
  const id2 = c2.webMyListSave_({ title: 'X' }).id; c2.webMyListAdd_({ listId: id2, text: 'a' });
  r = c2.webMyListExport_({ listId: id2, gtList: 'L1' });
  check('Google refuses: it says so, nothing marked', r.ok === false && /Quota/.test(r.error));
}

console.log('\nQuick list and Sort this list');
{
  const c = ctx();
  const r = c.mlFromQuickList_('Weekend', [{ text: 'rake leaves', note: 'bags in garage', date: '2026-12-27' }, { text: 'donate toys', note: '', date: '' }]);
  const l = c.webMyLists_().lists[0];
  check('the loose pile becomes a Just me list with its items', l.title === 'Weekend' && !l.shared && l.items.length === 2 && r.ids.length === 2 && l.items[0].note === 'bags in garage' && l.items[0].due === '2026-12-27', J(l));
  const t = c.webMyListTake_({ listId: r.listId, ids: [r.ids[1]] });
  check('Sort this list: filed items leave it', t.removed === 1 && c.webMyLists_().lists[0].items.length === 1 && /1 filed item left “Weekend”/.test(t.message));
  check('Quick list files its loose pile here, and Undo and ticks reach it', /var loose = rows\.filter\(function\(r\) \{ return r\.home === 'loose'; \}\);/.test(LISTS) && /if \(loose\.length && typeof mlFromQuickList_ === 'function'\) \{/.test(LISTS) && /mlFromQuickList_\(title,/.test(LISTS)
    && /r\.home === 'mylist' && r\.homeId && typeof webMyListRemove_ === 'function'\) webMyListRemove_/.test(LISTS) && /r\.home === 'mylist' && r\.homeId && typeof webMyListTick_ === 'function'\) webMyListTick_/.test(LISTS));
  check('the sort screen says the loose pile goes to Lists', /loose:'A list in Life › Lists'/.test(APP));
}

console.log('\nwiring');
{
  check('routes', /case 'mylists':\s+return jsonOut_\(webMyLists_\(\)\);/.test(WEB) && ['save', 'delete', 'add', 'item', 'tick', 'remove', 'take', 'export'].every(k => new RegExp("case 'mylist_" + k + "':\\s+return jsonOut_\\(webMyList").test(WEB)));
  const a = blockOf(APP, '// ---- MyLists (#284, #292)', '// ---- /MyLists ----'), b = blockOf(LITE, '// ---- MyLists (#284, #292)', '// ---- /MyLists ----');
  check('the screen is the same code on both dashboards', a.length > 2000 && a === b);
  check('full: Life › Lists, with Sort and Export', /\{id:'lists',label:'Lists'\},\{id:'notes',label:'Notes'\}/.test(APP) && /sub==='lists'&&h\(LifeLists,\{apiUrl:a,apiToken:t\}\)/.test(APP) && /h\(MyListsView,\{apiUrl:p\.apiUrl,apiToken:p\.apiToken,onSort:onSort,loadGtLists:/.test(APP));
  check('lite: Shopping › Our lists, without Sort or Export', /\{ id: 'ourlists', label: '✅ Our lists' \}/.test(LITE) && /sub === 'ourlists' \? <MyListsView apiUrl=\{apiUrl\} apiToken=\{apiToken\} \/>/.test(LITE));
  check('Home no longer lists Quick lists; it links to Lists instead', !/React\.createElement\(QlCard,\{apiUrl:apiUrl,apiToken:apiToken,ql:ql\}\)/.test(APP.slice(APP.indexOf('function HomeTab('), APP.indexOf('function HomeTab(') + 200000)) && /className:'ml-home-link',onClick:function\(\)\{try\{localStorage\.setItem\('vera_life_sub','lists'\);\}catch\(e\)\{\}onNavigate\('life'\);\}/.test(APP));
}

const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
(async () => {
  if (!HAS_BROWSER) { console.log('\n(the screens: skipped, no browser here)\n\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }
  const { chromium } = require('playwright');
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const DATA = { ok: true, who: 'Ahmed', owner: true, lists: [
    { id: 'L1', title: 'House', shared: true, owner: 'Ahmed', mine: true, open: 3, done: 1, items: [
      { id: 'i1', text: 'Rake the backyard leaves', note: 'bags in the garage', due: '', time: '', who: 'Ahmed', done: false },
      { id: 'i2', text: 'Sort toys to donate', note: '', due: '', time: '17:00', who: 'Victoria', done: false },
      { id: 'i3', text: 'Fix the closet door', note: '', due: '', time: '', who: 'Both', done: false },
      { id: 'i4', text: 'Replace the porch bulb', note: '', due: '', time: '', who: 'Victoria', done: true, doneBy: 'Victoria' }] },
    { id: 'L2', title: 'Work admin', shared: false, owner: 'Ahmed', mine: true, open: 2, done: 0, items: [] }] };
  for (const [name, file, lite] of [['full', 'docs/index.html', false], ['lite', 'docs/dashboard-lite.html', true]]) {
    for (const width of (process.env.VERA_CTL_FAST ? [390] : [390, 1280])) {
      console.log('\n' + name + ' @' + width);
      const page = await browser.newPage({ viewport: { width, height: 950 } });
      const errs = []; page.on('pageerror', e => errs.push(e.message));
      if (!lite) await page.goto('file://' + path.resolve(ROOT, file), { waitUntil: 'load' });
      else {   // lite loads React and Babel from a CDN: serve the local copies
        const vendor = { 'react.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react.min.js'), 'utf8'), 'react-dom.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react-dom.min.js'), 'utf8'),
          'babel.min.js': fs.readFileSync(require.resolve('@babel/standalone/babel.min.js'), 'utf8') };
        await page.route('**/*', route => { const url = route.request().url();
          if (url.startsWith('https://vera.test/dashboard-lite.html')) return route.fulfill({ contentType: 'text/html', body: LITE });
          for (const n of Object.keys(vendor)) if (url.includes(n)) return route.fulfill({ contentType: 'application/javascript', body: vendor[n] });
          return route.fulfill({ contentType: 'application/json', body: '{"ok":false}' }); });
        await page.goto('https://vera.test/dashboard-lite.html', { waitUntil: 'networkidle' });
      }
      await page.waitForFunction(() => typeof MyListsView === 'function', null, { timeout: 15000 }).catch(() => {});
      await page.evaluate(({ data, lite }) => {
        window.__posts = []; window.__sorted = null; window.confirm = () => true;
        window.apiGet = async (u, t, p) => p.action === 'mylists' ? JSON.parse(JSON.stringify(data)) : p.action === 'google_task_lists' ? { ok: true, lists: [{ id: 'G1', title: 'My Tasks' }, { id: 'G2', title: 'House jobs' }], defaultList: 'G2' } : { ok: true };
        window.apiPost = async (u, t, b) => { window.__posts.push(b); return { ok: true, message: b.action === 'mylist_export' ? 'Exported 3 open items to Google Tasks › House jobs. It’s a copy: changes here won’t update it.' : 'Saved.' }; };
        var rt = document.getElementById('root'); if (rt) rt.style.display = 'none'; var old = document.getElementById('ml'); if (old) old.remove(); var d = document.createElement('div'); d.id = 'ml'; d.style.padding = '0 16px'; document.body.appendChild(d);
        const props = lite ? { apiUrl: 'x', apiToken: 't' } : { apiUrl: 'x', apiToken: 't', onSort: l => { window.__sorted = l.id; }, loadGtLists: () => window.apiGet('x', 't', { action: 'google_task_lists' }) };
        ReactDOM.createRoot(document.getElementById('ml')).render(React.createElement(MyListsView, props));
      }, { data: DATA, lite });
      await page.waitForTimeout(250);
      const cards = await page.$$eval('#ml .ml-card', ns => ns.map(n => n.innerText.replace(/\s+/g, ' ')));
      check(name + ': each list with Shared / Just me and its open count', cards.length === 2 && /House Shared · 3 open/.test(cards[0]) && /Work admin Just me · 2 open/.test(cards[1]), J(cards));
      await page.click('#ml .ml-new'); await page.fill('#ml .ml-name', 'Gift ideas'); await page.click('#ml .ml-shared'); await page.click('#ml .ml-save'); await page.waitForTimeout(80);
      check(name + ': a new list, shared', J((await page.evaluate(() => window.__posts)).pop()) === J({ action: 'mylist_save', id: '', title: 'Gift ideas', shared: true }));
      await page.click('#ml .ml-card[data-list="L1"]'); await page.waitForTimeout(80);
      check(name + ': the open list says who sees it and the counts', /Shared with Victoria · 3 open, 1 done/.test(await page.$eval('#ml .ml-sub', n => n.innerText)));
      const rows = await page.$$eval('#ml .ml-item', ns => ns.map(n => [n.dataset.item, (n.querySelector('.ml-who') || {}).textContent || '']));
      check(name + ': items with who they’re for (A, V, Both)', J(rows) === J([['i1', 'A'], ['i2', 'V'], ['i3', 'Both'], ['i4', 'V']]), J(rows));
      check(name + ': a note and a time show under the item', /note: bags in the garage/.test(await page.$eval('#ml .ml-item[data-item="i1"]', n => n.innerText)) && /5 PM/.test(await page.$eval('#ml .ml-item[data-item="i2"]', n => n.innerText)));
      await page.click('#ml .ml-filter >> text=Mine'); await page.waitForTimeout(40);
      check(name + ': Mine = for me or both', J(await page.$$eval('#ml .ml-item', ns => ns.map(n => n.dataset.item))) === J(['i1', 'i3']));
      await page.click('#ml .ml-filter >> text=Everyone'); await page.waitForTimeout(40);
      await page.click('#ml .ml-item[data-item="i1"] .ml-tick'); await page.waitForTimeout(60);
      check(name + ': ticking', J((await page.evaluate(() => window.__posts)).pop()) === J({ action: 'mylist_tick', id: 'i1', done: true }));
      await page.fill('#ml .ml-add-in', 'Call the plumber Fri'); await page.selectOption('#ml .ml-add-for', 'Victoria'); await page.click('#ml .ml-add-btn'); await page.waitForTimeout(60);
      check(name + ': adding, with who it’s for', J((await page.evaluate(() => window.__posts)).pop()) === J({ action: 'mylist_add', listId: 'L1', text: 'Call the plumber Fri', for: 'Victoria' }));
      await page.click('#ml .ml-item[data-item="i3"] .ml-text'); await page.waitForTimeout(60);
      await page.selectOption('#ml .ml-e-for', 'Ahmed'); await page.waitForTimeout(60);
      check(name + ': editing who it’s for', J((await page.evaluate(() => window.__posts)).pop()) === J({ action: 'mylist_item', id: 'i3', for: 'Ahmed' }));
      check(name + ': the reply shows', /Saved\./.test(await page.$eval('#ml .ml-msg', n => n.innerText).catch(() => '')));
      if (lite) check('lite: no Sort or Export', !(await page.$('#ml .ml-sort')) && !(await page.$('#ml .ml-export')));
      else {
        await page.click('#ml .ml-sort'); await page.waitForTimeout(40);
        check('full: Sort this list hands the list over', (await page.evaluate(() => window.__sorted)) === 'L1');
        await page.click('#ml .ml-export'); await page.waitForTimeout(120);
        check('full: Export picks the default Google list and says it’s a copy', (await page.$eval('#ml .ml-gt-list', n => n.value)) === 'G2' && /It’s a copy/.test(await page.$eval('#ml .ml-gt', n => n.innerText)));
        await page.click('#ml .ml-gt-go'); await page.waitForTimeout(80);
        check('full: …and sends it', J((await page.evaluate(() => window.__posts)).pop()) === J({ action: 'mylist_export', listId: 'L1', gtList: 'G2' }) && /Exported 3 open items/.test(await page.$eval('#ml .ml-msg', n => n.innerText)));
      }
      await page.click('#ml .ml-menu'); await page.click('#ml .ml-delete'); await page.waitForTimeout(60);
      check(name + ': deleting a list asks, then sends', J((await page.evaluate(() => window.__posts)).pop()) === J({ action: 'mylist_delete', id: 'L1' }));
      check(name + ': no sideways scroll, no page errors', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1) && !errs.length, errs.join(' | '));
      await page.close();
    }
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  FAIL crashed: ' + e.message); console.log('\n' + pass + ' passed, ' + (fail + 1) + ' failed'); process.exit(1); });
