// The review's Low findings (Jan 2) stay fixed: failed saves read as failures on Reach out, Card worth and Tax returns;
// one shared date helper (no copies); the old weekend memo builders and the old transactions reader stay gone; each
// AI-route comment sits on its own line.
const fs = require('fs'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html');
const blk = (s, a) => { const i = s.indexOf(a); return i === -1 ? '' : s.slice(i, s.indexOf('\nfunction ', i + 20)); };

console.log('\nfailed saves read as failures');
{
  const ro = blk(APP, 'function ReachOutCard('), cw = blk(APP, 'function CardWorthSection('), tr = blk(APP, 'function TaxReturnsSection('), trl = blk(LITE, 'function TaxReturnsSection(');
  check('Reach out: a refused or failed save turns the message amber', /setMsgBad\(true\);setMsg\(r\.error/.test(ro) && /setMsgBad\(true\);setMsg\(e\.message\)/.test(ro) && /color:msgBad\?'#f6d27a':'#5fd3a0'/.test(ro));
  check('Card worth: the same', /setMsgBad\(!!\(r&&r\.ok===false\)\)/.test(cw) && /setMsgBad\(true\);setMsg\(/.test(cw) && /color:msgBad\?\(K\.warn\|\|'#f6d27a'\):K\.ok/.test(cw));
  check('Tax returns, on both dashboards', [tr, trl].every(b => /setMsgBad\(true\);setMsg\(\(r&&r\.error\)/.test(b) && /setMsgBad\(true\);setMsg\(\(e&&e\.message\)/.test(b) && /color:msgBad\?\(C\.warn\|\|'#f6d27a'\):C\.ok/.test(b)));
  check('…and a partly failed “All as planned” warns', /bad:!!\(r\.missed&&r\.missed\.length\)/.test(APP));
}

console.log('\none date helper');
{
  const files = ['HomeUtilities.js', 'ReachOut.js', 'WorkDays.js', 'CardWorth.js', 'Tax.js'].map(f => [f, read(f)]);
  const copies = files.filter(([f, s]) => /^function (utAddDays_|roAddDays_|wdAdd_|cwDays_|trDays_)\(/m.test(s)).map(x => x[0]);
  check('no copies of the date helpers are left', copies.length === 0, copies.join());
  check('…they use PTOStrategy’s ptsAdd_ and ptsDays_', files.every(([f, s]) => !/\b(utAddDays_|roAddDays_|wdAdd_|cwDays_|trDays_)\(/.test(s)) && /ptsAdd_\(/.test(files[2][1]) && /ptsDays_\(/.test(files[3][1]));
}

console.log('\nold code stays gone');
{
  const WP = read('WeekendPlanner.js'), BN = read('BriefNoAi.js'), FIN = read('Finance.js');
  const old = ['callClaudeWeekendPlanner_', 'wkSubject_', 'wkTripBox_', 'wkTimeOff_', 'assembleWeekendMemoText_', 'buildWeekendMemoHtml_', 'getCarryForwardNote_'].filter(n => new RegExp('^function ' + n + '\\(', 'm').test(WP));
  check('the old weekend memo builders are gone', old.length === 0 && !/^function bnWeekendMemo_\(/m.test(BN), old.join());
  check('…and last week’s note isn’t fetched for nothing', !/getCarryForwardNote_\(\)/.test(WP));
  check('the old transactions reader is gone', !/function readTransactionTab_\(/.test(FIN));
}

console.log('\ncomments where they belong');
{
  const AG = read('AiGateway.js');
  check('each route’s comment on its own line', /trip_receipt:\s+\{ tier: 'fast',  f: 'photos' \},   \/\/ TripMoney\.js/.test(AG) && !/\/\/ PhonePlan\.js[^\n]*\/\/ TripMoney\.js/.test(AG));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
