// #267 The monthly AI-off drill (AiDrill.js): the nightly run goes without AI once a month, live.
// The 2nd Tuesday if quiet, else a random quiet night that week or the next; quiet = not the 1st, no
// trip, not away, AI on. The night before, a night that isn't quiet any more asks for another night;
// a nudge from the 20th, overdue from the 24th. The report names only what paused and what broke; a
// break raises a flag with "Fixed: re-test tonight". Config ai_mode is never touched. Invented dates.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const J = JSON.stringify;
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));

let TODAY, CFG, STORE, TRIPS, AWAY, FLAGS, SLACK, LOGS, OWNER, CALLS, STATE, PROPS;
const S = {
  JSON, Math, Date, String, Number, Object, Array, RegExp, isNaN, parseFloat, encodeURIComponent, Logger: { log() {} },
  Utilities: { formatDate: () => TODAY }, Session: { getScriptTimeZone: () => 'America/Chicago' },
  getConfigValues: () => CFG,
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => PROPS[k] || null }) },
  CacheService: { getScriptCache: () => ({ get: () => null, put() {}, remove() {} }) },
  fetchTracked_: (src, url, opt) => { CALLS.push(src); return { getResponseCode: () => 200, getContentText: () => J({ content: [{ type: 'text', text: 'hi' }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 } }) }; },
  veraStateGet_: () => STATE, veraStateSet_: (b, o) => { Object.assign(STATE, o); },
  veraStoreGet_: k => (k in STORE ? STORE[k] : null), veraStoreSet_: (k, v) => { STORE[k] = String(v); return true; },
  getUpcomingTravel_: () => TRIPS, readPTOConfig_: () => ({}), getUpcomingTripsForLegs_: () => TRIPS,
  awayStatus_: () => AWAY,
  getSpreadsheet: () => ({ getSheetByName: () => ({}) }), TABS: { FLAGS: 'Flags' },
  upsertKeyedFlags_: (sh, prefix, source, wanted) => { FLAGS.push({ prefix, source, wanted: JSON.parse(J(wanted)) }); },
  sendSlackLog_: t => SLACK.push(t), veraLog_: function() { LOGS.push([].slice.call(arguments)); }, getApiHealth_: () => ({}),
  peopleOwnerOnly_: () => OWNER ? null : { ok: false, error: 'Only the owner can do that' },
};
vm.createContext(S);
try { vm.runInContext(read('AiGateway.js'), S); } catch (e) { check('AiGateway.js loads', false, e.message); }
try { vm.runInContext(read('AiDrill.js'), S); } catch (e) { check('AiDrill.js loads', false, e.message); }
const reset = t => { TODAY = t; CFG = { ai_mode: 'on' }; STORE = {}; TRIPS = []; AWAY = { on: false, until: '' }; FLAGS = []; SLACK = []; LOGS = []; OWNER = true; CALLS = []; STATE = {};
  PROPS = { CLAUDE_API_KEY: 'TEST-CL', GEMINI_API_KEY: 'TEST-GM' }; S.AI_DRILL_ON_ = false; S.AI_DRILL_HITS_ = {}; };
const lastFlags = () => (FLAGS[FLAGS.length - 1] || { wanted: {} }).wanted;
const st = () => JSON.parse(STORE.AI_DRILL || '{}');
const ctx = (o) => Object.assign({ today: TODAY, trips: [], away: {}, aiMode: 'on' }, o || {});

console.log('\ndates');
reset('2027-01-04');
check('2nd Tuesday: Jan 2027 → Jan 12 (the mockup’s night)', S.adSecondTuesday_('2027-01') === '2027-01-12', S.adSecondTuesday_('2027-01'));
check('…a month that starts on a Tuesday → the 8th, not the 1st', S.adSecondTuesday_('2027-06') === '2027-06-08' && S.adSecondTuesday_('2026-12') === '2026-12-08', S.adSecondTuesday_('2027-06'));
check('…a month that starts on a Wednesday → the 14th', S.adSecondTuesday_('2027-09') === '2027-09-14', S.adSecondTuesday_('2027-09'));
check('labels read "Tue Jan 12"', S.adLabel_('2027-01-12') === 'Tue Jan 12' && S.adLabel_('2027-02-28') === 'Sun Feb 28' && S.adLabel_('') === '');

