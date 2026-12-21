// Negative controls for System › Checks › Tests (TestsPage.js, the morning email's and the
// weekend memo's test modes, and the page itself): put back ONE wrong behaviour at a time and
// confirm test_testspage.js (server) or test_testspage_ui.js (screen) catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_testspage_out');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html', 'docs/react.min.js', 'docs/react-dom.min.js'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.split(from).join(to); };
const on = (f, from, to) => b => ({ [f]: swap(b[f], from, to) });
const ui = (from, to) => b => ({ 'docs/app.js': swap(b['docs/app.js'], from, to), 'docs/index.html': swap(b['docs/index.html'], from, to) });
const SRV = 'test_testspage.js', UI = 'test_testspage_ui.js', T = 'TestsPage.js', CO = 'Co' + 'de.js', WP = 'WeekendPlanner.js';
const CONTROLS = [
  // the gates
  ['a warning outranks a failure', on(T, "var top = off[0] || bad[0] || warn[0];", "var top = off[0] || warn[0] || bad[0];"), SRV],
  ['something you turned off shows red when anything else is wrong', on(T, "var top = off[0] || bad[0] || warn[0];", "var top = bad[0] || off[0] || warn[0];"), SRV],
  ['the morning email ignores Notifications', on(T, "c.push(dl === 'off' ? trCheck_('off', 'Notifications › Morning email is Off', 'notifications')", "c.push(false ? trCheck_('off', 'Notifications › Morning email is Off', 'notifications')"), SRV],
  ['Notifications Off is red again', on(T, "trCheck_('off', 'Notifications › Morning email is Off', 'notifications')", "trCheck_('bad', 'Notifications › Morning email is Off', 'notifications')"), SRV],
  ['the Feature Flags planner switch is red again', on(T, "trCheck_('off', 'Weekend planner is off in Feature Flags', 'flags')", "trCheck_('bad', 'Weekend planner is off in Feature Flags', 'flags')"), SRV],
  ['a step off in Feature Flags is red again', on(T, "trCheck_('off', 'Its step is off: ' + off + ' is off in Feature Flags', 'flags')", "trCheck_('bad', 'Its step is off: ' + off + ' is off in Feature Flags', 'flags')"), SRV],
  ['the 6 AM line names what you turned off', on(T, "var bad = ((r && r.items) || []).filter(function(i) { return i.lvl === 'bad'; });", "var bad = ((r && r.items) || []).filter(function(i) { return i.lvl === 'bad' || i.lvl === 'off'; });"), SRV],
  ['switched-off items aren’t counted', on(T, "var n = { ok: 0, warn: 0, bad: 0, off: 0 };", "var n = { ok: 0, warn: 0, bad: 0 };"), SRV],
  ['a missing trigger is fine', on(T, "trCheck_('bad', 'Its trigger is missing (morningNudge)', 'setup')", "trCheck_('ok', 'Its trigger is missing (morningNudge)', 'setup')"), SRV],
  ['an unreadable calendar is fine', on(T, "trCheck_('bad', 'The calendar can’t be read'", "trCheck_('ok', 'The calendar can’t be read'"), SRV],
  ['the memo reads its switch in capitals only (not as the sender does)', on(T, "if (trCfgOff_(cfg, 'reminders_enabled', true))", "if (trCfgOff_(cfg, 'reminders_enabled'))"), SRV],
  ['the memo’s cooldown is ignored', on(T, "if (env.memoLast && next.getTime() - env.memoLast.getTime() < 9000 * 60000)", "if (false)"), SRV],
  ['a step off in Feature Flags is ignored', on(T, "var off = env.stepOff('checkPreTripBriefings_');", "var off = '';"), SRV],
  ['the next weekly run can be today, already past', on(T, "  if (d <= now) d.setDate(d.getDate() + 7);\n", "\n"), SRV],
  ['the morning check runs every hour', on(T, "if (have && have.day === today && have.auto) return null;", ""), SRV],
  ['the morning check never says when something is red', on(T, "  if (line) { try { sendSlackLog_(line); } catch (e) {} }\n", "\n"), SRV],
  // the test sends write nothing
  ['the morning test sends the travel-day emails too', on(CO, "  if (!T) {\n    morningCrumb_('checkAndSendTravelDayBriefings_', mStart0);\n    try { checkAndSendTravelDayBriefings_(); }", "  if (true) {\n    morningCrumb_('checkAndSendTravelDayBriefings_', mStart0);\n    try { checkAndSendTravelDayBriefings_(); }"), SRV],
  ['the morning test clears what waited for the email', b => { const s = b[CO]; const i = s.indexOf("    // A test: to you, by email, marked TEST; nothing cleared or recorded as sent.\n    if (T) {"); const j = s.indexOf('    var morningCh = getNotifChannel_', i); if (i < 0 || j < 0) throw new Error('anchor'); const blk = s.slice(i, j); return { [CO]: s.slice(0, i) + s.slice(j).replace("      if (typeof notifHeldClear_ === 'function') notifHeldClear_();\n", "      if (typeof notifHeldClear_ === 'function') notifHeldClear_();\n" + blk) }; }, SRV],
  ['the morning test records the heartbeat', on(CO, "    if (T) { try { PropertiesService.getScriptProperties().deleteProperty('MORNING_TEST_STEP'); } catch (e2) {} return; }", "    if (false) { }"), SRV],
  ['the memo test writes its history', on(WP, "  if (isTest) dryRun = true;\n", "\n"), SRV],
  ['the memo test is stopped by the switch', on(WP, "if (!isTest && String(cfg['weekend_planner_enabled']", "if (String(cfg['weekend_planner_enabled']"), SRV],
  ['the test routes are open to anyone', on('WebApp.js', "case 'test_memo_send':     return jsonOut_(peopleOwnerOnly_() || webTestMemoSend_());", "case 'test_memo_send':     return jsonOut_(webTestMemoSend_());"), SRV],
  // the page
  ['Home alerts on things you turned off', ui("function trBad_(d){return d&&d.items?d.items.filter(function(i){return i.lvl==='bad';}):[];}", "function trBad_(d){return d&&d.items?d.items.filter(function(i){return i.lvl==='bad'||i.lvl==='off';}):[];}"), UI],
  ['the Overview hides the off count', ui("n.off?pill('off',n.off+' off',TEST_LVL_.off):null", "null"), UI],
  ['an off card says it won’t go out', ui("it.lvl==='off'?'Off · you turned it off':", "it.lvl==='off'?'Won’t go out':"), UI],
  ['an off card sends you to fix it, not turn it on', ui("(it.lvl==='off'?'Turn it on in ':'Fix it in ')", "('Fix it in ')"), UI],
  ['a folder of off items looks red', ui("list.some(function(i){return i.lvl==='bad';})?'bad':", "list.some(function(i){return i.lvl==='bad'||i.lvl==='off';})?'bad':"), UI],
  ['it opens on Emails, not Overview', ui("var _f=React.useState('overview'),folder=_f[0]", "var _f=React.useState('emails'),folder=_f[0]"), UI],
  ['a row doesn’t open its card', ui("function open(k){setFolder(TF_[(by[k]||{}).group]||'emails');", "function open(k){return;setFolder(TF_[(by[k]||{}).group]||'emails');"), UI],
  ['the memo test sends without asking', ui("testSendRow_(h,sending,function(){if(sending)return;setResult(null);setErr('');setAsk(true);},'test-memo-send'", "testSendRow_(h,sending,function(){if(sending)return;setResult(null);setErr('');doSend();},'test-memo-send'"), UI],
  ['the away edition asks about a cost it doesn’t have', ui("if(ed==='today'){setAsk(true);return;}doSend();", "setAsk(true);"), UI],
  ['no fix link', ui("fix&&props.go&&h('button',{type:'button',className:'test-fix'", "false&&h('button',{type:'button',className:'test-fix'"), UI],
  ['Refresh now reads the kept result', ui("call('tests_ready',refresh?{refresh:'1'}:{})", "call('tests_ready',{})"), UI],
  ['Home has no dot', ui("b.id==='home'&&homeBad>0?h('i',{className:'full-bar-dot'", "false?h('i',{className:'full-bar-dot'"), UI],
  ['Home’s line shows when all is well', ui("var bad=trBad_(useTestsAlert_(props.apiUrl,props.apiToken));if(!bad.length)return null;", "var bad=trBad_(useTestsAlert_(props.apiUrl,props.apiToken));if(!bad.length)bad=[{title:'—'}];"), UI],
  // release 2: Slack & check-ins, Scheduled jobs
  ['a check-in ignores Notifications', on(T, "c.push(env.delivery(key) === 'off' ? trCheck_('off',", "c.push(false ? trCheck_('off',"), 'test_testspage_slack.js'],
  ['a switched-off check-in is red again', on(T, "c.push(env.delivery(key) === 'off' ? trCheck_('off',", "c.push(env.delivery(key) === 'off' ? trCheck_('bad',"), 'test_testspage_slack.js'],
  ['the evening check-in is called the gym check-in again', on(T, "(which === 'morning' ? 'Morning check-in' : 'Evening check-in') + ' is Off'", "(which === 'morning' ? 'Morning check-in' : 'Gym check-in') + ' is Off'"), 'test_testspage_slack.js'],
  ['a check-in ignores the Slack app refusing', on(T, "trCheck_('bad', 'VERA’s Slack app doesn’t answer'", "trCheck_('ok', 'VERA’s Slack app doesn’t answer'"), 'test_testspage_slack.js'],
  ['only the hourly check is as good as the 15-minute one', on(T, "return trCheck_('warn', 'Only the hourly check runs it", "return trCheck_('ok', 'Only the hourly check runs it"), 'test_testspage_slack.js'],
  ['away is ignored for check-ins', on(T, "  if (env.holds(key)) c.push(", "  if (false) c.push("), 'test_testspage_slack.js'],
  ['the cap is ignored', on(T, "c.push(sent >= cap ? trCheck_('warn',", "c.push(false ? trCheck_('warn',"), 'test_testspage_slack.js'],
  ['a cut-off night is fine', on(T, "if (st === 'Failed' || st === 'Cut off') return trCheck_('bad', label", "if (st === 'Failed' || st === 'Cut off') return trCheck_('ok', label"), 'test_testspage_slack.js'],
  ['a job with no trigger is fine', on(T, "var ck = !has ? trCheck_('bad', j[1] + ': its trigger is missing', 'setup')", "var ck = !has ? trCheck_('ok', j[1] + ': its trigger is missing', 'setup')"), 'test_testspage_slack.js'],
  ['a test tap is recorded like a real one', on('Slack.js', "  if (actionId.indexOf('test__') === 0) { if (typeof trSlackTestTap_ === 'function') trSlackTestTap_(payload); return; }\n", "\n"), 'test_testspage_slack.js'],
  ['test buttons keep their real actions', on(T, "e.action_id = (TR_TEST_PREFIX_ + id + '__' + e.action_id).slice(0, 255);", "e.action_id = e.action_id;"), 'test_testspage_slack.js'],
  ['a test tap isn’t kept for the page', on(T, "    st.reply = { at: new Date().toISOString(), label: label, action: t.action };\n", "\n"), 'test_testspage_slack.js'],
  ['a job says it won’t go out', ui("it.lvl==='bad'?(it.group==='jobs'?'Won’t run fully':'Won’t go out')", "it.lvl==='bad'?'Won’t go out'"), 'test_testspage_slack_ui.js'],
  ['a row always opens Emails', ui("function open(k){setFolder(TF_[(by[k]||{}).group]||'emails');", "function open(k){setFolder('emails');"), 'test_testspage_slack_ui.js'],
  ['the check-in never stops asking', ui("if(x&&x.ok&&x.reply){stop();", "if(x&&x.ok&&x.reply){"), 'test_testspage_slack_ui.js'],
  ['a check-in shows no round trip', ui("st==='done'&&d&&d.reply&&h('div',{key:'d',className:'test-ci-done'", "false&&h('div',{key:'d',className:'test-ci-done'"), 'test_testspage_slack_ui.js'],
  ['a #vera-logs fallback says it was a DM', ui("function testWhere_(d){return d.where==='logs'?", "function testWhere_(d){return false?"), 'test_testspage_slack_ui.js'],
  ['the push sends the first kind whatever you pick', ui("props.call('test_push_send',{kind:kind})", "props.call('test_push_send',{kind:'act'})"), 'test_testspage_slack_ui.js'],
  // release 3: Connections, Dry runs
  ['a failing paid service reads as fine', on(T, "var bad = rows.filter(function(r) { return (r.consecutiveFailures || 0) > 0; });", "var bad = [];"), 'test_testspage_dry.js'],
  ['Connections is left out of the morning check', on(T, "  if (env.connRows) items.push(trConnItem_(env.connRows));\n", "\n"), 'test_testspage_dry.js'],
  ['the dry run drops nothing the night would', on(T, "    if (seen.has(p)) { dupes.push({ flag: f.flag, key: f.key || '', why: 'already raised before' }); return; }\n", "\n"), 'test_testspage_dry.js'],
  ['the fuzzy check ignores what changed', on(T, "if (f.key && !f.changed && similar(f.key, seen))", "if (f.key && similar(f.key, seen))"), 'test_testspage_dry.js'],
  ['the dry run writes the held list', on(T, "    kept = hb.keep; held =", "    try { veraStoreSet_('FQ_HELD', '[]'); } catch (x) {} kept = hb.keep; held ="), 'test_testspage_dry.js'],
  ['a birthday matches part of a name', on(T, "return String(r.person || '').trim().toLowerCase() === want ||", "return String(r.person || '').trim().toLowerCase().indexOf(want) === 0 ||"), 'test_testspage_dry.js'],
  ['a changed birthday date goes unnoticed', on(T, "    else if (row.mmdd !== ev.mmdd) out.fix.push(", "    else if (false) out.fix.push("), 'test_testspage_dry.js'],
  ['an unsure email is processed', on(T, "  if (c < HIGH_CONF) return { route: 'hold',", "  if (false) return { route: 'hold',"), 'test_testspage_dry.js'],
  ['the parse dry run marks the email read', on(T, "  var r = trParseRoute_(res, match);\n", "  var r = trParseRoute_(res, match); markProcessed_(cand.id, cand.subject, 'test', 'test', '');\n"), 'test_testspage_dry.js'],
  ['the ARIA test row is left behind', on(T, "if (String(ids[i][0]) === id) { sh.deleteRow(i + 2); return true; }", "if (String(ids[i][0]) === id) { return true; }"), 'test_testspage_dry.js'],
  ['the flag dry run runs without asking', ui("onClick:function(){if(!busy){setRes(null);setErr('');setAsk(true);}},style:TEST_BTN_(busy)},busy?'Running the checks…'", "onClick:function(){if(!busy){go();}},style:TEST_BTN_(busy)},busy?'Running the checks…'"), 'test_testspage_dry_ui.js'],
  ['the uncovered rule checks aren’t mentioned', ui("res.notCovered>0&&h('span',{className:'test-dry-cover'", "false&&h('span',{className:'test-dry-cover'"), 'test_testspage_dry_ui.js'],
  ['the parser reads the first email whatever you pick', ui("pick==='paste'?{text:text.slice(0,1500)}:{id:pick}", "{id:(list&&list[0]||{}).id}"), 'test_testspage_dry_ui.js'],
  ['Check again reads the morning result', ui("props.call('test_connections',{})", "Promise.resolve({ok:true,rows:list})"), 'test_testspage_dry_ui.js'],
];
const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
let allBit = true;
CONTROLS.forEach(([name, mut, test]) => {
  if (/_ui\.js$/.test(test) && !HAS_BROWSER) { console.log('\n=== CONTROL: ' + name + '  (skipped: no browser here)'); return; }
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', [test], { cwd: __dirname, encoding: 'utf8', timeout: 900000, env: Object.assign({}, process.env, { VERA_ROOT: OUT, VERA_PAGES_ROOT: OUT, VERA_CTL_FAST: '1' }) });
  const out = (r.stdout || '') + (r.stderr || '');
  const fails = (out.match(/^  FAIL .*$/gm) || []).length;
  console.log('\n=== CONTROL: ' + name + '  (' + test + ')');
  if (r.status !== 0 && !fails) { console.log('  !! CRASHED'); console.log(out.split('\n').slice(-6).join('\n')); allBit = false; return; }
  if (!fails) { console.log('  !! NOTHING BIT'); allBit = false; return; }
  console.log('  ' + fails + ' bit');
});
fs.rmSync(OUT, { recursive: true, force: true });
console.log(allBit ? '\nALL CONTROLS BIT' : '\nSOME CONTROLS DID NOT BITE');
process.exit(allBit ? 0 : 1);
