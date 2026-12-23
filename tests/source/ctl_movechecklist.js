// Negative controls for test_movechecklist.js: revert ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_movechecklist');
const FILES = fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js'));
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.replace(from, () => to); };
const M = 'MoveChecklist.js', W = 'WebApp.js', N = 'NightlyRunner.js', F = 'FlagsTasks.js', A = 'docs/app.js';
['docs/index.html', 'docs/react.min.js', 'docs/react-dom.min.js'].forEach(f => { try { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); } catch (e) {} });
const CONTROLS = [
  ['the first look opens a checklist', b => ({ [M]: swap(b[M], "mvcDays_(main.since, today) <= MVC_RECENT_DAYS_)", "true)") })],
  ['an address change isn’t a move', b => ({ [M]: swap(b[M], "was.id !== main.id || mvcText_(was.address).toLowerCase() !== mvcText_(main.address).toLowerCase()", "was.id !== main.id") })],
  ['a future home opens it early', b => ({ [M]: swap(b[M], "  if (moved && (!main.since || main.since <= today)) {", "  if (moved) {") })],
  ['sold cars listed', b => ({ [M]: swap(b[M], " && !/^(sold|gone|inactive)$/i.test(mvcText_(v.Status))", "") })],
  ['no USPS line', b => ({ [M]: swap(b[M], ", { id: 'usps', label: 'USPS mail forwarding' }", "") })],
  ['the flag never clears', b => ({ [M]: swap(b[M], "  if (!left.length) return {};\n", "") })],
  ['never High', b => ({ [M]: swap(b[M], "urgency: age >= 21 ? 'High' : 'Medium'", "urgency: 'Medium'") })],
  ['a tick isn’t saved', b => ({ [M]: swap(b[M], "  if (on) o.done[line] = today; else delete o.done[line];", "") })],
  ['the toast says nothing useful', b => ({ [M]: swap(b[M], "' · ' + left + ' left'", "''") })],
  ['not run nightly', b => ({ [N]: swap(b[N], "    S('mvcNightly_', 3, function() { mvcNightly_(); }),", "") })],
  ['the route missing', b => ({ [W]: swap(b[W], "      case 'move_check':        return jsonOut_(webMoveCheck_(e.parameter));", "") })],
  ['no card info', b => ({ [W]: swap(b[W], "if (mi) f.moveCheck = mi;", "") })],
  ['no prefix line', b => ({ [F]: swap(b[F], "  { prefix: 'MOVE|',", "  { prefix: 'MOVEX|',") })],
  ['the card shows the long reason', b => { const f = s => swap(s, "!clash&&!appt&&!todo&&!mvc&&h(\"div\",{className:\"flag-reason\"}", "!clash&&!appt&&!todo&&h(\"div\",{className:\"flag-reason\"}"); return { [A]: f(b[A]), 'docs/index.html': f(b['docs/index.html']) }; }],
  ['a tick sends no line', b => { const f = s => swap(s, "{line:l.id,on:ev.target.checked?'true':''}", "{on:ev.target.checked?'true':''}"); return { [A]: f(b[A]), 'docs/index.html': f(b['docs/index.html']) }; }],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_movechecklist.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
