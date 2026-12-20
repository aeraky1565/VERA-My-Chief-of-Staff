/**
 * Lists.js — Quick list (#281): write a list first, then file each item where VERA already acts on it.
 *
 * Ahmed's full dashboard only (v1). A list is written on Home ("Write a list"), sorted into piles by
 * the rules below (no AI), and each pile is filed into an existing home:
 *   Buy     → Shopping, at each item's usual store (addShoppingItem_ merges duplicates)
 *   Errands → My Tasks (webAddTask_), a project (createProject_ / webAppendProjectTasks_), a note, or a loose list
 *   Before  → that trip's Trip List (webTripListAdd_), or My Tasks
 *   Pack    → that trip's packing, Shared (webPkAdd_)
 *   Keep    → one note per pile (ntAdd_, tagged #list), or a loose list on Home
 * One row per item on the "Lists" tab keeps where it went (Filed To + Home ID): that link is what
 * Undo and the ticks in "See this list" use. Learned moves (item → pile) are kept in the script
 * property VERA_LIST_PILES. The draft is kept on the device, not here.
 *
 * Routes (all owner-only): GET lists · POST list_file, list_undo, list_tick, list_clear, list_keep.
 * Lists stay out of the morning email, Ahead and Flags.
 */

var LISTS_TAB_ = 'Lists';
var LS_HEADERS_ = ['List ID', 'Item ID', 'Title', 'Item', 'Note', 'Date', 'Pile', 'Status', 'Filed To', 'Home', 'Home ID', 'By', 'Added Date', 'Done Date', 'Updated', 'Kept'];
var LS_COL_ = { list: 0, item: 1, title: 2, text: 3, note: 4, date: 5, pile: 6, status: 7, filedTo: 8, home: 9, homeId: 10, by: 11, added: 12, done: 13, updated: 14, kept: 15 };
var LS_LEARN_KEY_ = 'VERA_LIST_PILES';

// ---- QlRules (Quick list, #281) — SHARED VERBATIM by Lists.js and docs/app.js ----
// Pure: the list's rules. The browser sorts as you type; the server learns with the same key.
var LS_PILES_ = ['buy', 'errand', 'trip', 'pack', 'keep'];
// Each pile's homes, the first is the default. 'project' means a new project named after the list,
// or an existing one picked on the sort screen.
var LS_HOMES_ = { buy: ['shopping', 'note', 'loose'], errand: ['tasks', 'project', 'note', 'loose'], trip: ['triplist', 'tasks', 'note'],
  pack: ['packing', 'note'], keep: ['note', 'loose'] };
