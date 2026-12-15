// Negative controls for test_searchall.js (#282): undo ONE rule of Search everything and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_searchall');
const FILES = ['docs/app.js', 'docs/dashboard-lite.html'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => {
  if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70));
  return src.split(from).join(to);
};
const T = 'test_searchall.js', A = 'docs/app.js', L = 'docs/dashboard-lite.html';
// A change to the shared block goes into both copies, so only the rule under test breaks.
const both = (from, to) => b => ({ [A]: swap(b[A], from, to), [L]: swap(b[L], from, to) });
const one = (f, from, to) => b => ({ [f]: swap(b[f], from, to) });
const CONTROLS = [
  ['one word is enough', both('return w.every(function(x){', 'return w.some(function(x){')],
  ['no cap per group', both('rows:hits.slice(0,cap)', 'rows:hits')],
  ['Notes come first', both("var VE_GROUPS_=[['tasks','Tasks'],", "var VE_GROUPS_=[['notes','Notes · yours only'],['tasks','Tasks'],")],
  ['the line under the title is not searched', both("var hay=(String(r.t||'')+' '+String(r.sub||'')).toLowerCase();", "var hay=String(r.t||'').toLowerCase();")],
  ['ticked shopping items show up', both('if(!i.done&&i.text)out.push', 'if(i.text)out.push')],
  ['the two copies drift apart', one(L, "if(hits.length)out.push({key:g[0]", "if(hits.length>0)out.push({key:g[0]")],
  ['Home stops passing shopping', one(A, 'tasks:tasks,shopping:shopping,projects:projects,', 'tasks:tasks,projects:projects,')],
  ['lite searches Notes too', one(L, '  const groups = veSearch_(q, { shopping: veShopRows_(shopping), trips: veTripRows_(trips) });', '  const groups = veSearch_(q, { shopping: veShopRows_(shopping), trips: veTripRows_(trips), notes: veraNotesLoad_ });')],
  ['done project steps show up', one(A, "if(x.status!=='Done'&&x.task)", 'if(x.task)')],
].map(c => [c[0], c[1], T]);

let allBit = true;
CONTROLS.forEach(function(c) {
  const name = c[0], test = c[2];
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
  const env = Object.assign({}, process.env, { VERA_ROOT: OUT });
  const r = cp.spawnSync('node', [test], { cwd: __dirname, encoding: 'utf8', env });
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
