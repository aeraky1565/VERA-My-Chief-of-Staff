// ============================================================
// MorningEmail.js — the morning email's layout (#250, redesigned in #279)
// ============================================================
//
//   Subject: ☀️ Mon Dec 14 · Chicago day 2 · 2 things need you
//   [weather ticker; a 📍 city chip when you're away]
//   Good morning, Ahmed.  Day 2 of 21 in Chicago, back Sat, Jan 2. 2 things need you today.
//   NEEDS YOU TODAY        Due · 💳 AMEX Gold $310 and Sapphire $95 due today · Bills
//   ⚡ CLASHES & DECISIONS  Act today · Ally CD matures today … · Money      (only with entries)
//   📆 YOUR DAY             (the day plan, as before)
//   🗓️ YOUR WEEK (Mondays) / THIS WEEK (other days)
//                          🤝 Promises · …  ✅ Tasks · …  💳 Bills · Dominion Energy, Tue
//   HELD OVERNIGHT · ALSO  (as before)
//
// Each item appears in exactly one section. A section with nothing in it isn't printed at
// all: no heading, no "nothing here" line. Clashes and decisions are flags whose Key starts
// CLASH- or DECIDE- (#269 writes them); the section is wired now and shows when one exists.
//
// morningNudge gathers the facts; everything here is pure, so the layout is tested and
// previewed without sending anything.

var ME_FLAG_AREAS_ = [
  ['Clash', /^clashes$/i],
  ['Finances', /financ|budget|bill|tax|card|perk|coupon|contract|net worth|subscri|hsa|fsa|bank|purchase|money/i],
  ['Vehicles', /vehicle/i], ['Home', /chore|warrant|meal|pantry|hoa|home|kitchen|neighbo|guest/i],
  ['Travel', /travel|trip|aria|flight|pto/i], ['Health', /health|fitness|gym|family planning|prescri|medic|appoint/i],
  ['Career', /career|job/i], ['Projects', /project/i], ['People', /gift|important date|birthday|people|wish/i],
  ['Life', /experiment|pattern|monthly review|pacing|memory|summar|goal|habit|growth/i], ['System', /system|watchdog|agent|api/i]];

/** Pure: a flag's area from its Source, as the dashboard groups them. */
function meArea_(source) {
  for (var i = 0; i < ME_FLAG_AREAS_.length; i++) if (ME_FLAG_AREAS_[i][1].test(String(source || ''))) return ME_FLAG_AREAS_[i][0];
  return 'Other';
}
/** Pure: "Thu" for a date. */
function meWeekday_(d) { return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(d).getDay()]; }
/** Pure: "Tuesday, Nov 17". */
function meDateLabel_(d) {
  d = new Date(d);
  return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getDay()] + ', ' +
    ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()] + ' ' + d.getDate();
}
/** Pure: "Mon Dec 14" from "Monday, Dec 14". */
function meShortDate_(label) { return String(label || '').replace(/^(\w{3})\w*,\s*/, '$1 '); }
/** Pure: the subject line. lead: the day's top thing ("Chicago day 2", "leave for Chicago"), optional. */
function meSubject_(dateLabel, needCount, lead) {
  return '☀️ ' + meShortDate_(dateLabel) + (lead ? ' · ' + lead : '') + ' · ' +
    (needCount ? needCount + ' thing' + (needCount === 1 ? ' needs' : 's need') + ' you' : 'nothing needs you');
}
/** Pure: "a", "a and b", "a, b and c". */
function meList_(xs) {
  xs = (xs || []).filter(Boolean);
  return xs.length < 2 ? (xs[0] || '') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1];
}
/** A clash or decision flag: its Key starts CLASH- or DECIDE- (#269). */
var ME_CLASH_KEY_ = /^(CLASH|DECIDE|DECISION)[-_:]/i;
/** Pure: the chip for a clash or decision. Under 3 days away is Act today. */
function meClashChip_(x) { return x.days != null && x.days < 3 ? 'Act today' : (x.kind === 'clash' ? 'Clash' : 'Decide'); }

