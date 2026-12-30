// ============================================================
// VERA — AiGateway.js  (issue #260, phase 1)
// ============================================================
//
// THE ONE DOOR TO AI. Every AI request in VERA goes through veraAiFetch_(task, options).
// Call sites build the same Claude Messages request they always did and get back the same
// kind of response object (getResponseCode / getContentText, Claude-shaped JSON), so moving a
// call site here is a one-line change. What the gateway adds:
//
//   mode        on (primary → backup) · backup (backup only) · off (nothing is sent)
//   models      a Fast and a Smart model per provider; each task has a tier
//   backup      Gemini, translated to and from the Claude shape here and nowhere else
//   failover    after N failures in W minutes a provider is skipped for R minutes
//   spend cap   a daily dollar cap; reaching it switches to the backup (or no-AI)
//   per feature "Never AI" for a feature whose no-AI version exists (readiness, below)
//   usage       calls, tokens and estimated cost per provider per day (VERA State › AI)
//
// When nothing can be sent (AI off, no key, both providers down) the gateway answers 503 with
// {"type":"error","error":{"type":"vera_ai_off","message":...}}: every caller already treats a
// non-200 as "AI failed", so features pause exactly as they do when Claude is unreachable today.
//
// Settings live in Config (ai_*), keys in Script Properties (CLAUDE_API_KEY, GEMINI_API_KEY).
// VERA never moves or stores keys itself; the AI page only shows whether each is present.
// A test (test_aigateway.js) fails the build if any other file calls an AI provider directly.

var AI_PROVIDERS_ = ['claude', 'gemini'];
var AI_GEMINI_URL_ = 'https://generativelanguage.googleapis.com/v1beta/models/';
var AI_KEY_PROPS_ = { claude: 'CLAUDE_API_KEY', gemini: 'GEMINI_API_KEY' };

// Models offered on the AI page, with list prices in dollars per million tokens (input, output).
// Claude: models that accept VERA's current request shape (no thinking blocks by default).
var AI_MODELS_ = {
  claude: [
    { id: 'claude-sonnet-4-6', n: 'Claude Sonnet 4.6', in: 3,    out: 15 },
    { id: 'claude-haiku-4-5',  n: 'Claude Haiku 4.5',  in: 1,    out: 5 },
    { id: 'claude-opus-4-6',   n: 'Claude Opus 4.6',   in: 5,    out: 25 }
  ],
  gemini: [
    // Google's "latest" aliases: always its current Flash / Flash-Lite, and what new keys can use (the
    // 2.5 models answer 404 to keys made after they were retired). Their price moves with the model, so
    // it isn't known here: counted at the safe high price (AI_UNKNOWN_PRICE_) toward the daily cap.
    { id: 'gemini-flash-latest',      n: 'Gemini Flash (latest)',      in: 4, out: 20, est: true },
    { id: 'gemini-flash-lite-latest', n: 'Gemini Flash-Lite (latest)', in: 4, out: 20, est: true },
    { id: 'gemini-2.5-flash',      n: 'Gemini 2.5 Flash',      in: 0.3,  out: 2.5 },
    { id: 'gemini-2.5-flash-lite', n: 'Gemini 2.5 Flash-Lite', in: 0.1,  out: 0.4 },
    { id: 'gemini-2.5-pro',        n: 'Gemini 2.5 Pro',        in: 1.25, out: 10 }
  ]
};

// The AI page's feature rows. phase = the #260 phase that ships its no-AI version (99: needs AI).
// partial = it already works partly without AI (nightly flags: the rule checks exist today).
var AI_FEATURES_ = [
  { id: 'chat',      n: 'Chat',                  phase: 3,  d: 'Questions, actions, photos in chat' },
  { id: 'flags',     n: 'Nightly flags',         phase: 5, part: '5a',  partial: true, d: 'What needs your attention' },
  { id: 'photos',    n: 'Photos',                phase: 2,  d: 'Receipts, prescriptions, gift cards, coupons, schedules, flyers' },
  { id: 'emails',    n: 'Booking emails',        phase: 4,  d: 'Flights, hotels, cars into the itinerary' },
  { id: 'inbox',     n: 'Inbox sorting',         phase: 4,  d: 'Email admin labels' },
  { id: 'brief',     n: 'Briefings and reviews', phase: 5, part: '5a',  d: 'Day plan, trip briefings, monthly review, wellness' },
  { id: 'packing',   n: 'Packing',               phase: 5, part: '5b',  d: 'Trip packing list and outfits by day' },
  { id: 'meals',     n: 'Meals',                 phase: 5, part: '5b',  d: 'Weekly dinner plan and recipes' },
  { id: 'tripideas', n: 'Trip ideas',            phase: 5, part: '5b',  d: 'Ideas and options for trips' },
  { id: 'gifts',     n: 'Gifts',                 phase: 5, part: '5b',  d: 'Gift ideas for people and occasions' },
  { id: 'ideas',     n: 'Suggestions',           phase: 99, d: 'Career and other suggestions' },
  { id: 'web',       n: 'Web checks',            phase: 5, part: '5c',  d: 'Card perks, lounges, parking rates, HOA site' }
];
var AI_PHASE_SHIPPED_ = 5;
var AI_PARTS_SHIPPED_ = ['5a', '5b', '5c'];   // phase 5 ships in parts: 5a flags + briefings, 5b packing, meals, trip ideas, gifts, 5c web checks   // the newest #260 phase that is live (2: photos, PhotoRead.js · 3: chat, ChatNoAi.js · 4: emails, EmailNoAi.js)

