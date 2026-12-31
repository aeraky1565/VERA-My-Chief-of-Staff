// Home Front › Neighborhood (Neighborhoods.js, #273 part 1): month-day dates, rule names, the first profile
// from the nb_… Config lines (then those lines leave Config), a home placed in a neighborhood, where you live
// first, school / library / polling only where you live, People as neighbors, the 📋 lines on the homes'
// fridge sheet, the pass Tasks (get them from the landlord, put them up by the deadline, each once a year),
// saving and removing, the routes and the nightly step. Every name and figure is invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const NG = read('Neighborhoods.js'), HM = read('Homes.js'), WEB = read('WebApp.js'), CODE = read('Code.js'), TI = read('TripIdeas.js'), NR = read('NightlyRunner.js');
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
const CFG_ROWS = [['nb_name', 'Oakwood Commons Homeowners Association (OCHA), Fairview, VA'], ['nb_management', 'Acme Management, 1 Main St · Mon–Fri 9–5'], ['nb_management_email', ''],
  ['nb_scan_urls', 'https://www.example.org/news.html, https://www.example.org/letters.html'], ['nb_meetings_2026', 'Board meetings (virtual): Jan 12, Feb 9'], ['nb_dues', '$300 per quarter'],
  ['nb_trash_schedule', 'Trash Mon & Thu · recycling Wed'], ['nb_trash_rules', 'Out after dark the night before'], ['nb_trash_alerts_url', 'https://hauler.example/alerts'],
  ['nb_parking_passes', '3 hangtags, from your landlord (owners get them in February). Hang the new ones by May 30. No temporary tags'], ['nb_parking_rules', 'Towing 6 PM–9 AM without a hangtag'],
  ['nb_towing', 'Ace Towing 555-0177'], ['nb_police_nonemergency', 'County Police 555-0131'], ['nb_animal_control', 'Animal Control 555-0134'],
  ['nb_house_rules', 'Architectural review for all exterior work · dogs leashed, off the island · clear your own sidewalk after snow'], ['nb_polling_place', 'Central High School · precinct 12'],
  ['nb_documents', 'Parking regulations (amended Jul 11, 2022): https://www.example.org/a.pdf | Exterior modification application: https://www.example.org/b.pdf'],
  ['nb_parking_spaces', '1 dedicated spot + 2 permit spaces'], ['neighborhood_hoa_url', 'https://www.example.org/']];
