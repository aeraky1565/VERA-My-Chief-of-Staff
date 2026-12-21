// Negative controls for test_flightsources.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_flightsources_out');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const S = ['Neighborhood.js'], FULL = ['docs/app.js', 'docs/index.html'], ALL = FULL.concat(['docs/dashboard-lite.html']);
const M = ['Movement.js'], W = ['WebApp.js'], LT = ['docs/dashboard-lite.html'], BOTH = FULL.concat(LT);
const F = ['FlightStatus.js'];
const CONTROLS = [
  ["en-route isn't active", swapIn(F, "status: st === 'en-route' ? 'active' : st,", "status: st,")],
  ["no delay from Airlabs", swapIn(F, "delay_min: Number(r.dep_delayed || r.delayed || 0) || 0,", "delay_min: 0,")],
  ["another day's flight counts", swapIn(F, "  if (flightDate && r.dep_time && String(r.dep_time).slice(0, 10) !== flightDate) return { none: true };   // the next one, not this one\n", "")],
  ["not found is an error", swapIn(F, "  if (err && /not[ _]?found|no[ _]data/i.test(what)) return { none: true };\n", "")],
  ["aviationstack first", swapIn(F, "  if (ready.airlabs) { var a = fetchAirlabsStatus_(flightIata, flightDate); if (a) return a; }\n  if (ready.aviationstack) { var b = fetchAviationstackStatus_(flightIata, flightDate); if (b) { b.source = 'aviationstack'; return b; } }",
    "  if (ready.aviationstack) { var b = fetchAviationstackStatus_(flightIata, flightDate); if (b) { b.source = 'aviationstack'; return b; } }\n  if (ready.airlabs) { var a = fetchAirlabsStatus_(flightIata, flightDate); if (a) return a; }")],
  ["no fallback", swapIn(F, "  if (ready.aviationstack) { var b = fetchAviationstackStatus_(flightIata, flightDate); if (b) { b.source = 'aviationstack'; return b; } }\n  return null;", "  return null;")],
  ["a paused Airlabs is still asked", swapIn(F, "return { airlabs: !!getAirlabsKey_() && !isAirlabsPaused_() && alUsed_() < alBudget_(cfg),", "return { airlabs: !!getAirlabsKey_() && alUsed_() < alBudget_(cfg),")],
  ["Airlabs' budget ignored", swapIn(F, "return { airlabs: !!getAirlabsKey_() && !isAirlabsPaused_() && alUsed_() < alBudget_(cfg),", "return { airlabs: !!getAirlabsKey_() && !isAirlabsPaused_(),")],
  ["the setting ignored", swapIn(F, "  var n = parseInt(String((cfg || {})['flight_status_airlabs_budget'] || '').trim(), 10);\n  return n > 0 ? n : AL_BUDGET_DEFAULT_;", "  return AL_BUDGET_DEFAULT_;")],
  ["Airlabs counted against aviationstack", swapIn(F, "    try { alCountCall_(alBudget_(getConfigValues())); } catch (cntErr) {}", "    try { asCountCall_(asBudget_(getConfigValues())); } catch (cntErr) {}")],
  ["a used month doesn't pause Airlabs", swapIn(F, "        PropertiesService.getScriptProperties().setProperty(AL_BACKOFF_KEY_, String(until));", "")],
  ["the poller still waits on aviationstack alone", swapIn(F, "  if (!ready.airlabs && !ready.aviationstack) {", "  if (!ready.aviationstack) {")],
  ["every 3 hours in the last 2", swapIn(F, "  if (minutesUntilDep >= 0)  return 30;    // last 2h    → every 30 min", "  if (minutesUntilDep >= 0)  return 180;")],
  ["a new band has to wait", swapIn(F, "  if (flightPhase_(then) < flightPhase_(minutesUntilDep)) return since < (gapMin || 0);\n", "")],
  ["the 6-hour window is back", swapIn(F, "var FLIGHT_WINDOW_MIN_      = 1440;", "var FLIGHT_WINDOW_MIN_      = 360; ")],
  ["nothing after departure", swapIn(F, "  return minutesUntilDep >= -FLIGHT_AFTER_MIN_ && minutesUntilDep <= FLIGHT_WINDOW_MIN_;", "  return minutesUntilDep >= 0 && minutesUntilDep <= FLIGHT_WINDOW_MIN_;")],
  ["no Airlabs budget setting", swapIn(['Features.js'], "      { c: 'flight_status_airlabs_budget', l: 'Airlabs lookups a month', type: 'num', def: '1000', u: 'lookups' },\n", "")],
  ["the Tests page shows aviationstack only", swapIn(['TestsPage.js'], "['flights', 'Flight status', ['airlabs', 'aviationstack'], 'conn']", "['flights', 'Flight status', ['aviationstack'], 'conn']")],
  ["the stamp ignores Airlabs", swapIn(F, "  var health = getApiHealth_('airlabs');\n  if (!health || !health.lastError) health = getApiHealth_('aviationstack');", "  var health = getApiHealth_('aviationstack');")],
];
const T = 'test_flightsources.js';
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
