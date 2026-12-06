// Negative controls for test_victoriapto.js (#264: Victoria's vacation accrual):
// break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_victoriapto');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html', 'docs/guest.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const P = ['PTO.js'], W = ['WebApp.js'], UI = ['docs/app.js', 'docs/index.html'], T = 'test_victoriapto.js';
const CONTROLS = [
  ['the balance date’s own accrual counted twice', T, swapIn(P, "      if (iso > after) out.push(iso);", "      if (iso >= after) out.push(iso);")],
  ['a short month skips the 31st', T, swapIn(P, "      var dd = Math.min(days[i], last);", "      var dd = days[i]; if (dd > last) continue;")],
  ['vacation taken isn’t taken off', T, swapIn(P, "    if (ev.status === 'Used') { if (String(ev.startDate) > asOf) taken += h; }", "    if (ev.status === 'Used') { }")],
  ['vacation before the balance date taken off too', T, swapIn(P, "if (String(ev.startDate) > asOf) taken += h;", "taken += h;")],
  ['personal time counted as vacation', T, swapIn(P, "    if (!ev || ev.type !== 'Vacation') return;", "    if (!ev) return;")],
  ['a missing balance is guessed as 0', T, swapIn(P, "  if (bal === '' || isNaN(Number(bal)) || !/^\\d{4}-\\d{2}-\\d{2}$/.test(asOf)) { base.needsBalance = true; return base; }", "  if (bal === '') bal = '0';")],
  ['the year end ignores what’s planned', T, swapIn(P, "yearEndHours: r1(now + rest.length * per - planned)", "yearEndHours: r1(now + rest.length * per)")],
  ['8 h a day becomes 7.5', T, swapIn(P, "    var h = (Number(ev.weekdays) || 0) * 8;", "    var h = (Number(ev.weekdays) || 0) * 7.5;")],
  ['the default is 6 h', T, swapIn(P, "parseFloat(raw['accrual_hours'] || '6.6')", "parseFloat(raw['accrual_hours'] || '6')")],
  ['her stats leave it out', T, swapIn(W, "    victoriaStats.accrual = victoriaAccrual_(", "    var unusedAccrual = victoriaAccrual_(")],
  ['the PTO page doesn’t show it', T, swapIn(UI, "stats.accrual&&React.createElement(PtoAccrualCard,{a:stats.accrual}),", "")],
  ['Config lacks the balance date', T, swapIn(UI, "key:'victoria_pto_balance_date'", "key:'victoria_pto_balance_day'")],
];
let allBit = true;
const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
CONTROLS.forEach(([name, T, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const ui = /_ui\.js$/.test(T);   // this test reads docs/ as text: no browser needed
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
