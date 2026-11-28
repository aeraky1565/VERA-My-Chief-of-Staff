// Learning, round C (Learning.js, Nov 28): the store per item, recurring tasks on your own
// schedule, and the meal plan. Pins:
//  - store per item: purchases in the last 60 days count double, older than a year don't count;
//    a store is learned with 3+ points and 60%+ of them; Jot a note, chat ("usual"), Used it and
//    restock put an item there; Shopping hints "You usually buy this at Costco · Move", and Move
//    moves it;
//  - recurring tasks: a weekday task done late on the same other weekday 2 of the last 3 times →
//    "every Tuesday?"; an interval task whose last 3 gaps all run long or short → a new interval;
//    a changed repeat starts over; Change it updates the open task, Not now waits 30 days;
//  - meals: Again favourites 3+ weeks old come back, a suggestion replaced twice before cooking
//    isn't suggested (moves and swaps don't count), on-hand food (use soon first) is worked in,
//    and a night that's usually out stays that way; all of it reaches Suggest week's prompt;
//  - What VERA learned lists the task suggestions and the meal plan, with their buttons.
// Every item, store, task and meal is invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const RL = read('Learning.js'), SET = read('Settings.js'), WEB = read('WebApp.js'), PAN = read('Pantry.js'), NOTES = read('Notes.js'), CHAT = read('Chat.js'),
  MP = read('MealPlan.js'), SL = read('SignalLearning.js'), APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
function extractFn(src, name) {
  const start = src.indexOf('function ' + name + '(');
  if (start === -1) throw new Error('not found: ' + name);
  let depth = 0;
  for (let j = src.indexOf('{', start); j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(start, j + 1); }
  }
  throw new Error('unbalanced: ' + name);
}
const TODAY = '2026-11-28';
function ctx() {
  const props = {};
  const c = { JSON, Object, String, Number, Math, Array, parseInt, isFinite, Date, Logger: { log() {} }, props,
    Session: { getScriptTimeZone: () => 'UTC' }, Utilities: { formatDate: () => TODAY },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] == null ? null : props[k], setProperty: (k, v) => { props[k] = String(v); }, deleteProperty: k => { delete props[k]; } }) },
    veraLocked_: fn => fn() };
  vm.createContext(c);
  vm.runInContext([/var VERA_STATE_BUNDLES_ = \{[\s\S]*?\n\};/.exec(SET)[0], ...['veraStateProp_', 'veraStateNames_', 'veraStateGet_', 'veraStateSet_'].map(n => extractFn(SET, n)),
    extractFn(PAN, 'normalizeItemName_'), /var DAY_NAMES_ = .*;/.exec(WEB)[0], extractFn(WEB, 'parseDayOfWeek_'), extractFn(WEB, 'parseCadence_'), RL].join('\n'), c);
  return c;
}

