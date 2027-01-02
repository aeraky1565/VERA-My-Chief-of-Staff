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
var HM_HEADERS_ = ['ID', 'Name', 'Nickname', 'Kind', 'How', 'Address', 'Since', 'Until', 'Victoria Sees', 'Weather Alerts', 'Notes', 'Updated', 'Neighborhood'];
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

/** Pure: "Example Run Drive, Sampletown, VA 00000" → "Sampletown, VA". '' when it can't tell. */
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
      address: hmText_(r[5]), since: hmYmd_(r[6]), until: hmYmd_(r[7]), victoria: hmYes_(r[8]), weather: hmYes_(r[9]), notes: hmText_(r[10]), updated: hmText_(r[11]), neighborhood: hmText_(r[12]) };
  });
}
function hmPeopleLinks_() {
  return hmRows_(HM_PEOPLE_TAB_, HM_PEOPLE_HEADERS_).filter(function(r) { return hmText_(r[0]) && hmText_(r[1]); })
    .map(function(r) { return { home: hmText_(r[0]), personId: hmText_(r[1]), role: hmText_(r[2]) }; });
}
/**
 * Pure: Skip while away is on unless turned Off. (Before it became the default, saving wrote "No"
 * when the box was simply left alone, so "No" and blank count as on.)
 */
function hmSkipAway_(v) { return !/^off$/i.test(hmText_(v)); }

