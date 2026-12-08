// Card runs (Dec 2026): To write → Written → Sent, a receive-by date per run and each household's
// post-by day, the Mailings "Written" column added to a tab that already has rows, the Card Runs
// tab, Export (CSV), and the id check covering Card Runs. Real code from AddressBook.js, WebApp.js
// and the shared AbRun block, on fake sheets.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const BOOK = read('AddressBook.js'), WEB = read('WebApp.js'), APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html'), PTS = read('PTOStrategy.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
function fn(src, name) { const a = src.indexOf('function ' + name + '('); if (a === -1) throw new Error('not found: ' + name); let d = 0, j = src.indexOf('{', src.indexOf(')', a)); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); }
const decl = (src, name) => { const m = new RegExp('^var ' + name + '\\s*=[\\s\\S]*?;\\s*$', 'm').exec(src); if (!m) throw new Error('decl not found: ' + name); return m[0]; };
const blk = s => s.slice(s.indexOf('// ---- AbRun'), s.indexOf('// ---- end AbRun ----'));

// A fake sheet: row 0 is the header row.
function sheet(rows) {
  const data = rows.map(r => r.slice());
  return {
    _data: data,
    getLastRow: () => data.length, getLastColumn: () => Math.max(0, ...data.map(r => r.length)),
    getRange: (r, c, nr, nc) => ({
      getValues: () => { const out = []; for (let i = 0; i < (nr || 1); i++) { const row = []; for (let k = 0; k < (nc || 1); k++) row.push(((data[r - 1 + i] || [])[c - 1 + k]) ?? ''); out.push(row); } return out; },
      setValues: v => { v.forEach((row, i) => { data[r - 1 + i] = data[r - 1 + i] || []; row.forEach((x, k) => { data[r - 1 + i][c - 1 + k] = x; }); }); },
      setValue: x => { data[r - 1] = data[r - 1] || []; data[r - 1][c - 1] = x; },
    }),
    deleteRow: n => data.splice(n - 1, 1),
    appendRow: r => data.push(r.slice()),
  };
}

const S = { console, JSON, String, Number, Math, Date, Object, Array, RegExp, isFinite, parseInt, Utilities: { formatDate: (d, tz, f) => f === 'yyyy' ? String(d.getUTCFullYear()) : d.toISOString().slice(0, 10) }, Session: { getScriptTimeZone: () => 'UTC' } };
vm.createContext(S);
vm.runInContext(PTS, S);   // the federal holidays (ptsFederalHolidays_)
vm.runInContext([decl(BOOK, 'US_STATES_'), BOOK.slice(BOOK.indexOf('(function() {\n  var codes'), BOOK.indexOf('})();', BOOK.indexOf('(function() {\n  var codes')) + 5),
  decl(BOOK, 'MAILING_HEADERS'), decl(BOOK, 'ADDRESS_BOOK_RUNS_'), decl(BOOK, 'CARD_RUN_HEADERS'), decl(BOOK, 'CARD_DAYS_'), decl(BOOK, 'US_NEIGHBORS_'),
  decl(BOOK, 'IMPORT_HEADERS'), decl(BOOK, 'ADDRESS_BOOK_MAILINGS_'), decl(BOOK, 'ADDRESS_BOOK_HOUSEHOLDS_'),
  fn(BOOK, 'abStateCode_'), fn(BOOK, 'abHomeState_'), fn(BOOK, 'abPostZone_'), fn(BOOK, 'addressBookCols_'), fn(BOOK, 'ensureTabColumns_'), fn(BOOK, 'ensureImportColumns_'),
  fn(BOOK, 'abCellDate_'), fn(BOOK, 'readAddressBookTab_'), fn(BOOK, 'findAddressBookRow_'), fn(BOOK, 'writeAddressBookRow_'), fn(BOOK, 'appendAddressBookRow_'),
  'var __id = 0; function newAddressBookId_(p) { return p + "-" + (++__id); }',
  fn(WEB, 'abCardDays_'), fn(WEB, 'abExportRows_'), fn(WEB, 'abCsv_'), decl(WEB, 'AB_EXPORT_HEADERS_'),
  fn(WEB, 'findMailing_'), fn(WEB, 'webSaveMailing_'), fn(WEB, 'webMailingWritten_'), fn(WEB, 'webCardRunSave_'), fn(WEB, 'webCardRunStart_'), fn(BOOK, 'appendAddressBookRows_'), decl(BOOK, 'HOUSEHOLD_HEADERS'),
  'var __favs = []; function abFavorites_() { return __favs; }'].join('\n'), S);

