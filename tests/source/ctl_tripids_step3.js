// Negative controls for test_tripids_step3.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_tripids_step3');
const BASE = {}; ['Trips.js', 'WebApp.js', 'Luggage.js', 'TripActuals.js', 'TripGifts.js', 'PackPlus.js', 'TripIds.js', 'docs/app.js'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (f, from, to) => b => { if (b[f].indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return { [f]: b[f].split(from).join(to) }; };
const CONTROLS = [
  ['TripMeta details look up by key only', swap('WebApp.js', "const metaIdx = tripKeyRowIndex_(ids.map(function(r) { return r[0]; }), tripKey, tripIdColumn_(sheet, TRIP_META_HEADERS.length));", "const metaIdx = tripKeyRowIndex_(ids.map(function(r) { return r[0]; }), tripKey);")],
  ['decisions match by key only', swap('WebApp.js', "tripRowIs_(rows[i][1], rows[i][TRIP_DECISION_HEADERS.length - 1], tripKey)", "tripRowMatches_(rows[i][1], keys)")],
  ['luggage by key only', swap('Luggage.js', "tripKeyRowIndex_(ids, tripKey, tripIdColumn_(sheet, TRIP_META_HEADERS.length))", "tripKeyRowIndex_(ids, tripKey)")],
  ['outfits ignore the ID', swap('PackPlus.js', "function pkKeyMatch_(cell, tripKey, idCell) { return tripRowIs_(cell, idCell, tripKey); }", "function pkKeyMatch_(cell, tripKey, idCell) { return tripKeyMatches_(cell, tripKey); }")],
  ['the ID column read throws', swap('Trips.js', "  } catch (e) { return []; }   // can't read it", "  } finally {}   // can't read it")],
  ['an ID row loses to the key', swap('Trips.js', "  if (want) for (var j = 0; j < (cells || []).length; j++) if (tripIdCellOf_(idCells[j]) === want) return j;", "")],
  ['the page never says done', swap('docs/app.js', "data.writersById&&data.cleanNow?{col:'#34d399',pill:'Done'", "false?{col:'#34d399',pill:'Done'")],
  ['gifts budget by key only', swap('TripGifts.js', "tripRowIs_(rows[i][1], rows[i][TRIP_BUDGET_HEADERS.length - 1], tripKey)", "tripRowMatches_(rows[i][1], keys)")],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_tripids_step3.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
