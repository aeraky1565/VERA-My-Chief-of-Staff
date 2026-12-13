// Household › Homes (Homes.js, #271 part 1): holidays and pickup days, the nights a trash schedule
// needs, Tasks made by hand found and linked, the holiday rule and Skip while away on the next Task,
// homes (one main; the old main kept as a past home; the main's address and city written through to
// Config), People and Contracts linked not copied, the first home from what VERA knows, the lease-end
// question, what Victoria sees, the routes and the nightly step. Every name and figure is invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const HM = read('Homes.js'), WEB = read('WebApp.js'), CODE = read('Code.js'), TI = read('TripIdeas.js'), NR = read('NightlyRunner.js'), PJ = read('Projects.js');

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
function extractFn(src, name) {
  const start = src.indexOf('function ' + name + '(');
  if (start === -1) throw new Error('not found: ' + name);
  let depth = 0;
  for (let j = src.indexOf('{', start); j < src.length; j++) { if (src[j] === '{') depth++; else if (src[j] === '}' && --depth === 0) return src.slice(start, j + 1); }
  throw new Error('unbalanced: ' + name);
}
const TASKH = ['ID', 'Task', 'Added Date', 'Due Date', 'Status', 'Recurring', 'Notes', 'Flagged', 'Completed'];
const CONTRACTH = ['ID', 'Name', 'Category', 'Counterparty', 'Start Date', 'End Date', 'Auto-Renews', 'Notice Period Days', 'Monthly Cost', 'Status', 'Document Link', 'Notes'];
const STORE = {
  Tasks: [TASKH,
    ['T1', 'Take Out Trash', '2026-06-02', '2026-12-13', 'Open', 'Every Sunday', '', '', ''],
    ['T2', 'Take Out Recycling', '2026-06-02', '2026-12-15', 'Open', 'Every Tuesday', '', '', ''],
    ['T3', 'Take Out Trash', '2026-06-02', '2026-12-16', 'Open', 'Every Wednesday', '', '', ''],
    ['T4', 'Take Out Trash', '2026-06-02', '2026-11-29', 'Done', 'Every Sunday', '', '', '2026-11-30'],
    ['T5', 'Water Plants', '2026-06-02', '2026-12-15', 'Open', 'Weekly', '', '', '']],
  Contracts: [CONTRACTH, ['C1', 'Townhome Lease', '', 'Pat & Sam Lee', '2026-04-01', '2027-03-31', 'No', '90', '3500', 'Active', '', ''],
    ['C2', 'Renters Insurance', 'Insurance', 'Acme', '2026-04-01', '2027-04-01', 'No', '60', '12', 'Active', '', '']],
  HouseholdInfo: [['Section', 'Subsection', 'Label', 'Value', 'Notes', 'LastUpdated', 'Private', 'Emergency'],
    ['Home Base', '', 'Address', '12 Elm Ct', '', '2026-04-01', 'No', 'No'], ['Internet', '', 'Wi-Fi password', 'elm-pass', '', '2026-04-01', 'Yes', 'No'],
    ['Emergency contacts', '', 'Name', 'Sam Lee 555-0110', '', '2026-04-01', 'No', 'Yes'], ['Shut-offs', '', 'Water shut-off', 'Closet', '', '2026-04-01', 'No', 'No']],
  Projects: [['Project ID', 'Project Name', 'Task', 'Status', 'Priority', 'Due Date', 'Notes', 'Owner', 'Completed On', 'Target Date', 'Phase', 'Sequence', 'Context', 'Days Before', 'Waiting On']],
};
let TODAY = '2026-12-10', OWNER = true, AWAY = { on: false };
const CONFIG = { home_address: 'Little River Run Drive, Annandale, VA 22003', nb_trash_holiday_rule: 'skip', nb_trash_holidays: 'New Year’s Day, July 4, Labor Day, Thanksgiving, Christmas' }, CONFIG_SET = {};
function fakeSheet(name) {
  const grid = STORE[name];
  return { getName: () => name, getLastRow: () => grid.length, getLastColumn: () => Math.max(...grid.map(r => r.length)), getMaxColumns: () => 30,
    getRange: (r, c, nr, nc) => ({
      getValues: () => Array.from({ length: nr || 1 }, (_, i) => Array.from({ length: nc || 1 }, (_, j) => ((grid[r - 1 + i] || [])[c - 1 + j]) ?? '')),
      getValue: () => ((grid[r - 1] || [])[c - 1]) ?? '',
      setValues: v => { v.forEach((row, i) => row.forEach((x, j) => { while (grid.length < r + i) grid.push([]); grid[r - 1 + i][c - 1 + j] = x; })); return this; },
      setValue: x => { while (grid.length < r) grid.push([]); grid[r - 1][c - 1] = x; },
      setNumberFormat() { return this; }, setFontWeight() { return this; }, setBackground() { return this; }, setFontColor() { return this; } }),
    appendRow: row => { grid.push(row.slice()); }, deleteRow: r => { grid.splice(r - 1, 1); }, setFrozenRows() {} };
}
const ss = { getSheetByName: n => STORE[n] ? fakeSheet(n) : null, insertSheet: n => { STORE[n] = []; return fakeSheet(n); } };
const S = {
  getSpreadsheet: () => ss, TABS: { TASKS: 'Tasks', CONTRACTS: 'Contracts', HOUSEHOLD_INFO: 'HouseholdInfo', PROJECTS: 'Projects' }, TASK_HEADERS: TASKH, CONTRACT_HEADERS: CONTRACTH,
  PROJECT_HEADERS: STORE.Projects[0], formatDateVal_: v => String(v == null ? '' : v),
  getHouseholdInfoData_: () => { const secs = []; STORE.HouseholdInfo.slice(1).forEach(r => { let s = secs.find(x => x.section === r[0]); if (!s) secs.push(s = { section: r[0], subsections: [{ subsection: '', rows: [] }] }); s.subsections[0].rows.push({ label: r[2], value: r[3], private: r[6] === 'Yes' }); }); return { sections: secs }; },
  Session: { getScriptTimeZone: () => 'UTC' }, Utilities: { getUuid: () => String(Math.random()).slice(2, 10) + '-x', formatDate: () => TODAY },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }, Logger: { log() {} },
  veraLocked_: fn => fn(), taskNextId_: (sh, key) => 'TASK-' + key + '-' + String(STORE.Tasks.length).padStart(2, '0'),
  getConfigValues: () => CONFIG, setConfigRow_: (k, v) => { CONFIG_SET[k] = v; return true; }, awayStatus_: () => AWAY,
  webGetAddressBook_: () => ({ people: [{ id: 'P1', name: 'Pat Lee', phone: '555-0101', email: 'pat@example.test' }, { id: 'P2', name: 'Kim Diaz', phone: '555-0102' }] }),
};
Object.defineProperty(S, '_veraWho_', { get: () => ({ owner: OWNER }) });
vm.createContext(S);
vm.runInContext(extractFn(CODE, 'ensureSheet'), S);
['tiSchema_', 'tiRows_', 'tiRowOf_', 'tiMintId_', 'tiLocked_'].forEach(n => vm.runInContext(extractFn(TI, n), S));
vm.runInContext(HM, S);
['normalizeProjectOwner_', 'ensureProjectsSchema_', 'createProject_', 'projDateStr_', 'projBeforeVal_', 'projShiftDate_', 'projRedate_'].forEach(n => vm.runInContext(extractFn(PJ, n), S));
(a => vm.runInContext(PJ.slice(a, PJ.indexOf('};', a) + 2), S))(PJ.indexOf('var PROJ_COL = {'));
(a => vm.runInContext(PJ.slice(a, PJ.indexOf(';', a) + 1), S))(PJ.indexOf('var PROJECT_OWNERS_ ='));
const run = (expr, vars) => { Object.assign(S, vars || {}); return vm.runInContext(expr, S); };

