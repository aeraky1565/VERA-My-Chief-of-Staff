// Search everything from Home (#282): the shared matcher, the rows each source becomes, and where the
// box is wired on each dashboard. Invented data only.
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = process.env.VERA_ROOT || path.resolve(__dirname, '../..');
const APP = fs.readFileSync(path.join(ROOT, 'docs/app.js'), 'utf8');
const LITE = fs.readFileSync(path.join(ROOT, 'docs/dashboard-lite.html'), 'utf8');
let pass = 0, fail = 0;
function check(name, ok, info) { if (ok) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (info !== undefined ? '  — ' + info : '')); } }

const START = '// ---- VeSearch (Search everything, #282) — SHARED VERBATIM', END = '// ---- /VeSearch ----';
const block = s => { const a = s.indexOf(START), b = s.indexOf(END); return a === -1 || b === -1 ? '' : s.slice(a, b + END.length); };
console.log('the shared block');
check('both dashboards carry the search block, word for word', block(APP).length > 800 && block(APP) === block(LITE));
const C = vm.createContext({});
vm.runInContext(block(APP), C);
// The full dashboard's own row builders sit just after the block.
const extra = APP.slice(APP.indexOf(END) + END.length, APP.indexOf('// Home: search everything'));
vm.runInContext(extra, C);
const run = (expr, vars) => { Object.assign(C, vars || {}); return vm.runInContext(expr, C); };

const SRC = {
  tasks: [{ t: 'Renew the parking permit', sub: 'due 2026-12-20', go: ['tasks'] }, { t: 'Call the plumber', go: ['tasks'] }],
  lists: [{ t: 'Saturday errands', sub: '6 items', go: ['home'] }],
  shopping: [{ t: 'Oat milk', sub: 'Corner Market', go: ['shopping', 'lists'] }, { t: 'Parking meter coins', sub: 'Hardware', go: ['shopping', 'lists'] }],
  projects: [{ t: 'Garage shelves', sub: 'project', go: ['projects'] }],
  trips: [{ t: 'Harbor Town weekend', sub: '2027-01-08 – 2027-01-10', go: ['travel', 'trips'] }],
  notes: [{ t: 'Parking garage code', pre: true, note: true }],
};
console.log('\nmatching');
const groups = run('veSearch_(q, src)', { q: 'parking', src: SRC });
check('groups come back in a fixed order: Tasks, Quick lists, Shopping, Projects, Trips, Notes',
  groups.map(g => g.key).join() === 'tasks,shopping,notes', groups.map(g => g.key).join());
check('the Notes group says it is yours only', groups[2].name === 'Notes · yours only');
check('every word has to match, in any order', run('veSearch_("permit parking", src)')[0].rows.map(r => r.t).join() === 'Renew the parking permit'
  && run('veSearch_("parking plumber", src)').map(g => g.key).join() === 'notes');
check('a word can match the line under the title (store, date)', run('veSearch_("corner", src)')[0].rows[0].t === 'Oat milk'
  && run('veSearch_("2027-01", src)')[0].key === 'trips');
check('case does not matter, and a leading # is ignored', run('veSearch_("GARAGE", src)').map(g => g.key).join() === 'projects,notes'
  && run('veSearch_("#garage", src)').length === 2);
check('an empty or blank search finds nothing', run('veSearch_("", src)').length === 0 && run('veSearch_("   ", src)').length === 0);
check('Notes rows come already matched by the Notes search, and are kept as given', run('veSearch_("zzz", src)').map(g => g.key).join() === 'notes');
const many = { tasks: Array.from({ length: 7 }, (_, i) => ({ t: 'Box ' + i, go: ['tasks'] })) };
const capped = run('veSearch_("box", many)', { many });
check('up to 4 a group, with the count of the rest', capped[0].rows.length === 4 && capped[0].more === 3, JSON.stringify(capped[0]));
check('a missing source is skipped, not an error', run('veSearch_("x", {})').length === 0 && run('veSearch_("x", null)').length === 0);

console.log('\nrows from each source');
const shop = run('veShopRows_(stores)', { stores: [{ storeName: 'Corner Market', items: [{ text: 'Oat milk', done: false }, { text: 'Bread', done: true }, { text: '', done: false }] }] });
check('shopping: open items only, with the store underneath, opening the Shopping list', shop.length === 1 && shop[0].t === 'Oat milk' && shop[0].sub === 'Corner Market' && shop[0].go.join() === 'shopping,lists');
const trips = run('veTripRows_(t)', { t: [{ label: 'Harbor Town weekend', startDate: '2027-01-08', endDate: '2027-01-10' }, { label: 'Day trip', startDate: '2027-02-01', endDate: '2027-02-01' }] });
check('trips: dates underneath (one date for a day trip), opening My Trips', trips[0].sub === '2027-01-08 – 2027-01-10' && trips[1].sub === '2027-02-01' && trips[0].go.join() === 'travel,trips');
const tasks = run('veTaskRows_(t)', { t: [{ task: 'Renew the parking permit', dueDate: '2026-12-20T00:00:00' }, { task: 'Call the plumber' }] });
check('tasks: the due date underneath when there is one', tasks[0].sub === 'due 2026-12-20' && tasks[1].sub === '');
const proj = run('veProjRows_(p)', { p: [{ projectName: 'Garage shelves', tasks: [{ task: 'Buy brackets', status: 'Open' }, { task: 'Measure wall', status: 'Done' }] }] });
check('projects: the project, and its open steps under its name', proj.map(r => r.t + '|' + r.sub).join() === 'Garage shelves|project,Buy brackets|Garage shelves');

console.log('\nwhere the box is wired');
check('Home passes tasks, shopping, projects and trips into the search', /React\.createElement\(NotesHome,\{[^}]*tasks:tasks,shopping:shopping,projects:projects,trips:pto&&pto\.ahmedStats&&pto\.ahmedStats\.upcomingTravel\|\|\[\],lists:/.test(APP));
check('with Notes off, the box still searches everything else (no Notes load)', /notesOn=p\.notesOn!==false/.test(APP) && /if\(!notesOn\|\|!p\.apiUrl/.test(APP));
check('lite searches Shopping and Trips only, never Notes or Tasks', /veSearch_\(q, \{ shopping: veShopRows_\(shopping\), trips: veTripRows_\(trips\) \}\)/.test(LITE)
  && !/veraNotesLoad_|ntSearch_\(/.test(LITE.slice(LITE.indexOf('function LiteSearch'), LITE.indexOf('function OverviewLiteTab'))));
check('lite Today shows the box', /<LiteSearch shopping=\{shopping\} trips=\{trips \|\| \[\]\} onNavigate=\{onNavigate\} \/>/.test(LITE));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
