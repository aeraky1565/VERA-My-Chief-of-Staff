// Chat without AI (ChatNoAi.js, #260 phase 3): every built-in phrasing → the exact ACTION line, run
// through Chat's REAL executeActions_ over stubbed endpoints; the read answers; names matched to real
// things (one, several → which one?, none); deletes ask first (yes runs, no cancels, 10 minutes);
// phrasings learned from AI chats (kept only when they read back, pattern only, never the message);
// and processChat_ end to end with the gateway answering 503. Everything is invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const CNA = read('ChatNoAi.js'), PR = read('PhotoRead.js'), CHAT = read('Chat.js'), SLACK = read('Slack.js'), GW = read('AiGateway.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
function extractFn(src, name) {
  const start = src.indexOf('function ' + name + '(');
  if (start === -1) throw new Error('not found: ' + name);
  let depth = 0;
  for (let j = src.indexOf('{', start); j < src.length; j++) { if (src[j] === '{') depth++; else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(start, j + 1); } }
  throw new Error('unbalanced: ' + name);
}

// ---- the world ------------------------------------------------------------------------------
let CALLS, CACHE, RULES, NOW, AI, HISTORY, AI_CALLS;
const TASKS = [{ id: 'T1', task: 'Call the dentist', dueDate: '2026-12-01' }, { id: 'T2', task: 'Call mom', dueDate: '' }, { id: 'T3', task: 'Renew passport', dueDate: '2026-11-20' }];
const FLAGS = [{ id: 'F1', flag: 'Car registration expires', urgency: 'High' }];
const LISTS = [{ storeName: 'Costco', tabId: 'tc', items: [{ text: 'Paper towels', done: false }, { text: 'Oat milk', done: false }, { text: 'Eggs', done: true }] }, { storeName: 'Trader Joe\'s', items: [] }, { storeName: 'Giant', items: [] }];
const CTX = { tasks: TASKS, flags: FLAGS, bills: [{ bill: 'Electric', amount: 120, dueDay: 5, paid: false }, { bill: 'Water', amount: 40, dueDay: 28, paid: false }, { bill: 'Salary', dueDay: 2, isIncome: true }],
  calendarEvents: [{ title: 'Standup', start: '2026-12-01T09:00', daysUntil: 0, isAllDay: false }, { title: 'Dinner', start: '2026-12-03T19:00', daysUntil: 2 }],
  travel: { trips: [{ label: 'Cancun', startDate: '2027-01-10', endDate: '2027-01-15', daysAway: 40 }], packByTrip: { '2027-01-10|Cancun': [{ id: 'P1', item: 'Sunscreen', checked: false }] }, itinByTrip: {} } };
const rulesSheet = () => ({ getLastRow: () => RULES.length, getMaxRows: () => 1000,
  getRange: (r, c, nr, nc) => ({ getValues: () => RULES.slice(r - 1, r - 1 + (nr || 1)).map(row => Array.from({ length: nc || 1 }, (x, j) => row[c - 1 + j] ?? '')),
    setValues: v => { v.forEach((row, i) => { RULES[r - 1 + i] = row.slice(); }); }, setNumberFormat() { return this; } }), hideSheet() {} });
