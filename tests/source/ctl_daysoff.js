// Negative controls for test_daysoff.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_daysoff_out');
const NAMES = ['DaysOff.js', 'PTOStrategy.js', 'WebApp.js'];
const BASE = {}; NAMES.forEach(n => { BASE[n] = fs.readFileSync(path.join(SRC_DIR, n), 'utf8'); });
const swap = (file, from, to) => b => { if (b[file].indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); const o = {}; o[file] = b[file].split(from).join(to); return o; };
const D = 'DaysOff.js';
const CONTROLS = [
  ['no joining across the weekend', swap(D, "if (!free(gap)) { ok = false; break; }", "ok = false; break;")],
  ['no widening over the weekend and holidays', swap(D, "    while (free(ptsAdd_(a, -1))) a = ptsAdd_(a, -1);\n    while (free(ptsAdd_(b, 1))) b = ptsAdd_(b, 1);\n", "")],
  ['planned days never counted', swap(D, "if (!day[d] && !doWeekend_(d) && !holidays[d]) day[d] = 'p';", "")],
  ['planned shows as booked', swap(D, "status: s.planned ? 'planned' : 'booked'", "status: 'booked'")],
  ['no “Both of you”', swap(D, "if (!used[j] && o.i !== it.i && o.s.start <= it.s.end && o.s.end >= it.s.start)", "if (false)")],
  ['the other one always “working”', swap(D, "row.note = need.length ? op.name + ' is working' : '✓ ' + op.name + ' is off then too';", "row.note = op.name + ' is working';")],
  ['no hint', swap(D, "if (need.length >= 1 && need.length <= 5) {", "if (false) {")],
  ['hint without the holiday', swap(D, "(theirHol.length ? '; ' + op.holidays[theirHol[0]] + ' is already off' : '')", "''")],
  ['hint for any length', swap(D, "need.length <= 5", "need.length <= 50")],
  ['outside the 6 months kept', swap(D, ".filter(function(s) { return s.end >= from && s.start <= to; })", "")],
  ['skipped picks included', swap(D, "if (s.status === 'accepted' && (s.who", "if ((s.who")],
  ['a broken calendar breaks the list', swap(D, "catch (e) { Logger.log('days_off: ' + p.name + '’s work calendar couldn’t be read for ' + y); }", "catch (e) { throw e; }")],
  ['route not wired', swap('WebApp.js', "      case 'pto_days_off':          return jsonOut_(webPtoDaysOff_());", "")],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_daysoff.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
