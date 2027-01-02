// Utilities per home, companies in People, and payment days on the Bills calendar (HomeUtilities.js).
// Pins: reading rows and companies, contact lines both ways, the items (cards with a due day, running
// utilities), pay dates (the 30th on Feb 28, quarterly months, start and end), the flags (gap, overlap,
// the same company in two homes is fine), the sync over a fake calendar (made once, kept, rebuilt from
// today on a change, past days stay, autopay off → a Task not an event, removed when gone), the save words,
// the write-through to Bill Schedule and the cheat sheet, and the wiring (routes, nightly, the
// calendar-bills reader skipping VERA's own days, the card columns, what Victoria sees). Invented data.
const fs = require('fs'), vm = require('vm'), path = require('path');
const PTS_DATES_ = (() => { const P = require('fs').readFileSync(require('path').join(process.env.VERA_ROOT || require('path').join(__dirname, '..', '..'), 'PTOStrategy.js'), 'utf8'); const f = n => { const s = P.indexOf('function ' + n + '('); return P.slice(s, P.indexOf('\n', s)); }; return 'var _ptsAddMemo_ = {}, _ptsDowMemo_ = {};\n' + f('ptsAdd_') + '\n' + f('ptsDays_'); })();   // the shared date helpers (PTOStrategy.js)
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const J = JSON.stringify;
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const safe = (f, d) => { try { return f(); } catch (e) { return d === undefined ? { __err: e.message } : d; } };
const extract = (src, name) => { const at = src.indexOf('function ' + name + '('); if (at === -1) return ''; const end = src.indexOf('\n}\n', at) + 3; return src.slice(at, end); };

const UT = read('HomeUtilities.js'), BS = read('BillSchedule.js'), CF = read('CardFees.js'), WEB = read('WebApp.js'), HM = read('Homes.js'), NB = read('Neighborhood.js'), CODE = read('Code.js');

// ---- fakes ---------------------------------------------------------------------------------------
function fakeCal(name) {
  const events = {}; let n = 0;
  const cal = { events, made: [], dropped: [],
    getName: () => name, getId: () => 'bills@example.test',
    createAllDayEvent: (title, day, opts) => { const id = 'EV' + (++n); const e = { id, title, day, opts, getId: () => id, setColor: () => {}, deleteEvent: () => { delete events[id]; cal.dropped.push(id); } }; events[id] = e; cal.made.push(e); return e; },
    getEventById: id => events[id] || null };
  return cal;
}
function sheet(rows) {
  const sh = { rows, appended: [],
    getLastRow: () => sh.rows.length, getLastColumn: () => Math.max.apply(null, sh.rows.map(r => r.length)),
    getRange: (r, c, nr, nc) => ({
      getValues: () => sh.rows.slice(r - 1, r - 1 + (nr || 1)).map(x => { const o = x.slice(c - 1, c - 1 + (nc || 1)); while (o.length < (nc || 1)) o.push(''); return o; }),
      setValue: v => { while (sh.rows.length < r) sh.rows.push([]); sh.rows[r - 1][c - 1] = v; },
      setValues: vs => { vs.forEach((row, i) => { while (sh.rows.length < r + i) sh.rows.push([]); row.forEach((v, j) => { sh.rows[r - 1 + i][c - 1 + j] = v; }); }); },
      setNumberFormat: () => {} }),
    appendRow: r => { sh.rows.push(r.slice()); sh.appended.push(r.slice()); },
    deleteRow: r => { sh.rows.splice(r - 1, 1); } };
  return sh;
}
const TASKH = ['ID', 'Task', 'Added Date', 'Due Date', 'Status', 'Recurring', 'Notes', 'Flagged', 'Completed'];
const UTH = ['ID', 'Home', 'Type', 'Company', 'Tracker Line', 'Account', 'Pay Link', 'Due Day', 'Pay Day', 'Autopay', 'Paid From', 'Cadence', 'First Bill', 'Starts', 'Ends', 'Notes', 'Updated'];

function ctx(o) {
  o = o || {};
  const store = {}, logs = [];
  const sheets = Object.assign({ Tasks: sheet([TASKH]), 'Home Utilities': sheet([UTH].concat(o.utils || [])), 'Bill Schedule': sheet(o.bs || [['Tracker Line', 'Due Day', 'Account Override', 'Autopay', 'Card Link', 'Kind', 'Notes', 'Paid', 'Cadence', 'Starts']]),
    HouseholdInfo: sheet(o.hh || [['Section', 'Subsection', 'Label', 'Value', 'Notes', 'LastUpdated']]) }, o.sheets || {});
  const c = { String, Object, JSON, Array, Date, Math, RegExp, Error, Number, isNaN, isFinite, parseInt,
    Logger: { log: x => logs.push(String(x)) },
    Session: { getScriptTimeZone: () => 'America/New_York' },
    TABS: { TASKS: 'Tasks', HOUSEHOLD_INFO: 'HouseholdInfo' }, TASK_HEADERS: TASKH,
    getSpreadsheet: () => ({ getSheetByName: n => sheets[n] || null }),
    ensureSheet: (ss, n) => sheets[n], tiSchema_: s => s,
    veraStoreGet_: k => (k in store ? store[k] : null), veraStoreSet_: (k, v) => { store[k] = String(v); return true; },
    hmHomes_: () => o.homes || [], hmToday_: () => o.today || '2026-12-31',
    hrBillsCal_: () => o.cal ? { cal: o.cal } : { why: 'no Bills calendar is set (Settings › Calendars › Bills)' },
    cfCards_: () => (o.cardsFail ? null : (o.cards || [])),
    webGetAddressBook_: () => o.book || { households: [], people: [] },
    webSaveHousehold_: b => { (o.saved = o.saved || []).push(['hh', b]); return { id: b.id || 'HH-new' }; },
    webSaveContact_: b => { (o.saved = o.saved || []).push(['p', b]); return { id: b.id || 'P-new' }; },
    veraCreateEvent_: (feature, x) => { const e = x.cal.createAllDayEvent('✦ ' + x.title, x.day, { description: x.description }); e.feature = feature; return { event: e, id: e.getId() }; },
    veraEventColor_: f => (f === 'bill_pay' ? (o.color || '6') : ''), veraIdTail_: (() => { let k = 0; return sep => sep + (++k); })(), veraLocked_: fn => fn(), taskNextId_: () => 'T-' + (sheets.Tasks.rows.length),
    BS_HEADERS_: ['Tracker Line', 'Due Day', 'Account Override', 'Autopay', 'Card Link', 'Kind', 'Notes', 'Paid', 'Cadence', 'Starts'],
    bsSheet_: () => sheets['Bill Schedule'],
  };
  c.__store = store; c.__logs = logs; c.__sheets = sheets; c.__o = o;
  vm.createContext(c);
  vm.runInContext([extract(BS, 'bsText_'), extract(BS, 'bsDay_'), extract(BS, 'bsCadence_'), extract(BS, 'bsIso_'), extract(BS, 'bsLastDay_'), extract(BS, 'bsDueDates_'),
    'var BS_CADENCES_ = ' + /var BS_CADENCES_ = (\[[^\]]*\]);/.exec(BS)[1] + ';', 'var BS_CADENCE_MONTHS_ = ' + /var BS_CADENCE_MONTHS_ = (\{[^}]*\});/.exec(BS)[1] + ';',
    extract(CF, 'cfText_'), extract(CF, 'cfOpen_'),
    extract(read('TripIdeas.js'), 'tiRows_'), extract(read('TripIdeas.js'), 'tiRowOf_')].join('\n'), c);
  vm.runInContext(PTS_DATES_, c);
  vm.runInContext(UT, c);
  return c;
}

