// Getting to the airport (AirportRide.js): which trips get the card (out and back through the same home
// airport), the fare learned from your Uber rides since you moved (May 2026) or a default, Uber Cash
// left that month, the sums for the three mockup trips (BWI park, DCA park, IAD close call) and their
// break-evens, the leans (a late landing, snow) tipping only close calls, the reserve-parking and
// moved-flight flags, the parking email check, receipts read from screenshots, the choice / where you
// parked routes, and the wiring. Everything here is invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const AR = read('AirportRide.js'), WEB = read('WebApp.js'), NR = read('NightlyRunner.js'), SET = read('Settings.js'), FT = read('FlagsTasks.js'), CHAT = read('Chat.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;

let STATE = {}, SAVED_SETTINGS = {}, DRIVE = [];
const S = {
  Logger: { log() {} }, JSON, Math, Date, String, Number, Array, Object, parseFloat, parseInt, isNaN,
  Utilities: { formatDate: (d, tz, f) => d.toISOString().slice(0, 10), newBlob: (b, m, n) => ({ m, n }), base64Decode: s => s },
  Session: { getScriptTimeZone: () => 'America/New_York' },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => STATE[k] == null ? null : STATE[k], setProperty: (k, v) => { STATE[k] = v; }, deleteProperty: k => { delete STATE[k]; } }) },
  veraSetSetting_: (k, v) => { SAVED_SETTINGS[k] = v; return true; },
  veraDriveSave_: (folder, blob) => { DRIVE.push({ folder, blob }); return 'FILE-' + DRIVE.length; },
  getConfigValues: () => ({}),
};
vm.createContext(S);
// The real state bundle code, so AIRPORTRIDE has to be declared.
const sStart = SET.indexOf('var VERA_STATE_BUNDLES_'), sEnd = SET.indexOf('\n// ', SET.indexOf('function veraStateSet_'));
vm.runInContext(SET.slice(sStart, sEnd > 0 ? sEnd : undefined), S);
vm.runInContext(AR, S);
S.arToday_ = () => '2026-11-30';

const fl = (date, start, end, loc, meta) => ({ type: 'flight', date, startTime: start, endTime: end, location: loc, title: 'Flight ' + loc, metadata: J(meta || {}) });
const HOMES = ['IAD', 'DCA', 'BWI'];

console.log('\nwhich trips');
let L = S.arTripLegs_([fl('2026-12-18', '18:10', '07:30', 'BWI → LIS'), { type: 'stay', date: '2026-12-19' }, fl('2026-12-27', '18:00', '23:40', 'LIS → BWI')], HOMES);
check('out and back through BWI: 9 days, landing 23:40', L && L.airport === 'BWI' && L.days === 9 && L.backTime === '23:40' && L.outDate === '2026-12-18' && L.backDate === '2026-12-27', J(L));
check('metadata codes win over the location', S.arTripLegs_([fl('2027-01-09', '08:05', '09:30', 'Reagan', { origin: 'DCA', dest: 'BOS' }), fl('2027-01-12', '12:50', '14:20', 'Logan', { origin: 'BOS', dest: 'DCA' })], HOMES).airport === 'DCA');
check('out of IAD, back into DCA: no card', S.arTripLegs_([fl('2027-02-13', '07:30', '09:00', 'IAD → DEN'), fl('2027-02-17', '12:00', '18:15', 'DEN → DCA')], HOMES) === null);
check('not a home airport: no card', S.arTripLegs_([fl('2027-02-13', '07:30', '09:00', 'JFK → DEN'), fl('2027-02-17', '12:00', '18:15', 'DEN → JFK')], HOMES) === null);
check('one way: no card', S.arTripLegs_([fl('2027-02-13', '07:30', '09:00', 'IAD → DEN')], HOMES) === null);
L = S.arTripLegs_([fl('2027-03-01', '09:00', '11:00', 'IAD → LAX'), fl('2027-03-05', '22:30', '06:40', 'LAX → IAD')], HOMES);
check('a red-eye home lands the next day', L && L.backDate === '2027-03-06' && L.days === 5, J(L));
check('a connection doesn\'t confuse it: first flight out, last flight back', S.arTripLegs_([fl('2027-04-01', '07:00', '09:00', 'DCA → CLT'), fl('2027-04-01', '10:00', '12:00', 'CLT → MIA'),
  fl('2027-04-04', '13:00', '15:00', 'MIA → CLT'), fl('2027-04-04', '16:00', '17:30', 'CLT → DCA')], HOMES).days === 3);

