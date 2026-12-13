// ============================================================
// VERA — Neighborhoods.js (#273, part 1)
// Home Front › House › Neighborhood: a profile per community you have a home in (your HOA community,
// not the county). Each home names its neighborhood (Homes' Neighborhood column); the one the main
// residence is in is where you live. A profile keeps the HOA (kept light: name, manager, website,
// meetings, dues), rules & parking, passes with their deadlines, numbers to know, documents,
// amenities, neighbors (People cards) and a small Around here. Lines marked "on the cheat sheet"
// (📋) feed that neighborhood's homes' fridge sheet (police non-emergency, towing…).
//
//   Neighborhoods         ID | Name | Nickname | Area | HOA Name | HOA Contact | HOA Website |
//                         Scan Pages | Notes | Updated
//   Neighborhood Details  Neighborhood | Section | Label | Value | Cheat Sheet | Private | Date |
//                         Starts | Link | Order
//                         Sections: HOA, Parking, Passes, Rules, Numbers, Documents, Amenities,
//                         Neighbors, Around here. Passes: Date is the yearly deadline (MM-DD), Starts
//                         when they come (MM-DD). Documents: Date and Link. Neighbors: Link is the
//                         People card's ID.
//
// Passes, where you live: on the Starts day a Task to get the new ones (from the landlord when the
// home is rented and one is linked in Homes), and two weeks before the deadline a Task to put them up,
// due on it. Each once a year, tagged "VERA nb pass:" in its notes (nightly ngCheckPasses_).
// The first profile can be brought in from the nb_… Config lines saved from the HOA website; those
// lines then leave Config (ngImportFromConfig_).
// ============================================================

var NG_TAB_ = 'Neighborhoods';
var NG_HEADERS_ = ['ID', 'Name', 'Nickname', 'Area', 'HOA Name', 'HOA Contact', 'HOA Website', 'Scan Pages', 'Notes', 'Updated'];
var NG_DETAILS_TAB_ = 'Neighborhood Details';
var NG_DETAILS_HEADERS_ = ['Neighborhood', 'Section', 'Label', 'Value', 'Cheat Sheet', 'Private', 'Date', 'Starts', 'Link', 'Order', 'Section', 'Section-Order'];
// K–L: the fridge-sheet box a line prints in and its place there (as on HouseholdInfo; hhBox_ checks the box).
// They replace Cheat Sheet (E), which nothing reads any more.
var NG_SECTIONS_ = ['HOA', 'Parking', 'Passes', 'Rules', 'Numbers', 'Documents', 'Amenities', 'Neighbors', 'Around here', 'Alerts'];
var NG_PASS_TAG_ = 'VERA nb pass:';
var NG_MAIN_ONLY_ = /school|library|polling/i;   // Around here lines shown only where you live

