/**
 * HistoryNoAi.js — packing, meals, trip ideas and gifts without AI (#260 phase 5b).
 *
 * When AI is off or down, each of these suggests from what the household already did:
 * dinners you liked and your recipes, outfits from the forecast and the itinerary, what
 * you added on earlier trips to the same place, what you bought there, and the wish list.
 * Nothing here writes a final answer: every suggestion goes where you review it first
 * (picks you keep, a plan you add to the list, recommendations left pending).
 *
 * The hn* functions are pure; the gatherers at the bottom read the sheets and never throw.
 */

var HN_MARK_ = 'From your history, without AI';
var HN_STOP_ = /^(trip|trips|vacation|holiday|cruise|stops|with|from|the|and|for|our|weekend|visit|getaway|anniversary|first|family|work|business|working)$/;

/** Place words: "Lisbon, Portugal; cruise stops: Cádiz" → ['lisbon','portugal','cadiz']. */
function hnWords_(s) {
  var plain = String(s || '').toLowerCase().normalize ? String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '') : String(s || '').toLowerCase();
  var seen = {};
  return plain.split(/[^a-z]+/).filter(function(w) {
    if (w.length < 4 || HN_STOP_.test(w) || seen[w]) return false;
    seen[w] = 1; return true;
  });
}
function hnShares_(words, text) {
  var t = hnWords_(text);
  return (words || []).some(function(w) { return t.indexOf(w) !== -1; });
}
function hnLow_(list) { var o = {}; (list || []).forEach(function(x) { o[String(x || '').trim().toLowerCase()] = 1; }); return o; }

/** "30 min", "1 hr 15 min", "PT45M", "45" → minutes, or null. */
function hnMinutes_(t) {
  var s = String(t || '').toUpperCase();
  if (!s.trim()) return null;
  var h = s.match(/(\d+)\s*H/), m = s.match(/(\d+)\s*M/);
  if (h || m) return (h ? Number(h[1]) * 60 : 0) + (m ? Number(m[1]) : 0);
  var n = s.match(/^\s*(\d+)\s*$/);
  return n ? Number(n[1]) : null;
}

/** Does an on-hand name cover a recipe ingredient line? Uses OnHand.js's matcher when loaded. */
function hnCovers_(onHandName, line) {
  if (typeof mpIngredient_ === 'function' && typeof mpCovers_ === 'function') {
    var ing = mpIngredient_(line);
    return !!ing && mpCovers_(String(onHandName || '').toLowerCase(), ing);
  }
  var a = String(onHandName || '').toLowerCase().trim(), b = String(line || '').toLowerCase();
  return !!a && b.indexOf(a) !== -1;
}
function hnIngredients_(recipe) { return String(recipe && recipe.ingredients || '').split(/\n|;/).map(function(x) { return x.trim(); }).filter(Boolean); }

/**
 * Dinners for the open days, from history. o = {open:[days], sched:{day:{away,busy,guests,gathering,notes}},
 * onHand:[{item,useSoon}], ratings:{again,skip}, recent:[names], recipes:[{name,time,ingredients}], past:[names, most often first]}
 * → {days:[{day,meal,type,why,uses}], stillToBuy:[], noAi:true}, the same shape as the AI's picks.
 */
