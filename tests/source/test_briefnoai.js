// Flags and briefings without AI (BriefNoAi.js, #260 phase 5a): the plain nightly flags, the day in
// order, the weekly trend note, the monthly note, the health note, the travel-day tips and panel, the
// weekend memo; each wired where its AI call fails; and the three bugs: last night's flags re-written,
// the weekend memo dropped, and Ask VERA saying "busy" when AI is off. Everything is invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const BN = read('BriefNoAi.js'), CL = read('Claude.js'), NR = read('NightlyRunner.js'), MAIN = read('Co' + 'de.js'), MEM = read('Memory.js'), MR = read('MonthlyReview.js'),
  WL = read('Wellness.js'), TD = read('TravelDayBriefing.js'), WP = read('WeekendPlanner.js'), TI = read('TripIdeas.js'), EP = read('EmailParser.js'), APP = read('docs/app.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
function extractFn(src, name) {
  const start = src.indexOf('function ' + name + '(');
  if (start === -1) throw new Error('not found: ' + name);
  let depth = 0;
  for (let j = src.indexOf('{', start); j < src.length; j++) { if (src[j] === '{') depth++; else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(start, j + 1); } }
  throw new Error('unbalanced: ' + name);
}
const S = { console, JSON, Math, String, Number, Object, Array, isNaN, isFinite, parseInt, RegExp, Date, Logger: { log() {} } };
vm.createContext(S);
vm.runInContext(BN, S);

// ---- flags ----
const tasks = [
  { id: 'T1', task: 'Renew passport', dueDate: '2026-11-20', isOverdue: true, daysUntilDue: -11 },
  { id: 'T2', task: 'Call the dentist', dueDate: '2026-11-29', isOverdue: true, daysUntilDue: -2 },
  { id: 'T3', task: 'Pay the plumber', dueDate: '2026-12-02', daysUntilDue: 1 },
  { id: 'T4', task: 'Sort the garage', isNeglected: true, ageInDays: 21 },
  { id: 'T5', task: 'Plan the party', dueDate: '2026-12-20', daysUntilDue: 19 }];
const events = [{ title: 'Holiday party', start: '2026-12-03 18:00', daysUntil: 2, myStatus: 'invited (no response)' }, { title: 'Book club', start: '2026-12-10 19:00', daysUntil: 9, myStatus: 'invited (no response)' }, { title: 'Standup', start: '2026-12-01 09:00', daysUntil: 0, myStatus: 'accepted' }];
let f = S.bnFlags_(events, tasks);
check('flags: overdue (High when over a week), due soon, untouched, and an invitation within 2 days', J(f.map(x => [x.flag, x.urgency])) === J([['Overdue: Renew passport', 'High'], ['Not answered yet: Holiday party', 'High'], ['Overdue: Call the dentist', 'Medium'], ['Due tomorrow: Pay the plumber', 'Medium'], ['Untouched for 21 days: Sort the garage', 'Low']]), J(f.map(x => [x.flag, x.urgency])));
check('flags: each has a stable key, a reason, and says it was written without AI', f.every(x => /^noai_/.test(x.key) && /Written without AI/.test(x.reason) && x.source));
check('flags: invitations a week out, accepted events and far tasks aren’t flagged', !f.some(x => /Book club|Standup|Plan the party/.test(x.flag)));
check('flags: at most 10', S.bnFlags_([], Array.from({ length: 30 }, (x, i) => ({ id: 'X' + i, task: 'T' + i, isOverdue: true, daysUntilDue: -1 }))).length === 10);

// ---- day plan ----
const today = [{ title: 'Dentist', start: '2026-12-01 09:00', end: '2026-12-01 10:00', location: 'Fairfax' }, { title: 'Standup', start: '2026-12-01 08:00', end: '2026-12-01 08:15' },
  { title: 'Lunch with Sam', start: '2026-12-01 10:20', end: '2026-12-01 11:30', location: 'Arlington' }, { title: '1:1', start: '2026-12-01 11:30', end: '2026-12-01 12:00' }];
