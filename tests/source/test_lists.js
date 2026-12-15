// Quick list (#281): the rules (parse, piles, learning), filing into each existing home through its own
// function, Undo, ticks that reach the real item, and Home's grouping. Invented data; every home is a stub.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const LISTS = read('Lists.js'), WEB = read('WebApp.js'), APP = read('docs/app.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const TODAY = '2026-12-15';   // a Tuesday

// A sheet in memory: rows of values, 1-based like Sheets.
function fakeSheet(headers) {
  const rows = [headers.slice()];
  return {
    rows,
    getLastRow: () => rows.length,
    deleteRow: r => rows.splice(r - 1, 1),
    getRange(r, c, nr, nc) {
      nr = nr || 1; nc = nc || 1;
      return {
        getValues: () => { const out = []; for (let i = 0; i < nr; i++) { const row = rows[r - 1 + i] || []; out.push(Array.from({ length: nc }, (_, j) => row[c - 1 + j] === undefined ? '' : row[c - 1 + j])); } return out; },
        setValues: v => { v.forEach((vr, i) => { rows[r - 1 + i] = rows[r - 1 + i] || []; vr.forEach((x, j) => { rows[r - 1 + i][c - 1 + j] = x; }); }); },
        setValue: x => { rows[r - 1] = rows[r - 1] || []; rows[r - 1][c - 1] = x; },
        setNumberFormat: () => {},
      };
    },
  };
}

function world(opts) {
  opts = opts || {};
  const calls = [];
  const log = (k, x) => calls.push([k, x]);
  const props = { VERA_LIST_PILES: J(opts.learned || {}) };
  const sheets = {};
  const PROJECT_HEADERS = ['Project ID', 'Project', 'Task', 'Status'];
  sheets.Projects = fakeSheet(PROJECT_HEADERS);
  (opts.projectRows || []).forEach(r => sheets.Projects.rows.push(r));
  const stores = opts.stores || [{ tabId: 'tabCorner', storeName: 'Corner Market', items: [{ index: 3, text: 'oat milk (2%)', done: false }] }, { tabId: 'tabHw', storeName: 'Hardware', items: [{ index: 1, text: 'Batteries', done: false }] }];
  let id = 0;
  const c = {
    Logger: { log() {} },
    Session: { getScriptTimeZone: () => 'America/New_York' },
    Utilities: { formatDate: () => TODAY },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
    peopleOwnerOnly_: () => opts.notOwner ? { ok: false, error: 'Only the owner can do that.' } : null,
    veraLocked_: fn => fn(),
    veraNewId_: p => p + '-' + (++id),
    getSpreadsheet: () => ({ getSheetByName: n => sheets[n] || null }),
    ensureSheet: (ss, name, headers) => (sheets[name] = sheets[name] || fakeSheet(headers)),
    tiSchema_: s => s,
    TABS: { PROJECTS: 'Projects' },
    PROJ_COL: { ID: 0, NAME: 1, TASK: 2, STATUS: 3 },
    PROJECT_HEADERS,
    getShoppingList_: () => stores,
    rlUsualList_: (lists, name) => /batter/i.test(name) ? lists.filter(s => s.storeName === 'Hardware')[0] : null,
    addShoppingItem_: (tabId, text) => { log('shop', tabId + '|' + text); return /oat milk/i.test(text) ? { ok: true, duplicate: true, text: 'oat milk (2%)' } : { ok: true, text }; },
    webAddTask_: e => { if (opts.taskFails) throw new Error('Tasks is down'); log('task', e.parameter); return { id: 'T-' + (++id) }; },
    webTripListAdd_: e => { log('triplist', e.parameter); return { ok: true, item: { id: 'TL-' + (++id) } }; },
    webPkAdd_: b => { log('pack', b); return { ok: true, id: 'PACK-' + (++id) }; },
    ntAdd_: p => { log('note', p); return 'N-' + (++id); },
    createProject_: (name, lines, owner, ctx) => { log('newproject', { name, lines, owner }); return { projectId: 'PROJ-9', count: lines.length }; },
    webAppendProjectTasks_: e => { log('append', e); return { ok: true }; },
    getProjects_: () => [{ projectId: 'PROJ-1', projectName: 'Garage shelves' }],
    pkAllRows_: () => [{ item: 'Travel pillow' }, { item: 'travel pillow' }, { item: 'Rain jacket' }],
    deleteShoppingItem_: (tabId, i) => log('unshop', tabId + '#' + i),
    webDeleteTask_: i => log('untask', i),
    tlRemove_: i => log('untriplist', i),
    webDeletePackingItem_: e => log('unpack', e.parameter.id),
    ntFind_: i => ({ note: { rowIndex: 7 }, table: { removeRow: () => log('unnote', i) } }),
    toggleShoppingItem_: (tabId, i) => { log('tickshop', tabId + '#' + i); stores.forEach(s => s.tabId === tabId && s.items.forEach(x => { if (x.index === i) x.done = !x.done; })); },
    webCompleteTask_: i => log('ticktask', i),
    webTripListUpdate_: e => log('ticktriplist', e.parameter),
    webPkStatus_: b => log('tickpack', b),
    setProjectTaskStatus_: (sh, rn, st) => log('tickproject', rn + ':' + st),
  };
  vm.createContext(c);
  vm.runInContext(LISTS, c);
  return { c, calls, props, sheets, stores, of: k => calls.filter(x => x[0] === k).map(x => x[1]) };
}

