// Negative controls for test_trip_skipwords.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_trip_skipwords');
const BASE = { 'PTO.js': fs.readFileSync(path.join(SRC_DIR, 'PTO.js'), 'utf8') };
const swap = (from, to) => b => { if (b['PTO.js'].indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return { 'PTO.js': b['PTO.js'].split(from).join(to) }; };
const CONTROLS = [
  ['a skip word beats a trip word again', swap("  if (hasTrip) return '';\n", '')],
  ['skip words match inside other words', swap("return new RegExp('(^|[^a-z0-9])' + w.replace(", "return t.indexOf(w) !== -1 || new RegExp('(^|[^a-z0-9])' + w.replace(")],
  ['skip words stop working', swap("  if ((ignore || []).some(word)) return 'ignored';\n", '')],
  ['titles without a trip word slip in', swap("  return req.length ? 'nokeyword' : '';", "  return '';")],
  ['the scan keeps its old check', swap("    if (skipWhy === 'ignored') continue;\n", "    if (skipWhy) continue;\n")],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_trip_skipwords.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
