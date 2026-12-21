// ============================================================
// TestsPage.js — System › Checks › Tests: "will it go out?" for every scheduled email
// ============================================================
//
// Two questions per message. READY? runs the gates the real run passes — its trigger, its
// switches (Feature Flags, Notifications, the sender's own Config row), who it goes to, what
// it reads, the mail quota, how the last real one went — and sends nothing. SEND A TEST
// builds the real thing through the same code and emails it to you as "TEST · …".
//
// The gates here are the senders' own, read the same way (the same Config comparisons, the
// same notifDeliveryFrom_ and featureOffStep_), so "ready" means nothing is in the way
// right now. A test writes nothing that changes VERA: no markers, no latches, no history.
//
// Readiness is free: no AI. It runs each morning on its own (hourlyCheck, from 6:00) and
// whenever you press Refresh now; the result is kept in the VERA store for the page and
// the Home dot.
//
// Pure builders (trMorning_, trMemo_, trTravelDay_, trPreTrip_, trPostTrip_) take an
// environment from trEnv_(), so tests need no Google.

var TR_STORE_KEY_ = 'TESTS_READY';
var TR_MORNING_FROM_HOUR_ = 6;   // the morning check runs on the first hourly check from 6:00

/** Pure: one checklist line. lvl 'ok' | 'warn' | 'bad' | 'off'; fix names where to fix it.
 *  'off' is a switch you turned off yourself: its Notifications row or its Feature Flag. It's your
 *  choice, not a fault, so it's grey: no Home dot, not counted as "won't go out", not posted at 6 AM.
 *  Red stays for something that is on but still won't happen (a Config row, a trigger, Slack). */
function trCheck_(lvl, text, fix) { return { lvl: lvl, text: text, fix: fix || '' }; }

/** Pure: the verdict from the checks. 'off' wins (you turned it off, so the rest doesn't matter),
 *  then a 'bad', then a 'warn'. */
function trVerdict_(checks) {
  var by = function(l) { return (checks || []).filter(function(c) { return c.lvl === l; }); };
  var off = by('off'), bad = by('bad'), warn = by('warn');
  var top = off[0] || bad[0] || warn[0];
  return top ? { lvl: top.lvl, why: top.text, fix: top.fix } : { lvl: 'ok', why: '', fix: '' };
}

/** Pure: an item, with its verdict. */
function trItem_(key, title, sched, next, checks, extra) {
  var v = trVerdict_(checks);
  var o = { key: key, title: title, sched: sched, next: next || '', checks: checks, lvl: v.lvl, why: v.why, fix: v.fix };
  Object.keys(extra || {}).forEach(function(k) { o[k] = extra[k]; });
  return o;
}

/** Pure: the hour as "7:00 AM". */
function trHourLabel_(h) { h = Number(h) || 0; return (h % 12 || 12) + ':00 ' + (h < 12 ? 'AM' : 'PM'); }

/** Pure: the next time at `hour` (on `weekday` 0–6 if given), from now. → Date */
function trNextAt_(now, hour, weekday) {
  var d = new Date(now.getTime()); d.setMinutes(0, 0, 0); d.setHours(hour);
  if (weekday == null) { if (d <= now) d.setDate(d.getDate() + 1); return d; }
  var add = (weekday - d.getDay() + 7) % 7;
  d.setDate(d.getDate() + add);
  if (d <= now) d.setDate(d.getDate() + 7);
  return d;
}

/** Pure: "today 7:00 AM", "tomorrow 7:00 AM", "Wed Dec 16, 8:00 AM". */
function trWhen_(d, now) {
  var day = function(x) { return new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(); };
  var diff = Math.round((day(d) - day(now)) / 86400000);
  var t = trHourLabel_(d.getHours());
  if (diff === 0) return 'today ' + t;
  if (diff === 1) return 'tomorrow ' + t;
  var W = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return W[d.getDay()] + ' ' + M[d.getMonth()] + ' ' + d.getDate() + ', ' + t;
}

