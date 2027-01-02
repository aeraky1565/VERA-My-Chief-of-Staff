// Reach out (ReachOut.js): call/text reminders as one Google Task on the day. Pins the occasions and
// their dates (fixed days, rules, Eid al-Fitr from Ramadan mode, Eid al-Adha from its table), the task's
// title and notes (one per occasion, phones from People), personal dates that opt in, the nightly run
// (today and tomorrow, once, main list), saving an occasion (replace, custom, remove), the Important
// Dates column and save words, and the wiring. Invented people and numbers.
const fs = require('fs'), vm = require('vm'), path = require('path');
const PTS_DATES_ = (() => { const P = require('fs').readFileSync(require('path').join(process.env.VERA_ROOT || require('path').join(__dirname, '..', '..'), 'PTOStrategy.js'), 'utf8'); const f = n => { const s = P.indexOf('function ' + n + '('); return P.slice(s, P.indexOf('\n', s)); }; return 'var _ptsAddMemo_ = {}, _ptsDowMemo_ = {};\n' + f('ptsAdd_') + '\n' + f('ptsDays_'); })();   // the shared date helpers (PTOStrategy.js)
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const J = JSON.stringify;
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const safe = (f, d) => { try { return f(); } catch (e) { return d === undefined ? { __err: e.message } : d; } };
const extract = (src, name) => { const at = src.indexOf('function ' + name + '('); if (at === -1) return ''; const end = src.indexOf('\n}\n', at) + 3; return src.slice(at, end); };
const RO = read('ReachOut.js'), ID = read('ImportantDates.js'), RM = read('Ramadan.js'), WEB = read('WebApp.js'), NR = read('NightlyRunner.js'), CODE = read('Code.js'), APP = read('docs/app.js');

function sheet(rows) {
  const sh = { rows,
    getLastRow: () => sh.rows.length,
    getRange: (r, c, nr, nc) => ({ getValues: () => sh.rows.slice(r - 1, r - 1 + nr).map(x => { const o = x.slice(c - 1, c - 1 + nc); while (o.length < nc) o.push(''); return o; }) }),
    appendRow: r => sh.rows.push(r.slice()), deleteRow: r => sh.rows.splice(r - 1, 1) };
  return sh;
}
const ROH = ['ID', 'Occasion', 'Rule', 'Person ID', 'Name', 'How', 'Updated'];
function ctx(o) {
  o = o || {};
  const store = {}, inserted = [], sheets = { 'Reach Out': sheet([ROH].concat(o.rows || [])) };
  const c = { String, Object, JSON, Array, Date, Math, RegExp, Error, Number, isNaN, parseInt,
    Logger: { log() {} }, Utilities: { formatDate: () => o.today || '2026-12-31' }, Session: { getScriptTimeZone: () => 'UTC' },
    getSpreadsheet: () => ({ getSheetByName: n => sheets[n] || null }), ensureSheet: (ss, n) => sheets[n], tiSchema_: s => s,
    tiLocked_: f => f(), veraIdTail_: (() => { let k = 0; return s => s + (++k); })(),
    getConfigValues: () => o.cfg || {}, rmStarts_: () => o.starts || ['2026-02-18', '2027-02-08'],
    veraStoreGet_: k => (k in store ? store[k] : null), veraStoreSet_: (k, v) => { store[k] = String(v); },
    webGetAddressBook_: () => ({ people: o.people || [] }), webGetImportantDates_: () => ({ dates: o.dates || [] }),
    gtLists_: () => [{ id: 'L1', title: 'My Tasks' }], gtDefaultList_: () => o.list || '',
    gtInsert_: (list, t) => { inserted.push(Object.assign({ list }, t)); return { id: 'T' + inserted.length }; } };
  c.__store = store; c.__ins = inserted; c.__sheets = sheets;
  vm.createContext(c);
  const tables = ['WEEKDAY_NAMES_', 'MONTH_NAMES_', 'ORDINAL_WORDS_'].map(n => { const at = ID.indexOf('var ' + n + ' ='); return at === -1 ? '' : ID.slice(at, ID.indexOf('};', at) + 2); }).join('\n');
  vm.runInContext(tables + '\n' + ['parseDateRule_', 'nthWeekdayOfMonth_', 'easterSunday_', 'occurrenceInYear_'].map(n => extract(ID, n)).join('\n'), c);
  vm.runInContext(['rmText_', 'rmAdd_', 'rmNum_', 'rmPeriods_'].map(n => extract(RM, n)).join('\n') + '\nvar RM_DAYS_ = 30;', c);
  vm.runInContext(extract(read('TripIdeas.js'), 'tiRows_'), c);
  vm.runInContext(PTS_DATES_, c);
  vm.runInContext(RO, c);
  return c;
}
const PEOPLE = [{ id: 'P1', name: 'Mona Example', phone: '+20 100 000 0041', memberType: 'Adult' }, { id: 'P2', name: 'Samir Example', phone: '+20 100 000 0087', memberType: 'Adult' },
  { id: 'P3', name: 'Lina Sample', phone: '+20 100 000 0012', memberType: 'Adult' }, { id: 'P4', name: 'Hadi Sample', phone: '', memberType: 'Adult' }, { id: 'PC', name: 'Power Co', phone: '1-800', memberType: 'Company' }];

