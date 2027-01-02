// ============================================================
// VERA — FlagsTasks.js
// The Flags and Tasks tabs' newer actions: automatic flags, snooze to a date,
// a task made from a flag, and tasks done this week.
// ============================================================
//
// Two kinds of flag:
//   - one-off flags (writeFlags, appendExactKeyFlags_): a key is written once,
//     ever, so Resolve sticks;
//   - automatic flags, kept by a nightly check through upsertKeyedFlags_ (Code.js).
//     The check reopens a resolved one while its cause is still there, so Resolve
//     by hand doesn't last. These are refused Resolve and say what clears them.
//
// A task made from a flag keeps the flag's ID in the Tasks tab's "Flagged" column.
// Checking it off resolves a one-off flag; an automatic flag is left to its check.
// "Completed" (the Tasks tab's last column) is the day a task was checked off, for
// the "Done this week" list.
//
// Pure helpers first, then the routes.
// ============================================================

// Every prefix a nightly check keeps through upsertKeyedFlags_, and what clears it.
// test_flagstasks.js checks every upsertKeyedFlags_ call site has its prefix here.
var AUTO_FLAG_KINDS_ = [
  { prefix: 'AGENT_HEALTH|',     clears: 'Clears on the agent’s next good run.' },
  { prefix: 'ARIA|',             clears: 'Clears once ARIA’s next run no longer reports it.' },
  { prefix: 'warranty_expiry_',  clears: 'Clears once the warranty date is updated or has passed.' },
  { prefix: 'FAMPLAN|',          clears: 'Clears once it’s done in Health › Family Planning.' },
  { prefix: 'HSAFSA|',           clears: 'Clears once it’s settled in Finances › FSA & HSA.' },
  { prefix: 'UPKEEP|',           clears: 'Clears once the chore is logged as done.' },
  { prefix: 'MYTRIP|',           clears: 'Clears once the trip is sorted in Travel › Trips.' },
  { prefix: 'TRIPINFO|',         clears: 'Clears once you answer or mark it Not needed.' },
  { prefix: 'CLASH-',            clears: 'Clears once one side moves, or it’s done.' },
  { prefix: 'APPTNAME|',         clears: 'Clears once it’s renamed, or marked not a doctor visit.' },   // ApptTitles.js (#295)
  { prefix: 'TODOEV|',           clears: 'Clears once it’s made a task, or marked not a to-do.' },   // TodoEvents.js (#304)
  { prefix: 'YEARLY|',           clears: 'Clears once every step on that list is done or skipped (System › Yearly steps).' },   // YearlySteps.js (#311)
  { prefix: 'AIDRILL|',          clears: 'Clears once this month’s AI-off drill runs, or a re-test passes (System › Checks › Tests).' },   // AiDrill.js (#267)
  { prefix: 'APPSVER|',          clears: 'Clears once a release or the Sunday check counts fewer than 180 Apps Script versions (clear old ones in the editor’s Project History).' },   // DeployHeadroom.js (#315)
  { prefix: 'MOVE|',             clears: 'Clears once every line on the move checklist is ticked.' },   // MoveChecklist.js (#291)
  { prefix: 'TRIPTELL|',         clears: 'Clears when ticked (here or on the trip) or once the trip ends.' },   // TripTell.js
  { prefix: 'LADDER|',           clears: 'Clears once the ladder shows the new job (Career › Employers › Update the ladder).' },   // Employers.js
  { prefix: 'REACHOUT|',         clears: 'Clears the next day (the night run raises only today’s misses).' },   // ReachOut.js
  { prefix: 'RAMADAN|ZAKAT|',    clears: 'Clears once “Paid it” logs it, or Eid comes.' },   // Ramadan.js (#302)
  { prefix: 'MOVE-',             clears: 'Clears once the session or the other event moves, or the day passes.' },   // Movement.js (#307)
  { prefix: 'ONHAND|',           clears: 'Clears as you tick each food used; Resolve means they’re all used.' },
  { prefix: 'MEALPREP|',         clears: 'Clears once the prep is done.' },
  { prefix: 'PPURCH|',           clears: 'Clears once the purchase is made or dropped.' },
  { prefix: 'PROJECT|',          clears: 'Clears once the project moves on.' },
  { prefix: 'vehicle_renewal_',  clears: 'Clears once the new date is saved on the vehicle’s card.' },
  { prefix: 'vehicle_miles_',    clears: 'Clears once the miles are updated.' },
  { prefix: 'trip_decision_',    clears: 'Clears once you choose between the options.' },
  { prefix: 'trip_premise_',     clears: 'Clears once the trip’s plan is confirmed.' },
  { prefix: 'FLIGHTCHG|',        clears: 'Clears once the itinerary matches the airline’s time.' },
  { prefix: 'PTOPLAN|READY|',    clears: 'Clears once every break in the plan is accepted or skipped.' },
  { prefix: 'PTOPLAN|USE|',      clears: 'Clears once the time is booked on the work calendar, or the year ends.' },
  { prefix: 'PTOPLAN|REQ|',      clears: 'Clears once the PTO shows on the work calendar.' },
  { prefix: 'PTOPLAN|',          clears: 'Clears once the PTO plan no longer needs it.' },
  { prefix: 'POINTS|EXP|',       clears: 'Clears once the expiry date moves (any activity resets it) or passes.' },
  { prefix: 'POINTS|STATUS|',    clears: 'Clears once the renewal date passes or moves.' },
  { prefix: 'POINTS|',           clears: 'Clears once the points no longer need it.' },
  { prefix: 'CARDFEE|',          clears: 'Clears once the fee month passes.' },
  { prefix: 'no_gift_',          clears: 'Clears once a gift idea is added for them, or the day passes.' },
  { prefix: 'home_service_overdue_', clears: 'Clears once the service is logged as done.' },
  { prefix: 'rx_refill_',        clears: 'Clears once the refill is marked in Health › Prescriptions.' },
  { prefix: 'SEASON|',           clears: 'Clears once the season has passed; resolve it when you’ve checked what you still have.' },
  { prefix: 'TECH|',             clears: 'Clears once the date is updated on the item in Home Front › Warranties & Service, or has passed.' },
  { prefix: 'EYES|',             clears: 'Clears once a new prescription or a contacts order is saved in Health › Care › Eyes.' },
  { prefix: 'WILLAHOME|',        clears: 'Clears on its own: a renovation once it’s done or back under 90% of its budget in WILLA, a rate reset once the date passes.' },
  { prefix: 'NBALERT|',          clears: 'Clears once the alert is over (the weather alert expires, the email is older than 2 days, the hauler’s page no longer says it). Switch alerts in Home Front › Neighborhood › Alerts.' },
  { prefix: 'GC|',               clears: 'Clears once the card is used up, given, its balance or date changes, or the date passes (Home Front › Savings › Gift cards).' },
  { prefix: 'AR|',               clears: 'Clears once the parking confirmation email arrives, you choose Uber or Dropped off, or the flight and the reservation match again (trip summary › Getting to the airport).' },
  { prefix: 'DRIVE|',            clears: 'Clears once a test save to Drive works again and every upload folder is back (System › Checks › Checks › Drive saving).' },
  { prefix: 'SUB|',              clears: 'Clears once the date passes, or the subscription is changed in Home Front › Subscriptions.' },
  { prefix: 'IDCHECK|',          clears: 'Clears once the tab has no duplicate IDs (Fix in System › Checks › ID check).' },
  { prefix: 'tax_late_',         clears: 'Clears once the document is marked received in Finances › Tax.' },
];

