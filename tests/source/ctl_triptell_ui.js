// Negative controls for test_triptell_ui.js: break ONE rule of a trip's People to tell box and
// confirm the browser test catches it. Skipped where there is no browser.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_triptell_ui_out');
const FILES = ['docs/app.js', 'docs/index.html'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.split(from).join(to); };
const A = 'docs/app.js', I = 'docs/index.html';
const ui = (from, to) => b => ({ [A]: swap(b[A], from, to), [I]: swap(b[I], from, to) });
const T = 'test_triptell_ui.js';
const CONTROLS = [
  ['no “or …?” offer', ui("maybe.length===1?h(", "false?h(")],
  ['the offer saves nothing', ui("onClick:function(){pickAs(maybe[0].id);}}", "onClick:function(){}}")],
  ['no day on a note', ui("chip(n.whenText+(n.due?' · '+ttNiceUi(n.due):''),", "chip(n.whenText,")],
  ['no number shown as ✓ anyway', ui("chip(x.person.name+(x.person.phone?' ✓':' · no number'),null,'m'+i)", "chip(x.person.name+' ✓',null,'m'+i)")],
  ['a pick drops the other names', ui("(n.names||[]).forEach(function(y){if(y.status==='matched'&&y.person)picks[y.text]=y.person.id;});picks[x.text]=v;", "picks[x.text]=v;")],
  ['no + Add to People', ui("'+ Add to People'", "'Add'")],
  ['Add to People opens an empty form', ui("setAddP({name:x.text,email:'',phone:'',memberType:'Adult',notes:''});", "setAddP({name:'',email:'',phone:'',memberType:'Adult',notes:''});")],
  ['a date field for every note', ui("form.when==='date'?h(\"input\",{type:'date',className:'tt-date'", "true?h(\"input\",{type:'date',className:'tt-date'")],
  ['a new note forgets its trip', ui("post(Object.assign({action:'trip_tell_save',tripId:tripId,tripKey:tripKey},form)", "post(Object.assign({action:'trip_tell_save'},form)")],
  ['ticking sends the wrong state', ui("post({action:'trip_tell_done',id:n.id,done:!n.done});", "post({action:'trip_tell_done',id:n.id,done:n.done});")],
  ['no save message', ui("say(r.saved||'Saved.');if(after)after(r);load();", "if(after)after(r);load();")],
  ['no privacy line', ui("the shared itinerary leaves them out.", "shared too.")],
].map(c => [c[0], c[1], T]);

const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
let allBit = true;
CONTROLS.forEach(function(c) {
  const name = c[0], test = c[2];
  if (!HAS_BROWSER) { console.log('\n=== CONTROL: ' + name + '  (skipped: no browser here)'); return; }
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch;
  try { patch = c[1](BASE); }
  catch (e) { console.log('\n=== CONTROL: ' + name); console.log('  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  const changed = [];
  Object.keys(files).forEach(f => {
    if (files[f] !== BASE[f]) changed.push(f);
    const dest = path.join(OUT, f);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, files[f]);
  });
  const r = cp.spawnSync('node', [test], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT, VERA_PAGES_ROOT: OUT }) });
  const out = (r.stdout || '') + (r.stderr || '');
  const fails = (out.match(/^  FAIL .*$/gm) || []).map(s => s.replace(/^  FAIL /, '').trim().split('  — ')[0]);
  const crashed = r.status !== 0 && fails.length === 0;
  console.log('\n=== CONTROL: ' + name + '  (' + test + ')');
  if (!changed.length) { console.log('  !! MUTATION DID NOT APPLY — vacuous'); allBit = false; return; }
  if (crashed)         { console.log('  !! CRASHED with no clean assertion failure'); console.log(out.split('\n').slice(-6).join('\n')); allBit = false; return; }
  if (!fails.length)   { console.log('  !! NOTHING BIT (patched: ' + changed.join(', ') + ')'); allBit = false; return; }
  console.log('  ' + fails.length + ' bit:');
  fails.slice(0, 3).forEach(f => console.log('    - ' + f));
  if (fails.length > 3) console.log('    … and ' + (fails.length - 3) + ' more');
});

fs.rmSync(OUT, { recursive: true, force: true });
console.log('\n' + (allBit ? 'ALL CONTROLS BIT' : 'SOME CONTROLS DID NOT BITE'));
process.exit(allBit ? 0 : 1);