console.log('The store per item');
{
  const c = ctx();
  const rows = [
    { norm: 'paper towels', store: 'Costco', date: '2026-11-20' }, { norm: 'paper towels', store: 'Costco', date: '2026-10-15' },
    { norm: 'paper towels', store: 'Target', date: '2026-06-01' },
    { norm: 'milk', store: 'Costco', date: '2026-11-01' },
    { norm: 'eggs', store: 'Target', date: '2026-05-01' }, { norm: 'eggs', store: 'Target', date: '2026-04-01' }, { norm: 'eggs', store: 'Target', date: '2026-03-01' },
    { norm: 'rice', store: 'Costco', date: '2026-11-10' }, { norm: 'rice', store: 'Target', date: '2026-11-12' },
    { norm: 'soap', store: 'Costco', date: '2026-11-10' }, { norm: 'soap', store: 'Costco', date: '2026-11-11' }, { norm: 'soap', store: 'Target', date: '2026-11-12' }, { norm: 'soap', store: 'Target', date: '2026-11-13' },
    { norm: 'batteries', store: 'Costco', date: '2024-01-01' }, { norm: 'batteries', store: 'Costco', date: '2024-02-01' }, { norm: 'batteries', store: 'Costco', date: '2024-03-01' },
  ];
  const m = c.rlStoreMap_(rows, TODAY);
  check('recent purchases count double: paper towels → Costco (4 of 5 points)', m['paper towels'] && m['paper towels'].store === 'Costco' && m['paper towels'].score === 4 && m['paper towels'].total === 5, J(m['paper towels']));
  check('one recent purchase isn’t enough (2 points)', !m.milk);
  check('three older purchases are (3 points)', m.eggs && m.eggs.store === 'Target');
  check('a split between stores isn’t learned, even with plenty of points', !m.rice && !m.soap);
  check('more than a year ago doesn’t count', !m.batteries);
  check('a list’s text names its item', c.rlItemNorm_('🤖 Paper Towels (est. ~Dec 3)') === 'paper towels');
  const lists = [{ tabId: 't1', storeName: 'Costco Wholesale', items: [] }, { tabId: 't2', storeName: 'Target', items: [{ index: 0, text: 'Paper towels', done: false }, { index: 1, text: 'eggs', done: false }, { index: 2, text: 'paper towels', done: true }] }];
  check('a store finds its list by name, or one containing it', c.rlListFor_(lists, 'Costco').tabId === 't1' && c.rlListFor_(lists, 'target').tabId === 't2' && c.rlListFor_(lists, 'Aldi') === null);
  c.rlShoppingHints_(lists, m);
  const it = lists[1].items;
  check('Shopping: paper towels on Target gets “usually Costco”, with where to move it', it[0].usualStore === 'Costco Wholesale' && it[0].usualTabId === 't1', J(it[0]));
  check('…eggs are where they belong; ticked items get no hint', !it[1].usualStore && !it[2].usualStore);
  check('the usual list for an item, for Jot and chat', c.rlUsualList_(lists, 'Paper towels', m).tabId === 't1' && c.rlUsualList_(lists, 'milk', m) === null);
  const calls = []; c.getShoppingList_ = () => JSON.parse(J(lists)); c.addShoppingItem_ = (t, x) => calls.push('add:' + t + ':' + x); c.deleteShoppingItem_ = (t, i) => calls.push('del:' + t + ':' + i);
  const r = c.webShoppingMove_({ parameter: { tabId: 't2', index: '0', toTabId: 't1' } });
  check('Move adds it to the usual list, then takes it off this one', r.ok && J(calls) === J(['add:t1:Paper towels', 'del:t2:0']) && r.to === 'Costco Wholesale', J(r));
  check('…an item that isn’t there says so', c.webShoppingMove_({ parameter: { tabId: 't2', index: '9', toTabId: 't1' } }).ok === false && c.webShoppingMove_({ parameter: { tabId: 't2', index: '0', toTabId: 't2' } }).ok === false);
}

