// #283: the owner's private Notes can only be written by the owner. Chat's "note:" shortcut refuses
// the lite dashboard's session and anyone signed in who isn't the owner (Slack and triggers have no
// signed-in person and are the owner's); life_quick_capture is owner only. Invented data.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const CHAT = read('Chat.js'), QC = read('QuickCapture.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
function fnSrc(src, name) { const a = src.indexOf('function ' + name + '('); if (a === -1) throw new Error('not found: ' + name); let d = 0, j = src.indexOf('{', src.indexOf(')', a)); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); }

console.log('\nwho may write a note from Chat');
const allowed = (session, who) => { const c = { _veraWho_: who }; vm.createContext(c); vm.runInContext(fnSrc(CHAT, 'chatNoteAllowed_'), c); return c.chatNoteAllowed_(session); };
check('the owner on the full dashboard: yes', allowed('dashboard', { name: 'Owner', owner: true }) === true);
check('Slack or a trigger (no one signed in): yes, it is the owner', allowed('slack_U123', null) === true);
check('the lite dashboard’s session: no', allowed('victoria_dashboard', null) === false && allowed('victoria_dashboard', { owner: true }) === false);
check('someone signed in who isn’t the owner: no', allowed('dashboard', { name: 'Guest', owner: false }) === false);

console.log('\nthe shortcut');
const body = fnSrc(CHAT, 'processChat_');
const at = body.indexOf('var noteMatch = '), guard = body.indexOf('if (!chatNoteAllowed_(sessionId)) return { ok: true, reply:'), add = body.indexOf('ntAdd_({ title: noteParts.title');
check('it checks before anything is written', at !== -1 && guard > at && add > guard, [at, guard, add].join());

// Run the shortcut's branch on its own, with the Notes writer stubbed.
const branch = body.slice(at, body.indexOf('return { ok: true, reply: \'Saved to your Notes', at)) + "return { ok: true, reply: 'saved' }; }";
const runNote = (session, who) => {
  const wrote = [];
  const c = { _veraWho_: who, Logger: { log() {} }, ntSplit_: t => ({ title: t.slice(0, 20), content: t }), ntAdd_: p => wrote.push(p) };
  vm.createContext(c); vm.runInContext(fnSrc(CHAT, 'chatNoteAllowed_'), c);
  vm.runInContext('function run(trimmedMsg, sessionId) { ' + branch + ' return null; }', c);
  return { r: c.run('note: invented parking spot B4', session), wrote };
};
let r = runNote('dashboard', { owner: true });
check('the owner’s note: saved', r.wrote.length === 1 && r.r.reply === 'saved');
r = runNote('victoria_dashboard', null);
check('from lite: nothing written, and it says why', r.wrote.length === 0 && /private notes/.test(r.r.reply), JSON.stringify(r));
r = runNote('dashboard', { owner: false });
check('from another signed-in person: nothing written', r.wrote.length === 0);

console.log('\nlife_quick_capture');
const qc = (denied) => { const wrote = []; const c = { peopleOwnerOnly_: () => denied, lfStr_: s => String(s || ''), ntParseTags_: () => [], ntSplit_: t => ({ title: t, content: t }), ntAdd_: p => (wrote.push(p), 'N1') };
  vm.createContext(c); vm.runInContext(fnSrc(QC, 'webLifeQuickCapture_'), c); return { r: c.webLifeQuickCapture_({ text: 'note: invented locker code' }), wrote }; };
let q = qc({ ok: false, error: 'Only the owner can do that' });
check('a non-owner is refused before anything is written', q.r.ok === false && q.wrote.length === 0);
q = qc(null);
check('the owner still saves', q.r.ok === true && q.wrote.length === 1);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
