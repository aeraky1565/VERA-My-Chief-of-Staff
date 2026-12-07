// ============================================================
// VERA — People.js  (issue #218)
// Who is using VERA: a sign-in code per person, and the tabs each one sees.
// ============================================================
//
// Sign-in. Each person gets their own sign-in code, typed once per device where the
// token used to go. VERA keeps only a fingerprint of each code (SHA-256) in one Script
// Property, VERA_USER_TOKENS, never the code itself, and shows a new code once.
// The old shared token (VERA_WEB_TOKEN) keeps working as the owner, so nothing breaks
// during the switch. "Sign out everywhere" deletes a person's fingerprints, so every
// device with one of their codes stops working at once.
//
// What each person sees. The Access tab in the VERA sheet lists every tab and subtab
// of both dashboards (VERA fills the rows when the owner opens a dashboard), with a
// checkbox column per person, and an "Opens on" row naming each person's first tab.
// A new person's column starts all ticked; a new tab is ticked for everyone. The
// dashboards hide what's unticked. This is what each person SEES, not security: the
// server doesn't refuse a hidden tab's data (that's #218 piece 4, later).
//
// whoami → { name, owner, view: full | lite | guest, canSwitch, opensOn, hidden: [ids] }. Ids are
// "<full|lite>:<tab>" for a main tab and "<full|lite>:<menu>/<subtab>" for a subtab.
// The owner always keeps System and System › People & access, so it can't lock itself out.
//
// Versions (#261, #262). Each person has one version: Full, Lite or Guest. The sheet has one
// Access tab per version (Access · Full, Access · Lite, Access · Guest), each listing only that
// version's pages (ids without the "full:" prefix: the tab says which), with a column for each
// person on that version; the owner is in all three, since only the owner can switch. The old
// single Access tab is split once, keeping every tick, and renamed "Access (old)". Changing
// someone's version adds their column to the new tab (all ticked); the old column is kept.
//
// Guests: a sign-in code that stops working after an end date, for a sitter or a visitor. The
// code is kept (a guest's code is low-stakes and ends by itself) so "Text the link" works any
// time. A guest sees only the guest page (GuestPage.js), and the server refuses them every other
// route. Their parts (House, Jobs, Stay) are ticked in Access · Guest. An ended guest stays in the
// list (Renew) for 30 days, then goes, with their column.
//
// Two layers: pure (peopleWho_, peopleCodeFrom_, accessSyncPlan_, accessFor_,
// accessCounts_) and the reads and writes around them.
// ============================================================

var PEOPLE_PROP_ = 'VERA_USER_TOKENS';
var ACCESS_TAB_ = 'Access';
var ACCESS_OPENS_ID_ = 'opens_on';
var PEOPLE_CODE_ALPHABET_ = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // no 0/O, 1/I/L
var PEOPLE_OWNER_KEEPS_ = ['full:system', 'full:system/people'];
var ACCESS_TABS_ = { full: 'Access · Full', lite: 'Access · Lite', guest: 'Access · Guest' };
var ACCESS_OLD_TAB_ = 'Access (old)';
var PEOPLE_VIEWS_ = ['full', 'lite', 'guest'];
var GUEST_PARTS_ = ['house', 'jobs', 'stay'];
var GUEST_KEEP_DAYS_ = 30;   // an ended guest stays (Renew) this long, then goes
// The guest page's parts, as rows in Access · Guest.
var GUEST_CATALOG_ = [
  { id: 'house', area: 'House', tab: '(the page)' }, { id: 'house/wifi', area: 'House', tab: 'Wi-Fi' },
  { id: 'house/how', area: 'House', tab: 'How things work' }, { id: 'house/call', area: 'House', tab: 'Who to call' },
  { id: 'jobs', area: 'Jobs', tab: '(the page)' }, { id: 'stay', area: 'Stay', tab: '(the page)' }];
var _veraWho_ = null;   // the person making this request (set by isAuthorized_)

// ---- pure ----------------------------------------------------------------------

/** Pure: a typed code as it's fingerprinted: upper case, no spaces. */
function peopleNormalize_(code) { return String(code == null ? '' : code).toUpperCase().replace(/\s+/g, ''); }

/** Pure: 16 random bytes (0–255) → "XXXX-XXXX-XXXX-XXXX" from the unambiguous alphabet. */
function peopleCodeFrom_(bytes) {
  var a = PEOPLE_CODE_ALPHABET_, out = '';
  for (var i = 0; i < 16; i++) { out += a.charAt(((bytes[i] % 256) + 256) % 256 % a.length); if (i % 4 === 3 && i < 15) out += '-'; }
  return out;
}

/**
 * Pure: who is this token? webToken: the owner's shared token; people: the record's
 * list; hashOf(code) → fingerprint; today: "yyyy-MM-dd" (a guest's code ends after their
 * end date). → { name, owner, view } (a guest: + ended), or null.
 */
function peopleWho_(token, webToken, people, hashOf, ownerName, today) {
  var t = String(token == null ? '' : token).trim();
  if (!t) return null;
  people = people || [];
  var owner = people.filter(function(p) { return p.owner; })[0];
  if (webToken && t === webToken) return { name: owner ? owner.name : (ownerName || 'Owner'), owner: true, view: owner ? peopleView_(owner) : 'full' };
  var h = hashOf(peopleNormalize_(t));
  for (var i = 0; i < people.length; i++) {
    if ((people[i].hashes || []).indexOf(h) === -1) continue;
    var p = people[i];
    if (!p.owner && p.view === 'guest') return { name: p.name, owner: false, view: 'guest', ended: peopleGuestEnded_(p, today) };
    return { name: p.name, owner: !!p.owner, view: peopleView_(p) };
  }
  return null;
}

