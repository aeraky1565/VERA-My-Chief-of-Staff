// #269 step 1: clashes — a date that needs you, during a trip you're on (Clashes.js). Invented data throughout.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const CL = read('Clashes.js'), ME = read('MorningEmail.js'), WEB = read('WebApp.js'), NR = read('NightlyRunner.js'), FT = read('FlagsTasks.js'), APP = read('docs/app.js');

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;

const notes = {}, upserts = [];
const c = { String, Number, JSON, Math, Date, Array, Object, RegExp,
  Logger: { log: () => {} }, Session: { getScriptTimeZone: () => 'UTC' }, Utilities: { formatDate: () => '2026-12-14' },
  veraNoteGet_: k => notes[k] || '', veraNoteSet_: (k, v) => { notes[k] = v; },
  TABS: { FLAGS: 'Flags' }, getSpreadsheet: () => ({ getSheetByName: () => ({}) }),
  upsertKeyedFlags_: (s, prefix, src, wanted) => upserts.push({ prefix, src, wanted }) };
vm.createContext(c); vm.runInContext(CL, c); vm.runInContext(ME, c);

const TODAY = '2026-12-14';
const TRIP = { id: 'TRIP-C', label: 'Vacation: Invented Chicago', start: '2026-12-19', end: '2027-01-02' };
const SRC = {
  refill: [{ id: 'RX1', name: 'Invented-statin', date: '2026-12-24', pharmacy: 'Invented Pharmacy' }, { id: 'RX2', name: 'Before-trip pill', date: '2026-12-17' }],
  bill: [{ id: 'Electric_2026-12-22', name: 'Electric', amount: '$120.00', date: '2026-12-22' }],
  vehicle: [{ id: 'V1_registration', name: 'Invented Civic', label: 'Registration', date: '2026-12-30' }],
  contract: [{ id: 'con_1', name: 'Invented lease', date: '2026-12-31' }],
  card: [{ id: 'CR1', name: 'New Year', date: '2027-01-20' }],
};

console.log('What counts as a clash');
{
  c.S = SRC; c.T = [TRIP];
  const out = vm.runInContext('clCollect_(S, T, "' + TODAY + '")', c);
  const byKind = k => out.filter(x => x.kind === k);
  check('a refill, a bill, a vehicle date and a contract during the trip: one clash each', J(out.map(x => x.kind)) === J(['bill', 'refill', 'vehicle', 'contract']), J(out.map(x => x.kind + ' ' + x.date)));
  check('a date before the trip isn’t one', !out.some(x => /Before-trip/.test(x.flag)));
  check('a date more than 30 days out isn’t one (the card run)', byKind('card').length === 0);
  check('…even during a trip that long', vm.runInContext('clCollect_(S, [{ id: "T9", label: "Long", start: "2027-01-10", end: "2027-01-25" }], "' + TODAY + '").length', c) === 0);
  const r = byKind('refill')[0];
  check('the flag: both sides in one line', r.flag === '💊 Invented-statin refill due Thu Dec 24, during Invented Chicago (Dec 19 – Jan 2)', r.flag);
  check('…the 🙋 You part and when to fix it by: the day before you leave', r.reason === '🙋 You: Request the refill at Invented Pharmacy. Fix it by Fri Dec 18.' && r.due === '2026-12-18', r.reason);
  check('…the Task VERA can make, due then', J(r.task) === J({ title: 'Refill Invented-statin before the trip', due: '2026-12-18' }));
  check('…both sides for the card', J(r.a) === J({ icon: '💊', text: 'Invented-statin refill due Thu Dec 24', area: 'Refills' }) && J(r.b) === J({ icon: '✈️', text: 'Invented Chicago, Dec 19 – Jan 2', area: 'Trips' }));
  check('…keyed by kind, item and trip', r.key === 'CLASH-refill-RX1-TRIP_C');
  check('…Medium with time to spare', r.urgency === 'Medium');
  check('the bill names its amount; the contract says decide by', byKind('bill')[0].flag.indexOf('💳 Electric bill ($120.00) due Tue Dec 22') === 0 && /📄 Invented lease: decide by Thu Dec 31/.test(byKind('contract')[0].flag));
  check('the vehicle: what expires, and a Task to renew it', /🚗 Invented Civic registration expires Wed Dec 30/.test(byKind('vehicle')[0].flag) && byKind('vehicle')[0].task.title === 'Renew the Invented Civic registration');
  const soon = vm.runInContext('clCollect_(S, [{ id: "T2", label: "Soon", start: "2026-12-16", end: "2026-12-26" }], "' + TODAY + '")', c);
  check('leaving in 2 days: fix by tomorrow, High', soon[0].fixBy === '2026-12-15' && soon.every(x => x.urgency === 'High'), J(soon.map(x => x.fixBy + ' ' + x.urgency)));
  const on = vm.runInContext('clCollect_(S, [{ id: "T3", label: "Now", start: "2026-12-10", end: "2026-12-26" }], "' + TODAY + '")', c);
  check('already on the trip: fix by today', on.every(x => x.fixBy === TODAY) && /\(today\)/.test(on[0].reason));
  check('no trip: no clash', vm.runInContext('clCollect_(S, [], "' + TODAY + '").length', c) === 0);
}