/** → { home: { streams: [{stream, days}], binsOut, rule, holidays, skipAway } } */
function hmTrash_() {
  var out = {};
  hmRows_(HM_TRASH_TAB_, HM_TRASH_HEADERS_).forEach(function(r) {
    var home = hmText_(r[0]); if (!home) return;
    var t = out[home] = out[home] || { streams: [], binsOut: '', rule: 'none', holidays: [], skipAway: true };
    if (hmText_(r[1]) === '*') { t.binsOut = hmText_(r[3]); t.rule = HM_RULES_.indexOf(hmText_(r[4])) === -1 ? 'none' : hmText_(r[4]); t.holidays = hmHolidayList_(r[5]); t.skipAway = hmSkipAway_(r[6]); }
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
  var col = hmContractHomeCol_(sh, false), paid = typeof hrPaidCol_ === 'function' ? hrPaidCol_(sh, false) : 0, on = typeof hrOnCol_ === 'function' ? hrOnCol_(sh, false) : 0, dd = typeof hrDayCol_ === 'function' ? hrDayCol_(sh, false) : 0, w = Math.max(col, paid, on, dd, CONTRACT_HEADERS.length);
  return sh.getRange(2, 1, sh.getLastRow() - 1, w).getValues().filter(function(r) { return hmText_(r[0]); }).map(function(r) {
    return { id: hmText_(r[0]), name: hmText_(r[1]), category: hmText_(r[2]), counterparty: hmText_(r[3]), start: hmYmd_(r[4]), end: hmYmd_(r[5]),
      notice: hmText_(r[7]), cost: r[8], status: hmText_(r[9]), home: col ? hmText_(r[col - 1]) : '', paidThrough: paid ? hmText_(r[paid - 1]) : '', rentOn: on ? hmText_(r[on - 1]) : '', rentDay: dd ? hmText_(r[dd - 1]) : '' };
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
  var chores = []; try { chores = typeof huReadChores_ === 'function' ? huReadChores_(getSpreadsheet().getSheetByName(TABS.CHORES)) : []; } catch (e) {}
  var rent = {}; try { rent = typeof hrByHome_ === 'function' ? hrByHome_() : {}; } catch (e) {}   // HomeRent.js: rent days on Bills
  var out = homes.map(function(h) {
    var t = trash[h.id] || { streams: [], binsOut: '', rule: 'none', holidays: [], skipAway: true }, nights = hmTrashNights_(h.id, t.streams);
    var linked = rows.filter(function(r) { return hmText_(r[6]).indexOf(HM_TRASH_TAG_ + h.id + '|') !== -1 && hmText_(r[4]) === 'Open'; })
      .map(function(r) { return { id: hmText_(r[0]), task: hmText_(r[1]), due: hmYmd_(r[3]), recurring: hmText_(r[5]) }; });
    return Object.assign({}, h, {
      people: links.filter(function(l) { return l.home === h.id; }).map(function(l) { return Object.assign({ personId: l.personId, role: l.role }, book[l.personId] || { name: '(not in People any more)' }); }),
      contracts: contracts.filter(function(c) { return c.home === h.id; }), lease: hmLease_(h.id, contracts), rent: rent[h.id] || null,
      trash: t, nights: nights, linked: linked, found: h.kind === 'main' ? hmTrashFound_(h.id, nights, rows) : [],
      // The neighborhood's 📋 lines (police non-emergency, towing…) for this home's fridge sheet (#273).
      nbCheat: h.neighborhood && typeof ngCheatRows_ === 'function' ? ngCheatRows_(ngDetails_(h.neighborhood)) : [],
      // #274: the home's upkeep jobs (in Chores, each with its Task), and for the main residence the one-time tidy on offer.
      upkeep: typeof huForHome_ === 'function' ? huForHome_(h.id, chores, rows, today) : [],
      upkeepTidy: h.kind === 'main' && typeof huTidyPlan_ === 'function' ? huTidyPlan_(h, chores, rows).map(function(p) { return { kind: p.kind, text: p.text, detail: p.detail }; }) : []
    });
  });
  var res = { ok: true, today: today, homes: out, contracts: contracts.map(function(c) { return { id: c.id, name: c.name, category: c.category, counterparty: c.counterparty, end: c.end, home: c.home }; }),
    book: Object.keys(book).map(function(k) { return book[k]; }), kinds: HM_KINDS_, holidays: HM_HOLIDAYS_ };
  if (!homes.length) res.suggest = hmSuggest_(contracts, rows);
  if (typeof utForHomes_ === 'function') utForHomes_(res);   // HomeUtilities.js: utilities, companies, flags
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
      String(b.victoria) === 'true' || kind === 'main' ? 'Yes' : 'No', String(b.weather) === 'true' ? 'Yes' : 'No', hmText_(b.notes).slice(0, 300), new Date().toISOString(),
      b.neighborhood !== undefined ? hmText_(b.neighborhood) : ((hmHomes_().filter(function(x) { return x.id === id; })[0] || {}).neighborhood || '')];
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
  var oldMain = hmMain_(homes);
  if (body && body.preview) return { ok: true, preview: true, lines: hmMakeMainLines_(h, oldMain) };   // #316
  var said = hmMakeMainLines_(h, oldMain);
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
  // The Household cheat sheet now shows the new home's lines; the old home keeps its own (#271 part 3).
  try { r.sheets = hmSwapSheets_(oldMain ? oldMain.id : '', id); } catch (e) { Logger.log('homes: sheet swap: ' + e.message); }
  // #316: the Tasks follow the move at once: the old home's trash and upkeep Tasks end, the new home's begin.
  try { if (oldMain) hmTrashSync_(oldMain.id); hmTrashSync_(id); } catch (e) { Logger.log('homes: trash after the move: ' + e.message); }
  try { if (typeof huSyncTasks_ === 'function') huSyncTasks_(); } catch (e) { Logger.log('homes: upkeep after the move: ' + e.message); }
  r.lines = said;
  return r;
}

/** What making `h` the main residence changes, in words (#316): the preview and the toast say the same. */
function hmMakeMainLines_(h, oldMain) {
  var rows = hmTaskRows_(), today = hmToday_(), away = hmTrashAwayNow_(), trash = hmTrash_(), out = [];
  var city = h.address ? hmCity_(h.address) : '';
  if (h.address) out.push('Home address' + (city ? ', weather and the weekend memo’s home city' : '') + ' switch to ' + (city || h.address));
  out.push('The Household cheat sheet shows ' + h.name + '’s lines' + (oldMain ? '; ' + oldMain.name + ' keeps its own sheet' : ''));
  if (oldMain) {
    out = out.concat(hmTrashLines_(hmTrashPlan_(oldMain.id, trash[oldMain.id], false, rows, today, away), oldMain.name));
    var up = rows.filter(function(r) { return hmText_(r[4]) === 'Open' && hmText_(r[6]).indexOf('VERA home upkeep:' + oldMain.id + '|') !== -1; }).length;
    if (up) out.push(oldMain.name + ' becomes a past home: its ' + up + ' upkeep Task' + (up === 1 ? '' : 's') + ' end');
    else out.push(oldMain.name + ' becomes a past home (kept)');
  }
  var mk = hmTrashLines_(hmTrashPlan_(h.id, trash[h.id], true, rows, today, away), h.name);
  out = out.concat(mk.length ? mk : (trash[h.id] && trash[h.id].streams.length ? [] : [h.name + ' has no trash schedule yet: add one in Homes › Trash and its Tasks start']));
  return out;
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
  var res = tiLocked_(function() {
    var sh = getSpreadsheet().getSheetByName(TABS.CONTRACTS);
    if (!sh) return { ok: false, error: 'No Contracts tab yet.' };
    var col = hmContractHomeCol_(sh, true), at = tiRowOf_(sh, 1, id);
    if (at === -1) return { ok: false, error: 'That contract is gone.' };
    sh.getRange(at, col).setValue(home);
    return { ok: true };
  });
  if (res && res.ok && typeof hrSyncFor_ === 'function') res.rent = hrSyncFor_(id);   // HomeRent.js: a linked lease puts its rent days on Bills
  return res;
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
  if (b.preview) {   // #316: what saving would change, written nowhere
    var tp = { streams: streams.filter(function(x) { return x.days.length; }), binsOut: binsOut, rule: rule, holidays: hols, skipAway: !(String(b.skipAway) === 'false' || b.skipAway === false) };
    var lines = h.kind === 'main' ? hmTrashLines_(hmTrashPlan_(home, tp, true, hmTaskRows_(), hmToday_(), hmTrashAwayNow_()), '') : [];
    return { ok: true, preview: true, lines: lines.length ? lines : [h.kind === 'main' ? 'No Task changes: the trash Tasks already match.' : 'No Tasks: only the main residence gets trash Tasks.'] };
  }
  tiLocked_(function() {
    var sh = hmSheet_(HM_TRASH_TAB_, HM_TRASH_HEADERS_, true);
    // Columns you added after Skip While Away (e.g. Category, Instructions) are kept, per stream.
    var n = HM_TRASH_HEADERS_.length, width = Math.max(n, sh.getLastColumn()), extra = {};
    for (var i = sh.getLastRow(); i >= 2; i--) {
      var old = sh.getRange(i, 1, 1, width).getValues()[0];
      if (hmText_(old[0]) !== home) continue;
      extra[hmText_(old[1])] = old.slice(n);
      sh.deleteRow(i);
    }
    var pad = function(row, key) { var x = extra[key] || []; for (var j = n; j < width; j++) row.push(x[j - n] == null ? '' : x[j - n]); return row; };
    var rows = [pad([home, '*', '', binsOut, rule, hols.join(', '), String(b.skipAway) === 'false' || b.skipAway === false ? 'Off' : 'Yes'], '*')];
    streams.forEach(function(s) { if (s.days.length) rows.push(pad([home, s.stream, s.days.map(function(d) { return HM_DAYS_[d]; }).join(', '), '', '', '', ''], s.stream)); });
    sh.getRange(sh.getLastRow() + 1, 1, rows.length, width).setNumberFormat('@').setValues(rows);
  });
  var sync = hmTrashSync_(home);   // a home that isn't the main residence keeps no trash Tasks
  return { ok: true, made: sync.made, ended: sync.ended, lines: sync.lines };
}

/**
 * Pure: what hmTrashSync_ will do for a home (#316: the preview and the save share it).
 * t: { streams, binsOut, rule, holidays, skipAway }; isMain: only the main residence has trash Tasks.
 * rows: Tasks rows. → { end: [{ i, task, due }], make: [{ text, due, night, recurring, tag }] }
 */
function hmTrashPlan_(home, t, isMain, rows, today, away) {
  t = t || { streams: [] };
  var nights = isMain ? hmTrashNights_(home, t.streams) : [], end = [], make = [];
  var found = hmTrashFound_(home, nights, rows).map(function(f) { return f.night; });
  (rows || []).forEach(function(r, i) {
    var mt = hmText_(r[6]).match(/VERA home trash:([^|\s]+)\|[A-Z][a-z]{2}/);
    if (!mt || mt[1] !== home || hmText_(r[4]) !== 'Open') return;
    if (!nights.some(function(x) { return x.tag === mt[0]; })) end.push({ i: i, task: hmText_(r[1]), due: hmYmd_(r[3]), night: HM_DAYS_.indexOf(mt[0].slice(-3)) });
  });
  nights.forEach(function(x) {
    var have = (rows || []).some(function(r, i) { return hmText_(r[6]).indexOf(x.tag) !== -1 && hmText_(r[4]) === 'Open' && !end.some(function(e) { return e.i === i; }); });
    if (have || found.indexOf(x.night) !== -1) return;
    var first = today; while (hmWeekday_(first) !== x.night) first = hmAddDays_(first, 1);
    make.push({ text: x.text + (t.binsOut ? ' · bins out ' + t.binsOut : ''), due: hmTrashNextDue_(first, t.rule, t.holidays, away, t.skipAway), night: x.night, recurring: x.recurring, tag: x.tag });
  });
  return { end: end, make: make };
}

/** Pure: a trash plan in words, for the "What happens when you save" card and the toast. */
function hmTrashLines_(plan, homeName) {
  var out = [], made = plan.make || [], ended = plan.end || [];
  var day = function(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); if (!m) return ''; var d = new Date(+m[1], +m[2] - 1, +m[3]); return HM_DAYS_[d.getDay()] + ' ' + ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getMonth()] + ' ' + d.getDate(); };
  var at = homeName ? ' (' + homeName + ')' : '';
  if (ended.length === 1 && made.length === 1 && ended[0].night >= 0) return ['“Take out” night moves from ' + HM_DAY_NAMES_[ended[0].night] + ' to ' + HM_DAY_NAMES_[made[0].night] + ' evening' + at + '; next: ' + day(made[0].due)];
  made.forEach(function(m) { out.push('New Task' + at + ': “' + m.text + '”, ' + m.recurring.toLowerCase() + ', first ' + day(m.due)); });
  ended.forEach(function(e) { out.push('Ends' + at + ': “' + e.task + '”' + (e.due ? ' (was due ' + day(e.due) + ')' : '')); });
  return out;
}

/**
 * The main residence's trash Tasks, in step with its schedule: one open recurring Task per night.
 * A night with none gets one (due the next such night, the home's rules applied); a linked Task for a
 * night no longer needed is removed (its done history stays). Tasks found by hand are left to Link.
 */
function hmTrashSync_(home) {
  var t = hmTrash_()[home] || { streams: [] }, sheet = getSpreadsheet().getSheetByName(TABS.TASKS);
  if (!sheet) return { made: 0, ended: 0, lines: [] };
  var rows = hmTaskRows_(), today = hmToday_(), away = hmTrashAwayNow_();
  var h = hmHomes_().filter(function(x) { return x.id === home; })[0];
  var plan = hmTrashPlan_(home, t, !!h && h.kind === 'main', rows, today, away), lines = hmTrashLines_(plan, '');
  // Linked Tasks for nights the schedule no longer has (or a home that's no longer the main residence).
  plan.end.slice().sort(function(a, b) { return b.i - a.i; }).forEach(function(e) { sheet.deleteRow(e.i + 2); });
  plan.make.forEach(function(m) {
    veraLocked_(function() {
      var id = taskNextId_(sheet, today.replace(/-/g, ''));
      sheet.getRange(sheet.getLastRow() + 1, 1, 1, TASK_HEADERS.length).setValues([[id, m.text, today, m.due, 'Open', m.recurring,
        m.tag + ' (from Household › Homes › Trash)', '', '']]);
    });
  });
  return { made: plan.make.length, ended: plan.end.length, lines: lines };
}

/** Away for the trash rules: a trip you're on, else Away mode (HomeAway.js). */
function hmTrashAwayNow_() {
  try { return typeof haWindowNow_ === 'function' ? haTrashAway_(haWindowNow_()) : awayStatus_(); } catch (e) { return { on: false }; }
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
  var away = { on: false }; try { away = typeof haWindowNow_ === 'function' ? haTrashAway_(haWindowNow_()) : awayStatus_(); } catch (e) {}
  return hmTrashNextDue_(nextIso, t.rule, t.holidays, away, t.skipAway);
}

/** POST home_setup { name, nickname, how, address, since, leaseId, streams, binsOut, rule, holidays, link } — the first home, from what VERA knows. */
function webHomeSetup_(body) {
  var b = body || {};
  if (hmHomes_().length) return { ok: false, error: 'There’s already a home. Add another from Homes.' };
  if (b.preview) return { ok: true, preview: true, lines: hmSetupLines_(b) };   // #316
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

/** What a contract's new end date changes elsewhere, in words (#316); [] when it touches nothing else. */
function hmContractEndLines_(id, newEnd) {
  newEnd = hmYmd_(newEnd);
  var contracts = hmContracts_(), c = contracts.filter(function(x) { return x.id === id; })[0];
  if (!c || !c.home || !newEnd || newEnd === c.end) return [];
  var h = hmHomes_().filter(function(x) { return x.id === c.home; })[0];
  if (!h) return [];
  var after = contracts.map(function(x) { return x.id === id ? Object.assign({}, x, { end: newEnd }) : x; }), lease = hmLease_(h.id, after), out = [];
  var day = function(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso); var d = new Date(+m[1], +m[2] - 1, +m[3]); return HM_DAYS_[d.getDay()] + ' ' + ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getMonth()] + ' ' + d.getDate() + ', ' + m[1]; };
  if (!lease || lease.id !== id) return [c.name + ' is linked to ' + h.name + ' but isn’t its lease: nothing else changes'];
  if (h.kind !== 'main') return [h.name + ' isn’t the main residence: its lease date changes nothing else'];
  out.push('The day after ' + day(newEnd) + ', VERA adds a Task: renewed, month to month, or moving?');
  out.push('The trash Tasks keep going until you move');
  if (c.rentOn || c.rentDay) out.push('Rent days on the calendar run to the new end date');
  if (newEnd < hmToday_()) out.push({ t: 'That date has passed: the Task comes tonight', warn: true });
  return out;
}

