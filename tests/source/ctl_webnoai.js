// Negative controls for test_historynoai.js: break ONE rule of web checks without AI (#260 phase 5c, WebNoAi.js) and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_webnoai');
const N = 'WebNoAi.js', NW = 'NeighborhoodWatcher.js', AR = 'AirportRide.js', MAIN = 'Co' + 'de.js', TD = 'TravelDayBriefing.js', GW = 'AiGateway.js';
const FILES = [N, NW, AR, MAIN, TD, GW, 'docs/app.js'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.split(from).join(to); };
const T = 'test_webnoai.js';
const CONTROLS = [
  ['past HOA dates flagged', N, "if (!kind || !date || date < today) return;", "if (!kind || !date) return;"],
  ['undated HOA lines flagged', N, "if (!kind || !date || date < today) return;", "if (!kind || (date && date < today)) return;"],
  ['HOA repeats flagged twice', N, "    if (seen[key]) return;\n", ""],
  ['short dates not read', N, "(?:,?\\s+(20\\d\\d))?\\b/i", "(?:,?\\s+(20\\d\\d))\\b/i"],
  ['HOA without AI reads nothing', NW, "if (claudeResp.getResponseCode() !== 200 && typeof wnHoaItems_ === 'function') {", "if (false) {"],
  ['any $ near the lot taken as daily', N, "(?:\\/\\s*day|per day|a day|daily|\\/\\s*24\\s*h|per 24 hours?)", "(?:)"],
  ['silly rates accepted', N, "found > 0 && found <= 200 ? found : null", "found > 0 ? found : null"],
  ['parking ignores the page without AI', AR, "if (x == null && typeof wnDailyRate_ === 'function') {", "if (false) {"],
  ['any perk "ending" flags every perk', N, "return named && WN_CHANGED_RE_.test(s);", "return WN_CHANGED_RE_.test(s);"],
  ['perk named but not changed flags', N, "return named && WN_CHANGED_RE_.test(s);", "return named;"],
  ['perks without AI skipped', MAIN, "verdict = wnPerkVerdict_(results, perkName);", "verdict = 'UNKNOWN';"],
  ['lounges at other airports confirm', N, "&& new RegExp('\\\\b' + ap + '\\\\b').test(s);", ";"],
  ['lounge list without AI empty', TD, "if (read.length) { result = { lounges: read, tip: '', noAi: true };", "if (false) { result = { lounges: read, tip: '', noAi: true };"],
  ['lounge verify without AI unknown', TD, "verdict = wnLoungeVerdict_(results, prog, ap);", "verdict = 'UNKNOWN';"],
  ['details from results about other places', N, "return words.length && words.filter(function(w) { return s.indexOf(w) !== -1; }).length >= Math.ceil(words.length / 2);", "return true;"],
  ['itinerary address overwritten', TD, "if (!details.address && wn.address) details.address = wn.address;", "if (wn.address) details.address = wn.address;"],
  ['phase 5 not complete', GW, "var AI_PARTS_SHIPPED_ = ['5a', '5b', '5c'];", "var AI_PARTS_SHIPPED_ = ['5a', '5b'];"],
].map(c => [c[0], b => ({ [c[1]]: swap(b[c[1]], c[2], c[3]) })]);
let allBit = true;
CONTROLS.forEach(function(c) {
  const name = c[0];
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch;
  try { patch = c[1](BASE); }
  catch (e) { console.log('\n=== CONTROL: ' + name); console.log('  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch), changed = [];
  fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { const dest = path.join(OUT, f); fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, fs.readFileSync(path.join(SRC_DIR, f))); });
  Object.keys(files).forEach(f => { if (files[f] !== BASE[f]) changed.push(f); const dest = path.join(OUT, f); fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, files[f]); });
  const r = cp.spawnSync('node', [T], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
  const out = (r.stdout || '') + (r.stderr || '');
  const fails = (out.match(/^  FAIL .*$/gm) || []).map(s => s.replace(/^  FAIL /, '').trim().split('  — ')[0]);
  const crashed = r.status !== 0 && fails.length === 0;
  console.log('\n=== CONTROL: ' + name + '  (' + T + ')');
  if (!changed.length) { console.log('  !! MUTATION DID NOT APPLY — vacuous'); allBit = false; return; }
  if (crashed) { console.log('  !! CRASHED with no clean assertion failure'); console.log(out.split('\n').slice(-6).join('\n')); allBit = false; return; }
  if (!fails.length) { console.log('  !! NOTHING BIT (patched: ' + changed.join(', ') + ')'); allBit = false; return; }
  console.log('  ' + fails.length + ' bit:'); fails.slice(0, 3).forEach(f => console.log('    - ' + f));
});
fs.rmSync(OUT, { recursive: true, force: true });
console.log('\n' + (allBit ? 'ALL CONTROLS BIT' : 'SOME CONTROLS DID NOT BITE'));
process.exit(allBit ? 0 : 1);
