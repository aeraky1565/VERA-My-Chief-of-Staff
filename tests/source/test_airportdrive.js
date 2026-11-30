// AirportDrive.js: the typical trip to/from an airport at that weekday and hour (Distance Matrix with
// departure_time + best_guess traffic), per way of getting there, cached per weekday/quarter hour in
// TravelLegs, falling back cleanly; and the travel card using it ahead of the Config estimate.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const AD = read('AirportDrive.js'), WEB = read('WebApp.js'), APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));

let URLS = [], ROWS = [], CACHE = {}, CFG = {}, KEY = 'k', TRAFFIC, CHOICE = {};
const S = {
  JSON, String, Number, isNaN, Math, Date, Object, encodeURIComponent, parseInt,
  DISTANCE_MATRIX_URL: 'https://dm', TRAVEL_LEG_MAX_PLAUSIBLE_MINS: 360,
  normalizeTravelLocation_: s => String(s || '').replace(/\s+/g, ' ').trim(),
  travelLegKey_: (f, t, m) => f.toLowerCase() + '|' + t.toLowerCase() + '|' + m,
  loadTravelLegCache_: () => CACHE, getTravelLegsApiKey_: () => KEY,
  appendTravelLegRows_: rows => { ROWS = ROWS.concat(rows); },
  getConfigValues: () => CFG,
  airportTz_: c => ({ IAD: 'America/New_York', MAD: 'Europe/Madrid' }[c] || ''),
  Session: { getScriptTimeZone: () => 'America/New_York' },
  Utilities: { formatDate: (d, tz) => ({ 'America/New_York': '-0500', 'Europe/Madrid': '+0100' }[tz] || '+0000') },
  arState_: () => ({ choice: CHOICE }), arKey_: p => p.tripKey,
  fetchTracked_: (src, url) => { URLS.push(url); const dep = +/departure_time=(\d+)/.exec(url)[1]; const mins = TRAFFIC(dep, url);
    return { getContentText: () => JSON.stringify(mins === 'DENIED' ? { status: 'REQUEST_DENIED' } : { status: 'OK', rows: [{ elements: [{ status: 'OK', duration: { value: 2400 }, duration_in_traffic: { value: mins * 60 }, distance: { text: '27 mi' } }] }] }) }; },
};
vm.createContext(S);
try { vm.runInContext(AD, S); } catch (e) { check('AirportDrive.js loads', false, e.message); }

// slot: weekday + quarter hour, next future occurrence
const NOW = Date.UTC(2026, 10, 30, 16, 0);          // Mon 30 Nov 2026 16:00Z
let s = S.adSlot_('2026-12-01', 15 * 60 + 7, -300, NOW);
check('slot rounds to the quarter hour and names the weekday', s && s.label === 'Tue-15:00', JSON.stringify(s));
check('…and is that Tuesday 15:00 New York (20:00Z)', s.epoch === Date.UTC(2026, 11, 1, 20, 0) / 1000);
s = S.adSlot_('2026-11-23', 9 * 60, -300, NOW);
check('a past date asks for the same weekday and time next week', s.label === 'Mon-09:00' && s.epoch === Date.UTC(2026, 11, 7, 14, 0) / 1000, JSON.stringify(s));
s = S.adSlot_('2026-12-01', -30, -300, NOW);
check('a start before midnight is the day before', s.label === 'Mon-23:30');

// plan
const look = tbl => m => tbl(m);
let r = S.adPlan_({ dir: 'out', time: '15:00', mode: 'drive', guess: 40 }, m => (m >= 14 * 60 ? 45 : 70));
check('out: placed at 14:20 (45) then re-asked at 14:15 (45)', r.ok && r.road === 45, JSON.stringify(r));
r = S.adPlan_({ dir: 'out', time: '18:00', mode: 'drive', guess: 40 }, m => (m < 17 * 60 + 30 && m >= 15 * 60 ? 95 : 50));
check('out: a slower hour earlier wins (rush)', r.road === 95, JSON.stringify(r));
r = S.adPlan_({ dir: 'out', time: '15:00', mode: 'park', guess: 40, shuttle: 15 }, () => 40);
check('park adds the lot shuttle', r.total === 55 && r.extraLabel === 'lot shuttle');
r = S.adPlan_({ dir: 'out', time: '15:00', mode: 'uber', wait: 10 }, () => 40);
check('Uber adds waiting for the car going out', r.total === 50);
r = S.adPlan_({ dir: 'home', time: '15:00', mode: 'uber', wait: 10 }, () => 40);
check('…not on the way home', r.total === 40);
check('no answer → not ok (the card keeps its estimate)', S.adPlan_({ dir: 'out', time: '15:00', mode: 'drive' }, () => null).ok === false);

