// Negative controls for test_giftcards.js: break ONE rule of Home Front › Savings › Gift cards and
// confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_gc');
const FILES = ['GiftCards.js', 'Code.js', 'TripIdeas.js', 'WebApp.js', 'NightlyRunner.js', 'Chat.js', 'Settings.js', 'FlagsTasks.js'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => {
  if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70));
  return src.split(from).join(to);
};
const T = 'test_giftcards.js';
const CONTROLS = [
  ["numbers in the page list", "GiftCards.js", "var c = { id: r.id, store: r.store, kind: r.kind, last4: gcMask_(r.number),", "var c = { id: r.id, store: r.store, kind: r.kind, number: r.number, last4: gcMask_(r.number),"],
  ["mask shows more digits", "GiftCards.js", "return d ? '••••' + d.slice(-4).toUpperCase() : '';", "return d ? '••••' + d.slice(-8).toUpperCase() : '';"],
  ["hidden cards shown", "GiftCards.js", "return card.hideFrom.toLowerCase() !== String(viewer).toLowerCase();", "return true;"],
  ["a present for Victoria not hidden by default", "GiftCards.js", "var hideFrom = !toGive ? '' : b.hideFrom === undefined ?", "var hideFrom = !toGive ? '' : false ?"],
  ["reveal ignores hiding", "GiftCards.js", "return gcVisible_(r, gcViewer_()) ? { at: at, row: r } : null;", "return { at: at, row: r };"],
  ["to give counted as yours", "GiftCards.js", "if (r.holder === 'To give') {\n      out.toGive.push(c);", "if (false) {\n      out.toGive.push(c);"],
  ["used up still listed", "GiftCards.js", "if (r.status === 'Used up' || r.status === 'Given') { out.done.push(c); return; }", ""],
  ["used more than left goes negative", "GiftCards.js", "gcRound_(Math.max(0, (f.row.balance || 0) - used))", "gcRound_((f.row.balance || 0) - used)"],
  ["$0 stays active", "GiftCards.js", "var status = nb === 0 ? 'Used up' :", "var status = false ? 'Used up' :"],
  ["edit wipes the number", "GiftCards.js", "number === undefined ? (old ? old.number : '') : number", "number === undefined ? '' : number"],
  ["formulas allowed", "GiftCards.js", "if ([store, b.holder, b.forPerson, b.occasion, b.notes].some(gcBad_))", "if (false)"],
  ["to give not in Gift Ideas", "GiftCards.js", "if (toGive && !giftId && typeof webAddGiftIdea_ === 'function') {", "if (false) {"],
  ["given not marked in Gift Ideas", "GiftCards.js", "if (status === 'Given' && f.row.giftId && typeof webGiftGiven_ === 'function') {", "if (false) {"],
  ["7-day flag never", "GiftCards.js", "var GC_EXPIRY_DAYS_ = [30, 7]", "var GC_EXPIRY_DAYS_ = [30, -1]"],
  ["flags for used-up cards", "GiftCards.js", "if (r.status !== 'Active' || !r.expires || !((r.balance || 0) > 0)) return;", "if (!r.expires) return;"],
  ["full number in a flag", "GiftCards.js", "' to use it (' + gcMask_(r.number) + ').", "' to use it (' + r.number + ')."],
  ["stale nudge never", "GiftCards.js", "c.stale = c.checked ? gcDays_(c.checked, today) > GC_STALE_DAYS_ : false;", "c.stale = false;"],
  ["dismissed still shown", "GiftCards.js", "if (dismissed.indexOf(k2) === -1) out.needs.push(", "out.needs.push("],
  ["ads sent to Claude", "GiftCards.js", "if (!gcLooksLikeGift_(subject, body)) return;", ""],
  ["emails read twice", "GiftCards.js", "if (seen.indexOf(mid) !== -1 || asked >= GC_SCAN_MAX_) return;", "if (asked >= GC_SCAN_MAX_) return;"],
  ["a known card found again", "GiftCards.js", "if (num && have.indexOf(gcDigits_(num)) !== -1) return;", ""],
  ["Victoria adds Ahmed's Gmail finds", "GiftCards.js", "if (typeof peopleOwnerOnly_ === 'function' && peopleOwnerOnly_()) return peopleOwnerOnly_();", ""],
  ["Gmail finds shown to everyone", "GiftCards.js", "owner ? st.found : []", "st.found"],
  ["a Gmail failure stops the flags", "GiftCards.js", "try { out.found = gcScanGmail_(); } catch (e) { out.scanError = e.message;", "try { out.found = gcScanGmail_(); } catch (e) { throw e; out.scanError = e.message;"],
  ["expired cards nudged", "GiftCards.js", "if (r.expires && gcDays_(today, r.expires) < 0) return;", ""],
  ["short names match", "GiftCards.js", "return s.length >= 4 && l.indexOf(s) === 0;", "return l.indexOf(s) === 0;"],
  ["chat shows full numbers", "GiftCards.js", "': ' + gcMoney_(x.balance || 0) + ' ' + x.last4 +", "': ' + gcMoney_(x.balance || 0) + ' ' + gcText_((gcRows_().filter(function(z) { return z.id === x.id; })[0] || {}).number) +"],
  ["chat picks the first of two", "GiftCards.js", "if (rows.length > 1) return 'There are ' + rows.length + ' ' + store + ' cards (", "if (false) return 'There are ' + rows.length + ' ' + store + ' cards ("],
  ["a PDF sent as an image", "GiftCards.js", "type: m === 'application/pdf' ? 'document' : 'image'", "type: 'image'"],
  ["any file type sent", "GiftCards.js", "if (GC_FILE_MIMES_.indexOf(m) === -1) return { error:", "if (false) return { error:"],
  ["no size limit", "GiftCards.js", "if (data.length > GC_MAX_B64_) return", "if (false) return"],
  ["no nightly step", "NightlyRunner.js", "    S('checkGiftCards_', 3, function() { checkGiftCards_(); }),", ""],
  ["no chat second pass", "Chat.js", " || x.indexOf('GIFTCARDS:') === 0;", ";"],
].map(c => [c[0], b => ({ [c[1]]: swap(b[c[1]], c[2], c[3]) }), T]);

