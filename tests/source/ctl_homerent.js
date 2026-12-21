// Negative controls for test_homerent.js: revert ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_homerent');
const FILES = fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js'));
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.replace(from, () => to); };
const R = 'HomeRent.js', H = 'Homes.js', N = 'Neighborhood.js', W = 'WebApp.js', A = 'docs/app.js', L = 'docs/dashboard-lite.html';
const CONTROLS = [
  ['a rental you own reads as rent you pay', b => ({ [R]: swap(b[R], "  if (home.kind === 'rental') return 'in';\n", '') })],
  ['the Rent line\'s day is ignored', b => ({ [R]: swap(b[R], "hrDayValue_(lease.rentDay) || (line && line.day) || +lease.start.slice(8, 10));", "hrDayValue_(lease.rentDay) || +lease.start.slice(8, 10));") })],
  ['the tenant\'s rent uses your Rent line', b => ({ [R]: swap(b[R], "var line = dir === 'out' ? rentLine : null;", "var line = rentLine;") })],
  ['a day past the 28th kept', b => ({ [R]: swap(b[R], "var day = Math.min(28, ", "var day = Math.min(31, ") })],
  ['no end date still makes rent days', b => ({ [R]: swap(b[R], "  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(lease.end || '')) return { want: false, why: 'the lease has no end date' };\n", '') })],
  ['a renewal isn\'t noticed', b => ({ [R]: swap(b[R], "sig: [dir, day, first, lease.end, cost, title, desc].join('|')", "sig: [dir, day, first, cost].join('|')") })],
  ['every run makes a new series', b => ({ [R]: swap(b[R], "        if (rec && alive && rec.sig === plan.sig) { results.push(Object.assign(base, { did: 'kept', calendar: nameOf(t) })); return; }\n", '') })],
  ['the old series is left on renewal', b => ({ [R]: swap(b[R], "      if (rec && alive) hrDropSeries_(cal, rec.id);\n", '') })],
  ['a hand-deleted series isn\'t put back', b => ({ [R]: swap(b[R], "      if (rec && rec.id) { try { alive = !!cal.getEventSeriesById(rec.id); } catch (e) { alive = false; } }", "      if (rec && rec.id) alive = true;") })],
  ['an unlinked lease deletes its past months', b => ({ [R]: swap(b[R], "      if (exists[id]) hrEndSeries_(cal, store[key], today); else hrDropSeries_(cal, store[key].id);", "      hrDropSeries_(cal, store[key].id);") })],
  ['a deleted lease keeps its series', b => ({ [R]: swap(b[R], "      if (exists[id]) hrEndSeries_(cal, store[key], today); else hrDropSeries_(cal, store[key].id);", "      hrEndSeries_(cal, store[key], today);") })],
  ['one color for both', b => ({ [R]: swap(b[R], "feature: dir === 'out' ? 'rent_due' : 'rent_in'", "feature: 'rent_due'") })],
  ['the colors left out of Settings', b => ({ [N]: swap(b[N], ",\n  { k: 'rent_due', l: 'Rent due (Bills)', d: '6' }, { k: 'rent_in', l: 'Rent in (Bills)', d: '10' }]", "]") })],
  ['timed series instead of all day', b => ({ [N]: swap(b[N], "var ser = o.day ? cal.createAllDayEventSeries(title, o.day, o.recurrence, opts) : ", "var ser = ") })],
  ['no Bills calendar: no reason given', b => ({ [R]: swap(b[R], "if (!want) return { why: 'no Bills calendar is set (Settings › Calendars › Bills)' };", "if (!want) return { why: '' };") })],
  ['the first bill calendar listed is used', b => ({ [R]: swap(b[R], "return names.filter(function(n) { return /\\bbills?\\b/i.test(n); })[0] || names[0] || '';", "return names[0] || '';") })],
  ['Paid to ignores the home\'s People', b => ({ [R]: swap(b[R], "var who = hrText_(party) || hrText_(lease.counterparty)", "var who = hrText_(lease.counterparty)") })],
  ['Paid through left out', b => ({ [R]: swap(b[R], "    .concat(via ? ['Paid through: ' + via] : [])\n", '') })],
  ['blank lines kept', b => ({ [R]: swap(b[R], "    .concat(who ? [(dir === 'out' ? 'Paid to: ' : 'Paid by: ') + who] : [])", "    .concat([(dir === 'out' ? 'Paid to: ' : 'Paid by: ') + who])") })],
  ['the tenant read as the landlord', b => ({ [R]: swap(b[R], "if (/tenant|renter|lessee/i.test(l.role) && !o['in']) o['in'] = hrText_(p.name);", "if (/tenant|renter|lessee/i.test(l.role) && !o.out) o.out = hrText_(p.name);") })],
  ['Not set saved as words', b => ({ [R]: swap(b[R], "return /^(not set|none|-|—)$/i.test(t) ? '' : t.slice(0, 40);", "return t.slice(0, 40);") })],
  ['the form never saves Paid Through', b => ({ [W]: swap(b[W], "      if (p.paidThrough !== undefined && typeof hrSetPaid_ === 'function') hrSetPaid_(sheet, row, p.paidThrough);\n", '') })],
  ['Joint Chaos never used', b => ({ [R]: swap(b[R], "return t === 'Both' ? ['bills', 'joint'] : t === 'Joint Chaos' ? ['joint'] : ['bills'];", "return ['bills'];") })],
  ['switching off a calendar leaves it there', b => ({ [R]: swap(b[R], "              if (plan.want) hrDropSeries_(c0, rec.id); else hrEndSeries_(c0, rec, today);\n              delete store[key];\n              results.push(Object.assign(base, { did: 'removed', calendar: nameOf(t) }));", "              results.push(Object.assign(base, { did: 'kept', calendar: nameOf(t) }));") })],
  ['the same change said twice', b => ({ [R]: swap(b[R], "    if (g) g.calendar += ' and ' + r.calendar; else groups.push(Object.assign({}, r));", "    groups.push(Object.assign({}, r));") })],
  ['a rent day listed twice in Bills', b => ({ [W]: swap(b[W], "if (seen[rk]) return; seen[rk] = true;", "seen[rk] = true;") })],
  ['the form never saves Rent On', b => ({ [W]: swap(b[W], "      if (p.rentOn !== undefined && typeof hrSetOn_ === 'function') hrSetOn_(sheet, row, p.rentOn);\n", '') })],
  ['the lease\'s due day ignored', b => ({ [R]: swap(b[R], "var day = Math.min(28, hrDayValue_(lease.rentDay) || (line && line.day)", "var day = Math.min(28, (line && line.day)") })],
  ['any due day accepted', b => ({ [R]: swap(b[R], "return n >= 1 && n <= 28 && Math.floor(n) === n ? n : 0;", "return n || 0;") })],
  ['the form never saves the due day', b => ({ [W]: swap(b[W], "      if (p.rentDay !== undefined && typeof hrSetDay_ === 'function') hrSetDay_(sheet, row, p.rentDay);\n", '') })],
  ['not run nightly', b => ({ [H]: swap(b[H], "  try { if (typeof hrSync_ === 'function') hrSync_(); } catch (e) { Logger.log('hmCheckHomes_ rent days: ' + e.message); }   // HomeRent.js\n", '') })],
  ['the save reply leaves out the rent days', b => ({ [W]: swap(b[W], "  return { ok: true, id: id, rent: typeof hrSyncFor_ === 'function' ? hrSyncFor_(id) : '' };   // HomeRent.js", "  return { ok: true, id: id };") })],
  ['Rent in counted as a bill', b => ({ [W]: swap(b[W], "      if (/^✦\\s*🏠 rent in\\b/.test(titleLow)) return;\n", '') })],
  ['the card line differs between dashboards', b => ({ [L]: swap(b[L], "' on the '+ord+' · through '", "' · the '+ord+' · through '") })],
  ['the contract save is silent', b => ({ [A]: swap(b[A], "run(q,function(r){setMsg((f.id?'Saved ':'Added ')+(f.name||'the contract')+'.'+(r&&r.rent?' '+r.rent:''));});", "run(q);") })],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_homerent.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
