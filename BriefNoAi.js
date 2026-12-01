// ============================================================
// VERA — BriefNoAi.js  (issue #260, phase 5a: flags and briefings without AI)
// ============================================================
//
// Templates built only from data VERA has already measured. Each is used when the AI call for that
// part fails or AI is off, so the email, memo or flag still goes out, just plainer, and says it was
// written without AI. All pure: no sheet, no network.
//
//   bnFlags_        nightly flags: overdue and due-soon tasks, untouched tasks, unanswered invitations
//   bnDayPlan_      morning "Your Day, Sequenced": today's events in order, back-to-back and travel
//                   warnings, the busiest day ahead, one task in the first free window
//   bnTrend_        weekly trend note: what improved, what needs attention, one thing for next week
//   bnMonthly_      monthly "one thing to carry forward"
//   bnWellness_     monthly health note: the month's direction for sleep, energy, steps, gym, habits
//   bnFlightTips_   travel day: the body-clock tips from the time-zone change (already measured)
//   bnTravelDay_    travel day: a tagline, the day in order, one tip
//   bnWeekendMemo_  the weekend memo (it used to be dropped entirely when AI was down)

var BN_MARK_ = 'Written without AI';
var BN_MAX_FLAGS_ = 10;

function bnStr_(v, max) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max || 200); }
function bnPlural_(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }
function bnHm_(s) {
  var m = String(s || '').match(/(\d{1,2}):(\d{2})/); if (!m) return '';
  var h = Number(m[1]); return ((h + 11) % 12 + 1) + ':' + m[2] + (h < 12 ? ' AM' : ' PM');
}
function bnMins_(s) { var m = String(s || '').match(/(\d{1,2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; }

// ---- nightly flags -----------------------------------------------------------------------

/**
 * Pure: flags without AI → [{source, flag, reason, urgency, key}], most urgent first, at most 10.
 * tasks: getOpenTasks(); events: upcoming events (daysUntil, myStatus, title, start).
 */
function bnFlags_(events, tasks) {
  var out = [];
  (tasks || []).forEach(function(t) {
    var name = bnStr_(t.task, 90), id = bnStr_(t.id, 40);
    if (!name || !id) return;
    if (t.isOverdue) {
      var late = t.daysUntilDue != null ? -Number(t.daysUntilDue) : null;
      out.push({ source: 'Tasks', flag: 'Overdue: ' + name, urgency: late != null && late > 7 ? 'High' : 'Medium',
        reason: 'Due ' + (t.dueDate || 'earlier') + (late != null && late > 0 ? ' (' + bnPlural_(late, 'day') + ' ago)' : '') + '. Do it, move it, or drop it.', key: 'noai_overdue_' + id });
    } else if (t.daysUntilDue != null && Number(t.daysUntilDue) >= 0 && Number(t.daysUntilDue) <= 1) {
      out.push({ source: 'Tasks', flag: (Number(t.daysUntilDue) === 0 ? 'Due today: ' : 'Due tomorrow: ') + name, urgency: 'Medium', reason: 'Due ' + t.dueDate + '.', key: 'noai_due_' + id });
    } else if (t.isNeglected) {
      out.push({ source: 'Tasks', flag: 'Untouched for ' + bnPlural_(Number(t.ageInDays) || 0, 'day') + ': ' + name, urgency: 'Low',
        reason: 'Still open with no due date. Give it a date or let it go.', key: 'noai_stale_' + id });
    }
  });
  (events || []).forEach(function(e) {
    if (String(e.myStatus || '').indexOf('invited') !== 0 || e.daysUntil == null || e.daysUntil > 7) return;
    out.push({ source: 'Calendar', flag: 'Not answered yet: ' + bnStr_(e.title, 90), urgency: e.daysUntil <= 2 ? 'High' : 'Medium',
      reason: 'On ' + String(e.start || '').slice(0, 10) + '. Reply yes or no so the organiser knows.', key: 'noai_rsvp_' + bnStr_(e.title, 40).toLowerCase().replace(/[^a-z0-9]+/g, '-') + '_' + String(e.start || '').slice(0, 10) });
  });
  var rank = { High: 0, Medium: 1, Low: 2 };
  out.forEach(function(f) { f.reason += ' (' + BN_MARK_ + '.)'; });
  return out.sort(function(a, b) { return rank[a.urgency] - rank[b.urgency]; }).slice(0, BN_MAX_FLAGS_);
}

// ---- morning: your day, sequenced ------------------------------------------------------------

/**
 * Pure: the day plan in the AI's shape → {sequence, weekNote, taskSuggestions, noAi}.
 * todayEvents: [{title, start:'yyyy-MM-dd HH:mm', end, location}]; freeFrom: 'HH:mm' or '';
 * weekLoad: {daysAhead: count}; dayNames: {daysAhead: 'Thursday'}; tasks: [title]; capMode.
 */
function bnDayPlan_(todayEvents, freeFrom, weekLoad, dayNames, tasks, capMode) {
  var ev = (todayEvents || []).slice().sort(function(a, b) { return String(a.start) < String(b.start) ? -1 : 1; });
  var seq = ev.map(function(e, i) {
    var st = String(e.start || '').split(' ')[1] || '', en = String(e.end || '').split(' ')[1] || '', nx = ev[i + 1], note = 'Keep as scheduled';
    if (nx) {
      var gap = bnMins_(String(nx.start).split(' ')[1]) - bnMins_(en);
      var moved = e.location && nx.location && bnStr_(e.location).toLowerCase() !== bnStr_(nx.location).toLowerCase();
      if (gap != null && gap < 0) note = 'Overlaps ' + bnStr_(nx.title, 40);
      else if (moved && gap != null && gap < 30) note = 'Only ' + gap + ' min to get to ' + bnStr_(nx.location, 40);
      else if (gap != null && gap < 10) note = 'Back to back with ' + bnStr_(nx.title, 40);
    }
    return { title: bnStr_(e.title, 80), suggestedTime: bnHm_(st), note: note };
  });
  var days = Object.keys(weekLoad || {}), weekNote = null;
  if (days.length) {
    var total = days.reduce(function(t, d) { return t + weekLoad[d]; }, 0), avg = total / days.length;
    var busiest = days.sort(function(a, b) { return weekLoad[b] - weekLoad[a]; })[0];
    if (weekLoad[busiest] >= 4 && weekLoad[busiest] >= avg * 1.5) weekNote = (dayNames && dayNames[busiest] || 'One day') + ' looks heavy (' + bnPlural_(weekLoad[busiest], 'event') + '): keep it light around it.';
  }
  var sugg = null;
  if (capMode !== 'busy' && freeFrom && (tasks || []).length) sugg = [{ task: bnStr_(tasks[0], 80), window: 'from ' + bnHm_(freeFrom) }];
  return { sequence: seq, weekNote: weekNote, taskSuggestions: sugg, noAi: true };
}

// ---- weekly trend note -----------------------------------------------------------------------

/** Metrics where lower is better (flags, overdue, unpaid); everything else higher is better. */
var BN_LOWER_BETTER_ = /flags|overdue|unpaid|open_tasks/;

/**
 * Pure: 3 sentences from this week vs last → '' when nothing moved.
 * curr, prev: {metricKey: number}; labels: {metricKey: 'Overdue tasks'}.
 */
function bnTrend_(curr, prev, labels) {
  var moves = Object.keys(curr || {}).filter(function(k) { return prev && prev[k] != null && curr[k] !== prev[k]; }).map(function(k) {
    var d = curr[k] - prev[k], good = BN_LOWER_BETTER_.test(k) ? d < 0 : d > 0;
    return { k: k, d: d, good: good, label: (labels && labels[k]) || k.replace(/_/g, ' '), size: Math.abs(d) / Math.max(1, Math.abs(prev[k])) };
  }).sort(function(a, b) { return b.size - a.size; });
  if (!moves.length) return '';
  var say = function(m) { return m.label.toLowerCase() + ' ' + (m.d > 0 ? 'up ' : 'down ') + Math.abs(m.d); };
  var up = moves.filter(function(m) { return m.good; }), down = moves.filter(function(m) { return !m.good; });
  var s = [];
  s.push(up.length ? 'Better this week: ' + up.slice(0, 2).map(say).join(', ') + '.' : 'Nothing improved on last week.');
  s.push(down.length ? 'Needs attention: ' + down.slice(0, 2).map(say).join(', ') + '.' : 'Nothing slipped.');
  s.push(down.length ? 'Next week: get ' + down[0].label.toLowerCase() + ' back to ' + prev[down[0].k] + '.' : 'Next week: keep the same rhythm.');
  return s.join(' ') + ' (' + BN_MARK_ + '.)';
}

// ---- monthly review: one thing to carry forward --------------------------------------------------

/** Pure: one sentence from the review's own numbers, or ''. */
function bnMonthly_(reviewText) {
  var t = String(reviewText || ''), m;
  if ((m = t.match(/(\d+)\s+overdue/i)) && Number(m[1]) > 0) return 'Start next month by clearing the ' + bnPlural_(Number(m[1]), 'overdue task') + ' before adding new ones. (' + BN_MARK_ + '.)';
  if ((m = t.match(/oldest unresolved[^:\n]*:\s*([^\n(]+)/i))) return 'Close out “' + bnStr_(m[1], 60) + '” early next month: it has been open the longest. (' + BN_MARK_ + '.)';
  if ((m = t.match(/(\d+)\s+(?:vacation )?days? (?:left|remaining)/i)) && Number(m[1]) >= 5) return 'You have ' + m[1] + ' days of leave left: put a date on the next one. (' + BN_MARK_ + '.)';
  return '';
}

// ---- monthly health note ---------------------------------------------------------------------------

/**
 * Pure: a short note from 2–4 weeks of wellness data (oldest first) → ''.
 * weeks: [{sleep_hours_avg, energy_avg, mood_avg, steps_avg, gym_sessions, habit_completion_pct}].
 */
function bnWellness_(weeks) {
  var w = (weeks || []).filter(Boolean); if (w.length < 2) return '';
  var first = w[0], last = w[w.length - 1], lines = [];
  var dir = function(k, label, unit, fmt) {
    if (first[k] == null || last[k] == null || first[k] === last[k]) return;
    lines.push(label + ' ' + (last[k] > first[k] ? 'rose' : 'fell') + ' from ' + fmt(first[k]) + unit + ' to ' + fmt(last[k]) + unit);
  };
  var one = function(x) { return Math.round(x * 10) / 10; }, int = function(x) { return Math.round(x).toLocaleString(); };
  dir('sleep_hours_avg', 'Sleep', 'h', one); dir('energy_avg', 'Energy', '/5', one); dir('mood_avg', 'Mood', '/5', one); dir('steps_avg', 'Steps', '', int); dir('habit_completion_pct', 'Habits', '%', int);
  var gyms = w.map(function(x) { return x.gym_sessions || 0; });
  lines.push('Gym ' + Math.min.apply(null, gyms) + (Math.min.apply(null, gyms) !== Math.max.apply(null, gyms) ? '–' + Math.max.apply(null, gyms) : '') + ' sessions a week');
  var sleepUp = first.sleep_hours_avg != null && last.sleep_hours_avg != null && last.sleep_hours_avg > first.sleep_hours_avg;
  var energyUp = first.energy_avg != null && last.energy_avg != null && last.energy_avg > first.energy_avg;
  var tip = first.sleep_hours_avg != null && last.sleep_hours_avg != null && last.sleep_hours_avg < 7 ? 'Next month: aim for 7 hours of sleep first; it moves the rest.'
    : gyms[gyms.length - 1] < 2 ? 'Next month: book two gym sessions into the calendar each week.'
    : 'Next month: keep the routine that got you here.';
  return lines.join('. ') + '.' + (sleepUp && energyUp ? ' More sleep came with more energy.' : '') + ' ' + tip + ' (' + BN_MARK_ + '.)';
}

// ---- travel day ----------------------------------------------------------------------------------

/** Pure: the body-clock tips from the measured time-zone change (hours; west negative). */
function bnFlightTips_(offsetHrs) {
  if (offsetHrs == null || !isFinite(offsetHrs)) return {};
  var h = Math.abs(Math.round(offsetHrs));
  if (h === 0) return { pre_trip_tip: 'Same time zone: no need to shift your sleep before you go.', arrival_tip: 'No adjustment needed; morning daylight helps you feel fresh.' };
  if (offsetHrs < 0) return { pre_trip_tip: 'Heading west ' + bnPlural_(h, 'hour') + ': go to bed a little later for a couple of nights before.', arrival_tip: 'Stay awake until local bedtime and get evening light to reset your body clock.' };
  return { pre_trip_tip: 'Heading east ' + bnPlural_(h, 'hour') + ': go to bed a little earlier for a few nights before.', arrival_tip: 'Avoid long naps on arrival and sleep at local bedtime; get morning light.' };
}

/**
 * Pure: the travel-day panel → {tagline, narrative, tip}. rows: today's Itinerary rows sorted by time
 * (row[2] type, [3] title, [5] start, [7] location); dayCtx: {kind, n, total}.
 */
function bnTravelDay_(rows, tripLabel, dayCtx) {
  var items = (rows || []).filter(function(r) { return bnStr_(r[3]); });
  if (!items.length) return null;
  var k = (dayCtx && dayCtx.kind) || '', label = bnStr_(tripLabel, 60);
  var tagline = k === 'departure' ? 'Off to ' + label + ' today.' : k === 'return' ? 'Heading home from ' + label + '.'
    : dayCtx && dayCtx.n && dayCtx.total ? label + ': day ' + dayCtx.n + ' of ' + dayCtx.total + '.' : label + ' today.';
  var lines = items.map(function(r) { var t = bnHm_(r[5]); return (t ? t + ': ' : '') + bnStr_(r[3], 80) + (bnStr_(r[7]) ? ' (' + bnStr_(r[7], 60) + ')' : ''); });
  var flight = items.filter(function(r) { return /flight/i.test(String(r[2])); })[0];
  var tip = flight ? 'Check the flight status before you leave, and keep the confirmation handy.' : k === 'return' ? 'Leave a little slack before checkout.' : 'Keep the confirmations for today’s bookings handy.';
  return { tagline: tagline, narrative: 'Today, in order: ' + lines.join('; ') + '. (' + BN_MARK_ + '.)', tip: tip, noAi: true };
}

// ---- the weekend memo ----------------------------------------------------------------------------

/**
 * Pure: a plain weekend memo from what the planner already gathered → {memo, activities:[], localEvents}.
 * o: {weekendCapacity:{type, note}, events:[{title|summary}], weekendWishes:[string], localEvents:[{title|name}]}.
 */
function bnWeekendMemo_(o) {
  o = o || {};
  var cap = o.weekendCapacity || {}, parts = [];
  parts.push(cap.note ? 'This weekend: ' + bnStr_(cap.note, 160) + '.' : 'Here is the weekend at a glance.');
  var ev = (o.events || []).map(function(e) { return bnStr_(typeof e === 'string' ? e : e.title || e.summary, 60); }).filter(String).slice(0, 5);
  if (ev.length) parts.push('Already planned: ' + ev.join(', ') + '.');
  var wish = (o.weekendWishes || []).map(function(w) { return bnStr_(w, 80); }).filter(String).slice(0, 3);
  if (wish.length) parts.push('From your weekend wishes: ' + wish.join('; ') + '.');
  if (cap.type === 'busy' || ev.length >= 4) parts.push('It is a full one: leave Sunday evening free if you can.');
  else if (!ev.length) parts.push('Nothing is booked yet: a good weekend for one of the wishes above.');
  parts.push('(' + BN_MARK_ + '. The usual suggestions come back with AI.)');
  var locals = (o.localEvents || []).slice(0, 3).filter(function(e) { return e && (e.title || e.name); });
  return { memo: parts.join('\n\n'), activities: [], localEvents: locals, noAi: true };
}
