// Negative controls for test_savefeedback.js: revert ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_savefeedback');
const FILES = fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js'));
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.replace(from, () => to); };
const A = 'docs/app.js', L = 'docs/dashboard-lite.html';
const both = (b, from, to) => ({ [A]: swap(b[A], from, to), [L]: swap(b[L], from, to) });
const CONTROLS = [
  ['lite’s copy drifts', b => ({ [L]: swap(b[L], "var SF_UNDO_MS_=6000;", "var SF_UNDO_MS_=5000;") })],
  ['Undo too short', b => both(b, "var SF_UNDO_MS_=6000;", "var SF_UNDO_MS_=3000;")],
  ['success not green', b => both(b, "var SF_OK_={background:'#0f3020',border:'1px solid #43a047',color:'#69f0ae'};", "var SF_OK_={background:'#13264d',border:'1px solid #2f5ea8',color:'#dde1f0'};")],
  ['written at once, so Undo can’t undo', b => both(b, "  p.t=setTimeout(p.run,SF_UNDO_MS_);sfPending_.push(p);", "  p.t=setTimeout(p.run,0);sfPending_.push(p);")],
  ['Undo still writes', b => both(b, "undo:function(){if(p.done)return;p.done=true;clearTimeout(p.t);", "undo:function(){if(p.done)return;")],
  ['a failure says nothing', b => both(b, ".catch(function(e){if(undoUi)undoUi();sfSay_({bad:true,", ".catch(function(e){if(undoUi)undoUi();({bad:true,")],
  ['a refused answer counts as saved', b => both(b, "if(x&&x.ok===false)throw new Error(x.error||'refused');", "")],
  ['closing the page loses it', b => both(b, "try{window.addEventListener('pagehide',sfFlush_);}catch(e){}", "")],
  ['the card shows with nothing in it', b => both(b, "var lines=sfFxLines_(p.lines);if(!lines.length)return null;", "var lines=sfFxLines_(p.lines);")],
  ['full toasts bypass it', b => ({ [A]: swap(b[A], "sfSay_({msg:msg,bad:!!isError});}", "setToast({msg,isError:!!isError});}") })],
  ['lite toasts bypass it', b => ({ [L]: swap(b[L], "function showToast(msg, isError) { sfSay_({ msg: msg, bad: !!isError }); }", "function showToast(msg, isError) { setToast({ msg, isError: !!isError }); }") })],
  ['tick back to 5 s', b => ({ [A]: swap(b[A], "commitComplete(id),SF_UNDO_MS_)", "commitComplete(id),5000)") })],
  ['delete a task at once', b => ({ [A]: swap(b[A], "sfLater_(sfTaskDeleted_(t),function(){return apiAction(", "(function(m,f){return f();})(sfTaskDeleted_(t),function(){return apiAction(") })],
  ['the delete message drops the repeat', b => ({ [A]: swap(b[A], "(t.recurring?' It won’t repeat again.':'')", "(false?' It won’t repeat again.':'')") })],
  ['resolve forgets the comeback', b => ({ [A]: swap(b[A], "+sfResolvedTail_(flags.find(f=>f.id===id)),", ",") })],
  ['no card on the share form', b => both(b, "        h(SaveEffects,{title:'What happens when you send',lines:tsShareLines_(f)}),\n", "")],
  ['no card on the upkeep form', b => both(b, "          h(SaveEffects,{lines:['✅ One linked Task in your list, due '", "          h('span',{lines:['✅ One linked Task in your list, due '")],
  ['gift person removed at once', b => ({ [A]: swap(b[A], "sfLater_('Removed '+name+", "(function(m,f){return f();})('Removed '+name+") })],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_savefeedback.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
