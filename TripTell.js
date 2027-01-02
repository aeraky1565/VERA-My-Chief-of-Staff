// ============================================================
// VERA — TripTell.js
// Travel › a trip's itinerary › People to tell: "tell Sarah, Peter and Mike I'm
// in town". Each note becomes a flag on its day, with the numbers of the people
// it names (from People), and clears when ticked or when the trip ends.
// ============================================================
//
// Notes live in the Trip People tab, keyed by the trip's ID (the Trip Key too,
// for a trip that has no ID yet), so they follow a trip that is renamed or
// moved. "When I land" is the trip's first day; "a few days before" is 3 days
// before it; "a week before" is 7; "on a date" stays put.
//
// Names are matched to People the way Reach out does it: a full name in the note,
// else a first name that only one person has. Two with that first name → you pick
// (the pick is kept on the note). No match → the name stays text, with
// "+ Add to People". VERA never sends a message: the flag gives names and numbers.
//
// Private: the shared itinerary (TripShare.js) never reads this tab.
//
// Two layers, so the tests need no Google:
//   tt*_ (pure)   matching, due dates, the flags
//   webTripTell*_ the reads and writes
//
// Routes: GET trip_tell; POST trip_tell_save, trip_tell_done, trip_tell_delete,
// trip_tell_add_person (WebApp.js). Nightly: ttNightly_ (NightlyRunner.js).
// ============================================================

var TT_TAB_ = 'Trip People';
var TT_HEADERS_ = ['ID', 'Trip ID', 'Trip Key', 'Note', 'When', 'Date', 'Picks', 'Done', 'Done On', 'Created'];
var TT_WHENS_ = ['land', 'few', 'week', 'date'];
var TT_FLAG_PREFIX_ = 'TRIPTELL|';
// Capitalised words that are not names.
var TT_STOP_ = ('tell let ask text call message email say meet see invite remind i i\'m im i\'ll ill i\'d we we\'re our my the a an and or ' +
  'dinner lunch brunch breakfast coffee drinks party saturday sunday monday tuesday wednesday thursday friday weekend tonight tomorrow today ' +
  'january february march april may june july august september october november december town trip flight hotel airport').split(' ');

// ---- pure: small helpers -------------------------------------------------------