const W = world(), R = W.c;
console.log('\nwriting a list');
const P = t => J(R.lsParse_(t, TODAY).map(i => [i.text, i.note, i.date]));
check('lines, commas and semicolons split items', P('milk, eggs; bread\npick up dry cleaning') === J([['milk', '', ''], ['eggs', '', ''], ['bread', '', ''], ['pick up dry cleaning', '', '']]));
check('bullets, numbers and checkboxes from a notes app are stripped', P('- milk\n* eggs\n• bread\n1. jam\n2) tea\n[ ] soap\n[x] rice\n☐ salt') === J(['milk', 'eggs', 'bread', 'jam', 'tea', 'soap', 'rice', 'salt'].map(x => [x, '', ''])), P('- milk\n1. jam\n[x] rice'));
check('" – " is a note on the item (the last one on its line)', P('milk – 2%, gallon') === J([['milk', '2%, gallon', '']]) && P('eggs, milk - 2%') === J([['eggs', '', ''], ['milk', '2%', '']]));
check('a trailing day is that item’s date (today counts; Tuesday is today)', P('call the vet Fri\npay rent friday\nwater plants tue\nreturn drill tomorrow') === J([['call the vet', '', '2026-12-18'], ['pay rent', '', '2026-12-18'], ['water plants', '', TODAY], ['return drill', '', '2026-12-16']]), P('call the vet Fri\nwater plants tue'));
check('…only a real day name, at the end', P('buy sunscreen\nsat on the bench thing\nfix the Mondays') === J([['buy sunscreen', '', ''], ['sat on the bench thing', '', ''], ['fix the Mondays', '', '']]));
check('blank lines and stray commas make no items', P('\n  \nmilk,,\n- \n') === J([['milk', '', '']]));

