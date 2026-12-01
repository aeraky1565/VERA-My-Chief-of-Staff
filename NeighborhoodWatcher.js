// ============================================================
// NeighborhoodWatcher.js — Neighborhood Watch (Issue #179)
//
// Two responsibilities:
//   1. scanHoaWebsite_()  — weekly trigger; fetches HOA URL,
//      passes page text to Claude, writes VERA flags, logs scan.
//   2. webExtractFlyer_() — called by WebApp.js doPost;
//      sends a base64 image to Claude Vision and returns
//      structured event data (title, date, location, etc.)
//
// Script Properties used:
//   Config neighborhood_hoa_url — URL of the HOA website to monitor (the old Script
//   Property NEIGHBORHOOD_HOA_URL is read until moved; Settings.js)
// ============================================================

var NEIGHBORHOOD_HOA_URL_KEY = 'NEIGHBORHOOD_HOA_URL';

// ============================================================
// HOA WEBSITE SCANNER
// ============================================================

/**
 * Fetches the HOA website, extracts events/notices/warnings via Claude,
 * writes VERA flags, and logs the scan to NEIGHBORHOOD_HOA_SCANS sheet.
 * Called by a weekly Monday 9am trigger installed by setupTriggers().
 */
function scanHoaWebsite_() {
  try { runLogStart_('scanHoaWebsite_', arguments[0]); } catch (rlErr) {}   // RunLog.js
  var _hoaStart = Date.now();
  try {
    if (typeof featureOn_ === 'function' && !featureOn_('hoa_watch')) {   // off in Feature Flags (#254)
      try { veraLog_('scanHoaWebsite', 'Home', 'Skipped', 'HOA website watch is off in Feature Flags', Date.now() - _hoaStart); } catch (vlErr) {}
      return;
    }
    var hoaUrl = veraSetting_(NEIGHBORHOOD_HOA_URL_KEY);
    if (!hoaUrl) {
      Logger.log('🏘 HOA URL not configured. Put the link in Config → neighborhood_hoa_url.');
      return;
    }

    // Fetch page content. Browser-like headers — UrlFetchApp's default User-Agent
    // ("Mozilla/5.0 (compatible; Google-Apps-Script)") reads as a bot to
    // Cloudflare-style protection, which was blocking every attempt with a
    // "Just a moment..." challenge page (HTTP 429). Confirmed this was a plain
    // User-Agent/header check, not a JS challenge — the site scans clean now.
    var response = fetchTracked_('hoa-website', hoaUrl, {
      muteHttpExceptions: true,
      headers: {
        'User-Agent':      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept':          'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    var html     = response.getContentText();

    // Strip scripts, styles, and all tags → plain text, truncate for Claude
    var text = html
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi,   '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .substring(0, 8000);

    // Ask Claude to extract actionable items
    var claudePrompt =
      'Parse this HOA/community website text. Extract all events, notices, warnings, ' +
      'violations, maintenance alerts, and meeting announcements. ' +
      'Return a JSON array of objects with these fields: ' +
      'type ("event" | "notice" | "warning" | "violation" | "meeting" | "other"), ' +
      'title (string), date (YYYY-MM-DD or null if not found), ' +
      'description (1-2 sentences max). ' +
      'Only include actionable or upcoming items — skip general boilerplate, navigation, and footers. ' +
      'If nothing notable is found, return []. ' +
      'Return only the JSON array, no markdown fences.\n\n' + text;

    var payload = {
      model:      CLAUDE_MODEL,
      max_tokens: 1024,
      messages:   [{ role: 'user', content: claudePrompt }]
    };

    var claudeResp = veraAiFetch_('hoa_scan', {
      method:          'post',
      contentType:     'application/json',
      muteHttpExceptions: true,
      headers: { 'x-api-key': getApiKey(), 'anthropic-version': '2023-06-01' },
      payload: JSON.stringify(payload)
    });

    var items = [];
    if (claudeResp.getResponseCode() !== 200 && typeof wnHoaItems_ === 'function') {
      // AI off or down: dated notices, meetings and warnings read straight off the page (#260 phase 5c).
      // Nothing readable → no flags this run; last scan's flags stay as they were.
      items = wnHoaItems_(wnText_(html), Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'));
      Logger.log('🏘 HOA read without AI: ' + items.length + ' item(s)');
    } else {
    var rawText = JSON.parse(claudeResp.getContentText()).content[0].text.trim();
    // Defensive: strip markdown fences Claude might add
    rawText = rawText.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '');

    try { items = JSON.parse(rawText); } catch (parseErr) {
      Logger.log('🏘 HOA parse error (Claude response was not valid JSON): ' + parseErr.message);
      items = [];
    }
    }

    // Check Signal Learning suppressed patterns before writing flags
    var suppressed = getSuppressedKeyPatterns_();
    var flags    = [];
    var flagKeys = [];

    items.forEach(function(item) {
      if (!item || !item.title) return;
      var slug = item.title.toLowerCase().replace(/[^a-z0-9]+/g, '_').substring(0, 40);
      var key  = 'hoa_' + (item.type || 'notice') + '_' + slug;

      if (suppressed.indexOf(key) >= 0) {
        Logger.log('🏘 Suppressed (Signal Learning): ' + key);
        return;
      }

      var urgency = (item.type === 'violation' || item.type === 'warning')  ? 'High'
                  : (item.type === 'meeting'   || item.type === 'notice')   ? 'Medium'
                  :                                                             'Low';

      flags.push({
        source:  'HOA',
        flag:    '[HOA] ' + item.title,
        reason:  item.description || (item.date ? 'Date: ' + item.date : ''),
        urgency: urgency,
        key:     key
      });
      flagKeys.push(key);
    });

    // Write flags and record in Signal Learning
    if (flags.length > 0) writeFlags(flags);
    recordFlagsGenerated_(flagKeys);

    // Log scan to NEIGHBORHOOD_HOA_SCANS sheet (only if tab already exists — don't auto-create)
    var ss = SpreadsheetApp.openById(CONFIG.SHEET_ID);
    var sh = ss.getSheetByName(TABS.NEIGHBORHOOD_HOA_SCANS);
    if (sh) {
      var lastRow = sh.getLastRow();
      var newId   = lastRow > 1
        ? parseInt(sh.getRange(lastRow, 1).getValue() || '0', 10) + 1 : 1;
      sh.appendRow([newId, new Date().toISOString(), hoaUrl, items.length, flags.length, '']);
    }

    Logger.log('🏘 HOA scan complete. ' + items.length + ' items found, ' + flags.length + ' flags written.');

    // Like the USPS scanner, this had no audit trail: a page redesign that made
    // the parser return zero items looked exactly like a quiet HOA.
    recordFeedResult_('web:hoa', items.length);
    veraLog_('scanHoaWebsite', 'Planning', 'Success',
      items.length + ' item(s) found, ' + flags.length + ' flag(s) written',
      Date.now() - _hoaStart);
  } catch (err) {
    Logger.log('⚠ scanHoaWebsite_ error: ' + err.message);
    veraLog_('scanHoaWebsite', 'Planning', 'Failed', '', Date.now() - _hoaStart, err.message);
  } finally {
    // Recorded even when NEIGHBORHOOD_HOA_URL is unset and the function returns
    // immediately — an unconfigured scanner is not a broken trigger.
    try { recordHeartbeat_('scanHoaWebsite_'); } catch (hbErr) {}
    try { flushSystemLog_(); } catch (flErr) {}
  }
}

// ============================================================
// FLYER VISION EXTRACTOR  (called from WebApp.js doPost)
// ============================================================

/**
 * Sends a base64 image to Claude Vision and returns structured flyer data.
 * Called by WebApp.js doPost with action='extract_flyer'.
 *
 * @param  {Object} body  Parsed POST body: { imageBase64, imageMimeType? }
 * @return {Object}       { ok, flyer: { title, type, date, time, location,
 *                                       description, recurring, tags } }
 *                        or { ok: false, error }
 */
function webExtractFlyer_(body) {
  var b = body || {};
  // The same file checks as gift cards: a photo or PDF, under 10 MB.
  var f = gcFileBlock_(b.imageBase64, b.imageMimeType);
  if (f.error) return { ok: false, error: f.error };
  var prompt =
    'Extract neighborhood event details from this flyer image. ' +
    'Return ONLY a valid JSON object (no markdown fences) with these exact keys:\n' +
    'title (string — name of event or notice), ' +
    'type ("Event" | "Notice" | "Other"), ' +
    'date (YYYY-MM-DD if visible, else ""), ' +
    'time (HH:MM in 24h format if visible, else ""), ' +
    'location (string if visible, else ""), ' +
    'description (1-2 sentence summary of what this is about), ' +
    'recurring (true if this is a recurring event like "every Saturday", false otherwise), ' +
    'tags (JSON array of short keyword strings, e.g. ["farmers market","food","community"]).';
  // #260 phase 2 (PhotoRead.js): OCR, then AI; without AI the flyer is read from the OCR text.
  var pr = prRead_('flyer_read', {
    files: [{ b64: f.block.source.data, mime: f.block.source.media_type }],
    ai: function() {
      return veraAiFetch_('flyer_read', {
        method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        headers: { 'x-api-key': getApiKey(), 'anthropic-version': '2023-06-01' },
        payload: JSON.stringify({ model: CLAUDE_MODEL, max_tokens: 512, messages: [{ role: 'user', content: [f.block, { type: 'text', text: prompt }] }] })
      });
    },
    read: function(ocr) { return prFlyer_(ocr, Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd')); }
  });
  if (!pr.ok) return { ok: false, error: pr.code === 503 ? pr.error : 'VERA couldn’t read the flyer (' + pr.code + '). Type it in instead.' };
  if (pr.source !== 'ai') return { ok: true, flyer: pr.obj, source: pr.source, unsure: pr.unsure || [] };
  var flyer = prAiJson_(pr.text);
  if (!flyer || typeof flyer !== 'object' || Array.isArray(flyer)) return { ok: false, error: 'Parse failed', raw: String(pr.text).slice(0, 500) };
  return { ok: true, flyer: flyer, source: 'ai' };
}
