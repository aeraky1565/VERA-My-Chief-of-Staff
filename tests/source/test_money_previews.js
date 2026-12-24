// #316 Money: "What happens when you save" for a bill's schedule (due day, how often, autopay, the
// account it comes out of) and for syncing with transactions; adding a bill and moving one to another
// account say what they did. Amounts come from the tracker, which VERA only reads; no bills go on the
// calendar. Each card comes from the code the save runs. Invented bills, balances and trips.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const BS = read('BillSchedule.js'), BG = read('Budget.js'), WEB = read('WebApp.js'), APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html');
function fnSrc(src, name) { const a = src.indexOf('function ' + name + '('); if (a === -1) throw new Error('not found: ' + name); let d = 0, j = src.indexOf('{', src.indexOf(')', a)); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); }
const ctx = code => { const c = { Logger: { log() {} }, JSON, Math, Date, String, Number, Object, Array, isFinite, isNaN }; vm.createContext(c); vm.runInContext(code, c); return c; };
const consts = BS.slice(BS.indexOf('var BS_CADENCES_'), BS.indexOf('var BS_STOP_'));

console.log('\nediting a bill');
{
  const c = ctx(consts + ['bsText_', 'bsDay_', 'bsCadence_', 'bsIso_', 'bsLastDay_', 'bsDueDates_', 'bsNextDue_', 'bsEditLines_'].map(n => fnSrc(BS, n)).join('\n'));
  const before = { line: 'Internet', cadence: 'monthly', starts: '', dueDay: 10, account: 'Joint Checking', autopay: false };
  const after = Object.assign({}, before, { dueDay: 15 });
  const tl = (b, d) => ({ low: { balance: b, day: d } });
  const trips = [{ label: 'Austin', start: '2027-01-13', end: '2027-01-17' }];
  const l = c.bsEditLines_(before, after, tl(1180, 10), tl(1240, 15), trips, '2026-12-24');
  check('the card: next dates, the nudge, Joint Checking, the trip in amber', J(l) === J(['Next due: Fri Jan 15, then Mon Feb 15', 'VERA’s “due tomorrow” nudge comes Thu Jan 14', 'Joint Checking’s lowest point this month: $1,240 on the 15th (was $1,180 on the 10th)', { t: 'Jan 15 is during “Austin” (Jan 13 – Jan 17): pay it before you go, or turn on autopay', warn: true }]), J(l));
  const auto = c.bsEditLines_(before, Object.assign({}, after, { autopay: true }), tl(1180, 10), tl(1180, 10), trips, '2026-12-24');
  check('on autopay: no nudge, no trip warning, an unchanged balance says nothing', J(auto) === J(['Next due: Fri Jan 15, then Mon Feb 15', 'On autopay: no reminder, and it counts as paid when it’s due']), J(auto));
  const moved = c.bsEditLines_(before, Object.assign({}, before, { account: 'Ahmed Checking' }), tl(1240, 10), tl(1360, 20), [], '2026-12-24');
  check('a new pay-from account says where it comes out now', moved.includes('Comes out of Ahmed Checking from now on (was Joint Checking)') && moved.some(x => /\$1,360 on the 20th \(was \$1,240 on the 10th\)/.test(x)), J(moved));
  check('no due day: it says what’s missing', J(c.bsEditLines_(null, { line: 'Gym', cadence: 'monthly', starts: '', dueDay: null }, null, null, [], '2026-12-24')) === J(['No due day yet: it isn’t in the nudges or Joint Checking']));
  check('quarterly: the next two from its first due month', c.bsEditLines_(null, { cadence: 'quarterly', starts: '2027-02', dueDay: 5, autopay: true }, null, null, [], '2026-12-24')[0] === 'Next due: Fri Feb 5, then Wed May 5');
  const row = ctx(consts + ['bsText_', 'bsDay_', 'bsCadence_', 'bsScheduleRow_'].map(n => fnSrc(BS, n)).join('\n')).bsScheduleRow_;
  check('the save and the card build the same row from the form', J(row({ line: 'Internet', dueDay: '15', account: 'Joint', autopay: false, kind: 'bill', cadence: 'monthly' }).row) === J(['Internet', 15, 'Joint', false, '', 'bill', '', '', '', '']) && row({ line: 'X', dueDay: 40 }).error === 'A due day is 1 to 31.');
  const save = fnSrc(BS, 'webSaveBillSchedule_');
  check('the route: the preview answers before the lock and writes nothing; the save returns the same lines', save.indexOf('if (body.preview) return { ok: true, preview: true, lines: lines };') !== -1 && save.indexOf('if (body.preview)') < save.indexOf('tiLocked_(') && /return \{ ok: true, entry: bsScheduleMap_\(\[row\]\)\[line\.toLowerCase\(\)\], lines: lines \};/.test(save));
  const acct = fnSrc(BS, 'webSaveBillAccount_');
  check('moving a bill to another account: the same lines, before and after', acct.indexOf('if (body.preview) return') !== -1 && /lines = bsEditPreview_\(line, bsWithAccount_\(tiRows_\(bsSheet_\(\), BS_HEADERS_\.length\), line, account\)\.row\);/.test(acct) && acct.indexOf('if (body.preview)') < acct.indexOf('tiLocked_(') && /lines: lines \};/.test(acct));
}