const HOMES = [{ id: 'H1', name: 'Elm Court', kind: 'main', since: '2026-04-01' }, { id: 'H2', name: 'Lake House', kind: 'second', since: '2027-06-01' }, { id: 'H0', name: 'Old flat', kind: 'past', since: '2024-01-01', until: '2026-03-31' }];
const BOOK = { households: [{ id: 'HC1', household: 'Bright Power Co', relationship: 'Company' }, { id: 'HC2', household: 'Fiberline', relationship: 'Company' }, { id: 'HX', household: 'Pat & Sam Lee', relationship: 'Other' }],
  people: [{ id: 'PC1', householdId: 'HC1', name: 'Bright Power Co', phone: '1-800-555-0101', memberType: 'Company', notes: 'Outages (24/7): 1-800-555-0199\nWebsite: brightpower.example' },
    { id: 'PC2', householdId: 'HC2', name: 'Fiberline', phone: '1-800-555-0110', memberType: 'Company', notes: '' },
    { id: 'PL', householdId: 'HX', name: 'Pat Lee', phone: '555-0102', memberType: 'Adult', notes: 'Landlord' }] };
const urow = o => [o.id, 'home' in o ? o.home : 'H1', o.type || 'Electric', o.co || '', o.line || '', o.acct || '', o.link || '', o.due || '', o.pay || '', o.auto === false ? 'No' : 'Yes', o.from || 'Joint Checking', o.cad || 'Monthly', o.first || '', o.starts || '', o.ends || '', '', ''];

console.log('\nreading rows and companies');
{
  const c = ctx({ utils: [urow({ id: 'U1', co: 'PC1', due: 15, acct: '2100-2370-4821', starts: '2026-04-01' })] });
  const u = safe(() => c.utRead_()[0], {});
  check('a row reads with its days, autopay, company and dates', u.id === 'U1' && u.type === 'Electric' && u.dueDay === 15 && u.payDay === 0 && u.autopay === true && u.companyId === 'PC1' && u.starts === '2026-04-01' && u.cadence === 'Monthly', J(u));
  check('a type is matched whatever its case; an unknown one reads as Other; blank stays blank', c.utType_('internet') === 'Internet' && c.utType_('Cable') === 'Other' && c.utType_('') === '');
  check('days: 1–31 and “15th” read; 0, 32 and words do not', c.utDay_('15th') === 15 && c.utDay_(31) === 31 && c.utDay_(0) === 0 && c.utDay_(32) === 0 && c.utDay_('soon') === 0);
  const cos = safe(() => c.utCompanies_(BOOK), []);
  check('companies: only Company households, with phone, other numbers and website parsed', cos.length === 2 && cos[0].name === 'Bright Power Co' && cos[0].phone === '1-800-555-0101'
    && J(cos[0].contacts) === J([{ label: 'Outages (24/7)', value: '1-800-555-0199' }]) && cos[0].website === 'brightpower.example' && !cos.some(x => x.name === 'Pat Lee'), J(cos));
  const txt = c.utContactsText_([{ label: 'Outages', value: '1-800-555-0199' }, { label: '', value: 'x' }], 'example.com');
  check('contacts back to Notes lines (blank ones dropped, website last)', txt === 'Outages: 1-800-555-0199\nWebsite: example.com', J(txt));
  check('…and they read back the same', J(c.utParseContacts_(txt)) === J({ contacts: [{ label: 'Outages', value: '1-800-555-0199' }], website: 'example.com' }));
  check('an account shows its last 4 only', c.utLast4_('555-010-222-7730') === '…7730' && c.utLast4_('') === '');
}

