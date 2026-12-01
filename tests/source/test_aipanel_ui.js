// System › Settings › 🧠 AI (#260, phase 2 live: photos read without AI) in the full dashboard at phone and desktop width, on
// invented data: the status line and readiness bar, phase-1 "Paused" features, Never AI greyed
// out until a feature's phase, AI off asking first when features would pause, presets and models
// saving through ai_settings_set, Test, colours (Claude blue, Gemini gold), and the key checklist.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_PAGES_ROOT || process.env.VERA_ROOT || REPO;
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const wait = ms => new Promise(r => setTimeout(r, ms));

const FEATURES = [['chat', 'Chat', 3], ['flags', 'Nightly flags', 5, true, '5a'], ['photos', 'Photos', 2], ['emails', 'Booking emails', 4], ['inbox', 'Inbox sorting', 4],
  ['brief', 'Briefings and reviews', 5, false, '5a'], ['packing', 'Packing', 5, false, '5b'], ['meals', 'Meals', 5, false, '5b'], ['tripideas', 'Trip ideas', 5, false, '5b'], ['gifts', 'Gifts', 5, false, '5b'], ['ideas', 'Suggestions', 99], ['web', 'Web checks', 5, false, '5c']]
  .map(f => ({ id: f[0], n: f[1], d: 'about ' + f[1], phase: f[2], pl: f[4] || String(f[2]), partial: !!f[3], ready: f[2] <= 4 || f[4] === '5a' }));