console.log('\nRecurring tasks');
{
  const c = ctx();
  let m = {};
  // "Every Sunday", done on Tuesdays.
  [['2026-11-03', '2026-11-01'], ['2026-11-10', '2026-11-08'], ['2026-11-17', '2026-11-15']].forEach(p => { m = c.rlTaskDone_(m, 'Water the plants', 'Every Sunday', p[0], p[1]); });
  let s = c.rlTaskSuggest_(m['water the plants'], TODAY);
  check('a Sunday task done on Tuesdays 3 times → every Tuesday', s && s.kind === 'weekday' && s.to === 'Every Tuesday' && s.weekday === 2, J(s));
  check('…said plainly', /on a Tuesday 3 of the last 3 times, after its Sunday due day\. Change it to every Tuesday\?/.test(s && s.text), s && s.text);
  let w = {}; [['2026-11-03', '2026-11-01'], ['2026-11-10', '2026-11-08'], ['2026-11-15', '2026-11-15']].forEach(p => { w = c.rlTaskDone_(w, 'Mop', 'Weekly', p[0], p[1]); });
  check('on time once in the last 3: no suggestion', c.rlTaskSuggest_(w.mop, TODAY) === null);
  let x = {}; [['2026-11-03', '2026-11-01'], ['2026-11-11', '2026-11-08'], ['2026-11-20', '2026-11-15']].forEach(p => { x = c.rlTaskDone_(x, 'Trash', 'Every Sunday', p[0], p[1]); });
  check('late but on different days each time: no suggestion', c.rlTaskSuggest_(x.trash, TODAY) === null);
  // "Monthly", done every ~2 months.
  let y = {}; ['2026-03-01', '2026-05-02', '2026-07-01', '2026-09-03'].forEach(d => { y = c.rlTaskDone_(y, 'Change HVAC filter', 'Monthly', d, ''); });
  s = c.rlTaskSuggest_(y['change hvac filter'], TODAY);
  check('a monthly task done about every 62 days → every 2 months', s && s.kind === 'interval' && s.to === 'Every 2 months', J(s));
  let z = {}; ['2026-01-01', '2026-02-20', '2026-04-10', '2026-05-30'].forEach(d => { z = c.rlTaskDone_(z, 'Deep clean', 'Quarterly', d, ''); });
  s = c.rlTaskSuggest_(z['deep clean'], TODAY);
  check('a quarterly task done about every 50 days → every 2 months', s && s.to === 'Every 2 months', J(s));
  let q = {}; ['2026-01-01', '2026-02-01', '2026-03-03', '2026-04-02'].forEach(d => { q = c.rlTaskDone_(q, 'Pay rent', 'Monthly', d, ''); });
  check('on schedule: no suggestion', c.rlTaskSuggest_(q['pay rent'], TODAY) === null);
  let r2 = c.rlTaskDone_(y, 'Change HVAC filter', 'Every 2 months', '2026-11-03', '');
  check('a changed repeat starts the count again', r2['change hvac filter'].done.length === 1 && r2['change hvac filter'].cadence === 'Every 2 months');
  check('Not now holds it back until its date', c.rlTaskSuggest_(Object.assign({}, m['water the plants'], { later: '2026-12-20' }), TODAY) === null);
  const tasks = [{ id: 'T1', task: 'Water the plants', recurring: 'Every Sunday' }, { id: 'T2', task: 'Mop', recurring: 'Weekly' }, { id: 'T3', task: 'Water the plants', recurring: 'Weekly' }];
  const list = c.rlTaskHints_(tasks, Object.assign({}, m, w), TODAY);
  check('the open task gets the hint; a different repeat or no pattern doesn’t', tasks[0].learnHint && tasks[0].learnHint.to === 'Every Tuesday' && !tasks[1].learnHint && !tasks[2].learnHint && list.length === 1, J(list));
  c.rlTasksSave_(m);
  const updates = []; c.getOpenTasks = () => tasks; c.webUpdateTask_ = e => { updates.push(e.parameter); return { ok: true }; };
  const ap = c.webLearnTask_({ parameter: { key: 'water the plants', do: 'apply' } });
  check('Change it: every Tuesday, due the next Tuesday, and the count starts again', ap.ok && J(updates) === J([{ id: 'T1', recurring: 'Every Tuesday', dueDate: '2026-12-01' }]) && !c.rlTasks_()['water the plants'], J(ap));
  c.rlTasksSave_(m);
  const lt = c.webLearnTask_({ parameter: { key: 'water the plants', do: 'later' } });
  check('Not now: 30 days', lt.ok && lt.until === '2026-12-28' && c.rlTasks_()['water the plants'].later === '2026-12-28');
}