var LS_HOME_NAMES_ = { shopping: 'Shopping', tasks: 'My Tasks', project: 'a project', triplist: 'the trip list', packing: 'packing', note: 'Notes', loose: 'Lists', mylist: 'Lists' };
var LS_DAYS_ = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
var LS_DAY_WORDS_ = ['sun', 'sunday', 'mon', 'monday', 'tue', 'tues', 'tuesday', 'wed', 'wednesday', 'thu', 'thur', 'thurs', 'thursday', 'fri', 'friday', 'sat', 'saturday'];
function lsIsoAdd_(iso, n) { var d = new Date(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10) + n); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
// The coming day by that name, today included; 'today' and 'tomorrow' too. '' when it isn't one.
function lsDay_(word, todayIso) {
  var w = String(word || '').toLowerCase().replace(/\.$/, '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(todayIso || ''))) return '';
  if (w === 'today') return todayIso;
  if (w === 'tomorrow') return lsIsoAdd_(todayIso, 1);
  if (LS_DAY_WORDS_.indexOf(w) === -1) return '';
  var k = LS_DAYS_.indexOf(w.slice(0, 3));
  var now = new Date(+todayIso.slice(0, 4), +todayIso.slice(5, 7) - 1, +todayIso.slice(8, 10)).getDay();
  return lsIsoAdd_(todayIso, (k - now + 7) % 7);
}
// Lines, commas and semicolons split items; bullets, numbers and checkboxes are stripped; " – note" goes
// with the last item on its line; a trailing day ("call the vet Fri") is that item's date.
function lsParse_(text, todayIso) {
  var out = [];
  String(text || '').split(/\r?\n/).forEach(function(line) {
    var s = line.replace(/^\s*(?:[-*•·▪◦]|\d+[.)]|\[\s*[xX✓]?\s*\]|[☐☑✓✔])\s*/, '').trim();
    if (!s) return;
    var note = '', m = s.match(/^(.*?)\s+[–—-]\s+(.+)$/);
    if (m) { s = m[1].trim(); note = m[2].trim(); }
    var parts = s.split(/[,;]/).map(function(x) { return x.trim(); }).filter(Boolean);
    parts.forEach(function(p, i) {
      var date = '', d = p.match(/\s+(today|tomorrow|[a-z]{3,9}\.?)$/i);
      if (d) { var iso = lsDay_(d[1], todayIso); if (iso) { date = iso; p = p.slice(0, d.index).trim(); } }
      if (p) out.push({ text: p.slice(0, 200), note: i === parts.length - 1 ? note.slice(0, 300) : '', date: date });
    });
  });
  return out;
}
// The key a learned move is kept under: lower case, single spaces, no trailing dot.
function lsKey_(text) { return String(text || '').toLowerCase().replace(/\s+/g, ' ').replace(/[.!]+$/, '').trim().slice(0, 80); }
function lsTripKey_(t) { return t.startDate + '|' + t.label; }
// Dated trips that start within `days` (today included), soonest first.
function lsSoonTrips_(trips, todayIso, days) {
  var last = lsIsoAdd_(todayIso, days);
  return (trips || []).filter(function(t) { return t && t.label && /^\d{4}-\d{2}-\d{2}/.test(String(t.startDate || '')) && t.startDate >= todayIso && t.startDate <= last; })
    .sort(function(a, b) { return a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0; });
}
var LS_ERRAND_RE_ = /^(pick up|drop off|return|call|email|book|schedule|pay|cancel|renew|fix|send|ask|mail|get the car|take)\b/;
var LS_BUY_RE_ = /\b(milk|eggs|bread|beef|chicken|sunscreen|bulbs?|towels|soap|filters|vitamins?|shampoo|dryer sheets|coffee|batteries|toothpaste)\b/;
var LS_QTY_RE_ = /\b\d+(\.\d+)?\s?(lb|lbs|oz|kg|pack|packs|gallons?|dozen|bottles?|cans?|boxes?)\b|\bx\s?\d+\b/;
var LS_PACK_RE_ = /\b(chargers?|adapters?|swimsuits?|sunglasses|passports?|toiletries|headphones)\b/;
// The pile an item goes in. ctx: { learned: {key: pile}, trips: [{label, startDate}], today, packed: [lower-case names],
// known: [lower-case shopping names] }. → { pile, tripKey, trip }
function lsGuess_(text, ctx) {
  ctx = ctx || {};
  var l = lsKey_(text), today = ctx.today || '', soon30 = today ? lsSoonTrips_(ctx.trips, today, 30) : [], soon21 = today ? lsSoonTrips_(ctx.trips, today, 21) : [];
  var named = soon30.filter(function(t) { return l.indexOf(String(t.label).toLowerCase()) !== -1 || String(t.label).toLowerCase().split(/[^a-z0-9]+/).some(function(w) { return w.length > 3 && new RegExp('\\b' + w + '\\b').test(l); }); })[0];
  var trip = named || (/\b(trip|flight)\b/.test(l) ? soon30[0] : null) || null;
  var res = function(pile, t) { return { pile: pile, tripKey: t ? lsTripKey_(t) : '', trip: t ? t.label : '' }; };
  var learned = (ctx.learned || {})[l];
  if (learned && LS_PILES_.indexOf(learned) !== -1) {
    var lt = learned === 'trip' ? trip || soon30[0] : learned === 'pack' ? soon21[0] : null;
    if ((learned !== 'trip' && learned !== 'pack') || lt) return res(learned, lt);
  }
  if (trip) return res('trip', trip);
  if (LS_ERRAND_RE_.test(l)) return res('errand');
  if (/^(buy|get)\b/.test(l) || LS_QTY_RE_.test(l) || LS_BUY_RE_.test(l) || (ctx.known || []).indexOf(l) !== -1) return res('buy');
  if (soon21.length && (LS_PACK_RE_.test(l) || (ctx.packed || []).indexOf(l) !== -1)) return res('pack', soon21[0]);
  return res('keep');
}
// A pile's name on the sort screen.
function lsPileName_(pile, trip) { return { buy: 'Buy', errand: 'Errands', trip: 'Before ' + (trip || 'the trip'), pack: 'Pack' + (trip ? ' for ' + trip : ''), keep: 'Keep' }[pile] || 'Keep'; }
// "Filed: 3 to Shopping, 2 to My Tasks, 1 to Notes" from [{home}], in the order homes first appear.
function lsSummary_(rows) {
  var order = [], n = {};
  (rows || []).forEach(function(r) { var h = r.home; if (!n[h]) { n[h] = 0; order.push(h); } n[h]++; });
  return order.length ? 'Filed: ' + order.map(function(h) { return n[h] + ' to ' + (LS_HOME_NAMES_[h] || h); }).join(', ') : 'Nothing to file.';
}
// ---- /QlRules ----

