// The Lite Layout tab (LiteLayout.js) and the Access sync in the dashboard's order (People.js). Pins:
//  - parse: both sections by their header rows, "slot 2", ticks, a bad screen id or a row with no person noted;
//  - one person's layout by name, any case; nobody listed → null;
//  - the seed: both sections, today's bar (Today 1, Lists 2, Chat 3, Trips 4), no top row, groups from "Kitchen › meal plan";
//  - the tab is made once, never rewritten; whoami sends the layout to dashboard-lite only;
//  - accessSyncPlan_: rows in the catalog's order, ticks kept by Id, a moved row (was) keeps its ticks,
//    Area and Tab follow the catalog, rows the catalog lacks (and duplicates, and blank ids) stay at the end.
// Invented names.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const PEOPLE = read('People.js'), LL = read('LiteLayout.js'), SS = read('SheetStyle.js');

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n))
                             : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;

function mkSheet(v) {
  const sh = { v: v.map(r => r.slice()), boxes: [], name: '',
    getLastRow: () => sh.v.length, getLastColumn: () => sh.v.reduce((m, r) => Math.max(m, r.length), 0),
    getRange: (r, c, nr, nc) => ({
      getValues: () => Array.from({ length: nr || 1 }, (_, i) => Array.from({ length: nc || 1 }, (_, k) => { const row = sh.v[r - 1 + i] || []; const x = row[c - 1 + k]; return x === undefined ? '' : x; })),
      setValues: vals => { vals.forEach((row, i) => { while (sh.v.length < r + i) sh.v.push([]); row.forEach((x, k) => { sh.v[r - 1 + i][c - 1 + k] = x; }); }); },
      insertCheckboxes: () => { sh.boxes.push([r, c]); }, setBackground: function() { return this; }, setFontColor: function() { return this; },
      setFontWeight: function() { return this; }, setFontSize: function() { return this; } }),
    clearContents: () => { sh.v = []; }, setFrozenRows: () => {}, setFrozenColumns: () => {}, setColumnWidths: () => {}, setColumnWidth: () => {}, setTabColor: () => {} };
  return sh;
}
function ctx(sheets, people) {
  const logs = [], made = [];
  const ss = { getSheetByName: n => sheets[n] || null, insertSheet: n => { made.push(n); sheets[n] = mkSheet([]); sheets[n].name = n; return sheets[n]; } };
  const c = { String, Array, Object, JSON, Math, Number, isNaN, parseInt, Date, RegExp,
    getSpreadsheet: () => ss, veraLog_: (...a) => logs.push(a), __logs: logs, __made: made, __sheets: sheets,
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => J({ people: people || [] }), setProperty: () => {} }) } };
  vm.createContext(c);
  vm.runInContext(PEOPLE + '\n' + LL, c);
  return c;
}
const run = (c, expr) => vm.runInContext('JSON.parse(JSON.stringify(' + expr + '))', c);

console.log('\nreading the tab');
{
  const c = ctx({});
  c.rows = [
    ['Main tabs', '', '', '', '', '', ''],
    ['Person', 'Main tab', 'Label', 'Icon', 'Order', 'Top row', 'Bottom bar'],
    ['Robin', 'overview', 'Today', '🌅', 1, true, 'slot 1'],
    ['Robin', 'Finances', 'Money', '💰', 2, 'TRUE', ''],
    ['robin', 'chat', '', '', '3', false, 9],
    ['', 'projects', '', '', '', '', ''],
    ['', '', '', '', '', '', ''],
    ['Screens', '', '', '', '', '', ''],
    ['Person', 'Screen', 'Main tab', 'Group', 'Order', 'Label', 'Note'],
    ['Robin', 'Shopping/Cheat', 'finances', 'Cards', 13, '', 'moved'],
    ['Robin', 'finances/cards', '', '', '', 'Card perks', ''],
    ['Robin', 'cheat', 'finances', '', '', '', ''],
    ['Kit', 'health/eyes', 'family', 'Care', 4, '', ''],
  ];
  const p = run(c, 'liteLayoutParse_(rows)');
  const r = p.people.robin;
  check('main tabs: ids in lower case, ticks (TRUE as text counts), "slot 1", a slot past 4 ignored', J(r.mains.map(m => [m.id, m.top, m.bar, m.order])) === J([['overview', true, 1, 1], ['finances', true, null, 2], ['chat', false, null, 3]]), J(r.mains));
  check('one person whatever the case of their name', r.name === 'Robin' && r.mains.length === 3);
  check('screens: an id in any case; a blank Main tab is the screen’s own', J(r.screens.map(s => [s.screen, s.main, s.group, s.order, s.label])) === J([['shopping/cheat', 'finances', 'Cards', 13, ''], ['finances/cards', 'finances', '', null, 'Card perks']]), J(r.screens));
  check('a row with no person, or a screen that isn’t tab/screen, is noted by row', p.problems.length === 2 && /Row 6/.test(p.problems[0]) && /Row 12/.test(p.problems[1]), J(p.problems));
  check('another person’s rows are theirs', J(p.people.kit.screens) === J([{ screen: 'health/eyes', main: 'family', group: 'Care', order: 4, label: '' }]));
  check('a person’s layout, by name in any case', run(c, 'liteLayoutFor_(liteLayoutParse_(rows), "ROBIN")').mains.length === 3);
  check('nobody listed, or no tab: null', run(c, 'liteLayoutFor_(liteLayoutParse_(rows), "Sam")') === null && run(c, 'liteLayoutFor_(liteLayoutParse_([]), "Robin")') === null);
}