// Every task name a call site may use: its tier (fast | smart) and the feature row it belongs to.
var AI_TASKS_ = {
  chat:            { tier: 'smart', f: 'chat' },
  web_answer:      { tier: 'smart', f: 'web' },
  flags:           { tier: 'smart', f: 'flags' },
  day_plan:        { tier: 'smart', f: 'brief' },
  perk_check:      { tier: 'fast',  f: 'web' },
  inbox_sort:      { tier: 'fast',  f: 'inbox' },
  email_parse:     { tier: 'fast',  f: 'emails' },
  eye_read:        { tier: 'fast',  f: 'photos' },
  gift_card_read:  { tier: 'fast',  f: 'photos' },
  grocery_read:    { tier: 'fast',  f: 'photos' },
  receipt_read:    { tier: 'fast',  f: 'photos' },
  parking_read:    { tier: 'fast',  f: 'photos' },
  trip_receipt:    { tier: 'fast',  f: 'photos' },
  phone_bill_read: { tier: 'fast',  f: 'photos' },   // PhonePlan.js (Dec 30): the Verizon bill's lines, account-wide items and total   // TripMoney.js (#289): a receipt's place, total, currency and date
  coupon_read:     { tier: 'fast',  f: 'photos' },
  schedule_read:   { tier: 'fast',  f: 'photos' },
  flyer_read:      { tier: 'fast',  f: 'photos' },
  hoa_scan:        { tier: 'fast',  f: 'web' },
  lounge_check:    { tier: 'fast',  f: 'web' },
  meal_plan:       { tier: 'smart', f: 'meals' },
  recipes:         { tier: 'smart', f: 'meals' },
  memory_map:      { tier: 'smart', f: 'brief' },
  monthly_review:  { tier: 'smart', f: 'brief' },
  wellness:        { tier: 'fast',  f: 'brief' },
  explorer:        { tier: 'smart', f: 'ideas' },
  due_dates:       { tier: 'fast',  f: 'brief' },
  project_tasks:   { tier: 'smart', f: 'ideas' },
  packing:         { tier: 'smart', f: 'packing' },
  recommendations: { tier: 'smart', f: 'tripideas' },
  general:         { tier: 'smart', f: 'ideas' },
  // Calls that used to go out as 'general' (#260 phase 5a), so Never AI for their feature covers them.
  trip_brief:      { tier: 'smart', f: 'brief' },      // pre-trip, night-before, recap, travel-day text, trip health
  weekend_memo:    { tier: 'smart', f: 'brief' },
  outfits:         { tier: 'smart', f: 'packing' },
  trip_options:    { tier: 'smart', f: 'tripideas' },
  place_facts:     { tier: 'fast',  f: 'tripideas' },
  gift_ideas:      { tier: 'smart', f: 'gifts' },
  parking_rate:    { tier: 'fast',  f: 'web' }
};

// ---- settings ------------------------------------------------------------------------