function ttText_(v) { return v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); }
function ttJson_(v) { try { var o = JSON.parse(String(v || '')); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
function ttAdd_(iso, n) { var p = iso.split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2] + n)).toISOString().slice(0, 10); }
function ttIso_(v) { var s = ttText_(v); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : ''; }
function ttEsc_(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/** Pure: the day a note is due. trip: {startDate}. */
function ttDue_(when, date, trip) {
  var start = trip && ttIso_(trip.startDate);
  if (when === 'date') return ttIso_(date);
  if (!start) return '';
  return when === 'week' ? ttAdd_(start, -7) : when === 'few' ? ttAdd_(start, -3) : start;
}
/** Pure: the when in words. */
function ttWhenText_(when) { return { land: 'When I land', few: 'A few days before', week: 'A week before', date: 'On a date' }[when] || 'When I land'; }

/**
 * Pure: the names a note mentions, matched to People. book: [{id, name, phone}]; picks: {text: personId};
 * exclude: words that aren't names here (the trip's label). → [{text, status: 'matched'|'ambiguous'|'unmatched', person?, options?}]
 */
function ttMatch_(note, book, picks, exclude) {
  var text = ttText_(note), out = [], used = [], low = text.toLowerCase();
  picks = picks || {};
  var skip = {}; TT_STOP_.forEach(function(w) { skip[w] = 1; });
  (exclude || []).forEach(function(w) { String(w || '').toLowerCase().split(/[^a-z'’]+/).forEach(function(x) { if (x) skip[x] = 1; }); });
  // Full names first (longest first), so "Sarah Lind" isn't also read as "Sarah".
  (book || []).slice().sort(function(a, b) { return ttText_(b.name).length - ttText_(a.name).length; }).forEach(function(p) {
    var n = ttText_(p.name); if (!n || n.indexOf(' ') < 0) return;
    var m = new RegExp('(^|[^A-Za-z])(' + ttEsc_(n) + ')(?![A-Za-z])', 'i').exec(text);
    if (m && !used.some(function(u) { return m.index + m[1].length < u[1] && m.index + m[1].length + n.length > u[0]; })) {
      used.push([m.index + m[1].length, m.index + m[1].length + n.length]);
      out.push({ text: m[2], status: 'matched', person: { id: p.id, name: n, phone: ttText_(p.phone) }, at: m.index + m[1].length });
    }
  });
  // Then capitalised words. Ones side by side ("Steve George") are one person's full name.
  var re = /[A-Z][A-Za-z'’-]*/g, w, words = [];
  while ((w = re.exec(text))) {
    var s = w.index, e = s + w[0].length, word = w[0].replace(/['’]s$/, '');
    if (used.some(function(u) { return s < u[1] && e > u[0]; })) continue;
    var lw = w[0].toLowerCase().replace(/’/g, "'");
    if (skip[word.toLowerCase().replace(/’/g, "'")] || skip[lw]) continue;
    var prev = words[words.length - 1];
    if (prev && !prev.closed && /^ +$/.test(text.slice(prev.e, s))) { prev.text += ' ' + word; prev.e = e; }
    else words.push({ text: word, s: s, e: e });
    if (word !== w[0]) words[words.length - 1].closed = true;   // "Steve's" ends the name
  }
  var asPerson = function(p) { return { id: p.id, name: ttText_(p.name), phone: ttText_(p.phone) }; };
  words.forEach(function(x) {
    var name = x.text, s = x.s, first = name.split(' ')[0].toLowerCase();
    if (out.some(function(o) { return o.text.toLowerCase() === name.toLowerCase(); })) return;
    var same = (book || []).filter(function(p) { return ttText_(p.name).toLowerCase().split(' ')[0] === first; });
    var picked = picks[name] && same.filter(function(p) { return p.id === picks[name]; })[0];
    if (picked) out.push({ text: name, status: 'matched', person: asPerson(picked), at: s });
    // A full name not in People is its own person; anyone with its first name is only offered.
    else if (name.indexOf(' ') > 0) out.push({ text: name, status: 'unmatched', maybe: same.map(function(p) { return { id: p.id, name: ttText_(p.name) }; }), at: s });
    else if (same.length === 1) out.push({ text: name, status: 'matched', person: asPerson(same[0]), at: s });
    else if (same.length > 1) out.push({ text: name, status: 'ambiguous', options: same.map(function(p) { return { id: p.id, name: ttText_(p.name) }; }), at: s });
    else out.push({ text: name, status: 'unmatched', at: s });
  });
  return out.sort(function(a, b) { return a.at - b.at; }).map(function(o) { delete o.at; return o; });
}

/** Pure: the flag's numbers line: "Sarah Lind 555-0142 · Mike (no number saved)". */
function ttNumbers_(names) {
  return (names || []).map(function(n) {
    if (n.status === 'matched') return n.person.name + ' ' + (n.person.phone || '(no number saved)');
    return n.text + ' (' + (n.status === 'ambiguous' ? 'pick which one on the trip' : 'not in People') + ')';
  }).join(' · ');
}

/**
 * Pure: the flags due today. notes: [{id, note, when, date, done, names, trip: {label, startDate, endDate}}].
 * A note flags from its day until the trip ends (a fixed date after the trip still flags on its day), never once done.
 */
function ttFlags_(notes, today) {
  var out = {};
  (notes || []).forEach(function(n) {
    if (n.done || !n.trip) return;
    var due = ttDue_(n.when, n.date, n.trip), end = ttIso_(n.trip.endDate) || ttIso_(n.trip.startDate);
    if (!due || due > today) return;
    if (today > (due > end ? due : end)) return;
    var nums = ttNumbers_(n.names);
    out[TT_FLAG_PREFIX_ + n.id] = { flag: '📍 ' + (n.trip.label || 'Trip') + ': ' + n.note,
      reason: (nums ? nums + '. ' : '') + 'From your ' + (n.trip.label || '') + ' trip (People to tell). Tick it done here or on the trip.', urgency: 'Medium', due: due };
  });
  return out;
}

// ---- I/O ----------------------------------------------------------------------

function ttSheet_() { return tiSchema_(ensureSheet(getSpreadsheet(), TT_TAB_, TT_HEADERS_), TT_HEADERS_); }
function ttTz_() { try { return Session.getScriptTimeZone(); } catch (e) { return 'America/New_York'; } }
function ttToday_() { return Utilities.formatDate(new Date(), ttTz_(), 'yyyy-MM-dd'); }
function ttCell_(v) { return v instanceof Date ? Utilities.formatDate(v, ttTz_(), 'yyyy-MM-dd') : ttText_(v); }
function ttRead_() {
  return tiRows_(ttSheet_(), TT_HEADERS_.length).map(function(r, i) {
    return { row: i + 2, id: ttText_(r[0]), tripId: ttText_(r[1]), tripKey: ttCell_(r[2]), note: ttText_(r[3]), when: TT_WHENS_.indexOf(ttText_(r[4])) >= 0 ? ttText_(r[4]) : 'land',
      date: ttCell_(r[5]), picks: ttJson_(r[6]), done: /^(yes|true)$/i.test(ttText_(r[7])), doneOn: ttCell_(r[8]), created: ttText_(r[9]) };
  }).filter(function(n) { return n.id; });
}
function ttBook_() { return typeof roBook_ === 'function' ? roBook_() : []; }
/** The trip a note belongs to: by ID (following merges), else its Trip Key "startDate|label". */
function ttTripFor_(n) {
  var rec = n.tripId && typeof getTripById_ === 'function' ? getTripById_(n.tripId) : null;
  if (rec) return { label: rec.label, startDate: rec.startDate, endDate: rec.endDate };
  var k = String(n.tripKey || '').split('|');
  return k.length > 1 && ttIso_(k[0]) ? { label: k.slice(1).join('|'), startDate: k[0], endDate: k[0] } : null;
}
function ttIsTrip_(n, tripId, tripKey) { return (tripId && n.tripId === tripId) || (tripKey && n.tripKey === tripKey); }
function ttView_(n, trip, book) {
  var names = ttMatch_(n.note, book, n.picks, trip ? [trip.label] : []);
  return { id: n.id, note: n.note, when: n.when, whenText: ttWhenText_(n.when), date: n.date, due: ttDue_(n.when, n.date, trip), done: n.done, doneOn: n.doneOn, names: names };
}

/** GET trip_tell {tripId, tripKey} → { ok, notes } for one trip. */
function webTripTell_(p) {
  p = p || {};
  var tripId = ttText_(p.tripId), tripKey = ttText_(p.tripKey), book = ttBook_();
  var notes = ttRead_().filter(function(n) { return ttIsTrip_(n, tripId, tripKey); });
  var trip = notes[0] ? ttTripFor_(notes[0]) : ttTripFor_({ tripId: tripId, tripKey: tripKey });
  return { ok: true, notes: notes.map(function(n) { return ttView_(n, trip, book); }).sort(function(a, b) { return (a.done - b.done) || String(a.due).localeCompare(String(b.due)); }) };
}

/** POST trip_tell_save {id?, tripId, tripKey, note, when, date, picks} (owner only). */
function webTripTellSave_(b) {
  b = b || {};
  var note = ttText_(b.note).slice(0, 500), when = TT_WHENS_.indexOf(b.when) >= 0 ? b.when : 'land', date = ttIso_(b.date);
  if (!note) return { ok: false, error: 'Write who to tell, e.g. “tell Sarah I’m in town”.' };
  if (when === 'date' && !date) return { ok: false, error: 'Pick the date.' };
  var out = tiLocked_(function() {
    var sh = ttSheet_(), list = ttRead_(), id = ttText_(b.id), cur = id ? list.filter(function(n) { return n.id === id; })[0] : null;
    if (id && !cur) return { ok: false, error: 'That note no longer exists. Reload the trip.' };
    var tripId = cur ? cur.tripId : ttText_(b.tripId), tripKey = cur ? cur.tripKey : ttText_(b.tripKey);
    if (!tripId && !tripKey) return { ok: false, error: 'Which trip? Open it from My trips and try again.' };
    var picks = b.picks && typeof b.picks === 'object' ? b.picks : (cur ? cur.picks : {});
    var row = [cur ? cur.id : tiMintId_('TT-'), tripId, tripKey, note, when, when === 'date' ? date : '', JSON.stringify(picks || {}), cur && cur.done ? 'Yes' : '', cur ? cur.doneOn : '', cur ? cur.created : new Date().toISOString()];
    if (cur) sh.getRange(cur.row, 1, 1, TT_HEADERS_.length).setValues([row]); else sh.appendRow(row);
    return { ok: true, id: row[0], tripId: tripId, tripKey: tripKey, note: note, when: when, date: row[5] };
  });
  if (!out.ok) return out;
  var trip = ttTripFor_({ tripId: out.tripId, tripKey: out.tripKey }), due = ttDue_(out.when, out.date, trip);
  return { ok: true, id: out.id, saved: 'Saved. “' + out.note + '” will be a flag on ' + (due ? ttNice_(due) : 'the trip’s first day') + '.' };
}
function ttNice_(iso) {
  var p = iso.split('-').map(Number), d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()] + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][p[1] - 1] + ' ' + p[2];
}

/** POST trip_tell_done {id, done} (owner only): ticks or unticks a note; its flag follows tonight (or now). */
function webTripTellDone_(b) {
  b = b || {};
  var id = ttText_(b.id), done = b.done !== false;
  var r = tiLocked_(function() {
    var sh = ttSheet_(), n = ttRead_().filter(function(x) { return x.id === id; })[0];
    if (!n) return { ok: false, error: 'That note no longer exists. Reload the trip.' };
    sh.getRange(n.row, 8, 1, 2).setValues([[done ? 'Yes' : '', done ? ttToday_() : '']]);
    return { ok: true, note: n.note };
  });
  if (!r.ok) return r;
  if (!done) { try { ttReopenFlag_(id); } catch (e) { Logger.log('webTripTellDone_ reopen: ' + e.message); } }   // else the resolved flag would tick it again
  try { ttFlagsNow_(); } catch (e) { Logger.log('webTripTellDone_ flags: ' + e.message); }
  return { ok: true, saved: done ? 'Done: “' + r.note + '”. Its flag is cleared.' : 'Opened “' + r.note + '” again.' };
}

/** POST trip_tell_delete {id} (owner only). */
function webTripTellDelete_(b) {
  var id = ttText_((b || {}).id);
  var r = tiLocked_(function() {
    var sh = ttSheet_(), n = ttRead_().filter(function(x) { return x.id === id; })[0];
    if (!n) return { ok: false, error: 'That note no longer exists.' };
    sh.deleteRow(n.row);
    return { ok: true, note: n.note };
  });
  if (!r.ok) return r;
  try { ttFlagsNow_(); } catch (e) {}
  return { ok: true, saved: 'Removed “' + r.note + '”.' };
}

/**
 * POST trip_tell_add_person {name, phone, email, memberType, notes} (owner only): a name from a note that
 * isn't in People yet, added through the usual People save, in a household of its own (named after them).
 */
function webTripTellAddPerson_(b) {
  b = b || {};
  var name = ttText_(b.name);
  if (!name) return { ok: false, error: 'A name is needed.' };
  var hh = webSaveHousehold_({ household: name, notes: 'Added from a trip’s People to tell.' });
  var p = webSaveContact_({ householdId: hh.id, name: name, phone: ttText_(b.phone), email: ttText_(b.email), memberType: ttText_(b.memberType) || 'Adult', notes: ttText_(b.notes) });
  return { ok: true, id: p.id, saved: 'Added ' + name + ' to People' + (ttText_(b.phone) ? ' with their number.' : '. Add a number there so flags can show it.') };
}

/** Marks a note's resolved flag row open again (its check then keeps or closes it). */
function ttReopenFlag_(id) {
  var flags = getSpreadsheet().getSheetByName(TABS.FLAGS); if (!flags || flags.getLastRow() < 2) return;
  var rows = flags.getRange(2, 10, flags.getLastRow() - 1, 1).getValues();
  for (var i = 0; i < rows.length; i++) if (ttText_(rows[i][0]) === TT_FLAG_PREFIX_ + id) flags.getRange(i + 2, 9).setValue('No');
}

/** Notes ticked done from their flag, then the flags for today. */
function ttFlagsNow_() {
  var flags = getSpreadsheet().getSheetByName(TABS.FLAGS); if (!flags) return;
  var today = ttToday_(), list = ttRead_(), sh = ttSheet_();
  // A flag resolved by hand ticks its note (so it isn't raised again).
  var resolved = {};
  if (flags.getLastRow() >= 2) flags.getRange(2, 1, flags.getLastRow() - 1, 10).getValues().forEach(function(r) {
    var k = ttText_(r[9]); if (k.indexOf(TT_FLAG_PREFIX_) === 0 && /^yes$/i.test(ttText_(r[8]))) resolved[k.slice(TT_FLAG_PREFIX_.length)] = 1;
  });
  var book = ttBook_(), notes = [];
  list.forEach(function(n) {
    var trip = ttTripFor_(n);
    if (!n.done && resolved[n.id] && trip && ttDue_(n.when, n.date, trip) <= today) { sh.getRange(n.row, 8, 1, 2).setValues([['Yes', today]]); n.done = true; }
    notes.push({ id: n.id, note: n.note, when: n.when, date: n.date, done: n.done, trip: trip, names: ttMatch_(n.note, book, n.picks, trip ? [trip.label] : []) });
  });
  upsertKeyedFlags_(flags, TT_FLAG_PREFIX_, 'People to tell', ttFlags_(notes, today), today);
}
function ttNightly_() { return tiLocked_(function() { ttFlagsNow_(); }); }
