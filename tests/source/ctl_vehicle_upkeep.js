// Negative controls for test_vehicle_upkeep.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_vehicle_upkeep');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const S = ['Neighborhood.js'], FULL = ['docs/app.js', 'docs/index.html'], ALL = FULL.concat(['docs/dashboard-lite.html']);
const CONTROLS = [
  ["miles never make it due", swapIn(["VehicleUpkeep.js"], "  if ((days != null && days <= 0) || (left != null && left <= 0)) status = 'due';", "  if (days != null && days <= 0) status = 'due';")],
  ["soon is 30 days", swapIn(["VehicleUpkeep.js"], "var VU_SOON_DAYS_ = 14, VU_SOON_MILES_ = 500;", "var VU_SOON_DAYS_ = 30, VU_SOON_MILES_ = 500;")],
  ["the month’s end runs over", swapIn(["VehicleUpkeep.js"], "  d.setUTCDate(Math.min(p[2], last));", "  d.setUTCDate(p[2]);")],
  ["miles-only jobs always get a Task", swapIn(["VehicleUpkeep.js"], "  if (st.nextMiles && curMiles && st.nextMiles - curMiles <= VU_SOON_MILES_) return today;", "  if (st.nextMiles) return today;")],
  ["the Task has no note", swapIn(["VehicleUpkeep.js"], "(j.note ? j.note + ' · ' : '') + VU_TAG_ + j.id", "VU_TAG_ + j.id")],
  ["Tasks double", swapIn(["VehicleUpkeep.js"], "    if (!j.active || !car || have[j.id]) return;", "    if (!j.active || !car) return;")],
  ["a ticked Task logs nothing", swapIn(["VehicleUpkeep.js"], "    if (when > (j.lastDone || '')) { vuMarkDone_(j, when, (cars[j.vehicle] || {}).miles || 0, null); out.logged++; }", "")],
  ["a stopped job keeps its Task", swapIn(["VehicleUpkeep.js"], "var due = j2 && j2.active && car ? vuTaskDue_", "var due = j2 && car ? vuTaskDue_")],
  ["the oil change leaves the car alone", swapIn(["VehicleUpkeep.js"], "  if (kind === 'oil') { fields['Last Oil Change Date'] = date; if (miles) fields['Last Oil Change Mileage'] = miles; }\n", "")],
  ["lower miles overwrite the car", swapIn(["VehicleUpkeep.js"], "  if (miles && miles > car.miles) {", "  if (miles) {")],
  ["repeat it makes no job", swapIn(["VehicleUpkeep.js"], "  if (!j && (b.repeat === true || String(b.repeat) === 'true')) {", "  if (false) {")],
  ["Undo leaves the job moved", swapIn(["VehicleUpkeep.js"], "    if (j) { var sh = vuJobsSheet_(); sh.getRange(j.row, 7).setValue(x.prevDone || ''); sh.getRange(j.row, 8).setValue(x.prevMiles || ''); }", "")],
  ["Undo leaves the car changed", swapIn(["VehicleUpkeep.js"], "  if (x.prevCar && typeof _vehicleSetFields_ === 'function') {", "  if (false) {")],
  ["future visits allowed", swapIn(["VehicleUpkeep.js"], "  if (date > today) return { ok: false, error: 'A visit can’t be in the future.' };\n", "")],
  ["no cost in the reply", swapIn(["VehicleUpkeep.js"], "(cost ? ' · $' + cost.toFixed(2).replace(/\\.00$/, '') : '')", "''")],
  ["the card has no Upkeep", swapIn(["docs/app.js", "docs/index.html", "docs/dashboard-lite.html"], "      h(VhUpkeep,{v:v,apiUrl:props.apiUrl,apiToken:props.apiToken,onChanged:props.onChanged}),\n", "")],
  ["Done… sends no job", swapIn(["docs/app.js", "docs/index.html", "docs/dashboard-lite.html"], "return send({action:'vehicle_upkeep_log',vehicleId:id,jobId:f.jobId,", "return send({action:'vehicle_upkeep_log',vehicleId:id,")],
  ["repeat with no cadence saves", swapIn(["docs/app.js", "docs/index.html", "docs/dashboard-lite.html"], "(f.log||f.repeat)&&(!f.repeat||f.months||f.everyMiles)", "(f.log||f.repeat)")],
  ["no Undo", swapIn(["docs/app.js", "docs/index.html", "docs/dashboard-lite.html"], "msg.logId&&h('button',{type:'button',className:'vh-up-undo'", "false&&h('button',{type:'button',className:'vh-up-undo'")],
  ["lite’s card drifts", swapIn(["docs/dashboard-lite.html"], "var VH_KINDS=[['oil','Oil change'],['service','Service'],['wash','Car wash']", "var VH_KINDS=[['oil','Oil'],['service','Service'],['wash','Car wash']")],
  ["ticking a car Task does nothing", swapIn(["WebApp.js"], "  if (typeof vuSyncTasks_ === 'function' && notes.indexOf('VERA car upkeep:') !== -1) {", "  if (false) {")],
];
const T = 'test_vehicle_upkeep.js';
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
