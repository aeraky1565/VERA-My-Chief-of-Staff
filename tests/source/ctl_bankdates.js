// Negative controls for test_bankdates.js: put back ONE old date read at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_bankdates_out');
const FILES = ['CardWorth.js', 'Tax.js', 'BillSchedule.js', 'WebApp.js'];
const BASE = {}; FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (f, from, to) => b => { if (b[f].indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return { [f]: b[f].replace(from, () => to) }; };
const CONTROLS = [
  ['tax lines read in the script’s zone', swap('Tax.js', "var d = r[0] instanceof Date ? cwDay_(r[0]) :", "var d = r[0] instanceof Date ? Utilities.formatDate(r[0], tz, 'yyyy-MM-dd') :")],
  ['the Bill Schedule reads in the script’s zone', swap('BillSchedule.js', "ym = d && typeof d.getFullYear === 'function' ? cwDay_(d).slice(0, 7) :", "ym = d && typeof d.getFullYear === 'function' ? Utilities.formatDate(d, tz, 'yyyy-MM') :")],
  ['the match map reads in the script’s zone', swap('WebApp.js', "dateStr = cwDay_(dateVal).slice(0, 7);", "dateStr = Utilities.formatDate(dateVal, tz, 'yyyy-MM');")],
  ['the helper rounds down', swap('CardWorth.js', "Math.round(d.getTime() / 864e5) * 864e5", "Math.floor((d.getTime() - 5 * 3600e3) / 864e5) * 864e5")],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_bankdates.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
  const out = (r.stdout || '') + (r.stderr || ''), fails = (out.match(/^  FAIL .*$/gm) || []).length;
  console.log('\n=== CONTROL: ' + name);
  if (r.status !== 0 && !fails) { console.log('  !! CRASHED'); console.log(out.split('\n').slice(-6).join('\n')); allBit = false; return; }
  if (!fails) { console.log('  !! NOTHING BIT'); allBit = false; return; }
  console.log('  ' + fails + ' bit');
});
fs.rmSync(OUT, { recursive: true, force: true });
console.log('\n' + (allBit ? 'ALL CONTROLS BIT' : 'SOME CONTROLS DID NOT BITE'));
process.exit(allBit ? 0 : 1);