/** Pure: a person's version. The owner is never a guest; anything unknown is full. */
function peopleView_(p) {
  var v = p && p.view;
  if (v === 'lite') return 'lite';
  if (v === 'guest' && !p.owner) return 'guest';
  return 'full';
}

/** Pure: has a guest's code ended? It works through their end date; no end date never ends. */
function peopleGuestEnded_(p, today) {
  var end = String((p && p.guestEnds) || '').slice(0, 10);
  return !!(end && today && String(today).slice(0, 10) > end);
}

/** Pure: an ended guest kept longer than GUEST_KEEP_DAYS_ goes from the list. */
function peopleGuestGone_(p, today) {
  if (!p || p.owner || p.view !== 'guest' || !p.guestEnds || !today) return false;
  var end = new Date(String(p.guestEnds).slice(0, 10) + 'T00:00:00Z').getTime(), now = new Date(String(today).slice(0, 10) + 'T00:00:00Z').getTime();
  return !isNaN(end) && (now - end) / 86400000 > GUEST_KEEP_DAYS_;
}

/** Pure: what a guest sees, cleaned: some of house, jobs, stay (none picked: house). */
function peopleGuestSees_(list) {
  var out = GUEST_PARTS_.filter(function(x) { return (list || []).indexOf(x) !== -1; });
  return out.length ? out : ['house'];
}

