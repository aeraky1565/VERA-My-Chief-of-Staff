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
  if (!key || (type !== 'item' && type !== 'card' && type !== 'snooze')) return { ok: false, error: 'Which one?' };
  return veraLocked_(function() {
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