/** Pure: the automatic kind a flag key belongs to ({prefix, clears}), or null for a one-off flag. */
function flagAutoOf_(key) {
  var k = String(key == null ? '' : key).trim();
  if (!k) return null;
  for (var i = 0; i < AUTO_FLAG_KINDS_.length; i++) if (k.indexOf(AUTO_FLAG_KINDS_[i].prefix) === 0) return AUTO_FLAG_KINDS_[i];
  return null;
}

/** Pure: 'yyyy-MM-dd' + n days. */
function ftAddDays_(iso, n) {
  var d = new Date(String(iso) + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Pure: the day a snooze ends. until: 'yyyy-MM-dd', tomorrow at the earliest and a
 * year out at most; else days (1–365, default 2). → { ok, until } or { ok:false, error }.
 */
function flagSnoozeUntil_(until, days, todayIso) {
  var u = String(until == null ? '' : until).trim();
  if (u) {
    var t = /^\d{4}-\d{2}-\d{2}$/.test(u) ? Date.parse(u + 'T00:00:00Z') : NaN;
    if (isNaN(t) || new Date(t).toISOString().slice(0, 10) !== u) return { ok: false, error: 'until must be a date (yyyy-MM-dd)' };
    if (u <= todayIso) return { ok: false, error: 'Pick a day after today' };
    if (u > ftAddDays_(todayIso, 365)) return { ok: false, error: 'Pick a day within a year' };
    return { ok: true, until: u };
  }
  var n = parseInt(days, 10);
  if (!(n >= 1)) n = 2;
  return { ok: true, until: ftAddDays_(todayIso, Math.min(n, 365)) };
}

/**
 * Pure: tasks checked off in the last `days` days (today included), newest first.
 * rows: the Tasks tab's data rows in TASK_HEADERS order. → [{id, task, completed}]
 */
function tasksDoneRecent_(rows, todayIso, days, completedCol) {
  var from = ftAddDays_(todayIso, -((days || 7) - 1));
  var DONE = ['done', 'complete', 'completed'];
  var out = [];
  (rows || []).forEach(function(r, i) {
    var text = String(r[1] == null ? '' : r[1]).trim();
    if (!text || DONE.indexOf(String(r[4] || '').trim().toLowerCase()) === -1) return;
    var c = r[completedCol];
    var iso = c instanceof Date && !isNaN(c.getTime()) ? Utilities.formatDate(c, Session.getScriptTimeZone(), 'yyyy-MM-dd') : String(c == null ? '' : c).trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || iso < from || iso > todayIso) return;
    out.push({ id: String(r[0] || '').trim() || ('TASK-R' + (i + 2)), task: text, completed: iso });
  });
  return out.sort(function(a, b) { return a.completed < b.completed ? 1 : a.completed > b.completed ? -1 : 0; });
}

/**
 * The next task ID for a day: TASK-yyyyMMdd-NN, one past the highest NN already used
 * that day. Counting that day's rows instead (as before) repeated an ID once a row was
 * deleted or two writers counted at once, and two rows with one ID meant checking off
 * one task marked the other. Callers hold veraLocked_ from here to the write.
 */
function taskNextId_(sheet, dateKey) {
  var ids = sheet && sheet.getLastRow() >= 2 ? sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues() : [];
  return veraNextSeqId_('TASK-' + dateKey + '-', ids, 2);
}

function ftToday_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function ftCompletedCol_() { return TASK_HEADERS.indexOf('Completed') + 1; }     // 1-based
function ftFlaggedCol_() { return TASK_HEADERS.indexOf('Flagged') + 1; }

/** The Tasks tab's "Completed" header cell, labelled when blank (an older tab). */
function ftCompletedHeader_(sheet) {
  var col = ftCompletedCol_();
  try { if (!String(sheet.getRange(1, col).getValue() || '').trim()) sheet.getRange(1, col).setValue('Completed'); } catch (e) {}
}

/** Every flag by ID: {flag, resolved, auto, key}. One read. */
function ftFlagIndex_() {
  var out = {};
  var sh = getSpreadsheet().getSheetByName(TABS.FLAGS);
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 10).getValues().forEach(function(r) {
    var id = String(r[0] || '').trim();
    if (id) out[id] = { flag: String(r[3] || ''), resolved: String(r[8]).toLowerCase() === 'yes', key: String(r[9] || '').trim(), auto: !!flagAutoOf_(r[9]) };
  });
  return out;
}

