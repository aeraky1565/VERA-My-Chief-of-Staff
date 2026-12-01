// Switching AI modes safely (AiSwitch.js, #260): a mode switch needs its word typed (checked on the
// server too); what is running or due comes from the Run Log; "after it finishes" queues the switch
// and a one-minute trigger applies it once nothing runs (30 minutes at most); every switch goes to
// the System Log and Slack; Undo works for 5 minutes; non-switch changes go through untouched.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const SW = read('AiSwitch.js'), GW = read('AiGateway.js'), RL = read('RunLog.js'), WEB = read('WebApp.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const MIN = 60 * 1000, HOUR = 60 * MIN, DAY = 24 * HOUR;

let NOW, CFG, STATE, LOGS, SLACK, TRIGGERS, ROWS, OWNER;
const S = {
  JSON, Math, String, Number, Object, Array, isNaN, isFinite, parseFloat, RegExp,
  Date: class extends Date { constructor(...a) { super(...(a.length ? a : [NOW])); } static now() { return NOW; } static parse(s) { return Date.parse(s); } },
  Logger: { log() {} }, Session: { getScriptTimeZone: () => 'UTC' },
  Utilities: { formatDate: d => new Date(d).toISOString().slice(11, 16) },
  getConfigValues: () => CFG, PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'k' }) },
  CacheService: { getScriptCache: () => ({ get: () => null, put() {}, remove() {} }) },
  veraStateGet_: () => STATE, veraStateSet_: (b, o) => { Object.assign(STATE, o); },
  webSetConfigValue_: e => { CFG[e.parameter.key] = e.parameter.value; return { ok: true }; },
  veraLog_: (r, c, st, sum) => LOGS.push(sum), sendSlackLog_: t => SLACK.push(t),
  peopleOwnerOnly_: () => OWNER ? null : { ok: false, error: 'Only the owner can do this.' },
  getApiHealth_: () => ({}), fetchTracked_: () => { throw new Error('no network'); },
  ScriptApp: { getProjectTriggers: () => TRIGGERS.map(h => ({ getHandlerFunction: () => h, h })), deleteTrigger: t => { TRIGGERS.splice(TRIGGERS.indexOf(t.h), 1); },
    newTrigger: h => ({ timeBased: () => ({ after: ms => ({ create: () => TRIGGERS.push(h) }) }) }) },
  runLogTabsToRead_: () => [{ fn: null, sheet: { getLastRow: () => ROWS.length + 1, getRange: (r, c, n) => ({ getValues: () => ROWS.slice(r - 2, r - 2 + n) }) } }],
};
vm.createContext(S);
vm.runInContext(GW + '\n' + SW + '\n' + RL.match(/var RUN_LOG_HEADERS_ = \[[\s\S]*?\];\n/)[0] + RL.match(/var RUN_LOG_C_ = [^\n]*\n/)[0] + RL.match(/var RUN_LOG_ORDER_ = [^\n]*\n/)[0] +
  RL.match(/var RUN_LOG_TABS_ = [\s\S]*?\};\n/)[0] + RL.match(/var RUN_LOG_RETIRED_ = [^\n]*\n/)[0] + (function() { const at = RL.indexOf('function runLogJobs_('); return RL.slice(at, RL.indexOf('\n}\n', at) + 3); })(), S);
const T0 = Date.UTC(2026, 11, 1, 2, 55);   // 2:55 AM
const row = (startMs, fn, status) => { const r = Array(13).fill(''); r[0] = new Date(startMs); r[1] = fn; r[2] = status || 'Done'; return r; };
const reset = () => { NOW = T0; CFG = { ai_mode: 'on' }; STATE = {}; LOGS = []; SLACK = []; TRIGGERS = []; ROWS = []; OWNER = true; };
reset();

// ---- what counts as a switch ----
const s = S.aiSettingsFrom_({});
check('a mode change is a switch: its word is the new mode', J(S.aiSwitchOf_({ ai_mode: 'off' }, s)) === J({ kind: 'mode', word: 'OFF', from: 'AI on', to: 'AI off' }));
check('a new primary is a switch: its word is the provider', (S.aiSwitchOf_({ ai_primary: 'gemini', ai_backup: 'claude' }, s) || {}).word === 'GEMINI');
check('a preset that turns AI back on asks for ON (mode wins)', S.aiSwitchOf_({ ai_mode: 'on', ai_primary: 'gemini' }, S.aiSettingsFrom_({ ai_mode: 'off' })).word === 'ON');
check('models, caps, Never AI and the same mode are not switches', S.aiSwitchOf_({ ai_model_claude_fast: 'claude-haiku-4-5' }, s) === null && S.aiSwitchOf_({ ai_daily_cap: '1' }, s) === null && S.aiSwitchOf_({ ai_never_photos: 'yes' }, s) === null && S.aiSwitchOf_({ ai_mode: 'on' }, s) === null);