const S = {
  console, JSON, Math, String, Number, Object, Array, isNaN, isFinite, parseInt, parseFloat, RegExp,
  Date: class extends Date { static now() { return NOW; } },
  Logger: { log() {} }, Session: { getScriptTimeZone: () => 'UTC' },
  Utilities: { formatDate: () => '2026-12-01' },
  CacheService: { getScriptCache: () => ({ get: k => CACHE[k] || null, put: (k, v) => { CACHE[k] = v; }, remove: k => { delete CACHE[k]; } }) },
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
  getSpreadsheet: () => ({ getSheetByName: n => n === 'VERA Rules' && RULES ? rulesSheet() : null }),
  ensureSheet: (ss, name, headers) => { RULES = [headers.slice()]; return rulesSheet(); },
  getShoppingList_: () => LISTS, addShoppingItem_: (tab, t) => CALLS.push(['shop', tab, t]), gcKnownStores_: () => ['Target'],
  // the endpoints the real dispatcher calls
  webCompleteTask_: id => { CALLS.push(['complete', id]); return {}; },
  webAcknowledge_: id => CALLS.push(['ack', id]), webSnooze_: (id, d) => CALLS.push(['snooze', id, d]), webResolve_: id => CALLS.push(['resolve', id]),
  webAddTask_: e => { CALLS.push(['task', e.parameter]); return { id: 'T9' }; },
  findTaskRow_: id => ({ sheet: { deleteRow: r => CALLS.push(['delete', id, r]) }, rowNum: 7 }),
  webAddPackingItem_: e => CALLS.push(['pack', e.parameter]), webUpdatePackingItem_: e => CALLS.push(['packed', e.parameter]),
  gcChatText_: s => 'Target: $40.00 left' + (s ? ' (' + s + ')' : ''), gcChatUsed_: (s, a) => { CALLS.push(['gc_used', s, a]); return 'ok'; },
  // processChat_
  loadChatHistory_: () => [], saveChatHistory_: (s, u, r) => HISTORY.push({ s, u, r }), buildChatContext_: () => CTX, buildChatSystemPrompt_: () => 'sys',
  callClaudeChat_: () => { AI_CALLS++; const r = AI(); if (r.code !== 200) throw new Error('Claude API returned HTTP ' + r.code + ': {"type":"error","error":{"type":"' + (r.code === 503 ? 'vera_ai_off' : r.code === 400 ? 'invalid_request_error' : 'overloaded_error') + '"}}'); return { text: r.text, sources: [] }; },
  stripActions_: t => String(t).split('\n').filter(l => !/^ACTION:/.test(l.trim())).join('\n').trim(),
  ntSplit_: t => ({ title: t, content: '' }), ntAdd_: () => {}, eveningTypedAnswer_: () => null, veraStateProps_: () => ({ setProperties() {} }),
};
vm.createContext(S);
vm.runInContext(PR + '\n' + CNA + '\n' + ['executeActions_', 'makeFakeEvent_', 'processChat_'].map(n => extractFn(CHAT, n)).join('\n'), S);
const reset = () => { CALLS = []; CACHE = {}; RULES = null; NOW = Date.UTC(2026, 11, 1, 15); AI = () => ({ code: 503 }); HISTORY = []; AI_CALLS = 0; vm.runInContext('_prRules_ = null;', S); };
const D = () => S.cnaData_(CTX);
const route = (m, s) => S.cnaRoute_(m, s || 'dashboard', CTX);
reset();

// ---- built-in phrasings → ACTION lines ----------------------------------------------------------
const I = m => S.cnaIntent_(m, D());
const act = m => (I(m) || {}).action;
check('shopping: "add oat milk to Costco"', act('add oat milk to Costco') === 'ACTION:add_shopping_item|Costco|oat milk');
check('shopping: "need eggs from trader joes" finds Trader Joe’s', act('need eggs from trader joes') === 'ACTION:add_shopping_item|Trader Joe\'s|eggs');
check('shopping: "got paper towels" ticks the open list item', act('got paper towels') === 'ACTION:toggle_shopping_item|Costco|Paper towels');
check('shopping: a done item isn’t ticked again', I('got eggs') === null || (I('got eggs').kind !== 'act'));
check('tasks: "remind me to buy stamps friday" → due the coming Friday', act('remind me to buy stamps friday') === 'ACTION:create_task|buy stamps|2026-12-04|');
check('tasks: "remind me to … tomorrow", "in 3 days", "12/24"', act('remind me to call Sam tomorrow') === 'ACTION:create_task|call Sam|2026-12-02|' && act('task: water plants in 3 days') === 'ACTION:create_task|water plants|2026-12-04|' && act('remind me to wrap gifts 12/24') === 'ACTION:create_task|wrap gifts|2026-12-24|', [act('remind me to call Sam tomorrow'), act('task: water plants in 3 days'), act('remind me to wrap gifts 12/24')].join(' / '));
check('tasks: a weekday that is today means next week’s', act('remind me to file expenses tuesday') === 'ACTION:create_task|file expenses|2026-12-08|');
check('tasks: "done call the dentist" → that task', act('done call the dentist') === 'ACTION:complete_task|T1');
check('tasks: "move passport to monday"', act('move passport to monday') === 'ACTION:update_task|T3|dueDate|2026-12-07');
check('tasks: "delete task passport"', act('delete task passport') === 'ACTION:delete_task|T3');
check('flags: ack, snooze N days, a week, resolve', act('ack car registration') === 'ACTION:acknowledge_flag|F1' && act('snooze car registration 3 days') === 'ACTION:snooze_flag|F1|3' && act('snooze car registration for a week') === 'ACTION:snooze_flag|F1|7' && act('resolve car registration') === 'ACTION:resolve_flag|F1');
check('calendar: "event dinner with Sam friday at 7pm"', act('event dinner with Sam friday at 7pm') === 'ACTION:create_calendar_event|dinner with Sam|2026-12-04|19:00|60');
check('calendar: no day → asks which day', I('event dinner with Sam').kind === 'say' && /Which day/.test(I('event dinner with Sam').say));
check('bills: "paid electric"; income lines aren’t bills', act('paid electric') === 'ACTION:mark_bill_paid|Electric' && I('paid salary') === null);
check('ideas, dates, gift cards', act('idea: smart garden') === 'ACTION:add_idea|smart garden|General|' && act('date: Mom birthday 5/12') === 'ACTION:add_important_date|Mom birthday|05-12|||' && act('used $20 on target') === 'ACTION:gc_used|Target|20|');
check('packing: "packed sunscreen" and "pack hats" (the trip key keeps its pipe)', act('packed sunscreen') === 'ACTION:check_packing_item|P1|true' && act('pack hats') === 'ACTION:add_packing_item|2027-01-10|Cancun|shared|Other|hats');
check('a pipe typed into a value can’t split the action', act('idea: a | b') === 'ACTION:add_idea|a / b|General|');
check('nothing recognised → null', I('what is the meaning of life') === null);

