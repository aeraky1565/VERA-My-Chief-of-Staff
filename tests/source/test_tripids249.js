// #249: why the Trip ID clean-night count kept resetting, and the fixes. Pins:
//  - a merged trip answers as the trip it was merged into: its aliases and calendar events
//    resolve to the survivor (a chain is followed; a loop can't hang it);
//  - a row holding a merged ID is not a mismatch: the nightly fill moves it to the survivor,
//    and a read-only scan counts it as having an ID (never as blank);
//  - one trip held on two calendar events (two possible weekends) keeps the span of both,
//    whichever event is read last, and each event's own key is kept as an alias; a newly
//    attached event (a re-made calendar entry) still moves the trip;
//  - the night's scan reads clean with the events read in either order;
//  - a night that isn't clean stores what stopped it (tab, row, key, ID, why; at most 5), and
//    System › Checks › Trip IDs shows it as "Last reset …".
// Built like the live "two possible weekends" trip, with invented names and IDs.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const TRIPS = read('Trips.js'), TIDS = read('TripIds.js'), APP = read('docs/app.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;

const HEAD = ['Trip ID', 'Label', 'Start Date', 'End Date', 'Calendar Event IDs', 'Aliases', 'Created', 'Last Seen', 'Status', 'Email Recipients'];
const L = 'Hold for Cousins Weekend';
function registry() {
  return [HEAD,
    ['TRIP-AAAA00000001', L, '2027-06-18', '2027-06-20', 'EV-ONE;EV-TWO', '2027-06-11|' + L, '', '', 'active', ''],
    ['TRIP-BBBB00000002', L, '2027-06-18', '2027-06-20', 'EV-TWO;EV-OLD', '2027-06-18|' + L, '', '', 'merged:TRIP-AAAA00000001', ''],
    ['TRIP-CCCC00000003', L, '2027-06-11', '2027-06-13', 'EV-ONE', '2027-06-11|' + L, '', '', 'merged:TRIP-AAAA00000001', ''],
    ['TRIP-DDDD00000004', 'Beach Trip', '2027-03-01', '2027-03-05', 'EV-BEACH', '2027-03-01|Beach Trip', '', '', 'active', '']];
}
function mkSheet(v) {
  const s = { v: v.map(r => r.slice()), writes: [],
    getLastRow: () => s.v.length, getLastColumn: () => (s.v[0] || []).length, getMaxColumns: () => 20,
    getRange: (r, c, nr, nc) => ({
      getValues: () => s.v.slice(r - 1, r - 1 + (nr || 1)).map(x => { const y = x.slice(c - 1, c - 1 + (nc || 1)); while (y.length < (nc || 1)) y.push(''); return y; }),
      getValue: () => (s.v[r - 1] || [])[c - 1] || '',
      setValue: x => { s.writes.push([r, c]); s.v[r - 1][c - 1] = x; },
      setValues: vals => { s.writes.push([r, c, vals.length]); vals.forEach((row, i) => row.forEach((x, j) => { s.v[r - 1 + i][c - 1 + j] = x; })); },
    }) };
  return s;
}
function ctx(tabs) {
  const store = {};
  const sheets = Object.assign({ Trips: mkSheet(registry()) }, tabs || {});
  const c = {
    String, Array, Object, JSON, Math, Number, Date, RegExp, isNaN, parseInt, isFinite,
    Logger: { log: () => {} },
    TABS: { TRIPS: 'Trips', ITINERARY: 'Itinerary', TRIP_META: 'TripMeta', PACKING_ITEMS: 'PackingItems', TRIP_BUDGET: 'Trip Budget', TRIP_GIFTS: 'Trip Gifts', TRIP_OUTFITS: 'Trip Outfits', PACKING_REVIEWS: 'Packing Reviews', LEAVE_RUNS: 'Leaving Home Runs', TRIP_RECOMMENDATIONS: 'TripRecommendations', TRIP_DECISIONS: 'Trip Decisions', TRIP_LIST: 'Trip List' },
    TRIPS_HEADERS: HEAD,
    TRIP_META_HEADERS: ['Trip Key', 'Context', 'Notes', 'Updated Date', 'Traveler', 'Trip Budget', 'Trip Travellers', 'Outbound Mode', 'Return Mode', 'Luggage JSON', 'Characteristics', 'Trip ID'],
    ITINERARY_HEADERS: ['ID', 'Trip Key', 'Type', 'Title', 'Date', 'Start Time', 'End Time', 'Location', 'Notes', 'Metadata', 'Trip ID'],
    PACKING_ITEM_HEADERS: [], TRIP_BUDGET_HEADERS: [], TRIP_GIFT_HEADERS: [], TRIP_OUTFIT_HEADERS: [], PACKING_REVIEW_HEADERS: [], LEAVE_RUN_HEADERS: [], TRIP_RECS_HEADERS: [], TRIP_DECISION_HEADERS: [], TRIP_LIST_HEADERS: [],
    getSpreadsheet: () => ({ getSheetByName: n => sheets[n] || null }),
    ensureSheet: (ss, n) => sheets[n],
    veraStoreGet_: k => (k in store ? store[k] : null), veraStoreSet_: (k, v) => { store[k] = String(v); return true; },
    Utilities: { formatDate: () => '2026-12-07' }, Session: { getScriptTimeZone: () => 'UTC' },
  };
  vm.createContext(c);
  vm.runInContext(TRIPS, c);
  vm.runInContext(TIDS, c);
  vm.runInContext('ensureTripsSchema_ = function(s) { return s; };', c);
  c.__sheets = sheets; c.__store = store;
  return c;
}
const run = (c, code) => vm.runInContext(code, c);
const fresh = c => run(c, 'invalidateTripRegistry_()');

