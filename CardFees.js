// ============================================================
// VERA — CardFees.js
// Card annual fees on the Bills calendar.
//
// Each card's "Fee renews on" (Finances › Cards: the Fee Month cell, now holding a full date such as
// 2026-11-14; a month alone still works everywhere the month is read) becomes one yearly all-day
// series on the Bills calendar (Config bill_calendars, the entry named for bills: hrBillsName_), with
// no end date: "✦ 💳 Amex Gold annual fee · $325". Its text: the amount, the card, where to decide
// keep or downgrade. Only open cards with a fee above $0 and a full date get one; a card with only the
// month gets none until the day is set.
// A new date or fee rebuilds the series from the next renewal (VERA State CARD_FEE_SERIES: card id →
// series id + what it was made from, so only VERA's own series are ever changed). A card that closes,
// goes to $0 or loses its date has its series stop after today (past years stay); a deleted card's
// series goes. Runs nightly and right after a card is added, edited or deleted.
// ============================================================

var CF_STORE_KEY_ = 'CARD_FEE_SERIES';
var CF_MONTHS_ = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function cfText_(v) { return v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); }

/** Pure: the month and day a fee renews, from the Fee Month cell → {m, d} or null (a month alone is null). */
function cfMonthDay_(v) {
  var s = cfText_(v), x;
  if ((x = /^\d{4}-(\d{2})-(\d{2})/.exec(s)) || (x = /^(\d{1,2})-(\d{1,2})$/.exec(s))) {
    var m = +x[1], d = +x[2];
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) return { m: m, d: Math.min(d, [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]) };
  }
  return null;
}

/** Pure: "Nov 14". */
function cfNice_(md) { return md ? CF_MONTHS_[md.m - 1] + ' ' + md.d : ''; }

/** Pure: the next renewal on or after today (yyyy-MM-dd). */
function cfNext_(md, today) {
  var y = +today.slice(0, 4), d = y + '-' + String(md.m).padStart(2, '0') + '-' + String(md.d).padStart(2, '0');
  return d >= today ? d : (y + 1) + d.slice(4);
}

/** Pure: "$325" / "$95.50". */
function cfUsd_(n) { var x = Math.round(Number(n) * 100) / 100; return '$' + x.toLocaleString('en-US', { minimumFractionDigits: x % 1 ? 2 : 0, maximumFractionDigits: 2 }); }

/** Pure: is the card open? (Active Yes and no Closed month.) */
function cfOpen_(c) { return String(c.active || 'Yes').toLowerCase() !== 'no' && !cfText_(c.closed); }

/**
 * Pure: what one card should put on the Bills calendar.
 * → {want, why?, title, description, md, first, fee, sig}
 */
function cfPlan_(card, today) {
  var fee = Number(card.annualFee) || 0, md = cfMonthDay_(card.feeMonth);
  if (!cfOpen_(card)) return { want: false, why: 'the card is closed' };
  if (fee <= 0) return { want: false, why: 'it has no annual fee' };
  if (!md) return { want: false, why: cfText_(card.feeMonth) ? 'only the month is set: add the day' : 'no renewal date is set' };
  var name = cfText_(card.cardName) || 'Card', last4 = cfText_(card.last4);
  var title = '💳 ' + name + ' annual fee · ' + cfUsd_(fee);
  var description = ['Amount: ' + cfUsd_(fee), 'Card: ' + name + (last4 ? ' ••' + last4 : ''), 'Keep or downgrade: Finances › Cards'].join('\n');
  return { want: true, title: title, description: description, md: md, first: cfNext_(md, today), fee: fee, sig: [title, md.m, md.d].join('|') };
}

function cfStore_() { try { return JSON.parse(veraStoreGet_(CF_STORE_KEY_) || '{}') || {}; } catch (e) { return {}; } }

/** Stops a series after today (past years stay); one that hasn't started goes entirely. */
function cfEnd_(cal, rec, today) {
  if (!rec || !rec.id) return;
  if (!rec.first || rec.first > today) { hrDropSeries_(cal, rec.id); return; }   // HomeRent.js
  try {
    var s = cal.getEventSeriesById(rec.id);
    if (s) s.setRecurrence(CalendarApp.newRecurrence().addYearlyRule().until(new Date(today + 'T00:00:00')), new Date(rec.first + 'T12:00:00'));
  } catch (e) { Logger.log('cfEnd_: ' + e.message); }
}

