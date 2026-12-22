// ============================================================
// VERA — TodoEvents.js (#304)
// To-do events → Tasks: an all-day event whose title starts with a to-do word ("Bake or pick up a cake
// for Al", "Renew Victoria’s passport") gets one Low flag (Key TODOEV|<event id>):
//   Make it a task → a Task due on the event's day (the event is kept unless you tick Remove);
//   ✎ Edit first   → change the task's words, then make it;
//   Not a to-do    → never asked about again (VERA State TODO_EVENT_SKIP).
// Your calendars and Joint Chaos (skip list honored; birthdays and holidays never), the next 30 days,
// all-day only, never VERA's own ✦ events. A to-do that names Victoria becomes "Victoria: …" and stays
// on Joint Chaos, so she sees it. Same pattern as ApptTitles.js (#295). VERA never moves one on its own.
// ============================================================

var TE_PREFIX_ = 'TODOEV|';
var TE_SKIP_KEY_ = 'TODO_EVENT_SKIP';
var TE_AHEAD_DAYS_ = 30;
var TE_WORDS_RE_ = /^(buy|call|bake|pick up|drop off|book|renew|pay|order|return|send|email|schedule|cancel|mail|submit|fix)(?=$|[^a-z])/i;
var TE_VIC_RE_ = /(^|[^a-z])(victoria|vic)(?=$|[^a-z])/i;

function teText_(v) { return v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); }

