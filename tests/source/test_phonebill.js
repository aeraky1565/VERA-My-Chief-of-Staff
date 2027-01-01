// Money › Phone plan · Next bill (Dec 30): reading the Verizon bill screenshots and writing one
// "Bill due" column into the phone tracker in its own pattern. Every name and figure is invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const PP = read('PhonePlan.js'), WEB = read('WebApp.js'), GW = read('AiGateway.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const PEOPLE = ['Pat', 'Sam', 'Lee', 'Kim', 'Ray', 'Ana', 'Max'];
// An invented tracker shaped like the real one: two months written, an empty next heading.
function tracker(opts) {
  opts = opts || {};
  const G = [['Bill breakdown by person'], ['', 'Bill due 11/13', 'Bill due 12/13'].concat(opts.noNext ? [] : ['Bill due 1/13'])], F = [[], []];
  PEOPLE.forEach((p, i) => { G.push([p, 40 + i, 50 + i, opts.janDone ? 60 : '']); F.push(['', '=' + (40 + i), '=' + (50 + i) + (p === 'Lee' ? '+7*C12' : ''), opts.janDone ? '=60' : '']); });
  G.push(['Insurance', 0, 0, '']); F.push(['', '=70-7*B12', '=70-7*C12', '']);
  G.push(['Total Plan Due', 371, 441, opts.janDone ? 420 : '']); F.push(['', '=sum(B3:B10)', '=sum(C3:C10)', opts.janDone ? '=sum(D3:D10)' : '']);
  G.push(['Insurance Share', 10, 10, '']); F.push(['', '=70/7', '=70/7', '']);
  G.push(['Total Bill Checksum', 371, 441, '']); F.push(['', 371, 441, '']);
  G.push([]); F.push([]); G.push(['If it makes it easier']); F.push([]);
  G.push(['', 'Bill due 11/13', 'Bill due 12/13']); F.push(['', '=B2', '=C2']);
  G.push(['Bill 1 - Pat', 40, 50]); F.push(['', '=B3', '=C3']);
  G.push(['Bill 3 - Group (Lee, Kim & Max)', 1, 1]); F.push(['', '=B5+B6+B9', '=C5+C6+C9']);
  G.push([]); F.push([]);
  G.push(['Our total', 1, 1]); F.push(['', '=sum(B17, B18)', '=sum(C17, C18)']);
  return { G, F };
}
const c = { Math, String, Number, Object, Array, JSON, RegExp, isNaN, parseFloat };
vm.createContext(c); vm.runInContext(PP, c);
const run = (e, v) => { Object.assign(c, v || {}); return vm.runInContext(e, c); };

console.log('\nfinding the rows and the next column');
let T = tracker();
let L = run('phnLayout_(G, F)', { G: T.G, F: T.F });
check('people, Insurance, Total Plan Due, Insurance Share, checksum', L.ok && L.people.map(p => p.name).join() === PEOPLE.join() && L.insRow === 9 && L.totalRow === 10 && L.shareRow === 11 && L.checkRow === 12, J(L));
check('the rows copied from the month before: the payment heading, Bill rows, Our total', J(L.copyRows) === J([15, 16, 17, 19]), J(L.copyRows));
let at = run('phnNextCol_(L)', { L });
check('the next bill is the empty heading you typed (no new heading)', at.col === 3 && at.label === 'Bill due 1/13' && !at.header && !at.written && at.prevCol === 2, J(at));
check('last month’s choice is read from its formulas (who uses the share cell)', J(run('phnSharePayers_(L, F, 2)', { L, F: T.F })) === J(['Lee']));
T = tracker({ noNext: true }); L = run('phnLayout_(G, F)', { G: T.G, F: T.F }); at = run('phnNextCol_(L)', { L });
check('no heading yet: the next column gets “Bill due 1/13”', at.col === 3 && at.label === 'Bill due 1/13' && at.header, J(at));
T = tracker({ janDone: true }); L = run('phnLayout_(G, F)', { G: T.G, F: T.F }); at = run('phnNextCol_(L)', { L });
check('…and a month already written is the one after it', at.label === 'Bill due 2/13' && at.header && at.prevCol === 3, J(at));