console.log('\nwhat pays when');
{
  const c = ctx();
  const cards = [{ id: 'CC1', cardName: 'Gold Card', last4: '1234', dueDay: 30, payDay: null, autopay: 'Yes', active: 'Yes' },
    { id: 'CC2', cardName: 'Blue Card', dueDay: 12, payDay: 10, autopay: '', active: 'Yes' },
    { id: 'CC3', cardName: 'No Day Card', dueDay: null, active: 'Yes' }, { id: 'CC4', cardName: 'Closed Card', dueDay: 5, active: 'Yes', closed: '2026-06' }];
  const utils = [c.utRow_(urow({ id: 'U1', co: 'PC1', due: 15, acct: '2100-2370-4821', link: 'brightpower.example/pay' })), c.utRow_(urow({ id: 'U2', type: 'Water', due: 20, cad: 'Quarterly', first: '2026-08' })),
    c.utRow_(urow({ id: 'U3', type: 'Internet', co: 'PC2', due: 14, ends: '2026-11-30' })), c.utRow_(urow({ id: 'U4', type: 'Gas' }))];
  const items = safe(() => c.utItems_(cards, utils, c.utCompanies_(BOOK), HOMES, '2026-12-31'), []);
  const by = k => items.filter(x => x.key === k)[0] || {};
  check('cards: open ones with a due day; pay day defaults to the due day', by('card:CC1').payDay === 30 && by('card:CC2').payDay === 10 && !by('card:CC3').key && !by('card:CC4').key, J(items.map(x => x.key)));
  check('card autopay: Yes on; blank off', by('card:CC1').autopay === true && by('card:CC2').autopay === false);
  check('card title', by('card:CC1').title === '💳 Gold Card payment');
  check('utility title: icon, type and company', by('util:U1').title === '⚡ Electric · Bright Power Co' && by('util:U2').title === '💧 Water', by('util:U1').title);
  check('an ended utility and one with no day pay nothing', !by('util:U3').key && !by('util:U4').key);
  check('the description: account last 4 only, days, autopay and from, the pay link, the phone', /Account: …4821/.test(by('util:U1').description) && !/2100-2370-4821/.test(by('util:U1').description)
    && /Due: the 15th · paid: the 15th/.test(by('util:U1').description) && /Autopay: on · from Joint Checking/.test(by('util:U1').description) && /Pay \/ log in: brightpower\.example\/pay/.test(by('util:U1').description) && /Phone: 1-800-555-0101/.test(by('util:U1').description), by('util:U1').description);
  const d30 = safe(() => c.utPayDates_(by('card:CC1'), '2026-12-31', 3), []);
  check('the 30th: on the 30th, and on Feb 28 when Feb has no 30th; never before today', J(d30) === J(['2027-01-30', '2027-02-28', '2027-03-30']), J(d30));
  const q = safe(() => c.utPayDates_(by('util:U2'), '2026-12-31', 6), []);
  check('quarterly from the first bill month (Aug): Feb and May', J(q) === J(['2027-02-20', '2027-05-20']), J(q));
  const fut = c.utItems_([], [c.utRow_(urow({ id: 'U5', home: 'H2', type: 'Internet', due: 13, starts: '2027-06-01' }))], [], HOMES, '2026-12-31')[0];
  check('a utility that starts later pays from its start', J(c.utPayDates_(fut, '2026-12-31', 6)) === J(['2027-06-13']), J(c.utPayDates_(fut, '2026-12-31', 6)));
  const end = c.utItems_([], [c.utRow_(urow({ id: 'U6', due: 5, ends: '2027-02-10' }))], [], HOMES, '2026-12-31')[0];
  check('…and stops at its end', J(c.utPayDates_(end, '2026-12-31', 6)) === J(['2027-01-05', '2027-02-05']));
}

console.log('\nflags');
{
  const c = ctx();
  const U = rows => rows.map(r => c.utRow_(urow(r)));
  const f1 = safe(() => c.utFlags_(HOMES, U([{ id: 'U1', type: 'Electric' }]), '2026-12-31'), []);
  check('the main residence with no internet is flagged; the past home and a home with nothing are not', f1.length === 1 && f1[0].home === 'H1' && f1[0].kind === 'gap' && /Elm Court has no internet\./.test(f1[0].text), J(f1));
  const f2 = safe(() => c.utFlags_(HOMES, U([{ id: 'U1', type: 'Electric' }, { id: 'U2', type: 'Internet' }, { id: 'U3', home: 'H2', type: 'Internet', starts: '2027-06-01' }]), '2026-12-31'), []);
  check('a new home is checked from the day it’s lived in: no electric from Jun 1', f2.length === 1 && f2[0].home === 'H2' && /Lake House has no electric from Jun 1\./.test(f2[0].text), J(f2));
  const f3 = safe(() => c.utFlags_(HOMES, U([{ id: 'U1', type: 'Electric' }, { id: 'U2', type: 'Internet', co: 'PC2' }, { id: 'U3', type: 'Internet', co: 'PX', starts: '2027-02-01' }]), '2026-12-31'), []);
  check('two internet providers in one home at once: an overlap', f3.some(x => x.kind === 'overlap' && /Two internet providers at Elm Court from Feb 1\./.test(x.text)), J(f3));
  const f4 = safe(() => c.utFlags_(HOMES, U([{ id: 'U1', type: 'Electric' }, { id: 'U2', type: 'Internet', co: 'PC2' }, { id: 'U3', home: 'H2', type: 'Internet', co: 'PC2' }, { id: 'U4', home: 'H2', type: 'Electric' }]), '2026-12-31'), []);
  check('the same company in two homes is normal: nothing flagged', f4.length === 0, J(f4));
  const f5 = safe(() => c.utFlags_(HOMES, U([{ id: 'U1', type: 'Electric' }, { id: 'U2', type: 'Internet', ends: '2027-01-31' }, { id: 'U3', type: 'Internet', starts: '2027-02-01' }]), '2026-12-31'), []);
  check('a switch with no gap (one ends the day before the next starts) is fine', f5.length === 0, J(f5));
}