const STORE = {
  Tasks: [TASKH], Config: [['Setting', 'Value'], ['weather_location', 'Fairview, VA'], ['NEIGHBORHOOD: OAKWOOD (from the HOA site)']].concat(CFG_ROWS.filter(r => r[0] !== 'neighborhood_hoa_url')).concat([['neighborhood_hoa_url', 'https://www.example.org/'], ['home_address', '1 Elm Ct']]),
  Homes: [['ID', 'Name', 'Nickname', 'Kind', 'How', 'Address', 'Since', 'Until', 'Victoria Sees', 'Weather Alerts', 'Notes', 'Updated', 'Neighborhood'],
    ['H1', 'Our townhouse', '', 'main', 'Renting', '1 Elm Ct, Fairview, VA', '', '', 'Yes', 'No', '', '', ''], ['H2', 'Beach house', '', 'second', 'Own', '9 Dune Way', '', '', 'No', 'No', '', '', '']],
  'Home People': [['Home', 'Person ID', 'Role'], ['H1', 'P1', 'Landlord']],
};
let TODAY = '2026-12-10';
const cfg = () => { const o = {}; STORE.Config.slice(1).forEach(r => { if (r[0]) o[r[0]] = r[1] == null ? '' : r[1]; }); return o; };
function fakeSheet(name) {
  const grid = STORE[name];
  return { getName: () => name, getLastRow: () => grid.length, getLastColumn: () => Math.max(...grid.map(r => r.length)), getMaxColumns: () => 30,
    getRange: (r, c, nr, nc) => ({
      getValues: () => Array.from({ length: nr || 1 }, (_, i) => Array.from({ length: nc || 1 }, (_, j) => ((grid[r - 1 + i] || [])[c - 1 + j]) ?? '')),
      getValue: () => ((grid[r - 1] || [])[c - 1]) ?? '',
      setValues: v => { v.forEach((row, i) => row.forEach((x, j) => { while (grid.length < r + i) grid.push([]); grid[r - 1 + i][c - 1 + j] = x; })); },
      setValue: x => { grid[r - 1][c - 1] = x; }, setNumberFormat() { return this; }, setFontWeight() { return this; }, setBackground() { return this; }, setFontColor() { return this; } }),
    appendRow: row => { grid.push(row.slice()); }, deleteRow: r => { grid.splice(r - 1, 1); }, setFrozenRows() {} };
}
const ss = { getSheetByName: n => STORE[n] ? fakeSheet(n) : null, insertSheet: n => { STORE[n] = []; return fakeSheet(n); } };
let OWNER = true;
const S = {
  getSpreadsheet: () => ss, TABS: { TASKS: 'Tasks', CONFIG: 'Config', CONTRACTS: 'Contracts' }, TASK_HEADERS: TASKH, CONTRACT_HEADERS: [],
  Session: { getScriptTimeZone: () => 'UTC' }, Utilities: { getUuid: () => String(Math.random()).slice(2, 10) + '-x', formatDate: () => TODAY },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }, Logger: { log() {} },
  veraLocked_: fn => fn(), taskNextId_: (sh, key) => 'TASK-' + key + '-' + String(STORE.Tasks.length).padStart(2, '0'), getConfigValues: cfg,
  webGetAddressBook_: () => ({ people: [{ id: 'P1', name: 'Pat Lee', phone: '555-0101' }, { id: 'P2', name: 'Kim Diaz', phone: '555-0102', email: 'kim@example.test' }] }),
};
Object.defineProperty(S, '_veraWho_', { get: () => ({ owner: OWNER }) });
vm.createContext(S);
vm.runInContext(extractFn(CODE, 'ensureSheet'), S);
['tiSchema_', 'tiRows_', 'tiRowOf_', 'tiMintId_', 'tiLocked_'].forEach(n => vm.runInContext(extractFn(TI, n), S));
vm.runInContext(HM, S); vm.runInContext(NG, S);
// The fridge boxes live in HouseholdInfo.js (one list for both tabs), as in Apps Script where every file shares one scope.
const HHI = read('HouseholdInfo.js'); vm.runInContext(HHI.slice(HHI.indexOf('var HH_FRIDGE_BOXES_'), HHI.indexOf('/** Names the newer columns')), S);
const run = (expr, vars) => { Object.assign(S, vars || {}); return vm.runInContext(expr, S); };

console.log('\nsmall things');
check('month-day dates: "05-30", "May 30", "2027-05-30" → 05-30', J(['05-30', 'May 30', '2027-05-30', '5-3', 'soon'].map(x => run('ngMonthDay_(X)', { X: x }))) === '["05-30","05-30","05-30","05-03",""]');
check('rule names from the rule', J(['Architectural review for all exterior work', 'dogs leashed', 'clear your own sidewalk after snow', 'no grills on balconies'].map(x => run('ngRuleLabel_(X)', { X: x }))) === '["Exterior changes","Pets","Snow","No grills on"]');

console.log('\nthe first profile, from Config');
const fc = run('ngFromConfig_(C)', { C: cfg() });
check('the name, the area and the HOA, the manager, the website and the pages to scan', fc.ng.name === 'Oakwood Commons' && fc.ng.area === 'Fairview, VA' && fc.ng.hoaName === 'Oakwood Commons Homeowners Association (OCHA)' && /Acme Management/.test(fc.ng.hoaContact) && fc.ng.hoaWebsite === 'https://www.example.org/' && fc.ng.scanPages === 'https://www.example.org/news.html, https://www.example.org/letters.html', J(fc.ng));
const det = (sec, label) => fc.details.find(d => d.section === sec && d.label === label) || {};
check('the hangtags: due May 30 each year, coming in February', det('Passes', 'Resident hangtags').date === '05-30' && det('Passes', 'Resident hangtags').starts === '02-01');
check('police non-emergency and towing are suggested for the fridge sheet, with a box; Animal Control isn’t; Poison Control added', det('Numbers', 'Police (non-emergency)').fridge === 'Nearby help' && det('Numbers', 'Towed car?').fridge === 'Around the house' && det('Parking', 'Your spaces').fridge === 'Around the house' && !det('Numbers', 'Animal Control').fridge && det('Numbers', 'Poison Control').value === '1-800-222-1222');
check('rules each get a name; trash; alerts: severe weather on and the hauler’s page; documents with their dates and links; the polling place', det('Rules', 'Pets').value === 'Dogs leashed, off the island' && /Trash Mon & Thu/.test(det('Rules', 'Trash & recycling').value) && det('Alerts', 'Trash hauler').link === 'https://hauler.example/alerts' && det('Alerts', 'Severe weather').value === 'on'
  && det('Documents', 'Parking regulations').value === 'amended Jul 11, 2022' && det('Documents', 'Parking regulations').link === 'https://www.example.org/a.pdf' && det('Documents', 'Exterior modification application').value === 'HOA copy' && /Central High/.test(det('Around here', 'Polling place').value));
