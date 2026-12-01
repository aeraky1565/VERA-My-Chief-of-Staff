// ============================================================
// VERA — EmailAdmin.js
// Sunday inbox triage: classify emails via Claude, label them,
// draft replies, and track follow-ups. (Issue #144)
// ============================================================

// ---- Constants -------------------------------------------------------------

var EMAIL_ADMIN_LAST_SCAN_KEY = 'EMAIL_ADMIN_LAST_SCAN';

// Gmail label names used by Email Admin. The '/' creates nested labels
// under a 'VERA' parent — Apps Script handles this automatically.
var EA_LABELS = {
  needs_reply:   'VERA/Needs Reply',
  follow_up:     'VERA/Follow-up',
  informational: 'VERA/Informational',
  promotional:   'VERA/Promotional',
};

// ============================================================
// MAIN ENTRY POINT
// ============================================================

/**
 * runEmailAdmin_()
 *
 * Main entry point for the Email Admin feature. Reads config, applies a
 * frequency gate, searches Gmail for unreviewed inbox threads since the
 * last scan, sends them to Claude for classification, applies Gmail labels,
 * creates draft replies for "needs_reply" emails, logs "follow_up" threads
 * to the Email Follow-ups sheet, and posts a Slack summary.
 *
 * Called by a daily time-based trigger (internal frequency gate handles
 * whether to actually proceed on a given day).
 */
