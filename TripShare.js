// ============================================================
// VERA — TripShare.js
// Share or export a trip's itinerary (itinerary redesign, stage 5; the look, #268)
// ============================================================
//
// Everything that leaves VERA about a trip is built here, from the trip's own
// Itinerary rows, so the email, the printed sheet and the calendar file all say
// the same thing:
//
//   GET  trip_sheet           a printable trip sheet (also "Save offline" as PDF)
//   GET  trip_ics             one .ics file with every item, local times
//   POST trip_share_email     the itinerary as a clean email, .ics attached
//
// There is no calendar sync: whoever wants the trip in a shared calendar imports
// the .ics into it, so VERA never writes to a calendar it might later read back.
//
// What goes out is chosen by the person sending: whose plans (Both, Ahmed or
// Victoria), and whether confirmation numbers and notes/open decisions are in.
// Both are off by default. Nothing sent carries a link back into VERA or a
// token, and nothing is logged but counts.
// ============================================================

var ITIN_SHARE_STAY_TYPES_ = { hotel: 1, arranged_stay: 1, cruise: 1 };
var ITIN_SHARE_MOVE_TYPES_ = { flight: 1, train: 1, bus: 1, ferry: 1, car: 1, transport: 1, rental_car: 1, driving: 1 };
var ITIN_SHARE_MAX_TO_ = 10;

function shareMeta_(it) { try { return JSON.parse((it && it.metadata) || '{}') || {}; } catch (e) { return {}; } }
function shareEsc_(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function shareAddDays_(iso, n) {
  var p = iso.split('-').map(Number); var d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + n));
  return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
}
var SHARE_DOW_ = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
var SHARE_MON_ = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function shareDay_(iso) { var p = iso.split('-').map(Number); var d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  return { dow: SHARE_DOW_[d.getUTCDay()], mon: SHARE_MON_[p[1] - 1], num: p[2] }; }
function shareShort_(iso) { var d = shareDay_(iso); return d.mon + ' ' + d.num; }
function shareLong_(iso) { var d = shareDay_(iso); return d.dow + ', ' + d.mon + ' ' + d.num; }
// A city from an address, the same reading the dashboard's Summary uses (tsCity_).
function shareCity_(loc) {
  var parts = String(loc || '').split(',').map(function(s) { return s.trim(); }).filter(Boolean);
  if (!parts.length) return '';
  if (parts.length >= 3 && !/\d/.test(parts[parts.length - 1]) && parts[parts.length - 1].length > 2) parts.pop();
  if (parts.length >= 2 && /^[A-Z]{2}(\s+[A-Z0-9]{2,4}\s*[A-Z0-9]{0,4}|\s+\d{5}(-\d{4})?)?$/.test(parts[parts.length - 1])) parts.pop();
  for (var i = parts.length - 1; i >= 0; i--) {
    var city = parts[i].split(/\s+/).filter(function(w) { return !/\d/.test(w); }).join(' ').trim();
    if (city && !(parts.length === 1 && city.length > 28)) return city;
  }
  return '';
}
function shareConf_(it) { var m = shareMeta_(it); return String(m.confirmation || m.confirmationNumber || '').trim(); }

/** The trip's own Itinerary rows, as plain objects. */
function tripShareItems_(tripKey) {
  var out = [];
  var sheet = getSpreadsheet().getSheetByName(TABS.ITINERARY);
  if (!sheet || sheet.getLastRow() < 2) return out;
  var tz = Session.getScriptTimeZone();
  var d = function(v) { return v instanceof Date ? Utilities.formatDate(v, tz, 'yyyy-MM-dd') : String(v || '').trim(); };
  var t = function(v) { return v instanceof Date ? Utilities.formatDate(v, tz, 'HH:mm') : String(v || '').trim(); };
  sheet.getRange(2, 1, sheet.getLastRow() - 1, ITINERARY_HEADERS.length).getValues().forEach(function(r) {
    if (!String(r[0]).trim() || !tripRowIs_(r[1], r[ITINERARY_HEADERS.length - 1], tripKey)) return;
    out.push({ id: String(r[0]).trim(), type: String(r[2] || ''), title: String(r[3] || ''), date: d(r[4]),
      startTime: t(r[5]), endTime: t(r[6]), location: String(r[7] || ''), notes: String(r[8] || ''), metadata: String(r[9] || '') });
  });
  return out;
}