// ---- the sheet ---------------------------------------------------------------------------------

function lsToday_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function lsSheet_() { return tiSchema_(ensureSheet(getSpreadsheet(), LISTS_TAB_, LS_HEADERS_), LS_HEADERS_); }
function lsIso_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var s = String(v || '').trim(); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '';
}
/** Every row, with its sheet row number. */
function lsRows_() {
  var sh = getSpreadsheet().getSheetByName(LISTS_TAB_);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, LS_HEADERS_.length).getValues().map(function(r, i) {
    return { row: i + 2, list: String(r[0] || ''), id: String(r[1] || ''), title: String(r[2] || ''), text: String(r[3] || ''), note: String(r[4] || ''),
      date: lsIso_(r[5]), pile: String(r[6] || ''), status: String(r[7] || ''), filedTo: String(r[8] || ''), home: String(r[9] || ''), homeId: String(r[10] || ''),
      by: lsIso_(r[11]), added: lsIso_(r[12]), done: lsIso_(r[13]), updated: lsIso_(r[14]), kept: String(r[15] || '') === 'yes' };
  }).filter(function(r) { return r.list; });
}

/** Pure: lists for Home. A list leaves 7 days after its last item is done; a loose list untouched
 *  for 7 days asks once ("File it, keep it, or clear it?") unless it was kept. */
function lsGroup_(rows, todayIso) {
  var by = {}, order = [];
  (rows || []).forEach(function(r) {
    if (!by[r.list]) { by[r.list] = { id: r.list, title: r.title, by: r.by, added: r.added, updated: r.updated, kept: r.kept, items: [] }; order.push(r.list); }
    var g = by[r.list];
    if (r.updated > g.updated) g.updated = r.updated;
    if (r.kept) g.kept = true;
    g.items.push({ id: r.id, text: r.text, note: r.note, date: r.date, pile: r.pile, status: r.status, filedTo: r.filedTo, home: r.home, done: r.status === 'done' });
  });
  var weekAgo = lsIsoAdd_(todayIso, -7);
  return order.map(function(k) {
    var g = by[k], open = g.items.filter(function(i) { return !i.done; });
    g.count = g.items.length; g.open = open.length;
    g.loose = g.items.some(function(i) { return i.home === 'loose'; });
    g.allDone = !open.length;
    g.ask = g.loose && !g.allDone && !g.kept && !!g.updated && g.updated <= weekAgo;
    g.hide = g.allDone && !!g.updated && g.updated <= weekAgo;
    return g;
  }).filter(function(g) { return !g.hide; }).sort(function(a, b) { return a.added < b.added ? 1 : a.added > b.added ? -1 : 0; });
}

