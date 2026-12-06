// ============================================================
// VERA — TripList.js
// The trip list: per-trip to-dos ("Before we go": get a visa, buy an adapter) and
// stops with no set time ("While we're there": a chocolate shop, an errand in Porto).
//
// Each item is stored once, on the Trip List tab. It also shows up in only a few places:
//   - the owner's Tasks, for a "before" item THEY added with a by-date: one Task per item,
//     tagged in its Notes, its due date kept at the by-date; ticking either side ticks both
//     (webCompleteTask_ calls tlTaskDone_; tripListSync_ catches anything else nightly);
//   - Victoria's lite Today (Needs you), for her own dated "before" items, 3 days ahead;
//   - the pre-trip briefing (open items) and the travel-day briefing (that city's stops).
// Never a flag, never an alert of its own, never anything after the trip.
// ============================================================

var TL_TASK_TAG_ = 'VERA trip list:';   // in a Task's Notes, then the item's ID
var TL_PARTS_ = ['before', 'while'];
var TL_SOURCES_ = ['typed', 'chat', 'discover'];
var TL_SOON_DAYS_ = 3;                  // lite Today shows a dated item this many days ahead
var TL_COL_ = { id: 0, tripKey: 1, part: 2, item: 3, byDate: 4, city: 5, note: 6, link: 7, status: 8,
  doneDate: 9, doneBy: 10, addedBy: 11, source: 12, addedDate: 13, taskId: 14, tripId: 15 };

// ---- pure ------------------------------------------------------------------------

/** Pure: before / while; anything else is while (a stop is the usual thing to jot down). */
function tlPart_(v) { var s = String(v || '').trim().toLowerCase(); return TL_PARTS_.indexOf(s) !== -1 ? s : 'while'; }

/** Pure: a by-date as 'YYYY-MM-DD', or '' (fmt turns a Date cell into ISO). */
function tlIso_(v, fmt) {
  if (v instanceof Date) return fmt ? fmt(v) : '';
  var s = String(v == null ? '' : v).trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}

/** Pure: a link is blank or an http(s) address. */
function tlLinkOk_(v) { var s = String(v || '').trim(); return !s || /^https?:\/\/\S+$/i.test(s); }

/** Pure: a sheet row → an item. */
function tlRowToItem_(r, fmt) {
  var c = TL_COL_;
  return { id: String(r[c.id] || '').trim(), tripKey: String(r[c.tripKey] || '').trim(), part: tlPart_(r[c.part]),
    item: String(r[c.item] || '').trim(), byDate: tlIso_(r[c.byDate], fmt), city: String(r[c.city] || '').trim(),
    note: String(r[c.note] || '').trim(), link: String(r[c.link] || '').trim(),
    done: String(r[c.status] || '').trim().toLowerCase() === 'done', doneDate: tlIso_(r[c.doneDate], fmt),
    doneBy: String(r[c.doneBy] || '').trim(), addedBy: String(r[c.addedBy] || '').trim(),
    source: TL_SOURCES_.indexOf(String(r[c.source] || '').trim()) !== -1 ? String(r[c.source]).trim() : 'typed',
    addedDate: tlIso_(r[c.addedDate], fmt), taskId: String(r[c.taskId] || '').trim() };
}

/** Pure: the order the card shows: before first (dated soonest first, then undated), then while (by city, then as added). */
function tlSorted_(items) {
  return (items || []).slice().sort(function(a, b) {
    if (a.part !== b.part) return a.part === 'before' ? -1 : 1;
    if (a.part === 'before') {
      if (!!a.byDate !== !!b.byDate) return a.byDate ? -1 : 1;
      if (a.byDate !== b.byDate) return a.byDate < b.byDate ? -1 : 1;
    } else if (a.city !== b.city) {
      if (!a.city || !b.city) return a.city ? -1 : 1;
      return a.city < b.city ? -1 : 1;
    }
    return (a.addedDate || '') < (b.addedDate || '') ? -1 : (a.addedDate || '') > (b.addedDate || '') ? 1 : (a.id < b.id ? -1 : 1);
  });
}

/** Pure: whether a Task should mirror this item: an open "before" item with a by-date, added by the owner. */
function tlWantsTask_(it, ownerName) {
  return !!it && !it.done && it.part === 'before' && !!it.byDate && it.taskId !== '-' &&
    String(it.addedBy || '').toLowerCase() === String(ownerName || '').toLowerCase();
}