function hnMeals_(o) {
  o = o || {};
  var ratings = o.ratings || {}, skip = hnLow_(ratings.skip), recent = hnLow_(o.recent), recipes = o.recipes || [], onHand = o.onHand || [];
  var recipeOf = {}; recipes.forEach(function(r) { if (r && r.name) recipeOf[String(r.name).trim().toLowerCase()] = r; });
  var cands = [], seen = {};
  var add = function(name, why, bonus) {
    var n = String(name || '').trim(), k = n.toLowerCase();
    if (!n || seen[k] || skip[k] || /^(away|leftovers|takeout|eating out)\b/i.test(n)) return;
    seen[k] = 1;
    var rec = recipeOf[k], ings = hnIngredients_(rec);
    var uses = onHand.filter(function(x) { return ings.some(function(l) { return hnCovers_(x.item, l); }); });
    var mins = rec ? hnMinutes_(rec.time) : null;
    cands.push({ meal: n, why: why, recipe: rec || null, uses: uses.map(function(x) { return x.item; }), quick: mins != null && mins <= 30,
      score: bonus + uses.length * 2 + (uses.some(function(x) { return x.useSoon; }) ? 2 : 0) + (rec ? 1 : 0), recent: !!recent[k] });
  };
  (ratings.again || []).forEach(function(n) { add(n, 'You’d have it again', 3); });
  recipes.forEach(function(r) { add(r.name, 'From your recipes', 1); });
  (o.past || []).forEach(function(n) { add(n, 'You’ve had it before', 0); });
  var pool = cands.filter(function(c) { return !c.recent; });
  if (!pool.length) pool = cands.slice();
  pool.sort(function(a, b) { return b.score - a.score; });
  var taken = {}, days = [];
  var pick = function(test) { for (var i = 0; i < pool.length; i++) if (!taken[pool[i].meal] && (!test || test(pool[i]))) { taken[pool[i].meal] = 1; return pool[i]; } return null; };
  (o.open || []).forEach(function(d) {
    var s = (o.sched || {})[d] || {}, c;
    if (s.away) days.push({ day: d, meal: 'Away', type: 'Eating Out', why: 'Away that day', uses: [] });
    else if (s.gathering) days.push({ day: d, meal: String(s.gathering).slice(0, 80), type: 'Home Cooked', why: 'The gathering on the calendar', uses: [] });
    else if (s.busy) {
      c = pick(function(x) { return x.quick; });
      days.push(c ? { day: d, meal: c.meal, type: 'Home Cooked', why: 'Busy evening: about ' + hnMinutes_(c.recipe.time) + ' minutes', uses: c.uses }
                  : { day: d, meal: 'Takeout', type: 'Takeout', why: 'Busy evening', uses: [] });
    } else {
      c = pick();
      if (c) days.push({ day: d, meal: c.meal, type: 'Home Cooked', why: c.why + (c.uses.length ? ': uses ' + c.uses.slice(0, 2).join(', ') : '') + (s.guests ? ' · cook for more' : ''), uses: c.uses });
    }
  });
  var have = onHand.map(function(x) { return x.item; }), buy = [];
  days.forEach(function(dd) {
    var rec = recipeOf[dd.meal.toLowerCase()];
    hnIngredients_(rec).forEach(function(l) {
      if (have.some(function(h) { return hnCovers_(h, l); })) return;
      var name = typeof mpIngredient_ === 'function' ? mpIngredient_(l) : l.toLowerCase();
      if (!name || (typeof MP_STAPLES_ !== 'undefined' && MP_STAPLES_.test(name)) || buy.indexOf(name) !== -1) return;
      buy.push(name);
    });
  });
  return { days: days, stillToBuy: buy.slice(0, 20), noAi: true };
}

/** Pieces for a day's weather band. */
var HN_LOOKS_ = {
  hot:  ['T-shirt', 'Shorts', 'Sandals', 'Sun hat'],
  warm: ['T-shirt', 'Chinos', 'Sneakers'],
  mild: ['Long-sleeve shirt', 'Jeans', 'Sneakers', 'Light jacket'],
  cold: ['Sweater', 'Jeans', 'Boots', 'Coat'],
};
function hnBand_(hiF) { return hiF == null || isNaN(hiF) ? 'mild' : hiF >= 82 ? 'hot' : hiF >= 68 ? 'warm' : hiF >= 50 ? 'mild' : 'cold'; }

/**
 * Outfits by day from the forecast and the itinerary.
 * o = {travellers:[names], days:[{date,label,dress,travel}], loF, hiF} → {people:[{name,days:[{date,label,weather,looks}]}], noAi:true}
 */