/** The moves VERA learned: {key: pile}. */
function lsLearned_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty(LS_LEARN_KEY_) || '{}') || {}; } catch (e) { return {}; }
}
/** Pure: the learned map with these moves added, newest kept, at most 300. */
function lsLearn_(map, moves) {
  var out = {}, keys = Object.keys(map || {});
  (moves || []).forEach(function(m) { var k = lsKey_(m && m.text); if (k && LS_PILES_.indexOf(m.pile) !== -1) { delete map[k]; keys = keys.filter(function(x) { return x !== k; }); keys.push(k); map[k] = m.pile; } });
  keys.slice(-300).forEach(function(k) { out[k] = map[k]; });
  return out;
}

// ---- routes ------------------------------------------------------------------------------------

/** GET lists: the lists for Home, plus what the browser needs to sort (learned moves, packed before). */
function webLists_() {
  var refused = peopleOwnerOnly_(); if (refused) return refused;
  var packed = [];
  try {
    var seen = {};
    (typeof pkAllRows_ === 'function' ? pkAllRows_() : []).forEach(function(r) { var k = lsKey_(r.item); if (k && !seen[k]) { seen[k] = 1; packed.push(k); } });
  } catch (e) { Logger.log('lists packed: ' + e.message); }
  return { ok: true, lists: lsGroup_(lsRows_(), lsToday_()), learned: lsLearned_(), packed: packed.slice(0, 600) };
}

/** The usual store for an item, else the general list, else the first. */
function lsStore_(stores, text) {
  return (typeof rlUsualList_ === 'function' ? rlUsualList_(stores, text) : null)
    || stores.filter(function(x) { return /^(general|any|anything|misc|other|groceries)$/i.test(String(x.storeName || '').trim()); })[0] || stores[0];
}

/**
 * POST list_file {title, by, items:[{text, note, date, pile, tripKey, trip}], homes:{pile: home}, project:{id} , learn:[{text, pile}]}
 * Files each item into its pile's home and keeps a row for it. → { ok, listId, summary, filed:[{text, home, filedTo}] }
 */
