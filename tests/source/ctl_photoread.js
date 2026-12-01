// Negative controls for test_photoread.js: break ONE rule of photos without AI (#260 phase 2, PhotoRead.js) and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_photoread');
const P = 'PhotoRead.js', W = 'WebApp.js', E = 'Eyes.js', GC = 'GiftCards.js', PA = 'Pantry.js', GQ = 'GroceryRun.js', GW = 'AiGateway.js';
const FILES = [P, W, E, GC, PA, GQ, GW, 'NeighborhoodWatcher.js', 'Scheduler.js', 'AirportRide.js', 'Slack.js', 'System.js', 'docs/app.js', 'docs/dashboard-lite.html'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.split(from).join(to); };
const T = 'test_photoread.js';
const CONTROLS = [
  ['OCR copy not removed', P, "    if (id) { try { Drive.Files.remove(id); }", "    if (false) { try { Drive.Files.remove(id); }"],
  ['OCR copy removed only when reading worked', P, "  } finally {\n    if (id) {", "  }\n  {\n    if (id && text) {"],
  ['OCR not recorded in API health', P, "try { if (typeof recordApiHealth_ === 'function') recordApiHealth_('drive:ocr', !err, err); } catch (e3) {}", ''],
  ['OCR goes to the Drive root', P, "    if (folder) meta.parents = [folder];", ''],
  ['rule kept without reproducing', P, "    if (ok) ups.push({ kind: 'line', key: key, rule: rule, ev: 'learn' });", "    ups.push({ kind: 'line', key: key, rule: rule, ev: 'learn' });"],
  ['same price on two lines still learned', P, "    if (hits.length !== 1) return;", "    if (!hits.length) return;"],
  ['field label kept without reading back', P, "    if (back && back.replace(/[^0-9A-Za-z]/g, '') === v.replace(/[^0-9A-Za-z]/g, '')) ups.push(", "    if (true) ups.push("],
  ['corrections never move to review', P, "  o.status = o.status === 'active' ? 'check' : 'review';", "  o.status = 'check';"],
  ['a rule under review still applied', P, "  return e && e.status !== 'review' ? e.rule : null;", "  return e ? e.rule : null;"],
  ['used never counted', P, "  if (up.ev === 'used') { o.used++; return o; }", "  if (up.ev === 'used') { return o; }"],
  ['the cache isn’t cleared on write', P, "    try { CacheService.getScriptCache().remove(PR_CACHE_KEY_); } catch (e) {}", ''],
  ['receipt text kept in the Rules tab', P, "    var row = [u.kind, u.key, JSON.stringify(next.rule),", "    var row = [u.kind, u.key + ' ' + JSON.stringify(u), JSON.stringify(next.rule),"],
  ['AI-off returns an error instead of OCR', P, "  if (ocr) {\n    var rules = prRules_(), got = null;", "  if (false) {\n    var rules = prRules_(), got = null;"],
  ['AI result not learned from', P, "    if (ocr && o.learn) {", "    if (false) {"],
  ['a throwing AI call crashes the read', P, "  try { resp = o.ai(); code = resp.getResponseCode(); } catch (e) { code = 0; Logger.log('prRead_ ' + task + ': ' + e.message); }", "  resp = o.ai(); code = resp.getResponseCode();"],
  ['totals read as items', P, "      if (!prLineKey_(desc) || PR_SKIP_LINE_.test(desc) || PR_SKIP_LINE_.test(l)) return;", "      if (!prLineKey_(desc)) return;"],
  ['name-then-price lines dropped', P, "      var desc = m[1] || pend; pend = '';", "      var desc = m[1]; pend = '';"],
  ['a future receipt date used', P, ".filter(function(d) { return !opts.today || d.ymd <= opts.today; })", ""],
  ['MM/YY read as a day', P, "  if (mmyy) { var y = 2000", "  if (false) { var y = 2000"],
  ['eye exam and expiry mixed up', P, "dates.push({ ymd: d.ymd, l: l.slice(from, d.at) || l }); from = d.at + 1;", "dates.push({ ymd: d.ymd, l: l });"],
  ['contacts BC read as a power', P, "if (kind === 'contacts' && !/^[+\\-]/.test(s) && n >= 7.5 && n <= 10 && bc == null) { bc = s; return; }", ''],
  ['eyes without AI not marked to check', E, "(EY_FIELDS_[kind] || []).filter(function(k) { return eyText_(got[k]); }).concat(pr.unsure || [])", "(pr.unsure || [])"],
  ['learned gift card label ignored', P, "  var number = field('number', PR_CARDNUM_RE_), pin = field('pin', PR_PIN_RE_), m;", "  var number = '', pin = '', m;"],
  ['coupon file not checked', W, "  var f = gcFileBlock_(b.imageBase64, b.imageMimeType);\n  if (f.error) return { ok: false, error: f.error };\n  var prompt =\n    'Extract coupon", "  var f = { block: { source: { data: b.imageBase64, media_type: b.imageMimeType } } };\n  var prompt =\n    'Extract coupon"],
  ['receipt lines lose their fingerprint', PA, "lines.forEach(function(l, i) { l.rk = r.obj[i] && r.obj[i].rk || ''; l.source = r.source; });", "lines.forEach(function(l, i) { l.source = r.source; });"],
  ['saves don’t teach the rules', W, "  if (r && r.ok && typeof prNoteSaved_ === 'function') prNoteSaved_(b.items.slice(0, 100));", ''],
  ['photos still phase 1', GW, "var AI_PHASE_SHIPPED_ = 3;", "var AI_PHASE_SHIPPED_ = 1;"],
  ['no drive:ocr in API health', 'System.js', "  'drive:ocr':", "  'drive:ocr-old':"],
  ['Slack doesn’t say it was read without AI', 'Slack.js', "(read without AI, check the dates)", "(check the dates)"],
  ['full dashboard drops the fingerprint', 'docs/app.js', "kind:f.kinds[lines.indexOf(x)],rk:x.rk||''}", "kind:f.kinds[lines.indexOf(x)]}"],
  ['lite has no label helper', 'docs/dashboard-lite.html', "function photoSrcChip_(h,src){", "function photoSrcChipX_(h,src){"],
].map(c => [c[0], b => ({ [c[1]]: swap(b[c[1]], c[2], c[3]) })]);
let allBit = true;
CONTROLS.forEach(function(c) {
  const name = c[0];
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch;
  try { patch = c[1](BASE); }
  catch (e) { console.log('\n=== CONTROL: ' + name); console.log('  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch), changed = [];
  fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { const dest = path.join(OUT, f); fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, fs.readFileSync(path.join(SRC_DIR, f))); });
  Object.keys(files).forEach(f => { if (files[f] !== BASE[f]) changed.push(f); const dest = path.join(OUT, f); fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, files[f]); });
  const r = cp.spawnSync('node', [T], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
  const out = (r.stdout || '') + (r.stderr || '');
  const fails = (out.match(/^  FAIL .*$/gm) || []).map(s => s.replace(/^  FAIL /, '').trim().split('  — ')[0]);
  const crashed = r.status !== 0 && fails.length === 0;
  console.log('\n=== CONTROL: ' + name + '  (' + T + ')');
  if (!changed.length) { console.log('  !! MUTATION DID NOT APPLY — vacuous'); allBit = false; return; }
  if (crashed) { console.log('  !! CRASHED with no clean assertion failure'); console.log(out.split('\n').slice(-6).join('\n')); allBit = false; return; }
  if (!fails.length) { console.log('  !! NOTHING BIT (patched: ' + changed.join(', ') + ')'); allBit = false; return; }
  console.log('  ' + fails.length + ' bit:'); fails.slice(0, 3).forEach(f => console.log('    - ' + f));
});
fs.rmSync(OUT, { recursive: true, force: true });
console.log('\n' + (allBit ? 'ALL CONTROLS BIT' : 'SOME CONTROLS DID NOT BITE'));
process.exit(allBit ? 0 : 1);
