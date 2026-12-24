// ============================================================
// VERA — MealBoard.js  (Meal Plan redesign)
// What the new Meal Plan screen needs on top of the planner (MealPlan.js, OnHand.js):
//   - meal_plan enrichment: each dinner that matches a recipe gets its recipe photo, prep time
//     and how many of its ingredients are already on a shopping list ("🛒 On list 4/6");
//   - meal_ingredients: the week's home-cooked dinners → their ingredients, merged, minus what's
//     on hand, each under the store you usually buy it at (Learning.js), ticked when it's
//     already on a list;
//   - meal_ingredients_add: adds the picked items, each to its store's list, skipping any
//     already there.
// Ingredient lines are read the way What can I make? reads them (OnHand.js mpIngredient_,
// mpCovers_, MP_STAPLES_), so both screens agree on what a recipe needs.
// Two layers: pure (mbNorm_, mbRecipeIndex_, mbIngLines_, mbOnListCount_, mbEnrichDays_,
// mbWeekIngredients_) and the reads around them.
// ============================================================

var MB_DONE_STATUSES_ = ['cooked', 'skipped'];

/** Pure: a meal or recipe name as a key: lower case, no punctuation, single spaces. */
function mbNorm_(s) { return String(s == null ? '' : s).toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim(); }

/** Pure: recipes by their name's key. A photo counts only when it is an https link. */
function mbRecipeIndex_(recipes) {
  var out = {};
  (recipes || []).forEach(function(r) {
    var k = mbNorm_(r && r.name);
    if (k && !out[k]) out[k] = { name: r.name, row: r.row || 0, photo: /^https:\/\//.test(String(r.photo || '')) ? String(r.photo) : '', mins: String(r.time || r.prepTime || '').trim(), ingredients: String(r.ingredients || '') };
  });
  return out;
}

/** Pure: a recipe's ingredient lines → [{line, food}], staples and blanks left out, one per food. */
function mbIngLines_(ingredients) {
  var seen = {}, out = [];
  String(ingredients || '').split(/[\n,;]+/).forEach(function(line) {   // split as mpCook_ splits them
    var t = String(line).trim(), food = mpIngredient_(t);
    if (!t || !food || MP_STAPLES_.test(food) || seen[food]) return;
    seen[food] = true;
    out.push({ line: t, food: food });
  });
  return out;
}

/** Pure: the open shopping items as [{food, tabId, store}] (ticked-off items don't count). */
function mbOpenItems_(stores) {
  var out = [];
  (stores || []).forEach(function(s) {
    (s.items || []).forEach(function(it) {
      if (it.done) return;
      var food = normalizeItemName_(String(it.text || '').replace(/^🤖\s*/, ''));
      if (food) out.push({ food: food, tabId: s.tabId, store: s.storeName });
    });
  });
  return out;
}

/** Pure: the open item that already covers a food, or null. */
function mbOnList_(open, food) { return (open || []).filter(function(o) { return mpCovers_(o.food, food); })[0] || null; }

/** Pure: how many of a recipe's ingredients are on an open list. → {total, onList} */
function mbOnListCount_(lines, open) {
  return { total: lines.length, onList: lines.filter(function(l) { return !!mbOnList_(open, l.food); }).length };
}

/**
 * Pure: a week's dinners with their recipe: photo, recipeRow, mins, and ingredients {total,
 * onList} for a home-cooked dinner. A dinner with no matching recipe is left as it is.
 */
function mbEnrichDays_(days, index, open) {
  return (days || []).map(function(d) {
    var r = d && d.mealName ? index[mbNorm_(d.mealName)] : null;
    if (!r) return d;
    var out = Object.assign({}, d, { photo: r.photo, recipeRow: r.row, mins: r.mins });
    if (!d.type || d.type === 'Home Cooked') {
      var lines = mbIngLines_(r.ingredients);
      if (lines.length) out.ingredients = mbOnListCount_(lines, open);
    }
    return out;
  });
}

/**
 * Pure: the week's shopping, by store. days: the week's dinners; index: recipes by key;
 * onHand: [{item, status}]; stores: the shopping lists; storeOf(food) → a store name or ''.
 * Cooked and skipped dinners, and other kinds than Home Cooked, need nothing. A food on hand
 * is left out. A food already on a list goes under that list, ticked; any other under its
 * usual store's list, else the first list. → [{store, tabId, items: [{name, line, for, onList}]}]
 */
function mbWeekIngredients_(days, index, onHand, stores, storeOf) {
  var lists = (stores || []).filter(function(s) { return s && s.tabId; });
  if (!lists.length) return [];
  var open = mbOpenItems_(lists), have = (onHand || []).filter(function(x) { return x && String(x.status || 'on hand') === 'on hand'; });
  var byFood = {}, order = [];
  (days || []).forEach(function(d) {
    if (!d || !d.mealName || (d.type && d.type !== 'Home Cooked') || MB_DONE_STATUSES_.indexOf(String(d.status || '').toLowerCase()) !== -1) return;
    var r = index[mbNorm_(d.mealName)];
    if (!r) return;
    mbIngLines_(r.ingredients).forEach(function(l) {
      if (have.some(function(x) { return mpCovers_(normalizeItemName_(x.item), l.food); })) return;
      if (!byFood[l.food]) { byFood[l.food] = { name: l.food, line: l.line, for: [] }; order.push(l.food); }
      if (byFood[l.food].for.indexOf(d.mealName) === -1) byFood[l.food].for.push(d.mealName);
    });
  });
  var groups = {}, gOrder = [];
  var put = function(list, item) { if (!groups[list.tabId]) { groups[list.tabId] = { store: list.storeName, tabId: list.tabId, items: [] }; gOrder.push(list.tabId); } groups[list.tabId].items.push(item); };
  order.forEach(function(food) {
    var it = byFood[food], hit = mbOnList_(open, food);
    if (hit) { put(lists.filter(function(s) { return s.tabId === hit.tabId; })[0], Object.assign({ onList: true }, it)); return; }
    put(rlListFor_(lists, storeOf ? storeOf(food) : '') || lists[0], Object.assign({ onList: false }, it));
  });
  return gOrder.map(function(k) { return groups[k]; });
}

// ---- reads and routes ---------------------------------------------------------------------

/** The recipes with their photo (the Photo column, Recipes.js). */
function mbReadRecipes_() {
  var sheet = getSpreadsheet().getSheetByName(TABS.RECIPES);
  if (!sheet || sheet.getLastRow() < 2) return [];
  var width = Math.min(Math.max(RC_PHOTO_COL_, RECIPE_HEADERS.length), sheet.getMaxColumns());
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, width).getValues().map(function(r, i) {
    return { row: i + 2, name: String(r[0] || '').trim(), time: String(r[3] || '').trim(), ingredients: String(r[5] || ''), photo: String(r[RC_PHOTO_COL_ - 1] || '').trim() };
  }).filter(function(r) { return r.name; });
}

