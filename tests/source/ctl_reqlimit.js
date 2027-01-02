// Negative controls for test_reqlimit.js: break ONE rule of the dashboards' request limiter and
// confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_reqlimit_out');
const FILES = ['docs/app.js', 'docs/dashboard-lite.html'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => {
  if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70));
  return src.split(from).join(to);
};
const T = 'test_reqlimit.js', A = 'docs/app.js', Li = 'docs/dashboard-lite.html';
const both = (from, to) => b => ({ [A]: swap(b[A], from, to), [Li]: swap(b[Li], from, to) });
const one = (f, from, to) => b => ({ [f]: swap(b[f], from, to) });

const CONTROLS = [
  ['60 out at once', both('var VERA_MAX_REQ_=12,', 'var VERA_MAX_REQ_=60,')],
  ['the same read makes two requests', both("var key=(!options||!options.method||options.method==='GET')?url:'';", "var key='';")],
  ['POSTs shared too', both("var key=(!options||!options.method||options.method==='GET')?url:'';", "var key=url;")],
  ['callers share one answer object', both('return veraReqSame_[key].then(function(j){return JSON.parse(JSON.stringify(j));});', 'return veraReqSame_[key];')],
  ['a failure keeps its place', both('return fetch(url,options).finally(veraSlotDone_);', 'return fetch(url,options).then(function(r){veraSlotDone_();return r;});')],
  ['answers kept after they come back', both('if(veraReqSame_[key]===p)delete veraReqSame_[key];', '')],
  ['retry ignored', both('if(!retry)throw err;', 'throw err;')],
  ['always retries', both('if(!retry)throw err;', '')],
  ['the two copies differ', one(Li, 'var VERA_MAX_REQ_=12,', 'var VERA_MAX_REQ_=8,')],
  ['flags wait in the queue', both("VERA_REQ_FIRST_=['status','flags','tasks','summaries']", "VERA_REQ_FIRST_=['status','tasks','summaries']")],
  ['nothing skips the queue', both("var once=function(){return first?fetch(url,options):", "var once=function(){return false?fetch(url,options):")],
  ['POSTs skip the queue too', both("first=!!key&&VERA_REQ_FIRST_", "first=VERA_REQ_FIRST_")],
  ['a skipped read frees a place it never took', both("return first?fetch(url,options):", "return first?fetch(url,options).finally(veraSlotDone_):")],
  ['lite apiGet skips the limiter', one(Li, "  const json = await veraFetchJson_(makeUrl(apiUrl, token, params), { cache: 'no-store' }, false);", "  const json = await (await fetch(makeUrl(apiUrl, token, params), { cache: 'no-store' })).json();")],
  ['full apiPost skips the limiter', one(A, "const json=await veraFetchJson_(url.toString(),{method:'POST',body:JSON.stringify(body)},true);", "const json=await (await fetch(url.toString(),{method:'POST',body:JSON.stringify(body)})).json();")],
].map(c => [c[0], c[1], T]);

let allBit = true;
CONTROLS.forEach(function(c) {
  const name = c[0], test = c[2];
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
  const env = Object.assign({}, process.env, { VERA_ROOT: OUT });
  const r = cp.spawnSync('node', [test], { cwd: __dirname, encoding: 'utf8', env });
  const out = (r.stdout || '') + (r.stderr || '');
  const fails = (out.match(/^  FAIL .*$/gm) || []).map(s => s.replace(/^  FAIL /, '').trim().split('  — ')[0]);
  const crashed = r.status !== 0 && fails.length === 0;
  console.log('\n=== CONTROL: ' + name + '  (' + test + ')');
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
