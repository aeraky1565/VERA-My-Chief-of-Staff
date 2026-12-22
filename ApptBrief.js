// ============================================================
// VERA — ApptBrief.js (#288, with #298)
// The evening before a doctor visit: the prep and a short brief, sent to whoever the visit is for.
//
// At 7 PM (hourlyCheck, Reminders.js) VERA reads tomorrow's "DR: <Who> - <What>" visits on your
// calendars (skip list honored; #295 helps rename loose titles). For each, once:
//   Prep, read from the event's title, description and location: fasting / nothing after midnight,
//   bring ID / insurance card / medication list, arrive N min early, forms, no caffeine, full
//   bladder, glasses not contacts, copay $N.
//   The brief: allergies (Traveler profiles › health), medications (Prescriptions, active, theirs),
//   the last visit of the same kind (Appointments), and questions (notes tagged #visit or with the
//   visit's kind, e.g. #dentist; Victoria's only from notes shared with VERA).
// Ahmed's visit: a Slack DM, prep first, then arrive-by and copay, with a link to the printable brief
// (one Google Doc per person, rewritten each time). Victoria's visit: an email to her with the prep
// and the whole brief, Ahmed bcc'd. Nothing else gets it.
// ============================================================

var AB_SENT_KEY_ = 'APPT_BRIEF_SENT', AB_HOUR_ = 19;

function abText_(v) { return v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); }

/** Pure: "✦ DR: Victoria - Dentist - Dr Lee" → {who, what, provider}; null when it isn't a DR: visit. */
function abParse_(title) {
  var t = abText_(title).replace(/^✦\s*/, '');
  if (!/^dr:\s*\S/i.test(t)) return null;
  var parts = t.replace(/^dr:\s*/i, '').split(/\s+-\s+/).map(abText_);
  var who = parts.length > 1 ? parts[0] : 'Ahmed', what = parts.length > 1 ? parts[1] : parts[0];
  return { who: who || 'Ahmed', what: what || 'Visit', provider: parts.length > 2 ? parts.slice(2).join(' - ') : '' };
}

function abIsVictoria_(who) { return /^(victoria|vic)$/i.test(abText_(who)); }

