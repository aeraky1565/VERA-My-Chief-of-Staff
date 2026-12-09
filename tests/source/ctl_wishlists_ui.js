// Negative controls for the Wish Lists screen (WishListsView): put back ONE wrong behaviour at a
// time and confirm test_wishlists_ui.js catches it. Skipped where there is no browser.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_wishui');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.split(from).join(to); };
const ui = (from, to) => b => ({ 'docs/app.js': swap(b['docs/app.js'], from, to), 'docs/index.html': swap(b['docs/index.html'], from, to), 'docs/dashboard-lite.html': swap(b['docs/dashboard-lite.html'], from, to) });
const TEST = 'test_wishlists_ui.js';
const CONTROLS = [
  ['a gift on a wish is listed again under Also getting', ui("var extra = gifts.filter(function(g) { return !g.forWish; });", "var extra = gifts;")],
  ['no double-up warning', ui("dup: (w.matches || []).length > 1", "dup: false")],
  ['a row with nobody buying reads as claimed', ui("var state = m ? (nb ? 'open' : m.wrapped", "var state = m ? (false ? 'open' : m.wrapped")],
  ['links do not open in a new tab', ui("e('a', { className: 'wl-lk' + (guessed ? ' guess' : ''), href: url, target: '_blank',", "e('a', { className: 'wl-lk' + (guessed ? ' guess' : ''), href: url, target: '_self',")],
  ['no shop chip', ui("'↗ ' + wlHost_(url)", "''")],
  ['last year’s ideas not shown', ui("var y = cur(p), last = isUp ? yOf(p, shown - 1) : null;", "var y = cur(p), last = null;")],
  ['the ribbon opens Everyone, not the first person', ui("var at = view || (people[0] ? 'p:' + people[0].person : 'everyone');", "var at = view || 'everyone';")],
  ['Needs a buyer filter keeps everything', ui("if (fBuyer === 'nobody' && !g.nobody) return;", "")],
  ['the person pill counts only open wishes', ui("head(e('span', { className: 'wl-pill ' + (y.unclaimed ? 'open' : 'bought') }, y.unclaimed ? y.unclaimed + ' not claimed' : 'all claimed')),", "head(e('span', { className: 'wl-pill ' + (y.open ? 'open' : 'bought') }, y.open ? y.open + ' not claimed' : 'all claimed')),")],
  ['the ribbon tag counts only open wishes', ui("y.unclaimed ? y.unclaimed + ' not claimed' : 'all claimed', !em && (y.unclaimed > 0 || y.dups > 0)); }),", "y.open ? y.open + ' not claimed' : 'all claimed', !em && (y.open > 0 || y.dups > 0)); }),")],
  ['rows with nobody buying go back under Also getting', ui("extra: sort(extra.filter(function(g) { return !g.stocking && !g.nobody; })), nobodyRows: extra.filter(function(g) { return !g.stocking && g.nobody; }),", "extra: sort(extra.filter(function(g) { return !g.stocking; })), nobodyRows: [],")],
  ['the ring ignores rows with nobody buying', ui("var n = y ? y.wish.length + (y.nobodyExtra || 0) : 0;", "var n = y ? y.wish.length : 0;")],
  ['ours to wrap counts unbought gifts', ui("if (g.ours && g.purchased && !g.wrapped) tot.wrap++;", "if (g.ours && !g.wrapped) tot.wrap++;")],
];
const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  if (!HAS_BROWSER) { console.log('\n=== CONTROL: ' + name + '  (skipped: no browser here)'); return; }
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  fs.readdirSync(path.join(SRC_DIR, 'docs')).forEach(f => { const s = path.join(SRC_DIR, 'docs', f), d = path.join(OUT, 'docs', f); if (!fs.existsSync(d) && fs.statSync(s).isFile()) fs.copyFileSync(s, d); });
  const r = cp.spawnSync('node', [TEST], { cwd: __dirname, encoding: 'utf8', timeout: 900000, env: Object.assign({}, process.env, { VERA_ROOT: OUT, VERA_PAGES_ROOT: OUT, VERA_CTL_FAST: '1' }) });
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