check('no nb_ lines → nothing to bring in', run('ngFromConfig_({})') === null);
let d = run('webGetNeighborhoods_()');
check('before any profile, VERA offers to bring it in', d.neighborhoods.length === 0 && d.canImport === true);
let r = run('webNgImport_()');
d = run('webGetNeighborhoods_()');
const N1 = r.id, oak = d.neighborhoods[0];
check('bringing it in makes the profile with its lines, and the main residence is placed in it (where you live)', r.ok && r.details === fc.details.length && r.placed === 'Our townhouse' && oak.here === true && J(oak.homes.map(h => h.id)) === '["H1"]' && oak.details.length === fc.details.length, J(r));
check('…the nb_ lines and their heading leave Config; everything else stays (neighborhood_hoa_url too)', r.removed === 19 && !STORE.Config.some(x => /^nb_/.test(x[0]) || /^NEIGHBORHOOD: /.test(x[0])) && cfg().neighborhood_hoa_url === 'https://www.example.org/' && cfg().weather_location === 'Fairview, VA', J(STORE.Config.map(x => x[0])));
check('…and it happens once', /already a neighborhood/.test(run('webNgImport_().error')) && run('webGetNeighborhoods_().canImport') === false);

console.log('\nmore than one');
r = run('webNgSave_(B)', { B: { name: 'Dune Way', area: 'Seaside, NC', hoaName: 'Dune Way Owners', details: [{ section: 'Rules', label: 'Deck lights', value: 'Off after 11 PM', fridge: 'around the house', fridgeOrder: 3 }, { section: 'Around here', label: 'Library', value: 'Seaside Library' }, { section: 'Around here', label: 'Nearest ER', value: 'Coast Hospital' }, { section: 'Neighbors', label: 'Next door', value: '', link: 'P2' }, { section: 'Bogus', label: 'x', value: 'y' }], homes: ['H2'] } });
const N2 = r.id;
{ const kl = STORE['Neighborhood Details'].find(x => x[0] === N2 && x[2] === 'Deck lights') || [], lib = STORE['Neighborhood Details'].find(x => x[0] === N2 && x[2] === 'Nearest ER') || [];
  check('a profile save writes each line’s fridge box and place (K–L), so a save never wipes them', kl[10] === 'Around the house' && kl[11] === 3 && lib[10] === '' && lib[11] === '', JSON.stringify([kl.slice(9), lib.slice(9)])); }
check('the details headers end with Section and Section-Order (K–L), as you named them', JSON.stringify(STORE['Neighborhood Details'][0].slice(10, 12)) === '["Section","Section-Order"]');
d = run('webGetNeighborhoods_()');
const dune = d.neighborhoods.find(n => n.id === N2);
check('another neighborhood with its own rules; the beach house in it; where you live listed first', r.ok && d.neighborhoods[0].id === N1 && J(dune.homes.map(h => h.id)) === '["H2"]' && dune.here === false);
run('webNgHome_(B)', { B: { home: 'H1', neighborhood: N2 } });
check('where you live is always listed first', run('webGetNeighborhoods_()').neighborhoods[0].id === N2);
run('webNgHome_(B)', { B: { home: 'H1', neighborhood: N1 } });
check('school, library and polling place show only where you live; an unknown section isn’t kept', !dune.details.some(x => x.label === 'Library') && dune.details.some(x => x.label === 'Nearest ER') && !dune.details.some(x => x.section === 'Bogus') && oak.details.some(x => x.label === 'Polling place'));
check('a neighbor is a People card (phone and email from People)', (n => n && n.person && n.person.name === 'Kim Diaz' && n.person.email === 'kim@example.test')(dune.details.find(x => x.section === 'Neighbors')));
check('refused: no name, a formula-like line, a website or document link that isn’t https', /Give the neighborhood a name/.test(run('webNgSave_({}).error')) && /can’t start with/.test(run('webNgSave_(B).error', { B: { name: 'X', details: [{ section: 'Rules', label: 'x', value: '=1+1' }] } }))
  && /https/.test(run('webNgSave_(B).error', { B: { name: 'X', hoaWebsite: 'example.org' } })) && /https/.test(run('webNgSave_(B).error', { B: { name: 'X', details: [{ section: 'Documents', label: 'Plat', link: 'ftp://x' }] } })));
