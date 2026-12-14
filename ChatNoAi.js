// ============================================================
// VERA — ChatNoAi.js  (issue #260, phase 3: Chat without AI)
// ============================================================
//
// When AI is off, failing, over the cap, or "Never AI" is set for Chat, processChat_ (Chat.js)
// answers through cnaRoute_ instead of raising an error. The reader turns a plain message into the
// same ACTION:type|args lines Claude writes, so every write goes through executeActions_ exactly as
// before: nothing about what an action does is duplicated here.
//
//   1. a pending question     "yes" to a confirmation, or "2" to "which one?" (10 minutes, per session)
//   2. learned phrasings      patterns learned from AI chats (VERA Rules, kind 'phrase')
//   3. built-in phrasings     shopping, tasks, flags, events, bills, ideas, dates, packing, gift cards
//   4. read answers           today, tasks, flags, a store's list, bills, next trip, gift cards,
//                             subscriptions, prescription, FSA, health due, help
//
// Names are matched to real things (tasks, flags, stores, bills, packing items). One clear match acts;
// several ask "which one?"; none says so. A name is never guessed. Deletes and other risky actions
// always ask "Reply yes to confirm" first.
//
// Learning (while AI is on): when an AI reply ran exactly one action and every one of its values is
// written in the message, the message becomes a pattern with those values blanked
// ("put {1} on the {2} list" → add_shopping_item|{2}|{1}). It is kept only if matching it against the
// same message gives the identical action back. Only the pattern is stored, never the message.

var CNA_PEND_PREFIX_ = 'CNA_PEND_';
var CNA_PEND_SECS_ = 600;
var CNA_RISKY_ = /^(delete_\w+|resolve_flag|sub_cancel|archive_idea|complete_debrief)$/;
var CNA_MAX_PATTERN_ = 120;
var CNA_SUGGEST_ = ['Today', 'Tasks', 'Flags', 'Add milk to Costco', 'Remind me to call the dentist tomorrow', 'Help'];
var CNA_WEEKDAYS_ = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

// ---- small pure helpers -------------------------------------------------------------------

