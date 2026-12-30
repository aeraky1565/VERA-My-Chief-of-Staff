// ============================================================
// VERA — WeekendOpenTime.js
// The weekend memo, rethought (Dec 30): open time first. Sent to Ahmed, planned for both of
// you, read in about 30 seconds on a phone:
//   1. Your open time: each free window (Saturday morning, Sunday afternoon…) with its own
//      weather and one or two ideas that fit it, from your interests, the things you said you'd
//      like to do on a weekend, and real local events, each with a link (and "book by" only when
//      the event's own page says so).
//   2. Already on: one line.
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
  return p ? { icon: wotIcon_(p.cond, p.pop), text: wotWxText_(p), part: p } : { icon: '🗓️', text: '', part: null };
}

/** Pure: "Sat 7 PM dinner with the Lees" for the timed weekend events (at most 3), plus travel days. */
function wotAlreadyOn_(events, days) {
  var lines = [];
  (days || []).forEach(function(d) { if (d.travel) lines.push(d.name.slice(0, 3) + ' ' + d.travel); });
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
 * Pure: Don't miss. tasks: getOpenTasks() ({task, dueDate, daysUntilDue}); dates: [{person, label,
 * daysAway, date}]; favNames; dow(iso) → "Tue". Tasks due in 0–7 days and favorites' birthdays in
 * 0–10 days, soonest first, at most 3, one line each with what to do.
 */
function wotDontMiss_(tasks, dates, favNames, todayIso, dow, extra) {
  var out = (extra || []).slice(), seen = {};
  (tasks || []).forEach(function(t) {
    var n = Number(t.daysUntilDue); if (!t.dueDate || isNaN(n) || n < 0 || n > 7) return;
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

/** Pure: the subject: the weekend's weather shape, and the first thing not to miss. */
function wotSubject_(weatherData, miss, awayCity) {
  var word = function(d) { if (!d || !d.parts || !d.parts.day) return ''; var p = d.parts.day, c = String(p.cond || '').toLowerCase();
    return /thunder/.test(c) ? 'Stormy' : /snow/.test(c) ? 'Snowy' : (/rain|drizzle/.test(c) || p.pop >= 50) ? 'Rainy' : /cloud/.test(c) ? 'Cloudy' : 'Sunny'; };
  var s = word(weatherData && weatherData.sat), u = word(weatherData && weatherData.sun);
  var shape = s && u ? (s === u ? s + ' weekend' : s + ' Saturday, ' + u.toLowerCase() + ' Sunday') : s ? s + ' Saturday' : u ? u + ' Sunday' : 'Your weekend';
  if (awayCity) shape += ' in ' + awayCity;
  var first = miss && miss[0] ? ' · ' + miss[0].text.replace(/ · .*$/, '') + (miss[0].icon === '🎂' ? ' ' + miss[0].text.split(' · ')[1] : '') : '';
  return '📅 ' + shape + first;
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
        linkLabel: book ? 'Book by ' + book : ev ? 'Details' : 'Map' });
      total++;
    });
  });
  return out;
}

/** The AI's task for the open-time memo (replaces the prose instructions). */
function wotPromptTask_(windows, weatherData, purposeLines, satStr) {
  var wl = windows.map(function(w) { var x = wotWindowWx_(w, weatherData); return '- ' + w.key + ': ' + w.label + (w.city ? ' in ' + w.city : '') + (x.text ? ' · ' + x.text : ''); });
  return [
    'Pick ideas for the OPEN TIME in this weekend (' + satStr + '). The memo is read in 30 seconds on a phone.',
    '',
    'OPEN WINDOWS (key: when, where, weather):',
    wl.length ? wl.join('\n') : '(none: the weekend is spoken for)',
    '',
    'RULES',
    '• 1 to 3 ideas in all, at most 2 per window. Fewer is fine. None when there are no windows.',
    '• Each idea fits ITS window’s weather: outdoors when it is dry and mild, indoors when it rains, snows or is cold.',
    '• For both Ahmed and Victoria. From the SHARED INTEREST LEDGER, THINGS WE SAID WE’D LIKE TO DO ON A WEEKEND, or a real event in RAW LOCAL SEARCH RESULTS.',
    '• Never anything already on the weekend calendar or in the recent suggested-activities history.',
    '• Away: only things where he will be. A trip with a purpose (below) shapes the ideas: its purpose first.',
    '• An idea from RAW LOCAL SEARCH RESULTS gives its number in "event". "bookBy" only when that result itself says tickets or booking are needed and by when (e.g. "Thu"); otherwise "".',
    '• "title": the place or event, specific (“Falls Church Farmers Market”, not “a market”). "why": at most 12 words: the time, how far, why it suits you (“8 AM–noon · 10 min away · you both like food markets”).',
  ].concat(purposeLines && purposeLines.length ? [''].concat(purposeLines) : []).concat([
    '',
    'Return ONLY valid JSON, no preamble, no markdown fences:',
    '{',
    '  "windows": [{ "key": "one of the keys above", "ideas": [{ "title": "…", "why": "…", "event": 0, "bookBy": "" }] }],',
    '  "activities": ["the exact name of each idea, for anti-repeat"],',
    '  "tripQuestions": ["Only when TRIP PURPOSE is given: at most 2 short questions the ideas needed answered. [] otherwise."]',
    '}',
  ]).join('\n');
}

