// ============================================================
// VERA — Routine.js
// Health › Morning Routine: two lists, Weekday and Weekend, in a List column after Added Date
// (named the first time it's written). An item with no list (from before) shows on both. The
// screen opens on today's list; VERA can generate either one, replacing only its own items there.
// Routines (#310): a third set, Evening (a no-list item stays on the mornings only); each person
// has their own items (Owner column, blank = Ahmed; the viewer decides, never the request); one
// start time per set (Config routine_start_<who>_<set>); holidays, PTO and Away count as weekend
// (moveDayOff_, Notify.js); and "Also today": Ahmed's due Tasks, or Victoria's chores due now,
// shown read-only and ticked through their own routes. Routine items never become Tasks.
// ============================================================

var MR_LIST_COL_ = 8;
var MR_LISTS_ = ['Weekday', 'Weekend', 'Evening'];
var MR_OWNER_COL_ = 9;

/** Pure: a list value as Weekday / Weekend, '' for both. */
function mrList_(v) {
  var s = String(v == null ? '' : v).trim().toLowerCase();
  return s === 'weekday' ? 'Weekday' : s === 'weekend' ? 'Weekend' : s === 'evening' ? 'Evening' : '';
}

/** Pure: whether an item (its List cell) shows on a list. No list = both mornings, not the evening. */
function mrInList_(itemList, list) { var l = mrList_(itemList), L = mrList_(list); return !L || (l ? l === L : L !== 'Evening'); }

/** Pure: an item's owner (its Owner cell); blank is Ahmed's, as every item was before #310. */
function mrOwnerOf_(v) { var s = String(v == null ? '' : v).trim(); return s || 'Ahmed'; }

/** Whose routine this request is: the signed-in viewer (Victoria on lite), else Ahmed. */
function mrWho_() { return (typeof _veraWho_ !== 'undefined' && _veraWho_ && _veraWho_.name) ? String(_veraWho_.name) : 'Ahmed'; }
function mrIsOwner_() { return typeof _veraWho_ === 'undefined' || !_veraWho_ || !!_veraWho_.owner; }

/** Pure: a start time as HH:MM (24h), or '' when it isn't one. */
function mrTime_(v) { var m = String(v == null ? '' : v).trim().match(/^(\d{1,2}):(\d{2})$/); return m && +m[1] < 24 && +m[2] < 60 ? String(+m[1]).padStart(2, '0') + ':' + m[2] : ''; }
function mrStartKey_(who, list) { return 'routine_start_' + String(who || 'Ahmed').toLowerCase().replace(/[^a-z0-9]+/g, '_') + '_' + String(list).toLowerCase(); }
/** Pure: each set's start time for a person, from Config. */
function mrStarts_(cfg, who) { var o = {}; MR_LISTS_.forEach(function(l) { o[l] = mrTime_((cfg || {})[mrStartKey_(who, l)]); }); return o; }

/** Pure: today's list: Saturday and Sunday are Weekend. */
function mrTodayList_(d) { var w = (d || new Date()).getDay(); return w === 0 || w === 6 ? 'Weekend' : 'Weekday'; }

/** Today's morning: also Weekend on a holiday, a PTO day or while Away (moveDayOff_, Notify.js). */
function mrTodayFor_(now) {
  now = now || new Date();
  try { if (typeof moveDayOff_ === 'function') return moveDayOff_(now) ? 'Weekend' : 'Weekday'; } catch (e) {}
  return mrTodayList_(now);
}

function mrEnsureListCol_(sheet) {
  if (sheet.getMaxColumns() < MR_LIST_COL_) sheet.insertColumnsAfter(sheet.getMaxColumns(), MR_LIST_COL_ - sheet.getMaxColumns());
  if (!String(sheet.getRange(1, MR_LIST_COL_).getValue() || '').trim()) sheet.getRange(1, MR_LIST_COL_).setValue('List');
  if (sheet.getMaxColumns() < MR_OWNER_COL_) sheet.insertColumnsAfter(sheet.getMaxColumns(), MR_OWNER_COL_ - sheet.getMaxColumns());
  if (!String(sheet.getRange(1, MR_OWNER_COL_).getValue() || '').trim()) sheet.getRange(1, MR_OWNER_COL_).setValue('Owner');
}