function cnaStr_(v, max) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max || 300); }
/** Pure: the message as matched: one line, single spaces, no trailing punctuation. */
function cnaClean_(msg) { return cnaStr_(msg, 500).replace(/[.!?]+$/, '').trim(); }
function cnaWords_(s) { return String(s || '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(function(w) { return w && ['the', 'a', 'an', 'my', 'to', 'of', 'for', 'on', 'at', 'from'].indexOf(w) === -1; }); }
function cnaPad_(n) { return (n < 10 ? '0' : '') + n; }
function cnaYmd_(d) { return d.getUTCFullYear() + '-' + cnaPad_(d.getUTCMonth() + 1) + '-' + cnaPad_(d.getUTCDate()); }
function cnaAddDays_(ymd, n) { var d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return cnaYmd_(d); }

/**
 * Pure: a date said in words → { ymd, rest } (rest = the text without the date words), or null.
 * today / tonight / tomorrow / in N days / (next) friday / 12/5 / Dec 5 (via prDates_ when loaded).
 */
function cnaDate_(text, today) {
  var t = ' ' + String(text || '') + ' ', m, ymd = '', hit = '';
  if ((m = t.match(/\s(today|tonight)\s/i))) { ymd = today; hit = m[0]; }
  else if ((m = t.match(/\s(tomorrow|tmrw|tmr)\s/i))) { ymd = cnaAddDays_(today, 1); hit = m[0]; }
  else if ((m = t.match(/\sin\s+(\d{1,3})\s+(day|days|week|weeks)\s/i))) { ymd = cnaAddDays_(today, Number(m[1]) * (/week/i.test(m[2]) ? 7 : 1)); hit = m[0]; }
  else if ((m = t.match(/\s(?:on\s+|by\s+)?(next\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)\s/i))) {
    var want = CNA_WEEKDAYS_.filter(function(d) { return d.indexOf(m[2].toLowerCase().slice(0, 3)) === 0; })[0];
    var now = new Date(today + 'T12:00:00Z').getUTCDay(), diff = (CNA_WEEKDAYS_.indexOf(want) - now + 7) % 7 || 7;   // the coming one, never today
    ymd = cnaAddDays_(today, diff); hit = m[0];
  } else if (typeof prDates_ === 'function') {
    var ds = prDates_(text, today, false);
    if (ds.length) {
      ymd = ds[0].ymd;
      if (ymd < today && !/20\d\d/.test(String(text).slice(ds[0].at, ds[0].at + 20))) ymd = String(Number(ymd.slice(0, 4)) + 1) + ymd.slice(4);
      var tail = String(text).slice(ds[0].at).match(/^\S+(\s+\d{1,2}(st|nd|rd|th)?)?(,?\s+20\d\d)?/);
      hit = ' ' + (tail ? tail[0] : '') + ' ';
    }
  }
  if (!ymd) return null;
  var rest = (' ' + String(text || '') + ' ').replace(hit, ' ').replace(/\s(on|by|due)\s*$/i, ' ').replace(/\s+/g, ' ').trim();
  return { ymd: ymd, rest: rest };
}

/** Pure: "at 3pm" / "at 15:30" → { hhmm, rest } or null. */
function cnaTime_(text) {
  var m = String(text || '').match(/\s(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b|\sat\s+(\d{1,2}):(\d{2})\b/i);
  if (!m) return null;
  var h, mm;
  if (m[4]) { h = Number(m[4]); mm = m[5]; } else { h = Number(m[1]) % 12 + (/pm/i.test(m[3]) ? 12 : 0); mm = m[2] || '00'; }
  if (h > 23 || Number(mm) > 59) return null;
  return { hhmm: cnaPad_(h) + ':' + mm, rest: String(text).replace(m[0], ' ').replace(/\s+/g, ' ').trim() };
}

/**
 * Pure: the items a name could mean. items: [{label, ...}]. A label that contains every word of the
 * query (or is the query) scores highest; ties are all returned. → [] | [one] | [several].
 */
function cnaFind_(query, items) {
  var q = cnaWords_(query); if (!q.length) return [];
  var ql = q.join(' '), scored = [];
  (items || []).forEach(function(it) {
    var w = cnaWords_(it.label), wl = w.join(' ');
    if (!w.length) return;
    var hits = q.filter(function(x) { return w.indexOf(x) !== -1 || w.some(function(y) { return y.length > 3 && x.length > 3 && (y.indexOf(x) === 0 || x.indexOf(y) === 0); }); }).length;
    var score = wl === ql ? 3 : (' ' + wl + ' ').indexOf(' ' + ql + ' ') !== -1 ? 2 : hits === q.length ? 1.5 : hits / q.length;
    if (score >= 0.75) scored.push({ it: it, score: score });
  });
  if (!scored.length) return [];
  var best = Math.max.apply(null, scored.map(function(s) { return s.score; }));
  return scored.filter(function(s) { return s.score === best; }).map(function(s) { return s.it; });
}

/** Pure: one action line. Pipes inside values are turned into slashes so they can't split the line. */
function cnaAction_(type, args) { return 'ACTION:' + type + '|' + ((args || []).map(function(a) { return cnaStr_(a, 300).replace(/\|/g, '/'); }).join('|') || ' '); }

// ---- the plan for one message (pure: no sheet, no cache) -----------------------------------

/**
 * Pure: what a message means. data: { today, tasks, flags, stores:[name], lists:[{storeName, items:[{text, done}]}],
 * bills, events, trips, packing:{tripKey:[{id,item,checked}]}, giftCards:[store] }.
 * → { kind:'act', action, label, say } | { kind:'pick', options:[{action,label,say}], noun } | { kind:'read', read, arg }
 *   | { kind:'say', say } | null (didn't catch it)
 */
function cnaIntent_(message, data) {
  var msg = cnaClean_(message), low = msg.toLowerCase(), m, today = data.today;
  var one = function(type, args, say, label) { return { kind: 'act', action: cnaAction_(type, args), say: say, label: label || '' }; };
  var pickOr = function(found, noun, query, make) {
    if (!found.length) return { kind: 'say', say: 'I couldn’t find ' + noun + ' matching “' + query + '”.' };
    if (found.length === 1) return make(found[0]);
    return { kind: 'pick', noun: noun, options: found.slice(0, 6).map(make) };
  };
  var taskItems = (data.tasks || []).map(function(t) { return { label: t.task, id: t.id, due: t.dueDate }; });
  var flagItems = (data.flags || []).map(function(f) { return { label: f.flag, id: f.id }; });
  var storeItems = (data.stores || []).map(function(s) { return { label: s, name: s }; });

  // ---- reads ----
  if (/^(help|\?|what can you do|commands)$/.test(low)) return { kind: 'read', read: 'help' };
  if (/^(today|what'?s (on )?(for )?today|my day|agenda|what'?s up today|today'?s (plan|schedule))$/.test(low)) return { kind: 'read', read: 'today' };
  if (/^(tasks|my tasks|to ?dos?|what'?s (on )?my (to ?do|task) list|open tasks)$/.test(low)) return { kind: 'read', read: 'tasks' };
  if (/^(flags|my flags|what needs (me|attention|my attention)|needs you|alerts)$/.test(low)) return { kind: 'read', read: 'flags' };
  if (/^(bills|what bills are due|bills due|upcoming bills)$/.test(low)) return { kind: 'read', read: 'bills' };
  if (/^(next trip|my next trip|when is my next trip|trips?)$/.test(low)) return { kind: 'read', read: 'trip' };
  if (/^(gift ?cards?|my gift ?cards?|store credit)( at (.+))?$/.test(low)) return { kind: 'read', read: 'action', action: cnaAction_('gc_list', [(low.match(/ at (.+)$/) || [])[1] || '']) };
  if (/^(subscriptions?|subs|my subscriptions)$/.test(low)) return { kind: 'read', read: 'action', action: cnaAction_('sub_list', ['']) };
  if ((m = low.match(/^(?:my |show (?:me )?(?:my )?)?(?:eye |glasses |contacts? )?(?:prescription|rx)(?: for (\w+))?$/))) return { kind: 'read', read: 'action', action: cnaAction_('eye_rx', [m[1] || '']) };
  if ((m = msg.match(/^(?:is\s+)?(.+?)\s+(?:fsa|hsa|hcsa)(?:\s+eligible)?\??$/i)) || (m = msg.match(/^fsa(?: check)?:?\s+(.+)$/i))) return { kind: 'read', read: 'action', action: cnaAction_('fsa_check', [m[1]]) };
  if ((m = low.match(/^(?:when is my next |am i due for (?:a |an |my )?|when'?s my next )(.+?)( appointment| visit)?$/))) return { kind: 'read', read: 'action', action: cnaAction_('query_health_due', [m[1]]) };
  if ((m = msg.match(/^(?:shopping|list|shopping list|what'?s on (?:the|my) )\s*(?:for |at )?(.*?)(?: list)?$/i)) && /^(shopping|list|what)/i.test(low)) {
    var sq = cnaStr_(m[1]);
    if (!sq) return { kind: 'read', read: 'lists' };
    return pickOr(cnaFind_(sq, storeItems), 'a store', sq, function(s) { return { kind: 'read', read: 'list', arg: s.name, label: s.name }; });
  }

  // ---- shopping ----
  if ((m = msg.match(/^(?:add|put|get|buy|need)\s+(.+?)\s+(?:to|on|at|from|for)\s+(?:the\s+)?(.+?)(?:\s+list)?$/i))) {
    var item = m[1], store = m[2], stores = cnaFind_(store, storeItems);
    if (stores.length) return pickOr(stores, 'a store', store, function(s) { return one('add_shopping_item', [s.name, item], 'Added ' + item + ' to ' + s.name + '.', s.name); });
  }
  if ((m = msg.match(/^(?:got|bought|picked up|grabbed)\s+(?:the\s+)?(.+?)(?:\s+(?:at|from)\s+(.+))?$/i))) {
    var gq = m[1], gs = m[2] || '', found = [];
    (data.lists || []).forEach(function(s) {
      if (gs && !cnaFind_(gs, [{ label: s.storeName }]).length) return;
      (s.items || []).filter(function(i) { return !i.done; }).forEach(function(i) { found.push({ label: String(i.text).replace(/^🤖\s*/, ''), store: s.storeName }); });
    });
    var hits = cnaFind_(gq, found);
    if (hits.length) return pickOr(hits, 'a list item', gq, function(h) { return one('toggle_shopping_item', [h.store, h.label], 'Checked off ' + h.label + ' (' + h.store + ').', h.label + ' · ' + h.store); });
  }

  // ---- promises (#269): "remind me I promised Sam the photos by Friday" → a 🤝 Task, nudged the evening before ----
  if ((m = msg.match(/^(?:remind me (?:that )?i promised|i promised|promise:?)\s+(.+)$/i))) {
    var px = m[1], pd = cnaDate_(px, today), ptext = typeof ahPromiseText_ === 'function' ? ahPromiseText_(pd ? pd.rest : px) : '🤝 ' + (pd ? pd.rest : px);
    if (!cnaStr_(ptext.replace(/^🤝\s*/, ''))) return null;
    return one('create_task', [ptext, pd ? pd.ymd : '', ''], 'Added the promise “' + ptext + '”' + (pd ? ', due ' + pd.ymd + '. I’ll nudge you the evening before' : '') + '.');
  }

  // ---- tasks ----
  if ((m = msg.match(/^(?:remind me to|task:?|todo:?|to do:?|add (?:a )?task:?)\s+(.+)$/i))) {
    var tx = m[1], d = cnaDate_(tx, today), text = d ? d.rest : tx;
    if (!cnaStr_(text)) return null;
    return one('create_task', [text, d ? d.ymd : '', ''], 'Added the task “' + text + '”' + (d ? ', due ' + d.ymd : '') + '.');
  }
  if ((m = msg.match(/^(?:done|did|finished|completed|complete|mark done|check off)[:\s]+(?:the\s+)?(?:task\s+)?(.+)$/i)) && !/^(shopping|list)/i.test(m[1])) {
    return pickOr(cnaFind_(m[1], taskItems), 'a task', m[1], function(t) { return one('complete_task', [t.id], 'Done: “' + t.label + '”.', t.label); });
  }
  if ((m = msg.match(/^(?:move|push|reschedule|change)\s+(?:the\s+)?(?:task\s+)?(.+?)\s+(?:to|until)\s+(.+)$/i))) {
    var dd = cnaDate_(m[2], today);
    if (dd) return pickOr(cnaFind_(m[1], taskItems), 'a task', m[1], function(t) { return one('update_task', [t.id, 'dueDate', dd.ymd], 'Moved “' + t.label + '” to ' + dd.ymd + '.', t.label); });
  }
  if ((m = msg.match(/^(?:delete|remove|drop|cancel)\s+(?:the\s+)?task\s+(.+)$/i))) {
    return pickOr(cnaFind_(m[1], taskItems), 'a task', m[1], function(t) { return one('delete_task', [t.id], 'Deleted the task “' + t.label + '”.', t.label); });
  }

  // ---- flags ----
  if ((m = msg.match(/^(?:ack|acknowledge|seen|got it)[:\s]+(?:the\s+)?(?:flag\s+)?(.+)$/i))) {
    return pickOr(cnaFind_(m[1], flagItems), 'a flag', m[1], function(f) { return one('acknowledge_flag', [f.id], 'Acknowledged “' + f.label + '”.', f.label); });
  }
  if ((m = msg.match(/^snooze\s+(?:the\s+)?(?:flag\s+)?(.+?)(?:\s+(?:for\s+)?(\d{1,2})\s+days?|\s+(?:for\s+)?(a|one)\s+week)?$/i))) {
    var days = m[2] ? Number(m[2]) : m[3] ? 7 : 1;
    return pickOr(cnaFind_(m[1], flagItems), 'a flag', m[1], function(f) { return one('snooze_flag', [f.id, String(days)], 'Snoozed “' + f.label + '” for ' + days + ' day' + (days === 1 ? '' : 's') + '.', f.label); });
  }
  if ((m = msg.match(/^(?:resolve|close)\s+(?:the\s+)?(?:flag\s+)?(.+)$/i))) {
    return pickOr(cnaFind_(m[1], flagItems), 'a flag', m[1], function(f) { return one('resolve_flag', [f.id], 'Resolved “' + f.label + '”.', f.label); });
  }

  // ---- calendar ----
  if ((m = msg.match(/^(?:add (?:an )?event|event|schedule|add to (?:my )?calendar)[:\s]+(.+)$/i))) {
    var et = m[1], ed = cnaDate_(et, today);
    if (!ed) return { kind: 'say', say: 'Which day? For example: “event dentist friday at 3pm”.' };
    var tm = cnaTime_(' ' + ed.rest), title = cnaStr_((tm ? tm.rest : ed.rest).replace(/\s(on|at)$/i, ''));
    if (!title) return null;
    return one('create_calendar_event', [title, ed.ymd, tm ? tm.hhmm : 'all-day', tm ? '60' : ''], 'Added “' + title + '” on ' + ed.ymd + (tm ? ' at ' + tm.hhmm : '') + '.');
  }

  // ---- bills, ideas, dates, gift cards ----
  if ((m = msg.match(/^(?:paid|i paid|mark(?: the)?)\s+(?:the\s+)?(.+?)(?:\s+bill)?(?:\s+(?:as\s+)?paid)?$/i)) && (data.bills || []).length) {
    var billItems = (data.bills || []).filter(function(b) { return !b.isIncome; }).map(function(b) { return { label: b.bill, ref: b.row ? String(b.row) : b.bill }; });
    var bh = cnaFind_(m[1], billItems);
    if (bh.length) return pickOr(bh, 'a bill', m[1], function(b) { return one('mark_bill_paid', [b.ref], 'Marked ' + b.label + ' paid.', b.label); });
  }
  if ((m = msg.match(/^idea[:\s]+(.+)$/i))) return one('add_idea', [m[1], 'General', ''], 'Saved the idea.');
  if ((m = msg.match(/^(?:add (?:a |an )?(?:important )?date|date)[:\s]+(.+?)\s+(?:on\s+)?(\d{1,2})[\/\-](\d{1,2})$/i))) {
    return one('add_important_date', [m[1], cnaPad_(Number(m[2])) + '-' + cnaPad_(Number(m[3])), '', '', ''], 'Added ' + m[1] + ' (' + cnaPad_(Number(m[2])) + '-' + cnaPad_(Number(m[3])) + ', every year).');
  }
  if ((m = msg.match(/^(?:i\s+)?(?:used|spent)\s+\$?(\d+(?:\.\d{1,2})?)\s+(?:on|of|from)\s+(?:the\s+|my\s+)?(.+?)(?:\s+(?:gift\s*)?card)?$/i))) {
    var gcs = (data.giftCards || []).map(function(s) { return { label: s }; }), gh = cnaFind_(m[2], gcs);
    return pickOr(gh, 'a gift card', m[2], function(g) { return one('gc_used', [g.label, m[1], ''], 'Took $' + m[1] + ' off the ' + g.label + ' card.', g.label); });
  }

  // ---- packing (the next trip) ----
  if ((m = msg.match(/^(?:packed|pack(?:ed)? the)\s+(.+)$/i))) {
    var pk = [];
    Object.keys(data.packing || {}).forEach(function(k) { (data.packing[k] || []).forEach(function(p) { if (!p.checked) pk.push({ label: p.item, id: p.id }); }); });
    return pickOr(cnaFind_(m[1], pk), 'a packing item', m[1], function(p) { return one('check_packing_item', [p.id, 'true'], 'Packed: ' + p.label + '.', p.label); });
  }
  if ((m = msg.match(/^(?:pack|add to (?:the )?packing(?: list)?)[:\s]+(.+)$/i))) {
    var key = data.nextTripKey;
    if (!key) return { kind: 'say', say: 'There’s no upcoming trip to pack for. Add it on Travel first.' };
    // The trip key itself holds a pipe ("2027-01-10|Cancun"); executeActions_ joins it back (tripKeyArgs_).
    return { kind: 'act', action: 'ACTION:add_packing_item|' + key + '|' + cnaAction_('x', ['shared', 'Other', m[1]]).slice(9), say: 'Added ' + m[1] + ' to the packing list.', label: '' };
  }
  return null;
}

/** Pure: the "help" text: everything that works without AI. */
function cnaHelpText_() {
  return 'AI is off, so I understand these:\n' +
    '• Today · Tasks · Flags · Bills · Next trip · Shopping Costco\n' +
    '• Add milk to Costco · Got milk\n' +
    '• Remind me to call the dentist friday · Done call the dentist · Move dentist to monday · Delete task dentist\n' +
    '• Ack <flag> · Snooze <flag> 3 days · Resolve <flag>\n' +
    '• Event dinner with Sam friday at 7pm\n' +
    '• Paid electric · Idea: … · Date: Mom birthday 5/12 · Used $20 on Target\n' +
    '• Pack sunscreen · Packed charger\n' +
    '• Gift cards · Subscriptions · My prescription · Is sunscreen FSA eligible · When is my next dentist\n' +
    '• note: … (saved to your Notes)';
}

/** Pure: a read answer from the data. */
function cnaReadText_(read, arg, data) {
  var today = data.today, lines = [];
  if (read === 'help') return cnaHelpText_();
  if (read === 'today') {
    var ev = (data.events || []).filter(function(e) { return e.daysUntil === 0; });
    var due = (data.tasks || []).filter(function(t) { return t.dueDate && t.dueDate <= today; });
    lines.push(ev.length ? 'Today: ' + ev.map(function(e) { return (e.isAllDay ? '' : String(e.start).slice(11, 16) + ' ') + e.title; }).join(' · ') : 'Nothing on the calendar today.');
    if (due.length) lines.push('Due: ' + due.slice(0, 8).map(function(t) { return t.task + (t.dueDate < today ? ' (overdue)' : ''); }).join(' · '));
    if ((data.flags || []).length) lines.push((data.flags.length) + ' open flag' + (data.flags.length === 1 ? '' : 's') + ': ' + data.flags.slice(0, 3).map(function(f) { return f.flag; }).join(' · '));
    return lines.join('\n');
  }
  if (read === 'tasks') {
    var ts = (data.tasks || []).slice().sort(function(a, b) { return String(a.dueDate || '9999') < String(b.dueDate || '9999') ? -1 : 1; });
    return ts.length ? 'Open tasks (' + ts.length + '):\n' + ts.slice(0, 15).map(function(t) { return '• ' + t.task + (t.dueDate ? ' — due ' + t.dueDate : ''); }).join('\n') : 'No open tasks.';
  }
  if (read === 'flags') {
    var fs = data.flags || [];
    return fs.length ? 'Open flags (' + fs.length + '):\n' + fs.slice(0, 10).map(function(f) { return '• ' + f.flag + (f.urgency ? ' (' + f.urgency + ')' : ''); }).join('\n') : 'No open flags.';
  }
  if (read === 'lists') {
    return (data.lists || []).map(function(s) { var n = (s.items || []).filter(function(i) { return !i.done; }).length; return '• ' + s.storeName + ': ' + n + ' item' + (n === 1 ? '' : 's'); }).join('\n') || 'No shopping lists.';
  }
  if (read === 'list') {
    var st = (data.lists || []).filter(function(s) { return s.storeName === arg; })[0], open = st ? (st.items || []).filter(function(i) { return !i.done; }) : [];
    return open.length ? arg + ' (' + open.length + '):\n' + open.map(function(i) { return '• ' + String(i.text).replace(/^🤖\s*/, ''); }).join('\n') : 'Nothing on the ' + arg + ' list.';
  }
  if (read === 'bills') {
    var day = Number(today.slice(8, 10)), soon = (data.bills || []).filter(function(b) { return !b.paid && !b.isIncome && b.dueDay; }).map(function(b) {
      var dd = b.dueDay >= day ? b.dueDay - day : b.dueDay + 30 - day; return { b: b, inDays: dd };
    }).filter(function(x) { return x.inDays <= 14; }).sort(function(a, b) { return a.inDays - b.inDays; });
    return soon.length ? 'Bills due in the next 2 weeks:\n' + soon.map(function(x) { return '• ' + x.b.bill + (x.b.amount != null ? ' $' + Number(x.b.amount).toFixed(2) : '') + (x.inDays === 0 ? ' — today' : ' — in ' + x.inDays + ' day' + (x.inDays === 1 ? '' : 's')); }).join('\n') : 'No unpaid bills due in the next 2 weeks.';
  }
  if (read === 'trip') {
    var t = (data.trips || [])[0];
    return t ? 'Next trip: ' + t.label + ', ' + t.startDate + (t.endDate && t.endDate !== t.startDate ? ' to ' + t.endDate : '') + (t.daysAway != null ? ' (in ' + t.daysAway + ' day' + (t.daysAway === 1 ? '' : 's') + ')' : '') + '.' : 'No upcoming trips.';
  }
  return '';
}

/** Pure: the text a read action left in executed[] ("SUBS:…", "GIFTCARDS:…", "query_health_due: …"). */
function cnaExecutedText_(executed) {
  return (executed || []).map(function(x) { return String(x).replace(/^(SUBS|GIFTCARDS|EYE_RX|FSA_CHECK|FSA_CHECK_ERROR|query_health_due):\s*/, ''); }).join('\n').trim();
}

// ---- learning phrasings from AI chats ------------------------------------------------------

/** Pure: a slotted pattern → a regex over the message (case-insensitive, whole message). */
function cnaPatternRe_(pattern) {
  var parts = String(pattern).split(/(\{\d+\})/);
  return new RegExp('^' + parts.map(function(p) { return /^\{\d+\}$/.test(p) ? '(.+?)' : p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('') + '$', 'i');
}

/** Pure: a learned pattern applied to a message → the action line, or ''. Slots are numbered as learned, not by position. */
function cnaApplyPattern_(pattern, template, message) {
  var mm = cnaClean_(message).match(cnaPatternRe_(pattern));
  if (!mm) return '';
  var order = (String(pattern).match(/\{\d+\}/g) || []).map(function(x) { return Number(x.slice(1, -1)); }), val = {};
  order.forEach(function(n, i) { val[n] = mm[i + 1]; });
  return String(template).replace(/\{(\d+)\}/g, function(x, n) { return cnaStr_(val[Number(n)] || '', 300).replace(/\|/g, '/'); });
}

/**
 * Pure: what to learn from one AI turn → [rule events] (0 or 1). Needs exactly one action, every
 * non-empty value written in the message, a pattern under 120 characters with at least one slot,
 * and the pattern must give the same action back.
 */
function cnaLearn_(message, actionLines) {
  var acts = (actionLines || []).map(function(l) { return String(l).replace(/^[\s`]+/, '').replace(/[`]+$/, '').trim(); }).filter(function(l) { return /^ACTION:\w+\|/.test(l); });
  if (acts.length !== 1) return [];
  var msg = cnaClean_(message); if (!msg || msg.length > 200) return [];
  var m = acts[0].match(/^ACTION:(\w+)\|(.*)$/), type = m[1], args = m[2].split('|');
  var pattern = msg.toLowerCase(), slots = 0, tpl = [];
  for (var i = 0; i < args.length; i++) {
    var a = cnaStr_(args[i]);
    if (!a) { tpl.push(''); continue; }
    var at = pattern.indexOf(a.toLowerCase());
    if (a.length < 2 || at === -1) return [];   // a value not written in the message (an ID, a worked-out date): not learnable
    var before = pattern.charAt(at - 1), after = pattern.charAt(at + a.length);
    if ((before && /[a-z0-9]/.test(before)) || (after && /[a-z0-9]/.test(after))) return [];   // part of a word
    slots++;
    pattern = pattern.slice(0, at) + '{' + slots + '}' + pattern.slice(at + a.length);
    tpl.push('{' + slots + '}');
  }
  if (!slots || pattern.length > CNA_MAX_PATTERN_ || /^\{\d+\}$/.test(pattern)) return [];
  var template = 'ACTION:' + type + '|' + tpl.join('|');
  if (cnaApplyPattern_(pattern, template, msg) !== 'ACTION:' + type + '|' + args.map(function(a) { return cnaStr_(a); }).join('|')) return [];
  return [{ kind: 'phrase', key: pattern, rule: { action: template }, ev: 'learn' }];
}

/** Pure: the first learned pattern that reads this message → { action, key } or null. */
function cnaLearned_(message, rules) {
  var map = (rules && rules.phrase) || {}, keys = Object.keys(map).sort(function(a, b) { return b.length - a.length; });
  for (var i = 0; i < keys.length; i++) {
    var e = map[keys[i]]; if (!e || e.status === 'review' || !e.rule || !e.rule.action) continue;
    var act = cnaApplyPattern_(keys[i], e.rule.action, message);
    if (act) return { action: act, key: keys[i] };
  }
  return null;
}

// ---- the route (reads data, keeps the pending question, runs actions) ---------------------------

function cnaToday_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }

/** The data the reader matches against, from the same context Chat builds. Never throws. */
function cnaData_(ctx) {
  ctx = ctx || {};
  var lists = []; try { lists = getShoppingList_() || []; } catch (e) {}
  var gcs = []; try { gcs = typeof gcKnownStores_ === 'function' ? gcKnownStores_() : []; } catch (e) {}
  var trips = (ctx.travel && ctx.travel.trips) || [], pack = (ctx.travel && ctx.travel.packByTrip) || {}, nextKey = '';
  if (trips[0]) Object.keys(pack).concat(Object.keys((ctx.travel && ctx.travel.itinByTrip) || {})).some(function(k) { if (k.indexOf(trips[0].startDate) === 0) { nextKey = k; return true; } return false; });
  return { today: cnaToday_(), tasks: ctx.tasks || [], flags: ctx.flags || [], stores: lists.map(function(s) { return s.storeName; }), lists: lists,
    bills: ctx.bills || [], events: ctx.calendarEvents || [], trips: trips, packing: pack, nextTripKey: nextKey, giftCards: gcs };
}

function cnaPendGet_(session) {
  try { var v = CacheService.getScriptCache().get(CNA_PEND_PREFIX_ + session); var p = v ? JSON.parse(v) : null; return p && Date.now() - (p.at || 0) <= CNA_PEND_SECS_ * 1000 ? p : null; } catch (e) { return null; }
}
function cnaPendSet_(session, p) {
  try { var c = CacheService.getScriptCache(); if (p) { p.at = Date.now(); c.put(CNA_PEND_PREFIX_ + session, JSON.stringify(p), CNA_PEND_SECS_); } else c.remove(CNA_PEND_PREFIX_ + session); } catch (e) {}
}

/** Pure: does this action ask first? */
function cnaRisky_(action) { var m = String(action).match(/^ACTION:(\w+)\|/); return !!(m && CNA_RISKY_.test(m[1])); }

/** Runs one action line through Chat's own dispatcher → { ok, text }. */
function cnaRun_(action, say) {
  var r = executeActions_(action);
  if (r.errors && r.errors.length) return { ok: false, text: 'That didn’t work: ' + r.errors.join('; ') + '.' };
  var extra = cnaExecutedText_(r.executed.filter(function(x) { return /^(SUBS|GIFTCARDS|EYE_RX|FSA_CHECK|query_health_due)/.test(x); }));
  var notes = (r.notes || []).join('\n');
  return { ok: true, text: [say, extra, notes].filter(String).join('\n') };
}

/**
 * Answers one message without AI → { ok, reply, noAi, source, suggestions, actions }.
 * ctx: buildChatContext_() (passed in so it is built once).
 */
function cnaRoute_(message, session, ctx) {
  session = session || 'dashboard';
  var msg = cnaClean_(message), low = msg.toLowerCase(), data = cnaData_(ctx), out = { ok: true, noAi: true, source: 'rules', suggestions: CNA_SUGGEST_.slice(), actions: [] };
  var learnUps = [];
  var finish = function(reply) { out.reply = reply; if (learnUps.length && typeof prRulesSave_ === 'function') prRulesSave_(learnUps); return out; };
  var ask = function(p, reply) { cnaPendSet_(session, p); out.suggestions = p.kind === 'confirm' ? ['Yes', 'Cancel'] : p.options.map(function(o, i) { return String(i + 1); }).concat(['Cancel']); return finish(reply); };
  var act = function(a, from) {
    if (cnaRisky_(a.action)) return ask({ kind: 'confirm', action: a.action, say: a.say, learned: from || '' }, a.ask || a.say.replace(/\.$/, '').replace(/^(Deleted|Resolved|Archived|Cancelled)/, function(w) { return { Deleted: 'Delete', Resolved: 'Resolve', Archived: 'Archive', Cancelled: 'Cancel' }[w]; }) + '? Reply yes to confirm.');
    var r = cnaRun_(a.action, a.say); out.actions.push(a.action);
    if (from) learnUps.push({ kind: 'phrase', key: from, ev: r.ok ? 'used' : 'wrong' });
    return finish(r.text);
  };

  // 1. a pending question
  var pend = cnaPendGet_(session);
  if (pend) {
    if (pend.kind === 'confirm') {
      cnaPendSet_(session, null);
      if (/^(y|yes|yep|yeah|ok|okay|confirm|do it|sure)$/.test(low)) {
        var r = cnaRun_(pend.action, pend.say); out.actions.push(pend.action);
        if (pend.learned) learnUps.push({ kind: 'phrase', key: pend.learned, ev: r.ok ? 'used' : 'wrong' });
        return finish(r.text);
      }
      if (pend.learned) learnUps.push({ kind: 'phrase', key: pend.learned, ev: 'wrong' });
      if (/^(n|no|nope|cancel|stop|never ?mind)$/.test(low)) return finish('Cancelled. Nothing changed.');
    } else if (pend.kind === 'pick') {
      cnaPendSet_(session, null);
      var n = Number(low.replace(/^#/, ''));
      if (n >= 1 && n <= pend.options.length) { var o = pend.options[n - 1]; return o.kind === 'read' ? finish(cnaReadText_(o.read, o.arg, data)) : act(o); }
      if (/^(n|no|cancel|stop|never ?mind)$/.test(low)) return finish('Cancelled. Nothing changed.');
    }
  }

  // 2. learned phrasings
  var learned = typeof prRules_ === 'function' ? cnaLearned_(msg, prRules_()) : null;
  if (learned) {
    out.source = 'learned';
    var what = learned.action.replace(/^ACTION:(\w+)\|(.*)$/, function(x, t, a) { return t.replace(/_/g, ' ') + ' “' + a.split('|').filter(String).join(', ') + '”'; });
    return act({ action: learned.action, say: 'Done: ' + what + '.', ask: 'That would ' + what + '. Reply yes to confirm.' }, learned.key);
  }

  // 3. built-in phrasings and reads
  var it = cnaIntent_(msg, data);
  if (!it) return finish('I didn’t catch that without AI. Try one of these, or say “help”.');
  if (it.kind === 'say') return finish(it.say);
  if (it.kind === 'read') {
    if (it.read === 'action') { var rr = executeActions_(it.action); return finish(cnaExecutedText_(rr.executed) || (rr.errors || []).join('; ') || 'Nothing found.'); }
    return finish(cnaReadText_(it.read, it.arg, data));
  }
  if (it.kind === 'pick') return ask({ kind: 'pick', options: it.options }, 'Which ' + it.noun.replace(/^an? /, '') + '?\n' + it.options.map(function(o, i) { return (i + 1) + '. ' + (o.label || o.say); }).join('\n'));
  return act(it);
}

/** After an AI turn: learn the phrasing when it can be reused. Never throws. */
function cnaNoteAiTurn_(message, rawReply) {
  try {
    var lines = String(rawReply || '').split('\n').filter(function(l) { return /^[\s`]*ACTION:\w+\|/.test(l); });
    var ups = cnaLearn_(message, lines);
    return ups.length && typeof prRulesSave_ === 'function' ? prRulesSave_(ups) : 0;
  } catch (e) { return 0; }
}

/** Pure: is this error the gateway's "AI is off / failing" (so Chat answers without AI)? */
function cnaIsAiDown_(err) {
  var s = String((err && err.message) || err || '');
  return /Claude API returned HTTP (0|401|403|408|429|5\d\d)\b/.test(s) || /vera_ai_off/.test(s);
}