/**
 * Pure: the items that go out. Whose plans: an item tagged for one traveler is
 * left out of the other's. Of a set of options, only the chosen one — or, while
 * still undecided, nothing unless notes and open decisions are asked for.
 */
function tripShareSelect_(items, opts) {
  opts = opts || {};
  var who = opts.who || 'Both';
  return (items || []).filter(function(it) {
    if (!it || !it.date) return false;
    var m = shareMeta_(it);
    var tv = m.traveler || 'Both';
    if (who !== 'Both' && tv !== 'Both' && tv !== who) return false;
    if (m.optionGroup && m.isRepresentative !== true) return false;
    if (m.tentative === true && m.decisionStatus !== 'decided' && !opts.notes) return false;
    return true;
  }).sort(function(a, b) { return (a.date + (a.startTime || '')).localeCompare(b.date + (b.startTime || '')); });
}

/** Pure: the parts of a day, by start time. An item with no time comes first, unlabelled. */
var SHARE_PARTS_ = [['', function(t) { return !t; }], ['Morning', function(t) { return t && t < '12:00'; }],
  ['Afternoon', function(t) { return t >= '12:00' && t < '17:00'; }], ['Evening', function(t) { return t >= '17:00'; }]];
function shareTime_(v) { var m = /(\d{1,2}):(\d{2})/.exec(String(v || '')); return m ? ('0' + m[1]).slice(-2) + ':' + m[2] : ''; }
// "TP 204 · IAD → LIS" → {num: 'TP 204', from: 'IAD', to: 'LIS'}; "Train · Lisbon → Porto" → {num: 'Train', from: 'Lisbon', to: 'Porto'}.
function shareLeg_(title) {
  var t = String(title || ''), dot = t.split(/\s+·\s+/), head = dot.length > 1 ? dot[0] : '', rest = dot.length > 1 ? dot.slice(1).join(' · ') : t;
  var ends = rest.split(/\s*(?:→|->)\s*|\s+to\s+/);
  return { num: head || (ends.length > 1 ? '' : rest), from: ends.length > 1 ? ends[0].trim() : '', to: ends.length > 1 ? ends[ends.length - 1].trim() : '' };
}

