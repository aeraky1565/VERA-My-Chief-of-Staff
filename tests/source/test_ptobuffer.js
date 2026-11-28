// The VERA Buffer Day (PTO.js, Nov 28).
//
// WHAT WENT WRONG. The buffer day went on the next Friday whenever the last PTO was more than
// 30 days back or the next one more than 21 days out, which is nearly always, so it showed up
// every Friday, even on a Friday already taken off or spent traveling.
//
// Now, looking at the workdays of the next 3 weeks:
//  - a bridge: a workday between two days off (PTO, holiday or a trip), joining them;
//  - a 4-day weekend: a Friday with Thursday or Monday off, a Monday with Friday or Tuesday off;
//  - this week's Friday, if the week is heavy (3+ packed days Mon–Thu; 2 in Oct–Dec when more buffer
//    days are left than chances to the year's end) or there's been no day off in 6+ weeks.
// Never a day that's already off, a holiday, a travel day, or itself packed (3+ meetings or 3 hours).
// Deleting it means "not this week"; 3 deleted in a row → only bridges and long weekends for 30 days.
// Invented dates throughout.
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
vm.runInContext([/var PTO_BUFFER_NO_BREAK_DAYS_ = .*;/.exec(PTO)[0], ...['ptoAddIso_', 'ptoBufferFor_', 'ptoBufferChoose_', 'ptoBufferContext_', 'ptoBufferHeavyMin_'].map(n => extractFn(PTO, n)),
  PTS].join('\n'), c);

// The workdays from Mon Nov 30 to Fri Dec 18 2026 (Fridays: Dec 4, 11, 18).
const DAYS = []; for (let d = new Date(Date.UTC(2026, 10, 30)); d <= new Date(Date.UTC(2026, 11, 18)); d.setUTCDate(d.getUTCDate() + 1)) { if (d.getUTCDay() % 6) DAYS.push(d.toISOString().slice(0, 10)); }
const X = o => Object.assign({ off: {}, travel: [], busyDays: 0, packed: {}, sinceOff: 10, heavyMin: 3, backoff: false }, o || {});
console.log('Which day');
{
  check('nothing planned and an ordinary week: no buffer day', c.ptoBufferChoose_(DAYS, X({ busyDays: 1 })) === null);
  const mon = c.ptoBufferChoose_(DAYS, X({ off: { '2026-12-14': 'Vacation' } }));
  check('PTO on Monday Dec 14 → Friday Dec 11 makes a 4-day weekend', mon && mon.date === '2026-12-11' && mon.kind === 'long' && mon.why === 'makes a 4-day weekend with Vacation on Monday', J(mon));
  const thu = c.ptoBufferChoose_(DAYS, X({ off: { '2026-12-17': 'Dentist day' } }));
  check('…or PTO on the Thursday before', thu && thu.date === '2026-12-18' && /Dentist day on Thursday/.test(thu.why), J(thu));
  const monday = c.ptoBufferChoose_(DAYS, X({ off: { '2026-12-04': 'Friday off' } }));
  check('a Monday works too: Friday Dec 4 off → Monday Dec 7', monday && monday.date === '2026-12-07' && /Friday off on Friday/.test(monday.why), J(monday));
  const tue = c.ptoBufferChoose_(DAYS, X({ off: { '2026-12-15': 'Tuesday PTO' } }));
  check('…or a Tuesday off → Monday Dec 14 (Sat–Tue) — and the Friday before, if it’s first, is the same kind', tue && tue.kind === 'long' && tue.date === '2026-12-14' && /on Tuesday/.test(tue.why), J(tue));
  const bridge = c.ptoBufferChoose_(DAYS, X({ off: { '2026-12-08': 'Vacation', '2026-12-10': 'Vacation' }, busyDays: 5 }));
  check('between vacation days: Wednesday Dec 9 joins them, ahead of everything else', bridge && bridge.date === '2026-12-09' && bridge.kind === 'bridge' && /joins Vacation and Vacation/.test(bridge.why), J(bridge));
  const brTrip = c.ptoBufferChoose_(DAYS, X({ off: { '2026-12-11': 'PTO' }, travel: [{ from: '2026-12-15', to: '2026-12-18', label: 'Boston' }] }));
  check('…a trip counts as a day off next to it: Monday Dec 14 bridges Friday’s PTO and Boston', brTrip && brTrip.date === '2026-12-14' && brTrip.kind === 'bridge' && /PTO and Boston/.test(brTrip.why), J(brTrip));
  check('a day already off is never suggested', c.ptoBufferFor_('2026-12-04', X({ off: { '2026-12-04': 'PTO', '2026-12-03': 'PTO' }, busyDays: 5 }), true) === null);
  check('…nor one you’re traveling', c.ptoBufferChoose_(DAYS, X({ off: { '2026-12-14': 'Vacation' }, travel: [{ from: '2026-12-10', to: '2026-12-13', label: 'Boston' }] })) === null);
  check('…nor a packed day: the next one that qualifies is picked instead', (function() { const asked = []; const r = c.ptoBufferChoose_(DAYS, X({ off: { '2026-12-07': 'PTO', '2026-12-14': 'Vacation' } }), d => { asked.push(d); return d === '2026-12-04'; });
    return r && r.date === '2026-12-11' && asked.indexOf('2026-12-01') === -1; })());
  const heavy = c.ptoBufferChoose_(DAYS, X({ busyDays: 3 }));
  check('a heavy week (3 packed days) → this Friday', heavy && heavy.date === '2026-12-04' && heavy.kind === 'heavy' && /3 packed days/.test(heavy.why), J(heavy));
  check('…two packed days isn’t heavy', c.ptoBufferChoose_(DAYS, X({ busyDays: 2 })) === null);
  check('…unless the year-end bar is 2', (c.ptoBufferChoose_(DAYS, X({ busyDays: 2, heavyMin: 2 })) || {}).kind === 'heavy');
  const both = c.ptoBufferChoose_(DAYS, X({ off: { '2026-12-21': 'Holiday trip' }, busyDays: 4 }));
  check('a 4-day weekend comes before a heavy week', both && both.date === '2026-12-18' && both.kind === 'long', J(both));
  check('a heavy week counts only for the nearest Friday', c.ptoBufferFor_('2026-12-11', X({ busyDays: 4 }), false) === null);
  const brk = c.ptoBufferChoose_(DAYS, X({ sinceOff: 45 }));
  check('no day off in 6+ weeks → this Friday', brk && brk.date === '2026-12-04' && brk.kind === 'break' && /no day off in 6 weeks/.test(brk.why), J(brk));
  check('…five weeks isn’t long enough', c.ptoBufferChoose_(DAYS, X({ sinceOff: 40 })) === null);
  check('after 3 deletions: heavy and no-break wait, long weekends still come', c.ptoBufferChoose_(DAYS, X({ busyDays: 5, sinceOff: 60, backoff: true })) === null
    && (c.ptoBufferChoose_(DAYS, X({ off: { '2026-12-14': 'Vacation' }, backoff: true })) || {}).date === '2026-12-11');
}