console.log('\nthe column, in the tracker’s own pattern');
T = tracker(); L = run('phnLayout_(G, F)', { G: T.G, F: T.F }); at = run('phnNextCol_(L)', { L });
const lines = PEOPLE.map((p, i) => ({ person: p, amount: 10 + i }));
const cells = (inp) => run('phnColumnCells_(L, F, at, X)', { L, F: T.F, at, X: inp });
let r = cells({ lines, items: [{ name: 'Insurance', amount: 70, payers: ['Lee'] }], total: 161 });
const cell = (row) => (r.cells.find(x => x.row === row) || {}).value;
check('one payer: their line + n × the share, the rest plain', r.ok && cell(2) === '=10' && cell(4) === '=12+7*D12' && cell(8) === '=16', J(r));
check('Insurance = amount − n × share, Total = sum, Share = amount ÷ n, checksum typed', cell(9) === '=70-7*D12' && cell(10) === '=sum(D3:D10)' && cell(11) === '=70/7' && cell(12) === 161);
check('Bill rows, heading and Our total copied from the month before, moved to this column', cell(15) === '=D2' && cell(16) === '=D3' && cell(17) === '=D5+D6+D9' && cell(19) === '=sum(D17, D18)');
r = cells({ lines, items: [{ name: 'Insurance', amount: 70, payers: PEOPLE.slice() }], total: 161 });
check('everyone: each line + the share (like July)', r.ok && r.cells.slice(0, 7).every(x => /\+D12$/.test(x.value) && !/\*D12/.test(x.value)), J(r.cells.slice(0, 7)));
r = cells({ lines, items: [{ name: 'Insurance', amount: 70, payers: ['Pat', 'Sam', 'Lee'] }], total: 161 });
check('three of seven: each + (7/3) × the share', r.ok && cell(2) === '=10+(7/3)*D12' && cell(5) === '=13', J(r.cells.slice(0, 4)));
r = cells({ lines, items: [{ name: 'Insurance', amount: 70, payers: ['Lee'] }, { name: 'Loyalty credit', amount: -7, payers: PEOPLE.slice() }], total: 154 });
check('another account-wide item goes straight into its payers’ cells', r.ok && cell(2) === '=10+-7/7' && cell(4) === '=12+7*D12+-7/7', J(r.cells.slice(0, 3)));
r = cells({ lines, items: [{ name: 'Insurance', amount: 70, payers: ['Lee'] }], total: 160 });
check('not the Verizon total to the cent: refused, with how far apart', !r.ok && /\$1\.00 apart/.test(r.error), r.error);
r = cells({ lines: lines.slice(1), items: [{ name: 'Insurance', amount: 70, payers: ['Lee'] }], total: 151 });
check('a person with no line: refused, named', !r.ok && /No line for Pat/.test(r.error), r.error);
r = cells({ lines: lines.concat([{ person: 'Zed', amount: 5 }]), items: [], total: 96 });
check('a name that isn’t in the tracker: refused', !r.ok && /“Zed” isn’t one of the people/.test(r.error), r.error);
r = cells({ lines: lines.concat([{ person: '', amount: 5 }]), items: [{ name: 'Insurance', amount: 70, payers: ['Lee'] }], total: 161 });
check('a line left out doesn’t count', r.ok, r.error);
r = cells({ lines, items: [{ name: 'Insurance', amount: 70, payers: [] }], total: 161 });
check('nobody picked to pay an item: refused', !r.ok && /Pick who pays Insurance/.test(r.error));

console.log('\nreading the bill');
const m = run('phnMatchLines_(R, P)', { R: { lines: [{ name: "Pat's iPhone", amount: '10.00' }, { name: 'SAM', amount: 11 }, { name: 'Line 8', amount: 5 }], accountWide: [{ name: 'Device protection', amount: 70 }], total: '161.00', unsure: ['Line 8'] }, P: PEOPLE });
check('a Verizon line is matched when it contains the person’s name', m.lines[0].person === 'Pat' && m.lines[1].person === 'Sam' && m.lines[0].amount === 10, J(m.lines));
check('…a line VERA can’t match is left for you to pick', m.lines[2].person === '' && m.lines[2].label === 'Line 8');
check('account-wide items, the total, and what it wasn’t sure of come back', m.items[0].name === 'Device protection' && m.items[0].amount === 70 && m.total === 161 && m.unsure[0] === 'Line 8');

console.log('\nthe routes, with a fake tracker and AI');
T = tracker();
const writes = [];
const sheet = { getDataRange: () => ({ getValues: () => T.G.map(x => x.slice()), getFormulas: () => T.G.map((row, i) => row.map((_, j) => (T.F[i] || [])[j] || '')) }),
  getRange: (row, col) => ({ setFormula: f => writes.push([row, col, f]), setValue: v => writes.push([row, col, v]) }) };