console.log('\nwhen each occasion falls');
{
  const c = ctx();
  check('New Year’s, Christmas: fixed days', c.roDateIn_('01-01', 2027) === '2027-01-01' && c.roDateIn_('12-25', 2027) === '2027-12-25');
  check('Mother’s Day 2nd Sun of May; Father’s Day 3rd Sun of June; Thanksgiving 4th Thu of Nov', c.roDateIn_('2nd sun of may', 2027) === '2027-05-09' && c.roDateIn_('3rd sun of jun', 2027) === '2027-06-20' && c.roDateIn_('4th thu of nov', 2027) === '2027-11-25',
    [c.roDateIn_('2nd sun of may', 2027), c.roDateIn_('3rd sun of jun', 2027), c.roDateIn_('4th thu of nov', 2027)].join());
  check('Eid al-Fitr from Ramadan mode’s dates (start + 30)', c.roDateIn_('eid-fitr', 2027, ['2027-02-08'], {}) === '2027-03-10', c.roDateIn_('eid-fitr', 2027, ['2027-02-08'], {}));
  check('…with Ramadan’s day shift', c.roDateIn_('eid-fitr', 2027, ['2027-02-08'], { ramadan_shift_2027: '1' }) === '2027-03-11');
  check('Easter: worked out each year (Mar 28, 2027; Apr 16, 2028)', c.roDateIn_('easter +0d', 2027) === '2027-03-28' && c.roDateIn_('easter +0d', 2028) === '2028-04-16', c.roDateIn_('easter +0d', 2027));
  check('Orthodox Easter (Pascha): Julian reckoning, in Gregorian dates (Apr 12, 2026; May 2, 2027; Apr 16, 2028; Apr 28, 2030)', ['2026-04-12', '2027-05-02', '2028-04-16', '2030-04-28'].every((d, i) => c.roDateIn_('orthodox-easter', [2026, 2027, 2028, 2030][i]) === d), [2026, 2027, 2028, 2030].map(y => c.roDateIn_('orthodox-easter', y)).join());
  check('…outside 1900-2099 gives nothing', c.roPascha_(2100) === '' && c.roPascha_('x') === '');
  check('Eid al-Adha from its table; a year not in it gives nothing', c.roDateIn_('eid-adha', 2027) === '2027-05-16' && c.roDateIn_('eid-adha', 2099) === '');
  check('the next date: this year’s if still ahead, else next year’s', c.roNext_('12-31', '2026-12-31') === '2026-12-31' && c.roNext_('01-01', '2026-12-31') === '2027-01-01');
  check('how: Call / Text from anything typed; blank stays blank', c.roHow_('phone call') === 'Call' && c.roHow_('sms') === 'Text' && c.roHow_('') === '' && c.roHow_('None') === '');
}

