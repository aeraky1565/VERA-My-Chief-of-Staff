// #316 Home Front: "What happens when you save", worked out by the server before saving. The preview and
// the save share one plan (hmTrashPlan_), so what the card says is what the save does; making another home
// the main residence now moves its Tasks at once. Invented homes, dates and Tasks.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const HM = read('Homes.js'), APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html'), WEB = read('WebApp.js');

function fakeSheet(rows) {
  const g = rows.map(r => r.slice());
  return { g, getLastRow: () => g.length, getLastColumn: () => Math.max(...g.map(r => r.length)),
    getRange: (r, c, nr, nc) => { nr = nr || 1; nc = nc || 1; const rg = {
      getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => (g[r - 1 + i] || [])[c - 1 + j] ?? '')),
      getValue: () => (g[r - 1] || [])[c - 1] ?? '',
      setValues: v => { v.forEach((row, i) => { while (g.length < r + i) g.push([]); row.forEach((x, j) => { g[r - 1 + i][c - 1 + j] = x; }); }); return rg; },
      setValue: x => { while (g.length < r) g.push([]); g[r - 1][c - 1] = x; return rg; },
      setNumberFormat: () => rg }; return rg; },
    deleteRow: r => { g.splice(r - 1, 1); }, appendRow: r => g.push(r.slice()) };
}
const TASK_HEADERS = ['ID', 'Task', 'Added Date', 'Due Date', 'Status', 'Recurring', 'Notes', 'Flagged', 'Completed'];
function world(o) {
  const sheets = {
    Homes: fakeSheet([['ID', 'Name', 'Nickname', 'Kind', 'How', 'Address', 'Since', 'Until', 'Victoria', 'Weather', 'Notes', 'Updated', 'Neighborhood']].concat(o.homes || [])),
    'Home Trash': fakeSheet([['Home', 'Stream', 'Days', 'Bins Out', 'Holiday Rule', 'Holidays', 'Skip While Away']].concat(o.trash || [])),
    Tasks: fakeSheet([TASK_HEADERS].concat(o.tasks || [])),
  };
  let n = 100; const calls = { upkeep: 0, swap: 0 };
  const c = { String, Number, Math, Date, Object, Array, JSON, RegExp, isNaN, Logger: { log() {} },
    Session: { getScriptTimeZone: () => 'UTC' }, Utilities: { formatDate: () => '2026-12-24' },
    TABS: { TASKS: 'Tasks', CONTRACTS: 'Contracts' }, TASK_HEADERS,
    getSpreadsheet: () => ({ getSheetByName: name => sheets[name] || null }), ensureSheet: (ss, name) => sheets[name],
    tiSchema_: sh => sh, tiRows_: (sh, w) => sh.g.slice(1).map(r => Array.from({ length: w }, (_, j) => r[j] ?? '')),
    tiLocked_: f => f(), veraLocked_: f => f(), tiRowOf_: (sh, w, id) => { const i = sh.g.findIndex((r, k) => k > 0 && String(r[0]) === id); return i === -1 ? -1 : i + 1; },
    taskNextId_: () => 'T' + (n++) };
  vm.createContext(c); vm.runInContext(HM, c);
  c.hmSwapSheets_ = () => { calls.swap++; return {}; };
  c.huSyncTasks_ = () => { calls.upkeep++; const t = sheets.Tasks.g; for (let i = t.length - 1; i >= 1; i--) if (/VERA home upkeep:H1\|/.test(t[i][6]) && t[i][4] === 'Open') t.splice(i, 1); return {}; };
  if (o.contracts) c.hmContracts_ = () => o.contracts;
  c.__s = sheets; c.__calls = calls;
  return c;
}
const HOMES = [['H1', 'Elm Street', '', 'main', 'Renting', '12 Elm St, Fairfax, VA', '2024-01-01', '', 'Yes', '', '', '', ''], ['H2', 'Oak Court', '', 'second', 'Owning', '4 Oak Ct, Reston, VA', '', '', '', '', '', '', '']];
const TRASH = [['H1', '*', '', '7 PM', 'none', '', 'Yes'], ['H1', 'Trash', 'Tue', '', '', '', '']];
const TASKS = [['T1', 'Take the trash out · for Tue pickup · bins out 7 PM', '2026-12-01', '2026-12-28', 'Open', 'Every Monday', 'VERA home trash:H1|Mon (from Household › Homes › Trash)', '', ''],
  ['T2', 'Clean the gutters', '2026-12-01', '2027-03-01', 'Open', '', 'VERA home upkeep:H1|U1 (from Household › Homes › Upkeep)', '', ''],
  ['T3', 'Call mom', '2026-12-01', '2026-12-30', 'Open', '', '', '', '']];

