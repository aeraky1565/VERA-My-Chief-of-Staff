// Health › Care › Eyes (Eyes.js): reading a prescription (powers, axis, the unsure ones), the expiry
// defaults, a new prescription becoming the current one with the old as history, the photo saved to
// Drive, the read route (Claude stubbed, image or PDF), contacts supply from orders and the reorder
// date, the nightly flags opening and closing, the usual items and orders, the eye exam from
// Appointments, chat's eye_rx, and the routes. Every name and figure is invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const EY = read('Eyes.js'), DS = read('DriveSave.js'), WEB = read('WebApp.js'), CHAT = read('Chat.js'), CODE = read('Code.js'), TI = read('TripIdeas.js'), NR = read('NightlyRunner.js');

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

const STORE = { Flags: [['Key']], Tasks: [['ID', 'Task', 'Added Date', 'Due Date', 'Status', 'Recurring', 'Notes', 'Flagged', 'Completed']] }, FILES = [], FOLDERS = [], CLAUDE = [], FLAGS = [], BOOKED = [];
let CLAUDE_REPLY = '{}', CLAUDE_CODE = 200, OWNER = 'Owner', CONFIG_PEOPLE = '';
function fakeSheet(name) {
  const grid = STORE[name];
  return { getName: () => name, getLastRow: () => grid.length, getMaxRows: () => grid.length + 50,
    getDataRange: () => ({ getValues: () => grid.map(r => r.slice()) }),
    getRange: (r, c, nr, nc) => ({
      getValues: () => Array.from({ length: nr || 1 }, (_, i) => Array.from({ length: nc || 1 }, (_, j) => ((grid[r - 1 + i] || [])[c - 1 + j]) ?? '')),
      setValues: v => { v.forEach((row, i) => row.forEach((x, j) => { while (grid.length < r + i) grid.push([]); grid[r - 1 + i][c - 1 + j] = x; })); },
      setFontWeight() { return this; }, setBackground() { return this; }, setFontColor() { return this; }, setNumberFormat() { return this; } }),
    appendRow: row => { grid.push(row.slice()); }, deleteRow: r => { grid.splice(r - 1, 1); }, setFrozenRows() {} };
}
const DRIVE_STATE = {};
const ss = { getSheetByName: n => STORE[n] ? fakeSheet(n) : null, insertSheet: n => { STORE[n] = []; return fakeSheet(n); } };
const S = {
  getSpreadsheet: () => ss, TABS: { FLAGS: 'Flags', TASKS: 'Tasks' }, TASK_HEADERS: ['ID', 'Task', 'Added Date', 'Due Date', 'Status', 'Recurring', 'Notes', 'Flagged', 'Completed'],
  taskNextId_: (sh, key) => 'TASK-' + key + '-' + String(STORE.Tasks.length).padStart(2, '0'), veraLocked_: fn => fn(),
  webApptBook_: e => { BOOKED.push(e.parameter); STORE.Tasks.push(['TASK-B' + BOOKED.length, 'Call to book ' + e.parameter.type, '2026-11-20', '2026-11-20', 'Open', '', 'VERA appt book:' + e.parameter.person.toLowerCase() + '|' + e.parameter.type.toLowerCase(), '', '']); return { ok: true, made: true }; }, CLAUDE_API_URL: 'https://example.test/claude', CLAUDE_MODEL: 'm', getApiKey: () => 'k',
  fetchTracked_: (src, url, o) => { CLAUDE.push(JSON.parse(o.payload)); return { getResponseCode: () => CLAUDE_CODE, getContentText: () => J({ content: [{ text: CLAUDE_REPLY }] }) }; },
  Session: { getScriptTimeZone: () => 'UTC' },
  Utilities: { getUuid: () => String(Math.random()).slice(2, 10) + '-' + String(Math.random()).slice(2, 10), formatDate: (d, tz, f) => '2026-11-20',
    base64Decode: s => Buffer.from(s, 'base64'), base64Encode: b => Buffer.from(b).toString('base64'), newBlob: (bytes, mime, name) => ({ bytes, mime, name, getName: () => name }) },
  // The Drive service with "files VERA creates" (DriveSave.js): VERA's own folder, made once and remembered.
  Drive: { Files: {
    list: o => ({ files: FOLDERS.filter(f => o.q.indexOf("name = '" + f.name + "'") !== -1).map(f => ({ id: f.id })) }),
    create: (meta, blob) => { if (!blob) { const f = { id: 'FOLDER' + (FOLDERS.length + 1), name: meta.name }; FOLDERS.push(f); return { id: f.id }; }
      FILES.push({ folder: (FOLDERS.find(f => f.id === meta.parents[0]) || {}).name, parent: meta.parents[0], name: meta.name, mime: blob.mime }); return { id: 'FILE' + FILES.length }; } } },
  DriveApp: { getFileById: id => ({ getMimeType: () => 'image/jpeg', getBlob: () => ({ getBytes: () => [1, 2, 3] }), getUrl: () => 'https://drive.test/' + id }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }, Logger: { log() {} },
  peopleOwnerName_: () => OWNER, getConfigValues: () => ({ eyes_people: CONFIG_PEOPLE }),
  getHouseholdInfoData_: () => ({ sections: [{ section: 'Insurance', subsections: [{ subsection: 'Vision – Pat' }, { subsection: 'Vision – Sam' }] }] }),
  cvPeople_: secs => secs[0].subsections.map(s => s.subsection.split(' – ')[1]),
  getHealthAppointments_: () => [{ person: 'Sam', type: 'Eye Exam', provider: 'Dr. Iris', lastVisit: '2025-12-01', nextDue: '2026-12-01', daysUntil: 11, scheduledNext: null },
    { person: 'Pat', type: 'Dental', provider: 'Dr. Chu', lastVisit: '2026-05-01', nextDue: '2026-11-01', daysUntil: -19 }],
  upsertKeyedFlags_: (sheet, prefix, source, wanted, day) => { FLAGS.push({ prefix, source, wanted: JSON.parse(J(wanted)), day }); },
  // DriveSave.js remembers the folders it made (state bundle DRIVE).
  veraStateGet_: b => Object.assign({}, DRIVE_STATE[b] || {}), veraStateSet_: (b, p) => { DRIVE_STATE[b] = Object.assign({}, DRIVE_STATE[b] || {}, p); },
};
vm.createContext(S);
S.veraAiFetch_ = (task, o) => S.fetchTracked_('anthropic', 'https://api.anthropic.com/v1/messages', o);   // the AI gateway (AiGateway.js), forwarded to this test's fake
S.prRead_ = (task, o) => { const r = o.ai(), c = r.getResponseCode(); let t = ''; try { t = JSON.parse(r.getContentText()).content[0].text || ''; } catch (e) {} return c === 200 ? { ok: true, source: 'ai', text: t, code: 200 } : { ok: false, code: c, error: 'AI is off' }; };   // PhotoRead.js with no OCR text: the AI path, as before
vm.runInContext(extractFn(CODE, 'ensureSheet'), S);
['tiSchema_', 'tiRows_', 'tiRowOf_', 'tiMintId_', 'tiLocked_'].forEach(n => vm.runInContext(extractFn(TI, n), S));
vm.runInContext(EY, S); vm.runInContext(DS, S);
const run = (expr, vars) => { Object.assign(S, vars || {}); return vm.runInContext(expr, S); };

console.log('\nreading the numbers');
check('powers are written as the optician writes them', J(['-2.25', '+0.50', 'pl', '−1.75', '2'].map(x => run('eyPower_(X)', { X: x }))) === '["-2.25","+0.50","0.00","-1.75","+2.00"]');
let c = run('eyRxClean_("glasses", R, [])', { R: { odSph: '-2.25', odCyl: '-0.50', odAxis: '180', osSph: '−2.00', osCyl: '-0.75', osAxis: '170', pd: '63' } });
check('a clean glasses prescription has nothing to check', J(c.unsure) === '[]' && c.values.osSph === '-2.00' && c.values.odAxis === '180' && c.values.pd === '63', J(c));
c = run('eyRxClean_("glasses", R, ["osAxis"])', { R: { odSph: '-2.30', odCyl: '-0.50', odAxis: '', osSph: '-2', osAxis: '190', osCyl: '-0.75', odAdd: '-1', pd: '30' } });
check('off-step powers, an axis over 180, a negative ADD, a strange PD and what the reader marked are all to check', ['odSph', 'osAxis', 'odAdd', 'pd', 'odAxis'].every(f => c.unsure.includes(f)) && c.values.odSph === '-2.30', J(c.unsure));
c = run('eyRxClean_("contacts", R, [])', { R: { odSph: '-4.50', osSph: '-4.75', bc: '8.5', dia: '14.1' } });
check('an axis over 180 is marked on its own', run('eyRxClean_("glasses", {odSph:"-1.00", odCyl:"-0.50", odAxis:"190"}, []).unsure.join()') === 'odAxis');
check('contacts: BC and DIA in range; no PD field', J(c.unsure) === '[]' && c.values.bc === '8.5' && !('pd' in c.values), J(c));
check('a BC or DIA out of range is to check', run('eyRxClean_("contacts", {odSph:"-1.00", bc:"12", dia:"20"}, []).unsure.join()') === 'bc,dia');
check('expiry: typed wins; else glasses 2 years and contacts 1 year from the exam', run('eyExpiry_("glasses","2026-03-10","")') === '2028-03-10' && run('eyExpiry_("contacts","2026-03-10","")') === '2027-03-10' && run('eyExpiry_("glasses","2026-03-10","2027-01-01")') === '2027-01-01' && run('eyExpiry_("glasses","","")') === '');
check('what changed from the last one', J(run('eyDiff_("glasses", A, B)', { A: { odSph: '-2.25', osSph: '-2.00' }, B: { odSph: '-2.50', osSph: '-2.00' } })) === '[{"field":"odSph","from":"-2.25","to":"-2.50"}]');
check('copy text for an online order', run('eyCopyText_(R)', { R: { kind: 'glasses', odSph: '-2.25', odCyl: '-0.50', odAxis: '180', osSph: '-2.00', pd: '63', expires: '2027-03-12' } }) === 'OD -2.25 -0.50 x180 · OS -2.00 · PD 63 · expires 2027-03-12');

console.log('\nwho');
check('before anything is saved, the people are the household’s, from the cheat sheet', J(run('webGetEyes_().people')) === '["Pat","Sam"]', J(run('webGetEyes_().people')));
console.log('\nreading a photo');
CLAUDE_REPLY = 'Here it is: ' + J({ odSph: '-2.50', odCyl: '-0.50', odAxis: '180', osSph: '-2.25', osCyl: '-0.75', osAxis: '170', pd: '63', exam: '2026-03-10', doctor: 'Dr. Lee, Bright Eye', unsure: ['osAxis'] });
let r = run('webEyeRead_(B)', { B: { kind: 'glasses', imageBase64: 'aGVsbG8=', mime: 'image/jpeg' } });
check('VERA reads the photo: numbers, the exam, the doctor, and what it wasn’t sure of', r.ok && r.values.odSph === '-2.50' && J(r.unsure) === '["osAxis"]' && r.exam === '2026-03-10' && /Dr\. Lee/.test(r.doctor), J(r));
check('…it sends the photo as an image, and nothing is saved', CLAUDE[CLAUDE.length - 1].messages[0].content[0].type === 'image' && (STORE['Eye Rx'] || []).length <= 1);
run('webEyeRead_(B)', { B: { kind: 'contacts', imageBase64: 'aGVsbG8=', mime: 'application/pdf' } });
check('a PDF goes as a document, and contacts ask for BC and DIA', CLAUDE[CLAUDE.length - 1].messages[0].content[0].type === 'document' && /"bc","dia"/.test(CLAUDE[CLAUDE.length - 1].messages[0].content[1].text));
check('not a photo, too big, or no file is refused', /isn’t a photo/.test(run('webEyeRead_(B).error', { B: { imageBase64: 'aGk=', mime: 'text/plain' } })) && /over 10 MB/.test(run('webEyeRead_(B).error', { B: { imageBase64: 'a'.repeat(14000001), mime: 'image/png' } })) && /No photo/.test(run('webEyeRead_({}).error')));
CLAUDE_CODE = 529; check('the reader being down says so, and you can type instead', /type the numbers/.test(run('webEyeRead_(B).error', { B: { imageBase64: 'aGk=', mime: 'image/png' } }))); CLAUDE_CODE = 200;
CLAUDE_REPLY = 'sorry'; check('nothing readable says so', /couldn’t make out a prescription/.test(run('webEyeRead_(B).error', { B: { imageBase64: 'aGk=', mime: 'image/png' } })));

console.log('\nsaving');
r = run('webEyeSave_(B)', { B: { person: 'Pat', kind: 'glasses', values: { odSph: '-2.25', osSph: '-2.00', pd: '63' }, exam: '2025-03-12', doctor: 'Dr. Lee', imageBase64: 'aGVsbG8=', mime: 'image/jpeg' } });
check('saving keeps the photo in Docs › Files › Prescriptions and the row in Eye Rx, with the expiry worked out', r.ok && FILES.length === 1 && FILES[0].parent === S.VERA_DRIVE_IDS_.prescriptions && /Pat glasses 2025-03-12/.test(FILES[0].name) && FOLDERS.length === 0 && r.expires === '2027-03-12' && STORE['Eye Rx'].length === 2, J(r));
check('the next one goes to the same folder, and no folder is made', (run('webEyeSave_(B)', { B: { person: 'Sam', kind: 'glasses', values: { odSph: '-1.00' }, exam: '2026-01-01', imageBase64: 'aGk=', mime: 'image/png' } }), FOLDERS.length === 0 && FILES.length === 2 && FILES[1].parent === S.VERA_DRIVE_IDS_.prescriptions));
check('Eyes and Notes save through the Drive service by kind, not DriveApp folders', !/DriveApp\.(createFolder|getFoldersByName)/.test(EY) && /veraDriveSave_\(EY_FOLDER_,/.test(EY) && /var EY_FOLDER_ = 'prescriptions'/.test(EY) && !/DriveApp\.(createFolder|getFoldersByName)/.test(read('Notes.js')) && /veraDriveSave_\(f\.note\.vault \? 'vault' : NT_PICTURES_FOLDER_,/.test(read('Notes.js')));
check('the manifest asks for full Drive (so VERA writes into the Docs › Files folders you made) and turns the Drive service on', (m => m.oauthScopes.includes('https://www.googleapis.com/auth/drive') && !m.oauthScopes.includes('https://www.googleapis.com/auth/drive.readonly') && m.dependencies.enabledAdvancedServices.some(s => s.serviceId === 'drive' && s.userSymbol === 'Drive'))(JSON.parse(read('appsscript.json'))));
check('marked numbers aren’t saved until you’ve checked them', /Check the marked/.test(run('webEyeSave_(B).error', { B: { person: 'Pat', kind: 'glasses', values: { odSph: '-2.30' } } })) && run('webEyeSave_(B).ok', { B: { person: 'Sam', kind: 'contacts', values: { odSph: '-4.50', osSph: '-4.75', bc: '8.5', dia: '14.1' }, exam: '2026-01-05', lens: 'Dailies', confirmed: true } }) === true);
check('no numbers, no person, a formula-like name are refused', /at least the sphere/.test(run('webEyeSave_(B).error', { B: { person: 'Pat', kind: 'glasses', values: {} } })) && /Whose/.test(run('webEyeSave_({}).error')) && /can’t start with =/.test(run('webEyeSave_(B).error', { B: { person: '=X', values: { odSph: '-1' } } })));
run('webEyeSave_(B)', { B: { person: 'Pat', kind: 'glasses', values: { odSph: '-2.50', osSph: '-2.25', pd: '63' }, exam: '2026-03-10', doctor: 'Dr. Lee' } });
let d = run('webGetEyes_()');
const patG = d.current.filter(x => x.person === 'Pat' && x.kind === 'glasses');
check('the newest exam is the current one; the older one is history, with its photo', patG.length === 1 && patG[0].odSph === '-2.50' && d.history.length === 1 && d.history[0].odSph === '-2.25' && d.history[0].photo === 'FILE1', J(d.history));
check('each current one carries the copy text', /^OD -2.50 · OS -2.25 · PD 63/.test(patG[0].copy), patG[0].copy);
check('the people come from the household cheat sheet; the “Owner” placeholder is never one', J(d.people) === '["Pat","Sam"]', J(d.people));
OWNER = 'Pat'; CONFIG_PEOPLE = 'Kim';
check('…the owner’s real name and Config eyes_people join without repeats', J(run('webGetEyes_().people')) === '["Pat","Sam","Kim"]', J(run('webGetEyes_().people')));
OWNER = 'Owner'; CONFIG_PEOPLE = '';
check('the eye exam comes from Appointments (not the dentist)', J(d.exams.map(x => x.person + ':' + x.type)) === '["Sam:Eye Exam"]');
check('the photo opens as a data URL', /^data:image\/jpeg;base64,/.test(run('webEyePhoto_(E).dataUrl', { E: { parameter: { id: d.history[0].id } } })));

console.log('\nwhat you buy, orders and the supply');
check('a usual item: needs whose and what; lenses per pack is a number; each lens lasts a month, 2 weeks or a day; a link is https', run('webEyeUsualSave_(B).ok', { B: { person: 'Sam', what: 'Contacts', brand: 'Monthly One', lensesPerPack: '6', lensLife: 'month', store: 'Costco', link: 'https://shop.test/x' } }) === true
  && /Lenses per pack/.test(run('webEyeUsualSave_(B).error', { B: { person: 'Sam', what: 'Contacts', lensesPerPack: 'lots' } })) && /a month, 2 weeks or a day/.test(run('webEyeUsualSave_(B).error', { B: { person: 'Sam', what: 'Contacts', lensLife: 'year' } }))
  && /https/.test(run('webEyeUsualSave_(B).error', { B: { person: 'Sam', what: 'Contacts', link: 'shop.test' } })));
check('Eye Usual’s columns are Lenses per pack and Each lens lasts', J(STORE['Eye Usual'][0]) === J(['ID', 'Person', 'What', 'Brand', 'Lenses per pack', 'Each lens lasts', 'Store', 'Link', 'Price']) && STORE['Eye Usual'][1][4] === '6' && STORE['Eye Usual'][1][5] === 'month');
check('how long a lens lasts, from what’s typed (old numbers are days)', J(['month', '2 weeks', 'daily', '30', '14', '1', '', 'bi-weekly'].map(x => run('eyLife_(X)', { X: x }))) === '["month","2weeks","day","month","2weeks","day","month","2weeks"]');
check('an order: date, boxes per eye and the day it arrived checked', run('webEyeOrderLog_(B).ok', { B: { person: 'Sam', date: '2026-09-01', what: 'Contacts', boxes: '1', store: 'Costco', cost: '70' } }) === true
  && /Pick the order date/.test(run('webEyeOrderLog_(B).error', { B: { person: 'Sam', date: 'soon' } })) && /Boxes per eye/.test(run('webEyeOrderLog_(B).error', { B: { person: 'Sam', boxes: 'x' } }))
  && /on or after the order/.test(run('webEyeOrderLog_(B).error', { B: { person: 'Sam', date: '2026-09-01', received: '2026-08-01' } })));
check('Eye Orders gets a Received column', J(STORE['Eye Orders'][0].slice(-1)) === '["Received"]' && STORE['Eye Orders'][1][9] === '');
d = run('webGetEyes_()');
check('not arrived yet: on the way, no count; ordered 80 days ago', d.supply.Sam.onWay === true && d.supply.Sam.pending[0].days === 80 && !('lastsTo' in d.supply.Sam), J(d.supply.Sam));
const ord = d.orders[0].id;
check('marking it received: before the order date is refused', /before it was ordered/.test(run('webEyeOrderReceived_(B).error', { B: { id: ord, date: '2026-08-01' } })));
check('…on a day after it is saved', run('webEyeOrderReceived_(B).ok', { B: { id: ord, date: '2026-09-08' } }) === true && STORE['Eye Orders'][1][9] === '2026-09-08');
d = run('webGetEyes_()');
let sp = d.supply.Sam;
check('the count starts the day they arrived, in pairs: 1 box of 6 = 6 pairs', sp.received === '2026-09-08' && sp.pairs === 6 && sp.pair === 1, J(sp));
check('…the next change is pair 2, due a month after it arrived, and overdue until ticked', J(sp.nextChange) === J({ k: 2, of: 6, due: '2026-10-08', overdue: true }));
check('…an unticked change counts from today, so later dates wait for it', sp.starts[1] === '2026-11-20' && sp.lastsTo === '2027-04-20', J(sp.starts));
const U6 = [{ person: 'A', what: 'Contacts', lensesPerPack: '6', lensLife: 'month', store: 'Costco' }], O1 = [{ id: 'E1', person: 'A', what: 'Contacts', date: '2026-11-19', boxes: '1', received: '2026-12-07' }];
const T = k => 'VERA eyes:change|A|E1|' + k;
// Every change ticked on its day up to today, unless the ticks are given.
const onTime = today => { const o = {}; for (let k = 2; k <= 6; k++) { const due = run('eyAddMonths_("2026-12-07", N)', { N: k - 1 }); if (due <= today) o[T(k)] = due; } return o; };
const sup = (today, ticks, rx, exam, O, U) => run('eySupply_("A", O, U, D, K, R, X)', { O: O || O1, U: U || U6, D: today, K: ticks || onTime(today), R: rx === undefined ? '2027-09-10' : rx, X: exam || null });
let s1 = sup('2026-12-10');
check('the real-life case: arrived Dec 7, 6 pairs → runs out Jun 7; reorder May 7 (1 month); High from May 24', s1.lastsTo === '2027-06-07' && s1.reorderOn === '2027-05-07' && s1.highOn === '2027-05-24' && s1.rxFirst === false && s1.nextChange.due === '2027-01-07', J(s1));
check('…the new prescription is expected Sep 10 → ready ≈ Sep 30 → order ≈ Oct 7; about 4 pairs bridge to it; book the exam by Jul 10', s1.examOn === '2027-09-10' && s1.rxReadyOn === '2027-09-30' && s1.newOrderOn === '2027-10-07' && s1.bridge === 4 && s1.bookExamOn === '2027-07-10' && s1.examBooked === false);
s1 = sup('2027-02-01', { [T(2)]: '2027-01-17' });
check('ticking pair 2 ten days late moves every later date ten days', s1.pair === 2 && s1.nextChange.due === '2027-02-17' && s1.lastsTo === '2027-06-17' && s1.reorderOn === '2027-05-17', J(s1));
check('a tick for pair 3 before pair 2 doesn’t count', sup('2027-02-01', { [T(3)]: '2027-01-20' }).pair === 1);
check('2 boxes per eye = 12 pairs; 3 boxes = 18: each order is its own size', sup('2026-12-10', {}, '', null, [Object.assign({}, O1[0], { boxes: '2' })]).pairs === 12 && sup('2026-12-10', {}, '', null, [Object.assign({}, O1[0], { boxes: '3' })]).lastsTo === '2028-06-07');
check('the prescription expiring first: 2 months ahead, book the exam first', (x => x.rxFirst && x.reorderOn === '2027-04-07' && x.bridge === 0)(sup('2026-12-10', {}, '2027-05-01')));
check('an exam on the calendar replaces the expected one', (x => x.examBooked && x.examOn === '2027-08-20' && x.newOrderOn === '2027-09-16')(sup('2026-12-10', {}, '2027-09-10', { on: '2027-08-20' })));
check('2-week lenses go 14 days a pair; dailies count days and have no change to tick', (x => x.starts[1] === '2026-12-21' && x.lastsTo === '2027-03-01')(sup('2026-12-10', {}, '', null, null, [Object.assign({}, U6[0], { lensLife: '2weeks' })]))
  && (x => x.nextChange === null && x.pair === 4 && x.lastsTo === '2027-03-07')(sup('2026-12-10', {}, '', null, null, [Object.assign({}, U6[0], { lensesPerPack: '90', lensLife: 'day' })])));
const O2 = O1.concat([{ id: 'E2', person: 'A', what: 'Contacts', date: '2027-05-01', boxes: '1', received: '2027-05-10' }]);
s1 = sup('2027-05-20', undefined, '', null, O2);
check('a box that arrives early waits for the current lenses: it starts when they run out', s1.orderId === 'E1' && s1.queued === 1 && s1.lastsTo === '2027-12-07', J(s1));
check('logging the next order (not arrived) counts as ordered', sup('2027-05-10', {}, '', null, O1.concat([{ id: 'E3', person: 'A', what: 'Contacts', date: '2027-05-09', boxes: '2' }])).ordered === true);
check('no usual contacts with lenses per pack, or no order → nothing', run('eySupply_("A", [], U, "2026-12-10")', { U: U6 }) === null && run('eySupply_("A", O, [], "2026-12-10")', { O: O1 }) === null);

console.log('\nthe Tasks');
const plan = (s, today, seen) => run('eyTaskPlan_("A", S1, T, SEEN, false)', { S1: s, T: today, SEEN: seen || {} });
let tp = plan(sup('2026-12-10'), '2026-12-10');
check('the next change is a Task “Change contacts · pair 2 of 6”, due a month after they arrived, tagged', J(tp.map(t => [t.text, t.due, t.tag])) === J([['Change contacts · pair 2 of 6', '2027-01-07', 'VERA eyes:change|A|E1|2']]), J(tp));
check('…made once: a Task with that tag (any status) is enough', plan(sup('2026-12-10'), '2026-12-10', { 'VERA eyes:change|A|E1|2': true }).length === 0);
tp = plan(sup('2027-05-07', { [T(2)]: '2027-01-07', [T(3)]: '2027-02-07', [T(4)]: '2027-03-07', [T(5)]: '2027-04-07' }), '2027-05-07');
check('on the reorder day: “Reorder contacts · Costco”, with how many pairs bridge to the new prescription', tp.some(t => t.text === 'Reorder contacts · Costco' && t.due === '2027-05-07' && /about 4 pairs to bridge/.test(t.notes) && /Oct 2027/.test(t.notes)), J(tp));
check('…not before it', !plan(sup('2027-05-06'), '2027-05-06').some(t => /Reorder/.test(t.text)));
check('…not once the next order is logged', !plan(sup('2027-05-10', {}, '', null, O1.concat([{ id: 'E3', person: 'A', what: 'Contacts', date: '2027-05-09', boxes: '2' }])), '2027-05-10').some(t => /Reorder/.test(t.text)));
check('the prescription first: “Book eye exam, then reorder contacts”', plan(sup('2027-04-08', undefined, '2027-05-01'), '2027-04-08').some(t => t.text === 'Book eye exam, then reorder contacts'));
check('after the exam on the calendar: “Order contacts on the new prescription · 12 months”, due a week after it’s ready', (x => x && x.due === '2027-09-17' && x.tag === 'VERA eyes:neworder|A|2027-08-21')(plan(sup('2027-08-22', undefined, '2027-09-10', { on: '2027-08-21' }), '2027-08-22').filter(t => /new prescription/.test(t.text))[0]));
check('…not before the exam', !plan(sup('2027-08-20', undefined, '2027-09-10', { on: '2027-08-21' }), '2027-08-20').some(t => /new prescription/.test(t.text)));
check('the tags read back: ticks from Done change Tasks (the day ticked), every tag seen', J(run('eyTicks_(R)', { R: [['x', 'Change', '', '2027-01-07', 'Done', '', 'VERA eyes:change|A|E1|2 (from Health › Care › Eyes) …', '', '2027-01-09'], ['y', 'Change', '', '2027-02-09', 'Open', '', 'VERA eyes:change|A|E1|3 (from Health › Care › Eyes)', '', '']] })) === '{"VERA eyes:change|A|E1|2":"2027-01-09"}'
  && J(run('eyTagsSeen_(R)', { R: [['x', '', '', '', 'Open', '', 'VERA eyes:reorder|Mary Ann|E1 (from Health › Care › Eyes) The last…'], ['y', '', '', '', 'Done', '', 'Water plants']] })) === '{"VERA eyes:reorder|Mary Ann|E1":true}');

console.log('\nthe nightly flags and Tasks');
const chg = () => STORE.Tasks.filter(r => /VERA eyes:change\|Sam\|/.test(r[6]));
check('marking it received made Sam’s change Task straight away, tagged; an overdue one is due today', chg().length === 1 && chg()[0][1] === 'Change contacts · pair 2 of 6' && chg()[0][3] === '2026-11-20' && /^VERA eyes:change\|Sam\|EO-\w+\|2 \(from Health › Care › Eyes\)/.test(chg()[0][6]) && chg()[0][4] === 'Open', J(chg()));
const bk0 = BOOKED.length;
let res = run('checkEyes_()');
let w = FLAGS[FLAGS.length - 1];
check('nightly: no reorder flag while the supply lasts; a prescription far from expiry raises nothing', w.prefix === 'EYES|' && w.source === 'Eyes' && J(w.wanted) === '{}', J(w.wanted));
const samBooked = () => BOOKED.filter(x => x.person === 'Sam').length;
check('…Sam’s prescription expires in under 2 months, so a “book it” Task came (once); nothing is made twice', chg().length === 1 && samBooked() === 1 && BOOKED.length === bk0 && res.tasks === 0, J(BOOKED));
run('checkEyes_()');
check('…and nothing new the next night', chg().length === 1 && samBooked() === 1);
chg()[0][4] = 'Done'; chg()[0][8] = '2026-11-20';
run('eySyncTasks_()');
check('ticking it makes pair 3, due a month from the tick', chg().length === 2 && chg()[1][1] === 'Change contacts · pair 3 of 6' && chg()[1][3] === '2026-12-20', J(chg()));
check('ticking a change Task in Tasks runs it straight away', /notes\.indexOf\('VERA eyes:change\|'\) !== -1\) \{ try \{ eySyncTasks_\(\);/.test(WEB));
const fl = run('eyFlags_([], {A: S1, B: S2}, "2027-05-25")', { S1: sup('2027-05-25'), S2: Object.assign(sup('2027-05-10'), { ordered: true }) });
check('from the reorder date: a flag with the run-out date; High from 2 weeks out; none once ordered', /A’s contacts run out in 13 days/.test(fl['EYES|supply|A'].flag) && fl['EYES|supply|A'].urgency === 'High' && /runs out 2027-06-07/.test(fl['EYES|supply|A'].reason) && !fl['EYES|supply|B'], J(fl));
check('…Medium before that', run('eyFlags_([], {A: S1}, "2027-05-07")', { S1: sup('2027-05-07') })['EYES|supply|A'].urgency === 'Medium');
check('…the prescription first says to book the exam', /A: book the eye exam, then reorder contacts/.test(run('eyFlags_([], {A: S1}, "2027-04-10")', { S1: sup('2027-04-10', undefined, '2027-05-01') })['EYES|supply|A'].flag));
check('“Did your contacts arrive?” 14 days after ordering, not before', (f => /Did A’s contacts arrive\?/.test((f['EYES|arrive|P1'] || {}).flag) && !f['EYES|arrive|P2'])(run('eyFlags_([], {A: {onWay: true, pending: [{id: "P1", date: "2027-01-01", days: 14}, {id: "P2", date: "2027-01-10", days: 5}]}}, "2027-01-15")')));
const rxSoon = [{ id: 'C9', person: 'Kim', kind: 'contacts', exam: '2026-01-15', expires: '2027-01-15' }];
const BK = BOOKED.length;
run('eySyncTasks_(D)', { D: { today: '2026-11-20', people: ['Kim'], current: rxSoon, supply: {}, exams: [] } });
check('2 months before the prescription expires with no exam booked: Appointments’ “Call … to book” Task, once', BOOKED.length === BK + 1 && BOOKED[BK].person === 'Kim' && BOOKED[BK].type === 'Eye Exam');
run('eySyncTasks_(D)', { D: { today: '2026-11-21', people: ['Kim'], current: rxSoon, supply: {}, exams: [] } });
check('…not again while that Task is there', BOOKED.length === BK + 1);
run('eySyncTasks_(D)', { D: { today: '2026-11-20', people: ['Lee'], current: [{ id: 'C8', person: 'Lee', kind: 'contacts', exam: '2026-01-15', expires: '2027-01-15' }], supply: {}, exams: [{ person: 'Lee', type: 'Eye Exam', scheduledNext: '2026-12-30' }] } });
check('…nor when the exam is already on the calendar', BOOKED.length === BK + 1);
const soon = run('eyFlags_(R, {}, "2026-11-20")', { R: [{ id: 'X', person: 'Pat', kind: 'contacts', expires: '2026-12-20', doctor: 'Dr. Lee' }, { id: 'Y', person: 'Sam', kind: 'glasses', expires: '2026-11-10' }] });
check('45 days before expiry: a flag; past it: High', /Pat’s contacts prescription expires in 30 days/.test(soon['EYES|exp|X'].flag) && soon['EYES|exp|Y'].urgency === 'High' && /expired 10 days ago/.test(soon['EYES|exp|Y'].flag), J(soon));
check('all fine → nothing wanted, so the old flags close', J(run('eyFlags_([], {Sam: S1}, "2026-12-10")', { S1: sup('2026-12-10') })) === '{}');
check('checkEyes_ runs nightly, next to the refills', /S\('checkRefills_', 1, function\(\) \{ checkRefills_\(\); \}\),\s*S\('checkEyes_', 1, function\(\) \{ checkEyes_\(\); \}\),/.test(NR));

console.log('\nremoving, chat, routes');
const oid = run('webGetEyes_().orders[0].id');
check('an order, a usual item and a prescription can be removed', run('webEyeOrderDelete_(B).ok', { B: { id: oid } }) === true && /already gone/.test(run('webEyeOrderDelete_(B).error', { B: { id: oid } })) && run('webEyeDelete_(B).ok', { B: { id: d.history[0].id } }) === true);
check('chat: the current prescriptions as text', /Pat · glasses \(exam 2026-03-10\): OD -2\.50 · OS -2\.25 · PD 63/.test(run('eyChatText_("Pat")')) && /No eye prescriptions saved for Kim/.test(run('eyChatText_("Kim")')));
check('chat has eye_rx and feeds the answer back', /ACTION:eye_rx\|\{person or blank\}/.test(CHAT) && /else if \(type === 'eye_rx'\) \{\s*executed\.push\('EYE_RX:' \+ eyChatText_/.test(CHAT) && /x\.indexOf\('EYE_RX:'\) === 0/.test(CHAT));
check('routes: GET eyes and eye_photo; POST read, save, delete, usual, orders (both of you may)', /case 'eyes':\s+return jsonOut_\(webGetEyes_\(\)\);/.test(WEB) && /case 'eye_photo':\s+return jsonOut_\(webEyePhoto_\(e\)\);/.test(WEB)
  && ['eye_read', 'eye_save', 'eye_delete', 'eye_usual_save', 'eye_usual_delete', 'eye_order_log', 'eye_order_delete', 'eye_order_received'].every(a => new RegExp("case '" + a + "':\\s+return jsonOut_\\(webEye\\w+_\\(body\\)\\);").test(WEB)));
check('no real names in Eyes.js', !/Ahmed|Victoria/.test(EY));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