console.log('\nthe tab VERA first writes');
{
  const c = ctx({});
  c.cat = [{ id: 'overview', area: 'Today', tab: '(main tab)' }, { id: 'chat', area: 'Chat', tab: '(main tab)' }, { id: 'shopping', area: 'Shopping', tab: '(main tab)' },
           { id: 'travel', area: 'Travel', tab: '(main tab)' }, { id: 'home_front', area: 'Home', tab: '(main tab)' },
           { id: 'lite_shopping/lists', area: 'Shopping', tab: 'Lists › lists' }, { id: 'lite_home_front/meal_plan', area: 'Home', tab: 'Kitchen › meal plan' },
           { id: 'lite_home_front/recipes', area: 'Home', tab: 'Kitchen › recipes' }, { id: 'lite_home_front/household', area: 'Home', tab: 'House › household' }];
  const v = run(c, 'liteLayoutSeed_(cat, ["Robin"])');
  const back = run(c, 'liteLayoutFor_(liteLayoutParse_(liteLayoutSeed_(cat, ["Robin"])), "Robin")');
  check('both sections, each with its header', v[1][1] === 'Main tab' && v.some(r => r[0] === 'Person' && r[1] === 'Screen') && v[0][0] === 'Main tabs');
  check('today’s bar (Today 1, Lists 2, Chat 3, Trips 4), no top row, icons', J(back.mains.map(m => [m.id, m.bar, m.top])) === J([['overview', 1, false], ['chat', 3, false], ['shopping', 2, false], ['travel', 4, false], ['home_front', null, false]])
        && v[2][3] === '🌅', J(back.mains));
  check('screens in their standard places: the group from "Kitchen › meal plan", order counted per tab', J(back.screens.map(s => [s.screen, s.main, s.group, s.order])) === J([['shopping/lists', 'shopping', 'Lists', 1], ['home_front/meal_plan', 'home_front', 'Kitchen', 1], ['home_front/recipes', 'home_front', 'Kitchen', 2], ['home_front/household', 'home_front', 'House', 3]]), J(back.screens));
  check('no names: the headers only', run(c, 'liteLayoutSeed_(cat, [])').filter(r => r[0] && !/^(Main tabs|Screens|Person)$/.test(r[0])).length === 0);

  const people = [{ name: 'Sam', owner: true, view: 'full' }, { name: 'Robin', view: 'lite' }, { name: 'Kit', view: 'full' }];
  const made = run(c, 'liteLayoutEnsure_(cat, ' + J(people) + ')');
  const sh = c.__sheets['Lite Layout'];
  check('made once, for everyone on Lite but the owner', made === true && sh && sh.v.filter(r => r[0] === 'Robin').length > 0 && !sh.v.some(r => r[0] === 'Sam' || r[0] === 'Kit'));
  check('…the Top row cells get checkboxes', sh.boxes.length === 5 && sh.boxes.every(b => b[1] === 6), J(sh.boxes));
  sh.v[3][5] = true;
  check('never rewritten once it exists (your edits stay)', run(c, 'liteLayoutEnsure_(cat, ' + J(people) + ')') === false && sh.v[3][5] === true && c.__made.length === 1);
  check('no catalog yet: nothing made', run(ctx({}), 'liteLayoutEnsure_([], [])') === false);
  check('SheetStyle leaves it alone (two header rows of its own)', /var SS_SKIP_\s*=\s*\['Config', 'Access', 'Lite Layout'\]/.test(SS));
}