/** Pure: what the email and the sheet show. */
function tripShareModel_(trip, items, opts) {
  opts = opts || {};
  var sel = tripShareSelect_(items, opts);
  var both = !opts.who || opts.who === 'Both';
  var tag = function(it) { var tv = shareMeta_(it).traveler; return both && tv && tv !== 'Both' ? ' (' + tv + ')' : ''; };
  var days = [];
  if (trip.startDate && trip.endDate) for (var dd = trip.startDate; dd <= trip.endDate && days.length < 120; dd = shareAddDays_(dd, 1)) days.push(dd);
  var stayOf = {};
  var stays = sel.filter(function(it) { return ITIN_SHARE_STAY_TYPES_[it.type]; }).map(function(it) {
    var meta = shareMeta_(it), out = meta.checkoutDate || shareAddDays_(it.date, 1);
    for (var x = it.date; x < out; x = shareAddDays_(x, 1)) if (!stayOf[x]) stayOf[x] = it;
    return { from: it.date, to: out, name: it.title || 'Stay', city: shareCity_(it.location), address: it.location || '',
      conf: opts.confirmations ? shareConf_(it) : '', checkout: shareTime_(meta.checkoutTime), checkin: shareTime_(meta.checkinTime) || it.startTime || '',
      nights: Math.max(1, days.indexOf(out) === -1 || days.indexOf(it.date) === -1 ? Math.round((Date.parse(out) - Date.parse(it.date)) / 864e5) : days.indexOf(out) - days.indexOf(it.date)) };
  });
  var moveIts = sel.filter(function(it) { return ITIN_SHARE_MOVE_TYPES_[it.type]; });
  var moves = moveIts.map(function(it) {
    return { date: it.date, title: it.title || '', times: (it.startTime || '') + (it.endTime ? ' → ' + it.endTime : ''),
      conf: opts.confirmations ? shareConf_(it) : '' };
  });
  var overnight = function(it) { return it.type === 'flight' && it.startTime && it.endTime && it.endTime < it.startTime; };
  var flights = moveIts.filter(function(it) { return it.type === 'flight'; }).map(function(it) { var l = shareLeg_(it.title);
    return { date: it.date, dep: it.startTime || '', arr: it.endTime || '', next: overnight(it), num: (l.num || it.title || 'Flight') + tag(it), from: l.from, to: l.to,
      conf: opts.confirmations ? shareConf_(it) : '' }; });
  var ground = moveIts.filter(function(it) { return it.type !== 'flight'; }).map(function(it) { var l = shareLeg_(it.title);
    return { date: it.date, dep: it.startTime || '', arr: it.endTime || '', what: (l.num || it.title || '') + tag(it), from: l.from || it.location || '', to: l.to,
      conf: opts.confirmations ? shareConf_(it) : '' }; });
  var title = String(trip.label || 'Our trip').replace(/^(vacation|trip|travel|holiday|road trip|potential)\s*[:\-–]\s*/i, '');
  // Where each day is, read as the Summary reads it: the stay that night, else
  // where the day's last move ends ("Train · Lisbon → Porto"), else an address
  // that day; a day with none takes the day before's, or the first day the next one's.
  var moveDest = function(it) { var parts = String(it.title || '').split(/\s*(?:→|->)\s*|\s+to\s+/);
    var c = parts.length > 1 ? shareCity_(parts[parts.length - 1].replace(/[()]/g, '')) : ''; return /^[A-Z]{3}$/.test(c) ? '' : c; };
  var cities = days.map(function(d, i) {
    if (i === days.length - 1) return 'Home';
    var c = stayOf[d] ? shareCity_(stayOf[d].location) : '';
    if (!c) sel.filter(function(x) { return x.date === d && ITIN_SHARE_MOVE_TYPES_[x.type]; }).forEach(function(x) { c = moveDest(x) || c; });
    if (!c) { var it = sel.filter(function(x) { return x.date === d && String(x.location || '').indexOf(',') !== -1; })[0]; c = it ? shareCity_(it.location) : ''; }
    return c;
  });
  for (var ci = 1; ci < cities.length; ci++) if (!cities[ci]) cities[ci] = cities[ci - 1];
  for (var cj = cities.length - 2; cj >= 0; cj--) if (!cities[cj]) cities[cj] = cities[cj + 1] !== 'Home' ? cities[cj + 1] : '';
  var glance = days.map(function(d, i) { return { date: d, dow: shareDay_(d).dow, num: shareDay_(d).num, city: cities[i] || shareCity_(title) || title }; });
  // The route: each place you sleep, in order, with its nights.
  var route = [];
  stays.forEach(function(s) { var last = route[route.length - 1]; var c = s.city || s.name;
    if (last && last.city === c) last.nights += s.nights; else route.push({ city: c, nights: s.nights }); });
  // A night flight is where you sleep that night.
  var inAir = {};
  sel.forEach(function(it) { if (overnight(it)) inAir[it.date] = true; });
  var dayList = days.map(function(d, i) {
    var rows = sel.filter(function(it) { return it.date === d; }).map(function(it) {
      var stay = ITIN_SHARE_STAY_TYPES_[it.type], ov = overnight(it);
      return { time: stay ? (shareTime_(shareMeta_(it).checkinTime) || it.startTime || '') : (it.startTime || ''), title: (stay ? 'Check in · ' : '') + (it.title || '') + tag(it),
        sub: [ov ? 'lands ' + it.endTime + ' next day' : it.endTime && !stay ? 'until ' + it.endTime : '', stay && it.location ? it.location : '', opts.notes && it.notes ? it.notes : ''].filter(Boolean).join(' · ') };
    });
    stays.forEach(function(s) { if (s.to === d) rows.unshift({ time: s.checkout, title: 'Check out · ' + s.name, sub: '' }); });
    sel.forEach(function(it) { if (overnight(it) && shareAddDays_(it.date, 1) === d) { var l = shareLeg_(it.title);
      rows.push({ time: it.endTime, title: 'Land' + (cities[i] && cities[i] !== 'Home' ? ' in ' + cities[i] : l.to ? ' at ' + l.to : ''), sub: '' }); } });
    rows.sort(function(a, b) { return (a.time || '').localeCompare(b.time || ''); });
    var lastNight = i === days.length - 1;
    var parts = SHARE_PARTS_.map(function(p) { return { label: p[0], rows: rows.filter(function(r) { return p[1](r.time); }) }; }).filter(function(p) { return p.rows.length; });
    // A theme for the day, from what's in it.
    var dm = sel.filter(function(x) { return x.date === d && ITIN_SHARE_MOVE_TYPES_[x.type] && x.type !== 'rental_car' && x.type !== 'driving'; });
    var landed = rows.some(function(r) { return /^Land\b/.test(r.title); }) || (i <= 1 && stays.some(function(s) { return s.from === d; }) && !dm.length);
    var here = stayOf[d] ? shareCity_(stayOf[d].location) : cities[i];
    var away = sel.filter(function(x) { return x.date === d && !ITIN_SHARE_STAY_TYPES_[x.type] && !ITIN_SHARE_MOVE_TYPES_[x.type]; })
      .filter(function(x) { return x.location && here && String(x.location).toLowerCase().indexOf(String(here).toLowerCase()) === -1; })
      .map(function(x) { return shareCity_(x.location); }).filter(Boolean)[0];   // an address naming where you sleep is not a day trip
    var theme = lastNight ? 'Home' : i === 0 && dm.length ? 'Departure' : landed ? 'Arrival'
      : dm.length && cities[i] && cities[i - 1] && cities[i] !== cities[i - 1] ? 'To ' + cities[i]
      : away ? away + ' day trip' : rows.length ? 'Exploring' + (cities[i] ? ' ' + cities[i] : '') : 'Free day';
    return { date: d, num: i + 1, label: 'Day ' + (i + 1) + ' · ' + shareLong_(d), long: shareLong_(d), where: inAir[d] && !stayOf[d] ? 'In the air' : (lastNight ? '' : glance[i].city),
      theme: theme, rows: rows, parts: parts,
      tonight: lastNight ? '' : stayOf[d] ? 'Tonight: ' + (stayOf[d].title || 'Stay') + (here ? ', ' + here : '') : inAir[d] ? 'Tonight: on the plane' : 'Tonight: ' + (glance[i].city || 'to be booked') + ' (address to follow)' };
  });
  return { title: title, dest: title, route: route,
    range: shareLong_(trip.startDate) + ' → ' + shareLong_(trip.endDate), nights: Math.max(0, days.length - 1),
    who: opts.who && opts.who !== 'Both' ? opts.who : '', glance: glance, stays: opts.stays === false ? [] : stays,
    moves: opts.moves === false ? [] : moves, flights: opts.moves === false ? [] : flights, ground: opts.moves === false ? [] : ground,
    confirmations: !!opts.confirmations, days: dayList, note: String(opts.note || '').trim() };
}

