// Negative controls for the budget alerts banner and Summary line: put back ONE wrong behaviour at a
// time and confirm test_budget_alerts_ui.js catches it. Skipped where there is no browser.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_budget_alerts_ui');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.split(from).join(to); };
const full = (from, to) => b => ({ 'docs/app.js': swap(b['docs/app.js'], from, to), 'docs/index.html': swap(b['docs/index.html'], from, to) });
const lite = (from, to) => b => ({ 'docs/dashboard-lite.html': swap(b['docs/dashboard-lite.html'], from, to) });
const all = (from, to) => b => Object.assign(full(from, to)(b), lite(from, to)(b));
const TEST = 'test_budget_alerts_ui.js';
const CONTROLS = [
  ['the banner is not on the Budget page', all("h(BudgetAlertsBanner,{apiUrl:props.apiUrl,apiToken:props.apiToken}),wiBar,", "wiBar,")],
  ['the Summary line is missing', all("tiles,h(BudgetAlertsLine,{apiUrl:props.apiUrl,apiToken:props.apiToken,onOpen:function(){go('budget');}}),lines,", "tiles,lines,")],
  ['the lite block drifts', lite("'from the Budget tab'", "'from the tracker'")],
  ['the banner takes the first line\'s color, not red', all("var worst=al[0].level,ws=bgaLevelStyle_(worst),n=al.length;", "var worst=al[al.length-1].level,ws=bgaLevelStyle_(worst),n=al.length;")],
  ['Savings says ceiling', all("(a.floor?'floor ':'ceiling ')", "'ceiling '")],
  ['the amount is left out', all("a.amount!=null?bgaMoney_(a.amount)+' a month':null,", "null,")],
  ['the Summary counts amber as over', all("return a.level!=='amber';", "return true;")],
  ['an empty list still draws a banner', all("  if(!al||!al.length)return null;\n  var worst", "  if(!al)return null;\n  var worst")],
  ['tapping the Summary line does nothing', all("onClick:props.onOpen,style:{display:'flex',alignItems:'center'", "style:{display:'flex',alignItems:'center'")],
];
const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  if (!HAS_BROWSER) { console.log('\n=== CONTROL: ' + name + '  (skipped: no browser here)'); return; }
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  fs.readdirSync(path.join(SRC_DIR, 'docs')).forEach(f => { const s = path.join(SRC_DIR, 'docs', f), d = path.join(OUT, 'docs', f); if (!fs.existsSync(d) && fs.statSync(s).isFile()) fs.copyFileSync(s, d); });
  const r = cp.spawnSync('node', [TEST], { cwd: __dirname, encoding: 'utf8', timeout: 900000, env: Object.assign({}, process.env, { VERA_ROOT: OUT, VERA_CTL_FAST: '1' }) });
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