function runEmailAdmin_() {
  try { runLogStart_('runEmailAdmin_', arguments[0]); } catch (rlErr) {}   // RunLog.js
  var _eaStart = Date.now();
  try {
  // ── Step 1: Read config ──────────────────────────────────────────────────
  var config = getConfigValues();

  var enabled = config['email_admin_enabled'];
  if (enabled !== 'true') {
    Logger.log('runEmailAdmin_: email_admin_enabled is not true — skipping.');
    veraLog_('runEmailAdmin', 'Email', 'Skipped', 'email_admin_enabled is not true', Date.now() - _eaStart);
    return;
  }

  var frequency   = config['email_admin_frequency'] || 'weekly';
  var skipSenders = config['email_skip_senders'] || '';
  var tone        = config['email_tone'] || 'professional but warm and concise';

  // ── Step 2: Frequency gate ────────────────────────────────────────────────
  var props = veraNotes_();   // the scan window is a running note (Settings.js)
  var now   = new Date();

  if (frequency === 'weekly') {
    // Only proceed on Sundays (day 0 in the script timezone)
    var tz          = Session.getScriptTimeZone();
    var dayOfWeek   = parseInt(Utilities.formatDate(now, tz, 'u'), 10) % 7; // 'u' = 1-Mon … 7-Sun → mod 7 → Sun=0
    var runDay = typeof schedWeekday_ === 'function' ? schedWeekday_('email_admin_day', 0, config) : 0;   // Sunday by default (#254)
    if (dayOfWeek !== runDay) {
      Logger.log('runEmailAdmin_: frequency=weekly but today is not its day — skipping.');
      veraLog_('runEmailAdmin', 'Email', 'Skipped', 'frequency=weekly, not its day', Date.now() - _eaStart);
      return;
    }
  } else if (frequency === '3days') {
    var lastScanRaw = props.getProperty(EMAIL_ADMIN_LAST_SCAN_KEY);
    if (lastScanRaw) {
      var lastScanDate = new Date(lastScanRaw);
      var daysSince = (now.getTime() - lastScanDate.getTime()) / (1000 * 60 * 60 * 24);
      if (daysSince < 3) {
        Logger.log('runEmailAdmin_: frequency=3days, last scan was ' + daysSince.toFixed(1) + ' days ago — skipping.');
        veraLog_('runEmailAdmin', 'Email', 'Skipped', 'frequency=3days, last scan ' + daysSince.toFixed(1) + ' days ago', Date.now() - _eaStart);
        return;
      }
    }
  }

  // ── Your label changes since the last sort teach the sender rules (EmailNoAi.js) ──
  try { eaNoteCorrections_(props); } catch (cErr) { Logger.log('runEmailAdmin_: corrections (non-fatal): ' + cErr.message); }

  // ── Step 3: Determine last scan window ───────────────────────────────────
  var lastScanStr = props.getProperty(EMAIL_ADMIN_LAST_SCAN_KEY);
  var lastScanDate;
  if (lastScanStr) {
    lastScanDate = new Date(lastScanStr);
  } else {
    // Default: 7 days ago
    lastScanDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  }
  var epochSeconds = Math.floor(lastScanDate.getTime() / 1000);

  Logger.log('runEmailAdmin_: scanning inbox since ' + lastScanDate.toISOString() + ' (epoch ' + epochSeconds + ')');

  // ── Step 4: Fetch inbox threads ───────────────────────────────────────────
  var threads;
  try {
    threads = GmailApp.search('in:inbox after:' + epochSeconds, 0, 50);
  } catch (gmErr) {
    Logger.log('runEmailAdmin_: GmailApp.search error: ' + gmErr.message);
    return;
  }

  // Collect most-recent message per thread
  var rawCandidates = [];
  for (var i = 0; i < threads.length; i++) {
    var thread   = threads[i];
    var messages = thread.getMessages();
    if (!messages || messages.length === 0) continue;
    var msg = messages[messages.length - 1]; // most recent
    rawCandidates.push({ thread: thread, message: msg });
  }

  // ── Step 5: Filter ────────────────────────────────────────────────────────
  var skipPatterns = skipSenders
    ? skipSenders.split(',').map(function(s) { return s.trim().toLowerCase(); }).filter(Boolean)
    : [];

  var SKIP_DOMAINS = ['noreply', 'no-reply', 'mailer-daemon', 'donotreply'];

  var candidates = [];
  for (var j = 0; j < rawCandidates.length; j++) {
    var item    = rawCandidates[j];
    var msg     = item.message;
    var from    = (msg.getFrom() || '').toLowerCase();
    var subject = (msg.getSubject() || '').toLowerCase();

    // Filter: skip if subject contains "vera" (our own nudge emails)
    if (subject.indexOf('vera') !== -1) {
      Logger.log('runEmailAdmin_: skipping VERA email — subject: ' + msg.getSubject());
      continue;
    }

    // Filter: skip no-reply / automated sender domains
    var skipDomain = false;
    for (var d = 0; d < SKIP_DOMAINS.length; d++) {
      if (from.indexOf(SKIP_DOMAINS[d]) !== -1) {
        skipDomain = true;
        break;
      }
    }
    if (skipDomain) continue;

    // Filter: user-defined skip sender patterns
    var skipUser = false;
    for (var p = 0; p < skipPatterns.length; p++) {
      if (skipPatterns[p] && from.indexOf(skipPatterns[p]) !== -1) {
        skipUser = true;
        break;
      }
    }
    if (skipUser) continue;

    candidates.push(item);
  }

  // ── Step 6: Early-exit if nothing to process ─────────────────────────────
  if (candidates.length === 0) {
    props.setProperty(EMAIL_ADMIN_LAST_SCAN_KEY, now.toISOString());
    sendSlackLog_(':mailbox: Email Admin: no new emails to process');
    Logger.log('runEmailAdmin_: no candidates after filtering — done.');
    recordFeedResult_('gmail:email-admin', 0);
    veraLog_('runEmailAdmin', 'Email', 'Success', 'No new emails to process', Date.now() - _eaStart);
    return;
  }

  Logger.log('runEmailAdmin_: ' + candidates.length + ' candidate thread(s) to classify.');

  // ── Step 7: Build batch payload for Claude ────────────────────────────────
  var batchPayload = candidates.map(function(item) {
    var msg     = item.message;
    var plain   = msg.getPlainBody() || '';
    var snippet = plain.substring(0, 300);
    return {
      id:      msg.getId(),
      from:    msg.getFrom(),
      subject: msg.getSubject(),
      snippet: snippet
    };
  });

  // Already sorted on an earlier run (a VERA label on it): not sorted twice.
  var alreadySorted = {};
  candidates.forEach(function(item) { if (eaThreadCats_(item.thread).length) alreadySorted[item.message.getId()] = true; });
  batchPayload = batchPayload.filter(function(b) { return !alreadySorted[b.id]; });
  candidates = candidates.filter(function(item) { return !alreadySorted[item.message.getId()]; });
  if (!batchPayload.length) {
    props.setProperty(EMAIL_ADMIN_LAST_SCAN_KEY, now.toISOString());
    veraLog_('runEmailAdmin', 'Email', 'Success', 'Nothing new to sort', Date.now() - _eaStart);
    return;
  }

  // ── Step 8: Classify with Claude ──────────────────────────────────────────
  _eaAiCode_ = 200;
  var classifications = classifyEmailsWithClaude_(batchPayload, tone);
  var noAi = false, leftForAi = [];
  if (!classifications || classifications.length === 0) {
    if (_eaAiCode_ !== 200 && typeof enSortNoAi_ === 'function') {
      // AI down: sort what VERA already knows (sender rules, unsubscribe links); leave the rest for AI.
      noAi = true;
      var rules = typeof prRules_ === 'function' ? prRules_() : {};
      var noAiItems = candidates.map(function(item) {
        var m = item.message, unsub = ''; try { unsub = m.getHeader('List-Unsubscribe') || ''; } catch (hErr) {}
        return { id: m.getId(), from: m.getFrom(), listUnsub: unsub, body: (m.getPlainBody() || '').slice(-3000) };
      });
      var nr = enSortNoAi_(noAiItems, rules);
      classifications = nr.sorted; leftForAi = nr.left;
      var usedR = nr.sorted.filter(function(c) { return c.via === 'learned'; }).map(function(c) { var it = noAiItems.filter(function(x) { return x.id === c.id; })[0]; return { kind: 'sender', key: enSenderKey_(it.from), ev: 'used' }; });
      if (usedR.length && typeof prRulesSave_ === 'function') prRulesSave_(usedR);
    } else {
      Logger.log('runEmailAdmin_: Claude returned no classifications.');
      props.setProperty(EMAIL_ADMIN_LAST_SCAN_KEY, now.toISOString());
      return;
    }
  } else if (typeof enSortLearn_ === 'function' && typeof prRulesSave_ === 'function') {
    // Each AI sort teaches a rule per sender, for sorting without AI later.
    try { prRulesSave_(enSortLearn_(batchPayload, classifications)); } catch (lErr) {}
  }

  // Build a quick lookup of candidate items by message ID
  var candidateMap = {};
  for (var k = 0; k < candidates.length; k++) {
    candidateMap[candidates[k].message.getId()] = candidates[k];
  }

  // ── Step 9: Process each classification result ────────────────────────────
  var counts       = { needs_reply: 0, follow_up: 0, informational: 0, promotional: 0 };
  var needsReplyList = []; // [{from, subject}] for Slack summary

  for (var r = 0; r < classifications.length; r++) {
    var result    = classifications[r];
    var msgId     = result.id;
    var category  = result.category;
    var draftBody = result.draftReply || '';

    if (!msgId || !category) continue;

    // Increment counter (guard unknown categories)
    if (counts.hasOwnProperty(category)) {
      counts[category]++;
    }

    // 9a: Apply Gmail label
    applyEmailLabel_(msgId, category);

    // 9b: Create draft reply for needs_reply (AI only: no draft is written without AI)
    if (category === 'needs_reply') {
      if (!noAi) createEmailDraft_(msgId, draftBody);
      var item = candidateMap[msgId];
      if (item) {
        needsReplyList.push({
          from:    item.message.getFrom(),
          subject: item.message.getSubject()
        });
      }
    }

    // 9c: Log follow-ups to sheet
    if (category === 'follow_up') {
      var followItem = candidateMap[msgId];
      if (followItem) {
        logEmailFollowUp_(followItem.thread, followItem.message);
      }
    }
  }

  // ── Step 10: Update last scan timestamp ───────────────────────────────────
  // Emails left for AI keep the window open at the oldest of them, so the next run with AI sorts them
  // (the ones sorted now carry a VERA label and are skipped).
  props.setProperty(EMAIL_ADMIN_LAST_SCAN_KEY, eaNextScan_(now, leftForAi.map(function(id) { var it = candidateMap[id]; return it ? it.message.getDate() : null; })).toISOString());
  // Remember this batch, so your label changes before the next sort can be learned.
  try { eaRememberBatch_(props, classifications, candidateMap); } catch (bErr) {}

  // ── Step 11: Post Slack summary ───────────────────────────────────────────
  var lines = [':mailbox_with_mail: *Email Admin — Inbox Triage Complete*' + (noAi ? ' (without AI)' : '')];
  lines.push('• Needs Reply: ' + counts.needs_reply);
  lines.push('• Follow-up: '    + counts.follow_up);
  lines.push('• Informational: ' + counts.informational);
  lines.push('• Promotional: '  + counts.promotional);
  if (noAi) lines.push('• Left for AI: ' + leftForAi.length + ' (unknown senders; sorted once AI is back). No draft replies without AI.');

  if (needsReplyList.length > 0) {
    lines.push('');
    lines.push('*Needs Reply (top ' + Math.min(needsReplyList.length, 5) + '):*');
    var limit = Math.min(needsReplyList.length, 5);
    for (var n = 0; n < limit; n++) {
      var nr = needsReplyList[n];
      lines.push('  — ' + nr.from + ' | ' + nr.subject);
    }
  }

  // Call out follow-ups waiting > 3 days
  try {
    var followUpSheet = getSpreadsheet().getSheetByName(TABS.EMAIL_FOLLOW_UPS);
    if (followUpSheet && followUpSheet.getLastRow() > 1) {
      var fuData    = followUpSheet.getDataRange().getValues();
      var fuHeaders = fuData[0];
      var statusCol  = fuHeaders.indexOf('Status');
      var flaggedCol = fuHeaders.indexOf('Date Flagged');
      var subjectCol = fuHeaders.indexOf('Subject');
      var senderCol  = fuHeaders.indexOf('Sender');
      var staleLines = [];
      var today      = new Date();
      for (var fi = 1; fi < fuData.length; fi++) {
        var row = fuData[fi];
        if (row[statusCol] !== 'Waiting') continue;
        var flaggedDate = new Date(row[flaggedCol]);
        var daysWaiting = Math.floor((today.getTime() - flaggedDate.getTime()) / (1000 * 60 * 60 * 24));
        if (daysWaiting > 3) {
          staleLines.push('  :hourglass: ' + row[subjectCol] + ' (' + row[senderCol] + ') — ' + daysWaiting + ' days waiting');
        }
      }
      if (staleLines.length > 0) {
        lines.push('');
        lines.push('*Follow-ups waiting >3 days:*');
        lines = lines.concat(staleLines);
      }
    }
  } catch (fuErr) {
    Logger.log('runEmailAdmin_: follow-up stale check error (non-fatal): ' + fuErr.message);
  }

  // Away mode (#246): Slack stays quiet; the counts are still recorded below.
  if (!(typeof awayHolds_ === 'function' && awayHolds_('email_admin'))) sendSlackNotification_(lines.join('\n'), null, 'Low');
  Logger.log('runEmailAdmin_: complete. ' + JSON.stringify(counts));
  recordFeedResult_('gmail:email-admin', candidates.length);
  veraLog_('runEmailAdmin', 'Email', 'Success',
    candidates.length + ' email(s) classified — ' +
      counts.needs_reply + ' needs reply, ' + counts.follow_up + ' follow-up, ' +
      counts.informational + ' info, ' + counts.promotional + ' promo',
    Date.now() - _eaStart);
  } catch (err) {
    Logger.log('runEmailAdmin_ FATAL: ' + err.message + '\n' + (err.stack || ''));
    veraLog_('runEmailAdmin', 'Email', 'Failed', '', Date.now() - _eaStart, err.message);
  } finally {
    try { runLogFinish_('runEmailAdmin_'); } catch (rlErr) {}   // it records no heartbeat, so it completes its own row
  }
}

