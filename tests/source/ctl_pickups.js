// Negative controls for test_pickups.js: revert ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_pickups');
const FILES = fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js'));
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.replace(from, () => to); };
const P = 'Pickups.js', F = 'FlightStatus.js', W = 'WebApp.js', C = 'Chat.js', A = 'docs/app.js';
const CONTROLS = [
  ['no time for bags', b => ({ [P]: swap(b[P], "var outBy = pkAdd_(lands, intl ? PK_CUSTOMS_MIN_ : PK_BAGS_MIN_);", "var outBy = lands;") })],
  ['customs ignored', b => ({ [P]: swap(b[P], "intl ? PK_CUSTOMS_MIN_ : PK_BAGS_MIN_", "PK_BAGS_MIN_") })],
  ['scheduled time preferred over the estimate', b => ({ [P]: swap(b[P], "st.arr_actual || st.arr_estimated || st.arr_scheduled", "st.arr_scheduled || st.arr_estimated") })],
  ['leave time guessed with no drive', b => ({ [P]: swap(b[P], "leave: drive != null ? pkAdd_(outBy, -drive) : ''", "leave: pkAdd_(outBy, -(drive || 0))") })],
  ['Ahmed’s own trips picked up', b => ({ [P]: swap(b[P], "function pkIsPickupTrip_(traveler) { return /^victoria$/i.test(pkText_(traveler)); }", "function pkIsPickupTrip_(traveler) { return !!pkText_(traveler); }") })],
  ['her first flight, not her last', b => ({ [P]: swap(b[P], ".sort(function(a, b) { return b.dep - a.dep; });", ".sort(function(a, b) { return a.dep - b.dep; });") })],
  ['found again after a stop', b => ({ [P]: swap(b[P], "if (!flight || (known || []).some(function(p) { return p.flight === flight && p.date === f.date; })) return;", "if (!flight || (known || []).some(function(p) { return p.flight === flight && p.date === f.date && !p.stopped; })) return;") })],
  ['looked up every tick today', b => ({ [P]: swap(b[P], "if (p.date === today) return since >= 30 * 60000;", "if (p.date === today) return true;") })],
  ['looked up after landing', b => ({ [P]: swap(b[P], "      if (String(st.status || '').toLowerCase() === 'landed') p.done = true;\n", "") })],
  ['small moves announced', b => ({ [P]: swap(b[P], "Math.abs(d) >= PK_MOVE_MIN_", "Math.abs(d) >= 1") })],
  ['told the day before', b => ({ [P]: swap(b[P], "  if (!today || !cur) return '';", "  if (!cur) return '';") })],
  ['cancelled said every time', b => ({ [P]: swap(b[P], "if (st === 'cancelled' && prevSaid.said !== 'cancelled')", "if (st === 'cancelled')") })],
  ['Victoria never emailed', b => ({ [P]: swap(b[P], "      if (to && sendVeraEmail_(to,", "      if (false && sendVeraEmail_(to,") })],
  ['a placeholder Slack id used', b => ({ [P]: swap(b[P], "if (vid && !/^PASTE_/i.test(vid))", "if (vid)") })],
  ['the event never moves', b => ({ [P]: swap(b[P], "      if (timed) ev.setTime(start, end);", "      if (false) ev.setTime(start, end);") })],
  ['stop leaves the event', b => ({ [P]: swap(b[P], "  p.stopped = true;\n  pkDropEvent_(p);", "  p.stopped = true;") })],
  ['duplicates allowed', b => ({ [P]: swap(b[P], "  if (list.some(function(p) { return p.flight === flight && p.date === date && !p.stopped; })) return", "  if (false) return") })],
  ['the trigger doesn’t run it', b => ({ [F]: swap(b[F], "if (typeof pkTick_ === 'function') pkTick_();", "") })],
  ['no arrival airport from Airlabs', b => ({ [F]: swap(b[F], "arr_iata: r.arr_iata || '', ", "") })],
  ['the add route missing', b => ({ [W]: swap(b[W], "      case 'pickup_add':        return jsonOut_(webPickupAdd_(e.parameter));", "") })],
  ['Chat can’t add one', b => ({ [C]: swap(b[C], "      else if (type === 'add_pickup') {", "      else if (type === 'add_pickup_x') {") })],
  ['no Pickups tab', b => ({ [A]: swap(b[A], ",sub==='pickups'&&React.createElement(PickupsView,{apiUrl:apiUrl,apiToken:apiToken})", "") })],
  ['the screen line drops the leave time', b => ({ [A]: swap(b[A], "if(p.leave&&p.status!=='landed')bits.push", "if(false)bits.push") })],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_pickups.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
