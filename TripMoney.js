// ============================================================
// VERA — TripMoney.js
// A trip's Money (#289): the budget lines (Trip Budget) and what was actually spent on them.
// ============================================================
//
// Spends (tab "Trip Spends"): what, when, how much, on which budget line (or Not planned), who paid,
// how it splits, and in which currency. A line's spent amount is no longer typed: it's what the
// line already had (a booking total TripActuals.js wrote from the itinerary, or an Actual typed
// before #289) plus its spends. That earlier amount shows as one entry on the line, paid by Us
// unless set otherwise.
//
// People (tab "Trip Money", one row a trip): who's on it and in which household (Ahmed and
// Victoria are "Us"), the trip's currency, the default split, and the paybacks marked paid.
//   - By household (the default): one transfer between households ("Us → Mom & Dad $186").
//     You and Victoria are one household, so never an IOU between you.
//   - Everyone: each person's paid, share and balance, for a look; paying back stays by household.
// A spend splits By household (equal per household), Per person, or Just us (the payer's own).
//
// Currency: one per trip. A spend typed in it is converted to dollars at that day's rate (the free
// ECB rates service, no key), and the rate is kept with the spend. Lines and totals stay in dollars.
// Receipts: the photo reader (PhotoRead.js) reads the place, total, currency and date; nothing is
// saved until the form is.
// Victoria (lite) sees the money and adds spends; lines, people and settle-up are Ahmed's.
// Every save says what happened (#293).
// ============================================================

var TM_SPENDS_TAB_ = 'Trip Spends';
var TM_SPENDS_HEADERS_ = ['ID', 'Trip Key', 'Trip ID', 'Date', 'What', 'Line ID', 'Amount', 'Local Amount', 'Currency', 'Rate', 'Paid By', 'Split', 'Receipt', 'Source', 'Added By', 'Added'];
var TM_TRIPS_TAB_ = 'Trip Money';
var TM_TRIPS_HEADERS_ = ['Trip Key', 'Trip ID', 'Currency', 'People', 'Default Split', 'Payments', 'Line Payers', 'Updated'];
var TM_SPLITS_ = ['household', 'person', 'us'];
var TM_US_ = 'Us';
var TM_DEFAULT_PEOPLE_ = [{ name: 'Ahmed', household: 'Us' }, { name: 'Victoria', household: 'Us' }];

