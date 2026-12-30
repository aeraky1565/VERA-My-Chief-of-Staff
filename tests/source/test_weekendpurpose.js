// #279 part 2: the weekend memo plans around the trip's own purpose (#280), asks what it needed
// to know on the trip's flag, says the weekend's shape in its subject, and looks 3 weeks ahead.
// Invented data throughout.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const WP = read('WeekendPlanner.js'), PTS = read('PTOStrategy.js'), CODE = read('Co' + 'de.js');

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
function extractFn(src, name) {
  const start = src.indexOf('function ' + name + '(');
  if (start === -1) throw new Error('not found: ' + name);
  let depth = 0;
  for (let j = src.indexOf('{', start); j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(start, j + 1); }
  }
  throw new Error('unbalanced: ' + name);
}
const c = { String, Number, JSON, Math, Date, Array, Object, RegExp };
vm.createContext(c);
['wkTripPurposeLines_', 'wkTripQuestions_', 'wkQuestionId_', 'wkSubject_', 'wkCarryLine_', 'wkTripBox_', 'wkChip_', 'escapeHtmlWknd_', 'htmlTripBox_', 'htmlTimeOffBlock_', 'htmlSectionLabel_', 'htmlRadarBlock_', 'assembleWeekendMemoText_',
 'formatWeatherBlock_', 'weatherFallbackSentence_', 'formatCarryBlock_', 'formatLocalEventsBlock_', 'formatRadarBlock_', 'classifyWeekend_', 'describeWeekendLocation_'].forEach(n => vm.runInContext(extractFn(WP, n), c));
['WKND_NOT_OUTING_', 'WKND_OWN_STAY_'].forEach(n => vm.runInContext((WP.match(new RegExp('^var ' + n + '[^\\n]*$', 'm')) || [''])[0], c));
vm.runInContext(WP.slice(WP.indexOf('var GUEST_KEYWORDS_'), WP.indexOf(';', WP.indexOf('var GUEST_KEYWORDS_')) + 1), c);
vm.runInContext(WP.slice(WP.indexOf('var WKND_EMAIL_COLORS_'), WP.indexOf('};', WP.indexOf('var WKND_EMAIL_COLORS_')) + 2), c);

console.log('The trip’s purpose leads the plan');
{
  const L = c.wkTripPurposeLines_({ label: 'Invented Christmas in Chicago', context: 'Working Trip', notes: 'Christmas with family and the new baby', pace: 'open' }).join('\n');
  check('it says what the trip is for, from its own details', /TRIP PURPOSE/.test(L) && /Kind: Working Trip \(he works on weekdays; the weekend is the free time\)/.test(L) && /Notes: "Christmas with family and the new baby"/.test(L));
  check('…how full it is', /nothing is booked, so the days are open for what the trip is for/.test(L));
  check('…family first, help-shaped', /help-shaped, family-first/.test(L) && /taking a meal off their hands/.test(L));
  check('…at most ONE pick from his interests, optional', /at most ONE suggestion from his own interests, clearly marked optional/.test(L));
  check('a full itinerary: add nothing that competes', /add nothing that competes/.test(c.wkTripPurposeLines_({ pace: 'full' }).join('\n')));
  check('a business trip: evenings near where he stays', /evenings near where he stays/.test(c.wkTripPurposeLines_({ context: 'Business Trip' }).join('\n')));
  check('very long notes are cut', c.wkTripPurposeLines_({ notes: 'x'.repeat(900) }).join('').length < 1600);
  check('the prompt carries it, before the voice rules', /if \(ctx\.tripPurpose\) lines\.push\.apply\(lines, \[''\]\.concat\(wkTripPurposeLines_\(ctx\.tripPurpose\)\)\);/.test(WP)
    && WP.indexOf('wkTripPurposeLines_(ctx.tripPurpose)') < WP.indexOf("'VOICE: warm, direct, specific."));
  check('the run reads the weekend’s trip details and hands them over', /wpPurpose = tripDetails_\(wpTrip\.startDate \+ '\|' \+ wpTrip\.label\);/.test(WP) && /tripPurpose:\s+wpPurpose,/.test(WP));
  check('…not for a family-calendar trip', /if \(wpTrip && !wpTrip\.isExtendedFamily && typeof tripDetails_ === 'function'\)/.test(WP));
}