console.log('\nholidays and pickup days');
check('holidays by year: Labor Day 2027 is Sep 6, Thanksgiving Nov 25, Memorial Day May 31, MLK Jan 18', J(['Labor Day', 'Thanksgiving', 'Memorial Day', 'MLK Day', 'Christmas', 'New Year’s Day'].map(n => run('hmHolidayDate_(N, 2027)', { N: n }))) === '["2027-09-06","2027-11-25","2027-05-31","2027-01-18","2027-12-25","2027-01-01"]');
check('a holiday list keeps only the ones VERA knows', J(run('hmHolidayList_(X)', { X: 'New Year’s Day, July 4, Groundhog Day; Christmas' })) === '["New Year’s Day","July 4","Christmas"]');
check('pickup days from a cell', J(run('hmDays_("Mon & Thursday")')) === '[1,4]' && J(run('hmDays_("")')) === '[]');
check('the city from an address (for the weather and the weekend planner)', run('hmCity_("Little River Run Drive, Annandale, VA 22003")') === 'Annandale, VA' && run('hmCity_("12 Main St")') === '');

console.log('\nthe nights a schedule needs');
const N = run('hmTrashNights_("H1", S1)', { S1: [{ stream: 'Trash', days: [1, 4] }, { stream: 'Recycling', days: [3] }] });
check('trash Mon & Thu and recycling Wed → Tasks on Sun, Tue and Wed nights, recurring weekly, tagged', J(N.map(n => [n.recurring, n.text, n.tag])) === J([
  ['Every Sunday', 'Take the trash out · for Mon pickup', 'VERA home trash:H1|Sun'], ['Every Tuesday', 'Take the recycling out · for Wed pickup', 'VERA home trash:H1|Tue'], ['Every Wednesday', 'Take the trash out · for Thu pickup', 'VERA home trash:H1|Wed']]), J(N));
