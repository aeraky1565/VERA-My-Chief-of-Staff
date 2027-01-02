// Negative controls for test_homeutilities.js: revert ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_homeutilities');
const FILES = fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js'));
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.replace(from, () => to); };
const U = 'HomeUtilities.js', W = 'WebApp.js', H = 'Homes.js', N = 'Neighborhood.js';
const CONTROLS = [
  ['the Tasks tab read for every bill', b => ({ [U]: swap(b[U], "        var t = soon ? utTask_(it, soon, today, taskSeen) : '';", "        var t = soon ? utTask_(it, soon, today) : '';") })],
  ['home-less utilities sent to Victoria', b => ({ [H]: swap(b[H], "utilityFlags: [], otherUtilities: [] });", "utilityFlags: [] });") })],
  ['made events lost on a calendar error', b => ({ [U]: swap(b[U], "      store[it.key] = rec;\n", "") })],
  ['one item’s error stops the whole sync', b => ({ [U]: swap(b[U], "        Logger.log('utSync_ ' + it.key + ': ' + itemErr.message);\n", "        throw itemErr;\n") })],
  ['a failed card read removes payment days', b => ({ [U]: swap(b[U], " || !cal || failed[key.split(':')[0]]) return;", " || !cal) return;") })],
  ['a sub with no date gets an event', b => ({ [U]: swap(b[U], "s.perk || !s.onCalendar || !/^\\d{4}-\\d{2}-\\d{2}$/.test(s.nextCharge || '') ||", "s.perk || !s.onCalendar || s.nextCharge === undefined ||") })],
  ['an unticked sub gets an event', b => ({ [U]: swap(b[U], "s.perk || !s.onCalendar ||", "s.perk ||") })],
  ['a perk sub gets its own event', b => ({ [U]: swap(b[U], "if (s.paidThrough !== 'Card' || s.perk || !s.onCalendar", "if (s.paidThrough !== 'Card' || !s.onCalendar") })],
  ['archived subs still count', b => ({ [U]: swap(b[U], "return (subs || []).filter(function(s) { return s && s.id && !/^(archived|ended)$/i.test(s.status || ''); });", "return (subs || []).filter(function(s) { return s && s.id; });") })],
  ['a cancel date ignored', b => ({ [U]: swap(b[U], "ends: /^cancel$/i.test(s.endKind || '') ? s.endDate || '' : ''", "ends: ''") })],
  ['a yearly sub monthly', b => ({ [U]: swap(b[U], "var months = /year|annual/i.test(s.billing) ? 12 :", "var months = false ? 12 :") })],
  ['perk lines on every card', b => ({ [U]: swap(b[U], "s.perk && utText_(s.card).toLowerCase() === utText_(cardName).toLowerCase();", "s.perk;") })],
  ['no credit left shown', b => ({ [U]: swap(b[U], "+ (left != null && left > 0.004 ? ' (' + utMoney_(left) + ' left)' : '');", ";") })],
  ['Verizon perks in no event', b => ({ [U]: swap(b[U], "      .concat(u.type === 'Phone' && /verizon/i.test(cname) ? utVerizonLines_(live) : [])\n", "") })],
  ['subscription events read as bills', b => ({ [U]: swap(b[U], " || /^🔁 /.test(t)) return true;", ") return true;") })],
  ['a perk change not said', b => ({ [U]: swap(b[U], "  return moved.length ? 'Updated on the Bills calendar: ' + moved.join(', ') + '.' : '';", "  return '';") })],
  ['a row with no home dropped', b => ({ [U]: swap(b[U], "filter(function(u) { return u.id; });   // a blank Home", "filter(function(u) { return u.id && u.home; });   // a blank Home") })],
  ['no home: listed under no one', b => ({ [U]: swap(b[U], "    res.otherUtilities = utils.filter(function(u) { return !u.home; })", "    res.otherUtilities = utils.filter(function(u) { return false; })") })],
  ['no home: the cheat sheet still written', b => ({ [U]: swap(b[U], "  try { if (home && home.kind === 'main' && utOn_", "  try { var hhm = home || { kind: 'main' }; if (hhm.kind === 'main' && utOn_") })],
  ['no home: a home still required', b => ({ [U]: swap(b[U], "  if (!home && !b.noHome) return", "  if (!home) return") })],
  ['a Company household is not required', b => ({ [U]: swap(b[U], "if (/^company$/i.test(utText_(h.relationship))) hh[h.id] = h;", "hh[h.id] = h;") })],
  ['the website read as an ordinary number', b => ({ [U]: swap(b[U], "    if (/^(website|web|site|url)$/i.test(m[1].trim())) out.website = m[2];\n    else out.contacts.push", "    out.contacts.push") })],
  ['blank contact lines kept', b => ({ [U]: swap(b[U], "return (contacts || []).filter(function(c) { return utText_(c.label) && utText_(c.value); })", "return (contacts || []).filter(function(c) { return true; })") })],
  ['the full account number in the event', b => ({ [U]: swap(b[U], ".concat(u.account ? ['Account: ' + utLast4_(u.account)] : [])", ".concat(u.account ? ['Account: ' + u.account] : [])") })],
  ['the pay day ignores the due day', b => ({ [U]: swap(b[U], "var pay = utDay_(c.payDay) || due, auto", "var pay = utDay_(c.payDay) || 1, auto") })],
  ['closed cards still pay', b => ({ [U]: swap(b[U], "if (!utText_(c.id) || !due || !cfOpen_(c)) return;", "if (!utText_(c.id) || !due) return;") })],
  ['an ended utility still pays', b => ({ [U]: swap(b[U], "if (!u.id || !pay || (u.ends && u.ends < today)) return;", "if (!u.id || !pay) return;") })],
  ['dates before today kept', b => ({ [U]: swap(b[U], "if (d < today || (it.starts", "if ((it.starts") })],
  ['a later start ignored', b => ({ [U]: swap(b[U], " || (it.starts && d < it.starts.slice(0, 10) && it.starts.length === 10)", "") })],
  ['the end date ignored', b => ({ [U]: swap(b[U], " || (it.ends && d > it.ends)) return;", ") return;") })],
  ['quarterly anchored to the start, not the first bill', b => ({ [U]: swap(b[U], "firstBill: u.firstBill || (u.starts || '').slice(0, 7)", "firstBill: (u.starts || '').slice(0, 7)") })],
  ['a gap is never flagged', b => ({ [U]: swap(b[U], "      if (!ofType.some(function(u) { return utOn_(u, from); })) {", "      if (false) {") })],
  ['a new home checked from today, not move-in', b => ({ [U]: swap(b[U], "from = h.since && h.since > today ? h.since : today;", "from = today;") })],
  ['the same company in two homes flagged', b => ({ [U]: swap(b[U], "var ofType = mine.filter(function(u) { return u.type === t && (!u.ends || u.ends >= today); });", "var ofType = (utils || []).filter(function(u) { return u.type === t && (!u.ends || u.ends >= today); });") })],
  ['a clean switch read as an overlap', b => ({ [U]: swap(b[U], "if (!s || s <= e) {", "if (!s || s <= e || true) {") })],
  ['every run makes new events', b => ({ [U]: swap(b[U], "        if (rec.ev[d]) return;\n", '') })],
  ['a change leaves the old days', b => ({ [U]: swap(b[U], "if (changed || !wantSet[d]) { utDrop_(cal, rec.ev[d]); delete rec.ev[d]; touched = true; }", "if (!wantSet[d]) { utDrop_(cal, rec.ev[d]); delete rec.ev[d]; touched = true; }") })],
  ['past days deleted on a change', b => ({ [U]: swap(b[U], "        if (d < today) return;   // past days stay\n", '') })],
  ['autopay off still makes events', b => ({ [U]: swap(b[U], "want = it.autopay ? dates : []", "want = dates") })],
  ['autopay off makes no Task', b => ({ [U]: swap(b[U], "var t = soon ? utTask_(it, soon, today, taskSeen) : '';", "var t = '';") })],
  ['the Task made twice', b => ({ [U]: swap(b[U], "  if (seen.notes.some(function(n) { return n.indexOf(tag) !== -1; })) return 'kept';\n", '') })],
  ['a removed item keeps its days', b => ({ [U]: swap(b[U], "      Object.keys(store[key].ev || {}).forEach(function(d) { if (d >= today) utDrop_(cal, store[key].ev[d]); });\n", '') })],
  ['one item\'s sync touches the others', b => ({ [U]: swap(b[U], "      if (onlyKey && it.key !== onlyKey) return;\n", '') })],
  ['the wrong color', b => ({ [U]: swap(b[U], "veraCreateEvent_('bill_pay', {", "veraCreateEvent_('card_fee', {") })],
  ['the ✦ check skipped', b => ({ [U]: swap(b[U], "  if (t.indexOf('✦') !== 0) return false;\n  t = t.slice(1).replace(/^\\s+/, '');", "  t = t.replace(/^✦\\s*/, '');") })],
  ['annual fees read as payments', b => ({ [U]: swap(b[U], "if (/^💳 .+ payment$/.test(t) || /^🔁 /.test(t)) return true;", "if (/^💳 /.test(t) || /^🔁 /.test(t)) return true;") })],
  ['the reader doesn\'t skip VERA\'s days', b => ({ [W]: swap(b[W], "      if (typeof utIsOwnTitle_ === 'function' && utIsOwnTitle_(title)) return;\n", '') })],
  ['a bad day accepted', b => ({ [U]: swap(b[U], "  if (utText_(b.dueDay) && !due) return { error: 'The due day is a day of the month, 1 to 31.' };\n", '') })],
  ['an end before the start accepted', b => ({ [U]: swap(b[U], "  if (starts && ends && ends < starts) return { error: 'It ends before it starts.' };\n", '') })],
  ['Bill Schedule never follows', b => ({ [U]: swap(b[U], "  if (u.dueDay) put(2, u.dueDay);\n", '') })],
  ['a missing Bill Schedule line not added', b => ({ [U]: swap(b[U], "    sh.appendRow([u.trackerLine, u.dueDay || '', u.paidFrom, u.autopay ? true : false, '', 'bill', '', '', cad, u.firstBill || '']);\n    return 'added';", "    return '';") })],
  ['the cheat sheet label replaced', b => ({ [U]: swap(b[U], "if (c.name) out.push({ label: 'Provider', alt: /^(provider|company|.* co)$/i, value: c.name });", "if (c.name) out.push({ label: 'Provider', value: c.name });") })],
  ['the cheat sheet rewritten when nothing changed', b => ({ [U]: swap(b[U], "    if (utText_(rows[at][3]) === l.value) return;\n", '') })],
  ['an unchanged company rewritten', b => ({ [U]: swap(b[U], "    if (!same) {", "    if (true) {") })],
  ['a new company not marked Company', b => ({ [U]: swap(b[U], "var hh = webSaveHousehold_({ household: name, relationship: 'Company' });", "var hh = webSaveHousehold_({ household: name, relationship: 'Other' });") })],
  ['the move doesn\'t end the old one', b => ({ [U]: swap(b[U], "if (r2 !== -1 && day) { sh.getRange(r2, 15).setValue(day);", "if (r2 !== -1 && day) {") })],
  ['the save message leaves out the calendar', b => ({ [U]: swap(b[U], "  try { said.push(utSyncFor_('util:' + id)); } catch (e) { said.push('Payment days not updated: ' + e.message); }", "  try { utSyncFor_('util:' + id); } catch (e) {}") })],
  ['an unknown home saved', b => ({ [U]: swap(b[U], "  if (!noHome && !home) return { ok: false, error: 'That home isn’t in Household › Homes any more.' };\n", "  if (!noHome && !home) home = { name: '?' };\n") })],
  ['the route isn\'t owner only', b => ({ [W]: swap(b[W], "return jsonOut_(peopleOwnerOnly_() || webHomeUtilitySave_(body));", "return jsonOut_(webHomeUtilitySave_(body));") })],
  ['Victoria sees utilities', b => ({ [H]: swap(b[H], ".map(function(h) { return Object.assign({}, h, { utilities: [] }); })", "") })],
  ['not run nightly', b => ({ [H]: swap(b[H], "  try { if (typeof utNightly_ === 'function') utNightly_(); } catch (e) { Logger.log('hmCheckHomes_ payment days: ' + e.message); }   // HomeUtilities.js\n", '') })],
  ['no color in Settings', b => ({ [N]: swap(b[N], ", { k: 'bill_pay', l: 'Card & utility payments (Bills)', d: '6' }", '') })],
  ['Peacock again', b => ({ [N]: swap(b[N], "l: 'Card & utility payments (Bills)', d: '6' }", "l: 'Card & utility payments (Bills)', d: '7' }") })],
  ['a new color isn\'t noticed', b => ({ [U]: swap(b[U], "    items.forEach(function(it) { it.sig += '|c' + color; });\n", '') })],
  ['a card save is silent about payments', b => ({ [W]: swap(b[W], "      var pw = ''; try { pw = utSyncFor_('card:' + id); } catch (pwErr) { Logger.log('webUpdateCard_ payment: ' + pwErr.message); }\n", "      var pw = '';\n") })],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_homeutilities.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
