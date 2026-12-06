// ============================================================
// VERA — GuestPage.js  (#261, #262)
// The guest version: one small page (docs/guest.html) for a sitter or a visitor, signed in by a
// code that ends after a date (People.js). Three parts, each ticked per guest in Access · Guest:
//   House: Wi-Fi, how things work and who to call, from the household cheat sheet. A line marked
//          private (or guessed private from its label: account, policy, ID numbers) never shows.
//   Jobs:  chores marked "For sitter" in Home › Chores, plus extra jobs typed on that guest.
//          A sitter's tick counts as done, the same as yours ("Done by Sam").
//   Stay:  their dates (From and end date on the guest), and room, parking and nearby from the
//          household cheat sheet's guest lines (Home › Hosting's guide is built from the same).
// A guest's code is refused for every route but these (guestGate_), so hiding is not the only lock.
// The owner can preview a guest's page (as=<name>); nothing ticked in a preview counts.
// Two layers: pure (guestGate_, guestHouse_, guestStay_, guestJobs_, guestShows_) and the reads.
// ============================================================

var GUEST_ROUTES_ = ['whoami', 'guest_home', 'guest_tick'];
var CH_SITTER_COL_ = 'For Sitter';

/**
 * Pure: may this person call this route? → '' when yes, else why not. Only guests are limited:
 * a guest may use the guest routes; a guest whose code has ended, only guest_home (which says so).
 */
function guestGate_(who, action) {
  if (!who || who.view !== 'guest' || who.owner) return '';
  if (who.ended) return action === 'guest_home' ? '' : 'This link has ended';
  return GUEST_ROUTES_.indexOf(String(action || '')) !== -1 ? '' : 'Guests can only open the guest page';
}

/** Pure: a cheat-sheet line that never reaches a guest: marked private, or guessed so from its label. */
function guestPrivate_(r) {
  if (!r) return true;
  if (r.private === true) return true;
  if (r.private === false) return false;
  return /(^|[^a-z])(id|ssn|vin|pin)([^a-z]|$)|#|number|account|policy|member/i.test(String(r.label || ''));
}

/** Pure: every public line of the cheat sheet, with where it sits. */
function guestLines_(sections) {
  var out = [];
  (sections || []).forEach(function(s) {
    (s.subsections || []).forEach(function(ss) {
      (ss.rows || []).forEach(function(r) {
        if (!String(r.value || '').trim() || guestPrivate_(r)) return;
        out.push({ section: s.section || '', sub: ss.subsection || '', label: String(r.label || ''), value: String(r.value), notes: String(r.notes || ''), star: !!r.star });
      });
    });
  });
  return out;
}

var GUEST_WIFI_RE_ = /wi-?fi|internet|network|router|ssid/i;
var GUEST_CALL_RE_ = /emergenc|contact|who to call|phone|vet|doctor|neighbo|plumber|electrician/i;
var GUEST_STAY_RE_ = /guest|stay|room|bed|parking|park|nearby|neighbo(u)?rhood|local/i;
var GUEST_HOW_RE_ = /house|home|trash|recycl|bin|rule|kitchen|appliance|tv|access|door|entry|key|alarm|heat|thermostat|ac\b|air|water|laundry|pet|plant|garden/i;
var GUEST_NOT_RE_ = /insur|financ|bank|tax|legal|account|invest|loan|mortgage|credit|medical|health|passport/i;

/**
 * Pure: the House part. → { wifi: [lines], how: [lines], call: [lines] }. Wi-Fi: lines about the
 * network; who to call: ⭐ emergency lines and contact sections; how things work: the practical
 * sections (the same ones the guests' guide picks). Money and paperwork sections never show.
 */
function guestHouse_(sections) {
  var wifi = [], how = [], call = [];
  guestLines_(sections).forEach(function(l) {
    var where = l.section + ' ' + l.sub;
    if (GUEST_NOT_RE_.test(where)) return;
    if (GUEST_WIFI_RE_.test(where) || GUEST_WIFI_RE_.test(l.label)) wifi.push(l);
    else if (l.star || GUEST_CALL_RE_.test(where)) call.push(l);
    else if (GUEST_STAY_RE_.test(where)) return;   // the Stay part's
    else if (GUEST_HOW_RE_.test(where) || GUEST_HOW_RE_.test(l.label)) how.push(l);
  });
  return { wifi: wifi, how: how, call: call };
}

/** Pure: the Stay part's lines: the cheat sheet's guest lines (room, parking, nearby). */
function guestStay_(sections) {
  return guestLines_(sections).filter(function(l) {
    var where = l.section + ' ' + l.sub;
    return !GUEST_NOT_RE_.test(where) && GUEST_STAY_RE_.test(where) && !GUEST_WIFI_RE_.test(where);
  });
}

/**
 * Pure: the Jobs part. chores: the Chores tab as objects ({ID, Chore, Cadence, Checked,
 * 'For Sitter', 'Checked By'}); extras: the guest's own jobs. → [{ id, text, when, done, by, mine }]
 */
function guestJobs_(chores, extras) {
  var out = [];
  (chores || []).forEach(function(c) {
    if (!c || !c.ID || !guestYes_(c[CH_SITTER_COL_])) return;
    out.push({ id: String(c.ID), text: String(c.Chore || ''), when: String(c.Cadence || ''), done: guestYes_(c.Checked), by: String(c['Checked By'] || ''), mine: false });
  });
  (extras || []).forEach(function(j) { out.push({ id: String(j.id), text: String(j.text), when: '', done: !!j.done, by: '', mine: true }); });
  return out;
}

