// Rent days from leases (HomeRent.js): a lease linked to a home with a monthly cost and an end
// date → one monthly all-day series on the Bills calendar, "Rent due" for a home you rent,
// "Rent in" for one you rent out. Pins the plan maths, the sync over a fake calendar (made once,
// kept, rebuilt on renewal, stopped when unlinked, dropped when deleted, no Bills calendar), the
// two colors, the save words, the Bills list reader, and the card line in both dashboards.
// Invented homes, leases and amounts.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const J = JSON.stringify;

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n))
                             : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const extract = (src, name) => { const at = src.indexOf('function ' + name + '('); if (at === -1) return ''; const end = src.indexOf('\n}\n', at) + 3; return src.slice(at, end); };

// ---- a fake calendar ------------------------------------------------------------------------
function fakeCal(name) {
  const series = {}; let n = 0;
  const cal = { series, made: [], dropped: [], ended: [],
    getName: () => name, getId: () => name.toLowerCase() + '@example.test',
    createAllDayEventSeries: (title, day, rec, opts) => {
      const id = 'SER' + (++n);
      const s = { id, title, day, rec, opts, color: '',
        getId: () => id, setColor: c => { s.color = c; },
        deleteEventSeries: () => { delete series[id]; cal.dropped.push(id); },
        setRecurrence: (r, start) => { s.rec = r; cal.ended.push({ id, until: r.untilDate, start }); } };
      series[id] = s; cal.made.push(s); return s;
    },
    getEventSeriesById: id => series[id] || null,
  };
  return cal;
}
function recurrence() {
  const r = { kind: '', days: [], untilDate: null };
  r.addMonthlyRule = () => { r.kind = 'monthly'; return r; };
  r.onlyOnMonthDay = d => { r.days.push(d); return r; };
  r.until = d => { r.untilDate = d; return r; };
  return r;
}

function ctx(o) {
  const store = {}, logs = [];
  const homes = o.homes, contracts = o.contracts;
  const c = { String, Object, JSON, Array, Date, Math, RegExp, Error, Number, isNaN, isFinite,
    Logger: { log: x => logs.push(String(x)) },
    getConfigValues: () => o.cfg || { bill_calendars: 'Bills' },
    getSpreadsheet: () => ({ getSheetByName: n => n === 'Bill Schedule' && o.billSchedule ? {
      getLastRow: () => o.billSchedule.length,
      getRange: (r, col, nr, nc) => ({ getValues: () => o.billSchedule.slice(r - 1, r - 1 + nr).map(x => x.slice(col - 1, col - 1 + nc)) }) } : null }),
    CalendarApp: { getCalendarsByName: n => (o.cals || []).filter(x => x.getName() === n), getCalendarById: id => (o.cals || []).filter(x => x.getId() === id)[0] || null, newRecurrence: recurrence },
    veraStoreGet_: k => (k in store ? store[k] : null),
    veraStoreSet_: (k, v) => { store[k] = String(v); return true; },
    hmHomes_: () => homes(), hmContracts_: () => contracts(), hmToday_: () => o.today || '2026-12-22',
    hmPeopleLinks_: () => o.links || [], hmPeopleBook_: () => o.book || {},
    nbJointCal_: () => o.joint || null,
  };
  c.__store = store; c.__logs = logs;
  vm.createContext(c);
  const NB = read('Neighborhood.js');
  vm.runInContext(['VERA_MARK_', 'VERA_EVENT_COLORS_', 'VERA_EVENT_FEATURES_'].map(v => { const m = NB.match(new RegExp('var ' + v + '\\s*=[\\s\\S]*?;\\n')); return m ? m[0] : ''; }).join('\n')
    + ['veraTitle_', 'veraDesc_', 'veraColorFor_', 'veraEventColor_', 'veraCreateSeries_'].map(f => extract(NB, f)).join('\n'), c);
  vm.runInContext(extract(read('Homes.js'), 'hmLease_'), c);
  vm.runInContext(read('HomeRent.js'), c);
  return c;
}

const MAIN = { id: 'HM-1', name: 'Our Home', nickname: 'Maple flat', kind: 'main', how: 'Renting' };
const LEASE = { id: 'con_1', name: 'Maple Flat Lease', category: 'Housing', counterparty: 'Pat Landlord', start: '2026-04-01', end: '2027-03-31', cost: 3500, status: 'Active', home: 'HM-1', paidThrough: 'TurboRent' };
const RENTAL = { id: 'HM-2', name: 'Elm St duplex', kind: 'rental', how: 'Own, rented out' };
const TENANT = { id: 'con_2', name: 'Elm St tenant lease', category: 'Housing', counterparty: 'J. Tenant', start: '2026-09-15', end: '2027-08-31', cost: '1,850', status: 'Active', home: 'HM-2' };
const RENT_LINE = [['Tracker Line', 'Due Day', 'Account Override', 'Autopay'], ['Rent', 1, 'Joint Checking', true]];