// ============================================================
// CLAUDE CLASSIFICATION
// ============================================================

/**
 * classifyEmailsWithClaude_(candidates, tone)
 *
 * Sends a batch of email candidates to Claude for classification.
 * Returns an array of {id, category, draftReply?} objects.
 *
 * @param {Array}  candidates - Array of {id, from, subject, snippet}
 * @param {string} tone       - Tone instruction for draft replies
 * @return {Array} classifications - [{id, category, draftReply?}, ...]
 */
function classifyEmailsWithClaude_(candidates, tone) {
  try {
    var systemPrompt =
      'You are VERA\'s email triage assistant for Ahmed\'s personal inbox.\n\n' +
      'Classify each email into exactly one category:\n' +
      '- needs_reply: a real person or business is clearly expecting a direct response from Ahmed\n' +
      '- follow_up: Ahmed sent something first and appears to be waiting on their reply\n' +
      '- informational: useful info, no response needed (bills, statements, receipts, shipping, notices)\n' +
      '- promotional: marketing, newsletters, deals, automated system emails\n\n' +
      'Skip (classify as promotional): VERA digest emails, mailing lists, automated notifications.\n\n' +
      'For every needs_reply email, also write a short draft reply (2-4 sentences). Tone: ' + tone + '.\n' +
      'Start the draft body with: [VERA draft — review before sending]\n\n' +
      'Return ONLY a valid JSON array, no markdown fences:\n' +
      '[{"id":"msgId","category":"needs_reply","draftReply":"[VERA draft — review before sending]\\n\\nHi John,\\n..."},...]\n\n' +
      'Emails to classify:\n' +
      JSON.stringify(candidates);

    var payload = JSON.stringify({
      model:      CLAUDE_MODEL,
      max_tokens: 2048,
      messages: [
        { role: 'user', content: systemPrompt }
      ]
    });

    var options = {
      method:      'post',
      contentType: 'application/json',
      headers: {
        'x-api-key':         getApiKey(),
        'anthropic-version': '2023-06-01'
      },
      payload:          payload,
      muteHttpExceptions: true
    };

    var response     = veraAiFetch_('inbox_sort', options);
    var responseCode = response.getResponseCode();
    _eaAiCode_ = responseCode;
    var responseText = response.getContentText();

    if (responseCode !== 200) {
      Logger.log('classifyEmailsWithClaude_: API error ' + responseCode + ': ' + responseText);
      return [];
    }

    var parsed = JSON.parse(responseText);
    var raw    = parsed.content && parsed.content[0] && parsed.content[0].text
                 ? parsed.content[0].text.trim()
                 : '';

    // Defensively strip markdown fences if Claude wraps in ```json ... ```
    raw = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();

    var result = JSON.parse(raw);
    if (!Array.isArray(result)) {
      Logger.log('classifyEmailsWithClaude_: expected array, got: ' + typeof result);
      return [];
    }
    return result;

  } catch (e) {
    Logger.log('classifyEmailsWithClaude_ error: ' + e.message);
    if (_eaAiCode_ === 200) _eaAiCode_ = -1;   // the reply couldn't be read
    return [];
  }
}