// the route
const reset = () => { URLS = []; ROWS = []; CACHE = {}; CFG = { home_address: '1 Main St, Reston VA', home_airports: 'IAD, DCA, BWI' }; KEY = 'k'; CHOICE = {}; };
reset();
TRAFFIC = dep => { const h = new Date(dep * 1000).getUTCHours() - 5; return h >= 15 && h < 19 ? 85 : 45; };   // NY rush
let out = S.webAirportDrive_({ dir: 'out', code: 'IAD', date: '2026-12-01', time: '16:30' });
check('6pm-ish flight: curb 16:30 Tue → rush hour drive', out.ok && out.road === 85 && out.mode === 'drive' && /^Tue 1[45]:/.test(out.slot), JSON.stringify(out));
check('asks with departure_time and best_guess traffic, from home to "IAD airport"', URLS.length === 2 && URLS.every(u => /traffic_model=best_guess/.test(u) && /origins=1%20Main%20St/.test(u) && /destinations=IAD%20airport/.test(u)), URLS[0]);
check('remembers the slot in TravelLegs', ROWS.length === 2 && /^driving@Tue-1[45]:\d\d$/.test(ROWS[0][2]), JSON.stringify(ROWS[0]));
const n = URLS.length; CACHE = {}; ROWS.forEach(rw => { CACHE[S.travelLegKey_(rw[0], rw[1], rw[2])] = { minutes: rw[3] }; });
out = S.webAirportDrive_({ dir: 'out', code: 'IAD', date: '2026-12-08', time: '16:30' });
check('the same slot next week comes from the tab, no call', out.ok && URLS.length === n && out.road === 85);
reset();
out = S.webAirportDrive_({ dir: 'out', code: 'IAD', date: '2026-12-01', time: '10:00' });
check('1pm-ish flight: midday drive', out.road === 45);
reset(); CHOICE = { 'T1': { mode: 'park' } }; CFG.travel_park_shuttle_IAD = 12;
out = S.webAirportDrive_({ dir: 'out', code: 'IAD', date: '2026-12-01', time: '10:00', tripKey: 'T1' });
check('the trip\'s Airport Ride choice (park) + IAD shuttle', out.mode === 'park' && out.total === 57, JSON.stringify(out));
reset(); CFG.travel_airport_mode = 'transit';
out = S.webAirportDrive_({ dir: 'out', code: 'IAD', date: '2026-12-01', time: '10:00' });
check('Config transit → mode=transit, no traffic model', out.mode === 'transit' && URLS.every(u => /mode=transit/.test(u) && !/traffic_model/.test(u)), URLS[0]);
reset(); TRAFFIC = () => 35;
out = S.webAirportDrive_({ dir: 'out', code: 'MAD', date: '2026-12-01', time: '09:00', from: 'Hotel Urban, Madrid' });
check('abroad: from where you stay to MAD, Madrid time', out.ok && URLS.every(u => /origins=Hotel%20Urban/.test(u)) && /^Tue 0[78]:/.test(out.slot), JSON.stringify(out));
check('abroad without a hotel address: says so', S.webAirportDrive_({ dir: 'out', code: 'MAD', date: '2026-12-01', time: '09:00' }).ok === false);
reset();
out = S.webAirportDrive_({ dir: 'home', code: 'IAD', date: '2026-12-01', time: '17:00' });
check('home: from the airport to home at that hour, one call', out.ok && URLS.length === 1 && /origins=IAD%20airport/.test(URLS[0]) && /destinations=1%20Main/.test(URLS[0]));
reset(); TRAFFIC = () => 'DENIED';
out = S.webAirportDrive_({ dir: 'out', code: 'IAD', date: '2026-12-01', time: '10:00' });
check('key refused: not ok, nothing cached', !out.ok && /REQUEST_DENIED/.test(out.error) && ROWS.length === 0, JSON.stringify(out));
reset(); KEY = ''; TRAFFIC = () => 40;
check('no Maps key: not ok, no calls', S.webAirportDrive_({ dir: 'out', code: 'IAD', date: '2026-12-01', time: '10:00' }).ok === false && URLS.length === 0);
reset(); CFG.home_address = '';
check('no home address: says so', /home_address/.test(S.webAirportDrive_({ dir: 'out', code: 'IAD', date: '2026-12-01', time: '10:00' }).error));
check('route registered', /case 'airport_drive':\s+return jsonOut_\(webAirportDrive_\(e\.parameter\)\)/.test(WEB));

