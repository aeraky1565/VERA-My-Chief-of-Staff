// Chat without AI on the screen (#260 phase 3): in the full (ChatPanel) and lite (ChatLiteView)
// dashboards at phone and desktop width, a reply given without AI shows a "Without AI" note and the
// suggestions as chips on the latest reply; tapping a chip sends that text; a confirmation shows
// Yes / Cancel; an AI reply has neither. Invented data, a faked server.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_PAGES_ROOT || process.env.VERA_ROOT || REPO;
const LITE = fs.readFileSync(path.join(ROOT, 'docs/dashboard-lite.html'), 'utf8');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const vendor = { 'react.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react.min.js'), 'utf8'), 'react-dom.production.min.js': fs.readFileSync(path.resolve(ROOT, 'docs/react-dom.min.js'), 'utf8'),
    'babel.min.js': fs.readFileSync(require.resolve('@babel/standalone/babel.min.js'), 'utf8') };
  for (const kind of ['full', 'lite']) for (const width of [390, 1280]) {
    const L = kind + ' ' + width; console.log('\n' + kind + ' dashboard @ ' + width + 'px');
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    if (kind === 'lite') {
      await page.route('**/*', r => { const u = r.request().url();
        for (const n of Object.keys(vendor)) if (u.includes(n)) return r.fulfill({ contentType: 'application/javascript', body: vendor[n] });
        if (u.startsWith('https://vera.test/')) return r.fulfill({ contentType: 'text/html', body: LITE });
        return r.fulfill({ contentType: 'application/json', body: '{"ok":false}' }); });
      await page.addInitScript(() => { localStorage.setItem('vera_url', 'https://vera.test/exec'); localStorage.setItem('vera_token', 't'); localStorage.removeItem('vera_lite_chat'); });
      await page.goto('https://vera.test/dashboard-lite.html', { waitUntil: 'networkidle' });
    } else await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'domcontentloaded' });
    const comp = kind === 'full' ? 'ChatPanel' : 'ChatLiteView';
    await page.waitForFunction(c => typeof window[c] === 'function', comp, { timeout: 15000 }).catch(() => {});
    await page.evaluate(comp => {
      window.__sent = [];
      // The server: without AI. "delete task passport" asks to confirm; "yes" deletes; anything else is a help reply.
      const reply = m => /^delete/i.test(m) ? { ok: true, noAi: true, reply: 'Delete the task “Renew passport”? Reply yes to confirm.', suggestions: ['Yes', 'Cancel'] }
        : /^yes$/i.test(m) ? { ok: true, noAi: true, reply: 'Deleted the task “Renew passport”.', suggestions: ['Today', 'Tasks', 'Help'] }
        : /^ai$/i.test(m) ? { ok: true, reply: 'An answer from AI.' }
        : { ok: true, noAi: true, reply: 'I didn’t catch that without AI. Try one of these, or say “help”.', suggestions: ['Today', 'Tasks', 'Help'] };
      window.apiGet = (u, t, p) => { window.__sent.push(p.message); return Promise.resolve(reply(p.message)); };
      window.apiPost = (u, t, b) => { window.__sent.push(b.message); return Promise.resolve(reply(b.message)); };
      const root = document.getElementById('root'); if (root) root.style.display = 'none';
      const host = document.createElement('div'); host.id = 'cprobe'; document.body.prepend(host);
      const Wrap = () => { const [m, setM] = React.useState([]); const [i, setI] = React.useState('');
        return React.createElement(window[comp], { apiUrl: 'https://vera.test/exec', apiToken: 't', messages: m, setMessages: setM, input: i, setInput: setI }); };
      ReactDOM.createRoot(host).render(React.createElement(comp === 'ChatPanel' ? Wrap : window[comp], { apiUrl: 'https://vera.test/exec', apiToken: 't' }));
    }, comp);
    await wait(300);
    const say = async t => {
      const box = await page.$('#cprobe textarea') || await page.$('#cprobe input[type="text"]') || await page.$('#cprobe input:not([type])');
      await box.fill(t); await box.press('Enter'); await wait(400);
    };
    const chips = () => page.$$eval('#cprobe .chat-noai-chip', ns => ns.map(n => n.textContent));
    await say('blah');
    check(L + ': a reply without AI says so', (await page.$$('#cprobe .chat-noai-note')).length === 1 && /Without AI/.test(await page.$eval('#cprobe .chat-noai-note', n => n.textContent)));
    check(L + ': its suggestions are chips', JSON.stringify(await chips()) === JSON.stringify(['Today', 'Tasks', 'Help']), JSON.stringify(await chips()));
    await page.$$eval('#cprobe .chat-noai-chip', ns => ns.find(n => n.textContent === 'Tasks').click()); await wait(400);
    check(L + ': tapping a chip sends its text', JSON.stringify(await page.evaluate(() => window.__sent)) === JSON.stringify(['blah', 'Tasks']));
    check(L + ': only the latest reply keeps its chips', (await page.$$('#cprobe .chat-noai-chips')).length === 1 && (await page.$$('#cprobe .chat-noai-note')).length === 2);
    await say('delete task passport');
    check(L + ': a confirmation shows Yes and Cancel', JSON.stringify(await chips()) === JSON.stringify(['Yes', 'Cancel']));
    await page.$$eval('#cprobe .chat-noai-chip', ns => ns.find(n => n.textContent === 'Yes').click()); await wait(400);
    check(L + ': Yes sends "Yes"', (await page.evaluate(() => window.__sent)).slice(-1)[0] === 'Yes' && /Deleted the task/.test(await page.$eval('#cprobe', n => n.innerText)));
    await say('ai');
    check(L + ': an AI reply has no note and no chips', (await chips()).length === 0 && /An answer from AI\./.test(await page.$eval('#cprobe', n => n.innerText)));
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(L + ': no sideways scroll', wide <= 1, String(wide));
    check(L + ': no page errors', errs.length === 0, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