/** Pure: the AI settings from Config values (defaults keep today's behaviour: Claude Sonnet). */
function aiSettingsFrom_(cfg) {
  cfg = cfg || {};
  var s = function(k, d) { var v = String(cfg[k] == null ? '' : cfg[k]).trim(); return v || d; };
  var n = function(k, d) { var v = parseFloat(cfg[k]); return isNaN(v) || v < 0 ? d : v; };
  var mode = s('ai_mode', 'on').toLowerCase();
  if (['on', 'backup', 'off'].indexOf(mode) === -1) mode = 'on';
  var primary = s('ai_primary', 'claude').toLowerCase(); if (AI_PROVIDERS_.indexOf(primary) === -1) primary = 'claude';
  var backup = s('ai_backup', primary === 'claude' ? 'gemini' : 'claude').toLowerCase();
  if (AI_PROVIDERS_.indexOf(backup) === -1 || backup === primary) backup = primary === 'claude' ? 'gemini' : 'claude';
  var never = {};
  AI_FEATURES_.forEach(function(f) { if (s('ai_never_' + f.id, '').toLowerCase() === 'yes') never[f.id] = true; });
  return {
    mode: mode, primary: primary, backup: backup,
    models: {
      claude: { fast: s('ai_model_claude_fast', 'claude-sonnet-4-6'), smart: s('ai_model_claude_smart', 'claude-sonnet-4-6') },
      gemini: { fast: s('ai_model_gemini_fast', 'gemini-flash-latest'),  smart: s('ai_model_gemini_smart', 'gemini-flash-latest') }
    },
    cap: n('ai_daily_cap', 0.25), capAction: s('ai_cap_action', 'backup') === 'noai' ? 'noai' : 'backup',
    failN: Math.max(1, Math.round(n('ai_fail_count', 3))), failWindowMin: Math.max(1, n('ai_fail_window_min', 10)),
    retryMin: Math.max(1, n('ai_retry_min', 15)), notify: s('ai_notify', 'yes').toLowerCase() !== 'no', never: never
  };
}
function aiSettings_() {
  var cfg = {}; try { cfg = getConfigValues() || {}; } catch (e) {}
  var s = aiSettingsFrom_(cfg);
  if (typeof AI_DRILL_ON_ !== 'undefined' && AI_DRILL_ON_) s.mode = 'off';   // #267: the drill night's run only; Config stays as it is
  return s;
}
function aiKey_(p) {
  try { return String(PropertiesService.getScriptProperties().getProperty(AI_KEY_PROPS_[p]) || '').trim(); } catch (e) { return ''; }
}
function aiFeature_(id) { for (var i = 0; i < AI_FEATURES_.length; i++) if (AI_FEATURES_[i].id === id) return AI_FEATURES_[i]; return null; }
/** Pure: does this feature have a no-AI version yet (so "Never AI" may be chosen)? */
function aiFeatureReady_(f, shipped, parts) { return !!f && (f.phase <= (shipped || AI_PHASE_SHIPPED_) || (!!f.part && (parts || AI_PARTS_SHIPPED_).indexOf(f.part) !== -1)); }
/** Pure: the phase label a feature waits for ('5b', or the number). */
function aiPhaseLabel_(f) { return f.part || String(f.phase); }
/** Pure: the next part or phase to ship, for the readiness bar. */
function aiNextLabel_(shipped, parts) { var p = ['5a', '5b', '5c'].filter(function(x) { return (parts || AI_PARTS_SHIPPED_).indexOf(x) === -1; })[0]; return (shipped || AI_PHASE_SHIPPED_) < 4 ? String((shipped || AI_PHASE_SHIPPED_) + 1) : p || ''; }
// A model VERA has no price for (one Google offers your key that isn't in AI_MODELS_) is counted at
// this high price, so the daily cap errs on the safe side instead of seeing it as free.
var AI_UNKNOWN_PRICE_ = { in: 4, out: 20 };
function aiModelInfo_(p, id) {
  var l = AI_MODELS_[p] || [];
  for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i];
  return { id: id, n: aiModelName_(id), in: AI_UNKNOWN_PRICE_.in, out: AI_UNKNOWN_PRICE_.out, est: true };
}
/** Pure: "gemini-3.8-flash" → "Gemini 3.8 Flash". */
function aiModelName_(id) {
  return String(id || '').split('-').map(function(w) { return /^\d/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1); }).join(' ').replace(/^Gemini/, 'Gemini');
}

// ---- routing -------------------------------------------------------------------------

/**
 * Pure: which providers to try, in order, for one task.
 * env: { keys: {claude:bool, gemini:bool}, down: {claude:bool, gemini:bool}, capped: bool }
 * @returns {{ order: string[], why: string }} why is set when order is empty
 */
function aiRoute_(task, settings, env) {
  var t = AI_TASKS_[task] || AI_TASKS_.general, f = aiFeature_(t.f);
  if (settings.mode === 'off') return { order: [], why: 'AI is off in VERA.' };
  if (settings.never[t.f] && aiFeatureReady_(f)) return { order: [], why: (f ? f.n : 'This feature') + ' is set to never use AI.' };
  var order = settings.mode === 'backup' ? [settings.backup] : [settings.primary, settings.backup];
  if (env.capped) {
    if (settings.capAction === 'noai') return { order: [], why: 'Today’s AI spend cap is reached.' };
    order = [settings.backup];
  }
  var usable = order.filter(function(p) { return env.keys[p] && !env.down[p]; });
  if (!usable.length) {
    var anyKey = order.some(function(p) { return env.keys[p]; });
    return { order: [], why: anyKey ? 'No AI provider is reachable right now.' : 'No AI key is set (CLAUDE_API_KEY / GEMINI_API_KEY in Script Properties).' };
  }
  return { order: usable, why: '' };
}

