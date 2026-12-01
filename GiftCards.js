// ============================================================
// VERA — GiftCards.js
// Home Front › Savings › Gift cards: every gift card, bonus card, prepaid card and store credit you
// and Victoria hold, plus cards bought to give. For both of you.
//
//   Gift Cards   one row per card (this file owns it).
//
//   PRIVATE NUMBERS. The card number and PIN / CVV live only in the sheet. The page list carries
//   the last 4 digits; Show and Copy ask gc_reveal for one card at a time. Chat and flags only
//   ever say "••••4417".
//
//   WHO SEES WHAT. Both of you see every card, except one with "Hide From" set to the person
//   asking: a present for Victoria is hidden from her (on by default when it's for her).
//
//   BALANCE. Typed by hand (after checking the store's site), or "used $23.40" in Chat, which
//   takes it off. At $0 a card moves to Used up; nothing is deleted.
//
//   KINDS. Gift card · Bonus card (a promo card with a use-by date) · Prepaid (Visa / Amex, any
//   store) · Store credit (from a return).
//
//   TO GIVE. Holder "To give": a card bought as a present. Saving one with a person adds it to
//   People › Gift Ideas (with its price); "Given" marks that idea given (webGiftGiven_, Gifts.js).
//
//   EXPIRY. Optional. Flags 30 days and 7 days before (GC| flags); a card used up or given
//   clears its flags.
//
//   GMAIL. Each night, recent e-gift card emails ("You've received a gift card", claim codes) are
//   read by Claude; a real one waits in Needs you with Add it / Not a gift card. Never added alone.
//
//   NUDGES. gc_nudges: per store, the spendable balance (no numbers), for the grocery run, the
//   shopping list and Shopping › Which card. Finances are never touched: no Budget, no net worth.
//
// Two layers: pure (gcStoreKey_ … gcCompute_, gcFlags_, gcNudges_) and the sheet and routes.
// ============================================================

var GC_TAB_ = 'Gift Cards';
var GC_HEADERS_ = ['ID', 'Store', 'Kind', 'Number', 'PIN', 'Balance', 'Original', 'Expires', 'Holder', 'For', 'Occasion', 'Hide From',
  'Gift ID', 'Status', 'Checked', 'Balance URL', 'Source', 'Notes', 'Updated', 'Done On'];
var GC_KINDS_ = ['Gift card', 'Bonus card', 'Prepaid', 'Store credit'];
var GC_STATUS_ = ['Active', 'Used up', 'Given', 'Archived'];
var GC_FLAG_PREFIX_ = 'GC|';
var GC_EXPIRY_DAYS_ = [30, 7], GC_STALE_DAYS_ = 180, GC_SOON_DAYS_ = 30;
var GC_SCAN_MAX_ = 5;   // Claude reads at most this many new emails a night

// Well-known stores: the balance-check page.
var GC_KNOWN_ = [
  { name: 'Amazon', url: 'https://www.amazon.com/gc/balance' },
  { name: 'Target', url: 'https://www.target.com/guest/gift-card-balance' },
  { name: 'Starbucks', url: 'https://www.starbucks.com/gift' },
  { name: 'Costco', url: 'https://www.costco.com/shop-card-balance' },
  { name: 'Walmart', url: 'https://www.walmart.com/account/giftcards' },
  { name: 'Home Depot', url: 'https://www.homedepot.com/mycheckout/giftcard' },
  { name: 'Lowe\'s', url: 'https://www.lowes.com/l/shop/gift-cards' },
  { name: 'Best Buy', url: 'https://www.bestbuy.com/gift-card-balance' },
  { name: 'Macy\'s', url: 'https://www.macys.com/account/giftcard' },
  { name: 'Sephora', url: 'https://www.sephora.com/beauty/giftcards' },
  { name: 'Barnes & Noble', url: 'https://www.barnesandnoble.com/account/gift-card-balance' },
  { name: 'Apple', url: 'https://www.apple.com/shop/gift-cards' },
  { name: 'Whole Foods', url: 'https://www.amazon.com/gc/balance' },
  { name: 'REI', url: 'https://www.rei.com/gift-card/balance' },
  { name: 'Chipotle', url: 'https://www.chipotle.com/gift-cards' },
  { name: 'Uber', url: 'https://www.uber.com/gift-cards' },
  { name: 'DoorDash', url: 'https://www.doordash.com/gift-cards' },
  { name: 'Trader Joe\'s', url: 'https://www.traderjoes.com/home/gift-cards' },
  { name: 'Wegmans', url: 'https://www.wegmans.com/gift-cards' },
  { name: 'Visa prepaid', url: '' },
  { name: 'Amex prepaid', url: 'https://www.americanexpress.com/us/prepaid/gift-cards/balance' }
];

// ---- pure ------------------------------------------------------------------------------------

