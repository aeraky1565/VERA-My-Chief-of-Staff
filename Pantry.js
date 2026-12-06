// ============================================================
// SMART PURCHASE HISTORY & CONSUMPTION INTELLIGENCE — Issue #111
// Learns consumption rates from purchase history via EMA and
// auto-restocks the shopping Google Doc when items are due.
// No real-time pantry inventory — everything derived from
// purchase intervals (how often you buy, not how much is left).
// ============================================================

// ─── BOOTSTRAP DEFAULTS ──────────────────────────────────────
// Sensible starting intervals (days) before purchase history accumulates.
var PANTRY_DEFAULTS = {
  'milk': 7, 'eggs': 14, 'bread': 7, 'butter': 21, 'cheese': 14,
  'yogurt': 7, 'coffee': 30, 'tea': 30,
  'toilet paper': 14, 'paper towels': 21,
  'dish soap': 30, 'laundry detergent': 30, 'olive oil': 30,
  'pasta': 21, 'rice': 30, 'chicken': 7, 'ground beef': 7,
  'dishwasher pods': 30, 'garbage bags': 30, 'hand soap': 21,
  'shampoo': 30, 'conditioner': 30, 'toothpaste': 30,
};

// ─── NORMALIZATION ────────────────────────────────────────────

/**
 * Converts a raw item text to a canonical lowercase form for EMA grouping.
 * Strips leading quantity tokens (e.g. "2x", "2L", "24ct"), lowercases.
 * Claude receipt scan already provides canonical names — this cleans up
 * checkout-button items (user-written text in the Google Doc).
 */
function normalizeItemName_(rawText) {
  if (!rawText) return '';
  return String(rawText)
    .toLowerCase()
    .replace(/^\d+(\.\d+)?\s*(x|l|ml|oz|lb|kg|g|ct|pk|pack|each|unit|units)\s+/i, '') // leading qty+unit
    .replace(/^\d+\s*x\s*/i, '')   // "2x " prefix
    .replace(/\s+\d+(\.\d+)?\s*(l|ml|oz|lb|kg|g|ct|pk|pack)\b/gi, '') // trailing qty+unit
    .replace(/\s{2,}/g, ' ')
    .trim();
}

// ─── SHEET ACCESS ─────────────────────────────────────────────

function getPurchaseHistorySheet_() {
  var ss = getSpreadsheet();
  var sh = ss.getSheetByName(TABS.PURCHASE_HISTORY);
  if (!sh) throw new Error('Purchase History tab not found. Run createSheetTabs() to create it.');
  return sh;
}

// ─── READ FUNCTIONS ───────────────────────────────────────────

/**
 * Returns all purchase rows matching a normalized item name.
 * Matches exactly first, then fuzzy (≥70% token overlap).
 * Sorted by date ascending.
 */
// #265: Purchase History is read once per run and shared by every item (it used to be read
// twice per item, which made Kitchen › Pantry slow). pantryForget_ drops it after a write.
var _paData_ = null, _paCfg_ = null;
var PANTRY_CACHE_KEY_ = 'PANTRY_V1', PANTRY_CACHE_SECS_ = 300;
function pantryData_() {
  if (_paData_) return _paData_;
  var sh = getPurchaseHistorySheet_();
  _paData_ = sh.getLastRow() < 2 ? [] : sh.getRange(2, 1, sh.getLastRow() - 1, PURCHASE_HISTORY_HEADERS.length).getValues();
  return _paData_;
}
function pantryCfg_() { return _paCfg_ || (_paCfg_ = getConfigValues() || {}); }
/** After anything that changes what Pantry shows: the run's copy and the 5-minute page cache go. */
function pantryForget_() {
  _paData_ = null; _paCfg_ = null;
  try { CacheService.getScriptCache().remove(PANTRY_CACHE_KEY_); } catch (e) {}
}