let dp = S.bnDayPlan_(today, '13:00', { 1: 2, 2: 6, 3: 1 }, { 1: 'Wednesday', 2: 'Thursday', 3: 'Friday' }, ['File expenses', 'Book flights'], 'normal');
check('day plan: events in time order, with 12-hour times', J(dp.sequence.map(s => s.suggestedTime + ' ' + s.title)) === J(['8:15 AM Standup', '9:00 AM Dentist', '10:20 AM Lunch with Sam', '11:30 AM 1:1'].map((x, i) => i ? x : '8:00 AM Standup')), J(dp.sequence));
check('day plan: a short hop between places and back-to-back meetings are called out', dp.sequence[1].note === 'Only 20 min to get to Arlington' && dp.sequence[2].note === 'Back to back with 1:1' && dp.sequence[3].note === 'Keep as scheduled');
check('day plan: the heavy day ahead and one task in the first free window', /Thursday looks heavy \(6 events\)/.test(dp.weekNote) && J(dp.taskSuggestions) === J([{ task: 'File expenses', window: 'from 1:00 PM' }]) && dp.noAi === true);
check('day plan: a busy day suggests no task; an even week says nothing', S.bnDayPlan_(today, '13:00', { 1: 2, 2: 2 }, {}, ['x'], 'busy').taskSuggestions === null && S.bnDayPlan_(today, '', { 1: 2, 2: 2 }, {}, [], 'normal').weekNote === null);
check('day plan: rendered with a without-AI line instead of "reply to apply"', /analysis\.noAi \? 'Written without AI: your day in order, from the calendar\.'/.test(MAIN) && /return bnDayPlan_\(todayEvents, freeWindows\.length \?/.test(MAIN));

// ---- weekly trend ----
const LABELS = { overdue_tasks: 'Overdue tasks', active_flags_high: 'High flags', gym_sessions_this_week_ahmed: 'Gym sessions (Ahmed)', open_goals: 'Open goals' };
let tr = S.bnTrend_({ overdue_tasks: 2, active_flags_high: 4, gym_sessions_this_week_ahmed: 3, open_goals: 5 }, { overdue_tasks: 5, active_flags_high: 1, gym_sessions_this_week_ahmed: 2, open_goals: 5 }, LABELS);
check('trend: better (fewer overdue, more gym), needs attention (more high flags), one step for next week', /^Better this week: overdue tasks down 3, gym sessions \(ahmed\) up 1\. Needs attention: high flags up 3\. Next week: get high flags back to 1\./.test(tr) && /Written without AI/.test(tr), tr);
check('trend: nothing moved → no note', S.bnTrend_({ a: 1 }, { a: 1 }, {}) === '');

// ---- monthly, wellness ----
check('monthly: overdue tasks come first; else the oldest open flag; else leave', /clearing the 3 overdue tasks/.test(S.bnMonthly_('Tasks: 3 overdue, 12 open')) && /Close out “Car registration”/.test(S.bnMonthly_('Flags: 9 generated. Oldest unresolved: Car registration (40 days)')) && /12 days of leave left/.test(S.bnMonthly_('Vacation: 12 days left')) && S.bnMonthly_('All quiet.') === '');
const weeks = [{ sleep_hours_avg: 6.4, energy_avg: 2.8, mood_avg: 3, steps_avg: 6000, gym_sessions: 1, habit_completion_pct: 60 }, { sleep_hours_avg: 6.9, energy_avg: 3.2, mood_avg: 3, steps_avg: 7100, gym_sessions: 3, habit_completion_pct: 70 }];
let wl = S.bnWellness_(weeks);
check('wellness: each measure’s direction, gym range, and the sleep link', /Sleep rose from 6\.4h to 6\.9h/.test(wl) && /Energy rose from 2\.8\/5 to 3\.2\/5/.test(wl) && /Gym 1–3 sessions a week/.test(wl) && /More sleep came with more energy/.test(wl) && /aim for 7 hours/.test(wl), wl);
check('wellness: one week isn’t enough', S.bnWellness_([weeks[0]]) === '');

// ---- travel day ----
check('flight tips: west, east, same zone; unknown → nothing', /later/.test(S.bnFlightTips_(-3).pre_trip_tip) && /local bedtime/.test(S.bnFlightTips_(-3).arrival_tip) && /earlier/.test(S.bnFlightTips_(6).pre_trip_tip) && /naps/.test(S.bnFlightTips_(6).arrival_tip) && /Same time zone/.test(S.bnFlightTips_(0).pre_trip_tip) && J(S.bnFlightTips_(null)) === '{}');
const rows = [['I1', 'k', 'flight', 'UA 110 IAD→CUN', '2027-01-10', '08:15', '', 'Washington Dulles'], ['I2', 'k', 'hotel', 'Hyatt Ziva', '2027-01-10', '15:00', '', 'Cancun']];
let td = S.bnTravelDay_(rows, 'Cancun', { kind: 'departure' });
check('travel day: tagline by kind of day, the day in order, a flight tip', td.tagline === 'Off to Cancun today.' && /8:15 AM: UA 110 IAD→CUN \(Washington Dulles\); 3:00 PM: Hyatt Ziva \(Cancun\)/.test(td.narrative) && /flight status/.test(td.tip) && /Written without AI/.test(td.narrative));
check('travel day: day n of N; nothing scheduled → nothing', S.bnTravelDay_([rows[1]], 'Cancun', { kind: 'during', n: 3, total: 6 }).tagline === 'Cancun: day 3 of 6.' && S.bnTravelDay_([], 'x', {}) === null);
check('travel day wired: tips from the measured zone change, the panel when AI fails', /var bt = bnFlightTips_\(offsetHrs\)/.test(TD) && /return typeof bnTravelDay_ === 'function' \? bnTravelDay_\(sortedItems, tripLabel, dayCtx\) : null;/.test(TD));

// ---- weekend memo ----
let wm = S.bnWeekendMemo_({ weekendCapacity: { type: 'normal', note: 'Two free days, mild weather' }, events: [{ title: 'Soccer' }, { title: 'Dinner at Mom’s' }], weekendWishes: ['Try the new ramen place'], localEvents: [{ title: 'Holiday market' }, {}] });
check('weekend memo: the weekend, what’s planned, the wishes, marked without AI', /This weekend: Two free days, mild weather\./.test(wm.memo) && /Already planned: Soccer, Dinner at Mom’s\./.test(wm.memo) && /Try the new ramen place/.test(wm.memo) && /Written without AI/.test(wm.memo) && J(wm.activities) === '[]' && wm.localEvents.length === 1);
check('weekend memo: an empty weekend points at the wishes', /Nothing is booked yet/.test(S.bnWeekendMemo_({ weekendWishes: ['x'] }).memo));
check('the weekend memo is sent without AI instead of dropped (Dec 30: its open time and weather, no ideas)', /if \(!claudeResult\) \{[\s\S]{0,200}claudeResult = \{ windows: \[\], activities: \[\], tripQuestions: \[\] \};/.test(WP));

// ---- the other wiring and the bugs ----
check('nightly flags: AI down → the plain flags', /if \(responseCode !== 200 && typeof bnFlags_ === 'function' && \(responseCode === 0 \|\| responseCode === 408 \|\| responseCode === 429 \|\| responseCode >= 500\)\)/.test(CL) && /return bnFlags_\(rawEvents \|\| events, tasks\);/.test(CL));
check('bug fixed: last night’s flags are cleared before tonight’s call, so a failure can’t re-write them', /nightlyStash_\('NIGHTLY_FLAGS', \[\]\);\s*var flags = generateFlags\(/.test(NR));
check('weekly trend, monthly note, health note fall back to the templates', /if \(!narrative && typeof bnTrend_ === 'function'\) narrative = bnTrend_\(curr, prev, LABELS\);/.test(MEM) && /if \(!insight && typeof bnMonthly_ === 'function'\) insight = bnMonthly_\(bodyText\);/.test(MR) && /if \(!narrative && typeof bnWellness_ === 'function'\)/.test(WL));
check('bug fixed: Ask VERA says AI is off (and doesn’t retry) instead of "busy"', /if \(r\.aiOff\) return \{ code: 'ai_off'/.test(TI) && /r\.kind === 'http' && !r\.aiOff && TI_ASK_RETRY_CODES_/.test(TI) && /out\.aiOff = \/vera_ai_off\/\.test\(response\.getContentText\(\)\);/.test(EP));
vm.runInContext('var TI_ASK_RETRY_CODES_ = [429, 500, 502, 503, 504, 529];\n' + extractFn(TI, 'tiAskFailWords_'), S);
check('…the message itself', S.tiAskFailWords_({ kind: 'http', code: 503, aiOff: true }).code === 'ai_off' && S.tiAskFailWords_({ kind: 'http', code: 503 }).code === 'busy');
const files = ['PreTripBriefing.js', 'PostTripCapture.js', 'TripReadiness.js', 'WeekendPlanner.js', 'PackPlus.js', 'TripIdeas.js', 'BucketPlus.js', 'TripGifts.js', 'ImportantDates.js', 'TravelDayBriefing.js', 'AirportRide.js', 'GiftCards.js'];
const leftGeneral = files.map(fl => [fl, (read(fl).match(/callClaudeJson(?:Detailed)?_\([^;]*?\);/g) || []).filter(c => !/task:/.test(c)).length]).filter(x => x[1]);
check('every briefing, packing, ideas, gifts, web and email call names its task (none left as general)', leftGeneral.length === 0, J(leftGeneral));
check('AI page: flags and briefings say what they do without AI; phases show 5a/5b/5c', /f\.id==='flags'&&f\.ready\?'Rule checks, plus plain flags/.test(APP) && /'Pauses without AI\. No-AI version comes in phase '\+\(f\.pl\|\|f\.phase\)/.test(APP));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
