// ============================================================
// VERA — GoogleTasks.js (#313)
// A VERA task can also go into one of Ahmed's Google Tasks lists. The Tasks tab's "Google Task" column
// holds "<listId>/<taskId>"; ticking either side completes both (VERA → Google at once, Google → VERA
// nightly), and a repeating task's next one gets a fresh Google task (Google's API can't repeat).
// Only the account VERA runs as (Ahmed's): VERA can't write to Victoria's Google Tasks, and personal
// Google accounts have no shared lists. The Google copy says "VERA task:<id>" in its notes, so
// get_google_tasks doesn't show it a second time.
// Lists (#284) reuse gtInsert_ for "Export to Google Tasks".
// ============================================================

var GT_COL_ = 'Google Task';
var GT_MARK_ = 'VERA task:';

/** Pure: "<listId>/<taskId>" → {listId, id}, or null. */
function gtRef_(v) {
  var m = String(v == null ? '' : v).trim().match(/^([^\/\s]+)\/(\S+)$/);
  return m ? { listId: m[1], id: m[2] } : null;
}

/** Pure: Google's due field for a yyyy-MM-dd day ('' when there's none). */
function gtDue_(iso) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(iso || '')) ? String(iso) + 'T00:00:00.000Z' : '';
}

/** Ahmed's Google Tasks lists → [{id, title}]. */
function gtLists_() {
  var res = Tasks.Tasklists.list({ maxResults: 50 });
  return ((res && res.items) || []).map(function(l) { return { id: l.id, title: l.title || '(untitled list)' }; });
}

/** The list VERA should use for "default" (Config google_tasks_default_list: a list id or its name), or ''. */
function gtDefaultList_(lists) {
  var want = '';
  try { want = String(getConfigValues()['google_tasks_default_list'] || '').trim(); } catch (e) {}
  if (!want) return '';
  var hit = (lists || []).filter(function(l) { return l.id === want || l.title.toLowerCase() === want.toLowerCase(); })[0];
  return hit ? hit.id : '';
}

/** Makes a Google task in a list → {id}. t: {title, notes, due (yyyy-MM-dd)}. */
function gtInsert_(listId, t) {
  var body = { title: String(t.title || '').slice(0, 1000) };
  if (t.notes) body.notes = String(t.notes);
  var due = gtDue_(t.due);
  if (due) body.due = due;
  var made = Tasks.Tasks.insert(body, listId);
  return { id: made && made.id };
}

/** GET google_task_lists → {ok, lists, defaultList}. */
function webGoogleTaskLists_() {
  try {
    var lists = gtLists_();
    return { ok: true, lists: lists, defaultList: gtDefaultList_(lists) };
  } catch (err) {
    return { ok: false, error: 'Couldn’t read your Google Tasks lists: ' + err.message };
  }
}

/** The name of a list, for replies. */
function gtListName_(listId) {
  try { var l = gtLists_().filter(function(x) { return x.id === listId; })[0]; return l ? l.title : 'Google Tasks'; } catch (e) { return 'Google Tasks'; }
}

/** The Google Task column's value on a Tasks row ('' when the column isn't there). */
function gtCell_(sheet, row) {
  var hdrs = sheet.getRange(1, 1, 1, Math.max(1, sheet.getLastColumn())).getValues()[0];
  var i = hdrs.indexOf(GT_COL_);
  return i === -1 ? '' : String(sheet.getRange(row, i + 1).getValue() || '').trim();
}

/**
 * Mirrors a VERA task row into a Google list and records it → {list: name} or {warning}.
 * listId 'default' uses the Config default. Never throws: the VERA task is already saved.
 */
function gtMirror_(sheet, row, taskId, title, due, listId) {
  try {
    if (listId === 'default') { listId = gtDefaultList_(gtLists_()); if (!listId) return { warning: 'Saved in VERA. No default Google Tasks list is set, so nothing went to Google.' }; }
    var g = gtInsert_(listId, { title: title, due: due, notes: 'From VERA · ' + GT_MARK_ + taskId });
    if (!g.id) throw new Error('no id came back');
    sheet.getRange(row, chCol_(sheet, GT_COL_) + 1).setValue(listId + '/' + g.id);
    return { list: gtListName_(listId) };
  } catch (err) {
    return { warning: 'Saved in VERA; Google Tasks said: ' + err.message };
  }
}

/** Completes the Google copy of a task (a ref from gtRef_). Returns '' or the problem. */
function gtCompleteRef_(ref) {
  try { Tasks.Tasks.patch({ status: 'completed' }, ref.listId, ref.id); return ''; }
  catch (err) { return err.message; }
}

/** Keeps the Google copy's title and due date in step with an edit. Returns '' or the problem. */
function gtPatchRef_(ref, title, due) {
  try {
    var body = {};
    if (title != null) body.title = String(title);
    if (due != null) body.due = gtDue_(due) || null;
    Tasks.Tasks.patch(body, ref.listId, ref.id);
    return '';
  } catch (err) { return err.message; }
}

/** Removes the Google copy of a deleted task. Returns '' or the problem. */
function gtRemoveRef_(ref) {
  try { Tasks.Tasks.remove(ref.listId, ref.id); return ''; }
  catch (err) { return err.message; }
}

/** Nightly: a VERA task whose Google copy was ticked in Google is completed in VERA too. → {completed, checked} */
function gtSyncDone_() {
  var sheet = getSpreadsheet().getSheetByName(TABS.TASKS);
  if (!sheet || sheet.getLastRow() < 2) return { completed: 0, checked: 0 };
  var hdrs = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var gi = hdrs.indexOf(GT_COL_);
  if (gi === -1) return { completed: 0, checked: 0 };
  var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues();
  var todo = [];
  rows.forEach(function(r) {
    var ref = gtRef_(r[gi]);
    if (ref && String(r[4] || 'Open').trim() === 'Open' && String(r[0] || '').trim()) todo.push({ id: String(r[0]).trim(), ref: ref });
  });
  var done = 0;
  todo.forEach(function(t) {
    try {
      var g = Tasks.Tasks.get(t.ref.listId, t.ref.id);
      if (g && g.status === 'completed') { webCompleteTask_(t.id, { fromGoogle: true }); done++; }
    } catch (err) { Logger.log('gtSyncDone_ ' + t.id + ': ' + err.message); }
  });
  return { completed: done, checked: todo.length };
}