console.log('\nsorting into piles');
const trips = [{ label: 'Harbor Town', startDate: '2026-12-28', endDate: '2027-01-02' }, { label: 'Far Away', startDate: '2027-03-01', endDate: '2027-03-09' }];
const ctx = { today: TODAY, trips, learned: {}, packed: ['travel pillow'], known: ['paper plates'] };
const G = (t, x) => R.lsGuess_(t, Object.assign({}, ctx, x || {}));
check('names a trip starting within 30 days → Before that trip', J(G('book the dog sitter for Harbor Town')) === J({ pile: 'trip', tripKey: '2026-12-28|Harbor Town', trip: 'Harbor Town' }));
check('"trip" or "flight" → the next trip within 30 days', G('check in for the flight').tripKey === '2026-12-28|Harbor Town');
check('a trip more than 30 days off isn’t a Before pile', G('book a table at Far Away').pile !== 'trip' && G('call about Far Away').pile === 'errand');
check('errand words → Errands', ['pick up dry cleaning', 'drop off the return', 'call the vet', 'renew the permit', 'pay the plumber', 'get the car washed'].every(t => G(t).pile === 'errand'));
check('buy/get, a quantity, a known item, or one already on Shopping → Buy', ['buy stamps', 'get bread', '2 lb ground beef', 'paper towels x3', 'milk', 'batteries', 'paper plates'].every(t => G(t).pile === 'buy'), ['buy stamps', 'x3', 'paper plates'].map(t => G(t).pile + ':' + t).join());
check('a quantity alone is enough for Buy', ['3 lb flour', 'twine x2', '2 boxes of nails'].every(t => G(t).pile === 'buy'), ['3 lb flour', 'twine x2', '2 boxes of nails'].map(t => G(t).pile).join());
check('packing words, with a trip within 21 days → Pack, for that trip', J(G('phone chargers')) === J({ pile: 'pack', tripKey: '2026-12-28|Harbor Town', trip: 'Harbor Town' }));
check('…or something packed before', G('travel pillow').pile === 'pack');
check('…but not without a trip in 21 days', G('phone chargers', { trips: [trips[1]] }).pile === 'keep' && G('travel pillow', { trips: [] }).pile === 'keep');
check('anything else → Keep', G('ideas for the birthday party').pile === 'keep');
check('a learned move comes first', G('ideas for the birthday party', { learned: { 'ideas for the birthday party': 'errand' } }).pile === 'errand'
  && G('Milk.', { learned: { milk: 'keep' } }).pile === 'keep');
check('…unless it needs a trip there isn’t', G('phone chargers', { trips: [], learned: { 'phone chargers': 'pack' } }).pile === 'keep');
check('pile names say where', R.lsPileName_('trip', 'Harbor Town') === 'Before Harbor Town' && R.lsPileName_('pack', 'Harbor Town') === 'Pack for Harbor Town' && R.lsPileName_('errand') === 'Errands');
check('the summary counts by home', R.lsSummary_([{ home: 'shopping' }, { home: 'tasks' }, { home: 'shopping' }, { home: 'note' }]) === 'Filed: 2 to Shopping, 1 to My Tasks, 1 to Notes');
const learned = R.lsLearn_({ a: 'buy', b: 'keep' }, [{ text: 'A', pile: 'errand' }, { text: 'C', pile: 'nonsense' }, { text: ' New  Thing ', pile: 'keep' }]);
check('learning keeps the newest move, ignores a pile that doesn’t exist', J(learned) === J({ b: 'keep', a: 'errand', 'new thing': 'keep' }), J(learned));
const many = {}; for (let i = 0; i < 305; i++) many['k' + i] = 'buy';
check('…and at most 300', Object.keys(R.lsLearn_(many, [{ text: 'last', pile: 'keep' }])).length === 300 && R.lsLearn_(many, [{ text: 'last', pile: 'keep' }]).last === 'keep');

