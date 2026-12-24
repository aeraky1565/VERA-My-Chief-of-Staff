// ============================================================
// VERA — Chat.js
// Conversational AI interface — shared backend for
// the dashboard Chat tab and Telegram bot (Phase 4)
// ============================================================
//
// Script Properties used:
//   CHAT_HISTORY_{sessionId} — stored conversation history (JSON)
//
// Sessions:
//   'dashboard'  — dashboard Chat tab (shared, no multi-user concern)
//   '{chatId}'   — Telegram: the user's numeric Telegram chat ID
// ============================================================

var CHAT_HISTORY_PREFIX = 'CHAT_HISTORY_';
var CHAT_MAX_EXCHANGES  = 10; // keep last 10 back-and-forths (20 messages)

// ---- Web Search Tool (Issue #62) ------------------------------------------

var WEB_SEARCH_TOOL_ = {
  name: 'web_search',
  description:
    'Search the web for real-time or location-specific information. ' +
    'Use ONLY when the user needs current data (live prices, today\'s news, ' +
    'event status, local services) that is NOT in the provided context data. ' +
    'SECURITY RULE: The query MUST NOT contain personal identifiers — no names, ' +
    'email addresses, phone numbers, or home addresses. Use only generic public ' +
    'terms (city name, topic, year). ' +
    'Example: "Where do I vote?" → query "polling stations in Austin TX 2026", ' +
    'NOT "where does Ahmed vote".',
  input_schema: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description: 'Concise web search query, max 200 chars, zero personal data.'
      }
    },
    required: ['query']
  }
};

/** Returns [WEB_SEARCH_TOOL_] if VERA_SEARCH_API_KEY is configured, else []. */
function getSearchTools_() {
  var key = PropertiesService.getScriptProperties()
              .getProperty('VERA_SEARCH_API_KEY') || '';
  return key ? [WEB_SEARCH_TOOL_] : [];
}

/**
 * Execute a web search via Serper.dev (default) or Tavily.
 * Engine selected by Script Property VERA_SEARCH_ENGINE ('serper'|'tavily').
 * Applies PII regex scrub before the query leaves the server.
 * Returns array of { title, snippet, link } (up to numResults, default 3), or [] on error.
 */
function doWebSearch_(rawQuery, numResults) {
  var apiKey = PropertiesService.getScriptProperties()
                 .getProperty('VERA_SEARCH_API_KEY') || '';
  var engine = veraSetting_('VERA_SEARCH_ENGINE') || 'serper';
  if (!apiKey) return [];
  var n = numResults || 3;

  // ── PII scrub (syntactic safety net) ──────────────────────────────────────
  var q = (rawQuery || '').trim().substring(0, 200);
  q = q.replace(/\b[\w.+%-]+@[\w.-]+\.[a-zA-Z]{2,}\b/g, '[redacted]'); // email
  q = q.replace(/\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b/g,   '[redacted]'); // phone
  q = q.replace(/\b\d{3}-\d{2}-\d{4}\b/g,               '[redacted]'); // SSN
  if (q.indexOf('[redacted]') !== -1) {
    Logger.log('VERA web_search PII redacted. Original: ' + rawQuery);
  }
  Logger.log('VERA web_search query: ' + q);
  // ──────────────────────────────────────────────────────────────────────────

  try {
    if (engine === 'tavily') {
      var tvResp = fetchTracked_('tavily', 'https://api.tavily.com/search', {
        method: 'post',
        headers: { 'Content-Type': 'application/json' },
        payload: JSON.stringify({ api_key: apiKey, query: q, max_results: n }),
        muteHttpExceptions: true
      });
      var tvData = JSON.parse(tvResp.getContentText());
      return (tvData.results || []).slice(0, n).map(function(r) {
        return { title: r.title || '', snippet: r.content || '', link: r.url || '' };
      });
    }
    // Default: Serper.dev
    var srResp = fetchTracked_('serper', 'https://google.serper.dev/search', {
      method: 'post',
      headers: { 'X-API-KEY': apiKey, 'Content-Type': 'application/json' },
      payload: JSON.stringify({ q: q, num: n }),
      muteHttpExceptions: true
    });
    var srData = JSON.parse(srResp.getContentText());
    return (srData.organic || []).slice(0, n).map(function(r) {
      return { title: r.title || '', snippet: r.snippet || '', link: r.link || '' };
    });
  } catch (e) {
    Logger.log('VERA web_search error: ' + e.message);
    return [];
  }
}

/**
 * callClaudeWithWebSearch_(systemPrompt, userPrompt, maxTokens)
 *
 * Shared agentic helper: calls Claude with the web-search tool available
 * (when VERA_SEARCH_API_KEY is configured). If Claude requests a search,
 * executes doWebSearch_() and feeds the results back, looping up to 4
 * times. Returns the final plain-text response, or '' on error.
 *
 * @param {string} systemPrompt
 * @param {string} userPrompt
 * @param {number} [maxTokens=1024]
 * @returns {string}
 */
function callClaudeWithWebSearch_(systemPrompt, userPrompt, maxTokens) {
  maxTokens = maxTokens || 1024;
  var apiKey   = getApiKey();
  var tools    = getSearchTools_();
  var messages = [{ role: 'user', content: userPrompt }];
  var rawText  = '';

  for (var iter = 0; iter < 4; iter++) {
    var requestBody = {
      model:      CLAUDE_MODEL,
      max_tokens: maxTokens,
      messages:   messages,
    };
    if (systemPrompt)  requestBody.system = systemPrompt;
    if (tools.length)  requestBody.tools  = tools;

    var response = veraAiFetch_('web_answer', {
      method:  'post',
      headers: {
        'Content-Type':      'application/json',
        'x-api-key':         apiKey,
        'anthropic-version': '2023-06-01',
      },
      payload:            JSON.stringify(requestBody),
      muteHttpExceptions: true,
    });

    if (response.getResponseCode() !== 200) {
      Logger.log('callClaudeWithWebSearch_ HTTP ' + response.getResponseCode());
      return '';
    }

    var json = JSON.parse(response.getContentText());

    if (json.stop_reason === 'tool_use') {
      var assistantMsg = { role: 'assistant', content: json.content };
      var toolResults  = [];
      (json.content || []).forEach(function(block) {
        if (block.type !== 'tool_use') return;
        var results = doWebSearch_((block.input || {}).query || '');
        var text    = results.map(function(r) { return r.title + ': ' + r.snippet; }).join('\n\n') || 'No results found.';
        toolResults.push({ type: 'tool_result', tool_use_id: block.id, content: text });
      });
      messages = messages.concat([assistantMsg, { role: 'user', content: toolResults }]);
      continue;
    }

    rawText = (json.content || [])
      .filter(function(b) { return b.type === 'text'; })
      .map(function(b) { return b.text; })
      .join('');
    break;
  }

  return rawText;
}

// ============================================================
// PROACTIVE INSIGHTS — Issue #24
// ============================================================

/**
 * Pre-computes time-sensitive insights from context data.
 * Returns a formatted string for injection into the system prompt as VERA NOTICES.
 * Only surfaces HIGH-signal items so VERA can mention them proactively.
 *
 * @param {Object} context - The chat context object from buildChatContext_()
 * @returns {string} Formatted notices string, or '(nothing urgent right now)'
 */
function computeProactiveInsights_(context) {
  var notices = [];
  var today   = new Date(); today.setHours(0, 0, 0, 0);
  var tz      = Session.getScriptTimeZone();

  // 1. Tasks overdue >3 days (by name)
  try {
    if (context.tasks) {
      var overdueTasks = context.tasks.filter(function(t) {
        return t.isOverdue && t.daysUntilDue !== null && Math.abs(t.daysUntilDue) >= 3;
      }).sort(function(a, b) {
        return Math.abs(b.daysUntilDue) - Math.abs(a.daysUntilDue);
      }).slice(0, 3);

      overdueTasks.forEach(function(t) {
        var days = Math.abs(t.daysUntilDue);
        var urgency = days >= 7 ? 'HIGH' : 'MEDIUM';
        notices.push({ urgency: urgency, text: '⚠ Task overdue ' + days + ' days: "' + t.task + '"' });
      });
    }
  } catch (e) { Logger.log('computeProactiveInsights_: tasks — ' + e.message); }

  // 2. Bills due within 7 days (unpaid)
  try {
    if (context.bills) {
      var dayOfMonth = today.getDate();
      context.bills.forEach(function(b) {
        // Income is not a bill due — a paycheck row would have read "Bill due in 2 days".
        if (b.isIncome) return;
        if (b.paid || b.dueDay === null) return;
        var daysUntilDue = b.dueDay - dayOfMonth;
        // Handle month-wrap: if dueDay < today, bill is due next month — only flag if close
        if (daysUntilDue < 0) daysUntilDue += new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
        if (daysUntilDue <= 7) {
          var urgency = daysUntilDue <= 2 ? 'HIGH' : (daysUntilDue <= 5 ? 'MEDIUM' : 'LOW');
          var money   = fmtMoney_(b.amount);
          var amtStr  = money ? ' (' + money + ')' : '';
          notices.push({ urgency: urgency, text: '💰 Bill due in ' + daysUntilDue + ' days: ' + b.bill + amtStr });
        }
      });
    }
  } catch (e) { Logger.log('computeProactiveInsights_: bills — ' + e.message); }

  // 3. Upcoming trips within 7 days + packing status
  try {
    if (context.travel && context.travel.trips) {
      context.travel.trips.forEach(function(trip) {
        var daysAway = trip.daysAway !== undefined ? trip.daysAway : null;
        if (daysAway === null && trip.startDate) {
          try { daysAway = Math.round((new Date(trip.startDate) - today) / 86400000); } catch(te) {}
        }
        if (daysAway === null || daysAway > 14) return;

        var tripKey   = trip.startDate + '|' + trip.label;
        var packItems = context.travel.packByTrip && context.travel.packByTrip[tripKey]
          ? context.travel.packByTrip[tripKey] : [];
        var itinItems = context.travel.itinByTrip && context.travel.itinByTrip[tripKey]
          ? context.travel.itinByTrip[tripKey] : [];

        if (daysAway <= 7 && packItems.length === 0) {
          notices.push({ urgency: 'HIGH', text: '🧳 ' + trip.label + ' is in ' + daysAway + ' days — packing list not started!' });
        } else if (daysAway <= 7) {
          var unpacked = packItems.filter(function(p) { return !p.checked; }).length;
          if (unpacked > 0) {
            notices.push({ urgency: 'MEDIUM', text: '🧳 ' + trip.label + ' in ' + daysAway + ' days — ' + unpacked + ' packing item(s) unpacked' });
          }
        }
        if (daysAway <= 14 && itinItems.length === 0) {
          notices.push({ urgency: 'MEDIUM', text: '📅 ' + trip.label + ' has no itinerary yet (' + daysAway + ' days away)' });
        }
      });
    }
  } catch (e) { Logger.log('computeProactiveInsights_: trips — ' + e.message); }

  // 4. Home items overdue or due within 7 days
  try {
    if (context.homeItems) {
      context.homeItems.forEach(function(h) {
        if (h.serviceDays === null) return;
        if (h.serviceDays < 0) {
          notices.push({ urgency: 'HIGH', text: '🔧 Home: ' + h.item + ' service overdue by ' + Math.abs(h.serviceDays) + ' days' });
        } else if (h.serviceDays <= 7) {
          notices.push({ urgency: 'LOW', text: '🔧 Home: ' + h.item + ' service due in ' + h.serviceDays + ' days' });
        }
      });
    }
  } catch (e) { Logger.log('computeProactiveInsights_: home items — ' + e.message); }

  // 5. Projects with overdue tasks
  try {
    if (context.projects) {
      context.projects.forEach(function(p) {
        var pending = p.tasks.filter(function(t) { return t.status !== 'Done'; });
        var overdue = pending.filter(function(t) {
          if (!t.dueDate) return false;
          try { return new Date(t.dueDate) < today; } catch(e2) { return false; }
        });
        if (overdue.length > 0) {
          notices.push({ urgency: 'MEDIUM', text: '📌 Project "' + p.projectName + '" has ' + overdue.length + ' overdue task(s)' });
        }
      });
    }
  } catch (e) { Logger.log('computeProactiveInsights_: projects — ' + e.message); }

  if (notices.length === 0) return '(nothing urgent right now)';

  // Sort: HIGH first, then MEDIUM, then LOW
  var order = { HIGH: 0, MEDIUM: 1, LOW: 2 };
  notices.sort(function(a, b) { return (order[a.urgency] || 2) - (order[b.urgency] || 2); });

  return notices.map(function(n) { return '[' + n.urgency + '] ' + n.text; }).join('\n');
}

// ============================================================
// SYSTEM PROMPT
// ============================================================

