// Packing, meals, trip ideas and gifts without AI (HistoryNoAi.js, #260 phase 5b): each suggests from
// the household's own history, and every suggestion goes where you review it first. Everything is invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const HN = read('HistoryNoAi.js'), OH = read('OnHand.js'), MP = read('MealPlan.js'), WA = read('WebApp.js'), PK = read('PackPlus.js'), TG = read('TripGifts.js'),
  ID = read('ImportantDates.js'), BP = read('BucketPlus.js'), RC = read('Recipes.js'), CH = read('Chat.js'), GW = read('AiGateway.js'), APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
function extractFn(src, name) {
  const start = src.indexOf('function ' + name + '(');
  if (start === -1) throw new Error('not found: ' + name);
  let depth = 0;
  for (let j = src.indexOf('{', start); j < src.length; j++) { if (src[j] === '{') depth++; else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(start, j + 1); } }
  throw new Error('unbalanced: ' + name);
}
const S = { console, JSON, Math, String, Number, Object, Array, isNaN, isFinite, parseInt, RegExp, Date, Logger: { log() {} } };
vm.createContext(S);
vm.runInContext(HN, S);
vm.runInContext(['mpIngredient_', 'mpCovers_'].map(n => extractFn(OH, n)).join('\n') + '\nvar MP_STAPLES_ = ' + OH.match(/var MP_STAPLES_ = (\/.*\/);/)[1] + ';', S);
vm.runInContext(extractFn(PK, 'pkOutfitDays_'), S);

// ---- meals ----
const recipes = [{ name: 'Spinach Pasta', time: '25 min', ingredients: '1 lb pasta\n2 cups fresh spinach\nsalt\nparmesan' },
  { name: 'Roast Chicken', time: '1 hr 30 min', ingredients: '1 whole chicken\nlemons\nolive oil' }, { name: 'Tacos', time: 'PT20M', ingredients: 'tortillas;ground beef;salsa' }];
const base = { open: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], recipes, onHand: [{ item: 'Spinach', useSoon: true }, { item: 'Chicken' }],
  ratings: { again: ['Roast Chicken', 'Fish Pie'], skip: ['Liver'] }, recent: ['Fish Pie'], past: ['Chili', 'Liver', 'Takeout', 'Spinach Pasta'],
  sched: { Tue: { busy: true }, Wed: { away: true }, Thu: { gathering: 'Book club potluck' }, Fri: { guests: true } } };
let m = S.hnMeals_(base);
check('meals: liked dinners and on-hand use first; busy → a quick recipe; away; gathering; guests', J(m.days.map(d => [d.day, d.meal, d.type])) ===
  J([['Mon', 'Roast Chicken', 'Home Cooked'], ['Tue', 'Spinach Pasta', 'Home Cooked'], ['Wed', 'Away', 'Eating Out'], ['Thu', 'Book club potluck', 'Home Cooked'], ['Fri', 'Tacos', 'Home Cooked']]), J(m.days));