console.log('\nwhat a quiet night is');
check('an ordinary night is quiet', S.adQuiet_('2027-01-12', ctx()).ok);
check('never the 1st', !S.adQuiet_('2027-02-01', ctx()).ok && /1st/.test(S.adQuiet_('2027-02-01', ctx()).why));
check('not when AI is already off or on backup only', !S.adQuiet_('2027-01-12', ctx({ aiMode: 'off' })).ok && !S.adQuiet_('2027-01-12', ctx({ aiMode: 'backup' })).ok);
const lisbon = [{ startDate: '2027-01-12', endDate: '2027-01-16', label: 'Lisbon' }];
check('not a trip’s first day, naming the trip', !S.adQuiet_('2027-01-12', ctx({ trips: lisbon })).ok && /head out.*Lisbon/.test(S.adQuiet_('2027-01-12', ctx({ trips: lisbon })).why));
check('not while the trip is under way, nor its last day', !S.adQuiet_('2027-01-14', ctx({ trips: lisbon })).ok && !S.adQuiet_('2027-01-16', ctx({ trips: lisbon })).ok);
check('the night after the trip is quiet again', S.adQuiet_('2027-01-17', ctx({ trips: lisbon })).ok);
check('away with no end date: tonight isn’t quiet, a later night is', !S.adQuiet_('2027-01-04', ctx({ away: { on: true } })).ok && S.adQuiet_('2027-01-12', ctx({ away: { on: true } })).ok);
check('away until a date: quiet only after it', !S.adQuiet_('2027-01-10', ctx({ away: { on: true, until: '2027-01-10' } })).ok && S.adQuiet_('2027-01-11', ctx({ away: { on: true, until: '2027-01-10' } })).ok);

console.log('\nthe plan');
check('quiet 2nd Tuesday → that night', S.adPlanNight_('2027-01', () => true, () => 0.5) === '2027-01-12');
const busyTue = d => d !== '2027-01-12';
check('busy → a quiet night that week (Mon) when the dice say first', S.adPlanNight_('2027-01', busyTue, () => 0) === '2027-01-11', S.adPlanNight_('2027-01', busyTue, () => 0));
check('…or as late as the next week’s Sunday', S.adPlanNight_('2027-01', busyTue, () => 0.999) === '2027-01-24', S.adPlanNight_('2027-01', busyTue, () => 0.999));
const picks = {}; for (let i = 0; i < 200; i++) picks[S.adPlanNight_('2027-01', busyTue, Math.random)] = 1;
check('never outside the two weeks, never the busy Tuesday', Object.keys(picks).every(d => d >= '2027-01-11' && d <= '2027-01-24' && d !== '2027-01-12'), Object.keys(picks).join(','));
check('random: more than one night comes up', Object.keys(picks).length > 3);
check('only quiet nights are picked', S.adPlanNight_('2027-01', d => d === '2027-01-19', Math.random) === '2027-01-19');
check('none quiet → no night (VERA asks)', S.adPlanNight_('2027-01', () => false, Math.random) === '');
check('suggestions: the next quiet nights in the month, after today', J(S.adSuggest_('2027-01', '2027-01-11', d => !['2027-01-13'].includes(d), 3)) === J(['2027-01-12', '2027-01-14', '2027-01-15']));
check('…never past the month’s end', J(S.adSuggest_('2027-01', '2027-01-30', () => true, 3)) === J(['2027-01-31']));

console.log('\nis tonight a drill night');
const plan = { month: '2027-01', planned: '2027-01-12', picked: '', tonight: '', ranMonth: '' };
check('the set night, quiet, not run yet → yes', S.adTonight_(plan, '2027-01-12', true, 'on') === true);
check('another night → no', S.adTonight_(plan, '2027-01-13', true, 'on') === false);
check('a night you picked beats the plan', S.adTonight_(Object.assign({}, plan, { picked: '2027-01-14' }), '2027-01-14', true, 'on') && !S.adTonight_(Object.assign({}, plan, { picked: '2027-01-14' }), '2027-01-12', true, 'on'));
check('already ran this month → no', S.adTonight_(Object.assign({}, plan, { ranMonth: '2027-01' }), '2027-01-12', true, 'on') === false);
check('not quiet on the night → no', S.adTonight_(plan, '2027-01-12', false, 'on') === false);
check('Run tonight (or a re-test) → yes, quiet or not', S.adTonight_(Object.assign({}, plan, { tonight: '2027-01-20' }), '2027-01-20', false, 'on') === true);
check('AI already off → never (it would prove nothing)', S.adTonight_(Object.assign({}, plan, { tonight: '2027-01-12' }), '2027-01-12', true, 'off') === false);