/** Pure: the prompt for a list. */
function mrPrompt_(list) {
  if (mrList_(list) === 'Evening') {
    return 'You are VERA, a personal chief of staff AI. Generate a personalized EVENING wind-down routine checklist.\n' +
      'Help the next morning go well and sleep come easily: tidy one small area, set out tomorrow\'s things, phone away from bed, ' +
      'a few minutes of reading or stretching, and a quick look at tomorrow\'s calendar. No screens late.\n' +
      '\nReturn a JSON array of 5-8 concise checklist item strings (under 60 chars each, no markdown, no numbers, no times).\n' +
      'Return ONLY the JSON array, nothing else.';
  }
  var weekend = mrList_(list) === 'Weekend';
  return 'You are VERA, a personal chief of staff AI. Generate a personalized ' + (weekend ? 'WEEKEND' : 'WEEKDAY') + ' morning routine checklist.\n' +
    (weekend
      ? 'It is a slower morning with no work: keep it unhurried. Include a longer walk or workout outside, an unrushed breakfast, ' +
        'some reading or a hobby, a light tidy, and a look at the weekend plans. Skip work email.\n'
      : 'Follow these frameworks:\n' +
        '1. The 10-10-10 Framework: Three 10-min blocks — Input (read a book or saved article, no news/social media), ' +
        'Movement (10-min walk outside for morning sunlight), Stillness (5-10 min breath meditation).\n' +
        '2. Administrative Sweep: Check VERA FLAGS for high-priority alerts; scan today\'s calendar for surprises.\n' +
        '3. Physical anchors: hydrate (full glass of water), light/air exposure.\n') +
    '\nReturn a JSON array of 6-10 concise checklist item strings (under 60 chars each, no markdown, no numbers, no times).\n' +
    'Example: ["Drink a full glass of water", "Step outside for 10 minutes", "Read for 10 minutes"]\n' +
    'Return ONLY the JSON array, nothing else.';
}

/**
 * "Also today" for a routine: due work that lives elsewhere, shown read-only and ticked through its
 * own route. Ahmed (the owner): open Tasks due today or earlier. Anyone else: their chores (theirs or
 * Either's, not a home's upkeep, not ticked) inside the last 2 days of their window, as a tied
 * chore's Task would be (Chores.js). → [{kind, id, text, due, overdue}]
 */
function mrAlsoToday_(who, owner, today) {
  var ss = getSpreadsheet(), out = [];
  if (owner) {
    var t = ss.getSheetByName(TABS.TASKS);
    if (!t || t.getLastRow() < 2) return out;
    t.getRange(2, 1, t.getLastRow() - 1, 5).getValues().forEach(function(r) {
      var due = r[3] instanceof Date ? Utilities.formatDate(r[3], Session.getScriptTimeZone(), 'yyyy-MM-dd') : String(r[3] || '').slice(0, 10);
      if (String(r[4]).trim() !== 'Open' || !/^\d{4}-\d{2}-\d{2}$/.test(due) || due > today) return;
      out.push({ kind: 'task', id: String(r[0]), text: String(r[1]), due: due, overdue: due < today });
    });
  } else if (typeof chRows_ === 'function') {
    var ch = ss.getSheetByName(TABS.CHORES);
    if (!ch) return out;
    var resetDow = typeof schedWeekday_ === 'function' ? schedWeekday_('chores_reset_day', 5) : 5;
    chRows_(ch).forEach(function(c) {
      if (String(c.Home || '').trim() || c.Checked === true) return;
      var o = chOwner_(c.Owner);
      if (o !== who && o !== 'Either') return;
      var end = chWindowEnd_(c.Cadence, today, resetDow, hfYmd_(c['Due By']));
      if (!chTaskDueNow_('When due', end, today)) return;
      out.push({ kind: 'chore', id: String(c.ID), text: String(c.Chore), due: end, overdue: end < today });
    });
  }
  return out.sort(function(a, b) { return a.due < b.due ? -1 : a.due > b.due ? 1 : 0; }).slice(0, 12);
}

/** GET morning_routine_start { list, time } — a set's start time, for the viewer. '' clears it. */
function webMorningRoutineStart_(e) {
  var p = (e && e.parameter) || {}, list = mrList_(p.list), raw = String(p.time == null ? '' : p.time).trim(), time = mrTime_(raw);
  if (!list) return { ok: false, error: 'Pick Weekday morning, Weekend morning or Evening.' };
  if (raw && !time) return { ok: false, error: 'That doesn’t read as a time.' };
  setConfigRow_(mrStartKey_(mrWho_(), list), time, 'Routines (#310): when ' + mrWho_() + '’s ' + list.toLowerCase() + ' starts');
  var name = list === 'Evening' ? 'Evening' : list + ' morning';
  return { ok: true, list: list, time: time, message: time ? name + ' starts at ' + time + '.' : name + ' has no start time now.' };
}
