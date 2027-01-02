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
['wkTripPurposeLines_', 'wkTripQuestions_', 'wkQuestionId_',
 'formatRadarBlock_', 'classifyWeekend_', 'describeWeekendLocation_'].forEach(n => vm.runInContext(extractFn(WP, n), c));   // the old memo builders were removed (review, Jan 2)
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
  check('the reply is cleaned', /wkTripQuestions_\(claudeResult\.tripQuestions\)\.map\(/.test(WP));
  check('they’re added to the trip’s flag, but not on a dry run or test', /if \(!dryRun && wpTrip && \(claudeResult\.tripQuestions \|\| \[\]\)\.length && typeof tdAskTrip_ === 'function'\)/.test(WP)
    && /try \{ tdAskTrip_\(wpTrip\.startDate \+ '\|' \+ wpTrip\.label, wkTripQuestions_\(claudeResult\.tripQuestions\)\.map\(function\(q\) \{ return \{ id: wkQuestionId_\(q\), q: q \}; \}\)\)/.test(WP));
}

console.log('\nThe subject comes from the open-time memo');
{
  check('both sends use it, the test marked TEST', /var testSubject = 'TEST \\u00B7 ' \+ memoSubject;/.test(WP) && /sendVeraEmail_\(CONFIG\.MORNING_NUDGE_EMAIL, memoSubject, description,/.test(WP) && !/'VERA: Weekend Memo'/.test(WP));
}

console.log('\nOn your radar: 3 weeks, nothing past');
{
  check('the next 21 days, and nothing already past', /getRadarDatesForWeekendMemo_\(21\)\.filter\(function\(r\) \{ return r\.daysAway >= 0; \}\)/.test(WP));
}


console.log('\nTime off stays out of the weekend memo');
{
  check('the morning email’s own path: deadlines only', /  if \(opts && opts\.morning\) \{\n    if \(today < y \+ '-12-17'\) return null;/.test(PTS));
  // Dec 30: time off left the weekend memo (it lives on the PTO page and in Days off together).
  { const run = WP.slice(WP.indexOf('function runWeekendPlanner_('), WP.indexOf('function getWeekendWindows_('));
    check('the weekend memo no longer carries time off', run.length > 1000 && run.indexOf('wkTimeOff_(') === -1); }
  check('the morning email keeps only days that run out within 14 days, no ideas', /ptsEmailSection_\(\{ morning: true \}\)/.test(CODE) && /if \(today < y \+ '-12-17'\) return null;/.test(PTS));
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