check('a home moves between neighborhoods, or to none; an unknown neighborhood is refused', run('webNgHome_(B).ok', { B: { home: 'H2', neighborhood: N1 } }) === true && run('hmHomes_()').find(h => h.id === 'H2').neighborhood === N1
  && run('webNgHome_(B).ok', { B: { home: 'H2', neighborhood: N2 } }) === true && /gone/.test(run('webNgHome_(B).error', { B: { home: 'H2', neighborhood: 'NG-NOPE' } })));

console.log('\nthe fridge sheet');
const cheat = run('ngCheatRows_(D)', { D: run('ngDetails_(N)', { N: N1 }) });
check('the lines with a fridge box (not private) go to the homes’ fridge sheet, each with its box and place', J(cheat.map(c => [c.label, c.fridge, c.fridgeOrder])) === J([['Your spaces', 'Around the house', 1], ['Police (non-emergency)', 'Nearby help', 1], ['Towed car?', 'Around the house', 2]]), J(cheat));
check('a private 📋 line never goes to the fridge sheet', J(run('ngCheatRows_(D)', { D: [{ fridge: 'Call', private: true, label: 'Gate code', value: '4411' }, { fridge: 'Around the house', label: 'Towing', value: 'Ace' }, { cheat: true, label: 'Pool', value: 'Open' }] }).map(c => c.label)) === '["Towing"]');
check('…through each home in Homes', /nbCheat: h\.neighborhood && typeof ngCheatRows_ === 'function' \? ngCheatRows_\(ngDetails_\(h\.neighborhood\)\) : \[\]/.test(HM));

console.log('\npasses');
const P = { label: 'Resident hangtags', date: '05-30', starts: '02-01' };
check('before February: nothing', run('ngPassTasks_("N1", P, "2027-01-20", "Pat Lee (555-0101)")', { P }).length === 0);
let pt = run('ngPassTasks_("N1", P, "2027-02-01", "Pat Lee (555-0101)")', { P });
check('from February 1: ask the landlord (by name and phone), due two weeks later', J(pt.map(t => [t.text, t.due])) === J([['Ask Pat Lee (555-0101) for the new resident hangtags', '2027-02-15']]) && pt[0].tag === 'VERA nb pass:N1|Resident hangtags|2027|get');
pt = run('ngPassTasks_("N1", P, "2027-05-16", "")', { P });
check('two weeks before May 30: put them up, due May 30; owned homes just “get”', pt.some(t => t.text === 'Put up the new resident hangtags (due May 30)' && t.due === '2027-05-30') && pt.some(t => t.text === 'Get the new resident hangtags'));
check('after the deadline: nothing until next year', run('ngPassTasks_("N1", P, "2027-06-05", "")', { P }).length === 0);
TODAY = '2027-02-03';
run('ngCheckPasses_()');
const asked = STORE.Tasks.filter(t => /VERA nb pass:/.test(t[6]));
check('nightly, where you live: the landlord linked to the rented main residence is named in the Task', asked.length === 1 && asked[0][1] === 'Ask Pat Lee (555-0101) for the new resident hangtags' && asked[0][3] === '2027-02-15', J(asked));
run('ngCheckPasses_()');
check('…once', STORE.Tasks.filter(t => /VERA nb pass:/.test(t[6])).length === 1);
TODAY = '2026-12-10';

console.log('\nremoving, the lite viewer, routes');
check('removing a neighborhood leaves its homes with none', run('webNgDelete_(B).ok', { B: { id: N2 } }) === true && run('hmHomes_()').find(h => h.id === 'H2').neighborhood === '' && !STORE['Neighborhood Details'].some(x => x[0] === N2));
check('changes are the owner’s only', ['ng_save', 'ng_home', 'ng_delete', 'ng_import'].every(a => new RegExp("case '" + a + "':\\s+return jsonOut_\\(peopleOwnerOnly_\\(\\) \\|\\| webNg\\w+_\\((body)?\\)\\);").test(WEB)) && /case 'neighborhoods':\s+return jsonOut_\(webGetNeighborhoods_\(\)\);/.test(WEB));
check('the pass check runs nightly after the homes', /S\('hmCheckHomes_', 1, function\(\) \{ hmCheckHomes_\(\); \}\),\s*S\('ngCheckPasses_', 1, function\(\) \{ ngCheckPasses_\(\); \}\),/.test(NR));
check('no real names in Neighborhoods.js', !/Ahmed|Eraky|L[a-z]{3}le R[a-z]{2}er|l[a-z]mha/i.test(NG));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
