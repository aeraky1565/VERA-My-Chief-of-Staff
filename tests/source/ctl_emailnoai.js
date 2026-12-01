// Negative controls for test_emailnoai.js: break ONE rule of emails without AI (#260 phase 4, EmailNoAi.js) and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_emailnoai');
const N = 'EmailNoAi.js', EP = 'EmailParser.js', EA = 'EmailAdmin.js', GW = 'AiGateway.js', P = 'PhotoRead.js';
const FILES = [N, EP, EA, GW, P, 'docs/app.js'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.split(from).join(to); };
const T = 'test_emailnoai.js';
const CONTROLS = [
  ['markup ignored', N, "  var r = enMarkup_(cand.html);\n", "  var r = null;\n"],
  ['plain reads count as sure', N, "(r.via === 'markup' || r.via === 'learned') && r.basic.type", "r.basic.type"],
  ['"confirmed" read as a code', N, "if (/\\d/.test(m[1]) || (m[1] === m[1].toUpperCase() && m[1].length >= 6)) return m[1];", "return m[1];"],
  ['a learned layout kept without reading back', N, "  if (back.basic.type !== basic.type || back.basic.date !== basic.date || (conf && back.rich.confirmationNumber !== conf)) return [];", ""],
  ['the email’s values stored in the rule', N, "  return [{ kind: 'email', key: snd.domain, rule: rule, ev: 'learn' }];", "  return [{ kind: 'email', key: snd.domain, rule: Object.assign({ sample: all.slice(0, 80) }, rule), ev: 'learn' }];"],
  ['a rule under review still used', N, "var e = key && rules && rules.email && rules.email[key], rule = e && e.status !== 'review' ? e.rule : null;", "var e = key && rules && rules.email && rules.email[key], rule = e ? e.rule : null;"],
  ['unknown emails dropped instead of kept', EP, "    } else {\n      enQueue_(cand);\n    }", "    } else {\n    }"],
  ['unsure bookings get no flag', EP, "      writeFlags([f]);\n      markProcessed_(cand.id, cand.subject, 'held', 'no_ai', '');", "      markProcessed_(cand.id, cand.subject, 'held', 'no_ai', '');"],
  ['AI down drops the batch', EP, "if (!results.length && _epAiCode_ !== 200 && typeof enRead_ === 'function') {", "if (false) {"],
  ['the queue isn’t searched', EP, " OR label:vera-no-ai';", "';"],
  ['queue label never removed', EP, "  if (typeof enUnqueue_ === 'function') enUnqueue_(cand);   // done", "  // done"],
  ['a failed enrich still marked enriched', EP, "    if (enrichData === null) { epHoldForAi_(cand); return; }   // AI down mid-way", "    if (enrichData === null) enrichData = {};   // AI down mid-way"],
  ['a failed enrich on a held match still held', EP, "    enrichData = enrichOr();\n    if (enrichData === null) { epHoldForAi_(cand); return; }\n", "    enrichData = enrichOr() || {};\n"],
  ['extraction still routed as general', EP, "  var r = callClaudeJsonDetailed_(prompt, { task: 'email_parse' });\n  return r.error ? (r.kind === 'http' || r.kind === 'network' ? null : { basic: {}, rich: {} })", "  var r = callClaudeJsonDetailed_(prompt, {});\n  return r.error ? (r.kind === 'http' || r.kind === 'network' ? null : { basic: {}, rich: {} })"],
  ['no-AI rows not marked', EP, "noAi ? 'created_no_ai' : 'created'", "'created'"],
  ['inbox: unsubscribe mail not promotional', N, "    else if (enIsPromo_(it.listUnsub, it.body)) sorted.push(", "    else if (false) sorted.push("],
  ['inbox: unknown senders guessed', N, "    else left.push(it.id);", "    else sorted.push({ id: it.id, category: 'informational', via: 'rules' });"],
  ['inbox: your changes ignored', N, "return cats.length === 1 && cats[0] !== l.category && l.key;", "return false;"],
  ['inbox: window jumps past unsorted mail', EA, "  return ds.length ? new Date(Math.min.apply(null, ds) - 1000) : now;", "  return now;"],
  ['inbox: drafts written without AI', EA, "      if (!noAi) createEmailDraft_(msgId, draftBody);", "      createEmailDraft_(msgId, draftBody);"],
  ['inbox: AI sorts teach nothing', EA, "    try { prRulesSave_(enSortLearn_(batchPayload, classifications)); } catch (lErr) {}", ""],
  ['phase still 3', GW, "var AI_PHASE_SHIPPED_ = 4;", "var AI_PHASE_SHIPPED_ = 3;"],
  ['sender rules not kept', P, "'phrase', 'email', 'sender'];", "'phrase', 'email'];"],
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
