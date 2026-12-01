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
const wait = ms => new Promise(r => setTimeout(r, ms));

const FEATURES = [['chat', 'Chat', 3], ['flags', 'Nightly flags', 5, true], ['photos', 'Photos', 2], ['emails', 'Booking emails', 4], ['inbox', 'Inbox sorting', 4],
  ['brief', 'Briefings and reviews', 5], ['packing', 'Packing', 5], ['meals', 'Meals', 5], ['tripideas', 'Trip ideas', 5], ['gifts', 'Gifts', 5], ['ideas', 'Suggestions', 99], ['web', 'Web checks', 5]]
  .map(f => ({ id: f[0], n: f[1], d: 'about ' + f[1], phase: f[2], partial: !!f[3], ready: f[2] <= 3 }));
const DATA = mode => ({ ok: true, phaseShipped: 3, spentToday: 0.03, learned: { photos: { stores: 2, lines: 14, fields: 1, active: 16, review: 1 }, chat: { stores: 0, lines: 0, fields: 0, phrases: 5, active: 5, review: 0 } },
  settings: { mode, primary: 'claude', backup: 'gemini', models: { claude: { fast: 'claude-haiku-4-5', smart: 'claude-sonnet-4-6' }, gemini: { fast: 'gemini-2.5-flash-lite', smart: 'gemini-2.5-flash' } },
    cap: 0.25, capAction: 'backup', failN: 3, failWindowMin: 10, retryMin: 15, notify: true, never: {} },
  models: { claude: [{ id: 'claude-sonnet-4-6', n: 'Claude Sonnet 4.6', in: 3, out: 15 }, { id: 'claude-haiku-4-5', n: 'Claude Haiku 4.5', in: 1, out: 5 }],
    gemini: [{ id: 'gemini-2.5-flash', n: 'Gemini 2.5 Flash', in: 0.3, out: 2.5 }, { id: 'gemini-2.5-flash-lite', n: 'Gemini 2.5 Flash-Lite', in: 0.1, out: 0.4 }] },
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
    const mount = mode => page.evaluate(({ D }) => {
      window.__posts = []; window.__D = D;
      window.fetch = (url, opt) => { const u = new URL(url), a = u.searchParams.get('action');
        if (opt && opt.method === 'POST') { const b = JSON.parse(opt.body); window.__posts.push(b);
          if (b.action === 'ai_test') return Promise.resolve({ json: () => Promise.resolve({ ok: true, provider: b.provider, model: 'gemini-2.5-flash', ms: 800 }) });
          const d = JSON.parse(JSON.stringify(window.__D)); if (b.changes && b.changes.ai_mode) d.settings.mode = b.changes.ai_mode; window.__D = d;
          return Promise.resolve({ json: () => Promise.resolve(d) }); }
        return Promise.resolve({ json: () => Promise.resolve(a === 'ai_settings' ? window.__D : { ok: true }) }); };
      const root = document.getElementById('root'); if (root) root.style.display = 'none';
      document.querySelectorAll('#aiprobe').forEach(n => n.remove());
      const host = document.createElement('div'); host.id = 'aiprobe'; host.style.padding = '0 12px'; document.body.prepend(host);
      ReactDOM.createRoot(host).render(React.createElement(SysAiPanel, { apiUrl: 'https://vera.test/exec', apiToken: 't' }));
    }, { D: DATA(mode) });
    await mount('on'); await wait(400);
    const txt = sel => page.$eval('#aiprobe ' + sel, n => n.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');
    check(L + ': says only you see it and it applies to everyone', /Only you see this page\. What you set here applies to everyone, Victoria included\./.test(await txt('.sys-ai')));
    const status = await txt('.ai-status');
    check(L + ': status line: AI on with the models, and readiness', /AI on: Claude Sonnet 4\.6, backup Gemini 2\.5 Flash/.test(status) && /Ready without AI: 2 of 12 features \(plus nightly flags, partly\)/.test(status), status);
    check(L + ': readiness bar shows phase 3 of 5', /2 of 12 features work without AI.*Next: phase 4/.test(await txt('.ai-ready')) && (await page.$$eval('#aiprobe .ai-ready div[style*="height: 8px"]', ns => ns.filter(n => n.style.background.indexOf('74, 222, 128') !== -1).length)) === 3, await txt('.ai-ready'));
    check(L + ': Chat runs on Claude Sonnet (blue)', /Claude Sonnet 4\.6/.test(await txt('.ai-row-chat')) && await page.$eval('#aiprobe .ai-row-chat td:nth-child(2) span', n => n.style.color) === 'rgb(138, 180, 248)');
    check(L + ': photos use the fast model', /Claude Haiku 4\.5/.test(await txt('.ai-row-photos')));
    check(L + ': photos say how they read without AI, and what was learned', /Reads the text with Google Drive, then your learned rules/.test(await txt('.ai-row-photos')) && /2 stores, 14 item lines, 1 label · 1 to review/.test(await txt('.ai-learned-photos')) && /5 phrasings/.test(await txt('.ai-learned-chat')) && /Understands set commands/.test(await txt('.ai-row-chat')) && (await txt('.ai-learned-emails')) === '—');
    check(L + ': not-ready features say when their no-AI version comes', /Pauses without AI\. No-AI version comes in phase 4\./.test(await txt('.ai-row-emails')) && /Rule checks only\. Written notes come in phase 5\./.test(await txt('.ai-row-flags')) && /Needs AI\./.test(await txt('.ai-row-ideas')));
    check(L + ': Never AI is greyed out until the phase, and open for Photos', await page.$eval('#ai-never-emails option[value="never"]', o => o.disabled && /from phase 4/.test(o.textContent)) && await page.$eval('#ai-never-photos option[value="never"]', o => !o.disabled) && await page.$eval('#ai-never-chat option[value="never"]', o => !o.disabled));
    check(L + ': Claude spend in blue, Gemini in gold', await page.$eval('#aiprobe .ai-spend-claude div:nth-child(2)', n => n.style.color) === 'rgb(138, 180, 248)' && await page.$eval('#aiprobe .ai-spend-gemini div:nth-child(2)', n => n.style.color) === 'rgb(232, 180, 74)');
    check(L + ': requests kept from going out are counted', /Without AI this month 4/i.test(await txt('.ai-spend')));
    check(L + ': Balanced is the selected preset (blue), Budget is gold', await page.$eval('#aiprobe .ai-preset-balanced', n => n.style.borderColor) === 'rgb(138, 180, 248)' && await page.$eval('#aiprobe .ai-preset-budget div', n => n.style.color) === 'rgb(232, 180, 74)');
    check(L + ': air-gap checklist shows both keys present', /Keys in VERA: Claude ✓ Gemini ✓/i.test(await txt('.ai-gap')) && /VERA never moves keys on its own/.test(await txt('.ai-gap')));
    check(L + ': the Gemini card warns about the free tier', /paid Gemini key/.test(await txt('.ai-prov-gemini')));
    // AI off asks first while features would pause
    await page.click('#aiprobe .ai-mode-off'); await wait(150);
    const ask = await txt('.ai-off-ask');
    check(L + ': AI off asks first and lists what will pause', /8 features will pause until their phase ships/.test(ask) && /Booking emails \(phase 4\)/.test(ask) && !/Photos \(phase|Chat \(phase/.test(ask) && (await page.evaluate(() => window.__posts.length)) === 0, ask);
    await page.click('#aiprobe .ai-off-yes'); await wait(300);
    check(L + ': …confirming saves ai_mode off', JSON.stringify(await page.evaluate(() => window.__posts[0])) === JSON.stringify({ action: 'ai_settings_set', changes: { ai_mode: 'off' } }));
    check(L + ': …and the status says what is paused', /AI off: 8 features paused until their phase ships/.test(await txt('.ai-status')) && /Paused/.test(await txt('.ai-row-emails')));
    // presets and models
    await page.click('#aiprobe .ai-preset-budget'); await wait(300);
    const pb = await page.evaluate(() => window.__posts[window.__posts.length - 1]);
    check(L + ': a preset saves its models and turns AI on', pb.changes.ai_mode === 'on' && pb.changes.ai_primary === 'gemini' && pb.changes.ai_model_gemini_smart === 'gemini-2.5-flash');
    await page.selectOption('#ai-claude-smart', 'claude-haiku-4-5'); await wait(300);
    check(L + ': changing a model saves just that', JSON.stringify((await page.evaluate(() => window.__posts[window.__posts.length - 1])).changes) === JSON.stringify({ ai_model_claude_smart: 'claude-haiku-4-5' }));
    await page.click('#aiprobe .ai-test-gemini'); await wait(300);
    check(L + ': Test reports the reply time', /Gemini: replied in 0\.8s/.test(await txt('.ai-said')));
    await page.click('#aiprobe .ai-swap'); await wait(300);
    check(L + ': swap saves both roles', JSON.stringify((await page.evaluate(() => window.__posts[window.__posts.length - 1])).changes) === JSON.stringify({ ai_primary: 'gemini', ai_backup: 'claude' }));
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check(L + ': no sideways scroll on the page', !wide);
    check(L + ': no script errors', errs.length === 0, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
