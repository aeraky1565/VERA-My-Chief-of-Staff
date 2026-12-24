// ============================================================
// TripDetails.js — what a trip is for, and asking when VERA doesn't know (#280)
// ============================================================
//
// A trip already carries its purpose: TripMeta has Context (the kind of trip), Notes (the trip
// briefing: who you're seeing, what's planned) and Characteristics, and the Itinerary shows how
// full it is. tripDetails_ is the one reader the emails and Discover use.
//
// When something is missing, VERA asks. Nightly, for a trip starting within 30 days or the one
// you're on, a blank Context or Notes raises ONE flag for the trip (Key TRIPINFO|<Trip ID>),
// holding every open question. Other features add questions they needed answered with
// tdAskTrip_ (the weekend memo: "whose baby, and when is it due?").
//
// Answers are added, never replaced: the kind of trip fills Context; every other answer goes on
// the end of the trip's Notes with the date — "<what you wrote> · Dec 14: <answer>". A question
// you answer or mark Not needed isn't asked again. The flag clears itself when nothing is open.
//
// State per trip (VERA State, running note "TD|<id>"): {tripKey, label, start, end, ask, answered, skip, extra}.

var TD_FLAG_PREFIX_ = 'TRIPINFO|';
var TD_KINDS_ = ['Working Trip', 'Business Trip', 'Family Trip', 'Visiting Family', 'Visiting Friends', 'Vacation', 'Anniversary Trip', 'Solo Adventure'];
var TD_BASE_Q_ = {
  kind: 'What kind of trip is it?',
  notes: 'What’s it for? Who you’re seeing, and anything already planned.',
};
var TD_STAY_ = /^(hotel|arranged_stay|stay|airbnb|rental|lodging)$/i;
var TD_MOVE_ = /^(flight|train|bus|car|car_rental|transfer|ferry|drive|road_trip|parking|cruise)$/i;

/** Pure: how full the trip is, from its Itinerary rows: 'open' (nothing but the stay and travel), 'some', 'full' (4+ plans). */
function tdPace_(rows) {
  var planned = (rows || []).filter(function(r) { var t = String(r[2] || '').trim(); return t && !TD_STAY_.test(t) && !TD_MOVE_.test(t); }).length;
  return planned === 0 ? 'open' : planned >= 4 ? 'full' : 'some';
}

/** Pure: the open questions. meta: {context, notes}; st: the trip's state. → [{id, q}] */
function tdQuestions_(meta, st) {
  st = st || {};
  var done = {};
  (st.answered || []).concat(st.skip || []).forEach(function(id) { done[id] = true; });
  var out = [];
  if (!String((meta && meta.context) || '').trim() && !done.kind) out.push({ id: 'kind', q: TD_BASE_Q_.kind });
  if (!String((meta && meta.notes) || '').trim() && !done.notes) out.push({ id: 'notes', q: TD_BASE_Q_.notes });
  (st.extra || []).forEach(function(x) { if (x && x.id && x.q && !done[x.id]) out.push({ id: x.id, q: x.q }); });
  return out;
}

/** Pure: the trips to check — the one you're on, and any starting within 30 days. Family-calendar trips aren't yours. */
function tdTripsToCheck_(trips, todayIso) {
  var in30 = tdtAddDays_(todayIso, 30);
  return (trips || []).filter(function(t) {
    if (!t || t.isExtendedFamily || !t.startDate || !t.endDate) return false;
    return (t.startDate <= todayIso && t.endDate >= todayIso) || (t.startDate > todayIso && t.startDate <= in30);
  });
}

/** Pure: 'yyyy-MM-dd' + n days. */
function tdtAddDays_(iso, n) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return '';
  var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + n));
  return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
}

/** Pure: "Dec 14" from 'yyyy-MM-dd'. */
function tdShort_(iso) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  return m ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m[2] - 1] + ' ' + (+m[3]) : '';
}

/** Pure: the flag for a trip with open questions. → {flag, reason, urgency} */
function tdFlagFor_(trip, qs) {
  var label = String(trip.label || 'Your trip').replace(/^(vacation|trip|holiday|travel)\s*[:\-]\s*/i, '');
  var when = ' (' + tdShort_(trip.startDate) + ' – ' + tdShort_(trip.endDate) + ')';
  var only = qs.length === 1 ? qs[0] : null;
  var head = qs.some(function(x) { return x.id === 'kind' || x.id === 'notes'; }) ? 'what’s this trip for?'
           : qs.length + ' thing' + (qs.length === 1 ? '' : 's') + ' VERA doesn’t know';
  return {
    flag: label + when + ': ' + head,
    reason: (only ? only.q + ' ' : qs.map(function(x) { return x.q; }).join(' · ') + ' ') +
            'The weekend memo, Discover and packing plan around it. Answer on this card; it’s added to the trip’s notes.',
    urgency: 'Medium',
  };
}

