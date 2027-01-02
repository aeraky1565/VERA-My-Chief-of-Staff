// The dashboards' request limiter (shared word for word by docs/app.js and docs/dashboard-lite.html):
// every request is one Apps Script run, and Google fails runs past 1,000 at once. Checks, with an
// invented fetch: at most 12 requests out together; the header's reads never queued, the rest queued and all answered; the same GET
// asked twice while out makes one request (each caller gets its own copy); POSTs never shared;
// a failed request frees its place; one retry only when asked; and both dashboards' apiGet and
// apiPost go through it. Every URL and answer is invented.
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n))
                             : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));

const START = '// ---- Request limiter: shared word for word', END = '// ---- end request limiter ----';
const block = src => { const a = src.indexOf(START), b = src.indexOf(END); return a === -1 || b === -1 ? '' : src.slice(a, b + END.length); };
const APP = fs.readFileSync(path.join(ROOT, 'docs/app.js'), 'utf8');
const LITE = fs.readFileSync(path.join(ROOT, 'docs/dashboard-lite.html'), 'utf8');
const A = block(APP), L = block(LITE);

console.log('\nthe shared block');
check('the limiter is in both dashboards', !!A && !!L);
check('…word for word the same', A === L);
// One function's own text: from its start to the next function.
const fnSrc = (src, name) => { const i = src.indexOf('async function ' + name + '('); if (i === -1) return ''; const j = src.indexOf('function ', i + 20); return src.slice(i, j === -1 ? src.length : j); };
['apiGet', 'apiPost'].forEach(n => {
  check('full: ' + n + ' goes through the limiter', /veraFetchJson_\(/.test(fnSrc(APP, n)));
  check('lite: ' + n + ' goes through the limiter', /veraFetchJson_\(/.test(fnSrc(LITE, n)));
});

// A fresh copy of the block with an invented fetch the test controls.
function load(opts) {
  const o = opts || {};
  const S = { out: 0, peak: 0, calls: [], pending: [] };
  const fetch = (url, options) => {
    S.calls.push({ url, method: (options && options.method) || 'GET' });
    S.out++; S.peak = Math.max(S.peak, S.out);
    return new Promise((res, rej) => S.pending.push({ url, res: body => { S.out--; res({ json: () => Promise.resolve(body) }); }, rej: e => { S.out--; rej(e); } }));
  };
  const ctx = { fetch, setTimeout: (f) => setTimeout(f, 1), Promise, JSON, Math };
  vm.createContext(ctx);
  vm.runInContext(A + '\nthis.veraFetchJson_=veraFetchJson_;', ctx);
  return { S, get: ctx.veraFetchJson_ };
}
const tick = () => new Promise(r => setTimeout(r, 5));
async function answerAll(S, body) { for (let n = 0; n < 200 && (S.pending.length || S.out); n++) { while (S.pending.length) S.pending.shift().res(body ? body() : { ok: true }); await tick(); } }

(async () => {
  console.log('\nat most 12 out at once');
  {
    const { S, get } = load();
    const got = [];
    for (let i = 0; i < 30; i++) get('https://vera.test/exec?action=a' + i, { cache: 'no-store' }, false).then(j => got.push(j));
    await tick();
    check('30 asked at once → 12 go out, 18 wait', S.calls.length === 12, S.calls.length);
    await answerAll(S);
    check('…all 30 answered in the end', got.length === 30, got.length);
    check('…never more than 12 out together', S.peak === 12, S.peak);
  }

  console.log('\nthe header, flags and tasks never wait');
  {
    const { S, get } = load();
    for (let i = 0; i < 12; i++) get('https://vera.test/exec?action=card' + i, {}, false);
    await tick();
    ['status', 'flags', 'tasks', 'summaries'].forEach(a => get('https://vera.test/exec?token=t&action=' + a, { cache: 'no-store' }, false));
    get('https://vera.test/exec?action=cards_more', {}, false);
    await tick();
    const sent = S.calls.map(c => (/action=([^&]*)/.exec(c.url) || [])[1]);
    check('with 12 cards out, status, flags, tasks and summaries still go straight out', ['status', 'flags', 'tasks', 'summaries'].every(a => sent.indexOf(a) !== -1), sent.join(','));
    check('…while any other read waits its turn', sent.indexOf('cards_more') === -1, sent.join(','));
    check('…and they don’t use up a place in the queue', S.calls.length === 16, S.calls.length);
    // Answer only the four that skipped the queue: the 12 cards are still out, so a 13th still waits.
    for (const a of ['status', 'flags', 'tasks', 'summaries']) { const i = S.pending.findIndex(x => x.url.includes('action=' + a)); S.pending.splice(i, 1)[0].res({ ok: true }); }
    await tick(); await tick();
    check('…and when they come back, the queue still counts the 12 cards out', S.calls.length === 16, S.calls.length);
    await answerAll(S);
  }
  {
    const { S, get } = load();
    for (let i = 0; i < 12; i++) get('https://vera.test/exec?action=card' + i, {}, false);
    await tick();
    get('https://vera.test/exec?token=t&action=flags', { method: 'POST', body: '{}' }, false);
    await tick();
    check('a POST named like one still waits (only reads skip the queue)', S.calls.length === 12, S.calls.length);
    await answerAll(S);
  }

  console.log('\nthe same read twice shares one request');
  {
    const { S, get } = load();
    const u = 'https://vera.test/exec?action=cards';
    const p1 = get(u, { cache: 'no-store' }, false), p2 = get(u, { cache: 'no-store' }, false);
    await tick();
    check('two identical GETs → one request', S.calls.length === 1, S.calls.length);
    await answerAll(S, () => ({ ok: true, list: [1, 2] }));
    const [a, b] = await Promise.all([p1, p2]);
    check('…both get the answer', a.list.length === 2 && b.list.length === 2);
    check('…each its own copy', a !== b);
    get(u, { cache: 'no-store' }, false); await tick();
    check('asked again after it came back → a new request (nothing kept)', S.calls.length === 2, S.calls.length);
    await answerAll(S);
  }

  console.log('\nPOSTs are never shared');
  {
    const { S, get } = load();
    const u = 'https://vera.test/exec?token=t';
    get(u, { method: 'POST', body: '{"a":1}' }, false); get(u, { method: 'POST', body: '{"a":1}' }, false);
    await tick();
    check('two identical POSTs → two requests', S.calls.length === 2, S.calls.length);
    await answerAll(S);
  }

  console.log('\na failed request frees its place');
  {
    const { S, get } = load();
    const errs = [];
    for (let i = 0; i < 12; i++) get('https://vera.test/exec?action=bad' + i, {}, false).catch(e => errs.push(e));
    await tick();
    while (S.pending.length) S.pending.shift().rej(new Error('offline'));
    await tick(); await tick();
    check('12 failures reach their callers', errs.length === 12, errs.length);
    for (let i = 0; i < 12; i++) get('https://vera.test/exec?action=ok' + i, {}, false);
    await tick();
    check('…and the next 12 still go out', S.calls.length === 24, S.calls.length);
    await answerAll(S);
  }

  console.log('\none retry, only when asked');
  {
    const { S, get } = load();
    const p = get('https://vera.test/exec?action=r', {}, true);
    await tick(); S.pending.shift().rej(new Error('offline'));
    for (let n = 0; n < 20 && !S.pending.length; n++) await tick();
    check('with retry: a network error is tried once more', S.calls.length === 2, S.calls.length);
    S.pending.shift().res({ ok: true, v: 7 });
    check('…and its answer comes back', (await p).v === 7);
    let err = null;
    const q = get('https://vera.test/exec?action=s', {}, false).catch(e => { err = e; });
    await tick(); S.pending.shift().rej(new Error('offline')); await q;
    check('without retry: the error comes straight back, no second try', !!err && S.calls.length === 3, S.calls.length);
  }

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