/**
 * GET flag_to_task — id (a flag) [, task, dueDate] → a task linked to the flag.
 * The text defaults to the flag's, the due date to the flag's Due. A flag that
 * already has an open task gets that one back, not a second.
 */
function webFlagToTask_(p) {
  p = p || {};
  var found;
  try { found = findFlagRow_(p.id); } catch (e) { return { ok: false, error: e.message }; }
  var row = found.sheet.getRange(found.rowNum, 1, 1, FLAG_HEADERS.length).getValues()[0];
  var flagId = String(row[0]).trim();
  return veraLocked_(function() {
    var sheet = getSpreadsheet().getSheetByName(TABS.TASKS);
    if (!sheet) return { ok: false, error: 'Tasks sheet not found' };
    var fCol = ftFlaggedCol_();
    if (sheet.getLastRow() >= 2) {
      var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, TASK_HEADERS.length).getValues();
      for (var i = 0; i < rows.length; i++) {
        var open = ['done', 'complete', 'completed', 'cancelled', 'canceled'].indexOf(String(rows[i][4] || '').trim().toLowerCase()) === -1;
        if (open && String(rows[i][fCol - 1] || '').trim() === flagId) return { ok: true, id: String(rows[i][0]).trim(), existing: true };
      }
    }
    var text = String(p.task || '').trim() || String(row[3] || '').trim();
    if (!text) return { ok: false, error: 'The flag has no text' };
    var due = String(p.dueDate || '').trim() || flagDueCell_(row[11]);
    if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) return { ok: false, error: 'dueDate must be yyyy-MM-dd' };
    var tz = Session.getScriptTimeZone(), now = new Date();
    var id = taskNextId_(sheet, Utilities.formatDate(now, tz, 'yyyyMMdd'));
    // TASK_HEADERS: ID | Task | Added Date | Due Date | Status | Recurring | Notes | Flagged | Completed
    sheet.getRange(sheet.getLastRow() + 1, 1, 1, TASK_HEADERS.length).setValues([[id, text, Utilities.formatDate(now, tz, 'yyyy-MM-dd'), due, 'Open', '', '', flagId, '']]);
    return { ok: true, id: id, created: true };
  });
}