console.log('\nwhoami sends the layout to Lite');
{
  const sheets = { 'Lite Layout': mkSheet([['Person', 'Main tab', 'Label', 'Icon', 'Order', 'Top row', 'Bottom bar'], ['Robin', 'health', 'Health', '🩺', 1, true, '']]) };
  const c = ctx(sheets, [{ name: 'Robin', view: 'lite', hashes: [] }]);
  c._veraWho_ = { name: 'Robin', owner: false, view: 'lite' };
  vm.runInContext('_veraWho_ = { name: "Robin", owner: false, view: "lite" }; peopleRead_ = function() { return { people: [] }; }; accessAll_ = function() { return { full: [], lite: [], guest: [], legacy: [] }; };', c);
  const lite = run(c, 'webWhoami_({ parameter: { dash: "lite" } })'), full = run(c, 'webWhoami_({ parameter: { dash: "full" } })');
  check('dash=lite: their layout', lite.ok && !!lite.layout && J(lite.layout.mains.map(m => m.id)) === J(['health']), J(lite.layout));
  check('dash=full: none', !('layout' in full));
}

console.log('\nthe Access sync, in the dashboard’s order');
{
  const c = ctx({});
  c.v = [['Area', 'Tab', 'Id', 'Sam', 'Robin'], ['Opens on', '(their first tab)', 'opens_on', 'home', 'overview'],
         ['Home', '(main tab)', 'home', true, true], ['Travel', 'Plan › aria', 'travel/aria', true, false],
         ['Family', 'Health › prescriptions', 'lite_family/prescriptions', true, false],
         ['Old', 'gone', 'old/page', false, true], ['Home', '(main tab)', 'home', false, false], ['Note', 'typed', '', 'x', 'y']];
  c.cat = [{ id: 'home', area: 'Home', tab: '(main tab)' }, { id: 'pto', area: 'PTO Planner', tab: '(main tab)' },
           { id: 'lite_health/prescriptions', area: 'Health', tab: 'Care › prescriptions', was: 'lite_family/prescriptions' },
           { id: 'travel/aria', area: 'Travel', tab: 'Plan › ARIA' }];
  const p = run(c, 'accessSyncPlan_(v, cat, ["Sam", "Robin"])');
  check('rows in the catalog’s order, the Opens on row first', J(p.values.slice(1, 6).map(r => r[2])) === J(['opens_on', 'home', 'pto', 'lite_health/prescriptions', 'travel/aria']), J(p.values.map(r => r[2])));
  check('ticks kept by Id: Robin still can’t see ARIA', p.values[5][4] === false && p.values[1][4] === 'overview');
  check('a moved page keeps its old row’s ticks, under its new Id and Area', J(p.values[4]) === J(['Health', 'Care › prescriptions', 'lite_health/prescriptions', true, false]) && p.moved === 1, J(p.values[4]));
  check('Tab follows the catalog', p.values[5][1] === 'Plan › ARIA');
  check('a new page is ticked for everyone', J(p.values[3]) === J(['PTO Planner', '(main tab)', 'pto', true, true]) && p.addedRows === 1);
  check('rows the catalog lacks, a duplicate and a typed row stay, at the end, as they were', J(p.values.slice(6).map(r => r[2] + ':' + r[3])) === J(['old/page:false', 'home:false', ':x']), J(p.values.slice(6)));
  check('it changed, so it’s written', p.changed === true);
  c.v2 = p.values;
  const again = run(c, 'accessSyncPlan_(v2, cat, ["Sam", "Robin"])');
  check('a second sync changes nothing', again.changed === false && again.addedRows === 0 && again.moved === 0);
  check('the old Id is kept when it’s still a page of its own', run(c, 'accessSyncPlan_(v, [{ id: "lite_family/prescriptions", area: "Family", tab: "x" }, { id: "lite_health/prescriptions", area: "Health", tab: "y", was: "lite_family/prescriptions" }], ["Sam", "Robin"])').moved === 0);
  const none = run(c, 'accessSyncPlan_(v, [], ["Sam", "Robin", "Kit"])');
  check('an empty catalog moves no rows (only adds a person)', J(none.values.map(r => r[2])) === J(c.v.map(r => r[2])) && J(none.addedCols) === J(['Kit']) && none.changed === true);
  check('the catalog keeps a well-formed "was", and drops a bad one', J(run(c, 'accessCleanCatalog_([{ id: "lite:lite_health/eyes", was: "lite_family/eyes" }, { id: "lite:lite_health/x", was: "bad id!" }])').map(e => e.was || '')) === J(['lite_family/eyes', ''])
        && run(c, 'accessCatalogFor_([{ id: "lite:lite_health/eyes", area: "Health", tab: "t", was: "lite_family/eyes" }], "lite")')[0].was === 'lite_family/eyes');
  check('the sync makes the Lite Layout tab once', /layoutMade = liteLayoutEnsure_\(accessCatalogFor_\(cat, 'lite'\), d\.people\);/.test(PEOPLE) && /plan\.changed \|\| !had/.test(PEOPLE));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
