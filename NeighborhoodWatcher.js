// ============================================================
// NeighborhoodWatcher.js — Neighborhood Watch (Issue #179)
//
// Two responsibilities:
//   1. scanHoaWebsite_()  — weekly trigger; fetches each neighborhood's HOA pages (#273: one scan
//      per neighborhood, several pages each), passes the text to Claude, writes VERA flags
//      (elsewhere than where you live, only what you'd act on), logs each scan.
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
/**
 * Who to scan (#273): one target per neighborhood with an HOA website (its own pages to scan too); with no
 * neighborhood profile yet, Config neighborhood_hoa_url as before. The neighborhood where you live falls
 * back to that Config link when it has none of its own. → [{ ngId, name, here, urls }]
 */
function hoaTargets_() {
  var cfgUrl = '';
  try { cfgUrl = veraSetting_(NEIGHBORHOOD_HOA_URL_KEY) || ''; } catch (e) {}
  var list = [];
  try { if (typeof webGetNeighborhoods_ === 'function') list = webGetNeighborhoods_().neighborhoods || []; } catch (e) { list = []; }
  if (!list.length) return cfgUrl ? [{ ngId: '', name: '', here: true, urls: [cfgUrl] }] : [];
  return list.map(function(n) {
    var site = n.hoaWebsite || (n.here ? cfgUrl : '');
    var urls = [site].concat(String(n.scanPages || '').split(/[,\s]+/)).filter(function(u, i, all) { return /^https?:\/\//i.test(u) && all.indexOf(u) === i; });
    return { ngId: n.id, name: n.name, here: !!n.here, urls: urls };
  }).filter(function(t) { return t.urls.length; });
}

/** Pure: a page's HTML as plain text (scripts, styles and tags out). */
function hoaText_(html) {
  return String(html || '').replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Pure: the flags one neighborhood's items make. Where you live: every item, keyed as before. Elsewhere: only
 * what you'd act on (warnings, violations, notices: a new rule to pass to a tenant), keyed and labelled with
 * the neighborhood. → [{ source, flag, reason, urgency, key }]
 */
function hoaFlagsFor_(items, t, suppressed) {
  var out = [];
  (items || []).forEach(function(item) {
    if (!item || !item.title) return;
    if (!t.here && ['warning', 'violation', 'notice'].indexOf(item.type) === -1) return;
    var slug = item.title.toLowerCase().replace(/[^a-z0-9]+/g, '_').substring(0, 40);
    var key  = 'hoa_' + (t.here ? '' : t.ngId.toLowerCase().replace(/[^a-z0-9]+/g, '') + '_') + (item.type || 'notice') + '_' + slug;
    if ((suppressed || []).indexOf(key) >= 0) return;
    var urgency = (item.type === 'violation' || item.type === 'warning') ? 'High' : (item.type === 'meeting' || item.type === 'notice') ? 'Medium' : 'Low';
    out.push({ source: 'HOA', flag: '[HOA' + (t.here || !t.name ? '' : ' · ' + t.name) + '] ' + item.title, reason: item.description || (item.date ? 'Date: ' + item.date : ''), urgency: urgency, key: key });
  });
  return out;
}

/** One neighborhood's pages: fetched, read (AI, else plain reading), flagged and logged. → { items, flags } */
function hoaScanTarget_(t, suppressed) {
  var html = '', text = '';
  t.urls.forEach(function(u) {
    // Browser-like headers: UrlFetchApp's default User-Agent reads as a bot to Cloudflare-style protection.
    var resp = fetchTracked_('hoa-website', u, { muteHttpExceptions: true, headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8', 'Accept-Language': 'en-US,en;q=0.9' } });
    var h = resp.getContentText(); html += h;
    text += (text ? ' ' : '') + hoaText_(h).substring(0, Math.floor(8000 / t.urls.length));
  });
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
  var claudeResp = veraAiFetch_('hoa_scan', { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'x-api-key': getApiKey(), 'anthropic-version': '2023-06-01' }, payload: JSON.stringify({ model: CLAUDE_MODEL, max_tokens: 1024, messages: [{ role: 'user', content: claudePrompt }] }) });
  var items = [];
  if (claudeResp.getResponseCode() !== 200 && typeof wnHoaItems_ === 'function') {
    // AI off or down: dated notices, meetings and warnings read straight off the page (#260 phase 5c).
    items = wnHoaItems_(wnText_(html), Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'));
  } else {
    var rawText = JSON.parse(claudeResp.getContentText()).content[0].text.trim();
    rawText = rawText.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '');
    try { items = JSON.parse(rawText); } catch (parseErr) { Logger.log('🏘 HOA parse error (Claude response was not valid JSON): ' + parseErr.message); items = []; }
  }
  var flags = hoaFlagsFor_(items, t, suppressed);
  if (flags.length > 0) writeFlags(flags);
  recordFlagsGenerated_(flags.map(function(f) { return f.key; }));
  // The scan log (only if the tab exists — don't auto-create), with which neighborhood it was.
  var sh = SpreadsheetApp.openById(CONFIG.SHEET_ID).getSheetByName(TABS.NEIGHBORHOOD_HOA_SCANS);
  if (sh) {
    if (String(sh.getRange(1, 7).getValue() || '').trim() !== 'Neighborhood') sh.getRange(1, 7).setValue('Neighborhood');
    var lastRow = sh.getLastRow(), newId = lastRow > 1 ? parseInt(sh.getRange(lastRow, 1).getValue() || '0', 10) + 1 : 1;
    sh.appendRow([newId, new Date().toISOString(), t.urls.join(' '), items.length, flags.length, '', t.ngId]);
  }
  return { items: items.length, flags: flags.length };
}

/**
 * Weekly Monday 9am trigger (setupTriggers()): every neighborhood's HOA pages (hoaTargets_), or only one
 * (ngId) when Scan now asks for it. Writes VERA flags and logs each scan.
 */
function scanHoaWebsite_(ngId) {
  try { runLogStart_('scanHoaWebsite_', arguments[0]); } catch (rlErr) {}   // RunLog.js
  var _hoaStart = Date.now(), total = { items: 0, flags: 0, sites: 0 };
  try {
    if (typeof featureOn_ === 'function' && !featureOn_('hoa_watch')) {   // off in Feature Flags (#254)
      try { veraLog_('scanHoaWebsite', 'Home', 'Skipped', 'HOA website watch is off in Feature Flags', Date.now() - _hoaStart); } catch (vlErr) {}
      return total;
    }
    var targets = hoaTargets_().filter(function(t) { return typeof ngId !== 'string' || !ngId || t.ngId === ngId; });
    if (!targets.length) { Logger.log('🏘 HOA URL not configured. Put the link in Config → neighborhood_hoa_url, or on a neighborhood.'); return total; }
    var suppressed = getSuppressedKeyPatterns_();
    targets.forEach(function(t) {
      try { var r = hoaScanTarget_(t, suppressed); total.items += r.items; total.flags += r.flags; total.sites++; }
      catch (tErr) { Logger.log('⚠ HOA scan ' + (t.name || 'home') + ': ' + tErr.message); }
    });
    Logger.log('🏘 HOA scan complete. ' + total.items + ' items found, ' + total.flags + ' flags written.');
    // Like the USPS scanner, this had no audit trail: a page redesign that made
    // the parser return zero items looked exactly like a quiet HOA.
    recordFeedResult_('web:hoa', total.items);
    veraLog_('scanHoaWebsite', 'Planning', 'Success', total.items + ' item(s) found, ' + total.flags + ' flag(s) written' + (total.sites > 1 ? ' across ' + total.sites + ' neighborhoods' : ''), Date.now() - _hoaStart);
    return total;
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
