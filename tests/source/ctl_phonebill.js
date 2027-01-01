// Negative controls for test_phonebill.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_phonebill_out');
const NAMES = ['PhonePlan.js', 'WebApp.js', 'AiGateway.js'];
const BASE = {}; NAMES.forEach(n => { BASE[n] = fs.readFileSync(path.join(SRC_DIR, n), 'utf8'); });
const swap = (file, from, to) => b => { if (b[file].indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); const o = {}; o[file] = b[file].split(from).join(to); return o; };
const P = 'PhonePlan.js';
const CONTROLS = [
  ['the sum isn’t checked against Verizon', swap(P, "if (Math.abs(phnRound_(sum) - phnRound_(total)) > 0.005) return", "if (false) return")],
  ['one payer gets only one share', swap(P, "'+' + (n % k === 0 ? String(n / k) : '(' + n + '/' + k + ')') + '*' + share", "'+' + share")],
  ['everyone gets n × the share', swap(P, "f += k === n ? '+' + share : ", "f += false ? '+' + share : ")],
  ['Insurance row not zeroed', swap(P, "cells.push({ row: L.insRow, value: '=' + phnF_(insAmt) + '-' + n + '*' + share });", "cells.push({ row: L.insRow, value: '=' + phnF_(insAmt) });")],
  ['Bill rows not moved to the new column', swap(P, "f.replace(new RegExp('\\\\b' + from + '(\\\\d+)\\\\b', 'g'), col + '$1')", "f")],
  ['extra items ignored', swap(P, "(extra[p.name] || []).forEach(function(x) { f += '+' + x; });", "")],
  ['a missing person is allowed', swap(P, "if (missing.length) return { ok: false, error: 'No line for '", "if (false) return { ok: false, error: 'No line for '")],
  ['unknown names allowed', swap(P, "if (!L.people.some(function(p) { return p.name === who; })) return { ok: false, error: '“' + who", "if (false) return { ok: false, error: '“' + who")],
  ['nobody paying allowed', swap(P, "if (!pays.length) return { ok: false, error: 'Pick who pays '", "if (false) return { ok: false, error: 'Pick who pays '")],
  ['the typed heading is skipped', swap(P, "if (after) return { col: after.col, label: after.label, header: false,", "if (false) return { col: after.col, label: after.label, header: false,")],
  ['last month’s choice not read', swap(P, "return ref.test(String((formulas[p.row] || [])[col] || ''));", "return false;")],
  ['written months replaced without asking', swap(P, "if (at.written && !body.replace) return", "if (false) return")],
  ['a stale label is written anyway', swap(P, "if (phnText_(body.label) && phnText_(body.label) !== at.label) return", "if (false) return")],
  ['fixing writes the next column', swap(P, "if (redo) { var before", "if (false) { var before")],
  ['lines not matched by name', swap(P, "if (!hit && !used[p] && (low.indexOf(pl) !== -1 || (low && pl.indexOf(low) !== -1))) hit = p;", "")],
  ['the screenshots aren’t sent as images', swap(P, "return { type: 'image', source: { type: 'base64', media_type: f.mime, data: f.b64 } };", "return { type: 'text', text: 'x' };")],
  ['the write not owner only', swap('WebApp.js', "return jsonOut_(peopleOwnerOnly_() || webPhoneBillWrite_(body));", "return jsonOut_(webPhoneBillWrite_(body));")],
  ['a route missing', swap('WebApp.js', "      case 'phone_bill_write':           return jsonOut_(peopleOwnerOnly_() || webPhoneBillWrite_(body));", "")],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_phonebill.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
