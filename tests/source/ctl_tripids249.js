// Negative controls for test_tripids249.js (#249: why the Trip ID clean count kept resetting):
// break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_tripids249');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html', 'docs/guest.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const TR = ['Trips.js'], TI = ['TripIds.js'], T = 'test_tripids249.js';
const CONTROLS = [
  ['merged aliases stay on the merged trip', T, swapIn(TR, "  Object.keys(out.byAlias).forEach(function(k) { out.byAlias[k] = tripSurvivorOf_(out.byId, out.byAlias[k]); });\n", "")],
  ['merged events stay on the merged trip', T, swapIn(TR, "  Object.keys(out.byEventId).forEach(function(k) { out.byEventId[k] = tripSurvivorOf_(out.byId, out.byEventId[k]); });\n", "")],
  ['a merge chain isn’t followed', T, swapIn(TR, "    if (!m || seen[cur]) return cur;\n    seen[cur] = true;\n    cur = m[1].toUpperCase();\n  }", "    if (!m || seen[cur]) return cur;\n    return m[1].toUpperCase();\n  }")],
  ['a merged ID on a row is a mismatch again', T, swapIn(TI, "    if (live !== id.toUpperCase() && (!want || want === live)) { moved++; filled++; return [live]; }\n", "")],
  ['the read-only check counts a moved ID as blank', T, swapIn(TI, "    var fresh = r.filled - (r.moved || 0);", "    var fresh = r.filled;")],
  ['a two-weekend trip takes the last event’s dates', T, swapIn(TR, "  if (eventCount < 2 || !rec.startDate || !rec.endDate) return", "  if (true) return")],
  ['a re-made calendar entry no longer moves the trip', T, swapIn(TR, "  var span = tripSpanFor_(rec, fields, incoming.length ? 1 : rec.eventIds.length);", "  var span = tripSpanFor_(rec, fields, rec.eventIds.concat(incoming).length);")],
  ['each weekend’s key isn’t kept as an alias', T, swapIn(TR, "  if (span.alias && aliases.indexOf(span.alias) === -1) writes.push([6, aliases.concat([span.alias]).join(';')]);", "")],
  ['a reset isn’t recorded', T, swapIn(TI, "    if (why) veraStoreSet_(TID_RESET_KEY_, JSON.stringify(why));", "")],
  ['the reset lists every row', T, swapIn(TI, "return { date: todayIso, rows: rows.slice(0, 5), more: Math.max(0, rows.length - 5) };", "return { date: todayIso, rows: rows, more: 0 };")],
  ['the panel doesn’t say what reset it', T, swapIn(['docs/app.js', 'docs/index.html'], "className:\"tid-last-reset\"", "className:\"tid-last\"")],
];
let allBit = true;
const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
CONTROLS.forEach(([name, T, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const ui = /_ui\.js$/.test(T);   // this test reads docs/ as text: no browser needed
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