// ---- names: one, several, none ----
let it = I('done call');
check('several tasks match → which one?', it.kind === 'pick' && it.options.length === 2 && it.options.map(o => o.action).join() === 'ACTION:complete_task|T1,ACTION:complete_task|T2');
check('no match → says so, acts on nothing', I('done walk the dog').kind === 'say' && /couldn’t find a task/.test(I('done walk the dog').say));
check('a store that isn’t yours isn’t guessed', I('add milk to Walmart') === null);

// ---- reads ----
const R = (r, a) => S.cnaReadText_(r, a, D());
check('read: today (events, due and overdue tasks, flags)', /Today: 09:00 Standup/.test(R('today')) && /Due: Call the dentist · Renew passport \(overdue\)/.test(R('today')) && /1 open flag: Car registration expires/.test(R('today')) && !/Dinner/.test(R('today')), R('today'));
check('read: tasks sorted by due date', R('tasks').indexOf('Renew passport') < R('tasks').indexOf('Call the dentist') && /Open tasks \(3\)/.test(R('tasks')));
check('read: a store’s open items', R('list', 'Costco') === 'Costco (2):\n• Paper towels\n• Oat milk');
check('read: bills due within 2 weeks, not income, not far ones', /Electric \$120\.00 — in 4 days/.test(R('bills')) && !/Water|Salary/.test(R('bills')));
check('read: next trip', R('trip') === 'Next trip: Cancun, 2027-01-10 to 2027-01-15 (in 40 days).');
check('read: help lists the commands', /Add milk to Costco/.test(R('help')) && /Delete task/.test(R('help')));
check('read: "gift cards" goes through the existing read action', I('gift cards').action === 'ACTION:gc_list| ' && I('is sunscreen fsa eligible').action === 'ACTION:fsa_check|sunscreen' && I('when is my next dentist appointment').action === 'ACTION:query_health_due|dentist');

