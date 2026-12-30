// ============================================================
// VERA — CardWorth.js
// Money › Cards › Perks: is each card worth its fee? (Dec 29)
// ============================================================
//
// The AMEX credits in the bank transactions (Transactions - Ahmed, via txReadRows_) go into
// Perk Uses against the perk they belong to, retroactively from 2025:
//   * a named credit ("Platinum Digital Entertainment Credit", "Walmart", "Resy"…) → that perk;
//   * a plain "American Express" credit after a partner charge (Gold Dining Credit: Grubhub,
//     Seamless, Buffalo Wild Wings, Five Guys, Cheesecake Factory, Wonder) → that perk;
//   * any other plain "American Express" credit → VERA's guess, a perk on that card with the same
//     amount, which Ahmed confirms or changes; no same-amount perk → left unassigned;
//   * Uber Cash never posts, so any Uber charge in a month counts as that month's Uber Cash
//     used on every AMEX card that has it (it pools in one Uber account).
// Each row records where it came from (Source) and the bank line (Bank Key), so nothing is
// imported twice, and a perk already ticked by hand for that period isn't added again.
// Perks marked "Don't Use" (Card Perks) don't count as left on the table.
// The fee heads-up (CardHub.js, 30 days before a fee) reads Perk Uses, so it now compares
// the fee with what actually came back.
// ============================================================

var CW_FROM_ = '2025-01-01';
var CW_SKIP_HEADER_ = "Don't Use";
var CW_RULES_ = [
  [/digital entertainment|streaming credit/i, /streaming|digital/i],
  [/hotel credit|fhr|fine hotels/i, /fine hotels/i],
  [/walmart/i, /walmart/i],
  [/\bclear\b/i, /\bclear\b/i],
  [/global entry|tsa/i, /global entry/i],
  [/\bresy\b/i, /\bresy\b/i],
  [/lululemon/i, /lululemon/i],
  [/dunkin/i, /dunkin/i],
  [/uber one/i, /uber one/i],
  [/equinox/i, /equinox/i],
  [/\boura\b/i, /\boura\b/i],
  [/grubhub|cheesecake|goldbelly|wine\.com|five guys/i, /^dining credit/i],
  [/hotel collection/i, /hotel collection/i],
  [/disney|hulu|espn|peacock/i, /streaming|disney/i]
];
// Credits that post as a plain "American Express": the perk, and the shops whose charge earns it.
// A partner charge on the same card in the 8 weeks before the credit makes it that perk, no guess (Dec 30).
var CW_PARTNERS_ = [
  [/^dining credit/i, /grubhub|seamless|buffalo wild wings|five guys|cheesecake factory|wonder/i]
];
var CW_PARTNER_DAYS_ = 56;
// Platinum Uber Cash: $15 a month and $35 in December ($200 a year). The bonus is added in December.
var CW_UBER_DEC_BONUS_ = [[/platinum/i, 20]];

/** Pure: Uber Cash (monthly, used by any ride) — not the Uber One membership credit, which posts as its own credit. */
function cwIsUberCash_(p) { return /uber/i.test(p.perk || '') && !/uber one/i.test(p.perk || ''); }

/** Pure: the December Uber Cash bonus for this perk in month m ('yyyy-MM' or '-12'), else 0. */
function cwUberDec_(p, m) {
  if (!cwIsUberCash_(p) || String(m).slice(-2) !== '12') return 0;
  var b = CW_UBER_DEC_BONUS_.filter(function(x) { return x[0].test(p.cardName || ''); })[0];
  return b ? b[1] : 0;
}