// ---- the call -------------------------------------------------------------------------

/**
 * THE entry point. options = the UrlFetchApp options a call site used to send to Claude
 * (payload is the JSON request). Returns a response-like object with getResponseCode() and
 * getContentText() holding a Claude-shaped body, whichever provider answered.
 */
function veraAiFetch_(task, options) {
  var req;
  try { req = JSON.parse((options && options.payload) || '{}'); }
  catch (e) { return aiResponse_(400, aiErrBody_('invalid_request_error', 'The request could not be read.')); }
  var r = veraAiCall_(task, req);
  return aiResponse_(r.code, r.body);
}

/** The same, with a parsed request; returns { code, body, provider, model }. */
function veraAiCall_(task, req, onlyProvider) {
  var settings = aiSettings_();
  var env = { keys: {}, down: {}, capped: false };
  AI_PROVIDERS_.forEach(function(p) { env.keys[p] = !!aiKey_(p); env.down[p] = aiIsDown_(p); });
  try { env.capped = aiSpentToday_() >= settings.cap && settings.cap > 0; } catch (e) {}
  var route = onlyProvider ? { order: env.keys[onlyProvider] ? [onlyProvider] : [], why: 'No key for ' + onlyProvider + '.' } : aiRoute_(task, settings, env);
  if (!route.order.length) {
    aiCountNoAi_();
    if (typeof AI_DRILL_ON_ !== 'undefined' && AI_DRILL_ON_ && typeof adNoteHit_ === 'function') adNoteHit_(task);   // #267
    return { code: 503, body: aiErrBody_('vera_ai_off', route.why), provider: '', model: '' };
  }
  var tier = (AI_TASKS_[task] || AI_TASKS_.general).tier, last = null;
  for (var i = 0; i < route.order.length; i++) {
    var p = route.order[i], model = settings.models[p][tier];
    var res = p === 'claude' ? aiCallClaude_(req, model, aiKey_(p)) : aiCallGemini_(req, model, aiKey_(p));
    if (res.code === 200) {
      aiNoteSuccess_(p);
      try { aiAddUsage_(p, model, res.body.usage || {}); } catch (e) {}
      return { code: 200, body: res.body, provider: p, model: model };
    }
    last = { code: res.code, body: res.body, provider: p, model: model };
    if (!aiIsProviderFailure_(res.code)) return last;      // a bad request is the caller's, not the provider's
    aiNoteFailure_(p, settings, res.code);
  }
  return last;
}

/** Pure: does this HTTP code mean the provider is in trouble (so try the backup)? */
function aiIsProviderFailure_(code) { return code === 0 || code === 401 || code === 403 || code === 408 || code === 429 || code >= 500; }

function aiResponse_(code, body) {
  var text = JSON.stringify(body);
  return { getResponseCode: function() { return code; }, getContentText: function() { return text; }, getHeaders: function() { return {}; } };
}
function aiErrBody_(type, message) { return { type: 'error', error: { type: type, message: message } }; }