/** Pure: the Ideas category for a flag's Source (its own word when Ideas has it, else General). */
var FT_IDEA_CATS_ = ['Home', 'Finance', 'Health', 'Career', 'Travel'];
function ftIdeaCategory_(source) {
  var s = String(source || '').trim().toLowerCase();
  for (var i = 0; i < FT_IDEA_CATS_.length; i++) if (s.indexOf(FT_IDEA_CATS_[i].toLowerCase()) === 0) return FT_IDEA_CATS_[i];
  return 'General';
}

/**
 * GET flag_to_idea — id → the flag kept in Ideas, then resolved: it was a thought, not a job.
 * Once only: an idea that already says "from flag <ID>" is returned as it is.
 * → {ok, id, created|existing, resolved}
 */
function webFlagToIdea_(p) {
  p = p || {};
  var found;
  try { found = findFlagRow_(p.id); } catch (e) { return { ok: false, error: e.message }; }
  var row = found.sheet.getRange(found.rowNum, 1, 1, FLAG_HEADERS.length).getValues()[0];
  var flagId = String(row[0]).trim();
  var mark = 'from flag ' + flagId;
  return veraLocked_(function() {
    var sheet = getSpreadsheet().getSheetByName(TABS.IDEAS);
    if (!sheet) return { ok: false, error: 'Ideas tab not found' };
    var id = '', existing = false;
    if (sheet.getLastRow() >= 2) {
      var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, IDEA_HEADERS.length).getValues();
      for (var i = 0; i < rows.length; i++) if (String(rows[i][5] || '').indexOf(mark + ',') !== -1 || String(rows[i][5] || '').indexOf(mark + ')') !== -1) { id = String(rows[i][0]).trim(); existing = true; break; }
    }
    if (!id) {
      var text = String(row[3] || '').trim();
      if (!text) return { ok: false, error: 'The flag has no text' };
      var day = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
      var reason = String(row[4] || '').trim();
      id = ideaAppend_(text, ftIdeaCategory_(row[2]), '', (reason ? reason + ' ' : '') + '(' + mark + ', ' + day + ')');
    }
    found.sheet.getRange(found.rowNum, 9).setValue('Yes');   // Resolved: it's kept, so it leaves the list
    return existing ? { ok: true, id: id, existing: true, resolved: true } : { ok: true, id: id, created: true, resolved: true };
  });
}

