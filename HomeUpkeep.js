// ============================================================
// VERA — HomeUpkeep.js
// A home's upkeep (#274): the physical jobs that keep it running, kept in Chores.
// ============================================================
//
// A chore with a Home set is upkeep for that home. It is counted from the day it was last
// done (any pace, weekly to yearly), never reset on a calendar day:
//   next = Due By when set, else Last Done (or the day it was added) + its pace. A Due By (the
//   form's "Next date", e.g. the cleaner's booked day) is used once: when that visit is logged it
//   clears and the pace counts from it; only a Seasonal job keeps its day each year.
// Optional, in their own Chores columns (added by name, chCol_):
//   Busy Cadence + Busy Months  a different pace for part of the year ("Weekly", "4-10"):
//                               used when the last time it was done fell in those months
//   Months                      it runs only in these months ("11-3"); a next date outside
//                               them moves to the first day of the next month it runs
//   Landlord                    Yes: the landlord's job, so the Task says "Ask the landlord: …"
//
// Every job of a live home has one open Task, tagged in its Notes
// (VERA home upkeep:<home>|<chore id>), due when the job is next due. Ticking the Task logs the
// job (its Completed date becomes Last Done) and the next Task is made; ✓ Done in Chores or on
// the home's 🔧 Upkeep tab ticks the open Task the same way. A job removed, or a home that is
// gone or past, drops its open Task (done ones keep their history).
//
// Starter lists by how the home is had (renting / owning), and a one-time tidy that adopts
// upkeep Tasks made by hand, merges duplicates, fixes stray spaces in Cadence and, on a rented
// home, removes the owner's jobs or turns them into ask-the-landlord jobs.
// ============================================================

var HU_TAG_ = 'VERA home upkeep:';
var HU_COLS_ = ['Home', 'Busy Cadence', 'Busy Months', 'Months', 'Landlord'];
// Pace → its length. Seasonal = yearly, by its Due By.
var HU_PACE_ = { Daily: [1, 0], Weekly: [7, 0], Biweekly: [14, 0], Monthly: [0, 1], Bimonthly: [0, 2], Quarterly: [0, 3], Semiannually: [0, 6], Annually: [0, 12], Seasonal: [0, 12] };
var HU_MON_ = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

// [chore, cadence, due-by month-day or '', landlord's job]
var HU_STARTER_RENT_ = [
  ['Change the air filter', 'Bimonthly', '', false],
  ['Test smoke & CO alarms', 'Semiannually', '', false],
  ['Clean the dryer lint trap & vent', 'Quarterly', '', false],
  ['Vacuum the fridge coils', 'Semiannually', '', false],
  ['Clean the bathroom fans', 'Quarterly', '', false],
  ['Walk-through before the lease ends', 'Annually', '', false],
  ['Furnace check', 'Seasonal', '10-01', true],
  ['AC service', 'Seasonal', '05-15', true]
];
var HU_STARTER_OWN_ = [
  ['Change the air filter', 'Bimonthly', '', false],
  ['Test smoke & CO alarms', 'Semiannually', '', false],
  ['Clean the dryer lint trap & vent', 'Quarterly', '', false],
  ['Vacuum the fridge coils', 'Semiannually', '', false],
  ['Clean the bathroom fans', 'Quarterly', '', false],
  ['Clean the gutters', 'Seasonal', '11-30', false],
  ['Check the sump pump', 'Seasonal', '03-01', false],
  ['Shut off the outdoor taps', 'Seasonal', '11-15', false],
  ['Turn the outdoor taps back on', 'Seasonal', '04-15', false],
  ['Furnace check', 'Seasonal', '10-01', false],
  ['AC service', 'Seasonal', '05-15', false]
];
// The jobs a tidy may adopt from Tasks made by hand.
var HU_ADOPT_RE_ = /water(ing)?\s+(the\s+)?plants|air\s+filter|hvac\s+filter|furnace\s+filter|humidifier|smoke|co\s+(alarm|detector)|dryer\s+(lint|vent)|fridge\s+coils|gutters?/i;

function huText_(v) { return v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); }

/** Pure: a cadence as VERA keeps it ("Annually " → "Annually"; "Bi-Weekly", "Every 2 Months"…); '' if unknown. */
function huCadence_(v) {
  var s = huText_(v).toLowerCase().replace(/[-\s]+/g, ' ');
  if (!s) return '';
  for (var k in HU_PACE_) if (k.toLowerCase() === s) return k;
  if (/^(every )?(day|daily)$/.test(s)) return 'Daily';
  if (/^(every )?(week|weekly)$|^every (mon|tues|wednes|thurs|fri|satur|sun)day$/.test(s)) return 'Weekly';
  if (/^bi ?weekly$|^every (2|two|other) weeks?$|^fortnightly$/.test(s)) return 'Biweekly';
  if (/^(every )?(month|monthly)$/.test(s)) return 'Monthly';
  if (/^bi ?monthly$|^every (2|two|other) months?$/.test(s)) return 'Bimonthly';
  if (/^quarterly$|^every (3|three) months?$/.test(s)) return 'Quarterly';
  if (/^semi ?annually$|^twice a year$|^every (6|six) months?$/.test(s)) return 'Semiannually';
  if (/^(annually|yearly|every year)$/.test(s)) return 'Annually';
  return '';
}