console.log('\nthe plan');
{
  const c = world({ homes: HOMES, trash: TRASH, tasks: TASKS });
  const rows = c.__s.Tasks.g.slice(1);
  const p = c.hmTrashPlan_('H1', { streams: [{ stream: 'Trash', days: [3] }], binsOut: '7 PM', rule: 'none', holidays: [], skipAway: true }, true, rows, '2026-12-24', { on: false });
  check('a moved pickup: the Monday Task ends, a Tuesday one starts next Tuesday', p.end.length === 1 && p.end[0].night === 1 && p.make.length === 1 && p.make[0].night === 2 && p.make[0].due === '2026-12-29', J(p));
  check('…said as one move', J(c.hmTrashLines_(p, '')) === J(['“Take out” night moves from Monday to Tuesday evening; next: Tue Dec 29']), J(c.hmTrashLines_(p, '')));
  const q = c.hmTrashPlan_('H1', { streams: [{ stream: 'Trash', days: [2] }], binsOut: '7 PM' }, false, rows, '2026-12-24', { on: false });
  check('a home that isn’t the main residence keeps no trash Tasks', q.end.length === 1 && q.make.length === 0 && /^Ends \(Elm Street\): “Take the trash out/.test(c.hmTrashLines_(q, 'Elm Street')[0]));
  const u = c.hmTrashPlan_('H1', { streams: [{ stream: 'Trash', days: [2] }], binsOut: '7 PM' }, true, rows, '2026-12-24', { on: false });
  check('no change: nothing to do', u.end.length === 0 && u.make.length === 0);
  const hand = [['T9', 'Take out trash', '', '2026-12-28', 'Open', 'Every Monday', '', '', '']];
  check('a trash Task you made by hand is not made again', c.hmTrashPlan_('H1', { streams: [{ stream: 'Trash', days: [2] }] }, true, hand, '2026-12-24', { on: false }).make.length === 0);
}

console.log('\ntrash days: the card says what the save does');
{
  const c = world({ homes: HOMES, trash: TRASH, tasks: TASKS });
  const body = { home: 'H1', streams: [{ stream: 'Trash', days: [3] }], binsOut: '7 PM', rule: 'none', holidays: [], skipAway: true };
  const pv = c.webHomeTrashSave_(Object.assign({ preview: '1' }, body));
  check('the preview writes nothing', pv.ok && pv.preview && c.__s.Tasks.g.length === 4 && c.__s['Home Trash'].g.length === 3);
  const r = c.webHomeTrashSave_(body);
  check('…and the save does exactly what it said', J(r.lines) === J(pv.lines) && r.made === 1 && r.ended === 1, J({ pv: pv.lines, r: r.lines }));
  const tasks = c.__s.Tasks.g.slice(1);
  check('…the Monday Task is gone, the Tuesday one is there, other Tasks untouched', !tasks.some(t => /H1\|Mon/.test(t[6])) && tasks.some(t => /VERA home trash:H1\|Tue/.test(t[6]) && t[3] === '2026-12-29' && t[5] === 'Every Tuesday') && tasks.some(t => t[0] === 'T3'));
  const again = c.webHomeTrashSave_(Object.assign({ preview: '1' }, body));
  check('saving the same again: the card says nothing changes', J(again.lines) === J(['No Task changes: the trash Tasks already match.']), J(again.lines));
  const other = world({ homes: HOMES, trash: TRASH.concat([['H2', '*', '', '', 'none', '', 'Yes']]), tasks: TASKS });
  check('another home’s schedule: the card says only the main residence gets Tasks', J(other.webHomeTrashSave_({ preview: '1', home: 'H2', streams: [{ stream: 'Trash', days: [1] }] }).lines) === J(['No Tasks: only the main residence gets trash Tasks.']));
}

