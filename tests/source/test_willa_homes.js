// WILLA homes (WillaHomes.js, #272): VERA reads WILLA's Rentals and Our Homes tabs (never writes them),
// finds each block by its column labels wherever it sits, works out a rental's year (rent assumed paid,
// mortgage + escrow + management by the month, expenses and renovations from the rows), equity, upkeep
// spending since moving in, the alerts (renovation past 90%, a rate reset, a tenant lease's notice date,
// Schedule E in January), and the wiring: route, owner-only, nightly step, flag prefix, act-now source,
// Net worth lines, and the dashboard tabs. Every name and figure is invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const WH = read('WillaHomes.js'), NW = read('NetWorth.js'), WEB = read('WebApp.js'), NR = read('NightlyRunner.js'), FT = read('FlagsTasks.js'),
  NOT = read('Notify.js'), FEAT = read('Features.js'), APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const iso = v => v instanceof Date ? v.toISOString().slice(0, 10) : String(v == null ? '' : v).trim();
let WHO = { owner: true }, TODAY = '2026-11-20';
const S = {
  Logger: { log() {} }, Session: { getScriptTimeZone: () => 'UTC' }, Utilities: { formatDate: () => TODAY, getUuid: () => 'u1' },
  dateCellToIso_: iso, recordApiHealth_() {},
  hmUtc_: s => { const p = s.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); },
  hmDay_: s => { const p = s.split('-'); return MON[+p[1] - 1] + ' ' + (+p[2]) + ', ' + p[0]; },
  actNowWas_: (posted, k) => (posted || []).indexOf(k) !== -1,
  getConfigValues: () => ({}),
  peopleOwnerOnly_: () => WHO.owner ? null : { ok: false, error: 'Only the owner can do that' },
};
vm.createContext(S); vm.runInContext(NW, S); vm.runInContext(WH, S);
const run = (expr, vars) => { Object.assign(S, vars || {}); return vm.runInContext(expr, S); };

// ---- an invented WILLA Rentals tab: a title row, blocks stacked with blank rows between ----
const RENT = [
  ['Rentals · 2026', '', '', '', '', '', '', ''],
  ['Property', 'Name', 'Bought', 'Price', 'Value now', 'Monthly rent', 'Management %', 'Rented since'],
  ['H-oak', 'Oak Street', '2023-03-01', 285000, 322000, 1900, '8%', '2025-09'],
  ['H-pine', 'Pine Court', '2026-07-01', 210000, '', 1650, 0, '2026-08'],
  ['', '', '', '', '', '', '', ''],
  ['Expenses', '', '', '', '', ''],
  ['Date', 'Property', 'Type', 'Amount', 'Notes', 'Receipt link'],
  ['2026-02-14', 'H-oak', 'Repair', -340, 'Water heater valve', ''],
  ['2026-04-10', 'H-oak', 'Renovation', 4200, 'Kitchen: cabinets', 'https://drive.example/r1'],
  ['2025-12-30', 'H-oak', 'Repair', -999, 'Last year', ''],
  ['2026-09-30', 'H-pine', 'HOA', -1260, 'Condo HOA', ''],
  ['', '', '', '', '', ''],
  ['Project', 'Property', 'Budget', 'Spent', 'Status', 'Started', 'Done'],
  ['Kitchen refresh', 'H-oak', 10300, 9400, 'Finishing', '2026-04-01', ''],
  ['Roof', 'H-oak', 14000, 13800, 'Done', '2021-05-01', '2021-06-01'],
  ['Paint', 'H-oak', 1000, 600, 'Going', '2026-10-01', ''],
  ['', '', '', '', '', '', ''],
  ['Property', 'Lender', 'Balance', 'Rate', 'Payment', 'Escrow', 'Fixed until', 'As of'],
  ['H-oak', 'First Example Bank', 214300, '6.1%', 1120, 380, '2027-01-15', '2026-11-01'],
];
const OURS = [
  ['Home', 'Lender', 'Balance', 'Rate', 'Payment', 'Escrow', 'Fixed until', 'As of', 'Value now'],
  ['H-maple', 'Coastal Example CU', 500000, 5.9, 3040, 720, '30-yr fixed', '2026-11-01', 640000],
  ['H-beach', 'Coastal Example CU', 288000, 6.4, 1810, 560, '2027-02-01', '2026-11-01', ''],
  ['H-lake', 'Coastal Example CU', 90000, 5.1, 700, 100, '2027-06-01', '2026-11-01', ''],
  [],
  ['Upkeep ledger'],
  ['Date', 'Home', 'What', 'Category', 'Amount', 'Who did it', 'Receipt link'],
  ['2026-06-14', 'H-maple', 'HVAC tune-up', 'Maintenance', -189, 'Cool Air Example', ''],
  ['2026-07-19', 'H-maple', 'Mulch & shrubs', 'Yard', -410, 'me', ''],
  ['2026-01-02', 'H-maple', 'Before moving in', 'Repair', -50, '', ''],
  ['2026-08-08', 'H-maple', 'Shower valve', 'Repair', 'oops', '', ''],
];

