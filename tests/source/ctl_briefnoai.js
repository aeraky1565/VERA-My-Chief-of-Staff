// Negative controls for test_briefnoai.js: break ONE rule of flags and briefings without AI (#260 phase 5a, BriefNoAi.js) and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_briefnoai');
const N = 'BriefNoAi.js', CL = 'Claude.js', NR = 'NightlyRunner.js', MAIN = 'Co' + 'de.js', MEM = 'Memory.js', MR = 'MonthlyReview.js', WL = 'Wellness.js',
  TD = 'TravelDayBriefing.js', WP = 'WeekendPlanner.js', TI = 'TripIdeas.js', EP = 'EmailParser.js', PK = 'PackPlus.js', AR = 'AirportRide.js';
const FILES = [N, CL, NR, MAIN, MEM, MR, WL, TD, WP, TI, EP, PK, AR, 'docs/app.js'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.split(from).join(to); };
const T = 'test_briefnoai.js';
const CONTROLS = [
  ['long-overdue tasks not raised to High', N, "late != null && late > 7 ? 'High' : 'Medium'", "'Medium'"],
  ['invitations a month out flagged', N, "e.daysUntil == null || e.daysUntil > 7) return;", "e.daysUntil == null) return;"],
  ['flags not ordered by urgency', N, "return out.sort(function(a, b) { return rank[a.urgency] - rank[b.urgency]; }).slice(0, BN_MAX_FLAGS_);", "return out.slice(0, BN_MAX_FLAGS_);"],
  ['day not put in time order', N, "var ev = (todayEvents || []).slice().sort(function(a, b) { return String(a.start) < String(b.start) ? -1 : 1; });", "var ev = (todayEvents || []).slice();"],
  ['short hops between places not called out', N, "else if (moved && gap != null && gap < 30) note", "else if (false) note"],
  ['busy days still get a task', N, "if (capMode !== 'busy' && freeFrom", "if (freeFrom"],
  ['fewer overdue read as worse', N, "var BN_LOWER_BETTER_ = /flags|overdue|unpaid|open_tasks/;", "var BN_LOWER_BETTER_ = /^$/;"],
  ['east and west mixed up', N, "  if (offsetHrs < 0) return", "  if (offsetHrs > 0) return"],
  ['weekend memo invents activities', N, "return { memo: parts.join('\\n\\n'), activities: [], localEvents: locals, noAi: true };", "return { memo: parts.join('\\n\\n'), activities: [{ title: 'Something fun' }], localEvents: locals, noAi: true };"],
  ['nightly flags dropped when AI is down', CL, "return bnFlags_(rawEvents || events, tasks);", "return [];"],
  ['last night’s flags re-written', NR, "nightlyStash_('NIGHTLY_FLAGS', []);\n", ""],
  ['day plan says nothing without AI', MAIN, "return bnDayPlan_(todayEvents, freeWindows.length ?", "return null && bnDayPlan_(todayEvents, freeWindows.length ?"],
  ['weekly trend left blank', MEM, "if (!narrative && typeof bnTrend_ === 'function') narrative = bnTrend_(curr, prev, LABELS);", ""],
  ['monthly note left blank', MR, "if (!insight && typeof bnMonthly_ === 'function') insight = bnMonthly_(bodyText);", ""],
  ['health note left blank', WL, "if (!narrative && typeof bnWellness_ === 'function')", "if (false)"],
  ['travel-day panel lost', TD, "return typeof bnTravelDay_ === 'function' ? bnTravelDay_(sortedItems, tripLabel, dayCtx) : null;", "return null;"],
  ['weekend memo dropped', WP, "  if (!claudeResult) {\n    Logger.log('runWeekendPlanner_: no ideas came back from the AI;", "  if (false) {\n    Logger.log('runWeekendPlanner_: no ideas came back from the AI;"],
  ['Ask VERA says busy when AI is off', TI, "if (r.aiOff) return { code: 'ai_off'", "if (false) return { code: 'ai_off'"],
  ['AI-off not recognised', EP, "out.aiOff = /vera_ai_off/.test(response.getContentText());", "out.aiOff = false;"],
  ['packing back to general', PK, "task: 'outfits'", "task_: 'outfits'"],
  ['parking page read as general', AR, "task: 'parking_rate'", "task_: 'parking_rate'"],
].map(c => [c[0], b => ({ [c[1]]: swap(b[c[1]], c[2], c[3]) })]);
let allBit = true;
CONTROLS.forEach(function(c) {
  const name = c[0];
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch;
  try { patch = c[1](BASE); }
  catch (e) { console.log('\n=== CONTROL: ' + name); console.log('  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch), changed = [];
  fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { const dest = path.join(OUT, f); fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, fs.readFileSync(path.join(SRC_DIR, f))); });
  Object.keys(files).forEach(f => { if (files[f] !== BASE[f]) changed.push(f); const dest = path.join(OUT, f); fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, files[f]); });
  const r = cp.spawnSync('node', [T], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
  const out = (r.stdout || '') + (r.stderr || '');
  const fails = (out.match(/^  FAIL .*$/gm) || []).map(s => s.replace(/^  FAIL /, '').trim().split('  — ')[0]);
  const crashed = r.status !== 0 && fails.length === 0;
  console.log('\n=== CONTROL: ' + name + '  (' + T + ')');
  if (!changed.length) { console.log('  !! MUTATION DID NOT APPLY — vacuous'); allBit = false; return; }
  if (crashed) { console.log('  !! CRASHED with no clean assertion failure'); console.log(out.split('\n').slice(-6).join('\n')); allBit = false; return; }
  if (!fails.length) { console.log('  !! NOTHING BIT (patched: ' + changed.join(', ') + ')'); allBit = false; return; }
  console.log('  ' + fails.length + ' bit:'); fails.slice(0, 3).forEach(f => console.log('    - ' + f));
});
fs.rmSync(OUT, { recursive: true, force: true });
console.log('\n' + (allBit ? 'ALL CONTROLS BIT' : 'SOME CONTROLS DID NOT BITE'));
process.exit(allBit ? 0 : 1);