function hnOutfits_(o) {
  o = o || {};
  var band = hnBand_(o.hiF), base = HN_LOOKS_[band], weather = o.hiF != null ? 'about ' + o.hiF + '° / ' + o.loF + '°F' : '';
  var days = (o.days || []).slice(0, 31).map(function(d, i) {
    var looks = [];
    if (d.travel) looks.push({ when: 'Travel', pieces: ['Comfortable trousers', 'Sweater', 'Sneakers'].concat(band === 'cold' ? ['Coat'] : []), note: 'Heaviest shoes and layers on the travel day.' });
    else looks.push({ when: 'Day', pieces: base.slice(), note: '' });
    if (d.dress) looks.push({ when: 'Evening', pieces: ['Dress shirt', 'Dress trousers', 'Dress shoes'], note: 'Dress code: ' + String(d.dress).slice(0, 60) });
    return { date: d.date, label: String(d.label || ('Day ' + (i + 1))).slice(0, 60), weather: weather, looks: looks };
  });
  return { people: (o.travellers || []).filter(Boolean).map(function(n) { return { name: n, days: days }; }), noAi: true };
}

/**
 * Trip recommendations from earlier trips and the bucket list.
 * words: the destination's place words; past: [{tripKey, tripLabel, type, title, description, priceRange, link, address, status}];
 * bucket: [{City, Country, Notes, Visited}]; tripKey: this trip (its own rows are skipped).
 */
function hnRecs_(words, past, bucket, tripKey) {
  var out = [], seen = {};
  (past || []).forEach(function(r) {
    var k = String(r.title || '').trim().toLowerCase();
    if (!k || seen[k] || r.status !== 'added' || r.tripKey === tripKey) return;
    if (!hnShares_(words, [r.tripLabel, r.address].join(' '))) return;
    seen[k] = 1;
    out.push({ date: '', type: r.type || 'activity', title: r.title, description: r.description || '', priceRange: r.priceRange || '', link: r.link || '', address: r.address || '',
      rationale: 'You added this on ' + (r.tripLabel || 'an earlier trip') + '. (' + HN_MARK_ + '.)' });
  });
  (bucket || []).forEach(function(b) {
    var city = String(b.City || '').trim(), k = ('day trip: ' + city).toLowerCase();
    if (!city || seen[k] || /^(yes|true)$/i.test(String(b.Visited || '')) || hnShares_(words, city) || !hnShares_(words, b.Country)) return;
    seen[k] = 1;
    out.push({ date: '', type: 'activity', title: 'Day trip: ' + city, description: String(b.Notes || '').slice(0, 300), priceRange: '', link: '', address: '',
      rationale: 'On your bucket list, in the same country. (' + HN_MARK_ + '.)' });
  });
  return out.slice(0, 12);
}

/**
 * Gift ideas for a place from what you bought on earlier trips there, and ideas saved for nearby places.
 * words: the place's words; gifts: [{item, kind, packsAs, tripLabel}]; saved: [{place, ideas:[{item,kind,packsAs,note}]}].
 */
function hnGiftIdeas_(words, gifts, saved) {
  var out = [], seen = {};
  var push = function(x, note) {
    var k = String(x.item || '').trim().toLowerCase();
    if (!k || seen[k]) return;
    seen[k] = 1; out.push({ item: String(x.item).trim(), kind: x.kind || 'souvenir', packsAs: x.packsAs || 'none', note: note });
  };
  (gifts || []).forEach(function(g) { if (hnShares_(words, g.tripLabel)) push(g, 'You bought it on ' + g.tripLabel); });
  (saved || []).forEach(function(s) { if (hnShares_(words, s.place)) (s.ideas || []).forEach(function(x) { push(x, 'Saved for ' + s.place); }); });
  return out.slice(0, 8);
}