var _eaAiCode_ = 200;   // the sort call's HTTP code: not 200 means AI was down, not "nothing to sort"
var EA_LAST_BATCH_KEY_ = 'EMAIL_ADMIN_LAST_BATCH';

/** Pure: the next scan start: now, or just before the oldest email left for AI. */
function eaNextScan_(now, leftDates) {
  var ds = (leftDates || []).filter(function(d) { return d && !isNaN(d); }).map(function(d) { return new Date(d).getTime(); });
  return ds.length ? new Date(Math.min.apply(null, ds) - 1000) : now;
}

/** The VERA categories on a thread now. */
function eaThreadCats_(thread) {
  var names = {}; Object.keys(EA_LABELS).forEach(function(k) { names[EA_LABELS[k]] = k; });
  try { return (thread.getLabels() || []).map(function(l) { return names[l.getName()]; }).filter(Boolean); } catch (e) { return []; }
}

/** Keeps the batch just sorted: thread, sender key, category (no subjects or text). */
function eaRememberBatch_(props, classifications, candidateMap) {
  var keep = (classifications || []).filter(function(c) { return candidateMap[c.id] && EA_LABELS[c.category]; }).slice(0, 60).map(function(c) {
    var it = candidateMap[c.id];
    return { thread: it.thread.getId(), key: typeof enSenderKey_ === 'function' ? enSenderKey_(it.message.getFrom()) : '', category: c.category };
  });
  props.setProperty(EA_LAST_BATCH_KEY_, JSON.stringify(keep));
}