console.log('\nthe calendar');
{
  const cal = fakeCal('Bills');
  const o = { cal, today: '2026-12-31', homes: HOMES, book: BOOK, cards: [{ id: 'CC1', cardName: 'Gold Card', dueDay: 30, autopay: 'Yes', active: 'Yes' }],
    utils: [urow({ id: 'U1', co: 'PC1', due: 15, acct: '4821' })] };
  const c = ctx(o);
  const r1 = safe(() => c.utSync_(), {});
  const titles = cal.made.map(e => e.title);
  check('autopay: one all-day event per pay date, six months ahead (Jan–Jun), with the ✦ mark', r1.ok && cal.made.length === 12 && titles.filter(t => t === '✦ 💳 Gold Card payment').length === 6 && titles.filter(t => t === '✦ ⚡ Electric · Bright Power Co').length === 6, J(titles.slice(0, 3)) + ' ' + cal.made.length);
  check('…on the Bills payments color', cal.made.every(e => e.feature === 'bill_pay'));
  check('…first ones: Jan 15 and Jan 30', cal.made.some(e => e.title === '✦ ⚡ Electric · Bright Power Co' && e.day.toISOString().slice(0, 10) === '2027-01-15') && cal.made.some(e => /Gold/.test(e.title) && e.day.toISOString().slice(0, 10) === '2027-01-30'));
  check('results say added', (r1.results || []).every(x => x.did === 'added'), J(r1.results));
  const r2 = safe(() => c.utSync_(), {});
  check('a second run makes nothing new', cal.made.length === 12 && (r2.results || []).every(x => x.did === 'kept'), J(r2.results));
  o.utils = [urow({ id: 'U1', co: 'PC1', due: 15, pay: 18, acct: '4821' })];
  c.__sheets['Home Utilities'].rows = [UTH].concat(o.utils);
  const r3 = safe(() => c.utSync_('util:U1'), {});
  check('a new pay day rebuilds that item’s days (old ones dropped, new ones made); the card is left alone', cal.dropped.length === 6 && cal.made.length === 18 && cal.made.slice(12).every(e => /Electric/.test(e.title)) && r3.results.length === 1 && r3.results[0].did === 'updated', cal.dropped.length + ' ' + cal.made.length + ' ' + J(r3.results));
  const st = JSON.parse(c.__store.UT_PAY_EVENTS);
  // a new company name (same days): the title changes, so the days are rebuilt with it
  c.__o.book = { households: BOOK.households.map(h => h.id === 'HC1' ? Object.assign({}, h, { household: 'Bright Energy' }) : h), people: BOOK.people.map(p => p.id === 'PC1' ? Object.assign({}, p, { name: 'Bright Energy' }) : p) };
  const bd = cal.dropped.length; c.utSync_('util:U1');
  const liveE = Object.values(cal.events).filter(e => /Electric/.test(e.title));
  check('a renamed company rebuilds its days with the new title (same dates)', cal.dropped.length - bd === 6 && liveE.length === 6 && liveE.every(e => e.title === '✦ ⚡ Electric · Bright Energy'), (cal.dropped.length - bd) + ' ' + J(liveE.map(e => e.title)));
  c.__o.book = BOOK; c.utSync_('util:U1');
  check('VERA State keeps date → event id per item', Object.keys(st['util:U1'].ev).sort()[0] === '2027-01-18' && Object.keys(st['card:CC1'].ev).length === 6);
  // a past day stays when things change
  st['util:U1'].ev['2026-12-18'] = 'EVPAST'; cal.events.EVPAST = { getId: () => 'EVPAST', deleteEvent: () => { cal.dropped.push('EVPAST'); } };
  c.__store.UT_PAY_EVENTS = JSON.stringify(st);
  o.utils = [urow({ id: 'U1', co: 'PC1', due: 15, pay: 20, acct: '4821' })]; c.__sheets['Home Utilities'].rows = [UTH].concat(o.utils);
  c.utSync_('util:U1');
  check('past days stay on the calendar when the day changes', cal.dropped.indexOf('EVPAST') === -1);
  // autopay off → no events, a Task in the week before
  o.cards = [{ id: 'CC1', cardName: 'Gold Card', dueDay: 30, payDay: 3, autopay: 'No', active: 'Yes' }];
  const before = cal.dropped.length, r4 = safe(() => c.utSync_('card:CC1'), {});
  const tasks = c.__sheets.Tasks.rows.slice(1);
  check('autopay off: its future events come off, none left', cal.dropped.length - before === 6 && !Object.values(cal.events).some(e => /Gold Card/.test(e.title)), String(cal.dropped.length - before));
  check('…and a Task on the pay date (Jan 3, inside the week), tagged, once', tasks.length === 1 && tasks[0][1] === 'Pay Gold Card card' && tasks[0][3] === '2027-01-03' && tasks[0][6].indexOf('[pay:card:CC1|2027-01-03]') === 0 && r4.results[0].did === 'task', J(tasks));
  c.utSync_('card:CC1');
  check('…not made twice', c.__sheets.Tasks.rows.length === 2);
  check('the words for a Task', /Not on autopay, so no calendar event: a Task reminds you \(next: Jan 3\)\./.test(c.utWords_(r4.results[0])), c.utWords_(r4.results[0]));
  // removed
  o.utils = []; c.__sheets['Home Utilities'].rows = [UTH];
  const b2 = cal.dropped.length, r5 = safe(() => c.utSync_(), {});
  check('a deleted utility: its future days come off; VERA forgets it', cal.dropped.length - b2 === 6 && r5.results.some(x => x.key === 'util:U1' && x.did === 'removed') && !JSON.parse(c.__store.UT_PAY_EVENTS)['util:U1'], String(cal.dropped.length - b2));
  const nc = ctx({ today: '2026-12-31', homes: HOMES, cards: [{ id: 'CC1', cardName: 'Gold Card', dueDay: 30, autopay: 'Yes', active: 'Yes' }] });
  const r6 = safe(() => nc.utSync_(), {});
  check('no Bills calendar: skipped, with the reason', r6.results[0].did === 'skipped' && /no Bills calendar is set/.test(nc.utWords_(r6.results[0])), J(r6));
  // two bills not on autopay: the Tasks tab is read once, not once a bill
  {
    const tc = fakeCal('Bills'), to = { cal: tc, today: '2026-12-31', homes: HOMES, book: BOOK, cards: [{ id: 'CC1', cardName: 'Gold Card', dueDay: 30, payDay: 3, autopay: 'No', active: 'Yes' }, { id: 'CC2', cardName: 'Blue Card', dueDay: 30, payDay: 4, autopay: 'No', active: 'Yes' }] };
    const t1 = ctx(to), tsh = t1.__sheets.Tasks, og = tsh.getRange; let reads = 0;
    tsh.rows.push(['T-1', 'Water the plants', '2026-12-20', '2026-12-30', 'Open', '', 'a note', '', '']);
    tsh.getRange = (...a) => { const r = og(...a), gv = r.getValues; r.getValues = () => { reads++; return gv(); }; return r; };
    t1.utSync_();
    check('two bills not on autopay: the Tasks tab is read once, and both get their Task', reads === 1 && tsh.rows.length === 4, reads + ' reads, ' + (tsh.rows.length - 1) + ' tasks');
    reads = 0; t1.utSync_();
    check('…and the next run still finds them (no second Task)', tsh.rows.length === 4 && reads === 1, reads + ' reads, ' + (tsh.rows.length - 1) + ' tasks');
  }
  // the calendar failing partway: what was made is kept, so the next run makes no duplicates
  {
    const ec = fakeCal('Bills'), orig = ec.createAllDayEvent; let calls = 0, boom = true;
    ec.createAllDayEvent = (...a) => { calls++; if (boom && calls === 3) throw new Error('Service invoked too many times'); return orig(...a); };
    const eo = { cal: ec, today: '2026-12-31', homes: HOMES, book: BOOK, cards: [{ id: 'CC1', cardName: 'Gold Card', dueDay: 30, autopay: 'Yes', active: 'Yes' }] };
    const e1 = ctx(eo), er = safe(() => e1.utSync_(), {});
    const st1 = JSON.parse(e1.__store.UT_PAY_EVENTS || '{}');
    check('the calendar stops partway: the two made are saved, and it says what happened', er.ok && er.results[0].did === 'skipped' && /stopped partway/.test(er.results[0].why) && Object.keys((st1['card:CC1'] || {}).ev || {}).length === 2, JSON.stringify(er.results) + ' ' + JSON.stringify(st1));
    boom = false; e1.utSync_();
    const live = Object.values(ec.events).filter(e => /Gold Card/.test(e.title));
    check('…the next run finishes with six events and no duplicates', live.length === 6 && new Set(live.map(e => e.day.toISOString().slice(0, 10))).size === 6, live.length + ' live');
  }
  // a failed read is not "everything deleted"
  const fc = fakeCal('Bills'), fo = { cal: fc, today: '2026-12-31', homes: HOMES, book: BOOK, cards: [{ id: 'CC1', cardName: 'Gold Card', dueDay: 30, autopay: 'Yes', active: 'Yes' }] };
  const f1 = ctx(fo); f1.utSync_();
  fo.cardsFail = true; const fd = fc.dropped.length, fr = safe(() => f1.utSync_(), {});
  check('Credit Cards can’t be read: the card’s payment days stay and VERA keeps them', fc.dropped.length === fd && !(fr.results || []).some(x => x.did === 'removed') && !!JSON.parse(f1.__store.UT_PAY_EVENTS)['card:CC1'], J(fr.results));
  fo.cardsFail = false; fo.cards = []; const fd2 = fc.dropped.length, fr2 = safe(() => f1.utSync_(), {});
  check('…but a card really gone still comes off', fc.dropped.length - fd2 === 6 && (fr2.results || []).some(x => x.key === 'card:CC1' && x.did === 'removed'), String(fc.dropped.length - fd2));
  check('words: added says the day and the next date', c.utWords_({ did: 'added', calendar: 'Bills', day: 15, next: '2027-01-15' }) === 'Payment on Bills on the 15th (next: Jan 15).');
}

