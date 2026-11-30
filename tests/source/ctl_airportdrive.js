// Negative controls for test_airportdrive.js: break ONE rule of the travel card's leave-by / home-by rules.
// uncoloured tabs by their dashboard area" and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_airportdrive');
const APPF = 'docs/app.js', WEBF = 'WebApp.js', ADF = 'AirportDrive.js';
const FILES = [APPF, WEBF, ADF];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.split(from).join(to); };
const T = 'test_airportdrive.js';
const CONTROLS = [
  ['no traffic model (free-flow times)', ADF, "(mode === 'driving' ? '&traffic_model=best_guess' : '')", "''"],
  ['typical traffic ignored, plain duration used', ADF, "(el.duration_in_traffic && el.duration_in_traffic.value) || ", ""],
  ['past dates asked as-is', ADF, "while (utc < nowMs + 5 * 60000) utc += 7 * 86400000;", ""],
  ['no re-ask at the actual hour', ADF, "road = first == null ? null : look(target - first);", "road = first;"],
  ['no cache: every load calls Google', ADF, "if (hit && hit.minutes != null) return { minutes: hit.minutes, cached: true };", ""],
  ['key errors cached', ADF, "if (body.status !== 'OK') return { minutes: null, status: 'API_' + (body.status || 'UNKNOWN'), fatal: true };", "if (body.status !== 'OK') return { minutes: 1, status: 'OK' };"],
  ['Airport Ride choice ignored', ADF, "if (ch && AD_MODES_[ch.mode]) mode = ch.mode;", ""],
  ['park without the shuttle', ADF, "if (o.mode === 'park') { extra = o.shuttle; extraLabel = 'lot shuttle'; }", ""],
  ['abroad starts from home', ADF, "var other = dir === 'home' || atHome ? home : place;", "var other = home;"],
  ['card ignores the answer', APPF, "var oLive=drive&&drive.out&&drive.out.total>0?drive.out:null;", "var oLive=null;"],
  ['rush still added on top of typical traffic', APPF, "var oRush=(_dep==null||oLive)?0:", "var oRush=(_dep==null)?0:"],
  ['overnight landing asks the wrong day', APPF, "if(_ov&&/^", "if(false&&/^"],
].map(c => [c[0], b => ({ [c[1]]: swap(b[c[1]], c[2], c[3]) })]);

let allBit = true;
CONTROLS.forEach(function(c) {
  const name = c[0];
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch;
  try { patch = c[1](BASE); }
  catch (e) { console.log('\n=== CONTROL: ' + name); console.log('  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch), changed = [];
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