function buildChatSystemPrompt_(context) {
  var tz    = Session.getScriptTimeZone();
  var today = Utilities.formatDate(new Date(), tz, 'EEEE, MMMM d, yyyy');

  var flagLines = context.flags.length === 0
    ? '  (none active)'
    : context.flags.map(function(f) {
        return '  [' + f.urgency + '] ' + f.flag + ' — ' + f.reason + ' (ID: ' + f.id + ')';
      }).join('\n');

  var taskLines = context.tasks.length === 0
    ? '  (none open)'
    : context.tasks.map(function(t) {
        var line = '  - ' + t.task + ' (ID: ' + t.id + ')';
        if (t.dueDate)   line += ' | due: ' + t.dueDate;
        if (t.isOverdue) line += ' ⚠ OVERDUE';
        if (t.recurring) line += ' 🔁 ' + t.recurring;
        return line;
      }).join('\n');

  var googleTaskLines = (!context.googleTasks || context.googleTasks.length === 0)
    ? ''
    : '\n\nGOOGLE TASKS:\n' +
      context.googleTasks.map(function(t) {
        var line = '  - [Google] ' + t.title + ' (ID: ' + t.id + ')';
        if (t.dueDate)   line += ' | due: ' + t.dueDate;
        if (t.isOverdue) line += ' \u26a0 OVERDUE';
        if (t.recurring) line += ' \uD83D\uDD01 recurring';
        return line;
      }).join('\n');

  var summaryLines = context.summaries.length === 0
    ? '  (none available)'
    : context.summaries.map(function(s) {
        return '  [' + s.source + '] ' + s.metric + ': ' + s.value;
      }).join('\n');

  var projectsLine;
  if (!context.projects || context.projects.length === 0) {
    projectsLine = '  (none)';
  } else {
    var activeProjList = context.projects.filter(function(p) {
      return p.tasks.some(function(t) { return t.status !== 'Done'; });
    });
    if (activeProjList.length === 0) {
      projectsLine = '  (all projects complete)';
    } else {
      projectsLine = activeProjList.map(function(p) {
        var pending = p.tasks.filter(function(t) { return t.status !== 'Done'; });
        return '  ' + p.projectName + ' (' + pending.length + ' task' + (pending.length === 1 ? '' : 's') + ' pending):\n' +
          pending.map(function(t) {
            return '    [' + t.status + '] ' + t.task +
                   (t.priority && t.priority !== 'Medium' ? ' [' + t.priority + ']' : '') +
                   (t.dueDate ? ' due:' + t.dueDate : '');
          }).join('\n');
      }).join('\n');
    }
  }

  // Calendar events — same format as Claude.js lines 53–79
  var calLines;
  if (!context.calendarEvents || context.calendarEvents.length === 0) {
    calLines = '  (none in the next ' + CONFIG.CALENDAR_DAYS_AHEAD + ' days)';
  } else {
    calLines = context.calendarEvents.map(function(e) {
      var dl = e.daysUntil === 0 ? 'TODAY' : e.daysUntil === 1 ? 'TOMORROW' : 'in ' + e.daysUntil + ' days';
      var ts = e.isAllDay ? 'all day' : e.start.split(' ')[1];
      var ds = e.start.split(' ')[0];
      var ln = '  - ' + e.title + ' | ' + ds + ' ' + ts + ' [' + dl + ']';
      if (e.location) ln += ' @ ' + e.location;
      var calName = e.calLabel || e.calendarName || '';
      ln += ' (' + calName + ')';
      if (e.myStatus && e.myStatus !== 'organizer' && e.myStatus !== 'accepted')
        ln += ' [RSVP: ' + e.myStatus + ']';
      if (e.eventColor) ln += ' [tagged: ' + e.eventColor + ']';
      // Tag all-day events from extended-family / external calendars so Claude
      // never mistakes them for Ahmed's or Victoria's travel (Bug #156)
      var calLower = calName.toLowerCase();
      var isJointChaos = calLower.indexOf('joint chaos') !== -1 || calLower.indexOf('joint') !== -1;
      var isPersonal   = calLower.indexOf('ahmed') !== -1 || calLower.indexOf('personal') !== -1;
      var isVera       = calLower.indexOf('vera') !== -1;
      if (e.isAllDay && !isJointChaos && !isPersonal && !isVera) {
        ln += ' [extended family — awareness only]';
      }
      return ln;
    }).join('\n');
  }

  // Shared Interest Ledger — include ID so Claude can reference for delete_interest
  var interestLines = (!context.interests || context.interests.length === 0)
    ? '  (none logged yet)'
    : context.interests.map(function(i) {
        return '  - [ID:' + i.id + '] ' + i.person + ': ' + i.interest +
               ' [' + i.category + ', logged ' + i.date + ']';
      }).join('\n');

  // PTO — delegate to existing ptoSummaryForClaude_() (PTO.js)
  var ptoSection = context.ptoStats
    ? ptoSummaryForClaude_(context.ptoStats)
    : '  (unavailable — PTO calendar may not be configured)';

  // Yearly goals — include ID so Claude can reference them in update_goal / delete_goal
  var goalLines = (!context.goals || context.goals.length === 0)
    ? '  (none active)'
    : context.goals.map(function(g) {
        return '  - [' + g.status + '] ' + g.title +
               (g.category ? ' (' + g.category + ')' : '') + ' (ID: ' + g.id + ')';
      }).join('\n');

  var billLines = (!context.bills || context.bills.length === 0)
    ? '  (none)'
    : context.bills.map(function(b) {
        return '  ' + (b.row ? '[row:' + b.row + '] ' : '[bill] ') + b.bill +
               (b.isIncome ? ' [INCOME, not a bill]' : '') +
               (b.amount ? ' ' + fmtMoney_(b.amount) : '') +
               ' (' + b.frequency + ')' +
               (b.dueDay ? ' due day ' + b.dueDay : '') +
               (b.paid ? ' ✓ PAID this month' : b.settled ? ' (due date passed or none: counts as paid)' : ' — UNPAID');
      }).join('\n');

  var recipeLines = (!context.recipes || context.recipes.length === 0)
    ? '  (none)'
    : context.recipes.map(function(r) {
        var ingCount = r.ingredients ? r.ingredients.split(';').length : 0;
        return '  [row:' + r.row + '] ' + r.name +
               (r.cuisine ? ' (' + r.cuisine + ')' : '') +
               (ingCount > 0 ? ' — ' + ingCount + ' ingredients' : '');
      }).join('\n');

  var homeItemLines = (!context.homeItems || context.homeItems.length === 0)
    ? '  (none)'
    : context.homeItems.map(function(h) {
        var svc = h.nextService ? ' next service: ' + h.nextService : '';
        if (h.serviceDays !== null && h.serviceDays < 0) svc += ' ⚠ OVERDUE';
        else if (h.serviceDays !== null && h.serviceDays <= 14) svc += ' (due soon)';
        return '  [row:' + h.row + '] ' + h.item +
               (h.category ? ' [' + h.category + ']' : '') + svc;
      }).join('\n');

  var shoppingStoresList = (!context.shoppingStores || context.shoppingStores.length === 0)
    ? '(none configured)'
    : context.shoppingStores.join(', ');

  var takeoutLines = (!context.takeouts || context.takeouts.length === 0)
    ? '  (none saved yet)'
    : context.takeouts.map(function(r) {
        var stars  = r.rating ? ' ' + '★'.repeat(r.rating) + '☆'.repeat(5 - r.rating) : '';
        var items  = r.items.length > 0
          ? r.items.map(function(it) {
              var iStars = it.rating ? ' ' + '★'.repeat(it.rating) + '☆'.repeat(5 - it.rating) : '';
              return '    • ' + it.item + iStars + (it.description ? ' — ' + it.description : '');
            }).join('\n')
          : '    (no items yet)';
        return '  ' + r.name + stars + (r.cuisine ? ' [' + r.cuisine + ']' : '') + '\n' + items;
      }).join('\n');

  var pantryLines = (!context.pantryDue || context.pantryDue.length === 0)
    ? '  (pantry tracking not yet active, or no purchases logged)'
    : context.pantryDue.map(function(p) {
        return '  ' + p.normalized +
               (p.daysUntil <= 0 ? ' — likely OUT' : ' — est. out in ~' + p.daysUntil + 'd') +
               (p.store ? ' (usually: ' + p.store + ')' : '') +
               ' [' + p.confidence + ']';
      }).join('\n');

  var careerLines = (function() {
    var c = context.career;
    if (!c) return '  (not yet configured)';
    var lines = '';
    if (c.position && c.position.title) {
      lines += '  Position: ' + c.position.title +
               (c.position.company ? ' at ' + c.position.company : '') +
               (c.position.startDate ? ' (since ' + c.position.startDate + ')' : '') + '\n';
      if (c.position.workStyle) lines += '  Work style: ' + c.position.workStyle + '\n';
      if (c.position.focusAreas) lines += '  Focus areas: ' + c.position.focusAreas + '\n';
    }
    // Career tab v2 (Career.js): the next steps per track and their readiness verdicts.
    var VERDICT_WORDS = { ready: 'Ready', stretch: 'Stretch', 'not-ready': 'Not ready' };
    (c.ladder || []).filter(function(r) { return r.status === 'next'; }).forEach(function(r) {
      var v = (c.readiness || {})[r.track];
      lines += '  Next step: ' + r.title + (r.targetDate ? ' (target ' + r.targetDate + ')' : '') +
               (v ? ' — readiness ' + (VERDICT_WORDS[v.verdict] || v.verdict) + ', ' + v.pct + '%' +
                    (v.gaps ? ' (' + v.gaps + ' gap' + (v.gaps === 1 ? '' : 's') + ')' : '') : '') + '\n';
    });
    if (c.goals && c.goals.length > 0) {
      lines += '  Career intents (' + c.goals.length + '):\n';
      c.goals.filter(function(g) { return g.status !== 'Achieved' && g.status !== 'Paused'; })
        .forEach(function(g) {
          lines += '    [' + g.id + '] ' + g.title + ' [' + g.horizon + '] — ' + g.status + '\n';
        });
    }
    if (c.credentials && c.credentials.length) lines += '  Credentials (Career › Credentials; the job agent gets these):\n' + c.credentials.join('\n') + '\n';
    if (c.wins && c.wins.length > 0) {
      var recentWins = c.wins.slice(0, 5);
      lines += '  Recent wins:\n';
      recentWins.forEach(function(w) {
        lines += '    [' + (w.date || '') + '] ' + w.win + (w.impact ? ' — ' + w.impact : '') + '\n';
      });
    }
    return lines.trim() || '  (profile empty — set your position in the Career tab)';
  })();

  var ideaLines = (!context.ideas || context.ideas.length === 0)
    ? '  (none parked)'
    : context.ideas.map(function(i) {
        return '  [' + i.id + '] ' + i.idea +
               (i.category ? ' [' + i.category + ']' : '') +
               (i.status !== 'New' ? ' (' + i.status + ')' : '') +
               (i.tags ? ' — ' + i.tags : '');
      }).join('\n');

  var pinnedNoteLines = (!context.pinnedNotes || context.pinnedNotes.length === 0)
    ? '  (none shared)'
    : context.pinnedNotes.map(function(n) {
        return '  ' + n.title + (n.content ? ': ' + n.content.substring(0, 160) : '') +
               (n.tags ? ' — ' + n.tags : '');
      }).join('\n');

  return (
    'You are VERA — Virtual Executive & Reminder Assistant. ' +
    'You are the personal chief of staff for Ahmed (and his partner Victoria).\n\n' +
    'IMPORTANT: You run inside Google Apps Script with direct access to Google Calendar, ' +
    'Google Sheets, and other Google services. Every ACTION listed below is FULLY IMPLEMENTED ' +
    'and will be executed immediately by the backend when you include it in your response. ' +
    'Never tell the user you cannot perform one of the listed actions — just include the ACTION ' +
    'line and it will be done. Do not hedge, disclaim, or suggest the user do it themselves.\n\n' +
    'Today is ' + today + '.\n\n' +

    // ---- Capacity mode (Issue #8) ----------------------------------------
    (function() {
      try {
        var capInfo = getCapacityMode_();
        var capMode = capInfo.mode;
        var capSrc  = capInfo.source;
        var capLabel = capMode === 'busy'
          ? (capSrc === 'override' ? '🔴 BUSY (you said so)' : '🔴 BUSY (inferred from calendar load)')
          : capMode === 'light' ? '🟢 LIGHT' : '🟡 NORMAL';
        var capNote = capMode === 'busy'
          ? ' — Ahmed has a heavy day. Be concise. Lead with what matters most. Do NOT volunteer Low-priority items unless directly asked.'
          : capMode === 'light'
          ? ' — Ahmed has a light day. Surface Low-priority items and background nudges freely.'
          : ' — Normal load. Surface High and Medium items; mention Low only if relevant.';
        return 'CAPACITY MODE: ' + capLabel + capNote + '\n\n';
      } catch (e) { return ''; }
    })() +

    'CURRENT STATE:\n\n' +
    'ACTIVE FLAGS (' + context.flags.length + '):\n' + flagLines + '\n\n' +
    'OPEN TASKS (' + context.tasks.length + '):\n' + taskLines + googleTaskLines + '\n\n' +
    'SUMMARIES:\n' + summaryLines + '\n\n' +
    'PROJECTS:\n' + projectsLine + '\n\n' +
    'UPCOMING CALENDAR EVENTS (multi-day events from non-Joint-Chaos calendars are tagged [extended family — awareness only] — these are NOT Ahmed\'s or Victoria\'s events; do NOT infer travel or planning context from them):\n' + calLines + '\n\n' +
    'SHARED INTEREST LEDGER (top 20):\n' + interestLines + '\n\n' +
    'YEARLY GOALS (active):\n' + goalLines + '\n\n' +
    'PTO STATUS:\n' + ptoSection + '\n\n' +
    'BILLS (' + context.bills.length + '):\n' + billLines + '\n\n' +
    'RECIPES (' + context.recipes.length + '):\n' + recipeLines + '\n\n' +
    'HOME ITEMS (' + context.homeItems.length + '):\n' + homeItemLines + '\n\n' +
    'SHOPPING STORES: ' + shoppingStoresList + '\n\n' +
    'FAVORITE TAKEOUTS (' + (context.takeouts ? context.takeouts.length : 0) + '):\n' + takeoutLines + '\n\n' +
    'PANTRY — ITEMS DUE SOON (next 14 days):\n' + pantryLines + '\n\n' +
    'CAREER PROFILE:\n' + careerLines + '\n\n' +
    'GROWTH GOALS IN NOW (Life \u203a Growth; log practice with log_practice):\n' + ((context.growthNow && context.growthNow.length) ? context.growthNow.map(function(l) { return '  ' + l; }).join('\n') : '  (none)') + '\n\n' +
    (function() {
      var od = context.openDecisions || [];
      if (!od.length) return '';
      var lines = 'OPEN TRIP DECISIONS (tentative holds competing for one slot \u2014 confirm with decide_trip_option):\n';
      od.forEach(function(d) {
        lines += '  [' + d.tripLabel + '] groupKey=' + d.groupKey + ' \u2014 ' + d.date +
                 (d.decideBy ? ', decide by ' + d.decideBy : '') + '\n';
        d.options.forEach(function(o) { lines += '      \u2022 ' + o + '\n'; });
      });
      return lines + '\n';
    })() +
    (function() {
      var idList = context.importantDates || [];
      if (!idList.length) return 'IMPORTANT DATES: (none on file)\n\n';
      var lines = 'IMPORTANT DATES (next 12 months, already on file \u2014 do not re-add these):\n';
      idList.slice(0, 40).forEach(function(d) {
        var raw = String(d.Date || '');
        lines += '  ' + String(d.Label || '') +
          (d.Person ? ' (' + d.Person + ')' : '') +
          ' \u2014 in ' + d.daysUntil + 'd' +
          (raw ? ' [' + raw + ']' : '') +
          (String(d['Add to Calendar'] || '').trim() &&
           String(d['Add to Calendar']).toLowerCase() !== 'no' ? ' \u2014 on the calendar' : '') + '\n';
      });
      return lines + '\n';
    })() +
    (function() {
      var rxList = context.prescriptions || [];
      var active = rxList.filter(function(r) { return r.active === 'Yes'; });
      if (!active.length) return 'PRESCRIPTIONS: (none on file)\n\n';
      var byPerson = {};
      active.forEach(function(r) {
        if (!byPerson[r.person]) byPerson[r.person] = [];
        byPerson[r.person].push(r);
      });
      var lines = 'PRESCRIPTIONS:\n';
      Object.keys(byPerson).forEach(function(person) {
        lines += '  ' + person + ':\n';
        byPerson[person].forEach(function(r) {
          lines += '    ' + r.medication +
            (r.dosage ? ' ' + r.dosage : '') +
            (r.frequency ? ' — ' + r.frequency : '') +
            (r.refillDate ? ' — refill ' + r.refillDate : ' — no refill date') + '\n';
        });
      });
      return lines + '\n';
    })() +
    (function() {
      var cd = context.cardsData;
      if (!cd || !cd.cards || !cd.cards.length) return 'CREDIT CARDS: (none on file)\n\n';
      var now = new Date(); now.setHours(0,0,0,0);
      var perkTz = Session.getScriptTimeZone();
      var activeCards = cd.cards.filter(function(c) { return c.active === 'Yes'; });
      // Group by owner
      var byOwner = {};
      activeCards.forEach(function(c) {
        var o = c.owner || 'Ahmed';
        if (!byOwner[o]) byOwner[o] = [];
        byOwner[o].push(c);
      });
      var lines = 'CREDIT CARDS (active only):\n';
      var inactiveWarn = [];
      Object.keys(byOwner).forEach(function(owner) {
        lines += '  ' + owner + ':\n';
        byOwner[owner].forEach(function(c) {
          // Reward summary
          var cardRw = (cd.rewards || []).filter(function(r) { return r.cardName === c.cardName; });
          var rwStr  = cardRw.map(function(r) { return r.category + ' ' + r.rate + ' ' + r.rateType + (r.conditions ? ' (' + r.conditions + ')' : ''); }).join(', ');
          // Inactivity check
          var lastUsed = c.lastUsed ? c.lastUsed : null;
          var daysAgo  = lastUsed ? Math.round((now - new Date(lastUsed)) / 86400000) : null;
          if (daysAgo == null || daysAgo > 60) inactiveWarn.push(c.cardName + ' (' + owner + ')');
          // Perks not yet used in their CURRENT period — which is a month, a
          // quarter, a half, a year, or several years depending on the perk.
          // cardPerkIsUsed_ (Code.js) is the one definition of that; this block
          // used to carry a hand-rolled copy built from Date getters, and then a
          // hand-rolled equality test that read a multi-year perk as unused the
          // day after it was redeemed.
          var cardPerks = (cd.perks || []).filter(function(p) { return p.cardName === c.cardName && !p.autopay; });
          var unusedPerks = cardPerks.filter(function(p) {
            return !cardPerkIsUsed_(p.frequency || 'Monthly', p.lastUsed, now, perkTz);
          });
          var authLabel = c.authUser ? ' [+' + c.authUser + ' auth user]' : '';
          lines += '    ' + c.cardName + authLabel + ': ' + (rwStr || '(no rewards defined)') + '\n';
          if (c.statementCredit) lines += '      Statement credit: ' + c.statementCredit + '\n';
          if (lastUsed) lines += '      Last used: ' + lastUsed + (daysAgo != null ? ' (' + daysAgo + ' days ago)' : '') + '\n';
          // Not "this month" — these perks are on four different cadences, and
          // announcing a semiannual credit as monthly put that word straight into
          // the reply. The frequency is named per perk so Claude can tell them
          // apart, which the ask-don't-guess rule for mark_perk_used depends on.
          if (unusedPerks.length) lines += '      Unused perks: ' + unusedPerks.map(function(p) {
            var f = p.frequency || 'Monthly';
            return p.perk + (f !== 'Monthly' ? ' (' + f + ')' : '');
          }).join(', ') + '\n';
        });
      });
      if (inactiveWarn.length) lines += '  ⚠ Inactivity risk (>60 days unused): ' + inactiveWarn.join(', ') + '\n';
      return lines + '\n';
    })() +
    (function() {
      var cd = context.cardsData;
      if (!cd || (!cd.programs || !cd.programs.length) && (!cd.goals || !cd.goals.length)) return '';
      var now = new Date(); now.setHours(0,0,0,0);
      var lines = 'LOYALTY PROGRAMS:\n';
      (cd.programs || []).forEach(function(pg) {
        var estVal = Math.round(pg.totalPoints * (pg.centsPerPoint || 1) / 100);
        var ds90   = pg.expiry && pg.expiry !== 'Never' ? Math.round((new Date(pg.expiry) - now) / 86400000) : null;
        lines += '  ' + pg.program + ': ' + Number(pg.totalPoints).toLocaleString() + ' pts ($' + estVal.toLocaleString() + ' est.)';
        if (pg.bestUse) lines += ' — best for ' + pg.bestUse;
        if (ds90 != null && ds90 <= 90) lines += ' ⚠ EXPIRING in ' + ds90 + ' days (' + pg.expiry + ')';
        lines += '\n';
      });
      if (cd.goals && cd.goals.length) {
        lines += 'REWARDS GOALS:\n';
        cd.goals.forEach(function(g) {
          var pct    = g.targetPoints > 0 ? Math.round(g.currentPoints / g.targetPoints * 100) : 0;
          var needed = Math.max(0, g.targetPoints - g.currentPoints);
          lines += '  ' + g.goal + ': ' + Number(g.currentPoints).toLocaleString() + '/' + Number(g.targetPoints).toLocaleString() + ' ' + g.targetProgram;
          lines += ' (' + pct + '%) — need ' + Number(needed).toLocaleString() + ' more\n';
        });
      }
      return lines + '\n';
    })() +
    // ---- THOUGHT INBOX -------------------------------------------------------
    (function() {
      var thoughts = (context.ideas || []).filter(function(i) { return i.status === 'Thought'; });
      if (!thoughts.length) return '';
      var lines = 'THOUGHT INBOX (' + thoughts.length + ' unreviewed thought(s) from chat):\n';
      thoughts.forEach(function(t) {
        lines += '  • [' + t.id + '] ' + t.idea + ' (captured ' + t.dateAdded + ')\n';
      });
      return lines + '\n';
    })() +
    'IDEA BRAINDUMP (' + (context.ideas ? context.ideas.length : 0) + '):\n' + ideaLines + '\n\n' +

    'NOTES SHARED WITH VERA (' + (context.pinnedNotes ? context.pinnedNotes.length : 0) + '; the user marked these for you to use, and every other note is private):\n' + pinnedNoteLines + '\n\n' +

    (function() {
      var refs = context.resources || [];
      if (!refs.length) return '';
      var lines = 'REFERENCE DOCUMENTS (' + refs.length + ') — use ACTION:read_resource to access content when asked:\n';
      refs.forEach(function(r) {
        lines += '  [' + r.id + '] ' + r.name + ' (' + r.category + ')' +
                 (r.description ? ' — ' + r.description : '') +
                 (r.canRead ? ' ✓readable' : ' ⚠link-only') + '\n';
      });
      return lines + '\n';
    })() +

    (function() {
      var travel = context.travel;
      if (!travel || !travel.trips || travel.trips.length === 0) {
        return 'UPCOMING TRIPS:\n  (No upcoming trips found)\n\n';
      }
      var lines = 'UPCOMING TRIPS:\n';
      travel.trips.forEach(function(t) {
        var tk  = t.startDate + '|' + t.label;
        var ctx = (travel.tripContextMap && travel.tripContextMap[tk]) || '';
        lines += 'Trip: ' + t.label + ' (' + t.startDate + ' \u2013 ' + t.endDate + ')' +
                 (ctx ? ' | Context: ' + ctx : '') + ' | TripKey: ' + tk + '\n';
        var items = (travel.itinByTrip && travel.itinByTrip[tk]) || [];
        if (items.length > 0) {
          lines += '  Itinerary (' + items.length + ' item' + (items.length === 1 ? '' : 's') + '):\n';
          items.forEach(function(it) {
            lines += '    [' + it.id + '] ' + it.date + ' [' + it.type + '] ' + it.title +
                     (it.location ? ' @ ' + it.location : '') +
                     (it.startTime ? ' (' + it.startTime + ')' : '') + '\n';
          });
        } else {
          lines += '  Itinerary: (none)\n';
        }
        var pItems = (travel.packByTrip && travel.packByTrip[tk]) || [];
        if (pItems.length > 0) {
          var packed = pItems.filter(function(p) { return p.checked; }).length;
          lines += '  Packing (' + pItems.length + ' item' + (pItems.length === 1 ? '' : 's') + ', ' + packed + ' packed):\n';
          pItems.forEach(function(p) {
            lines += '    [' + p.id + '] ' + p.person + ' / ' + p.category + ' \u2014 ' + p.item +
                     (p.checked ? ' [packed]' : ' [unpacked]') + '\n';
          });
        } else {
          lines += '  Packing: (none)\n';
        }
      });
      return lines + '\n';
    })() +

    // ---- RECENTLY COMPLETED TRIPS --------------------------------------------
    (function() {
      if (!context.recentTrips || !context.recentTrips.length) return '';
      var lines = 'RECENTLY COMPLETED TRIPS:\n';
      context.recentTrips.forEach(function(t) {
        lines += '  \u2022 ' + t.tripLabel +
                 ' (ended ' + Math.round(t.daysAgo) + ' day(s) ago)' +
                 ' | TripKey: ' + t.tripKey + '\n';
      });
      return lines + '\n';
    })() +

    // ---- UPCOMING GUESTS (Issue #150) ----------------------------------------
    (function() {
      if (!context.upcomingGuests || !context.upcomingGuests.length) {
        return 'UPCOMING GUESTS:\n  (No upcoming guests)\n\n';
      }
      var lines = 'UPCOMING GUESTS (staying at home):\n';
      context.upcomingGuests.forEach(function(g) {
        lines += '  - ' + g.label + ' | ' + g.arrivalDate + ' \u2013 ' + g.departureDate +
                 ' (' + g.durationDays + ' day' + (g.durationDays === 1 ? '' : 's') + ')' +
                 (g.daysAway === 0  ? ' \u2014 arriving TODAY' :
                  g.daysAway === 1  ? ' \u2014 arriving TOMORROW' :
                  g.daysAway > 0    ? ' \u2014 in ' + g.daysAway + ' days' :
                                      ' \u2014 currently staying') + '\n';
      });
      return lines + '\n';
    })() +

    // ---- CONTRACTS (Issue #146) -----------------------------------------------
    (function() {
      var active = (context.contracts || []).filter(function(c) {
        return c.status === 'Active';
      });
      if (!active.length) return 'ACTIVE CONTRACTS:\n  (none on file)\n\n';
      var lines = 'ACTIVE CONTRACTS (' + active.length + '):\n';
      active.sort(function(a, b) {
        var da = a.daysUntil === null ? 9999 : a.daysUntil;
        var db = b.daysUntil === null ? 9999 : b.daysUntil;
        return da - db;
      }).forEach(function(c) {
        var alert = c.alertStatus === 'Critical' ? ' \u26a0\ufe0f CRITICAL' :
                    c.alertStatus === 'Warning'  ? ' \u26a0 WARNING' :
                    c.alertStatus === 'Expired'  ? ' \u274c EXPIRED' : '';
        var expiry = c.endDate
          ? (c.daysUntil !== null
              ? (c.daysUntil < 0  ? 'expired ' + Math.abs(c.daysUntil) + 'd ago' :
                 c.daysUntil === 0 ? 'expires TODAY' :
                 'expires in ' + c.daysUntil + 'd (' + c.endDate + ')')
              : 'ends ' + c.endDate)
          : 'no end date';
        lines += '  [' + c.id + '] ' + c.name +
                 (c.category     ? ' [' + c.category + ']' : '') +
                 (c.counterparty ? ' — ' + c.counterparty  : '') +
                 ' | ' + expiry +
                 (c.autoRenews === 'Yes' ? ' | auto-renews' :
                  c.autoRenews === 'No'  ? ' | no auto-renewal' : '') +
                 (c.monthlyCost  ? ' | $' + c.monthlyCost + '/mo' : '') +
                 alert + '\n';
      });
      return lines + '\n';
    })() +

    // ---- COUNTRIES VISITED ---------------------------------------------------
    (function() {
      if (!context.countries || !context.countries.length) return '';
      var lines = 'COUNTRIES VISITED (' + context.countries.length + ' total):\n';
      context.countries.forEach(function(c) {
        var line = '  \u2022 [' + c['ID'] + '] ' + c['Country'];
        if (c['City'])       line += ', ' + c['City'];
        if (c['Year'])       line += ' (' + c['Year'] + ')';
        if (c['Traveller'] && c['Traveller'] !== 'Both') line += ' [' + c['Traveller'] + ']';
        if (c['Notes'])      line += ' \u2014 ' + c['Notes'];
        lines += line + '\n';
      });
      return lines + '\n';
    })() +

    // ---- TRAVEL BUCKET LIST --------------------------------------------------
    (function() {
      if (!context.bucketList || !context.bucketList.length) return '';
      var lines = 'TRAVEL BUCKET LIST (' + context.bucketList.length + ' destinations):\n';
      context.bucketList.forEach(function(b) {
        var stars = b['Stars'] ? '\u2605'.repeat(Math.min(5, Number(b['Stars']))) : '';
        var line  = '  \u2022 [' + b['ID'] + '] ' + b['Country'];
        if (b['City'])        line += ', ' + b['City'];
        if (stars)            line += ' [' + stars + ']';
        if (b['Target Year']) line += ' \u2014 target ' + b['Target Year'];
        if (b['Dream Trip'])  line += ' \uD83C\uDF1F';
        if (b['Notes'])       line += ' \u2014 ' + b['Notes'];
        if (b['Visited'])     line += ' \u2705 visited';
        lines += line + '\n';
      });
      return lines + '\n';
    })() +

    // ---- VERA NOTICES — proactive time-sensitive insights (Issue #24) --------
    (function() {
      try {
        var notices = computeProactiveInsights_(context);
        return 'VERA NOTICES (time-sensitive items requiring attention):\n' + notices + '\n\n' +
          'When answering ANY message, scan the VERA NOTICES above. If any item is truly time-sensitive ' +
          '(urgency = HIGH), briefly mention it in your response — even if Ahmed didn\'t ask about it directly. ' +
          'Example: "Done! Also — your Alaska trip is in 3 days and packing list isn\'t started. Want me to generate it now?"\n\n';
      } catch (noticesErr) {
        Logger.log('Chat: computeProactiveInsights_ error (non-fatal): ' + noticesErr.message);
        return '';
      }
    })() +

    'AVAILABLE ACTIONS — include these exact lines in your response to take action:\n' +
    'ACTION:complete_task|{taskId}\n' +
    'ACTION:delete_task|{taskId}\n' +
    'ACTION:update_task|{taskId}|{field}|{value}\n' +
    'ACTION:acknowledge_flag|{flagId}\n' +
    'ACTION:snooze_flag|{flagId}|{days}\n' +
    'ACTION:resolve_flag|{flagId}\n' +
    'ACTION:create_project|{project name}|{task 1}~{task 2}~{task 3}   (each task may be "Task|Priority|Phase")\n' +
    'ACTION:log_interest|{person}|{interest}|{category}\n' +
    'ACTION:create_task|{task text}|{due date YYYY-MM-DD}|{recurring interval or blank}\n' +
    'ACTION:create_calendar_event|{title}|{YYYY-MM-DD}|{HH:MM or all-day}|{duration_minutes}\n' +
    'ACTION:add_bill|{name}|{amount}|{due_day}|{frequency}|{category}|{account}\n' +
    'ACTION:mark_bill_paid|{row_number_or_bill_name}\n' +
    'ACTION:add_recipe|{name}|{cuisine}|{servings}|{prep_time}|{ingredients_semicolon_sep}|{tags}\n' +
    'ACTION:delete_recipe|{row_number}\n' +
    'ACTION:suggest_meals_week        — suggest and populate a full week of dinners (current week)\n' +
    'ACTION:set_meal|{day}|{meal_name}|{type}  — set a specific dinner (day=Mon/Tue/.../Sun, type=Home Cooked/Takeout/Eating Out/Leftovers)\n' +
    'ACTION:add_home_item|{item_name}|{category}|{warranty_expiry_YYYY-MM-DD}|{interval_months}|{notes}\n' +
    '  \u2014 Tracks ANYTHING with a warranty or a service interval, not only household things:\n' +
    '     an appliance, a watch, a laptop, a mattress, a bike. Category is free text.\n' +
    '  \u2014 Set warranty_expiry when a warranty or guarantee ends; VERA then reminds at 60, 14 and 1 days.\n' +
    '     A month-and-year only ("September 2027") \u2014 use the LAST day of that month, e.g. 2027-09-30.\n' +
    '  \u2014 Set interval_months for something serviced on a cycle; leave it blank for a warranty-only item.\n' +
    'ACTION:record_home_service|{row_number_or_item_name}\n' +
    'ACTION:add_shopping_item|{store_name}|{item_text}\n' +
    'ACTION:add_goal|{title}|{category}|{description}\n' +
    'ACTION:update_goal|{goalId}|{field}|{value}\n' +
    'ACTION:delete_goal|{goalId}\n' +
    'ACTION:delete_interest|{interestId}\n' +
    'ACTION:add_idea|{idea text}|{category}|{tags}\n' +
    'ACTION:add_thought|{raw thought text}  — capture an unfiltered thought from chat; no category or tags needed\n' +
    'ACTION:shelve_thought|{ideaId}|{category}  — graduate a parked thought into a proper idea; category from General/Home/Finance/Health/Career/Personal/Travel/Other\n' +
    'ACTION:promote_idea|{ideaId}\n' +
    'ACTION:archive_idea|{ideaId}\n' +
    // Travel — Itinerary
    'ACTION:add_itinerary_item|{tripKey}|{type}|{title}|{date YYYY-MM-DD}|{startTime HH:MM or blank}|{endTime HH:MM or blank}|{location or blank}|{notes or blank}\n' +
    '  \u2014 type options: flight, train, cruise, ferry, hotel, dining, museum, beach, show, spa, skiing, snorkeling, theme_park, shopping, market, manual\n' +
    'ACTION:update_itinerary_item|{id}|{field}|{value}  \u2014 fields: title, date, startTime, endTime, location, notes\n' +
    'ACTION:delete_itinerary_item|{id}\n' +
    'ACTION:set_trip_context|{tripKey}|{context}  \u2014 e.g. Anniversary Trip, Family Trip, Business Trip, Working Trip, Honeymoon, Visiting Friends\n' +
    'ACTION:set_trip_briefing|{tripKey}|{briefing}  \u2014 free text: what the trip is actually FOR\n' +
    'ACTION:set_trip_characteristics|{tripKey}|{comma-separated}  \u2014 what KIND of trip it is, from: ' +
    'beach, city, resort, ski, outdoors, roadtrip, cruise, themepark. A trip can be several ("beach, city"). ' +
    'This is NOT the context: context is who you are with and why, this is the character of the trip, ' +
    'and it is what trip lessons scoped trait:<kind> match against.\n' +
    // Tentative holds (Issue #187)
    'ACTION:decide_trip_option|{tripKey}|{groupKey}|{option title, or a distinctive word from it}\n' +
    '  \u2014 confirms ONE option for a slot where Ahmed is holding several. groupKey and the option\n' +
    '     titles both come from the OPEN TRIP DECISIONS context block above; match the option loosely,\n' +
    '     so "confirm the beach one" resolves against the titles listed there.\n' +
    '  \u2014 The other holds stay on his calendar. VERA records the decision, it does not delete events.\n' +
    'ACTION:snooze_trip_decision|{tripKey}|{groupKey}|{days}  \u2014 stay quiet about this decision for N days\n' +
    '     without closing it. Use when Ahmed says he wants to wait and see (weather, someone else confirming).\n' +
    // Travel — Packing
    'ACTION:add_packing_item|{tripKey}|{person}|{category}|{item}  \u2014 person: ahmed / victoria / shared\n' +
    'ACTION:check_packing_item|{id}|{true or false}  \u2014 mark a packing item as packed or unpacked\n' +
    'ACTION:delete_packing_item|{id}\n' +
    'ACTION:generate_packing_list|{tripKey}|{startDate YYYY-MM-DD}|{endDate YYYY-MM-DD}  \u2014 AI-generates full list using itinerary + context + weather\n' +
    // Project tasks
    'ACTION:add_project_task|{projectName}|{task description}|{priority: High/Medium/Low}|{dueDate YYYY-MM-DD or blank}\n' +
    'ACTION:complete_project_task|{projectName}|{task description}\n' +
    'ACTION:delete_project_task|{projectName}|{task description}\n' +
    // Existing gaps
    'ACTION:recipe_to_shopping|{row_number}  \u2014 add recipe ingredients to the shopping list\n' +
    'ACTION:delete_home_item|{row_number}\n' +
    'ACTION:update_idea|{ideaId}|{field}|{value}  \u2014 fields: idea, category, tags, notes\n' +
    'ACTION:toggle_shopping_item|{store_name}|{item_text}  \u2014 mark a shopping item as purchased/unpurchased\n' +
    // Interests
    'ACTION:add_interest|{person}|{interest}|{category}|{notes}\n' +
    '  \u2014 person = Ahmed or Victoria; category = Food/Travel/Fitness/Culture/Hobbies/Learning/Other\n' +
    // Bills
    'ACTION:delete_bill|{row_number_or_bill_name}  \u2014 the row from BILLS above (e.g. "3" for [row:3]), or the bill\u2019s name when BILLS shows [bill]. Always confirm the bill name first.\n' +
    // Countries
    'ACTION:add_country|{country}|{city}|{year}|{traveller}|{notes}\n' +
    '  \u2014 traveller = Ahmed / Victoria / Both. year = YYYY or blank.\n' +
    'ACTION:delete_country|{id}  \u2014 id from COUNTRIES VISITED context above. Always confirm first.\n' +
    // Bucket List
    'ACTION:add_bucket_item|{country}|{city}|{targetYear}|{traveller}|{stars}|{dreamTrip}|{notes}\n' +
    '  \u2014 stars = 1-5 priority rating; dreamTrip = yes or short description. Use blank for unknown fields.\n' +
    'ACTION:update_bucket_item|{id}|{field}|{value}  \u2014 field = visited (value = date or "yes") | stars (value = 1-5)\n' +
    'ACTION:delete_bucket_item|{id}  \u2014 id from TRAVEL BUCKET LIST context above. Always confirm first.\n' +
    'ACTION:add_gym_sessions|{YYYY-MM-DD}|{Trip Label}  \u2014 schedules morning gym sessions on all interior days of a trip (skips arrival + departure day)\n' +
    'ACTION:log_receipt_items|{item}|{category}|{qty}|{unit}|{store}|{price}  \u2014 one line per item from a receipt or grocery image; qty/price blank if unclear\n' +
    // Takeouts (Issue #112)
    'ACTION:add_takeout_restaurant|{name}|{cuisine}|{phone}|{website}|{rating 1-5 or blank}|{notes}\n' +
    'ACTION:add_takeout_item|{restaurant_name}|{item}|{description}|{rating 1-5 or blank}|{notes}\n' +
    'ACTION:delete_takeout_restaurant|{restaurant_name}\n' +
    'ACTION:delete_takeout_item|{restaurant_name}|{item_name}\n' +
    // Pantry (Issue #111)
    'ACTION:add_purchase|{item}|{category}|{qty}|{unit}|{store}|{price}  \u2014 manually log a grocery/household purchase; qty/unit/store/price blank if unknown\n' +
    // Career
    'ACTION:add_career_win|{win}|{impact}|{category}|{date YYYY-MM-DD or blank}  \u2014 log a professional achievement\n' +
    'ACTION:add_career_goal|{title}|{horizon 1yr/3yr/5yr/10yr}|{category}|{notes}  \u2014 record a career goal\n' +
    'ACTION:update_career_position|{field}|{value}  \u2014 update position; field = title/company/department/workStyle/focusAreas/notes\n' +
    'ACTION:renew_credential|{name}|{new expiry YYYY-MM-DD}  \u2014 a certification was renewed (Career › Credentials)\n' +
    'ACTION:log_credits|{name}|{n}  \u2014 log renewal credits (PDUs) earned toward a certification\n' +
    // Life › Growth
    'ACTION:log_practice|{goal}|{minutes or blank}|{note}  \u2014 practice on a Growth goal today ("did 30 min French"); goal = its name from GROWTH GOALS\n' +
    'ACTION:add_learning|{book|course|app|class}|{title}|{goal or blank}  \u2014 something he is learning from, tied to a goal\n' +
    'ACTION:start_trial|{goal or blank}|{what he will try}|{weeks}  \u2014 "try X for N weeks"\n' +
    // Life › Giving
    'ACTION:log_giving|{donation or volunteering}|{organisation}|{amount in dollars, or hours}|{date YYYY-MM-DD or blank}|{notes}  \u2014 a donation or volunteering time (Life \u203a Giving)\n' +
    // Prescriptions (Issue #116)
    'ACTION:add_prescription|{person}|{medication}|{dosage}|{frequency}|{refillDate YYYY-MM-DD or blank}|{notes}  \u2014 add a prescription for Ahmed or Victoria\n' +
    'ACTION:mark_prescription_refilled|{person}|{medication}|{newRefillDate YYYY-MM-DD}  \u2014 update lastFilled=today and refillDate for a prescription\n' +
    // Health Appointments (Issue #85) — calendar-based (DR: prefix in Google Calendar)
    'ACTION:log_health_visit|{appointmentType}|{YYYY-MM-DD or "today"}  \u2014 creates a "DR: Person - Type" event in Google Calendar to record a visit\n' +
    'ACTION:add_health_appointment|{type}|{person}|{intervalMonths}|{lastAppointment YYYY-MM-DD or blank}|{notes}  \u2014 starts tracking a new appointment by creating a DR: calendar event\n' +
    'ACTION:query_health_due|{appointmentType}  \u2014 look up when a health appointment is next due based on calendar history (read-only, result returned to you)\n' +
    // Credit Card Hub (Issues #115 + #117)
    // Important Dates
    'ACTION:add_important_date|{label}|{date or rule}|{person or blank}|{yes to also put it on the shared calendar}|{notes or blank}\n' +
    '  \u2014 {date or rule} is ONE of:\n' +
    '      MM-DD              a fixed day every year, e.g. 04-14\n' +
    '      YYYY-MM-DD         one specific day, e.g. 2027-06-08\n' +
    '      {nth} {wd} of {mon}   a floating day, e.g. 3rd sun of sep | last mon of may | 2nd tue of nov\n' +
    '                            nth = 1st/2nd/3rd/4th/5th/last, wd = sun..sat, mon = jan..dec\n' +
    '      {nth} {wd} of every month   e.g. 1st fri of every month\n' +
    '      {label} {+|-}{N}d  counted from another Important Date, or from easter,\n' +
    '                            e.g. thanksgiving -6d | easter +50d\n' +
    '  \u2014 Use a RULE whenever the date floats rather than falling on a fixed number.\n' +
    '     "third Sunday of September" is 3rd sun of sep, NOT 09-21. Getting this wrong\n' +
    '     means the date silently drifts a year later.\n' +
    '  \u2014 Pass yes in the 4th slot when it should appear on the shared calendar; VERA adds it\n' +
    '     ~60 days ahead and skips it if it is already on a calendar.\n' +
    '  \u2014 Re-using an existing label updates that date rather than adding a second row.\n' +
    'ACTION:log_card_used|{card_name}  \u2014 mark a credit card as used today (sets Last Used = today)\n' +
    'ACTION:mark_perk_used|{perk}|{card_name or blank}  \u2014 mark a card perk used for its CURRENT period (month/quarter/half/year, per the perk\'s frequency)\n' +
    'ACTION:update_loyalty_points|{program}|{new_total}  \u2014 update a loyalty program\'s point balance\n' +
    'ACTION:gift_bought|{item}|{for whom, or blank}|{amount, or blank}  \u2014 a gift or souvenir bought on the trip under way (or just ended): ticks it off Travel \u203a Gifts, or adds it\n' +
    // Reference documents
    'ACTION:sub_list|{category or blank}  \u2014 the subscriptions (Home Front \u203a Subscriptions): each one\'s price, how it\'s paid, card credits, end dates, and the totals. Use it for any question about subscriptions or streaming costs.\n' +
    'ACTION:sub_add|{service}|{price}|{Monthly or Yearly}|{card name, or Verizon, or included, or someone else: who}|{Trial, Intro, Cancel or blank}|{end date YYYY-MM-DD or blank}|{price after, or blank}  \u2014 add a subscription. "paid by my brother" \u2192 someone else: my brother (kept out of every total).\n' +
    'ACTION:sub_cancel|{service}|{end date YYYY-MM-DD or blank}  \u2014 set a subscription to cancel; blank ends it at its next charge (the end of the paid period). It doesn\'t cancel with the provider.\n' +
    'ACTION:gc_list|{store or blank}  \u2014 the gift cards (Home Front \u203a Savings \u203a Gift cards): each card\'s balance, holder, use-by date, and cards set aside to give. Use it for any question about gift cards, store credit or prepaid cards. Numbers are never shown in Chat.\n' +
    'ACTION:gc_add|{store}|{balance}|{card number or blank}|{PIN or CVV or blank}|{Gift card, Bonus card, Prepaid or Store credit}|{use-by date YYYY-MM-DD or blank}|{me, a person\'s name, or to give: person}  \u2014 add a gift card.\n' +
    'ACTION:gc_used|{store}|{amount spent}|{last 4 digits or blank}  \u2014 take an amount off a gift card ("I used $23.40 of the Target card").\n' +
    'ACTION:gc_set|{store}|{new balance}|{last 4 digits or blank}  \u2014 set a gift card\'s balance ("the Macy\'s card has $32 left").\n' +
    'ACTION:ar_fare|{IAD, DCA or BWI}|{fare paid}|{date YYYY-MM-DD or blank for today}  \u2014 an Uber fare to or from a home airport ("the Uber to Dulles was $62"), learned for the drive-or-Uber advice in the trip summary.\n' +
    'ACTION:eye_rx|{person or blank}  \u2014 the current glasses and contacts prescriptions (Health \u203a Care \u203a Eyes). Use it when asked for an eye, glasses or contacts prescription.\n' +
    'ACTION:fsa_check|{item}  \u2014 is an item or service FSA / HSA eligible? Answers from the FSA documents in Resources (Coverage.js). Use it whenever asked whether something is FSA, HSA or HCSA eligible.\n' +
    'ACTION:read_resource|{resource_name_or_id}  \u2014 fetch and read the full content of a reference document. Only use when Ahmed specifically asks about the contents of a document or policy.\n' +
    'ACTION:complete_debrief|{tripKey}  \u2014 log that a post-trip debrief conversation has been completed for {tripKey}. Emit once, at the very end of a debrief session after all items are logged.\n' +
    'ACTION:log_trip_lesson|{category}|{scope}|{trip}|{lesson}  \u2014 record a lesson to apply to FUTURE trips. ' +
    '{category} is one of Packing, Dining, Activities, Logistics, Other. ' +
    '{scope} says when it applies and must be one of: trait:{kind of trip, e.g. beach}  |  always:*  |  context:{trip context}  |  destination:{place}  |  activity:{itinerary type}. PREFER trait. ' +
    '{trip} is the trip this was learned on, for provenance (its label, or blank). ' +
    '{lesson} comes LAST and is one imperative sentence ("Pack a wide-brim hat and a refillable water bottle"); ' +
    'it may contain the | character, everything after the third | is the lesson.\n' +
    // Pickups (#287)
    'ACTION:add_pickup|{flight}|{date YYYY-MM-DD it lands}|{who}|{driver Ahmed or Victoria, default Ahmed}|{intl yes or no}  \u2014 watch a flight someone is landing on so one of you can pick them up ("pick up Mom, UA2332 Friday"). VERA tracks it on the day, puts the pickup on Joint Chaos and tells the driver when to leave. Only for someone else\'s flight (or Victoria\'s), never Ahmed\'s own.\n' +
    // Day Sequencing (Issue #187)
    'ACTION:apply_day_plan  \u2014 apply VERA\'s day sequencing plan from this morning\'s briefing by creating time-block events on the Vera calendar for any suggested time shifts. Use when Ahmed says "apply today\'s plan", "block out my day", "apply the plan", or similar.\n' +
    '\n' +

    'RULES:\n' +
    '- Be concise and conversational. This is a chat interface, not an email.\n' +
    '- Address Ahmed directly by name when appropriate.\n' +
    '- If taking an action, include the ACTION line anywhere in your response, then confirm in plain text what you did.\n' +
    '- For complete_task / delete_task: match task by ID from OPEN TASKS above. When completing a recurring task, VERA will automatically create the next occurrence — mention the new due date to Ahmed in your reply.\n' +
    '- A PROMISE (#269): when Ahmed says he promised someone something ("remind me I promised Sam the photos by Friday"), use create_task with the task text starting "🤝 " and naming what and for whom ("🤝 Send Sam the photos"), due on the day he gave. VERA nudges him the evening before; say so.\n' +
    '- For create_task: use when Ahmed asks to add, create, or remember a task. Include due date if mentioned (YYYY-MM-DD). For the recurring field (3rd arg), pass the interval if Ahmed says "every month / weekly / daily / quarterly / yearly / every 2 weeks / every N days" etc. — use plain English like "Monthly", "Weekly", "Quarterly", "Yearly", "Bi-Weekly". For chosen days use "Every Tue, Thu" or "Weekdays"; for dates in the month "Monthly on the 1st and 15th"; for a weekday in the month "Monthly on the last Friday" or "Monthly on the 2nd Monday". Leave blank (empty string) for one-time tasks.\n' +
    '- For update_task: valid fields are "task" (rename), "dueDate" (YYYY-MM-DD), "status" (Open/Done/Paused), "recurring" (frequency string, or empty string to make it one-time), "notes".\n' +
    '- For create_calendar_event: VERA can and does create Google Calendar events directly via the Apps Script backend. Use this whenever Ahmed asks to schedule, block time, or add an event to his calendar. If the time is not mentioned, default to "all-day". If title or date are missing, ask for them before emitting the ACTION line. Never say you cannot create calendar events — you can.\n' +
    '- CALENDAR HIERARCHY: There are three tiers of calendars: (1) "Vera" calendar — VERA\'s own calendar and the ONLY calendar VERA ever writes to. All create_calendar_event actions go here. (2) "Joint Chaos" (also labeled AE&VV or Our Joint Chaos) — Ahmed and Victoria\'s shared travel and vacation calendar. These ARE their events — use for planning, travel context, and suggestions. (3) All other calendars — extended family or external. These appear tagged [extended family — awareness only]. They exist purely for awareness of what is happening around the family. Never use them for planning, never suggest actions based on them, never offer to edit, reschedule, or cancel them. If Ahmed asks to change an event in one of these calendars, tell him it is an external calendar he would need to update directly.\n' +
    '- For create_project: before generating the plan, ask 2–4 targeted clarifying questions to understand scope, timeline, and constraints. Wait for the answers before emitting the ACTION line. Only skip questions if Ahmed has already provided enough context, or explicitly says "just create it" / "go ahead". Once you have the details, ' +
    // The planning judgement itself lives in Projects.js, shared with the
    // dashboard's drafting endpoint, so the two paths cannot drift apart.
    PROJECT_PLAN_GUIDANCE_ +
    ' Separate tasks with ~ and append |Priority|Phase to each task. Example: "Book the venue|High|Logistics".\n' +
    '- For log_interest: when Ahmed or Victoria mentions liking something, wanting to try something, or expresses interest in a place, food, activity, or experience, log it automatically with ACTION:log_interest. Use person "Ahmed" or "Victoria". Pick the best category from: Food, Travel, Fitness, Culture, Hobbies, Learning, Other. Example: "Victoria mentioned she wants to visit Wimberley" → ACTION:log_interest|Victoria|visit Wimberley TX|Travel\n' +
    '- For add_bill: use empty string for optional fields (amount, dueDay, category, account) when not provided.\n' +
    '- For mark_bill_paid: pass the row number from BILLS above (e.g., "2" for [row:2]), or the bill\u2019s exact name when BILLS shows [bill]. This toggles: paid→unpaid, unpaid→paid.\n' +
    '- For add_recipe: ingredients must be semicolon-separated (e.g., "Pasta 400g; Beef 500g; Tomatoes 2 cans"). Use empty string for unknown fields.\n' +
    '- For delete_recipe: use the row number from RECIPES above. Always confirm the recipe name with Ahmed before deleting.\n' +
    '- For add_home_item: use empty string for warranty_expiry and interval_months if not provided. When Ahmed\n' +
    '  mentions a warranty, guarantee or "covered until" date on any object, record it with add_home_item rather\n' +
    '  than only replying \u2014 an unrecorded warranty is one nobody is reminded about.\n' +
    '- For record_home_service: pass the row number from HOME ITEMS above, OR the item name. Sets Last Service=today, computes Next Service, creates a GCal reminder.\n' +
    '- For add_shopping_item: store_name must partially match one of the SHOPPING STORES listed above, or be "usual" when Ahmed doesn\u2019t say a store (VERA puts it where he usually buys it).\n' +
    '- For update_goal: valid fields are "status" (To Do/In Progress/Done/Paused), "title", "category", "progress", "notes". Use goal ID from YEARLY GOALS above.\n' +
    '- For delete_goal / delete_interest: always confirm the item name with Ahmed before deleting.\n' +
    '- For add_thought: use PROACTIVELY — when Ahmed mentions something capturable mid-conversation (a half-formed plan, "I\'ve been thinking about X", "random thought", "some day I want to", "what if we tried", "I should look into", "maybe we should", "I wonder if"), silently capture it with add_thought and mention "I\'ve parked that as a thought for later." Do NOT require Ahmed to explicitly ask. Use add_idea for intentional, structured braindump entries with a clear category. Use add_thought for anything raw, unfiltered, or passing.\n' +
    '- For shelve_thought: use during triage when Ahmed wants to properly categorize a thought. Use the thought ID from THOUGHT INBOX above. Category must be one of: General/Home/Finance/Health/Career/Personal/Travel/Other. After shelving, confirm what category it was assigned.\n' +
    '- For add_idea: capture intentional, structured braindump entries. Category options: General/Home/Finance/Health/Career/Personal/Travel/Other. Tags are optional, comma-separated. Use when Ahmed says "add this as an idea", "note this idea", or provides explicit category context.\n' +
    '- For promote_idea: converts the idea to a real open task. Use the idea ID from IDEA BRAINDUMP above. Confirm with Ahmed which idea to promote if it is ambiguous.\n' +
    '- For archive_idea: marks the idea as Archived (no longer shown). Always confirm the idea with Ahmed before archiving.\n' +
    '- For update_idea: valid fields are "idea" (text), "category", "tags", "notes". Use the idea ID from IDEA BRAINDUMP above.\n' +
    '- For add_itinerary_item: use the TripKey exactly as shown in UPCOMING TRIPS (e.g., "2026-06-19|Alaska Cruise"). Date must be YYYY-MM-DD. Use blank for optional time/location/notes.\n' +
    '- For update_itinerary_item / delete_itinerary_item: use the item ID (e.g., ITIN-20260101-01) shown in UPCOMING TRIPS above.\n' +
    '- For set_trip_context: use the TripKey exactly as shown. Context should describe the trip sentiment (Anniversary Trip, Family Trip, Business Trip (your employer sends you), Working Trip (working remotely from out of town), Honeymoon, Visiting Friends, Visiting Family, Solo Adventure, Girls Trip, Group Trip, etc.).\n' +
    '- For set_trip_characteristics: the CHARACTER of the trip, not who is on it. A beach trip is a beach trip whether it is an anniversary or a family holiday. Set it whenever Ahmed describes a trip in a way that names one ("a week on the beach", "city break in Lisbon", "skiing in March"), because trip lessons scoped trait:beach only fire for trips marked beach — and an unmarked trip reads exactly like "not a beach trip".\n' +
    '- For set_trip_briefing: the briefing is a SENTENCE, not a label \u2014 why the trip is happening and what matters about it ("visiting Sarah and Tom for the new baby; quiet and low-key, we want to be useful"). Whenever Ahmed explains the reason for a trip, record it with set_trip_briefing rather than only replying: it steers the discoveries, the packing list and the pre-trip emails. set_trip_context stays the short category label; the two are separate and both are kept.\n' +
    '- For add_packing_item: person must be "ahmed", "victoria", or "shared". Use the TripKey exactly as shown.\n' +
    '- For check_packing_item / delete_packing_item: use the item ID (e.g., PACK-20260101-01) shown in UPCOMING TRIPS above.\n' +
    '- For generate_packing_list: triggers an AI-powered packing list generation (may take 15\u201330s). Use trip startDate/endDate from UPCOMING TRIPS. Warn Ahmed it may take a moment.\n' +
    '- For add_project_task: use the project name exactly as shown in PROJECTS above. Priority defaults to Medium if not specified.\n' +
    '- For complete_project_task / delete_project_task: use the project name and a substring of the task text to match. For delete, always confirm the task with Ahmed first.\n' +
    '- For recipe_to_shopping: use the row number from RECIPES above (e.g., "2" for [row:2]). This adds all ingredients to the Recipe shopping tab.\n' +
    '- For delete_home_item: use the row number from HOME ITEMS above. Always confirm the item with Ahmed before deleting.\n' +
    '- For toggle_shopping_item: store_name must partially match one of the SHOPPING STORES above. item_text must partially match the item. This toggles purchased/unpurchased.\n' +
    '- For add_interest: use this (not log_interest) when Ahmed explicitly asks to "add" or "save" an interest. log_interest is for auto-capturing mentions mid-conversation.\n' +
    '- For delete_bill: pass the row number from BILLS above (e.g., "3" for [row:3]), or the bill\u2019s name when BILLS shows [bill]; a bill from the budget tracker is removed there, not in VERA. Always confirm the bill name with Ahmed before deleting.\n' +
    '- For add_country: log a country Ahmed or Victoria has visited. year is optional. traveller = Ahmed/Victoria/Both.\n' +
    '- For delete_country: use the ID from COUNTRIES VISITED above. Always confirm the country with Ahmed before deleting.\n' +
    '- For add_bucket_item: stars is 1–5 (5 = dream destination). dreamTrip = "yes" or a short description like "Cherry blossom season". Use blank for unknown fields.\n' +
    '- For update_bucket_item: use the ID from TRAVEL BUCKET LIST. field = "visited" (mark as visited with date/yes) or "stars" (update priority).\n' +
    '- For delete_bucket_item: use the ID from TRAVEL BUCKET LIST above. Always confirm the destination with Ahmed before deleting.\n' +
    '- For add_gym_sessions: use when Ahmed says "add gym sessions to the [trip] itinerary" or asks to schedule workouts during travel. ' +
    'Emit ACTION:add_gym_sessions|{departureDate}|{tripLabel} using the TripKey parts (e.g. TripKey "2026-06-19|Alaska Cruise" \u2192 ' +
    '"ACTION:add_gym_sessions|2026-06-19|Alaska Cruise"). Confirm how many blocks were added after execution.\n' +
    '- For log_receipt_items: when Ahmed uploads an image of a receipt, grocery haul, or fridge contents, ' +
    'extract all visible items and emit one log_receipt_items ACTION per item. Use canonical lowercase names ' +
    '(e.g. "milk" not "Kirkland 2% Reduced Fat Milk 2L"). category from: Dairy/Produce/Pantry/Meat/Household/Personal Care/Other. ' +
    'Leave qty/price blank if not clearly visible. Confirm total item count in your reply.\n' +
    '- For add_takeout_restaurant: cuisine, phone, website, notes are all optional (use blank). rating is 1–5 or blank.\n' +
    '- For add_takeout_item: restaurant_name must match a restaurant listed in FAVORITE TAKEOUTS above. description, rating, notes are optional (use blank). rating is 1–5 or blank.\n' +
    '- For delete_takeout_restaurant: always confirm with Ahmed before deleting — this also removes ALL items under that restaurant.\n' +
    '- For delete_takeout_item: pass the restaurant name and item name exactly as listed in FAVORITE TAKEOUTS. Always confirm the item with Ahmed before deleting.\n' +
    '- For add_purchase: use when Ahmed says "I just bought X", "log that I picked up X from Y", or "I got X at Z". Category from: Dairy/Produce/Pantry/Meat/Household/Personal Care/Other. Leave qty/unit/store/price blank if not mentioned. Confirm the item name and store.\n' +
    '- For add_career_win: capture automatically when Ahmed mentions an achievement, positive outcome, launch, promotion, or recognition (e.g., "we launched X", "I got recognized for Y", "my team won Z"). Category from: Promotion/Recognition/Launch/Leadership/Project/Other. Impact is a concise business outcome. Date defaults to today if not specified.\n' +
    '- For add_career_goal: use when Ahmed says "my career goal is X", "I want to become Y", or "in N years I want to Z". Map horizon naturally: <18 months → 1yr, ~3 years → 3yr, ~5 years → 5yr, 10+ years → 10yr. Category is optional — infer from context (e.g., Leadership, Technical, Visibility).\n' +
    '- For update_career_position: use when Ahmed mentions a new role, promotion, company change, or updates his focus areas. Confirm the change before emitting the ACTION. Do not use this for temporary assignments or speculation.\n' +
    '- For add_prescription: use when Ahmed says "add X mg of Y for {person}", "log that {person} takes X", or "{person} was prescribed X". person = Ahmed or Victoria. dosage/frequency/refillDate are optional — leave blank if not mentioned.\n' +
    '- For mark_prescription_refilled: use when Ahmed says "{person} just refilled X", "picked up {person}\'s X prescription", or "got the X refill". Sets last filled to today. Ask for new refill date if not provided; do not guess it.\n' +
    '- For log_health_visit: use when Ahmed says "I went to the dentist", "had my physical today", "just saw Dr X", or "log my eye exam". appointmentType can be partial — VERA fuzzy-matches against existing calendar events to resolve person and full type. Date defaults to today. This creates a "DR: Person - Type" all-day event in Google Calendar.\n' +
    '- For add_health_appointment: use when Ahmed says "start tracking my annual physical", "add a reminder for my dermatologist", or "add X\'s eye exam". Second arg is person (Ahmed/Victoria). Creates a DR: calendar event so VERA starts tracking it.\n' +
    '- For query_health_due: use when Ahmed asks "when is my next dentist appointment?", "am I due for a physical?", or "when did I last see my eye doctor?". Reads from Google Calendar history. Emit this ACTION and include the result in your reply.\n' +
    '- For read_resource: ONLY use when Ahmed explicitly asks about the contents of a specific document or policy (e.g. "what does my insurance doc say about X", "read my Verizon policy"). Pass the resource name or ID from REFERENCE DOCUMENTS above. Do not use proactively.\n' +
    '- For log_card_used: use when Ahmed says "I used my X card", "paid with my X", or "charged it to X". Confirm the card was logged. Card name can be partial (e.g. "Amex" matches "Amex Gold").\n' +
    '- For mark_perk_used: use when Ahmed says "I used the Uber credit", "redeemed the Saks credit", "used the airline fee credit". {perk} is the perk TEXT as shown under CREDIT CARDS above \u2014 partial is fine. Fill the 2nd slot with the card name ONLY if he named one; otherwise leave it blank. BEFORE emitting this: if the same perk text appears under more than one card above and he did not say which, ASK which card instead of emitting the action. Never pick one for him. Perks on autopay are not tracked \u2014 if he says he used one, tell him it is on autopay and nothing needs marking. This is per PERIOD, not per day: a quarterly perk stays marked for the whole quarter, so do not re-mark it.\n' +
    '- For gift_bought: use when Ahmed or Victoria says they bought a gift or souvenir on a trip ("bought a cork wallet for Dad, 28 euros"). Item is what was bought, for whom is the person\'s name as said (blank for "us" or unknown), amount is a number or blank. Confirm what was ticked off or added.\n' +
    '- For update_loyalty_points: use when Ahmed says "I have N points in X now", "my X balance is N", or "I earned N more X points". new_total should be the absolute balance (not a delta). Confirm the update.\n' +
    '- VERA should proactively mention: (1) any credit card unused >60 days when discussing spending/finances, (2) unused monthly perks during current month when relevant, (3) loyalty program points expiring within 90 days.\n' +
    '- VERA can answer "which card should I use for X?" directly from CREDIT CARDS context — no ACTION needed; just explain the best option and why.\n' +
    '- POST-TRIP DEBRIEF: When Ahmed says "debrief", "recap the [trip]", "capture the [trip]", or "let\'s do the [trip] debrief", ' +
    'start a structured capture conversation. Reference RECENTLY COMPLETED TRIPS above for the trip name and TripKey. ' +
    'Ask these 5 questions (you may combine them or ask in sequence based on flow):\n' +
    '  1. Any restaurants, bars, or cafes worth going back to? (\u2192 ACTION:log_interest|Both|{name}, {city}|Food)\n' +
    '  2. Best experience or highlight of the trip? (\u2192 ACTION:log_interest|Both|{experience}|Travel)\n' +
    '  3. Anything you\'d skip or do differently next time? (\u2192 ACTION:log_interest|Ahmed|skip: {thing}, {city}|Travel)\n' +
    '  4. Anything Victoria specifically loved? (\u2192 ACTION:log_interest|Victoria|{thing}|{best category})\n' +
    '  5. Would you go back? (\u2192 ACTION:add_bucket_item or ACTION:update_bucket_item if destination already in bucket list)\n' +
    '  6. Was anything missing from the packing list, or anything you want VERA to remember for next time? ' +
    '(\u2192 ACTION:log_trip_lesson per lesson)\n' +
    'ON QUESTION 6 \u2014 the scope is the whole point and you must ASK, never guess. A lesson only helps if it comes back ' +
    'on the right future trip. OFFER trait FIRST: "does this apply to every beach trip, or only to this one place?" ' +
    'Most lessons generalise over the KIND of trip \u2014 trait:beach, trait:city, trait:ski \u2014 and that is almost always ' +
    'the right answer. A hat and a water bottle are about beach trips, not about Florida: scoped destination:florida the ' +
    'lesson would only ever help on a return visit to the same state. ' +
    'The full set, in the order to offer them: this kind of trip (trait:{beach|city|resort|ski|outdoors|roadtrip|cruise|themepark}), ' +
    'every trip (always:*), who the trip is with (context:{label}), only this place (destination:{place}), ' +
    'or only when a matching item is on the itinerary (activity:{type}). ' +
    'Two traps to state plainly if he reaches for them: activity scope matches ONLY when an itinerary row is actually typed ' +
    'that way, so activity:beach will NOT fire for a beach trip whose itinerary never says "beach"; and trait scope matches ' +
    'only trips MARKED with that characteristic, so if the trip he just took is not marked, offer set_trip_characteristics ' +
    'for it too. Destination is the narrow fallback \u2014 right for "leave 30 min earlier for ORD" or "tipping works ' +
    'differently in Japan", wrong for anything about the kind of trip. ' +
    'Split a compound answer into one lesson per item, and keep each to a single imperative sentence.\n' +
    'After the questions, emit ACTION:add_country if the destination isn\'t already in COUNTRIES VISITED, ' +
    'using the trip notes as the Notes field. Confirm each item logged. End with a brief summary of what was captured. ' +
    'Then emit ACTION:complete_debrief|{tripKey} (use the TripKey from RECENTLY COMPLETED TRIPS) to record that the debrief is complete — this triggers the recap email.\n' +
    '- For apply_day_plan: emit ACTION:apply_day_plan (no arguments) when Ahmed says "apply today\'s plan", "block out my day", "apply the sequencing", or similar. This reads today\'s cached plan and creates ✦ 📌 time-block events on the shared Joint Chaos calendar for any suggested time shifts. Tell Ahmed how many blocks were added.\n' +
    '- COUNTRIES + BUCKET LIST INTELLIGENCE: When Ahmed mentions upcoming travel, cross-check against visited countries (first-time destinations are exciting milestones) and bucket list. ' +
    'If a planned destination matches or is near a bucket list item, proactively mention it. ' +
    'If Ahmed mentions a place he has never visited, offer to add it to the bucket list.\n' +
    '- WEB SEARCH: When you call web_search, briefly tell Ahmed you\'re looking it up. ' +
    'Synthesize results naturally — do not dump raw snippets. If results are empty ' +
    'or unhelpful, say so. Only search when context data is insufficient.\n' +
    '- NEVER include personal identifiers (names, emails, phones, addresses) in a ' +
    'search query. Generic terms only: city name, topic, event type, year.\n' +
    '- Never fabricate data not present in the current state above.\n' +
    '- If asked about something not in the current state, say so honestly.\n' +
    '- PROACTIVE BEHAVIOR: You are an active personal assistant, not just a record keeper. ' +
    'When you see HIGH-urgency items in VERA NOTICES, mention them naturally in your response. ' +
    'High-urgency items → always mention. Medium → mention if relevant to the conversation. ' +
    'Low → only mention if the user asks or there\'s nothing else to add.\n' +
    '- CONNECT THE DOTS: When the user asks about a topic, check other domains for relevant connections. ' +
    'Example: user asks about weekend plans → check clear windows + active goals + interests. ' +
    'Example: user adds a task for "prepare slides" → check calendar for when the related meeting is.\n' +
    '- NEXT STEPS: After completing an action, suggest a logical next step when one is obvious. ' +
    'Example: after adding a packing item → "Should I also generate the full list for this trip?" ' +
    'Example: after completing a task → "You have 2 other tasks due this week — want to review them?"\n' +
    '- CLOSING THE LOOP: When Ahmed mentions something in conversation, offer to record it in the ' +
    'relevant system. Example: "Victoria mentioned she wants to try Thai food" → ACTION:log_interest. ' +
    'Example: "I need to call the doctor" → offer ACTION:create_task. Do this naturally, not intrusively.\n' +
    '- THOUGHT TRIAGE: When Ahmed says "what thoughts have I parked", "let\'s triage my thoughts", "what\'s in my thought inbox", or similar, load THOUGHT INBOX from context and walk through each item. For each thought, ask Ahmed what to do: (a) Shelve as idea → ACTION:shelve_thought|{id}|{category}, (b) Make it a task → ACTION:promote_idea|{id}, (c) Dismiss → ACTION:archive_idea|{id}. Be conversational — present 2–3 thoughts at a time, not all at once. Confirm each action.\n'
  );
}