/** Pure: a months cell ("4-10", "Nov–Mar", "4,5,6") → 12 booleans (Jan first), or null for all year. */
/** The months cell as typed: Sheets turns "4-10" or "11-1" into a date (Apr 10, Nov 1); that date reads back as "4-10". */
function huMonthsText_(v) { return Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime()) ? (v.getMonth() + 1) + '-' + v.getDate() : huText_(v); }

function huMonths_(spec) {
  var s = huMonthsText_(spec).toLowerCase();
  if (!s) return null;
  var num = function(t) { t = t.trim(); var n = Number(t); if (n >= 1 && n <= 12 && Math.floor(n) === n) return n; var i = HU_MON_.indexOf(t.slice(0, 3)); return i === -1 ? 0 : i + 1; };
  var on = [false, false, false, false, false, false, false, false, false, false, false, false], any = false;
  s.split(/[,;]/).forEach(function(part) {
    var r = part.split(/\s*(?:-|–|—|to)\s*/), a = num(r[0] || ''), b = r.length > 1 ? num(r[1]) : a;
    if (!a || !b) return;
    for (var m = a, i = 0; i < 12; i++) { on[m - 1] = true; any = true; if (m === b) break; m = m % 12 + 1; }
  });
  return any ? on : null;
}

/** Pure: a date plus one pace. */
function huAdd_(ymd, cadence) {
  var p = HU_PACE_[cadence] || HU_PACE_.Annually;
  return p[0] ? hmAddDays_(ymd, p[0]) : hfAddMonths_(ymd, p[1]);
}

/** Pure: a date moved, if needed, to the first day of the next month the job runs. */
function huInSeason_(ymd, months) {
  if (!months || !ymd) return ymd;
  var y = +ymd.slice(0, 4), m = +ymd.slice(5, 7);
  if (months[m - 1]) return ymd;
  for (var i = 0; i < 12; i++) { m++; if (m > 12) { m = 1; y++; } if (months[m - 1]) return y + '-' + String(m).padStart(2, '0') + '-01'; }
  return ymd;
}

/**
 * Pure: a home job's state. row: a Chores object by header. The pace is the busy one when the
 * last time it was done (or, never done, the day it was added) falls in the busy months.
 * → {home, pace, last, next, status: overdue | soon | ok, days, landlord}
 */
function huState_(row, today) {
  var home = huText_(row && row.Home);
  if (!home) return null;
  var base = huCadence_(row.Cadence) || 'Annually', busy = huCadence_(row['Busy Cadence']), busyIn = huMonths_(row['Busy Months']);
  var last = hfYmd_(row['Last Done']), from = last || hfYmd_(row['Added Date']) || today;
  var pace = busy && busyIn && busyIn[+from.slice(5, 7) - 1] ? busy : base;
  var next = hfYmd_(row['Due By']) || huAdd_(from, pace);
  next = huInSeason_(next, huMonths_(row.Months));
  var days = hfDaysBetween_(today, next), len = HU_PACE_[pace] || [0, 12], soonDays = len[0] && len[0] < 30 ? 2 : 14;
  return { home: home, pace: pace, last: last, next: next, days: days, landlord: hmYes_(row.Landlord),
    status: days < 0 ? 'overdue' : days <= soonDays ? 'soon' : 'ok' };
}

/** Pure: "Jan 9" for 2027-01-09. */
function huNice_(ymd) { var M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], p = String(ymd || '').split('-'); return p.length === 3 ? M[+p[1] - 1] + ' ' + (+p[2]) : String(ymd || ''); }

// A job's time slot (optional): Time ("10:00", kept as text) and Length (minutes). With a time, its
// Joint Chaos event is timed (e.g. the cleaner 10:00–1:00); without one it stays all day.
var HU_LENGTHS_ = [30, 60, 90, 120, 180, 240];
var HU_LENGTH_DEFAULT_ = 120;

