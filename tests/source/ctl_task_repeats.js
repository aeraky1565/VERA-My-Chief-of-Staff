// Negative controls for test_task_repeats.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_task_repeats');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const S = ['Neighborhood.js'], FULL = ['docs/app.js', 'docs/index.html'], ALL = FULL.concat(['docs/dashboard-lite.html']);
const CONTROLS = [
  ["day lists aren’t read", swapIn(["WebApp.js", "docs/app.js", "docs/index.html"], "  if (parts.length && (/^every /.test(s) || parts.length > 1)) {", "  if (false) {")],
  ["weekdays isn’t read", swapIn(["WebApp.js", "docs/app.js", "docs/index.html"], "  if (/^(every )?weekdays?$|^every weekday$|^mon(day)?(-| to | through )fri(day)?$/.test(s)) return { days: [1, 2, 3, 4, 5] };", "")],
  ["the 31st isn’t kept to the month’s end", swapIn(["WebApp.js", "docs/app.js", "docs/index.html"], "cands = c.monthDays.map(function(n) { return new Date(yy, mm, Math.min(n, last(yy, mm))); });", "cands = c.monthDays.map(function(n) { return new Date(yy, mm, n); });")],
  ["the last weekday is the first", swapIn(["WebApp.js", "docs/app.js", "docs/index.html"], "      else { var end = new Date(yy, mm, last(yy, mm)); end.setDate(end.getDate() - (((end.getDay() - c.weekday) + 7) % 7)); cands = [end]; }", "      else { var f1 = new Date(yy, mm, 1); f1.setDate(1 + (((c.weekday - f1.getDay()) + 7) % 7)); cands = [f1]; }")],
  ["a day list can land on the same day", swapIn(["WebApp.js", "docs/app.js", "docs/index.html"], "for (var i = 1; i <= 7; i++) { var t = new Date(x);", "for (var i = 0; i <= 7; i++) { var t = new Date(x);")],
  ["the server ignores the rules", swapIn(["WebApp.js"], "  if (c && (c.days || c.monthDays || c.nth != null)) return cadRuleNext_(base, c);   // chosen days (#312)\n", "")],
  ["the dashboard’s copy drifts", swapIn(["docs/app.js", "docs/index.html"], "return c.days.join(',') === '1,2,3,4,5' ? 'Weekdays' : 'Every ' + c.days.map(cap).join(', ');", "return c.days.join(',') === '1,2,3,4,5' ? 'Weekdays' : 'Every ' + c.days.map(cap).join(' & ');")],
  ["the form has no On days", swapIn(["docs/app.js", "docs/index.html"], "React.createElement(\"option\",{value:\"days\"},\"On days…\"),", "")],
  ["the form saves One-time when no days are picked", swapIn(["docs/app.js", "docs/index.html"], "function save(){if(!taskText.trim()||(custom&&!effectiveRecurring))return;", "function save(){if(!taskText.trim())return;")],
  ["Chat doesn’t know the forms", swapIn(["Chat.js"], "For chosen days use \"Every Tue, Thu\" or \"Weekdays\";", "")],
];
const T = 'test_task_repeats.js';
let allBit = true;
const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
CONTROLS.forEach(([name, mut]) => {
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