// ---- the route: run, confirm, pick, expire ----
reset();
let o = route('add oat milk to Costco');
check('route: an add runs straight away through the real dispatcher', o.ok && o.noAi && o.reply === 'Added oat milk to Costco.' && o.actions[0] === 'ACTION:add_shopping_item|Costco|oat milk' && J(CALLS) === J([['shop', 'tc', 'oat milk']]), J(o));
o = route('remind me to buy stamps friday');
check('route: a task is created via webAddTask_', J(CALLS.find(c => c[0] === 'task')) === J(['task', { task: 'buy stamps', dueDate: '2026-12-04', recurring: '' }]) && /Added the task/.test(o.reply));
reset(); o = route('delete task passport');
check('route: a delete asks first and does nothing yet', /Delete the task “Renew passport”\? Reply yes to confirm\./.test(o.reply) && CALLS.length === 0 && J(o.suggestions) === J(['Yes', 'Cancel']));
o = route('yes');
check('route: "yes" runs it', J(CALLS) === J([['delete', 'T3', 7]]) && /Deleted/.test(o.reply));
check('route: the question is gone after it’s answered', route('yes').reply !== o.reply && CALLS.length === 1);
reset(); route('resolve car registration'); o = route('no');
check('route: "no" cancels', o.reply === 'Cancelled. Nothing changed.' && CALLS.length === 0);
reset(); route('delete task passport'); NOW += 11 * 60 * 1000; o = route('yes');
check('route: a confirmation expires after 10 minutes', CALLS.length === 0, J(CALLS));
reset(); o = route('done call');
check('route: several matches → a numbered question', /Which task\?\n1\. Call the dentist\n2\. Call mom/.test(o.reply) && J(o.suggestions) === J(['1', '2', 'Cancel']));
o = route('2');
check('route: "2" picks the second', J(CALLS) === J([['complete', 'T2']]) && /Call mom/.test(o.reply));
reset(); o = route('the meaning of life');
check('route: not understood → suggestions and help, nothing run', /didn’t catch that without AI/.test(o.reply) && o.suggestions.indexOf('Help') !== -1 && CALLS.length === 0);
o = route('gift cards');
check('route: read actions answer with their own text', o.reply === 'Target: $40.00 left');
o = route('ack car registration'); check('route: flags through the real dispatcher', J(CALLS) === J([['ack', 'F1']]));
reset(); route('snooze car registration 3 days'); route('packed sunscreen'); route('pack hats');
check('route: snooze days, packing check and add reach their endpoints', J(CALLS) === J([['snooze', 'F1', 3], ['packed', { id: 'P1', checked: 'true' }], ['pack', { tripKey: '2027-01-10|Cancun', person: 'shared', category: 'Other', item: 'hats' }]]), J(CALLS));

// ---- learning from AI chats ----
let L = S.cnaLearn_('put oat milk on the Costco list', ['ACTION:add_shopping_item|Costco|oat milk']);
check('learn: the values become slots, the rule is the action template', L.length === 1 && L[0].kind === 'phrase' && L[0].key === 'put {2} on the {1} list' && L[0].rule.action === 'ACTION:add_shopping_item|{1}|{2}');
check('learn: reused with new values, slots in the right places', S.cnaApplyPattern_(L[0].key, L[0].rule.action, 'Put bananas on the Giant list.') === 'ACTION:add_shopping_item|Giant|bananas');
check('learn: nothing of the message’s values is stored', !/oat milk|costco/i.test(J(L)));
check('learn: a value not written in the message (an ID, a worked-out date) → not learned', S.cnaLearn_('done with the dentist thing', ['ACTION:complete_task|T1']).length === 0 && S.cnaLearn_('remind me to pay rent next week', ['ACTION:create_task|pay rent|2026-12-08|']).length === 0);
check('learn: two actions, or none → not learned', S.cnaLearn_('add milk and eggs to Costco', ['ACTION:add_shopping_item|Costco|milk', 'ACTION:add_shopping_item|Costco|eggs']).length === 0 && S.cnaLearn_('hello', []).length === 0);
check('learn: a value inside a word isn’t a slot', S.cnaLearn_('add cart to Costco', ['ACTION:add_shopping_item|Costco|art']).length === 0);
check('learn: the whole message as one slot isn’t a pattern', S.cnaLearn_('smart garden', ['ACTION:add_idea|smart garden']).length === 0);
check('learn: a pattern that wouldn’t read back isn’t kept', S.cnaLearn_('add salt to pepper to Costco', ['ACTION:add_shopping_item|Costco|salt to pepper']).length === 0);
reset();
S.cnaNoteAiTurn_('put oat milk on the Costco list', 'Done!\nACTION:add_shopping_item|Costco|oat milk');
check('learn: saved to the Rules tab as a phrase', RULES && RULES[1][0] === 'phrase' && RULES[1][1] === 'put {2} on the {1} list' && !/oat milk/i.test(J(RULES)));
vm.runInContext('_prRules_ = null;', S); CACHE = {};
o = route('put bananas on the Giant list');
check('learn: a learned phrasing answers without AI (source learned)', o.source === 'learned' && o.actions[0] === 'ACTION:add_shopping_item|Giant|bananas' && RULES[1][4] === 1, J(o));
reset(); RULES = [['Kind', 'Key', 'Rule', 'Source', 'Used', 'Right', 'Corrected', 'Last used', 'Status'], ['phrase', 'scrap {1}', J({ action: 'ACTION:delete_task|{1}' }), 'claude', 0, 0, 0, '', 'active']];
o = route('scrap T2');
check('learn: a learned risky phrasing still asks first', /That would delete task “T2”\. Reply yes to confirm\./.test(o.reply) && CALLS.length === 0, o.reply);
o = route('no');
check('learn: answering no counts as Corrected', RULES[1][6] === 1 && RULES[1][8] === 'check');
route('scrap T2'); route('no');
check('learn: turned down twice → review, no longer applied', RULES[1][8] === 'review' && (vm.runInContext('_prRules_ = null;', S), CACHE = {}, route('scrap T2').source) === 'rules');
check('counts: phrases counted for the AI page', S.prRulesCounts_({ phrase: { a: { status: 'active' }, b: { status: 'review' } } }).phrases === 2);

