// ============================================================
// VERA — AiSwitch.js  (#260: switching AI modes safely)
// ============================================================
//
// A mode switch (AI on / Backup only / AI off, or swapping which AI is primary) changes what every
// AI feature does for the whole household, so it is never one tap:
//
//   typed      the owner types the new mode's word (ON, BACKUP, OFF, or CLAUDE / GEMINI for a new
//              primary). The server checks it too, so a stray request can't switch modes.
//   timing     if a scheduled job is running (Run Log, Status Running) or usually starts within
//              10 minutes (its last starts), the switch can wait: "Switch after it finishes" queues
//              it, and aiApplyPendingSwitch (a one-minute trigger) applies it once nothing is
//              running, at the latest 30 minutes later. "Switch now" applies it at once.
//              A run that has already started keeps the settings it started with either way:
//              each Apps Script run reads Config once (getConfigValues caches it per run).
//   record     every switch goes to the System Log and Slack (#vera-logs), and can be undone
//              for 5 minutes from the AI page.
//
// Model, preset and per-feature changes that don't change the mode or the primary are a single
// confirm on the page and go straight through webAiSettingsSet_ as before.

var AI_SWITCH_UNDO_MS_ = 5 * 60 * 1000;
var AI_SWITCH_WAIT_MS_ = 30 * 60 * 1000;
var AI_SWITCH_SOON_MS_ = 10 * 60 * 1000;
var AI_SWITCH_RUN_MS_ = 7 * 60 * 1000;      // a Running row older than this was cut off (RunLog.js)
var AI_SWITCH_TRIGGER_ = 'aiApplyPendingSwitch';
var AI_MODE_LABEL_ = { on: 'AI on', backup: 'Backup only', off: 'AI off' };

/**
 * Pure: is this set of changes a mode switch? → null, or { word, from, to, kind }.
 * A mode change wins over a primary change made with it (a preset that turns AI back on).
 */
function aiSwitchOf_(changes, s) {
  changes = changes || {}; s = s || {};
  if ('ai_mode' in changes && String(changes.ai_mode) !== s.mode) {
    var to = String(changes.ai_mode);
    return { kind: 'mode', word: to.toUpperCase(), from: AI_MODE_LABEL_[s.mode] || s.mode, to: AI_MODE_LABEL_[to] || to };
  }
  if ('ai_primary' in changes && String(changes.ai_primary) !== s.primary) {
    var p = String(changes.ai_primary);
    return { kind: 'primary', word: p.toUpperCase(), from: aiName_(s.primary) + ' first', to: aiName_(p) + ' first' };
  }
  return null;
}

/** Pure: the median of a list of numbers. */
function aiMedian_(a) { var b = a.slice().sort(function(x, y) { return x - y; }); return b.length ? b[Math.floor(b.length / 2)] : 0; }

/**
 * Pure: what is running now, and what usually starts within 10 minutes.
 * jobs: [{fn, runs:[{started: ms, status}] newest first}] (RunLog.js runLogJobs_ with ms times).
 * A job's next start is its last start plus its usual gap (the median of its recent gaps), so the
 * nightly run, the morning email and the hourly check are all found without knowing their schedules.
 */
function aiBusyFrom_(jobs, now) {
  var running = [], soon = [];
  (jobs || []).forEach(function(j) {
    var name = (typeof RUN_LOG_TABS_ !== 'undefined' && RUN_LOG_TABS_[j.fn]) || j.fn;
    var runs = (j.runs || []).filter(function(r) { return isFinite(r.started) && r.started > 0; });
    if (!runs.length) return;
    if (runs[0].status === 'Running' && now - runs[0].started < AI_SWITCH_RUN_MS_ && now >= runs[0].started) { running.push({ fn: j.fn, name: name, since: runs[0].started }); return; }
    if (runs.length < 3) return;
    var gaps = []; for (var i = 0; i < runs.length - 1; i++) gaps.push(runs[i].started - runs[i + 1].started);
    var gap = aiMedian_(gaps); if (!(gap >= 60 * 1000)) return;
    var next = runs[0].started + gap;
    for (var k = 0; next < now - 60 * 1000 && k < 400; k++) next += gap;
    if (next - now <= AI_SWITCH_SOON_MS_ && next >= now - 60 * 1000) soon.push({ fn: j.fn, name: name, at: next });
  });
  return { running: running, soon: soon };
}

