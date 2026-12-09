// Negative controls for the card-run press feedback (AbRun): put back ONE wrong behaviour at a time
// and confirm test_cardrun_feedback_ui.js catches it. Skipped where there is no browser.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_crfb');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.split(from).join(to); };
const ui = (from, to) => b => ({ 'docs/app.js': swap(b['docs/app.js'], from, to), 'docs/index.html': swap(b['docs/index.html'], from, to), 'docs/dashboard-lite.html': swap(b['docs/dashboard-lite.html'], from, to) });
const TEST = 'test_cardrun_feedback_ui.js';
const CONTROLS = [
  ['the pressed button shows no Saving…', ui("var spin=function(x,key,label){return pend[x.id+':'+key]?", "var spin=function(x,key,label){return false?")],
  ['a saved card just vanishes (no stamp, no slide)', ui("if(to&&to!==stageWas){setLeaving(", "if(false){setLeaving(")],
  ['the stage it went to does not count +1', ui("return i<2?[b,h('span',{key:'a'+i,className:'abr-arrow','aria-hidden':'true'},'→')]:b;", "return b;")],
  ['no toast when it saves', ui("    if(toastFn)say(toastFn());return true;};", "    return true;};")],
  ['a failed save says nothing', ui("say({kind:'bad',msg:'Couldn’t save '+x.household,", "({kind:'bad',msg:'Couldn’t save '+x.household,")],
  ['a failed save still moves the card', ui("    if(!ok){setShake(String(x.id));", "    if(false){setShake(String(x.id));")],
  ['Undo on a written toast does nothing', ui("btn:'Undo',fn:function(){act(x,'unwr',function(){return markWritten(x,'');},'to');}};});}},spin(x,'wr','✍ Written'))", "btn:'Undo',fn:function(){}};});}},spin(x,'wr','✍ Written'))")],
  ['the add list opens at the foot of the run', b => { const f = s => { const i = s.indexOf("    (addingTo || onList.length === 0)&&h('div',{className:'abr-pool'},"), j = s.indexOf("    shown.map(row),\n", i), pool = s.slice(i, j); return s.slice(0, i) + s.slice(j).replace("    h('div',{role:'status','aria-live':'polite',className:'abr-live'}", pool + "    h('div',{role:'status','aria-live':'polite',className:'abr-live'}"); };
    return { 'docs/app.js': f(b['docs/app.js']), 'docs/index.html': f(b['docs/index.html']), 'docs/dashboard-lite.html': f(b['docs/dashboard-lite.html']) }; }, 'test_cardrun_ui.js'],
  ['+ Add someone never says it is open', ui("addingTo?'✕ Done adding':'+ Add someone'", "'+ Add someone'"), 'test_cardrun_ui.js'],
  ['the toast does not say where the card went', ui("sub:'Moved to Written · '+(cnt('written')+1)+' waiting to post'", "sub:''")],
];
const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
let allBit = true;
CONTROLS.forEach(([name, mut, test]) => {
  if (!HAS_BROWSER) { console.log('\n=== CONTROL: ' + name + '  (skipped: no browser here)'); return; }
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  fs.readdirSync(path.join(SRC_DIR, 'docs')).forEach(f => { const s = path.join(SRC_DIR, 'docs', f), d = path.join(OUT, 'docs', f); if (!fs.existsSync(d) && fs.statSync(s).isFile()) fs.copyFileSync(s, d); });
  const r = cp.spawnSync('node', [test || TEST], { cwd: __dirname, encoding: 'utf8', timeout: 900000, env: Object.assign({}, process.env, { VERA_ROOT: OUT, VERA_PAGES_ROOT: OUT, VERA_CTL_FAST: '1' }) });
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