function gcText_(v) { return v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); }
function gcNum_(v) { if (typeof v === 'number') return isFinite(v) ? v : null; var s = gcText_(v).replace(/[$,\s]/g, ''); if (!s) return null; var n = parseFloat(s); return isNaN(n) ? null : n; }
function gcRound_(n) { return Math.round((Number(n) || 0) * 100) / 100; }
function gcMoney_(n) { return '$' + gcRound_(n).toFixed(2); }
function gcYmd_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var m = gcText_(v).match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[0] : '';
}
function gcDays_(fromIso, toIso) {
  var a = fromIso.split('-'), b = toIso.split('-');
  return Math.round((Date.UTC(+b[0], +b[1] - 1, +b[2]) - Date.UTC(+a[0], +a[1] - 1, +a[2])) / 86400000);
}
function gcAddDays_(iso, n) { var p = iso.split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n)); return d.toISOString().slice(0, 10); }

/** Pure: the digits and letters of a card number. */
function gcDigits_(num) { return gcText_(num).replace(/[^0-9a-z]/gi, ''); }
/** Pure: what the page and Chat show for a number: "••••4417", '' when none. */
function gcMask_(num) { var d = gcDigits_(num); return d ? '••••' + d.slice(-4).toUpperCase() : ''; }

/** Pure: a store name for matching: lower case, letters and digits only, no "'s", no "the". */
function gcStoreKey_(s) {
  return gcText_(s).toLowerCase().replace(/&/g, 'and').replace(/'s\b|’s\b/g, '').replace(/\b(the|inc|store|stores|supermarket|market)\b/g, '').replace(/[^a-z0-9]/g, '');
}
/** Pure: is this card for this store? Same key, or one starts with the other (4+ letters). */
function gcSameStore_(a, b) {
  var x = gcStoreKey_(a), y = gcStoreKey_(b);
  if (!x || !y) return false;
  if (x === y) return true;
  var s = x.length < y.length ? x : y, l = x.length < y.length ? y : x;
  return s.length >= 4 && l.indexOf(s) === 0;
}
function gcKnown_(store) { return GC_KNOWN_.filter(function(k) { return gcSameStore_(k.name, store); })[0] || null; }

/** Pure: can the person `viewer` see this card? Hidden only from the name in Hide From. */
function gcVisible_(card, viewer) {
  if (!card.hideFrom || !viewer) return true;
  return card.hideFrom.toLowerCase() !== String(viewer).toLowerCase();
}

/**
 * Pure: the page. rows: parsed cards; viewer: a name or ''; dismissed: keys; found: Gmail finds.
 * → { cards (spendable, ours), toGive, done (used up / given), totals, needs }.
 * A card's number never leaves here: each row carries `last4` only.
 */
function gcCompute_(rows, today, viewer, dismissed, found) {
  dismissed = dismissed || [];
  var seen = (rows || []).filter(function(r) { return r.status !== 'Archived' && gcVisible_(r, viewer); });
  var out = { cards: [], toGive: [], done: [], needs: [], totals: { balance: 0, count: 0, stores: 0, prepaid: 0, expiring: 0, expiringCount: 0, toGive: 0, toGiveCount: 0, soonest: null } };
  var stores = {};
  seen.forEach(function(r) {
    var c = { id: r.id, store: r.store, kind: r.kind, last4: gcMask_(r.number), hasPin: !!r.pin, pinLabel: r.kind === 'Prepaid' ? 'CVV' : 'PIN',
      balance: r.balance, original: r.original, expires: r.expires, holder: r.holder, forPerson: r.forPerson, occasion: r.occasion, hideFrom: r.hideFrom,
      giftId: r.giftId, status: r.status, checked: r.checked, balanceUrl: r.balanceUrl || ((gcKnown_(r.store) || {}).url || ''), source: r.source, notes: r.notes, doneOn: r.doneOn };
    c.daysLeft = c.expires ? gcDays_(today, c.expires) : null;
    c.expired = c.daysLeft != null && c.daysLeft < 0;
    c.stale = c.checked ? gcDays_(c.checked, today) > GC_STALE_DAYS_ : false;
    c.usedPct = c.original > 0 && c.balance != null ? Math.max(0, Math.min(100, Math.round((1 - c.balance / c.original) * 100))) : 0;
    if (r.status === 'Used up' || r.status === 'Given') { out.done.push(c); return; }
    if (r.holder === 'To give') {
      out.toGive.push(c); out.totals.toGive += c.balance || 0; out.totals.toGiveCount++;
    } else {
      out.cards.push(c); out.totals.balance += c.balance || 0; out.totals.count++;
      if (c.kind === 'Prepaid') out.totals.prepaid++;
      stores[gcStoreKey_(c.store)] = 1;
    }
    if (!c.expired && c.daysLeft != null && c.daysLeft <= GC_SOON_DAYS_ && (c.balance || 0) > 0) {
      out.totals.expiring += c.balance; out.totals.expiringCount++;
      if (!out.totals.soonest || c.expires < out.totals.soonest.expires) out.totals.soonest = { store: c.store, expires: c.expires, kind: c.kind };
      var k1 = 'exp|' + c.id + '|' + c.expires;
      if (dismissed.indexOf(k1) === -1) out.needs.push({ key: k1, sev: c.daysLeft <= 7 ? 'red' : 'amber', icon: '⏳', cardId: c.id,
        title: c.store + (c.kind === 'Bonus card' ? ' bonus card' : ' card') + ' ends in ' + c.daysLeft + ' day' + (c.daysLeft === 1 ? '' : 's'),
        detail: gcMoney_(c.balance) + ' left · use by ' + c.expires + '.', actions: ['used', 'balance'] });
    }
    if (c.stale && (c.balance || 0) > 0 && r.holder !== 'To give') {
      var k2 = 'stale|' + c.id + '|' + c.checked;
      if (dismissed.indexOf(k2) === -1) out.needs.push({ key: k2, sev: 'blue', icon: '?', cardId: c.id,
        title: c.store + ' balance last checked ' + Math.round(gcDays_(c.checked, today) / 30) + ' months ago',
        detail: 'It says ' + gcMoney_(c.balance) + '. Check it on the store’s site, then type what it shows.', actions: ['check', 'balance'] });
    }
  });
  (found || []).forEach(function(f) {
    var k = 'found|' + f.key;
    if (dismissed.indexOf(k) !== -1) return;
    out.needs.push({ key: k, sev: 'blue', icon: '@', foundKey: f.key,
      title: 'Found in Gmail: ' + (f.amount ? gcMoney_(f.amount) + ' ' : '') + f.store + ' ' + (f.kind === 'Store credit' ? 'store credit' : 'e-gift card'),
      detail: [f.from ? 'From ' + f.from : '', f.date || '', f.subject ? '“' + f.subject.slice(0, 80) + '”' : ''].filter(Boolean).join(' · '), actions: ['add', 'notcard'] });
  });
  var sevOrder = { red: 0, amber: 1, blue: 2 };
  out.needs.sort(function(a, b) { return (sevOrder[a.sev] - sevOrder[b.sev]); });
  out.cards.sort(function(a, b) { return a.store.localeCompare(b.store) || (b.balance || 0) - (a.balance || 0); });
  out.done.sort(function(a, b) { return (b.doneOn || '').localeCompare(a.doneOn || ''); });
  out.totals.balance = gcRound_(out.totals.balance); out.totals.toGive = gcRound_(out.totals.toGive); out.totals.expiring = gcRound_(out.totals.expiring);
  out.totals.stores = Object.keys(stores).length;
  return out;
}

/** Pure: GC| flags: each card with a balance ending in 30 days or less (30 days, then again at 7). */
function gcFlags_(rows, today) {
  var wanted = {};
  (rows || []).forEach(function(r) {
    if (r.status !== 'Active' || !r.expires || !((r.balance || 0) > 0)) return;
    var d = gcDays_(today, r.expires);
    if (d < 0 || d > GC_EXPIRY_DAYS_[0]) return;
    var stage = d <= GC_EXPIRY_DAYS_[1] ? '7' : '30';
    var whose = r.holder === 'To give' ? ' (to give' + (r.forPerson ? ' to ' + r.forPerson : '') + ')' : '';
    wanted[GC_FLAG_PREFIX_ + stage + '|' + r.id] = { flag: '🎁 ' + r.store + ' ' + (r.kind === 'Bonus card' ? 'bonus card' : 'gift card') + whose + ': ' + gcMoney_(r.balance) + ' ends ' + r.expires,
      reason: (d === 0 ? 'Today is the last day' : d + ' day' + (d === 1 ? '' : 's') + ' left') + ' to use it (' + gcMask_(r.number) + '). Home Front › Savings › Gift cards.', urgency: stage === '7' ? 'High' : 'Medium' };
  });
  return wanted;
}

/**
 * Pure: the store nudges. rows: parsed cards; viewer: name. → [{ store, key, balance, count, kind }]
 * for spendable cards (ours, active, money left, not expired), one per store; prepaid cards as
 * { anyStore: true }.
 */
function gcNudges_(rows, today, viewer) {
  var by = {}, out = [];
  (rows || []).forEach(function(r) {
    if (r.status !== 'Active' || r.holder === 'To give' || !gcVisible_(r, viewer) || !((r.balance || 0) > 0)) return;
    if (r.expires && gcDays_(today, r.expires) < 0) return;
    var k = r.kind === 'Prepaid' ? '*prepaid' : gcStoreKey_(r.store);
    if (!by[k]) { by[k] = { store: r.kind === 'Prepaid' ? 'Prepaid card' : r.store, key: k, balance: 0, count: 0, kind: r.kind, anyStore: r.kind === 'Prepaid', soonest: '' }; out.push(by[k]); }
    by[k].balance = gcRound_(by[k].balance + r.balance); by[k].count++;
    if (r.expires && (!by[k].soonest || r.expires < by[k].soonest)) by[k].soonest = r.expires;
  });
  return out.sort(function(a, b) { return b.balance - a.balance; });
}

/** Pure: the text of one Gmail message → is it worth asking Claude? (an e-gift card you received). */
function gcLooksLikeGift_(subject, body) {
  var t = (gcText_(subject) + ' ' + gcText_(body).slice(0, 4000)).toLowerCase();
  if (!/(gift ?card|e-?gift|egift|claim code|store credit|merchandise credit|redemption code)/.test(t)) return false;
  if (/(you'?ve|you have) (received|been sent|got)|sent you|here('s| is) your|your (e-?gift|gift card|store credit)|claim code|redeem/.test(t)) return true;
  return false;
}

// ---- sheet -----------------------------------------------------------------------------------

function gcToday_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function gcSheet_() { return tiSchema_(ensureSheet(getSpreadsheet(), GC_TAB_, GC_HEADERS_), GC_HEADERS_); }
function gcRow_(r) {
  var kind = GC_KINDS_.indexOf(gcText_(r[2])) !== -1 ? gcText_(r[2]) : 'Gift card';
  return { id: gcText_(r[0]), store: gcText_(r[1]), kind: kind, number: gcText_(r[3]), pin: gcText_(r[4]), balance: gcNum_(r[5]), original: gcNum_(r[6]),
    expires: gcYmd_(r[7]), holder: gcText_(r[8]), forPerson: gcText_(r[9]), occasion: gcText_(r[10]), hideFrom: gcText_(r[11]), giftId: gcText_(r[12]),
    status: GC_STATUS_.indexOf(gcText_(r[13])) !== -1 ? gcText_(r[13]) : 'Active', checked: gcYmd_(r[14]), balanceUrl: gcText_(r[15]), source: gcText_(r[16]),
    notes: gcText_(r[17]), updated: gcText_(r[18]), doneOn: gcYmd_(r[19]) };
}
function gcRows_() {
  var ss = getSpreadsheet();
  if (!ss.getSheetByName(GC_TAB_)) return [];
  return tiRows_(gcSheet_(), GC_HEADERS_.length).filter(function(r) { return gcText_(r[0]); }).map(gcRow_);
}
function gcState_() {
  var s = veraStateGet_('GIFTCARDS'), parse = function(k) { try { return JSON.parse(s[k] || '[]') || []; } catch (e) { return []; } };
  return { dismissed: parse('GC_DISMISSED'), found: parse('GC_FOUND'), seen: parse('GC_SEEN') };
}
/** The person asking ('' in the nightly run and Chat from the owner's own account). */
function gcViewer_() { try { return typeof _veraWho_ !== 'undefined' && _veraWho_ ? _veraWho_.name : ''; } catch (e) { return ''; } }
/** Everyone who can hold a card: the people VERA knows, else the two of you. */
function gcPeople_() {
  var names = [];
  try { if (typeof peopleRead_ === 'function') names = peopleRead_().people.map(function(p) { return gcText_(p.name); }).filter(Boolean); } catch (e) { names = []; }
  if (!names.length) { try { names = [peopleOwnerName_()]; } catch (e2) { names = []; } }
  if (!names.some(function(n) { return /^victoria$/i.test(n); })) names.push('Victoria');
  return names;
}

// ---- routes ------------------------------------------------------------------------------------

/** GET gift_cards → { ok, today, cards, toGive, done, totals, needs, kinds, people, known, viewer }. */
function webGetGiftCards_() {
  var today = gcToday_(), st = gcState_(), viewer = gcViewer_();
  var owner = typeof peopleOwnerOnly_ !== 'function' || !peopleOwnerOnly_();
  var c = gcCompute_(gcRows_(), today, viewer, st.dismissed, owner ? st.found : []);
  return { ok: true, today: today, cards: c.cards, toGive: c.toGive, done: c.done.slice(0, 30), totals: c.totals, needs: c.needs,
    kinds: GC_KINDS_, people: gcPeople_(), known: GC_KNOWN_.map(function(k) { return k.name; }), viewer: viewer };
}

/** GET gc_nudges → { ok, stores: [{ store, key, balance, count, kind, anyStore, soonest }] } — no numbers. */
function webGcNudges_() {
  return { ok: true, stores: gcNudges_(gcRows_(), gcToday_(), gcViewer_()) };
}

function gcBad_(v) { var s = gcText_(v); return /^[=+@-]/.test(s) && !/^-?\d/.test(s); }

/**
 * POST gc_save { id?, store, kind, number?, pin?, balance, original?, expires, holder, forPerson, occasion, hideFrom?, balanceUrl, notes, source? }
 * number / pin left out on an edit keep what's there. A new "To give" card for a person is added to Gift Ideas.
 */
function webGcSave_(body) {
  var b = body || {}, store = gcText_(b.store).slice(0, 60);
  if (!store) return { ok: false, error: 'Which store is the card for?' };
  var balance = gcNum_(b.balance);
  if (balance == null || balance < 0) return { ok: false, error: 'What’s the balance? Type it, like 25.00.' };
  var expires = gcText_(b.expires);
  if (expires && !/^\d{4}-\d{2}-\d{2}$/.test(expires)) return { ok: false, error: 'The expiry isn’t a date.' };
  var url = gcText_(b.balanceUrl); if (url && !/^https?:\/\//i.test(url)) return { ok: false, error: 'The balance link should start with https://' };
  if ([store, b.holder, b.forPerson, b.occasion, b.notes].some(gcBad_)) return { ok: false, error: 'A field can’t start with =, +, @ or -.' };
  var kind = GC_KINDS_.indexOf(gcText_(b.kind)) !== -1 ? gcText_(b.kind) : 'Gift card';
  var holder = gcText_(b.holder).slice(0, 40) || gcViewer_() || gcPeople_()[0] || '';
  var toGive = holder === 'To give', forPerson = toGive ? gcText_(b.forPerson).slice(0, 40) : '';
  if (toGive && !forPerson) return { ok: false, error: 'Who is it for?' };
  // A present for someone VERA signs in is hidden from them unless you say otherwise.
  var hideFrom = !toGive ? '' : b.hideFrom === undefined ? (gcPeople_().filter(function(p) { return p.toLowerCase() === forPerson.toLowerCase(); })[0] || '') : gcText_(b.hideFrom).slice(0, 40);
  var number = b.number === undefined ? undefined : gcText_(b.number).slice(0, 40), pin = b.pin === undefined ? undefined : gcText_(b.pin).slice(0, 20);
  var today = gcToday_();
  return tiLocked_(function() {
    var sh = gcSheet_(), id = gcText_(b.id) || veraNewId_('GC'), at = tiRowOf_(sh, GC_HEADERS_.length, id);
    var old = at === -1 ? null : gcRow_(sh.getRange(at, 1, 1, GC_HEADERS_.length).getValues()[0]);
    if (old && !gcVisible_(old, gcViewer_())) return { ok: false, error: 'That card isn’t there any more.' };
    var giftId = old ? old.giftId : '';
    if (toGive && !giftId && typeof webAddGiftIdea_ === 'function') {
      try { var gi = webAddGiftIdea_({ parameter: { person: forPerson, idea: store + ' gift card', price: String(old && old.original != null ? old.original : balance) } }); if (gi && gi.ok) giftId = gi.entry.ID; }
      catch (e) { Logger.log('gc_save: Gift Ideas not updated (non-fatal) — ' + e.message); }
    }
    var original = gcNum_(b.original); if (original == null) original = old && old.original != null ? old.original : balance;
    var status = old ? old.status : 'Active';
    if (balance === 0 && status === 'Active') status = 'Used up';
    if (balance > 0 && status === 'Used up') status = 'Active';
    var row = [id, store, kind, number === undefined ? (old ? old.number : '') : number, pin === undefined ? (old ? old.pin : '') : pin, balance, original, expires, holder,
      forPerson, toGive ? gcText_(b.occasion).slice(0, 60) : '', hideFrom, giftId, status,
      old && old.balance === balance && !b.checked ? old.checked : today, url || (old ? old.balanceUrl : ''), gcText_(b.source).slice(0, 20) || (old ? old.source : 'Typed'),
      gcText_(b.notes).slice(0, 300), new Date().toISOString(), status === 'Used up' ? (old && old.doneOn ? old.doneOn : today) : ''];
    sh.getRange(at === -1 ? sh.getLastRow() + 1 : at, 1, 1, row.length).setNumberFormat('@').setValues([row.map(function(v) { return v === '' || v == null ? '' : String(v); })]);
    return { ok: true, id: id, status: status, giftId: giftId, last4: gcMask_(row[3]) };
  });
}

/** One card by id, visible to the person asking, with its sheet row. */
function gcFind_(sh, id) {
  var at = tiRowOf_(sh, GC_HEADERS_.length, id);
  if (at === -1) return null;
  var r = gcRow_(sh.getRange(at, 1, 1, GC_HEADERS_.length).getValues()[0]);
  return gcVisible_(r, gcViewer_()) ? { at: at, row: r } : null;
}

/** POST gc_reveal { id } → { ok, number, pin } — one card, for Show and Copy. */
function webGcReveal_(body) {
  var id = gcText_(body && body.id); if (!id) return { ok: false, error: 'id required' };
  var f = gcFind_(gcSheet_(), id);
  if (!f) return { ok: false, error: 'That card isn’t there any more.' };
  return { ok: true, id: id, number: f.row.number, pin: f.row.pin };
}

/** POST gc_balance { id, balance } or { id, used } — set it, or take an amount off. $0 → Used up. */
function webGcBalance_(body) {
  var b = body || {}, id = gcText_(b.id); if (!id) return { ok: false, error: 'id required' };
  var set = gcNum_(b.balance), used = gcNum_(b.used);
  if (set == null && used == null) return { ok: false, error: 'Type the new balance.' };
  if ((set != null && set < 0) || (used != null && used <= 0)) return { ok: false, error: 'That amount doesn’t look right.' };
  return tiLocked_(function() {
    var sh = gcSheet_(), f = gcFind_(sh, id);
    if (!f) return { ok: false, error: 'That card isn’t there any more.' };
    var nb = set != null ? set : gcRound_(Math.max(0, (f.row.balance || 0) - used)), today = gcToday_();
    var status = nb === 0 ? 'Used up' : (f.row.status === 'Used up' ? 'Active' : f.row.status);
    sh.getRange(f.at, 6).setValue(nb);
    sh.getRange(f.at, 14, 1, 2).setNumberFormat('@').setValues([[status, today]]);
    sh.getRange(f.at, 19, 1, 2).setNumberFormat('@').setValues([[new Date().toISOString(), status === 'Used up' ? today : '']]);
    return { ok: true, id: id, balance: nb, status: status, store: f.row.store, over: used != null && used > (f.row.balance || 0) };
  });
}

/** POST gc_status { id, status: Active | Used up | Given | Archived, occasion? } — Given also marks the Gift Ideas entry given. */
function webGcStatus_(body) {
  var b = body || {}, id = gcText_(b.id), status = gcText_(b.status);
  if (!id || GC_STATUS_.indexOf(status) === -1) return { ok: false, error: 'id and status required' };
  return tiLocked_(function() {
    var sh = gcSheet_(), f = gcFind_(sh, id);
    if (!f) return { ok: false, error: 'That card isn’t there any more.' };
    var today = gcToday_();
    sh.getRange(f.at, 14).setValue(status);
    sh.getRange(f.at, 19, 1, 2).setNumberFormat('@').setValues([[new Date().toISOString(), status === 'Used up' || status === 'Given' ? today : '']]);
    if (status === 'Used up') sh.getRange(f.at, 6).setValue(0);
    if (status === 'Given' && f.row.giftId && typeof webGiftGiven_ === 'function') {
      try { webGiftGiven_({ parameter: { id: f.row.giftId, occasion: gcText_(b.occasion) || f.row.occasion } }); } catch (e) { Logger.log('gc_status: Gift Ideas not marked (non-fatal) — ' + e.message); }
    }
    return { ok: true, id: id, status: status };
  });
}

/** POST gc_dismiss { key, undo? } — hide a Needs you item. */
function webGcDismiss_(body) {
  var key = gcText_(body && body.key); if (!key) return { ok: false, error: 'key required' };
  var st = gcState_();
  if (body.undo) st.dismissed = st.dismissed.filter(function(k) { return k !== key; });
  else if (st.dismissed.indexOf(key) === -1) st.dismissed.push(key);
  veraStateSet_('GIFTCARDS', { GC_DISMISSED: JSON.stringify(st.dismissed.slice(-200)) });
  return { ok: true };
}

/** POST gc_found { key, add } — add a card VERA found in Gmail (owner only), or drop it. */
function webGcFound_(body) {
  var b = body || {}, key = gcText_(b.key); if (!key) return { ok: false, error: 'key required' };
  if (typeof peopleOwnerOnly_ === 'function' && peopleOwnerOnly_()) return peopleOwnerOnly_();
  var st = gcState_(), f = st.found.filter(function(x) { return x.key === key; })[0];
  if (!f) return { ok: false, error: 'That email isn’t waiting any more.' };
  var res = { ok: true };
  if (b.add) {
    res = webGcSave_({ store: f.store, kind: f.kind || 'Gift card', number: f.number, pin: f.pin, balance: f.amount, expires: f.expires, holder: gcViewer_() || gcPeople_()[0],
      notes: 'From an email' + (f.from ? ' from ' + f.from : '') + (f.date ? ', ' + f.date : ''), source: 'Gmail' });
    if (!res.ok) return res;
  }
  veraStateSet_('GIFTCARDS', { GC_FOUND: JSON.stringify(st.found.filter(function(x) { return x.key !== key; })) });
  return res;
}

var GC_FILE_MIMES_ = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'];
var GC_MAX_B64_ = 14000000;   // about 10 MB of file

/** Pure: one uploaded file as a Claude content block (a PDF as a document, a picture as an image), or { error }. Nothing is kept. */
function gcFileBlock_(b64, mime) {
  var data = String(b64 || '').replace(/^data:[^,]+,/, ''), m = String(mime || 'image/jpeg').toLowerCase().replace('image/jpg', 'image/jpeg');
  if (!data) return { error: 'No file came through.' };
  if (GC_FILE_MIMES_.indexOf(m) === -1) return { error: 'That isn’t a picture or a PDF.' };
  if (data.length > GC_MAX_B64_) return { error: 'That file is over 10 MB.' };
  return { block: { type: m === 'application/pdf' ? 'document' : 'image', source: { type: 'base64', media_type: m, data: data } } };
}

/** POST gc_extract { imageBase64, imageMimeType, backBase64?, backMimeType? } — read a card from photos of it, a screenshot or an e-gift PDF. */
function webGcExtract_(body) {
  var b = body || {};
  var front = gcFileBlock_(b.imageBase64, b.imageMimeType);
  if (front.error) return { ok: false, error: front.error };
  var content = [front.block];
  if (b.backBase64) { var back = gcFileBlock_(b.backBase64, b.backMimeType); if (back.error) return { ok: false, error: back.error }; content.push(back.block); }
  content.push({ type: 'text', text: 'This is a gift card or e-gift card: photos of it (front' + (b.backBase64 ? ' and back' : '') + '), a screenshot, or the PDF or email it came in. Return ONLY a JSON object, no markdown, with keys: ' +
    'store (the brand, e.g. "Target"), kind ("Gift card" | "Bonus card" | "Prepaid" | "Store credit"; Prepaid for Visa/Mastercard/Amex gift cards), ' +
    'number (the card number exactly as printed, with its spaces), pin (PIN, access code or security code; for a prepaid card the 3-digit CVV; "" if none), ' +
    'balance (a number if a value is printed, else ""), expires (YYYY-MM-DD if a use-by or valid-thru date is printed, else ""; for MM/YY use the last day of that month).' });
  // #260 phase 2 (PhotoRead.js): OCR, then AI; without AI the card is read from the OCR text.
  var files = content.filter(function(c) { return c.source; }).map(function(c) { return { b64: c.source.data, mime: c.source.media_type }; });
  var pr = prRead_('gift_card_read', {
    files: files,
    ai: function() {
      return veraAiFetch_('gift_card_read', { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        headers: { 'x-api-key': getApiKey(), 'anthropic-version': '2023-06-01' },
        payload: JSON.stringify({ model: CLAUDE_MODEL, max_tokens: 400, messages: [{ role: 'user', content: content }] }) });
    },
    read: function(ocr, rules) { return prGiftCard_(ocr, rules, { stores: gcKnownStores_() }); },
    learn: function(ocr, text, rules) {
      var y = prAiJson_(text); if (!y || !gcText_(y.store)) return [];
      return prLearnStore_(ocr, gcText_(y.store), rules).concat(prLearnFields_(ocr, gcText_(y.store), { number: gcText_(y.number), pin: gcText_(y.pin) }, { number: PR_CARDNUM_RE_, pin: PR_PIN_RE_ }));
    }
  });
  if (!pr.ok) return { ok: false, error: pr.code === 503 ? pr.error : 'VERA couldn’t read it (' + pr.code + '). Type it in instead.' };
  try {
    var x;
    if (pr.source === 'ai') { var text = pr.text, s = text.indexOf('{'), e = text.lastIndexOf('}'); x = JSON.parse(text.slice(s, e + 1)); }
    else x = pr.obj;
    return { ok: true, source: pr.source, unsure: pr.unsure || [], extracted: { store: gcText_(x.store), kind: GC_KINDS_.indexOf(gcText_(x.kind)) !== -1 ? gcText_(x.kind) : 'Gift card', number: gcText_(x.number), pin: gcText_(x.pin),
      balance: gcNum_(x.balance) == null ? '' : gcNum_(x.balance), expires: /^\d{4}-\d{2}-\d{2}$/.test(gcText_(x.expires)) ? gcText_(x.expires) : '' } };
  } catch (err) { return { ok: false, error: 'VERA couldn’t read the card. Try a sharper photo, or type it in.' }; }
}

/** The stores on your gift cards, for reading a card without AI. Never throws. */
function gcKnownStores_() {
  try { var out = []; gcRows_().forEach(function(r) { var s = gcText_(r.store); if (s && out.indexOf(s) === -1) out.push(s); }); return out.slice(0, 80); } catch (e) { return []; }
}

// ---- nightly -----------------------------------------------------------------------------------

/** Nightly: raise or clear the expiry flags, then look in Gmail for e-gift cards. */
function checkGiftCards_() {
  var ss = getSpreadsheet(), today = gcToday_(), out = { flags: 0, found: 0 };
  if (ss.getSheetByName(GC_TAB_)) {
    var flagSheet = ss.getSheetByName(TABS.FLAGS), wanted = gcFlags_(gcRows_(), today);
    if (flagSheet) upsertKeyedFlags_(flagSheet, GC_FLAG_PREFIX_, 'Gift cards', wanted, today);
    out.flags = Object.keys(wanted).length;
  }
  try { out.found = gcScanGmail_(); } catch (e) { out.scanError = e.message; Logger.log('checkGiftCards_: Gmail scan (non-fatal) — ' + e.message); }
  return out;
}

/** The last 3 days of mail: e-gift cards you received wait in Needs you. → how many were found. */
function gcScanGmail_() {
  var st = gcState_(), seen = st.seen, found = st.found, asked = 0, added = 0;
  var threads = GmailApp.search('newer_than:3d -in:spam -in:trash ("gift card" OR egift OR "e-gift" OR "claim code" OR "store credit")', 0, 15);
  var have = gcRows_().map(function(r) { return gcDigits_(r.number); }).filter(Boolean);
  threads.forEach(function(t) {
    t.getMessages().forEach(function(m) {
      var mid = m.getId();
      if (seen.indexOf(mid) !== -1 || asked >= GC_SCAN_MAX_) return;
      seen.push(mid);
      var subject = m.getSubject() || '', body = m.getPlainBody() || '';
      if (!gcLooksLikeGift_(subject, body)) return;
      asked++;
      var x = callClaudeJson_('This email may deliver a gift card, e-gift card or store credit that the reader received and can spend. Ads to BUY a gift card, ' +
        'or gift cards the reader sent to someone else, do not count. Return ONLY JSON: {"isCard": true|false, "store": "", "kind": "Gift card|Bonus card|Prepaid|Store credit", ' +
        '"amount": number or null, "number": "card number or claim code, exactly", "pin": "PIN or \\"\\"", "from": "who sent it, first name or company", "expires": "YYYY-MM-DD or \\"\\""}.\n\n' +
        'Subject: ' + subject.slice(0, 200) + '\nFrom: ' + String(m.getFrom() || '').replace(/<[^>]*>/g, '').trim().slice(0, 80) + '\n\n' + body.slice(0, 3500), null, { maxTokens: 300, task: 'email_parse' });
      if (!x || !x.isCard || !gcText_(x.store)) return;
      var num = gcText_(x.number);
      if (num && have.indexOf(gcDigits_(num)) !== -1) return;   // already on the list
      found.push({ key: mid, store: gcText_(x.store).slice(0, 60), kind: GC_KINDS_.indexOf(gcText_(x.kind)) !== -1 ? gcText_(x.kind) : 'Gift card', amount: gcNum_(x.amount),
        number: num.slice(0, 40), pin: gcText_(x.pin).slice(0, 20), from: gcText_(x.from).slice(0, 60), expires: /^\d{4}-\d{2}-\d{2}$/.test(gcText_(x.expires)) ? gcText_(x.expires) : '',
        date: Utilities.formatDate(m.getDate(), Session.getScriptTimeZone(), 'MMM d'), subject: subject.slice(0, 100) });
      added++;
    });
  });
  veraStateSet_('GIFTCARDS', { GC_SEEN: JSON.stringify(seen.slice(-300)), GC_FOUND: JSON.stringify(found.slice(-20)) });
  return added;
}

// ---- chat --------------------------------------------------------------------------------------

/** Chat: the cards (optionally one store), numbers masked, with the total. */
function gcChatText_(store) {
  var rows = gcRows_(), viewer = gcViewer_(), today = gcToday_(), q = gcText_(store);
  var c = gcCompute_(rows, today, viewer, [], []);
  var list = c.cards.concat(c.toGive).filter(function(x) { return !q || gcSameStore_(x.store, q) || (/prepaid|visa|amex/i.test(q) && x.kind === 'Prepaid'); });
  if (!list.length) return q ? 'No gift card for ' + q + ' (Home Front › Savings › Gift cards).' : 'No gift cards yet (Home Front › Savings › Gift cards).';
  var lines = list.map(function(x) {
    return '- ' + x.store + (x.kind !== 'Gift card' ? ' (' + x.kind.toLowerCase() + ')' : '') + ': ' + gcMoney_(x.balance || 0) + ' ' + x.last4 +
      (x.holder === 'To give' ? ' · to give to ' + x.forPerson + (x.occasion ? ' (' + x.occasion + ')' : '') : ' · ' + x.holder) +
      (x.expires ? ' · ' + (x.expired ? 'expired ' : 'use by ') + x.expires : '') + (x.checked ? ' · checked ' + x.checked : '');
  });
  return lines.join('\n') + (q ? '' : '\nTotal on your cards: ' + gcMoney_(c.totals.balance) + (c.totals.toGiveCount ? '; ' + gcMoney_(c.totals.toGive) + ' set aside to give' : '') + '.') +
    ' Numbers stay hidden: tap Show in Home Front › Savings › Gift cards.';
}

/** Chat: add a card. holder: "me", "Victoria", or "to give: <person>". */
function gcChatAdd_(store, amount, number, pin, kind, expires, holder) {
  var h = gcText_(holder), body = { store: store, balance: amount, number: number, pin: pin, kind: kind || 'Gift card', expires: expires, source: 'Chat' };
  var give = h.match(/^(to give|for|gift for)\s*:?\s*(.+)$/i);
  if (give) { body.holder = 'To give'; body.forPerson = give[2]; }
  else if (h && !/^(me|mine|i)$/i.test(h)) body.holder = gcPeople_().filter(function(p) { return p.toLowerCase() === h.toLowerCase(); })[0] || h;
  var r = webGcSave_(body);
  if (!r.ok) return 'Couldn’t add the ' + store + ' card: ' + r.error;
  return 'Added ' + store + ' ' + gcMoney_(gcNum_(amount) || 0) + (r.last4 ? ' (' + r.last4 + ')' : '') + (give ? ', to give to ' + give[2] : '') +
    (expires ? '. Use by ' + expires + ': VERA reminds you 30 and 7 days before' : '') + '. It’s in Home Front › Savings › Gift cards.';
}

/** The card a Chat message means: one store (and the last 4 digits when there are two). */
function gcChatPick_(store, last4) {
  var l4 = gcText_(last4).replace(/\D/g, '');
  var rows = gcRows_().filter(function(r) { return r.status === 'Active' && gcVisible_(r, gcViewer_()) && (gcSameStore_(r.store, store) || (/prepaid|visa|amex/i.test(store) && r.kind === 'Prepaid')); });
  if (l4) rows = rows.filter(function(r) { return gcDigits_(r.number).slice(-l4.length) === l4; });
  return rows;
}

/** Chat: "I used $23.40 of the Target card" → takes it off. */
function gcChatUsed_(store, amount, last4) {
  var rows = gcChatPick_(store, last4);
  if (!rows.length) return 'No active gift card for ' + store + '.';
  if (rows.length > 1) return 'There are ' + rows.length + ' ' + store + ' cards (' + rows.map(function(r) { return gcMask_(r.number) + ' ' + gcMoney_(r.balance || 0); }).join(', ') + '). Which one? Say its last 4 digits.';
  var r = webGcBalance_({ id: rows[0].id, used: amount });
  if (!r.ok) return 'Couldn’t: ' + r.error;
  return rows[0].store + ' now shows ' + gcMoney_(r.balance) + (r.over ? ' (that was more than its balance, so it’s at $0)' : '') + (r.status === 'Used up' ? '. It’s used up and moved to Used up.' : '.');
}

/** Chat: "the Macy's card has $32 left" → sets it. */
function gcChatSet_(store, balance, last4) {
  var rows = gcChatPick_(store, last4);
  if (!rows.length) return 'No active gift card for ' + store + '.';
  if (rows.length > 1) return 'There are ' + rows.length + ' ' + store + ' cards. Which one? Say its last 4 digits.';
  var r = webGcBalance_({ id: rows[0].id, balance: balance });
  return r.ok ? rows[0].store + ' set to ' + gcMoney_(r.balance) + (r.status === 'Used up' ? ' and moved to Used up.' : '.') : 'Couldn’t: ' + r.error;
}
