// Negative controls for test_pantry265.js and test_pantry265_ui.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_pantry265');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const FULL = ['docs/app.js', 'docs/index.html'];
const S = ['Pantry.js'];
const UI = ['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'];
const CONTROLS = [
  ['each item reads the sheet again', 'test_pantry265.js', swapIn(S, "function pantryData_() {\n  if (_paData_) return _paData_;", "function pantryData_() {")],
  ['no page cache', 'test_pantry265.js', swapIn(S, "    try { var hit = cache.get(PANTRY_CACHE_KEY_); if (hit)", "    try { var hit = null; if (hit)")],
  ['lists always read', 'test_pantry265.js', swapIn(S, "if (String(p.lists) !== '0') {", "if (true) {")],
  ['a passed guess shows as out', 'test_pantry265.js', swapIn(S, "var state = it.out ? 'out' : it.stale ? 'stale' : d == null ? 'stocked' : d < 0 ? 'unsure'", "var state = it.out ? 'out' : it.stale ? 'stale' : d == null ? 'stocked' : d < 0 ? 'out'")],
  ['flour keeps a month', 'test_pantry265.js', swapIn(S, "  [/\\b(flour|sugar|baking (soda|powder)|cornstarch|yeast)\\b/i, 90],\n", "")],
  ['keep-long guess loses to the aisle', 'test_pantry265.js', swapIn(S, "return pantryKeepsLong_(norm) || PANTRY_DEFAULTS[norm] ||", "return PANTRY_AISLE_DAYS_[pantryAisle_(norm)] || pantryKeepsLong_(norm) || PANTRY_DEFAULTS[norm] ||")],
  ['Still have some teaches nothing', 'test_pantry265.js', swapIn(S, "  var floor = Number(u.atLeast) || 0;", "  var floor = 0;")],
  ['sizes never scale', 'test_pantry265.js', swapIn(S, "var scale = usual && now && usual.unit === now.unit && usual.qty > 0 ? now.qty / usual.qty : 1;", "var scale = 1;")],
  ['lb read as kg', 'test_pantry265.js', swapIn(S, "lb: ['g', 453.6], lbs:", "lb: ['g', 1000], lbs:")],
  ['an old this-time still counts', 'test_pantry265.js', swapIn(S, "(!lastD || String(s.thisTime.date || '') >= lastD)", "true")],
  ['the set size is ignored', 'test_pantry265.js', swapIn(S, "  if (sized) rate = { avgDays: sized, confidence: 'set', dataPoints: rate.dataPoints };", "")],
  ['a size change keeps the old page', 'test_pantry265.js', swapIn(S, "  if (!veraStoreSet_('PANTRY_SIZES', JSON.stringify(sizes))) throw new Error('That didn’t save.');\n  pantryForget_();", "  if (!veraStoreSet_('PANTRY_SIZES', JSON.stringify(sizes))) throw new Error('That didn’t save.');")],
  ['the two dashboards differ', 'test_pantry265_ui.js', swapIn(['docs/dashboard-lite.html'], "var PA_LASTS_=[['1 week',7],", "var PA_LASTS_=[['One week',7],")],
  ['chips send no size', 'test_pantry265_ui.js', swapIn(UI, "onClick:function(){saveSize(i,{lasts:x[1]||'',size:f.size});}", "onClick:function(){saveSize(i,{lasts:x[1]||''});}")],
  ['Not sure hidden', 'test_pantry265_ui.js', swapIn(UI, "!filter&&g.unsure.length>0&&h('div',{className:'pa-unsure'", "false&&h('div',{className:'pa-unsure'")],
];
let allBit = true;
const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
CONTROLS.forEach(([name, T, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const ui = Object.keys(patch).some(f => f.startsWith('docs/'));
  if (ui && !HAS_BROWSER) { console.log('\n=== CONTROL: ' + name + '  (skipped: no browser here)'); return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  fs.readdirSync(path.join(SRC_DIR, 'docs')).forEach(f => { const s = path.join(SRC_DIR, 'docs', f), d = path.join(OUT, 'docs', f); if (!fs.existsSync(d) && fs.statSync(s).isFile()) fs.copyFileSync(s, d); });
  const r = cp.spawnSync('node', [T], { cwd: __dirname, encoding: 'utf8', timeout: 600000, env: Object.assign({}, process.env, { VERA_ROOT: OUT, VERA_CTL_FAST: '1' }) });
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