{
  const cal = fakeCal('Bills'), o = { cal, today: '2026-12-31', homes: HOMES, book: BOOK, cards: [{ id: 'CC1', cardName: 'Gold Card', dueDay: 30, autopay: 'Yes', active: 'Yes' }] };
  const c = ctx(o);
  c.utSync_(); c.utSync_();
  const made = cal.made.length;
  o.color = '11'; const r = c.utSync_();
  check('a new color in Settings rebuilds the days (old ones dropped, made again)', made === 6 && cal.dropped.length === 6 && cal.made.length === 12 && r.results[0].did === 'updated', made + ' ' + cal.dropped.length + ' ' + cal.made.length);
}

console.log('\nVERA’s own days are skipped by the calendar-bills reader');
{
  const c = ctx();
  check('cards and every utility type are VERA’s', c.utIsOwnTitle_('✦ 💳 Gold Card payment') && c.utIsOwnTitle_('✦ ⚡ Electric · Bright Power Co') && c.utIsOwnTitle_('✦ 💧 Water') && c.utIsOwnTitle_('✦ 📱 Phone · Fiberline'));
  check('hand-made events, rent, card fees and plain titles are not', !c.utIsOwnTitle_('💳 Gold Card payment') && !c.utIsOwnTitle_('✦ 🏠 Rent due · Elm Court') && !c.utIsOwnTitle_('✦ 💳 Gold Card annual fee · $325') && !c.utIsOwnTitle_('Electric bill'));
  check('the reader calls it before matching keywords', /if \(typeof utIsOwnTitle_ === 'function' && utIsOwnTitle_\(title\)\) return;/.test(extract(WEB, 'webGetCalendarBills_')) && extract(WEB, 'webGetCalendarBills_').indexOf('utIsOwnTitle_') < extract(WEB, 'webGetCalendarBills_').indexOf('var matched'));
}

