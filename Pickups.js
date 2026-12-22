// ============================================================
// VERA — Pickups.js (#287)
// Airport pickups: flights someone lands on and one of you drives to meet.
//
// A pickup is either
//   - typed: a flight you add (Travel › Pickups, or Chat "pick up Mom, UA2332 Friday"), with the
//     date, who's on it, the driver and whether they clear customs; or
//   - found: Victoria's flight home from a trip she's on without you (TripMeta Traveler =
//     Victoria): her last flight on the trip's last day. Ahmed drives by default; changeable.
// Your own flights home are never pickups (you drive back from the lot).
//
// The 15-minute flight trigger (FlightStatus.js) calls pkTick_: the day before, one lookup every
// 6 hours (to place the calendar event); on the day, every 30 minutes until it lands. Same lookup
// as every other flight (Airlabs first, aviationstack as backup).
//   Out by     = landing + bags (20 min; 45 with customs)
//   Leave home = out by − the drive at that hour (AirportDrive.js; Config minutes without Maps)
// Joint Chaos gets "✦ ✈️ Pickup: <who>, <flight>" from leave-home to out-by + 30 min (all day
// until the times are known), moved when the flight moves. The driver gets a Slack DM (Victoria:
// email, when she has no Slack id) on the day: tracking, a change of 15+ minutes, cancelled, landed.
// Kept in VERA State (PICKUPS). Stopping one deletes its event; a found one stays stopped.
// ============================================================

var PK_KEY_ = 'PICKUPS';
var PK_BAGS_MIN_ = 20, PK_CUSTOMS_MIN_ = 45, PK_MOVE_MIN_ = 15, PK_DRIVERS_ = ['Ahmed', 'Victoria'];

function pkText_(v) { return v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); }

/** Pure: "ua 2332" → "UA2332", or '' when it isn't a flight number. */
function pkFlight_(v) {
  var m = /^([A-Z0-9]{2})\s*(\d{1,4})$/.exec(pkText_(v).toUpperCase());
  return m && /[A-Z]/.test(m[1]) ? m[1] + m[2] : '';
}

/** Pure: "HH:mm" + minutes → "HH:mm" (wraps past midnight). */
function pkAdd_(hhmm, mins) {
  var m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm || ''));
  if (!m) return '';
  var t = ((+m[1] * 60 + +m[2] + mins) % 1440 + 1440) % 1440;
  return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
}

/** Pure: "21:40" → "9:40 PM". */
function pkClock_(hhmm) {
  var m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm || ''));
  if (!m) return '';
  var h = +m[1];
  return ((h + 11) % 12 + 1) + ':' + m[2] + ' ' + (h < 12 ? 'AM' : 'PM');
}

/** Pure: the landing time from a status: actual, else estimated, else scheduled ("HH:mm", or ''). */
function pkLands_(st) { return st ? (st.arr_actual || st.arr_estimated || st.arr_scheduled || '') : ''; }

/** Pure: minutes between two "HH:mm" (b − a), within ±12 h. */
function pkDiff_(a, b) {
  var p = function(s) { var m = /^(\d{1,2}):(\d{2})/.exec(String(s || '')); return m ? +m[1] * 60 + +m[2] : null; };
  var x = p(a), y = p(b);
  if (x == null || y == null) return null;
  var d = y - x;
  if (d > 720) d -= 1440;
  if (d < -720) d += 1440;
  return d;
}

/**
 * Pure: the times for a pickup → {lands, outBy, leave}. drive: minutes on the road at that hour
 * (null when unknown: leave is then '').
 */
function pkTimes_(st, intl, drive) {
  var lands = pkLands_(st);
  if (!lands) return { lands: '', outBy: '', leave: '' };
  var outBy = pkAdd_(lands, intl ? PK_CUSTOMS_MIN_ : PK_BAGS_MIN_);
  return { lands: lands, outBy: outBy, leave: drive != null ? pkAdd_(outBy, -drive) : '' };
}

