// ============================================================
// Slack.js — Issue #143
// Real-time bidirectional chat + notifications via Slack.
// Replaces Telegram entirely.
//
// Channels:
//   #vera-chat          — bidirectional, Ahmed + Victoria
//   #vera-notifications — one-way outbound (nudges, flags, alerts)
//   #vera-logs          — nightly run summaries, errors
//
// Architecture:
//   Slack Events API POSTs to doPost() instantly.
//   Chat messages are queued in CacheService and processed
//   async (same pattern as Telegram) to beat the 3-second
//   Slack acknowledgement deadline.
// ============================================================

var SLACK_API = 'https://slack.com/api/';

// ─── CREDENTIALS ─────────────────────────────────────────────────────────────

function getSlackToken_() {
  return PropertiesService.getScriptProperties().getProperty('SLACK_BOT_TOKEN') || '';
}

function isSlackConfigured_() {
  return !!getSlackToken_();
}

function getSlackChannelId_(name) {
  // NOTIF_REGISTRY defaults and every Config notif_*_channel override use the
  // full 'vera-chat' / 'vera-notifications' / 'vera-logs' form, but the map
  // below is keyed by the short suffix. Strip the prefix before matching so
  // both forms resolve — a caller passing 'vera-chat' used to miss the map
  // entirely and silently fall through to a nonexistent 'vera-chat' Script
  // Property, no-op'ing every send.
  var short = String(name || '').replace(/^vera-/, '');
  var map = {
    chat:          'SLACK_CHAT_CHANNEL_ID',
    notifications: 'SLACK_NOTIFICATIONS_CHANNEL_ID',
    logs:          'SLACK_LOGS_CHANNEL_ID',
    'act-now':     'SLACK_ACT_NOW_CHANNEL_ID',
  };
  // Channel ids are settings, not secrets: Config slack_chat_channel_id and so on,
  // else the old Script Property (veraSetting_, Settings.js).
  var valid = function(v) { v = String(v || '').trim(); return /^[CG][A-Z0-9]{6,}$/.test(v) ? v : ''; };
  var id = map[short] ? veraSetting_(map[short]) : (PropertiesService.getScriptProperties().getProperty(name) || '');
  // #vera-act-now (time-sensitive alerts, ARIA's Book now) falls back to
  // #vera-notifications until its channel is set, so nothing is lost.
  if (short === 'act-now') {
    id = valid(id);
    if (!id) id = veraSetting_(map.notifications) || '';
  }
  // Any other channel picked by name in Settings › Notifications (#250): Slack takes "#name".
  if (!id && !map[short] && /^[a-z0-9][a-z0-9_-]{0,79}$/.test(String(name || '')) && name !== 'email') id = '#' + name;
  return id;
}

function getSlackAllowedUserIds_() {
  var raw = PropertiesService.getScriptProperties().getProperty('SLACK_ALLOWED_USER_IDS') || '';
  return raw.split(',').map(function(s) { return s.trim(); }).filter(Boolean);
}

function getSlackUserName_(userId) {
  if (!userId) return null;
  if (userId === veraSetting_('SLACK_AHMED_USER_ID'))    return 'Ahmed';
  if (userId === veraSetting_('SLACK_VICTORIA_USER_ID')) return 'Victoria';
  return null;
}

function getSlackAhmedUserId_() {
  return veraSetting_('SLACK_AHMED_USER_ID');
}

// ─── SEND ─────────────────────────────────────────────────────────────────────

/**
 * Sends a message to a Slack channel.
 * @param {string}  channelId  Channel ID (C...)
 * @param {string}  text       Fallback plain text (shown in notifications)
 * @param {Array}   [blocks]   Optional Block Kit blocks array
 * @param {string}  [threadTs] Optional thread timestamp to reply in thread
 * @returns {Object} Slack API response
 */
function sendSlackMessage_(channelId, text, blocks, threadTs) {
  var token = getSlackToken_();
  if (!token || !channelId) return { ok: false, error: 'not_configured' };

  var payload = { channel: channelId, text: String(text || '').substring(0, 3000) };
  if (blocks)   payload.blocks    = slackCompact_(blocks);
  if (threadTs) payload.thread_ts = threadTs;

  try {
    var resp   = UrlFetchApp.fetch(SLACK_API + 'chat.postMessage', {
      method:          'post',
      contentType:     'application/json; charset=utf-8',
      headers:         { Authorization: 'Bearer ' + token },
      payload:         JSON.stringify(payload),
      muteHttpExceptions: true,
    });
    var result = JSON.parse(resp.getContentText());
    // Issue #138: Slack answers HTTP 200 even when the API call itself failed,
    // so health has to key off result.ok rather than the status code.
    // recordApiHealth_ suppresses Slack delivery for the 'slack' source itself
    // (API_HEALTH_NO_SLACK_) — otherwise an outage would try to report through
    // the very channel that is down.
    if (!result.ok) {
      Logger.log('Slack sendMessage error: ' + result.error + ' | channel: ' + channelId);
      recordApiHealth_('slack', false, String(result.error || 'unknown'), resp.getResponseCode());
    } else {
      recordApiHealth_('slack', true, '', resp.getResponseCode());
    }
    return result;
  } catch (err) {
    Logger.log('Slack sendMessage exception: ' + err.message);
    recordApiHealth_('slack', false, err.message, 0);
    return { ok: false, error: err.message };
  }
}

// ─── COMPACT LAYOUT ───────────────────────────────────────────────────────────
// Slack's phone app gives every button in an actions row its own full-width line. Before a
// message goes out, each actions row becomes small controls on the right of a line:
//   • 3+ plain choices (check-in answers) → a "Choose" dropdown on the line with its label
//   • otherwise the first button sits on the right of the text above it, and the rest go
//     on the next line (the footer, if one follows): one more button, or a ⋯ menu.
// A menu pick comes back as "action_id::value", and slackNormalizeAction_ turns it back
// into the button it stands for, so every handler stays the same.
var SLACK_PICK_SEP_ = '::';
function slackOpt_(e) {
  var o = { text: { type: 'plain_text', text: String((e.text && e.text.text) || e.action_id || '').slice(0, 75), emoji: true },
            value: (String(e.action_id || '') + SLACK_PICK_SEP_ + String(e.value == null ? '' : e.value)).slice(0, 150) };
  if (e.url) o.url = e.url;
  return o;
}
function slackSoloText_(b) {
  return b && b.type === 'context' && b.elements && b.elements.length === 1 && b.elements[0].type === 'mrkdwn' ? b.elements[0].text : null;
}
/** Pure: the blocks with every actions row turned into compact controls. */
function slackCompact_(blocks) {
  if (!blocks || !blocks.length) return blocks;
  var src = JSON.parse(JSON.stringify(blocks)), out = [];
  for (var i = 0; i < src.length; i++) {
    var b = src[i];
    var els = b.type === 'actions' ? (b.elements || []) : null;
    if (!els || !els.length || els.some(function(e) { return e.type !== 'button'; })) { out.push(b); continue; }
    var prev = out[out.length - 1], label = slackSoloText_(prev);
    var freeSec = prev && prev.type === 'section' && !prev.accessory && prev.text;
    var plain = els.length >= 3 && els.every(function(e) { return !e.url && !e.style; });
    if (plain) {
      var pick = { type: 'static_select', action_id: 'vera_pick_' + (b.block_id || i), placeholder: { type: 'plain_text', text: 'Choose' }, options: els.map(slackOpt_) };
      if (label != null) out[out.length - 1] = { type: 'section', block_id: b.block_id, text: { type: 'mrkdwn', text: label }, accessory: pick };
      else out.push({ type: 'section', block_id: b.block_id, text: { type: 'mrkdwn', text: '_Pick one_' }, accessory: pick });
      if (!out[out.length - 1].block_id) delete out[out.length - 1].block_id;
      continue;
    }
    var first = els[0], rest = els.slice(1);
    if (freeSec) prev.accessory = first;
    else if (label != null) out[out.length - 1] = { type: 'section', text: { type: 'mrkdwn', text: label }, accessory: first };
    else out.push({ type: 'section', text: { type: 'mrkdwn', text: '_Options_' }, accessory: first });
    var host = out[out.length - 1];
    if (!rest.length) { if (b.block_id && !host.block_id) host.block_id = b.block_id; continue; }
    var foot = slackSoloText_(src[i + 1]);
    if (foot != null) i++;
    var more = rest.length === 1 ? rest[0]
      : { type: 'overflow', action_id: 'vera_more_' + (b.block_id || i), options: rest.slice(0, 5).map(slackOpt_) };
    var line = { type: 'section', text: { type: 'mrkdwn', text: foot != null ? foot : '_More: ' + rest.map(function(e) { return (e.text && e.text.text) || ''; }).join(' · ') + '_' }, accessory: more };
    if (b.block_id) line.block_id = b.block_id;
    out.push(line);
  }
  return out;
}
/** A dropdown or ⋯ pick → the button it stands for (action_id and value), in place. */
function slackNormalizeAction_(payload) {
  var a = payload && payload.actions && payload.actions[0];
  if (!a || !a.selected_option || a.selected_option.value == null) return payload;
  var v = String(a.selected_option.value), k = v.indexOf(SLACK_PICK_SEP_);
  if (k > 0) { a.action_id = v.slice(0, k); a.value = v.slice(k + SLACK_PICK_SEP_.length); }
  return payload;
}
/** Pure: every section's control removed (the message has been answered). */
function slackNoControls_(blocks) {
  return (blocks || []).map(function(b) {
    if (b.type !== 'section' || !b.accessory) return b;
    var c = Object.assign({}, b); delete c.accessory; return c;
  });
}

