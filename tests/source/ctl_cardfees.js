// Negative controls for test_cardfees.js: revert ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_cardfees');
const FILES = fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js'));
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.replace(from, () => to); };
const C = 'CardFees.js', W = 'WebApp.js', N = 'NightlyRunner.js', NB = 'Neighborhood.js', A = 'docs/app.js', L = 'docs/dashboard-lite.html';
const both = (b, from, to) => ({ [A]: swap(b[A], from, to), [L]: swap(b[L], from, to) });
const CONTROLS = [
  ['a failed card read removes fee events', b => ({ [C]: swap(b[C], "    if (!cards) return { ok: false, error: 'Credit Cards could not be read; fee events left as they are', results: [] };\n", '') })],
  ['a month alone counts as a date', b => ({ [C]: swap(b[C], "  return null;\n}\n\n/** Pure: \"Nov 14\". */", "  var mo = /^(\\d{1,2})$/.exec(s); if (mo) return { m: +mo[1], d: 1 };\n  return null;\n}\n\n/** Pure: \"Nov 14\". */") })],
  ['Feb 29 kept', b => ({ [C]: swap(b[C], "d: Math.min(d, [31, 28, 31,", "d: Math.min(d, [31, 29, 31,") })],
  ['closed cards kept', b => ({ [C]: swap(b[C], "  if (!cfOpen_(card)) return { want: false, why: 'the card is closed' };\n", "") })],
  ['$0 fees put on Bills', b => ({ [C]: swap(b[C], "  if (fee <= 0) return { want: false, why: 'it has no annual fee' };\n", "") })],
  ['a credits line added', b => ({ [C]: swap(b[C], "'Keep or downgrade: Finances › Cards'].join('\\n');", "'Keep or downgrade: Finances › Cards', 'Credits used: see Card Hub'].join('\\n');") })],
  ['the series ends', b => ({ [C]: swap(b[C], "recurrence: CalendarApp.newRecurrence().addYearlyRule(), description", "recurrence: CalendarApp.newRecurrence().addYearlyRule().until(new Date('2030-01-01')), description") })],
  ['made again every night', b => ({ [C]: swap(b[C], "if (rec && alive && rec.sig === plan.sig) { results.push(Object.assign(base, { did: 'kept' })); return; }", "") })],
  ['a new date leaves the old one', b => ({ [C]: swap(b[C], "      if (rec && alive) cfEnd_(cal, rec, today);\n", "") })],
  ['past years wiped', b => ({ [C]: swap(b[C], "  if (!rec.first || rec.first > today) { hrDropSeries_(cal, rec.id); return; }", "  { hrDropSeries_(cal, rec.id); return; }") })],
  ['a deleted card keeps its series', b => ({ [C]: swap(b[C], "      if (seen[id] || !cal) return;", "      return;") })],
  ['not on save', b => ({ [W]: swap(b[W], "var fx = ''; try { fx = cfSyncFor_(id); } catch (fxErr) { Logger.log('webUpdateCard_ fee", "var fx = ''; try { } catch (fxErr) { Logger.log('webUpdateCard_ fee") })],
  ['the date read as raw text', b => ({ [W]: swap(b[W], "      feeMonth:        cardDay_(r[14]),", "      feeMonth:        cardCell_(r[14]),") })],
  ['not nightly', b => ({ [N]: swap(b[N], "    S('cfNightly_', 3, function() { cfNightly_(); }),", "") })],
  ['no color of its own', b => ({ [NB]: swap(b[NB], "{ k: 'card_fee', l: 'Card annual fees (Bills)', d: '5' }", "{ k: 'card_fees', l: 'Card annual fees (Bills)', d: '5' }") })],
  ['the form keeps the month list', b => both(b, "'Annual fee renews on'),h('input',{type:'date',className:'ch-fee-date'", "'Annual fee renews on'),h('input',{type:'month',className:'ch-fee-date'")],
  ['the save says nothing', b => ({ [A]: swap(b[A], "await load();sfSay_({msg:(r&&r.message)||'Saved.'});}catch(err){setError('Save failed: '", "await load();}catch(err){setError('Save failed: '") })],
  ['the cards don’t show the day', b => both(b, "if(x)return ' · renews '+M[+x[1]-1]+' '+(+x[2]);", "if(x)return ' · renews in '+M[+x[1]-1];")],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_cardfees.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
