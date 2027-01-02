// ============================================================
// VERA — ReachOut.js
// Reach out: a call or text reminder, as one Google Task on the day.
//
// Two kinds of day:
//   - shared occasions (New Year's, both Eids, Easter, Mother's Day, Father's Day, Thanksgiving, Christmas,
//     and any you add), each with its own people from People, each Call or Text;
//   - personal dates in Important Dates whose "Reach Out" is Call or Text (default blank: nothing).
// On the day VERA adds ONE Google Task per occasion (not per person) to your main Tasks list (Config
// google_tasks_default_list, else Google's default), due that day, so it shows in Google Calendar:
//   "🎆 New Year’s: 📞 Call Mom, Dad · 💬 Text Lina, Mohamed", each name's phone in its notes.
// Made by the nightly run for today and tomorrow, once: VERA State REACH_OUT_DONE keeps what it made,
// so ticking it off or deleting it is final.
//
// Reach Out (a tab): ID | Occasion | Rule | Person ID | Name | How | Updated. One row per person per
// occasion. Occasion is a built-in key (new_year, eid_fitr…) or "custom:<name>" with its own Rule
// (MM-DD or an Important Dates rule like "2nd sun of may").
// Dates: fixed days and rules from ImportantDates.js; Eid al-Fitr from Ramadan mode's dates
// (HP_RAMADAN_STARTS_ + 30 days, shift included); Eid al-Adha from the table below (both expected,
// a day either way by moon sighting).
// ============================================================

var RO_TAB_ = 'Reach Out';
var RO_HEADERS_ = ['ID', 'Occasion', 'Rule', 'Person ID', 'Name', 'How', 'Updated'];
var RO_STORE_KEY_ = 'REACH_OUT_DONE';
var RO_OCCASIONS_ = [
  { key: 'new_year', name: 'New Year’s', icon: '🎆', rule: '01-01' },
  { key: 'eid_fitr', name: 'Eid al-Fitr', icon: '🌙', rule: 'eid-fitr' },
  { key: 'eid_adha', name: 'Eid al-Adha', icon: '🐑', rule: 'eid-adha' },
  { key: 'easter', name: 'Easter', icon: '🐣', rule: 'easter +0d' },
  { key: 'orthodox_easter', name: 'Orthodox Easter (Pascha)', icon: '☦️', rule: 'orthodox-easter' },
  { key: 'mothers_day', name: 'Mother’s Day', icon: '💐', rule: '2nd sun of may' },
  { key: 'fathers_day', name: 'Father’s Day', icon: '👔', rule: '3rd sun of jun' },
  { key: 'thanksgiving', name: 'Thanksgiving', icon: '🦃', rule: '4th thu of nov' },
  { key: 'christmas', name: 'Christmas', icon: '🎄', rule: '12-25' }];
// Eid al-Adha (10 Dhu al-Hijjah), expected dates. Add a year here when it runs out (YearSetup asks).
var RO_ADHA_ = { 2026: '2026-05-27', 2027: '2027-05-16', 2028: '2028-05-05', 2029: '2029-04-24', 2030: '2030-04-13', 2031: '2031-04-02', 2032: '2032-03-22' };

function roText_(v) { return v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); }
/** Pure: Call / Text / '' from anything typed. */
function roHow_(v) { var t = roText_(v); return /call|phone/i.test(t) ? 'Call' : /text|sms|message/i.test(t) ? 'Text' : ''; }
function roYmd_(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
// roAddDays_ → ptsAdd_ (PTOStrategy.js), the one shared date helper.
function roNice_(ymd) { var p = String(ymd || '').split('-'); if (p.length !== 3) return ''; var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()] + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+p[1] - 1] + ' ' + (+p[2]); }