/**
 * Responds to a slash command or interaction via response_url.
 * @param {string} responseUrl
 * @param {string} text
 * @param {Array}  [blocks]
 * @param {boolean} [ephemeral] true = only visible to the user
 */
/**
 * Responds to a Block Kit button interaction via response_url.
 * Uses replace_original:true so the action buttons are replaced with the
 * confirmation text (the correct pattern for interactive components).
 * Note: response_type:'ephemeral' is only valid for slash commands, NOT
 * for button interaction callbacks — using it here causes Slack to ignore
 * the response entirely, which is why button feedback was missing.
 */
function sendSlackResponse_(responseUrl, text, blocks, replaceOriginal) {
  if (!responseUrl) return;
  var payload = {
    replace_original: replaceOriginal !== false, // default true
    text:             String(text || ''),
  };
  if (blocks) payload.blocks = slackCompact_(blocks);
  try {
    UrlFetchApp.fetch(responseUrl, {
      method:      'post',
      contentType: 'application/json; charset=utf-8',
      payload:     JSON.stringify(payload),
      muteHttpExceptions: true,
    });
  } catch (err) {
    Logger.log('Slack sendResponse_ exception: ' + err.message);
  }
}


/**
 * Publishes the App Home view for a user.
 */
function updateAppHome_(userId) {
  var token = getSlackToken_();
  if (!token || !userId) return;
  var view = buildAppHome_(userId);
  try {
    UrlFetchApp.fetch(SLACK_API + 'views.publish', {
      method:      'post',
      contentType: 'application/json; charset=utf-8',
      headers:     { Authorization: 'Bearer ' + token },
      payload:     JSON.stringify({ user_id: userId, view: view }),
      muteHttpExceptions: true,
    });
  } catch (err) {
    Logger.log('Slack updateAppHome_ exception: ' + err.message);
  }
}

// ─── NOTIFICATION HELPERS ─────────────────────────────────────────────────────

/**
 * Routes a nudge/alert to #vera-notifications.
 * For High urgency: prepends an @mention of Ahmed.
 * @param {string} text      Plain text fallback
 * @param {Array}  [blocks]  Optional Block Kit blocks
 * @param {string} [urgency] 'High' | 'Medium' | 'Low' | undefined
 */
function sendSlackNotification_(text, blocks, urgency) {
  var channelId = getSlackChannelId_('notifications');
  if (!channelId) return;

  var finalText = text;
  if (urgency === 'High') {
    var ahmedId = getSlackAhmedUserId_();
    if (ahmedId) finalText = '<@' + ahmedId + '> ' + text;
  }
  sendSlackMessage_(channelId, finalText, blocks);
}

/**
 * Posts a message to #vera-logs.
 */
function sendSlackLog_(text) {
  var channelId = getSlackChannelId_('logs');
  if (channelId) sendSlackMessage_(channelId, redactSecrets_(text));   // VERALog.js
}

/**
 * Sends to a Slack channel by *name* (e.g. 'vera-notifications') rather than
 * channel ID. Thin wrapper around sendSlackMessage_ + getSlackChannelId_.
 * Used by morningNudge, MonthlyReview, TravelDayBriefing, Reminders, Memory.
 *
 * @returns {boolean} true only if a channel ID resolved AND Slack accepted the
 *   message. Callers should check this — silently discarding it is how the
 *   getSlackChannelId_ prefix bug went unnoticed for three weeks (sendNudge_
 *   logged "sent" to #vera-logs regardless of the actual outcome).
 */
function sendSlack_(channelName, text, blocks) {
  var channelId = getSlackChannelId_(channelName);
  if (!channelId) return false;
  var result = sendSlackMessage_(channelId, text, blocks);
  return !!(result && result.ok);
}

// ─── BLOCK KIT BUILDERS ──────────────────────────────────────────────────────

/**
 * Builds a Block Kit section for a single flag with Acknowledge + Snooze buttons.
 */
function buildFlagBlocks_(flag) {
  var urgencyEmoji = flag.urgency === 'High' ? ':red_circle:' :
                     flag.urgency === 'Medium' ? ':large_yellow_circle:' : ':large_green_circle:';
  var text = urgencyEmoji + ' *' + (flag.flag || 'Flag') + '*';
  if (flag.reason) text += '\n_' + String(flag.reason).substring(0, 200) + '_';

  return [
    {
      type: 'section',
      text: { type: 'mrkdwn', text: text },
    },
    {
      type: 'actions',
      elements: [
        {
          type:      'button',
          text:      { type: 'plain_text', text: 'Acknowledge' },
          action_id: 'acknowledge_flag',
          value:     String(flag.id || flag.key || ''),
        },
        (function() {
          // Your usual snooze for this kind of flag (Learning.js), else 3 days.
          var u = typeof rlUsualSnoozeFor_ === 'function' && flag.key ? rlUsualSnoozeFor_(flag.key) : null;
          return { type: 'button', text: { type: 'plain_text', text: u ? 'Snooze: ' + u.label : 'Snooze 3 days' },
                   action_id: 'snooze_flag', value: String(flag.id || flag.key || '') + (u ? '|' + u.choice : '') };
        })(),
      ],
    },
    { type: 'divider' },
  ];
}

/**
 * Builds the full morning nudge Block Kit payload.
 * @param {Array}  flags        Active flags array
 * @param {string} capacityMode 'busy' | 'normal' | 'light'
 * @param {number} heldCount    Number of flags held from yesterday
 */
function buildMorningNudgeBlocks_(flags, capacityMode, heldCount) {
  var blocks = [];

  // Header
  var dateStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'EEEE, MMMM d');
  blocks.push({
    type: 'header',
    text: { type: 'plain_text', text: 'VERA Morning Briefing — ' + dateStr },
  });

  // Capacity ticker
  var capacityText = capacityMode === 'busy'   ? ':red_circle: Busy day — High-priority + time-sensitive only' :
                     capacityMode === 'light'  ? ':large_green_circle: Light day — surfacing all flags' :
                                                 ':large_yellow_circle: Normal day — High + Medium flags';
  blocks.push({
    type: 'context',
    elements: [{ type: 'mrkdwn', text: capacityText }],
  });

  // Held from yesterday ticker
  if (heldCount > 0) {
    blocks.push({
      type: 'context',
      elements: [{ type: 'mrkdwn', text: ':clipboard: ' + heldCount + ' flag' + (heldCount !== 1 ? 's' : '') + ' held from yesterday — shown today' }],
    });
  }

  blocks.push({ type: 'divider' });

  if (!flags || flags.length === 0) {
    blocks.push({
      type: 'section',
      text: { type: 'mrkdwn', text: ':white_check_mark: No active flags. Clean slate!' },
    });
    return blocks;
  }

  // Flags grouped by urgency
  ['High', 'Medium', 'Low'].forEach(function(urgency) {
    var group = flags.filter(function(f) { return f.urgency === urgency; });
    if (!group.length) return;
    group.forEach(function(flag) {
      buildFlagBlocks_(flag).forEach(function(b) { blocks.push(b); });
    });
  });

  return blocks;
}

/**
 * The evening check-in (docs/mockups/notifications.html, #250): one message at 8 PM in
 * #vera-chat that replaces the gym check-in and the evening mobility nudge.
 *   🌙 Evening check-in
 *   Did you move today? You logged 2 movement breaks.
 *   [🏋️ Gym] [🚶 Walk] [🧘 Stretch] [Not today]
 *   Tomorrow: Dentist at 4:30. The electric bill is still unpaid.
 * ctx: eveningContext_ (Notify.js) → {moved, extra}.
 */
function buildEveningCheckinBlocks_(ctx) {
  ctx = ctx || {};
  var n = ctx.moved || 0;
  var q = 'Did you move today?' + (n > 0 ? ' You logged ' + n + ' movement break' + (n === 1 ? '' : 's') + '.' : '');
  var blocks = [
    { type: 'section', text: { type: 'mrkdwn', text: '🌙 *Evening check-in*\n' + q } },
    { type: 'actions', block_id: 'evening_move', elements: [
      { type: 'button', text: { type: 'plain_text', text: '🏋️ Gym' },     action_id: 'evening_move_gym',     value: 'gym' },
      { type: 'button', text: { type: 'plain_text', text: '🚶 Walk' },          action_id: 'evening_move_walk',    value: 'walk' },
      { type: 'button', text: { type: 'plain_text', text: '🧘 Stretch' },       action_id: 'evening_move_stretch', value: 'stretch' },
      { type: 'button', text: { type: 'plain_text', text: 'Not today' },                  action_id: 'evening_move_none',    value: 'none' } ] },
  ];
  if (ctx.extra) blocks.push({ type: 'section', block_id: 'evening_extra', text: { type: 'mrkdwn', text: ctx.extra } });
  return blocks;
}

