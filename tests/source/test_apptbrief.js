// #288 (with #298) Appointment brief: at 7 PM the evening before a "DR:" visit, the prep (read from
// the event's words) and a short brief (allergies, medications, last visit, questions) go to whoever
// the visit is for: Ahmed by Slack DM with a link to the printable brief (one Doc per person);
// Victoria by email, Ahmed bcc'd. Each visit once. Invented names, visits, medicines and notes.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const J = JSON.stringify;

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n))
                             : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const pad = n => String(n).padStart(2, '0');
const fmt = (d, tz, f) => f.replace('yyyy', d.getFullYear()).replace('MM', pad(d.getMonth() + 1)).replace('dd', pad(d.getDate()));

const NOW = new Date(2027, 0, 7, 19, 5);             // Thu Jan 7, 7:05 PM
const at = (h, m) => new Date(2027, 0, 8, h, m);    // tomorrow
function ev(id, title, start, desc, loc, allDay) {
  return { getId: () => id, getTitle: () => title, getStartTime: () => start, getDescription: () => desc || '', getLocation: () => loc || '', isAllDayEvent: () => !!allDay };
}
function cal(name, evs) { return { getName: () => name, getEvents: (a, b) => evs.filter(e => e.getStartTime() >= a && e.getStartTime() < b) }; }