function getPurchaseRows_(normalizedName) {
  var data = pantryData_();
  if (!data.length) return [];
  var target = (normalizedName || '').toLowerCase().trim();
  var targetTokens = target.split(/\s+/).filter(function(t) { return t.length > 1; });

  var results = [];
  data.forEach(function(row) {
    var norm = String(row[2] || '').toLowerCase().trim(); // col 3 = Normalized
    if (!norm) return;

    var isMatch = (norm === target);
    if (!isMatch && targetTokens.length > 0) {
      var normTokens = norm.split(/\s+/).filter(function(t) { return t.length > 1; });
      if (normTokens.length > 0) {
        var shared = targetTokens.filter(function(t) { return normTokens.indexOf(t) !== -1; });
        var overlap = shared.length / Math.max(targetTokens.length, normTokens.length);
        isMatch = overlap >= 0.7;
      }
    }
    if (!isMatch) return;

    results.push({
      id:       String(row[0]  || ''),
      item:     String(row[1]  || ''),
      normalized: String(row[2] || ''),
      category: String(row[3]  || ''),
      date:     (row[4] instanceof Date && !isNaN(row[4].getTime()))
                  ? Utilities.formatDate(row[4], Session.getScriptTimeZone(), 'yyyy-MM-dd')
                  : String(row[4] || '').trim(),
      qty:      row[5]  !== '' ? parseFloat(row[5])  : null,
      unit:     String(row[6]  || ''),
      store:    String(row[7]  || ''),
      price:    row[8]  !== '' ? parseFloat(row[8])  : null,
      source:   String(row[9]  || ''),
      notes:    String(row[10] || ''),
    });
  });

  // Sort by date ascending
  results.sort(function(a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  return results;
}

/**
 * Returns all distinct normalized item names from Purchase History.
 */
function getAllTrackedItems_() {
  var data = pantryData_();
  var seen = {};
  data.forEach(function(row) {
    var n = String(row[2] || '').trim();   // col 3 = Normalized
    if (n) seen[n] = true;
  });
  return Object.keys(seen);
}

// ─── EMA ALGORITHM ───────────────────────────────────────────

/**
 * Exponential Moving Average of an array of numbers.
 * alpha = 0.3 → recent purchases weighted 30%, history 70%.
 * Higher alpha = faster adaptation to new patterns.
 */
function calcEMA_(values, alpha) {
  if (!values || values.length === 0) return null;
  if (values.length === 1) return values[0];
  var ema = values[0];
  for (var i = 1; i < values.length; i++) {
    ema = alpha * values[i] + (1 - alpha) * ema;
  }
  return ema;
}

/**
 * Computes the depletion rate for an item.
 * Returns { avgDays, confidence, dataPoints }
 *   confidence: 'default' | 'learning' | 'building' | 'calibrated'
 */
function getDepletionRate_(normalizedName, usage) {
  var cfg   = pantryCfg_();
  var alpha = parseFloat(cfg['pantry_ema_alpha'] || '0.3') || 0.3;
  var rows  = getPurchaseRows_(normalizedName);
  // Buys a couple of days apart (two stores, a receipt and a check-off) are one restock.
  var restocks = pantryRestocks_(rows.map(function(r) { return r.date; }));
  var intervals = [];
  for (var i = 1; i < restocks.length; i++) intervals.push(pantryDays_(restocks[i - 1], restocks[i]));
  // ✓ Used it: last restock → the day it ran out is the best measure there is, so it counts as the newest gap.
  var u = pantryUsageFor_(usage, normalizedName), lastRestock = restocks[restocks.length - 1];
  if (u.used && lastRestock && u.used >= lastRestock) {
    var span = pantryDays_(lastRestock, u.used);
    if (span >= 1) intervals.push(span);
  }
  // Still have some (#265): it lasted at least this long, so the cycle is never shorter.
  var floor = Number(u.atLeast) || 0;
  if (!intervals.length) {
    return { avgDays: Math.max(pantryFirstGuess_(normalizedName), floor), confidence: rows.length ? 'learning' : 'default', dataPoints: rows.length };
  }
  return {
    avgDays:    Math.max(1, Math.round(calcEMA_(intervals, alpha)), floor),
    confidence: intervals.length >= 3 ? 'calibrated' : intervals.length === 2 ? 'building' : 'learning',
    dataPoints: rows.length,
  };
}

// ─── USED IT / STILL HAVE SOME ───────────────────────────────
// Kitchen › Pantry › Running out soon: ✓ Used it (it ran out today) and Still have some (the
// guess is early). Kept in the VERA State store as PANTRY_USAGE {item: {used, have}}; Purchase
// History stays a list of purchases.
var PANTRY_MERGE_DAYS_ = 2;
var PANTRY_AISLE_DAYS_ = { 'Produce': 5, 'Bakery': 5, 'Dairy & Eggs': 7, 'Meat & Fish': 7, 'Frozen': 21, 'Pantry': 30, 'Household': 30, 'Other': 30 };
function pantryDays_(a, b) { return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000); }
function pantryAddDays_(d, n) { return new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10); }
/** Purchase dates → the first day of each restock (buys within PANTRY_MERGE_DAYS_ of the last one merge). */
function pantryRestocks_(dates) {
  var out = [], prev = '';
  (dates || []).filter(function(d) { return /^\d{4}-\d{2}-\d{2}/.test(String(d)); }).map(function(d) { return String(d).slice(0, 10); }).sort()
    .forEach(function(d) { if (!prev || pantryDays_(prev, d) > PANTRY_MERGE_DAYS_) out.push(d); prev = d; });
  return out;
}
// Things that keep (#265): before two buys say otherwise, they're guessed to last this many days.
var PANTRY_KEEPS_LONG_ = [
  [/\b(flour|sugar|baking (soda|powder)|cornstarch|yeast)\b/i, 90],
  [/\bchocolate/i, 90],
  [/\b(canned|cans?|tinned|beans|chickpeas|tomato (paste|sauce)|diced tomatoes|crushed tomatoes)\b/i, 90],
  [/\b(spices?|cumin|paprika|cinnamon|oregano|turmeric|pepper(corns)?|salt|honey|vinegar)\b/i, 180],
];
/** Pure: days a keep-long item is first guessed to last, or 0. */
function pantryKeepsLong_(norm) { var k = PANTRY_KEEPS_LONG_.filter(function(x) { return x[0].test(String(norm || '')); })[0]; return k ? k[1] : 0; }
/** With one purchase: a keep-long guess, the item's own default, else its aisle's usual cycle. */
function pantryFirstGuess_(norm) { return pantryKeepsLong_(norm) || PANTRY_DEFAULTS[norm] || PANTRY_AISLE_DAYS_[pantryAisle_(norm)] || 30; }

// ─── PACK SIZES (#265) ───────────────────────────────────────
// Kitchen › Pantry › an item: "We usually buy" (20 lb bag), how long that lasts, and a size for
// this purchase only. Kept in the VERA State store as PANTRY_SIZES {item: {size, lasts, thisTime:{size, date}}}.
var PANTRY_UNITS_ = { lb: ['g', 453.6], lbs: ['g', 453.6], pound: ['g', 453.6], pounds: ['g', 453.6], kg: ['g', 1000], g: ['g', 1], gram: ['g', 1], grams: ['g', 1],
  oz: ['g', 28.35], l: ['ml', 1000], liter: ['ml', 1000], litre: ['ml', 1000], liters: ['ml', 1000], ml: ['ml', 1], gal: ['ml', 3785], gallon: ['ml', 3785],
  ct: ['n', 1], count: ['n', 1], pack: ['n', 1], pk: ['n', 1], eggs: ['n', 1], rolls: ['n', 1], pods: ['n', 1], dozen: ['n', 12] };