/** Pure: the plain-text memo (email fallback and the calendar event's description). */
function wotText_(m) {
  var L = [m.subject.replace(/^📅\s*/, ''), ''];
  if (m.windows.length) {
    L.push('YOUR OPEN TIME');
    m.windows.forEach(function(w) {
      L.push(w.wx.icon + ' ' + w.label + (w.city ? ' · ' + w.city : '') + (w.wx.text ? ' · ' + w.wx.text : ''));
      (m.ideas[w.key] || []).forEach(function(i, k) { L.push('   ' + (k ? 'or: ' : '') + i.title + (i.why ? ' — ' + i.why : '') + ' · ' + i.linkLabel + ': ' + i.link); });
    });
  } else L.push('The weekend is spoken for.');
  if (m.alreadyOn.length) L.push('', 'Already on: ' + m.alreadyOn.join(' · ') + '.');
  if (m.miss.length) { L.push('', 'DON’T MISS'); m.miss.forEach(function(x) { L.push(x.icon + ' ' + x.text + ' · ' + x.action); }); }
  L.push('', 'VERA · Chief of Staff');
  return L.join('\n');
}

function wotEsc_(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

/** Pure: the HTML memo. */
function wotHtml_(m) {
  var INK = '#1f2733', MUTE = '#6b7280', LINE = '#e5e7eb', ACC = '#1a56db', AMB = '#b45309';
  var BG = { '☀️': '#fff7e0', '🌦️': '#eef2f7', '☁️': '#f1f3f6', '🌧️': '#eef2f7', '⛈️': '#eef0f5', '❄️': '#e8f1fd', '🗓️': '#f5f5f5' };
  var lab = function(t) { return '<div style="font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:' + MUTE + ';margin:4px 0 6px">' + t + '</div>'; };
  var h = ['<div style="font-family:Inter,Arial,sans-serif;color:' + INK + ';max-width:520px;margin:0 auto;padding:4px 2px">'];
  if (m.windows.length) {
    h.push(lab('Your open time'));
    m.windows.forEach(function(w) {
      h.push('<div style="background:' + (BG[w.wx.icon] || '#f5f5f5') + ';border-radius:10px;padding:10px 12px;margin:0 0 10px">');
      h.push('<div style="font-size:13px;font-weight:700;margin-bottom:6px">' + w.wx.icon + ' ' + wotEsc_(w.label) + (w.city ? ' · ' + wotEsc_(w.city) : '') + (w.wx.text ? ' · ' + wotEsc_(w.wx.text) : '') + '</div>');
      var ideas = m.ideas[w.key] || [];
      if (!ideas.length) h.push('<div style="font-size:13.5px;color:' + MUTE + '">Open. Nothing picked this time.</div>');
      ideas.forEach(function(i, k) {
        h.push('<div style="margin:' + (k ? '8px' : '0') + ' 0 0;font-size:14px;line-height:1.4"><b>' + (k ? 'or: ' : '') + wotEsc_(i.title) + '</b>' +
          (i.why ? '<br><span style="color:' + MUTE + ';font-size:13px">' + wotEsc_(i.why) + '</span>' : '') +
          '<br><a href="' + wotEsc_(i.link) + '" style="color:' + ACC + ';font-weight:600;text-decoration:none;font-size:13px">' + wotEsc_(i.linkLabel) + ' →</a></div>');
      });
      h.push('</div>');
    });
  } else h.push('<div style="font-size:14px;color:' + MUTE + ';margin:6px 0 10px">The weekend is spoken for.</div>');
  if (m.alreadyOn.length) h.push('<div style="font-size:13.5px;color:' + MUTE + ';margin:2px 0 10px">Already on: ' + wotEsc_(m.alreadyOn.join(' · ')) + '.</div>');
  if (m.miss.length) {
    h.push(lab('Don’t miss'));
    m.miss.forEach(function(x) { h.push('<div style="display:flex;justify-content:space-between;gap:8px;font-size:13.5px;padding:3px 0;border-top:1px solid ' + LINE + '"><span>' + x.icon + ' ' + wotEsc_(x.text) + '</span><span style="color:' + AMB + ';white-space:nowrap">' + wotEsc_(x.action) + '</span></div>'); });
  }
  h.push('<div style="font-size:11px;color:' + MUTE + ';margin-top:14px">VERA · Chief of Staff</div></div>');
  return h.join('');
}

/** Pure: put it together. g: { weatherData, days, events, rawEvents, aiResult, tasks, dates, favNames, todayIso, dow, awayCity } */
function wotMemo_(g) {
  var windows = wotWindows_(g.events, g.days).map(function(w) { w.wx = wotWindowWx_(w, g.weatherData); return w; });
  var ideas = wotIdeas_(g.aiResult, windows, g.rawEvents, function(w) { return w.city || g.homeCity || ''; });
  var miss = wotDontMiss_(g.tasks, g.dates, g.favNames, g.todayIso, g.dow, g.extraMiss);
  var m = { windows: windows, ideas: ideas, alreadyOn: wotAlreadyOn_(g.events, g.days), miss: miss, subject: wotSubject_(g.weatherData, miss, g.awayCity) };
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