console.log('\nthe plan');
{
  const c = ctx({ homes: () => [], contracts: () => [] });
  check('which way: rented → out, rental you own → in, owned or past → none',
    c.hrDir_(MAIN) === 'out' && c.hrDir_(RENTAL) === 'in' && c.hrDir_({ kind: 'main', how: 'Own' }) === '' && c.hrDir_({ kind: 'past', how: 'Renting' }) === '' && c.hrDir_({ kind: 'second', how: 'Leased' }) === 'out');
  const p = c.hrPlan_(MAIN, LEASE, { day: 1, account: 'Joint Checking', autopay: true }, '2026-12-22');
  check('rent due: the Rent line\'s day, from the lease start to its end', p.want && p.dir === 'out' && p.feature === 'rent_due' && p.day === 1 && p.first === '2026-04-01' && p.until === '2027-03-31', J(p));
  check('…titled by the home; Amount, Paid to, Paid through, From and the lease in the description',
    p.title === '🏠 Rent due · Our Home' && p.description.split('\n').slice(0, 5).join('|') === 'Amount: $3,500|Paid to: Pat Landlord|Paid through: TurboRent|From: Joint Checking · autopay|Lease: Maple Flat Lease (Apr 1, 2026 – Mar 31, 2027)', J(p.description));
  check('Paid to: the home\'s Landlord in People wins over the lease\'s counterparty', /\nPaid to: Sam Owner\n/.test(c.hrPlan_(MAIN, LEASE, null, '2026-12-22', 'Sam Owner').description));
  const bare = c.hrPlan_(MAIN, Object.assign({}, LEASE, { counterparty: '', paidThrough: '' }), null, '2026-12-22').description;
  check('no one and no way set: those lines are left out, not blank', !/Paid to|Paid through|From:/.test(bare) && /^Amount: \$3,500\nLease: /.test(bare), J(bare));
  check('a new Paid through changes what it\'s made from', p.sig !== c.hrPlan_(MAIN, Object.assign({}, LEASE, { paidThrough: 'Zelle' }), { day: 1, account: 'Joint Checking', autopay: true }, '2026-12-22').sig);
  check('Paid through as saved: Not set clears it, a way is kept', c.hrPaidValue_('Not set') === '' && c.hrPaidValue_(' Zelle ') === 'Zelle' && c.hrPaidValue_('') === '');
  const q = c.hrPlan_(RENTAL, TENANT, { day: 1, account: 'Joint Checking', autopay: true }, '2026-12-22');
  check('rent in: the lease start\'s day (not your Rent line), the tenant named', q.want && q.dir === 'in' && q.feature === 'rent_in' && q.day === 15 && q.first === '2026-09-15' && q.title === '🏠 Rent in · Elm St duplex'
    && /^Amount: \$1,850\nPaid by: J\. Tenant\nLease: /.test(q.description), J(q.description));
  check('no Rent line: the lease start\'s day', c.hrPlan_(MAIN, Object.assign({}, LEASE, { start: '2026-04-05' }), null, '2026-12-22').day === 5);
  const dd = c.hrPlan_(MAIN, Object.assign({}, LEASE, { rentDay: '5' }), { day: 1, account: 'Joint Checking', autopay: true }, '2026-12-22');
  check('the lease\'s own Rent due day wins over the Rent line and the start', dd.day === 5 && dd.first === '2026-04-05' && c.hrPlan_(RENTAL, Object.assign({}, TENANT, { rentDay: '1' }), null, '2026-12-22').day === 1);
  check('…it only moves the date: no due-day line in the event', !/due/i.test(dd.description), dd.description);
  check('…and a new due day rebuilds the series', dd.sig !== c.hrPlan_(MAIN, LEASE, { day: 1, account: 'Joint Checking', autopay: true }, '2026-12-22').sig);
  check('Rent due day as saved: 1–28, else not set', c.hrDayValue_('5') === 5 && c.hrDayValue_('22nd') === 22 && c.hrDayValue_(28) === 28 && c.hrDayValue_('Not set') === 0 && c.hrDayValue_('31') === 0 && c.hrDayValue_('') === 0);
  check('a day past the 28th is moved to the 28th (every month has one)', c.hrPlan_(MAIN, Object.assign({}, LEASE, { start: '2026-04-30' }), null, '2026-12-22').day === 28);
  check('the first rent day is the next one on or after the start', c.hrPlan_(MAIN, Object.assign({}, LEASE, { start: '2026-04-10' }), { day: 1 }, '2026-12-22').first === '2026-05-01');
  const why = l => c.hrPlan_(MAIN, Object.assign({}, LEASE, l), null, '2026-12-22');
  check('nothing without a cost, a start or an end date', !why({ cost: '' }).want && /monthly cost/.test(why({ cost: '' }).why) && !why({ end: '' }).want && /end date/.test(why({ end: '' }).why) && !why({ start: '' }).want);
  check('nothing for an owned home, or with no lease', !c.hrPlan_({ kind: 'main', how: 'Own' }, LEASE, null, '2026-12-22').want && !c.hrPlan_(MAIN, null, null, '2026-12-22').want);
  check('a renewal (new end date) or a new amount changes what it\'s made from', p.sig !== c.hrPlan_(MAIN, Object.assign({}, LEASE, { end: '2028-03-31' }), { day: 1, account: 'Joint Checking', autopay: true }, '2026-12-22').sig
    && p.sig !== c.hrPlan_(MAIN, Object.assign({}, LEASE, { cost: 3650 }), { day: 1, account: 'Joint Checking', autopay: true }, '2026-12-22').sig);
  check('the words', c.hrWords_({ did: 'added', dir: 'out', calendar: 'Bills', until: '2027-03-31', cost: 3500, day: 1 }) === 'Rent due added to Bills through Mar 31, 2027: $3,500 on the 1st.'
    && c.hrWords_({ did: 'updated', dir: 'in', calendar: 'Bills', until: '2027-08-31', cost: 1850, day: 22 }) === 'Rent in updated on Bills through Aug 31, 2027: $1,850 on the 22nd.'
    && c.hrWords_({ did: 'skipped', why: 'the lease has no end date' }) === 'Rent isn’t on the calendar: the lease has no end date.' && c.hrWords_({ did: 'kept' }) === '');
}