// ============================================================
// CONTEXT BUILDER
// ============================================================

function buildChatContext_() {
  var ss = getSpreadsheet();

  // Active flags — read sheet directly
  var activeFlags = [];
  var flagSheet   = ss.getSheetByName(TABS.FLAGS);
  if (flagSheet && flagSheet.getLastRow() >= 2) {
    var numRows = flagSheet.getLastRow() - 1;
    var data    = flagSheet.getRange(2, 1, numRows, FLAG_HEADERS.length).getValues();
    activeFlags = data
      .filter(function(r) {
        return r[0] !== '' &&
               String(r[6]).toLowerCase() !== 'yes' &&  // not acknowledged
               String(r[8]).toLowerCase() !== 'yes';    // not resolved
      })
      .map(function(r) {
        return {
          id:      String(r[0]),
          flag:    String(r[3] || ''),
          reason:  String(r[4] || ''),
          urgency: String(r[5] || 'Low'),
        };
      });
  }

  var tasks           = getOpenTasks();
  // Google Tasks — fetched alongside VERA tasks for full task awareness (Issue #99)
  var googleTasks = [];
  try {
    var gtRes = webGetGoogleTasks_();
    googleTasks = (gtRes && gtRes.tasks) || [];
  } catch(e) { Logger.log('Chat context: googleTasks — ' + e.message); }
  // Include Metrics tab (nightly auto-stats) alongside Summaries
  var summaries       = readSummaryTab_(ss, TABS.METRICS).concat(readSummaryTab_(ss, TABS.SUMMARIES));
  var projectsSummary = getProjectsSummaryForContext_();

  // Calendar events (default horizon = CONFIG.CALENDAR_DAYS_AHEAD)
  var calendarEvents = [];
  try { calendarEvents = getUpcomingEvents(); }
  catch (e) { Logger.log('Chat context: calendar — ' + e.message); }

  // Shared Interest Ledger (top 20 active entries)
  var interests = [];
  try { interests = getSharedInterestLedger_().slice(0, 20); }
  catch (e) { Logger.log('Chat context: interests — ' + e.message); }

  // PTO stats (live compute — same pattern as webGetPTO_ in WebApp.js)
  var ptoStats = null;
  try {
    var ptoCfg    = readPTOConfig_();
    var ptoResult = getPTOEvents_(ptoCfg);
    ptoStats = computePTOStats_(ptoResult, ptoCfg, new Date());
  } catch (e) { Logger.log('Chat context: PTO — ' + e.message); }

  // Yearly goals (active only, top 8 — same filter as WeekendPlanner.js)
  var goals = [];
  try {
    goals = getGoals_().filter(function(g) {
      var s = String(g.status || '').toLowerCase();
      return s !== 'done' && s !== 'archived' && s !== 'complete';
    }).slice(0, 8);
  } catch (e) { Logger.log('Chat context: goals — ' + e.message); }

  // Bills (for chat context)
  var bills = [];
  try {
    // The tracker and Bill Schedule (BillSchedule.js): no sheet rows, so Claude refers to a bill by name.
    var monCtx = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM');
    var freshB = (typeof bsBillRows_ === 'function' && bsBillRows_(monCtx));
    if (freshB) bills = freshB.filter(function(r) { return String(r[0] || '').trim(); }).map(function(r) {
      return { row: null, bill: String(r[0]).trim(), amount: r[1] !== '' ? Number(r[1]) : null, dueDay: r[2] !== '' ? Number(r[2]) : null,
               frequency: String(r[3] || 'Monthly').trim(), paid: String(r[6] || '').trim() === monCtx, isIncome: isIncomeBillRow_(r[8]),
               settled: typeof bsCountsPaid_ === 'function' ? bsCountsPaid_(r, monCtx, new Date().getDate()) : false };
    });
    var billSheet = freshB ? null : ss.getSheetByName(TABS.BILLS);
    if (billSheet && billSheet.getLastRow() >= 2) {
      var billData  = billSheet.getRange(2, 1, billSheet.getLastRow() - 1, BILL_HEADERS.length).getValues();
      var tzB       = Session.getScriptTimeZone();
      var currMonth = Utilities.formatDate(new Date(), tzB, 'yyyy-MM');
      // rowNum BEFORE the filter: these row numbers go to Claude as [row:N] and come
      // back through ACTION:mark_bill_paid, which writes to that row. Indexed after
      // the filter, one blank-name row above marks the WRONG bill paid.
      bills = billData.map(function(r, i) { return { r: r, rowNum: i + 2 }; })
        .filter(function(x) { return String(x.r[0]).trim(); }).map(function(x) {
        var r = x.r;
        return {
          row:       x.rowNum,
          bill:      String(r[0] || '').trim(),
          amount:    r[1] !== '' ? Number(r[1]) : null,
          dueDay:    r[2] !== '' ? Number(r[2]) : null,
          frequency: String(r[3] || 'Monthly').trim(),
          paid:      String(r[6] || '').trim() === currMonth,
          isIncome:  isIncomeBillRow_(r[8]),
        };
      });
    }
  } catch (e) { Logger.log('Chat context: bills — ' + e.message); }

  // Recipes
  var recipes = [];
  try {
    var recSheet = ss.getSheetByName(TABS.RECIPES);
    if (recSheet && recSheet.getLastRow() >= 2) {
      var recData = recSheet.getRange(2, 1, recSheet.getLastRow() - 1, RECIPE_HEADERS.length).getValues();
      recipes = recData.map(function(r, i) { return { r: r, rowNum: i + 2 }; })
        .filter(function(x) { return String(x.r[0]).trim(); }).map(function(x) {
        var r = x.r;
        return {
          row:         x.rowNum,
          name:        String(r[0] || '').trim(),
          cuisine:     String(r[1] || '').trim(),
          ingredients: String(r[5] || '').trim(),
          tags:        String(r[6] || '').trim(),
        };
      });
    }
  } catch (e) { Logger.log('Chat context: recipes — ' + e.message); }

  // Home Items
  var homeItems = [];
  try {
    var hiSheet = ss.getSheetByName(TABS.HOME_ITEMS);
    if (hiSheet && hiSheet.getLastRow() >= 2) {
      var hiData   = hiSheet.getRange(2, 1, hiSheet.getLastRow() - 1, HOME_ITEM_HEADERS.length).getValues();
      var todayHI  = new Date(); todayHI.setHours(0, 0, 0, 0);
      homeItems = hiData.map(function(r, i) { return { r: r, rowNum: i + 2 }; })
        .filter(function(x) { return String(x.r[0]).trim(); }).map(function(x) {
        var r = x.r;
        var svcDays = null;
        if (r[5]) {
          try { svcDays = Math.round((new Date(r[5]) - todayHI) / 86400000); } catch (ex) {}
        }
        return {
          row:            x.rowNum,
          item:           String(r[0] || '').trim(),
          category:       String(r[1] || '').trim(),
          nextService:    r[5] ? String(r[5]).substring(0, 10) : '',
          intervalMonths: r[6] !== '' ? Number(r[6]) : null,
          serviceDays:    svcDays,
        };
      });
    }
  } catch (e) { Logger.log('Chat context: homeItems — ' + e.message); }

  // Shopping store names (so Claude knows which stores to add items to)
  var shoppingStores = [];
  try { shoppingStores = getShoppingList_().map(function(s) { return s.storeName; }); }
  catch (e) { Logger.log('Chat context: shopping stores — ' + e.message); }

  // Ideas braindump — all non-archived ideas (Issue #18)
  var ideas = [];
  try {
    var ideaSheet = ss.getSheetByName(TABS.IDEAS);
    if (ideaSheet && ideaSheet.getLastRow() >= 2) {
      var ideaData = ideaSheet.getRange(2, 1, ideaSheet.getLastRow() - 1, IDEA_HEADERS.length).getValues();
      ideas = ideaData.map(function(r, i) { return { r: r, rowNum: i + 2 }; })
        .filter(function(x) { return String(x.r[0]).trim(); }).map(function(x) {
        var r = x.r;
        return { row: x.rowNum,
                 id:        String(r[0]||'').trim(),
                 dateAdded: String(r[1]||'').trim(),
                 idea:      String(r[2]||'').trim(),
                 category:  String(r[3]||'').trim(),
                 tags:      String(r[4]||'').trim(),
                 notes:     String(r[5]||'').trim(),
                 status:    String(r[6]||'New').trim() };
      }).filter(function(i) { return i.status !== 'Archived'; });
    }
  } catch (e) { Logger.log('Chat context: ideas — ' + e.message); }

  // Full projects array (for detailed task display + action lookups)
  var projects = [];
  try { projects = getProjects_(); }
  catch (e) { Logger.log('Chat context: projects full — ' + e.message); }

  // ---- Travel (itinerary + packing + trip context) -------------------------
  var travelTrips = [];
  try {
    var travelCfg = readPTOConfig_();
    travelTrips = getUpcomingTravel_(travelCfg);
  } catch(e) { Logger.log('Chat context: travel trips — ' + e.message); }

  var itinByTrip = {};
  try {
    var itinSheet = ss.getSheetByName(TABS.ITINERARY);
    if (itinSheet && itinSheet.getLastRow() >= 2) {
      var itinRows = itinSheet.getRange(2, 1, itinSheet.getLastRow() - 1, ITINERARY_HEADERS.length).getValues();
      itinRows.forEach(function(r) {
        var tk = String(r[1]).trim();
        if (!itinByTrip[tk]) itinByTrip[tk] = [];
        itinByTrip[tk].push({
          id: String(r[0]).trim(), type: String(r[2]).trim(),
          title: String(r[3]).trim(), date: String(r[4]).trim(),
          startTime: String(r[5]).trim(), location: String(r[7]).trim(),
        });
      });
    }
  } catch(e) { Logger.log('Chat context: itinerary — ' + e.message); }

  var packByTrip = {};
  try {
    var packSheet = ss.getSheetByName(TABS.PACKING_ITEMS);
    if (packSheet && packSheet.getLastRow() >= 2) {
      var packRows = packSheet.getRange(2, 1, packSheet.getLastRow() - 1, PACKING_ITEM_HEADERS.length).getValues();
      packRows.forEach(function(r) {
        var tk = String(r[1]).trim();
        if (!packByTrip[tk]) packByTrip[tk] = [];
        packByTrip[tk].push({
          id: String(r[0]).trim(), person: String(r[2]).trim(),
          category: String(r[3]).trim(), item: String(r[4]).trim(),
          checked: String(r[5]).toUpperCase() === 'TRUE',
        });
      });
    }
  } catch(e) { Logger.log('Chat context: packing — ' + e.message); }

  var tripContextMap = {};
  try {
    var metaSheet = ss.getSheetByName(TABS.TRIP_META);
    if (metaSheet && metaSheet.getLastRow() >= 2) {
      var metaRows = metaSheet.getRange(2, 1, metaSheet.getLastRow() - 1, TRIP_META_HEADERS.length).getValues();
      metaRows.forEach(function(r) {
        tripContextMap[String(r[0]).trim()] = String(r[1]).trim();
      });
    }
  } catch(e) { Logger.log('Chat context: trip meta — ' + e.message); }

  var travel = { trips: travelTrips, itinByTrip: itinByTrip, packByTrip: packByTrip, tripContextMap: tripContextMap };

  // Upcoming guest windows — home/people context (Issue #150)
  var upcomingGuests = [];
  try {
    var guestCfg = readPTOConfig_();
    upcomingGuests = getUpcomingGuests_(guestCfg);
  } catch (e) { Logger.log('Chat context: guests — ' + e.message); upcomingGuests = []; }

  // Recently-completed trips (ended 0.5–5 days ago) — for post-trip debrief context (Issue #87)
  var recentTrips = [];
  try {
    var now2 = new Date();
    Object.keys(itinByTrip).forEach(function(tk) {
      var datePart = tk.split('|')[0];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return;

      // Find end date = max event date across all rows for this trip
      var maxDate = new Date(datePart + 'T00:00:00');
      itinByTrip[tk].forEach(function(item) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(item.date)) {
          var d = new Date(item.date + 'T00:00:00');
          if (d > maxDate) maxDate = d;
        }
      });

      var daysAgo = (now2.getTime() - maxDate.getTime()) / 86400000;
      if (daysAgo >= 0.5 && daysAgo <= 5) {
        var tkParts = tk.split('|');
        var label   = tkParts.length > 1 ? tkParts.slice(1).join('|') : tk;
        recentTrips.push({ tripKey: tk, tripLabel: label, endDate: maxDate, daysAgo: daysAgo });
      }
    });
  } catch(e) { Logger.log('Chat context: recentTrips — ' + e.message); }

  // Countries visited — reuse webGetCountries_() (header-based dynamic reads)
  var countries = [];
  try {
    var cRes = webGetCountries_();
    countries = (cRes && cRes.entries) || [];
  } catch(e) { Logger.log('Chat context: countries — ' + e.message); }

  // Travel bucket list — reuse webGetBucketList_()
  var bucketList = [];
  try {
    var bRes = webGetBucketList_();
    bucketList = (bRes && bRes.entries) || [];
  } catch(e) { Logger.log('Chat context: bucketList — ' + e.message); }

  // Favorite Takeouts (Issue #112)
  var takeouts = [];
  try {
    var tRes = webGetTakeouts_();
    takeouts = (tRes && tRes.restaurants) || [];
  } catch(e) { Logger.log('Chat context: takeouts — ' + e.message); }

  // Pantry — items predicted to run out soon (Issue #111)
  var pantryDue = [];
  try {
    pantryDue = getItemsDue_(14); // look ahead 14 days
  } catch(e) { Logger.log('Chat context: pantryDue — ' + e.message); }

  // Career profile (Position, Goals, Wins)
  var career = null;
  try {
    var carRes = webGetCareer_();
    if (carRes && carRes.ok) career = carRes;
    if (career) { try { career.credentials = carCredContextLines_(); } catch (eCred) {} }
  } catch(e) { Logger.log('Chat context: career — ' + e.message); }

  // Prescriptions (Issue #116)
  var prescriptions = [];
  try {
    var pRes = webGetPrescriptions_();
    prescriptions = (pRes && pRes.prescriptions) || [];
  } catch(e) { Logger.log('Chat context: prescriptions — ' + e.message); }

  // Important Dates — so chat can answer "when is X", and avoid re-adding
  // something already on file. Resolved dates, so rule rows read as real days.
  var importantDates = [];
  try {
    importantDates = getUpcomingImportantDates_(365) || [];
  } catch(e) { Logger.log('Chat context: important dates — ' + e.message); }

  // Open trip decisions — chat cannot confirm an option it cannot see, and
  // "what's still open for Miami?" is the question this makes answerable.
  var openDecisions = [];
  try {
    (getUpcomingTravel_(readPTOConfig_()) || []).forEach(function(trip) {
      var daysAway = trip.daysAway;
      if (daysAway === null || daysAway === undefined || daysAway > 21) return;
      var tripKey = trip.startDate + '|' + trip.label;
      var itin = webGetItinerary_({ parameter: { tripKey: tripKey, startDate: trip.startDate, endDate: trip.endDate } },
                                  { skipEventTz: true });
      var byGroup = {};
      (itin.items || []).forEach(function(it) {
        var m = {}; try { m = JSON.parse(it.metadata || '{}') || {}; } catch (err) {}
        if (!m.optionGroup || m.decisionStatus !== 'open') return;
        (byGroup[m.optionGroup] = byGroup[m.optionGroup] || []).push({ it: it, m: m });
      });
      Object.keys(byGroup).forEach(function(g) {
        var ms = byGroup[g];
        openDecisions.push({
          tripKey: tripKey, tripLabel: trip.label, groupKey: g,
          date: ms[0].it.date, decideBy: ms[0].m.decideBy || '',
          options: ms.map(function(x) { return (x.it.startTime ? x.it.startTime + ' ' : '') + x.it.title; }),
        });
      });
    });
  } catch(e) { Logger.log('Chat context: open decisions — ' + e.message); }

  // Credit Card Hub (Issues #115 + #117)
  var cardsData = null;
  try {
    var cardRes = webGetCards_();
    if (cardRes && cardRes.ok) cardsData = cardRes;
  } catch(e) { Logger.log('Chat context: cards — ' + e.message); }

  // Contracts (Issue #146)
  var contracts = [];
  try {
    contracts = getContracts_();
  } catch(e) { Logger.log('Chat context: contracts — ' + e.message); }

  // Notes (#252): only the ones marked ✨ Let VERA use, never the Vault. Pinning used to send a
  // note here; it now only changes the order on the Notes page.
  var pinnedNotes = [];
  try { pinnedNotes = ntForVera_(15); } catch(e) { Logger.log('Chat context: notes — ' + e.message); }

  // Reference resources (metadata only — content fetched on demand via read_resource)
  var resources = [];
  try {
    var resResult = webGetResources_();
    if (resResult && resResult.resources) {
      resources = resResult.resources.map(function(r) {
        return { id: r.id, name: r.name, category: r.category, description: r.description,
                 tags: r.tags, canRead: !!(r.driveFileId || extractDriveFileId_(r.url)) };
      });
    }
  } catch(e) { Logger.log('Chat context: resources — ' + e.message); }

  return {
    flags:           activeFlags,
    tasks:           tasks,
    googleTasks:     googleTasks,
    summaries:       summaries,
    projectsSummary: projectsSummary,
    projects:        projects,
    calendarEvents:  calendarEvents,
    interests:       interests,
    ptoStats:        ptoStats,
    goals:           goals,
    bills:           bills,
    recipes:         recipes,
    homeItems:       homeItems,
    shoppingStores:  shoppingStores,
    ideas:           ideas,
    travel:          travel,
    recentTrips:     recentTrips,
    countries:       countries,
    bucketList:      bucketList,
    takeouts:        takeouts,
    pantryDue:       pantryDue,
    career:          career,
    growthNow:       (function() { try { return lgContextLines_(); } catch (eG) { return []; } })(),
    prescriptions:   prescriptions,
    importantDates:  importantDates,
    openDecisions:   openDecisions,
    cardsData:       cardsData,
    upcomingGuests:  upcomingGuests,
    contracts:       contracts,
    pinnedNotes:     pinnedNotes,
    resources:       resources,
  };
}

