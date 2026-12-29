// #249 Trip IDs step 3 (Dec 29): writers find a trip's rows by its Trip ID first, so a trip whose key
// changed (new dates or name) still updates its own rows instead of missing them or adding new ones.
// Invented trips.
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const TR = read('Trips.js'), WA = read('WebApp.js'), APP = read('docs/app.js'), TI = read('TripIds.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
function fnSrc(src, name) { const a = src.indexOf('function ' + name + '('); if (a === -1) throw new Error('not found: ' + name); let d = 0, j = src.indexOf('{', src.indexOf(')', a)); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); }
const IDS = { '2027-04-06|Lake Trip': 'TRIP-0001', '2027-04-05|Lake Trip': 'TRIP-0001', '2027-06-01|Coast Trip': 'TRIP-0002' };
const c = { String, Number, Object, Array, JSON, tripIdForKey_: k => IDS[k] || '', tripKeysFor_: k => [k] }; vm.createContext(c);
vm.runInContext('var _tripIdOfCache_ = {};\n' + ['tripKeyMatches_', 'tripRowMatches_', 'tripIdOf_', 'tripIdCellOf_', 'tripRowIs_', 'tripKeyRowIndex_', 'tripIdColumn_'].map(n => fnSrc(TR, n)).join('\n'), c);
const NEW = '2027-04-06|Lake Trip';   // the trip moved a day; its rows still carry the old key
console.log('\na single-row tab (TripMeta)');
{
  c.keys = ['2027-06-01|Coast Trip', '2027-04-05|Lake Trip']; c.ids = ['TRIP-0002', 'TRIP-0001'];
  check('found by its Trip ID though its key is old', vm.runInContext('tripKeyRowIndex_(keys, "' + NEW + '", ids)', c) === 1);
  c.keys2 = ['2027-04-05|Lake Trip', '2027-04-05|Lake Trip']; c.ids2 = ['TRIP-0009', 'TRIP-0001'];
  check('a row carrying another trip\'s ID is never taken, even under the same key', vm.runInContext('tripKeyRowIndex_(keys2, "' + NEW + '", ids2)', c) === 1);
  const sheet = { getLastRow: () => 3, getMaxColumns: () => 12, getRange: (r, col, n) => ({ getValues: () => [['TRIP-0002'], ['TRIP-0001']] }) };
  c.sheet = sheet;
  check('the ID column is read from the tab\'s last header', JSON.stringify(vm.runInContext('tripIdColumn_(sheet, 12)', c)) === '["TRIP-0002","TRIP-0001"]');
  c.narrow = { getLastRow: () => 3, getMaxColumns: () => 10, getRange: () => { throw new Error('out of range'); } };
  check('a tab too narrow for it: [] (the key decides, as before)', vm.runInContext('tripIdColumn_(narrow, 12)', c).length === 0);
  c.broken = { getLastRow: () => { throw new Error('boom'); } };
  let thrown = null, got; try { got = vm.runInContext('tripIdColumn_(broken, 12)', c); } catch (e) { thrown = e; }
  check('a read that fails: [], never an error', !thrown && got.length === 0, thrown && thrown.message);
}
console.log('\nmany-row tabs (Trip Budget, Decisions, Recommendations, Outfits, Reviews)');
{
  check('a row with the trip\'s ID matches under its old key', vm.runInContext('tripRowIs_("2027-04-05|Lake Trip", "TRIP-0001", "' + NEW + '")', c) === true);
  check('a row with another trip\'s ID does not', vm.runInContext('tripRowIs_("' + NEW + '", "TRIP-0002", "' + NEW + '")', c) === false);
}
console.log('\nevery writer passes the ID');
{
  const has = (f, re) => re.test(read(f));
  check('TripMeta: notes and details', /const metaIdx = tripKeyRowIndex_\(ids\.map\(function\(r\) \{ return r\[0\]; \}\), tripKey, tripIdColumn_\(sheet, TRIP_META_HEADERS\.length\)\);/.test(WA));
  check('TripMeta: the briefing', /var metaIdx = tripKeyRowIndex_\(ids\.map\(function\(r\) \{ return r\[0\]; \}\), key, tripIdColumn_\(sheet, TRIP_META_HEADERS\.length\)\);/.test(WA));
  check('TripMeta: budget settings', /var metaIdx = tripKeyRowIndex_\(ids\.map\(function\(r\) \{ return r\[0\]; \}\), tripKey, tripIdColumn_\(sheet, TRIP_META_HEADERS\.length\)\);/.test(WA));
  check('TripMeta: luggage moves', has('Luggage.js', /tripKeyRowIndex_\(ids, tripKey, tripIdColumn_\(sheet, TRIP_META_HEADERS\.length\)\)/));
  check('Trip Decisions', /tripRowIs_\(rows\[i\]\[1\], rows\[i\]\[TRIP_DECISION_HEADERS\.length - 1\], tripKey\)/.test(WA));
  check('Recommendations a regenerate replaces', /tripRowIs_\(allRows\[i\]\[1\], allRows\[i\]\[TRIP_RECS_HEADERS\.length - 1\], tripKey\) && \(recSrc === 'ai'/.test(WA));
  check('Trip Budget: actuals and the gifts line', has('TripActuals.js', /tripRowIs_\(r\[1\], r\[TRIP_BUDGET_HEADERS\.length - 1\], tripKey\)/) && has('TripGifts.js', /tripRowIs_\(rows\[i\]\[1\], rows\[i\]\[TRIP_BUDGET_HEADERS\.length - 1\], tripKey\)/));
  check('Outfits and packing reviews', has('PackPlus.js', /function pkKeyMatch_\(cell, tripKey, idCell\) \{ return tripRowIs_\(cell, idCell, tripKey\); \}/) && has('PackPlus.js', /pkKeyMatch_\(rows\[i\]\[0\], tripKey, rows\[i\]\[TRIP_OUTFIT_HEADERS\.length - 1\]\)/) && has('PackPlus.js', /pkKeyMatch_\(rows\[i\]\[0\], tripKey, rows\[i\]\[PACKING_REVIEW_HEADERS\.length - 1\]\)/));
}
console.log('\nthe Trip IDs page says so');
{
  check('the check reports step 3 done, with its date', /var TID_WRITERS_BY_ID_ = '2026-12-29';/.test(TI) && /writersById: TID_WRITERS_BY_ID_ \};/.test(TI));
  check('Done pill while it reads clean; step 3 ticked', /data\.writersById&&data\.cleanNow\?\{col:'#34d399',pill:'Done'/.test(APP) && /data\.writersById\?\['done','Writers look rows up by ID'/.test(APP));
}
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
