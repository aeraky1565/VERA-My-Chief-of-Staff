# VERA weekly code review: instructions for the Sunday run

A scheduled task runs this every Sunday evening in a fresh cloud session. Follow it exactly.
It is **report only**. The one change it may make to the repo is adding the CLAUDE.md rules
Ahmed has approved (step 2).

- Report page: https://claude.ai/artifact/M2ioZyFoZMvhYMDd3FeLow
  Its database holds everything. Read and write it with the `ArtifactData` tool, using that url.
- **Review `main`**: what is released and live. Approved CLAUDE.md rules are committed to the dev branch
  `claude/issue-187-design-fwm8la` and ship with the next release. Never push to main. No PRs, no GitHub comments.
- Never touch Google Sheets, Calendar, Drive, Gmail or Slack. Never fix code yourself.

## The data on the page

| Collection | One document per | Fields |
|---|---|---|
| `meta/state` | (one doc) | `lastSha` (last commit on main reviewed, may be empty), `since` (yyyy-MM-dd, used when `lastSha` is empty) |
| `findings/<id>` | finding | `area` (security, redundancy, optimisation, reliability), `sev` (High, Medium, Low), `title`, `where` (file:line or file · function), `why`, `fix`, `firstSeen`, `lastSeen`, `status` (open, fixed, hidden), `reason` and `hiddenOn` (set by Ahmed), `fixedOn` |
| `rules/<id>` | proposed rule | `text`, `evidence`, `proposed`, `status` (proposed, approved, later, added), `decidedOn`, `addedOn`, `commit` |
| `runs/<yyyy-MM-dd>` | Sunday | `week`, `since`, `from`, `to`, `commits`, `counts` {High, Medium, Low}, `keysHits`, `fixed`, `note` |

Finding ids are stable: `<area>-<file name without path or dots>-<short slug of the title>`, lowercase,
letters, digits and dashes only, at most 80 characters. The same problem keeps the same id week to week.
Pin every write with `if_version` from your read. Use `batch` for more than a couple of writes.

## Steps

1. **Set up.** `git fetch origin main claude/issue-187-design-fwm8la`.
   Read `meta/state`, then list `findings`, `rules` and `runs` (all pages).
   The range is `lastSha..origin/main`, or `git log --since=<since> origin/main` when `lastSha` is empty.
   If the range has no commits, still do steps 2, 4 and 6, and give the run a `note` saying no code changed.

2. **Approved rules** (on the dev branch: `git checkout claude/issue-187-design-fwm8la && git pull`).
   For each rule with `status: approved`:
   - Add its text to CLAUDE.md under `## Learned rules (approved from the weekly review)`.
     Create the heading at the end of the file if it isn't there. One bullet per rule, worded as approved.
   - Commit all of them in one commit, with the message "CLAUDE.md: add rules approved in the weekly review"
     and the repo's usual trailer. Push only to the dev branch.
   - Set each rule's `status` to `added`, `addedOn` to today and `commit` to the short sha.
   - Change nothing else in the repo.
   - Then `git checkout --detach origin/main` for the review. Steps 3 and 4 read main only.

3. **Review the range.** Read every changed file's diff with enough context to judge it. Check four areas:
   - **security**: leaked keys and personal data (below); routes that write without an owner check (`peopleOwnerOnly_`)
     when the routes next to them have one; anything sent to an outside service that carries personal details;
     HTML built from data without escaping.
   - **redundancy**: a helper written again when one exists (date formatters, sheet readers, `veraCreateEvent_`,
     `tiSchema_` / `ensureSheet`); blocks that must match word for word between `docs/app.js` and
     `docs/dashboard-lite.html` but have drifted; dead code the change left behind.
   - **optimisation**: sheet or calendar reads inside loops; reading a whole tab to use one column;
     repeated `getSheetByName` / `openById` in hot paths; nightly steps that are slow on big tabs.
   - **reliability**: nightly steps without a guard; a save that doesn't tell the user what happened (#293);
     a new test without a `ctl_*.js` control; tests that use real data; `docs/index.html` not rebuilt after
     `docs/app.js` changed; anything that breaks a CLAUDE.md standing constraint.

   **Keys and personal data: check every tracked file every week, not just the range.** Look for API keys and
   tokens (for example `AIza`, `sk-`, `ghp_`, `xox`, `-----BEGIN`, `private_key`, `Bearer ` followed by a value,
   and long hex or base64 strings next to words like key, token, secret), real email addresses, phone numbers,
   street addresses, account or card numbers, and names with personal details in tests or comments.
   Invented test data (`Example`, `Sample`, `+20 100 000 00xx`, `555` numbers, `example.com`) is fine.
   **Never copy a secret or personal value into the report.** Give the file:line and the kind only
   (for example "a Google API key", "a real phone number").

   **Severity.** High is **only** a leaked key or personal data. Everything else is Medium (it could break
   something, cost real time or money, or a rule is broken) or Low (tidiness, small drift).

4. **Update the findings.**
   - A problem found this week: if its id exists with `status: hidden`, skip it (Ahmed marked it not a problem).
     If it exists as open or fixed, set `status: open` and `lastSeen` to today. If it's new, create it
     with `firstSeen` and `lastSeen` set to today and `status: open`.
   - An open finding not found again this week: look at its file. If the problem is gone, set `status: fixed`
     and `fixedOn` to today. If it is still there, keep it open and set `lastSeen` to today.
   - Keep each finding to one line per field: plain words, what is wrong, why it matters, what to do.

5. **Propose rules (at most 3).** Look for corrections Ahmed made more than once: fix commits that undo the same
   kind of mistake, review findings that repeat across weeks, and wording in commit messages such as "again".
   Propose a rule only with concrete evidence (commit shas or finding ids). Skip any rule already in CLAUDE.md
   or already in `rules`, whatever its status. Create each as `rules/<short-slug>` with `status: proposed` and
   `proposed` set to today. The text is one sentence written as a CLAUDE.md bullet.

6. **Record the run.** Write `runs/<today>` with the counts of open findings by severity, `keysHits`
   (the number of open High findings), `fixed` (the number set fixed today), `commits`, `since`, `from` and `to`.
   Set `meta/state.lastSha` to the sha of `origin/main`.

7. **Finish.** End with one short message:
   - If anything is High: start it with "HIGH:" and say what kind of thing leaked and where, without the value.
   - Otherwise say "Weekly review done: N open findings, nothing high", and add "(rules added to CLAUDE.md)"
     if step 2 committed anything.
