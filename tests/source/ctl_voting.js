// Negative controls for test_voting.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_voting_out');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const S = ['Neighborhood.js'], FULL = ['docs/app.js', 'docs/index.html'], ALL = FULL.concat(['docs/dashboard-lite.html']);
const M = ['Movement.js'], W = ['WebApp.js'], LT = ['docs/dashboard-lite.html'], BOTH = FULL.concat(LT);
const V = ['Voting.js'];
const CONTROLS = [
  ["the test election counts", swapIn(V, "return id && id !== VT_TEST_ELECTION_ &&", "return id &&")],
  ["another state's elections count", swapIn(V, "&& !!state && ocd.indexOf('/state:' + state) !== -1;", ";")],
  ["past elections count", swapIn(V, "/^\\d{4}-\\d{2}-\\d{2}$/.test(day) && day >= todayIso", "/^\\d{4}-\\d{2}-\\d{2}$/.test(day)")],
  ["the early window is the first site's only", swapIn(V, "early.start = starts[0] || early.start; early.end = ends[ends.length - 1] || early.end;", "")],
  ["VERA's own events count as yours", swapIn(V, "    if (/✦/.test(t)) return;   // VERA's own\n", "")],
  ["an own Election Day alone is dropped", swapIn(V, "var e = byDay[o.start] || (byDay[o.start] = {", "var e = byDay[o.start]; if (!e) return; ({")],
  ["the service is asked every night", swapIn(V, "  if (since >= VT_MONTH_DAYS_) return true;", "  return true;")],
  ["no weekly look before an election", swapIn(V, "return !!nextDay && vtDays_(todayIso, nextDay) <= VT_CLOSE_DAYS_ && since >= VT_CLOSE_EVERY_;", "return false;")],
  ["no early-voting line", swapIn(V, "if (e.early && e.early.start === iso) out.push(", "if (false) out.push(")],
  ["the day-before line on the day", swapIn(V, "if (vtAdd_(e.day, -1) === iso) out.push(", "if (e.day === iso) out.push(")],
  ["Voted doesn't end the email lines", swapIn(V, "    if ((voted || {})[e.id]) return;\n", "")],
  ["Voted doesn't end the nudges", swapIn(V, "  if (voted) return null;\n", "")],
  ["the nudge before 8 AM", swapIn(V, "var VT_NUDGE_MIN_ = 8 * 60,", "var VT_NUDGE_MIN_ = 0,")],
  ["the Election Day nudge every tick", swapIn(V, "if (!sent.day && minute >= VT_NUDGE_MIN_) return 'day';", "if (minute >= VT_NUDGE_MIN_) return 'day';")],
  ["no Remind me at 5 PM", swapIn(V, "  if (kind === 'day') buttons.push(", "  if (false) buttons.push(")],
  ["Remind me never comes", swapIn(V, "if (sent.remindAt && !sent.later && minute >= sent.remindAt) return 'later';", "")],
  ["no US flag in the titles", swapIn(V, "var VT_FLAG_ = '🇺🇸';", "var VT_FLAG_ = '';")],
  ["your own event is duplicated", swapIn(V, "  if (!e.ownDay) out.push({ key: 'day'", "  if (true) out.push({ key: 'day'")],
  ["redone every night", swapIn(V, "      if (was && was.sig === sig) return;\n", "")],
  ["the old event isn't deleted", swapIn(V, "if (old) old.deleteEvent();", "")],
  ["the wrong color", swapIn(V, "veraCreateEvent_('voting', {", "veraCreateEvent_('trips', {")],
  ["the switch is ignored", swapIn(V, "function vtTick_(now) {\n  if (typeof featureOn_ === 'function' && !featureOn_('voting')) return '';", "function vtTick_(now) {")],
  ["no tick", swapIn(['Notify.js'], "try { if (typeof vtTick_ === 'function') vtTick_(new Date()); }", "try { }")],
  ["no Slack taps", swapIn(['Slack.js'], "actionId === 'vote_done' || actionId === 'vote_later'", "actionId === 'vote_donex'")],
  ["no nightly step", swapIn(['NightlyRunner.js'], "    S('vtNightly_', 2, function() { return vtNightly_(); }),", "")],
  ["no email lines", swapIn(['MorningEmail.js'], "if (d.voting && d.voting.length) d.voting.forEach(function(v) { lines.push", "if (false) d.voting.forEach(function(v) { lines.push")],
  ["no Tests row", swapIn(['TestsPage.js'], ", ['voting', 'Voting (Google elections)', ['google_civic'], 'conn']", "")],
];
const T = 'test_voting.js';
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