/** Pure: a city name loosely: case, accents and the local spelling's common endings set aside (Lisboa = Lisbon). */
function tlCityKey_(s) {
  var k = String(s || '').toLowerCase().normalize ? String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '') : String(s || '').toLowerCase();
  k = k.replace(/[^a-z]/g, '');
  var ALIAS = { lisboa: 'lisbon', roma: 'rome', firenze: 'florence', venezia: 'venice', milano: 'milan', napoli: 'naples', praha: 'prague', wien: 'vienna',
    munchen: 'munich', koln: 'cologne', bruxelles: 'brussels', brussel: 'brussels', sevilla: 'seville', kobenhavn: 'copenhagen', athina: 'athens', moskva: 'moscow' };
  return ALIAS[k] || k;
}

/** Pure: same city? */
function tlSameCity_(a, b) { var x = tlCityKey_(a), y = tlCityKey_(b); return !!x && x === y; }

/**
 * Pure: the travel-day briefing's stops for a day: open "while" items in that city, plus the
 * open no-city ones on the trip's first day only. → [item]
 */
function tlStopsFor_(items, city, isFirstDay) {
  return (items || []).filter(function(it) {
    if (it.done || it.part !== 'while') return false;
    return it.city ? tlSameCity_(it.city, city) : !!isFirstDay;
  });
}

/** Pure: Victoria's Today: her open "before" items with a by-date within N days (or past). */
function tlDueFor_(items, name, todayIso, days) {
  var limit = tlAddDays_(todayIso, days == null ? TL_SOON_DAYS_ : days);
  return (items || []).filter(function(it) {
    return !it.done && it.part === 'before' && it.byDate && it.byDate <= limit &&
      String(it.addedBy || '').toLowerCase() === String(name || '').toLowerCase();
  }).sort(function(a, b) { return a.byDate < b.byDate ? -1 : a.byDate > b.byDate ? 1 : 0; });
}

function tlAddDays_(iso, n) { var p = String(iso).split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n)); return d.toISOString().slice(0, 10); }

/** Pure: a trip key → the trip's name ("2027-03-14|Lisbon & Porto" → "Lisbon & Porto"). */
function tlTripLabel_(tripKey) { var p = String(tripKey || '').split('|'); return (p.length > 1 ? p.slice(1).join('|') : p[0]).replace(/^(Vacation|Work|Trip):\s*/i, '').trim(); }

var TL_MONTHS_ = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };

/**
 * Pure: a chat line → {item, part, byDate, city, trip} or null.
 * "add chocolate shop in Chiado to the Lisbon trip list", "put get visa on the trip list by March 1",
 * "trip list: buy adapter before we go". trip is the words naming the trip ('' = the next trip).
 * todayIso sets the year of a "by March 1" (the next one on or after today).
 */