/** meal_plan: the weeks, each dinner with its recipe's photo and shopping state. Never throws. */
function mbEnrichWeeks_(weeks) {
  try {
    var index = mbRecipeIndex_(mbReadRecipes_());
    var open = [];
    try { open = mbOpenItems_(getShoppingList_()); } catch (e) { open = []; }
    (weeks || []).forEach(function(w) { w.days = mbEnrichDays_(w.days, index, open); });
  } catch (e) { Logger.log('mbEnrichWeeks_: ' + e.message); }
  return weeks;
}

/** GET meal_ingredients [weekStart] → { stores: [{store, tabId, items}], toBuy } */
function webMealIngredients_(e) {
  var p = (e && e.parameter) || {};
  var weekStart = String(p.weekStart || getCurrentWeekStart_()).trim();
  var stores = getShoppingList_();
  if (!stores.length) return { ok: false, error: 'No shopping lists yet: VERA needs the shopping Doc (SHOPPING_LIST_DOC_ID).' };
  var onHand = [];
  try { onHand = ohWeek_(weekStart); } catch (x) { onHand = []; }
  var map = null;
  try { map = rlStoreMap_(rlStoreRows_(), rlDay_()); } catch (x) { map = null; }
  var storeOf = function(food) { return map ? rlStoreFor_(food, map) : ''; };
  var groups = mbWeekIngredients_(getMealPlanWeek_(weekStart), mbRecipeIndex_(mbReadRecipes_()), onHand, stores, storeOf);
  var toBuy = 0;
  groups.forEach(function(g) { g.items.forEach(function(it) { if (!it.onList) toBuy++; }); });
  return { ok: true, weekStart: weekStart, stores: groups, toBuy: toBuy, lists: stores.map(function(s) { return { tabId: s.tabId, store: s.storeName }; }) };
}

