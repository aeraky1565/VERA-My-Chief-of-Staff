// ============================================================
// VERA — MyLists.js (#284, #292): your lists, as many as you like, just yours or shared with Victoria.
// ============================================================
// Life › Lists on the full dashboard; Shopping › Our lists on Victoria's lite one. A list is
// "Just me" (only whoever made it sees it) or "Shared" (both of you). Items can carry a note, a day,
// a time and who it's for (Ahmed · Victoria · Both). Ticking says who ticked it.
//   - "Export to Google Tasks" (Ahmed only; VERA writes to his account) copies the open items into one
//     of his Google lists once (gtInsert_, GoogleTasks.js). It's a copy: changes here don't follow.
//   - "Sort this list" opens Quick list's sheet with the open items (Lists.js); what's filed leaves the list.
//   - Quick list's "loose list" pile now lands here as a Just me list (Lists.js webListFile_).
// Tabs: "My Lists" (one row per list) and "My List Items" (one row per item).
// Routes: GET mylists · POST mylist_save, mylist_delete, mylist_add, mylist_item, mylist_tick,
// mylist_remove, mylist_export, mylist_take (items filed by Sort this list).
// Every change answers with a message that says what happened (#293).
// ============================================================

var ML_TAB_ = 'My Lists';
var ML_HEADERS_ = ['List ID', 'Title', 'Shared', 'Owner', 'Created', 'Updated', 'Archived', 'Sort'];
var MLI_TAB_ = 'My List Items';
var MLI_HEADERS_ = ['Item ID', 'List ID', 'Text', 'Note', 'Due', 'Time', 'For', 'Done', 'Done By', 'Done At', 'Added', 'Added By', 'Sort', 'Exported'];
var ML_FOR_ = ['Ahmed', 'Victoria', 'Both'];

// ---- pure --------------------------------------------------------------------------------------

/** Pure: who an item is for ('' = anyone). */
function mlFor_(v) {
  var s = String(v == null ? '' : v).trim().toLowerCase();
  for (var i = 0; i < ML_FOR_.length; i++) if (ML_FOR_[i].toLowerCase() === s) return ML_FOR_[i];
  return '';
}
/** Pure: a cell as true/false. */
function mlYes_(v) { return v === true || /^(true|yes|1)$/i.test(String(v == null ? '' : v).trim()); }
/** Pure: HH:mm or ''. */
function mlTime_(v) {
  var m = String(v == null ? '' : v).trim().match(/^(\d{1,2}):(\d{2})/);
  return m && +m[1] < 24 && +m[2] < 60 ? ('0' + m[1]).slice(-2) + ':' + m[2] : '';
}
/** Pure: can this person see the list? */
function mlCanSee_(list, who) { return !!list && !list.archived && (list.shared || list.owner === who); }
/** Pure: the lists one person sees, with their items, open first then done; newest list first. */
function mlView_(lists, items, who) {
  var by = {};
  (items || []).forEach(function(it) { (by[it.list] = by[it.list] || []).push(it); });
  return (lists || []).filter(function(l) { return mlCanSee_(l, who); }).map(function(l) {
    var its = (by[l.id] || []).slice().sort(function(a, b) {
      return (a.done ? 1 : 0) - (b.done ? 1 : 0) || (a.due || '9999') .localeCompare(b.due || '9999') || (a.sort - b.sort);
    });
    var open = its.filter(function(i) { return !i.done; }).length;
    return { id: l.id, title: l.title, shared: l.shared, owner: l.owner, mine: l.owner === who, created: l.created, updated: l.updated,
      open: open, done: its.length - open, items: its };
  }).sort(function(a, b) { return String(b.updated || b.created).localeCompare(String(a.updated || a.created)); });
}
/** Pure: "5 open, 2 done" for a list. */
function mlCounts_(l) { return l.open + ' open' + (l.done ? ', ' + l.done + ' done' : ''); }

// ---- the sheets --------------------------------------------------------------------------------

