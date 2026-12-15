// Each control runner (ctl_*.js) writes its patched copy to its own scratch folder. Two runners
// sharing one collide when the gate runs them in parallel (CI runs 4 at a time), so each must be unique.
const fs = require('fs'), path = require('path');
const DIR = __dirname;
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const seen = {};
fs.readdirSync(DIR).filter(f => /^ctl_.*\.js$/.test(f)).forEach(f => {
  const m = /path\.join\(__dirname, '([^']+)'\)/.exec(fs.readFileSync(path.join(DIR, f), 'utf8'));
  if (m) (seen[m[1]] = seen[m[1]] || []).push(f);
});
const dups = Object.keys(seen).filter(k => seen[k].length > 1).map(k => k + ': ' + seen[k].join(', '));
check('every control runner has its own scratch folder (' + Object.keys(seen).length + ' folders)', dups.length === 0, dups.join('; '));
check('…and each starts with ctl, so .gitignore keeps it out', Object.keys(seen).every(k => /^ctl/.test(k)), Object.keys(seen).filter(k => !/^ctl/.test(k)).join(', '));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
