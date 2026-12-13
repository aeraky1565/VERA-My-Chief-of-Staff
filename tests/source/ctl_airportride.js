// Negative controls for test_airportride.js: break ONE rule of the drive-or-Uber advice and confirm
// the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_airportride');
const FILES = ['AirportRide.js', 'WebApp.js', 'NightlyRunner.js', 'Settings.js', 'FlagsTasks.js', 'Chat.js', 'docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html', 'docs/react.min.js', 'docs/react-dom.min.js'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => {
  if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70));
  return src.split(from).join(to);
};
const T = 'test_airportride.js';
const CONTROLS = [
  ["break-even ignores Uber Cash", "AirportRide.js", "Math.floor((park + (o.cash || 0)) / 2)", "Math.floor(park / 2)"],
  ["Uber Cash not taken off", "AirportRide.js", "uber = arRound_(uberList - cashUsed)", "uber = arRound_(uberList)"],
  ["rides from the old address counted", "AirportRide.js", "arText_(r.date) >= (since || AR_SINCE_DEFAULT_) && arNum_(r.fare) > 0", "arNum_(r.fare) > 0"],
  ["a lean overrides a clear answer", "AirportRide.js", "  if (gap < AR_CLOSE_) verdict =", "  if (true) verdict ="],
  ["late landing not priced higher", "AirportRide.js", "each * (late ? AR_LATE_ : 1)", "each"],
  ["out and back through different airports", "AirportRide.js", "if (!from || from !== to || hs.indexOf(from) === -1) return null;", "if (!from || hs.indexOf(from) === -1) return null;"],
  ["reserve flag stays after the confirmation", "AirportRide.js", "if (parking && !t.res && today >= by)", "if (parking && today >= by)"],
  ["no XL for two", "AirportRide.js", "o.fare.each * (xl ? AR_XL_ : 1)", "o.fare.each"],
  ["nightly step dropped", "NightlyRunner.js", "    S('checkAirportRide_', 3, function() { checkAirportRide_(); }),", ""],
].map(c => [c[0], b => ({ [c[1]]: swap(b[c[1]], c[2], c[3]) }), T]).concat([
  // The "where you parked" box: only when you leave the car at the airport, or a spot is saved (not a road trip).
  ["the parking box on every trip's first and last day again", b => { const from = "  if(!ar.spot&&!(parking&&(isOut||isBack||edge)))return null;", to = "  if(!ar.spot&&!(parking&&(isOut||isBack))&&!edge)return null;";
    return { 'docs/app.js': swap(b['docs/app.js'], from, to), 'docs/index.html': swap(b['docs/index.html'], from, to), 'docs/dashboard-lite.html': swap(b['docs/dashboard-lite.html'], from, to) }; }, 'test_airportride_ui.js'],
]);

const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
let allBit = true;
CONTROLS.forEach(function(c) {
  const name = c[0], test = c[2];
  if (/_ui\.js$/.test(test) && !HAS_BROWSER) { console.log('\n=== CONTROL: ' + name + '  (skipped: no browser here)'); return; }
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch;
  try { patch = c[1](BASE); }
  catch (e) { console.log('\n=== CONTROL: ' + name); console.log('  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  const changed = [];
  Object.keys(files).forEach(f => {
    if (files[f] !== BASE[f]) changed.push(f);
    const dest = path.join(OUT, f);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, files[f]);
  });
  const env = Object.assign({}, process.env, { VERA_ROOT: OUT });
  const r = cp.spawnSync('node', [test], { cwd: __dirname, encoding: 'utf8', env });
  const out = (r.stdout || '') + (r.stderr || '');
  const fails = (out.match(/^  FAIL .*$/gm) || []).map(s => s.replace(/^  FAIL /, '').trim().split('  — ')[0]);
  const crashed = r.status !== 0 && fails.length === 0;
  console.log('\n=== CONTROL: ' + name + '  (' + test + ')');
  if (!changed.length) { console.log('  !! MUTATION DID NOT APPLY — vacuous'); allBit = false; return; }
  if (crashed)         { console.log('  !! CRASHED with no clean assertion failure'); console.log(out.split('\n').slice(-6).join('\n')); allBit = false; return; }
  if (!fails.length)   { console.log('  !! NOTHING BIT (patched: ' + changed.join(', ') + ')'); allBit = false; return; }
  console.log('  ' + fails.length + ' bit:');
  fails.slice(0, 3).forEach(f => console.log('    - ' + f));
  if (fails.length > 3) console.log('    … and ' + (fails.length - 3) + ' more');
});

fs.rmSync(OUT, { recursive: true, force: true });
console.log('\n' + (allBit ? 'ALL CONTROLS BIT' : 'SOME CONTROLS DID NOT BITE'));
process.exit(allBit ? 0 : 1);
