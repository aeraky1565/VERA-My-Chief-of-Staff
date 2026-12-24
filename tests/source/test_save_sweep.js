// #293 sweep: the saves that change nothing elsewhere still say what happened, green or red, and the
// birthday import says what it added and what it skipped as already there (it no longer adds a twin).
// Invented names and dates.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html'), WEB = read('WebApp.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const fnSrc = (src, name) => { const a = src.indexOf('function ' + name + '('); if (a === -1) return ''; let d = 0, j = src.indexOf('{', src.indexOf(')', a)); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); };

console.log('\nbirthday import');
{
  const rows = [['ID', 'Date', 'Label', 'Person'], ['id_1', '2027-03-04', "Sam's birthday", 'Sam']];
  const sheet = { getLastRow: () => rows.length, getRange: (r, c, nr, nc) => ({ getValues: () => rows.slice(r - 1, r - 1 + nr).map(x => x.slice(c - 1, c - 1 + nc)) }), appendRow: x => rows.push(x) };
  const c = { String, JSON, Date, CONFIG: { SHEET_ID: 'x' }, TABS: { IMPORTANT_DATES: 'Important Dates' }, SpreadsheetApp: { openById: () => ({ getSheetByName: () => sheet }) },
    Utilities: { getUuid: () => 'aaaaaaaa-bbbb', sleep() {} } };
  vm.createContext(c); vm.runInContext(fnSrc(WEB, 'webImportCalendarBirthdays_') + '\n' + fnSrc(WEB, 'bdImportKey_'), c);
  const r = c.webImportCalendarBirthdays_({ parameter: { entries: J([{ person: ' sam ', label: "SAM'S  birthday", date: '2027-03-04' }, { person: 'Lee', label: "Lee's birthday", date: '2027-05-01' }, { person: 'Lee', label: "Lee's birthday", date: '2027-05-01' }]) } });
  check('one already there and one repeated in the list are skipped; the new one is added once', r.ok && r.count === 1 && J(r.added) === '["Lee"]' && J(r.skipped) === '[" sam ","Lee"]' && rows.length === 3, J(r));
  const s = { String, Number, Math, Date, Object, Array, RegExp, JSON, window: { addEventListener() {}, dispatchEvent() {} }, CustomEvent: function() {}, setTimeout, clearTimeout };
  vm.createContext(s); vm.runInContext(APP.slice(APP.indexOf('// ---- SaveFeedback (#293, #278)'), APP.indexOf('// ---- /SaveFeedback ----')), s);
  const say = d => s.sfFx_('birthdayImport', d);
  check('the toast: added, skipped with names, and the reminder', say({ added: 2, skipped: ['Sam'] }) === '🎂 Added 2 birthdays to Important Dates; 1 skipped as already there (Sam). VERA reminds you 30 days ahead of each.', say({ added: 2, skipped: ['Sam'] }));
  check('…nothing new says so', say({ added: 0, skipped: ['Sam', 'Lee'] }) === '🎂 Nothing new to add; 2 skipped as already there (Sam, Lee).', say({ added: 0, skipped: ['Sam', 'Lee'] }));
  check('the import says it, and a failure is red', /sfSay_\(\{msg:sfFx_\('birthdayImport',\{added:r&&r\.count,skipped:\(r&&r\.skipped\)\|\|\[\]\}\)\}\)/.test(APP) && /sfSay_\(\{bad:true,msg:'Birthdays not imported: '\+err\.message\+'\. Nothing changed\.'\}\)/.test(APP));
}

console.log('\nsaves that were quiet');
const sites = [
  ['a habit tick says so', /sfSay_\(\{msg:wasCompleted\?'Unticked for '\+dateStr\+'\.':'✓ Ticked for '\+dateStr\+'\.'\}\)/, 'app'],
  ['habits no longer fail silently', /^(?![\s\S]*catch\(e\)\{\/\* silent \*\/\})/, 'app'],
  ['adding a habit says so', /sfSay_\(\{msg:'✓ Added the habit “'\+nm\+'”\.'\}\)/, 'app'],
  ['removing a habit says its ticks are kept', /sfSay_\(\{msg:'Habit removed\. Its past ticks are kept\.'\}\)/, 'app'],
  ['a loyalty program save says so, red when it fails', /'add_loyalty_program'\},form\);if\(modal\.data\)params\.id=modal\.data\.id;const r=await apiGet[^]*?sfSay_\(\{msg:'✓ Saved '\+\(form\.program\|\|form\.name\|\|'the program'\)\+'\.'\}\)[^]*?sfSay_\(\{bad:true/, 'app'],
  ['…and in lite', /'add_loyalty_program' \}, form\);\s*if \(modal\.data\) params\.id = modal\.data\.id;\s*const r = await apiGet[\s\S]{0,200}sfSay_\(\{ msg: '✓ Saved ' \+ \(form\.program/, 'lite'],
  ['lite’s card save names the card, not a program', /'add_card' \}, form\);\s*if \(modal\.data\) params\.id = modal\.data\.id;\s*const r = await apiGet[\s\S]{0,200}sfSay_\(\{ msg: '✓ Saved ' \+ \(form\.name \|\| form\.card/, 'lite'],
  ['deleting a loyalty program says so', /sfSay_\(\{msg:'Loyalty program deleted\.'\}\)/, 'app'],
  ['…and in lite', /sfSay_\(\{ msg: 'Loyalty program deleted\.' \}\)/, 'lite'],
  ['reopening a chore for others says so', /sfSay_\(\{msg:'↩ Reopened\. It’s back on the list, unpaid\.'\}\)/, 'app'],
  ['a grocery store change says so', /post\(\{action:'grocery_stores_save',stores:o\},function\(\)\{sfSay_\(\{msg:o\[st\.store\]\?/, 'both'],
  ['lite takeouts say so, and a failure is red', /\{ action: 'add_takeout_restaurant' \}[\s\S]{0,120}\.then\(function\(r\) \{ if \(r && r\.ok === false\)[\s\S]{0,120}sfSay_\(\{ msg: '✓ Added '[\s\S]{0,200}\.catch\(function\(e\) \{ sfSay_\(\{ bad: true/, 'lite'],
  ['…no takeout save swallows a failure', /^(?![\s\S]*\{ loadHomeFront\(\); \}\)\.catch\(function\(\) \{\}\))/, 'lite'],
  ['where you parked says what it saved', /var said=body\.action==='ar_spot_clear'\?'Cleared where you parked\.':body\.action==='ar_spot'\?/, 'both'],
];
sites.forEach(([n, re, where]) => {
  const a = re.test(APP), l = re.test(LITE);
  check(n + (where === 'both' ? ' (both dashboards)' : where === 'lite' ? ' (lite)' : ''), where === 'both' ? a && l : where === 'lite' ? l : a);
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