/** Pure: a guest's name: a label like "Sitter – Dec trip" (digits and dashes allowed). */
function peopleGuestNameProblem_(name, people) {
  var n = String(name == null ? '' : name).trim();
  if (!n) return 'Give them a name';
  if (n.length > 30) return 'Keep the name under 30 characters';
  if (!/^[A-Za-z0-9][A-Za-z0-9 .'&\u2013-]*$/.test(n)) return 'Use letters, numbers, spaces or dashes';
  if ((people || []).some(function(p) { return p.name.toLowerCase() === n.toLowerCase(); })) return n + ' is already listed';
  return '';
}

/** Pure: a "yyyy-MM-dd" date, or '' when it isn't one. */
function peopleYmd_(v) { var s = String(v == null ? '' : v).trim().slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : ''; }

/** Pure: a guest's extra jobs, typed by the owner: short, numbered, at most 20. */
function peopleGuestJobs_(list, prev) {
  var had = {};
  (prev || []).forEach(function(j) { had[String(j.text).toLowerCase()] = j; });
  return (list || []).map(function(x) { return String((x && x.text != null) ? x.text : x == null ? '' : x).trim().slice(0, 120); })
    .filter(function(t) { return t; }).slice(0, 20)
    .map(function(t, i) { var o = had[t.toLowerCase()]; return { id: 'gj' + (i + 1), text: t, done: o ? !!o.done : false, doneAt: o ? o.doneAt || '' : '' }; });
}

/** Pure: is this a name VERA can use as a column? → '' when fine, else why not. */
function peopleNameProblem_(name, people) {
  var n = String(name == null ? '' : name).trim();
  if (!n) return 'Give them a name';
  if (n.length > 30) return 'Keep the name under 30 characters';
  if (!/^[A-Za-z][A-Za-z .'-]*$/.test(n)) return 'Use letters, spaces, apostrophes or hyphens';
  if ((people || []).some(function(p) { return p.name.toLowerCase() === n.toLowerCase(); })) return n + ' is already listed';
  return '';
}

/**
 * Pure: the Access grid after a sync. values: the tab as it is (row 1 = Area, Tab, Id,
 * then one column per person; row 2 = the Opens on row), or [] for a new tab;
 * catalog: [{ id, area, tab, was? }] in the dashboard's order; names: everyone, owner first.
 * Rows follow the catalog's order, so each section's rows sit together; every tick is kept
 * (rows are matched by Id). A row whose page moved (was: its old Id) keeps the old row's ticks.
 * Area and Tab follow the catalog. A missing row is added ticked for everyone; rows the
 * catalog no longer has stay at the end as they are; a missing person gets a column ticked
 * everywhere. An empty catalog changes no rows.
 * → { values, addedRows, addedCols, moved, changed }
 */
function accessSyncPlan_(values, catalog, names) {
  var base = accessSyncAppend_(values, [], names), v = base.values;
  if (!catalog || !catalog.length) { base.moved = 0; base.changed = !(values && values.length) || base.addedCols.length > 0; return base; }
  var cols = v[0].length, byId = {}, inCat = {}, used = {}, taken = {}, addedRows = 0, moved = 0;
  v.forEach(function(r, i) { var id = String(r[2]); if (i > 1 && id && !(id in byId)) byId[id] = i; });
  catalog.forEach(function(c) { if (c && c.id) inCat[c.id] = true; });
  var out = [v[0], v[1]];
  catalog.forEach(function(c) {
    if (!c || !c.id || used[c.id]) return;
    used[c.id] = true;
    var at = c.id in byId ? byId[c.id] : -1;
    // A moved page takes its old row (and ticks), unless the old Id is still a page of its own.
    if (at === -1 && c.was && (c.was in byId) && !used[c.was] && !inCat[c.was]) { at = byId[c.was]; used[c.was] = true; moved++; }
    if (at !== -1) { taken[at] = true; var r = v[at].slice(); r[0] = c.area || r[0]; r[1] = c.tab || r[1]; r[2] = c.id; out.push(r); return; }
    var row = [c.area || '', c.tab || '', c.id];
    for (var k = 3; k < cols; k++) row.push(true);
    out.push(row);
    addedRows++;
  });
  // Rows the dashboards no longer have (or typed by hand) stay, at the end, as they are.
  v.forEach(function(r, i) { if (i > 1 && !taken[i]) out.push(r); });
  var changed = JSON.stringify(out) !== JSON.stringify(values || []);
  return { values: out, addedRows: addedRows, addedCols: base.addedCols, moved: moved, changed: changed };
}

/** Pure: rows kept where they are, new ones added at the bottom (the sync's first step). */
function accessSyncAppend_(values, catalog, names) {
  var v = (values && values.length) ? values.map(function(r) { return r.slice(); }) : [['Area', 'Tab', 'Id'], ['Opens on', '(their first tab)', ACCESS_OPENS_ID_]];
  if (!v[1] || String(v[1][2]) !== ACCESS_OPENS_ID_) v.splice(1, 0, ['Opens on', '(their first tab)', ACCESS_OPENS_ID_]);
  var width = v[0].length;
  v.forEach(function(r) { while (r.length < width) r.push(''); });
  var addedCols = [];
  (names || []).forEach(function(n) {
    var have = v[0].slice(3).some(function(h) { return String(h).toLowerCase() === n.toLowerCase(); });
    if (have) return;
    addedCols.push(n);
    v.forEach(function(r, i) { r.push(i === 0 ? n : i === 1 ? '' : true); });
  });
  var ids = {};
  v.forEach(function(r, i) { if (i > 1) ids[String(r[2])] = true; });
  var addedRows = 0, cols = v[0].length;
  (catalog || []).forEach(function(c) {
    if (!c || !c.id || ids[c.id]) return;
    ids[c.id] = true;
    var row = [c.area || '', c.tab || '', c.id];
    for (var k = 3; k < cols; k++) row.push(true);
    v.push(row);
    addedRows++;
  });
  return { values: v, addedRows: addedRows, addedCols: addedCols };
}

/** Pure: a cell counts as unticked only when it's FALSE (a blank or a new row is ticked). */
function accessTicked_(cell) { return !(cell === false || String(cell).trim().toUpperCase() === 'FALSE'); }

/**
 * Pure: what one person sees, from an Access grid. → { hidden: [ids], opensOn }.
 * No column for them: nothing hidden. The owner always keeps System and People & access.
 * prefix: the version of a per-version tab ("full", "lite", "guest"); its ids have none, so
 * they come back as "<prefix>:<id>", the way the dashboards name them.
 */
function accessFor_(values, name, owner, prefix) {
  if (!values || !values.length) return { hidden: [], opensOn: '' };
  var col = -1;
  values[0].forEach(function(h, i) { if (i >= 3 && String(h).trim().toLowerCase() === String(name || '').toLowerCase()) col = i; });
  if (col === -1) return { hidden: [], opensOn: '' };
  var hidden = [], opensOn = '';
  values.forEach(function(r, i) {
    if (i === 0) return;
    var id = String(r[2] || '').trim();
    if (id === ACCESS_OPENS_ID_) { opensOn = String(r[col] == null ? '' : r[col]).trim(); return; }
    if (id && prefix && id.indexOf(':') === -1) id = prefix + ':' + id;
    if (id && !accessTicked_(r[col]) && !(owner && PEOPLE_OWNER_KEEPS_.indexOf(id) !== -1)) hidden.push(id);
  });
  return { hidden: hidden, opensOn: opensOn };
}

/** Pure: how many tab rows a person sees, of how many. */
function accessCounts_(values, name) {
  var a = accessFor_(values, name, false), total = 0;
  (values || []).forEach(function(r, i) { if (i > 0 && String(r[2] || '') && String(r[2]) !== ACCESS_OPENS_ID_) total++; });
  return { visible: total - a.hidden.length, total: total };
}

/**
 * Pure: the old single Access tab split into one per version (#261). Rows go by their
 * "full:" / "lite:" prefix, which is dropped; the Opens on row goes to both. Columns: the owner
 * in both, everyone else in their own version's tab; a column naming nobody (typed by hand)
 * stays in both. Every tick is kept. → { full: values, lite: values }
 */
function accessSplitPlan_(values, people) {
  var out = { full: [], lite: [] };
  if (!values || !values.length) return out;
  var head = values[0], who = {};
  (people || []).forEach(function(p) { who[String(p.name).toLowerCase()] = p.owner ? 'both' : peopleView_(p); });
  ['full', 'lite'].forEach(function(v) {
    var cols = [0, 1, 2];
    head.forEach(function(h, i) { if (i < 3) return; var w = who[String(h).trim().toLowerCase()]; if (!w || w === 'both' || w === v) cols.push(i); });
    var grid = [cols.map(function(i) { return head[i]; })];
    values.forEach(function(r, i) {
      if (i === 0) return;
      var id = String(r[2] || '').trim();
      if (id === ACCESS_OPENS_ID_) { grid.splice(1, 0, cols.map(function(c) { return r[c] == null ? '' : r[c]; })); return; }
      if (id.indexOf(v + ':') !== 0) return;
      grid.push(cols.map(function(c) { return c === 2 ? id.slice(v.length + 1) : r[c] == null ? '' : r[c]; }));
    });
    if (!grid[1] || String(grid[1][2]) !== ACCESS_OPENS_ID_) grid.splice(1, 0, cols.map(function(c, k) { return k === 0 ? 'Opens on' : k === 1 ? '(their first tab)' : k === 2 ? ACCESS_OPENS_ID_ : ''; }));
    out[v] = grid;
  });
  return out;
}

/** Pure: the dashboard's catalog for one version, ids without their prefix. */
function accessCatalogFor_(cat, version) {
  return (cat || []).filter(function(c) { return String(c.id).indexOf(version + ':') === 0; })
    .map(function(c) { var o = { id: String(c.id).slice(version.length + 1), area: c.area, tab: c.tab }; if (c.was) o.was = c.was; return o; });
}

/** Pure: who has a column in a version's tab: the owner first, then everyone on that version. */
function accessNamesFor_(people, version) {
  return (people || []).filter(function(p) { return p.owner || peopleView_(p) === version; })
    .sort(function(a, b) { return (b.owner ? 1 : 0) - (a.owner ? 1 : 0); }).map(function(p) { return p.name; });
}

/** Pure: a guest's new column follows what they were set to see (a new column comes all ticked). */
function accessGuestTicks_(values, name, sees) {
  var col = -1;
  (values[0] || []).forEach(function(h, i) { if (i >= 3 && String(h).toLowerCase() === String(name).toLowerCase()) col = i; });
  if (col === -1) return values;
  values.forEach(function(r, i) {
    if (i < 2) return;
    var part = String(r[2] || '').split('/')[0];
    if (GUEST_PARTS_.indexOf(part) !== -1) r[col] = sees.indexOf(part) !== -1;
  });
  return values;
}

/** Pure: an Access grid without the named columns (guests gone for good). */
function accessDropCols_(values, names) {
  var drop = {};
  (names || []).forEach(function(n) { drop[String(n).toLowerCase()] = true; });
  var keep = (values[0] || []).map(function(h, i) { return i < 3 || !drop[String(h).trim().toLowerCase()]; });
  return values.map(function(r) { return r.filter(function(x, i) { return keep[i]; }); });
}

// ---- the record (Script Property: fingerprints only) ------------------------------

function peopleHash_(code) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, peopleNormalize_(code), Utilities.Charset.UTF_8);
  return bytes.map(function(b) { var x = (b < 0 ? b + 256 : b).toString(16); return x.length === 1 ? '0' + x : x; }).join('');
}

function peopleRead_() {
  try {
    var d = JSON.parse(PropertiesService.getScriptProperties().getProperty(PEOPLE_PROP_) || '{}');
    return d && Array.isArray(d.people) ? d : { people: [] };
  } catch (e) { return { people: [] }; }
}
function peopleWrite_(d) { PropertiesService.getScriptProperties().setProperty(PEOPLE_PROP_, JSON.stringify({ people: d.people })); }

function peopleOwnerName_() { try { return String(getConfigValues()['owner_name'] || '').trim() || 'Owner'; } catch (e) { return 'Owner'; } }

/** The record, with the owner's entry made on first use. */
function peopleWithOwner_() {
  var d = peopleRead_();
  if (!d.people.some(function(p) { return p.owner; })) {
    d.people.unshift({ name: peopleOwnerName_(), owner: true, view: 'full', hashes: [], created: new Date().toISOString() });
    peopleWrite_(d);
  }
  return d;
}

function peopleNewCode_() {
  var seed = Utilities.getUuid() + Utilities.getUuid() + new Date().getTime() + Math.random();
  return peopleCodeFrom_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, seed, Utilities.Charset.UTF_8));
}