/** Pure: an answer made safe for a sheet cell: one line, no formula start, at most 400 characters. */
function tdText_(s) {
  return String(s == null ? '' : s).replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^[=+\-@]+\s*/, '').slice(0, 400);
}

/** Pure: notes with answers added on the end, dated — never replacing what's there. */
function tdAppendNotes_(notes, answers, dateLabel) {
  var base = String(notes || '').trim();
  var adds = (answers || []).map(tdText_).filter(Boolean).filter(function(a) { return base.indexOf(a) === -1; });
  if (!adds.length) return base;
  var tail = adds.map(function(a) { return (dateLabel ? dateLabel + ': ' : '') + a; }).join(' · ');
  return base ? base + ' · ' + tail : tail;
}

function tdToday_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function tdIdFor_(tripKey) {
  var id = '';
  try { id = typeof tripIdForKey_ === 'function' ? String(tripIdForKey_(tripKey) || '') : ''; } catch (e) { id = ''; }
  return id || String(tripKey || '').replace(/[^A-Za-z0-9|_-]/g, '_').slice(0, 80);
}
function tdState_(id) { try { var s = JSON.parse(veraNoteGet_('TD|' + id) || '{}'); return s && typeof s === 'object' ? s : {}; } catch (e) { return {}; } }
function tdStateSet_(id, st) { veraNoteSet_('TD|' + id, JSON.stringify(st || {})); }

/**
 * One trip's details: {context, notes, characteristics, pace, traveler}. The one reader the emails,
 * Discover and the memo use. Never throws.
 */
function tripDetails_(tripKey) {
  var out = { context: '', notes: '', characteristics: '', pace: 'open', traveler: '' };
  try {
    var m = webGetTripMeta_({ parameter: { tripKey: tripKey } }) || {};
    out.context = String(m.context || '').trim(); out.notes = String(m.notes || '').trim();
    out.characteristics = String(m.characteristics || '').trim(); out.traveler = String(m.traveler || '').trim();
  } catch (e) { Logger.log('tripDetails_: ' + e.message); }
  try {
    var sh = getSpreadsheet().getSheetByName(TABS.ITINERARY);
    if (sh && sh.getLastRow() >= 2) {
      var rows = sh.getRange(2, 1, sh.getLastRow() - 1, ITINERARY_HEADERS.length).getValues()
        .filter(function(r) { return tripRowIs_(r[1], r[ITINERARY_HEADERS.length - 1], tripKey); });
      out.pace = tdPace_(rows);
    }
  } catch (e) { Logger.log('tripDetails_ pace: ' + e.message); }
  return out;
}

/**
 * Another feature needed something the trip's notes don't say: add it to the trip's flag.
 * questions: [{id, q}] (a stable id, so the same question isn't asked twice). → how many were new.
 */
function tdAskTrip_(tripKey, questions) {
  var id = tdIdFor_(tripKey), st = tdState_(id), have = {}, n = 0;
  (st.extra || []).concat((st.answered || []).map(function(x) { return { id: x }; }), (st.skip || []).map(function(x) { return { id: x }; }))
    .forEach(function(x) { have[x.id] = true; });
  st.extra = st.extra || [];
  (questions || []).forEach(function(x) {
    var qid = String((x && x.id) || '').trim(), q = tdText_(x && x.q);
    if (!qid || !q || have[qid]) return;
    st.extra.push({ id: qid, q: q }); have[qid] = true; n++;
  });
  if (n) { st.tripKey = st.tripKey || tripKey; tdStateSet_(id, st); }
  return n;
}

/** Nightly: one flag per trip with open questions; each clears itself when nothing's left. */
function checkTripDetails_() {
  var flagSheet = getSpreadsheet().getSheetByName(TABS.FLAGS);
  if (!flagSheet) return { skipped: 'no flags tab' };
  var today = tdToday_(), wanted = {}, n = 0;
  // A flag you resolved by hand: its questions count as Not needed, so it isn't raised again.
  var handled = {};
  if (flagSheet.getLastRow() >= 2) flagSheet.getRange(2, 9, flagSheet.getLastRow() - 1, 2).getValues().forEach(function(r) {
    var k = String(r[1] || '').trim();
    if (k.indexOf(TD_FLAG_PREFIX_) === 0 && String(r[0]).trim().toLowerCase() === 'yes') handled[k.slice(TD_FLAG_PREFIX_.length)] = true;
  });
  tdTripsToCheck_(getUpcomingTravel_(readPTOConfig_()), today).forEach(function(t) {
    var key = t.startDate + '|' + t.label, id = tdIdFor_(key), meta = tripDetails_(key);
    if (/^victoria$/i.test(meta.traveler)) return;   // her own trip: nothing for your memo to plan
    var st = tdState_(id);
    if (handled[id] && (st.ask || []).length) st.skip = (st.skip || []).concat(st.ask.map(function(x) { return x.id; }));
    var qs = tdQuestions_(meta, st);
    st.tripKey = key; st.label = t.label; st.start = t.startDate; st.end = t.endDate; st.ask = qs;
    tdStateSet_(id, st);
    if (qs.length) { wanted[TD_FLAG_PREFIX_ + id] = tdFlagFor_(t, qs); n++; }
  });
  upsertKeyedFlags_(flagSheet, TD_FLAG_PREFIX_, 'Travel', wanted, today);
  return { flags: n };
}