console.log('\nfares');
const RIDES = [{ date: '2026-11-06', airport: 'IAD', fare: 57.95 }, { date: '2026-09-25', airport: 'DCA', fare: 40.93 }, { date: '2026-03-02', airport: 'IAD', fare: 31 }];
let F = S.arFare_(RIDES, 'IAD', '2026-05-01', 58);
check('one IAD ride since May: $57.95; the March ride (old address) is ignored', F.each === 57.95 && F.n === 1 && F.source === 'learned', J(F));
check('BWI has none: the default', S.arFare_(RIDES, 'BWI', '2026-05-01', 85).each === 85 && S.arFare_(RIDES, 'BWI', '2026-05-01', 85).source === 'default');
check('the median of several', S.arFare_([{ date: '2026-06-01', airport: 'DCA', fare: 30 }, { date: '2026-07-01', airport: 'DCA', fare: 50 }, { date: '2026-08-01', airport: 'DCA', fare: 34 }], 'DCA', '2026-05-01', 41).each === 34);
check('the source line says one ride, with its date', /one ride so far/i.test(S.arFareSource_(F, 'IAD')) && /Nov 6/.test(S.arFareSource_(F, 'IAD')));
check('the default line says how to learn it', /Add a receipt/.test(S.arFareSource_(S.arFare_([], 'BWI', '', 85), 'BWI')));

console.log('\nUber Cash');
const perks = used => [{ perk: 'Uber Cash', amount: 10, freq: 'Monthly', used: () => used }, { perk: 'Uber Cash', amount: 15, freq: 'Monthly', used: () => false }, { perk: 'Resy', amount: 50, freq: 'Monthly', used: () => false }];
check('Gold + Platinum unused: $25', S.arUberCash_(perks(false), [new Date('2027-02-13')]) === 25);
check('Gold already used that month: $15', S.arUberCash_(perks(true), [new Date('2027-01-09')]) === 15);
check('a trip across two months gets both months', S.arUberCash_(perks(false), [new Date('2026-12-28'), new Date('2027-01-03')]) === 50);

console.log('\nthe three mockup trips');
const cfg = (a, extra) => S.arCfg_(extra || {}, a);
const run = (a, legs, fare, cash, extra) => S.arCompute_(Object.assign({ legs, cfg: cfg(a), fare: { each: fare }, cash, travellers: 1, snow: false }, extra || {}));
let R = run('BWI', { airport: 'BWI', outDate: '2026-12-18', backDate: '2026-12-27', backTime: '23:40', days: 9 }, 85, 25);
check('BWI 9 days, land 11:40pm: park $144 vs Uber $85 + $95 − $25 = $155 → park (the late landing tips it)', R.verdict === 'park' && R.park === 144 && Math.round(R.uber) === 155 && Math.round(R.back) === 95 && R.late, J(R));
check('…break-even $84 a leg', R.breakEven === 84, R.breakEven);
R = run('DCA', { airport: 'DCA', outDate: '2027-01-09', backDate: '2027-01-12', backTime: '14:20', days: 3 }, 40.93, 15);
check('DCA 3 days: Economy $57 vs about $67 → park, break-even $36', R.verdict === 'park' && R.park === 57 && Math.round(R.uber) === 67 && R.breakEven === 36, J(R));
R = run('IAD', { airport: 'IAD', outDate: '2027-02-13', backDate: '2027-02-17', backTime: '18:15', days: 4 }, 57.95, 25, { snow: true });
check('IAD 4 days, snow on the day back: Garage 1/2 $84 vs about $91 → a close call, break-even $54', R.verdict === 'close' && R.park === 84 && Math.round(R.uber) === 91 && R.breakEven === 54, J(R));
check('…the title gives the threshold', R.title === 'Close call: park unless the Uber is under $54 a leg', R.title);
check('…snow is listed, leaning Uber', R.factors.some(f => f.lean === 'uber' && /Snow/.test(f.text)));
R = run('IAD', { airport: 'IAD', outDate: '2027-02-13', backDate: '2027-02-17', backTime: '18:15', days: 4 }, 57.95, 25, { snow: false });
check('the same IAD trip without snow: still a close call (no lean either way)', R.verdict === 'close');

