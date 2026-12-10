// ============================================================
// VERA — NeighborhoodAlerts.js (#273 part 3)
// Each neighborhood's own alerts, switchable on its profile's Alerts tab (Neighborhood Details,
// section "Alerts"; a line's Value says on/off, its Link who sends it):
//   Severe weather   official National Weather Service alerts for the neighborhood's area (Severe or
//                    Extreme only; never the daily forecast). Homes with "Extreme weather alerts" on
//                    that aren't in a neighborhood (#271) are checked by their address.
//   County alerts    the county or city's alert emails (evacuations, boil-water, snow emergencies),
//                    from the sender in Link, the last 2 days.
//   Power outages    the electric company's outage emails, from the sender in Link.
//   Trash hauler     the hauler's service alerts page (Link): cancellations, delays, holiday changes.
// Nightly naCheckAlerts_ raises them as flags keyed "NBALERT|<kind>|<neighborhood>|…" that close
// once the alert is over; an update to the same alert replaces its line. Urgent ones are High, so
// your notification rules (quiet hours, the daily cap, Away mode) send them to #vera-act-now.
// What's new: each neighborhood's open alert and HOA flags (naNews_), shown on its profile and at
// the top of the list.
// ============================================================

var NA_PREFIX_ = 'NBALERT|';
var NA_KINDS_ = ['Severe weather', 'County alerts', 'Power outages', 'Trash hauler'];
var NA_URGENT_RE_ = /evacuat|boil|shelter in place|emergency|tornado|flash flood|do not drink|immediately/i;
var NA_HAULER_RE_ = /\b(cancel(l?ed|lation)?|delay(ed)?|no (trash|recycling|service|pickup|collection)|suspend(ed)?|closed|holiday schedule|will not (run|collect))\b/i;

function naText_(v) { return v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); }

