// ============================================================
// VERA — AiDrill.js (#267)
// The monthly AI-off drill: once a month the nightly run goes without AI, live, so every no-AI path
// (#260) is proven on real data. Chat, photos and the morning email keep AI: the override lives only in
// the nightly run's own executions (st.drill → AI_DRILL_ON_ each part), and Config ai_mode is never
// touched (no AiSwitch post, no undo).
//   When:   the 2nd Tuesday if it's quiet; if not, a random quiet night that week (Mon–Sun) or the next.
//           Quiet = not the 1st, no trip under way, not away, AI is on.
//   Before: the night before, if the night isn't quiet any more, a flag asks to pick another night.
//           Not run by the 20th: a nudge. By the 24th: overdue.
//   After:  #vera-logs + System Log, only what paused (no no-AI output) and what broke, plus the count
//           that ran on the no-AI path. Something broke → a flag with "Fixed: re-test tonight".
// State: VERA State AI_DRILL. Flags: AIDRILL|<yyyy-MM> (pick / nudge / overdue), AIDRILL|<yyyy-MM>|broke.
// ============================================================

var AD_KEY_ = 'AI_DRILL';
var AD_PREFIX_ = 'AIDRILL|';
var AD_NUDGE_DAY_ = 20;
var AD_OVERDUE_DAY_ = 24;
var AD_START_MONTH_ = '2027-01';   // the first month with a drill: December 2026 (launch) is never 'missed'
var AI_DRILL_ON_ = false;     // set by nightlyRunPart_ for a drill night; read by aiSettings_ (AiGateway.js)
var AI_DRILL_HITS_ = {};      // feature id → calls that went without AI in this execution

var AD_DOW_ = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
var AD_MON_ = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
var AD_MONTH_ = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// ---- dates (pure) ---------------------------------------------------------------------------------