function ctx(o) {
  o = o || {};
  const store = {}, sent = [], mails = [], docs = [];
  const c = { String, Number, Math, Object, Date, JSON, Array, RegExp, isNaN, parseInt, Logger: { log() {} },
    Session: { getScriptTimeZone: () => 'X', getEffectiveUser: () => ({ getEmail: () => 'owner@example.test' }) }, Utilities: { formatDate: fmt },
    veraStoreGet_: k => (k in store ? store[k] : null), veraStoreSet_: (k, v) => { store[k] = String(v); return true; },
    atCalendars_: () => o.cals || [],
    getConfigValues: () => ({ victoria_email: 'victoria@example.test' }),
    getSlackAhmedUserId_: () => 'U_AHMED', sendSlackMessage_: (to, text) => { sent.push({ to, text }); return { ok: o.slackFails ? false : true }; },
    sendVeraEmail_: (to, subj, body, opts, kind) => { mails.push({ to, subj, body, opts, kind }); return true; },
    tpItems_: () => [
      { person: 'Ahmed', section: 'health', kind: 'allergy', label: 'Penicillin', notes: 'hives' },
      { person: 'Victoria', section: 'health', kind: 'allergy', label: 'Latex', notes: '' },
      { person: 'Ahmed', section: 'docs', kind: 'passport', label: 'Passport', notes: '' }],
    webGetPrescriptions_: () => ({ prescriptions: [
      { person: 'Ahmed', medication: 'Testolol', dosage: '10 mg', frequency: 'daily', active: 'Yes' },
      { person: 'Ahmed', medication: 'Oldamine', dosage: '5 mg', frequency: 'daily', active: 'No' },
      { person: 'Victoria', medication: 'Vitamin Q', dosage: '1 tab', frequency: 'weekly', active: 'Yes' }] }),
    getHealthAppointments_: () => [{ person: 'Ahmed', type: 'Dentist', lastVisit: '2026-07-02' }, { person: 'Victoria', type: 'Eye exam', lastVisit: '2025-12-01' }],
    getNotesDocId_: () => 'NOTES', ntTagList_: cell => String(cell || '').split(/[,\s#]+/).map(s => s.toLowerCase()).filter(Boolean), ntParseTags_: () => [],
    readAllNotes_: () => [
      { title: 'Ask about', content: 'the left molar', tags: 'visit', share: false },
      { title: '', content: 'Is whitening worth it?', tags: 'dentist', share: false },
      { title: 'Dr Lee said', content: 'come back about the crown', tags: '', share: false },
      { title: 'Secret', content: 'vault thing', tags: 'visit', vault: true },
      { title: 'Groceries', content: 'milk', tags: 'shopping' },
      { title: 'For the eye doctor', content: 'Victoria: blurry at night?', tags: 'visit', share: true },
      { title: 'Unshared', content: 'Victoria private', tags: 'visit', share: false }],
    DocumentApp: { ParagraphHeading: { HEADING1: 'H1', HEADING3: 'H3' },
      create: name => { const d = { name, paras: [], id: 'DOC' + (docs.length + 1) }; docs.push(d); return mk(d); },
      openById: id => { const d = docs.find(x => x.id === id); if (!d) throw new Error('gone'); return mk(d); } },
    veraLog_: () => {},
  };
  function mk(d) { return { getId: () => d.id, getUrl: () => 'https://docs.example.test/' + d.id, saveAndClose() {},
    getBody: () => ({ clear: () => { d.paras = []; }, appendParagraph: t => { const p = { t, h: '' }; d.paras.push(p); return { setHeading: h => { p.h = h; } }; } }) }; }
  c.__store = store; c.__sent = sent; c.__mails = mails; c.__docs = docs;
  vm.createContext(c);
  vm.runInContext(read('ApptBrief.js'), c);
  return c;
}

console.log('\nreading the title');
{
  const c = ctx();
  check('"DR: Ahmed - Dentist - Dr Lee" → who, what, doctor', J(c.abParse_('DR: Ahmed - Dentist - Dr Lee')) === J({ who: 'Ahmed', what: 'Dentist', provider: 'Dr Lee' }));
  check('VERA’s ✦ and no person (defaults to Ahmed)', J(c.abParse_('✦ DR: Physical')) === J({ who: 'Ahmed', what: 'Physical', provider: '' }));
  check('not a DR: visit → nothing', c.abParse_('Dentist cleaning') === null && c.abParse_('Lunch with Dr Lee') === null);
}

console.log('\nthe prep, from the event’s words');
{
  const c = ctx(), p = t => c.abPrep_(t);
  check('nothing after midnight', J(p('Labs. Nothing to eat or drink after midnight.').items) === J(['Nothing to eat or drink after midnight']));
  check('fast for N hours', J(p('Please fast for 12 hours').items) === J(['Fast for 12 hours before']) && J(p('12-hour fast required').items) === J(['Fast for 12 hours before']));
  check('plain fasting', J(p('Fasting blood work').items) === J(['Fasting: check how long before']));
  check('ID, insurance card, medication list, forms', J(p('Bring photo ID and insurance card. Bring a list of your medications. Complete intake forms online.').items) === J(['Bring your ID', 'Bring your insurance card', 'Bring your medication list (it’s in the brief)', 'Fill in the forms before you go']), J(p('Bring photo ID and insurance card. Bring a list of your medications. Complete intake forms online.').items));
  check('no caffeine, full bladder, glasses not contacts', J(p('No caffeine. Arrive with a full bladder. Wear glasses, no contacts.').items) === J(['No caffeine', 'Come with a full bladder', 'Wear glasses, not contacts']));
  check('arrive N min early, and copay', p('Arrive 15 minutes early. Copay: $40').early === 15 && p('Arrive 15 minutes early. Copay: $40').copay === '40' && p('20 min early please, copay $25.50').early === 20 && p('20 min early please, copay $25.50').copay === '25.50');
  check('a word like "idea" or "valid" isn’t an ID', p('Some idea, valid parking').items.length === 0);
  check('nothing to read: nothing', J(p('Annual check')) === J({ items: [], early: null, copay: '' }));
}

console.log('\nthe brief');
{
  const c = ctx();
  const a = { who: 'Ahmed', what: 'Dentist', provider: 'Dr Lee', start: at(9, 30), location: 'Main St Dental' };
  const d = c.abGather_(a);
  check('allergies: his, from the health section, with notes', J(d.allergies) === J(['Penicillin (hives)']), J(d.allergies));
  check('medications: his, active only', d.meds.length === 1 && d.meds[0].medication === 'Testolol');
  check('last visit of the same kind', d.last === '2026-07-02');
  check('questions: #visit, #dentist, and the one naming Dr Lee; never the vault, unrelated, or Victoria’s', J(d.questions) === J(['Ask about: the left molar', 'Is whitening worth it?', 'Dr Lee said: come back about the crown']), J(d.questions));
  const v = c.abGather_({ who: 'Victoria', what: 'Eye exam', provider: '', start: at(14, 0) });
  check('Victoria’s: her allergy, her medicine, her last visit, and only shared notes', J(v.allergies) === J(['Latex']) && v.meds.length === 1 && v.meds[0].medication === 'Vitamin Q' && v.last === '2025-12-01' && J(v.questions) === J(['For the eye doctor: Victoria: blurry at night?']), J(v));
  const prep = c.abPrep_('Bring insurance card. Arrive 15 minutes early. Copay $40');
  const L = c.abBrief_(a, prep, d);
  check('the brief: title, time and place, prep with arrive-by and copay', L[0] === 'DR: Ahmed - Dentist (Dr Lee)' && L[1] === '9:30 AM · Main St Dental' && L.indexOf('• Bring your insurance card') !== -1 && L.indexOf('• Arrive by 9:15 AM (15 min early)') !== -1 && L.indexOf('• Copay $40') !== -1, J(L));
  check('…then allergies, medications, last visit, questions', L.indexOf('ALLERGIES') < L.indexOf('MEDICATIONS') && L.indexOf('MEDICATIONS') < L.indexOf('LAST DENTIST VISIT') && L.indexOf('LAST DENTIST VISIT') < L.indexOf('QUESTIONS TO ASK') && L.indexOf('• Testolol · 10 mg · daily') !== -1);
  const E = c.abBrief_(a, c.abPrep_(''), { allergies: [], meds: [], last: '', questions: [] });
  check('nothing on file says so (and how to add a question)', E.indexOf('PREP') === -1 && E.indexOf('None on file') !== -1 && E.indexOf('None on the calendar') !== -1 && E.some(l => /Add a note tagged #visit/.test(l)));
  const s = c.abSlack_(a, prep, 'https://docs.example.test/X');
  check('Slack: prep first, then arrive-by and copay, then the link', s === '🩺 Tomorrow 9:30 AM: Dentist with Dr Lee.\n• Bring your insurance card\nArrive by 9:15 AM. Copay $40.\nYour brief (allergies, medications, last visit, questions): https://docs.example.test/X', s);
  check('no prep found: says so', /No prep found in the event\./.test(c.abSlack_(a, c.abPrep_(''), 'u')));
}

console.log('\n7 PM the evening before');
{
  const evs = [
    ev('E1', 'DR: Ahmed - Dentist - Dr Lee', at(9, 30), 'Bring insurance card. Arrive 15 minutes early.', 'Main St Dental'),
    ev('E2', '✦ DR: Victoria - Eye exam', at(14, 0), 'Wear glasses, no contacts', ''),
    ev('E3', 'Lunch with Sam', at(12, 0)),
    ev('E4', 'DR: Ahmed - Physical', new Date(2027, 0, 10, 9, 0)),
    ev('E5', 'DR: Ahmed - Blood drive', at(0, 0), '', '', true)];
  const c = ctx({ cals: [cal('Ahmed', evs), cal('Joint Chaos', [evs[1]])] });
  check('not at 6 PM', c.abEvening_(NOW, 18).sent === 0 && c.__sent.length === 0);
  const r = c.abEvening_(NOW, 19);
  check('two visits tomorrow sent (not lunch, not later in the week, not all-day; one per event)', r.sent === 2 && c.__sent.length === 1 && c.__mails.length === 1, J(r));
  check('Ahmed’s: a Slack DM with the prep and his Doc link', c.__sent[0].to === 'U_AHMED' && /^🩺 Tomorrow 9:30 AM: Dentist with Dr Lee\.\n• Bring your insurance card\nArrive by 9:15 AM\./.test(c.__sent[0].text) && /https:\/\/docs\.example\.test\/DOC1$/.test(c.__sent[0].text), c.__sent[0].text);
  check('the Doc holds the brief, headings marked', c.__docs.length === 1 && c.__docs[0].name === 'VERA visit brief · Ahmed' && c.__docs[0].paras[0].h === 'H1' && c.__docs[0].paras.some(p => p.t === 'ALLERGIES' && p.h === 'H3') && c.__docs[0].paras.some(p => p.t === 'Penicillin (hives)'));
  const m = c.__mails[0];
  check('Victoria’s: an email to her, Ahmed bcc’d, the whole brief in it', m.to === 'victoria@example.test' && m.opts.bcc === 'owner@example.test' && m.subj === '🩺 Tomorrow: Eye exam at 2:00 PM' && /Wear glasses, not contacts/.test(m.body) && /Latex/.test(m.body) && /Vitamin Q/.test(m.body) && !/Penicillin|Testolol/.test(m.body), J(m));
  check('Victoria’s never goes to Ahmed’s Slack', !c.__sent.some(s => /Eye exam/.test(s.text)));
  const again = c.abEvening_(NOW, 19);
  check('each visit once', again.sent === 0 && again.skipped === 2 && c.__sent.length === 1 && c.__mails.length === 1);
  // A second evening rewrites the same Doc.
  c.__store.APPT_BRIEF_SENT = '{}';
  c.abEvening_(NOW, 19);
  check('the same Doc is rewritten, not a new one', c.__docs.length === 1 && c.__docs[0].paras[0].t === 'DR: Ahmed - Dentist (Dr Lee)');
  const f = ctx({ cals: [cal('Ahmed', [evs[0]])], slackFails: true });
  f.abEvening_(NOW, 19);
  check('Slack failed: not marked sent, so the next hour… (only 7 PM) or a rerun tries again', !/E1/.test(f.__store.APPT_BRIEF_SENT || ''), f.__store.APPT_BRIEF_SENT);
}

console.log('\nwired in');
{
  const R = read('Reminders.js');
  check('hourlyCheck runs it', /if \(typeof abEvening_ === 'function'\) abEvening_\(now, hour\);/.test(R));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