console.log('\nflags');
const Q = (o) => d => S.adQuiet_(d, ctx(o));
let f = S.adFlags_(plan, '2027-01-11', Q({ trips: lisbon }));
const k = 'AIDRILL|2027-01';
check('the night before, not quiet any more → a Medium flag naming why', f[k] && f[k].urgency === 'Medium' && /Jan 12 isn’t quiet any more/.test(f[k].flag) && /head out.*Lisbon/.test(f[k].reason), J(f));
check('…with quiet nights to pick (not the trip days)', f[k] && J(f[k].suggest) === J(['2027-01-17', '2027-01-18', '2027-01-19']) && /Sun Jan 17/.test(f[k].reason), f[k] && J(f[k].suggest));
check('two nights before: no flag yet', !Object.keys(S.adFlags_(plan, '2027-01-10', Q({ trips: lisbon }))).length);
check('still quiet the night before: no flag', !Object.keys(S.adFlags_(plan, '2027-01-11', Q())).length);
check('asked, and still not quiet on the night itself: the flag stays', !!S.adFlags_(Object.assign({}, plan, { ask: true }), '2027-01-12', Q({ trips: lisbon }))[k]);
check('the night went by without one → pick a night', /went by/.test((S.adFlags_(plan, '2027-01-14', Q())[k] || {}).reason || ''));
check('no quiet night planned → pick a night', /Pick a night/.test((S.adFlags_(Object.assign({}, plan, { planned: '' }), '2027-01-05', Q())[k] || {}).flag || ''));
check('the 20th, not run → the nudge', /No AI-off drill yet this month/.test((S.adFlags_(plan, '2027-01-20', Q())[k] || {}).flag || ''));
check('…not when you picked a night ahead', !S.adFlags_(Object.assign({}, plan, { picked: '2027-01-22' }), '2027-01-20', Q())[k]);
check('the 24th, not run → overdue, naming the month', /overdue/.test((S.adFlags_(plan, '2027-01-24', Q())[k] || {}).flag || '') && /January/.test(S.adFlags_(plan, '2027-01-24', Q())[k].reason));
check('a planned night ahead on the 17th: no nudge before the 20th', !S.adFlags_(Object.assign({}, plan, { planned: '2027-01-19' }), '2027-01-17', Q())[k]);
check('the 19th: no nudge yet', !S.adFlags_(Object.assign({}, plan, { picked: '2027-01-21' }), '2027-01-19', Q())[k]);
check('ran this month → nothing to ask', !Object.keys(S.adFlags_(Object.assign({}, plan, { ranMonth: '2027-01' }), '2027-01-25', Q())).length);
check('set for tonight → nothing to ask', !Object.keys(S.adFlags_(Object.assign({}, plan, { tonight: '2027-01-24' }), '2027-01-24', Q())).length);
const broke = Object.assign({}, plan, { ranMonth: '2027-01', brokeOpen: true, last: { month: '2027-01', ok: false, broke: ['packSync_ — list is empty'] } });
f = S.adFlags_(broke, '2027-01-13', Q());
check('something broke → its own flag, naming the step and the re-test', f['AIDRILL|2027-01|broke'] && /packSync_ broke without AI/.test(f['AIDRILL|2027-01|broke'].flag) && /list is empty/.test(f['AIDRILL|2027-01|broke'].reason) && /re-test tonight/.test(f['AIDRILL|2027-01|broke'].reason), J(f));
check('…and it stays until a re-test passes', !!S.adFlags_(broke, '2027-02-03', Q())['AIDRILL|2027-01|broke'] && !S.adFlags_(Object.assign({}, broke, { brokeOpen: false }), '2027-01-13', Q())['AIDRILL|2027-01|broke']);