console.log('\nthe sync');
{
  const bills = fakeCal('Bills');
  let homes = [MAIN, RENTAL], contracts = [LEASE, TENANT];
  const c = ctx({ homes: () => homes, contracts: () => contracts, cals: [bills], billSchedule: RENT_LINE,
    links: [{ home: 'HM-1', personId: 'P1', role: 'Landlord' }, { home: 'HM-2', personId: 'P2', role: 'Tenant' }, { home: 'HM-1', personId: 'P3', role: 'Caretaker' }],
    book: { P1: { name: 'Sam Owner' }, P2: { name: 'Robin Renter' }, P3: { name: 'Lee Helper' } } });
  let r = c.hrSync_();
  check('first run: one series per lease, on Bills', r.ok && bills.made.length === 2 && r.results.every(x => x.did === 'added'), J(r));
  const due = bills.made[0], inn = bills.made[1];
  check('rent due: all day, monthly on the 1st until the lease end, VERA\'s mark and color', due.title === '✦ 🏠 Rent due · Our Home' && due.rec.kind === 'monthly' && J(due.rec.days) === '[1]'
    && due.rec.untilDate.toISOString().slice(0, 10) === '2027-03-31' && due.color === '6' && /Added by VERA\.$/.test(due.opts.description) && new Date(due.day).getDate() === 1, J({ t: due.title, c: due.color }));
  check('rent in: its own color, on the lease start\'s day', inn.title === '✦ 🏠 Rent in · Elm St duplex' && inn.color === '10' && J(inn.rec.days) === '[15]');
  check('the names come from the home\'s People: Paid to the Landlord, Paid by the Tenant', /\nPaid to: Sam Owner\n/.test(due.opts.description) && /\nPaid by: Robin Renter\n/.test(inn.opts.description) && !/Lee Helper/.test(due.opts.description), due.opts.description);
  r = c.hrSync_();
  check('second run: nothing new', bills.made.length === 2 && r.results.every(x => x.did === 'kept'), J(r.results));
  check('the homes route sees both', J(c.hrByHome_()['HM-1']) === J({ dir: 'out', day: 1, until: '2027-03-31', cost: 3500, calendar: 'Bills' }) && c.hrByHome_()['HM-2'].dir === 'in');
  contracts = [Object.assign({}, LEASE, { end: '2028-03-31' }), TENANT];
  r = c.hrSync_();
  check('renewed (new end date): the old series goes, a new one runs to the new end from the lease start', bills.dropped.indexOf(due.id) !== -1 && bills.made.length === 3
    && bills.made[2].rec.untilDate.toISOString().slice(0, 10) === '2028-03-31' && new Date(bills.made[2].day).getMonth() === 3 && r.results.find(x => x.lease === 'con_1').did === 'updated');
  check('…and says so on save', c.hrSyncFor_('con_1') === '' && (contracts = [Object.assign({}, LEASE, { end: '2028-03-31', cost: 3650 }), TENANT], c.hrSyncFor_('con_1') === 'Rent due updated on Bills through Mar 31, 2028: $3,650 on the 1st.'));
  const before = bills.made.length;
  bills.made[bills.made.length - 1].deleteEventSeries();   // deleted by hand on the calendar
  c.hrSync_();
  check('a series deleted by hand is put back', bills.made.length === before + 1);
  contracts = [Object.assign({}, LEASE, { end: '2028-03-31', cost: 3650 }), Object.assign({}, TENANT, { home: '' })];
  r = c.hrSync_();
  check('a lease unlinked from its home: its series stops after today, the past months stay', bills.ended.some(e => e.id === inn.id && e.until.toISOString().slice(0, 10) === '2026-12-22') && bills.series[inn.id] && r.results.find(x => x.lease === 'con_2').did === 'removed');
  contracts = [];
  r = c.hrSync_();
  const last = Object.keys(bills.series);
  check('a lease deleted from Contracts: its series goes (the unlinked one keeps its past months)', last.length === 1 && last[0] === inn.id && r.results.find(x => x.lease === 'con_1').did === 'removed', J(last));
  check('nothing left in VERA State', J(JSON.parse(c.__store.HOME_RENT_SERIES)) === '{}');
}
{
  const c = ctx({ homes: () => [MAIN], contracts: () => [LEASE], cals: [], cfg: { bill_calendars: '' } });
  const r = c.hrSync_();
  check('no Bills calendar set: nothing made, and why', r.ok && r.results[0].did === 'skipped' && /no Bills calendar is set/.test(r.results[0].why), J(r));
  check('the Bills calendar is the bill_calendars entry named for bills, wherever it sits', c.hrBillsName_('AE&VV - Our Joint Chaos,Ahmed ElEraky, Bills') === 'Bills' && c.hrBillsName_('Household bills, Joint') === 'Household bills' && c.hrBillsName_('Payments, Joint') === 'Payments' && c.hrBillsName_('') === '');
  const jb = fakeCal('Joint'), bb = fakeCal('Bills');
  ctx({ homes: () => [MAIN], contracts: () => [LEASE], cals: [jb, bb], cfg: { bill_calendars: 'Joint, Bills' } }).hrSync_();
  check('…so rent goes on Bills, not the first calendar listed', bb.made.length === 1 && jb.made.length === 0);
  const c2 = ctx({ homes: () => [MAIN], contracts: () => [LEASE], cals: [], cfg: { bill_calendars: 'Bils' } });
  check('…or it isn\'t found', /“Bils” wasn’t found/.test(c2.hrSync_().results[0].why));
  const bills = fakeCal('Bills');
  const c3 = ctx({ homes: () => [{ id: 'HM-9', name: 'Lakehouse', kind: 'second', how: 'Own' }], contracts: () => [Object.assign({}, LEASE, { home: 'HM-9' })], cals: [bills] });
  c3.hrSync_();
  check('an owned home: never anything', bills.made.length === 0);
  const ber = ctx({ homes: () => { throw new Error('sheet down'); }, contracts: () => [], cals: [bills] }).hrSync_();
  check('never throws', ber.ok === false && /sheet down/.test(ber.error));
}

