// ============================================================
// VERA — Neighborhood.js
// Home Front › Neighborhood, beyond the flyer routes in WebApp.js:
//   - two columns after Notes on NEIGHBORHOOD_FLYERS: Photo (a small JPEG thumbnail kept in
//     the cell, no Drive write) and Event ID (the Joint Chaos event made for it);
//   - Going puts the event on the Joint Chaos calendar; any other answer takes it off;
//   - the nightly clean-up of flyers more than 30 days past.
// ============================================================

var NB_PHOTO_COL_ = 13, NB_EVENT_COL_ = 14, NB_NG_COL_ = 15;   // Neighborhood (#273): blank = where you live
var NB_PHOTO_MAX_ = 45000;        // characters; a cell holds 50,000
var NB_KEEP_PAST_DAYS_ = 30;

/** Pure: a thumbnail the dashboard made: a JPEG data URL, small enough for one cell. */
function nbPhotoOk_(v) { var s = String(v || ''); return s.length <= NB_PHOTO_MAX_ && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(s); }

/** Pure: a Date cell or text as yyyy-MM-dd ('' when blank). */
function nbYmd_(v, tz) {
  if (Object.prototype.toString.call(v) === '[object Date]') return isNaN(v.getTime()) ? '' : Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  var s = String(v == null ? '' : v).trim(); var m = /^(\d{4}-\d{2}-\d{2})/.exec(s); return m ? m[1] : s;
}