/**
 * Pure: the flags, sorted into the email's sections. rows: Flags rows (FLAG_HEADERS) already
 * filtered to active. A clash or decision (Key CLASH-/DECIDE-) within 7 days goes to Clashes &
 * decisions, and only there. Otherwise High flags and anything Due today lead (Needs you today);
 * a flag due in the next 7 days goes in This week; the rest are counted for a line under Also.
 * → {needs:[], clashes:[], week:[], more:n}
 */
function meFlagItems_(rows, todayIso) {
  var out = { needs: [], clashes: [], week: [], more: 0 };
  var t0 = new Date(todayIso + 'T12:00:00').getTime();
  (rows || []).forEach(function(r) {
    var text = String(r[3] || '').trim(); if (!text) return;
    var due = r[11] instanceof Date ? r[11].toISOString().slice(0, 10) : String(r[11] || '').slice(0, 10);
    var days = /^\d{4}-\d{2}-\d{2}$/.test(due) ? Math.round((new Date(due + 'T12:00:00').getTime() - t0) / 86400000) : null;
    var area = meArea_(r[2]);
    var key = String(r[9] || '');
    if (ME_CLASH_KEY_.test(key)) {
      if (days === null || days <= 7) out.clashes.push({ kind: /^CLASH/i.test(key) ? 'clash' : 'decide', text: text, area: area, days: days,
        when: days === null ? '' : days <= 0 ? 'today' : meWeekday_(due + 'T12:00:00') });
      else out.more++;
      return;
    }
    if (r[5] === 'High') out.needs.push({ chip: 'High', text: text, area: area });
    else if (days !== null && days <= 0) out.needs.push({ chip: days < 0 ? 'Overdue' : 'Due', text: text, area: area });
    else if (days !== null && days <= 7) out.week.push({ text: text, when: meWeekday_(due + 'T12:00:00'), area: area, days: days });
    else out.more++;
  });
  out.clashes.sort(function(a, b) { return (a.days == null ? 99 : a.days) - (b.days == null ? 99 : b.days); });
  return out;
}

/**
 * Pure: today's bills as ONE Needs-you line (counted once), in the place of the first.
 * A bill item: {kind:'bill', name, amount}. Everything else passes through.
 */
function meGroupNeeds_(needs) {
  var bills = (needs || []).filter(function(x) { return x.kind === 'bill'; });
  if (!bills.length) return (needs || []).slice();
  var named = bills.map(function(b) { return b.name + (b.amount ? ' ' + b.amount : ''); });
  var line = { chip: 'Due', area: 'Bills', text: bills.length === 1
    ? '💳 ' + bills[0].name + ' bill' + (bills[0].amount ? ', ' + bills[0].amount : '') + ', due today'
    : '💳 ' + meList_(named) + ' due today' };
  var out = [], put = false;
  needs.forEach(function(x) {
    if (x.kind !== 'bill') { out.push(x); return; }
    if (!put) { out.push(line); put = true; }
  });
  return out;
}

var ME_WEEK_GROUPS_ = [['promise', '🤝 Promises', 'Tasks'], ['task', '✅ Tasks', 'Tasks'], ['bill', '💳 Bills', 'Bills']];

/**
 * Pure: the week's items with promises, Tasks and bills each grouped into one line
 * ("💳 Bills · Dominion Energy $120, Tue · Claude, Thu"), soonest first inside it; the
 * grouped lines lead, then the other items soonest first. An item: {kind?, name?, amount?,
 * text, when, area, days}. A grouped line: {group, label, parts:[{name, when}], more, area, days}.
 */