// ---- busy: running now, and due soon from each job's usual gap ----
const jobs = [
  { fn: 'nightlyRun', runs: [{ started: T0 - DAY + 5 * MIN, status: 'Done' }, { started: T0 - 2 * DAY + 5 * MIN }, { started: T0 - 3 * DAY + 5 * MIN }] },   // 3:00 daily
  { fn: 'hourlyCheck', runs: [{ started: T0 - 25 * MIN, status: 'Done' }, { started: T0 - 85 * MIN }, { started: T0 - 145 * MIN }] },                       // :30 hourly → 3:30
  { fn: 'morningNudge', runs: [{ started: T0 - DAY + 4 * HOUR }, { started: T0 - 2 * DAY + 4 * HOUR }, { started: T0 - 3 * DAY + 4 * HOUR }] },         // 6:55 daily
  { fn: 'runEmailScan_', runs: [{ started: T0 - 2 * MIN, status: 'Running' }] },
  { fn: 'scanUSPSMail_', runs: [{ started: T0 - 20 * MIN, status: 'Running' }] },   // cut off long ago
];
let b = S.aiBusyFrom_(jobs, T0);
check('running now: a Running row under 7 minutes old, by its card name', J(b.running.map(r => r.name)) === J(['Email scan']));
check('a Running row past 7 minutes was cut off, not running', !b.running.some(r => r.fn === 'scanUSPSMail_'));
check('due soon: the nightly run usually starts in 5 minutes', J(b.soon.map(r => r.name)) === J(['Nightly run']) && b.soon[0].at === T0 + 5 * MIN);
check('the hourly check (35 min away) and the morning email (4 h) are not soon', !b.soon.some(r => /Hourly|Morning/.test(r.name)));
check('a job with fewer than 3 runs isn’t guessed', S.aiBusyFrom_([{ fn: 'x', runs: [{ started: T0 - DAY + MIN }, { started: T0 - 2 * DAY + MIN }] }], T0).soon.length === 0);
check('busy from the Run Log rows', (ROWS = [row(T0 - 2 * MIN, 'runEmailScan_', 'Running')], J(S.aiBusy_().running.map(r => r.fn))) === J(['runEmailScan_']));
reset();

