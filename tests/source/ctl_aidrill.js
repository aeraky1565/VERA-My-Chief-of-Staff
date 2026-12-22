// Negative controls for test_aidrill.js: revert ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_aidrill');
const FILES = fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js'));
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.replace(from, () => to); };
const D = 'AiDrill.js', G = 'AiGateway.js', W = 'WebApp.js', N = 'NightlyRunner.js', F = 'FlagsTasks.js', A = 'docs/app.js';
const CONTROLS = [
  ['the 1st Tuesday', b => ({ [D]: swap(b[D], "  return adAdd_(first, off + 7);", "  return adAdd_(first, off);") })],
  ['the 1st counts as quiet', b => ({ [D]: swap(b[D], "  if (String(iso).slice(8, 10) === '01') return { ok: false, why: 'it’s the 1st' };\n", "") })],
  ['trips ignored', b => ({ [D]: swap(b[D], "t.startDate <= iso && iso <= t.endDate", "false") })],
  ['away ignored', b => ({ [D]: swap(b[D], "  if (a.on && (a.until ? iso <= a.until : iso === ctx.today)) return { ok: false, why: 'you’re away' };\n", "") })],
  ['a drill while AI is already off', b => ({ [D]: swap(b[D], "  if (!s || (aiMode || 'on') !== 'on') return false;", "  if (!s) return false;") })],
  ['the busy Tuesday picked anyway', b => ({ [D]: swap(b[D], "  if (quietFn(t)) return t;", "  return t;") })],
  ['the window only one week', b => ({ [D]: swap(b[D], "  for (var i = 0; i < 14; i++) {", "  for (var i = 0; i < 7; i++) {") })],
  ['not random', b => ({ [D]: swap(b[D], "  return pool[Math.min(pool.length - 1, Math.floor((rand ? rand() : Math.random()) * pool.length))];", "  return pool[0];") })],
  ['runs twice a month', b => ({ [D]: swap(b[D], " && s.ranMonth !== s.month && !!quietToday;", " && !!quietToday;") })],
  ['no night-before check', b => ({ [D]: swap(b[D], "(night === tomorrow || night === today || s.ask) && ", "(night === today || s.ask) && ") })],
  ['nudge on the 15th', b => ({ [D]: swap(b[D], "var AD_NUDGE_DAY_ = 20;", "var AD_NUDGE_DAY_ = 15;") })],
  ['never overdue', b => ({ [D]: swap(b[D], "var AD_OVERDUE_DAY_ = 24;", "var AD_OVERDUE_DAY_ = 32;") })],
  ['December nudged as missed', b => ({ [D]: swap(b[D], "  if (month < AD_START_MONTH_ || s.month !== month", "  if (s.month !== month") })],
  ['no upcoming night on the card', b => ({ [D]: swap(b[D], "  if (night && !ran) return null;", "  return null;") })],
  ['the card names the wrong planning day', b => ({ [D]: swap(b[D], "planned: adLabel_(next + '-01').replace(", "planned: adLabel_(t).replace(") })],
  ['nudges after you picked', b => ({ [D]: swap(b[D], " && !(s.picked && s.picked >= today)) {", ") {") })],
  ['no broke flag', b => ({ [D]: swap(b[D], "  if (L && !L.ok && s.brokeOpen) {", "  if (false) {") })],
  ['a passing re-test keeps the flag', b => ({ [D]: swap(b[D], "    s.brokeOpen = !r.ok;", "    s.brokeOpen = s.brokeOpen || !r.ok;") })],
  ['paused counted as ran', b => ({ [D]: swap(b[D], "(ready(f) ? ran : paused).push(f.n);", "ran.push(f.n);") })],
  ['cut-off steps not reported', b => ({ [D]: swap(b[D], ".concat((killed || []).map(function(k) { return k + ' — cut off'; }))", "") })],
  ['no Slack report', b => ({ [D]: swap(b[D], "    try { sendSlackLog_(text); } catch (e) {}\n", "") })],
  ['the flag waits for tomorrow', b => ({ [D]: swap(b[D], "    adSyncFlags_(s, today, adCtx_(today));\n  } catch (e) { Logger.log('adFinish_", "  } catch (e) { Logger.log('adFinish_") })],
  ['hits lost between parts', b => ({ [D]: swap(b[D], "m[k] = (m[k] || 0) + AI_DRILL_HITS_[k];", "m[k] = AI_DRILL_HITS_[k];") })],
  ['past nights accepted', b => ({ [D]: swap(b[D], "  if (date < today) return { ok: false, error: 'Pick tonight or a night ahead.' };\n", "") })],
  ['not owner only', b => ({ [D]: swap(b[D], "function adGuard_() { return typeof peopleOwnerOnly_ === 'function' ? peopleOwnerOnly_() : null; }", "function adGuard_() { return null; }") })],
  ['the gateway ignores the drill', b => ({ [G]: swap(b[G], "  if (typeof AI_DRILL_ON_ !== 'undefined' && AI_DRILL_ON_) s.mode = 'off';", "") })],
  ['no-AI calls not counted', b => ({ [G]: swap(b[G], "    if (typeof AI_DRILL_ON_ !== 'undefined' && AI_DRILL_ON_ && typeof adNoteHit_ === 'function') adNoteHit_(task);   // #267", "") })],
  ['later parts keep AI', b => ({ [N]: swap(b[N], "AI_DRILL_ON_ = !!st.drill;", "AI_DRILL_ON_ = st.part === 1 && !!st.drill;") })],
  ['no report at the end', b => ({ [N]: swap(b[N], "  if (st.drill && typeof adFinish_ === 'function') adFinish_(st);", "") })],
  ['not run nightly', b => ({ [N]: swap(b[N], "    S('adNightly_', 3, function() { adNightly_(); }),", "") })],
  ['the route missing', b => ({ [W]: swap(b[W], "      case 'ai_drill_tonight':  return jsonOut_(webAiDrillTonight_());", "") })],
  ['no card info on flags', b => ({ [W]: swap(b[W], "if (di) f.aiDrill = di;", "") })],
  ['no prefix line', b => ({ [F]: swap(b[F], "  { prefix: 'AIDRILL|',", "  { prefix: 'AIDRILLX|',") })],
  ['no re-test button', b => ({ [A]: swap(b[A], "\"Fixed: re-test tonight\"),", "\"Re-test\"),") })],
  ['the card is silent on save', b => ({ [A]: swap(b[A], "sfSay_({msg:d.message||'✓ Saved'});", "") })],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_aidrill.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