function mlNow_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function mlWho_() { return (typeof _veraWho_ !== 'undefined' && _veraWho_ && _veraWho_.name) ? String(_veraWho_.name) : 'Ahmed'; }
function mlIsOwner_() { return typeof _veraWho_ === 'undefined' || !_veraWho_ || !!_veraWho_.owner; }
function mlListsSheet_() { return tiSchema_(ensureSheet(getSpreadsheet(), ML_TAB_, ML_HEADERS_), ML_HEADERS_); }
function mlItemsSheet_() { return tiSchema_(ensureSheet(getSpreadsheet(), MLI_TAB_, MLI_HEADERS_), MLI_HEADERS_); }
function mlIso_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var s = String(v == null ? '' : v).trim(); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '';
}
function mlLists_() {
  var sh = getSpreadsheet().getSheetByName(ML_TAB_);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, ML_HEADERS_.length).getValues().map(function(r, i) {
    return { row: i + 2, id: String(r[0] || '').trim(), title: String(r[1] || '').trim(), shared: mlYes_(r[2]), owner: String(r[3] || 'Ahmed').trim() || 'Ahmed',
      created: mlIso_(r[4]), updated: mlIso_(r[5]), archived: mlYes_(r[6]), sort: Number(r[7]) || 0 };
  }).filter(function(l) { return l.id; });
}
function mlItems_() {
  var sh = getSpreadsheet().getSheetByName(MLI_TAB_);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, MLI_HEADERS_.length).getValues().map(function(r, i) {
    return { row: i + 2, id: String(r[0] || '').trim(), list: String(r[1] || '').trim(), text: String(r[2] || ''), note: String(r[3] || ''), due: mlIso_(r[4]),
      time: mlTime_(r[5]), who: mlFor_(r[6]), done: mlYes_(r[7]), doneBy: String(r[8] || ''), doneAt: mlIso_(r[9]), added: mlIso_(r[10]), addedBy: String(r[11] || ''),
      sort: Number(r[12]) || 0, exported: String(r[13] || '') };
  }).filter(function(x) { return x.id && x.list; });
}
/** The list by id if this person may change it, else an error reply. */
function mlListFor_(id) {
  var l = mlLists_().filter(function(x) { return x.id === String(id || '').trim(); })[0];
  if (!l || l.archived) return { error: 'That list is gone.' };
  if (!mlCanSee_(l, mlWho_())) return { error: 'That list is just for ' + l.owner + '.' };
  return { list: l };
}
function mlTouch_(l) { mlListsSheet_().getRange(l.row, ML_HEADERS_.indexOf('Updated') + 1).setValue(mlNow_()); }

// ---- routes ------------------------------------------------------------------------------------

/** GET mylists → the lists this person sees. */
function webMyLists_() {
  var who = mlWho_();
  return { ok: true, who: who, owner: mlIsOwner_(), lists: mlView_(mlLists_(), mlItems_(), who) };
}

/** POST mylist_save {id?, title, shared} — a new list, or a rename / share change. */
function webMyListSave_(b) {
  b = b || {};
  var title = String(b.title || '').trim().slice(0, 80), shared = mlYes_(b.shared), who = mlWho_();
  if (!title) return { ok: false, error: 'Give the list a name.' };
  return veraLocked_(function() {
    var sh = mlListsSheet_(), today = mlNow_();
    if (b.id) {
      var f = mlListFor_(b.id); if (f.error) return { ok: false, error: f.error };
      if (f.list.owner !== who && !shared) return { ok: false, error: 'Only ' + f.list.owner + ' can make this list private.' };
      sh.getRange(f.list.row, 2).setValue(title); sh.getRange(f.list.row, 3).setValue(shared ? 'Yes' : ''); sh.getRange(f.list.row, 6).setValue(today);
      return { ok: true, id: f.list.id, message: 'Saved “' + title + '”' + (shared ? ' · shared with ' + (who === 'Victoria' ? 'Ahmed' : 'Victoria') : ' · just you') + '.' };
    }
    var id = veraNewId_('ML');
    sh.appendRow([id, title, shared ? 'Yes' : '', who, today, today, '', sh.getLastRow()]);
    return { ok: true, id: id, message: 'Made “' + title + '”' + (shared ? ', shared with ' + (who === 'Victoria' ? 'Ahmed' : 'Victoria') : ', just for you') + '.' };
  });
}