function adParts_(iso) { var p = String(iso || '').split('-'); return { y: +p[0], m: +p[1], d: +p[2] }; }
function adIso_(y, m, d) { var t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCFullYear() + '-' + ('0' + (t.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + t.getUTCDate()).slice(-2); }
function adAdd_(iso, n) { var p = adParts_(iso); return adIso_(p.y, p.m, p.d + n); }
function adDow_(iso) { var p = adParts_(iso); return new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay(); }
/** Pure: '2027-01-12' → 'Tue Jan 12'. */
function adLabel_(iso) { if (!/^\d{4}-\d\d-\d\d$/.test(String(iso || ''))) return ''; var p = adParts_(iso); return AD_DOW_[adDow_(iso)] + ' ' + AD_MON_[p.m - 1] + ' ' + p.d; }
function adMonthName_(month) { return AD_MONTH_[+String(month).slice(5, 7) - 1] || month; }

/** Pure: the 2nd Tuesday of 'yyyy-MM'. */
function adSecondTuesday_(month) {
  var first = month + '-01', off = (2 - adDow_(first) + 7) % 7;
  return adAdd_(first, off + 7);
}

/**
 * Pure: is this night quiet? ctx = {today, trips: [{startDate, endDate}], away: {on, until}, aiMode}.
 * → {ok, why}; why is the first reason it isn't.
 */
function adQuiet_(iso, ctx) {
  ctx = ctx || {};
  if (String(iso).slice(8, 10) === '01') return { ok: false, why: 'it’s the 1st' };
  if ((ctx.aiMode || 'on') !== 'on') return { ok: false, why: 'AI is already ' + (ctx.aiMode === 'backup' ? 'on backup only' : 'off') };
  var trip = (ctx.trips || []).filter(function(t) { return t.startDate && t.endDate && t.startDate <= iso && iso <= t.endDate; })[0];
  if (trip) return { ok: false, why: trip.startDate === iso ? 'you head out on a trip that day' + (trip.label ? ' (' + trip.label + ')' : '') : 'you’re on a trip' + (trip.label ? ' (' + trip.label + ')' : '') };
  var a = ctx.away || {};
  if (a.on && (a.until ? iso <= a.until : iso === ctx.today)) return { ok: false, why: 'you’re away' };
  return { ok: true, why: '' };
}

/**
 * Pure: the month's drill night. The 2nd Tuesday if quiet; else a random quiet night in that week
 * (Mon–Sun) or the week after, in the month. '' when none is quiet. quietFn(iso) → bool; rand() → [0,1).
 */
function adPlanNight_(month, quietFn, rand) {
  var t = adSecondTuesday_(month);
  if (quietFn(t)) return t;
  var mon = adAdd_(t, -1), pool = [];
  for (var i = 0; i < 14; i++) {
    var d = adAdd_(mon, i);
    if (d.slice(0, 7) !== month || d === t || d.slice(8) === '01') continue;
    if (quietFn(d)) pool.push(d);
  }
  if (!pool.length) return '';
  return pool[Math.min(pool.length - 1, Math.floor((rand ? rand() : Math.random()) * pool.length))];
}

/** Pure: up to n quiet nights after `after`, in the same month. */
function adSuggest_(month, after, quietFn, n) {
  var out = [], d = adAdd_(after, 1);
  while (d.slice(0, 7) === month && out.length < (n || 3)) { if (quietFn(d)) out.push(d); d = adAdd_(d, 1); }
  return out;
}

/** Pure: the night this month's drill is set for (a pick beats the plan). */
function adNight_(s) { return (s && (s.picked || s.planned)) || ''; }

/** Pure: does tonight (nightId) run as a drill? Run-tonight and re-test always; the set night only if not done yet and quiet. */
function adTonight_(s, nightId, quietToday, aiMode) {
  if (!s || (aiMode || 'on') !== 'on') return false;
  if (s.tonight === nightId) return true;
  return s.month === nightId.slice(0, 7) && adNight_(s) === nightId && s.ranMonth !== s.month && !!quietToday;
}

// ---- flags (pure) -----------------------------------------------------------------------------------

/**
 * Pure: the flags wanted → {key: {flag, reason, urgency, due}}. Also the suggestions shown on the card.
 * s: the state; today; quiet(iso) → {ok, why}.
 */
function adFlags_(s, today, quiet) {
  var out = {}, month = today.slice(0, 7), day = +today.slice(8, 10), night = adNight_(s), qf = function(d) { return quiet(d).ok; };
  var L = s.last;
  if (L && !L.ok && s.brokeOpen) {
    out[AD_PREFIX_ + L.month + '|broke'] = { flag: '🔌 AI-off drill: ' + adList_(L.broke.map(function(b) { return String(b).split(' — ')[0]; })) + ' broke without AI',
      reason: L.broke.join(' · ') + '. The rest ran fine. Fix it, then tap Fixed: re-test tonight.', urgency: 'Medium', due: '' };
  }
  if (month < AD_START_MONTH_ || s.month !== month || s.ranMonth === month || s.tonight === today) return out;
  var key = AD_PREFIX_ + month, sug = adSuggest_(month, today, qf, 3), pick = sug.length ? ' Quiet nights: ' + sug.map(adLabel_).join(', ') + '.' : ' No quiet night is left this month; pick one anyway or run one tonight.';
  var tomorrow = adAdd_(today, 1), q;
  if (day >= AD_OVERDUE_DAY_) {
    out[key] = { flag: '🔌 AI-off drill overdue', reason: adMonthName_(month) + '’s drill didn’t run' + (s.picked && s.picked >= today ? '; it’s set for ' + adLabel_(s.picked) + '.' : '. Pick a night or run one tonight.') + pick, urgency: 'Medium', due: '' };
  } else if (day >= AD_NUDGE_DAY_ && !(s.picked && s.picked >= today)) {   // a night you picked is an answer: no nudge
    out[key] = { flag: '🔌 No AI-off drill yet this month', reason: (night && night >= today ? 'It’s set for ' + adLabel_(night) + '.' : 'Pick a night.') + pick, urgency: 'Medium', due: month + '-' + AD_OVERDUE_DAY_ };
  } else if (!night) {
    out[key] = { flag: '🔌 Pick a night for this month’s AI-off drill', reason: 'The 2nd Tuesday and the nights around it aren’t quiet.' + pick, urgency: 'Medium', due: month + '-' + AD_NUDGE_DAY_ };
  } else if (night < today) {
    out[key] = { flag: '🔌 Pick a night for this month’s AI-off drill', reason: adLabel_(night) + ' went by without one.' + pick, urgency: 'Medium', due: month + '-' + AD_NUDGE_DAY_ };
  } else if ((night === tomorrow || night === today || s.ask) && !(q = quiet(night)).ok) {
    out[key] = { flag: '🔌 ' + adLabel_(night).replace(/^\w+ /, '') + ' isn’t quiet any more', reason: 'On ' + adLabel_(night) + ' ' + q.why + '. Pick another night for this month’s AI-off drill.' + pick, urgency: 'Medium', due: month + '-' + AD_NUDGE_DAY_ };
  }
  if (out[key]) out[key].suggest = sug;
  return out;
}
function adList_(a) { a = (a || []).filter(Boolean); return a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }

// ---- the report (pure) ------------------------------------------------------------------------------

/**
 * Pure: the drill's result from the night. hits: {featureId: n}; features: AI_FEATURES_; ready(f) → bool;
 * failures/killed: the night's lists. → {ran: [names], paused: [names], broke: [text], ok}
 */
function adResult_(hits, features, ready, failures, killed) {
  var ran = [], paused = [];
  (features || []).forEach(function(f) { if (!(hits || {})[f.id]) return; (ready(f) ? ran : paused).push(f.n); });
  var broke = (failures || []).map(String).concat((killed || []).map(function(k) { return k + ' — cut off'; }));
  return { ran: ran, paused: paused, broke: broke, ok: !broke.length };
}
/** Pure: the #vera-logs text. */
function adReportText_(night, r, steps, retest) {
  var lines = ['🔌 AI-off drill' + (retest ? ' re-test' : '') + ', ' + adLabel_(night) + ': the nightly run went without AI (' + steps + ' steps).',
    '✓ ' + r.ran.length + ' feature' + (r.ran.length === 1 ? '' : 's') + ' ran on their no-AI path'];
  if (r.paused.length) lines.push('⏸ ' + r.paused.length + ' paused, as expected: ' + r.paused.join(', '));
  lines.push(r.broke.length ? '✗ ' + r.broke.length + ' broke:\n' + r.broke.map(function(b) { return '• ' + b; }).join('\n') : '✗ 0 broke');
  lines.push('AI is back on for the morning email.');
  return lines.join('\n');
}

// ---- state ------------------------------------------------------------------------------------------

function adState_() { try { var x = JSON.parse(veraStoreGet_(AD_KEY_) || '{}'); return x && typeof x === 'object' ? x : {}; } catch (e) { return {}; } }
function adSave_(s) { veraStoreSet_(AD_KEY_, JSON.stringify(s)); }
function adToday_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }

/** What quiet means right now: trips, away, the AI mode. Never throws. */
function adCtx_(today) {
  var ctx = { today: today, trips: [], away: {}, aiMode: 'on' };
  try { ctx.trips = (getUpcomingTravel_(readPTOConfig_()) || []).map(function(t) { return { startDate: t.startDate, endDate: t.endDate, label: t.label }; }); }
  catch (e) { try { ctx.trips = getUpcomingTripsForLegs_() || []; } catch (e2) {} }
  try { var a = awayStatus_(); ctx.away = { on: !!a.on, until: a.until || '' }; } catch (e) {}
  try { ctx.aiMode = aiSettingsFrom_(getConfigValues() || {}).mode; } catch (e) {}
  return ctx;
}

/** The month's plan, made once at the month's first look. → the state (saved when it changed). */
function adEnsure_(s, today, ctx) {
  var month = today.slice(0, 7);
  if (s.month === month) return s;
  var n = { month: month, planned: adPlanNight_(month, function(d) { return d >= today && adQuiet_(d, ctx).ok; }), picked: '', ask: false,
    tonight: s.tonight === today ? today : '', ranMonth: s.ranMonth || '', last: s.last || null, brokeOpen: !!s.brokeOpen };
  adSave_(n);
  return n;
}

/** Writes this month's flags. Never throws. */
function adSyncFlags_(s, today, ctx) {
  try {
    var sheet = getSpreadsheet().getSheetByName(TABS.FLAGS);
    if (!sheet) return;
    var wanted = adFlags_(s, today, function(d) { return adQuiet_(d, ctx); });
    Object.keys(wanted).forEach(function(k) { delete wanted[k].suggest; });
    upsertKeyedFlags_(sheet, AD_PREFIX_, 'System', wanted, today);
  } catch (e) { Logger.log('adSyncFlags_: ' + e.message); }
}