let allBit = true;
CONTROLS.forEach(function(c) {
  const name = c[0], test = c[2];
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch;
  try { patch = c[1](BASE); }
  catch (e) { console.log('\n=== CONTROL: ' + name); console.log('  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  const changed = [];
  Object.keys(files).forEach(f => {
    if (files[f] !== BASE[f]) changed.push(f);
    const dest = path.join(OUT, f);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, files[f]);
  });
  const env = Object.assign({}, process.env, { VERA_ROOT: OUT });
  const r = cp.spawnSync('node', [test], { cwd: __dirname, encoding: 'utf8', env });
  const out = (r.stdout || '') + (r.stderr || '');
  const fails = (out.match(/^  FAIL .*$/gm) || []).map(s => s.replace(/^  FAIL /, '').trim().split('  — ')[0]);
  const crashed = r.status !== 0 && fails.length === 0;
  console.log('\n=== CONTROL: ' + name + '  (' + test + ')');
  if (!changed.length) { console.log('  !! MUTATION DID NOT APPLY — vacuous'); allBit = false; return; }
  if (crashed)         { console.log('  !! CRASHED with no clean assertion failure'); console.log(out.split('\n').slice(-6).join('\n')); allBit = false; return; }
  if (!fails.length)   { console.log('  !! NOTHING BIT (patched: ' + changed.join(', ') + ')'); allBit = false; return; }
  console.log('  ' + fails.length + ' bit:');
  fails.slice(0, 3).forEach(f => console.log('    - ' + f));
  if (fails.length > 3) console.log('    … and ' + (fails.length - 3) + ' more');
});

fs.rmSync(OUT, { recursive: true, force: true });
console.log('\n' + (allBit ? 'ALL CONTROLS BIT' : 'SOME CONTROLS DID NOT BITE'));
process.exit(allBit ? 0 : 1);
