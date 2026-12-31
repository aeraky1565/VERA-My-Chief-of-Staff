// Negative controls for test_subscriptions_ui.js (the Renews on date and Put on the Bills calendar): revert ONE rule at a time in the dashboard and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_subscriptions_ui');
const BASE = {};
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.replace(from, () => to); };
const ui = (from, to) => b => ({ 'docs/app.js': swap(b['docs/app.js'], from, to), 'docs/index.html': swap(b['docs/index.html'], from, to), 'docs/dashboard-lite.html': swap(b['docs/dashboard-lite.html'], from, to) });
const TEST = 'test_subscriptions_ui.js';
const ONLY = process.env.CTL_ONLY || '';
const CONTROLS = [
  ['still called Next charge', ui("inp('Renews on','nextCharge',", "inp('Next charge','nextCharge',")],
  ['the box shown for a perk one', ui("isCard&&form.perk==='none'?h('label',{className:'sb-oncal'", "isCard?h('label',{className:'sb-oncal'")],
  ['the box works with no date', ui("h('input',{type:'checkbox',disabled:!form.nextCharge,checked:!!form.onCalendar&&!!form.nextCharge,", "h('input',{type:'checkbox',checked:!!form.onCalendar,")],
  ['a new one starts unticked', ui("onCalendar:r.id?!!r.onCalendar:true};}", "onCalendar:!!r.onCalendar};}")],
  ['no note for a perk one', ui("isCard&&form.perk&&form.perk!=='none'||form.paidThrough==='Verizon perk'?h('div',{className:'sb-incal'", "false?h('div',{className:'sb-incal'")],
  ['the repeat words wrong', ui("+' of every month';}", "+' monthly';}")],
  ['no list tags', ui("tags.push(r.next&&r.onCalendar?tag('📅 On the Bills calendar'):tag(r.next?'Not on the calendar':'No date yet: not on the calendar',C.mute));", "0;")],
];
const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
let allBit = true;
CONTROLS.filter(([n]) => !ONLY || n === ONLY).forEach(([name, mut]) => {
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
  if (r.status !== 0 && !fails) { console.log('  !! CRASHED'); console.log(out.split('\n').slice(-12).join('\n')); allBit = false; return; }
  if (!fails) { console.log('  !! NOTHING BIT'); allBit = false; return; }
  console.log('  ' + fails + ' bit');
});
fs.rmSync(OUT, { recursive: true, force: true });
console.log('\n' + (allBit ? 'ALL CONTROLS BIT' : 'SOME CONTROLS DID NOT BITE'));
process.exit(allBit ? 0 : 1);
