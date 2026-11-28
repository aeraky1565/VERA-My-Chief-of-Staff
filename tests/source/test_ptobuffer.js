// The VERA Buffer Day (PTO.js, Nov 28).
//
// WHAT WENT WRONG. The buffer day went on the next Friday whenever the last PTO was more than
// 30 days back or the next one more than 21 days out, which is nearly always, so it showed up
// every Friday, even on a Friday already taken off or spent traveling.
//
// Now: a Friday is suggested only when it makes a 4-day weekend with PTO or a holiday on the
// Thursday before or the Monday after (looking at the next 3 Fridays), or when this week is
// heavy (3+ packed days Mon–Thu). Never on a day that's already off, a holiday, or a travel day.
// Deleting it still means "not this week". Invented dates throughout.
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const PTO = read('PTO.js'), PTS = read('PTOStrategy.js');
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
const c = { JSON, Object, String, Number, Math, Array, Date, parseInt };
vm.createContext(c);
vm.runInContext([...['ptoAddIso_', 'ptoBufferFor_', 'ptoBufferChoose_', 'ptoBufferContext_'].map(n => extractFn(PTO, n)),
  PTS].join('\n'), c);

// Fridays: Dec 4, Dec 11, Dec 18 2026.
const FRI = ['2026-12-04', '2026-12-11', '2026-12-18'];
console.log('Which Friday');
{
  check('nothing planned and an ordinary week: no buffer day', c.ptoBufferChoose_(FRI, { off: {}, travel: [], busyDays: 1 }) === null);
  const mon = c.ptoBufferChoose_(FRI, { off: { '2026-12-14': 'Vacation' }, travel: [], busyDays: 0 });
  check('PTO on Monday Dec 14 → Friday Dec 11 makes a 4-day weekend', mon && mon.date === '2026-12-11' && mon.kind === 'long' && mon.why === 'makes a 4-day weekend with Vacation on Monday', J(mon));
  const thu = c.ptoBufferChoose_(FRI, { off: { '2026-12-17': 'Dentist day' }, travel: [], busyDays: 0 });
  check('…or PTO on the Thursday before', thu && thu.date === '2026-12-18' && /Dentist day on Thursday/.test(thu.why), J(thu));
  check('a Friday already off is never suggested', c.ptoBufferChoose_(FRI, { off: { '2026-12-04': 'PTO', '2026-12-03': 'PTO' }, travel: [], busyDays: 5 }) === null);
  check('…nor one you’re traveling', c.ptoBufferChoose_(FRI, { off: { '2026-12-14': 'Vacation' }, travel: [{ from: '2026-12-10', to: '2026-12-13', label: 'Boston' }], busyDays: 0 }) === null);
  const heavy = c.ptoBufferChoose_(FRI, { off: {}, travel: [], busyDays: 3 });
  check('a heavy week (3 packed days) → this Friday', heavy && heavy.date === '2026-12-04' && heavy.kind === 'heavy' && /3 packed days/.test(heavy.why), J(heavy));
  check('…two packed days isn’t heavy', c.ptoBufferChoose_(FRI, { off: {}, travel: [], busyDays: 2 }) === null);
  const both = c.ptoBufferChoose_(FRI, { off: { '2026-12-21': 'Holiday trip' }, travel: [], busyDays: 4 });
  check('a 4-day weekend comes before a heavy week', both && both.date === '2026-12-18' && both.kind === 'long', J(both));
  check('a heavy week counts only for the nearest Friday', c.ptoBufferFor_('2026-12-11', { off: {}, travel: [], busyDays: 4 }, false) === null);
}

console.log('\nDays off and trips');
{
  const cx = c.ptoBufferContext_({ events: [{ label: 'Vacation', startDate: '2026-12-14', endDate: '2026-12-16' }], holidays: [{ date: '2026-12-28', label: 'Company closure' }],
    upcomingTravel: [{ label: 'Boston', arrivalDate: '2027-01-08', departureDate: '2027-01-10' }] }, { vacationBlocks: [{ start: '2027-02-05', end: '2027-02-07', label: 'Ski' }] }, new Date(2026, 10, 28));
  check('every PTO day counts, from start to end', cx.off['2026-12-14'] === 'Vacation' && cx.off['2026-12-15'] === 'Vacation' && cx.off['2026-12-16'] === 'Vacation' && !cx.off['2026-12-17']);
  check('holidays count, and the yearly Verizon ones too', cx.off['2026-12-28'] === 'Company closure' && !!cx.off['2026-12-25'] && !!cx.off['2027-01-01'], J(Object.keys(cx.off)));
  check('trips from the calendars and the PTO config', J(cx.travel.map(t => t.from + '..' + t.to)) === J(['2027-01-08..2027-01-10', '2027-02-05..2027-02-07']));
  const xmas = c.ptoBufferChoose_(['2026-12-18', '2026-12-24'], c.ptoBufferContext_({ events: [], holidays: [{ date: '2026-12-25', label: 'Christmas Day' }] }, {}, new Date(2026, 11, 14)));
  check('the Friday that is Christmas is not suggested', xmas === null || xmas.date !== '2026-12-25');
}

console.log('\nWiring');
{
  const blk = PTO.slice(PTO.indexOf('// ---- Type 2: Buffer Day Alert'), PTO.indexOf('// ---- Type 3: Milestone Countdowns'));
  check('the old “30 days since / 21 days to” trigger is gone', !/daysSinceLast > 30|daysToNext > 21/.test(blk));
  check('it chooses with the PTO plan, holidays, trips and the week’s load', /ptoBufferContext_\(stats, cfg, today\)/.test(blk) && /ptoWeekBusyDays_\(fridays\[0\]\)/.test(blk) && /ptoBufferChoose_\(fridays, bCtx\)/.test(blk));
  check('the event says why', /'VERA Buffer Day — ' \+ pick\.why/.test(blk));
  check('deleting it still means not that week', /if \(pick && bDeclinedUntil && pick\.date < bDeclinedUntil\) pick = null;/.test(blk));
  check('a different Friday replaces the old suggestion; none removes it', /if \(pick && \(!bEventId \|\| bEventDate !== pick\.date\)\)/.test(blk) && /\} else if \(!pick\) \{/.test(blk));
  check('a heavy day is more than 4 meetings or 5 hours', /if \(meetings > 4 \|\| mins > 300\) n\+\+;/.test(extractFn(PTO, 'ptoWeekBusyDays_')));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
