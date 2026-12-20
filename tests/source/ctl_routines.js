// Negative controls for test_routines.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_routines_out');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const S = ['Neighborhood.js'], FULL = ['docs/app.js', 'docs/index.html'], ALL = FULL.concat(['docs/dashboard-lite.html']);
const MRJ = ['Routine.js'], W = ['WebApp.js'], LT = ['docs/dashboard-lite.html'];
const CONTROLS = [
  ["the evening shows no-set items", swapIn(MRJ, "return !L || (l ? l === L : L !== 'Evening'); }", "return !L || !l || l === L; }")],
  ["the read shows everyone’s items", swapIn(W, " && mrOwnerOf_(r[MR_OWNER_COL_ - 1]) === who; })", "; })")],
  ["Victoria’s new item is Ahmed’s", swapIn(W, ".setValues([[itemId, text, source, maxSort + 1, false, '', addedDate, list, mrIsOwner_() ? '' : mrWho_()]]);", ".setValues([[itemId, text, source, maxSort + 1, false, '', addedDate, list, '']]);")],
  ["anyone ticks anyone’s item", swapIn(W, "  if (!mrMine_(found)) return { ok: false, error: 'That isn’t on your routine.' };\n  var curr", "  var curr")],
  ["anyone removes anyone’s item", swapIn(W, "  if (!mrMine_(found)) return { ok: false, error: 'That isn’t on your routine.' };\n  found.sheet.deleteRow", "  found.sheet.deleteRow")],
  ["moving swaps with someone else’s item", swapIn(W, "  data = data.filter(function(r) { return mrOwnerOf_(r[MR_OWNER_COL_ - 1]) === mover; });   // #310: only your own items swap\n", "")],
  ["✨ wipes the other person’s VERA items", swapIn(W, " && mrOwnerOf_(allRows[i][MR_OWNER_COL_ - 1]) === who) sheet.deleteRow(i + 2);", ") sheet.deleteRow(i + 2);")],
  ["the evening uses a morning prompt", swapIn(MRJ, "  if (mrList_(list) === 'Evening') {", "  if (false) {")],
  ["one start time for everyone", swapIn(MRJ, "return 'routine_start_' + String(who || 'Ahmed').toLowerCase().replace(/[^a-z0-9]+/g, '_') + '_' + String(list).toLowerCase(); }", "return 'routine_start_' + String(list).toLowerCase(); }")],
  ["a bad time is saved", swapIn(MRJ, "  if (raw && !time) return { ok: false, error: 'That doesn’t read as a time.' };\n", "")],
  ["a PTO day is a weekday", swapIn(MRJ, "  try { if (typeof moveDayOff_ === 'function') return moveDayOff_(now) ? 'Weekend' : 'Weekday'; } catch (e) {}\n", "")],
  ["Also today shows future Tasks", swapIn(MRJ, " || due > today) return;", ") return;")],
  ["Victoria sees Ahmed’s chores", swapIn(MRJ, "      if (o !== who && o !== 'Either') return;\n", "")],
  ["a home job shows in Also today", swapIn(MRJ, "if (String(c.Home || '').trim() || c.Checked === true) return;", "if (c.Checked === true) return;")],
  ["the screen opens on the browser’s today", swapIn(FULL.concat(LT), "if(first.current)setList(d.today);", "")],
  ["a chore ticks as a Task", swapIn(FULL.concat(LT), "(x.kind==='chore'?apiGet(apiUrl,apiToken,{action:'toggle_chore',id:x.id,checked:'true'}):", "(false?0:")],
  ["the start time goes nowhere", swapIn(FULL.concat(LT), "{action:'morning_routine_start',list:list,time:v}", "{action:'morning_routine_none',list:list,time:v}")],
  ["lite’s block drifts", swapIn(LT, "'Also today · your chores'", "'Also today'")],
  ["no My routine on lite", swapIn(LT, "sub === 'routine' ? <MorningRoutineTab", "sub === 'routinex' ? <MorningRoutineTab")],
];
const T = 'test_routines.js';
let allBit = true;
const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const ui = Object.keys(patch).some(f => f.startsWith('docs/'));
  if (ui && !HAS_BROWSER) { console.log('\n=== CONTROL: ' + name + '  (skipped: no browser here)'); return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  fs.readdirSync(path.join(SRC_DIR, 'docs')).forEach(f => { const s = path.join(SRC_DIR, 'docs', f), d = path.join(OUT, 'docs', f); if (!fs.existsSync(d) && fs.statSync(s).isFile()) fs.copyFileSync(s, d); });
  const r = cp.spawnSync('node', [T], { cwd: __dirname, encoding: 'utf8', timeout: 600000, env: Object.assign({}, process.env, { VERA_ROOT: OUT, VERA_CTL_FAST: '1' }) });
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