/** Pure: "20 lb bag" → {qty:9072, unit:'g'}; "18" → {qty:18, unit:'n'}; "a dozen" → {qty:12, unit:'n'}; else null. */
function pantrySizeParse_(text) {
  var s = String(text == null ? '' : text).toLowerCase().replace(/,/g, '.');
  if (/\b(a|one)\s+dozen\b/.test(s)) return { qty: 12, unit: 'n' };
  var m = s.match(/(\d+(?:\.\d+)?)\s*-?\s*(lbs?|pounds?|kg|grams?|g|oz|liters?|litres?|litre|liter|l|ml|gal(?:lon)?|ct|count|pack|pk|eggs|rolls|pods|dozen)?\b/);
  if (!m) return null;
  var n = parseFloat(m[1]), u = m[2] ? PANTRY_UNITS_[m[2] === 'gallon' ? 'gal' : m[2]] : ['n', 1];
  if (!u || !(n > 0)) return null;
  return { qty: n * u[1], unit: u[0] };
}
function pantrySizes_() {
  try { var o = JSON.parse(veraStoreGet_('PANTRY_SIZES') || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; }
  catch (e) { return {}; }
}
/**
 * Pure: how long the last purchase should last, from the sizes set for the item. → days or 0 (none set).
 * s: {size, lasts, thisTime:{size,date}}; last: the last purchase {date, item, qty, unit}.
 * lasts is for the usual size; a different size this time (set by hand, or on the receipt line) scales it.
 */
function pantrySizedDays_(s, last) {
  var lasts = Number(s && s.lasts) || 0;
  if (!lasts) return 0;
  var usual = pantrySizeParse_(s.size), lastD = String(last && last.date || '').slice(0, 10), now = null;
  if (s.thisTime && s.thisTime.size && (!lastD || String(s.thisTime.date || '') >= lastD)) now = pantrySizeParse_(s.thisTime.size);
  if (!now && last) now = pantrySizeParse_(last.qty != null && !isNaN(last.qty) && last.unit ? last.qty + ' ' + last.unit : last.item);
  var scale = usual && now && usual.unit === now.unit && usual.qty > 0 ? now.qty / usual.qty : 1;
  if (!(scale > 0.05 && scale < 20)) scale = 1;
  return Math.max(1, Math.round(lasts * scale));
}
function pantryUsage_() {
  try { var o = JSON.parse(veraStoreGet_('PANTRY_USAGE') || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; }
  catch (e) { return {}; }
}
function pantryUsageFor_(usage, norm) { var u = (usage || {})[norm]; return u && typeof u === 'object' ? u : {}; }
/** Days Still have some hides an item: a third of its cycle, at least 2. */
function pantryHaveDays_(avgDays) { return Math.max(2, Math.round((avgDays || 0) / 3)); }
/**
 * When an item runs out, from its last purchase, its rate and what was tapped:
 * { last, rate, estimatedNext, daysUntil, out, stale }. Used since the last purchase means out
 * now; Still have some pushes the date out; out longer than max(7, its cycle) is stale (not
 * bought lately), which keeps it off Running out soon and off the list.
 */
function pantryPredict_(norm, usage, today, sizes) {
  var last = getLastPurchase_(norm);
  var rate = getDepletionRate_(norm, usage);
  // A size you set (#265): how long that size lasts is the cycle, scaled for this purchase's size.
  var sized = pantrySizedDays_((sizes || pantrySizes_())[norm], last);
  if (sized) rate = { avgDays: sized, confidence: 'set', dataPoints: rate.dataPoints };
  if (!last || !last.date) return { last: last, rate: rate, estimatedNext: '', daysUntil: null, out: false, stale: false };
  var u = pantryUsageFor_(usage, norm), lastD = String(last.date).slice(0, 10);
  var out = !!(u.used && u.used >= lastD);
  var next = out ? u.used : pantryAddDays_(lastD, rate.avgDays);
  if (!out && u.have && u.have >= lastD) {
    var pushed = pantryAddDays_(u.have, pantryHaveDays_(rate.avgDays));
    if (pushed > next) next = pushed;
  }
  var daysUntil = pantryDays_(today, next);
  return { last: last, rate: rate, estimatedNext: next, daysUntil: out ? Math.min(0, daysUntil) : daysUntil, out: out,
    stale: daysUntil < -Math.max(7, rate.avgDays) };
}
function pantryToday_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }

/** GET pantry_used — name, kind (used | have): ✓ Used it or Still have some on Running out soon. */
function webPantryUsed_(e) {
  var p = (e && e.parameter) || {}, name = normalizeItemName_(p.name || ''), kind = String(p.kind || 'used');
  if (!name) throw new Error('name required');
  if (kind !== 'used' && kind !== 'have') throw new Error('kind must be used or have');
  var usage = pantryUsage_(), today = pantryToday_(), u = pantryUsageFor_(usage, name);
  if (kind === 'used') { u.used = today; delete u.have; }
  else {
    u.have = today;
    // It's lasted this long at least (#265): the cycle learns, not just this guess.
    try { var lp = getLastPurchase_(name); if (lp && lp.date) u.atLeast = Math.max(Number(u.atLeast) || 0, pantryDays_(String(lp.date).slice(0, 10), today) + 1); } catch (x) {}
  }
  pantryForget_();
  usage[name] = u;
  if (!veraStoreSet_('PANTRY_USAGE', JSON.stringify(usage))) throw new Error('That didn’t save.');
  var res = { ok: true, name: name, kind: kind, date: today };
  try { var pr = pantryPredict_(name, usage, today); res.daysUntil = pr.daysUntil; res.estimatedNext = pr.estimatedNext; res.avgDays = pr.rate.avgDays; } catch (x) {}
  // A staple that ran out goes on the list now, not tonight.
  if (kind === 'used' && pantryStaples_(getConfigValues()).indexOf(name) !== -1) {
    try { var a = webPantryAdd_({ parameter: { name: name, store: getPreferredStore_(name) } }); res.onList = a.store; }
    catch (x) { Logger.log('webPantryUsed_: could not add ' + name + ' — ' + x.message); }
  }
  return res;
}

/**
 * Returns the most recent purchase row for an item, or null.
 */
function getLastPurchase_(normalizedName) {
  var rows = getPurchaseRows_(normalizedName);
  if (!rows.length) return null;
  return rows[rows.length - 1];
}

/**
 * Returns the store most frequently used for this item.
 * Falls back to the first Google Doc tab name.
 */
function getPreferredStore_(normalizedName) {
  // Where you've been buying it lately (Learning.js), then the most-bought store.
  if (typeof rlStoreFor_ === 'function') { var learned = rlStoreFor_(normalizedName); if (learned) return learned; }
  var rows = getPurchaseRows_(normalizedName);
  if (!rows.length) {
    // Fall back to first tab in the shopping Google Doc
    try {
      var list = getShoppingList_();
      return list.length ? list[0].storeName : '';
    } catch (e) { return ''; }
  }
  var counts = {};
  rows.forEach(function(r) {
    if (r.store) counts[r.store] = (counts[r.store] || 0) + 1;
  });
  var best = '', bestCount = 0;
  Object.keys(counts).forEach(function(s) {
    if (counts[s] > bestCount) { bestCount = counts[s]; best = s; }
  });
  return best;
}

// ─── ITEMS DUE ────────────────────────────────────────────────

/**
 * Returns items predicted to run out within `daysAhead` days.
 * Each entry: { normalized, lastDate, estimatedEmpty, daysUntil, store, confidence, dataPoints }
 * Sorted by daysUntil ascending (most urgent first).
 */
function getItemsDue_(daysAhead) {
  var horizon = parseInt(daysAhead, 10) || 7;
  var today   = pantryToday_(), usage = pantryUsage_();
  var results = [];
  getAllTrackedItems_().forEach(function(norm) {
    try {
      var pr = pantryPredict_(norm, usage, today);
      if (!pr.estimatedNext || pr.stale || pr.daysUntil > horizon) return;
      results.push({
        normalized:     norm,
        lastDate:       pr.last.date,
        estimatedEmpty: pr.estimatedNext,
        daysUntil:      pr.daysUntil,
        out:            pr.out,
        store:          getPreferredStore_(norm),
        confidence:     pr.rate.confidence,
        dataPoints:     pr.rate.dataPoints,
        avgDays:        pr.rate.avgDays,
      });
    } catch (e) { Logger.log('getItemsDue_ item error [' + norm + ']: ' + e.message); }
  });
  results.sort(function(a, b) { return a.daysUntil - b.daysUntil; });
  return results;
}

// ─── LOGGING ─────────────────────────────────────────────────

/**
 * Core write function — appends purchase rows to Purchase_History sheet.
 * items: [{ item, normalized, category, qty, unit, store, price }]
 * source: 'checkout' | 'receipt' | 'manual'
 */
function logPurchaseItems_(items, source, onDate) {
  if (!items || !items.length) return { ok: false, count: 0, error: 'No items provided' };
  var sh     = getPurchaseHistorySheet_();
  var tz     = Session.getScriptTimeZone();
  // onDate: the day of the purchase when it isn't today (a receipt from yesterday, #229).
  var today  = /^\d{4}-\d{2}-\d{2}$/.test(String(onDate || '')) ? String(onDate) : Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');

  // Pre-read existing IDs to handle same-day duplicates
  var existingIds = {};
  if (sh.getLastRow() >= 2) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().forEach(function(r) {
      var id = String(r[0] || '').trim();
      if (id) existingIds[id] = true;
    });
  }

  var rows = [];
  items.forEach(function(item) {
    var rawItem  = String(item.item      || '').trim();
    var norm     = String(item.normalized || normalizeItemName_(rawItem)).trim();
    var baseId   = 'PH-' + today + '-' + norm.replace(/[^a-z0-9]/gi, '_').substring(0, 30);
    var id       = baseId;
    var suffix   = 2;
    while (existingIds[id]) { id = baseId + '-' + suffix; suffix++; }
    existingIds[id] = true;

    rows.push([
      id,
      rawItem,
      norm,
      String(item.category || 'Other').trim(),
      today,
      item.qty   != null ? item.qty   : '',
      String(item.unit  || '').trim(),
      String(item.store || '').trim(),
      item.price != null ? item.price : '',
      source || 'manual',
      String(item.notes || '').trim(),
    ]);
  });

  if (rows.length) {
    sh.getRange(sh.getLastRow() + 1, 1, rows.length, PURCHASE_HISTORY_HEADERS.length).setValues(rows);
    if (typeof pantryForget_ === 'function') pantryForget_();   // #265: Pantry shows the new buys
  }
  Logger.log('logPurchaseItems_: logged ' + rows.length + ' item(s) from source=' + source);
  return { ok: true, count: rows.length };
}

