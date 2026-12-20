// Negative controls for test_calendar_target.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_calendar_target');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const S = ['Neighborhood.js'], FULL = ['docs/app.js', 'docs/index.html'], ALL = FULL.concat(['docs/dashboard-lite.html']);
const CONTROLS = [
  ['any calendar is “shared”', swapIn(['Neighborhood.js'], "  var cal = nbJointCal_();\n  if (!cal) throw new Error(VERA_SHARED_CAL_MISSING_);", "  var cal = nbJointCal_() || CalendarApp.getDefaultCalendar();")],
  ['✦ is added twice', swapIn(['Neighborhood.js'], "return s.indexOf(VERA_MARK_) === 0 ? s : VERA_MARK_ + ' ' + s;", "return VERA_MARK_ + ' ' + s;")],
  ['no ✦ at all', swapIn(['Neighborhood.js'], "return s.indexOf(VERA_MARK_) === 0 ? s : VERA_MARK_ + ' ' + s;", "return s;")],
  ['no "Added by VERA."', swapIn(['Neighborhood.js'], "return /Added by VERA\\.?$/.test(s) ? s : (s ? s + '\\n\\n' : '') + 'Added by VERA.';", "return s;")],
  ["Ahead blocks go on Ahmed’s calendar", swapIn(["Ahead.js"], "veraCreateEvent_('ahead', { title: '🧭 ' + title,", "veraCreateEvent_('ahead', { cal: CalendarApp.getDefaultCalendar(), title: '🧭 ' + title,")],
  ["Ahead’s reply doesn’t name the calendar", swapIn(["Ahead.js"], "    message: 'Added to ' + made.calendarName + ': ' + made.title + ', ' + date + ' 7:00 PM for ' + mins + ' min' };", "    message: 'Blocked' };")],
  ["the service reminder goes on Ahmed’s calendar", swapIn(["WebApp.js"], "      var svc = veraCreateEvent_('upkeep', { title:", "      var svc = veraCreateEvent_('upkeep', { cal: CalendarApp.getDefaultCalendar(), title:")],
  ['a missing calendar loses the service', swapIn(['WebApp.js'], "    } catch (calErr) { calWarn = calErr.message; }", "    } catch (calErr) { throw calErr; }")],
  ['no warning when the reminder isn’t added', swapIn(['WebApp.js'], "  if (calWarn) out.warning = ", "  if (false) out.warning = ")],
  ['Ahmed’s visits go on his own calendar', swapIn(['WebApp.js'], "  if (!cal) cal = veraSharedCal_();", "  if (!cal) cal = CalendarApp.getDefaultCalendar();")],
  ["the visit isn’t marked", swapIn(["Neighborhood.js"], "  var title = veraTitle_(o.title);", "  var title = String(o.title);")],
  ['“✦ DR:” isn’t read back', swapIn(['HealthTracker.js'], "      if (typeof veraUntitle_ === 'function') title = veraUntitle_(title);", "")],
  ['the flyer falls back to Ahmed’s', swapIn(['WebApp.js'], "    var cal = veraSharedCal_();   // Joint Chaos, so you both see it; says so when it's missing", "    var cal = nbJointCal_() || CalendarApp.getDefaultCalendar();")],
  ["Chat events go to the “Vera” calendar", swapIn(["Chat.js"], "veraCreateEvent_('chat', { title: evTitle, day: startD,", "veraCreateEvent_('chat', { cal: CalendarApp.getDefaultCalendar(), title: evTitle, day: startD,")],
  ["Chat event titles aren’t marked", swapIn(["Neighborhood.js"], "  var opts = { description: veraDesc_(o.description || '') };", "  var opts = { description: String(o.description || '') };")],
  ['the day plan goes on Ahmed’s calendar', swapIn(['Chat.js'], "        var dpCal    = veraSharedCal_();", "        var dpCal    = CalendarApp.getDefaultCalendar();")],
];
const T = 'test_calendar_target.js';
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
