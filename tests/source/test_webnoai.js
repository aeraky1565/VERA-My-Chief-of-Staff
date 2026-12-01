// Web checks without AI (WebNoAi.js, #260 phase 5c): each reads the page or the search results with
// plain patterns and, when that isn't sure, keeps what it had. Everything is invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const WN = read('WebNoAi.js'), NW = read('NeighborhoodWatcher.js'), AR = read('AirportRide.js'), MAIN = read('Co' + 'de.js'), TD = read('TravelDayBriefing.js'), GW = read('AiGateway.js'), APP = read('docs/app.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const S = { console, JSON, Math, String, Number, Object, Array, isNaN, isFinite, parseInt, RegExp, Date, Logger: { log() {} } };
vm.createContext(S);
vm.runInContext(WN, S);

// ---- page text and dates ----
check('page text: one block per line, scripts out, entities decoded', S.wnText_('<script>x=1</script><h2>Pool&nbsp;closed</h2><p>Board meeting &amp; vote</p>') === 'Pool closed\nBoard meeting & vote');
check('dates: long, short, slashed and ISO; month names need a day', J(['Board meeting March 4, 2027', 'Pickup on Jan 9', 'Due 3/15/2027', 'on 2027-05-01', 'in March'].map(x => S.wnDate_(x, 2027))) === J(['2027-03-04', '2027-01-09', '2027-03-15', '2027-05-01', null]));

// ---- HOA ----
const page = ['Welcome to Maple Ridge HOA', 'Annual board meeting - January 20, 2027 at 7 PM in the clubhouse.', 'Pool closed for repairs until Feb 3, 2027.',
  'Holiday party was November 12, 2026.', 'Yard sale Saturday April 10, 2027 — sign up with the office.', 'Remember to pick up after your dog.', 'Water shut off notice for all units.', 'Annual board meeting - January 20, 2027 at 7 PM in the clubhouse.'].join('\n');