/** Pure: a Time cell or form value as "HH:mm" (24 h), or '' when there's none. A sheet time (a Date) reads in the script's zone. */
function huTime_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime())) {
    try { return Utilities.formatDate(v, Session.getScriptTimeZone(), 'HH:mm'); } catch (e) { return ''; }
  }
  var m = huText_(v).replace(/^'/, '').match(/^(\d{1,2})(?::(\d{2}))?\s*([ap])?\.?m?\.?$/i);
  if (!m) return '';
  var h = +m[1], min = m[2] ? +m[2] : 0, ap = (m[3] || '').toLowerCase();
  if (ap === 'p' && h < 12) h += 12;
  if (ap === 'a' && h === 12) h = 0;
  return h > 23 || min > 59 ? '' : String(h).padStart(2, '0') + ':' + String(min).padStart(2, '0');
}

/** Pure: a Length as minutes, one of HU_LENGTHS_ (the default when blank or unknown). */
function huLen_(v) { var n = Math.round(Number(v)); return HU_LENGTHS_.indexOf(n) !== -1 ? n : HU_LENGTH_DEFAULT_; }

/** Pure: "10:00 AM – 1:00 PM" for a slot. */
function huSlotText_(time, minutes) {
  var f = function(m) { var h = Math.floor(m / 60) % 24, mm = m % 60; return (h % 12 || 12) + ':' + String(mm).padStart(2, '0') + ' ' + (h < 12 ? 'AM' : 'PM'); };
  var p = time.split(':'), s = +p[0] * 60 + +p[1];
  return f(s) + ' – ' + f(s + minutes);
}

var _huSlotCache_ = null;   // tag → {time, minutes}, read once per run
/**
 * A Task's time slot from its upkeep job ("VERA home upkeep:<home>|<job>" in its notes) → {time, minutes},
 * or null (no tag, or the job has no time). For TaskCalendar.js.
 */
function huSlotOfNotes_(notes) {
  var m = huText_(notes).match(/VERA home upkeep:([^|\s]+\|[^\s]+)/);
  if (!m) return null;
  if (!_huSlotCache_) {
    _huSlotCache_ = {};
    try {
      huReadChores_(huChores_().sheet).forEach(function(c) {
        var t = huTime_(c.Time);
        if (t && huText_(c.Home)) _huSlotCache_[huText_(c.Home) + '|' + huText_(c.ID)] = { time: t, minutes: huLen_(c.Length) };
      });
    } catch (e) { Logger.log('huSlotOfNotes_: ' + e.message); }
  }
  return _huSlotCache_[m[1]] || null;
}

/** Pure: a job's Task text. */
function huTaskText_(c) { return (hmYes_(c.Landlord) ? 'Ask the landlord: ' : '') + huText_(c.Chore); }

