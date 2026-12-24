// Negative controls for test_deploy_headroom.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_deploy_headroom');
const FILES = ['DeployHeadroom.js', 'NightlyRunner.js', '.github/workflows/deploy.yml', '.gitignore', '.claspignore'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (f, from, to) => b => { if (b[f].indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return { [f]: b[f].replace(from, () => to) }; };
const D = 'DeployHeadroom.js', W = '.github/workflows/deploy.yml';
const CONTROLS = [
  ['warns from 150', swap(D, 'var DH_WARN_AT_ = 180;', 'var DH_WARN_AT_ = 150;')],
  ['never High', swap(D, "urgency: n >= 195 ? 'High' : 'Medium',", "urgency: 'Medium',")],
  ['no releases-left count', swap(D, "(left ? left + ' release' + (left === 1 ? '' : 's') + ' left before releases stop. ' : ", "(left ? '' : ")],
  ['a missing count clears the flag', swap(D, "    if (!info || !sheet) return info ? Number(info.versions) : null;", "    if (!sheet) return null;")],
  ['not run nightly', swap('NightlyRunner.js', "    S('checkDeployHeadroom_', 5, function() { checkDeployHeadroom_(); }),", '')],
  ['the count is recorded after the push', b => { const step = b[W].slice(b[W].indexOf('      # #315: VERA raises'), b[W].indexOf('      - name: Syntax-check every Apps Script file before pushing'));
    const w = b[W].replace(step, ''); const at = w.indexOf('      - name: Decide whether to deploy'); return { [W]: w.slice(0, at) + step + w.slice(at) }; }],
  ['the step can fail the job', swap(W, "      - name: Record version headroom for VERA\n        continue-on-error: true\n", "      - name: Record version headroom for VERA\n")],
  ['the file is committed', swap('.gitignore', 'DeployInfo.js\n', '')],
  ['the generated line names the wrong variable', swap(W, "var VERA_DEPLOY_INFO_ = {\"versions\":%s", "var DEPLOY_INFO = {\"versions\":%s")],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_deploy_headroom.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
  const out = (r.stdout || '') + (r.stderr || '');
  const fails = (out.match(/^  FAIL .*$/gm) || []).length;
  console.log('\n=== CONTROL: ' + name);
  if (r.status !== 0 && !fails) { console.log('  !! CRASHED'); console.log(out.split('\n').slice(-6).join('\n')); allBit = false; return; }
  if (!fails) { console.log('  !! NOTHING BIT'); allBit = false; return; }
  console.log('  ' + fails + ' bit');
});
fs.rmSync(OUT, { recursive: true, force: true });
console.log('\n' + (allBit ? 'ALL CONTROLS BIT' : 'SOME CONTROLS DID NOT BITE'));
process.exit(allBit ? 0 : 1);