/** Today in the script's time zone, "yyyy-MM-dd". */
function peopleToday_() {
  try { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); } catch (e) { return new Date().toISOString().slice(0, 10); }
}

/** Who is this request? Sets _veraWho_. → the person, or null. */
function veraIdentify_(token) {
  var who = null;
  try { who = peopleWho_(token, getWebToken_(), peopleRead_().people, peopleHash_, peopleOwnerName_(), peopleToday_()); } catch (e) { who = null; }
  _veraWho_ = who;
  return who;
}

function peopleOwnerOnly_() { return _veraWho_ && _veraWho_.owner ? null : { ok: false, error: 'Only the owner can do that' }; }

// ---- the Access tabs (VERA's own sheet) -----------------------------------------------

function accessSheet_(create, name) {
  var ss = getSpreadsheet(), tab = name || ACCESS_TAB_, sh = ss.getSheetByName(tab);
  if (!sh && create) sh = ss.insertSheet(tab);
  return sh;
}
function accessValues_(name) {
  var sh = accessSheet_(false, name);
  if (!sh || sh.getLastRow() < 1) return [];
  return sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues();
}

/**
 * Every Access grid there is: { full, lite, guest } from the per-version tabs, or, before the
 * split, { legacy } from the single Access tab (its ids carry their prefix).
 */
function accessAll_() {
  var out = { full: accessValues_(ACCESS_TABS_.full), lite: accessValues_(ACCESS_TABS_.lite), guest: accessValues_(ACCESS_TABS_.guest), legacy: [] };
  if (!out.full.length && !out.lite.length) out.legacy = accessValues_(ACCESS_TAB_);
  return out;
}

/** Writes a synced grid: values, checkboxes on the person cells, the header frozen. */
function accessWrite_(plan, name) {
  var sh = accessSheet_(true, name), v = plan.values;
  if (sh.getLastRow() > v.length || sh.getLastColumn() > v[0].length) { try { sh.clearContents(); } catch (e) {} }
  sh.getRange(1, 1, v.length, v[0].length).setValues(v);
  if (v.length > 2 && v[0].length > 3) {
    try { sh.getRange(3, 4, v.length - 2, v[0].length - 3).insertCheckboxes(); } catch (e) {}
  }
  try { sh.setFrozenRows(2); sh.setFrozenColumns(2); sh.getRange(1, 1, 1, v[0].length).setFontWeight('bold'); } catch (e) {}
}