// ─── AISLES ──────────────────────────────────────────────────
// The server's copy of the Shopping tab's aisles (shopAisle_ in the dashboards' ShopList
// block). New check-off and receipt rows carry it in Purchase History's Category, which
// is how Meal Plan's on hand tells food from household things.
var PANTRY_AISLES_ = [
  ['Frozen', /\b(frozen|ice cream|popsicles?)\b/i],
  ['Produce', /\b(bananas?|spinach|lemons?|limes?|lettuce|apples?|onions?|potato(es)?|cabbage|tomato(es)?|garlic|berr(y|ies)|blueberr(y|ies)|strawberr(y|ies)|avocados?|carrots?|cucumbers?|peppers?|broccoli|grapes?|oranges?|herbs?|cilantro|parsley|mint|kale|mushrooms?|celery|zucchini|ginger)\b/i],
  ['Meat & Fish', /\b(chicken|beef|pork|lamb|salmon|fish|shrimp|turkey|steaks?|sausages?|bacon|ground meat)\b/i],
  ['Dairy & Eggs', /\b(milk|eggs?|yogh?urt|feta|cheese|butter|cream|labneh|halloumi)\b/i],
  ['Bakery', /\b(bread|buns?|bagels?|tortillas?|pitas?|croissants?|rolls?)\b/i],
  ['Pantry', /\b(rice|oil|pasta|flour|sugar|beans?|sauce|cereal|coffee|tea|spices?|salt|lentils?|oats|honey|nuts?|snacks?|chips|crackers|vinegar|stock|broth|tuna)\b/i],
  ['Household', /\b(towels?|soap|detergent|pods?|bags?|batter(y|ies)|paper|candles?|foil|wrap|sponges?|toilet|tissues?|shampoo|conditioner|toothpaste|cleaner|bleach|wipes)\b/i]];
function pantryAisle_(name) {
  var t = String(name || '');
  for (var i = 0; i < PANTRY_AISLES_.length; i++) if (PANTRY_AISLES_[i][1].test(t)) return PANTRY_AISLES_[i][0];
  return 'Other';
}

// ─── RECEIPTS ("Done shopping") ──────────────────────────────

var RECEIPT_MAX_B64_ = 8000000;   // ~6 MB of image; the dashboards resize to 1600px first
var RECEIPT_MIMES_   = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

/**
 * Reads a receipt photo with Claude and returns its items, each tied to the line on the
 * store's list it is (or ''), so "KS ORG BANANAS 3LB" lands on "Bananas".
 * listNames: the store's list as shown (VERA's markers stripped).
 * @returns {Array<{name, qty, price, food, kind, match}>}
 */
function readReceipt_(imageB64, mime, listNames) {
  var b64 = String(imageB64 || '');
  if (!b64) throw new Error('No photo came through.');
  if (b64.length > RECEIPT_MAX_B64_) throw new Error('That photo is too large — try again closer to the receipt.');
  if (RECEIPT_MIMES_.indexOf(mime) === -1) throw new Error('That file isn’t a photo.');
  var names = (listNames || []).slice(0, 80);
  var prompt =
    'This is a grocery or store receipt. List every purchased item on it.\n' +
    'Return ONLY a JSON array (no markdown fences), one object per item:\n' +
    '{"name": plain lowercase item name without brand codes or sizes, "qty": number or null, ' +
    '"price": the line total as a number or null, "food": true if it is food or drink, else false, ' +
    '"kind": "grocery" for food and drink, "supply" for household things that get used up (paper towels, detergent, trash bags, soap), "home" for things you keep (decorations, holiday and seasonal items, furniture, gadgets, tools, toys, gifts, clothes), ' +
    '"match": the exact text of the matching entry from MY LIST below, or "" if none matches}.\n' +
    'Skip totals, tax, discounts, bag fees and payment lines.\n' +
    'MY LIST: ' + JSON.stringify(names);
  // #260 phase 2 (PhotoRead.js): OCR, then AI; without AI the OCR text is read by rules.
  var r = prRead_('receipt_read', {
    files: [{ b64: b64, mime: mime }],
    ai: function() {
      return veraAiFetch_('receipt_read', {
        method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        headers: { 'x-api-key': getApiKey(), 'anthropic-version': '2023-06-01' },
        payload: JSON.stringify({ model: CLAUDE_MODEL, max_tokens: 2048, messages: [{ role: 'user', content: [
          { type: 'image', source: { type: 'base64', media_type: mime, data: b64 } },
          { type: 'text', text: prompt }] }] }),
      });
    },
    read: function(ocr, rules) { var x = prReceipt_(ocr, rules, { list: names }); return x.obj.items.length ? { obj: x.obj.items, unsure: x.unsure, learned: x.learned, used: x.used } : null; },
    learn: function(ocr, text, rules) { return prLearnReceipt_(ocr, prAiJson_(text), rules); }
  });
  if (!r.ok) throw new Error(r.code === 503 ? r.error : 'Couldn’t read the receipt right now (HTTP ' + r.code + ').');
  var lines = receiptClean_(r.source === 'ai' ? r.text : JSON.stringify(r.obj), names);
  if (r.source !== 'ai') lines.forEach(function(l, i) { l.rk = r.obj[i] && r.obj[i].rk || ''; l.source = r.source; });
  // What you taught VERA on earlier receipts (Learning.js): the group, and a season per line.
  lines = typeof rlScanLines_ === 'function' ? rlScanLines_(lines) : lines;
  lines.source = r.source;
  return lines;
}

