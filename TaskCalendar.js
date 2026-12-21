// ============================================================
// VERA — TaskCalendar.js (#297)
// "Show on Joint Chaos": a task with the Tasks tab's "On Calendar" ticked keeps one all-day
// "✦ ✅ <task>" event on the shared calendar on its due date, so Victoria sees it. The event moves
// when the date or text changes, goes away when the task is done, deleted or switched off, and a
// repeating task's next one gets its own. The event id lives in "Calendar Event". Nightly,
// tkCalSyncAll_ puts back anything that drifted (an event deleted by hand, a date edited in the sheet).
// Home upkeep jobs (HomeUpkeep.js) pass their own On Calendar to the Tasks they make.
// No Joint Chaos calendar: the task is still saved and the reply says the calendar part didn't happen.
// ============================================================

var TK_CAL_COL_ = 'On Calendar';
var TK_EVENT_COL_ = 'Calendar Event';

/** Pure: is an On Calendar cell on? */
function tkOn_(v) { return v === true || /^(true|yes|on|1)$/i.test(String(v == null ? '' : v).trim()); }

/** Pure: a due cell as yyyy-MM-dd ('' when there's none). fmt formats a Date. */
function tkDueIso_(v, fmt) {
  if (v instanceof Date && !isNaN(v)) return fmt(v);
  var s = String(v == null ? '' : v).trim();
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '';
}

/** Pure: what a task's calendar side should be. → {want: bool, title, date} */
function tkCalWant_(t) {
  var open = String(t.status || 'Open').trim() === 'Open';
  return { want: !!(t.on && open && t.due && String(t.text || '').trim()), title: veraTitle_('✅ ' + String(t.text || '').trim()), date: t.due };
}

/**
 * Brings one Tasks row's event in line → {calendar: 'added'|'moved'|'kept'|'removed'|'none', calendarName?, warning?}.
 * Never throws.
 */
function tkCalSync_(sheet, row) {
  try {
    var hdrs = sheet.getRange(1, 1, 1, Math.max(1, sheet.getLastColumn())).getValues()[0];
    var ci = hdrs.indexOf(TK_CAL_COL_), ei = hdrs.indexOf(TK_EVENT_COL_);
    if (ci === -1 && ei === -1) return { calendar: 'none' };
    var vals = sheet.getRange(row, 1, 1, hdrs.length).getValues()[0];
    var tz = Session.getScriptTimeZone(), fmt = function(d) { return Utilities.formatDate(d, tz, 'yyyy-MM-dd'); };
    var want = tkCalWant_({ on: ci !== -1 && tkOn_(vals[ci]), status: vals[4], due: tkDueIso_(vals[3], fmt), text: vals[1] });
    var evId = ei === -1 ? '' : String(vals[ei] || '').trim();
    if (!want.want && !evId) return { calendar: 'none' };
    var cal = veraSharedCal_();
    var ev = null;
    if (evId) { try { ev = cal.getEventById(evId); } catch (e) { ev = null; } }
    var eCol = function() { return chCol_(sheet, TK_EVENT_COL_) + 1; };
    if (!want.want) {
      if (ev) { try { ev.deleteEvent(); } catch (e) { Logger.log('tkCalSync_ delete: ' + e.message); } }
      sheet.getRange(row, eCol()).setValue('');
      return { calendar: 'removed', calendarName: cal.getName() };
    }
    var day = new Date(want.date + 'T12:00:00');
    // A home upkeep job with a time (HomeUpkeep.js) gets a timed event; everything else is all day.
    var slot = typeof huSlotOfNotes_ === 'function' ? huSlotOfNotes_(vals[6]) : null;
    var start = slot ? new Date(want.date + 'T' + slot.time + ':00') : null, end = slot ? new Date(start.getTime() + slot.minutes * 60000) : null;
    if (ev) {
      var allDay = ev.isAllDayEvent ? ev.isAllDayEvent() : true;
      var when = slot ? !allDay && ev.getStartTime().getTime() === start.getTime() && ev.getEndTime().getTime() === end.getTime()
                      : allDay && fmt(ev.getAllDayStartDate ? ev.getAllDayStartDate() : ev.getStartTime()) === want.date;
      if (ev.getTitle() === want.title && when) { tkCalRecolor_(ev); return { calendar: 'kept', calendarName: cal.getName() }; }
      ev.setTitle(want.title);
      if (slot) ev.setTime(start, end); else if (ev.setAllDayDate) ev.setAllDayDate(day);
      return { calendar: 'moved', calendarName: cal.getName() };
    }
    var made = veraCreateEvent_('tasks', slot ? { cal: cal, title: want.title, start: start, end: end, description: 'From VERA Tasks.' }
                                              : { cal: cal, title: want.title, day: day, description: 'From VERA Tasks.' }).event;   // #309
    sheet.getRange(row, eCol()).setValue(made.getId());
    return { calendar: 'added', calendarName: cal.getName() };
  } catch (err) {
    return { calendar: 'none', warning: err.message };
  }
}