function meGroupWeek_(week) {
  var byDays = function(a, b) { return (a.days == null ? 99 : a.days) - (b.days == null ? 99 : b.days); };
  var items = (week || []).slice().sort(byDays), out = [];
  var grouped = function(x) { return ME_WEEK_GROUPS_.some(function(g) { return g[0] === x.kind; }); };
  ME_WEEK_GROUPS_.forEach(function(g) {
    var xs = items.filter(function(x) { return x.kind === g[0]; });
    if (!xs.length) return;
    var parts = xs.map(function(x) { return { name: x.name + (x.amount ? ' ' + x.amount : ''), when: x.when || '' }; });
    out.push({ group: g[0], label: g[1], parts: parts.slice(0, 5), more: Math.max(0, parts.length - 5), area: g[2], days: xs[0].days });
  });
  return out.concat(items.filter(function(x) { return !grouped(x); }));
}

/** Pure: "Mon Dec 14 – Sun Dec 20" for the week starting on todayIso. */
function meWeekRange_(todayIso) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(todayIso || ''));
  if (!m) return '';
  var a = new Date(+m[1], +m[2] - 1, +m[3]), b = new Date(+m[1], +m[2] - 1, +m[3] + 6);
  var f = function(x) { return meShortDate_(meDateLabel_(x)); };
  return f(a) + ' – ' + f(b);
}

/** Pure: what waited for this email, split: pushed-but-held (quiet hours, the cap) vs. its home is the email. */
function meHeldSplit_(list) {
  var out = { overnight: [], also: [] };
  (list || []).forEach(function(x) { (x.why === 'quiet' || x.why === 'cap' ? out.overnight : out.also).push(x); });
  return out;
}

var ME_CHIP_ = { High: ['#fdecea', '#c62828'], Due: ['#fff4e0', '#b25e00'], Overdue: ['#fdecea', '#c62828'], 'Act today': ['#fdecea', '#c62828'], Budget: ['#fdecea', '#c62828'] };

/**
 * Pure: the email. d: {name, dateLabel, todayIso, weatherHtml, welcomeHtml, welcomeText,
 * needs:[{chip,text,area} | {kind:'bill',name,amount}], clashes:[{kind,text,area,days,when}],
 * dayPlanHtml, todayEvents:[{time,title}], week:[{text,when,area,days} | {kind,name,amount,when,days}],
 * overnight:[{label,text,at,why}], also:[{label,text}], moreFlags, ptoHtml, ptoText, staleHtml,
 * staleText, dashboardUrl, lead, tripLine, leaving:{city, back}}
 * → {subject, html, text}
 */