/** Pure: an occasion's date in a year (yyyy-MM-dd), or ''. eidStarts: Ramadan starts; cfg for the shift. */
function roDateIn_(rule, year, eidStarts, cfg) {
  var r = roText_(rule).toLowerCase();
  if (r === 'eid-adha') return RO_ADHA_[year] || '';
  if (r === 'orthodox-easter') return roPascha_(year);
  if (r === 'eid-fitr') {
    var p = (typeof rmPeriods_ === 'function' ? rmPeriods_(eidStarts || [], cfg || {}) : []).filter(function(x) { return x.eid.slice(0, 4) === String(year); })[0];
    return p ? p.eid : '';
  }
  try { var d = occurrenceInYear_(rule, year, []); return d ? roYmd_(d) : ''; } catch (e) { return ''; }
}
/** Pure: Orthodox Easter (Pascha) in a year, Gregorian yyyy-MM-dd. Julian reckoning plus 13 days (1900-2099). */
function roPascha_(year) {
  var y = +year; if (!(y >= 1900 && y <= 2099)) return '';
  var a = y % 4, b = y % 7, c = y % 19, d = (19 * c + 15) % 30, e = (2 * a + 4 * b - d + 34) % 7;
  var m = Math.floor((d + e + 114) / 31), day = ((d + e + 114) % 31) + 1;
  return ptsAdd_(y + '-' + String(m).padStart(2, '0') + '-' + String(day).padStart(2, '0'), 13);
}
/** Pure: the next date on or after today. */
function roNext_(rule, today, eidStarts, cfg) {
  var y = +today.slice(0, 4);
  for (var i = 0; i < 2; i++) { var d = roDateIn_(rule, y + i, eidStarts, cfg); if (d && d >= today) return d; }
  return '';
}

/** Pure: the occasions with their people. rows: Reach Out values. → [{key, name, icon, rule, custom, people: [{id, personId, name, how}]}] */
function roOccasions_(rows) {
  var out = RO_OCCASIONS_.map(function(o) { return Object.assign({ custom: false, people: [] }, o); }), by = {};
  out.forEach(function(o) { by[o.key] = o; });
  (rows || []).forEach(function(r) {
    var key = roText_(r[1]); if (!key) return;
    var o = by[key];
    if (!o && /^custom:/.test(key)) { o = by[key] = { key: key, name: key.slice(7), icon: '📅', rule: roText_(r[2]), custom: true, people: [] }; out.push(o); }
    if (!o) return;
    if (o.custom && !o.rule) o.rule = roText_(r[2]);
    if (roText_(r[3]) || roText_(r[4])) o.people.push({ id: roText_(r[0]), personId: roText_(r[3]), name: roText_(r[4]), how: roHow_(r[5]) || 'Call' });
  });
  return out;
}

/** Pure: an occasion's task title. "🎆 New Year’s: 📞 Call Mom, Dad · 💬 Text Lina". */
function roTitle_(icon, name, people) {
  var calls = people.filter(function(p) { return p.how === 'Call'; }).map(function(p) { return p.name; });
  var texts = people.filter(function(p) { return p.how === 'Text'; }).map(function(p) { return p.name; });
  var parts = (calls.length ? ['📞 Call ' + calls.join(', ')] : []).concat(texts.length ? ['💬 Text ' + texts.join(', ')] : []);
  return (icon ? icon + ' ' : '') + name + ': ' + parts.join(' · ');
}
/** Pure: its notes: each person's number (from People), where it came from, and VERA's mark. */
function roNotes_(people, from, key) {
  return people.map(function(p) { return (p.how === 'Text' ? '💬 ' : '📞 ') + p.name + ' ' + (p.phone || '(no number saved in People)'); })
    .concat(['From VERA › ' + from, 'VERA reach:' + key]).join('\n');
}
/** Pure: a phone for a name from People: an exact name, else a unique first-name match. */
function roPhoneFor_(name, book) {
  var n = roText_(name).toLowerCase(); if (!n) return '';
  var exact = (book || []).filter(function(p) { return roText_(p.name).toLowerCase() === n; })[0];
  if (exact) return roText_(exact.phone);
  // A first-name match only when one side has no last name ("Mona" ~ "Mona Example"), never two different last names.
  var first = (book || []).filter(function(p) { var w = roText_(p.name).toLowerCase().split(' ');
    return w[0] === n.split(' ')[0] && (w.length === 1 || n.split(' ').length === 1); });
  return first.length === 1 ? roText_(first[0].phone) : '';
}

/**
 * Pure: what needs a task on a day. occasions (roOccasions_), dates (Important Dates rows as
 * {ID, Date, Label, Person, 'Reach Out'}), book: [{id, name, phone}].
 * → [{key, title, notes, due}]
 */