function webListFile_(body) {
  var refused = peopleOwnerOnly_(); if (refused) return refused;
  var b = body || {}, items = Array.isArray(b.items) ? b.items : [];
  var title = String(b.title || '').trim().slice(0, 120), by = lsIso_(b.by), homes = b.homes || {}, today = lsToday_();
  items = items.map(function(i) { return { text: String((i && i.text) || '').trim().slice(0, 200), note: String((i && i.note) || '').trim().slice(0, 300), date: lsIso_(i && i.date),
    pile: LS_PILES_.indexOf(i && i.pile) !== -1 ? i.pile : 'keep', tripKey: String((i && i.tripKey) || ''), trip: String((i && i.trip) || '') }; }).filter(function(i) { return i.text; });
  if (!items.length) return { ok: false, error: 'Write at least one item first.' };
  if (!title) title = 'List · ' + items[0].text.slice(0, 40);
  return veraLocked_(function() {
    var listId = veraNewId_('LIST'), rows = [], stores = null, notes = {}, project = null;
    if (b.learn && b.learn.length) {
      try { PropertiesService.getScriptProperties().setProperty(LS_LEARN_KEY_, JSON.stringify(lsLearn_(lsLearned_(), b.learn))); } catch (e) { Logger.log('list learn: ' + e.message); }
    }
    items.forEach(function(it, n) {
      var opts = LS_HOMES_[it.pile], home = opts.indexOf(homes[it.pile]) !== -1 ? homes[it.pile] : opts[0];
      if ((home === 'triplist' || home === 'packing') && !it.tripKey) home = 'note';
      var r = { text: it.text, note: it.note, date: it.date, pile: it.pile, home: home, filedTo: '', homeId: '', status: home === 'loose' ? 'open' : 'filed' };
      var due = it.date || by;
      try {
        if (home === 'shopping') {
          stores = stores || getShoppingList_();
          if (!stores.length) { r.home = 'loose'; r.status = 'open'; r.filedTo = 'Loose list (no shopping list set up)'; }
          else {
            var s = lsStore_(stores, it.text), a = addShoppingItem_(s.tabId, it.text + (it.note ? ' (' + it.note + ')' : ''));
            r.filedTo = 'Shopping · ' + s.storeName + (a && a.duplicate ? ' (already there)' : ''); r.homeId = (a && a.duplicate ? 'dup|' : '') + s.tabId + '|' + (a && a.text || it.text);
          }
        } else if (home === 'tasks') {
          var t = webAddTask_({ parameter: { task: it.text, dueDate: due, notes: (it.note ? it.note + ' · ' : '') + 'From the list “' + title + '”' } });
          r.homeId = String((t && t.id) || ''); r.filedTo = 'My Tasks' + (due ? ' · due ' + due : '');
        } else if (home === 'triplist') {
          var tl = webTripListAdd_({ parameter: { tripKey: it.tripKey, item: it.text, part: 'before', byDate: due, note: it.note, source: 'typed' } });
          if (!tl || tl.ok === false) throw new Error((tl && tl.error) || 'The trip list didn’t take it.');
          r.homeId = tl.item.id; r.filedTo = (it.trip || 'Trip') + ' trip list';
        } else if (home === 'packing') {
          var pk = webPkAdd_({ tripKey: it.tripKey, person: 'shared', category: 'General', item: it.text });
          if (!pk || pk.ok === false) throw new Error((pk && pk.error) || 'Packing didn’t take it.');
          r.homeId = pk.id; r.filedTo = (it.trip || 'Trip') + ' packing';
        } else if (home === 'project') {
          project = project || lsProjectFor_(b.project, title);
          r.homeId = project.id + '|' + it.text; r.filedTo = 'Project · ' + project.name;
          project.lines.push(it.text);
        } else if (home === 'note') {
          notes[it.pile] = notes[it.pile] || { lines: [], rows: [] };
          notes[it.pile].lines.push('- ' + it.text + (it.note ? ' – ' + it.note : '') + (it.date ? ' (' + it.date + ')' : ''));
          notes[it.pile].rows.push(r); r.filedTo = 'Notes · ' + title;
        } else { r.filedTo = 'Loose list'; }
      } catch (e) { Logger.log('list_file ' + home + ': ' + e.message); r.home = 'loose'; r.status = 'open'; r.homeId = ''; r.filedTo = 'Loose list (couldn’t file it: ' + e.message + ')'; }
      r.id = listId + '-' + (n + 1);
      rows.push(r);
    });
    // One note per pile, tagged #list; one new project (or one append) for the project pile.
    Object.keys(notes).forEach(function(p) {
      var nid = ntAdd_({ title: title + (Object.keys(notes).length > 1 ? ' · ' + lsPileName_(p, '') : ''), content: notes[p].lines.join('\n'), tags: 'list' });
      notes[p].rows.forEach(function(r) { r.homeId = nid; });
    });
    // The loose pile becomes a Just me list in Life › Lists (MyLists.js, #284): no more lists on Home.
    var loose = rows.filter(function(r) { return r.home === 'loose'; });
    if (loose.length && typeof mlFromQuickList_ === 'function') {
      try {
        var ml = mlFromQuickList_(title, loose.map(function(r) { return { text: r.text, note: r.note, date: r.date }; }));
        loose.forEach(function(r, i) { r.home = 'mylist'; r.status = 'filed'; r.homeId = ml.ids[i] || ''; r.filedTo = 'Lists · ' + title; });
      } catch (e) { Logger.log('list_file mylist: ' + e.message); }
    }
    if (project && project.lines.length) {
      if (project.isNew) { var made = createProject_(project.name, project.lines, 'Ahmed', 'From the list “' + title + '”'); project.id = made.projectId; rows.forEach(function(r) { if (r.home === 'project') r.homeId = made.projectId + '|' + r.text + '|new'; }); }
      else webAppendProjectTasks_({ projectId: project.id, tasks: project.lines.map(function(l) { return { task: l }; }) });
    }
    var sh = lsSheet_(), start = sh.getLastRow() + 1;
    sh.getRange(start, 6, rows.length, 1).setNumberFormat('@'); sh.getRange(start, 12, rows.length, 1).setNumberFormat('@');
    sh.getRange(start, 1, rows.length, LS_HEADERS_.length).setValues(rows.map(function(r) {
      return [listId, r.id, title, r.text, r.note, r.date, r.pile, r.status, r.filedTo, r.home, r.homeId, by, today, '', today, ''];
    }));
    lsTidy_(sh, today);
    return { ok: true, listId: listId, title: title, summary: lsSummary_(rows), filed: rows.map(function(r) { return { id: r.id, text: r.text, home: r.home, filedTo: r.filedTo }; }) };
  });
}

