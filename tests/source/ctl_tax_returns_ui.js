// Negative controls for the Tax returns section: put back ONE wrong behaviour at a
// time and confirm test_tax_returns_ui.js catches it. Skipped where there is no browser.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_tax_returns_ui');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.split(from).join(to); };
const full = (from, to) => b => ({ 'docs/app.js': swap(b['docs/app.js'], from, to), 'docs/index.html': swap(b['docs/index.html'], from, to) });
const lite = (from, to) => b => ({ 'docs/dashboard-lite.html': swap(b['docs/dashboard-lite.html'], from, to) });
const all = (from, to) => b => Object.assign(full(from, to)(b), lite(from, to)(b));
const TEST = 'test_tax_returns_ui.js';
const CONTROLS = [
  ['not on the full Tax page', full("    h(TaxReturnsSection,{apiUrl:apiUrl,apiToken:apiToken,year:year}),", "")],
  ['not on the lite Tax page', lite("      <TaxReturnsSection apiUrl={apiUrl} apiToken={apiToken} year={year} />", "")],
  ['the lite block drifts', lite("'what the CPA said, against what lands'", "'CPA vs bank'")],
  ['a due shows as a refund', all("(due?'−':'+')+trsMoney_(r.amount)+(due?' due':' refund')", "'+'+trsMoney_(r.amount)+' refund'")],
  ['Yes sends the wrong line', all("op:'confirm',key:c.key,", "op:'confirm',key:'',")],
  ['Not it confirms instead', all("op:'notit',key:c.key", "op:'confirm',key:c.key")],
  ['different hides how far off', all("+(Math.abs(r.matchedAmount)<r.amount?' less':' more')+' than the CPA said'", "")],
  ['no drafts for a new year', all("!rets.length?(d.drafts||[]).map(", "false?(d.drafts||[]).map(")],
  ['saves say nothing', all("setMsg(r.saved||'Saved.');setForm(null);", "setForm(null);")],
  ['the not-linked note is gone', all("d.bank==='not linked'?h('div',{className:'trs-nobank'", "false?h('div',{className:'trs-nobank'")],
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
