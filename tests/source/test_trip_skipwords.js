// Trip skip words (Dec 28): a calendar title with a trip word is a trip even when it also has a skip
// word ("Potential Trip - Eid in Egypt"), and skip words match whole words only ("Heidelberg" is not Eid).
// Invented titles.
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const PTO = fs.readFileSync(path.join(ROOT, 'PTO.js'), 'utf8');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
function fnSrc(src, name) { const a = src.indexOf('function ' + name + '('); if (a === -1) throw new Error('not found: ' + name); let d = 0, j = src.indexOf('{', src.indexOf(')', a)); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); }
const c = { String, RegExp }; vm.createContext(c); vm.runInContext(fnSrc(PTO, 'ptoTravelSkip_'), c);
const IGN = ['ramadan', 'eid', 'lent', 'holiday', 'observance', 'fast', 'christmas', 'hanukkah', 'diwali', 'passover'];
const REQ = ['trip', 'vacation', 'travel', 'holiday', 'cruise', 'getaway', 'visit', 'tour'];
const why = (t, i, r) => c.ptoTravelSkip_(t.toLowerCase(), i === undefined ? IGN : i, r === undefined ? REQ : r);

console.log('\na trip word wins over a skip word');
check('"Potential Trip - Eid in Egypt" is a trip', why('Potential Trip - Eid in Egypt') === '', why('Potential Trip - Eid in Egypt'));
check('"Christmas in Lisbon Trip" is a trip', why('Christmas in Lisbon Trip') === '');
check('"Holiday in Crete" is a trip (Holiday is both)', why('Holiday in Crete') === '');

console.log('\nobservances stay out');
check('"✦ 🌙 Ramadan" is skipped', why('✦ 🌙 Ramadan') === 'ignored');
check('"Eid al-Fitr" is skipped', why('Eid al-Fitr') === 'ignored');
check('"Lent" is skipped', why('Lent') === 'ignored');

console.log('\nwhole words only');
check('"Heidelberg Tour" is a trip', why('Heidelberg Tour') === '');
check('"Heidelberg week" is not skipped as Eid; just no trip word', why('Heidelberg week') === 'nokeyword', why('Heidelberg week'));
check('"Breakfast club weekend" is not skipped as Fast', why('Breakfast club weekend') === 'nokeyword');
check('"Silent retreat" is not skipped as Lent', why('Silent retreat') === 'nokeyword');

console.log('\nno trip words set (old behaviour)');
check('anything not skipped counts', why('Lake week', IGN, []) === '');
check('a skip word still skips', why('Eid with family', IGN, []) === 'ignored');
check('a word inside another word does not skip', why('Heidelberg week', IGN, []) === '');

console.log('\nthe calendar scan uses it');
check('getUpcomingTravel_ asks ptoTravelSkip_ and counts no-keyword titles', /var skipWhy = ptoTravelSkip_\(labelLow, travelIgnore, travelRequire\);\n    if \(skipWhy === 'ignored'\) continue;\n    if \(skipWhy === 'nokeyword'\) \{ noKeyword\+\+; continue; \}/.test(PTO));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