console.log('\nimport from Calendar: yearly occasions on Joint Chaos');
{
  const c = { String, Object, JSON, Array, RegExp }; vm.createContext(c);
  vm.runInContext(extract(WEB, 'bdImportKey_') + '\n' + extract(WEB, 'bdOccasionPicks_'), c);
  const evs = [{ title: "Sam Example's Anniversary", md: '10-11', recurring: true }, { title: 'Pat & Lee  Anniversary', md: '10-25', recurring: true },
    { title: 'Gym', md: '01-02', recurring: true }, { title: 'Gym', md: '01-09', recurring: true }, { title: "Kim Example's Birthday", md: '02-02', recurring: true },
    { title: 'Beach trip', md: '03-03', recurring: false }, { title: 'Memorial walk', md: '05-05', recurring: true },
    { title: '✦ Placed', md: '06-06', recurring: true }, { title: 'Lunch', md: '07-07', recurring: true, desc: 'note\n\nVERA-DATE:id_1:2027' }];
  const out = safe(() => c.bdOccasionPicks_(evs, {}), []);
  check('anniversaries and yearly occasions suggested, by date', J(out.map(o => o.label)) === J(['Memorial walk', "Sam Example's Anniversary", 'Pat & Lee Anniversary']), J(out));
  check('…the person comes from the title', out[1] && out[1].person === 'Sam Example' && out[2].person === 'Pat & Lee' && out[1].kind === 'anniversary' && out[0].kind === 'occasion' && out[1].date === '10-11');
  check('…not weekly ones, one-offs, birthdays, or VERA’s own', !out.some(o => /Gym|Beach|Birthday|Placed|Lunch/.test(o.label)));
  const have = {}; have[c.bdImportKey_('Sam Example', "Sam Example's Anniversary")] = true;
  check('…one already in Important Dates isn’t suggested again', safe(() => c.bdOccasionPicks_(evs, have), []).length === 2);
  check('the preview adds them from Joint Chaos', /found = found\.concat\(bdOccasionPicks_\(evs, have\)\);/.test(WEB) && /indexOf\('joint chaos'\) === -1\) return;\n      cal\.getEvents\(now, horizon\)/.test(WEB));
  check('the import window keys each row by person and occasion, and shows the occasion', /var ik=p\.person\+'\|'\+p\.label,checked=selectedImport\[ik\]!==false/.test(APP) && /p\.kind\?\(p\.kind==='anniversary'\?'💍 ':'📆 '\)\+p\.label:p\.person/.test(APP) && /selectedImport\[p\.person\+'\|'\+p\.label\]!==false;\}\);if\(entries\.length\)/.test(APP));
}

