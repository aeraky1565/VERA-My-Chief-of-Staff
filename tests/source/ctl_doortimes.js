// Negative controls for test_doortimes.js: break ONE rule of the travel card's leave-by / home-by rules.
// uncoloured tabs by their dashboard area" and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_doortimes');
const APPF = 'docs/app.js', WEBF = 'WebApp.js';
const FILES = [APPF, WEBF];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.split(from).join(to); };
const T = 'test_doortimes.js';
const CONTROLS = [
  ['customs counted going out again', APPF, "var oTotal=oTransit+oTerminal+oIntl+oCustoms+oBoard;", "var oTotal=oTransit+oTerminal+oIntl+oCustoms+oBoard+num('customs_buffer',from,60);"],
  ['no international check-in extra', APPF, "oIntl=intl?num('intl_extra',from,45):0;", "oIntl=0;"],
  ['only the first leg decides international', APPF, "var intl=legs.some(function(l){return crosses(l)===true;});", "var intl=crosses(first)===true;"],
  ['customs on every landing at home', APPF, "var lastIntl=crosses(last)===true&&!TRAVEL_PRECLEAR_[last.from];", "var lastIntl=true;"],
  ['preclearance ignored', APPF, "var lastIntl=crosses(last)===true&&!TRAVEL_PRECLEAR_[last.from];", "var lastIntl=crosses(last)===true;"],
  ['no bags time', APPF, "var hBags=num('bags_buffer',to,20)", "var hBags=0"],
  ['home-by at any airport', APPF, "if(to&&home.indexOf(to)!==-1){", "if(to){"],
  ['per-airport keys ignored', APPF, "function num(k,code,def){var v=code?cfg[k+'_'+code]:null;", "function num(k,code,def){var v=null;"],
  ['leave-by only on the first day', APPF, "var doorOutTime=doorOut&&doorOut.time;", "var doorOutTime=isDepartureDay&&doorOut&&doorOut.time;"],
  ['boarding left out', APPF, "var oTotal=oTransit+oTerminal+oIntl+oCustoms+oBoard;", "var oTotal=oTransit+oTerminal+oIntl+oCustoms;"],
  ['international boarding never used', APPF, "var oBoard=firstIntl?num('boarding_buffer_intl',from,50):num('boarding_buffer',from,30);", "var oBoard=num('boarding_buffer',from,30);"],
  ['boarding by the whole day, not the first flight', APPF, "var firstIntl=crosses(first)===true;", "var firstIntl=intl;"],
  ['rush hour never added', APPF, "oTotal+=oRush;", ""],
  ['rush hour on weekends too', APPF, "if(wd===0||wd===6)return 0;", ""],
  ['rush ignored on the way home', APPF, "hTotal+=hRush;", ""],
  ['overnight landing keeps the departure day', APPF, "_land+(_lst!=null&&_land<_lst?1440:0)+hBags", "_land+hBags"],
  ['rush hours parsed as a number', WEBF, "if (cfgKey === 'travel_rush_hours') { travelConfig.rush_hours = String(cfgData[ci][1]).trim(); continue; }", ""],
  ['countries not cached', WEBF, "if (hit) { out[c] = hit; return; }", ""],
].map(c => [c[0], b => ({ [c[1]]: swap(b[c[1]], c[2], c[3]) })]);

let allBit = true;
CONTROLS.forEach(function(c) {
  const name = c[0];
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch;
  try { patch = c[1](BASE); }
  catch (e) { console.log('\n=== CONTROL: ' + name); console.log('  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch), changed = [];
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
