// The AI gateway (AiGateway.js, #260 phase 1): one door to AI. Settings and defaults, routing
// (mode, Never AI only when a feature is ready, keys, failover, spend cap), Claude ⇄ Gemini
// translation both ways (text, images, documents, tools, tool results), failover after N failures,
// usage and cost, the owner-only routes, and the gate: no other file may call an AI provider.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const GW = read('AiGateway.js'), WEB = read('WebApp.js'), SET = read('Settings.js'), APP = read('docs/app.js'), CL = read('Claude.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;

let CFG = {}, PROPS = {}, CACHE = {}, CALLS = [], REPLY, STATE = {}, SLACK = [], OWNER = true, SAVED = [];
const S = {
  JSON, Math, Date, String, Number, Object, Array, isNaN, parseFloat, encodeURIComponent,
  CLAUDE_API_URL: 'https://api.anthropic.com/v1/messages', CLAUDE_MODEL: 'claude-sonnet-4-6',
  getConfigValues: () => CFG,
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => PROPS[k] || null }) },
  CacheService: { getScriptCache: () => ({ get: k => CACHE[k] || null, put: (k, v) => { CACHE[k] = v; }, remove: k => { delete CACHE[k]; } }) },
  fetchTracked_: (src, url, opt) => { CALLS.push({ src, url, opt, body: JSON.parse(opt.payload) }); const r = REPLY(src, url, JSON.parse(opt.payload)); if (r === 'throw') throw new Error('DNS failure'); return { getResponseCode: () => r[0], getContentText: () => J(r[1]) }; },
  veraStateGet_: () => STATE, veraStateSet_: (b, o) => { Object.assign(STATE, o); },
  Utilities: { formatDate: () => '2026-12-01' }, Session: { getScriptTimeZone: () => 'America/New_York' },
  sendSlackLog_: t => SLACK.push(t), getApiHealth_: () => ({ lastSuccess: 1 }),
  peopleOwnerOnly_: () => OWNER ? null : { ok: false, error: 'Only the owner can do this.' },
  webSetConfigValue_: e => { SAVED.push(e.parameter); CFG[e.parameter.key] = e.parameter.value; return { ok: true }; },
};
vm.createContext(S);
try { vm.runInContext(GW, S); } catch (e) { check('AiGateway.js loads', false, e.message); }
const reset = () => { CFG = {}; PROPS = { CLAUDE_API_KEY: 'SECRET-CL', GEMINI_API_KEY: 'SECRET-GM' }; CACHE = {}; CALLS = []; STATE = {}; SLACK = []; OWNER = true; SAVED = [];
  REPLY = (src) => src === 'anthropic' ? [200, { content: [{ type: 'text', text: 'hi from claude' }], stop_reason: 'end_turn', usage: { input_tokens: 1000, output_tokens: 100 } }]
                                       : [200, { candidates: [{ content: { parts: [{ text: 'hi from gemini' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 900, candidatesTokenCount: 80 } }]; };
const call = (task, req) => { const r = S.veraAiFetch_(task, { method: 'post', payload: J(req || { model: 'x', max_tokens: 100, messages: [{ role: 'user', content: 'hello' }] }) }); return { code: r.getResponseCode(), body: JSON.parse(r.getContentText()) }; };

console.log('\nsettings');
let s = S.aiSettingsFrom_({});
check('defaults keep today’s behaviour: on, Claude Sonnet first, Gemini backup', s.mode === 'on' && s.primary === 'claude' && s.backup === 'gemini' && s.models.claude.fast === 'claude-sonnet-4-6' && s.models.claude.smart === 'claude-sonnet-4-6', J(s));
check('default cap $0.25 to the backup, 3 failures in 10 min, retry after 15', s.cap === 0.25 && s.capAction === 'backup' && s.failN === 3 && s.failWindowMin === 10 && s.retryMin === 15);
s = S.aiSettingsFrom_({ ai_mode: 'OFF', ai_primary: 'gemini', ai_backup: 'gemini', ai_never_photos: 'yes', ai_daily_cap: '-2' });
check('primary and backup can’t be the same', s.primary === 'gemini' && s.backup === 'claude');
check('a bad cap keeps the default; mode is read case-blind', s.cap === 0.25 && s.mode === 'off');
check('Never AI is read per feature', s.never.photos === true && !s.never.chat);
check('an unknown mode falls back to on', S.aiSettingsFrom_({ ai_mode: 'maybe' }).mode === 'on');

console.log('\nrouting');
const env = (o) => Object.assign({ keys: { claude: true, gemini: true }, down: { claude: false, gemini: false }, capped: false }, o || {});
const R = (task, cfg, e) => S.aiRoute_(task, S.aiSettingsFrom_(cfg || {}), env(e));
check('on: primary then backup', J(R('chat').order) === J(['claude', 'gemini']));
check('backup only: just the backup', J(R('chat', { ai_mode: 'backup' }).order) === J(['gemini']));
check('off: nothing, and says why', R('chat', { ai_mode: 'off' }).order.length === 0 && /AI is off/.test(R('chat', { ai_mode: 'off' }).why));
check('a failing primary is skipped', J(R('chat', {}, { down: { claude: true, gemini: false } }).order) === J(['gemini']));
check('a missing key is skipped', J(R('chat', {}, { keys: { claude: false, gemini: true } }).order) === J(['gemini']));
check('no keys at all: nothing, names the keys', /CLAUDE_API_KEY/.test(R('chat', {}, { keys: { claude: false, gemini: false } }).why));
check('both down: nothing reachable', /reachable/.test(R('chat', {}, { down: { claude: true, gemini: true } }).why));
check('cap reached: the backup', J(R('chat', {}, { capped: true }).order) === J(['gemini']));
check('cap reached with no-AI chosen: nothing', R('chat', { ai_cap_action: 'noai' }, { capped: true }).order.length === 0);
check('phase 5 is complete: every part shipped', S.AI_PHASE_SHIPPED_ === 5 && J(S.AI_PARTS_SHIPPED_) === J(['5a', '5b', '5c']) && S.aiNextLabel_() === '');
check('Never AI on a feature with no version without AI is ignored (Suggestions)', J(R('explorer', { ai_never_ideas: 'yes' }).order) === J(['claude', 'gemini']));
check('phase 5a shipped: Never AI holds for flags and briefings', R('flags', { ai_never_flags: 'yes' }).order.length === 0 && R('day_plan', { ai_never_brief: 'yes' }).order.length === 0 && R('trip_brief', { ai_never_brief: 'yes' }).order.length === 0);
check('parts: 5a, 5b and 5c ready; Suggestions never; labels and next', S.aiFeatureReady_(S.aiFeature_('brief')) && S.aiFeatureReady_(S.aiFeature_('meals')) && S.aiFeatureReady_(S.aiFeature_('web')) && !S.aiFeatureReady_(S.aiFeature_('ideas')) && !S.aiFeatureReady_(S.aiFeature_('web'), 4, ['5a', '5b']) && S.aiPhaseLabel_(S.aiFeature_('web')) === '5c' && S.aiPhaseLabel_(S.aiFeature_('meals')) === '5b' && S.aiNextLabel_() === '' && S.aiNextLabel_(4, ['5a', '5b']) === '5c' && S.aiNextLabel_(4, ['5a']) === '5b');
check('calls that used to go out as general now name their feature', ['trip_brief', 'weekend_memo', 'outfits', 'trip_options', 'place_facts', 'gift_ideas', 'parking_rate'].every(t => S.AI_TASKS_[t] && S.AI_TASKS_[t].f !== 'ideas'));
check('emails and inbox shipped: Never AI holds', R('email_parse', { ai_never_emails: 'yes' }).order.length === 0 && R('inbox_sort', { ai_never_inbox: 'yes' }).order.length === 0);
check('chat shipped: Never AI holds', R('chat', { ai_never_chat: 'yes' }).order.length === 0);
check('photos shipped: Never AI holds', R('receipt_read', { ai_never_photos: 'yes' }).order.length === 0 && /never use AI/.test(R('receipt_read', { ai_never_photos: 'yes' }).why));
check('an unknown task routes like general', J(R('nope').order) === J(['claude', 'gemini']));
check('every task names a real feature and tier', Object.keys(S.AI_TASKS_).every(k => S.aiFeature_(S.AI_TASKS_[k].f) && /^(fast|smart)$/.test(S.AI_TASKS_[k].tier)));

console.log('\nthe call');
reset();
let r = call('chat');
check('Claude answers in Claude shape', r.code === 200 && r.body.content[0].text === 'hi from claude' && CALLS.length === 1 && CALLS[0].src === 'anthropic');
check('the model is the gateway’s, not the caller’s', CALLS[0].body.model === 'claude-sonnet-4-6' && CALLS[0].opt.headers['x-api-key'] === 'SECRET-CL');
check('usage and cost are kept per day and provider', /"claude":\{"c":1,"i":1000,"o":100,"usd":0.0045\}/.test(STATE.AI_USAGE), STATE.AI_USAGE);
reset(); CFG = { ai_model_claude_fast: 'claude-haiku-4-5' };
call('receipt_read');
check('a fast task uses the fast model', CALLS[0].body.model === 'claude-haiku-4-5');
reset(); REPLY = (src) => src === 'anthropic' ? [529, { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }] : [200, { candidates: [{ content: { parts: [{ text: 'from gemini' }] } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } }];
r = call('chat');
check('Claude overloaded: Gemini answers, in Claude shape', r.code === 200 && r.body.content[0].text === 'from gemini' && CALLS.map(c => c.src).join() === 'anthropic,gemini', J(r));
check('…with the Gemini key and URL', /generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-flash-latest:generateContent/.test(CALLS[1].url) && CALLS[1].opt.headers['x-goog-api-key'] === 'SECRET-GM');
call('chat'); call('chat');
check('three failures in the window: Claude is skipped, Slack is told', !!CACHE.ai_down_claude && SLACK.length === 1 && /Claude failed 3 times/.test(SLACK[0]), J(SLACK));
CALLS = []; call('chat');
check('…the next call goes straight to Gemini', CALLS.length === 1 && CALLS[0].src === 'gemini');
reset(); REPLY = (src) => src === 'anthropic' ? 'throw' : [200, { candidates: [{ content: { parts: [{ text: 'g' }] } }] }];
check('a network error counts as a failure and falls over', call('chat').body.content[0].text === 'g');
reset(); REPLY = () => [400, { type: 'error', error: { type: 'invalid_request_error', message: 'bad' } }];
r = call('chat');
check('a bad request isn’t the provider’s fault: returned as is, no failover', r.code === 400 && CALLS.length === 1 && !CACHE.ai_fails_claude);
reset(); CFG = { ai_mode: 'off' };
r = call('chat');
check('AI off: 503 vera_ai_off, nothing sent, counted', r.code === 503 && r.body.error.type === 'vera_ai_off' && CALLS.length === 0 && /"noai":1/.test(STATE.AI_USAGE));
reset(); PROPS = {};
check('no keys: 503, nothing sent', call('chat').code === 503 && CALLS.length === 0);
reset(); STATE.AI_USAGE = J({ '2026-12-01': { claude: { c: 9, i: 0, o: 0, usd: 0.3 } } });
call('chat');
check('spend cap reached: goes to the backup', CALLS.length === 1 && CALLS[0].src === 'gemini');
check('bad JSON in: 400, nothing sent', (() => { CALLS = []; const x = S.veraAiFetch_('chat', { payload: '{nope' }); return x.getResponseCode() === 400 && CALLS.length === 0; })());

console.log('\nClaude → Gemini');
const g = S.aiToGemini_({ max_tokens: 300, temperature: 0.2, system: [{ type: 'text', text: 'Be brief.' }],
  tools: [{ name: 'web_search', description: 'Search', input_schema: { type: 'object', additionalProperties: false, properties: { query: { type: 'string' } }, required: ['query'] } }],
  messages: [
    { role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAA' } }, { type: 'text', text: 'What is this?' }] },
    { role: 'assistant', content: [{ type: 'tool_use', id: 'tu_1', name: 'web_search', input: { query: 'cats' } }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu_1', content: '[{"title":"Cats"}]' }] },
    { role: 'user', content: [{ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'PDF' } }] }] }, 'gemini-2.5-flash');
check('system becomes systemInstruction', g.systemInstruction.parts[0].text === 'Be brief.');
check('an image becomes inlineData', J(g.contents[0].parts[0]) === J({ inlineData: { mimeType: 'image/png', data: 'AAA' } }) && g.contents[0].parts[1].text === 'What is this?');
check('assistant becomes model with a functionCall', g.contents[1].role === 'model' && g.contents[1].parts[0].functionCall.name === 'web_search' && g.contents[1].parts[0].functionCall.args.query === 'cats');
check('a tool result becomes a functionResponse with the tool’s name', g.contents[2].parts[0].functionResponse.name === 'web_search' && g.contents[2].parts[0].functionResponse.response.content === '[{"title":"Cats"}]');
check('two user turns in a row are merged; a PDF becomes inlineData', g.contents.length === 3 && g.contents[2].parts[1].inlineData.mimeType === 'application/pdf');
check('tools become functionDeclarations without additionalProperties', g.tools[0].functionDeclarations[0].name === 'web_search' && !('additionalProperties' in g.tools[0].functionDeclarations[0].parameters));
check('max tokens and temperature carry over; Flash thinking is off', g.generationConfig.maxOutputTokens === 300 && g.generationConfig.temperature === 0.2 && g.generationConfig.thinkingConfig.thinkingBudget === 0);
check('Pro keeps a small thinking budget and extra room', (() => { const p = S.aiToGemini_({ max_tokens: 100, messages: [{ role: 'user', content: 'x' }] }, 'gemini-2.5-pro'); return p.generationConfig.thinkingConfig.thinkingBudget === 128 && p.generationConfig.maxOutputTokens === 1124; })());

console.log('\nGemini → Claude');
let c = S.aiFromGemini_({ candidates: [{ content: { parts: [{ text: 'thinking', thought: true }, { text: 'Hello' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 2, thoughtsTokenCount: 1 } }, 'gemini-2.5-flash');
check('text comes back as a text block; thoughts are dropped', c.content.length === 1 && c.content[0].text === 'Hello' && c.stop_reason === 'end_turn');
check('usage in Claude names (thinking counted as output)', c.usage.input_tokens === 5 && c.usage.output_tokens === 3);
c = S.aiFromGemini_({ candidates: [{ content: { parts: [{ functionCall: { name: 'web_search', args: { query: 'q' } } }] } }] }, 'm');
check('a functionCall comes back as tool_use with stop_reason tool_use', c.stop_reason === 'tool_use' && c.content[0].type === 'tool_use' && c.content[0].name === 'web_search' && c.content[0].input.query === 'q');
check('…and its id leads back to the name', S.aiToGemini_({ messages: [{ role: 'user', content: [{ type: 'tool_result', tool_use_id: c.content[0].id, content: 'r' }] }] }, 'm').contents[0].parts[0].functionResponse.name === 'web_search');
check('MAX_TOKENS → max_tokens; blocked → refusal with empty text', S.aiFromGemini_({ candidates: [{ content: { parts: [{ text: 'a' }] }, finishReason: 'MAX_TOKENS' }] }).stop_reason === 'max_tokens' && S.aiFromGemini_({ promptFeedback: { blockReason: 'SAFETY' } }).stop_reason === 'refusal' && S.aiFromGemini_({ promptFeedback: {} }).content[0].text === '');

console.log('\nfailover rule, cost, totals');
const st = S.aiSettingsFrom_({});
check('3 failures inside 10 minutes trips', S.aiShouldTrip_([0, 60e3, 120e3], 130e3, st) === true);
check('…old failures outside the window don’t', S.aiShouldTrip_([0, 60e3, 900e3], 901e3, st) === false);
check('cost from the model’s price', Math.abs(S.aiCost_('gemini', 'gemini-2.5-flash', { input_tokens: 1e6, output_tokens: 1e6 }) - 2.8) < 1e-9);
check('an unknown model doesn’t fail and is counted at the safe high price', Math.abs(S.aiCost_('claude', 'mystery', { input_tokens: 1e6, output_tokens: 1e6 }) - 24) < 1e-9);
const T = S.aiUsageTotals_({ '2026-12-01': { claude: { c: 2, i: 10, o: 5, usd: 0.1 }, noai: 3 }, '2026-11-30': { gemini: { c: 1, i: 1, o: 1, usd: 0.01 }, noai: 1 } }, '2026-12-01');
check('totals: today and this month per provider, and calls kept from going out', T.today.claude.c === 2 && T.month.claude.usd === 0.1 && T.month.gemini.c === 0 && T.noaiMonth === 3, J(T));
check('which HTTP codes mean the provider is in trouble', [0, 401, 403, 408, 429, 500, 529].every(S.aiIsProviderFailure_) && ![400, 404, 413].some(S.aiIsProviderFailure_));

console.log('\nroutes (owner only)');
reset();
let w = S.webAiSettings_();
check('settings: modes, models, features with readiness, keys present (never values)', w.ok && w.features.length === 12 && w.features.find(f => f.id === 'photos').ready === true && w.features.find(f => f.id === 'chat').ready === true && w.features.find(f => f.id === 'emails').ready === true && w.features.find(f => f.id === 'brief').ready === true && w.features.find(f => f.id === 'packing').ready === true && w.features.find(f => f.id === 'web').ready === true && w.features.find(f => f.id === 'web').pl === '5c' && w.features.find(f => f.id === 'ideas').ready === false && w.next === '' && w.keys.claude === true && !/SECRET/.test(J(w)), J(w).slice(0, 200));
check('nightly flags are partial in phase 1', w.features.find(f => f.id === 'flags').partial === true);
OWNER = false;
check('not the owner: refused (read and write and test)', S.webAiSettings_().ok === false && S.webAiSettingsSet_({ changes: { ai_mode: 'off' } }).ok === false && S.webAiTest_({ provider: 'claude' }).ok === false && SAVED.length === 0);
OWNER = true;
check('a good change is saved to Config', S.webAiSettingsSet_({ changes: { ai_mode: 'backup', ai_daily_cap: '0.5' } }).ok !== false && J(SAVED) === J([{ key: 'ai_mode', value: 'backup' }, { key: 'ai_daily_cap', value: '0.5' }]));
SAVED = [];
check('a bad value is refused and nothing is saved', S.webAiSettingsSet_({ changes: { ai_mode: 'backup', ai_primary: 'openai' } }).ok === false && SAVED.length === 0);
check('only AI settings can be written', S.webAiSettingsSet_({ changes: { home_address: 'x' } }).ok === false && S.webAiSettingsSet_({ changes: { calendar_days_ahead: '5' } }).ok === false && SAVED.length === 0);
check('Never AI can’t be set on a feature that needs AI', /^Suggestions needs AI: there’s no version of it without AI\.$/.test(S.webAiSettingsSet_({ changes: { ai_never_ideas: 'yes' } }).error || ''));
check('Never AI can be set for Photos now (phase 2)', S.aiCheckSetting_('ai_never_photos', 'yes') === '');
check('a model name must look like one', S.aiCheckSetting_('ai_model_claude_fast', 'rm -rf /') !== '' && S.aiCheckSetting_('ai_model_gemini_smart', 'gemini-3-flash') === '');
reset();
let t = S.webAiTest_({ provider: 'gemini' });
check('Test calls just that provider and reports the time', t.ok && t.provider === 'gemini' && CALLS.length === 1 && CALLS[0].src === 'gemini' && typeof t.ms === 'number');
PROPS = { CLAUDE_API_KEY: 'SECRET-CL' };
check('Test without a key says which property', /GEMINI_API_KEY/.test(S.webAiTest_({ provider: 'gemini' }).error));

console.log('\nwiring');
check('routes registered', /case 'ai_settings':\s+return jsonOut_\(webAiSettings_\(\)\)/.test(WEB) && /case 'ai_settings_set':\s+return jsonOut_\(webAiSettingsSet_\(body\)\)/.test(WEB) && /case 'ai_test':\s+return jsonOut_\(webAiTest_\(body\)\)/.test(WEB));
check('usage lives in its own VERA State bundle', /AI:\s+\['AI_USAGE'\]/.test(SET));
check('getApiKey lets a Gemini-only setup through', /aiKey_\('gemini'\)\) return '';/.test(CL));
check('System › Settings has the AI page', /\{id:'ai',label:'🧠 AI'\}/.test(APP) && /'config','ai','flags'/.test(APP) && /cur==='ai'&&h\(SysAiPanel/.test(APP));

console.log('\nthe gate: no other file calls AI directly');
const files = fs.readdirSync(ROOT).filter(f => f.endsWith('.js') && f !== 'AiGateway.js');
const direct = [], models = [];
files.forEach(f => { const src = read(f);
  if (/fetchTracked_\(\s*'(anthropic|gemini)'/.test(src) || /UrlFetchApp\.fetch(All)?\([^)]*(api\.anthropic\.com|generativelanguage\.googleapis)/.test(src) || /'https:\/\/(api\.anthropic\.com|generativelanguage\.googleapis\.com)/.test(src) && f !== 'Claude.js') direct.push(f);
  if (f !== 'Claude.js' && /['"](claude-(opus|sonnet|haiku)|gemini-\d)[a-z0-9.\-]*['"]/.test(src)) models.push(f); });
check('every AI request goes through veraAiFetch_', direct.length === 0, direct.join(', '));
check('no model names outside the gateway (Claude.js keeps CLAUDE_MODEL as a placeholder)', models.length === 0, models.join(', '));
const sites = files.map(f => (read(f).match(/veraAiFetch_\('([a-z_]+)'/g) || []).map(x => x.slice(14, -1))).flat();
check('about 30 call sites, each with a known task', sites.length >= 28 && sites.every(t => S.AI_TASKS_[t]), sites.filter(t => !S.AI_TASKS_[t]).join(', ') + ' / ' + sites.length);

// ---- Gemini models offered to the key (new keys can't use gemini-2.5-*), unknown prices, thinking ----
const GL = [{ name: 'models/gemini-3.8-flash', displayName: 'Gemini 3.8 Flash', supportedGenerationMethods: ['generateContent', 'countTokens'] },
  { name: 'models/gemini-3.1-pro', displayName: 'Gemini 3.1 Pro', supportedGenerationMethods: ['generateContent'] },
  { name: 'models/gemini-embedding-001', supportedGenerationMethods: ['embedContent'] },
  { name: 'models/gemini-3.8-flash-image', supportedGenerationMethods: ['generateContent'] },
  { name: 'models/gemini-2.5-flash-preview-tts', supportedGenerationMethods: ['generateContent'] }];
const tm = S.aiGeminiTextModels_(GL);
check('Gemini list: text models only (no embedding, image or audio), newest first', J(tm.map(m => m.id)) === J(['gemini-3.8-flash', 'gemini-3.1-pro']) && tm[0].n === 'Gemini 3.8 Flash');
const ch = S.aiGeminiChoices_(tm);
check('Gemini choices: the key’s models first; built-ins it lacks are marked not offered', ch[0].id === 'gemini-3.8-flash' && ch.filter(m => m.unavailable).map(m => m.id).indexOf('gemini-2.5-flash') !== -1 && !ch[0].unavailable);
check('a model with no known price is counted high so the cap errs safe', ch[0].est === true && ch[0].in === 4 && ch[0].out === 20 && S.aiCost_('gemini', 'gemini-3.8-flash', { input_tokens: 1e6, output_tokens: 1e6 }) === 24);
check('Google can’t be asked → the built-in list', J(S.aiGeminiChoices_(null).map(m => m.id)) === J(S.AI_MODELS_.gemini.map(m => m.id)));
const g3 = S.aiToGemini_({ max_tokens: 300, messages: [{ role: 'user', content: 'x' }] }, 'gemini-3.8-flash');
check('newer Gemini models get the lowest thinking level and room for it', g3.generationConfig.thinkingConfig.thinkingLevel === 'low' && g3.generationConfig.thinkingConfig.thinkingBudget === undefined && g3.generationConfig.maxOutputTokens === 1324);
reset(); let gCalls = [];
S.fetchTracked_ = (src, url, opt) => { const b = JSON.parse(opt.payload); gCalls.push(b); return gCalls.length === 1 ? { getResponseCode: () => 400, getContentText: () => J({ error: { status: 'INVALID_ARGUMENT', message: 'Thinking level is not supported for this model.' } }) } : { getResponseCode: () => 200, getContentText: () => J({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }) }; };
let gr = S.aiCallGemini_({ max_tokens: 100, messages: [{ role: 'user', content: 'x' }] }, 'gemini-3.8-flash', 'k');
check('a model that refuses the thinking setting is asked once more without it', gr.code === 200 && gCalls.length === 2 && gCalls[0].generationConfig.thinkingConfig && !gCalls[1].generationConfig.thinkingConfig && gCalls[1].generationConfig.maxOutputTokens === gCalls[0].generationConfig.maxOutputTokens + 2048);
gCalls = []; S.fetchTracked_ = (src, url, opt) => { gCalls.push(1); return { getResponseCode: () => 404, getContentText: () => J({ error: { status: 'NOT_FOUND', message: 'This model models/gemini-2.5-flash is no longer available to new users.' } }) }; };
gr = S.aiCallGemini_({ max_tokens: 100, messages: [{ role: 'user', content: 'x' }] }, 'gemini-2.5-flash', 'k');
check('any other error isn’t retried, and Google’s message comes through for Test', gr.code === 404 && gCalls.length === 1 && /no longer available to new users/.test(gr.body.error.message));
check('Gemini defaults to Google’s current Flash alias (2.5 is closed to new keys)', S.aiSettingsFrom_({}).models.gemini.fast === 'gemini-flash-latest' && S.aiSettingsFrom_({}).models.gemini.smart === 'gemini-flash-latest');
check('the alias has no fixed price: counted at the safe high price, marked est', (() => { const m = S.aiModelInfo_('gemini', 'gemini-flash-latest'); return m.est === true && m.in === 4 && m.out === 20 && m.n === 'Gemini Flash (latest)'; })());
check('the AI page gets the key’s Gemini list', /models: \{ claude: AI_MODELS_\.claude, gemini: aiGeminiChoices_\(offered\) \}/.test(GW));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
