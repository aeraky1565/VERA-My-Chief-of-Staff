// ============================================================
// VERA — WeekendOpenTime.js
// The weekend memo, rethought (Dec 30): open time first. Sent to Ahmed, planned for both of
// you, read in about 30 seconds on a phone:
//   1. Your open time: each free window (Saturday morning, Sunday afternoon…) with its own
//      weather and one or two ideas that fit it, from your interests, the things you said you'd
//      like to do on a weekend, and real local events, each with a link (and "book by" only when
//      the event's own page says so).
//   2. Already on: one line.
//   2b. Also happening nearby: 1–2 real local events as an FYI, only when there are some (Dec 31).
//   3. Don't miss: at most 3: Tasks due in the next 7 days and birthdays of your ★ favorites in
//      People in the next 10 days.
// Away: the trip's city for weather and ideas; ideas follow the trip's purpose. No prose, no trip
// notes, no Last week, no time off, no radar.
// ============================================================

var WOT_PARTS_ = { am: { from: 8, to: 12, name: 'morning' }, pm: { from: 12, to: 18, name: 'afternoon' } };
var WOT_MAX_WINDOWS_ = 3, WOT_MAX_IDEAS_ = 3, WOT_MAX_MISS_ = 3;

/** Pure: one forecast entry → { temp, cond, pop } (pop 0–100), or null. */
function wotPart_(e) {
  if (!e || !e.main) return null;
  return { temp: Math.round(e.main.temp), cond: (e.weather && e.weather[0] && e.weather[0].main) || '', pop: Math.round((e.pop || 0) * 100) };
}

