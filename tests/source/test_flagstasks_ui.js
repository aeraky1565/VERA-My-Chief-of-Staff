// The Flags and Tasks tabs in the full dashboard, at phone and desktop width, over a stubbed
// server and invented flags and tasks: groups by area (open when they hold a High), the Due
// chip, automatic flags (Resolve too, what clears them), Don't raise this again, the held-back and muted lists (#258), the snooze menu, Go to it, ＋ Task,
// quick reschedule, Undo after a check-off, Delete with a confirm, the flag a task came from,
// and Done this week with Reopen.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_PAGES_ROOT || process.env.VERA_ROOT || REPO;

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n))
                             : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J2 = JSON.stringify;
const wait = ms => new Promise(r => setTimeout(r, ms));
const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const add = n => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
const TODAY = add(0);

const FLAGS = [
  { id: 'F1', date: add(-3), source: 'Vehicles', flag: 'The Civic: service was due, done? Log it on the card', reason: 'Service', urgency: 'High', key: 'vehicle_renewal_VEH-1_service_' + add(-2), due: add(-2), auto: true, clears: 'Clears once the new date is saved on the vehicle’s card.' },
  { id: 'F2', date: add(-1), source: 'Finance', flag: 'Water bill not marked paid', reason: '$64.20', urgency: 'Medium', key: 'water_bill_nov', due: add(3), auto: false, clears: '', items: [{ id: 'OH-1', name: 'spinach' }, { id: 'OH-2', name: 'strawberries' }] },
  { id: 'F3', date: add(-5), source: 'Gym Tracker', flag: 'No gym visit in 9 days', reason: '', urgency: 'Low', key: '', due: '', auto: false, clears: '' },
  { id: 'F4', date: add(-2), source: 'System', flag: 'TESS is late', reason: 'No run logged', urgency: 'Low', key: 'AGENT_HEALTH|TESS', due: '', auto: true, clears: 'Clears on the agent’s next good run.' },
  { id: 'F6', date: add(-230), source: 'Finance', flag: 'Look into a rewards card for travel', reason: '', urgency: 'Low', key: '', due: '', auto: false, clears: '' },
  { id: 'F7', date: add(-240), source: 'Finance', flag: 'Old automatic check', reason: '', urgency: 'Low', key: 'card_fee_x', due: '', auto: true, clears: 'Clears itself.' },
  { id: 'F8', date: add(-1), source: 'Finance', flag: 'Change AMEX Gold billing to shared checking — due soon', reason: "Task 'Change billing to shared checking for AMEX Gold' is due and you leave today.", urgency: 'Low', key: 'amex_billing', due: '', auto: false, clears: '', task: { id: 'TASK-7', title: 'Change billing to shared checking for AMEX Gold', due: add(3), done: false } },
  { id: 'F9', date: add(-4), source: 'Finance', flag: 'Pay the plumber', reason: "Task 'Pay the plumber' is due", urgency: 'Low', key: 'plumber', due: '', auto: false, clears: '', task: { id: 'TASK-8', title: 'Pay the plumber', due: add(-1), done: true } },
  { id: 'F10', date: add(-1), source: 'Gym Tracker', flag: 'Gym check-in: Walk', reason: 'Your scheduled workout has passed. Did you attend?', urgency: 'Low', key: 'GYM-' + add(-1) + '-walk', due: '', auto: false, clears: '' },
  { id: 'F5', date: add(-9), source: 'Finance', flag: 'Snoozed card fee', reason: '', urgency: 'High', key: 'card_fee', due: '', auto: false, clears: '', snoozedUntil: add(4) },
];
const TASKS = [
  { id: 'TASK-1', task: 'Call the dentist about the crown', dueDate: add(-2), daysUntilDue: -2, isOverdue: true, status: 'Open', notes: '' },
  { id: 'TASK-2', task: 'Pay the water bill', dueDate: TODAY, daysUntilDue: 0, status: 'Open', notes: '', flagId: 'F2', flag: { id: 'F2', flag: 'Water bill not marked paid', resolved: false, auto: false } },
];
const DONE = [{ id: 'TASK-9', task: 'Renew library books', completed: add(-1) }];
const PAUSED = { label: 'Invented lake trip', back: 'Jan 2', items: [{ id: 'TASK-7', task: 'Take Out Recycling', wasDue: '2026-12-15' }, { id: 'TASK-8', task: 'Water the plants', wasDue: '2026-12-20' }] };

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  for (const width of (process.env.VERA_CTL_FAST ? [390] : [390, 1280])   /* a control checks one width */) {
    const L = '@' + width;
    console.log('\nfull dashboard ' + L);
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.addInitScript(({ FLAGS, TASKS, DONE, PAUSED }) => {
      try { localStorage.setItem('vera_url', 'https://vera.test/exec'); localStorage.setItem('vera_token', 't'); localStorage.removeItem('vera_flag_groups'); localStorage.removeItem('vera_vh_open'); } catch (e) {}
      window.__calls = [];
      window.fetch = function(url) {
        let p = {}; try { const u = new URL(url); u.searchParams.forEach((v, k) => { p[k] = v; }); } catch (e) {}
        window.__calls.push(p);
        const a = p.action;
        const body = a === 'flags' ? { ok: true, flags: FLAGS } : a === 'tasks' ? { ok: true, tasks: TASKS, doneThisWeek: DONE, paused: PAUSED }
          : a === 'status' ? { ok: true, activeFlags: 4, features: {} } : a === 'vehicles' ? { ok: true, vehicles: [] }
          : a === 'flags_quiet' ? { ok: true, heldOn: '2027-03-09', held: [{ i: 0, flag: 'Confirm the Friendsgiving dish', why: 'Same topic as a flag you resolved 2027-03-06 · quiet until 2027-03-13: Friendsgiving Saturday' }], muted: [{ id: 'M1', key: 'aviation_gap', title: 'Aviation data gap', since: '2027-03-01', until: 'never', words: ['aviationstack'] }], quiet: [] }
          : a === 'flag_mute' ? { ok: true, id: p.id, action: 'muted' } : a === 'flag_raise_held' ? { ok: true, action: 'raised' } : a === 'flag_unmute' ? { ok: true, action: 'unmuted' }
          : a === 'flag_to_task' ? { ok: true, id: 'TASK-3', created: true } : a === 'flag_to_idea' ? { ok: true, id: 'IDEA-20270310-01', created: true, resolved: true } : a === 'flag_to_note' ? { ok: true, id: 'N1', created: true, resolved: true } : a === 'gym_attend' || a === 'gym_skip' ? { ok: true } : a === 'complete_task' ? { ok: true, id: p.id, action: 'completed', flag: 'resolved' }
          : { ok: true, rows: [], items: [], tasks: [], flags: [], summaries: [] };
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
      };
    }, { FLAGS, TASKS, DONE, PAUSED });
    await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Array.from(document.querySelectorAll('.tab-btn')).some(b => /Flags/.test(b.textContent)), null, { timeout: 15000 }).catch(() => {});
    const tab = label => page.evaluate(l => { const b = Array.from(document.querySelectorAll('.tab-btn')).find(n => n.textContent.indexOf(l) !== -1); if (b) b.click(); return !!b; }, label);
    const calls = () => page.evaluate(() => window.__calls.filter(c => ['status', 'flags', 'tasks', 'summaries', 'get_google_tasks'].indexOf(c.action) === -1));
    const clearCalls = () => page.evaluate(() => { window.__calls = []; });
    // A card shows Resolve, Snooze and one main action; the rest sit under More ▾.
    const tap = async (card, cls) => { if (!(await page.$(card + ' ' + cls))) { await page.click(card + ' .btn-more'); await wait(60); } await page.click(card + ' ' + cls); };
    // The main tab row is wider than a desktop window already (before this change); the content below it must not be.
    const sideways = () => page.evaluate(() => Array.from(document.querySelectorAll('.main *')).some(n => n.getBoundingClientRect().right > window.innerWidth + 1));

    // ---- Flags ----
    await tab('Flags'); await wait(500);
    const groups = await page.$$eval('.flag-group', ns => ns.map(n => ({ id: n.dataset.group, open: n.querySelector('.flag-group-head').getAttribute('aria-expanded') === 'true', cards: n.querySelectorAll('.flag-card').length })));
    check(L + ': groups by area in order, Snoozed last', groups.map(g => g.id).join() === 'finances,vehicles,health,system,snoozed', JSON.stringify(groups));
    check(L + ': a group with a High starts open, the rest folded', groups.filter(g => g.open).map(g => g.id).join() === 'vehicles', JSON.stringify(groups));
    check(L + ': a snoozed High doesn’t open its group', !groups.find(g => g.id === 'snoozed').open);
    const civic = '.flag-card[data-flag="F1"]';
    check(L + ': the Due chip says how late', (await page.$eval(civic + ' .flag-due', n => n.textContent).catch(() => '')) === 'overdue 2d');
    check(L + ': an automatic flag says so, and what clears it', (await page.$eval(civic + ' .flag-auto', n => n.textContent).catch(() => '')) === 'automatic' && /saved on the vehicle’s card/.test(await page.$eval(civic + ' .flag-clears', n => n.textContent).catch(() => '')));
    check(L + ': …and has Resolve too (#258)', !!(await page.$(civic + ' .btn-resolve')));
    check(L + ': no sideways scroll on Flags', !(await sideways()));
    // open Finances: a one-off flag keeps Resolve
    await page.click('.flag-group[data-group="finances"] .flag-group-head'); await wait(100);
    check(L + ': a one-off flag keeps Resolve, and its Due chip', !!(await page.$('.flag-card[data-flag="F2"] .btn-resolve')) && /due /.test(await page.$eval('.flag-card[data-flag="F2"] .flag-due', n => n.textContent).catch(() => '')));
    // A combined Use soon flag: a Used it per food
    check(L + ': a flag carrying foods has a Used it each', J2(await page.$$eval('.flag-card[data-flag="F2"] .flag-food-used', ns => ns.map(n => n.textContent))) === J2(['✓ Used spinach', '✓ Used strawberries']));
    await clearCalls(); await page.click('.flag-card[data-flag="F2"] .flag-food-used[data-item="OH-2"]'); await wait(150);
    check(L + ': …Used it marks that one food used', (await calls()).some(x => x.action === 'onhand_used' && x.id === 'OH-2'), JSON.stringify(await calls()));
    await wait(1700);
    check(L + ': the fold is remembered on this phone', /"finances":true/.test(await page.evaluate(() => localStorage.getItem('vera_flag_groups'))));
    // filters
    await page.selectOption('.flag-urg-filter', 'Low'); await wait(80);
    const lowGroups = await page.$$eval('.flag-group', ns => ns.map(n => n.dataset.group).join());
    check(L + ': the urgency filter', lowGroups === 'finances,health,system', lowGroups);
    await page.selectOption('.flag-urg-filter', 'all'); await page.selectOption('.flag-area-filter', 'vehicles'); await wait(80);
    check(L + ': the area filter', (await page.$$eval('.flag-group', ns => ns.map(n => n.dataset.group).join())) === 'vehicles');
    await page.selectOption('.flag-area-filter', 'all'); await wait(80);
    // snooze menu
    await clearCalls();
    await page.click(civic + ' .btn-snooze'); await wait(80);
    const items = await page.$$eval(civic + ' .flag-snooze-menu [role=menuitem]', ns => ns.map(n => n.textContent));
    check(L + ': the snooze menu: Tomorrow, 2 days, (Monday), A week', /^Tomorrow/.test(items[0] || '') && /^2 days/.test(items[1] || '') && items.some(t => /^A week/.test(t)), JSON.stringify(items));
    await page.click(civic + ' .flag-snooze-menu [role=menuitem]:first-child'); await wait(150);
    let c = await calls();
    check(L + ': Tomorrow snoozes until tomorrow’s date', c.some(x => x.action === 'snooze' && x.id === 'F1' && x.until === add(1)), JSON.stringify(c));
    await wait(1700);
    await clearCalls();
    // ＋ Task
    await tap('.flag-card[data-flag="F2"]', '.btn-totask'); await wait(200);
    c = await calls();
    check(L + ': ＋ Task makes a task from the flag', c.some(x => x.action === 'flag_to_task' && x.id === 'F2'), JSON.stringify(c));
    // 💡 Keep as idea: on flags that aren't automatic checks
    await wait(1700); await clearCalls();
    // A flag open 200+ days: a box with both buttons, no extra tap
    await clearCalls();
    const stale = await page.evaluate(() => ['F2', 'F6', 'F7'].map(id => { const b = document.querySelector('.flag-card[data-flag="' + id + '"] .flag-stale'); return b ? b.innerText : ''; }));
    check(L + ': a flag raised 230 days ago asks to be kept, with both buttons', /Raised 230 days ago and still open/.test(stale[1]) && /Park an idea/.test(stale[1]) && /Save as a note/.test(stale[1]), JSON.stringify(stale));
    check(L + ': …not a newer flag, and not an automatic check', stale[0] === '' && stale[2] === '', JSON.stringify(stale));
    check(L + ': …the age is counted in whole days', await page.evaluate(() => flagAgeDays_('2027-01-01', '2027-07-20') === 200 && flagAgeDays_('2027-01-02', '2027-07-20') === 199 && flagAgeDays_('', '2027-07-20') === null));
    await page.click('.flag-card[data-flag="F6"] .btn-stale-note'); await wait(250);
    c = await calls();
    check(L + ': …Save as a note posts flag_to_note', c.some(x => x.action === 'flag_to_note' && x.id === 'F6'), JSON.stringify(c));
    await wait(1700); await clearCalls();
    await page.click('.flag-card[data-flag="F6"] .btn-stale-idea'); await wait(250);
    c = await calls();
    check(L + ': …Park an idea posts flag_to_idea', c.some(x => x.action === 'flag_to_idea' && x.id === 'F6'), JSON.stringify(c));
    await wait(1700); await clearCalls();
    for (const id of ['F1', 'F2']) { if (!(await page.$('.flag-card[data-flag="' + id + '"] .flag-more'))) { await page.click('.flag-card[data-flag="' + id + '"] .btn-more'); await wait(60); } }
    const keepOn = await page.evaluate(() => ['F1', 'F2'].map(id => !!document.querySelector('.flag-card[data-flag="' + id + '"] .btn-keep')));
    check(L + ': 📌 Keep as… on an open flag, not on an automatic check', JSON.stringify(keepOn) === JSON.stringify([false, true]), JSON.stringify(keepOn));
    await tap('.flag-card[data-flag="F2"]', '.btn-keep'); await wait(80);
    const choice = await page.$eval('.flag-card[data-flag="F2"] .flag-keep-choice', n => n.innerText).catch(() => '');
    check(L + ': …it offers Park an idea or Save as a note, and posts nothing yet', /Park an idea/.test(choice) && /Save as a note/.test(choice) && !(await calls()).length, choice);
    await page.click('.flag-card[data-flag="F2"] .btn-keep-no'); await wait(60);
    check(L + ': …Cancel closes it', !(await page.$('.flag-card[data-flag="F2"] .flag-keep-choice')));
    await tap('.flag-card[data-flag="F2"]', '.btn-keep'); await wait(80);
    await page.click('.flag-card[data-flag="F2"] .btn-keep-note'); await wait(250);
    c = await calls();
    check(L + ': …Save as a note posts flag_to_note', c.some(x => x.action === 'flag_to_note' && x.id === 'F2') && !c.some(x => x.action === 'flag_to_idea'), JSON.stringify(c));
    check(L + ': …and says so', /Saved in Notes\. The flag is resolved\./.test(await page.evaluate(() => document.body.innerText)));
    await wait(1700); await clearCalls();
    await tap('.flag-card[data-flag="F2"]', '.btn-keep'); await wait(80);
    await page.click('.flag-card[data-flag="F2"] .btn-keep-idea'); await wait(250);
    c = await calls();
    check(L + ': …Park an idea posts flag_to_idea', c.some(x => x.action === 'flag_to_idea' && x.id === 'F2') && !c.some(x => x.action === 'flag_to_note'), JSON.stringify(c));
    check(L + ': …and says so', /Parked in Ideas\. The flag is resolved\./.test(await page.evaluate(() => document.body.innerText)));
    // One item, one place: a flag about a Task handles the Task
    await wait(1700); await clearCalls();
    const amex = '.flag-card[data-flag="F8"]';
    const amexMain = await page.$$eval(amex + ' .flag-actions > button', ns => ns.map(n => n.textContent));
    check(L + ': a flag about a Task shows the Task and its due date', /Change billing to shared checking for AMEX Gold/.test(await page.$eval(amex + ' .flag-task', n => n.textContent).catch(() => '')) && /due /.test(await page.$eval(amex + ' .flag-task', n => n.textContent).catch(() => '')));
    check(L + ': …with Mark task done, and no second ＋ Task or Keep as…', amexMain.some(t => /Mark task done/.test(t)) && !amexMain.some(t => /＋ Task|Keep as/.test(t)), JSON.stringify(amexMain));
    await page.click(amex + ' .btn-more'); await wait(60);
    check(L + ': …nor under More, where Open in Tasks is', !(await page.$(amex + ' .flag-more .btn-totask')) && !(await page.$(amex + ' .flag-more .btn-keep')) && !!(await page.$(amex + ' .flag-more .btn-task-open')) && !!(await page.$(amex + ' .flag-more .btn-ack')));
    await page.click(amex + ' .btn-task-done'); await wait(250);
    c = await calls();
    check(L + ': …Mark task done ticks the Task', c.some(x => x.action === 'complete_task' && x.id === 'TASK-7'), JSON.stringify(c));
    await wait(1700); await clearCalls();
    const plumber = await page.$$eval('.flag-card[data-flag="F9"] .flag-actions > button', ns => ns.map(n => n.textContent));
    check(L + ': a flag whose Task is done says so, with Resolve only', /The task is done/.test(await page.$eval('.flag-card[data-flag="F9"] .flag-task', n => n.textContent).catch(() => '')) && plumber.length === 1 && /Resolve/.test(plumber[0]), JSON.stringify(plumber));
    check(L + ': at most 4 buttons on any card’s main row', (await page.$$eval('.flag-card .flag-actions', ns => Math.max(...ns.map(n => n.querySelectorAll(':scope > button').length)))) <= 4);
    // A gym check-in is answered on the card
    if (!(await page.$('.flag-card[data-flag="F10"]'))) { await page.click('.flag-group[data-group="health"] .flag-group-head'); await wait(100); }
    const gym = '.flag-card[data-flag="F10"]';
    check(L + ': a gym check-in has Went and Skipped', !!(await page.$(gym + ' .btn-gym-went')) && !!(await page.$(gym + ' .btn-gym-skip')));
    await page.click(gym + ' .btn-gym-went'); await wait(250);
    c = await calls();
    check(L + ': …Went logs it for that session', c.some(x => x.action === 'gym_attend' && x.id === 'GYM-' + add(-1) + '-walk'), JSON.stringify(c));
    await wait(1700); await clearCalls();
    // #258: Don't raise this again, with a confirm
    await clearCalls();
    await tap('.flag-card[data-flag="F2"]', '.btn-mute'); await wait(80);
    check(L + ': Don’t raise this again asks first', /Never raise this topic again\?/.test(await page.$eval('.flag-card[data-flag="F2"] .flag-mute-confirm', n => n.textContent).catch(() => '')) && !(await calls()).length);
    await page.click('.flag-card[data-flag="F2"] .btn-mute-no'); await wait(60);
    check(L + ': …Cancel closes it', !(await page.$('.flag-card[data-flag="F2"] .flag-mute-confirm')));
    await tap('.flag-card[data-flag="F2"]', '.btn-mute'); await wait(60);
    await page.click('.flag-card[data-flag="F2"] .btn-mute-yes'); await wait(200);
    c = await calls();
    check(L + ': Mute it mutes the flag', c.some(x => x.action === 'flag_mute' && x.id === 'F2'), JSON.stringify(c));
    check(L + ': …and says so', /Muted[^\n]*VERA won’t raise it again; unmute it under Muted topics/.test(await page.evaluate(() => document.body.innerText)));
    await wait(1700);
    // #258: held back last night, and muted topics
    const heldSum = await page.$eval('.fq-held summary', n => n.textContent).catch(() => '');
    check(L + ': the held-back list, with its count and night', /^1Held back/.test(heldSum), heldSum);
    await page.click('.fq-held summary'); await page.click('.fq-muted summary'); await wait(80);
    check(L + ': each held flag says why', /quiet until 2027-03-13/.test(await page.$eval('.fq-held-row .fq-why', n => n.textContent).catch(() => '')));
    await clearCalls();
    await page.click('.fq-raise'); await wait(150);
    c = await calls();
    check(L + ': Raise it raises that one', c.some(x => x.action === 'flag_raise_held' && x.i === '0') && /Raised/.test(await page.$eval('.fq-raise', n => n.textContent)), JSON.stringify(c));
    check(L + ': muted topics, with Unmute', /Aviation data gap/.test(await page.$eval('.fq-muted-row', n => n.textContent).catch(() => '')));
    await page.click('.fq-unmute'); await wait(150);
    c = await calls();
    check(L + ': Unmute', c.some(x => x.action === 'flag_unmute' && x.id === 'M1'), JSON.stringify(c));
    check(L + ': no sideways scroll with the lists open', !(await sideways()));
    await clearCalls();
    // Go to it
    const goLabel = await page.$eval(civic + ' .btn-goto', n => n.textContent).catch(() => '');
    check(L + ': Go to it names the place', goLabel === 'Go to the vehicle →', goLabel);
    await page.click(civic + ' .btn-goto'); await wait(500);
    const active = await page.$eval('.tab-btn.active', n => n.textContent).catch(() => '');
    check(L + ': …opens Home Front', /Home Front/.test(active), active);
    const onVehicles = await page.evaluate(() => !!document.querySelector('.vh-view, [data-vid], .vehicles-view') || /Vehicles/.test((document.querySelector('.subtab-btn.active, .vn-chip.on, [aria-current="page"]') || {}).textContent || ''));
    check(L + ': …on Vehicles, the vehicle’s card set to open', /"VEH-1":true/.test(await page.evaluate(() => localStorage.getItem('vera_vh_open'))) && onVehicles);

    // ---- Tasks ----
    await tab('Tasks'); await wait(500);
    await page.evaluate(() => Array.from(document.querySelectorAll('div')).filter(n => /^[▸] /.test(n.textContent) && n.style.cursor === 'pointer').forEach(n => n.click()));
    await wait(200);
    check(L + ': a task made from a flag shows it', /From flag: Water bill not marked paid/.test(await page.$eval('.task-flag', n => n.textContent).catch(() => '')));
    await clearCalls();
    const firstQuick = '.task-card .task-quick';
    await page.click(firstQuick + ' button:first-child'); await wait(300);
    c = await calls();
    check(L + ': Tomorrow moves the due date', c.some(x => x.action === 'update_task' && x.dueDate === add(1) && !('task' in x)), JSON.stringify(c));
    // Away: home chores fold into one paused line (HomeAway.js).
    const ph = await page.$eval('.away-paused-head', n => n.textContent).catch(() => '');
    check(L + ': away: one folded “⏸ Paused while you’re away” line with its count', /⏸ Paused while you’re away\s*2$/.test(ph) && !(await page.$('.away-paused-item')), ph);
    await page.click('.away-paused-head'); await wait(100);
    const pi = await page.$$eval('.away-paused-item', ns => ns.map(n => n.textContent));
    const pl = await page.$eval('.away-paused-list', n => n.textContent).catch(() => '');
    check(L + ': opened: each chore greyed with the date it was due, and when you’re back', pi.join('|') === 'Take Out Recyclingwas due Dec 15|Water the plantswas due Dec 20' && /Invented lake trip, back Jan 2\. They return the day after\./.test(pl), pi.join('|') + ' / ' + pl);
    check(L + ': no sideways scroll on Tasks', !(await sideways()));
    await clearCalls();
    // complete then undo
    await page.click('.task-card .task-check'); await wait(200);
    check(L + ': checking off shows Undo', /done/.test(await page.$eval('.task-undo', n => n.textContent).catch(() => '')));
    await page.click('.task-undo-btn'); await wait(6300);
    c = await calls();
    check(L + ': Undo: nothing was written', !c.some(x => x.action === 'complete_task'), JSON.stringify(c));
    check(L + ': …and the bar is gone', !(await page.$('.task-undo')));
    // complete and let it go
    await page.click('.task-card .task-check'); await wait(6400);
    c = await calls();
    check(L + ': after 6 seconds the check-off is written', c.filter(x => x.action === 'complete_task').length === 1, JSON.stringify(c));
    await wait(1700);
    // Done this week
    await clearCalls();
    await page.click('.task-done-week > button'); await wait(100);
    check(L + ': Done this week lists what was checked off', /Renew library books/.test(await page.$eval('.task-done-week', n => n.textContent).catch(() => '')));
    await page.click('.task-done-row button'); await wait(300);
    c = await calls();
    check(L + ': Reopen', c.some(x => x.action === 'reopen_task' && x.id === 'TASK-9'), JSON.stringify(c));
    await wait(300);
    // Delete with a confirm
    await clearCalls();
    await page.click('.task-card .btn-edit'); await wait(200);
    await page.click('.task-del'); await wait(100);
    check(L + ': Delete asks first', /6 seconds to Undo/.test(await page.$eval('.task-del-confirm', n => n.textContent).catch(() => '')) && !(await calls()).some(x => x.action === 'delete_task'));
    await page.click('.task-del-yes'); await wait(300);
    check(L + ': deleting shows a green toast with Undo, and nothing is written yet', /Deleted “/.test(await page.$eval('.sf-toast.sf-ok', n => n.textContent).catch(() => '')) && !!(await page.$('.sf-undo')) && !(await calls()).some(x => x.action === 'delete_task'));
    await wait(6300);
    c = await calls();
    check(L + ': …then deletes', c.some(x => x.action === 'delete_task'), JSON.stringify(c));
    check(L + ': no page errors', errs.length === 0, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  FAIL crashed: ' + (e && e.stack || e)); console.log('\n' + pass + ' passed, ' + (fail + 1) + ' failed'); process.exit(2); });
