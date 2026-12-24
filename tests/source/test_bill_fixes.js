// Two Money bugs (Dec 24). (1) Sync transactions marked the old Bills sheet paid, which nothing reads any
// more, so its toast said "3 marked paid" and nothing changed: it now marks Bill Schedule, as the Paid
// tick does. (2) A bill whose due date had passed, or one with no due day, was told to the AI as
// UNPAID, so it raised flags like "fee unpaid, no due date set": those now count as paid. Invented bills.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const WEB = read('WebApp.js'), BS = read('BillSchedule.js'), CL = read('Claude.js'), CH = read('Chat.js'), APP = read('docs/app.js');
function fnSrc(src, name) { const a = src.indexOf('function ' + name + '('); if (a === -1) throw new Error('not found: ' + name); let d = 0, j = src.indexOf('{', src.indexOf(')', a)); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); }
const ctx = code => { const c = { Logger: { log() {} }, JSON, Math, Date, String, Number, Object, Array, isFinite }; vm.createContext(c); vm.runInContext(code, c); return c; };

// bsBillRows_ rows: Bill | Amount | Due Day | Frequency | Category | Account | Paid | Notes | Type | Budget Entry | due dates | paid dates | next | Autopay
const row = (name, amt, day, freq, paid, dates, auto) => [name, amt, day, freq, '', 'Joint Checking', paid, '', 'Expense', name, dates, '', '', auto ? 'Autopay' : ''];

console.log('\nsync marks Bill Schedule, not the old sheet');
{
  const c = ctx(fnSrc(WEB, 'buildTxMatchMap_') + '\n' + fnSrc(WEB, 'bsSyncPaidFromTx_'));
  const rows = [row('Internet', 85, 10, 'Monthly', '', '2026-12-10'), row('Water', 40, 3, 'Monthly', '2026-12', '2026-12-03'), row('Gym', 30, 5, 'Bi-weekly', '', '2026-12-05,2026-12-19'),
    row('Phone', 60, 20, 'Monthly', '', '2026-12-20')];
  const tx = [{ description: 'internet provider autopay', rawDescription: 'Internet Provider', amount: -85, account: 'joint checking' }, { description: 'water utility', amount: -40, account: '' },
    { description: 'gym membership', amount: -30, account: '' }];
  const marked = [];
  const r = c.bsSyncPaidFromTx_(rows, tx, {}, '2026-12', (bill, month, paid) => marked.push([bill, month, paid]));
  check('a matched, unpaid bill is marked paid in Bill Schedule', J(marked) === J([['Internet', '2026-12', true]]), J(marked));
  check('…and the reply names it', r.ok && r.synced === 1 && J(r.bills) === J(['Internet']), J(r));
  check('already paid, every 2 weeks, or no match: left alone', !marked.some(m => /Water|Gym|Phone/.test(m[0])));
  const sync = fnSrc(WEB, 'webSyncBillsFromTransactions_');
  check('the route takes the tracker’s bills first and writes through bsSetPaid_', /var bsRows = typeof bsBillRows_ === 'function' \? bsBillRows_\(currMonth\) : null;/.test(sync) && /\n  if \(bsRows\) \{\n/.test(sync) && /var done = bsSyncPaidFromTx_\(bsRows, txs, al, currMonth, bsSetPaid_\);/.test(sync)
    && sync.indexOf('var done = bsSyncPaidFromTx_') < sync.indexOf('sheet.getRange(idx + 2, 7)'));
  check('the toast names the bills, or says none were found', /'💳 Marked paid from this month’s transactions: '\+\(\(result\.bills\|\|\[\]\)\.join\(', '\)/.test(APP) && /'No new bills found paid in this month’s transactions\.'/.test(APP));
}

console.log('\na bill past its due date counts as paid');
{
  const c = ctx(['bsText_', 'bsDay_', 'bsCadence_', 'bsPaidDates_', 'bsRowDue_', 'bsCountsPaid_'].map(n => fnSrc(BS, n)).join('\n'));
  const m = '2026-12';
  check('due on the 10th, today the 24th, never ticked: counts as paid', c.bsCountsPaid_(row('Internet', 85, 10, 'Monthly', '', '2026-12-10'), m, 24) === true);
  check('due on the 28th, today the 24th: still unpaid', c.bsCountsPaid_(row('Phone', 60, 28, 'Monthly', '', '2026-12-28'), m, 24) === false);
  check('due today: still unpaid', c.bsCountsPaid_(row('Phone', 60, 24, 'Monthly', '', '2026-12-24'), m, 24) === false);
  check('no due day (a card’s monthly fee): nothing to flag', c.bsCountsPaid_(row('Card fee', 27.08, '', 'Monthly', '', ''), m, 24) === true);
  check('not due this month (quarterly): nothing to flag', c.bsCountsPaid_(row('Insurance', 300, 15, 'Quarterly', '', ''), m, 24) === true);
  check('ticked: paid', c.bsCountsPaid_(row('Phone', 60, 28, 'Monthly', '2026-12', '2026-12-28'), m, 24) === true);
  check('every 2 weeks with a date still to come: unpaid', c.bsCountsPaid_(row('Gym', 30, 5, 'Bi-weekly', '', '2026-12-05,2026-12-26'), m, 24) === false);
  check('the old sheet layout (no due dates column): the due day decides', c.bsCountsPaid_(['Rent', 1500, 1, 'Monthly', '', '', '', '', 'Expense'], m, 24) === true && c.bsCountsPaid_(['Rent', 1500, 28, 'Monthly', '', '', '', '', 'Expense'], m, 24) === false);
  check('the AI hears “due date passed: counts as paid” or “no due day”, never UNPAID for those', /settled:   typeof bsCountsPaid_ === 'function' \? bsCountsPaid_\(r, currMonth,/.test(CL)
    && /line \+= b\.paid \? ' \[PAID this month\]' : b\.settled \? \(b\.dueDay === null \? ' \[no due day: nothing to flag\]' : ' \[due date passed: counts as paid\]'\) : ' \[UNPAID\]';/.test(CL));
  check('…and its rules say not to flag them', /Do NOT flag bills marked PAID this month, bills whose due date has passed \(they count as paid\), or bills with no due day\./.test(CL));
  check('Chat says the same', /settled: typeof bsCountsPaid_ === 'function' \? bsCountsPaid_\(r, monCtx, new Date\(\)\.getDate\(\)\) : false/.test(CH) && /b\.settled \? ' \(due date passed or none: counts as paid\)' : ' — UNPAID'/.test(CH));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
