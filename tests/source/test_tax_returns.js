// Tax returns (Dec 29): the CPA's numbers against bank lines, and the one transactions reader that
// knows both the old "Transactions - Ahmed" tabs and Transactions - Ahmed's "Ahmed 2026" year tabs.
// Invented numbers.
const fs = require('fs'), vm = require('vm'), path = require('path');
const PTS_DATES_ = (() => { const P = require('fs').readFileSync(require('path').join(process.env.VERA_ROOT || require('path').join(__dirname, '..', '..'), 'PTOStrategy.js'), 'utf8'); const f = n => { const s = P.indexOf('function ' + n + '('); return P.slice(s, P.indexOf('\n', s)); }; return 'var _ptsAddMemo_ = {}, _ptsDowMemo_ = {};\n' + f('ptsAdd_') + '\n' + f('ptsDays_'); })();   // the shared date helpers (PTOStrategy.js)
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const TAX = fs.readFileSync(path.join(ROOT, 'Tax.js'), 'utf8'), FIN = fs.readFileSync(path.join(ROOT, 'Finance.js'), 'utf8');
const WA = fs.readFileSync(path.join(ROOT, 'WebApp.js'), 'utf8'), BS = fs.readFileSync(path.join(ROOT, 'BillSchedule.js'), 'utf8');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
function fnSrc(src, name) { const a = src.indexOf('function ' + name + '('); if (a === -1) return 'function ' + name + '(){ throw new Error("missing ' + name + '"); }'; let d = 0, j = src.indexOf('{', src.indexOf(')', a)); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); }
const vars = n => (TAX.match(new RegExp('var ' + n + ' = [^;]*;')) || ['var ' + n + ' = null;'])[0];
const c = { String, Number, Math, isFinite, Date, Object }; vm.createContext(c);
vm.runInContext(PTS_DATES_, c);
vm.runInContext([vars('TR_CLOSE_'), vars('TR_WINDOW_DAYS_'), ...['trKey_', 'trCandidates_', 'trStatus_', 'trTotals_', 'trDrafts_', 'trSavedText_'].map(n => fnSrc(TAX, n)), fnSrc(FIN, 'txTabPlan_')].join('\n'), c);
const run = (expr, vals) => { Object.assign(c, vals || {}); return vm.runInContext(expr, c); };

console.log('\nsuggesting bank lines');
const TX = [
  { date: '2026-05-26', desc: 'Online Transfer / Payment: Debit', account: 'Joint Checking', amount: -203 },
  { date: '2026-06-02', desc: 'Online Transfer / Payment: Credit', account: 'Joint Checking', amount: 171 },
  { date: '2026-03-01', desc: 'Online Transfer / Payment: Credit', account: 'Joint Checking', amount: 171 },
  { date: '2026-07-10', desc: 'Treas 310 Tax Ref', account: 'Joint Checking', amount: 380 },
  { date: '2026-08-01', desc: 'Something', account: 'Joint Checking', amount: 250 },
  { date: '2028-01-01', desc: 'Much later', account: 'Joint Checking', amount: 171 }];
const VA = { taxYear: '2025', kind: 'refund', amount: 171, filedOn: '2026-04-24', notIt: [] };
let k = run('trCandidates_(r, tx, {})', { r: VA, tx: TX });
check('a refund matches money in with the same amount, after filing', k.length === 1 && k[0].date === '2026-06-02' && k[0].exact === true, JSON.stringify(k));
check('…not a line from before the filing date', !k.some(x => x.date === '2026-03-01'));
check('…not one more than 400 days later', !k.some(x => x.date === '2028-01-01'));
const MD = { taxYear: '2025', kind: 'due', amount: 203, filedOn: '2026-04-24', notIt: [] };
k = run('trCandidates_(r, tx, {})', { r: MD });
check('an amount due matches money out', k.length === 1 && k[0].amount === -203, JSON.stringify(k));
check('a refund never matches money out of the same size', run('trCandidates_({taxYear:"2025",kind:"refund",amount:203,filedOn:"2026-04-24"}, tx, {})').length === 0);
const FED = { taxYear: '2025', kind: 'refund', amount: 393, filedOn: '2026-04-24', notIt: [] };
k = run('trCandidates_(r, tx, {})', { r: FED });
check('a close amount (within 5%) is offered, marked not exact', k.length === 1 && k[0].amount === 380 && k[0].exact === false, JSON.stringify(k));
check('…but not one 36% off', !k.some(x => x.amount === 250));
const key = run('trKey_("2026-06-02","Online Transfer / Payment: Credit",171)');
check('the key is date|description|amount', key === '2026-06-02|Online Transfer / Payment: Credit|171.00', key);
check('"Not it" lines are never suggested again', run('trCandidates_(r, tx, {})', { r: Object.assign({}, VA, { notIt: [key] }) }).length === 0);
check('a line confirmed for another return is not offered', run('trCandidates_(r, tx, t)', { r: VA, t: { [key]: true } }).length === 0);
check('no filing date: from Jan 1 after the tax year', run('trCandidates_({taxYear:"2025",kind:"refund",amount:171}, tx, {})').map(x => x.date).join() === '2026-03-01,2026-06-02');
const MANY = [190, 191, 193, 200, 200, 200].map((a, i) => ({ date: '2026-06-0' + (i + 1), desc: 'x' + i, account: 'J', amount: a }));
k = run('trCandidates_({taxYear:"2025",kind:"refund",amount:200,filedOn:"2026-04-24"}, m, {})', { m: MANY });
check('exact ones first, then by date, at most 3', k.length === 3 && k.every(x => x.exact) && k[0].date === '2026-06-04', JSON.stringify(k.map(x => x.date + ':' + x.amount)));