console.log('\nThe year-end bar');
{
  check('before October: 3', c.ptoBufferHeavyMin_('2026-09-15', 5, X()) === 3);
  check('Oct–Dec, more buffer days left than chances: 2', c.ptoBufferHeavyMin_('2026-11-28', 2, X({ off: { '2026-12-14': 'Vacation' } })) === 2);
  check('…as many chances as days left: 3', c.ptoBufferHeavyMin_('2026-11-28', 1, X({ off: { '2026-12-14': 'Vacation' } })) === 3);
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
  check('days since the last day off (here: Dec 16, from Nov 28 → none before; a trip that ended counts)', c.ptoBufferContext_({ events: [], holidays: [], upcomingTravel: [] }, { vacationBlocks: [{ start: '2026-10-01', end: '2026-10-05' }] }, new Date(2026, 10, 28)).sinceOff >= 1);
}

console.log('\nWiring');
{
  const blk = PTO.slice(PTO.indexOf('// ---- Type 2: Buffer Day Alert'), PTO.indexOf('// ---- Type 3: Milestone Countdowns'));
  check('the old “30 days since / 21 days to” trigger is gone', !/daysSinceLast > 30|daysToNext > 21/.test(blk));
  check('it chooses from the next 3 weeks’ workdays with the PTO plan, holidays, trips and the week’s load', /for \(var sb = 0; sb < 21; sb\+\+\)/.test(blk) && /ptoBufferContext_\(stats, cfg, today\)/.test(blk) && /ptoWeekBusyDays_\(firstFri\)/.test(blk) && /ptoBufferChoose_\(bDays, bCtx, function\(d\) \{ try \{ return ptoDayPacked_\(d\);/.test(blk));
  check('the year-end bar and the back-off are applied', /bCtx\.heavyMin = ptoBufferHeavyMin_\(todayStr, buf\.remaining, bCtx\)/.test(blk) && /bCtx\.backoff = /.test(blk));
  check('the event says why', /'VERA Buffer Day — ' \+ pick\.why/.test(blk));
  check('deleting it means not that week, and 3 in a row hold back for 30 days', /if \(pick && bDeclinedUntil && pick\.date < bDeclinedUntil\) pick = null;/.test(blk) && /if \(bDeclines >= PTO_BUFFER_BACKOFF_AFTER_\) bProps\.setProperty\('PTO_BUFFER_BACKOFF_UNTIL', ptoAddIso_\(todayStr, 30\)\)/.test(blk));
  check('…one you kept, once its day passes, starts the count again', /if \(bEventId && bEventDate && bEventDate < todayStr\) \{[\s\S]*?deleteProperty\('PTO_BUFFER_DECLINES'\)/.test(blk));
  check('a different day replaces the old suggestion; none removes it', /if \(pick && \(!bEventId \|\| bEventDate !== pick\.date\)\)/.test(blk) && /\} else if \(!pick\) \{/.test(blk));
  check('a heavy day is more than 4 meetings or 5 hours; a packed day 3+ meetings or 3 hours', /if \(meetings > 4 \|\| mins > 300\) n\+\+;/.test(extractFn(PTO, 'ptoWeekBusyDays_')) && /return meetings >= 3 \|\| mins >= 180;/.test(extractFn(PTO, 'ptoDayPacked_')));
  check('the state has room for the count and the hold', /'PTO_BUFFER_DECLINES', 'PTO_BUFFER_BACKOFF_UNTIL'/.test(read('Settings.js')));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