/** A kept event takes the Tasks color if it changed in Settings (#309). Never throws. */
function tkCalRecolor_(ev) {
  try {
    var want = typeof veraEventColor_ === 'function' ? veraEventColor_('tasks') : '';
    if (want && ev.getColor && ev.setColor && String(ev.getColor()) !== want) ev.setColor(want);
  } catch (e) { Logger.log('tkCalRecolor_: ' + e.message); }
}

/** Sets a row's On Calendar (adding the column when needed), then syncs it. */
function tkCalSet_(sheet, row, on) {
  sheet.getRange(row, chCol_(sheet, TK_CAL_COL_) + 1).setValue(!!on);
  return tkCalSync_(sheet, row);
}

/** Pure: the words for a calendar result, for replies ('' when nothing happened). */
function tkCalWords_(r) {
  if (!r) return '';
  if (r.warning) return 'Not on the calendar: ' + r.warning;
  return { added: 'On ' + r.calendarName, moved: 'Moved on ' + r.calendarName, removed: 'Taken off ' + r.calendarName }[r.calendar] || '';
}

/** Nightly: every task with On Calendar or an event is checked. → {added, moved, removed, problems} */
function tkCalSyncAll_() {
  var sheet = getSpreadsheet().getSheetByName(TABS.TASKS);
  var out = { added: 0, moved: 0, removed: 0, problems: 0 };
  if (!sheet || sheet.getLastRow() < 2) return out;
  var hdrs = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var ci = hdrs.indexOf(TK_CAL_COL_), ei = hdrs.indexOf(TK_EVENT_COL_);
  if (ci === -1 && ei === -1) return out;
  var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, hdrs.length).getValues();
  rows.forEach(function(r, i) {
    if (!(ci !== -1 && tkOn_(r[ci])) && !(ei !== -1 && String(r[ei] || '').trim())) return;
    var res = tkCalSync_(sheet, i + 2);
    if (res.warning) out.problems++;
    else if (out[res.calendar] != null) out[res.calendar]++;
  });
  return out;
}

/** Is a Tasks row's On Calendar on? (false when the column isn't there) */
function tkOnRow_(sheet, row) {
  var hdrs = sheet.getRange(1, 1, 1, Math.max(1, sheet.getLastColumn())).getValues()[0];
  var i = hdrs.indexOf(TK_CAL_COL_);
  return i !== -1 && tkOn_(sheet.getRange(row, i + 1).getValue());
}

/** A Tasks row's calendar event id ('' when none). */
function tkEventOfRow_(sheet, row) {
  var hdrs = sheet.getRange(1, 1, 1, Math.max(1, sheet.getLastColumn())).getValues()[0];
  var i = hdrs.indexOf(TK_EVENT_COL_);
  return i === -1 ? '' : String(sheet.getRange(row, i + 1).getValue() || '').trim();
}

/** For the Tasks screen: id → {onCalendar, google} for tasks with either link. */
function tkLinksById_() {
  var sheet = getSpreadsheet().getSheetByName(TABS.TASKS), out = {};
  if (!sheet || sheet.getLastRow() < 2) return out;
  var hdrs = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var ci = hdrs.indexOf(TK_CAL_COL_), gi = hdrs.indexOf(typeof GT_COL_ !== 'undefined' ? GT_COL_ : 'Google Task');
  if (ci === -1 && gi === -1) return out;
  sheet.getRange(2, 1, sheet.getLastRow() - 1, hdrs.length).getValues().forEach(function(r) {
    var on = ci !== -1 && tkOn_(r[ci]), g = gi !== -1 && String(r[gi] || '').trim() !== '';
    if (on || g) out[String(r[0]).trim()] = { onCalendar: on, google: g };
  });
  return out;
}