// The two looks (#268). Email-safe: inline styles and tables, fonts every mail app has;
// the printed sheet also loads the real faces.
var SHARE_LOOKS_ = {
  warm: { ink: '#3a2a22', soft: '#7a6559', rule: '#e4cfc2', acc: '#b5471f', tag: '#f1dfd4', tagInk: '#a3431f', soft2: '#fbf3ee',
    head: 'Georgia,\'Times New Roman\',serif', text: 'Helvetica,Arial,sans-serif', pHead: '\'Cormorant Garamond\',Georgia,serif', pText: 'Montserrat,Helvetica,Arial,sans-serif',
    font: 'Cormorant+Garamond:wght@500;600;700&family=Montserrat:wght@400;600' },
  clean: { ink: '#1d1d1f', soft: '#5d5f66', rule: '#cfd1d6', acc: '#1d1d1f', tag: '', tagInk: '#1d1d1f', soft2: '#f5f5f7',
    head: 'Helvetica,Arial,sans-serif', text: 'Helvetica,Arial,sans-serif', pHead: '\'Josefin Sans\',Helvetica,Arial,sans-serif', pText: '\'Josefin Sans\',Helvetica,Arial,sans-serif',
    font: 'Josefin+Sans:wght@300;400;600;700' }
};

/** Pure: the email-safe HTML of a model (inline styles, light background). opts: {look, print, ics}. */
function tripShareHtml_(m, opts) {
  opts = opts || {};
  var L = SHARE_LOOKS_[opts.look === 'clean' ? 'clean' : 'warm'], warm = L === SHARE_LOOKS_.warm;
  var HF = opts.print ? L.pHead : L.head, TF = opts.print ? L.pText : L.text;
  var e = shareEsc_;
  var h = [];
  var H = function(s) { h.push(s); };
  var sec = function(t) { H('<tr><td style="padding:24px 0 8px;font-family:' + TF + ';font-size:12px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:' + L.acc + ';">' + e(t) + '</td></tr>'); };
  var th = function(t) { return '<th align="left" style="font-family:' + TF + ';font-size:11px;font-weight:600;color:' + L.soft + ';padding:6px 8px 6px 0;border-bottom:1px solid ' + L.rule + ';white-space:nowrap;">' + t + '</th>'; };
  var td = function(t, nowrap) { return '<td valign="top" style="font-family:' + TF + ';font-size:13px;color:' + L.ink + ';padding:8px 8px 8px 0;border-bottom:1px solid ' + L.rule + ';' + (nowrap ? 'white-space:nowrap;' : '') + '">' + t + '</td>'; };
  var small = function(t) { return t ? '<div style="font-size:12px;color:' + L.soft + ';">' + t + '</div>' : ''; };
  var table = function(heads, rows) { H('<tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;"><tr>' + heads.map(th).join('') + '</tr>' + rows.join('') + '</table></td></tr>'); };
  if (opts.print) H('<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=' + L.font + '&display=swap">');
  H('<style>@media (max-width:520px){.vs-dl{display:block!important;width:auto!important;text-align:left!important;padding:0 0 8px!important}.vs-tl{display:block!important;padding-left:12px!important}.vs-title{font-size:28px!important}}</style>');
  H('<div style="background:' + (warm ? '#f6efe9' : '#eef0f4') + ';padding:24px 10px;font-family:' + TF + ';color:' + L.ink + ';">');
  H('<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:680px;margin:0 auto;background:#ffffff;border:1px solid ' + L.rule + ';border-radius:8px;"><tr><td style="padding:28px 26px;">');
  H('<table role="presentation" width="100%" cellpadding="0" cellspacing="0">');
  // Masthead: the destination on the left, "Travel Itinerary" on the right, a dotted route between.
  H('<tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>'
    + '<td valign="top"><div style="font-family:' + TF + ';font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:' + L.soft + ';">' + (opts.print ? 'Trip sheet' : 'Destination') + '</div>'
    + '<div class="vs-title" style="font-family:' + HF + ';font-size:40px;line-height:1.05;font-weight:700;color:' + L.acc + ';">' + e(m.title) + '</div>'
    + (m.route && m.route.length ? '<div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:' + L.soft + ';padding-top:4px;">' + m.route.map(function(r) { return e(r.city); }).join(' · ') + '</div>' : '') + '</td>'
    + '<td valign="top" align="right" style="font-family:' + HF + ';font-size:30px;line-height:1.02;font-weight:' + (warm ? 600 : 400) + ';color:' + (warm ? L.acc : L.ink) + ';">Travel<br>Itinerary</td>'
    + '</tr></table></td></tr>');
  H('<tr><td style="padding:14px 0 4px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>'
    + '<td width="18" style="font-size:14px;color:' + L.acc + ';">&#9679;</td><td style="border-top:2px dashed ' + L.acc + ';font-size:0;line-height:0;">&nbsp;</td><td width="22" align="right" style="font-size:16px;color:' + L.acc + ';">&#9992;</td></tr></table></td></tr>');
  if (m.route && m.route.length) H('<tr><td style="font-size:12px;color:' + L.soft + ';padding-bottom:10px;">Home → ' + m.route.map(function(r) { return e(r.city) + ' · ' + r.nights + ' night' + (r.nights === 1 ? '' : 's'); }).join(' → ') + ' → Home</td></tr>');
  H('<tr><td style="font-size:14px;color:' + L.soft + ';padding:10px 0;border-top:1px solid ' + L.rule + ';border-bottom:1px solid ' + L.rule + ';">' + e(m.range) + ' · ' + m.nights + ' night' + (m.nights === 1 ? '' : 's') + (m.who ? ' · ' + e(m.who) + '\'s plans' : '') + '</td></tr>');
  if (m.note) H('<tr><td style="padding-top:14px;"><div style="font-size:15px;line-height:1.55;padding:12px 14px;background:' + L.soft2 + ';border-left:3px solid ' + L.acc + ';">' + e(m.note).replace(/\n/g, '<br>') + '</div></td></tr>');
  var C = m.confirmations;
  if (m.flights && m.flights.length) {
    sec('Flights');
    table(['Date', 'Departs', 'Flight', 'Route', 'Arrives'].concat(C ? ['Confirmation'] : []), m.flights.map(function(f) {
      return '<tr>' + td(shareShort_(f.date), 1) + td(e(f.dep), 1) + td('<b>' + e(f.num) + '</b>') + td(e([f.from, f.to].filter(Boolean).join(' → '))) + td(e(f.arr) + (f.next ? small('next day') : ''), 1) + (C ? td(e(f.conf), 1) : '') + '</tr>'; }));
  }
  if (m.stays.length) {
    sec('Where we\'re staying');
    table(['Nights', 'Hotel', 'Address', 'Check-out'].concat(C ? ['Confirmation'] : []), m.stays.map(function(s) {
      return '<tr>' + td(shareShort_(s.from) + '–' + shareShort_(s.to), 1) + td('<b>' + e(s.name) + '</b>' + small(e(s.city))) + td(e(s.address)) + td(shareShort_(s.to) + (s.checkout ? ', ' + e(s.checkout) : ''), 1) + (C ? td(e(s.conf), 1) : '') + '</tr>'; }));
  }
  if (m.ground && m.ground.length) {
    sec('Trains and transfers');
    table(['Date', 'Time', 'What', 'Route'].concat(C ? ['Confirmation'] : []), m.ground.map(function(g) {
      return '<tr>' + td(shareShort_(g.date), 1) + td(e(g.dep + (g.arr ? '–' + g.arr : '')), 1) + td('<b>' + e(g.what) + '</b>') + td(e([g.from, g.to].filter(Boolean).join(' → '))) + (C ? td(e(g.conf), 1) : '') + '</tr>'; }));
  }
  sec('Day by day');
  m.days.forEach(function(d) {
    var num = warm ? '<span style="display:inline-block;background:' + L.tag + ';border-radius:999px;padding:3px 14px 1px;font-family:' + HF + ';font-size:24px;font-weight:600;color:' + L.acc + ';">Day ' + d.num + '</span>'
      : '<span style="font-family:' + HF + ';font-size:24px;color:' + L.ink + ';">Day ' + d.num + '</span>';
    var body = d.parts.length ? d.parts.map(function(p) {
      var lab = !p.label ? '' : warm ? '<div style="padding:2px 0 3px;"><span style="display:inline-block;background:' + L.tag + ';color:' + L.tagInk + ';font-size:10px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;border-radius:4px;padding:2px 9px;">' + p.label + '</span></div>'
        : '<div style="font-size:12.5px;font-weight:700;padding:2px 0 3px;">' + p.label + ' :</div>';
      return '<div style="padding-bottom:8px;">' + lab + p.rows.map(function(r) {
        return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td width="52" valign="top" style="font-size:13.5px;color:' + L.soft + ';padding:2px 0;white-space:nowrap;">' + e(r.time) + '</td>'
          + '<td valign="top" style="font-size:14px;line-height:1.45;color:' + L.ink + ';padding:2px 0;">' + e(r.title) + (r.sub ? '<div style="font-size:12px;color:' + L.soft + ';">' + e(r.sub) + '</div>' : '') + '</td></tr></table>'; }).join('') + '</div>'; }).join('')
      : '<div style="font-size:13.5px;color:' + L.soft + ';font-style:italic;padding-bottom:6px;">Nothing planned</div>';
    H('<tr><td style="border-top:1px solid ' + L.rule + ';padding:16px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>'
      + '<td class="vs-dl" width="120" valign="top" align="right" style="padding-right:18px;">' + num
      + '<div style="font-size:12.5px;color:' + L.soft + ';padding-top:5px;">' + e(d.long) + '</div>'
      + '<div style="font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:' + L.ink + ';padding-top:6px;">' + e(d.theme) + '</div>'
      + (d.where ? '<div style="font-size:12px;color:' + L.soft + ';">' + e(d.where) + '</div>' : '') + '</td>'
      + '<td class="vs-tl" valign="top" style="border-left:1px solid ' + (warm ? L.rule : L.ink) + ';padding-left:18px;">' + body
      + (d.tonight ? '<div style="font-size:13px;color:' + L.soft + ';padding-top:2px;">' + e(d.tonight) + '</div>' : '') + '</td></tr></table></td></tr>');
  });
  H('<tr><td style="border-top:1px solid ' + L.rule + ';padding-top:12px;font-size:12.5px;color:' + L.soft + ';">'
    + (opts.ics ? 'Attached: a calendar file. Open it to add every day to your calendar.<br>' : '')
    + 'All times are local to where we are.<br><span style="font-size:12px;">Sent with VERA.</span></td></tr>');
  H('</table></td></tr></table></div>');
  return h.join('');
}