/** How a tapped value reads back: hours slept as "7 h" (≤5 h, 9 h+), mood as its face, energy as "4/5". */
var WELL_MOOD_ = [[1, '😞'], [3, '😐'], [4, '🙂'], [5, '😄']];
function wellShow_(metric, val) {
  if (metric === 'hours') return val <= 5 ? '≤5 h' : val >= 9 ? '9 h+' : val + ' h';
  if (metric === 'mood') { var f = WELL_MOOD_.filter(function(m) { return m[0] === Number(val); })[0]; if (f) return f[1]; }
  return val + '/5';
}

/**
 * The morning check-in (docs/mockups/notifications.html, #250), in #vera-chat:
 *   ☀️ Morning. How are you starting the day?
 *   Slept   [≤5 h] [6 h] [7 h] [8 h] [9 h+]      (only when no watch gave it)
 *   Energy  [1] [2] [3] [4] [5]
 *   Mood    [😞] [😐] [🙂] [😄]
 * Each row's label is a small line above it (not a button), and a tap replaces the label and
 * its row with "✅ Slept 7 h".
 */
function buildMorningWellnessBlocks_(sleepHours, steps) {
  var watch = [];
  if (sleepHours !== null && sleepHours !== undefined) watch.push('You slept ' + sleepHours + ' h');
  if (steps !== null && steps !== undefined) watch.push(Number(steps).toLocaleString() + ' steps yesterday');
  var blocks = [{ type: 'section', text: { type: 'mrkdwn',
    text: '☀️ *Morning.* How are you starting the day?' + (watch.length ? '\n_' + watch.join(' · ') + ' (from your watch)_' : '') } }];
  var row = function(id, label, buttons) {
    blocks.push({ type: 'context', block_id: 'wellness_lbl_' + id, elements: [{ type: 'mrkdwn', text: '*' + label + '*' }] });
    blocks.push({ type: 'actions', block_id: 'wellness_row_' + id, elements: buttons.map(function(b) {
      return { type: 'button', text: { type: 'plain_text', text: b[1] }, action_id: 'wellness_' + id + '_' + b[0], value: String(b[0]) };
    }) });
  };
  // Last night's sleep, one tap (#250): Google Fit is gone; a watch can fill it in later.
  if (sleepHours === null || sleepHours === undefined) row('hours', 'Slept', [5, 6, 7, 8, 9].map(function(n) { return [n, wellShow_('hours', n)]; }));
  row('energy', 'Energy', [1, 2, 3, 4, 5].map(function(n) { return [n, String(n)]; }));
  row('mood', 'Mood', WELL_MOOD_);
  return blocks;
}

/** Pure: the morning message after a tap: that row and its label become one "✅ Mood 🙂" line. */
function wellnessAfterTap_(blocks, metric, val) {
  var label = { energy: 'Energy', mood: 'Mood', sleep: 'Sleep quality', hours: 'Slept' }[metric] || metric;
  return (blocks || []).filter(function(b) { return b.block_id !== 'wellness_lbl_' + metric; }).map(function(b) {
    return b.block_id === 'wellness_row_' + metric
      ? { type: 'section', block_id: b.block_id, text: { type: 'mrkdwn', text: '✅ *' + label + '* ' + wellShow_(metric, val) } }
      : b;
  });
}

/**
 * Sends the morning wellness check-in to #vera-chat.
 * @param {number|null} sleepHours - From Google Fit, or null.
 * @param {number|null} steps - From Google Fit, or null.
 */
function sendMorningWellnessSlack_(sleepHours, steps) {
  var chatChannel = getSlackChannelId_('chat');
  if (!chatChannel) { Logger.log('sendMorningWellnessSlack_: no chat channel configured'); return; }

  var blocks  = buildMorningWellnessBlocks_(sleepHours, steps);
  var token   = PropertiesService.getScriptProperties().getProperty('SLACK_BOT_TOKEN') || '';
  if (!token) return;

  UrlFetchApp.fetch('https://slack.com/api/chat.postMessage', {
    method:      'post',
    contentType: 'application/json',
    headers:     { Authorization: 'Bearer ' + token },
    payload:     JSON.stringify({ channel: chatChannel, text: 'Morning check-in: slept, energy, mood', blocks: slackCompact_(blocks) }),
    muteHttpExceptions: true,
  });
}

/**
 * Builds the dynamic App Home view for a given user.
 */
function buildAppHome_(userId) {
  var userName = getSlackUserName_(userId) || 'Ahmed';
  var blocks   = [];

  blocks.push({
    type: 'header',
    text: { type: 'plain_text', text: 'VERA — ' + userName + '\'s Dashboard' },
  });
  blocks.push({ type: 'divider' });

  // Try to load live data
  try {
    var flags = getActiveFlags_();
    var high   = flags.filter(function(f) { return f.urgency === 'High'; }).length;
    var medium = flags.filter(function(f) { return f.urgency === 'Medium'; }).length;
    var low    = flags.filter(function(f) { return f.urgency === 'Low'; }).length;
    blocks.push({
      type: 'section',
      text: { type: 'mrkdwn', text: '*Active Flags*\n:red_circle: ' + high + ' High  :large_yellow_circle: ' + medium + ' Medium  :large_green_circle: ' + low + ' Low' },
    });
  } catch (e) { /* non-fatal */ }

  try {
    var tasks    = getOpenTasks();
    var overdue  = tasks.filter(function(t) { return t.isOverdue; }).length;
    var taskText = tasks.length + ' open task' + (tasks.length !== 1 ? 's' : '');
    if (overdue > 0) taskText += '  :warning: ' + overdue + ' overdue';
    blocks.push({
      type: 'section',
      text: { type: 'mrkdwn', text: '*Tasks*\n' + taskText },
    });
  } catch (e) { /* non-fatal */ }

  try {
    var pto = getPTOStats_(userName);
    if (pto && pto.remaining) {
      blocks.push({
        type: 'section',
        text: { type: 'mrkdwn', text: '*PTO*\n:palm_tree: ' + (pto.remaining.vacationDays || '—') + ' vacation days remaining' },
      });
    }
  } catch (e) { /* non-fatal */ }

  blocks.push({ type: 'divider' });
  blocks.push({
    type: 'context',
    elements: [{ type: 'mrkdwn', text: 'Chat with VERA in *#vera-chat* · Use */flags*, */tasks*, */pto* for quick lookups' }],
  });

  return {
    type:   'home',
    blocks: blocks,
  };
}

// ─── INCOMING EVENT ROUTING ──────────────────────────────────────────────────

/**
 * Entry point for Slack Events API JSON payloads.
 * Called from doPost() when body.type === 'event_callback'.
 * Returns 200 immediately; chat messages are queued for async processing.
 */
function handleSlackEvent_(body) {
  var event = body && body.event;
  if (!event) return ContentService.createTextOutput('ok');

  // Ignore messages from VERA itself (bot_id present = bot message)
  if (event.bot_id || event.subtype === 'bot_message') {
    return ContentService.createTextOutput('ok');
  }

  if (event.type === 'message' && event.channel === getSlackChannelId_('chat')) {
    // File upload (image for Smart Scheduler) or regular chat — both queued async
    queueSlackMessage_(event);
    // Issue #158: Log chat session to #vera-logs with user identity
    try {
      var slackUserId = event.user;
      var userName    = (slackUserId && getSlackUserName_(slackUserId)) || slackUserId || 'unknown';
      sendSlackLog_('\ud83d\udcac Chat \u2014 vera-chat (' + userName + ')');
    } catch (logErr) { /* non-fatal */ }
  }

  if (event.type === 'reaction_added' && event.item && event.item.channel === getSlackChannelId_('notifications')) {
    handleSlackReaction_(event);
  }

  if (event.type === 'app_home_opened') {
    try { updateAppHome_(event.user); } catch (e) { /* non-fatal */ }
  }

  return ContentService.createTextOutput('ok');
}

/**
 * Entry point for form-encoded Slack payloads (interactions + slash commands).
 * Called from doPost() when the POST body appears to be form-encoded.
 *
 * GAS does NOT reliably decode form-encoded POST bodies into e.parameter —
 * that only works for query strings. We parse e.postData.contents manually
 * as a fallback, with e.parameter as the primary attempt.
 */