/** Pure: is it a pickup? A typed one always; a flight on a trip only when Victoria is on it without Ahmed. */
function pkIsPickupTrip_(traveler) { return /^victoria$/i.test(pkText_(traveler)); }

/**
 * Pure: what to tell the driver after a lookup → message or ''. prev: what was last said
 * ({lands, said: 'tracking'|…}); cur: {status, lands, outBy, leave}; today: is the pickup today.
 */
function pkNews_(p, prevSaid, cur, today) {
  if (!today || !cur) return '';
  var who = p.who && !/^victoria$/i.test(p.who) ? p.who + '’s ' : (/^victoria$/i.test(p.who) ? 'Victoria’s ' : '');
  var name = who + p.flight;
  var st = String((cur.status && cur.status.status) || '').toLowerCase();
  if (st === 'cancelled' && prevSaid.said !== 'cancelled') return name + ' was cancelled. Check with ' + (p.who || 'them') + ' for the new flight.';
  if (st === 'landed' && prevSaid.said !== 'landed') {
    var s = cur.status || {}, bits = [];
    if (s.arr_gate) bits.push('Gate ' + s.arr_gate);
    if (s.arr_baggage) bits.push('bags on belt ' + s.arr_baggage);
    return name + ' landed' + (cur.lands ? ' at ' + pkClock_(cur.lands) : '') + '.' + (bits.length ? ' ' + bits.join(', ') + '.' : '') + ' Stopped watching it.';
  }
  if (!cur.lands || st === 'landed' || st === 'cancelled') return '';
  var leave = cur.leave ? ' Leave home by ' + pkClock_(cur.leave) + '.' : '';
  if (!prevSaid.said) return 'Tracking ' + name + ': lands ' + pkClock_(cur.lands) + ', out about ' + pkClock_(cur.outBy) + '.' + leave;
  var d = pkDiff_(prevSaid.lands, cur.lands);
  if (d != null && Math.abs(d) >= PK_MOVE_MIN_) return name + ' is ' + Math.abs(d) + ' min ' + (d > 0 ? 'later' : 'earlier') + ': lands ' + pkClock_(cur.lands) + ', out about ' + pkClock_(cur.outBy) + '.' + leave + ' Joint Chaos updated.';
  return '';
}

// ---- the list ------------------------------------------------------------------------------------