function accessNames_(d) {
  return d.people.slice().sort(function(a, b) { return (b.owner ? 1 : 0) - (a.owner ? 1 : 0); }).map(function(p) { return p.name; });
}

/** The one-time split of the old Access tab (#261): writes the per-version tabs, renames the old one. */
function accessSplitOnce_(people) {
  if (accessSheet_(false, ACCESS_TABS_.full) || accessSheet_(false, ACCESS_TABS_.lite)) return false;
  var old = accessSheet_(false, ACCESS_TAB_);
  if (!old) return false;
  var split = accessSplitPlan_(accessValues_(ACCESS_TAB_), people);
  ['full', 'lite'].forEach(function(v) { if (split[v].length) accessWrite_({ values: split[v] }, ACCESS_TABS_[v]); });
  try { old.setName(ACCESS_OLD_TAB_); } catch (e) {}
  try { veraLog_('accessSync', 'System', 'Info', 'Access tab split into Access · Full and Access · Lite; the old one is now "' + ACCESS_OLD_TAB_ + '".', 0); } catch (e) {}
  return true;
}

/** Brings one version's tab up to date. A guest's new column follows what they were set to see. */
function accessSyncTab_(version, cat, people) {
  var name = ACCESS_TABS_[version], had = accessSheet_(false, name);
  var plan = accessSyncPlan_(accessValues_(name), cat, accessNamesFor_(people, version));
  var changed = plan.addedRows || plan.addedCols.length || plan.changed || !had;
  if (version === 'guest') {
    plan.addedCols.forEach(function(n) {
      var g = people.filter(function(p) { return p.name === n; })[0];
      if (g) accessGuestTicks_(plan.values, n, peopleGuestSees_(g.guestSees));
    });
  }
  if (changed) accessWrite_(plan, name);
  return plan;
}

// ---- endpoints ----------------------------------------------------------------------

/**
 * GET whoami [dash] → the person, their version, whether they can switch, the first page and the
 * hidden pages. dash (full | lite): the dashboard asking, for its first page. Records "last seen" (hourly).
 */
function webWhoami_(e) {
  var who = _veraWho_;
  if (!who) return { ok: false, error: 'Unauthorized' };
  var dash = String(((e && e.parameter) || {}).dash || '');
  if (dash !== 'full' && dash !== 'lite') dash = who.view === 'guest' ? 'guest' : who.view;
  var hidden = [], opensOn = '', split = null;
  try {
    var all = accessAll_();
    split = !all.legacy.length && (all.full.length > 0 || all.lite.length > 0);
    if (all.legacy.length) { var l = accessFor_(all.legacy, who.name, who.owner); hidden = l.hidden; opensOn = l.opensOn; }
    else {
      ['full', 'lite', 'guest'].forEach(function(v) {
        var a = accessFor_(all[v], who.name, who.owner, v);
        hidden = hidden.concat(a.hidden);
        if (v === dash) opensOn = a.opensOn;
      });
    }
  } catch (x) {}
  if (!who.owner) hidden = hidden.concat(PEOPLE_OWNER_KEEPS_.slice(1));   // People & access is the owner's
  try {
    var d = peopleRead_(), p = d.people.filter(function(x) { return x.name === who.name; })[0];
    if (p && (!p.lastSeen || Date.now() - new Date(p.lastSeen).getTime() > 3600000)) { p.lastSeen = new Date().toISOString(); peopleWrite_(d); }
  } catch (x) {}
  var out = { ok: true, name: who.name, owner: who.owner, view: who.view, canSwitch: !!who.owner, opensOn: opensOn, hidden: hidden };
  if (dash === 'lite') { try { out.layout = liteLayoutRead_(who.name); } catch (x) { out.layout = null; } }   // LiteLayout.js
  if (who.owner && split !== null) out.accessSplit = split;   // false: the old Access tab isn't split yet, so the dashboard syncs now
  return out;
}

/** Pure: one person as the People panel shows them. v: the grid of their version's tab (legacy: the old tab). */
function peopleRow_(p, v, today) {
  var view = peopleView_(p), c = accessCounts_(v, p.name);
  var out = { name: p.name, owner: !!p.owner, view: view, codes: (p.hashes || []).length, lastSeen: p.lastSeen || '', visible: c.visible, total: c.total };
  if (view === 'guest') {
    out.from = p.guestFrom || ''; out.ends = p.guestEnds || ''; out.ended = peopleGuestEnded_(p, today);
    out.sees = peopleGuestSees_(p.guestSees); out.jobs = (p.guestJobs || []).map(function(j) { return j.text; });
    out.code = p.guestCode || '';   // for "Text the link"; a guest's code is kept (it ends by itself)
  }
  return out;
}

/** GET people_list (owner) → everyone, with their version, codes, last seen and page count; guests with their dates. */
function webPeopleList_() {
  var no = peopleOwnerOnly_(); if (no) return no;
  var d = peopleWithOwner_(), all = { full: [], lite: [], guest: [], legacy: [] }, today = peopleToday_();
  try { all = accessAll_(); } catch (e) {}
  var gridFor = function(p) { return all.legacy.length ? all.legacy : all[peopleView_(p)] || []; };
  var rows = 0;
  ['legacy', 'full', 'lite'].forEach(function(k) { rows += accessCounts_(all[k], '').total; });
  return { ok: true, people: d.people.map(function(p) { return peopleRow_(p, gridFor(p), today); }),
           access: { rows: rows, listSaved: accessCatalogRead_().length > 0, split: !all.legacy.length && (all.full.length > 0 || all.lite.length > 0) } };
}