/** For the Flags screen: what the card asks. → {label, kinds?, qs:[{id,q}]} or null. */
function tdFlagInfo_(key) {
  var k = String(key || '');
  if (k.indexOf(TD_FLAG_PREFIX_) !== 0) return null;
  var st = tdState_(k.slice(TD_FLAG_PREFIX_.length));
  var qs = st.ask || [];
  if (!st.tripKey || !qs.length) return null;
  var out = { label: st.label || '', qs: qs.filter(function(x) { return x.id !== 'kind'; }) };
  if (qs.some(function(x) { return x.id === 'kind'; })) out.kinds = TD_KINDS_.slice();
  return out;
}

/**
 * GET trip_details_save — id: the flag's Key (TRIPINFO|…); kind: one of TD_KINDS_; answers: JSON
 * {questionId: text}; skip: '1' for Not needed. The kind fills Context; answers are added to the
 * end of Notes with the date. → {ok, context, notes, left}
 */
function webTripDetailsSave_(p) {
  p = p || {};
  var key = String(p.id || '').trim();
  if (key.indexOf(TD_FLAG_PREFIX_) !== 0) return { ok: false, error: 'That isn’t a trip details flag.' };
  var id = key.slice(TD_FLAG_PREFIX_.length), st = tdState_(id);
  if (!st.tripKey) return { ok: false, error: 'VERA doesn’t know that trip any more. Refresh Flags.' };
  var kind = String(p.kind || '').trim();
  if (kind && TD_KINDS_.indexOf(kind) === -1) return { ok: false, error: 'Pick one of the kinds of trip shown.' };
  var answers = {};
  try { answers = p.answers ? JSON.parse(p.answers) : {}; } catch (e) { return { ok: false, error: 'The answers didn’t arrive in one piece. Try again.' }; }
  var skip = String(p.skip || '') === '1';
  return veraLocked_(function() {
    var meta = tripDetails_(st.tripKey), asked = (st.ask && st.ask.length) ? st.ask : tdQuestions_(meta, st);
    var notes = meta.notes, context = meta.context;
    st.answered = st.answered || []; st.skip = st.skip || [];
    if (skip) {
      asked.forEach(function(x) { if (st.skip.indexOf(x.id) === -1) st.skip.push(x.id); });
    } else {
      var texts = [];
      asked.forEach(function(x) {
        if (x.id === 'kind') return;
        var a = tdText_(answers[x.id]);
        if (a) { texts.push(a); st.answered.push(x.id); }
      });
      if (!kind && !texts.length) return { ok: false, error: 'Type an answer, or tap Not needed.' };
      if (kind) { webSetTripMeta_({ parameter: { tripKey: st.tripKey, context: kind } }); context = kind; st.answered.push('kind'); }
      if (texts.length) { notes = tdAppendNotes_(meta.notes, texts, tdShort_(tdToday_())); setTripBriefing_(st.tripKey, notes); }
    }
    st.ask = tdQuestions_({ context: context, notes: notes }, st);
    tdStateSet_(id, st);
    if (!st.ask.length) {
      var fs = getSpreadsheet().getSheetByName(TABS.FLAGS);
      if (fs) resolveFlagsWithPrefix_(fs, key, '', true);
    }
    return { ok: true, context: context, notes: notes, left: st.ask.length };
  });
}

// ---- #316: who's going, in words, before you save -----------------------------------
//
// The rules are the ones the rest of VERA already uses: Away mode and pacing skip a trip
// set to Victoria without Ahmed (Pacing.js); the weekend memo stays quiet when he's away
// from the Wednesday through the Sunday (WeekendPlanner.js); readiness checks whoever
// trdIsPerson_ says is going; movement plans skip as mvSkip_ says; clashes as clCollect_.

/** Pure: is Ahmed on a trip with this Traveler field? Blank counts as both (Pacing.js). */
function tdAhmedIn_(tv) { var t = String(tv || '').trim(); return !(t && !/ahmed/i.test(t) && /victoria/i.test(t)); }