function pkList_() { try { var x = JSON.parse(veraStoreGet_(PK_KEY_) || '[]'); return Array.isArray(x) ? x : []; } catch (e) { return []; } }
function pkSave_(list) { veraStoreSet_(PK_KEY_, JSON.stringify(list.slice(-60))); }
function pkTodayIso_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function pkAddDays_(iso, n) { var d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd'); }

/** A pickup for the screen. */
function pkOut_(p) {
  return { id: p.id, flight: p.flight, date: p.date, who: p.who, driver: p.driver, intl: !!p.intl, source: p.source, stopped: !!p.stopped, done: !!p.done,
    lands: p.lands || '', outBy: p.outBy || '', leave: p.leave || '', drive: p.drive == null ? null : p.drive, arr: p.arr || '',
    status: p.status ? String(p.status.status || '') : '', delay: p.status ? Number(p.status.delay_min || 0) : 0, checkedAt: p.checkedAt || 0 };
}

/** GET pickups → upcoming and today's pickups (and the last 3 days'), newest last. */
function webGetPickups_() {
  var today = pkTodayIso_(), from = pkAddDays_(today, -3);
  var list = pkList_().filter(function(p) { return p.date >= from; }).sort(function(a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  return { ok: true, today: today, pickups: list.map(pkOut_) };
}

/** POST pickup_add { flight, date, who, driver, intl } */
function webPickupAdd_(b) {
  b = b || {};
  var flight = pkFlight_(b.flight), date = pkText_(b.date), who = pkText_(b.who).slice(0, 40), driver = PK_DRIVERS_.indexOf(pkText_(b.driver)) !== -1 ? pkText_(b.driver) : 'Ahmed';
  if (!flight) return { ok: false, error: 'That doesn’t read as a flight number (e.g. UA2332).' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: 'Pick the date it lands.' };
  if (date < pkTodayIso_()) return { ok: false, error: 'That date has passed.' };
  if (!who) return { ok: false, error: 'Say who’s on it.' };
  if (/^[=+@]/.test(who)) return { ok: false, error: 'A name can’t start with =, + or @.' };
  var list = pkList_();
  if (list.some(function(p) { return p.flight === flight && p.date === date && !p.stopped; })) return { ok: false, error: flight + ' on that day is already a pickup.' };
  var p = { id: 'PK-' + Date.now().toString(36), flight: flight, date: date, who: who, driver: driver, intl: b.intl === true || String(b.intl) === 'true', source: 'typed', added: new Date().toISOString(), said: {} };
  var cal = pkEvent_(p);
  list.push(p);
  pkSave_(list);
  return { ok: true, pickup: pkOut_(p), message: 'Watching ' + flight + ' for ' + who + ' on ' + date + ' · ' + driver + ' drives.' + (cal ? ' Added “✦ ✈️ Pickup: ' + who + ', ' + flight + '” to ' + cal + '.' : ' (Joint Chaos wasn’t found, so nothing went on the calendar.)') };
}

/** POST pickup_update { id, driver?, intl? } */
function webPickupUpdate_(b) {
  b = b || {};
  var list = pkList_(), p = list.filter(function(x) { return x.id === pkText_(b.id); })[0];
  if (!p) return { ok: false, error: 'That pickup is gone.' };
  if (b.driver !== undefined) { if (PK_DRIVERS_.indexOf(pkText_(b.driver)) === -1) return { ok: false, error: 'Pick Ahmed or Victoria.' }; p.driver = pkText_(b.driver); }
  if (b.intl !== undefined) { p.intl = b.intl === true || String(b.intl) === 'true'; var t = pkTimes_(p.status, p.intl, p.drive); p.lands = t.lands; p.outBy = t.outBy; p.leave = t.leave; }
  pkEvent_(p);
  pkSave_(list);
  return { ok: true, pickup: pkOut_(p), message: 'Saved · ' + p.driver + ' drives' + (p.intl ? ', with customs time.' : '.') };
}

/** POST pickup_stop { id } — stops watching and takes the event off Joint Chaos. A found one stays stopped. */
function webPickupStop_(b) {
  var list = pkList_(), p = list.filter(function(x) { return x.id === pkText_(b && b.id); })[0];
  if (!p) return { ok: false, error: 'That pickup is gone.' };
  p.stopped = true;
  pkDropEvent_(p);
  pkSave_(list);
  return { ok: true, message: 'Stopped watching ' + p.flight + '. Taken off Joint Chaos.' };
}

// ---- the calendar ------------------------------------------------------------------------------

function pkJointCal_() { try { return veraSharedCal_(); } catch (e) { return null; } }

/** Puts (or moves) the pickup's Joint Chaos event. → the calendar's name, or ''. Never throws. */
function pkEvent_(p) {
  try {
    if (p.stopped) return '';
    var cal = pkJointCal_();
    if (!cal) return '';
    var title = '✈️ Pickup: ' + p.who + ', ' + p.flight;
    var desc = [p.driver + ' drives.', p.lands ? 'Lands ' + pkClock_(p.lands) + (p.arr ? ' at ' + p.arr : '') + '.' : 'Times come the day before.',
      p.outBy ? 'Out about ' + pkClock_(p.outBy) + ' (' + (p.intl ? 'customs and bags' : 'bags') + ').' : '', p.leave ? 'Leave home by ' + pkClock_(p.leave) + '.' : ''].filter(Boolean).join('\n');
    var timed = !!(p.leave && p.outBy);
    var start = timed ? new Date(p.date + 'T' + p.leave + ':00') : null;
    if (timed && p.leave > p.outBy) start = new Date(start.getTime() - 86400000);   // leaving before midnight for an after-midnight landing
    var end = timed ? new Date(new Date(p.date + 'T' + p.outBy + ':00').getTime() + 30 * 60000) : null;
    var ev = null;
    if (p.eventId) { try { ev = cal.getEventById(p.eventId); } catch (e) { ev = null; } }
    if (ev) {
      if (ev.getTitle() !== veraTitle_(title)) ev.setTitle(veraTitle_(title));
      try { ev.setDescription(veraDesc_(desc)); } catch (e) {}
      if (timed) ev.setTime(start, end); else if (ev.setAllDayDate) ev.setAllDayDate(new Date(p.date + 'T12:00:00'));
    } else {
      var made = veraCreateEvent_('trips', timed ? { cal: cal, title: title, start: start, end: end, description: desc } : { cal: cal, title: title, day: new Date(p.date + 'T12:00:00'), description: desc });
      p.eventId = made.id;
    }
    return cal.getName();
  } catch (e) { Logger.log('pkEvent_: ' + e.message); return ''; }
}

function pkDropEvent_(p) {
  try { var cal = pkJointCal_(), ev = cal && p.eventId ? cal.getEventById(p.eventId) : null; if (ev) ev.deleteEvent(); p.eventId = ''; } catch (e) { Logger.log('pkDropEvent_: ' + e.message); }
}

// ---- telling the driver --------------------------------------------------------------------------

/** Slack DM to the driver; Victoria without a Slack id gets an email. → where it went, or ''. */
function pkTell_(driver, text) {
  try {
    if (driver === 'Victoria') {
      var vid = '';
      try { vid = veraSetting_('SLACK_VICTORIA_USER_ID') || ''; } catch (e) {}
      if (vid && !/^PASTE_/i.test(vid)) { var r = sendSlackMessage_(vid, '✈️ ' + text); if (r && r.ok) return 'slack'; }
      var to = pkText_((getConfigValues() || {}).victoria_email);
      if (to && sendVeraEmail_(to, '✈️ Pickup: ' + text.split(':')[0], text, {}, 'pickup')) return 'email';
      return '';
    }
    var id = getSlackAhmedUserId_();
    var r2 = id ? sendSlackMessage_(id, '✈️ ' + text) : null;
    return r2 && r2.ok ? 'slack' : '';
  } catch (e) { Logger.log('pkTell_: ' + e.message); return ''; }
}

// ---- finding Victoria's flights home ----------------------------------------------------------------

/** TripMeta: trip key → traveler. */
function pkTravelers_() {
  var out = {};
  try {
    var sh = getSpreadsheet().getSheetByName(TABS.TRIP_META);
    if (!sh || sh.getLastRow() < 2) return out;
    var rows = sh.getDataRange().getValues(), h = rows[0].map(pkText_), k = h.indexOf('Trip Key'), t = h.indexOf('Traveler');
    if (k === -1 || t === -1) return out;
    rows.slice(1).forEach(function(r) { if (pkText_(r[k])) out[pkText_(r[k])] = pkText_(r[t]); });
  } catch (e) { Logger.log('pkTravelers_: ' + e.message); }
  return out;
}

/**
 * Pure: Victoria's flights home to pick up. trips: [{tripKey, endDate}]; travelers: key → traveler;
 * flights: the flight list (FlightStatus.js); known: existing pickups. → new pickups.
 */
function pkFind_(trips, travelers, flights, known) {
  var out = [];
  (trips || []).forEach(function(t) {
    if (!pkIsPickupTrip_(travelers[t.tripKey])) return;
    var mine = (flights || []).filter(function(f) { return f.tripKey === t.tripKey && f.date === t.endDate; }).sort(function(a, b) { return b.dep - a.dep; });
    var f = mine[0];
    if (!f) return;
    var flight = pkFlight_(f.num);
    if (!flight || (known || []).some(function(p) { return p.flight === flight && p.date === f.date; })) return;
    out.push({ id: 'PK-' + flight + '-' + f.date, flight: flight, date: f.date, who: 'Victoria', driver: 'Ahmed', intl: false, source: 'victoria', tripKey: t.tripKey, added: new Date().toISOString(), said: {} });
  });
  return out;
}

// ---- the tick -----------------------------------------------------------------------------------------

/** Pure: should this pickup be looked up now? (Tomorrow every 6 h; today every 30 min; not after it landed.) */
function pkDue_(p, today, tomorrow, nowMs) {
  if (p.stopped || p.done) return false;
  var since = nowMs - (p.checkedAt || 0);
  if (p.date === today) return since >= 30 * 60000;
  if (p.date === tomorrow) return since >= 6 * 3600000;
  return false;
}

/**
 * The 15-minute trigger (FlightStatus.js): finds Victoria's flights home, looks up the pickups that
 * are due, moves their events and tells the driver. Never throws. → {found, checked, told}
 */
function pkTick_() {
  var out = { found: 0, checked: 0, told: 0 };
  try {
    var list = pkList_(), changed = false, today = pkTodayIso_(), tomorrow = pkAddDays_(today, 1), now = Date.now();
    // Victoria's flights home, from the same flight list the status checks use (cheap: cached).
    try {
      var fl = typeof refreshFlightDays_ === 'function' ? refreshFlightDays_(FLIGHT_DAYS_MAX_AGE_MS_).flights : [];
      var add = pkFind_(getUpcomingTripsForLegs_(), pkTravelers_(), fl, list);
      add.forEach(function(p) { pkEvent_(p); list.push(p); out.found++; changed = true; });
    } catch (fe) { Logger.log('pkTick_ find: ' + fe.message); }
    list.forEach(function(p) {
      if (!p.stopped && !p.done && p.date < today) { p.done = true; changed = true; return; }
      if (!pkDue_(p, today, tomorrow, now)) return;
      var st = fetchFlightStatus_(p.flight, p.date);
      p.checkedAt = now; changed = true; out.checked++;
      if (!st) return;
      p.status = st;
      if (st.arr_iata) p.arr = String(st.arr_iata).toUpperCase();
      var t = pkTimes_(st, p.intl, null);
      // The drive at that hour, asked again only when "out by" moves.
      if (t.outBy && t.outBy !== p.driveFor) {
        var code = p.arr || String((getConfigValues() || {}).home_airports || 'IAD').toUpperCase().split(/[^A-Z]+/).filter(Boolean)[0];
        var d = null;
        try { var r = webAirportDrive_({ dir: 'out', code: code, date: p.date, time: t.outBy, mode: 'drive' }); if (r && r.ok) d = r.total; } catch (de) {}
        p.drive = d; p.driveFor = t.outBy;
      }
      t = pkTimes_(st, p.intl, p.drive);
      p.lands = t.lands; p.outBy = t.outBy; p.leave = t.leave;
      pkEvent_(p);
      var news = pkNews_(p, p.said || {}, { status: st, lands: t.lands, outBy: t.outBy, leave: t.leave }, p.date === today);
      if (news) {
        var where = pkTell_(p.driver, news);
        if (where) out.told++;
        var s = String(st.status || '').toLowerCase();
        p.said = { lands: t.lands, said: s === 'landed' ? 'landed' : s === 'cancelled' ? 'cancelled' : 'tracking', at: now };
      }
      if (String(st.status || '').toLowerCase() === 'landed') p.done = true;
    });
    if (changed) pkSave_(list);
    if (out.checked || out.found) { try { veraLog_('pkTick_', 'Travel', 'Success', 'pickups: ' + out.found + ' found, ' + out.checked + ' checked, ' + out.told + ' told', 0); } catch (e) {} }
  } catch (err) { Logger.log('pkTick_: ' + err.message); }
  return out;
}