console.log('\nA merged trip answers as its survivor');
{
  const c = ctx();
  check('pure: a merged ID leads to its survivor; a chain too; an active or unknown ID is itself',
        c.tripSurvivorOf_({ 'TRIP-A': { status: 'active' }, 'TRIP-B': { status: 'merged:TRIP-A' }, 'TRIP-C': { status: 'merged: trip-b' } }, 'trip-c') === 'TRIP-A' && c.tripSurvivorOf_({ 'TRIP-A': { status: 'active' } }, 'TRIP-A') === 'TRIP-A' && c.tripSurvivorOf_({}, 'TRIP-X') === 'TRIP-X');
  check('…and a loop stops instead of hanging', ['TRIP-A', 'TRIP-B'].indexOf(c.tripSurvivorOf_({ 'TRIP-A': { status: 'merged:TRIP-B' }, 'TRIP-B': { status: 'merged:TRIP-A' } }, 'TRIP-A')) !== -1);
  check('a key that is only an alias on a merged trip resolves to the survivor', run(c, 'tripIdForKey_("2027-06-18|' + L + '")') === 'TRIP-AAAA00000001');
  check('…and so does the other weekend’s key', run(c, 'tripIdForKey_("2027-06-11|' + L + '")') === 'TRIP-AAAA00000001');
  check('a calendar event first registered on a merged trip resolves to the survivor', run(c, 'readTripRegistry_().byEventId["EV-TWO"]') === 'TRIP-AAAA00000001' && run(c, 'readTripRegistry_().byEventId["EV-OLD"]') === 'TRIP-AAAA00000001');
  check('other trips are untouched', run(c, 'tripIdForKey_("2027-03-01|Beach Trip")') === 'TRIP-DDDD00000004');
}