/**
 * Turns what the model wrote into clean receipt lines. Anything that isn't a named item is
 * dropped; a match must be one of the list's own entries (or it is ''), so a made-up match
 * can never tick something that isn't on the list.
 */
function receiptClean_(text, listNames) {
  var raw = String(text || '').replace(/^```[a-z]*\s*/i, '').replace(/\s*```\s*$/, '').trim();
  var arr;
  try { arr = JSON.parse(raw); } catch (e) {
    var m = raw.match(/\[[\s\S]*\]/);
    try { arr = m ? JSON.parse(m[0]) : []; } catch (e2) { arr = []; }
  }
  if (!Array.isArray(arr)) return [];
  var allowed = {};
  (listNames || []).forEach(function(n) { allowed[String(n).toLowerCase()] = String(n); });
  var num = function(v) { if (v === null || v === undefined || v === '') return null; var n = Number(String(v).replace(/[^0-9.\-]/g, '')); return isFinite(n) && String(v).match(/\d/) ? n : null; };
  return arr.filter(function(x) { return x && String(x.name || '').trim(); }).slice(0, 100).map(function(x) {
    var match = allowed[String(x.match || '').trim().toLowerCase()] || '';
    var food = x.food !== false;
    // grocery | supply | home (HomePurchases.js): food → grocery, other non-food → supply unless the reader said home.
    var kind = String(x.kind || '').trim().toLowerCase();
    if (['grocery', 'supply', 'home'].indexOf(kind) === -1 || (kind === 'grocery' && !food)) kind = food ? 'grocery' : 'supply';
    return { name: String(x.name).trim().slice(0, 80), qty: num(x.qty), price: num(x.price), food: food, kind: kind, match: match };
  });
}

/**
 * Saves the receipt lines Ahmed picked. A line whose item was checked off today at this
 * store (a 'checkout' row with no price yet) fills in that row's price and quantity: it is
 * the same purchase. Anything else is a new row with source 'receipt'.
 * items: [{ name, qty, price }]. Returns { ok, filled, added }.
 */
function receiptLog_(storeName, items, onDate) {
  var store = String(storeName || '').trim();
  var clean = (items || []).map(function(x) {
    var name = String((x && x.name) || '').replace(/^🤖\s*/, '').replace(/\s*\(est\..*?\)$/, '').trim();
    var price = x && x.price !== null && x.price !== undefined && x.price !== '' && isFinite(Number(x.price)) ? Number(x.price) : null;
    var qty   = x && x.qty   !== null && x.qty   !== undefined && x.qty   !== '' && isFinite(Number(x.qty))   ? Number(x.qty)   : null;
    return { name: name, norm: normalizeItemName_(name), price: price, qty: qty, food: !(x && x.food === false), home: !!(x && String(x.kind || '').toLowerCase() === 'home') };
  }).filter(function(x) { return x.norm && !x.home; });   // home things (decor, furniture) never go in the pantry
  if (!clean.length) return { ok: false, error: 'No items picked.' };
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) throw new Error('Purchase History is busy — try again.');
  try {
    var sh = getPurchaseHistorySheet_(), last = sh.getLastRow();
    var tz = Session.getScriptTimeZone();
    // The receipt's own day when given (#229): a check-off that day is the same purchase.
    var today = /^\d{4}-\d{2}-\d{2}$/.test(String(onDate || '')) ? String(onDate) : Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
    var rows = last >= 2 ? sh.getRange(2, 1, last - 1, PURCHASE_HISTORY_HEADERS.length).getValues() : [];
    var used = {}, filled = 0, fresh = [];
    clean.forEach(function(x) {
      for (var i = rows.length - 1; i >= 0; i--) {
        var c = rows[i];
        if (used[i]) continue;
        var day = c[4] instanceof Date ? Utilities.formatDate(c[4], tz, 'yyyy-MM-dd') : String(c[4] || '').slice(0, 10);
        if (day === today && String(c[2] || '').trim() === x.norm && String(c[7] || '').trim() === store
            && String(c[9] || '').trim() === 'checkout' && (c[8] === '' || c[8] === null)) {
          used[i] = true;
          if (x.price !== null) sh.getRange(i + 2, 9).setValue(x.price);
          if (x.qty !== null) sh.getRange(i + 2, 6).setValue(x.qty);
          filled++;
          return;
        }
      }
      fresh.push({ item: x.name, normalized: x.norm, category: x.food ? pantryAisle_(x.name) : 'Household', qty: x.qty, unit: '', store: store, price: x.price });
    });
    if (fresh.length) logPurchaseItems_(fresh, 'receipt', today);
    return { ok: true, filled: filled, added: fresh.length };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Logs a batch of checked-off items from the shopping list (the log_purchase_run route).
 * The dashboards no longer call it: a check-off now logs itself (shopCheckLog_).
 * itemTexts: array of raw text strings (item names from the Google Doc).
 * storeTabId: the Google Doc tab ID for the store.
 */
function logPurchaseRun_(storeTabId, itemTexts) {
  if (!itemTexts || !itemTexts.length) return { ok: false, count: 0, error: 'No items' };

  // Resolve store name from tab ID
  var storeName = storeTabId;
  try {
    var list = getShoppingList_();
    var match = list.filter(function(s) { return s.tabId === storeTabId; });
    if (match.length) storeName = match[0].storeName;
  } catch (e) {}

  var items = itemTexts.map(function(text) {
    var raw  = String(text || '').replace(/^🤖\s*/, '').replace(/\s*\(est\..*?\)$/, '').trim();
    var norm = normalizeItemName_(raw);
    return { item: raw, normalized: norm, category: 'Other', qty: null, unit: '', store: storeName, price: null };
  });

  return logPurchaseItems_(items, 'checkout');
}

/**
 * A check-off is a purchase. Ticking an item on the shopping list logs it to Purchase
 * History with today's date; unticking it the same day takes that row back out, so a
 * mis-tap leaves nothing behind. Unticking on a later day leaves the history alone:
 * the item simply goes back on the list.
 * storeName: the store tab's title. rawText: the line as the Doc has it.
 * @returns {{ logged?: boolean, unlogged?: boolean }}
 */
function shopCheckLog_(storeName, rawText, done) {
  var raw  = String(rawText || '').replace(/^🤖\s*/, '').replace(/\s*\(est\..*?\)$/, '').trim();
  var norm = normalizeItemName_(raw);
  if (!norm) return done ? { logged: false } : { unlogged: false };
  var store = String(storeName || '').trim();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) throw new Error('Purchase History is busy — try again.');
  try {
    if (done) {
      var r = logPurchaseItems_([{ item: raw, normalized: norm, category: pantryAisle_(raw), store: store }], 'checkout');
      return { logged: !!r.ok };
    }
    var sh = getPurchaseHistorySheet_(), last = sh.getLastRow();
    if (last < 2) return { unlogged: false };
    var tz    = Session.getScriptTimeZone();
    var today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
    var rows  = sh.getRange(2, 1, last - 1, PURCHASE_HISTORY_HEADERS.length).getValues();
    for (var i = rows.length - 1; i >= 0; i--) {
      var c = rows[i];
      var day = c[4] instanceof Date ? Utilities.formatDate(c[4], tz, 'yyyy-MM-dd') : String(c[4] || '').slice(0, 10);
      if (day === today && String(c[2] || '').trim() === norm && String(c[7] || '').trim() === store && String(c[9] || '').trim() === 'checkout') {
        sh.deleteRow(i + 2);
        return { unlogged: true };
      }
    }
    return { unlogged: false };
  } finally {
    lock.releaseLock();
  }
}

