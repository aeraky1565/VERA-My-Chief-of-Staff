// System › Checks › Tests, the server side (TestsPage.js): each scheduled email's readiness
// from the gates its sender really passes, the once-a-morning check, and the TEST sends of the
// morning email and the weekend memo, which must write nothing that changes VERA.
// Every trip, date and address here is invented.
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SRC = read('TestsPage.js'), CODE = read('Code.js'), WP = read('WeekendPlanner.js'), WEB = read('WebApp.js'), REM = read('Reminders.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;

function ctx(extra) {
  const c = Object.assign({ Logger: { log() {} }, Date, Math, JSON, String, Number, Object, Array, parseInt, isNaN }, extra || {});
  vm.createContext(c); vm.runInContext(SRC, c); return c;
}
const NOW = new Date(2026, 11, 9, 9, 30);   // Wed Dec 9 2026, 9:30
function env(over) {
  const cfg = Object.assign({}, (over && over.cfg) || {});
  return Object.assign({
    now: NOW, today: '2026-12-09', cfg, triggers: { morningNudge: true, hourlyCheck: true, nightlyRun: true }, cal: { ok: true }, quota: 1400, flagsTab: true,
    away: { on: false }, trips: [{ key: '2026-12-22|Chicago', label: 'Chicago', start: '2026-12-22', end: '2026-12-27', current: false }],
    past: [{ key: '2026-11-25|NYC', label: 'NYC', start: '2026-11-25', end: '2026-11-29' }], lastRuns: { morningNudge: { status: 'Done', started: '2026-12-09T07:00' } },
    memoLast: new Date(2026, 11, 2, 8, 0), recipient: true, morningHour: 7, memoDay: 3, memoHour: 8,
    delivery: k => (over && over.off && over.off.indexOf(k) !== -1 ? 'off' : k === 'morning_briefing' ? 'email' : 'email'),
    channel: k => (over && over.slackMorning ? 'vera-briefing' : 'email'),
    stepOff: n => (over && over.stepOffMap && over.stepOffMap[n]) || '',
  }, over || {}, { cfg });
}

console.log('Verdicts and times');
{
  const c = ctx();
  check('a bad check wins, then a warn; all ok is ready', c.trVerdict_([{ lvl: 'ok' }, { lvl: 'warn', text: 'w' }, { lvl: 'bad', text: 'b', fix: 'flags' }]).lvl === 'bad' && c.trVerdict_([{ lvl: 'ok' }, { lvl: 'warn', text: 'w' }]).why === 'w' && c.trVerdict_([{ lvl: 'ok' }]).lvl === 'ok');
  check('a switch you turned off wins over everything: it’s off, not broken', c.trVerdict_([{ lvl: 'bad', text: 'b' }, { lvl: 'off', text: 'o', fix: 'notifications' }, { lvl: 'warn', text: 'w' }]).lvl === 'off' && c.trVerdict_([{ lvl: 'bad', text: 'b' }, { lvl: 'off', text: 'o' }]).why === 'o');
  check('the next 7:00 after 9:30 is tomorrow', c.trWhen_(c.trNextAt_(NOW, 7), NOW) === 'tomorrow 7:00 AM');
  check('the next Wednesday 8:00 after Wednesday 9:30 is next week', c.trWhen_(c.trNextAt_(NOW, 8, 3), NOW) === 'Wed Dec 16, 8:00 AM', c.trWhen_(c.trNextAt_(NOW, 8, 3), NOW));
  check('later today reads today', c.trWhen_(c.trNextAt_(NOW, 23), NOW) === 'today 11:00 PM');
}

console.log('\nThe morning email');
{
  const c = ctx();
  let m = c.trMorning_(env());
  check('all good: ready, next tomorrow 7:00, an AI test', m.lvl === 'ok' && m.next === 'tomorrow 7:00 AM' && m.ai === true && m.key === 'morning', J([m.lvl, m.next]));
  check('…its checks name the trigger, Notifications, the calendar, the quota and the last run', /trigger is set: daily at 7:00 AM/.test(J(m.checks)) && /Notifications › Morning email is on/.test(J(m.checks)) && /Mail quota: 1400/.test(J(m.checks)) && /Last real one: Done/.test(J(m.checks)));
  m = c.trMorning_(env({ off: ['morning_briefing'] }));
  check('Off in Notifications: off (your choice, grey), with the way back', m.lvl === 'off' && /Morning email is Off/.test(m.why) && m.fix === 'notifications');
  m = c.trMorning_(env({ triggers: { hourlyCheck: true } }));
  check('no trigger: won’t go out', m.lvl === 'bad' && /trigger is missing/.test(m.why));
  m = c.trMorning_(env({ cal: { ok: false, err: 'Access denied' } }));
  check('the calendar can’t be read: won’t go out (the real build would fail the same way)', m.lvl === 'bad' && /calendar can’t be read: Access denied/.test(m.why));
  m = c.trMorning_(env({ away: { on: true, until: '2026-12-12' } }));
  check('away: ready, but the away edition goes instead', m.lvl === 'warn' && /away edition goes instead/.test(m.why) && /Dec 12/.test(m.why));
  m = c.trMorning_(env({ slackMorning: true }));
  check('sent to Slack instead: worth knowing', m.lvl === 'warn' && /goes to Slack #vera-briefing/.test(m.why));
  m = c.trMorning_(env({ quota: 0 }));
  check('no mail quota left: won’t go out', m.lvl === 'bad' && /quota is used up/.test(m.why));
  m = c.trMorning_(env({ lastRuns: { morningNudge: { status: 'Cut off', started: '2026-12-09T07:00' } } }));
  check('the last real one was cut off: worth knowing', m.lvl === 'warn' && /Cut off/.test(m.why) && m.fix === 'runlog');
}

console.log('\nThe weekend memo');
{
  const c = ctx();
  let w = c.trMemo_(env());
  check('ready, next Wednesday 8:00', w.lvl === 'ok' && w.next === 'Wed Dec 16, 8:00 AM' && /Wednesdays/.test(w.sched), J([w.lvl, w.next, w.sched]));
  w = c.trMemo_(env({ off: ['weekend_memo'] }));
  check('Off in Notifications: off, not red', w.lvl === 'off' && /Weekend memo is Off/.test(w.why) && w.fix === 'notifications');
  w = c.trMemo_(env({ cfg: { weekend_planner_enabled: 'FALSE' } }));
  check('the planner off in Feature Flags (any case, as the sender reads it): off, not red', w.lvl === 'off' && /off in Feature Flags/.test(w.why) && w.fix === 'flags');
  w = c.trMemo_(env({ cfg: { reminders_enabled: 'FALSE' } }));
  check('the hourly check switched off (any case, as hourlyCheck reads it): won’t go out', w.lvl === 'bad' && /hourly check is switched off/.test(w.why));
  w = c.trMemo_(env({ memoLast: new Date(2026, 11, 11, 8, 0) }));
  check('one sent too recently for the next run: won’t go out (its own cooldown)', w.lvl === 'bad' && /too recently/.test(w.why));
}

console.log('\nThe trip emails');
{
  const c = ctx();
  let t = c.trTravelDay_(env());
  check('travel day: ready, next the trip’s first day', t.lvl === 'ok' && t.next === 'Dec 22 · Chicago', t.next);
  t = c.trTravelDay_(env({ cfg: { travel_day_briefing_enabled: 'false' } }));
  check('…its own Config switch off: won’t go out', t.lvl === 'bad' && /travel_day_briefing_enabled/.test(t.why));
  t = c.trTravelDay_(env({ trips: [] }));
  check('…no trip: still ready, and no next time', t.lvl === 'ok' && t.next === '');
  let p = c.trPreTrip_(env());
  check('pre-trip: the brief 2 days before, the night before', p.lvl === 'ok' && p.next === 'Dec 20 · Chicago' && /night before Dec 21/.test(J(p.checks)), J([p.next]));
  p = c.trPreTrip_(env({ stepOffMap: { checkPreTripBriefings_: 'pretrip_briefing' } }));
  check('…its step off in Feature Flags: off, not red', p.lvl === 'off' && /pretrip_briefing is off in Feature Flags/.test(p.why) && p.fix === 'flags');
  p = c.trPreTrip_(env({ triggers: { morningNudge: true } }));
  check('…no nightly trigger: won’t go out', p.lvl === 'bad' && /nightly run’s trigger is missing/.test(p.why));
  let q = c.trPostTrip_(env());
  check('post-trip: after the next trip, nudge a day after, recap two', q.lvl === 'ok' && q.next === 'Dec 28 · Chicago' && /recap Dec 29/.test(J(q.checks)), q.next);
  q = c.trPostTrip_(env({ past: [{ key: 'k', label: 'NYC', start: '2026-12-03', end: '2026-12-08' }] }));
  check('…a trip that just ended comes first', q.next === 'Dec 9 · NYC', q.next);
  const all = c.trAll_(env({ off: ['weekend_memo'], triggers: { morningNudge: false, hourlyCheck: true, nightlyRun: true } }));
  check('all five, with counts: switched off is counted apart from broken', all.items.length === 5 && all.counts.off === 1 && all.counts.bad === 2 && all.counts.ok === 2 && all.day === '2026-12-09', J(all.counts));
  check('the #vera-logs line names only what won’t go out, never what you turned off', /^🧪 Tests: 2 scheduled things won’t go out or run — Morning email: Its trigger is missing \(morningNudge\) · Travel day email: The morning trigger is missing \(morningNudge\)$/.test(c.trSlackLine_(all)) && c.trSlackLine_(c.trAll_(env())) === '', c.trSlackLine_(all));
  check('…and something only switched off posts nothing', c.trSlackLine_(c.trAll_(env({ off: ['weekend_memo', 'morning_briefing'] }))) === '');
}

console.log('\nThe morning check');
{
  const store = {}, slack = [];
  // The page reads the kept result against the real today, so the morning check runs on the real date.
  const T = new Date(), at = h => new Date(Date.UTC(T.getUTCFullYear(), T.getUTCMonth(), T.getUTCDate(), h, 0));
  const fakeEnv = env({ today: at(12).toISOString().slice(0, 10) });
  const c = ctx({ veraStoreGet_: k => store[k] || null, veraStoreSet_: (k, v) => { store[k] = v; }, sendSlackLog_: t => slack.push(t),
    Session: { getScriptTimeZone: () => 'UTC' }, Utilities: { formatDate: d => d.toISOString().slice(0, 10) } });
  c.trEnv_ = () => Object.assign({}, fakeEnv, { delivery: k => (k === 'weekend_memo' ? 'off' : 'email'), quota: 0 });
  check('before 6:00 it waits', c.trMorningCheck_(at(5)) === null && !store.TESTS_READY);
  const r = c.trMorningCheck_(at(7));
  check('the first hourly check from 6:00 runs it, keeps it and marks it automatic', r && r.auto === true && JSON.parse(store.TESTS_READY).auto === true);
  check('…and posts one line when something won’t go out, leaving out what you turned off', slack.length === 1 && /quota is used up/.test(slack[0]) && /Morning email/.test(slack[0]) && !/Weekend memo/.test(slack[0]), J(slack));
  check('…once a day', c.trMorningCheck_(at(8)) === null && slack.length === 1);
  const g = c.webTestsReady_({ parameter: {} });
  check('the page reads what was kept', g.auto === true && g.items.length === 5);
  const f = c.webTestsReady_({ parameter: { refresh: '1' } });
  check('Refresh now runs them again (and keeps the morning mark)', f.auto === true && f !== g);
}

console.log('\nTEST sends write nothing that changes VERA');
{
  const fnOf = (src, name) => { const i = src.indexOf('function ' + name + '('); let d = 0; for (let j = src.indexOf('{', i); j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) return src.slice(i, j + 1); } return ''; };
  const MN = fnOf(CODE, 'morningNudge');
  check('the morning test skips the run log, the travel-day send and the start marker', /morningNudge\('test'\)/.test(SRC) && /if \(!T\) \{\s*(morningCrumb_\('checkAndSendTravelDayBriefings_', mStart0\);\s*)?try \{ checkAndSendTravelDayBriefings_/.test(MN) && /if \(!T\) \{\s*try \{ PropertiesService\.getScriptProperties\(\)\.setProperty\('LAST_MORNING_START'/.test(MN));
  check('…goes even while the email is off, and never ends Away mode', /if \(!T && !isNotifEnabled_\('morning_briefing'\)\)/.test(MN) && /if \(!T && typeof awayCloseIfEnded_/.test(MN));
  check('…keeps its own breadcrumb', /stepProp: T \? 'MORNING_TEST_STEP' : MORNING_STEP_PROP_/.test(MN));
  check('…sends to you as TEST before anything is cleared', MN.indexOf("'TEST · ' + subject") !== -1 && MN.indexOf("'TEST · ' + subject") < MN.indexOf('notifHeldClear_()') && MN.indexOf('T.result = { ok: true, subject:') < MN.indexOf('awayBackClear_()'));
  check('…and records no heartbeat', /if \(T\) \{ try \{ PropertiesService\.getScriptProperties\(\)\.deleteProperty\('MORNING_TEST_STEP'\); \} catch \(e2\) \{\} return; \}/.test(MN) && MN.indexOf("deleteProperty('MORNING_TEST_STEP')") < MN.indexOf("recordHeartbeat_('morningNudge')"));
  const RW = fnOf(WP, 'runWeekendPlanner_');
  check('the memo test is a dry run that emails you: no history, no event, no cooldown', /if \(isTest\) dryRun = true;/.test(RW) && /if \(!dryRun\) writePlannerHistory_/.test(RW) && RW.indexOf('if (isTest) {') < RW.indexOf('createWeekendMemoEvent_(') && RW.indexOf('if (isTest) {') < RW.indexOf("markSent_('weekend_planner'"));
  check('…ignores the switch and the cooldown, so it shows even while off', /if \(!isTest && String\(cfg\['weekend_planner_enabled'\]/.test(RW) && /if \(!dryRun && wasRecentlySent_/.test(RW));
  check('…and is labelled as a test, not the real memo', /'test_weekend_memo'/.test(RW) && /'test_morning_briefing'/.test(CODE + SRC));
  check('the routes are owner-only', /case 'tests_ready':\s+return jsonOut_\(peopleOwnerOnly_\(\) \|\| webTestsReady_\(e\)\);/.test(WEB) && /case 'test_morning_send':\s+return jsonOut_\(peopleOwnerOnly_\(\) \|\| webTestMorningSend_\(e\)\);/.test(WEB) && /case 'test_memo_send':\s+return jsonOut_\(peopleOwnerOnly_\(\) \|\| webTestMemoSend_\(\)\);/.test(WEB));
  check('the hourly check runs the morning check before its own on/off switch', REM.indexOf('trMorningCheck_(new Date())') !== -1 && REM.indexOf('trMorningCheck_(new Date())') < REM.indexOf("if (String(cfg['reminders_enabled'] || 'true').toLowerCase() === 'false')"));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
