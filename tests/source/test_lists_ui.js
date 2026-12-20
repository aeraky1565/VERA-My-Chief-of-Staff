// Quick list on Home (#281), in a browser: the four quick actions, writing a list (chips, the draft kept
// on the device), sorting into piles (tap to move, VERA remembers), File all with Undo, and the Quick lists
// card ("See this list" ticks, the once-a-week ask). The real code from docs/app.js and the real styles
// from docs/index.html, over a stand-in server. At 390 and 1280 px. Every value is invented.
const fs = require('fs'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_PAGES_ROOT || process.env.VERA_ROOT || REPO;
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const wait = ms => new Promise(r => setTimeout(r, ms));
const J = JSON.stringify;

const APP = fs.readFileSync(path.join(ROOT, 'docs/app.js'), 'utf8');
const HTML = fs.readFileSync(path.join(ROOT, 'docs/index.html'), 'utf8');
const a = APP.indexOf('// ---- QlRules (Quick list, #281)'), b = APP.indexOf('// ---- /Quick list ----');
const SRC = a === -1 || b === -1 ? '' : APP.slice(a, b);
const CSS = (HTML.match(/<style[^>]*>[\s\S]*?<\/style>/g) || []).join('\n');
console.log('\nthe source');
check('the Quick list code and its styles are found', SRC.indexOf('function QuickList(') !== -1 && SRC.indexOf('function QlCard(') !== -1 && /\.ql-sheet \{/.test(CSS));
check('Home: Write a list sits between Jot a note and Away mode; Your lists is a link under the tiles (#284)', /React\.createElement\(JotNoteTile,\{apiUrl:apiUrl,apiToken:apiToken\}\),React\.createElement\(QuickList,\{apiUrl:apiUrl,apiToken:apiToken,ql:ql,shopping:shopping,projects:projects,trips:qlTrips\}\),React\.createElement\(AwayBanner,/.test(APP)
  && /variant:'tile',slot:'tile'\}\)\),React\.createElement\('button',\{type:'button',className:'ml-home-link'/.test(APP) && APP.indexOf('React.createElement(QlCard,{apiUrl:apiUrl,apiToken:apiToken,ql:ql}),showPacing') === -1);
check('Home loads the lists, and again whenever they change', /apiGet\(apiUrl,apiToken,\{action:'lists'\}/.test(APP) && /window\.addEventListener\('vera-lists-changed',load\)/.test(APP));
check('four equal quick actions; two by two on a phone', /\.fh-acts \{ display: grid; grid-template-columns: repeat\(4, minmax\(0, 1fr\)\);/.test(CSS) && /\.fh-acts \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); \}/.test(CSS));

let chromium = null;
try { chromium = require('playwright').chromium; } catch (e) {}
if (!chromium || process.env.PLAYWRIGHT_BROWSERS_PATH === '/nonexistent') {
  console.log('\n(no browser: skipped the screen checks)');
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
}

const PAGE = `
function iso(n) { var d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
var POSTS = [];
var LISTS = { ok: true, learned: {}, packed: ['travel pillow'], lists: [
  { id: 'LIST-1', title: 'Hardware run', by: iso(2), added: iso(-1), updated: iso(-1), count: 2, open: 2, loose: false, allDone: false, ask: false, items: [
    { id: 'LIST-1-1', text: 'wood glue', note: '', date: '', pile: 'buy', status: 'filed', filedTo: 'Shopping · Hardware', home: 'shopping', done: false },
    { id: 'LIST-1-2', text: 'return the drill', note: 'receipt in drawer', date: '', pile: 'errand', status: 'filed', filedTo: 'My Tasks · due ' + iso(2), home: 'tasks', done: false }] },
  { id: 'LIST-2', title: 'Someday ideas', by: '', added: iso(-12), updated: iso(-9), count: 1, open: 1, loose: true, allDone: false, ask: true, items: [
    { id: 'LIST-2-1', text: 'paint the fence', note: '', date: '', pile: 'keep', status: 'open', filedTo: 'Loose list', home: 'loose', done: false }] }] };
function apiGet(u, t, q) { return Promise.resolve(JSON.parse(JSON.stringify(LISTS))); }
function apiPost(u, t, body) {
  POSTS.push(JSON.parse(JSON.stringify(body)));
  if (body.action === 'list_file') return Promise.resolve({ ok: true, listId: 'LIST-9', summary: 'Filed: 2 to Shopping, 2 to My Tasks, 1 to the trip list, 1 to packing, 1 to Notes', filed: [] });
  return Promise.resolve({ ok: true });
}
${SRC}
var SHOP = [{ storeName: 'Corner Market', items: [{ text: 'paper plates', done: false }] }];
var TRIPS = [{ label: 'Harbor Town', startDate: iso(9), endDate: iso(13) }];
var PROJECTS = [{ projectId: 'PROJ-1', projectName: 'Garage shelves', tasks: [{ task: 'sand', status: 'Pending' }] }];
function Home() {
  var s = React.useState(null), ql = s[0], setQl = s[1];
  React.useEffect(function() { var load = function() { apiGet('u', 't', { action: 'lists' }).then(setQl); }; load(); window.addEventListener('vera-lists-changed', load); return function() { window.removeEventListener('vera-lists-changed', load); }; }, []);
  return React.createElement('div', { className: 'fh-home', style: { padding: '0 16px' } },
    React.createElement('div', { className: 'fh-acts' },
      React.createElement('button', { className: 'fh-away-tile', id: 'gr' }, 'Log a grocery run'),
      React.createElement('button', { className: 'nq-tile', id: 'jot' }, 'Jot a note'),
      React.createElement(QuickList, { apiUrl: 'u', apiToken: 't', ql: ql, shopping: SHOP, projects: PROJECTS, trips: TRIPS }),
      React.createElement('button', { className: 'fh-away-tile', id: 'away' }, 'Turn on Away mode')),
    React.createElement(QlCard, { apiUrl: 'u', apiToken: 't', ql: ql }));
}
ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(Home));`;

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const vendor = { 'react.js': fs.readFileSync(path.resolve(ROOT, 'docs/react.min.js'), 'utf8'), 'react-dom.js': fs.readFileSync(path.resolve(ROOT, 'docs/react-dom.min.js'), 'utf8') };
  for (const W of [390, 1280]) {
    const L = '@' + W + ': ';
    console.log('\n@' + W);
    const page = await browser.newPage({ viewport: { width: W, height: 900 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.route('**/*', r => { const f = r.request().url().split('/').pop(); if (vendor[f]) return r.fulfill({ contentType: 'text/javascript', body: vendor[f] });
      return r.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' + CSS + '<script src="/react.js"></script><script src="/react-dom.js"></script></head><body style="background:#060e24;color:#dde1f0;font-family:sans-serif;margin:0"><div id="root"></div><script>' + PAGE + '</script></body></html>' });
    });
    await page.goto('http://vera.test/');
    await wait(250);
    const txt = async s => (await page.textContent(s)) || '';
    const boxes = await page.$$eval('.fh-acts > button', els => els.map(e => { const r = e.getBoundingClientRect(); return { w: Math.round(r.width), top: Math.round(r.top), t: e.textContent.trim() }; }));
    check(L + 'four quick actions, Write a list third, all the same width', boxes.length === 4 && /Write a list/.test(boxes[2].t) && boxes.every(x => Math.abs(x.w - boxes[0].w) <= 1), J(boxes));
    check(L + (W === 390 ? 'two by two on a phone' : 'one row on a wide screen'), W === 390 ? boxes[0].top === boxes[1].top && boxes[2].top > boxes[0].top : boxes.every(x => x.top === boxes[0].top), J(boxes.map(x => x.top)));

    // writing
    await page.click('.ql-tile'); await wait(80);
    check(L + 'Write a list opens the sheet with the cursor in the box', !!(await page.$('[role=dialog] .ql-sheet')) && await page.evaluate(() => document.activeElement && document.activeElement.classList.contains('ql-box')));
    await page.fill('.ql-title', 'Saturday errands');
    await page.fill('.ql-box', '- oat milk – 2%, gallon\n2 lb ground beef\ncall the vet Fri; pick up dry cleaning\nbook the dog sitter for Harbor Town\nphone chargers\ngift wrap');
    await wait(60);
    check(L + 'items show as chips as you type, notes and dates under them', (await page.$$('.ql-chip')).length === 7 && /oat milk2%, gallon/.test(await txt('.ql-chips')), await txt('.ql-chips'));
    await page.click('.ql-btns .ql-btn'); await wait(60);
    check(L + 'closing keeps the draft, and the button says so', !(await page.$('[role=dialog]')) && /Finish your list \(7 items\)/.test(await txt('.ql-tile')), await txt('.ql-tile'));
    await page.click('.ql-tile'); await wait(60);
    check(L + '…and reopening brings it back', (await page.inputValue('.ql-title')) === 'Saturday errands' && /gift wrap/.test(await page.inputValue('.ql-box')));

    // sorting
    await page.click('.ql-primary'); await wait(60);
    const piles = await page.$$eval('.ql-pile', els => els.map(e => e.dataset.pile + ':' + Array.from(e.querySelectorAll('.ql-item > span')).map(s => s.textContent).join('+')));
    check(L + 'sorted into piles by the rules', J(piles) === J(['buy:oat milk+2 lb ground beef', 'errand:call the vet+pick up dry cleaning', 'trip:book the dog sitter for Harbor Town', 'pack:phone chargers', 'keep:gift wrap']), J(piles));
    check(L + 'each pile names its home; the trip by name', /Before Harbor Town/.test(await txt('[data-pile=trip]')) && (await page.$eval('[data-pile=buy] .ql-home', e => e.selectedOptions[0].textContent)) === 'Shopping · each item’s usual store'
      && (await page.$eval('[data-pile=pack] .ql-home', e => e.selectedOptions[0].textContent)) === 'Harbor Town packing · Shared');
    await page.click('[data-pile=keep] .ql-item'); await wait(60);
    check(L + 'tapping an item moves it to the next pile, and VERA says it will remember', !(await page.$('[data-pile=keep]')) && /gift wrap/.test(await txt('[data-pile=buy]')) && /Moved “gift wrap” to Buy\. VERA will remember next time\./.test(await txt('.ql-learned')));
    await page.selectOption('[data-pile=errand] .ql-home', 'project'); await wait(40);
    check(L + 'a pile can go to a project: a new one, or one you pick', (await page.$$eval('[data-pile=errand] .ql-proj option', os => os.map(o => o.textContent))).join('|') === 'New project: Saturday errands|Garage shelves');
    await page.selectOption('[data-pile=errand] .ql-proj', 'PROJ-1');
    await page.click('.ql-primary:has-text("File all")'); await wait(120);
    const f = await page.evaluate(() => POSTS.filter(p => p.action === 'list_file')[0]);
    check(L + 'File all sends every item with its pile and trip, the homes and what was learned', f && f.title === 'Saturday errands' && f.items.length === 7 && f.homes.errand === 'project' && f.project.id === 'PROJ-1'
      && J(f.learn) === J([{ text: 'gift wrap', pile: 'buy' }]) && f.items.filter(i => i.pile === 'trip')[0].tripKey === f.items.filter(i => i.pile === 'pack')[0].tripKey && /\|Harbor Town$/.test(f.items.filter(i => i.pile === 'pack')[0].tripKey)
      && J(f.items[0]) === J({ text: 'oat milk', note: '2%, gallon', date: '', pile: 'buy', tripKey: '', trip: '' }), J(f));
    check(L + 'it says where things went, with Undo; the draft is gone', !(await page.$('[role=dialog]')) && /^Filed: 2 to Shopping/.test(await txt('.ql-toast')) && !!(await page.$('.ql-toast button:has-text("Undo")')) && /Write a list/.test(await txt('.ql-tile'))
      && await page.evaluate(() => localStorage.getItem('vera_list_draft')) === null);
    const lay = await page.evaluate(() => { const t = document.querySelector('.ql-toast').getBoundingClientRect(), b = Array.from(document.querySelectorAll('.fh-acts > button')).map(e => Math.round(e.getBoundingClientRect().width));
      return { fixed: getComputedStyle(document.querySelector('.ql-toast')).position, inView: t.bottom <= window.innerHeight && t.left >= 0 && t.right <= window.innerWidth, same: b.length === 4 && b.every(w => Math.abs(w - b[0]) <= 1) }; });
    check(L + 'the Filed line floats above the page and leaves the four buttons as they are', lay.fixed === 'fixed' && lay.inView && lay.same, J(lay));
    await page.click('.ql-toast button:has-text("Undo")'); await wait(80);
    check(L + 'Undo takes it back', J(await page.evaluate(() => POSTS.filter(p => p.action === 'list_undo'))) === J([{ action: 'list_undo', listId: 'LIST-9' }]) && /Taken back\./.test(await txt('.ql-toast')));

    // the card
    check(L + 'the Quick lists card shows each list, with how much is done', /Hardware run/.test(await txt('.ql-card')) && /0 of 2 done/.test(await txt('[data-list=LIST-1]')));
    await page.click('[data-list=LIST-1] .ql-see'); await wait(60);
    check(L + 'See this list: each item with where it went', J(await page.$$eval('[data-list=LIST-1] .ql-where', e => e.map(x => x.textContent.replace(/ · due.*/, '')))) === J(['Shopping · Hardware', 'My Tasks']));
    await page.click('[data-list=LIST-1] li input'); await wait(60);
    check(L + 'a tick goes to its real home (through list_tick) and strikes it here', J(await page.evaluate(() => POSTS.filter(p => p.action === 'list_tick'))) === J([{ action: 'list_tick', itemId: 'LIST-1-1', done: true }])
      && !!(await page.$('[data-list=LIST-1] li.ql-done')) && /1 of 2 done/.test(await txt('[data-list=LIST-1]')));
    check(L + 'a loose list untouched a week asks once', /“Someday ideas” has 1 left\. File it, keep it, or clear it\?/.test(await txt('[data-list=LIST-2] .ql-ask')));
    await page.click('[data-list=LIST-2] .ql-ask button:has-text("Keep it")'); await wait(60);
    check(L + 'Keep it tells VERA not to ask again', await page.evaluate(() => POSTS.some(p => p.action === 'list_keep' && p.listId === 'LIST-2')));
    await page.click('[data-list=LIST-2] .ql-ask button:has-text("File it")'); await wait(80);
    check(L + 'File it reopens the sheet with what’s left', /File this list/.test(await txt('.ql-h')) && (await page.inputValue('.ql-box')) === 'paint the fence' && (await page.inputValue('.ql-title')) === 'Someday ideas');
    if (W === 390) await page.screenshot({ path: path.join(__dirname, 'zz_lists.png') }).catch(() => {});
    await page.keyboard.press('Escape'); await wait(40);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    check(L + 'no errors, no sideways scroll', !errs.length && !wide, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  FAIL crashed: ' + e.message); process.exit(1); });