/** POST meal_ingredients_add { items: [{name, tabId}] } → each added to its list, unless already there. */
function webMealIngredientsAdd_(body) {
  var items = ((body || {}).items || []).filter(function(x) { return x && String(x.name || '').trim() && String(x.tabId || '').trim(); }).slice(0, 80);
  if (!items.length) return { ok: false, error: 'Nothing to add.' };
  if ((body || {}).preview) { var ps = getShoppingList_(); return { ok: true, preview: true, lines: mbIngredientsLines_(mbIngredientsPlan_(items, ps, mbOpenItems_(ps))) }; }   // #316: written nowhere
  return veraLocked_(function() {
    var stores = getShoppingList_(), plan = mbIngredientsPlan_(items, stores, mbOpenItems_(stores)), per = {};
    plan.add.forEach(function(x) { addShoppingItem_(x.tabId, x.name); per[x.store] = (per[x.store] || 0) + 1; });
    return { ok: true, added: plan.add.length, skipped: plan.skip.length + plan.unknown.length, perStore: per, lines: mbIngredientsLines_(plan) };
  });
}

/**
 * Pure (#316): which ingredients go to which store's list, and which are left off because the same food is
 * already on that list (or the store is gone). stores: getShoppingList_; open: mbOpenItems_.
 * → { add: [{tabId, name, store}], skip: [name], unknown: [name] }
 */
function mbIngredientsPlan_(items, stores, open) {
  var add = [], skip = [], unknown = [], have = (open || []).slice();
  (items || []).forEach(function(x) {
    var tabId = String(x.tabId), name = String(x.name).trim().slice(0, 120), food = normalizeItemName_(name);
    var s = (stores || []).filter(function(st) { return st.tabId === tabId; })[0];
    if (!s) { unknown.push(name); return; }
    if (have.some(function(o) { return o.tabId === tabId && mpCovers_(o.food, food); })) { skip.push(name); return; }
    add.push({ tabId: tabId, name: name, store: s.storeName });
    have.push({ food: food, tabId: tabId });
  });
  return { add: add, skip: skip, unknown: unknown };
}

/** Pure (#316): an ingredients plan in words. */
function mbIngredientsLines_(plan) {
  var per = {}, order = [], out = [], some = function(l) { return l.slice(0, 4).join(', ') + (l.length > 4 ? ' and ' + (l.length - 4) + ' more' : ''); };
  plan.add.forEach(function(x) { if (!per[x.store]) { per[x.store] = 0; order.push(x.store); } per[x.store]++; });
  out.push(plan.add.length ? 'Adds ' + plan.add.length + ' item' + (plan.add.length === 1 ? '' : 's') + ': ' + order.map(function(k) { return k + ' ' + per[k]; }).join(', ') : 'Nothing new to add');
  if (plan.skip.length) out.push('Already on a list, left off: ' + some(plan.skip));
  if (plan.unknown.length) out.push({ t: 'Its store isn’t on your lists any more, left off: ' + some(plan.unknown), warn: true });
  return out;
}
