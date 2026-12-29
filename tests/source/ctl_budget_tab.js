// Negative controls for test_budget_tab.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_budget_tab');
const BASE = { 'WebApp.js': fs.readFileSync(path.join(SRC_DIR, 'WebApp.js'), 'utf8'), 'Groceries.js': fs.readFileSync(path.join(SRC_DIR, 'Groceries.js'), 'utf8') };
const swap = (from, to) => b => { if (b['WebApp.js'].indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return { 'WebApp.js': b['WebApp.js'].split(from).join(to) }; };
const CONTROLS = [
  ['value is the Total, not Suggested', swap("value: sugg != null ? sugg : total,", "value: total,")],
  ['no fallback to the Total', swap("value: sugg != null ? sugg : total,", "value: sugg,")],
  ['the totals row reads as a category', swap("    if (/^a month$/i.test(label)) break;    // the totals row\n", "")],
  ['rows below the table read too', swap("    if (!label) break;                      // the table ends at its first blank row", "    if (!label) continue;")],
  ['the old layout stops reading', swap("  if (head === -1) {\n    data.forEach(function(row) {", "  if (head === -1) {\n    [].forEach(function(row) {")],
  ['the route reads 4 columns only', swap("var numCols = Math.max(1, Math.min(sheet.getLastColumn(), 12));", "var numCols = Math.max(1, Math.min(sheet.getLastColumn(), 4));")],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_budget_tab.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
