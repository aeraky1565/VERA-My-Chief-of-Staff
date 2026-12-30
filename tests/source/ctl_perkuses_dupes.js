// Negative controls for test_perkuses_dupes.js: put back ONE wrong behaviour at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_perkuses_dupes');
const BASE = { 'WebApp.js': fs.readFileSync(path.join(SRC_DIR, 'WebApp.js'), 'utf8') };
const swap = (from, to) => b => { if (b['WebApp.js'].indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return { 'WebApp.js': b['WebApp.js'].split(from).join(to) }; };
const CONTROLS = [
  ['the old text-only compare', swap("cardPeriodSame_(r[4], period, tz)", "String(r[4]).trim() === period")],
  ['dates read as month only', swap("return f('yyyy-MM') === period || f('yyyy-MM-dd') === period;", "return f('yyyy-MM') === period;")],
  ['the period goes in bare', swap("amount, \"'\" + period]);", "amount, period]);")],
  ['unticking deletes a bank credit', swap("at = i; if (keyAt === -1 || !String(r[keyAt] || '').trim()) tick = i;", "at = i; tick = i;")],
  ['a tick beside a bank credit adds a row', swap("    at = i; if (keyAt", "    if (keyAt === -1 || !String(r[keyAt] || '').trim()) at = i; if (keyAt")],
  ['a second tick logs again', swap("  if (at !== -1) return false;\n  var perks", "  var perks")],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_perkuses_dupes.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