let hoa = S.wnHoaItems_(page, '2026-12-01');
check('HOA: dated, upcoming notices, meetings, warnings and events', J(hoa.map(x => [x.type, x.title, x.date])) === J([['meeting', 'Annual board meeting', '2027-01-20'], ['warning', 'Pool closed for repairs until Feb 3, 2027.', '2027-02-03'], ['event', 'Yard sale Saturday April 10, 2027', '2027-04-10']]), J(hoa.map(x => [x.type, x.title, x.date])));
check('HOA: past dates, undated lines and repeats left out; each marked', !hoa.some(x => /Holiday|dog|Water/.test(x.title)) && hoa.length === 3 && hoa.every(x => /Read without AI/.test(x.description)));
check('HOA wired: AI down → read the page; nothing readable → no flags this run', /if \(claudeResp\.getResponseCode\(\) !== 200 && typeof wnHoaItems_ === 'function'\) \{\s*\/\/[^\n]*\n[^\n]*\n\s*items = wnHoaItems_\(wnText_\(html\),/.test(NW));

// ---- parking ----
const rates = 'Parking at IAD. Garage 1: $29 per day. Economy Lot: $17 / day, shuttle every 10 minutes. Hourly $6.';
check('parking: the daily rate next to the lot’s name', S.wnDailyRate_(rates, 'Economy Lot') === 17 && S.wnDailyRate_(rates, 'Garage 1') === 29);
check('parking: "daily ... $NN" order too', S.wnDailyRate_('Blue Lot — daily max $14.00 (24 hours)', 'Blue Lot') === 14);
check('parking: lot not on the page, an hourly rate only, or a silly number → nothing (the saved rate stays)', S.wnDailyRate_(rates, 'Red Lot') === null && S.wnDailyRate_('Short Term: $6 per hour', 'Short Term') === null && S.wnDailyRate_('Valet: $900 per day', 'Valet') === null);
check('parking wired: only when AI gave no answer at all; marked', /if \(x == null && typeof wnDailyRate_ === 'function'\) \{ daily = wnDailyRate_\(wnText_\(resp\.getContentText\(\)\), t\.cfg\.lot\);/.test(AR) && /if \(rec\.noAi\) rec\.note \+= ' \(Read without AI\.\)';/.test(AR));

// ---- card perks ----
const perkRes = [{ title: 'Amex Platinum changes 2027', snippet: 'The Uber Cash credit is being discontinued at the end of the year.' }, { title: 'Best cards', snippet: 'Saks credit still available.' }];
check('perks: flagged only when a result names the perk and says it ended', S.wnPerkVerdict_(perkRes, 'Uber Cash credit') === 'CHANGED');
check('perks: named but unchanged, or a different perk ending → unknown (no flag)', S.wnPerkVerdict_(perkRes, 'Saks credit') === 'UNKNOWN' && S.wnPerkVerdict_(perkRes, 'Clear Plus credit') === 'UNKNOWN' && S.wnPerkVerdict_([], 'x credit') === 'UNKNOWN');
check('perks wired: AI down → plain verdict, CHANGED still the only one that flags', /if \(resp\.getResponseCode\(\) !== 200 && typeof wnPerkVerdict_ === 'function'\) \{[\s\S]{0,200}verdict = wnPerkVerdict_\(results, perkName\);/.test(MAIN) && /if \(verdict !== 'CHANGED'\) return;/.test(MAIN));

// ---- lounges ----
const lres = [{ title: 'Priority Pass lounges at IAD', snippet: 'Use the Turkish Airlines Lounge in Concourse B with Priority Pass at IAD.' }, { title: 'Priority Pass at ORD', snippet: 'The Swissport Lounge is in Terminal 5.' }];
check('lounge verify: confirmed only with the programme, a lounge, and this airport', S.wnLoungeVerdict_(lres, 'Priority Pass', 'IAD') === 'CONFIRMED' && S.wnLoungeVerdict_(lres, 'Priority Pass', 'DCA') === 'UNKNOWN' && S.wnLoungeVerdict_(lres, 'Centurion', 'IAD') === 'UNKNOWN');
const cand = { IAD: [{ program: 'Priority Pass', title: 'Priority Pass lounges at IAD', snippet: 'The Turkish Airlines Lounge in Concourse B. Also the Club at IAD.' }], ORD: [] };
let ll = S.wnLounges_(cand, [{ code: 'IAD', role: 'departure' }, { code: 'ORD', role: 'layover' }]);
check('lounge list: names read from that airport’s results, terminal when stated, the rest left blank', J(ll.map(l => [l.airport_code, l.lounge_name, l.terminal, l.program])) === J([['IAD', 'The Turkish Airlines Lounge', 'B', 'Priority Pass']]) && ll[0].hours === null, J(ll.map(l => l.lounge_name)));
check('lounge wired: verify reads the results; the list reads names, then the same grounding', /if \(resp\.getResponseCode\(\) !== 200 && typeof wnLoungeVerdict_ === 'function'\) \{[\s\S]{0,200}verdict = wnLoungeVerdict_\(results, prog, ap\);/.test(TD) &&
  /var read = wnLounges_\(candidates, airports\);\s*if \(read\.length\) \{ result = \{ lounges: read, tip: '', noAi: true \};/.test(TD) && TD.indexOf('var read = wnLounges_') < TD.indexOf('var verdict = validateLounges_(result.lounges'));

// ---- travel-day details ----
const dres = [{ title: 'Belcanto Lisbon — Restaurant', snippet: 'Largo de São Carlos 10. Call +351 213 420 607. Book ahead.' }, { title: 'Belcanto | Reviews', snippet: 'Located at 10 Serpa Pinto Street, Lisbon. Phone (213) 420-6070.' }, { title: 'Other place', snippet: '99 Main Street, Springfield. 555 123 4567' }];
let dt = S.wnDetails_(dres, 'Belcanto Lisbon');
check('details: phone and street address only from results about this place', dt.contactPhone === '(213) 420-6070' && dt.address === '10 Serpa Pinto Street, Lisbon', J(dt));
check('details: nothing about the place → nothing', J(S.wnDetails_([dres[2]], 'Belcanto Lisbon')) === J({ address: null, contactPhone: null }));
check('details wired: itinerary values kept, only blanks filled', /if \(!details\.address && wn\.address\) details\.address = wn\.address;/.test(TD) && /if \(!details\.contactPhone && wn\.contactPhone\) details\.contactPhone = wn\.contactPhone;/.test(TD));

// ---- gateway ----
check('phase 5 complete; Suggestions explains it needs AI', /var AI_PHASE_SHIPPED_ = 5;/.test(GW) && /var AI_PARTS_SHIPPED_ = \['5a', '5b', '5c'\];/.test(GW) && /f\.phase >= 99 \? f\.n \+ ' needs AI: there’s no version of it without AI\.'/.test(GW));
check('AI page: web checks say what they do without AI', /f\.id==='web'&&f\.ready\?'Reads the page or search results with plain patterns/.test(APP));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
