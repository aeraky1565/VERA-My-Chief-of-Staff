// System › Checks › Tests, release 2 on the server (TestsPage.js): the check-ins, pushes and
// scheduled jobs, read from the gates their senders really pass, and the Slack TEST messages,
// whose buttons record nothing. Every name, time and id here is invented.
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SRC = read('TestsPage.js'), SLACK = read('Slack.js'), WEB = read('WebApp.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
function ctx(extra) { const c = Object.assign({ Logger: { log() {} }, Date, Math, JSON, String, Number, Object, Array, parseInt, isNaN, RegExp }, extra || {}); vm.createContext(c); vm.runInContext(SRC, c); return c; }
const NOW = new Date(2026, 11, 9, 9, 30);   // Wed Dec 9 2026, 9:30
const MIN = { morning: [390, 510], evening: [1200, 1200] };
function env(over) {
  over = over || {};
  return Object.assign({
    now: NOW, today: '2026-12-09', cfg: Object.assign({}, over.cfg || {}), triggers: { morningNudge: true, hourlyCheck: true, nightlyRun: true, checkFlightStatuses_: true, runEmailScan_: true, scanUSPSMail_: true, scanHoaWebsite_: true },
    cal: { ok: true }, quota: 1400, flagsTab: true, away: { on: false }, trips: [], past: [], memoLast: null, recipient: true, morningHour: 7, memoDay: 3, memoHour: 8,
    lastRuns: { nightlyRun: { status: 'Done', started: '2026-12-08T23:00', skipped: '', errors: '' }, hourlyCheck: { status: 'Done', started: '2026-12-09T09:00' } },
    slack: Object.assign({ token: true, authOk: true, authErr: '', chat: 'C0CHAT01', notif: 'C0NOTE01', actNow: 'C0ACT001', lastTap: new Date(2026, 11, 8, 7, 0) }, over.slack || {}),
    cap: 6, pushedToday: 2, quietNow: false, nightlyOff: [], nightHour: 23,
    checkinAt: (which, weekend) => MIN[which][weekend ? 1 : 0],
    holds: k => !!(over.held && over.held.indexOf(k) !== -1),
    delivery: k => (over.off && over.off.indexOf(k) !== -1 ? 'off' : 'slack'), channel: () => 'email', stepOff: () => '',
  }, over, { cfg: Object.assign({}, over.cfg || {}), slack: Object.assign({ token: true, authOk: true, authErr: '', chat: 'C0CHAT01', notif: 'C0NOTE01', actNow: 'C0ACT001', lastTap: new Date(2026, 11, 8, 7, 0) }, over.slack || {}) });
}

console.log('Check-ins');
{
  const c = ctx();
  let m = c.trCheckin_(env(), 'morning');
  check('morning: ready, next tomorrow 6:30, by the 15-minute check', m.lvl === 'ok' && m.next === 'tomorrow 6:30 AM' && /weekdays 6:30 AM · weekends 8:30 AM/.test(m.sched) && /15-minute check/.test(J(m.checks)) && m.group === 'slack', J([m.lvl, m.next, m.sched]));
  check('…its checks: Notifications, the Slack app, #vera-chat, taps coming back', /Morning check-in is on/.test(J(m.checks)) && /Slack app answers/.test(J(m.checks)) && /#vera-chat channel is set/.test(J(m.checks)) && /Taps reach VERA/.test(J(m.checks)));
  m = c.trCheckin_(env({ off: ['morning_checkin'] }), 'morning');
  check('Off in Notifications: off (grey), not red', m.lvl === 'off' && /Morning check-in is Off/.test(m.why) && m.fix === 'notifications');
  m = c.trCheckin_(env({ cfg: { wellness_log_enabled: 'FALSE' } }), 'morning');
  check('the wellness log off (any case, as its rule reads it): won’t go out', m.lvl === 'bad' && /wellness_log_enabled/.test(m.why));
  m = c.trCheckin_(env({ slack: { token: false } }), 'morning');
  check('no Slack token: won’t go out', m.lvl === 'bad' && /Slack isn’t connected/.test(m.why));
  m = c.trCheckin_(env({ slack: { authOk: false, authErr: 'invalid_auth' } }), 'morning');
  check('the Slack app refuses: won’t go out, saying why', m.lvl === 'bad' && /doesn’t answer: invalid_auth/.test(m.why) && m.fix === 'conn');
  m = c.trCheckin_(env({ slack: { chat: '' } }), 'morning');
  check('no #vera-chat: won’t go out', m.lvl === 'bad' && /No #vera-chat channel/.test(m.why));
  m = c.trCheckin_(env({ triggers: { hourlyCheck: true, nightlyRun: true } }), 'morning');
  check('only the hourly check runs it: ready, but it can be an hour late', m.lvl === 'warn' && /up to an hour late/.test(m.why));
  m = c.trCheckin_(env({ triggers: { nightlyRun: true } }), 'morning');
  check('nothing runs it: won’t go out', m.lvl === 'bad' && /Nothing runs it/.test(m.why));
  m = c.trCheckin_(env({ held: ['morning_checkin'], away: { on: true, until: '2026-12-12' } }), 'morning');
  check('away: held till you’re back', m.lvl === 'warn' && /held till you’re back/.test(m.why) && /Dec 12/.test(m.why));
  m = c.trCheckin_(env({ slack: { lastTap: new Date(2026, 9, 1) } }), 'morning');
  check('no tap back in weeks: worth knowing', m.lvl === 'warn' && /No tap has reached VERA in \d+ days/.test(m.why));
  m = c.trCheckin_(env({ slack: { lastTap: null } }), 'morning');
  check('never a tap: worth knowing', m.lvl === 'warn' && /hasn’t seen a tap/.test(m.why));
  const e = c.trCheckin_(env(), 'evening');
  check('evening: today 8:00 PM, read from the evening check-in setting', e.key === 'ci_evening' && e.next === 'today 8:00 PM' && /Evening check-in is on/.test(J(e.checks)) && !/Gym/.test(J(e.checks)), J([e.next]));
  check('…switched off (its key is still gym_checkin): off, named Evening check-in', (x => x.lvl === 'off' && /Evening check-in is Off/.test(x.why))(c.trCheckin_(env({ off: ['gym_checkin'] }), 'evening')));
}

console.log('\nPushes');
{
  const c = ctx();
  let p = c.trPushes_(env());
  check('ready, as they come, with today’s count', p.lvl === 'ok' && p.next === 'as they come' && /2 of 6 pushes sent today/.test(J(p.checks)));
  p = c.trPushes_(env({ pushedToday: 6 }));
  check('the cap reached: worth knowing', p.lvl === 'warn' && /cap is reached \(6 of 6\)/.test(p.why));
  p = c.trPushes_(env({ slack: { notif: '' } }));
  check('no #vera-notifications: won’t go out', p.lvl === 'bad' && /No #vera-notifications channel/.test(p.why));
  p = c.trPushes_(env({ slack: { actNow: '' } }));
  check('no #vera-act-now: fine, it falls back', p.lvl === 'ok' && /act-now posts go to #vera-notifications/.test(J(p.checks)));
}

console.log('\nScheduled jobs');
{
  const c = ctx();
  let n = c.trNightly_(env());
  check('nightly: ready, next tonight 11:00 PM, last night Done', n.lvl === 'ok' && n.next === 'today 11:00 PM' && /Last night: Done/.test(J(n.checks)) && n.group === 'jobs', J([n.lvl, n.next]));
  n = c.trNightly_(env({ nightlyOff: ['career', 'fitness'] }));
  check('features off: listed, and fine', n.lvl === 'ok' && /2 features off in Feature Flags \(career, fitness\)/.test(J(n.checks)));
  n = c.trNightly_(env({ lastRuns: { nightlyRun: { status: 'Cut off', started: '2026-12-08T23:00' } } }));
  check('cut off last night: won’t run fully', n.lvl === 'bad' && /Cut off/.test(n.why) && n.fix === 'runlog');
  n = c.trNightly_(env({ lastRuns: { nightlyRun: { status: 'Partial', started: '2026-12-08T23:00', skipped: 'collect' } } }));
  check('partial last night: worth knowing, with what was skipped', n.lvl === 'warn' && /skipped collect/.test(n.why));
  n = c.trNightly_(env({ triggers: { morningNudge: true } }));
  check('no trigger: won’t run', n.lvl === 'bad' && /trigger is missing/.test(n.why));
  let j = c.trJobs_(env());
  check('the other jobs: one row each, with their last run', j.rows.length === 5 && j.rows[0].fn === 'hourlyCheck' && /^Done · 12-09 09:00$/.test(j.rows[0].last) && j.rows[2].last === 'no run yet' && j.lvl === 'ok', J(j.rows.map(r => r.last)));
  j = c.trJobs_(env({ triggers: { hourlyCheck: true, checkFlightStatuses_: true, runEmailScan_: true, scanUSPSMail_: true } }));
  check('a job with no trigger: won’t run, and its row says so', j.lvl === 'bad' && /HOA website scan: its trigger is missing/.test(j.why) && j.rows[4].last === 'no trigger');
  const all = c.trAll_(env());
  check('all ten, grouped', all.items.length === 10 && J(all.items.map(i => i.group || 'emails')) === J(['emails', 'emails', 'emails', 'emails', 'emails', 'slack', 'slack', 'slack', 'jobs', 'jobs']));
}

console.log('\nSlack TEST messages record nothing');
{
  const c = ctx();
  const b = c.trTestify_([{ type: 'section', text: { type: 'mrkdwn', text: 'Q' } }, { type: 'actions', elements: [{ type: 'button', action_id: 'wellness_energy_4', value: '4' }] }, { type: 'section', accessory: { type: 'button', action_id: 'move_done' } }], '123');
  check('a TEST line on top, and every button marked as a test', /🧪 \*TEST\*/.test(J(b[0])) && b[2].elements[0].action_id === 'test__123__wellness_energy_4' && b[3].accessory.action_id === 'test__123__move_done' && b.length === 4);
  check('a test tap reads back its id and the real action', J(c.trTestAction_('test__123__wellness_energy_4')) === J({ id: '123', action: 'wellness_energy_4' }) && c.trTestAction_('wellness_energy_4') === null);
  const I = SLACK.indexOf('function handleSlackInteractionSync_(');
  const body = SLACK.slice(I, SLACK.indexOf('\n}\n', I));
  check('the Slack tap handler sends a test tap away before anything is recorded', /if \(actionId\.indexOf\('test__'\) === 0\) \{ if \(typeof trSlackTestTap_ === 'function'\) trSlackTestTap_\(payload\); return; \}/.test(body) && body.indexOf("actionId.indexOf('test__') === 0") < body.indexOf("if (actionId === 'acknowledge_flag')"));
  const store = {}, responses = [];
  const t = ctx({ veraStoreGet_: k => store[k] || null, veraStoreSet_: (k, v) => { store[k] = v; }, veraStateProps_: () => ({ setProperty() {} }), sendSlackResponse_: (u, txt) => responses.push(txt) });
  store.TESTS_SLACK_123 = J({ which: 'morning', at: 'x', reply: null });
  t.trSlackTestTap_({ actions: [{ action_id: 'test__123__wellness_energy_4', value: '4', text: { text: '4' } }], response_url: 'https://hooks.example.test/r' });
  const kept = JSON.parse(store.TESTS_SLACK_123);
  check('a test tap is kept for the page, with what you tapped', kept.reply && kept.reply.label === '4' && kept.reply.action === 'wellness_energy_4');
  check('…and the message says VERA read it, and that nothing was logged', responses.length === 1 && /VERA read your tap: 4/.test(responses[0]));
  check('the gate in words', t.trGateWords_({ go: 'digest', why: 'quiet' }) === 'wait for tomorrow’s morning email (quiet hours)' && t.trGateWords_({ go: 'send', why: 'always' }) === 'go now (it always goes, even in quiet hours)');
  check('the routes are owner-only', ['test_checkin_send', 'test_checkin_status', 'test_push_send', 'test_job_steps'].every(a => new RegExp("case '" + a + "':\\s+return jsonOut_\\(peopleOwnerOnly_\\(\\) \\|\\|").test(WEB)));
  check('away is decided, not counted (awayHolds_ would count it as held)', /awayHoldsDecide_\(away, notifWhileAway_\(k\)\)/.test(SRC) && !/awayHolds_\(/.test(SRC.replace(/awayHoldsDecide_/g, '')));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
