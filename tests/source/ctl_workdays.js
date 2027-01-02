// Negative controls for test_workdays.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_workdays_out');
const NAMES = ['WorkDays.js', 'PTOStrategy.js', 'Neighborhood.js', 'TripIdeas.js', 'WebApp.js', 'Slack.js', 'Notify.js', 'NightlyRunner.js', 'Features.js', 'Settings.js', 'Code.js'];
const BASE = {}; NAMES.forEach(n => { BASE[n] = fs.readFileSync(path.join(SRC_DIR, n), 'utf8'); });
const swap = (file, from, to) => b => { if (b[file].indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); const o = {}; o[file] = b[file].split(from).join(to); return o; };
const W = 'WorkDays.js';
const CONTROLS = [
  ['All as planned reads again for each day', swap('WorkDays.js', "try { x = wdSetOne_(t, ctx, cal, cfg, d, r.plan, today); }", "try { x = webWorkDaySet_({ date: d, kind: r.plan }); }")],
  ['a failed day not named', swap('WorkDays.js', "if (missed.length) said += (said ? ' ' : '') + 'Not saved: ' + missed.join('; ') + '.';", "")],
  ['Confirmed 0 days passes as done', swap('WorkDays.js', "return { ok: done > 0, saved: said,", "return { ok: true, saved: said || 'Confirmed 0 days as planned.',")],
  ['a save not owner only', swap('WebApp.js', "return jsonOut_(peopleOwnerOnly_() || webWorkDaySet_(body));", "return jsonOut_(webWorkDaySet_(body));")],
  ['PTO ignored', swap(W, "if ((ctx.pto || []).some(function(r) { return iso >= r[0] && iso <= r[1]; })) return", "if (false) return")],
  ['holidays ignored', swap(W, "if (ctx.holidays && ctx.holidays[iso]) return", "if (false) return")],
  ['a Business Trip isn’t office', swap(W, "if (works && t.kind === 'business') return { kind: 'office'", "if (works && t.kind === 'business') return { kind: 'home'")],
  ['a vacation trip isn’t off', swap(W, "return { kind: 'off', source: 'trip', place: t.place, label: t.place };", "return null;")],
  ['your own change overwritten by the usual week', swap(W, "else if (r.source === 'you' || (r.confirmed && r.confirmed !== 'auto'))", "else if (false)")],
  ['planned looks confirmed', swap(W, "color = done ? WD_COLORS_.office : WD_COLORS_.planned;", "color = WD_COLORS_.office;")],
  ['WFH Blueberry', swap(W, "home: '1',", "home: '9',")],
  ['no office location', swap(W, "loc = wdText_((cfg || {}).office_address); }", "loc = ''; }")],
  ['“(planned)” never drops', swap(W, "title = '🏢 Office' + (done ? '' : ' (planned)');", "title = '🏢 Office (planned)';")],
  ['Off keeps its event', swap(W, "if (!kind || kind === 'off') return null;", "if (!kind) return null;")],
  ['events before 2027', swap(W, "var from = [start, ptsAdd_(wdMonday_(today), -14)].sort()[1]", "var from = ptsAdd_(wdMonday_(today), -14)")],
  ['old days kept forever unanswered', swap(W, "x.actual = x.plan; x.confirmed = 'kept';", "")],
  ['the question asked while away', swap(W, "  if (awayStatus_().on) return;\n", "")],
  ['asked twice a day', swap(W, "  if (wdState_().WD_SENT === today) return;\n", "")],
  ['asked before 7:30', swap(W, "if (!at || min < Number(at[1]) * 60 + Number(at[2]) || min > 11 * 60) return;", "if (!at) return;")],
  ['no drive time', swap(W, "x.plan === 'office' ? wdDrive_(cfg) : null", "null")],
  ['same-morning PTO not checked', swap(W, "if (a) { veraStateSet_", "if (false) { veraStateSet_")],
  ['asked on a PTO day', b => { const o = swap(W, "if (!x || x.actual || (x.plan !== 'office' && x.plan !== 'home')) return;", "if (!x) return;")(b); return swap(W, "if (a) { veraStateSet_", "if (false) { veraStateSet_")(o); }],
  ['Did you go? while away', swap(W, "pending: away ? [] : pending", "pending: pending")],
  ['PTO days can be overwritten', swap(W, "if (a) return { ok: false, error: 'That day is '", "if (false) return { ok: false, error: 'That day is '")],
  ['the Slack tap not wired', swap('Slack.js', "ackText = wdTap_(actionId === 'workday_office' ? 'office' : 'home', value);", "ackText = '';")],
  ['no nightly sync', swap('NightlyRunner.js', "    S('wdSync_', 3, function() { wdSync_(); }),", "")],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_workdays.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