console.log('\nthe rules');
R = run('IAD', { airport: 'IAD', outDate: '2027-02-13', backDate: '2027-02-15', backTime: '23:30', days: 2 }, 57.95, 0, { snow: true });
check('a clear answer isn\'t overridden by a lean: 2 days, Uber $122 vs $42 → park even with snow', R.verdict === 'park', J(R));
R = run('DCA', { airport: 'DCA', outDate: '2027-02-13', backDate: '2027-02-15', backTime: '12:00', days: 2 }, 20, 15);
check('cheap short DCA: Uber $25 vs park $38 → Uber', R.verdict === 'uber' && R.title === 'Take an Uber to DCA', J(R));
R = run('DCA', { airport: 'DCA', outDate: '2027-02-13', backDate: '2027-02-16', backTime: '12:00', days: 3 }, 40.93, 0, { travellers: 2 });
check('two of you: priced as UberXL (×1.35)', R.xl && R.each === Math.round(40.93 * 1.35 * 100) / 100 && R.factors.some(f => /UberXL/.test(f.text)));
R = run('DCA', { airport: 'DCA', outDate: '2027-02-13', backDate: '2027-02-15', backTime: '12:00', days: 2 }, 10, 50);
check('Uber Cash can\'t take the fare below $0', R.uber === 0 && R.cashUsed === 20);
check('a long trip is listed (already counted)', run('BWI', { airport: 'BWI', outDate: '2026-12-18', backDate: '2026-12-27', backTime: '12:00', days: 9 }, 85, 0).factors.some(f => /long trip/.test(f.text)));
check('Config overrides the rate and lot', cfg('IAD', { ar_rate_IAD: '23', ar_lot_IAD: 'Garage 2' }).rate === 23 && cfg('IAD', { ar_lot_IAD: 'Garage 2' }).lot === 'Garage 2' && cfg('IAD').rate === 21);
check('the official links: flydulles for IAD, flyreagan for DCA, bwiairport.com for BWI', /reserve\.flydulles\.com\/book\/IAD/.test(cfg('IAD').book) && /reserve\.flyreagan\.com\/book\/DCA/.test(cfg('DCA').book) && cfg('BWI').book === 'https://bwiairport.com/to-from-bwi/parking/');
check('a blank Config row keeps the built-in link', cfg('BWI', { ar_book_BWI: '' }).book === 'https://bwiairport.com/to-from-bwi/parking/');
check('a link that isn\'t https in Config is ignored', cfg('IAD', { ar_book_IAD: 'javascript:alert(1)' }).book.indexOf('https://reserve.flydulles.com') === 0);

console.log('\nflags');
const T = (o) => Object.assign({ key: 'T1', name: 'Denver', cfg: cfg('IAD'), legs: { airport: 'IAD', outDate: '2026-12-05', backDate: '2026-12-09', days: 4 }, result: { verdict: 'park', park: 84 }, choice: null, res: null }, o);
let W = S.arFlags_([T()], '2026-11-30');
check('5 days out, parking wins, nothing booked: reserve flag', W['AR|RESERVE|T1'] && /Reserve parking at IAD Garage 1\/2/.test(W['AR|RESERVE|T1'].flag) && /flydulles/.test(W['AR|RESERVE|T1'].reason), J(W));
check('…not yet 8 days out', !S.arFlags_([T()], '2026-11-27')['AR|RESERVE|T1']);
check('…High in the last 2 days', S.arFlags_([T()], '2026-12-04')['AR|RESERVE|T1'].urgency === 'High');
check('…gone once the confirmation is in', !S.arFlags_([T({ res: { conf: 'IAD-3HX9WP', entry: '2026-12-05 05:30', exit: '2026-12-09 20:00' } })], '2026-11-30')['AR|RESERVE|T1']);
check('…gone when you chose Uber', !S.arFlags_([T({ choice: { mode: 'uber' } })], '2026-11-30')['AR|RESERVE|T1']);
check('…there when you chose to park on a close call', !!S.arFlags_([T({ result: { verdict: 'close', park: 84 }, choice: { mode: 'park' } })], '2026-11-30')['AR|RESERVE|T1']);
check('…not on a close call with no choice', !S.arFlags_([T({ result: { verdict: 'close', park: 84 } })], '2026-11-30')['AR|RESERVE|T1']);
W = S.arFlags_([T({ res: { conf: 'IAD-3HX9WP', entry: '2026-12-04 05:30', exit: '2026-12-08 20:00', cancel: 'Free to cancel until 1 hour before entry' } })], '2026-11-30');
check('the flight moved: a moved flag with the cancellation terms', W['AR|MOVED|T1'] && /Dec 5/.test(W['AR|MOVED|T1'].reason) && /Free to cancel/.test(W['AR|MOVED|T1'].reason), J(W));
check('every key starts with AR|', Object.keys(W).every(k => k.indexOf('AR|') === 0));
check('a trip already under way: no flags', Object.keys(S.arFlags_([T()], '2026-12-06')).length === 0);