console.log('\nthe launch month (December 2026)');
{ const dec = { month: '2026-12', planned: '', picked: '', ranMonth: '' };
  check('no nudge or overdue in December: the drill starts in January', !Object.keys(S.adFlags_(dec, '2026-12-22', Q())).length && !Object.keys(S.adFlags_(dec, '2026-12-28', Q())).length);
  const v = S.adView_(dec, '2026-12-22', Q());
  check('the card shows the first drill: Tue Jan 12, planned on Jan 1', v.early === true && v.upcoming && v.upcoming.date === '2027-01-12' && v.upcoming.label === 'Tue Jan 12' && v.upcoming.planned === 'Jan 1', J(v.upcoming));
  const ranV = S.adView_({ month: '2027-01', planned: '2027-01-12', ranMonth: '2027-01' }, '2027-01-20', Q());
  check('after a month’s drill: the next month’s 2nd Tuesday', !ranV.early && ranV.upcoming && ranV.upcoming.date === '2027-02-09' && ranV.upcoming.planned === 'Feb 1', J(ranV.upcoming));
  check('a night set this month: no upcoming line', S.adView_(plan, '2027-01-05', Q()).upcoming === null);
  check('a break in December still raises its flag', !!S.adFlags_({ month: '2026-12', brokeOpen: true, last: { month: '2026-12', ok: false, broke: ['x_ — y'] } }, '2026-12-23', Q())['AIDRILL|2026-12|broke']); }

console.log('\nthe report');
const FEAT = [{ id: 'flags', n: 'Nightly flags' }, { id: 'inbox', n: 'Inbox sorting' }, { id: 'packing', n: 'Packing lists' }, { id: 'gifts', n: 'Gift ideas' }];
let r = S.adResult_({ flags: 3, inbox: 1, packing: 2 }, FEAT, f => f.id !== 'packing', [], []);
check('features that went without AI: ready ones ran, the rest paused; unused ones aren’t named', J(r.ran) === J(['Nightly flags', 'Inbox sorting']) && J(r.paused) === J(['Packing lists']) && r.ok, J(r));
let t = S.adReportText_('2027-01-12', r, 119, false);
check('#vera-logs: the night, ran count, paused by name, 0 broke, AI back for the morning', /AI-off drill, Tue Jan 12: the nightly run went without AI \(119 steps\)/.test(t) && /✓ 2 features ran on their no-AI path/.test(t) && /⏸ 1 paused, as expected: Packing lists/.test(t) && /✗ 0 broke/.test(t) && /back on for the morning email/.test(t), t);
r = S.adResult_({}, FEAT, () => true, ['packSync_ — list is empty'], ['writeFlags']);
check('broke = the night’s step warnings and anything cut off', !r.ok && J(r.broke) === J(['packSync_ — list is empty', 'writeFlags — cut off']), J(r));
check('…and each is listed', /✗ 2 broke:\n• packSync_ — list is empty\n• writeFlags — cut off/.test(S.adReportText_('2027-01-12', r, 5, true)) && /re-test/.test(S.adReportText_('2027-01-12', r, 5, true)));
check('nothing paused → no paused line', !/paused/.test(S.adReportText_('2027-01-12', { ran: ['A'], paused: [], broke: [], ok: true }, 3, false)));

console.log('\nAI is off for the drill run only');
reset('2027-01-12');
check('normally the gateway follows Config', S.aiSettings_().mode === 'on');
S.AI_DRILL_ON_ = true;
check('during the drill: mode off, Config untouched', S.aiSettings_().mode === 'off' && CFG.ai_mode === 'on' && J(CFG) === J({ ai_mode: 'on' }));
let res = S.veraAiCall_('flags', { model: 'x', max_tokens: 10, messages: [{ role: 'user', content: 'hi' }] });
check('a call during the drill gets the no-AI answer (503) and reaches no provider', res.code === 503 && CALLS.length === 0, res.code + ' ' + CALLS.length);
check('…and is counted for its feature', S.AI_DRILL_HITS_.flags === 1, J(S.AI_DRILL_HITS_));
S.AI_DRILL_ON_ = false;
res = S.veraAiCall_('flags', { model: 'x', max_tokens: 10, messages: [{ role: 'user', content: 'hi' }] });
check('after the drill: AI answers again, nothing counted', res.code === 200 && CALLS.length === 1 && S.AI_DRILL_HITS_.flags === 1, res.code);
const night = { id: '2027-01-12', vars: {}, failures: [], killed: [], timings: [] };
S.AI_DRILL_HITS_ = { flags: 2 }; S.adMergeHits_(night); S.AI_DRILL_HITS_ = { flags: 1, packing: 1 }; S.adMergeHits_(night);
check('hits from each part add up in the night’s state (they survive hand-offs)', J(night.vars.drillHits) === J({ flags: 3, packing: 1 }) && !Object.keys(S.AI_DRILL_HITS_).length, J(night.vars.drillHits));

