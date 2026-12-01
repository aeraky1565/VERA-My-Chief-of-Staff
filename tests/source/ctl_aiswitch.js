// Negative controls for test_aiswitch.js: break ONE rule of switching AI modes (AiSwitch.js) and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_aiswitch');
const W = 'AiSwitch.js', GW = 'AiGateway.js', WEB = 'WebApp.js';
const FILES = [W, GW, WEB];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.split(from).join(to); };
const T = 'test_aiswitch.js';
const CONTROLS = [
  ['no typed word needed', W, "  if (String((b && b.typed) || '').trim().toUpperCase() !== sw.word) return", "  if (false) return"],
  ['the gateway skips the switch check', GW, "  var sw = typeof aiSwitchSet_ === 'function' ? aiSwitchSet_(b, ch, aiSettings_()) : null; if (sw) return sw;", ""],
  ['a new primary isn’t a switch', W, "  if ('ai_primary' in changes && String(changes.ai_primary) !== s.primary) {", "  if (false) {"],
  ['a cut-off run counts as running', W, "runs[0].status === 'Running' && now - runs[0].started < AI_SWITCH_RUN_MS_ && now >= runs[0].started", "runs[0].status === 'Running'"],
  ['nothing is ever due soon', W, "    if (next - now <= AI_SWITCH_SOON_MS_ && next >= now - 60 * 1000) soon.push(", "    if (false) soon.push("],
  ['guessed from two runs', W, "    if (runs.length < 3) return;", "    if (runs.length < 2) return;"],
  ['"after" ignored', W, "  if (b && b.when === 'after') {", "  if (false) {"],
  ['the trigger never waits', W, "  return !(busy.running.length || busy.soon.length);", "  return true;"],
  ['no 30-minute limit', W, "  if (now >= pending.until) return true;", ""],
  ['the trigger isn’t re-armed while waiting', W, "  if (!aiPendingReady_(p, aiBusy_(), Date.now())) { aiArmPending_(); return; }", "  if (!aiPendingReady_(p, aiBusy_(), Date.now())) { return; }"],
  ['the trigger left behind', W, "  aiDisarmPending_();\n  aiDoSwitch_(p.changes, { from: p.from, to: p.to }, 'after');", "  aiDoSwitch_(p.changes, { from: p.from, to: p.to }, 'after');"],
  ['not announced', W, "  try { sendSlackLog_('🧠 ' + text); } catch (e) {}", ""],
  ['no System Log entry', W, "  try { veraLog_('aiSwitch', 'System', 'OK', text); } catch (e) {}", ""],
  ['Undo never expires', W, "  if (!l || l.undone || now - l.at >= AI_SWITCH_UNDO_MS_) return", "  if (!l || l.undone) return"],
  ['Undo works twice', W, "  l.undone = true; aiSwitchSave_(st);", "  aiSwitchSave_(st);"],
  ['a switch now leaves the queued one', W, "  aiDisarmPending_();\n  aiDoSwitch_(ch, sw, 'now');", "  aiDoSwitch_(ch, sw, 'now');"],
  ['undo open to anyone', W, "function webAiSwitchUndo_() {\n  var no = peopleOwnerOnly_(); if (no) return no;", "function webAiSwitchUndo_() {"],
  ['no busy route', WEB, "case 'ai_busy':", "case 'ai_busy_old':"],
].map(c => [c[0], b => ({ [c[1]]: swap(b[c[1]], c[2], c[3]) })]);
let allBit = true;
CONTROLS.forEach(function(c) {
  const name = c[0];
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch;
  try { patch = c[1](BASE); }
  catch (e) { console.log('\n=== CONTROL: ' + name); console.log('  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch), changed = [];
  fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { const dest = path.join(OUT, f); fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, fs.readFileSync(path.join(SRC_DIR, f))); });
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
