// Negative controls for test_morningaway.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_morningaway_out');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const MAIN = ['Co' + 'de.js'];
const CONTROLS = [
  ["the away edition records no delivery", swapIn(MAIN, "      try { recordHeartbeat_('delivery:morning_briefing'); } catch (hbAwayErr) {}\n", "")],
  ["the start marker comes after the briefing", swapIn(MAIN, "    try { PropertiesService.getScriptProperties().setProperty('LAST_MORNING_START', new Date(mStart0).toISOString()); } catch (startErr) { Logger.log('LAST_MORNING_START (non-fatal): ' + startErr.message); }\n", "")],
  ["no breadcrumb in the travel-day briefing", swapIn(MAIN, "    morningCrumb_('checkAndSendTravelDayBriefings_', mStart0);\n", "")],
  ["no breadcrumb in the away edition", swapIn(MAIN, "      morningCrumb_('sendAwayEditionEmail_', mStart0);\n", "")],
  ["the old voting message", swapIn(['Voting.js'], "'No key: add GOOGLE_CIVIC_KEY in Settings › API keys, or a Google Maps key.'", "'Add GOOGLE_CIVIC_KEY in Script Properties.'")],
];
const T = 'test_morningaway.js';
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', [T], { cwd: __dirname, encoding: 'utf8', timeout: 120000, env: Object.assign({}, process.env, { VERA_ROOT: OUT, VERA_CTL_FAST: '1' }) });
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