/** Pure: the prep, from the event's words → {items: [..], early: minutes|null, copay: '25'|''}. */
function abPrep_(text) {
  var t = String(text || ''), items = [], m;
  var add = function(s) { if (items.indexOf(s) === -1) items.push(s); };
  if (/nothing (to eat |by mouth |to eat or drink )?after midnight|npo after midnight|no (food|eating) after midnight/i.test(t)) add('Nothing to eat or drink after midnight');
  else if ((m = /fast(?:ing)?\s*(?:for\s*)?(\d{1,2})\s*(?:hours|hrs|h)\b/i.exec(t)) || (m = /(\d{1,2})[\s-]*(?:hours?|hrs?|h)\s+fast/i.exec(t))) add('Fast for ' + m[1] + ' hours before');
  else if (/\bfast(ing)?\b|empty stomach|\bnpo\b/i.test(t)) add('Fasting: check how long before');
  if (/\bphoto id\b|\bbring (your )?id\b|\bid card\b|driver'?s licen[cs]e/i.test(t)) add('Bring your ID');
  if (/insurance( card)?/i.test(t)) add('Bring your insurance card');
  if (/(medication|medicine|meds?) list|list of (your |all )?(medications|medicines|meds)|bring (your |all )?(medications|medicines|meds)/i.test(t)) add('Bring your medication list (it’s in the brief)');
  if (/\bforms?\b|paperwork|intake|questionnaire/i.test(t)) add('Fill in the forms before you go');
  if (/no (caffeine|coffee)|avoid (caffeine|coffee)/i.test(t)) add('No caffeine');
  if (/full bladder/i.test(t)) add('Come with a full bladder');
  if (/no contacts|without contacts|wear (your )?glasses|remove (your )?contacts/i.test(t)) add('Wear glasses, not contacts');
  var early = null;
  if ((m = /arrive\s+(\d{1,3})\s*(?:min|mins|minutes)\s*(?:early|before|prior)/i.exec(t)) || (m = /(\d{1,3})\s*(?:min|mins|minutes)\s+early/i.exec(t))) early = +m[1];
  var copay = (m = /co-?pay(?:ment)?\s*(?:is|of|:)?\s*\$\s?(\d+(?:\.\d\d)?)/i.exec(t)) ? m[1] : '';
  return { items: items, early: early, copay: copay };
}

/** Pure: "HH:mm" − minutes → "h:mm AM". */
function abClock_(d, minus) {
  var x = new Date(d.getTime() - (minus || 0) * 60000), h = x.getHours();
  return ((h + 11) % 12 + 1) + ':' + String(x.getMinutes()).padStart(2, '0') + ' ' + (h < 12 ? 'AM' : 'PM');
}

/**
 * Pure: the brief as lines. a: {who, what, provider, start (Date), location}; prep: abPrep_;
 * d: {allergies: [..], meds: [{medication, dosage, frequency}], last: 'yyyy-MM-dd'|'', questions: [..]}.
 */
function abBrief_(a, prep, d) {
  var L = [];
  L.push('DR: ' + a.who + ' - ' + a.what + (a.provider ? ' (' + a.provider + ')' : ''));
  L.push(abClock_(a.start) + (a.location ? ' · ' + a.location : ''));
  if (prep.items.length || prep.early || prep.copay) {
    L.push('', 'PREP');
    prep.items.forEach(function(i) { L.push('• ' + i); });
    if (prep.early) L.push('• Arrive by ' + abClock_(a.start, prep.early) + ' (' + prep.early + ' min early)');
    if (prep.copay) L.push('• Copay $' + prep.copay);
  }
  L.push('', 'ALLERGIES', d.allergies.length ? d.allergies.join(', ') : 'None on file');
  L.push('', 'MEDICATIONS');
  if (d.meds.length) d.meds.forEach(function(m) { L.push('• ' + [m.medication, m.dosage, m.frequency].map(abText_).filter(Boolean).join(' · ')); });
  else L.push('None on file');
  L.push('', 'LAST ' + a.what.toUpperCase() + ' VISIT', d.last || 'None on the calendar');
  L.push('', 'QUESTIONS TO ASK');
  if (d.questions.length) d.questions.forEach(function(q) { L.push('• ' + q); });
  else L.push('None yet. Add a note tagged #visit and it shows here.');
  return L;
}

/** Pure: the Slack DM for Ahmed's visit: prep first, then arrive-by and copay, then the link. */
function abSlack_(a, prep, url) {
  var bits = ['🩺 Tomorrow ' + abClock_(a.start) + ': ' + a.what + (a.provider ? ' with ' + a.provider : '') + '.'];
  if (prep.items.length) bits.push(prep.items.map(function(i) { return '• ' + i; }).join('\n'));
  var tail = [];
  if (prep.early) tail.push('Arrive by ' + abClock_(a.start, prep.early) + '.');
  if (prep.copay) tail.push('Copay $' + prep.copay + '.');
  if (tail.length) bits.push(tail.join(' '));
  if (!prep.items.length && !prep.early) bits.push('No prep found in the event.');
  bits.push(url ? 'Your brief (allergies, medications, last visit, questions): ' + url : 'The brief couldn’t be saved to Docs tonight.');
  return bits.join('\n');
}

// ---- reading ----------------------------------------------------------------------------------

/** Tomorrow's DR: visits on your calendars (skip list honored), one per event. */
function abTomorrow_(now) {
  var from = new Date(now); from.setHours(0, 0, 0, 0); from.setDate(from.getDate() + 1);
  var to = new Date(from.getTime() + 86400000), seen = {}, out = [];
  atCalendars_().forEach(function(cal) {   // ApptTitles.js
    var evs = [];
    try { evs = cal.getEvents(from, to); } catch (e) { return; }
    evs.forEach(function(ev) {
      var p = abParse_(ev.getTitle());
      if (!p || seen[ev.getId()] || (ev.isAllDayEvent && ev.isAllDayEvent())) return;
      seen[ev.getId()] = 1;
      out.push({ id: ev.getId(), who: p.who, what: p.what, provider: p.provider, start: ev.getStartTime(), location: abText_(ev.getLocation && ev.getLocation()),
        words: [ev.getTitle(), ev.getDescription && ev.getDescription(), ev.getLocation && ev.getLocation()].join('\n') });
    });
  });
  return out;
}

/** Pure: does a note belong to this visit? Tagged with the visit's kind (#dentist), tagged #visit for that person, or names the doctor. */
function abNoteFits_(n, a) {
  var tags = (typeof ntTagList_ === 'function' ? ntTagList_(n.tags) : String(n.tags || '').toLowerCase().split(/[,\s#]+/)).concat(typeof ntParseTags_ === 'function' ? ntParseTags_(n.content) : []);
  var kind = abText_(a.what).toLowerCase().split(/\s+/)[0].replace(/[^a-z0-9-]/g, '');
  if (kind && tags.indexOf(kind) !== -1) return true;
  // #visit: any of that person's visits. A note that names Victoria is hers; one that doesn't is Ahmed's.
  var hers = /(^|[^a-z])(victoria|vic)(?=$|[^a-z])/i.test(String(n.title) + ' ' + String(n.content));
  if (tags.indexOf('visit') !== -1) return abIsVictoria_(a.who) ? hers : !hers;
  var doc = abText_(a.provider).toLowerCase().replace(/^dr\.?\s*/, '');
  return !!doc && doc.length > 2 && (String(n.title) + ' ' + String(n.content)).toLowerCase().indexOf(doc) !== -1;
}

/** What the brief needs, for one visit. Every part is optional: a missing tab just reads as none. */
function abGather_(a) {
  var who = abText_(a.who).toLowerCase(), vic = abIsVictoria_(a.who), d = { allergies: [], meds: [], last: '', questions: [] };
  var mine = function(p) { var x = abText_(p).toLowerCase(); return x === who || (vic && /^(victoria|vic)$/.test(x)); };
  try { d.allergies = tpItems_().filter(function(i) { return mine(i.person) && i.section === 'health' && /allerg/i.test(i.kind); }).map(function(i) { return abText_(i.label) + (i.notes ? ' (' + abText_(i.notes) + ')' : ''); }); } catch (e) { Logger.log('abGather_ allergies: ' + e.message); }
  try { d.meds = (webGetPrescriptions_().prescriptions || []).filter(function(r) { return mine(r.person) && !/^(no|false|stopped|inactive)$/i.test(abText_(r.active)); }); } catch (e) { Logger.log('abGather_ meds: ' + e.message); }
  try {
    var hit = getHealthAppointments_().filter(function(x) { return mine(x.person) && abText_(x.type).toLowerCase() === abText_(a.what).toLowerCase(); })[0];
    d.last = hit && hit.lastVisit ? hit.lastVisit : '';
  } catch (e) { Logger.log('abGather_ last visit: ' + e.message); }
  try {
    d.questions = readAllNotes_(getNotesDocId_()).filter(function(n) { return !n.vault && (!vic || n.share) && abNoteFits_(n, a); })
      .map(function(n) { return abText_(n.title && n.content ? n.title + ': ' + n.content : n.title || n.content).replace(/(^|\s)#[A-Za-z0-9-]+/g, '').trim(); }).filter(Boolean).slice(0, 10);
  } catch (e) { Logger.log('abGather_ questions: ' + e.message); }
  return d;
}

/** Writes the brief to the person's Doc (made once, rewritten each time). → its link, or ''. */
function abDoc_(who, lines) {
  var key = 'APPT_BRIEF_DOC_' + abText_(who).toUpperCase().replace(/[^A-Z]/g, ''), id = veraStoreGet_(key) || '', doc = null;
  try {
    if (id) { try { doc = DocumentApp.openById(id); } catch (e) { doc = null; } }
    if (!doc) { doc = DocumentApp.create('VERA visit brief · ' + who); veraStoreSet_(key, doc.getId()); }
    var body = doc.getBody();
    body.clear();
    lines.forEach(function(l, i) {
      if (i === 0) body.appendParagraph(l).setHeading(DocumentApp.ParagraphHeading.HEADING1);
      else if (/^[A-Z][A-Z ]+$/.test(l)) body.appendParagraph(l).setHeading(DocumentApp.ParagraphHeading.HEADING3);
      else body.appendParagraph(l);
    });
    doc.saveAndClose();
    return doc.getUrl();
  } catch (e) { Logger.log('abDoc_: ' + e.message); return ''; }
}

function abSent_() { try { var x = JSON.parse(veraStoreGet_(AB_SENT_KEY_) || '{}'); return x && typeof x === 'object' ? x : {}; } catch (e) { return {}; } }

/**
 * hourlyCheck at 7 PM: tomorrow's visits, each sent once (a VERA State key per day and event).
 * → {sent, skipped}. Never throws.
 */
function abEvening_(now, hour) {
  var out = { sent: 0, skipped: 0 };
  if (hour !== AB_HOUR_) return out;
  try {
    var day = Utilities.formatDate(new Date(now.getTime() + 86400000), Session.getScriptTimeZone(), 'yyyy-MM-dd');
    var sent = abSent_(), done = sent[day] || [];
    abTomorrow_(now).forEach(function(a) {
      if (done.indexOf(a.id) !== -1) { out.skipped++; return; }
      var prep = abPrep_(a.words), lines = abBrief_(a, prep, abGather_(a)), ok = false;
      if (abIsVictoria_(a.who)) {
        var to = abText_((getConfigValues() || {}).victoria_email), bcc = '';
        try { bcc = Session.getEffectiveUser().getEmail(); } catch (e) {}   // Ahmed (the script's owner), as TripShare.js does
        if (to) ok = !!sendVeraEmail_(to, '🩺 Tomorrow: ' + a.what + ' at ' + abClock_(a.start), lines.join('\n'), bcc ? { bcc: bcc } : {}, 'appt_brief');
      } else {
        var id = getSlackAhmedUserId_(), r = id ? sendSlackMessage_(id, abSlack_(a, prep, abDoc_(a.who, lines))) : null;
        ok = !!(r && r.ok);
      }
      if (ok) { done.push(a.id); out.sent++; }
    });
    var keep = {}; keep[day] = done;   // only tomorrow's list is kept
    veraStoreSet_(AB_SENT_KEY_, JSON.stringify(keep));
    if (out.sent) { try { veraLog_('abEvening_', 'Health', 'Success', 'visit briefs sent: ' + out.sent, 0); } catch (e) {} }
  } catch (err) { Logger.log('abEvening_: ' + err.message); }
  return out;
}