function roDue_(day, occasions, dates, book, eidStarts, cfg) {
  var y = +day.slice(0, 4), out = [], byId = {};
  (book || []).forEach(function(p) { byId[p.id] = p; });
  (occasions || []).forEach(function(o) {
    if (!o.people.length || roDateIn_(o.rule, y, eidStarts, cfg) !== day) return;
    var people = o.people.map(function(p) { var b = byId[p.personId]; return Object.assign({}, p, { name: p.name || (b && b.name) || '?', phone: (b && roText_(b.phone)) || roPhoneFor_(p.name, book) }); });
    var key = 'occ:' + o.key + '|' + day;
    out.push({ key: key, title: roTitle_(o.icon, o.name, people), notes: roNotes_(people, 'Important Dates › Reach out', key), due: day });
  });
  (dates || []).forEach(function(d) {
    var how = roHow_(d['Reach Out']), who = roText_(d.Person);
    if (!how || !who || !d.ID) return;
    var on = ''; try { var x = occurrenceInYear_(d.Date, y, []); on = x ? roYmd_(x) : ''; } catch (e) { on = ''; }
    if (on !== day) return;
    var label = roText_(d.Label), icon = /birthday/i.test(label) ? '🎂' : /anniversary|wedding/i.test(label) ? '💍' : '📅';
    var people = [{ name: who, how: how, phone: roPhoneFor_(who, book) }], key = 'id:' + d.ID + '|' + day;
    out.push({ key: key, title: roTitle_(icon, label, people), notes: roNotes_(people, 'Important Dates', key), due: day });
  });
  return out;
}

// ---- sheets and the book ----------------------------------------------------------------------------
function roSheet_() { return tiSchema_(ensureSheet(getSpreadsheet(), RO_TAB_, RO_HEADERS_), RO_HEADERS_); }
function roRows_() { var sh = getSpreadsheet().getSheetByName(RO_TAB_); return sh ? tiRows_(sh, RO_HEADERS_.length).filter(function(r) { return roText_(r[0]); }) : []; }
function roBook_() {
  try { return ((webGetAddressBook_() || {}).people || []).filter(function(p) { return !/^company$/i.test(roText_(p.memberType)); })
    .map(function(p) { return { id: roText_(p.id), name: roText_(p.name), phone: roText_(p.phone) }; }).filter(function(p) { return p.id && p.name; }); }
  catch (e) { Logger.log('roBook_: ' + e.message); return []; }
}
function roDates_() {
  try { return (webGetImportantDates_().dates || []); } catch (e) { Logger.log('roDates_: ' + e.message); return []; }
}
function roCfg_() { try { return getConfigValues() || {}; } catch (e) { return {}; } }
function roEidStarts_() { return typeof rmStarts_ === 'function' ? rmStarts_() : []; }
function roToday_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }

// ---- routes -------------------------------------------------------------------------------------------

/** GET reach_out → {ok, occasions: [{…, next, nextNice, people: [{…, phone}]}], people: [{id, name, phone}], dates: [{label, person, how, next}]} */
function webGetReachOut_() {
  var today = roToday_(), cfg = roCfg_(), starts = roEidStarts_(), book = roBook_(), byId = {};
  book.forEach(function(p) { byId[p.id] = p; });
  var occ = roOccasions_(roRows_()).map(function(o) {
    var next = roNext_(o.rule, today, starts, cfg);
    return Object.assign({}, o, { next: next, nextNice: roNice_(next),
      people: o.people.map(function(p) { var b = byId[p.personId]; return Object.assign({}, p, { phone: (b && b.phone) || roPhoneFor_(p.name, book) }); }) });
  });
  var dates = roDates_().filter(function(d) { return roHow_(d['Reach Out']); }).map(function(d) { return { id: d.ID, label: roText_(d.Label), person: roText_(d.Person), how: roHow_(d['Reach Out']), next: d.nextDate || '' }; });
  return { ok: true, today: today, occasions: occ, people: book.sort(function(a, b) { return a.name.localeCompare(b.name); }), dates: dates };
}

/**
 * POST reach_out_save {occasion, name?, rule?, people: [{personId, name, how}]} — replaces that occasion's
 * people. A new custom occasion: occasion "custom" with a name and a rule. Empty people on a custom
 * occasion removes it. → {ok, message}
 */
