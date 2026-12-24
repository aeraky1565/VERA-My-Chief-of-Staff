// Negative controls for test_save_sweep.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_save_sweep');
const BASE = {};
['docs/app.js', 'docs/dashboard-lite.html', 'WebApp.js'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const A = ['docs/app.js'], L = ['docs/dashboard-lite.html'], BOTH = [A[0], L[0]], W = ['WebApp.js'];
const CONTROLS = [
  ['the import adds twins again', swapIn(W, "    if (have[key]) { skipped.push(String(en.person || en.label || '')); return; }\n", '')],
  ['a repeat inside one import is added twice', swapIn(W, "    have[key] = true;\n    var id = 'id_'", "    var id = 'id_'")],
  ['the duplicate check minds case and spaces', swapIn(W, "return String(v == null ? '' : v).replace(/\\s+/g, ' ').trim().toLowerCase(); };", "return String(v == null ? '' : v); };")],
  ['the import toast forgets the skipped', swapIn(BOTH, "+(sk.length?'; '+sfN_(sk.length,'skipped as already there','skipped as already there')+' ('+sk.slice(0,3).join(', ')+(sk.length>3?'…':'')+')':'')", '')],
  ['a habit fails silently again', swapIn(A, "await apiPost(apiUrl,apiToken,{action:'delete_habit',id});sfSay_({msg:'Habit removed. Its past ticks are kept.'});await load();}catch(e){sfSay_({bad:true,msg:'Didn’t save: '+((e&&e.message)||'no answer')+'. Nothing changed.'});}", "await apiPost(apiUrl,apiToken,{action:'delete_habit',id});await load();}catch(e){/* silent */}")],
  ['a habit tick says nothing', swapIn(A, "sfSay_({msg:wasCompleted?'Unticked for '+dateStr+'.':'✓ Ticked for '+dateStr+'.'});", '')],
  ['lite’s card save says “program”', swapIn(L, "sfSay_({ msg: '✓ Saved ' + (form.name || form.card || 'the card') + '.' });", "sfSay_({ msg: '✓ Saved ' + (form.program || form.name || 'the program') + '.' });")],
  ['a lite takeout fails silently again', swapIn(L, "      .catch(function(e) { sfSay_({ bad: true, msg: 'Didn’t save: ' + ((e && e.message) || 'no answer') + '. Nothing changed.' }); });", "      .catch(function() {});")],
  ['grocery stores say nothing', swapIn(BOTH, "post({action:'grocery_stores_save',stores:o},function(){sfSay_({msg:o[st.store]?'✓ '+st.store+' is one of your grocery stores now.':st.store+' is no longer one of your grocery stores.'});});", "post({action:'grocery_stores_save',stores:o});")],
  ['parking says nothing', swapIn(BOTH, "var said=body.action==='ar_spot_clear'?'Cleared where you parked.':", "var said0=body.action==='ar_spot_clear'?'Cleared where you parked.':")],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_save_sweep.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