console.log('\nThe nightly fill: a merged ID moves, it isn’t a mismatch');
{
  const c = ctx();
  const rows = [['2027-06-18|' + L, 'TRIP-BBBB00000002'], ['2027-06-11|' + L, 'TRIP-AAAA00000001'], ['2027-03-01|Beach Trip', 'TRIP-AAAA00000001'], ['2027-03-01|Beach Trip', '']];
  c.__rows = rows;
  const r = run(c, 'tidFill_(__rows, 0, 1, tripIdForKey_, tidSurvivor_)');
  check('the merged ID is rewritten to the survivor and counted as moved, not mismatched', r.ids[0][0] === 'TRIP-AAAA00000001' && r.moved === 1, J(r));
  check('…a real disagreement is still a mismatch', r.mismatched === 1 && r.mismatches[0].row === 4, J(r.mismatches));
  check('…and a blank is still filled', r.ids[3][0] === 'TRIP-DDDD00000004' && r.filled === 2);
  check('without the survivor (as before), the merged ID would have been a mismatch', run(c, 'tidFill_(__rows.slice(0, 1), 0, 1, function(){ return "TRIP-AAAA00000001"; })').mismatched === 1);
}

console.log('\nOne trip, two possible weekends');
{
  const night = order => {
    const c = ctx();
    order.forEach(ev => {
      const d = ev === 'EV-ONE' ? ['2027-06-11', '2027-06-13'] : ['2027-06-18', '2027-06-20'];
      fresh(c);
      run(c, 'resolveTripId_({ label: ' + J(L) + ', startDate: "' + d[0] + '", endDate: "' + d[1] + '", eventIds: ["' + ev + '"] }, { mint: false })');
    });
    fresh(c);
    return run(c, 'readTripRegistry_().byId["TRIP-AAAA00000001"]');
  };
  const a = night(['EV-ONE', 'EV-TWO']), b = night(['EV-TWO', 'EV-ONE']);
  check('the trip keeps the span of both weekends, whichever event is read last', a.startDate === '2027-06-11' && a.endDate === '2027-06-20' && b.startDate === '2027-06-11' && b.endDate === '2027-06-20', J([a.startDate, a.endDate, b.startDate, b.endDate]));
  check('…each weekend’s key stays an alias', ['2027-06-11|' + L, '2027-06-18|' + L].every(k => a.aliases.indexOf(k) !== -1), J(a.aliases));
  check('pure: one event moves the trip; a known event of a two-event trip keeps the span', J(run(ctx(), 'tripSpanFor_({ label: "X", startDate: "2027-01-10", endDate: "2027-01-12" }, { startDate: "2027-02-01", endDate: "2027-02-03" }, 1)')) === J({ startDate: '2027-02-01', endDate: '2027-02-03', alias: '' })
        && J(run(ctx(), 'tripSpanFor_({ label: "X", startDate: "2027-01-10", endDate: "2027-01-12" }, { startDate: "2027-01-17", endDate: "2027-01-19" }, 2)')) === J({ startDate: '2027-01-10', endDate: '2027-01-19', alias: '2027-01-17|X' }));
  const remade = ctx();
  run(remade, 'touchTripRow_("TRIP-DDDD00000004", { label: "Beach Trip", startDate: "2027-04-01", endDate: "2027-04-05", eventIds: ["EV-BEACH-NEW"] })');
  fresh(remade);
  const rm = run(remade, 'readTripRegistry_().byId["TRIP-DDDD00000004"]');
  check('a re-made calendar entry (a new event on a one-event trip) still moves the trip', rm.startDate === '2027-04-01' && rm.endDate === '2027-04-05' && rm.eventIds.length === 2, J(rm));
  const one = ctx();
  run(one, 'touchTripRow_("TRIP-DDDD00000004", { label: "Beach Trip", startDate: "2027-04-01", endDate: "2027-04-05", eventIds: ["EV-BEACH"] })');
  fresh(one);
  check('…and a one-event trip whose dates move, moves', run(one, 'readTripRegistry_().byId["TRIP-DDDD00000004"].startDate') === '2027-04-01');
}