console.log('\nfiling');
const items = [
  { text: 'oat milk', note: '2%', pile: 'buy' },
  { text: 'batteries', pile: 'buy' },
  { text: 'call the vet', date: '2026-12-18', pile: 'errand' },
  { text: 'pick up dry cleaning', pile: 'errand' },
  { text: 'book the dog sitter', pile: 'trip', tripKey: '2026-12-28|Harbor Town', trip: 'Harbor Town' },
  { text: 'phone chargers', pile: 'pack', tripKey: '2026-12-28|Harbor Town', trip: 'Harbor Town' },
  { text: 'ideas for the party', note: 'ask the neighbors', pile: 'keep' },
  { text: 'gift wrap', pile: 'keep' },
];
const F = world();
const res = F.c.webListFile_({ title: 'Saturday errands', by: '2026-12-19', items, learn: [{ text: 'gift wrap', pile: 'keep' }] });
check('it files and says where', res.ok && res.summary === 'Filed: 2 to Shopping, 2 to My Tasks, 1 to the trip list, 1 to packing, 2 to Notes', J(res));
check('Buy → Shopping at the usual store, else the first; the note goes in brackets', J(F.of('shop')) === J(['tabCorner|oat milk (2%)', 'tabHw|batteries']));
check('…a duplicate merges (already there), and Undo will leave it', /already there/.test(res.filed[0].filedTo));
check('Errands → My Tasks, due on the item’s day, else the list’s By', J(F.of('task').map(p => p.task + '@' + p.dueDate)) === J(['call the vet@2026-12-18', 'pick up dry cleaning@2026-12-19']));
check('Before → that trip’s list, before you go', J(F.of('triplist').map(p => [p.tripKey, p.item, p.part, p.byDate])) === J([['2026-12-28|Harbor Town', 'book the dog sitter', 'before', '2026-12-19']]));
check('Pack → that trip’s packing, Shared', J(F.of('pack').map(p => [p.tripKey, p.person, p.item])) === J([['2026-12-28|Harbor Town', 'shared', 'phone chargers']]));
const notes = F.of('note');
check('Keep → one note, tagged #list, one line per item', notes.length === 1 && notes[0].title === 'Saturday errands' && notes[0].tags === 'list' && notes[0].content === '- ideas for the party – ask the neighbors\n- gift wrap', J(notes));
const L = F.sheets.Lists.rows;
check('one row per item, with where it went and the id in that home', L.length === 9 && L[3][3] === 'call the vet' && L[3][9] === 'tasks' && /^T-/.test(L[3][10]) && L[3][8] === 'My Tasks · due 2026-12-18'
  && L[1][10] === 'dup|tabCorner|oat milk (2%)' && L[2][10] === 'tabHw|batteries' && L[7][10] === L[8][10] && /^N-/.test(L[7][10]), J(L[3]));
check('learned moves are saved for next time', JSON.parse(F.props.VERA_LIST_PILES)['gift wrap'] === 'keep');
check('someone else signed in can’t file', world({ notOwner: true }).c.webListFile_({ items }).ok === false);
check('an empty list is refused', F.c.webListFile_({ items: [{ text: '  ' }] }).ok === false);

const H = world();
H.c.webListFile_({ title: 'Garage', items: [{ text: 'measure the wall', pile: 'errand' }, { text: 'buy brackets', pile: 'errand' }, { text: 'loose thought', pile: 'keep' }], homes: { errand: 'project', keep: 'loose' } });
check('Errands to a project: a new one named after the list, with these steps', J(H.of('newproject')) === J([{ name: 'Garage', lines: ['measure the wall', 'buy brackets'], owner: 'Ahmed' }]));
check('a loose list item stays open on Home', H.sheets.Lists.rows[3][7] === 'open' && H.sheets.Lists.rows[3][9] === 'loose');
const E = world();
E.c.webListFile_({ title: 'Shelves', items: [{ text: 'sand boards', pile: 'errand' }], homes: { errand: 'project' }, project: { id: 'PROJ-1' } });
check('…or an existing project', J(E.of('append')) === J([{ projectId: 'PROJ-1', tasks: [{ task: 'sand boards' }] }]) && E.sheets.Lists.rows[1][8] === 'Project · Garage shelves');
const X = world({ taskFails: true });
let xr; try { xr = X.c.webListFile_({ title: 'Mixed', items: [{ text: 'call the vet', pile: 'errand' }, { text: 'batteries', pile: 'buy' }] }); } catch (e) { xr = { ok: false, error: e.message }; }
check('a home that fails keeps that item as a loose list, the rest still file', xr.ok && X.sheets.Lists && X.sheets.Lists.rows[1][9] === 'loose' && /couldn’t file it: Tasks is down/.test(X.sheets.Lists.rows[1][8]) && X.of('shop').length === 1, J(xr));
const Y = world();
Y.c.webListFile_({ title: 'No trip', items: [{ text: 'phone chargers', pile: 'pack' }] });
check('Pack without a trip goes to Notes', Y.of('pack').length === 0 && Y.of('note').length === 1);
const Z = world();
Z.c.webListFile_({ title: 'Picked homes', items: [{ text: 'call the vet', pile: 'errand' }, { text: 'odd', pile: 'keep' }], homes: { errand: 'note', keep: 'shopping' } });
check('a home a pile doesn’t offer falls back to its default (Keep → Notes, not Shopping)', Z.of('note').length === 2 && Z.of('shop').length === 0 && Z.sheets.Lists.rows[2][9] === 'note');

