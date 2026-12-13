// ============================================================
// VERA — AirportRide.js
// Getting to the airport: drive and park, Uber, or dropped off. A card in the trip summary for a trip
// that leaves from and comes back to the same home airport (Config home_airports: IAD, DCA, BWI).
//
//   THE SUMS. Parking = days × the lot's daily rate (Config ar_rate_<airport>). Uber = a fare there
//   plus the same fare back (about 12% more when you land after 10pm), × 1.35 for two of you with
//   bags (UberXL), less the Uber Cash still unused that month (Card Perks: Amex Gold $10, Platinum $15).
//   Within 10% it's a close call; a factor (a late landing leans park, snow on the day back leans
//   Uber) only tips a close call, never a clear answer. Break-even: "Uber only if each leg is under
//   $X" = (parking + Uber Cash) / 2.
//
//   FARES. Learned from your Uber rides to and from the airport since you moved (ar_fares_since,
//   2026-05-01): screenshots you add on the card, and Uber receipt emails each night. The median per
//   airport; with none yet, a default.
//
//   PARKING. Rates, lots and booking links per airport in Config (ar_rate_, ar_lot_, ar_book_). About
//   10 days before a trip VERA reads the airport's rates page once (ar_rates_page_) and updates the
//   rate if it changed; if the page can't be read, the old rate stays and the card says so.
//   A reservation confirmation email (reserve.flydulles.com, reserve.flyreagan.com, ParkON) is read
//   each night: confirmation number, lot, entry, exit, cancellation terms, price. The price paid per
//   day becomes the rate. A flight that moves outside the reservation raises a flag.
//
//   FLAGS (AR|). Reserve parking, 7 days before, when you chose Drive & park (or haven't chosen and
//   parking wins); clears when the confirmation arrives or you choose otherwise. A flight that moved.
//
//   WHERE YOU PARKED. A photo and "Level 3, row F" when you leave the car at the airport (not a road
//   trip, not an Uber); once saved, it's kept until you
//   tap Got the car, shown first in the travel-day box on the day you're back.
//
// Two layers: pure (arCodes_ … arCompute_, arFlags_) and the routes, Gmail and nightly.
// ============================================================

var AR_FLAG_PREFIX_ = 'AR|';
var AR_DEFAULTS_ = {
  IAD: { rate: 21, lot: 'Garage 1/2', fare: 58, city: 'Dulles, VA', book: 'https://reserve.flydulles.com/book/IAD/Parking?parkingCmd=collectParkingDetails',
    page: 'https://www.flydulles.com/parking', site: 'reserve.flydulles.com (official IAD booking)' },
  DCA: { rate: 19, lot: 'Economy', fare: 41, city: 'Arlington, VA', book: 'https://reserve.flyreagan.com/book/DCA/Parking?parkingCmd=collectParkingDetails',
    page: 'https://www.flyreagan.com/parking', site: 'reserve.flyreagan.com (official DCA booking)' },
  BWI: { rate: 16, lot: 'Daily Garage', fare: 85, city: 'Baltimore, MD', book: 'https://bwiairport.com/to-from-bwi/parking/',
    page: 'https://bwiairport.com/to-from-bwi/parking/', site: 'bwiairport.com (BWI parking)' },
};
// Your rides from the new home so far (from the screenshots of the Uber app).
var AR_SEED_RIDES_ = [{ date: '2026-11-06', airport: 'IAD', fare: 57.95, src: 'Screenshot' }, { date: '2026-09-25', airport: 'DCA', fare: 40.93, src: 'Screenshot' }];
var AR_SINCE_DEFAULT_ = '2026-05-01';
var AR_XL_ = 1.35, AR_LATE_ = 1.12, AR_CLOSE_ = 0.10, AR_LATE_HOUR_ = 22, AR_LONG_DAYS_ = 7, AR_RESERVE_DAYS_ = 7, AR_RATECHK_DAYS_ = 12;
var AR_SCAN_MAX_ = 4;
var AR_SNOW_CODES_ = [71, 73, 75, 77, 85, 86];
var AR_MODES_ = ['park', 'uber', 'dropoff'];
var AR_SPOT_FOLDER_ = 'parking';   // DriveSave.js kind: Docs › Files › Parking Spots
var AR_PHOTO_MIMES_ = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic'];
var AR_MAX_B64_ = 14000000;

// ---- pure --------------------------------------------------------------------------------------

