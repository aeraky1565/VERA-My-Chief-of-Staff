// #315: VERA raises a System flag from 180 of Apps Script's 200 versions. The deploy workflow writes
// the count into DeployInfo.js (made before `clasp push`, never committed); the nightly step reads it.
// Invented counts and dates.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const DH = read('DeployHeadroom.js'), WF = read('.github/workflows/deploy.yml'), NR = read('NightlyRunner.js');

console.log('\nthe flag');
function ctx(info) {
  const calls = [];
  const c = { String, Number, Math, Date, Object, JSON, Logger: { log() {} }, TABS: { FLAGS: 'Flags' },
    getSpreadsheet: () => ({ getSheetByName: () => ({}) }), Session: { getScriptTimeZone: () => 'UTC' },
    Utilities: { formatDate: () => '2026-12-24' }, upsertKeyedFlags_: (sh, prefix, source, wanted, day) => calls.push({ prefix, source, wanted, day }) };
  if (info !== undefined) c.VERA_DEPLOY_INFO_ = info;
  vm.createContext(c); vm.runInContext(DH, c); c.__calls = calls; return c;
}
{
  const c = ctx(null);
  check('below 180: no flag', J(c.dhFlags_({ versions: 179 }, '2026-12-24')) === '{}' && J(c.dhFlags_(null, 'x')) === '{}' && J(c.dhFlags_({ versions: 'n/a' }, 'x')) === '{}');
  const f = c.dhFlags_({ versions: 182, at: '2026-12-20' }, '2026-12-24')['APPSVER|ceiling'];
  check('at 180+: one Medium flag with the count, releases left and how to clear', !!f && f.flag === '🧱 Apps Script: 182 of 200 versions used' && f.urgency === 'Medium' && f.due === '2026-12-24'
    && /^18 releases left before releases stop\. Open the VERA project in the Apps Script editor › Project History and delete old versions/.test(f.reason) && /Counted 2026-12-20\.$/.test(f.reason), J(f));
  const h = c.dhFlags_({ versions: 199 }, 'x')['APPSVER|ceiling'];
  check('from 195: High, and one release reads in the singular', h.urgency === 'High' && /^1 release left/.test(h.reason));
  check('at 200: says releases are blocked', /^Releases are blocked until versions are cleared\./.test(c.dhFlags_({ versions: 200 }, 'x')['APPSVER|ceiling'].reason));
}
{
  const c = ctx({ versions: 185, at: '2026-12-21' });
  check('nightly: writes the System flag under its own prefix', c.checkDeployHeadroom_() === 185 && c.__calls.length === 1 && c.__calls[0].prefix === 'APPSVER|' && c.__calls[0].source === 'System' && Object.keys(c.__calls[0].wanted).length === 1);
  const d = ctx({ versions: 12 });
  check('…a low count resolves it (nothing wanted under the prefix)', d.checkDeployHeadroom_() === 12 && d.__calls.length === 1 && J(d.__calls[0].wanted) === '{}');
  const e = ctx(undefined);
  check('…no count (not pushed by the workflow) leaves any flag as it is', e.checkDeployHeadroom_() === null && e.__calls.length === 0);
}
check('it runs nightly', /S\('checkDeployHeadroom_', 5, function\(\) \{ checkDeployHeadroom_\(\); \}\),/.test(NR));

console.log('\nthe workflow');
{
  const rec = WF.indexOf('- name: Record version headroom for VERA'), push = WF.indexOf('- name: Push to Apps Script'), creds = WF.indexOf('- name: Restore clasp credentials');
  const step = rec === -1 ? '' : WF.slice(rec, WF.indexOf('- name:', rec + 10));
  check('the count is recorded after the credentials and before the push', rec > creds && rec < push && creds > -1);
  check('…it can never fail the job', /continue-on-error: true/.test(step));
  check('…it reads the count the same way the warning step does', /OUT=\$\(clasp versions 2>&1\) \|\| true/.test(step) && /clasp-parse\.js" version-count\)/.test(step));
  check('…and writes VERA_DEPLOY_INFO_ into DeployInfo.js', /var VERA_DEPLOY_INFO_ = \{"versions":%s,"at":"%s","sha":"%s"\};/.test(step) && /> DeployInfo\.js/.test(step));
  check('DeployInfo.js is never committed', /^DeployInfo\.js$/m.test(read('.gitignore')));
  check('…and clasp still pushes it', !/DeployInfo/.test(read('.claspignore')));
  // The line the workflow writes must be valid JavaScript that defines the info VERA reads.
  const line = 'var VERA_DEPLOY_INFO_ = {"versions":%s,"at":"%s","sha":"%s"};'.replace('%s', '181').replace('%s', '2026-12-24').replace('%s', 'abc1234');
  const c = ctx(undefined); vm.runInContext(line, c);
  check('…the generated line is what dhInfo_ reads', c.dhInfo_() && c.dhInfo_().versions === 181 && c.checkDeployHeadroom_() === 181);
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