/** Pure: a flyer is cleared once it is more than 30 days past (never a recurring one, nor one with no date). */
function nbExpired_(date, recurring, todayIso) {
  if (String(recurring) === 'true' || !/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return false;
  var p = function(x) { var q = x.split('-'); return Date.UTC(+q[0], +q[1] - 1, +q[2]); };
  return (p(todayIso) - p(date)) / 86400000 > NB_KEEP_PAST_DAYS_;
}

function nbEnsureCols_(sh) {
  if (sh.getMaxColumns() < NB_NG_COL_) sh.insertColumnsAfter(sh.getMaxColumns(), NB_NG_COL_ - sh.getMaxColumns());
  var h = sh.getRange(1, NB_PHOTO_COL_, 1, 3).getValues()[0];
  if (!String(h[0]).trim() || !String(h[1]).trim() || !String(h[2]).trim()) sh.getRange(1, NB_PHOTO_COL_, 1, 3).setValues([['Photo', 'Event ID', 'Neighborhood']]);
}

/** The Joint Chaos calendar (its name contains "joint chaos"), or null. */
function nbJointCal_() {
  var found = null;
  CalendarApp.getAllCalendars().forEach(function(c) { if (!found && String(c.getName()).toLowerCase().indexOf('joint chaos') !== -1) found = c; });
  return found;
}

// ── Where VERA writes events ─────────────────────────────────────────────────
// Everything VERA adds for the two of you (Ahead blocks, service reminders, doctor visits,
// Chat events, flyers) goes on the shared Joint Chaos calendar, never quietly on Ahmed's own,
// and every title starts with ✦ so you can tell VERA put it there.
var VERA_MARK_ = '✦';
var VERA_SHARED_CAL_MISSING_ = 'Couldn’t find the Joint Chaos calendar, so nothing was added.';

/** The Joint Chaos calendar. Throws a plain-words error when it's missing; never falls back to Ahmed's own. */
function veraSharedCal_() {
  var cal = nbJointCal_();
  if (!cal) throw new Error(VERA_SHARED_CAL_MISSING_);
  return cal;
}

/** "✦ title": VERA's mark in front, added once. */
function veraTitle_(t) {
  var s = String(t == null ? '' : t).trim();
  return s.indexOf(VERA_MARK_) === 0 ? s : VERA_MARK_ + ' ' + s;
}

/** The title without VERA's mark, for code that reads titles back (DR: events). */
function veraUntitle_(t) {
  var s = String(t == null ? '' : t);
  return s.indexOf(VERA_MARK_) === 0 ? s.slice(VERA_MARK_.length).trim() : s;
}

/** A description that ends with "Added by VERA" (once). */
function veraDesc_(d) {
  var s = String(d == null ? '' : d).trim();
  return /Added by VERA\.?$/.test(s) ? s : (s ? s + '\n\n' : '') + 'Added by VERA.';
}

// ── One writer for every event VERA adds (#309) ──────────────────────────────
// Each feature has a color (Settings › Calendars › Colors, Config event_color_<feature>: a Google color
// id 1–11, "none" for the calendar's own, blank for the default below). veraCreateEvent_ adds the ✦
// mark, "Added by VERA." and the color; a color that won't set never stops the event.
// (PTO's own events on the VERA calendar keep their fixed colors in PTO.js.)
var VERA_EVENT_COLORS_ = [
  { id: '1', name: 'Lavender', hex: '#7986cb' }, { id: '2', name: 'Sage', hex: '#33b679' }, { id: '3', name: 'Grape', hex: '#8e24aa' },
  { id: '4', name: 'Flamingo', hex: '#e67c73' }, { id: '5', name: 'Banana', hex: '#f6bf26' }, { id: '6', name: 'Tangerine', hex: '#f4511e' },
  { id: '7', name: 'Peacock', hex: '#039be5' }, { id: '8', name: 'Graphite', hex: '#616161' }, { id: '9', name: 'Blueberry', hex: '#3f51b5' },
  { id: '10', name: 'Basil', hex: '#0b8043' }, { id: '11', name: 'Tomato', hex: '#d50000' }];
var VERA_EVENT_FEATURES_ = [
  { k: 'movement', l: 'Movement plans', d: '10' }, { k: 'appointments', l: 'Doctor visits', d: '11' },
  { k: 'upkeep', l: 'Upkeep & service reminders', d: '8' }, { k: 'tasks', l: 'Tasks on Joint Chaos', d: '7' },
  { k: 'regulars', l: 'Regular appointments', d: '1' }, { k: 'ramadan', l: 'Ramadan & holidays', d: '5' }, { k: 'voting', l: 'Voting', d: '9' },
  { k: 'trips', l: 'Trips & bookings', d: '9' }, { k: 'flyers', l: 'Neighborhood events', d: '6' },
  { k: 'ahead', l: 'Ahead blocks', d: '2' }, { k: 'perks', l: 'Card perks expiring', d: '4' },
  { k: 'dates', l: 'Birthdays & important dates', d: '3' }, { k: 'chat', l: 'Chat, day plan & scheduled photos', d: '' },
  { k: 'rent_due', l: 'Rent due (Bills)', d: '6' }, { k: 'rent_in', l: 'Rent in (Bills)', d: '10' },
  { k: 'card_fee', l: 'Card annual fees (Bills)', d: '5' }, { k: 'bill_pay', l: 'Card & utility payments (Bills)', d: '6' },
  { k: 'paydays', l: 'Pay days (Employer profiles)', d: '10' }];

/** Pure: a feature's color id ('' = the calendar's own) from Config values. */
function veraColorFor_(feature, cfg) {
  var f = VERA_EVENT_FEATURES_.filter(function(x) { return x.k === feature; })[0];
  if (!f) return '';
  var v = String((cfg || {})['event_color_' + feature] == null ? '' : cfg['event_color_' + feature]).trim().toLowerCase();
  if (v === 'none') return '';
  var hit = VERA_EVENT_COLORS_.filter(function(c) { return c.id === v || c.name.toLowerCase() === v; })[0];
  return hit ? hit.id : f.d;
}

/** A feature's color id now ('' = the calendar's own). */
function veraEventColor_(feature) {
  var cfg = {};
  try { cfg = getConfigValues() || {}; } catch (e) {}
  return veraColorFor_(feature, cfg);
}

/** Pure: a color id's name ('' → "the calendar's own color"). */
function veraColorName_(id) {
  var c = VERA_EVENT_COLORS_.filter(function(x) { return x.id === String(id); })[0];
  return c ? c.name : 'the calendar’s own color';
}

/**
 * Makes one event for a feature. o: {title, start+end | day (all day), description, location, cal}.
 * Without cal it's Joint Chaos (veraSharedCal_ throws, in plain words, when it's missing).
 * → {event, id, calendarName, title, color}
 */
function veraCreateEvent_(feature, o) {
  o = o || {};
  var cal = o.cal || veraSharedCal_();
  var title = veraTitle_(o.title);
  var opts = { description: veraDesc_(o.description || '') };
  if (o.location) opts.location = String(o.location);
  // o.endDay (the day after the last, as Google counts it) makes a multi-day all-day event (Ramadan.js).
  var ev = o.day ? (o.endDay ? cal.createAllDayEvent(title, o.day, o.endDay, opts) : cal.createAllDayEvent(title, o.day, opts)) : cal.createEvent(title, o.start, o.end, opts);
  var color = veraEventColor_(feature);
  if (color) { try { ev.setColor(color); } catch (err) { Logger.log('veraCreateEvent_ color (' + feature + '): ' + err.message); color = ''; } }
  return { event: ev, id: ev.getId(), calendarName: cal.getName(), title: title, color: color };
}

/**
 * Makes one repeating event (a series) for a feature: o: {title, start, end (the first one), recurrence,
 * description, location, cal}. Same ✦, "Added by VERA." and color as veraCreateEvent_. → {series, id, title, color}
 */
function veraCreateSeries_(feature, o) {
  o = o || {};
  var cal = o.cal || veraSharedCal_();
  var title = veraTitle_(o.title), opts = { description: veraDesc_(o.description || '') };
  if (o.location) opts.location = String(o.location);
  // o.day (a date) makes an all-day series (HomeRent.js), else it runs o.start → o.end.
  var ser = o.day ? cal.createAllDayEventSeries(title, o.day, o.recurrence, opts) : cal.createEventSeries(title, o.start, o.end, o.recurrence, opts);
  var color = veraEventColor_(feature);
  if (color) { try { ser.setColor(color); } catch (err) { Logger.log('veraCreateSeries_ color (' + feature + '): ' + err.message); color = ''; } }
  return { series: ser, id: ser.getId(), title: title, color: color };
}

/** GET event_colors → the features, Google's colors, and each feature's color now. */
function webEventColors_() {
  var cfg = {};
  try { cfg = getConfigValues() || {}; } catch (e) {}
  return { ok: true, colors: VERA_EVENT_COLORS_, features: VERA_EVENT_FEATURES_.map(function(f) {
    var raw = String(cfg['event_color_' + f.k] == null ? '' : cfg['event_color_' + f.k]).trim();
    return { key: f.k, label: f.l, def: f.d, color: veraColorFor_(f.k, cfg), raw: raw };
  }) };
}

/** Makes the event for a flyer on a calendar: timed (2 hours) when it has a time, else all day. */
function nbMakeEvent_(cal, f) {
  var o = { cal: cal, title: '🏘 ' + (String(f.title || '').trim() || 'Neighborhood event'), location: String(f.location || ''),
    description: String(f.description || '') + '\n\nFrom VERA’s Neighborhood board.' };
  var t = String(f.time || '').trim(), m = /^(\d{1,2}):(\d{2})/.exec(t);
  if (m) {
    var start = new Date(f.date + 'T' + ('0' + m[1]).slice(-2) + ':' + m[2] + ':00');
    o.start = start; o.end = new Date(start.getTime() + 2 * 3600 * 1000);
  } else o.day = new Date(f.date + 'T12:00:00');
  return veraCreateEvent_('flyers', o).event;   // #309: marked, colored
}

/**
 * The RSVP's calendar side, for one flyer row: Going makes the Joint Chaos event (once);
 * anything else deletes the one VERA made. → {calendar: 'added'|'removed'|'kept'|'none', error?}
 */
function nbSyncRsvp_(sh, row, status) {
  nbEnsureCols_(sh);
  var hdrs = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  var vals = sh.getRange(row, 1, 1, Math.max(NB_EVENT_COL_, hdrs.length)).getValues()[0];
  var col = function(name, fb) { var i = hdrs.indexOf(name); return i < 0 ? fb : i; };
  var tz = Session.getScriptTimeZone();
  var f = { title: vals[col('Title', 1)], date: nbYmd_(vals[col('Date', 3)], tz), time: String(vals[col('Time', 4)] || ''), location: vals[col('Location', 5)], description: vals[col('Description', 6)] };
  var eventId = String(vals[NB_EVENT_COL_ - 1] || '').trim();
  if (status === 'Going') {
    if (eventId) return { calendar: 'kept' };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) return { calendar: 'none', error: 'No date on the flyer, so nothing went on the calendar.' };
    var cal = nbJointCal_();
    if (!cal) return { calendar: 'none', error: 'Couldn’t find the Joint Chaos calendar.' };
    var ev = nbMakeEvent_(cal, f);
    sh.getRange(row, NB_EVENT_COL_).setValue(ev.getId());
    return { calendar: 'added' };
  }
  if (!eventId) return { calendar: 'none' };
  try {
    var c = nbJointCal_(), e = c && c.getEventById(eventId);
    if (e) e.deleteEvent();
  } catch (err) { Logger.log('nbSyncRsvp_ remove: ' + err.message); }
  sh.getRange(row, NB_EVENT_COL_).setValue('');
  return { calendar: 'removed' };
}

/** Nightly: deletes flyers more than 30 days past (bottom-up, so row numbers hold). */
function purgeOldFlyers_() {
  var sh = getSpreadsheet().getSheetByName(TABS.NEIGHBORHOOD_FLYERS);
  if (!sh || sh.getLastRow() < 2) return { removed: 0 };
  var tz = Session.getScriptTimeZone(), today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var hdrs = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  var di = hdrs.indexOf('Date'), ri = hdrs.indexOf('Recurring');
  if (di < 0) di = 3; if (ri < 0) ri = 7;
  var rows = sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(di, ri) + 1).getValues(), removed = 0;
  for (var i = rows.length - 1; i >= 0; i--) if (nbExpired_(nbYmd_(rows[i][di], tz), rows[i][ri], today)) { sh.deleteRow(i + 2); removed++; }
  return { removed: removed };
}