console.log('\nThe whole scan, on two nights in either order');
{
  const tm = () => {
    const h = ['Trip Key', 'Context', 'Notes', 'Updated Date', 'Traveler', 'Trip Budget', 'Trip Travellers', 'Outbound Mode', 'Return Mode', 'Luggage JSON', 'Characteristics', 'Trip ID'];
    const row = (k, id) => { const r = new Array(12).fill(''); r[0] = k; r[11] = id; return r; };
    return mkSheet([h, row('2027-06-11|' + L, 'TRIP-AAAA00000001'), row('2027-06-18|' + L, 'TRIP-BBBB00000002'), row('2027-03-01|Beach Trip', 'TRIP-DDDD00000004')]);
  };
  [['EV-ONE', 'EV-TWO'], ['EV-TWO', 'EV-ONE']].forEach((order, n) => {
    const meta = tm();
    const c = ctx({ TripMeta: meta });
    order.forEach(ev => { fresh(c); run(c, 'resolveTripId_({ label: ' + J(L) + ', startDate: "' + (ev === 'EV-ONE' ? '2027-06-11' : '2027-06-18') + '", endDate: "' + (ev === 'EV-ONE' ? '2027-06-13' : '2027-06-20') + '", eventIds: ["' + ev + '"] }, { mint: false })'); });
    fresh(c);
    const look = run(c, 'tripIdScan_(false)');
    check('night ' + (n + 1) + ': the read-only check counts the merged-ID row as having an ID, with no mismatch', look.blank === 0 && look.mismatched === 0 && look.withId === 3, J(look));
    const out = run(c, 'tripIdStampAll_()');
    check('…the nightly fill moves it to the survivor', out.mismatched === 0 && meta.v[2][11] === 'TRIP-AAAA00000001', J(meta.v.map(r => r[11])));
    check('…and the night is clean', c.__store.trip_ids_clean_since === '2026-12-07' && !('trip_ids_last_reset' in c.__store), J(c.__store));
  });
}

console.log('\nWhat reset it');
{
  const c = ctx();
  const scan = { blank: 1, mismatched: 1, tabs: [{ tab: 'TripMeta', mismatches: [{ row: 8, key: 'k1', id: 'TRIP-X', keyIs: 'TRIP-Y' }], unresolved: [{ row: 9, key: 'k2' }] }, { tab: 'Trip Gifts', skipped: 'column 11 is "Notes", not Trip ID' }] };
  const why = c.tidResetWhy_(scan, '2026-12-04');
  check('a night that isn’t clean names each row: tab, row, key, ID and why', why.date === '2026-12-04' && J(why.rows) === J([{ tab: 'TripMeta', row: 8, key: 'k1', id: 'TRIP-X', why: 'its key names TRIP-Y' }, { tab: 'TripMeta', row: 9, key: 'k2', id: '', why: 'its key names no trip' }, { tab: 'Trip Gifts', row: 0, key: '', id: '', why: 'skipped: column 11 is "Notes", not Trip ID' }]), J(why));
  check('…at most 5 rows, with how many more', (() => { const many = { blank: 7, mismatched: 0, tabs: [{ tab: 'Itinerary', unresolved: Array.from({ length: 7 }, (x, i) => ({ row: i + 2, key: 'k' })) }] }; const w = c.tidResetWhy_(many, 'd'); return w.rows.length === 5 && w.more === 2; })());
  check('…and a clean night has nothing to say', c.tidResetWhy_({ blank: 0, mismatched: 0, tabs: [] }, 'd') === null);
  run(c, 'tripIdRecordClean_(' + J(scan) + ')');
  check('the nightly run keeps it, and the clean count is cleared', (c.__store.trip_ids_last_reset ? JSON.parse(c.__store.trip_ids_last_reset).rows.length : 0) === 3 && c.__store.trip_ids_clean_since === undefined);
  check('the check route returns it', /lastReset: lastReset,/.test(TIDS) && /lastReset = JSON\.parse\(veraStoreGet_\(TID_RESET_KEY_\) \|\| 'null'\)/.test(TIDS));
  check('System › Checks › Trip IDs shows "Last reset …" with the rows', /className:"tid-last-reset"/.test(APP) && /'Last reset '\+tidNice_\(data\.lastReset\.date\)\+': '/.test(APP));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
