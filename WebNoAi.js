/**
 * WebNoAi.js — web checks without AI (#260 phase 5c).
 *
 * When AI is off or down, each web check reads the page or the search results with plain
 * patterns, and when that reading isn't sure, keeps what it had: the saved parking rate,
 * the perk as tracked, the lounge programmes held, the itinerary's own details. A wrong
 * answer costs more than no answer here, so every reader below says nothing rather than guess.
 *
 * All wn* functions are pure.
 */

var WN_MONTHS_ = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };

/** A page's text, one block per line: scripts, styles and tags out, entities decoded. */
function wnText_(html) {
  return String(html || '').replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|li|h\d|div|tr|section|article)>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;/g, '’').replace(/&quot;/g, '"')
    .split('\n').map(function(l) { return l.replace(/\s+/g, ' ').trim(); }).filter(Boolean).join('\n');
}

/** The first date in a line → 'YYYY-MM-DD' or null. Knows "March 4, 2027", "Mar 4", "3/4/2027" and "2027-03-04". */
function wnDate_(line, year) {
  var s = String(line || ''), m;
  if ((m = s.match(/\b(20\d\d)-(\d\d)-(\d\d)\b/))) return m[1] + '-' + m[2] + '-' + m[3];
  if ((m = s.match(/\b(\d{1,2})\/(\d{1,2})\/(20\d\d|\d\d)\b/))) return wnYmd_(m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]), Number(m[1]), Number(m[2]));
  if ((m = s.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(20\d\d))?\b/i)))
    return wnYmd_(m[3] ? Number(m[3]) : year, WN_MONTHS_[m[1].toLowerCase()], Number(m[2]));
  return null;
}
function wnYmd_(y, mo, d) { return y && mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? y + '-' + ('0' + mo).slice(-2) + '-' + ('0' + d).slice(-2) : null; }

var WN_HOA_KINDS_ = [
  ['violation', /\b(violation|fine[sd]?|non-?compliance)\b/i],
  ['warning',   /\b(warning|closed|closure|shut ?off|boil water|outage|towing|tow-away|emergency)\b/i],
  ['meeting',   /\b(meeting|board|town hall|annual)\b/i],
  ['notice',    /\b(notice|reminder|maintenance|repair|pickup|collection|deadline|due|assessment|dues)\b/i],
  ['event',     /\b(event|party|festival|yard sale|picnic|celebration|cleanup|clean-up)\b/i],
];

/**
 * HOA page items by plain reading: a line with one of the kinds above, a date, and that date not past.
 * text: wnText_ output; today: 'YYYY-MM-DD' → [{type, title, date, description}] (at most 10).
 */
function wnHoaItems_(text, today) {
  var year = Number(String(today).slice(0, 4)), out = [], seen = {};
  String(text || '').split('\n').forEach(function(line) {
    if (out.length >= 10 || line.length < 12 || line.length > 400) return;
    var kind = WN_HOA_KINDS_.filter(function(k) { return k[1].test(line); })[0];
    var date = wnDate_(line, year);
    if (!kind || !date || date < today) return;
    var title = line.split(/(?<=[.!?])\s|\s[-–—|:]\s/)[0].slice(0, 80).trim(), key = title.toLowerCase();
    if (seen[key]) return;
    seen[key] = 1;
    out.push({ type: kind[0], title: title, date: date, description: line.slice(0, 200) + ' (Read without AI.)' });
  });
  return out;
}

/** The daily rate for a lot from a rates page's text: a $ amount with "per day / daily / 24 hours" near the lot's name. → number or null. */
function wnDailyRate_(text, lot) {
  var t = String(text || '').replace(/\s+/g, ' '), low = t.toLowerCase(), name = String(lot || '').trim().toLowerCase();
  if (name.length < 3) return null;
  var found = null, at = low.indexOf(name);
  while (at !== -1 && found == null) {
    var win = t.slice(at, at + 260), re = /\$\s?(\d{1,3}(?:\.\d{2})?)\s*(?:\/\s*day|per day|a day|daily|\/\s*24\s*h|per 24 hours?)|(?:daily|per day)[^$]{0,25}\$\s?(\d{1,3}(?:\.\d{2})?)/i, m = win.match(re);
    if (m) found = Number(m[1] || m[2]);
    at = low.indexOf(name, at + 1);
  }
  return found != null && found > 0 && found <= 200 ? found : null;
}

