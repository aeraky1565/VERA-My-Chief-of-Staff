// ============================================================
// VERA — Homes.js (#271, part 1)
// Household › Homes: a profile per property. One home is the main residence (where you live);
// the others are a second home, a rental you own, a shared home, one you're buying, or past
// homes (kept for good). Each profile links what VERA already has instead of copying it:
//
//   Homes        ID | Name | Nickname | Kind | How | Address | Since | Until | Victoria Sees |
//                Weather Alerts | Notes | Updated
//                Kind: main · second · rental · shared · buying · past (one main at a time).
//   Home People  Home | Person ID | Role — People › People cards (the address book), with a role
//                (Landlord, Caretaker, Co-owner, Property manager, Agent…). Not copied: a new phone
//                number in People shows here too.
//   Contracts    the existing tab gets a Home column (made on first link); a lease, a policy or a
//                management agreement is linked to a home from its profile.
//   Home Trash   Home | Stream | Days | Bins Out | Holiday Rule | Holidays | Skip While Away
//                One row per stream (Trash, Recycling, Yard waste: pickup weekdays), and one '*'
//                row per home for its settings. For the main residence VERA keeps one recurring
//                Task per night before a pickup ("Every Sunday" for a Monday pickup); same-night
//                pickups share it. The Tasks are tagged "VERA home trash:<home>|<night>" in their
//                notes, so VERA finds them again; Tasks made earlier by hand can be linked instead
//                of made again. On a holiday the home's rule applies when the next one is made
//                (WebApp.js webCompleteTask_ → hmTrashNextDue_): skipped (no pickup, no makeup
//                day: that night is skipped), a day later, or no change. With Skip while away on, a
//                night during Away mode is skipped too.
//
// The main residence's address and city are written through to Config home_address,
// weather_location and weekend_planner_home_city when it's saved, so everything that reads them
// follows it. Nightly hmCheckHomes_: when the main residence's lease ends with nothing logged, one
// Task asks whether it was renewed, went month to month, or you're moving; the trash Tasks keep
// going meanwhile.
// ============================================================

var HM_TAB_ = 'Homes';
var HM_HEADERS_ = ['ID', 'Name', 'Nickname', 'Kind', 'How', 'Address', 'Since', 'Until', 'Victoria Sees', 'Weather Alerts', 'Notes', 'Updated'];
var HM_PEOPLE_TAB_ = 'Home People';
var HM_PEOPLE_HEADERS_ = ['Home', 'Person ID', 'Role'];
var HM_TRASH_TAB_ = 'Home Trash';
var HM_TRASH_HEADERS_ = ['Home', 'Stream', 'Days', 'Bins Out', 'Holiday Rule', 'Holidays', 'Skip While Away'];
var HM_KINDS_ = ['main', 'second', 'rental', 'shared', 'buying', 'past'];
var HM_STREAMS_ = ['Trash', 'Recycling', 'Yard waste'];
var HM_RULES_ = ['skip', 'shift', 'none'];
var HM_TRASH_TAG_ = 'VERA home trash:';
var HM_LEASE_TAG_ = 'VERA home lease:';
var HM_DAYS_ = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
var HM_DAY_NAMES_ = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
var HM_HOLIDAYS_ = ['New Year’s Day', 'MLK Day', 'Presidents’ Day', 'Memorial Day', 'Juneteenth', 'July 4', 'Labor Day', 'Columbus Day', 'Veterans Day', 'Thanksgiving', 'Christmas'];

function hmText_(v) { return v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); }
function hmYmd_(v) {
  if (v instanceof Date && !isNaN(v)) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var s = hmText_(v); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '';
}
function hmToday_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function hmYes_(v) { return v === true || /^(yes|true|y|1)$/i.test(hmText_(v)); }

// ---- pure: dates and holidays ------------------------------------------------------------------