/** Pure: plain text of a model, for mail clients that do not show HTML. */
function tripShareText_(m) {
  var out = [m.title, m.range, ''];
  if (m.route && m.route.length) out.push('Home → ' + m.route.map(function(r) { return r.city + ' (' + r.nights + ' night' + (r.nights === 1 ? '' : 's') + ')'; }).join(' → ') + ' → Home', '');
  if (m.note) out.push(m.note, '');
  if (m.flights && m.flights.length) { out.push('FLIGHTS'); m.flights.forEach(function(f) { out.push(shareShort_(f.date) + '  ' + f.dep + '  ' + f.num + '  ' + [f.from, f.to].filter(Boolean).join(' → ') + (f.arr ? ', lands ' + f.arr + (f.next ? ' next day' : '') : '') + (f.conf ? ' · Confirmation ' + f.conf : '')); }); out.push(''); }
  if (m.stays.length) { out.push('WHERE WE\'RE STAYING'); m.stays.forEach(function(s) { out.push(shareShort_(s.from) + '–' + shareShort_(s.to) + '  ' + s.name + (s.city ? ', ' + s.city : '') + (s.address ? ' · ' + s.address : '') + (s.conf ? ' · Confirmation ' + s.conf : '')); }); out.push(''); }
  if (m.ground && m.ground.length) { out.push('TRAINS AND TRANSFERS'); m.ground.forEach(function(g) { out.push(shareShort_(g.date) + '  ' + g.dep + (g.arr ? '–' + g.arr : '') + '  ' + g.what + ([g.from, g.to].filter(Boolean).length ? ' · ' + [g.from, g.to].filter(Boolean).join(' → ') : '') + (g.conf ? ' · Confirmation ' + g.conf : '')); }); out.push(''); }
  out.push('DAY BY DAY');
  m.days.forEach(function(d) {
    out.push('', d.label + ' · ' + d.theme + (d.where ? ' · ' + d.where : ''));
    if (!d.parts.length) out.push('  Nothing planned');
    d.parts.forEach(function(p) { if (p.label) out.push('  ' + p.label.toUpperCase()); p.rows.forEach(function(r) { out.push('  ' + (r.time || '     ') + '  ' + r.title + (r.sub ? ' (' + r.sub + ')' : '')); }); });
    if (d.tonight) out.push('  ' + d.tonight);
  });
  out.push('', 'All times are local to where we are.');
  return out.join('\n');
}