/** Your label changes on the last batch become that sender's rule (Source: you). */
function eaNoteCorrections_(props) {
  var last = []; try { last = JSON.parse(props.getProperty(EA_LAST_BATCH_KEY_) || '[]') || []; } catch (e) { last = []; }
  if (!last.length || typeof enSortCorrections_ !== 'function') return 0;
  var now = {};
  last.forEach(function(l) { try { now[l.thread] = eaThreadCats_(GmailApp.getThreadById(l.thread)); } catch (e) { now[l.thread] = []; } });
  var ups = enSortCorrections_(last, now);
  props.setProperty(EA_LAST_BATCH_KEY_, '[]');
  return ups.length && typeof prRulesSave_ === 'function' ? prRulesSave_(ups) : 0;
}

// ============================================================
// GMAIL LABEL HELPER
// ============================================================

/**
 * applyEmailLabel_(messageId, category)
 *
 * Gets or creates the Gmail label corresponding to the given category,
 * then applies it to the thread containing the specified message.
 *
 * @param {string} messageId - Gmail message ID
 * @param {string} category  - One of the EA_LABELS keys
 */
function applyEmailLabel_(messageId, category) {
  try {
    var labelName = EA_LABELS[category];
    if (!labelName) {
      Logger.log('applyEmailLabel_: unknown category "' + category + '" — skipping.');
      return;
    }

    // Get or create the label (Apps Script handles nested 'VERA/...' labels automatically)
    var label = GmailApp.getUserLabelByName(labelName) || GmailApp.createLabel(labelName);

    var message = GmailApp.getMessageById(messageId);
    var thread  = message.getThread();
    label.addToThread(thread);

  } catch (e) {
    Logger.log('applyEmailLabel_ error (messageId=' + messageId + ', category=' + category + '): ' + e.message);
  }
}