console.log('\nThe meal plan');
{
  const c = ctx();
  let m = c.rlMealsSuggested_({}, '2026-11-23', [{ day: 'Mon', meal: 'Fish tacos' }, { day: 'Tue', meal: 'Lentil soup' }]);
  m = c.rlMealReplace_(m, '2026-11-23', 'Mon', 'Fish tacos', 'Pizza', 'Planned');
  check('a suggestion replaced before it’s cooked counts once (once isn’t enough to drop it)', m.replaced['fish tacos'] === 1 && !m.sugg['2026-11-23|Mon'] && c.rlMealDropped_(m).length === 0);
  m = c.rlMealReplace_(m, '2026-11-23', 'Mon', 'Pizza', 'Salad', 'Planned');
  check('…your own dinner replaced doesn’t count', !m.replaced.pizza);
  m = c.rlMealReplace_(m, '2026-11-23', 'Tue', 'Lentil soup', 'Lentil soup', 'Planned');
  check('…nor saving the same dinner again', !m.replaced['lentil soup']);
  m = c.rlMealReplace_(m, '2026-11-23', 'Tue', 'Lentil soup', 'Takeout', 'Cooked');
  check('…nor one already cooked', !m.replaced['lentil soup']);
  m = c.rlMealsSuggested_(m, '2026-11-30', [{ day: 'Wed', meal: 'Fish Tacos' }]);
  m = c.rlMealReplace_(m, '2026-11-30', 'Wed', 'Fish Tacos', '', 'Planned');
  check('twice: not suggested again', J(c.rlMealDropped_(m)) === J(['fish tacos']));
  const m3 = ['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23'].reduce((a, w) => c.rlMealsSuggested_(a, w, [{ day: 'Mon', meal: 'x' }]), {});
  check('only the last 3 weeks of suggestions are kept', J(Object.keys(m3.sugg).sort()) === J(['2026-11-09|Mon', '2026-11-16|Mon', '2026-11-23|Mon']));
  const mv = c.rlMealsSuggested_(m, '2026-11-30', [{ day: 'Thu', meal: 'Curry' }]);
  c.rlMealsSave_(mv); vm.runInContext('RL_MEAL_MOVING_ = true', c); c.rlNoteMealReplace_('2026-11-30', 'Thu', 'Curry', 'Pizza', 'Planned'); vm.runInContext('RL_MEAL_MOVING_ = false', c);
  check('a move or swap isn’t a replacement', J(c.rlMeals_()) === J(mv));
  c.rlNoteMealReplace_('2026-11-30', 'Thu', 'Curry', 'Pizza', 'Planned');
  check('…the same change otherwise is', c.rlMeals_().replaced.curry === 1);

  const W = '2026-11-30', rows = [];
  const add = (week, day, name, type, rating) => rows.push({ weekStart: week, day, mealName: name, type: type || 'Home Cooked', rating: rating || '' });
  ['2026-10-05', '2026-10-12', '2026-10-19', '2026-10-26', '2026-11-02'].forEach(wk => add(wk, 'Fri', 'Thai place', 'Takeout'));
  add('2026-11-09', 'Fri', 'Burgers', 'Eating Out'); add('2026-11-16', 'Fri', 'Pasta', 'Home Cooked');
  ['2026-10-05', '2026-10-12'].forEach(wk => add(wk, 'Sat', 'Sushi bar', 'Eating Out')); ['2026-10-19', '2026-10-26'].forEach(wk => add(wk, 'Sat', 'Roast chicken'));
  add('2026-10-12', 'Mon', 'Shakshuka', '', 'again'); add('2026-10-19', 'Tue', 'Lamb stew', '', 'again'); add('2026-11-23', 'Wed', 'Chili', '', 'again');
  add('2026-11-16', 'Thu', 'Lamb stew'); add('2026-09-07', 'Sat', 'Fish tacos', '', 'again');
  const cx = c.rlMealContext_(rows, [{ item: 'spinach', status: 'on hand' }, { item: 'chicken thighs', status: 'on hand', useSoon: true }, { item: 'old bread', status: 'used' }], m, W);
  check('favourites: Again and 3+ weeks old, not cooked lately, not dropped', J(cx.favorites) === J(['Shakshuka']), J(cx.favorites));
  check('on hand, use soon first; used things left out', J(cx.food) === J([{ item: 'chicken thighs', useSoon: true }, { item: 'spinach', useSoon: false }]));
  check('Fridays are usually takeout (6 of 7)', J(cx.days) === J([{ day: 'Fri', type: 'Takeout', times: 6, of: 7 }]), J(cx.days));
  const p = c.rlMealPrompt_(cx);
  check('the prompt carries all four', /Bring back one or two of these favourites \(marked Again\): Shakshuka/.test(p) && /Never suggest these \(replaced before\): fish tacos/.test(p)
    && /Use up what is on hand: chicken thighs \(use soon\), spinach/.test(p) && /Fri is usually takeout \(6 of the last 7\): plan it as Takeout/.test(p), p);
  check('nothing learned: no lines', c.rlMealPrompt_(c.rlMealContext_([], [], {}, W)) === '');
  c.rlMealsSave_(m);
  check('Suggest again forgets it', c.webLearnForget_({ parameter: { type: 'meal', key: 'fish tacos' } }).ok && !c.rlMealDropped_(c.rlMeals_()).length);
}

