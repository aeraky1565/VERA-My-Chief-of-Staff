// The weekend memo, rethought (WeekendOpenTime.js, Dec 30): open time first. The windows and
// their weather, the AI's ideas (checked: how many, links, "book by"), Already on, Don't miss
// (Tasks within a week, ★ favorites' birthdays within 10 days, the Career OS session), the
// subject, the email, the trip city, and the wiring into runWeekendPlanner_. Everything invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const WOT = read('WeekendOpenTime.js'), WP = read('WeekendPlanner.js'), PS = read('PTOStrategy.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
function fnSrc(src, name) { const a = src.indexOf('function ' + name + '('); if (a === -1) return 'function ' + name + '(){ throw new Error("missing ' + name + '"); }'; let d = 0, j = src.indexOf('{', src.indexOf(')', a)); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); }
const c = { Object, String, Number, Math, JSON, Date, Array, RegExp, isNaN, encodeURIComponent };
vm.createContext(c);
vm.runInContext('var _ptsAddMemo_ = {};\n' + fnSrc(PS, 'ptsAdd_') + '\n' + WOT, c);
const run = (e, v) => { Object.assign(c, v || {}); return vm.runInContext(e, c); };
const DOW = { '2027-03-06': 'Sat', '2027-03-07': 'Sun', '2027-03-09': 'Tue', '2027-03-10': 'Wed', '2027-03-05': 'Fri', '2027-03-08': 'Mon', '2027-03-11': 'Thu', '2027-03-12': 'Fri', '2027-03-13': 'Sat', '2027-03-14': 'Sun' };
c.dow = iso => DOW[iso] || iso;

console.log('\nweather');
check('a forecast entry → temp, condition, rain chance', J(run('wotPart_({ main: { temp: 44.6 }, weather: [{ main: "Clouds" }], pop: 0.32 })')) === J({ temp: 45, cond: 'Clouds', pop: 32 }));
check('no entry: null', run('wotPart_(null)') === null);
check('the words: sunny / cloudy + chance of rain / rain / snow', run('wotWxText_({ temp: 45, cond: "Clear", pop: 0 })') === '45°, sunny' && run('wotWxText_({ temp: 50, cond: "Clouds", pop: 30 })') === '50°, cloudy, chance of rain' && run('wotWxText_({ temp: 38, cond: "Rain", pop: 80 })') === '38°, rain' && run('wotWxText_({ temp: 28, cond: "Snow", pop: 60 })') === '28°, snow');
check('the icons', run('wotIcon_("Clear", 0)') === '☀️' && run('wotIcon_("Rain", 80)') === '🌧️' && run('wotIcon_("Snow", 50)') === '❄️' && run('wotIcon_("Clouds", 10)') === '☁️' && run('wotIcon_("Clouds", 40)') === '🌦️');

