/**
 * Learning.js: VERA learns from your corrections (plan B1, Nov 28).
 *
 * 1. RECEIPT LINES. When a receipt is read, each line gets a group (🥕 Grocery, 🧻 Supply,
 *    🎄 Home) and, for Home, a season. What VERA showed is remembered for six hours. When you
 *    save, any line you changed (group or season) is learned for that item, so the next receipt
 *    with "wreath" is already 🎄 Home · Christmas. A line you leave as shown confirms it.
 * 2. THE CARD PER STORE. Each grocery run remembers the card used at that store, per person.
 *    After the same card twice in a row, it is the one suggested there ("what you used at
 *    Costco the last 2 times"), even over the best grocery rate.
 *
 * Both live in Script Properties bundles (Settings.js: LEARN_ITEMS, LEARN_CARDS), compact so
 * they stay well under the 9 KB a property holds. System › Checks › What VERA learned shows
 * them, and Forget undoes any one.
 */

var RL_MAX_ITEMS_ = 120;        // most recently used items kept
var RL_MAX_CARDS_ = 60;
var RL_CARD_STREAK_ = 2;        // the same card this many times in a row → suggested there
var RL_GUESS_TTL_ = 6 * 3600;   // seconds a scan's guesses are remembered
var RL_KINDS_ = { g: 'grocery', s: 'supply', h: 'home' };
var RL_CODES_ = { grocery: 'g', supply: 's', home: 'h' };