function ngText_(v) { return v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); }
function ngYes_(v) { return v === true || /^(yes|true|y|1)$/i.test(ngText_(v)); }
function ngToday_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function ngUtc_(iso) { var p = iso.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); }
function ngAddDays_(iso, n) { var d = new Date(ngUtc_(iso) + n * 86400000); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0'); }

// ---- pure ----------------------------------------------------------------------------------------

/** Pure: "05-30" or "May 30" → "05-30"; '' when it can't tell. */
function ngMonthDay_(v) {
  var t = ngText_(v), m = t.match(/^(\d{1,2})-(\d{1,2})$/);
  if (m) return String(+m[1]).padStart(2, '0') + '-' + String(+m[2]).padStart(2, '0');
  m = t.match(/^\d{4}-(\d{2})-(\d{2})$/); if (m) return m[1] + '-' + m[2];
  var mons = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  m = t.toLowerCase().match(/^([a-z]{3})[a-z]*\.?\s+(\d{1,2})$/);
  if (m && mons.indexOf(m[1]) !== -1) return String(mons.indexOf(m[1]) + 1).padStart(2, '0') + '-' + String(+m[2]).padStart(2, '0');
  return '';
}

/**
 * Pure: the pass Tasks wanted today for one pass. pass: { label, date: 'MM-DD' deadline, starts: 'MM-DD' };
 * who: the landlord's name and phone ('' when the home is owned or none is linked).
 * → [{ tag, text, due }] (none outside the window).
 */
function ngPassTasks_(ngId, pass, today, who) {
  var out = [], md = ngMonthDay_(pass.date); if (!md) return out;
  var y = +today.slice(0, 4), deadline = y + '-' + md;
  if (deadline < ngAddDays_(today, -1)) return out;   // this year's has passed: next year's comes next year
  var what = ngText_(pass.label).toLowerCase() || 'passes';
  var sm = ngMonthDay_(pass.starts), starts = sm ? y + '-' + sm : '';
  if (starts && starts <= today && starts < deadline) out.push({ tag: NG_PASS_TAG_ + ngId + '|' + pass.label + '|' + y + '|get', due: ngAddDays_(starts, 14) < deadline ? ngAddDays_(starts, 14) : deadline,
    text: who ? 'Ask ' + who + ' for the new ' + what : 'Get the new ' + what });
  if (ngAddDays_(deadline, -14) <= today) out.push({ tag: NG_PASS_TAG_ + ngId + '|' + pass.label + '|' + y + '|put', due: deadline, text: 'Put up the new ' + what + ' (due ' + ngMonthDayText_(md) + ')' });
  return out;
}

/** Pure: a short name for a rule ("dogs leashed, off the island" → "Dogs"). */
function ngRuleLabel_(r) {
  var t = ngText_(r), map = [[/architect|exterior/i, 'Exterior changes'], [/dog|pet/i, 'Pets'], [/snow|sidewalk/i, 'Snow'], [/light/i, 'Outdoor lights'], [/common ground/i, 'Common ground'],
    [/quiet/i, 'Quiet hours'], [/rent|lease|tenant/i, 'Renting out'], [/park/i, 'Parking']];
  for (var i = 0; i < map.length; i++) if (map[i][0].test(t)) return map[i][1];
  var w = t.split(' ').slice(0, 3).join(' '); return w.charAt(0).toUpperCase() + w.slice(1);
}
/** Pure: "05-30" → "May 30". */
function ngMonthDayText_(md) { var m = String(md || '').match(/^(\d{2})-(\d{2})$/); return m ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m[1] - 1] + ' ' + (+m[2]) : md; }

/** Pure: a neighborhood's lines for the fridge sheet: the ones with a box (Section, column K), never private. */
function ngCheatRows_(details) {
  return (details || []).filter(function(d) { return d.fridge && !d.private; })
    .map(function(d) { return { section: d.section, label: d.label, value: d.value, fridge: d.fridge, fridgeOrder: d.fridgeOrder || 0, from: 'neighborhood' }; });
}

/** Pure: the nb_… Config lines saved from the HOA website → { ng: {...}, details: [...] } for the first profile. */
function ngFromConfig_(cfg) {
  cfg = cfg || {};
  var c = function(k) { return ngText_(cfg[k]); };
  var full = c('nb_name'); if (!full) return null;
  var nm = full.replace(/\s*Homeowners Association.*$/i, '').replace(/\s*\(.*$/, '').trim() || full;
  var area = (full.match(/,\s*([^,]+,\s*[A-Z]{2})\s*$/) || [])[1] || '';
  var hoaName = full.replace(/,\s*[^,]+,\s*[A-Z]{2}\s*$/, '').trim();
  var d = [], add = function(section, label, value, extra) { if (ngText_(value)) d.push(Object.assign({ section: section, label: label, value: ngText_(value), cheat: false, private: false, date: '', starts: '', link: '' }, extra || {})); };
  add('HOA', 'Meetings', c('nb_meetings_2026')); add('HOA', 'Dues', c('nb_dues'));
  add('Parking', 'Your spaces', c('nb_parking_spaces'), { fridge: 'Around the house', fridgeOrder: 1 }); add('Parking', 'Rules', c('nb_parking_rules')); add('Parking', 'Towing', c('nb_towing'));
  if (c('nb_parking_passes')) {
    var dl = (c('nb_parking_passes').match(/by\s+([A-Z][a-z]+\s+\d{1,2})/) || [])[1], st = /february/i.test(c('nb_parking_passes')) ? '02-01' : '';
    add('Passes', 'Resident hangtags', c('nb_parking_passes'), { date: dl ? ngMonthDay_(dl) : '', starts: st });
  }
  c('nb_house_rules').split(/\s+·\s+/).forEach(function(r) { add('Rules', ngRuleLabel_(r), r.charAt(0).toUpperCase() + r.slice(1)); });
  add('Rules', 'Trash & recycling', [c('nb_trash_schedule'), c('nb_trash_rules')].filter(Boolean).join(' · '));
  add('Rules', 'Bulk pickup', c('nb_bulk_pickup')); add('Rules', 'Christmas trees', c('nb_christmas_trees'));
  add('Numbers', 'Police (non-emergency)', c('nb_police_nonemergency'), { fridge: 'Nearby help', fridgeOrder: 1 }); add('Numbers', 'Towed car?', c('nb_towing'), { fridge: 'Around the house', fridgeOrder: 2 });
  add('Numbers', 'Animal Control', c('nb_animal_control')); add('Numbers', 'Poison Control', '1-800-222-1222');
  c('nb_documents').split(/\s*\|\s*/).forEach(function(x) {
    var m = x.match(/^(.+?)(?:\s*\(([^)]*)\))?:\s*(https?:\/\/\S+)$/); if (!m) return;
    add('Documents', m[1].trim(), m[2] ? m[2].trim() : 'HOA copy', { link: m[3] });
  });
  add('Around here', 'Polling place', c('nb_polling_place'));
  // Alerts (part 3): severe weather on where you live; the hauler's service alerts page.
  add('Alerts', 'Severe weather', 'on');
  if (c('nb_trash_alerts_url')) add('Alerts', 'Trash hauler', 'on', { link: c('nb_trash_alerts_url') });
  return { ng: { name: nm, nickname: '', area: area, hoaName: hoaName, hoaContact: [c('nb_management'), c('nb_management_email')].filter(Boolean).join(' · '),
    hoaWebsite: c('neighborhood_hoa_url'), scanPages: c('nb_scan_urls'), notes: '' }, details: d };
}

