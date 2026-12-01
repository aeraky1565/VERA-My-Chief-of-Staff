// ============================================================
// VERA — EmailNoAi.js  (issue #260, phase 4: emails without AI)
// ============================================================
//
// BOOKING EMAILS (EmailParser.js runEmailScan_). When AI is down, each candidate email is read by
// enRead_ instead of being dropped:
//   1. markup   the booking data many airlines, hotels, car firms and restaurants embed in the email
//               (schema.org JSON-LD: FlightReservation, LodgingReservation, RentalCarReservation,
//               FoodEstablishmentReservation, EventReservation, TrainReservation, BusReservation)
//   2. learned  a per-sender rule learned from an earlier AI read (VERA Rules, kind 'email'): the
//               booking type, and the words printed before the date and the confirmation code
//   3. plain    patterns only (a confirmation code, a flight number, a date). Never sure on its own.
// A markup or learned read is "sure" (type, date and a title) and goes down the normal path, marked
// "read without AI · check it". An unsure read that still looks like a booking (a date or a
// confirmation code) becomes a "Check this booking" flag. Anything else is left unprocessed with the
// Gmail label VERA/No AI, so the scan picks it up again once AI is back.
//
// INBOX SORTING (EmailAdmin.js runEmailAdmin_). Each AI sort teaches a rule per sender (kind
// 'sender': the category it was given). Your own label changes win: at the next sort VERA reads the
// VERA/* labels on the last batch, and a sender you moved becomes yours. When AI is down a known
// sender gets its label, an email with an unsubscribe link is Promotional, and the rest is left for
// AI. No draft replies are written without AI.
//
// Rules store patterns and results only (a sender domain or address, a type, a few label words, a
// category): never an email's text.