console.log('\nthe occasions and the task');
{
  const c = ctx();
  const rows = [['R1', 'new_year', '', 'P1', 'Mona Example', 'Call'], ['R2', 'new_year', '', 'P3', 'Lina Sample', 'Text'], ['R3', 'custom:Coptic Christmas', '01-07', 'P2', 'Samir Example', 'Call'], ['R4', 'bogus', '', 'P1', 'x', 'Call']];
  const occ = safe(() => c.roOccasions_(rows), []);
  check('the nine built-in occasions, in order, then custom ones', J(occ.slice(0, 9).map(o => o.key)) === J(['new_year', 'eid_fitr', 'eid_adha', 'easter', 'orthodox_easter', 'mothers_day', 'fathers_day', 'thanksgiving', 'christmas']) && occ[9] && occ[9].name === 'Coptic Christmas' && occ[9].rule === '01-07' && occ[9].custom, J(occ.map(o => o.key)));
  check('…people kept per occasion; an unknown occasion key is ignored', occ[0].people.length === 2 && occ[0].people[1].how === 'Text' && occ.length === 10);
  const t = c.roTitle_('🎆', 'New Year’s', [{ name: 'Mom', how: 'Call' }, { name: 'Dad', how: 'Call' }, { name: 'Lina', how: 'Text' }]);
  check('one title per occasion: calls, then texts', t === '🎆 New Year’s: 📞 Call Mom, Dad · 💬 Text Lina', t);
  check('…only texts', c.roTitle_('', 'X', [{ name: 'A', how: 'Text' }]) === 'X: 💬 Text A');
  const n = c.roNotes_([{ name: 'Mom', how: 'Call', phone: '+20 1' }, { name: 'Hadi', how: 'Text', phone: '' }], 'Important Dates › Reach out', 'occ:new_year|2027-01-01');
  check('notes: each number, “no number saved” when missing, where from, VERA’s mark', n === '📞 Mom +20 1\n💬 Hadi (no number saved in People)\nFrom VERA › Important Dates › Reach out\nVERA reach:occ:new_year|2027-01-01', n);
  check('a phone by exact name, else a unique first name (two Linas: none)', c.roPhoneFor_('Lina Sample', PEOPLE) === '+20 100 000 0012' && c.roPhoneFor_('Lina', PEOPLE) === '+20 100 000 0012' && c.roPhoneFor_('Nobody', PEOPLE) === '' && c.roPhoneFor_('Lina', PEOPLE.concat([{ id: 'P9', name: 'Lina Other', phone: '+1 9' }])) === '');
  check('…but never across two different last names (Mona Other is not Mona Example)', c.roPhoneFor_('Mona Other', PEOPLE) === '' && c.roPhoneFor_('Mona', PEOPLE) === '+20 100 000 0041' && c.roPhoneFor_('Hadi Sample', [{ name: 'Hadi', phone: '+20 100 000 0099' }]) === '+20 100 000 0099');
}

console.log('\nwhat’s due on a day');
{
  const c = ctx();
  const occ = c.roOccasions_([['R1', 'new_year', '', 'P1', '', 'Call'], ['R2', 'new_year', '', 'P3', 'Lina Sample', 'Text'], ['R5', 'eid_fitr', '', 'P2', 'Samir Example', 'Call']]);
  const dates = [{ ID: 'D1', Date: '01-01', Label: 'Samir’s Birthday', Person: 'Samir Example', 'Reach Out': 'Call' }, { ID: 'D2', Date: '01-01', Label: 'No pick', Person: 'Lina Sample', 'Reach Out': '' },
    { ID: 'D3', Date: '10-25', Label: 'Wedding Anniversary', Person: 'Lina', 'Reach Out': 'Text' }];
  const due = safe(() => c.roDue_('2027-01-01', occ, dates, PEOPLE, ['2027-02-08'], {}), []);
  check('New Year’s: one task with both people, names from People when the row has none', due[0] && due[0].title === '🎆 New Year’s: 📞 Call Mona Example · 💬 Text Lina Sample' && due[0].due === '2027-01-01' && due[0].key === 'occ:new_year|2027-01-01', J(due[0]));
  check('…phones from People in the notes', /📞 Mona Example \+20 100 000 0041/.test(due[0].notes) && /💬 Lina Sample \+20 100 000 0012/.test(due[0].notes));
  check('a personal date with Call: its own task; one without a pick: none', due.length === 2 && due[1].title === '🎂 Samir’s Birthday: 📞 Call Samir Example' && due[1].key === 'id:D1|2027-01-01', J(due.map(x => x.title)));
  check('an occasion with no one: nothing', c.roDue_('2027-12-25', occ, [], PEOPLE, [], {}).length === 0);
  check('Eid al-Fitr lands on its day', c.roDue_('2027-03-10', occ, [], PEOPLE, ['2027-02-08'], {}).some(x => /🌙 Eid al-Fitr: 📞 Call Samir Example/.test(x.title)));
  check('an anniversary gets 💍', c.roDue_('2027-10-25', occ, dates, PEOPLE, [], {})[0].title === '💍 Wedding Anniversary: 💬 Text Lina');
}

