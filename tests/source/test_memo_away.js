// Weekend memo (WeekendPlanner.js), Dec 24: away on Wednesday and still away on that same trip all
// weekend → no memo, one log line. Home by Friday, back on Saturday or Sunday, or a trip that starts
// later → the memo goes. Only Ahmed's trips count (not other family's, not Victoria's alone).
// A test send always makes a memo. Invented trips and dates.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const WP = read('WeekendPlanner.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const fn = name => { const a = WP.indexOf('function ' + name + '('); if (a === -1) return ''; let d = 0, j = WP.indexOf('{', WP.indexOf(')', a)); for (; j < WP.length; j++) { if (WP[j] === '{') d++; else if (WP[j] === '}' && --d === 0) break; } return WP.slice(a, j + 1); };

console.log('\nwho is away all weekend');
const c = { String, RegExp, Object, Array }; vm.createContext(c);
vm.runInContext(fn('wpAwayAllWeekend_'), c);
const W = (trips, on) => { const r = c.wpAwayAllWeekend_(trips, '2026-12-23', '2026-12-26', '2026-12-27', on); return r ? r.label : null; };
const T = (label, s, e, extra) => Object.assign({ label, startDate: s, endDate: e }, extra || {});
check('away Wednesday through Sunday on one trip: skip', W([T('Lisbon', '2026-12-20', '2026-12-31')]) === 'Lisbon');
check('…back on the Sunday itself still counts as away all weekend', W([T('Lisbon', '2026-12-20', '2026-12-27')]) === 'Lisbon');
check('away Wednesday, home by Friday: memo', W([T('Lisbon', '2026-12-20', '2026-12-25')]) === null);
check('away Wednesday, back Saturday: memo (part of the weekend at home)', W([T('Lisbon', '2026-12-20', '2026-12-26')]) === null);
check('home Wednesday, leaving for the weekend: memo', W([T('Beach', '2026-12-25', '2026-12-28')]) === null);
check('other family\'s trip doesn\'t count', W([T('Cousins visit', '2026-12-20', '2026-12-31', { isExtendedFamily: true })]) === null);
check('a trip Ahmed isn\'t on doesn\'t count', W([T('Girls trip', '2026-12-20', '2026-12-31')], () => false) === null);
check('…but his own trip alongside it does', W([T('Girls trip', '2026-12-20', '2026-12-31', { v: 1 }), T('Work: Dallas', '2026-12-22', '2026-12-28')], t => !t.v) === 'Work: Dallas');
check('no trips, or bad rows: memo', W([]) === null && W(null) === null && W([{ label: 'x' }]) === null);

console.log('\nwhose trip');
{
  const d = { String, RegExp, teTravellersForKey_: k => d.__who[k] || [] }; vm.createContext(d);
  vm.runInContext(fn('wpAhmedOnTrip_'), d);
  d.__who = { '2026-12-20|Lisbon': ['Ahmed ElEraky-Test', 'Victoria V'], '2026-12-21|Spa': ['Victoria V'] };
  check('Ahmed on the trip', d.wpAhmedOnTrip_({ startDate: '2026-12-20', label: 'Lisbon' }) === true);
  check('Victoria alone: not his', d.wpAhmedOnTrip_({ startDate: '2026-12-21', label: 'Spa' }) === false);
  check('no travellers set: counts as both', d.wpAhmedOnTrip_({ startDate: '2026-12-22', label: 'Beach' }) === true);
}

console.log('\nwired into the Wednesday run');
{
  const run = fn('runWeekendPlanner_');
  const at = run.indexOf('wpAwayAllWeekend_(');
  check('checked right after the trips are read, before the memo is written', at > run.indexOf('var travelCtx   = getTravelContextForPlanner_();') && at < run.indexOf('readPlannerHistory_()') && at < run.indexOf('getWeekendLocationPlan_('));
  check('…with Ahmed\'s trips only', /wpAwayAllWeekend_\(\(travelCtx && travelCtx\.allTrips\) \|\| \[\],[\s\S]{0,400}wpAhmedOnTrip_\)/.test(run));
  check('a skip is one log line, then nothing is sent', /veraLog_\('runWeekendPlanner', 'Planning', 'Skipped', why, Date\.now\(\) - _wpStart\);\s*return;/.test(run)
    && /var why = 'Away through the weekend \(' \+ \(stillAway\.label \|\| 'trip'\) \+ ', back ' \+ stillAway\.endDate \+ '\), so no weekend memo this week';/.test(run));
  check('a test send still makes a memo', /if \(!isTest\) \{\s*var wpTz0/.test(run));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