const DATA = mode => ({ ok: true, phaseShipped: 4, partsShipped: ['5a'], next: '5b', spentToday: 0.03, learned: { photos: { stores: 2, lines: 14, fields: 1, active: 16, review: 1 }, chat: { stores: 0, lines: 0, fields: 0, phrases: 5, active: 5, review: 0 }, emails: { emails: 3, review: 0 }, inbox: { senders: 41, review: 2 } },
  settings: { mode, primary: 'claude', backup: 'gemini', models: { claude: { fast: 'claude-haiku-4-5', smart: 'claude-sonnet-4-6' }, gemini: { fast: 'gemini-flash-lite-latest', smart: 'gemini-flash-latest' } },
    cap: 0.25, capAction: 'backup', failN: 3, failWindowMin: 10, retryMin: 15, notify: true, never: {} },
  models: { claude: [{ id: 'claude-sonnet-4-6', n: 'Claude Sonnet 4.6', in: 3, out: 15 }, { id: 'claude-haiku-4-5', n: 'Claude Haiku 4.5', in: 1, out: 5 }],
    gemini: [{ id: 'gemini-flash-latest', n: 'Gemini Flash (latest)', in: 4, out: 20, est: true }, { id: 'gemini-flash-lite-latest', n: 'Gemini Flash-Lite (latest)', in: 4, out: 20, est: true }, { id: 'gemini-2.5-flash', n: 'Gemini 2.5 Flash', in: 0.3, out: 2.5, unavailable: true }] },
  tasks: { chat: { tier: 'smart', f: 'chat' }, receipt_read: { tier: 'fast', f: 'photos' }, flags: { tier: 'smart', f: 'flags' } },
  features: FEATURES, keys: { claude: true, gemini: true }, downUntil: { claude: 0, gemini: 0 }, health: { claude: { lastSuccess: 1 }, gemini: {} },
  usage: { today: {}, month: { claude: { c: 40, i: 200000, o: 30000, usd: 1.05 }, gemini: { c: 2, i: 1000, o: 100, usd: 0.001 } }, noaiMonth: 4 } });

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  for (const width of [390, 1280]) {
    const L = 'AI page ' + width;
    console.log('\n' + L);
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof SysAiPanel === 'function', null, { timeout: 15000 }).catch(() => {});
    const mount = (mode, extra) => page.evaluate(({ D }) => {
      window.__posts = []; window.__D = D; window.__busy = { ok: true, running: [], soon: [] };
      window.fetch = (url, opt) => { const u = new URL(url), a = u.searchParams.get('action');
        if (opt && opt.method === 'POST') { const b = JSON.parse(opt.body); window.__posts.push(b);
          if (b.action === 'ai_test') return Promise.resolve({ json: () => Promise.resolve(b.provider === 'claude' ? { ok: false, error: 'Claude: HTTP 401 · invalid x-api-key' } : { ok: true, provider: b.provider, model: 'gemini-flash-latest', ms: 800 }) });
          const d = JSON.parse(JSON.stringify(window.__D)); d.switch = {};
          if (b.action === 'ai_settings_set' && b.changes) {
            const sw = (b.changes.ai_mode && b.changes.ai_mode !== d.settings.mode) ? { from: { on: 'AI on', backup: 'Backup only', off: 'AI off' }[d.settings.mode], to: { on: 'AI on', backup: 'Backup only', off: 'AI off' }[b.changes.ai_mode] } : null;
            const busy = window.__busy && (window.__busy.running.length || window.__busy.soon.length);
            if (sw && b.when === 'after' && busy) { d.queued = true; d.switch.pending = { from: sw.from, to: sw.to, at: Date.now(), until: Date.now() + 1800000, waitingFor: window.__busy.running.map(r => r.name) }; }
            else { if (b.changes.ai_mode) d.settings.mode = b.changes.ai_mode; if (sw) d.switch.undo = { from: sw.from, to: sw.to, at: Date.now(), until: Date.now() + 300000 }; }
          }
          if (b.action === 'ai_switch_undo') d.settings.mode = 'on';   // back to what it was
          window.__D = d;
          return Promise.resolve({ json: () => Promise.resolve(d) }); }
        if (a === 'ai_busy') return Promise.resolve({ json: () => Promise.resolve(window.__busy || { ok: true, running: [], soon: [] }) });
        return Promise.resolve({ json: () => Promise.resolve(a === 'ai_settings' ? window.__D : { ok: true }) }); };
      const root = document.getElementById('root'); if (root) root.style.display = 'none';
      document.querySelectorAll('#aiprobe').forEach(n => n.remove());
      const host = document.createElement('div'); host.id = 'aiprobe'; host.style.padding = '0 12px'; document.body.prepend(host);
      ReactDOM.createRoot(host).render(React.createElement(SysAiPanel, { apiUrl: 'https://vera.test/exec', apiToken: 't' }));
    }, { D: Object.assign(DATA(mode), extra || {}) });
    await mount('on'); await wait(400);
    const txt = sel => page.$eval('#aiprobe ' + sel, n => n.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');
    check(L + ': says only you see it and it applies to everyone', /Only you see this page\. What you set here applies to everyone, Victoria included\./.test(await txt('.sys-ai')));
    const status = await txt('.ai-status');
    check(L + ': status line: AI on with the models, and readiness', /AI on: Claude Sonnet 4\.6, backup Gemini Flash \(latest\)/.test(status) && /Ready without AI: 6 of 12 features$/.test(status.split('\n').find(x => /Ready without AI/.test(x)) || ''), status);
    check(L + ': readiness bar: 6 of 12, next 5b, 4 phases full and templates a third', /6 of 12 features work without AI · Next: phase 5b/.test(await txt('.ai-ready')) && J(await page.$$eval('#aiprobe .ai-ready div[style*="height: 8px"]', ns => ns.map(n => n.style.background.indexOf('gradient') !== -1 ? 'part' : n.style.background.indexOf('74, 222, 128') !== -1 ? 'full' : 'none'))) === J(['full', 'full', 'full', 'full', 'part']), await txt('.ai-ready'));
    await mount('on', { phaseShipped: 5, partsShipped: ['5a', '5b', '5c'], next: '' }); await wait(400);
    check(L + ': once every phase has shipped, the readiness box is gone and the status line stays', !(await page.$('#aiprobe .ai-ready')) && /Ready without AI/.test(await txt('.ai-status')) && !!(await page.$('#aiprobe .ai-mode-card')));
    await mount('on'); await wait(400);
    check(L + ': flags and briefings say what they do without AI', /plain flags for overdue and due tasks/.test(await txt('.ai-row-flags')) && /Plain summaries from your own data/.test(await txt('.ai-row-brief')));
    check(L + ': Chat runs on Claude Sonnet (blue)', /Claude Sonnet 4\.6/.test(await txt('.ai-row-chat')) && await page.$eval('#aiprobe .ai-row-chat td:nth-child(2) span', n => n.style.color) === 'rgb(138, 180, 248)');
    check(L + ': photos use the fast model', /Claude Haiku 4\.5/.test(await txt('.ai-row-photos')));
    check(L + ': photos say how they read without AI, and what was learned', /Reads the text with Google Drive, then your learned rules/.test(await txt('.ai-row-photos')) && /2 stores, 14 item lines, 1 label · 1 to review/.test(await txt('.ai-learned-photos')) && /5 phrasings/.test(await txt('.ai-learned-chat')) && /Understands set commands/.test(await txt('.ai-row-chat')) && /3 booking senders/.test(await txt('.ai-learned-emails')) && /41 senders · 2 to review/.test(await txt('.ai-learned-inbox')) && (await txt('.ai-learned-brief')) === '—');
    check(L + ': not-ready features say when their no-AI version comes', /Pauses without AI\. No-AI version comes in phase 5b\./.test(await txt('.ai-row-packing')) && /No-AI version comes in phase 5c\./.test(await txt('.ai-row-web')) && /Needs AI\./.test(await txt('.ai-row-ideas')));
    check(L + ': Never AI is greyed out until the phase, and open for Photos', await page.$eval('#ai-never-packing option[value="never"]', o => o.disabled && /from phase 5b/.test(o.textContent)) && await page.$eval('#ai-never-brief option[value="never"]', o => !o.disabled) && await page.$eval('#ai-never-photos option[value="never"]', o => !o.disabled) && await page.$eval('#ai-never-chat option[value="never"]', o => !o.disabled));
    check(L + ': Claude spend in blue, Gemini in gold', await page.$eval('#aiprobe .ai-spend-claude div:nth-child(2)', n => n.style.color) === 'rgb(138, 180, 248)' && await page.$eval('#aiprobe .ai-spend-gemini div:nth-child(2)', n => n.style.color) === 'rgb(232, 180, 74)');
    check(L + ': requests kept from going out are counted', /Without AI this month 4/i.test(await txt('.ai-spend')));
    check(L + ': Balanced is the selected preset (blue), Budget is gold', await page.$eval('#aiprobe .ai-preset-balanced', n => n.style.borderColor) === 'rgb(138, 180, 248)' && await page.$eval('#aiprobe .ai-preset-budget div', n => n.style.color) === 'rgb(232, 180, 74)');
    check(L + ': air-gap checklist shows both keys present', /Keys in VERA: Claude ✓ Gemini ✓/i.test(await txt('.ai-gap')) && /VERA never moves keys on its own/.test(await txt('.ai-gap')));
    check(L + ': the Gemini card warns about the free tier', /paid Gemini key/.test(await txt('.ai-prov-gemini')));
    // Every change confirms in a popup; a mode switch needs its word typed (AiSwitch.js).
    const last = () => page.evaluate(() => window.__posts[window.__posts.length - 1]);
    const posts = () => page.evaluate(() => window.__posts.length);
    const goOn = () => page.$eval('#aiprobe .ai-pop-go', n => !n.disabled);
    await page.click('#aiprobe .ai-mode-off'); await wait(300);
    const pop = await txt('.ai-pop');
    check(L + ': AI off opens the popup: from → to, what pauses, what keeps working, who it affects', /Switch from AI on to AI off\?/.test(pop) && /5 features will pause until their phase ships: Packing, Meals/.test(pop) && /Chat, Nightly flags, Photos, Booking emails, Inbox sorting and Briefings and reviews keep working without AI/.test(pop) && /Victoria included/.test(pop) && (await posts()) === 0, pop);
    check(L + ': nothing running → it says so', /Nothing is running or due in the next 10 minutes/.test(pop));
    check(L + ': the button stays off until OFF is typed', !(await goOn()) && (await page.fill('#aiprobe .ai-pop-type', 'of'), !(await goOn())) && (await page.fill('#aiprobe .ai-pop-type', 'off'), await goOn()));
    await page.click('#aiprobe .ai-pop-cancel'); await wait(200);
    check(L + ': Cancel closes it and saves nothing', !(await page.$('#aiprobe .ai-pop')) && (await posts()) === 0);
    // a job running: switch after it finishes (the default), queued with Cancel
    await page.evaluate(() => { window.__busy = { ok: true, running: [{ fn: 'nightlyRun', name: 'Nightly run', since: Date.now() - 60000 }], soon: [] }; });
    await page.click('#aiprobe .ai-mode-off'); await wait(300);
    check(L + ': a running job is named, and "after it finishes" is chosen', /Running now: Nightly run/.test(await txt('.ai-pop-busy')) && await page.$eval('#aiprobe .ai-pop-after input', n => n.checked) && /Queue the switch/.test(await txt('.ai-pop-go')));
    await page.fill('#aiprobe .ai-pop-type', 'OFF'); await page.click('#aiprobe .ai-pop-go'); await wait(400);
    check(L + ': queued: sends the typed word and when=after', JSON.stringify(await last()) === JSON.stringify({ action: 'ai_settings_set', changes: { ai_mode: 'off' }, typed: 'OFF', when: 'after' }));
    check(L + ': the banner says it waits for the Nightly run, with Cancel', /Switching to AI off once Nightly run finishes/.test(await txt('.ai-pending')) && !!(await page.$('#aiprobe .ai-pending-cancel')));
    await page.click('#aiprobe .ai-pending-cancel'); await wait(400);
    check(L + ': Cancel switch drops it', (await last()).action === 'ai_switch_cancel' && !(await page.$('#aiprobe .ai-pending')));
    // "Switch now" while something runs
    await page.click('#aiprobe .ai-mode-backup'); await wait(300);
    await page.click('#aiprobe .ai-pop-now input'); await page.fill('#aiprobe .ai-pop-type', 'backup'); await page.click('#aiprobe .ai-pop-go'); await wait(400);
    check(L + ': Switch now sends when=now', JSON.stringify(await last()) === JSON.stringify({ action: 'ai_settings_set', changes: { ai_mode: 'backup' }, typed: 'backup', when: 'now' }));
    check(L + ': then Undo shows for 5 minutes', /Switched from AI on to Backup only/.test(await txt('.ai-undo')) && /Undo \(until/.test(await txt('.ai-undo-btn')));
    await page.click('#aiprobe .ai-undo-btn'); await wait(400);
    check(L + ': Undo calls ai_switch_undo', (await last()).action === 'ai_switch_undo');
    await page.evaluate(() => { window.__busy = { ok: true, running: [], soon: [] }; });
    // presets, models, swap
    await page.click('#aiprobe .ai-preset-budget'); await wait(300);
    check(L + ': a preset that changes the primary needs its word (GEMINI)', /Type GEMINI to confirm/.test(await txt('.ai-pop')));
    await page.fill('#aiprobe .ai-pop-type', 'gemini'); await page.click('#aiprobe .ai-pop-go'); await wait(400);
    const pb = await last();
    check(L + ': a preset saves its models and turns AI on', pb.changes.ai_mode === 'on' && pb.changes.ai_primary === 'gemini' && pb.changes.ai_model_gemini_smart === 'gemini-flash-latest' && pb.typed === 'gemini');
    await page.selectOption('#ai-claude-smart', 'claude-haiku-4-5'); await wait(300);
    check(L + ': a model change is one tap: Save, nothing to type', !(await page.$('#aiprobe .ai-pop-type')) && /Save/.test(await txt('.ai-pop-go')) && (await goOn()));
    await page.click('#aiprobe .ai-pop-go'); await wait(400);
    check(L + ': changing a model saves just that', JSON.stringify((await last()).changes) === JSON.stringify({ ai_model_claude_smart: 'claude-haiku-4-5' }));
    await page.click('#aiprobe .ai-test-gemini'); await wait(300);
    check(L + ': the result shows beside the Test button, not at the top', (await txt('.ai-said')) === '' && await page.$eval('#aiprobe .ai-test-result-gemini', n => { const b = n.parentElement.querySelector('button').getBoundingClientRect(), r = n.getBoundingClientRect(); return n.parentElement.classList.contains('ai-test-row') && Math.abs(r.top - b.top) < 40; }));
    check(L + ': …right under that Test button, in green', /✓ Gemini: replied in 0\.8s \(Gemini Flash \(latest\)\)/.test(await txt('.ai-test-result-gemini')) && await page.$eval('#aiprobe .ai-test-result-gemini', n => n.style.color) === 'rgb(74, 222, 128)');
    await page.click('#aiprobe .ai-test-claude'); await wait(400);
    check(L + ': a failed test says why under its button, in red', /✗ Claude: HTTP 401 · invalid x-api-key/.test(await txt('.ai-test-result-claude')) && await page.$eval('#aiprobe .ai-test-result-claude', n => n.style.color) === 'rgb(248, 113, 113)');
    check(L + ': …and the Gemini result stays', /Gemini: replied/.test(await txt('.ai-test-result-gemini')));
    await page.click('#aiprobe .ai-swap'); await wait(300);
    check(L + ': swap needs the new primary typed', /Switch from Claude first to Gemini first\?/.test(await txt('.ai-pop')) && /Type GEMINI/.test(await txt('.ai-pop')));
    await page.fill('#aiprobe .ai-pop-type', 'GEMINI'); await page.click('#aiprobe .ai-pop-go'); await wait(400);
    check(L + ': swap saves both roles', JSON.stringify((await last()).changes) === JSON.stringify({ ai_primary: 'gemini', ai_backup: 'claude' }));
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check(L + ': no sideways scroll on the page', !wide);
    check(L + ': no script errors', errs.length === 0, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