console.log('\nadding a bill to the tracker');
{
  const c = ctx(fnSrc(BG, 'bgAddBillLines_'));
  const model = { people: [{ name: 'Pat' }, { name: 'Sam' }] };
  const l = c.bgAddBillLines_({ ok: true, row: 23, bill: { name: 'Pet insurance', amount: 48, type: 'Variable', forWho: 'Shared' } }, { split: 0.6, shared: { total: 3410 } }, model);
  check('the row it adds, each share, the new shared total, and the due day next', J(l) === J(['Adds “Pet insurance” to Household Split in your tracker, row 23 (Variable)', 'Shared 60 / 40: Pat $28.80, Sam $19.20 a month', 'Shared costs go from $3,410 to $3,458 a month', 'Next: set its due day in Bills & cashflow, so nudges and Joint Checking include it']), J(l));
  check('one person’s bill: just theirs', c.bgAddBillLines_({ ok: true, row: 9, bill: { name: 'Gym', amount: 30, type: 'Fixed', forWho: 'Sam' } }, { split: 0.6, shared: { total: 100 } }, model)[1] === 'For Sam: $30 a month');
  check('it can’t be added: said in amber', J(c.bgAddBillLines_({ ok: false, error: '“Gym” is already a bill for Sam. Change that one instead.' })) === J([{ t: '“Gym” is already a bill for Sam. Change that one instead.', warn: true }]));
  const add = fnSrc(BG, 'webBudgetAddBill_');
  check('the route: a preview writes nothing; the save returns the lines', add.indexOf('if (body && body.preview)') !== -1 && add.indexOf('if (body && body.preview)') < add.indexOf('tiLocked_(') && /return \{ ok: true, row: plan\.row, bill: plan\.bill, lines: addLines \};/.test(add));
}

console.log('\nsyncing with transactions');
{
  const c = ctx(fnSrc(WEB, 'bsSyncLines_'));
  const rows = [['Internet', 85, 10, 'Monthly', '', '', '', '', 'Expense'], ['Water', 40, 3, 'Monthly', '', '', '2026-12', '', 'Expense'], ['Gym', 30, 5, 'Bi-weekly', '', '', '', '', 'Expense'], ['Phone', 120, 20, 'Monthly', '', '', '', '', 'Expense']];
  check('the card: which it marks, with amounts; what it leaves', J(c.bsSyncLines_(rows, ['Internet', 'Phone'], '2026-12')) === J(['Marks 2 bills paid: Internet ($85), Phone ($120)', 'Already paid or on autopay: 1, left alone', 'Bills every 2 weeks are left for you to tick']), J(c.bsSyncLines_(rows, ['Internet', 'Phone'], '2026-12')));
  check('nothing found: it says so', c.bsSyncLines_(rows, [], '2026-12')[0] === 'No unpaid bills found in this month’s transactions');
  const sync = fnSrc(WEB, 'webSyncBillsFromTransactions_');
  check('the preview runs the same match and marks nothing', /var dry = bsSyncPaidFromTx_\(bsRows, txs, al, currMonth, function\(\) \{\}\);/.test(sync) && sync.indexOf('if (p.preview) return { ok: true, preview: true, lines: lines };') < sync.indexOf('bsSyncPaidFromTx_(bsRows, txs, al, currMonth, bsSetPaid_)'));
  check('a preview never falls through to the old sheet', sync.indexOf("if (!bsRows && p.preview) return") !== -1 && sync.indexOf("if (!bsRows && p.preview) return") < sync.indexOf('sheet.getRange(idx + 2, 7)'));
  check('the route passes the request on', /case 'bills_sync_transactions': return jsonOut_\(webSyncBillsFromTransactions_\(e\.parameter\)\);/.test(WEB));
}

console.log('\nthe screens');
{
  const blk = (s, a, b) => s.slice(s.indexOf(a), s.indexOf(b, s.indexOf(a)));
  const BC = s => blk(s, '// ---- BillsCashflowTab (', '// ---- /BillsCashflowTab ----'), BT = s => blk(s, '// ---- BudgetTab (', '// ---- /BudgetTab ----');
  check('editing a bill: the card above Save, from the save’s own request; both dashboards', BC(APP).length > 1000 && BC(APP) === BC(LITE) && /h\(SavePreview,\{apiUrl:props\.apiUrl,apiToken:props\.apiToken,body:bsEditBody\(b,e,kind\)\}\),/.test(BC(APP)) && /post\(bsEditBody\(b,e,kind\),function\(r\)\{setEdit\(null\);var t=r&&r\.lines&&r\.lines\.length\?'Saved\. '\+sfLinesText_\(r\.lines\)/.test(BC(APP)));
  check('adding a bill: the toast says what it did; both dashboards', BT(APP) === BT(LITE) && /flash\(r&&r\.lines&&r\.lines\.length\?'Done: '\+sfLinesText_\(r\.lines\)\.join\('; '\)\+'\.':'Added '\+v\.name/.test(BT(APP)));
  check('sync asks first, with the card', /className:'bills-sync-btn',onClick:function\(\)\{setSyncAsk\(true\);\}/.test(APP) && /React\.createElement\(SavePreview,\{apiUrl:apiUrl,apiToken:apiToken,how:'get',body:\{action:'bills_sync_transactions'\}\}\)/.test(APP) && /className:'bills-sync-go',disabled:busy,onClick:function\(\)\{setSyncAsk\(false\);onSyncTransactions\(\);\}/.test(APP));
  check('moving a bill to another account says what changed', /sfSay_\(\{msg:r&&r\.lines&&r\.lines\.length\?'Done: '\+sfLinesText_\(r\.lines\)\.join\('; '\)\+'\.':'✓ '\+b\.bill\+' now comes out of '\+to\+'\.'\}\)/.test(APP));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