function aiCallClaude_(req, model, key) {
  var body = JSON.parse(JSON.stringify(req)); body.model = model;
  try {
    var resp = fetchTracked_('anthropic', CLAUDE_API_URL, {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' }, payload: JSON.stringify(body) });
    var code = resp.getResponseCode(), json;
    try { json = JSON.parse(resp.getContentText()); } catch (e) { json = aiErrBody_('api_error', 'Claude sent an unreadable reply.'); }
    return { code: code, body: json };
  } catch (e) {
    return { code: 0, body: aiErrBody_('network_error', 'Couldn’t reach Claude: ' + e.message) };
  }
}

function aiCallGemini_(req, model, key) {
  try {
    var body = aiToGemini_(req, model);
    var send = function(b) { return fetchTracked_('gemini', AI_GEMINI_URL_ + encodeURIComponent(model) + ':generateContent', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { 'x-goog-api-key': key }, payload: JSON.stringify(b) }); };
    var resp = send(body), code = resp.getResponseCode(), json = {};
    try { json = JSON.parse(resp.getContentText()); } catch (e) {}
    // A model that refuses the thinking setting: once more without it (its own default), with more room.
    if (code === 400 && /think/i.test(String((json.error || {}).message || '')) && body.generationConfig.thinkingConfig) {
      delete body.generationConfig.thinkingConfig;
      body.generationConfig.maxOutputTokens += 2048;
      resp = send(body); code = resp.getResponseCode(); json = {};
      try { json = JSON.parse(resp.getContentText()); } catch (e) {}
    }
    if (code !== 200) {
      var err = json.error || {};
      return { code: code, body: aiErrBody_(String(err.status || 'api_error').toLowerCase(), String(err.message || 'Gemini returned HTTP ' + code)) };
    }
    return { code: 200, body: aiFromGemini_(json, model) };
  } catch (e) {
    return { code: 0, body: aiErrBody_('network_error', 'Couldn’t reach Gemini: ' + e.message) };
  }
}

// ---- Claude ⇄ Gemini translation (pure) ------------------------------------------------

function aiGeminiSchema_(s) {
  if (Array.isArray(s)) return s.map(aiGeminiSchema_);
  if (!s || typeof s !== 'object') return s;
  var out = {};
  Object.keys(s).forEach(function(k) {
    if (k === 'additionalProperties' || k === '$schema' || k === 'strict') return;
    out[k] = aiGeminiSchema_(s[k]);
  });
  return out;
}

/** Pure: a Claude Messages request → a Gemini generateContent request. */
function aiToGemini_(req, model) {
  var names = {}, contents = [];
  var text = function(c) { return typeof c === 'string' ? c : (c || []).map(function(b) { return b && b.type === 'text' ? b.text : ''; }).join(''); };
  (req.messages || []).forEach(function(m) {
    var role = m.role === 'assistant' ? 'model' : 'user', parts = [];
    if (typeof m.content === 'string') parts.push({ text: m.content });
    else (m.content || []).forEach(function(b) {
      if (!b) return;
      if (b.type === 'text') parts.push({ text: b.text });
      else if ((b.type === 'image' || b.type === 'document') && b.source && b.source.type === 'base64')
        parts.push({ inlineData: { mimeType: b.source.media_type, data: b.source.data } });
      else if (b.type === 'image' && b.source && b.source.url) parts.push({ text: '[image: ' + b.source.url + ']' });
      else if (b.type === 'tool_use') { names[b.id] = b.name; parts.push({ functionCall: { name: b.name, args: b.input || {} } }); }
      else if (b.type === 'tool_result') {
        var c = b.content; c = typeof c === 'string' ? c : text(c);
        parts.push({ functionResponse: { name: names[b.tool_use_id] || String(b.tool_use_id || '').replace(/^gm_\d+_/, ''), response: { content: c } } });
      }
    });
    if (!parts.length) return;
    var prev = contents[contents.length - 1];
    if (prev && prev.role === role) prev.parts = prev.parts.concat(parts); else contents.push({ role: role, parts: parts });
  });
  var pro = /pro/.test(String(model || ''));
  // Gemini 2.x: thinking off (Flash) or minimal (Pro) by budget. Later models: the lowest level, with
  // room for it in the output budget. aiCallGemini_ retries without it if a model refuses the setting.
  var v2 = /^gemini-2\./.test(String(model || ''));
  var out = { contents: contents, generationConfig: {
    maxOutputTokens: (req.max_tokens || 1024) + (pro || !v2 ? 1024 : 0),
    thinkingConfig: v2 ? { thinkingBudget: pro ? 128 : 0 } : { thinkingLevel: 'low' } } };
  if (req.temperature != null) out.generationConfig.temperature = req.temperature;
  if (req.stop_sequences) out.generationConfig.stopSequences = req.stop_sequences;
  var sys = text(req.system);
  if (sys) out.systemInstruction = { parts: [{ text: sys }] };
  var fns = (req.tools || []).filter(function(t) { return t && t.name && t.input_schema; })
    .map(function(t) { return { name: t.name, description: t.description || '', parameters: aiGeminiSchema_(t.input_schema) }; });
  if (fns.length) out.tools = [{ functionDeclarations: fns }];
  return out;
}

/** Pure: a Gemini generateContent reply → a Claude Messages reply. */
function aiFromGemini_(json, model) {
  var cand = (json.candidates || [])[0] || {}, parts = (cand.content && cand.content.parts) || [], content = [], n = 0;
  parts.forEach(function(p) {
    if (p.thought) return;
    if (p.functionCall) content.push({ type: 'tool_use', id: 'gm_' + (n++) + '_' + p.functionCall.name, name: p.functionCall.name, input: p.functionCall.args || {} });
    else if (p.text != null) content.push({ type: 'text', text: p.text });
  });
  var tools = content.some(function(b) { return b.type === 'tool_use'; });
  var fr = String(cand.finishReason || '');
  var stop = tools ? 'tool_use' : fr === 'MAX_TOKENS' ? 'max_tokens' : (fr === 'SAFETY' || fr === 'PROHIBITED_CONTENT' || (!json.candidates && json.promptFeedback)) ? 'refusal' : 'end_turn';
  if (!content.length) content.push({ type: 'text', text: '' });
  var u = json.usageMetadata || {};
  return { id: 'gemini_' + Date.now(), type: 'message', role: 'assistant', model: model, content: content, stop_reason: stop,
    usage: { input_tokens: u.promptTokenCount || 0, output_tokens: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) } };
}

