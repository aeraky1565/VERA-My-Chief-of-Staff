// Negative controls for test_clashes.js (#269 step 1): undo ONE rule of the clash check and
// confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_cl');
const FILES = ['Clashes.js', 'MorningEmail.js', 'WebApp.js', 'NightlyRunner.js', 'FlagsTasks.js', 'docs/app.js'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => {
  if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70));
  return src.split(from).join(to);
};
const T = 'test_clashes.js', C = 'Clashes.js';
const CONTROLS = [
  ["a date before the trip counts", C, "if (!t || !t.start || !t.end || d < t.start || d > t.end) return;", "if (!t || !t.start || !t.end || d > t.end) return;"],
  ["no 30-day limit", C, "if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(d) || d < todayIso || d > horizon) return;", "if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(d) || d < todayIso) return;"],
  ["fix by the day you leave, not the day before", C, "var fixBy = clAddDays_(t.start, -1) < todayIso ? todayIso : clAddDays_(t.start, -1);", "var fixBy = t.start;"],
  ["a fix-by in the past", C, "clAddDays_(t.start, -1) < todayIso ? todayIso :", "false ? todayIso :"],
  ["never High", C, "urgency: left < 3 ? 'High' : 'Medium',", "urgency: 'Medium',"],
  ["no You line", C, "reason: '🙋 You: ' + w.you +", "reason: '' +"],
  ["autopay bills count", C, "|| /autopay/i.test(String(r[13] || ''))) return;", ") return;"],
  ["paid bills count", C, "|| String(r[6] || '').trim() === month ||", "||"],
  ["income counts as a bill", C, "if (!name || /income/i.test(String(r[8] || '')) ||", "if (!name ||"],
  ["no extra mail days in December", C, "(d.slice(5, 7) === '12' ? (days && days.december || 2) : 0)", "0"],
  ["Victoria-only trips count", C, ".filter(function(t) { return !/^victoria$/i.test(t.who); })", ""],
  ["a dry run writes flags", C, "  if (opts && opts.dryRun) return {", "  if (false) return {"],
  ["the card's parts aren't kept", C, "    try { veraNoteSet_('CLASH|' + c.key, JSON.stringify({ a: c.a, b: c.b, you: c.you, task: c.task })); } catch (e) {}", ""],
  ["the check isn't nightly", "NightlyRunner.js", "    S('checkClashes_', 3, function() { checkClashes_(); }),", ""],
  ["the Flags list loses both sides", "WebApp.js", "if (ci) f.clash = ci;", ";"],
  ["clashes go to Needs you", "MorningEmail.js", "    if (ME_CLASH_KEY_.test(key)) {", "    if (false) {"],
  ["the Task isn't the suggested one", "docs/app.js", "{task:clash.task.title,dueDate:clash.task.due}", "{}"],
  ["no Clashes group", "docs/app.js", "  {id:'clashes',label:'Clashes',icon:'⚡',re:/^clashes$/i},", ""],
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
