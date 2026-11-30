// Leave-by / home-by on the travel card: getting there + terminal (+ international check-in when a leg
// crosses a border) going out, never customs (except at a US preclearance airport); landing + bags
// (+ customs only when the last leg came from abroad) + getting home, only when landing at a home
// airport. Flights from other airports use that airport's keys or the general ones. Same code in the
// full and lite dashboards; the server looks up airport countries and sends home airports/country.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html'), WEB = read('WebApp.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));

const helpers = s => { const a = s.indexOf('// Leave-by / home-by for the travel card'), b = s.indexOf('function ActiveTravelCard('); return a === -1 || b === -1 || b < a ? '' : s.slice(a, b); };
check('the helpers are word for word the same in both dashboards', helpers(APP) && helpers(APP) === helpers(LITE));
const S = { JSON, String, Number, isNaN, Object, parseInt, Math };
vm.createContext(S);
try { vm.runInContext(helpers(APP), S); } catch (e) { check('helpers load', false, e.message); }
const T = (flights, cfg, countries) => S.travelDoorTimes_(flights, cfg, countries);

const CFG = { transit_buffer: 60, transit_buffer_IAD: 40, transit_buffer_DCA: 30, transit_buffer_BWI: 75,
  terminal_buffer: 50, terminal_buffer_IAD: 60, customs_buffer: 20, customs_buffer_IAD: 20,
  intl_extra: 45, bags_buffer: 20, boarding_buffer: 30, boarding_buffer_intl: 50, home_airports: ['IAD', 'DCA', 'BWI'], home_country: 'United States' };
const C = { LHR: 'United Kingdom', CDG: 'France', ORD: 'United States', YYZ: 'Canada', DUB: 'Ireland', MIA: 'United States' };
const fl = (loc, s, e) => ({ location: loc, startTime: s, endTime: e, metadata: '' });

let r = T([fl('IAD → ORD', '10:00', '11:30')], CFG, C);
check('domestic from home: 40 drive + 60 terminal + 30 boarding = 130 → 07:50', r.out && r.out.time === '07:50' && r.out.total === 130 && r.out.boarding === 30, JSON.stringify(r.out));
check('domestic: no international extra, no customs going out', r.out.intlExtra === 0 && r.out.customs === 0);
check('landing away: no home-by', r.home === null);

r = T([fl('IAD → LHR', '18:00', '06:30')], CFG, C);
check('international from home: 40+60+45 check-in+50 intl boarding = 195 → 14:45', r.out.time === '14:45' && r.out.intl === true && r.out.boarding === 50, JSON.stringify(r.out));
check('customs is never counted going out', r.out.customs === 0);

r = T([fl('IAD → ORD', '07:00', '08:30'), fl('ORD → LHR', '10:00', '23:00')], CFG, C);
check('connecting to an international leg counts as international at the first airport', r.out.intlExtra === 45 && r.out.airport === 'IAD');
check('…but boarding follows the first flight (domestic)', r.out.boarding === 30 && r.out.boardingIntl === false);

r = T([fl('LHR → IAD', '11:00', '14:00')], CFG, C);
check('away international departure: general 60 + 50 + 45 + 50 boarding → 205 before, from where you stay', r.out.total === 205 && r.out.fromHome === false && r.out.time === '07:35', JSON.stringify(r.out));
check('home by from abroad: 20 bags + 20 customs (IAD) + 40 drive → 15:20', r.home && r.home.time === '15:20' && r.home.customs === 20 && r.home.intl === true, JSON.stringify(r.home));

r = T([fl('LHR → ORD', '09:00', '12:00'), fl('ORD → IAD', '14:00', '17:00')], CFG, C);
check('customs on the connection, not at home: last leg domestic → no customs', r.home.customs === 0 && r.home.time === '18:00', JSON.stringify(r.home));

r = T([fl('CDG → LHR', '09:00', '09:30')], CFG, C);
check('flight between two foreign countries is international; general keys', r.out.intlExtra === 45 && r.out.transit === 60 && r.out.terminal === 50 && r.home === null);