console.log('\nsaving: the form, Bill Schedule, the cheat sheet');
{
  const c = ctx();
  const ok = safe(() => c.utFromBody_({ home: 'H1', type: 'electric', companyId: 'PC1', dueDay: '15', payDay: '', autopay: true, cadence: 'Monthly', starts: '2026-04-01' }, 'U9', 'now'), {});
  check('a form becomes a row (type tidied, autopay Yes)', ok.row && ok.row[2] === 'Electric' && ok.row[7] === 15 && ok.row[8] === '' && ok.row[9] === 'Yes' && ok.row[13] === '2026-04-01', J(ok));
  check('refused: no home, no type, a bad day, an end before the start', /home/.test(c.utFromBody_({ type: 'Water' }).error) && /type/.test(c.utFromBody_({ home: 'H1' }).error) && /1 to 31/.test(c.utFromBody_({ home: 'H1', type: 'Water', dueDay: '40' }).error)
    && /ends before it starts/.test(c.utFromBody_({ home: 'H1', type: 'Water', starts: '2027-02-01', ends: '2027-01-01' }).error));
  const bs = ctx({ bs: [['Tracker Line', 'Due Day', 'Account Override', 'Autopay', 'Card Link', 'Kind', 'Notes', 'Paid', 'Cadence', 'Starts'], ['Electric', 2, 'Joint Checking', true, '', 'bill', '', '', '', '']] });
  const w = safe(() => bs.utWriteSchedule_(bs.utRow_(urow({ id: 'U1', line: 'electric', due: 15 }))), '');
  check('Bill Schedule: the line’s due day follows (matched whatever its case)', w === 'updated' && bs.__sheets['Bill Schedule'].rows[1][1] === 15, J(bs.__sheets['Bill Schedule'].rows[1]));
  const w2 = safe(() => bs.utWriteSchedule_(bs.utRow_(urow({ id: 'U2', type: 'Water', line: 'Water', due: 20, cad: 'Quarterly', first: '2026-08' }))), '');
  check('…a line not there yet is added, quarterly with its first month', w2 === 'added' && J(bs.__sheets['Bill Schedule'].rows[2].slice(0, 4)) === J(['Water', 20, 'Joint Checking', true]) && bs.__sheets['Bill Schedule'].rows[2][8] === 'Quarterly' && bs.__sheets['Bill Schedule'].rows[2][9] === '2026-08', J(bs.__sheets['Bill Schedule'].rows[2]));
  check('…no tracker line, no write', bs.utWriteSchedule_(bs.utRow_(urow({ id: 'U3', due: 3 }))) === '');
  const hh = ctx({ hh: [['Section', 'Subsection', 'Label', 'Value', 'Notes', 'LastUpdated'], ['Utilities', 'Electric', 'Electric Co', 'Old Power', '', '2026-07-05'], ['Utilities', 'Electric', 'Account Number', '4821', '', '2026-08-27'], ['Around the house', '', 'Power outages', 'Old Power - 1-800', '', '']] });
  const co = hh.utCompanies_(BOOK)[0];
  const n = safe(() => hh.utWriteCheat_(hh.utRow_(urow({ id: 'U1', acct: '4821' })), co), -1);
  const R = hh.__sheets.HouseholdInfo.rows;
  check('cheat sheet: the provider line is updated where it is (its own label kept), the account left as it is', R[1][2] === 'Electric Co' && R[1][3] === 'Bright Power Co' && R[2][3] === '4821', J(R.slice(1, 3)));
  check('…phone, other numbers and website added under Utilities › Electric', R.some(r => r[0] === 'Utilities' && r[1] === 'Electric' && r[2] === 'Phone' && r[3] === '1-800-555-0101') && R.some(r => r[2] === 'Outages (24/7)' && r[3] === '1-800-555-0199') && R.some(r => r[2] === 'Website' && r[3] === 'brightpower.example'), J(R));
  check('…lines elsewhere are never touched; the count says what changed', R[3][3] === 'Old Power - 1-800' && n === 4, String(n));
  check('…a second save changes nothing', hh.utWriteCheat_(hh.utRow_(urow({ id: 'U1', acct: '4821' })), co) === 0);
}

console.log('\nthe save route');
{
  const o = { cal: fakeCal('Bills'), today: '2026-12-31', homes: HOMES, book: BOOK };
  const c = ctx(o);
  const r = safe(() => c.webHomeUtilitySave_({ home: 'H2', type: 'Internet', company: { name: 'Fiberline', phone: '1-800-555-0110', contacts: [], website: '' }, companyId: 'PC2', account: '0931', dueDay: '13', autopay: true, starts: '2027-06-01', cadence: 'Monthly' }), {});
  check('saved, and the message says what happened (row, People, calendar)', r.ok && /^Added Internet · Fiberline at Lake House\./.test(r.message) && /in People\./.test(r.message) && /Payment on Bills on the 13th \(next: Jun 13\)\./.test(r.message), r.message);
  check('an unchanged company isn’t rewritten', !(o.saved || []).length, J(o.saved));
  const r2 = safe(() => c.webHomeUtilitySave_({ home: 'H9', type: 'Water' }), {});
  check('an unknown home is refused in words', r2.ok === false && /isn’t in Household › Homes/.test(r2.error));
  const id = r.id;
  o.utils = c.__sheets['Home Utilities'].rows.slice(1);
  const r3 = safe(() => c.webHomeUtilitySave_({ home: 'H1', type: 'Internet', companyId: 'PC2', account: '0931', dueDay: '13', autopay: true, starts: '2027-06-01', endOther: { id: id, date: '2027-05-31' } }), {});
  check('a move: the other home’s row ends the day before, and the message says so', r3.ok && c.__sheets['Home Utilities'].rows.some(x => x[0] === id && x[14] === '2027-05-31') && /Ended the old one on May 31\./.test(r3.message), r3.message);
  const r4 = safe(() => c.webHomeUtilitySave_({ home: 'H1', type: 'Gas', company: { name: 'New Gas Co', phone: '1-800-555-0177' } }), {});
  check('a new company is made in People as a Company household and person', r4.ok && o.saved.some(x => x[0] === 'hh' && x[1].household === 'New Gas Co' && x[1].relationship === 'Company') && o.saved.some(x => x[0] === 'p' && x[1].memberType === 'Company' && x[1].phone === '1-800-555-0177'), J(o.saved));
  const r5 = safe(() => c.webHomeUtilityDelete_({ id: id }), {});
  check('delete: gone, with words', r5.ok && /^Deleted Internet\. Its payment days came off Bills\.$/.test(r5.message) && !c.__sheets['Home Utilities'].rows.some(x => x[0] === id));
}