console.log('\nthe night, end to end');
reset('2027-01-12');
check('the month’s first look plans the 2nd Tuesday, and tonight is it', S.adIsDrillNight_('2027-01-12') === true && st().planned === '2027-01-12' && st().month === '2027-01', STORE.AI_DRILL);
check('…not when AI is off in Config', (CFG.ai_mode = 'off', S.adIsDrillNight_('2027-01-12') === false));
CFG.ai_mode = 'on';
night.failures = ['checkPackingLists_ — list is empty'];
S.adFinish_(night);
check('the report goes to #vera-logs and the System Log', SLACK.length === 1 && /AI-off drill, Tue Jan 12/.test(SLACK[0]) && LOGS.length === 1 && LOGS[0][2] === 'Warning', J(SLACK));
check('the result is kept; the month counts as run', st().last.ok === false && st().ranMonth === '2027-01' && st().brokeOpen === true && J(st().last.broke) === J(['checkPackingLists_ — list is empty']));
check('…and the broke flag is raised now, not tomorrow', !!lastFlags()['AIDRILL|2027-01|broke'] && FLAGS[FLAGS.length - 1].prefix === 'AIDRILL|', J(lastFlags()));
check('no longer a drill night (ran this month)', S.adIsDrillNight_('2027-01-12') === false);
TODAY = '2027-01-13';
let w = S.webAiDrillTonight_();
check('Fixed: re-test tonight → set for tonight, said so', w.ok && w.retest && /Re-test set for tonight/.test(w.message) && st().tonight === '2027-01-13', J(w));
check('…tonight runs as a drill', S.adIsDrillNight_('2027-01-13') === true);
const night2 = { id: '2027-01-13', vars: {}, failures: [], killed: [], timings: [{}, {}] };
S.adFinish_(night2);
check('a clean re-test clears the broke flag and says so', !st().brokeOpen && !lastFlags()['AIDRILL|2027-01|broke'] && /re-test/.test(SLACK[SLACK.length - 1]) && /✗ 0 broke/.test(SLACK[SLACK.length - 1]), J(lastFlags()));

console.log('\nthe nightly step');
reset('2027-01-11');
TRIPS = lisbon;
STORE.AI_DRILL = J({ month: '2027-01', planned: '2027-01-12', picked: '', ranMonth: '' });
S.adNightly_();
check('the night before a trip day: asks, and the flag is written', st().ask === true && /isn’t quiet any more/.test((lastFlags()[k] || {}).flag || ''), J(lastFlags()));
check('the card’s suggestions aren’t written to the sheet', !('suggest' in (lastFlags()[k] || {})));
reset('2027-02-01');
STORE.AI_DRILL = J({ month: '2027-01', planned: '2027-01-12', ranMonth: '2027-01', last: { date: '2027-01-12', ok: true, ran: [], paused: [], broke: [] } });
S.adNightly_();
check('a new month: a new plan, last month’s result kept', st().month === '2027-02' && st().planned === '2027-02-09' && st().last.date === '2027-01-12' && st().ranMonth === '2027-01', STORE.AI_DRILL);

