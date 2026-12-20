// Negative controls for test_ramadan.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_ramadan_out');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const S = ['Neighborhood.js'], FULL = ['docs/app.js', 'docs/index.html'], ALL = FULL.concat(['docs/dashboard-lite.html']);
const R = ['Ramadan.js'], LT = ['docs/dashboard-lite.html'], BOTH = FULL.concat(LT), CO = ['Co' + 'de.js'];
const CONTROLS = [
  ["Ramadan is 29 days", swapIn(R, "var RM_DAYS_ = 30;", "var RM_DAYS_ = 29;")],
  ["off doesn’t turn it off", swapIn(R, "  if (!rmSettings_(cfg).on) return null;\n  var p = rmPeriods_", "  var p = rmPeriods_")],
  ["a shift is ignored", swapIn(R, "start = rmAdd_(s, shift);", "start = s;")],
  ["a shift has no limit", swapIn(R, "rmNum_((cfg || {})['ramadan_shift_' + y], 0, -2, 2)", "rmNum_((cfg || {})['ramadan_shift_' + y], 0, -9, 9)")],
  ["not ISNA", swapIn(R, "?method=2&address=", "?method=3&address=")],
  ["a month is fetched every time", swapIn(R, "if (kept && Object.keys(kept).length) return kept;", "")],
  ["the trip’s city is ignored", swapIn(R, "return stay || rmText_((cfg || {}).weather_location);", "return rmText_((cfg || {}).weather_location);")],
  ["quiet runs a minute long", swapIn(R, "minute < m + s.quietAfter", "minute <= m + s.quietAfter")],
  ["sessions aren’t on a 5-minute mark", swapIn(R, "Math.ceil((m + s.gymAfter) / 5) * 5", "m + s.gymAfter")],
  ["Victoria’s plans move too", swapIn(R, "return who === 'Both' ? s.fasting.length > 0 : s.fasting.indexOf(who) !== -1;", "return true;")],
  ["the calendar twice", swapIn(R, "    if (was && was.start === p.start) return;\n", "")],
  ["more than a year ahead", swapIn(R, "p.start <= rmAdd_(iso, 365)", "true")],
  ["a shift leaves the old events", swapIn(R, "try { var ev = id && cal.getEventById(id); if (ev) ev.deleteEvent(); } catch (e) {}", "")],
  ["Zakat a day early", swapIn(R, "iso >= rmAdd_(p.eid, -8)", "iso >= rmAdd_(p.eid, -9)")],
  ["Zakat’s Task twice", swapIn(R, "if (!rows.some(function(r) { return String(r[6] || '').indexOf(RM_TASK_TAG_ + z.year) !== -1; })) {", "if (true) {")],
  ["Victoria logs the Zakat", swapIn(R, "  if (!rmIsOwner_()) return { ok: false, error: 'Only Ahmed logs the Zakat.' };\n", "")],
  ["Paid it leaves the Task open", swapIn(R, "tasks.getRange(i + 2, 5).setValue('Done');", "")],
  ["the email doesn’t get it", swapIn(CO, "ramadan: (function() { try { return typeof rmEmailBox_", "ramadanX: (function() { try { return typeof rmEmailBox_")],
  ["no plain-text lines", swapIn(['MorningEmail.js'], "'🌙 RAMADAN · DAY '", "'RAMADAN DAY '")],
  ["Slack isn’t quiet at iftar", swapIn(['Notify.js'], " || (typeof rmQuietNow_ === 'function' && rmQuietNow_(now))", "")],
  ["sessions don’t move", swapIn(['Movement.js'], "time: rt || s.time", "time: s.time")],
  ["no nightly step", swapIn(['NightlyRunner.js'], "    S('rmNightly_', 1, function() { return rmNightly_(); }),", "")],
  ["no countdown", swapIn(BOTH, "until&&h('small',null,until)", "null")],
  ["Victoria can move the dates", swapIn(BOTH, "d.owner&&h('div',{className:'rm-shift'}", "h('div',{className:'rm-shift'}")],
  ["the card shows outside Ramadan", swapIn(BOTH, "if(!d||!d.on)return null;", "if(!d)return null;")],
  ["no Ramadan line on the meal board", swapIn(BOTH, "wk.ramadan&&wk.ramadan[iso]?h('div',{className:'mb-ram'}", "false?h('div',{className:'mb-ram'}")],
  ["not on the full Home", swapIn(FULL, ",React.createElement(RamadanCard,{apiUrl:apiUrl,apiToken:apiToken})", "")],
  ["lite’s card drifts", swapIn(LT, "' · ISNA times.'", "' · ISNA.'")],
];
const T = 'test_ramadan.js';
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
