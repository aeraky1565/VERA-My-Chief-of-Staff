// #249 bug: the Trip IDs "clean since" date reset every night. The VERA State tab turns a
// saved "2026-12-21" into a date on rows past its text-format range, and the read-back
// "Mon Dec 21 2026 00:00:00 GMT-0500" failed the date check, so each night restarted the
// count at 0. Pins:
//  - veraStoreGet_ reads a date cell back as the yyyy-MM-dd that was saved (a timestamp
//    as its ISO text);
//  - veraStoreSet_ makes the cell plain text, so the value stays as written;
//  - three clean nights in a row through tripIdRecordClean_ keep the first night's date,
//    and webTripIdCheck_ counts 2 nights on the third day.
// Invented values.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n))
                             : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));

// Sheets-like: a date-looking string becomes a Date unless the cell is plain text ('@').
// Times are local to the fake zone (UTC here) for a stable test.
function asSheets(v, fmt) {
  if (fmt === '@' || typeof v !== 'string') return v;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : v;
}
function fakeState(rows) {
  const grid = (rows || [['Key', 'Value', 'Updated']]).map(r => r.slice()), fmt = {};
  const cellSet = (r, c, v) => { grid[r - 1] = grid[r - 1] || []; grid[r - 1][c - 1] = asSheets(v, fmt[r + ',' + c]); };
  const sh = { grid, fmt,
    getLastRow: () => grid.length, getMaxRows: () => 1000,
    getRange: (r, c, nr, nc) => ({
      getValues: () => grid.slice(r - 1, r - 1 + (nr || 1)).map(x => { const o = []; for (let i = 0; i < (nc || 1); i++) o.push(x[c - 1 + i] == null ? '' : x[c - 1 + i]); return o; }),
      getValue: () => (grid[r - 1] || [])[c - 1],
      setValues: v => v.forEach((row, i) => row.forEach((x, k) => cellSet(r + i, c + k, x))),
      setValue: v => cellSet(r, c, v),
      setNumberFormat: f => { for (let i = 0; i < (nr || 1); i++) for (let k = 0; k < (nc || 1); k++) fmt[(r + i) + ',' + (c + k)] = f; },
    }),
    appendRow: row => { grid.push([]); row.forEach((x, k) => cellSet(grid.length, k + 1, x)); },
    hideSheet: () => {},
  };
  return sh;
}
const pad = n => String(n).padStart(2, '0');
const fmtDate = (d, tz, f) => f.replace('yyyy', d.getUTCFullYear()).replace('MM', pad(d.getUTCMonth() + 1)).replace('dd', pad(d.getUTCDate()))
  .replace('HH', pad(d.getUTCHours())).replace('mm', pad(d.getUTCMinutes())).replace('ss', pad(d.getUTCSeconds()));

function ctx(sh, today) {
  const props = {};
  const c = { String, Object, JSON, Array, Date, Math, RegExp, Error, isNaN, isFinite, parseInt,
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); }, deleteProperty: k => { delete props[k]; } }) },
    getSpreadsheet: () => ({ getSheetByName: n => (n === 'VERA State' ? sh : null), insertSheet: () => sh }),
    ensureSheet: () => sh,
    Logger: { log: () => {} },
    LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock: () => {}, releaseLock: () => {} }) },
    SpreadsheetApp: { flush: () => {} },
    Session: { getScriptTimeZone: () => 'UTC' },
    Utilities: { formatDate: fmtDate },
    TABS: { CONFIG: 'Config', VERA_STATE: 'VERA State' },
    _configCache_: null,
  };
  c.__props = props;
  vm.createContext(c);
  vm.runInContext(read('Settings.js'), c);
  vm.runInContext(read('TripIds.js'), c);
  c.tidToday_ = () => today;
  return c;
}

console.log('\nreading a date cell back');
{
  const sh = fakeState([['Key', 'Value', 'Updated'], ['trip_ids_clean_since', new Date(Date.UTC(2026, 11, 21)), 'x'], ['SOME_STAMP', new Date(Date.UTC(2026, 11, 21, 6, 30)), 'x']]);
  const c = ctx(sh, '2026-12-21');
  check('a date cell reads as the yyyy-MM-dd that was saved', c.veraStoreGet_('trip_ids_clean_since') === '2026-12-21', c.veraStoreGet_('trip_ids_clean_since'));
  check('a date with a time reads as its ISO text', c.veraStoreGet_('SOME_STAMP') === '2026-12-21T06:30:00.000Z', c.veraStoreGet_('SOME_STAMP'));
}

console.log('\nwriting keeps it text');
{
  const sh = fakeState();
  const c = ctx(sh, '2026-12-21');
  const ok = c.veraStoreSet_('trip_ids_clean_since', '2026-12-21');
  const cell = sh.grid[1][1];
  check('the saved value stays the text it was', typeof cell === 'string' && cell === '2026-12-21', String(cell));
  check('the cell is plain text', sh.fmt['2,2'] === '@');
  check('the write reports it landed in the tab (no Script Property fallback)', ok === true && !('trip_ids_clean_since' in c.__props), JSON.stringify(c.__props));
}

console.log('\nthree clean nights in a row');
{
  const sh = fakeState();
  const clean = { blank: 0, mismatched: 0, tabs: [{ tab: 'Itinerary' }] };
  ['2026-12-21', '2026-12-22', '2026-12-23'].forEach(day => {
    const c = ctx(sh, day);   // a fresh run each night: nothing cached between them
    c.tripIdRecordClean_(clean);
  });
  const c = ctx(sh, '2026-12-23');
  check('the clean-since date stays on the first night', c.veraStoreGet_('trip_ids_clean_since') === '2026-12-21', c.veraStoreGet_('trip_ids_clean_since'));
  c.tripIdScan_ = () => ({ tabs: [{ tab: 'Itinerary', rows: 3, withId: 3, blank: 0 }], withId: 3, blank: 0, mismatched: 0, filled: 0 });
  const out = c.webTripIdCheck_();
  check('the panel counts 2 of 7 nights', out.cleanSince === '2026-12-21' && out.cleanDays === 2 && !out.ready, JSON.stringify(out).slice(0, 200));
}
{
  // The row as it is in the sheet today (already a date): the next clean night keeps it.
  const sh = fakeState([['Key', 'Value', 'Updated'], ['trip_ids_clean_since', new Date(Date.UTC(2026, 11, 21)), 'x']]);
  const c = ctx(sh, '2026-12-22');
  c.tripIdRecordClean_({ blank: 0, mismatched: 0, tabs: [] });
  check('a date already in the tab keeps counting', ctx(sh, '2026-12-22').veraStoreGet_('trip_ids_clean_since') === '2026-12-21');
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
