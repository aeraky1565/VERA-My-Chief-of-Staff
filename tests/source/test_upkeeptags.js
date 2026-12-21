// Bug: Home Front's upkeep reminders (HomeFront.js) tag their Tasks "upkeep:<id>". The Homes
// upkeep ("VERA home upkeep:<home>|<job>") and car upkeep ("VERA car upkeep:…") tags end the
// same way, so every night hfSyncUpkeepTasks_ read their open Tasks as its own, found them not
// wanted and marked them Done. HomeUpkeep then logged each job as done that day and made a new
// Task (and a new Joint Chaos event): one copy of every home job per night. Pins:
//  - hfTaskTagId_ reads only Home Front's own tag;
//  - hfSyncUpkeepTasks_ leaves home and car upkeep Tasks open, still closes its own stray one.
// Invented values.
const fs = require('fs'), path = require('path'), vm = require('vm');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const SRC = fs.readFileSync(path.join(ROOT, 'HomeFront.js'), 'utf8');

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n))
                             : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));

function fakeSheet(rows) {
  const sh = { rows };
  sh.getLastRow = () => sh.rows.length;
  sh.getRange = (r, c, nr, nc) => ({
    getValues: () => { const out = []; for (let i = 0; i < (nr || 1); i++) { const row = sh.rows[r - 1 + i] || []; out.push(Array.from({ length: nc || 1 }, (x, j) => row[c - 1 + j] === undefined ? '' : row[c - 1 + j])); } return out; },
    setValue: v => { sh.rows[r - 1] = sh.rows[r - 1] || []; sh.rows[r - 1][c - 1] = v; },
  });
  sh.appendRow = v => sh.rows.push(v.slice());
  return sh;
}
const S = vm.createContext({ console, Math, JSON, Date, Object, String, Number, Array, isNaN, Logger: { log() {} },
  TASK_HEADERS: ['ID', 'Task', 'Added Date', 'Due Date', 'Status', 'Recurring', 'Notes', 'Flagged', 'Completed'] });
vm.runInContext(SRC, S);

console.log('\nwhose tag is it');
check('Home Front\'s own tag reads its chore id', S.hfTaskTagId_('upkeep:ch_9 · from Home Front → Chores') === 'ch_9');
check('a Homes upkeep tag is not Home Front\'s', S.hfTaskTagId_('VERA home upkeep:HM-AAA|ch_1 (from Household › Homes › Upkeep)') === '');
check('a car upkeep tag is not either', S.hfTaskTagId_('VERA car upkeep:CAR-1|oil (from Cars)') === '');
check('no tag at all', S.hfTaskTagId_('Water the ferns') === '' && S.hfTaskTagId_(null) === '');

console.log('\nthe nightly sync leaves other upkeep alone');
{
  const sh = fakeSheet([
    ['ID', 'Task', 'Added Date', 'Due Date', 'Status', 'Recurring', 'Notes', 'Flagged', 'Completed'],
    ['T1', 'Window Cleaning - Sparkle Co', '2026-12-21', '2027-01-13', 'Open', '', 'VERA home upkeep:HM-AAA|ch_clean (from Household › Homes › Upkeep)', '', ''],
    ['T2', 'Rotate tires', '2026-12-21', '2027-02-01', 'Open', '', 'VERA car upkeep:CAR-1|tires (from Cars)', '', ''],
    ['T3', 'Flush water heater', '2026-11-01', '2026-11-20', 'Open', '', 'upkeep:ch_old · from Home Front → Chores', '', ''],
  ]);
  S.hfSyncUpkeepTasks_(sh, {}, '2026-12-22');
  check('the Homes upkeep Task stays open', sh.rows[1][4] === 'Open', sh.rows[1][4]);
  check('the car upkeep Task stays open', sh.rows[2][4] === 'Open', sh.rows[2][4]);
  check('Home Front\'s own Task, no longer wanted, is still closed', sh.rows[3][4] === 'Done', sh.rows[3][4]);
  check('nothing new is added', sh.rows.length === 4, sh.rows.length);
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