/** Pure: the item key, the same one the pantry uses (lower-case, sizes and codes stripped). */
function rlKey_(name) {
  var n = typeof normalizeItemName_ === 'function' ? normalizeItemName_(name) : String(name || '').toLowerCase().trim();
  return String(n || '').replace(/\|/g, ' ').trim().slice(0, 40);
}
function rlDay_(d) { return Utilities.formatDate(d || new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }

// ---- receipt lines ----------------------------------------------------------------------

/** Pure: "h|Christmas|3|2026-11-28" → {kind, season, times, at}. */
function rlParseItem_(s) {
  var p = String(s || '').split('|');
  var kind = RL_KINDS_[p[0]];
  return kind ? { kind: kind, season: p[1] || '', times: Math.max(1, parseInt(p[2], 10) || 1), at: p[3] || '' } : null;
}
function rlItemStr_(o) { return [RL_CODES_[o.kind] || 'g', String(o.season || '').replace(/\|/g, ' '), o.times || 1, o.at || ''].join('|'); }

function rlItems_() { try { return JSON.parse(veraStateGet_('LEARN_ITEMS').LEARN_ITEMS || '{}') || {}; } catch (e) { return {}; } }
function rlItemsSave_(m) {
  var keys = Object.keys(m);
  if (keys.length > RL_MAX_ITEMS_) {
    keys.sort(function(a, b) { return String((rlParseItem_(m[b]) || {}).at).localeCompare(String((rlParseItem_(m[a]) || {}).at)); });
    keys.slice(RL_MAX_ITEMS_).forEach(function(k) { delete m[k]; });
  }
  veraStateSet_('LEARN_ITEMS', { LEARN_ITEMS: Object.keys(m).length ? JSON.stringify(m) : '' });
}

/**
 * Pure: receipt lines with what you taught VERA applied: the group, and a season for every
 * line (learned, else guessed from the name) so a line you turn into 🎄 Home already has one.
 * lines: [{name, kind, food, ...}] → new lines, each with season and learned (true when changed).
 */
function rlApply_(lines, learned) {
  learned = learned || {};
  return (lines || []).map(function(l) {
    var x = Object.assign({}, l), got = rlParseItem_(learned[rlKey_(l.match || l.name)]);
    var guess = typeof hpSeasonGuess_ === 'function' ? hpSeasonGuess_(l.name) : '';
    x.season = guess;
    if (got) {
      if (got.kind !== x.kind) { x.kind = got.kind; x.food = got.kind === 'grocery'; x.learned = true; }
      if (got.kind === 'home' && got.season) { if (got.season !== guess) x.learned = true; x.season = got.season; }
    }
    return x;
  });
}

/** Pure: what changed between what VERA showed and what you saved. → [{key, kind, season, changed}] */
function rlDiff_(saved, guesses) {
  var out = [];
  (saved || []).forEach(function(l) {
    var key = rlKey_(l.name), g = guesses && guesses[key];
    if (!key || !g) return;                         // not from a scan VERA remembers: nothing to learn
    var gp = String(g).split('|'), kind = RL_KINDS_[RL_CODES_[String(l.kind || '')]] ? String(l.kind) : (l.food === false ? 'supply' : 'grocery');
    var season = kind === 'home' ? String(l.season || '') : '';
    var changed = RL_KINDS_[gp[0]] !== kind || (kind === 'home' && season !== (gp[1] || ''));
    out.push({ key: key, kind: kind, season: season, changed: changed });
  });
  return out;
}

/** Pure: the learned map after a save. A change is learned; a confirmation adds to it. */
function rlLearn_(learned, diffs, today) {
  var m = Object.assign({}, learned || {});
  (diffs || []).forEach(function(d) {
    var cur = rlParseItem_(m[d.key]);
    if (d.changed) m[d.key] = rlItemStr_({ kind: d.kind, season: d.season, times: cur && cur.kind === d.kind ? cur.times + 1 : 1, at: today });
    else if (cur) m[d.key] = rlItemStr_({ kind: cur.kind, season: cur.season, times: cur.times + 1, at: today });
  });
  return m;
}

/** At a scan: lines with what VERA learned applied, and what was shown remembered. Never throws. */
function rlScanLines_(lines) {
  try {
    var out = rlApply_(lines, rlItems_());
    var c = CacheService.getScriptCache(), g = {};
    try { g = JSON.parse(c.get('RL_GUESS') || '{}') || {}; } catch (e) { g = {}; }
    out.forEach(function(x) { var k = rlKey_(x.match || x.name); if (k) g[k] = (RL_CODES_[x.kind] || 'g') + '|' + (x.season || ''); });
    var keys = Object.keys(g); if (keys.length > 300) keys.slice(0, keys.length - 300).forEach(function(k) { delete g[k]; });
    c.put('RL_GUESS', JSON.stringify(g), RL_GUESS_TTL_);
    return out;
  } catch (e) { Logger.log('rlScanLines_ (non-fatal): ' + e.message); return lines; }
}

/** At a save: lines [{name, kind, food, season}] compared with the scan; changes learned. Never throws. → changes */
function rlNoteLines_(lines) {
  try {
    var g = {}; try { g = JSON.parse(CacheService.getScriptCache().get('RL_GUESS') || '{}') || {}; } catch (e) { g = {}; }
    var diffs = rlDiff_(lines, g);
    if (!diffs.length) return 0;
    var before = rlItems_(), after = rlLearn_(before, diffs, rlDay_());
    if (JSON.stringify(after) !== JSON.stringify(before)) rlItemsSave_(after);
    return diffs.filter(function(d) { return d.changed; }).length;
  } catch (e) { Logger.log('rlNoteLines_ (non-fatal): ' + e.message); return 0; }
}

// ---- the card per store -----------------------------------------------------------------

function rlCards_() { try { return JSON.parse(veraStateGet_('LEARN_CARDS').LEARN_CARDS || '{}') || {}; } catch (e) { return {}; } }
function rlCardKey_(store, who) { return String(store || '').trim().toLowerCase().replace(/\|/g, ' ').slice(0, 40) + '|' + String(who || '').trim(); }

/** Pure: the cards map after a run on card at store by who. "card|times in a row|date". */
function rlCardRun_(m, store, who, card, today) {
  var out = Object.assign({}, m || {}), k = rlCardKey_(store, who);
  if (!card || !String(store || '').trim() || !who) return out;
  var p = String(out[k] || '').split('|');
  var times = p[0] === card ? (parseInt(p[1], 10) || 1) + 1 : 1;
  out[k] = [String(card).replace(/\|/g, ' '), times, today, String(store).trim().replace(/\|/g, ' ').slice(0, 40)].join('|');
  return out;
}

/** Pure: the learned card for a store and person, or null: the same card RL_CARD_STREAK_ times in a row, still one of theirs. */
function rlCardFor_(m, store, who, theirCards) {
  var p = String((m || {})[rlCardKey_(store, who)] || '').split('|'), times = parseInt(p[1], 10) || 0;
  if (!p[0] || times < RL_CARD_STREAK_) return null;
  if (theirCards && theirCards.length && theirCards.indexOf(p[0]) === -1) return null;
  return { card: p[0], times: times, at: p[2] || '', learned: true,
    store: p[3] || String(store).trim(), why: 'what you used at ' + (p[3] || String(store).trim()) + ' the last ' + times + ' times' };
}

/** After a saved run. Never throws. */
function rlNoteCard_(store, who, card) {
  try {
    var before = rlCards_(), after = rlCardRun_(before, store, who, card, rlDay_());
    var keys = Object.keys(after);
    if (keys.length > RL_MAX_CARDS_) {
      keys.sort(function(a, b) { return String(after[b].split('|')[2]).localeCompare(String(after[a].split('|')[2])); });
      keys.slice(RL_MAX_CARDS_).forEach(function(k) { delete after[k]; });
    }
    if (JSON.stringify(after) !== JSON.stringify(before)) veraStateSet_('LEARN_CARDS', { LEARN_CARDS: JSON.stringify(after) });
  } catch (e) { Logger.log('rlNoteCard_ (non-fatal): ' + e.message); }
}

// ---- What VERA learned --------------------------------------------------------------------

/** Pure: the panel's lists. Items: changed from what VERA would guess on its own. Cards: in force. */
function rlLearnedLists_(items, cards) {
  var it = Object.keys(items || {}).map(function(k) { var o = rlParseItem_(items[k]); return o ? Object.assign({ key: k, name: k }, o) : null; })
    .filter(Boolean).sort(function(a, b) { return String(b.at).localeCompare(String(a.at)); });
  var cd = Object.keys(cards || {}).map(function(k) {
    var parts = k.split('|'), o = rlCardFor_(cards, parts[0], parts[1]);
    return o ? { key: k, store: o.store, who: parts[1], card: o.card, times: o.times, at: o.at } : null;
  }).filter(Boolean).sort(function(a, b) { return String(b.at).localeCompare(String(a.at)); });
  return { items: it, cards: cd };
}

/** GET learn_forget — type item|card, key: VERA forgets that one. */
function webLearnForget_(e) {
  var p = (e && e.parameter) || e || {}, type = String(p.type || ''), key = String(p.key || '');
  if (!key || ['item', 'card', 'snooze', 'meal'].indexOf(type) === -1) return { ok: false, error: 'Which one?' };
  return veraLocked_(function() {
    if (type === 'meal') { var mm = rlMeals_(); if (!(mm.replaced || {})[key]) return { ok: false, error: 'VERA hasn’t learned that one' }; delete mm.replaced[key]; rlMealsSave_(mm); return { ok: true, type: type, key: key }; }
    if (type === 'snooze') { var sm = rlSnoozes_(); if (!sm[key]) return { ok: false, error: 'VERA hasn’t learned that one' }; delete sm[key]; veraStateSet_('LEARN_SNOOZE', { LEARN_SNOOZE: Object.keys(sm).length ? JSON.stringify(sm) : '' }); return { ok: true, type: type, key: key }; }
    if (type === 'item') { var m = rlItems_(); if (!m[key]) return { ok: false, error: 'VERA hasn’t learned that one' }; delete m[key]; rlItemsSave_(m); }
    else { var c = rlCards_(); if (!c[key]) return { ok: false, error: 'VERA hasn’t learned that one' }; delete c[key]; veraStateSet_('LEARN_CARDS', { LEARN_CARDS: Object.keys(c).length ? JSON.stringify(c) : '' }); }
    return { ok: true, type: type, key: key };
  });
}

// ---- snooze habits (plan B2) ----------------------------------------------------------------
// Each snooze is remembered per kind of flag (extractKeyPattern_, SignalLearning.js) as the
// choice you made: tomorrow, 2 days, Monday, a week, or N days from Slack. The same choice
// RL_SNOOZE_STREAK_ times in a row makes it that kind's usual: offered first in the Flags menu
// ("you usually pick this") and on Slack's snooze button. Nothing is snoozed for you. A date
// you pick yourself is never suggested, and starts the count again.

var RL_SNOOZE_STREAK_ = 3;
var RL_MAX_SNOOZE_ = 80;
var RL_SNOOZE_LABELS_ = { tomorrow: 'Tomorrow', '2days': '2 days', monday: 'Monday', week: 'A week' };

/** Pure: days from today to the next Monday, the way the Flags menu counts it (1–7). */
function rlToMonday_(todayIso) { var dow = new Date(todayIso + 'T12:00:00Z').getUTCDay(); return ((8 - dow) % 7) || 7; }
function rlAddDays_(iso, n) { var d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

/** Pure: what a snooze was: tomorrow | 2days | monday | week | dN | date. */
function rlSnoozeChoice_(until, days, todayIso) {
  var u = String(until == null ? '' : until).trim();
  if (!u) { var n = parseInt(days, 10); if (!(n >= 1)) n = 2; return n === 1 ? 'tomorrow' : n === 2 ? '2days' : n === 7 ? 'week' : 'd' + Math.min(n, 365); }
  var mon = rlToMonday_(todayIso);
  if (mon > 2 && u === rlAddDays_(todayIso, mon)) return 'monday';
  if (u === rlAddDays_(todayIso, 1)) return 'tomorrow';
  if (u === rlAddDays_(todayIso, 2)) return '2days';
  if (u === rlAddDays_(todayIso, 7)) return 'week';
  return 'date';
}
/** Pure: the day a choice lands on from today, or '' (a picked date has none). */
function rlSnoozeUntil_(choice, todayIso) {
  if (choice === 'tomorrow') return rlAddDays_(todayIso, 1);
  if (choice === '2days') return rlAddDays_(todayIso, 2);
  if (choice === 'week') return rlAddDays_(todayIso, 7);
  if (choice === 'monday') return rlAddDays_(todayIso, rlToMonday_(todayIso));
  var m = /^d(\d{1,3})$/.exec(String(choice || ''));
  return m ? rlAddDays_(todayIso, Math.max(1, Math.min(365, +m[1]))) : '';
}
function rlSnoozeLabel_(choice) { var m = /^d(\d+)$/.exec(String(choice || '')); return RL_SNOOZE_LABELS_[choice] || (m ? m[1] + ' days' : ''); }

/** Pure: the snooze map after one: "choice|times in a row|date" per kind. */
function rlSnoozeRun_(m, kind, choice, today) {
  var out = Object.assign({}, m || {}), k = String(kind || '').slice(0, 60);
  if (!k || !choice) return out;
  var p = String(out[k] || '').split('|');
  out[k] = [choice, p[0] === choice ? (parseInt(p[1], 10) || 1) + 1 : 1, today].join('|');
  return out;
}
/** Pure: a kind's usual snooze, or null. */
function rlSnoozeUsual_(m, kind) {
  var p = String((m || {})[String(kind || '')] || '').split('|'), times = parseInt(p[1], 10) || 0;
  if (!p[0] || p[0] === 'date' || times < RL_SNOOZE_STREAK_ || !rlSnoozeLabel_(p[0])) return null;
  return { choice: p[0], label: rlSnoozeLabel_(p[0]), times: times, at: p[2] || '' };
}
function rlSnoozes_() { try { return JSON.parse(veraStateGet_('LEARN_SNOOZE').LEARN_SNOOZE || '{}') || {}; } catch (e) { return {}; } }
function rlKindOf_(flagKey) { try { return typeof extractKeyPattern_ === 'function' ? extractKeyPattern_(String(flagKey || '')) : ''; } catch (e) { return ''; } }

/** After a snooze. Never throws. */
function rlNoteSnooze_(flagKey, until, days, todayIso) {
  try {
    var kind = rlKindOf_(flagKey);
    if (!kind) return;
    var before = rlSnoozes_(), after = rlSnoozeRun_(before, kind, rlSnoozeChoice_(until, days, todayIso), todayIso);
    var keys = Object.keys(after);
    if (keys.length > RL_MAX_SNOOZE_) {
      keys.sort(function(a, b) { return String(after[b].split('|')[2]).localeCompare(String(after[a].split('|')[2])); });
      keys.slice(RL_MAX_SNOOZE_).forEach(function(k) { delete after[k]; });
    }
    if (JSON.stringify(after) !== JSON.stringify(before)) veraStateSet_('LEARN_SNOOZE', { LEARN_SNOOZE: JSON.stringify(after) });
  } catch (e) { Logger.log('rlNoteSnooze_ (non-fatal): ' + e.message); }
}
/** A flag key's usual snooze, or null. Never throws. */
function rlUsualSnoozeFor_(flagKey, map) {
  try { var k = rlKindOf_(flagKey); return k ? rlSnoozeUsual_(map || rlSnoozes_(), k) : null; } catch (e) { return null; }
}

// ---- the morning check-in's time (plan B2) ---------------------------------------------------
// When the check-in goes out, the minute is noted; your first answer that day notes how long it
// waited. Workdays and weekends are counted apart (they have their own times). With
// RL_CI_MIN_DAYS_ answered days, a typical wait (the median) of RL_CI_LATE_MIN_ minutes or more
// suggests a later time, rounded to 15 minutes and never past 10:00. Nothing moves on its own:
// What VERA learned offers [Move it] (sets the Config time) or [Not now] (30 days).

var RL_CI_KEEP_ = 14, RL_CI_MIN_DAYS_ = 8, RL_CI_LATE_MIN_ = 45, RL_CI_LATEST_ = 10 * 60, RL_CI_SNOOZE_DAYS_ = 30;

function rlTiming_() { try { return JSON.parse(veraStateGet_('LEARN_TIMING').LEARN_TIMING || '{}') || {}; } catch (e) { return {}; } }
function rlTimingSave_(t) { veraStateSet_('LEARN_TIMING', { LEARN_TIMING: Object.keys(t).length ? JSON.stringify(t) : '' }); }

/** Pure: the timing state after the check-in went out at minute `at` on `day`. */
function rlCiSent_(t, day, at, weekend) { var o = JSON.parse(JSON.stringify(t || {})); o.sent = { day: day, at: at, we: !!weekend }; return o; }
/** Pure: after an answer at minute `now` on `day`: the first answer to today's check-in adds a sample. */
function rlCiAnswer_(t, day, now) {
  var o = JSON.parse(JSON.stringify(t || {})), s = o.sent;
  if (!s || s.day !== day || s.done) return o;
  var wait = now - s.at;
  s.done = true;
  if (wait < 0 || wait > 6 * 60) return o;
  var k = s.we ? 'we' : 'wd';
  o[k] = (o[k] || []).concat([day + ':' + Math.round(wait)]).slice(-RL_CI_KEEP_);
  return o;
}
function rlClock_(m) { var h = Math.floor(m / 60), mm = m % 60; return ((h + 11) % 12 + 1) + ':' + (mm < 10 ? '0' : '') + mm + (h < 12 ? ' AM' : ' PM'); }
function rlHHMM_(m) { var h = Math.floor(m / 60), mm = m % 60; return (h < 10 ? '0' : '') + h + ':' + (mm < 10 ? '0' : '') + mm; }

/** Pure: the suggestions: [{which: 'wd'|'we', key, from, to, wait, days, text}]. cfg: Config; today for Not now. */
function rlCiSuggest_(t, cfg, today) {
  var out = [];
  [['wd', false, 'morning_checkin_time', 'workday'], ['we', true, 'morning_checkin_weekend_time', 'weekend']].forEach(function(w) {
    var xs = ((t || {})[w[0]] || []).map(function(s) { return parseInt(String(s).split(':')[1], 10); }).filter(function(n) { return n >= 0; });
    if (xs.length < RL_CI_MIN_DAYS_) return;
    if ((t.later || {})[w[0]] && t.later[w[0]] > today) return;
    var sorted = xs.slice().sort(function(a, b) { return a - b; }), mid = Math.floor(sorted.length / 2);
    var med = sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
    if (med < RL_CI_LATE_MIN_) return;
    var from = typeof checkinAt_ === 'function' ? checkinAt_('morning', cfg || {}, w[1]) : (w[1] ? 510 : 390);
    var to = Math.min(RL_CI_LATEST_, Math.round((from + med) / 15) * 15);
    if (to <= from) return;
    out.push({ which: w[0], key: w[2], from: rlHHMM_(from), to: rlHHMM_(to), wait: med, days: xs.length,
      text: 'On ' + w[3] + 's you usually answer about ' + med + ' min after the ' + rlClock_(from) + ' check-in (' + xs.length + ' days). Move it to ' + rlClock_(to) + '?' });
  });
  return out;
}

/** From checkMorningWellnessCheckin_: the check-in just went out. Never throws. */
function rlNoteCheckinSent_(now, weekend) {
  try {
    var tz = Session.getScriptTimeZone(), day = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
    var at = parseInt(Utilities.formatDate(now, tz, 'H'), 10) * 60 + parseInt(Utilities.formatDate(now, tz, 'm'), 10);
    rlTimingSave_(rlCiSent_(rlTiming_(), day, at, weekend));
  } catch (e) { Logger.log('rlNoteCheckinSent_ (non-fatal): ' + e.message); }
}
/** From the Slack handler: a check-in answer. Only the day's first one counts. Never throws. */
function rlNoteCheckinAnswer_(now) {
  try {
    var tz = Session.getScriptTimeZone(), day = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
    var t = rlTiming_();
    if (!t.sent || t.sent.day !== day || t.sent.done) return;
    var m = parseInt(Utilities.formatDate(now, tz, 'H'), 10) * 60 + parseInt(Utilities.formatDate(now, tz, 'm'), 10);
    rlTimingSave_(rlCiAnswer_(t, day, m));
  } catch (e) { Logger.log('rlNoteCheckinAnswer_ (non-fatal): ' + e.message); }
}

/** GET learn_checkin — which wd|we, do apply|later. Apply sets the Config time and starts the count again. */
function webLearnCheckin_(e) {
  var p = (e && e.parameter) || e || {}, which = String(p.which || ''), how = String(p.do || '');
  if ((which !== 'wd' && which !== 'we') || (how !== 'apply' && how !== 'later')) return { ok: false, error: 'Which check-in?' };
  return veraLocked_(function() {
    var t = rlTiming_(), today = rlDay_();
    if (how === 'later') { t.later = t.later || {}; t.later[which] = rlAddDays_(today, RL_CI_SNOOZE_DAYS_); rlTimingSave_(t); return { ok: true, which: which, until: t.later[which] }; }
    var s = rlCiSuggest_(t, getConfigValues() || {}, today).filter(function(x) { return x.which === which; })[0];
    if (!s) return { ok: false, error: 'Nothing to change right now' };
    var r = webSetConfigValue_({ parameter: { key: s.key, value: s.to } });
    if (!r || !r.ok) return r || { ok: false, error: 'Couldn’t save the time' };
    delete t[which]; rlTimingSave_(t);
    return { ok: true, which: which, key: s.key, time: s.to };
  });
}

// ---- the store per item (plan C1) ------------------------------------------------------------
// Where you buy each item, from Purchase History: purchases in the last RL_STORE_RECENT_DAYS_
// count double, anything older than a year is ignored. A store is learned once it holds
// RL_STORE_MIN_ points and most of them. Used when an item is added without a store (Jot a
// note, chat, Used it, restock) and as a hint on the Shopping list: "You usually buy this at
// Costco · Move".

var RL_STORE_RECENT_DAYS_ = 60, RL_STORE_WINDOW_DAYS_ = 365, RL_STORE_MIN_ = 3, RL_STORE_SHARE_ = 0.6;

function rlDaysBetween_(a, b) { return Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000); }

/** Pure: rows [{norm, store, date}] → {norm: {store, score, total}} for items with a learned store. */
function rlStoreMap_(rows, today) {
  var acc = {};
  (rows || []).forEach(function(r) {
    var n = String(r.norm || '').trim().toLowerCase(), s = String(r.store || '').trim(), d = String(r.date || '').slice(0, 10);
    if (!n || !s || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
    var age = rlDaysBetween_(d, today);
    if (age < 0 || age > RL_STORE_WINDOW_DAYS_) return;
    var w = age <= RL_STORE_RECENT_DAYS_ ? 2 : 1;
    acc[n] = acc[n] || {}; acc[n][s] = (acc[n][s] || 0) + w;
  });
  var out = {};
  Object.keys(acc).forEach(function(n) {
    var total = 0, best = '', top = 0;
    Object.keys(acc[n]).forEach(function(s) { total += acc[n][s]; if (acc[n][s] > top) { top = acc[n][s]; best = s; } });
    if (top >= RL_STORE_MIN_ && top / total >= RL_STORE_SHARE_) out[n] = { store: best, score: top, total: total };
  });
  return out;
}
/** Pure: a list's text as the item it names ("🤖 paper towels (est. ~Dec 3)" → "paper towels"). */
function rlItemNorm_(text) {
  var t = String(text || '').replace(/^🤖\s*/, '').replace(/\s*\(est\..*?\)$/, '').trim();
  return (typeof normalizeItemName_ === 'function' ? normalizeItemName_(t) : t.toLowerCase()).toLowerCase();
}
/** Pure: the shopping list for a store name: the same name, else one that contains the other. */
function rlListFor_(lists, store) {
  var s = String(store || '').trim().toLowerCase();
  if (!s) return null;
  return (lists || []).filter(function(l) { return String(l.storeName || '').trim().toLowerCase() === s; })[0]
    || (lists || []).filter(function(l) { var n = String(l.storeName || '').trim().toLowerCase(); return n && (n.indexOf(s) !== -1 || s.indexOf(n) !== -1); })[0] || null;
}
/** Purchase History as [{norm, store, date}]. Never throws. */
function rlStoreRows_() {
  try {
    var sh = getPurchaseHistorySheet_();
    if (sh.getLastRow() < 2) return [];
    var tz = Session.getScriptTimeZone();
    return sh.getRange(2, 1, sh.getLastRow() - 1, 8).getValues().map(function(r) {
      return { norm: String(r[2] || ''), store: String(r[7] || ''), date: r[4] instanceof Date ? Utilities.formatDate(r[4], tz, 'yyyy-MM-dd') : String(r[4] || '').slice(0, 10) };
    });
  } catch (e) { return []; }
}
/** The store you usually buy an item at, or ''. map: from rlStoreMap_ (read when not given). */
function rlStoreFor_(name, map) {
  try { var m = map || rlStoreMap_(rlStoreRows_(), rlDay_()), k = rlItemNorm_(name); return m[k] ? m[k].store : ''; } catch (e) { return ''; }
}
/** The shopping list an item usually goes on, or null. */
function rlUsualList_(lists, name, map) { var s = rlStoreFor_(name, map); return s ? rlListFor_(lists, s) : null; }

/** Pure: the lists with a hint on each open item that's usually bought at another listed store. */
function rlShoppingHints_(stores, map) {
  (stores || []).forEach(function(s) {
    (s.items || []).forEach(function(it) {
      if (it.done) return;
      var got = (map || {})[rlItemNorm_(it.text)], to = got ? rlListFor_(stores, got.store) : null;
      if (to && to.tabId !== s.tabId) { it.usualStore = to.storeName; it.usualTabId = to.tabId; }
    });
  });
  return stores;
}

/** GET shopping_move — tabId, index, toTabId: the item moves to that store's list. */
function webShoppingMove_(e) {
  var p = (e && e.parameter) || {}, from = String(p.tabId || ''), to = String(p.toTabId || ''), index = parseInt(p.index, 10);
  if (!from || !to || from === to || !(index >= 0)) return { ok: false, error: 'Which item, and to which list?' };
  var lists = getShoppingList_(), src = lists.filter(function(l) { return l.tabId === from; })[0], dst = lists.filter(function(l) { return l.tabId === to; })[0];
  var it = src && (src.items || []).filter(function(i) { return i.index === index; })[0];
  if (!it || !dst) return { ok: false, error: 'That list changed. Reload and try again.' };
  addShoppingItem_(dst.tabId, it.text);
  deleteShoppingItem_(src.tabId, it.index);
  return { ok: true, text: it.text, from: src.storeName, to: dst.storeName };
}

// ---- recurring tasks you do on your own schedule (plan C3) ----------------------------------
// Each completion of a recurring task is remembered: the day it was due and the day you did it.
// A weekday task (weekly, every Sunday) done late on the same other weekday at least 2 of the
// last 3 times → "change it to every Tuesday?". A task on an interval (every N days, weeks,
// months, years) whose last 3 gaps between completions all run long or short of it by 3 days
// and a quarter → "change it to every 2 months?". Move it changes the task; Not now waits 30 days.

var RL_TASK_KEEP_ = 6, RL_MAX_TASKS_ = 60, RL_TASK_LATER_DAYS_ = 30;
var RL_WEEKDAYS_ = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
var RL_UNIT_DAYS_ = { day: 1, week: 7, month: 30.44, year: 365.25 };

function rlTaskKey_(text) { return String(text || '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/\|/g, ' ').slice(0, 60); }
function rlTasks_() { try { return JSON.parse(veraStateGet_('LEARN_TASKS').LEARN_TASKS || '{}') || {}; } catch (e) { return {}; } }
function rlTasksSave_(m) {
  var keys = Object.keys(m);
  if (keys.length > RL_MAX_TASKS_) {
    var last = function(k) { var d = (m[k].done || []); return d.length ? d[d.length - 1].split(':')[0] : ''; };
    keys.sort(function(a, b) { return last(b).localeCompare(last(a)); });
    keys.slice(RL_MAX_TASKS_).forEach(function(k) { delete m[k]; });
  }
  veraStateSet_('LEARN_TASKS', { LEARN_TASKS: Object.keys(m).length ? JSON.stringify(m) : '' });
}
/** Pure: the map after a completion: done "yyyy-MM-dd:due" pairs, the last RL_TASK_KEEP_. */
function rlTaskDone_(m, text, cadence, doneIso, dueIso) {
  var out = JSON.parse(JSON.stringify(m || {})), k = rlTaskKey_(text);
  if (!k || !/^\d{4}-\d{2}-\d{2}$/.test(String(doneIso))) return out;
  var e = out[k] || { done: [] };
  if (e.cadence !== String(cadence || '')) { e = { done: [] }; e.cadence = String(cadence || ''); }   // a changed repeat starts over
  e.done = (e.done || []).concat([doneIso + ':' + (/^\d{4}-\d{2}-\d{2}$/.test(String(dueIso || '')) ? dueIso : '')]).slice(-RL_TASK_KEEP_);
  out[k] = e;
  return out;
}
function rlDow_(iso) { return new Date(iso + 'T12:00:00Z').getUTCDay(); }
function rlCadenceLabel_(unit, n) {
  if (n === 1) return { day: 'Daily', week: 'Weekly', month: 'Monthly', year: 'Yearly' }[unit];
  return 'Every ' + n + ' ' + unit + 's';
}
/** Pure: the suggestion for one task's entry, or null. → {to, text, kind}. today: for Not now. */
function rlTaskSuggest_(e, today) {
  if (!e || !e.cadence || (e.later && e.later > today)) return null;
  var c = typeof parseCadence_ === 'function' ? parseCadence_(e.cadence) : null;
  if (!c || c.none) return null;
  var done = (e.done || []).map(function(s) { var p = s.split(':'); return { done: p[0], due: p[1] || '' }; });
  var weekly = c.weekday != null || (c.unit === 'week' && c.n === 1);
  if (weekly) {
    var last = done.slice(-3);
    if (last.length < 3 || !last.every(function(x) { return x.due && x.done > x.due; })) return null;
    var count = {}; last.forEach(function(x) { var d = rlDow_(x.done); count[d] = (count[d] || 0) + 1; });
    var best = Object.keys(count).filter(function(d) { return count[d] >= 2; })[0];
    if (best == null) return null;
    var now = c.weekday != null ? c.weekday : rlDow_(last[last.length - 1].due);
    if (+best === now) return null;
    var day = RL_WEEKDAYS_[+best];
    return { kind: 'weekday', to: 'Every ' + day, weekday: +best,
      text: 'You’ve done this on a ' + day + ' ' + count[best] + ' of the last 3 times, after its ' + RL_WEEKDAYS_[now] + ' due day. Change it to every ' + day + '?' };
  }
  if (!c.unit || done.length < 4) return null;
  var per = RL_UNIT_DAYS_[c.unit] * c.n, slack = Math.max(3, per * 0.25);
  var gaps = []; for (var i = done.length - 3; i < done.length; i++) gaps.push(rlDaysBetween_(done[i - 1].done, done[i].done));
  var longer = gaps.every(function(g) { return g >= per + slack; }), shorter = gaps.every(function(g) { return g <= per - slack; });
  if (!longer && !shorter) return null;
  var sorted = gaps.slice().sort(function(a, b) { return a - b; }), med = sorted[1];
  var n = Math.max(1, Math.round(med / RL_UNIT_DAYS_[c.unit]));
  if (n === c.n || n > 99) return null;
  var to = rlCadenceLabel_(c.unit, n);
  return { kind: 'interval', to: to,
    text: 'The last 3 times you did this about every ' + med + ' days, not ' + String(e.cadence).toLowerCase() + '. Change it to ' + to.toLowerCase() + '?' };
}
/** After a recurring task is checked off. Never throws. */
function rlNoteTaskDone_(text, cadence, dueIso) {
  try { var b = rlTasks_(), a = rlTaskDone_(b, text, cadence, rlDay_(), dueIso); if (JSON.stringify(a) !== JSON.stringify(b)) rlTasksSave_(a); }
  catch (e) { Logger.log('rlNoteTaskDone_ (non-fatal): ' + e.message); }
}
/** Pure: open tasks with a learnHint where VERA has a suggestion. → the suggestions list for the panel. */
function rlTaskHints_(tasks, m, today) {
  var out = [];
  (tasks || []).forEach(function(t) {
    if (!t || !t.recurring || t.source === 'google') return;
    var k = rlTaskKey_(t.task), e = (m || {})[k];
    if (!e || String(e.cadence) !== String(t.recurring)) return;
    var s = rlTaskSuggest_(e, today);
    if (!s) return;
    t.learnHint = { key: k, text: s.text, to: s.to };
    out.push({ key: k, task: t.task, id: t.id, text: s.text, to: s.to });
  });
  return out;
}
/** GET learn_task — key, do apply|later. Apply changes the open task's repeat (and due day, for a weekday). */
function webLearnTask_(e) {
  var p = (e && e.parameter) || e || {}, key = String(p.key || ''), how = String(p['do'] || '');
  if (!key || (how !== 'apply' && how !== 'later')) return { ok: false, error: 'Which task?' };
  return veraLocked_(function() {
    var m = rlTasks_(), en = m[key], today = rlDay_();
    if (!en) return { ok: false, error: 'VERA hasn’t learned that one' };
    if (how === 'later') { en.later = rlAddDays_(today, RL_TASK_LATER_DAYS_); rlTasksSave_(m); return { ok: true, key: key, until: en.later }; }
    var s = rlTaskSuggest_(en, today);
    if (!s) return { ok: false, error: 'Nothing to change right now' };
    var open = (getOpenTasks() || []).filter(function(t) { return t.source !== 'google' && rlTaskKey_(t.task) === key && String(t.recurring) === String(en.cadence); });
    if (!open.length) return { ok: false, error: 'That task isn’t open right now' };
    var params = { id: open[0].id, recurring: s.to };
    if (s.kind === 'weekday') { var add = (s.weekday - rlDow_(today) + 7) % 7; params.dueDate = rlAddDays_(today, add === 0 ? 7 : add); }
    webUpdateTask_({ parameter: params });
    delete m[key]; rlTasksSave_(m);
    return { ok: true, key: key, id: open[0].id, recurring: s.to, dueDate: params.dueDate || '' };
  });
}

// ---- the meal plan (plan C6) -------------------------------------------------------------------
// What Suggest week learns: meals you marked Again come back once they're 3+ weeks old; a
// suggestion you replace twice without cooking it isn't suggested again (listed in What VERA
// learned, with Suggest again); foods on hand, use-soon first, are worked in; and a night that
// is usually takeout or eating out (4+ of the last 8 weeks it was planned) stays that way.

var RL_MEAL_DROP_ = 2, RL_MEAL_FAV_AGE_ = 21, RL_MEAL_DAY_MIN_ = 4, RL_MEAL_DAY_SHARE_ = 0.6;
var RL_MEAL_MOVING_ = false;   // a move or swap (moveMealPlanEntry_) isn't a replacement

function rlMeals_() { try { return JSON.parse(veraStateGet_('LEARN_MEALS').LEARN_MEALS || '{}') || {}; } catch (e) { return {}; } }
function rlMealsSave_(m) { veraStateSet_('LEARN_MEALS', { LEARN_MEALS: JSON.stringify(m) }); }
function rlMealKey_(name) { return String(name || '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 60); }

/** Pure: after Suggest week wrote its picks: "weekStart|day" → meal, the last 3 weeks kept. */
function rlMealsSuggested_(m, weekStart, picks) {
  var out = JSON.parse(JSON.stringify(m || {})); out.sugg = out.sugg || {};
  (picks || []).forEach(function(s) { if (s && s.day && s.meal) out.sugg[weekStart + '|' + s.day] = String(s.meal).slice(0, 60); });
  var keep = Object.keys(out.sugg).map(function(k) { return k.split('|')[0]; }).filter(function(w, i, a) { return a.indexOf(w) === i; }).sort().slice(-3);
  Object.keys(out.sugg).forEach(function(k) { if (keep.indexOf(k.split('|')[0]) === -1) delete out.sugg[k]; });
  return out;
}
/** Pure: a planned dinner changed before it was cooked. A suggestion replaced counts against it. */
function rlMealReplace_(m, weekStart, day, oldName, newName, status) {
  var out = JSON.parse(JSON.stringify(m || {})), slot = weekStart + '|' + day, s = (out.sugg || {})[slot];
  if (!s || rlMealKey_(s) !== rlMealKey_(oldName) || rlMealKey_(oldName) === rlMealKey_(newName)) return out;
  if (String(status || 'Planned') !== 'Planned') return out;
  delete out.sugg[slot];
  out.replaced = out.replaced || {};
  var k = rlMealKey_(oldName); out.replaced[k] = (out.replaced[k] || 0) + 1;
  return out;
}
/** Pure: the meals not to suggest again. */
function rlMealDropped_(m) { var r = (m || {}).replaced || {}; return Object.keys(r).filter(function(k) { return r[k] >= RL_MEAL_DROP_; }); }

/** Pure: what Suggest week should know. rows: Meal Plan rows (any weeks); onHand: [{item, useSoon, status}]. */
function rlMealContext_(rows, onHand, m, weekStart) {
  var dropped = rlMealDropped_(m), cutoff = rlAddDays_(weekStart, -RL_MEAL_FAV_AGE_), seen = {};
  var recent = {}; (rows || []).forEach(function(r) { if (r.mealName && r.weekStart > cutoff && r.weekStart < weekStart) recent[rlMealKey_(r.mealName)] = 1; });
  var favorites = [];
  (rows || []).slice().sort(function(a, b) { return String(b.weekStart).localeCompare(String(a.weekStart)); }).forEach(function(r) {
    var k = rlMealKey_(r.mealName);
    if (!k || r.rating !== 'again' || r.weekStart > cutoff || recent[k] || seen[k] || dropped.indexOf(k) !== -1) return;
    seen[k] = 1; favorites.push(r.mealName);
  });
  var food = (onHand || []).filter(function(x) { return x && x.item && String(x.status || 'on hand') === 'on hand'; })
    .sort(function(a, b) { return (b.useSoon ? 1 : 0) - (a.useSoon ? 1 : 0); }).slice(0, 8);
  var weeks = (rows || []).map(function(r) { return r.weekStart; }).filter(function(w, i, a) { return w < weekStart && a.indexOf(w) === i; }).sort().slice(-8);
  var days = [];
  ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].forEach(function(d) {
    var planned = (rows || []).filter(function(r) { return r.day === d && r.mealName && weeks.indexOf(r.weekStart) !== -1; });
    if (planned.length < RL_MEAL_DAY_MIN_) return;
    var by = {}; planned.forEach(function(r) { if (r.type === 'Takeout' || r.type === 'Eating Out') by[r.type] = (by[r.type] || 0) + 1; });
    var out = (by.Takeout || 0) + (by['Eating Out'] || 0);
    if (out / planned.length < RL_MEAL_DAY_SHARE_) return;
    days.push({ day: d, type: (by.Takeout || 0) >= (by['Eating Out'] || 0) ? 'Takeout' : 'Eating Out', times: out, of: planned.length });
  });
  return { favorites: favorites.slice(0, 6), dropped: dropped, food: food.map(function(x) { return { item: x.item, useSoon: !!x.useSoon }; }), days: days };
}
/** Pure: the context as lines for the prompt ('' when there is nothing). */
function rlMealPrompt_(cx) {
  var l = [];
  if (cx.favorites.length) l.push('- Bring back one or two of these favourites (marked Again): ' + cx.favorites.join(', '));
  if (cx.dropped.length) l.push('- Never suggest these (replaced before): ' + cx.dropped.join(', '));
  if (cx.food.length) l.push('- Use up what is on hand: ' + cx.food.map(function(x) { return x.item + (x.useSoon ? ' (use soon)' : ''); }).join(', '));
  cx.days.forEach(function(d) { l.push('- ' + d.day + ' is usually ' + d.type.toLowerCase() + ' (' + d.times + ' of the last ' + d.of + '): plan it as ' + d.type); });
  return l.join('\n');
}
/** For suggestWeekMeals_: the prompt lines. Never throws. */
function rlMealPromptFor_(weekStart) {
  try {
    var sheet = getSpreadsheet().getSheetByName(TABS.MEAL_PLAN), rows = sheet ? _readMealPlanRows_(sheet) : [];
    var onHand = []; try { onHand = ohRead_(ohSheet_()).filter(function(x) { return x.weekStart === weekStart || x.weekStart === addWeeksToStart_(weekStart, -1); }); } catch (e) {}
    return rlMealPrompt_(rlMealContext_(rows, onHand, rlMeals_(), weekStart));
  } catch (e) { Logger.log('rlMealPromptFor_ (non-fatal): ' + e.message); return ''; }
}
function rlNoteMealsSuggested_(weekStart, picks) { try { rlMealsSave_(rlMealsSuggested_(rlMeals_(), weekStart, picks)); } catch (e) { Logger.log('rlNoteMealsSuggested_ (non-fatal): ' + e.message); } }
function rlNoteMealReplace_(weekStart, day, oldName, newName, status) {
  if (RL_MEAL_MOVING_) return;
  try { var b = rlMeals_(), a = rlMealReplace_(b, weekStart, day, oldName, newName, status); if (JSON.stringify(a) !== JSON.stringify(b)) rlMealsSave_(a); }
  catch (e) { Logger.log('rlNoteMealReplace_ (non-fatal): ' + e.message); }
}

/** For What VERA learned: dropped meals (Suggest again), and the nights that are usually out. */
function rlMealPanel_() {
  var m = rlMeals_(), out = { dropped: rlMealDropped_(m).map(function(k) { return { key: k, name: k, times: m.replaced[k] }; }), days: [], favorites: [] };
  try {
    var sheet = getSpreadsheet().getSheetByName(TABS.MEAL_PLAN), cx = rlMealContext_(sheet ? _readMealPlanRows_(sheet) : [], [], m, getCurrentWeekStart_());
    out.days = cx.days; out.favorites = cx.favorites;
  } catch (e) {}
  return out;
}
