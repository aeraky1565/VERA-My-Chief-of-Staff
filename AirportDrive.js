// AirportDrive.js — how long the trip to (or from) an airport takes at that hour on that weekday.
//
// The travel card's leave-by and home-by used fixed minutes per airport plus a flat rush-hour extra.
// This asks Google's Distance Matrix for the TYPICAL travel time at the exact weekday and time you
// would be on the road (departure_time + traffic_model=best_guess: Google's historical traffic for
// that slot), for the way you're going: drive & park, Uber, dropped off, or transit (Metro). It works
// for any airport: from home to a home airport, from where you stay to any airport abroad, and from
// the airport home after landing.
//
// Patterns are per weekday and quarter hour, so an answer is kept in the TravelLegs tab under a mode
// like "driving@Tue-15:30" and reused for that slot. When there is no Maps key, no address or no
// answer, the card falls back to the Config minutes and the weekday rush-hour extra.
//
// GET airport_drive&dir=out|home&code=IAD&date=YYYY-MM-DD&time=HH:mm[&from=address][&mode=…][&tripKey=…]
//   out:  time = when you need to be at the curb (local at the airport); answers how long the trip
//         takes if you leave to arrive then (asked twice: once to place the drive, once at that hour).
//   home: time = when you start the trip home (after bags and customs).

var AD_SLOT_MIN_ = 15;
var AD_DAYS_ = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// How you're getting there → Distance Matrix mode, and minutes on top of the road time.
//   park:    driving + the lot shuttle (travel_park_shuttle[_CODE], 15)
//   uber:    driving + waiting for the car (travel_uber_wait, 10) — going out only
//   dropoff: driving
//   transit: transit (schedules), no extra
var AD_MODES_ = { drive: 'driving', park: 'driving', uber: 'driving', dropoff: 'driving', taxi: 'driving', transit: 'transit' };

function adMins_(t) { var m = /^(\d{1,2}):(\d{2})/.exec(String(t || '')); return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : null; }
function adHhmm_(n) { n = ((n % 1440) + 1440) % 1440; return ('0' + Math.floor(n / 60)).slice(-2) + ':' + ('0' + (n % 60)).slice(-2); }
function adNum_(cfg, k, code, def) {
  var v = code ? cfg[k + '_' + code] : null;
  if (v !== null && v !== undefined && v !== '' && !isNaN(Number(v))) return Number(v);
  v = cfg[k];
  return v !== null && v !== undefined && v !== '' && !isNaN(Number(v)) ? Number(v) : def;
}

/**
 * Pure: the slot a trip falls in and the next moment that slot happens (Distance Matrix only
 * predicts the future). date/time are local wall-clock in tzOffsetMin (minutes east of UTC).
 * @returns {{ day:string, label:string, epoch:number }} epoch in seconds
 */
function adSlot_(date, mins, tzOffsetMin, nowMs) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ''));
  if (!m || mins == null) return null;
  var slot = Math.round(mins / AD_SLOT_MIN_) * AD_SLOT_MIN_;
  var utc = Date.UTC(+m[1], +m[2] - 1, +m[3]) + (slot - tzOffsetMin) * 60000;   // may roll past midnight
  var local = new Date(utc + tzOffsetMin * 60000);
  var day = AD_DAYS_[local.getUTCDay()], hm = adHhmm_(slot);
  while (utc < nowMs + 5 * 60000) utc += 7 * 86400000;                          // same weekday & time, next week
  return { day: day, label: day + '-' + hm, epoch: Math.floor(utc / 1000) };
}

/** Pure: the place Google should route to for an airport code. */
function adAirportPlace_(code) { return String(code || '').toUpperCase() + ' airport'; }

/** One Distance Matrix call at a departure time. Fatal (key/project) errors are flagged, not cached. */
function adFetch_(from, to, mode, epoch, apiKey) {
  var url = DISTANCE_MATRIX_URL +
    '?origins=' + encodeURIComponent(normalizeTravelLocation_(from)) +
    '&destinations=' + encodeURIComponent(normalizeTravelLocation_(to)) +
    '&mode=' + encodeURIComponent(mode) + '&departure_time=' + epoch +
    (mode === 'driving' ? '&traffic_model=best_guess' : '') + '&units=imperial&key=' + encodeURIComponent(apiKey);
  var body;
  try { body = JSON.parse(fetchTracked_('googlemaps-distancematrix', url, { muteHttpExceptions: true }).getContentText()); }
  catch (e) { return { minutes: null, status: 'parse_error', fatal: true }; }
  if (body.status !== 'OK') return { minutes: null, status: 'API_' + (body.status || 'UNKNOWN'), fatal: true };
  var el = body.rows && body.rows[0] && body.rows[0].elements && body.rows[0].elements[0];
  if (!el || el.status !== 'OK') return { minutes: null, status: (el && el.status) || 'no_element' };
  var sec = (el.duration_in_traffic && el.duration_in_traffic.value) || (el.duration && el.duration.value) || 0;
  var mins = Math.round(sec / 60);
  if (!mins || mins > TRAVEL_LEG_MAX_PLAUSIBLE_MINS) return { minutes: null, status: 'implausible' };
  return { minutes: mins, distance: (el.distance && el.distance.text) || '', status: 'OK' };
}