console.log('\nblocks, by label');
let B = run('whParse_(R, O)', { R: RENT, O: OURS });
check('every block found wherever it sits, its rows up to the blank row', ['properties', 'expenses', 'renos', 'loans', 'homeLoans', 'upkeep'].every(k => B[k].status === 'ok')
  && B.properties.rows.length === 2 && B.expenses.rows.length === 4 && B.renos.rows.length === 3 && B.loans.rows.length === 1 && B.upkeep.rows.length === 4, J(Object.keys(B).map(k => [k, B[k].status, (B[k].rows || []).length])));
check('columns read by header, not position (Renovations has Project first)', B.renos.rows[0].project === 'Kitchen refresh' && B.renos.rows[0].property === 'H-oak');
let B2 = run('whParse_(R, null)', { R: [['Property', 'Name', 'Monthly rent'], ['H-x', 'X', 1000]] });
check('a missing block is unavailable, the others still read; no tab → says so', B2.properties.status === 'ok' && B2.expenses.status === 'unavailable' && /Date, Property, Type, Amount/.test(B2.expenses.reason) && /no "Our Homes" tab yet/.test(B2.upkeep.reason));

console.log('\na rental’s year');
let RN = run('whRentals_(B, T)', { B, T: TODAY });
const oak = RN.properties[0], pine = RN.properties[1];
check('rent assumed paid: Jan–Nov × $1,900', oak.year.months === 11 && oak.year.rent === 20900, J(oak.year));
check('mortgage + escrow by the month, management 8% of rent', oak.year.mortgage === 11 * 1500 && oak.year.mgmt === 11 * 152);
check('expenses this year by type, sign ignored, last year left out; renovations apart', oak.year.expenses === 340 && oak.year.renovations === 4200 && oak.year.byType.Repair === 340 && oak.year.byType.Renovation === 4200);
check('cash flow before and after renovations', oak.year.cashFlow === 20900 - 16500 - 1672 - 340 && oak.year.afterRenovations === oak.year.cashFlow - 4200);
check('by month: rent less management less mortgage, expenses in their month, December empty', oak.year.byMonth[0] === 1900 - 152 - 1500 && oak.year.byMonth[1] === 248 - 340 && oak.year.byMonth[3] === 248 - 4200 && oak.year.byMonth[11] === 0, J(oak.year.byMonth));
check('rented since August, bought July: rent from Aug, nothing owed before (no mortgage row)', pine.year.months === 4 && pine.year.rent === 6600 && pine.year.mortgage === 0 && pine.year.byMonth[6] === 0 && pine.year.byMonth[7] === 1650);
check('equity = value − balance; no value → unknown, not the loan', oak.equity === 322000 - 214300 && pine.equity === null);
check('renovations: used share, 90%+ still going warns; done never warns; 60% doesn’t', oak.renovations[0].warn === true && Math.round(oak.renovations[0].used * 100) === 91 && oak.renovations[1].going === false && oak.renovations[1].warn === false && oak.renovations[2].warn === false);
check('mortgage read: rate without %, dates', oak.mortgage.rate === 6.1 && oak.mortgage.fixedUntil === '2027-01-15' && oak.mortgage.asOf === '2026-11-01');
check('recent expenses newest first, any year', oak.recent[0].date === '2026-04-10' && oak.recent[oak.recent.length - 1].date === '2025-12-30');
check('totals across rentals', RN.totals.rent === 27500 && RN.totals.count === 2 && RN.totals.equity === 107700);
check('management typed 0.08 or 8 is the same', run("whPct_(0.08)") === 0.08 && run("whPct_('8%')") === 0.08 && run('whPct_(8)') === 0.08 && run("whPct_('')") === 0);