/** The cards, as webGetCards_ reads them. */
// null when the Credit Cards tab can't be read, so a failed read is never taken for "every card deleted".
function cfCards_() { try { return (webGetCards_().cards || []); } catch (e) { Logger.log('cfCards_: ' + e.message); return null; } }

/**
 * Brings every card's fee series in line. Never throws.
 * → {ok, results: [{card, name, did: added|updated|kept|removed|skipped, why?, when, calendar}]}
 */
function cfSync_(cards) {
  try {
    cards = cards || cfCards_();
    if (!cards) return { ok: false, error: 'Credit Cards could not be read; fee events left as they are', results: [] };
    var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
    var store = cfStore_(), before = JSON.stringify(store), results = [], seen = {};
    var got = hrBillsCal_(), cal = got.cal, calName = cal ? cal.getName() : 'Bills';   // HomeRent.js
    cards.forEach(function(c) {
      var id = cfText_(c.id); if (!id) return;
      seen[id] = true;
      var plan = cfPlan_(c, today), rec = store[id], base = { card: id, name: cfText_(c.cardName), when: plan.md ? cfNice_(plan.md) : '', calendar: calName };
      if (!plan.want) {
        if (rec && cal) { cfEnd_(cal, rec, today); delete store[id]; results.push(Object.assign(base, { did: 'removed', why: plan.why })); }
        else results.push(Object.assign(base, { did: 'skipped', why: plan.why }));
        return;
      }
      if (!cal) { results.push(Object.assign(base, { did: 'skipped', why: got.why })); return; }
      var alive = false;
      if (rec && rec.id) { try { alive = !!cal.getEventSeriesById(rec.id); } catch (e) { alive = false; } }
      if (rec && alive && rec.sig === plan.sig) { results.push(Object.assign(base, { did: 'kept' })); return; }
      if (rec && alive) cfEnd_(cal, rec, today);
      var made = veraCreateSeries_('card_fee', { cal: cal, title: plan.title, day: new Date(plan.first + 'T12:00:00'), recurrence: CalendarApp.newRecurrence().addYearlyRule(), description: plan.description });
      store[id] = { id: made.id, sig: plan.sig, first: plan.first, name: base.name };
      results.push(Object.assign(base, { did: rec ? 'updated' : 'added' }));
    });
    // A card deleted from the tracker: its series goes.
    Object.keys(store).forEach(function(id) {
      if (seen[id] || !cal) return;
      hrDropSeries_(cal, store[id].id);
      results.push({ card: id, name: store[id].name || '', did: 'removed', why: 'the card was deleted', when: '', calendar: calName });
      delete store[id];
    });
    if (JSON.stringify(store) !== before) veraStoreSet_(CF_STORE_KEY_, JSON.stringify(store));
    return { ok: true, results: results };
  } catch (err) {
    Logger.log('cfSync_: ' + err.message);
    return { ok: false, error: err.message, results: [] };
  }
}

/** Pure: one card's result as words ('' when nothing changed). */
function cfWords_(r) {
  if (!r || r.did === 'kept') return '';
  if (r.did === 'added' || r.did === 'updated') return 'Its annual fee is on ' + r.calendar + ' every ' + r.when + '.';
  if (r.did === 'removed') return 'Its annual fee came off ' + r.calendar + (r.why ? ': ' + r.why : '') + '.';
  if (r.did === 'skipped' && /add the day/.test(r.why || '')) return 'Its fee isn’t on ' + r.calendar + ' yet: only the month is set, add the day.';
  if (r.did === 'skipped' && /calendar/.test(r.why || '')) return 'Its fee isn’t on the calendar: ' + r.why + '.';
  return '';
}

/** Syncs, then says what happened to one card's fee ('' when nothing changed). Matches by id, else by name. */
function cfSyncFor_(cardId, cardName) {
  var r = cfSync_();
  if (!r.ok) return 'The fee event wasn’t updated: ' + r.error;
  var hit = r.results.filter(function(x) { return (cardId && x.card === cardId) || (!cardId && cardName && x.name === cardName); })[0];
  return cfWords_(hit);
}

/** Nightly step. */
function cfNightly_() { var r = cfSync_(); Logger.log('cfNightly_: ' + r.results.filter(function(x) { return x.did !== 'kept' && x.did !== 'skipped'; }).map(function(x) { return x.name + ' ' + x.did; }).join('; ')); return r; }
