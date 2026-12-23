// Negative controls for test_appttitles.js: revert ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_appttitles');
const FILES = fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js'));
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.replace(from, () => to); };
const T = 'ApptTitles.js', H = 'HealthTracker.js', W = 'WebApp.js', N = 'NightlyRunner.js', A = 'docs/app.js';
const CONTROLS = [
  ['car and pet titles caught', b => ({ [T]: swap(b[T], "  if (AT_SKIP_RE_.test(t) || !AT_CATCH_RE_.test(t)) return null;", "  if (!AT_CATCH_RE_.test(t)) return null;") })],
  ['standard titles flagged again', b => ({ [T]: swap(b[T], "  if (!t || /^dr:/i.test(t)) return null;", "  if (!t) return null;") })],
  ['the DR tag kept in the name', b => ({ [T]: swap(b[T], "  what = what.replace(/^DR\\b\\.?\\s*/, '').trim();\n", '') })],
  ['the person ignored', b => ({ [T]: swap(b[T], "function atWho_(title) { return /(^|[^a-z])(victoria|vic)(?=$|[^a-z])/i.test(title) ? 'Victoria' : 'Ahmed'; }", "function atWho_(title) { return 'Ahmed'; }") })],
  ['past visits flagged too', b => ({ [T]: swap(b[T], "try { evs = cal.getEvents(now, end); }", "try { evs = cal.getEvents(new Date(0), end); }") })],
  ['skipped calendars read', b => ({ [T]: swap(b[T], "  return CalendarApp.getAllCalendars().filter(function(c) { return skip.indexOf(c.getName().toLowerCase()) === -1; });", "  return CalendarApp.getAllCalendars();") })],
  ['Not a doctor visit forgotten', b => ({ [T]: swap(b[T], "      if (wanted[key] || skip.indexOf(id) !== -1) return;", "      if (wanted[key]) return;") })],
  ['a rename without DR: allowed', b => ({ [T]: swap(b[T], "  if (!atStandard_(title)) return { ok: false, error:", "  if (false) return { ok: false, error:") })],
  ['the edited title ignored', b => ({ [T]: swap(b[T], "  var title = atText_(p.title) || info.suggested;", "  var title = info.suggested;") })],
  ['the flag left open after a rename', b => ({ [T]: swap(b[T], "  atResolve_(key);\n  return { ok: true, title: title,", "  return { ok: true, title: title,") })],
  ['Appointments skips loose titles', b => ({ [H]: swap(b[H], "if (looseHit) { person = looseHit.who; apptType = looseHit.what; provider = ''; }", "if (looseHit) return;") })],
  ['past loose titles counted again', b => ({ [H]: swap(b[H], "        if (looseDay <= today || looseDay > looseEnd) return;\n", '') })],
  ['stale health flags left open', b => ({ [H]: swap(b[H], "&& !stillDue[k] &&", "&& false &&") })],
  ['every health flag resolved', b => ({ [H]: swap(b[H], "    stillDue[healthApptFlagKey_(a)] = true;\n", '') })],
  ['not run nightly', b => ({ [N]: swap(b[N], "    S('atScan_', 3, function() { atScan_(); }),", "") })],
  ['the card has no rename', b => ({ [A]: swap(b[A], "onAction('appt_title_rename',flag.key,null,null,null,{title:apEdit!=null?apEdit:appt.suggested});", "onAction('resolve',flag.id);") })],
  ['the route missing', b => ({ [W]: swap(b[W], "      case 'appt_title_skip':   return jsonOut_(webApptTitleSkip_(e.parameter));", "") })],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_appttitles.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