/** What setting up the first home changes, in words (#316). */
function hmSetupLines_(b) {
  var out = [], name = hmText_(b.nickname) || hmText_(b.name) || 'Our home', city = b.address ? hmCity_(b.address) : '';
  out.push(name + ' becomes your main residence');
  if (hmText_(b.address)) out.push('Home address' + (city ? ', weather and the weekend memo’s home city' : '') + ' use ' + (city || hmText_(b.address)));
  if (hmText_(b.leaseId)) { var c = hmContracts_().filter(function(x) { return x.id === hmText_(b.leaseId); })[0]; out.push('The lease' + (c && c.name ? ' “' + c.name + '”' : '') + ' is linked: VERA asks what happens when it ends'); }
  var streams = (Array.isArray(b.streams) ? b.streams : []).map(function(s) { return { stream: s.stream, days: Array.isArray(s.days) ? s.days : hmDays_(s.days) }; }).filter(function(s) { return s.days.length; });
  if (streams.length) {
    var rows = hmTaskRows_(), nights = hmTrashNights_('new', streams), found = hmTrashFound_('new', nights, rows);
    if (b.link && found.length) out.push(found.length + ' trash Task' + (found.length === 1 ? '' : 's') + ' you already have will be linked, not made again');
    var plan = hmTrashPlan_('new', { streams: streams, binsOut: hmText_(b.binsOut), rule: b.rule, holidays: b.holidays || [], skipAway: true }, true, b.link ? rows : [], hmToday_(), hmTrashAwayNow_());
    out = out.concat(hmTrashLines_(plan, ''));
  }
  return out;
}