console.log('\nJoint Chaos, as well or instead');
{
  const c0 = ctx({ homes: () => [], contracts: () => [] });
  check('Rent On as saved: Bills by default, Joint Chaos, or Both', c0.hrOnValue_('') === '' && c0.hrOnValue_('Bills') === '' && c0.hrOnValue_('joint chaos') === 'Joint Chaos' && c0.hrOnValue_('Both') === 'Both'
    && J(c0.hrTargets_('')) === '["bills"]' && J(c0.hrTargets_('Joint Chaos')) === '["joint"]' && J(c0.hrTargets_('Both')) === '["bills","joint"]');
  const bills = fakeCal('Bills'), joint = fakeCal('AE&VV - Our Joint Chaos');
  let lease = Object.assign({}, LEASE, { rentOn: 'Both' });
  const c = ctx({ homes: () => [MAIN], contracts: () => [lease], cals: [bills], joint: joint, billSchedule: RENT_LINE });
  check('Both: one series on each, and the save says it once', c.hrSyncFor_('con_1') === 'Rent due added to Bills and AE&VV - Our Joint Chaos through Mar 31, 2027: $3,500 on the 1st.' && bills.made.length === 1 && joint.made.length === 1
    && joint.made[0].title === bills.made[0].title && joint.made[0].opts.description === bills.made[0].opts.description);
  check('…the home card says both', c.hrByHome_()['HM-1'].calendar === 'Bills and AE&VV - Our Joint Chaos', J(c.hrByHome_()));
  c.hrSync_();
  check('…and a second run keeps both', bills.made.length === 1 && joint.made.length === 1);
  lease = Object.assign({}, LEASE, { rentOn: 'Joint Chaos' });
  const said = c.hrSyncFor_('con_1');
  check('switched to Joint Chaos only: gone from Bills (past months too), kept on Joint Chaos', bills.dropped.length === 1 && Object.keys(bills.series).length === 0 && Object.keys(joint.series).length === 1 && said === 'Rent days taken off Bills.', said);
  lease = Object.assign({}, LEASE, { rentOn: 'Bills', end: '2028-03-31' });
  c.hrSync_();
  check('back to Bills with a renewal: on Bills to the new end, off Joint Chaos', Object.keys(joint.series).length === 0 && Object.keys(bills.series).length === 1 && bills.made[1].rec.untilDate.toISOString().slice(0, 10) === '2028-03-31');
  const c2 = ctx({ homes: () => [MAIN], contracts: () => [Object.assign({}, LEASE, { rentOn: 'Joint Chaos' })], cals: [bills], joint: null });
  const r2 = c2.hrSync_();
  check('no Joint Chaos calendar: nothing made there, and why', r2.results.some(x => x.target === 'joint' && x.did === 'skipped' && /Joint Chaos calendar wasn’t found/.test(x.why)), J(r2.results));
}