function meRender_(d) {
  var esc = function(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var head = function(t) { return '<p style="margin:26px 0 10px;font-size:11px;font-weight:700;color:#0d1b3e;letter-spacing:1px;text-transform:uppercase;">' + t + '</p>'; };
  var right = function(t) { return '<td style="padding:7px 0 7px 10px;border-top:1px solid #f0f0f5;font-size:12px;color:#8a93a6;text-align:right;white-space:nowrap;vertical-align:top;">' + (t ? esc(t) : '') + '</td>'; };
  var cell = 'padding:7px 0;border-top:1px solid #f0f0f5;font-size:14px;color:#333333;line-height:1.45;vertical-align:top;';
  // A chip or a time gets its own column, so a long item wraps beside it, not under it.
  var row = function(lead, body, tail) {
    return '<tr>' + (lead ? '<td style="' + cell + 'width:1%;white-space:nowrap;padding-right:10px;">' + lead + '</td>' : '') +
      '<td style="' + cell + '"' + (lead ? '' : ' colspan="2"') + '>' + body + '</td>' + right(tail) + '</tr>';
  };
  var table = function(rows) { return '<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">' + rows.join('') + '</table>'; };
  var chip = function(c) {
    var k = ME_CHIP_[c] || ['#eef1f7', '#3d4a66'];
    return '<span style="display:inline-block;min-width:52px;text-align:center;background:' + k[0] + ';color:' + k[1] + ';font-size:11px;font-weight:700;padding:2px 8px;border-radius:10px;white-space:nowrap;">' + esc(c) + '</span>';
  };
  // A deadline stands out: bold on a soft amber.
  var by = function(t) { return '<span style="background:#fff3d6;color:#8a5a00;font-weight:700;border-radius:3px;padding:0 3px;">' + esc(t) + '</span>'; };
  var needText = function(t) { var m = /^(.*?)(due today)$/.exec(String(t)); return m ? esc(m[1]) + by(m[2]) : esc(t); };
  var weekText = function(x) {
    if (x.group) return esc(x.label) + ' · ' + x.parts.map(function(p) { return esc(p.name) + (p.when ? ', <strong>' + esc(p.when) + '</strong>' : ''); }).join(' · ') + (x.more ? ' · and ' + x.more + ' more' : '');
    return esc(x.text) + (x.when ? ' <span style="color:#8a93a6;">· <strong>' + esc(x.when) + '</strong></span>' : '');
  };
  var weekPlain = function(x) {
    if (x.group) return x.label + ' · ' + x.parts.map(function(p) { return p.name + (p.when ? ', ' + p.when : ''); }).join(' · ') + (x.more ? ' · and ' + x.more + ' more' : '');
    return x.text + (x.when ? ' · ' + x.when : '');
  };
  var clashWhen = function(x) { return x.when ? (x.when === 'today' ? 'today' : 'by ' + x.when) : ''; };
  var needs = meGroupNeeds_(d.needs || []);
  var clashes = (d.clashes || []).slice();
  var week = meGroupWeek_(d.week || []);
  var overnight = d.overnight || [], also = (d.also || []).slice();
  if (d.moreFlags) also.push({ label: '🚩', text: d.moreFlags + ' more flag' + (d.moreFlags === 1 ? '' : 's') + ' on the Flags screen' });
  var actToday = clashes.filter(function(x) { return meClashChip_(x) === 'Act today'; }).length;
  var count = needs.length + actToday;
  var subject = meSubject_(d.dateLabel, count, d.lead || '');
  // Mondays, the week ahead (it replaced the Sunday email); other days, the rest of the week.
  var monday = d.todayIso ? new Date(d.todayIso + 'T12:00:00').getDay() === 1 : /^Mon/.test(String(d.dateLabel || ''));
  var weekTitle = monday ? '🗓️ Your week' + (d.todayIso ? ' · ' + meWeekRange_(d.todayIso) : '') : 'This week';
  var countLine = count ? count + ' thing' + (count === 1 ? ' needs' : 's need') + ' you today.' : 'Nothing needs you today.';

  var body = '<p style="margin:0 0 4px;font-size:17px;font-weight:600;color:#0d1b3e;">Good morning, ' + esc(d.name || 'Ahmed') + '.</p>' +
    '<p style="margin:0;font-size:15px;color:#555555;">' + (d.tripLine ? esc(d.tripLine) + ' ' : '') + countLine + '</p>';
  if (d.leaving && d.leaving.city) body += '<div style="margin:16px 0 0;padding:12px 14px;background:#f2f6ff;border-left:4px solid #0d1b3e;border-radius:6px;font-size:14px;color:#0d1b3e;"><strong>✈️ Leaving for ' + esc(d.leaving.city) + ' today</strong>' + (d.leaving.back ? '<br><span style="color:#5a6680;">Back ' + esc(d.leaving.back) + '. Away mode turns on as you leave.</span>' : '') + '</div>';
  // Ramadan mode (#302): the day, suhoor and iftar (the trip city's when away), tonight's iftar, Zakat.
  if (d.ramadan) {
    var rm = d.ramadan, rmRow = function(k, v, top) { return '<tr><td style="padding:6px 0;color:#555555;font-size:14px;' + (top ? 'border-top:1px solid #eeeeee;' : '') + '">' + esc(k) + '</td><td style="padding:6px 0;text-align:right;font-size:14px;font-weight:700;color:#1d2333;' + (top ? 'border-top:1px solid #eeeeee;' : '') + '">' + esc(v) + '</td></tr>'; };
    body += '<div style="margin:16px 0 0;padding:12px 14px;background:#f6f3ff;border-left:4px solid #6b5fb5;border-radius:6px;">' +
      '<p style="margin:0 0 6px;font-size:11px;font-weight:700;color:#6b5fb5;letter-spacing:1px;text-transform:uppercase;">🌙 Ramadan · day ' + rm.day + (rm.away ? ' · in ' + esc(rm.away) : '') + '</p>' +
      (rm.last ? '<p style="margin:0 0 6px;font-size:14px;color:#1d2333;">Eid is expected tomorrow (' + esc(rm.eidLabel) + '). Ramadan mode switches off after Eid.</p>' : '') +
      '<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">' + rmRow('Suhoor ends (Fajr)', rm.suhoor || '—', false) + rmRow('Iftar (Maghrib)', rm.iftar || '—', true) +
      (rm.meal ? rmRow('Iftar tonight', rm.meal, true) : '') + '</table>' +
      (rm.zakat ? '<p style="margin:8px 0 0;padding:7px 10px;background:#fbf3dc;border-radius:6px;font-size:13px;color:#7a5a00;">🤲 Zakat al-Fitr: ' + esc(rm.zakat) + '.</p>' : '') + '</div>';
  }
  // Voting (#305): early voting opening, the day before Election Day.
  if (d.voting && d.voting.length) d.voting.forEach(function(v) {
    body += '<div style="margin:16px 0 0;padding:10px 12px;background:#fdf2f3;border-left:4px solid #b22234;border-radius:6px;"><p style="margin:0;font-size:15px;font-weight:700;color:#1d2333;">' + esc(v.title) + '</p><p style="margin:4px 0 0;font-size:13.5px;color:#3a4258;">' + esc(v.detail) + '</p></div>';
  });
  if (d.welcomeHtml) body += '<p style="margin:16px 0 8px;font-size:15px;color:#555555;">Welcome home. Here’s what piled up.</p>' + d.welcomeHtml;
  if (needs.length) body += head('Needs you today') + table(needs.map(function(x) { return row(chip(x.chip), needText(x.text), x.area); }));
  if (clashes.length) body += head('⚡ Clashes &amp; decisions') + table(clashes.map(function(x) { return row(chip(meClashChip_(x)), esc(x.text) + (clashWhen(x) ? ' · ' + by(clashWhen(x)) : ''), x.area); }));
  if (d.dayPlanHtml) body += d.dayPlanHtml;
  else if ((d.todayEvents || []).length) body += head('📆 Today') + table(d.todayEvents.map(function(e) { return row('<span style="color:#8a93a6;font-size:13px;">' + esc(e.time) + '</span>', esc(e.title), ''); }));
  // Mondays: 3 priorities and the week at a glance (Ahead.js, #269), inside Your week.
  var pri = monday ? (d.priorities || []).slice(0, 3) : [], glance = monday ? String(d.glance || '') : '';
  if (week.length || pri.length || glance) {
    var wt = week.length ? table(week.map(function(x) { return row('', weekText(x), x.area); })) : '';
    var sub = function(t) { return '<p style="margin:14px 0 4px;font-size:11px;font-weight:700;color:#0d1b3e;letter-spacing:1px;text-transform:uppercase;">' + t + '</p>'; };
    var extra = (pri.length ? sub('3 priorities') + table(pri.map(function(p, i) { return row('<span style="color:#8a93a6;font-size:13px;">' + (i + 1) + '</span>', esc(p), ''); })) : '') +
      (glance ? sub('The week at a glance') + '<p style="margin:0;font-size:14px;color:#333333;">' + esc(glance) + '</p>' : '') +
      (pri.length && d.dashboardUrl ? '<p style="margin:8px 0 0;font-size:13px;"><a href="' + esc(d.dashboardUrl) + '" style="color:#1a56db;">Swap or block them in Ahead →</a></p>' : '');
    body += monday
      ? '<div style="margin:26px 0 0;padding:12px 14px 6px;background:#f3f6fd;border:1px solid #c9d6f2;border-radius:8px;"><p style="margin:0 0 6px;font-size:14px;font-weight:700;color:#0d1b3e;">' + esc(weekTitle) + '</p>' + wt + extra + '</div>'
      : head(weekTitle) + wt;
  }
  if (d.ptoHtml) body += d.ptoHtml;
  if (overnight.length) body += head('Held overnight') + table(overnight.map(function(x) {
    return row('', esc((x.label ? x.label + ' ' : '') + x.text) + ' <span style="color:#8a93a6;">(' + (x.why === 'cap' ? 'past today’s ' + 'push limit' : 'arrived in quiet hours') + ')</span>', x.at || '');
  }));
  if (also.length) body += head('Also') + table(also.map(function(x) { return row('', esc((x.label ? x.label + ' ' : '') + x.text), x.area || ''); }));
  if (d.staleHtml) body += d.staleHtml;
  if (d.dashboardUrl) body += '<p style="margin:28px 0 0;"><a href="' + esc(d.dashboardUrl) + '" style="display:inline-block;background:#0d1b3e;color:#c9a84c;font-size:14px;font-weight:700;letter-spacing:0.5px;padding:12px 26px;border-radius:6px;text-decoration:none;border:2px solid #c9a84c;">Open Needs you in VERA &rarr;</a></p>';
  body += '<p style="margin:22px 0 0;font-size:12px;color:#8a93a6;line-height:1.5;">Everything in this email stays quiet in Slack today. High flags found overnight lead the email; only a high flag raised during the day is pushed.</p>';

  var html = '<!DOCTYPE html><html><body style="margin:0;padding:0;background:#f0f0f5;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Arial,sans-serif;">' +
    '<table width="100%" cellpadding="0" cellspacing="0" style="background:#f0f0f5;padding:24px 0;"><tr><td align="center" style="padding:0 8px;">' +
    '<table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:10px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,0.10);">' +
    (d.logoTag ? '<tr><td style="padding:0;background:#0d1b3e;">' + d.logoTag + '</td></tr>'
      // The masthead, exactly as the email has always had it.
      : '<tr><td style="padding:24px 40px;background:#0d1b3e;text-align:center;"><span style="color:#ffffff;font-size:28px;font-weight:bold;letter-spacing:4px;">VERA</span><br><span style="color:#c9a84c;font-size:11px;letter-spacing:2px;">YOUR PERSONAL CHIEF OF STAFF</span></td></tr>') +
    (d.weatherHtml || '') +
    '<tr><td style="padding:28px 24px 26px;">' + body + '</td></tr>' +
    '<tr><td style="padding:14px 40px;background:#f7f7fa;border-top:1px solid #eeeeee;"><p style="margin:0;font-size:12px;color:#aaaaaa;text-align:center;">Sent by VERA &mdash; Virtual Executive &amp; Reminder Assistant</p></td></tr>' +
    '</table></td></tr></table></body></html>';

  var lines = ['Good morning, ' + (d.name || 'Ahmed') + '.', (d.tripLine ? d.tripLine + ' ' : '') + countLine];
  if (d.leaving && d.leaving.city) lines.push('', '✈️ Leaving for ' + d.leaving.city + ' today' + (d.leaving.back ? ' · back ' + d.leaving.back : ''));
  if (d.voting && d.voting.length) d.voting.forEach(function(v) { lines.push('', v.title, '  ' + v.detail); });
  if (d.ramadan) {
    lines.push('', '🌙 RAMADAN · DAY ' + d.ramadan.day + (d.ramadan.away ? ' · IN ' + String(d.ramadan.away).toUpperCase() : ''),
      '  Suhoor ends ' + (d.ramadan.suhoor || '—') + ' · Iftar ' + (d.ramadan.iftar || '—') + (d.ramadan.meal ? ' · ' + d.ramadan.meal : ''));
    if (d.ramadan.zakat) lines.push('  🤲 Zakat al-Fitr: ' + d.ramadan.zakat + '.');
  }
  if (d.welcomeText) lines.push('', d.welcomeText);
  var sect = function(t, items, fmt) { if (items.length) { lines.push('', t.toUpperCase()); items.forEach(function(x) { lines.push('  ' + fmt(x)); }); } };
  sect('Needs you today', needs, function(x) { return x.chip + ' · ' + x.text + (x.area ? ' · ' + x.area : ''); });
  sect('⚡ Clashes & decisions', clashes, function(x) { return meClashChip_(x) + ' · ' + x.text + (clashWhen(x) ? ' · ' + clashWhen(x) : '') + (x.area ? ' · ' + x.area : ''); });
  sect('Today', d.dayPlanHtml ? [] : (d.todayEvents || []), function(e) { return e.time + '  ' + e.title; });
  sect(weekTitle, week, function(x) { return weekPlain(x) + (x.area ? ' · ' + x.area : ''); });
  if (pri.length) { lines.push('', '3 PRIORITIES'); pri.forEach(function(p, i) { lines.push('  ' + (i + 1) + '. ' + p); }); }
  if (glance) lines.push('', 'THE WEEK AT A GLANCE', '  ' + glance);
  if (d.ptoText) lines.push('', d.ptoText);
  sect('Held overnight', overnight, function(x) { return (x.label ? x.label + ' ' : '') + x.text + (x.at ? ' · ' + x.at : ''); });
  sect('Also', also, function(x) { return (x.label ? x.label + ' ' : '') + x.text; });
  if (d.staleText) lines.push(d.staleText);
  if (d.dashboardUrl) lines.push('', 'Open VERA: ' + d.dashboardUrl);
  lines.push('', '— VERA');
  return { subject: subject, html: html, text: lines.join('\n') };
}

/** Pure: nothing in any section, so no email this morning. Today's calendar alone doesn't count. */
function meIsEmpty_(d) {
  d = d || {};
  return !(d.needs || []).length && !(d.clashes || []).length && !(d.week || []).length && !d.dayPlanHtml && !(d.overnight || []).length &&
    !(d.also || []).length && !d.moreFlags && !d.ptoHtml && !d.welcomeHtml;
}

/** Pure: a home chore Task (trash nights, upkeep): it pauses while you're away. */
function meIsHomeChore_(t) { return /VERA home (trash|upkeep):/.test(String((t && t.notes) || '')); }

/**
 * Pure: where you are today, from the trips. trips: getUpcomingTravel_ entries {label,
 * startDate, endDate, isExtendedFamily}; city: the stay's "City, ST" when known.
 * → null, or {label, city, start, end, day, of, leaving, back} — day N of M counted from the
 * trip's real first day, so every email agrees.
 */
function meTripToday_(trips, todayIso, city) {
  var t = (trips || []).filter(function(x) { return x && !x.isExtendedFamily && x.startDate <= todayIso && x.endDate >= todayIso; })[0];
  if (!t) return null;
  var days = function(a, b) { return Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86400000); };
  // "Christmas in Chicago Trip" → Chicago: the place you'd name. Else the stay's town, else the trip's name.
  var named = /\bin ([A-Z][A-Za-z.' -]*?)(?:\s+(?:Trip|Vacation|Visit|Getaway))?$/.exec(String(t.label || ''));
  var where = (named && named[1].trim()) || String(city || '').split(',')[0].trim() || String(t.label || '').replace(/^(vacation|trip|holiday|travel)\s*[:\-]\s*/i, '');
  return { label: t.label, city: where, start: t.startDate, end: t.endDate, day: days(t.startDate, todayIso) + 1, of: days(t.startDate, t.endDate) + 1,
           leaving: t.startDate === todayIso, back: meDateLabel_(new Date(+t.endDate.slice(0, 4), +t.endDate.slice(5, 7) - 1, +t.endDate.slice(8, 10))) };
}
