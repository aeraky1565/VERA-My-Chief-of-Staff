// Negative controls for #316 Travel on screen: put back ONE wrong behaviour at a time and
// confirm test_travel_previews_ui.js catches it. Skipped where there is no browser.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_travel_previews_ui');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.split(from).join(to); };
const full = (from, to) => b => ({ 'docs/app.js': swap(b['docs/app.js'], from, to), 'docs/index.html': swap(b['docs/index.html'], from, to) });
const lite = (from, to) => b => ({ 'docs/dashboard-lite.html': swap(b['docs/dashboard-lite.html'], from, to) });
const all = (from, to) => b => Object.assign(full(from, to)(b), lite(from, to)(b));
const TEST = 'test_travel_previews_ui.js';
const CONTROLS = [
  ['a who’s-going tap saves at once', full("onClick:function(){setTravelerFilter(t);setTvAsk(onSetTraveler&&t!==(tvSaved||'Both')?t:'');}", "onClick:function(){setTravelerFilter(t);if(onSetTraveler)onSetTraveler(t);}")],
  ['the who’s-going toast forgets what changed', full("sfSay_({msg:r&&r.lines&&r.lines.length?'Done: '+sfLinesText_(r.lines).join('; ')+'.':'✓ Saved: '+tv", "sfSay_({msg:'✓ Saved: '+tv")],
  ['amber lines look like the rest', all("style:l.warn?{color:'#f6d27a'}:null", "style:null")],
  ['the full page’s Confirm picks at once', full("itinOptionsList(item,onDecideOption?function(o){setPickAsk(o);}:null,", "itinOptionsList(item,onDecideOption,")],
  ['lite’s Confirm picks at once', lite("onClick={() => pickBody ? setPickAsk(o) : onDecide(o)}", "onClick={() => onDecide(o)}")],
  ['the pick card stays open after Pick', lite("Promise.resolve(onDecide(pickAsk)).then(() => setPickAsk(null))", "Promise.resolve(onDecide(pickAsk))")],
  ['packing has no card', all("props.hasList?h(SavePreview,", "false?h(SavePreview,")],
  ['the card saves instead of previewing', all("var q=Object.assign({},p.body,{preview:'1'});", "var q=Object.assign({},p.body);")],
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
