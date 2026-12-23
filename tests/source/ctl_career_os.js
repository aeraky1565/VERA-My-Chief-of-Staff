// Negative controls for test_career_os.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_career_os_out');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const S = ['Neighborhood.js'], FULL = ['docs/app.js', 'docs/index.html'], ALL = FULL.concat(['docs/dashboard-lite.html']);
const M = ['Movement.js'], W = ['WebApp.js'], LT = ['docs/dashboard-lite.html'], BOTH = FULL.concat(LT);
const V = ['Voting.js'];
const CO = ['CareerOs.js'];
const CONTROLS = [
  ["a folder link isn't read", swapIn(CO, "m = t.match(/\\/folders\\/([A-Za-z0-9_-]{20,})/) || t.match(", "m = t.match(")],
  ["any kind is accepted", swapIn(CO, "  if (COS_KINDS_.indexOf(kind) === -1) return { error: 'unknown kind \"' + s(x.kind, 20) + '\"' };\n", "")],
  ["a win needs no statement", swapIn(CO, "    if (!it.statement) return { error: 'a win needs a statement' };\n", "")],
  ["an unknown track is trusted", swapIn(CO, "    if (it.track && carTrackIds_().indexOf(it.track) === -1) it.track = '';\n    if (it.moveType", "    if (it.moveType")],
  ["v2 is read", swapIn(CO, "    if (h.version !== 1) { out.errors.push('CAREER-OS v' + h.version + ' isn’t supported; VERA reads v1.'); return; }\n", "")],
  ["a duplicate id counts twice", swapIn(CO, "      if (seen[c.item.id]) return;   // the same id twice: the first one counts\n", "")],
  ["decided items come back", swapIn(CO, "  (blocks || []).forEach(function(b) { b.items.forEach(function(it) { if (!done[it.id]) out.push(it); }); });", "  (blocks || []).forEach(function(b) { b.items.forEach(function(it) { out.push(it); }); });")],
  ["the memo line every weekend", swapIn(CO, "  if (lastBlockIso && cosDays_(lastBlockIso, sundayIso) < COS_DUE_DAYS_) return '';\n", "")],
  ["no ideas on the first Sunday", swapIn(CO, "  if (d.getDate() <= 7) adds.push('ideas');\n", "")],
  ["no strategy at quarter end", swapIn(CO, "  if ((qEnd - d) / 86400000 < 14) adds.push('strategy');\n", "")],
  ["the snapshot every night", swapIn(CO, "  if (day === 6) {\n    var w = cosWriteSnapshot_('saturday', now);", "  if (true) {\n    var w = cosWriteSnapshot_('saturday', now);")],
  ["a new snapshot file each time", swapIn(CO, "  var file = cosFindDoc_(inputs, COS_SNAPSHOT_PATH_[1]);", "  var file = null;")],
  ["the snapshot isn't Markdown", swapIn(CO, "    s.lines.forEach(function(l) { out.push('- ' + String(l)", "    s.lines.forEach(function(l) { out.push(String(l)")],
  ["a linked career-os folder isn't recognised", swapIn(CO, "  if (folder.getName() === COS_DIR_) return folder;\n", "")],
  ["the Outbox is read from the folder top", swapIn(CO, "    var box = cosSub_(dir, COS_OUTBOX_PATH_[0], false);\n    var fs", "    var box = dir;\n    var fs")],
  ["titles aren't grouped", swapIn(['Career.js'], "key = track + '|' + title.toLowerCase();", "key = track + '|' + r.title;")],
  ["no pay range per title", swapIn(CO, "      if (g.lo !== null) bits.push(", "      if (false) bits.push(")],
  ["every title listed", swapIn(CO, "    gs.slice(0, COS_TITLES_MAX_).forEach(", "    gs.forEach(")],
  ["no 90-day section", swapIn(CO, "  sections.push({ h: 'TESS jobs by title, last 90 days'", "  if (false) sections.push({ h: 'TESS jobs by title, last 90 days'")],
  ["the oldest map block counts", swapIn(CO, "  var st = starts[starts.length - 1];", "  var st = starts[0];")],
  ["any track is a map station", swapIn(CO, "  if (carTrackIds_().indexOf(st.track) === -1) return { error: '\"' + st.title + '\" needs a track (fpa, pmo, tx or bp)' };\n", "")],
  ["the map isn't read nightly", swapIn(CO, "  var mp = cosReadMap_();\n", "  var mp = { read: false };\n")],
  ["the view drops the map", swapIn(CO, "           map: { date: mp.date || '', stations: mp.stations || [], focus: mp.focus || null, errors: mp.errors || [] },\n", "")],
  ["criterion and grade proposals refused", swapIn(CO, "var COS_KINDS_          = ['win', 'ladder', 'network', 'intent', 'criterion', 'grade'];", "var COS_KINDS_          = ['win', 'ladder', 'network', 'intent'];")],
  ["outbox-*.md not read", swapIn(CO, "cosFilesMatching_(box, /^outbox(-[A-Za-z0-9._-]+)?\\.md$/)", "cosFilesMatching_(box, /^outbox\\.md$/)")],
  ["the oldest map file counts", swapIn(CO, "if (!f || x.getLastUpdated() > f.getLastUpdated()) f = x;", "if (!f || x.getLastUpdated() < f.getLastUpdated()) f = x;")],
  ["a grade accept writes nothing", swapIn(CO, "    var gr = webCareerSetOverride_(", "    var gr = { ok: true } || webCareerSetOverride_(")],
  ["the focus is dropped", swapIn(CO, "    if (!out.focus.items.length) delete out.focus;", "    delete out.focus;")],
  ["a station's rubric is dropped", swapIn(CO, "  st.rubric = (Array.isArray(x.rubric) ? x.rubric : [])", "  st.rubric = ([])")],
  ["focus evidence cut short", swapIn(CO, "evidence: t(x.evidence, 400)", "evidence: t(x.evidence, 160)")],
  ["proposal reasons cut short", swapIn(CO, "it.newName = s(x.newName, 100); it.why = s(x.why, 600);", "it.newName = s(x.newName, 100); it.why = s(x.why, 300);")],
  ["no decisions in the snapshot", swapIn(CO, "  sections.push({ h: 'Outbox decisions', lines:", "  if (false) sections.push({ h: 'Outbox decisions', lines:")],
  ["a win loses its criterion", swapIn(CO, "criterionIds: crit ? [crit.id] : [], source: 'Career OS' }", "criterionIds: [], source: 'Career OS' }")],
  ["a network touch wipes the contact", swapIn(CO, "contact: { id: c.id, name: c.name, title: c.title, org: c.org, role: c.role, tracks: c.tracks, canDo: c.canDo,\n                                                   warmth: c.warmth, lastTouch: c.lastTouch, nextIntent", "contact: { id: c.id, name: c.name, nextIntent")],
  ["Decline writes the item", swapIn(CO, "  if (body.accept !== true) { cosDecide_(it, 'declined');", "  if (false) { cosDecide_(it, 'declined');")],
  ["a decision isn't remembered", swapIn(CO, "  carStateSet_('os_decisions', list.slice(-COS_DECISIONS_MAX_));\n", "")],
  ["the type and date get marked", swapIn(CO, "var body = Object.assign({}, it); delete body.id; delete body.kind; delete body.date;", "var body = Object.assign({}, it);")],
  ["off without a folder still runs", swapIn(CO, "  if (!cosOn_()) return 'off';\n", "")],
  ["no memo line in the email", swapIn(['WeekendPlanner.js'], "  if (extras.career) rows.push(", "  if (false) rows.push(")],
  ["anyone can decide", swapIn(['WebApp.js'], "return jsonOut_(peopleOwnerOnly_() || webCareerOsDecide_(body));", "return jsonOut_(webCareerOsDecide_(body));")],
  ["the snapshot step isn't marked automatic", swapIn(FULL, "carExStep(1,true,CAR_EX_OS,'VERA writes the snapshot'", "carExStep(1,false,CAR_EX_OS,'VERA writes the snapshot'")],
  ["no Career OS section", swapIn(FULL, "    carH(CarOsBox,{cos:cos,busy:b,onDecide:osDecide,onSnapshot:osSnapshot}),\n", "")],
  ["no ROLE-MATCH paste box", swapIn(FULL, "      carH(CarPasteFlow,{id:'car-paste-role'", "      false&&carH(CarPasteFlow,{id:'car-paste-role'")],
  ["no Accept call", swapIn(FULL, "onClick:function(){onDecide(it,true);}},\"Accept\")", "onClick:function(){}},\"Accept\")")],
  ["no message after a decision", swapIn(FULL, "call({action:'career_os_decide',id:it.id,accept:accept},async function(r){setMsg(r.message);", "call({action:'career_os_decide',id:it.id,accept:accept},async function(r){")],
];
const T = 'test_career_os.js';
let allBit = true;
const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const ui = Object.keys(patch).some(f => f.startsWith('docs/'));
  if (ui && !HAS_BROWSER) { console.log('\n=== CONTROL: ' + name + '  (skipped: no browser here)'); return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  fs.readdirSync(path.join(SRC_DIR, 'docs')).forEach(f => { const s = path.join(SRC_DIR, 'docs', f), d = path.join(OUT, 'docs', f); if (!fs.existsSync(d) && fs.statSync(s).isFile()) fs.copyFileSync(s, d); });
  const r = cp.spawnSync('node', [T], { cwd: __dirname, encoding: 'utf8', timeout: 600000, env: Object.assign({}, process.env, { VERA_ROOT: OUT, VERA_CTL_FAST: '1' }) });
  const out = (r.stdout || '') + (r.stderr || '');
  const fails = (out.match(/^  FAIL .*$/gm) || []).length;
  console.log('\n=== CONTROL: ' + name);
  if (r.status !== 0 && !fails) { console.log('  !! CRASHED'); console.log(out.split('\n').slice(-6).join('\n')); allBit = false; return; }
  if (!fails) { console.log('  !! NOTHING BIT'); allBit = false; return; }
  console.log('  ' + fails + ' bit');
});
fs.rmSync(OUT, { recursive: true, force: true });
console.log('\n' + (allBit ? 'ALL CONTROLS BIT' : 'SOME CONTROLS DID NOT BITE'));
process.exit(allBit ? 0 : 1);