function handleSlackFormPost_(e) {
  // ── Resolve the payload string ────────────────────────────────────────────
  // Try e.parameter first (works when GAS does decode the body), then fall
  // back to manually URL-decoding the raw POST body.
  var payloadStr  = (e.parameter && e.parameter.payload)  || '';
  var commandStr  = (e.parameter && e.parameter.command)  || '';

  if (!payloadStr && !commandStr && e.postData && e.postData.contents) {
    // Manually parse "key=value&key2=value2" from the raw body
    var parts = e.postData.contents.split('&');
    for (var i = 0; i < parts.length; i++) {
      var kv  = parts[i].split('=');
      var key = decodeURIComponent(kv[0] || '');
      var val = decodeURIComponent((kv.slice(1).join('=')) || '');
      if (key === 'payload') { payloadStr = val; }
      if (key === 'command') { commandStr = val; }
    }
  }

  Logger.log('handleSlackFormPost_: payloadStr length=' + payloadStr.length + ' command=' + commandStr);

  // ── Interactive components (button clicks) ────────────────────────────────
  if (payloadStr) {
    try {
      var payload = slackNormalizeAction_(JSON.parse(payloadStr));
      try { veraStateProps_('SLACK').setProperty('SLACK_LAST_INTERACT',
        new Date().toISOString() + ' actionId=' + (payload.actions && payload.actions[0] && payload.actions[0].action_id || '?'));
      } catch(te) {}
      // Synchronous handler: does data writes + POSTs to response_url in-process.
      // Total wall-clock time ~1–2 s, well within Slack's 3-second deadline.
      handleSlackInteractionSync_(payload);
    } catch (err) {
      Logger.log('Slack interaction parse error: ' + err.message + ' | raw=' + payloadStr.substring(0, 200));
    }
    return ContentService.createTextOutput('');
  }

  // ── Slash commands ────────────────────────────────────────────────────────
  if (commandStr) {
    // Rebuild a parameter map from the decoded body if e.parameter is incomplete
    var params = e.parameter || {};
    if (!params.command) params.command = commandStr;
    return handleSlashCommand_(params);
  }

  Logger.log('handleSlackFormPost_: no payload or command found in body');
  return ContentService.createTextOutput('ok');
}

// ─── ASYNC CHAT QUEUE ────────────────────────────────────────────────────────

/**
 * Queues a Slack message event in CacheService and fires a one-shot trigger
 * to process it. This lets doPost() return 200 in <1s while Claude runs async.
 */
function queueSlackMessage_(event) {
  try {
    var sc  = CacheService.getScriptCache();
    var qId = 'SLK_' + (event.ts || Date.now()).replace('.', '_');
    sc.put(qId, JSON.stringify(event), 180);
    var existing = sc.get('SLK_Q_IDS') || '';
    sc.put('SLK_Q_IDS', existing ? existing + ',' + qId : qId, 180);

    ScriptApp.getProjectTriggers().forEach(function(t) {
      if (t.getHandlerFunction() === 'processSlackQueue_') ScriptApp.deleteTrigger(t);
    });
    ScriptApp.newTrigger('processSlackQueue_').timeBased().after(200).create();
  } catch (err) {
    Logger.log('queueSlackMessage_ error: ' + err.message);
    // Fallback: process synchronously
    try { processSlackMessage_(event); } catch (e2) { Logger.log('Sync fallback error: ' + e2.message); }
  }
}

/**
 * Processes all queued Slack messages. Called by the one-shot trigger.
 */
function processSlackQueue_() {
  var sc  = CacheService.getScriptCache();
  var ids = sc.get('SLK_Q_IDS');
  if (!ids) return;

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) {
    Logger.log('processSlackQueue_: could not acquire lock');
    return;
  }

  try {
    sc.remove('SLK_Q_IDS');
    ids.split(',').forEach(function(qId) {
      var json = sc.get(qId);
      if (!json) return;
      sc.remove(qId);
      try {
        processSlackMessage_(JSON.parse(json));
      } catch (err) {
        Logger.log('processSlackQueue_ error for ' + qId + ': ' + err.message);
      }
    });
  } finally {
    lock.releaseLock();
  }
}

/**
 * Processes a single chat message from #vera-chat.
 * Identifies the user, calls the VERA chat pipeline, replies in channel.
 */
function processSlackMessage_(event) {
  var userId  = event.user;
  var text    = (event.text || '').trim();
  var channel = event.channel;

  // Check allowlist
  var allowed = getSlackAllowedUserIds_();
  if (allowed.length && allowed.indexOf(userId) === -1) {
    Logger.log('Slack: blocked user ' + userId);
    return;
  }

  // ── File upload — route by type ──────────────────────────────────────────
  if (event.files && event.files.length > 0) {
    var fileType = (event.files[0].mimetype || '').split('/')[0];
    if (fileType === 'audio') {
      processSlackVoiceMessage_(event);
    } else {
      processSlackSchedulerPhoto_(event);
    }
    return;
  }

  if (!text) return;

  // ── Pending scheduler confirmation (user replied "1", "2", "skip") ──────
  var cache      = CacheService.getScriptCache();
  var pendingKey = SCHEDULER_PENDING_KEY_PREFIX + userId;
  if (cache.get(pendingKey)) {
    var schedulerReply = handleSchedulerReply_(text, userId);
    sendSlackMessage_(channel, schedulerReply);
    return;
  }

  var userName = getSlackUserName_(userId) || 'Ahmed';

  // ── Regular chat → Claude ────────────────────────────────────────────────
  var thinkingResult = sendSlackMessage_(channel, 'Thinking\u2026');
  var thinkingTs     = thinkingResult && thinkingResult.ts;

  try {
    var sessionKey = 'slack_' + userId;
    var result     = processChat_(text, sessionKey);
    var reply      = (result && result.reply) ? result.reply : 'Sorry, something went wrong.';
    if (result && result.noAi) reply = slackNoAiReply_(result);   // #260 phase 3: answered without AI

    if (thinkingTs) deleteSlackMessage_(channel, thinkingTs);
    sendSlackMessage_(channel, reply);
  } catch (err) {
    Logger.log('processSlackMessage_ error: ' + err.message);
    if (thinkingTs) deleteSlackMessage_(channel, thinkingTs);
    sendSlackMessage_(channel, 'Sorry, something went wrong: ' + err.message);
  }
}

/**
 * Deletes a Slack message (used to remove the "Thinking..." placeholder).
 */
function deleteSlackMessage_(channelId, ts) {
  try {
    UrlFetchApp.fetch(SLACK_API + 'chat.delete', {
      method:      'post',
      contentType: 'application/json; charset=utf-8',
      headers:     { Authorization: 'Bearer ' + getSlackToken_() },
      payload:     JSON.stringify({ channel: channelId, ts: ts }),
      muteHttpExceptions: true,
    });
  } catch (e) { /* non-fatal */ }
}

// ─── REACTION HANDLING ───────────────────────────────────────────────────────

/**
 * Handles emoji reactions on #vera-notifications messages.
 * ✅ = acknowledge flag, 💤 = snooze 3 days, 🔕 = resolve flag.
 */
function handleSlackReaction_(event) {
  var reaction = event.reaction;
  var msgTs    = event.item && event.item.ts;
  if (!msgTs) return;

  // Look up which flag this message corresponds to
  var sc     = CacheService.getScriptCache();
  var flagId = sc.get('SLK_MSG_FLAG_' + msgTs);
  if (!flagId) return;

  try {
    if (reaction === 'white_check_mark') {
      webAcknowledge_(flagId);
      Logger.log('Slack reaction: acknowledged flag ' + flagId);
    } else if (reaction === 'zzz') {
      webSnooze_(flagId, 3);
      Logger.log('Slack reaction: snoozed flag ' + flagId);
    } else if (reaction === 'no_bell') {
      webResolve_(flagId);
      Logger.log('Slack reaction: resolved flag ' + flagId);
    }
  } catch (err) {
    Logger.log('handleSlackReaction_ error: ' + err.message);
  }
}

// ─── INTERACTION HANDLING ────────────────────────────────────────────────────

/**
 * Handles Block Kit button clicks synchronously:
 *   1. Writes data (sheet writes, secondary Slack messages)
 *   2. POSTs to payload.response_url to update the original message
 * Total wall-clock time is ~1–2 s, within Slack's 3-second deadline.
 */