console.log('\nWhat the memo needed to know goes to the trip’s flag');
{
  check('questions are cleaned: at most 2, real questions, one line', J(c.wkTripQuestions_(['Whose baby is it, and when is it due?', 'no question mark', '  Is   anything\nplanned for Christmas Eve?', 'A third one?', 'x?'])) === J(['Whose baby is it, and when is it due?', 'Is anything planned for Christmas Eve?']));
  check('…anything else is none', J(c.wkTripQuestions_('a string')) === '[]' && J(c.wkTripQuestions_(null)) === '[]');
  check('a stable id for each, so it isn’t asked twice', c.wkQuestionId_('Whose baby is it, and when is it due?') === 'memo-whose-baby-is-it-and-when-is-it-due' && c.wkQuestionId_('Whose baby is it, and when is it due?') === c.wkQuestionId_('Whose baby is it,  and when is it due?'));
  check('the AI is asked for them, and never to guess', /"tripQuestions": \["Only when TRIP PURPOSE is given: at most 2 short questions/.test(WP) && /Never guess the answer instead\./.test(WP));
  check('the reply is cleaned', /result\.tripQuestions = wkTripQuestions_\(result\.tripQuestions\);/.test(WP));
  check('they’re added to the trip’s flag, but not on a dry run or test', /if \(!dryRun && wpTrip && \(claudeResult\.tripQuestions \|\| \[\]\)\.length && typeof tdAskTrip_ === 'function'\)/.test(WP)
    && /try \{ tdAskTrip_\(wpTrip\.startDate \+ '\|' \+ wpTrip\.label, wkTripQuestions_\(claudeResult\.tripQuestions\)\.map\(function\(q\) \{ return \{ id: wkQuestionId_\(q\), q: q \}; \}\)\)/.test(WP));
}

console.log('\nThe subject says the weekend’s shape');
{
  const radar = [{ label: 'Birthday', person: 'Thelma', daysAway: 4 }, { label: 'Birthday', person: 'Haidy', daysAway: 9 }, { label: 'Lease notice', daysAway: 3 }];
  check('a family trip: "Family weekend in Chicago", with a birthday that weekend', c.wkSubject_({ type: 'away' }, 'Chicago', { context: 'Working Trip', notes: 'with family and the new baby' }, radar, 3) === '📅 Family weekend in Chicago · Thelma’s birthday Sunday', c.wkSubject_({ type: 'away' }, 'Chicago', { notes: 'family' }, radar, 3));
  check('another trip: "Weekend in Boston"', c.wkSubject_({ type: 'away' }, 'Boston', { context: 'Business Trip', notes: 'Client workshop' }, [], 3) === '📅 Weekend in Boston');
  check('at home: open, full, with guests, before a trip', c.wkSubject_({ type: 'open' }, '', null, [], 3) === '📅 An open weekend' && c.wkSubject_({ type: 'busy' }, '', null, [], 3) === '📅 A full weekend'
    && c.wkSubject_({ type: 'house_guests' }, '', null, [], 3) === '📅 A weekend with guests' && c.wkSubject_({ type: 'pre_major_trip', preTripLabel: 'Vacation: Invented Lisbon' }, '', null, [], 3) === '📅 A short weekend before Invented Lisbon');
  check('a birthday not on the weekend isn’t in the subject', !/Haidy/.test(c.wkSubject_({ type: 'open' }, '', null, radar, 3)) && c.wkSubject_({ type: 'open' }, '', null, radar, 4) === '📅 An open weekend · Thelma’s birthday Saturday');
  check('both sends use it, the test marked TEST', /var testSubject = 'TEST \\u00B7 ' \+ memoSubject;/.test(WP) && /sendVeraEmail_\(CONFIG\.MORNING_NUDGE_EMAIL, memoSubject, description,/.test(WP) && !/'VERA: Weekend Memo'/.test(WP));
}

console.log('\nOn your radar: 3 weeks, nothing past');
{
  check('the next 21 days, and nothing already past', /getRadarDatesForWeekendMemo_\(21\)\.filter\(function\(r\) \{ return r\.daysAway >= 0; \}\)/.test(WP));
}


console.log('\nPart 3: the trip box');
{
  const iso = v => String(v).slice(0, 10);
  const K = 'k';
  const rows = [['I1', K, 'hotel', 'Airbnb Stay', '2026-12-13'], ['I2', K, 'concert', 'Invented orchestra concert', '2026-12-23'], ['I3', K, 'dining', 'Invented brunch', '2026-12-28']];
  c.A = [{ city: 'Chicago', day: 7, of: 21, end: '2027-01-02' }, { context: 'Working Trip', notes: 'Invented: Christmas with family and the new baby' }, rows, iso];
  const b = vm.runInContext('wkTripBox_(A[0], A[1], A[2], "2026-12-19", "2026-12-20", A[3])', c);
  check('the title: where, days N–N+1 of M', b.title === '✈️ Chicago, days 7–8 of 21', b.title);
  check('the lines: working trip, nothing planned, the next fixed thing with its day', J(b.lines) === J(['Working trip: weekdays are work, so the weekend is your free time', 'Nothing planned yet for either day', 'Next fixed thing: Invented orchestra concert, Wed Dec 23']), J(b.lines));
  check('…and the trip’s own notes, quoted', b.quote === 'Invented: Christmas with family and the new baby');
  const h = vm.runInContext('htmlTripBox_(wkTripBox_(A[0], A[1], A[2], "2026-12-19", "2026-12-20", A[3]))', c);
  check('in the email: the box, its lines and the quote, escaped', /✈️ Chicago, days 7–8 of 21/.test(h) && /<li>Nothing planned yet for either day<\/li>/.test(h) && /From your trip notes: “Invented: Christmas/.test(h));
  check('…in the plain text too', /✈️ Chicago, days 7–8 of 21\n  • Working trip/.test(vm.runInContext('assembleWeekendMemoText_("MEMO", null, null, [], [], { trip: wkTripBox_(A[0], A[1], A[2], "2026-12-19", "2026-12-20", A[3]) })', c)));
  check('no trip: no box', vm.runInContext('htmlTripBox_(null)', c) === '' && vm.runInContext('wkTripBox_(null)', c) === null);
}

console.log('\nPart 3: On your radar, Time off, Last week');
{
  c.R = [{ date: new Date(2026, 11, 20), dateLabel: 'Dec 20', label: 'Birthday', person: 'Thelma', daysAway: 4 }, { date: new Date(2026, 11, 31), dateLabel: 'Dec 31', label: 'Lease notice', person: '', daysAway: 15 }];
  const r = vm.runInContext('htmlRadarBlock_(R)', c);
  check('radar: the weekday small above the date, the date bold', /SUN<\/div><div style="font-size:14px;font-weight:700;[^"]*">Dec 20/.test(r.replace(/text-transform:uppercase;color:[^;]+;">Sun/, 'text-transform:uppercase;">SUN')) || (/>Sun<\/div>/.test(r) && /font-weight:700;color:#2C3E55;">Dec 20/.test(r)), r.slice(0, 400));
  check('…the person first, in bold: “Thelma’s birthday”', /<strong>Thelma<\/strong>’s birthday/.test(r));
  check('…titled for 3 weeks', /On Your Radar · next 3 weeks/.test(r));
  c.O = [{ who: 'Ahmed', text: '3.9 vacation days to use by Dec 31' }, { who: 'Victoria', text: '10 vacation days to use by Dec 31' }, { who: '', text: 'MLK weekend · take Fri Jan 15 off' }];
  const o = vm.runInContext('htmlTimeOffBlock_(O)', c);
  check('time off: an A chip and a V chip, the deadline highlighted', />A<\/span>Ahmed<\/span>3\.9 vacation days/.test(o) && />V<\/span>Victoria/.test(o) && /<span style="background:#fff3d6[^>]*>by Dec 31<\/span>/.test(o), o.slice(0, 500));
  check('…an idea without a person has no chip', /MLK weekend · take Fri Jan 15 off<\/div>/.test(o) && (o.match(/border-radius:999px/g) || []).length === 2);
  check('…nothing to say: no section', vm.runInContext('htmlTimeOffBlock_([])', c) === '');
  check('…in the plain text: who · what', /TIME OFF\nAhmed · 3\.9 vacation days to use by Dec 31\nVictoria · 10/.test(vm.runInContext('assembleWeekendMemoText_("M", null, null, [], [], { timeOff: O })', c)));
  check('the email has the box and the section, in order', /rows\.push\(htmlWeatherBlock_\(weatherData\)\);\n\s+rows\.push\(htmlTripBox_\(extras\.trip\)\);/.test(WP) && /var offBlock = htmlTimeOffBlock_\(extras\.timeOff\);\n\s+if \(offBlock\) \{ rows\.push\(htmlDivider_\(\)\); rows\.push\(offBlock\); \}/.test(WP));
  check('the morning email’s own path: deadlines only', /  if \(opts && opts\.morning\) \{\n    if \(today < y \+ '-12-17'\) return null;/.test(PTS));
  // Dec 30: time off left the weekend memo (it lives on the PTO page and in Days off together).
  { const run = WP.slice(WP.indexOf('function runWeekendPlanner_('), WP.indexOf('function getWeekendWindows_('));
    check('the weekend memo no longer carries time off', run.length > 1000 && run.indexOf('wkTimeOff_(') === -1); }
  check('the morning email keeps only days that run out within 14 days, no ideas', /ptsEmailSection_\(\{ morning: true \}\)/.test(CODE) && /if \(today < y \+ '-12-17'\) return null;/.test(PTS));
  check('last week: one line, the first outing that didn’t happen', c.wkCarryLine_(['recycling and plant watering Saturday morning', 'Slavic American Festival at Epiphany', 'Mosaic market']) === 'Last week’s Slavic American Festival at Epiphany didn’t happen. Worth another look if it still appeals.');
  check('…chores and errands never count', c.wkCarryLine_(['takeout Saturday evening', 'eBay passive income discovery over morning coffee']) === null);
  check('…and it’s what the memo uses', /return wkCarryLine_\(missed\);/.test(WP));
}

console.log('\nPart 3: your own stay isn’t house guests');
{
  const cap = c.classifyWeekend_(['Saturday · Stay at the family duplex in Westmont (all day)'], { upcomingTrips: [] }, { anyAway: false, sat: {}, sun: {} });
  check('“Stay at …” on the calendar is your lodging, not guests', cap.type !== 'house_guests', cap.type);
  check('…“Airbnb” too', c.classifyWeekend_(['Sunday · Airbnb near the family visit (all day)'], { upcomingTrips: [] }, { anyAway: false, sat: {}, sun: {} }).type !== 'house_guests');
  check('real guests still are', c.classifyWeekend_(['Saturday · Guest Stay: Invented Family (all day)'], { upcomingTrips: [] }, { anyAway: false, sat: {}, sun: {} }).type === 'house_guests');
  check('the stay detail skips your lodging too', /if \(WKND_OWN_STAY_\.test\(lower\)\) return;   \/\/ your own lodging, not guests/.test(WP));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