// ─── AUTO-RESTOCK ─────────────────────────────────────────────

/**
 * Nightly: finds items due within pantry_restock_days_ahead days,
 * checks if they're already in the shopping list, and auto-adds
 * missing ones with a 🤖 prefix to the correct store tab.
 */
function autoRestockItems_() {
  var cfg = getConfigValues();
  if ((cfg['pantry_enabled'] || 'false') !== 'true') {
    Logger.log('autoRestockItems_: disabled (pantry_enabled != true)'); return;
  }
  var daysAhead = parseInt(cfg['pantry_restock_days_ahead'] || '7', 10) || 7;
  // Only staples (Kitchen › Pantry ☆) go on the list by themselves; the rest are suggestions
  // the Pantry screen offers with one tap.
  var staples   = pantryStaples_(cfg);
  var due       = getItemsDue_(daysAhead).filter(function(i) { return staples.indexOf(i.normalized) !== -1; });
  if (!due.length) { Logger.log('autoRestockItems_: no staples due in ' + daysAhead + ' days'); return; }

  // Fetch current shopping list to avoid duplicates
  var currentList = {};
  try {
    var shopData = getShoppingList_();
    shopData.forEach(function(store) {
      var key = store.storeName.toLowerCase();
      currentList[key] = store.items.map(function(i) {
        return i.text.toLowerCase().replace(/^🤖\s*/, '').replace(/\s*\(est\..*?\)$/, '').trim();
      });
      currentList['_tabId_' + key] = store.tabId;
    });
  } catch (e) { Logger.log('autoRestockItems_: could not read shopping list — ' + e.message); return; }

  var tz      = Session.getScriptTimeZone();
  var added   = [];
  var skipped = [];

  due.forEach(function(item) {
    try {
      var storeKey = (item.store || '').toLowerCase();
      var items    = currentList[storeKey] || Object.values(currentList).find(function(v) { return Array.isArray(v); }) || [];
      var tabId    = currentList['_tabId_' + storeKey] || '';

      // If no tab found, pick the first store tab
      if (!tabId) {
        var keys = Object.keys(currentList).filter(function(k) { return !k.startsWith('_'); });
        if (keys.length) tabId = currentList['_tabId_' + keys[0]];
      }
      if (!tabId) { skipped.push(item.normalized + ' (no store tab)'); return; }

      // Check if already in list (case-insensitive, strip 🤖 prefix)
      var alreadyIn = items.some(function(t) {
        return t.replace(/^🤖\s*/, '').replace(/\s*\(est\..*?\)$/, '').trim() === item.normalized;
      });
      if (alreadyIn) { skipped.push(item.normalized + ' (already in list)'); return; }

      // Format estimated date
      var estDate = '';
      try {
        var d = new Date(item.estimatedEmpty + 'T00:00:00');
        estDate = Utilities.formatDate(d, tz, 'MMM d');
      } catch (de) { estDate = item.estimatedEmpty; }

      var label = '\uD83E\uDD16 ' + item.normalized + ' (est. ~' + estDate + ')'; // 🤖
      addShoppingItem_(tabId, label);
      added.push(item.normalized + ' \u2192 ' + (item.store || tabId));
    } catch (e) { Logger.log('autoRestockItems_ item error [' + item.normalized + ']: ' + e.message); }
  });

  Logger.log('autoRestockItems_: added=[' + added.join(', ') + '] skipped=[' + skipped.join(', ') + ']');
}

// ─── PANTRY SCREEN ───────────────────────────────────────────
// Kitchen › Pantry: every tracked item with its aisle, whether it's a staple, and whether
// it's already on a shopping list; one tap adds it to the store you usually buy it at.

/** Pure: the staples from Config pantry_staples (comma-separated), as normalized names. */
function pantryStaples_(cfg) {
  return String((cfg && cfg['pantry_staples']) || '').split(',').map(function(s) { return s.trim().toLowerCase(); }).filter(Boolean);
}

/** Pure: a list line as a pantry name ('🤖 milk (est. ~Oct 30)' → 'milk'). */
function pantryLineName_(text) {
  return normalizeItemName_(String(text || '').replace(/^\uD83E\uDD16\s*/, '').replace(/\s*\(est\..*?\)\s*$/, ''));
}

/** Pure: per pantry name, the store list it's already on (not checked off). */
function pantryOnLists_(lists) {
  var on = {};
  (lists || []).forEach(function(st) {
    (st.items || []).forEach(function(i) { if (i.done) return; var n = pantryLineName_(i.text); if (n && !on[n]) on[n] = st.storeName; });
  });
  return on;
}

/** GET pantry — {ok, items:[stats + aisle, staple, onList, daysUntil, store], stores:[names], daysAhead}. */
/**
 * Pure (#265): where an item sits. out: you said it ran out; stale: not bought in a long time;
 * unsure: VERA's guess has passed and you haven't said (asked, never shown as out); low: due
 * within daysAhead; stocked: everything else. left: how much is likely left, 0–1.
 */
