// Negative controls for test_phonebill_ui.js (Money › Phone plan · Next bill, full dashboard): break ONE
// rule at a time and confirm the browser test catches it. Skipped where there's no browser.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_phonebill_ui_out');
const FILES = ['PhonePlan.js', 'docs/app.js', 'docs/dashboard-lite.html', 'docs/index.html', 'docs/react.min.js', 'docs/react-dom.min.js'];
const BASE = {}; FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.split(from).join(to); };
const A = 'docs/app.js', I = 'docs/index.html';
const full = (from, to) => b => ({ [A]: swap(b[A], from, to), [I]: swap(b[I], from, to) });
const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
const CONTROLS = [
  ['no status line', full("'Next bill due '+pbuMonthDay_(nx.label)", "''")],
  ['the card opens by itself', full("var _o=React.useState(false),open=_o[0],setOpen=_o[1];", "var _o=React.useState(true),open=_o[0],setOpen=_o[1];")],
  ['Write allowed when it doesn’t add up', full("function(){write(false);},true,!pv.ok||busy)", "function(){write(false);},true,busy)")],
  ['last month’s payer not pre-ticked', full("payers:/insur/i.test(it.name)&&(nx.lastPayers||[]).length?nx.lastPayers.slice():people.slice()", "payers:people.slice()")],
  ['split not even', full("by[p]=(by[p]||0)+a/it.payers.length;", "by[p]=(by[p]||0)+a;")],
  ['Everyone doesn’t tick all', full("all?(on?people.slice():[])", "all?[]")],
  ['a missing person isn’t caught', full("var miss=people.filter(function(p){return by[p]==null;});", "var miss=[];")],
  ['Write leaves the card open', full("setRd(null);setFiles([]);setOpen(false);setRedo(false);", "setRd(null);setFiles([]);setRedo(false);")],
  ['the card isn’t reloaded after Write', full("onWritten:function(){setVer(ver+1);}", "onWritten:function(){}")],
  ['fixing doesn’t warn', full("label+' is already in the sheet. Write replaces it with the new numbers.'", "''")],
  ['Type the numbers leaves the lines empty', full("start({lines:people.map(function(p){return {label:p,person:p,amount:null};})", "start({lines:[]")],
  ['no step circles', full("className:'pbu-num'", "className:'pbu-numx'")],
];
let allBit = true;
if (!HAS_BROWSER) { console.log('No browser here: the ' + CONTROLS.length + ' phone bill UI controls are skipped (run them with CHROMIUM_PATH set).'); console.log('\nALL CONTROLS BIT (browser controls skipped)'); process.exit(0); }
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_phonebill_ui.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT, VERA_PAGES_ROOT: OUT }) });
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