// ---- nightly ---------------------------------------------------------------------------------------

/** Nightly: the main residence's lease ended with nothing logged → one Task to say what happened. */
function hmCheckHomes_() {
  try { if (typeof hrSync_ === 'function') hrSync_(); } catch (e) { Logger.log('hmCheckHomes_ rent days: ' + e.message); }   // HomeRent.js
  try { if (typeof utNightly_ === 'function') utNightly_(); } catch (e) { Logger.log('hmCheckHomes_ payment days: ' + e.message); }   // HomeUtilities.js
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
  return Object.assign({}, d, { viewer: 'victoria', homes: d.homes.filter(function(h) { return h.kind === 'main' || h.victoria; }).map(function(h) { return Object.assign({}, h, { utilities: [] }); }), suggest: null, book: [], contracts: [], companies: [], utilityFlags: [], otherUtilities: [] });
}

// ============================================================
// #271 part 3: a cheat sheet per home, the swap on a move, and the moving project.
//
//   Home Details  Home | Section | Label | Value | Private | Star | Order
//                 Each home other than the main residence keeps its own cheat sheet here, started
//                 from a template for its kind and fully editable. The main residence's sheet is the
//                 home part of the Household cheat sheet (HouseholdInfo: Home Base, Internet, Utilities,
//                 Shut-offs, Trash, Nearby Help…), so nothing is typed twice. When another home becomes
//                 the main residence (webHomeMakeMain_), those lines move to the old home's Home Details
//                 and the new home's lines move into HouseholdInfo: the Household cheat sheet then shows
//                 the new home, and the old home keeps its sheet. The family lines (emergency contacts,
//                 insurance, medical…) stay where they are.
// ============================================================