function handleSlackInteractionSync_(payload) {
  if (!payload || !payload.actions || !payload.actions.length) return;
  var action   = payload.actions[0];
  var actionId = action.action_id || '';
  // A tap on a TEST message (System › Checks › Tests, TestsPage.js): noted for the page, nothing logged.
  if (actionId.indexOf('test__') === 0) { if (typeof trSlackTestTap_ === 'function') trSlackTestTap_(payload); return; }
  var value    = action.value;
  var userId   = payload.user && payload.user.id;
  var isWellness = actionId.indexOf('wellness_') === 0 && actionId.indexOf('wellness_label_') !== 0;

  var ackText = '';
  var updatedBlocks = null;

  try {
    if (actionId === 'acknowledge_flag') {
      webAcknowledge_(value);
      ackText = ':white_check_mark: Flag acknowledged.';

    } else if (actionId === 'snooze_flag') {
      // "F12|monday": your usual snooze for this kind (Learning.js); a bare id is 3 days.
      var sv = String(value || '').split('|'), sUntil = sv[1] && typeof rlSnoozeUntil_ === 'function' ? rlSnoozeUntil_(sv[1], ftToday_()) : '';
      webSnooze_(sv[0], sUntil ? null : 3, sUntil || undefined);
      ackText = sUntil ? ':zzz: Snoozed: ' + rlSnoozeLabel_(sv[1]) + ' (' + sUntil + ').' : ':zzz: Snoozed for 3 days.';

    } else if (EVENING_MOVE_IDS_[actionId]) {
      // The evening check-in's answer (Gym / Walk / Stretch / Not today), logged to Fitness;
      // the old Yes / Walked / No ids still work on messages sent before this.
      var kind = EVENING_MOVE_IDS_[actionId];
      ackText = eveningMoveLog_(kind);
      updatedBlocks = eveningAfterTap_((payload.message && payload.message.blocks) || [], ackText);

    } else if (actionId === 'act_remind') {
      // "Remind me at 11 AM" on a #vera-act-now post (Notify.js): remembered, then the button
      // gives way to a line saying when.
      ackText = actRemindTap_(payload);
      updatedBlocks = actRemindAfterTap_((payload.message && payload.message.blocks) || [], ackText);

    } else if (actionId === 'workday_office' || actionId === 'workday_home') {
      // The 7:30 office-or-home question (WorkDays.js): confirms the day and fixes its calendar event.
      ackText = wdTap_(actionId === 'workday_office' ? 'office' : 'home', value);

    } else if (actionId === 'vote_done' || actionId === 'vote_later') {
      // Voting (#305): ✓ Voted ends the election's reminders; "Remind me at 5 PM" asks again then.
      ackText = vtTap_(actionId === 'vote_done' ? 'done' : 'later', value);
      updatedBlocks = vtAfterTap_((payload.message && payload.message.blocks) || [], ackText);

    } else if (actionId === 'move_done' || actionId === 'move_skip') {
      ackText = moveTap_(actionId === 'move_done' ? 'done' : 'skip');
      updatedBlocks = moveAfterTap_((payload.message && payload.message.blocks) || [], ackText);

    } else if (actionId === 'mark_bill_paid') {
      webMarkBillPaid_(value);
      ackText = ':white_check_mark: Bill marked as paid.';

    } else if (isWellness) {
      var parts  = actionId.split('_');
      var metric = parts[1] || '';
      var val    = parseFloat(parts[2]);
      var canon  = { energy: 'energy', mood: 'mood', sleep: 'sleep_quality', hours: 'sleep_hours' }[metric] || metric;
      var label  = { energy: 'Energy', mood: 'Mood', sleep: 'Sleep quality', hours: 'Slept' }[metric] || metric;
      if (!isNaN(val) && canon) {
        try { logWellness_('Ahmed', canon, val, 'manual'); }
        catch (e) { Logger.log('wellness log: ' + e.message); }
      }
      ackText = '\u2705 ' + label + ' ' + wellShow_(metric, val);
      if (typeof rlNoteCheckinAnswer_ === 'function') rlNoteCheckinAnswer_(new Date());   // how long the check-in waited (Learning.js)
      var newBlocks = wellnessAfterTap_((payload.message && payload.message.blocks) || [], metric, val);
      if (newBlocks.length) updatedBlocks = newBlocks;
    }
  } catch (err) {
    Logger.log('handleSlackInteractionSync_ error: ' + err.message);
  }

  // Update the original Slack message via response_url
  if (ackText && payload.response_url) {
    var msg = { replace_original: true, text: ackText };
    if (updatedBlocks) msg.blocks = updatedBlocks;
    try {
      var r = UrlFetchApp.fetch(payload.response_url, {
        method:             'post',
        contentType:        'application/json; charset=utf-8',
        payload:            JSON.stringify(msg),
        muteHttpExceptions: true,
      });
      try { veraStateProps_('SLACK').setProperty('SLACK_LAST_UPDATE',
        new Date().toISOString() + ' response_url=' + r.getResponseCode() + ' ' + r.getContentText().substring(0, 60)); } catch(te) {}
    } catch (e) {
      Logger.log('handleSlackInteractionSync_ response_url error: ' + e.message);
    }
  }

  try { veraStateProps_('SLACK').setProperty('SLACK_LAST_PROCESSED',
    new Date().toISOString() + ' actionId=' + actionId); } catch(te) {}
}

/**
 * Legacy async handler — kept for backward compat. Not called by current flow.
 */
function handleSlackInteraction_(payload) {
  if (!payload || !payload.actions || !payload.actions.length) return null;

  var action   = payload.actions[0];
  var actionId = action.action_id || '';

  // ── Build ack text (pure in-memory, no I/O) ─────────────────────────────
  var ackText = '';
  if      (actionId === 'acknowledge_flag')    ackText = ':white_check_mark: Flag acknowledged.';
  else if (actionId === 'snooze_flag')         ackText = ':zzz: Snoozed for 3 days.';
  else if (actionId === 'evening_checkin_yes') ackText = ':white_check_mark: Got it — logged! What did you do? _(Reply in #vera-chat)_';
  else if (actionId === 'evening_checkin_walk')ackText = ':walking: Walking counts! Logged as movement for today.';
  else if (actionId === 'evening_checkin_no')  ackText = ':ok_hand: No worries — logged as skipped.';
  else if (actionId === 'mark_bill_paid')      ackText = ':white_check_mark: Bill marked as paid.';
  else if (actionId.indexOf('wellness_') === 0 && actionId.indexOf('wellness_label_') !== 0) {
    var wParts  = actionId.split('_'); // ['wellness', metric, rating]
    var wMetric = wParts[1] || '';
    var wVal    = wParts[2] || '';
    var wLabel  = { energy: 'Energy', mood: 'Mood', sleep: 'Sleep quality', hours: 'Sleep' }[wMetric] || wMetric;
    ackText = ':white_check_mark: ' + wLabel + ' logged as *' + wellShow_(wMetric, wVal) + '*.';
  }

  // ── Build response payload (in-memory, for wellness also mutates blocks) ─
  var isWellnessAction = actionId.indexOf('wellness_') === 0 && actionId.indexOf('wellness_label_') !== 0;
  var responsePayload = null;
  if (isWellnessAction && ackText) {
    var wbParts  = actionId.split('_');
    var wbMetric = wbParts[1] || '';
    var wbVal    = parseFloat(wbParts[2]);
    var wbLabel  = { energy: 'Energy', mood: 'Mood', sleep: 'Sleep quality', hours: 'Sleep' }[wbMetric] || wbMetric;
    var curBlocks = (payload.message && payload.message.blocks) || [];
    var ackBlocks = curBlocks.map(function(b) {
      if (b.block_id === 'wellness_row_' + wbMetric) {
        return { type: 'section', block_id: b.block_id,
                 text: { type: 'mrkdwn', text: ':white_check_mark: *' + wbLabel + '*  ' + wellShow_(wbMetric, wbVal) + ' logged' } };
      }
      return b;
    });
    responsePayload = { replace_original: true, text: ackText };
    if (ackBlocks.length) responsePayload.blocks = ackBlocks;
  } else if (ackText) {
    responsePayload = { replace_original: true, text: ackText };
  }

  // ── Defer sheet writes + secondary messages to async trigger ─────────────
  queueInteraction_(payload);

  return responsePayload; // returned in < 500ms — HTTP body sent to Slack immediately
}

/**
 * Stores the interaction payload in CacheService and fires a one-shot trigger
 * (~200ms delay) so the sheet writes happen outside the HTTP request window.
 */
function queueInteraction_(payload) {
  try {
    var sc  = CacheService.getScriptCache();
    var qId = 'INT_' + Date.now();
    sc.put(qId, JSON.stringify(payload), 120);
    var existing = sc.get('INT_Q_IDS') || '';
    sc.put('INT_Q_IDS', existing ? existing + ',' + qId : qId, 120);

    ScriptApp.getProjectTriggers().forEach(function(t) {
      if (t.getHandlerFunction() === 'processInteractionQueue_') ScriptApp.deleteTrigger(t);
    });
    ScriptApp.newTrigger('processInteractionQueue_').timeBased().after(200).create();
    try { veraStateProps_('SLACK').setProperty('SLACK_LAST_QUEUED', new Date().toISOString() + ' qId=' + qId); } catch(te) {}
  } catch (err) {
    Logger.log('queueInteraction_ error: ' + err.message);
    // Fallback: process synchronously rather than silently dropping the action
    try { processInteraction_(payload); } catch (e2) { Logger.log('processInteraction_ sync fallback: ' + e2.message); }
  }
}

