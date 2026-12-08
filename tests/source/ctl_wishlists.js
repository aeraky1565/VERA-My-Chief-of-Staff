// Negative controls for test_wishlists.js: revert ONE protection at a time and confirm
// the test bites. Several restore the real defect — the paragraph reader that turned
// every table cell into an "item" — and the rest guard what the new reader decides:
// columns by label, template rows dropped, the year it opens on, whose gifts flag.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_wishl');

const FILES = ['NightlyRunner.js', 'WishLists.js', 'Code.js', 'WebApp.js', 'README.md', 'docs/app.js', 'docs/dashboard-lite.html'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });

// An anchor that moved must THROW; replacements go through a function so `$` is literal.
const swap = (src, from, to) => {
  if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70));
  return src.replace(from, function() { return to; });
};
const WL = 'WishLists.js', LITE = 'docs/dashboard-lite.html';

const CONTROLS = {
  // ---- a wide year banner, and a doc in tabs ----------------------------------
  'only a 1×1 table is a year banner again': b => ({
    [WL]: swap(b[WL], "if (b.rows.length === 1 && b.rows[0].length && wishYearOf_(b.rows[0][0].text) &&", "if (b.rows.length === 1 && b.rows[0].length === 1 && wishYearOf_(b.rows[0][0].text) &&"),
  }),
  'a one-row table with text beside the year counts as a banner': b => ({
    [WL]: swap(b[WL], "          b.rows[0].slice(1).every(function(c) { return !String((c && c.text) || '').trim(); })) {", "          true) {"),
  }),
  'only the first tab is read again': b => ({
    [WL]: swap(b[WL], "wishDocAllBlocks_(DocumentApp.openById(entry.docId))", "wishDocBlocks_(DocumentApp.openById(entry.docId).getBody())"),
  }),
  'child tabs are skipped': b => ({
    [WL]: swap(b[WL], "      walk(typeof t.getChildTabs === 'function' ? t.getChildTabs() : []);\n", ""),
  }),
  'a tab’s name doesn’t open its year': b => ({
    [WL]: swap(b[WL], "      out.push({ t: 'p', text: String(t.getTitle() || ''), list: false, struck: false });\n", ""),
  }),
  // ---- the real defect, restored --------------------------------------------
  'every table cell becomes its own paragraph again (the pile of words)': b => ({
    [WL]: swap(b[WL], "    } else if (type === T.TABLE) {", "    } else if (false) {"),
  }),

  // ---- reading the doc --------------------------------------------------------
  'gift columns are read by position, not label': b => ({
    [WL]: swap(b[WL], "  var cItem = wishCol_(header, /^item/);", "  var cItem = 0;"),
  }),
  'blank template rows are kept as gifts': b => ({
    [WL]: swap(b[WL], "    if (!item || /^total\\b/i.test(item)) return;", "    if (/^total\\b/i.test(item)) return;"),
  }),
  'a Total row counts as a gift': b => ({
    [WL]: swap(b[WL], "    if (!item || /^total\\b/i.test(item)) return;", "    if (!item) return;"),
  }),
  'a ticked box is not read': b => ({
    [WL]: swap(b[WL], "    var ticked = function(c) { return c.struck || ", "    var ticked = function(c) { return "),
  }),
  'struck wishes count as still wanted': b => ({
    [WL]: swap(b[WL], "guessed: lk.guessed, done: !!b.struck }", "guessed: lk.guessed, done: false }"),
  }),
  'a one-cell year banner isn’t seen as a year': b => ({
    [WL]: swap(b[WL], "      if (b.rows.length === 1 && b.rows[0].length && wishYearOf_(b.rows[0][0].text) &&", "      if (false &&"),
  }),

  // ---- who and what -----------------------------------------------------------
  'Config initials are ignored': b => ({
    [WL]: swap(b[WL], "    var mapped = initials[t.toUpperCase()];", "    var mapped = null;"),
  }),
  'unclaimed wishes are never marked': b => ({
    [WL]: swap(b[WL], "    w.claimed = w.state !== 'open';", "    w.claimed = true;"),
  }),
  'checkbox ticks from the export ignored': b => ({
    [WL]: swap(b[WL], "    if (b.t === 'p') { if (b.list && ticks.lines[wishMdNorm_(b.text)]) b.struck = true; return; }", "    if (b.t === 'p') return;"),
  }),
  'an [x] item not seen as ticked': b => ({
    [WL]: swap(b[WL], "if ((li[2] && li[2].toLowerCase() === 'x') ||", "if ((false) ||"),
  }),
  'table ticks from the export ignored': b => ({
    [WL]: swap(b[WL], "      row.forEach(function(c, i) { if (i && c && hit[header[i]]) c.struck = true; });", ""),
  }),
  'the endpoint skips the export': b => ({
    [WL]: swap(b[WL], "      var blocks = wishApplyTicks_(wishDocAllBlocks_(DocumentApp.openById(entry.docId)), ticks);", "      var blocks = wishDocAllBlocks_(DocumentApp.openById(entry.docId));"),
  }),
  'a crossed wish in the table reads as bought': b => ({
    [WL]: swap(b[WL], "    w.state = g ? 'claimed' : w.done ? 'bought' : 'open';", "    w.state = w.done ? 'bought' : g ? 'claimed' : 'open';"),
  }),
  'a crossed wish not in the table reads as open': b => ({
    [WL]: swap(b[WL], "    w.state = g ? 'claimed' : w.done ? 'bought' : 'open';", "    w.state = g ? 'claimed' : 'open';"),
  }),
  'the claim carries no table row': b => ({
    [WL]: swap(b[WL], "    w.match = g ? view(g) : null;", "    w.match = null;"),
  }),
  'the year rolls over on Dec 26 instead of Jan 1': b => ({
    [WL]: swap(b[WL], "  return (today || new Date()).getFullYear();",
                     "  var t = today || new Date(); return t.getFullYear() + (t.getMonth() === 11 && t.getDate() > 25 ? 1 : 0);"),
  }),
  'an empty template year counts as started': b => ({
    [WL]: swap(b[WL], "  return !sec || (!sec.wishlist.length && !sec.gifts.length && !sec.ideas.length);", "  return !sec;"),
  }),

  // ---- a ticked box alone in a table cell (HTML export) ---------------------------
  'the HTML export is not read': b => ({
    [WL]: swap(b[WL], ", wishHtmlTicks_(wishDocExport_(entry.docId, 'text/html')));", ", null);"),
  }),
  'a line-through <li> is not a tick': b => ({
    [WL]: swap(b[WL], "return /<li\\b[^>]*text-decoration:\\s*line-through/i.test(h) || ", "return "),
  }),
  'the cell keeps its <td> attributes': b => ({
    [WL]: swap(b[WL], ".map(function(c) { return c.slice(c.indexOf('>') + 1); });", ";"),
  }),
  'the HTML ticks replace the Markdown ones': b => ({
    [WL]: swap(b[WL], "  [a, b].forEach(function(t) {", "  [b].forEach(function(t) {"),
  }),

  // ---- links and double-ups ---------------------------------------------------
  'a link is matched on its address, not its words': b => ({
    [WL]: swap(b[WL], "    var lk = wishLinkOf_(text, b.url);", "    var lk = { text: text + ' ' + (b.url || ''), url: b.url || '', guessed: false };"),
  }),
  'a pasted address stays in the words': b => ({
    [WL]: swap(b[WL], "  if (bare) { u = u || bare[1]; t = t.replace(bare[1], '')", "  if (bare) { u = u || bare[1]; t = t.replace('', '')"),
  }),
  'an address with no words is not named': b => ({
    [WL]: swap(b[WL], "  return { text: wishSlugName_(u) || 'A link, no description', url: u, guessed: true };", "  return { text: u, url: u, guessed: false };"),
  }),
  'any link is kept, not just web ones': b => ({
    [WL]: swap(b[WL], "  if (!/^https?:\\/\\//i.test(u)) u = '';\n", ""),
  }),
  'only the first gift on a wish is kept (no double-up)': b => ({
    [WL]: swap(b[WL], "    w.matches = gs.map(view);", "    w.matches = gs.slice(0, 1).map(view);"),
  }),
  'gifts on a wish are not marked': b => ({
    [WL]: swap(b[WL], "    gs.forEach(function(x) { x.forWish = true; });", ""),
  }),
  'the link on a paragraph is dropped': b => ({
    [WL]: swap(b[WL], "struck: wishStruck_(el), url: wishLink_(el) });", "struck: wishStruck_(el) });"),
  }),

  // ---- flags ----------------------------------------------------------------
  'everyone’s gifts flag, not just ours': b => ({
    [WL]: swap(b[WL], "      if (!g.ours) return;\n", ''),
  }),
  'flags fire outside December': b => ({
    [WL]: swap(b[WL], "  if (m !== 12 || d > lastDay) return [];\n", ''),
  }),
  '"not wrapped" fires from Dec 1': b => ({
    [WL]: swap(b[WL], "(!g.wrapped && d >= wrapDay)", "(!g.wrapped)"),
  }),
  'closing stale flags touches other kinds of flag': b => ({
    [WL]: swap(b[WL], "    if (key.indexOf(WISH_FLAG_PREFIX_) !== 0 || dueKeys[key]) continue;", "    if (dueKeys[key]) continue;"),
  }),

  // ---- the view -------------------------------------------------------------
  'one dashboard’s view drifts from the other': b => ({
    [LITE]: swap(b[LITE], "'🎄 Christmas ' + shown", "'🎄 Xmas ' + shown"),
  }),
};

let allBit = true;
Object.keys(CONTROLS).forEach(name => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch;
  try { patch = CONTROLS[name](BASE); }
  catch (e) { console.log('\n=== CONTROL: ' + name); console.log('  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  const changed = [];
  Object.keys(files).forEach(f => {
    if (files[f] !== BASE[f]) changed.push(f);
    const dest = path.join(OUT, f);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, files[f]);
  });

  const r = cp.spawnSync('node', ['test_wishlists.js'], {
    cwd: __dirname, encoding: 'utf8',
    env: Object.assign({}, process.env, { VERA_ROOT: OUT }),
  });
  const out = (r.stdout || '') + (r.stderr || '');
  const fails = (out.match(/^  FAIL .*$/gm) || []).map(s => s.replace(/^  FAIL /, '').trim().split('  — ')[0]);
  const crashed = r.status !== 0 && fails.length === 0;

  console.log('\n=== CONTROL: ' + name);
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
