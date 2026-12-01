// Negative controls for test_chatnoai.js: break ONE rule of Chat without AI (#260 phase 3, ChatNoAi.js) and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_chatnoai');
const N = 'ChatNoAi.js', C = 'Chat.js', P = 'PhotoRead.js', GW = 'AiGateway.js', SL = 'Slack.js';
const FILES = [N, C, P, GW, SL, 'docs/app.js', 'docs/dashboard-lite.html'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.split(from).join(to); };
const T = 'test_chatnoai.js';
const CONTROLS = [
  ['a delete runs without asking', N, "    if (cnaRisky_(a.action)) return ask(", "    if (false) return ask("],
  ['resolve isn’t risky', N, "var CNA_RISKY_ = /^(delete_\\w+|resolve_flag|", "var CNA_RISKY_ = /^(delete_\\w+|"],
  ['a confirmation never expires', N, "return p && Date.now() - (p.at || 0) <= CNA_PEND_SECS_ * 1000 ? p : null;", "return p;"],
  ['"no" still runs it', N, "      if (/^(y|yes|yep|yeah|ok|okay|confirm|do it|sure)$/.test(low)) {", "      if (true) {"],
  ['a name guessed on several matches', N, "    if (found.length === 1) return make(found[0]);", "    if (found.length >= 1) return make(found[0]);"],
  ['a store you don’t have is guessed', N, "    if (stores.length) return pickOr(stores, 'a store', store,", "    return pickOr(stores.length ? stores : [{ name: store }], 'a store', store,"],
  ['weekday lands on today', N, "diff = (CNA_WEEKDAYS_.indexOf(want) - now + 7) % 7 || 7;", "diff = (CNA_WEEKDAYS_.indexOf(want) - now + 7) % 7;"],
  ['a pipe in a value splits the action', N, "return cnaStr_(a, 300).replace(/\\|/g, '/'); }).join('|') || ' ');", "return cnaStr_(a, 300); }).join('|') || ' ');"],
  ['income counted as a bill', N, "(data.bills || []).filter(function(b) { return !b.isIncome; })", "(data.bills || [])"],
  ['done shopping items ticked again', N, "(s.items || []).filter(function(i) { return !i.done; }).forEach(function(i) { found.push(", "(s.items || []).forEach(function(i) { found.push("],
  ['a pattern kept without reproducing', N, "  if (cnaApplyPattern_(pattern, template, msg) !== 'ACTION:' + type + '|' + args.map(function(a) { return cnaStr_(a); }).join('|')) return [];", ''],
  ['a value not in the message learned', N, "    if (a.length < 2 || at === -1) return [];", "    if (at === -1) { tpl.push(a); continue; }"],
  ['slots applied by position', N, "  order.forEach(function(n, i) { val[n] = mm[i + 1]; });", "  order.forEach(function(n, i) { val[i + 1] = mm[i + 1]; });"],
  ['two actions learned', N, "  if (acts.length !== 1) return [];", "  if (!acts.length) return [];"],
  ['a turned-down phrasing never counts', N, "      if (pend.learned) learnUps.push({ kind: 'phrase', key: pend.learned, ev: 'wrong' });", ''],
  ['a rule under review still applied', N, "if (!e || e.status === 'review' || !e.rule || !e.rule.action) continue;", "if (!e || !e.rule || !e.rule.action) continue;"],
  ['a 503 still thrown', C, "    if (typeof cnaIsAiDown_ !== 'function' || !cnaIsAiDown_(aiErr)) throw aiErr;", "    throw aiErr;"],
  ['a bad request answered without AI', N, "return /Claude API returned HTTP (0|401|403|408|429|5\\d\\d)\\b/.test(s) || /vera_ai_off/.test(s);", "return true;"],
  ['no-AI replies not saved to history', C, "    saveChatHistory_(sessionId, historyText, noAi.reply);\n", ""],
  ['a pending yes goes to AI', C, "  if (typeof cnaPendGet_ === 'function' && cnaPendGet_(sessionId)) {", "  if (false) {"],
  ['AI chats never teach', C, "typeof cnaNoteAiTurn_ === 'function') cnaNoteAiTurn_(trimmedMsg, rawReply);", "false) cnaNoteAiTurn_(trimmedMsg, rawReply);"],
  ['note shortcut loses ok', C, "    return { ok: true, reply: 'Saved to your Notes", "    return { reply: 'Saved to your Notes"],
  ['phase still 2', GW, "var AI_PHASE_SHIPPED_ = 3;", "var AI_PHASE_SHIPPED_ = 2;"],
  ['Slack drops the suggestions', SL, "return String(result.reply || '') + '\\n\\n_Without AI' + (sug.length ? ' · try: ' + sug.join(' · ') : '') + '_';", "return String(result.reply || '');"],
  ['no chips in the full dashboard', 'docs/app.js', "m.noAi&&chatNoAiFoot_(React.createElement,m,", "false&&chatNoAiFoot_(React.createElement,m,"],
  ['lite ignores noAi', 'docs/dashboard-lite.html', "      if (data.noAi) { veraMsg.noAi = true; veraMsg.suggestions = data.suggestions || []; }", ""],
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