function arText_(v) { return String(v == null ? '' : v).trim(); }
function arNum_(v) { var n = parseFloat(String(v == null ? '' : v).replace(/[$,\s]/g, '')); return isNaN(n) ? null : n; }
function arRound_(n) { return Math.round(n * 100) / 100; }
function arMoney_(n) { return '$' + Math.round(n); }
function arMeta_(it) { try { return JSON.parse((it && it.metadata) || '{}') || {}; } catch (e) { return {}; } }
function arAddDays_(ymd, n) { var d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function arDayDiff_(a, b) { return Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 86400000); }
function arMins_(t) { var m = String(t || '').match(/^(\d{1,2}):(\d{2})/); return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : null; }
function arClock_(t) { var m = arMins_(t); if (m == null) return ''; var h = Math.floor(m / 60), mm = m % 60; return (h % 12 || 12) + (mm ? ':' + ('0' + mm).slice(-2) : '') + (h < 12 ? 'am' : 'pm'); }
function arShort_(ymd) { var M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']; var p = String(ymd || '').split('-'); return p.length === 3 ? M[+p[1] - 1] + ' ' + (+p[2]) : ymd; }

/** Pure: a flight's from and to airport codes: metadata first, then the codes in its location or title ("IAD → LIS"). */
function arCodes_(it) {
  var m = arMeta_(it), from = arText_(m.origin).toUpperCase(), to = arText_(m.dest).toUpperCase();
  var codes = (arText_(it && it.location) + ' ' + arText_(it && it.title)).match(/\b[A-Z]{3}\b/g) || [];
  if (!/^[A-Z]{3}$/.test(from)) from = codes[0] || '';
  if (!/^[A-Z]{3}$/.test(to)) to = codes.length > 1 ? codes[codes.length - 1] : '';
  return { from: from, to: to };
}

/**
 * Pure: the trip's way out and way back when both use the same home airport, else null.
 * → { airport, outDate, outTime, backDate, backTime, days }
 */
function arTripLegs_(items, homes) {
  var fl = (items || []).filter(function(i) { return i && i.type === 'flight' && !i._synthetic && i.date; })
    .sort(function(a, b) { return (a.date + (a.startTime || '')).localeCompare(b.date + (b.startTime || '')); });
  if (fl.length < 2) return null;
  var first = fl[0], last = fl[fl.length - 1], from = arCodes_(first).from, to = arCodes_(last).to;
  var hs = (homes || []).map(function(h) { return String(h).toUpperCase(); });
  if (!from || from !== to || hs.indexOf(from) === -1) return null;
  var backDate = last.date, lm = arMeta_(last);
  // Landing after midnight: the day you're back is the next day.
  if (/^\d{4}-\d{2}-\d{2}$/.test(arText_(lm.endDate))) backDate = arText_(lm.endDate);
  else if (last.endTime && last.startTime && arMins_(last.endTime) < arMins_(last.startTime)) backDate = arAddDays_(last.date, 1);
  if (backDate <= first.date) return null;
  return { airport: from, outDate: first.date, outTime: first.startTime || '', backDate: backDate, backTime: last.endTime || '', days: Math.max(1, arDayDiff_(first.date, backDate)) };
}

/** Pure: Config for one airport, with the defaults behind it. */
function arCfg_(cfg, airport) {
  var c = cfg || {}, d = AR_DEFAULTS_[airport] || { rate: 20, lot: 'Parking', fare: 60, city: '', book: '', page: '', site: '' };
  var rate = arNum_(c['ar_rate_' + airport]);
  var book = arText_(c['ar_book_' + airport]);
  return { airport: airport, rate: rate != null && rate > 0 ? rate : d.rate, lot: arText_(c['ar_lot_' + airport]) || d.lot,
    book: /^https?:\/\//i.test(book) ? book : d.book, page: arText_(c['ar_rates_page_' + airport]) || d.page, city: d.city, site: d.site, defaultFare: d.fare,
    since: /^\d{4}-\d{2}-\d{2}$/.test(arText_(c.ar_fares_since)) ? arText_(c.ar_fares_since) : AR_SINCE_DEFAULT_ };
}

/** Pure: the fare each way to one airport: the median of your rides since you moved, else the default. */
function arFare_(rides, airport, since, def) {
  var xs = (rides || []).filter(function(r) { return r && r.airport === airport && arText_(r.date) >= (since || AR_SINCE_DEFAULT_) && arNum_(r.fare) > 0; })
    .sort(function(a, b) { return String(b.date).localeCompare(String(a.date)); });
  if (!xs.length) return { each: def, n: 0, source: 'default' };
  var f = xs.map(function(r) { return arNum_(r.fare); }).sort(function(a, b) { return a - b; }), mid = Math.floor(f.length / 2);
  var med = f.length % 2 ? f[mid] : (f[mid - 1] + f[mid]) / 2;
  return { each: arRound_(med), n: xs.length, source: 'learned', last: { date: xs[0].date, fare: arNum_(xs[0].fare) }, lo: f[0], hi: f[f.length - 1] };
}

/** Pure: Uber Cash still unused in the months of the trip. perks: [{perk, amount, freq, used(date) → bool}], months: [Date]. */
function arUberCash_(perks, months) {
  var total = 0;
  (months || []).forEach(function(d) {
    (perks || []).forEach(function(p) { if (/uber/i.test(p.perk) && /month/i.test(p.freq || 'Monthly') && !p.used(d)) total += arNum_(p.amount) || 0; });
  });
  return arRound_(total);
}

/**
 * Pure: the advice. o = { legs, cfg (arCfg_), fare (arFare_), cash, travellers, snow }.
 * → { verdict: park | uber | close, park, uberList, uber, cashUsed, each, back, breakEven, factors: [{lean, text}], title, why, cheaper }
 */
function arCompute_(o) {
  var L = o.legs, c = o.cfg, xl = (o.travellers || 1) >= 2;
  var each = arRound_(o.fare.each * (xl ? AR_XL_ : 1));
  var bm = arMins_(L.backTime), late = bm != null && (bm >= AR_LATE_HOUR_ * 60 || bm < 5 * 60);
  var back = arRound_(each * (late ? AR_LATE_ : 1));
  var uberList = arRound_(each + back), cashUsed = Math.min(o.cash || 0, uberList), uber = arRound_(uberList - cashUsed);
  var park = arRound_(c.rate * L.days);
  var cheaper = park <= uber ? 'park' : 'uber', gap = Math.abs(park - uber) / Math.max(park, uber, 1);
  var factors = [];
  if (late) factors.push({ lean: 'park', text: 'You land at ' + arClock_(L.backTime) + ': late fares run higher and pickups are slower.' });
  if (o.snow) factors.push({ lean: 'uber', text: 'Snow is forecast for ' + arShort_(L.backDate) + ': no clearing the car after the flight.' });
  factors.push(xl ? { lean: 'none', text: 'Two of you with bags: priced as an UberXL (about 1.35×).' } : { lean: 'none', text: 'Just you: an UberX is fine.' });
  if (L.days >= AR_LONG_DAYS_) factors.push({ lean: 'none', text: 'A long trip: ' + L.days + ' days of parking, already in the sum.' });
  var leans = factors.map(function(f) { return f.lean; }).filter(function(l) { return l !== 'none'; });
  var verdict = cheaper;
  if (gap < AR_CLOSE_) verdict = leans.indexOf(cheaper) !== -1 && leans.every(function(l) { return l === cheaper; }) ? cheaper : 'close';
  var breakEven = Math.floor((park + (o.cash || 0)) / 2);
  var lotName = c.airport + ' ' + c.lot;
  var title = verdict === 'park' ? 'Drive and park at ' + c.airport : verdict === 'uber' ? 'Take an Uber to ' + c.airport : 'Close call: park unless the Uber is under ' + arMoney_(breakEven) + ' a leg';
  var why = verdict === 'close' ? lotName + ' is about ' + arMoney_(park) + '; two Ubers are about ' + arMoney_(uber) + (cashUsed ? ' after Uber Cash' : '') + '.'
    : verdict === 'park' ? 'Parking is about ' + arMoney_(uber - park) + ' less than two Ubers' + (late ? ', and you land at ' + arClock_(L.backTime) + '.' : '.')
    : 'Two Ubers are about ' + arMoney_(park - uber) + ' less than ' + L.days + ' days at ' + lotName + '.';
  return { verdict: verdict, cheaper: cheaper, park: park, uberList: uberList, uber: uber, cashUsed: cashUsed, each: each, back: back, late: late, xl: xl,
    breakEven: breakEven, factors: factors, title: title, why: why };
}

/** Pure: the line saying where the fare came from. */
function arFareSource_(fare, airport) {
  if (fare.source !== 'learned') return 'No Uber rides to ' + airport + ' yet: using a default (' + arMoney_(fare.each) + ' each way). Add a receipt to learn it.';
  return fare.n === 1 ? 'From your Uber ride to ' + airport + ' on ' + arShort_(fare.last.date) + ' ($' + fare.last.fare.toFixed(2) + '). One ride so far, so it firms up as more come in.'
    : 'From your ' + fare.n + ' Uber rides to and from ' + airport + ' since you moved: usually ' + arMoney_(fare.each) + ' (' + arMoney_(fare.lo) + '–' + arMoney_(fare.hi) + ').';
}

/** Pure: has a flight moved outside the parking reservation? → '' or why. */
function arMoved_(res, legs) {
  if (!res || !legs) return '';
  var e = arText_(res.entry).slice(0, 10), x = arText_(res.exit).slice(0, 10), out = [];
  if (/^\d{4}-\d{2}-\d{2}$/.test(e) && e !== legs.outDate) out.push('your flight out is ' + arShort_(legs.outDate) + ' but the parking starts ' + arShort_(e));
  if (/^\d{4}-\d{2}-\d{2}$/.test(x) && x < legs.backDate) out.push('you land ' + arShort_(legs.backDate) + ' but the parking ends ' + arShort_(x));
  return out.join('; ');
}

/**
 * Pure: the flags wanted for the trips. trips: [{ key, name, legs, result, choice, res, cfg }].
 * Reserve parking from 7 days before when you chose to park, or haven't chosen and parking wins; none once confirmed.
 */
function arFlags_(trips, today) {
  var out = {};
  (trips || []).forEach(function(t) {
    if (!t || !t.legs || t.legs.outDate < today) return;
    var mode = t.choice && t.choice.mode, parking = mode ? mode === 'park' : t.result.verdict === 'park';
    var by = arAddDays_(t.legs.outDate, -AR_RESERVE_DAYS_), left = arDayDiff_(today, t.legs.outDate);
    if (parking && !t.res && today >= by) {
      out[AR_FLAG_PREFIX_ + 'RESERVE|' + t.key] = { flag: 'Reserve parking at ' + t.legs.airport + ' ' + t.cfg.lot + ' for ' + t.name,
        reason: 'You fly ' + arShort_(t.legs.outDate) + ' (' + t.legs.days + ' days, about ' + arMoney_(t.result.park) + '). ' + (t.cfg.book ? 'Book: ' + t.cfg.book : 'Add a booking link in Config (ar_book_' + t.legs.airport + ').') +
          ' Clears when the confirmation email arrives.', urgency: left <= 2 ? 'High' : 'Medium', date: by };
    }
    var moved = t.res && mode !== 'uber' && mode !== 'dropoff' ? arMoved_(t.res, t.legs) : '';
    if (moved) out[AR_FLAG_PREFIX_ + 'MOVED|' + t.key] = { flag: 'Parking for ' + t.name + ' doesn’t match your flights', reason: 'The reservation (' + (t.res.conf || 'no number') + '): ' + moved + '. ' +
      (t.res.cancel ? 'Change or cancel: ' + t.res.cancel : 'Check the reservation’s change rules.'), urgency: 'High', date: today };
  });
  return out;
}

/** Pure: does an email look like a parking reservation? */
function arLooksLikeParking_(subject, from, body) {
  var t = (arText_(subject) + ' ' + arText_(from) + ' ' + arText_(body).slice(0, 3000)).toLowerCase();
  return /park/.test(t) && /(confirm|reservation|receipt|booking)/.test(t) && /(dulles|reagan|bwi|iad|dca|flydulles|flyreagan|parkon)/.test(t);
}

/** Pure: which home airport a place names. */
function arAirportOf_(s) {
  var t = arText_(s);
  if (/dulles|\bIAD\b/i.test(t)) return 'IAD';
  if (/reagan|\bDCA\b|national airport/i.test(t)) return 'DCA';
  if (/\bBWI\b|thurgood|baltimore.{0,30}airport/i.test(t)) return 'BWI';
  return '';
}

/** Pure: rides read from a receipt or screenshot → the ones to or from a home airport since you moved. */
function arCleanRides_(list, since, src) {
  return (list || []).map(function(r) {
    var date = arText_(r && r.date), fare = arNum_(r && r.total);
    var air = arAirportOf_(r && r.dropoff) || arAirportOf_(r && r.pickup) || (/^(IAD|DCA|BWI)$/.test(arText_(r && r.airport).toUpperCase()) ? arText_(r.airport).toUpperCase() : '');
    return { date: date, airport: air, fare: fare, src: src };
  }).filter(function(r) { return /^\d{4}-\d{2}-\d{2}$/.test(r.date) && r.date >= (since || AR_SINCE_DEFAULT_) && r.airport && r.fare > 0 && r.fare < 500; });
}

/** Pure: add rides, no repeats (same day, airport and fare). */
function arMergeRides_(have, add) {
  var out = (have || []).slice(), k = function(r) { return r.date + '|' + r.airport + '|' + Math.round(r.fare * 100); }, seen = out.map(k);
  (add || []).forEach(function(r) { if (seen.indexOf(k(r)) === -1) { out.push(r); seen.push(k(r)); } });
  return out.sort(function(a, b) { return String(a.date).localeCompare(String(b.date)); }).slice(-60);
}

// ---- state -------------------------------------------------------------------------------------

function arToday_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function arState_() {
  var s = veraStateGet_('AIRPORTRIDE'), p = function(k, d) { try { return JSON.parse(s[k] || '') || d; } catch (e) { return d; } };
  return { rides: p('AR_RIDES', null) || AR_SEED_RIDES_.slice(), seen: p('AR_SEEN', []), choice: p('AR_CHOICE', {}), res: p('AR_RES', {}), spot: p('AR_SPOT', {}), ratechk: p('AR_RATECHK', {}) };
}
function arSave_(patch) {
  var out = {};
  Object.keys(patch).forEach(function(k) { out[k] = JSON.stringify(patch[k]); });
  veraStateSet_('AIRPORTRIDE', out);
}
/** Drop what belongs to trips long over (each record keeps the day you're back). */
function arPrune_(map, today) {
  var out = {}, cut = arAddDays_(today, -14);
  Object.keys(map || {}).forEach(function(k) { if (!map[k] || !map[k].back || map[k].back >= cut) out[k] = map[k]; });
  return out;
}
/** The key a trip's records live under: its Trip ID, else its key. */
function arKey_(p) {
  var id = arText_(p && p.tripId), k = arText_(p && p.tripKey);
  if (!id && k && typeof tripIdOf_ === 'function') { try { id = arText_(tripIdOf_(k)); } catch (e) { id = ''; } }
  return id || k;
}

/** Card Perks: the Uber Cash rows, each able to say whether a month's credit was used. */
function arUberPerks_() {
  var sh = getSpreadsheet().getSheetByName(TABS.CARD_PERKS);
  if (!sh || sh.getLastRow() < 2) return [];
  var v = sh.getDataRange().getValues(), h = v[0].map(function(x) { return arText_(x).toLowerCase(); }), tz = Session.getScriptTimeZone();
  var cP = h.indexOf('perk'), cA = h.indexOf('amount'), cF = h.indexOf('frequency'), cL = h.indexOf('last used');
  return v.slice(1).filter(function(r) { return arText_(r[0]) && /uber/i.test(arText_(r[cP])); }).map(function(r) {
    var freq = arText_(r[cF]) || 'Monthly', lu = r[cL];
    return { perk: arText_(r[cP]), amount: arNum_(r[cA]), freq: freq, used: function(d) { try { return cardPerkIsUsed_(freq, lu, d, tz); } catch (e) { return false; } } };
  });
}

/** TripMeta's traveller count as typed (blank → just you). */
function arTravellers_(tripKey) {
  try {
    var sh = getSpreadsheet().getSheetByName(TABS.TRIP_META);
    if (!sh || sh.getLastRow() < 2) return 1;
    var data = sh.getRange(2, 1, sh.getLastRow() - 1, TRIP_META_HEADERS.length).getValues();
    var i = tripKeyRowIndex_(data.map(function(r) { return r[0]; }), tripKey, data.map(function(r) { return r[TRIP_META_HEADERS.length - 1]; }));
    return i === -1 ? 1 : (Number(data[i][6]) || 1);
  } catch (e) { return 1; }
}

function arSnow_(city, date) {
  try {
    if (!city || typeof tripDailyForecast_ !== 'function') return false;
    var f = tripDailyForecast_(city, date, date);
    return !!(f && f.some(function(d) { return d.date === date && AR_SNOW_CODES_.indexOf(Number(d.code)) !== -1; }));
  } catch (e) { return false; }
}

/** Everything for one trip. p = { tripKey, tripId?, startDate, endDate, label? }; st = arState_(). */
function arTrip_(p, st, cfg) {
  var key = arKey_(p), out = { key: key, spot: st.spot[key] || null };
  var itin = webGetItinerary_({ parameter: { tripKey: p.tripKey, startDate: p.startDate || '', endDate: p.endDate || '' } }, { skipEventTz: true }) || {};
  var legs = arTripLegs_(itin.items || [], bpHomes_(cfg));
  out.applies = !!legs;
  if (!legs) return out;
  var c = arCfg_(cfg, legs.airport), fare = arFare_(st.rides, legs.airport, c.since, c.defaultFare);
  var months = [new Date(legs.outDate + 'T12:00:00')];
  if (legs.backDate.slice(0, 7) !== legs.outDate.slice(0, 7)) months.push(new Date(legs.backDate + 'T12:00:00'));
  var cash = 0; try { cash = arUberCash_(arUberPerks_(), months); } catch (e) { cash = 0; }
  var result = arCompute_({ legs: legs, cfg: c, fare: fare, cash: cash, travellers: arTravellers_(p.tripKey), snow: arSnow_(c.city, legs.backDate) });
  out.legs = legs; out.cfg = c; out.fare = fare; out.cash = cash; out.result = result; out.fareSource = arFareSource_(fare, legs.airport);
  out.choice = st.choice[key] || null; out.res = st.res[key] || null; out.rateCheck = st.ratechk[legs.airport] || null;
  out.reserveBy = arAddDays_(legs.outDate, -AR_RESERVE_DAYS_); out.moved = arMoved_(out.res, legs);
  out.name = arText_(p.label) || arText_(p.tripKey).split('|').slice(1).join('|') || 'your trip';
  return out;
}

// ---- routes ------------------------------------------------------------------------------------

/** GET airport_ride { tripKey, tripId?, startDate, endDate } → the card, or { applies:false, spot }. */
function webAirportRide_(p) {
  p = p || {};
  if (!arText_(p.tripKey)) return { ok: false, error: 'tripKey required' };
  var t = arTrip_(p, arState_(), getConfigValues() || {});
  return { ok: true, key: t.key, applies: t.applies, spot: t.spot ? { text: t.spot.text || '', at: t.spot.at || '', photo: !!t.spot.fileId } : null,
    legs: t.legs || null, cfg: t.cfg ? { airport: t.cfg.airport, rate: t.cfg.rate, lot: t.cfg.lot, book: t.cfg.book, site: t.cfg.site } : null,
    result: t.result || null, fare: t.fare || null, fareSource: t.fareSource || '', cash: t.cash || 0, choice: t.choice || null, res: t.res || null,
    rateCheck: t.rateCheck || null, reserveBy: t.reserveBy || '', moved: t.moved || '' };
}

/** POST ar_choice { tripKey, tripId?, mode: park | uber | dropoff | '', who?, back } — how you're getting there ('' clears it). */
function webArChoice_(b) {
  b = b || {};
  var key = arKey_(b), mode = arText_(b.mode);
  if (!key) return { ok: false, error: 'tripKey required' };
  if (mode && AR_MODES_.indexOf(mode) === -1) return { ok: false, error: 'Choose Drive & park, Uber or Dropped off.' };
  var who = arText_(b.who).slice(0, 40);
  if (/^[=+@-]/.test(who)) return { ok: false, error: 'A name can’t start with =, +, @ or -.' };
  var st = arState_();
  if (mode) st.choice[key] = { mode: mode, who: mode === 'dropoff' ? who : '', back: arText_(b.back).slice(0, 10), at: arToday_() }; else delete st.choice[key];
  arSave_({ AR_CHOICE: arPrune_(st.choice, arToday_()) });
  return { ok: true, key: key, choice: st.choice[key] || null };
}

/** POST ar_ride { date, airport, fare } — an Uber fare typed in. */
function webArRide_(b) {
  b = b || {};
  var cfg = arCfg_(getConfigValues() || {}, 'IAD');
  var rides = arCleanRides_([{ date: b.date, airport: b.airport, total: b.fare }], cfg.since, 'Typed');
  if (!rides.length) return { ok: false, error: 'Give a date since ' + arShort_(cfg.since) + ', the airport (IAD, DCA or BWI) and the fare.' };
  var st = arState_(); st.rides = arMergeRides_(st.rides, rides);
  arSave_({ AR_RIDES: st.rides });
  return { ok: true, added: rides.length, rides: st.rides.length };
}

/** POST ar_read_receipt { imageBase64, imageMimeType } — Uber receipts or the app's ride list, as a screenshot or PDF. Older rides (another address) are left out. */
function webArReadReceipt_(b) {
  b = b || {};
  var f = gcFileBlock_(b.imageBase64, b.imageMimeType);
  if (f.error) return { ok: false, error: f.error };
  var cfg = arCfg_(getConfigValues() || {}, 'IAD');
  // #260 phase 2 (PhotoRead.js): OCR, then AI; without AI the rides are read from the OCR text.
  var pr = prRead_('parking_read', {
    files: [{ b64: f.block.source.data, mime: f.block.source.media_type }],
    ai: function() {
      return veraAiFetch_('parking_read', { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        headers: { 'x-api-key': getApiKey(), 'anthropic-version': '2023-06-01' },
        payload: JSON.stringify({ model: CLAUDE_MODEL, max_tokens: 900, messages: [{ role: 'user', content: [f.block, { type: 'text', text:
          'This is an Uber receipt, or the Uber app\'s list of past rides. List every ride. Return ONLY JSON: {"rides":[{"date":"YYYY-MM-DD","pickup":"","dropoff":"","total":number}]}. ' +
          'Use the year shown; if none is shown, assume the most recent date not after ' + arToday_() + '. total is what was paid, in dollars.' }] }] }) });
    },
    read: function(ocr) { return prParking_(ocr, arToday_()); }
  });
  if (!pr.ok) return { ok: false, error: pr.code === 503 ? pr.error : 'VERA couldn’t read it (' + pr.code + '). Type the fare instead.' };
  var x = null;
  if (pr.source === 'ai') { try { var text = pr.text; x = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch (e) { x = null; } }
  else x = pr.obj;
  if (!x || !Array.isArray(x.rides)) return { ok: false, error: 'VERA couldn’t find rides in that. Try a screenshot of the receipt.' };
  var rides = arCleanRides_(x.rides, cfg.since, 'Screenshot');
  var st = arState_(), before = st.rides.length; st.rides = arMergeRides_(st.rides, rides);
  arSave_({ AR_RIDES: st.rides });
  return { ok: true, read: x.rides.length, added: st.rides.length - before, skipped: x.rides.length - rides.length,
    note: x.rides.length - rides.length ? 'Rides before ' + arShort_(cfg.since) + ' or not to an airport were left out.' : '', source: pr.source };
}

function arCheckPhoto_(b) {
  var b64 = String((b && b.imageBase64) || '').replace(/^data:[^,]+,/, ''), mime = String((b && b.mime) || '').toLowerCase().replace('image/jpg', 'image/jpeg');
  if (!b64) return { error: 'No photo came through.' };
  if (AR_PHOTO_MIMES_.indexOf(mime) === -1) return { error: 'That isn’t a photo.' };
  if (b64.length > AR_MAX_B64_) return { error: 'That photo is over 10 MB.' };
  return { b64: b64, mime: mime };
}

/** POST ar_spot { tripKey, tripId?, text?, imageBase64?, mime?, back? } — where you parked (a photo, and/or "Level 3, row F"). */
function webArSpot_(b) {
  b = b || {};
  var key = arKey_(b); if (!key) return { ok: false, error: 'tripKey required' };
  var text = arText_(b.text).slice(0, 120);
  if (/^[=+@-]/.test(text)) return { ok: false, error: 'It can’t start with =, +, @ or -.' };
  var st = arState_(), cur = st.spot[key] || {}, fileId = cur.fileId || '';
  if (b.imageBase64) {
    var f = arCheckPhoto_(b); if (f.error) return { ok: false, error: f.error };
    try { fileId = veraDriveSave_(AR_SPOT_FOLDER_, Utilities.newBlob(Utilities.base64Decode(f.b64), f.mime, 'Parked ' + arToday_() + ' ' + key.replace(/[^\w-]+/g, ' ').slice(0, 40))); }
    catch (e) { Logger.log('ar_spot: ' + e.message); return { ok: false, error: veraDriveErrorText_(e.message) }; }
  }
  if (!text && !fileId) return { ok: false, error: 'Add a photo or a few words (like Level 3, row F).' };
  st.spot[key] = { text: text || cur.text || '', fileId: fileId, at: arToday_(), back: arText_(b.back).slice(0, 10) || cur.back || '' };
  arSave_({ AR_SPOT: arPrune_(st.spot, arToday_()) });
  return { ok: true, spot: { text: st.spot[key].text, at: st.spot[key].at, photo: !!fileId } };
}

/** POST ar_spot_clear { tripKey, tripId? } — Got the car. The photo stays in Drive. */
function webArSpotClear_(b) {
  var key = arKey_(b); if (!key) return { ok: false, error: 'tripKey required' };
  var st = arState_(); delete st.spot[key];
  arSave_({ AR_SPOT: st.spot });
  return { ok: true };
}

/** GET ar_spot_photo { tripKey, tripId? } → the photo as a data URL. */
function webArSpotPhoto_(p) {
  var key = arKey_(p), s = arState_().spot[key];
  if (!s || !s.fileId) return { ok: false, error: 'No photo of where you parked.' };
  var file = DriveApp.getFileById(s.fileId), blob = file.getBlob();
  if (blob.getBytes().length > 4 * 1024 * 1024) { try { blob = file.getThumbnail(); } catch (e) {} }
  return { ok: true, dataUrl: 'data:' + (blob.getContentType() || 'image/jpeg') + ';base64,' + Utilities.base64Encode(blob.getBytes()) };
}

// ---- nightly -----------------------------------------------------------------------------------

/** Trips in the next 30 days, as arTrip_ wants them. */
function arUpcoming_() {
  var out = [];
  try {
    (getUpcomingTravel_(readPTOConfig_()) || []).forEach(function(t) {
      if (!t.startDate || !t.endDate || t.daysAway > 30) return;
      out.push({ tripKey: t.startDate + '|' + t.label, tripId: t.tripId || '', startDate: t.startDate, endDate: t.endDate, label: t.label });
    });
  } catch (e) { Logger.log('AirportRide: trip list failed — ' + e.message); }
  return out;
}

/** Nightly: Gmail (Uber receipts, parking confirmations), the rates check, then the flags. */
function checkAirportRide_() {
  var out = { trips: 0, flags: 0, rides: 0, confirmations: 0, rateChecks: 0 };
  var cfg = getConfigValues() || {}, today = arToday_(), upcoming = arUpcoming_();
  try { out.rides = arScanUber_(cfg); } catch (e) { out.uberError = e.message; Logger.log('checkAirportRide_: Uber scan (non-fatal) — ' + e.message); }
  var st = arState_(), trips = [];
  upcoming.forEach(function(p) { try { var t = arTrip_(p, st, cfg); if (t.applies) trips.push(t); } catch (e) { Logger.log('checkAirportRide_: ' + p.tripKey + ' — ' + e.message); } });
  try { out.confirmations = arScanParking_(trips, cfg); } catch (e) { out.parkError = e.message; Logger.log('checkAirportRide_: parking scan (non-fatal) — ' + e.message); }
  st = arState_();
  trips.forEach(function(t) { t.res = st.res[t.key] || null; t.choice = st.choice[t.key] || null; });
  try { out.rateChecks = arRateChecks_(trips, today); } catch (e) { out.rateError = e.message; Logger.log('checkAirportRide_: rate check (non-fatal) — ' + e.message); }
  var flagSheet = getSpreadsheet().getSheetByName(TABS.FLAGS), wanted = arFlags_(trips, today);
  if (flagSheet) upsertKeyedFlags_(flagSheet, AR_FLAG_PREFIX_, 'Airport ride', wanted, today);
  out.trips = trips.length; out.flags = Object.keys(wanted).length;
  arSave_({ AR_RES: arPrune_(st.res, today), AR_CHOICE: arPrune_(st.choice, today), AR_SPOT: arPrune_(st.spot, today) });
  return out;
}

/** Uber receipt emails from the last 3 days → rides to or from a home airport. → how many were added. */
function arScanUber_(cfg) {
  var st = arState_(), seen = st.seen, asked = 0, add = [], since = arCfg_(cfg, 'IAD').since;
  GmailApp.search('newer_than:3d -in:spam -in:trash from:uber.com', 0, 10).forEach(function(t) {
    t.getMessages().forEach(function(m) {
      var mid = m.getId();
      if (seen.indexOf(mid) !== -1 || asked >= AR_SCAN_MAX_) return;
      seen.push(mid);
      var subject = m.getSubject() || '', body = m.getPlainBody() || '';
      if (!/(trip|ride|receipt)/i.test(subject) || !arAirportOf_(body.slice(0, 6000))) return;
      asked++;
      var x = callClaudeJson_('This is an Uber email. If it is the receipt for a ride, return ONLY JSON {"rides":[{"date":"YYYY-MM-DD","pickup":"","dropoff":"","total":number}]}, else {"rides":[]}.\n\nSubject: ' +
        subject.slice(0, 200) + '\n\n' + body.slice(0, 3500), null, { maxTokens: 300, task: 'email_parse' });
      add = add.concat(arCleanRides_((x && x.rides) || [], since, 'Email'));
    });
  });
  var before = st.rides.length, rides = arMergeRides_(st.rides, add);
  arSave_({ AR_SEEN: seen.slice(-200), AR_RIDES: rides });
  return rides.length - before;
}

/** Parking confirmation emails → saved on the trip they match (airport, and the day you leave). → how many. */
function arScanParking_(trips, cfg) {
  if (!trips.length) return 0;
  var st = arState_(), seen = st.seen, asked = 0, matched = 0;
  var q = 'newer_than:14d -in:spam -in:trash (from:flydulles.com OR from:flyreagan.com OR from:mwaa.com OR from:parkon.com OR from:bwiairport.com OR (parking (confirmation OR reservation)))';
  GmailApp.search(q, 0, 10).forEach(function(t) {
    t.getMessages().forEach(function(m) {
      var mid = m.getId();
      if (seen.indexOf(mid) !== -1 || asked >= AR_SCAN_MAX_) return;
      var subject = m.getSubject() || '', from = m.getFrom() || '', body = m.getPlainBody() || '';
      seen.push(mid);
      if (!arLooksLikeParking_(subject, from, body)) return;
      asked++;
      var x = callClaudeJson_('This email may confirm an airport parking reservation. Return ONLY JSON: {"isParking":true|false,"airport":"IAD|DCA|BWI","lot":"","conf":"confirmation number",' +
        '"entry":"YYYY-MM-DD HH:mm","exit":"YYYY-MM-DD HH:mm","cancel":"the cancellation or change terms, one short sentence","paid":number or null}. A cancellation email is isParking false.\n\nSubject: ' +
        subject.slice(0, 200) + '\nFrom: ' + from.replace(/<[^>]*>/g, '').trim().slice(0, 80) + '\n\n' + body.slice(0, 4000), null, { maxTokens: 350, task: 'email_parse' });
      if (!x || !x.isParking) return;
      var air = arText_(x.airport).toUpperCase(), entry = arText_(x.entry).slice(0, 16), day = entry.slice(0, 10);
      var trip = trips.filter(function(tr) { return tr.legs.airport === air && /^\d{4}-\d{2}-\d{2}$/.test(day) && Math.abs(arDayDiff_(tr.legs.outDate, day)) <= 1; })[0];
      if (!trip) return;
      var res = { conf: arText_(x.conf).slice(0, 40), lot: arText_(x.lot).slice(0, 60), entry: entry, exit: arText_(x.exit).slice(0, 16), cancel: arText_(x.cancel).slice(0, 200),
        paid: arNum_(x.paid), airport: air, back: trip.legs.backDate, from: Utilities.formatDate(m.getDate(), Session.getScriptTimeZone(), 'MMM d') };
      st.res[trip.key] = res; matched++;
      // What you paid per day is the rate from now on.
      var days = /^\d{4}-\d{2}-\d{2}/.test(res.exit) ? Math.max(1, arDayDiff_(day, res.exit.slice(0, 10))) : trip.legs.days;
      if (res.paid > 0) { try { veraSetSetting_('ar_rate_' + air, String(arRound_(res.paid / days))); } catch (e) { Logger.log('arScanParking_: rate not saved — ' + e.message); } }
    });
  });
  arSave_({ AR_SEEN: seen.slice(-200), AR_RES: st.res });
  return matched;
}

/** Pure: strip a page to text, keeping what's near the lot's name or a daily rate. */
function arPageText_(html, lot) {
  var t = String(html || '').replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
  var words = String(lot || '').split(/[\s\/]+/).filter(function(w) { return w.length > 2; }), keep = [];
  var re = /(daily|per day|\/day|24 hours|garage|economy|lot)/ig, m;
  while ((m = re.exec(t)) && keep.length < 40) keep.push(t.slice(Math.max(0, m.index - 200), m.index + 200));
  words.forEach(function(w) { var i = t.toLowerCase().indexOf(w.toLowerCase()); if (i !== -1) keep.unshift(t.slice(Math.max(0, i - 300), i + 500)); });
  return (keep.length ? keep.join(' … ') : t).slice(0, 7000);
}

/** About 12 days before a trip, once: read the airport's rates page and update the rate if it changed. */
function arRateChecks_(trips, today) {
  var st = arState_(), done = 0;
  trips.forEach(function(t) {
    var left = arDayDiff_(today, t.legs.outDate), last = st.ratechk[t.legs.airport];
    if (done >= 1 || left < 0 || left > AR_RATECHK_DAYS_ || (last && last.trip === t.key) || !t.cfg.page) return;
    done++;
    var rec = { at: today, trip: t.key, ok: false, rate: t.cfg.rate, was: t.cfg.rate, note: '' };
    try {
      var resp = UrlFetchApp.fetch(t.cfg.page, { muteHttpExceptions: true, followRedirects: true, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; VERA parking rates)' } });
      if (resp.getResponseCode() >= 400) throw new Error('HTTP ' + resp.getResponseCode());
      var x = callClaudeJson_('From this airport parking page, what is the daily rate (one day, 24 hours) at "' + t.cfg.lot + '"? Return ONLY JSON {"found":true|false,"lot":"","daily":number}.\n\n' +
        arPageText_(resp.getContentText(), t.cfg.lot), null, { maxTokens: 150, task: 'parking_rate' });
      var daily = x && x.found ? arNum_(x.daily) : null;
      // AI off or down (no answer at all): the "$NN per day" next to the lot's name, else the saved rate stays (#260 phase 5c).
      if (x == null && typeof wnDailyRate_ === 'function') { daily = wnDailyRate_(wnText_(resp.getContentText()), t.cfg.lot); if (daily != null) rec.noAi = true; }
      if (daily == null || daily <= 0 || daily > 200) throw new Error('no rate on the page');
      rec.ok = true; rec.rate = daily;
      if (Math.abs(daily - t.cfg.rate) >= 0.5) { veraSetSetting_('ar_rate_' + t.legs.airport, String(daily)); rec.note = 'Rate changed: ' + arMoney_(t.cfg.rate) + ' → ' + arMoney_(daily) + '/day.'; }
      else rec.note = 'Rate unchanged at ' + arMoney_(daily) + '/day.';
      if (rec.noAi) rec.note += ' (Read without AI.)';
    } catch (e) { rec.note = 'Couldn’t read the rates page (' + e.message + '); kept ' + arMoney_(t.cfg.rate) + '/day.'; }
    st.ratechk[t.legs.airport] = rec;
  });
  if (done) arSave_({ AR_RATECHK: st.ratechk });
  return done;
}

// ---- chat --------------------------------------------------------------------------------------

/** Chat: "the Uber to IAD was $62" → a fare learned. */
function arChatFare_(airport, fare, date) {
  var r = webArRide_({ airport: arText_(airport).toUpperCase(), fare: fare, date: arText_(date) || arToday_() });
  return r.ok ? 'Noted: ' + arText_(airport).toUpperCase() + ' $' + (arNum_(fare) || 0).toFixed(2) + '. ' + r.rides + ' Uber rides on file for the airport advice.' : 'Couldn’t: ' + r.error;
}