/** POST people_add { name, view } (owner) → their first sign-in code, shown once. */
function webPeopleAdd_(body) {
  var no = peopleOwnerOnly_(); if (no) return no;
  return veraLocked_(function() {
    var d = peopleWithOwner_(), name = String((body || {}).name || '').trim();
    var why = peopleNameProblem_(name, d.people);
    if (why) return { ok: false, error: why };
    var code = peopleNewCode_();
    var view = body.view === 'full' ? 'full' : 'lite';
    d.people.push({ name: name, owner: false, view: view, hashes: [peopleHash_(code)], created: new Date().toISOString() });
    peopleWrite_(d);
    try { accessAddColumn_(d, view); } catch (e) {}
    return { ok: true, name: name, code: code };
  });
}

/** A new person's column, in their version's tab (before the split: the old tab). */
function accessAddColumn_(d, view) {
  if (!accessSheet_(false, ACCESS_TABS_.full) && !accessSheet_(false, ACCESS_TABS_.lite) && accessSheet_(false, ACCESS_TAB_)) {
    accessWrite_(accessSyncPlan_(accessValues_(ACCESS_TAB_), [], accessNames_(d)), ACCESS_TAB_);
    return;
  }
  if (view === 'guest') { accessSyncTab_('guest', GUEST_CATALOG_, d.people); return; }
  if (!accessSheet_(false, ACCESS_TABS_[view]) && !accessSheet_(false, ACCESS_TAB_)) {   // nothing yet: the old tab, as before
    accessWrite_(accessSyncPlan_([], [], accessNames_(d)), ACCESS_TAB_);
    return;
  }
  accessWrite_(accessSyncPlan_(accessValues_(ACCESS_TABS_[view]), [], accessNamesFor_(d.people, view)), ACCESS_TABS_[view]);
}

/**
 * POST people_add_guest { name, from, ends, sees: [house|jobs|stay], jobs: [text] } (owner) →
 * the guest and their code (kept, for the link). The code works through the end date.
 */
function webPeopleAddGuest_(body) {
  var no = peopleOwnerOnly_(); if (no) return no;
  body = body || {};
  return veraLocked_(function() {
    var d = peopleWithOwner_(), name = String(body.name || '').trim(), today = peopleToday_();
    var why = peopleGuestNameProblem_(name, d.people);
    if (why) return { ok: false, error: why };
    var ends = peopleYmd_(body.ends), from = peopleYmd_(body.from);
    if (!ends) return { ok: false, error: 'Pick the day their code stops working' };
    if (ends < today) return { ok: false, error: 'The end date has already passed' };
    if (from && from > ends) return { ok: false, error: 'The stay starts after it ends' };
    var code = peopleNewCode_();
    var g = { name: name, owner: false, view: 'guest', hashes: [peopleHash_(code)], guestCode: code, guestFrom: from, guestEnds: ends,
              guestSees: peopleGuestSees_(body.sees), guestJobs: peopleGuestJobs_(body.jobs, []), created: new Date().toISOString() };
    d.people.push(g);
    peopleWrite_(d);
    try { accessSyncTab_('guest', GUEST_CATALOG_, d.people); } catch (e) {}
    return { ok: true, name: name, code: code, guest: peopleRow_(g, [], today) };
  });
}

/**
 * POST people_guest_update { name, from?, ends?, sees?, jobs? } (owner): a guest's dates, parts or
 * extra jobs. A new end date renews an ended guest. Their code is unchanged.
 */
function webPeopleGuestUpdate_(body) {
  var no = peopleOwnerOnly_(); if (no) return no;
  body = body || {};
  return veraLocked_(function() {
    var d = peopleWithOwner_(), today = peopleToday_();
    var g = d.people.filter(function(x) { return x.name === String(body.name || '') && !x.owner && x.view === 'guest'; })[0];
    if (!g) return { ok: false, error: 'No guest by that name' };
    if (body.ends != null) {
      var ends = peopleYmd_(body.ends);
      if (!ends) return { ok: false, error: 'Pick the day their code stops working' };
      if (ends < today) return { ok: false, error: 'The end date has already passed' };
      g.guestEnds = ends;
    }
    if (body.from != null) g.guestFrom = peopleYmd_(body.from);
    if (g.guestFrom && g.guestEnds && g.guestFrom > g.guestEnds) return { ok: false, error: 'The stay starts after it ends' };
    if (body.sees != null) g.guestSees = peopleGuestSees_(body.sees);
    if (body.jobs != null) g.guestJobs = peopleGuestJobs_(body.jobs, g.guestJobs);
    peopleWrite_(d);
    if (body.sees != null) {
      try {
        var plan = accessSyncTab_('guest', GUEST_CATALOG_, d.people);
        accessWrite_({ values: accessGuestTicks_(plan.values, g.name, g.guestSees) }, ACCESS_TABS_.guest);
      } catch (e) {}
    }
    return { ok: true, guest: peopleRow_(g, [], today) };
  });
}

/** POST people_end { name } (owner): a guest's code stops now (it ended yesterday). Renew brings it back. */
function webPeopleEnd_(body) {
  var no = peopleOwnerOnly_(); if (no) return no;
  return veraLocked_(function() {
    var d = peopleWithOwner_(), today = peopleToday_();
    var g = d.people.filter(function(x) { return x.name === String((body || {}).name || '') && !x.owner && x.view === 'guest'; })[0];
    if (!g) return { ok: false, error: 'No guest by that name' };
    var y = new Date(today + 'T12:00:00Z'); y.setUTCDate(y.getUTCDate() - 1);
    g.guestEnds = y.toISOString().slice(0, 10);
    peopleWrite_(d);
    return { ok: true, guest: peopleRow_(g, [], today) };
  });
}