console.log('\nWhere a card is going');
check('home state from home_address: "…, Reston, VA 20190"', S.abHomeState_('12 Birchwood Ct, Reston, VA 20190') === 'VA');
check('…a full state name and ZIP+4', S.abHomeState_('5 Main St, Austin, Texas 78701-1234') === 'TX');
check('…no state → blank', S.abHomeState_('somewhere nice') === '' && S.abHomeState_('') === '');
check('state cells: "Virginia", "va", "Va." → VA', S.abStateCode_('Virginia') === 'VA' && S.abStateCode_('va') === 'VA' && S.abStateCode_('Va.') === 'VA' && S.abStateCode_('Ontario') === '');
const z = (st, country) => S.abPostZone_('VA', { state: st, country: country || '' });
check('same state, bordering state, elsewhere', z('VA') === 'same' && z('Maryland') === 'near' && z('DC') === 'near' && z('TX') === 'domestic');
check('Hawaii and Alaska count as the rest of the US', z('HI') === 'domestic' && z('AK') === 'domestic');
check('abroad is any country but the US', z('', 'France') === 'international' && z('VA', 'USA') === 'same' && z('VA', 'United States') === 'same');
check('a US address with no readable state is "unknown" (gets the domestic days)', z('') === 'unknown');
check('no home state: every US card is domestic', S.abPostZone_('', { state: 'VA' }) === 'domestic');
const cd = S.abCardDays_({ home_address: '12 Birchwood Ct, Reston, VA 20190', card_days_international: '25' }, [{ id: 'h1', state: 'VA' }, { id: 'h2', country: 'France' }]);
check('the days sent to the dashboard: built-ins, Config overrides, zones, holidays', cd.homeState === 'VA' && cd.same === 2 && cd.near === 3 && cd.domestic === 5 && cd.international === 25 && cd.december === 2 &&
  cd.zones.h1 === 'same' && cd.zones.h2 === 'international' && cd.holidays.indexOf('2026-12-25') !== -1, J(cd).slice(0, 200));

console.log('\nThe post-by day (shared AbRun block)');
check('AbRun is the same in both dashboards', blk(APP).length > 5000 && blk(APP) === blk(LITE));
const R = { console, JSON, String, Number, Math, Date, Object, Array }; vm.createContext(R);
vm.runInContext(blk(APP).replace(/function AbRun\(props\)[\s\S]*$/, ''), R);
const days = { same: 2, near: 3, domestic: 5, international: 21, december: 2, homeState: 'VA', holidays: ['2026-11-26', '2026-12-25'] };
const pb = (rb, zone) => R.abrPostBy_(rb, zone, days);
check('VA → VA, receive Mon Dec 21: 2 days back (Sat 19, Fri 18), then 2 for December → Wed Dec 16', pb('2026-12-21', 'same').iso === '2026-12-16', J(pb('2026-12-21', 'same')));
check('TX: 5 + 2 → Sat Dec 12', pb('2026-12-21', 'domestic').iso === '2026-12-12', J(pb('2026-12-21', 'domestic')));
check('France: 21 days back lands in November, so no December extra → Wed Nov 25', pb('2026-12-21', 'international').iso === '2026-11-25' && pb('2026-12-21', 'international').extra === 0, J(pb('2026-12-21', 'international')));
check('Sundays and holidays are skipped (Thanksgiving)', R.abrPostBy_('2026-11-30', 'same', days).iso === '2026-11-27', J(R.abrPostBy_('2026-11-30', 'same', days)));
check('a June run gets no December extra', R.abrPostBy_('2026-06-15', 'domestic', days).extra === 0);
check('the reason reads plainly', pb('2026-12-21', 'same').why === 'in VA' && pb('2026-12-21', 'near').why === 'nearby state' && pb('2026-12-21', 'unknown').why === 'state not on the address');