/** Minutes for one slot: the TravelLegs tab first, then Google (and remember it). */
function adSlotMinutes_(ctx, from, to, mode, slot) {
  var tag = mode + '@' + slot.label, key = travelLegKey_(from, to, tag), hit = ctx.cache[key];
  if (hit && hit.minutes != null) return { minutes: hit.minutes, cached: true };
  if (!ctx.apiKey) return { minutes: null, status: 'no_key' };
  var r = adFetch_(from, to, mode, slot.epoch, ctx.apiKey);
  if (r.minutes != null) {
    ctx.cache[key] = { minutes: r.minutes };
    try { appendTravelLegRows_([[from, to, tag, r.minutes, r.distance || '', 'OK', new Date().toISOString()]]); } catch (e) {}
  }
  return r;
}

/**
 * Pure core (tested with a stub lookup): the trip's minutes and what's added on top.
 * look(fromMins) → road minutes for a trip starting at that local minute of `date`, or null.
 */
function adPlan_(o, look) {
  var target = adMins_(o.time);
  if (target == null) return { ok: false, error: 'time required' };
  var road;
  if (o.dir === 'home') {
    road = look(target);
  } else {
    var first = look(target - (o.guess || 60));                     // place the drive
    road = first == null ? null : look(target - first);             // then ask at that hour
    if (road != null && first != null) road = Math.max(road, first); // the slower of the two
  }
  if (road == null) return { ok: false, error: 'no travel time' };
  var extra = 0, extraLabel = '';
  if (o.mode === 'park') { extra = o.shuttle; extraLabel = 'lot shuttle'; }
  else if (o.mode === 'uber' && o.dir !== 'home') { extra = o.wait; extraLabel = 'waiting for the car'; }
  return { ok: true, road: road, extra: extra, extraLabel: extraLabel, total: road + extra };
}

function adModeLabel_(mode) {
  return { park: 'driving (park)', uber: 'by Uber', dropoff: 'being dropped off', transit: 'by transit', drive: 'driving', taxi: 'by taxi' }[mode] || 'driving';
}

function webAirportDrive_(p) {
  p = p || {};
  var cfg = {}; try { cfg = getConfigValues() || {}; } catch (e) {}
  var dir = p.dir === 'home' ? 'home' : 'out', code = String(p.code || '').toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) return { ok: false, error: 'airport code required' };
  var date = String(p.date || ''), time = String(p.time || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || adMins_(time) == null) return { ok: false, error: 'date and time required' };
  var homes = String(cfg['home_airports'] || 'IAD, DCA, BWI').toUpperCase().split(/[^A-Z]+/);
  var atHome = homes.indexOf(code) !== -1;
  var place = String(p.from || '').trim().slice(0, 200);
  var home = String(cfg['home_address'] || '').trim();
  var other = dir === 'home' || atHome ? home : place;
  if (!other) return { ok: false, error: atHome || dir === 'home' ? 'Add home_address to Config.' : 'No address for where you stay.' };

  // How: the trip's Airport Ride choice at a home airport, else Config.
  var mode = String(p.mode || '').toLowerCase();
  if (!AD_MODES_[mode]) {
    mode = '';
    if (atHome && p.tripKey && typeof arState_ === 'function') {
      try { var ch = arState_().choice[arKey_({ tripKey: p.tripKey, tripId: p.tripId })]; if (ch && AD_MODES_[ch.mode]) mode = ch.mode; } catch (e) {}
    }
    if (!mode) mode = String(cfg[atHome || dir === 'home' ? 'travel_airport_mode' : 'travel_away_mode'] || '').toLowerCase();
    if (!AD_MODES_[mode]) mode = 'drive';
  }
  var gmode = AD_MODES_[mode];

  var tz = '';
  try { tz = (typeof airportTz_ === 'function' && airportTz_(code)) || ''; } catch (e) {}
  if (!tz) tz = Session.getScriptTimeZone();
  var off = adTzOffsetMin_(tz, date);
  var ctx = { cache: {}, apiKey: '' };
  try { ctx.cache = loadTravelLegCache_(); } catch (e) {}
  try { ctx.apiKey = getTravelLegsApiKey_(); } catch (e) {}
  var from = dir === 'home' ? adAirportPlace_(code) : other, to = dir === 'home' ? other : adAirportPlace_(code);
  var slots = [], fatal = '';
  var look = function(startMins) {
    var s = adSlot_(date, startMins, off, Date.now());
    if (!s) return null;
    var r = adSlotMinutes_(ctx, from, to, gmode, s);
    if (r.fatal) fatal = r.status;
    if (r.minutes != null) slots.push(s.day + ' ' + adHhmm_(Math.round(((startMins % 1440) + 1440) % 1440 / AD_SLOT_MIN_) * AD_SLOT_MIN_));
    return r.minutes;
  };
  var plan = adPlan_({ dir: dir, time: time, mode: mode, guess: adNum_(cfg, 'travel_transit_buffer', code, 60),
    shuttle: adNum_(cfg, 'travel_park_shuttle', code, 15), wait: adNum_(cfg, 'travel_uber_wait', null, 10) }, look);
  if (!plan.ok) return { ok: false, error: fatal ? 'Maps: ' + fatal : plan.error };
  return { ok: true, dir: dir, code: code, mode: mode, modeLabel: adModeLabel_(mode), road: plan.road, extra: plan.extra,
    extraLabel: plan.extraLabel, total: plan.total, slot: slots[slots.length - 1] || '', source: 'maps' };
}

/** Minutes east of UTC for a zone on a date (handles daylight saving). */
function adTzOffsetMin_(tz, date) {
  try {
    var d = new Date(date + 'T12:00:00Z');
    var z = Utilities.formatDate(d, tz, 'Z');            // e.g. -0500
    var m = /^([+-])(\d{2})(\d{2})$/.exec(z);
    if (m) return (m[1] === '-' ? -1 : 1) * (parseInt(m[2], 10) * 60 + parseInt(m[3], 10));
  } catch (e) {}
  return 0;
}