/** Pure: an iCalendar file with every item, in each item's own time zone where known. */
function tripShareIcs_(trip, items, opts, stampIso) {
  var sel = tripShareSelect_(items, opts);
  var esc = function(s) { return String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); };
  var fold = function(line) { var out = []; while (line.length > 74) { out.push(line.slice(0, 74)); line = ' ' + line.slice(74); } out.push(line); return out.join('\r\n'); };
  var ymd = function(iso) { return iso.replace(/-/g, ''); };
  var hm = function(t) { var p = String(t).split(':'); return ('0' + p[0]).slice(-2) + ('0' + (p[1] || '0')).slice(-2) + '00'; };
  var stamp = (stampIso || new Date().toISOString()).replace(/[-:]/g, '').replace(/\.\d+/, '');
  var L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//VERA//Itinerary//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:' + esc(trip.label || 'Trip')];
  sel.forEach(function(it) {
    var m = shareMeta_(it);
    var conf = opts && opts.confirmations ? shareConf_(it) : '';
    var desc = [opts && opts.notes ? it.notes : '', conf ? 'Confirmation ' + conf : ''].filter(Boolean).join('\n');
    L.push('BEGIN:VEVENT', 'UID:' + esc(it.id || (it.date + it.title)) + '@vera-itinerary', 'DTSTAMP:' + stamp);
    if (ITIN_SHARE_STAY_TYPES_[it.type]) {
      L.push('DTSTART;VALUE=DATE:' + ymd(it.date), 'DTEND;VALUE=DATE:' + ymd(m.checkoutDate || shareAddDays_(it.date, 1)));
    } else if (it.startTime) {
      var tzS = m.startTz || m.timezone || '', tzE = m.endTz || tzS;
      var endDate = it.endTime && it.endTime < it.startTime ? shareAddDays_(it.date, 1) : it.date;
      L.push('DTSTART' + (tzS ? ';TZID=' + tzS : '') + ':' + ymd(it.date) + 'T' + hm(it.startTime));
      L.push('DTEND' + (tzE ? ';TZID=' + tzE : '') + ':' + ymd(endDate) + 'T' + hm(it.endTime || it.startTime));
    } else {
      L.push('DTSTART;VALUE=DATE:' + ymd(it.date), 'DTEND;VALUE=DATE:' + ymd(shareAddDays_(it.date, 1)));
    }
    L.push('SUMMARY:' + esc(it.title || 'Itinerary item'));
    if (it.location) L.push('LOCATION:' + esc(it.location));
    if (desc) L.push('DESCRIPTION:' + esc(desc));
    L.push('END:VEVENT');
  });
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}

