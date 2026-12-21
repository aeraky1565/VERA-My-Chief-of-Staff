// Negative controls for test_event_writer.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_event_writer');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const S = ['Neighborhood.js'], FULL = ['docs/app.js', 'docs/index.html'], ALL = FULL.concat(['docs/dashboard-lite.html']);
const CONTROLS = [
  ["the title isn’t marked", swapIn(["Neighborhood.js"], "  var title = veraTitle_(o.title);", "  var title = String(o.title);")],
  ["no \"Added by VERA.\"", swapIn(["Neighborhood.js"], "  var opts = { description: veraDesc_(o.description || '') };", "  var opts = { description: String(o.description || '') };")],
  ["the location is dropped", swapIn(["Neighborhood.js"], "  if (o.location) opts.location = String(o.location);\n", "")],
  ["a given calendar is ignored", swapIn(["Neighborhood.js"], "  var cal = o.cal || veraSharedCal_();", "  var cal = veraSharedCal_();")],
  ["no color is set", swapIn(["Neighborhood.js"], "  if (color) { try { ev.setColor(color); }", "  if (false) { try { ev.setColor(color); }")],
  ["a failed color stops the event", swapIn(["Neighborhood.js"], "catch (err) { Logger.log('veraCreateEvent_ color (' + feature + '): ' + err.message); color = ''; } }", "catch (err) { throw err; } }")],
  ["\"none\" is ignored", swapIn(["Neighborhood.js"], "  if (v === 'none') return '';\n  var hit = VERA_EVENT_COLORS_", "  var hit = VERA_EVENT_COLORS_")],
  ["color names aren’t read", swapIn(["Neighborhood.js"], "return c.id === v || c.name.toLowerCase() === v;", "return c.id === v;")],
  ["Upkeep’s default is Basil", swapIn(["Neighborhood.js"], "{ k: 'upkeep', l: 'Upkeep & service reminders', d: '8' }", "{ k: 'upkeep', l: 'Upkeep & service reminders', d: '10' }")],
  ["Ahead skips the writer", swapIn(["Ahead.js"], "  try { made = veraCreateEvent_('ahead', {", "  try { made = veraCreateEvent_('chat', {")],
  ["Chat writes directly", swapIn(["Chat.js"], "evMade = veraCreateEvent_('chat', { title: evTitle, start: startDT, end: endDT, description: 'From VERA Chat.' });", "evMade = { title: evTitle, calendarName: '' }; CalendarApp.getAllCalendars()[0].createEvent(evTitle, startDT, endDT);")],
  ["a kept task event never recolors", swapIn(["TaskCalendar.js"], "      if (ev.getTitle() === want.title && when) { tkCalRecolor_(ev); return", "      if (ev.getTitle() === want.title && when) { return")],
  ["important dates skip the writer", swapIn(["ImportantDates.js"], "veraCreateEvent_('dates', { cal: cal, title: w.label, day: w.date,", "cal.createAllDayEvent(w.label, w.date, {")],
  ["the dashboard’s colors drift", swapIn(["docs/app.js", "docs/index.html"], "['11','Tomato','#d50000']];", "['11','Tomato','#ff0000']];")],
  ["the dashboard reads \"none\" as default", swapIn(["docs/app.js", "docs/index.html"], "if(v==='none')return '';var c=CF_EV_COLORS", "var c=CF_EV_COLORS")],
  ["Settings saves the wrong key", swapIn(["docs/app.js", "docs/index.html"], "var k='event_color_'+f[0],raw=val(k)", "var k='color_'+f[0],raw=val(k)")],
  ["no note about old events", swapIn(["docs/app.js", "docs/index.html"], "Events already on the calendar keep theirs.", ".")],
  ["no route", swapIn(["WebApp.js"], "      case 'event_colors':         return jsonOut_(webEventColors_());       // Neighborhood.js (#309)\n", "")],
];
const T = 'test_event_writer.js';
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