console.log('\nThe sources');
{
  const rows = [['Electric', 120, 22, 'Monthly', '', '', '', '', 'Expense', 'Electric', '2026-12-22', '', '', ''],
                ['Phone', 80, 20, 'Monthly', '', '', '2026-12', '', 'Expense', 'Phone', '2026-12-20', '2026-12-20', '', 'Autopay'],
                ['Gas', 60, 21, 'Monthly', '', '', '', '', 'Expense', 'Gas', '2026-12-21', '', '', 'Autopay'],
                ['Water', 40, 23, 'Monthly', '', '', '2026-12', '', 'Expense', 'Water', '2026-12-23', '', '', ''],
                ['Paycheck', 0, 15, 'Monthly', '', '', '', '', 'Income', '', '2026-12-15', '', '', '']];
  c.B = rows;
  const b = vm.runInContext('clBillItems_(B, "2026-12", function(x) { return "$" + x; })', c);
  check('bills: unpaid ones, each due date; never autopay, paid or income', J(b) === J([{ id: 'Electric_2026-12-22', name: 'Electric', amount: '$120', date: '2026-12-22' }]), J(b));
  check('card runs: post by = receive by less the mail days, more in December', c.clPostBy_('2026-12-24', { domestic: 5, december: 2 }) === '2026-12-17' && c.clPostBy_('2027-02-14', { domestic: 5, december: 2 }) === '2027-02-09');
  check('trips: not Victoria-only, not the family calendar, only the next 30 days', /return t && !t\.isExtendedFamily && t\.startDate && t\.endDate && t\.endDate >= todayIso && t\.startDate <= horizon;/.test(CL) && /\.filter\(function\(t\) \{ return !\/\^victoria\$\/i\.test\(t\.who\); \}\)/.test(CL));
  check('vehicles: only registration, inspection and insurance (kind renew)', /if \(it\.kind !== 'renew' \|\| !it\.date\) return;/.test(CL));
  check('each source fails on its own', (CL.match(/\} catch \(e\) \{ Logger\.log\('clSources_ /g) || []).length === 5);
}

console.log('\nThe flags');
{
  c.clSources_ = () => SRC; c.clTrips_ = () => [TRIP]; c.clToday_ = () => TODAY;
  const r = vm.runInContext('checkClashes_()', c);
  const w = upserts[0];
  check('written as one keyed set, so a clash that goes away closes itself', r.clashes === 4 && w.prefix === 'CLASH-' && w.src === 'Clashes' && Object.keys(w.wanted).length === 4);
  check('…each with its Due (fix by) and urgency', w.wanted['CLASH-refill-RX1-TRIP_C'].due === '2026-12-18' && w.wanted['CLASH-refill-RX1-TRIP_C'].urgency === 'Medium');
  check('the card’s parts are kept for the Flags screen', J((vm.runInContext('clFlagInfo_("CLASH-refill-RX1-TRIP_C")', c) || {}).task) === J({ title: 'Refill Invented-statin before the trip', due: '2026-12-18' }) && vm.runInContext('clFlagInfo_("ai_other")', c) === null);
  const dry = vm.runInContext('checkClashes_({ dryRun: true })', c);
  check('a dry run reports without writing', dry.clashes.length === 4 && upserts.length === 1);
  check('it runs nightly, after the checks that feed it', NR.indexOf("S('checkClashes_', 3,") > NR.indexOf("S('checkVehicleRenewals_', 3,") && NR.indexOf("S('checkClashes_', 3,") > NR.indexOf("S('checkContracts_', 3,"));
  check('it’s automatic, and says how it clears', /\{ prefix: 'CLASH-',\s+clears: 'Clears once one side moves, or it’s done\.' \}/.test(FT));
  check('the Flags list carries both sides', /if \(f\.key\.indexOf\('CLASH-'\) === 0 && !f\.resolved\) \{ var ci = clFlagInfo_\(f\.key\); if \(ci\) f\.clash = ci; \}/.test(WEB));
}

console.log('\nIn the morning email');
{
  const row = ['F1', '2026-12-14', 'Clashes', '💊 Invented-statin refill due Thu Dec 24, during Invented Chicago (Dec 19 – Jan 2)', 'r', 'Medium', '', '', '', 'CLASH-refill-RX1-TRIP_C', '', '2026-12-18'];
  c.ROWS = [row];
  const f = vm.runInContext('meFlagItems_(ROWS, "2026-12-14")', c);
  check('it goes to Clashes & decisions, by its fix-by day, as a Clash', f.clashes.length === 1 && f.clashes[0].kind === 'clash' && f.clashes[0].when === 'Fri' && f.needs.length === 0 && c.meClashChip_(f.clashes[0]) === 'Clash', J(f));
  check('…with “Clash” as its area', f.clashes[0].area === 'Clash');
  row[11] = '2026-12-15';
  check('fix by tomorrow: Act today', c.meClashChip_(vm.runInContext('meFlagItems_(ROWS, "2026-12-14")', c).clashes[0]) === 'Act today');
}

console.log('\nThe card');
{
  check('a Clashes group, first', /var FLAG_AREAS_=\[\n  \{id:'clashes',label:'Clashes',icon:'⚡',re:\/\^clashes\$\/i\}/.test(APP));
  check('both sides and the You line', /className:"flag-clash"/.test(APP) && /\[clash\.a,clash\.b\]\.map/.test(APP) && /className:"clash-you"/.test(APP));
  check('＋ Task makes the suggested Task, due on the fix-by day, linked to the flag', /onAction\('flag_to_task',flag\.id,null,null,null,\{task:clash\.task\.title,dueDate:clash\.task\.due\}\)/.test(APP));
  check('once the Task exists, the card handles the Task instead', /task&&!task\.done\?'task':clash&&!task\?'clash':/.test(APP));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