console.log('\nemails and receipts');
check('a Dulles parking confirmation looks like one', S.arLooksLikeParking_('Your parking reservation is confirmed', 'reserve.flydulles.com', 'Garage 1 …'));
check('a newsletter about parking at a mall doesn\'t', !S.arLooksLikeParking_('Holiday parking tips', 'mall@example.com', 'Free parking this weekend'));
check('airports by name', S.arAirportOf_('Washington Dulles International Airport') === 'IAD' && S.arAirportOf_('Ronald Reagan Washington National Airport') === 'DCA' && S.arAirportOf_('BWI Thurgood Marshall') === 'BWI' && S.arAirportOf_('Home') === '');
let C = S.arCleanRides_([{ date: '2026-11-06', pickup: 'Home', dropoff: 'Washington Dulles International Airport', total: '$57.95' }, { date: '2026-04-11', pickup: 'Old home', dropoff: 'Dulles Airport', total: 44 },
  { date: '2026-10-02', pickup: 'Home', dropoff: 'Whole Foods', total: 12 }, { date: '2026-09-25', pickup: 'Reagan National Airport', dropoff: 'Home', total: 40.93 }], '2026-05-01', 'Screenshot');
check('from a screenshot: the two airport rides since May; the April ride (old address) and the grocery run left out', C.length === 2 && C[0].airport === 'IAD' && C[0].fare === 57.95 && C[1].airport === 'DCA', J(C));
check('no repeats when the same ride comes in twice', S.arMergeRides_(C, C).length === 2);
check('a rates page is cut down to the lines near the lot', /Garage 1/.test(S.arPageText_('<html><script>x()</script><p>Parking</p><p>Garage 1 and Garage 2: $21 daily</p></html>', 'Garage 1/2')) && !/x\(\)/.test(S.arPageText_('<script>x()</script>', 'Garage')));

console.log('\nroutes');
STATE = {};
let r = S.webArChoice_({ tripKey: '2027-02-13|Denver', tripId: 'TR-9', mode: 'dropoff', who: 'Victoria', back: '2027-02-17' });
check('choice saved on the Trip ID, with who', r.ok && r.key === 'TR-9' && r.choice.mode === 'dropoff' && r.choice.who === 'Victoria' && S.arState_().choice['TR-9'].mode === 'dropoff', J(r));
check('a made-up mode is refused', !S.webArChoice_({ tripId: 'TR-9', mode: 'helicopter' }).ok);
check('a formula in who is refused', !S.webArChoice_({ tripId: 'TR-9', mode: 'dropoff', who: '=HYPERLINK(1)' }).ok);
check('blank clears it', S.webArChoice_({ tripId: 'TR-9', mode: '' }).ok && !S.arState_().choice['TR-9']);
r = S.webArSpot_({ tripId: 'TR-9', text: 'Level 3, row F', imageBase64: 'data:image/jpeg;base64,AAAA', mime: 'image/jpeg', back: '2027-02-17' });
check('where you parked: the photo goes to Drive, the words with it', r.ok && r.spot.photo && r.spot.text === 'Level 3, row F' && DRIVE[0].folder === 'VERA Parking spots', J(r));
check('…a PDF isn\'t a photo', !S.webArSpot_({ tripId: 'TR-9', imageBase64: 'AAAA', mime: 'application/pdf' }).ok);
check('…Got the car clears it', S.webArSpotClear_({ tripId: 'TR-9' }).ok && !S.arState_().spot['TR-9']);
r = S.webArRide_({ date: '2026-11-20', airport: 'bwi', fare: '78.40' });
check('a typed fare is learned (BWI, added to the two from the screenshots)', r.ok && S.arState_().rides.length === 3 && S.arState_().rides.some(x => x.airport === 'BWI' && x.fare === 78.4), J(S.arState_().rides));
check('…one from before May is refused', !S.webArRide_({ date: '2026-03-01', airport: 'IAD', fare: 30 }).ok);
check('seeded with your two rides', S.AR_SEED_RIDES_.length === 2 && S.AR_SEED_RIDES_.some(x => x.airport === 'IAD' && x.fare === 57.95) && S.AR_SEED_RIDES_.some(x => x.airport === 'DCA' && x.fare === 40.93));
check('old records are pruned two weeks after the trip', Object.keys(S.arPrune_({ a: { back: '2026-11-01' }, b: { back: '2026-11-25' } }, '2026-11-30')).join() === 'b');

console.log('\nwiring');
['airport_ride', 'ar_spot_photo', 'ar_choice', 'ar_ride', 'ar_read_receipt', 'ar_spot', 'ar_spot_clear'].forEach(a => check('route ' + a, WEB.indexOf("case '" + a + "'") !== -1));
check('nightly step checkAirportRide_', /S\('checkAirportRide_', 3/.test(NR));
check('AR| is in the flag registry', /prefix: 'AR\|'/.test(FT));
check('AIRPORTRIDE bundle declared', /AIRPORTRIDE:\s*\['AR_RIDES', 'AR_SEEN', 'AR_CHOICE', 'AR_RES', 'AR_SPOT', 'AR_RATECHK'\]/.test(SET));
check('Chat ar_fare', /ACTION:ar_fare/.test(CHAT) && /type === 'ar_fare'/.test(CHAT));
check('the rate check only ever reads one page a night', /done >= 1/.test(AR));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
