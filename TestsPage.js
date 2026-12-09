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

/** Pure: one checklist line. lvl 'ok' | 'warn' | 'bad'; fix names where to fix it. */
function trCheck_(lvl, text, fix) { return { lvl: lvl, text: text, fix: fix || '' }; }

/** Pure: the verdict from the checks. A 'bad' wins, then a 'warn'. */
function trVerdict_(checks) {
  var bad = (checks || []).filter(function(c) { return c.lvl === 'bad'; });
  var warn = (checks || []).filter(function(c) { return c.lvl === 'warn'; });
  return bad.length ? { lvl: 'bad', why: bad[0].text, fix: bad[0].fix } : warn.length ? { lvl: 'warn', why: warn[0].text, fix: warn[0].fix } : { lvl: 'ok', why: '', fix: '' };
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
  c.push(dl === 'off' ? trCheck_('bad', 'Notifications › Morning email is Off', 'notifications') : trCheck_('ok', 'Notifications › Morning email is on'));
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
  c.push(trCfgOff_(cfg, 'weekend_planner_enabled', true) ? trCheck_('bad', 'Weekend planner is off in Feature Flags', 'flags') : trCheck_('ok', 'Weekend planner is on in Feature Flags'));
  var dl = env.delivery('weekend_memo');
  c.push(dl === 'off' ? trCheck_('bad', 'Notifications › Weekend memo is Off', 'notifications') : trCheck_('ok', 'Notifications › Weekend memo: Email'));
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
  c.push(dl === 'off' ? trCheck_('bad', 'Notifications › Travel day briefing is Off', 'notifications') : trCheck_('ok', 'Notifications › Travel day briefing is on (it goes even in quiet hours)'));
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
  if (off) c.push(trCheck_('bad', 'Its step is off: ' + off + ' is off in Feature Flags', 'flags'));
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
  if (off) c.push(trCheck_('bad', 'Its step is off: ' + off + ' is off in Feature Flags', 'flags'));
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

/** Pure: every item, and the summary. */
function trAll_(env) {
  var items = [trMorning_(env), trMemo_(env), trTravelDay_(env), trPreTrip_(env), trPostTrip_(env)];
  var n = { ok: 0, warn: 0, bad: 0 };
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
  return {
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
  return '🧪 Tests: ' + bad.length + ' scheduled email' + (bad.length === 1 ? '' : 's') + ' won’t go out — ' + bad.map(function(i) { return i.title + ': ' + i.why; }).join(' · ');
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
