// The screens for #267, the monthly AI-off drill, over a stubbed fetch at phone and desktop widths:
//  - System › Checks › Tests: the drill card shows the next night (and why it isn't quiet), the last
//    result with what paused and what broke, "Run a drill tonight" / "Fixed: re-test tonight", and
//    "Pick another night" with quiet nights and a date; every save says what happened.
//  - The flag card: quiet nights to tap, a date to set, "Run one tonight"; the broke flag's
//    "Fixed: re-test tonight", greyed once it's set. Invented dates.
const fs = require('fs'), path = require('path');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const wait = ms => new Promise(r => setTimeout(r, ms));

const VIEW = { ok: true, today: '2027-01-11', month: '2027-01', night: '2027-01-12', nightLabel: 'Tue Jan 12', ran: false, quiet: false, why: 'you head out on a trip that day (Lisbon)', tonight: false, retest: false,
  last: { label: 'Wed Dec 9', date: '2026-12-09', ok: true, ran: ['Nightly flags', 'Inbox sorting'], paused: ['Monthly review'], broke: [] },
  suggest: [{ date: '2027-01-17', label: 'Sun Jan 17' }, { date: '2027-01-18', label: 'Mon Jan 18' }] };
const BROKE = Object.assign({}, VIEW, { ran: true, retest: true, quiet: true, why: '', last: { label: 'Tue Jan 12', date: '2027-01-12', ok: false, ran: ['Nightly flags'], paused: [], broke: ['packSync_ — list is empty'] } });