var HM_DETAILS_TAB_ = 'Home Details';
var HM_DETAILS_HEADERS_ = ['Home', 'Section', 'Label', 'Value', 'Private', 'Star', 'Order'];
/** Sections that belong to a home, not the family: they travel with a move. */
var HM_HOME_SECTION_RE_ = /home base|address|wi-?fi|internet|utilit|shut.?off|safety|trash|recycl|nearby help|management|house rules|check.?(in|out)|caretaker|cleaner|season|parking|repair|codes|who handles/i;
/** A starting cheat sheet per kind of home: [section, [lines]]. */
var HM_TEMPLATES_ = {
  main:   [['Home Base', ['Address', 'Landlord or owner', 'Spare key']], ['Internet', ['Wi-Fi network', 'Wi-Fi password', 'Guest Wi-Fi network', 'Guest Wi-Fi password']],
           ['Utilities', ['Electric', 'Water', 'Gas', 'Internet provider']], ['Shut-offs', ['Water shut-off', 'Electrical panel', 'Gas shut-off', 'Fire extinguisher', 'First-aid kit', 'Smoke & CO detectors']],
           ['Nearby Help', ['Nearest ER', 'Urgent care', 'Poison Control', 'Police (non-emergency)']]],
  second: [['Check-in & check-out', ['Check-in', 'Check-out', 'Door code', 'Where the keys are']], ['House rules', ['Quiet hours', 'Pets', 'Smoking', 'Parking']], ['Caretaker & cleaner', ['Caretaker', 'Cleaner']],
           ['Internet', ['Guest Wi-Fi network', 'Guest Wi-Fi password']], ['Shut-offs', ['Water shut-off', 'Electrical panel', 'Gas shut-off', 'Fire extinguisher']],
           ['Nearby Help', ['Nearest ER', 'Urgent care', 'Poison Control', 'Police (non-emergency)']], ['Open & close for the season', ['Opening', 'Closing']]],
  rental: [['Management office', ['Office', 'After-hours maintenance']], ['How to report a repair', ['Report a repair']], ['House rules', ['Quiet hours', 'Pets', 'Smoking', 'Parking']],
           ['Shut-offs', ['Water shut-off', 'Electrical panel', 'Gas shut-off']], ['Nearby Help', ['Nearest ER', 'Urgent care', 'Poison Control']]],
  shared: [['Wi-Fi & codes', ['Wi-Fi network', 'Wi-Fi password', 'Door code']], ['Who handles what', ['Bills', 'Repairs', 'Scheduling stays']]]
};
HM_TEMPLATES_.buying = HM_TEMPLATES_.main; HM_TEMPLATES_.past = [];

