// Negative controls for test_versions.js and test_versions_ui.js (#261, #262: Full, Lite, Guest):
// break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_versions');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html', 'docs/guest.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const P = ['People.js'], G = ['GuestPage.js'], W = ['WebApp.js'];
const FULL = ['docs/app.js', 'docs/index.html'], BOTH = ['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'], LITE = ['docs/dashboard-lite.html'], GH = ['docs/guest.html'];
const T = 'test_versions.js', U = 'test_versions_ui.js';
const CONTROLS = [
  ['a guest’s code never ends', T, swapIn(P, "return !!(end && today && String(today).slice(0, 10) > end);", "return false;")],
  ['the owner can be a guest', T, swapIn(P, "if (v === 'guest' && !p.owner) return 'guest';", "if (v === 'guest') return 'guest';")],
  ['ended guests stay forever', T, swapIn(P, "return !isNaN(end) && (now - end) / 86400000 > GUEST_KEEP_DAYS_;", "return false;")],
  ['a guest can add an end date already passed', T, swapIn(P, "    if (ends < today) return { ok: false, error: 'The end date has already passed' };\n    if (from && from > ends)", "    if (from && from > ends)")],
  ['End now leaves the code working', T, swapIn(P, "y.setUTCDate(y.getUTCDate() - 1);", "y.setUTCDate(y.getUTCDate() + 1);")],
  ['a new guest column ignores what they see', T, swapIn(P, "      if (g) accessGuestTicks_(plan.values, n, peopleGuestSees_(g.guestSees));", "")],
  ['the split puts everyone in both tabs', T, swapIn(P, "if (!w || w === 'both' || w === v) cols.push(i);", "cols.push(i);")],
  ['the split keeps the prefix', T, swapIn(P, "return c === 2 ? id.slice(v.length + 1) : r[c] == null ? '' : r[c];", "return r[c] == null ? '' : r[c];")],
  ['per-version ids come back without their version', T, swapIn(P, "if (id && prefix && id.indexOf(':') === -1) id = prefix + ':' + id;", "")],
  ['the old tab isn’t renamed after the split', T, swapIn(P, "  try { old.setName(ACCESS_OLD_TAB_); } catch (e) {}", "")],
  ['a version change leaves the new tab without them', T, swapIn(P, "    if (!p.owner && (accessSheet_(false, ACCESS_TABS_.full) || accessSheet_(false, ACCESS_TABS_.lite))) { try { accessAddColumn_(d, view); } catch (e) {} }\n", "")],
  ['rename skips the per-version tabs', T, swapIn(P, "var tabs = [ACCESS_TAB_, ACCESS_TABS_.full, ACCESS_TABS_.lite, ACCESS_TABS_.guest];", "var tabs = [ACCESS_TAB_];")],
  ['the owner isn’t told the sheet is unsplit', T, swapIn(P, "  if (who.owner && split !== null) out.accessSplit = split;", "")],
  ['the daily stamp blocks the first split', T, swapIn(FULL, "if(last!==today||d.accessSplit===false){", "if(last!==today){")],
  ['whoami lets everyone switch', T, swapIn(P, "canSwitch: !!who.owner,", "canSwitch: true,")],
  ['people on Full or Lite carry a code too', T, swapIn(P, "    out.code = p.guestCode || '';", "    out.code = p.guestCode || '';\n  }\n  if (true) {\n    out.code = out.code || 'x';")],
  ['a guest may call any route', T, swapIn(G, "return GUEST_ROUTES_.indexOf(String(action || '')) !== -1 ? '' : 'Guests can only open the guest page';", "return '';")],
  ['an ended guest may still tick', T, swapIn(G, "if (who.ended) return action === 'guest_home' ? '' : 'This link has ended';", "")],
  ['doGet forgets the guest lock', T, swapIn(W, "  const guestNo = guestGate_(_veraWho_, action);   // GuestPage.js (#261): a guest's code opens the guest page only\n  if (guestNo) return errOut_(guestNo, 403);", "")],
  ['a private line reaches the guest', T, swapIn(G, "  if (r.private === true) return true;\n", "")],
  ['money sections reach the guest', T, swapIn(G, "    if (GUEST_NOT_RE_.test(where)) return;\n    if (GUEST_WIFI_RE_", "    if (GUEST_WIFI_RE_")],
  ['every chore is a sitter job', T, swapIn(G, "if (!c || !c.ID || !guestYes_(c[CH_SITTER_COL_])) return;", "if (!c || !c.ID) return;")],
  ['Access · Guest is ignored', T, swapIn(G, "var on = function(id) { return !hid['guest:' + id]; };", "var on = function(id) { return true; };")],
  ['a guest can tick any chore', T, swapIn(G, "if (!chore || !guestYes_(chore[CH_SITTER_COL_])) return { ok: false, error: 'That isn’t one of your jobs' };", "if (!chore) return { ok: false, error: 'That isn’t one of your jobs' };")],
  ['the preview ticks for real', T, swapIn(G, "if (!who || who.view !== 'guest') return { ok: false, error: who && who.owner ? 'Previewing: nothing you tick here counts' : 'Guests only' };", "if (!who) return { ok: false, error: 'Guests only' };")],
  ['an ended guest still gets the house', T, swapIn(G, "  if (ended) return out;   // \"This link has ended\": nothing else", "")],
  ['anyone may preview a guest', T, swapIn(G, "if (who && who.owner && as) return", "if (who && as) return")],
  ['the sitter tick isn’t saved', T, swapIn(W, "      if (p.sitter != null && p.sitter !== '') sheet.getRange(i + 1, chCol_(sheet, 'For Sitter') + 1).setValue(String(p.sitter) === 'true');", "")],
  ['the pill for everyone', U, swapIn(FULL, "who&&who.canSwitch&&React.createElement(VersionPill", "who&&React.createElement(VersionPill")],
  ['lite keeps Full people and guests', U, swapIn(LITE, "      if (goTo) { veraGo_(goTo, apiToken); return; }\n", "")],
  ['switching overwrites another person’s sign-in', U, swapIn(BOTH, "if(k&&token&&!localStorage.getItem(k))localStorage.setItem(k,token);", "if(k&&token)localStorage.setItem(k,token);")],
  ['the switch isn’t remembered', U, swapIn(BOTH, "var go=function(to){veraSetHomePref_(to);", "var go=function(to){")],
  ['the menu closes as it changes', U, swapIn(BOTH, "document.addEventListener('pointerdown',off);return function(){document.removeEventListener('pointerdown',off);};", "document.addEventListener('click',off);return function(){document.removeEventListener('click',off);};")],
  ['the QR code holds the wrong link', U, swapIn(FULL, "var q=qrcode(0,'M');q.addData(String(text||''),'Byte');", "var q=qrcode(0,'M');q.addData(String(text||'').replace('GUES','GUEZ'),'Byte');")],
  ['Text the link without the code', U, swapIn(FULL, "+'&c='+encodeURIComponent(code||'');}", "+'&c=';}")],
  ['the guest form forgets the extra jobs', U, swapIn(FULL, "var all=job.trim()?jobs.concat([job.trim()]):jobs;", "var all=[];")],
  ['ended guests offered Text the link', U, swapIn(FULL, "g.ended?h(\"div\",{style:{display:'flex',gap:6,flexWrap:'wrap'}},h(\"button\",{className:\"pp-guest-renew\"", "false?h(\"div\",{style:{display:'flex',gap:6,flexWrap:'wrap'}},h(\"button\",{className:\"pp-guest-renew\"")],
  ['the code stays in the address bar', U, swapIn(GH, "try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}", "")],
  ['a preview can tick', U, swapIn(GH, "+ (PREVIEW ? ' disabled' : '') +", "+")],
  ['the ended page still shows jobs', U, swapIn(GH, "    app.innerHTML = out.join(''); bar.hidden = true; return;\n  }", "  }")],
];
let allBit = true;
const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
CONTROLS.forEach(([name, T, mut]) => {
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