console.log('\nStages this year');
const st = rows => R.abrStage_(rows, '2026').stage;
check('nothing yet → To write', st([{ id: 'm', sent: '', written: '' }]) === 'to' && st([{ id: 'm', sent: '2025-12-03' }]) === 'to');
check('a Written date on the open row → Written', st([{ id: 'm', sent: '', written: '2026-12-07' }]) === 'written');
check('sent this year → Sent (Written kept underneath)', st([{ id: 'm', sent: '2026-12-08', written: '2026-12-07' }]) === 'sent');
check('the tick: sent this year goes back (never deleted); otherwise marks sent', (() => { const w = []; R.abrToggle_({ id: 'h' }, [{ id: 'M1', sent: '2026-12-01' }], 'X', '2026', b => (w.push(b), true)); R.abrToggle_({ id: 'h' }, [{ id: 'M2', sent: '' }], 'X', '2026', b => (w.push(b), true));
  return J(w) === J([{ action: 'save_mailing', id: 'M1', householdId: 'h', event: 'X', planned: true }, { action: 'save_mailing', householdId: 'h', event: 'X' }]); })());

console.log('\nThe sheet: Written added to a Mailings tab that already has rows');
const mail = sheet([['ID', 'Household ID', 'Event', 'Sent', 'Notes'], ['M-0', 'HH-1', 'Christmas card', '', 'a note']]);
const added = S.ensureTabColumns_(mail, S.MAILING_HEADERS);
check('Written is added at the right-hand edge, nothing moved', J(added) === '["Written"]' && J(mail._data[0]) === J(['ID', 'Household ID', 'Event', 'Sent', 'Notes', 'Written']) && mail._data[1][4] === 'a note');
check('…and only once', S.ensureTabColumns_(mail, S.MAILING_HEADERS).length === 0);
check('a column you added yourself is left where it is', (() => { const t = sheet([['ID', 'Mine', 'Household ID', 'Event', 'Sent', 'Notes']]); S.ensureTabColumns_(t, S.MAILING_HEADERS); return J(t._data[0]) === J(['ID', 'Mine', 'Household ID', 'Event', 'Sent', 'Notes', 'Written']); })());

// The handlers, on fake tabs.
const tabs = { Households: sheet([['ID', 'Household'], ['HH-1', 'The Smiths'], ['HH-2', 'Ruth']]), Mailings: mail, 'Card Runs': sheet([['ID', 'Event', 'Receive By', 'Notes']]) };
S.addressBookForWrite_ = () => ({ getSheetByName: n => tabs[n] });
S.webMailingWritten_({ householdId: 'HH-1', event: 'christmas CARD', written: '2026-12-07' });
check('Written is saved on the household\'s open row for the event', mail._data[1][5] === '2026-12-07' && mail._data.length === 2, J(mail._data));
S.webMailingWritten_({ householdId: 'HH-2', event: 'Christmas card', written: '2026-12-08' });
check('…a household not on the run yet is added as planned, then written', mail._data.length === 3 && mail._data[2][1] === 'HH-2' && mail._data[2][3] === '' && mail._data[2][5] === '2026-12-08', J(mail._data));
S.webMailingWritten_({ householdId: 'HH-2', event: 'Christmas card', written: '' });
check('…and un-written with a blank', mail._data[2][5] === '');
let bad = ''; try { S.webMailingWritten_({ householdId: 'HH-1', event: 'X', written: 'Dec 7' }); } catch (e) { bad = e.message; }
check('…a date that isn\'t yyyy-MM-dd is refused', /must be a date/.test(bad));
S.webSaveMailing_({ householdId: 'HH-1', event: 'Christmas card', sent: '2026-12-05' });
check('marking sent on a chosen date takes over the written row and keeps Written', mail._data[1][3] === '2026-12-05' && mail._data[1][5] === '2026-12-07' && mail._data.length === 3, J(mail._data));
S.webCardRunSave_({ event: 'Christmas card', receiveBy: '2026-12-21' });
S.webCardRunSave_({ event: 'CHRISTMAS card', receiveBy: '2026-12-20' });
check('receive-by: one row per run, by name (any case), updated in place', tabs['Card Runs']._data.length === 2 && tabs['Card Runs']._data[1][1] === 'Christmas card' && tabs['Card Runs']._data[1][2] === '2026-12-20', J(tabs['Card Runs']._data));

console.log('\nExport');
const rows = S.abExportRows_(
  [{ id: 'HH-1', household: 'The Smiths', address1: '1 A St', city: 'Reston', state: 'VA', postalCode: '20190', relationship: 'Family', addressConfirmed: '2026-01-02' }, { id: 'HH-2', household: 'Ruth' }],
  [{ householdId: 'HH-1', name: 'Ann Smith', memberType: 'Adult', email: 'ann@example.com', phone: '555-0100', notes: 'n' }, { householdId: 'HH-1', name: 'Bo Smith', memberType: 'Child' }],
  [{ householdId: 'HH-1', event: 'Christmas card', sent: '2025-12-03' }, { householdId: 'HH-1', event: 'Christmas card', sent: '', written: '2026-12-07' }], ['HH-1']);
