// Negative controls for test_memo_away.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_memo_away');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.replace(from, () => to); };
const W = 'WeekendPlanner.js';
const CONTROLS = [
  ['away any day of the weekend skips', b => ({ [W]: swap(b[W], "String(t.endDate) >= sunStr && String(t.endDate) >= satStr", "String(t.endDate) >= satStr") })],
  ['a trip that starts later skips', b => ({ [W]: swap(b[W], "if (!(String(t.startDate) <= todayStr && ", "if (!(true && ") })],
  ['other family\'s trips count', b => ({ [W]: swap(b[W], "if (!t || !t.startDate || !t.endDate || t.isExtendedFamily) continue;", "if (!t || !t.startDate || !t.endDate) continue;") })],
  ['Victoria\'s trips count', b => ({ [W]: swap(b[W], "    if (onTrip && !onTrip(t)) continue;\n", '') })],
  ['no travellers means not his', b => ({ [W]: swap(b[W], "  if (!who || !who.length) return true;", "  if (!who || !who.length) return false;") })],
  ['the memo still goes', b => ({ [W]: swap(b[W], "      veraLog_('runWeekendPlanner', 'Planning', 'Skipped', why, Date.now() - _wpStart);\n      return;", "      veraLog_('runWeekendPlanner', 'Planning', 'Skipped', why, Date.now() - _wpStart);") })],
  ['a test send skips too', b => ({ [W]: swap(b[W], "  if (!isTest) {\n    var wpTz0", "  if (true) {\n    var wpTz0") })],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_memo_away.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