console.log('\nWiring');
check('its own bundles', /LEARN_TASKS:\s+\['LEARN_TASKS'\]/.test(SET) && /LEARN_MEALS:\s+\['LEARN_MEALS'\]/.test(SET));
check('Used it and restock use the learned store first', /if \(typeof rlStoreFor_ === 'function'\) \{ var learned = rlStoreFor_\(normalizedName\); if \(learned\) return learned; \}/.test(extractFn(PAN, 'getPreferredStore_')));
check('Jot a note puts it on the usual list', /rlUsualList_\(stores, r\.text\)/.test(NOTES));
check('chat may say "usual"', /or be "usual" when Ahmed doesn\\u2019t say a store/.test(CHAT) && /if \(\/\^\(usual\|auto\|any\)\$\/i\.test\(asStore\)\) asFound = /.test(CHAT));
check('Shopping gets the hints; Move has its route', /rlShoppingHints_\(stores, rlStoreMap_\(rlStoreRows_\(\), ftToday_\(\)\)\)/.test(extractFn(WEB, 'webGetShopping_')) && /case 'shopping_move':\s+return jsonOut_\(webShoppingMove_\(e\)\)/.test(WEB));
check('a recurring task’s completion is noted; open tasks get the hint; its route', /if \(typeof rlNoteTaskDone_ === 'function'\) rlNoteTaskDone_\(taskText, recurringVal,/.test(extractFn(WEB, 'webCompleteTask_')) && /rlTaskHints_\(tasks, rlTasks_\(\), ftToday_\(\)\)/.test(extractFn(WEB, 'webGetTasks_')) && /case 'learn_task':\s+return jsonOut_\(webLearnTask_\(e\)\)/.test(WEB));
check('meals: a replacement is noticed, a move isn’t, suggestions are noted, the prompt learns', /if \(mealName !== undefined && existing\.mealName && typeof rlNoteMealReplace_ === 'function'\) rlNoteMealReplace_\(weekStart, day, existing\.mealName, mealName, existing\.status\)/.test(extractFn(MP, 'upsertMealPlanEntry_'))
  && /RL_MEAL_MOVING_ = true;[\s\S]*finally \{ if \(typeof RL_MEAL_MOVING_ !== 'undefined'\) RL_MEAL_MOVING_ = false; \}/.test(extractFn(MP, 'moveMealPlanEntry_'))
  && /rlNoteMealsSuggested_\(weekStart, suggestions\)/.test(extractFn(MP, 'suggestWeekMeals_')) && /rlMealPromptFor_\(weekStart\)/.test(extractFn(MP, 'suggestWeekMeals_')));
check('the panel data', /out\.tasks = rlTaskHints_\(/.test(extractFn(SL, 'webSignalLearned_')) && /out\.meals = rlMealPanel_\(\)/.test(extractFn(SL, 'webSignalLearned_')));
const blk = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); return i === -1 || j === -1 ? '' : s.slice(i, j); };
check('the Shopping block matches in both dashboards, and both can Move', blk(APP, '// ---- ShopList (Shopping tab)', '// ---- /ShopList ----') === blk(LITE, '// ---- ShopList (Shopping tab)', '// ---- /ShopList ----')
  && /onMove:handleMoveShoppingItem/.test(APP) && /onMove=\{handleMoveShoppingItem\}/.test(LITE) && /'shopping_move', \{ tabId, index: itemIndex, toTabId \}/.test(LITE));