var WN_CHANGED_RE_ = /\b(discontinu\w*|no longer|eliminat\w*|ending|ended|removed|removing|will end|being replaced|devalu\w*|cut back)\b/i;

/** Card perk: CHANGED only when one result names the perk AND says it ended or changed; anything else is UNKNOWN. */
function wnPerkVerdict_(results, perkName) {
  var words = String(perkName || '').toLowerCase().split(/[^a-z0-9]+/).filter(function(w) { return w.length > 2; });
  if (!words.length) return 'UNKNOWN';
  var hit = (results || []).some(function(r) {
    var s = (String(r.title || '') + ' ' + String(r.snippet || '')).toLowerCase();
    var named = words.filter(function(w) { return s.indexOf(w) !== -1; }).length >= Math.ceil(words.length * 0.75);
    return named && WN_CHANGED_RE_.test(s);
  });
  return hit ? 'CHANGED' : 'UNKNOWN';
}

/** Lounge programme at an airport: CONFIRMED only when one result names the programme, a lounge, and this airport's code. */
function wnLoungeVerdict_(results, program, code) {
  var prog = String(program || '').toLowerCase().trim(), ap = String(code || '').toUpperCase().trim();
  if (!prog || !/^[A-Z]{3}$/.test(ap)) return 'UNKNOWN';
  var ok = (results || []).some(function(r) {
    var s = String(r.title || '') + ' ' + String(r.snippet || '');
    return s.toLowerCase().indexOf(prog) !== -1 && /lounge/i.test(s) && new RegExp('\\b' + ap + '\\b').test(s);
  });
  return ok ? 'CONFIRMED' : 'UNKNOWN';
}

/**
 * Lounges named in the search results, per airport: a capitalised name ending in "Lounge" (or "Club")
 * in a result found for that airport and programme. candidates: {CODE:[{program,title,snippet}]};
 * airports: [{code, role}] → lounge rows in the AI's shape, terminal from "Terminal/Concourse X" when stated.
 */
function wnLounges_(candidates, airports) {
  var out = [], seen = {};
  (airports || []).forEach(function(a) {
    ((candidates || {})[a.code] || []).forEach(function(r) {
      var s = String(r.title || '') + ' — ' + String(r.snippet || '');
      var re = /((?:The\s)?(?:[A-Z][\w'’&.-]*\s){0,4}(?:Lounge|Club))\b/g, m;
      while ((m = re.exec(s))) {
        var name = m[1].trim(), k = a.code + '|' + name.toLowerCase();
        if (name.split(/\s+/).length < 2 || /^(the )?(lounge|club)$/i.test(name) || seen[k]) continue;
        seen[k] = 1;
        var term = s.match(/\b(Terminal|Concourse)\s+([A-Z0-9]{1,2})\b/);
        out.push({ airport_code: a.code, airport_name: '', role: a.role || '', program: r.program || '', lounge_name: name,
          terminal: term ? term[2] : null, location_notes: null, hours: null, guest_limit: null, access_window: null, access_notes: null });
      }
    });
  });
  return out;
}

/** A place's phone and street address from search results that name it. → {address, contactPhone} (either may be null). */
function wnDetails_(results, title) {
  var words = String(title || '').toLowerCase().split(/[^a-z0-9]+/).filter(function(w) { return w.length > 3; });
  var mine = (results || []).filter(function(r) {
    var s = String(r.title || '').toLowerCase();
    return words.length && words.filter(function(w) { return s.indexOf(w) !== -1; }).length >= Math.ceil(words.length / 2);
  });
  var phone = null, address = null;
  mine.forEach(function(r) {
    var s = String(r.snippet || '') + ' ' + String(r.title || ''), m;
    if (!phone && (m = s.match(/(\+\d{1,3}[\s.-]?)?\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/))) phone = m[0].trim();
    if (!address && (m = s.match(/\b\d{1,5}\s+(?:[A-Z][\w.'’-]*\s){1,4}(?:St|Street|Ave|Avenue|Rd|Road|Blvd|Boulevard|Dr|Drive|Way|Ln|Lane|Pkwy|Parkway|Hwy|Highway|Pl|Place|Ct|Court|Sq|Square)\b\.?(?:,\s*[A-Z][\w'’-]+(?:\s[A-Z][\w'’-]+){0,3}){0,2}(?:,?\s*[A-Z]{2}\s+\d{5})?/))) address = m[0].trim();
  });
  return { address: address, contactPhone: phone };
}