/** Pure: what a job is about, so two names for one job meet ("Replace HVAC filter" = "Change Air Filters"). */
function huKey_(name) {
  var s = huText_(name).toLowerCase();
  if (/purifier/.test(s)) return /filter/.test(s) ? 'purifier-filter' : 'n:' + s;
  if (/water/.test(s) && /plant/.test(s)) return 'water-plants';
  if (/filter/.test(s) && /(air|hvac|furnace)/.test(s)) return 'air-filter';
  if (/smoke|\bco\b|carbon monoxide/.test(s) && /(alarm|detector|test)/.test(s)) return 'smoke';
  if (/humidifier/.test(s)) return 'humidifier';
  if (/gutter/.test(s)) return 'gutters';
  if (/sump/.test(s)) return 'sump';
  if (/(outdoor|outside)\s+taps?|hose bib|spigot/.test(s)) return /back on|turn on|\bon\b/.test(s) ? 'taps-on' : 'taps-off';
  if (/dryer/.test(s) && /(lint|vent)/.test(s)) return 'dryer';
  if (/(fridge|refrigerator) coils?/.test(s)) return 'coils';
  if (/bathroom fans?/.test(s)) return 'fans';
  if (/furnace|heating (check|service)/.test(s)) return 'furnace';
  if (/\bac\b|air condition/.test(s)) return 'ac';
  if (/walk.?through/.test(s)) return 'walk';
  return 'n:' + s.replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Pure: a rented home (VERA asks the landlord for the building's jobs). */
function huRenting_(h) { return !!h && /rent/i.test(h.how || '') && !/\bown/i.test(h.how || ''); }

// ---- the sheets --------------------------------------------------------------------------------

/** The Chores sheet with the upkeep columns named. → {sheet, col(name) 0-based} */
function huChores_() {
  var sheet = hfChoresSheet_(), idx = {};
  HU_COLS_.forEach(function(n) { idx[n] = chCol_(sheet, n); });
  return { sheet: sheet, col: function(n) { return n in idx ? idx[n] : chCol_(sheet, n); } };
}

/** Every chore, as an object by header over the sheet's full width, with its row. */
function huReadChores_(sheet) {
  if (!sheet || sheet.getLastRow() < 2) return [];
  var w = Math.max(CHORES_HEADERS.length, sheet.getLastColumn()), rows = sheet.getRange(1, 1, sheet.getLastRow(), w).getValues(), hd = rows[0];
  return rows.slice(1).map(function(r, i) {
    var o = { _row: i + 2 };
    hd.forEach(function(h, j) { if (String(h).trim()) o[String(h).trim()] = (h === 'Last Done' || h === 'Due By' || h === 'Added Date') ? hfYmd_(r[j]) : r[j]; });
    return o;
  }).filter(function(o) { return huText_(o.ID); });
}

function huTasksSheet_() { return getSpreadsheet().getSheetByName(TABS.TASKS); }

/**
 * Keeps one open Task per job of every live home. Ticked Tasks first log their job.
 * → {made, ended, logged}
 */
function huSyncTasks_() {
  var tasks = huTasksSheet_();
  if (!tasks) return { made: 0, ended: 0, logged: 0 };
  var live = {};
  hmHomes_().forEach(function(h) { if (h.kind !== 'past') live[h.id] = h; });
  var ch = huChores_(), chores = huReadChores_(ch.sheet), today = hmToday_(), made = 0, ended = 0, logged = 0;
  var lastCol = CHORES_HEADERS.indexOf('Last Done') + 1, dueCol = CHORES_HEADERS.indexOf('Due By') + 1;
  var jobs = {};
  chores.forEach(function(c) { var home = huText_(c.Home); if (home && live[home]) jobs[home + '|' + huText_(c.ID)] = c; });
  var rows = hmTaskRows_();
  // 1. A ticked Task logs its job (its Completed date, else today).
  rows.forEach(function(r) {
    var m = huText_(r[6]).match(/VERA home upkeep:([^|\s]+\|[^\s]+)/);
    if (!m || huText_(r[4]) !== 'Done' || !jobs[m[1]]) return;
    var c = jobs[m[1]], when = hfYmd_(r[8]) || today;
    if (when > today) when = today;
    if (when > (hfYmd_(c['Last Done']) || '')) {
      c['Last Done'] = when; ch.sheet.getRange(c._row, lastCol).setValue(when); logged++;
      var dueBy = hfYmd_(c['Due By']);
      // A Seasonal job keeps its day each year; any other job's Next date was a one-off
      // (e.g. the cleaner's booked day), so it clears and the pace counts from today's visit.
      if (dueBy && (huCadence_(c.Cadence) || 'Annually') === 'Seasonal') { var d = dueBy, n = 0; while (d <= when && n++ < 60) d = huAdd_(d, 'Seasonal'); c['Due By'] = d; ch.sheet.getRange(c._row, dueCol).setValue(d); }
      else if (dueBy && dueBy <= when) { c['Due By'] = ''; ch.sheet.getRange(c._row, dueCol).setValue(''); }
    }
  });
  // 2. Open Tasks: one per job, dated as the job says (moved past a trip you're on, HomeAway.js); strays go.
  var have = {}, win = typeof haWindowNow_ === 'function' ? haWindowNow_() : null;
  for (var i = rows.length - 1; i >= 0; i--) {
    var mm = huText_(rows[i][6]).match(/VERA home upkeep:([^|\s]+\|[^\s]+)/);
    if (!mm || huText_(rows[i][4]) !== 'Open') continue;
    var c2 = jobs[mm[1]];
    if (!c2 || have[mm[1]]) { if (typeof tkCalSet_ === 'function' && tkEventOfRow_(tasks, i + 2)) tkCalSet_(tasks, i + 2, false); tasks.deleteRow(i + 2); ended++; continue; }
    have[mm[1]] = true;
    var st = huState_(c2, today), text = huTaskText_(c2), notes = String(rows[i][6] || '');
    var when = typeof haUpkeepDue_ === 'function' ? haUpkeepDue_(st.next, win, haMovedFrom_(notes), hmYmd_(rows[i][3])) : { due: st.next, from: '' };
    if (hmYmd_(rows[i][3]) !== when.due) tasks.getRange(i + 2, 4).setValue(when.due);
    if (typeof haNotesWithMove_ === 'function' && haNotesWithMove_(notes, when.from) !== notes) tasks.getRange(i + 2, 7).setValue(haNotesWithMove_(notes, when.from));
    if (huText_(rows[i][1]) !== text) tasks.getRange(i + 2, 2).setValue(text);
    huCalFollow_(tasks, i + 2, c2);
  }
  Object.keys(jobs).forEach(function(k) {
    if (have[k]) return;
    var c = jobs[k], st = huState_(c, today);
    var when = typeof haUpkeepDue_ === 'function' ? haUpkeepDue_(st.next, win, '', '') : { due: st.next, from: '' };
    var notes = HU_TAG_ + k + ' (from Household › Homes › Upkeep)';
    if (when.from) notes = haNotesWithMove_(notes, when.from);
    var newRow = 0;
    veraLocked_(function() {
      var id = taskNextId_(tasks, today.replace(/-/g, ''));
      newRow = tasks.getLastRow() + 1;
      tasks.getRange(newRow, 1, 1, TASK_HEADERS.length).setValues([[id, huTaskText_(c), today, when.due, 'Open', '',
        notes, '', '']]);
    });
    if (newRow) huCalFollow_(tasks, newRow, c);
    made++;
  });
  return { made: made, ended: ended, logged: logged };
}

/** A job's "On Calendar" (#297) carries to its open Task, which then keeps its Joint Chaos event. */
function huCalFollow_(tasks, row, c) {
  if (typeof tkCalSet_ !== 'function') return;
  var want = tkOn_(c['On Calendar']);
  if (want || tkOnRow_(tasks, row) || tkEventOfRow_(tasks, row)) tkCalSet_(tasks, row, want);
}

/** Ticks a job's open Task (Completed = when), so the sync logs it and makes the next one. */
function huTickTask_(home, id, when) {
  var tasks = huTasksSheet_();
  if (!tasks) return;
  var rows = hmTaskRows_(), tag = HU_TAG_ + home + '|' + id;
  rows.forEach(function(r, i) {
    var n = huText_(r[6]);
    if (huText_(r[4]) !== 'Open' || (n.indexOf(tag + ' ') === -1 && n !== tag)) return;
    tasks.getRange(i + 2, 5).setValue('Done');
    tasks.getRange(i + 2, 9).setValue(when);
  });
}

/** A home's jobs, for its 🔧 Upkeep tab (with each one's open Task). */
function huForHome_(homeId, chores, rows, today) {
  return chores.filter(function(c) { return huText_(c.Home) === homeId; }).map(function(c) {
    var st = huState_(c, today), tag = HU_TAG_ + homeId + '|' + huText_(c.ID);
    var t = rows.filter(function(r) { return huText_(r[4]) === 'Open' && huText_(r[6]).indexOf(tag) !== -1; })[0];
    return { id: huText_(c.ID), chore: huText_(c.Chore), cadence: huCadence_(c.Cadence) || 'Annually', busyCadence: huCadence_(c['Busy Cadence']),
      busyMonths: huMonthsText_(c['Busy Months']), months: huMonthsText_(c.Months), landlord: hmYes_(c.Landlord), onCalendar: typeof tkOn_ === 'function' ? tkOn_(c['On Calendar']) : false, dueBy: hfYmd_(c['Due By']),
      time: huTime_(c.Time), length: huTime_(c.Time) ? huLen_(c.Length) : '',
      last: st.last, next: st.next, days: st.days, status: st.status, pace: st.pace, task: t ? { id: huText_(t[0]), due: hmYmd_(t[3]) } : null };
  }).sort(function(a, b) { return a.next < b.next ? -1 : a.next > b.next ? 1 : a.chore.localeCompare(b.chore); });
}

// ---- the tidy --------------------------------------------------------------------------------------

/**
 * Pure: what a one-time tidy would do for this home. chores: every chore (objects by header);
 * tasks: Tasks rows. → [{kind: adopt | merge | trim | remove | landlord, text, detail, ...}]
 */
function huTidyPlan_(home, chores, tasks) {
  var plan = [], renting = huRenting_(home), byKey = {};
  // Hand-made recurring Tasks for upkeep jobs, open and not VERA's.
  var adopt = {};
  tasks.forEach(function(r) {
    var text = huText_(r[1]), cad = huCadence_(r[5]);
    if (huText_(r[4]) !== 'Open' || !cad || /VERA /.test(huText_(r[6])) || !HU_ADOPT_RE_.test(text)) return;
    var k = huKey_(text);
    if (adopt[k]) return;
    var last = '';
    tasks.forEach(function(x) { if (huText_(x[4]) === 'Done' && huText_(x[1]).toLowerCase() === text.toLowerCase()) { var d = hfYmd_(x[8]) || hmYmd_(x[3]); if (d > last) last = d; } });
    adopt[k] = { kind: 'adopt', key: k, taskId: huText_(r[0]), chore: text, cadence: cad, last: last };
  });
  chores.forEach(function(c) {
    if (huText_(c.Home) && huText_(c.Home) !== home.id) return;
    var k = huKey_(c.Chore);
    (byKey[k] = byKey[k] || []).push(c);
  });
  Object.keys(adopt).forEach(function(k) {
    var a = adopt[k], dup = (byKey[k] || []).filter(function(c) { return !huText_(c.Home); });
    a.merge = dup.map(function(c) { return huText_(c.ID); });
    a.text = 'Adopt “' + a.chore + '” from Tasks';
    a.detail = 'Becomes one of ' + home.name + '’s jobs, ' + huPaceWord_(a.cadence) + (a.last ? ', last done ' + a.last : '') + '; its open Task stays, linked. Its history stays.' +
      (dup.length ? ' The same job in Chores (' + dup.map(function(c) { return '“' + huText_(c.Chore) + '”'; }).join(', ') + ') folds into it.' : '');
    plan.push(a);
  });
  // Duplicates in Chores with no Task to adopt: keep the most frequent, give it to the home.
  Object.keys(byKey).forEach(function(k) {
    if (adopt[k] || k.indexOf('n:') === 0) return;
    var g = byKey[k].filter(function(c) { return !huText_(c.Home); });
    if (g.length < 2 || byKey[k].some(function(c) { return huText_(c.Home); })) return;
    var len = function(c) { var p = HU_PACE_[huCadence_(c.Cadence) || 'Annually']; return p[0] || p[1] * 30; };
    var keep = g.slice().sort(function(a, b) { return len(a) - len(b); })[0];
    plan.push({ kind: 'merge', key: k, keep: huText_(keep.ID), drop: g.filter(function(c) { return c !== keep; }).map(function(c) { return huText_(c.ID); }),
      text: 'Merge ' + g.map(function(c) { return '“' + huText_(c.Chore) + '”'; }).join(' + '),
      detail: 'One job for ' + home.name + ': “' + huText_(keep.Chore) + '”, ' + huPaceWord_(huCadence_(keep.Cadence) || 'Annually') + '.' });
  });
  // A stray space in Cadence ("Annually ") makes a chore look like no cadence VERA knows.
  chores.forEach(function(c) {
    var raw = String(c.Cadence == null ? '' : c.Cadence);
    if (raw !== raw.trim() && huCadence_(raw)) plan.push({ kind: 'trim', id: huText_(c.ID), cadence: huCadence_(raw), text: 'Fix “' + huText_(c.Chore) + '”', detail: 'Its cadence said “' + raw + '” with a space, so it wasn’t counted as ' + huPaceWord_(huCadence_(raw)) + '.' });
  });
  // Renting: the building's jobs are the landlord's.
  if (renting) chores.forEach(function(c) {
    if (huText_(c.Home) && huText_(c.Home) !== home.id) return;
    var k = huKey_(c.Chore);
    if (['gutters', 'sump', 'taps-on', 'taps-off'].indexOf(k) !== -1) plan.push({ kind: 'remove', id: huText_(c.ID), text: 'Remove “' + huText_(c.Chore) + '”', detail: 'The landlord’s building: not your job while you rent.' });
    else if ((k === 'furnace' || k === 'ac') && !hmYes_(c.Landlord)) plan.push({ kind: 'landlord', id: huText_(c.ID), text: 'Ask the landlord: “' + huText_(c.Chore) + '”', detail: 'A yearly reminder to ask the landlord, instead of doing it yourself.' });
  });
  return plan;
}

/** Pure: a pace in words. */
function huPaceWord_(c) {
  return { Daily: 'every day', Weekly: 'every week', Biweekly: 'every 2 weeks', Monthly: 'every month', Bimonthly: 'every 2 months', Quarterly: 'every 3 months', Semiannually: 'every 6 months', Annually: 'every year', Seasonal: 'every year, by a date' }[c] || 'every year';
}

// ---- web ---------------------------------------------------------------------------------------------

function huHome_(id) { return hmHomes_().filter(function(h) { return h.id === id; })[0]; }

/** POST home_upkeep_save { home, id?, chore, cadence, busyCadence, busyMonths, months, landlord, lastDone, dueBy } */
function webHomeUpkeepSave_(body) {
  var b = body || {}, home = huHome_(huText_(b.home));
  if (!home) return { ok: false, error: 'That home is gone.' };
  var chore = huText_(b.chore).slice(0, 120), cad = huCadence_(b.cadence), busy = huCadence_(b.busyCadence);
  if (!chore) return { ok: false, error: 'Name the job.' };
  if (/^[=+@]/.test(chore)) return { ok: false, error: 'A job can’t start with =, + or @.' };
  if (!cad) return { ok: false, error: 'Pick how often.' };
  var busyMonths = huText_(b.busyMonths), months = huText_(b.months);
  if (busy && !huMonths_(busyMonths)) return { ok: false, error: 'Pick the months for the other pace.' };
  if (months && !huMonths_(months)) return { ok: false, error: 'Those months don’t read as months.' };
  var last = hfYmd_(b.lastDone), today = hmToday_();
  if (last > today) return { ok: false, error: 'Last done can’t be in the future.' };
  var next = hfYmd_(b.dueBy);
  if (next && next < today) return { ok: false, error: 'The next date can’t be in the past.' };
  var time = huTime_(b.time), mins = huLen_(b.length);
  if (huText_(b.time) && !time) return { ok: false, error: 'That time doesn’t read as a time (e.g. 10:00 AM).' };
  var out = tiLocked_(function() {
    var ch = huChores_(), sheet = ch.sheet, id = huText_(b.id), c = id ? huReadChores_(sheet).filter(function(x) { return huText_(x.ID) === id; })[0] : null;
    if (id && !c) return { ok: false, error: 'That job is gone.' };
    var row = c ? c._row : null;
    if (!c) {
      id = 'ch_' + Date.now() + (typeof veraIdTail_ === 'function' ? veraIdTail_('_') : '');
      var nr = {}; nr.ID = id; nr.Chore = chore; nr.Cadence = cad; nr.Sort = sheet.getLastRow(); nr.Checked = false; nr['Checked At'] = ''; nr['Added Date'] = today; nr['Last Done'] = ''; nr['Due By'] = '';
      sheet.appendRow(CHORES_HEADERS.map(function(h) { return nr[h]; }));
      row = sheet.getLastRow();
    }
    var set = function(h, v) { sheet.getRange(row, (CHORES_HEADERS.indexOf(h) !== -1 ? CHORES_HEADERS.indexOf(h) : ch.col(h)) + 1).setValue(v); };
    set('Chore', chore); set('Cadence', cad); set('Home', home.id); set('Busy Cadence', busy); set('Busy Months', busy && busyMonths ? "'" + busyMonths : ''); set('Months', months ? "'" + months : '');   // as text: a bare "4-10" becomes a date
    set('Landlord', b.landlord === true || String(b.landlord) === 'true' ? 'Yes' : '');
    if ('onCalendar' in b) set('On Calendar', b.onCalendar === true || String(b.onCalendar) === 'true');   // #297: its Task shows on Joint Chaos
    if ('lastDone' in b) set('Last Done', last);
    if ('dueBy' in b) set('Due By', hfYmd_(b.dueBy));
    // The time slot, as text (a bare "10:00" becomes a time value); blank = all day.
    if ('time' in b) { set('Time', time ? "'" + time : ''); set('Length', time ? mins : ''); }
    return { ok: true, id: id };
  });
  if (!out.ok) return out;
  _huSlotCache_ = null;
  var s = huSyncTasks_();
  var cal = String(b.onCalendar) === 'true' || b.onCalendar === true;
  return { ok: true, id: out.id, made: s.made, message: 'Saved “' + chore + '”' + (next ? ', next on ' + huNice_(next) + ', then ' + cad.toLowerCase() + ' from that visit' : '') +
    (cal ? '. Its next Task shows on Joint Chaos' + (time ? ', ' + huSlotText_(time, mins) : ', all day') + '.' : '.') };
}

/** POST home_upkeep_done { id } — logs today: its open Task is ticked, the next one made. */
function webHomeUpkeepDone_(body) {
  var id = huText_(body && body.id), today = hmToday_();
  var c = huReadChores_(hfChoresSheet_()).filter(function(x) { return huText_(x.ID) === id; })[0];
  if (!c || !huText_(c.Home)) return { ok: false, error: 'That job is gone.' };
  huTickTask_(huText_(c.Home), id, today);
  var s = huSyncTasks_();
  if (!s.logged) { // no open Task to tick (e.g. a past home): log it straight
    hfChoresSheet_().getRange(c._row, CHORES_HEADERS.indexOf('Last Done') + 1).setValue(today);
    var due = hfYmd_(c['Due By']);   // a one-off Next date that's been reached clears, as in huSyncTasks_
    if (due && due <= today && (huCadence_(c.Cadence) || 'Annually') !== 'Seasonal') hfChoresSheet_().getRange(c._row, CHORES_HEADERS.indexOf('Due By') + 1).setValue('');
  }
  return { ok: true, made: s.made };
}

/** POST home_upkeep_delete { id } — the job goes, and its open Task with it. */
function webHomeUpkeepDelete_(body) {
  var id = huText_(body && body.id);
  var r = tiLocked_(function() {
    var sheet = hfChoresSheet_(), c = huReadChores_(sheet).filter(function(x) { return huText_(x.ID) === id; })[0];
    if (!c || !huText_(c.Home)) return { ok: false, error: 'That job is gone.' };
    sheet.deleteRow(c._row);
    return { ok: true };
  });
  if (r.ok) huSyncTasks_();
  return r;
}

/** POST home_upkeep_starter { home } — the renting or owning list; skips any job already there. */
function webHomeUpkeepStarter_(body) {
  var home = huHome_(huText_(body && body.home));
  if (!home) return { ok: false, error: 'That home is gone.' };
  var list = huRenting_(home) ? HU_STARTER_RENT_ : HU_STARTER_OWN_, today = hmToday_();
  var added = tiLocked_(function() {
    var ch = huChores_(), sheet = ch.sheet, have = {};
    huReadChores_(sheet).forEach(function(c) { var hh = huText_(c.Home); if (!hh || hh === home.id) have[huKey_(c.Chore)] = 1; });
    var n = 0;
    list.forEach(function(s, i) {
      if (have[huKey_(s[0])]) return;
      var nr = {}; nr.ID = 'ch_' + Date.now() + '_' + i; nr.Chore = s[0]; nr.Cadence = s[1]; nr.Sort = sheet.getLastRow(); nr.Checked = false; nr['Checked At'] = ''; nr['Added Date'] = today;
      nr['Last Done'] = ''; nr['Due By'] = s[2] ? hfNextMonthDay_(s[2], today) : '';
      sheet.appendRow(CHORES_HEADERS.map(function(h) { return nr[h]; }));
      var row = sheet.getLastRow();
      sheet.getRange(row, ch.col('Home') + 1).setValue(home.id);
      if (s[3]) sheet.getRange(row, ch.col('Landlord') + 1).setValue('Yes');
      n++;
    });
    return n;
  });
  var s = huSyncTasks_();
  return { ok: true, added: added, made: s.made };
}

/** POST home_upkeep_tidy { home } — does the one-time tidy the 🔧 Upkeep tab offers. */
function webHomeUpkeepTidy_(body) {
  var home = huHome_(huText_(body && body.home));
  if (!home) return { ok: false, error: 'That home is gone.' };
  var today = hmToday_();
  var done = tiLocked_(function() {
    var ch = huChores_(), sheet = ch.sheet, chores = huReadChores_(sheet), tasks = huTasksSheet_(), rows = hmTaskRows_();
    var plan = huTidyPlan_(home, chores, rows), drop = {}, col = function(h) { return (CHORES_HEADERS.indexOf(h) !== -1 ? CHORES_HEADERS.indexOf(h) : ch.col(h)) + 1; };
    var byId = {}; chores.forEach(function(c) { byId[huText_(c.ID)] = c; });
    plan.forEach(function(p) {
      if (p.kind === 'adopt') {
        var id = 'ch_' + Date.now() + '_' + p.key.replace(/[^a-z]/g, '');
        var nr = {}; nr.ID = id; nr.Chore = p.chore; nr.Cadence = p.cadence; nr.Sort = sheet.getLastRow(); nr.Checked = false; nr['Checked At'] = ''; nr['Added Date'] = today; nr['Last Done'] = p.last; nr['Due By'] = '';
        sheet.appendRow(CHORES_HEADERS.map(function(h) { return nr[h]; }));
        sheet.getRange(sheet.getLastRow(), col('Home')).setValue(home.id);
        p.merge.forEach(function(x) { drop[x] = 1; });
        // Its open Task becomes the job's Task: tagged, and VERA dates the next one (not the Recurring column).
        if (tasks) rows.forEach(function(r, i) { if (huText_(r[0]) !== p.taskId) return;
          tasks.getRange(i + 2, 6).setValue('');
          tasks.getRange(i + 2, 7).setValue(HU_TAG_ + home.id + '|' + id + ' (from Household › Homes › Upkeep)' + (huText_(r[6]) ? ' ' + huText_(r[6]) : '')); });
      } else if (p.kind === 'merge') {
        sheet.getRange(byId[p.keep]._row, col('Home')).setValue(home.id);
        sheet.getRange(byId[p.keep]._row, col('Cadence')).setValue(huCadence_(byId[p.keep].Cadence) || 'Annually');
        p.drop.forEach(function(x) { drop[x] = 1; });
      } else if (p.kind === 'trim') {
        if (byId[p.id]) sheet.getRange(byId[p.id]._row, col('Cadence')).setValue(p.cadence);
      } else if (p.kind === 'remove') {
        drop[p.id] = 1;
      } else if (p.kind === 'landlord') {
        var c = byId[p.id];
        if (c) { sheet.getRange(c._row, col('Home')).setValue(home.id); sheet.getRange(c._row, col('Landlord')).setValue('Yes'); }
      }
    });
    chores.filter(function(c) { return drop[huText_(c.ID)]; }).sort(function(a, b) { return b._row - a._row; }).forEach(function(c) { sheet.deleteRow(c._row); });
    return plan.length;
  });
  var s = huSyncTasks_();
  return { ok: true, changes: done, made: s.made };
}

/** Nightly: every home's upkeep Tasks in step (a Task ticked in the sheet logs its job). */
function huNightly_() {
  var s = huSyncTasks_();
  try { s.trashMoved = typeof haTrashShift_ === 'function' ? haTrashShift_() : 0; } catch (e) { Logger.log('home upkeep: trash away shift — ' + e.message); }
  Logger.log('home upkeep: ' + s.logged + ' logged, ' + s.made + ' Task(s) made, ' + s.ended + ' removed' + (s.trashMoved ? ', ' + s.trashMoved + ' trash night(s) moved past the trip' : ''));
  return s;
}