const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
(async () => {
  if (!HAS_BROWSER) { console.log('\n(the screens: skipped, no browser here)\n\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }
  const { chromium } = require('playwright');
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 1200 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'domcontentloaded' });
    await wait(300);
    const mountCard = async (view, reply) => { await page.evaluate(({ view, reply }) => {
      document.querySelectorAll('#root, .modal-overlay, #adprobe').forEach(n => n.remove());
      window.__calls = []; window.__say = [];
      if (!window.__sl) { window.__sl = 1; window.addEventListener('vera-say', e => window.__say.push(e.detail)); }
      const host = document.createElement('div'); host.id = 'adprobe'; document.body.appendChild(host);
      const call = (a, p) => { window.__calls.push(Object.assign({ action: a }, p)); return Promise.resolve(a === 'ai_drill' ? view : (reply[a] || reply)); };
      ReactDOM.createRoot(host).render(React.createElement(AiDrillCard, { call }));
    }, { view, reply }); await wait(250); };
    const txt = s => page.evaluate(s => { const n = document.querySelector('#adprobe ' + s); return n ? n.innerText.replace(/\s+/g, ' ').trim() : null; }, s);
    const click = s => page.evaluate(s => { const n = document.querySelector('#adprobe ' + s); if (!n) throw new Error('no ' + s); n.click(); }, s);
    const has = s => page.evaluate(s => !!document.querySelector('#adprobe ' + s), s);

    console.log('\nthe Tests page card @ ' + width + 'px');
    await mountCard(VIEW, { ai_drill_set: { ok: true, message: '✓ AI-off drill set for Sun Jan 17.', view: { night: '2027-01-17', nightLabel: 'Sun Jan 17', quiet: true, why: '' } },
      ai_drill_tonight: { ok: true, message: '✓ AI-off drill set for tonight. Only the nightly run goes without AI; the report lands in #vera-logs.', view: { tonight: true } } });
    check('the next night, the nightly run only', /Next: Tue Jan 12, the nightly run only/.test(await txt('.ad-next') || ''), await txt('.ad-next'));
    check('…and why it isn’t quiet', /isn’t quiet that night: you head out on a trip that day \(Lisbon\)/.test(await txt('.ad-why') || ''));
    check('the last drill: ran, paused (by name), broke', /Last drill Wed Dec 9: 2 features ran without AI · 1 paused \(no no-AI output\) · 0 broke/.test(await txt('.ad-last') || '') && /Monthly review/.test(await txt('.ad-last')), await txt('.ad-last'));
    check('a passing last drill reads green', /Last one passed/.test(await txt('.ad-pill') || '') && await page.evaluate(() => document.querySelector('#adprobe .ad-card').dataset.state) === 'ok');
    await click('.ad-pick');
    check('Pick another night: the quiet nights and a date', /Sun Jan 17/.test(await txt('.ad-picker') || '') && await has('.ad-date') && await page.evaluate(() => document.querySelector('#adprobe .ad-set').disabled));
    await click('.ad-night');
    let c = await page.evaluate(() => window.__calls.filter(x => x.action === 'ai_drill_set'));
    check('…tapping a night saves it', c.length === 1 && c[0].date === '2027-01-17', JSON.stringify(c));
    await wait(150);
    check('…the card shows the new night, and the picker closes', /Next: Sun Jan 17/.test(await txt('.ad-next') || '') && !(await has('.ad-picker')), await txt('.ad-next'));
    await click('.ad-tonight'); await wait(150);
    c = await page.evaluate(() => window.__calls.filter(x => x.action === 'ai_drill_tonight'));
    const say = await page.evaluate(() => window.__say.map(s => s.msg + (s.bad ? ' (bad)' : '')));
    check('Run a drill tonight: sent, and the toast says what happened', c.length === 1 && say.some(s => /set for tonight/.test(s) && !/bad/.test(s)), JSON.stringify(say));
    check('…the card now says Tonight', /Tonight, the nightly run only/.test(await txt('.ad-next') || ''), await txt('.ad-next'));

    await mountCard(BROKE, { ok: false, error: 'AI is already off, so tonight would prove nothing.' });
    check('something broke: red, the step and why, Fixed: re-test tonight', /Something broke/.test(await txt('.ad-pill') || '') && /packSync_ — list is empty/.test(await txt('.ad-broke') || '') && /Fixed: re-test tonight/.test(await txt('.ad-tonight') || ''));
    check('…ran this month: no Pick another night', !(await has('.ad-pick')));
    await click('.ad-tonight'); await wait(150);
    check('a refusal says why, in red', (await page.evaluate(() => window.__say)).some(s => s.bad && /already off/.test(s.msg)));

    await mountCard(Object.assign({}, VIEW, { today: '2026-12-22', month: '2026-12', night: '', nightLabel: '', quiet: true, why: '', early: true, last: null, upcoming: { date: '2027-01-12', label: 'Tue Jan 12', planned: 'Jan 1' } }), {});
    check('the launch month: the first drill night, when it’s planned, no Pick another night', /First drill: Tue Jan 12, if that night is quiet\. VERA plans it on Jan 1\./.test(await txt('.ad-next') || '') && !(await has('.ad-pick')) && await has('.ad-tonight'), await txt('.ad-next'));

    console.log('\nthe flag card @ ' + width + 'px');
    const mountFlag = async (flag) => { await page.evaluate((flag) => {
      document.querySelectorAll('#adprobe').forEach(n => n.remove());
      window.__acts = [];
      const host = document.createElement('div'); host.id = 'adprobe'; document.body.appendChild(host);
      ReactDOM.createRoot(host).render(React.createElement(FlagCard, { flag, busy: false, today: '2027-01-11', onAction: function() { window.__acts.push([].slice.call(arguments)); }, onGoto() {}, notesOn: true }));
    }, flag); await wait(200); };
    const base = { id: 'F9', key: 'AIDRILL|2027-01', date: '2027-01-11', source: 'System', urgency: 'Medium', auto: true, resolved: false };
    await mountFlag(Object.assign({}, base, { flag: '🔌 Jan 12 isn’t quiet any more', reason: 'On Tue Jan 12 you head out on a trip that day (Lisbon).', aiDrill: { kind: 'pick', tonight: false, suggest: VIEW.suggest, min: '2027-01-11', max: '2027-01-31' } }));
    check('the reason, the quiet nights, a date, Run one tonight', /Lisbon/.test(await txt('.flag-reason') || '') && (await page.evaluate(() => document.querySelectorAll('#adprobe .drill-night').length)) === 2 && await has('.drill-date') && await has('.btn-drill-tonight'));
    await click('.drill-night');
    let a = await page.evaluate(() => window.__acts);
    check('tapping a night sends ai_drill_set with that date', a.length === 1 && a[0][0] === 'ai_drill_set' && a[0][5].date === '2027-01-17', JSON.stringify(a));
    check('Set this night waits for a date', await page.evaluate(() => document.querySelector('#adprobe .drill-pick').disabled));
    await click('.btn-drill-tonight');
    a = await page.evaluate(() => window.__acts);
    check('Run one tonight sends ai_drill_tonight', a.length === 2 && a[1][0] === 'ai_drill_tonight');
    await mountFlag(Object.assign({}, base, { key: 'AIDRILL|2027-01|broke', flag: '🔌 AI-off drill: packSync_ broke without AI', reason: 'packSync_ — list is empty. The rest ran fine.', aiDrill: { kind: 'broke', tonight: false } }));
    await click('.btn-drill-retest');
    a = await page.evaluate(() => window.__acts);
    check('broke: Fixed: re-test tonight sends ai_drill_tonight', a.length === 1 && a[0][0] === 'ai_drill_tonight');
    await mountFlag(Object.assign({}, base, { key: 'AIDRILL|2027-01|broke', flag: '🔌 AI-off drill: packSync_ broke without AI', reason: 'x', aiDrill: { kind: 'broke', tonight: true } }));
    check('…once set: greyed, and it says so', await page.evaluate(() => document.querySelector('#adprobe .btn-drill-retest').disabled) && /Re-test set for tonight/.test(await txt('.drill-set') || ''));
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check('no sideways scroll', !wide);
    check('no page errors', !errs.length, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  FAIL crashed — ' + e.message); process.exit(1); });