/** Pure: how many times a year a perk comes round (0 = no yearly value: Standing, every N years). */
function cwPerYear_(freq) {
  var f = String(freq || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (f === 'monthly') return 12;
  if (f === 'quarterly') return 4;
  if (f === 'semiannual') return 2;
  if (f === 'annual') return 1;
  return 0;
}

/** Pure: the Perk Uses period for a perk used on an ISO date (same keys as cardPerkPeriodKey_). */
function cwPeriod_(freq, iso) {
  var f = String(freq || '').toLowerCase().replace(/[^a-z0-9]/g, ''), y = iso.slice(0, 4), m = Number(iso.slice(5, 7));
  if (f === 'standing') return 'standing';
  if (/^every\d+years?$/.test(f)) return iso.slice(0, 10);
  if (f === 'annual') return y;
  if (f === 'semiannual') return y + '-H' + (m <= 6 ? 1 : 2);
  if (f === 'quarterly') return y + '-Q' + (Math.floor((m - 1) / 3) + 1);
  return iso.slice(0, 7);
}

/** Pure: the card (from the perks list) an account belongs to, by its distinctive word. AMEX only for now. */
function cwCardFor_(account, cardNames) {
  var a = String(account || '');
  if (!/^amex/i.test(a)) return '';
  var words = ['Platinum', 'Gold', 'Green', 'Blue Cash'];
  for (var i = 0; i < words.length; i++) {
    if (a.toLowerCase().indexOf(words[i].toLowerCase()) === -1) continue;
    for (var j = 0; j < cardNames.length; j++) if (/amex/i.test(cardNames[j]) && cardNames[j].toLowerCase().indexOf(words[i].toLowerCase()) !== -1) return cardNames[j];
  }
  return '';
}

/** Pure: the bank key of a line. */
/**
 * Pure: the calendar day a sheet date cell means, whatever time zone it was read in. A date cell is
 * midnight somewhere within ±12 hours of GMT, so the nearest GMT midnight is that day. Formatting in the
 * script's or the sheet's zone put every credit a day early (Dec 30).
 */
function cwDay_(d) { return new Date(Math.round(d.getTime() / 864e5) * 864e5).toISOString().slice(0, 10); }

function cwKey_(t) { return String(t.date) + '|' + String(t.desc || '').trim() + '|' + Number(t.amount).toFixed(2); }

/** Pure: days from one 'yyyy-MM-dd' to another. */
function cwDays_(a, b) { var p = function(d) { var m = String(d).split('-'); return Date.UTC(+m[0], +m[1] - 1, +m[2]); }; return Math.round((p(b) - p(a)) / 864e5); }

/**
 * Pure: the partner perk a plain "American Express" credit belongs to — a charge at one of that
 * perk's shops on the same card, on the credit's day or up to 8 weeks before. → the perk or null.
 */
function cwPartnerPerk_(credit, card, mine, tx, cardNames) {
  for (var i = 0; i < CW_PARTNERS_.length; i++) {
    var perk = mine.filter(function(p) { return CW_PARTNERS_[i][0].test(p.perk); })[0];
    if (!perk || Number(credit.amount) > (Number(perk.amount) || 0) + 0.5) continue;
    var shop = CW_PARTNERS_[i][1];
    var paid = (tx || []).some(function(c) {
      if (!(Number(c.amount) < 0) || !shop.test(c.desc || '') || cwCardFor_(c.account, cardNames) !== card) return false;
      var d = cwDays_(c.date, credit.date); return d >= 0 && d <= CW_PARTNER_DAYS_;
    });
    if (paid) return perk;
  }
  return null;
}

/**
 * Pure: imported rows VERA now knows better — a guess or an unassigned credit that the bank line
 * now names (e.g. a dining credit after a Grubhub order). → [{row, perkId, period}]
 */
function cwUpgrades_(proposals, uses, perks) {
  var freq = {}, byKey = {};
  (perks || []).forEach(function(p) { freq[p.id] = p.frequency; });
  (proposals || []).forEach(function(p) { if (p.how === 'named') byKey[p.key] = p; });
  return (uses || []).filter(function(u) { return (u.source === 'guess' || u.source === 'unassigned') && u.key && byKey[u.key]; })
    .map(function(u) { var p = byKey[u.key]; return { row: u.row, perkId: p.perkId, cardName: p.cardName, period: cwPeriod_(freq[p.perkId], p.date) }; });
}

/**
 * Pure: what the bank lines say about perks.
 * tx: [{date, account, desc, amount, category}]; perks: [{id, cardName, perk, amount, frequency}].
 * → [{key, date, cardName, amount, desc, perkId, how:'named'|'guess'|'uber'|'none'}]
 */
function cwProposals_(tx, perks) {
  var cardNames = [], out = [], twins = {};
  (perks || []).forEach(function(p) { if (cardNames.indexOf(p.cardName) === -1) cardNames.push(p.cardName); });
  var onCard = function(card) { return (perks || []).filter(function(p) { return p.cardName === card; }); };
  (tx || []).forEach(function(t) {
    if (!t.date || t.date < CW_FROM_ || !(Number(t.amount) > 0)) return;
    if (/credit card payment|transfer/i.test(t.category || '') || /payment|thank you|autopay|interest/i.test(t.desc || '')) return;
    var card = cwCardFor_(t.account, cardNames); if (!card) return;
    var mine = onCard(card), desc = String(t.desc || '').trim(), hit = null;
    for (var i = 0; i < CW_RULES_.length && !hit; i++) {
      if (!CW_RULES_[i][0].test(desc)) continue;
      hit = mine.filter(function(p) { return CW_RULES_[i][1].test(p.perk); })[0] || null;
    }
    var how = hit ? 'named' : 'none';
    if (!hit && /^american express$/i.test(desc)) {
      hit = cwPartnerPerk_(t, card, mine, tx, cardNames);
      if (hit) how = 'named';
    }
    if (!hit && /^american express$/i.test(desc)) {
      hit = mine.filter(function(p) { return cwPerYear_(p.frequency) + (/^every/i.test(p.frequency) ? 1 : 0) > 0 && Math.abs((Number(p.amount) || 0) - Number(t.amount)) < 0.5; })[0] || null;
      how = hit ? 'guess' : 'none';
    }
    if (how === 'none' && !/^american express$/i.test(desc)) return;   // a return at a shop, not a perk
    // Two identical bank lines (two $100 credits on one day) are two credits: the second gets "|2" so both are kept.
    var k = cwKey_(t); twins[k] = (twins[k] || 0) + 1; if (twins[k] > 1) k += '|' + twins[k];
    out.push({ key: k, date: t.date, cardName: card, amount: Number(t.amount), desc: desc, perkId: hit ? hit.id : '', how: how });
  });
  var uberPerks = (perks || []).filter(function(p) { return cwIsUberCash_(p) && /amex/i.test(p.cardName); }), seen = {};
  (tx || []).forEach(function(t) {
    if (!t.date || t.date < CW_FROM_ || !(Number(t.amount) < 0) || !/uber/i.test(t.desc || '')) return;
    var m = t.date.slice(0, 7);
    if (seen[m]) return; seen[m] = true;
    uberPerks.forEach(function(p) { out.push({ key: 'UBER|' + m + '|' + p.id, date: t.date, cardName: p.cardName, amount: (Number(p.amount) || 0) + cwUberDec_(p, m), desc: 'Uber ride this month', perkId: p.id, how: 'uber' }); });
  });
  return out;
}

/**
 * Pure: which proposals become new Perk Uses rows. uses: [{perkId, period, key}].
 * Skips a bank line already imported, and a perk already ticked for that period without a bank key.
 */
function cwNewRows_(proposals, uses, perks) {
  var keys = {}, ticked = {}, freq = {};
  (perks || []).forEach(function(p) { freq[p.id] = p.frequency; });
  (uses || []).forEach(function(u) { if (u.key) keys[u.key] = true; else if (u.perkId) ticked[u.perkId + '|' + u.period] = u.row || true; });
  return (proposals || []).filter(function(p) {
    if (keys[p.key]) return false;
    keys[p.key] = true; return true;
  }).map(function(p) {
    var period = p.perkId ? cwPeriod_(freq[p.perkId], p.date) : '', t = p.perkId ? ticked[p.perkId + '|' + period] : null, out =
      { date: p.date, perkId: p.perkId, cardName: p.cardName, amount: p.amount, period: period, source: p.how === 'none' ? 'unassigned' : p.how === 'named' ? 'bank' : p.how, key: p.key, desc: p.desc };
    // You ticked it by hand and the bank now shows it: the bank line takes the tick's place (one use, the real amount).
    if (t) { out.replaces = t; delete ticked[p.perkId + '|' + period]; }
    return out;
  });
}

/** Pure: Worth it? → 'ahead' (≥125% of the fee) / 'even' (75–125%) / 'behind'. */
function cwReading_(back, fee) { if (!fee) return ''; var r = back / fee; return r >= 1.25 ? 'ahead' : r >= 0.75 ? 'even' : 'behind'; }

/**
 * Pure: each card's year. cards: [{cardName, annualFee, feeMonth}]; perks (with skip); uses: [{date, perkId, cardName, amount, source, key, desc}].
 * → [{cardName, fee, feeMonth, back, reading, lines:[{perk, amount, count, guessed}], onTable:[{perk, amount}], uberNotSeen}]
 */
function cwWorth_(cards, perks, uses, year, todayIso) {
  var y = String(year), byId = {};
  (perks || []).forEach(function(p) { byId[p.id] = p; });
  var current = todayIso.slice(0, 4) === y, lastMonth = current ? Number(todayIso.slice(5, 7)) : 12;
  return (cards || []).filter(function(c) { return /amex/i.test(c.cardName) && (Number(c.annualFee) || 0) > 0; }).map(function(c) {
    var mine = (uses || []).filter(function(u) { return u.cardName === c.cardName && u.perkId && String(u.date).slice(0, 4) === y; });
    var lines = {}, back = 0;
    mine.forEach(function(u) {
      var p = byId[u.perkId], name = p ? p.perk : u.perkId;
      var l = lines[name] = lines[name] || { perk: name, amount: 0, count: 0, guessed: false };
      l.amount += Number(u.amount) || 0; l.count++; if (u.source === 'guess') l.guessed = true; back += Number(u.amount) || 0;
    });
    var onTable = (perks || []).filter(function(p) { return p.cardName === c.cardName && !p.skip && (Number(p.amount) || 0) > 0 && cwPerYear_(p.frequency) > 0; }).map(function(p) {
      var used = mine.filter(function(u) { return u.perkId === p.id; }).reduce(function(n, u) { return n + (Number(u.amount) || 0); }, 0);
      return { perk: p.perk, id: p.id, amount: Math.round(Math.max(0, (Number(p.amount) || 0) * cwPerYear_(p.frequency) + cwUberDec_(p, '-12') - used)) };
    }).filter(function(x) { return x.amount > 0; }).sort(function(a, b) { return b.amount - a.amount; });
    var uberIds = (perks || []).filter(function(p) { return p.cardName === c.cardName && cwIsUberCash_(p); }).map(function(p) { return p.id; }), uberMonths = {};
    mine.forEach(function(u) { if (uberIds.indexOf(u.perkId) !== -1) uberMonths[String(u.date).slice(0, 7)] = true; });
    var fee = Number(c.annualFee) || 0;
    return { cardName: c.cardName, fee: fee, feeMonth: c.feeMonth || '', back: Math.round(back), reading: cwReading_(back, fee),
      lines: Object.keys(lines).map(function(k) { var l = lines[k]; l.amount = Math.round(l.amount); return l; }).sort(function(a, b) { return b.amount - a.amount; }),
      onTable: onTable, uberNotSeen: uberIds.length ? lastMonth - Object.keys(uberMonths).length : 0 };
  });
}

// ---- sheet access ----

function cwCol_(sheet, header) {
  var w = Math.max(1, sheet.getLastColumn()), heads = sheet.getRange(1, 1, 1, w).getValues()[0].map(function(h) { return String(h).trim(); });
  var at = heads.indexOf(header);
  if (at !== -1) return at + 1;
  sheet.getRange(1, w + 1).setValue(header);
  return w + 1;
}

function cwPerks_() {
  var sh = getSpreadsheet().getSheetByName(TABS.CARD_PERKS);
  if (!sh || sh.getLastRow() < 2) return { sheet: sh, perks: [] };
  var skipCol = cwCol_(sh, CW_SKIP_HEADER_), w = sh.getLastColumn();
  var perks = sh.getRange(2, 1, sh.getLastRow() - 1, w).getValues().map(function(r, i) {
    return { row: i + 2, id: String(r[0] || '').trim(), cardName: String(r[1] || '').trim(), perk: String(r[2] || '').trim(), amount: parseFloat(String(r[3]).replace(/[$,]/g, '')) || 0,
      frequency: String(r[4] || '').trim(), skip: /^(yes|true|y|x)$/i.test(String(r[skipCol - 1] || '').trim()) };
  }).filter(function(p) { return p.id; });
  return { sheet: sh, perks: perks, skipCol: skipCol };
}

function cwUses_() {
  var sh = ensureSheet(getSpreadsheet(), TABS.PERK_USES, PERK_USE_HEADERS), tz = Session.getScriptTimeZone();
  var srcCol = cwCol_(sh, 'Source'), keyCol = cwCol_(sh, 'Bank Key'), descCol = cwCol_(sh, 'Bank Line');
  var w = sh.getLastColumn();
  var uses = sh.getLastRow() < 2 ? [] : sh.getRange(2, 1, sh.getLastRow() - 1, w).getValues().map(function(r, i) {
    var d = r[0] instanceof Date ? Utilities.formatDate(r[0], tz, 'yyyy-MM-dd') : String(r[0] || '').slice(0, 10);
    var per = r[4] instanceof Date ? Utilities.formatDate(r[4], tz, String(r[4].getDate()) === '1' ? 'yyyy-MM' : 'yyyy-MM-dd') : String(r[4] || '').trim();
    return { row: i + 2, date: d, perkId: String(r[1] || '').trim(), cardName: String(r[2] || '').trim(), amount: Number(r[3]) || 0, period: per,
      source: String(r[srcCol - 1] || '').trim(), key: String(r[keyCol - 1] || '').trim(), desc: String(r[descCol - 1] || '').trim() };
  });
  return { sheet: sh, uses: uses, srcCol: srcCol, keyCol: keyCol, descCol: descCol };
}

function cwBankLines_() {
  var id = veraSettingId_('TRANSACTIONS_SHEET_ID');
  if (!id) return null;
  return txReadRows_(SpreadsheetApp.openById(id)).map(function(r) {
    var d = r[0] instanceof Date ? cwDay_(r[0]) : String(r[0] || '').slice(0, 10);
    return { date: d, account: String(r[1] || '').trim(), desc: String(r[2] || '').trim(), category: String(r[3] || '').trim(), amount: parseFloat(String(r[5]).replace(/[$,]/g, '')) };
  });
}

/** Nightly + on demand: the new bank credits into Perk Uses. → {ok, added, guessed, unassigned} */
function importCardCredits_() {
  var bank = cwBankLines_();
  if (!bank) return { ok: true, added: 0, skipped: 'transactions sheet not linked' };
  var P = cwPerks_(), U = cwUses_();
  var props = cwProposals_(bank, P.perks), rows = cwNewRows_(props, U.uses, P.perks);
  var ups = cwUpgrades_(props, U.uses, P.perks);
  ups.forEach(function(u) { U.sheet.getRange(u.row, 2, 1, 2).setValues([[u.perkId, u.cardName]]); U.sheet.getRange(u.row, 5).setValue("'" + u.period); U.sheet.getRange(u.row, U.srcCol).setValue('bank'); });
  if (rows.length) {
    var w = Math.max(U.sheet.getLastColumn(), U.descCol);
    var line = function(r) { var a = new Array(w).fill(''); a[0] = r.date; a[1] = r.perkId; a[2] = r.cardName; a[3] = r.amount; a[4] = r.period ? "'" + r.period : ''; a[U.srcCol - 1] = r.source; a[U.keyCol - 1] = r.key; a[U.descCol - 1] = r.desc; return a; };
    rows.filter(function(r) { return typeof r.replaces === 'number'; }).forEach(function(r) { U.sheet.getRange(r.replaces, 1, 1, w).setValues([line(r)]); });
    var grid = rows.filter(function(r) { return typeof r.replaces !== 'number'; }).map(line);
    if (grid.length) U.sheet.getRange(U.sheet.getLastRow() + 1, 1, grid.length, w).setValues(grid);
  }
  return { ok: true, added: rows.length, upgraded: ups.length, replaced: rows.filter(function(r) { return typeof r.replaces === 'number'; }).length, guessed: rows.filter(function(r) { return r.source === 'guess'; }).length, unassigned: rows.filter(function(r) { return r.source === 'unassigned'; }).length };
}

/** GET card_worth&year= → {ok, year, cards, review:[guessed + unassigned credits], perks:[{id, cardName, perk}], hidden:[…]} */
function webCardWorth_(e) {
  var tz = Session.getScriptTimeZone(), today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var year = String((e && e.parameter && e.parameter.year) || today.slice(0, 4));
  var cards = (webGetCards_().cards || []).map(function(c) { return { cardName: c.cardName, annualFee: cvNum_(c.annualFee) || 0, feeMonth: c.feeMonth || '' }; });
  var P = cwPerks_(), U = cwUses_();
  var review = U.uses.filter(function(u) { return (u.source === 'guess' || u.source === 'unassigned') && u.date.slice(0, 4) === year; })
    .map(function(u) { var p = P.perks.filter(function(x) { return x.id === u.perkId; })[0]; return { key: u.key, date: u.date, cardName: u.cardName, amount: u.amount, desc: u.desc, perkId: u.perkId, perk: p ? p.perk : '', source: u.source }; });
  return { ok: true, year: year, cards: cwWorth_(cards, P.perks, U.uses, year, today), review: review,
    perks: P.perks.filter(function(p) { return /amex/i.test(p.cardName); }).map(function(p) { return { id: p.id, cardName: p.cardName, perk: p.perk, skip: p.skip }; }) };
}

/** POST card_worth_import → {ok, added, saved} */
function webCardWorthImport_() {
  var r = importCardCredits_();
  if (r.skipped) return Object.assign(r, { saved: 'The transactions sheet isn’t linked.' });
  var found = r.added ? 'Found ' + r.added + ' new credit' + (r.added === 1 ? '' : 's') + (r.replaced ? ', ' + r.replaced + ' in place of your ticks' : '') + (r.guessed + r.unassigned ? ' (' + (r.guessed + r.unassigned) + ' to check)' : '') : 'No new credits';
  var ups = r.upgraded ? '; ' + r.upgraded + ' earlier guess' + (r.upgraded === 1 ? '' : 'es') + ' now matched to a perk' : '';
  return Object.assign(r, { saved: found + ups + '.' });
}

/** POST card_worth_assign {key, perkId | 'notperk'} — confirms a guess, picks another perk, or says it isn't one. */
function webCardWorthAssign_(e) {
  var p = (e && e.parameter) || {}, U = cwUses_(), P = cwPerks_();
  var u = U.uses.filter(function(x) { return x.key && x.key === String(p.key || ''); })[0];
  if (!u) return { ok: false, error: 'That credit isn’t there any more.' };
  if (p.perkId === 'notperk') {
    U.sheet.getRange(u.row, 2).setValue(''); U.sheet.getRange(u.row, 5).setValue(''); U.sheet.getRange(u.row, U.srcCol).setValue('not a perk');
    return { ok: true, saved: 'Saved: $' + u.amount + ' on ' + u.date + ' isn’t a perk.' };
  }
  var perk = P.perks.filter(function(x) { return x.id === String(p.perkId || ''); })[0];
  if (!perk) return { ok: false, error: 'Pick one of the card’s perks.' };
  U.sheet.getRange(u.row, 2).setValue(perk.id); U.sheet.getRange(u.row, 3).setValue(perk.cardName);
  var period = cwPeriod_(perk.frequency, u.date);
  U.sheet.getRange(u.row, 5).setValue("'" + period); U.sheet.getRange(u.row, U.srcCol).setValue('confirmed');
  // Your own tick of the same perk for the same period is this credit: drop the tick, keep the bank line.
  var tick = U.uses.filter(function(x) { return x.row !== u.row && !x.key && x.perkId === perk.id && x.period === period; })[0];
  if (tick) U.sheet.deleteRow(tick.row);
  return { ok: true, saved: 'Saved: $' + u.amount + ' on ' + u.date + ' is the ' + perk.perk + (tick ? ' (it replaces your tick)' : '') + '.' };
}

/** POST card_perk_skip {perkId, skip:'1'|'0'} — "don't use" hides a perk from what's left on the table. */
function webCardPerkSkip_(e) {
  var p = (e && e.parameter) || {}, P = cwPerks_();
  var perk = P.perks.filter(function(x) { return x.id === String(p.perkId || ''); })[0];
  if (!perk) return { ok: false, error: 'That perk isn’t there any more.' };
  var on = String(p.skip) === '1';
  P.sheet.getRange(perk.row, P.skipCol).setValue(on ? 'Yes' : '');
  return { ok: true, saved: on ? 'Hidden: ' + perk.perk + ' (you don’t use it).' : 'Showing ' + perk.perk + ' again.' };
}
