// Negative controls for test_chore_tasks.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_chore_tasks');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const S = ['Neighborhood.js'], FULL = ['docs/app.js', 'docs/index.html'], ALL = FULL.concat(['docs/dashboard-lite.html']);
const CONTROLS = [
  ["any value ties", swapIn(["Chores.js"], "  if (s === 'when due' || s === 'whendue' || s === 'due') return 'When due';\n  return '';", "  return s ? 'When due' : 'When due';")],
  ["weekly ends a day early", swapIn(["Chores.js"], "if (dow(d) === resetDow && (c === 'Weekly' || chIsoWeek_(d) % 2 === 0)) return d;", "if (dow(d) === (resetDow + 6) % 7 && (c === 'Weekly' || chIsoWeek_(d) % 2 === 0)) return d;")],
  ["biweekly is weekly", swapIn(["Chores.js"], "(c === 'Weekly' || chIsoWeek_(d) % 2 === 0)", "(true)")],
  ["bimonthly is monthly", swapIn(["Chores.js"], "return (+e.slice(5, 7)) % 2 === 0 ? e : monthEnd(chAddDays_(e, 1));", "return e;")],
  ["When due is Always", swapIn(["Chores.js"], "  return today >= chAddDays_(end, -1);   // the last 2 days of the window, or overdue", "  return true;")],
  ["the evening plans for today", swapIn(["Chores.js"], "  return Number(Utilities.formatDate(now, tz, 'H')) >= 18 ? chAddDays_(iso, 1) : iso;", "  return iso;")],
  ["no owner in the text", swapIn(["Chores.js"], "  return '🧹 ' + String(name || '').trim() + (o === 'Either' ? '' : ' (' + o + ')');", "  return '🧹 ' + String(name || '').trim();")],
  ["untied chores get Tasks", swapIn(["Chores.js"], "  if (!tie || !end) return false;", "  if (!end) return false;")],
  ["Tasks double", swapIn(["Chores.js"], "    if (!tie || have[cid] || c.Checked === true) return;", "    if (!tie || c.Checked === true) return;")],
  ["missed Tasks pile up", swapIn(["Chores.js"], "    if (!upkeep && due && due < day) { tasks.deleteRow(i + 2); out.missed++;", "    if (false) { tasks.deleteRow(i + 2); out.missed++;")],
  ["untying leaves the Task", swapIn(["Chores.js"], "if (!c || !tie || have[cid] || c.Checked === true) { tasks.deleteRow(i + 2); out.removed++; continue; }", "if (!c || have[cid] || c.Checked === true) { tasks.deleteRow(i + 2); out.removed++; continue; }")],
  ["the Task’s tick doesn’t reach the chore", swapIn(["WebApp.js"], "  if (typeof chTaskDone_ === 'function' && notes.indexOf('VERA chore:') !== -1) { try { chore = chTaskDone_(notes); }", "  if (false) { try { chore = chTaskDone_(notes); }")],
  ["no Last Done from the Task", swapIn(["Chores.js"], "  sheet.getRange(c._row, col('Last Done')).setValue(Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'));\n", "")],
  ["the chore’s tick leaves the Task open", swapIn(["WebApp.js"], "      if (checked && typeof chCloseTask_ === 'function') { try { taskClosed = chCloseTask_(id); }", "      if (false) { try { taskClosed = chCloseTask_(id); }")],
  ["setting the tie makes no Task", swapIn(["WebApp.js"], "        try { r = chSyncTasks_(Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'), id); }", "        try { }")],
  ["a home job gets a second Task", swapIn(["Chores.js"], "chRows_(chSheet).forEach(function(c) { if (String(c.Home || '').trim()) return; chores[String(c.ID).trim()] = c; });", "chRows_(chSheet).forEach(function(c) { chores[String(c.ID).trim()] = c; });")],
  ["App doesn’t pass the tie handler", swapIn(FULL, "onUpdateChoreSitter:handleUpdateChoreSitter,onUpdateChoreTie:handleUpdateChoreTie,", "onUpdateChoreSitter:handleUpdateChoreSitter,")],
  ["the Chores list reaches for App’s handler", swapIn(FULL, "onUpdateTie:onUpdateChoreTie}", "onUpdateTie:handleUpdateChoreTie}")],
];
const T = 'test_chore_tasks.js';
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