check('one row per person, the household repeated; a household with nobody gets one row', rows.length === 3 && rows[0][1] === 'Ann Smith' && rows[1][1] === 'Bo Smith' && rows[1][0] === 'The Smiths' && rows[2][0] === 'Ruth' && rows[2][1] === '');
check('…with the Import tab\'s columns first, then confirmed, ★ and the cards', J(S.AB_EXPORT_HEADERS_.slice(0, 14)) === J(S.IMPORT_HEADERS.filter(h => ['Full Address', 'Status'].indexOf(h) === -1)) && rows[0][14] === '2026-01-02' && rows[0][15] === 'Yes' && rows[0][16] === 'Christmas card: sent 2025-12-03; Christmas card: written 2026-12-07', J(rows[0]));
const csv = S.abCsv_(['A', 'B'], [['x, y', 'say "hi"'], ['=SUM(1)', 'line\nbreak']]);
check('CSV: commas, quotes and line breaks quoted; formulas defused', csv === 'A,B\r\n"x, y","say ""hi"""\r\n\'=SUM(1),"line\nbreak"', J(csv));
check('the route and the Tools button in both dashboards', /case 'address_export':\s+return jsonOut_\(webAddressExport_\(\)\)/.test(WEB) && /React\.createElement\(AbExport, \{ apiUrl: apiUrl, apiToken: apiToken \}\)/.test(APP) && /<AbExport apiUrl=\{apiUrl\} apiToken=\{apiToken\} \/>/.test(LITE));

console.log('\nDates come back as dates (Sheets turns a written 2026-11-26 into a date cell)');
// Like the real sheet: a yyyy-MM-dd string written to a cell is stored as a date.
function sheetsLike(rows) {
  const sh = sheet(rows), asCell = x => (typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x)) ? new Date(x + 'T00:00:00Z') : x;
  const gr = sh.getRange;
  sh.getRange = (r, c, nr, nc) => { const g = gr(r, c, nr, nc); return Object.assign({}, g, { setValue: x => g.setValue(asCell(x)), setValues: v => g.setValues(v.map(row => row.map(asCell))) }); };
  const ap = sh.appendRow; sh.appendRow = r => ap(r.map(asCell));
  return sh;
}
{
  const m2 = sheetsLike([['ID', 'Household ID', 'Event', 'Sent', 'Notes', 'Written'], ['M-a', 'HH-1', 'Christmas card', '', '', '']]);
  const runs2 = sheetsLike([['ID', 'Event', 'Receive By', 'Notes']]);
  const hh2 = sheet([['ID', 'Household'], ['HH-1', 'The Smiths']]);
  const t2 = { Mailings: m2, 'Card Runs': runs2, Households: hh2 };
  const keep = S.addressBookForWrite_; S.addressBookForWrite_ = () => ({ getSheetByName: n => t2[n] });
  S.webSaveMailing_({ householdId: 'HH-1', event: 'Christmas card', sent: '2026-11-26' });
  check('the fake stores a date cell, as Sheets does', Object.prototype.toString.call(m2._data[1][3]) === '[object Date]');
  const back = S.readAddressBookTab_(m2, S.MAILING_HEADERS)[0];
  check('…and it reads back as 2026-11-26, not "Thu Nov 26 2026 …"', back['Sent'] === '2026-11-26', J(back));
  check('…so the run files it as Sent this year', R.abrStage_([{ id: back['ID'], sent: back['Sent'], written: back['Written'] }], '2026').stage === 'sent');
  S.webMailingWritten_({ householdId: 'HH-1', event: 'Christmas card', written: '2026-12-07' });
  check('Written reads back as a date string too', S.readAddressBookTab_(m2, S.MAILING_HEADERS).some(r => r['Written'] === '2026-12-07'), J(S.readAddressBookTab_(m2, S.MAILING_HEADERS)));
  S.webCardRunSave_({ event: 'Christmas card', receiveBy: '2026-12-21' });
  check('…and Receive By', S.readAddressBookTab_(runs2, S.CARD_RUN_HEADERS)[0]['Receive By'] === '2026-12-21');
  S.webSaveMailing_({ householdId: 'HH-1', event: 'Christmas card', sent: '2026-11-26' });
  check('sending the same date again finds the dated row instead of adding another', m2._data.filter(r => r[1] === 'HH-1').length === 2, J(m2._data));
  S.addressBookForWrite_ = keep;
}

