/**
 * CareerOs.js — VERA's side of the Career OS (issue #308).
 *
 * The Career OS is a Claude Project on a Drive folder (Settings › Linked files › Career OS
 * folder). VERA stays the source of career facts and links to it in three ways:
 *
 *   1. Career snapshot: a Markdown file career-os/inputs/vera-snapshot.md in that folder,
 *      rewritten every Saturday night (and on "Write snapshot now" in Career › Exchange).
 *   2. Outbox: each session appends a block to career-os/outbox/outbox.md:
 *        CAREER-OS v1 | YYYY-MM-DD
 *        {"items":[{"id":"","kind":"win|ladder|network|intent", ...}]}
 *      VERA reads it nightly and lists each item in Career › Exchange to accept or decline.
 *      VERA never writes the Outbox, and nothing reaches VERA's tabs without a tap.
 *   3. Map: the Career OS keeps career-os/outbox/map.md (one CAREER-MAP v1 block, rewritten monthly):
 *      roles from my profile, the industry and the market. VERA reads it nightly and draws them on the
 *      career map as advice (no Accept); "+ Add to ladder" makes one a rung.
 *   4. A weekend memo line when a Sunday session is due.
 *
 * Decisions are kept in Career State ('os_decisions') and go back out in the next snapshot,
 * so Claude doesn't propose the same item twice.
 */

var COS_SNAPSHOT_TITLE_ = 'VERA Career snapshot';
var COS_DIR_            = 'career-os';           // the Career OS folder structure, inside the linked folder
var COS_SNAPSHOT_PATH_  = ['inputs', 'vera-snapshot.md'];
var COS_OUTBOX_PATH_    = ['outbox', 'outbox.md'];
var COS_MAP_PATH_       = ['outbox', 'map.md'];    // CAREER-MAP v1: the Career OS's stations for VERA's career map
var COS_MAP_MAX_        = 30;
var COS_KINDS_          = ['win', 'ladder', 'network', 'intent', 'criterion', 'grade'];
var COS_DUE_DAYS_       = 12;   // a session is due 12+ days after the last Outbox block
var COS_TITLES_DAYS_    = 90;    // the snapshot's jobs-by-title section looks back this far
var COS_TITLES_MAX_     = 15;    // titles listed per track in that section
var COS_DECISIONS_MAX_  = 100;   // kept in one Career State cell (50,000 characters)

// ---- pure ----------------------------------------------------------------------------

/** Pure: a Drive folder id from a link (…/folders/ID) or a bare id. */
function cosFolderIdFrom_(v) {
  var t = String(v == null ? '' : v).trim(), m = t.match(/\/folders\/([A-Za-z0-9_-]{20,})/) || t.match(/[?&]id=([A-Za-z0-9_-]{20,})/);
  return m ? m[1] : /^[A-Za-z0-9_-]{20,}$/.test(t) ? t : '';
}

/** Pure: one Outbox item, checked and trimmed. → {item} | {error} */
function cosCleanItem_(x, fallbackId) {
  var s = function(v, n) { return String(v == null ? '' : v).trim().slice(0, n || 300); };
  if (!x || typeof x !== 'object') return { error: 'not an object' };
  var kind = s(x.kind, 20).toLowerCase();
  if (COS_KINDS_.indexOf(kind) === -1) return { error: 'unknown kind "' + s(x.kind, 20) + '"' };
  var it = { id: s(x.id, 60) || fallbackId, kind: kind };
  if (kind === 'win') {
    it.statement = s(x.statement); it.scale = s(x.scale, 200); it.criterion = s(x.criterion, 100); it.month = s(x.month, 7);
    if (!it.statement) return { error: 'a win needs a statement' };
    if (it.month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(it.month)) it.month = '';
  } else if (kind === 'ladder') {
    it.title = s(x.title, 120); it.track = s(x.track, 10); it.level = s(x.level, 60); it.moveType = s(x.moveType, 20); it.payTarget = s(x.payTarget, 100);
    if (!it.title) return { error: 'a ladder step needs a title' };
    if (it.track && carTrackIds_().indexOf(it.track) === -1) it.track = '';
    if (it.moveType && CAR_MOVE_TYPES_.indexOf(it.moveType) === -1) it.moveType = '';
  } else if (kind === 'network') {
    it.name = s(x.name, 80); it.nextIntent = s(x.nextIntent, 200); it.track = s(x.track, 10);
    if (!it.name || !it.nextIntent) return { error: 'a network touch needs a name and a next intent' };
    if (it.track && carTrackIds_().indexOf(it.track) === -1) it.track = '';
  } else if (kind === 'criterion') {
    it.action = s(x.action, 10).toLowerCase(); it.name = s(x.name, 100); it.group = s(x.group || x.track, 10); it.meaning = s(x.meaning, 200);
    it.newName = s(x.newName, 100); it.why = s(x.why, 600);
    if (['add', 'retire', 'reword'].indexOf(it.action) === -1) return { error: 'a criterion change needs an action: add, retire or reword' };
    if (!it.name) return { error: 'a criterion change needs the criterion’s name' };
    if (it.action === 'add' && carGroups_().indexOf(it.group) === -1) return { error: 'a new criterion needs a group: core, fpa, pmo, tx or bp' };
    if (it.action === 'reword' && !it.newName && !it.meaning) return { error: 'a reword needs a new name or meaning' };
  } else if (kind === 'grade') {
    it.criterion = s(x.criterion, 100); it.to = s(x.to, 10).toLowerCase(); it.evidence = s(x.evidence, 600); it.why = s(x.why, 600);
    if (!it.criterion) return { error: 'a grade change needs the criterion' };
    if (CAR_STATUSES_.indexOf(it.to) === -1) return { error: 'a grade change needs "to": proven, partial or gap' };
  } else {
    it.text = s(x.text, 300); it.track = s(x.track, 10);
    if (!it.text) return { error: 'an intent needs text' };
    if (it.track && carTrackIds_().indexOf(it.track) === -1) it.track = '';
  }
  return { item: it };
}