let AI = null;
Object.assign(c, { getConfigValues: () => ({ phone_plan_sheet_id: 'phone-test' }), SpreadsheetApp: { openById: () => ({ getSheets: () => [sheet] }) },
  tiLocked_: fn => fn(), getApiKey: () => 'k', CLAUDE_MODEL: 'm', veraAiFetch_: (task, o) => { AI = { task, body: JSON.parse(o.payload) }; return { getResponseCode: () => 200, getContentText: () => J({ content: [{ text: J({ lines: PEOPLE.map((p, i) => ({ name: p, amount: 10 + i })), accountWide: [{ name: 'Insurance', amount: 70 }], total: 161 }) }] }) }; } });
let nx = run('webPhoneBillNext_()');
check('next: the label, people and last month’s payer', nx.ok && nx.label === 'Bill due 1/13' && !nx.written && J(nx.people) === J(PEOPLE) && J(nx.lastPayers) === J(['Lee']) && nx.lastInsurance === 70, J(nx));
r = run('webPhoneBillRead_({ files: [{ imageBase64: "data:image/jpeg;base64,QUJD", mime: "image/jpeg" }] })');
check('read: the screenshots go to the AI as images, nothing else kept', AI.task === 'phone_bill_read' && AI.body.messages[0].content[0].type === 'image' && AI.body.messages[0].content[0].source.data === 'QUJD' && r.ok && r.lines.length === 7 && r.total === 161, J(r).slice(0, 200));
check('read: no screenshot → asks for one', run('webPhoneBillRead_({ files: [] })').ok === false);
r = run('webPhoneBillWrite_(X)', { X: { label: 'Bill due 1/13', lines, items: [{ name: 'Insurance', amount: 70, payers: ['Lee'] }], total: 161 } });
check('write: the column goes in as formulas (1-based rows and columns), and says what it saved', r.ok && writes.some(w => w[0] === 5 && w[1] === 4 && w[2] === '=12+7*D12') && writes.some(w => w[0] === 13 && w[2] === 161) && /Saved Bill due 1\/13 in the phone tracker: 7 lines, Insurance \$70\.00 \(Lee\), total \$161\.00 matches Verizon/.test(r.saved), r.saved || r.error);
writes.length = 0;
r = run('webPhoneBillWrite_(X)', { X: { label: 'Bill due 2/13', lines, items: [], total: 91 } });
check('write: a stale label is refused (the tracker moved on)', !r.ok && /next bill is now Bill due 1\/13/.test(r.error) && !writes.length);
T = tracker({ janDone: true });
nx = run('webPhoneBillNext_()');
check('next offers fixing the bill just written', nx.label === 'Bill due 2/13' && nx.lastLabel === 'Bill due 1/13', J(nx));
L = run('phnLayout_(G, F)', { G: T.G, F: T.F }); at = run('phnNextCol_(L, true)', { L });
check('fixing it: that column again, the pattern from the month before', at.col === 3 && at.written && at.prevCol === 2 && !at.header, J(at));
r = run('webPhoneBillWrite_(X)', { X: { label: 'Bill due 1/13', redo: true, lines, items: [{ name: 'Insurance', amount: 70, payers: ['Lee'] }], total: 161 } });
check('write: fixing a month already in the sheet needs Replace', !r.ok && r.written && /already in the sheet/.test(r.error) && !writes.length, J(r));
r = run('webPhoneBillWrite_(X)', { X: { label: 'Bill due 1/13', redo: true, replace: true, lines, items: [{ name: 'Insurance', amount: 70, payers: ['Lee'] }], total: 161 } });
check('…and with Replace it writes that column and says Replaced', r.ok && /^Replaced Bill due 1\/13/.test(r.saved) && writes.some(w => w[1] === 4 && w[2] === '=12+7*D12'), r.saved || r.error);
check('routes wired, and the AI task is a photo task', /case 'phone_bill_next':\s+return jsonOut_\(webPhoneBillNext_\(\)\)/.test(WEB) && /case 'phone_bill_read':\s+return jsonOut_\(webPhoneBillRead_\(body\)\)/.test(WEB)
  && /case 'phone_bill_write':\s+return jsonOut_\(peopleOwnerOnly_\(\) \|\| webPhoneBillWrite_\(body\)\)/.test(WEB) && /phone_bill_read: \{ tier: 'fast',  f: 'photos' \}/.test(GW));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