r = T([fl('YYZ → IAD', '12:00', '13:30')], CFG, C);
check('preclearance airport: US customs before you board (+20 out)', r.out.customs === 20 && r.out.total === 60 + 50 + 45 + 20 + 50, JSON.stringify(r.out));
check('preclearance: no customs on landing', r.home.customs === 0 && r.home.preclear === true);

r = T([fl('MIA → BWI', '12:00', '14:30')], CFG, C);
check('domestic home-by at BWI: 20 bags + 75 drive, no customs', r.home.total === 95 && r.home.customs === 0 && r.home.time === '16:05', JSON.stringify(r.home));

r = T([fl('IAD → LHR', '18:00', '06:30')], Object.assign({}, CFG, { transit_buffer_LHR: 90 }), C);
check('per-airport keys for away airports are used too', T([fl('LHR → CDG', '10:00', '12:00')], Object.assign({}, CFG, { transit_buffer_LHR: 90 }), C).out.transit === 90);

r = T([fl('IAD → XYZ', '10:00', '12:00')], CFG, {});
check('unknown country: no international extra, flagged unknown', r.out.intlExtra === 0 && r.out.intlUnknown === true);
r = T([{ title: 'UA 1 IAD → LHR', location: '', startTime: '18:00', endTime: '06:00', metadata: '' }], CFG, C);
check('codes come from the title when the location has none', r.out.airport === 'IAD' && r.out.intl === true);
r = T([{ title: '', location: 'Dulles', startTime: '18:00', endTime: '06:00', metadata: JSON.stringify({ origin: 'IAD', dest: 'LHR' }) }], CFG, C);
check('codes from the flight metadata win', r.out.intl === true);
check('no flights: nothing', T([], CFG, C).out === null);
check('wraps past midnight', T([fl('IAD → ORD', '01:00', '02:00')], CFG, C).out.time === '22:50');
check('boarding per airport wins', T([fl('IAD → ORD', '10:00', '11:00')], Object.assign({}, CFG, { boarding_buffer_IAD: 40 }), C).out.boarding === 40);
check('boarding defaults: 30 domestic, 50 international', T([fl('IAD → ORD', '10:00', '11:00')], {}, C).out.boarding === 30 && T([fl('IAD → LHR', '10:00', '11:00')], {}, C).out.boarding === 50);

// Weekday rush hour (2026-12-01 is a Tuesday, 2026-12-05 a Saturday)
const RC = Object.assign({}, CFG, { intl_extra_IAD: 55, rush_extra: 30, rush_extra_IAD: 60, rush_hours: '06:30-09:30, 15:00-19:00' });
const dfl = (loc, d, s, e) => ({ location: loc, date: d, startTime: s, endTime: e, metadata: '' });
r = T([dfl('IAD → LHR', '2026-12-01', '13:00', '01:00')], RC, C);
check('1pm international Tuesday from IAD: 40+60+55+50 = 205, no rush → 09:35', r.out.rush === 0 && r.out.time === '09:35', JSON.stringify(r.out));
r = T([dfl('IAD → LHR', '2026-12-01', '18:00', '06:00')], RC, C);
check('6pm international Tuesday: the drive falls in rush hour → +60', r.out.rush === 60 && r.out.total === 265 && r.out.time === '13:35', JSON.stringify(r.out));
check('…and the breakdown says so', /40 min getting there \+ 60 rush hour/.test(S.travelOutParts_(r.out)));
r = T([dfl('IAD → LHR', '2026-12-05', '18:00', '06:00')], RC, C);
check('Saturday: no rush hour', r.out.rush === 0);
r = T([dfl('LHR → IAD', '2026-12-01', '13:00', '16:00')], RC, C);
check('drive home in rush hour: 16:00 + 20 + 20 → drive 16:40 → +60', r.home.rush === 60 && r.home.time === '18:20', JSON.stringify(r.home));
r = T([dfl('LHR → IAD', '2026-12-01', '09:00', '12:00')], RC, C);
check('drive home at midday: no rush', r.home.rush === 0);
r = T([dfl('CDG → LHR', '2026-12-01', '19:00', '19:30')], RC, C);
check('away airport uses the general rush extra', r.out.rush === 30, JSON.stringify(r.out));
r = T([dfl('IAD → LHR', '2026-12-01', '18:00', '06:00')], Object.assign({}, RC, { rush_hours: '07:00-09:00' }), C);
check('rush hours come from Config', r.out.rush === 0);
r = T([dfl('LHR → IAD', '2026-12-04', '22:00', '07:00')], RC, C);
check('overnight landing counts the next day (Friday night → Saturday morning: no rush)', r.home.rush === 0, JSON.stringify(r.home));
r = T([dfl('LHR → IAD', '2026-12-06', '22:00', '07:00')], RC, C);
check('Sunday night → Monday 07:40 drive: rush', r.home.rush === 60, JSON.stringify(r.home));
check('server passes rush hours as text', /cfgKey === 'travel_rush_hours'\) \{ travelConfig\.rush_hours = /.test(WEB));
check('config editor: rush extra and rush hours', /\['Rush-hour traffic extra','travel_rush_extra'\]/.test(APP) && /key:'travel_rush_hours'/.test(APP));
check('parts read in plain words', S.travelOutParts_(T([fl('IAD → LHR', '18:00', '06:30')], CFG, C).out) === '40 min getting there · 60 at the terminal · 45 international check-in · 50 boarding (international)');
check('home parts name customs', /20 customs/.test(S.travelHomeParts_(T([fl('LHR → IAD', '11:00', '14:00')], CFG, C).home)));