// ============================================================
// DRAFT REPLY HELPER
// ============================================================

/**
 * createEmailDraft_(messageId, draftBody)
 *
 * Creates a Gmail draft reply to the given message using the provided body.
 *
 * @param {string} messageId - Gmail message ID
 * @param {string} draftBody - Draft reply body text
 * @return {boolean} true on success, false on error
 */
function createEmailDraft_(messageId, draftBody) {
  try {
    if (!draftBody) {
      Logger.log('createEmailDraft_: empty draftBody for messageId=' + messageId + ' — skipping.');
      return false;
    }
    var message = GmailApp.getMessageById(messageId);
    message.createDraftReply(draftBody);
    Logger.log('createEmailDraft_: draft created for messageId=' + messageId);
    return true;
  } catch (e) {
    Logger.log('createEmailDraft_ error (messageId=' + messageId + '): ' + e.message);
    return false;
  }
}

// ============================================================
// FOLLOW-UP SHEET HELPER
// ============================================================

/**
 * logEmailFollowUp_(thread, message)
 *
 * Appends a row to the Email Follow-ups sheet tracking a thread where Ahmed
 * is waiting for a reply. Prevents duplicate Thread IDs.
 *
 * Columns (EMAIL_FOLLOW_UP_HEADERS): Thread ID | Subject | Sender | Date Flagged | Status
 *
 * @param {GmailThread}  thread  - The Gmail thread
 * @param {GmailMessage} message - The most-recent message in that thread
 */
