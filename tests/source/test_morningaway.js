// The morning run on an Away day (Dec 21): the away edition is the morning briefing, so it
// records the briefing's delivery heartbeat (the watchdog said "has not gone out in 8d" every
// hour of a trip); and every phase before the budgeted steps leaves a start marker and a
// breadcrumb, so a run killed in the travel-day briefing, Away mode or the away edition says
// where. A missing key only ever logs: the voting message points at Settings › API keys.
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const CODE = read('Code.js'), VT = read('Voting.js');
const { extractFn } = require('./career_fixtures.js')(read);
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;

function world(opts) {
  opts = opts || {};
  const props = {}, seen = [], beats = [];
  const c = { Date, Math, JSON, String, Object, Logger: { log() {} }, _MORNING_TEST_: null, MORNING_STEP_PROP_: 'MORNING_STEP',
    PropertiesService: { getScriptProperties: () => ({ setProperty: (k, v) => { props[k] = v; }, getProperty: k => props[k] || null, deleteProperty: k => { delete props[k]; } }) },
    runLogStart_() {}, sendSlackLog_() {}, isNotifEnabled_: () => true, awayCloseIfEnded_() {}, awayStatus_: () => ({ on: opts.away !== false }),
    checkAndSendTravelDayBriefings_: () => { seen.push(['travel', props.MORNING_STEP, !!props.LAST_MORNING_START]); if (opts.dieIn === 'travel') throw new Error('KILLED'); },
    checkVacationMode_: () => { seen.push(['vacation', props.MORNING_STEP]); },
    sendAwayEditionEmail_: () => { seen.push(['away', props.MORNING_STEP]); if (opts.dieIn === 'away') throw new Error('KILLED'); },
    recordHeartbeat_: k => beats.push(k), featureNoteSteps_() {}, flushSystemLog_() {},
    getSpreadsheet: () => { throw new Error('normal edition not under test'); }, props, seen, beats };
  vm.createContext(c);
  vm.runInContext(extractFn(CODE, 'morningCrumb_') + '\n' + extractFn(CODE, 'morningNudge'), c);
  return c;
}

console.log('the morning run on an Away day');
{
  const c = world();
  c.morningNudge();
  check('the start marker is written before the travel-day briefing', c.seen[0][0] === 'travel' && c.seen[0][2] === true, J(c.seen));
  check('each early phase leaves its breadcrumb while it runs (what a killed run is found by)', /^checkAndSendTravelDayBriefings_\|\d+$/.test(c.seen[0][1]) && /^checkVacationMode_\|\d+$/.test(c.seen[1][1]) && /^sendAwayEditionEmail_\|\d+$/.test(c.seen[2][1]), J(c.seen));
  check('the away edition records the briefing’s delivery', c.beats.indexOf('delivery:morning_briefing') !== -1 && c.beats.indexOf('morningNudge') !== -1, J(c.beats));
  check('a finished run clears the breadcrumb', !c.props.MORNING_STEP);
}
{
  const c = world({ dieIn: 'away' });
  try { c.morningNudge(); } catch (e) {}
  check('an away edition that fails records no delivery', c.beats.indexOf('delivery:morning_briefing') === -1, J(c.beats));
}
check('a missing voting key says where to add one, not Script Properties', /No key: add GOOGLE_CIVIC_KEY in Settings › API keys, or a Google Maps key\./.test(VT) && !/'Add GOOGLE_CIVIC_KEY in Script Properties\.'/.test(VT));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
