// Travel › a trip › People to tell (TripTell.js): names matched to People (full name, unique first
// name, pick between two, not in People), the due day (when I land, a few days before, a week before,
// a date), the flags (from their day to the trip's end, never once done), saving, ticking (and a
// flag ticked by hand ticking its note), adding a name to People, and the wiring. Every name,
// number and trip is invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const TT = read('TripTell.js'), WEB = read('WebApp.js'), NR = read('NightlyRunner.js'), FT = read('FlagsTasks.js'), APP = read('docs/app.js'), SHARE = read('TripShare.js');

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;

const BOOK = [{ id: 'P1', name: 'Sarah Lind', phone: '555-0142' }, { id: 'P2', name: 'Peter Osei', phone: '555-0178' },
  { id: 'P3', name: 'Mike Tan', phone: '555-0101' }, { id: 'P4', name: 'Mike Alvarez', phone: '' }, { id: 'P5', name: 'Dana Reyes', phone: '555-0190' }];
const TRIP = { label: 'Lakeview Weekend', startDate: '2027-03-11', endDate: '2027-03-15' };
let STORE, FLAGWANT, HH, CONTACTS, TODAY;
function reset() {
  STORE = { 'Trip People': [['ID', 'Trip ID', 'Trip Key', 'Note', 'When', 'Date', 'Picks', 'Done', 'Done On', 'Created']], Flags: [['ID', 'Date', 'Source', 'Flag', 'Reason', 'Urgency', 'Done', 'x', 'Resolved', 'Key']] };
  FLAGWANT = null; HH = []; CONTACTS = []; TODAY = '2027-01-02';
}
function fakeSheet(name) {
  const grid = STORE[name];
  const range = (r, c, nr, nc) => ({
    getValues: () => Array.from({ length: nr || 1 }, (_, i) => Array.from({ length: nc || 1 }, (_, j) => ((grid[r - 1 + i] || [])[c - 1 + j]) ?? '')),
    setValues: v => { v.forEach((row, i) => row.forEach((x, j) => { while (grid.length < r + i) grid.push([]); grid[r - 1 + i][c - 1 + j] = x; })); },
    setValue: x => { while (grid.length < r) grid.push([]); grid[r - 1][c - 1] = x; } });
  return { getLastRow: () => grid.length, getRange: (r, c, nr, nc) => range(r, c, nr, nc), appendRow: row => { grid.push(row.slice()); }, deleteRow: r => { grid.splice(r - 1, 1); } };
}
function ctx() {
  const c = vm.createContext({ console, JSON, Math, Date, Object, String, Number, Array, RegExp, Logger: { log() {} },
    Session: { getScriptTimeZone: () => 'America/New_York' }, Utilities: { formatDate: () => TODAY }, TABS: { FLAGS: 'Flags' } });
  vm.runInContext(TT + `
    function getSpreadsheet() { return { getSheetByName: n => SHEET(n) }; }
    function ensureSheet(ss, name) { return SHEET(name); }
    function tiSchema_(sh) { return sh; }
    function tiRows_(sheet, width) { return sheet.getLastRow() < 2 ? [] : sheet.getRange(2, 1, sheet.getLastRow() - 1, width).getValues(); }
    function tiLocked_(fn) { return fn(); }
    var _n = 0; function tiMintId_(p) { return p + (++_n); }
    function roBook_() { return BOOK_(); }
    function getTripById_(id) { return id === 'TRIP-1' ? TRIP_() : null; }
    function upsertKeyedFlags_(sheet, prefix, source, wanted) { WANT(prefix, source, wanted); }
    function webSaveHousehold_(b) { return HHS(b); }
    function webSaveContact_(b) { return CON(b); }
  `, c);
  c.SHEET = n => STORE[n] ? fakeSheet(n) : null; c.BOOK_ = () => BOOK; c.TRIP_ = () => TRIP;
  c.WANT = (p, s, w) => { FLAGWANT = { p, s, w }; };
  c.HHS = b => { HH.push(b); return { ok: true, id: 'HH-9' }; }; c.CON = b => { CONTACTS.push(b); return { ok: true, id: 'P-9' }; };
  return c;
}
const run = (c, e, v) => { Object.assign(c, v || {}); return vm.runInContext(e, c); };