/** Pure: a kind's template as rows ({section, label, value: '', private, order}). Passwords and codes start private. */
function hmTemplateRows_(kind) {
  var out = [], n = 0;
  (HM_TEMPLATES_[kind] || HM_TEMPLATES_.second).forEach(function(sec) { sec[1].forEach(function(l) {
    out.push({ section: sec[0], label: l, value: l === 'Poison Control' ? '1-800-222-1222' : '', private: /password|code/i.test(l) && !/guest/i.test(l), star: false, order: ++n });
  }); });
  return out;
}
/** Pure: rows → the cheat sheet's shape ({ sections: [{ section, subsections: [{ subsection: '', rows }] }] }), empty lines kept. */
function hmSheetShape_(rows) {
  var order = [], by = {};
  (rows || []).slice().sort(function(a, b) { return (a.order || 0) - (b.order || 0); }).forEach(function(r, i) {
    if (!by[r.section]) { by[r.section] = []; order.push(r.section); }
    by[r.section].push({ rowNum: 'd' + i, label: r.label, value: r.value, private: !!r.private, star: !!r.star });
  });
  return { sections: order.map(function(s) { return { section: s, subsections: [{ subsection: '', rows: by[s] }] }; }) };
}

function hmDetails_(home) {
  return hmRows_(HM_DETAILS_TAB_, HM_DETAILS_HEADERS_).filter(function(r) { return hmText_(r[0]) && (!home || hmText_(r[0]) === home); }).map(function(r) {
    return { home: hmText_(r[0]), section: hmText_(r[1]), label: hmText_(r[2]), value: hmText_(r[3]), private: hmYes_(r[4]), star: hmYes_(r[5]), order: Number(r[6]) || 0 };
  });
}
/** Writes a home's whole sheet (replacing what it had). */
function hmDetailsWrite_(home, rows) {
  var sh = hmSheet_(HM_DETAILS_TAB_, HM_DETAILS_HEADERS_, true);
  for (var i = sh.getLastRow(); i >= 2; i--) if (hmText_(sh.getRange(i, 1).getValue()) === home) sh.deleteRow(i);
  var out = (rows || []).map(function(r, k) { return [home, hmText_(r.section).slice(0, 60), hmText_(r.label).slice(0, 80), String(r.value == null ? '' : r.value).slice(0, 500),
    r.private ? 'Yes' : 'No', r.star ? 'Yes' : 'No', k + 1]; });
  if (out.length) sh.getRange(sh.getLastRow() + 1, 1, out.length, HM_DETAILS_HEADERS_.length).setNumberFormat('@').setValues(out);
  return out.length;
}

/** GET home_sheet { home } → { ok, home, main, rows, sheet } — the main residence's comes from the Household cheat sheet. */
function webGetHomeSheet_(e) {
  var id = hmText_(e && e.parameter && e.parameter.home), h = hmHomes_().filter(function(x) { return x.id === id; })[0];
  if (!h) return { ok: false, error: 'That home is gone.' };
  var owner = true; try { owner = !_veraWho_ || !!_veraWho_.owner; } catch (err0) {}
  if (!owner && h.kind !== 'main' && !h.victoria) return { ok: false, error: 'That home isn’t shared with you.' };
  if (h.kind === 'main') {
    var rows = [];
    try { (getHouseholdInfoData_().sections || []).forEach(function(s) { if (!HM_HOME_SECTION_RE_.test(s.section)) return;
      (s.subsections || []).forEach(function(ss) { (ss.rows || []).forEach(function(r) { rows.push({ section: s.section, label: r.label, value: r.value, private: !!r.private, star: !!r.star }); }); }); }); } catch (err) {}
    return { ok: true, home: id, main: true, rows: rows };
  }
  var mine = hmDetails_(id);
  return { ok: true, home: id, main: false, rows: mine, started: mine.length > 0, template: mine.length ? [] : hmTemplateRows_(h.kind) };
}