function webReachOutSave_(body) {
  var b = body || {}, key = roText_(b.occasion), people = Array.isArray(b.people) ? b.people : [];
  var built = RO_OCCASIONS_.filter(function(o) { return o.key === key; })[0], rule = '', name = '';
  if (!built) {
    name = roText_(b.name).replace(/^custom:/, '').slice(0, 40);
    if (key === 'custom' || /^custom:/.test(key)) { if (!name && /^custom:/.test(key)) name = key.slice(7); key = 'custom:' + name; }
    if (!name) return { ok: false, error: 'Give the occasion a name.' };
    rule = roText_(b.rule);
    if (!rule && /^custom:/.test(key)) { var had = roOccasions_(roRows_()).filter(function(o) { return o.key === key; })[0]; rule = had ? had.rule : ''; }
    if (!rule || !roDateIn_(rule, +roToday_().slice(0, 4), [], {}) && !roDateIn_(rule, +roToday_().slice(0, 4) + 1, [], {})) return { ok: false, error: 'Its date isn’t one VERA can read: use MM-DD (12-31) or a rule like “2nd sun of may”.' };
  }
  var clean = people.map(function(p) { return { personId: roText_(p.personId), name: roText_(p.name).slice(0, 60), how: roHow_(p.how) || 'Call' }; }).filter(function(p) { return p.personId || p.name; });
  var seen = {}; clean = clean.filter(function(p) { var k = (p.personId || p.name).toLowerCase(); if (seen[k]) return false; seen[k] = true; return true; });
  return tiLocked_(function() {
    var sh = roSheet_(), rows = tiRows_(sh, RO_HEADERS_.length);
    for (var i = rows.length - 1; i >= 0; i--) if (roText_(rows[i][1]) === key) sh.deleteRow(i + 2);
    var now = new Date().toISOString();
    clean.forEach(function(p, i) { sh.appendRow(['RO-' + Date.now() + '-' + i + (typeof veraIdTail_ === 'function' ? veraIdTail_('-') : ''), key, built ? '' : rule, p.personId, p.name, p.how, now]); });
    var nm = built ? built.name : name, next = roNext_(built ? built.rule : rule, roToday_(), roEidStarts_(), roCfg_());
    return { ok: true, occasion: key, message: !clean.length ? (built ? 'No one to reach out to on ' + nm + ' any more.' : 'Removed ' + nm + '.')
      : 'Saved ' + nm + ': ' + clean.length + ' ' + (clean.length === 1 ? 'person' : 'people') + '. VERA adds a Google Task on ' + (roNice_(next) || 'the day') + '.' };
  });
}

// ---- nightly ------------------------------------------------------------------------------------------

function roStore_() { try { return JSON.parse(veraStoreGet_(RO_STORE_KEY_) || '{}') || {}; } catch (e) { return {}; } }

/** Nightly: today's and tomorrow's reminders, each made once in the main Google Tasks list. → {made, kept} */
function roNightly_() {
  var today = roToday_(), cfg = roCfg_(), starts = roEidStarts_(), store = roStore_(), before = JSON.stringify(store);
  var occ = roOccasions_(roRows_()), dates = roDates_(), book = roBook_(), made = [], list = '', failed = [];
  [today, ptsAdd_(today, 1)].forEach(function(day) {
    roDue_(day, occ, dates, book, starts, cfg).forEach(function(it) {
      if (store[it.key]) return;
      if (!list) { try { list = gtDefaultList_(gtLists_()) || '@default'; } catch (e) { list = '@default'; } }
      try { gtInsert_(list, { title: it.title, notes: it.notes, due: it.due }); store[it.key] = today; made.push(it.title); }
      catch (e) { Logger.log('roNightly_: ' + it.key + ': ' + e.message); if (day === today) failed.push({ key: it.key, title: it.title, why: e.message }); }
    });
  });
  roFlagFailed_(failed, today);
  // Forget what's long past (keys end in their date).
  Object.keys(store).forEach(function(k) { var d = k.split('|').pop(); if (d < ptsAdd_(today, -60)) delete store[k]; });
  if (JSON.stringify(store) !== before) veraStoreSet_(RO_STORE_KEY_, JSON.stringify(store));
  Logger.log('roNightly_: ' + (made.length ? made.join(' | ') : 'nothing today'));
  return { made: made.length, titles: made };
}

var RO_FLAG_PREFIX_ = 'REACHOUT|';
/** Pure: a flag for each reminder that couldn't be made on its day (the try the night before failed too). */
function roFailedFlags_(failed, today) {
  var out = {};
  (failed || []).forEach(function(f) {
    out[RO_FLAG_PREFIX_ + f.key] = { flag: '📞 Reach out: “' + f.title + '” didn’t reach Google Tasks',
      reason: 'VERA tried last night and today (' + f.why + '). Call or text today by hand. The flag clears tomorrow.', urgency: 'Medium', due: today };
  });
  return out;
}
/** Raise those flags, and clear yesterday's. Never throws. */
function roFlagFailed_(failed, today) {
  try { var sh = getSpreadsheet().getSheetByName(TABS.FLAGS); if (sh) upsertKeyedFlags_(sh, RO_FLAG_PREFIX_, 'Reach out', roFailedFlags_(failed, today), today); }
  catch (e) { Logger.log('roNightly_ flags: ' + e.message); }
}

/** Run by hand from the Apps Script editor: make today's and tomorrow's reminders now. */
function runReachOut() { return roNightly_(); }