/** Pure: "Dec 22" from yyyy-MM-dd. */
function trDay_(iso) {
  var M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? M[Number(m[2]) - 1] + ' ' + Number(m[3]) : String(iso || '');
}
/** Pure: yyyy-MM-dd plus n days. */
function trAddDays_(iso, n) { var d = new Date(String(iso) + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

/** Pure: the checks every email shares — the mail quota and who it goes to. */
function trMailChecks_(env) {
  var out = [];
  out.push(env.recipient ? trCheck_('ok', 'Goes to you') : trCheck_('bad', 'No recipient: VERA’s owner email isn’t set', 'config'));
  if (env.quota == null) out.push(trCheck_('warn', 'Couldn’t read today’s mail quota'));
  else if (env.quota < 1) out.push(trCheck_('bad', 'The mail quota is used up for today'));
  else if (env.quota < 20) out.push(trCheck_('warn', 'Only ' + env.quota + ' emails left in today’s quota'));
  else out.push(trCheck_('ok', 'Mail quota: ' + env.quota + ' left today'));
  return out;
}
/** Pure: the calendar read, as a check. */
function trCalCheck_(env, what) {
  return env.cal && env.cal.ok ? trCheck_('ok', (what || 'Calendar') + ' reads fine') : trCheck_('bad', 'The calendar can’t be read' + (env.cal && env.cal.err ? ': ' + env.cal.err : ''), 'conn');
}
/** Pure: a Config switch the sender itself reads as `(cfg[k] || 'true') === 'false'`. */
function trCfgOff_(cfg, k, lower) { var v = String(cfg[k] == null ? '' : cfg[k]); return lower ? v.toLowerCase() === 'false' : (v || 'true') === 'false'; }
/** Pure: the last real run from the Run Log, as a check. */
function trLastCheck_(run, now) {
  if (!run) return trCheck_('ok', 'No real run in the Run Log yet');
  var st = String(run.status || ''), at = String(run.started || '').replace('T', ' ').slice(0, 16);
  if (st === 'Failed' || st === 'Cut off') return trCheck_('warn', 'Last real one: ' + st + ' (' + at + ')', 'runlog');
  return trCheck_('ok', 'Last real one: ' + (st || 'ran') + ' (' + at + ')');
}

// ---- One per email ------------------------------------------------------------------

function trMorning_(env) {
  var cfg = env.cfg, hour = env.morningHour, c = [];
  c.push(env.triggers.morningNudge ? trCheck_('ok', 'Its trigger is set: daily at ' + trHourLabel_(hour)) : trCheck_('bad', 'Its trigger is missing (morningNudge)', 'setup'));
  var dl = env.delivery('morning_briefing');
  c.push(dl === 'off' ? trCheck_('off', 'Notifications › Morning email is Off', 'notifications') : trCheck_('ok', 'Notifications › Morning email is on'));
  if (dl !== 'off' && env.channel('morning_briefing') !== 'email') c.push(trCheck_('warn', 'It goes to Slack #' + env.channel('morning_briefing') + ', not by email', 'notifications'));
  if (env.away && env.away.on) c.push(trCheck_('warn', 'Away mode is on' + (env.away.until ? ' until ' + trDay_(env.away.until) : '') + ': the away edition goes instead'));
  c.push(env.flagsTab ? trCheck_('ok', 'The Flags tab reads fine') : trCheck_('bad', 'The Flags tab is missing'));
  c.push(trCalCheck_(env, 'Calendar'));
  c = c.concat(trMailChecks_(env));
  c.push(trLastCheck_(env.lastRuns.morningNudge, env.now));
  return trItem_('morning', 'Morning email', 'every day · ' + trHourLabel_(hour), trWhen_(trNextAt_(env.now, hour), env.now), c, { ai: true, group: 'emails' });
}

function trMemo_(env) {
  var cfg = env.cfg, c = [], day = env.memoDay, hour = env.memoHour;
  var W = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
  var next = trNextAt_(env.now, hour, day);
  c.push(env.triggers.hourlyCheck ? trCheck_('ok', 'It runs from the hourly check: ' + W[day] + ' at ' + trHourLabel_(hour)) : trCheck_('bad', 'The hourly check’s trigger is missing', 'setup'));
  if (trCfgOff_(cfg, 'reminders_enabled', true)) c.push(trCheck_('bad', 'The hourly check is switched off (reminders_enabled)', 'config'));
  c.push(trCfgOff_(cfg, 'weekend_planner_enabled', true) ? trCheck_('off', 'Weekend planner is off in Feature Flags', 'flags') : trCheck_('ok', 'Weekend planner is on in Feature Flags'));
  var dl = env.delivery('weekend_memo');
  c.push(dl === 'off' ? trCheck_('off', 'Notifications › Weekend memo is Off', 'notifications') : trCheck_('ok', 'Notifications › Weekend memo: Email'));
  // The memo's own cooldown: one within ~6¼ days of the next run stops it.
  if (env.memoLast && next.getTime() - env.memoLast.getTime() < 9000 * 60000) c.push(trCheck_('bad', 'The last one went too recently (' + trWhen_(env.memoLast, env.now) + '): the next run is skipped'));
  else c.push(trCheck_('ok', env.memoLast ? 'Last real one: ' + trWhen_(env.memoLast, env.now) : 'Last real one: none recorded yet'));
  c.push(trCalCheck_(env, 'Calendars'));
  c = c.concat(trMailChecks_(env));
  return trItem_('memo', 'Weekend memo', W[day] + ' · ' + trHourLabel_(hour), trWhen_(next, env.now), c, { ai: true, group: 'emails' });
}

/** Pure: the next trip on now or ahead, soonest first. */
function trNextTrip_(env) { return (env.trips || []).filter(function(t) { return t.end >= env.today; })[0] || null; }

function trTravelDay_(env) {
  var cfg = env.cfg, c = [], t = trNextTrip_(env), next = '';
  c.push(env.triggers.morningNudge ? trCheck_('ok', 'It goes with the morning run at ' + trHourLabel_(env.morningHour)) : trCheck_('bad', 'The morning trigger is missing (morningNudge)', 'setup'));
  if (trCfgOff_(cfg, 'travel_day_briefing_enabled')) c.push(trCheck_('bad', 'travel_day_briefing_enabled is false in Config', 'config'));
  var dl = env.delivery('travel_day_briefing');
  c.push(dl === 'off' ? trCheck_('off', 'Notifications › Travel day briefing is Off', 'notifications') : trCheck_('ok', 'Notifications › Travel day briefing is on (it goes even in quiet hours)'));
  if (t) { c.push(trCheck_('ok', 'Next trip: ' + t.label + ', ' + trDay_(t.start) + ' – ' + trDay_(t.end))); next = (t.current ? 'tomorrow' : trDay_(t.start)) + ' · ' + t.label; }
  else c.push(trCheck_('ok', 'No trip coming up, so nothing to send yet'));
  c.push(trCalCheck_(env, 'Itinerary and calendar'));
  c = c.concat(trMailChecks_(env));
  return trItem_('travel', 'Travel day email', 'each morning of a trip', next, c, { ai: true, group: 'emails' });
}

function trPreTrip_(env) {
  var cfg = env.cfg, c = [], t = (env.trips || []).filter(function(x) { return x.start > env.today; })[0] || null, next = '';
  c.push(env.triggers.nightlyRun ? trCheck_('ok', 'It runs in the nightly run') : trCheck_('bad', 'The nightly run’s trigger is missing', 'setup'));
  var off = env.stepOff('checkPreTripBriefings_');
  if (off) c.push(trCheck_('off', 'Its step is off: ' + off + ' is off in Feature Flags', 'flags'));
  else if (trCfgOff_(cfg, 'pretrip_briefing_enabled')) c.push(trCheck_('bad', 'pretrip_briefing_enabled is false in Config', 'config'));
  else c.push(trCheck_('ok', 'Pre-trip briefing is on'));
  var hrs = parseInt(cfg.pretrip_briefing_hours, 10) || 48;
  if (t) { c.push(trCheck_('ok', t.label + ' leaves ' + trDay_(t.start) + ': brief ' + trDay_(trAddDays_(t.start, -Math.round(hrs / 24))) + ', night before ' + trDay_(trAddDays_(t.start, -1)))); next = trDay_(trAddDays_(t.start, -Math.round(hrs / 24))) + ' · ' + t.label; }
  else c.push(trCheck_('ok', 'No trip coming up, so nothing to send yet'));
  c.push(trCalCheck_(env, 'Trips and calendar'));
  c = c.concat(trMailChecks_(env));
  return trItem_('pre', 'Pre-trip emails', hrs + ' h before · the night before', next, c, { ai: true, group: 'emails' });
}

function trPostTrip_(env) {
  var cfg = env.cfg, c = [], next = '';
  var nudge = parseInt(cfg.posttrip_capture_delay_days, 10); nudge = nudge >= 0 ? nudge : 1;
  var recap = parseInt(cfg.posttrip_recap_delay_days, 10); recap = recap >= 0 ? recap : 2;
  c.push(env.triggers.nightlyRun ? trCheck_('ok', 'It runs in the nightly run') : trCheck_('bad', 'The nightly run’s trigger is missing', 'setup'));
  var off = env.stepOff('checkPostTripCapture_');
  if (off) c.push(trCheck_('off', 'Its step is off: ' + off + ' is off in Feature Flags', 'flags'));
  else if (trCfgOff_(cfg, 'posttrip_capture_enabled')) c.push(trCheck_('bad', 'posttrip_capture_enabled is false in Config', 'config'));
  else c.push(trCheck_('ok', 'Post-trip capture is on'));
  // The trip whose recap is still ahead: one just ended, else the next one.
  var all = (env.past || []).concat(env.trips || []).filter(function(t) { return trAddDays_(t.end, recap) >= env.today; })
    .sort(function(a, b) { return a.end < b.end ? -1 : 1; });
  var t = all[0];
  if (t) { c.push(trCheck_('ok', 'Next: after ' + t.label + ', nudge ' + trDay_(trAddDays_(t.end, nudge)) + ', recap ' + trDay_(trAddDays_(t.end, recap)))); next = trDay_(trAddDays_(t.end, nudge)) + ' · ' + t.label; }
  else c.push(trCheck_('ok', 'No trip to follow up yet'));
  c = c.concat(trMailChecks_(env));
  return trItem_('post', 'Post-trip emails', 'the day after · two days after', next, c, { ai: true, group: 'emails' });
}

// ---- Slack & check-ins (release 2) ----------------------------------------------------

/** Pure: minutes as "6:30 AM". */
function trClock_(m) { var h = Math.floor(m / 60), mm = m % 60; return (h % 12 || 12) + ':' + (mm < 10 ? '0' : '') + mm + ' ' + (h < 12 ? 'AM' : 'PM'); }
/** Pure: the next moment at the day's minute (minuteFor(date) → minutes), from now. → Date */
function trNextMinute_(now, minuteFor) {
  for (var i = 0; i < 8; i++) {
    var d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    var m = minuteFor(d); d.setHours(Math.floor(m / 60), m % 60, 0, 0);
    if (d > now) return d;
  }
  return null;
}
/** Pure: "tomorrow 6:30 AM" (to the minute). */
function trWhenMin_(d, now) { var w = trWhen_(d, now); return w.replace(/\d+:00 (AM|PM)$/, trClock_(d.getHours() * 60 + d.getMinutes())); }

/** Pure: what every Slack message needs — the app, its token, the channel, and replies coming back. */
function trSlackChecks_(env, channelKey, label) {
  var sl = env.slack || {}, out = [];
  if (!sl.token) { out.push(trCheck_('bad', 'Slack isn’t connected: VERA has no bot token', 'conn')); return out; }
  out.push(sl.authOk ? trCheck_('ok', 'VERA’s Slack app answers') : trCheck_('bad', 'VERA’s Slack app doesn’t answer' + (sl.authErr ? ': ' + sl.authErr : ''), 'conn'));
  if (channelKey) out.push(sl[channelKey] ? trCheck_('ok', label + ' channel is set') : trCheck_('bad', 'No ' + label + ' channel is set', 'config'));
  return out;
}
/** Pure: when VERA last got a tap back, as a check. Taps come back through the Slack app's Interactivity URL. */
function trTapCheck_(env) {
  var t = env.slack && env.slack.lastTap;
  if (!t) return trCheck_('warn', 'VERA hasn’t seen a tap on any Slack button yet: send a test check-in and tap it');
  var days = Math.floor((env.now - t) / 86400000);
  return days > 14 ? trCheck_('warn', 'No tap has reached VERA in ' + days + ' days: send a test check-in and tap it')
                   : trCheck_('ok', 'Taps reach VERA (last one ' + (days < 1 ? 'today' : days < 2 ? 'yesterday' : days + ' days ago') + ')');
}
/** Pure: which trigger runs the check-ins: the 15-minute one, else only the hourly check. */
function trTickCheck_(env) {
  if (env.triggers.checkFlightStatuses_) return trCheck_('ok', 'The 15-minute check runs it, to the minute');
  if (env.triggers.hourlyCheck && !trCfgOff_(env.cfg, 'reminders_enabled', true)) return trCheck_('warn', 'Only the hourly check runs it: it can come up to an hour late', 'setup');
  return trCheck_('bad', 'Nothing runs it: the 15-minute and hourly triggers are missing or off', 'setup');
}

function trCheckin_(env, which) {
  var cfg = env.cfg, c = [], key = which === 'morning' ? 'morning_checkin' : 'gym_checkin';
  var wd = env.checkinAt(which, false), we = env.checkinAt(which, true);
  c.push(trTickCheck_(env));
  if (which === 'morning' && trCfgOff_(cfg, 'wellness_log_enabled', true)) c.push(trCheck_('bad', 'wellness_log_enabled is false in Config', 'config'));
  c.push(env.delivery(key) === 'off' ? trCheck_('off', 'Notifications › ' + (which === 'morning' ? 'Morning check-in' : 'Evening check-in') + ' is Off', 'notifications')
                                     : trCheck_('ok', 'Notifications › ' + (which === 'morning' ? 'Morning check-in' : 'Evening check-in') + ' is on'));
  c = c.concat(trSlackChecks_(env, 'chat', '#vera-chat'));
  if (env.holds(key)) c.push(trCheck_('warn', 'Away mode is on' + (env.away && env.away.until ? ' until ' + trDay_(env.away.until) : '') + ': it’s held till you’re back'));
  c.push(trTapCheck_(env));
  var next = trNextMinute_(env.now, function(d) { var w = d.getDay() === 0 || d.getDay() === 6; return which === 'morning' ? (w ? we : wd) : wd; });
  var sched = which === 'morning' ? 'weekdays ' + trClock_(wd) + ' · weekends ' + trClock_(we) : 'every evening · ' + trClock_(wd);
  return trItem_(which === 'morning' ? 'ci_morning' : 'ci_evening', which === 'morning' ? 'Morning check-in' : 'Evening check-in', sched, next ? trWhenMin_(next, env.now) : '', c, { group: 'slack' });
}

function trPushes_(env) {
  var c = trSlackChecks_(env, 'notif', '#vera-notifications');
  var sl = env.slack || {};
  if (sl.token) c.push(sl.actNow ? trCheck_('ok', '#vera-act-now is set') : trCheck_('ok', '#vera-act-now isn’t set: act-now posts go to #vera-notifications'));
  var cap = env.cap, sent = env.pushedToday;
  c.push(sent >= cap ? trCheck_('warn', 'Today’s cap is reached (' + sent + ' of ' + cap + '): other pushes wait for tomorrow’s email, except travel, leaving home and act now')
                     : trCheck_('ok', sent + ' of ' + cap + ' pushes sent today'));
  if (env.quietNow) c.push(trCheck_('ok', 'Quiet hours now: pushes wait for the email, except travel, leaving home and act now'));
  if (env.away && env.away.on) c.push(trCheck_('warn', 'Away mode is on: most pushes are held till you’re back'));
  return trItem_('pushes', 'Pushes', 'act now · flags · movement · leaving home', 'as they come', c, { group: 'slack' });
}

// ---- Scheduled jobs (release 2) --------------------------------------------------------

/** Pure: a run's status as a check line. */
function trRunCheck_(run, label) {
  if (!run) return trCheck_('warn', label + ': no run in the Run Log yet', 'runlog');
  var st = String(run.status || ''), at = String(run.started || '').replace('T', ' ').slice(0, 16);
  if (st === 'Failed' || st === 'Cut off') return trCheck_('bad', label + ': ' + st + ' (' + at + ')', 'runlog');
  if (st === 'Partial') return trCheck_('warn', label + ': Partial (' + at + ')' + (run.skipped ? ' · skipped ' + run.skipped : ''), 'runlog');
  return trCheck_('ok', label + ': ' + (st || 'ran') + ' (' + at + ')');
}

function trNightly_(env) {
  var c = [], h = env.nightHour;
  c.push(env.triggers.nightlyRun ? trCheck_('ok', 'Its trigger is set: every night at ' + trHourLabel_(h)) : trCheck_('bad', 'Its trigger is missing (nightlyRun)', 'setup'));
  c.push(trRunCheck_(env.lastRuns.nightlyRun, 'Last night'));
  var off = env.nightlyOff || [];
  c.push(trCheck_('ok', off.length ? off.length + ' feature' + (off.length === 1 ? '' : 's') + ' off in Feature Flags (' + off.join(', ') + '): their steps skip, which is fine' : 'Every feature it runs is on'));
  return trItem_('nightly', 'Nightly run', 'every night · ' + trHourLabel_(h), trWhen_(trNextAt_(env.now, h), env.now), c, { group: 'jobs' });
}

var TR_JOBS_ = [['hourlyCheck', 'Hourly check', 'every hour'], ['checkFlightStatuses_', 'Flight status & check-ins', 'every 15 min'], ['runEmailScan_', 'Email scan', 'every 30 min'],
  ['scanUSPSMail_', 'USPS mail scan', 'daily'], ['scanHoaWebsite_', 'HOA website scan', 'weekly']];
function trJobs_(env) {
  var c = [], rows = [];
  TR_JOBS_.forEach(function(j) {
    var has = !!env.triggers[j[0]], run = env.lastRuns[j[0]];
    var ck = !has ? trCheck_('bad', j[1] + ': its trigger is missing', 'setup') : trRunCheck_(run, j[1]);
    if (has && !run) ck = trCheck_('ok', j[1] + ': trigger set, no run logged yet');
    c.push(ck);
    rows.push({ fn: j[0], label: j[1], when: j[2], last: run ? (run.status || 'ran') + ' · ' + String(run.started || '').replace('T', ' ').slice(5, 16) : has ? 'no run yet' : 'no trigger', lvl: ck.lvl });
  });
  return trItem_('jobs', 'Hourly · flight status · email · USPS · HOA', 'through the day', '', c, { group: 'jobs', rows: rows });
}

/** Pure: every item, and the summary. */
function trAll_(env) {
  var items = [trMorning_(env), trMemo_(env), trTravelDay_(env), trPreTrip_(env), trPostTrip_(env)];
  if (env.slack) items = items.concat([trCheckin_(env, 'morning'), trCheckin_(env, 'evening'), trPushes_(env)]);
  if (env.nightHour != null) items = items.concat([trNightly_(env), trJobs_(env)]);
  if (env.connRows) items.push(trConnItem_(env.connRows));
  var n = { ok: 0, warn: 0, bad: 0, off: 0 };
  items.forEach(function(i) { n[i.lvl]++; });
  return { ok: true, checkedAt: env.now.toISOString(), day: env.today, items: items, counts: n };
}

// ---- The environment (reads only) ------------------------------------------------------

function trEnv_() {
  var tz = Session.getScriptTimeZone(), now = new Date(), cfg = {};
  try { cfg = getConfigValues() || {}; } catch (e) {}
  var triggers = {};
  try { ScriptApp.getProjectTriggers().forEach(function(t) { triggers[t.getHandlerFunction()] = true; }); } catch (e) {}
  var cal = { ok: false, err: '' };
  try { CalendarApp.getDefaultCalendar().getEvents(now, new Date(now.getTime() + 86400000)); cal.ok = true; } catch (e) { cal.err = String(e.message || e).slice(0, 120); }
  var quota = null; try { quota = MailApp.getRemainingDailyQuota(); } catch (e) {}
  var flagsTab = false; try { flagsTab = !!getSpreadsheet().getSheetByName(TABS.FLAGS); } catch (e) {}
  var away = { on: false }; try { if (typeof awayStatus_ === 'function') away = awayStatus_() || away; } catch (e) {}
  var trips = []; try { trips = (webTestTravelTrips_().trips || []); } catch (e) {}
  var past = []; try { past = ((webListPastTrips_().trips) || []).slice(0, 6).map(function(t) { return { key: t.key, label: t.label, start: t.startDate, end: t.endDate || t.startDate }; }); } catch (e) {}
  var lastRuns = {};
  try { runLogTabsToRead_().forEach(function(t) { var last = t.sheet.getLastRow(); if (last < 2) return; var from = Math.max(2, last - 300 + 1);
    runLogJobs_(t.sheet.getRange(from, 1, last - from + 1, RUN_LOG_HEADERS_.length).getValues(), function(v) { return v instanceof Date ? Utilities.formatDate(v, tz, "yyyy-MM-dd'T'HH:mm") : String(v || ''); }, 1)
      .forEach(function(j) { if (!lastRuns[j.fn]) lastRuns[j.fn] = j.runs[0]; }); }); } catch (e) {}
  var memoLast = null;
  try { var sh = getRemindersMemorySheet_(); if (sh.getLastRow() > 1) { var rows = sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues();
    for (var i = rows.length - 1; i >= 0; i--) if (String(rows[i][0]).trim() === 'weekend_planner') { var d = new Date(rows[i][1]); if (!isNaN(d.getTime())) memoLast = d; break; } } } catch (e) {}
  var slack = { token: false, authOk: false, authErr: '', chat: '', notif: '', actNow: '', lastTap: null };
  try {
    slack.token = isSlackConfigured_();
    if (slack.token) {
      var au = JSON.parse(UrlFetchApp.fetch(SLACK_API + 'auth.test', { method: 'post', headers: { Authorization: 'Bearer ' + getSlackToken_() }, muteHttpExceptions: true }).getContentText() || '{}');
      slack.authOk = !!au.ok; slack.authErr = au.ok ? '' : String(au.error || '');
    }
    slack.chat = getSlackChannelId_('chat'); slack.notif = getSlackChannelId_('notifications');
    var an = veraSetting_('SLACK_ACT_NOW_CHANNEL_ID'); slack.actNow = /^[CG][A-Z0-9]{6,}$/.test(String(an || '')) ? an : '';
    var li = String(veraStateProps_('SLACK').getProperty('SLACK_LAST_INTERACT') || '').split(' ')[0];
    var ld = li ? new Date(li) : null; slack.lastTap = ld && !isNaN(ld.getTime()) ? ld : null;
  } catch (e) { slack.authErr = slack.authErr || String(e.message || e).slice(0, 80); }
  var minute = now.getHours() * 60 + now.getMinutes();
  var pushed = 0; try { pushed = notifCounts_().counts.push || 0; } catch (e) {}
  var nightlyOff = [];
  try { (typeof nightlySteps_ === 'function' ? nightlySteps_() : []).forEach(function(st) { var f = featureOffStep_(st.n); if (f && nightlyOff.indexOf(f) === -1) nightlyOff.push(f); }); } catch (e) {}
  var connRows = null; try { connRows = trConnections_(); } catch (e) {}
  return {
    connRows: connRows, slack: slack, cap: notifCap_(cfg), pushedToday: pushed, quietNow: notifQuietAt_(minute, cfg), nightlyOff: nightlyOff,
    nightHour: schedHour_('nightly_run_hour', CONFIG.NIGHTLY_RUN_HOUR, cfg),
    checkinAt: function(which, weekend) { return checkinAt_(which, cfg, weekend); },
    holds: function(k) { try { return awayHoldsDecide_(away, notifWhileAway_(k)); } catch (e) { return false; } },   // the decision only: awayHolds_ would count it as held
    now: now, today: Utilities.formatDate(now, tz, 'yyyy-MM-dd'), cfg: cfg, triggers: triggers, cal: cal, quota: quota, flagsTab: flagsTab, away: away,
    trips: trips, past: past, lastRuns: lastRuns, memoLast: memoLast, recipient: !!(CONFIG && CONFIG.MORNING_NUDGE_EMAIL),
    morningHour: schedHour_('morning_nudge_time', CONFIG.MORNING_NUDGE_HOUR, cfg), memoDay: schedWeekday_('weekend_planner_day', 3, cfg), memoHour: schedHour_('weekend_planner_hour', 8, cfg),
    delivery: function(k) { try { return notifDeliveryFrom_(k, cfg); } catch (e) { return 'slack'; } },
    channel: function(k) { try { return getNotifChannel_(k); } catch (e) { return 'email'; } },   // what morningNudge itself reads
    stepOff: function(n) { try { return featureOffStep_(n); } catch (e) { return ''; } },
  };
}

/** Runs every check now and keeps the result. */
function trRunChecks_() {
  var r = trAll_(trEnv_());
  try { veraStoreSet_(TR_STORE_KEY_, JSON.stringify(r)); } catch (e) { Logger.log('trRunChecks_: not kept — ' + e.message); }
  return r;
}
function trStored_() { try { return JSON.parse(veraStoreGet_(TR_STORE_KEY_) || 'null'); } catch (e) { return null; } }

/** Pure: the #vera-logs line for a morning that found something red, or '' when all is well. */
function trSlackLine_(r) {
  var bad = ((r && r.items) || []).filter(function(i) { return i.lvl === 'bad'; });
  if (!bad.length) return '';
  return '🧪 Tests: ' + bad.length + (bad.length === 1 ? ' scheduled thing won’t go out or run — ' : ' scheduled things won’t go out or run — ') + bad.map(function(i) { return i.title + ': ' + i.why; }).join(' · ');
}

/** From hourlyCheck: once a day, on the first run from 6:00, the morning check. */
function trMorningCheck_(now) {
  now = now || new Date();
  if (now.getHours() < TR_MORNING_FROM_HOUR_) return null;
  var today = Utilities.formatDate(now, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var have = trStored_();
  if (have && have.day === today && have.auto) return null;
  var r = trAll_(trEnv_()); r.auto = true;
  try { veraStoreSet_(TR_STORE_KEY_, JSON.stringify(r)); } catch (e) {}
  var line = trSlackLine_(r);
  if (line) { try { sendSlackLog_(line); } catch (e) {} }
  return r;
}

// ---- Endpoints -------------------------------------------------------------------------

/** GET tests_ready[&refresh=1] → the kept result (made now if there is none today, or on refresh). */
function webTestsReady_(e) {
  var p = (e && e.parameter) || {};
  var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var have = trStored_();
  if (p.refresh === '1' || !have || have.day !== today) {
    var auto = have && have.day === today && have.auto;
    have = trRunChecks_();
    if (auto) { have.auto = true; try { veraStoreSet_(TR_STORE_KEY_, JSON.stringify(have)); } catch (x) {} }
  }
  return have;
}

/** The away edition, built now and sent to you as TEST. */
function trSendAwayTest_() {
  var e = awayEditionHtml_(awayEditionData_());
  var subject = 'TEST · ' + e.subject;
  sendVeraEmail_(CONFIG.MORNING_NUDGE_EMAIL, subject, e.text, { name: 'VERA', htmlBody: e.html }, 'test_morning_briefing');
  return { ok: true, subject: subject, away: true };
}

/** GET test_morning_send&edition=today|away → the morning email, built now, to you as TEST. */
function webTestMorningSend_(e) {
  var p = (e && e.parameter) || {};
  var edition = p.edition === 'away' ? 'away' : 'today';
  var t0 = Date.now();
  _MORNING_TEST_ = { edition: edition, result: null };
  // 'test' isn't a trigger event, so the Run Log leaves this run out.
  try { morningNudge('test'); } finally { var res = _MORNING_TEST_.result; _MORNING_TEST_ = null; }
  if (!res) return { ok: false, error: 'VERA didn’t build the email. Check the log.' };
  if (res.ok === false) return { ok: false, error: res.error || 'The email wasn’t sent.' };
  if (res.empty) return { ok: true, empty: true, subject: '' };
  veraLog_('webTestMorningSend', 'Morning', 'Test', 'Test morning email (' + edition + ') to you', Date.now() - t0);
  return { ok: true, subject: res.subject, count: res.count || 0, warnings: res.warnings || 0, skipped: res.skipped || 0, away: !!res.away };
}

/** GET test_memo_send → this week's memo, built now, to you as TEST. Writes nothing else. */
function webTestMemoSend_() {
  var opts = { test: true, result: null };
  runWeekendPlanner_(opts);
  var r = opts.result;
  if (!r) return { ok: false, error: 'VERA didn’t build the memo. Check the log.' };
  return r.ok ? { ok: true, subject: r.subject } : { ok: false, error: r.error || 'The memo wasn’t sent.' };
}

// ---- Slack tests (release 2): a DM to you, marked TEST; its buttons record nothing ---------

var TR_SLACK_KEY_ = 'TESTS_SLACK_';
var TR_TEST_PREFIX_ = 'test__';

/** Pure: the real blocks as a test: a TEST line on top, every button's action_id marked so a tap records nothing. */
function trTestify_(blocks, id) {
  var out = [{ type: 'context', elements: [{ type: 'mrkdwn', text: '🧪 *TEST* · this is how the real one looks. Tap away: nothing is recorded.' }] }];
  (blocks || []).forEach(function(b) {
    var c = JSON.parse(JSON.stringify(b));
    (c.elements || []).forEach(function(e) { if (e && e.action_id) e.action_id = (TR_TEST_PREFIX_ + id + '__' + e.action_id).slice(0, 255); });
    if (c.accessory && c.accessory.action_id) c.accessory.action_id = (TR_TEST_PREFIX_ + id + '__' + c.accessory.action_id).slice(0, 255);
    out.push(c);
  });
  return out;
}
/** Pure: "test__<id>__wellness_energy_4" → { id, action }. */
function trTestAction_(actionId) {
  var m = /^test__([A-Za-z0-9]+)__(.*)$/.exec(String(actionId || ''));
  return m ? { id: m[1], action: m[2] } : null;
}

/** Posts a TEST message as a DM to you; #vera-logs when a DM can't be opened. → { ok, where, ts, error } */
function trSlackDm_(text, blocks) {
  var to = getSlackAhmedUserId_ ? getSlackAhmedUserId_() : '';
  var r = to ? sendSlackMessage_(to, text, blocks) : { ok: false, error: 'no Slack user id for you (SLACK_AHMED_USER_ID)' };
  if (r && r.ok) return { ok: true, where: 'dm', ts: r.ts || '' };
  var logs = getSlackChannelId_('logs');
  var r2 = logs ? sendSlackMessage_(logs, text, blocks) : { ok: false, error: 'no #vera-logs channel' };
  return r2 && r2.ok ? { ok: true, where: 'logs', ts: r2.ts || '', why: (r && r.error) || '' } : { ok: false, error: (r2 && r2.error) || (r && r.error) || 'Slack refused it' };
}

/** GET test_checkin_send&which=morning|evening → the real check-in, as a TEST DM. Records nothing. */
function webTestCheckinSend_(e) {
  var which = ((e && e.parameter) || {}).which === 'evening' ? 'evening' : 'morning';
  if (!isSlackConfigured_()) return { ok: false, error: 'Slack isn’t connected.' };
  var id = String(Date.now());
  var blocks = which === 'morning' ? buildMorningWellnessBlocks_(null, null) : buildEveningCheckinBlocks_(typeof eveningContext_ === 'function' ? eveningContext_(new Date()) : null);
  var sent = trSlackDm_('🧪 TEST · ' + (which === 'morning' ? 'Morning check-in' : 'Evening check-in'), trTestify_(blocks, id));
  if (!sent.ok) return { ok: false, error: 'Slack didn’t take it: ' + sent.error };
  try { veraStoreSet_(TR_SLACK_KEY_ + id, JSON.stringify({ which: which, at: new Date().toISOString(), reply: null })); } catch (x) {}
  veraLog_('webTestCheckinSend', 'Slack', 'Test', 'Test ' + which + ' check-in to ' + sent.where, 0);
  return { ok: true, id: id, where: sent.where, why: sent.why || '' };
}
/** GET test_checkin_status&id=… → { reply: { at, label } | null }. */
function webTestCheckinStatus_(e) {
  var id = String(((e && e.parameter) || {}).id || '').replace(/[^0-9]/g, '');
  var st = null; try { st = JSON.parse(veraStoreGet_(TR_SLACK_KEY_ + id) || 'null'); } catch (x) {}
  if (!st) return { ok: false, error: 'That test isn’t known.' };
  return { ok: true, which: st.which, reply: st.reply };
}
/** From handleSlackInteractionSync_: a tap on a TEST message. Kept for the page, and the message says so. Logs nothing. */
function trSlackTestTap_(payload) {
  var a = payload.actions[0], t = trTestAction_(a.action_id);
  if (!t) return;
  var label = (a.text && a.text.text) || (a.selected_option && a.selected_option.text && a.selected_option.text.text) || String(a.value || '');
  try {
    var st = JSON.parse(veraStoreGet_(TR_SLACK_KEY_ + t.id) || 'null') || { which: '', at: '' };
    st.reply = { at: new Date().toISOString(), label: label, action: t.action };
    veraStoreSet_(TR_SLACK_KEY_ + t.id, JSON.stringify(st));
  } catch (x) {}
  try { veraStateProps_('SLACK').setProperty('SLACK_LAST_INTERACT', new Date().toISOString() + ' actionId=test'); } catch (x) {}
  if (payload.response_url) sendSlackResponse_(payload.response_url, '🧪 TEST · VERA read your tap: ' + label,
    [{ type: 'section', text: { type: 'mrkdwn', text: '🧪 *TEST* · ✅ VERA read your tap: *' + label + '*\nNothing was logged. The real one comes back the same way.' } }]);
}

/** Pure: in words, what the gate would do with a real push of this kind right now. */
function trGateWords_(d) {
  var w = { send: 'go now', digest: 'wait for tomorrow’s morning email', skip: 'not go' }[d.go] || d.go;
  var why = { quiet: ' (quiet hours)', cap: ' (today’s cap is reached)', email: ' (it’s set to the email)', away: ' (Away mode holds it)', off: ' (it’s switched off)', always: ' (it always goes, even in quiet hours)', act: '' }[d.why] || '';
  return w + why;
}
var TR_PUSH_KINDS_ = { act: 'act_now_vera', flag: 'flag_high', move: 'movement', leave: 'leave_home' };
/** GET test_push_send&kind=act|flag|move|leave → the real layout, as a TEST DM, and what the gate would do now. */
function webTestPushSend_(e) {
  var kind = ((e && e.parameter) || {}).kind; if (!TR_PUSH_KINDS_[kind]) kind = 'act';
  if (!isSlackConfigured_()) return { ok: false, error: 'Slack isn’t connected.' };
  var id = String(Date.now()), tz = Session.getScriptTimeZone(), today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var text, blocks;
  if (kind === 'act') { blocks = actNowBlocks_('VERA', { id: 'TEST', title: 'Example: the return window for a jacket ends today', reason: 'A test of how a decision with a deadline looks.', due: today }, 1, 3, today); text = '🧪 TEST · Act now'; }
  else if (kind === 'flag') { blocks = buildFlagBlocks_({ id: 'TEST', urgency: 'High', flag: 'Example high flag', reason: 'A test of how a high flag looks.' }); text = '🧪 TEST · High flag'; }
  else if (kind === 'move') { var mm = moveMessage_(630, [630, 810, 930]); blocks = mm.blocks; text = '🧪 TEST · ' + mm.text; }
  else { text = '🧪 TEST · ' + lhMessage_({ items: [{ text: 'Lock the back door', done: false }, { text: 'Water the plants', done: false }] }); blocks = [{ type: 'section', text: { type: 'mrkdwn', text: text } }]; }
  var sent = trSlackDm_(text, trTestify_(blocks, id));
  if (!sent.ok) return { ok: false, error: 'Slack didn’t take it: ' + sent.error };
  var key = TR_PUSH_KINDS_[kind], cfg = getConfigValues() || {}, now = new Date();
  var away = false; try { away = awayHoldsDecide_(awayStatus_(), notifWhileAway_(key)); } catch (x) {}
  var d = notifDecide_(key, { delivery: notifDeliveryFrom_(key, cfg), kind: notifKind_(key), away: away,
    quiet: notifQuietAt_(now.getHours() * 60 + now.getMinutes(), cfg), pushed: (notifCounts_().counts.push || 0), cap: notifCap_(cfg) });
  return { ok: true, where: sent.where, why: sent.why || '', gate: d.go, gateWhy: d.why, words: 'A real one now would ' + trGateWords_(d) + '.' };
}

/** GET test_job_steps → tonight's list: each step, whether a switched-off feature skips it, and how it went last night. Reads only. */
function webTestJobSteps_() {
  var steps = typeof nightlySteps_ === 'function' ? nightlySteps_() : [];
  var last = null; try { last = trEnv_().lastRuns.nightlyRun || null; } catch (x) {}
  var skipped = String((last && last.skipped) || ''), errors = String((last && last.errors) || '');
  return { ok: true, last: last ? { status: last.status, started: last.started } : null, steps: steps.map(function(st) {
    var off = ''; try { off = featureOffStep_(st.n); } catch (x) {}
    var failed = errors.indexOf(st.n + ':') !== -1, skip = new RegExp('(^|, )' + st.n.replace(/[$]/g, '\\$') + '(,|$)').test(skipped);
    return { n: st.n, off: off, last: off ? 'off' : failed ? 'failed' : skip ? 'skipped' : 'ok' };
  }) };
}

// ---- Connections (release 3): live checks that cost nothing --------------------------------
// Each service VERA's messages depend on, asked now. Paid ones (AI, weather, flight status) are
// not called here: their last real call is shown (ApiHealth.js), and the AI tab can test a key.

/** Pure: one connection row. */
function trConn_(key, title, ok, detail, fix) { return { key: key, title: title, lvl: ok === true ? 'ok' : ok === 'warn' ? 'warn' : 'bad', detail: detail || '', fix: fix || '' }; }

/** Pure: a paid service from its last real calls (ApiHealth.js entries: lastSuccess, lastError, consecutiveFailures). */
function trPaidConn_(key, title, rows, fix) {
  rows = (rows || []).filter(Boolean);
  if (!rows.length || !rows.some(function(r) { return r.lastSuccess || r.lastFailure; })) return trConn_(key, title, 'warn', 'no call recorded yet · not called now (it costs)', fix);
  var bad = rows.filter(function(r) { return (r.consecutiveFailures || 0) > 0; });
  return trConn_(key, title, bad.length ? false : true, (bad.length ? 'last call failed' + (bad[0].lastError ? ': ' + String(bad[0].lastError).slice(0, 80) : '') : 'last call worked') + ' · not called now (it costs)', bad.length ? fix : '');
}

/** Runs each live check. Reads only. → [{ key, title, lvl, detail, fix }] */
function trConnections_() {
  var out = [], cfg = {};
  try { cfg = getConfigValues() || {}; } catch (e) {}
  var t = function(key, title, fn, fix) { try { var r = fn(); out.push(trConn_(key, title, r[0], r[1], r[0] === true ? '' : fix)); } catch (e) { out.push(trConn_(key, title, false, String(e.message || e).slice(0, 140), fix)); } };
  t('calendar', 'Google Calendar', function() { var n = CalendarApp.getAllCalendars().length; CalendarApp.getDefaultCalendar().getEvents(new Date(), new Date(Date.now() + 86400000)); return [true, 'reads fine · ' + n + ' calendars']; }, 'conn');
  t('gmail', 'Gmail', function() { GmailApp.search('newer_than:1d', 0, 1); var q = MailApp.getRemainingDailyQuota(); return [q > 0 ? (q < 20 ? 'warn' : true) : false, 'reads fine · ' + q + ' sends left today']; }, 'conn');
  t('sheet', 'VERA’s sheet', function() { var ss = getSpreadsheet(); return [true, 'opens · ' + ss.getSheets().length + ' tabs']; }, 'conn');
  t('docs', 'Wish list docs', function() {
    var ids = (typeof wishListEntries_ === 'function' ? wishListEntries_(cfg) : []), open = 0, bad = [];
    ids.forEach(function(w) { try { DriveApp.getFileById(w.docId).getName(); open++; } catch (e) { bad.push(w.person); } });
    if (!ids.length) return ['warn', 'none set up (Config wishlist_<name>)'];
    return [bad.length ? false : true, open + ' of ' + ids.length + ' open' + (bad.length ? ' · can’t open ' + bad.join(', ') : '')];
  }, 'config');
  t('aria', 'ARIA’s sheet', function() {
    var link = String(cfg.roster_link_aria || '').trim();
    if (!link) return ['warn', 'not connected (Config roster_link_aria)'];
    var id = (/\/d\/([A-Za-z0-9_-]{20,})/.exec(link) || [])[1] || link;
    SpreadsheetApp.openById(id).getSheets(); return [true, 'opens'];
  }, 'config');
  t('slack', 'Slack', function() {
    if (!isSlackConfigured_()) return [false, 'no bot token'];
    var au = JSON.parse(UrlFetchApp.fetch(SLACK_API + 'auth.test', { method: 'post', headers: { Authorization: 'Bearer ' + getSlackToken_() }, muteHttpExceptions: true }).getContentText() || '{}');
    return [!!au.ok, au.ok ? 'VERA’s app answers' : 'refused: ' + (au.error || 'unknown')];
  }, 'conn');
  // Paid services: their last real call, not a new one.
  var last = function(prefix) { try { var st = getApiHealthState_() || {}; var keys = Object.keys(st).filter(function(k) { return k.indexOf(prefix) === 0; }); return keys.map(function(k) { return st[k]; }); } catch (e) { return []; } };
  [['ai', 'AI (Claude, Gemini)', ['anthropic', 'gemini'], 'ai'], ['weather', 'Weather', ['openweathermap', 'open-meteo'], 'conn'], ['flights', 'Flight status', ['airlabs', 'aviationstack'], 'conn'], ['voting', 'Voting (Google elections)', ['google_civic'], 'conn']].forEach(function(p) {
    var rows = []; p[2].forEach(function(px) { rows = rows.concat(last(px)); });
    out.push(trPaidConn_(p[0], p[1], rows, p[3]));
  });
  return out;
}

/** Pure: the connections as one Overview item; the red ones lead. */
function trConnItem_(rows) {
  var c = (rows || []).map(function(r) { return trCheck_(r.lvl, r.title + ': ' + r.detail, r.fix); });
  c.sort(function(a, b) { var o = { bad: 0, warn: 1, ok: 2 }; return o[a.lvl] - o[b.lvl]; });
  return trItem_('conn', 'Google, Slack, AI, weather, ARIA sheet, wish list docs', 'asked each morning', '', c, { group: 'conn', rows: rows });
}

/** GET test_connections → each connection, asked now. */
function webTestConnections_() { return { ok: true, checkedAt: new Date().toISOString(), rows: trConnections_() }; }

// ---- Dry runs (release 3): a real piece of VERA, run now, writing nothing ---------------------

/** Pure: the nightly writeFlags dedup, without writing — exact fingerprint, then the fuzzy key check. */
function trFlagDedup_(flags, existing, fp, similar) {
  var seen = new Set(existing), keep = [], dupes = [];
  (flags || []).forEach(function(f) {
    var p = fp(f.source, f.flag, f.key);
    if (seen.has(p)) { dupes.push({ flag: f.flag, key: f.key || '', why: 'already raised before' }); return; }
    if (f.key && !f.changed && similar(f.key, seen)) { dupes.push({ flag: f.flag, key: f.key, why: 'a flag like it was raised before' }); return; }
    seen.add(p); keep.push(f);
  });
  return { keep: keep, dupes: dupes };
}

/** GET test_flags_dry → the nightly flags call, now: what it would raise, hold back, and drop. Asks Claude; writes nothing. */
function webTestFlagsDry_() {
  var t0 = Date.now();
  var events = getUpcomingEventsCached_(), tasks = getOpenTasks(), summaries = getSummaries(), ledger = getSharedInterestLedger_();
  if (!events.length && !tasks.length && !summaries.length) return { ok: true, noData: true, raised: [], held: [], dupes: [] };
  var suppressed = []; try { suppressed = getSuppressedKeyPatterns_() || []; } catch (e) {}
  var flags = generateFlags(events, tasks, summaries, nightlyUnstash_('NIGHTLY_PTO_STATS'), ledger, suppressed, undefined, events) || [];
  // Held back as a repeat (#258): the same rule the night uses, without keeping its list.
  var held = [], kept = flags;
  try {
    var rows = fqFlagRows_(), today = fqToday_();
    var open = rows.filter(function(r) { return r[0] !== '' && String(r[8]).toLowerCase() !== 'yes'; }).map(function(r) {
      return { flag: String(r[3] || ''), reason: String(r[4] || ''), key: String(r[9] || ''), date: r[1] instanceof Date ? Utilities.formatDate(r[1], Session.getScriptTimeZone(), 'yyyy-MM-dd') : String(r[1] || ''),
               auto: typeof flagAutoOf_ === 'function' && !!flagAutoOf_(r[9]), source: String(r[2] || '') }; });
    var hb = fqHoldBack_(flags, { open: open, quiet: fqRows_(), df: fqDocFreq_(rows.map(function(r) { return [r[3], r[4]]; })), n: rows.length, today: today });
    kept = hb.keep; held = (hb.held || []).map(function(h) { return { flag: h.flag || h.title || '', key: h.key || '', why: h.why || 'a repeat of an open or quiet topic' }; });
  } catch (e) { Logger.log('webTestFlagsDry_ hold-back (shown as none): ' + e.message); }
  var sheet = getSpreadsheet().getSheetByName(TABS.FLAGS);
  var d = trFlagDedup_(kept, getExistingFlagFingerprints_(sheet), makeFlagFingerprint_, keysAreSimilar_);
  veraLog_('webTestFlagsDry', 'Flags', 'Test', 'Flag dry run: ' + d.keep.length + ' would be raised, ' + held.length + ' held, ' + d.dupes.length + ' dropped', Date.now() - t0);
  var view = function(f) { return { flag: f.flag || '', urgency: f.urgency || 'Low', reason: String(f.reason || '').slice(0, 220), key: f.key || '' }; };
  return { ok: true, raised: d.keep.map(view), held: held, dupes: d.dupes, notCovered: (typeof nightlySteps_ === 'function' ? nightlySteps_().filter(function(s) { return s.g === 3; }).length : 0) };
}

/** Pure: the birthday sync's decisions, without writing. events: [{ title, mmdd }], rows: [{ label, person, mmdd }]. */
function trBirthdayPreview_(events, rows) {
  var bday = (rows || []).filter(function(r) { return /'s\s+birthday$/i.test(String(r.label || '').trim()); });
  var seen = {}, out = { matched: [], add: [], fix: [] };
  (events || []).forEach(function(ev) {
    if (String(ev.title || '').toLowerCase().indexOf('birthday') === -1) return;
    var person = String(ev.title).replace(/'?s?\s*birthday\s*$/i, '').trim(), want = person.toLowerCase();
    if (!person || seen[want]) return; seen[want] = 1;
    var row = bday.filter(function(r) { return String(r.person || '').trim().toLowerCase() === want || String(r.label || '').trim().toLowerCase() === want + "'s birthday"; })[0];
    if (!row) out.add.push({ person: person, mmdd: ev.mmdd });
    else if (row.mmdd !== ev.mmdd) out.fix.push({ person: person, from: row.mmdd, to: ev.mmdd });
    else out.matched.push({ person: person, mmdd: ev.mmdd });
  });
  return out;
}

/** GET test_dates_read → what the nightly wish-list and birthday reads see now. Reads only; no AI. */
function webTestDatesRead_() {
  var out = { ok: true, wish: null, birthdays: null };
  try {
    var wl = webGetFamilyWishLists_(), y = wl.upcomingYear;
    out.wish = { year: y, people: (wl.people || []).map(function(p) {
      if (p.error) return { person: p.person, error: String(p.error).slice(0, 120) };
      var s = (p.sections || {})[y] || { wishlist: [], gifts: [] };
      var open = (s.wishlist || []).filter(function(w) { return w.state === 'open'; }).length + (s.gifts || []).filter(function(g) { return !g.forWish && !(g.names && g.names.length); }).length;
      return { person: p.person, wishes: (s.wishlist || []).length, gifts: (s.gifts || []).length, unclaimed: open, started: !p.notStarted };
    }) };
  } catch (e) { out.wish = { error: String(e.message || e).slice(0, 140) }; }
  try {
    var cal = null; CalendarApp.getAllCalendars().forEach(function(c) { if (c.getName().toLowerCase().indexOf('joint chaos') !== -1) cal = c; });
    if (!cal) out.birthdays = { error: 'The “Joint Chaos” calendar isn’t visible to VERA.' };
    else {
      var now = new Date(), mm = function(d) { return ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); };
      var evs = cal.getEvents(now, new Date(now.getTime() + 366 * 86400000)).map(function(ev) { return { title: ev.getTitle(), mmdd: mm(ev.getStartTime()) }; });
      var sh = SpreadsheetApp.openById(CONFIG.SHEET_ID).getSheetByName(TABS.IMPORTANT_DATES), rows = [];
      if (sh && sh.getLastRow() >= 2) { var all = sh.getDataRange().getValues(), hd = all[0], di = hd.indexOf('Date'), li = hd.indexOf('Label'), pi = hd.indexOf('Person');
        rows = all.slice(1).filter(function(r) { return r[0]; }).map(function(r) { return { label: r[li], person: r[pi], mmdd: toMmDd_(r[di]) }; }); }
      out.birthdays = trBirthdayPreview_(evs, rows);
    }
  } catch (e) { out.birthdays = { error: String(e.message || e).slice(0, 140) }; }
  return out;
}

/** GET test_email_list → recent emails the parser would look at, newest first. Reads only. */
function webTestEmailList_() {
  var list = [];
  GmailApp.search(buildTravelSearchQuery_().replace(/newer_than:2d/, 'newer_than:30d'), 0, 8).forEach(function(th) {
    var m = th.getMessages()[0];
    var done = false; try { done = isAlreadyProcessed_(m.getId()); } catch (e) {}
    list.push({ id: m.getId(), subject: String(m.getSubject() || '').slice(0, 140), from: String(m.getFrom() || '').replace(/<[^>]*>/, '').trim().slice(0, 60),
                date: Utilities.formatDate(m.getDate(), Session.getScriptTimeZone(), 'MMM d'), done: done });
  });
  return { ok: true, emails: list };
}

/** Pure: what the parser would do with a classification and the best itinerary match. */
function trParseRoute_(res, match) {
  var c = Number((res && res.confidence) || 0);
  if (!res || !res.isConfirmation || c < LOW_CONF) return { route: 'skip', words: 'Not a booking (confidence ' + c.toFixed(2) + '): it would be left alone.' };
  if (c < HIGH_CONF) return { route: 'hold', words: 'Maybe a booking (confidence ' + c.toFixed(2) + '): it would raise a “Check this booking” flag for you to confirm.' };
  if (match && match.score >= MATCH_ENRICH) return { route: 'enrich', words: 'A booking that matches “' + match.title + '”' + (match.date ? ' on ' + match.date : '') + ': it would add the details to that itinerary item.' };
  if (match && match.score >= MATCH_HOLD) return { route: 'confirm', words: 'A booking that might be “' + match.title + '”: it would ask you to confirm the match first.' };
  return { route: 'create', words: 'A new booking: it would add it to your itinerary and raise a “New booking” flag.' };
}

/** GET test_email_parse&id=…|text=… → how the parser would read one email, now. Asks Claude; writes nothing. */
function webTestEmailParse_(e) {
  var p = (e && e.parameter) || {}, cand;
  if (p.id) {
    var m = GmailApp.getMessageById(String(p.id));
    if (!m) return { ok: false, error: 'That email can’t be found.' };
    cand = { id: m.getId(), subject: m.getSubject(), body: extractSignalText_(m.getBody()) };
  } else {
    var text = String(p.text || '').slice(0, MAX_SIGNAL_CHARS);
    if (text.trim().length < 20) return { ok: false, error: 'Paste a little more of the email.' };
    cand = { id: 'pasted', subject: text.split('\n')[0].slice(0, 120), body: text };
  }
  var res = (callClaudeBatch_([cand]) || [])[0];
  if (!res) return { ok: false, error: _epAiCode_ !== 200 ? 'AI didn’t answer (code ' + _epAiCode_ + '), so the real scan would read it without AI or keep it for later.' : 'AI couldn’t read it.' };
  var match = null; try { if (res.isConfirmation && Number(res.confidence || 0) >= HIGH_CONF) match = findMatchingItineraryRow_(res.vendor || cand.subject, res.date || ''); } catch (x) {}
  var r = trParseRoute_(res, match);
  return { ok: true, subject: cand.subject, vendor: res.vendor || '', date: res.date || '', type: res.type || '', confidence: Number(res.confidence || 0), route: r.route, words: r.words };
}

/** GET test_aria_roundtrip → writes a test request where ARIA reads them, reads it back, removes it. */
function webTestAriaRoundtrip_() {
  var steps = [], id = 'REQ-TEST-' + Date.now(), t;
  var step = function(label, fn) { t = Date.now(); try { var r = fn(); steps.push({ ok: r !== false, label: label, ms: Date.now() - t }); return r !== false; } catch (e) { steps.push({ ok: false, label: label + ': ' + String(e.message || e).slice(0, 100), ms: Date.now() - t }); return false; } };
  var sh = null;
  var ok = step('Opened ARIA Requests in VERA’s sheet', function() { sh = ariaRequestsSheet_(); return !!sh; })
    && step('Wrote a test request (status Test, so ARIA ignores it)', function() {
      sh.appendRow(ariaRequestToRow_({ id: id, kind: 'watch', ref: '', tripId: '', tripKey: '', label: 'VERA test — ignore', earliest: '', latest: '', status: 'test', created: new Date().toISOString(), updated: new Date().toISOString() })); return true; })
    && step('Read it back the way the requests are read', function() { return ariaReadRequests_().some(function(r) { return r.id === id; }); });
  var removed = step('Removed it', function() {
    if (!sh) return false;
    var last = sh.getLastRow(); if (last < 2) return false;
    var ids = sh.getRange(2, 1, last - 1, 1).getValues();
    for (var i = ids.length - 1; i >= 0; i--) if (String(ids[i][0]) === id) { sh.deleteRow(i + 2); return true; }
    return false;
  });
  var aria = null; try { var s = webAriaStatus_({}); aria = s && s.health ? { level: s.health.level, text: s.health.text } : null; } catch (e) {}
  return { ok: ok && removed, steps: steps, aria: aria };
}