// ---- the night ----------------------------------------------------------------------------------------

/** nightlyRun: is tonight a drill night? → true/false. Never throws. */
function adIsDrillNight_(nightId) {
  try {
    var ctx = adCtx_(nightId), s = adEnsure_(adState_(), nightId, ctx);
    return adTonight_(s, nightId, adQuiet_(nightId, ctx).ok, ctx.aiMode);
  } catch (e) { Logger.log('adIsDrillNight_: ' + e.message); return false; }
}

/** veraAiCall_ (AiGateway.js), during a drill: one call that went without AI, by feature. */
function adNoteHit_(task) {
  try { var f = ((typeof AI_TASKS_ !== 'undefined' && AI_TASKS_[task]) || {}).f || 'flags'; AI_DRILL_HITS_[f] = (AI_DRILL_HITS_[f] || 0) + 1; } catch (e) {}
}
/** nightlyRunPart_: this execution's hits into the night's state, so they survive the hand-offs. */
function adMergeHits_(st) {
  var v = st.vars || (st.vars = {}), m = v.drillHits || (v.drillHits = {});
  Object.keys(AI_DRILL_HITS_).forEach(function(k) { m[k] = (m[k] || 0) + AI_DRILL_HITS_[k]; });
  AI_DRILL_HITS_ = {};
}

/** nightlyFinish_ on a drill night: the report, the state, the flag. Never throws. */
function adFinish_(st) {
  try {
    adMergeHits_(st);
    var r = adResult_(st.vars.drillHits, typeof AI_FEATURES_ !== 'undefined' ? AI_FEATURES_ : [], function(f) { return aiFeatureReady_(f); }, st.failures, st.killed);
    var s = adState_(), retest = !!s.brokeOpen, text = adReportText_(st.id, r, (st.timings || []).length, retest);
    try { sendSlackLog_(text); } catch (e) {}
    try { veraLog_('aiDrill', 'System', r.ok ? 'Success' : 'Warning', text.replace(/\n/g, ' · '), 0, r.broke.join('; ')); } catch (e) {}
    s.last = { date: st.id, month: st.id.slice(0, 7), ok: r.ok, ran: r.ran, paused: r.paused, broke: r.broke.slice(0, 10), steps: (st.timings || []).length };
    s.brokeOpen = !r.ok;
    if (s.month === st.id.slice(0, 7)) s.ranMonth = s.month;
    s.tonight = ''; s.ask = false;
    adSave_(s);
    var today = adToday_();
    adSyncFlags_(s, today, adCtx_(today));
  } catch (e) { Logger.log('adFinish_: ' + e.message); }
}

/** Nightly step: plan the month, the night-before check, the nudge and overdue. */
function adNightly_() {
  var today = adToday_(), ctx = adCtx_(today), s = adEnsure_(adState_(), today, ctx), night = adNight_(s);
  // The night before (or the night itself), not quiet any more: ask, and keep asking until a night is picked.
  if (night && s.ranMonth !== s.month && (night === adAdd_(today, 1) || night === today) && !adQuiet_(night, ctx).ok && !s.ask) { s.ask = true; adSave_(s); }
  adSyncFlags_(s, today, ctx);
  return { month: s.month, night: night, ran: s.ranMonth === s.month };
}

// ---- routes (owner only) --------------------------------------------------------------------------------

function adGuard_() { return typeof peopleOwnerOnly_ === 'function' ? peopleOwnerOnly_() : null; }