console.log('\nundo');
const U = world();
const ur = U.c.webListFile_({ title: 'Saturday errands', by: '2026-12-19', items });
const back = U.c.webListUndo_({ listId: ur.listId });
check('Undo takes back exactly what was filed', back.ok && J(U.of('unshop')) === J(['tabHw#1']) && U.of('untask').length === 2 && U.of('untriplist').length === 1 && U.of('unpack').length === 1 && U.of('unnote').length === 1, J(U.calls.filter(c => /^un/.test(c[0]))));
check('…leaves the item that was already on Shopping', !U.of('unshop').some(x => /tabCorner/.test(x)));
check('…and the list is gone', U.sheets.Lists.rows.length === 1);
const UP = world({ projectRows: [['PROJ-1', 'Garage shelves', 'old step', 'Pending']] });
UP.c.createProject_ = () => { UP.sheets.Projects.rows.push(['PROJ-9', 'Garage', 'measure the wall', 'Pending'], ['PROJ-9', 'Garage', 'buy brackets', 'Pending']); return { projectId: 'PROJ-9', count: 2 }; };
const upr = UP.c.webListFile_({ title: 'Garage', items: [{ text: 'measure the wall', pile: 'errand' }, { text: 'buy brackets', pile: 'errand' }], homes: { errand: 'project' } });
UP.c.webListUndo_({ listId: upr.listId });
check('…a new project goes, the others stay', J(UP.sheets.Projects.rows.map(r => r[0])) === J(['Project ID', 'PROJ-1']), J(UP.sheets.Projects.rows));
check('Undo of a list that’s gone says so', U.c.webListUndo_({ listId: ur.listId }).ok === false);

console.log('\nticking in “See this list”');
const T = world({ projectRows: [['PROJ-1', 'Garage shelves', 'sand boards', 'Pending']] });
const tr = T.c.webListFile_({ title: 'Saturday errands', items: items.concat([{ text: 'sand boards', pile: 'errand' }]), homes: {} });
T.c.webListFile_({ title: 'Shelves', items: [{ text: 'sand boards', pile: 'errand' }], homes: { errand: 'project' }, project: { id: 'PROJ-1' } });
const ids = T.sheets.Lists.rows.slice(1).map(r => r[1]);
ids.forEach(i => T.c.webListTick_({ itemId: i, done: true }));
check('a tick reaches the real item: Shopping, Tasks, the trip list, packing, the project', J(T.of('tickshop')) === J(['tabCorner#3', 'tabHw#1']) && T.of('ticktask').length === 3
  && T.of('ticktriplist')[0].done === 'true' && T.of('tickpack')[0].status === 'bag' && J(T.of('tickproject')) === J(['2:Done']), J(T.calls.filter(c => /^tick/.test(c[0]))));
