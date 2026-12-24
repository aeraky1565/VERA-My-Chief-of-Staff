// Meal Plan redesign (MealBoard.js + the shared MealBoard block). Pins:
//  - a dinner that matches a recipe gets its photo (https only), prep time and "on list x/y";
//    a dinner with no recipe is left as it was, and only home-cooked dinners count ingredients;
//  - the week's ingredients: merged across dinners, staples and on-hand foods left out, cooked
//    and skipped dinners need nothing, a food already on a list sits under that list ticked, any
//    other under the store it's usually bought at, else the first list;
//  - adding: each item to its own list, nothing added twice, unknown lists refused;
//  - meal_plan carries it, both routes are wired, and the dashboards share one MealBoard block
//    with the same week maths (summary, swap, to try, picked ingredients).
// Invented data.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const MB = read('MealBoard.js'), OH = read('OnHand.js'), PAN = read('Pantry.js'), LRN = read('Learning.js'), WEB = read('WebApp.js');
const APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html'), IDX = read('docs/index.html');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const fnSrc = (src, name) => { const a = src.indexOf('function ' + name + '('); if (a === -1) return ''; const m = /\)\s*\{/g; m.lastIndex = a; let d = 0, j = src.indexOf('{', m.exec(src).index); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); };
const varSrc = (src, name) => { const m = new RegExp('^var ' + name + '\\s*=.*;\\s*$', 'm').exec(src); return m ? m[0] : ''; };

const c = vm.createContext({ Object, String, Number, Math, JSON, Date, Logger: { log() {} } });
vm.runInContext(varSrc(OH, 'MP_STAPLES_') + varSrc(MB, 'MB_DONE_STATUSES_'), c);
['mpIngredient_', 'mpCovers_'].forEach(n => vm.runInContext(fnSrc(OH, n), c));
vm.runInContext(fnSrc(PAN, 'normalizeItemName_'), c);
vm.runInContext(fnSrc(LRN, 'rlListFor_'), c);
['mbNorm_', 'mbRecipeIndex_', 'mbIngLines_', 'mbOpenItems_', 'mbOnList_', 'mbOnListCount_', 'mbEnrichDays_', 'mbWeekIngredients_', 'mbIngredientsPlan_', 'mbIngredientsLines_', 'webMealIngredientsAdd_'].forEach(n => {
  const s = fnSrc(MB, n); if (!s) check('MealBoard.js has ' + n, false); vm.runInContext(s, c); });

const RECIPES = [
  { row: 2, name: 'Spinach Pasta', time: '25', ingredients: '200 g pasta; 2 cups chopped spinach; 4 oz feta; salt; olive oil', photo: 'https://img.test/pasta.jpg' },
  { row: 3, name: 'Roast salmon & lemons', time: '40 min', ingredients: '1 lb salmon\n2 lemons\n1 tbsp olive oil', photo: 'http://img.test/salmon.jpg' },
  { row: 4, name: 'Chili', time: '', ingredients: '', photo: '' },
];
const index = c.mbRecipeIndex_(RECIPES);
const LISTS = [
  { tabId: 't-k', storeName: 'Kroger', items: [{ text: 'Lemons', done: false }, { text: '🤖 feta', done: true }] },
  { tabId: 't-c', storeName: 'Costco Wholesale', items: [{ text: 'pasta', done: false }] },
];

console.log('\nMatching a dinner to its recipe');
{
  check('names match whatever their case, punctuation or "&"', c.mbNorm_('Roast Salmon and Lemons!') === c.mbNorm_('roast salmon & lemons') && !!index[c.mbNorm_('SPINACH pasta')]);
  check('a photo counts only when it is an https link', index[c.mbNorm_('spinach pasta')].photo === 'https://img.test/pasta.jpg' && index[c.mbNorm_('roast salmon & lemons')].photo === '');
  const lines = c.mbIngLines_(RECIPES[0].ingredients);
  check('ingredient lines read as foods, staples left out', J(lines.map(l => l.food)) === J(['pasta', 'spinach', 'feta']), J(lines));
  check('…lines split on new lines too', J(c.mbIngLines_(RECIPES[1].ingredients).map(l => l.food)) === J(['salmon', 'lemons']));
  const open = c.mbOpenItems_(LISTS);
  check('a ticked-off list item doesn’t count as on the list; the 🤖 mark is ignored', J(open.map(o => o.food)) === J(['lemons', 'pasta']));
  const days = [
    { day: 'Mon', mealName: 'spinach pasta', type: 'Home Cooked', status: 'Planned' },
    { day: 'Tue', mealName: 'Roast salmon & lemons', type: 'Home Cooked', status: 'Planned' },
    { day: 'Wed', mealName: 'Chili', type: 'Takeout', status: 'Planned' },
    { day: 'Thu', mealName: 'Mystery stew', type: 'Home Cooked', status: 'Planned' },
  ];
  const e = c.mbEnrichDays_(days, index, open);
  check('a matched dinner gets its photo, recipe row and minutes', e[0].photo === 'https://img.test/pasta.jpg' && e[0].recipeRow === 2 && e[0].mins === '25', J(e[0]));
  check('…and how many of its ingredients are on a list (pasta yes; spinach, feta no)', J(e[0].ingredients) === J({ total: 3, onList: 1 }), J(e[0].ingredients));
  check('…lemons on a list count, salmon not', J(e[1].ingredients) === J({ total: 2, onList: 1 }));
  check('a takeout night counts no ingredients', e[2].ingredients === undefined && e[2].recipeRow === 4);
  check('a dinner with no recipe is left exactly as it was', e[3] === days[3]);
}

console.log('\nThe week’s ingredients, by store');
{
  const days = [
    { day: 'Mon', mealName: 'Spinach pasta', type: 'Home Cooked', status: 'Planned' },
    { day: 'Tue', mealName: 'Roast salmon & lemons', type: 'Home Cooked', status: 'Planned' },
    { day: 'Wed', mealName: 'Spinach pasta', type: '', status: 'Planned' },
    { day: 'Thu', mealName: 'Roast salmon & lemons', type: 'Home Cooked', status: 'Cooked' },
    { day: 'Fri', mealName: 'Spinach pasta', type: 'Eating Out', status: 'Planned' },
  ];
  const onHand = [{ item: 'Baby spinach', status: 'on hand' }, { item: 'salmon fillets', status: 'pending' }];
  const usual = { feta: 'costco', salmon: 'Trader Joe’s' };
  const g = c.mbWeekIngredients_(days, index, onHand, LISTS, f => usual[f] || '');
  const flat = {}; g.forEach(s => s.items.forEach(it => { flat[it.name] = { store: s.store, onList: it.onList, for: it.for }; }));
  check('on-hand foods are left out (spinach); a pending one isn’t on hand yet (salmon)', !flat.spinach && !!flat.salmon, J(flat));
  check('a food used by two dinners is listed once, for both', J(flat.pasta && flat.pasta.for) === J(['Spinach pasta']) && Object.keys(flat).length === 4, J(flat));
  check('already on a list: under that list, ticked', flat.pasta.store === 'Costco Wholesale' && flat.pasta.onList === true && flat.lemons.store === 'Kroger' && flat.lemons.onList === true);
  check('otherwise under the store it’s usually bought at (a name inside the list’s name counts)', flat.feta.store === 'Costco Wholesale' && flat.feta.onList === false);
  check('a usual store with no list, or none learned: the first list', flat.salmon.store === 'Kroger' && flat.salmon.onList === false);
  check('a cooked or eating-out dinner needs nothing (Thu cooked, Fri out add no second "for")', J(flat.salmon.for) === J(['Roast salmon & lemons']) && J(flat.feta.for) === J(['Spinach pasta']));
  const skipped = c.mbWeekIngredients_([{ day: 'Mon', mealName: 'Spinach pasta', type: 'Home Cooked', status: 'Skipped' }], index, [], LISTS, () => '');
  check('…a skipped one really adds nothing', skipped.length === 0, J(skipped));
  check('no shopping lists: nothing to group', J(c.mbWeekIngredients_(days, index, [], [], () => '')) === '[]');
  const fetaItem = [].concat(...g.map(x => x.items)).filter(it => it.name === 'feta')[0] || {};
  check('each item keeps its recipe line for reference', fetaItem.line === '4 oz feta', J(fetaItem));
  check('stores come in the order their first item needs them', J(g.map(x => x.store)) === J(['Costco Wholesale', 'Kroger']), J(g.map(x => x.store)));
}

console.log('\nAdding to the lists');
{
  const added = [];
  c.veraLocked_ = fn => fn();
  c.getShoppingList_ = () => LISTS;
  c.addShoppingItem_ = (tab, text) => { added.push([tab, text]); };
  const r = c.webMealIngredientsAdd_({ items: [{ name: 'feta', tabId: 't-c' }, { name: 'salmon', tabId: 't-k' }, { name: 'lemons', tabId: 't-k' }, { name: 'pasta', tabId: 't-k' }, { name: 'eggs', tabId: 't-nope' }, { name: 'feta', tabId: 't-c' }] });
  check('each item goes to the list it was given', J(added) === J([['t-c', 'feta'], ['t-k', 'salmon'], ['t-k', 'pasta']]), J(added));
  check('one already on that list, a list that doesn’t exist, and a repeat are skipped', r.added === 3 && r.skipped === 3, J(r));
  check('the counts come back per store', J(r.perStore) === J({ 'Costco Wholesale': 1, Kroger: 2 }), J(r.perStore));
  check('nothing to add is refused', c.webMealIngredientsAdd_({ items: [] }).ok === false && c.webMealIngredientsAdd_({}).ok === false);
}

console.log('\nWired in');
{
  check('meal_plan adds the photos and counts, before on hand rides along', /mbEnrichWeeks_\(weeks\);[\s\S]{0,800}weeks\[0\]\.onHand = ohWeek_/.test(fnSrc(WEB, 'webGetMealPlan_')));
  check('…and never fails the planner for it', /function mbEnrichWeeks_\(weeks\) \{\n  try \{/.test(MB));
  check('meal_ingredients is a GET route', /case 'meal_ingredients':\s+return jsonOut_\(webMealIngredients_\(e\)\);/.test(WEB));
  check('meal_ingredients_add is a POST route', /case 'meal_ingredients_add':\s+return jsonOut_\(webMealIngredientsAdd_\(body\)\);/.test(WEB));
  check('adding runs under the lock', /return veraLocked_\(function\(\) \{/.test(fnSrc(MB, 'webMealIngredientsAdd_')));
  check('the store comes from what you usually buy where', /rlStoreMap_\(rlStoreRows_\(\), rlDay_\(\)\)/.test(fnSrc(MB, 'webMealIngredients_')) && /rlListFor_\(lists, storeOf \? storeOf\(food\) : ''\)/.test(MB));
}

console.log('\nThe dashboards');
const START = '// ---- MealBoard (Meal Plan: Plan, and Ideas & groceries) — SHARED VERBATIM', END = '// ---- /MealBoard ----';
const block = s => { const a = s.indexOf(START), b = s.indexOf(END); return a === -1 || b === -1 ? '' : s.slice(a, b); };
{
  check('both dashboards carry the MealBoard block, word for word', block(APP).length > 10000 && block(APP) === block(LITE));
  check('index.html is built from it', IDX.includes('function MealBoard(props)'));
  check('the Meal Plan page in both is MealBoard', /function MealPlanSubTab\(\{apiUrl,apiToken\}\)\{[^\n]*return React\.createElement\(MealBoard,\{call:mpCall,post:mpPost\}\);\}/.test(APP)
        && /return React\.createElement\(MealBoard, \{ call: mpCall, post: mpPost \}\);/.test(LITE));
  const d = vm.createContext({ Object, String, Number, Math, JSON, Date });
  const B = block(APP);
  ['MB_DAYS_', 'MB_LONG_', 'MB_KINDS_'].forEach(n => vm.runInContext(varSrc(B, n), d));
  ['mbIso_', 'mbMonday_', 'mbDateFor_', 'mbDay_', 'mbDone_', 'mbSummary_', 'mbSwap_', 'mbToTry_', 'mbIngPicked_'].forEach(n => vm.runInContext(fnSrc(B, n), d));
  check('the week runs Monday to Sunday', d.mbDateFor_('2026-12-07', 'Sun') === '2026-12-13' && d.mbMonday_(new Date(2026, 11, 6)) === '2026-11-30' && d.mbMonday_(new Date(2026, 11, 9)) === '2026-12-07');
  const days = [{ day: 'Mon', mealName: 'Pasta', type: 'Home Cooked', status: 'Planned', ingredients: { total: 5, onList: 2 } }, { day: 'Tue', mealName: '', type: '' },
                { day: 'Wed', mealName: 'Tacos', type: 'Takeout' }, { day: 'Thu', mealName: 'Soup', type: '', status: 'Cooked', ingredients: { total: 4, onList: 0 } }];
  const s = d.mbSummary_(days, [{ status: 'on hand', useSoon: true }, { status: 'pending', useSoon: true }, { status: 'on hand' }]);
  check('the summary: planned (a blank row is open), home cooked, not on a list (cooked ones don’t count), use soon', J(s) === J({ planned: 3, home: 2, toList: 3, soon: 1 }), J(s));
  const sw = d.mbSwap_(days, 'Mon', 'Wed');
  check('a move onto a planned day swaps the two', (d.mbDay_(sw, 'Wed') || {}).mealName === 'Pasta' && (d.mbDay_(sw, 'Mon') || {}).mealName === 'Tacos');
  const mv = d.mbSwap_(days, 'Mon', 'Fri');
  check('a move onto an open day leaves the first day open', (d.mbDay_(mv, 'Fri') || {}).mealName === 'Pasta' && d.mbDay_(mv, 'Mon') === null);
  check('to try: recipes never made and not planned', J(d.mbToTry_([{ name: 'A' }, { name: 'B', lastMade: '2026-01-02' }, { name: 'C', nextPlanned: '2026-12-09' }, { name: '' }]).map(r => r.name)) === J(['A']));
  const st = [{ store: 'Kroger', tabId: 'k', items: [{ name: 'feta' }, { name: 'lemons', onList: true }, { name: 'eggs' }] }, { store: 'Costco', tabId: 'c', items: [{ name: 'salmon' }] }];
  const p = d.mbIngPicked_(st, { eggs: { off: true }, salmon: { tabId: 'k' } });
  check('Add sends the ticked items not on a list yet, each to the store chosen for it', J(p) === J({ items: [{ name: 'feta', tabId: 'k' }, { name: 'salmon', tabId: 'k' }], lists: 1 }), J(p));
  check('drag uses pointer events and drops on a day by its data-mb-day', /addEventListener\('pointermove',dd\.move\)/.test(B) && /closest\('\[data-mb-day\]'\)/.test(B) && /onPointerDown:function\(e\)\{D\.current\.grab\(e,wk\.weekStart,day\);\}/.test(B));
  check('a drop is one move_meal, with Undo moving it back', /write\('move_meal',\{fromWeekStart:ws,fromDay:from,toWeekStart:toWs,toDay:to\},label,function\(\)\{write\('move_meal',\{fromWeekStart:toWs,fromDay:to,toWeekStart:ws,toDay:from\}/.test(B));
  check('Suggest the rest of the week and What can I make? open MealHand’s sheets', /h\(sheet\.kind==='suggest'\?MpSuggestSheet:MpCookSheet,/.test(B));
  check('the tab chosen is remembered on this device', /localStorage\.setItem\('vera_mb_tab',t\)/.test(B));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
