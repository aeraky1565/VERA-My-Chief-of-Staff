// Birthdays: the calendar import looks a year ahead and matches whole names (Luca is not
// Lucas); reminders: full 30/7/1-day ones only for people with a card in Gift Ideas,
// everyone else gets one plain note on the day.
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const SRC = fs.readFileSync(path.join(ROOT, 'ImportantDates.js'), 'utf8');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;

function sheet(rows) {
  const data = rows.map(r => r.slice());
  return {
    _data: data,
    getLastRow: () => data.length, getLastColumn: () => Math.max(0, ...data.map(r => r.length)),
    getDataRange: () => ({ getValues: () => data.map(r => r.slice()) }),
    getRange: (r, c, nr, nc) => ({
      getValues: () => { const out = []; for (let i = 0; i < (nr || 1); i++) { const row = []; for (let k = 0; k < (nc || 1); k++) row.push(((data[r - 1 + i] || [])[c - 1 + k]) ?? ''); out.push(row); } return out; },
      setValue: x => { data[r - 1] = data[r - 1] || []; data[r - 1][c - 1] = x; },
    }),
    deleteRow: n => data.splice(n - 1, 1),
    appendRow: r => data.push(r.slice()),
  };
}
const HDR = ['ID', 'Date', 'Label', 'Person', 'Recurring', 'Lead Time Days', 'Notes', 'Last Actioned Year', 'Add to Calendar', 'Calendar Lead Days', 'Last Calendar Year'];
const now = new Date(), p2 = n => (n < 10 ? '0' : '') + n;
const mmdd = add => { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + add); return p2(d.getMonth() + 1) + '-' + p2(d.getDate()); };
const at = add => new Date(now.getFullYear(), now.getMonth(), now.getDate() + add, 0, 0, 0);

function ctx(tabs, cal) {
  const flags = [];
  const S = { console, JSON, String, Number, Math, Date, Object, Array, RegExp, parseInt, isNaN,
    TABS: { IMPORTANT_DATES: 'Important Dates', GIFT_PEOPLE: 'Gift People', WISH_LIST: 'Wish List' },
    CONFIG: { SHEET_ID: 'x' }, WISH_LIST_HEADERS: [],
    Logger: { log: () => {} }, Utilities: { sleep: () => {}, getUuid: () => 'abcd-ef01-2345' },
    SpreadsheetApp: { openById: () => ({ getSheetByName: n => tabs[n] }) },
    getSpreadsheet: () => ({ getSheetByName: n => tabs[n] }),
    getConfigValues: () => ({}), writeFlags: f => flags.push(...f),
    getSharedInterestLedger_: () => [], callClaudeJson_: () => null,
    CalendarApp: { getAllCalendars: () => cal ? [cal] : [] } };
  vm.createContext(S); vm.runInContext(SRC, S);
  S._flags = flags;
  return S;
}

console.log('\nWho gets reminders');
{
  const S = ctx({});
  check('a Gift Ideas person gets the full reminders', S.importantDatesWantsReminders_('Haidy', { haidy: true }) === true);
  check('someone without a card does not', S.importantDatesWantsReminders_('Luca', { haidy: true }) === false);
  check('a date with no person (a holiday) keeps them', S.importantDatesWantsReminders_('', { haidy: true }) === true);
  check('no Gift People list at all: everyone keeps them, as before', S.importantDatesWantsReminders_('Luca', null) === true);
}

console.log('\nThe nightly check');
{
  const tabs = {
    'Important Dates': sheet([HDR,
      ['d1', mmdd(4), "Haidy's Birthday", 'Haidy', 'Yes', 30],
      ['d2', mmdd(4), "Thelma's Birthday", 'Thelma', 'Yes', 30],
      ['d3', mmdd(0), "Luca's Birthday", 'Luca', 'Yes', 30],
      ['d4', mmdd(0), "Haidy's Name Day", 'Haidy', 'Yes', 30],
      ['d5', mmdd(20), 'Mother\'s Day brunch', '', 'Yes', 30]]),
    'Gift People': sheet([['Name'], ['Haidy']]),
  };
  const S = ctx(tabs); S.checkImportantDates_();
  const keys = S._flags.map(f => f.key);
  check('Haidy (has a card), 4 days out: the 7-day reminder', keys.includes('important_dates_d1_7d_' + now.getFullYear()), J(keys));
  check('Thelma (no card), 4 days out: nothing', !keys.some(k => k.indexOf('_d2_') !== -1), J(keys));
  const luca = S._flags.filter(f => f.key.indexOf('_d3_') !== -1);
  check('Luca (no card), today: one plain day-of note', luca.length === 1 && luca[0].key === 'important_dates_d3_day_' + now.getFullYear() && luca[0].urgency === 'Low' && /is today/.test(luca[0].flag), J(luca));
  check('…with no gift suggestions in it', luca.length === 1 && !/ideas|gift/i.test(luca[0].reason), J(luca));
  check('Haidy, today: the full "is today" reminder', keys.includes('important_dates_d4_1d_' + now.getFullYear()), J(keys));
  check('a date with no person keeps its 30-day reminder', keys.includes('important_dates_d5_30d_' + now.getFullYear()), J(keys));
}

console.log('\nThe calendar import');
{
  const ev = (title, add) => ({ getTitle: () => title, getStartTime: () => at(add) });
  const events = [ev("Luca's Birthday", 300), ev("Lucas's Birthday", 60), ev("Nadia's Birthday", 200), ev('Dentist', 5)];
  const cal = { getName: () => 'AE&VV - Our Joint Chaos', getEvents: (a, b) => events.filter(e => e.getStartTime() >= a && e.getStartTime() <= b) };
  const tabs = { 'Important Dates': sheet([HDR, ['d1', mmdd(60), "Lucas's Birthday", 'Lucas', 'Yes', 30]]) };
  const S = ctx(tabs, cal); S.syncCalendarBirthdaysToImportantDates_();
  const rows = tabs['Important Dates']._data.slice(1);
  check('a birthday 300 days out is picked up (it was 30 days)', rows.some(r => r[3] === 'Nadia') && rows.some(r => r[3] === 'Luca'), J(rows));
  check('Luca is added even though Lucas is on the sheet', rows.filter(r => r[3] === 'Luca' && r[2] === "Luca's Birthday").length === 1, J(rows));
  check('…and Lucas is not added twice', rows.filter(r => r[3] === 'Lucas').length === 1, J(rows));
  check('non-birthday events are ignored', !rows.some(r => /Dentist/.test(r[2])));
  S.syncCalendarBirthdaysToImportantDates_();
  check('a second run adds nothing', tabs['Important Dates']._data.length === rows.length + 1, J(tabs['Important Dates']._data));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
