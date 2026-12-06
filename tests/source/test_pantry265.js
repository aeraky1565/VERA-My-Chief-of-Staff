// Kitchen › Pantry, issue #265 (Pantry.js): the page reads Purchase History once (not twice per
// item), each item gets a state (out / low / unsure / stocked / stale) and how much is likely left,
// things that keep get a longer first guess, Still have some teaches the cycle, and pack sizes:
// what you usually buy, how long that lasts, and a different size this time. Plus the 5-minute
// cache, the lists asked separately, and the routes. Invented items.
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const PA = read('Pantry.js'), WEB = read('WebApp.js'), HP = read('HomePurchases.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const TODAY = '2026-12-06';

// rows: [item, date, store, qty, unit]
function ctx(rows, opts) {
  opts = opts || {};
  const data = rows.map((r, i) => ['PH-' + i, r[0], r[0].toLowerCase().replace(/\s+\d.*$/, ''), '', r[1], r[3] == null ? '' : r[3], r[4] || '', r[2] || 'Costco', '', 'test', '']);
  const c = { String, Number, Math, JSON, Date, Object, RegExp, Array, isNaN, parseInt, parseFloat, Logger: { log() {} },
    PURCHASE_HISTORY_HEADERS: new Array(11).fill('h'), store: Object.assign({}, opts.store || {}), reads: 0, cache: {}, cacheOps: [], listReads: 0,
    Session: { getScriptTimeZone: () => 'UTC' },
    Utilities: { formatDate: (d, tz, f) => f === 'yyyy-MM-dd' ? TODAY : d.toISOString().slice(0, 10) } };
  c.CacheService = { getScriptCache: () => ({ get: k => c.cache[k] || null, put: (k, v) => { c.cacheOps.push('put'); c.cache[k] = v; }, remove: k => { c.cacheOps.push('remove'); delete c.cache[k]; } }) };
  c.getConfigValues = () => Object.assign({ pantry_enabled: 'true', pantry_restock_days_ahead: '7' }, opts.cfg || {});
  c.veraStoreGet_ = k => c.store[k] == null ? null : c.store[k];
  c.veraStoreSet_ = (k, v) => { c.store[k] = v; return true; };
  c.getShoppingList_ = () => { c.listReads++; return opts.lists || [{ tabId: 't1', storeName: 'Costco', items: [{ text: 'rice' }] }]; };
  c.addShoppingItem_ = () => ({ ok: true });
  c.setConfigRow_ = () => {};
  c.ohWeek_ = () => []; c.getCurrentWeekStart_ = () => '2026-11-30';
  vm.createContext(c); vm.runInContext(PA, c);
  c.getPurchaseHistorySheet_ = () => ({ getLastRow: () => data.length + 1, getRange: (r0, col, n, w) => ({ getValues: () => { c.reads++; return data.map(r => r.slice(col - 1, col - 1 + w)); } }) });
  return c;
}
const J2 = o => J(o);

console.log('\none read for the whole page');
{
  const rows = [];
  ['milk', 'eggs', 'bread', 'olive oil', 'rice', 'flour', 'butter', 'coffee'].forEach((n, k) => { rows.push([n, '2026-10-0' + (k + 1)]); rows.push([n, '2026-11-0' + (k + 1)]); });
  const c = ctx(rows);
  const r = c.webPantry_({ parameter: { lists: '0' } });
  check('8 items, Purchase History read once (it used to be twice per item)', r.items.length === 8 && c.reads === 1, 'reads=' + c.reads);
  check('lists=0 leaves the shopping-list Doc alone', c.listReads === 0 && J(r.stores) === '[]');
  const l = c.webPantryLists_();
  check('pantry_lists: which items are on a list, and the stores', l.onList.rice === 'Costco' && J(l.stores) === J(['Costco']) && c.listReads === 1, J(l));
  c.reads = 0; c._paData_ = null;
  c.webPantry_({ parameter: { lists: '0' } });
  check('the page is kept 5 minutes: a second open reads nothing', c.reads === 0, 'reads=' + c.reads);
  c.webPantry_({ parameter: { lists: '0', fresh: '1' } });
  check('…fresh=1 reads it again', c.reads === 1);
  const r2 = c.webPantry_({ parameter: {} });
  check('without lists=0 the items carry onList', r2.items.find(i => i.normalized === 'rice').onList === 'Costco' && J(r2.stores) === J(['Costco']));
}

console.log('\nstates');
{
  const s = (o, d) => J(ctx([]).pantryState_(o, d || 7));
  check('out: only when you said so', s({ out: true, daysUntil: -3, avgDays: 7 }) === J({ state: 'out', left: 0 }));
  check('a passed guess is not out: unsure', s({ daysUntil: -4, avgDays: 30 }) === J({ state: 'unsure', left: 0 }));
  check('within the window: low; how much is left is days to go over the cycle', s({ daysUntil: 3, avgDays: 30 }) === J({ state: 'low', left: 0.1 }));
  check('later: stocked; not bought lately: stale; unknown left is null', s({ daysUntil: 20, avgDays: 30 }) === J({ state: 'stocked', left: 0.67 }) && s({ stale: true, daysUntil: null, avgDays: 7 }) === J({ state: 'stale', left: null }));
  const c = ctx([['milk', '2026-11-28'], ['milk', '2026-12-05'], ['chocolate chips', '2026-10-27'], ['bread', '2026-11-20']]);
  const m = c.webPantry_({ parameter: { lists: '0' } }).items.reduce((o, i) => (o[i.normalized] = i, o), {});
  check('on the page: milk running low, chocolate still in the pantry (it keeps), old bread not bought lately', m.milk.state === 'low' && m['chocolate chips'].state === 'stocked' && m['chocolate chips'].keepsLong && m.bread.state === 'stale', J([m.milk.state, m['chocolate chips'].state, m.bread.state]));
}

console.log('\nthings that keep');
{
  const c = ctx([['flour', '2026-11-01'], ['dark chocolate', '2026-11-01'], ['cumin', '2026-11-01'], ['canned tomatoes', '2026-11-01'], ['milk', '2026-11-01']]);
  check('first guesses: flour and chocolate 3 months, spices 6, canned 3; milk unchanged', ['flour', 'dark chocolate', 'cumin', 'canned tomatoes', 'milk'].map(n => c.getDepletionRate_(n, {}).avgDays).join() === '90,90,180,90,7');
  check('keepsLong for the tag', c.pantryKeepsLong_('flour') === 90 && c.pantryKeepsLong_('milk') === 0);
}

console.log('\nStill have some learns');
{
  const c = ctx([['coffee', '2026-10-01'], ['coffee', '2026-10-21']]);   // every ~20 days
  check('before: every ~20 days', c.getDepletionRate_('coffee', {}).avgDays === 20);
  c.webPantryUsed_({ parameter: { name: 'coffee', kind: 'have' } });
  const u = JSON.parse(c.store.PANTRY_USAGE).coffee;
  check('Still have some 46 days after the buy: it lasts at least 47', u.atLeast === 47 && u.have === TODAY, J(u));
  check('…and the cycle learns it, not just this guess', c.getDepletionRate_('coffee', JSON.parse(c.store.PANTRY_USAGE)).avgDays === 47);
}

console.log('\npack sizes');
{
  const c = ctx([]);
  const p = t => J(c.pantrySizeParse_(t));
  check('sizes read: 20 lb bag, 18, a dozen, 3 L tin, 500 g', p('20 lb bag') === J({ qty: 9072, unit: 'g' }) && p('18') === J({ qty: 18, unit: 'n' }) && p('a dozen') === J({ qty: 12, unit: 'n' }) && p('3 L tin') === J({ qty: 3000, unit: 'ml' }) && p('500 g') === J({ qty: 500, unit: 'g' }));
  check('nothing to read → null', c.pantrySizeParse_('big bag') === null && c.pantrySizeParse_('') === null);
  const S = { size: '20 lb bag', lasts: 180 };
  check('what you set is the cycle', c.pantrySizedDays_(S, { date: '2026-11-01', item: 'rice' }) === 180);
  check('a 5 lb bag this time lasts a quarter as long', c.pantrySizedDays_(Object.assign({}, S, { thisTime: { size: '5 lb', date: '2026-11-02' } }), { date: '2026-11-01', item: 'rice' }) === 45);
  check('…an older "this time" (before the last buy) doesn’t count', c.pantrySizedDays_(Object.assign({}, S, { thisTime: { size: '5 lb', date: '2026-10-01' } }), { date: '2026-11-01', item: 'rice' }) === 180);
  check('the receipt line’s size counts too (qty and unit, or in the name)', c.pantrySizedDays_(S, { date: '2026-11-01', item: 'rice', qty: 10, unit: 'lb' }) === 90 && c.pantrySizedDays_(S, { date: '2026-11-01', item: 'Basmati rice 10lb' }) === 90);
  check('sizes that can’t compare (lb vs eggs) don’t scale', c.pantrySizedDays_(Object.assign({}, S, { thisTime: { size: '12', date: '2026-11-02' } }), { date: '2026-11-01' }) === 180);
  check('eggs: 18 last 14 days, a dozen ~9', c.pantrySizedDays_({ size: '18', lasts: 14, thisTime: { size: 'a dozen', date: TODAY } }, { date: '2026-12-01' }) === 9);
  check('no lasts set → nothing (VERA learns)', c.pantrySizedDays_({ size: '20 lb' }, { date: '2026-11-01' }) === 0);
}
{
  const c = ctx([['rice', '2026-06-01'], ['rice', '2026-06-20'], ['rice', '2026-11-20']]);   // learned ~every few weeks
  c.webPantry_({ parameter: { lists: '0' } }); c.cacheOps = [];
  const r = c.webPantrySize_({ parameter: { name: 'Rice', size: '20 lb bag', lasts: '180' } });
  check('pantry_size saves the usual size and how long it lasts', J(JSON.parse(c.store.PANTRY_SIZES)) === J({ rice: { size: '20 lb bag', lasts: 180 } }) && r.lasts === 180 && r.size === '20 lb bag', J(r));
  check('…and answers with the new guess: ~6 months from the last buy, stocked', r.avgDays === 180 && r.estimatedNext === '2027-05-19' && r.state === 'stocked', J(r));
  check('…and clears the page cache', c.cacheOps.indexOf('remove') !== -1);
  const r2 = c.webPantrySize_({ parameter: { name: 'rice', thisTime: '5 lb' } });
  check('this time only: 5 lb → ~45 days; the usual size stays', r2.avgDays === 45 && r2.thisTime === '5 lb' && JSON.parse(c.store.PANTRY_SIZES).rice.size === '20 lb bag', J(r2));
  const m = c.webPantry_({ parameter: { lists: '0' } }).items.find(i => i.normalized === 'rice');
  check('the page carries the size, how long it lasts, and this time', m.size === '20 lb bag' && m.lasts === 180 && m.thisTime === '5 lb' && m.confidence === 'set', J(m));
  c.webPantrySize_({ parameter: { name: 'rice', size: '', lasts: '', thisTime: '' } });
  check('clearing all three forgets the item (VERA learns again)', J(JSON.parse(c.store.PANTRY_SIZES)) === '{}');
  let err = ''; try { c.webPantrySize_({ parameter: { name: '' } }); } catch (e) { err = e.message; }
  check('a name is needed', /name required/.test(err));
}

console.log('\nwhat clears the cache');
{
  const c = ctx([['milk', '2026-11-28']]);
  const wipes = fn => { c.webPantry_({ parameter: { lists: '0' } }); c.cacheOps = []; fn(); return c.cacheOps.indexOf('remove') !== -1; };
  check('Ran out / Still have some', wipes(() => c.webPantryUsed_({ parameter: { name: 'milk', kind: 'used' } })));
  check('☆ staple', wipes(() => c.webPantryStaple_({ parameter: { name: 'milk', on: 'true' } })));
  check('🛒 Add', wipes(() => c.webPantryAdd_({ parameter: { name: 'milk' } })));
  check('a new purchase logged (receipt or check-off)', /setValues\(rows\);\n\s*if \(typeof pantryForget_ === 'function'\) pantryForget_\(\);/.test(PA));
  check('Move to Home & seasonal', /if \(typeof pantryForget_ === 'function'\) pantryForget_\(\);   \/\/ #265/.test(HP));
}

console.log('\nwiring');
check('routes: pantry takes its parameters; pantry_lists and pantry_size', /case 'pantry':\s*return jsonOut_\(webPantry_\(e\)\);/.test(WEB) && /case 'pantry_lists':\s*return jsonOut_\(webPantryLists_\(\)\);/.test(WEB) && /case 'pantry_size':\s*return jsonOut_\(webPantrySize_\(e\)\);/.test(WEB));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