console.log('\nthe trip’s city');
check('"Christmas in Chicago Trip" → Chicago', run('wotTripCity_("Christmas in Chicago Trip")') === 'Chicago');
check('"🌴 Tampa weekend" → Tampa; "Trip to San Diego" → San Diego', run('wotTripCity_("🌴 Tampa weekend")') === 'Tampa' && run('wotTripCity_("Trip to San Diego")') === 'San Diego');
check('nothing city-like: empty', run('wotTripCity_("family trip")') === '');
check('the weekend memo falls back to it when the itinerary can’t place the trip', /if \(!hit\.coords\) \{ var named = wotTripCity_\(trip\.label\); if \(named && named !== city\) \{ hit = geocodeBest\(named\);/.test(WP));

console.log('\nthe open windows');
const DAYS = [{ key: 'sat', name: 'Saturday', iso: '2027-03-06', city: '' }, { key: 'sun', name: 'Sunday', iso: '2027-03-07', city: '' }];
const EV = [{ title: 'Dinner with the Ortegas', start: '2027-03-06 19:00 EST', end: '2027-03-06 21:00 EST', isAllDay: false },
  { title: 'Brunch', start: '2027-03-07 10:30 EST', end: '2027-03-07 12:00 EST', isAllDay: false },
  { title: 'Holiday', start: '2027-03-07', end: '2027-03-08', isAllDay: true }];
let W = run('wotWindows_(E, D)', { E: EV, D: DAYS });
check('an evening plan leaves the whole day open: one "Saturday" window', (W[0] || {}).key === 'sat-day' && (W[0] || {}).label === 'Saturday', J(W));
check('a late-morning brunch takes the morning: Sunday afternoon is the window', (W[1] || {}).key === 'sun-pm' && (W[1] || {}).label === 'Sunday afternoon', J(W));
check('all-day events don’t block anything', W.length === 2);
W = run('wotWindows_(E, D)', { E: [{ title: 'Long day', start: '2027-03-06 09:00 EST', end: '2027-03-06 17:00 EST', isAllDay: false }], D: DAYS });
check('a day that’s spoken for gets no window', J(W.map(w => w.key)) === J(['sun-day']), J(W));
W = run('wotWindows_([], D)', { D: [Object.assign({}, DAYS[0], { travel: 'travel home from Chicago' }), DAYS[1]] });
check('a travel day gets no window', J(W.map(w => w.key)) === J(['sun-day']));
W = run('wotWindows_(E, D)', { E: [{ title: 'Gym', start: '2027-03-06 08:00 EST', end: '2027-03-06 09:00 EST', isAllDay: false }, { title: 'Gym', start: '2027-03-07 08:00 EST', end: '2027-03-07 09:00 EST', isAllDay: false }], D: DAYS });
check('at most 3 windows', W.length === 2 || W.length === 3, J(W));
check('a window carries its own part’s weather', J(run('wotWindowWx_({ day: "sun", part: "pm" }, X)', { X: { sun: { parts: { am: { temp: 40, cond: 'Clear', pop: 0 }, pm: { temp: 38, cond: 'Rain', pop: 80 }, day: { temp: 39, cond: 'Clouds', pop: 50 } } } } })) === J({ icon: '🌧️', text: '38°, rain', part: { temp: 38, cond: 'Rain', pop: 80 } }));

console.log('\nalready on');
check('one line: the timed plans, and a travel day first', J(run('wotAlreadyOn_(E, D)', { E: EV, D: [Object.assign({}, DAYS[0], { travel: 'travel home from Chicago' }), DAYS[1]] })) === J(['Sat travel home from Chicago', 'Sat 7 PM Dinner with the Ortegas', 'Sun 10:30 AM Brunch']));

console.log('\nthe ideas');
const WIN = [{ key: 'sat-day', day: 'sat', part: 'day', label: 'Saturday', city: '' }, { key: 'sun-pm', day: 'sun', part: 'pm', label: 'Sunday afternoon', city: '' }];
const RAW = [{ title: 'Spring craft fair', link: 'https://example.org/fair' }, { title: 'A show', link: 'https://example.org/show' }];
let I = run('wotIdeas_(A, W, R, function(w) { return "Fairfax, VA"; })', { A: { windows: [
  { key: 'nope', ideas: [{ title: 'Ghost' }] },
  { key: 'sat-day', ideas: [{ title: 'Spring craft fair', why: '9–3 · 15 min away', event: 1, bookBy: '' }, { title: 'Burke Lake loop', why: 'dry and mild', event: 0, bookBy: 'Thu' }, { title: 'A third', event: 0 }] },
  { key: 'sun-pm', ideas: [{ title: 'A show', why: 'indoors for the rain', event: 2, bookBy: 'Thu' }, { title: 'One too many', event: 0 }] }] }, W: WIN, R: RAW });
I['sat-day'] = I['sat-day'] || []; I['sun-pm'] = I['sun-pm'] || [];
check('at most 2 per window, 3 in all, only for windows that exist', I['sat-day'].length === 2 && I['sun-pm'].length === 1 && !I.nope, J(I));
check('an event idea links to the event’s page', (I['sat-day'][0] || {}).link === 'https://example.org/fair' && (I['sat-day'][0] || {}).linkLabel === 'Details');
check('any other idea gets a map search, never "book by"', /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=Burke%20Lake%20loop%20Fairfax%2C%20VA$/.test((I['sat-day'][1] || {}).link) && (I['sat-day'][1] || {}).linkLabel === 'Map', J(I['sat-day'][1]));
check('"book by" only from an event that says so', (I['sun-pm'][0] || {}).linkLabel === 'Book by Thu' && (I['sun-pm'][0] || {}).link === 'https://example.org/show');
check('nothing back from the AI: no ideas', J(run('wotIdeas_(null, W, [], function() { return ""; })', { W: WIN })) === '{}');

console.log('\ndon’t miss');
const TASKS = [{ task: 'Renew the car registration', dueDate: '2027-03-07', daysUntilDue: 4 }, { task: 'Later thing', dueDate: '2027-03-20', daysUntilDue: 17 }, { task: 'Overdue thing', dueDate: '2027-03-01', daysUntilDue: -2 }, { task: 'No date', dueDate: '', daysUntilDue: null }];
const DATES = [{ person: 'Rosa', label: 'Birthday', daysAway: 6, iso: '2027-03-09' }, { person: 'Rosa Marín', label: 'Birthday', daysAway: 6, iso: '2027-03-09' },
  { person: 'Kim Lowe', label: 'Birthday', daysAway: 2, iso: '2027-03-05' }, { person: 'Pat Doe', label: 'Birthday', daysAway: 1, iso: '2027-03-04' }, { person: 'Rosa', label: 'Anniversary', daysAway: 3, iso: '2027-03-06' }];
const FAV = run('wotFavNames_(["H1", "H2"], P)', { P: [{ householdId: 'H1', name: 'Rosa Marín' }, { householdId: 'H2', name: 'Kim Lowe' }, { householdId: 'H3', name: 'Pat Doe' }] });
check('favorites: everyone in the ★ households', J(FAV) === J(['Rosa Marín', 'Kim Lowe']));
check('"Rosa" in Important Dates matches the favorite Rosa Marín; Pat Doe isn’t a favorite', run('wotIsFav_("Rosa", F)', { F: FAV }) === true && run('wotIsFav_("Pat Doe", F)', { F: FAV }) === false && run('wotIsFav_("Rosalind", F)', { F: FAV }) === false);
let M = run('wotDontMiss_(T, D, F, "2027-03-03", dow)', { T: TASKS, D: DATES, F: FAV });
check('soonest first: Kim’s birthday (call), the Task, Rosa’s birthday once (card by …)', J(M.map(x => x.icon + ' ' + x.text + ' · ' + x.action)) === J(['🎂 Kim Lowe’s birthday · Fri · call or text', '✅ Renew the car registration · due Sun', '🎂 Rosa’s birthday · Tue · send a card by Fri']), J(M));
check('…not a non-favorite, not an anniversary, not a Task due later, overdue or undated', !M.some(x => /Pat|Later|Overdue|No date|Anniversary/.test(x.text)));
check('Tasks alone: only the one due within 7 days', J(run('wotDontMiss_(T, [], [], "2027-03-03", dow)', { T: TASKS }).map(x => x.text)) === J(['Renew the car registration']));
check('birthdays alone: Rosa once (listed as “Rosa” and “Rosa Marín”), Kim, never Pat', J(run('wotDontMiss_([], D, F, "2027-03-03", dow)', { D: DATES, F: FAV }).map(x => x.text)) === J(['Kim Lowe’s birthday · Fri', 'Rosa’s birthday · Tue']));
M = run('wotDontMiss_(T, D, F, "2027-03-03", dow, X)', { T: TASKS, D: DATES, F: FAV, X: [{ days: 4, icon: '🧭', text: 'Career: Sunday session due (fortnight review)', action: 'Sunday' }] });
check('at most 3, the Career OS session counts as one', M.length === 3 && M.some(x => x.icon === '🧭'), J(M));
check('the weekend memo passes the Career OS line in', /var wotCareer = cosMemoLineFor_\(wotSunIso\);/.test(WP) && /extraMiss: wotExtra/.test(WP));

console.log('\nthe subject');
const WX = { sat: { parts: { day: { temp: 45, cond: 'Clear', pop: 0 } } }, sun: { parts: { day: { temp: 38, cond: 'Rain', pop: 80 } } } };
check('the weather’s shape and the first thing not to miss', run('wotSubject_(X, M)', { X: WX, M: [{ icon: '🎂', text: 'Kim Lowe’s birthday · Fri', action: 'call or text' }] }) === '📅 Sunny Saturday, rainy Sunday · Kim Lowe’s birthday Fri');
check('the same both days: one word; away: the city', run('wotSubject_(X, [], "Chicago")', { X: { sat: WX.sat, sun: { parts: { day: { temp: 40, cond: 'Clear', pop: 0 } } } } }) === '📅 Sunny weekend in Chicago');
check('a Task: its name', run('wotSubject_(X, M)', { X: WX, M: [{ icon: '✅', text: 'Renew the car registration', action: 'due Sun' }] }) === '📅 Sunny Saturday, rainy Sunday · Renew the car registration');

console.log('\nthe memo');
const G = { weatherData: { sat: { parts: { am: { temp: 44, cond: 'Clear', pop: 0 }, pm: { temp: 47, cond: 'Clear', pop: 5 }, day: { temp: 45, cond: 'Clear', pop: 0 } } }, sun: { parts: { am: { temp: 40, cond: 'Clouds', pop: 20 }, pm: { temp: 38, cond: 'Rain', pop: 80 }, day: { temp: 39, cond: 'Rain', pop: 60 } } } },
  days: DAYS, events: EV, rawEvents: RAW, tasks: TASKS, dates: DATES, favNames: FAV, todayIso: '2027-03-03', homeCity: 'Fairfax, VA', awayCity: '',
  aiResult: { windows: [{ key: 'sat-day', ideas: [{ title: 'Spring craft fair', why: '9–3 · 15 min away', event: 1 }] }, { key: 'sun-pm', ideas: [{ title: 'A show', why: 'indoors for the rain', event: 2, bookBy: 'Thu' }] }] } };
c.G = G; c.G.dow = c.dow;
const MM = run('wotMemo_(G)');
check('subject', MM.subject === '📅 Sunny Saturday, rainy Sunday · Kim Lowe’s birthday Fri', MM.subject);
check('text: open time first, each window with its weather and idea, then Already on, then Don’t miss', /^Sunny Saturday, rainy Sunday · Kim Lowe’s birthday Fri\n\nYOUR OPEN TIME\n☀️ Saturday · 45°, sunny\n   Spring craft fair — 9–3 · 15 min away · Details: https:\/\/example\.org\/fair\n🌧️ Sunday afternoon · 38°, rain\n   A show — indoors for the rain · Book by Thu: https:\/\/example\.org\/show\n\nAlready on: Sat 7 PM Dinner with the Ortegas · Sun 10:30 AM Brunch\.\n\nDON’T MISS\n🎂 Kim Lowe’s birthday · Fri · call or text\n/.test(MM.text), MM.text);
check('no prose, no trip notes, no Last week, no time off, no radar', !/Weekend Memo —|Last week|TIME OFF|ON YOUR RADAR|From your trip notes/.test(MM.text + MM.html));
check('html: the window boxes (sunny is warm, rainy is grey), the links, the Don’t miss list', /background:#fff7e0[^>]*><div[^>]*>☀️ Saturday · 45°, sunny<\/div>/.test(MM.html) && /background:#eef2f7[^>]*><div[^>]*>🌧️ Sunday afternoon · 38°, rain<\/div>/.test(MM.html) && /href="https:\/\/example\.org\/show"[^>]*>Book by Thu →<\/a>/.test(MM.html) && /Don’t miss/.test(MM.html), MM.html.slice(0, 400));
check('the ideas are kept for next week’s anti-repeat', J(MM.activities) === J(['Spring craft fair', 'A show']));
const NOAI = run('wotMemo_(Object.assign({}, G, { aiResult: null }))');
check('AI off: the windows still go with their weather, saying nothing was picked', /☀️ Saturday · 45°, sunny<\/div><div[^>]*>Open\. Nothing picked this time\.<\/div>/.test(NOAI.html) && NOAI.activities.length === 0);
const FULL = run('wotMemo_(Object.assign({}, G, { events: [{ title: "Busy", start: "2027-03-06 09:00 EST", end: "2027-03-06 18:00 EST", isAllDay: false }, { title: "Busy", start: "2027-03-07 09:00 EST", end: "2027-03-07 18:00 EST", isAllDay: false }] }))');
check('a weekend that’s spoken for says so', /The weekend is spoken for\./.test(FULL.text) && !FULL.windows.length);
const AWAY = run('wotMemo_(Object.assign({}, G, { days: [{ key: "sat", name: "Saturday", iso: "2027-03-06", city: "Chicago" }, { key: "sun", name: "Sunday", iso: "2027-03-07", city: "Chicago" }], events: [], awayCity: "Chicago", aiResult: null }))');
check('away: the city on each window and in the subject', /☀️ Saturday · Chicago · 45°, sunny/.test(AWAY.text) && /in Chicago/.test(AWAY.subject), AWAY.text);

console.log('\nthe days');
const TRIPS = [{ startDate: '2026-12-12', endDate: '2027-03-06', label: 'Christmas in Chicago Trip' }];
const LP = { sat: { away: true, city: 'Chicago, IL' }, sun: { away: false, city: 'Fairfax, VA' } };
const DD = run('wotDays_(L, T, "2027-03-06", "2027-03-07")', { L: LP, T: TRIPS });
check('coming home Saturday: a travel day from the trip’s city; Sunday at home', DD[0].travel === 'travel home from Chicago' && DD[0].city === 'Chicago' && !DD[1].travel && DD[1].city === '', J(DD));
const DL = run('wotDays_(L, T, "2027-03-06", "2027-03-07")', { L: { sat: { away: true, city: '' }, sun: { away: true, city: 'Tampa' } }, T: [{ startDate: '2027-03-06', endDate: '2027-03-09', label: 'Tampa weekend' }] });
check('leaving Saturday: a travel day to the trip’s city', DL[0].travel === 'travel to Tampa', J(DL));

console.log('\nwired in');
check('the run builds the open-time memo and sends its subject, text and html', /var wotM = wotMemo_\(\{/.test(WP) && /var memoSubject = wotM\.subject, description = wotM\.text;/.test(WP) && /sendVeraEmail_\(CONFIG\.MORNING_NUDGE_EMAIL, memoSubject, description, \{ name: 'VERA', htmlBody: wotM\.html \}, 'weekend_memo'\);/.test(WP));
check('the AI is asked for ideas for the windows, not prose', /sections\.push\(ctx\.openWindows \? wotPromptTask_\(/.test(WP) && /openWindows:\s+wotOpen,/.test(WP) && /"windows": \[\{ "key": "one of the keys above"/.test(WOT));
check('…and only when there is open time', /var claudeResult = wotOpen\.length \? wotCallAi_\(prompt\) : \{ windows: \[\], activities: \[\], tripQuestions: \[\] \};/.test(WP));
check('the weather has morning and afternoon readings', (WP.match(/parts: \{ am: wotPart_\(closestToHour\((sat|sun)Entries, 10\)\), pm: wotPart_\(closestToHour\(\1Entries, 15\)\)/g) || []).length === 2);
check('favorites come from People ★', /wotFavNames_\(abFavorites_\(\), \(wotBook && wotBook\.people\) \|\| \[\]\)/.test(WP));
check('back Sunday or later: still no memo (unchanged rule)', /String\(t\.endDate\) >= sunStr && String\(t\.endDate\) >= satStr/.test(WP));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