/** POST mylist_delete {id} — archived (its items stay in the sheet). Only whoever made it. */
function webMyListDelete_(b) {
  var f = mlListFor_((b || {}).id); if (f.error) return { ok: false, error: f.error };
  if (f.list.owner !== mlWho_()) return { ok: false, error: 'Only ' + f.list.owner + ' can delete “' + f.list.title + '”.' };
  mlListsSheet_().getRange(f.list.row, ML_HEADERS_.indexOf('Archived') + 1).setValue('Yes');
  return { ok: true, message: 'Deleted “' + f.list.title + '”.' };
}

/**
 * POST mylist_add {listId, text, note?, due?, time?, for?} — one item, or several: lines and commas split
 * (Quick list's lsParse_, so "call the vet Fri" gets Friday). → {ok, added, message}
 */
function webMyListAdd_(b) {
  b = b || {};
  var f = mlListFor_(b.listId); if (f.error) return { ok: false, error: f.error };
  var today = mlNow_(), parsed = typeof lsParse_ === 'function' ? lsParse_(String(b.text || ''), today) : [{ text: String(b.text || '').trim(), note: '', date: '' }];
  parsed = parsed.filter(function(p) { return String(p.text || '').trim(); });
  if (!parsed.length) return { ok: false, error: 'Write the item first.' };
  var who = mlWho_(), forWho = mlFor_(b['for']), due = mlIso_(b.due), time = mlTime_(b.time), note = String(b.note || '').trim().slice(0, 300);
  return veraLocked_(function() {
    var sh = mlItemsSheet_(), base = sh.getLastRow(), ids = [];
    var rows = parsed.map(function(p, n) {
      var id = veraNewId_('MLI'); ids.push(id);
      return [id, f.list.id, String(p.text).trim().slice(0, 200), (parsed.length === 1 && note) ? note : String(p.note || ''), parsed.length === 1 && due ? due : (p.date || ''), parsed.length === 1 ? time : '', forWho, '', '', '', today, who, base + n, ''];
    });
    sh.getRange(base + 1, 5, rows.length, 2).setNumberFormat('@');
    sh.getRange(base + 1, 1, rows.length, MLI_HEADERS_.length).setValues(rows);
    mlTouch_(f.list);
    return { ok: true, added: ids, message: rows.length === 1 ? 'Added “' + rows[0][2] + '” to ' + f.list.title + '.' : 'Added ' + rows.length + ' items to ' + f.list.title + '.' };
  });
}

/** The item by id, if this person can see its list. */
function mlItemFor_(id) {
  var it = mlItems_().filter(function(x) { return x.id === String(id || '').trim(); })[0];
  if (!it) return { error: 'That item is gone.' };
  var f = mlListFor_(it.list); if (f.error) return { error: f.error };
  return { item: it, list: f.list };
}

/** POST mylist_item {id, text?, note?, due?, time?, for?} — edit an item. */
function webMyListItem_(b) {
  b = b || {};
  var f = mlItemFor_(b.id); if (f.error) return { ok: false, error: f.error };
  var sh = mlItemsSheet_(), r = f.item.row, col = function(h) { return MLI_HEADERS_.indexOf(h) + 1; };
  if (b.text != null) { var t = String(b.text).trim().slice(0, 200); if (!t) return { ok: false, error: 'An item needs words.' }; sh.getRange(r, col('Text')).setValue(t); }
  if (b.note != null) sh.getRange(r, col('Note')).setValue(String(b.note).trim().slice(0, 300));
  if (b.due != null) { sh.getRange(r, col('Due')).setNumberFormat('@'); sh.getRange(r, col('Due')).setValue(mlIso_(b.due)); }
  if (b.time != null) { sh.getRange(r, col('Time')).setNumberFormat('@'); sh.getRange(r, col('Time')).setValue(mlTime_(b.time)); }
  if (b['for'] != null) sh.getRange(r, col('For')).setValue(mlFor_(b['for']));
  mlTouch_(f.list);
  return { ok: true, message: 'Saved.' };
}