/** Pure: a neighborhood's alert settings from its details → { weather, county: sender, outage: sender, hauler: url }. */
function naSettings_(details) {
  var out = { weather: false, county: '', outage: '', hauler: '' };
  (details || []).forEach(function(d) {
    var on = !/^(off|no|false|0)$/i.test(naText_(d.value)), l = naText_(d.link);
    if (d.section === 'Alerts' && /weather/i.test(d.label)) out.weather = on;
    if (d.section === 'Alerts' && /county|city/i.test(d.label) && on) out.county = l;
    if (d.section === 'Alerts' && /outage|power|electric/i.test(d.label) && on) out.outage = l;
    if (/hauler/i.test(d.label) && on && /^https?:\/\//i.test(l)) out.hauler = l;
  });
  return out;
}

/** Pure: the weather flags for one place from NWS alerts (Severe or Extreme only). Keyed by event, so an update replaces it. */
function naWeatherWanted_(place, alerts, here) {
  var wanted = {};
  (alerts || []).forEach(function(a) {
    if (!a || ['Extreme', 'Severe'].indexOf(a.severity) === -1) return;
    var key = NA_PREFIX_ + 'wx|' + place.id + '|' + naText_(a.event).toLowerCase().replace(/[^a-z0-9]+/g, '_');
    wanted[key] = { flag: '🌀 ' + a.event + (place.name ? ' · ' + place.name : ''), reason: naText_(a.headline) + (a.expires ? ' Until ' + String(a.expires).slice(0, 16).replace('T', ' ') + '.' : ''),
      urgency: a.severity === 'Extreme' || here ? 'High' : 'Medium' };
  });
  return wanted;
}

/** Pure: flags from alert emails (subject, thread id). kind: 'county' | 'outage'. Urgent words make it High. */
function naMailWanted_(place, kind, threads) {
  var wanted = {}, icon = kind === 'outage' ? '⚡' : '📢';
  (threads || []).forEach(function(t) {
    if (!t || !t.id) return;
    wanted[NA_PREFIX_ + kind + '|' + place.id + '|' + t.id] = { flag: icon + ' ' + naText_(t.subject).slice(0, 120) + (place.name ? ' · ' + place.name : ''),
      reason: (kind === 'outage' ? 'Power outage email' : 'Alert email') + (t.date ? ' from ' + t.date : '') + '.', urgency: NA_URGENT_RE_.test(t.subject) ? 'High' : 'Medium' };
  });
  return wanted;
}

/** Pure: the hauler page's service changes (up to 3 sentences) → flags, keyed by the sentence. */
function naHaulerWanted_(place, text) {
  var wanted = {}, n = 0;
  String(text || '').split(/(?<=[.!?])\s+/).forEach(function(s) {
    s = naText_(s); if (n >= 3 || s.length < 12 || s.length > 300 || !NA_HAULER_RE_.test(s)) return;
    var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    wanted[NA_PREFIX_ + 'hauler|' + place.id + '|' + (h >>> 0).toString(36)] = { flag: '🗑️ Trash service: ' + s.slice(0, 110) + (place.name ? ' · ' + place.name : ''), reason: s, urgency: 'Medium' };
    n++;
  });
  return wanted;
}

/** Pure: a neighborhood's What's new: its open alert flags and HOA flags, newest first. flags: Flags rows. */
function naNews_(ngId, here, flags) {
  // Where you live, HOA keys start with the item's type (hoa_meeting_…); elsewhere with the neighborhood (hoa_<id>_…).
  var hoaPre = here ? /^hoa_(event|notice|warning|violation|meeting|other)_/ : new RegExp('^hoa_' + String(ngId).toLowerCase().replace(/[^a-z0-9]+/g, '') + '_');
  return (flags || []).filter(function(r) {
    var key = naText_(r[9]), resolved = /^yes$/i.test(naText_(r[8]));
    if (resolved) return false;
    return key.indexOf(NA_PREFIX_) === 0 ? key.split('|')[2] === ngId : hoaPre.test(key);
  }).map(function(r) { return { date: naText_(r[1]).slice(0, 10), flag: naText_(r[3]), reason: naText_(r[4]), urgency: naText_(r[5]) }; })
    .sort(function(a, b) { return a.date < b.date ? 1 : -1; }).slice(0, 8);
}

// ---- fetching -------------------------------------------------------------------------------------

/** Where a place is (lat, lon) from its area or address, through the weather module's geocoder. */
function naGeo_(place) {
  var key = ''; try { key = PropertiesService.getScriptProperties().getProperty('WEATHER_API_KEY') || ''; } catch (e) {}
  if (!key || !place || typeof geocodeLocation_ !== 'function') return null;
  try { return geocodeLocation_(place, key); } catch (e) { return null; }
}
/** Active NWS alerts at a point. */
function naNws_(geo) {
  var url = 'https://api.weather.gov/alerts/active?point=' + Number(geo.lat).toFixed(4) + ',' + Number(geo.lon).toFixed(4);
  var r = fetchTracked_('nws', url, { muteHttpExceptions: true, headers: { 'User-Agent': 'VERA household assistant', 'Accept': 'application/geo+json' } });
  if (r.getResponseCode() !== 200) return [];
  return ((JSON.parse(r.getContentText()) || {}).features || []).map(function(f) { var p = f.properties || {};
    return { event: p.event, severity: p.severity, headline: p.headline, expires: p.expires || p.ends }; });
}
/** Alert emails from a sender in the last 2 days → [{ id, subject, date }]. */
function naMail_(sender) {
  if (!sender || /["()]/.test(sender)) return [];
  return GmailApp.search('from:(' + sender + ') newer_than:2d', 0, 10).map(function(t) {
    return { id: t.getId(), subject: t.getFirstMessageSubject(), date: Utilities.formatDate(t.getLastMessageDate(), Session.getScriptTimeZone(), 'yyyy-MM-dd') };
  });
}

// ---- nightly -------------------------------------------------------------------------------------

/** Nightly: every neighborhood's switched-on alerts, and extreme weather at homes outside one. → how many flags wanted. */
function naCheckAlerts_() {
  var ss = getSpreadsheet(), flagSheet = ss.getSheetByName(TABS.FLAGS);
  if (!flagSheet) return { skipped: 'no flags tab' };
  var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'), wanted = {}, add = function(w) { Object.keys(w).forEach(function(k) { wanted[k] = w[k]; }); };
  var list = []; try { list = webGetNeighborhoods_().neighborhoods || []; } catch (e) { list = []; }
  list.forEach(function(n) {
    var s = naSettings_(n.details), place = { id: n.id, name: n.here ? '' : n.name };
    try { if (s.weather) { var g = naGeo_(n.area || ''); if (g) add(naWeatherWanted_(place, naNws_(g), n.here)); } } catch (e) { Logger.log('alerts weather ' + n.name + ': ' + e.message); }
    try { if (s.county) add(naMailWanted_(place, 'county', naMail_(s.county))); } catch (e) { Logger.log('alerts county ' + n.name + ': ' + e.message); }
    try { if (s.outage) add(naMailWanted_(place, 'outage', naMail_(s.outage))); } catch (e) { Logger.log('alerts outage ' + n.name + ': ' + e.message); }
    try { if (s.hauler) { var r = fetchTracked_('hauler', s.hauler, { muteHttpExceptions: true }); if (r.getResponseCode() === 200) add(naHaulerWanted_(place, typeof hoaText_ === 'function' ? hoaText_(r.getContentText()) : r.getContentText())); } } catch (e) { Logger.log('alerts hauler ' + n.name + ': ' + e.message); }
  });
  // Homes with extreme weather alerts on that aren't in a neighborhood: by their address (#271).
  try { hmHomes_().filter(function(h) { return h.weather && h.kind !== 'past' && !h.neighborhood && h.address; }).forEach(function(h) {
    var g = naGeo_(typeof hmCity_ === 'function' && hmCity_(h.address) || h.address); if (g) add(naWeatherWanted_({ id: 'home-' + h.id, name: h.nickname || h.name }, naNws_(g).filter(function(a) { return a.severity === 'Extreme' || /hurricane|tropical|flood|freeze|blizzard|ice storm|fire|smoke/i.test(a.event); }), false));
  }); } catch (e) { Logger.log('alerts homes: ' + e.message); }
  upsertKeyedFlags_(flagSheet, NA_PREFIX_, 'Neighborhood', wanted, today);
  return { flags: Object.keys(wanted).length };
}
