// Negative controls for ARIA, read by VERA (Aria.js and the shared AriaView
// block): revert ONE rule at a time and confirm test_aria.js catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_aria');

const FILES = ['Trips.js', 'Aria.js', 'Code.js', 'Reminders.js', 'WebApp.js', 'docs/app.js', 'docs/dashboard-lite.html', 'docs/index.html', 'docs/react.min.js', 'docs/react-dom.min.js'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });

const swap = (src, from, to) => {
  if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70));
  return src.replace(from, function() { return to; });
};
const T = 'Aria.js', K = 'Code.js', R = 'Reminders.js', W = 'WebApp.js', A = 'docs/app.js', L = 'docs/dashboard-lite.html';
const both = (from, to) => b => ({ [A]: swap(b[A], from, to), [L]: swap(b[L], from, to) });
const TEST = 'test_aria.js';

const CONTROLS = [
  ['a merged trip is read from VERA', b => ({ 'Aria.js': swap(b['Aria.js'], "return tripIsLive_(t) && t.endDate && t.endDate >= today;", "return t.status !== 'archived' && t.endDate && t.endDate >= today;") })],
  ['a Draft is never told booked', b => ({ 'Aria.js': swap(b['Aria.js'], "if (['watching', 'draft', 'scouting'].indexOf(w.status) !== -1 && w.tripId", "if (w.status === 'watching' && w.tripId") })],
  ['a moved trip leaves its watch request behind', b => ({ 'Aria.js': swap(b['Aria.js'], "  r.earliest = trip.startDate; r.latest = trip.endDate; r.tripKey = key; r.label = label;", "") })],
  ['a renamed trip keeps its old label', b => ({ 'Aria.js': swap(b['Aria.js'], " && req.tripKey === key && req.label === label) return null;", " && req.tripKey === key) return null;") })],
  ['the ARIA sync stops following trips', b => ({ 'Aria.js': swap(b['Aria.js'], "  try { ariaFollowRegistry_(); } catch (e) { Logger.log('aria: requests not followed: ' + e.message); }\n", "") })],
  ['a merged trip is still followed', b => ({ 'Aria.js': swap(b['Aria.js'], "|| /cancel|merged|deleted|archived/i.test(String(trip.status || ''))) return null;", ") return null;") })],
  ['a move rewrites every request', b => ({ 'Aria.js': swap(b['Aria.js'], "  if (!req || !trip || req.kind !== 'watch' || req.status !== 'active') return null;", "  if (!req || !trip) return null;") })],
  ['a move rewrites a request already there', b => ({ 'Aria.js': swap(b['Aria.js'], "  if (req.earliest === trip.startDate && req.latest === trip.endDate && req.tripKey === key && req.label === label) return null;\n", "") })],
  ['the ceiling comes from transport, not flights', b => ({ [T]: swap(b[T], "if (String(r.category || '').toLowerCase() !== 'flights') return;", "if (String(r.category || '').toLowerCase() !== 'transport') return;") })],
  ['the ceiling is not per person', b => ({ [T]: swap(b[T], "return any && travelers > 0 ? Math.round(total / travelers) : null;", "return any && travelers > 0 ? Math.round(total) : null;") })],
  ['one way booked is booked', b => ({ [T]: swap(b[T], "return { out: out, back: back, both: out && back };", "return { out: out, back: back, both: out || back };") })],
  ['a watch needs no destination', b => ({ [T]: swap(b[T], "  if (!dests && !edit) return { ok: false, error: 'Add where you fly to (an airport code like ORD).' };\n", "") })],
  ['finding the trip mints an ID', b => ({ [T]: swap(b[T], "{ mint: false, touch: false }) || '').toUpperCase(); } catch (e) {} }", "{ mint: true }) || '').toUpperCase(); } catch (e) {} }") })],
  ['asking again adds a second watch', b => ({ [T]: swap(b[T], "rows.map(ariaRequestFromRow_).forEach(function(r, i) { if (at === -1 && r.kind === 'watch' && String(r.tripId).toUpperCase() === tripId) at = i; });", "") })],
  ['a trip ARIA watches on its own is never told booked', b => ({ [T]: swap(b[T], "if (['watching', 'draft', 'scouting'].indexOf(w.status) !== -1 && w.tripId && !targets[w.tripId] && reg.byId[w.tripId]) targets[w.tripId] = { row: w };", "") })],
  ['Stop watching by trip does nothing', b => ({ [T]: swap(b[T], "!(ref ? r.ref === ref : (r.kind !== 'stay' && String(r.tripId).toUpperCase() === tid))", "!(r.ref === ref)") })],
  ['the booked check never runs', b => ({ [T]: swap(b[T], "  try { ariaMarkBooked_(t.watch); }", "  try { }") })],
  ['the watch form ignores Trip Budget', b => ({ [T]: swap(b[T], ": ariaCeilingFrom_(facts.budget, (row && row.travelers) || facts.travelers),", ": null,") })],
  ['Status is written lower case', b => ({ [T]: swap(b[T], "st ? st.charAt(0).toUpperCase() + st.slice(1) : ''", "st") })],
  ['the requests tab waits for a first request', b => ({ [T]: swap(b[T], "  try { ariaRequestsSheet_(); } catch (e) { Logger.log('aria: ARIA Requests tab not ensured'); }\n", "") })],
  ['a trip under way still counts as unwatched', b => ({ [T]: swap(b[T], "    if (t.startDate && t.startDate <= today) return;   // already under way: too late to watch its fares\n", "") })],
  ['settling leaves the request a scout', b => ({ [T]: swap(b[T], "r.kind = 'watch'; r.tripId = trip.tripId;", "r.kind = 'scout'; r.tripId = trip.tripId;") })],
  ['a requested trip shows as unwatched', b => ({ [T]: swap(b[T], "  (requests || []).forEach(function(r) { if (r.status === 'active' && r.tripId) has['id:' + String(r.tripId).toUpperCase()] = 1; });\n", "") })],
  ['the Config row is not read', b => ({ [T]: swap(b[T], "  try { return ariaSheetIdFrom_(getConfigValues()['roster_link_aria']); } catch (e) { return ''; }", "  return '';") })],
  ['a link is taken as the ID', b => ({ [T]: swap(b[T], "return m ? m[1] : /^[A-Za-z0-9_-]{20,}$/.test(t) ? t : '';", "return m ? m[1] : t;") })],
  ['an unknown action type raises a flag', b => ({ [T]: swap(b[T], "    if (!ARIA_ACTIONS_[out.actionType]) out.actionType = '';\n", "") })],
  ['the last row is taken as the newest run', b => ({ [T]: swap(b[T], "(runs || []).forEach(function(r) { if (r.runTime && (!best || r.runTime > best.runTime)) best = r; });", "(runs || []).forEach(function(r) { if (r.runTime) best = r; });") })],
  ['a status with a reason reads as unknown', b => ({ [T]: swap(b[T], "status = /^ok\\b/i.test(status) ? 'OK' : /^partial/i.test(status) ? 'Partial'", "status = /^ok$/i.test(status) ? 'OK' : /^partial$/i.test(status) ? 'Partial'") })],
  ['a stale run reads as fine', b => ({ [T]: swap(b[T], "if (hours > ARIA_STALE_HOURS_) return", "if (false) return") })],
  ['before its first run, ARIA reads as High', b => ({ [T]: swap(b[T], "urgency: h.level === 'partial' || h.level === 'never' ? 'Medium' : 'High' };", "urgency: h.level === 'partial' ? 'Medium' : 'High' };") })],
  ['Book now is never posted to Slack', b => ({ [T]: swap(b[T], "  try { ariaPostBookNow_(t.watch); }", "  try { }") })],
  ['Book now is posted on every sync', b => ({ [T]: swap(b[T], "  }).filter(function(p) { return !seen[p.id]; });", "  });") })],
  ['a Book now that comes back is not posted again', b => ({ [T]: swap(b[T], "return { id: key + '|' + (w.actionSince || ''),", "return { id: key,") })],
  ['a refused post is marked sent', b => ({ [T]: swap(b[T], "    if (sendSlack_(ch, p.text, blocks)) { posted.push(p.id); sent++; try { notifBump_('act'); } catch (e) {} }", "    sendSlack_(ch, p.text, blocks); posted.push(p.id); sent++;") })],
  ['switching ARIA Book Now off does nothing', b => ({ [T]: swap(b[T], "  if (!isNotifEnabled_('aria_book_now') || !isSlackConfigured_()) return 0;", "  if (!isSlackConfigured_()) return 0;") })],
  ['no run logged reads as fine', b => ({ [T]: swap(b[T], "if (!last) return { level: 'never',", "if (!last) return { level: 'ok',") })],
  ['a draft email reads as sent', b => ({ [T]: swap(b[T], ": /^(draft|failed)/i.test(t) ? 'failed' : 'none';", ": /^(failed)/i.test(t) ? 'failed' : 'none';") })],
  ['the email is read from any run', b => ({ [T]: swap(b[T], "return r.runTime && r.runTime.slice(0, 10) === row.actionSince && ariaEmailState_(r.emailSent) !== 'none';", "return r.runTime && ariaEmailState_(r.emailSent) !== 'none';") })],
  ['the flag is VERA\'s wording, not ARIA\'s', b => ({ [T]: swap(b[T], "      flag: said.slice(0, 200),", "      flag: ARIA_ACTIONS_[w.actionType][0],") })],
  ['the flag is dated today, not when the action began', b => ({ [T]: swap(b[T], "      date: w.actionSince || '',\n", "") })],
  ['a mismatched key is trusted', b => ({ [T]: swap(b[T], "&& w.actionKey.split('|')[2] === w.actionType ? w.actionKey", "? w.actionKey") })],
  ['a failed email raises nothing', b => ({ [T]: swap(b[T], "  if (latest && ariaEmailState_(latest.emailSent) === 'failed') {\n    wanted['ARIA|EMAIL_FAILED|'", "  if (false) {\n    wanted['ARIA|EMAIL_FAILED|'") })],
  ['an unreadable tracker closes ARIA\'s flags', b => ({ [T]: swap(b[T], "    upsertKeyedFlags_(flagSheet, 'ARIA|RUN_HEALTH', 'ARIA',", "    upsertKeyedFlags_(flagSheet, 'ARIA|', 'ARIA',") })],
  ['a missing Watchlist reads as empty', b => ({ [T]: swap(b[T], "  if (t && t.missing.indexOf('Watchlist') !== -1) { why = 'The ARIA Travel Tracker has no Watchlist tab'; t = null; }\n", "") })],
  ['VERA reads ARIA before its morning run', b => ({ [T]: swap(b[T], "if (mins < 7 * 60 + 30 || now.getHours() >= 22) return false;", "if (now.getHours() >= 22) return false;") })],
  ['VERA reads ARIA every hour', b => ({ [T]: swap(b[T], "(now.getTime() - last.getTime()) >= ARIA_FLAG_EVERY_HOURS_ * 36e5 - 5 * 6e4", "true") })],
  ['the flag date override is ignored', b => ({ [K]: swap(b[K], "      wanted[key].date || dateStr, source,", "      dateStr, source,") })],
  ['the reminders switch silences ARIA', b => ({ [R]: swap(b[R], "  maybeSyncAriaFlags_(new Date());\n", "") })],
  ['the requests tab loses a column ARIA reads', b => ({ [K]: swap(b[K], "'Return-From Airports', 'Earliest Depart', 'Latest Return', 'Nights Min'", "'Earliest Depart', 'Latest Return', 'Nights Min'") })],
  ['an open jaw is lost', b => ({ [T]: swap(b[T], "returnFrom: back && back !== to ? back : '',", "returnFrom: '',") })],
  ['"Home" is sent as a place', b => ({ [T]: swap(b[T], "return /^home$/i.test(t) ? '' :", "return false ? '' :") })],
  ['the window ends on the first of the last month', b => ({ [T]: swap(b[T], "latest: ariaMonthEnd_(months[months.length - 1]),", "latest: months[months.length - 1] + '-01',") })],
  ['the ceiling is not shared by the travelers', b => ({ [T]: swap(b[T], "Math.round(fl.high / travelers)", "Math.round(fl.high)") })],
  ['no cap on scouting', b => ({ [T]: swap(b[T], "if (others >= ARIA_SCOUT_CAP_) return", "if (false) return") })],
  ['asking again adds a second request', b => ({ [T]: swap(b[T], "all.forEach(function(r, i) { if (r.ref === req.ref && r.kind === 'scout' && at === -1) at = i; });", "") })],
  ['a new request waits for the cache', b => ({ [T]: swap(b[T], "    ariaForget_();\n    Logger.log('aria_request_save", "    Logger.log('aria_request_save") })],
  ['any idea can be scouted', b => ({ [T]: swap(b[T], "  if (io.idea.status !== 'shortlisted') return", "  if (false) return") })],
  ['any option can be scouted', b => ({ [T]: swap(b[T], "  if (io.option.flag !== 'star') return", "  if (false) return") })],
  ['requests hide until ARIA\'s sheet is connected', b => ({ [T]: swap(b[T], "if (!id) return { ok: true, configured: false, requests: ariaReadRequests_() };", "if (!id) return { ok: true, configured: false };") })],
  ['the withdraw route is missing', b => ({ [W]: swap(b[W], "      case 'aria_request_withdraw':      return jsonOut_(webWithdrawAriaRequest_(body));\n", '') })],
  ['headers are read by position', b => ({ [T]: swap(b[T], "var i = map[ariaKey_(fields[f])], v = i == null ? '' : row[i];", "var i = Object.keys(fields).indexOf(f), v = row[i];") })],
  ['a bracketed note hides a header', b => ({ [T]: swap(b[T], "var k = ariaKey_(String(h == null ? '' : h).replace(/\\([^)]*\\)/g, ''));", "var k = ariaKey_(h);") })],
  ['a blank figure reads as zero', b => ({ [T]: swap(b[T], "if (v === '' || v == null) return null;\n  var n = typeof v", "if (v === '' || v == null) return 0;\n  var n = typeof v") })],
  ['any link is kept', b => ({ [T]: swap(b[T], "return /^https:\\/\\/[^\\s\"'<>]+$/i.test(s) ? s.slice(0, 600) : '';", "return s;") })],
  ['IDs keep their case', b => ({ [T]: swap(b[T], "    out.tripId = out.tripId.toUpperCase();\n    out.ref = out.ref.toUpperCase();", "    out.ref = out.ref;") })],
  ['a duplicated hold counts twice', b => ({ [T]: swap(b[T], "if (seen[k] || t.drive) return; seen[k] = 1;", "if (t.drive) return;") })],
  ['a drive needs fares', b => ({ [T]: swap(b[T], "if (seen[k] || t.drive) return; seen[k] = 1;", "if (seen[k]) return; seen[k] = 1;") })],
  ['a row is matched only by Trip ID', b => ({ [T]: swap(b[T], "if (has['id:' + String(t.tripId || '').toUpperCase()] || has['lk:' + k]) return;", "if (has['id:' + String(t.tripId || '').toUpperCase()]) return;") })],
  ['a ceiling is not needed to judge', b => ({ [T]: swap(b[T], "|| !w.origins || !w.dests || w.ceiling == null; }).map", "|| !w.origins || !w.dests; }).map") })],
  ['too early counts as stale', b => ({ [T]: swap(b[T], "      if (/too early/i.test(w.tier)) return false;\n", "") })],
  ['a fresh request is already waiting', b => ({ [T]: swap(b[T], "ariaDays_(r.created.slice(0, 10), today) >= 2;", "true;") })],
  ['every old fare is sent', b => ({ [T]: swap(b[T], "return f.dateSeen && ariaDays_(f.dateSeen, today) <= ARIA_FARE_DAYS_; })", "return true; })") })],
  ['nothing is cached', b => ({ [T]: swap(b[T], "  if (!(p && p.refresh)) { try { var hit = cache.get(ARIA_CACHE_KEY_); if (hit) return JSON.parse(hit); } catch (e) {} }\n", "") })],
  ['past trips are set beside ARIA', b => ({ [T]: swap(b[T], "return tripIsLive_(t) && t.endDate && t.endDate >= today; }).map", "return tripIsLive_(t); }).map") })],
  ['the log names trips', b => ({ [T]: swap(b[T], "Logger.log('aria_status: ' + watch.length + ' watchlist rows, '", "Logger.log('aria_status: ' + watch.map(function(w) { return w.label; }).join() + ' watchlist rows, '") })],
  ['the route is missing', b => ({ [W]: swap(b[W], "      case 'aria_status':           return jsonOut_(webAriaStatus_(e.parameter));\n", '') })],
  ['the line uses every fare, not the cheapest of each day', both("if(by[f.dateSeen]==null||v<by[f.dateSeen])by[f.dateSeen]=v;", "by[f.dateSeen]=v;")],
  ['scouted fares are left off the card', both("var ids=[w.tripId,w.ref].filter(Boolean);", "var ids=[w.tripId].filter(Boolean);")],
  ['a flagged fare reads as firm', both("function ariaFirm_(f){return !!f&&!(f.flags||[]).length;}", "function ariaFirm_(f){return !!f;}")],
  ['lite drifts from the full block', b => ({ [L]: swap(b[L], "function ariaFareTotal_(f){return f.total!=null?f.total:f.farePP;}", "function ariaFareTotal_(f){return f.farePP;}") })],
  ['a booked trip still shows the watch card', both("var booked=w.status==='booked';", "var booked=false;"), 'test_aria_ui.js'],
  ['a cruise isn\'t a place to sleep', b => ({ [T]: swap(b[T], "['hotel', 'arranged_stay', 'cruise'].indexOf(it.type) === -1", "['hotel', 'arranged_stay'].indexOf(it.type) === -1") })],
  ['a stay\'s checkout is ignored', b => ({ [T]: swap(b[T], "    if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(out) || out <= it.date) out = day(it.date, 1);", "    out = day(it.date, 1);") })],
  ['lodging is added to watched trips too', b => ({ [T]: swap(b[T], "    if (w.status !== 'booked' || !w.tripId) return;\n    try {\n      reg = reg", "    if (!w.tripId) return;\n    try {\n      reg = reg") })],
  ['a lodging gap shows green', both("color:w.lodging.have>=w.lodging.total?TI.ok:TI.warn", "color:TI.ok"), 'test_aria_ui.js'],
  ['Star Alliance counts at home too', both("var tiers=(cfg.tiers||[]).filter(function(t){return abroad||!t.abroad;});\n  for(var i=0;i<tiers.length;i++){var t=tiers[i].code;", "var tiers=(cfg.tiers||[]);\n  for(var i=0;i<tiers.length;i++){var t=tiers[i].code;")],
  ['the premium is ignored', both("var r={fare:f,cheapest:cheap,tier:ariaTierName_(tiers[i].code,cfg),diff:diff,allowText:allowText,within:diff<=allow};", "var r={fare:f,cheapest:cheap,tier:ariaTierName_(tiers[i].code,cfg),diff:diff,allowText:allowText,within:true};")],
  ['an airline written by name isn\'t matched', both("if(!star[code]){var byName='';", "if(false){var byName='';")],
  ['what was typed for the trip isn\'t sent', b => ({ [T]: swap(b[T], "  var pref = String(overridePref || '').trim(), prem = String(overridePremium || '').trim();", "  var pref = '', prem = '';") })],
  ['the rule leaves out "abroad"', b => ({ [T]: swap(b[T], "    var abroad = /\\babroad\\b|\\binternational/.test(s);", "    var abroad = false;") })],
  // changing a watch ARIA already runs
  ['an edit wipes what it left blank', b => ({ [T]: swap(b[T], "      req = ariaKeepBlank_(req, old, body);\n", "") })],
  ['an edit mints a new request', b => ({ [T]: swap(b[T], "    if (!old) { req.id = tiMintId_('REQ-');", "    if (true) { req.id = tiMintId_('REQ-');") })],
  ['Changes lists every field', b => ({ [T]: swap(b[T], "return ARIA_EDIT_FIELDS_.filter(function(f) { return s(req[f[0]]) !== s((old || {})[f[0]]); })", "return ARIA_EDIT_FIELDS_.filter(function(f) { return true; })") })],
  ['an ordinary ask drops the last Changes', b => ({ [T]: swap(b[T], "    } else if (old) req.changes = old.changes;", "    }") })],
  ['Changes isn\'t written to the row', b => ({ [T]: swap(b[T], "v(r.paidPP), v(r.repriceUntil), v(r.changes)];", "v(r.paidPP), v(r.repriceUntil), ''];") })],
  ['the change sends every field', both("if(!form||!form.edit)return form;", "return form;"), 'test_tripaira_ui.js'],
  ['the change form starts empty', both("var f=ariaEditForm_(row,req);setInit(f);setForm(f);", "var f={edit:true};setInit(f);setForm(f);"), 'test_tripaira_ui.js'],
  ['a watched trip has no Change', both("btn('✎ Change','ts-aria-change',", "false&&btn('✎ Change','ts-aria-change',"), 'test_tripaira_ui.js'],
  // the comparison cards and the Needs a look headings
  ['basic fares count as carry-on', both("return !/basic(?![^|]*excluded)|excl\\.? bags|no carry|carry-?on (not|extra)/.test(fl);}", "return true;}"), 'test_aria_ui.js'],
  ['your airline counts as a cheap option', both("if(f===mine||(mine&&ariaTierOf_(f.airline,cfg,abroad)===ariaTierOf_(mine.airline,cfg,abroad))||seen[k])return false;", "if(seen[k])return false;"), 'test_aria_ui.js'],
  ['a dropped basic fare counts against the fare', both("basic(?![^|]*excluded)|excl", "basic|excl"), 'test_aria_ui.js'],
  ['ended trips still show', both("function ariaPast_(w,today){var end=w.latest||w.earliest;return !!(today&&end&&end<today);}", "function ariaPast_(w,today){return false;}"), 'test_aria_ui.js'],
  ['a trip ending today is hidden', both("return !!(today&&end&&end<today);}", "return !!(today&&end&&end<=today);}"), 'test_aria_ui.js'],
  ['only one cheap option', both("seen[k]=1;return true;}).slice(0,3);", "seen[k]=1;return true;}).slice(0,1);"), 'test_aria_ui.js'],
  ['the cards always stack', both("gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 170px), 1fr))',gap:8}}", "gridTemplateColumns:'1fr',gap:8}}"), 'test_aria_ui.js'],
  ['the headings look like trip names', both("className:'aria-gap-head',style:{fontSize:11,fontWeight:700,letterSpacing:'.08em',textTransform:'uppercase',", "className:'aria-gap-head',style:{fontSize:13,fontWeight:700,"), 'test_aria_ui.js'],
  // Stop watching: pause or drop
  ['drop is sent as a pause', b => ({ [T]: swap(b[T], "var st = !ref && body.how === 'drop' ? 'dropped' : 'withdrawn';", "var st = 'withdrawn';") })],
  ['an ARIA-only watch can\'t be stopped', b => ({ [T]: swap(b[T], "    if (!n) {\n      // ARIA started", "    if (!n) return { ok: false, error: 'ARIA isn’t watching that trip for you' };\n    if (false) {\n      // ARIA started") })],
  ['a paused Draft still nags', b => ({ [T]: swap(b[T], "return w.status === 'draft' && !paused[String(w.tripId || '').toUpperCase()]; })", "return w.status === 'draft'; })") })],
  ['Stop skips the question', both("b('Stop watching',props.cls||'ts-aria-stop',function(){setSt('ask');})", "b('Stop watching',props.cls||'ts-aria-stop',function(){go('pause');})"), 'test_tripaira_ui.js'],
  ['a Draft card has no Drop', both("        h(AriaStop,{key:'d',dropOnly:true,tripId:w.tripId,trip:trip,apiUrl:props.apiUrl,apiToken:props.apiToken,onDone:done})]),", "        null]),"), 'test_aria_ui.js'],
  ['Drop on a Draft skips the question', both("only?b('✕ Drop it','aria-draft-drop',function(){setSt('ask');})", "only?b('✕ Drop it','aria-draft-drop',function(){go('drop');})"), 'test_aria_ui.js'],
  ['Drop on a Draft has no Undo', both("only&&st!=='pause'&&h('button',{type:'button',className:'aria-drop-undo'", "false&&h('button',{type:'button',className:'aria-drop-undo'"), 'test_aria_ui.js'],
  ['a dropped Draft still offers Watch', both("      :dropped?h(AriaStop,{key:'dd',dropOnly:true,dropped:true,tripId:w.tripId,trip:trip,apiUrl:props.apiUrl,apiToken:props.apiToken,onDone:done})\n", ""), 'test_aria_ui.js'],
  ['the trip page has no Drop for a Draft', both("          row&&row.status==='draft'&&h(AriaStop,{dropOnly:true,", "          false&&h(AriaStop,{dropOnly:true,"), 'test_tripaira_ui.js'],
  ['trip_aria never says dropped', b => ({ [T]: swap(b[T], "  var dropped = !request && !!tripId && reqs.some(", "  var dropped = false && reqs.some(") })],
  ['the ARIA page has no Stop', both(",h(AriaStop,{key:'s',tripId:w.tripId,trip:trip,apiUrl:props.apiUrl,apiToken:props.apiToken})]", "]"), 'test_aria_ui.js'],
];