/**
 * Pure: the Outbox doc's text → its blocks. A block starts at a "CAREER-OS v1 | YYYY-MM-DD" line and
 * runs to the next one. → {blocks: [{date, items}], errors: [text]} (newest block last, as written).
 */
function cosParseOutbox_(text) {
  var lines = String(text || '').replace(/\r/g, '').split('\n'), starts = [];
  lines.forEach(function(l, i) { if (/^\s*CAREER-OS\s+v\d+\s*\|/.test(l)) starts.push(i); });
  var out = { blocks: [], errors: [] }, seen = {};
  starts.forEach(function(st, n) {
    var chunk = lines.slice(st, n + 1 < starts.length ? starts[n + 1] : lines.length).join('\n');
    var h = carParseHeader_(chunk);
    if (!h || h.name !== CAR_PAYLOADS_.careerOs) { out.errors.push('A block’s first line isn’t "CAREER-OS v1 | YYYY-MM-DD".'); return; }
    if (h.version !== 1) { out.errors.push('CAREER-OS v' + h.version + ' isn’t supported; VERA reads v1.'); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(h.period)) { out.errors.push('The block dated "' + h.period + '" needs a YYYY-MM-DD date.'); return; }
    var j = carParseJsonBody_(h);
    if (j.error) { out.errors.push(h.period + ': ' + j.error); return; }
    var items = [];
    (Array.isArray(j.data.items) ? j.data.items : []).forEach(function(x, i) {
      var c = cosCleanItem_(x, h.period + '-' + (i + 1));
      if (c.error) { out.errors.push(h.period + ' item ' + (i + 1) + ': ' + c.error); return; }
      if (seen[c.item.id]) return;   // the same id twice: the first one counts
      seen[c.item.id] = true;
      c.item.date = h.period;
      items.push(c.item);
    });
    out.blocks.push({ date: h.period, items: items });
  });
  return out;
}

/** Pure: items not yet decided, oldest first. */
/** Pure: one map station, checked and trimmed. → {station} | {error} */
function cosCleanStation_(x, fallbackId) {
  var s = function(v, n) { return String(v == null ? '' : v).trim().slice(0, n || 120); };
  if (!x || typeof x !== 'object') return { error: 'not an object' };
  var st = { id: s(x.id, 60) || fallbackId, track: s(x.track, 10), title: s(x.title, 120) };
  if (!st.title) return { error: 'a station needs a title' };
  if (carTrackIds_().indexOf(st.track) === -1) return { error: '"' + st.title + '" needs a track (fpa, pmo, tx or bp)' };
  st.level = s(x.level, 60) || carLevelOf_({ title: st.title });
  st.move = ['internal', 'external'].indexOf(s(x.move, 10)) !== -1 ? s(x.move, 10) : 'external';
  st.stretch = x.stretch === true;
  st.industry = s(x.industry, 60);
  var num = function(v) { var n = typeof v === 'number' ? v : (carParseRange_(v) || [null])[0]; return n && n >= 1000 ? Math.round(n) : null; };
  st.payLo = num(x.payLo); st.payHi = num(x.payHi);
  if (st.payLo && !st.payHi) st.payHi = st.payLo;
  if (st.payHi && !st.payLo) st.payLo = st.payHi;
  st.criteria = (Array.isArray(x.criteria) ? x.criteria : []).map(function(c) { return s(c, 40); }).filter(String).slice(0, 12);
  st.payBasis = s(x.payBasis, 200);
  st.rubric = (Array.isArray(x.rubric) ? x.rubric : []).slice(0, 8).map(function(r) {
    r = r || {};
    var g = s(r.grade, 10).toLowerCase();
    return { name: s(r.name, 100), from: s(r.from, 100), grade: CAR_STATUSES_.indexOf(g) !== -1 ? g : '', note: s(r.note, 160) };
  }).filter(function(r) { return r.name; });
  st.why = s(x.why, 300);
  return { station: st };
}