console.log('\nNames matched to People');
{
  reset(); const c = ctx();
  const m = run(c, 'ttMatch_(N, B, {}, ["Lakeview Weekend"])', { N: 'Tell Sarah, Peter and Mike I’m in town for the Lakeview Weekend', B: BOOK });
  check('a unique first name matches, with the number', m[0].status === 'matched' && m[0].person.name === 'Sarah Lind' && m[0].person.phone === '555-0142', J(m[0]));
  check('…Peter too', m[1].status === 'matched' && m[1].person.id === 'P2');
  check('two people named Mike: you pick', m[2].status === 'ambiguous' && J(m[2].options.map(o => o.id)) === J(['P3', 'P4']), J(m[2]));
  check('“Tell”, “I’m”, the trip’s own words are not names', m.length === 3, J(m.map(x => x.text)));
  const full = run(c, 'ttMatch_("Dinner with Mike Alvarez and Dana", B, {}, [])');
  check('a full name wins over the first-name clash', full[0].status === 'matched' && full[0].person.id === 'P4' && full.length === 2 && full[1].person.id === 'P5', J(full));
  check('a pick on the note settles the clash', (run(c, 'ttMatch_("tell Mike", B, { Mike: "P3" }, [])')[0].person || {}).id === 'P3');
  const un = run(c, 'ttMatch_("let Jo know I land Thursday", B, {}, [])');
  check('a name not in People stays as text (Thursday is not a name)', un.length === 1 && un[0].text === 'Jo' && un[0].status === 'unmatched', J(un));
  check('“Sarah’s” still means Sarah', run(c, 'ttMatch_("stop by Sarah’s place", B, {}, [])')[0].person.id === 'P1');
  // A full name side by side is one person, never split into a first name and a second name.
  const sg = run(c, 'ttMatch_("Tell Sarah Nader, Peter Kim and Jo Park that I am in town", B, {}, [])');
  check('a full name not in People stays whole, not “Sarah” + “Nader”', sg.length === 3 && sg[0].text === 'Sarah Nader' && sg[0].status === 'unmatched', J(sg));
  check('…and People with that first name are only offered', J((sg[0].maybe || []).map(o => o.id)) === J(['P1']) && J((sg[1].maybe || []).map(o => o.id)) === J(['P2']), J(sg));
  check('…a full name with no first-name match offers nothing', sg[2].text === 'Jo Park' && (sg[2].maybe || []).length === 0, J(sg[2]));
  check('picking the offered one matches it', (run(c, 'ttMatch_("tell Sarah Nader", B, { "Sarah Nader": "P1" }, [])')[0].person || {}).id === 'P1');
  check('a comma keeps two people apart', run(c, 'ttMatch_("tell Sarah, Nader", B, {}, [])').map(x => x.text).join('|') === 'Sarah|Nader');
  check('“Steve George’s” is still Steve George', run(c, 'ttMatch_("see Steve George’s kids", B, {}, [])').map(x => x.text).join('|') === 'Steve George');
  check('the numbers line says what’s missing', run(c, 'ttNumbers_(M)', { M: m }) === 'Sarah Lind 555-0142 · Peter Osei 555-0178 · Mike (pick which one on the trip)');
}
console.log('\nThe day a note is due');
{
  reset(); const c = ctx();
  check('when I land = the first day', run(c, 'ttDue_("land", "", T)', { T: TRIP }) === '2027-03-11');
  check('a few days before = 3 days before', run(c, 'ttDue_("few", "", T)') === '2027-03-08');
  check('a week before = 7 days before', run(c, 'ttDue_("week", "", T)') === '2027-03-04');
  check('on a date stays put, whatever the trip', run(c, 'ttDue_("date", "2027-03-13", T)') === '2027-03-13');
}
console.log('\nThe flags');
{
  reset(); const c = ctx();
  const mk = (id, when, extra) => Object.assign({ id, note: 'tell Sarah I’m in town', when, date: '', done: false, trip: TRIP, names: [{ text: 'Sarah', status: 'matched', person: { id: 'P1', name: 'Sarah Lind', phone: '555-0142' } }] }, extra || {});
  const N = [mk('A', 'land'), mk('B', 'week'), mk('C', 'land', { done: true }), mk('D', 'date', { date: '2027-03-20' })];
  const before = run(c, 'ttFlags_(N, "2027-03-03")', { N });
  check('nothing before its day', J(Object.keys(before)) === '[]');
  const onLand = run(c, 'ttFlags_(N, "2027-03-11")');
  check('on the day: the land note and the week-before one still open; never a done one', J(Object.keys(onLand).sort()) === J(['TRIPTELL|A', 'TRIPTELL|B']), J(Object.keys(onLand)));
  check('the flag names the trip and the note, with the number', onLand['TRIPTELL|A'].flag === '📍 Lakeview Weekend: tell Sarah I’m in town' && /^Sarah Lind 555-0142\. From your Lakeview Weekend trip/.test(onLand['TRIPTELL|A'].reason) && onLand['TRIPTELL|A'].due === '2027-03-11', J(onLand['TRIPTELL|A']));
  check('gone once the trip ends', J(Object.keys(run(c, 'ttFlags_(N, "2027-03-16")'))) === '[]');
  check('a date after the trip still flags on its day', J(Object.keys(run(c, 'ttFlags_(N, "2027-03-20")'))) === J(['TRIPTELL|D']));
}
console.log('\nSaving, ticking, adding a name');
{
  reset(); const c = ctx();
  const r = run(c, 'webTripTellSave_({ tripId: "TRIP-1", tripKey: "2027-03-11|Lakeview Weekend", note: "tell Sarah and Mike I’m in town", when: "few" })');
  check('saved, and says when the flag comes', r.ok && /will be a flag on Mon Mar 8\./.test(r.saved), J(r));
  check('one row, keyed by trip ID and key', STORE['Trip People'].length === 2 && STORE['Trip People'][1][1] === 'TRIP-1' && STORE['Trip People'][1][4] === 'few');
  check('a note needs words', /Write who to tell/.test(run(c, 'webTripTellSave_({ tripId: "TRIP-1", note: " " })').error));
  check('on a date needs the date', /Pick the date/.test(run(c, 'webTripTellSave_({ tripId: "TRIP-1", note: "x", when: "date" })').error));
  const v = run(c, 'webTripTell_({ tripId: "TRIP-1" })');
  check('the trip lists it with its due day and names', v.notes.length === 1 && v.notes[0].due === '2027-03-08' && v.notes[0].names[1].status === 'ambiguous', J(v.notes[0]));
  run(c, 'webTripTellSave_({ id: "TT-1", note: "tell Sarah and Mike I’m in town", when: "few", picks: { Mike: "P4" } })');
  check('a pick is kept on the note', (run(c, 'webTripTell_({ tripId: "TRIP-1" })').notes[0].names[1].person || {}).id === 'P4');
  TODAY = '2027-03-08'; run(c, 'ttNightly_()');
  check('the nightly run raises it on its day', FLAGWANT && FLAGWANT.p === 'TRIPTELL|' && FLAGWANT.s === 'People to tell' && !!FLAGWANT.w['TRIPTELL|TT-1'], J(FLAGWANT));
  const d = run(c, 'webTripTellDone_({ id: "TT-1", done: true })');
  check('ticking it says so and clears the flag', d.ok && /Its flag is cleared/.test(d.saved) && STORE['Trip People'][1][7] === 'Yes' && !FLAGWANT.w['TRIPTELL|TT-1'], J(d));
  // A flag ticked by hand ticks its note.
  run(c, 'webTripTellDone_({ id: "TT-1", done: false })');
  check('unticked, it flags again', !!FLAGWANT.w['TRIPTELL|TT-1']);
  STORE.Flags.push(['F1', '', '', '', '', '', '', '', 'Yes', 'TRIPTELL|TT-1']);
  run(c, 'ttNightly_()');
  check('resolved on the Flags page → the note is ticked too', STORE['Trip People'][1][7] === 'Yes' && !FLAGWANT.w['TRIPTELL|TT-1']);
  run(c, 'webTripTellDone_({ id: "TT-1", done: false })');
  check('…and unticking reopens that flag row, so it isn’t ticked again', STORE.Flags[1][8] === 'No' && STORE['Trip People'][1][7] === '' && !!FLAGWANT.w['TRIPTELL|TT-1'], J(STORE.Flags[1]));
  const a = run(c, 'webTripTellAddPerson_({ name: "Jo Park", phone: "555-0133" })');
  check('+ Add to People: a household of their own, then the person, and says so', a.ok && (HH[0] || {}).household === 'Jo Park' && (CONTACTS[0] || {}).householdId === 'HH-9' && (CONTACTS[0] || {}).name === 'Jo Park' && /Added Jo Park to People with their number/.test(a.saved), J([HH, CONTACTS, a]));
  const del = run(c, 'webTripTellDelete_({ id: "TT-1" })');
  check('removing says so', del.ok && /Removed/.test(del.saved) && STORE['Trip People'].length === 1);
}

console.log('\nWiring');
check('GET trip_tell is routed', /case 'trip_tell':\s+return jsonOut_\(webTripTell_\(e\.parameter \|\| \{\}\)\)/.test(WEB));
check('saves, ticks, removes and adds are owner only', ['webTripTellSave_', 'webTripTellDone_', 'webTripTellDelete_', 'webTripTellAddPerson_'].every(f => new RegExp('peopleOwnerOnly_\\(\\) \\|\\| ' + f + '\\(body\\)').test(WEB)));
check('the nightly run raises the flags', /S\('ttNightly_', 3, function\(\) \{ ttNightly_\(\); \}\)/.test(NR));
check('the flag kind is known', /prefix: 'TRIPTELL\|'/.test(FT));
check('the box sits on the trip’s Summary', /viewMode==='summary'&&React\.createElement\(TripTellBox,\{trip:trip,apiUrl:apiUrl,apiToken:apiToken\}\)/.test(APP));
check('the shared itinerary never reads it', !/Trip People|trip_tell|TripTell/.test(SHARE));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