var EN_NOAI_LABEL_ = 'VERA/No AI';
var EN_NOAI_QUERY_ = 'label:vera-no-ai';
var EN_TYPES_ = ['dining', 'hotel', 'flight', 'show', 'activity', 'car_rental', 'spa', 'tour', 'manual'];
var EN_CONF_RE_ = /\b(?:confirmation|conf(?:\.|\b)|booking|reservation|record locator|reference|ref(?:\.|\b)|itinerary)\s*(?:number|no\.?|code|#)?\s*[#:]?\s*([A-Z0-9]{5,10})\b/gi;
/** Pure: the first confirmation code in a text: after a confirmation word, with a digit or all capitals. */
function enConf_(text) {
  var re = new RegExp(EN_CONF_RE_.source, 'gi'), m;
  while ((m = re.exec(String(text || '')))) { if (/\d/.test(m[1]) || (m[1] === m[1].toUpperCase() && m[1].length >= 6)) return m[1]; }
  return '';
}
/** Pure: the place a confirmation subject names ("Your reservation at Le Diplomate is confirmed" → Le Diplomate). */
function enSubjectPlace_(subject) {
  var m = String(subject || '').match(/\b(?:at|with|for)\s+([A-Z][^,!|–\-]{1,60}?)(?:\s+(?:is|has been|was)\s+confirmed|\s+confirmed|\s+on\s+\w|[,!|–\-]|$)/);
  return m ? enStr_(m[1], 80) : '';
}
var EN_FLIGHT_RE_ = /\b([A-Z][A-Z0-9])\s?(\d{1,4})\b/;

// ---- small pure helpers ------------------------------------------------------------------

function enStr_(v, max) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max || 200); }
function enName_(v) { return typeof v === 'string' ? enStr_(v, 120) : v && typeof v === 'object' ? enStr_(v.name || v.iataCode || '', 120) : ''; }
/** Pure: "2027-01-10T08:15:00-05:00" → { date: '2027-01-10', time: '08:15' } as written (local to the place). */
function enIso_(v) {
  var m = String(v || '').match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2}))?/);
  return m ? { date: m[1], time: m[2] ? m[2] + ':' + m[3] : '' } : { date: '', time: '' };
}
function enAddress_(a) {
  if (!a) return '';
  if (typeof a === 'string') return enStr_(a, 160);
  if (a.address) return enAddress_(a.address) || enName_(a);
  return enStr_([a.streetAddress, a.addressLocality, a.addressRegion].filter(Boolean).join(', '), 160) || enName_(a);
}
/** Pure: the sender's address and domain from a From header ("Delta <noreply@delta.com>"). */
function enSender_(from) {
  var f = String(from || ''), m = f.match(/<([^>]+)>/), addr = (m ? m[1] : f).trim().toLowerCase();
  var name = enStr_(f.replace(/<[^>]*>/, '').replace(/"/g, ''), 80);
  var dom = (addr.split('@')[1] || '').replace(/^(mail|email|e|em|info|reply|news|t|mg|notify|notifications)\./, '');
  return { addr: addr, domain: dom, name: name && name.indexOf('@') === -1 ? name : '' };
}

// ---- 1. markup (schema.org JSON-LD) -------------------------------------------------------

/** Pure: every JSON-LD object in an HTML body (arrays and @graph flattened). */
function enLdBlocks_(html) {
  var out = [], re = /<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi, m;
  var add = function(x) { if (Array.isArray(x)) x.forEach(add); else if (x && typeof x === 'object') { if (Array.isArray(x['@graph'])) add(x['@graph']); else out.push(x); } };
  while ((m = re.exec(String(html || '')))) {
    var raw = m[1].replace(/<!--|-->/g, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim();
    try { add(JSON.parse(raw)); } catch (e) {}
  }
  return out;
}

/**
 * Pure: a booking from the email's markup → { basic, rich, via:'markup' } or null.
 * basic: {type, title, date, startTime, endTime, location}; rich: the parser's rich fields.
 */
function enMarkup_(html) {
  var blocks = enLdBlocks_(html), types = function(b) { return [].concat(b['@type'] || []).map(String); };
  var r = blocks.filter(function(b) { return types(b).some(function(t) { return /Reservation$/.test(t); }); })[0];
  if (!r) return null;
  var t = types(r).filter(function(x) { return /Reservation$/.test(x); })[0], f = r.reservationFor || {}, basic = {}, rich = {};
  rich.confirmationNumber = enStr_(r.reservationNumber || r.confirmationNumber, 40) || null;
  var price = r.totalPrice != null ? r.totalPrice : r.price;
  if (price != null && price !== '' && isFinite(Number(String(price).replace(/[^0-9.]/g, '')))) { rich.totalPaid = Number(String(price).replace(/[^0-9.]/g, '')); rich.totalCurrency = enStr_(r.priceCurrency, 3) || null; }
  if (r.partySize != null) rich.partySize = Number(r.partySize) || null;
  if (t === 'FlightReservation') {
    var dep = enIso_(f.departureTime), arr = enIso_(f.arrivalTime), air = f.airline || {}, code = enStr_(air.iataCode || '', 3);
    var from = enStr_((f.departureAirport || {}).iataCode, 3), to = enStr_((f.arrivalAirport || {}).iataCode, 3);
    basic = { type: 'flight', title: enStr_((code ? code + ' ' : (enName_(air) ? enName_(air) + ' ' : '')) + enStr_(f.flightNumber, 10) + (from && to ? ' ' + from + '→' + to : ''), 120),
      date: dep.date, startTime: dep.time, endTime: arr.date === dep.date ? arr.time : '', location: enName_(f.departureAirport) || from };
    rich.flightNum = enStr_(f.flightNumber, 10) || null; rich.airline = enName_(air) || code || null; rich.origin = from || null; rich.dest = to || null;
    var seat = r.airplaneSeat || (r.reservedTicket && r.reservedTicket.ticketedSeat && r.reservedTicket.ticketedSeat.seatNumber);
    if (seat) rich.seatAssignment = enStr_(seat, 10);
  } else if (t === 'LodgingReservation') {
    var ci = enIso_(r.checkinTime || r.checkinDate), co = enIso_(r.checkoutTime || r.checkoutDate);
    basic = { type: 'hotel', title: enName_(f), date: ci.date, startTime: ci.time, endTime: '', location: enAddress_(f) };
    if (co.date) rich.checkOutDate = co.date;
  } else if (t === 'RentalCarReservation') {
    var pu = enIso_(r.pickupTime), dr = enIso_(r.dropoffTime);
    basic = { type: 'car_rental', title: enName_(f.rentalCompany || f.brand || r.provider || f), date: pu.date, startTime: pu.time, endTime: '', location: enAddress_(r.pickupLocation) };
    if (dr.date) rich.returnDate = dr.date;
  } else if (t === 'FoodEstablishmentReservation') {
    var st = enIso_(r.startTime || r.startDate);
    basic = { type: 'dining', title: enName_(f), date: st.date, startTime: st.time, endTime: '', location: enAddress_(f) };
  } else if (t === 'EventReservation') {
    var es = enIso_(f.startDate || r.startTime);
    basic = { type: 'show', title: enName_(f), date: es.date, startTime: es.time, endTime: '', location: enAddress_(f.location) };
  } else if (t === 'TrainReservation' || t === 'BusReservation') {
    var td = enIso_(f.departureTime);
    var num = enStr_(f.trainNumber || f.busNumber || '', 20), fromS = enName_(f.departureStation || f.departureBusStop), toS = enName_(f.arrivalStation || f.arrivalBusStop);
    basic = { type: 'manual', title: enStr_((t === 'TrainReservation' ? 'Train ' : 'Bus ') + num + (fromS && toS ? ' ' + fromS + ' → ' + toS : ''), 120), date: td.date, startTime: td.time, endTime: '', location: fromS };
  } else return null;
  return { basic: basic, rich: rich, via: 'markup' };
}

// ---- 2 & 3. learned rule, plain patterns ------------------------------------------------------

/** Pure: the words right before a value in the text (a field label), or ''. */
function enLabelBefore_(text, value) {
  var t = String(text || ''), v = String(value || '');
  if (v.length < 3) return '';
  var at = t.indexOf(v); if (at === -1) return '';
  var before = t.slice(Math.max(0, at - 40), at).toLowerCase().replace(/[^a-z ]+/g, ' ')
    .replace(/\b(mon|tues|wednes|thurs|fri|satur|sun)day\b|\b(mon|tue|wed|thu|fri|sat|sun)\b|\b(am|pm)\b/g, ' ').replace(/\s+/g, ' ').trim();
  return before.split(' ').slice(-2).join(' ');
}
/** Pure: the token right after a label in the text. */
function enAfter_(text, label, re) {
  if (!label) return '';
  var low = String(text || '').toLowerCase(), words = label.split(' '), from = 0, at = -1;
  var pat = new RegExp(words.map(function(w) { return w.replace(/[^a-z]/g, ''); }).filter(String).join('[^a-z0-9]+'), 'i');
  var m = pat.exec(low.slice(from)); if (!m) return '';
  at = m.index + m[0].length;
  var tail = String(text).slice(at, at + 60), v = tail.match(re);
  return v ? v[v.length > 1 && v[1] ? 1 : 0] : '';
}

/** Pure: a plain-pattern read (and a learned rule when given) → { basic, rich, via, conf } (never sure alone). */
function enPlain_(subject, text, sender, rule, today) {
  var all = String(subject || '') + '\n' + String(text || ''), basic = { type: '', title: '', date: '', startTime: '', endTime: '', location: '' }, rich = {};
  var conf = rule && rule.conf ? enAfter_(all, rule.conf, /([A-Z0-9]{5,10})\b/) : '';
  if (!conf) conf = enConf_(all);
  if (conf) rich.confirmationNumber = conf;
  var dateTxt = rule && rule.date ? enAfter_(all, rule.date, /([A-Za-z]{3,9}\.? \d{1,2}(?:, \d{4})?|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|\d{4}-\d{2}-\d{2})/) : '';
  var ds = typeof prDates_ === 'function' ? prDates_(dateTxt || all, today, false).filter(function(d) { return !today || d.ymd >= today; }) : [];
  basic.date = ds.length ? ds[0].ymd : '';
  var tm = typeof cnaTime_ === 'function' ? cnaTime_(' ' + (dateTxt ? all.slice(all.indexOf(dateTxt)) : all).slice(0, 120)) : null;
  if (tm) basic.startTime = tm.hhmm;
  var fl = all.match(EN_FLIGHT_RE_), low = all.toLowerCase();
  basic.type = rule && rule.type ? rule.type
    : /\b(flight|boarding pass|depart(ure|s)?|e-?ticket|airline)\b/.test(low) && fl ? 'flight'
    : /\b(check-?in|check-?out|hotel|your stay|nights?)\b/.test(low) ? 'hotel'
    : /\b(rental car|car rental|pick-?up location|vehicle)\b/.test(low) ? 'car_rental'
    : /\b(table|party of|dinner|lunch|brunch|restaurant|opentable|resy)\b/.test(low) ? 'dining'
    : /\b(tickets?|show|concert|seats?|venue)\b/.test(low) ? 'show' : 'manual';
  if (basic.type === 'flight' && fl) rich.flightNum = fl[1] + fl[2];
  basic.title = enSubjectPlace_(subject) || enStr_(sender && sender.name || (sender && sender.domain || '').split('.')[0] || subject, 80);
  return { basic: basic, rich: rich, via: rule ? 'learned' : 'plain' };
}

/** Pure: is a read sure enough to write a row? Markup or learned, with a type, a date and a title. */
function enSure_(r) { return !!(r && (r.via === 'markup' || r.via === 'learned') && r.basic.type && EN_TYPES_.indexOf(r.basic.type) !== -1 && r.basic.type !== 'manual' || r && r.via === 'markup' && r.basic.type === 'manual') && !!(r.basic.date && r.basic.title); }
/** Pure: does an unsure read still look like a booking? */
function enLooksLike_(r) { return !!(r && (r.basic.date || r.rich.confirmationNumber)); }

/**
 * Reads one booking email without AI. cand: {subject, html, body, from}. rules: prRules_().
 * → { basic, rich, via: 'markup'|'learned'|'plain', sure, looks, key }
 */
function enRead_(cand, rules, today) {
  var r = enMarkup_(cand.html);
  var snd = enSender_(cand.from), key = snd.domain;
  if (!r) {
    var e = key && rules && rules.email && rules.email[key], rule = e && e.status !== 'review' ? e.rule : null;
    r = enPlain_(cand.subject, cand.body, snd, rule, today);
  }
  r.sure = enSure_(r); r.looks = r.sure || enLooksLike_(r); r.key = key;
  r.rich.readWithoutAi = r.via;
  return r;
}

/**
 * Pure: the sender rule to learn from an AI read (type, and the label words before the date and the
 * confirmation code). Kept only when reading the same email with it gives back AI's type, date and code.
 */
function enLearn_(cand, basic, rich, today) {
  var snd = enSender_(cand.from); if (!snd.domain || !basic || !basic.type || !basic.date) return [];
  if (enMarkup_(cand.html)) return [];   // the markup already reads it
  var all = String(cand.subject || '') + '\n' + String(cand.body || ''), conf = enStr_(rich && rich.confirmationNumber, 20);
  var dateTxt = ''; (typeof prDates_ === 'function' ? prDates_(all, today, false) : []).some(function(d) { if (d.ymd === basic.date) { dateTxt = all.slice(d.at, d.at + 12); return true; } return false; });
  var rule = { type: basic.type, date: dateTxt ? enLabelBefore_(all, dateTxt) : '', conf: conf ? enLabelBefore_(all, conf) : '' };
  var back = enPlain_(cand.subject, cand.body, snd, rule, today);
  if (back.basic.type !== basic.type || back.basic.date !== basic.date || (conf && back.rich.confirmationNumber !== conf)) return [];
  return [{ kind: 'email', key: snd.domain, rule: rule, ev: 'learn' }];
}

// ---- the No-AI queue label -------------------------------------------------------------------

function enLabel_() { try { return GmailApp.getUserLabelByName(EN_NOAI_LABEL_) || GmailApp.createLabel(EN_NOAI_LABEL_); } catch (e) { return null; } }
function enQueue_(cand) { try { var l = enLabel_(); if (l && cand.thread) l.addToThread(cand.thread); } catch (e) {} }
function enUnqueue_(cand) { try { var l = GmailApp.getUserLabelByName(EN_NOAI_LABEL_); if (l && cand.thread) l.removeFromThread(cand.thread); } catch (e) {} }

// ---- inbox sorting without AI ------------------------------------------------------------------

/** Pure: the key a sender's rule is kept under: the address. */
function enSenderKey_(from) { return enSender_(from).addr; }
/** Pure: does an email look like a mailing (an unsubscribe header or link)? */
function enIsPromo_(listUnsub, body) { return !!enStr_(listUnsub) || /\bunsubscribe\b/i.test(String(body || '')); }

/**
 * Pure: sort a batch without AI. items: [{id, from, listUnsub, body}], rules: prRules_().
 * → { sorted: [{id, category, via}], left: [id] }
 */
function enSortNoAi_(items, rules) {
  var map = (rules && rules.sender) || {}, sorted = [], left = [];
  (items || []).forEach(function(it) {
    var e = map[enSenderKey_(it.from)];
    if (e && e.status !== 'review' && e.rule && EA_LABELS[e.rule.category]) sorted.push({ id: it.id, category: e.rule.category, via: 'learned' });
    else if (enIsPromo_(it.listUnsub, it.body)) sorted.push({ id: it.id, category: 'promotional', via: 'rules' });
    else left.push(it.id);
  });
  return { sorted: sorted, left: left };
}

/** Pure: the sender rules an AI sort teaches. */
function enSortLearn_(items, classifications) {
  var byId = {}; (items || []).forEach(function(i) { byId[i.id] = i; });
  return (classifications || []).filter(function(c) { return c && byId[c.id] && EA_LABELS[c.category] && enSenderKey_(byId[c.id].from); })
    .map(function(c) { return { kind: 'sender', key: enSenderKey_(byId[c.id].from), rule: { category: c.category }, ev: 'learn' }; });
}

/**
 * Pure: your corrections since the last sort. last: [{thread, key, category}]; now: {thread: [categories on it now]}.
 * A thread that now carries exactly one other VERA label → that sender's rule becomes yours.
 */
function enSortCorrections_(last, now) {
  return (last || []).filter(function(l) { var cats = now[l.thread] || []; return cats.length === 1 && cats[0] !== l.category && l.key; })
    .map(function(l) { return { kind: 'sender', key: l.key, rule: { category: now[l.thread][0] }, source: 'you', ev: 'you' }; });
}