/** POST mylist_tick {id, done} — ticks it (and who did), or unticks it. */
function webMyListTick_(b) {
  b = b || {};
  var f = mlItemFor_(b.id); if (f.error) return { ok: false, error: f.error };
  var done = !(b.done === false || String(b.done) === 'false'), sh = mlItemsSheet_(), r = f.item.row, col = function(h) { return MLI_HEADERS_.indexOf(h) + 1; };
  sh.getRange(r, col('Done')).setValue(done);
  sh.getRange(r, col('Done By')).setValue(done ? mlWho_() : '');
  sh.getRange(r, col('Done At')).setValue(done ? mlNow_() : '');
  mlTouch_(f.list);
  return { ok: true, done: done, by: done ? mlWho_() : '', message: done ? 'Done: ' + f.item.text + '.' : 'Back on the list: ' + f.item.text + '.' };
}

/** POST mylist_remove {id} — deletes an item. */
function webMyListRemove_(b) {
  var f = mlItemFor_((b || {}).id); if (f.error) return { ok: false, error: f.error };
  mlItemsSheet_().deleteRow(f.item.row);
  mlTouch_(f.list);
  return { ok: true, message: 'Removed “' + f.item.text + '”.' };
}

/** POST mylist_take {listId, ids} — items Sort this list filed elsewhere leave the list. */
function webMyListTake_(b) {
  b = b || {};
  var f = mlListFor_(b.listId); if (f.error) return { ok: false, error: f.error };
  var want = (Array.isArray(b.ids) ? b.ids : []).map(String), sh = mlItemsSheet_(), n = 0;
  mlItems_().filter(function(x) { return x.list === f.list.id && want.indexOf(x.id) !== -1; }).reverse().forEach(function(x) { sh.deleteRow(x.row); n++; });
  mlTouch_(f.list);
  return { ok: true, removed: n, message: n + ' filed item' + (n === 1 ? '' : 's') + ' left “' + f.list.title + '”.' };
}

/**
 * POST mylist_export {listId, gtList} — copies the open items into one of Ahmed's Google Tasks lists, once.
 * It's a copy: changes here don't follow. Owner only (VERA writes to Ahmed's account).
 */
function webMyListExport_(b) {
  b = b || {};
  if (!mlIsOwner_()) return { ok: false, error: 'Exporting to Google Tasks works from Ahmed’s dashboard only.' };
  var f = mlListFor_(b.listId); if (f.error) return { ok: false, error: f.error };
  var listId = String(b.gtList || '').trim();
  if (!listId) return { ok: false, error: 'Pick a Google Tasks list.' };
  var open = mlItems_().filter(function(x) { return x.list === f.list.id && !x.done; });
  if (!open.length) return { ok: false, error: 'Nothing open to export.' };
  var sh = mlItemsSheet_(), col = MLI_HEADERS_.indexOf('Exported') + 1, made = 0, problems = [];
  open.forEach(function(x) {
    try {
      var notes = [x.note, x.who ? 'For ' + x.who : '', x.time ? 'At ' + x.time : '', 'From the VERA list “' + f.list.title + '”'].filter(Boolean).join(' · ');
      var g = gtInsert_(listId, { title: x.text, due: x.due, notes: notes });
      sh.getRange(x.row, col).setValue(listId + '/' + g.id);
      made++;
    } catch (e) { problems.push(x.text + ': ' + e.message); }
  });
  var name = typeof gtListName_ === 'function' ? gtListName_(listId) : 'Google Tasks';
  var out = { ok: made > 0, exported: made, message: 'Exported ' + made + ' open item' + (made === 1 ? '' : 's') + ' to Google Tasks › ' + name + '. It’s a copy: changes here won’t update it.' };
  if (problems.length) out.warning = 'Not exported: ' + problems.join('; ');
  if (!made) out.error = out.warning || 'Nothing was exported.';
  return out;
}

/** Quick list's loose pile (Lists.js): a new Just me list with these items. → {listId, ids} */
function mlFromQuickList_(title, items) {
  var made = webMyListSave_({ title: title, shared: false });
  if (!made.ok) throw new Error(made.error);
  var ids = [];
  (items || []).forEach(function(it) {
    var r = webMyListAdd_({ listId: made.id, text: it.text, note: it.note, due: it.date });
    if (r.ok) ids = ids.concat(r.added);
  });
  return { listId: made.id, ids: ids };
}