console.log('\nnot tied to a home (a phone plan)');
{
  const o = { cal: fakeCal('Bills'), today: '2026-12-31', homes: HOMES, book: BOOK, hh: [['Section', 'Subsection', 'Label', 'Value', 'Notes', 'LastUpdated']],
    utils: [urow({ id: 'UP', home: '', type: 'Phone', co: 'PC2', due: 13, line: 'Phone family plan' }), urow({ id: 'U1', type: 'Electric' }), urow({ id: 'U2', type: 'Internet' })] };
  const c = ctx(o);
  const all = safe(() => c.utRead_(), []);
  check('a row with no home is read (not dropped)', all.some(u => u.id === 'UP' && u.home === ''), J(all.map(u => u.id)));
  const it = safe(() => c.utItems_([], all, c.utCompanies_(BOOK), HOMES, '2026-12-31').filter(x => x.key === 'util:UP')[0], {});
  check('…it still pays on the Bills calendar, its text says not tied to a home', it.title === '📱 Phone · Fiberline' && /Phone · Fiberline · not tied to a home/.test(it.description), J(it));
  check('…never flagged, never makes a gap or overlap at a home', !c.utFlags_(HOMES, all, '2026-12-31').length, J(c.utFlags_(HOMES, all, '2026-12-31')));
  const res = { today: '2026-12-31', homes: HOMES.map(h => Object.assign({}, h)) };
  c.utForHomes_(res);
  check('the homes route lists it apart, not under any home', (res.otherUtilities || []).length === 1 && res.otherUtilities[0].id === 'UP' && !res.homes.some(h => (h.utilities || []).some(u => u.id === 'UP')), J(res.otherUtilities));
  check('…the company says where it’s used', ((res.companies || []).filter(x => x.id === 'PC2')[0] || { usedBy: [] }).usedBy.some(u => u.homeName === 'Not tied to a home'));
  const r = safe(() => c.webHomeUtilitySave_({ id: 'UP', noHome: true, home: '', type: 'Phone', companyId: 'PC2', dueDay: '13', autopay: true, trackerLine: 'Phone family plan' }), {});
  check('saving with Not tied to a home: kept blank, said so, no cheat sheet lines', r.ok && /^Saved Phone · Fiberline \(not tied to a home\)\./.test(r.message) && c.__sheets['Home Utilities'].rows.some(x => x[0] === 'UP' && x[1] === '') && c.__sheets.HouseholdInfo.rows.length === 1, r.message);
  check('without Not tied to a home, a home is still needed', /Pick the home this utility is for, or Not tied to a home\./.test(c.utFromBody_({ type: 'Water' }).error));
}

console.log('\nsubscriptions');
{
  const c = ctx();
  const SUB = o => Object.assign({ id: 'S', service: 'Svc', category: 'Software', plan: '', price: 10, billing: 'Monthly', nextCharge: '', paidThrough: 'Card', card: 'Blue Card', perk: '', status: 'Active', onCalendar: true, endKind: '', endDate: '', manageUrl: '' }, o);
  const subs = [SUB({ id: 'S1', service: 'Chatbot', price: 20, nextCharge: '2027-01-22', card: 'Blue Card', manageUrl: 'https://chat.example/settings' }),
    SUB({ id: 'S2', service: 'Notes App', price: 120, billing: 'Yearly', nextCharge: '2027-11-23' }),
    SUB({ id: 'S3', service: 'No Date', nextCharge: '' }), SUB({ id: 'S4', service: 'Unticked', nextCharge: '2027-01-05', onCalendar: false }),
    SUB({ id: 'S5', service: 'Streamer', price: 12.99, nextCharge: '2027-01-08', card: 'Gold Card', perk: 'P1' }), SUB({ id: 'S6', service: 'Add-on', price: 5.5, card: 'Gold Card', perk: 'P1' }),
    SUB({ id: 'S7', service: 'Shop Club', price: 12.95, card: 'Gold Card', perk: 'P2' }),
    SUB({ id: 'S8', service: 'TV Bundle', plan: 'With ads', price: 6, paidThrough: 'Verizon perk', card: '' }), SUB({ id: 'S9', service: 'Old Thing', nextCharge: '2027-01-03', status: 'Archived' }),
    SUB({ id: 'S10', service: 'Ending', nextCharge: '2027-01-10', endKind: 'Cancel', endDate: '2027-03-01' })];
  const perks = [{ id: 'P1', card: 'Gold Card', perk: 'Streaming Credit (Disney+, Hulu, etc.)', amount: 25, freq: 'Monthly' }, { id: 'P2', card: 'Gold Card', perk: 'Shop Club Credit', amount: 13, freq: 'Monthly' }];
  const cards = [{ id: 'CC1', cardName: 'Gold Card', dueDay: 12, autopay: 'Yes', active: 'Yes' }];
  const utils = [c.utRow_(urow({ id: 'UP', home: '', type: 'Phone', co: 'PC2', due: 13 }))];
  const book = { households: BOOK.households, people: BOOK.people.map(x => x.id === 'PC2' ? Object.assign({}, x, { name: 'Verizon' }) : x) };
  const items = safe(() => c.utItems_(cards, utils, c.utCompanies_(book), HOMES, '2026-12-31', subs, perks), []);
  const by = k => items.filter(x => x.key === k)[0] || {};
  check('a separate card subscription with a date and the box ticked gets its own event', by('sub:S1').title === '🔁 Chatbot · $20' && by('sub:S1').payDay === 22 && /\$20 a month · on Blue Card/.test(by('sub:S1').description) && /Renews the 22nd of every month/.test(by('sub:S1').description) && /Manage: https:\/\/chat\.example\/settings/.test(by('sub:S1').description), J(by('sub:S1')));
  check('…a yearly one on its day each year', by('sub:S2').title === '🔁 Notes App · $120' && J(c.utPayDates_(by('sub:S2'), '2026-12-31', 12)) === J(['2027-11-23']) && /Renews every Nov 23/.test(by('sub:S2').description), J(c.utPayDates_(by('sub:S2'), '2026-12-31', 12)));
  check('no date: no event', !by('sub:S3').key);
  check('unticked: no event', !by('sub:S4').key);
  check('a card credit pays it: no event of its own', !by('sub:S5').key && !by('sub:S6').key && !by('sub:S7').key);
  check('a Verizon perk: no event of its own', !by('sub:S8').key);
  check('archived: no event', !by('sub:S9').key);
  check('set to cancel: stops at its end date', J(c.utPayDates_(by('sub:S10'), '2026-12-31', 6)) === J(['2027-01-10', '2027-02-10']), J(c.utPayDates_(by('sub:S10'), '2026-12-31', 6)));
  const gd = by('card:CC1').description || '';
  check('the card’s payment event lists what its credits pay for, grouped, with what’s left', /Subscriptions its credits pay for:/.test(gd) && /• Streamer \$12\.99 \+ Add-on \$5\.50 · Streaming Credit \$25\/mo \(\$6\.51 left\)/.test(gd) && /• Shop Club \$12\.95 · Shop Club Credit \$13\/mo \(\$0\.05 left\)/.test(gd) && /From Finances › Cards and Subscriptions\./.test(gd), gd);
  const pd = by('util:UP').description || '';
  check('the Verizon phone event lists the Verizon perks', /Verizon perks on this bill:\n• TV Bundle \(with ads\) \$6/.test(pd), pd);
  const other = safe(() => c.utItems_([{ id: 'CC2', cardName: 'Blue Card', dueDay: 3, autopay: 'Yes', active: 'Yes' }], [], [], HOMES, '2026-12-31', subs, perks), []);
  check('a card with no credits in use: no perk lines', !/credits pay for/.test((other.filter(x => x.key === 'card:CC2')[0] || {}).description || ''));
  check('the calendar-bills reader skips subscription events', c.utIsOwnTitle_('✦ 🔁 Chatbot · $20') && !c.utIsOwnTitle_('🔁 Chatbot · $20'));
  // a sync over a fake calendar: a perk change updates the card's event; the saved one's words
  const cal = fakeCal('Bills'), o = { cal, today: '2026-12-31', homes: HOMES, book, cards, subs: subs.slice() };
  const cc = ctx(o);
  cc.subRows_ = () => o.subs; cc.subPerks_ = () => perks;
  const r1 = safe(() => cc.utSync_(), {});
  check('the sync makes the subscription events too (a yearly one past six months waits until it’s in range)', cal.made.some(e => e.title === '✦ 🔁 Chatbot · $20') && !cal.made.some(e => /Notes App/.test(e.title)), J(cal.made.map(e => e.title).filter((x, i, a) => a.indexOf(x) === i)));
  o.subs = subs.filter(x => x.id !== 'S6');
  const w = safe(() => cc.utSyncSub_('S6'), '');
  check('removing a perk subscription updates its card’s event, and says so', /Updated on the Bills calendar: Gold Card\./.test(w) && Object.values(cal.events).some(e => /Gold Card payment/.test(e.title) && !/Add-on/.test(e.opts.description)), w);
  o.subs = o.subs.map(x => x.id === 'S1' ? Object.assign({}, x, { onCalendar: false }) : x);
  const w2 = safe(() => cc.utSyncSub_('S1'), '');
  check('unticking takes its upcoming days off, and says so', /came off Bills/.test(w2) && !Object.values(cal.events).some(e => /Chatbot/.test(e.title)), w2);
}