/** Pure: the Tests card. */
function adView_(s, today, quiet) {
  var month = today.slice(0, 7), night = s.month === month ? adNight_(s) : '', ran = s.ranMonth === month;
  var q = night && night >= today ? quiet(night) : { ok: true, why: '' };
  return { month: month, night: night, nightLabel: adLabel_(night), ran: ran, quiet: q.ok, why: q.why, tonight: s.tonight === today,
    retest: !!s.brokeOpen, last: s.last ? Object.assign({ label: adLabel_(s.last.date) }, s.last) : null,
    suggest: adSuggest_(month, today, function(d) { return quiet(d).ok; }, 3).map(function(d) { return { date: d, label: adLabel_(d) }; }),
    early: month < AD_START_MONTH_, upcoming: adUpcoming_(month, night, ran) };
}
/** Pure: when this month has no night ahead (or already ran), the next month's likely night: its 2nd Tuesday, planned on the 1st. */
function adUpcoming_(month, night, ran) {
  if (night && !ran) return null;
  var p = adParts_(month + '-01'), next = month < AD_START_MONTH_ ? AD_START_MONTH_ : adIso_(p.y, p.m + 1, 1).slice(0, 7), t = adSecondTuesday_(next);
  return { date: t, label: adLabel_(t), planned: adLabel_(next + '-01').replace(/^\w+ /, '') };
}

/** GET ai_drill → the Tests card. */
function webAiDrill_() {
  var no = adGuard_(); if (no) return no;
  var today = adToday_(), ctx = adCtx_(today), s = adEnsure_(adState_(), today, ctx), v = adView_(s, today, function(d) { return adQuiet_(d, ctx); });
  v.ok = true; v.today = today;
  return v;
}

/** GET ai_drill_set {date} → this month's drill moves to that night. */
function webAiDrillSet_(p) {
  var no = adGuard_(); if (no) return no;
  var date = String((p && p.date) || '').trim(), today = adToday_();
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) return { ok: false, error: 'Pick a date.' };
  if (date < today) return { ok: false, error: 'Pick tonight or a night ahead.' };
  if (date.slice(0, 7) !== today.slice(0, 7)) return { ok: false, error: 'Pick a night this month. Next month’s drill is planned on the 1st.' };
  var ctx = adCtx_(today), s = adEnsure_(adState_(), today, ctx);
  s.picked = date; s.ask = false; if (s.tonight && s.tonight !== date) s.tonight = '';
  adSave_(s);
  adSyncFlags_(s, today, ctx);
  var q = adQuiet_(date, ctx);
  return { ok: true, night: date, message: '✓ AI-off drill set for ' + adLabel_(date) + '. VERA checks the night before that it’s still quiet.' + (q.ok ? '' : ' Heads up: ' + q.why + ' that night.'), view: adView_(s, today, function(d) { return adQuiet_(d, ctx); }) };
}

/** GET ai_drill_tonight → tonight's nightly run goes without AI (a drill, or the re-test after a fix). */
function webAiDrillTonight_() {
  var no = adGuard_(); if (no) return no;
  var today = adToday_(), ctx = adCtx_(today), s = adEnsure_(adState_(), today, ctx);
  if (ctx.aiMode !== 'on') return { ok: false, error: 'AI is already ' + (ctx.aiMode === 'backup' ? 'on backup only' : 'off') + ', so tonight would prove nothing. Turn it on in System › AI first.' };
  var retest = !!s.brokeOpen;
  s.tonight = today; s.ask = false;
  adSave_(s);
  adSyncFlags_(s, today, ctx);
  return { ok: true, retest: retest, message: (retest ? '✓ Re-test set for tonight.' : '✓ AI-off drill set for tonight.') + ' Only the nightly run goes without AI; the report lands in #vera-logs.', view: adView_(s, today, function(d) { return adQuiet_(d, ctx); }) };
}

/** For the Flags screen: {kind: pick|broke, suggest: [{date, label}], tonight}. Null for another key. */
function adFlagInfo_(key) {
  if (String(key).indexOf(AD_PREFIX_) !== 0) return null;
  var today = adToday_(), s = adState_();
  if (/\|broke$/.test(key)) return { kind: 'broke', tonight: s.tonight === today };
  var ctx = adCtx_(today), month = today.slice(0, 7);
  return { kind: 'pick', tonight: s.tonight === today, suggest: adSuggest_(month, today, function(d) { return adQuiet_(d, ctx).ok; }, 3).map(function(d) { return { date: d, label: adLabel_(d) }; }), min: today, max: adIso_(+month.slice(0, 4), +month.slice(5, 7) + 1, 0) };
}
