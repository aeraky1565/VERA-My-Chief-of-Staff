// ============================================================
// VERA — HomeAway.js
// Home chores while you're away (#279 follow-up).
// ============================================================
//
// "Away" is the trip you're on (its first to last day; not one only someone else takes, nor extended family's
// trip), else Away mode (from when it started to its until date). While away:
//   - Dashboard: home chores (trash nights, upkeep) leave the Tasks list and Home, folded into one
//     "⏸ Paused while you're away" line; nothing is counted or shown as overdue. Dates unchanged.
//   - Upkeep: a job falling due from the day you left to the day you're back moves to the day
//     after you're back; its Task notes say "· Moved from yyyy-MM-dd: away". The job's own pace is
//     untouched (the next round counts from when you do it). A later end date moves it again.
//   - Trash: no Task for an away night (unless the home's Skip while away is turned Off). An open
//     one already made for an away night moves to the first pickup night after you're back.
// Chores due before you left, or after you're back, are left alone.

var HA_MOVED_RE_ = /\s*·\s*Moved from (\d{4}-\d{2}-\d{2}): away/;

function haText_(v) { return v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); }
function haAddDays_(iso, n) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return '';
  var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + n));
  return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
}
function haNice_(iso) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  return m ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m[2] - 1] + ' ' + (+m[3]) : '';
}

/** Pure: is this Task a home chore (a trash night or an upkeep job)? */
function haIsChore_(t) { return /VERA home (trash|upkeep):/.test(String((t && t.notes) || '')); }

/**
 * Pure: the away window today. trips: [{label, start, end}] (yours: clTrips_, Clashes.js); away:
 * awayStatus_(). → {start, end ('' when Away mode has no end), label} or null.
 */
function haWindow_(trips, away, todayIso) {
  var t = (trips || []).filter(function(x) { return x && x.start && x.end && x.start <= todayIso && x.end >= todayIso; })[0];
  if (t) return { start: t.start, end: t.end, label: haText_(t.label) || 'your trip' };
  if (away && away.on) return { start: away.started || todayIso, end: away.until || '', label: haText_(away.trip) || 'Away mode' };
  return null;
}

var HA_WINDOW_CACHE_;
/** The away window now (read once per run). Never throws. */
function haWindowNow_() {
  if (HA_WINDOW_CACHE_ !== undefined) return HA_WINDOW_CACHE_;
  var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'), trips = [], away = null;
  try { trips = typeof clTrips_ === 'function' ? clTrips_(today) : []; } catch (e) { Logger.log('haWindowNow_ trips: ' + e.message); }
  try { away = typeof awayStatus_ === 'function' ? awayStatus_() : null; } catch (e) {}
  HA_WINDOW_CACHE_ = haWindow_(trips, away, today);
  return HA_WINDOW_CACHE_;
}

/** Pure: the trash rules' view of it: { on, until }. */
function haTrashAway_(win) { return win && win.end ? { on: true, until: win.end } : { on: !!win, until: '' }; }

/**
 * Pure: an upkeep Task's due date. next: when the job is next due; win: haWindow_; movedFrom: the
 * date its notes say it was moved from; storedDue: its due date now. → {due, from}
 */
function haUpkeepDue_(next, win, movedFrom, storedDue) {
  if (next && win && win.end && next >= win.start && next <= win.end) return { due: haAddDays_(win.end, 1), from: next };
  if (next && movedFrom && movedFrom === next && storedDue && !(win && win.end)) return { due: storedDue, from: next };   // back home: keep the moved date
  return { due: next, from: '' };
}

/** Pure: a Task's notes with the moved line set (from) or taken off (''). */
function haNotesWithMove_(notes, from) {
  var base = String(notes || '').replace(HA_MOVED_RE_, '');
  return from ? base + ' · Moved from ' + from + ': away' : base;
}
function haMovedFrom_(notes) { var m = String(notes || '').match(HA_MOVED_RE_); return m ? m[1] : ''; }

/**
 * Pure: the dashboard's Tasks while away. → {tasks (without home chores), paused: {label, back,
 * items: [{id, task, wasDue}]} or null}
 */
function haSplitTasks_(tasks, win) {
  if (!win) return { tasks: tasks || [], paused: null };
  var keep = [], items = [];
  (tasks || []).forEach(function(t) {
    if (haIsChore_(t)) items.push({ id: t.id, task: t.task, wasDue: String(t.dueDate || '').slice(0, 10) });
    else keep.push(t);
  });
  items.sort(function(a, b) { return a.wasDue < b.wasDue ? -1 : a.wasDue > b.wasDue ? 1 : 0; });
  return { tasks: keep, paused: items.length ? { label: win.label, back: win.end ? haNice_(win.end) : '', items: items } : null };
}

/**
 * Nightly: the main home's open trash Tasks for away nights move to the first pickup night after
 * you're back. → how many moved.
 */
function haTrashShift_() {
  var win = haWindowNow_();
  if (!win || !win.end || typeof hmHomes_ !== 'function') return 0;
  var main = hmMain_(hmHomes_()); if (!main) return 0;
  var t = hmTrash_()[main.id]; if (!t || !t.skipAway) return 0;
  var sheet = getSpreadsheet().getSheetByName(TABS.TASKS); if (!sheet) return 0;
  var rows = hmTaskRows_(), n = 0, away = haTrashAway_(win);
  rows.forEach(function(r, i) {
    var mt = haText_(r[6]).match(/VERA home trash:([^|\s]+)\|/);
    if (!mt || mt[1] !== main.id || haText_(r[4]) !== 'Open') return;
    var due = hmYmd_(r[3]);
    if (!due || due < win.start || due > win.end) return;
    var next = hmTrashNextDue_(due, t.rule, t.holidays, away, true);
    if (next !== due) { sheet.getRange(i + 2, 4).setValue(next); n++; }
  });
  return n;
}