console.log('\nStarting a run (card_run_start)');
{
  const m3 = sheet([['ID', 'Household ID', 'Event', 'Sent', 'Notes', 'Written'],
    ['M-x1', 'HH-1', 'Christmas card', '2025-12-03', '', ''], ['M-x2', 'HH-2', 'Christmas card', '2025-12-04', '', ''], ['M-x3', 'HH-9', 'Christmas card', '2025-12-04', '', ''],
    ['M-x4', 'HH-2', 'Valentines', '', '', '']]);
  const r3 = sheet([['ID', 'Event', 'Receive By', 'Notes']]);
  const h3 = sheet([['ID', 'Household'], ['HH-1', 'The Smiths'], ['HH-2', 'Ruth'], ['HH-3', 'Bo']]);
  const t3 = { Mailings: m3, 'Card Runs': r3, Households: h3 };
  const keep = S.addressBookForWrite_; S.addressBookForWrite_ = () => ({ getSheetByName: n => t3[n] });
  const a = S.webCardRunStart_({ event: '2026 Christmas card', receiveBy: '2026-12-21', from: 'run:christmas CARD' });
  const added = m3._data.filter(r => r[2] === '2026 Christmas card');
  check('from a run: a planned row for each of its households still in the book (HH-9 is gone)', a.added === 2 && J(added.map(r => [r[1], r[3]])) === J([['HH-1', ''], ['HH-2', '']]), J(m3._data));
  check('…and the run with its receive-by', r3._data.length === 2 && r3._data[1][1] === '2026 Christmas card' && r3._data[1][2] === '2026-12-21', J(r3._data));
  S.__favs = ['HH-2', 'HH-3', 'HH-gone'];
  const b = S.webCardRunStart_({ event: 'valentines', from: 'favorites' });
  check('from ★ favorites, skipping one already on that run', b.added === 1 && m3._data.filter(r => String(r[2]).toLowerCase() === 'valentines').length === 2, J(m3._data));
  const c = S.webCardRunStart_({ event: 'Thank yous', from: '' });
  check('from nobody: just the run', c.added === 0 && r3._data.some(r => r[1] === 'Thank yous'));
  let threw = false; try { S.webCardRunStart_({ event: '  ' }); } catch (e) { threw = /Name the card run/.test(e.message); }
  check('a run needs a name', threw);
  S.addressBookForWrite_ = keep;
}
check('the book names a run that has nobody on it yet (from Card Runs), first', /var fresh = runs\.map[\s\S]{0,200}if \(fresh\.length\) events = fresh\.concat\(events\);/.test(WEB));
check('route: card_run_start', /case 'card_run_start':\s+return jsonOut_\(webCardRunStart_\(body\)\)/.test(WEB));

console.log('\nTools keep working');
check('bulk import never touches Mailings or Card Runs', !/MAILINGS_|RUNS_/.test(fn(WEB, 'addressBookImport_')));
check('the id check also re-issues duplicate Card Runs ids, and writes only ID columns', /\[rr, rSheet, 'runs'\]/.test(fn(WEB, 'repairAddressBookIds_')) && /if \(rFixed\) repairWriteColumn_\(rSheet, rr\.cols\['ID'\], rr\.rows\)/.test(fn(WEB, 'repairAddressBookIds_')));
check('the tabs are made, and Mailings / Card Runs get missing columns', /ensureSheet\(ss, ADDRESS_BOOK_RUNS_,\s+CARD_RUN_HEADERS\)/.test(BOOK) && /ensureTabColumns_\(ss\.getSheetByName\(ADDRESS_BOOK_MAILINGS_\), MAILING_HEADERS\)/.test(BOOK));
check('routes: mailing_written, card_run_save', /case 'mailing_written':\s+return jsonOut_\(webMailingWritten_\(body\)\)/.test(WEB) && /case 'card_run_save':\s+return jsonOut_\(webCardRunSave_\(body\)\)/.test(WEB));
check('the book sends Written, runs and the delivery days', /written:\s+r\['Written'\]/.test(WEB) && /runs: runs, cardDays: cardDays/.test(WEB));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