console.log('\nmaking another home the main residence');
{
  const c = world({ homes: HOMES, trash: TRASH.concat([['H2', '*', '', '', 'none', '', 'Yes'], ['H2', 'Trash', 'Thu', '', '', '', '']]), tasks: TASKS });
  const pv = c.webHomeMakeMain_({ id: 'H2', preview: '1' });
  check('the preview writes nothing', pv.ok && pv.preview && c.__s.Homes.g[1][3] === 'main' && c.__s.Tasks.g.length === 4);
  check('…and names what follows, what ends and what starts', /^Home address, weather and the weekend memo’s home city switch to Reston/.test(pv.lines[0]) && /Household cheat sheet shows Oak Court’s lines; Elm Street keeps its own sheet/.test(pv.lines[1])
    && pv.lines.some(l => /^Ends \(Elm Street\): “Take the trash out/.test(l)) && pv.lines.some(l => /Elm Street becomes a past home: its 1 upkeep Task end/.test(l)) && pv.lines.some(l => /^New Task \(Oak Court\): “Take the trash out · for Thu pickup”, every wednesday, first Wed Dec 30/.test(l)), J(pv.lines));
  const r = c.webHomeMakeMain_({ id: 'H2' });
  const tasks = c.__s.Tasks.g.slice(1);
  check('the move happens: Oak Court is main, Elm Street past', c.__s.Homes.g[2][3] === 'main' && c.__s.Homes.g[1][3] === 'past');
  check('…its Tasks follow at once: Elm Street’s trash and upkeep end, Oak Court’s trash starts', !tasks.some(t => /H1\|Mon/.test(t[6])) && !tasks.some(t => /upkeep:H1/.test(t[6])) && tasks.some(t => /VERA home trash:H2\|Wed/.test(t[6])) && c.__calls.upkeep === 1, J(tasks.map(t => t[6])));
  check('…and the toast says what the card said', J(r.lines) === J(pv.lines));
  const bare = world({ homes: HOMES, trash: TRASH, tasks: TASKS });
  check('a home with no trash schedule: the card says how its Tasks start', bare.webHomeMakeMain_({ id: 'H2', preview: '1' }).lines.some(l => /Oak Court has no trash schedule yet: add one in Homes › Trash and its Tasks start/.test(l)));
}

console.log('\nsetting up the first home');
{
  const c = world({ homes: [], trash: [], tasks: [TASKS[2]], contracts: [{ id: 'C1', name: 'Elm St lease', home: '', end: '2027-06-30', status: 'Active' }] });
  const pv = c.webHomeSetup_({ preview: '1', name: 'Elm Street', address: '12 Elm St, Fairfax, VA', leaseId: 'C1', streams: [{ stream: 'Trash', days: [2] }], link: true });
  check('the card: main residence, address, the lease, and the trash Task to be made', pv.ok && J(pv.lines.slice(0, 3)) === J(['Elm Street becomes your main residence', 'Home address, weather and the weekend memo’s home city use Fairfax, VA','The lease “Elm St lease” is linked: VERA asks what happens when it ends'])
    && /New Task: “Take the trash out · for Tue pickup”, every monday, first Mon Dec 28/.test(pv.lines[3]) && c.__s.Homes.g.length === 1, J(pv.lines));
}