check('meals: each says why, in plain words', /^You’d have it again: uses Chicken$/.test(m.days[0].why) && m.days[1].why === 'Busy evening: about 25 minutes' && /cook for more/.test(m.days[4].why), J(m.days.map(d => d.why)));
check('meals: on-hand items it uses are named, and only real ones', J(m.days[1].uses) === J(['Spinach']) && J(m.days[0].uses) === J(['Chicken']));
check('meals: never a Skip dinner, a recent one, or a placeholder like Takeout', !m.days.some(d => /Liver|Fish Pie/.test(d.meal)) && m.days.filter(d => d.meal === 'Takeout').length === 0);
check('meals: still to buy, without staples (salt, olive oil) or what’s on hand (the chicken)', J(m.stillToBuy) === J(['lemons', 'pasta', 'parmesan', 'tortillas', 'beef', 'salsa']), J(m.stillToBuy));
check('meals: a Skip dinner is never offered, even when it’s the only one', J(S.hnMeals_({ open: ['Mon'], ratings: { skip: ['liver'] }, past: ['Liver'] }).days) === '[]');
check('meals: a busy evening with no quick recipe → Takeout', S.hnMeals_({ open: ['Tue'], sched: { Tue: { busy: true } }, recipes: [recipes[1]] }).days[0].meal === 'Takeout');
check('meals: when everything was recent, it still offers something', S.hnMeals_({ open: ['Mon'], past: ['Chili'], recent: ['Chili'] }).days[0].meal === 'Chili' && S.hnMeals_({}).noAi === true);
check('meals wired: the picks route answers from history, still only picks you keep', /if \(typeof hnMeals_ === 'function'\) \{\s*var past = mpTry_\(function\(\) \{ return mpPastMeals_\(12\); \}, \[\]\);/.test(OH) && /noAi: !!r\.noAi \};/.test(OH));
check('meals wired: the older "suggest the week" no longer writes when AI is off', /if \(typeof hnMeals_ === 'function' && typeof mpPastMeals_ === 'function'\) \{[\s\S]{0,400}return nh\.days\.map\(function\(d\) \{ return \{ day: d\.day, meal: d\.meal, type: d\.type, why: d\.why, noAi: true \}; \}\);/.test(MP) && /saved: !noAi/.test(WA) && /not saved: keep the ones you want in Meal Plan/.test(CH));
check('meals: both dashboards say the picks came from history', [APP, LITE].every(x => /res&&res\.noAi\?'AI is off, so these come from your history/.test(x) && /noAi:!!r\.noAi\}\);setOff/.test(x)));

// ---- packing ----
check('packing: the closest past trip to copy, and why', /^AI is off, so VERA can’t build a new list\. Copy one from a past trip under “Start from a past trip”: Lisbon \(2025-05\) is the closest, same place, 7 nights\./.test(S.hnPackingWords_([{ label: 'Lisbon', start: '2025-05-02', why: 'same place, 7 nights' }], true)));
check('packing: no past list → add by hand; AI down (not off) says so', /no earlier trip with a list/.test(S.hnPackingWords_([], true)) && /^AI isn’t answering right now/.test(S.hnPackingWords_([], false)));
check('packing wired: nothing written, the similar trips offered', /if \(response\.getResponseCode\(\) !== 200 && typeof hnPackingWords_ === 'function'\) \{[\s\S]{0,300}webPkSimilar_\([\s\S]{0,200}throw new Error\(hnPackingWords_\(sim,/.test(WA));
const items = [{ date: '2027-01-10', type: 'flight', title: 'UA 110 IAD→LIS' }, { date: '2027-01-11', type: 'activity', title: 'Sintra day trip' },
  { date: '2027-01-11', type: 'restaurant', title: 'Belcanto', metadata: '{"dresscode":"smart casual"}' }];
const days = S.pkOutfitDays_(items, '2027-01-10', '2027-01-13');
check('outfit days: each day, its first item, dress code, travel days', J(days.map(d => [d.date, d.label, d.dress, d.travel])) === J([['2027-01-10', 'UA 110 IAD→LIS', '', true], ['2027-01-11', 'Sintra day trip', 'smart casual', false], ['2027-01-12', '', '', false], ['2027-01-13', '', '', true]]));
let of = S.hnOutfits_({ travellers: ['Ahmed', 'Victoria'], days, loF: 48, hiF: 61 });
check('outfits: one look per day for the weather band; travel outfit; evening look for a dress code', of.people.length === 2 && J(of.people[0].days[1].looks.map(l => l.when)) === J(['Day', 'Evening']) &&
  J(of.people[0].days[1].looks[0].pieces) === J(['Long-sleeve shirt', 'Jeans', 'Sneakers', 'Light jacket']) && of.people[0].days[0].looks[0].when === 'Travel' && /smart casual/.test(of.people[0].days[1].looks[1].note) && of.people[0].days[2].label === 'Day 3' && of.people[0].days[0].weather === 'about 61° / 48°F');
check('outfit days: a flight mid-trip makes a travel day', S.pkOutfitDays_([{ date: '2027-01-12', type: 'Flight', title: 'TP 1 LIS→OPO' }], '2027-01-10', '2027-01-14')[2].travel === true);
check('outfits: hot and cold days dress for it', /Shorts/.test(J(S.hnOutfits_({ travellers: ['A'], days: [{ date: 'x' }], hiF: 90, loF: 75 }))) && /Coat/.test(J(S.hnOutfits_({ travellers: ['A'], days: [{ date: 'x' }], hiF: 35, loF: 20 }))));
check('outfits wired: a plan to look over, marked without AI', /var noAi = r\.json == null && \(r\.kind === 'http' \|\| r\.kind === 'network'\) && typeof hnOutfits_ === 'function';/.test(PK) && /if \(noAi\) plan\.noAi = true;/.test(PK) && /noAi: !!\(o && o\.plan\.noAi\)/.test(PK) && [APP, LITE].every(x => /d\.noAi\?'Made without AI: one look a day/.test(x)));

// ---- trip ideas ----
check('place words: accents, stop words and short words out', J(S.hnWords_('Cruise: Lisbon, Portugal; stops: Cádiz & Málaga')) === J(['lisbon', 'portugal', 'cadiz', 'malaga']));
const past = [{ tripKey: '2024-05-01|Lisbon', tripLabel: 'Lisbon', title: 'Time Out Market', type: 'restaurant', status: 'added' },
  { tripKey: '2024-05-01|Lisbon', tripLabel: 'Lisbon', title: 'Oceanarium', status: 'dismissed' }, { tripKey: '2023-03-01|Rome', tripLabel: 'Rome', title: 'Pantheon', status: 'added' },
  { tripKey: '2027-01-10|Lisbon again', tripLabel: 'Lisbon again', title: 'Fado night', status: 'added' }, { tripKey: '2022-01-01|Porto', tripLabel: 'Porto', title: 'Livraria Lello', status: 'added', address: 'Lisbon road' }];
const bucket = [{ City: 'Porto', Country: 'Portugal', Notes: 'Port cellars' }, { City: 'Lisbon', Country: 'Portugal' }, { City: 'Evora', Country: 'Portugal', Visited: 'Yes' }, { City: 'Madrid', Country: 'Spain' }];
let rc = S.hnRecs_(S.hnWords_('Lisbon, Portugal'), past, bucket, '2027-01-10|Lisbon again');
check('recs: what you added on earlier trips there, plus bucket-list places in the same country', J(rc.map(r => r.title)) === J(['Time Out Market', 'Livraria Lello', 'Day trip: Porto']), J(rc.map(r => r.title)));
check('recs: never dismissed ones, this trip’s own, other countries, visited places, or the city itself', !rc.some(r => /Oceanarium|Fado|Pantheon|Madrid|Evora|Day trip: Lisbon/.test(r.title)));
check('recs: each says where it came from', /^You added this on Lisbon\. \(From your history, without AI\.\)$/.test(rc[0].rationale) && /bucket list/.test(rc[2].rationale) && rc[2].description === 'Port cellars');
check('recs wired: history when AI fails, saved pending and marked history; nothing to suggest → says so', /noAiRecs = hnRecsFromHistory_\(tripKey, \[destination, tripLabel\]\.join\(' '\)\);/.test(WA) && /const recsData = noAiRecs \|\| parseRecsResponse_\(rawText\);/.test(WA) && /'pending',\s*noAiRecs \? 'history' : 'ai',/.test(WA) && /nothing from earlier trips to this place or your bucket list/.test(WA));
check('recs: a new run clears the last batch and waiting history ones, never ones you added', /recSrc === 'ai' \|\| \(recSrc === 'history' && String\(allRows\[i\]\[9\]\)\.trim\(\) === 'pending'\)/.test(WA));

// ---- gifts ----
let gi = S.hnGiftIdeas_(S.hnWords_('lisbon'), [{ item: 'Sardine tin', kind: 'souvenir', packsAs: 'food', tripLabel: 'Lisbon' }, { item: 'Limoncello', tripLabel: 'Amalfi' }, { item: 'sardine tin', tripLabel: 'Lisbon spring' }],
  [{ place: 'lisbon and porto', ideas: [{ item: 'Azulejo tile', packsAs: 'fragile' }] }, { place: 'rome', ideas: [{ item: 'Espresso cups' }] }]);
check('trip gifts: what you bought there before, and ideas saved for the same place', J(gi.map(x => [x.item, x.note])) === J([['Sardine tin', 'You bought it on Lisbon'], ['Azulejo tile', 'Saved for lisbon and porto']]), J(gi));
check('trip gifts wired: shown, not saved; saved ideas kept; none → says so', /var past = tgCleanIdeas_\(hnGiftsFromHistory_\(place\), us\);/.test(TG) && /if \(past\.length\) return \{ ok: true, place: place, ideas: past, saved: false, noAi: true, note: 'AI is off, so these come from your earlier trips\.' \};/.test(TG) && /there are no gifts from earlier trips there yet/.test(TG) && !/sheet\.appendRow\(row\);[\s\S]{0,30}noAi/.test(TG));
check('date gifts: wish list by priority, skipping bought; else interests; else nothing', S.hnDateGifts_([{ item: 'Kindle', price: 140, priority: 'Low' }, { item: 'Pottery class', priority: 'High' }, { item: 'Scarf', status: 'Purchased', priority: 'High' }], [])
  === ' From their wish list: Pottery class; Kindle (~$140). (From your history, without AI.)' && /interests: hiking, jazz\./.test(S.hnDateGifts_([], [{ interest: 'hiking' }, { interest: 'jazz' }])) && S.hnDateGifts_([], []) === '');
check('date gifts wired: when AI gives nothing back', /\} else if \(typeof hnDateGifts_ === 'function'\) \{\s*reason \+= hnDateGifts_\(wishItems, interests\);/.test(ID));

// ---- the rest ----
check('place facts and recipe photos say AI is off instead of "try again"', /AI is off, so VERA can’t look up the best months and flight times/.test(BP) && /AI is off, so VERA can only read recipe sites that publish their recipe data/.test(RC));
check('5b is live in the gateway', /var AI_PARTS_SHIPPED_ = \[[^\]]*'5b'[^\]]*\];/.test(GW));
check('AI page: packing, meals, trip ideas, gifts say what they do without AI', /f\.id==='packing'&&f\.ready\?'Offers the closest past trip’s list to copy/.test(APP) && /f\.id==='meals'&&f\.ready\?/.test(APP) && /f\.id==='tripideas'&&f\.ready\?/.test(APP) && /f\.id==='gifts'&&f\.ready\?/.test(APP));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