function pantryState_(it, daysAhead) {
  var d = it.daysUntil;
  var state = it.out ? 'out' : it.stale ? 'stale' : d == null ? 'stocked' : d < 0 ? 'unsure' : d <= daysAhead ? 'low' : 'stocked';
  var left = it.out ? 0 : d == null || !(it.avgDays > 0) ? null : Math.max(0, Math.min(1, Math.round(d / it.avgDays * 100) / 100));
  return { state: state, left: left };
}

/** The page's items, kept 5 minutes (any change clears it: pantryForget_). */
function pantryItems_(today, daysAhead, fresh) {
  var cache = null;
  try { cache = CacheService.getScriptCache(); } catch (e) {}
  if (cache && !fresh) {
    try { var hit = cache.get(PANTRY_CACHE_KEY_); if (hit) { var o = JSON.parse(hit); if (o.today === today && o.daysAhead === daysAhead) return o; } } catch (e) {}
  }
  var cfg = pantryCfg_(), staples = pantryStaples_(cfg);
  var items = getPurchaseStats_().map(function(it) {
    // Not bought lately (out longer than its cycle): off the running-out sections, in its own fold.
    var d = it.estimatedNext && !it.stale ? Math.round((new Date(it.estimatedNext + 'T00:00:00') - new Date(today + 'T00:00:00')) / 86400000) : null;
    var x = Object.assign({}, it, { aisle: pantryAisle_(it.normalized), staple: staples.indexOf(it.normalized) !== -1,
      daysUntil: d, store: d != null && d <= daysAhead ? (it.lastStore || '') : '' });
    return Object.assign(x, pantryState_(x, daysAhead));
  });
  var out = { today: today, daysAhead: daysAhead, items: items, cachedAt: new Date().toISOString() };
  if (cache) { try { var j = JSON.stringify(out); if (j.length < 95000) cache.put(PANTRY_CACHE_KEY_, j, PANTRY_CACHE_SECS_); } catch (e) {} }
  return out;
}

/**
 * GET pantry — lists=0 leaves out the shopping lists (the page shows at once and asks
 * pantry_lists after); fresh=1 skips the 5-minute cache.
 */
function webPantry_(e) {
  var p = (e && e.parameter) || {};
  var cfg = pantryCfg_(), daysAhead = parseInt(cfg['pantry_restock_days_ahead'] || '7', 10) || 7, today = pantryToday_();
  var base = pantryItems_(today, daysAhead, String(p.fresh) === '1');
  var res = { ok: true, items: base.items, daysAhead: daysAhead, cachedAt: base.cachedAt, stores: [] };
  if (String(p.lists) !== '0') {
    var l = webPantryLists_();
    res.stores = l.stores; if (l.listError) res.listError = l.listError;
    res.items = res.items.map(function(i) { return Object.assign({}, i, { onList: l.onList[i.normalized] || '' }); });
  }
  // This week's food on hand, so it can be marked used from the Pantry tab too.
  try {
    res.onHand = ohWeek_(getCurrentWeekStart_()).filter(function(x) { return x.status === 'on hand'; })
      .map(function(x) { return { id: x.id, item: x.item, useSoon: !!x.useSoon, added: x.added || '' }; });
  } catch (err) { res.onHandError = err.message; }
  return res;
}

/** GET pantry_lists — which items are on a shopping list, and the lists' stores (the Doc read, on its own). */
function webPantryLists_() {
  var lists = [], listErr = '';
  try { lists = getShoppingList_(); } catch (e) { listErr = e.message; }
  var res = { ok: true, onList: pantryOnLists_(lists), stores: lists.map(function(s) { return s.storeName; }) };
  if (listErr) res.listError = listErr;
  return res;
}

/**
 * GET pantry_size — name, size (what you usually buy), lasts (days that size lasts; blank: let VERA
 * learn), thisTime (a different size for this purchase only; blank clears it). Any left out stay.
 * → {ok, name, size, lasts, thisTime, estimatedNext, daysUntil, avgDays, state}
 */
function webPantrySize_(e) {
  var p = (e && e.parameter) || {}, name = normalizeItemName_(p.name || '');
  if (!name) throw new Error('name required');
  var sizes = pantrySizes_(), s = sizes[name] || {}, today = pantryToday_();
  if (p.size !== undefined) s.size = String(p.size).trim().slice(0, 40);
  if (p.lasts !== undefined) { var n = parseInt(p.lasts, 10); s.lasts = n >= 1 && n <= 730 ? n : 0; }
  if (p.thisTime !== undefined) s.thisTime = String(p.thisTime).trim() ? { size: String(p.thisTime).trim().slice(0, 40), date: today } : null;
  if (!s.size && !s.lasts && !s.thisTime) delete sizes[name]; else sizes[name] = s;
  if (!veraStoreSet_('PANTRY_SIZES', JSON.stringify(sizes))) throw new Error('That didn’t save.');
  pantryForget_();
  var res = { ok: true, name: name, size: s.size || '', lasts: s.lasts || 0, thisTime: s.thisTime ? s.thisTime.size : '' };
  try {
    var daysAhead = parseInt(pantryCfg_()['pantry_restock_days_ahead'] || '7', 10) || 7;
    var pr = pantryPredict_(name, pantryUsage_(), today, sizes);
    res.estimatedNext = pr.estimatedNext; res.daysUntil = pr.stale ? null : pr.daysUntil; res.avgDays = pr.rate.avgDays;
    Object.assign(res, pantryState_({ out: pr.out, stale: pr.stale, daysUntil: res.daysUntil, avgDays: pr.rate.avgDays }, daysAhead));
  } catch (x) {}
  return res;
}

/** GET pantry_staple — name, on (true/false): marks or unmarks a staple in Config pantry_staples. */
function webPantryStaple_(e) {
  var p = (e && e.parameter) || {}, name = normalizeItemName_(p.name || '');
  if (!name) throw new Error('name required');
  var on = String(p.on) !== 'false', list = pantryStaples_(getConfigValues()).filter(function(n) { return n !== name; });
  if (on) list.push(name);
  list.sort();
  setConfigRow_('pantry_staples', list.join(', '), 'Pantry items VERA puts on the list by itself (Kitchen › Pantry ☆)');
  pantryForget_();
  return { ok: true, name: name, staple: on, staples: list };
}