console.log('\nour homes');
let OU = run('whOurs_(B, {"H-maple": "2026-06-01"})', { B });
const mp = OU.upkeep['H-maple'];
check('upkeep since moving in only; a non-number left out', mp.total === 599 && mp.items.length === 2 && J(mp.byCategory) === J({ Maintenance: 189, Yard: 410 }));
check('biggest and newest first', mp.biggest.what === 'Mulch & shrubs' && mp.items[0].date === '2026-07-19');
check('home equity only where Value now is filled', OU.mortgages[0].equity === 140000 && OU.mortgages[1].equity === null && OU.mortgages[0].fixedUntil === '30-yr fixed');

console.log('\nalerts');
let W = run('whFlagsWanted_(RN, OU, T, {"H-beach": "Beach house"})', { RN, OU, T: TODAY });
check('renovation past 90% still going → a flag; the done one doesn’t', J(Object.keys(W).filter(k => /reno/.test(k))) === J(['WILLAHOME|reno|H-oak|Kitchen refresh']) && /91% of its budget \(\$9,400 of \$10,300\), still finishing/.test(W['WILLAHOME|reno|H-oak|Kitchen refresh'].text));
check('rate resets within 90 days (not one in June) → flags (rental and own home, by its name); High within 30; text dates ignored', J(Object.keys(W).filter(k => /rate/.test(k)).sort()) === J(['WILLAHOME|rate|H-beach|2027-02-01', 'WILLAHOME|rate|H-oak|2027-01-15'])
  && W['WILLAHOME|rate|H-oak|2027-01-15'].urgency === 'Medium' && /Beach house/.test(W['WILLAHOME|rate|H-beach|2027-02-01'].text));
check('within 30 days → High', run("whFlagsWanted_(RN, OU, '2026-12-20', {})", {})['WILLAHOME|rate|H-oak|2027-01-15'].urgency === 'High');
const HOMES = [{ id: 'H-oak', name: 'Oak Street', kind: 'rental' }, { id: 'H-main', name: 'Ours', kind: 'main' }];
const CON = [{ id: 'C1', name: 'Oak Street tenant lease', category: 'Housing', counterparty: 'Example Property Mgmt', end: '2027-08-31', notice: '60 days', status: 'Active', home: 'H-oak' },
  { id: 'C2', name: 'Our lease', category: 'Housing', end: '2027-07-25', notice: '30 days', status: 'Active', home: 'H-main' }];