/** The project a list's project pile goes to: an existing one by id, else a new one named after the list. */
function lsProjectFor_(p, title) {
  var id = String((p && p.id) || '').trim();
  if (id) {
    var found = (getProjects_() || []).filter(function(x) { return x.projectId === id; })[0];
    if (found) return { id: id, name: found.projectName, lines: [], isNew: false };
  }
  return { id: '', name: title, lines: [], isNew: true };
}

/** Rows of lists done more than 30 days ago go. */
function lsTidy_(sh, today) {
  var cut = lsIsoAdd_(today, -30), rows = lsRows_(), lists = {};
  rows.forEach(function(r) { var g = lists[r.list] = lists[r.list] || { open: 0, last: '' }; if (r.status !== 'done') g.open++; else if (r.done > g.last) g.last = r.done; });
  rows.slice().reverse().forEach(function(r) { var g = lists[r.list]; if (!g.open && g.last && g.last <= cut) sh.deleteRow(r.row); });
}

/** Finds a shopping item's place by its text: {tabId, index, done} or null. */
function lsShopFind_(homeId) {
  var p = String(homeId || '').replace(/^dup\|/, '').split('|'), tabId = p[0], text = p.slice(1).join('|').toLowerCase();
  var s = (getShoppingList_() || []).filter(function(x) { return x.tabId === tabId; })[0];
  var it = s && (s.items || []).filter(function(i) { return String(i.text || '').trim().toLowerCase() === text; })[0];
  return it ? { tabId: tabId, index: it.index, done: !!it.done } : null;
}
/** Project rows by id and task (the last match first). */
function lsProjectRows_(projectId, text) {
  var sh = getSpreadsheet().getSheetByName(TABS.PROJECTS);
  if (!sh || sh.getLastRow() < 2) return { sheet: sh, rows: [] };
  var data = sh.getRange(2, 1, sh.getLastRow() - 1, PROJECT_HEADERS.length).getValues(), out = [];
  data.forEach(function(r, i) { if (String(r[PROJ_COL.ID]).trim() === projectId && (text == null || String(r[PROJ_COL.TASK] || '').trim() === text)) out.push(i + 2); });
  return { sheet: sh, rows: out.reverse() };
}

/** POST list_undo {listId}: takes back exactly what list_file did, then the list's rows. */
function webListUndo_(body) {
  var refused = peopleOwnerOnly_(); if (refused) return refused;
  var id = String((body || {}).listId || '').trim();
  if (!id) return { ok: false, error: 'Nothing to undo.' };
  return veraLocked_(function() {
    var rows = lsRows_().filter(function(r) { return r.list === id; }), gone = {}, errors = [];
    if (!rows.length) return { ok: false, error: 'That list is already gone.' };
    rows.forEach(function(r) {
      try {
        if (r.home === 'shopping' && r.homeId && !/^dup\|/.test(r.homeId)) { var f = lsShopFind_(r.homeId); if (f) deleteShoppingItem_(f.tabId, f.index); }
        else if (r.home === 'tasks' && r.homeId) webDeleteTask_(r.homeId);
        else if (r.home === 'mylist' && r.homeId && typeof webMyListRemove_ === 'function') webMyListRemove_({ id: r.homeId });
        else if (r.home === 'triplist' && r.homeId) tlRemove_(r.homeId);
        else if (r.home === 'packing' && r.homeId) webDeletePackingItem_({ parameter: { id: r.homeId } });
        else if (r.home === 'note' && r.homeId && !gone[r.homeId]) { gone[r.homeId] = 1; var n = ntFind_(r.homeId); n.table.removeRow(n.note.rowIndex); }
        else if (r.home === 'project' && r.homeId) {
          var p = r.homeId.split('|'), isNew = p[2] === 'new', key = p[0];
          if (isNew && gone[key]) return;
          gone[key] = 1;
          var pr = lsProjectRows_(key, isNew ? null : p[1]);
          (isNew ? pr.rows : pr.rows.slice(0, 1)).forEach(function(rn) { pr.sheet.deleteRow(rn); });
        }
      } catch (e) { errors.push(r.text + ': ' + e.message); }
    });
    var sh = lsSheet_();
    rows.slice().reverse().forEach(function(r) { sh.deleteRow(r.row); });
    return errors.length ? { ok: true, partial: true, error: 'Some items couldn’t be taken back: ' + errors.join('; ') } : { ok: true };
  });
}

