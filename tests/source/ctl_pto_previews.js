// Negative controls for test_pto_previews.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_pto_previews');
const BASE = {};
['PTOStrategy.js', 'PTOYear.js', 'docs/app.js', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const S = ['PTOStrategy.js'], Y = ['PTOYear.js'], A = ['docs/app.js'], L = ['docs/dashboard-lite.html'];
const CONTROLS = [
  ['the accept preview makes the event', swapIn(S, "  if (b.preview) return { ok: true, preview: true, lines: ptsAcceptPreview_(id, year, c) };   // #316: written nowhere\n", '')],
  ['an overlap isn’t amber', swapIn(S, "already on the calendar', warn: true }); });\n  return out;\n}\n\n/** The lines for accepting", "already on the calendar', warn: false }); });\n  return out;\n}\n\n/** The lines for accepting")],
  ['the slot count forgets the break itself', swapIn(S, "var have = ((filled || {})[c.slot] || 0) + 1", "var have = ((filled || {})[c.slot] || 0)")],
  ['the request-at-work line is dropped', swapIn(S, "  if (ids.length) out.push('It’s VERA’s note, not the request: ask for the days at work');\n", '')],
  ['accepted breaks count as dropped', swapIn(S, "if (!a[k] && b[k].status !== 'accepted') dropped.push", "if (!a[k]) dropped.push")],
  ['the style preview saves the settings', swapIn(S, "  if (b.preview) return { ok: true, preview: true, lines: diff };\n", '')],
  ['the carryover preview writes Config', swapIn(Y, "  if (body.preview) return { ok: true, preview: true, lines: lines };\n  setPTOConfigValue_(p.rollKey", "  setPTOConfigValue_(p.rollKey")],
  ['the new balance adds the old carryover too', swapIn(Y, "ptoR1_(total - oldCarry + newCarry)", "ptoR1_(total + newCarry)")],
  ['Victoria’s hours are left out', swapIn(Y, "  if (p.id === 'victoria') out.push('Her Dec 31 balance follows: '", "  if (false) out.push('Her Dec 31 balance follows: '")],
  ['Accept saves on the tap again', swapIn(A, "onClick:function(){if(apiUrl)setAsk(true);else act('pto_plan_accept'", "onClick:function(){if(false)setAsk(true);else act('pto_plan_accept'")],
  ['a style re-plans on the tap again', swapIn(L, "onClick:function(){setPend(k);}", "onClick:function(){saveSettings(k,psKeepOverrides_(st),false);}")],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_pto_previews.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