/** Pure: the city a trip is named for: "Christmas in Chicago Trip" → "Chicago", "Tampa weekend" → "Tampa". */
function wotTripCity_(label) {
  var s = String(label || '').replace(/[^\w\s,'’.-]/g, ' ').replace(/\s+/g, ' ').trim();
  var m = /\b(?:in|to|at)\s+([A-Z][\w.'’-]*(?:\s+[A-Z][\w.'’-]*)*)/.exec(s);
  var cand = m ? m[1] : s;
  var STOP = /^(trip|travel|christmas|thanksgiving|easter|new|year'?s?|family|weekend|vacation|holiday|holidays|visit|getaway|birthday|wedding|honeymoon|work|business|conference|the|our|a|an|and|with|for|of|summer|winter|spring|fall|long)$/i;
  var words = cand.split(' ').filter(function(w) { return w && /^[A-Z]/.test(w) && !STOP.test(w); });
  return words.slice(0, 3).join(' ');
}

/** Pure: a sunset time "4:59 PM" from a unix time and the place's UTC offset in seconds. */
function wotSunset_(unix, offset) {
  if (!unix) return '';
  var d = new Date((Number(unix) + Number(offset || 0)) * 1000), h = d.getUTCHours(), m = d.getUTCMinutes();
  return (h % 12 || 12) + ':' + ('0' + m).slice(-2) + (h < 12 ? ' AM' : ' PM');
}

/** Pure: an icon for a condition. */
function wotIcon_(cond, pop) {
  var c = String(cond || '').toLowerCase();
  if (/thunder/.test(c)) return '⛈️';
  if (/snow/.test(c)) return '❄️';
  if (/rain|drizzle/.test(c) || pop >= 50) return '🌧️';
  if (/cloud/.test(c)) return pop >= 30 ? '🌦️' : '☁️';
  return '☀️';
}

/** Pure: "45°, sunny" (+ ", rain likely" / ", chance of rain"). */
function wotWxText_(p) {
  if (!p) return '';
  var c = String(p.cond || '').toLowerCase();
  var word = /thunder/.test(c) ? 'storms' : /snow/.test(c) ? 'snow' : /rain|drizzle/.test(c) ? 'rain' : /cloud/.test(c) ? 'cloudy' : /mist|fog|haze/.test(c) ? 'foggy' : 'sunny';
  var rain = (word === 'rain' || word === 'storms' || word === 'snow') ? '' : p.pop >= 50 ? ', rain likely' : p.pop >= 25 ? ', chance of rain' : '';
  return p.temp + '°, ' + word + rain;
}

/** Pure: an event's local hour from "yyyy-MM-dd HH:mm z" (null when all-day). */
function wotHour_(s) { var m = /^\d{4}-\d{2}-\d{2} (\d{2}):(\d{2})/.exec(String(s || '')); return m ? Number(m[1]) + Number(m[2]) / 60 : null; }

/**
 * Pure: the open windows. events: getUpcomingEvents() shape ({title, start, end, isAllDay});
 * days: [{ key:'sat'|'sun', name:'Saturday', iso, travel:bool, city }]. A part (morning 8–12,
 * afternoon 12–6) is open when no timed event overlaps it; both open is one "day" window. A travel
 * day (leaving or coming home) gets none. At most 3 windows.
 */
function wotWindows_(events, days) {
  var out = [];
  (days || []).forEach(function(d) {
    if (d.travel) return;
    var evs = (events || []).filter(function(e) { return !e.isAllDay && String(e.start || '').slice(0, 10) === d.iso; });
    var open = ['am', 'pm'].filter(function(p) { var P = WOT_PARTS_[p];
      return !evs.some(function(e) { var a = wotHour_(e.start), b = wotHour_(e.end); if (a == null) return false; if (b == null || b <= a) b = a + 1; return a < P.to && b > P.from; }); });
    if (open.length === 2) out.push({ key: d.key + '-day', day: d.key, part: 'day', label: d.name, city: d.city || '' });
    else open.forEach(function(p) { out.push({ key: d.key + '-' + p, day: d.key, part: p, label: d.name + ' ' + WOT_PARTS_[p].name, city: d.city || '' }); });
  });
  return out.slice(0, WOT_MAX_WINDOWS_);
}

/** Pure: a window's weather from getWeekendWeather_'s parts. */
function wotWindowWx_(w, weatherData) {
  var day = weatherData && weatherData[w.day];
  var p = day && day.parts ? (day.parts[w.part] || day.parts.day) : null;
  // Away with no forecast for the trip city, getWeekendWeather_ hands back home's numbers: say so beside them.
  var fb = day && day.basis === 'home-fallback' ? ' (home’s weather)' : '';
  return p ? { icon: wotIcon_(p.cond, p.pop), text: wotWxText_(p) + fb, part: p } : { icon: '🗓️', text: '', part: null };
}

/** Pure: "Sat 7 PM dinner with the Lees" for the timed weekend events (at most 3), plus travel days. */
function wotAlreadyOn_(events, days) {
  var lines = [];
  (days || []).forEach(function(d) { if (d.travel) lines.push(d.name.slice(0, 3) + ' ' + d.travel.charAt(0).toUpperCase() + d.travel.slice(1)); });
  (events || []).forEach(function(e) {
    if (e.isAllDay) return;
    var iso = String(e.start || '').slice(0, 10), d = (days || []).filter(function(x) { return x.iso === iso; })[0];
    if (!d) return;
    var h = wotHour_(e.start), hh = Math.floor(h), mm = Math.round((h - hh) * 60);
    var t = (hh % 12 || 12) + (mm ? ':' + ('0' + mm).slice(-2) : '') + (hh < 12 ? ' AM' : ' PM');
    lines.push(d.name.slice(0, 3) + ' ' + t + ' ' + String(e.title || '').trim());
  });
  return lines.slice(0, 3);
}

/** Pure: the names of everyone in your ★ favorite households. */
function wotFavNames_(favIds, people) {
  var fav = {}; (favIds || []).forEach(function(f) { fav[String(f)] = true; });
  return (people || []).filter(function(p) { return fav[String(p.householdId)] && String(p.name || '').trim(); }).map(function(p) { return String(p.name).trim(); });
}

/** Pure: is this Important Dates person one of the favorites? Exact, or the same first name and nothing contradicting. */
function wotIsFav_(person, favNames) {
  var p = String(person || '').trim().toLowerCase(); if (!p) return false;
  return (favNames || []).some(function(n) { var f = String(n).toLowerCase();
    return f === p || f.indexOf(p + ' ') === 0 || p.indexOf(f + ' ') === 0; });
}

/**
 * Pure: Don't miss. tasks: getOpenTasks() ({task, dueDate, daysUntilDue, recurring}); dates: [{person, label,
 * daysAway, iso}]; favNames; dow(iso) → "Tue"; extra: lines already made (the Career OS session). One-off Tasks
 * due in 0–7 days (a recurring Task is routine, not a "don't miss") and favorites' birthdays in 0–10 days,
 * soonest first, at most 3, one line each with what to do.
 */
function wotDontMiss_(tasks, dates, favNames, todayIso, dow, extra) {
  var out = (extra || []).slice(), seen = {};
  (tasks || []).forEach(function(t) {
    var n = Number(t.daysUntilDue); if (!t.dueDate || isNaN(n) || n < 0 || n > 7) return;
    if (String(t.recurring || '').trim()) return;
    out.push({ days: n, icon: '✅', text: String(t.task || '').trim(), action: n === 0 ? 'due today' : 'due ' + dow(t.dueDate) });
  });
  (dates || []).forEach(function(d) {
    var n = Number(d.daysAway); if (isNaN(n) || n < 0 || n > 10) return;
    if (!/birthday/i.test(d.label || '') || !wotIsFav_(d.person, favNames)) return;
    var key = String(d.person).toLowerCase().split(' ')[0] + '|' + n; if (seen[key]) return; seen[key] = 1;
    var iso = d.iso || ptsAdd_(todayIso, n), name = String(d.person).trim();
    out.push({ days: n, icon: '🎂', text: name + '’s birthday · ' + dow(iso), action: n <= 4 ? 'call or text' : 'send a card by ' + dow(ptsAdd_(iso, -4)) });
  });
  out.sort(function(a, b) { return a.days - b.days; });
  return out.slice(0, WOT_MAX_MISS_);
}

/** Pure: one word for a day's weather. */
function wotWord_(p) { if (!p) return ''; var c = String(p.cond || '').toLowerCase();
  return /thunder/.test(c) ? 'stormy' : /snow/.test(c) ? 'snowy' : (/rain|drizzle/.test(c) || p.pop >= 50) ? 'rainy' : /cloud/.test(c) ? 'cloudy' : 'sunny'; }

/** Pure: where you'll be, in one line: "Home Saturday from Chicago", "In Chicago all weekend", "At home in Sampletown". */
function wotWhere_(days, homeCity) {
  var s = days[0] || {}, u = days[1] || {}, home = String(homeCity || '').split(',')[0].trim();
  var back = [s, u].filter(function(d) { return /^travel home/.test(d.travel || ''); })[0];
  if (back) return 'Home ' + back.name + (back.city ? ' from ' + back.city : '');
  var off = [s, u].filter(function(d) { return /^travel to/.test(d.travel || ''); })[0];
  if (off) return 'Off to ' + off.travel.replace(/^travel to /, '') + ' ' + off.name;
  if (s.city && s.city === u.city) return 'In ' + s.city + ' all weekend';
  if (s.city || u.city) return (s.city ? 'In ' + s.city + ' Saturday' : 'Home Saturday') + ', ' + (u.city ? 'in ' + u.city + ' Sunday' : 'home Sunday');
  return home ? 'At home in ' + home : 'At home';
}

/** Pure: the subject: the weekend first (where you'll be, or its weather), then a birthday or the first thing not to miss. */
function wotSubject_(weatherData, miss, days, homeCity) {
  var where = wotWhere_(days || [], homeCity), lead;
  if (!/^At home/.test(where)) lead = where;
  else {
    var s = wotWord_(weatherData && weatherData.sat && weatherData.sat.parts && weatherData.sat.parts.day), u = wotWord_(weatherData && weatherData.sun && weatherData.sun.parts && weatherData.sun.parts.day);
    var cap = function(w) { return w.charAt(0).toUpperCase() + w.slice(1); };
    lead = s && u ? (s === u ? cap(s) + ' weekend' : cap(s) + ' Saturday, ' + u + ' Sunday') : s ? cap(s) + ' Saturday' : u ? cap(u) + ' Sunday' : 'Your weekend';
  }
  var pick = (miss || []).filter(function(x) { return x.icon === '🎂'; })[0] || (miss || [])[0];
  var tail = pick ? ' · ' + (pick.icon === '🎂' ? pick.text.replace(' · ', ' ') : pick.text) : '';
  return '📅 ' + lead + tail;
}

/** Pure: a Google Calendar "add" link for an idea in its window (Sat/Sun, morning 9–12, afternoon 1–5, day 10–4). */
function wotCalLink_(title, why, w, iso, tz) {
  var t = { am: ['0900', '1200'], pm: ['1300', '1700'], day: ['1000', '1600'] }[w.part] || ['1000', '1600'];
  var d = String(iso || '').replace(/-/g, '');
  return 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent(title) + '&dates=' + d + 'T' + t[0] + '00/' + d + 'T' + t[1] + '00' +
    (tz ? '&ctz=' + encodeURIComponent(tz) : '') + '&details=' + encodeURIComponent((why ? why + '\n\n' : '') + 'From the weekend memo (VERA).');
}

/** Pure: the AI's ideas, checked: at most 3 in all, 2 per window, only for windows that exist; a link
 *  from the event it names (raw results, 1-based) or a map search; "book by" only with an event. */
function wotIdeas_(raw, windows, rawEvents, cityFor) {
  var keys = {}; (windows || []).forEach(function(w) { keys[w.key] = w; });
  var total = 0, out = {};
  ((raw && raw.windows) || []).forEach(function(rw) {
    var w = keys[String(rw && rw.key || '')]; if (!w) return;
    (rw.ideas || []).slice(0, 2).forEach(function(i) {
      if (total >= WOT_MAX_IDEAS_ || !i || !String(i.title || '').trim()) return;
      var ev = Number(i.event) > 0 ? (rawEvents || [])[Number(i.event) - 1] : null;
      var link = ev && /^https?:\/\//.test(String(ev.link || '')) ? ev.link : 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(String(i.title).trim() + ' ' + (cityFor(w) || ''));
      var book = ev ? String(i.bookBy || '').trim().slice(0, 40) : '';
      (out[w.key] = out[w.key] || []).push({ title: String(i.title).trim().slice(0, 90), why: String(i.why || '').trim().slice(0, 110), link: link,
        linkLabel: book ? 'Book by ' + book : ev ? 'Details' : 'Map', event: ev ? Number(i.event) : 0 });
      total++;
    });
  });
  return out;
}

/** Pure: Also happening nearby: 1–2 real events the AI marked as an FYI, never one already an idea; each needs its page. */
function wotNearby_(raw, rawEvents, ideas) {
  var used = {}; Object.keys(ideas || {}).forEach(function(k) { ideas[k].forEach(function(i) { if (i.event) used[i.event] = 1; }); });
  var out = [];
  ((raw && raw.nearby) || []).forEach(function(n) {
    var k = Number(n && n.event), ev = k > 0 ? (rawEvents || [])[k - 1] : null;
    if (!ev || used[k] || out.length >= 2 || !/^https?:\/\//.test(String(ev.link || '')) || !String(n.title || '').trim()) return;
    used[k] = 1;
    out.push({ title: String(n.title).trim().slice(0, 80), when: String(n.when || '').trim().slice(0, 70), link: ev.link });
  });
  return out;
}

/** The AI's task for the open-time memo (replaces the prose instructions). */
function wotPromptTask_(windows, weatherData, purposeLines, satStr, homeCity) {
  var home = String(homeCity || '').trim();
  var wl = windows.map(function(w) { var x = wotWindowWx_(w, weatherData);
    return '- ' + w.key + ': ' + w.label + (w.city ? ' in ' + w.city + ' (away)' : home ? ' at home in ' + home : ' at home') + (x.text ? ' · ' + x.text : ''); });
  return [
    'Pick ideas for the OPEN TIME in this weekend (' + satStr + '). The memo is read in 30 seconds on a phone.',
    '',
    'OPEN WINDOWS (key: when, where, weather):',
    wl.length ? wl.join('\n') : '(none: the weekend is spoken for)',
    '',
    'RULES',
    '• 1 to 3 ideas in all, at most 2 per window. Fewer is fine. None when there are no windows.',
    '• Each idea is IN THAT WINDOW’S PLACE. A window “at home” gets ideas near home, even if he is travelling earlier in the weekend or the trip is described above.',
    '• Each idea fits ITS window’s weather: outdoors when it is dry and mild, indoors when it rains, snows or is cold.',
    '• For both Ahmed and Victoria. From the SHARED INTEREST LEDGER, THINGS WE SAID WE’D LIKE TO DO ON A WEEKEND, or a real event in RAW LOCAL SEARCH RESULTS.',
    '• Never anything already on the weekend calendar or in the recent suggested-activities history.',
    '• A trip with a purpose (below) shapes the ideas for the days spent on it: its purpose first.',
    '• An idea from RAW LOCAL SEARCH RESULTS gives its number in "event". "bookBy" only when that result itself says tickets or booking are needed and by when (e.g. "Thu"); otherwise "".',
    '• "title": the place or event, specific (“Falls Church Farmers Market”, not “a market”). "why": at most 12 words: the time, how far, why it suits you (“8 AM–noon · 10 min away · you both like food markets”).',
    '• "nearby": an FYI list of at most 2 OTHER real, dated events happening this weekend where he will be, from RAW LOCAL SEARCH RESULTS (by number), not ones you picked as ideas. Only genuine single events with a day that falls on this weekend; never a listicle, a venue page or a guess. [] when nothing qualifies: that is normal. "when": day and time, plus cost or distance if the result says (“Sat 11 AM · free”).',
  ].concat(purposeLines && purposeLines.length ? [''].concat(purposeLines) : []).concat([
    '',
    'Return ONLY valid JSON, no preamble, no markdown fences:',
    '{',
    '  "windows": [{ "key": "one of the keys above", "ideas": [{ "title": "…", "why": "…", "event": 0, "bookBy": "" }] }],',
    '  "nearby": [{ "event": 1, "title": "…", "when": "…" }],',
    '  "activities": ["the exact name of each idea, for anti-repeat"],',
    '  "tripQuestions": ["Only when TRIP PURPOSE is given: at most 2 short questions the ideas needed answered. [] otherwise."]',
    '}',
  ]).join('\n');
}

/** Pure: the plain-text memo (email fallback and the calendar event's description). */
function wotText_(m) {
  var L = [m.subject.replace(/^📅\s*/, ''), m.dates + ' · ' + m.where];
  m.tiles.forEach(function(t) { L.push(t.day + ': ' + t.icon + ' ' + t.temp + ' · ' + t.sub); });
  if (m.sunset) L.push('Sunset ' + m.sunset);
  L.push('');
  if (m.windows.length) {
    L.push('YOUR OPEN TIME');
    m.windows.forEach(function(w) {
      L.push(w.wx.icon + ' ' + w.label + (w.city ? ' · ' + w.city : '') + (w.wx.text ? ' · ' + w.wx.text : ''));
      (m.ideas[w.key] || []).forEach(function(i, k) { L.push('   ' + (k ? 'or: ' : '') + i.title + (i.why ? ' — ' + i.why : '') + ' · ' + i.linkLabel + ': ' + i.link); });
    });
  } else L.push('The weekend is spoken for.');
  if (m.nearby.length) { L.push('', 'ALSO HAPPENING NEARBY'); m.nearby.forEach(function(n) { L.push(n.title + (n.when ? ' · ' + n.when : '') + ' · ' + n.link); }); }
  if (m.alreadyOn.length) { L.push('', 'ALREADY ON'); m.alreadyOn.forEach(function(x) { L.push(x); }); }
  if (m.miss.length) { L.push('', 'DON’T MISS'); m.miss.forEach(function(x) { L.push(x.icon + ' ' + x.text + ' · ' + x.action); }); }
  L.push('', 'VERA · Chief of Staff');
  return L.join('\n');
}

function wotEsc_(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

/** Pure: the HTML memo (Dec 31 look): a header band with the dates, where you'll be, both days' weather and sunset;
 *  bigger type; your open time, also happening nearby (only when there is something), already on, don't miss. */
function wotHtml_(m) {
  var INK = '#16202e', MUTE = '#5b6472', LINE = '#e5e7eb', ACC = '#1a56db', AMB = '#b45309', NAVY = '#0f1f44', GOLD = '#d4b35a';
  var BG = { '☀️': '#fff7e0', '🌦️': '#eef2f7', '☁️': '#f1f3f6', '🌧️': '#eef2f7', '⛈️': '#eef0f5', '❄️': '#e8f1fd', '🗓️': '#f5f5f5' };
  var e = wotEsc_, h = [];
  var h2 = function(t) { return '<div style="font-size:18px;font-weight:700;margin:20px 18px 10px;color:' + INK + '">' + t + '</div>'; };
  var a = function(href, t) { return '<a href="' + e(href) + '" style="color:' + ACC + ';font-weight:700;text-decoration:none">' + e(t) + ' →</a>'; };
  h.push('<div style="font-family:Inter,Arial,sans-serif;color:' + INK + ';max-width:560px;margin:0 auto;background:#ffffff">');
  // header
  h.push('<div style="background:' + NAVY + ';padding:18px 18px 16px;color:#ffffff">');
  h.push('<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="font-size:12px;font-weight:700;letter-spacing:.1em;color:' + GOLD + '">VERA · WEEKEND</td><td align="right" style="font-size:13px;color:#c9d4ee">' + e(m.dates) + '</td></tr></table>');
  h.push('<div style="font-size:22px;font-weight:700;line-height:1.25;margin:10px 0 12px">' + e(m.where) + '</div>');
  if (m.tiles.length) {
    h.push('<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>');
    m.tiles.forEach(function(t, i) {
      h.push((i ? '<td width="10"></td>' : '') + '<td valign="top" style="background:#1e2f5a;border-radius:10px;padding:10px 12px">' +
        '<div style="font-size:12px;color:#c9d4ee;font-weight:700;letter-spacing:.04em;text-transform:uppercase">' + e(t.day) + '</div>' +
        '<div style="font-size:24px;font-weight:700;color:#ffffff;margin:2px 0">' + t.icon + ' ' + e(t.temp) + '</div>' +
        '<div style="font-size:14px;color:#e3e9f7">' + e(t.sub) + '</div></td>');
    });
    h.push('</tr></table>');
  }
  if (m.sunset) h.push('<div style="font-size:13.5px;color:#c9d4ee;margin-top:10px">🌇 Sunset ' + e(m.sunset) + '</div>');
  h.push('</div>');
  // open time
  h.push(h2('Your open time'));
  if (m.windows.length) {
    m.windows.forEach(function(w) {
      h.push('<div style="margin:0 18px 12px;background:' + (BG[w.wx.icon] || '#f5f5f5') + ';border-radius:14px;padding:14px 16px 6px">');
      h.push('<div style="font-size:15px;font-weight:700;padding-bottom:8px">' + w.wx.icon + ' ' + e(w.label) + (w.city ? ' · ' + e(w.city) : '') + (w.wx.text ? ' · ' + e(w.wx.text) : '') + '</div>');
      var ideas = m.ideas[w.key] || [];
      if (!ideas.length) h.push('<div style="font-size:15px;color:' + MUTE + ';padding:6px 0 10px">Open. Nothing picked this time.</div>');
      ideas.forEach(function(i, k) {
        h.push('<div style="padding:12px 0;border-top:1px solid rgba(0,0,0,.06)"><div style="font-size:17px;font-weight:700;line-height:1.3">' + (k ? 'or: ' : '') + e(i.title) + '</div>' +
          (i.why ? '<div style="font-size:15px;color:' + MUTE + ';margin-top:3px;line-height:1.4">' + e(i.why) + '</div>' : '') +
          '<div style="margin-top:8px;font-size:15px">' + a(i.link, i.linkLabel) + '&nbsp;&nbsp;&nbsp;&nbsp;' + a(i.cal, '＋ Add to calendar').replace(' →</a>', '</a>') + '</div></div>');
      });
      h.push('</div>');
    });
  } else h.push('<div style="margin:0 18px;font-size:16px;color:' + MUTE + '">The weekend is spoken for.</div>');
  // nearby (only when there is something)
  if (m.nearby.length) {
    h.push(h2('Also happening nearby'));
    h.push('<div style="margin:0 18px">' + m.nearby.map(function(n) { return '<div style="font-size:15.5px;padding:9px 0;border-bottom:1px solid ' + LINE + ';line-height:1.4"><b>' + e(n.title) + '</b><br><span style="color:' + MUTE + ';font-size:14.5px">' + e(n.when) + '</span> ' + a(n.link, 'Details') + '</div>'; }).join('') + '</div>');
  }
  if (m.alreadyOn.length) {
    h.push(h2('Already on'));
    h.push('<div style="margin:0 18px">' + m.alreadyOn.map(function(x) { var sp = x.indexOf(' '); return '<div style="font-size:16px;padding:9px 0;border-bottom:1px solid ' + LINE + ';line-height:1.4"><b>' + e(x.slice(0, sp)) + '</b>&nbsp; ' + e(x.slice(sp + 1)) + '</div>'; }).join('') + '</div>');
  }
  if (m.miss.length) {
    h.push(h2('Don’t miss'));
    h.push('<div style="margin:0 18px">' + m.miss.map(function(x) { return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-bottom:1px solid ' + LINE + '"><tr><td style="font-size:16px;padding:11px 0;line-height:1.35">' + x.icon + ' ' + e(x.text) + '</td><td align="right" style="font-size:15px;font-weight:700;color:' + AMB + ';white-space:nowrap;padding-left:10px">' + e(x.action) + '</td></tr></table>'; }).join('') + '</div>');
  }
  h.push('<div style="margin-top:20px;padding:14px 18px;background:#f6f7f9;font-size:13px;color:' + MUTE + '">VERA · Chief of Staff</div></div>');
  return h.join('');
}

/** Pure: the two weather tiles: icon, temperature, and the place (or a word on the weather when home both days). */
function wotTiles_(weatherData, days) {
  return (days || []).map(function(d) {
    var w = weatherData && weatherData[d.key], p = w && w.parts ? w.parts.day : null; if (!p) return null;
    var sub = /^travel home/.test(d.travel || '') ? (d.city || 'away') + ' → home' : /^travel to/.test(d.travel || '') ? 'to ' + d.travel.replace(/^travel to /, '') : d.city ? d.city : wotWxText_(p).replace(/^-?\d+°, /, '');
    if (w.basis === 'home-fallback') sub = (sub ? sub + ' · ' : '') + 'home’s weather';
    return { day: d.name, icon: wotIcon_(p.cond, p.pop), temp: p.temp + '°', sub: sub };
  }).filter(Boolean);
}

/** Pure: put it together. g: { weatherData, days, events, rawEvents, aiResult, tasks, dates, favNames, todayIso, dow, homeCity, tz, sunset, datesLabel } */
function wotMemo_(g) {
  var evs = (g.events || []).filter(function(e) { return !/^\s*✦/.test(String(e.title || '')); });   // VERA's own events (workouts, office days) aren't plans
  var windows = wotWindows_(evs, g.days).map(function(w) { w.wx = wotWindowWx_(w, g.weatherData); return w; });
  var ideas = wotIdeas_(g.aiResult, windows, g.rawEvents, function(w) { return w.city || g.homeCity || ''; });
  var isoOf = {}; (g.days || []).forEach(function(d) { isoOf[d.key] = d.iso; });
  Object.keys(ideas).forEach(function(k) { var w = windows.filter(function(x) { return x.key === k; })[0];
    ideas[k].forEach(function(i) { i.cal = wotCalLink_(i.title, i.why, w, isoOf[w.day], g.tz); }); });
  var miss = wotDontMiss_(g.tasks, g.dates, g.favNames, g.todayIso, g.dow, g.extraMiss);
  var m = { windows: windows, ideas: ideas, nearby: wotNearby_(g.aiResult, g.rawEvents, ideas), alreadyOn: wotAlreadyOn_(evs, g.days), miss: miss,
    subject: wotSubject_(g.weatherData, miss, g.days, g.homeCity), where: wotWhere_(g.days || [], g.homeCity), tiles: wotTiles_(g.weatherData, g.days),
    sunset: g.sunset || '', dates: g.datesLabel || '' };
  m.text = wotText_(m); m.html = wotHtml_(m);
  m.activities = []; Object.keys(ideas).forEach(function(k) { ideas[k].forEach(function(i) { m.activities.push(i.title); }); });
  return m;
}

/** The weekend's days: date, name, city when away, and whether it's a travel day (leaving or coming home). */
function wotDays_(locationPlan, trips, satIso, sunIso) {
  var mk = function(key, name, iso, day) {
    var t = (trips || []).filter(function(x) { return x && !x.isExtendedFamily && x.startDate <= iso && x.endDate >= iso; })[0] || null;
    var city = day && day.away ? String(day.city || '').split(',')[0].trim() : '';
    var travel = '';
    if (t && t.endDate === iso) travel = 'travel home' + (city ? ' from ' + city : '');
    else if (t && t.startDate === iso) travel = 'travel to ' + (city || wotTripCity_(t.label) || t.label);
    return { key: key, name: name, iso: iso, city: city, travel: travel };
  };
  return [mk('sat', 'Saturday', satIso, locationPlan && locationPlan.sat), mk('sun', 'Sunday', sunIso, locationPlan && locationPlan.sun)];
}