// ---- failover (CacheService) -----------------------------------------------------------

function aiCache_() { try { return CacheService.getScriptCache(); } catch (e) { return null; } }
function aiIsDown_(p) { var c = aiCache_(); var v = c && c.get('ai_down_' + p); return !!v && Number(v) > Date.now(); }
function aiDownUntil_(p) { var c = aiCache_(); var v = c && c.get('ai_down_' + p); return v && Number(v) > Date.now() ? Number(v) : 0; }

/** Pure: given failure times (ms) and settings, is the provider now down? */
function aiShouldTrip_(times, now, settings) {
  var since = now - settings.failWindowMin * 60000;
  return times.filter(function(t) { return t >= since; }).length >= settings.failN;
}
function aiNoteFailure_(p, settings, code) {
  var c = aiCache_(); if (!c) return;
  var times = []; try { times = JSON.parse(c.get('ai_fails_' + p) || '[]'); } catch (e) {}
  var now = Date.now(); times.push(now); times = times.slice(-20);
  c.put('ai_fails_' + p, JSON.stringify(times), 3600);
  if (!aiIsDown_(p) && aiShouldTrip_(times, now, settings)) {
    var until = now + settings.retryMin * 60000;
    c.put('ai_down_' + p, String(until), Math.ceil(settings.retryMin * 60));
    var other = p === settings.primary ? settings.backup : settings.primary;
    if (settings.notify) {
      try { sendSlackLog_('🧠 ' + aiName_(p) + ' failed ' + settings.failN + ' times (last HTTP ' + code + '). VERA is using ' + aiName_(other) + ' and will try ' + aiName_(p) + ' again in ' + settings.retryMin + ' min.'); } catch (e) {}
    }
  }
}
function aiNoteSuccess_(p) { var c = aiCache_(); if (c) { try { c.remove('ai_fails_' + p); c.remove('ai_down_' + p); } catch (e) {} } }
function aiName_(p) { return p === 'gemini' ? 'Gemini' : 'Claude'; }

// ---- usage and spend (VERA State › AI) -------------------------------------------------