[APP, LITE].forEach((s, i) => {
  const w = i ? 'lite' : 'full';
  check(w + ': card uses the helper, not the old customs-on-departure sum', s.indexOf('var doors=travelDoorTimes_(todayFlights,cfg,airportCountries,driveTimes)') !== -1 && s.indexOf('customsMin(depAirport)') === -1);
  check(w + ': asks the server for airport countries', s.indexOf("action:'airport_countries'") !== -1);
  check(w + ': leave-by shows any travel day, not only the first', s.indexOf('doorOutTime=isDepartureDay') === -1);
});
check('config editor lists boarding', /\['Boarding starts \(domestic\)','travel_boarding_buffer'\]/.test(APP) && /\['Boarding starts \(international\)','travel_boarding_buffer_intl'\]/.test(APP));
check('config editor lists the new keys', /\['International check-in extra','travel_intl_extra'\]/.test(APP) && /\['Off the plane & bags','travel_bags_buffer'\]/.test(APP));
check('server: airport_countries route', /case 'airport_countries':\s+return jsonOut_\(webAirportCountries_\(e\)\)/.test(WEB));
check('server: status sends home airports and home country', /travelConfig\.home_airports = /.test(WEB) && /travelConfig\.home_country = /.test(WEB));

// the route itself
const fnSrc = (src, name) => { const a = src.indexOf('function ' + name + '('); if (a === -1) return ''; let d = 0, i = src.indexOf('{', a); for (; i < src.length; i++) { if (src[i] === '{') d++; else if (src[i] === '}' && !--d) break; } return src.slice(a, i + 1); };
let LOOK = [], STORE = {};
const R = { String, CacheService: { getScriptCache: () => ({ get: k => STORE[k] || null, put: (k, v) => { STORE[k] = v; } }) },
  resolveIataCountry_: c => { LOOK.push(c); return { LHR: 'United Kingdom' }[c] || null; } };
vm.createContext(R); vm.runInContext(fnSrc(WEB, 'webAirportCountries_'), R);
let out = R.webAirportCountries_({ parameter: { codes: 'lhr, ZZZ,x1' } });
check('route returns known countries, skips unknown and junk', out.ok && out.countries.LHR === 'United Kingdom' && !('ZZZ' in out.countries) && LOOK.join() === 'LHR,ZZZ', JSON.stringify(out) + ' ' + LOOK);
LOOK = []; out = R.webAirportCountries_({ parameter: { codes: 'LHR' } });
check('second ask comes from the cache', LOOK.length === 0 && out.countries.LHR === 'United Kingdom');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