function logEmailFollowUp_(thread, message) {
  try {
    var sheet = getSpreadsheet().getSheetByName(TABS.EMAIL_FOLLOW_UPS);
    if (!sheet) {
      Logger.log('logEmailFollowUp_: Email Follow-ups sheet not found — skipping.');
      return;
    }

    var threadId = thread.getId();

    // Duplicate check: scan existing Thread ID column
    if (sheet.getLastRow() > 1) {
      var existingIds = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
      for (var i = 0; i < existingIds.length; i++) {
        if (existingIds[i][0] === threadId) {
          Logger.log('logEmailFollowUp_: threadId ' + threadId + ' already logged — skipping duplicate.');
          return;
        }
      }
    }

    var today = new Date().toISOString().substring(0, 10);
    sheet.appendRow([
      threadId,
      message.getSubject(),
      message.getFrom(),
      today,
      'Waiting'
    ]);
    Logger.log('logEmailFollowUp_: logged follow-up for thread ' + threadId);

  } catch (e) {
    Logger.log('logEmailFollowUp_ error: ' + e.message);
  }
}

// ============================================================
// NIGHTLY FOLLOW-UP CHECKER
// ============================================================

/**
 * checkEmailFollowUps_()
 *
 * Called from nightlyRun(). Iterates the Email Follow-ups sheet and:
 *  - Creates a Medium flag if a follow-up has been waiting > 5 days
 *  - Marks Status as 'Received' if the thread has received a new reply
 */
function checkEmailFollowUps_() {
  try {
    var sheet = getSpreadsheet().getSheetByName(TABS.EMAIL_FOLLOW_UPS);
    if (!sheet || sheet.getLastRow() <= 1) {
      Logger.log('checkEmailFollowUps_: no follow-up rows to check.');
      return;
    }

    var data    = sheet.getDataRange().getValues();
    var headers = data[0];

    // Column indices (based on EMAIL_FOLLOW_UP_HEADERS order)
    var colThreadId   = headers.indexOf('Thread ID');
    var colSubject    = headers.indexOf('Subject');
    var colSender     = headers.indexOf('Sender');
    var colFlagged    = headers.indexOf('Date Flagged');
    var colStatus     = headers.indexOf('Status');

    var today = new Date();

    for (var i = 1; i < data.length; i++) {
      var row      = data[i];
      var status   = row[colStatus];
      if (status !== 'Waiting') continue;

      var threadId    = row[colThreadId];
      var subject     = row[colSubject];
      var sender      = row[colSender];
      var flaggedDate = new Date(row[colFlagged]);
      var days        = Math.floor((today.getTime() - flaggedDate.getTime()) / (1000 * 60 * 60 * 24));

      // Check if a reply has arrived (thread has more than 1 message)
      try {
        var gmThread = GmailApp.getThreadById(threadId);
        if (gmThread && gmThread.getMessageCount() > 1) {
          // Mark as Received in sheet
          sheet.getRange(i + 1, colStatus + 1).setValue('Received');
          Logger.log('checkEmailFollowUps_: thread ' + threadId + ' marked Received.');
          continue;
        }
      } catch (thrErr) {
        Logger.log('checkEmailFollowUps_: could not fetch thread ' + threadId + ': ' + thrErr.message);
      }

      // Flag if stale > 5 days
      if (days > 5) {
        var flagMsg = 'Follow-up: ' + subject + ' — no response from ' + sender + ' in ' + days + ' days';
        var flagKey = 'followup_' + threadId;
        addFlag_('Email Admin', flagMsg, 'Medium', flagKey);
        Logger.log('checkEmailFollowUps_: stale flag added for thread ' + threadId);
      }
    }

    Logger.log('checkEmailFollowUps_: done.');

  } catch (e) {
    Logger.log('checkEmailFollowUps_ error: ' + e.message);
  }
}