function tripShareOpts_(p) {
  var inc = p.include || {};
  var flag = function(v, dflt) { return v === undefined || v === null || v === '' ? dflt : (v === true || v === 'true' || v === '1'); };
  return { who: ['Both', 'Ahmed', 'Victoria'].indexOf(p.who) !== -1 ? p.who : 'Both',
    stays: flag(inc.stays !== undefined ? inc.stays : p.stays, true), moves: flag(inc.moves !== undefined ? inc.moves : p.moves, true),
    confirmations: flag(inc.confirmations !== undefined ? inc.confirmations : p.conf, false),
    notes: flag(inc.notes !== undefined ? inc.notes : p.notes, false), note: String(p.note || '').slice(0, 1000),
    look: p.look === 'clean' ? 'clean' : 'warm' };   // #268: the two looks of what goes out
}
function tripShareTrip_(p) {
  return { tripKey: String(p.tripKey || '').trim(), label: String(p.label || String(p.tripKey || '').split('|')[1] || 'Trip'),
    startDate: String(p.startDate || '').trim(), endDate: String(p.endDate || '').trim() };
}

/** GET ?action=trip_sheet — the printable sheet; ?conf=1 for the offline copy. */
function webTripSheet_(p) {
  var trip = tripShareTrip_(p);
  if (!trip.tripKey) return { ok: false, error: 'tripKey required' };
  var opts = tripShareOpts_(p);
  var m = tripShareModel_(trip, tripShareItems_(trip.tripKey), opts);
  return { ok: true, title: m.title, html: tripShareHtml_(m, { print: true, look: opts.look }) };
}

