// Negative controls for test_aigateway.js: break ONE rule of the AI gateway (#260) and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_aigateway');
const G = 'AiGateway.js', W = 'WebApp.js', C = 'Claude.js', CH = 'Chat.js';
const FILES = [G, W, 'Settings.js', 'docs/app.js', C, CH];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.split(from).join(to); };
const T = 'test_aigateway.js';
const CONTROLS = [
  ['AI off still sends', G, "if (settings.mode === 'off') return { order: [], why: 'AI is off in VERA.' };", ''],
  ['backup mode still tries the primary', G, "var order = settings.mode === 'backup' ? [settings.backup] : [settings.primary, settings.backup];", 'var order = [settings.primary, settings.backup];'],
  ['Never AI honoured before the feature is ready', G, "if (settings.never[t.f] && aiFeatureReady_(f))", 'if (settings.never[t.f])'],
  ['spend cap ignored', G, "    order = [settings.backup];\n  }", "  }"],
  ['a down provider is still tried', G, "return env.keys[p] && !env.down[p];", 'return env.keys[p];'],
  ['no failover after an overload', G, "if (!aiIsProviderFailure_(res.code)) return last;", 'return last;'],
  ['a bad request trips failover', G, "function aiIsProviderFailure_(code) { return code === 0 ||", "function aiIsProviderFailure_(code) { return code === 400 || code === 0 ||"],
  ['the caller’s model is used', G, "var body = JSON.parse(JSON.stringify(req)); body.model = model;", 'var body = JSON.parse(JSON.stringify(req));'],
  ['failures never trip the switch', G, "return times.filter(function(t) { return t >= since; }).length >= settings.failN;", 'return false;'],
  ['Slack not told', G, "if (settings.notify) {", 'if (false) {'],
  ['no usage kept', G, "try { aiAddUsage_(p, model, res.body.usage || {}); } catch (e) {}", ''],
  ['tool results lose their tool name', G, "functionResponse: { name: names[b.tool_use_id] ||", "functionResponse: { name: 'tool' ||"],
  ['Gemini schema keeps additionalProperties', G, "if (k === 'additionalProperties' || k === '$schema' || k === 'strict') return;", ''],
  ['Flash thinks and eats the output budget', G, "thinkingConfig: v2 ? { thinkingBudget: pro ? 128 : 0 } : { thinkingLevel: 'low' } } };", "thinkingConfig: v2 ? { thinkingBudget: pro ? 128 : -1 } : { thinkingLevel: 'low' } } };"],
  ['function calls aren’t tool_use', G, "var stop = tools ? 'tool_use' :", "var stop = false ? 'tool_use' :"],
  ['settings open to anyone', G, "function webAiSettingsSet_(b) {\n  var no = peopleOwnerOnly_(); if (no) return no;", "function webAiSettingsSet_(b) {"],
  ['any Config key writable', G, "if (AI_SETTING_KEYS_.indexOf(key) === -1) return 'Not an AI setting.';", ''],
  ['a half-bad change half saves', G, "  for (var i = 0; i < keys.length; i++) { var why = aiCheckSetting_(keys[i], ch[keys[i]]); if (why) return { ok: false, error: why, key: keys[i] }; }\n", "  keys.forEach(function(k) { if (aiCheckSetting_(k, ch[k])) return; });\n"],
  ['Gemini-only setup blocked by getApiKey', C, "if ((!key || key.trim() === '') && typeof aiKey_ === 'function' && aiKey_('gemini')) return '';", ''],
  ['a call site bypasses the gateway', CH, "veraAiFetch_('chat', ", "fetchTracked_('anthropic', CLAUDE_API_URL, "],
  ['a model name creeps back into a feature', CH, "      model:      CLAUDE_MODEL,\n      max_tokens: 2048,", "      model:      'claude-sonnet-4-6',\n      max_tokens: 2048,"],
  ['no AI page', 'docs/app.js', "cur==='ai'&&h(SysAiPanel,", "false&&h(SysAiPanel,"],
  ['a refused thinking setting isn’t retried', G, "    if (code === 400 && /think/i.test(", "    if (false && /think/i.test("],
  ['unknown models counted as free', G, "  return { id: id, n: aiModelName_(id), in: AI_UNKNOWN_PRICE_.in, out: AI_UNKNOWN_PRICE_.out, est: true };", "  return { id: id, n: aiModelName_(id), in: 0, out: 0, est: true };"],
  ['image and audio models offered as text models', G, "      !/embed|image|tts|audio|live|vision|aqa|robotics|computer|native/i.test(id);", "      true;"],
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
