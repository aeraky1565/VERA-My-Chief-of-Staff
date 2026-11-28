// Negative controls for test_learning_c.js: undo ONE rule of the store per item, recurring tasks and the meal plan
// and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_rlc');
const FILES = ['Learning.js', 'Settings.js', 'WebApp.js', 'Pantry.js', 'Notes.js', 'Chat.js', 'MealPlan.js', 'SignalLearning.js', 'docs/app.js', 'docs/dashboard-lite.html'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => {
  if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70));
  return src.split(from).join(to);
};
const T = 'test_learning_c.js';
const CONTROLS = [
  ["recent purchases count once", "Learning.js", "    var w = age <= RL_STORE_RECENT_DAYS_ ? 2 : 1;", "    var w = 1;"],
  ["old purchases count", "Learning.js", "    if (age < 0 || age > RL_STORE_WINDOW_DAYS_) return;", "    if (age < 0) return;"],
  ["one purchase is enough", "Learning.js", "RL_STORE_MIN_ = 3,", "RL_STORE_MIN_ = 1,"],
  ["a split store is learned", "Learning.js", "if (top >= RL_STORE_MIN_ && top / total >= RL_STORE_SHARE_)", "if (top >= RL_STORE_MIN_)"],
  ["ticked items get hints", "Learning.js", "      if (it.done) return;\n", ""],
  ["Move doesn't take it off", "Learning.js", "  deleteShoppingItem_(src.tabId, it.index);\n", ""],
  ["Used it ignores the learned store", "Pantry.js", "  if (typeof rlStoreFor_ === 'function') { var learned = rlStoreFor_(normalizedName); if (learned) return learned; }\n", ""],
  ["Jot ignores it", "Notes.js", "    var s = (typeof rlUsualList_ === 'function' ? rlUsualList_(stores, r.text) : null)", "    var s = null"],
  ["no hints on Shopping", "WebApp.js", "rlShoppingHints_(stores, rlStoreMap_(rlStoreRows_(), ftToday_()));", "0;"],
  ["a weekday task on time counts", "Learning.js", "if (last.length < 3 || !last.every(function(x) { return x.due && x.done > x.due; })) return null;", "if (last.length < 3) return null;"],
  ["one weekday in 3 is a pattern", "Learning.js", "return count[d] >= 2; })[0];", "return count[d] >= 1; })[0];"],
  ["gaps don't need to agree", "Learning.js", "var longer = gaps.every(function(g) { return g >= per + slack; }), shorter = gaps.every(function(g) { return g <= per - slack; });", "var longer = gaps.some(function(g) { return g >= per + slack; }), shorter = false;"],
  ["a changed repeat keeps counting", "Learning.js", "if (e.cadence !== String(cadence || '')) { e = { done: [] }; e.cadence = String(cadence || ''); }", "e.cadence = String(cadence || '');"],
  ["Change it keeps the due day", "Learning.js", "if (s.kind === 'weekday') { var add = (s.weekday - rlDow_(today) + 7) % 7; params.dueDate = rlAddDays_(today, add === 0 ? 7 : add); }", ""],
  ["Not now for tasks does nothing", "Learning.js", "  if (!e || !e.cadence || (e.later && e.later > today)) return null;", "  if (!e || !e.cadence) return null;"],
  ["completions aren't noted", "WebApp.js", "  if (typeof rlNoteTaskDone_ === 'function') rlNoteTaskDone_(", "  if (false) rlNoteTaskDone_("],
  ["once replaced is dropped", "Learning.js", "var RL_MEAL_DROP_ = 2,", "var RL_MEAL_DROP_ = 1,"],
  ["cooked meals count as replaced", "Learning.js", "  if (String(status || 'Planned') !== 'Planned') return out;\n", ""],
  ["your own dinners count", "Learning.js", "  if (!s || rlMealKey_(s) !== rlMealKey_(oldName) || rlMealKey_(oldName) === rlMealKey_(newName)) return out;", "  if (rlMealKey_(oldName) === rlMealKey_(newName)) return out;"],
  ["moves count as replaced", "Learning.js", "  if (RL_MEAL_MOVING_) return;\n", ""],
  ["recent favourites come back", "Learning.js", "if (!k || r.rating !== 'again' || r.weekStart > cutoff || recent[k] || seen[k] || dropped.indexOf(k) !== -1) return;", "if (!k || r.rating !== 'again' || seen[k]) return;"],
  ["use soon isn't first", "Learning.js", "    .sort(function(a, b) { return (b.useSoon ? 1 : 0) - (a.useSoon ? 1 : 0); }).slice(0, 8);", "    .slice(0, 8);"],
  ["any night out is a pattern", "Learning.js", "    if (out / planned.length < RL_MEAL_DAY_SHARE_) return;\n", ""],
  ["the prompt doesn't learn", "MealPlan.js", "var l = typeof rlMealPromptFor_ === 'function' ? rlMealPromptFor_(weekStart) : '';", "var l = '';"],
  ["replacements aren't noticed", "MealPlan.js", "if (mealName !== undefined && existing.mealName && typeof rlNoteMealReplace_ === 'function') rlNoteMealReplace_(", "if (false) rlNoteMealReplace_("],
].map(c => [c[0], b => ({ [c[1]]: swap(b[c[1]], c[2], c[3]) }), T]);

let allBit = true;
CONTROLS.forEach(function(c) {
  const name = c[0], test = c[2];
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch;
  try { patch = c[1](BASE); }
  catch (e) { console.log('\n=== CONTROL: ' + name); console.log('  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  const changed = [];
  Object.keys(files).forEach(f => {
    if (files[f] !== BASE[f]) changed.push(f);
    const dest = path.join(OUT, f);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, files[f]);
  });
  const env = Object.assign({}, process.env, { VERA_ROOT: OUT });
  const r = cp.spawnSync('node', [test], { cwd: __dirname, encoding: 'utf8', env });
  const out = (r.stdout || '') + (r.stderr || '');
  const fails = (out.match(/^  FAIL .*$/gm) || []).map(s => s.replace(/^  FAIL /, '').trim().split('  — ')[0]);
  const crashed = r.status !== 0 && fails.length === 0;
  console.log('\n=== CONTROL: ' + name + '  (' + test + ')');
  if (!changed.length) { console.log('  !! MUTATION DID NOT APPLY — vacuous'); allBit = false; return; }
  if (crashed)         { console.log('  !! CRASHED with no clean assertion failure'); console.log(out.split('\n').slice(-6).join('\n')); allBit = false; return; }
  if (!fails.length)   { console.log('  !! NOTHING BIT (patched: ' + changed.join(', ') + ')'); allBit = false; return; }
  console.log('  ' + fails.length + ' bit:');
  fails.slice(0, 3).forEach(f => console.log('    - ' + f));
  if (fails.length > 3) console.log('    … and ' + (fails.length - 3) + ' more');
});

fs.rmSync(OUT, { recursive: true, force: true });
console.log('\n' + (allBit ? 'ALL CONTROLS BIT' : 'SOME CONTROLS DID NOT BITE'));
process.exit(allBit ? 0 : 1);