let LP = run("whLeasePicks_(H, C, '2027-06-25', [], 'https://w.example')", { H: HOMES, C: CON });
check('tenant lease: notice date within 14 days → an act-now pick, only for rentals', LP.length === 1 && LP[0].key === 'willa|lease|H-oak|2027-08-31' && /Jul 2, 2027/.test(LP[0].reason) && /Example Property Mgmt needs to know/.test(LP[0].reason) && /in 7 days/.test(LP[0].kind));
check('too early, past, or already posted → none', run("whLeasePicks_(H, C, '2027-06-01', [])").length === 0 && run("whLeasePicks_(H, C, '2027-07-03', [])").length === 0 && run("whLeasePicks_(H, C, '2027-06-25', ['willa|lease|H-oak|2027-08-31'])").length === 0);
check('notice words: days, months, nothing', run("whNoticeDays_('90 days’ notice')") === 90 && run("whNoticeDays_('2 months')") === 60 && run("whNoticeDays_('')") === 0);
let SE = run("whScheduleE_(RN, D, '2027-01-05')", { D: [{ taxYear: 2026, formType: 'Schedule E', account: 'Pine Court' }] });
check('January: a Schedule E per rental for last year, not one already listed', J(SE) === J([{ taxYear: 2026, formType: 'Schedule E', issuer: 'WILLA (Rentals tab)', account: 'Oak Street', category: 'Rental' }]));
check('any other month: none', run("whScheduleE_(RN, [], '2027-02-01')").length === 0);

console.log('\nread-only, wiring');
const body = WH.replace(/\/\/.*$/gm, '');
check('never writes WILLA: no setValue/appendRow/insert/clear on what it opened', !/openById\([^)]*\)[\s\S]{0,200}(setValue|appendRow|insertRow|clear)/.test(body) && (body.match(/appendRow/g) || []).length === 1 && /getSpreadsheet\(\)\.getSheetByName\(TABS\.TAX_DOCUMENTS\)/.test(body));
WHO.owner = false;
check('owner only: Victoria is refused', J(run('webGetWillaHomes_()')) === J({ ok: false, error: 'Only the owner can do that' }));
WHO.owner = true;
check('…you aren’t; WILLA not connected says so', J(run('webGetWillaHomes_()')) === J({ ok: true, configured: false }));
WHO.owner = true;
check('route willa_homes', /case 'willa_homes':\s+return jsonOut_\(webGetWillaHomes_\(\)\);/.test(WEB));
check('nightly step and feature', /S\('whCheckHomes_', 3, function\(\) \{ whCheckHomes_\(\); \}\)/.test(NR) && /steps: \['checkPlannerCdMaturity_', 'whCheckHomes_'\]/.test(FEAT));
check('flag prefix known, with what clears it', /prefix: 'WILLAHOME\|',\s+clears: 'Clears on its own/.test(FT));
check('act-now WILLA source reads the leases', /return whLeasePicks_\(hmHomes_\(\), hmContracts_\(\), today, posted,/.test(NOT));
check('Net worth equity lines for the owner only', /var ownerView = typeof peopleOwnerOnly_ !== 'function' \|\| !peopleOwnerOnly_\(\);\s*try \{ if \(ownerView && typeof whEquity_/.test(NW));
check('Net worth gains Rental and Home equity', /data\.homes = whEquity_\(sheetId\)/.test(NW) && /'Rental equity'/.test(APP) && /'Home equity'/.test(APP));
check('dashboard: Money › Rentals, a rental’s 💰 Money, an owned main residence’s spending inside 🔧 Upkeep (#274)', /\{id:'rentals',label:'🏘️ Rentals'/.test(APP) && /sub==='rentals'&&React\.createElement\(RentalsTab/.test(APP)
  && /WM&&hm\.kind==='rental'\?\[\['money','💰 Money'\]\]/.test(APP) && /WM&&hm\.kind==='main'&&owned\?h\(WM,\{key:'wm',apiUrl:props\.apiUrl,apiToken:props\.apiToken,home:hm,mode:'upkeep'\}\)/.test(APP));
check('lite: same shared HomesView, but no WILLA money (WillaHomeMoney isn’t there)', /typeof WillaHomeMoney==='function'/.test(LITE) && !/function WillaHomeMoney/.test(LITE));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