/** GET ?action=trip_ics — the calendar file. */
function webTripIcs_(p) {
  var trip = tripShareTrip_(p);
  if (!trip.tripKey) return { ok: false, error: 'tripKey required' };
  return { ok: true, filename: (trip.label.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'trip') + '.ics',
    ics: tripShareIcs_(trip, tripShareItems_(trip.tripKey), tripShareOpts_(p)) };
}

/** Pure: the recipients, checked. Up to ten, each a plain address. */
function tripShareRecipients_(to) {
  var list = (Array.isArray(to) ? to : String(to || '').split(/[,;\s]+/)).map(function(s) { return String(s).trim(); }).filter(Boolean);
  var bad = list.filter(function(s) { return !/^[^@\s<>"',;]+@[^@\s<>"',;]+\.[A-Za-z]{2,}$/.test(s); });
  if (!list.length) return { error: 'Add at least one email address.' };
  if (bad.length) return { error: 'These don\'t look like email addresses: ' + bad.join(', ') };
  if (list.length > ITIN_SHARE_MAX_TO_) return { error: 'Up to ' + ITIN_SHARE_MAX_TO_ + ' addresses at a time.' };
  return { list: list.filter(function(s, i) { return list.indexOf(s) === i; }) };
}

/** POST action=trip_share_email — sends the itinerary from the owner's Gmail, with a copy to them. */
function webTripShareEmail_(body) {
  var trip = tripShareTrip_(body);
  if (!trip.tripKey) return { ok: false, error: 'tripKey required' };
  var rcp = tripShareRecipients_(body.to);
  if (rcp.error) return { ok: false, error: rcp.error };
  var opts = tripShareOpts_(body);
  var items = tripShareItems_(trip.tripKey);
  var m = tripShareModel_(trip, items, opts);
  var attach = body.attachIcs !== false && body.attachIcs !== 'false';
  var options = { htmlBody: tripShareHtml_(m, { ics: attach, look: opts.look }), name: 'VERA' };
  if (attach) options.attachments = [Utilities.newBlob(tripShareIcs_(trip, items, opts), 'text/calendar', (trip.label.replace(/[^A-Za-z0-9]+/g, '-').toLowerCase() || 'trip') + '.ics')];
  try { var me = Session.getEffectiveUser().getEmail(); if (me && rcp.list.indexOf(me) === -1) options.bcc = me; } catch (e) {}
  sendVeraEmail_(rcp.list.join(','), 'Our trip: ' + m.title + ', ' + shareShort_(trip.startDate) + '–' + shareShort_(trip.endDate),
    tripShareText_(m), options, 'trip_itinerary');
  return { ok: true, sent: rcp.list.length };
}