// Screen controls (third field) run test_aria_ui.js and need a browser.
const HAS_BROWSER = (() => {
  if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true;
  try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; }
})();

let allBit = true;
CONTROLS.forEach(function(c) {
  const name = c[0];
  if (c[2] && !HAS_BROWSER) { console.log('\n=== CONTROL: ' + name + '  (skipped: no browser here)'); return; }
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch;
  try { patch = c[1](BASE); }
  catch (e) { console.log('\n=== CONTROL: ' + name); console.log('  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  const changed = [];
  Object.keys(files).forEach(f => {
    if (files[f] !== BASE[f]) changed.push(f);
    const dest = path.join(OUT, f);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, files[f]);
  });
  const r = cp.spawnSync('node', [c[2] || TEST], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
  const out = (r.stdout || '') + (r.stderr || '');
  const fails = (out.match(/^  FAIL .*$/gm) || []).map(s => s.replace(/^  FAIL /, '').trim().split('  — ')[0]);
  const crashed = r.status !== 0 && fails.length === 0;
  console.log('\n=== CONTROL: ' + name + '  (' + (c[2] || TEST) + ')');
  if (!changed.length) { console.log('  !! MUTATION DID NOT APPLY — vacuous'); allBit = false; return; }
  if (crashed)         { console.log('  !! CRASHED with no clean assertion failure'); console.log(out.split('\n').slice(-6).join('\n')); allBit = false; return; }
  if (!fails.length)   { console.log('  !! NOTHING BIT (patched: ' + changed.join(', ') + ')'); allBit = false; return; }
  console.log('  ' + fails.length + ' bit:');
  fails.slice(0, 3).forEach(f => console.log('    - ' + f));
  if (fails.length > 3) console.log('    … and ' + (fails.length - 3) + ' more');
});

fs.rmSync(OUT, { recursive: true, force: true });
console.log('\n' + (allBit ? 'ALL CONTROLS BIT' : 'SOME CONTROLS DID NOT BITE'));
process.exit(allBit ? 0 : 1);