// ---- processChat_ end to end ----
reset();
try { o = S.processChat_('add oat milk to Costco', 'dashboard'); } catch (e) { o = { threw: e.message }; }
check('processChat_: AI off (503) → ok, answered without AI, no raw error', o.ok === true && o.noAi === true && o.reply === 'Added oat milk to Costco.' && !/HTTP|vera_ai_off/.test(J(o)) && AI_CALLS === 1, J(o));
check('processChat_: the exchange is saved to history', HISTORY.length === 1 && HISTORY[0].r === 'Added oat milk to Costco.');
reset(); AI = () => ({ code: 529 });
check('processChat_: AI failing (529) → answered without AI', S.processChat_('tasks', 'slack_U1').noAi === true);
reset(); AI = () => ({ code: 400 });
let threw = ''; try { S.processChat_('tasks', 'dashboard'); } catch (e) { threw = e.message; }
check('processChat_: a bad request (400) still surfaces as an error', /HTTP 400/.test(threw));
reset(); AI = () => ({ code: 200, text: 'Added it.\nACTION:add_shopping_item|Costco|oat milk' });
o = S.processChat_('put oat milk on the Costco list', 'dashboard');
check('processChat_: AI on → as before (no noAi), and the phrasing is learned', !o.noAi && o.reply === 'Added it.' && RULES && RULES[1][1] === 'put {2} on the {1} list');
reset(); route('delete task passport', 'dashboard'); AI = () => ({ code: 200, text: 'Sure.' });
o = S.processChat_('yes', 'dashboard');
check('processChat_: a pending "yes" goes to the no-AI reader even with AI back on', AI_CALLS === 0 && J(CALLS) === J([['delete', 'T3', 7]]));
reset();
o = S.processChat_('', 'dashboard', 'BASE64', 'image/png');
check('processChat_: a picture with AI off says to use the photo buttons', o.noAi && /photo buttons/.test(o.reply));
check('processChat_: note and evening shortcuts now return ok:true', /return \{ ok: true, reply: 'Saved to your Notes/.test(CHAT) && /if \(moveAnswer\) return \{ ok: true, reply: moveAnswer \};/.test(CHAT));
check('processChat_: AI dropping on the second pass shows what was looked up', /cleanReply = \(cleanReply \? cleanReply \+ '\\n\\n' : ''\) \+ cnaExecutedText_\(resourceContents\);/.test(CHAT));

// ---- Slack, gateway, dashboards ----
const APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html');
vm.runInContext(extractFn(SLACK, 'slackNoAiReply_'), S);
check('Slack: the reply says without AI and lists what to try', S.slackNoAiReply_({ reply: 'Done.', suggestions: ['Today', 'Help'] }) === 'Done.\n\n_Without AI · try: Today · Help_' && (SLACK.match(/if \(result && result\.noAi\) reply = slackNoAiReply_\(result\);/g) || []).length === 2);
check('gateway: phase 3 is live; the AI page gets Chat’s learned count', Number((GW.match(/var AI_PHASE_SHIPPED_ = (\d+);/) || [])[1]) >= 3 && /out\.chat = prRulesCounts_\(\{ phrase: r\.phrase \}\);/.test(GW));
check('dashboards: no-AI replies get the note and chips that send (full and lite)', [APP, LITE].every(t => /function chatNoAiFoot_\(h,m,live,send\)/.test(t) && /if\s*\(data\.noAi\)\s*\{\s*veraMsg\.noAi\s*=\s*true;\s*veraMsg\.suggestions\s*=\s*data\.suggestions\s*\|\|\s*\[\];?\s*\}/.test(t) && /m\.noAi\s*&&\s*chatNoAiFoot_\(React\.createElement,\s*m,/.test(t)));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
