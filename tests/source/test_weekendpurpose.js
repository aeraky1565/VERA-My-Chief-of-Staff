// #279 part 2: the weekend memo plans around the trip's own purpose (#280), asks what it needed
// to know on the trip's flag, says the weekend's shape in its subject, and looks 3 weeks ahead.
// Invented data throughout.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const WP = read('WeekendPlanner.js');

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
['wkTripPurposeLines_', 'wkTripQuestions_', 'wkQuestionId_', 'wkSubject_'].forEach(n => vm.runInContext(extractFn(WP, n), c));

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
    && /try \{ tdAskTrip_\(wpTrip\.startDate \+ '\|' \+ wpTrip\.label, claudeResult\.tripQuestions\.map\(function\(q\) \{ return \{ id: wkQuestionId_\(q\), q: q \}; \}\)\)/.test(WP));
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

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