check('…and the list row is done, with the day', T.sheets.Lists.rows.slice(1).every(r => r[7] === 'done' && r[13] === TODAY));
const before = T.calls.length;
T.c.webListTick_({ itemId: ids[0], done: false });
check('unticking only changes the list', T.calls.length === before && T.sheets.Lists.rows[1][7] === 'filed' && T.sheets.Lists.rows[1][13] === '');
T.c.webListTick_({ itemId: ids[0], done: true });
check('a tick twice doesn’t tick the real item twice', T.of('tickshop').length === 2);
check('an item that’s gone says so', T.c.webListTick_({ itemId: 'nope' }).ok === false);
check('Clear removes the list, not what it filed', T.c.webListClear_({ listId: tr.listId }).ok && !T.sheets.Lists.rows.some(r => r[0] === tr.listId) && !T.calls.some(c => /^un/.test(c[0])));

console.log('\nHome');
const row = (list, id, o) => Object.assign({ list, id, title: 'L ' + list, text: 'item ' + id, note: '', date: '', pile: 'keep', status: 'open', filedTo: 'Loose list', home: 'loose', homeId: '', by: '', added: '2026-12-01', done: '', updated: '2026-12-01', kept: false }, o || {});
const g = R.lsGroup_([
  row('A', 'A-1'), row('A', 'A-2', { status: 'done', updated: '2026-12-02' }),
  row('B', 'B-1', { kept: true }),
  row('C', 'C-1', { home: 'tasks', status: 'filed', updated: '2026-12-14', added: '2026-12-14' }),
  row('D', 'D-1', { status: 'done', home: 'tasks', updated: '2026-12-01' }),
  row('E', 'E-1', { status: 'done', home: 'tasks', updated: '2026-12-12', added: '2026-12-10' }),
], TODAY);
check('newest first; a list leaves 7 days after its last tick', J(g.map(x => x.id)) === J(['C', 'E', 'A', 'B']), J(g.map(x => x.id)));
check('a loose list untouched a week asks once; a kept one never does', g.filter(x => x.ask).map(x => x.id).join() === 'A');
check('counts: items and open', g[2].count === 2 && g[2].open === 1 && g[1].allDone === true);
check('Keep stops the ask', (() => { const K = world(); const k = K.c.webListFile_({ title: 'Loose', items: [{ text: 'a', pile: 'keep' }], homes: { keep: 'loose' } }); K.c.webListKeep_({ listId: k.listId }); return K.sheets.Lists.rows[1][15] === 'yes'; })());
const lst = W.c.webLists_();
check('the lists route sends what was packed before, once each', J(lst.packed) === J(['travel pillow', 'rain jacket']) && lst.ok);
check('…owner only', world({ notOwner: true }).c.webLists_().ok === false);

console.log('\nwiring');
check('the routes are in the router', /case 'lists':\s+return jsonOut_\(webLists_\(\)\)/.test(WEB) && ['list_file', 'list_undo', 'list_tick', 'list_clear', 'list_keep'].every(a => new RegExp("case '" + a + "':\\s+return jsonOut_\\(webList\\w+_\\(body\\)\\)").test(WEB)));
check('every route is owner only', ['webLists_', 'webListFile_', 'webListUndo_', 'webListTick_', 'webListClear_', 'webListKeep_'].every(f => new RegExp('function ' + f + '\\([^)]*\\) \\{\\n  var refused = peopleOwnerOnly_\\(\\); if \\(refused\\) return refused;').test(LISTS)));
const S = '// ---- QlRules (Quick list, #281) — SHARED VERBATIM', END = '// ---- /QlRules ----';
const blk = s => { const a = s.indexOf(S), b = s.indexOf(END); return a === -1 || b === -1 ? '' : s.slice(a, b + END.length); };
check('the dashboard sorts with the server’s rules, word for word', blk(LISTS).length > 2000 && blk(LISTS) === blk(APP));
check('lists stay out of the morning email, Ahead and Flags', !/LISTS_TAB_|webLists_|lsRows_/.test(['Ahead.js', 'Clashes.js', 'Flags.js'].filter(f => fs.existsSync(path.join(ROOT, f))).map(read).join('\n')));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