/**
 * Pure: what changing who's going does. trip {label, start, end}; ctx {plans: movement plans,
 * clashes: [{flag}] the trip would have with the new traveller}. → lines ({t, warn} for a clash).
 */
function tdTravelerLines_(trip, oldTv, newTv, ctx) {
  ctx = ctx || {}; trip = trip || {};
  var M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var short = function(iso) { var p = String(iso || '').split('-'); return p.length === 3 ? M[+p[1] - 1] + ' ' + (+p[2]) : String(iso || ''); };
  var start = String(trip.start || ''), end = String(trip.end || trip.start || ''), span = short(start) + ' → ' + short(end), out = [];
  var person = function(tv, p) { return typeof trdIsPerson_ === 'function' ? trdIsPerson_(tv, p) : true; };
  var same = String(oldTv || '').trim().toLowerCase() === String(newTv || '').trim().toLowerCase();
  if (same || !start) return out;
  var aOld = tdAhmedIn_(oldTv), aNew = tdAhmedIn_(newTv);
  if (aOld !== aNew) {
    out.push(aNew ? 'Away mode turns on for ' + span : 'Away mode won’t turn on for ' + span);
    var add = function(iso, n) { var p = iso.split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n)); return d.toISOString().slice(0, 10); };
    var dow = function(iso) { var p = iso.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay(); };
    for (var d = start; d <= end; d = add(d, 1)) {
      if (dow(d) !== 6) continue;
      if (add(d, -3) >= start && add(d, 1) <= end) out.push(aNew ? 'No weekend memo for ' + short(d) + ' – ' + short(add(d, 1)) + ': you’re away all weekend' : 'The weekend memo for ' + short(d) + ' – ' + short(add(d, 1)) + ' comes back');
    }
    out.push(aNew ? 'Counts toward Ahmed’s travel pacing' : 'No longer counts toward Ahmed’s travel pacing');
  }
  ['Ahmed', 'Victoria'].forEach(function(p) {
    var was = person(oldTv, p), now = person(newTv, p);
    if (was !== now) out.push(now ? 'Trip readiness checks ' + p + ' too: documents, loyalty numbers' : 'Trip readiness stops checking ' + p);
  });
  (ctx.plans || []).forEach(function(pl) {
    if (!pl || pl.paused || !pl.skip || (pl.start && pl.start > end) || (pl.end && pl.end < start)) return;
    var day = pl.start && pl.start > start ? pl.start : start;
    var skips = function(tv) { return typeof mvSkip_ === 'function' && mvSkip_(pl, day, { trips: [{ start: start, end: end, who: tv }] }) === 'trip'; };
    var was = skips(oldTv), now = skips(newTv);
    if (was !== now) out.push(pl.who + '’s movement plan “' + pl.name + '” ' + (now ? 'skips ' : 'keeps going on ') + short(start) + ' – ' + short(end));
  });
  if (aNew && !aOld) (ctx.clashes || []).forEach(function(c) { out.push({ t: 'Clash: ' + c.flag, warn: true }); });
  if (aOld && !aNew) out.push('Its clash flags, if any, close tonight');
  return out;
}

/** What changing who's going on tripKey to newTv would do, from the trip, the plans and the calendars. */
function tdTravelerPreview_(tripKey, newTv, oldTv) {
  var start = String(tripKey || '').slice(0, 10), label = String(tripKey || '').slice(11), trip = { label: label, start: start, end: start };
  try {
    var t = (getUpcomingTravel_(readPTOConfig_()) || []).filter(function(x) { return x && x.startDate + '|' + x.label === tripKey; })[0];
    if (t) trip = { label: t.label, start: t.startDate, end: t.endDate || t.startDate };
  } catch (e) { Logger.log('tdTravelerPreview_ trip: ' + e.message); }
  if (oldTv === undefined) oldTv = tripDetails_(tripKey).traveler;
  var ctx = { plans: [], clashes: [] };
  try { if (typeof mvPlans_ === 'function') ctx.plans = mvPlans_(); } catch (e) { Logger.log('tdTravelerPreview_ plans: ' + e.message); }
  try {
    if (tdAhmedIn_(newTv) && !tdAhmedIn_(oldTv) && typeof clCollect_ === 'function') {
      var today = clToday_();
      ctx.clashes = clCollect_(clSources_(today), [{ id: tripKey, key: tripKey, label: trip.label, start: trip.start, end: trip.end, who: newTv }], today);
    }
  } catch (e) { Logger.log('tdTravelerPreview_ clashes: ' + e.message); }
  return tdTravelerLines_(trip, oldTv, newTv, ctx);
}