/** What is running or about to start, from the Run Log. Never throws. */
function aiBusy_() {
  try {
    var rows = [];
    runLogTabsToRead_().forEach(function(t) {
      var last = t.sheet.getLastRow(); if (last < 2) return;
      var from = Math.max(2, last - (t.fn ? 7 : 200) + 1);
      rows = rows.concat(t.sheet.getRange(from, 1, last - from + 1, RUN_LOG_HEADERS_.length).getValues());
    });
    var ms = function(v) { return v instanceof Date ? v.getTime() : Date.parse(String(v || '')); };
    return aiBusyFrom_(runLogJobs_(rows, ms, 7), Date.now());
  } catch (e) { Logger.log('aiBusy_ (non-fatal): ' + e.message); return { running: [], soon: [] }; }
}

// ---- state: the queued switch and the last switch (VERA State › AI) -----------------------------

function aiSwitchState_() { try { return JSON.parse(veraStateGet_('AI').AI_SWITCH || '{}') || {}; } catch (e) { return {}; } }
function aiSwitchSave_(st) { veraStateSet_('AI', { AI_SWITCH: JSON.stringify(st || {}) }); }

/** System Log and Slack, one line each. Never throws. */
function aiAnnounce_(text) {
  try { veraLog_('aiSwitch', 'System', 'OK', text); } catch (e) {}
  try { sendSlackLog_('🧠 ' + text); } catch (e) {}
}

function aiClock_(ms) { try { return Utilities.formatDate(new Date(ms), Session.getScriptTimeZone(), 'h:mm a'); } catch (e) { return ''; } }

/** Writes the changes and records the switch (for Undo). → the switch record. */
function aiDoSwitch_(changes, sw, how) {
  var cfg = {}; try { cfg = getConfigValues() || {}; } catch (e) {}
  var before = {};
  Object.keys(changes).forEach(function(k) { before[k] = String(cfg[k] == null ? '' : cfg[k]); });
  Object.keys(changes).forEach(function(k) { webSetConfigValue_({ parameter: { key: k, value: String(changes[k]).trim() } }); });
  var now = Date.now(), st = aiSwitchState_();
  st.last = { before: before, after: changes, at: now, from: sw.from, to: sw.to, undone: false };
  delete st.pending;
  aiSwitchSave_(st);
  aiAnnounce_('AI switched from ' + sw.from + ' to ' + sw.to + ' by you, ' + aiClock_(now) + (how === 'after' ? ' (after the running job finished)' : '') + '. Undo on the AI page within 5 minutes.');
  return st.last;
}

function aiArmPending_() {
  try {
    ScriptApp.getProjectTriggers().forEach(function(t) { if (t.getHandlerFunction() === AI_SWITCH_TRIGGER_) ScriptApp.deleteTrigger(t); });
    ScriptApp.newTrigger(AI_SWITCH_TRIGGER_).timeBased().after(60 * 1000).create();
    return true;
  } catch (e) { Logger.log('aiArmPending_: ' + e.message); return false; }
}
function aiDisarmPending_() {
  try { ScriptApp.getProjectTriggers().forEach(function(t) { if (t.getHandlerFunction() === AI_SWITCH_TRIGGER_) ScriptApp.deleteTrigger(t); }); } catch (e) {}
}

/** Pure: should a queued switch be applied now? Waits while something runs or is due, up to its deadline. */
function aiPendingReady_(pending, busy, now) {
  if (!pending) return false;
  if (now >= pending.until) return true;
  return !(busy.running.length || busy.soon.length);
}