/**
 * Processes all queued Slack interactions. Called by the one-shot trigger.
 */
function processInteractionQueue_() {
  var sc  = CacheService.getScriptCache();
  var ids = sc.get('INT_Q_IDS');
  if (!ids) return;

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) { Logger.log('processInteractionQueue_: lock timeout'); return; }
  try {
    sc.remove('INT_Q_IDS');
    ids.split(',').forEach(function(qId) {
      var json = sc.get(qId);
      if (!json) return;
      sc.remove(qId);
      try { processInteraction_(JSON.parse(json)); }
      catch (err) { Logger.log('processInteractionQueue_ error for ' + qId + ': ' + err.message); }
    });
  } finally {
    lock.releaseLock();
  }
}

/**
 * Executes the actual sheet writes and secondary Slack messages for a button click.
 * Called asynchronously via processInteractionQueue_ (one-shot trigger).
 */
function processInteraction_(payload) {
  var action   = payload.actions[0];
  var actionId = action.action_id || '';
  var value    = action.value;
  var userId   = payload.user && payload.user.id;

  var isWellnessAction = actionId.indexOf('wellness_') === 0 && actionId.indexOf('wellness_label_') !== 0;
  try { veraStateProps_('SLACK').setProperty('SLACK_LAST_PROCESSED', new Date().toISOString() + ' actionId=' + actionId); } catch(te) {}

  var ackText = '';
  var updatedBlocks = null;

  try {
    if (actionId === 'acknowledge_flag') {
      webAcknowledge_(value);
      ackText = ':white_check_mark: Flag acknowledged.';

    } else if (actionId === 'snooze_flag') {
      webSnooze_(value, 3);
      ackText = ':zzz: Snoozed for 3 days.';

    } else if (actionId === 'evening_checkin_yes') {
      try { webGymAttendLatest_('Yes'); } catch (gErr) { Logger.log('evening_checkin_yes gym log error: ' + gErr.message); }
      var chatChannel = getSlackChannelId_('chat');
      var userName    = getSlackUserName_(userId) || 'Ahmed';
      sendSlackMessage_(chatChannel, ':muscle: Nice work, ' + userName + '! What did you do? _(e.g. 30 min run, yoga, weights)_');
      var logsChannel = getSlackChannelId_('logs');
      if (logsChannel) sendSlackMessage_(logsChannel, ':person_in_lotus_position: Evening check-in — ' + userName + ' *got movement* (logged as attended)');
      ackText = ':white_check_mark: Got it — logged! What did you do? _(Reply in #vera-chat)_';

    } else if (actionId === 'evening_checkin_walk') {
      try { webGymAttendLatest_('Yes'); } catch (gErr) { Logger.log('evening_checkin_walk gym log error: ' + gErr.message); }
      var logsChannel = getSlackChannelId_('logs');
      var userName    = getSlackUserName_(userId) || 'Ahmed';
      if (logsChannel) sendSlackMessage_(logsChannel, ':person_in_lotus_position: Evening check-in — ' + userName + ' *walked* (logged as attended)');
      ackText = ':walking: Walking counts! Logged as movement for today.';

    } else if (actionId === 'evening_checkin_no') {
      try { webGymAttendLatest_('No'); } catch (gErr) { Logger.log('evening_checkin_no gym log error: ' + gErr.message); }
      var logsChannel = getSlackChannelId_('logs');
      var userName    = getSlackUserName_(userId) || 'Ahmed';
      if (logsChannel) sendSlackMessage_(logsChannel, ':person_in_lotus_position: Evening check-in — ' + userName + ' *skipped* movement today');
      ackText = ':ok_hand: No worries — logged as skipped.';

    } else if (actionId === 'mark_bill_paid') {
      webMarkBillPaid_(value);
      ackText = ':white_check_mark: Bill marked as paid.';

    } else if (isWellnessAction) {
      var wParts      = actionId.split('_');
      var wMetric     = wParts[1] || '';
      var wVal        = parseFloat(wParts[2]);
      var wMetricMap  = { energy: 'energy', mood: 'mood', sleep: 'sleep_quality', hours: 'sleep_hours' };
      var canonMetric = wMetricMap[wMetric] || wMetric;
      var wLabel      = { energy: 'Energy', mood: 'Mood', sleep: 'Sleep quality', hours: 'Sleep' }[wMetric] || wMetric;
      if (!isNaN(wVal) && canonMetric) {
        try { logWellness_('Ahmed', canonMetric, wVal, 'manual'); }
        catch (wErr) { Logger.log('wellness log error: ' + wErr.message); }
      }
      ackText = ':white_check_mark: ' + wLabel + ' logged as *' + wellShow_(wMetric, wVal) + '*.';
      // Replace the button row with a confirmation line
      var curBlocks = (payload.message && payload.message.blocks) || [];
      var newBlocks = curBlocks.map(function(b) {
        if (b.block_id === 'wellness_row_' + wMetric) {
          return { type: 'section', block_id: b.block_id,
                   text: { type: 'mrkdwn', text: ':white_check_mark: *' + wLabel + '*  ' + wellShow_(wMetric, wVal) + ' logged' } };
        }
        return b;
      });
      if (newBlocks.length) updatedBlocks = newBlocks;
    }
  } catch (err) {
    Logger.log('processInteraction_ error: ' + err.message);
  }

  // Update the original Slack message
  if (ackText) {
    var updateMsg = { replace_original: true, text: ackText };
    if (updatedBlocks) updateMsg.blocks = updatedBlocks;

    var updateResult = 'no_method';

    // Method 1: response_url (Slack's designed mechanism — no bot scope needed, works in any channel)
    var responseUrl = payload.response_url;
    if (responseUrl) {
      try {
        var urlResp = UrlFetchApp.fetch(responseUrl, {
          method:             'post',
          contentType:        'application/json; charset=utf-8',
          payload:            JSON.stringify(updateMsg),
          muteHttpExceptions: true,
        });
        updateResult = 'responseUrl=' + urlResp.getResponseCode() + ' ' + urlResp.getContentText().substring(0, 80);
      } catch (urlErr) {
        updateResult = 'responseUrl_err=' + urlErr.message.substring(0, 80);
        Logger.log('response_url error: ' + urlErr.message);
      }
    } else {
      // Method 2: chat.update API (fallback when response_url absent)
      var msgTs     = payload.message && payload.message.ts;
      var channelId = (payload.channel && payload.channel.id) ||
                      (payload.container && payload.container.channel_id);
      if (msgTs && channelId) {
        var apiPayload = { channel: channelId, ts: msgTs, text: ackText };
        if (updatedBlocks) apiPayload.blocks = updatedBlocks;
        try {
          var apiResp = UrlFetchApp.fetch(SLACK_API + 'chat.update', {
            method:             'post',
            contentType:        'application/json; charset=utf-8',
            headers:            { Authorization: 'Bearer ' + getSlackToken_() },
            payload:            JSON.stringify(apiPayload),
            muteHttpExceptions: true,
          });
          updateResult = 'chatUpdate=' + apiResp.getResponseCode() + ' ' + apiResp.getContentText().substring(0, 80);
        } catch (updErr) {
          updateResult = 'chatUpdate_err=' + updErr.message.substring(0, 80);
          Logger.log('chat.update error: ' + updErr.message);
        }
      } else {
        updateResult = 'no_ts_or_channel ts=' + msgTs + ' ch=' + channelId;
        Logger.log('processInteraction_: ' + updateResult);
      }
    }

    try { veraStateProps_('SLACK').setProperty('SLACK_LAST_UPDATE',
      new Date().toISOString() + ' ' + updateResult); } catch(te) {}
  }
}

// ─── SLASH COMMANDS ──────────────────────────────────────────────────────────

/**
 * Handles Slack slash commands. Returns a TextOutput response.
 */
