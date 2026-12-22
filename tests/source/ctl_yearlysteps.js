// Negative controls for test_yearlysteps.js: revert ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_yearlysteps');
const FILES = fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js'));
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.replace(from, () => to); };
const Y = 'YearlySteps.js', W = 'WebApp.js', N = 'NightlyRunner.js', A = 'docs/app.js';
const CONTROLS = [
  ['January counted as a new season', b => ({ [Y]: swap(b[Y], "return today.slice(5, 7) === '12' ? y : y - 1; }", "return y; }") })],
  ['a step dropped from the list', b => ({ [Y]: swap(b[Y], "  { id: 'tax', list: 'end',", "  { id: 'tax', list: 'new',") })],
  ['jobs counted as left before Jan 1', b => ({ [Y]: swap(b[Y], "if (state === 'needs' || (state === 'later' && s.kind !== 'auto')) left[s.list]++;", "if (state !== 'done' && state !== 'skipped') left[s.list]++;") })],
  ['VERA’s jobs can be unticked', b => ({ [Y]: swap(b[Y], "var locked = state === 'done' && (by === 'auto' || (isSeen && (s.kind === 'seen' || s.kind === 'auto')));", "var locked = state === 'done' && (isSeen && (s.kind === 'seen' || s.kind === 'auto'));") })],
  ['a seen step can be unticked', b => ({ [Y]: swap(b[Y], "var locked = state === 'done' && (by === 'auto' || (isSeen && (s.kind === 'seen' || s.kind === 'auto')));", "var locked = state === 'done' && by === 'auto';") })],
  ['“doesn’t see it yet” never shown', b => ({ [Y]: swap(b[Y], "notSeen: s.kind === 'seen' && state === 'done' && by === 'you' && seen[s.id] === false,", "notSeen: false,") })],
  ['the New year flag stays past Jan 15', b => ({ [Y]: swap(b[Y], "today <= (S + 1) + '-01-15';\n  var names", "today <= (S + 1) + '-01-31';\n  var names") })],
  ['open flags archived', b => ({ [Y]: swap(b[Y], "var done = /^yes$/i.test(ystText_(r[8])) || /^yes$/i.test(ystText_(r[6]));", "var done = true;") })],
  ['snoozed flags archived', b => ({ [Y]: swap(b[Y], "if (done && !snoozed && d && d < cut1)", "if (done && d && d < cut1)") })],
  ['the archive kept forever', b => ({ [Y]: swap(b[Y], "return !d || d >= plan.cut3; });", "return true; });") })],
  ['the Memory Log not trimmed', b => ({ [Y]: swap(b[Y], "return !t || t >= plan.cut1; });", "return true; });") })],
  ['the dry run writes', b => ({ [Y]: swap(b[Y], "  if (dry) return { ok: true, message: 'Dry run: would copy", "  if (false) return { ok: true, message: 'Dry run: would copy") })],
  ['the split copied twice', b => ({ [Y]: swap(b[Y], "  if (ss.getSheetByName(name)) return { ok: true, message:", "  if (false) return { ok: true, message:") })],
  ['jobs run every night', b => ({ [Y]: swap(b[Y], "        if (rec[id] && (rec[id].state === 'done' || rec[id].state === 'skipped')) return;", "") })],
  ['jobs run in December', b => ({ [Y]: swap(b[Y], "    if (today >= (S + 1) + '-01-01') {\n      ['ptoclose',", "    if (true) {\n      ['ptoclose',") })],
  ['PTO recorded before it closed', b => ({ [Y]: swap(b[Y], "        if (id === 'ptoclose' && !seen.ptoclose) return;", "") })],
  ['run before Jan 1 allowed', b => ({ [Y]: swap(b[Y], "  if (!dry && today < (S + 1) + '-01-01') return { ok: false,", "  if (false) return { ok: false,") })],
  ['the copy seen without the 2026 tab', b => ({ [Y]: swap(b[Y], "return !!s.sheet.getParent().getSheetByName('Household Split ' + S) && ", "return ") })],
  ['the copy seen without 2027 in the title', b => ({ [Y]: swap(b[Y], " && new RegExp('(^|\\\\D)' + N + '(\\\\D|$)').test(head);", ";") })],
  ['seen jobs not locked', b => ({ [Y]: swap(b[Y], "(s.kind === 'seen' || s.kind === 'auto')", "s.kind === 'seen'") })],
  ['the copy run again on Jan 1', b => ({ [Y]: swap(b[Y], "        if (id === 'split' && seen.split) return;", "") })],
  ['the page shows last night only', b => ({ [Y]: swap(b[Y], "  try { all['seen_' + S] = ystSense_(S, today); ystSave_(all); }", "  try { }") })],
  ['locked shown as a grey box', b => ({ [A]: swap(b[A], "r.locked?h('span',{className:'yst-locked'", "false?h('span',{className:'yst-locked'") })],
  ['the figures check not seen', b => ({ [Y]: swap(b[Y], "  if ('split' in out) out.splitcheck = out.split;", "") })],
  ['not nightly', b => ({ [N]: swap(b[N], "    S('ystNightly_', 3, function() { ystNightly_(); }),", "") })],
  ['no route', b => ({ [W]: swap(b[W], "      case 'yearly_step_set':   return jsonOut_(webYearlyStepSet_(e.parameter));", "") })],
  ['Run again… doesn’t ask', b => ({ [A]: swap(b[A], "if(!done||window.confirm('Run “'+r.title+'” again? It already ran this year.'))p.onRun(r.id,false);", "p.onRun(r.id,false);") })],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_yearlysteps.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
  const out = (r.stdout || '') + (r.stderr || '');
  const fails = (out.match(/^  FAIL .*$/gm) || []).length;
  console.log('\n=== CONTROL: ' + name);
  if (r.status !== 0 && !fails) { console.log('  !! CRASHED'); console.log(out.split('\n').slice(-6).join('\n')); allBit = false; return; }
  if (!fails) { console.log('  !! NOTHING BIT'); allBit = false; return; }
  console.log('  ' + fails + ' bit');
});
fs.rmSync(OUT, { recursive: true, force: true });
console.log('\n' + (allBit ? 'ALL CONTROLS BIT' : 'SOME CONTROLS DID NOT BITE'));
process.exit(allBit ? 0 : 1);