/** POST list_tick {itemId, done}: ticks the item here and in its real home (Shopping, Tasks, the trip list,
 *  packing, the project). Unticking only changes the list. */
function webListTick_(body) {
  var refused = peopleOwnerOnly_(); if (refused) return refused;
  var b = body || {}, id = String(b.itemId || '').trim(), done = b.done !== false && String(b.done) !== 'false';
  return veraLocked_(function() {
    var r = lsRows_().filter(function(x) { return x.id === id; })[0];
    if (!r) return { ok: false, error: 'That item isn’t on the list any more.' };
    if (done && r.status !== 'done') {
      if (r.home === 'shopping' && r.homeId) { var f = lsShopFind_(r.homeId); if (f && !f.done) toggleShoppingItem_(f.tabId, f.index); }
      else if (r.home === 'tasks' && r.homeId) webCompleteTask_(r.homeId);
      else if (r.home === 'mylist' && r.homeId && typeof webMyListTick_ === 'function') webMyListTick_({ id: r.homeId, done: true });
      else if (r.home === 'triplist' && r.homeId) webTripListUpdate_({ parameter: { id: r.homeId, done: 'true' } });
      else if (r.home === 'packing' && r.homeId) webPkStatus_({ id: r.homeId, status: 'bag', by: 'Ahmed' });
      else if (r.home === 'project' && r.homeId) { var p = r.homeId.split('|'), pr = lsProjectRows_(p[0], p[1]); if (pr.rows[0]) setProjectTaskStatus_(pr.sheet, pr.rows[0], 'Done'); }
    }
    var today = lsToday_(), sh = lsSheet_(), status = done ? 'done' : (r.home === 'loose' ? 'open' : 'filed');
    sh.getRange(r.row, LS_COL_.status + 1).setValue(status);
    sh.getRange(r.row, LS_COL_.done + 1).setValue(done ? today : '');
    lsTouch_(sh, r.list, today);
    return { ok: true, itemId: id, done: done };
  });
}
function lsTouch_(sh, listId, today) {
  lsRows_().forEach(function(x) { if (x.list === listId) sh.getRange(x.row, LS_COL_.updated + 1).setValue(today); });
}

/** POST list_clear {listId}: the list leaves Home; what was filed stays where it went. */
function webListClear_(body) {
  var refused = peopleOwnerOnly_(); if (refused) return refused;
  var id = String((body || {}).listId || '').trim();
  return veraLocked_(function() {
    var rows = lsRows_().filter(function(r) { return r.list === id; });
    if (!rows.length) return { ok: false, error: 'That list is already gone.' };
    var sh = lsSheet_(); rows.slice().reverse().forEach(function(r) { sh.deleteRow(r.row); });
    return { ok: true };
  });
}

/** POST list_keep {listId}: keep a loose list; VERA won't ask about it again. */
function webListKeep_(body) {
  var refused = peopleOwnerOnly_(); if (refused) return refused;
  var id = String((body || {}).listId || '').trim();
  return veraLocked_(function() {
    var rows = lsRows_().filter(function(r) { return r.list === id; });
    if (!rows.length) return { ok: false, error: 'That list is already gone.' };
    var sh = lsSheet_(), today = lsToday_();
    rows.forEach(function(r) { sh.getRange(r.row, LS_COL_.kept + 1).setValue('yes'); sh.getRange(r.row, LS_COL_.updated + 1).setValue(today); });
    return { ok: true };
  });
}