function handleSlashCommand_(params) {
  var command     = params.command;
  var responseUrl = params.response_url;
  var userId      = params.user_id;

  // Check allowlist
  var allowed = getSlackAllowedUserIds_();
  if (allowed.length && allowed.indexOf(userId) === -1) {
    return ContentService.createTextOutput(JSON.stringify({
      response_type: 'ephemeral',
      text: 'You are not authorised to use VERA.',
    })).setMimeType(ContentService.MimeType.JSON);
  }

  try {
    var replyText = '';

    if (command === '/flags') {
      var flags  = getActiveFlags_();
      var active = flags.filter(function(f) { return !f.resolved && !f.acknowledged; });
      if (!active.length) {
        replyText = ':white_check_mark: No active flags.';
      } else {
        var high = active.filter(function(f) { return f.urgency === 'High'; });
        var med  = active.filter(function(f) { return f.urgency === 'Medium'; });
        var low  = active.filter(function(f) { return f.urgency === 'Low'; });
        replyText = ':triangular_flag_on_post: *Active Flags*\n';
        if (high.length) replyText += ':red_circle: ' + high.length + ' High\n';
        if (med.length)  replyText += ':large_yellow_circle: ' + med.length + ' Medium\n';
        if (low.length)  replyText += ':large_green_circle: ' + low.length + ' Low\n';
        replyText += '\nTop: ' + (active[0].flag || '');
      }

    } else if (command === '/tasks') {
      var tasks   = getOpenTasks();
      var overdue = tasks.filter(function(t) { return t.isOverdue; });
      replyText = ':pencil: *Tasks*\n' + tasks.length + ' open' +
                  (overdue.length ? '  :warning: ' + overdue.length + ' overdue' : '') +
                  (tasks[0] ? '\nNext: ' + tasks[0].task : '');

    } else if (command === '/pto') {
      try {
        var ptoData = getPTODataForSlack_();
        replyText = ':palm_tree: *PTO*\n' + ptoData;
      } catch (e) {
        replyText = ':palm_tree: PTO data not available — try refreshing.';
      }

    } else if (command === '/status') {
      replyText = ':robot_face: *VERA Status*\n' +
                  'Last nightly run: ' + (PropertiesService.getScriptProperties().getProperty('LAST_NIGHTLY_RUN') || 'unknown') + '\n' +
                  'Active flags: ' + getActiveFlags_().filter(function(f) { return !f.resolved; }).length;

    } else if (command === '/busy') {
      var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
      veraStateProps_('CAPACITY_OVERRIDE').setProperties({
        capacity_override_mode: 'busy',
        capacity_override_date: today,
      });
      replyText = ':red_circle: Busy day mode set — VERA will surface High-priority + time-sensitive only.';

    } else if (command === '/light') {
      var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
      veraStateProps_('CAPACITY_OVERRIDE').setProperties({
        capacity_override_mode: 'light',
        capacity_override_date: today,
      });
      replyText = ':large_green_circle: Light day mode set — VERA will surface all flags.';

    } else {
      replyText = 'Unknown command. Available: /flags /tasks /pto /status /busy /light';
    }

    // Respond via response_url for deferred response
    if (responseUrl) {
      sendSlackResponse_(responseUrl, replyText, null, true);
      return ContentService.createTextOutput('');
    }

    return ContentService.createTextOutput(JSON.stringify({
      response_type: 'ephemeral',
      text:          replyText,
    })).setMimeType(ContentService.MimeType.JSON);

  } catch (err) {
    Logger.log('handleSlashCommand_ error: ' + err.message);
    return ContentService.createTextOutput(JSON.stringify({
      response_type: 'ephemeral',
      text:          'Error: ' + err.message,
    })).setMimeType(ContentService.MimeType.JSON);
  }
}

// ─── PTO HELPER FOR SLASH COMMAND ────────────────────────────────────────────

function getPTODataForSlack_() {
  var ss    = getSpreadsheet();
  var sheet = ss.getSheetByName(TABS.PTO);
  if (!sheet) return 'PTO sheet not found.';
  var data = sheet.getDataRange().getValues();
  // Find Ahmed and Victoria remaining vacation days
  var lines = [];
  data.forEach(function(row) {
    if (row[0] && row[1] !== undefined) {
      lines.push(row[0] + ': ' + row[1] + ' days remaining');
    }
  });
  return lines.slice(0, 4).join('\n') || 'No PTO data found.';
}

// ─── MORNING NUDGE VIA SLACK ─────────────────────────────────────────────────

/**
 * Posts the morning nudge to #vera-notifications as Block Kit embeds.
 * Called from morningNudge() in Code.js when Slack is configured.
 * @param {Array}  flags        Active flags to surface
 * @param {string} capacityMode 'busy' | 'normal' | 'light'
 * @param {number} heldCount    Flags held from yesterday
 */
function sendMorningNudgeSlack_(flags, capacityMode, heldCount) {
  var channelId = getSlackChannelId_('notifications');
  if (!channelId) return;

  var blocks = buildMorningNudgeBlocks_(flags, capacityMode, heldCount);
  var result = sendSlackMessage_(channelId, 'VERA Morning Briefing', blocks);

  // Cache msg ts → flag id mapping for reaction handling
  if (result && result.ok && result.ts) {
    var sc = CacheService.getScriptCache();
    // Store ts for each flag so reactions can look up flag IDs
    // (For morning nudge, store a generic key)
    sc.put('SLK_MORNING_TS', result.ts, 86400);
  }

  // Pin the morning nudge; unpin yesterday's
  pinSlackMessage_(channelId, result && result.ts);
}

/**
 * Pins a message and unpins the previous morning nudge.
 */
function pinSlackMessage_(channelId, ts) {
  if (!ts || !channelId) return;
  var token = getSlackToken_();
  try {
    // Unpin previous
    var prevTs = veraStateProps_('SLACK').getProperty('SLACK_PINNED_MORNING_TS');
    if (prevTs) {
      UrlFetchApp.fetch(SLACK_API + 'pins.remove', {
        method:      'post',
        contentType: 'application/json; charset=utf-8',
        headers:     { Authorization: 'Bearer ' + token },
        payload:     JSON.stringify({ channel: channelId, timestamp: prevTs }),
        muteHttpExceptions: true,
      });
    }
    // Pin new
    UrlFetchApp.fetch(SLACK_API + 'pins.add', {
      method:      'post',
      contentType: 'application/json; charset=utf-8',
      headers:     { Authorization: 'Bearer ' + token },
      payload:     JSON.stringify({ channel: channelId, timestamp: ts }),
      muteHttpExceptions: true,
    });
    veraStateProps_('SLACK').setProperty('SLACK_PINNED_MORNING_TS', ts);
  } catch (err) {
    Logger.log('pinSlackMessage_ error: ' + err.message);
  }
}

// ─── EVENING CHECK-IN ────────────────────────────────────────────────────────

/**
 * Posts the evening check-in to #vera-chat with Yes/No buttons.
 * Called from checkEveningMobility_() in Reminders.js.
 */
function sendEveningCheckinSlack_(ctx) {
  var channelId = getSlackChannelId_('chat');
  if (!channelId) return;
  var blocks = buildEveningCheckinBlocks_(ctx);
  sendSlackMessage_(channelId, 'Evening check-in: did you move today?', blocks);
}

/** The evening buttons → what they log. The old ids are on check-ins sent before Nov 19. */
var EVENING_MOVE_IDS_ = { evening_move_gym: 'gym', evening_move_walk: 'walk', evening_move_stretch: 'stretch', evening_move_none: 'none',
  evening_checkin_yes: 'gym', evening_checkin_walk: 'walk', evening_checkin_no: 'none' };

/** Pure: the evening message after a tap: the question stays, the buttons become the answer. */
function eveningAfterTap_(blocks, reply) {
  return slackNoControls_(blocks).map(function(b) {
    return b.block_id === 'evening_move' || (b.type === 'actions' && !b.block_id) ? { type: 'section', block_id: 'evening_move', text: { type: 'mrkdwn', text: reply } } : b;
  });
}
/** Pure: the movement message after a tap: the buttons become the reply. */
function vtAfterTap_(blocks, reply) {
  return slackNoControls_(blocks).map(function(b) {
    return b.block_id === 'vote_row' ? { type: 'section', block_id: 'vote_row', text: { type: 'mrkdwn', text: reply } } : b;
  });
}
function moveAfterTap_(blocks, reply) {
  return slackNoControls_(blocks).map(function(b) {
    return b.block_id === 'move_row' ? { type: 'section', block_id: 'move_row', text: { type: 'mrkdwn', text: reply } } : b;
  });
}

// ─── VOICE MESSAGE — transcription via Slack's built-in transcript ───────────

/**
 * Handles an audio/voice message in #vera-chat.
 * Polls Slack's files.info for the built-in transcription (async, may take ~10s),
 * then routes the transcribed text into the normal VERA chat pipeline.
 */