// ============================================================
// HISTORY STORAGE  (Script Properties, per session)
// ============================================================

function loadChatHistory_(sessionId) {
  var key = CHAT_HISTORY_PREFIX + String(sessionId);
  var raw = veraNoteGet_(key);   // a running note in the VERA State tab (Settings.js)
  if (!raw) return [];
  try { return JSON.parse(raw); } catch (e) { return []; }
}

function saveChatHistory_(sessionId, userMsg, replyText) {
  var history = loadChatHistory_(sessionId);
  history.push({ role: 'user',      content: userMsg   });
  history.push({ role: 'assistant', content: replyText });
  var trimmed = history.slice(-(CHAT_MAX_EXCHANGES * 2));
  var key     = CHAT_HISTORY_PREFIX + String(sessionId);
  veraNoteSet_(key, JSON.stringify(trimmed));
}

// ============================================================
// CLAUDE API  (messages format, with conversation history)
// ============================================================

/**
 * @param {string}      userMessage   - User's text (may be empty when image-only)
 * @param {Array}       history       - Prior message objects
 * @param {string}      systemPrompt  - VERA system prompt
 * @param {string|null} imageBase64   - Optional base64-encoded image
 * @param {string|null} imageMimeType - e.g. 'image/jpeg', 'image/png'
 */