// ---- A flag's Task: one item, one place (one notification per item) -----------------------------

/** Pure: does the text name this title in quotes ('…', "…", ‘…’, “…”), ignoring case? */
var FT_QUOTES_ = [["'", "'"], ['"', '"'], ['\u2018', '\u2019'], ['\u201C', '\u201D']];
function ftNames_(text, title) {
  var s = String(text || '').toLowerCase(), t = String(title || '').trim().toLowerCase();
  if (t.length < 4) return false;
  return FT_QUOTES_.some(function(q) { return s.indexOf(q[0] + t + q[1]) !== -1; });
}

/**
 * Pure: the Task a flag is about, or null. tasks: [{id, title, due, done, completed, flagged}].
 * Made from the flag (Flagged = its ID) wins; otherwise one Task whose title the flag names in
 * quotes, ignoring case. A Task done more than 30 days before today doesn't count; a repeating Task
 * links its open copy; a name that matches two different Tasks, or two open ones, links neither
 * (better no link than the wrong one).
 */
function ftLinkTask_(flag, tasks, todayIso) {
  if (!flag || !tasks || !tasks.length) return null;
  var id = String(flag.id || '').trim(), pick = function(t) { return { id: t.id, title: t.title, due: t.due || '', done: !!t.done }; };
  var cutoff = todayIso ? ftAddDays_(todayIso, -30) : '';
  var live = tasks.filter(function(t) { return !t.done || !cutoff || !t.completed || t.completed >= cutoff; });
  var made = live.filter(function(t) { return id && String(t.flagged || '').trim() === id; });
  if (made.length) return pick(made.filter(function(t) { return !t.done; })[0] || made[0]);
  var text = String(flag.flag || '') + ' ' + String(flag.reason || '');
  var hits = live.filter(function(t) { return ftNames_(text, t.title); });
  if (!hits.length) return null;
  var open = hits.filter(function(t) { return !t.done; });
  var titles = {}; hits.forEach(function(t) { titles[String(t.title).trim().toLowerCase()] = 1; });
  if (Object.keys(titles).length > 1 || open.length > 1) return null;   // two different Tasks, or two open copies: ambiguous
  return pick(open.length ? open[0] : hits[0]);   // a repeating Task's open copy, else the latest done one
}

/** The Tasks tab as [{id, title, due, done, completed, flagged}] for ftLinkTask_. */
function ftTaskIndex_() {
  var sheet = getSpreadsheet().getSheetByName(TABS.TASKS);
  if (!sheet || sheet.getLastRow() < 2) return [];
  var fmt = function(v) { if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd'); var s = String(v || '').trim(); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : s; };
  var fCol = ftFlaggedCol_(), cCol = ftCompletedCol_();
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, TASK_HEADERS.length).getValues().filter(function(r) { return String(r[0] || '').trim(); }).map(function(r) {
    var st = String(r[4] || '').trim().toLowerCase();
    return { id: String(r[0]).trim(), title: String(r[1] || '').trim(), due: fmt(r[3]), done: ['done', 'complete', 'completed', 'cancelled', 'canceled'].indexOf(st) !== -1,
      completed: fmt(r[cCol - 1]), flagged: String(r[fCol - 1] || '').trim() };
  });
}

/** Pure: is this open Task (from getOpenTasks) already covered by one of these flag rows (Flags tab rows)? */
function ftCoveredByFlag_(task, flagRows) {
  if (!task) return false;
  var fid = String(task.flagId || '').trim();
  return (flagRows || []).some(function(r) {
    if (!r) return false;
    if (fid && String(r[0] || '').trim() === fid) return true;
    return ftNames_(String(r[3] || '') + ' ' + String(r[4] || ''), task.task);
  });
}

