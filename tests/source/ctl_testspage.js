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
  ['a warning outranks a failure', on(T, "return bad.length ? { lvl: 'bad'", "return warn.length ? { lvl: 'warn', why: warn[0].text, fix: warn[0].fix } : bad.length ? { lvl: 'bad'"), SRV],
  ['the morning email ignores Notifications', on(T, "c.push(dl === 'off' ? trCheck_('bad', 'Notifications › Morning email is Off', 'notifications')", "c.push(false ? trCheck_('bad', 'Notifications › Morning email is Off', 'notifications')"), SRV],
  ['a missing trigger is fine', on(T, "trCheck_('bad', 'Its trigger is missing (morningNudge)', 'setup')", "trCheck_('ok', 'Its trigger is missing (morningNudge)', 'setup')"), SRV],
  ['an unreadable calendar is fine', on(T, "trCheck_('bad', 'The calendar can’t be read'", "trCheck_('ok', 'The calendar can’t be read'"), SRV],
  ['the memo reads its switch in capitals only (not as the sender does)', on(T, "if (trCfgOff_(cfg, 'reminders_enabled', true))", "if (trCfgOff_(cfg, 'reminders_enabled'))"), SRV],
  ['the memo’s cooldown is ignored', on(T, "if (env.memoLast && next.getTime() - env.memoLast.getTime() < 9000 * 60000)", "if (false)"), SRV],
  ['a step off in Feature Flags is ignored', on(T, "var off = env.stepOff('checkPreTripBriefings_');", "var off = '';"), SRV],
  ['the next weekly run can be today, already past', on(T, "  if (d <= now) d.setDate(d.getDate() + 7);\n", "\n"), SRV],
  ['the morning check runs every hour', on(T, "if (have && have.day === today && have.auto) return null;", ""), SRV],
  ['the morning check never says when something is red', on(T, "  if (line) { try { sendSlackLog_(line); } catch (e) {} }\n", "\n"), SRV],
  // the test sends write nothing
  ['the morning test sends the travel-day emails too', on(CO, "  if (!T) {\n    try { checkAndSendTravelDayBriefings_(); }", "  if (true) {\n    try { checkAndSendTravelDayBriefings_(); }"), SRV],
  ['the morning test clears what waited for the email', b => { const s = b[CO]; const i = s.indexOf("    // A test: to you, by email, marked TEST; nothing cleared or recorded as sent.\n    if (T) {"); const j = s.indexOf('    var morningCh = getNotifChannel_', i); if (i < 0 || j < 0) throw new Error('anchor'); const blk = s.slice(i, j); return { [CO]: s.slice(0, i) + s.slice(j).replace("      if (typeof notifHeldClear_ === 'function') notifHeldClear_();\n", "      if (typeof notifHeldClear_ === 'function') notifHeldClear_();\n" + blk) }; }, SRV],
  ['the morning test records the heartbeat', on(CO, "    if (T) { try { PropertiesService.getScriptProperties().deleteProperty('MORNING_TEST_STEP'); } catch (e2) {} return; }", "    if (false) { }"), SRV],
  ['the memo test writes its history', on(WP, "  if (isTest) dryRun = true;\n", "\n"), SRV],
  ['the memo test is stopped by the switch', on(WP, "if (!isTest && String(cfg['weekend_planner_enabled']", "if (String(cfg['weekend_planner_enabled']"), SRV],
  ['the test routes are open to anyone', on('WebApp.js', "case 'test_memo_send':     return jsonOut_(peopleOwnerOnly_() || webTestMemoSend_());", "case 'test_memo_send':     return jsonOut_(webTestMemoSend_());"), SRV],
  // the page
  ['it opens on Emails, not Overview', ui("var _f=React.useState('overview'),folder=_f[0]", "var _f=React.useState('emails'),folder=_f[0]"), UI],
  ['a row doesn’t open its card', ui("function open(k){setFolder('emails');", "function open(k){return;setFolder('emails');"), UI],
  ['the memo test sends without asking', ui("testSendRow_(h,sending,function(){if(sending)return;setResult(null);setErr('');setAsk(true);},'test-memo-send'", "testSendRow_(h,sending,function(){if(sending)return;setResult(null);setErr('');doSend();},'test-memo-send'"), UI],
  ['the away edition asks about a cost it doesn’t have', ui("if(ed==='today'){setAsk(true);return;}doSend();", "setAsk(true);"), UI],
  ['no fix link', ui("fix&&props.go&&h('button',{type:'button',className:'test-fix'", "false&&h('button',{type:'button',className:'test-fix'"), UI],
  ['Refresh now reads the kept result', ui("call('tests_ready',refresh?{refresh:'1'}:{})", "call('tests_ready',{})"), UI],
  ['Home has no dot', ui("b.id==='home'&&homeBad>0?h('i',{className:'full-bar-dot'", "false?h('i',{className:'full-bar-dot'"), UI],
  ['Home’s line shows when all is well', ui("var bad=trBad_(useTestsAlert_(props.apiUrl,props.apiToken));if(!bad.length)return null;", "var bad=trBad_(useTestsAlert_(props.apiUrl,props.apiToken));if(!bad.length)bad=[{title:'—'}];"), UI],
];
const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
let allBit = true;
CONTROLS.forEach(([name, mut, test]) => {
  if (test === UI && !HAS_BROWSER) { console.log('\n=== CONTROL: ' + name + '  (skipped: no browser here)'); return; }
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
