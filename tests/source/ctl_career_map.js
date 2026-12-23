// Negative controls for test_career_map.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_career_map_out');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const C = ['Career.js'], FULL = ['docs/app.js', 'docs/index.html'];
const CONTROLS = [
  ["titles aren't grouped", swapIn(C, "key = track + '|' + title.toLowerCase();", "key = track + '|' + r.title;")],
  ["once is enough for the market", swapIn(C, "var CAR_MAP_DAYS_ = 90, CAR_MAP_MIN_FOUND_ = 2,", "var CAR_MAP_DAYS_ = 90, CAR_MAP_MIN_FOUND_ = 1,")],
  ["any level is a market station", swapIn(C, "           CAR_MAP_LEVELS_.indexOf(carLevelOf_({ title: g.title })) !== -1;", "           true;")],
  ["ladder titles come back as market", swapIn(C, "g.n >= CAR_MAP_MIN_FOUND_ && !onLadder[g.title.toLowerCase()] &&", "g.n >= CAR_MAP_MIN_FOUND_ &&")],
  ["every title, not the top 3", swapIn(C, ".slice(0, CAR_MAP_PER_TRACK_).forEach(", ".forEach(")],
  ["old jobs count", swapIn(C, "  var recent = (rows || []).filter(function(r) { return String(r.dateFound || '') >= fromIso; });", "  var recent = rows || [];")],
  ["North Star opens on the Ladder", swapIn(FULL, "var[view,setView]=React.useState('map');", "var[view,setView]=React.useState('ladder');")],
  ["no market median fallback", swapIn(FULL, "var pay=tgt?Math.round((tgt[0]+tgt[1])/2):(b?b.mid:null)", "var pay=tgt?Math.round((tgt[0]+tgt[1])/2):null")],
  ["proven criteria shown as gaps", swapIn(FULL, "var gaps=(v.criteria||[]).filter(function(c){return c.status!=='proven';})", "var gaps=(v.criteria||[]).filter(function(c){return true;})")],
  ["Add to ladder opens a blank form", swapIn(FULL, "onClick:function(){onAdd({title:s.title,level:s.level,track:s.track,moveType:'external',status:'future'});}", "onClick:function(){onAdd({});}")],
  ["Inside filter shows everything", swapIn(FULL, "function carMapShown(s,f){return f==='all'||", "function carMapShown(s,f){return true||")],
  ["no floor warning", swapIn(FULL, "pay&&floor&&pay<floor&&carH(\"p\",{className:'car-map-floor'", "false&&carH(\"p\",{className:'car-map-floor'")],
  ["no Career OS stations", swapIn(FULL, "  var st=carMapStations(ladder,market,osMap.stations);", "  var st=carMapStations(ladder,market,[]);")],
  ["a Career OS role uses the track's readiness", swapIn(FULL, "    var rr=s.kind==='os'?carMapRoleReady(s.criteria,data.readiness):null;", "    var rr=null;")],
  ["no why on a Career OS role", swapIn(FULL, "s.why&&carH(\"p\",{style:Object.assign({},small,{color:'#c9cfe3'})},'Why: '+s.why)", "false")],
  ["the market wins over the Career OS", swapIn(FULL, "  (market||[]).forEach(function(m,ix){if(!CAR_MAP_COL[m.track]||taken[key(m.track,m.title)])return;", "  (market||[]).forEach(function(m,ix){if(!CAR_MAP_COL[m.track])return;")],
  ["no TESS note", swapIn(FULL, "'TESS isn’t connected, so only your ladder is on the map.'", "''")],
];
const T = 'test_career_map.js';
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
