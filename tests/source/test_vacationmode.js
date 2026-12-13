// Automatic Away mode (Pacing.js checkVacationMode_): a trip is "on" for its real dates from the
// Trips registry (the calendar), with Itinerary rows counted toward their trip even under an old
// key; of two trips on at once, the one ending last; a Victoria-only trip doesn't count. Before,
// only Itinerary rows counted, so a calendar trip with one stale row looked one day long.
// Every trip here is invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const PACING = fs.readFileSync(path.join(ROOT, 'Pacing.js'), 'utf8');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
function fnSrc(src, name) { const a = src.indexOf('function ' + name + '('); let d = 0, j = src.indexOf('{', src.indexOf(')', a)); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); }
const ITINERARY_HEADERS = ['ID', 'Trip Key', 'Type', 'Title', 'Date', 'Start Time', 'End Time', 'Location', 'Notes', 'Metadata', 'Trip ID'];

function run(o) {
  const RealDate = Date, NOW = o.today + 'T12:00:00';
  class FixedDate extends RealDate { constructor(...a) { if (a.length) super(...a); else super(NOW); } static now() { return new RealDate(NOW).getTime(); } }
  const state = Object.assign({}, o.state || {});
  const sheet = rows => ({ getLastRow: () => rows.length + 1, getRange: () => ({ getValues: () => rows }) });
  const pad = d => String(d).padStart(2, '0');
  const C = {
    Date: FixedDate, String, Number, Object, Array, JSON, Math, isNaN, RegExp,
    TABS: { TRIP_META: 'Trip Meta', ITINERARY: 'Itinerary' }, TRIP_META_HEADERS: ['Trip Key', 'a', 'b', 'c', 'Traveler'], ITINERARY_HEADERS,
    getSpreadsheet: () => ({ getSheetByName: n => n === 'Itinerary' ? sheet(o.itinerary || []) : n === 'Trip Meta' ? sheet(o.meta || []) : null }),
    veraStateProps_: () => ({ getProperty: k => (k in state ? state[k] : null), setProperties: p => Object.assign(state, p), deleteProperty: k => { delete state[k]; } }),
    Session: { getScriptTimeZone: () => 'UTC' },
    Utilities: { formatDate: d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) },
    Logger: { log() {} }, appendMemoryEvent_() {}, MEMORY_TYPE: {}, awayCloseIfEnded_() {},
    readTripRegistry_: () => ({ rows: o.trips || [], byId: Object.fromEntries((o.trips || []).map(t => [t.tripId, t])), byAlias: o.aliases || {} }),
    tripIdCellOf_: v => /^TRIP-[0-9A-Z]+$/.test(String(v || '').trim().toUpperCase()) ? String(v).trim().toUpperCase() : '',
  };
  vm.createContext(C);
  vm.runInContext(fnSrc(PACING, 'checkVacationMode_') + '\ncheckVacationMode_();', C);
  return state;
}

const CHI = { tripId: 'TRIP-AAA111', label: 'Winter in Chicago', startDate: '2027-12-13', endDate: '2027-12-18', status: 'active' };
console.log('\nthe trip’s real dates');
let st = run({ today: '2027-12-13', trips: [CHI], itinerary: [['I1', '2027-12-19|Winter in Chicago', 'hotel', 'Airbnb Stay', '2027-12-13', '', '', '', '', '', 'TRIP-AAA111']] });
check('a calendar trip with one stale Itinerary row is on, until its real end, under its current key', st.VACATION_MODE_ACTIVE === 'true' && st.VACATION_MODE_ENDS === '2027-12-18' && st.VACATION_TRIP_NAME === '2027-12-13|Winter in Chicago', JSON.stringify(st));
st = run({ today: '2027-12-16', trips: [CHI] });
check('a trip with no Itinerary rows at all is on, mid-trip', st.VACATION_MODE_ACTIVE === 'true' && st.VACATION_MODE_ENDS === '2027-12-18');
st = run({ today: '2027-12-13', trips: [CHI], aliases: { '2027-12-19|Winter in Chicago': 'TRIP-AAA111' }, itinerary: [['I1', '2027-12-19|Winter in Chicago', 'hotel', 'Airbnb Stay', '2027-12-13', '', '', '', '', '', '']] });
check('…a row under an old key with no Trip ID still counts toward its trip (by the old key)', st.VACATION_TRIP_NAME === '2027-12-13|Winter in Chicago' && st.VACATION_MODE_ENDS === '2027-12-18', JSON.stringify(st));
st = run({ today: '2027-12-13', trips: [CHI], itinerary: [['I9', '2027-12-19|Winter in Chicago', 'dining', 'Late dinner', '2027-12-20', '', '', '', '', '', 'TRIP-AAA111']] });
check('an Itinerary row past the registry’s end (even under an old key) stretches the same trip', st.VACATION_MODE_ENDS === '2027-12-20' && st.VACATION_TRIP_NAME === '2027-12-13|Winter in Chicago', JSON.stringify(st));
st = run({ today: '2027-12-19', trips: [CHI], state: { VACATION_MODE_ACTIVE: 'true', VACATION_TRIP_NAME: '2027-12-13|Winter in Chicago', VACATION_MODE_ENDS: '2027-12-18' } });
check('the day after it ends: off', st.VACATION_MODE_ACTIVE === 'false' && !st.VACATION_TRIP_NAME);
st = run({ today: '2027-12-13', trips: [Object.assign({}, CHI, { status: 'cancelled' })] });
check('a cancelled trip doesn’t count', st.VACATION_MODE_ACTIVE === 'false');
st = run({ today: '2027-12-14', trips: [{ tripId: 'TRIP-BBB222', label: 'Day out', startDate: '2027-12-14', endDate: '2027-12-14', status: 'active' }, CHI] });
check('two trips on at once: the one that ends last', st.VACATION_MODE_ENDS === '2027-12-18' && st.VACATION_TRIP_NAME === '2027-12-13|Winter in Chicago', JSON.stringify(st));
st = run({ today: '2027-12-13', trips: [CHI], meta: [['2027-12-13|Winter in Chicago', '', '', '', 'Victoria']] });
check('a Victoria-only trip doesn’t make you away', st.VACATION_MODE_ACTIVE === 'false');
st = run({ today: '2027-12-13', trips: [], itinerary: [['I1', '2027-12-12|Old Weekend', 'hotel', 'Inn', '2027-12-12', '', '', '', '', '', ''], ['I2', '2027-12-12|Old Weekend', 'hotel', 'Inn', '2027-12-14', '', '', '', '', '', '']] });
check('no registry: the Itinerary alone still works, as before', st.VACATION_MODE_ACTIVE === 'true' && st.VACATION_MODE_ENDS === '2027-12-14');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