/** POST people_code { name } (owner) → a new code for them; their old ones keep working. */
function webPeopleNewCode_(body) {
  var no = peopleOwnerOnly_(); if (no) return no;
  return veraLocked_(function() {
    var d = peopleWithOwner_(), p = d.people.filter(function(x) { return x.name === String((body || {}).name || ''); })[0];
    if (!p) return { ok: false, error: 'No one by that name' };
    var code = peopleNewCode_();
    p.hashes = (p.hashes || []).concat([peopleHash_(code)]);
    if (p.view === 'guest' && !p.owner) p.guestCode = code;   // the link carries the newest
    peopleWrite_(d);
    return { ok: true, name: p.name, code: code };
  });
}

/** POST people_signout { name } (owner) → every code of theirs stops working. */
function webPeopleSignOut_(body) {
  var no = peopleOwnerOnly_(); if (no) return no;
  return veraLocked_(function() {
    var d = peopleWithOwner_(), p = d.people.filter(function(x) { return x.name === String((body || {}).name || ''); })[0];
    if (!p) return { ok: false, error: 'No one by that name' };
    var n = (p.hashes || []).length;
    p.hashes = [];
    if (p.guestCode) p.guestCode = '';
    peopleWrite_(d);
    return { ok: true, name: p.name, signedOut: n };
  });
}

/**
 * POST people_view { name, view } (owner) → which dashboard they open, Full or Lite. Their column
 * is added to that version's Access tab (all ticked); the old one is kept in case they move back.
 * The owner's own version can't change (the owner switches instead); guests are added as guests.
 */
function webPeopleSetView_(body) {
  var no = peopleOwnerOnly_(); if (no) return no;
  var view = (body || {}).view;
  if (view !== 'full' && view !== 'lite') return { ok: false, error: 'view must be full or lite' };
  return veraLocked_(function() {
    var d = peopleWithOwner_(), p = d.people.filter(function(x) { return x.name === String((body || {}).name || ''); })[0];
    if (!p) return { ok: false, error: 'No one by that name' };
    if (p.view === 'guest' && !p.owner) return { ok: false, error: 'A guest stays a guest; add them as a person instead' };
    p.view = view;
    peopleWrite_(d);
    if (!p.owner && (accessSheet_(false, ACCESS_TABS_.full) || accessSheet_(false, ACCESS_TABS_.lite))) { try { accessAddColumn_(d, view); } catch (e) {} }
    return { ok: true, name: p.name, view: view };
  });
}

/**
 * Pure: what renaming does to the Access tab's header row (row 1: Area, Tab, Id, then one
 * column per person). → { col: the 1-based column to relabel, or 0 when nothing to change;
 * error: why it can't }. A column already named the new name (one typed by hand) is adopted
 * when the old one is missing; with both there, it refuses rather than make two columns.
 */
function accessRenamePlan_(header, from, to) {
  var at = function(n) { var c = 0; (header || []).forEach(function(h, i) { if (i >= 3 && !c && String(h).trim().toLowerCase() === String(n).toLowerCase()) c = i + 1; }); return c; };
  var a = at(from), b = String(from).toLowerCase() === String(to).toLowerCase() ? 0 : at(to);
  if (a && b) return { col: 0, error: 'The Access tab already has a column named ' + to + '. Delete that column first, then rename again.' };
  return { col: a, error: '' };
}

/**
 * POST people_rename { name, to } (owner): renames a person everywhere VERA keeps their name,
 * together: their entry in the list, their column in every Access tab (so what they see and
 * Opens on stay theirs). Codes and view are untouched. → { ok, name, was }
 */
function webPeopleRename_(body) {
  var no = peopleOwnerOnly_(); if (no) return no;
  return veraLocked_(function() {
    var d = peopleWithOwner_(), from = String((body || {}).name || ''), to = String((body || {}).to || '').trim();
    var p = d.people.filter(function(x) { return x.name === from; })[0];
    if (!p) return { ok: false, error: 'No one by that name' };
    if (to === p.name) return { ok: true, name: p.name, was: p.name };
    var others = d.people.filter(function(x) { return x !== p; });
    var why = (p.view === 'guest' && !p.owner) ? peopleGuestNameProblem_(to, others) : peopleNameProblem_(to, others);
    if (why) return { ok: false, error: why };
    var todo = [];
    var tabs = [ACCESS_TAB_, ACCESS_TABS_.full, ACCESS_TABS_.lite, ACCESS_TABS_.guest];
    for (var i = 0; i < tabs.length; i++) {
      var sh = null, plan = { col: 0, error: '' };
      try { sh = accessSheet_(false, tabs[i]); if (sh && sh.getLastColumn() > 3) plan = accessRenamePlan_(sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0], from, to); } catch (e) { sh = null; }
      if (plan.error) return { ok: false, error: plan.error.replace('The Access tab', tabs[i] === ACCESS_TAB_ ? 'The Access tab' : 'The ' + tabs[i] + ' tab') };
      if (sh && plan.col) todo.push([sh, plan.col]);
    }
    p.name = to;
    peopleWrite_(d);
    todo.forEach(function(t) { t[0].getRange(1, t[1], 1, 1).setValues([[to]]); });
    if (_veraWho_ && _veraWho_.name === from) _veraWho_.name = to;
    return { ok: true, name: to, was: from };
  });
}

