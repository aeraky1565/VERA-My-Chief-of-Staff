// Negative controls for test_todoevents.js: revert ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_todoevents');
const FILES = fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js'));
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.replace(from, () => to); };
const T = 'TodoEvents.js', W = 'WebApp.js', N = 'NightlyRunner.js', F = 'FlagsTasks.js', A = 'docs/app.js';
const CONTROLS = [
  ['a to-do word anywhere in the title', b => ({ [T]: swap(b[T], "var TE_WORDS_RE_ = /^(buy|", "var TE_WORDS_RE_ = /(buy|") })],
  ['a word that only starts another word', b => ({ [T]: swap(b[T], "|fix)(?=$|[^a-z])/i;", "|fix)/i;") })],
  ['VERA’s own ✦ events caught', b => ({ [T]: swap(b[T], "  if (!t || /^✦/.test(t) || !TE_WORDS_RE_.test(t)) return null;", "  if (!t || !TE_WORDS_RE_.test(t.replace(/^✦\\s*(✅\\s*)?/, ''))) return null;") })],
  ['Victoria’s left as Ahmed’s', b => ({ [T]: swap(b[T], "  if (!TE_VIC_RE_.test(t)) return { task: t, who: 'Ahmed' };", "  return { task: t, who: 'Ahmed' };") })],
  ['timed events caught', b => ({ [T]: swap(b[T], " || !ev.isAllDayEvent()) return;", ") return;") })],
  ['birthdays and holidays read', b => ({ [T]: swap(b[T], "    if (/birthday|holiday/i.test(cal.getName())) return;\n", "") })],
  ['past events flagged', b => ({ [T]: swap(b[T], "try { evs = cal.getEvents(now, end); }", "try { evs = cal.getEvents(new Date(0), end); }") })],
  ['Not a to-do forgotten', b => ({ [T]: swap(b[T], "if (wanted[key] || skip.indexOf(id) !== -1 ||", "if (wanted[key] ||") })],
  ['the event removed by default', b => ({ [T]: swap(b[T], "var remove = p.remove === true || String(p.remove) === 'true'", "var remove = true") })],
  ['a series deleted', b => ({ [T]: swap(b[T], "  var canRemove = !!ev && !series;", "  var canRemove = !!ev;") })],
  ['Joint Chaos shown twice', b => ({ [T]: swap(b[T], "  var onCal = canRemove && (!!info.joint || info.who === 'Victoria');", "  var onCal = !!info.joint || info.who === 'Victoria';") })],
  ['the event deleted before the task is saved', b => ({ [T]: swap(b[T], "  catch (e) { return { ok: false, error: 'Couldn’t add the task: ' + e.message }; }", "  catch (e) { if (canRemove) ev.deleteEvent(); return { ok: false, error: 'Couldn’t add the task: ' + e.message }; }") })],
  ['the edited words ignored', b => ({ [T]: swap(b[T], "  var task = teText_(p.task) || info.task;", "  var task = info.task;") })],
  ['the flag left open', b => ({ [T]: swap(b[T], "  teResolveFlag_(key);\n  var where", "  var where") })],
  ['not run nightly', b => ({ [N]: swap(b[N], "    S('teScan_', 3, function() { teScan_(); }),", "") })],
  ['the route missing', b => ({ [W]: swap(b[W], "      case 'todo_event_skip':   return jsonOut_(webTodoEventSkip_(e.parameter));", "") })],
  ['no card info', b => ({ [W]: swap(b[W], "if (ti) f.todoEvent = ti;", "") })],
  ['no prefix line', b => ({ [F]: swap(b[F], "  { prefix: 'TODOEV|',", "  { prefix: 'TODOEVX|',") })],
  ['the card ignores Remove', b => ({ [A]: swap(b[A], "remove:tdRemove?'true':''", "remove:''") })],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_todoevents.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