function aiDay_(d) { return Utilities.formatDate(d || new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function aiUsage_() { try { return JSON.parse(veraStateGet_('AI').AI_USAGE || '{}') || {}; } catch (e) { return {}; } }
function aiSaveUsage_(u) {
  var keys = Object.keys(u).sort(), keep = {};
  keys.slice(-62).forEach(function(k) { keep[k] = u[k]; });
  veraStateSet_('AI', { AI_USAGE: JSON.stringify(keep) });
}
/** Pure: the cost in dollars of one call. */
function aiCost_(p, model, usage) {
  var m = aiModelInfo_(p, model);
  return ((usage.input_tokens || 0) * m.in + (usage.output_tokens || 0) * m.out) / 1e6;
}
function aiAddUsage_(p, model, usage) {
  var u = aiUsage_(), d = aiDay_(), day = u[d] || (u[d] = {}), e = day[p] || (day[p] = { c: 0, i: 0, o: 0, usd: 0 });
  e.c++; e.i += usage.input_tokens || 0; e.o += usage.output_tokens || 0;
  e.usd = Math.round((e.usd + aiCost_(p, model, usage)) * 1e5) / 1e5;
  aiSaveUsage_(u);
}
function aiCountNoAi_() {
  try { var u = aiUsage_(), d = aiDay_(), day = u[d] || (u[d] = {}); day.noai = (day.noai || 0) + 1; aiSaveUsage_(u); } catch (e) {}
}
function aiSpentToday_() { var day = aiUsage_()[aiDay_()] || {}; return AI_PROVIDERS_.reduce(function(t, p) { return t + ((day[p] || {}).usd || 0); }, 0); }

/** Pure: totals for today and this month from the usage map. */
function aiUsageTotals_(u, today) {
  var month = String(today).slice(0, 7), out = { today: {}, month: {}, noaiMonth: 0 };
  AI_PROVIDERS_.forEach(function(p) { out.today[p] = { c: 0, usd: 0 }; out.month[p] = { c: 0, i: 0, o: 0, usd: 0 }; });
  Object.keys(u || {}).forEach(function(d) {
    var day = u[d] || {};
    if (d.slice(0, 7) === month) out.noaiMonth += day.noai || 0;
    AI_PROVIDERS_.forEach(function(p) {
      var e = day[p]; if (!e) return;
      if (d === today) { out.today[p].c += e.c; out.today[p].usd += e.usd; }
      if (d.slice(0, 7) === month) { var m = out.month[p]; m.c += e.c; m.i += e.i; m.o += e.o; m.usd += e.usd; }
    });
  });
  return out;
}

// ---- routes (owner only) ---------------------------------------------------------------

/**
 * The Gemini models this key may use, from Google (GET v1beta/models), kept 6 hours. Text models only
 * (generateContent, no embedding / image / audio / live). → [{id, n}] or null when Google can't be asked.
 */
function aiGeminiOffered_(fresh) {
  var key = aiKey_('gemini'); if (!key) return null;
  var c = aiCache_(), hit = !fresh && c && c.get('AI_GEMINI_MODELS');
  if (hit) { try { return JSON.parse(hit); } catch (e) {} }
  try {
    var resp = fetchTracked_('gemini', AI_GEMINI_URL_ + '?pageSize=200', { method: 'get', muteHttpExceptions: true, headers: { 'x-goog-api-key': key } });
    if (resp.getResponseCode() !== 200) return null;
    var list = aiGeminiTextModels_(JSON.parse(resp.getContentText()).models || []);
    try { if (c) c.put('AI_GEMINI_MODELS', JSON.stringify(list), 6 * 3600); } catch (e) {}
    return list;
  } catch (e) { return null; }
}
/** Pure: Google's model list → the text models VERA can use, newest first. */
function aiGeminiTextModels_(models) {
  return (models || []).filter(function(m) {
    var id = String(m.name || '').replace(/^models\//, '');
    return /^gemini-/.test(id) && (m.supportedGenerationMethods || []).indexOf('generateContent') !== -1 &&
      !/embed|image|tts|audio|live|vision|aqa|robotics|computer|native/i.test(id);
  }).map(function(m) { var id = String(m.name).replace(/^models\//, ''); return { id: id, n: String(m.displayName || aiModelName_(id)) }; })
    .sort(function(a, b) { return a.id < b.id ? 1 : a.id > b.id ? -1 : 0; });
}
/** Pure: the Gemini choices for the page: the key's models (priced when known), then any priced model the key lacks, marked. */
function aiGeminiChoices_(offered) {
  if (!offered) return AI_MODELS_.gemini.slice();
  var ids = offered.map(function(m) { return m.id; });
  return offered.map(function(m) { var k = aiModelInfo_('gemini', m.id); return { id: m.id, n: k.n === m.id || aiModelName_(m.id) === k.n ? m.n : k.n, in: k.in, out: k.out, est: !!k.est }; })
    .concat(AI_MODELS_.gemini.filter(function(m) { return ids.indexOf(m.id) === -1; }).map(function(m) { return { id: m.id, n: m.n, in: m.in, out: m.out, unavailable: true }; }));
}

/** GET ai_settings: everything the System › AI page shows. */
function webAiSettings_() {
  var no = peopleOwnerOnly_(); if (no) return no;
  var s = aiSettings_(), u = aiUsageTotals_(aiUsage_(), aiDay_()), keys = {}, down = {};
  AI_PROVIDERS_.forEach(function(p) { keys[p] = !!aiKey_(p); down[p] = aiDownUntil_(p); });
  var health = {};
  AI_PROVIDERS_.forEach(function(p) { try { health[p] = getApiHealth_(p === 'claude' ? 'anthropic' : 'gemini'); } catch (e) { health[p] = {}; } });
  var offered = keys.gemini ? aiGeminiOffered_(false) : null;
  return { ok: true, settings: s, models: { claude: AI_MODELS_.claude, gemini: aiGeminiChoices_(offered) }, geminiListed: !!offered, unknownPrice: AI_UNKNOWN_PRICE_, tasks: AI_TASKS_, phaseShipped: AI_PHASE_SHIPPED_,
    features: AI_FEATURES_.map(function(f) { return { id: f.id, n: f.n, d: f.d, phase: f.phase, pl: aiPhaseLabel_(f), partial: !!f.partial, ready: aiFeatureReady_(f) }; }),
    partsShipped: AI_PARTS_SHIPPED_, next: aiNextLabel_(),
    keys: keys, downUntil: down, health: health, usage: u, spentToday: aiSpentToday_(), learned: aiLearned_(),
    busy: typeof aiBusy_ === 'function' ? aiBusy_() : { running: [], soon: [] },
    switch: typeof aiSwitchView_ === 'function' ? aiSwitchView_(aiSwitchState_(), Date.now()) : {} };
}

/** What VERA has learned from AI so far, per feature row, from the VERA Rules tab: Photos (phase 2), Chat phrasings (phase 3). Never throws. */
function aiLearned_() {
  var out = {};
  try {
    if (typeof prRules_ === 'function') {
      var r = prRules_();
      out.photos = prRulesCounts_({ store: r.store, line: r.line, field: r.field });
      out.chat = prRulesCounts_({ phrase: r.phrase });
      out.emails = prRulesCounts_({ email: r.email });
      out.inbox = prRulesCounts_({ sender: r.sender });
    }
  } catch (e) {}
  return out;
}

var AI_SETTING_KEYS_ = ['ai_mode', 'ai_primary', 'ai_backup', 'ai_model_claude_fast', 'ai_model_claude_smart', 'ai_model_gemini_fast',
  'ai_model_gemini_smart', 'ai_daily_cap', 'ai_cap_action', 'ai_fail_count', 'ai_fail_window_min', 'ai_retry_min', 'ai_notify'];

/** Pure: is this setting change allowed? Returns '' or the reason it isn't. */
function aiCheckSetting_(key, value) {
  var v = String(value == null ? '' : value).trim();
  var m = /^ai_never_([a-z]+)$/.exec(key);
  if (m) {
    var f = aiFeature_(m[1]); if (!f) return 'Unknown feature.';
    if (v === 'yes' && !aiFeatureReady_(f)) return f.phase >= 99 ? f.n + ' needs AI: there’s no version of it without AI.' : f.n + ' can’t run without AI until phase ' + aiPhaseLabel_(f) + '.';
    return v === 'yes' || v === '' ? '' : 'Use yes or blank.';
  }
  if (AI_SETTING_KEYS_.indexOf(key) === -1) return 'Not an AI setting.';
  if (key === 'ai_mode') return ['on', 'backup', 'off'].indexOf(v) !== -1 ? '' : 'Mode is on, backup or off.';
  if (key === 'ai_primary' || key === 'ai_backup') return AI_PROVIDERS_.indexOf(v) !== -1 ? '' : 'Provider is claude or gemini.';
  if (key === 'ai_cap_action') return v === 'backup' || v === 'noai' ? '' : 'Use backup or noai.';
  if (key === 'ai_notify') return v === 'yes' || v === 'no' ? '' : 'Use yes or no.';
  if (/^ai_model_/.test(key)) return /^[a-z0-9.\-]{3,60}$/.test(v) ? '' : 'That isn’t a model name.';
  return /^\d+(\.\d+)?$/.test(v) ? '' : 'Use a number.';
}

/** POST ai_settings_set { changes: {key: value, …} } (owner). */
function webAiSettingsSet_(b) {
  var no = peopleOwnerOnly_(); if (no) return no;
  var ch = (b && b.changes) || {}, keys = Object.keys(ch);
  if (!keys.length) return { ok: false, error: 'Nothing to change.' };
  for (var i = 0; i < keys.length; i++) { var why = aiCheckSetting_(keys[i], ch[keys[i]]); if (why) return { ok: false, error: why, key: keys[i] }; }
  // A mode switch (on / backup / off, or a new primary) needs the typed word and may wait (AiSwitch.js).
  var sw = typeof aiSwitchSet_ === 'function' ? aiSwitchSet_(b, ch, aiSettings_()) : null; if (sw) return sw;
  keys.forEach(function(k) { webSetConfigValue_({ parameter: { key: k, value: String(ch[k]).trim() } }); });
  return webAiSettings_();
}

/** POST ai_test { provider } (owner): one tiny call straight to that provider. */
function webAiTest_(b) {
  var no = peopleOwnerOnly_(); if (no) return no;
  var p = String((b && b.provider) || ''); if (AI_PROVIDERS_.indexOf(p) === -1) return { ok: false, error: 'Which provider?' };
  if (!aiKey_(p)) return { ok: false, error: 'No ' + AI_KEY_PROPS_[p] + ' in Script Properties.' };
  var t0 = Date.now();
  var r = veraAiCall_('general', { max_tokens: 20, messages: [{ role: 'user', content: 'Reply with the single word OK.' }] }, p);
  var ms = Date.now() - t0;
  if (r.code !== 200) return { ok: false, error: aiName_(p) + ': HTTP ' + r.code + ' · ' + (((r.body || {}).error || {}).message || ''), ms: ms };
  var reply = ((r.body.content || [])[0] || {}).text || '';
  return { ok: true, provider: p, model: r.model, ms: ms, reply: String(reply).slice(0, 40) };
}