// The dashboard's list of tabs, kept in the hidden VERA State tab so the nightly run
// can fill the Access tab without anyone opening the dashboard.
var ACCESS_CATALOG_KEY_ = 'ACCESS_CATALOG';

/** Pure: only well-formed catalog entries, at most 400. */
function accessCleanCatalog_(list) {
  return (list || []).filter(function(c) { return c && /^(full|lite):[a-z_]+(\/[a-z_]+)?$/.test(String(c.id || '')); })
    .slice(0, 400).map(function(c) {
      var o = { id: String(c.id), area: String(c.area || '').slice(0, 60), tab: String(c.tab || '').slice(0, 80) };
      if (/^[a-z_]+(\/[a-z_]+)?$/.test(String(c.was || ''))) o.was = String(c.was);   // the row it moved from (no prefix)
      return o;
    });
}

function accessCatalogRead_() {
  try { var v = veraStoreGet_(ACCESS_CATALOG_KEY_); return v ? accessCleanCatalog_(JSON.parse(v)) : []; } catch (e) { return []; }
}

/**
 * Brings the Access tabs up to date with a catalog, under the lock: the old tab is split once,
 * then each version's tab gets its new pages and people. Guests gone for good (ended more than
 * 30 days ago) leave the list and Access · Guest. Logs a write that fails.
 */
function accessSyncWith_(cat, source) {
  return veraLocked_(function() {
    try {
      var d = peopleWithOwner_(), today = peopleToday_();
      var gone = d.people.filter(function(p) { return peopleGuestGone_(p, today); }).map(function(p) { return p.name; });
      if (gone.length) {
        d.people = d.people.filter(function(p) { return gone.indexOf(p.name) === -1; });
        peopleWrite_(d);
        var gv = accessValues_(ACCESS_TABS_.guest);
        if (gv.length) accessWrite_({ values: accessDropCols_(gv, gone) }, ACCESS_TABS_.guest);
      }
      var split = accessSplitOnce_(d.people);
      var addedRows = 0, addedCols = [];
      ['full', 'lite'].forEach(function(v) {
        var plan = accessSyncTab_(v, accessCatalogFor_(cat, v), d.people);
        addedRows += plan.addedRows;
        plan.addedCols.forEach(function(n) { if (addedCols.indexOf(n) === -1) addedCols.push(n); });
      });
      var layoutMade = false;
      try { layoutMade = liteLayoutEnsure_(accessCatalogFor_(cat, 'lite'), d.people); } catch (x) {}   // LiteLayout.js: made once
      if (d.people.some(function(p) { return peopleView_(p) === 'guest'; }) || accessSheet_(false, ACCESS_TABS_.guest)) {
        var g = accessSyncTab_('guest', GUEST_CATALOG_, d.people);
        addedRows += g.addedRows;
        g.addedCols.forEach(function(n) { if (addedCols.indexOf(n) === -1) addedCols.push(n); });
      }
      return { ok: true, addedRows: addedRows, addedCols: addedCols, split: split, removedGuests: gone, layoutMade: layoutMade };
    } catch (e) {
      try { veraLog_('accessSync', 'System', 'Warning', 'Access tabs couldn’t be written (' + source + '): ' + e.message, 0); } catch (x) {}
      return { ok: false, error: 'The Access tabs couldn’t be written: ' + e.message };
    }
  });
}

/** POST access_sync { catalog: [{id, area, tab}] } (owner): a row for every page the dashboards have. */
function webAccessSync_(body) {
  var no = peopleOwnerOnly_(); if (no) return no;
  var cat = accessCleanCatalog_((body || {}).catalog);
  if (cat.length) {
    try { if (JSON.stringify(cat) !== JSON.stringify(accessCatalogRead_())) veraStoreSet_(ACCESS_CATALOG_KEY_, JSON.stringify(cat)); } catch (e) {}
  }
  return accessSyncWith_(cat, 'dashboard');
}

/** Nightly: fills the Access tabs from the last saved catalog (a new person or page shows up). */
function accessNightlySync_() {
  var cat = accessCatalogRead_();
  if (!cat.length) return { skipped: 'no tab list saved yet: open the full dashboard once' };
  return accessSyncWith_(cat, 'nightly');
}

// ---- Slack's own posts (#218: doPost had no check) -------------------------------------

/** Pure: Slack's verification token from a form post, an interaction payload or an event body. */
function slackPostToken_(e, body) {
  if (body && body.token) return String(body.token);
  var p = (e && e.parameter) || {};
  if (p.payload) { try { var j = JSON.parse(p.payload); if (j && j.token) return String(j.token); } catch (x) {} }
  if (p.token) return String(p.token);
  var raw = (e && e.postData && e.postData.contents) || '';
  var m = /(?:^|&)payload=([^&]*)/.exec(raw);
  if (m) { try { var j2 = JSON.parse(decodeURIComponent(m[1].replace(/\+/g, ' '))); if (j2 && j2.token) return String(j2.token); } catch (x) {} }
  var t = /(?:^|&)token=([^&]*)/.exec(raw);
  return t ? decodeURIComponent(t[1].replace(/\+/g, ' ')) : '';
}

/** Is this really from Slack? Checked when SLACK_VERIFICATION_TOKEN is set; until then, allowed. */
function slackPostOk_(e, body) {
  var want = '';
  try { want = PropertiesService.getScriptProperties().getProperty('SLACK_VERIFICATION_TOKEN') || ''; } catch (x) {}
  if (!want) return true;
  return slackPostToken_(e, body) === want;
}