/** Trigger (one minute after queueing, re-armed until done): applies a queued switch once nothing is running. */
function aiApplyPendingSwitch() {
  var st = aiSwitchState_(), p = st.pending;
  if (!p) { aiDisarmPending_(); return; }
  if (!aiPendingReady_(p, aiBusy_(), Date.now())) { aiArmPending_(); return; }
  aiDisarmPending_();
  aiDoSwitch_(p.changes, { from: p.from, to: p.to }, 'after');
}

/** Pure: the page's view of the queued and last switch. */
function aiSwitchView_(st, now) {
  var out = { pending: null, undo: null };
  if (st && st.pending) out.pending = { from: st.pending.from, to: st.pending.to, at: st.pending.at, until: st.pending.until, waitingFor: st.pending.waitingFor || [] };
  if (st && st.last && !st.last.undone && now - st.last.at < AI_SWITCH_UNDO_MS_) out.undo = { from: st.last.from, to: st.last.to, at: st.last.at, until: st.last.at + AI_SWITCH_UNDO_MS_ };
  return out;
}

/**
 * The switch part of POST ai_settings_set: returns null when the changes aren't a switch (they go
 * through as before), or the reply when they are.
 * body: { changes, typed, when: 'now' | 'after' }
 */
function aiSwitchSet_(b, ch, s) {
  var sw = aiSwitchOf_(ch, s);
  if (!sw) return null;
  if (String((b && b.typed) || '').trim().toUpperCase() !== sw.word) return { ok: false, error: 'Type ' + sw.word + ' to confirm.', needs: sw.word };
  if (b && b.when === 'after') {
    var busy = aiBusy_();
    if (busy.running.length || busy.soon.length) {
      var now = Date.now(), st = aiSwitchState_();
      var names = busy.running.map(function(r) { return r.name; }).concat(busy.soon.map(function(r) { return r.name; }));
      st.pending = { changes: ch, from: sw.from, to: sw.to, at: now, until: now + AI_SWITCH_WAIT_MS_, waitingFor: names };
      aiSwitchSave_(st);
      aiArmPending_();
      aiAnnounce_('AI will switch from ' + sw.from + ' to ' + sw.to + ' once ' + names.join(', ') + ' finishes (by ' + aiClock_(now + AI_SWITCH_WAIT_MS_) + ' at the latest).');
      var q = webAiSettings_(); q.queued = true; return q;
    }
  }
  aiDisarmPending_();
  aiDoSwitch_(ch, sw, 'now');
  var r = webAiSettings_(); r.switched = true; return r;
}

/** GET ai_busy (owner): what is running or due, for the popup. */
function webAiBusy_() {
  var no = peopleOwnerOnly_(); if (no) return no;
  var b = aiBusy_();
  return { ok: true, running: b.running, soon: b.soon };
}

/** POST ai_switch_undo (owner): puts back what the last switch changed, within 5 minutes. */
function webAiSwitchUndo_() {
  var no = peopleOwnerOnly_(); if (no) return no;
  var st = aiSwitchState_(), l = st.last, now = Date.now();
  if (!l || l.undone || now - l.at >= AI_SWITCH_UNDO_MS_) return { ok: false, error: 'Nothing to undo: Undo lasts 5 minutes after a switch.' };
  Object.keys(l.before || {}).forEach(function(k) { webSetConfigValue_({ parameter: { key: k, value: l.before[k] } }); });
  l.undone = true; aiSwitchSave_(st);
  aiAnnounce_('AI switch undone: back to ' + l.from + ' (was ' + l.to + '), ' + aiClock_(now) + '.');
  var r = webAiSettings_(); r.undone = true; return r;
}

/** POST ai_switch_cancel (owner): drops a queued switch. */
function webAiSwitchCancel_() {
  var no = peopleOwnerOnly_(); if (no) return no;
  var st = aiSwitchState_();
  if (!st.pending) return { ok: false, error: 'No switch is waiting.' };
  var p = st.pending; delete st.pending; aiSwitchSave_(st); aiDisarmPending_();
  aiAnnounce_('Queued AI switch to ' + p.to + ' cancelled. AI stays ' + p.from + '.');
  return webAiSettings_();
}