// ---- the route: typed word, now, queued, cancel, undo ----
let r = S.webAiSettingsSet_({ changes: { ai_mode: 'off' } });
check('no typed word → refused, nothing saved', r.ok === false && /Type OFF to confirm/.test(r.error) && r.needs === 'OFF' && CFG.ai_mode === 'on');
r = S.webAiSettingsSet_({ changes: { ai_mode: 'off' }, typed: 'of' });
check('the wrong word → refused', r.ok === false && CFG.ai_mode === 'on');
r = S.webAiSettingsSet_({ changes: { ai_mode: 'off' }, typed: ' off ' });
check('the word, any case → switched now', r.ok && r.switched && CFG.ai_mode === 'off');
check('the switch goes to the System Log and Slack', /AI switched from AI on to AI off by you/.test(LOGS[0]) && /^🧠 AI switched from AI on to AI off/.test(SLACK[0]) && /Undo on the AI page within 5 minutes/.test(SLACK[0]));
check('the page shows Undo for 5 minutes', r.switch.undo && r.switch.undo.to === 'AI off' && r.switch.undo.until === T0 + 5 * MIN);
NOW = T0 + 4 * MIN;
r = S.webAiSwitchUndo_();
check('Undo puts back what was there, logged', r.ok && r.undone && CFG.ai_mode === 'on' && /AI switch undone: back to AI on/.test(SLACK[1]));
check('Undo works once', S.webAiSwitchUndo_().ok === false);
reset(); S.webAiSettingsSet_({ changes: { ai_mode: 'backup' }, typed: 'BACKUP' }); NOW = T0 + 5 * MIN;
check('Undo ends after 5 minutes', S.webAiSwitchUndo_().ok === false && CFG.ai_mode === 'backup');
reset();
r = S.webAiSettingsSet_({ changes: { ai_model_claude_fast: 'claude-haiku-4-5' } });
check('a model change goes straight through: no word, no log', r.ok && CFG.ai_model_claude_fast === 'claude-haiku-4-5' && !LOGS.length && !SLACK.length);
// queued while something runs
reset(); ROWS = [row(T0 - 2 * MIN, 'nightlyRun', 'Running')];
r = S.webAiSettingsSet_({ changes: { ai_mode: 'off' }, typed: 'OFF', when: 'after' });
check('"after it finishes" with a job running → queued, nothing changed yet', r.ok && r.queued && CFG.ai_mode === 'on' && r.switch.pending.to === 'AI off' && J(r.switch.pending.waitingFor) === J(['Nightly run']));
check('…a one-minute trigger is armed, and Slack is told', J(TRIGGERS) === J(['aiApplyPendingSwitch']) && /AI will switch from AI on to AI off once Nightly run finishes/.test(SLACK[0]));
NOW = T0 + MIN; TRIGGERS.length = 0; S.aiApplyPendingSwitch();
check('the trigger waits while the job still runs, and re-arms', CFG.ai_mode === 'on' && J(TRIGGERS) === J(['aiApplyPendingSwitch']));
ROWS = [row(T0 - 2 * MIN, 'nightlyRun', 'Done')]; NOW = T0 + 2 * MIN; S.aiApplyPendingSwitch();
check('once it finishes, the switch is applied and the trigger removed', CFG.ai_mode === 'off' && TRIGGERS.length === 0 && /after the running job finished/.test(SLACK[1]) && !STATE.AI_SWITCH.includes('"pending"'));
reset(); ROWS = [row(T0 - MIN, 'nightlyRun', 'Running')];
S.webAiSettingsSet_({ changes: { ai_mode: 'off' }, typed: 'OFF', when: 'after' });
ROWS = [row(T0 + 29 * MIN, 'nightlyRun', 'Running')]; NOW = T0 + 30 * MIN; S.aiApplyPendingSwitch();
check('at 30 minutes it switches anyway', CFG.ai_mode === 'off');
reset();
r = S.webAiSettingsSet_({ changes: { ai_mode: 'off' }, typed: 'OFF', when: 'after' });
check('"after" with nothing running or due → switched now', r.switched && CFG.ai_mode === 'off' && TRIGGERS.length === 0);
reset(); ROWS = [row(T0 - MIN, 'nightlyRun', 'Running')];
S.webAiSettingsSet_({ changes: { ai_mode: 'off' }, typed: 'OFF', when: 'after' });
r = S.webAiSwitchCancel_();
check('Cancel drops the queued switch and the trigger, logged', r.ok && CFG.ai_mode === 'on' && TRIGGERS.length === 0 && !r.switch.pending && /Queued AI switch to AI off cancelled/.test(SLACK[1]));
S.aiApplyPendingSwitch();
check('a trigger left over finds nothing to do', CFG.ai_mode === 'on');
reset(); ROWS = [row(T0 - MIN, 'nightlyRun', 'Running')];
S.webAiSettingsSet_({ changes: { ai_mode: 'off' }, typed: 'OFF', when: 'after' });
S.webAiSettingsSet_({ changes: { ai_mode: 'backup' }, typed: 'BACKUP', when: 'now' });
check('a switch made now replaces a queued one', CFG.ai_mode === 'backup' && TRIGGERS.length === 0 && !STATE.AI_SWITCH.includes('"pending"'));
reset(); S.webAiSettingsSet_({ changes: { ai_mode: 'off' }, typed: 'OFF' }); OWNER = false;
check('owner only: busy, undo, cancel', S.webAiBusy_().ok === false && /owner/.test(S.webAiSwitchUndo_().error) && CFG.ai_mode === 'off' && S.webAiSwitchCancel_().ok === false);
reset();
check('the page data carries busy and the switch view', J(Object.keys(S.webAiSettings_()).filter(k => k === 'busy' || k === 'switch')) === J(['busy', 'switch']));
check('routes: ai_busy, ai_switch_undo, ai_switch_cancel', /case 'ai_busy':\s*return jsonOut_\(webAiBusy_\(\)\)/.test(WEB) && /case 'ai_switch_undo':\s*return jsonOut_\(webAiSwitchUndo_\(\)\)/.test(WEB) && /case 'ai_switch_cancel':\s*return jsonOut_\(webAiSwitchCancel_\(\)\)/.test(WEB));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
