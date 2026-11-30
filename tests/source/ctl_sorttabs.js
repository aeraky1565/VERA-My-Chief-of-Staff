// Negative controls for test_sorttabs.js's colouring part: break ONE rule of "sorting colours the
// uncoloured tabs by their dashboard area" and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_sorttabs');
const MAIN = 'Code' + '.js', STYLE = 'SheetStyle.js';
const FILES = [MAIN, STYLE];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.split(from).join(to); };
const T = 'test_sorttabs.js';
const CONTROLS = [
  ['groups ignored (plain A–Z)', MAIN, "var rank   = typeof ssGroupRank_ === 'function' ? ssGroupRank_ : function() { return 0; };", 'var rank   = function() { return 0; };'],
  ['Other sorted after the internal tabs', STYLE, '  if (!a) return SS_AREAS_.length - 1.5;\n  return SS_AREAS_.indexOf(a);', '  if (!a) return SS_AREAS_.length;\n  return SS_AREAS_.indexOf(a);'],
  ['sorting colours nothing', MAIN, "var colored = typeof ssColorUncolored_ === 'function' ? ssColorUncolored_(ss) : [];", 'var colored = [];'],
  ['already-coloured tabs are recoloured', STYLE, '!ssSkip_(t.name) && !t.color;', '!ssSkip_(t.name);'],
  ['Config and Access are coloured too', STYLE, 'return t && !ssSkip_(t.name) && !t.color;', 'return t && !t.color;'],
  ["Subscriptions isn't with Home Front", STYLE, "'Recipes', 'Subscriptions', 'Gift Cards', 'Home Purchases', 'Coupons', 'Resell List'],", "'Recipes', 'Gift Cards', 'Home Purchases', 'Coupons', 'Resell List'],"],
  ['Coupons and Resell List back under Money', STYLE, "'Health Accounts', 'Contracts', 'Giving'],", "'Health Accounts', 'Contracts', 'Coupons', 'Giving', 'Resell List'],"],
].map(c => [c[0], b => ({ [c[1]]: swap(b[c[1]], c[2], c[3]) })]);

let allBit = true;
CONTROLS.forEach(function(c) {
  const name = c[0];
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch;
  try { patch = c[1](BASE); }
  catch (e) { console.log('\n=== CONTROL: ' + name); console.log('  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch), changed = [];
  Object.keys(files).forEach(f => { if (files[f] !== BASE[f]) changed.push(f); const dest = path.join(OUT, f); fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, files[f]); });
  const r = cp.spawnSync('node', [T], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
  const out = (r.stdout || '') + (r.stderr || '');
  const fails = (out.match(/^  FAIL .*$/gm) || []).map(s => s.replace(/^  FAIL /, '').trim().split('  — ')[0]);
  const crashed = r.status !== 0 && fails.length === 0;
  console.log('\n=== CONTROL: ' + name + '  (' + T + ')');
  if (!changed.length) { console.log('  !! MUTATION DID NOT APPLY — vacuous'); allBit = false; return; }
  if (crashed) { console.log('  !! CRASHED with no clean assertion failure'); console.log(out.split('\n').slice(-6).join('\n')); allBit = false; return; }
  if (!fails.length) { console.log('  !! NOTHING BIT (patched: ' + changed.join(', ') + ')'); allBit = false; return; }
  console.log('  ' + fails.length + ' bit:'); fails.slice(0, 3).forEach(f => console.log('    - ' + f));
});
fs.rmSync(OUT, { recursive: true, force: true });
console.log('\n' + (allBit ? 'ALL CONTROLS BIT' : 'SOME CONTROLS DID NOT BITE'));
process.exit(allBit ? 0 : 1);