console.log('\nstates and tiles');
check('nothing confirmed, nothing found: waiting', run('trStatus_({amount:393}, [])') === 'waiting');
check('a suggestion: possible', run('trStatus_({amount:171}, [{}])') === 'possible');
check('confirmed at the CPA\'s amount: matched', run('trStatus_({amount:171, matchedKey:"k", matchedAmount:171}, [])') === 'matched');
check('confirmed at another amount: different', run('trStatus_({amount:393, matchedKey:"k", matchedAmount:380}, [])') === 'different');
check('a due confirmed as money out still matches', run('trStatus_({amount:203, matchedKey:"k", matchedAmount:-203}, [])') === 'matched');
const T = run('trTotals_([{kind:"refund",amount:393,status:"waiting"},{kind:"refund",amount:171,status:"matched"},{kind:"due",amount:203,status:"different"}])');
check('tiles: coming back, owed, settled of total', T.back === 564 && T.owed === 203 && T.settled === 2 && T.total === 3, JSON.stringify(T));
const D = run('trDrafts_(2026)');
check('a new year starts with Federal and Virginia, both Joint refunds', D.length === 2 && D[0].ret === 'Federal' && D[1].ret === 'Virginia' && D.every(x => x.whose === 'Joint' && x.kind === 'refund' && x.draft && x.taxYear === '2026'));
check('the save message says what was saved', run('trSavedText_({ret:"Federal",kind:"refund",amount:393,taxYear:"2025"})') === 'Saved: Federal refund $393 for 2025' && run('trSavedText_({ret:"Maryland",kind:"due",amount:203.5,taxYear:"2025"})') === 'Saved: Maryland amount due $203.5 for 2025');

console.log('\nthe server keeps it in its own tab');
check('Tax Returns tab in the VERA sheet, created on first use', /var TR_TAB_ = 'Tax Returns';/.test(TAX) && /function trSheet_\(\) \{ return tiSchema_\(ensureSheet\(getSpreadsheet\(\), TR_TAB_, TR_HEADERS_\), TR_HEADERS_\); \}/.test(TAX));
check('the four routes are wired', ['get_tax_returns', 'save_tax_return', 'delete_tax_return', 'tax_return_match'].every(a => new RegExp("case '" + a + "':").test(WA)));
check('a read with no rows offers the drafts and never writes', /drafts: rets\.length \? \[\] : trDrafts_\(year\)/.test(TAX) && !/appendRow/.test(fnSrc(TAX, 'webGetTaxReturns_')));
check('no transactions sheet: the page still reads, saying it isn\'t linked', /bank: bank \? 'linked' : 'not linked'/.test(TAX) && /if \(!id\) return null;/.test(fnSrc(TAX, 'trBankLines_')));

console.log('\none reader for both transaction layouts');
const P = names => run('txTabPlan_(n)', { n: names }).map(x => x.name + '>' + x.person).join('|');
check('the new sheet: year tabs, whose from the name; Fixes ignored', P(['Ahmed 2026', 'Ahmed 2025', 'Fixes']) === 'Ahmed 2026>Ahmed|Ahmed 2025>Ahmed', P(['Ahmed 2026', 'Ahmed 2025', 'Fixes']));
check('Victoria\'s year tabs later read the same way', P(['Victoria 2027']) === 'Victoria 2027>Victoria');
check('the old sheet: per-person tabs; Pivot and export tabs ignored', P(['Transactions', 'Transactions - Ahmed', 'Transactions - Victoria', 'Pivot', '2026-01-01 thru 2026-03-16 transactions']) === 'Transactions - Ahmed>Ahmed|Transactions - Victoria>Victoria');
check('the oldest layout: one Transactions tab', P(['Transactions', 'Pivot']) === 'Transactions>');
check('column G "Category (fixed)" is used where a tab has it', /\/\^category \\\(fixed\\\)\$\/i\.test/.test(fnSrc(FIN, 'txReadRows_')) && /fixed && r\[6\] !== '' \? r\[6\] : r\[3\]/.test(fnSrc(FIN, 'txReadRows_')));
check('spending summaries, bills-paid matching, recent list, cash flow and the bill schedule all use it',
  /var data = txReadRows_\(ss\);/.test(fnSrc(FIN, 'getTransactionSummaries_')) && /txReadRows_\(ss\)/.test(fnSrc(WA, 'getTransactionMatchMap_')) && /txReadRows_\(ss\)/.test(fnSrc(WA, 'webGetRecentTransactions_')) && /txReadRows_\(txSS\)/.test(WA) && /txReadRows_\(ss\)\.forEach/.test(fnSrc(BS, 'bsReadTransactions_')));
check('no reader still asks for the old tab names by hand', !/getSheetByName\('Transactions - Ahmed'\)/.test(WA + FIN + BS));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