/**
 * After a Task is ticked: the open one-off flags that name it in quotes are resolved too, so a flag
 * and its Task close together wherever you tick it. Automatic flags are left for their own check.
 * → number resolved.
 */
function ftSettleNamedFlags_(title) {
  var t = String(title || '').trim().toLowerCase();
  if (!t) return 0;
  var sheet = getSpreadsheet().getSheetByName(TABS.FLAGS);
  if (!sheet || sheet.getLastRow() < 2) return 0;
  var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 10).getValues(), n = 0;
  rows.forEach(function(r, i) {
    if (String(r[8]).toLowerCase() === 'yes' || flagAutoOf_(r[9])) return;
    if (ftNames_(String(r[3] || '') + ' ' + String(r[4] || ''), t)) { sheet.getRange(i + 2, 9).setValue('Yes'); n++; }
  });
  return n;
}

/** Pure: the Notes category for a flag's Source (one Notes has, else General). */
var FT_NOTE_CATS_ = ['Travel', 'Finance', 'Health'];
function ftNoteCategory_(source) {
  var s = String(source || '').trim().toLowerCase();
  for (var i = 0; i < FT_NOTE_CATS_.length; i++) if (s.indexOf(FT_NOTE_CATS_[i].toLowerCase()) === 0) return FT_NOTE_CATS_[i];
  return 'General';
}

/**
 * GET flag_to_note — id → the flag saved as a note (Notes.js), then resolved. Owner only, like add_note.
 * Once only: a note that already says "From flag <ID>," is returned as it is.
 * → {ok, id, created|existing, resolved}
 */
function webFlagToNote_(p) {
  p = p || {};
  var found;
  try { found = findFlagRow_(p.id); } catch (e) { return { ok: false, error: e.message }; }
  var row = found.sheet.getRange(found.rowNum, 1, 1, FLAG_HEADERS.length).getValues()[0];
  var flagId = String(row[0]).trim();
  var mark = 'From flag ' + flagId + ',';
  return veraLocked_(function() {
    var id = '', existing = false;
    var notes = readAllNotes_(getNotesDocId_()) || [];
    for (var i = 0; i < notes.length; i++) if (String(notes[i].content || '').indexOf(mark) !== -1) { id = notes[i].id; existing = true; break; }
    if (!id) {
      var text = String(row[3] || '').trim();
      if (!text) return { ok: false, error: 'The flag has no text' };
      var day = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
      var reason = String(row[4] || '').trim();
      id = ntAdd_({ title: text, content: (reason ? reason + '\n\n' : '') + mark + ' ' + day, category: ftNoteCategory_(row[2]), tags: 'flag' });
    }
    found.sheet.getRange(found.rowNum, 9).setValue('Yes');   // Resolved: it's kept, so it leaves the list
    return existing ? { ok: true, id: id, existing: true, resolved: true } : { ok: true, id: id, created: true, resolved: true };
  });
}

/**
 * After a task is checked off: its flag, if it has one. A one-off flag is resolved;
 * an automatic one is left for its check, which clears it once the cause is gone.
 * → '' | 'resolved' | 'left' (automatic) | 'already' (already resolved)
 */
function ftSettleFlagFor_(flagId) {
  var id = String(flagId || '').trim();
  if (!id) return '';
  var found;
  try { found = findFlagRow_(id); } catch (e) { return ''; }
  var r = found.sheet.getRange(found.rowNum, 1, 1, 10).getValues()[0];
  if (String(r[8]).toLowerCase() === 'yes') return 'already';
  if (flagAutoOf_(r[9])) return 'left';
  found.sheet.getRange(found.rowNum, 9).setValue('Yes');
  return 'resolved';
}

/** GET reopen_task — id → back to Open, its Completed day cleared. */
function webReopenTask_(id) {
  var found;
  try { found = findTaskRow_(id); } catch (e) { return { ok: false, error: e.message }; }
  found.sheet.getRange(found.rowNum, 5).setValue('Open');
  found.sheet.getRange(found.rowNum, ftCompletedCol_()).setValue('');
  return { ok: true, id: id, action: 'reopened' };
}