/** A birthday or anniversary's gift line from the wish list, else interests. wish: [{item, price, priority, status}]. */
function hnDateGifts_(wish, interests) {
  var rank = { High: 0, Medium: 1, Low: 2 };
  var w = (wish || []).filter(function(x) { return x.item && x.status !== 'Purchased'; })
    .sort(function(a, b) { return (rank[a.priority] == null ? 1 : rank[a.priority]) - (rank[b.priority] == null ? 1 : rank[b.priority]); }).slice(0, 3);
  if (w.length) return ' From their wish list: ' + w.map(function(x) { return x.item + (x.price ? ' (~$' + x.price + ')' : ''); }).join('; ') + '. (' + HN_MARK_ + '.)';
  var i = (interests || []).map(function(x) { return x.interest; }).filter(Boolean).slice(0, 3);
  return i.length ? ' Something around their interests: ' + i.join(', ') + '. (' + HN_MARK_ + '.)' : '';
}

/** Why there's no new packing list, and where to start instead. sim: webPkSimilar_'s trips, closest first. */
function hnPackingWords_(sim, off) {
  var t = (sim || [])[0];
  return (off ? 'AI is off' : 'AI isn’t answering right now') + ', so VERA can’t build a new list. ' +
    (t ? 'Copy one from a past trip under “Start from a past trip”: ' + t.label + ' (' + String(t.start || '').slice(0, 7) + ') is the closest' + (t.why ? ', ' + t.why : '') + '. Staples and clothes counts are added for you.'
       : 'There’s no earlier trip with a list to copy yet: add items by hand, or try again once AI is back.');
}

// ---- gatherers (read the sheets; never throw) -----------------------------------

/** Recommendations for a trip from earlier trips' kept ones and the bucket list. */
function hnRecsFromHistory_(tripKey, destination) {
  try {
    var words = hnWords_(destination);
    if (!words.length) return [];
    var sh = getSpreadsheet().getSheetByName(TABS.TRIP_RECOMMENDATIONS), past = [];
    if (sh && sh.getLastRow() >= 2) past = sh.getRange(2, 1, sh.getLastRow() - 1, TRIP_RECS_HEADERS.length).getValues().map(function(r) {
      var k = String(r[1] || '').trim();
      return { tripKey: k, tripLabel: k.indexOf('|') !== -1 ? k.split('|').slice(1).join('|') : k, type: String(r[3] || ''), title: String(r[4] || '').trim(),
        description: String(r[5] || ''), priceRange: String(r[7] || ''), link: String(r[8] || ''), status: String(r[9] || '').trim(), address: String(r[12] || '') };
    });
    var bucket = []; try { bucket = plBucketRows_(); } catch (e) {}
    return hnRecs_(words, past, bucket, tripKey);
  } catch (e) { Logger.log('hnRecsFromHistory_: ' + e.message); return []; }
}

/** Gift ideas for a place from earlier trips' gifts and saved ideas. */
function hnGiftsFromHistory_(place) {
  try {
    var words = hnWords_(place), ss = getSpreadsheet();
    var gifts = tgAllRows_(ss.getSheetByName(TABS.TRIP_GIFTS)).filter(function(r) { return String(r[0]).trim(); }).map(tgRowToGift_)
      .map(function(g) { return { item: g.item, kind: g.kind, packsAs: g.packsAs, tripLabel: tgLabelOf_(g.tripKey) }; });
    var sh = ss.getSheetByName(TABS.GIFT_PLACE_IDEAS), saved = [];
    if (sh && sh.getLastRow() >= 2) sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function(r) {
      var p = String(r[0] || '').trim(); if (!p || p === place) return;
      try { saved.push({ place: p, ideas: JSON.parse(r[1] || '[]') }); } catch (e) {}
    });
    return hnGiftIdeas_(words, gifts, saved);
  } catch (e) { Logger.log('hnGiftsFromHistory_: ' + e.message); return []; }
}