/** Pure: map.md's text → the newest CAREER-MAP v1 block. → {date, stations, errors} */
function cosParseMap_(text) {
  var lines = String(text || '').replace(/\r/g, '').split('\n'), starts = [];
  lines.forEach(function(l, i) { if (/^\s*CAREER-MAP\s+v\d+\s*\|/.test(l)) starts.push(i); });
  var out = { date: '', stations: [], errors: [] };
  if (!starts.length) return out;
  var st = starts[starts.length - 1];
  var h = carParseHeader_(lines.slice(st).join('\n'));
  if (!h || h.name !== 'CAREER-MAP') { out.errors.push('The block’s first line isn’t "CAREER-MAP v1 | YYYY-MM-DD".'); return out; }
  if (h.version !== 1) { out.errors.push('CAREER-MAP v' + h.version + ' isn’t supported; VERA reads v1.'); return out; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(h.period)) { out.errors.push('The map dated "' + h.period + '" needs a YYYY-MM-DD date.'); return out; }
  var j = carParseJsonBody_(h);
  if (j.error) { out.errors.push(j.error); return out; }
  out.date = h.period;
  var f = j.data.focus;
  if (f && typeof f === 'object') {
    var t = function(v, n) { return String(v == null ? '' : v).trim().slice(0, n); };
    out.focus = { month: t(f.month, 7), items: (Array.isArray(f.items) ? f.items : []).slice(0, 5).map(function(x) { x = x || {}; return { trend: t(x.trend, 200), chase: t(x.chase, 200), evidence: t(x.evidence, 400) }; }).filter(function(x) { return x.trend; }),
                  sources: (Array.isArray(f.sources) ? f.sources : []).slice(0, 10).map(function(x) { x = x || {}; return { name: t(x.name, 100), url: /^https?:\/\//.test(t(x.url, 300)) ? t(x.url, 300) : '' }; }).filter(function(x) { return x.name; }) };
    if (!out.focus.items.length) delete out.focus;
  }
  var seen = {};
  (Array.isArray(j.data.stations) ? j.data.stations : []).forEach(function(x, i) {
    if (out.stations.length >= COS_MAP_MAX_) return;
    var c = cosCleanStation_(x, 'os-' + (i + 1));
    if (c.error) { out.errors.push('station ' + (i + 1) + ': ' + c.error); return; }
    var key = c.station.track + '|' + c.station.title.toLowerCase();
    if (seen[key]) return;
    seen[key] = true;
    out.stations.push(c.station);
  });
  return out;
}

function cosPending_(blocks, decisions) {
  var done = {};
  (decisions || []).forEach(function(d) { done[d.id] = true; });
  var out = [];
  (blocks || []).forEach(function(b) { b.items.forEach(function(it) { if (!done[it.id]) out.push(it); }); });
  return out;
}

/** Pure: one line describing an item, for Exchange and the log. */
function cosItemText_(it) {
  if (it.kind === 'win') return it.statement + (it.scale ? ' | ' + it.scale : '');
  if (it.kind === 'ladder') return it.title + (it.track ? ' · ' + carTrackName_(it.track) : '') + (it.moveType ? ' · ' + it.moveType : '');
  if (it.kind === 'network') return it.name + ': ' + it.nextIntent;
  if (it.kind === 'criterion') return (it.action === 'add' ? 'Add “' + it.name + '”' + (it.group ? ' to ' + (it.group === 'core' ? 'the shared core' : carTrackName_(it.group)) : '') + (it.meaning ? ': ' + it.meaning : '')
                                    : it.action === 'retire' ? 'Retire “' + it.name + '”'
                                    : 'Reword “' + it.name + '”' + (it.newName ? ' as “' + it.newName + '”' : '') + (it.meaning ? ': ' + it.meaning : '')) + (it.why ? ' | Why: ' + it.why : '');
  if (it.kind === 'grade') return it.criterion + ' → ' + it.to + (it.evidence ? ' | Evidence: ' + it.evidence : '') + (it.why ? ' | ' + it.why : '');
  return (it.track ? carTrackName_(it.track) + ': ' : '') + it.text;
}

function cosDays_(fromIso, toIso) { return Math.round((new Date(toIso + 'T12:00:00') - new Date(fromIso + 'T12:00:00')) / 86400000); }

/**
 * Pure: the weekend memo line, or ''. Due when the last Outbox block is COS_DUE_DAYS_+ days before
 * the Sunday, or there is none yet. "+ ideas" when that Sunday is the month's first;
 * "+ strategy" in the last 14 days of a quarter.
 */
function cosMemoLine_(sundayIso, lastBlockIso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(sundayIso || ''))) return '';
  if (lastBlockIso && cosDays_(lastBlockIso, sundayIso) < COS_DUE_DAYS_) return '';
  var d = new Date(sundayIso + 'T12:00:00'), adds = ['fortnight review'];
  if (d.getDate() <= 7) adds.push('ideas');
  var qEnd = new Date(d.getFullYear(), Math.floor(d.getMonth() / 3) * 3 + 3, 0, 12);
  if ((qEnd - d) / 86400000 < 14) adds.push('strategy');
  return 'Career: Sunday session due (' + adds.join(' + ') + ').';
}

/** Pure: '$165k' from 165000. */
function cosK_(n) { return '$' + Math.round(n / 1000) + 'k'; }

/**
 * Pure: TESS's jobs grouped by track and title, for the Career map's outside stations.
 * One line per title: how many were found, the pay range seen across them, and how far they got.
 * Most-found titles first, at most COS_TITLES_MAX_ per track.
 */
function cosJobsByTitle_(rows) {
  var byTrack = {};
  carTitleGroups_(rows).forEach(function(g) { (byTrack[g.track] = byTrack[g.track] || []).push(g); });
  var lines = [];
  Object.keys(byTrack).sort().forEach(function(t) {
    var name = carTrackName_(t) || (t === 'both' ? 'FP&A and PMO' : 'Track not set');
    var gs = byTrack[t].slice().sort(function(a, b) { return b.n - a.n; });
    gs.slice(0, COS_TITLES_MAX_).forEach(function(g) {
      var bits = [g.n + ' found'];
      if (g.lo !== null) bits.push(g.lo === g.hi ? cosK_(g.lo) : cosK_(g.lo) + '–' + cosK_(g.hi));
      if (g.saved) bits.push(g.saved + ' saved');
      if (g.applied) bits.push(g.applied + ' applied');
      lines.push(name + ' · ' + g.title + ': ' + bits.join(', '));
    });
    if (gs.length > COS_TITLES_MAX_) lines.push(name + ': ' + (gs.length - COS_TITLES_MAX_) + ' more titles not listed.');
  });
  return lines;
}

/** Pure: the snapshot sections as one Markdown file. */
function cosSnapshotMarkdown_(sections) {
  var out = ['# ' + COS_SNAPSHOT_TITLE_];
  (sections || []).forEach(function(s) {
    out.push('', '## ' + s.h);
    s.lines.forEach(function(l) { out.push('- ' + String(l).replace(/\r?\n/g, ' ')); });
  });
  return out.join('\n') + '\n';
}

/** Pure: the snapshot as sections [{h, lines}] from what VERA holds. */
function cosSnapshotSections_(d) {
  var tz = d.tz || 'UTC', fmtMoney = function(n) { return n == null || n === '' ? 'not set' : String(n); };
  var cv = (d.constraints && d.constraints.values) || {};
  var tracks = d.tracks || [];
  var ladder = d.ladder || [];
  var sections = [];
  sections.push({ h: 'How to read this', lines: [
    'Written by VERA on ' + d.todayIso + '. VERA is the source: to change a fact, send it through the Outbox; never edit this doc.',
    'Four equal tracks: ' + tracks.map(function(t) { return t.name; }).join(', ') + '.'] });
  sections.push({ h: 'North star and ladder', lines: [
    'Target: ' + (cv.targetLevel || 'not set') + '. Minimum base ' + fmtMoney(cv.baseFloor) + (cv.baseFloorOutsideDC ? ' (outside the DC area ' + cv.baseFloorOutsideDC + ')' : '') + '. Work mode ' + (cv.workMode || 'not set') + '.'
  ].concat(ladder.filter(function(r) { return r.status !== 'reached'; }).map(function(r) {
    return r.status + ': ' + r.title + (r.track ? ' · ' + carTrackName_(r.track) : '') + (r.company ? ' · ' + r.company : '') + (r.moveType ? ' · ' + r.moveType : '') + (r.payTarget ? ' · pay ' + r.payTarget : '');
  })) });
  sections.push({ h: 'Readiness per track', lines: tracks.map(function(t) {
    var v = (d.readiness || {})[t.id];
    if (!v) return t.name + ': not assessed';
    return t.name + ': ' + v.verdict + ', ' + v.pct + '%. ' + v.criteria.map(function(c) { return c.name + ' ' + c.status; }).join('; ');
  }) });
  var since = d.evidenceSince || '';
  var ev = (d.evidence || []).filter(function(e) { return !since || e.month >= since; });
  sections.push({ h: 'Evidence, last 3 months', lines: ev.length ? ev.map(function(e) { return e.month + ' · ' + e.statement + (e.scale ? ' | ' + e.scale : ''); }) : ['None recorded.'] });
  var p = d.pkg || {};
  sections.push({ h: 'Package', lines: p.base ? ['Base ' + p.base + (p.bonusPct ? ', bonus ' + p.bonusPct + '%' : '') + (p.workMode ? ', ' + p.workMode : '') + (p.officeDays ? ' (' + p.officeDays + ' office days)' : '') + '.'] : ['Not filled in.'] });
  sections.push({ h: 'Network', lines: (d.contacts || []).length ? d.contacts.map(function(c) {
    return c.name + (c.role ? ' · ' + c.role : '') + (c.tracks.length ? ' · ' + c.tracks.map(carTrackName_).join(', ') : ' · all tracks') +
      (c.warmth ? ' · ' + c.warmth : '') + ' · last touch ' + (c.lastTouch || 'never') + (c.nextIntent ? ' · next: ' + c.nextIntent : '');
  }) : ['No contacts yet.'] });
  var jobs = d.jobs || [];
  var byTrack = {};
  jobs.forEach(function(r) { var k = r.track || 'unassigned'; (byTrack[k] = byTrack[k] || []).push(r); });
  sections.push({ h: 'TESS jobs, last 14 days', lines: jobs.length ? Object.keys(byTrack).sort().map(function(k) {
    var rs = byTrack[k], name = carTrackName_(k) || (k === 'both' ? 'FP&A and PMO' : 'Track not set');
    return name + ': ' + rs.length + ' found, ' + rs.filter(function(r) { return r.status === 'Saved' || r.status === 'Applied' || r.status === 'Interviewing'; }).length + ' saved or further, ' +
      rs.filter(function(r) { return r.status === 'Passed'; }).length + ' passed. ' + rs.map(function(r) { return r.title + ' (' + r.company + (r.salaryRange ? ', ' + r.salaryRange : '') + ', ' + r.status + ')'; }).join('; ');
  }) : [d.jobsNote || 'No new jobs.'] });
  sections.push({ h: 'TESS jobs by title, last 90 days', lines: (d.jobs90 || []).length ? cosJobsByTitle_(d.jobs90) : [d.jobsNote || 'No jobs in the last 90 days.'] });
  var b = d.briefLast;
  sections.push({ h: 'Latest from PIES (sanitized)', lines: b ? ['Period ' + b.period + '.'].concat(
    (b.scopeThemes || []).map(function(x) { return 'Scope: ' + x; }), (b.visibilityChanges || []).map(function(x) { return 'Visibility: ' + x; }),
    (b.feedbackThemes || []).map(function(x) { return 'Feedback: ' + x; })) : ['No PIES brief yet.'] });
  sections.push({ h: 'Outbox decisions', lines: (d.decisions || []).length ? d.decisions.slice(-30).map(function(x) {
    return x.at + ' · ' + x.decision + ' · ' + x.kind + ' · ' + x.text + ' (id ' + x.id + ')';
  }) : ['None yet.'] });
  return sections;
}

// ---- Drive ---------------------------------------------------------------------------

function cosFolderId_() { try { return cosFolderIdFrom_((getConfigValues() || {}).career_os_folder); } catch (e) { return ''; } }
function cosOn_() { return !!cosFolderId_() && (typeof featureOn_ !== 'function' || featureOn_('career')); }

/** Files in a folder whose names match re. */
function cosFilesMatching_(folder, re) {
  var out = [], it = folder.getFiles();
  while (it.hasNext()) { var f = it.next(); if (re.test(f.getName()) && !(f.isTrashed && f.isTrashed())) out.push(f); }
  return out;
}

/** The newest file with that name in the folder, or null. */
function cosFindDoc_(folder, title) {
  var it = folder.getFilesByName(title), best = null;
  while (it.hasNext()) { var f = it.next(); if (!best || f.getLastUpdated() > best.getLastUpdated()) best = f; }
  return best;
}

/** A subfolder by name, or null; made when `make` is true. */
function cosSub_(folder, name, make) {
  var it = folder.getFoldersByName(name);
  if (it.hasNext()) return it.next();
  return make ? folder.createFolder(name) : null;
}

/** The career-os folder: the linked folder itself when it's named that, else the one inside it. */
function cosOsDir_(folder) {
  if (folder.getName() === COS_DIR_) return folder;
  return cosSub_(folder, COS_DIR_, false);
}

/** Everything the snapshot shows, read from VERA. */
function cosSnapshotData_(now) {
  var g = webGetCareer_(), tz = Session.getScriptTimeZone();
  var todayIso = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
  var fromIso = Utilities.formatDate(new Date(now.getTime() - 14 * 86400000), tz, 'yyyy-MM-dd');
  var from90Iso = Utilities.formatDate(new Date(now.getTime() - COS_TITLES_DAYS_ * 86400000), tz, 'yyyy-MM-dd');
  var jobs = [], jobs90 = [], jobsNote = '';
  var sheetId = carAgentSheetId_();
  if (sheetId) {
    var res = carReadTracker_(sheetId);
    if (res.status === 'ok') {
      jobs = res.rows.filter(function(r) { return r.dateFound >= fromIso; });
      jobs90 = res.rows.filter(function(r) { return r.dateFound >= from90Iso; });
    }
    else jobsNote = 'Couldn’t read TESS’s Tracker: ' + res.reason;
  } else jobsNote = 'TESS isn’t linked.';
  return { todayIso: todayIso, tz: tz, tracks: g.tracks, ladder: g.ladder, constraints: g.constraints, readiness: g.readiness,
           evidence: g.evidence, evidenceSince: carMonthKey_(new Date(now.getFullYear(), now.getMonth() - 2, 1)),
           pkg: g.package, contacts: g.contacts, jobs: jobs, jobs90: jobs90, jobsNote: jobsNote,
           briefLast: carStateGet_('pies_brief_last'), decisions: carStateGet_('os_decisions') || [] };
}

/** Write (or rewrite) career-os/inputs/vera-snapshot.md. why: 'saturday' | 'button'. → {ok, url, message} | {ok:false, error} */
function cosWriteSnapshot_(why, now) {
  now = now || new Date();
  var folderId = cosFolderId_();
  if (!folderId) return { ok: false, error: 'Set the Career OS folder in Settings › Linked files first.' };
  var folder;
  try { folder = DriveApp.getFolderById(folderId); } catch (e) { return { ok: false, error: 'VERA can’t open the Career OS folder (check it’s shared with the account VERA runs as).' }; }
  var dir = cosOsDir_(folder);
  if (!dir) return { ok: false, error: 'There’s no career-os folder inside the Career OS folder.' };
  var sections = cosSnapshotSections_(cosSnapshotData_(now));
  var md = cosSnapshotMarkdown_(sections);
  var inputs = cosSub_(dir, COS_SNAPSHOT_PATH_[0], true);
  var file = cosFindDoc_(inputs, COS_SNAPSHOT_PATH_[1]);
  if (file) file.setContent(md);
  else file = inputs.createFile(COS_SNAPSHOT_PATH_[1], md, 'text/markdown');
  var at = Utilities.formatDate(now, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
  carStateSet_('os_snapshot', { id: file.getId(), at: at, by: why });
  return { ok: true, url: file.getUrl(), at: at, message: 'Snapshot written to Drive (' + sections.length + ' sections).' };
}

/** Read career-os/outbox/map.md into Career State 'os_map'. → {read, stations, errors} */
function cosReadMap_() {
  var folderId = cosFolderId_();
  if (!folderId) return { read: false, why: 'no folder' };
  var text = '';
  try {
    var dir = cosOsDir_(DriveApp.getFolderById(folderId));
    if (!dir) return { read: false, why: 'no career-os folder' };
    // map.md, or a newer map-<YYYY-MM>.md from the monthly calibration: the newest one counts.
    var box = cosSub_(dir, COS_MAP_PATH_[0], false), f = null;
    if (box) cosFilesMatching_(box, /^map(-[A-Za-z0-9._-]+)?\.md$/).forEach(function(x) { if (!f || x.getLastUpdated() > f.getLastUpdated()) f = x; });
    if (f) text = f.getBlob().getDataAsString();
  } catch (e) { return { read: false, why: e.message }; }
  var p = cosParseMap_(text);
  carStateSet_('os_map', { at: new Date().toISOString(), date: p.date, stations: p.stations, focus: p.focus || null, errors: p.errors });
  return { read: true, stations: p.stations.length, errors: p.errors };
}

/** Read career-os/outbox/outbox.md and keep what's still to decide. → {read, pending, errors} */
function cosReadOutbox_() {
  var folderId = cosFolderId_();
  if (!folderId) return { read: false, why: 'no folder' };
  var texts = [];
  try {
    var dir = cosOsDir_(DriveApp.getFolderById(folderId));
    if (!dir) return { read: false, why: 'no career-os folder' };
    // outbox.md, plus any outbox-<anything>.md a scheduled run created (it can add files, not edit them).
    var box = cosSub_(dir, COS_OUTBOX_PATH_[0], false);
    var fs = box ? cosFilesMatching_(box, /^outbox(-[A-Za-z0-9._-]+)?\.md$/).sort(function(a, b) { return a.getName() < b.getName() ? -1 : 1; }) : [];
    var f = fs.length ? fs[0] : null;
    if (!f) { carStateSet_('os_outbox', { at: new Date().toISOString(), items: [], errors: [], lastBlock: '' }); return { read: true, pending: 0, errors: [] }; }
    texts = fs.map(function(x) { return x.getBlob().getDataAsString(); });
  } catch (e) { return { read: false, why: e.message }; }
  // Each file parses on its own (a heading in one mustn't run into a block in another); an id seen once counts once.
  var p = { blocks: [], errors: [] }, seenIds = {};
  texts.forEach(function(t) {
    var q = cosParseOutbox_(t);
    p.errors = p.errors.concat(q.errors);
    q.blocks.forEach(function(b) { b.items = b.items.filter(function(it) { if (seenIds[it.id]) return false; seenIds[it.id] = 1; return true; }); p.blocks.push(b); });
  });
  var last = p.blocks.length ? p.blocks.map(function(b) { return b.date; }).sort().slice(-1)[0] : '';
  // Only what's still to decide is kept (one Career State cell), newest 50.
  var pending = cosPending_(p.blocks, carStateGet_('os_decisions')).slice(-50);
  carStateSet_('os_outbox', { at: new Date().toISOString(), items: pending, errors: p.errors.slice(0, 10), lastBlock: last });
  return { read: true, pending: pending.length, errors: p.errors };
}

// ---- nightly, memo, dashboard -------------------------------------------------------

/** Nightly: read the Outbox; on Saturdays, write the snapshot. */
function carCareerOs_(now) {
  now = now || new Date();
  if (!cosOn_()) return 'off';
  var out = [], r = cosReadOutbox_();
  out.push(r.read ? 'outbox: ' + r.pending + ' to review' + (r.errors && r.errors.length ? ', ' + r.errors.length + ' problem(s)' : '') : 'outbox not read (' + r.why + ')');
  var mp = cosReadMap_();
  if (mp.read && (mp.stations || mp.errors.length)) out.push('map: ' + mp.stations + ' station(s)' + (mp.errors.length ? ', ' + mp.errors.length + ' problem(s)' : ''));
  var day = Number(Utilities.formatDate(now, Session.getScriptTimeZone(), 'u'));   // 6 = Saturday
  if (day === 6) {
    var w = cosWriteSnapshot_('saturday', now);
    out.push(w.ok ? 'snapshot written' : 'snapshot: ' + w.error);
  }
  return out.join('; ');
}

/** The weekend memo line for that Sunday, or '' (feature off, no folder, or not due). */
function cosMemoLineFor_(sundayIso) {
  if (!cosOn_()) return '';
  return cosMemoLine_(sundayIso, ((carStateGet_('os_outbox') || {}).lastBlock) || '');
}

/** What Career › Exchange shows. */
function cosView_() {
  var on = !!cosFolderId_();
  if (!on) return { configured: false };
  var box = carStateGet_('os_outbox') || {}, snap = carStateGet_('os_snapshot') || {}, mp = carStateGet_('os_map') || {};
  var pending = cosPending_([{ items: box.items || [] }], carStateGet_('os_decisions'));
  return { configured: true, snapshot: snap.at ? { at: snap.at, by: snap.by } : null, readAt: box.at || '', lastBlock: box.lastBlock || '',
           map: { date: mp.date || '', stations: mp.stations || [], focus: mp.focus || null, errors: mp.errors || [] },
           errors: box.errors || [], pending: pending.map(function(it) {
             var body = Object.assign({}, it); delete body.id; delete body.kind; delete body.date;
             return Object.assign({}, it, { text: cosItemText_(it), marks: carSanitizeHighlights_(carPayloadStrings_(body)) });
           }) };
}

function cosDecide_(it, decision) {
  var list = carStateGet_('os_decisions') || [];
  list.push({ id: it.id, kind: it.kind, text: cosItemText_(it).slice(0, 120), decision: decision,
              at: Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd') });
  carStateSet_('os_decisions', list.slice(-COS_DECISIONS_MAX_));
  carLogExchange_('in', CAR_PAYLOADS_.careerOs, it.date || '', decision + ' ' + it.kind);
}

/** POST career_os_decide {id, accept} → the item goes into VERA (accept) or is marked declined. */
function webCareerOsDecide_(body) {
  body = body || {};
  var box = carStateGet_('os_outbox') || {};
  var it = cosPending_([{ items: box.items || [] }], carStateGet_('os_decisions')).filter(function(x) { return x.id === String(body.id || ''); })[0];
  if (!it) return { ok: false, error: 'That item is no longer waiting. Refresh Career.' };
  if (body.accept !== true) { cosDecide_(it, 'declined'); return { ok: true, message: 'Declined. The next snapshot tells Claude, so it won’t ask again.' }; }
  var msg;
  if (it.kind === 'win') {
    var crit = carReadCriteria_().filter(function(c) { return carNorm_(c.name) === carNorm_(it.criterion) || c.id === it.criterion; })[0];
    var r = webCareerSaveEvidence_({ evidence: { statement: it.statement, scale: it.scale, month: it.month || it.date.slice(0, 7),
                                                criterionIds: crit ? [crit.id] : [], source: 'Career OS' } });
    if (!r.ok) return r;
    msg = 'Added to Evidence' + (crit ? ' under ' + crit.name : '') + '.';
  } else if (it.kind === 'ladder') {
    var lr = webCareerSaveRung_({ rung: { title: it.title, track: it.track, level: it.level, moveType: it.moveType, payTarget: it.payTarget, status: 'future' } });
    if (!lr.ok) return lr;
    msg = 'Added “' + it.title + '” to the ladder; TESS’s settings follow.';
  } else if (it.kind === 'network') {
    var c = carReadContacts_().filter(function(x) { return carNorm_(x.name) === carNorm_(it.name); })[0];
    var nr = c ? webCareerSaveContact_({ contact: { id: c.id, name: c.name, title: c.title, org: c.org, role: c.role, tracks: c.tracks, canDo: c.canDo,
                                                   warmth: c.warmth, lastTouch: c.lastTouch, nextIntent: it.nextIntent, notes: c.notes } })
               : webCareerSaveContact_({ contact: { name: it.name, nextIntent: it.nextIntent, tracks: it.track ? [it.track] : [], source: 'manual' } });
    if (!nr.ok) return nr;
    msg = c ? 'Next intent saved for ' + c.name + '.' : 'Added ' + it.name + ' to Network.';
  } else if (it.kind === 'criterion') {
    var all = carReadCriteria_(), cur = all.filter(function(c) { return carNorm_(c.name) === carNorm_(it.name) || c.id === it.name; })[0];
    if (it.action === 'add') {
      if (cur) return { ok: false, error: '“' + it.name + '” is already a criterion. Decline this one.' };
      var ar = webCareerSaveCriterion_({ criterion: { group: it.group, name: it.name, meaning: it.meaning, source: 'Career OS' } });
      if (!ar.ok) return ar;
      msg = 'Added “' + it.name + '” to ' + (it.group === 'core' ? 'the shared core' : carTrackName_(it.group)) + ' in Readiness.';
    } else {
      if (!cur) return { ok: false, error: 'There’s no criterion called “' + it.name + '”. Decline this one.' };
      var upd = { id: cur.id, group: cur.group, name: cur.name, meaning: cur.meaning, active: cur.active !== false };
      if (it.action === 'retire') upd.active = false;
      else { if (it.newName) upd.name = it.newName; if (it.meaning) upd.meaning = it.meaning; }
      var ur = webCareerSaveCriterion_({ criterion: upd });
      if (!ur.ok) return ur;
      msg = it.action === 'retire' ? 'Retired “' + cur.name + '” in Readiness.' : 'Reworded “' + cur.name + '” in Readiness.';
    }
  } else if (it.kind === 'grade') {
    var gc = carReadCriteria_().filter(function(c) { return carNorm_(c.name) === carNorm_(it.criterion) || c.id === it.criterion; })[0];
    if (!gc) return { ok: false, error: 'There’s no criterion called “' + it.criterion + '”. Decline this one.' };
    var gr = webCareerSetOverride_({ id: gc.id, status: it.to, note: 'Career OS: ' + (it.evidence || it.why || '').slice(0, 200) });
    if (!gr.ok) return gr;
    msg = gc.name + ' set to ' + it.to + ' in Readiness (an override you can clear there).';
  } else {
    var ir = webCareerSaveIntent_({ intent: { text: it.text, track: it.track, setQuarter: carQuarterKey_(new Date()) } });
    if (!ir.ok) return ir;
    msg = 'Intent added' + (it.track ? ' for ' + carTrackName_(it.track) : '') + '.';
  }
  cosDecide_(it, 'accepted');
  return { ok: true, message: msg };
}

/** POST career_os_snapshot → write it now. */
function webCareerOsSnapshot_() {
  var r = cosWriteSnapshot_('button');
  if (r.ok) {
    try { cosReadOutbox_(); } catch (e) {}
    try { var m = cosReadMap_(); if (m.read && m.stations) r.message += ' Career map: ' + m.stations + ' role' + (m.stations === 1 ? '' : 's') + ' read.'; } catch (e) {}
  }
  return r;
}