console.log('\na lease’s end date');
{
  const contracts = [{ id: 'C1', name: 'Elm St lease', category: 'Housing', home: 'H1', end: '2027-06-30', status: 'Active', rentOn: 'Yes' }, { id: 'C2', name: 'Storage unit', category: 'Other', home: '', end: '2027-01-31', status: 'Active' }];
  const c = world({ homes: HOMES, trash: TRASH, tasks: TASKS, contracts });
  check('the main residence’s lease: the Task after it, trash keeps going, rent days follow', J(c.hmContractEndLines_('C1', '2027-08-31')) === J(['The day after Tue Aug 31, 2027, VERA adds a Task: renewed, month to month, or moving?', 'The trash Tasks keep going until you move', 'Rent days on the calendar run to the new end date']), J(c.hmContractEndLines_('C1', '2027-08-31')));
  const norent = world({ homes: HOMES, trash: TRASH, tasks: TASKS, contracts: [Object.assign({}, contracts[0], { rentOn: '' })] });
  check('…with no rent on the calendar, no rent line', J(norent.hmContractEndLines_('C1', '2027-08-31')) === J(['The day after Tue Aug 31, 2027, VERA adds a Task: renewed, month to month, or moving?', 'The trash Tasks keep going until you move']), J(norent.hmContractEndLines_('C1', '2027-08-31')));
  check('a past date is amber', J(c.hmContractEndLines_('C1', '2026-11-30').slice(-1)) === J([{ t: 'That date has passed: the Task comes tonight', warn: true }]));
  check('an unlinked contract, or the same date: no card', J(c.hmContractEndLines_('C2', '2027-03-31')) === '[]' && J(c.hmContractEndLines_('C1', '2027-06-30')) === '[]');
  check('the contract route answers a preview before writing anything', /if \(p\.preview\) return \{ ok: true, preview: true, lines: typeof hmContractEndLines_ === 'function' \? hmContractEndLines_\(id, p\.endDate\) : \[\] \};/.test(WEB)
    && WEB.indexOf('if (p.preview) return') < WEB.indexOf("var sheet = ss.getSheetByName(TABS.CONTRACTS);", WEB.indexOf('function webUpdateContract_')));
}

console.log('\nthe screens');
{
  const blk = (s, a, b) => s.slice(s.indexOf(a), s.indexOf(b));
  const SF = s => blk(s, '// ---- SaveFeedback (#293, #278)', '// ---- /SaveFeedback ----'), HV = s => blk(s, '// ---- HomesView (', '// ---- /HomesView ----');
  check('the preview block is shared word for word, and so is Homes', SF(APP).indexOf('function SavePreview(p)') !== -1 && SF(APP) === SF(LITE) && HV(APP).length > 1000 && HV(APP) === HV(LITE));
  check('the card asks again a moment after a change, and says when it can’t check', /var SF_PREVIEW_MS_=600;/.test(APP) && /Couldn’t check what this changes right now\. You can still save; the toast will say what happened\./.test(APP) && /Checking what this changes…/.test(APP));
  check('amber lines for things to act on', /className:'sf-line'\+\(l\.warn\?' sf-warn':''\),style:l\.warn\?\{color:'#f6d27a'\}:null/.test(APP));
  check('trash days: the card while editing, the toast from the save', /owner&&tf\?h\(SavePreview,\{key:'pv',apiUrl:props\.apiUrl,apiToken:props\.apiToken,body:\{action:'home_trash_save',home:hm\.id/.test(APP) && /flash\(r\.lines&&r\.lines\.length\?'Saved\. '\+sfLinesText_\(r\.lines\)/.test(APP));
  check('make it main: a confirm with the card, not a bare yes/no', /className:'hm-make-main-confirm'[\s\S]{0,200}h\(SavePreview,\{apiUrl:props\.apiUrl,apiToken:props\.apiToken,body:\{action:'home_make_main',id:hm\.id\}\}\)/.test(APP) && !/hm-make-main',disabled:busy,onClick:function\(\)\{if\(window\.confirm/.test(APP));
  check('set up: the card above the button', /h\(SavePreview,\{key:'pv',apiUrl:props\.apiUrl,apiToken:props\.apiToken,body:\{action:'home_setup'/.test(APP));
  check('a contract’s end date: the card while editing', /isEdit&&apiUrl&&form\.endDate&&form\.endDate!==\(contract\.endDate\|\|''\)&&React\.createElement\(SavePreview,\{apiUrl:apiUrl,apiToken:apiToken,how:'get',body:\{action:'update_contract',id:form\.id,endDate:form\.endDate\}\}\)/.test(APP));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