function guestYes_(v) { return v === true || /^(true|yes|y)$/i.test(String(v == null ? '' : v).trim()); }

/**
 * Pure: which parts and pieces a guest's page shows. hidden: their hidden ids from Access · Guest
 * ("guest:jobs", "guest:house/wifi"…); sees: what they were set to see. Both have to allow it.
 */
function guestShows_(hidden, sees) {
  var hid = {};
  (hidden || []).forEach(function(id) { hid[String(id)] = true; });
  var on = function(id) { return !hid['guest:' + id]; };
  var house = sees.indexOf('house') !== -1 && on('house');
  return { house: house, wifi: house && on('house/wifi'), how: house && on('house/how'), call: house && on('house/call'),
           jobs: sees.indexOf('jobs') !== -1 && on('jobs'), stay: sees.indexOf('stay') !== -1 && on('stay') };
}

// ---- reads and the routes ----------------------------------------------------------------

/** The guest this request is for: the guest asking, or (owner only) the one named in as=. */
function guestFor_(e) {
  var who = _veraWho_, as = String(((e && e.parameter) || {}).as || '');
  var people = peopleRead_().people;
  if (who && who.owner && as) return { g: people.filter(function(p) { return p.name === as && !p.owner && p.view === 'guest'; })[0] || null, preview: true };
  if (who && who.view === 'guest') return { g: people.filter(function(p) { return p.name === who.name; })[0] || null, preview: false };
  return { g: null, preview: false };
}

function guestChores_() {
  try {
    var sh = getSpreadsheet().getSheetByName(TABS.CHORES);
    if (!sh || sh.getLastRow() < 2) return [];
    var rows = sh.getDataRange().getValues(), hdrs = rows[0];
    if (hdrs.indexOf(CH_SITTER_COL_) === -1) return [];
    return rows.slice(1).filter(function(r) { return r[0]; }).map(function(r) { var o = {}; hdrs.forEach(function(h, i) { o[h] = r[i]; }); return o; });
  } catch (x) { return []; }
}

/**
 * GET guest_home [as=<guest>] → the guest's page: { name, from, ends, ended, preview, shows,
 * house, jobs, stay }. Only the parts they may see are sent at all.
 */
function webGuestHome_(e) {
  var f = guestFor_(e), g = f.g;
  if (!g) return { ok: false, error: _veraWho_ && _veraWho_.owner ? 'No guest by that name' : 'Guests only' };
  var today = peopleToday_(), ended = peopleGuestEnded_(g, today);
  var out = { ok: true, name: g.name, from: g.guestFrom || '', ends: g.guestEnds || '', ended: ended, preview: f.preview, owner: peopleOwnerName_() };
  if (ended) return out;   // "This link has ended": nothing else
  var hidden = [];
  try { hidden = accessFor_(accessValues_(ACCESS_TABS_.guest), g.name, false, 'guest').hidden; } catch (x) {}
  var shows = guestShows_(hidden, peopleGuestSees_(g.guestSees));
  out.shows = shows;
  var sections = [];
  if (shows.house || shows.stay) { try { sections = getHouseholdInfoData_().sections || []; } catch (x) {} }
  if (shows.house) {
    var hs = guestHouse_(sections);
    out.house = { wifi: shows.wifi ? hs.wifi : [], how: shows.how ? hs.how : [], call: shows.call ? hs.call : [] };
  }
  if (shows.jobs) out.jobs = guestJobs_(guestChores_(), g.guestJobs);
  if (shows.stay) out.stay = guestStay_(sections);
  return out;
}

/**
 * GET guest_tick { id, done } (the guest): ticks a job. A chore must be one marked For sitter;
 * an extra job is the guest's own. A preview never ticks.
 */
function webGuestTick_(e) {
  var p = (e && e.parameter) || {}, who = _veraWho_;
  if (!who || who.view !== 'guest') return { ok: false, error: who && who.owner ? 'Previewing: nothing you tick here counts' : 'Guests only' };
  var done = String(p.done) === 'true' || String(p.done) === '1', id = String(p.id || '');
  if (!id) return { ok: false, error: 'id required' };
  return veraLocked_(function() {
    var d = peopleRead_(), g = d.people.filter(function(x) { return x.name === who.name; })[0];
    if (!g) return { ok: false, error: 'Guests only' };
    var hidden = [];
    try { hidden = accessFor_(accessValues_(ACCESS_TABS_.guest), g.name, false, 'guest').hidden; } catch (x) {}
    if (!guestShows_(hidden, peopleGuestSees_(g.guestSees)).jobs) return { ok: false, error: 'Jobs aren’t on your page' };
    var mine = (g.guestJobs || []).filter(function(j) { return j.id === id; })[0];
    if (mine) {
      mine.done = done; mine.doneAt = done ? new Date().toISOString() : '';
      peopleWrite_(d);
      return { ok: true, id: id, done: done };
    }
    var chore = guestChores_().filter(function(c) { return String(c.ID) === id; })[0];
    if (!chore || !guestYes_(chore[CH_SITTER_COL_])) return { ok: false, error: 'That isn’t one of your jobs' };
    var r = webToggleChore_({ parameter: { id: id, checked: done ? 'true' : 'false' } });
    return r && r.ok ? { ok: true, id: id, done: done, by: r.checkedBy || '' } : r;
  });
}