// ---- pure ------------------------------------------------------------------------------------
function tmText_(v) { return String(v == null ? '' : v).trim(); }
function tmNum_(v) { var n = Number(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')); return isFinite(n) ? n : NaN; }
function tmMoney_(n) { var r = Math.round(Math.abs(n) * 100) / 100; return (n < 0 ? '−' : '') + '$' + (r % 1 ? r.toFixed(2) : String(r)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
function tmRound_(n) { return Math.round(n * 100) / 100; }
function tmYmd_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var s = tmText_(v); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '';
}
function tmJson_(v, d) { try { var x = JSON.parse(tmText_(v) || 'null'); return x == null ? d : x; } catch (e) { return d; } }
function tmSplit_(v) { var s = tmText_(v).toLowerCase(); return TM_SPLITS_.indexOf(s) !== -1 ? s : ''; }
function tmCur_(v) { var s = tmText_(v).toUpperCase(); return /^[A-Z]{3}$/.test(s) ? s : ''; }

/** Pure: the people, cleaned: names unique, each with a household; Ahmed and Victoria always in Us. */
function tmPeople_(list) {
  var out = [], seen = {};
  (Array.isArray(list) && list.length ? list : TM_DEFAULT_PEOPLE_).forEach(function(p) {
    var n = tmText_(p && p.name).slice(0, 40), hh = tmText_(p && p.household).slice(0, 40) || TM_US_;
    if (!n || seen[n.toLowerCase()]) return;
    if (n === 'Ahmed' || n === 'Victoria') hh = TM_US_;
    seen[n.toLowerCase()] = true; out.push({ name: n, household: hh });
  });
  TM_DEFAULT_PEOPLE_.forEach(function(p) { if (!seen[p.name.toLowerCase()]) out.unshift({ name: p.name, household: TM_US_ }); });
  return out;
}
function tmHouseholds_(people) { var h = []; people.forEach(function(p) { if (h.indexOf(p.household) === -1) h.push(p.household); }); return h; }
function tmHouseholdOf_(people, name) { var p = people.filter(function(x) { return x.name === name; })[0]; return p ? p.household : TM_US_; }

/**
 * Pure: who owes whom. entries: [{amount, paidBy, split}]; payments: [{from, to, amount}] (households).
 * → {households: [{name, paid, share, balance}], persons: [{name, household, paid, share, balance}], transfers: [{from, to, amount}]}
 * balance = paid − share (+ what it paid back, − what it was paid back). Transfers settle the balances.
 */
function tmSettle_(entries, people, payments) {
  var hh = tmHouseholds_(people), H = {}, P = {};
  hh.forEach(function(h) { H[h] = { name: h, paid: 0, share: 0 }; });
  people.forEach(function(p) { P[p.name] = { name: p.name, household: p.household, paid: 0, share: 0 }; });
  var members = function(h) { return people.filter(function(p) { return p.household === h; }); };
  (entries || []).forEach(function(e) {
    var a = Number(e.amount) || 0; if (!a) return;
    var payer = P[e.paidBy] ? e.paidBy : people[0].name, ph = tmHouseholdOf_(people, payer), split = tmSplit_(e.split) || 'household';
    H[ph].paid += a; P[payer].paid += a;
    if (split === 'us' || hh.length === 1) {
      H[ph].share += a; var ms = members(ph); ms.forEach(function(m) { P[m.name].share += a / ms.length; });
    } else if (split === 'person') {
      people.forEach(function(p) { P[p.name].share += a / people.length; H[p.household].share += a / people.length; });
    } else {
      hh.forEach(function(h) { H[h].share += a / hh.length; var ms = members(h); ms.forEach(function(m) { P[m.name].share += a / hh.length / ms.length; }); });
    }
  });
  (payments || []).forEach(function(x) { var a = Number(x.amount) || 0; if (H[x.from]) H[x.from].paid += a; if (H[x.to]) H[x.to].paid -= a; });
  var households = hh.map(function(h) { var o = H[h]; return { name: h, paid: tmRound_(o.paid), share: tmRound_(o.share), balance: tmRound_(o.paid - o.share) }; });
  var persons = people.map(function(p) { var o = P[p.name]; return { name: p.name, household: p.household, paid: tmRound_(o.paid), share: tmRound_(o.share), balance: tmRound_(o.paid - o.share) }; });
  var owe = households.filter(function(x) { return x.balance < -0.004; }).map(function(x) { return { name: x.name, left: -x.balance }; }).sort(function(a, b) { return b.left - a.left; });
  var get = households.filter(function(x) { return x.balance > 0.004; }).map(function(x) { return { name: x.name, left: x.balance }; }).sort(function(a, b) { return b.left - a.left; });
  var transfers = [], i = 0, j = 0;
  while (i < owe.length && j < get.length) {
    var amt = tmRound_(Math.min(owe[i].left, get[j].left));
    if (amt >= 0.01) transfers.push({ from: owe[i].name, to: get[j].name, amount: amt });
    owe[i].left -= amt; get[j].left -= amt;
    if (owe[i].left < 0.005) i++; if (get[j].left < 0.005) j++;
  }
  return { households: households, persons: persons, transfers: transfers };
}

/** Pure: a spend from the screen, checked and converted. → {spend} | {error} */
function tmCleanSpend_(s, ctx) {
  s = s || {}; ctx = ctx || {};
  var what = tmText_(s.what).slice(0, 120), cur = tmCur_(s.currency) || 'USD', date = tmYmd_(s.date) || ctx.today;
  if (!what) return { error: 'Say what it was for.' };
  if (/^[=+@]/.test(what)) return { error: 'It can’t start with =, + or @.' };
  var local = tmNum_(s.amount);
  if (!(local > 0) || local > 1e6) return { error: 'Give the amount.' };
  var rate = 1;
  if (cur !== 'USD') { rate = Number(ctx.rate) || 0; if (!(rate > 0)) return { error: 'VERA couldn’t find the ' + cur + ' rate for that day. Type the amount in dollars instead.' }; }
  var paidBy = tmText_(s.paidBy) || ctx.who || 'Ahmed';
  if (ctx.people && !ctx.people.some(function(p) { return p.name === paidBy; })) return { error: 'Pick who paid from the trip’s people.' };
  var line = tmText_(s.lineId);
  if (line && ctx.lineIds && ctx.lineIds.indexOf(line) === -1) line = '';
  return { spend: { id: tmText_(s.id), date: date, what: what, lineId: line, amount: tmRound_(local * rate), local: cur === 'USD' ? '' : tmRound_(local), currency: cur === 'USD' ? '' : cur,
    rate: cur === 'USD' ? '' : rate, paidBy: paidBy, split: tmSplit_(s.split) || ctx.defaultSplit || 'household', receipt: tmText_(s.receipt).slice(0, 300), source: tmText_(s.source) === 'receipt' ? 'receipt' : 'manual' } };
}

/** Pure: a receipt's text → {what, amount, currency, date} (the plain reader, without AI). */
function tmReadReceiptText_(text, today) {
  var lines = String(text || '').split(/\r?\n/).map(function(l) { return l.trim(); }).filter(Boolean);
  var cur = /€|\bEUR\b/i.test(text) ? 'EUR' : /£|\bGBP\b/i.test(text) ? 'GBP' : /\bMXN\b|\bMX\$/i.test(text) ? 'MXN' : /\bCAD\b/i.test(text) ? 'CAD' : '';
  var amount = null;
  for (var i = lines.length - 1; i >= 0 && amount == null; i--) {
    if (!/total|totaal|gesamt|importe|montant|amount due|balance due/i.test(lines[i]) || /sub\s*-?total/i.test(lines[i])) continue;
    var m = lines[i].replace(/(\d)[.\s](\d{3})(?=[,.]\d{2}\b)/g, '$1$2').match(/(\d+)[.,](\d{2})(?!\d)/g);
    if (m) amount = Number(m[m.length - 1].replace(',', '.'));
  }
  var d = String(text || '').match(/\b(20\d{2})[-\/.](\d{1,2})[-\/.](\d{1,2})\b/) || null, date = '';
  if (d) date = d[1] + '-' + String(+d[2]).padStart(2, '0') + '-' + String(+d[3]).padStart(2, '0');
  else { var e = String(text || '').match(/\b(\d{1,2})[\/.](\d{1,2})[\/.](20\d{2})\b/); if (e) date = e[3] + '-' + String(+e[2]).padStart(2, '0') + '-' + String(+e[1]).padStart(2, '0'); }
  var place = lines.filter(function(l) { return /[A-Za-z]{3}/.test(l) && !/receipt|invoice|tax|vat|tel|www|http|@/i.test(l); })[0] || '';
  return amount == null ? null : { what: place.slice(0, 60), amount: amount, currency: cur, date: date || today };
}

// ---- the sheets and the rate -----------------------------------------------------------------
function tmSpendsSheet_() { return tiSchema_(ensureSheet(getSpreadsheet(), TM_SPENDS_TAB_, TM_SPENDS_HEADERS_), TM_SPENDS_HEADERS_); }
function tmTripsSheet_() { return tiSchema_(ensureSheet(getSpreadsheet(), TM_TRIPS_TAB_, TM_TRIPS_HEADERS_), TM_TRIPS_HEADERS_); }
function tmRows_(sh) {
  var last = sh.getLastRow(); if (last < 2) return [];
  var hd = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(tmText_);
  return sh.getRange(2, 1, last - 1, hd.length).getValues().map(function(r, i) { var o = { _row: i + 2 }; hd.forEach(function(h, j) { if (h) o[h] = r[j]; }); return o; });
}
function tmToday_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function tmViewer_() { return (typeof _veraWho_ !== 'undefined' && _veraWho_ && _veraWho_.name) ? String(_veraWho_.name) : 'Ahmed'; }
function tmIsOwner_() { return typeof _veraWho_ === 'undefined' || !_veraWho_ || !!_veraWho_.owner; }
function tmIsTrip_(row, tripKey, tripId) {
  if (typeof tripRowIs_ === 'function') return tripRowIs_(row['Trip Key'], row['Trip ID'], tripKey);
  return tmText_(row['Trip Key']) === tripKey || (!!tripId && tmText_(row['Trip ID']) === tripId);
}

/** That day's rate for a currency in dollars (ECB, kept once fetched), or 0. */
function tmRate_(cur, iso) {
  if (!cur || cur === 'USD') return 1;
  var key = 'FX|' + cur + '|' + iso;
  try { var kept = Number(veraStoreGet_(key)); if (kept > 0) return kept; } catch (e) {}
  try {
    var day = iso > tmToday_() ? 'latest' : iso;
    var res = UrlFetchApp.fetch('https://api.frankfurter.app/' + day + '?from=' + cur + '&to=USD', { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return 0;
    var r = Number((JSON.parse(res.getContentText()).rates || {}).USD) || 0;
    if (r > 0 && day !== 'latest') veraStoreSet_(key, String(r));
    return r;
  } catch (e) { Logger.log('tmRate_: ' + e.message); return 0; }
}

/** The trip's money settings row (or the defaults). */
function tmTrip_(tripKey, tripId) {
  var row = tmRows_(tmTripsSheet_()).filter(function(r) { return tmIsTrip_(r, tripKey, tripId); })[0] || null;
  return { row: row, currency: tmCur_(row && row.Currency), people: tmPeople_(tmJson_(row && row.People, [])), defaultSplit: tmSplit_(row && row['Default Split']) || 'household',
    payments: tmJson_(row && row.Payments, []), linePayers: tmJson_(row && row['Line Payers'], {}) };
}
function tmTripWrite_(tripKey, tripId, t) {
  var sh = tmTripsSheet_(), row = tmRows_(sh).filter(function(r) { return tmIsTrip_(r, tripKey, tripId); })[0];
  var vals = [tripKey, tripId || '', t.currency || '', JSON.stringify(t.people), t.defaultSplit, JSON.stringify(t.payments || []), JSON.stringify(t.linePayers || {}), tmToday_()];
  if (row) sh.getRange(row._row, 1, 1, vals.length).setValues([vals]); else sh.appendRow(vals);
}

/** The trip's budget lines, as Money shows them. */
function tmLines_(tripKey) {
  var sheet = getSpreadsheet().getSheetByName(TABS.TRIP_BUDGET);
  if (!sheet || sheet.getLastRow() < 2) return [];
  var rows = sheet.getDataRange().getValues(), hd = rows[0];
  return rows.slice(1).map(function(r) { var o = {}; hd.forEach(function(h, i) { o[h] = r[i]; }); return o; })
    .filter(function(o) { return o.ID && (typeof tripRowIs_ === 'function' ? tripRowIs_(o['Trip Key'], o['Trip ID'], tripKey) : tmText_(o['Trip Key']) === tripKey); })
    .map(function(o) {
      var base = Number(o.Actual) || 0, fromItin = String(o.Notes || '').indexOf(typeof TRIP_ACTUALS_NOTE_ !== 'undefined' ? TRIP_ACTUALS_NOTE_ : 'VERA: from ') === 0;
      return { id: tmText_(o.ID), category: tmText_(o.Category), label: tmText_(o.Label) || tmText_(o.Category), budgeted: Number(o.Budgeted) || 0, base: base, baseKind: base ? (fromItin ? 'itinerary' : 'typed') : '', notes: tmText_(o.Notes) };
    });
}
function tmSpends_(tripKey, tripId) {
  return tmRows_(tmSpendsSheet_()).filter(function(r) { return r.ID && tmIsTrip_(r, tripKey, tripId); }).map(function(r) {
    return { id: tmText_(r.ID), date: tmYmd_(r.Date), what: tmText_(r.What), lineId: tmText_(r['Line ID']), amount: Number(r.Amount) || 0, local: r['Local Amount'] === '' ? '' : Number(r['Local Amount']) || '',
      currency: tmCur_(r.Currency), rate: Number(r.Rate) || '', paidBy: tmText_(r['Paid By']) || 'Ahmed', split: tmSplit_(r.Split) || 'household', receipt: tmText_(r.Receipt), source: tmText_(r.Source), addedBy: tmText_(r['Added By']) };
  }).sort(function(a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
}
/** Pure: what settles: each spend, and each line's earlier amount (paid by Us unless set on the line). */
function tmEntries_(lines, spends, linePayers, people) {
  var out = spends.map(function(s) { return { amount: s.amount, paidBy: s.paidBy, split: s.split }; });
  lines.forEach(function(l) { if (!l.base) return; var lp = (linePayers || {})[l.id] || {}; out.push({ amount: l.base, paidBy: lp.paidBy || people[0].name, split: lp.split || 'household' }); });
  return out;
}

/** For webGetTripBudget_: a trip's spends total, so its summary counts them. */
function tmSpendsTotal_(tripKey, tripId) { try { return tmSpends_(tripKey, tripId).reduce(function(t, s) { return t + s.amount; }, 0); } catch (e) { return 0; } }

// ---- routes --------------------------------------------------------------------------------
/** GET trip_money { tripKey, tripId, start, end } — the Money view. */
function webTripMoney_(e) {
  var p = (e && e.parameter) || {}, tripKey = tmText_(p.tripKey), tripId = tmText_(p.tripId);
  if (!tripKey) return { ok: false, error: 'tripKey required' };
  try { if (typeof tripActualsOnView_ === 'function') tripActualsOnView_(tripKey, tripId); } catch (err) {}
  var t = tmTrip_(tripKey, tripId), lines = tmLines_(tripKey), spends = tmSpends_(tripKey, tripId), start = tmYmd_(p.start);
  var meta = {}; try { meta = webGetTripMeta_(e) || {}; } catch (err) {}
  var byLine = {}; spends.forEach(function(s) { (byLine[s.lineId] = byLine[s.lineId] || []).push(s); });
  var ids = lines.map(function(l) { return l.id; });
  var outLines = lines.map(function(l) {
    var ss = byLine[l.id] || [], spent = tmRound_(l.base + ss.reduce(function(a, s) { return a + s.amount; }, 0));
    return Object.assign({}, l, { spent: spent, left: tmRound_(l.budgeted - spent), spends: ss, payer: (t.linePayers || {})[l.id] || null });
  });
  var loose = spends.filter(function(s) { return !s.lineId || ids.indexOf(s.lineId) === -1; });
  var base = lines.reduce(function(a, l) { return a + l.base; }, 0), total = tmRound_(base + spends.reduce(function(a, s) { return a + s.amount; }, 0));
  var before = tmRound_(base + spends.filter(function(s) { return start && s.date < start; }).reduce(function(a, s) { return a + s.amount; }, 0));
  var budget = Number(meta.tripBudget) || lines.reduce(function(a, l) { return a + l.budgeted; }, 0);
  var hh = tmHouseholds_(t.people), settle = tmSettle_(tmEntries_(lines, spends, t.linePayers, t.people), t.people, t.payments);
  return { ok: true, tripKey: tripKey, owner: tmIsOwner_(), who: tmViewer_(), canAdd: true, currency: t.currency, people: t.people, households: hh, defaultSplit: t.defaultSplit,
    lines: outLines, notPlanned: loose, totals: { budget: budget, spent: total, left: tmRound_(budget - total), before: before, during: tmRound_(total - before) },
    shared: hh.length > 1, settle: settle, payments: t.payments };
}

/** POST trip_money_spend { tripKey, tripId, spend } — adds (or edits) a spend; says where it went. */
function webTripMoneySpend_(body) {
  var b = body || {}, tripKey = tmText_(b.tripKey), tripId = tmText_(b.tripId), who = tmViewer_(), owner = tmIsOwner_();
  if (!tripKey) return { ok: false, error: 'tripKey required' };
  var t = tmTrip_(tripKey, tripId), lines = tmLines_(tripKey), raw = b.spend || {}, today = tmToday_();
  var cur = tmCur_(raw.currency) || 'USD', date = tmYmd_(raw.date) || today;
  var c = tmCleanSpend_(raw, { today: today, who: who, people: t.people, defaultSplit: t.defaultSplit, lineIds: lines.map(function(l) { return l.id; }), rate: cur === 'USD' ? 1 : tmRate_(cur, date) });
  if (c.error) return { ok: false, error: c.error };
  var s = c.spend, sh = tmSpendsSheet_(), rows = tmRows_(sh), old = s.id ? rows.filter(function(r) { return tmText_(r.ID) === s.id; })[0] : null;
  if (s.id && !old) return { ok: false, error: 'That spend is gone.' };
  if (old && !owner && tmText_(old['Added By']) !== who) return { ok: false, error: 'Only Ahmed changes a spend someone else added.' };
  if (!s.id) {
    var taken = {}; rows.forEach(function(r) { taken[tmText_(r.ID)] = true; });
    var base = 'SPEND-' + today.replace(/-/g, '') + '-' + String(Date.now()).slice(-5) + (typeof veraIdTail_ === 'function' ? veraIdTail_('') : ''), n = 0;
    s.id = base; while (taken[s.id]) s.id = base + '-' + (++n);   // never another spend's id
  }
  var vals = [s.id, tripKey, tripId, s.date, s.what, s.lineId, s.amount, s.local, s.currency, s.rate, s.paidBy, s.split, s.receipt, s.source, old ? tmText_(old['Added By']) : who, old ? tmYmd_(old.Added) : today];
  tiLocked_(function() { if (old) sh.getRange(old._row, 1, 1, vals.length).setValues([vals]); else sh.appendRow(vals); return true; });
  var view = webTripMoney_({ parameter: { tripKey: tripKey, tripId: tripId } });
  var line = view.lines.filter(function(l) { return l.id === s.lineId; })[0];
  var said = (old ? 'Changed it: ' : 'Added ') + (s.currency ? s.local + ' ' + s.currency + ' (' + tmMoney_(s.amount) + ')' : tmMoney_(s.amount)) + ' to ' + (line ? line.label : 'Not planned');
  if (line && line.budgeted) said += ' · ' + (line.left >= 0 ? tmMoney_(line.left) + ' left on ' + line.label : tmMoney_(-line.left) + ' over on ' + line.label);
  if (view.shared && view.settle.transfers.length) said += ' · ' + view.settle.transfers.map(function(x) { return x.from + ' → ' + x.to + ' ' + tmMoney_(x.amount); }).join(', ');
  return { ok: true, id: s.id, message: said + '.', view: view };
}

/** POST trip_money_spend_delete { id } — Undo, or remove. */
function webTripMoneySpendDelete_(body) {
  var id = tmText_((body || {}).id), who = tmViewer_(), sh = tmSpendsSheet_(), row = tmRows_(sh).filter(function(r) { return tmText_(r.ID) === id; })[0];
  if (!row) return { ok: false, error: 'That spend is gone.' };
  if (!tmIsOwner_() && tmText_(row['Added By']) !== who) return { ok: false, error: 'Only Ahmed removes a spend someone else added.' };
  tiLocked_(function() { sh.deleteRow(row._row); return true; });
  return { ok: true, message: 'Removed “' + tmText_(row.What) + '” (' + tmMoney_(Number(row.Amount) || 0) + ').' };
}

/** POST trip_money_settings { tripKey, tripId, currency, people, defaultSplit } — Ahmed's. */
function webTripMoneySettings_(body) {
  if (!tmIsOwner_()) return { ok: false, error: 'The trip’s people and currency are Ahmed’s to set.' };
  var b = body || {}, tripKey = tmText_(b.tripKey), tripId = tmText_(b.tripId);
  if (!tripKey) return { ok: false, error: 'tripKey required' };
  var t = tmTrip_(tripKey, tripId);
  if ('currency' in b) { var cur = tmText_(b.currency) ? tmCur_(b.currency) : ''; if (tmText_(b.currency) && !cur) return { ok: false, error: 'A currency is three letters, like EUR.' }; t.currency = cur === 'USD' ? '' : cur; }
  if ('people' in b) t.people = tmPeople_(b.people);
  if ('defaultSplit' in b) t.defaultSplit = tmSplit_(b.defaultSplit) || 'household';
  tiLocked_(function() { tmTripWrite_(tripKey, tripId, t); return true; });
  var hh = tmHouseholds_(t.people);
  return { ok: true, message: 'Saved: ' + t.people.length + ' people in ' + hh.length + ' household' + (hh.length === 1 ? '' : 's') + (t.currency ? ', spends in ' + t.currency : ', spends in dollars') + '.' };
}

/** POST trip_money_line_payer { tripKey, tripId, lineId, paidBy, split } — who paid a line's booking total. */
function webTripMoneyLinePayer_(body) {
  if (!tmIsOwner_()) return { ok: false, error: 'Only Ahmed sets who paid a booking.' };
  var b = body || {}, tripKey = tmText_(b.tripKey), tripId = tmText_(b.tripId), t = tmTrip_(tripKey, tripId), line = tmText_(b.lineId);
  if (!t.people.some(function(p) { return p.name === tmText_(b.paidBy); })) return { ok: false, error: 'Pick who paid from the trip’s people.' };
  t.linePayers[line] = { paidBy: tmText_(b.paidBy), split: tmSplit_(b.split) || t.defaultSplit };
  tiLocked_(function() { tmTripWrite_(tripKey, tripId, t); return true; });
  return { ok: true, message: 'Saved: ' + tmText_(b.paidBy) + ' paid that.' };
}

/** POST trip_money_paid { tripKey, tripId, from, to, amount, how } — a payback marked paid. */
function webTripMoneyPaid_(body) {
  if (!tmIsOwner_()) return { ok: false, error: 'Only Ahmed marks a payback paid.' };
  var b = body || {}, tripKey = tmText_(b.tripKey), tripId = tmText_(b.tripId), t = tmTrip_(tripKey, tripId), hh = tmHouseholds_(t.people), amount = tmRound_(tmNum_(b.amount));
  if (hh.indexOf(tmText_(b.from)) === -1 || hh.indexOf(tmText_(b.to)) === -1 || !(amount > 0)) return { ok: false, error: 'That payback doesn’t match the trip’s households.' };
  t.payments.push({ from: tmText_(b.from), to: tmText_(b.to), amount: amount, date: tmToday_(), how: tmText_(b.how).slice(0, 40) });
  tiLocked_(function() { tmTripWrite_(tripKey, tripId, t); return true; });
  return { ok: true, message: 'Marked paid: ' + tmText_(b.from) + ' → ' + tmText_(b.to) + ' ' + tmMoney_(amount) + (tmText_(b.how) ? ' by ' + tmText_(b.how) : '') + ', today.' };
}

/** POST trip_money_receipt { imageBase64, imageMimeType } — reads a receipt; nothing is saved. */
function webTripMoneyReceipt_(body) {
  var b = body || {}, f = gcFileBlock_(b.imageBase64, b.imageMimeType), today = tmToday_();
  if (f.error) return { ok: false, error: f.error };
  var pr = prRead_('trip_receipt', {
    files: [{ b64: f.block.source.data, mime: f.block.source.media_type }],
    ai: function() {
      return veraAiFetch_('trip_receipt', { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        headers: { 'x-api-key': getApiKey(), 'anthropic-version': '2023-06-01' },
        payload: JSON.stringify({ model: CLAUDE_MODEL, max_tokens: 300, messages: [{ role: 'user', content: [f.block, { type: 'text', text:
          'This is a receipt. Return ONLY JSON: {"what":"the place, short","amount":number,"currency":"3-letter code","date":"YYYY-MM-DD"}. amount is the total paid, tip included. If no year is shown, assume the most recent date not after ' + today + '.' }] }] }) });
    },
    read: function(ocr) { var r = tmReadReceiptText_(ocr, today); return r ? { obj: r, unsure: ['what'] } : null; }
  });
  if (!pr.ok) return { ok: false, error: pr.code === 503 ? pr.error : 'VERA couldn’t read it. Type the amount instead.' };
  var x = pr.source === 'ai' ? tmJson_(String(pr.text).slice(String(pr.text).indexOf('{'), String(pr.text).lastIndexOf('}') + 1), null) : pr.obj;
  if (!x || !(tmNum_(x.amount) > 0)) return { ok: false, error: 'VERA couldn’t find a total on it. Type the amount instead.' };
  return { ok: true, read: { what: tmText_(x.what).slice(0, 60), amount: tmRound_(tmNum_(x.amount)), currency: tmCur_(x.currency), date: tmYmd_(x.date) || today },
    source: typeof prSourceLabel_ === 'function' ? prSourceLabel_(pr.source) : pr.source, message: 'Read from the photo. Check it, then save.' };
}