console.log('\nthe nightly run');
{
  const o = { today: '2026-12-31', people: PEOPLE, rows: [['R1', 'new_year', '', 'P1', 'Mona Example', 'Call']], dates: [{ ID: 'D9', Date: '12-31', Label: 'Lina’s Birthday', Person: 'Lina Sample', 'Reach Out': 'Text' }] };
  const c = ctx(o);
  const r = safe(() => c.roNightly_(), {});
  check('today’s and tomorrow’s: made in the main list, due their day', r.made === 2 && c.__ins.some(t => t.due === '2026-12-31' && /Lina’s Birthday/.test(t.title)) && c.__ins.some(t => t.due === '2027-01-01' && /New Year’s/.test(t.title)) && c.__ins.every(t => t.list === '@default'), J(c.__ins));
  c.roNightly_();
  check('…made once: the next night makes nothing again (ticked or deleted stays so)', c.__ins.length === 2);
  const c2 = ctx(Object.assign({}, o, { list: 'L1' }));
  c2.roNightly_();
  check('the Config default list wins when it’s set', c2.__ins.every(t => t.list === 'L1'));
  const c3 = ctx({ today: '2026-12-31', people: PEOPLE, rows: [] });
  check('nothing due: nothing made', c3.roNightly_().made === 0 && c3.__ins.length === 0);
  check('companies aren’t offered as people', !c.roBook_().some(p => p.name === 'Power Co'));
  const c4 = ctx(o), ups = [];
  c4.gtInsert_ = () => { throw new Error('Tasks API: quota'); };
  c4.TABS = { FLAGS: 'Flags' }; c4.__sheets.Flags = { name: 'Flags' };
  c4.upsertKeyedFlags_ = (sh, prefix, source, wanted, day) => { ups.push({ sh: sh && sh.name, prefix, source, wanted, day }); };
  safe(() => c4.roNightly_());
  const w = ups[0] && ups[0].wanted, keys = w ? Object.keys(w) : [];
  check('a reminder that can’t be made on its day raises a flag, with why', ups.length === 1 && ups[0].sh === 'Flags' && ups[0].prefix === 'REACHOUT|' && keys.length === 1 && /Lina’s Birthday/.test(w[keys[0]].flag) && /Tasks API: quota/.test(w[keys[0]].reason) && w[keys[0]].due === '2026-12-31', JSON.stringify(ups));
  check('…tomorrow’s failing just tries again tomorrow (no flag yet)', keys.every(k => !/2027-01-01/.test(k)), keys.join());
  const c5 = ctx(o), ups5 = []; c5.TABS = { FLAGS: 'Flags' }; c5.__sheets.Flags = { name: 'Flags' }; c5.upsertKeyedFlags_ = (sh, p, so, wanted) => ups5.push(wanted);
  c5.roNightly_();
  check('…and when they’re made, the flags clear', ups5.length === 1 && Object.keys(ups5[0]).length === 0);
}

