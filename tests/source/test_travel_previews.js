// #316 Travel: "What happens when you save" for who's going, a pencilled trip's dates, picking an
// itinerary option and making the packing list again. Each card's lines come from the same code the
// save runs, and the save's toast repeats them. Invented trips, dates and people.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const WEB = read('WebApp.js'), TD = read('TripDetails.js'), MT = read('MyTrips.js'), TI = read('TripIdeas.js'), GEN = read('GenerationInputs.js');
const MV = read('Movement.js'), TR = read('TripReadiness.js'), APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html');
function fnSrc(src, name) { const a = src.indexOf('function ' + name + '('); if (a === -1) throw new Error('not found: ' + name); let d = 0, j = src.indexOf('{', src.indexOf(')', a)); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); }
const ctx = (code, extra) => { const c = Object.assign({ Logger: { log() {} }, JSON, Math, Date, String, Number, Object, Array }, extra || {}); vm.createContext(c); vm.runInContext(code, c); return c; };

console.log('\nmaking the packing list again');
{
  const c = ctx(['genItemKey_', 'planPackingRegeneration_'].map(n => fnSrc(GEN, n)).join('\n') + '\n' + fnSrc(WEB, 'packRegenLines_'));
  const rows = [{ rowNum: 2, person: 'ahmed', item: 'Sunscreen', checked: true, source: 'ai' }, { rowNum: 3, person: 'ahmed', item: 'Hat', checked: true, source: 'ai' },
    { rowNum: 4, person: 'victoria', item: 'Scarf', checked: true, source: 'ai' }, { rowNum: 5, person: 'ahmed', item: 'Umbrella', checked: false, source: 'ai' },
    { rowNum: 6, person: 'shared', item: 'Adapter', checked: false, source: 'ai' }, { rowNum: 7, person: 'ahmed', item: 'Book', checked: false, source: 'manual' },
    { rowNum: 8, person: 'victoria', item: 'Vitamins', checked: true, source: 'staple' }];
  const pv = c.packRegenLines_(rows, 5);
  check('the card: what stays, what is replaced, staples', J(pv) === J(['Kept: 4 ticked items and 1 other (yours, staples, outfits)', 'Replaced: 2 unticked suggestions, by a new list for 5 nights', 'Your staples are added if they’re missing']), J(pv));
  const done = c.packRegenLines_(rows, 5, 11, 2);
  check('the toast after: the same kept line, then what was added', done[0] === pv[0] && J(done.slice(1)) === J(['Replaced 2 unticked suggestions by a new list for 5 nights: 11 items added', '2 staples added from your profile']), J(done));
  check('no list yet: VERA makes one', J(c.packRegenLines_([], 3)) === J(['VERA makes the list for 3 nights', 'Your staples are added if they’re missing']));
  check('nothing to replace: nothing is removed', c.packRegenLines_([rows[0]], 0)[1] === 'A new list is added; nothing is removed');
  const gen = fnSrc(WEB, 'webGeneratePacking_');
  check('the preview answers before the AI is asked, and writes nothing', /if \(p\.preview\) \{   \/\/ #316/.test(gen) && gen.indexOf('if (p.preview)') < gen.indexOf("veraAiFetch_('packing'") && gen.indexOf('if (p.preview)') < gen.indexOf('deleteRow'));
  check('the preview and the save read the rows the same way', /packRegenLines_\(packRegenRows_\(getSpreadsheet\(\)\.getSheetByName\(TABS\.PACKING_ITEMS\), tripKey\), pvNights\)/.test(gen) && /var tripRows = packRegenRows_\(packSheet, tripKey\);/.test(gen) && /packResult\.lines = packRegenLines_\(regen\.before \|\| \[\], Number\(durationNights\) \|\| 0, regen\.append\.length, after\.staples \|\| 0\)/.test(gen));
}

console.log('\nwho’s going');
{
  const c = ctx(fnSrc(TR, 'trdIsPerson_') + '\n' + fnSrc(MV, 'mvText_') + '\n' + fnSrc(MV, 'mvYmd_') + '\n' + fnSrc(MV, 'mvSkip_') + '\n' + fnSrc(TD, 'tdAhmedIn_') + '\n' + fnSrc(TD, 'tdTravelerLines_'));
  const trip = { label: 'Lisbon', start: '2026-12-30', end: '2027-01-04' };
  const plans = [{ name: 'Morning runs', who: 'Ahmed', skip: true, start: '2026-11-01', end: '' }, { name: 'Pilates', who: 'Victoria', skip: true }, { name: 'Lifting', who: 'Ahmed', skip: false }];
  const a = c.tdTravelerLines_(trip, 'Victoria', 'Both', { plans, clashes: [{ flag: '🦷 Dentist, during Lisbon (Dec 30 – Jan 4)' }] });
  check('Victoria only → Both: Away mode, the weekend memo, pacing, readiness, his plan, the clash in amber', J(a) === J(['Away mode turns on for Dec 30 → Jan 4', 'No weekend memo for Jan 2 – Jan 3: you’re away all weekend', 'Counts toward Ahmed’s travel pacing', 'Trip readiness checks Ahmed too: documents, loyalty numbers', 'Ahmed’s movement plan “Morning runs” skips Dec 30 – Jan 4', { t: 'Clash: 🦷 Dentist, during Lisbon (Dec 30 – Jan 4)', warn: true }]), J(a));
  const b = c.tdTravelerLines_(trip, 'Both', 'Victoria', { plans, clashes: [{ flag: 'should not show' }] });
  check('Both → Victoria only: the reverse, and his clash flags close', J(b) === J(['Away mode won’t turn on for Dec 30 → Jan 4', 'The weekend memo for Jan 2 – Jan 3 comes back', 'No longer counts toward Ahmed’s travel pacing', 'Trip readiness stops checking Ahmed', 'Ahmed’s movement plan “Morning runs” keeps going on Dec 30 – Jan 4', 'Its clash flags, if any, close tonight']), J(b));
  const d = c.tdTravelerLines_(trip, 'Ahmed', 'Both', { plans });
  check('Ahmed → Both: only Victoria’s side changes', J(d) === J(['Trip readiness checks Victoria too: documents, loyalty numbers', 'Victoria’s movement plan “Pilates” skips Dec 30 – Jan 4']), J(d));
  check('blank counts as both: blank → Both changes nothing', J(c.tdTravelerLines_(trip, '', 'Both', { plans })) === '[]');
  check('same traveller: no card', J(c.tdTravelerLines_(trip, 'Both', 'both', { plans })) === '[]');
  check('a trip that starts on a Thursday: no memo line (he isn’t away on the Wednesday)', !c.tdTravelerLines_({ start: '2026-12-31', end: '2027-01-04' }, 'Victoria', 'Ahmed', {}).some(l => /weekend memo/.test(l)));
  // The save says what the card said: same function, same old and new values.
  const set = fnSrc(WEB, 'webSetTripMeta_');
  check('the route answers a preview before it touches the sheet', set.indexOf('if (p.preview) return') !== -1 && set.indexOf('if (p.preview) return') < set.indexOf('ss.getSheetByName(TABS.TRIP_META)') && /tdTravelerPreview_\(tripKey, String\(p\.traveler \|\| ''\)\.trim\(\)\)/.test(set));
  check('the save works its lines out before writing the new traveller, and only when it changes', /var tvOld = String\(sheet\.getRange\(rowNum, 5\)\.getValues\(\)\[0\]\[0\] \|\| ''\)\.trim\(\), tvNew = \(p\.traveler \|\| ''\)\.trim\(\);\s+if \(tvOld\.toLowerCase\(\) !== tvNew\.toLowerCase\(\)[^\n]*tdTravelerPreview_\(tripKey, tvNew, tvOld\)[^\n]*\n\s+sheet\.getRange\(rowNum, 5\)\.setValue\(tvNew\);/.test(set) && /return tvLines \? \{ ok: true, lines: tvLines \} : \{ ok: true \};/.test(set));
  const pvw = fnSrc(TD, 'tdTravelerPreview_');
  check('the preview reads the saved traveller the save compares against', /if \(oldTv === undefined\) oldTv = tripDetails_\(tripKey\)\.traveler;/.test(pvw) && /return tdTravelerLines_\(trip, oldTv, newTv, ctx\);/.test(pvw));
}

console.log('\na pencilled trip’s dates');
{
  const c = ctx(['tiStr_', 'tiCleanSettle_', 'tiDay_', 'tiYmd_', 'tiPtoCost_'].map(n => { try { return fnSrc(TI, n); } catch (e) { return ''; } }).join('\n') + '\n' + fnSrc(MT, 'mtTraveler_') + '\n' + fnSrc(MT, 'mtChooseLines_'));
  const people = [{ name: 'Ahmed', found: true, holidays: {}, remaining: { 2027: 12 } }, { name: 'Victoria', found: true, holidays: { '2027-03-15': 'Some holiday' }, remaining: { 2027: 2 } }];
  const busy = [{ label: 'Austin', start: '2027-03-14', end: '2027-03-17' }, { label: 'Far away', start: '2027-06-01', end: '2027-06-05' }];
  const l = c.mtChooseLines_({ title: 'Porto', pickBy: '2026-12-01', travelers: 'Both' }, '2027-03-11', '2027-03-16', { today: '2026-12-24', people, busy });
  check('the card: saved, the flag closes, the file, PTO each, short of PTO and the overlap in amber', J(l) === J(['Saved as Porto’s dates; its “pick dates” flag closes tonight', 'Nothing goes on the calendar by itself: add it from the file VERA gives you', 'PTO: 4 days for Ahmed (8 left in 2027), 3 days for Victoria (-1 left in 2027)', { t: 'Victoria would be short of PTO for these dates', warn: true }, { t: 'Overlaps “Austin” (Mar 14 – Mar 17) already on the calendar', warn: true }]), J(l));
  const only = c.mtChooseLines_({ title: 'Porto', travelers: 'Ahmed' }, '2027-03-11', '2027-03-16', { today: '2026-12-24', people, busy: [] });
  check('Ahmed only: his PTO only, no flag line before the pick-by date', J(only) === J(['Saved as Porto’s dates', 'Nothing goes on the calendar by itself: add it from the file VERA gives you', 'PTO: 4 days for Ahmed (8 left in 2027)']), J(only));
  check('dates that don’t work say so in amber', J(c.mtChooseLines_({ title: 'Porto' }, '2027-03-16', '2027-03-11', {})) === J([{ t: 'Those dates don’t work: the return must be after leaving, within 90 nights', warn: true }]));
  const up = fnSrc(MT, 'webMyTripUpdate_');
  check('the route: a preview never saves, and the save returns the card’s lines', /if \(body\.preview && op !== 'choose'\) return \{ ok: true, preview: true, lines: \[\] \};/.test(up) && /if \(body\.preview\) return \{ ok: true, preview: true, lines: mtChooseLinesFor_\(idea, body\.start, body\.end\) \};/.test(up) && /var chooseLines = mtChooseLinesFor_\(idea, body\.start, body\.end\);/.test(up) && /if \(op === 'choose' && saved && saved\.ok\) saved\.lines = chooseLines;/.test(up));
}

console.log('\npicking an itinerary option');
{
  const c = ctx(fnSrc(WEB, 'tdDecideLines_'));
  const l = c.tdDecideLines_({ title: 'Tasca do Rio', date: '2027-01-02' }, 3, JSON.stringify({ wx: 'wet', asOf: '2026-12-24' }));
  check('the card: the pick, the forecast kept, the others aren’t removed, undo', J(l) === J(['“Tasca do Rio” is the pick; the open-decision reminder for it stops', 'Today’s forecast for Jan 2 (some rain) is kept: if it turns, VERA tells you', 'The other 2 options aren’t removed: delete any holds you don’t need', 'Undo any time: reopen the decision']), J(l));
  check('no forecast: no weather line', !c.tdDecideLines_({ title: 'X', date: '2027-01-02' }, 2, '').some(x => /forecast/.test(x)));
  const dec = fnSrc(WEB, 'webDecideTripOption_');
  check('the route: the preview returns before the decision is written; the save carries the same lines', dec.indexOf('if (p.preview) return') !== -1 && dec.indexOf('if (p.preview) return') < dec.indexOf("tdWriteDecision_(tripKey, groupKey, chosen.date, 'Decided'") && /res\.lines = lines;/.test(dec));
}

console.log('\nthe screens');
{
  const blk = (s, a, b) => s.slice(s.indexOf(a), s.indexOf(b, s.indexOf(a)));
  const PK = s => blk(s, '// ---- PackPlus (', '// ---- /PackPlus ----');
  check('packing: the card above Remake, shared word for word', PK(APP).length > 1000 && PK(APP) === PK(LITE) && /props\.hasList\?h\(SavePreview,\{apiUrl:props\.apiUrl,apiToken:props\.apiToken,how:'get',body:Object\.assign\(\{action:'generate_packing'\},b\)\}\):null,/.test(PK(APP)));
  check('packing: the toast says what was made', /sfSay_\(\{msg:r&&r\.lines&&r\.lines\.length\?'Done: '\+sfLinesText_\(r\.lines\)\.join\('; '\)\+'\.':'✓ The packing list is made\.'\}\)/.test(PK(APP)));
  check('who’s going (full): a tap asks with the card; Save sends it; the toast says what changed', /className:'it-traveler','data-tv':t,onClick:function\(\)\{setTravelerFilter\(t\);setTvAsk\(/.test(APP) && /React\.createElement\(SavePreview,\{apiUrl:apiUrl,apiToken:apiToken,how:'get',body:\{action:'set_trip_meta',tripKey:trip\.startDate\+'\|'\+trip\.label,traveler:tvAsk\}\}\)/.test(APP) && /className:'it-tv-save'[^\n]*onSetTraveler\(tv\)[^\n]*'Done: '\+sfLinesText_\(r\.lines\)/.test(APP) && !/if\(onSetTraveler\)onSetTraveler\(t\);/.test(APP));
  check('who’s going (lite): the same', /onClick=\{e=>\{e\.stopPropagation\(\);askTraveler\(tripKey,tv\);\}\}/.test(LITE) && /<SavePreview apiUrl=\{apiUrl\} apiToken=\{apiToken\} how="get" body=\{\{action:'set_trip_meta',tripKey,traveler:tvAsks\[tripKey\]\}\} \/>/.test(LITE) && /'Done: ' \+ sfLinesText_\(r\.lines\)\.join\('; '\)/.test(LITE));
  const mtCard = "c.start&&c.end&&props.apiUrl?h(SavePreview,{apiUrl:props.apiUrl,apiToken:props.apiToken,body:{action:'my_trip_update',id:p.id,op:'choose',start:c.start,end:c.end,label:p.title}}):null,";
  check('pencilled dates: the card in both, and the toast', APP.indexOf(mtCard) !== -1 && LITE.indexOf(mtCard) !== -1 && (APP.match(/'✓ Dates chosen for '\+p\.title/g) || []).length === 1 && (LITE.match(/'✓ Dates chosen for '\+p\.title/g) || []).length === 1);
  check('option pick (full): Confirm asks with the card', /itinOptionsList\(item,onDecideOption\?function\(o\)\{setPickAsk\(o\);\}:null,onReopenDecision,/.test(APP) && /className:'itin-pick-ask'[^\n]*SavePreview,\{apiUrl:apiUrl,apiToken:apiToken,how:'get',body:\{action:'decide_trip_option'/.test(APP) && /showToast\(dr&&dr\.lines&&dr\.lines\.length\?'Done: '/.test(APP));
  check('option pick (lite): the same', /onClick=\{\(\) => pickBody \? setPickAsk\(o\) : onDecide\(o\)\}/.test(LITE) && /<SavePreview apiUrl=\{apiUrl\} apiToken=\{apiToken\} how="get" body=\{pickBody\(pickAsk\)\} \/>/.test(LITE) && /action:'decide_trip_option', tripKey:`\$\{trip\.startDate\}\|\$\{trip\.label\}`/.test(LITE));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