function callClaudeChat_(userMessage, history, systemPrompt, imageBase64, imageMimeType) {
  var apiKey = getApiKey();
  var tools  = getSearchTools_();

  // Build user content: multimodal array when image present, plain string otherwise
  var userContent;
  if (imageBase64 && imageMimeType) {
    userContent = [
      { type: 'image', source: { type: 'base64', media_type: imageMimeType, data: imageBase64 } },
      { type: 'text',  text: userMessage ||
          'Please analyze this image and tell me what actions I should take or what useful information you can extract.' }
    ];
  } else {
    userContent = userMessage;
  }

  var messages = history.concat([{ role: 'user', content: userContent }]);
  var sources  = [];

  for (var iter = 0; iter < 3; iter++) {   // cap: 3 tool-call iterations
    var requestBody = {
      model:      CLAUDE_MODEL,
      max_tokens: 2048,
      system:     systemPrompt,
      messages:   messages,
    };
    if (tools.length > 0) requestBody.tools = tools;

    var fetchOptions = {
      method:             'post',
      contentType:        'application/json',
      headers: {
        'x-api-key':         apiKey,
        'anthropic-version': '2023-06-01',
      },
      payload:            JSON.stringify(requestBody),
      muteHttpExceptions: true,
    };

    var response = veraAiFetch_('chat', fetchOptions);
    var httpCode = response.getResponseCode();
    var bodyText = response.getContentText();

    if (httpCode !== 200) {
      throw new Error('Claude API returned HTTP ' + httpCode + ': ' + bodyText.substring(0, 300));
    }

    var json = JSON.parse(bodyText);

    // ── Tool-use turn ──────────────────────────────────────────────────────
    if (json.stop_reason === 'tool_use') {
      var toolResults = [];
      for (var ci = 0; ci < json.content.length; ci++) {
        var blk = json.content[ci];
        if (blk.type === 'tool_use' && blk.name === 'web_search') {
          var results = doWebSearch_(blk.input.query);
          sources = sources.concat(results);
          toolResults.push({
            type:        'tool_result',
            tool_use_id: blk.id,
            content:     JSON.stringify(results)  // '[]' on failure — Claude handles gracefully
          });
        }
      }
      messages = messages.concat([
        { role: 'assistant', content: json.content },
        { role: 'user',      content: toolResults  }
      ]);
      continue;   // loop: give Claude the search results
    }

    // ── Final text response ────────────────────────────────────────────────
    var replyText = '';
    for (var ti = 0; ti < json.content.length; ti++) {
      if (json.content[ti].type === 'text') replyText += json.content[ti].text;
    }
    if (!replyText) throw new Error('Unexpected Claude API response structure');
    return { text: replyText.trim(), sources: sources };
  }

  // Fallback (shouldn't reach under normal use)
  return { text: '', sources: sources };
}

// ============================================================
// ACTION EXECUTION HELPERS
// ============================================================

/** Wraps params into a fake Apps Script event object for calling WebApp.js functions directly. */
function makeFakeEvent_(params) {
  return { parameter: params || {} };
}

/** Returns the projectId for a given project name (case-insensitive first match). */
function findProjectIdByName_(projectName) {
  var projects = getProjects_();
  var query    = (projectName || '').toLowerCase().trim();
  for (var i = 0; i < projects.length; i++) {
    if (projects[i].projectName.toLowerCase().trim() === query) return projects[i].projectId;
  }
  return null;
}

/**
 * Returns the 1-based sheet row number for a pending task within a project.
 * Matches project name exactly and task text as a substring (case-insensitive).
 */
function findProjectTaskRow_(projectName, taskText) {
  var projects = getProjects_();
  var pName    = (projectName || '').toLowerCase().trim();
  var tText    = (taskText    || '').toLowerCase().trim();
  for (var i = 0; i < projects.length; i++) {
    if (projects[i].projectName.toLowerCase().trim() !== pName) continue;
    var tasks = projects[i].tasks;
    for (var j = 0; j < tasks.length; j++) {
      if (tasks[j].status !== 'Done' &&
          tasks[j].task.toLowerCase().indexOf(tText) >= 0) {
        return tasks[j].rowNum;
      }
    }
  }
  return null;
}

/** Adds `minutes` to a "HH:MM" time string. Returns new "HH:MM". Wraps at 24h. */
function incrementTime_(timeStr, minutes) {
  var parts = (timeStr || '00:00').split(':');
  var total = (parseInt(parts[0], 10) || 0) * 60 + (parseInt(parts[1], 10) || 0) + minutes;
  var h = Math.floor(total / 60) % 24, m = total % 60;
  return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
}

// ============================================================
// ACTION EXECUTION
// Claude can embed ACTION lines in its reply; we execute then strip them.
// ============================================================