check('same-night pickups share one Task', J(run('hmTrashNights_("H1", S1)', { S1: [{ stream: 'Trash', days: [1] }, { stream: 'Recycling', days: [1] }] }).map(n => n.text)) === '["Take the trash + recycling out · for Mon pickup"]');
check('a weekly Task that isn’t about trash isn’t found', run('hmTrashFound_("H1", N, R)', { N: N, R: [['T6', 'Call Mom', '', '2026-12-13', 'Open', 'Every Sunday', '', '', '']] }).length === 0);
check('the open trash Tasks made by hand are found, one per night; done ones, other Tasks and other nights aren’t', J(run('hmTrashFound_("H1", N, R)', { N: N, R: STORE.Tasks.slice(1) }).map(f => f.id + ':' + f.night)) === '["T1:0","T2:2","T3:3"]');

console.log('\nthe holiday rule and Skip while away');
const H = ['Labor Day', 'Christmas']; S.H = H;
check('skipped: the night before Labor Day has no Task: the next one is a week on', run('hmTrashNextDue_("2027-09-05", "skip", H, {on:false}, false)') === '2027-09-12');
check('a day later: the Task moves a day', run('hmTrashNextDue_("2027-09-05", "shift", H, {on:false}, false)') === '2027-09-06');
check('no change, and an ordinary week, stay put', run('hmTrashNextDue_("2027-09-05", "none", H, {on:false}, false)') === '2027-09-05' && run('hmTrashNextDue_("2027-09-12", "skip", H, {on:false}, false)') === '2027-09-12');
check('a holiday not on the home’s list changes nothing', run('hmTrashNextDue_("2027-05-30", "skip", H, {on:false}, false)') === '2027-05-30');
check('Skip while away: nights before Away mode ends are skipped; off, they aren’t', run('hmTrashNextDue_("2026-12-27", "skip", H, {on:true, until:"2027-01-02"}, true)') === '2027-01-03' && run('hmTrashNextDue_("2026-12-27", "skip", H, {on:true, until:"2027-01-02"}, false)') === '2026-12-27');
check('completing a home’s trash Task applies its rules to the next one', /var homeTrash = typeof hmTrashAdjust_ === 'function' && notes\.indexOf\('VERA home trash:'\) !== -1;/.test(WEB) && /if \(homeTrash\) \{ try \{ nextDateStr = hmTrashAdjust_\(notes, nextDateStr\);/.test(WEB));

console.log('\nthe first home, from what VERA knows');
let d = run('webGetHomes_()');
check('no homes yet: VERA suggests the address, the lease and the trash days from your Tasks, and the HOA’s holiday rule', d.homes.length === 0 && d.suggest.address === CONFIG.home_address && d.suggest.lease.id === 'C1'
  && J(d.suggest.streams) === J([{ stream: 'Trash', days: 'Mon, Thu' }, { stream: 'Recycling', days: 'Wed' }]) && d.suggest.rule === 'skip' && d.suggest.holidays.length === 5, J(d.suggest));
const before = STORE.Tasks.length;
let r = run('webHomeSetup_(B)', { B: { name: 'Our townhouse', nickname: 'The Mews', how: 'Renting', address: CONFIG.home_address, since: '2026-04-01', leaseId: 'C1', streams: [{ stream: 'Trash', days: [1, 4] }, { stream: 'Recycling', days: [3] }], rule: 'skip', holidays: H, link: true } });
check('setting it up links the 3 Tasks you made and makes none', r.ok && r.linked === 3 && r.made === 0 && STORE.Tasks.length === before, J(r));
check('…each linked Task keeps its words and history, with the tag added to its notes', /^VERA home trash:HM-\w+\|Sun \(from Household › Homes › Trash\)$/.test(STORE.Tasks[1][6]) && STORE.Tasks[1][1] === 'Take Out Trash' && STORE.Tasks[4][6] === '', J(STORE.Tasks[1]));
check('…the main residence’s address and city go to Config home_address, weather_location and weekend_planner_home_city', CONFIG_SET.home_address === CONFIG.home_address && CONFIG_SET.weather_location === 'Annandale, VA' && CONFIG_SET.weekend_planner_home_city === 'Annandale, VA');
check('…the lease is linked to it (a Home column added to Contracts)', STORE.Contracts[0].indexOf('Home') === 12 && STORE.Contracts[1][12] === r.id);
check('…and a second setup is refused', /already a home/.test(run('webHomeSetup_({}).error')));
const H1 = r.id;
d = run('webGetHomes_()');
let me = d.homes[0];
check('the profile: main, nickname, the lease, the schedule, the 3 linked Tasks, nothing left to find', me.kind === 'main' && me.nickname === 'The Mews' && me.lease.name === 'Townhome Lease' && me.trash.rule === 'skip' && me.linked.length === 3 && me.found.length === 0 && !d.suggest, J(me));

console.log('\nthe schedule and its Tasks');
r = run('webHomeTrashSave_(B)', { B: { home: H1, streams: [{ stream: 'Trash', days: [1, 4] }, { stream: 'Recycling', days: [3] }, { stream: 'Yard waste', days: [5] }], binsOut: '8 PM', rule: 'skip', holidays: H, skipAway: true } });
const yard = STORE.Tasks[STORE.Tasks.length - 1];
check('adding yard waste on Friday makes one Task for Thursday night, recurring, due the next Thursday, tagged', r.ok && r.made === 1 && r.ended === 0 && yard[1] === 'Take the yard waste out · for Fri pickup · bins out 8 PM' && yard[5] === 'Every Thursday' && yard[3] === '2026-12-10' && yard[6].indexOf('VERA home trash:' + H1 + '|Thu') === 0, J(yard));
r = run('webHomeTrashSave_(B)', { B: { home: H1, streams: [{ stream: 'Trash', days: [1, 4] }, { stream: 'Recycling', days: [3] }], binsOut: '8 PM', rule: 'skip', holidays: H } });
check('dropping it removes that open Task (done history stays)', r.made === 0 && r.ended === 1 && !STORE.Tasks.some(t => /Thu \(from/.test(t[6]) && t[4] === 'Open'));
STORE.Tasks.push(['T7', 'Yard waste to the curb', '2026-06-02', '2026-12-17', 'Open', 'Every Thursday', '', '', '']);
r = run('webHomeTrashSave_(B)', { B: { home: H1, streams: [{ stream: 'Trash', days: [1, 4] }, { stream: 'Recycling', days: [3] }, { stream: 'Yard waste', days: [5] }], rule: 'skip', holidays: H } });
check('a matching Task you made is offered to Link, not made again', r.made === 0 && run('webGetHomes_()').homes[0].found.map(f => f.id).join() === 'T7', J(r));
STORE.Tasks.splice(STORE.Tasks.findIndex(t => t[0] === 'T7'), 1);
check('saving again makes nothing twice', run('webHomeTrashSave_(B).made', { B: { home: H1, streams: [{ stream: 'Trash', days: [1, 4] }, { stream: 'Recycling', days: [3] }], rule: 'skip', holidays: H } }) === 0);
STORE['Home Trash'][0].push('Category', 'Instructions');
STORE['Home Trash'].forEach(r => { if (r[0] === H1 && r[1] !== '*') { r[7] = 'Bin ' + r[1]; r[8] = 'Lid closed (' + r[1] + ')'; } else if (r[0] === H1) { r[7] = ''; r[8] = 'Bins by the curb'; } });
run('webHomeTrashSave_(B)', { B: { home: H1, streams: [{ stream: 'Trash', days: [1, 4] }, { stream: 'Recycling', days: [3] }, { stream: 'Yard waste', days: [5] }], rule: 'skip', holidays: H } });
const tr = s => STORE['Home Trash'].find(r => r[0] === H1 && r[1] === s) || [];
check('a trash save keeps the columns you added (Category, Instructions) on each stream; a new stream gets blanks', tr('Trash')[7] === 'Bin Trash' && tr('Trash')[8] === 'Lid closed (Trash)' && tr('Recycling')[8] === 'Lid closed (Recycling)'
  && tr('*')[8] === 'Bins by the curb' && tr('Yard waste')[7] === '' && tr('Yard waste')[8] === '', J(STORE['Home Trash']));
run('webHomeTrashSave_(B)', { B: { home: H1, streams: [{ stream: 'Trash', days: [1, 4] }, { stream: 'Recycling', days: [3] }], rule: 'skip', holidays: H } });
check('only known streams, weekdays 0–6 and known holidays are kept', (x => J(x.trash.streams) === J([{ stream: 'Trash', days: [1, 4] }, { stream: 'Recycling', days: [3] }]) && J(x.trash.holidays) === J(H))(run('webGetHomes_()').homes[0]));
check('the next Task’s date reads the home’s rules (a linked Task, the night before Labor Day)', run('hmTrashAdjust_(N, "2027-09-05")', { N: 'VERA home trash:' + H1 + '|Sun (from Household › Homes › Trash)' }) === '2027-09-12' && run('hmTrashAdjust_("Water", "2027-09-05")') === '2027-09-05');

console.log('\nmore homes');
r = run('webHomeSave_(B)', { B: { name: 'Beach house', nickname: 'The Salty Dune', kind: 'second', how: 'Own', address: '9 Dune Way, Nags Head, NC', victoria: 'true', weather: 'true' } });
const H2 = r.id;
check('a second home saves; a second main is refused; no name, an odd kind or a formula-like name are refused', r.ok && /already a main residence/.test(run('webHomeSave_(B).error', { B: { name: 'X', kind: 'main' } }))
  && /Give the home a name/.test(run('webHomeSave_({}).error')) && /what kind/.test(run('webHomeSave_(B).error', { B: { name: 'X', kind: 'castle' } })) && /can’t start with/.test(run('webHomeSave_(B).error', { B: { name: '=X' } })));
check('a second home’s trash is kept for reference: no Tasks', run('webHomeTrashSave_(B).made', { B: { home: H2, streams: [{ stream: 'Trash', days: [2] }] } }) === 0 && !STORE.Tasks.some(t => t[6].indexOf(H2) !== -1));
check('a person from People links with a role (not copied); an unknown one is refused; unlink', run('webHomePerson_(B).ok', { B: { home: H1, personId: 'P1', role: 'Landlord' } }) === true
  && /isn’t in People/.test(run('webHomePerson_(B).error', { B: { home: H1, personId: 'P9' } })) && (x => x.people[0].name === 'Pat Lee' && x.people[0].phone === '555-0101' && x.people[0].role === 'Landlord')(run('webGetHomes_()').homes.filter(h => h.id === H1)[0])
  && run('webHomePerson_(B).removed', { B: { home: H1, personId: 'P1', remove: true } }) === true && run('webGetHomes_()').homes.filter(h => h.id === H1)[0].people.length === 0);
run('webHomePerson_(B)', { B: { home: H1, personId: 'P1', role: 'Landlord' } });
check('a contract links to a home and unlinks', run('webHomeContract_(B).ok', { B: { id: 'C2', home: H1 } }) === true && run('webGetHomes_()').homes.filter(h => h.id === H1)[0].contracts.length === 2 && run('webHomeContract_(B).ok', { B: { id: 'C2', home: '' } }) === true && STORE.Contracts[2][12] === '');
check('a home with people or contracts linked can’t be removed; one without can', /Unlink them first/.test(run('webHomeDelete_(B).error', { B: { id: H1 } })) && run('webHomeDelete_(B).ok', { B: { id: H2 } }) === true && !STORE['Home Trash'].some(r => r[0] === H2));
r = run('webHomeSave_(B)', { B: { name: 'New place', kind: 'buying', address: '4 Oak Ct, Fairfax, VA 22030' } });
run('webHomeMakeMain_(B)', { B: { id: r.id, since: '2027-04-01' } });
d = run('webGetHomes_()');
check('making another home the main: the old one becomes a past home (kept, until the day before); settings follow the new one', (o => o.kind === 'past' && o.until === '2027-03-31')(d.homes.filter(h => h.id === H1)[0]) && (n => n.kind === 'main' && n.since === '2027-04-01' && n.victoria)(d.homes.filter(h => h.id === r.id)[0]) && CONFIG_SET.weather_location === 'Fairfax, VA');
run('webHomeMakeMain_(B)', { B: { id: H1 } });
run('webHomeSave_(B)', { B: { id: r.id, name: 'New place', kind: 'buying', address: '4 Oak Ct, Fairfax, VA 22030' } });

console.log('\na cheat sheet per home');
const OAK = run('webHomeSave_(B)', { B: { name: 'Oak Street', kind: 'rental', how: 'Own, rented out', address: '7 Oak St, Richmond, VA' } }).id;
let hs = run('webGetHomeSheet_(E)', { E: { parameter: { home: OAK } } });
check('a new rental starts from the rental template (written for the tenant); nothing saved yet', hs.ok && !hs.main && hs.started === false && hs.rows.length === 0
  && J([...new Set(hs.template.map(r => r.section))]) === J(['Management office', 'How to report a repair', 'House rules', 'Shut-offs', 'Nearby Help']) && hs.template.find(r => r.label === 'Poison Control').value === '1-800-222-1222', J(hs.template.map(r => r.section)));
check('templates: a second home has check-in, house rules, caretaker and the season; door codes start private, the guest password doesn’t', (t => t.some(r => r.section === 'House rules') && t.some(r => r.section === 'Open & close for the season') && t.find(r => r.label === 'Door code').private === true && t.find(r => r.label === 'Guest Wi-Fi password').private === false)(run('hmTemplateRows_("second")')));
const oakRows = hs.template.map(r => Object.assign({}, r, r.label === 'Office' ? { value: 'Keystone PM 555-0400' } : {}));
r = run('webHomeSheetSave_(B)', { B: { home: OAK, rows: oakRows } });
check('saving keeps every line, empty ones too (they print as blank space)', r.ok && r.lines === oakRows.length && run('webGetHomeSheet_(E)', { E: { parameter: { home: OAK } } }).rows.find(x => x.label === 'Office').value === 'Keystone PM 555-0400' && run('webGetHomeSheet_(E).started', { E: { parameter: { home: OAK } } }) === true);
check('a formula-like line is refused; the main residence’s sheet is edited in the Household cheat sheet', /can’t start with/.test(run('webHomeSheetSave_(B).error', { B: { home: OAK, rows: [{ section: 'X', label: '=SUM(A1)', value: '' }] } })) && /Household cheat sheet/.test(run('webHomeSheetSave_(B).error', { B: { home: H1, rows: [] } })));
hs = run('webGetHomeSheet_(E)', { E: { parameter: { home: H1 } } });
check('the main residence’s sheet is the home part of the Household cheat sheet: not the family lines', hs.main && J(hs.rows.map(x => x.label)) === J(['Address', 'Wi-Fi password', 'Water shut-off']), J(hs.rows));

console.log('\nmoving');
r = run('webHomeMoveProject_(B)', { B: { home: OAK, date: '2027-06-01' } });
const proj = STORE.Projects.slice(1).filter(x => x[0] === r.projectId);
check('Plan the move makes “Move to Oak Street” in Projects, every step dated from the move day', r.ok && r.name === 'Move to Oak Street' && proj.length === r.steps && proj.every(x => x[9] === '2027-06-01' && /^\d{4}-\d{2}-\d{2}$/.test(x[5])), J(proj[0]));
check('…with its phases: notice 60 days before, the voter registration 2 weeks after', (n => n && n[5] === '2027-04-02' && n[10] === 'Leave the old place')(proj.find(x => /Give written notice/.test(x[2]))) && (v => v && v[5] === '2027-06-15')(proj.find(x => /voter registration/.test(x[2]))));
check('a home you own: the lease-hunting steps go and the insurance quote comes; renting the new place, they stay', !proj.some(x => /saved searches/.test(x[2])) && proj.some(x => /Homeowners insurance quote/.test(x[2])) && run('hmMoveSteps_(false, true)').some(x => /saved searches/.test(x[1])) && (a => !a.some(x => /saved searches/.test(x[1])) && a.some(x => /Homeowners insurance quote/.test(x[1])))(run('hmMoveSteps_(true, false)')) && !run('hmMoveSteps_(true, false)').some(x => /Give written notice/.test(x[1])));
check('a second plan for the same move is refused; a move needs a date', /already a “Move to Oak Street”/.test(run('webHomeMoveProject_(B).error', { B: { home: OAK, date: '2027-06-01' } })) && /Pick the move date/.test(run('webHomeMoveProject_(B).error', { B: { home: OAK } })));
run('webHomeMakeMain_(B)', { B: { id: OAK, since: '2027-06-01' } });
check('moving in: the old home’s lines leave the Household cheat sheet for its own sheet; the family lines stay', !STORE.HouseholdInfo.some(r => r[2] === 'Address' && r[3] === '12 Elm Ct') && STORE.HouseholdInfo.some(r => r[2] === 'Name' && /Sam Lee/.test(r[3]))
  && J(run('webGetHomeSheet_(E)', { E: { parameter: { home: H1 } } }).rows.map(x => x.label + '=' + x.value)) === J(['Address=12 Elm Ct', 'Wi-Fi password=elm-pass', 'Water shut-off=Closet']), J(STORE.HouseholdInfo));
check('…and the new home’s filled lines come in (empty ones don’t)', STORE.HouseholdInfo.some(r => r[0] === 'Management office' && r[2] === 'Office' && r[3] === 'Keystone PM 555-0400') && !STORE.HouseholdInfo.some(r => r[2] === 'Report a repair') && run('webGetHomeSheet_(E).main', { E: { parameter: { home: OAK } } }) === true);
check('…the old private line stays private', (STORE['Home Details'].find(r => r[2] === 'Wi-Fi password') || [])[4] === 'Yes');
run('webHomeMakeMain_(B)', { B: { id: H1 } });
check('moving back swaps them back', STORE.HouseholdInfo.some(r => r[2] === 'Address' && r[3] === '12 Elm Ct') && !STORE.HouseholdInfo.some(r => r[2] === 'Office'));

console.log('\nwhat Victoria sees');
OWNER = false;
d = run('hmForViewer_(webGetHomes_())');
check('Victoria sees the main residence and homes marked for her (a home that was the main stays shared), not the others, without People or Contracts lists', d.viewer === 'victoria' && J(d.homes.map(h => h.name)) === '["Our townhouse","Oak Street"]' && d.book.length === 0 && d.contracts.length === 0, J(d.homes.map(h => h.name)));
const NEWP = run('hmHomes_()').find(h => h.name === 'New place').id;
check('…another home’s sheet only when it’s shared with her', /isn’t shared with you/.test(run('webGetHomeSheet_(E).error', { E: { parameter: { home: NEWP } } })) && run('webGetHomeSheet_(E).ok', { E: { parameter: { home: H1 } } }) === true);
check('…and every Homes change is the owner’s only', ['home_save', 'home_make_main', 'home_delete', 'home_person', 'home_contract', 'home_trash_save', 'home_trash_link', 'home_setup', 'home_sheet_save', 'home_move_project'].every(a => new RegExp("case '" + a + "':\\s+return jsonOut_\\(peopleOwnerOnly_\\(\\) \\|\\| webHome\\w+_\\(body\\)\\);").test(WEB)));
OWNER = true;

console.log('\nthe lease ending');
TODAY = '2027-04-02';
const tb = STORE.Tasks.length;
run('hmCheckHomes_()');
const asked = STORE.Tasks[STORE.Tasks.length - 1];
check('after the lease end with nothing logged: one Task asks renewed, month to month, or moving', STORE.Tasks.length === tb + 1 && asked[1] === 'Lease ended 2027-03-31: renewed, month to month, or moving?' && asked[6].indexOf('VERA home lease:' + H1 + '|2027-03-31') === 0, J(asked));
run('hmCheckHomes_()');
check('…only once', STORE.Tasks.length === tb + 1);
STORE.Contracts[1][5] = '2028-03-31';
const tb2 = STORE.Tasks.length; run('hmCheckHomes_()');
check('renewed (a new end date): nothing to ask', STORE.Tasks.length === tb2);
TODAY = '2026-12-10';

console.log('\nroutes and the nightly step');
check('GET homes goes through what the viewer may see', /case 'homes':\s+return jsonOut_\(hmForViewer_\(webGetHomes_\(\)\)\);/.test(WEB));
check('the nightly lease check runs after Eyes', /S\('checkEyes_', 1, function\(\) \{ checkEyes_\(\); \}\),\s*S\('hmCheckHomes_', 1, function\(\) \{ hmCheckHomes_\(\); \}\),/.test(NR));
check('no real names in Homes.js', !/Ahmed|Victoria’s|Eraky/.test(HM));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