console.log('\nwiring');
{
  const NB = read('Neighborhood.js'), HM = read('Homes.js'), WA = read('WebApp.js');
  check('two colors in Settings › Calendars', /\{ k: 'rent_due', l: 'Rent due \(Bills\)', d: '6' \}, \{ k: 'rent_in', l: 'Rent in \(Bills\)', d: '10' \}/.test(NB));
  check('an all-day series when given a day', /var ser = o\.day \? cal\.createAllDayEventSeries\(title, o\.day, o\.recurrence, opts\)/.test(NB));
  check('nightly, from the homes check', /function hmCheckHomes_\(\) \{\n\s*try \{ if \(typeof hrSync_ === 'function'\) hrSync_\(\);/.test(HM));
  check('linking a lease to a home says what happened to its rent days', /res\.rent = hrSyncFor_\(id\)/.test(HM));
  check('adding, editing, renewing or cancelling a contract does too', (WA.match(/rent: typeof hrSyncFor_ === 'function' \? hrSyncFor_\(id\) : ''/g) || []).length === 3);
  check('the lease cost and Paid Through are read', /notice: hmText_\(r\[7\]\), cost: r\[8\],/.test(HM) && /paidThrough: paid \? hmText_\(r\[paid - 1\]\) : ''/.test(HM));
  check('adding or editing a contract saves Paid Through and Rent On', (WA.match(/if \(p\.paidThrough !== undefined && typeof hrSetPaid_ === 'function'\) hrSetPaid_\(sheet, /g) || []).length === 2
    && (WA.match(/if \(p\.rentOn !== undefined && typeof hrSetOn_ === 'function'\) hrSetOn_\(sheet, /g) || []).length === 2 && /rentOn: on \? hmText_\(r\[on - 1\]\) : ''/.test(HM)
    && (WA.match(/if \(p\.rentDay !== undefined && typeof hrSetDay_ === 'function'\) hrSetDay_\(sheet, /g) || []).length === 2 && /rentDay: dd \? hmText_\(r\[dd - 1\]\) : ''/.test(HM));
  check('the Bills list shows a rent day once, even on two listed calendars', /if \(veraRentDue\) \{ var rk = 'rent\|' \+ titleLow \+ '\|' \+ Utilities\.formatDate\(ev\.getStartTime\(\), tz, 'yyyy-MM-dd'\); if \(seen\[rk\]\) return; seen\[rk\] = true; \}/.test(WA));
  const CO = read('Co' + 'de.js');
  check('the Contracts list returns both picks for the form', /paidThrough:  paidCol \? String\(row\[paidCol - 1\] \|\| ''\)\.trim\(\) : '',/.test(CO) && /rentOn:       onCol \? String\(row\[onCol - 1\] \|\| ''\)\.trim\(\) : '',/.test(CO) && /rentDay:      dayCol \? String\(row\[dayCol - 1\] \|\| ''\)\.trim\(\) : '',/.test(CO));
  check('the Bills list leaves out Rent in, and reads Rent due as paid from the Rent line', /if \(\/\^✦\\s\*🏠 rent in\\b\/\.test\(titleLow\)\) return;/.test(WA) && /\(veraRentDue && paidMap\['rent'\]\)/.test(WA));
}

console.log('\nthe screens');
{
  const app = read('docs/app.js'), lite = read('docs/dashboard-lite.html');
  const one = (src) => { const at = src.indexOf('function hmRentText_('); return at === -1 ? '' : src.slice(at, src.indexOf('\n', at)); };
  const fn = one(app);
  check('one card line, word for word in both dashboards', fn && fn === one(lite));
  const s = vm.createContext({ Number, String });
  vm.runInContext('function hmDay_(d){var M=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"],p=d.split("-");return M[+p[1]-1]+" "+(+p[2])+", "+p[0];}' + fn, s);
  check('the line reads as in the mockup', s.hmRentText_({ dir: 'out', day: 1, until: '2027-03-31', cost: 3500, calendar: 'Bills' }) === '🏠 Rent due on Bills · $3,500 on the 1st · through Mar 31, 2027'
    && s.hmRentText_({ dir: 'in', day: 22, until: '2027-08-31', cost: 1850, calendar: 'Bills' }) === '🏠 Rent in on Bills · $1,850 on the 22nd · through Aug 31, 2027', s.hmRentText_({ dir: 'out', day: 1, until: '2027-03-31', cost: 3500, calendar: 'Bills' }));
  [['full', app], ['lite', lite]].forEach(([n, src]) => {
    check(n + ': the home card and overview show it', /x\.rent\?h\('span',\{key:'r',className:'hm-rent'/.test(src) && /hm\.rent\?\['Rent',hmRentText_\(hm\.rent\)/.test(src));
    check(n + ': linking and unlinking a lease say what happened', /flash\('Linked '\+c\.name\+'\.'\+\(r&&r\.rent\?' '\+r\.rent:''\)\)/.test(src) && /flash\('Unlinked '\+c\.name\+'\.'\+\(r&&r\.rent\?' '\+r\.rent:''\)\)/.test(src));
  });
  check('full: a Housing contract\'s form has Rent paid through and Rent days on, starting from what\'s saved', /\/housing\/i\.test\(form\.category\|\|''\)&&React\.createElement\('div',\{key:'rent',className:'ct-rent'/.test(app)
    && /field\('Rent paid through','paidThrough','select',CT_PAID_WAYS_/.test(app) && /field\('Rent days on','rentOn','select',CT_RENT_ON_\)/.test(app)
    && /paidThrough:contract\.paidThrough\|\|'Not set',rentOn:contract\.rentOn\|\|'Bills'/.test(app) && /var CT_PAID_WAYS_=\['Not set','TurboRent','Zelle','Check','Cash','Bank transfer','Other'\];/.test(app)
    && /var CT_RENT_ON_=\['Bills','Joint Chaos','Both'\];/.test(app)
    && /field\('Rent due on \(day of the month\)','rentDay','select',CT_RENT_DAYS_\)/.test(app) && /rentDay:contract\.rentDay\?String\(contract\.rentDay\):'Not set'/.test(app)
    && /var CT_RENT_DAYS_=\['Not set'\]\.concat\(Array\.from\(\{length:28\}/.test(app));
  check('full: saving, renewing or cancelling a contract says what happened to the rent days',
    /setMsg\(\(f\.id\?'Saved ':'Added '\)\+\(f\.name\|\|'the contract'\)\+'\.'\+\(r&&r\.rent\?' '\+r\.rent:''\)\)/.test(app) && /setMsg\('Renewed '\+c\.name\+'\.'\+\(r&&r\.rent/.test(app) && /setMsg\('Marked '\+c\.name\+' as cancelled\.'\+\(r&&r\.rent/.test(app));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