function processSlackVoiceMessage_(event) {
  var channel  = event.channel;
  var userId   = event.user;
  var file     = event.files[0];

  var thinkingResult = sendSlackMessage_(channel, '\uD83C\uDFA4 Transcribing\u2026');
  var thinkingTs     = thinkingResult && thinkingResult.ts;

  try {
    var token      = getSlackToken_();
    var transcript = '';
    var txStatus   = 'unknown';

    // Poll files.info up to 5 times (total ~20s) waiting for Slack to finish
    for (var attempt = 0; attempt < 5; attempt++) {
      if (attempt > 0) Utilities.sleep(4000);

      var infoResp = UrlFetchApp.fetch(SLACK_API + 'files.info?file=' + encodeURIComponent(file.id), {
        headers:            { Authorization: 'Bearer ' + token },
        muteHttpExceptions: true,
      });
      var infoData = JSON.parse(infoResp.getContentText());
      var f        = (infoData && infoData.ok) ? infoData.file : null;

      if (!f) {
        Logger.log('processSlackVoiceMessage_: files.info failed — ' + JSON.stringify(infoData));
        break;
      }

      // Log what Slack returned so we can diagnose issues
      txStatus = (f.transcription && f.transcription.status) || 'no_transcription_field';
      Logger.log('processSlackVoiceMessage_ attempt ' + (attempt + 1) +
                 ' | status=' + txStatus +
                 ' | has_vtt=' + !!f.vtt +
                 ' | has_preview=' + !!f.preview);

      // Extract transcript from whichever field is available
      if (f.preview) {
        transcript = f.preview.trim();
      } else if (f.vtt) {
        transcript = f.vtt
          .replace(/WEBVTT[\s\S]*?\n\n/, '')
          .replace(/\d{2}:\d{2}:\d{2}\.\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}\.\d{3}\n?/g, '')
          .replace(/<[^>]+>/g, '')
          .trim();
      }

      if (transcript) break;

      // If status is 'failed' or there's no transcription object at all, stop polling
      if (txStatus === 'failed' || txStatus === 'no_transcription_field') break;
      // status === 'processing' → keep polling
    }

    if (!transcript) {
      if (thinkingTs) deleteSlackMessage_(channel, thinkingTs);
      var msg = txStatus === 'failed' || txStatus === 'no_transcription_field'
        ? '\uD83C\uDFA4 Slack couldn\u2019t transcribe this voice message (transcription may not be ' +
          'enabled on your plan, or the audio was unclear). Please type your message instead.'
        : '\uD83C\uDFA4 The transcription is still processing after multiple retries. ' +
          'Try resending in a moment, or just type your message.';
      sendSlackMessage_(channel, msg);
      return;
    }

    // Route transcribed text through normal VERA chat pipeline
    var sessionKey = 'slack_' + userId;
    var result     = processChat_(transcript, sessionKey);
    var reply      = (result && result.reply) ? result.reply : 'Sorry, something went wrong.';
    if (result && result.noAi) reply = slackNoAiReply_(result);   // #260 phase 3: answered without AI

    if (thinkingTs) deleteSlackMessage_(channel, thinkingTs);
    sendSlackMessage_(channel, '\uD83C\uDFA4 _\u201c' + transcript + '\u201d_\n\n' + reply);

  } catch (err) {
    Logger.log('processSlackVoiceMessage_ error: ' + err.message);
    if (thinkingTs) deleteSlackMessage_(channel, thinkingTs);
    sendSlackMessage_(channel, 'Sorry, something went wrong with your voice message: ' + err.message);
  }
}

// ─── SMART SCHEDULER — Slack image intake ────────────────────────────────────

/**
 * Downloads a Slack private file URL using the bot token.
 * Requires files:read scope.
 * @param  {string} url  url_private_download from the Slack files object
 * @returns {Byte[]|null}
 */
function downloadSlackFile_(url) {
  var token = getSlackToken_();
  try {
    var resp = UrlFetchApp.fetch(url, {
      headers:            { Authorization: 'Bearer ' + token },
      muteHttpExceptions: true,
    });
    if (resp.getResponseCode() !== 200) {
      Logger.log('downloadSlackFile_: failed (' + resp.getResponseCode() + ')');
      return null;
    }
    return resp.getContent();
  } catch (err) {
    Logger.log('downloadSlackFile_ exception: ' + err.message);
    return null;
  }
}

/**
 * Handles an image uploaded to #vera-chat.
 * Downloads → Claude vision → prompts user for calendar choice.
 * @param {Object} event  Slack message event with event.files array
 */
function processSlackSchedulerPhoto_(event) {
  var channel = event.channel;
  var userId  = event.user;
  var file    = event.files[0];

  // Only process images
  var mimeType = file.mimetype || 'image/jpeg';
  if (mimeType.indexOf('image/') !== 0) {
    sendSlackMessage_(channel, 'I can only process images for scheduling. Please send a photo or screenshot with dates.');
    return;
  }

  // Dedup — same file ID within 24h skipped
  if (file.id) {
    var dedupKey = 'SCHED_SLACK_' + file.id;   // a running note (Settings.js); pruned after 7 days
    var lastSeen = parseInt(veraNoteGet_(dedupKey) || '0', 10);
    if (Date.now() - lastSeen < 86400000) {
      sendSlackMessage_(channel, '📷 This image was already processed recently. Send a new screenshot to process it again.');
      return;
    }
    veraNoteSet_(dedupKey, String(Date.now()));
  }

  var thinkingResult = sendSlackMessage_(channel, '📷 Analyzing image\u2026');
  var thinkingTs     = thinkingResult && thinkingResult.ts;

  try {
    var downloadUrl = file.url_private_download || file.url_private;
    var bytes       = downloadSlackFile_(downloadUrl);
    if (!bytes) {
      if (thinkingTs) deleteSlackMessage_(channel, thinkingTs);
      sendSlackMessage_(channel, 'Sorry, I couldn\'t download that image. Please try again.');
      return;
    }

    var base64 = Utilities.base64Encode(bytes);
    var events = extractEventsFromImage_(base64, mimeType);

    if (!events || events.length === 0) {
      if (thinkingTs) deleteSlackMessage_(channel, thinkingTs);
      sendSlackMessage_(channel, '🔍 I couldn\'t find any dates or events in that image. Try sending a clearer screenshot with visible dates.');
      return;
    }

    // Store pending state keyed by userId so the next reply is routed correctly
    var cache      = CacheService.getScriptCache();
    var pendingKey = SCHEDULER_PENDING_KEY_PREFIX + userId;
    cache.put(pendingKey, JSON.stringify({ events: events }), SCHEDULER_PENDING_TTL);

    var cfg  = readSchedulerConfig_();
    var cals = cfg.schedulerCalendars;

    var lines = ['📅 Found ' + events.length + ' event' + (events.length > 1 ? 's' : '') + (events.source && events.source !== 'ai' ? ' (read without AI, check the dates)' : '') + ':\n'];
    events.forEach(function(ev, idx) {
      lines.push((idx + 1) + '. ' + ev.title + ' — ' + ev.date + (ev.allDay === false ? '' : ' (all day)'));
    });
    lines.push('\nWhich calendar?');
    cals.forEach(function(name, idx) {
      lines.push((idx + 1) + '. ' + name);
    });
    lines.push('\nReply with the number, or "skip" to cancel.');

    if (thinkingTs) deleteSlackMessage_(channel, thinkingTs);
    sendSlackMessage_(channel, lines.join('\n'));

  } catch (err) {
    Logger.log('processSlackSchedulerPhoto_ error: ' + err.message);
    if (thinkingTs) deleteSlackMessage_(channel, thinkingTs);
    sendSlackMessage_(channel, 'Sorry, something went wrong processing your image: ' + err.message);
  }
}

// ─── SETUP HELPER ────────────────────────────────────────────────────────────

/**
 * Run this once from the Apps Script editor to seed all Slack Script Properties.
 * Values are stored securely — never in code.
 */
function setupSlackProperties() {
  PropertiesService.getScriptProperties().setProperties({
    SLACK_BOT_TOKEN:                'PASTE_BOT_TOKEN_HERE',
    SLACK_SIGNING_SECRET:           'PASTE_SIGNING_SECRET_HERE',
    SLACK_CHAT_CHANNEL_ID:          'PASTE_VERA_CHAT_CHANNEL_ID',
    SLACK_NOTIFICATIONS_CHANNEL_ID: 'PASTE_VERA_NOTIFICATIONS_CHANNEL_ID',
    SLACK_LOGS_CHANNEL_ID:          'PASTE_VERA_LOGS_CHANNEL_ID',
    SLACK_AHMED_USER_ID:            'PASTE_AHMED_USER_ID',
    SLACK_VICTORIA_USER_ID:         'PASTE_VICTORIA_USER_ID',
    SLACK_ALLOWED_USER_IDS:         'PASTE_AHMED_USER_ID,PASTE_VICTORIA_USER_ID',
  });
  Logger.log('Slack Script Properties seeded. Update each value then run verifySlackSetup().');
}

/**
 * Sends a test message to each channel to verify setup.
 */
function verifySlackSetup() {
  if (!isSlackConfigured_()) {
    Logger.log('Slack not configured. Run setupSlackProperties() first.');
    return;
  }
  sendSlackMessage_(getSlackChannelId_('chat'),          ':white_check_mark: VERA connected to #vera-chat');
  sendSlackMessage_(getSlackChannelId_('notifications'), ':white_check_mark: VERA connected to #vera-notifications');
  sendSlackMessage_(getSlackChannelId_('logs'),          ':white_check_mark: VERA connected to #vera-logs');
  Logger.log('Verification messages sent. Check your Slack channels.');
}

/** Pure: a reply Chat gave without AI (ChatNoAi.js), with its suggestions as a line to copy. */
function slackNoAiReply_(result) {
  var sug = (result.suggestions || []).slice(0, 6);
  return String(result.reply || '') + '\n\n_Without AI' + (sug.length ? ' · try: ' + sug.join(' · ') : '') + '_';
}