/** GET pantry_add — name, store (optional: else the first list): adds it unless it's already on a list. */
function webPantryAdd_(e) {
  var p = (e && e.parameter) || {}, name = normalizeItemName_(p.name || '');
  if (!name) throw new Error('name required');
  var lists = getShoppingList_();
  if (!lists.length) throw new Error('No shopping lists found');
  pantryForget_();
  var already = pantryOnLists_(lists)[name];
  if (already) return { ok: true, name: name, store: already, already: true };
  var want = String(p.store || '').trim().toLowerCase();
  var st = lists.filter(function(s) { return String(s.storeName).trim().toLowerCase() === want; })[0] || lists[0];
  addShoppingItem_(st.tabId, name);
  return { ok: true, name: name, store: st.storeName, already: false };
}

// ─── TRIP-AWARE FLAGS ─────────────────────────────────────────

/**
 * Generates nightly flags when items run out during an upcoming trip window.
 * Checks the ITINERARY sheet for trip date ranges.
 */
function generatePantryFlags_() {
  var cfg = getConfigValues();
  if ((cfg['pantry_enabled'] || 'false') !== 'true') return;

  // Items due in the next 14 days
  var due = getItemsDue_(14);
  if (!due.length) return;

  // Read trip date ranges from ITINERARY sheet
  var trips = [];
  try {
    var sh = getSpreadsheet().getSheetByName(TABS.ITINERARY);
    if (sh && sh.getLastRow() >= 2) {
      var rows = sh.getRange(2, 1, sh.getLastRow() - 1, ITINERARY_HEADERS.length).getValues();
      var tripMap = {};
      rows.forEach(function(row) {
        var tk  = String(row[1] || '').trim(); // Trip Key
        var ds  = String(row[4] || '').trim(); // Date
        if (!tk || !/^\d{4}-\d{2}-\d{2}$/.test(ds)) return;
        if (!tripMap[tk]) tripMap[tk] = { key: tk, dates: [] };
        tripMap[tk].dates.push(ds);
      });
      Object.keys(tripMap).forEach(function(tk) {
        var dates = tripMap[tk].dates.sort();
        var start = new Date(dates[0] + 'T00:00:00');
        var end   = new Date(dates[dates.length - 1] + 'T00:00:00');
        var now   = new Date(); now.setHours(0,0,0,0);
        var daysToStart = Math.round((start - now) / 86400000);
        if (daysToStart >= 0 && daysToStart <= 30) {
          trips.push({ key: tk, label: tk.split('|')[1] || tk, start: dates[0], end: dates[dates.length - 1], daysToStart: daysToStart });
        }
      });
    }
  } catch (e) { Logger.log('generatePantryFlags_: itinerary read error — ' + e.message); return; }

  if (!trips.length) return;

  var flags = [];
  due.forEach(function(item) {
    trips.forEach(function(trip) {
      // Does the item's estimated empty date fall within the trip window?
      if (item.estimatedEmpty >= trip.start && item.estimatedEmpty <= trip.end) {
        var safeNorm = item.normalized.replace(/[^a-zA-Z0-9]/g, '_');
        var safeTripKey = trip.key.replace(/[^a-zA-Z0-9]/g, '_').substring(0, 30);
        flags.push({
          source:  'Pantry Tracker',
          urgency: 'Low',
          flag:    item.normalized + ' will run out during your ' + trip.label + ' trip',
          reason:  item.normalized.charAt(0).toUpperCase() + item.normalized.slice(1) +
                   ' is estimated to run out ~' + item.estimatedEmpty +
                   ', which falls during your ' + trip.label + ' trip (' + trip.start + '–' + trip.end + '). ' +
                   'Consider buying before ' + trip.start + ', or restocking when you return.',
          key:     'pantry_trip_overlap_' + safeNorm + '_' + safeTripKey,
        });
      }
    });
  });

  if (flags.length) {
    writeFlags(flags);
    Logger.log('generatePantryFlags_: wrote ' + flags.length + ' trip-overlap flag(s)');
  }
}

// ─── DASHBOARD DATA ───────────────────────────────────────────

/**
 * Returns all tracked items with EMA stats for the History dashboard tab.
 * Each entry: { normalized, lastItem, lastDate, lastStore, avgDays, confidence, dataPoints, estimatedNext }
 */
function getPurchaseStats_() {
  var today = pantryToday_(), usage = pantryUsage_(), sizes = pantrySizes_();
  var stats = [];
  getAllTrackedItems_().forEach(function(norm) {
    try {
      var pr = pantryPredict_(norm, usage, today, sizes), last = pr.last, u = pantryUsageFor_(usage, norm), sz = sizes[norm] || {};
      stats.push({
        normalized:    norm,
        lastItem:      last ? last.item   : norm,
        lastDate:      last ? last.date   : '',
        lastStore:     last ? last.store  : '',
        avgDays:       pr.rate.avgDays,
        confidence:    pr.rate.confidence,
        dataPoints:    pr.rate.dataPoints,
        estimatedNext: pr.estimatedNext,
        out:           pr.out,
        stale:         pr.stale,
        usedOn:        pr.out ? u.used : '',
        keepsLong:     !!pantryKeepsLong_(norm),
        size:          String(sz.size || ''),
        lasts:         Number(sz.lasts) || 0,
        thisTime:      sz.thisTime && sz.thisTime.size && (!last || String(sz.thisTime.date || '') >= String(last.date).slice(0, 10)) ? String(sz.thisTime.size) : '',
      });
    } catch (e) { Logger.log('getPurchaseStats_ item error [' + norm + ']: ' + e.message); }
  });
  stats.sort(function(a, b) { return a.normalized < b.normalized ? -1 : 1; });
  return stats;
}

// ─── TEST ─────────────────────────────────────────────────────

/**
 * Run from Apps Script editor to verify.
 * Set pantry_enabled=true in Config first.
 */
function testPantry() {
  Logger.log('=== testPantry ===');
  var cfg = getConfigValues();
  Logger.log('pantry_enabled=' + cfg['pantry_enabled']);

  var items = getAllTrackedItems_();
  Logger.log('Tracked items: ' + items.join(', '));

  if (items.length) {
    var sample = items[0];
    var rate   = getDepletionRate_(sample);
    var last   = getLastPurchase_(sample);
    Logger.log('[' + sample + '] avgDays=' + rate.avgDays + ' confidence=' + rate.confidence + ' dataPoints=' + rate.dataPoints);
    Logger.log('[' + sample + '] lastPurchase=' + JSON.stringify(last));
  }

  var due = getItemsDue_(7);
  Logger.log('Items due in 7 days: ' + due.map(function(d) { return d.normalized + '(' + d.daysUntil + 'd)'; }).join(', '));

  Logger.log('Running autoRestockItems_...');
  autoRestockItems_();

  Logger.log('Running generatePantryFlags_...');
  generatePantryFlags_();

  Logger.log('=== testPantry done ===');
}