// ---- sheets ----------------------------------------------------------------------------------------

function ngSheet_(name, headers, make) { var ss = getSpreadsheet(), sh = ss.getSheetByName(name); if (!sh && make) sh = ensureSheet(ss, name, headers); return sh ? tiSchema_(sh, headers) : null; }
function ngRows_(name, headers) { var sh = ngSheet_(name, headers, false); return sh ? tiRows_(sh, headers.length) : []; }
function ngList_() {
  return ngRows_(NG_TAB_, NG_HEADERS_).filter(function(r) { return ngText_(r[0]); }).map(function(r) {
    return { id: ngText_(r[0]), name: ngText_(r[1]), nickname: ngText_(r[2]), area: ngText_(r[3]), hoaName: ngText_(r[4]), hoaContact: ngText_(r[5]), hoaWebsite: ngText_(r[6]),
      scanPages: ngText_(r[7]), notes: ngText_(r[8]), updated: ngText_(r[9]) };
  });
}
function ngDetails_(ngId) {
  return ngRows_(NG_DETAILS_TAB_, NG_DETAILS_HEADERS_).filter(function(r) { return ngText_(r[0]) && (!ngId || ngText_(r[0]) === ngId); }).map(function(r) {
    return { ng: ngText_(r[0]), section: ngText_(r[1]), label: ngText_(r[2]), value: ngText_(r[3]), cheat: ngYes_(r[4]), private: ngYes_(r[5]), date: ngText_(r[6]), starts: ngText_(r[7]), link: ngText_(r[8]), order: Number(r[9]) || 0,
      fridge: typeof hhBox_ === 'function' ? hhBox_(r[10]) : ngText_(r[10]), fridgeOrder: Number(r[11]) > 0 ? Number(r[11]) : 0 };
  }).sort(function(a, b) { return a.order - b.order; });
}
function ngDetailsWrite_(ngId, rows) {
  var sh = ngSheet_(NG_DETAILS_TAB_, NG_DETAILS_HEADERS_, true);
  for (var i = sh.getLastRow(); i >= 2; i--) if (ngText_(sh.getRange(i, 1).getValue()) === ngId) sh.deleteRow(i);
  var out = (rows || []).map(function(d, k) { return [ngId, ngText_(d.section), ngText_(d.label).slice(0, 80), String(d.value == null ? '' : d.value).slice(0, 600), d.cheat ? 'Yes' : 'No', d.private ? 'Yes' : 'No',
    ngText_(d.date).slice(0, 20), ngText_(d.starts).slice(0, 10), ngText_(d.link).slice(0, 400), k + 1,
    typeof hhBox_ === 'function' ? hhBox_(d.fridge) : ngText_(d.fridge), Number(d.fridgeOrder) > 0 && (typeof hhBox_ !== 'function' || hhBox_(d.fridge)) ? Number(d.fridgeOrder) : '']; });
  if (out.length) sh.getRange(sh.getLastRow() + 1, 1, out.length, NG_DETAILS_HEADERS_.length).setNumberFormat('@').setValues(out);
  return out.length;
}

// ---- GET neighborhoods -------------------------------------------------------------------------------