const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
const PAGES = process.env.VERA_PAGES_ROOT || ROOT;
(async () => {
  if (!HAS_BROWSER) { console.log('\n(the screens: skipped, no browser here)\n\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }
  const { chromium } = require('playwright');
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const LEARNED = { ok: true, patterns: 3, quiet: [], kept: [], engaged: [], newThisWeek: [], receipts: [], cards: [], snoozes: [], checkin: [],
    tasks: [{ key: 'water the plants', task: 'Water the plants', id: 'T1', text: 'You’ve done this on a Tuesday 3 of the last 3 times, after its Sunday due day. Change it to every Tuesday?', to: 'Every Tuesday' }],
    meals: { dropped: [{ key: 'fish tacos', name: 'fish tacos', times: 2 }], days: [{ day: 'Fri', type: 'Takeout', times: 6, of: 7 }], favorites: ['Shakshuka'] } };
  const STORES = [{ tabId: 't1', storeName: 'Costco', items: [] }, { tabId: 't2', storeName: 'Target', items: [{ index: 0, text: 'Paper towels', done: false, usualStore: 'Costco', usualTabId: 't1' }, { index: 1, text: 'Eggs', done: false }] }];
  for (const width of [390, 1280]) {
    console.log('\n@' + width);
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.goto('file://' + path.resolve(PAGES, 'docs/index.html'), { waitUntil: 'load' });
    await page.evaluate(({ learned, stores }) => {
      window.__ev = []; window.__mv = []; window.__lt = [];
      window.apiGet = (u, t, p) => { window.__ev.push(p); if (p.action === 'signal_learned') return Promise.resolve(JSON.parse(JSON.stringify(learned)));
        if (p.action === 'signal_regroup') return Promise.resolve({ ok: true, dry: true, before: 3, after: 3, merges: [] }); return Promise.resolve({ ok: true }); };
      document.querySelectorAll('.modal-overlay').forEach(n => n.remove()); const root = document.getElementById('root'); if (root) root.style.display = 'none';
      const mk = id => { const d = document.createElement('div'); d.id = id; d.style.padding = '0 16px'; document.body.appendChild(d); return d; };
      ReactDOM.createRoot(mk('sl')).render(React.createElement(SysLearned, { apiUrl: 'u', apiToken: 't' }));
      ReactDOM.createRoot(mk('sh')).render(React.createElement(ShoppingTab, { stores, busy: false, onToggle() {}, onDelete() {}, onEdit() {}, onAddText() {}, onMove: function(a, i, b) { window.__mv.push([a, i, b]); } }));
      ReactDOM.createRoot(mk('sh2')).render(React.createElement(ShoppingTab, { stores, busy: false, onToggle() {}, onDelete() {}, onEdit() {}, onAddText() {} }));
      ReactDOM.createRoot(mk('tc')).render(React.createElement(TaskCard, { task: { id: 'T1', task: 'Water the plants', recurring: 'Every Sunday', learnHint: { key: 'water the plants', text: 'Change it to every Tuesday?', to: 'Every Tuesday' } }, onComplete() {}, onEdit() {}, completing: false, busy: false, onLearn: function(t, how) { window.__lt.push([t.id, how]); } }));
    }, { learned: LEARNED, stores: STORES });
    await page.waitForTimeout(400);
    await page.click('#sh .shop-pill:nth-child(2)'); await page.click('#sh2 .shop-pill:nth-child(2)'); await page.waitForTimeout(80);
    const hint = await page.$eval('#sh .shop-usual', n => n.innerText).catch(() => '');
    check('Shopping: “You usually buy this at Costco” on Paper towels, with Move', /You usually buy this at Costco/.test(hint) && /Move/.test(hint) && (await page.$$('#sh .shop-usual')).length === 1, hint);
    await page.click('#sh .shop-usual-move'); await page.waitForTimeout(40);
    check('…Move moves it to the Costco list', J(await page.evaluate(() => window.__mv)) === J([['t2', 0, 't1']]));
    check('…a screen that can’t move shows the hint alone', !!(await page.$('#sh2 .shop-usual')) && !(await page.$('#sh2 .shop-usual-move')));
    const tc = await page.$eval('#tc .task-learn', n => n.innerText).catch(() => '');
    check('Tasks: the suggestion on the task, with Change it and Not now', /every Tuesday\?/.test(tc) && /Change it/.test(tc) && /Not now/.test(tc), tc);
    await page.click('#tc .task-learn-apply'); await page.click('#tc .task-learn-later'); await page.waitForTimeout(40);
    check('…its buttons', J(await page.evaluate(() => window.__lt)) === J([['T1', 'apply'], ['T1', 'later']]));
    const t = await page.$eval('#sl', n => n.innerText).catch(() => '');
    check('What VERA learned: recurring tasks with Change it / Not now', /Recurring tasks · 1/i.test(t) && /Water the plants/.test(t) && !!(await page.$('#sl .sl-task-apply')) && !!(await page.$('#sl .sl-task-later')), t);
    check('…the meal plan: nights out, favourites, and what isn’t suggested', /Meal plan/i.test(t) && /Fri: usually takeout \(6 of 7\)/.test(t) && /Shakshuka/.test(t) && /fish tacos/.test(t) && /Replaced 2 times/.test(t), t);
    await page.click('#sl .sl-task-apply'); await page.waitForTimeout(60); await page.click('#sl .sl-meal .sl-forget'); await page.waitForTimeout(60);
    const ev = await page.evaluate(() => window.__ev);
    check('…Change it sends learn_task; Suggest again forgets the meal', ev.some(e => e.action === 'learn_task' && e.key === 'water the plants' && e.do === 'apply') && ev.some(e => e.action === 'learn_forget' && e.type === 'meal' && e.key === 'fish tacos'));
    check('no sideways scroll, no page errors', !(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)) && !errs.length, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