console.log('\nwiring');
{
  check('routes: save, delete, company, owner only', /case 'home_utility_save':\s+return jsonOut_\(peopleOwnerOnly_\(\) \|\| webHomeUtilitySave_\(body\)\);/.test(WEB) && /case 'home_utility_delete':\s+return jsonOut_\(peopleOwnerOnly_\(\) \|\| webHomeUtilityDelete_\(body\)\);/.test(WEB) && /case 'company_save':\s+return jsonOut_\(peopleOwnerOnly_\(\) \|\| webCompanySave_\(body\)\);/.test(WEB));
  check('the homes route carries utilities, companies and flags', /if \(typeof utForHomes_ === 'function'\) utForHomes_\(res\);/.test(extract(HM, 'webGetHomes_')));
  check('Victoria sees no utilities or companies', /utilities: \[\]/.test(extract(HM, 'hmForViewer_')) && /companies: \[\]/.test(extract(HM, 'hmForViewer_')));
  {
    const vc = { Object, _veraWho_: { owner: false } }; vm.createContext(vc); vm.runInContext(extract(HM, 'hmForViewer_'), vc);
    const out = vc.hmForViewer_({ homes: [{ id: 'H1', kind: 'main', utilities: [{ account: '9911' }] }], otherUtilities: [{ type: 'Phone', account: '8800112233', payLink: 'https://pay.example.test' }], companies: [{ id: 'C1' }] });
    check('…nor the utilities not tied to a home (no account number or pay link in her view)', Array.isArray(out.otherUtilities) && out.otherUtilities.length === 0 && !JSON.stringify(out).includes('8800112233') && !JSON.stringify(out).includes('pay.example.test'), JSON.stringify(out));
    const own = Object.assign({}, vc); vc._veraWho_ = { owner: true };
    check('…you still see them', vc.hmForViewer_({ homes: [], otherUtilities: [{ account: '8800112233' }] }).otherUtilities.length === 1);
  }
  check('nightly: tops the days up', /utNightly_\(\)/.test(extract(HM, 'hmCheckHomes_')));
  check('its own color in Settings, Tangerine like the rest of Bills', /\{ k: 'bill_pay', l: 'Card & utility payments \(Bills\)', d: '6' \}/.test(NB));
  check('cards: Pay Day and Autopay appended to the headers, read and saved', /'Closed', 'Pay Day', 'Autopay'\]/.test(CODE) && /payDay:\s+r\[19\]/.test(WEB) && /autopay:\s+cardCell_\(r\[20\]\)/.test(WEB) && /payDay:20, autopay:21/.test(WEB));
  check('a card save says what happened to its payment days', /utSyncFor_\('card:' \+ id\)/.test(extract(WEB, 'webUpdateCard_')) && /utSyncFor_\('card:' \+ id\)/.test(extract(WEB, 'webAddCard_')) && /utSync_\(\)/.test(extract(WEB, 'webDeleteCard_')));
  check('the move checklist points at the Utilities tab', /Set up electric and internet at the new place', 14, 'Household › Homes › the new home › ⚡ Utilities/.test(HM));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
