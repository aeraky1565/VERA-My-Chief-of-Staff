// Negative controls for test_career_tracks.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_career_tracks_out');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const S = ['Neighborhood.js'], FULL = ['docs/app.js', 'docs/index.html'], ALL = FULL.concat(['docs/dashboard-lite.html']);
const M = ['Movement.js'], W = ['WebApp.js'], LT = ['docs/dashboard-lite.html'], BOTH = FULL.concat(LT);
const V = ['Voting.js'];
const C = ['Career.js'];
const CONTROLS = [
  ["no Transformation track", swapIn(C, "  { id: 'tx',  name: 'Transformation' },\n", "")],
  ["no Business partner criteria", swapIn(C, "  ['bp-advisor',      'bp',   'Trusted-advisor partnership',      'The business leader asks for you first'],\n", "")],
  ["no top-up for an existing doc", swapIn(C, "  carSeedTrackCriteria_();\n", "")],
  ["the top-up repeats every read", swapIn(C, "if (!carStateGet_('migration_v1') || carStateGet_('tracks_v2')) return { skipped: true };", "if (!carStateGet_('migration_v1')) return { skipped: true };")],
  ["the Tracker's Transformation label is unassigned", swapIn(C, "'transformation': 'tx', ", "")],
  ["a two-track cell is unassigned", swapIn(C, "var parts = t.split(/\\s*[;,]\\s*/);", "var parts = [t];")],
  ["fpa,pmo isn't both", swapIn(C, "  if (parts.length === 2 && parts.indexOf('fpa') !== -1 && parts.indexOf('pmo') !== -1) return 'both';\n", "")],
  ["an unknown ROLE-MATCH track passes", swapIn(C, "if (!parts.length || parts.some(function(p) { return ids.indexOf(p) === -1; })) return '';", "if (!parts.length) return '';")],
  ["criteria groups are the old three", swapIn(C, "function carGroups_() { return ['core'].concat(carTrackIds_()); }", "function carGroups_() { return ['core', 'fpa', 'pmo']; }")],
  ["no title guess for Transformation", swapIn(C, "  if (/transformation|automation/.test(t)) return 'tx';\n", "")],
  ["Brand drops the new positioning", swapIn(C, "  carGroups_().forEach(function(g) { positioning[g] = s(pos[g], 1500); });", "  ['core', 'fpa', 'pmo'].forEach(function(g) { positioning[g] = s(pos[g], 1500); });")],
  ["PIES calibration drops new tracks", swapIn(C, "      return c && carTrackIds_().indexOf(c.track) !== -1;", "      return c && (c.track === 'fpa' || c.track === 'pmo');")],
  ["MATCHER-CONTEXT asks for fpa|pmo|both", swapIn(C, "\"track\":\"' + tracks.map(function(t) { return t.id; }).join('|') + '\",", "\"track\":\"fpa|pmo|both\",")],
  ["the suggestion prompt names two tracks", swapIn(C, "CAR_TRACKS_.map(function(t) { return t.id + ' (' + t.name + ')'; }).join(', ') + '. Find requirements", "'fpa, pmo. Find requirements")],
  ["the dashboard's track list loses Business partner", swapIn(FULL, ",['bp','Business partner']];", "];")],
  ["credentials can't support Transformation", swapIn(FULL, "'Program & Project Management','Transformation','Business partner'];", "'Program & Project Management'];")],
  ["the Pipeline filter is the old one", swapIn(FULL, "[['all','All']].concat(Object.keys(CAR_TRACK_SHORT).map(function(k){return[k,CAR_TRACK_SHORT[k]];}),[['both','Both'],['unassigned','Not set']])", "[['all','All'],['fpa','FP&A'],['pmo','PMO'],['both','Both'],['unassigned','Not set']]")],
];
const T = 'test_career_tracks.js';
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