console.log('\nsaving an occasion');
{
  const o = { today: '2026-12-31', people: PEOPLE, rows: [['R1', 'new_year', '', 'P1', 'Mona Example', 'Call'], ['R2', 'christmas', '', 'P2', 'Samir Example', 'Call']] };
  const c = ctx(o);
  const r = safe(() => c.webReachOutSave_({ occasion: 'new_year', people: [{ personId: 'P2', name: 'Samir Example', how: 'Call' }, { personId: 'P3', name: 'Lina Sample', how: 'text' }, { personId: 'P3', name: 'Lina Sample', how: 'Call' }, { personId: '', name: '' }] }), {});
  const ny = c.__sheets['Reach Out'].rows.filter(x => x[1] === 'new_year');
  check('replaces that occasion’s people (duplicates and blanks dropped), leaves the others', r.ok && ny.length === 2 && ny[0][3] === 'P2' && ny[1][5] === 'Text' && c.__sheets['Reach Out'].rows.some(x => x[1] === 'christmas'), J(c.__sheets['Reach Out'].rows));
  check('…and says what happens', r.message === 'Saved New Year’s: 2 people. VERA adds a Google Task on Fri Jan 1.', r.message);
  const cu = safe(() => c.webReachOutSave_({ occasion: 'custom', name: 'Coptic Christmas', rule: '01-07', people: [{ personId: 'P1', name: 'Mona Example', how: 'Call' }] }), {});
  check('a custom occasion with a readable date is saved with its rule', cu.ok && c.__sheets['Reach Out'].rows.some(x => x[1] === 'custom:Coptic Christmas' && x[2] === '01-07'), J(cu));
  check('…an unreadable date or no name is refused in words', /isn’t one VERA can read/.test(c.webReachOutSave_({ occasion: 'custom', name: 'X', rule: 'someday', people: [] }).error) && /name/.test(c.webReachOutSave_({ occasion: 'custom', name: '', rule: '01-07' }).error));
  const rm = c.webReachOutSave_({ occasion: 'custom:Coptic Christmas', people: [] });
  check('a custom occasion with no one left is removed', rm.ok && rm.message === 'Removed Coptic Christmas.' && !c.__sheets['Reach Out'].rows.some(x => /Coptic/.test(x[1])));
  const g = safe(() => c.webGetReachOut_(), {});
  check('the read: occasions with next date and phones, People without companies, personal dates picked', g.ok && g.occasions[0].nextNice === 'Fri Jan 1' && g.occasions[0].people[0].phone === '+20 100 000 0087' && !g.people.some(p => p.name === 'Power Co'), J(g.occasions && g.occasions[0]));
}

console.log('\nImportant Dates and wiring');
{
  check('Important Dates gets a Reach Out column (appended)', /'Calendar Lead Days', 'Last Calendar Year', 'Reach Out'\]/.test(CODE));
  check('adding a date writes it; editing a date updates it', /'', typeof roHow_ === 'function' \? roHow_\(p\.reachOut\) : ''\]\);/.test(extract(WEB, 'webAddImportantDate_')) && /fields\['Reach Out'\] = roHow_\(p\.reachOut\)/.test(extract(WEB, 'webUpdateImportantDate_')));
  const c = ctx(); vm.runInContext(extract(WEB, 'roSayLines_'), c);
  check('the save words say a task will come', J(c.roSayLines_([{ t: 'x' }], 'Call', 'Samir')) === J([{ t: 'x' }, { t: '📞 A Google Task to call Samir on the day' }]) && c.roSayLines_([], '', 'Samir').length === 0);
  check('routes: read and save, owner only', /case 'reach_out':\s+return jsonOut_\(peopleOwnerOnly_\(\) \|\| webGetReachOut_\(\)\);/.test(WEB) && /case 'reach_out_save':\s+return jsonOut_\(peopleOwnerOnly_\(\) \|\| webReachOutSave_\(body\)\);/.test(WEB));
  check('nightly step', /S\('roNightly_', 1, function\(\) \{ return roNightly_\(\); \}\)/.test(NR));
  check('full dashboard only: the card is its own view on Important Dates (📞 Reach out), not inside By person, and the form has the pick', /\['reach','📞 Reach out'\]\]\.map\(/.test(APP) && /view==='reach'&&h\(ReachOutCard,\{apiUrl:props\.apiUrl,apiToken:props\.apiToken\}\)/.test(APP) && !/React\.createElement\(ReachOutCard/.test(APP) && /'aria-label':'Reach out',value:form\.reachOut\|\|''/.test(APP) && !/ReachOutCard/.test(read('docs/dashboard-lite.html')));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
