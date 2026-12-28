// Negative controls for test_pto_partdays.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_pto_partdays');
const BASE = { 'PTO.js': fs.readFileSync(path.join(SRC_DIR, 'PTO.js'), 'utf8'), 'docs/app.js': fs.readFileSync(path.join(SRC_DIR, 'docs/app.js'), 'utf8') };
const swap = (from, to, f) => b => { f = f || 'PTO.js'; if (b[f].indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return { [f]: b[f].split(from).join(to) }; };
const CONTROLS = [
  ['timed vacation is ignored again', swap("      if (tLow2.indexOf('vacation') !== -1) {\n        // Part of a vacation day", "      if (false) {\n        // Part of a vacation day")],
  ['part days are not capped at a day', swap("return ptoDays_(Math.min(d, cap));", "return ptoDays_(d);")],
  ['part days round to whole days', swap("function ptoDays_(n) { return Math.round((Number(n) || 0) * 100) / 100; }", "function ptoDays_(n) { return Math.round(Number(n) || 0); }")],
  ['the days left are not rounded', swap("var remVacDays   = ptoDays_(totalVacDays - usedVacDays  - plannedVacDays);", "var remVacDays   = totalVacDays - usedVacDays  - plannedVacDays;")],
  ['Victoria rounds to tenths', swap("daysNow: ptoDays_(now / 8)", "daysNow: r1(now / 8)")],
  ['the pace card shows 4.0d', swap("ptoD_((bd?.actualUsedToDate||0),1)+'d'", "(bd?.actualUsedToDate||0).toFixed(1)+'d'", 'docs/app.js')],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_pto_partdays.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