/** GET neighborhoods → { ok, today, neighborhoods: [... + homes, details, here], homes, book, canImport } */
function webGetNeighborhoods_() {
  var list = ngList_(), all = ngDetails_(''), homes = [], book = {};
  try { homes = hmHomes_(); } catch (e) {}
  try { book = hmPeopleBook_(); } catch (e) {}
  var main = homes.filter(function(h) { return h.kind === 'main'; })[0], hereId = main ? main.neighborhood : '';
  // What's new (#273 part 3): each neighborhood's open alert and HOA flags.
  var flags = []; try { var fs = getSpreadsheet().getSheetByName(TABS.FLAGS); if (fs && fs.getLastRow() >= 2 && typeof naNews_ === 'function') flags = fs.getRange(2, 1, fs.getLastRow() - 1, 10).getValues(); } catch (e) {}
  var out = list.map(function(n) {
    var det = all.filter(function(d) { return d.ng === n.id; }), here = n.id === hereId;
    return Object.assign({}, n, { here: here, news: typeof naNews_ === 'function' ? naNews_(n.id, here, flags) : [], homes: homes.filter(function(h) { return h.neighborhood === n.id; }).map(function(h) { return { id: h.id, name: h.name, nickname: h.nickname, kind: h.kind }; }),
      details: det.filter(function(d) { return here || !(d.section === 'Around here' && NG_MAIN_ONLY_.test(d.label)); })
        .map(function(d) { return d.section === 'Neighbors' && book[d.link] ? Object.assign({}, d, { person: book[d.link] }) : d; }) });
  }).sort(function(a, b) { return (b.here ? 1 : 0) - (a.here ? 1 : 0); });
  var cfg = {}; try { cfg = getConfigValues() || {}; } catch (e) {}
  return { ok: true, today: ngToday_(), neighborhoods: out, sections: NG_SECTIONS_, homes: homes.filter(function(h) { return h.kind !== 'past'; }).map(function(h) { return { id: h.id, name: h.name, kind: h.kind, neighborhood: h.neighborhood }; }),
    book: Object.keys(book).map(function(k) { return book[k]; }), canImport: !!ngText_(cfg.nb_name) && !list.length };
}

// ---- saving -------------------------------------------------------------------------------------------

