// Negative controls for People › People | Card runs (AbNav): put back ONE wrong behaviour at a time
// and confirm test_abnav_ui.js catches it. Skipped where there is no browser.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_abnav');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.split(from).join(to); };
const ui = (from, to) => b => ({ 'docs/app.js': swap(b['docs/app.js'], from, to), 'docs/index.html': swap(b['docs/index.html'], from, to), 'docs/dashboard-lite.html': swap(b['docs/dashboard-lite.html'], from, to) });
const TEST = 'test_abnav_ui.js';
const CONTROLS = [
  ['a finished run stays active', ui("var active=open||(c.sent>0&&c.sent<on.length)||(!rows.length&&!!run);", "var active=true;")],
  ['a just-started run is hidden', ui("||(!rows.length&&!!run);", ";")],
  ['active runs sorted by name, not by post-by', ui("if(a.active)return String(a.postBy||a.receiveBy||'9999').localeCompare(String(b.postBy||b.receiveBy||'9999'))||a.event.localeCompare(b.event);", "if(a.active)return b.event.localeCompare(a.event);")],
  ['earlier runs always open', ui("var _e=React.useState(false),earlier=_e[0]", "var _e=React.useState(true),earlier=_e[0]")],
  ['a duplicate name is sent anyway', ui("setErr('There is already a run called '+name+'. Open it from the list instead.');return;", "")],
  ['the start-with choice is dropped', ui("from:f.from||''});", "from:''});")],
  ['the pool is opened for a copied list too', ui("props.onOpenRun(name,!f.from);", "props.onOpenRun(name,true);")],
  ['no way back from a run', ui("h('button',{type:'button',className:'abn-btn abn-back-people',onClick:function(){go('people');}},'‹ People')", "null")],
  ['People shows no active runs', ui("if(tab!=='runs')return h('div',null,bar,activeBlock);", "if(tab!=='runs')return h('div',null,bar);")],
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