function hmUtc_(iso) { var p = iso.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); }
function hmAddDays_(iso, n) { var d = new Date(hmUtc_(iso) + n * 86400000); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0'); }
function hmWeekday_(iso) { return new Date(hmUtc_(iso)).getUTCDay(); }
/** Pure: the nth (1-based; -1 = last) weekday of a month as 'yyyy-MM-dd'. */
function hmNthWeekday_(year, month, weekday, n) {
  var iso = function(d) { return year + '-' + String(month).padStart(2, '0') + '-' + String(d).padStart(2, '0'); };
  if (n > 0) { var first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay(); return iso(1 + ((weekday - first + 7) % 7) + 7 * (n - 1)); }
  var lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate(), lastWd = new Date(Date.UTC(year, month - 1, lastDay)).getUTCDay();
  return iso(lastDay - ((lastWd - weekday + 7) % 7));
}
/** Pure: a US holiday's date in a year ('' when the name isn't one VERA knows). */
function hmHolidayDate_(name, year) {
  var n = hmText_(name).toLowerCase().replace(/[’']/g, '');
  var fixed = function(m, d) { return year + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0'); };
  if (/new year/.test(n)) return fixed(1, 1);
  if (/mlk|martin luther/.test(n)) return hmNthWeekday_(year, 1, 1, 3);
  if (/president|washington/.test(n)) return hmNthWeekday_(year, 2, 1, 3);
  if (/memorial/.test(n)) return hmNthWeekday_(year, 5, 1, -1);
  if (/juneteenth/.test(n)) return fixed(6, 19);
  if (/july 4|4th of july|independence/.test(n)) return fixed(7, 4);
  if (/labor/.test(n)) return hmNthWeekday_(year, 9, 1, 1);
  if (/columbus|indigenous/.test(n)) return hmNthWeekday_(year, 10, 1, 2);
  if (/veteran/.test(n)) return fixed(11, 11);
  if (/thanksgiving/.test(n)) return hmNthWeekday_(year, 11, 4, 4);
  if (/christmas/.test(n)) return fixed(12, 25);
  return '';
}
/** Pure: the holiday falling on a day from a list of names, or ''. */
function hmHolidayOn_(iso, names) {
  var y = +iso.slice(0, 4);
  return (names || []).filter(function(h) { return hmHolidayDate_(h, y) === iso; })[0] || '';
}
/** Pure: a list of holiday names from a cell ("New Year's Day, July 4, …"), only the ones VERA knows. */
function hmHolidayList_(v) {
  return hmText_(v).split(/[,;\n]/).map(hmText_).filter(function(h) { return h && hmHolidayDate_(h, 2027); });
}
/** Pure: pickup weekdays from a cell ("Mon, Thu" / "Monday & Thursday") → [1, 4]. */
function hmDays_(v) {
  var t = hmText_(v).toLowerCase(), out = [];
  HM_DAY_NAMES_.forEach(function(d, i) { if (new RegExp('\\b' + d.slice(0, 3).toLowerCase()).test(t)) out.push(i); });
  return out;
}

// ---- pure: the trash Tasks ---------------------------------------------------------------------

/**
 * Pure: the nights a schedule needs a Task → [{ night, pickup, streams: ['Trash', 'Recycling'],
 * text, recurring, tag }], sorted Sunday first. streams: [{ stream, days: [weekday] }].
 */
function hmTrashNights_(homeId, streams) {
  var by = {};
  (streams || []).forEach(function(s) { (s.days || []).forEach(function(d) { var night = (d + 6) % 7; (by[night] = by[night] || { night: night, pickup: d, streams: [] }).streams.push(s.stream); }); });
  return Object.keys(by).map(Number).sort().map(function(n) { var x = by[n];
    var what = x.streams.map(function(s) { return s.toLowerCase(); }).join(' + ');
    return { night: n, pickup: x.pickup, streams: x.streams, text: 'Take the ' + what + ' out · for ' + HM_DAYS_[x.pickup] + ' pickup',
      recurring: 'Every ' + HM_DAY_NAMES_[n], tag: HM_TRASH_TAG_ + homeId + '|' + HM_DAYS_[n] };
  });
}

/** Pure: the night a Task's recurring value names ("Every Sunday" → 0), or -1. */
function hmNightOf_(recurring) {
  var m = hmText_(recurring).toLowerCase().match(/^every (sunday|monday|tuesday|wednesday|thursday|friday|saturday)$/);
  return m ? HM_DAY_NAMES_.map(function(d) { return d.toLowerCase(); }).indexOf(m[1]) : -1;
}

/**
 * Pure: open trash Tasks not linked to a home yet that match a night the schedule needs
 * (made by hand or through chat: "Take Out Trash · Every Sunday"). rows: Tasks rows.
 * → [{ id, task, night, tag }], one per night.
 */
function hmTrashFound_(homeId, nights, rows) {
  var want = {}, out = [];
  (nights || []).forEach(function(n) { want[n.night] = n; });
  (rows || []).forEach(function(r) {
    var notes = hmText_(r[6]), night = hmNightOf_(r[5]);
    if (hmText_(r[4]) !== 'Open' || notes.indexOf(HM_TRASH_TAG_) !== -1 || night === -1 || !want[night]) return;
    if (!/trash|recycl|garbage|bins?\b|rubbish|yard waste|compost/i.test(hmText_(r[1]))) return;
    if (out.some(function(x) { return x.night === night; })) return;
    out.push({ id: hmText_(r[0]), task: hmText_(r[1]), night: night, tag: want[night].tag });
  });
  return out;
}

/**
 * Pure: when the next trash Task is due, given the date plain recurrence chose (the night before
 * a pickup). rule: skip | shift | none; holidays: names; away: { on, until }; skipAway: boolean.
 * Skipped: a holiday pickup means no Task that night (the next week's instead). A day later: the
 * Task moves a day. Away (with Skip while away): nights before the end of Away mode are skipped.
 */
function hmTrashNextDue_(due, rule, holidays, away, skipAway) {
  var d = due;
  for (var guard = 0; guard < 60; guard++) {
    if (skipAway && away && away.on && (!away.until || d <= away.until)) { if (!away.until) return d; d = hmAddDays_(d, 7); continue; }
    var hol = hmHolidayOn_(hmAddDays_(d, 1), holidays);
    if (hol && rule === 'skip') { d = hmAddDays_(d, 7); continue; }
    if (hol && rule === 'shift') return hmAddDays_(d, 1);
    return d;
  }
  return d;
}

/** Pure: the main residence (kind main), or null. */
function hmMain_(homes) { return (homes || []).filter(function(h) { return h.kind === 'main'; })[0] || null; }

/** Pure: "Little River Run Drive, Annandale, VA 22003" → "Annandale, VA". '' when it can't tell. */
function hmCity_(address) {
  var parts = hmText_(address).split(',').map(hmText_).filter(Boolean);
  if (parts.length < 2) return '';
  var last = parts[parts.length - 1].replace(/\s*\d{5}(-\d{4})?$/, '').trim();
  if (/^[A-Z]{2}$/.test(last)) return parts[parts.length - 2] + ', ' + last;
  return parts.length >= 3 ? parts[parts.length - 2] + ', ' + last : '';
}

// ---- sheets ------------------------------------------------------------------------------------

function hmSheet_(name, headers, make) {
  var ss = getSpreadsheet(), sh = ss.getSheetByName(name);
  if (!sh && make) sh = ensureSheet(ss, name, headers);
  return sh ? tiSchema_(sh, headers) : null;
}
function hmRows_(name, headers) { var sh = hmSheet_(name, headers, false); return sh ? tiRows_(sh, headers.length) : []; }

function hmHomes_() {
  return hmRows_(HM_TAB_, HM_HEADERS_).filter(function(r) { return hmText_(r[0]); }).map(function(r) {
    var k = hmText_(r[3]).toLowerCase();
    return { id: hmText_(r[0]), name: hmText_(r[1]), nickname: hmText_(r[2]), kind: HM_KINDS_.indexOf(k) === -1 ? 'second' : k, how: hmText_(r[4]),
      address: hmText_(r[5]), since: hmYmd_(r[6]), until: hmYmd_(r[7]), victoria: hmYes_(r[8]), weather: hmYes_(r[9]), notes: hmText_(r[10]), updated: hmText_(r[11]) };
  });
}
function hmPeopleLinks_() {
  return hmRows_(HM_PEOPLE_TAB_, HM_PEOPLE_HEADERS_).filter(function(r) { return hmText_(r[0]) && hmText_(r[1]); })
    .map(function(r) { return { home: hmText_(r[0]), personId: hmText_(r[1]), role: hmText_(r[2]) }; });
}
/** → { home: { streams: [{stream, days}], binsOut, rule, holidays, skipAway } } */
function hmTrash_() {
  var out = {};
  hmRows_(HM_TRASH_TAB_, HM_TRASH_HEADERS_).forEach(function(r) {
    var home = hmText_(r[0]); if (!home) return;
    var t = out[home] = out[home] || { streams: [], binsOut: '', rule: 'none', holidays: [], skipAway: false };
    if (hmText_(r[1]) === '*') { t.binsOut = hmText_(r[3]); t.rule = HM_RULES_.indexOf(hmText_(r[4])) === -1 ? 'none' : hmText_(r[4]); t.holidays = hmHolidayList_(r[5]); t.skipAway = hmYes_(r[6]); }
    else if (hmText_(r[1])) t.streams.push({ stream: hmText_(r[1]), days: hmDays_(r[2]) });
  });
  return out;
}
/** The Contracts tab's Home column (1-based), made when `make` and missing; 0 when there's none. */
function hmContractHomeCol_(sheet, make) {
  if (!sheet) return 0;
  var w = Math.max(sheet.getLastColumn(), CONTRACT_HEADERS.length), head = sheet.getRange(1, 1, 1, w).getValues()[0];
  for (var i = 0; i < head.length; i++) if (hmText_(head[i]) === 'Home') return i + 1;
  if (!make) return 0;
  var col = Math.max(w, CONTRACT_HEADERS.length) + 1;
  sheet.getRange(1, col).setValue('Home');
  return col;
}
/** Contracts with the home each is linked to → [{ id, name, category, counterparty, start, end, notice, status, home }]. */
function hmContracts_() {
  var sh = getSpreadsheet().getSheetByName(TABS.CONTRACTS);
  if (!sh || sh.getLastRow() < 2) return [];
  var col = hmContractHomeCol_(sh, false), w = Math.max(col, CONTRACT_HEADERS.length);
  return sh.getRange(2, 1, sh.getLastRow() - 1, w).getValues().filter(function(r) { return hmText_(r[0]); }).map(function(r) {
    return { id: hmText_(r[0]), name: hmText_(r[1]), category: hmText_(r[2]), counterparty: hmText_(r[3]), start: hmYmd_(r[4]), end: hmYmd_(r[5]),
      notice: hmText_(r[7]), status: hmText_(r[9]), home: col ? hmText_(r[col - 1]) : '' };
  });
}
function hmTaskRows_() {
  var sh = getSpreadsheet().getSheetByName(TABS.TASKS);
  return sh && sh.getLastRow() >= 2 ? sh.getRange(2, 1, sh.getLastRow() - 1, TASK_HEADERS.length).getValues() : [];
}
/** People › People cards by ID → { id: { name, phone, email } }. */
function hmPeopleBook_() {
  var out = {};
  try { (webGetAddressBook_().people || []).forEach(function(p) { out[p.id] = { id: p.id, name: p.name, phone: p.phone, email: p.email }; }); } catch (e) {}
  return out;
}

/** Pure: a home's lease: the linked Housing contract whose name says lease, else any linked Housing one. */
function hmLease_(homeId, contracts) {
  var mine = (contracts || []).filter(function(c) { return c.home === homeId && !/^(terminated|expired)$/i.test(c.status); });
  return mine.filter(function(c) { return /lease|rent/i.test(c.name); })[0] || mine.filter(function(c) { return /housing/i.test(c.category); })[0] || null;
}

// ---- GET homes -----------------------------------------------------------------------------------

/** GET homes → { ok, today, homes: [... + people, contracts, lease, trash, nights, linked, found], book, contracts, suggest } */
function webGetHomes_() {
  var homes = hmHomes_(), links = hmPeopleLinks_(), contracts = hmContracts_(), trash = hmTrash_(), rows = hmTaskRows_(), book = hmPeopleBook_(), today = hmToday_();
  var out = homes.map(function(h) {
    var t = trash[h.id] || { streams: [], binsOut: '', rule: 'none', holidays: [], skipAway: false }, nights = hmTrashNights_(h.id, t.streams);
    var linked = rows.filter(function(r) { return hmText_(r[6]).indexOf(HM_TRASH_TAG_ + h.id + '|') !== -1 && hmText_(r[4]) === 'Open'; })
      .map(function(r) { return { id: hmText_(r[0]), task: hmText_(r[1]), due: hmYmd_(r[3]), recurring: hmText_(r[5]) }; });
    return Object.assign({}, h, {
      people: links.filter(function(l) { return l.home === h.id; }).map(function(l) { return Object.assign({ personId: l.personId, role: l.role }, book[l.personId] || { name: '(not in People any more)' }); }),
      contracts: contracts.filter(function(c) { return c.home === h.id; }), lease: hmLease_(h.id, contracts),
      trash: t, nights: nights, linked: linked, found: h.kind === 'main' ? hmTrashFound_(h.id, nights, rows) : []
    });
  });
  var res = { ok: true, today: today, homes: out, contracts: contracts.map(function(c) { return { id: c.id, name: c.name, category: c.category, counterparty: c.counterparty, end: c.end, home: c.home }; }),
    book: Object.keys(book).map(function(k) { return book[k]; }), kinds: HM_KINDS_, holidays: HM_HOLIDAYS_ };
  if (!homes.length) res.suggest = hmSuggest_(contracts, rows);
  return res;
}

/** Before any home: what VERA already knows about where you live, to start the main residence from. */
function hmSuggest_(contracts, rows) {
  var cfg = {}; try { cfg = getConfigValues() || {}; } catch (e) {}
  var lease = (contracts || []).filter(function(c) { return /lease|rent/i.test(c.name) && !/^(terminated|expired)$/i.test(c.status); })[0] || null;
  var nights = {};
  (rows || []).forEach(function(r) { var n = hmNightOf_(r[5]);
    if (hmText_(r[4]) === 'Open' && n !== -1 && /trash|recycl|garbage|bins?\b|yard waste/i.test(hmText_(r[1])) && hmText_(r[6]).indexOf(HM_TRASH_TAG_) === -1)
      (nights[n] = nights[n] || []).push(/recycl/i.test(hmText_(r[1])) ? 'Recycling' : /yard waste/i.test(hmText_(r[1])) ? 'Yard waste' : 'Trash'); });
  var streams = {};
  Object.keys(nights).forEach(function(n) { nights[n].forEach(function(s) { (streams[s] = streams[s] || []).push(HM_DAYS_[(+n + 1) % 7]); }); });
  return { address: hmText_(cfg.home_address), lease: lease ? { id: lease.id, name: lease.name, start: lease.start, end: lease.end, counterparty: lease.counterparty } : null,
    streams: Object.keys(streams).map(function(s) { return { stream: s, days: streams[s].join(', ') }; }),
    rule: HM_RULES_.indexOf(hmText_(cfg.nb_trash_holiday_rule)) !== -1 ? hmText_(cfg.nb_trash_holiday_rule) : 'none', holidays: hmHolidayList_(cfg.nb_trash_holidays) };
}

// ---- saving ----------------------------------------------------------------------------------------

/** Writes the main residence's address and city to the Config keys everything else reads. */
function hmWriteThrough_(h) {
  if (!h || h.kind !== 'main' || !h.address || typeof setConfigRow_ !== 'function') return;
  try {
    setConfigRow_('home_address', h.address);
    var city = hmCity_(h.address);
    if (city) { setConfigRow_('weather_location', city); setConfigRow_('weekend_planner_home_city', city); }
  } catch (e) { Logger.log('homes: config write-through: ' + e.message); }
}

/** POST home_save { id?, name, nickname, kind, how, address, since, until, victoria, weather, notes } → { ok, id } */
function webHomeSave_(body) {
  var b = body || {}, name = hmText_(b.name).slice(0, 60), kind = hmText_(b.kind).toLowerCase() || 'second';
  if (!name) return { ok: false, error: 'Give the home a name.' };
  if (HM_KINDS_.indexOf(kind) === -1) return { ok: false, error: 'Pick what kind of home it is.' };
  if ([name, b.nickname, b.address, b.how].some(function(x) { return /^[=+@]/.test(hmText_(x)); })) return { ok: false, error: 'A name can’t start with =, + or @.' };
  var since = hmText_(b.since), until = hmText_(b.until);
  if ((since && !/^\d{4}-\d{2}-\d{2}$/.test(since)) || (until && !/^\d{4}-\d{2}-\d{2}$/.test(until))) return { ok: false, error: 'Dates are yyyy-mm-dd.' };
  var id = hmText_(b.id);
  var others = hmHomes_().filter(function(h) { return h.id !== id; });
  if (kind === 'main' && others.some(function(h) { return h.kind === 'main'; })) return { ok: false, error: 'There’s already a main residence. Use “Make this the main residence” on this home instead.' };
  var row;
  var r = tiLocked_(function() {
    var sh = hmSheet_(HM_TAB_, HM_HEADERS_, true); id = id || tiMintId_('HM-');
    row = [id, name, hmText_(b.nickname).slice(0, 40), kind, hmText_(b.how).slice(0, 40), hmText_(b.address).slice(0, 160), since, until,
      String(b.victoria) === 'true' || kind === 'main' ? 'Yes' : 'No', String(b.weather) === 'true' ? 'Yes' : 'No', hmText_(b.notes).slice(0, 300), new Date().toISOString()];
    var at = tiRowOf_(sh, HM_HEADERS_.length, id);
    sh.getRange(at === -1 ? sh.getLastRow() + 1 : at, 1, 1, row.length).setNumberFormat('@').setValues([row]);
    return { ok: true, id: id };
  });
  if (kind === 'main') hmWriteThrough_({ kind: 'main', address: row[5] });
  return r;
}

/**
 * POST home_make_main { id, since? } — this home becomes the main residence; the old one becomes a
 * past home (until the day before), kept for good. Settings follow the new one.
 */
function webHomeMakeMain_(body) {
  var id = hmText_(body && body.id), since = hmText_(body && body.since) || hmToday_();
  var homes = hmHomes_(), h = homes.filter(function(x) { return x.id === id; })[0];
  if (!h) return { ok: false, error: 'That home is gone.' };
  if (h.kind === 'main') return { ok: true, id: id };
  var r = tiLocked_(function() {
    var sh = hmSheet_(HM_TAB_, HM_HEADERS_, true);
    homes.forEach(function(x) {
      var at = tiRowOf_(sh, HM_HEADERS_.length, x.id); if (at === -1) return;
      if (x.kind === 'main') sh.getRange(at, 4, 1, 1).setValues([['past']]), sh.getRange(at, 8, 1, 1).setNumberFormat('@').setValues([[x.until || hmAddDays_(since, -1)]]);
      if (x.id === id) sh.getRange(at, 4, 1, 1).setValues([['main']]), sh.getRange(at, 7, 1, 1).setNumberFormat('@').setValues([[x.since || since]]), sh.getRange(at, 9, 1, 1).setValues([['Yes']]);
    });
    return { ok: true, id: id };
  });
  hmWriteThrough_(Object.assign({}, h, { kind: 'main' }));
  return r;
}

/** POST home_delete { id } — only a home with nothing linked; otherwise mark it past. */
function webHomeDelete_(body) {
  var id = hmText_(body && body.id);
  if (!id) return { ok: false, error: 'id required' };
  if (hmPeopleLinks_().some(function(l) { return l.home === id; }) || hmContracts_().some(function(c) { return c.home === id; }))
    return { ok: false, error: 'It has people or contracts linked. Unlink them first, or mark it a past home: past homes are kept.' };
  return tiLocked_(function() {
    var sh = hmSheet_(HM_TAB_, HM_HEADERS_, false), at = sh ? tiRowOf_(sh, HM_HEADERS_.length, id) : -1;
    if (at === -1) return { ok: false, error: 'That home is already gone.' };
    sh.deleteRow(at);
    var ts = hmSheet_(HM_TRASH_TAB_, HM_TRASH_HEADERS_, false);
    if (ts) for (var i = ts.getLastRow(); i >= 2; i--) if (hmText_(ts.getRange(i, 1).getValue()) === id) ts.deleteRow(i);
    return { ok: true };
  });
}

/** POST home_person { home, personId, role, remove? } — link a People card with a role, or unlink it. */
function webHomePerson_(body) {
  var b = body || {}, home = hmText_(b.home), pid = hmText_(b.personId), role = hmText_(b.role).slice(0, 40);
  if (!home || !pid) return { ok: false, error: 'Pick a home and a person.' };
  if (/^[=+@]/.test(role)) return { ok: false, error: 'A role can’t start with =, + or @.' };
  if (!b.remove && !hmPeopleBook_()[pid]) return { ok: false, error: 'That person isn’t in People.' };
  return tiLocked_(function() {
    var sh = hmSheet_(HM_PEOPLE_TAB_, HM_PEOPLE_HEADERS_, true), rows = tiRows_(sh, 3);
    for (var i = rows.length - 1; i >= 0; i--) if (hmText_(rows[i][0]) === home && hmText_(rows[i][1]) === pid) {
      if (b.remove) { sh.deleteRow(i + 2); return { ok: true, removed: true }; }
      sh.getRange(i + 2, 3).setValue(role || 'Contact'); return { ok: true };
    }
    if (b.remove) return { ok: true, removed: false };
    sh.appendRow([home, pid, role || 'Contact']);
    return { ok: true };
  });
}

/** POST home_contract { id, home ('' unlinks) } — the contract's Home column. */
function webHomeContract_(body) {
  var id = hmText_(body && body.id), home = hmText_(body && body.home);
  if (!id) return { ok: false, error: 'id required' };
  if (home && !hmHomes_().some(function(h) { return h.id === home; })) return { ok: false, error: 'That home is gone.' };
  return tiLocked_(function() {
    var sh = getSpreadsheet().getSheetByName(TABS.CONTRACTS);
    if (!sh) return { ok: false, error: 'No Contracts tab yet.' };
    var col = hmContractHomeCol_(sh, true), at = tiRowOf_(sh, 1, id);
    if (at === -1) return { ok: false, error: 'That contract is gone.' };
    sh.getRange(at, col).setValue(home);
    return { ok: true };
  });
}

/**
 * POST home_trash_save { home, streams: [{stream, days: [weekday]}], binsOut, rule, holidays: [names], skipAway }
 * Saves the schedule and, for the main residence, keeps its Tasks in step (hmTrashSync_).
 */
function webHomeTrashSave_(body) {
  var b = body || {}, home = hmText_(b.home), h = hmHomes_().filter(function(x) { return x.id === home; })[0];
  if (!h) return { ok: false, error: 'That home is gone.' };
  var rule = HM_RULES_.indexOf(hmText_(b.rule)) === -1 ? 'none' : hmText_(b.rule);
  var streams = (Array.isArray(b.streams) ? b.streams : []).filter(function(s) { return HM_STREAMS_.indexOf(hmText_(s && s.stream)) !== -1; })
    .map(function(s) { return { stream: hmText_(s.stream), days: (Array.isArray(s.days) ? s.days : []).map(Number).filter(function(d) { return d >= 0 && d <= 6; }) }; });
  var hols = (Array.isArray(b.holidays) ? b.holidays : []).map(hmText_).filter(function(x) { return HM_HOLIDAYS_.indexOf(x) !== -1; });
  var binsOut = hmText_(b.binsOut).slice(0, 20);
  if (/^[=+@]/.test(binsOut)) return { ok: false, error: 'That time can’t start with =, + or @.' };
  tiLocked_(function() {
    var sh = hmSheet_(HM_TRASH_TAB_, HM_TRASH_HEADERS_, true);
    for (var i = sh.getLastRow(); i >= 2; i--) if (hmText_(sh.getRange(i, 1).getValue()) === home) sh.deleteRow(i);
    var rows = [[home, '*', '', binsOut, rule, hols.join(', '), String(b.skipAway) === 'true' || b.skipAway === true ? 'Yes' : 'No']];
    streams.forEach(function(s) { if (s.days.length) rows.push([home, s.stream, s.days.map(function(d) { return HM_DAYS_[d]; }).join(', '), '', '', '', '']); });
    sh.getRange(sh.getLastRow() + 1, 1, rows.length, HM_TRASH_HEADERS_.length).setNumberFormat('@').setValues(rows);
  });
  var sync = h.kind === 'main' ? hmTrashSync_(home) : { made: 0, ended: 0 };
  return { ok: true, made: sync.made, ended: sync.ended };
}

/**
 * The main residence's trash Tasks, in step with its schedule: one open recurring Task per night.
 * A night with none gets one (due the next such night, the home's rules applied); a linked Task for a
 * night no longer needed is removed (its done history stays). Tasks found by hand are left to Link.
 */
function hmTrashSync_(home) {
  var t = hmTrash_()[home] || { streams: [] }, nights = hmTrashNights_(home, t.streams), sheet = getSpreadsheet().getSheetByName(TABS.TASKS);
  if (!sheet) return { made: 0, ended: 0 };
  var rows = hmTaskRows_(), today = hmToday_(), made = 0, ended = 0, away = { on: false };
  try { away = awayStatus_(); } catch (e) {}
  var found = hmTrashFound_(home, nights, rows).map(function(f) { return f.night; });
  // Linked Tasks for nights the schedule no longer has.
  for (var i = rows.length - 1; i >= 0; i--) {
    var mt = hmText_(rows[i][6]).match(/VERA home trash:([^|\s]+)\|[A-Z][a-z]{2}/);
    if (!mt || mt[1] !== home || hmText_(rows[i][4]) !== 'Open') continue;
    var tag = mt[0];
    if (!nights.some(function(x) { return x.tag === tag; })) { sheet.deleteRow(i + 2); ended++; }
  }
  rows = hmTaskRows_();
  nights.forEach(function(x) {
    var have = rows.some(function(r) { return hmText_(r[6]).indexOf(x.tag) !== -1 && hmText_(r[4]) === 'Open'; });
    if (have || found.indexOf(x.night) !== -1) return;
    var first = today; while (hmWeekday_(first) !== x.night) first = hmAddDays_(first, 1);
    var due = hmTrashNextDue_(first, t.rule, t.holidays, away, t.skipAway);
    veraLocked_(function() {
      var id = taskNextId_(sheet, today.replace(/-/g, ''));
      sheet.getRange(sheet.getLastRow() + 1, 1, 1, TASK_HEADERS.length).setValues([[id, x.text + (t.binsOut ? ' · bins out ' + t.binsOut : ''), today, due, 'Open', x.recurring,
        x.tag + ' (from Household › Homes › Trash)', '', '']]);
    });
    made++;
  });
  return { made: made, ended: ended };
}

/** POST home_trash_link { home } — tag the Tasks found by hand so the home keeps them; none are made again. */
function webHomeTrashLink_(body) {
  var home = hmText_(body && body.home), t = hmTrash_()[home] || { streams: [] }, nights = hmTrashNights_(home, t.streams);
  var sheet = getSpreadsheet().getSheetByName(TABS.TASKS);
  if (!sheet) return { ok: false, error: 'No Tasks tab.' };
  var rows = hmTaskRows_(), found = hmTrashFound_(home, nights, rows), n = 0;
  found.forEach(function(f) {
    for (var i = 0; i < rows.length; i++) if (hmText_(rows[i][0]) === f.id) {
      var notes = hmText_(rows[i][6]);
      sheet.getRange(i + 2, 7).setValue(f.tag + ' (from Household › Homes › Trash)' + (notes ? ' ' + notes : '')); n++; break;
    }
  });
  return { ok: true, linked: n };
}

/**
 * WebApp.js webCompleteTask_: the due date for a home's next trash Task (the home's holiday rule and
 * Skip while away), given the date plain recurrence chose. Unchanged for anything else.
 */
function hmTrashAdjust_(notes, nextIso) {
  var m = hmText_(notes).match(/VERA home trash:([^|\s]+)\|/);
  if (!m) return nextIso;
  var t = hmTrash_()[m[1]]; if (!t) return nextIso;
  var away = { on: false }; try { away = awayStatus_(); } catch (e) {}
  return hmTrashNextDue_(nextIso, t.rule, t.holidays, away, t.skipAway);
}

/** POST home_setup { name, nickname, how, address, since, leaseId, streams, binsOut, rule, holidays, link } — the first home, from what VERA knows. */
function webHomeSetup_(body) {
  var b = body || {};
  if (hmHomes_().length) return { ok: false, error: 'There’s already a home. Add another from Homes.' };
  var r = webHomeSave_({ name: b.name || 'Our home', nickname: b.nickname, kind: 'main', how: b.how, address: b.address, since: b.since, victoria: true });
  if (!r.ok) return r;
  if (hmText_(b.leaseId)) webHomeContract_({ id: b.leaseId, home: r.id });
  var streams = (Array.isArray(b.streams) ? b.streams : []).map(function(s) { return { stream: s.stream, days: Array.isArray(s.days) ? s.days : hmDays_(s.days) }; });
  if (streams.length && b.link) {
    // Link the Tasks made by hand first, so the schedule's sync finds them and makes none.
    tiLocked_(function() {
      var sh = hmSheet_(HM_TRASH_TAB_, HM_TRASH_HEADERS_, true);
      var rows = [[r.id, '*', '', hmText_(b.binsOut), HM_RULES_.indexOf(b.rule) === -1 ? 'none' : b.rule, (b.holidays || []).join(', '), 'No']];
      streams.forEach(function(s) { if (s.days.length) rows.push([r.id, s.stream, s.days.map(function(d) { return HM_DAYS_[d]; }).join(', '), '', '', '', '']); });
      sh.getRange(sh.getLastRow() + 1, 1, rows.length, HM_TRASH_HEADERS_.length).setNumberFormat('@').setValues(rows);
    });
    var lk = webHomeTrashLink_({ home: r.id });
    var sync = hmTrashSync_(r.id);
    return { ok: true, id: r.id, linked: lk.linked, made: sync.made };
  }
  if (streams.length) { var s2 = webHomeTrashSave_({ home: r.id, streams: streams, binsOut: b.binsOut, rule: b.rule, holidays: b.holidays }); return { ok: true, id: r.id, linked: 0, made: s2.made }; }
  return { ok: true, id: r.id, linked: 0, made: 0 };
}

// ---- nightly ---------------------------------------------------------------------------------------

/** Nightly: the main residence's lease ended with nothing logged → one Task to say what happened. */
function hmCheckHomes_() {
  var main = hmMain_(hmHomes_());
  if (!main) return { skipped: 'no main residence' };
  var lease = hmLease_(main.id, hmContracts_()), today = hmToday_();
  if (!lease || !lease.end || lease.end >= today) return { ok: true, lease: lease ? lease.end : '' };
  var sheet = getSpreadsheet().getSheetByName(TABS.TASKS); if (!sheet) return { skipped: 'no Tasks tab' };
  var tag = HM_LEASE_TAG_ + main.id + '|' + lease.end;
  if (hmTaskRows_().some(function(r) { return hmText_(r[6]).indexOf(tag) !== -1; })) return { ok: true, asked: false };
  var text = 'Lease ended ' + lease.end + ': renewed, month to month, or moving?';
  var notes = tag + ' (from Household › Homes) Renewed: set the new end date in Finances › Contracts. Moving: add the new home and make it the main residence. The trash Tasks keep going meanwhile.';
  veraLocked_(function() {
    var id = taskNextId_(sheet, today.replace(/-/g, ''));
    sheet.getRange(sheet.getLastRow() + 1, 1, 1, TASK_HEADERS.length).setValues([[id, text, today, today, 'Open', '', notes, '', '']]);
  });
  return { ok: true, asked: true };
}

/** GET homes for whoever's asking: Victoria sees the main residence and the homes marked for her; the owner, all of them. */
function hmForViewer_(d) {
  var owner = true; try { owner = !_veraWho_ || !!_veraWho_.owner; } catch (e) {}
  if (owner || !d || !d.homes) return d;
  return Object.assign({}, d, { viewer: 'victoria', homes: d.homes.filter(function(h) { return h.kind === 'main' || h.victoria; }), suggest: null, book: [], contracts: [] });
}