/** POST ng_save { id?, name, nickname, area, hoaName, hoaContact, hoaWebsite, scanPages, notes, details?: [...], homes?: [homeIds] } */
function webNgSave_(body) {
  var b = body || {}, name = ngText_(b.name).slice(0, 60);
  if (!name) return { ok: false, error: 'Give the neighborhood a name.' };
  var bad = [name, b.nickname, b.area, b.hoaName, b.hoaContact].concat((b.details || []).map(function(d) { return d && d.label; }), (b.details || []).map(function(d) { return d && d.value; }));
  if (bad.some(function(x) { return /^[=+@]/.test(ngText_(x)); })) return { ok: false, error: 'A line can’t start with =, + or @.' };
  var site = ngText_(b.hoaWebsite); if (site && !/^https?:\/\//i.test(site)) return { ok: false, error: 'The HOA website should start with https://' };
  var details = Array.isArray(b.details) ? b.details.filter(function(d) { return d && NG_SECTIONS_.indexOf(ngText_(d.section)) !== -1 && ngText_(d.label); }) : null;
  if (details && details.some(function(d) { return d.link && d.section === 'Documents' && !/^https?:\/\//i.test(ngText_(d.link)); })) return { ok: false, error: 'A document link should start with https://' };
  var id = ngText_(b.id);
  var r = tiLocked_(function() {
    var sh = ngSheet_(NG_TAB_, NG_HEADERS_, true); id = id || tiMintId_('NG-');
    var row = [id, name, ngText_(b.nickname).slice(0, 40), ngText_(b.area).slice(0, 60), ngText_(b.hoaName).slice(0, 100), ngText_(b.hoaContact).slice(0, 200), site.slice(0, 300),
      ngText_(b.scanPages).slice(0, 600), ngText_(b.notes).slice(0, 300), new Date().toISOString()];
    var at = tiRowOf_(sh, NG_HEADERS_.length, id);
    sh.getRange(at === -1 ? sh.getLastRow() + 1 : at, 1, 1, row.length).setNumberFormat('@').setValues([row]);
    if (details) ngDetailsWrite_(id, details);
    return { ok: true, id: id };
  });
  if (Array.isArray(b.homes)) b.homes.forEach(function(hid) { try { hmSetNeighborhood_(hid, id); } catch (e) {} });
  return r;
}

/** POST ng_home { home, neighborhood ('' = none) } — which neighborhood a home is in. */
function webNgHome_(body) {
  var home = ngText_(body && body.home), ng = ngText_(body && body.neighborhood);
  if (ng && !ngList_().some(function(n) { return n.id === ng; })) return { ok: false, error: 'That neighborhood is gone.' };
  return hmSetNeighborhood_(home, ng);
}

/** POST ng_delete { id } — homes in it are left with none. */
function webNgDelete_(body) {
  var id = ngText_(body && body.id);
  if (!id) return { ok: false, error: 'id required' };
  var r = tiLocked_(function() {
    var sh = ngSheet_(NG_TAB_, NG_HEADERS_, false), at = sh ? tiRowOf_(sh, NG_HEADERS_.length, id) : -1;
    if (at === -1) return { ok: false, error: 'That neighborhood is already gone.' };
    sh.deleteRow(at); ngDetailsWrite_(id, []); return { ok: true };
  });
  if (r.ok) { try { hmHomes_().filter(function(h) { return h.neighborhood === id; }).forEach(function(h) { hmSetNeighborhood_(h.id, ''); }); } catch (e) {} }
  return r;
}

/**
 * POST ng_import — the first profile, from the nb_… Config lines saved from the HOA website: the
 * neighborhood, its details, and the main residence placed in it. The nb_… lines (and their heading)
 * then leave Config; neighborhood_hoa_url stays as the fallback.
 */
function webNgImport_() {
  if (ngList_().length) return { ok: false, error: 'There’s already a neighborhood.' };
  var cfg = getConfigValues() || {}, x = ngFromConfig_(cfg);
  if (!x) return { ok: false, error: 'There are no nb_… lines in Config to bring in.' };
  var main = null; try { main = hmMain_(hmHomes_()); } catch (e) {}
  var r = webNgSave_(Object.assign({}, x.ng, { details: x.details, homes: main ? [main.id] : [] }));
  if (!r.ok) return r;
  var removed = ngRemoveConfigLines_();
  return { ok: true, id: r.id, details: x.details.length, removed: removed, placed: main ? main.name : '' };
}

/** Removes the nb_… Config rows and their heading (the one-time starting point). → how many rows. */
function ngRemoveConfigLines_() {
  return veraLocked_(function() {
    var sh = getSpreadsheet().getSheetByName(TABS.CONFIG); if (!sh || sh.getLastRow() < 2) return 0;
    var keys = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues(), n = 0;
    for (var i = keys.length - 1; i >= 0; i--) {
      var k = ngText_(keys[i][0]);
      if (/^nb_[a-z0-9_]+$/.test(k) || /^NEIGHBORHOOD: /.test(k)) { sh.deleteRow(i + 2); n++; }
    }
    try { _configCache_ = null; } catch (e) {}
    return n;
  });
}

// ---- nightly: passes ---------------------------------------------------------------------------------

/** Nightly: the pass Tasks where you live (see ngPassTasks_), each made once. → how many made. */
function ngCheckPasses_() {
  var homes = []; try { homes = hmHomes_(); } catch (e) { return { skipped: 'no homes' }; }
  var main = hmMain_(homes); if (!main || !main.neighborhood) return { skipped: 'no neighborhood where you live' };
  var sheet = getSpreadsheet().getSheetByName(TABS.TASKS); if (!sheet) return { skipped: 'no Tasks tab' };
  var today = ngToday_(), rows = hmTaskRows_(), made = 0;
  var landlord = '';
  if (/rent|lease/i.test(main.how)) { try {
    var book = hmPeopleBook_(), l = hmPeopleLinks_().filter(function(x) { return x.home === main.id && /landlord|property manager/i.test(x.role); })[0];
    if (l && book[l.personId]) landlord = book[l.personId].name + (book[l.personId].phone ? ' (' + book[l.personId].phone + ')' : '');
    else landlord = 'your landlord';
  } catch (e) { landlord = 'your landlord'; } }
  ngDetails_(main.neighborhood).filter(function(d) { return d.section === 'Passes'; }).forEach(function(p) {
    ngPassTasks_(main.neighborhood, p, today, landlord).forEach(function(t) {
      if (rows.some(function(r) { return ngText_(r[6]).indexOf(t.tag) !== -1; })) return;
      var text = t.text, notes = t.tag + ' (from Home Front › Neighborhood) ' + ngText_(p.value);
      veraLocked_(function() { var id = taskNextId_(sheet, today.replace(/-/g, ''));
        sheet.getRange(sheet.getLastRow() + 1, 1, 1, TASK_HEADERS.length).setValues([[id, text, today, t.due, 'Open', '', notes, '', '']]); });
      made++;
    });
  });
  return { ok: true, made: made };
}