/** Pure: a to-do title → {task, who}; null when it isn't one (or is VERA's own ✦ event). */
function teMatch_(title) {
  var t = teText_(title);
  if (!t || /^✦/.test(t) || !TE_WORDS_RE_.test(t)) return null;
  if (!TE_VIC_RE_.test(t)) return { task: t, who: 'Ahmed' };
  var rest = t.replace(/(^|\s)(victoria|vic)(['’]s)?(?=$|[^a-z])/ig, '$1').replace(/\s+(for|with)\s*$/i, '').replace(/\s+/g, ' ').trim();
  return { task: 'Victoria: ' + rest, who: 'Victoria' };
}

function teSkipList_() { try { var x = JSON.parse(veraStoreGet_(TE_SKIP_KEY_) || '[]'); return Array.isArray(x) ? x : []; } catch (e) { return []; } }

function teJointId_() { try { var c = veraSharedCal_(); return c ? c.getId() : ''; } catch (e) { return ''; } }

/** Nightly: one Low flag per upcoming all-day to-do event. → {flags, skipped} */
function teScan_() {
  var tz = Session.getScriptTimeZone(), now = new Date(), end = new Date(now.getTime() + TE_AHEAD_DAYS_ * 86400000);
  var skip = teSkipList_(), wanted = {}, today = Utilities.formatDate(now, tz, 'yyyy-MM-dd'), joint = teJointId_();
  atCalendars_().forEach(function(cal) {   // ApptTitles.js: every calendar but Config skip_calendars
    if (/birthday|holiday/i.test(cal.getName())) return;
    var evs = [];
    try { evs = cal.getEvents(now, end); } catch (e) { Logger.log('teScan_: ' + cal.getName() + ' — ' + e.message); return; }
    evs.forEach(function(ev) {
      var id = ev.getId(), key = TE_PREFIX_ + id;
      if (wanted[key] || skip.indexOf(id) !== -1 || !ev.isAllDayEvent()) return;
      var title = teText_(ev.getTitle()), m = teMatch_(title);
      if (!m) return;
      var date = Utilities.formatDate(ev.getStartTime(), tz, 'yyyy-MM-dd');
      wanted[key] = { flag: '✅ Looks like a to-do: “' + title + '”',
        reason: 'Make it a task due that day' + (m.who === 'Victoria' ? ' for Victoria' : '') + ', edit it first, or say it isn’t a to-do. The event stays unless you tick Remove.',
        urgency: 'Low', due: date };
      try { veraNoteSet_(key, JSON.stringify({ title: title, task: m.task, who: m.who, date: date, cal: cal.getId(), calName: cal.getName(), joint: !!joint && cal.getId() === joint })); } catch (e) {}
    });
  });
  var sheet = getSpreadsheet().getSheetByName(TABS.FLAGS);
  if (sheet) upsertKeyedFlags_(sheet, TE_PREFIX_, 'Tasks', wanted, today);
  return { flags: Object.keys(wanted).length, skipped: skip.length };
}

/** For the Flags screen: {title, task, who, date, calName}, or null. */
function teFlagInfo_(key) {
  var k = String(key || '');
  if (k.indexOf(TE_PREFIX_) !== 0) return null;
  try { var x = JSON.parse(veraNoteGet_(k) || 'null'); return x && x.title && x.task ? { title: x.title, task: x.task, who: x.who, date: x.date, calName: x.calName } : null; } catch (e) { return null; }
}

function teResolveFlag_(key) {
  var sh = getSpreadsheet().getSheetByName(TABS.FLAGS);
  if (!sh || sh.getLastRow() < 2) return;
  var rows = sh.getRange(2, 1, sh.getLastRow() - 1, FLAG_HEADERS.length).getValues();
  rows.forEach(function(r, i) { if (teText_(r[9]) === key && teText_(r[8]).toLowerCase() !== 'yes') sh.getRange(i + 2, 9).setValue('Yes'); });
}

function teDay_(iso) { try { return Utilities.formatDate(new Date(iso + 'T12:00:00'), Session.getScriptTimeZone(), 'EEE MMM d'); } catch (e) { return iso; } }

/**
 * GET todo_event_task { id: flag key, task?, remove? } — the task, due on the event's day. The event is
 * kept unless remove is true (a repeating one is always kept). Show on Joint Chaos is on only when the
 * event that showed it is gone, or it's Victoria's (so she still sees it, never twice).
 */
function webTodoEventTask_(p) {
  var key = teText_(p && p.id), info = null;
  try { info = JSON.parse(veraNoteGet_(key) || 'null'); } catch (e) { info = null; }
  if (key.indexOf(TE_PREFIX_) !== 0 || !info) return { ok: false, error: 'That suggestion is gone. The next nightly run looks again.' };
  var task = teText_(p.task) || info.task;
  if (task.length > 300) return { ok: false, error: 'That task is too long.' };
  if (/^[=+@]/.test(task)) return { ok: false, error: 'A task can’t start with =, + or @.' };
  var remove = p.remove === true || String(p.remove) === 'true', removed = false, series = false, ev = null;
  if (remove) {
    try { var cal = CalendarApp.getCalendarById(info.cal); ev = cal ? cal.getEventById(key.slice(TE_PREFIX_.length)) : null; } catch (e) { ev = null; }
    series = !!(ev && ev.isRecurringEvent && ev.isRecurringEvent());
  }
  var canRemove = !!ev && !series;
  var onCal = canRemove && (!!info.joint || info.who === 'Victoria');
  // The task first: if it can't be saved, the event is never touched.
  var r;
  try { r = webAddTask_({ parameter: { task: task, dueDate: info.date, notes: 'From the calendar: ' + (info.calName || '') + ' (' + info.title + ')', onCalendar: onCal ? 'true' : '' } }); }
  catch (e) { return { ok: false, error: 'Couldn’t add the task: ' + e.message }; }
  if (canRemove) { try { ev.deleteEvent(); removed = true; } catch (e) { Logger.log('webTodoEventTask_: ' + e.message); } }
  teResolveFlag_(key);
  var where = info.calName || 'its calendar';
  var tail = removed ? ' Removed the event from ' + where + (onCal ? '; the task shows on Joint Chaos instead.' : '.')
    : canRemove ? ' Couldn’t remove the event from ' + where + '.'
    : series ? ' It repeats, so the event stays on ' + where + '.'
    : remove ? ' Couldn’t find the event to remove it; it may have moved.'
    : ' The event stays on ' + where + '.';
  return { ok: true, id: r && r.id, message: 'Made “' + task + '” a task, due ' + teDay_(info.date) + '.' + tail + (r && r.warning ? ' ' + r.warning : '') };
}

/** GET todo_event_skip { id: flag key } — not a to-do: never asked about again. */
function webTodoEventSkip_(p) {
  var key = teText_(p && p.id);
  if (key.indexOf(TE_PREFIX_) !== 0) return { ok: false, error: 'id required' };
  var id = key.slice(TE_PREFIX_.length), list = teSkipList_();
  if (list.indexOf(id) === -1) { list.push(id); veraStoreSet_(TE_SKIP_KEY_, JSON.stringify(list.slice(-300))); }
  teResolveFlag_(key);
  return { ok: true, message: 'Got it: not a to-do. VERA won’t ask again.' };
}
