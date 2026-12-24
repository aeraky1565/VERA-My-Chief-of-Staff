// #293 + #278 Save feedback: one toast per page, green when a save or change worked and red when it
// didn't (with Try again); Undo for 6 seconds on a delete or a tick (the change waits, so Undo has
// nothing to reverse); "What happens when you save" on the strong fits. Shared word for word by the
// full and lite dashboards. Invented names and values.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const J = JSON.stringify;
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n))
                             : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));

const APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html');
const START = '// ---- SaveFeedback (', END = '// ---- /SaveFeedback ----';
const block = s => { const a = s.indexOf(START), b = s.indexOf(END); return a === -1 || b === -1 ? '' : s.slice(a, b + END.length); };
const B = block(APP);

console.log('\nthe shared block');
check('both dashboards carry it, word for word', B.length > 2000 && B === block(LITE));
check('Undo lasts 6 seconds', /var SF_UNDO_MS_=6000;/.test(B));
check('green like lite’s toast, red like its error', /var SF_OK_=\{background:'#0f3020',border:'1px solid #43a047',color:'#69f0ae'\};/.test(B) && /var SF_BAD_=\{background:'#3d1515',border:'1px solid #e53935',color:'#ff8a80'\};/.test(B)
  && /background: #0f3020;\s+border: 1px solid #43a047;[\s\S]{0,80}color: #69f0ae;/.test(LITE) && /\.toast\.error \{ background: #3d1515; border-color: #e53935; color: #ff8a80; \}/.test(LITE));

// Run the block with a fake clock and a fake window.
function ctx() {
  let now = 0, timers = [], said = [], listeners = {};
  const c = { String, Object, Array, Promise, Date, Math, JSON, Error,
    setTimeout: (fn, ms) => { const t = { fn, at: now + ms, id: timers.length + 1 }; timers.push(t); return t.id; },
    clearTimeout: id => { timers = timers.filter(t => t.id !== id); },
    CustomEvent: function(type, o) { this.type = type; this.detail = o && o.detail; },
    window: { addEventListener: (t, f) => { (listeners[t] = listeners[t] || []).push(f); }, removeEventListener() {}, dispatchEvent: ev => { if (ev.type === 'vera-say') said.push(ev.detail); } },
    React: { createElement() { return null; }, useState() { return [null, () => {}]; }, useRef() { return {}; }, useEffect() {} } };
  c.__tick = ms => { now += ms; const due = timers.filter(t => t.at <= now); timers = timers.filter(t => t.at > now); due.forEach(t => t.fn()); };
  c.__said = said; c.__listeners = listeners;
  vm.createContext(c); vm.runInContext(B, c);
  return c;
}
const flush = () => new Promise(r => setImmediate(r));

(async () => {
  console.log('\nwhat it says, and Undo');
  {
    const c = ctx();
    check('lines: blanks dropped, at most 5', J(c.sfLines_(['a', '', null, ' b ', 'c', 'd', 'e', 'f'])) === J(['a', 'b', 'c', 'd', 'e']));
    let wrote = 0, back = 0;
    c.sfLater_('Deleted “Buy milk”.', () => { wrote++; return Promise.resolve({ ok: true }); }, () => { back++; });
    check('the toast shows at once, green, with Undo', c.__said.length === 1 && c.__said[0].msg === 'Deleted “Buy milk”.' && !c.__said[0].bad && typeof c.__said[0].undo === 'function');
    c.__tick(5900);
    check('nothing is written before 6 seconds', wrote === 0);
    c.__said[0].undo();
    c.__tick(1000);
    check('Undo: never written, the screen put back, and it says so', wrote === 0 && back === 1 && c.__said[1].msg === 'Undone. Nothing changed.');
    c.sfLater_('Removed Sam.', () => { wrote++; return Promise.resolve({ ok: true }); }, () => { back++; });
    c.__tick(6000); await flush();
    check('left alone: written after 6 seconds, once', wrote === 1 && back === 1);
    c.__said[2].undo(); c.__tick(7000);
    check('a late Undo does nothing', wrote === 1 && back === 1 && c.__said.length === 3);
    let tries = 0;
    c.sfLater_('Deleted “Pay rent”.', () => { tries++; return Promise.reject(new Error('no connection')); }, () => { back++; });
    c.__tick(6000); await flush(); await flush();
    const bad = c.__said[c.__said.length - 1];
    check('it failed: the screen put back, a red toast says why, with Try again', back === 2 && bad.bad === true && bad.msg === 'Didn’t save: no connection. Nothing changed.' && typeof bad.retry === 'function', J(bad));
    bad.retry(); await flush(); await flush();
    check('Try again tries again', tries === 2);
    c.sfLater_('x', () => { tries++; return Promise.resolve({ ok: false, error: 'refused' }); }, () => {});
    c.__tick(6000); await flush(); await flush();
    check('a refused answer counts as failed', c.__said[c.__said.length - 1].bad === true && /refused/.test(c.__said[c.__said.length - 1].msg));
    let w2 = 0; c.sfLater_('y', () => { w2++; }, () => {});
    (c.__listeners.pagehide || []).forEach(f => f());
    check('the page closing writes what’s waiting at once', w2 === 1);
  }

  console.log('\nthe strong fits');
  {
    const u = { React: { createElement() {} } }; vm.createContext(u);
    const fn = (name) => { const a = APP.indexOf('function ' + name + '('); return APP.slice(a, APP.indexOf('\n', a)); };
    vm.runInContext(fn('sfTaskDeleted_') + '\n' + fn('sfResolvedTail_'), u);
    check('deleting a task says what goes with it', u.sfTaskDeleted_({ task: 'Water plants', recurring: 'Weekly', flag: { resolved: false }, onCalendar: true, google: true }) === 'Deleted “Water plants”. It won’t repeat again. Its flag stays open, without a Task. Its Joint Chaos event goes too. Its Google Tasks copy goes too.');
    check('…and only what applies', u.sfTaskDeleted_({ task: 'Call Sam' }) === 'Deleted “Call Sam”.');
    check('resolving an automatic flag says when it comes back', u.sfResolvedTail_({ auto: true, clears: 'Clears once it’s paid.' }) === ' It comes back if its check still sees the cause. Clears once it’s paid.' && u.sfResolvedTail_({ auto: false }) === '');
    const ts = APP.slice(APP.indexOf('function tsShareLines_('), APP.indexOf('function TsShareModal('));
    vm.runInContext(ts, u);
    check('sharing the trip: who, what’s in it, your copy', J(u.tsShareLines_({ to: 'sam@example.test, lee@example.test', stays: true, moves: true, ics: true })) === J(['✉️ An email to 2 people, from your Gmail', '📄 With where you’re staying, flights and transfers, plus a calendar file', '📥 You get a copy']));
    check('…nothing until there’s someone to send to', J(u.tsShareLines_({ to: '' })) === '[]');
  }

  console.log('\nwired in');
  {
    check('full: every toast goes through the green/red toast, mounted once', /function showToast\(msg,isError\)\{\/\* #293[^*]*\*\/sfSay_\(\{msg:msg,bad:!!isError\}\);\}/.test(APP) && (APP.match(/React\.createElement\(SaveToast,null\)/g) || []).length === 1);
    check('lite: the same', /function showToast\(msg, isError\) \{ sfSay_\(\{ msg: msg, bad: !!isError \}\); \}/.test(LITE) && /<SaveToast \/>/.test(LITE));
    check('tick a task: 6 seconds, the green bar', /timer:setTimeout\(\(\)=>commitComplete\(id\),SF_UNDO_MS_\)/.test(APP) && /className:"task-undo",role:"status",style:\{[^}]*background:SF_OK_\.background,border:SF_OK_\.border/.test(APP));
    check('delete a task: Undo for 6 seconds', /sfLater_\(sfTaskDeleted_\(t\),function\(\)\{return apiAction\(apiUrl,apiToken,'delete_task'/.test(APP) && /"Delete this task\? You get 6 seconds to Undo\."/.test(APP));
    check('resolve: the automatic flag’s tail', /\+sfResolvedTail_\(flags\.find\(f=>f\.id===id\)\)/.test(APP));
    check('remove a gift person: Undo, and the count of ideas', /sfLater_\('Removed '\+name\+\(n\?' and their '\+n\+' gift idea'/.test(APP) && /if\(window\.confirm\('Remove '\+person\+\(n\?' and their '\+n\+' gift idea'/.test(APP));
    for (const [what, re] of [['Heading out', /h\(SaveEffects,\{lines:awayLines\}\)/], ['share the trip', /h\(SaveEffects,\{title:'What happens when you send',lines:tsShareLines_\(f\)\}\)/], ['a subscription', /h\(SaveEffects,\{lines:sbFx\}\)/], ['an upkeep job', /h\(SaveEffects,\{lines:\['✅ One linked Task in your list, due '/]])
      check(what + ': the card in both dashboards', re.test(APP) && re.test(LITE));
    check('Heading out: says the list and Away mode', /'🏝 Away mode turns on when you leave'/.test(APP) && /sfSay_\(\{msg:'Made your Heading out list \('/.test(APP));
    check('away mode, booking a visit, deleting a card: a green toast', /sfSay_\(\{msg:on\?'Away mode on'/.test(APP) && /sfSay_\(\{msg:r\.made\?'Task added: '/.test(APP) && /sfSay_\(\{msg:'Card deleted, with its perks and rewards\.'\}\)/.test(APP));
    check('the card is only for real effects: none when nothing else changes', /function SaveEffects\(p\)\{var h=React\.createElement;var lines=sfFxLines_\(p\.lines\);if\(!lines\.length\)return null;/.test(B));
  }

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