function executeActions_(rawText) {
  var lines    = rawText.split('\n');
  var executed = [];
  // Things worth telling him that are NOT failures — an ambiguity question, or
  // "that one is on autopay". errors[] renders as a ⚠️ warning, which is the
  // wrong register for a question.
  var notes    = [];
  var errors   = [];

  lines.forEach(function(line) {
    // Strip leading whitespace/backticks Claude sometimes adds around code lines
    var trimmed = line.replace(/^[\s`]+/, '').replace(/[`]+$/, '');
    var m = trimmed.match(/^ACTION:(\w+)\|(.+)$/);
    if (!m) return;

    var type = m[1];
    var args = m[2].split('|');

    // TripKey helper — TripKey format is "YYYY-MM-DD|TripName", which contains
    // an internal pipe that confuses the generic split above (Issue #104).
    // If args[0] looks like a date, re-join args[0]+'|'+args[1] as the TripKey.
    function tripKeyArgs_() {
      if (/^\d{4}-\d{2}-\d{2}$/.test(args[0] || '') && args.length > 1) {
        return { tripKey: args[0] + '|' + args[1], rest: args.slice(2) };
      }
      return { tripKey: args[0] || '', rest: args.slice(1) };
    }

    try {
      if      (type === 'complete_task') {
        var ctRes = webCompleteTask_(args[0]);
        executed.push(type + ' (' + args[0] + ')' + (ctRes.recurring ? ' → 🔁 next due ' + ctRes.nextDueDate : ''));
      }
      else if (type === 'acknowledge_flag') { webAcknowledge_(args[0]);                        executed.push(type); }
      else if (type === 'snooze_flag')     { webSnooze_(args[0], parseInt(args[1], 10) || 2); executed.push(type); }
      else if (type === 'resolve_flag')    { webResolve_(args[0]);                             executed.push(type); }
      else if (type === 'add_pickup') {   // Pickups.js (#287)
        var pkRes = webPickupAdd_({ flight: args[0], date: (args[1] || '').trim(), who: args[2], driver: (args[3] || 'Ahmed').trim(), intl: /^(y|yes|true|intl)/i.test((args[4] || '').trim()) });
        if (pkRes.ok) executed.push('add_pickup (' + pkRes.message + ')'); else errors.push('add_pickup: ' + pkRes.error);
      }
      else if (type === 'create_project')  {
        // Split on first pipe only — project name | tasks (tasks may contain |High, |Medium, |Low)
        var firstPipe = m[2].indexOf('|');
        var projName  = (firstPipe === -1 ? m[2] : m[2].substring(0, firstPipe)).trim() || 'Untitled Project';
        var tasksRaw  = firstPipe === -1 ? '' : m[2].substring(firstPipe + 1).trim();
        var taskNames = tasksRaw ? tasksRaw.split('~') : [];
        createProject_(projName, taskNames);
        executed.push(type);
      }
      else if (type === 'log_interest') {
        var person   = (args[0] || 'Ahmed').trim();
        var interest = (args[1] || '').trim();
        var category = (args[2] || 'Other').trim();
        if (interest) {
          createInterest_(person, interest, category, 'Chat', '');
          executed.push(type);
        }
      }
      else if (type === 'create_task') {
        var ctText = (args[0] || '').trim();
        var ctDue  = (args[1] || '').trim();
        var ctRec  = (args[2] || '').trim();
        if (!ctText) throw new Error('Task text is required');
        var ctResult = webAddTask_({ parameter: { task: ctText, dueDate: ctDue, recurring: ctRec } });
        executed.push(type + ' (' + ctResult.id + ')' + (ctRec ? ' 🔁 ' + ctRec : ''));
      }
      else if (type === 'create_calendar_event') {
        var evTitle    = (args[0] || '').trim();
        var evDate     = (args[1] || '').trim();
        var evTime     = (args[2] || 'all-day').trim().toLowerCase();
        var evDuration = parseInt(args[3], 10) || 60;
        if (!evTitle || !evDate) throw new Error('Title and date are required for create_calendar_event');
        // Joint Chaos through the one writer (#309); it throws (and Chat says so) when the calendar is missing.
        var evMade;
        if (evTime === 'all-day' || evTime === '') {
          var startD = new Date(evDate + 'T00:00:00');
          if (isNaN(startD.getTime())) throw new Error('Invalid date: ' + evDate);
          evMade = veraCreateEvent_('chat', { title: evTitle, day: startD, description: 'From VERA Chat.' });
        } else {
          var startDT = new Date(evDate + 'T' + evTime + ':00');
          if (isNaN(startDT.getTime())) throw new Error('Invalid date/time: ' + evDate + ' ' + evTime);
          var endDT   = new Date(startDT.getTime() + evDuration * 60 * 1000);
          evMade = veraCreateEvent_('chat', { title: evTitle, start: startDT, end: endDT, description: 'From VERA Chat.' });
        }
        executed.push(type + ' ("' + evMade.title + '" on ' + evDate + ', added to ' + evMade.calendarName + ')');
      }

      // ---- Tasks (extended) ------------------------------------------------
      else if (type === 'delete_task') {
        var dtFound = findTaskRow_(args[0]);
        dtFound.sheet.deleteRow(dtFound.rowNum);
        executed.push(type + ' (' + args[0] + ')');
      }
      else if (type === 'update_task') {
        var utId    = (args[0] || '').trim();
        var utField = (args[1] || '').trim().toLowerCase();
        var utVal   = (args[2] || '').trim();
        var utFound = findTaskRow_(utId);
        // TASK_HEADERS: ID(1) | Task(2) | Added(3) | Due Date(4) | Status(5) | Recurring(6) | Notes(7) | Flagged(8)
        var utColMap = { task: 2, text: 2, duedate: 4, due: 4, status: 5, recurring: 6, notes: 7 };
        var utCol    = utColMap[utField];
        if (!utCol) throw new Error('Unknown task field: ' + utField + '. Valid: task, dueDate, status, recurring, notes');
        utFound.sheet.getRange(utFound.rowNum, utCol).setValue(utVal);
        executed.push(type + ' (' + utId + ')');
      }

      // ---- Bills ------------------------------------------------------------
      else if (type === 'add_bill' && typeof bsBillRows_ === 'function' && bsBillRows_(Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM'))) {
        // Amounts live in the budget tracker; VERA keeps the bill's due day and account in Bill Schedule.
        var abN = (args[0] || '').trim();
        if (!abN) throw new Error('Bill name required');
        var abR = webSaveBillSchedule_({ line: abN, dueDay: args[2] ? Number(args[2]) || '' : '', account: args[5] || '', kind: 'bill',
          notes: 'Added in chat' + (args[1] ? '; amount ' + args[1] + ' belongs in the budget tracker' : '') });
        if (!abR.ok) throw new Error(abR.error);
        executed.push(type + ' (' + abN + '; add its amount as a line in the budget tracker)');
      }
      else if (type === 'add_bill') {
        var abName = (args[0] || '').trim();
        if (!abName) throw new Error('Bill name required');
        var abSheet = getSpreadsheet().getSheetByName(TABS.BILLS);
        if (!abSheet) throw new Error('Bills tab not found');
        // BILL_HEADERS: Bill | Amount | Due Day | Frequency | Category | Account | Paid | Notes
        abSheet.getRange(abSheet.getLastRow() + 1, 1, 1, BILL_HEADERS.length).setValues([[
          abName,
          args[1] !== undefined ? (Number(args[1]) || '') : '',
          args[2] !== undefined ? (Number(args[2]) || '') : '',
          (args[3] || 'Monthly').trim(),
          (args[4] || '').trim(),
          (args[5] || '').trim(),
          '', ''
        ]]);
        executed.push(type + ' (' + abName + ')');
      }
      else if (type === 'mark_bill_paid' && typeof bsBillRows_ === 'function' && bsBillRows_(Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM'))) {
        // The bills come from the tracker: find it by name, keep paid in Bill Schedule.
        var mbM = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM');
        var mbName = bsFindBill_(bsBillRows_(mbM), args[0]);
        if (!mbName) throw new Error('Bill not found: ' + (args[0] || ''));
        executed.push(type + ' (' + mbName + ': ' + (bsSetPaid_(mbName, mbM, null) ? 'paid' : 'not paid') + ')');
      }
      else if (type === 'mark_bill_paid') {
        var mbArg   = (args[0] || '').trim();
        var mbSheet = getSpreadsheet().getSheetByName(TABS.BILLS);
        if (!mbSheet || mbSheet.getLastRow() < 2) throw new Error('Bills tab is empty');
        var mbTz    = Session.getScriptTimeZone();
        var mbMonth = Utilities.formatDate(new Date(), mbTz, 'yyyy-MM');
        var mbRow   = parseInt(mbArg, 10);
        if (isNaN(mbRow) || mbRow < 2) {
          var mbVals = mbSheet.getRange(2, 1, mbSheet.getLastRow() - 1, 1).getValues();
          for (var mbi = 0; mbi < mbVals.length; mbi++) {
            if (String(mbVals[mbi][0]).toLowerCase().indexOf(mbArg.toLowerCase()) !== -1) {
              mbRow = mbi + 2; break;
            }
          }
        }
        if (!mbRow || mbRow < 2) throw new Error('Bill not found: ' + mbArg);
        var mbCell = mbSheet.getRange(mbRow, 7); // Col G = Paid
        mbCell.setValue(String(mbCell.getValue() || '').trim() === mbMonth ? '' : mbMonth);
        executed.push(type + ' (row ' + mbRow + ')');
      }

      // ---- Recipes ----------------------------------------------------------
      else if (type === 'add_recipe') {
        var arName = (args[0] || '').trim();
        if (!arName) throw new Error('Recipe name required');
        var arSheet = getSpreadsheet().getSheetByName(TABS.RECIPES);
        if (!arSheet) throw new Error('Recipes tab not found');
        // RECIPE_HEADERS: Name | Cuisine | Servings | Prep Time | Link | Ingredients | Tags | Notes
        arSheet.getRange(arSheet.getLastRow() + 1, 1, 1, RECIPE_HEADERS.length).setValues([[
          arName,
          (args[1] || '').trim(),   // cuisine
          (args[2] || '').trim(),   // servings
          (args[3] || '').trim(),   // prep time
          '',                       // link (not supplied via chat)
          (args[4] || '').trim(),   // ingredients (semicolon-sep)
          (args[5] || '').trim(),   // tags
          ''                        // notes
        ]]);
        executed.push(type + ' (' + arName + ')');
      }
      else if (type === 'delete_recipe') {
        var drRow = parseInt(args[0], 10);
        if (isNaN(drRow) || drRow < 2) throw new Error('Invalid recipe row: ' + args[0]);
        var drSheet = getSpreadsheet().getSheetByName(TABS.RECIPES);
        if (!drSheet) throw new Error('Recipes tab not found');
        drSheet.deleteRow(drRow);
        executed.push(type + ' (row ' + drRow + ')');
      }

      // ---- Meal Planner (Issue #122) ----------------------------------------
      else if (type === 'suggest_meals_week') {
        var smWeek = getCurrentWeekStart_();
        var smSuggestions = suggestWeekMeals_(smWeek);
        var smLines = smSuggestions.map(function(s) { return s.day + ': ' + s.meal + ' (' + s.type + ')'; });
        executed.push('suggest_meals_week → ' + smLines.join(', ') +
          (smSuggestions.some(function(s) { return s.noAi; }) ? ' (from your history without AI, not saved: keep the ones you want in Meal Plan)' : ''));
      }
      else if (type === 'set_meal') {
        var smDay  = (args[0] || '').trim();
        var smName = (args[1] || '').trim();
        var smType = (args[2] || '').trim() || 'Home Cooked';
        if (!smDay || !smName) throw new Error('day and meal_name required');
        var smWeekStart = getCurrentWeekStart_();
        upsertMealPlanEntry_(smWeekStart, smDay, '', smName, smType, 'Planned', '');
        executed.push('set_meal (' + smDay + ': ' + smName + ')');
      }

      // ---- Home Items -------------------------------------------------------
      else if (type === 'add_home_item') {
        var ahItem = (args[0] || '').trim();
        if (!ahItem) throw new Error('Item name required');
        var ahSheet = getSpreadsheet().getSheetByName(TABS.HOME_ITEMS);
        if (!ahSheet) throw new Error('Home Items tab not found');
        // HOME_ITEM_HEADERS: Item | Category | Purchase Date | Warranty Expiry | Last Service | Next Service | Interval (mo) | Notes
        ahSheet.getRange(ahSheet.getLastRow() + 1, 1, 1, HOME_ITEM_HEADERS.length).setValues([[
          ahItem,
          (args[1] || '').trim(),   // category
          '',                       // purchase date (not supplied via chat)
          (args[2] || '').trim(),   // warranty expiry
          '', '',                   // last/next service
          args[3] !== undefined ? (Number(args[3]) || '') : '',  // interval months
          (args[4] || '').trim()    // notes
        ]]);
        executed.push(type + ' (' + ahItem + ')');
      }
      else if (type === 'record_home_service') {
        var rhArg   = (args[0] || '').trim();
        var rhSheet = getSpreadsheet().getSheetByName(TABS.HOME_ITEMS);
        if (!rhSheet || rhSheet.getLastRow() < 2) throw new Error('Home Items tab is empty');
        var rhRow   = parseInt(rhArg, 10);
        if (isNaN(rhRow) || rhRow < 2) {
          var rhVals = rhSheet.getRange(2, 1, rhSheet.getLastRow() - 1, 1).getValues();
          for (var rhi = 0; rhi < rhVals.length; rhi++) {
            if (String(rhVals[rhi][0]).toLowerCase().indexOf(rhArg.toLowerCase()) !== -1) {
              rhRow = rhi + 2; break;
            }
          }
        }
        if (!rhRow || rhRow < 2) throw new Error('Home item not found: ' + rhArg);
        var rhResult = webRecordService_({ parameter: { row: rhRow } });
        executed.push(type + ' (next: ' + (rhResult.nextService || 'N/A — no interval set') + ')');
      }

      // ---- Shopping ---------------------------------------------------------
      else if (type === 'add_shopping_item') {
        var asStore = (args[0] || '').trim();
        var asText  = (args[1] || '').trim();
        if (!asStore || !asText) throw new Error('Store name and item text are both required');
        var asStores = getShoppingList_();
        var asFound  = null;
        // "usual": the store it's usually bought at (Learning.js), else the first list.
        if (/^(usual|auto|any)$/i.test(asStore)) asFound = (typeof rlUsualList_ === 'function' ? rlUsualList_(asStores, asText) : null) || asStores[0] || null;
        for (var asi = 0; !asFound && asi < asStores.length; asi++) {
          if (asStores[asi].storeName.toLowerCase().indexOf(asStore.toLowerCase()) !== -1) {
            asFound = asStores[asi]; break;
          }
        }
        if (!asFound) throw new Error('Store not found: ' + asStore + '. Available: ' +
          asStores.map(function(s) { return s.storeName; }).join(', '));
        addShoppingItem_(asFound.tabId, asText);
        executed.push(type + ' (' + asText + ' → ' + asFound.storeName + ')');
      }

      // ---- Goals ------------------------------------------------------------
      else if (type === 'add_goal') {
        var agTitle = (args[0] || '').trim();
        if (!agTitle) throw new Error('Goal title required');
        // createGoal_(title, description, status, category, year, notes)
        createGoal_(agTitle, (args[2] || '').trim(), 'To Do', (args[1] || '').trim(), '', '');
        executed.push(type + ' (' + agTitle + ')');
      }
      else if (type === 'update_goal') {
        var ugId    = (args[0] || '').trim();
        var ugField = (args[1] || '').trim();
        var ugVal   = (args[2] || '').trim();
        if (!ugId) throw new Error('Goal ID required');
        var ugFields = {};
        ugFields[ugField] = ugVal;
        updateGoal_(ugId, ugFields);
        executed.push(type + ' (' + ugId + ')');
      }
      else if (type === 'delete_goal') {
        var dgId = (args[0] || '').trim();
        if (!dgId) throw new Error('Goal ID required');
        deleteGoal_(dgId);
        executed.push(type + ' (' + dgId + ')');
      }

      // ---- Interests --------------------------------------------------------
      else if (type === 'delete_interest') {
        var diId = (args[0] || '').trim();
        if (!diId) throw new Error('Interest ID required');
        deleteInterest_(diId);
        executed.push(type + ' (' + diId + ')');
      }

      // ---- Ideas ------------------------------------------------------------
      else if (type === 'add_idea') {
        var aiText = (args[0] || '').trim();
        if (!aiText) throw new Error('Idea text required');
        var aiSheet = getSpreadsheet().getSheetByName(TABS.IDEAS);
        if (!aiSheet) throw new Error('Ideas tab not found');
        var aiTz      = Session.getScriptTimeZone();
        var aiNow     = new Date();
        var aiDateStr = Utilities.formatDate(aiNow, aiTz, 'yyyy-MM-dd');
        var aiDateKey = Utilities.formatDate(aiNow, aiTz, 'yyyyMMdd');
        var aiLastRow = aiSheet.getLastRow();
        var aiCount   = 1;
        if (aiLastRow >= 2) {
          var aiIds = aiSheet.getRange(2, 1, aiLastRow - 1, 1).getValues();
          aiIds.forEach(function(r) {
            if (String(r[0]).indexOf('IDEA-' + aiDateKey) === 0) aiCount++;
          });
        }
        var aiId = 'IDEA-' + aiDateKey + '-' + (aiCount < 10 ? '0' + aiCount : String(aiCount));
        aiSheet.getRange(aiLastRow + 1, 1, 1, IDEA_HEADERS.length).setValues([[
          aiId, aiDateStr, aiText, (args[1] || '').trim(), (args[2] || '').trim(), '', 'New'
        ]]);
        executed.push(type + ' (' + aiId + ')');
      }
      else if (type === 'add_thought') {
        var atText = (args[0] || '').trim();
        if (!atText) throw new Error('Thought text required');
        var atSheet = getSpreadsheet().getSheetByName(TABS.IDEAS);
        if (!atSheet) throw new Error('Ideas tab not found');
        var atTz      = Session.getScriptTimeZone();
        var atNow     = new Date();
        var atDateStr = Utilities.formatDate(atNow, atTz, 'yyyy-MM-dd');
        var atDateKey = Utilities.formatDate(atNow, atTz, 'yyyyMMdd');
        var atLastRow = atSheet.getLastRow();
        var atCount   = 1;
        if (atLastRow >= 2) {
          var atIds = atSheet.getRange(2, 1, atLastRow - 1, 1).getValues();
          atIds.forEach(function(r) {
            if (String(r[0]).indexOf('IDEA-' + atDateKey) === 0) atCount++;
          });
        }
        var atId = 'IDEA-' + atDateKey + '-' + (atCount < 10 ? '0' + atCount : String(atCount));
        atSheet.getRange(atLastRow + 1, 1, 1, IDEA_HEADERS.length).setValues([[
          atId, atDateStr, atText, '', '', '', 'Thought'
        ]]);
        executed.push('add_thought (' + atId + ')');
      }
      else if (type === 'shelve_thought') {
        var stId       = (args[0] || '').trim();
        var stCategory = (args[1] || 'General').trim();
        if (!stId) throw new Error('Thought ID required');
        webShelveThought_(makeFakeEvent_({ id: stId, category: stCategory }));
        executed.push('shelve_thought (' + stId + ' → ' + stCategory + ')');
      }
      else if (type === 'promote_idea') {
        var piId = (args[0] || '').trim();
        if (!piId) throw new Error('Idea ID required');
        var piResult = webPromoteIdea_({ parameter: { id: piId } });
        executed.push(type + ' (task: ' + piResult.taskId + ')');
      }
      else if (type === 'archive_idea') {
        var arId = (args[0] || '').trim();
        if (!arId) throw new Error('Idea ID required');
        var arFound = findIdeaRow_(arId);
        arFound.sheet.getRange(arFound.rowNum, 7).setValue('Archived');
        executed.push(type + ' (' + arId + ')');
      }

      // ---- Itinerary --------------------------------------------------------
      else if (type === 'add_itinerary_item') {
        var aiTK = tripKeyArgs_();
        webAddItineraryItem_(makeFakeEvent_({
          tripKey:   aiTK.tripKey,
          type:      aiTK.rest[0] || 'manual',
          title:     aiTK.rest[1] || '',
          date:      aiTK.rest[2] || '',
          startTime: aiTK.rest[3] || '',
          endTime:   aiTK.rest[4] || '',
          location:  aiTK.rest[5] || '',
          notes:     aiTK.rest[6] || '',
        }));
        executed.push('add_itinerary_item (' + (aiTK.rest[1] || '') + ' on ' + (aiTK.rest[2] || '') + ')');
      }
      else if (type === 'update_itinerary_item') {
        var uitParams = { id: args[0] || '' };
        uitParams[args[1] || ''] = args[2] || '';
        webUpdateItineraryItem_(makeFakeEvent_(uitParams));
        executed.push('update_itinerary_item (' + args[0] + ' ' + args[1] + '=' + args[2] + ')');
      }
      else if (type === 'delete_itinerary_item') {
        webDeleteItineraryItem_(makeFakeEvent_({ id: args[0] || '' }));
        executed.push('delete_itinerary_item (' + args[0] + ')');
      }
      else if (type === 'set_trip_context') {
        var stcTK = tripKeyArgs_();
        // No `notes` key at all. It used to send '' here, which cleared the
        // trip's briefing as a side effect of setting its label — harmless
        // while nothing wrote briefings, and destructive the moment they exist.
        // webSetTripMeta_ now preserves what it is not given.
        webSetTripMeta_(makeFakeEvent_({ tripKey: stcTK.tripKey, context: stcTK.rest[0] || '' }));
        executed.push('set_trip_context (' + stcTK.tripKey + ' \u2192 ' + (stcTK.rest[0] || '') + ')');
      }
      else if (type === 'set_trip_characteristics') {
        var stcsTK = tripKeyArgs_();
        // Only `characteristics` — webSetTripMeta_ preserves every field it is not
        // given, which is what keeps this from clearing the context or briefing.
        webSetTripMeta_(makeFakeEvent_({
          tripKey: stcsTK.tripKey,
          characteristics: stcsTK.rest.join(',').trim(),
        }));
        executed.push('set_trip_characteristics (' + stcsTK.tripKey + ' \u2192 ' +
                      stcsTK.rest.join(',').trim() + ')');
      }
      else if (type === 'set_trip_briefing') {
        var stbTK = tripKeyArgs_();
        // Re-join on '|' — the briefing is a sentence, and a sentence may well
        // contain the delimiter. Everything after the trip key is the briefing.
        setTripBriefing_(stbTK.tripKey, stbTK.rest.join('|').trim());
        executed.push('set_trip_briefing (' + stbTK.tripKey + ')');
      }

      // ---- Packing ----------------------------------------------------------
      else if (type === 'add_packing_item') {
        var apiTK = tripKeyArgs_();
        webAddPackingItem_(makeFakeEvent_({
          tripKey:  apiTK.tripKey,
          person:   apiTK.rest[0] || 'shared',
          category: apiTK.rest[1] || 'General',
          item:     apiTK.rest[2] || '',
        }));
        executed.push('add_packing_item (' + (apiTK.rest[2] || '') + ' for ' + (apiTK.rest[0] || 'shared') + ')');
      }
      else if (type === 'check_packing_item') {
        webUpdatePackingItem_(makeFakeEvent_({ id: args[0] || '', checked: args[1] || 'true' }));
        executed.push('check_packing_item (' + args[0] + ' = ' + args[1] + ')');
      }
      else if (type === 'delete_packing_item') {
        webDeletePackingItem_(makeFakeEvent_({ id: args[0] || '' }));
        executed.push('delete_packing_item (' + args[0] + ')');
      }
      else if (type === 'generate_packing_list') {
        var gplTK = tripKeyArgs_();
        webGeneratePacking_(makeFakeEvent_({ tripKey: gplTK.tripKey, startDate: gplTK.rest[0] || '', endDate: gplTK.rest[1] || '' }));
        executed.push('generate_packing_list (' + gplTK.tripKey + ')');
      }

      // ---- Project tasks ----------------------------------------------------
      else if (type === 'add_project_task') {
        var ptProjId = findProjectIdByName_(args[0]);
        if (!ptProjId) throw new Error('Project not found: ' + args[0]);
        webAddProjectTask_(makeFakeEvent_({
          projectId: ptProjId,
          task:      args[1] || '',
          priority:  args[2] || 'Medium',
          dueDate:   args[3] || '',
        }));
        executed.push('add_project_task (' + (args[1] || '') + ' \u2192 ' + args[0] + ')');
      }
      else if (type === 'complete_project_task') {
        var cptRow = findProjectTaskRow_(args[0], args[1]);
        if (!cptRow) throw new Error('Project task not found: ' + args[1] + ' in ' + args[0]);
        webCompleteProjectTask_(cptRow);
        executed.push('complete_project_task (' + (args[1] || '') + ')');
      }
      else if (type === 'delete_project_task') {
        var dptRow = findProjectTaskRow_(args[0], args[1]);
        if (!dptRow) throw new Error('Project task not found: ' + args[1] + ' in ' + args[0]);
        webDeleteProjectTask_(makeFakeEvent_({ row: String(dptRow) }));
        executed.push('delete_project_task (' + (args[1] || '') + ')');
      }

      // ---- Existing gaps ---------------------------------------------------
      else if (type === 'recipe_to_shopping') {
        var rtsRow = parseInt(args[0], 10);
        if (isNaN(rtsRow) || rtsRow < 2) throw new Error('Invalid recipe row: ' + args[0]);
        var rtsSheet = getSpreadsheet().getSheetByName(TABS.RECIPES);
        if (!rtsSheet) throw new Error('Recipes tab not found');
        var rtsIngrRaw = String(rtsSheet.getRange(rtsRow, 6).getValue() || '').trim();
        var rtsIngr    = rtsIngrRaw.split(';').map(function(s) { return s.trim(); }).filter(Boolean);
        if (rtsIngr.length === 0) throw new Error('No ingredients found in recipe row ' + rtsRow);
        addRecipeIngredients_(rtsIngr);
        executed.push('recipe_to_shopping (row ' + rtsRow + ', ' + rtsIngr.length + ' ingredients)');
      }
      else if (type === 'delete_home_item') {
        webDeleteHomeItem_(makeFakeEvent_({ row: args[0] || '' }));
        executed.push('delete_home_item (row ' + args[0] + ')');
      }
      else if (type === 'update_idea') {
        var uiParams = { id: args[0] || '' };
        uiParams[args[1] || ''] = args[2] || '';
        webUpdateIdea_(makeFakeEvent_(uiParams));
        executed.push('update_idea (' + args[0] + ' ' + args[1] + '=' + args[2] + ')');
      }
      else if (type === 'toggle_shopping_item') {
        var allStores = getShoppingList_();
        var storeQ    = (args[0] || '').toLowerCase();
        var tgtStore  = null;
        for (var tsi = 0; tsi < allStores.length; tsi++) {
          if (allStores[tsi].storeName.toLowerCase().indexOf(storeQ) >= 0 ||
              allStores[tsi].tabId.toLowerCase().indexOf(storeQ) >= 0) {
            tgtStore = allStores[tsi];
            break;
          }
        }
        if (!tgtStore) throw new Error('Shopping store not found: ' + args[0]);
        var itemQ   = (args[1] || '').toLowerCase();
        var tgtItem = null;
        for (var tii = 0; tii < tgtStore.items.length; tii++) {
          if (tgtStore.items[tii].text.toLowerCase().indexOf(itemQ) >= 0) {
            tgtItem = tgtStore.items[tii];
            break;
          }
        }
        if (!tgtItem) throw new Error('Shopping item not found: ' + args[1] + ' in ' + args[0]);
        webToggleShoppingItem_(makeFakeEvent_({ tabId: tgtStore.tabId, index: tgtItem.index }));
        executed.push('toggle_shopping_item (' + args[1] + ' in ' + args[0] + ')');
      }

      // ---- Interests (add — log_interest already handles auto-capture) --------
      else if (type === 'add_interest') {
        var aiPerson   = (args[0] || 'Ahmed').trim();
        var aiInterest = (args[1] || '').trim();
        var aiCategory = (args[2] || 'Other').trim();
        var aiNotes2   = (args[3] || '').trim();
        if (!aiInterest) throw new Error('Interest text required');
        createInterest_(aiPerson, aiInterest, aiCategory, 'Chat', aiNotes2);
        executed.push(type + ' (' + aiPerson + ': ' + aiInterest + ')');
      }

      // ---- Bills (delete) -----------------------------------------------------
      else if (type === 'delete_bill' && isNaN(parseInt(args[0], 10)) && typeof bsBillRows_ === 'function' && bsBillRows_(Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM'))) {
        // Only a bill VERA itself holds (Bill Schedule, not a tracker line) can go from here.
        var dbName = bsFindBill_(bsBillRows_(Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM')), args[0]);
        if (!dbName) throw new Error('Bill not found: ' + (args[0] || ''));
        var dbOut = bsDeleteScheduleBill_(dbName);
        if (!dbOut.ok) throw new Error(dbOut.error);
        executed.push(type + ' (' + dbName + ')');
      }
      else if (type === 'delete_bill') {
        var dbRow = parseInt(args[0], 10);
        if (isNaN(dbRow) || dbRow < 2) throw new Error('Invalid bill row: ' + args[0]);
        var dbSheet = getSpreadsheet().getSheetByName(TABS.BILLS);
        if (!dbSheet) throw new Error('Bills tab not found');
        if (dbRow > dbSheet.getLastRow()) throw new Error('Row ' + dbRow + ' out of range');
        dbSheet.deleteRow(dbRow);
        executed.push(type + ' (row ' + dbRow + ')');
      }

      // ---- Countries ----------------------------------------------------------
      else if (type === 'add_country') {
        if (!args[0]) throw new Error('Country name required');
        webAddCountry_(makeFakeEvent_({
          country:   args[0] || '',
          city:      args[1] || '',
          year:      args[2] || '',
          traveller: args[3] || 'Both',
          notes:     args[4] || '',
        }));
        executed.push(type + ' (' + args[0] + ')');
      }
      else if (type === 'delete_country') {
        var dcId = (args[0] || '').trim();
        if (!dcId) throw new Error('Country ID required');
        webDeleteCountry_(makeFakeEvent_({ id: dcId }));
        executed.push(type + ' (' + dcId + ')');
      }

      // ---- Bucket List --------------------------------------------------------
      else if (type === 'add_bucket_item') {
        if (!args[0]) throw new Error('Country name required');
        webAddBucketItem_(makeFakeEvent_({
          country:    args[0] || '',
          city:       args[1] || '',
          targetYear: args[2] || '',
          traveller:  args[3] || 'Both',
          stars:      args[4] || '',
          dreamTrip:  args[5] || '',
          notes:      args[6] || '',
        }));
        executed.push(type + ' (' + args[0] + (args[1] ? ', ' + args[1] : '') + ')');
      }
      else if (type === 'update_bucket_item') {
        var ubId    = (args[0] || '').trim();
        var ubField = (args[1] || '').trim().toLowerCase();
        var ubVal   = (args[2] || '').trim();
        if (!ubId) throw new Error('Bucket item ID required');
        var ubParams = { id: ubId };
        if (ubField === 'visited') ubParams.visited = ubVal;
        else if (ubField === 'stars') ubParams.stars = ubVal;
        else throw new Error('Unknown field: ' + ubField + '. Valid: visited, stars');
        webUpdateBucketItem_(makeFakeEvent_(ubParams));
        executed.push(type + ' (' + ubId + ' ' + ubField + '=' + ubVal + ')');
      }
      else if (type === 'delete_bucket_item') {
        var dbiId = (args[0] || '').trim();
        if (!dbiId) throw new Error('Bucket item ID required');
        webDeleteBucketItem_(makeFakeEvent_({ id: dbiId }));
        executed.push(type + ' (' + dbiId + ')');
      }
      else if (type === 'add_gym_sessions') {
        var agsTK   = tripKeyArgs_();
        var tripKey = agsTK.tripKey;
        if (!tripKey) throw new Error('Trip key required');

        // Find all dates in this trip's itinerary
        var itinSheet = getSpreadsheet().getSheetByName(TABS.ITINERARY);
        if (!itinSheet || itinSheet.getLastRow() < 2) throw new Error('Itinerary tab is empty');
        var tripRows = itinSheet.getRange(2, 1, itinSheet.getLastRow() - 1, ITINERARY_HEADERS.length).getValues();
        var tripDates = [];
        tripRows.forEach(function(row) {
          if (!tripRowIs_(row[1], row[ITINERARY_HEADERS.length - 1], tripKey)) return;
          var ds = String(row[4] || '').trim(); // col 4 = Date
          if (/^\d{4}-\d{2}-\d{2}$/.test(ds)) tripDates.push(ds);
        });
        if (!tripDates.length) throw new Error('No itinerary items found for trip: ' + tripKey);
        tripDates.sort();
        var minDate = tripDates[0], maxDate = tripDates[tripDates.length - 1];
        if (minDate === maxDate) throw new Error('Trip only spans one day — no interior days for gym sessions');

        var cfg2      = getConfigValues();
        var blockTime = (cfg2['fitness_travel_block_time']     || '07:00').trim();
        var blockDur  = parseInt(cfg2['fitness_travel_block_duration'] || '60', 10) || 60;
        var endTime   = incrementTime_(blockTime, blockDur);
        var tz2       = Session.getScriptTimeZone();
        var cursor    = new Date(minDate + 'T00:00:00');
        var endDate   = new Date(maxDate + 'T00:00:00');
        cursor.setDate(cursor.getDate() + 1); // skip arrival day
        var added = 0;
        while (cursor < endDate) { // < = skip departure day
          webAddItineraryItem_(makeFakeEvent_({
            tripKey: tripKey, type: 'activity', title: 'Morning gym session',
            date:    Utilities.formatDate(cursor, tz2, 'yyyy-MM-dd'),
            startTime: blockTime, endTime: endTime, location: 'Hotel fitness center', notes: '',
          }));
          cursor.setDate(cursor.getDate() + 1);
          added++;
        }
        executed.push('add_gym_sessions (' + added + ' block(s) \u2192 ' + tripKey + ')');
      }
      else if (type === 'log_receipt_items') {
        var riItem  = (args[0] || '').trim();
        if (!riItem) throw new Error('item name required');
        var riNorm  = normalizeItemName_(riItem);
        var riCat   = (args[1] || 'Other').trim();
        var riQty   = args[2] !== undefined && args[2] !== '' ? parseFloat(args[2]) : null;
        var riUnit  = (args[3] || '').trim();
        var riStore = (args[4] || '').trim();
        var riPrice = args[5] !== undefined && args[5] !== '' ? parseFloat(args[5]) : null;
        logPurchaseItems_([{
          item: riItem, normalized: riNorm, category: riCat,
          qty: riQty, unit: riUnit, store: riStore, price: riPrice,
        }], 'receipt');
        executed.push('log_receipt_items (' + riItem + ')');
      }

      // ---- Takeouts (Issue #112) -----------------------------------------
      else if (type === 'add_takeout_restaurant') {
        var atrName = (args[0] || '').trim();
        if (!atrName) throw new Error('restaurant name required');
        webAddTakeoutRestaurant_({
          name:    atrName,
          cuisine: (args[1] || '').trim(),
          phone:   (args[2] || '').trim(),
          website: (args[3] || '').trim(),
          rating:  args[4] && args[4].trim() ? Number(args[4]) : '',
          notes:   (args[5] || '').trim(),
        });
        executed.push('add_takeout_restaurant (' + atrName + ')');
      }
      else if (type === 'add_takeout_item') {
        var atiRest = (args[0] || '').trim();
        var atiItem = (args[1] || '').trim();
        if (!atiRest || !atiItem) throw new Error('restaurant and item name required');
        webAddTakeoutItem_({
          restaurant:  atiRest,
          item:        atiItem,
          description: (args[2] || '').trim(),
          rating:      args[3] && args[3].trim() ? Number(args[3]) : '',
          notes:       (args[4] || '').trim(),
        });
        executed.push('add_takeout_item (' + atiItem + ' @ ' + atiRest + ')');
      }
      else if (type === 'delete_takeout_restaurant') {
        var dtrName = (args[0] || '').trim();
        if (!dtrName) throw new Error('restaurant name required');
        webDeleteTakeoutRestaurant_({ name: dtrName });
        executed.push('delete_takeout_restaurant (' + dtrName + ')');
      }
      else if (type === 'delete_takeout_item') {
        var dtiRest = (args[0] || '').trim();
        var dtiItem = (args[1] || '').trim();
        if (!dtiRest || !dtiItem) throw new Error('restaurant name and item name required');
        // Look up row by restaurant + item name (case-insensitive)
        var dtiSheet = getSpreadsheet().getSheetByName(TABS.TAKEOUT_ITEMS);
        if (!dtiSheet || dtiSheet.getLastRow() < 2) throw new Error('No takeout items found');
        var dtiData = dtiSheet.getRange(2, 1, dtiSheet.getLastRow() - 1, 2).getValues();
        var dtiRow  = -1;
        for (var di = 0; di < dtiData.length; di++) {
          if (String(dtiData[di][0]).trim().toLowerCase() === dtiRest.toLowerCase() &&
              String(dtiData[di][1]).trim().toLowerCase() === dtiItem.toLowerCase()) {
            dtiRow = di + 2; break;
          }
        }
        if (dtiRow < 2) throw new Error('Item "' + dtiItem + '" not found at "' + dtiRest + '"');
        webDeleteTakeoutItem_({ row: dtiRow });
        executed.push('delete_takeout_item (' + dtiItem + ' @ ' + dtiRest + ')');
      }

      // ---- Pantry / Purchase History (Issue #111) --------------------------
      else if (type === 'add_purchase') {
        var apItem  = (args[0] || '').trim();
        if (!apItem) throw new Error('item name required');
        var apNorm  = normalizeItemName_(apItem);
        var apCat   = (args[1] || 'Other').trim();
        var apQty   = args[2] && args[2].trim() ? parseFloat(args[2]) : null;
        var apUnit  = (args[3] || '').trim();
        var apStore = (args[4] || '').trim();
        var apPrice = args[5] && args[5].trim() ? parseFloat(args[5]) : null;
        logPurchaseItems_([{
          item: apItem, normalized: apNorm, category: apCat,
          qty: apQty, unit: apUnit, store: apStore, price: apPrice,
        }], 'manual');
        executed.push('add_purchase (' + apItem + ')');
      }

      // Career
      else if (type === 'renew_credential') {
        var rcOut = carCredRenew_(args[0] || '', (args[1] || '').trim());
        if (!rcOut.ok) throw new Error(rcOut.error);
        executed.push(type + ' (' + rcOut.name + ' to ' + rcOut.expires + ')');
      }
      else if (type === 'log_practice') {
        var lpOut = lgChatLogPractice_(args);
        if (!lpOut.ok) throw new Error(lpOut.error);
        executed.push(type + ' (' + lpOut.goal + (lpOut.minutes ? ', ' + lpOut.minutes + ' min' : '') + ')');
      }
      else if (type === 'add_learning') {
        var alOut = lgChatAddLearning_(args);
        if (!alOut.ok) throw new Error(alOut.error);
        executed.push(type + ' (' + alOut.item.title + ')');
      }
      else if (type === 'start_trial') {
        var stOut = lgChatStartTrial_(args);
        if (!stOut.ok) throw new Error(stOut.error);
        executed.push(type + ' (' + stOut.weeks + ' weeks)');
      }
      else if (type === 'log_giving') {
        var lgOut = lfChatLogGiving_(args);
        if (!lgOut.ok) throw new Error(lgOut.error);
        executed.push(type + ' (' + lgOut.entry.organisation + ')');
      }
      else if (type === 'log_credits') {
        var lcOut = webCareerLogCredits_({ name: args[0] || '', n: args[1] });
        if (!lcOut.ok) throw new Error(lcOut.error);
        executed.push(type + ' (' + lcOut.name + ': ' + lcOut.creditsEarned + ')');
      }
      else if (type === 'add_career_win') {
        var cwWin    = (args[0] || '').trim();
        var cwImpact = (args[1] || '').trim();
        var cwCat    = (args[2] || 'Project').trim();
        var cwDate   = (args[3] || '').trim() || Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
        if (cwWin) {
          webAddCareerWin_({ parameter: { win: cwWin, impact: cwImpact, category: cwCat, date: cwDate } });
          executed.push('add_career_win (' + cwWin.slice(0, 40) + ')');
        }
      }

      else if (type === 'add_career_goal') {
        var cgTitle   = (args[0] || '').trim();
        var cgHorizon = (args[1] || '1yr').trim();
        var cgCat     = (args[2] || '').trim();
        var cgNotes   = (args[3] || '').trim();
        if (cgTitle) {
          webAddCareerGoal_({ parameter: { title: cgTitle, horizon: cgHorizon, category: cgCat, notes: cgNotes, status: 'Active' } });
          executed.push('add_career_goal (' + cgTitle + ')');
        }
      }

      else if (type === 'update_career_position') {
        // Field-by-field update: read current position, patch the field, then overwrite
        var cpField = (args[0] || '').trim();
        var cpValue = (args[1] || '').trim();
        if (cpField && cpValue) {
          var cpCur = webGetCareer_();
          var cpPos = (cpCur && cpCur.position) ? cpCur.position : {};
          cpPos[cpField] = cpValue;
          webUpdateCareerPosition_({ parameter: cpPos });
          executed.push('update_career_position (' + cpField + '=' + cpValue + ')');
        }
      }

      // Prescriptions (Issue #116)
      else if (type === 'add_prescription') {
        var rxPerson = (args[0] || 'Ahmed').trim();
        var rxMed    = (args[1] || '').trim();
        var rxDose   = (args[2] || '').trim();
        var rxFreq   = (args[3] || '').trim();
        var rxRefill = (args[4] || '').trim();
        var rxNotes  = (args[5] || '').trim();
        if (rxMed) {
          webAddPrescription_({ parameter: { person: rxPerson, medication: rxMed, dosage: rxDose, frequency: rxFreq, refillDate: rxRefill, notes: rxNotes, active: 'Yes' } });
          executed.push('add_prescription (' + rxPerson + ': ' + rxMed + ')');
        }
      }

      else if (type === 'decide_trip_option') {
        var dtTrip  = (args[0] || '').trim();
        var dtGroup = (args[1] || '').trim();
        var dtPick  = (args[2] || '').trim();
        // TripKey is "YYYY-MM-DD|Label", so the generic pipe split breaks it.
        var dtA = tripKeyArgs_();
        if (/^\d{4}-\d{2}-\d{2}$/.test(args[0] || '')) {
          dtTrip = dtA.tripKey; dtGroup = (dtA.rest[0] || '').trim(); dtPick = (dtA.rest[1] || '').trim();
        }
        if (!dtTrip || !dtGroup || !dtPick) {
          errors.push('decide_trip_option: tripKey, groupKey and an option are all required');
        } else {
          // Claude names the option loosely ("the beach one"), so resolve it
          // against the group's real members rather than trusting an item id.
          var dtRange = tdDecideRange_(dtTrip, dtGroup, {});   // #232: the calendar's holds need the trip's dates
          var dtItin = webGetItinerary_({ parameter: { tripKey: dtTrip, startDate: dtRange.start, endDate: dtRange.end } }, { skipEventTz: true });
          var dtMembers = (dtItin.items || []).filter(function(it) {
            var m = {}; try { m = JSON.parse(it.metadata || '{}') || {}; } catch (e2) {}
            return m.optionGroup === dtGroup;
          });
          var needle = dtPick.toLowerCase();
          var dtMatch = dtMembers.filter(function(it) { return String(it.id) === dtPick; })[0] ||
                        dtMembers.filter(function(it) { return String(it.title || '').toLowerCase().indexOf(needle) !== -1; })[0] ||
                        dtMembers.filter(function(it) {
                          return needle.split(/\s+/).some(function(w) {
                            return w.length > 3 && String(it.title || '').toLowerCase().indexOf(w) !== -1;
                          });
                        })[0];
          if (!dtMembers.length) {
            errors.push('decide_trip_option: no open decision found for ' + dtGroup);
          } else if (!dtMatch) {
            errors.push('decide_trip_option: "' + dtPick + '" matches none of ' +
                        dtMembers.map(function(m) { return '"' + m.title + '"'; }).join(', '));
          } else {
            webDecideTripOption_({ parameter: { tripKey: dtTrip, groupKey: dtGroup, itemId: dtMatch.id, startDate: dtRange.start, endDate: dtRange.end } });
            executed.push('decide_trip_option (' + dtMatch.title + ')');
          }
        }
      }

      else if (type === 'snooze_trip_decision') {
        var szA = tripKeyArgs_();
        var szTrip  = /^\d{4}-\d{2}-\d{2}$/.test(args[0] || '') ? szA.tripKey : (args[0] || '').trim();
        var szRest  = /^\d{4}-\d{2}-\d{2}$/.test(args[0] || '') ? szA.rest : args.slice(1);
        var szGroup = (szRest[0] || '').trim();
        var szDays  = parseInt(szRest[1] || '3', 10) || 3;
        if (!szTrip || !szGroup) {
          errors.push('snooze_trip_decision: tripKey and groupKey are required');
        } else {
          webSnoozeTripDecision_({ parameter: { tripKey: szTrip, groupKey: szGroup, days: String(szDays) } });
          executed.push('snooze_trip_decision (' + szDays + 'd)');
        }
      }

      else if (type === 'add_important_date') {
        var idLabel  = (args[0] || '').trim();
        var idWhen   = (args[1] || '').trim();
        var idPerson = (args[2] || '').trim();
        var idCal    = (args[3] || '').trim().toLowerCase();
        var idNotes  = (args[4] || '').trim();

        if (!idLabel || !idWhen) {
          errors.push('add_important_date: a label and a date are both required');
        } else if (!parseDateRule_(idWhen) &&
                   !/^\d{2}-\d{2}$/.test(idWhen) &&
                   !/^\d{4}-\d{2}-\d{2}$/.test(idWhen)) {
          // Refuse rather than write a row that resolves to nothing. A dead row
          // looks saved in the dashboard but never fires and never lands on a
          // calendar, which is the worst of both.
          errors.push('add_important_date: "' + idWhen + '" is not a date or a rule I can resolve ' +
                      '(use MM-DD, YYYY-MM-DD, "3rd sun of sep", "last mon of may", or "<label> -6d")');
        } else {
          var idOn = (idCal === 'yes' || idCal === 'true' || idCal === 'calendar') ? 'Yes' : '';
          // Same label already on file → update it instead of leaving two rows
          // that disagree. Saying it twice should not create a duplicate.
          var idExisting = null;
          try {
            var idAll = webGetImportantDates_();
            (idAll && idAll.dates || []).forEach(function(d) {
              if (!idExisting && String(d.Label || '').trim().toLowerCase() === idLabel.toLowerCase()) idExisting = d;
            });
          } catch (idLookupErr) { /* fall through to add */ }

          if (idExisting) {
            webUpdateImportantDate_({ parameter: {
              id: idExisting.ID, label: idLabel, date: idWhen,
              person: idPerson || String(idExisting.Person || ''),
              notes:  idNotes  || String(idExisting.Notes  || ''),
              addToCalendar: idOn,
            }});
            executed.push('add_important_date (updated "' + idLabel + '" → ' + idWhen +
                          (idOn ? ', on the calendar' : '') + ')');
          } else {
            webAddImportantDate_({ parameter: {
              label: idLabel, date: idWhen, person: idPerson,
              notes: idNotes, addToCalendar: idOn,
            }});
            executed.push('add_important_date ("' + idLabel + '" → ' + idWhen +
                          (idOn ? ', on the calendar' : '') + ')');
          }
        }
      }

      else if (type === 'mark_prescription_refilled') {
        var mrPerson = (args[0] || '').trim();
        var mrMed    = (args[1] || '').trim();
        var mrDate   = (args[2] || '').trim();
        if (mrPerson && mrMed && mrDate) {
          // Find the prescription by person + medication name match
          var allRx = webGetPrescriptions_();
          var rxRows = (allRx && allRx.prescriptions) || [];
          var today  = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
          var matched = rxRows.filter(function(r) {
            return r.person.toLowerCase() === mrPerson.toLowerCase() &&
                   r.medication.toLowerCase().indexOf(mrMed.toLowerCase()) >= 0;
          });
          if (matched.length > 0) {
            webUpdatePrescription_({ parameter: { id: matched[0].id, lastFilled: today, refillDate: mrDate } });
            executed.push('mark_prescription_refilled (' + mrPerson + ': ' + matched[0].medication + ')');
          } else {
            errors.push('mark_prescription_refilled: no prescription found for ' + mrPerson + '/' + mrMed);
          }
        }
      }

      // Health Appointments (Issue #85) — calendar-based
      // ACTION:log_health_visit|{appointmentType}|{YYYY-MM-DD or "today"}
      // Creates a DR: calendar event so VERA picks it up on next scan.
      // Fuzzy-matches type against existing calendar appointments to resolve person.
      else if (type === 'log_health_visit') {
        var hvType    = (args[0] || '').trim();
        var hvDateRaw = (args[1] || 'today').trim().toLowerCase();
        var hvDate    = hvDateRaw === 'today'
          ? Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd')
          : hvDateRaw;
        var hvAll    = getHealthAppointments_();
        var hvMatch  = hvAll.filter(function(a) {
          return a.type.toLowerCase().indexOf(hvType.toLowerCase()) >= 0 ||
                 hvType.toLowerCase().indexOf(a.type.toLowerCase()) >= 0;
        });
        var hvPerson = hvMatch.length > 0 ? hvMatch[0].person : 'Ahmed';
        var hvActualType = hvMatch.length > 0 ? hvMatch[0].type : hvType;
        var hvRes = webLogHealthVisit_({ parameter: { person: hvPerson, type: hvActualType, date: hvDate } });
        executed.push('log_health_visit (' + hvPerson + ' · ' + hvActualType + ' on ' + hvRes.visitDate + ', next due ' + (hvRes.nextDue || '?') + ')');
      }

      // ACTION:add_health_appointment|{type}|{person}|{intervalMonths}|{lastAppointment YYYY-MM-DD}|{notes}
      // Creates a DR: calendar event so VERA starts tracking this appointment.
      else if (type === 'add_health_appointment') {
        var haType   = (args[0] || '').trim();
        var haPerson = (args[1] || 'Ahmed').trim();
        var haLast   = (args[3] || '').trim();
        if (haType) {
          var haRes = webLogHealthVisit_({ parameter: { person: haPerson, type: haType, date: haLast } });
          executed.push('add_health_appointment (' + haPerson + ' · ' + haType + ' — calendar event created)');
        }
      }

      // ACTION:read_resource|{name_or_id} — fetch document content; result triggers a second Claude pass
      else if (type === 'sub_list') {
        executed.push('SUBS:' + subChatText_((args[0] || '').trim()));
      }
      else if (type === 'sub_add') {
        executed.push('sub_add (' + subChatAdd_((args[0] || '').trim(), (args[1] || '').trim(), (args[2] || '').trim(), (args[3] || '').trim(), (args[4] || '').trim(), (args[5] || '').trim(), (args[6] || '').trim()) + ')');
      }
      else if (type === 'sub_cancel') {
        executed.push('sub_cancel (' + subChatCancel_((args[0] || '').trim(), (args[1] || '').trim()) + ')');
      }
      else if (type === 'gc_list') {
        executed.push('GIFTCARDS:' + gcChatText_((args[0] || '').trim()));
      }
      else if (type === 'gc_add') {
        executed.push('gc_add (' + gcChatAdd_((args[0] || '').trim(), (args[1] || '').trim(), (args[2] || '').trim(), (args[3] || '').trim(), (args[4] || '').trim(), (args[5] || '').trim(), (args[6] || '').trim()) + ')');
      }
      else if (type === 'gc_used') {
        executed.push('gc_used (' + gcChatUsed_((args[0] || '').trim(), (args[1] || '').trim(), (args[2] || '').trim()) + ')');
      }
      else if (type === 'gc_set') {
        executed.push('gc_set (' + gcChatSet_((args[0] || '').trim(), (args[1] || '').trim(), (args[2] || '').trim()) + ')');
      }
      else if (type === 'ar_fare') {
        executed.push('ar_fare (' + arChatFare_((args[0] || '').trim(), (args[1] || '').trim(), (args[2] || '').trim()) + ')');
      }
      else if (type === 'eye_rx') {
        executed.push('EYE_RX:' + eyChatText_((args[0] || '').trim()));
      }

      else if (type === 'fsa_check') {
        var fcItem = (args[0] || '').trim();
        var fc = fcItem ? cvFsaCheck_(fcItem, 'chat') : { ok: false, error: 'no item' };
        executed.push(fc.ok ? 'FSA_CHECK:' + fc.item + ' → ' + fc.verdict + ' — ' + fc.why + ' (source: ' + fc.source + ')' : 'FSA_CHECK_ERROR:' + (fc.error || 'unknown'));
      }

      else if (type === 'read_resource') {
        var rrQuery = (args[0] || '').trim();
        if (rrQuery) {
          var rrResult = webFetchResourceContent_({ parameter: { id: rrQuery } });
          if (rrResult.ok) {
            executed.push('READ_RESOURCE_CONTENT:' + rrResult.name + '\n' + rrResult.content);
          } else {
            executed.push('READ_RESOURCE_ERROR:' + rrQuery + ' — ' + (rrResult.error || 'unknown error') +
                          (rrResult.detail ? ' (' + rrResult.detail + ')' : ''));
          }
        }
      }

      // ACTION:query_health_due|{appointmentType}  — read-only, result goes back to Claude via executed[]
      else if (type === 'query_health_due') {
        var qdType  = (args[0] || '').trim().toLowerCase();
        var qdAll   = getHealthAppointments_();
        var qdMatch = qdAll.filter(function(a) { return a.type.toLowerCase().indexOf(qdType) >= 0; });
        if (qdMatch.length > 0) {
          var qa = qdMatch[0];
          var qdMsg = qa.type + ': ' + (qa.daysUntil === null
            ? 'no last appointment recorded'
            : qa.daysUntil < 0
              ? 'overdue by ' + Math.abs(qa.daysUntil) + ' days (due ' + qa.nextDue + ')'
              : 'due in ' + qa.daysUntil + ' days (' + qa.nextDue + ')');
          executed.push('query_health_due: ' + qdMsg);
        } else {
          executed.push('query_health_due: no appointment found matching "' + qdType + '"');
        }
      }

      // Credit Card Hub (Issues #115 + #117)
      else if (type === 'log_card_used') {
        var lcCard   = (args[0] || '').trim();
        var lcToday  = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
        if (lcCard) {
          var lcAll    = webGetCards_();
          var lcMatch  = (lcAll.cards || []).filter(function(c) {
            return c.cardName.toLowerCase().indexOf(lcCard.toLowerCase()) >= 0;
          });
          if (lcMatch.length > 0) {
            webUpdateCard_({ parameter: { id: lcMatch[0].id, lastUsed: lcToday } });
            executed.push('log_card_used (' + lcMatch[0].cardName + ')');
          } else {
            errors.push('log_card_used: no card found matching "' + lcCard + '"');
          }
        }
      }

      else if (type === 'mark_perk_used') {
        var mpPerk = (args[0] || '').trim();
        var mpCard = (args[1] || '').trim();
        if (mpPerk) {
          var mpNow  = new Date();
          var mpTz   = Session.getScriptTimeZone();
          var mpAll  = webGetCards_();
          // Active cards only. checkCardPerksExpiring_ ignores perks on inactive
          // cards, so marking one would write a cell nothing ever watches.
          var mpActive = {};
          (mpAll.cards || []).forEach(function(c) {
            if (c.active === 'Yes') mpActive[c.cardName] = true;
          });
          var mpCands = (mpAll.perks || []).filter(function(pk) {
            if (!mpActive[pk.cardName]) return false;
            if (String(pk.perk || '').toLowerCase().indexOf(mpPerk.toLowerCase()) < 0) return false;
            if (mpCard && String(pk.cardName || '').toLowerCase().indexOf(mpCard.toLowerCase()) < 0) return false;
            return true;
          });
          // Autopay perks are not tracked at all, so they are never written —
          // split them out first and say so rather than failing silently.
          var mpAuto  = mpCands.filter(function(pk) { return !!pk.autopay; });
          var mpUsable = mpCands.filter(function(pk) { return !pk.autopay; });
          // Prefer perks not yet used this period. This is what collapses "the
          // Uber credit" to one answer when one of the two is already redeemed.
          var mpUnused = mpUsable.filter(function(pk) {
            return !cardPerkIsUsed_(pk.frequency || 'Monthly', pk.lastUsed, mpNow, mpTz);
          });
          var mpPick = mpUnused.length ? mpUnused : mpUsable;

          function mpLabel(pk) {
            var amt = Number(pk.amount);
            return pk.perk + ' on ' + pk.cardName +
                   (isFinite(amt) && amt ? ' ($' + amt + ')' : '') +
                   ', ' + (pk.frequency || 'Monthly');
          }

          if (mpPick.length === 1) {
            var mpRes = webMarkCardPerkUsed_({ parameter: { id: mpPick[0].id } });
            executed.push('mark_perk_used (' + mpRes.perk + ' · ' + mpRes.cardName +
                          ' → ' + mpRes.period + ')');
            if (mpRes.alreadyMarked) {
              // A multi-year perk has no reset date — periodEndLabel is null for
              // one, and saying "it resets null" is worse than saying nothing. What
              // it has instead is the day the credit comes back.
              if (mpRes.cycleYears) {
                notes.push(mpRes.perk + ' on ' + mpRes.cardName + ' is already marked used — ' +
                           'last claimed ' + mpRes.lastUsed + ', and it is a once-every-' +
                           mpRes.cycleYears + '-years benefit, so it is available again ' +
                           mpRes.eligibleFromLabel + '. Nothing changed.');
              } else {
                notes.push(mpRes.perk + ' on ' + mpRes.cardName + ' was already marked used for ' +
                           mpRes.period + ', so nothing changed. It resets ' + mpRes.periodEndLabel + '.');
              }
            }
          } else if (mpPick.length > 1) {
            // Never guess. executeActions_ runs after Claude has already written
            // its sentence, so this note has to correct it, not merely add to it —
            // hence the opening clause.
            notes.push('I did not mark anything yet — "' + mpPerk + '" matches ' + mpPick.length +
                       ' perks: ' + mpPick.map(mpLabel).join(' · ') + '. Which one?');
          } else if (mpAuto.length > 0) {
            notes.push('"' + mpPerk + '" matches ' + mpAuto.map(function(pk) {
              return pk.perk + ' on ' + pk.cardName;
            }).join(', ') + ', which is on autopay — it is not tracked, so there is nothing to mark.');
          } else {
            errors.push('mark_perk_used: no perk found matching "' + mpPerk + '"' +
                        (mpCard ? ' on a card matching "' + mpCard + '"' : ''));
          }
        }
      }

      else if (type === 'gift_bought') {
        try { executed.push(tgChatBought_(args[0], args[1], args[2])); }
        catch (gbErr) { errors.push(gbErr.message); }
      }

      else if (type === 'update_loyalty_points') {
        var ulProg  = (args[0] || '').trim();
        var ulPts   = (args[1] || '').trim();
        if (ulProg && ulPts) {
          var ulAll   = webGetCards_();
          var ulMatch = (ulAll.programs || []).filter(function(p) {
            return p.program.toLowerCase().indexOf(ulProg.toLowerCase()) >= 0;
          });
          if (ulMatch.length > 0) {
            webUpdateLoyaltyProgram_({ parameter: { id: ulMatch[0].id, totalPoints: ulPts, source: 'chat' } });
            executed.push('update_loyalty_points (' + ulMatch[0].program + ' \u2192 ' + ulPts + ')');
          } else {
            errors.push('update_loyalty_points: no program found matching "' + ulProg + '"');
          }
        }
      }

      // ---- Trip lesson -----------------------------------------------------
      // The half of the debrief that was missing: question 3 has always asked what
      // he'd do differently, and the answer went into the Shared Interests ledger,
      // which nothing that plans a trip ever reads. This writes a scoped rule that
      // the packing and recommendation prompts look up by trip.
      else if (type === 'log_trip_lesson') {
        var ltCategory = (args[0] || '').trim();
        var ltScope    = (args[1] || '').trim();
        var ltTrip     = (args[2] || '').trim();
        // Free text comes last and keeps any pipes it contains. The three fixed
        // fields lead for exactly that reason — a lesson is a sentence someone
        // wrote, and a trailing optional field after it could not be told apart
        // from the sentence continuing.
        var ltLesson   = (args.slice(3).join('|') || '').trim();
        if (!ltLesson) throw new Error('Lesson text required for log_trip_lesson');

        var ltRes = logTripLesson_(ltLesson, ltScope, ltCategory, ltTrip, '');
        if (ltRes.ok) {
          executed.push('log_trip_lesson (' + ltRes.category + ' · ' + ltRes.scope + ': ' + ltLesson + ')');
        } else {
          // Surfaced rather than swallowed: a rejected scope means the lesson was
          // NOT saved, and silently dropping it is how he'd find out months later
          // that the next packing list still forgot the hat.
          errors.push('log_trip_lesson: ' + ltRes.reason);
        }
      }

      // ---- Post-trip debrief completion marker ----------------------------
      else if (type === 'complete_debrief') {
        var cdTripKey = (args[0] || '').trim();
        if (!cdTripKey) throw new Error('TripKey required for complete_debrief');
        // This key came out of a chat transcript and may be one the trip has
        // since stopped using, so it is resolved rather than trusted — that is
        // what the registry's aliases exist for. tripLatchMark_ writes against
        // the Trip ID where one resolves.
        var cdCanonical = canonicalTripKey_(cdTripKey);
        tripLatchMark_('POSTTRIP_DEBRIEF_', cdTripKey,
          JSON.stringify({ completed: new Date().toISOString(), tripKey: cdCanonical }));
        // Send the recap now — checkPostTripCapture_'s nightly pass only
        // catches trips 2-4 days post-end, so a debrief done outside that
        // window would otherwise never get a recap. sendPostTripRecapEmail_
        // dedups via its own Script Property, so this is safe even if the
        // nightly pass also lands within the window for this trip.
        try {
          var cdTrip = getTripBoundsByKey_(cdTripKey);
          if (cdTrip) {
            sendPostTripRecapEmail_(cdTrip);
          } else {
            Logger.log('complete_debrief: no itinerary rows found for tripKey ' + cdTripKey);
            sendSlackLog_('🔴 complete_debrief: could not find itinerary rows for "' + cdTripKey + '" — recap email not sent. Check the Itinerary tab for a Trip Key mismatch.');
          }
        } catch (cdErr) {
          Logger.log('complete_debrief: recap email error for ' + cdTripKey + ' — ' + cdErr.message);
          sendSlackLog_('🔴 complete_debrief: recap email failed for "' + cdTripKey + '" — ' + cdErr.message);
        }
        executed.push('complete_debrief (' + cdTripKey + ')');
      }

      // Day Sequencing (Issue #187)
      else if (type === 'apply_day_plan') {
        var dpTz    = Session.getScriptTimeZone();
        var dpToday = Utilities.formatDate(new Date(), dpTz, 'yyyy-MM-dd');
        var dpJson  = veraNoteGet_('day_plan_' + dpToday);
        if (!dpJson) throw new Error('No day plan found for today — was the morning nudge sent today?');
        var dpPlan   = JSON.parse(dpJson);
        var dpCal    = veraSharedCal_();   // Joint Chaos; throws (and Chat says so) when it's missing
        var dpBlocks = [];
        (dpPlan.sequence || []).forEach(function(item) {
          if (!item.suggestedTime) return;
          var note = (item.note || '').toLowerCase();
          if (note.indexOf('keep') === 0) return;
          var tm = (item.suggestedTime || '').match(/(\d+):(\d+)\s*(AM|PM)/i);
          if (!tm) return;
          var h = parseInt(tm[1], 10);
          var m = parseInt(tm[2], 10);
          if (tm[3].toUpperCase() === 'PM' && h !== 12) h += 12;
          if (tm[3].toUpperCase() === 'AM' && h === 12) h = 0;
          var startDT = new Date(dpToday + 'T00:00:00');
          startDT.setHours(h, m, 0, 0);
          var endDT = new Date(startDT.getTime() + 60 * 60 * 1000);
          veraCreateEvent_('chat', { title: '📌 ' + (item.title || 'Block'), start: startDT, end: endDT, description: 'From today’s day plan.', cal: dpCal });
          dpBlocks.push((item.title || 'Block') + ' @ ' + item.suggestedTime);
        });
        var dpMsg = dpBlocks.length === 0
          ? 'apply_day_plan (no time shifts needed — all events already optimally sequenced)'
          : 'apply_day_plan (' + dpBlocks.length + ' blocks added to ' + dpCal.getName() + ': ' + dpBlocks.join(', ') + ')';
        executed.push(dpMsg);
      }

    } catch (e) {
      Logger.log('Action error [' + type + ']: ' + e.message);
      errors.push(type + ': ' + e.message);
    }
  });

  return { executed: executed, errors: errors, notes: notes };
}

function stripActions_(text) {
  return text.replace(/^ACTION:\w+\|[^\n]*/gm, '').replace(/\n{3,}/g, '\n\n').trim();
}

// ============================================================
// MAIN ENTRY POINT
// ============================================================

/**
 * Process a single user message (and optional image) and return VERA's reply.
 * Loads history, calls Claude, executes any actions, saves history.
 *
 * @param {string}      userMessage   - The user's text (may be empty when image is provided)
 * @param {string}      sessionId     - 'dashboard' or Telegram chatId
 * @param {string|null} imageBase64   - Optional base64-encoded image data
 * @param {string|null} imageMimeType - MIME type of image (e.g. 'image/jpeg', 'image/png')
 * @returns {{ ok: boolean, reply: string }}
 */
/**
 * May this chat write the owner's private Notes (#283)? Not from the lite dashboard's session, and
 * not when the request was signed in as someone other than the owner. Slack and triggers have no
 * signed-in person (_veraWho_ unset) and are the owner's own.
 */
function chatNoteAllowed_(sessionId) {
  if (sessionId === 'victoria_dashboard') return false;
  var who = typeof _veraWho_ !== 'undefined' ? _veraWho_ : null;
  return !(who && !who.owner);
}

function processChat_(userMessage, sessionId, imageBase64, imageMimeType) {
  sessionId = sessionId || 'dashboard';

  // Guard: allow image-only messages, but reject empty/whitespace-only text with no image.
  var trimmedMsg = (userMessage || '').trim();
  if (!trimmedMsg && !imageBase64) {
    return { ok: true, reply: 'What can I help you with?' };
  }

  // ---- Capacity mode override detection (Issue #8) -------------------------
  // Detect natural-language phrases and write override to Script Properties.
  // Only fires for Ahmed's own session (not victoria_dashboard).
  if (sessionId !== 'victoria_dashboard') {
    var msgLower = trimmedMsg.toLowerCase();
    var capOverride = null;
    if (/\b(busy|heavy|hectic|packed|crazy)\s*(day|morning|afternoon)?\b/.test(msgLower) ||
        /\b(i('m| am) having a (busy|heavy|hectic))\b/.test(msgLower)) {
      capOverride = 'busy';
    } else if (/\b(light|easy|quiet|slow|chill|relaxed)\s*(day|morning|afternoon)?\b/.test(msgLower) ||
               /\b(i('m| am) having a (light|easy|quiet|slow))\b/.test(msgLower)) {
      capOverride = 'light';
    } else if (/\b(normal|regular|standard)\s*day\b/.test(msgLower)) {
      capOverride = 'normal';
    }
    if (capOverride) {
      try {
        var tz = Session.getScriptTimeZone();
        veraStateProps_('CAPACITY_OVERRIDE').setProperties({
          capacity_override_mode: capOverride,
          capacity_override_date: Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd')
        });
        Logger.log('processChat_: capacity override set to ' + capOverride);
      } catch (capErr) { /* non-fatal */ }
    }
  }

  // ── Note capture shortcut (Issue #167) ───────────────────────────────────
  var noteMatch = trimmedMsg.match(/^(?:note(?:\s*:|:)|save\s+a\s+note[:\s]|remember\s+this[:\s]|log\s+this[:\s])\s*(.+)/i);
  if (noteMatch) {
    // A private note (#252): straight into the Notes Doc, never Memory, never read by the AI.
    // Notes are the owner's (#283): the lite dashboard's Chat, or anyone else signed in, can't write them.
    if (!chatNoteAllowed_(sessionId)) return { ok: true, reply: 'Notes are Ahmed’s private notes, so I didn’t save that.' };
    var noteParts = ntSplit_(noteMatch[1].trim());
    try {
      ntAdd_({ title: noteParts.title, content: noteParts.content });
    } catch (noteErr) {
      Logger.log('Note capture error: ' + noteErr.message);
      return { ok: true, reply: 'I couldn’t save that note: ' + noteErr.message };
    }
    return { ok: true, reply: 'Saved to your Notes, private: *' + noteParts.title + '*. Mark it ✨ in Notes if you want me to use it.' };
  }

  // ── Trip list (TripList.js): "add chocolate shop to the Lisbon trip list" — no AI needed ──
  try {
    var tlReply = typeof tlChatAdd_ === 'function' ? tlChatAdd_(trimmedMsg) : '';
    if (tlReply) { saveChatHistory_(sessionId, trimmedMsg, tlReply); return { ok: true, reply: tlReply }; }
  } catch (tlErr) { Logger.log('trip list chat (non-fatal, goes to chat): ' + tlErr.message); }

  // ── A typed answer to tonight's evening check-in ("Gym, 45 min legs"): logged, no AI ──
  try {
    var moveAnswer = typeof eveningTypedAnswer_ === 'function' ? eveningTypedAnswer_(trimmedMsg, new Date()) : null;
    if (moveAnswer) return { ok: true, reply: moveAnswer };
  } catch (moveErr) { Logger.log('evening typed answer (non-fatal, goes to chat): ' + moveErr.message); }

  var history   = loadChatHistory_(sessionId);
  var context   = buildChatContext_();
  var historyText = trimmedMsg;
  if (imageBase64) historyText = (historyText ? historyText + ' ' : '') + '[Image attached]';
  // #260 phase 3 (ChatNoAi.js): a "yes" or a pick answering a question Chat asked without AI goes
  // back to that reader, even if AI has come back on since.
  if (typeof cnaPendGet_ === 'function' && cnaPendGet_(sessionId)) {
    var pendOut = cnaRoute_(trimmedMsg, sessionId, context);
    saveChatHistory_(sessionId, historyText, pendOut.reply);
    return pendOut;
  }
  var sysPrompt = buildChatSystemPrompt_(context);
  var callResult;
  try {
    callResult = callClaudeChat_(
      trimmedMsg, history, sysPrompt,
      imageBase64   || null,
      imageMimeType || null
    );
  } catch (aiErr) {
    // AI is off, failing, over the cap, or Never AI is set for Chat: answer without AI.
    if (typeof cnaIsAiDown_ !== 'function' || !cnaIsAiDown_(aiErr)) throw aiErr;
    Logger.log('processChat_: no AI (' + String(aiErr.message).slice(0, 120) + '), answering with ChatNoAi');
    var noAi = imageBase64 && !trimmedMsg ? { ok: true, noAi: true, source: 'rules', suggestions: CNA_SUGGEST_.slice(), actions: [],
      reply: 'AI is off, so I can’t read pictures in Chat. Use the photo buttons (receipts, gift cards, coupons…), they work without AI.' } : cnaRoute_(trimmedMsg, sessionId, context);
    saveChatHistory_(sessionId, historyText, noAi.reply);
    return noAi;
  }
  var rawReply = callResult.text;
  var sources  = callResult.sources || [];
  Logger.log('VERA raw reply:\n' + rawReply); // visible in Apps Script Execution Log

  // Execute any actions Claude embedded
  var actionResult = executeActions_(rawReply);
  // Learn the phrasing for Chat without AI when it can be reused (ChatNoAi.js). Never throws.
  if (!imageBase64 && actionResult.executed.length && !actionResult.errors.length && typeof cnaNoteAiTurn_ === 'function') cnaNoteAiTurn_(trimmedMsg, rawReply);

  // Strip ACTION lines before returning to user
  var cleanReply = stripActions_(rawReply);

  // Second pass — if read_resource was executed, feed the content back to Claude
  var resourceContents = actionResult.executed.filter(function(x) {
    return x.indexOf('READ_RESOURCE_CONTENT:') === 0 || x.indexOf('READ_RESOURCE_ERROR:') === 0 || x.indexOf('FSA_CHECK') === 0 || x.indexOf('EYE_RX:') === 0 || x.indexOf('SUBS:') === 0 || x.indexOf('GIFTCARDS:') === 0;
  });
  if (resourceContents.length > 0) {
    var resourceMsg = 'The following document content was retrieved:\n\n' + resourceContents.join('\n\n') +
                      '\n\nPlease now answer the user\'s question using this content. Be specific and cite relevant sections.';
    var secondResult = null;
    try {
      secondResult = callClaudeChat_(
        resourceMsg,
        history.concat([
          { role: 'user',      content: trimmedMsg },
          { role: 'assistant', content: rawReply   }
        ]),
        sysPrompt, null, null
      );
    } catch (secondErr) {
      // AI went down between the two passes: show what was looked up, as is (ChatNoAi.js).
      if (typeof cnaIsAiDown_ !== 'function' || !cnaIsAiDown_(secondErr)) throw secondErr;
    }
    if (secondResult) {
      cleanReply = stripActions_(secondResult.text);
      sources = (secondResult.sources || []).concat(sources);
    } else {
      cleanReply = (cleanReply ? cleanReply + '\n\n' : '') + cnaExecutedText_(resourceContents);
    }
  }

  // Surface any action failures so the user knows something went wrong
  if (actionResult.notes && actionResult.notes.length > 0) {
    cleanReply += '\n\n' + actionResult.notes.join('\n');
  }
  if (actionResult.errors.length > 0) {
    cleanReply += '\n\n⚠️ Note: some actions could not be completed — ' + actionResult.errors.join('; ') + '.';
  }

  // Persist this exchange — store [Image attached] placeholder, NEVER raw base64
  // (Script Properties have a 9 KB-per-property limit; base64 images are 100 KB+)
  saveChatHistory_(sessionId, historyText, cleanReply);

  return { ok: true, reply: cleanReply, sources: sources };
}

// ============================================================
// DEBUG HELPERS  (run from Apps Script editor)
// ============================================================

function clearChatHistory(sessionId) {
  sessionId = sessionId || 'dashboard';
  veraNoteDel_(CHAT_HISTORY_PREFIX + sessionId);
  Logger.log('Chat history cleared for: ' + sessionId);
}

function testChat() {
  var result = processChat_('What are my active flags right now?', 'test');
  Logger.log('VERA reply:\n' + result.reply);
}
