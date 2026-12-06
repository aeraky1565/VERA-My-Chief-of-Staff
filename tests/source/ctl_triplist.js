// Negative controls for test_triplist.js and test_triplist_ui.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_triplist');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const FULL = ['docs/app.js', 'docs/index.html'];
const S = ['TripList.js'];
const UI = ['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'];
const CONTROLS = [
  ['Victoria\'s items mirrored too', 'test_triplist.js', swapIn(S, "return !!it && !it.done && it.part === 'before' && !!it.byDate && it.taskId !== '-' &&\n    String(it.addedBy || '').toLowerCase() === String(ownerName || '').toLowerCase();", "return !!it && !it.done && it.part === 'before' && !!it.byDate && it.taskId !== '-';")],
  ['Victoria\'s add makes a Task straight away', 'test_triplist.js', swapIn(S, "  if (who.owner) {\n    try { var tid = tlSyncTask_(it, who.name, { fresh: true });", "  if (true) {\n    try { var tid = tlSyncTask_(it, it.addedBy, { fresh: true });")],
  ['undated items mirrored', 'test_triplist.js', swapIn(S, "return !!it && !it.done && it.part === 'before' && !!it.byDate && it.taskId !== '-' &&", "return !!it && !it.done && it.part === 'before' && it.taskId !== '-' &&")],
  ['ticking leaves the Task open', 'test_triplist.js', swapIn(S, "if (it.done && open) { sheet.getRange(row, 5).setValue('Done');", "if (false) { sheet.getRange(row, 5).setValue('Done');")],
  ['a Task ticked off leaves the item', 'test_triplist.js', swapIn(S, "    it.done = true; it.doneDate = tlToday_(); it.doneBy = tlWho_().name;\n    tlWrite_(sheet, it);\n    return true;", "    return true;")],
  ['a moved by-date leaves the due date', 'test_triplist.js', swapIn(S, "if (it.byDate && due !== it.byDate) sheet.getRange(row, 4).setValue(it.byDate);", "")],
  ['a hand-deleted Task comes back', 'test_triplist.js', swapIn(S, "if (it.taskId && it.taskId !== '-' && !opts.fresh) return '-';", "")],
  ['the nightly misses Tasks ticked elsewhere', 'test_triplist.js', swapIn(S, "if (row && !it.done && String(trows[row - 2][4]).trim() === 'Done') {", "if (false) {")],
  ['give it a time keeps the item', 'test_triplist.js', swapIn(S, "    startTime: /^\\d{1,2}:\\d{2}$/.test(String(p.startTime || '').trim()) ? String(p.startTime).trim() : '', location: it.city, notes: notes } });\n  tlRemove_(id);", "    startTime: /^\\d{1,2}:\\d{2}$/.test(String(p.startTime || '').trim()) ? String(p.startTime).trim() : '', location: it.city, notes: notes } });")],
  ['packing item ready, not to buy', 'test_triplist.js', swapIn(S, "sheet.getRange(i + 2, 9).setValue('to buy');", "sheet.getRange(i + 2, 9).setValue('ready');")],
  ['no-city stops every day', 'test_triplist.js', swapIn(S, "return it.city ? tlSameCity_(it.city, city) : !!isFirstDay;", "return it.city ? tlSameCity_(it.city, city) : true;")],
  ['Lisboa is not Lisbon', 'test_triplist.js', swapIn(S, "var ALIAS = { lisboa: 'lisbon',", "var ALIAS = {")],
  ['by-dates never roll to next year', 'test_triplist.js', swapIn(S, "byDate = iso(y) < String(todayIso) ? iso(y + 1) : iso(y);", "byDate = iso(y);")],
  ['Today shows everyone\'s items', 'test_triplist.js', swapIn(S, "return !it.done && it.part === 'before' && it.byDate && it.byDate <= limit &&\n      String(it.addedBy || '').toLowerCase() === String(name || '').toLowerCase();", "return !it.done && it.part === 'before' && it.byDate && it.byDate <= limit;")],
  ['the card shows with no items', 'test_triplist_ui.js', swapIn(UI, "if(!tl.items.length&&!tl.form)return null;", "if(!tl.form&&false)return null;")],
  ['done items stay in the list', 'test_triplist_ui.js', swapIn(UI, "var open=tl.items.filter(function(x){return!x.done;})", "var open=tl.items.filter(function(x){return true;})")],
  ['no city picker options', 'test_triplist_ui.js', swapIn(UI, "cities:tlCities_(s.days)}", "cities:[]}")],
  ['late items look like any other', 'test_triplist_ui.js', swapIn(UI, "tone==='late'?'#7a2a33':'#1e3060'", "'#1e3060'")],
  ['Needs you ignores the trip list', 'test_triplist_ui.js', swapIn(UI, "if (n == null || n > 3 || x.done) return;", "return;")],
];
let allBit = true;
const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
CONTROLS.forEach(([name, T, mut]) => {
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
