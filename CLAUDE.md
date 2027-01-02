# VERA: how we work in this repo

## Rule: understand first, then confirm (every request, before any change)

Ahmed set this rule after changes were rushed on a misunderstanding. Don't start changing anything (code, Drive files, sheets, calendars, docs) until you fully understand what Ahmed means:

1. **Play it back.** In a few plain lines, say what you understood: what changes, what stays, what it looks like when done, and anything you'd leave out. Include the parts you're unsure about as questions.
2. **Wait for his OK.** Proceed only after Ahmed confirms. If he corrects you, play back the corrected version and confirm again.
3. **Mid-task corrections reset the clock.** If a new message changes or questions the direction, stop, play back the new understanding, and confirm before continuing. Don't patch ahead on a guess.
4. **Quick fixes too, when the intent isn't obvious.** A one-line bug fix with a clear cause can go ahead. Anything that could be read two ways gets played back first.

## Rule: design before building (every new feature or new behavior)

Ahmed set this rule for everything in this workspace. Before writing code for any new feature, new functionality, or a change to how something works:

1. **Ask clarifying questions first.** Ask the questions that shape the design: who it's for (Ahmed, Victoria, both), where it lives (full and/or lite dashboard), what it reads and writes, edge cases, what "done" looks like.
2. **Fit it into the code that exists.** Look for the existing pattern to reuse before inventing one, for example:
   - `veraCreateEvent_` for calendar events;
   - the Tasks tagging pattern (`hsSyncTask_`, `huSyncTasks_`);
   - the blocks shared word for word between `docs/app.js` and `docs/dashboard-lite.html`;
   - `tiSchema_` / `ensureSheet` for tabs.

   Say which existing pieces it uses and which files change.
3. **Keep it simple.** Push back on anything overcomplicated, unrealistic or not worth the effort, and offer the smaller version.
4. **Always make a mockup**, so Ahmed and Claude agree on what was understood before any code is built. Add boards to the mockups canvas (https://claude.ai/artifact/Na2HqFHSzJvJNXBK5gr19Y) in the same style, with notes for pushback and open questions.
5. **Build only after Ahmed confirms** the answers and the mockup.

**The only exception is quick fixes:**
- bugs;
- something implemented wrong;
- a small tweak to how an existing feature behaves.

These go straight to a fix, with no mockup. Still ask if the intent is unclear.

**When unsure which way to go, ask.** For example: is this a quick fix or a new behavior, a large fix, or something that might have been misunderstood? Ask Ahmed: "mockup first, or fix it directly?"

## Rule: ask questions survey-style, one at a time

Ahmed set this rule so he can answer questions easily. Whenever you have questions for Ahmed (design questions, a play-back with open points, choices in a plan):

1. **Use the question tool** (AskUserQuestion), not a list in the reply.
2. **One question per prompt**, then wait for the answer before asking the next. The next question can change based on the answer.
3. **Give 2–4 clear options**, with the recommended one first and marked "(Recommended)". Each option says what would happen.
4. **Make each question stand on its own**: name the feature and the thing being decided, because earlier text may not be on screen.

## Standing constraints
- Push only to the dev branch. Never release or push to main unless Ahmed says so.
- No PRs. No model IDs in commits.
- Every save, change or export tells the user what happened (#293).
- Test data is always invented.
- Writing to Ahmed's sheets needs his OK first.
- Gate: `env -u CHROMIUM_PATH PLAYWRIGHT_BROWSERS_PATH=/nonexistent node tests/run.js --node --controls`.
- Browser tests: `CHROMIUM_PATH=/opt/pw-browsers/chromium node tests/source/<test>.js`.
- Each new test gets a `ctl_*.js` control runner (with its own OUT folder), and every control must bite.
- Rebuild `docs/index.html` with `node docs/build.js` after editing `docs/app.js`.
