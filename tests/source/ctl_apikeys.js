// Negative controls for test_apikeys.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_apikeys_out');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const S = ['Neighborhood.js'], FULL = ['docs/app.js', 'docs/index.html'], ALL = FULL.concat(['docs/dashboard-lite.html']);
const M = ['Movement.js'], W = ['WebApp.js'], LT = ['docs/dashboard-lite.html'], BOTH = FULL.concat(LT);
const V = ['Voting.js'];
const SETF = ['Settings.js'];
const CONTROLS = [
  ["the bundle wins over Script Properties", swapIn(SETF, "    if (v && String(v).trim()) return String(v).trim();\n", "")],
  ["the bundle is never read", swapIn(SETF, "    return b[name] ? String(b[name]) : '';\n  } catch (e) { return ''; }\n}", "    return '';\n  } catch (e) { return ''; }\n}")],
  ["a key with spaces is accepted", swapIn(SETF, "  if (/\\s/.test(t)) return { error:", "  if (false) return { error:")],
  ["the list sends the value back", swapIn(SETF, "ends: v ? v.slice(-4) : '' };", "ends: v };")],
  ["any key name can be saved", swapIn(SETF, "  if (!VERA_API_KEYS_.some(function(k) { return k[0] === name; })) return { ok: false, error: 'Unknown key.' };\n  var c = veraCleanKey_", "  var c = veraCleanKey_")],
  ["a saved key becomes its own Script Property", swapIn(SETF, "  b[name] = c.value;\n  props.setProperty(VERA_KEYS_PROP_, JSON.stringify(b));", "  props.setProperty(name, c.value);")],
  ["no shadow note", swapIn(SETF, "' Script Properties also has one, and that one is used.' : ''", "'' : ''")],
  ["an empty bundle stays behind", swapIn(SETF, "if (Object.keys(b).length) props.setProperty(VERA_KEYS_PROP_, JSON.stringify(b)); else props.deleteProperty(VERA_KEYS_PROP_);", "props.setProperty(VERA_KEYS_PROP_, JSON.stringify(b));")],
  ["voting has no Maps fallback", swapIn(['Voting.js'], "  try { return PropertiesService.getScriptProperties().getProperty('GOOGLE_STATIC_MAPS_API_KEY') || ''; } catch (e) { return ''; }", "  return '';")],
  ["anyone can list keys", swapIn(['WebApp.js'], "return jsonOut_(peopleOwnerOnly_() || webApiKeys_());", "return jsonOut_(webApiKeys_());")],
  ["a folder can't be checked", swapIn(['Features.js'], "    catch (e) { try { var d = DriveApp.getFolderById(id);", "    catch (e) { try { var d = DriveApp.getFolderByIdX(id);")],
  ["the key box shows the key", swapIn(FULL, "h('input',{type:'password',autoComplete:'off',className:'cf-apiin'", "h('input',{type:'text',autoComplete:'off',className:'cf-apiin'")],
  ["no toast after Save", swapIn(FULL, "p.showToast(d.message);setDraft(", "setDraft(")],
];
const T = 'test_apikeys.js';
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