console.log('\nroutes');
reset('2027-01-11');
check('pick: a bad date is refused', S.webAiDrillSet_({ date: 'soon' }).ok === false);
check('pick: a past night is refused', /ahead/.test(S.webAiDrillSet_({ date: '2027-01-05' }).error || ''));
check('pick: next month is refused (planned on the 1st)', /this month/.test(S.webAiDrillSet_({ date: '2027-02-09' }).error || ''));
w = S.webAiDrillSet_({ date: '2027-01-14' });
check('pick: saved, said so with the night', w.ok && st().picked === '2027-01-14' && /set for Thu Jan 14/.test(w.message) && w.view.night === '2027-01-14', J(w));
TRIPS = [{ startDate: '2027-01-19', endDate: '2027-01-19', label: 'Denver' }];
w = S.webAiDrillSet_({ date: '2027-01-19' });
check('pick a busy night: saved with a heads-up', w.ok && /Heads up: you head out/.test(w.message), w.message);
CFG.ai_mode = 'off';
check('run tonight with AI off: refused, says why', /already off/.test(S.webAiDrillTonight_().error || ''));
CFG.ai_mode = 'on';
OWNER = false;
check('owner only', S.webAiDrill_().ok === false && S.webAiDrillSet_({ date: '2027-01-14' }).ok === false && S.webAiDrillTonight_().ok === false);
OWNER = true;
let v = S.webAiDrill_();
check('the card: the night, quiet or not, the last result, suggestions', v.ok && v.night === '2027-01-19' && v.quiet === false && Array.isArray(v.suggest) && v.suggest.length === 3, J(v));
check('flag info: pick nights for the month flag, re-test for the broke one', S.adFlagInfo_('AIDRILL|2027-01').kind === 'pick' && S.adFlagInfo_('AIDRILL|2027-01').max === '2027-01-31' && S.adFlagInfo_('AIDRILL|2027-01|broke').kind === 'broke' && S.adFlagInfo_('TODOEV|x') === null);

console.log('\nwiring');
const NR = read('NightlyRunner.js'), GW = read('AiGateway.js'), WA = read('WebApp.js'), FT = read('FlagsTasks.js'), AD = read('AiDrill.js'), APP = read('docs/app.js'), IDX = read('docs/index.html');
check('nightlyRun marks a drill night', /if \(typeof adIsDrillNight_ === 'function' && adIsDrillNight_\(st\.id\)\) \{ st\.drill = true;/.test(NR));
check('each part turns AI off from the night’s state (survives hand-offs)', /AI_DRILL_ON_ = !!st\.drill;/.test(NR));
check('hits saved after each step; the report at the end', /if \(st\.drill && typeof adMergeHits_ === 'function'\) adMergeHits_\(st\);/.test(NR) && /if \(st\.drill && typeof adFinish_ === 'function'\) adFinish_\(st\);/.test(NR));
check('the nightly step runs', /S\('adNightly_', 3, function\(\) \{ adNightly_\(\); \}\)/.test(NR));
check('the gateway hook counts no-AI calls only during the drill', /if \(typeof AI_DRILL_ON_ !== 'undefined' && AI_DRILL_ON_ && typeof adNoteHit_ === 'function'\) adNoteHit_\(task\);/.test(GW));
check('Config ai_mode is never written by the drill', !/webSetConfigValue_|setConfigValue|aiSwitch|\.setValue\(|ai_mode'?\s*[:=]/.test(AD));
check('routes', /case 'ai_drill':\s+return jsonOut_\(webAiDrill_\(\)\)/.test(WA) && /case 'ai_drill_set':\s+return jsonOut_\(webAiDrillSet_\(e\.parameter\)\)/.test(WA) && /case 'ai_drill_tonight':\s+return jsonOut_\(webAiDrillTonight_\(\)\)/.test(WA));
check('flags carry the card info', /if \(di\) f\.aiDrill = di;/.test(WA));
check('the prefix is listed', /\{ prefix: 'AIDRILL\|',/.test(FT));
check('the flag card: quiet nights, a date, run tonight, re-test', /main==='drill'&&drill\.kind==='broke'/.test(APP) && /"Fixed: re-test tonight"/.test(APP) && /onAction\('ai_drill_set',flag\.id,null,null,null,\{date:d\.date\}\)/.test(APP) && /"Run one tonight"/.test(APP) && /className:"drill-date"/.test(APP));
check('the toasts show the server’s words', /ai_drill_set:res&&res\.message\?res\.message:/.test(APP) && /ai_drill_tonight:res&&res\.message\?res\.message:/.test(APP));
check('the Tests page shows the drill card', /h\(AiDrillCard,\{call:call\}\)/.test(APP) && /function AiDrillCard\(props\)/.test(APP));
check('the card’s saves tell you what happened', /sfSay_\(\{msg:d\.message\|\|'✓ Saved'\}\)/.test(APP) && /Nothing changed\.',bad:true/.test(APP));
check('index.html is rebuilt', IDX.indexOf('function AiDrillCard(props)') !== -1 && IDX.indexOf('"Fixed: re-test tonight"') !== -1);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
