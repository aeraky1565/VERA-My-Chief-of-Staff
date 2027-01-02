// Negative controls for test_card_worth.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_card_worth');
const NAMES = ['CardWorth.js', 'PTOStrategy.js', 'WebApp.js', 'NightlyRunner.js', 'Features.js'];
const BASE = {}; NAMES.forEach(n => { BASE[n] = fs.readFileSync(path.join(SRC_DIR, n), 'utf8'); });
const swap = (file, from, to) => b => { if (b[file].indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); const o = {}; o[file] = b[file].split(from).join(to); return o; };
const CONTROLS = [
  ['shop returns count as perks', swap('CardWorth.js', "if (how === 'none' && !/^american express$/i.test(desc)) return;", '')],
  ['no guess by amount', swap('CardWorth.js', "how = hit ? 'guess' : 'none';", "hit = null; how = 'none';")],
  ['non-AMEX cards read', swap('CardWorth.js', "if (!/^amex/i.test(a)) return '';", '')],
  ['2024 credits read', swap('CardWorth.js', "if (!t.date || t.date < CW_FROM_ || !(Number(t.amount) > 0)) return;", "if (!t.date || !(Number(t.amount) > 0)) return;")],
  ['every Uber ride counts', swap('CardWorth.js', 'if (seen[m]) return; seen[m] = true;', '')],
  ['a credit adds a row beside your tick', swap('CardWorth.js', "if (t) { out.replaces = t; delete ticked[p.perkId + '|' + period]; }", '')],
  ['one tick taken by every credit', swap('CardWorth.js', " delete ticked[p.perkId + '|' + period];", '')],
  ['dates read as the stored instant (a day early in New York)', swap('CardWorth.js', 'return new Date(Math.round(d.getTime() / 864e5) * 864e5).toISOString().slice(0, 10);', 'return new Date(d.getTime() - 5 * 36e5).toISOString().slice(0, 10);')],
  ['bank dates not through cwDay_', swap('CardWorth.js', 'r[0] instanceof Date ? cwDay_(r[0])', "r[0] instanceof Date ? Utilities.formatDate(r[0], 'X', 'yyyy-MM-dd')")],
  ['assign keeps your tick too', swap('CardWorth.js', 'if (tick) U.sheet.deleteRow(tick.row);', '')],
  ['identical credits collapse to one', swap('CardWorth.js', "if (twins[k] > 1) k += '|' + twins[k];", '')],
  ['partner charge ignored', swap('CardWorth.js', "      hit = cwPartnerPerk_(t, card, mine, tx, cardNames);\n", '')],
  ['partner window unlimited', swap('CardWorth.js', 'return d >= 0 && d <= CW_PARTNER_DAYS_;', 'return d >= 0;')],
  ['partner charge on any card', swap('CardWorth.js', " || cwCardFor_(c.account, cardNames) !== card", '')],
  ['partner credit bigger than the perk', swap('CardWorth.js', "if (!perk || Number(credit.amount) > (Number(perk.amount) || 0) + 0.5) continue;", "if (!perk) continue;")],
  ['upgrades overwrite confirmed', swap('CardWorth.js', "(u.source === 'guess' || u.source === 'unassigned') && u.key && byKey[u.key]", "u.key && byKey[u.key]")],
  ['no December Uber bonus', swap('CardWorth.js', "var CW_UBER_DEC_BONUS_ = [[/platinum/i, 20]];", "var CW_UBER_DEC_BONUS_ = [];")],
  ['Uber bonus every month', swap('CardWorth.js', " || String(m).slice(-2) !== '12'", '')],
  ['Uber One counted as Uber Cash', swap('CardWorth.js', " && !/uber one/i.test(p.perk || '')", '')],
  ['bank keys forgotten', swap('CardWorth.js', 'if (keys[p.key]) return false;', '')],
  ['unassigned credits count', swap('CardWorth.js', "u.cardName === c.cardName && u.perkId && String(u.date)", "u.cardName === c.cardName && String(u.date)")],
  ['"don\'t use" ignored', swap('CardWorth.js', "p.cardName === c.cardName && !p.skip && (Number(p.amount) || 0) > 0", "p.cardName === c.cardName && (Number(p.amount) || 0) > 0")],
  ['break-even band too wide', swap('CardWorth.js', "r >= 0.75 ? 'even' : 'behind'", "r >= 0.5 ? 'even' : 'behind'")],
  ['half-years read as quarters', swap('CardWorth.js', "if (f === 'semiannual') return y + '-H' + (m <= 6 ? 1 : 2);", '')],
  ['the nightly import after the fee check', swap('NightlyRunner.js', "    S('importCardCredits_', 3, function() { importCardCredits_(); }),   // CardWorth.js: bank credits into Perk Uses, before the fee check reads them\n    S('checkCardHub_', 3, function() { checkCardHub_(); }),", "    S('checkCardHub_', 3, function() { checkCardHub_(); }),\n    S('importCardCredits_', 3, function() { importCardCredits_(); }),")],
  ['a route missing', swap('WebApp.js', "      case 'card_perk_skip':             return jsonOut_(webCardPerkSkip_(e));\n", '')],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_card_worth.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