// card side
const helpers = src => { const a = src.indexOf('// Leave-by / home-by for the travel card'), b = src.indexOf('function ActiveTravelCard('); return src.slice(a, b); };
const H = { JSON, String, Number, isNaN, Object, parseInt, Math, Date }; vm.createContext(H); vm.runInContext(helpers(APP), H);
const C = { transit_buffer_IAD: 40, terminal_buffer_IAD: 35, boarding_buffer: 30, boarding_buffer_intl: 50, intl_extra_IAD: 55, bags_buffer: 25, customs_buffer_IAD: 20, rush_extra_IAD: 60, home_airports: ['IAD'] };
const f = [{ location: 'IAD → MAD', date: '2026-12-01', startTime: '18:00', endTime: '07:00', metadata: '' }];
let d = H.travelDoorTimes_(f, C, { MAD: 'Spain' });
check('card: curb time sent to the server = departure − terminal − intl − boarding', d.out.curb === '15:40', d.out.curb);
check('card: without an answer, Config + rush (40 + 60)', d.out.transit === 40 && d.out.rush === 60);
d = H.travelDoorTimes_(f, C, { MAD: 'Spain' }, { out: { total: 85, modeLabel: 'driving', slot: 'Tue 14:15', extra: 0 } });
check('card: with an answer, typical traffic replaces Config and rush', d.out.transit === 85 && d.out.rush === 0 && d.out.time === '14:15', JSON.stringify(d.out));
check('card: breakdown names the typical slot', /85 min driving \(typical Tue 14:15 traffic\)/.test(H.travelOutParts_(d.out)), H.travelOutParts_(d.out));
const back = [{ location: 'MAD → IAD', date: '2026-12-04', startTime: '22:00', endTime: '06:30', metadata: '' }];
d = H.travelDoorTimes_(back, C, { MAD: 'Spain' });
check('card: home trip starts after bags + customs, overnight landing → next day', d.home.driveStart === '07:15' && d.home.landDate === '2026-12-05', JSON.stringify(d.home));
d = H.travelDoorTimes_(back, C, { MAD: 'Spain' }, { home: { total: 52, modeLabel: 'by Uber', slot: 'Sat 07:15', extra: 0 } });
check('card: home-by uses the typical trip home', d.home.transit === 52 && d.home.time === '08:07', JSON.stringify(d.home));
const items = [{ type: 'hotel', date: '2026-11-28', title: 'Hotel Urban', location: 'Carrera de S. Jerónimo 34, Madrid', metadata: JSON.stringify({ checkoutDate: '2026-12-01' }) }];
check('card: where you stayed last night is the starting point abroad', H.travelStayBefore_(items, '2026-12-01') === 'Carrera de S. Jerónimo 34, Madrid');
check('card: a stay that ended earlier is not used', H.travelStayBefore_(items, '2026-12-02') === '');
[APP, LITE].forEach((src, i) => {
  const w = i ? 'lite' : 'full';
  check(w + ': card asks airport_drive out and home', src.indexOf("action:'airport_drive',dir:'out'") !== -1 && src.indexOf("action:'airport_drive',dir:'home'") !== -1);
  check(w + ': final times use the answers', src.indexOf('var doors=travelDoorTimes_(todayFlights,cfg,airportCountries,driveTimes);') !== -1);
});
check('config editor: how you get to the airport, home and abroad', /key:'travel_airport_mode'/.test(APP) && /key:'travel_away_mode'/.test(APP) && /'travel_park_shuttle'/.test(APP));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