function tlParseChat_(text, todayIso) {
  var s = String(text || '').trim().replace(/[.!]+$/, '');
  var m = s.match(/^(?:please\s+)?(?:add|put|save|jot)\s+(.+)\s+(?:to|on|onto)\s+(?:the\s+|our\s+|my\s+)?(.*?)\s*trip(?:'s)?\s+list\b\s*(.*)$/i);
  var what = '', trip = '', rest = '';
  if (m) { what = m[1]; trip = m[2]; rest = m[3]; }
  else if ((m = s.match(/^trip\s+list\s*[:\-]\s*(.+)$/i))) { what = m[1]; }
  else return null;
  var all = (what + ' ' + rest).trim(), part = 'while', byDate = '';
  if (/\bbefore\s+we\s+(?:go|leave)\b/i.test(all)) { part = 'before'; all = all.replace(/,?\s*\bbefore\s+we\s+(?:go|leave)\b/i, ' '); }
  var d = all.match(/,?\s*\bby\s+(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b|,?\s*\bby\s+(\d{4}-\d{2}-\d{2})\b/i);
  if (d) {
    if (d[3]) byDate = d[3];
    else {
      var y = Number(String(todayIso).slice(0, 4)), mo = TL_MONTHS_[d[1].toLowerCase()], day = Number(d[2]);
      var iso = function(yy) { return yy + '-' + ('0' + mo).slice(-2) + '-' + ('0' + day).slice(-2); };
      byDate = iso(y) < String(todayIso) ? iso(y + 1) : iso(y);
    }
    part = 'before'; all = all.replace(d[0], ' ');
  }
  trip = String(trip || '').replace(/^(the|our|my)\s+/i, '').trim();
  var item = all.replace(/\s+/g, ' ').trim();
  if (!item) return null;
  return { item: item.charAt(0).toUpperCase() + item.slice(1), part: part, byDate: byDate, city: '', trip: trip };
}

/** Pure: the trip a chat line means: the first upcoming or current trip whose name holds the words, else the next one. */
function tlPickTrip_(trips, words, todayIso) {
  var live = (trips || []).filter(function(t) { return (t.endDate || t.startDate || '') >= todayIso; })
    .sort(function(a, b) { return (a.startDate || '') < (b.startDate || '') ? -1 : 1; });
  var w = String(words || '').toLowerCase().trim();
  if (!w) return live[0] || null;
  return live.filter(function(t) { return String(t.label || t.tripKey || '').toLowerCase().indexOf(w) !== -1; })[0] || null;
}

/** Pure: a city a chat item names, from the trip's cities ("chocolate shop in Lisbon" → Lisbon). */
function tlCityIn_(item, cities) {
  var s = ' ' + String(item || '').toLowerCase() + ' ';
  return (cities || []).filter(function(c) { return c && new RegExp('\\b' + String(c).toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').test(s); })[0] || '';
}

// ---- the sheet -------------------------------------------------------------------

function tlTz_() { return Session.getScriptTimeZone(); }
function tlToday_() { return Utilities.formatDate(new Date(), tlTz_(), 'yyyy-MM-dd'); }
function tlFmt_() { var tz = tlTz_(); return function(v) { try { return Utilities.formatDate(new Date(v), tz, 'yyyy-MM-dd'); } catch (e) { return ''; } }; }

function tlSheet_() { return ensureSheet(getSpreadsheet(), TABS.TRIP_LIST, TRIP_LIST_HEADERS); }

function tlAllRows_(sheet) {
  if (!sheet || sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, TRIP_LIST_HEADERS.length).getValues();
}

/** All items, each with its sheet row. tripKey (optional) keeps one trip's. */
function tlRead_(tripKey) {
  var sheet = getSpreadsheet().getSheetByName(TABS.TRIP_LIST), fmt = tlFmt_();
  return tlAllRows_(sheet).map(function(r, i) { var it = tlRowToItem_(r, fmt); it.row = i + 2; it.tripIdCell = String(r[TL_COL_.tripId] || '').trim(); return it; })
    .filter(function(it) { return it.id && (!tripKey || tripRowIs_(it.tripKey, it.tripIdCell, tripKey)); });
}

/** The person asking: the signed-in one, else the owner (chat, Slack, the nightly run). */
function tlWho_() {
  try { if (typeof _veraWho_ !== 'undefined' && _veraWho_ && _veraWho_.name) return { name: _veraWho_.name, owner: !!_veraWho_.owner }; } catch (e) {}
  return { name: tlOwnerName_(), owner: true };
}

function tlOwnerName_() {
  try { var o = peopleWithOwner_().people.filter(function(p) { return p.owner; })[0]; if (o && o.name) return o.name; } catch (e) {}
  return 'Ahmed';
}

function tlLocked_(fn) { return typeof veraLocked_ === 'function' ? veraLocked_(fn) : fn(); }

/** Writes one item back to its row (the columns from Part to Task ID). */
function tlWrite_(sheet, it) {
  sheet.getRange(it.row, TL_COL_.part + 1, 1, TL_COL_.taskId - TL_COL_.part + 1).setValues([[it.part, it.item, it.byDate, it.city, it.note, it.link,
    it.done ? 'done' : 'open', it.doneDate || '', it.doneBy || '', it.addedBy || '', it.source || 'typed', it.addedDate || '', it.taskId || '']]);
}

// ---- the owner's Tasks -----------------------------------------------------------

/** The Task row (1-based) holding an item's tag, or 0. */
function tlFindTask_(rows, itemId) {
  var tag = TL_TASK_TAG_ + itemId;
  for (var i = 0; i < rows.length; i++) if (String(rows[i][6] || '').indexOf(tag) !== -1) return i + 2;
  return 0;
}

/**
 * Keeps an item's Task in step: made when it should be there and isn't, its text and due date
 * kept, closed when the item is done, deleted when the item is. Returns the item's new taskId.
 * A Task deleted by hand is not made again (taskId '-').
 */
function tlSyncTask_(it, ownerName, opts) {
  opts = opts || {};
  var sheet = getSpreadsheet().getSheetByName(TABS.TASKS);
  if (!sheet) return it.taskId;
  var last = sheet.getLastRow(), rows = last >= 2 ? sheet.getRange(2, 1, last - 1, TASK_HEADERS.length).getValues() : [];
  var row = tlFindTask_(rows, it.id), today = tlToday_();
  // TASK_HEADERS: ID | Task | Added Date | Due Date | Status | Recurring | Notes | Flagged | Completed
  if (opts.deleted) { if (row && String(rows[row - 2][4]).trim() === 'Open') sheet.deleteRow(row); return ''; }
  if (row) {
    var r = rows[row - 2], open = String(r[4]).trim() === 'Open';
    if (it.done && open) { sheet.getRange(row, 5).setValue('Done'); sheet.getRange(row, 9).setValue(today); }
    else if (!it.done && !tlWantsTask_(it, ownerName) && open) { sheet.deleteRow(row); return ''; }
    else if (!it.done && !open && opts.reopen && tlWantsTask_(it, ownerName)) {   // un-ticked on the trip: its Task opens again
      sheet.getRange(row, 5).setValue('Open'); sheet.getRange(row, 9).setValue('');
      if (it.byDate) sheet.getRange(row, 4).setValue(it.byDate);
    }
    else if (open) {
      var text = '✈️ ' + it.item + ' (' + tlTripLabel_(it.tripKey) + ')';
      if (String(r[1]) !== text) sheet.getRange(row, 2).setValue(text);
      var due = r[3] instanceof Date ? Utilities.formatDate(r[3], tlTz_(), 'yyyy-MM-dd') : String(r[3] || '');
      if (it.byDate && due !== it.byDate) sheet.getRange(row, 4).setValue(it.byDate);
    }
    return String(r[0]);
  }
  if (it.taskId && it.taskId !== '-' && !opts.fresh) return '-';   // it had a Task, and someone deleted it: leave it gone
  if (!tlWantsTask_(it, ownerName)) return it.taskId === '-' ? '-' : '';
  return tlLocked_(function() {
    var id = taskNextId_(sheet, Utilities.formatDate(new Date(), tlTz_(), 'yyyyMMdd'));
    sheet.getRange(sheet.getLastRow() + 1, 1, 1, TASK_HEADERS.length).setValues([[id, '✈️ ' + it.item + ' (' + tlTripLabel_(it.tripKey) + ')', today, it.byDate, 'Open', '',
      TL_TASK_TAG_ + it.id + ' (from the ' + tlTripLabel_(it.tripKey) + ' trip list; ticking either one ticks both)', '', '']]);
    return id;
  });
}

/** Called when a Task is checked off: its trip list item is ticked too. notes: the Task's Notes. */
function tlTaskDone_(notes) {
  var m = String(notes || '').match(/VERA trip list:(\S+)/);
  if (!m) return false;
  var sheet = getSpreadsheet().getSheetByName(TABS.TRIP_LIST);
  if (!sheet) return false;
  return tlLocked_(function() {
    var it = tlRead_('').filter(function(x) { return x.id === m[1]; })[0];
    if (!it || it.done) return false;
    it.done = true; it.doneDate = tlToday_(); it.doneBy = tlWho_().name;
    tlWrite_(sheet, it);
    return true;
  });
}

// ---- endpoints -------------------------------------------------------------------

function tlOut_(it) {
  return { id: it.id, part: it.part, item: it.item, byDate: it.byDate, city: it.city, note: it.note, link: it.link, done: it.done,
    doneDate: it.doneDate, doneBy: it.doneBy, addedBy: it.addedBy, source: it.source, addedDate: it.addedDate, task: !!it.taskId && it.taskId !== '-' };
}

/** GET trip_list — tripKey → {items (in card order), me, owner}. */
function webTripList_(e) {
  var tripKey = String(((e && e.parameter) || {}).tripKey || '').trim();
  if (!tripKey) return { ok: false, error: 'tripKey required' };
  var who = tlWho_();
  return { ok: true, items: tlSorted_(tlRead_(tripKey)).map(tlOut_), me: who.name, owner: who.owner };
}

/** GET trip_list_add — tripKey, item, part (before/while), byDate, city, note, link, source. */
function webTripListAdd_(e) {
  var p = (e && e.parameter) || {};
  var tripKey = tripKeyForWrite_(String(p.tripKey || '').trim()), item = String(p.item || '').trim().slice(0, 200);
  if (!tripKey || !item) return { ok: false, error: 'tripKey and item required' };
  if (!tlLinkOk_(p.link)) return { ok: false, error: 'A link has to start with http:// or https://' };
  var part = tlPart_(p.part), who = tlWho_();
  var it = { id: veraNewId_('TL'), tripKey: tripKey, part: part, item: item, byDate: part === 'before' ? tlIso_(p.byDate) : '',
    city: part === 'while' ? String(p.city || '').trim().slice(0, 60) : '', note: String(p.note || '').trim().slice(0, 300), link: String(p.link || '').trim(),
    done: false, doneDate: '', doneBy: '', addedBy: who.name, source: TL_SOURCES_.indexOf(p.source) !== -1 ? p.source : 'typed', addedDate: tlToday_(), taskId: '' };
  var sheet = tlSheet_();
  tlLocked_(function() {
    it.row = sheet.getLastRow() + 1;
    sheet.getRange(it.row, 5).setNumberFormat('@');   // By Date stays text
    sheet.getRange(it.row, 1, 1, TRIP_LIST_HEADERS.length).setValues([[it.id, tripKey, it.part, it.item, it.byDate, it.city, it.note, it.link, 'open', '', '', it.addedBy,
      it.source, it.addedDate, '', (typeof tripIdCell_ === 'function' ? tripIdCell_(tripKey) : '')]]);
  });
  if (who.owner) {
    try { var tid = tlSyncTask_(it, who.name, { fresh: true }); if (tid) { it.taskId = tid; sheet.getRange(it.row, TL_COL_.taskId + 1).setValue(tid); } }
    catch (err) { Logger.log('trip_list_add task: ' + err.message); }
  }
  return { ok: true, item: tlOut_(it) };
}

/** GET trip_list_update — id plus any of done (true/false), item, part, byDate, city, note, link. */
function webTripListUpdate_(e) {
  var p = (e && e.parameter) || {}, id = String(p.id || '').trim();
  if (!id) return { ok: false, error: 'id required' };
  if (p.link !== undefined && !tlLinkOk_(p.link)) return { ok: false, error: 'A link has to start with http:// or https://' };
  var sheet = getSpreadsheet().getSheetByName(TABS.TRIP_LIST);
  if (!sheet) return { ok: false, error: 'not found' };
  var who = tlWho_(), owner = tlOwnerName_();
  var it = tlLocked_(function() {
    var x = tlRead_('').filter(function(y) { return y.id === id; })[0];
    if (!x) return null;
    if (p.item !== undefined && String(p.item).trim()) x.item = String(p.item).trim().slice(0, 200);
    if (p.part !== undefined) x.part = tlPart_(p.part);
    if (p.byDate !== undefined) x.byDate = tlIso_(p.byDate);
    if (p.city !== undefined) x.city = String(p.city).trim().slice(0, 60);
    if (p.note !== undefined) x.note = String(p.note).trim().slice(0, 300);
    if (p.link !== undefined) x.link = String(p.link).trim();
    if (x.part === 'while') x.byDate = ''; else x.city = '';
    if (p.done !== undefined) {
      var done = String(p.done) === 'true';
      if (done && !x.done) { x.done = true; x.doneDate = tlToday_(); x.doneBy = who.name; }
      if (!done && x.done) { x.done = false; x.doneDate = ''; x.doneBy = ''; }
    }
    tlWrite_(sheet, x);
    return x;
  });
  if (!it) return { ok: false, error: 'not found' };
  try {
    var tid = tlSyncTask_(it, owner, { fresh: !it.taskId, reopen: String(p.done) === 'false' });
    if (tid !== it.taskId) { it.taskId = tid; sheet.getRange(it.row, TL_COL_.taskId + 1).setValue(tid); }
  } catch (err) { Logger.log('trip_list_update task: ' + err.message); }
  return { ok: true, item: tlOut_(it) };
}

/** Removes an item's row (and its open Task). */
function tlRemove_(id) {
  var sheet = getSpreadsheet().getSheetByName(TABS.TRIP_LIST);
  if (!sheet) return null;
  return tlLocked_(function() {
    var it = tlRead_('').filter(function(x) { return x.id === id; })[0];
    if (!it) return null;
    try { tlSyncTask_(it, tlOwnerName_(), { deleted: true }); } catch (err) { Logger.log('trip_list delete task: ' + err.message); }
    sheet.deleteRow(it.row);
    return it;
  });
}

/** GET trip_list_delete — id. */
function webTripListDelete_(e) {
  var id = String(((e && e.parameter) || {}).id || '').trim();
  if (!id) return { ok: false, error: 'id required' };
  return tlRemove_(id) ? { ok: true } : { ok: false, error: 'not found' };
}

/** GET trip_list_to_agenda — id, date (YYYY-MM-DD), startTime (HH:mm, optional): it becomes an Agenda item and leaves the list. */
function webTripListToAgenda_(e) {
  var p = (e && e.parameter) || {}, id = String(p.id || '').trim(), date = tlIso_(p.date);
  if (!id || !date) return { ok: false, error: 'id and date required' };
  var it = tlRead_('').filter(function(x) { return x.id === id; })[0];
  if (!it) return { ok: false, error: 'not found' };
  var notes = [it.note, it.link].filter(Boolean).join(' · ');
  var r = webAddItineraryItem_({ parameter: { tripKey: it.tripKey, title: it.item, type: 'manual', date: date,
    startTime: /^\d{1,2}:\d{2}$/.test(String(p.startTime || '').trim()) ? String(p.startTime).trim() : '', location: it.city, notes: notes } });
  tlRemove_(id);
  return { ok: true, itineraryId: r && r.id };
}

/** GET trip_list_to_packing — id: a "to buy" packing item for the person asking. The list item stays. */
function webTripListToPacking_(e) {
  var id = String(((e && e.parameter) || {}).id || '').trim();
  if (!id) return { ok: false, error: 'id required' };
  var it = tlRead_('').filter(function(x) { return x.id === id; })[0];
  if (!it) return { ok: false, error: 'not found' };
  var what = it.item.replace(/^(buy|get|pick up|order)\s+(a\s+|an\s+|some\s+)?/i, '');
  what = what.charAt(0).toUpperCase() + what.slice(1);
  var r = webAddPackingItem_({ parameter: { tripKey: it.tripKey, person: tlWho_().name, category: 'Other', item: what } });
  try {
    var sheet = getSpreadsheet().getSheetByName(TABS.PACKING_ITEMS), rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
    for (var i = rows.length - 1; i >= 0; i--) if (String(rows[i][0]) === r.id) { sheet.getRange(i + 2, 9).setValue('to buy'); sheet.getRange(i + 2, 7).setValue('trip list'); break; }
  } catch (err) { Logger.log('trip_list_to_packing status: ' + err.message); }
  return { ok: true, packingId: r.id, item: what };
}

/** GET trip_list_due — the asker's own dated "before" items due within 3 days or late, across trips (lite Today). */
function webTripListDue_() {
  var who = tlWho_();
  var items = tlDueFor_(tlRead_(''), who.name, tlToday_(), TL_SOON_DAYS_);
  return { ok: true, items: items.map(function(it) { var o = tlOut_(it); o.trip = tlTripLabel_(it.tripKey); o.tripKey = it.tripKey; return o; }) };
}

/**
 * GET trip_list_save_rec — recId: a Discover suggestion saved as a "While we're there" stop (its
 * city from its address, its link kept), and the suggestion marked saved. → {ok, item}
 */
function webTripListSaveRec_(e) {
  var id = String(((e && e.parameter) || {}).recId || '').trim();
  if (!id) return { ok: false, error: 'recId required' };
  var sheet = getSpreadsheet().getSheetByName(TABS.TRIP_RECOMMENDATIONS);
  if (!sheet || sheet.getLastRow() < 2) return { ok: false, error: 'not found' };
  var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, TRIP_RECS_HEADERS.length).getValues();
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (String(r[0]).trim() !== id) continue;
    // TRIP_RECS_HEADERS: ID | Trip Key | Suggested Date | Type | Title | Description | Rationale | Price Range | Link | Status | Source | Generated At | Address | Trip ID
    var tripKey = String(r[1] || '').trim(), address = String(r[12] || ''), city = '';
    try { city = tlCityIn_(address, tlTripCities_(tripKey)); } catch (err) {}
    if (!city) { var parts = address.split(',').map(function(s) { return s.replace(/\d+[-\d]*/g, '').trim(); }).filter(Boolean); city = parts.length >= 2 ? parts[parts.length - 2] : ''; }
    var link = String(r[8] || '').trim();
    var out = webTripListAdd_({ parameter: { tripKey: tripKey, item: String(r[4] || '').trim(), part: 'while', city: city,
      note: String(r[7] || '').trim(), link: /^https?:\/\//i.test(link) ? link : '', source: 'discover' } });
    if (out.ok) sheet.getRange(i + 2, 10).setValue('saved');   // col 10 = Status
    return out;
  }
  return { ok: false, error: 'not found' };
}

// ---- for the briefings and chat ---------------------------------------------------

/** Open items of a trip, in card order. */
function tlOpenFor_(tripKey) { return tlSorted_(tlRead_(tripKey).filter(function(it) { return !it.done; })); }

/** Pre-trip briefing: the open "before" items (and undated stops), as text lines. → [string] */
function tlBriefingLines_(tripKey) {
  var owner = tlOwnerName_();
  return tlOpenFor_(tripKey).filter(function(it) { return it.part === 'before'; }).map(function(it) {
    return it.item + (it.byDate ? ' (by ' + it.byDate + ')' : '') + (it.addedBy && it.addedBy.toLowerCase() !== owner.toLowerCase() ? ' — ' + it.addedBy : '');
  });
}

/** Travel-day briefing: today's stops in this city (no-city ones on day 1). → [string] */
function tlStopsLines_(tripKey, city, isFirstDay) {
  return tlStopsFor_(tlOpenFor_(tripKey), city, isFirstDay).map(function(it) { return it.item; });
}

/**
 * Pure: which of the stops' cities a day is in, read from that day's places (tonight's stay's
 * address, the day's item locations): a comma part or a word that is the city. → city or ''.
 */
function tlCityOfDay_(items, texts) {
  var keys = {};
  (texts || []).forEach(function(t) {
    String(t || '').split(/[,·\n]/).forEach(function(part) {
      keys[tlCityKey_(part.replace(/\d+/g, ''))] = 1;
      part.split(/\s+/).forEach(function(w) { keys[tlCityKey_(w)] = 1; });
    });
  });
  var hit = (items || []).filter(function(it) { return it.part === 'while' && !it.done && it.city && keys[tlCityKey_(it.city)]; })[0];
  return hit ? hit.city : '';
}

/** Travel-day briefing: {city, stops} for a day. texts: the day's places; isFirstDay: the trip's first day. */
function tlDayStops_(tripKey, texts, isFirstDay) {
  var open = tlOpenFor_(tripKey), city = tlCityOfDay_(open, texts);
  return { city: city, stops: tlStopsFor_(open, city, isFirstDay).map(function(it) { return it.item; }) };
}

/** The travel-day email's section: "On your list in Lisbon". data: {city, stops}. */
function buildTravelTripListSection_(data) {
  if (!data || !data.stops || !data.stops.length) return '';
  var esc = typeof escapeHtml_ === 'function' ? escapeHtml_ : function(s) { return String(s); };
  return '<p style="margin:0 0 10px;font-size:11px;font-weight:700;color:#1565c0;letter-spacing:1.5px;text-transform:uppercase;">✅ On your list' +
    (data.city ? ' in ' + esc(data.city) : '') + '</p>' +
    data.stops.map(function(s) { return '<p style="margin:0 0 4px;font-size:13px;color:#333;">• ' + esc(s) + '</p>'; }).join('');
}

/** Chat: "add chocolate shop to the Lisbon trip list". → reply text, or '' when the line isn't one. */
function tlChatAdd_(text) {
  var today = tlToday_(), c = tlParseChat_(text, today);
  if (!c) return '';
  var trips = [];
  try {
    trips = (getUpcomingTravel_(readPTOConfig_()) || []).filter(function(t) { return !t.isExtendedFamily; })
      .map(function(t) { return { tripKey: t.startDate + '|' + t.label, label: t.label, startDate: t.startDate, endDate: t.endDate }; });
  } catch (e) { Logger.log('tlChatAdd_ trips: ' + e.message); }
  var t = tlPickTrip_(trips, c.trip, today);
  if (!t) return c.trip ? 'I couldn’t find an upcoming trip called “' + c.trip + '”. Nothing added.' : 'There’s no upcoming trip to add it to. Nothing added.';
  if (c.part === 'while') {
    var cities = [];
    try { cities = tlTripCities_(t.tripKey); } catch (e) {}
    c.city = tlCityIn_(c.item, cities) || tlCityIn_(c.trip, cities);
  }
  var r = webTripListAdd_({ parameter: { tripKey: t.tripKey, item: c.item, part: c.part, byDate: c.byDate, city: c.city, source: 'chat' } });
  if (!r.ok) return 'Couldn’t add it: ' + r.error;
  return 'Added to ' + tlTripLabel_(t.tripKey) + ' · ' + (c.part === 'before' ? 'Before we go' + (c.byDate ? ' · by ' + c.byDate : '') : 'While we’re there' + (c.city ? ' · ' + c.city : '')) + '.' +
    (r.item.task ? ' It’s in your Tasks too.' : '');
}

/** The cities a trip stays in, from its hotel rows' locations ("Rua X 12, 1100 Lisboa, Portugal" → Lisboa). */
function tlTripCities_(tripKey) {
  var sheet = getSpreadsheet().getSheetByName(TABS.ITINERARY);
  if (!sheet || sheet.getLastRow() < 2) return [];
  var out = [];
  sheet.getRange(2, 1, sheet.getLastRow() - 1, ITINERARY_HEADERS.length).getValues().forEach(function(r) {
    if (!tripRowIs_(r[1], r[ITINERARY_HEADERS.length - 1], tripKey) || !/hotel|stay|lodging|airbnb/i.test(String(r[2]))) return;
    var parts = String(r[7] || '').split(',').map(function(s) { return s.replace(/\d+[-\d]*/g, '').trim(); }).filter(Boolean);
    var city = parts.length >= 2 ? parts[parts.length - 2] : parts[0] || '';
    if (city && !out.some(function(c) { return tlSameCity_(c, city); })) out.push(city);
  });
  return out;
}

// ---- nightly ----------------------------------------------------------------------

/**
 * Nightly: each item and its Task agree. A Task ticked elsewhere (Slack, chat) ticks the item;
 * a ticked item closes its Task; a moved by-date moves the due date; a missing Task is made
 * for the owner's dated items (unless it was deleted by hand).
 */
function tripListSync_() {
  var sheet = getSpreadsheet().getSheetByName(TABS.TRIP_LIST), tasks = getSpreadsheet().getSheetByName(TABS.TASKS);
  if (!sheet || !tasks) return { skipped: 'no tab' };
  var owner = tlOwnerName_(), today = tlToday_(), ticked = 0, synced = 0;
  var last = tasks.getLastRow(), trows = last >= 2 ? tasks.getRange(2, 1, last - 1, TASK_HEADERS.length).getValues() : [];
  tlRead_('').forEach(function(it) {
    try {
      var row = tlFindTask_(trows, it.id);
      if (row && !it.done && String(trows[row - 2][4]).trim() === 'Done') {
        it.done = true; it.doneDate = today; it.doneBy = owner; tlWrite_(sheet, it); ticked++;
        return;
      }
      var before = it.taskId, tid = tlSyncTask_(it, owner, { fresh: !it.taskId });
      if (tid !== before) { sheet.getRange(it.row, TL_COL_.taskId + 1).setValue(tid); synced++; }
    } catch (err) { Logger.log('tripListSync_ ' + it.id + ': ' + err.message); }
  });
  return { ticked: ticked, synced: synced };
}
