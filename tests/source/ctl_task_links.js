// Negative controls for test_task_links.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_task_links');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const S = ['Neighborhood.js'], FULL = ['docs/app.js', 'docs/index.html'], ALL = FULL.concat(['docs/dashboard-lite.html']);
const CONTROLS = [
  ["Edit can't send a task to Google", swapIn(["WebApp.js"], "if (!gtRef && e.parameter.gtList && typeof gtMirror_ === 'function') {", "if (false) {")],
  ["Edit sends it twice", swapIn(["WebApp.js"], "if (!gtRef && e.parameter.gtList && typeof gtMirror_ === 'function') {", "if (e.parameter.gtList && typeof gtMirror_ === 'function') {")],
  ["the Google copy has no due date", swapIn(["GoogleTasks.js"], "  if (due) body.due = due;", "")],
  ["the Google copy doesn’t say it’s VERA’s", swapIn(["GoogleTasks.js"], "notes: 'From VERA · ' + GT_MARK_ + taskId", "notes: 'From VERA'")],
  ["a Google failure loses the reply", swapIn(["GoogleTasks.js"], "    return { warning: 'Saved in VERA; Google Tasks said: ' + err.message };", "    return {};")],
  ["ticking in VERA leaves Google open", swapIn(["WebApp.js"], "  if (gtRef && !opts.fromGoogle) { const gp = gtCompleteRef_(gtRef); if (gp) linkWarn = 'Done in VERA; Google Tasks said: ' + gp; }", "")],
  ["the next repeat has no Google copy", swapIn(["WebApp.js"], "  if (gtRef && newRow) { const gm = gtMirror_(sheet, newRow, newId, taskText, nextDateStr, gtRef.listId); if (gm.warning) linkWarn = gm.warning; }", "")],
  ["ticked in Google never reaches VERA", swapIn(["GoogleTasks.js"], "      if (g && g.status === 'completed') { webCompleteTask_(t.id, { fromGoogle: true }); done++; }", "")],
  ["ticked in Google is patched again", swapIn(["GoogleTasks.js"], "webCompleteTask_(t.id, { fromGoogle: true })", "webCompleteTask_(t.id)")],
  ["deleting leaves the Google copy", swapIn(["WebApp.js"], "  if (gtRef) { const gp = gtRemoveRef_(gtRef); if (gp) warn = (warn ? warn + ' ' : '') + 'Google Tasks said: ' + gp; }", "")],
  ["VERA’s copies show twice", swapIn(["WebApp.js"], "      if (String(t.notes || '').indexOf('VERA task:') !== -1) return;   // VERA's own copy (#313): it's already in Tasks\n", "")],
  ["the event isn’t marked ✦", swapIn(["TaskCalendar.js"], "title: veraTitle_('✅ ' + String(t.text || '').trim())", "title: '✅ ' + String(t.text || '').trim()")],
  ["a done task keeps its event", swapIn(["TaskCalendar.js"], "  var open = String(t.status || 'Open').trim() === 'Open';", "  var open = true;")],
  ["an edit doesn’t move the event", swapIn(["TaskCalendar.js"], "      if (ev.getTitle() === want.title && when) { tkCalRecolor_(ev); return { calendar: 'kept', calendarName: cal.getName() }; }", "      { tkCalRecolor_(ev); return { calendar: 'kept', calendarName: cal.getName() }; }")],
  ["Off leaves the event", swapIn(["TaskCalendar.js"], "      if (ev) { try { ev.deleteEvent(); } catch (e) { Logger.log('tkCalSync_ delete: ' + e.message); } }", "")],
  ["the next repeat isn’t on the calendar", swapIn(["WebApp.js"], "  if (onCal && newRow) { const cr = tkCalSet_(sheet, newRow, true); if (cr.warning) linkWarn = (linkWarn ? linkWarn + ' ' : '') + tkCalWords_(cr); }", "")],
  ["no due date says nothing", swapIn(["WebApp.js"], " else if (!dueDate) warns.push('Show on Joint Chaos is on, but it needs a due date to go on the calendar.');", "")],
  ["the nightly doesn’t repair", swapIn(["TaskCalendar.js"], "    var res = tkCalSync_(sheet, i + 2);\n", "    var res = { calendar: 'none' };\n")],
  ["an upkeep job’s switch doesn’t carry", swapIn(["HomeUpkeep.js"], "  var want = tkOn_(c['On Calendar']);", "  var want = false;")],
  ["the nightly skips the syncs", swapIn(["NightlyRunner.js"], "    S('tkCalSyncAll_', 1, function() { return tkCalSyncAll_(); }),         // TaskCalendar.js (#297): tasks on Joint Chaos\n", "")],
];
const T = 'test_task_links.js';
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
