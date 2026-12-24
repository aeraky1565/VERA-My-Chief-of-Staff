// Negative controls for test_home_previews.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_home_previews');
const BASE = {};
['Homes.js', 'docs/app.js', 'docs/dashboard-lite.html', 'WebApp.js'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const H = ['Homes.js'], A = ['docs/app.js'], L = ['docs/dashboard-lite.html'], W = ['WebApp.js'];
const CONTROLS = [
  ['the trash preview writes the sheet', swapIn(H, "  if (b.preview) {   // #316: what saving would change, written nowhere", "  if (false) {")],
  ['the save forgets to say what it did', swapIn(H, "return { ok: true, made: sync.made, ended: sync.ended, lines: sync.lines };", "return { ok: true, made: sync.made, ended: sync.ended };")],
  ['a moved night is said as two lines', swapIn(H, "if (ended.length === 1 && made.length === 1 && ended[0].night >= 0) return", "if (false) return")],
  ['a home that isn’t main keeps its trash Tasks', swapIn(H, "var nights = isMain ? hmTrashNights_(home, t.streams) : [], end = []", "var nights = hmTrashNights_(home, t.streams), end = []")],
  ['making a home main leaves the old Tasks', swapIn(H, "  try { if (oldMain) hmTrashSync_(oldMain.id); hmTrashSync_(id); } catch (e) { Logger.log('homes: trash after the move: ' + e.message); }\n", '')],
  ['making a home main leaves the upkeep Tasks', swapIn(H, "  try { if (typeof huSyncTasks_ === 'function') huSyncTasks_(); } catch (e) { Logger.log('homes: upkeep after the move: ' + e.message); }\n", '')],
  ['the make-main preview moves the home', swapIn(H, "  if (body && body.preview) return { ok: true, preview: true, lines: hmMakeMainLines_(h, oldMain) };   // #316\n", '')],
  ['the card forgets the upkeep Tasks ending', swapIn(H, "    if (up) out.push(oldMain.name + ' becomes a past home: its '", "    if (false) out.push(oldMain.name + ' becomes a past home: its '")],
  ['a passed lease date isn’t amber', swapIn(H, "out.push({ t: 'That date has passed: the Task comes tonight', warn: true });", "out.push('That date has passed: the Task comes tonight');")],
  ['the lease card claims rent days with no rent', swapIn(H, "  if (c.rentOn || c.rentDay) out.push('Rent days", "  out.push('Rent days")],
  ['the contract preview saves anyway', swapIn(W, "  if (p.preview) return { ok: true, preview: true, lines: typeof hmContractEndLines_", "  if (false) return { ok: true, preview: true, lines: typeof hmContractEndLines_")],
  ['lite’s Homes drifts', swapIn(L, "className:'hm-make-main-confirm'", "className:'hm-make-main-confirm2'")],
  ['amber lines look like the rest', swapIn(A, "className:'sf-line'+(l.warn?' sf-warn':''),style:l.warn?{color:'#f6d27a'}:null", "className:'sf-line',style:null")],
  ['make it main is a bare yes/no again', swapIn(A, "className:'hm-make-main-confirm'", "className:'hm-make-main-old'")],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_home_previews.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