/** POST home_sheet_save { home, rows: [{section, label, value, private, star}] } — another home's cheat sheet, whole. */
function webHomeSheetSave_(body) {
  var b = body || {}, id = hmText_(b.home), h = hmHomes_().filter(function(x) { return x.id === id; })[0];
  if (!h) return { ok: false, error: 'That home is gone.' };
  if (h.kind === 'main') return { ok: false, error: 'The main residence’s sheet is the Household cheat sheet: edit it there.' };
  var rows = (Array.isArray(b.rows) ? b.rows : []).filter(function(r) { return r && hmText_(r.section) && hmText_(r.label); });
  if (rows.some(function(r) { return /^[=+@]/.test(hmText_(r.section)) || /^[=+@]/.test(hmText_(r.label)) || /^[=+@]/.test(hmText_(r.value)); })) return { ok: false, error: 'A line can’t start with =, + or @.' };
  if (rows.length > 300) return { ok: false, error: 'That’s more lines than a cheat sheet holds (300).' };
  var n = tiLocked_(function() { return hmDetailsWrite_(id, rows); });
  return { ok: true, lines: n };
}

/**
 * On a move: the old main residence's home lines leave the Household cheat sheet for its own Home Details;
 * the new one's Home Details lines come in. Family lines stay. → { out, in }.
 */
function hmSwapSheets_(oldId, newId) {
  var ss = getSpreadsheet(), hh = ss.getSheetByName(TABS.HOUSEHOLD_INFO), moved = { out: 0, in: 0 };
  if (!hh) return moved;
  var today = hmToday_();
  return tiLocked_(function() {
    var last = hh.getLastRow(), data = last >= 2 ? hh.getRange(2, 1, last - 1, 8).getValues() : [], leaving = [];
    data.forEach(function(r, i) { if (hmText_(r[0]) && hmText_(r[2]) && HM_HOME_SECTION_RE_.test(hmText_(r[0]))) leaving.push({ i: i, row: r }); });
    if (oldId && leaving.length) {
      hmDetailsWrite_(oldId, hmDetails_(oldId).concat(leaving.map(function(x) { return { section: hmText_(x.row[0]), label: hmText_(x.row[2]), value: formatDateVal_(x.row[3]), private: hmYes_(x.row[6]), star: hmYes_(x.row[7]) }; })));
      for (var k = leaving.length - 1; k >= 0; k--) hh.deleteRow(leaving[k].i + 2);
      moved.out = leaving.length;
    }
    var incoming = newId ? hmDetails_(newId).filter(function(r) { return String(r.value).trim(); }) : [];
    if (incoming.length) {
      hh.getRange(hh.getLastRow() + 1, 1, incoming.length, 8).setValues(incoming.map(function(r) { return [r.section, '', r.label, r.value, '', today, r.private ? 'Yes' : 'No', r.star ? 'Yes' : 'No']; }));
      hmDetailsWrite_(newId, []);
      moved.in = incoming.length;
    }
    return moved;
  });
}

// ---- the moving project --------------------------------------------------------------------------

/**
 * The default moving list: last year's "Move Out / Move In (May 2026)" project merged with VERA's defaults.
 * [phase, step, days before the move (negative = after), only when: '' | 'renting' (the new place is
 * rented) | 'buying' | 'renting now' (leaving a rented home)].
 */
var HM_MOVE_STEPS_ = [
  ['Find and secure the new place', 'Write a must-have vs nice-to-have list: bedrooms, parking, laundry, pets', 70, 'renting'],
  ['Find and secure the new place', 'Set up saved searches and alerts for listings', 70, 'renting'],
  ['Find and secure the new place', 'Check credit scores; gather pay stubs, ID and bank statements for applications', 63, 'renting'],
  ['Find and secure the new place', 'Schedule 3–5 viewings in the first two weeks', 63, 'renting'],
  ['Find and secure the new place', 'Apply to your top 2–3; don’t wait for the perfect one', 49, 'renting'],
  ['Find and secure the new place', 'Sign the lease, or close on the home', 30, ''],
  ['Find and secure the new place', 'Pay the deposit and first month, or closing costs: confirm wire or check', 30, ''],
  ['Find and secure the new place', 'Homeowners insurance quote before closing', 45, 'buying'],
  ['Leave the old place', 'Give written notice to the landlord (the lease’s notice period, from Contracts)', 60, 'renting now'],
  ['Movers and packing', 'Get quotes from at least 3 moving companies', 42, ''],
  ['Movers and packing', 'Make a home inventory, room by room: moving, selling, donating, staying', 42, ''],
  ['Movers and packing', 'Declutter: sell, donate or discard what isn’t moving', 35, ''],
  ['Movers and packing', 'Order packing supplies: boxes, tape, bubble wrap, labels', 28, ''],
  ['Movers and packing', 'Book the movers: date, time, insurance, large items', 28, ''],
  ['Movers and packing', 'Pack the non-essentials: off-season clothes, books, décor', 21, ''],
  ['Movers and packing', 'Arrange large items moving separately: book the pickup', 14, ''],
  ['Addresses and utilities', 'Forward mail with USPS', 14, ''],
  ['Addresses and utilities', 'Change your address: banks, cards, employer, subscriptions, government', 14, ''],
  ['Addresses and utilities', 'Set up electric and internet at the new place', 14, 'Household › Homes › the new home › ⚡ Utilities: add each one (same company? copy the account; it can end the old home’s the day before)'],
  ['Addresses and utilities', 'Cancel or transfer utilities at the old place, effective move-out', 30, ''],
  ['Addresses and utilities', 'Move or cancel renters insurance; start homeowners if you bought', 0, ''],
  ['Addresses and utilities', 'Set the trash & recycling days for the new home (Household › Homes › Trash): VERA swaps the Tasks and updates the fridge sheet', 0, ''],
  ['Move week', 'Confirm the move-in date and coordinate with the movers', 7, ''],
  ['Move week', 'Pick up the new keys and parking permits; do the move-in walk-through', 2, ''],
  ['Move week', 'Clean the old place to lease standard', 2, 'renting now'],
  ['Move week', 'Walk through the old place: photos and video of its condition', 2, 'renting now'],
  ['Move week', 'Return the keys; get written move-out confirmation', 0, 'renting now'],
  ['Move week', 'Make the new home the main residence (Household › Homes): the cheat sheet, weather and home address follow it', 0, ''],
  ['New neighborhood', 'Sign up for the county’s emergency alerts', -3, ''],
  ['New neighborhood', 'Update your voter registration; note the new polling place', -14, ''],
  ['New neighborhood', 'Get a parking permit if the street needs one', -7, ''],
  ['New neighborhood', 'Find the nearest ER, urgent care and vet (fills Nearby Help)', -7, ''],
  ['New neighborhood', 'Get a library card', -30, ''],
  ['After the move', 'Update your driver’s license and car registration', -30, ''],
  ['After the move', 'Follow up on the security deposit if it’s not back within the legal window', -30, 'renting now']];

/** Pure: the steps for this move. buying: the new place is bought; rentingNow: leaving a rented home. */
function hmMoveSteps_(buying, rentingNow) {
  return HM_MOVE_STEPS_.filter(function(s) { return !s[3] || (s[3] === 'renting' && !buying) || (s[3] === 'buying' && buying) || (s[3] === 'renting now' && rentingNow); });
}

/** POST home_move_project { home, date } — "Move to <home>" in Home Front › Projects, each step dated from the move. */
function webHomeMoveProject_(body) {
  var b = body || {}, id = hmText_(b.home), date = hmText_(b.date);
  var homes = hmHomes_(), to = homes.filter(function(x) { return x.id === id; })[0], from = hmMain_(homes);
  if (!to) return { ok: false, error: 'That home is gone.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: 'Pick the move date.' };
  var name = 'Move to ' + to.name, sheet = getSpreadsheet().getSheetByName(TABS.PROJECTS);
  if (!sheet) return { ok: false, error: 'No Projects tab yet.' };
  if (sheet.getLastRow() >= 2 && sheet.getRange(2, 2, sheet.getLastRow() - 1, 1).getValues().some(function(r) { return hmText_(r[0]) === name; }))
    return { ok: false, error: 'There’s already a “' + name + '” project in Home Front › Projects.' };
  var buying = to.kind === 'buying' || /own|bought|buy/i.test(to.how), rentingNow = !!from && /rent|lease/i.test(from.how);
  var steps = hmMoveSteps_(buying, rentingNow);
  var made = createProject_(name, steps.map(function(s) { return s[1].replace(/\|/g, '/') + '|Medium|' + s[0]; }), 'Shared', 'home:' + id);
  // Target date and Days Before on every row, then the due dates from them (Projects.js projRedate_).
  var last = sheet.getLastRow(), rows = sheet.getRange(2, 1, last - 1, PROJECT_HEADERS.length).getValues(), k = 0;
  rows.forEach(function(r, i) { if (hmText_(r[PROJ_COL.ID]) !== made.projectId) return;
    sheet.getRange(i + 2, PROJ_COL.TARGET_DATE + 1).setValue(date);
    sheet.getRange(i + 2, PROJ_COL.BEFORE + 1).setValue(steps[k] ? steps[k][2] : '');
    k++; });
  projRedate_(sheet, made.projectId);
  return { ok: true, projectId: made.projectId, name: name, steps: steps.length };
}

/** Which neighborhood a home is in (#273): the Homes tab's Neighborhood column. */
function hmSetNeighborhood_(home, ng) {
  return tiLocked_(function() {
    var sh = hmSheet_(HM_TAB_, HM_HEADERS_, false), at = sh ? tiRowOf_(sh, HM_HEADERS_.length, hmText_(home)) : -1;
    if (at === -1) return { ok: false, error: 'That home is gone.' };
    sh.getRange(at, 13, 1, 1).setNumberFormat('@').setValues([[hmText_(ng)]]); return { ok: true };
  });
}
