# VERA — Virtual Executive & Reminder Assistant

> Your personal chief of staff, built on Google Apps Script + Claude AI.

VERA runs silently in the background of your life. Every night at 11 PM it reads your Google Calendar, Tasks, finances, PTO balance, travel plans, health appointments, career wins, shared interests, household chores, contracts, and more — then calls Claude AI to generate a prioritised list of flags. At 7 AM it delivers a morning briefing to your inbox. A React dashboard and full conversational chat interface let you view, manage, and act on every domain of your life in plain English. Slack integration brings real-time bidirectional chat and rich Block Kit notifications to your phone.

---

## Table of Contents

1. [Architecture Overview](#architecture-overview)
2. [Dashboard Tabs](#dashboard-tabs)
3. [Chat Interface](#chat-interface)
4. [Chat Actions](#chat-actions)
5. [Intelligence & Proactive Features](#intelligence--proactive-features)
6. [Nightly Pipeline](#nightly-pipeline)
7. [Triggers](#triggers)
8. [Running Things by Hand (`TestBench.js`)](#running-things-by-hand-testbenchjs)
9. [Flag System](#flag-system)
10. [Travel Module](#travel-module)
11. [Finance Module](#finance-module)
12. [Health & Wellness Module](#health--wellness-module)
13. [People & Relationships Module](#people--relationships-module)
14. [Career Module](#career-module)
15. [Home Front Module](#home-front-module)
16. [Slack Integration](#slack-integration)
17. [Data Model — Sheet Tabs](#data-model--sheet-tabs)
18. [Config Tab Reference](#config-tab-reference)
19. [Script Properties Reference](#script-properties-reference)
20. [Calendar Event Prefixes](#calendar-event-prefixes)
21. [Dashboard API Reference](#dashboard-api-reference)
22. [File Structure](#file-structure)
23. [Setup & Deployment](#setup--deployment)

---

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────┐
│                          Google Apps Script                         │
│                                                                     │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────────────┐   │
│  │ Calendar │  │  Tasks   │  │ Finance  │  │  Health/Travel/  │   │
│  │   .js    │  │   .js    │  │   .js    │  │  PTO/Career...   │   │
│  └────┬─────┘  └────┬─────┘  └────┬─────┘  └────────┬─────────┘   │
│       │              │              │                  │             │
│       └──────────────┴──────────────┴──────────────────┘           │
│                                 │                                   │
│                          ┌──────▼──────┐                           │
│                          │  Code.js    │  nightlyRun() 11pm         │
│                          │  (17 steps) │                           │
│                          └──────┬──────┘                           │
│                                 │                                   │
│              ┌──────────────────┼──────────────────┐               │
│              │                  │                  │               │
│       ┌──────▼──────┐   ┌───────▼──────┐   ┌──────▼──────┐        │
│       │  Claude.js  │   │ Summaries.js │   │  WebApp.js  │        │
│       │ (AI engine) │   │ (metrics)    │   │ (JSON API)  │        │
│       └──────┬──────┘   └──────────────┘   └──────┬──────┘        │
│              │                                      │               │
│       ┌──────▼──────┐                       ┌──────▼──────┐        │
│       │  Flags tab  │                       │  React dash │        │
│       │  (Sheets)   │                       │  (Netlify)  │        │
│       └─────────────┘                       └─────────────┘        │
│                                                                     │
│  ┌──────────────┐  ┌────────────────┐  ┌──────────────────────┐    │
│  │  Reminders   │  │  Slack.js      │  │  PatternRecognition  │    │
│  │  hourlyCheck │  │  3 channels    │  │  7 compound patterns │    │
│  └──────────────┘  └────────────────┘  └──────────────────────┘    │
└─────────────────────────────────────────────────────────────────────┘
```

**Key design decisions:**

- **All state lives in Google Sheets.** No external database. Every tab is readable and editable by hand, which makes debugging trivial and data portable.
- **Claude is called once per nightly run** for flag generation (not per sub-module), keeping API costs predictable. Individual sub-modules (chat, packing, weekend planner, etc.) make their own targeted calls.
- **All GET endpoints** — even mutating actions like acknowledge/snooze/resolve — use HTTP GET to avoid CORS preflight. The React dashboard uses `fetch` from a static file served from Netlify.
- **Secret-free code.** Every credential (API key, sheet ID, email, tokens) lives in Script Properties, never in source files.

---

## Dashboard Tabs

Two dashboards share one backend: the full dashboard (`docs/index.html`, built from `docs/app.js`) and Victoria's lite dashboard (`docs/dashboard-lite.html`). Each area groups its sub-tabs into icon tiles.

**Full dashboard**

| Area | Tiles › sub-tabs |
|------|------------------|
| **Home** | Two columns on a computer, one on a phone (see below) |
| **Chat · Flags · Tasks · Projects** | Conversational chat (also Slack #vera-chat); flags with urgency; VERA + Google Tasks; projects VERA drafts (shown only while active) |
| **PTO Planner** | Ahmed / Victoria balances, pace and clear windows · Victoria's balance in hours (#264): the balance entered in Config › Time off as of its date, plus 6.6 h on the 6th and 20th (Config `victoria_pto_accrual_hours`, `victoria_pto_accrual_days`), less vacation taken since; the next accrual and the year end; until the balance is entered, it asks for it · 📅 Next year: the PTO plan (#248); switched to the current year, it marks PTO taken (solid) and booked ahead (outlined) with initials, and the budget runs from the allowance through Taken so far and Booked ahead to today's balance · **The year turns over by itself** (PTOYear.js): the year always comes from today's date, for both of you, and VERA writes `pto_year` / `victoria_pto_year` so you can see it. On Jan 1 (or the first PTO load of the new year) the old year is closed: Ahmed carries his allowance + what he carried in − what he used into `pto_rollover_days`; Victoria carries her Dec 31 balance up to `victoria_pto_max_carryover` days into `victoria_pto_rollover_days`, and her balance restarts on Dec 31 at that number. Through January a "2026 final" card shows each carryover, Provisional while VERA re-works it each night (late-logged December days count), Final once you change it or on Feb 1. In December the card offers **Preview year close** (nothing saved). 📅 Next year shows this year and next, and opens on this year January–June and next year from July · Each person's view ends with 📅 PTO Events (folded until tapped, remembered on the device), 🏢 Remaining Company Holidays, then ✈️ Upcoming Travel · Lite's Today shows 🌴 Time off in this year (open unless folded; the year grid starts closed); with no breaks left it shows Use it before Dec 31, or says nothing is left |
| **Travel** | Plan (Trip Ideas, ARIA) · Trips (My Trips with summary, readiness, packing, luggage, leaving home, emails; Itinerary) · Places (Countries, Bucket List) · Travelers (Profiles, Our bags, Gifts) |
| **Finances** | Overview (Summary + quarterly check-in) · Day to day (Budget + What-if, Bills & cashflow, Groceries + receipt runs, Phone plan) · Long term (Net worth, Goals, Planned Purchases, FSA & HSA) · Paperwork (Accounts, Cards, Contracts, Tax) |
| **Shopping · Home Front** | Store lists with Done shopping · House (household, steward, vehicles, neighbourhood, leaving home), Chores, Kitchen (meal plan, recipes, pantry, takeouts), Hosting, Savings |
| **Health · People** | Body (fitness, morning routine), Care (prescriptions, appointments), Family (Family Planning + Cycle) · People, Dates, Gifts, Wish Lists |
| **Career** | Direction (North Star, Readiness) · Proof (Evidence, Credentials) · Search (Brand, Market) · Agents (Pipeline, Exchange) · Network |
| **Life** | Quick capture · Coming up · Growth (Now, Goals, Habits, Learning, Trials, Review) · Explore (Places, Trip lessons, Things we love, Ideas, Giving, Notes) |
| **System** | Reference (Assistants, Documents) · Checks (Test, API health, Agent health, Run log, Trip IDs, Script Properties) · Settings (Notifications, Trip emails, Config, Feature flags, People & access) |

**Practice logs from language apps (#259, `PracticeLogs.js`).** A language app such as ÉLISE keeps its own practice log in its own Sheet: a tab (default `Practice`) with a header row, one row per day, where VERA reads only `date` (yyyy-MM-dd), `minutes`, `theme` and `note`. Each night (step `plNightly_`, right after the Growth step), for the last 7 days, VERA logs each new day on the app's Growth goal with `lgLogPractice_`, which marks Growth's 8-week strip and the habit's year grid. If a day's minutes went up since the last run, it logs only the difference. What was sent is kept in the VERA State tab under `PRACTICE_LOG_SYNCED` for 60 days, so a rerun never counts twice. VERA never writes to the app's Sheet, and an unreadable Sheet is logged by tab name and skipped. To add an app, add one item to the Config row `practice_logs`: `[{"sheet": "<spreadsheet id>", "tab": "Practice", "goal": "GOAL-…"}]`.

**AGORA, the teachers' lounge (`Agora.js`, Life › Learn › Lounge).** The language teachers (ÉLISE for French; GRETA and BEA to come) sit in a small room. Each one's mood says where you stand: chatting (practised today; her bubble shows that day's `theme`), waiting (a greeting in her own voice), dozing (the gap since her last lesson is longer than her goal's weekly target allows: about 2 days at 4× a week, 3 at 3×, 4 at 2×) or proud ✨ (the weekly target is met). Under the room: this month's lessons and minutes per teacher, and her level on a track toward the goal's target level (the level is the `level` row of her own sheet's Config tab, the one her app teaches at, so there's one setting; a `level` column in her Practice tab is only a fallback; the target from the goal's title, e.g. "(>B1)"). A trip within 45 days to a country where her language is spoken brings her forward with a countdown, and the trip's Summary shows her too. One free slot today (20+ minutes between 6 AM and 10 PM, after now, from the calendars Growth reads) is offered to the teacher practised least this week; it's shown only. When two teachers were practised the same day they trade a line, each in her language, and the room's window and lamp follow the time of day. Tapping a teacher opens her app (or her sheet if she has none). System › Checks › Agent health ends with a quiet AGORA roll call (never late or failed, no flags) and what last night's practice sync did (`PRACTICE_LOG_LAST`). Route `agora` is owner-only and cached 10 minutes. The roster is the same Config row: each `practice_logs` item may also carry `name`, `lang`, `flag`, `app` (an https link) and `countries`; an item with no `sheet`/`goal` shows greyed out as coming soon and is never read or synced. VERA still only shows practice: the vocabulary and idioms stay in each teacher's app.

**Full dashboard Home.**
- **Left column:**
  - **Today:** the shared Joint Chaos calendar (`get_todays_events`), with a chip for the next trip, or the days until home while you're on one.
  - The active travel card, ARIA's book-now banner, Log a grocery run and Away mode side by side, and Easy Mode.
  - **At a glance:** one card, picked by what needs you most: a birthday within 14 days with no gift ideas, then spending over plan, then practice behind for the week, otherwise Coming up. It's amber when it needs you and opens its page. Four small chips let you peek at the others (the urgent one has a dot); a peek lasts until you leave Home.
- **Right column, Needs you:** high and medium flags, tasks overdue or due within 3 days, plus the lite Today's perks, coupons and house jobs (the shared `liteNeedsYou_`), soonest first. Five are shown, and "See all" shows up to ten. A row opens its tab.
- **Everything:** compact tiles, each with one or two lines, amber when it needs you; four across on a computer, two on a phone.
  - In this order: **Flags** (open, high, the top one), **Tasks** (overdue, next), **Mail & Packages** (with **✓ Got the mail!**), **Projects** (steps left), **Shopping** (the two biggest lists), **Which card**.
  - Then **Travel** (the next trip, packing done), **PTO** (both balances, next time off), **Money** (groceries against plan, the next bill), **FSA & HSA** (this plan year's FSA money left and its use-by date, amber when some would be lost; the HSA balance; opens Finances › FSA & HSA).
  - Last, **System health** covers the last nightly run (`home_nightly`), the assistants, the connections and Trip IDs; it names what to look at and opens System.
- **On a phone:** a bar at the bottom (**Home · Flags · Tasks · Chat · Travel · Money · All**) replaces the top row of tabs and the status strip, with badges for open flags and overdue tasks. **All** lists every tab in groups. Home starts with a greeting, then Today and the actions, Needs you (three, "See all" for more), At a glance and the tiles.
- **Updates:** pages are checked with the site every time they open (the service worker asks with `no-cache`), so a release shows on the next open.

**On the home screen (#243).** Both dashboards install as home-screen apps from the browser, with no app store: on iPhone, Safari › Share › Add to Home Screen; on Android, Chrome's Install app. The full dashboard's icon is the gold V; the lite one says VERA in blue. Each opens full screen on its own dashboard, and shows "No connection" when offline (nothing is cached, so updates arrive by themselves). On iPhone, enter your sign-in code once more in the installed app.

**Two people on one phone.** Each dashboard keeps its own sign-in: the full dashboard in `vera_token`, lite in `vera_token_lite`. So the same browser (and its two installed icons) can be the owner on the full dashboard and Victoria on lite. The first time lite opens after this change it keeps the sign-in both used to share; to switch lite to someone else, open lite's ⚙ and enter their code. A lite-only code opened on the full dashboard still goes to lite.

**Lite dashboard (Victoria):** a bar at the bottom of the screen: **Today · Lists · Chat · Trips · All**.
- **Today** shows, in order:
  - the day's calendar and the next trip;
  - **Needs you**: the three things due soonest, out of perks about to lapse, coupons expiring, house jobs due and packing. Perks and jobs tick off in place, and "See all" shows up to ten;
  - eight tiles that each say one thing ("Costco · 7 to buy", "Groceries → Gold", "Internet · due Wed").
- **All** is one grid of every area:
  - Everyday: Lists, Which card, Coupons, Chat;
  - Home: Kitchen, House, Chores, Hosting;
  - Money: This month, Saving, Our cards, Net worth;
  - Travel: My trips, Bucket list, Profiles, Gifts;
  - Family: Planning, Coverage, Eyes, Prescriptions, Wish lists, Addresses;
  - More: Projects, Settings, and Your assistants.
- **Under the bar** are the same tabs as before, with the same ids (`TOP_TABS`), so People & access and old links still work. A hidden tab has no button and no icon.
- **On iPhone**, the page runs to the screen edges (`viewport-fit=cover`), and the bar pads itself clear of the home indicator.

**Guides** (in `docs/guides/`, served by GitHub Pages):

| Guide | For |
|-------|-----|
| [VERA in 5 minutes](docs/guides/VERA_in_5_Minutes.html) | Start here: when VERA acts, how to write calendar events it understands, flags, asking VERA. Phone cards that print on one page |
| [User guide](docs/guides/VERA_Quick_User_Guide.html) | Every feature of the full dashboard: what it's for, where, how |
| [Working with your assistants](docs/guides/VERA_Working_with_Assistants.html) | Step by step, whose turn it is: trips with WILLA and ARIA, job search with TESS, work wins from PIES, and what to do when a link breaks |
| [Cheat sheet](docs/guides/VERA_Quick_Reference.html) | Two printable pages: where things are, common taps, chat examples, key settings |
| [Victoria's lite guide](docs/guides/VERA_Lite_Guide.html) | The lite dashboard, tab by tab |
| [System documentation](docs/guides/VERA_Documentation.md) ([PDF](docs/guides/VERA_Documentation.pdf)) | How VERA works inside, with a developer reference appendix. Rebuild the PDF with `python docs/guides/pdf/convert_to_pdf.py` (needs `reportlab`) |

---

## AI gateway and the AI page (#260)

Every AI request in VERA goes through one function, `veraAiFetch_(task, options)` in `AiGateway.js`.
- **Request and reply look the same as before.** Each call site builds the same Claude Messages request it always did and gets back the same response object (`getResponseCode()`, `getContentText()` holding Claude-shaped JSON), whichever provider answered.
- **Each call site names a task.** For example `chat`, `receipt_read` or `flags`. The task sets the tier (Fast or Smart) and the feature row on the AI page. `AI_TASKS_` lists them all.
- **When nothing can be sent** (AI off, no key, both providers down), the gateway answers **503** with `{"type":"error","error":{"type":"vera_ai_off","message":…}}`. Callers already treat a non-200 as "AI failed", so the feature pauses exactly as it does when Claude is unreachable.

**What the gateway decides**

| | |
|---|---|
| Mode | `ai_mode`: **on** (primary, then backup, then no-AI), **backup** (backup only), **off** (nothing is sent). |
| Providers | `ai_primary` / `ai_backup`: `claude` or `gemini`. Gemini requests and replies are translated to and from the Claude shape in the gateway only: text, images, PDFs, tools, tool results and stop reasons. Gemini Flash runs with thinking off, so it doesn't eat the output budget. |
| Models | `ai_model_<provider>_<fast\|smart>`. The defaults keep today's behaviour: Claude Sonnet 4.6 for both tiers, and Gemini 2.5 Flash. The picker offers Claude Sonnet 4.6, Haiku 4.5 and Opus 4.6, the models that accept VERA's current request shape. The 5.x models think by default and reply with extra blocks, so moving to them is a separate change. |
| Failover | After `ai_fail_count` (3) failures in `ai_fail_window_min` (10) minutes, a provider is skipped for `ai_retry_min` (15) minutes, and Slack is told unless `ai_notify` is `no`. These count as failures: network errors, 401/403/408/429 and 5xx. A 400 is the caller's mistake, so it's returned as-is with no failover. |
| Spend cap | `ai_daily_cap` (default $0.25). When it's reached, `ai_cap_action` decides: `backup` (default) or `noai`. |
| Never AI | `ai_never_<feature>` = `yes`. This holds only once that feature's no-AI version has shipped (`AI_FEATURES_[].phase` ≤ `AI_PHASE_SHIPPED_`). Before that it's ignored, and the page greys the option out. |
| Usage | Calls, tokens and estimated cost per provider per day, kept 62 days, in VERA State › `AI.AI_USAGE`, using the list prices in `AI_MODELS_`. Requests kept from going out are counted as `noai`. |

**Keys** stay in Script Properties: `CLAUDE_API_KEY` and `GEMINI_API_KEY` (use a **paid** Gemini key, because on the free tier Google may use what's sent to improve its products). VERA never moves or stores keys. With only a Gemini key, `getApiKey()` lets callers through, and the gateway supplies the keys. Gemini calls show in API health as `gemini`.

**System › Settings › 🧠 AI** (owner only: `ai_settings`, `ai_settings_set`, `ai_test`):
- a status line and an "Air-gap readiness" bar for the five phases;
- the mode switch: AI off asks first when features would pause;
- the full air-gap checklist, with links to revoke each key and a live "Keys in VERA" line;
- presets with estimated monthly cost: Best, Balanced, Budget, Off;
- a Fast and a Smart model per provider, with Test and Swap;
- the features table: Model, Use AI, Learned from AI, Without AI;
- spend per provider, in Claude blue and Gemini gold, against the daily cap;
- the failover rules.

Settings apply to the whole household. Victoria doesn't see the page.

**Phase 1** ships the gateway and the page. Without AI, these now work:
- **Phase 2:** photos.
- **Phase 3:** Chat.
- **Phase 4:** booking emails and inbox sorting.
- **Phase 5a:** nightly flags and briefings.
- **Phase 5b:** packing, meals, trip ideas and gifts, from your history.
- **Phase 5c:** web checks.

All are described below. Every feature now has a version without AI except Suggestions, which needs AI (its "Never AI" setting says so).

### Web checks without AI (#260 phase 5c)

When AI is off or down, each web check reads the page or the search results with plain patterns, in `WebNoAi.js`. When that reading isn't sure, it keeps what it had: a wrong answer costs more than none.

| Check | Without AI | When unsure |
|---|---|---|
| HOA site | Lines with a notice, meeting, warning or event word and an upcoming date become flags, marked "Read without AI". | No flags that run. |
| Parking rate | A "$NN per day" (or "daily … $NN") next to your lot's name, up to $200. | The saved rate stays. |
| Card perks | Flagged only when one search result names the perk and says it was discontinued, ended or removed. | The perk stays as tracked. |
| Lounge at an airport | Confirmed only when one result names the programme, a lounge and that airport's code. Lounge names are read from that airport's results, then pass the same grounding check as before. | The programmes you hold are listed instead. |
| Travel-day details | A phone number and street address from search results about that place, filling blanks only. | The itinerary's own details. |

### Packing, meals, trip ideas and gifts without AI (#260 phase 5b)

When AI is off or down, these suggest from what you already did, in `HistoryNoAi.js`. Nothing is written as a final answer: each suggestion lands where you review it first.

| Feature | Without AI | Where you review it |
|---|---|---|
| Packing list | Names the closest past trip to copy (same place, time of year, length, trip type). | Start from a past trip › Copy. Staples and clothes counts are added as usual. |
| Outfits by day | One look a day for the forecast, a travel outfit on travel days, an evening look where there's a dress code. | The outfit plan; nothing reaches the list until you press Add. |
| Meal picks | Dinners you'd have again, your recipes and past weeks, avoiding recent ones and Skip ones. A busy evening gets a recipe of 30 minutes or less, or takeout; a day away gets Away; a gathering keeps its name. | Suggested for the rest of the week: keep or untick each. Chat's "suggest meals" lists them without saving. |
| Trip recommendations | What you added on earlier trips to the same place, and bucket-list places in the same country. | Saved as pending, marked `history`; add or dismiss. The next run clears waiting ones, never ones you added. |
| Trip gifts | What you bought on earlier trips there, and ideas saved for the same place. | Shown, not saved, so the next ask with AI fills the place properly. |
| Birthday and anniversary flags | The person's wish list by priority (bought items left out), else their interests. | The flag. |

Place facts (best months, flight times) and recipe photos say AI is off instead of "try again". Recipe sites that publish their recipe data are still read without AI.

### Flags and briefings without AI (#260 phase 5a)

When AI is off or down, these are written from plain templates over your own data, in `BriefNoAi.js`. Each says "Written without AI".

| Where | Without AI |
|---|---|
| Nightly flags | Overdue tasks (High after a week), tasks due today or tomorrow, untouched tasks, and invitations you haven't answered within the week (High within 2 days). At most 10, on top of the rule checks. |
| Day plan (calendar email) | Today's events in order, with overlaps, back-to-back meetings and under 30 minutes between places called out; a heavy day later in the week; one task for the first free window, unless the day is busy. |
| Weekly trend | What got better, what needs attention, and one step for next week. |
| Monthly review | Overdue tasks first, else the oldest open flag, else leave days left. |
| Health | Each measure's direction, the gym range, and one tip. |
| Travel day | The day in order, a tip, and flight tips from the time-zone change (west: bed later before, stay up on arrival; east: the reverse). |
| Weekend memo | The weekend, what's planned and your wishes; no invented activities. |

Three fixes ship with it:
- Last night's flags are cleared before tonight's call, so a failed night can't write them again.
- The weekend memo is sent without AI instead of dropped.
- Ask VERA in Trip ideas says AI is off (and doesn't retry) instead of "busy".

Every AI call now names its task, so Never AI covers it: trip briefings, outfits, trip options, place facts, gift ideas, the parking-rate page and gift-card emails.

### Emails without AI (#260 phase 4)

Both email jobs stay **off** until you switch them on: `email_parser_enabled` for booking emails, and `email_admin_enabled` with its schedule for inbox sorting. Phase 4 only makes them work when AI is down. The no-AI readers live in `EmailNoAi.js`.

**Booking emails** (`runEmailScan_`). When the classify call can't reach AI (off, failing, over the cap, or Never AI for Booking emails), each email is read without AI instead of being dropped.

The email is read in this order:
1. **Booking markup.** Airlines, hotels, car firms and restaurants often embed schema.org JSON-LD in the email (`FlightReservation`, `LodgingReservation`, `RentalCarReservation`, `FoodEstablishmentReservation`, `EventReservation`, `TrainReservation`, `BusReservation`). VERA reads the type, title, date, times, place, confirmation code, seat and total from it.
2. **A sender layout learned from AI.** After an AI read, VERA keeps a rule for that sender's domain in the VERA Rules tab (kind `email`). The rule holds the booking type and the label words printed before the date and the confirmation code. It is kept only if reading the same email with it gives back AI's type, date and code. Nothing of the email itself is stored.
3. **Plain patterns:** a confirmation code (after a booking word, with a digit or in capitals), a flight number, a date, a time, and the place named in the subject.

Plain patterns are never sure on their own. What happens next depends on how the email was read:
- **Markup or a learned layout:** it goes down the normal path. That creates or enriches an Itinerary row marked `readWithoutAi`, with a flag ending "(read without AI · check it)".
- **Looks like a booking but isn't sure** (it has a date or a code): it becomes a **"Check this booking"** flag, marked `held` / `no_ai`.
- **Neither:** it is left unprocessed with the Gmail label **VERA/No AI**. The scan searches that label, so the email is read once AI is back, and the label comes off when it is.

Fixes made along the way:
- The two extraction calls now go out as `email_parse`, so Never AI for Booking emails covers them. They used to go out as `general`.
- If AI goes down between the classify call and the extract call, the email is kept for later. It used to be marked "enriched" with nothing in it.

**Inbox sorting** (`runEmailAdmin_`).
- **Learning.** Each AI sort teaches a rule per sender address (kind `sender`: the category it got).
- **Your corrections win.** The next sort reads the VERA/* labels on the last batch. If you moved an email to a different label, that sender's rule becomes yours. Corrected twice in a row, it goes to `review`. Only the thread id, sender and category of the last batch are kept, never the subjects or text.
- **When AI is down:**
  - a known sender gets its label;
  - an email with an unsubscribe header or link is Promotional;
  - everything else is left for AI, and the Slack summary says how many;
  - no draft replies are written.
- **Scan window.** The window stays open at the oldest email left for AI, so the next sort with AI picks those emails up. Threads that already carry a VERA label are skipped.

The AI page's Learned column shows booking senders (emails) and senders known / to review (inbox).

Tests: `test_emailnoai.js` (with `ctl_emailnoai.js`).

### Switching modes safely

A mode switch changes every AI feature for the whole household, so it is never one tap (`AiSwitch.js`). A mode switch means AI on, Backup only, AI off, or swapping which AI is primary.

- **Type to confirm.** Every switch opens a popup showing:
  - from → to;
  - what pauses (and that Photos and Chat keep working);
  - that it applies to everyone.

  You type the new mode's word to confirm: `ON`, `BACKUP`, `OFF`, or `CLAUDE` / `GEMINI` for a new primary. The server checks the word too.

  Model changes, presets that keep the same mode and primary, and Never AI choices only need **Save** in the popup. The number fields (cap, failover) save on their own.
- **Running jobs.** The popup reads the Run Log to show:
  - **running now:** a Running row under 7 minutes old;
  - **due within 10 minutes:** worked out from each job's last start plus its usual gap, so the nightly run, the morning email and the hourly check are found without knowing their schedules.

  When something is running or due, you choose:
  - **Switch after it finishes** (selected by default). The switch is queued, and a one-minute trigger (`aiApplyPendingSwitch`) applies it once nothing is running, after 30 minutes at the latest. A banner shows the queued switch with **Cancel switch**.
  - **Switch now.**

  Either way, a run that already started finishes on the setting it started with, because each run reads Config once.
- **Record and undo.** Every switch, queued switch, cancel and undo is written to the System Log and posted to Slack (#vera-logs), e.g. "AI switched from AI on to AI off by you, 9:42". **Undo** stays on the AI page for 5 minutes and puts back exactly what was there.

Tests: `test_aiswitch.js` (with `ctl_aiswitch.js`) and the popup checks in `test_aipanel_ui.js`.

### Photos without AI (#260 phase 2)

Eight photo readers go through one flow, `prRead_` in `PhotoRead.js`:

| Photo | Where | Read without AI |
|---|---|---|
| Receipt ("Done shopping") | Shopping list | store, date, total, item lines |
| Grocery run receipt | Grocery Run | the same, matched to your lists |
| Uber receipt or ride list | Airport ride | date, total, airport |
| Glasses or contacts prescription | Health › Eyes | OD/OS SPH, CYL, AXIS, ADD, PD, BC, DIA, exam, expiry, doctor |
| Gift card (front, back or PDF) | Savings › Gift cards | store, number, PIN, balance, expiry |
| Coupon | Savings › Coupons | store, discount, minimum, code, expiry, online or in-store |
| Schedule (sent on Slack) | Slack | one all-day event per dated line |
| Flyer | Home Front › Neighborhood | title, date, time, place |

How each photo is read:

1. **OCR.** Google Drive reads the text in the photo or PDF, for free and without AI. VERA uploads it into the "_VERA check" folder as a Google Doc, reads the text, then **always deletes the copy**, even when reading fails. Each read shows in API health as `drive:ocr`. It adds about 2–4 seconds and uses the Drive and Docs access VERA already has.
2. **AI**, exactly as before.
3. **Learning.** When AI answers and OCR found text, VERA pairs them and keeps reusable rules in the hidden **VERA Rules** tab:
   - `store`: a receipt or card header, mapped to the store (for example "WHOLEFDS MKT" → Whole Foods);
   - `line`: an item line's letters, mapped to the item's name, food and group;
   - `field`: the label printed before a store's card number, PIN or offer code.

   A rule is kept only if reading the same text with it gives back AI's answer. The same line text named two different ways is never learned.
4. **Without AI.** When AI is off, failing, over the spend cap, or Photos is set to **Never AI**, the answer comes from the OCR text: the learned rules first, then plain patterns. If OCR found nothing either, the screen says so and you type it in. Nothing is made up.

**What the screens show.** Each result says **Read by AI**, **Read without AI · learned**, or **Read without AI · check each field**. A prescription read without AI marks every number to check against the paper. On Slack, a schedule says "(read without AI, check the dates)".

**The Rules tab.** Columns: Kind | Key | Rule | Source | Used | Right | Corrected | Last used | Status.
- **Source** is claude, gemini or you.
- **What's stored.** Results and fingerprints only (an item line's letters, no prices or codes). No photo and no full receipt text is kept.
- **Your saves teach it.** When you save receipt lines that were read without AI, the name you kept becomes the rule (Source: you).
- **Counts.** A rule applied without AI counts as Used. When AI or your save gives the same answer, it counts as Right. When they give a different answer, the rule is replaced and counts as Corrected.
- **Status.** Corrected once, a rule's status is `check`. Corrected twice in a row, it's `review` and isn't applied, until an AI read or your save agrees with it again.
- **Speed.** Rules are cached for 6 hours, and every write clears the cache. A year should need well under 100 rows.

The AI page's **Learned from AI** column shows the Photos counts (stores, item lines, labels, how many need review). Coupon and flyer reads now get the same file checks as gift cards (a photo or PDF under 10 MB) and a clean error instead of a crash.

### Chat without AI (#260 phase 3)

When AI is off, failing, over the spend cap, or Chat is set to **Never AI**, Chat answers through `cnaRoute_` in `ChatNoAi.js` instead of showing an error. Before this, the web showed a raw "HTTP 503" error and Slack said "something went wrong".

The reader turns plain messages into the same `ACTION:` lines AI writes, and runs them through Chat's own `executeActions_`. Everything an action does stays in one place.

**What it understands** (say **help** for the list):

| You say | It does |
|---|---|
| Today · Tasks · Flags · Bills · Next trip · Shopping Costco | answers from your data |
| Add oat milk to Costco · Got paper towels | adds to a list, ticks an item |
| Remind me to call Sam friday · Done call Sam · Move passport to monday · Delete task passport | tasks (today, tomorrow, in 3 days, weekdays, 12/24) |
| Ack / Snooze … 3 days / Resolve *flag* | flags |
| Event dinner with Sam friday at 7pm | calendar |
| Paid electric · Idea: … · Date: Mom birthday 5/12 · Used $20 on Target | bills, ideas, important dates, gift cards |
| Pack sunscreen · Packed charger | the next trip's packing list |
| Gift cards · Subscriptions · My prescription · Is sunscreen FSA eligible · When is my next dentist | the existing read actions |
| note: … | your Notes, as before |

**How it behaves**
- **Names are matched to what you have:** your open tasks, flags, stores, bills, gift cards and packing items. One match acts. Several matches ask "Which one? 1. … 2. …", and you reply with the number. No match says so. It never guesses.
- **Deletes ask first.** So do resolving a flag, cancelling a subscription, archiving an idea and finishing a trip debrief: "Delete the task 'Renew passport'? Reply yes to confirm." The question lasts 10 minutes for that chat. A "yes" (or a number) goes back to it even if AI has come back on.
- **On screen:** replies say **Without AI**. The latest one shows its suggestions as tappable chips, with **Yes** and **Cancel** when it is asking to confirm. This works on the full and lite dashboards.
- **On Slack:** the reply ends with "_Without AI · try: …_".
- **Pictures:** a picture sent to Chat with AI off points you to the photo buttons, which work without AI (phase 2).
- **The note and evening check-in shortcuts** now answer `ok: true`. Before, the web showed their replies as an error.

**Learning from AI chats.** When an AI reply runs exactly one action, and every value in it is written in your message, VERA keeps the message as a pattern with those values blanked. For example, "put {2} on the {1} list" → `add_shopping_item|{1}|{2}`. It goes in the VERA Rules tab as kind `phrase`.
- **When a pattern is kept:** only if matching it against the same message gives the identical action back. A value that isn't in the message, such as a task ID or a worked-out date, means nothing is learned. So do two actions in one reply, or a message that is all one value.
- **Privacy:** only the pattern is stored, never your message or the values in it.
- **Counting:** a learned phrasing that runs counts as Used. One you turn down counts as Corrected. Turned down twice in a row, it goes to `review` and stops being used.
- **AI page:** the "Learned from AI" column shows how many phrasings Chat has.

**Tests:** `test_aigateway.js` (with `ctl_aigateway.js`), `test_chatnoai.js` (with `ctl_chatnoai.js`: every phrasing through the real dispatcher, reads, names, confirm, learning, `processChat_` with AI off) and `test_chatnoai_ui.js`, `test_photoread.js` (with `ctl_photoread.js`: OCR, every reader on sample text, learning, the flow, each reader wired) and `test_aipanel_ui.js`. The **gate** in `test_aigateway.js` fails the build if any other file calls an AI provider directly or names a Claude or Gemini model. Older tests that fake `fetchTracked_('anthropic', …)` forward `veraAiFetch_` to that fake.

## Chat Interface

VERA's chat backend (`Chat.js`) is a single Claude-powered conversational engine shared across three surfaces:

**Dashboard — Ahmed** (`?session=dashboard`)
Full-access chat. All 40+ actions are available. Receives the complete context bundle: flags, tasks, Google Tasks, calendar, summaries, PTO, goals, bills, recipes, home items, travel, interests, career, credit cards, prescriptions, contracts, countries, bucket list, and VERA NOTICES (proactive time-sensitive highlights). Capacity mode is injected into the system prompt so VERA adjusts verbosity based on how busy the day is.

**Dashboard — Lite (Victoria)**
Same backend and session as the main dashboard, surfaced in a simpler read-focused layout. Victoria can ask questions and trigger actions; VERA's responses adapt based on who is asking. Its Projects tab is scoped to projects owned by `Shared` or `Victoria` and shows the same health chip, next-up task, context and notes as the full dashboard, but offers only the task checkbox — adding, editing, reordering, drafting and creating projects stay in the full dashboard. This is a view scope, not a security boundary: both pages carry the same API token.

**Slack — #vera-chat** (`source: slack`)
Inbound messages from Slack are received via the Events API POST to `doPost()`, queued in CacheService, and processed asynchronously to beat Slack's 3-second acknowledgement deadline. Outbound responses are sent via `chat.postMessage`. User identity is resolved via `SLACK_AHMED_USER_ID` / `SLACK_VICTORIA_USER_ID` Script Properties.

**Source routing:** the `session` parameter on the chat action determines the conversation history key (`CHAT_HISTORY_{session}`). VERA maintains the last 10 exchanges (20 messages) per session.

**Web search:** when `VERA_SEARCH_API_KEY` is set, VERA can call Serper.dev (default) or Tavily for real-time information. All queries are PII-scrubbed before leaving the server.

---

## Chat Actions

VERA's chat system supports the following action categories, each backed by a live Apps Script implementation:

| Category | Actions |
|----------|---------|
| **Tasks** | complete_task, delete_task, update_task (rename/due date/status/recurring/notes), create_task |
| **Flags** | acknowledge_flag, snooze_flag, resolve_flag |
| **Projects** | create_project (with Claude-generated exhaustive subtask list, each task optionally `Task|Priority|Phase`), draft_project_tasks, append_project_tasks, add_project_task, complete_project_task, delete_project_task, set_project_owner, set_project_target, set_project_context, reorder_project_tasks, close_project |
| **Calendar** | create_calendar_event (creates in Google Calendar), add_gym_sessions (schedules workout blocks on travel days) |
| **Bills** | add_bill, mark_bill_paid (toggle), delete_bill |
| **Recipes** | add_recipe, delete_recipe, recipe_to_shopping (optional `items`: the card's scaled lines), POST recipe_read, POST recipe_save |
| **Meal Planning** | suggest_meals_week (AI-populated full week), set_meal (per-day override) |
| **Shopping** | add_shopping_item, toggle_shopping_item |
| **Home Items** | add_home_item, record_home_service, delete_home_item |
| **Goals** | add_goal, update_goal (status/title/category/progress/notes), delete_goal |
| **Ideas** | add_idea, add_thought (raw capture), shelve_thought (categorise), update_idea, promote_idea (→ task), archive_idea |
| **Interests** | log_interest (auto-capture from conversation), add_interest (explicit), delete_interest |
| **Travel — Itinerary** | add_itinerary_item (flight/train/cruise/ferry/hotel/dining/museum/beach/show/spa/skiing/snorkeling/theme_park/shopping/market/manual), update_itinerary_item, delete_itinerary_item, set_trip_context, set_trip_briefing |
| **Travel — Packing** | add_packing_item (ahmed/victoria/shared), check_packing_item, delete_packing_item, generate_packing_list (AI-generated from itinerary + weather) |
| **Countries & Bucket List** | add_country, delete_country, add_bucket_item, update_bucket_item (visited/stars), delete_bucket_item |
| **Takeouts** | add_takeout_restaurant, add_takeout_item, delete_takeout_restaurant, delete_takeout_item |
| **Pantry / Purchase History** | add_purchase, log_receipt_items (image → line items) |
| **Career** | add_career_win, add_career_goal, update_career_position |
| **Coverage** | fsa_check (is this FSA / HSA eligible? answered from the FSA documents in Resources, logged to Coverage Questions) |
| **Eyes** | eye_rx (the current glasses and contacts prescriptions, as text) |
| **Prescriptions** | add_prescription, mark_prescription_refilled |
| **Health Appointments** | log_health_visit (creates DR: calendar event), add_health_appointment, query_health_due |
| **Credit Cards** | log_card_used, mark_perk_used, update_loyalty_points |
| **Post-trip debrief** | Structured 5-question debrief capturing restaurants, highlights, skips, Victoria's highlights, and would-return decision |
| **Thought triage** | Walk through THOUGHT INBOX: shelve, promote to task, or archive |

---

## Intelligence & Proactive Features

### Nightly Flag Generation (Claude AI)

The core intelligence engine. After collecting events, tasks, summaries, PTO stats, and the Shared Interest Ledger, `Code.js` packages a single structured prompt for `Claude.js` and calls `claude-sonnet-4-6`. Claude returns up to 8 flags per night (configurable via `max_flags_per_night`) with urgency ratings (High/Medium/Low), a machine-readable `key`, and a plain-text `reason`. Flags are written to the Flags tab with deduplication (exact fingerprint + 60% token-overlap fuzzy match) to prevent nightly repeats for ongoing issues.

**The Flags and Tasks tabs.** Flags are grouped by area (from their Source: Finances, Vehicles, Home, Travel, Health, Career, Projects, People, Life, System, Other), High first, then by Due; a group starts open when it holds a High, and snoozed flags sit in their own group at the end. Filters by area and urgency. Each card shows its Due date ("due Fri", "overdue 2d"), a snooze menu (Tomorrow, 2 days, Monday, A week, or a date), **Go to it** (the vehicle's card, Bills, the trip, Agent health…) and **＋ Task**. Flags kept by a nightly check (`upsertKeyedFlags_`) are marked *automatic* and say what clears them (`FlagsTasks.js`). **Quiet flags (#258, `FlagQuiet.js`):** every flag has **Resolve**, which keeps its topic quiet until the flag's date passes (its Due, else the latest date its words name within 30 days, else 7 days); an automatic flag resolved by hand isn't reopened by its check meanwhile, and once the check stops raising it the quiet ends, so it can come back when things change. **🔕 Don't raise this again** (with a confirm) mutes a topic for good. A topic is its telling words: those in at most 3% of all flags ("Friendsgiving", "Costco"), never everyday ones ("AMEX", "task"); two flags share a topic when they share two such words, one in both titles (or three, one in a title). Each night, before Claude's flags are written, a repeat of an open, quiet or muted topic is held back; Claude also sees the last 3 weeks of flags with what was done with them (reuse the key; leave resolved, muted and VERA's own checks alone; say `changed` when something really changed). At the bottom of Flags: **Held back** (last night's, each saying why, with **Raise it**) and **Muted topics** (with Unmute). VERA's own tab *Flag Quiet* keeps one row per resolved or muted topic. On Tasks: Tomorrow / Next week / a date on each card, Undo for 5 seconds after a check-off (the write waits), Delete with a confirm in the edit form, the flag a task came from, and a folded **Done this week** with Reopen. The Tasks tab gains a `Completed` column (the day a task was checked off).

### Cross-Domain Pattern Recognition (`PatternRecognition.js`)

Runs nightly as Step 0q. Assembles a lightweight cross-domain snapshot and evaluates seven compound rule-based patterns that span multiple life domains. Single-domain flags are handled by their own checkers; this module only fires when two or more domains signal together.

| # | Pattern | Signals required |
|---|---------|-----------------|
| 1 | **High-Stress Compound** | Overdue tasks + high unacknowledged flags + no gym this week |
| 2 | **Goal-Behaviour Drift** | Active goals + gym sessions below target + task backlog growing |
| 3 | **Social/Calendar Gap** | Empty week ahead (not in pacing or Away mode) |
| 4 | **Overload + Pacing Mismatch** | High intensity week + pacing mode not active |
| 5 | **Meal Chaos** | Takeout ratio >70% in last 7 days + overdue tasks |
| 6 | **Backlog Accumulation** | Busy calendar + task neglect pile growing |
| 7 | **Health Neglect Compound** | Overdue health appointments + no gym sessions this week |

Config overrides: `pattern_max_flags` (default 2 per run), `pattern_dedup_days` (default 7 days before same pattern can re-fire).

### Coverage: cards, what the plans cover, FSA questions, perks (`Coverage.js`, `CoverageTab`)

**Health › Care › Coverage** (first under Care; on lite, Family › Coverage). One place to look things up instead of the insurance apps. Four tabs:

- **Cards.** Who has medical, dental and vision (a ✓ / ✗ grid), then a person switch and each of their cards: the provider, then every line from the household cheat sheet. Member IDs, group numbers and the like are hidden (••••1234) until **Show**, then **Copy**. The doctors and pharmacy come from the cheat sheet's Medical / Dental / Vision sections. A plan someone doesn't have is said plainly. Nothing is copied: the cards are read from the HouseholdInfo tab (Insurance › "Medical – Name", "Dental – Name", "Vision – Name") each time.
- **Covered.** Covered and not-covered services per plan, with a search, the source document and page. **Read the plan documents** (owner) sends the Resources rows that look like plan summaries (category HR & Benefits; names or tags with medical, dental, vision, SBC or plan) to Claude and fills VERA's **Coverage** tab. A row you correct (Edited = Yes) is never overwritten or duplicated by a later read.
- **FSA / HSA.** The FSA left and its use-by date, and the HSA balance (from Health Accounts). An ask box: "electric toothbrush" → Yes / Probably not / It depends, why, and the document it came from. The FSA documents are cached for 6 hours; the last 10 questions are kept in **Coverage Questions**. Chat answers the same question with `ACTION:fsa_check`. Deductibles and spending aren't tracked.
- **Perks.** Employer perks in VERA's **Perks** tab (Name, For, What, Link, Allowances like `therapy:6; coaching:6`, Resets). Hinge (the owner's) and Maven are added once. A perk with an allowance shows how many are left this year and a **Log** button per kind (refused once the year's allowance is used, or for a kind it doesn't have); uses go in **Perk Log**. **Add a perk** for more.

Routes: GET `coverage`; POST `coverage_read_docs`, `perk_save`, `perk_delete` (owner only), `coverage_ask`, `perk_log`, `perk_log_delete`.

### Eyes: glasses and contacts prescriptions (`Eyes.js`, `EyesTab`)

**Health › Care › Eyes** (lite: Family › Eyes). For each person (the owner, Config `eyes_people`, and anyone in the rows):

- **Glasses** and **Contacts** cards: the Rx grid (SPH/CYL/AXIS/ADD, or PWR/CYL/AXIS), PD or BC · DIA, the lens, the exam and doctor, an expiry pill, **See the photo**, and **Copy for an online order**.
- **Contacts supply** (#270), in pairs (one lens per eye), counted from the day the order **arrived** (Eye Orders › Received; an order shows **On the way** until **They arrived today**). Each order is its own size: boxes per eye × the usual contacts' lenses per pack (1 box of 6 = 6 pairs, 2 = 12, 3 = 18). It shows **Pair N of M**, a strip of the pairs, the next change, the days left, the run-out date and the reorder date; a box that arrives while lenses are in use waits for them to run out. **Reorder** opens the usual store's link.
  - **Change Tasks:** "Change contacts · pair N of M", due one lens life (a calendar month, 2 weeks; dailies have none) after the previous one was ticked; until it's ticked it's overdue and every later date waits. Ticking one makes the next straight away (`webCompleteTask_` → `eySyncTasks_`).
  - **Reorder:** a Task and a Flag 1 month before the last pair ends, or 2 months when the prescription expires first ("Book eye exam, then reorder contacts"). The Flag goes High 2 weeks before they run out; both stop once the next order is logged. When the next prescription is due soon after, it says how many pairs bridge to it.
  - **The next prescription:** 2 months before the prescription expires, with no exam on the calendar, Appointments' "Call … to book" Task. Once the exam is on the calendar, the final prescription is expected about 20 days later and "Order contacts on the new prescription · 12 months" is due a week after that.
- **Eye exam**: read from Appointments (`DR: <person> - Eye Exam` events); **Book it** uses Appointments' `appt_book` (a call Task).
- **＋ Add a prescription**: Glasses or Contacts, then **Take a photo** or **Upload a file** (an image or PDF). The page sizes a photo to 1600 px; `eye_read` sends it to Claude, which fills the numbers and lists what it wasn't sure of; those are marked until you type over them (`eyRxClean_` also marks off-step powers, an axis outside 0–180, an odd PD, BC or DIA). **Save with the photo** keeps the photo in the Drive folder "VERA Eye Prescriptions" (it needs the `drive.file` permission granted) and the row in **Eye Rx**; **Save without the photo** keeps just the numbers, the photo having only filled them in; the newest exam is the current one and the rest are **History**. Expiry, when not written: glasses 2 years, contacts 1 year from the exam.
- **Buying**: **Eye Usual** (what, brand, lenses per pack, each lens lasts: a month / 2 weeks / a day, store, link, price) and **Eye Orders** (date, what, boxes per eye, store, cost, paid with, notes, received).

Photos (and Notes pictures) are saved with the Drive service under the narrow `drive.file` permission (`DriveSave.js`): VERA can make and read back only its own folders and files. The people are the household from the cheat sheet (as Coverage reads it), plus Config `owner_name` when set and `eyes_people`.

Nightly `checkEyes_`: a flag 45 days before a prescription expires (High once expired), the reorder flag above, and "Did your contacts arrive?" 14 days after ordering with nothing marked received. Each flag closes itself. It also makes the Tasks above (`eySyncTasks_`), each once: they're tagged `VERA eyes:change|…`, `VERA eyes:reorder|…`, `VERA eyes:neworder|…` in their notes.

Routes: GET `eyes`, `eye_photo`; POST `eye_read`, `eye_save`, `eye_delete`, `eye_usual_save`, `eye_usual_delete`, `eye_order_log`, `eye_order_delete`, `eye_order_received` (both of you).

### Signal Learning & Noise Filtering (`SignalLearning.js`)

Tracks flag engagement over time in the `SignalLearning` tab. Each flag key pattern receives a score starting at 100. Score decreases when flags are snoozed (−20) or expire unactioned (−15); it increases when acknowledged (+10) or resolved (+25). A pattern is suppressed when its score drops below 25 after at least 5 sightings. Suppressed patterns are fed into the nightly Claude prompt as a noise-filter list so VERA stops generating redundant flags.

### Pacing & Capacity Mode (`Pacing.js`)

**Away mode** (`Away.js`, #246) is on while you're on a trip. VERA turns it on by itself each night when today falls within a trip in the Itinerary tab that isn't Victoria-only. You can also turn it on by hand from Home (✈️ Away mode…), for a trip VERA can't see, and end it early the same way. While it's on:
- Flags are still written, but nothing escalates.
- Each notification follows its **While away** setting (System › Notifications): **Send**, **Hold** (saved and counted for the catch-up), or **Send if due** (sent only when its deadline falls before you're back). The defaults: travel messages, ARIA Book now, the system logs and the watchdog send; High flags, bills, contracts and coupons send if due; everything else is held. Config `notif_<key>_while_away` overrides one.
- The morning email becomes the short **away edition**: today's plan, your flights, and only what got through. A flag gets through when it is High, comes from a source with a deadline (bills, contracts, coupons, card perks, travel documents), and its **Due** date (Flags tab column L) falls before you're back.
- Home shows a banner with what's held, and the capacity mode for trip days is `busy`.
- Fitness consistency checks, goal check-ins and pacing escalation are paused, as before.
- When Away mode ends (a trip of yours ends, the switch's date passes, or you tap "End away mode"), the first morning email after starts with **While you were away** (#244), once: the flags raised in those days (the 5 most urgent open ones listed, the rest counted), the tasks that went overdue (up to 5), what was held (one line, by kind), and the mail waiting. A part with nothing in it is left out, and with nothing at all there's no section. On a morning with no flags, when the briefing isn't sent, it goes on its own.

**Pacing mode** is activated by the miss-rate checker. If 2+ domains show missed targets (gym sessions, overdue tasks, unacknowledged flags, overdue chores) within a 48-hour window, VERA fires a Medium deferral-offer flag. If the offer is not responded to within another 48 hours and the pattern persists, VERA auto-activates pacing mode for 7 days: defers upcoming non-recurring tasks to next Monday and pauses routine Anticipator reminders.

**Capacity mode** is inferred nightly from tomorrow's calendar load (meeting density, total committed hours). The result (light/normal/busy) is injected into the chat system prompt to adjust VERA's verbosity and which priority levels it volunteers.

### Anticipator — Reminder Engine (`Reminders.js`)

Runs every hour via the `hourlyCheck` trigger. Evaluates a set of rule-based nudge rules and sends messages via Slack (#vera-notifications) with email fallback. Each rule has a cooldown tracked in the `Reminders Memory` sheet to prevent repeated nudges. Rules include:

- **Ergonomic break** — every ~60 minutes on weekdays 9am–6pm
- **Hydration check** — every ~120 minutes on weekdays 8am–6pm
- **Calendar opportunity window** — detects free blocks ≥90 minutes and suggests using them for a high-priority task
- **Evening mobility** — configurable hour each evening
- **Bills due** — alerts when a bill is due within the next few days
- **Trip packing reminder** — nudges about packing status for upcoming trips
- **Goal check-in** — periodic prompts to review goal progress
- **Home service due** — alerts when a home item's service interval is approaching

### Weekend Planner (`WeekendPlanner.js`)

Fires every **Wednesday** at ~8am (`Reminders.js` gates on `day === 3`; the hour is configurable via `weekend_planner_hour`). Generates a "Weekend Decision Memo" delivered via Slack/email and as an all-day Google Calendar event on the upcoming Saturday. The memo presents three archetypes: THE EXTENSION (goal-anchored activity), THE CONTRAST (rest/recharge, weighted higher when the intensity signal is high), and THE PROTOTYPE (new experience not already in the Interest Ledger). Draws on goals, the Shared Interest Ledger, PTO balance, and open calendar windows.

**Travel awareness.** The memo works out where Ahmed will be on *each* weekend day (`weekendTripFor_` / `getWeekendLocationPlan_`) rather than only asking whether he is away today. The destination is resolved with `inferTripDestination_` and must geocode before it is used; when a multi-city string like `"Puerto Plata / St Thomas / Tortola"` fails, `firstLocationSegment_` retries with the first leg — **never splitting on a comma**, since `"Fairfax, VA"` is one place and `geocodeLocation_` depends on that form. Weather is then fetched per distinct place, keyed on coordinates — one call for an ordinary weekend, two for a split one — and the event search runs against the place he will actually be. **Every weather line names its city**, at home as well as away, so a temperature is never ambiguous.

**Weather always lands.** Each day resolves to one of three bases: `destination` (away, placeable), `home`, or `home-fallback` (away, but nowhere nameable). A fallback shows **home's** forecast rather than nothing — an empty weather section reads as broken — and `weatherFallbackSentence_` supplies one plain-prose line saying so. Both renderers call it, and a test asserts neither ships the numbers without it: `SAT · Fairfax, VA · 61°F` on a weekend spent in Tampa is the original bug rendered identically. The event search deliberately keeps the stricter rule and still refuses to run — weather is a fact about a place, an outing is a suggestion.

When there is genuinely no weather, `getWeekendWeather_` logs **which** of five reasons applied (`no weather — …`) instead of the single `weatherData=null` that made a dead API key, a blank `weekend_planner_home_city`, a failed fetch and a weekend past the 5-day forecast horizon all look the same. That horizon is also why Wednesday matters: a Monday run would put Sunday outside the window.

**Prompt register.** Several prompt strings used to be finished sentences about Ahmed in the third person, and Claude lifted them into the memo verbatim — "the destination could not be determined", system register in the middle of a warm note. Those are now written as instructions (`STATE: away…`, `DATA NOTE: …`), and the prompt carries an explicit rule never to describe the memo's own construction: no sections, no missing data, no explaining an absence. Where an absence genuinely shapes the weekend, it is stated as a plain fact in the prose.

**Running it on demand.** `testWeekendMemo()` generates this weekend's memo and
prints the prompt and finished text to the execution log without sending
anything — no email, no Slack ping, no calendar event, no cooldown entry, and
crucially no planner-history write (that is the anti-repeat record; writing it
would make the next real memo avoid suggestions it never made). It ignores the
~6.25-day cooldown, which is the point, and costs one Claude call per run.
`runWeekendPlanner_` itself is underscore-private and so hidden from the Apps
Script Run menu — this is its handle, as `testExplorer()` is for `runExplorer_()`.

A trip covering the weekend is classified `away` *before* the pre-departure check. That ordering matters: a trip starting on Saturday used to match `pre_major_trip` (`daysAway <= 4`) and instruct Claude to suggest something "short, local, and low-energy" — local to a home he would not be in. `pre_major_trip` now fires only for a trip starting after the weekend ends, which is the case it was written for.

### Trip Identity (`Trips.js`)

Every trip has an immutable **Trip ID** — `TRIP-9F3A7C21B0D4` — minted once and
never changed. Label, start and end dates track the current truth and are free
to move underneath it.

**Why it exists.** Trip identity used to be the string `startDate + '|' + label`,
computed fresh at sixteen call sites and frozen into eight tabs at write time.
Nothing could rewrite it: `webUpdateItineraryItem_` edits columns 3–10 and has no
branch for the key column at all. So when a cancelled flight moved a trip's start
date, the trip acquired **two identities** — the old key on every row already
written, the new one from the calendar. That produced two travel-day emails (one
per key), a pre-trip briefing that re-sent because its latch is keyed on the same
string, and a post-trip email that fired early because the new key owned only a
sliver of the itinerary.

**The registry** is the `Trips` tab: `Trip ID | Label | Start Date | End Date |
Calendar Event IDs | Aliases | Created | Last Seen | Status`. Event IDs is a
**set** — a cruise is assembled from a Board/Disembark pair, and the same trip
shared to a second calendar keeps one iCalUID. `Aliases` holds every legacy key
the trip has answered to. `Status` carries `merged:<TRIP-…>` forwarding, so a
losing ID still held by a chat transcript or an open tab resolves rather than
vanishing.

**Matching, first match wins:**

| | Survives | Fails when |
|---|---|---|
| 1. Calendar event ID | date edits, title edits, cross-calendar sharing | the event was deleted and recreated |
| 2. Alias | rows and clients predating the ID | a key never seen before |
| 3. Label + dates within **14 days** | a delete-and-recreate, a rebooked flight | the trip was renamed *and* moved at once |

Branch 3 is why the tolerance is generous rather than exact: reacting to a
cancellation often means deleting the calendar entry and making a new one, which
mints a new iCalUID, and only proximity saves the ID then.

**It never guesses.** Two matching records produce no new ID — it takes the
nearest range, breaks ties on the oldest `Created` so the answer is deterministic
across the 600-second trip cache, logs it, and raises a low-urgency flag. Minting
when unsure is precisely the failure being fixed.

**Where IDs are minted.** In `getUpcomingTravel_`, after `filterSubEvents_` and
**before** the cache write — a cache hit must never serve trips with no ID. The
matcher is idempotent, so a cache miss re-resolves every trip to the ID it
already has. A `LockService` lock stops two concurrent cold loads both minting;
on lock failure it resolves read-only and leaves the ID blank, because a briefing
with no ID is recoverable and two IDs for one trip is not.

**How the rest of the system asks.** Minting the ID was only half of it — every
consumer still compared the frozen `startDate|label` string, so the anchor existed
and nothing used it. Two helpers bridge that, and neither writes:

| Helper | Use |
|---|---|
| `tripKeysFor_(key)` | **every** key string the trip has answered to — what a read filters on |
| `canonicalTripKey_(key)` | the single key to **write** with, so new rows stop adding to a split |

Both resolve with `mint: false` **and `touch: false`**. The second matters more
than it looks: `resolveTripId_` calls `touchTripRow_`, which writes the label and
dates it was handed onto the matched row. That is correct when the fields came
from the calendar and destructive when they came from a legacy key — a key's date
prefix is the trip's *old* start date, so without the gate a single lookup reverts
the registry to whenever that key was minted, including the end date the post-trip
timing depends on.

Reads use `tripRowMatches_(cell, keys)` rather than `=== tripKey`, so a trip
holding two keys reads as one trip everywhere.

**Send latches key on the Trip ID.** `PRETRIP_48H_`, `PRETRIP_NB_`,
`POSTTRIP_NUDGE_`, `POSTTRIP_RECAP_` and `POSTTRIP_DEBRIEF_` all go through
`tripLatchSeen_` / `tripLatchMark_`, which check the ID first and then every
legacy key the trip has used. The flag dedup keys (`pretrip_briefing_`,
`posttrip_capture_`) go through `tripFlagKey_` for the same reason — the old form
embedded the key string, so a trip whose date moved flagged twice.

> **Run `tbSeedTripLatches()` once, before relying on this.** Changing the latch
> key orphans every in-flight trip's existing latch, and the next nightly run
> re-sends every pre- and post-trip email — the exact bug being fixed. Seeding
> copies each legacy latch onto its Trip ID, preserving the original timestamp. It
> is additive and idempotent: it writes only where an ID latch is missing, deletes
> nothing, and running it twice changes nothing. The readers also fall back to the
> legacy key for one release, so a missed seed still cannot re-send.

**Post-trip no longer fires early.** `getRecentlyCompletedTrips_` groups by Trip
ID and takes `endDate = max(registry end, latest row across every key)`. Before
this it grouped by the raw key string, so a trip whose start date moved had its
newer key owning only the rows written after the change — its "latest row" was the
departure day itself, the email fired days early, and the zero-day span is where
"1 night" came from.

`tbTripIdentity()` prints every trip, its ID, every key it answers to with row
counts, the end date post-trip would now compute, and any itinerary key belonging
to no live trip. Read-only: it writes nothing and cannot mint.

**Why the other tabs still show old keys — and how they connect.** Nothing rewrites
the key column when a trip's dates move, so a trip that split keeps both strings in
the sheet. That is deliberate: rows are found by **resolution**, not by rewriting.

But resolution only works if the registry knows the old key, and it cannot learn it
on its own: `attachTripIds_` sees trips as the **calendar** describes them, and the
calendar has already moved on. The old key exists solely in sheet rows. Until it is
adopted, `Aliases` is empty, `tripKeysFor_` returns a one-element set, and every read
still sees half the trip.

`adoptLegacyTripKeys_` closes that. It scans the eight trip-keyed tabs, and any key
that resolves to a live trip but is not that trip's canonical key is recorded as an
alias. It runs in the nightly pass as **Step 0e-ii**, before the pre-trip and
post-trip steps that depend on it, so the next moved date heals itself.

It resolves with `mint: false, touch: false, strict: true`. `strict` is the
important one: where minting picks the nearest match on ambiguity — refusing would
strand a real trip — adoption **refuses**, because the only cost is one key staying
unattached, against the risk of handing one trip's rows to another. Additive and
idempotent; a second run writes nothing.

`tbAdoptTripKeys()` previews it without writing. `tbTripIdentity()` separates keys
that are **adoptable** (a live trip owns them) from ones that are genuinely
**orphaned** (no trip does) — the two look identical otherwise, which is exactly what
makes "the tabs still show old keys" hard to read.

> The two fixes are independent and both matter. The registry anchor protects
> post-trip *timing* even before adoption, because `getTripBoundsByKey_` seeds the
> end date from the calendar. Adoption restores the *rows* — the itinerary, the
> recap contents, packing counts — and becomes the only protection when a trip has
> no registry end date.

**Readers prefer the Trip ID (#239 phase 2).** Every trip tab carries a Trip ID as
its last column (`TripIds.js`). Readers ask `tripRowIs_(keyCell, idCell, tripKey)`:
when a row has a Trip ID and the trip resolves to one, the IDs decide, so a moved or
renamed trip keeps every row, even one under a key the registry never adopted, and a
row carrying another trip's ID is never read as this trip's. A row with no ID, or a
trip that doesn't resolve, matches by key exactly as before. One-pass tallies bucket
rows with `tripTallyKey_` (the ID when there is one), and TripMeta's one-row lookup
takes the ID column (`tripKeyRowIndex_(keys, tripKey, ids)`). Writers still find
rows by key: switching them (step 3) waits until **System › Checks › Trip IDs**
(`trip_id_check`, read only) has shown no row without an ID and no mismatch for a
week of nights, and VERA makes a dated copy of the sheet first. The Trip Key column
stays filled on every tab; ARIA reads it.

**Why the week of clean nights kept restarting (#249), and the fixes:**
- **A merged trip answers as the trip it was merged into.** A trip whose Status is
  `merged:TRIP-X` hands its aliases and calendar events to X (`tripSurvivorOf_`, following
  a chain). A row still holding the merged ID is moved to X by the nightly fill
  (logged), not counted as a mismatch.
- **One trip on two calendar events.** For example, the same trip held on two possible
  weekends while you wait on other people. Such a trip used to take the dates of
  whichever event was read last, so its dates and its keys' matches changed from night
  to night. Now a touch from an event the trip already has keeps the span of all its
  events (`tripSpanFor_`), and each event's own `start|label` is kept as an alias. A
  newly attached event (a calendar entry made again) still moves a trip, as before.
- **The panel says what reset it.** A night that isn't clean stores up to 5 rows
  (tab, row, key, ID, why) in VERA State (`trip_ids_last_reset`). System › Checks ›
  Trip IDs shows them as *Last reset …*.

**Repairing a trip that already split.** `repairOrphanTripKeysDryRun()` from the
editor lists every trip key across all eight tabs that resolves to no live trip,
with per-tab row counts and the trip it would merge into. It changes nothing
until you hand it a mapping you have read:

```js
repairOrphanTripKeys_({ dryRun: false, merges: { '2026-09-19|Florida Trip': 'TRIP-9F3A7C21B0D4' } });
```

It writes the alias first, so a half-failed run has already mapped the orphan and
nothing re-mints. It **refuses** a merge where both halves have a different
TripMeta Context or Notes, printing both so you choose.

**Fixing it from the page.** System › Checks › Trip IDs does the same without the
editor (owner only; anyone else sees the list without buttons):

- **Keys that name no trip** (`trip_orphans`) lists each orphan key once, biggest first,
  with its rows per tab and the trip VERA thinks it is (the live matcher, minting and
  writing nothing). Per key:
  - **Merge** into the trip in the picker (it starts on VERA's guess) runs
    `repairOrphanTripKeys_` for that one key. A Trip details conflict comes back as
    the reason, and nothing changes.
  - **Register as a past trip** (after a confirm) adds a registry row with status
    `past`, named and dated from the key, ending on its latest Itinerary date, with
    the key as its alias. A second tap finds the key already fixed and adds nothing.
  - The picker lists the **registered** trips (the registry gets a trip when the calendar shows it
    coming up), then the other keys under **Not registered yet**, so an older trip can be picked
    too. Picking one registers it as a past trip, then merges this key into the ID it got, after
    one confirm. If that merge is refused, the other trip stays registered and this key is left
    to merge or register on its own.
  - **Leave** hides it until the next count.

  Merge and register both fill the Trip IDs at once (`trip_orphan_fix`, `{key, how, tripId}`).
- **Trip details' header row has drifted** shows when TripMeta is skipped. **Check the
  repair** is a dry run of `repairTripMeta` (values it would move back, duplicates it
  would clear, extra labels it would remove, or why it can't). **Repair Trip details**
  (after a confirm) runs it and fills the IDs (`trip_meta_repair`, `dryRun: 'yes'` for the check).

Rows are re-keyed to the target's **canonical key**, not its bare `TRIP-…` id.
`getRecentlyCompletedTrips_` and `getTripBoundsByKey_` both skip any key that is not
`yyyy-MM-dd`-prefixed and derive the departure date from that prefix, so rows
migrated to ids would disappear from post-trip entirely. The id stays the real
identity; the key is its current display form. (`tripKeysFor_` carries the id in its
set regardless, so rows an earlier run already rewrote still match.)

Use it only when you want the sheet itself tidied — adoption already makes the rows
resolve correctly without touching them.

### Pre-trip & Post-trip Pipeline (`PreTripBriefing.js`, `PostTripCapture.js`)

**Pre-trip briefing:** nightly Step 0f checks for trips departing within the configured window (default 48 hours). For each qualifying trip it assembles a structured High-urgency flag containing weather at the destination, flight status, itinerary overview, confirmation numbers, cancellation deadlines, and packing completion status. Fires exactly once per trip via the flag deduplication system.

**Post-trip capture:** nightly Step 0g checks for trips that ended within `posttrip_capture_delay_days` (default 1 day). Fires a prompt flag inviting Ahmed to debrief the trip via chat. The chat backend handles the structured 5-question debrief flow, logging restaurants, highlights, and countries visited.

### Health Appointment Tracker (`HealthTracker.js`)

**Health › Appointments** (`HealthAppointmentsTab`, `Appts.js`): a **Both / Ahmed / Victoria** switch; **Needs booking** first (overdue first, then due within 30 days) with **Book it → Task** (one Task "Call Dr. Lin to book an eye exam", the phone in its notes) and **Booked ✓**; then **Booked** (marked, or already on the calendar); up-to-date ones fold away. Each person + appointment type has a typed **Doctor** and **Phone** (Doctor ✎), kept in an **`Appointment Contacts`** tab (Person, Type, Doctor, Phone, Booked On) made on first save; without a typed doctor, the calendar's provider shows. A booking counts until a visit after it appears on the calendar. Log visit still adds today's visit to the calendar.

Scans all Google Calendars for events prefixed with `DR:`. Title format: `DR: Ahmed - Annual Physical` or `DR: Victoria - Dentist Cleaning - Dr. Patel`. VERA derives the person, appointment type, provider, last visit date, and scheduled next date — then computes days until the next appointment is due based on default intervals. Flags are generated nightly when appointments are approaching or overdue.

Default intervals (months):

| Appointment type | Interval |
|-----------------|----------|
| Annual physical | 12 |
| Dental cleaning / dentist | 6 |
| Eye exam / optometrist / ophthalmologist | 12 |
| Dermatology / dermatologist | 12 |
| Gynecology / OB-GYN | 12 |
| Therapy / therapist / chiropractor | 1 |
| Cardiology / endocrinology / allergist | 12 |
| Urgent care | 0 (never flagged — episodic) |

Override the default for any appointment by adding `interval:N` in the Google Calendar event description.

### Monthly Life Review (`MonthlyReview.js`)

Runs on the 1st of each month. Assembles a structured review of the prior month covering: goals by status, tasks snapshot, finance summaries, PTO burn-down pace, travel completed, flag counts (generated/resolved/unresolved), and a Claude-generated "one thing to carry forward." Delivered as a Low-urgency flag and archived to the `Monthly Reviews` tab (append-only).

### Important Dates + Birthday Auto-Sync (`ImportantDates.js`)

Nightly Step 0a scans the "Joint Chaos" shared Google Calendar for birthday events in the coming year and auto-adds any new entries to the `Important Dates` tab (recurring, lead time 30 days); a person is matched by their whole name, so Luca is not Lucas. The nightly flag engine gives the full 30/7/1-day reminders (with gift suggestions at 7 days) for people with a card in Gift Ideas and for dates with no person; everyone else gets one plain note on the day.

### Gym Tracker (`GymTracker.js`)

**Other workouts count too** (`Workouts.js`): besides `EXERCISE` in the description, an event whose title starts with a workout word (Run, Swim, Yoga, Class, Spin, Bike, Hike, Tennis, Gym, Workout…, optionally after Morning / Evening / Lunch…) is logged with the same **"Did you go?"** check-in; "Run errands", "Class reunion" and meetings aren't. The Gym Log gains **`Type`** and **`Minutes`** (named on first write). **Health › Fitness** (Ahmed) shows this week's dots against the weekly target (Config `fitness_weekly_target`, 4 by default), the streak of weeks that met it, this month's count, the check-ins, **＋ Workout** for one you didn't plan (type, minutes, a past day if you like; `workout_add`) and recent workouts.

Nightly Step 0i scans the past 24–48 hours of all Google Calendars for events with `EXERCISE` in the description that have already ended. Each new session is logged to the `Gym Log` tab and a check-in flag is written. The fitness consistency checker (`Fitness.js`) runs in parallel and generates a Low flag on the configured day of the week (default Wednesday) if the weekly session count is below `fitness_weekly_target`.

### Finance Overview Dashboard (`Finance.js`)

The Finance tab in the dashboard shows: net income vs. spend (from the budget tracker’s Household Split tab, Config `sat_sheet_id`), spending by category from the Transactions sheet (Config `transactions_sheet_id`), cashflow timeline, and bill status. Transaction data uses the Empower CSV export format. Categories can be configured for exclusion via `finance_skip_categories` in the Config tab.

### Notifications: one home per kind (`Notify.js`, #250)

Every kind in `NOTIF_REGISTRY` (Code.js) has one home, chosen in **System › Settings › Notifications**. The kinds are grouped by category, with **Act now** between Travel and Routines. Each row has:

- **Where:** Slack, Morning email, or Off (`notif_<key>_delivery`). A check-in, which expects a reply, is Slack or Off. A long read (weekly trends, monthly review, the weekend memo) is Email or Off.
- **Slack channel**, when it goes to Slack (`notif_<key>_channel`): #vera-notifications, #vera-chat, #vera-act-now, #vera-logs, or any other channel by name.
- **While away:** Send, Hold, or Send if due.

The old `notif_<key>_enabled = FALSE` still means Off.

**One home.**
- **Morning email by default:** Medium and Low flags, vehicles, contracts, coupons, home service, travel documents, certifications, the PTO plan, the quarterly check-in, goals and growth, Daily Discovery, and USPS.
- **Pushed:** a bill due, a High flag, packing, the pre-trip and travel-day briefings, leaving home, cycle reminders, and movement.
- **#vera-chat:** the morning check-in and the evening check-in.
- **Email:** the weekend memo. It goes Wednesday at `weekend_planner_hour` with no Slack ping.

**Fewer pings (`notifGate_`).** Before a push goes out:
- a Morning email kind waits for tomorrow's email;
- so does a push during **quiet hours** (`notif_quiet_start`–`notif_quiet_end`, 21:00–07:00) or past the **daily cap** (`notif_daily_cap`, 6). Travel, leaving home and Act now are exempt, and check-ins don't count against the cap;
- Away mode holds what it holds.

The morning email shows what waited under **📨 Held for this email**, and clears it once the email is sent. The per-nudge "Reminder sent" lines are gone from #vera-logs; only failures are logged. The nightly tail posts one line instead, e.g. "Yesterday: 5 pushes · 2 check-ins · 3 held for the morning email".

**Movement** replaces the desk break, water break and free-calendar-block nudges. VERA can't see work meetings, so it runs on a schedule:
- at `movement_times` (10:30, 13:30, 15:30), inside `work_hours` (9:00–17:00);
- at most `movement_daily_cap` (3) a day;
- workdays only, never on a holiday, a PTO day (read once a day) or while away.

**Check-in times, to the minute:**
- `morning_checkin_time` (06:30), and `morning_checkin_weekend_time` (08:30) on weekends;
- `evening_checkin_time` (20:00).

They ride on the 15-minute flight-status trigger (`checkinTick_`), with hourlyCheck as a backstop. The old `wellness_checkin_hour` and `mobility_reminder_hour` are still read when the new rows are blank.

**What the check-ins and the movement nudge look like** (as in `docs/mockups/notifications.html`; rebuilt Nov 19, since #250 had moved them but kept the old messages):
- **Morning, #vera-chat:** "☀️ Morning. How are you starting the day?" with three labelled rows: **Slept** ≤5 h · 6 · 7 · 8 · 9 h+ (only when no watch gave it), **Energy** 1–5, **Mood** 😞 😐 🙂 😄 (logged as 1, 3, 4, 5). A tap turns that row into "✅ Mood 🙂".
- **Evening, #vera-chat:** "🌙 Evening check-in · Did you move today? You logged N movement breaks." with **🏋️ Gym · 🚶 Walk · 🧘 Stretch · Not today**, and a line for tomorrow's first event (your personal calendars, `lgEvents_`) and any bill due today or tomorrow that isn't paid. It replaces the gym check-in and the evening mobility nudge. A tap logs to Health › Fitness and answers with the week so far ("✅ Logged: gym. That's 2 of 4 this week."): **Gym** marks today's planned workout as went (or adds one), **Walk** / **Stretch** add one, **Not today** marks today's planned workout as skipped. Only today's rows are touched; the old Yes button marked whichever session was last left open. Buttons on older messages still work.
  - **Or type it** (`eveningTypedAnswer_`, GymTracker.js, checked in chat before the AI): after tonight's check-in has gone out, a short reply like "Gym, 45 min legs", "walked 30 minutes", "stretch 10 min hamstrings" or "45 min, legs" (details for the workout you just tapped) is logged with its minutes and note, and VERA answers "Logged: gym, 45 min, legs. That's 3 of 4 this week." "Not today", "skipped" or "no workout today" count as a no. A bare "no", a question, or a sentence that only mentions the gym further on goes to chat as usual.
- **Movement, #vera-notifications:** "🚶 5-minute reset · Stand, walk a lap, refill your water. Next one around 1:30." with **Done** and **Skip**, and "Movement · 1 of 3 today". Either tap pushes the next one at least 2 hours out (a slot inside that window is passed over), and Done counts toward the evening's "movement breaks".

**The morning email** (`MorningEmail.js`, as in the mockup). Subject "☀️ Tuesday, Nov 17: 2 things need you today". Under the masthead and the weather strip (both as before):
- **Needs you today:** High flags and anything due or overdue today (a flag's Due date, a bill, a coupon ending, overdue tasks, tasks due today, Google Tasks), each with a High / Due / Overdue chip and its area.
- **Your Day, Sequenced** (unchanged), or a plain 📆 Today list when the day plan is off.
- **This week:** the next 7 days, soonest first: bills, packing for a trip, coupons, home maintenance and warranties, guests, and flags due that week.
- **Held overnight:** pushes that waited for quiet hours or the daily limit, with why and when (held items now remember why, `notifHold_(key, text, why)`).
- **Also:** what lives in the email (mail, Discovery, …) and "N more flags on the Flags screen".
- The **Open Needs you in VERA** button and the closing line.

It now goes on a morning with no open flags too, whenever any section has something; it's skipped only when every section is empty (`meIsEmpty_`). The card is 100% wide up to 600 px, so it fits a phone. The capacity line and the High / Medium / Low counts are gone.

**Work busy times** (optional, Settings › Config › Calendars, `work_busy_ics`, shown masked). Paste the free/busy (.ics) link your work calendar publishes (Outlook: Publish calendar, "Can view when I'm busy"). A movement nudge that falls in a meeting waits: the slot isn't spent, and the next hourly run sends it once you're free, until the next slot's time. Timed events, UTC or local times, free or cancelled entries (skipped), daily and weekly repeats (with INTERVAL, BYDAY, UNTIL, EXDATE) and moved occurrences are understood; it's read at most every 30 minutes, and a link that fails is ignored.

**Remind me at …** on #vera-act-now posts (VERA's decisions, HAILEY, TESS, WILLA, ARIA's Book now and price drops): about 3 hours on, on the hour; an hour before the post's deadline when that's sooner; never after 9 PM; no button when there's no sensible time. The tap replaces the button with "⏰ I'll remind you at 11:00 AM." and the 15-minute tick posts "⏰ Reminder: …" in the same channel then (`NOTIF_REMIND`, at most 30 waiting).

**Sleep.** Google Fit is removed: the call, and the `fitness.*` scopes. The morning check-in asks for hours slept with one tap (≤5 h · 6 · 7 · 8 · 9 h+), logged as `sleep_hours`, manual. A watch can fill it in later.

**#vera-act-now** is for a decision with a clock on it.
- **ARIA's Book now.**
- **VERA's own decision deadlines:** a return window, a card perk or a contract notice date ending within 2 days, from the Flags tab's Due column. Each is posted once, with ✓ Done and Later buttons.

Each assistant has a daily cap (`act_now_cap_aria`, `act_now_cap_vera`, 3 by default). Past the cap, an item waits for the morning email.

**HAILEY and TESS** are read from their own sheets, read only.
- **HAILEY (Listings):** a listing first seen today and **Under** its cost ceiling, or a **price cut made today** (from its Notes) on a home that isn't gone. The sheet has no score column, so the ceiling is the bar.
- **TESS (Tracker):** a **New** match found today scoring at least `act_now_tess_min_score` (85).

Each posts once, with an **Open** link. "Pass" stays in the assistant's own tools, since VERA never writes their sheets. Their caps are `act_now_cap_hailey` and `act_now_cap_tess`.

**Follow-ups and WILLA** come from the same sheets, also read only. Each has its own row in Settings › Notifications › Act now.
- **HAILEY Home Off the Market** (`hailey_follow_up`): a home went **Gone** today (from its Notes), if it was under your ceiling or VERA had already posted it.
- **TESS Application Update** (`tess_follow_up`):
  - a job you **Saved** closes within 3 days (from its Notes: "closes …", "deadline …", "apply by …");
  - or a job's status moves past New / Saved / Passed (Applied, Interview, Offer…).

  VERA remembers the last status of each Saved-or-later job, and its first run only records them.
- **WILLA Money Decision** (`act_now_willa`, cap `act_now_cap_willa`, 2):
  - a **CD** maturing within 7 days, once per term;
  - on the 1st–3rd of a month, one post with that month's **Plan items**: the total, each item, and how many can wait.

What act-now has posted, and TESS's statuses, live in their own state bundle (`ACTNOW`), with long links kept as short stand-ins. A Script Property holds at most 9 KB, and the old list inside NOTIF could have outgrown it.

**Agent down, per agent.** The nightly agent check's "🤖 Agent health" lines (late, failed, back on time) now follow each agent's own row: ARIA Down, TESS Down, HAILEY Down (System Health, #vera-logs by default).
- **Off** sends nothing, but the flag still shows on the dashboard.
- **Morning email** waits for the email.
- **Slack** goes to whichever channel you pick.

A Notifications page left open across a release can list a kind the new server no longer has. Changing such a kind used to show "unknown key". The page now reloads the list instead, and asks you to make the change again.

### Settings › Feature Flags, Config and Feature map (#254)

These are three subtabs of **System › Settings**, next to Notifications, Trip emails and People & access. One list on the server (`FEATURES_` in `Features.js`, 50 features) drives all three. Only the owner can see or change Settings: the Config and Notifications routes refuse anyone else's sign-in.

**Feature Flags.** Each feature is a real switch. It writes the Config row `<key>_enabled` (a missing row means on), and there's Undo. Group the list **by area** (Travel, Health, Home & food, Money, People & gifts, Work & career, Daily life, Assistants, System) or **by kind** (Screens, Emails & briefings, Background checks, Assistants, Housekeeping). There's a search, and filters for On / Off / Paused / Has settings / Victoria sees.

Each row shows:
- what the feature touches;
- who sees it (shown only, not changed here);
- when it last ran: from its nightly or morning steps (the `STEPS` state bundle) and its scheduled jobs' heartbeats.

**Off means off everywhere**, from that one list:
- **Steps:** `nightlyStep_` skips the feature's nightly and morning steps, and the run summary says "… is off in Feature Flags".
- **Notifications:** `notifDeliveryFrom_` answers Off for its notifications. Their Settings › Notifications rows say why, and come back as they were when the feature is turned on.
- **Scheduled jobs:** flight status, the USPS scan and the HOA watch return early. A flight refresh you ask for still runs. So do ARIA's sync, Away mode, the gym evening check and the Run Log.
- **Screens:** `/status` lists the screens to hide (`hiddenScreens`), and the dashboard leaves them out (`veraCan_`). Today that's Career, PTO planner, Fitness, Morning Routine, Family wish lists and Notes, including the Jot tile and Home's notes card.

Turning off a bigger feature asks first, listing exactly what stops. Risky ones (Run log, Agent health, Flight status, Memory log, Notes) warn in red.

Two more states:
- **Blocked:** a feature that needs another (Gym check-ins needs Fitness; Sleep tips needs the Travel Day email) shows "Off · needs …" while that one is off. It keeps its own switch and comes back with it.
- **Off until a date:** writes `<key>_enabled = FALSE` plus `<key>_paused_until`, so code that reads the switch directly sees it off. The hourly check turns it back on when the date comes.

**A feature's own settings** (cadence, thresholds, caps) are on its row under ⚙, saved through `set_feature_setting`, with each value checked by type.

Some moved there from Config:
- `pretrip_briefing_hours`, `posttrip_capture_delay_days`, `flight_status_poll_minutes`;
- the Fitness target and slow-week day, `movement_times` and the check-in times;
- the act-now caps, the TESS bar and ARIA's minimum saving;
- the weekend planner hour, and others.

Some are new:
- `posttrip_recap_delay_days`: when the recap email goes (default: a day after the nudge);
- `gym_checkin_hours`: when the evening gym check runs (default `18-23`);
- `run_log_keep_days`: how long the Run Log keeps rows (default 30).

**Every schedule is a setting.** Anything that runs on a cadence or at a set day or time has a picker on its feature's row, and the row says when it runs ("🗓 Wednesdays at 8 am"):
- the weekend memo (day and hour), the goal check-in, the chores reset, the email tidy-up (frequency and day);
- the monthly review and PTO snapshot, card perks, the health insight, the PTO accrual day (day of the month, 1st–28th);
- the wish-list wrap-up and the last day of gift flags; the fitness slow-week day; the weekly memory snapshot;
- the nightly run's hour (it continues itself in parts until done), the morning email, the USPS scan hour, the HOA scan's day and hour, and how often the email and flight checks run (5, 10, 15 or 30 minutes).

The nightly run and the morning email are **always on**: they have no switch, only their time. Saving a time that a trigger owns rebuilds just that trigger (`rebuildTrigger_`, using the same `veraTriggerSpecs_` as `setupTriggers`), so the change takes effect without running anything in the editor. The rest are read by the hourly or nightly checks, so they take effect at once. A blank or bad value keeps the old default.

**Config.** The settings that belong to no single feature, grouped: Linked files, Calendars, Slack & email, Places & home, Time off, Words VERA looks for, General, and Everything else: any row nothing else owns, editable as it is, grouped under the Config tab's own section headings (Assistants, Gifts & Wish Lists, PTO: Ahmed, Travel, Pacing, Reminders & Wellness, and so on). Rows above any heading go under Other. Every field is editable in the page. Each kind of setting has an editor that fits it:
- **Linked files:** cards with the file's name, whether VERA can open it (`config_files`), Open and Change.
- **Slack channels:** cards with Send a test (`config_slack_test`).
- **Calendars:** one grid, calendars down the side and roles across: Skip, Free time, Victoria's, Life, Bills, Weekend. Skip greys out the rest of the row. You can add a calendar VERA can see (`config_calendars`), take one out of every list, and name it (`calendar_label:*`).
- **Keyword lists:** chips.
- **Airport times:** a small table.
- **PTO:** both of you side by side.

IDs and email addresses stay masked until you tap Show.

Each entry lists:
- **Used by** (features, linking to Feature Flags), **Needs** and **Needed by**;
- an **Unused right now** badge when every feature that uses it is off;
- a **Config line** fold with the raw row(s).

"Need a look" collects placeholders left in (such as `PASTE_…`) and files VERA can't open. Rows VERA no longer reads (the old desk / water break and calendar-opportunity notification rows, `travel_companions`) aren't listed. `purgeRetiredConfig_`, a nightly housekeeping step, deletes them.

**Feature map.** A drawn graph in three columns:
- **Reads from:** Config entries, plus outside sources (agent sheets, Gmail, the HOA site, flight data, the Trips tabs);
- **Features:** grouped by area;
- **Where you see it:** dashboard screens, the morning email, other emails, each Slack channel, Flags, Google Calendar, VERA's sheets.

"Needs" links are dashed red, and features that are off are dashed with faded paths. Tap a box to light up its paths:
- for a feature, a panel lists Reads from / Needs / Needed by / Shows up in;
- for a setting or source, it lists every feature that would lose it if it broke.

Area chips narrow the map, and each box sits level with what it connects to.

**ARIA's price drop after booking.** ARIA used to stop pricing a trip once it was booked.

What VERA does:
- On each booked trip's row in VERA's ARIA Requests tab, VERA writes:
  - **Paid Per Person**: the trip's Flights **Actual** in the Trip Budget ÷ travelers, in whole dollars;
  - **Reprice Until**: the depart date.
- It reads Fare Log rows with **Role = `rebook`**, from today or yesterday.
- It posts "Price drop after booking" when one is lower than what was paid by at least `aria_rebook_min_saving` ($50 a person). The post shows the saving each and in total, the route, an Open link, and a reminder to check the airline's change rules. It posts once per new low, never after the trip leaves, and counts against ARIA's act-now cap.

What ARIA does: its task prices those trips once a day (step 4c, also kept in `docs/guides/aria-rebook-check.md`).

**Changing a watch ARIA already runs.** A Watching trip's card (on the ARIA tab, and the trip Summary's FLIGHTS · ARIA box) has **✎ Change**. It opens the watch form filled from what ARIA watches now: airports, travelers, ceiling, flex days, airlines and premium. **Save changes** posts `aria_request_watch` with `edit: true` and only the fields that moved; the server keeps the rest.
- The request keeps its Request ID, Ref and Created.
- A new **Changes** column says what moved, dated: "2026-11-21: Ceiling Per Person 360→300; Flex Days 1→2". A change that changes nothing writes nothing.
- The card shows "Changes sent …" until ARIA's next run.

What ARIA does with it: its task (rule 1e, also kept in `docs/guides/aria-request-changes.md`) overwrites exactly the fields Changes names, even ones typed in the Watchlist, notes "Changed from VERA DATE", and prices the trip again on that run.

**Cheapest vs your airline.** A watched trip's card on the ARIA tab compares two cards, side by side on a computer and stacked on a phone. Both come from the latest day in the Fare Log, and both count only fares that include a carry-on: a fare whose flags say basic, bags extra or no carry-on is left out, unless a flag says the carry-on is included.
- **Cheapest with a carry-on:** up to three airlines, cheapest first, one fare each, flipped with ‹ ›.
- **Your airline:** the best fare on the first preferred tier of `aria_airline_pref` (e.g. United), with "+$X pp vs this cheap option".

ARIA's task writes "carry-on included" or "no carry-on" in each fare's Flags, and logs the cheapest fare with a carry-on too. When nothing is cheaper than your airline, the card keeps its one-line pick instead.

**Stopping a watch.** Every watched trip has **Stop watching**, both on its ARIA page card (beside ✎ Change) and in the trip's FLIGHTS · ARIA box, including a trip ARIA started watching on its own. It asks each time:
- **⏸ Pause:** back to Draft, and you can watch again any time. VERA writes the request as Withdrawn, and a paused Draft isn't listed under "Still drafts".
- **✕ Drop it:** the request is Dropped, and ARIA moves the trip under Show dropped, with no reminders.

`aria_request_withdraw` takes `how: pause | drop`. With no request to stop (ARIA's own watch), it writes one from the trip's ID, key, label and dates. Watching again turns the same request back to Active. Trips that have already ended (their latest return is before today) aren't shown on the ARIA page at all, booked or not. **Needs a look** names its sections in small gold capitals with a rule under them, so they stand apart from the trip names.

**Not built yet:** the VERA app push (Firebase).

### Notes (`Notes.js`, `NotesTab`, `LinkedNotes`, #252)

Private quick capture. Notes live in a Google Doc (Config `notes_doc_id`, then run `setupNotesDoc()` once). The Doc's table gains **Share, Vault, Hide Label, Back On, Picture, Link, Updated** after Category, the first time they're written. Older rows simply have fewer cells.

- **Yours alone.** Every notes route is owner-only (`peopleOwnerOnly_`), not just hidden in the menu. Linked notes don't load for anyone else.
- **Private by default.** VERA reads a note only when it's marked **✨ Let VERA use**: chat gets those (`ntForVera_`, Chat.js) and nothing else. **Pin** only changes the order on the page. Nothing typed into Notes goes to Memory. **"note: …"** in chat saves a private note without calling the AI, and so does a Quick capture line that starts with "note:" or carries a #tag.
- **Just tags.** `#words` are tags. A tag can be suggested from the words by simple rules, never by AI (`ntSuggestTag_`). A note's colour comes from its first tag. An older note's category shows as a tag.
- **Jot a note**, on Home between Log a grocery run and Away, and **＋ Note** on the screen:
  - one box, with ✨ and 🔒 switches;
  - **"remind me…"** or **"add a task…"** makes a Task (today and tomorrow are understood), and **"buy…"** adds to Shopping, on the General list if there is one. Nothing else routes (`ntRoute_`);
  - every save shows **Undo** (`note_undo`);
  - a code or password asks "Put it in the Vault?";
  - a one-line fact like "Shoe 8.5" offers to replace an older "Shoe 8".
- **The screen:**
  - search, where every word must match, with matches highlighted; Home has the same search, and **/** jumps to it;
  - filters for ✨ and 🔒, then tag chips with counts;
  - Back today, Pinned, then the rest;
  - cards on a computer, a list on a phone. A card shows 4 lines (2 on a phone); a tap opens the whole note.
- **In a note:**
  - checklist lines (`- [ ] tape`) tick;
  - ✎ Edit, Pin, ✨, and Move to / out of the Vault;
  - **🖼 Attach a picture**, saved to a **VERA Notes** folder in Drive (`note_picture`);
  - **🔗 Show a link preview**, fetched only when you ask (`note_link_preview`);
  - **Bring this back on…** a date. The note then shows in **Back today** on the screen and on Home, and can also make a Task.
- **The Vault, for now, only hides a note on screen:**
  - its text sits in the Doc as usual;
  - its body shows on a tap;
  - VERA never reads it, it never shows on other screens, and it never fetches a preview or takes a picture;
  - search sees only its label, which can be hidden ("Locked note").

  Encrypting it is #253.
- **Tidy tags** is a pop-up: rename or merge a tag (`notes_retag`). It spots look-alikes such as size / sizes, move / moving and one-letter typos.
- **Share to VERA.** The installed full dashboard appears in Android's share menu (`share_target` in the manifest), and the shared text opens as a new note. On iPhone, a Shortcut can open the same address.
- **Related to** (Edit › Also show on) links a note to a person, trip or project: their Gift Ideas card, the trip's Summary, or under the Projects board. A Vault note never shows there.

### Address Book (`AddressBook.js`, `WebApp.js`)

**The People screen (both dashboards: People › 👤 People in Full, Family › Address Book in Lite)** is one shared block, `AbBook`:
- one search across names, cities, addresses, phones, emails and notes;
- three views, remembered on the device: **A–Z** (filed under the name, so "The Alvarez Family" is under A and "Grandma Ruth" under R) with a letter rail to jump, **By group** (the Relationship column; each group folds) and **Rolodex** (cards to flick through);
- filters: ★ Favorites, Recently opened (this device), Needs a check (address never confirmed or over a year old), and one per group;
- **Coming up**: the next birthdays and anniversaries (from Important Dates, matched on a member's full or first name);
- a card per household: the address first (Copy address, Copy mailing label, Map, Still right), each person (call, text, email, copy, edit, remove), their dates, open gift ideas (Full), cards sent or planned, and notes, plus Edit and Delete. On a phone the card slides up over the list; on a computer it sits beside it.

★ is shared by both of you: `address_fav` (POST `{id, on}`) keeps the ids in VERA State (`ADDRESS` › `AB_FAVS`), and `address_book` returns `favorites` and `dates` with the book. Card runs, the household and person forms, and ⚙ Tools (import, id checks) are unchanged.

**Card runs (Dec 2026).** A run (one event, like "Christmas card") is the shared `AbRun` block in both dashboards. This year each household on it is **To write**, **Written** (the card is done, not posted: the Mailings `Written` date on its not-yet-sent row) or **Sent** (sent this year). Each row shows the address with Copy label, ✍ Written, ✓ Sent today and 📅 to mark it sent on another day; Undo puts a sent card back (never deletes it). Tick several for Copy labels, ✍ Written or ✓ Sent today; Copy labels for everything not sent; add one household, or **Add all <group>**.

Set **Everyone should have it by** on the run (saved per run in the address book's `Card Runs` tab: `ID | Event | Receive By | Notes`) and each household gets a **post-by** day, counted back from that date in delivery days, skipping Sundays and federal holidays: 2 within your state, 3 for a bordering state, `card_days_domestic` (Config, default 5) anywhere else in the US or when the state can't be read, `card_days_international` (Config, default 21) abroad, plus 2 when the day falls in December. Your state comes from Config `home_address`. The run shows the earliest post-by day and when US cards can wait until, sorts To write and Written by post-by day, and marks anything past its day.

Routes: `mailing_written` (POST `{householdId, event, written}`: a date, or blank to undo; adds the household as planned if it wasn't on the run), `card_run_save` (POST `{event, receiveBy}`), and `save_mailing` with `sent` for another day; `card_run_start` (POST `{event, receiveBy, from}`: `from` is `''`, `favorites` or `run:<event>`) starts a run. `address_book` returns `runs` and `cardDays` (the days, your home state, each household's zone, the holidays).

**Tools.** Mailings and Card Runs are VERA's own tabs: a column missing from an existing tab (Written) is added at its right-hand edge on first use, nothing moved. Bulk import is unchanged (it only writes Households and People). Check ids also re-issues duplicate Card Runs ids. **Export** (`address_export`) downloads the whole book as a CSV: one row per person in the Import tab's columns (so it can be pasted back), plus Address Confirmed, Favorite and each household's cards; a leading `= + - @` is prefixed with `'` so a spreadsheet won't run it.

The shared list of people we send things to — Christmas cards, birthday cards,
invitations to the children's things. Lives under **People → 👤 People** in the main
dashboard and as its own **📒 Address Book** tab in the mobile one.

**The screen** (main dashboard): the **card runs** sit on top, the current one (most recently sent) first, each with "N of M sent this year"; tap one to open the run. Each household card shows chips for the **city**, **people**, the **last card sent** and, when the address was never confirmed or was confirmed two or more years ago, a **stale-address** chip. Under it, each person's **next date** (📅, opens People › Important Dates) and **open gift ideas** (🎁, opens Gift Ideas), matched on the full or first name. **Bulk import** and **Check ids / Repair** sit under **⚙ Tools**.

**It is a different spreadsheet on purpose.** It is shared with Victoria on its own,
without handing over finances, health and career with it.

**Point VERA at it from the Config tab**, with a row whose key is
`address_book_sheet_id` and whose value is the sheet id. The
old `ADDRESS_BOOK_SHEET_ID` script property is still read until it is moved (the Config
row wins when both are set), so an existing deployment keeps working — but the Config tab is the one that actually
works in practice:

> **The Apps Script property editor lists only the first 50 properties and is
> read-only past that** — *"to manage or view all of your properties, do so
> programmatically using the Properties service."* VERA is well past 50, so a setting
> a human has to type cannot be added there at all. A sheet has no such cap, and
> `wishlist_*` and `victoria_email` already live there.

With neither set the tab shows a setup line and
**records nothing against API health** — an unconfigured feature is not an outage,
and filing one as a fault is how the "SOME DATA IS NOT LIVE" banner lost its
credibility the first time.

**Three tabs.** A card is addressed to a `Household` — one envelope, one address, "and
family". An email or a phone call reaches a person in `People`. And `Mailings` records
what was actually sent: one row per thing posted, `Household ID · Event · Sent ·
Notes`. One flat list would mean either duplicating the address on every member, where
the copies drift apart, or losing the per-person details.

**`Event` is free text** — "Christmas card", "Wedding thank you". The dashboard offers
the values already in use, most recent first, and lets a new one be typed, so inventing
an occasion needs no column, no config and no deploy. Every row is something that
**actually went out**; there is no planned or draft state, so a row never has to be
interpreted, only counted.

> **`Send Card` and `Last Card Sent` were retired when `Mailings` arrived.** They
> tracked exactly one occasion and exactly one date, so a second Christmas card
> overwrote the first and *"did they get one in 2024?"* had no answer. VERA does not
> delete them from a sheet that still has them — it stops reading and writing them, so
> the columns can be removed by hand whenever it suits.

**Bulk entry: the `Import` tab.** One row per person, with the household name
repeated for everyone in the same family; the address only needs filling on one row of
each household (first non-blank wins). Press **Preview** in the dashboard and VERA
fills a `Status` column saying what each row *would* do, writing nothing else; read it,
fix anything, then press **Import**.

- **Rows group by the `Household` column, not by matching addresses.** "12 Elm St" and
  "12 Elm Street" are one house to a person and two to a string comparison, which is
  how one family quietly becomes two.
- A person with no `Household` cell becomes a household of one. A blank row is a
  spacer, not an error — a pasted block usually has a few.
- **Re-running is safe.** Households match on name and people on household + name, so
  a second run reports what is already there rather than duplicating it.
- An existing household is **updated** from the Import row, and **a blank Import cell
  leaves the existing value alone** — unless the row gives an `Address Line 1`, in
  which case it is stating the whole address and its blanks **clear**. "The import is
  the fresher copy" and "a half-filled row wipes a good address" are the same code if
  you are not careful; the street line is what tells them apart.

> Without the second half, a wrong `Address Line 2` was **permanent**. The pre-pass
> refused to overwrite a non-blank address cell — but it had written that cell itself
> on an earlier preview and could not tell its own stale output from something typed
> by hand. With the one-liner consumed on a successful split, re-pasting could not get
> back in either. So: a pasted line now replaces all six parts, empty ones included.
>
> The rule reads **the row**, not where the row came from. Keying it on "this was
> pasted" is the obvious reading and is wrong — the preview consumes the one-liner, so
> by the time Import runs there is no paste left to detect, and the preview would
> promise `Address Line 2 (cleared)` while the import quietly did nothing. Preview and
> Import are one function over one row; the rule has to be too.
- Imported rows are **not deleted**. Every row keeps its Status so you can check the
  result; clear the tab yourself when you are happy.

**🔧 Check ids / Repair**, beside Preview and Import. Every row id must be unique, and
for a while they were not: `newAddressBookId_` was `Date.now()` plus three random
digits, and inside the import's loop `Date.now()` does not change — **a thousand
possible ids per millisecond**. Measured on the real generator, 68 households collide
88.7% of the time and 121 people 99.9%.

> Two households sharing an id is not cosmetic. `membersOf(id)` returns the union, so
> each shows the other's people and a search for one **matches the other**;
> `key={h.id}` collides and React corrupts the list as you type; `findAddressBookRow_`
> returns the first match, so the ✏️ on the second card edits the first; and
> `deleteAddressBookRowsFor_` removes **every** row with that id, so deleting one
> household takes the other's members with it and leaves it standing and empty.

The generator now carries a **sequence number**. More random digits would only have
lengthened the odds; a counter makes a collision within one execution impossible, and
one execution is exactly where the loop lives. `Date.now()` separates executions and a
random tail covers two of them starting in the same millisecond.

Repair is **in place and non-destructive**: in each colliding set the first row keeps
its id and the rest take fresh ones, people are re-linked **from the Import tab by
name**, and anything that cannot be established that way — a person who never came
through the Import tab, a mailing, which carries no name to match on — is **reported
and left exactly as it is**. Nothing is deleted and nothing is guessed. On a healthy
book it says there is nothing to do, so it is safe to press at any time.

> Preview and import are **one function with a flag**, not two implementations. A
> preview that can disagree with the thing it previews is worse than none, because
> being believed is the only way a preview can hurt you.

**Or paste whole addresses into `Full Address`, one per line.** Pasting a multi-line
block into a Sheets cell puts each line in its own row, which is exactly the shape
wanted. VERA splits each one working **from the end** — country, postal code, state —
because that is where the recognisable things are; whatever is left at the front is
the street, cut at a unit keyword (`Apt`, `Suite`, `Unit`, `#`…) so an apartment lands
in `Address Line 2`.

> **It matches vocabularies, not shapes.** The first version split on commas and then
> guessed: a state was "any two letters", a country "anything without digits". Both
> are wrong often enough to matter — `St` is two letters, `Texas` is not — and they
> failed *silently*. `7 Nile Street Zamalek Cairo, Egypt` put the whole line into
> `Address Line 1`, and `Austin, Texas 78701` made the **city** `Texas 78701` and
> pushed Austin into `Address Line 2`.
>
> So there are now four lists: every state by **code and full name** (`Texas` → `TX`),
> countries by alias (`US`, `U.S.`, `United States` → one spelling, or the same list
> groups under two countries), street suffixes, and unit keywords. Knowing the state
> turns it into an **anchor** — the city is what sits before it, the street before
> that — and commas become a hint rather than the only structure.
>
> `Ct` is both Connecticut and Court, and no vocabulary fixes that. **Position** does:
> a state is only read from the end of the tail, and a street's suffix is found by
> scanning back from what remains. Both orderings of `12 Oak Ct … CT 06103` are
> pinned.

**A line it cannot read is left alone and flagged.** If no city, state, postcode or
country can be identified, the address columns stay **blank**, the `Full Address` cell
is **kept** so there is something to retype from, and `Status` says
*⚠ could not read "…" — fill the address columns in by hand*. The household still
imports; it just has no address.

> The old behaviour was to put the unreadable line in `Address Line 1`. That reads as
> a filled-in row with no city and surfaces only when somebody goes to print an
> envelope — **a wrong address is worse than a missing one.** It also means "cleared
> means split" holds in both directions: consumed when it parsed, kept when it did
> not.

**The split happens in the Import tab, on Preview.** The parts are written into that
row's own `Address Line 1` / `City` / `State` / `Postal Code` / `Country` cells and
the `Full Address` cell is **emptied**, so you can correct a misread cell by cell
before anything reaches the address book. Everything downstream then reads an
ordinary typed row — the parse is not a special case in the grouping, the precedence
or the writes, and *"a typed column wins"* stops being a rule that needs writing down:
a non-blank cell is simply never overwritten.

> **The one-liner is consumed**, so a non-blank `Full Address` always means "not split
> yet" — paste again and it splits again. It is not lost on the spot: the line it came
> from goes into that row's `Status` cell, which is where you check the split. It does
> not survive the *next* run's Status, so comparing is something to do when you
> preview, not next week.

> It is still allowed to be approximate **only because you see and can fix its work
> before anything is written**. Earlier it parsed invisibly on the way to `Households`
> and merely *reported* what it had read — by the time a misread was obvious the row
> was already in.

**A row with an address but no household name** is imported named after the address
(`12 Elm St, Austin`), for renaming later, and every row of it says so in `Status`
until it is. It used to hit the blank-row guard — which runs *before* the parse — and
vanish with an empty `Status` and no trace: forty addresses pasted, three names
missed, three silently gone.

> Households group by **name**, so naming one after its street means two different
> addresses on the same street *and* city land in one household, and
> first-non-blank-wins drops the second one's details. Street + city makes that rare;
> beyond that, a group that absorbed more than one distinct address **says so in
> `Status`**, naming it, rather than losing one quietly. Keying those groups by the
> address instead was rejected: that key also decides update-or-insert, so it would
> need a second key just for matching, and getting that wrong breaks "running it twice
> is safe".

> **The preview still writes nothing to `Households`, `People` or `Mailings`.** It
> does fill in the Import tab, which it always did — that is where `Status` goes.

> `Full Address` arrived after the Import tab already existed, and `ensureSheet` only
> writes headers into a *blank* tab — so the column would never have appeared.
> `ensureImportColumns_` appends anything missing at the right-hand edge. It applies
> to `Import` alone, which VERA created and is the only reader of; `Households` and
> `People` stay under the never-disturb rule.

**The card run carries forward from history.** Pick an event and a household is on the
list **if it has a row for that event at all** — send someone a Christmas card once
and they are on the list every year after, with no flag anywhere to keep in step or go
stale.

**A row with a date is sent; a row with a blank `Sent` is planned** — on the list, not
posted yet. The pool offers both: *＋ Add* files the intention, *✓ Sent* files the
fact. Ticking a planned household marks it sent and **takes over that row** rather
than adding a second. Un-ticking puts it **back to planned**, and a *✕* on the row
takes the household off the event entirely, behind a confirm that says it drops the
whole history for that event and not just this year's.

> **Planned is stored as a blank date, not a Status column.** A Status cell can
> disagree with the date — `Planned` sitting next to `2025-11-02` — and in a tab two
> people edit by hand it eventually will. A blank date cannot contradict anything.

> **This reverses the original design**, which said every row was something that
> actually went out so a row would never have to be interpreted. That was wrong the
> first time the feature was used: an event has no storage of its own — the dropdown
> is derived from these rows — so with only sent rows allowed, naming a new event
> saved *nothing* and the name was gone on the next load. There is still no `Events`
> tab; an event becomes real on the first household added to it, and the run says so
> in as many words until then.

**Getting to a run.** People › People has two tabs, **👤 People** and **✉️ Card runs** (`AbNav`, shared by both dashboards). Both keep the **active runs on top**, a card each with sent / written / to write and the post-by day; a run is active while it has an open row (planned or written, not sent), or cards sent this year with households still to go, or was just started with nobody on it. The Card runs tab lists the earlier runs below, folded away. Inside a run, **‹ Card runs** and **‹ People** go back.

**Starting a run.** **＋ Card run** (on the Card runs tab) takes a name, an optional receive-by date and who it starts with: nobody (the run opens with the add-someone pool showing), your ★ favorites, or everyone on an earlier run. One call, `card_run_start`, saves the Card Runs row and a planned row for each of those households, so a run exists before anyone is on it; the book names it from Card Runs until it has mailings. A name already in use is refused.

`ensureAddressBookTabs_` adds any of those tabs that are missing and **touches
nothing else in that document** — it reuses `ensureSheet`, which only writes headers
into a blank sheet, so whatever you already built in there is left exactly as it was.

> **There is no Birthday column, deliberately.** The `Important Dates` tab already
> stores birthdays, flags them ahead of time and writes them to the shared calendar.
> A second birthday list would be a second thing to keep right, and the one that is
> already wired up would win.

**Reads are header-driven.** Two people edit this sheet by hand, so a column *will*
get inserted in the middle of it; reading by position would shift every field by one
from that moment on and the first sign would be an address in the Notes column. A
write targets the header too, so a column you add yourself is never eaten.

**Writes are POST with a JSON body, not GET.** `makeUrl` in the dashboards drops
falsy values rather than sending them, so a cleared Address Line 2 or an emptied note
would never arrive and would read as *"leave this field alone"* — the bug that made
un-checking Autopay a silent no-op. Nearly every field here is optional free text, so
under GET almost all of them would have needed a presence flag. A JSON body carries
`""` faithfully.

- `save_mailing` is **idempotent on household + event + date**, because the dashboard
  logs by ticking a box and a double click must not leave two identical rows. The same
  event on a *different* date is a new row — that is the history the tab exists for.
- `Address Confirmed` is a date. A confidently wrong address is the real failure of a
  card list, and this is the only thing that can tell it from a merely old one. It
  renders as a quiet marker on the row — **no flag, no nightly step, no email.**
- **Deleting a household deletes its members and its mailings.** An orphan row
  pointing at a household that no longer exists renders nowhere, so it can never be
  found and fixed. The dashboard names both counts before you confirm. Both sweeps go
  through one `deleteAddressBookRowsFor_`, which deletes **back to front** — two copies
  of that loop is two chances to write the forward one, where deleting row 4 shifts
  row 5 up into its place and the loop skips it.

### Card Hub (`CardValue.js`, `CardHub.js`, `WebApp.js`)

Finances › Cards has four subtabs: **🥇 Which card · 📇 My cards · 🎫 Perks · 🪙 Points**.
Lite has **Shopping › 🥇 Which card** and **Money › 📇 Our cards**, a reference where
Victoria can tick a perk as used (in lite it sits under **Money**). Everything else is edited on the full dashboard.

- **Which card** ranks every open card by **cents back per $1**. Cash back counts as it
  is. Points and miles are the rate times what a point is worth in the program the card
  earns into. That's the Loyalty Programs row whose `Linked Card` lists the card's ID.
  - **What a point is worth:** your `Cents Per Point` (its first number, so "1.7 – 2.0+"
    reads 1.7), else `Typical CPP`, else VERA's typical value for the program, else 1¢.
  - **The groups, in this order:** Everyday (Groceries, Gas / EV, Costco, Dining,
    Everything else), Travel (Flights, Hotels prepaid, Hotels pay-at-hotel, Travel portal,
    Abroad, Rental cars), Online & bills (Amazon / Whole Foods, Online shopping, Streaming,
    Phone / utilities, Rent). Any other category your cards earn on goes under More.
  - **The rate that counts:** a card's own rate for the category, else a broad `Travel`
    rate (for flights, hotels and rental cars), else its everything-else rate.
  - **The rules:** ties go to the lower annual fee, Costco takes Visa only, a card with
    a `Closed` month is left out, and "I'm abroad" keeps only cards with no foreign fee.
  - **The full dashboard** shows everyone's cards with an owner tag, plus Ahmed's and
    Victoria's filters, search and Copy.
  - **Lite** shows one best card a row; tap a row for the runner-up.
- **The grocery run's suggested card** (`grBestCard_`) uses the same value maths.
- **My cards** is the card tracker. Above it, each card's perks used this year are shown
  against its annual fee.
- **Perks** puts every open card's perks on one list, due soonest first. Each perk keeps
  its own cycle and shows its reset date. There's a filter by cycle.
  - In the browser, "used" is `chPerkUsed_`. It mirrors `cardPerkIsUsed_`, and
    test_cardvalue checks the two agree on every cycle.
- **Points** shows each program's owner, member #, status and when it renews, expiry,
  transfer partners, your ¢ next to the typical ¢, the $ value and a balance trend.
  - A goal reads its program's balance. With `Count Transfers` ticked, it also counts
    bank points that transfer in (`Transfers From`, e.g. "Chase UR 1:1").
- **New columns** are added at the end of each tab and never moved:
  - `Credit Cards`: `Fee Month`, `FX Fee %`, `Network`, `Opened`, `Closed`. `Auth User`
    takes a comma list. Setting `FX Fee %` keeps `No FX Fee` in step (0% is Yes).
  - `Loyalty Programs`: `Owner`, `Member #`, `Status`, `Status Renews`,
    `Transfers From`, `Typical CPP`.
  - `Rewards Goals`: `Count Transfers`.
- **New tabs:**
  - `Points History` (Date, Program ID, Points, Source) dates every balance change, from
    the dashboard or Chat.
  - `Perk Uses` (Date, Perk ID, Card, Amount, Period) holds one row per perk per cycle.
    Ticking a perk adds its row and un-ticking removes it. It's seeded once from the
    perks already marked used.
- **Nightly** (`checkCardHub_`):
  - a flag 90 days before points expire (High within 30);
  - a flag 60 days before status renews;
  - a flag 30 days before an annual fee, saying what the perks paid back. It's Low when
    they covered the fee, else Medium with a nudge to ask for a retention offer.
  - The keys are `POINTS|EXP|…`, `POINTS|STATUS|…` and `CARDFEE|…`, and the flags clear
    themselves.
  - The fee month comes from `Fee Month`, else the card's Notes (the Finance summary
    reads it the same way).

### Card Perks (`Code.js`, `WebApp.js`)

Tracks use-it-or-lose-it credit-card benefits on the `Card Perks` tab. A perk's
`Frequency` is `Monthly`, `Quarterly`, `Semiannual`, `Annual`, `Every N Years` or
`Standing`, and the periodic ones are strictly **calendar** periods — not
cardmember-anniversary quarters.

> **One of those frequencies is not like the others.** `Monthly` through `Annual`
> are **calendar-aligned**: everyone's Q3 is the same Q3, so the period belongs to
> the calendar and to nothing else — which is why `cardPerkPeriodKey_` is never
> shown `Last Used`. `Every N Years` is **use-anchored**: the period runs from the
> day *you* claimed it. Adding it was therefore not a matter of adding a literal.
> "Used this period" stopped being an equality test against a key derived from
> today and became a range test against the stored anchor, and the four
> hand-rolled copies of that equality test — `checkCardPerksExpiring_`, two sites
> in `Chat.js`, and `isPerkUsed` in the dashboard — all had to become one
> predicate, `cardPerkIsUsed_` (`Code.js`). If you add another frequency, decide
> which of the two kinds it is first.

> **Blank `Frequency` means `Monthly`, not "ignore".** Three readers do
> `String(row[4] || 'Monthly')`, and both period helpers fall through to Monthly
> for any unrecognised value. A benefit entered with a blank frequency therefore
> raises a "use it or lose it" flag, email and calendar event **every month,
> forever**.

**`Standing` is for benefits that never expire** — lounge access, elite status, a
DashPass membership: things you have rather than things you use up. Leave `Amount`
blank as well; it is display-only.

- `checkCardPerksExpiring_` skips them entirely — no flag, no email, no calendar
  event.
- `cardPerkPeriodEnd_` returns **null** for them, and every derived field
  (`periodEndIso`, `periodEndLabel`, `daysLeft`) is null rather than a fabricated
  deadline.
- Marking one used is a no-op that writes no cell and reports `reason: 'standing'`.
- **The monthly issuer relevance check still runs.** A standing benefit can be
  discontinued, and that is exactly the thing worth being told about.
- The dashboard groups them under their own `Standing` heading with an `♾️`
  badge in place of the used/unused checkbox.

**`Every N Years` is for a credit you can claim once every few years** — the
Global Entry / TSA PreCheck application fee is the case it exists for — enter it
as `Every 4 Years` — and it appears on three cards (`CP-14`, `CP-17`, `CP-23`).
All three shipped as `Annual`,
so every December VERA raised three High-urgency *"expires Dec 31, use it or lose
it"* flags, emailed both mailboxes three times and put three events on the shared
calendar, for a fee credit that cannot be claimed again for years.

- **`Last Used` holds a full date** — `2023-12-14` — not a year. It is the anchor
  the next cycle is measured from, and a year alone would read as available on
  1 January, eleven months early. For Global Entry that means a rejected
  application and a lost $120.
- `cardPerkPeriodEnd_` returns **null**, exactly as for `Standing`. That one line
  is what switches off the flag, the email and the calendar event: there is no
  deadline to miss, so missing it costs nothing.
- Instead it gets one **Medium** flag when the cycle completes —
  *"Global Entry / TSA PreCheck is available again ($120) — AMEX Platinum"* —
  written by `checkCardPerkEligibleAgain_` and keyed
  `perk_eligible_<id>_<anchor>`. Medium, not High: nothing is at risk, and a High
  flag that can never expire is how an alert surface stops being believed.
- **A blank `Last Used` gets no notice at all.** An absent stamp is not evidence
  that the credit is due; inventing an anchor would prompt you about credits you
  may have spent before VERA existed.
- Marking it used re-anchors it to today and closes the notice
  (`resolveCardPerkEligibleFlags_`, which matches on the perk rather than the
  anchor, because the caller has just overwritten the anchor).
- The dashboard folds every cadence into one **Multi-year** group — `perkGroups`
  is a list of exact strings, so a frequency carrying a number would otherwise
  render nowhere at all with no error, the same trap `Standing` fell into.
- **A multi-year row has no checkbox.** In its place is a date box holding the day
  you claimed the credit, because the exact day is what the next cycle is counted
  from and a one-click "today" is the wrong control for it. The perk form grows a
  **Last claimed** field the moment you pick `Every 4 Years`, so a new row can
  carry its anchor from the start. Clearing either one clears the cell and the perk
  goes back to reading *"Never claimed"*.
- Both go through `update_card_perk`, and `perkAnchorForWrite_` (`WebApp.js`) is the
  only thing that decides whether a typed value may be stored: a real `yyyy-mm-dd`
  date, not in the future, and **only** on an `Every N Years` row. A hand-typed
  period key on a Monthly perk is refused, because nothing would ever match it.

> **Two parameters carry a presence flag — `lastUsedSet` and `autopaySet` — and
> they are not optional decoration.** `makeUrl` in the dashboards drops falsy
> values rather than sending them, so a blank never arrives and is
> indistinguishable from a caller that never mentioned the field. Without the flag,
> *clearing* anything is a silent no-op. That is exactly why un-checking Autopay
> from the perk form did nothing until the flag was added.

> **Integer years only.** A benefit advertised as "every 4.5 years" should be
> entered as `Every 5 Years` and be late rather than early.

`Autopay = Yes` also excludes a perk from tracking, but it means something
different — *this credit spends itself* — so don't reach for it to silence a
standing benefit.

**`Last Used` is both the used-flag and the period stamp.** For the
calendar-aligned frequencies it holds a period key, not a date: `2026-09`,
`2026-Q3`, `2026-H2`, `2026`; for `Every N Years` it holds `yyyy-MM-dd`.
`cardPerkPeriodKey_` (`Code.js`) is the single definition of what gets written,
and `cardPerkIsUsed_` of what it means. That design is why a periodic perk
**resets for free** — nothing clears the cell at the period boundary; the stored
key simply stops matching the new one. A perk used in Q3 last year therefore also
reads as unused. A multi-year perk resets for free too, just by a different
mechanism: today walks past the anchor plus N years.

**Marking one used — three ways:**

| Where | How |
|---|---|
| Dashboard | Finances → 💳 Cards → click the card → 🎁 Perks → the green checkbox. A **toggle**, so a second click undoes a mis-click. |
| Chat | "I used the Uber credit" → `ACTION:mark_perk_used`. **Idempotent** — saying it twice never un-marks. |
| API | `GET ?action=mark_card_perk_used&id=CP-n` (idempotent) or `toggle_card_perk` (the checkbox's toggle) |

Both writers go through `resolveCardPerkRow_` (`WebApp.js`) so they can never
disagree about which column they stamp or which key they stamp it with.

If the same perk text appears on two cards, Chat **asks which** rather than
guessing — a wrong guess would silence a real reminder. Perks with `Autopay=Yes`
are excluded from tracking entirely; Chat refuses to mark them and says why,
while the dashboard checkbox still toggles them as a manual override.

**Reminders.** `checkCardPerksExpiring_` runs in `nightlyRun` and skips any perk
whose stamp matches the current period, so marking one used silences it for the
rest of the period. Within 14 days of the period end it raises a High flag; within
7 it also emails and adds a calendar event, both deduped per perk per period.
**Marking one used cleans up after the reminder**, whichever way you do it. Both
writers end in `finishCardPerkMarkedUsed_` (`WebApp.js`), which resolves the
open flag and takes the reminder event off the shared calendar if its day has not
arrived yet. An event whose date has already passed stays as history.

> They did **not** always agree. `webMarkCardPerkUsed_` (Chat, API) resolved the
> flag; `webToggleCardPerk_` — the dashboard checkbox, the path actually used —
> wrote the `Last Used` cell and nothing else. And the `VERA-PERK:<id>:<period>`
> marker had exactly one occurrence in the repo, where it is written, so nothing
> could find the event again. A perk redeemed from the dashboard therefore kept
> its High flag *and* still fired its calendar reminder on the deadline. Both
> writers now share one cleanup, and `perkCalendarMark_` builds the marker for the
> writer and the reader alike.

The event is matched on that exact marker — the period is part of it, and the
trailing `:` is what stops `CP-1` matching `CP-11`. This runs against the
**shared** calendar, so a loose match would delete real plans.

**Un-ticking a mis-click writes only the cell.** The flag stays resolved and the
event stays gone: re-raising them would mean clearing `writeFlags`' fingerprint
and the `PERK_NOTIFY_` latch too, and a mis-click is far commoner than genuinely
wanting the reminder back. The email, of course, cannot be unsent.

**And when the period ends unredeemed, the flag closes itself.**
`closeExpiredPerkFlags_` runs in `nightlyRun` immediately before the checker: any
`perk_expiry_*` flag whose period has passed gets `Resolved = Yes`, so a credit
that died on Dec 31 stops shouting "expiring in 3 days" from the dashboard in
March. Marking used was previously the *only* exit — `resolveCardPerkFlag_` fires
on that alone, and `recordExpiredFlags_` records an outcome at 30 days without
ever setting `Resolved` — so unredeemed perks accumulated one open flag per period.

- The deadline is derived from the **flag key**, not the perk row.
  `perkPeriodKeyEnd_` parses the period out of `perk_expiry_<id>_<periodKey>`
  (`2026`, `2026-H2`, `2026-Q3`, `2026-09`). The row may since have been deleted,
  renamed or given a different frequency, and the flag still has to close.
- A key it does not recognise — including `standing` — returns **null and the flag
  is left alone**. Closing someone's reminder on a guess is worse than leaving it.
- The outcome is recorded as **`expired`, not `resolved`**. He did not act on it;
  it lapsed, and "which perks he never redeems" is the signal the learning pass
  wants. This also prevents a double count: `recordExpiredFlags_` skips rows that
  are already resolved.
- The perk row and the calendar event are untouched. The event is an all-day
  event *on* the period end, so it is already in the past and self-documenting.

The email links to the dashboard root and deliberately carries **no API token**:
that token is a single global non-expiring credential authorising every endpoint,
and no VERA email carries one. It cannot deep-link to the specific card because
the dashboard has no hash or query routing, which is why the email still names
the path in prose.

### Email Admin & Travel Email Parser (`EmailParser.js`, `EmailAdmin.js`)

**Travel email parser** (gated by `email_parser_enabled=true`): scans Gmail every 30 minutes for travel confirmation emails (flights, hotels, cars, cruises, restaurants). Claude classifies each email with a confidence score. High-confidence emails are processed automatically into itinerary rows. Medium-confidence emails are held and a flag is generated for manual review. All processed emails are logged in the `Processed Emails` tab for deduplication.

**Email admin:** tracks email follow-ups in the `Email Follow-ups` tab. Chat can flag threads for follow-up.

---

## Nightly Pipeline

`nightlyRun()` runs every night at 11 PM via a time-based trigger. **Every step goes
through `nightlyStep_(ctx, name, fn)`**, which checks the time budget, writes a
breadcrumb, times the step and catches anything it throws — so a failure in one step
never aborts the rest of the run. Failures, skips and the slowest steps are posted to
`#vera-logs` as a summary at the end.

Each step used to hand-roll its own seven-line `try/catch`, forty times over, and
only three of those forty consulted the deadline. Two (`writeSummarySnapshot`,
`checkTaxDocuments_`) had no guard at all and could take the whole run down.

### The night is one list that continues itself (#256)

Google stops any execution at six minutes. The night outgrew one run, then two halves
an hour apart, and each split drifted back over the limit as steps were added: on
Nov 18 the first half spent its budget by 341 s, skipped 50 steps and was killed.

So the night no longer has to fit. `NightlyRunner.js` holds **one ordered list** of
every step (`nightlySteps_`, in five groups: what you'd notice missing, the data and
the flags call, every other flag writer, analysis, housekeeping) and runs it in
**parts**:

| | |
|---|---|
| `nightlyRun`, `NIGHTLY_RUN_HOUR` | starts tonight's list from the top |
| a part | runs steps for up to 4 minutes (`NIGHT_PART_BUDGET_MS_`), then saves its place (`NIGHTLY_RESUME`, state bundle `NIGHT`) and schedules `nightlyContinue` a minute later |
| `nightlyContinue` | a one-off trigger: picks up at the saved step |
| at most 6 parts | after that the rest is listed as skipped, and the night still finishes |

**A part that is killed anyway** (a single step longer than ~5 minutes) is picked up by
the backup continuation every part schedules 7 minutes out before its first step. A
saved place with no handoff plus a breadcrumb (`NIGHTLY_STEP`) means that step died:
it is recorded as **cut off** and the night goes on from the one after it, so one bad
step costs itself, not the rest of the night.

**The night finishes once**: one #vera-logs summary ("Nightly run — N new flags ·
3 parts · 87 steps · 1 cut off (…)"), the slowest steps with any over 90 s named, one
heartbeat, `LAST_NIGHTLY_RUN`. In the Run Log each part is its own row; a part that
handed off reads **Continued**.

**Slow steps are caught while they creep.** A step cut off, or over 150 s, on two
nights running raises one Medium flag naming it (`NIGHTLY_KILLED`).

**The pattern engine still waits for complete input.** `checkCrossPatternFlags_` runs
after every flag writer, and is withheld on a night where one was skipped or cut off
(`nightlyCrossGate_`).

The old second half's trigger removes itself the first time it fires (`nightlyRunTail`
is kept only as that shim), and `setupTriggers` deletes it too. **No setup is needed.**

> Tonight's slow steps were sped up alongside: the Flags sheet's colours are one
> `setBackgrounds` call instead of one per row (writeFlags took 57 s), the travel
> calendar read logs one count instead of a line per event, and `recordFlagsGenerated_`
> is its own step inside the budget.

**A step is only started if the part's budget could plausibly cover it**
(`NIGHTLY_STEP_RESERVE_MS_`). Without the reserve, a step beginning with seconds left
overran the ceiling; with it, the part hands off instead.

### `setupTriggers` is safe to re-run, and says what it did

It used to hold **three** lists: a hand-written `||` chain of handler names to delete,
a run of create blocks, and a hardcoded `Logger.log` summary. Adding `nightlyRunTail`
touched exactly one of them.

So the function whose own docstring promises it is *"safe to call multiple times"*
deleted seven handlers, created eight, and **appended the tail on every call**. Two
tails a night means two Explorer bulletins, two `suggestDueDates` Claude calls, two
`checkCrossPatternFlags_` passes over the same flags, and two heartbeats racing one
property — and Apps Script caps triggers per script, so the list only grew. Meanwhile
the log named the seven it had always named, so it could not even tell you the eighth
existed. That is the log line that prompted this.

All three now derive from one `veraTriggerSpecs_()` list, so **a handler cannot be
created without also being deletable, and cannot be created without appearing in the
log.** The next trigger added gets all three for free, which is the actual fix.

- A **function**, not a top-level `var`: the root `.js` files share one global scope
  with no guaranteed load order, so a list initialised from `CONFIG.…` or
  `Session.getScriptTimeZone()` at load time would be a cross-file ordering dependency.
- Every delete runs **before** any create. Interleaving would let a create land ahead
  of its own delete, rebuilding the duplicate from the other direction.
- Re-running it **repairs** a project that already has duplicates: every handler it
  owns is removed before any is recreated, so two of anything collapse back to one.
- Triggers it does not own are untouched — `Slack.js` manages its own queue triggers
  the same way, and got this right first.

`tests/source/test_triggers.js` pins the **exact builder chain for all eight handlers**.
That is not a description of the new code, it is an equivalence check against what was
live before: this function points real schedules, and a dropped `.everyDays(1)` or an
`.inTimezone()` added to an `everyMinutes` chain is a silent misfire. The two minute-
interval pollers deliberately take no timezone.

### "Never run" and "does not exist" used to look identical

`getOverdueJobs_` skipped any job with no heartbeat. The reason was good — on a fresh
deploy nothing has recorded, and alarming on all eight would teach you to ignore the
alarm before it ever said anything true — but it had a consequence: **a job that has
never run was indistinguishable from a job that does not exist.**

`nightlyRunTail` sat in exactly that state after being added. No heartbeat, no start
marker, so nothing said each morning whether its trigger had registered at all. Had it
not, the watchdog would have stayed silent about it forever — which is the failure the
two-half split exists to end, rebuilt inside the thing that was supposed to be
watching.

`setupTriggers` now records **when** it registered each handler
(`recordTriggerRegistrations_`, one JSON property mirroring `SYSTEM_HEARTBEATS`). That
is the missing evidence:

| Heartbeat | Registered | Verdict |
|---|---|---|
| none | never | quiet — the fresh-deploy case, unchanged |
| none | within its window | quiet — it was not due yet |
| none | longer ago than its window, **no** start marker | **"has not run in the … since it was registered — the trigger may not exist"** |
| none | longer ago than its window, start marker **present** | **"has started but never finished in the …"** + `died during <step>` |
| stale | anything | unchanged — the registration never overrides a real heartbeat |

The last two draw the same trigger-problem/code-problem distinction the stale branch
already drew, now shared through one `jobStartedAndDied_` helper rather than copied.

> The map is **replaced** on each `setupTriggers` run, not merged: a handler no longer
> in the list is no longer registered, and carrying its timestamp forward would leave
> the watchdog waiting on a trigger that is gone.

**This needs `setupTriggers` run once to take effect** — that is what writes the
registration timestamps. Until then the watchdog stays exactly as silent about
never-run jobs as before, so nothing regresses in the meantime.

### Flags are written as they go, and read once, last

The split raised a fair question: are the dependencies across the two triggers still
in the right order — should flag-setting come after everything, so nothing slips under
the radar?

**There is no deferred flag write to get wrong.** Around fifteen modules call
`writeFlags` as each step determines something, so a flag exists the moment it is
found; the `writeFlags(flags)` in `nightlyRun` is only the Claude-generated batch. So
the order that matters is not where flags are *written* but where they are **read**:

| Step | Reads flags for | Position | Why that is right |
|---|---|---|---|
| `escalateAgedFlags_` | flags **≥ 3 days old** | first | tonight's are zero days old |
| `recordExpiredFlags_`, `closeExpiredPerkFlags_` | age / period expiry | mid | about older flags |
| **`checkCrossPatternFlags_`** | **unresolved High flags** → intensity signal | **last** | needs every writer first |

`checkCrossPatternFlags_` is the only step that reads *tonight's* flags —
`buildCrossDomainSnapshot_` counts unresolved High ones into the signal that decides
whether the week is loaded. It is last in the night, which is correct, and it sits in
the tail, which means **it had not been running at all**.

The split preserved relative order exactly: step N still precedes N+1, with an hour's
gap. `tests/source/test_nightlybudget.js` holds this as an executable invariant —
classify every step by whether it calls `writeFlags` (one level deep, which is how
`writePTOSnapshot_` writing via `checkAccrualCapRisk_` is caught) and assert
`checkCrossPatternFlags_` comes after all of them. It asserts on **writes** only: the
same classifier run over *reads* reported `writeWeeklySnapshot_`, which has zero flag
references.

**What the split did change.** A head that dies no longer stops the tail — it runs an
hour later regardless. On such a night most writers never ran, the High count is near
zero, and the pattern engine reads a loaded week as a quiet one, confidently and with
no sign anything was missing. So `checkCrossPatternFlags_` — alone among the steps —
is gated on `nightlyHeadCompletedTonight_()`, which requires **both**:

- `LAST_NIGHTLY_RUN` within `NIGHTLY_HEAD_MAX_AGE_MS_` (4h — `.atHour()` is a window,
  not a time, so the real gap between the halves ranges up to nearly two hours), and
- **no** `NIGHTLY_STEP` breadcrumb, which is deleted only on the head's success path.

Neither alone suffices: a hard kill skips the `finally` and so the timestamp, but a
head that *threw* reaches the `finally` and writes it anyway — the breadcrumb is what
separates those. It is the same pair the watchdog uses to tell "died" from "never
fired". Non-fatal step failures do **not** count as incomplete; those steps named
themselves in the head's warnings, and refusing every imperfect night would refuse
almost every night.

A withheld step is reported as `🚧 Tail skipped — incomplete input`, counted
separately from `⏭️ Tail skipped for time`, and logs the night `Partial`. The two are
kept apart the whole way through because they need different responses from you: one
says the night ran long, the other says the night was incomplete.

> The other tail steps are deliberately **not** gated. `checkHealthAppointments_`,
> `resetWeekMealPlan_`, `suggestDueDates` and `runExplorer_` read their own sheets, and
> `checkMonthlyReview_` summarises a month rather than a night. Withholding them
> because of one bad evening would cost work and buy no correctness.
>
> One gap worth naming: the gate catches a head that *died*, not a head that finished
> having **skipped** steps for time. The head does not tell the tail what it dropped,
> so a budget-trimmed night still gets pattern-matched. That is the case the morning
> banner showed, fixed; the other remains open.

### The morning email outgrew six minutes too

One morning no briefing arrived, and the watchdog said only:

```
• Morning briefing has not gone out in 1d 2h (expected every 26 hours)
• Morning email has not run in 1d 2h (expected every 26 hours)
```

The Apps Script Executions row read **Timed out** — the same failure as the nightly
run, in the job that reports every morning. A terminated execution skips its `finally`,
so `recordHeartbeat_('morningNudge')`, the delivery marker and `flushSystemLog_` all
never ran: no heartbeat, no email, and that run's log gone with it.

`morningNudge` builds from ~15 sources — the Flags sheet, Drive, Calendar, a weather
API, the watchdog, two task backends, Signal Learning. Each already had its own
try/catch, so it degraded on **error** but not on **time**: one slow dependency took
the whole email. Every phase now goes through **`nightlyStep_`** (reused as-is — it is
generic; only its name is nightly), which supplies the catch, so the duplicated
try/catch is gone, and adds the three things that were missing:

| | |
|---|---|
| a **`MORNING_STEP` breadcrumb** written *before* each phase | a kill now names the phase. A marker written afterwards never survives the kill it exists to explain |
| a **budget** checked before each phase (4m30s, not the nightly 5m30s — the HTML build and the send come after) | **the email still sends, without that section.** A missing weather ticker beats a missing email |
| **timings**, reported as `⏱️ Slowest morning phases` | emitted at the end of a run, so until the kill was fixed it was only ever produced by runs that did not need it |

Reading the Flags sheet and the send itself are deliberately **not** budgeted: without
them there is no email left to degrade. `morningNudge` also gained `LAST_MORNING_START`
and both markers are now in its `HEARTBEAT_REGISTRY` entry, so `jobStartedAndDied_`
says *"Morning email started but did not finish — died during `X`"* instead of *"has
not run"*.

> One duplicated round trip went with it: the capacity ticker called
> `getUpcomingEvents()` a second time purely to count today's meetings, which
> `todayEventsAll` already held — an extra calendar fetch on the one execution that was
> out of time.

### A job cannot report on itself

The first morning email after the timeout fix arrived — and contained these two lines,
about itself:

```
• Morning briefing has not gone out in 1d 23h (expected every 26 hours)
• Morning email started but did not finish; last run was 1d 23h
  — died during runWatchdog_ (expected every 26 hours)
```

**`runWatchdog_` is the phase that produced them.** `morningNudge` runs the watchdog as
one of its own phases, ~250 lines before it records either of its heartbeats — so the
watchdog saw a start marker four seconds old against a heartbeat from the last run that
actually *finished*, and answered exactly as designed. Both lines were true of the past
and absurd where they were printed, and the breadcrumb obligingly named the phase that
was asking.

> It only shows up **the morning after a failure**: on a normal day the delivery marker
> is ~24h old, inside its 26h window, so nothing is reported. Which means it appeared on
> precisely the morning the banner most needed to be readable.

`runWatchdog_(exclude)` now threads a job list down to `getOverdueJobs_`, and
`morningNudge` passes `['morningNudge', 'delivery:morning_briefing']`.

**Excluded at the registry walk, not at the renderer** — one `notices` object feeds the
email lines, `syncWatchdogFlags_` and `announceWatchdogToSlack_`, so filtering in
`getWatchdogNotices_` would have cleaned the email and left a High flag in the sheet
saying the morning email died during `runWatchdog_`.

**Nothing stopped being watched, and that is the point.** `hourlyCheck` runs the
watchdog every hour *without* an exclusion, so both jobs stay covered — just not by
themselves, mid-run. It is the same reasoning as the comment already at its call site:
*if a job is the thing that died, it cannot be the thing that notices.*

#### Why not just record the heartbeat earlier

`hourlyCheck` does exactly that — it records, *then* calls `runWatchdog_`, which is why
it has never reported itself. **`morningNudge` cannot copy it.** Its heartbeat lives in
a `finally` so that a *terminated* run leaves none, and that is the only reason the
six-minute kill was detectable at all; recording before the watchdog phase would have
masked it. So `hourlyCheck`'s ordering is load-bearing, is now commented as such, and is
asserted — a swap would quietly bring the self-report back there.

### "Fired and did nothing" is not "never fired"

Found while diagnosing the above. `Watchdog.js` has stated the rule from the start:

> `runEmailScan_` early-returns when `email_parser_enabled` is false (its default) and
> `checkFlightStatuses_` no-ops with no flights booked. **Both still record.** Otherwise
> the watchdog would alarm permanently about correct behaviour.

Nothing enforced it, and `morningNudge` broke it — its
`if (!isNotifEnabled_('morning_briefing')) return;` sat *before* the `try` whose
`finally` records. So a briefing you switched off would have reported as an outage every
morning forever, and a genuinely broken one produced the identical sentence. The check
is now inside the `try`.

**`tests/source/test_heartbeats.js` enforces it for every job in the registry:** for
each, find the `try` whose `finalizer` records that job's heartbeat, and assert no
`return` sits outside it. Derived from `HEARTBEAT_REGISTRY`, so a job added later is
covered without anyone remembering.

> **It parses rather than scans, and that was learned the hard way.** Four hand-rolled
> text-scanning versions produced four false positives: `/\bfunction\b/` matched the
> word in `hourlyCheck`'s *own comment* about returning early; blanking string contents
> desynchronised on `.replace(/'/g, '')`; walking backwards from the `finally` landed
> 4.5k characters early inside an object literal; and a block-comment pass that ignored
> strings read the `*/*` in an HTTP `Accept` header as a comment opener and blanked 40
> lines of real code. All the same mistake — treating JavaScript as text.
> `@babel/standalone` was already a devDependency and ships a parser.

And `delivery:morning_briefing` now carries an `enabledKey`, so a briefing that is
switched off stops being reported as undelivered — while its *job* heartbeat keeps
reporting, so the trigger itself is still watched.

### What a missing nightly run does and does not mean

`recordHeartbeat_('nightlyRun')` sits in a **`finally`** block — *the trigger fired*
is what a heartbeat records, success or not. That makes the failure modes readable,
and they are not the same thing:

| What you see | What happened |
|---|---|
| Heartbeat recorded, `#vera-logs` summary with step warnings | Steps failed; the run finished. The warnings name them. |
| **"VERA Error — Nightly Run Failed"** email with a stack | Something threw outside a step's own guard. The `catch` emailed you, and the `finally` still recorded the heartbeat. |
| Watchdog says **"started but did not finish — died during `X`"** | The execution was **terminated** — almost always the 6-minute Apps Script ceiling. `finally` never ran, so there is no heartbeat and no email. `X` is the step it was in; see the breadcrumb below. |
| Watchdog says **"has not run in …"** with no start marker | The trigger never fired. Check **Triggers** in the editor; Apps Script auto-disables one after repeated failures. |
| Watchdog says **"has not run in the … since it was registered — the trigger may not exist"** | It has *never* run. `setupTriggers` recorded registering it, and no execution has followed. See below. |

The middle two used to be indistinguishable, which cost an investigation. `nightlyRun`
now writes `LAST_NIGHTLY_START` before any work and `LAST_NIGHTLY_RUN` beside the
heartbeat, and the Watchdog compares them. (`LAST_NIGHTLY_RUN` had been *read* by
`Slack.js` and written nowhere, so that status line always said `unknown`.)

> **A start marker is not a heartbeat.** It is deliberately not recorded as one: a run
> that started is not a run that happened, and letting the Watchdog count it would hide
> exactly the failure it exists to surface.

**The breadcrumb: `NIGHTLY_STEP`.** Knowing the run *died* still left the real
question open, and a terminated run takes its own evidence with it — the System Log
buffer only flushes at 50 rows (`SYSTEM_LOG_AUTOFLUSH_ROWS_`) and a nightly run never
reaches that, so the whole run's log is lost. `nightlyStep_` therefore writes
`<step>|<seconds elapsed>` to a Script Property **before** running each step. A marker
written afterwards would never survive the kill it exists to explain. A completed run
deletes it, so its *presence* is the signal, and the Watchdog reads it to name the
step.

> This does not guarantee the run survives. The budget cannot preempt a step that is
> already running, so one pathologically slow step can still blow the ceiling. What it
> guarantees is that the run stops being *invisible*: accumulated slowness now skips
> instead of dying, and a single slow step is named in the next morning's email.

**Time budget.** `DEADLINE` is set at 5 min 30 s, 30 seconds short of the ceiling, and
**`nightlyStep_` checks it before every step**. Past it, a step is skipped and
recorded rather than started — which is what lets the run reach its own `finally`,
write the heartbeat and report what it dropped, instead of being killed silently.
Skips are reported separately from warnings in the summary: the budget working as
designed is not a step failure.

The old arrangement checked the deadline at three sites, which meant a heavy step
*early* in the run spent the whole budget and the three guarded steps at the end never
got the chance to skip anything.

**Per-step timings** go to `#vera-logs` on every run, not only bad ones — a step
creeping towards the ceiling is worth seeing while it is still creeping, because by
the time it kills the run, the run is the thing that cannot tell you about it.

### The night the budget worked and the run died anyway

162s (Oct 6) → 193s (Oct 7) → **killed at 355s of 360s** (Oct 8). Three separate faults,
and the one the email named was innocent.

**The budget cannot protect what it does not wrap.** It did its job — it skipped
`computeTravelLegs_` at 5m25s. Then Step 1's four collectors ran anyway, because they
were bare calls outside `nightlyStep_`, and the execution was killed 30s later inside the
all-calendar scan: the most expensive call in the codebase, started *after* the run had
been declared out of time. They are one budgeted step now.

**The breadcrumb named a step that had succeeded.** It holds the last step *attempted*;
skips do not write one, and work outside a step cannot be named at all — so the death
landed on `writePTOSnapshot_`, which had finished four minutes earlier. Wrapping the
collection fixes it at zero cost. `test_nightlybudget` now counts each collector's call
form and expects exactly one, inside the closure, which is also why those names are
deliberately absent from the comments there.

**Out of time is not the same as nothing to say.** With the collection skipped every list
is null, and the empty-data branch would have posted `0 flags (no data)` about a night
that simply ran out of budget.

> **`writePTOSnapshot_` was 4m 06s of the 6-minute ceiling**, and the log was silent for
> 155 consecutive seconds inside it — the ~60 lines `getUpcomingTravel_` prints are its
> cheap tail. Ten `getEvents` calls, four of them redundant:
>
> - **`findClearWindows_` and `getMilestones_` fetched the same calendars over the same
>   window, back to back.** One took its 90 days as a parameter, the other hardcoded 90 —
>   equal by coincidence, not by agreement, which is precisely why nobody saw it. There is
>   now one `PTO_GAP_SCAN_DAYS_` and one `scanGapCalendars_` feeding both.
> - **`getCalendarByName_` had no memo**, so `getCalendarsByName` ran seven times for five
>   distinct names in one snapshot. It caches misses too: an absent calendar is absent for
>   the whole run, and re-asking costs a round trip *and* a duplicate warning per caller.
> - **`getPTOEvents_` walked a year of events twice**, calling `getTitle()` and
>   `isAllDayEvent()` on every event in both passes. Those are round trips to the Calendar
>   service, not property reads; they are read once into a prepared array now.
> - **`touchTripRow_` wrote up to four single cells per trip.** Columns 2-5 are contiguous,
>   so they go in one `setValues`; `lastSeen` at column 8 is the only separate write. This
>   matters on the night specifically, because `lastSeen` is rewritten whenever the stored
>   date is not today — so the nightly run is exactly the run where *every* trip takes it.
>
> The step reports its own blocks now (`⏱️ writePTOSnapshot_ breakdown:`), through the
> **same** `slowestNightlySteps_` formatter as the step line, so the two cannot drift. The
> timer is declared first in the function: `sub_` is hoisted but `ptoSubs` is not, so an
> earlier call would push onto `undefined` and take the snapshot down.
>
> Two fakes had to be strengthened to catch any of this. `test_tripregistry`'s sheet had
> `setValues: () => {}` — a **no-op that silently swallowed every batched write** — and
> `test_tripidentity`'s replaced the whole row regardless of the range's start column. A
> fake that drops writes cannot catch a bug in writes.

### A function that takes no arguments fetches everything twice

The first timings those phases produced said:

```
⏱️ Slowest morning phases: buildMorningIntelligence_ 27.5s · getUpcomingEvents 12.6s ·
   getWeatherTicker_ 2.1s · getUpcomingGuests_ 1.3s · getOpenTasks 1.3s
```

**Most of that 27.5s was work the same execution had already done.**
`buildMorningIntelligence_` took no arguments, so every dependency it needed it fetched
for itself, ~150 lines after `morningNudge` had put the same data in a local variable:

| Duplicated | Cost | What already held it |
|---|---|---|
| `getUpcomingEvents(7)` — a second all-calendar 7-day scan | **~12.6s** | `todayEventsAll`, from the phase that had just made the identical scan and kept only day 0 |
| `getOpenTasks()` ×2 | ~2.6s | the `getOpenTasks` phase — the tab was read **three times** in one run |
| geocode + forecast | ~2s | the `getWeatherTicker_` phase |
| `getCapacityMode_()` | — | `capMode`, read ~200 lines earlier |
| the Packing Items tab, re-read **once per trip** | scales with trips | one pass already has every count |
| 8 × `SpreadsheetApp.openById` | — | all the same document |

Each is now **passed in**: `buildMorningIntelligence_(allEvents, openTasks, capMode,
subTimings)`. The calendar phase keeps its whole scan instead of filtering it away —
`var allEvents = null` beside `todayEventsAll`, where **`null` and `[]` mean different
things**: `[]` is a real answer ("nothing on any calendar all week"), `null` means the
phase never ran. Only `null` may suppress the day plan.

> **The rule for fallbacks**, because `x || refetch()` is how this cost comes back
> while looking defensive: *a lazy fallback is allowed only when the fallback is cheap
> and bounded — a scalar default, or one `getValues`. It is forbidden when the fallback
> **is** the expensive thing being removed.* So `openTasks` falls back to one sheet
> read, `capMode` to the string `'normal'`, and `allEvents` to **nothing at all**.

**The one accepted behaviour change:** if the calendar phase is skipped for budget, the
day plan is now dropped rather than rendered after a second 12.6s scan — on the block
that runs latest, with the least time left, having been told there was no time. That is
the same trade the capacity ticker already made when it stopped re-fetching the calendar
to count today's meetings.

A second `#vera-logs` line now names the blocks inside the phase, through the **same**
`slowestNightlySteps_` formatter so the two can never drift:

```
⏱️ buildMorningIntelligence_ breakdown: daySeq 10.8s · travel 0.3s · bills 0.2s · …
```

It deliberately does **not** go through `nightlyStep_`: that writes a Script Property per
call, its timings would be reported as *phases* and double-counted inside the parent's
own total, and its budget guard would start skipping internal blocks — turning
degradation that is error-driven into degradation that is time-driven.

> **Caches here are per-execution, because Apps Script gives every execution a fresh
> global scope.** `getSpreadsheet()` memoises its handle (it was a fresh `openById` on
> each of ~320 call sites); `fetchWeatherForecast_` memoises **by location**, since on a
> trip day the ticker wants the trip city while the day plan wants home; `readPTOConfig_`
> memoises the Config tab's **rows** and not its object, because that object holds arrays
> and one caller pushing to one would corrupt it for every later caller. Each caches
> **successes only** — a cached `null` turns one transient failure into no data for the
> rest of the run, and in the geocode's case would suppress the health failure that puts
> the source in the banner below. `geocodeLocation_` additionally caches across
> executions for 6h, like `geocodePackingDestination_`: coordinates do not change.
>
> The spreadsheet memo is safe in the direction that looks risky. Every `insertSheet` in
> the repo runs on a handle that came from `getSpreadsheet()` — none on a direct
> `SpreadsheetApp.openById` — so one memoised handle makes creators and readers in a run
> *agree*, where opening a new one each time did not. `invalidateSpreadsheet_()` exists
> for a caller that must re-read structure it just changed.

### API health: what belongs in the "SOME DATA IS NOT LIVE" banner

**Every known service stays listed in System › Checks › API health.** `pruneApiHealthState_` drops an entry nothing has touched for 14 days. An on-demand service such as live flight status (`aviationstack`, called only around your flights) used to vanish from the page between trips because of this. The page now adds back every service in `SYS_SOURCES_` that has no entry (`sysWithKnown_`, System.js):
- an on-demand service shows **Idle · No call in the last 14 days**;
- a daily or weekly one shows **Slow · No call on record**, which is worth a look;
- retired services are not added back.

The banner itself is unchanged.

The banner's job is to say *do not trust this data*, and it loses that authority the
moment it reports things that are fine. Three rules keep it honest:

- **A successful call with an empty result is not an outage.** `fetchFlightStatus_`
  used to record a health *failure* on an HTTP 200 with an empty `data` array — but
  the AviationStack free tier only carries current/upcoming flights, so a flight
  booked weeks out legitimately returns nothing and the API answered perfectly to say
  so. It records a **success** now and still returns `null`, because *this flight has
  no live status* is a fact about the flight, not about the API.
- **An HTTP 429 is "try later", not "this data is wrong".** `recordApiHealth_` counted
  a rate limit like a 500, so open-meteo put a line in the banner every single morning
  — `last good data 8h 17m ago`, for a quota VERA does not spend. Open-Meteo limits
  **per IP** and Apps Script egresses from Google ranges shared with every Apps Script
  project, while VERA makes a handful of calls a night; caching harder cannot reliably
  change that. A 429 now records `lastRateLimited` / `rateLimitHits` and changes
  **nothing else** — `consecutiveFailures`, `lastError` and `lastFailure` are left
  exactly as they were. Two consequences fall out of that, and both are wanted: a
  source already degraded by a genuine fault **stays** degraded through a 429 and
  cannot be papered over by one, and a later success still clears everything normally.
  It is still announced in `#vera-logs`, through its **own** cooldown field
  (`lastRateLimitAlertedAt`) — sharing `lastAlertedAt` would let a daily rate limit
  suppress the alert for a real outage that started in between.
- **`pruneApiHealthState_` drops entries nothing has touched in 14 days.** A source
  retired from the code leaves residue that can never recover — clearing a failure
  requires a successful call, and nothing is ever going to make one. That is how
  `googlefit-steps` nagged daily for an integration that does not exist (only
  `googlefit-sleep` does). The discriminator is **recency of activity**, not failure
  count: a genuinely broken source still has code calling it, so its `lastFailure` is
  refreshed every night and it survives the prune however long it has been failing.
  **`lastRateLimited` counts as activity** in that recency check, because a 429
  deliberately freezes both `lastSuccess` and `lastFailure` — a source rate limited
  every day would otherwise age out as an orphan and be recreated on the next call,
  for ever.

> **open-meteo has four callers, not one.** `geocodePackingDestination_` (city →
> lat/lon, cached 6h) and `getPackingWeather_` (`WebApp.js`), `tripDailyForecast_`
> (`TripDecisions.js`), and — until the 429 work — the `☀️ UV` chip in `Weather.js`.
> Those first three feed `PreTripBriefing.js`, `TravelDayBriefing.js`, `TripDecisions.js`
> and two dashboard endpoints, so **open-meteo is load-bearing for packing and trip
> weather** and a real open-meteo fault must still reach the banner. `fetchUVIndex_` was
> the least valuable of the four — it already degraded to a dash — and is gone; the
> ticker keeps temperature, rain and AQI. openweathermap carries UV only on One Call
> 3.0, a separate subscription the three endpoints VERA uses do not include.
> `test_ratelimit.js` asserts the other three callers still exist and still record
> health, so "remove the UV chip" can never quietly become "remove trip weather".

### Script property housekeeping

`pruneScriptProperties_` (`AddressBook.js`) runs nightly and drops expired latches.
Three kinds were written and **never deleted**, and only fixed-name properties
(`Pacing.js`, `PTO.js`) were ever cleaned up:

| Key | Written | Growth |
|---|---|---|
| `day_plan_<yyyy-MM-dd>` | a cache for Chat's apply action | one a day — 365 a year |
| `PERK_NOTIFY_<ID>_<PERIOD>` | "already emailed about this perk" | one per perk per period |
| `TDB_SENT_<yyyymmdd>_<LABEL>` | "already sent this travel briefing" | one per travel day |

Each answers *"have I already done this"*, and the answer stops mattering once the
period is past. This is the same disease as the orphaned `googlefit-steps` health
entry — accumulated state nothing prunes — and it is what pushed the property store
past the editor's 50-row cap.

> **Deleting one too early re-sends something**, so every window is far wider than it
> needs to be: 7 days for a day plan (a pure cache), 30 for a travel briefing, and 60
> days **after the period end** for a perk notification. A key shape it does not
> recognise is left alone rather than guessed at.

> **It deletes one key at a time, never `deleteAllProperties()` plus a restore.** The
> cheap version is one round trip instead of N, and also a way to lose the API health
> state, every heartbeat and the web token if the run is killed between the two calls
> — and the nightly run is killed often enough to have a watchdog for it. The perk
> period is matched at the **end** of the key, because ids are minted as
> `'CP-' + Date.now()` and a four-digit match anywhere would read part of the
> timestamp as the period.

> Maintenance that walks a whole tab must read it in **one** `getValues()` and delete
> contiguous runs with `deleteRows(start, count)` — see `deleteRowsOlderThan_`
> (`Memory.js`) and `pruneSystemLog_` (`VERALog.js`). In Apps Script every `getValue()`
> and `deleteRow()` is its own round-trip, so a per-row loop over a few thousand rows
> is minutes of wall clock. That is not a micro-optimisation: it is the difference
> between a run that finishes and one that is killed without recording anything.

| Step | Function | Description |
|------|----------|-------------|
| Step -1 | `escalateAgedFlags_()` | Escalate unacknowledged flags older than 3 days (Medium) or 7 days (High) |
| Step 0 | `writeSummarySnapshot()` | Auto-populate Metrics + Summaries tabs from live data sources |
| Step 0a | `syncCalendarBirthdaysToImportantDates_()` | Sync birthday events from Joint Chaos calendar to Important Dates |
| Step 0a-ii | `resetChoresByCadence_()` | Reset chore checkboxes that have elapsed their cadence interval |
| Step 0b | `writePTOSnapshot_()` | Compute PTO usage, burn-down pace, and suggested windows; write to PTO tab |
| Step 0c | `runExplorer_()` | Daily AI discovery bulletin — generates a curiosity nudge based on interests |
| Step 0d | `getSuppressedKeyPatterns_()` | Load suppressed flag patterns from SignalLearning tab for noise filtering |
| Step 0e | `recordExpiredFlags_()` | Log flags that have been open >30 days without action into SignalLearning |
| Step 0e-ii | `adoptLegacyTripKeys_()` | Attach legacy trip keys found in the tabs to the trips they belong to — must precede 0f and 0g |
| Step 0f | `checkPreTripBriefings_()` | Generate pre-trip briefing flags for trips departing within 48h |
| Step 0g | `checkPostTripCapture_()` | Fire post-trip debrief prompt for trips that ended 1 day ago |
| Step 0h | Morning routine reset | Reset morning routine checkboxes to unchecked for the new day |
| Step 0i | `checkGymSessions_()` | Scan calendar for ended EXERCISE events; log to Gym Log; write check-in flag |
| Step 0j | `checkFitnessConsistency_()` / `checkFitnessTravelGap_()` | Fitness weekly target check + travel-period gap detection |
| Step 0k | `autoRestockItems_()` / `generatePantryFlags_()` | Pantry EMA-based restock predictions + trip-overlap flags |
| Step 0l | `inferCapacityMode_()` | Score tomorrow's calendar load → set capacity mode (light/normal/busy) |
| Step 0m | `checkContracts_()` | Flag contracts approaching expiry or within notice period |
| Step 0n | `checkHealthAppointments_()` | Flag overdue or upcoming DR: calendar appointments |
| Step 0o | `checkMonthlyReview_()` | Generate monthly life review on the 1st of each month |
| Step 0q | `checkCrossPatternFlags_()` | Evaluate 7 cross-domain compound patterns |
| Step 1 | `getUpcomingEvents()` + `getOpenTasks()` + `getSummaries()` + `getSharedInterestLedger_()` | Collect all data for Claude |
| Step 1b | `suggestDueDates()` | Suggest due dates for undated tasks (writes back to sheet) |
| Step 2 | Skip check | Skip Claude call if all three data sources are simultaneously empty |
| Step 3 | `generateFlags()` | Build Claude prompt → call claude-sonnet-4-6 → parse flags |
| Step 4 | `writeFlags()` | Write flags to Flags tab with exact + fuzzy deduplication |
| Step 4b | `recordFlagsGenerated_()` | Record generated flag keys in SignalLearning for engagement tracking |
| Final | `sendSlackLog_()` | Post run summary to #vera-logs (flag counts, step warnings, elapsed time) |

---

## Triggers

| Function | Schedule | Purpose |
|----------|----------|---------|
| `nightlyRun` | Daily at 11 PM | Main intelligence pipeline — all 17+ steps |
| `morningNudge` | Daily at 7 AM | Morning briefing email with flags, tasks, and calendar summary |
| `hourlyCheck` | Every 1 hour | Anticipator reminder rules + Weekend Planner (Wednesday 8am) |
| `checkFlightStatuses_` | Every 15 minutes | Real-time flight status polling via AviationStack for flights within 24h |
| `runEmailScan_` | Every 30 minutes | Travel email inbox scan (gated by `email_parser_enabled=true` in Config) |

All triggers are installed by `setupTriggers()`. The function is safe to call multiple times — it deletes existing VERA triggers before recreating them to prevent duplicates.

> **Warning:** `runEmailScan_` can generate up to 144 Claude API calls per day when enabled. Only enable it when actively processing a travel email backlog. Disable when done.

---

## Running Things by Hand (`TestBench.js`)

Everything above runs on a schedule. **`TestBench.js` is the index for running
any of it now**, from the Apps Script editor. Open the file, scan the sections,
pick a `tb*` function from the Run dropdown, read the Execution log.

It exists because the Run menu lists 200+ functions, so it is a haystack rather
than a menu. Most entries are one-line callouts — the implementations stay in
the files they belong to, and nothing is reimplemented here.

| Section | Entries |
|---------|---------|
| 1. Health & connections | `tbApiHealth`, `tbSystemHealth`, `tbOwnerToken` (logs the owner's dashboard token, `VERA_WEB_TOKEN`), `tbWeather`, `tbClaude`, `tbSheetIntegrity`, `tbCalendarAccess` |
| 2. Daily & weekly emails | `tbNightlyRun`, `tbMorningNudge`, `tbWeekendMemoDryRun`, `tbWeekendMemoSend`, `tbWeeklyTrendReview`, `tbHourlyCheck`, `tbDailyDiscovery` |
| 3. Travel | `tbTripIdentity`, `tbAdoptTripKeys`, `tbSeedTripLatches`, `tbPreTripBriefing`, `tbTravelDayBriefing`, `tbTravelDayMap`, `tbMapsStaticKey`, `tbLoungeAccess`, `tbPostTripCapture`, `tbTripLessons`, `tbTripDecisions`, `tbGeneratePacking`, `tbGenerateDiscoveries`, `tbTripContext`, `tbTripPlaces`, `tbFlightStatus` |
| 4. Data & trackers | `tbMealPlan`, `tbMealPlanCleanupPreview`, `tbMealPlanCleanupRun`, `tbPerkEventPurgePreview`, `tbPerkEventPurgeRun`, `tbPTO`, `tbGym`, `tbFitness`, `tbPantry`, `tbShopping`, `tbImportantDates`, `tbFinancialGoals`, `tbNetWorth`, `tbCareer`, `tbWishLists`, `tbProjects`, `tbProjectHealth` |

### Knobs

**Apps Script cannot pass arguments from the Run menu.** Anything that needs a
date, a window or a trip is therefore a constant at the top of the file — edit
it, save, then run.

| Knob | Effect |
|------|--------|
| `TB_DATE` | `'yyyy-MM-dd'` — the travel-day briefing treats this as today, so you can preview a trip day that is not today. Blank = the real today. |
| `TB_PRETRIP_HOURS` | Widens the pre-trip departure window, in hours, to reach a trip further out than the configured 48. `0` = use `pretrip_briefing_hours`. |
| `TB_CAREER_DRY_RUN` | `true` makes `tbCareer` only preview what the one-time Career migration would copy, writing nothing. Counts only. |
| `TB_TRIP_LABEL` | Which trip `tbGeneratePacking` / `tbGenerateDiscoveries` target. Blank = the next upcoming one. |
| `TB_AIRPORTS` | `'TPA,IAD'` — airports for `tbLoungeAccess`, first treated as the departure. Set it to check lounge matching on a day with no trip; blank = scan the itinerary. |
| `TB_LESSON_TRIP` | `'Orlando, Florida\|Family\|beach'` — a made-up trip for `tbTripLessons` to match lessons against, as `destination\|context\|activities`. Any part may be blank. Blank overall = list every lesson without matching. |

### These send for real

With two exceptions, the entries do the real thing: real emails, real Slack
pings, real calendar events.

Where a once-per-trip or once-per-week guard would otherwise make a second run
silently do nothing, the wrapper **clears that guard first and says so in the
log** — `tbWeekendMemoSend` clears the 6.25-day cooldown row, and
`tbPreTripBriefing` / `tbPostTripCapture` delete the matching Flags rows,
because `writeFlags()` fingerprints against every flag ever written. A test that
quietly no-ops is worse than no test.

The two exceptions are **`tbWeekendMemoDryRun`**, which builds the whole memo,
logs the prompt and the finished text, and sends nothing — it would otherwise
write anti-repeat history that skews the next real memo — and **`tbProjects`**,
which writes a throwaway test project whose rows you should delete afterwards.

---

## Flag System

### Urgency Levels

| Level | Colour | Meaning |
|-------|--------|---------|
| **High** | Red tint (`#ffe4e4`) | Requires attention within 24 hours |
| **Medium** | Yellow tint (`#fffbe4`) | Should be addressed this week |
| **Low** | Green tint (`#e4ffe8`) | Informational; act when convenient |

### Flag ID Format

`FLAG-YYYYMMDD-NN` where `NN` is a random two-digit suffix (10–99). The random suffix ensures uniqueness across multiple flags generated on the same night.

### Deduplication

Before writing a new flag, `writeFlags()` checks all existing flags (regardless of state) against two fingerprints:

1. **Exact fingerprint** — `source + flag text` combined hash. Prevents identical flags from being re-written.
2. **Fuzzy 60% token overlap** — the flag's machine-readable `key` is normalised (month names and standalone numbers stripped), tokenised on underscores, and compared against all existing key-based fingerprints. If 60% or more tokens match, the flag is considered a date-drifted duplicate and is skipped (e.g. `verizon_bill_march_13` vs `verizon_bill_march_14`).

### Lifecycle

```
created → [3 days] → escalated (Medium→High) → [7 days] → escalated (High stays High)
                                                          ↓
                        acknowledged / snoozed (N days) / resolved
```

Escalation is performed nightly by `escalateAgedFlags_()` (Step -1). Snoozed flags are re-surfaced automatically when `Snoozed Until` date has passed.

### Flag Sources

Claude AI · Pattern Recognition · Health Tracker · Contracts · Pantry · Fitness · Gym Tracker · PTO · Pre-trip Briefing · Post-trip Capture · Monthly Review · Important Dates · Pacing · Email Parser

---

## Travel Module

### Itinerary Event Types

The following types are supported in the `add_itinerary_item` chat action and `Itinerary` tab:

`flight` · `train` · `cruise` · `ferry` · `hotel` · `dining` · `museum` · `beach` · `show` · `spa` · `skiing` · `snorkeling` · `theme_park` · `shopping` · `market` · `manual`

### Trip Lessons — what one trip teaches the next

A Florida beach trip was packed without a hat or a water bottle. Two separate
things were wrong, and the second shapes the whole design:

1. The packing prompt's beach hint listed *"swimwear, water shoes, dry bag,
   reef-safe sunscreen"* — it named neither.
2. That hint only fired when an **itinerary row was typed `beach`**. `activityTypes`
   is built from itinerary row types, not from the trip's name or context. With no
   beach-typed row, the hint never ran at all. **Fixed at the source:** the hints now
   also read the trip's Characteristics, so a trip marked `beach` gets beach guidance
   whatever its itinerary contains. The same applied to the ski, cruise, outdoors and
   theme-park hints, which all had the identical weakness.

The capture half already half-existed: debrief question 3 has always asked *"anything
you'd skip or do differently?"*, and the answer went into the Shared Interests ledger
— which `Interests.js` and the recap email read, and **nothing that plans a trip ever
did**. The loop was built on one side only.

**A lesson is a scoped rule, not a diary entry.** It lives on the `Memory Log` tab as
a `trip_lesson` row, with two columns no other event type uses:

| Scope | Fires on | |
|---|---|---|
| `trait:beach` | any trip marked with that **characteristic** | **prefer this** |
| `always:*` | every trip | |
| `context:Family Trip` | trips with that Trip Context — who you are with | |
| `destination:florida` | trips to that place, matched either way round so stored `florida` catches `Orlando, Florida` | narrow fallback |
| `activity:beach` | trips with an itinerary row of that `type` | narrower still |

> **A lesson generalises over the kind of trip, not the place.** The hat and the water
> bottle have nothing to do with Florida — they are about *beach trips*, and should
> fire for Hawaii or Greece too. Scoped `destination:florida` the lesson only ever
> helps on a return visit to the same state; scoped `activity:beach` it would have
> missed the original trip *for exactly the same reason the hint did*, since both
> read itinerary row types and no row was typed `beach`.
>
> `destination` survives because some lessons really are about a place — *"leave 30
> min earlier for ORD"*, *"tipping works differently in Japan"*. It is the wrong
> default, not a wrong idea. The debrief now offers `trait` first and names
> `destination` as the narrow fallback.

**Trip Characteristics** are what `trait` matches against: a `Characteristics` column
on `TripMeta` holding `beach, city` — multi-value, because Miami is both and forcing
one would make the field lie. The vocabulary is `beach · city · resort · ski ·
outdoors · roadtrip · cruise · themepark`, and `normaliseTripCharacteristics_` drops
anything outside it, since a characteristic nothing can match is indistinguishable
from a typo.

This is a **different axis from Trip Context**, which is `Anniversary Trip · Business Trip
· Family Trip · Girls Trip · Solo Adventure` — entirely *who you are with and why*.
A beach trip is a beach trip whether it is an anniversary or a family holiday.

Set them from the chips under the trip briefing in the dashboard, or in Chat with
`set_trip_characteristics`. Seeding is a deterministic keyword scan of **the trip
briefing** — the field that already says what the trip is actually for, so *"beach
week with the family"* suggests `beach`. No Claude call: explainable, free, and wrong
only by omission, which is why it is a suggestion and the field stays editable. The
trip *label* is deliberately never scanned — "Florida Trip" does not say beach, and
guessing a trip's character from its name is the move that already failed.

> **A blank Characteristics field is the one real hazard.** It reads exactly like
> "not a beach trip", so every `trait:` lesson silently says *no match* for a reason
> that has nothing to do with the lesson. It is therefore reported rather than
> inferred: the chips say so when empty, `webGeneratePacking_` returns
> `characteristicsMissing` with what the briefing suggests, and `tbTripLessons()`
> prints a note.

`Category` decides who reads it back: **Packing** reaches the packing prompt,
**Dining** and **Activities** reach the recommendations prompt. **Logistics** and
**Other** are captured and visible in chat but injected nowhere — a vague lesson
cannot quietly distort a generator.

In both prompts the block sits **above** the rules, not after them: a lesson exists
because the generic rules already failed once. In recommendations it sits before the
search instruction, so what you rejected shapes the search rather than being applied
to its results. Both lookups are non-fatal — an unreadable Memory Log costs you the
lessons, never the list.

**Lessons do not age out.** `pruneMemoryLog_` deletes rows older than
`memory_log_retention_months` (default 12) and now skips `trip_lesson`. Everything
else in that log records something that happened and has served its purpose a year
on; a lesson is a standing rule, and deleting it on its first birthday would silently
undo the thing it was written for. Retire one by deleting its row.

An unparseable scope is **refused at the door** — `logTripLesson_` returns an error
Chat surfaces, rather than writing a row every reader would ignore. Treating it as
"applies to everything" would push it into every prompt forever.

Check your work with `tbTripLessons()` (set `TB_LESSON_TRIP`), which lists every
lesson, says which would fire for a made-up trip, flags any unparseable scope, and
prints the exact block each prompt would receive. The failure mode is otherwise
silent: a lesson scoped to something your next trip won't match is indistinguishable
from no lesson at all.

### Trip list (`TripList.js`)

A per-trip list on the trip Summary, in two parts: **Before we go** (get a visa, buy an adapter; an optional by-date) and **While we're there** (a chocolate shop, an errand; an optional city). It stays hidden until the first item: an empty trip shows only "+ Trip list" in the Before you go header. Ticked items fold into "Done · n". An item can be given a day and time (it moves to the Agenda), added to packing as "to buy", edited or deleted. Both dashboards share the card.

Stored once on the **Trip List** tab, and shown in only these other places:
- **Your Tasks**: a before item *you* add with a by-date becomes a Task due that day. Ticking either one ticks the other; a new by-date moves the due date; deleting the item removes its open Task. A Task you delete by hand is not made again. `tripListSync_` (nightly) catches anything ticked elsewhere.
- **Victoria's lite Today** (Needs you): her own dated items, from 3 days before, tickable there. Never in your Tasks.
- **Pre-trip brief** (flag and 48-hour email): "Still on the trip list".
- **Travel-day email**: "On your list in Lisbon" on days you're in that city (worked out from the day's places); items with no city on the first day only.
- **Chat**: "add chocolate shop to the Lisbon trip list", "put get visa on the trip list by March 1". Works with AI off.
- **Discover**: "+ List" saves a suggestion as a stop, with its city and link.

No flags, no alerts of its own, nothing after the trip.

### Pre-trip Briefing

48 hours before departure (configurable via `pretrip_briefing_hours`), VERA generates a High-urgency flag containing: destination weather, all flight legs with confirmation numbers, full itinerary overview, cancellation deadlines, and packing list completion percentage. Fires exactly once per trip via the flag key deduplication system.

### Travel-Day Briefing — where flight times come from

The day-of email reads its itinerary from **`webGetItinerary_`**, the same
function the dashboard's Active Travel Card uses, called with no second argument
so its per-event timezone pass runs. That pass formats each departure in the
event's own `start/timeZone` and each arrival in its `end/timeZone`, which is the
only reason the card has always shown the right clock.

The briefing used to run its own `CalendarApp` pull, format both ends in the
script zone, and write `dep_scheduled` / `arr_scheduled` as `.toISOString()` —
**UTC instants** — into metadata that the Claude prompt then labelled "local to
the origin/destination airport". It also scraped the destination IATA code from
the event **title only**, so `Flight to Washington (UA 1370)` yielded nothing.
Handed a UTC instant under a false label and no destination, Claude converted the
departure correctly and echoed the raw UTC clock for the arrival: a real email
showed `6:47 PM (TPA) → 1:03 AM (unknown)` for the flight its own schedule
section, four lines below, printed correctly as `18:47 – 21:03`.

**Measured, not generated.** `USEFUL TO KNOW` fields that are facts are computed
server-side and overwrite the model's answer unconditionally after the call:

| Field | Source |
|---|---|
| `dep_local`, `arr_local` | `webGetItinerary_`'s per-zone times, formatted 12-hour |
| `origin_code`, `dest_code` | the itinerary row — description **and** title |
| `tz_offset_hours`, `tz_offset_label` | the two IANA zones, evaluated **on the flight date** so August gets DST and January does not |
| `distance_miles`, `haul_category` | haversine over Open-Meteo geocoder coordinates (keyless, cached 6h) |
| `daynight_pct_day` | still the model's estimate — clamped 0–100 |

Zones come from the calendar where it supplies them and from the geocoded city
otherwise; the calendar's are exact, so they win. City centroids carry a 10–40 km
error, irrelevant at the rounding the email prints.

**Nothing prints a number whose input was unknown.** `tz_offset_hours` stays
`null` rather than becoming `0`, and every renderer gates on it. The dashboard's
recovery card shows an explicit *"timezone shift unknown"* state — previously the
`|| 0` coercion set its recovery window to zero days and the panel silently
disappeared on every day after a flight. A known departure time also survives an
unknown arrival: the times row is an OR, not an AND, and names the missing half.

### Lounge Access — five gates, and why it was silently empty

The travel-day email's `LOUNGE ACCESS` section **never rendered, on any email ever
sent.** An orphaned paragraph of `buildTravelDayPlainText_` had been spliced into
`getLoungePerkPrograms_`'s body, referencing `narrativeData` and `lines` — neither
in scope. Every call threw `ReferenceError`, the function's own catch returned
`[]`, and the section vanished. Nothing logged.

That was gate 1 of five. Each one now names itself in the execution log:

| Gate | Requires |
|---|---|
| 1 | `getLoungePerkPrograms_` returns without throwing |
| 2 | a `Card Perks` row whose **Perk** text names a lounge program |
| 3 | an IATA code from `metadata.origin`/`dest`, or a bare 3-letter code in **Location** |
| 4 | Claude names a lounge it is confident about |
| 5 | the reply fits the token budget and parses |

**Gate 2 is the one to check first.** `populateCreditCardHub_` seeds exactly one
matching perk (`CP-15, AMEX Platinum, Priority Pass`) and **aborts entirely if the
Credit Cards tab already has a data row**, so a sheet whose cards were entered by
hand never got it. This is a sheet fix, not a code fix.

**Programs recognised** — one ordered table, so matching and labelling cannot
disagree: Centurion Lounge · Priority Pass · Capital One Lounge · Delta Sky Club ·
United Club · Admirals Club · Escape Lounge · Plaza Premium · Global Lounge
Collection. Anything else containing "lounge" or "airport club" keeps its own perk
name rather than being dropped. A perk naming two programs yields **both** — the
old first-match cascade reported one. Airline clubs were previously invisible:
`Delta Sky Club` contains no "lounge" substring, so a row for it was discarded in
silence.

**It never shows an empty section.** When gates 1–3 pass but no lounge can be
named, the email lists the programs actually held plus today's airports and says
to check the program's app. An empty section is indistinguishable from the bug
above, which is precisely why it went unnoticed for so long.

**Lounge names are grounded in search, not recalled.** They used to come purely from
the model, and it invented them: a "Centurion Lounge Chicago O'Hare" at an airport
that has never had one, and the same at IAD. The prompt already said *"only include
lounges you are CONFIDENT exist — do not guess"*, and it guessed anyway, so that
paragraph is gone; stronger wording was never going to be the fix.

`searchLoungeCandidates_` runs a general `<CODE> airport lounges list` query per
airport — the shape that surfaces pages actually enumerating lounges — then one per
programme, phrased so a name already containing the word does not produce
`Centurion Lounge lounge DCA airport`. General queries go first so a capped run keeps
the informative ones; 12 queries max, cached 24h. The prompt then asks the model to
pick from those results rather than to remember. The guard that actually holds the line is deterministic,
in `validateLounges_`:

**Two ways in, and both are needed.** A lounge is kept when it passes the cheap
rejections **and** either:

- **its name appears verbatim** in the snippets retrieved for *its own airport* —
  `loungeNameIsGrounded_`, normalising both sides to lowercase alphanumerics. Free,
  deterministic, and how a proper noun like `The Club DCA` gets through. Per-airport
  on purpose: a real name from one airport must not vouch for a fabrication at
  another; or
- **its (programme, airport) pair verifies** — `verifyLoungeProgramAtAirport_` runs
  one targeted search and takes a one-word `CONFIRMED` / `NOT_FOUND` / `UNKNOWN`
  verdict, cached 24h. **`UNKNOWN` is not a yes.**

The second path exists because the first had a false negative: `The Centurion Lounge
at Ronald Reagan Washington National Airport` is real, but it is a *description*, not
a string any snippet contains — and it was being rejected by an arbitrary 60-character
cap before grounding even ran. The cap is now 100 and runs *after* grounding.

Equally, the pair check cannot replace the string check. `Centurion Lounge` appears in
ORD's results too, inside a list of cities that does not include Chicago — so no
substring test can separate *"there is one here"* from *"they exist, elsewhere"*, and
no model verdict alone should be the only guard. Keeping both is the point.
- A name containing a parenthetical or a hedge is **not a name** — the real run
  produced `"The Salon at O'Hare (United Polaris Lounge excluded; check current
  PP-participating lounges)"`.
- `hours`, `guest_limit` and `access_window` that say *"Varies by lounge"* or
  *"check the app"* are **nulled, not printed**.
- The airport and programme must be ones we asked about; the card always comes from
  the Card Perks tab, never the model.
- **The tip is cleared whenever anything was dropped.** It is written against the
  pre-validation list, so it once recommended the very Centurion Lounge that had just
  been removed — the same invention returning through a different field.

Every drop is logged with its reason, and `tbLoungeAccess()` prints them.

**Without `VERA_SEARCH_API_KEY` there are no names at all.** No candidates means no
model call — the section shows the programmes you hold and the airports in play, and
stops. The failure mode is silence, never fiction. The caveat line stays even when
names verify: a search snippet is not an official feed, and hours move.

**`tbLoungeAccess()`** walks the gates in order and stops at the first failure,
printing every `Card Perks` row with its matched program or why it missed, the
airports found and the row each came from, and Claude's raw reply before parsing
— the only way to tell gate 4 from gate 5. Set `TB_AIRPORTS = 'TPA,IAD'` to run it
on a day with no trip.

### Flight Status Monitor

`checkFlightStatuses_()` runs every 15 minutes. It scans the Itinerary tab for flight rows with a flight number, plus Google Calendar for events matching the airline-code + number pattern. From 6 hours before a flight's departure until it leaves, it queries the AviationStack API. Results are stored in the Itinerary sheet metadata column (JSON) and in Script Properties (`FLIGHT_STATUS_CACHE`). The dashboard merges both sources via `?action=flight_statuses&tripKey=...`.

Spacing per flight: 1–6h before departure → every 60 minutes; under 1h → every 15 minutes (`flight_status_poll_minutes` can only space them further). A 429 rate-limit response triggers a 2-hour backoff (or a 30-day backoff if the monthly quota is exhausted).

**Staying inside the plan.** Every call to AviationStack counts against the plan's month (the free plan is 100), including the empty answers it gives for a flight it has no data for yet. The System Log showed what used to happen: an empty or failed answer wasn't written down, so the 15-minute trigger asked again every run, all day (96 lookups on Oct 21, all empty), and a refresh from the dashboard skipped the spacing and the quota pause. Now:
- **Every try is remembered.** An Itinerary row keeps `flight_attempt_at` in its Metadata; a calendar flight keeps `attemptAt` in `FLIGHT_STATUS_CACHE`. The spacing above counts from the last try, good answer or not, so a flight costs at most about 10 lookups on its travel day.
- **↺ and the dashboard's own fill-in** wait during a backoff, and skip a flight tried in the last 10 minutes. The ↺ line says why ("Checked a few minutes ago", "paused until …", "this month's lookups are used").
- **A monthly count.** Each real call is counted in the `AVIATIONSTACK_USED` Script Property (`yyyy-MM:n`; a new month starts at 0). At the budget, `flight_status_monthly_budget` (default 100, on Feature Flags › Flight status checks), nothing more is asked until the 1st. The System Log says so at 80% and at 100%, and the Flight status row shows "Lookups this month: N of 100".
- `debugFlightStatusScan` tests one flight, with no second raw call.

### Post-trip Capture

1 day after a trip ends, VERA fires a prompt flag. Responding via chat triggers a structured 5-question debrief: restaurants worth revisiting, trip highlights, things to skip next time, Victoria's highlights, and whether to go back. The chat backend auto-logs interests, countries visited, and bucket list updates.

### Email Parser

`runEmailScan_()` (every 30 minutes, gated by `email_parser_enabled=true`) searches Gmail for travel confirmation emails using a broad query covering flights, hotels, reservations, e-tickets, and check-in confirmations. Emails are batched and sent to Claude for confidence scoring. Emails scoring above 0.85 are auto-processed into itinerary rows; those scoring 0.60–0.85 are held pending manual review with a flag; those below 0.60 are silently discarded. All processed emails are recorded in the `Processed Emails` tab for deduplication.

### Calendar Title Prefix

Trips in Google Calendar should use the prefix `TRIP:` in the event title. VERA's itinerary tab uses a `Trip Key` format of `YYYY-MM-DD|Trip Label` (the departure date + a descriptive label).

---

## Finance Module

### Transactions Sheet

Financial transaction data lives in a **separate** Google Sheet (not a tab in Life OS), identified by the Config row `transactions_sheet_id`. Data format matches the Empower CSV export: Date, Account, Description, Category, Tags, Amount. This separation keeps sensitive financial data isolated from the main Life OS sheet.

### The budget tracker: Household Split (`Budget.js`)

The budget tracker is read via the Config row `sat_sheet_id`. VERA reads its **Household Split** tab, by label, never by cell position; the old `Tracker` tab is retired and nothing reads it. The tab has six numbered sections, and the shared engine (`budgetModel_` / `budgetCompute_` / `budgetMatch_`, word for word in `Budget.js`, `docs/app.js` and `docs/dashboard-lite.html`) works every figure out from its inputs:

1. **Paychecks**: one paycheck per person (pay cadence, gross, pre- and after-tax deductions, taxes, net deposit, paychecks a year and in a regular month). Each line counts × paychecks in a regular month. A deduction marked **Shared cost? Yes** (medical, vision) is a shared cost taken from that person's pay: it joins the shared costs and is taken off that person's Joint transfer.
2. **Bills**: only what's paid from take-home, each with Monthly, Type (Fixed / Variable / Nice to have), For (Shared or a person), Paid by (Joint or a person), Actual or set-aside, and Category.
3. **Split**: the first person's share of shared costs, and the shared and personal savings.
4–6. **Summary, Emergency fund, Bonuses**: the sheet's own figures, which `budgetMatch_` checks VERA's against (within 5¢).

The figures: share = shared costs × split; → Joint Checking = share − the shared costs on that person's own card or pay; take-home = net deposit × paychecks in a regular month; left over = take-home − Joint − shared savings − shared bills on own card − personal bills − personal savings; settle-up = what the first person covers of the second's share; set-asides = the bills kept as set-aside, by who pays them; required = shared fixed + variable (× 3, 6 and 9 for the emergency fund). A line's category is Config `budget_category:<line>`, else the sheet's Category, else the rules in `BG_CATS`. Groceries, Costco and cleaning are spending budgets, not bills (`BG_SPEND_RX`).

**Writing back.** VERA writes only input cells, owner only, through two POST routes. Every change is found by label in the sheet as it is at that moment, checked before any is written, and refused if the cell holds a formula ("worked out by the sheet"). Each write is logged to the System Log.

| Route | Body | What it does |
|---|---|---|
| `budget_write` | `{ edits: [{ key, field, value }] }` | Writes input cells: `<person>.gross / net / cadence / perYear / perMonth / psave / ssave`, `split`, a deduction or shared-from-pay key (per paycheck), or a bill key with `field` amount / name / type / forWho / paidBy / keptAs / category. Taxes are refused (change the net deposit). |
| `budget_add_bill` | `{ name, amount, type, forWho, paidBy, keptAs, category }` | Adds a bill in the first empty row of the bills list, or a new row after the last bill, so the sheet's Total bills takes it in. A duplicate (same name and For) is refused. |

**The HSA plan.** Config `hsa_annual_<year>` holds what you plan for a year. The sheet's HSA/FSA line stays the figure used; when a year's plan differs, Budget's Checks offers **Put $X a paycheck in the sheet** (plan ÷ paychecks a year).

**Other readers.** Bills & cashflow, Accounts, the bill reminders, the morning email, Chat, Claude's nightly context (`getSATSummaries_`: each person's take-home, Joint transfer, personal bills and left over, and the household totals) and the Finance overview (`budget_tracker`, the same figures in its old shape) all read Household Split through this engine. `update_tracker_entry` is retired.

Tested by `test_budget.js` and `test_budget_ui.js` (with `ctl_budget.js`), on an invented Household Split (`budget_fixture.js`).

### Finance Overview Dashboard (`Finance.js`)

The Finance tab in the dashboard shows: net income vs. spend (from the budget tracker’s Household Split tab, Config `sat_sheet_id`), spending by category from the Transactions sheet (Config `transactions_sheet_id`), cashflow timeline, and bill status. Transaction data uses the Empower CSV export format. Categories can be configured for exclusion via `finance_skip_categories` in the Config tab.

### Notifications: one home per kind (`Notify.js`, #250)

Every kind in `NOTIF_REGISTRY` (Code.js) has one home, chosen in **System › Settings › Notifications**. The kinds are grouped by category, with **Act now** between Travel and Routines. Each row has:

- **Where:** Slack, Morning email, or Off (`notif_<key>_delivery`). A check-in, which expects a reply, is Slack or Off. A long read (weekly trends, monthly review, the weekend memo) is Email or Off.
- **Slack channel**, when it goes to Slack (`notif_<key>_channel`): #vera-notifications, #vera-chat, #vera-act-now, #vera-logs, or any other channel by name.
- **While away:** Send, Hold, or Send if due.

The old `notif_<key>_enabled = FALSE` still means Off.

**One home.**
- **Morning email by default:** Medium and Low flags, vehicles, contracts, coupons, home service, travel documents, certifications, the PTO plan, the quarterly check-in, goals and growth, Daily Discovery, and USPS.
- **Pushed:** a bill due, a High flag, packing, the pre-trip and travel-day briefings, leaving home, cycle reminders, and movement.
- **#vera-chat:** the morning check-in and the evening check-in.
- **Email:** the weekend memo. It goes Wednesday at `weekend_planner_hour` with no Slack ping.

**Fewer pings (`notifGate_`).** Before a push goes out:
- a Morning email kind waits for tomorrow's email;
- so does a push during **quiet hours** (`notif_quiet_start`–`notif_quiet_end`, 21:00–07:00) or past the **daily cap** (`notif_daily_cap`, 6). Travel, leaving home and Act now are exempt, and check-ins don't count against the cap;
- Away mode holds what it holds.

The morning email shows what waited under **📨 Held for this email**, and clears it once the email is sent. The per-nudge "Reminder sent" lines are gone from #vera-logs; only failures are logged. The nightly tail posts one line instead, e.g. "Yesterday: 5 pushes · 2 check-ins · 3 held for the morning email".

**Movement** replaces the desk break, water break and free-calendar-block nudges. VERA can't see work meetings, so it runs on a schedule:
- at `movement_times` (10:30, 13:30, 15:30), inside `work_hours` (9:00–17:00);
- at most `movement_daily_cap` (3) a day;
- workdays only, never on a holiday, a PTO day (read once a day) or while away.

**Check-in times, to the minute:**
- `morning_checkin_time` (06:30), and `morning_checkin_weekend_time` (08:30) on weekends;
- `evening_checkin_time` (20:00).

They ride on the 15-minute flight-status trigger (`checkinTick_`), with hourlyCheck as a backstop. The old `wellness_checkin_hour` and `mobility_reminder_hour` are still read when the new rows are blank.

**What the check-ins and the movement nudge look like** (as in `docs/mockups/notifications.html`; rebuilt Nov 19, since #250 had moved them but kept the old messages):
- **Morning, #vera-chat:** "☀️ Morning. How are you starting the day?" with three labelled rows: **Slept** ≤5 h · 6 · 7 · 8 · 9 h+ (only when no watch gave it), **Energy** 1–5, **Mood** 😞 😐 🙂 😄 (logged as 1, 3, 4, 5). A tap turns that row into "✅ Mood 🙂".
- **Evening, #vera-chat:** "🌙 Evening check-in · Did you move today? You logged N movement breaks." with **🏋️ Gym · 🚶 Walk · 🧘 Stretch · Not today**, and a line for tomorrow's first event (your personal calendars, `lgEvents_`) and any bill due today or tomorrow that isn't paid. It replaces the gym check-in and the evening mobility nudge. A tap logs to Health › Fitness and answers with the week so far ("✅ Logged: gym. That's 2 of 4 this week."): **Gym** marks today's planned workout as went (or adds one), **Walk** / **Stretch** add one, **Not today** marks today's planned workout as skipped. Only today's rows are touched; the old Yes button marked whichever session was last left open. Buttons on older messages still work.
  - **Or type it** (`eveningTypedAnswer_`, GymTracker.js, checked in chat before the AI): after tonight's check-in has gone out, a short reply like "Gym, 45 min legs", "walked 30 minutes", "stretch 10 min hamstrings" or "45 min, legs" (details for the workout you just tapped) is logged with its minutes and note, and VERA answers "Logged: gym, 45 min, legs. That's 3 of 4 this week." "Not today", "skipped" or "no workout today" count as a no. A bare "no", a question, or a sentence that only mentions the gym further on goes to chat as usual.
- **Movement, #vera-notifications:** "🚶 5-minute reset · Stand, walk a lap, refill your water. Next one around 1:30." with **Done** and **Skip**, and "Movement · 1 of 3 today". Either tap pushes the next one at least 2 hours out (a slot inside that window is passed over), and Done counts toward the evening's "movement breaks".

**The morning email** (`MorningEmail.js`, as in the mockup). Subject "☀️ Tuesday, Nov 17: 2 things need you today". Under the masthead and the weather strip (both as before):
- **Needs you today:** High flags and anything due or overdue today (a flag's Due date, a bill, a coupon ending, overdue tasks, tasks due today, Google Tasks), each with a High / Due / Overdue chip and its area.
- **Your Day, Sequenced** (unchanged), or a plain 📆 Today list when the day plan is off.
- **This week:** the next 7 days, soonest first: bills, packing for a trip, coupons, home maintenance and warranties, guests, and flags due that week.
- **Held overnight:** pushes that waited for quiet hours or the daily limit, with why and when (held items now remember why, `notifHold_(key, text, why)`).
- **Also:** what lives in the email (mail, Discovery, …) and "N more flags on the Flags screen".
- The **Open Needs you in VERA** button and the closing line.

It now goes on a morning with no open flags too, whenever any section has something; it's skipped only when every section is empty (`meIsEmpty_`). The card is 100% wide up to 600 px, so it fits a phone. The capacity line and the High / Medium / Low counts are gone.

**Work busy times** (optional, Settings › Config › Calendars, `work_busy_ics`, shown masked). Paste the free/busy (.ics) link your work calendar publishes (Outlook: Publish calendar, "Can view when I'm busy"). A movement nudge that falls in a meeting waits: the slot isn't spent, and the next hourly run sends it once you're free, until the next slot's time. Timed events, UTC or local times, free or cancelled entries (skipped), daily and weekly repeats (with INTERVAL, BYDAY, UNTIL, EXDATE) and moved occurrences are understood; it's read at most every 30 minutes, and a link that fails is ignored.

**Remind me at …** on #vera-act-now posts (VERA's decisions, HAILEY, TESS, WILLA, ARIA's Book now and price drops): about 3 hours on, on the hour; an hour before the post's deadline when that's sooner; never after 9 PM; no button when there's no sensible time. The tap replaces the button with "⏰ I'll remind you at 11:00 AM." and the 15-minute tick posts "⏰ Reminder: …" in the same channel then (`NOTIF_REMIND`, at most 30 waiting).

**Sleep.** Google Fit is removed: the call, and the `fitness.*` scopes. The morning check-in asks for hours slept with one tap (≤5 h · 6 · 7 · 8 · 9 h+), logged as `sleep_hours`, manual. A watch can fill it in later.

**#vera-act-now** is for a decision with a clock on it.
- **ARIA's Book now.**
- **VERA's own decision deadlines:** a return window, a card perk or a contract notice date ending within 2 days, from the Flags tab's Due column. Each is posted once, with ✓ Done and Later buttons.

Each assistant has a daily cap (`act_now_cap_aria`, `act_now_cap_vera`, 3 by default). Past the cap, an item waits for the morning email.

**HAILEY and TESS** are read from their own sheets, read only.
- **HAILEY (Listings):** a listing first seen today and **Under** its cost ceiling, or a **price cut made today** (from its Notes) on a home that isn't gone. The sheet has no score column, so the ceiling is the bar.
- **TESS (Tracker):** a **New** match found today scoring at least `act_now_tess_min_score` (85).

Each posts once, with an **Open** link. "Pass" stays in the assistant's own tools, since VERA never writes their sheets. Their caps are `act_now_cap_hailey` and `act_now_cap_tess`.

**Follow-ups and WILLA** come from the same sheets, also read only. Each has its own row in Settings › Notifications › Act now.
- **HAILEY Home Off the Market** (`hailey_follow_up`): a home went **Gone** today (from its Notes), if it was under your ceiling or VERA had already posted it.
- **TESS Application Update** (`tess_follow_up`):
  - a job you **Saved** closes within 3 days (from its Notes: "closes …", "deadline …", "apply by …");
  - or a job's status moves past New / Saved / Passed (Applied, Interview, Offer…).

  VERA remembers the last status of each Saved-or-later job, and its first run only records them.
- **WILLA Money Decision** (`act_now_willa`, cap `act_now_cap_willa`, 2):
  - a **CD** maturing within 7 days, once per term;
  - on the 1st–3rd of a month, one post with that month's **Plan items**: the total, each item, and how many can wait.

What act-now has posted, and TESS's statuses, live in their own state bundle (`ACTNOW`), with long links kept as short stand-ins. A Script Property holds at most 9 KB, and the old list inside NOTIF could have outgrown it.

**Agent down, per agent.** The nightly agent check's "🤖 Agent health" lines (late, failed, back on time) now follow each agent's own row: ARIA Down, TESS Down, HAILEY Down (System Health, #vera-logs by default).
- **Off** sends nothing, but the flag still shows on the dashboard.
- **Morning email** waits for the email.
- **Slack** goes to whichever channel you pick.

A Notifications page left open across a release can list a kind the new server no longer has. Changing such a kind used to show "unknown key". The page now reloads the list instead, and asks you to make the change again.

### Settings › Feature Flags, Config and Feature map (#254)

These are three subtabs of **System › Settings**, next to Notifications, Trip emails and People & access. One list on the server (`FEATURES_` in `Features.js`, 50 features) drives all three. Only the owner can see or change Settings: the Config and Notifications routes refuse anyone else's sign-in.

**Feature Flags.** Each feature is a real switch. It writes the Config row `<key>_enabled` (a missing row means on), and there's Undo. Group the list **by area** (Travel, Health, Home & food, Money, People & gifts, Work & career, Daily life, Assistants, System) or **by kind** (Screens, Emails & briefings, Background checks, Assistants, Housekeeping). There's a search, and filters for On / Off / Paused / Has settings / Victoria sees.

Each row shows:
- what the feature touches;
- who sees it (shown only, not changed here);
- when it last ran: from its nightly or morning steps (the `STEPS` state bundle) and its scheduled jobs' heartbeats.

**Off means off everywhere**, from that one list:
- **Steps:** `nightlyStep_` skips the feature's nightly and morning steps, and the run summary says "… is off in Feature Flags".
- **Notifications:** `notifDeliveryFrom_` answers Off for its notifications. Their Settings › Notifications rows say why, and come back as they were when the feature is turned on.
- **Scheduled jobs:** flight status, the USPS scan and the HOA watch return early. A flight refresh you ask for still runs. So do ARIA's sync, Away mode, the gym evening check and the Run Log.
- **Screens:** `/status` lists the screens to hide (`hiddenScreens`), and the dashboard leaves them out (`veraCan_`). Today that's Career, PTO planner, Fitness, Morning Routine, Family wish lists and Notes, including the Jot tile and Home's notes card.

Turning off a bigger feature asks first, listing exactly what stops. Risky ones (Run log, Agent health, Flight status, Memory log, Notes) warn in red.

Two more states:
- **Blocked:** a feature that needs another (Gym check-ins needs Fitness; Sleep tips needs the Travel Day email) shows "Off · needs …" while that one is off. It keeps its own switch and comes back with it.
- **Off until a date:** writes `<key>_enabled = FALSE` plus `<key>_paused_until`, so code that reads the switch directly sees it off. The hourly check turns it back on when the date comes.

**A feature's own settings** (cadence, thresholds, caps) are on its row under ⚙, saved through `set_feature_setting`, with each value checked by type.

Some moved there from Config:
- `pretrip_briefing_hours`, `posttrip_capture_delay_days`, `flight_status_poll_minutes`;
- the Fitness target and slow-week day, `movement_times` and the check-in times;
- the act-now caps, the TESS bar and ARIA's minimum saving;
- the weekend planner hour, and others.

Some are new:
- `posttrip_recap_delay_days`: when the recap email goes (default: a day after the nudge);
- `gym_checkin_hours`: when the evening gym check runs (default `18-23`);
- `run_log_keep_days`: how long the Run Log keeps rows (default 30).

**Every schedule is a setting.** Anything that runs on a cadence or at a set day or time has a picker on its feature's row, and the row says when it runs ("🗓 Wednesdays at 8 am"):
- the weekend memo (day and hour), the goal check-in, the chores reset, the email tidy-up (frequency and day);
- the monthly review and PTO snapshot, card perks, the health insight, the PTO accrual day (day of the month, 1st–28th);
- the wish-list wrap-up and the last day of gift flags; the fitness slow-week day; the weekly memory snapshot;
- the nightly run's hour (it continues itself in parts until done), the morning email, the USPS scan hour, the HOA scan's day and hour, and how often the email and flight checks run (5, 10, 15 or 30 minutes).

The nightly run and the morning email are **always on**: they have no switch, only their time. Saving a time that a trigger owns rebuilds just that trigger (`rebuildTrigger_`, using the same `veraTriggerSpecs_` as `setupTriggers`), so the change takes effect without running anything in the editor. The rest are read by the hourly or nightly checks, so they take effect at once. A blank or bad value keeps the old default.

**Config.** The settings that belong to no single feature, grouped: Linked files, Calendars, Slack & email, Places & home, Time off, Words VERA looks for, General, and Everything else: any row nothing else owns, editable as it is, grouped under the Config tab's own section headings (Assistants, Gifts & Wish Lists, PTO: Ahmed, Travel, Pacing, Reminders & Wellness, and so on). Rows above any heading go under Other. Every field is editable in the page. Each kind of setting has an editor that fits it:
- **Linked files:** cards with the file's name, whether VERA can open it (`config_files`), Open and Change.
- **Slack channels:** cards with Send a test (`config_slack_test`).
- **Calendars:** one grid, calendars down the side and roles across: Skip, Free time, Victoria's, Life, Bills, Weekend. Skip greys out the rest of the row. You can add a calendar VERA can see (`config_calendars`), take one out of every list, and name it (`calendar_label:*`).
- **Keyword lists:** chips.
- **Airport times:** a small table.
- **PTO:** both of you side by side.

IDs and email addresses stay masked until you tap Show.

Each entry lists:
- **Used by** (features, linking to Feature Flags), **Needs** and **Needed by**;
- an **Unused right now** badge when every feature that uses it is off;
- a **Config line** fold with the raw row(s).

"Need a look" collects placeholders left in (such as `PASTE_…`) and files VERA can't open. Rows VERA no longer reads (the old desk / water break and calendar-opportunity notification rows, `travel_companions`) aren't listed. `purgeRetiredConfig_`, a nightly housekeeping step, deletes them.

**Feature map.** A drawn graph in three columns:
- **Reads from:** Config entries, plus outside sources (agent sheets, Gmail, the HOA site, flight data, the Trips tabs);
- **Features:** grouped by area;
- **Where you see it:** dashboard screens, the morning email, other emails, each Slack channel, Flags, Google Calendar, VERA's sheets.

"Needs" links are dashed red, and features that are off are dashed with faded paths. Tap a box to light up its paths:
- for a feature, a panel lists Reads from / Needs / Needed by / Shows up in;
- for a setting or source, it lists every feature that would lose it if it broke.

Area chips narrow the map, and each box sits level with what it connects to.

**ARIA's price drop after booking.** ARIA used to stop pricing a trip once it was booked.

What VERA does:
- On each booked trip's row in VERA's ARIA Requests tab, VERA writes:
  - **Paid Per Person**: the trip's Flights **Actual** in the Trip Budget ÷ travelers, in whole dollars;
  - **Reprice Until**: the depart date.
- It reads Fare Log rows with **Role = `rebook`**, from today or yesterday.
- It posts "Price drop after booking" when one is lower than what was paid by at least `aria_rebook_min_saving` ($50 a person). The post shows the saving each and in total, the route, an Open link, and a reminder to check the airline's change rules. It posts once per new low, never after the trip leaves, and counts against ARIA's act-now cap.

What ARIA does: its task prices those trips once a day (step 4c, also kept in `docs/guides/aria-rebook-check.md`).

**Changing a watch ARIA already runs.** A Watching trip's card (on the ARIA tab, and the trip Summary's FLIGHTS · ARIA box) has **✎ Change**. It opens the watch form filled from what ARIA watches now: airports, travelers, ceiling, flex days, airlines and premium. **Save changes** posts `aria_request_watch` with `edit: true` and only the fields that moved; the server keeps the rest.
- The request keeps its Request ID, Ref and Created.
- A new **Changes** column says what moved, dated: "2026-11-21: Ceiling Per Person 360→300; Flex Days 1→2". A change that changes nothing writes nothing.
- The card shows "Changes sent …" until ARIA's next run.

What ARIA does with it: its task (rule 1e, also kept in `docs/guides/aria-request-changes.md`) overwrites exactly the fields Changes names, even ones typed in the Watchlist, notes "Changed from VERA DATE", and prices the trip again on that run.

**Cheapest vs your airline.** A watched trip's card on the ARIA tab compares two cards, side by side on a computer and stacked on a phone. Both come from the latest day in the Fare Log, and both count only fares that include a carry-on: a fare whose flags say basic, bags extra or no carry-on is left out, unless a flag says the carry-on is included.
- **Cheapest with a carry-on:** up to three airlines, cheapest first, one fare each, flipped with ‹ ›.
- **Your airline:** the best fare on the first preferred tier of `aria_airline_pref` (e.g. United), with "+$X pp vs this cheap option".

ARIA's task writes "carry-on included" or "no carry-on" in each fare's Flags, and logs the cheapest fare with a carry-on too. When nothing is cheaper than your airline, the card keeps its one-line pick instead.

**Stopping a watch.** Every watched trip has **Stop watching**, both on its ARIA page card (beside ✎ Change) and in the trip's FLIGHTS · ARIA box, including a trip ARIA started watching on its own. It asks each time:
- **⏸ Pause:** back to Draft, and you can watch again any time. VERA writes the request as Withdrawn, and a paused Draft isn't listed under "Still drafts".
- **✕ Drop it:** the request is Dropped, and ARIA moves the trip under Show dropped, with no reminders.

`aria_request_withdraw` takes `how: pause | drop`. With no request to stop (ARIA's own watch), it writes one from the trip's ID, key, label and dates. Watching again turns the same request back to Active. Trips that have already ended (their latest return is before today) aren't shown on the ARIA page at all, booked or not. **Needs a look** names its sections in small gold capitals with a rule under them, so they stand apart from the trip names.

**Not built yet:** the VERA app push (Firebase).

### Notes (`Notes.js`, `NotesTab`, `LinkedNotes`, #252)

Private quick capture. Notes live in a Google Doc (Config `notes_doc_id`, then run `setupNotesDoc()` once). The Doc's table gains **Share, Vault, Hide Label, Back On, Picture, Link, Updated** after Category, the first time they're written. Older rows simply have fewer cells.

- **Yours alone.** Every notes route is owner-only (`peopleOwnerOnly_`), not just hidden in the menu. Linked notes don't load for anyone else.
- **Private by default.** VERA reads a note only when it's marked **✨ Let VERA use**: chat gets those (`ntForVera_`, Chat.js) and nothing else. **Pin** only changes the order on the page. Nothing typed into Notes goes to Memory. **"note: …"** in chat saves a private note without calling the AI, and so does a Quick capture line that starts with "note:" or carries a #tag.
- **Just tags.** `#words` are tags. A tag can be suggested from the words by simple rules, never by AI (`ntSuggestTag_`). A note's colour comes from its first tag. An older note's category shows as a tag.
- **Jot a note**, on Home between Log a grocery run and Away, and **＋ Note** on the screen:
  - one box, with ✨ and 🔒 switches;
  - **"remind me…"** or **"add a task…"** makes a Task (today and tomorrow are understood), and **"buy…"** adds to Shopping, on the General list if there is one. Nothing else routes (`ntRoute_`);
  - every save shows **Undo** (`note_undo`);
  - a code or password asks "Put it in the Vault?";
  - a one-line fact like "Shoe 8.5" offers to replace an older "Shoe 8".
- **The screen:**
  - search, where every word must match, with matches highlighted; Home has the same search, and **/** jumps to it;
  - filters for ✨ and 🔒, then tag chips with counts;
  - Back today, Pinned, then the rest;
  - cards on a computer, a list on a phone. A card shows 4 lines (2 on a phone); a tap opens the whole note.
- **In a note:**
  - checklist lines (`- [ ] tape`) tick;
  - ✎ Edit, Pin, ✨, and Move to / out of the Vault;
  - **🖼 Attach a picture**, saved to a **VERA Notes** folder in Drive (`note_picture`);
  - **🔗 Show a link preview**, fetched only when you ask (`note_link_preview`);
  - **Bring this back on…** a date. The note then shows in **Back today** on the screen and on Home, and can also make a Task.
- **The Vault, for now, only hides a note on screen:**
  - its text sits in the Doc as usual;
  - its body shows on a tap;
  - VERA never reads it, it never shows on other screens, and it never fetches a preview or takes a picture;
  - search sees only its label, which can be hidden ("Locked note").

  Encrypting it is #253.
- **Tidy tags** is a pop-up: rename or merge a tag (`notes_retag`). It spots look-alikes such as size / sizes, move / moving and one-letter typos.
- **Share to VERA.** The installed full dashboard appears in Android's share menu (`share_target` in the manifest), and the shared text opens as a new note. On iPhone, a Shortcut can open the same address.
- **Related to** (Edit › Also show on) links a note to a person, trip or project: their Gift Ideas card, the trip's Summary, or under the Projects board. A Vault note never shows there.

### Address Book (`AddressBook.js`, `WebApp.js`)

**The People screen (both dashboards: People › 👤 People in Full, Family › Address Book in Lite)** is one shared block, `AbBook`:
- one search across names, cities, addresses, phones, emails and notes;
- three views, remembered on the device: **A–Z** (filed under the name, so "The Alvarez Family" is under A and "Grandma Ruth" under R) with a letter rail to jump, **By group** (the Relationship column; each group folds) and **Rolodex** (cards to flick through);
- filters: ★ Favorites, Recently opened (this device), Needs a check (address never confirmed or over a year old), and one per group;
- **Coming up**: the next birthdays and anniversaries (from Important Dates, matched on a member's full or first name);
- a card per household: the address first (Copy address, Copy mailing label, Map, Still right), each person (call, text, email, copy, edit, remove), their dates, open gift ideas (Full), cards sent or planned, and notes, plus Edit and Delete. On a phone the card slides up over the list; on a computer it sits beside it.

★ is shared by both of you: `address_fav` (POST `{id, on}`) keeps the ids in VERA State (`ADDRESS` › `AB_FAVS`), and `address_book` returns `favorites` and `dates` with the book. Card runs, the household and person forms, and ⚙ Tools (import, id checks) are unchanged.

**Card runs (Dec 2026).** A run (one event, like "Christmas card") is the shared `AbRun` block in both dashboards. This year each household on it is **To write**, **Written** (the card is done, not posted: the Mailings `Written` date on its not-yet-sent row) or **Sent** (sent this year). Each row shows the address with Copy label, ✍ Written, ✓ Sent today and 📅 to mark it sent on another day; Undo puts a sent card back (never deletes it). Tick several for Copy labels, ✍ Written or ✓ Sent today; Copy labels for everything not sent; add one household, or **Add all <group>**.

Set **Everyone should have it by** on the run (saved per run in the address book's `Card Runs` tab: `ID | Event | Receive By | Notes`) and each household gets a **post-by** day, counted back from that date in delivery days, skipping Sundays and federal holidays: 2 within your state, 3 for a bordering state, `card_days_domestic` (Config, default 5) anywhere else in the US or when the state can't be read, `card_days_international` (Config, default 21) abroad, plus 2 when the day falls in December. Your state comes from Config `home_address`. The run shows the earliest post-by day and when US cards can wait until, sorts To write and Written by post-by day, and marks anything past its day.

Routes: `mailing_written` (POST `{householdId, event, written}`: a date, or blank to undo; adds the household as planned if it wasn't on the run), `card_run_save` (POST `{event, receiveBy}`), and `save_mailing` with `sent` for another day; `card_run_start` (POST `{event, receiveBy, from}`: `from` is `''`, `favorites` or `run:<event>`) starts a run. `address_book` returns `runs` and `cardDays` (the days, your home state, each household's zone, the holidays).

**Tools.** Mailings and Card Runs are VERA's own tabs: a column missing from an existing tab (Written) is added at its right-hand edge on first use, nothing moved. Bulk import is unchanged (it only writes Households and People). Check ids also re-issues duplicate Card Runs ids. **Export** (`address_export`) downloads the whole book as a CSV: one row per person in the Import tab's columns (so it can be pasted back), plus Address Confirmed, Favorite and each household's cards; a leading `= + - @` is prefixed with `'` so a spreadsheet won't run it.

The shared list of people we send things to — Christmas cards, birthday cards,
invitations to the children's things. Lives under **People → 👤 People** in the main
dashboard and as its own **📒 Address Book** tab in the mobile one.

**The screen** (main dashboard): the **card runs** sit on top, the current one (most recently sent) first, each with "N of M sent this year"; tap one to open the run. Each household card shows chips for the **city**, **people**, the **last card sent** and, when the address was never confirmed or was confirmed two or more years ago, a **stale-address** chip. Under it, each person's **next date** (📅, opens People › Important Dates) and **open gift ideas** (🎁, opens Gift Ideas), matched on the full or first name. **Bulk import** and **Check ids / Repair** sit under **⚙ Tools**.

**It is a different spreadsheet on purpose.** It is shared with Victoria on its own,
without handing over finances, health and career with it.

**Point VERA at it from the Config tab**, with a row whose key is
`address_book_sheet_id` and whose value is the sheet id. The
old `ADDRESS_BOOK_SHEET_ID` script property is still read until it is moved (the Config
row wins when both are set), so an existing deployment keeps working — but the Config tab is the one that actually
works in practice:

> **The Apps Script property editor lists only the first 50 properties and is
> read-only past that** — *"to manage or view all of your properties, do so
> programmatically using the Properties service."* VERA is well past 50, so a setting
> a human has to type cannot be added there at all. A sheet has no such cap, and
> `wishlist_*` and `victoria_email` already live there.

With neither set the tab shows a setup line and
**records nothing against API health** — an unconfigured feature is not an outage,
and filing one as a fault is how the "SOME DATA IS NOT LIVE" banner lost its
credibility the first time.

**Three tabs.** A card is addressed to a `Household` — one envelope, one address, "and
family". An email or a phone call reaches a person in `People`. And `Mailings` records
what was actually sent: one row per thing posted, `Household ID · Event · Sent ·
Notes`. One flat list would mean either duplicating the address on every member, where
the copies drift apart, or losing the per-person details.

**`Event` is free text** — "Christmas card", "Wedding thank you". The dashboard offers
the values already in use, most recent first, and lets a new one be typed, so inventing
an occasion needs no column, no config and no deploy. Every row is something that
**actually went out**; there is no planned or draft state, so a row never has to be
interpreted, only counted.

> **`Send Card` and `Last Card Sent` were retired when `Mailings` arrived.** They
> tracked exactly one occasion and exactly one date, so a second Christmas card
> overwrote the first and *"did they get one in 2024?"* had no answer. VERA does not
> delete them from a sheet that still has them — it stops reading and writing them, so
> the columns can be removed by hand whenever it suits.

**Bulk entry: the `Import` tab.** One row per person, with the household name
repeated for everyone in the same family; the address only needs filling on one row of
each household (first non-blank wins). Press **Preview** in the dashboard and VERA
fills a `Status` column saying what each row *would* do, writing nothing else; read it,
fix anything, then press **Import**.

- **Rows group by the `Household` column, not by matching addresses.** "12 Elm St" and
  "12 Elm Street" are one house to a person and two to a string comparison, which is
  how one family quietly becomes two.
- A person with no `Household` cell becomes a household of one. A blank row is a
  spacer, not an error — a pasted block usually has a few.
- **Re-running is safe.** Households match on name and people on household + name, so
  a second run reports what is already there rather than duplicating it.
- An existing household is **updated** from the Import row, and **a blank Import cell
  leaves the existing value alone** — unless the row gives an `Address Line 1`, in
  which case it is stating the whole address and its blanks **clear**. "The import is
  the fresher copy" and "a half-filled row wipes a good address" are the same code if
  you are not careful; the street line is what tells them apart.

> Without the second half, a wrong `Address Line 2` was **permanent**. The pre-pass
> refused to overwrite a non-blank address cell — but it had written that cell itself
> on an earlier preview and could not tell its own stale output from something typed
> by hand. With the one-liner consumed on a successful split, re-pasting could not get
> back in either. So: a pasted line now replaces all six parts, empty ones included.
>
> The rule reads **the row**, not where the row came from. Keying it on "this was
> pasted" is the obvious reading and is wrong — the preview consumes the one-liner, so
> by the time Import runs there is no paste left to detect, and the preview would
> promise `Address Line 2 (cleared)` while the import quietly did nothing. Preview and
> Import are one function over one row; the rule has to be too.
- Imported rows are **not deleted**. Every row keeps its Status so you can check the
  result; clear the tab yourself when you are happy.

**🔧 Check ids / Repair**, beside Preview and Import. Every row id must be unique, and
for a while they were not: `newAddressBookId_` was `Date.now()` plus three random
digits, and inside the import's loop `Date.now()` does not change — **a thousand
possible ids per millisecond**. Measured on the real generator, 68 households collide
88.7% of the time and 121 people 99.9%.

> Two households sharing an id is not cosmetic. `membersOf(id)` returns the union, so
> each shows the other's people and a search for one **matches the other**;
> `key={h.id}` collides and React corrupts the list as you type; `findAddressBookRow_`
> returns the first match, so the ✏️ on the second card edits the first; and
> `deleteAddressBookRowsFor_` removes **every** row with that id, so deleting one
> household takes the other's members with it and leaves it standing and empty.

The generator now carries a **sequence number**. More random digits would only have
lengthened the odds; a counter makes a collision within one execution impossible, and
one execution is exactly where the loop lives. `Date.now()` separates executions and a
random tail covers two of them starting in the same millisecond.

Repair is **in place and non-destructive**: in each colliding set the first row keeps
its id and the rest take fresh ones, people are re-linked **from the Import tab by
name**, and anything that cannot be established that way — a person who never came
through the Import tab, a mailing, which carries no name to match on — is **reported
and left exactly as it is**. Nothing is deleted and nothing is guessed. On a healthy
book it says there is nothing to do, so it is safe to press at any time.

> Preview and import are **one function with a flag**, not two implementations. A
> preview that can disagree with the thing it previews is worse than none, because
> being believed is the only way a preview can hurt you.

**Or paste whole addresses into `Full Address`, one per line.** Pasting a multi-line
block into a Sheets cell puts each line in its own row, which is exactly the shape
wanted. VERA splits each one working **from the end** — country, postal code, state —
because that is where the recognisable things are; whatever is left at the front is
the street, cut at a unit keyword (`Apt`, `Suite`, `Unit`, `#`…) so an apartment lands
in `Address Line 2`.

> **It matches vocabularies, not shapes.** The first version split on commas and then
> guessed: a state was "any two letters", a country "anything without digits". Both
> are wrong often enough to matter — `St` is two letters, `Texas` is not — and they
> failed *silently*. `7 Nile Street Zamalek Cairo, Egypt` put the whole line into
> `Address Line 1`, and `Austin, Texas 78701` made the **city** `Texas 78701` and
> pushed Austin into `Address Line 2`.
>
> So there are now four lists: every state by **code and full name** (`Texas` → `TX`),
> countries by alias (`US`, `U.S.`, `United States` → one spelling, or the same list
> groups under two countries), street suffixes, and unit keywords. Knowing the state
> turns it into an **anchor** — the city is what sits before it, the street before
> that — and commas become a hint rather than the only structure.
>
> `Ct` is both Connecticut and Court, and no vocabulary fixes that. **Position** does:
> a state is only read from the end of the tail, and a street's suffix is found by
> scanning back from what remains. Both orderings of `12 Oak Ct … CT 06103` are
> pinned.

**A line it cannot read is left alone and flagged.** If no city, state, postcode or
country can be identified, the address columns stay **blank**, the `Full Address` cell
is **kept** so there is something to retype from, and `Status` says
*⚠ could not read "…" — fill the address columns in by hand*. The household still
imports; it just has no address.

> The old behaviour was to put the unreadable line in `Address Line 1`. That reads as
> a filled-in row with no city and surfaces only when somebody goes to print an
> envelope — **a wrong address is worse than a missing one.** It also means "cleared
> means split" holds in both directions: consumed when it parsed, kept when it did
> not.

**The split happens in the Import tab, on Preview.** The parts are written into that
row's own `Address Line 1` / `City` / `State` / `Postal Code` / `Country` cells and
the `Full Address` cell is **emptied**, so you can correct a misread cell by cell
before anything reaches the address book. Everything downstream then reads an
ordinary typed row — the parse is not a special case in the grouping, the precedence
or the writes, and *"a typed column wins"* stops being a rule that needs writing down:
a non-blank cell is simply never overwritten.

> **The one-liner is consumed**, so a non-blank `Full Address` always means "not split
> yet" — paste again and it splits again. It is not lost on the spot: the line it came
> from goes into that row's `Status` cell, which is where you check the split. It does
> not survive the *next* run's Status, so comparing is something to do when you
> preview, not next week.

> It is still allowed to be approximate **only because you see and can fix its work
> before anything is written**. Earlier it parsed invisibly on the way to `Households`
> and merely *reported* what it had read — by the time a misread was obvious the row
> was already in.

**A row with an address but no household name** is imported named after the address
(`12 Elm St, Austin`), for renaming later, and every row of it says so in `Status`
until it is. It used to hit the blank-row guard — which runs *before* the parse — and
vanish with an empty `Status` and no trace: forty addresses pasted, three names
missed, three silently gone.

> Households group by **name**, so naming one after its street means two different
> addresses on the same street *and* city land in one household, and
> first-non-blank-wins drops the second one's details. Street + city makes that rare;
> beyond that, a group that absorbed more than one distinct address **says so in
> `Status`**, naming it, rather than losing one quietly. Keying those groups by the
> address instead was rejected: that key also decides update-or-insert, so it would
> need a second key just for matching, and getting that wrong breaks "running it twice
> is safe".

> **The preview still writes nothing to `Households`, `People` or `Mailings`.** It
> does fill in the Import tab, which it always did — that is where `Status` goes.

> `Full Address` arrived after the Import tab already existed, and `ensureSheet` only
> writes headers into a *blank* tab — so the column would never have appeared.
> `ensureImportColumns_` appends anything missing at the right-hand edge. It applies
> to `Import` alone, which VERA created and is the only reader of; `Households` and
> `People` stay under the never-disturb rule.

**The card run carries forward from history.** Pick an event and a household is on the
list **if it has a row for that event at all** — send someone a Christmas card once
and they are on the list every year after, with no flag anywhere to keep in step or go
stale.

**A row with a date is sent; a row with a blank `Sent` is planned** — on the list, not
posted yet. The pool offers both: *＋ Add* files the intention, *✓ Sent* files the
fact. Ticking a planned household marks it sent and **takes over that row** rather
than adding a second. Un-ticking puts it **back to planned**, and a *✕* on the row
takes the household off the event entirely, behind a confirm that says it drops the
whole history for that event and not just this year's.

> **Planned is stored as a blank date, not a Status column.** A Status cell can
> disagree with the date — `Planned` sitting next to `2025-11-02` — and in a tab two
> people edit by hand it eventually will. A blank date cannot contradict anything.

> **This reverses the original design**, which said every row was something that
> actually went out so a row would never have to be interpreted. That was wrong the
> first time the feature was used: an event has no storage of its own — the dropdown
> is derived from these rows — so with only sent rows allowed, naming a new event
> saved *nothing* and the name was gone on the next load. There is still no `Events`
> tab; an event becomes real on the first household added to it, and the run says so
> in as many words until then.

**Getting to a run.** People › People has two tabs, **👤 People** and **✉️ Card runs** (`AbNav`, shared by both dashboards). Both keep the **active runs on top**, a card each with sent / written / to write and the post-by day; a run is active while it has an open row (planned or written, not sent), or cards sent this year with households still to go, or was just started with nobody on it. The Card runs tab lists the earlier runs below, folded away. Inside a run, **‹ Card runs** and **‹ People** go back.

**Starting a run.** **＋ Card run** (on the Card runs tab) takes a name, an optional receive-by date and who it starts with: nobody (the run opens with the add-someone pool showing), your ★ favorites, or everyone on an earlier run. One call, `card_run_start`, saves the Card Runs row and a planned row for each of those households, so a run exists before anyone is on it; the book names it from Card Runs until it has mailings. A name already in use is refused.

`ensureAddressBookTabs_` adds any of those tabs that are missing and **touches
nothing else in that document** — it reuses `ensureSheet`, which only writes headers
into a blank sheet, so whatever you already built in there is left exactly as it was.

> **There is no Birthday column, deliberately.** The `Important Dates` tab already
> stores birthdays, flags them ahead of time and writes them to the shared calendar.
> A second birthday list would be a second thing to keep right, and the one that is
> already wired up would win.

**Reads are header-driven.** Two people edit this sheet by hand, so a column *will*
get inserted in the middle of it; reading by position would shift every field by one
from that moment on and the first sign would be an address in the Notes column. A
write targets the header too, so a column you add yourself is never eaten.

**Writes are POST with a JSON body, not GET.** `makeUrl` in the dashboards drops
falsy values rather than sending them, so a cleared Address Line 2 or an emptied note
would never arrive and would read as *"leave this field alone"* — the bug that made
un-checking Autopay a silent no-op. Nearly every field here is optional free text, so
under GET almost all of them would have needed a presence flag. A JSON body carries
`""` faithfully.

- `save_mailing` is **idempotent on household + event + date**, because the dashboard
  logs by ticking a box and a double click must not leave two identical rows. The same
  event on a *different* date is a new row — that is the history the tab exists for.
- `Address Confirmed` is a date. A confidently wrong address is the real failure of a
  card list, and this is the only thing that can tell it from a merely old one. It
  renders as a quiet marker on the row — **no flag, no nightly step, no email.**
- **Deleting a household deletes its members and its mailings.** An orphan row
  pointing at a household that no longer exists renders nowhere, so it can never be
  found and fixed. The dashboard names both counts before you confirm. Both sweeps go
  through one `deleteAddressBookRowsFor_`, which deletes **back to front** — two copies
  of that loop is two chances to write the forward one, where deleting row 4 shifts
  row 5 up into its place and the loop skips it.

### Card Hub (`CardValue.js`, `CardHub.js`, `WebApp.js`)

Finances › Cards has four subtabs: **🥇 Which card · 📇 My cards · 🎫 Perks · 🪙 Points**.
Lite has **Shopping › 🥇 Which card** and **Money › 📇 Our cards**, a reference where
Victoria can tick a perk as used (in lite it sits under **Money**). Everything else is edited on the full dashboard.

- **Which card** ranks every open card by **cents back per $1**. Cash back counts as it
  is. Points and miles are the rate times what a point is worth in the program the card
  earns into. That's the Loyalty Programs row whose `Linked Card` lists the card's ID.
  - **What a point is worth:** your `Cents Per Point` (its first number, so "1.7 – 2.0+"
    reads 1.7), else `Typical CPP`, else VERA's typical value for the program, else 1¢.
  - **The groups, in this order:** Everyday (Groceries, Gas / EV, Costco, Dining,
    Everything else), Travel (Flights, Hotels prepaid, Hotels pay-at-hotel, Travel portal,
    Abroad, Rental cars), Online & bills (Amazon / Whole Foods, Online shopping, Streaming,
    Phone / utilities, Rent). Any other category your cards earn on goes under More.
  - **The rate that counts:** a card's own rate for the category, else a broad `Travel`
    rate (for flights, hotels and rental cars), else its everything-else rate.
  - **The rules:** ties go to the lower annual fee, Costco takes Visa only, a card with
    a `Closed` month is left out, and "I'm abroad" keeps only cards with no foreign fee.
  - **The full dashboard** shows everyone's cards with an owner tag, plus Ahmed's and
    Victoria's filters, search and Copy.
  - **Lite** shows one best card a row; tap a row for the runner-up.
- **The grocery run's suggested card** (`grBestCard_`) uses the same value maths.
- **My cards** is the card tracker. Above it, each card's perks used this year are shown
  against its annual fee.
- **Perks** puts every open card's perks on one list, due soonest first. Each perk keeps
  its own cycle and shows its reset date. There's a filter by cycle.
  - In the browser, "used" is `chPerkUsed_`. It mirrors `cardPerkIsUsed_`, and
    test_cardvalue checks the two agree on every cycle.
- **Points** shows each program's owner, member #, status and when it renews, expiry,
  transfer partners, your ¢ next to the typical ¢, the $ value and a balance trend.
  - A goal reads its program's balance. With `Count Transfers` ticked, it also counts
    bank points that transfer in (`Transfers From`, e.g. "Chase UR 1:1").
- **New columns** are added at the end of each tab and never moved:
  - `Credit Cards`: `Fee Month`, `FX Fee %`, `Network`, `Opened`, `Closed`. `Auth User`
    takes a comma list. Setting `FX Fee %` keeps `No FX Fee` in step (0% is Yes).
  - `Loyalty Programs`: `Owner`, `Member #`, `Status`, `Status Renews`,
    `Transfers From`, `Typical CPP`.
  - `Rewards Goals`: `Count Transfers`.
- **New tabs:**
  - `Points History` (Date, Program ID, Points, Source) dates every balance change, from
    the dashboard or Chat.
  - `Perk Uses` (Date, Perk ID, Card, Amount, Period) holds one row per perk per cycle.
    Ticking a perk adds its row and un-ticking removes it. It's seeded once from the
    perks already marked used.
- **Nightly** (`checkCardHub_`):
  - a flag 90 days before points expire (High within 30);
  - a flag 60 days before status renews;
  - a flag 30 days before an annual fee, saying what the perks paid back. It's Low when
    they covered the fee, else Medium with a nudge to ask for a retention offer.
  - The keys are `POINTS|EXP|…`, `POINTS|STATUS|…` and `CARDFEE|…`, and the flags clear
    themselves.
  - The fee month comes from `Fee Month`, else the card's Notes (the Finance summary
    reads it the same way).

### Card Perks (`Code.js`, `WebApp.js`)

Tracks use-it-or-lose-it credit-card benefits on the `Card Perks` tab. A perk's
`Frequency` is `Monthly`, `Quarterly`, `Semiannual`, `Annual`, `Every N Years` or
`Standing`, and the periodic ones are strictly **calendar** periods — not
cardmember-anniversary quarters.

> **One of those frequencies is not like the others.** `Monthly` through `Annual`
> are **calendar-aligned**: everyone's Q3 is the same Q3, so the period belongs to
> the calendar and to nothing else — which is why `cardPerkPeriodKey_` is never
> shown `Last Used`. `Every N Years` is **use-anchored**: the period runs from the
> day *you* claimed it. Adding it was therefore not a matter of adding a literal.
> "Used this period" stopped being an equality test against a key derived from
> today and became a range test against the stored anchor, and the four
> hand-rolled copies of that equality test — `checkCardPerksExpiring_`, two sites
> in `Chat.js`, and `isPerkUsed` in the dashboard — all had to become one
> predicate, `cardPerkIsUsed_` (`Code.js`). If you add another frequency, decide
> which of the two kinds it is first.

> **Blank `Frequency` means `Monthly`, not "ignore".** Three readers do
> `String(row[4] || 'Monthly')`, and both period helpers fall through to Monthly
> for any unrecognised value. A benefit entered with a blank frequency therefore
> raises a "use it or lose it" flag, email and calendar event **every month,
> forever**.

**`Standing` is for benefits that never expire** — lounge access, elite status, a
DashPass membership: things you have rather than things you use up. Leave `Amount`
blank as well; it is display-only.

- `checkCardPerksExpiring_` skips them entirely — no flag, no email, no calendar
  event.
- `cardPerkPeriodEnd_` returns **null** for them, and every derived field
  (`periodEndIso`, `periodEndLabel`, `daysLeft`) is null rather than a fabricated
  deadline.
- Marking one used is a no-op that writes no cell and reports `reason: 'standing'`.
- **The monthly issuer relevance check still runs.** A standing benefit can be
  discontinued, and that is exactly the thing worth being told about.
- The dashboard groups them under their own `Standing` heading with an `♾️`
  badge in place of the used/unused checkbox.

**`Every N Years` is for a credit you can claim once every few years** — the
Global Entry / TSA PreCheck application fee is the case it exists for — enter it
as `Every 4 Years` — and it appears on three cards (`CP-14`, `CP-17`, `CP-23`).
All three shipped as `Annual`,
so every December VERA raised three High-urgency *"expires Dec 31, use it or lose
it"* flags, emailed both mailboxes three times and put three events on the shared
calendar, for a fee credit that cannot be claimed again for years.

- **`Last Used` holds a full date** — `2023-12-14` — not a year. It is the anchor
  the next cycle is measured from, and a year alone would read as available on
  1 January, eleven months early. For Global Entry that means a rejected
  application and a lost $120.
- `cardPerkPeriodEnd_` returns **null**, exactly as for `Standing`. That one line
  is what switches off the flag, the email and the calendar event: there is no
  deadline to miss, so missing it costs nothing.
- Instead it gets one **Medium** flag when the cycle completes —
  *"Global Entry / TSA PreCheck is available again ($120) — AMEX Platinum"* —
  written by `checkCardPerkEligibleAgain_` and keyed
  `perk_eligible_<id>_<anchor>`. Medium, not High: nothing is at risk, and a High
  flag that can never expire is how an alert surface stops being believed.
- **A blank `Last Used` gets no notice at all.** An absent stamp is not evidence
  that the credit is due; inventing an anchor would prompt you about credits you
  may have spent before VERA existed.
- Marking it used re-anchors it to today and closes the notice
  (`resolveCardPerkEligibleFlags_`, which matches on the perk rather than the
  anchor, because the caller has just overwritten the anchor).
- The dashboard folds every cadence into one **Multi-year** group — `perkGroups`
  is a list of exact strings, so a frequency carrying a number would otherwise
  render nowhere at all with no error, the same trap `Standing` fell into.
- **A multi-year row has no checkbox.** In its place is a date box holding the day
  you claimed the credit, because the exact day is what the next cycle is counted
  from and a one-click "today" is the wrong control for it. The perk form grows a
  **Last claimed** field the moment you pick `Every 4 Years`, so a new row can
  carry its anchor from the start. Clearing either one clears the cell and the perk
  goes back to reading *"Never claimed"*.
- Both go through `update_card_perk`, and `perkAnchorForWrite_` (`WebApp.js`) is the
  only thing that decides whether a typed value may be stored: a real `yyyy-mm-dd`
  date, not in the future, and **only** on an `Every N Years` row. A hand-typed
  period key on a Monthly perk is refused, because nothing would ever match it.

> **Two parameters carry a presence flag — `lastUsedSet` and `autopaySet` — and
> they are not optional decoration.** `makeUrl` in the dashboards drops falsy
> values rather than sending them, so a blank never arrives and is
> indistinguishable from a caller that never mentioned the field. Without the flag,
> *clearing* anything is a silent no-op. That is exactly why un-checking Autopay
> from the perk form did nothing until the flag was added.

> **Integer years only.** A benefit advertised as "every 4.5 years" should be
> entered as `Every 5 Years` and be late rather than early.

`Autopay = Yes` also excludes a perk from tracking, but it means something
different — *this credit spends itself* — so don't reach for it to silence a
standing benefit.

**`Last Used` is both the used-flag and the period stamp.** For the
calendar-aligned frequencies it holds a period key, not a date: `2026-09`,
`2026-Q3`, `2026-H2`, `2026`; for `Every N Years` it holds `yyyy-MM-dd`.
`cardPerkPeriodKey_` (`Code.js`) is the single definition of what gets written,
and `cardPerkIsUsed_` of what it means. That design is why a periodic perk
**resets for free** — nothing clears the cell at the period boundary; the stored
key simply stops matching the new one. A perk used in Q3 last year therefore also
reads as unused. A multi-year perk resets for free too, just by a different
mechanism: today walks past the anchor plus N years.

**Marking one used — three ways:**

| Where | How |
|---|---|
| Dashboard | Finances → 💳 Cards → click the card → 🎁 Perks → the green checkbox. A **toggle**, so a second click undoes a mis-click. |
| Chat | "I used the Uber credit" → `ACTION:mark_perk_used`. **Idempotent** — saying it twice never un-marks. |
| API | `GET ?action=mark_card_perk_used&id=CP-n` (idempotent) or `toggle_card_perk` (the checkbox's toggle) |

Both writers go through `resolveCardPerkRow_` (`WebApp.js`) so they can never
disagree about which column they stamp or which key they stamp it with.

If the same perk text appears on two cards, Chat **asks which** rather than
guessing — a wrong guess would silence a real reminder. Perks with `Autopay=Yes`
are excluded from tracking entirely; Chat refuses to mark them and says why,
while the dashboard checkbox still toggles them as a manual override.

**Reminders.** `checkCardPerksExpiring_` runs in `nightlyRun` and skips any perk
whose stamp matches the current period, so marking one used silences it for the
rest of the period. Within 14 days of the period end it raises a High flag; within
7 it also emails and adds a calendar event, both deduped per perk per period.
**Marking one used cleans up after the reminder**, whichever way you do it. Both
writers end in `finishCardPerkMarkedUsed_` (`WebApp.js`), which resolves the
open flag and takes the reminder event off the shared calendar if its day has not
arrived yet. An event whose date has already passed stays as history.

> They did **not** always agree. `webMarkCardPerkUsed_` (Chat, API) resolved the
> flag; `webToggleCardPerk_` — the dashboard checkbox, the path actually used —
> wrote the `Last Used` cell and nothing else. And the `VERA-PERK:<id>:<period>`
> marker had exactly one occurrence in the repo, where it is written, so nothing
> could find the event again. A perk redeemed from the dashboard therefore kept
> its High flag *and* still fired its calendar reminder on the deadline. Both
> writers now share one cleanup, and `perkCalendarMark_` builds the marker for the
> writer and the reader alike.

The event is matched on that exact marker — the period is part of it, and the
trailing `:` is what stops `CP-1` matching `CP-11`. This runs against the
**shared** calendar, so a loose match would delete real plans.

**Un-ticking a mis-click writes only the cell.** The flag stays resolved and the
event stays gone: re-raising them would mean clearing `writeFlags`' fingerprint
and the `PERK_NOTIFY_` latch too, and a mis-click is far commoner than genuinely
wanting the reminder back. The email, of course, cannot be unsent.

**And when the period ends unredeemed, the flag closes itself.**
`closeExpiredPerkFlags_` runs in `nightlyRun` immediately before the checker: any
`perk_expiry_*` flag whose period has passed gets `Resolved = Yes`, so a credit
that died on Dec 31 stops shouting "expiring in 3 days" from the dashboard in
March. Marking used was previously the *only* exit — `resolveCardPerkFlag_` fires
on that alone, and `recordExpiredFlags_` records an outcome at 30 days without
ever setting `Resolved` — so unredeemed perks accumulated one open flag per period.

- The deadline is derived from the **flag key**, not the perk row.
  `perkPeriodKeyEnd_` parses the period out of `perk_expiry_<id>_<periodKey>`
  (`2026`, `2026-H2`, `2026-Q3`, `2026-09`). The row may since have been deleted,
  renamed or given a different frequency, and the flag still has to close.
- A key it does not recognise — including `standing` — returns **null and the flag
  is left alone**. Closing someone's reminder on a guess is worse than leaving it.
- The outcome is recorded as **`expired`, not `resolved`**. He did not act on it;
  it lapsed, and "which perks he never redeems" is the signal the learning pass
  wants. This also prevents a double count: `recordExpiredFlags_` skips rows that
  are already resolved.
- The perk row and the calendar event are untouched. The event is an all-day
  event *on* the period end, so it is already in the past and self-documenting.

The email links to the dashboard root and deliberately carries **no API token**:
that token is a single global non-expiring credential authorising every endpoint,
and no VERA email carries one. It cannot deep-link to the specific card because
the dashboard has no hash or query routing, which is why the email still names
the path in prose.

### Email Admin & Travel Email Parser (`EmailParser.js`, `EmailAdmin.js`)

**Travel email parser** (gated by `email_parser_enabled=true`): scans Gmail every 30 minutes for travel confirmation emails (flights, hotels, cars, cruises, restaurants). Claude classifies each email with a confidence score. High-confidence emails are processed automatically into itinerary rows. Medium-confidence emails are held and a flag is generated for manual review. All processed emails are logged in the `Processed Emails` tab for deduplication.

**Email admin:** tracks email follow-ups in the `Email Follow-ups` tab. Chat can flag threads for follow-up.

---

## Nightly Pipeline

`nightlyRun()` runs every night at 11 PM via a time-based trigger. **Every step goes
through `nightlyStep_(ctx, name, fn)`**, which checks the time budget, writes a
breadcrumb, times the step and catches anything it throws — so a failure in one step
never aborts the rest of the run. Failures, skips and the slowest steps are posted to
`#vera-logs` as a summary at the end.

Each step used to hand-roll its own seven-line `try/catch`, forty times over, and
only three of those forty consulted the deadline. Two (`writeSummarySnapshot`,
`checkTaxDocuments_`) had no guard at all and could take the whole run down.

### The night is one list that continues itself (#256)

Google stops any execution at six minutes. The night outgrew one run, then two halves
an hour apart, and each split drifted back over the limit as steps were added: on
Nov 18 the first half spent its budget by 341 s, skipped 50 steps and was killed.

So the night no longer has to fit. `NightlyRunner.js` holds **one ordered list** of
every step (`nightlySteps_`, in five groups: what you'd notice missing, the data and
the flags call, every other flag writer, analysis, housekeeping) and runs it in
**parts**:

| | |
|---|---|
| `nightlyRun`, `NIGHTLY_RUN_HOUR` | starts tonight's list from the top |
| a part | runs steps for up to 4 minutes (`NIGHT_PART_BUDGET_MS_`), then saves its place (`NIGHTLY_RESUME`, state bundle `NIGHT`) and schedules `nightlyContinue` a minute later |
| `nightlyContinue` | a one-off trigger: picks up at the saved step |
| at most 6 parts | after that the rest is listed as skipped, and the night still finishes |

**A part that is killed anyway** (a single step longer than ~5 minutes) is picked up by
the backup continuation every part schedules 7 minutes out before its first step. A
saved place with no handoff plus a breadcrumb (`NIGHTLY_STEP`) means that step died:
it is recorded as **cut off** and the night goes on from the one after it, so one bad
step costs itself, not the rest of the night.

**The night finishes once**: one #vera-logs summary ("Nightly run — N new flags ·
3 parts · 87 steps · 1 cut off (…)"), the slowest steps with any over 90 s named, one
heartbeat, `LAST_NIGHTLY_RUN`. In the Run Log each part is its own row; a part that
handed off reads **Continued**.

**Slow steps are caught while they creep.** A step cut off, or over 150 s, on two
nights running raises one Medium flag naming it (`NIGHTLY_KILLED`).

**The pattern engine still waits for complete input.** `checkCrossPatternFlags_` runs
after every flag writer, and is withheld on a night where one was skipped or cut off
(`nightlyCrossGate_`).

The old second half's trigger removes itself the first time it fires (`nightlyRunTail`
is kept only as that shim), and `setupTriggers` deletes it too. **No setup is needed.**

> Tonight's slow steps were sped up alongside: the Flags sheet's colours are one
> `setBackgrounds` call instead of one per row (writeFlags took 57 s), the travel
> calendar read logs one count instead of a line per event, and `recordFlagsGenerated_`
> is its own step inside the budget.

**A step is only started if the part's budget could plausibly cover it**
(`NIGHTLY_STEP_RESERVE_MS_`). Without the reserve, a step beginning with seconds left
overran the ceiling; with it, the part hands off instead.

### `setupTriggers` is safe to re-run, and says what it did

It used to hold **three** lists: a hand-written `||` chain of handler names to delete,
a run of create blocks, and a hardcoded `Logger.log` summary. Adding `nightlyRunTail`
touched exactly one of them.

So the function whose own docstring promises it is *"safe to call multiple times"*
deleted seven handlers, created eight, and **appended the tail on every call**. Two
tails a night means two Explorer bulletins, two `suggestDueDates` Claude calls, two
`checkCrossPatternFlags_` passes over the same flags, and two heartbeats racing one
property — and Apps Script caps triggers per script, so the list only grew. Meanwhile
the log named the seven it had always named, so it could not even tell you the eighth
existed. That is the log line that prompted this.

All three now derive from one `veraTriggerSpecs_()` list, so **a handler cannot be
created without also being deletable, and cannot be created without appearing in the
log.** The next trigger added gets all three for free, which is the actual fix.

- A **function**, not a top-level `var`: the root `.js` files share one global scope
  with no guaranteed load order, so a list initialised from `CONFIG.…` or
  `Session.getScriptTimeZone()` at load time would be a cross-file ordering dependency.
- Every delete runs **before** any create. Interleaving would let a create land ahead
  of its own delete, rebuilding the duplicate from the other direction.
- Re-running it **repairs** a project that already has duplicates: every handler it
  owns is removed before any is recreated, so two of anything collapse back to one.
- Triggers it does not own are untouched — `Slack.js` manages its own queue triggers
  the same way, and got this right first.

`tests/source/test_triggers.js` pins the **exact builder chain for all eight handlers**.
That is not a description of the new code, it is an equivalence check against what was
live before: this function points real schedules, and a dropped `.everyDays(1)` or an
`.inTimezone()` added to an `everyMinutes` chain is a silent misfire. The two minute-
interval pollers deliberately take no timezone.

### "Never run" and "does not exist" used to look identical

`getOverdueJobs_` skipped any job with no heartbeat. The reason was good — on a fresh
deploy nothing has recorded, and alarming on all eight would teach you to ignore the
alarm before it ever said anything true — but it had a consequence: **a job that has
never run was indistinguishable from a job that does not exist.**

`nightlyRunTail` sat in exactly that state after being added. No heartbeat, no start
marker, so nothing said each morning whether its trigger had registered at all. Had it
not, the watchdog would have stayed silent about it forever — which is the failure the
two-half split exists to end, rebuilt inside the thing that was supposed to be
watching.

`setupTriggers` now records **when** it registered each handler
(`recordTriggerRegistrations_`, one JSON property mirroring `SYSTEM_HEARTBEATS`). That
is the missing evidence:

| Heartbeat | Registered | Verdict |
|---|---|---|
| none | never | quiet — the fresh-deploy case, unchanged |
| none | within its window | quiet — it was not due yet |
| none | longer ago than its window, **no** start marker | **"has not run in the … since it was registered — the trigger may not exist"** |
| none | longer ago than its window, start marker **present** | **"has started but never finished in the …"** + `died during <step>` |
| stale | anything | unchanged — the registration never overrides a real heartbeat |

The last two draw the same trigger-problem/code-problem distinction the stale branch
already drew, now shared through one `jobStartedAndDied_` helper rather than copied.

> The map is **replaced** on each `setupTriggers` run, not merged: a handler no longer
> in the list is no longer registered, and carrying its timestamp forward would leave
> the watchdog waiting on a trigger that is gone.

**This needs `setupTriggers` run once to take effect** — that is what writes the
registration timestamps. Until then the watchdog stays exactly as silent about
never-run jobs as before, so nothing regresses in the meantime.

### Flags are written as they go, and read once, last

The split raised a fair question: are the dependencies across the two triggers still
in the right order — should flag-setting come after everything, so nothing slips under
the radar?

**There is no deferred flag write to get wrong.** Around fifteen modules call
`writeFlags` as each step determines something, so a flag exists the moment it is
found; the `writeFlags(flags)` in `nightlyRun` is only the Claude-generated batch. So
the order that matters is not where flags are *written* but where they are **read**:

| Step | Reads flags for | Position | Why that is right |
|---|---|---|---|
| `escalateAgedFlags_` | flags **≥ 3 days old** | first | tonight's are zero days old |
| `recordExpiredFlags_`, `closeExpiredPerkFlags_` | age / period expiry | mid | about older flags |
| **`checkCrossPatternFlags_`** | **unresolved High flags** → intensity signal | **last** | needs every writer first |

`checkCrossPatternFlags_` is the only step that reads *tonight's* flags —
`buildCrossDomainSnapshot_` counts unresolved High ones into the signal that decides
whether the week is loaded. It is last in the night, which is correct, and it sits in
the tail, which means **it had not been running at all**.

The split preserved relative order exactly: step N still precedes N+1, with an hour's
gap. `tests/source/test_nightlybudget.js` holds this as an executable invariant —
classify every step by whether it calls `writeFlags` (one level deep, which is how
`writePTOSnapshot_` writing via `checkAccrualCapRisk_` is caught) and assert
`checkCrossPatternFlags_` comes after all of them. It asserts on **writes** only: the
same classifier run over *reads* reported `writeWeeklySnapshot_`, which has zero flag
references.

**What the split did change.** A head that dies no longer stops the tail — it runs an
hour later regardless. On such a night most writers never ran, the High count is near
zero, and the pattern engine reads a loaded week as a quiet one, confidently and with
no sign anything was missing. So `checkCrossPatternFlags_` — alone among the steps —
is gated on `nightlyHeadCompletedTonight_()`, which requires **both**:

- `LAST_NIGHTLY_RUN` within `NIGHTLY_HEAD_MAX_AGE_MS_` (4h — `.atHour()` is a window,
  not a time, so the real gap between the halves ranges up to nearly two hours), and
- **no** `NIGHTLY_STEP` breadcrumb, which is deleted only on the head's success path.

Neither alone suffices: a hard kill skips the `finally` and so the timestamp, but a
head that *threw* reaches the `finally` and writes it anyway — the breadcrumb is what
separates those. It is the same pair the watchdog uses to tell "died" from "never
fired". Non-fatal step failures do **not** count as incomplete; those steps named
themselves in the head's warnings, and refusing every imperfect night would refuse
almost every night.

A withheld step is reported as `🚧 Tail skipped — incomplete input`, counted
separately from `⏭️ Tail skipped for time`, and logs the night `Partial`. The two are
kept apart the whole way through because they need different responses from you: one
says the night ran long, the other says the night was incomplete.

> The other tail steps are deliberately **not** gated. `checkHealthAppointments_`,
> `resetWeekMealPlan_`, `suggestDueDates` and `runExplorer_` read their own sheets, and
> `checkMonthlyReview_` summarises a month rather than a night. Withholding them
> because of one bad evening would cost work and buy no correctness.
>
> One gap worth naming: the gate catches a head that *died*, not a head that finished
> having **skipped** steps for time. The head does not tell the tail what it dropped,
> so a budget-trimmed night still gets pattern-matched. That is the case the morning
> banner showed, fixed; the other remains open.

### The morning email outgrew six minutes too

One morning no briefing arrived, and the watchdog said only:

```
• Morning briefing has not gone out in 1d 2h (expected every 26 hours)
• Morning email has not run in 1d 2h (expected every 26 hours)
```

The Apps Script Executions row read **Timed out** — the same failure as the nightly
run, in the job that reports every morning. A terminated execution skips its `finally`,
so `recordHeartbeat_('morningNudge')`, the delivery marker and `flushSystemLog_` all
never ran: no heartbeat, no email, and that run's log gone with it.

`morningNudge` builds from ~15 sources — the Flags sheet, Drive, Calendar, a weather
API, the watchdog, two task backends, Signal Learning. Each already had its own
try/catch, so it degraded on **error** but not on **time**: one slow dependency took
the whole email. Every phase now goes through **`nightlyStep_`** (reused as-is — it is
generic; only its name is nightly), which supplies the catch, so the duplicated
try/catch is gone, and adds the three things that were missing:

| | |
|---|---|
| a **`MORNING_STEP` breadcrumb** written *before* each phase | a kill now names the phase. A marker written afterwards never survives the kill it exists to explain |
| a **budget** checked before each phase (4m30s, not the nightly 5m30s — the HTML build and the send come after) | **the email still sends, without that section.** A missing weather ticker beats a missing email |
| **timings**, reported as `⏱️ Slowest morning phases` | emitted at the end of a run, so until the kill was fixed it was only ever produced by runs that did not need it |

Reading the Flags sheet and the send itself are deliberately **not** budgeted: without
them there is no email left to degrade. `morningNudge` also gained `LAST_MORNING_START`
and both markers are now in its `HEARTBEAT_REGISTRY` entry, so `jobStartedAndDied_`
says *"Morning email started but did not finish — died during `X`"* instead of *"has
not run"*.

> One duplicated round trip went with it: the capacity ticker called
> `getUpcomingEvents()` a second time purely to count today's meetings, which
> `todayEventsAll` already held — an extra calendar fetch on the one execution that was
> out of time.

### A job cannot report on itself

The first morning email after the timeout fix arrived — and contained these two lines,
about itself:

```
• Morning briefing has not gone out in 1d 23h (expected every 26 hours)
• Morning email started but did not finish; last run was 1d 23h
  — died during runWatchdog_ (expected every 26 hours)
```

**`runWatchdog_` is the phase that produced them.** `morningNudge` runs the watchdog as
one of its own phases, ~250 lines before it records either of its heartbeats — so the
watchdog saw a start marker four seconds old against a heartbeat from the last run that
actually *finished*, and answered exactly as designed. Both lines were true of the past
and absurd where they were printed, and the breadcrumb obligingly named the phase that
was asking.

> It only shows up **the morning after a failure**: on a normal day the delivery marker
> is ~24h old, inside its 26h window, so nothing is reported. Which means it appeared on
> precisely the morning the banner most needed to be readable.

`runWatchdog_(exclude)` now threads a job list down to `getOverdueJobs_`, and
`morningNudge` passes `['morningNudge', 'delivery:morning_briefing']`.

**Excluded at the registry walk, not at the renderer** — one `notices` object feeds the
email lines, `syncWatchdogFlags_` and `announceWatchdogToSlack_`, so filtering in
`getWatchdogNotices_` would have cleaned the email and left a High flag in the sheet
saying the morning email died during `runWatchdog_`.

**Nothing stopped being watched, and that is the point.** `hourlyCheck` runs the
watchdog every hour *without* an exclusion, so both jobs stay covered — just not by
themselves, mid-run. It is the same reasoning as the comment already at its call site:
*if a job is the thing that died, it cannot be the thing that notices.*

#### Why not just record the heartbeat earlier

`hourlyCheck` does exactly that — it records, *then* calls `runWatchdog_`, which is why
it has never reported itself. **`morningNudge` cannot copy it.** Its heartbeat lives in
a `finally` so that a *terminated* run leaves none, and that is the only reason the
six-minute kill was detectable at all; recording before the watchdog phase would have
masked it. So `hourlyCheck`'s ordering is load-bearing, is now commented as such, and is
asserted — a swap would quietly bring the self-report back there.

### "Fired and did nothing" is not "never fired"

Found while diagnosing the above. `Watchdog.js` has stated the rule from the start:

> `runEmailScan_` early-returns when `email_parser_enabled` is false (its default) and
> `checkFlightStatuses_` no-ops with no flights booked. **Both still record.** Otherwise
> the watchdog would alarm permanently about correct behaviour.

Nothing enforced it, and `morningNudge` broke it — its
`if (!isNotifEnabled_('morning_briefing')) return;` sat *before* the `try` whose
`finally` records. So a briefing you switched off would have reported as an outage every
morning forever, and a genuinely broken one produced the identical sentence. The check
is now inside the `try`.

**`tests/source/test_heartbeats.js` enforces it for every job in the registry:** for
each, find the `try` whose `finalizer` records that job's heartbeat, and assert no
`return` sits outside it. Derived from `HEARTBEAT_REGISTRY`, so a job added later is
covered without anyone remembering.

> **It parses rather than scans, and that was learned the hard way.** Four hand-rolled
> text-scanning versions produced four false positives: `/\bfunction\b/` matched the
> word in `hourlyCheck`'s *own comment* about returning early; blanking string contents
> desynchronised on `.replace(/'/g, '')`; walking backwards from the `finally` landed
> 4.5k characters early inside an object literal; and a block-comment pass that ignored
> strings read the `*/*` in an HTTP `Accept` header as a comment opener and blanked 40
> lines of real code. All the same mistake — treating JavaScript as text.
> `@babel/standalone` was already a devDependency and ships a parser.

And `delivery:morning_briefing` now carries an `enabledKey`, so a briefing that is
switched off stops being reported as undelivered — while its *job* heartbeat keeps
reporting, so the trigger itself is still watched.

### What a missing nightly run does and does not mean

`recordHeartbeat_('nightlyRun')` sits in a **`finally`** block — *the trigger fired*
is what a heartbeat records, success or not. That makes the failure modes readable,
and they are not the same thing:

| What you see | What happened |
|---|---|
| Heartbeat recorded, `#vera-logs` summary with step warnings | Steps failed; the run finished. The warnings name them. |
| **"VERA Error — Nightly Run Failed"** email with a stack | Something threw outside a step's own guard. The `catch` emailed you, and the `finally` still recorded the heartbeat. |
| Watchdog says **"started but did not finish — died during `X`"** | The execution was **terminated** — almost always the 6-minute Apps Script ceiling. `finally` never ran, so there is no heartbeat and no email. `X` is the step it was in; see the breadcrumb below. |
| Watchdog says **"has not run in …"** with no start marker | The trigger never fired. Check **Triggers** in the editor; Apps Script auto-disables one after repeated failures. |
| Watchdog says **"has not run in the … since it was registered — the trigger may not exist"** | It has *never* run. `setupTriggers` recorded registering it, and no execution has followed. See below. |

The middle two used to be indistinguishable, which cost an investigation. `nightlyRun`
now writes `LAST_NIGHTLY_START` before any work and `LAST_NIGHTLY_RUN` beside the
heartbeat, and the Watchdog compares them. (`LAST_NIGHTLY_RUN` had been *read* by
`Slack.js` and written nowhere, so that status line always said `unknown`.)

> **A start marker is not a heartbeat.** It is deliberately not recorded as one: a run
> that started is not a run that happened, and letting the Watchdog count it would hide
> exactly the failure it exists to surface.

**The breadcrumb: `NIGHTLY_STEP`.** Knowing the run *died* still left the real
question open, and a terminated run takes its own evidence with it — the System Log
buffer only flushes at 50 rows (`SYSTEM_LOG_AUTOFLUSH_ROWS_`) and a nightly run never
reaches that, so the whole run's log is lost. `nightlyStep_` therefore writes
`<step>|<seconds elapsed>` to a Script Property **before** running each step. A marker
written afterwards would never survive the kill it exists to explain. A completed run
deletes it, so its *presence* is the signal, and the Watchdog reads it to name the
step.

> This does not guarantee the run survives. The budget cannot preempt a step that is
> already running, so one pathologically slow step can still blow the ceiling. What it
> guarantees is that the run stops being *invisible*: accumulated slowness now skips
> instead of dying, and a single slow step is named in the next morning's email.

**Time budget.** `DEADLINE` is set at 5 min 30 s, 30 seconds short of the ceiling, and
**`nightlyStep_` checks it before every step**. Past it, a step is skipped and
recorded rather than started — which is what lets the run reach its own `finally`,
write the heartbeat and report what it dropped, instead of being killed silently.
Skips are reported separately from warnings in the summary: the budget working as
designed is not a step failure.

The old arrangement checked the deadline at three sites, which meant a heavy step
*early* in the run spent the whole budget and the three guarded steps at the end never
got the chance to skip anything.

**Per-step timings** go to `#vera-logs` on every run, not only bad ones — a step
creeping towards the ceiling is worth seeing while it is still creeping, because by
the time it kills the run, the run is the thing that cannot tell you about it.

### The night the budget worked and the run died anyway

162s (Oct 6) → 193s (Oct 7) → **killed at 355s of 360s** (Oct 8). Three separate faults,
and the one the email named was innocent.

**The budget cannot protect what it does not wrap.** It did its job — it skipped
`computeTravelLegs_` at 5m25s. Then Step 1's four collectors ran anyway, because they
were bare calls outside `nightlyStep_`, and the execution was killed 30s later inside the
all-calendar scan: the most expensive call in the codebase, started *after* the run had
been declared out of time. They are one budgeted step now.

**The breadcrumb named a step that had succeeded.** It holds the last step *attempted*;
skips do not write one, and work outside a step cannot be named at all — so the death
landed on `writePTOSnapshot_`, which had finished four minutes earlier. Wrapping the
collection fixes it at zero cost. `test_nightlybudget` now counts each collector's call
form and expects exactly one, inside the closure, which is also why those names are
deliberately absent from the comments there.

**Out of time is not the same as nothing to say.** With the collection skipped every list
is null, and the empty-data branch would have posted `0 flags (no data)` about a night
that simply ran out of budget.

> **`writePTOSnapshot_` was 4m 06s of the 6-minute ceiling**, and the log was silent for
> 155 consecutive seconds inside it — the ~60 lines `getUpcomingTravel_` prints are its
> cheap tail. Ten `getEvents` calls, four of them redundant:
>
> - **`findClearWindows_` and `getMilestones_` fetched the same calendars over the same
>   window, back to back.** One took its 90 days as a parameter, the other hardcoded 90 —
>   equal by coincidence, not by agreement, which is precisely why nobody saw it. There is
>   now one `PTO_GAP_SCAN_DAYS_` and one `scanGapCalendars_` feeding both.
> - **`getCalendarByName_` had no memo**, so `getCalendarsByName` ran seven times for five
>   distinct names in one snapshot. It caches misses too: an absent calendar is absent for
>   the whole run, and re-asking costs a round trip *and* a duplicate warning per caller.
> - **`getPTOEvents_` walked a year of events twice**, calling `getTitle()` and
>   `isAllDayEvent()` on every event in both passes. Those are round trips to the Calendar
>   service, not property reads; they are read once into a prepared array now.
> - **`touchTripRow_` wrote up to four single cells per trip.** Columns 2-5 are contiguous,
>   so they go in one `setValues`; `lastSeen` at column 8 is the only separate write. This
>   matters on the night specifically, because `lastSeen` is rewritten whenever the stored
>   date is not today — so the nightly run is exactly the run where *every* trip takes it.
>
> The step reports its own blocks now (`⏱️ writePTOSnapshot_ breakdown:`), through the
> **same** `slowestNightlySteps_` formatter as the step line, so the two cannot drift. The
> timer is declared first in the function: `sub_` is hoisted but `ptoSubs` is not, so an
> earlier call would push onto `undefined` and take the snapshot down.
>
> Two fakes had to be strengthened to catch any of this. `test_tripregistry`'s sheet had
> `setValues: () => {}` — a **no-op that silently swallowed every batched write** — and
> `test_tripidentity`'s replaced the whole row regardless of the range's start column. A
> fake that drops writes cannot catch a bug in writes.

### A function that takes no arguments fetches everything twice

The first timings those phases produced said:

```
⏱️ Slowest morning phases: buildMorningIntelligence_ 27.5s · getUpcomingEvents 12.6s ·
   getWeatherTicker_ 2.1s · getUpcomingGuests_ 1.3s · getOpenTasks 1.3s
```

**Most of that 27.5s was work the same execution had already done.**
`buildMorningIntelligence_` took no arguments, so every dependency it needed it fetched
for itself, ~150 lines after `morningNudge` had put the same data in a local variable:

| Duplicated | Cost | What already held it |
|---|---|---|
| `getUpcomingEvents(7)` — a second all-calendar 7-day scan | **~12.6s** | `todayEventsAll`, from the phase that had just made the identical scan and kept only day 0 |
| `getOpenTasks()` ×2 | ~2.6s | the `getOpenTasks` phase — the tab was read **three times** in one run |
| geocode + forecast | ~2s | the `getWeatherTicker_` phase |
| `getCapacityMode_()` | — | `capMode`, read ~200 lines earlier |
| the Packing Items tab, re-read **once per trip** | scales with trips | one pass already has every count |
| 8 × `SpreadsheetApp.openById` | — | all the same document |

Each is now **passed in**: `buildMorningIntelligence_(allEvents, openTasks, capMode,
subTimings)`. The calendar phase keeps its whole scan instead of filtering it away —
`var allEvents = null` beside `todayEventsAll`, where **`null` and `[]` mean different
things**: `[]` is a real answer ("nothing on any calendar all week"), `null` means the
phase never ran. Only `null` may suppress the day plan.

> **The rule for fallbacks**, because `x || refetch()` is how this cost comes back
> while looking defensive: *a lazy fallback is allowed only when the fallback is cheap
> and bounded — a scalar default, or one `getValues`. It is forbidden when the fallback
> **is** the expensive thing being removed.* So `openTasks` falls back to one sheet
> read, `capMode` to the string `'normal'`, and `allEvents` to **nothing at all**.

**The one accepted behaviour change:** if the calendar phase is skipped for budget, the
day plan is now dropped rather than rendered after a second 12.6s scan — on the block
that runs latest, with the least time left, having been told there was no time. That is
the same trade the capacity ticker already made when it stopped re-fetching the calendar
to count today's meetings.

A second `#vera-logs` line now names the blocks inside the phase, through the **same**
`slowestNightlySteps_` formatter so the two can never drift:

```
⏱️ buildMorningIntelligence_ breakdown: daySeq 10.8s · travel 0.3s · bills 0.2s · …
```

It deliberately does **not** go through `nightlyStep_`: that writes a Script Property per
call, its timings would be reported as *phases* and double-counted inside the parent's
own total, and its budget guard would start skipping internal blocks — turning
degradation that is error-driven into degradation that is time-driven.

> **Caches here are per-execution, because Apps Script gives every execution a fresh
> global scope.** `getSpreadsheet()` memoises its handle (it was a fresh `openById` on
> each of ~320 call sites); `fetchWeatherForecast_` memoises **by location**, since on a
> trip day the ticker wants the trip city while the day plan wants home; `readPTOConfig_`
> memoises the Config tab's **rows** and not its object, because that object holds arrays
> and one caller pushing to one would corrupt it for every later caller. Each caches
> **successes only** — a cached `null` turns one transient failure into no data for the
> rest of the run, and in the geocode's case would suppress the health failure that puts
> the source in the banner below. `geocodeLocation_` additionally caches across
> executions for 6h, like `geocodePackingDestination_`: coordinates do not change.
>
> The spreadsheet memo is safe in the direction that looks risky. Every `insertSheet` in
> the repo runs on a handle that came from `getSpreadsheet()` — none on a direct
> `SpreadsheetApp.openById` — so one memoised handle makes creators and readers in a run
> *agree*, where opening a new one each time did not. `invalidateSpreadsheet_()` exists
> for a caller that must re-read structure it just changed.

### API health: what belongs in the "SOME DATA IS NOT LIVE" banner

**Every known service stays listed in System › Checks › API health.** `pruneApiHealthState_` drops an entry nothing has touched for 14 days. An on-demand service such as live flight status (`aviationstack`, called only around your flights) used to vanish from the page between trips because of this. The page now adds back every service in `SYS_SOURCES_` that has no entry (`sysWithKnown_`, System.js):
- an on-demand service shows **Idle · No call in the last 14 days**;
- a daily or weekly one shows **Slow · No call on record**, which is worth a look;
- retired services are not added back.

The banner itself is unchanged.

The banner's job is to say *do not trust this data*, and it loses that authority the
moment it reports things that are fine. Three rules keep it honest:

- **A successful call with an empty result is not an outage.** `fetchFlightStatus_`
  used to record a health *failure* on an HTTP 200 with an empty `data` array — but
  the AviationStack free tier only carries current/upcoming flights, so a flight
  booked weeks out legitimately returns nothing and the API answered perfectly to say
  so. It records a **success** now and still returns `null`, because *this flight has
  no live status* is a fact about the flight, not about the API.
- **An HTTP 429 is "try later", not "this data is wrong".** `recordApiHealth_` counted
  a rate limit like a 500, so open-meteo put a line in the banner every single morning
  — `last good data 8h 17m ago`, for a quota VERA does not spend. Open-Meteo limits
  **per IP** and Apps Script egresses from Google ranges shared with every Apps Script
  project, while VERA makes a handful of calls a night; caching harder cannot reliably
  change that. A 429 now records `lastRateLimited` / `rateLimitHits` and changes
  **nothing else** — `consecutiveFailures`, `lastError` and `lastFailure` are left
  exactly as they were. Two consequences fall out of that, and both are wanted: a
  source already degraded by a genuine fault **stays** degraded through a 429 and
  cannot be papered over by one, and a later success still clears everything normally.
  It is still announced in `#vera-logs`, through its **own** cooldown field
  (`lastRateLimitAlertedAt`) — sharing `lastAlertedAt` would let a daily rate limit
  suppress the alert for a real outage that started in between.
- **`pruneApiHealthState_` drops entries nothing has touched in 14 days.** A source
  retired from the code leaves residue that can never recover — clearing a failure
  requires a successful call, and nothing is ever going to make one. That is how
  `googlefit-steps` nagged daily for an integration that does not exist (only
  `googlefit-sleep` does). The discriminator is **recency of activity**, not failure
  count: a genuinely broken source still has code calling it, so its `lastFailure` is
  refreshed every night and it survives the prune however long it has been failing.
  **`lastRateLimited` counts as activity** in that recency check, because a 429
  deliberately freezes both `lastSuccess` and `lastFailure` — a source rate limited
  every day would otherwise age out as an orphan and be recreated on the next call,
  for ever.

> **open-meteo has four callers, not one.** `geocodePackingDestination_` (city →
> lat/lon, cached 6h) and `getPackingWeather_` (`WebApp.js`), `tripDailyForecast_`
> (`TripDecisions.js`), and — until the 429 work — the `☀️ UV` chip in `Weather.js`.
> Those first three feed `PreTripBriefing.js`, `TravelDayBriefing.js`, `TripDecisions.js`
> and two dashboard endpoints, so **open-meteo is load-bearing for packing and trip
> weather** and a real open-meteo fault must still reach the banner. `fetchUVIndex_` was
> the least valuable of the four — it already degraded to a dash — and is gone; the
> ticker keeps temperature, rain and AQI. openweathermap carries UV only on One Call
> 3.0, a separate subscription the three endpoints VERA uses do not include.
> `test_ratelimit.js` asserts the other three callers still exist and still record
> health, so "remove the UV chip" can never quietly become "remove trip weather".

### Script property housekeeping

`pruneScriptProperties_` (`AddressBook.js`) runs nightly and drops expired latches.
Three kinds were written and **never deleted**, and only fixed-name properties
(`Pacing.js`, `PTO.js`) were ever cleaned up:

| Key | Written | Growth |
|---|---|---|
| `day_plan_<yyyy-MM-dd>` | a cache for Chat's apply action | one a day — 365 a year |
| `PERK_NOTIFY_<ID>_<PERIOD>` | "already emailed about this perk" | one per perk per period |
| `TDB_SENT_<yyyymmdd>_<LABEL>` | "already sent this travel briefing" | one per travel day |

Each answers *"have I already done this"*, and the answer stops mattering once the
period is past. This is the same disease as the orphaned `googlefit-steps` health
entry — accumulated state nothing prunes — and it is what pushed the property store
past the editor's 50-row cap.

> **Deleting one too early re-sends something**, so every window is far wider than it
> needs to be: 7 days for a day plan (a pure cache), 30 for a travel briefing, and 60
> days **after the period end** for a perk notification. A key shape it does not
> recognise is left alone rather than guessed at.

> **It deletes one key at a time, never `deleteAllProperties()` plus a restore.** The
> cheap version is one round trip instead of N, and also a way to lose the API health
> state, every heartbeat and the web token if the run is killed between the two calls
> — and the nightly run is killed often enough to have a watchdog for it. The perk
> period is matched at the **end** of the key, because ids are minted as
> `'CP-' + Date.now()` and a four-digit match anywhere would read part of the
> timestamp as the period.

> Maintenance that walks a whole tab must read it in **one** `getValues()` and delete
> contiguous runs with `deleteRows(start, count)` — see `deleteRowsOlderThan_`
> (`Memory.js`) and `pruneSystemLog_` (`VERALog.js`). In Apps Script every `getValue()`
> and `deleteRow()` is its own round-trip, so a per-row loop over a few thousand rows
> is minutes of wall clock. That is not a micro-optimisation: it is the difference
> between a run that finishes and one that is killed without recording anything.

| Step | Function | Description |
|------|----------|-------------|
| Step -1 | `escalateAgedFlags_()` | Escalate unacknowledged flags older than 3 days (Medium) or 7 days (High) |
| Step 0 | `writeSummarySnapshot()` | Auto-populate Metrics + Summaries tabs from live data sources |
| Step 0a | `syncCalendarBirthdaysToImportantDates_()` | Sync birthday events from Joint Chaos calendar to Important Dates |
| Step 0a-ii | `resetChoresByCadence_()` | Reset chore checkboxes that have elapsed their cadence interval |
| Step 0b | `writePTOSnapshot_()` | Compute PTO usage, burn-down pace, and suggested windows; write to PTO tab |
| Step 0c | `runExplorer_()` | Daily AI discovery bulletin — generates a curiosity nudge based on interests |
| Step 0d | `getSuppressedKeyPatterns_()` | Load suppressed flag patterns from SignalLearning tab for noise filtering |
| Step 0e | `recordExpiredFlags_()` | Log flags that have been open >30 days without action into SignalLearning |
| Step 0e-ii | `adoptLegacyTripKeys_()` | Attach legacy trip keys found in the tabs to the trips they belong to — must precede 0f and 0g |
| Step 0f | `checkPreTripBriefings_()` | Generate pre-trip briefing flags for trips departing within 48h |
| Step 0g | `checkPostTripCapture_()` | Fire post-trip debrief prompt for trips that ended 1 day ago |
| Step 0h | Morning routine reset | Reset morning routine checkboxes to unchecked for the new day |
| Step 0i | `checkGymSessions_()` | Scan calendar for ended EXERCISE events; log to Gym Log; write check-in flag |
| Step 0j | `checkFitnessConsistency_()` / `checkFitnessTravelGap_()` | Fitness weekly target check + travel-period gap detection |
| Step 0k | `autoRestockItems_()` / `generatePantryFlags_()` | Pantry EMA-based restock predictions + trip-overlap flags |
| Step 0l | `inferCapacityMode_()` | Score tomorrow's calendar load → set capacity mode (light/normal/busy) |
| Step 0m | `checkContracts_()` | Flag contracts approaching expiry or within notice period |
| Step 0n | `checkHealthAppointments_()` | Flag overdue or upcoming DR: calendar appointments |
| Step 0o | `checkMonthlyReview_()` | Generate monthly life review on the 1st of each month |
| Step 0q | `checkCrossPatternFlags_()` | Evaluate 7 cross-domain compound patterns |
| Step 1 | `getUpcomingEvents()` + `getOpenTasks()` + `getSummaries()` + `getSharedInterestLedger_()` | Collect all data for Claude |
| Step 1b | `suggestDueDates()` | Suggest due dates for undated tasks (writes back to sheet) |
| Step 2 | Skip check | Skip Claude call if all three data sources are simultaneously empty |
| Step 3 | `generateFlags()` | Build Claude prompt → call claude-sonnet-4-6 → parse flags |
| Step 4 | `writeFlags()` | Write flags to Flags tab with exact + fuzzy deduplication |
| Step 4b | `recordFlagsGenerated_()` | Record generated flag keys in SignalLearning for engagement tracking |
| Final | `sendSlackLog_()` | Post run summary to #vera-logs (flag counts, step warnings, elapsed time) |

---

## Triggers

| Function | Schedule | Purpose |
|----------|----------|---------|
| `nightlyRun` | Daily at 11 PM | Main intelligence pipeline — all 17+ steps |
| `morningNudge` | Daily at 7 AM | Morning briefing email with flags, tasks, and calendar summary |
| `hourlyCheck` | Every 1 hour | Anticipator reminder rules + Weekend Planner (Wednesday 8am) |
| `checkFlightStatuses_` | Every 15 minutes | Real-time flight status polling via AviationStack for flights within 24h |
| `runEmailScan_` | Every 30 minutes | Travel email inbox scan (gated by `email_parser_enabled=true` in Config) |

All triggers are installed by `setupTriggers()`. The function is safe to call multiple times — it deletes existing VERA triggers before recreating them to prevent duplicates.

> **Warning:** `runEmailScan_` can generate up to 144 Claude API calls per day when enabled. Only enable it when actively processing a travel email backlog. Disable when done.

---

## Running Things by Hand (`TestBench.js`)

Everything above runs on a schedule. **`TestBench.js` is the index for running
any of it now**, from the Apps Script editor. Open the file, scan the sections,
pick a `tb*` function from the Run dropdown, read the Execution log.

It exists because the Run menu lists 200+ functions, so it is a haystack rather
than a menu. Most entries are one-line callouts — the implementations stay in
the files they belong to, and nothing is reimplemented here.

| Section | Entries |
|---------|---------|
| 1. Health & connections | `tbApiHealth`, `tbSystemHealth`, `tbOwnerToken` (logs the owner's dashboard token, `VERA_WEB_TOKEN`), `tbWeather`, `tbClaude`, `tbSheetIntegrity`, `tbCalendarAccess` |
| 2. Daily & weekly emails | `tbNightlyRun`, `tbMorningNudge`, `tbWeekendMemoDryRun`, `tbWeekendMemoSend`, `tbWeeklyTrendReview`, `tbHourlyCheck`, `tbDailyDiscovery` |
| 3. Travel | `tbTripIdentity`, `tbAdoptTripKeys`, `tbSeedTripLatches`, `tbPreTripBriefing`, `tbTravelDayBriefing`, `tbTravelDayMap`, `tbMapsStaticKey`, `tbLoungeAccess`, `tbPostTripCapture`, `tbTripLessons`, `tbTripDecisions`, `tbGeneratePacking`, `tbGenerateDiscoveries`, `tbTripContext`, `tbTripPlaces`, `tbFlightStatus` |
| 4. Data & trackers | `tbMealPlan`, `tbMealPlanCleanupPreview`, `tbMealPlanCleanupRun`, `tbPerkEventPurgePreview`, `tbPerkEventPurgeRun`, `tbPTO`, `tbGym`, `tbFitness`, `tbPantry`, `tbShopping`, `tbImportantDates`, `tbFinancialGoals`, `tbNetWorth`, `tbCareer`, `tbWishLists`, `tbProjects`, `tbProjectHealth` |

### Knobs

**Apps Script cannot pass arguments from the Run menu.** Anything that needs a
date, a window or a trip is therefore a constant at the top of the file — edit
it, save, then run.

| Knob | Effect |
|------|--------|
| `TB_DATE` | `'yyyy-MM-dd'` — the travel-day briefing treats this as today, so you can preview a trip day that is not today. Blank = the real today. |
| `TB_PRETRIP_HOURS` | Widens the pre-trip departure window, in hours, to reach a trip further out than the configured 48. `0` = use `pretrip_briefing_hours`. |
| `TB_CAREER_DRY_RUN` | `true` makes `tbCareer` only preview what the one-time Career migration would copy, writing nothing. Counts only. |
| `TB_TRIP_LABEL` | Which trip `tbGeneratePacking` / `tbGenerateDiscoveries` target. Blank = the next upcoming one. |
| `TB_AIRPORTS` | `'TPA,IAD'` — airports for `tbLoungeAccess`, first treated as the departure. Set it to check lounge matching on a day with no trip; blank = scan the itinerary. |
| `TB_LESSON_TRIP` | `'Orlando, Florida\|Family\|beach'` — a made-up trip for `tbTripLessons` to match lessons against, as `destination\|context\|activities`. Any part may be blank. Blank overall = list every lesson without matching. |

### These send for real

With two exceptions, the entries do the real thing: real emails, real Slack
pings, real calendar events.

Where a once-per-trip or once-per-week guard would otherwise make a second run
silently do nothing, the wrapper **clears that guard first and says so in the
log** — `tbWeekendMemoSend` clears the 6.25-day cooldown row, and
`tbPreTripBriefing` / `tbPostTripCapture` delete the matching Flags rows,
because `writeFlags()` fingerprints against every flag ever written. A test that
quietly no-ops is worse than no test.

The two exceptions are **`tbWeekendMemoDryRun`**, which builds the whole memo,
logs the prompt and the finished text, and sends nothing — it would otherwise
write anti-repeat history that skews the next real memo — and **`tbProjects`**,
which writes a throwaway test project whose rows you should delete afterwards.

---

## Flag System

### Urgency Levels

| Level | Colour | Meaning |
|-------|--------|---------|
| **High** | Red tint (`#ffe4e4`) | Requires attention within 24 hours |
| **Medium** | Yellow tint (`#fffbe4`) | Should be addressed this week |
| **Low** | Green tint (`#e4ffe8`) | Informational; act when convenient |

### Flag ID Format

`FLAG-YYYYMMDD-NN` where `NN` is a random two-digit suffix (10–99). The random suffix ensures uniqueness across multiple flags generated on the same night.

### Deduplication

Before writing a new flag, `writeFlags()` checks all existing flags (regardless of state) against two fingerprints:

1. **Exact fingerprint** — `source + flag text` combined hash. Prevents identical flags from being re-written.
2. **Fuzzy 60% token overlap** — the flag's machine-readable `key` is normalised (month names and standalone numbers stripped), tokenised on underscores, and compared against all existing key-based fingerprints. If 60% or more tokens match, the flag is considered a date-drifted duplicate and is skipped (e.g. `verizon_bill_march_13` vs `verizon_bill_march_14`).

### Lifecycle

```
created → [3 days] → escalated (Medium→High) → [7 days] → escalated (High stays High)
                                                          ↓
                        acknowledged / snoozed (N days) / resolved
```

Escalation is performed nightly by `escalateAgedFlags_()` (Step -1). Snoozed flags are re-surfaced automatically when `Snoozed Until` date has passed.

### Flag Sources

Claude AI · Pattern Recognition · Health Tracker · Contracts · Pantry · Fitness · Gym Tracker · PTO · Pre-trip Briefing · Post-trip Capture · Monthly Review · Important Dates · Pacing · Email Parser

---

## Travel Module

### Itinerary Event Types

The following types are supported in the `add_itinerary_item` chat action and `Itinerary` tab:

`flight` · `train` · `cruise` · `ferry` · `hotel` · `dining` · `museum` · `beach` · `show` · `spa` · `skiing` · `snorkeling` · `theme_park` · `shopping` · `market` · `manual`

### Trip Lessons — what one trip teaches the next

A Florida beach trip was packed without a hat or a water bottle. Two separate
things were wrong, and the second shapes the whole design:

1. The packing prompt's beach hint listed *"swimwear, water shoes, dry bag,
   reef-safe sunscreen"* — it named neither.
2. That hint only fired when an **itinerary row was typed `beach`**. `activityTypes`
   is built from itinerary row types, not from the trip's name or context. With no
   beach-typed row, the hint never ran at all. **Fixed at the source:** the hints now
   also read the trip's Characteristics, so a trip marked `beach` gets beach guidance
   whatever its itinerary contains. The same applied to the ski, cruise, outdoors and
   theme-park hints, which all had the identical weakness.

The capture half already half-existed: debrief question 3 has always asked *"anything
you'd skip or do differently?"*, and the answer went into the Shared Interests ledger
— which `Interests.js` and the recap email read, and **nothing that plans a trip ever
did**. The loop was built on one side only.

**A lesson is a scoped rule, not a diary entry.** It lives on the `Memory Log` tab as
a `trip_lesson` row, with two columns no other event type uses:

| Scope | Fires on | |
|---|---|---|
| `trait:beach` | any trip marked with that **characteristic** | **prefer this** |
| `always:*` | every trip | |
| `context:Family Trip` | trips with that Trip Context — who you are with | |
| `destination:florida` | trips to that place, matched either way round so stored `florida` catches `Orlando, Florida` | narrow fallback |
| `activity:beach` | trips with an itinerary row of that `type` | narrower still |

> **A lesson generalises over the kind of trip, not the place.** The hat and the water
> bottle have nothing to do with Florida — they are about *beach trips*, and should
> fire for Hawaii or Greece too. Scoped `destination:florida` the lesson only ever
> helps on a return visit to the same state; scoped `activity:beach` it would have
> missed the original trip *for exactly the same reason the hint did*, since both
> read itinerary row types and no row was typed `beach`.
>
> `destination` survives because some lessons really are about a place — *"leave 30
> min earlier for ORD"*, *"tipping works differently in Japan"*. It is the wrong
> default, not a wrong idea. The debrief now offers `trait` first and names
> `destination` as the narrow fallback.

**Trip Characteristics** are what `trait` matches against: a `Characteristics` column
on `TripMeta` holding `beach, city` — multi-value, because Miami is both and forcing
one would make the field lie. The vocabulary is `beach · city · resort · ski ·
outdoors · roadtrip · cruise · themepark`, and `normaliseTripCharacteristics_` drops
anything outside it, since a characteristic nothing can match is indistinguishable
from a typo.

This is a **different axis from Trip Context**, which is `Anniversary Trip · Business Trip
· Family Trip · Girls Trip · Solo Adventure` — entirely *who you are with and why*.
A beach trip is a beach trip whether it is an anniversary or a family holiday.

Set them from the chips under the trip briefing in the dashboard, or in Chat with
`set_trip_characteristics`. Seeding is a deterministic keyword scan of **the trip
briefing** — the field that already says what the trip is actually for, so *"beach
week with the family"* suggests `beach`. No Claude call: explainable, free, and wrong
only by omission, which is why it is a suggestion and the field stays editable. The
trip *label* is deliberately never scanned — "Florida Trip" does not say beach, and
guessing a trip's character from its name is the move that already failed.

> **A blank Characteristics field is the one real hazard.** It reads exactly like
> "not a beach trip", so every `trait:` lesson silently says *no match* for a reason
> that has nothing to do with the lesson. It is therefore reported rather than
> inferred: the chips say so when empty, `webGeneratePacking_` returns
> `characteristicsMissing` with what the briefing suggests, and `tbTripLessons()`
> prints a note.

`Category` decides who reads it back: **Packing** reaches the packing prompt,
**Dining** and **Activities** reach the recommendations prompt. **Logistics** and
**Other** are captured and visible in chat but injected nowhere — a vague lesson
cannot quietly distort a generator.

In both prompts the block sits **above** the rules, not after them: a lesson exists
because the generic rules already failed once. In recommendations it sits before the
search instruction, so what you rejected shapes the search rather than being applied
to its results. Both lookups are non-fatal — an unreadable Memory Log costs you the
lessons, never the list.

**Lessons do not age out.** `pruneMemoryLog_` deletes rows older than
`memory_log_retention_months` (default 12) and now skips `trip_lesson`. Everything
else in that log records something that happened and has served its purpose a year
on; a lesson is a standing rule, and deleting it on its first birthday would silently
undo the thing it was written for. Retire one by deleting its row.

An unparseable scope is **refused at the door** — `logTripLesson_` returns an error
Chat surfaces, rather than writing a row every reader would ignore. Treating it as
"applies to everything" would push it into every prompt forever.

Check your work with `tbTripLessons()` (set `TB_LESSON_TRIP`), which lists every
lesson, says which would fire for a made-up trip, flags any unparseable scope, and
prints the exact block each prompt would receive. The failure mode is otherwise
silent: a lesson scoped to something your next trip won't match is indistinguishable
from no lesson at all.

### Pre-trip Briefing

48 hours before departure (configurable via `pretrip_briefing_hours`), VERA generates a High-urgency flag containing: destination weather, all flight legs with confirmation numbers, full itinerary overview, cancellation deadlines, and packing list completion percentage. Fires exactly once per trip via the flag key deduplication system.

### Travel-Day Briefing — where flight times come from

The day-of email reads its itinerary from **`webGetItinerary_`**, the same
function the dashboard's Active Travel Card uses, called with no second argument
so its per-event timezone pass runs. That pass formats each departure in the
event's own `start/timeZone` and each arrival in its `end/timeZone`, which is the
only reason the card has always shown the right clock.

The briefing used to run its own `CalendarApp` pull, format both ends in the
script zone, and write `dep_scheduled` / `arr_scheduled` as `.toISOString()` —
**UTC instants** — into metadata that the Claude prompt then labelled "local to
the origin/destination airport". It also scraped the destination IATA code from
the event **title only**, so `Flight to Washington (UA 1370)` yielded nothing.
Handed a UTC instant under a false label and no destination, Claude converted the
departure correctly and echoed the raw UTC clock for the arrival: a real email
showed `6:47 PM (TPA) → 1:03 AM (unknown)` for the flight its own schedule
section, four lines below, printed correctly as `18:47 – 21:03`.

**Measured, not generated.** `USEFUL TO KNOW` fields that are facts are computed
server-side and overwrite the model's answer unconditionally after the call:

| Field | Source |
|---|---|
| `dep_local`, `arr_local` | `webGetItinerary_`'s per-zone times, formatted 12-hour |
| `origin_code`, `dest_code` | the itinerary row — description **and** title |
| `tz_offset_hours`, `tz_offset_label` | the two IANA zones, evaluated **on the flight date** so August gets DST and January does not |
| `distance_miles`, `haul_category` | haversine over Open-Meteo geocoder coordinates (keyless, cached 6h) |
| `daynight_pct_day` | still the model's estimate — clamped 0–100 |

Zones come from the calendar where it supplies them and from the geocoded city
otherwise; the calendar's are exact, so they win. City centroids carry a 10–40 km
error, irrelevant at the rounding the email prints.

**Nothing prints a number whose input was unknown.** `tz_offset_hours` stays
`null` rather than becoming `0`, and every renderer gates on it. The dashboard's
recovery card shows an explicit *"timezone shift unknown"* state — previously the
`|| 0` coercion set its recovery window to zero days and the panel silently
disappeared on every day after a flight. A known departure time also survives an
unknown arrival: the times row is an OR, not an AND, and names the missing half.

### Lounge Access — five gates, and why it was silently empty

The travel-day email's `LOUNGE ACCESS` section **never rendered, on any email ever
sent.** An orphaned paragraph of `buildTravelDayPlainText_` had been spliced into
`getLoungePerkPrograms_`'s body, referencing `narrativeData` and `lines` — neither
in scope. Every call threw `ReferenceError`, the function's own catch returned
`[]`, and the section vanished. Nothing logged.

That was gate 1 of five. Each one now names itself in the execution log:

| Gate | Requires |
|---|---|
| 1 | `getLoungePerkPrograms_` returns without throwing |
| 2 | a `Card Perks` row whose **Perk** text names a lounge program |
| 3 | an IATA code from `metadata.origin`/`dest`, or a bare 3-letter code in **Location** |
| 4 | Claude names a lounge it is confident about |
| 5 | the reply fits the token budget and parses |

**Gate 2 is the one to check first.** `populateCreditCardHub_` seeds exactly one
matching perk (`CP-15, AMEX Platinum, Priority Pass`) and **aborts entirely if the
Credit Cards tab already has a data row**, so a sheet whose cards were entered by
hand never got it. This is a sheet fix, not a code fix.

**Programs recognised** — one ordered table, so matching and labelling cannot
disagree: Centurion Lounge · Priority Pass · Capital One Lounge · Delta Sky Club ·
United Club · Admirals Club · Escape Lounge · Plaza Premium · Global Lounge
Collection. Anything else containing "lounge" or "airport club" keeps its own perk
name rather than being dropped. A perk naming two programs yields **both** — the
old first-match cascade reported one. Airline clubs were previously invisible:
`Delta Sky Club` contains no "lounge" substring, so a row for it was discarded in
silence.

**It never shows an empty section.** When gates 1–3 pass but no lounge can be
named, the email lists the programs actually held plus today's airports and says
to check the program's app. An empty section is indistinguishable from the bug
above, which is precisely why it went unnoticed for so long.

**Lounge names are grounded in search, not recalled.** They used to come purely from
the model, and it invented them: a "Centurion Lounge Chicago O'Hare" at an airport
that has never had one, and the same at IAD. The prompt already said *"only include
lounges you are CONFIDENT exist — do not guess"*, and it guessed anyway, so that
paragraph is gone; stronger wording was never going to be the fix.

`searchLoungeCandidates_` runs a general `<CODE> airport lounges list` query per
airport — the shape that surfaces pages actually enumerating lounges — then one per
programme, phrased so a name already containing the word does not produce
`Centurion Lounge lounge DCA airport`. General queries go first so a capped run keeps
the informative ones; 12 queries max, cached 24h. The prompt then asks the model to
pick from those results rather than to remember. The guard that actually holds the line is deterministic,
in `validateLounges_`:

**Two ways in, and both are needed.** A lounge is kept when it passes the cheap
rejections **and** either:

- **its name appears verbatim** in the snippets retrieved for *its own airport* —
  `loungeNameIsGrounded_`, normalising both sides to lowercase alphanumerics. Free,
  deterministic, and how a proper noun like `The Club DCA` gets through. Per-airport
  on purpose: a real name from one airport must not vouch for a fabrication at
  another; or
- **its (programme, airport) pair verifies** — `verifyLoungeProgramAtAirport_` runs
  one targeted search and takes a one-word `CONFIRMED` / `NOT_FOUND` / `UNKNOWN`
  verdict, cached 24h. **`UNKNOWN` is not a yes.**

The second path exists because the first had a false negative: `The Centurion Lounge
at Ronald Reagan Washington National Airport` is real, but it is a *description*, not
a string any snippet contains — and it was being rejected by an arbitrary 60-character
cap before grounding even ran. The cap is now 100 and runs *after* grounding.

Equally, the pair check cannot replace the string check. `Centurion Lounge` appears in
ORD's results too, inside a list of cities that does not include Chicago — so no
substring test can separate *"there is one here"* from *"they exist, elsewhere"*, and
no model verdict alone should be the only guard. Keeping both is the point.
- A name containing a parenthetical or a hedge is **not a name** — the real run
  produced `"The Salon at O'Hare (United Polaris Lounge excluded; check current
  PP-participating lounges)"`.
- `hours`, `guest_limit` and `access_window` that say *"Varies by lounge"* or
  *"check the app"* are **nulled, not printed**.
- The airport and programme must be ones we asked about; the card always comes from
  the Card Perks tab, never the model.
- **The tip is cleared whenever anything was dropped.** It is written against the
  pre-validation list, so it once recommended the very Centurion Lounge that had just
  been removed — the same invention returning through a different field.

Every drop is logged with its reason, and `tbLoungeAccess()` prints them.

**Without `VERA_SEARCH_API_KEY` there are no names at all.** No candidates means no
model call — the section shows the programmes you hold and the airports in play, and
stops. The failure mode is silence, never fiction. The caveat line stays even when
names verify: a search snippet is not an official feed, and hours move.

**`tbLoungeAccess()`** walks the gates in order and stops at the first failure,
printing every `Card Perks` row with its matched program or why it missed, the
airports found and the row each came from, and Claude's raw reply before parsing
— the only way to tell gate 4 from gate 5. Set `TB_AIRPORTS = 'TPA,IAD'` to run it
on a day with no trip.

### Flight Status Monitor

`checkFlightStatuses_()` runs every 15 minutes. It scans the Itinerary tab for flight rows with a flight number, plus Google Calendar for events matching the airline-code + number pattern. From 6 hours before a flight's departure until it leaves, it queries the AviationStack API. Results are stored in the Itinerary sheet metadata column (JSON) and in Script Properties (`FLIGHT_STATUS_CACHE`). The dashboard merges both sources via `?action=flight_statuses&tripKey=...`.

Spacing per flight: 1–6h before departure → every 60 minutes; under 1h → every 15 minutes (`flight_status_poll_minutes` can only space them further). A 429 rate-limit response triggers a 2-hour backoff (or a 30-day backoff if the monthly quota is exhausted).

**Staying inside the plan.** Every call to AviationStack counts against the plan's month (the free plan is 100), including the empty answers it gives for a flight it has no data for yet. The System Log showed what used to happen: an empty or failed answer wasn't written down, so the 15-minute trigger asked again every run, all day (96 lookups on Oct 21, all empty), and a refresh from the dashboard skipped the spacing and the quota pause. Now:
- **Every try is remembered.** An Itinerary row keeps `flight_attempt_at` in its Metadata; a calendar flight keeps `attemptAt` in `FLIGHT_STATUS_CACHE`. The spacing above counts from the last try, good answer or not, so a flight costs at most about 10 lookups on its travel day.
- **↺ and the dashboard's own fill-in** wait during a backoff, and skip a flight tried in the last 10 minutes. The ↺ line says why ("Checked a few minutes ago", "paused until …", "this month's lookups are used").
- **A monthly count.** Each real call is counted in the `AVIATIONSTACK_USED` Script Property (`yyyy-MM:n`; a new month starts at 0). At the budget, `flight_status_monthly_budget` (default 100, on Feature Flags › Flight status checks), nothing more is asked until the 1st. The System Log says so at 80% and at 100%, and the Flight status row shows "Lookups this month: N of 100".
- `debugFlightStatusScan` tests one flight, with no second raw call.

### Post-trip Capture

1 day after a trip ends, VERA fires a prompt flag. Responding via chat triggers a structured 5-question debrief: restaurants worth revisiting, trip highlights, things to skip next time, Victoria's highlights, and whether to go back. The chat backend auto-logs interests, countries visited, and bucket list updates.

### Email Parser

`runEmailScan_()` (every 30 minutes, gated by `email_parser_enabled=true`) searches Gmail for travel confirmation emails using a broad query covering flights, hotels, reservations, e-tickets, and check-in confirmations. Emails are batched and sent to Claude for confidence scoring. Emails scoring above 0.85 are auto-processed into itinerary rows; those scoring 0.60–0.85 are held pending manual review with a flag; those below 0.60 are silently discarded. All processed emails are recorded in the `Processed Emails` tab for deduplication.

### Calendar Title Prefix

Trips in Google Calendar should use the prefix `TRIP:` in the event title. VERA's itinerary tab uses a `Trip Key` format of `YYYY-MM-DD|Trip Label` (the departure date + a descriptive label).

---

## Finance Module

**New year, set up by you (YearSetup.js).** From Dec 1 the nightly writes one flag, "Set up <next year>", listing what only you can type: the FSA/HSA limits (`fsa_limit_<y>` …), the HSA plan (`hsa_annual_<y>`), and Ramadan's start date when `HP_RAMADAN_STARTS_` runs out. Until a limit is typed, the newest earlier one is used and the card says "2026 limit, 2027 not set". Budget keeps last year's HSA plan until `hsa_annual_<y>` is set (its HSA editor shows "not set up yet" and **Set up <year>**), and in January the HSA card shows last year, finished, with "2027 isn't set up yet" and **Set up 2027** until a 2027 account row exists. Goals open on this year from Jan 1, with year chips for other years; through January last year's goals sit under the board with how each ended, for a review.

### Transactions Sheet

Financial transaction data lives in a **separate** Google Sheet (not a tab in Life OS), identified by the Config row `transactions_sheet_id`. Data format matches the Empower CSV export: Date, Account, Description, Category, Tags, Amount. This separation keeps sensitive financial data isolated from the main Life OS sheet.

### Simple Ass Tracker (SAT) Budget Integration

The SAT budget sheet is read via the Config row `sat_sheet_id`. VERA reads the `Tracker` tab and supports both horizontal layouts (column-per-person) and vertical layouts (section-per-person). Budget metrics (net income, fixed expenses, shared expense splits) are surfaced in the Finance Overview dashboard and included in the nightly Claude context.

### Finance Overview Dashboard

Four bento cards on the Finance tab:

1. **Income vs. Spend** — net income from SAT vs. actual spend from Transactions
2. **Category Breakdown** — top spending categories this month
3. **Bills Status** — upcoming bills, paid/unpaid, due-day countdown
4. **Cashflow Timeline** — projected cashflow based on recurring bills and income

### Accounts: keep at least

**Finances › Accounts** (`AccountsTab`, `Accounts.js`) shows no balances. It shows **this month's transfers** to Joint first (the joint accounts' minimums, split by the Summary split), a warning for **bills with no account** with **Assign**, and a compact card per account with its owner pill (A / V / J) and **Keep at least**: its bills (monthly and more often; bi-weekly as 26/12), **~estimated** bills with no amount (the average of their last 3 payments in the transactions sheet, read only, matched by the bill's words or a Config alias), and yearly, semiannual and quarterly bills **set aside monthly**. One-time bills and income don't count; a bill with neither an amount nor a payment is listed as "with no amount yet". Tap a card for its bills; ✎ moves a bill to another account.

| Route | Params | What it does |
|---|---|---|
| `bill_estimates` | — | For bills with no amount: `{ bill: { amount, count, months } }` from the last 12 months of transactions |

### Finances › Budget (`BudgetTab`, shared verbatim by both dashboards)

The month at a glance on top: four summary figures in whole dollars (take-home together, shared costs, into Joint Checking, left over), where each paycheck goes (a bar per person with the settle-up), the household's take-home and shared costs by category (donuts), shared costs by type with the set-asides, and the checks (Joint in − out, bills missing a field, settle-up, whether VERA's figures match the sheet, the HSA plan). Below, the sheet's six sections in its order, each a row that opens and closes (remembered in `vera_budget_open`); Bills and Split start open. On a phone (under 640px) a table becomes a list (label, then the figures under the column names) and each bill a card.

**Add a bill** and **✎** on a bill open a form (name, monthly, category, Type, For, Paid by, Kept as) with **What changes** worked out before saving; **✎** on a figure opens **Change a value**. Figures the sheet works out (taxes, take-home, totals) have no ✎. **What if** turns the inputs into fields (a paycheck line typed per paycheck), reruns every sum, and can **Save as a scenario** or **Write these to the sheet** (listed first, then written per paycheck or per month). A change can be typed as a % (`bgPctOf_`) and can start in a later month (`starts`, `bgStarted_`); **＋ Add a line** adds a line the sheet doesn't have (`bgWithExtras_`, from its month, never written). **Through the year** (`bgYearStrip_`) shows left over or spending (`bgSpend_`) for the next 12 months against the sheet today, **What moves** (`bgMoves_`) lists each changed category and each person's own bills, and a line gives the split by take-home pay (`bgFairSplit_`). Write sends only changes that have started; a saved scenario keeps its start months (`_starts` in Changes JSON).

### Finance overview: transfers and Joint checkpoints (`JointPlan`, shared verbatim by both dashboards)

Both come from Household Split through the `budget_tracker` route (`webGetTrackerBudget_`, now built on the Budget engine). **Transfers**: each person's share of shared costs (the sheet's split; change it on Budget), less what's taken from their pay and what's on their own card, → Joint Checking and → shared savings, and the settle-up. **Checkpoints**: month by month for the next 12 (`bsCheckpoints_`, BillSchedule.js), the Joint bills due by the 1st (days 1–7), the 8th (8–20) and the 21st (21+), and what Joint must keep from each day to the month's end. A month with a quarterly, twice-a-year or yearly bill is starred and shows its full payment. Cadence comes from the Bills page, so the two never disagree.

**Amounts.** Household Split's Monthly column is a month's worth: a quarterly bill's payment is 3 of them, twice a year 6, yearly 12, every 2 weeks 12/26 (`bsWithCadence_`, `fromMonthly`). Bills shows the payment with "$X a month" under it.

**Bill Schedule cells.** Paid, Cadence and Starts are written as plain text, because Google Sheets turns a typed "2026-08" into a date; a cell that already became a date reads back as yyyy-MM (`bsCellText_`). A row saved under an old tracker name ("Utilities - Water") is renamed to the current one ("Water") the first time the bills are read (`bsRenamePlan_` / `bsMigrateNames_`, logged).

### FSA & HSA: the HSA is a plan, put in a paycheck at a time (`HealthAccounts.js` `haHsaView_`)

On an HSA row, **You** and **Employer** are the plan for the year. The money goes in a paycheck at a time, so what's in **so far** is the plan × the paychecks paid this year ÷ paychecks a year (26, or Config `hsa_paychecks_per_year`): nothing before the plan year starts, all of it after it ends. The card (and the Finance overview's FSA & HSA line) shows what's in so far of what's planned, the paychecks so far and what's still to come, and the room the plan leaves under the yearly limit. **Update balance** on an HSA changes only the balance; the plan is changed with **Edit**.

### Bills Tab

The `Bills` tab tracks recurring bills: bill name, amount, due day, frequency, category, account, paid status. VERA flags unpaid bills approaching their due date via the Anticipator. A bill marked Autopay in Bill Schedule counts as paid whenever it's due (`bsBillRows_` fills Paid and adds an Autopay column), so it gets no tick and no reminder. The chat interface can mark bills paid, add new bills, and delete bills by row number.

**How often a bill is due (`BillSchedule.js`).** Bill Schedule's `Cadence` and `Starts` columns hold it:
- **Monthly:** blank, the default.
- **Bi-weekly:** `Starts` is one payment date (yyyy-MM-dd), and VERA counts every 14 days from it.
- **Quarterly, Semi-annual, Annual:** `Starts` is the first due month (yyyy-MM). The bill is due on its due day only in months a whole cycle from it.

The tracker's amount is **each payment**:

| Helper | Gives |
|---|---|
| `bsDueDates_(entry, month)` | a month's due dates |
| `bsNextDue_` | the next one |
| `bsMonthlyShare_` | the payment × 1, 26/12, 1/3, 1/6 or 1/12 |

`bsBillRows_` writes the real label into Frequency, so Accounts' "Keep at least" sets aside the right share. It also adds three columns after the old layout: this month's **Due Dates**, the **Paid Dates** (bi-weekly) and **Next**.

Every reader that means "due this month" skips a bill with no due dates there, through `bsRowDue_`: the bill nudge, the evening check-in, cashflow and Joint through the month.

A bi-weekly bill's Paid cell holds the dates paid (the last 60 days). `bills_toggle` takes `line` and `date` to tick one payment. Tested by `test_billcadence.js` (with `ctl_billcadence.js`) and `test_billcadence_ui.js`.

---

## Health & Wellness Module

### DR: Prefix Convention

Health appointments are tracked entirely via Google Calendar — no separate sheet tab. Title format:

```
DR: Ahmed - Annual Physical
DR: Victoria - Dentist Cleaning
DR: Ahmed - Eye Exam - Dr. Patel
```

If no ` - ` separator is present, person defaults to "Ahmed". The third segment (after a second ` - `) is treated as the provider name. The event description may contain `interval:N` to override the default check interval (in months) for that appointment type.

Full interval defaults — see the [Health Appointment Tracker](#nightly-flag-generation-claude-ai) section above.

### Gym Log

`GymTracker.js` logs sessions to the `Gym Log` tab by scanning calendar events with `EXERCISE` anywhere in the event description. Sessions can also be manually logged or backfilled via the dashboard. The weekly consistency checker fires on the configured day (default Wednesday) if the session count falls below `fitness_weekly_target`.

During active trips, `checkFitnessTravelGap_()` checks whether any gym sessions were scheduled for the trip interior days. If not, it offers to auto-schedule them via a flag.

### Morning Routine

The `Morning Routine` tab holds a configurable checklist. Each item has an ID, label, sort order, and checked/checked-at fields. The nightly run resets all items to unchecked. Items can be added, reordered, or deleted via the dashboard; VERA can generate a personalised routine via `?action=generate_morning_routine`.

**Two lists** (`Routine.js`): a **`List`** column after Added Date (named on first write) says **Weekday** or **Weekend**; an item with no list (from before) shows on both. **Health › Morning Routine** opens on today's list (Saturday and Sunday are Weekend), with a ring of what's done, ticks, adding to this list or both, **✨ VERA makes my weekday / weekend** (only VERA's items on that list are replaced; the weekend prompt is a slower morning) and a **Reorder** mode (↑ ↓ within the list, × to remove). No minutes per step.

### Prescriptions

**Health › Prescriptions** (`PrescriptionsTab`, `Rx.js`): a **Both / Ahmed / Victoria** switch, counters (active, refill within 7 days, overdue), each prescription with a supply meter (days left of its Days Supply), the refill countdown, the pharmacy and doctor, the Rx number with 📋, **✓ Refilled today** (Last Filled today; the next Refill Date is today + Days Supply, else the last gap between fills) and Pause; paused ones fold away. The nightly `checkRefills_` raises a flag 7 days before a refill (Medium; High once overdue) that closes when the date moves on, and Victoria's refills due within 7 days also show in **Needs you on her lite Today** (the shared NeedsYou block, given the prescriptions).

The `Prescriptions` tab tracks active medications for Ahmed and Victoria: medication name, dosage, frequency, doctor, pharmacy, Rx number, last filled date, refill date, and days supply. VERA's chat can add prescriptions and mark refills. Upcoming refill dates are surfaced in the chat system prompt for proactive reminders.

---

## People & Relationships Module

### Important Dates

The `Important Dates` tab stores birthdays, anniversaries, and meaningful dates with: ID, Date (MM-DD for recurring), Label, Person, Recurring flag, Lead Time Days (default 30), Notes, and Last Actioned Year. VERA generates advance-warning flags within the lead-time window and automatically marks items as actioned each year after flagging. Those are for the people you buy for, the ones with a card in **Gift Ideas** (the Gift People tab), and for dates with no person; anyone else gets a single Low note on the day (`importantDatesWantsReminders_`). Days are counted from midnight, so a date that is today still reads as today in an afternoon run.

**People › Important Dates** (`DatesHome`) opens on the **next 30 days** as cards with a countdown, who, and the age someone turns or the anniversary's years (when the date has a year); a birthday or anniversary within 14 days with no open gift idea says **No gift idea yet · Add one**, which opens Gift Ideas. **By month** lists the next 12 months; **By person** is the full editor (add, edit, rules, calendar import) as before. The nightly `checkNoGiftIdea_` (`GiftNudge.js`, after `checkImportantDates_`) raises a **Low flag** for the same case, which closes once an idea is added.

### Auto-sync from Joint Chaos Calendar

Nightly Step 0a scans the "Joint Chaos" shared Google Calendar for birthday events in the coming year (it was 30 days, so a birthday added just after it passed waited eleven months). Any birthday not already in the Important Dates tab, by the person's whole name, is auto-added with recurring=true and a 30-day lead time. The calendar name match is case-insensitive; if no "Joint Chaos" calendar is found, the step is skipped gracefully.

### Gift Ideas

The `Gift People` tab holds one row per person (default: Ahmed, Victoria). The `Gift Ideas` tab holds individual ideas linked to a person. The dashboard People tab shows per-person idea lists. Chat can add ideas via natural language.

**Price, link, bought, given** (`Gifts.js`): the Gift Ideas tab gains **`Price`**, **`Link`**, **`Given On`**, **`Occasion`**, **`Bought On`** and **`Give On`** after Added Date (named on first write). An idea walks **idea → bought → given**: 🎁 asks for the occasion (the next one filled in) and **🛍 Bought** keeps it for that occasion with its day as Give On (only when it's the filled-in occasion); the bought chip reads "🛍 Board game · for Birthday 2026 · Sat Dec 26", with ✓ to give it now and ↺ to undo. The night after its Give On day, `giAutoGiven_` (after `checkNoGiftIdea_`) marks it given on that day. **✓ Already given** still skips straight to given. **Coming up** at the top lists the next 30 days' occasions for the people on Gift Ideas, each saying *No idea yet*, *Idea, not bought*, *Bought* or *Given*, with a Christmas card pointing to the Christmas lists from Nov 25; tap one to jump to the card. An idea that repeats something already given to that person says so ("⚠ Scooter helmet: you gave Scooter for Birthday 2025"). **People › Gift Ideas** orders people by their next occasion (Important Dates), shows each idea as a chip with its price and a ↗ link (tap to edit), and **🎁 Bought** keeps it as given with the occasion filled in ("Birthday 2026"); the card says **Last: …** and folds the given ones (↺ to undo). Near an occasion with no idea, the card says so. Fixed along the way: a new idea disappeared from the list after saving.

---

## Career Module

The Career tab (issue #216, `Career.js`) answers one question per subtab: North Star, Readiness, Evidence, Pipeline, Network, Market, Brand and Exchange, plus a **How it connects** view of the three systems (PIES, VERA, the job agent) and every crossing between them. Its data lives in VERA's sheet:

| Tab | Purpose |
|-----|---------|
| `Career Ladder` | Rungs per track: reached / current / next / future, with company and move type |
| `Career Criteria` | Readiness criteria: shared core + per track, with marked overrides |
| `Career Evidence` | Evidence items tagged to criteria (manual, baseline, PIES-BRIEF) |
| `Career Intents` | 3–5 intents, exported to PIES each quarter |
| `Career Package` | The current comp package, one row per "as of" month |
| `Career State` | Key/value JSON: North Star, brand, sync and import state |
| `Career Suggestions` | Quarterly criteria suggestions from the job agent's matches |
| `Career Contacts` | Network contacts (replaces `Career Network`) |
| `Career Exchange Log` | Every payload pasted in or copied out |
| `Career Role Matches` | Roles found outside the alerts, in through Exchange |

The six v1 tabs (`Career Position`, `Goals`, `Progression`, `Development`, `Wins`, `Network`) were copied once and are hidden, never deleted. The job agent's sheet and the Wins bank doc are reached through the Config rows `career_alert_sheet_id` and `career_wins_bank_doc_id`; VERA writes only its own Settings cells, the Tracker's Status cell and new dated Wins bank tabs.

VERA's chat interface auto-captures career wins when Ahmed mentions launches, recognitions, or positive outcomes mid-conversation. Career context (current position, active goals, recent wins) is injected into the chat system prompt for proactive coaching.

---

## Home Front Module

### Household cheat sheet

Home Front › House › Household is the `HouseholdInfo` tab: Section, Subsection, Label, Value, Notes and LastUpdated, plus three columns added the first time you save a line: **`Private`** (Yes/No), **`Emergency`** (Yes) and **`Starred`** (Yes). Every line marked Emergency shows as a tile on the red **🚨 In an emergency** card at the top (its phone number tappable), and on the fridge sheet; every Starred line shows on the **⭐ Starred** card beside it, the lines you reach for most (tap ☆ on any line). A private value is masked (••••1234) until you tap 👁, and the sitter guide masks it too unless you include private lines. A line whose Private cell is blank is guessed from its label (IDs, account, policy and member numbers, PINs), the guide's old rule, so nothing that was hidden before shows; once you switch it, your choice wins (`hfGuidePrivate_`, shared by both dashboards).

The screen (as in the cheat sheet mockup) has search and the Both · person switch on one sticky row, a row of section chips with how many lines each, the sections as cards in up to three columns (each folds, with its line count), ⧉ copy and ☆ star on every line, insurance as small cards (company, plan, the member or policy number masked; tap one for its lines), common lines you don't have shown as blank lines in their own section ("Not filled in · prints as blank space · ＋ Add"), the Kids, Pets and Sitter notes blocks as cards listing their lines, and ＋ Add a line, 🧲 Fridge sheet, 📄 Full copy, 🧾 Sitter guide and Open the sheet at the bottom; countdowns for date values ("Lease ends · in 7 months"), and a **re-check** chip on a section nothing has changed in for 12 months; **Still right ✓** (`household_section_checked`) stamps today on that section's lines. Tap a line to edit it in a sheet with the 🚨 In an emergency, ⭐ Starred and Private switches. Suggested lines for a section you don't have yet sit in a "Worth adding" row; **Hide suggestions ✕** puts them all away. A subsection whose lines name an active contract's company (or whose name matches it) links to Finances › Contracts ("Renews in 23 d · in Contracts"). The Print button is gone: the **🧾 Sitter guide** (Hosting) prints, copies and downloads a guide made from these lines.


### Cheat sheet: printing and new lines (#271 part 2)

On **Household › Cheat sheet** (`HouseholdView`), made on the device, nothing sent anywhere:

- **🧲 Fridge sheet**: one Letter page for anyone in the kitchen, built **only** from each line's fridge box and place, nothing guessed from labels. **HouseholdInfo** columns J–K and **Neighborhood Details** K–L (the main residence's neighborhood) are `Section` and `Section-Order`: the box a line prints in, one of `HH_FRIDGE_BOXES_` (**Address · Call · Nearby help · Shut-offs & safety · Guest Wi-Fi · Around the house**; HouseholdInfo.js and the dashboard keep the same list), and its place in that box. Blank = not on the fridge sheet. In a box, lines go by order (no order last), Household before the neighborhood on a tie, then sheet order (`hhFridgeModel_`). Address prints at the top for 911; **Guest Wi-Fi**'s first line is the network and its second the password (a big QR with the standard `WIFI:T:…;S:…;P:…;H:…;;` join code, `\ ; , : "` escaped). A private line never prints, except in Guest Wi-Fi. Every entry has one format: the name in bold, any address or detail small under it, the phone number on its own line (`hhFridgeVal_`); a value of several lines prints each line that way. A line with a box but nothing in it keeps its slot and prints nothing. Boxes size to what's in them (Around the house in two columns), and the page fits itself on one sheet, stepping the type down to 75% (9 pt names); if it still can't, the print page says so on screen. "Welcome to <nickname>" with a nickname on the main residence, else "🏡 Our home". The main residence's 📋 Cheat sheet tab in Homes prints the very same page; another home's own sheet (no box column) boxes its lines by section name, else Around the house (`hhBoxBySection_`). Set a line's box and order in the cheat sheet's line editor (🧲 Fridge sheet box), on a neighborhood line in its profile, or in the sheet; each line on screen shows "🧲 <box> · <order>".
- **Out of date:** printing remembers what was on it (`vera_hh_fridge_sig`, this device); when a line on it changes, the cheat sheet says "Your fridge sheet is out of date" with **Reprint**.
- **📄 Full copy**: every section and line with every number shown, and the home Wi-Fi as a QR, after ticking "I understand". A red "Private · every number shown" label; "Keep it in the safe or go bag; shred older copies."
- **Finding things:** the search bar stays on top; **Both · <name> · <name>** when sections are named per person ("Health – Pat"); a section folds from its header; three columns on a wide screen.
- **New lines** suggested when missing (they go on the fridge sheet only once you give them a box): Nearby Help (nearest ER, urgent care, Poison Control prefilled, police non-emergency, towed car?), fire extinguisher, first-aid kit, smoke & CO detectors, the guest Wi-Fi network and password. **Blocks** when they apply: 👶 Kids, 🐾 Pets, 🧑‍🍼 Sitter notes (codes and microchip numbers start private).

### Homes (`Homes.js`, `HomesView`, #271 part 1)

**Household › Homes**, beside the cheat sheet (📋 Cheat sheet | 🏠 Homes). A profile per property: the **main residence** (where you live; one at a time), a second home, a rental you own, shared ownership, one you're buying, and past homes (kept for good, folded at the bottom). Victoria sees the main residence and the homes marked "Victoria sees it"; only the owner changes anything.

- **First home:** with none yet, VERA offers to start the main residence from what it knows: Config `home_address`, an active lease in Contracts, the trash Tasks you made by hand (their nights → pickup days), and the HOA's holiday rule (Config `nb_trash_holiday_rule`, `nb_trash_holidays`). **Make it the main residence** links the lease and those Tasks; it makes none again.
- **Overview:** how it's yours, since/until, the address, the linked contracts (end dates, notice) and people. **Make this the main residence…** turns the old one into a past home (until the day before).
- **Contracts:** linked from Finances › Contracts, not copied: the Contracts tab gets a **Home** column on the first link. A home's lease is its linked contract named lease/rent (else its linked Housing one).
- **People:** People › People cards linked with a role (Landlord, Property manager, Caretaker, Co-owner, Agent, Neighbor) in the **Home People** tab; the phone and email come from People.
- **Trash:** pickup days per stream (Trash, Recycling, Yard waste), when bins go out, the **holiday rule** (Skipped: no pickup that day and no makeup day, so that night has no Task; A day later; No change) with the home's holidays, and **Skip while away** (Away mode). Stored in **Home Trash**. For the main residence VERA keeps one recurring Task per night before a pickup ("Every Sunday" for Monday), same-night pickups sharing one, tagged `VERA home trash:<home>|<night>`; Tasks you made earlier are offered to **Link** instead. Ticking one makes the next as any recurring Task does, then the home's rules move it (`hmTrashAdjust_` from `webCompleteTask_`). A dropped stream's open Task is removed. Other homes keep their days for reference, with no Tasks.
- **Settings follow the main residence:** saving it (or making a home the main one) writes its address to Config `home_address` and its city ("Sampletown, VA") to `weather_location` and `weekend_planner_home_city`.
- **Lease end:** nightly `hmCheckHomes_`: once the main residence's lease has ended with nothing logged, one Task "Lease ended …: renewed, month to month, or moving?". The trash Tasks keep going.

Tabs: **Homes** (ID, Name, Nickname, Kind, How, Address, Since, Until, Victoria Sees, Weather Alerts, Notes, Updated), **Home People** (Home, Person ID, Role), **Home Details** (each other home's cheat sheet), **Home Trash** (Home, Stream, Days, Bins Out, Holiday Rule, Holidays, Skip While Away; a `*` row holds a home's settings).

- **📋 Cheat sheet per home (part 3):** every home has one. The main residence's is the home part of the Household cheat sheet (sections matching `HM_HOME_SECTION_RE_`: Home Base, Internet, Utilities, Shut-offs, Trash, Nearby Help…), shown there and edited in the cheat sheet. Any other home keeps its own in **Home Details** (Home, Section, Label, Value, Private, Star, Order), started from a template for its kind (`HM_TEMPLATES_`: second home: check-in & check-out, house rules, caretaker & cleaner, guest Wi-Fi, shut-offs, nearby help, open & close for the season; rental, for the tenant: management office, how to report a repair, house rules, shut-offs, nearby help; shared: Wi-Fi & codes, who handles what), with its own 🧲 fridge sheet and 📄 full copy. Empty lines are kept and print as blank space.
- **Moving:** **Make this the main residence** also swaps the sheets (`hmSwapSheets_`): the old home's lines leave the Household cheat sheet for its own Home Details, and the new home's filled lines come in; family lines (emergency contacts, insurance, medical…) stay. **Plan the move** (another home's Overview) makes "Move to <home>" in Home Front › Projects: last year's "Move Out / Move In" steps merged with VERA's (`HM_MOVE_STEPS_`), in phases, each with Days Before and the move date as the target so `projRedate_` dates them. Lease-hunting steps drop out when the new home is owned or being bought (adding a homeowners insurance quote); move-out steps drop out when you're not leaving a rented home.
- **Sitter & guest guide:** picks where you live (the Household cheat sheet) or another home's own sheet.
- **Lite:** Victoria's Household has the same 📋 Cheat sheet | 🏠 Homes switch, showing the main residence and the homes shared with her, read-only.

Routes: GET `homes`, `home_sheet`; POST `home_setup`, `home_save`, `home_make_main`, `home_delete`, `home_person`, `home_contract`, `home_trash_save`, `home_trash_link`, `home_sheet_save`, `home_move_project` (owner only).
### Warranties & Service

Home Front › House › Warranties & Service reads the `Home Items` tab (`homesteward`), which gains two columns after Notes, named the first time a link is saved: **`Receipt`** and **`Manual`** (http(s) links, set from **＋ Links** on a card or when adding an item; `home_item_links`). The screen opens on three counters (Overdue, Due ≤ 14 d, Warranty ending), then the items in the order they need you: overdue service, service due within 14 days, a warranty ending within 60 days; everything else folds under **Later**. A card shows the interval and dates, a meter of how much of the warranty is used, **✓ Done today** (records the service and schedules the next, as before), **Snooze 1 wk** where something is due (`home_item_snooze`: Next Service a week from today), and the 📎 Receipt / 📘 Manual buttons.

**Overdue service (`checkHomeServiceOverdue_`, `HomeSteward.js`, nightly after the warranty check).** Each overdue item gets one Medium flag (`home_service_overdue_<item>`, closed once the date moves on) and one Task, "🔧 Service: <item>", due on the service date. The Task's due date follows a snooze, no second Task is made, and recording the service marks it Done. The morning nudge (`checkHomeServiceDue_`) is unchanged.

**Tech gear (`TechGear.js`, nightly `checkTechGear_` after the home service step).** An item whose Category is Tech (any case, or Laptop, Tablet, Phone, Watch, Computer, Electronics) gets seven more `Home Items` columns after Manual, named the first time they're written: **Owner, Model, Serial, Support Until, Support Source, Plan Name, Plan Until**. Other items leave them blank. Warranties & Service gets **All · Tech · Home** chips; Tech groups the cards by owner (no owner = Shared, last). A tech card shows the owner, model, a protection-plan bar, "Security updates until … · ~N months" with an **estimate** badge when VERA looked it up, and the serial behind **Show** / **Copy**. **✎ Tech details** (`tech_item_save`, checked against the item's name) and the add form (Category Tech) hold the fields; **🔎 Look up support** (`tech_support_lookup`, Claude) fills Support Until with an estimate from the maker's support policy and sets Support Source "estimate: …"; a date typed by hand is "you". Within 6 months of the end of support the card offers **＋ Planned Purchases** ("Replace <item>", need by the support date) and **💰 List on Resell**. Flags (`TECH|`, Low or Medium, each closing once the date moves or passes; the warranty itself is already flagged by `checkWarrantiesExpiring_`): the plan ends within 30 days (High in the last week), security updates end within 90 days, and a trade-in nudge 91–180 days before they end. Lead times: Config `tech_plan_days_ahead`, `tech_support_days_ahead`, `tech_tradein_days_ahead` (Feature Flags › Tech gear reminders).

### A home's upkeep (`HomeUpkeep.js`, #274)

The physical jobs that keep a home running live in the **`Chores`** tab: a chore with a **`Home`** (a home ID) is that home's upkeep. Five columns follow the others, named by `chCol_` the first time they're written: **`Home`**, **`Busy Cadence`** and **`Busy Months`** (a different pace for part of the year: `Weekly`, `4-10`), **`Months`** (it runs only in these: `11-3`; month names work too), **`Landlord`** (`Yes`: the landlord's job).

- **Counted from when it was last done**, at any pace (Weekly, Biweekly, Monthly, Bimonthly, Quarterly, Semiannually, Annually, Seasonal): next = Due By when set, else Last Done (never done: the day it was added) + the pace. The busy pace applies when the last time it was done fell in the busy months. A next date outside `Months` moves to the first day of the next month it runs. Cadences are read loosely, so `"Annually "` with a space, `Bi-Weekly` or `Every 2 Months` all count.
- **One linked Task per job** of every home that isn't past: Notes `VERA home upkeep:<home>|<chore id>`, no Recurring (VERA dates the next one), due on the job's next date; a landlord's job reads "Ask the landlord: …". `huSyncTasks_` (after any change, when a linked Task is ticked in `webCompleteTask_`, and nightly as `huNightly_` after the upkeep reminders): a ticked Task logs its job (its Completed date becomes Last Done; a Due By moves on), an open Task is re-dated and renamed to match, a missing one is made, and a stray one goes (a job removed, a home gone or past). **✓ Done** (`home_upkeep_done`, anyone; or Chores' `chore_upkeep_done`) ticks the open Task and the sync makes the next.
- **Left alone elsewhere:** the calendar reset (`resetChoresByCadence_`) skips chores with a Home, and the upkeep flags (`hfUpkeepWanted_`) leave them to their Task. Chores lists them with the upkeep (🏠 home · pace), and they're edited on the home's tab.
- **Profile › 🔧 Upkeep** (every home but a past one, `HomesView`, both dashboards): each job with its pace, last done, its Task and an overdue / due-soon pill; **✓ Done**; **Edit** / **＋ Add a job** (name, how often, a different pace in some months, only in some months, the landlord's job, last done: `home_upkeep_save`, `home_upkeep_delete`); **＋ Add the renting / owning list** (`home_upkeep_starter`: How says rent and not own → renting; skips jobs already there by what they're about, `huKey_`). Owner only, except ✓ Done.
- **One-time tidy** (`huTidyPlan_`, shown on the main residence's tab; `home_upkeep_tidy` does it): adopts open, recurring Tasks made by hand for upkeep jobs (air filter, plants, humidifier, smoke alarms, dryer, coils, gutters: tagged, Recurring cleared, last done from their last ticked Task), folding the same job in Chores into it; merges duplicate chores for one job (keeps the most frequent); fixes a stray space in Cadence; on a rented home removes gutters, sump pump and outdoor taps, and makes the furnace and AC the landlord's jobs. `webGetHomes_` sends each home's `upkeep` and the main residence's `upkeepTidy`.

### Rentals and your own homes, from WILLA (`WillaHomes.js`, #272)

VERA **only reads** WILLA (the planner sheet, Config `planner_sheet_id`), like Net worth, and never writes it. Two WILLA tabs, each a stack of blocks found by their column labels (never by cell position; a block it can't find says so, the others still read):
- **Rentals:** Properties (Property = the VERA home ID, Name, Bought, Price, Value now, Monthly rent, Management %, Rented since) · Expenses (Date, Property, Type, Amount, Notes, Receipt link) · Renovations (Property, Project, Budget, Spent, Status, Started, Done) · Mortgage (Property, Lender, Balance, Rate, Payment, Escrow, Fixed until, As of).
- **Our Homes:** Mortgages (Home, Lender, Balance, Rate, Payment, Escrow, Fixed until, As of, optional Value now) · Upkeep ledger (Date, Home, What, Category, Amount, Who did it, Receipt link).

**Rent isn't tracked:** it's assumed paid, Monthly rent × the months rented this year (from Rented since); the mortgage and escrow count from Bought, management is a share of rent. Only expenses that change are typed. VERA works out each rental's year (rent, running costs, cash flow before and after renovations, a month-by-month net), equity (Value now − balance), and an owned home's upkeep since moving in (the home's Since date).

- **Where it shows** (full dashboard, owner only; route `willa_homes`): a rental's profile gets **💰 Money** (the year, the month chart, renovations with progress, recent expenses, the mortgage, Open in WILLA / Log an expense in WILLA); an **owned** main residence (How says own/bought/mortgage) shows Upkeep spending and its mortgage under its **🔧 Upkeep** tab (below its jobs, #274); a rented home shows no money. **Finances › 🏘️ Rentals** has the totals and one line per property. **Net worth** gains Rental equity and Home equity (home equity needs a Value now column in Our Homes' Mortgages).
- **Alerts** (nightly `whCheckHomes_`, flags keyed `WILLAHOME|…`): a renovation still going past 90% of its budget (a line in the morning email; clears once it's done or back under); a mortgage whose rate can reset within 90 days (High within 30). A rental's **tenant lease** (linked in Contracts) posts to #vera-act-now as a WILLA Money Decision 14 days before its notice date. Each **January**, Finance › Tax Documents gets a "Schedule E · <property>" row per rental for last year, linked to WILLA.
- Not yet: shared ownership; Victoria sees none of it. WILLA needs the two tabs set up before any of this fills in.

### Neighborhood profiles (`Neighborhoods.js`, `NeighborhoodsView`, #273 part 1)

**Home Front › House › Neighborhood** is now a profile per community you have a home in (your HOA community, not the county). Each home names its neighborhood (Homes' **Neighborhood** column); the one the main residence is in is **where you live**, listed first. Tabs (a tab with nothing in it is hidden): **Overview** (homes in it, which you can move in or out, the HOA kept light: name, manager, website, meetings, dues), **HOA & flyers** (today's Neighborhood screen, where you live; per neighborhood next), **Rules & parking** (Parking, Passes, Rules, Numbers), **Amenities**, **Documents** (links to the HOA's copies), **Neighbors** (People cards), **Around here** (school zone, library and polling place only where you live). **✎ Edit** edits every line.

- **📋 lines** (police non-emergency, towing, your spaces…) go on the fridge sheet of the neighborhood's homes, as Nearby Help (`ngCheatRows_` → Homes' `nbCheat` → `hhFridgeModel_`); private ones never do. A cheat sheet line with the same label wins.
- **Passes**, where you live (nightly `ngCheckPasses_`): a pass with a yearly deadline (MM-DD) and when they come (MM-DD) gets, on the day they come, "Ask <landlord> for the new …" (the landlord linked to the rented main residence in Homes, with their phone) or "Get the new …", due two weeks later; and two weeks before the deadline "Put up the new … (due May 30)", due on it. Each once a year, tagged `VERA nb pass:<neighborhood>|<pass>|<year>|get|put`.
- **The first profile from Config:** with no neighborhood yet and `nb_name` in Config, **Make the profile** (`ng_import`, `ngFromConfig_`) builds it from the nb_… lines saved from the HOA website (HOA, manager, pages to scan, meetings, dues, your spaces, parking, hangtags due May 30 coming in February, rules, trash, bulk, the hauler's alerts page, numbers, documents with dates and links, the polling place), places the main residence in it, then removes the nb_… rows and their heading from Config. `neighborhood_hoa_url` stays.

- **HOA & flyers, per neighborhood (part 2):** every profile has its own (`NeighborhoodWatchView` with `ng`): its flyers (NEIGHBORHOOD_FLYERS gets a **Neighborhood** column after Photo and Event ID; older flyers with none belong where you live), RSVP, 📷 Snap a flyer (saved with that neighborhood: the beach house's too), and its HOA card with its own scans. The weekly `scanHoaWebsite_` scans each neighborhood with a site (`hoaTargets_`): its HOA website plus **More HOA pages to scan**; where you live falls back to Config `neighborhood_hoa_url`, and with no profiles at all that link is scanned as before. Where you live, every item flags as before (`hoa_<type>_<title>`, "[HOA] …"); elsewhere only warnings, violations and notices (a rule to pass to a tenant), keyed `hoa_<neighborhood>_…` and labelled "[HOA · <name>] …". Each scan is logged with its neighborhood (NEIGHBORHOOD_HOA_SCANS gets a **Neighborhood** column); **Scan now** scans just that one (`run_hoa_scan?ng=`).

- **Alerts, per neighborhood (part 3, `NeighborhoodAlerts.js`):** the profile's **Alerts** tab switches them (Neighborhood Details, section Alerts: Value on/off, Link who sends it): **Severe weather** (National Weather Service alerts at the neighborhood's area, geocoded through `geocodeLocation_` with `WEATHER_API_KEY`; Severe or Extreme only, never the daily forecast), **County alerts** and **Power outages** (emails from the sender in Link, the last 2 days), **Trash hauler** (the hauler's service alerts page: cancellations, delays, holiday changes). Nightly `naCheckAlerts_` raises them as flags keyed `NBALERT|<kind>|<neighborhood>|…` (a known automatic prefix in `FlagsTasks.js`) that close once the alert is over; a weather update replaces its line (keyed by the event). High: extreme weather anywhere, severe weather where you live, an email with urgent words (evacuate, boil-water, shelter…), so your notification rules send it to #vera-act-now. Homes not in a neighborhood with **Extreme weather alerts** on (#271) are checked by their address, for the extreme kinds only (hurricane, tropical storm, flood, freeze, blizzard, ice storm, fire, smoke). The first profile starts with severe weather on and the hauler's page. Local events in the town aren't scanned yet.
- **What's new:** each neighborhood's open alert and HOA flags (`naNews_`: where you live, `hoa_<type>_…`; elsewhere `hoa_<neighborhood>_…`), on its Overview and, all together, at the top of the list.

Tabs: **Neighborhoods** (ID, Name, Nickname, Area, HOA Name, HOA Contact, HOA Website, Scan Pages, Notes, Updated), **Neighborhood Details** (Neighborhood, Section, Label, Value, Cheat Sheet, Private, Date, Starts, Link, Order). Routes: GET `neighborhoods`; POST `ng_save`, `ng_home`, `ng_delete`, `ng_import` (owner only).

### Neighborhood

Home Front › House › Neighborhood is one list in date order: **This week** (today to 6 days out), **Later** (further out, recurring, or undated), **Past** (up to 30 days ago), and **HOA**. A flyer card shows the photo's thumbnail (tap to see it larger), the when, place and type, and three RSVP chips: **Going**, **Interested**, **Skip** (stored as Not Going). **Going puts the event on the Joint Chaos calendar** (a 2-hour event with a time, else all day) and keeps its id in the flyer's new `Event ID` column; any other answer, or tapping Going again to clear it, deletes VERA's event (`nbSyncRsvp_`, `Neighborhood.js`). Without a date or without a calendar named "…Joint Chaos" the answer is still saved and the screen says why nothing went on the calendar. "Add to calendar" (`flyer_to_calendar`) also uses Joint Chaos now.

Snapping a flyer keeps a **thumbnail** (about 300 px, under 45,000 characters) in the new `Photo` column; VERA can only read Google Drive, so nothing is written there. Flyers more than 30 days past are cleared nightly (`purgeOldFlyers_`; never a recurring or undated one). `get_flyers` now returns dates as yyyy-MM-dd and keeps row numbers right past a blank row.

The **HOA** card shows when the site was last scanned and what it found, **Scan now**, **Scan history** (every logged scan: date, items, new flags), and ⚙ for the HOA link.

### Chores

The `Chores` tab holds household chores with cadence (Daily/Weekly/Bi-weekly/Monthly/Quarterly), sort order, and checked/checked-at timestamps. Two columns follow Due By (`Chores.js`, added the first time they're written): **`Owner`** (Ahmed, Victoria or Either; blank is Either) and **`Checked By`** (who ticked it, from the sign-in; cleared on untick and by the nightly reset). The screen (Home Front › Chores › Chores) opens on a ring of today's daily chores, the cadences as chips (done of total, how many left, when they reset), and an owner filter (All · Ahmed · Victoria · Either; a person's filter keeps Either too). Each chore shows its owner pill; a done one is struck through with who ticked it and when, until its reset. **⋯** changes the owner or cadence or deletes it, and the add row takes an owner. Chores stay on this screen: no nudges, and they are not in Needs you on either dashboard (upkeep jobs still are). `resetChoresByCadence_()` runs nightly and resets chores whose cadence interval has elapsed. Chores are surfaced in the pacing miss-rate checker — overdue chores contribute to pacing mode activation.

### Meal Plan

Home Front › Kitchen › Meal Plan (the shared `MealBoard` block, the same in the full dashboard and Lite) is dinner only, in two subtabs; the one you used last opens next time on that device.

- **🗓️ Plan.** The week card has ‹ › between this week and next, "N of 7 dinners planned" with a bar, what's home cooked, how many ingredients aren't on a list yet and what's on hand to use soon, a strip of the seven days (a dot for each planned night, today in gold, tap a day to jump to it), **✨ Suggest the rest of the week** and **🥘 What can I make?** (the same sheets as before). Below it is one card per day, with days already behind you folded. A card shows the recipe's photo (or the kind's emoji: 🍲 home cooked, 🍱 leftovers, 🥡 takeout, 🍽️ eating out), the kind, the prep time and **🛒 On list x/y** (how many of the recipe's ingredients are already on a shopping list).
  - **Move a dinner** by dragging its **⋮⋮** handle onto another day (finger or mouse). An open day takes it; a planned day swaps with it. A toast offers **Undo** for 6 seconds. Tapping ⋮⋮ instead opens a day picker covering both weeks, so a dinner can go into next week.
  - **⋯** on a card: Move, Cooked / Not cooked yet, Skipped, 🛒 Add its ingredients to the list, the kind, Rename, what it uses from on hand, Again / Skip / Made extra once the day has passed, and Remove (with Undo).
  - An open night has **+ Add dinner**: a name, its kind, or one of a few ideas (VERA's picks, then recipes you haven't made).
- **💡 Ideas & groceries.** **✨ Picks** (`suggest_week` for the week shown, asked once while the page is open): **Plan for <day>** each, or **Fill the open nights**. **🥬 Use soon**: on-hand foods going off, with **Plan a dinner** and **✓ Used**, then everything on hand. **📖 To try**: recipes never made or planned, with **Plan it** (open nights only). **🛒 Ingredients**: what the week's home-cooked dinners need, by store (below), with **Add N to M lists**.

**Photos and counts (`MealBoard.js`).** `meal_plan` matches each dinner to a recipe by name (case and punctuation ignored, "&" = "and") and adds `photo` (https only), `recipeRow`, `mins` and, for a home-cooked dinner, `ingredients: {total, onList}`. Ingredient lines are read the way What can I make? reads them (`mpIngredient_`, staples like salt and oil left out), and a ticked-off list item doesn't count. A failure here never costs the planner.

**Ingredients by store.** `meal_ingredients` takes the week's home-cooked dinners that aren't cooked or skipped, merges their recipes' ingredients (one line per food, saying which dinners need it), and leaves out what's on hand. A food already on a list sits under that list, ticked; any other goes under the store it's usually bought at (learned from receipts, `rlStoreFor_`), else the first list. You can untick an item or pick another store for it. `meal_ingredients_add` adds each to its list under the lock and skips one already there.

### Recipes

The `Recipes` tab: Name, Cuisine, Servings, Prep Time, Link, Ingredients (separated by `;`), Tags, Notes, and a **`Photo`** column after Notes (`Recipes.js`, named the first time it's written). The photo is the recipe link's preview image (`og:image`, else `twitter:image`), fetched when a recipe is added and, for older ones, by `recipe_photos` (8 per call, asked for once when the screen opens and a linked recipe has none). A link with no image is marked `none` so it isn't fetched again.

The screen (Home Front › Kitchen › Recipes) has a search (name, ingredient, tag), chips (**All**, **Quick ≤ 30 min**, each cuisine, **Not made lately**: never made, or 60+ days ago and not planned), and a card per recipe: photo, cuisine, time · servings · ingredients · **last made** (from Meal Plan, skipped dinners don't count) or **planned** or *never planned*. **🗓 Plan it** opens a picker of the days from today to next Sunday with free dinners marked; picking one writes the recipe into Meal Plan (`set_meal`, Home Cooked), and a planned day asks before replacing it. **🛒 Add N to the list** sends the ingredients to Shopping; **Open ↗** opens the link.

**Adding and opening a recipe (`Recipes.js`, `RecipeBook` shared word for word by both dashboards).** **＋ Add a recipe**: 📷 Take a photo or 📄 Upload a photo or PDF (a cookbook page, a card, a screenshot), paste a link and **Read the link**, or ✍️ Type it in. A recipe site's own recipe data (schema.org `Recipe` in its ld+json, found inside `@graph` too) is read first, with no AI; a page without it, and every photo or PDF, is read by Claude. Every field then shows in a form to check (anything VERA wasn't sure of is marked *check this*), and nothing is saved until **Save** (POST `recipe_read`, then `recipe_save`). Only what VERA reads is kept, not the photo. The new fields are columns after Photo, added by header the first time: **Cook Time, Total Time, Directions** (one step per line; a line ending in `:` is a section heading), **Equipment, Nutrition** (per serving), **Source** (site / page / photo / typed) and **Updated**. A closed card shows the photo, name, time · servings · ingredients · last made, and the cuisine and tags; tapping it opens the ingredients, equipment, numbered directions, nutrition and notes. On the open card: **Servings − / +** scales every amount (fractions as a cook writes them, units singular or plural), **🛒 Add N to the list** sends the scaled lines, **🗓 Plan it** (full dashboard), **👩‍🍳 Cooking mode** (large text, tick the ingredients, one step at a time, the screen kept awake), **✏️ Edit** (with **Read the link again**), **📋 Copy as text** and **🖼 Share as a picture**. Both of you can add and edit; lite shows the same cards under Kitchen › Recipes.

**Use soon (`OnHand.js`).** Perishables bought (berries, greens, herbs, bananas, avocado, mushrooms, chicken, fish, ground meat, milk, cream, yogurt, bread) and leftovers go on hand as *use soon*, but nothing is flagged until **half the food's shelf life** has passed since the day it was bought (`OH_SHELF_`: fish, chicken and ground meat 2 days; berries, avocado and leftovers 4; greens, herbs, mushrooms and bananas 5; bread 6; milk 7; cream 10; yogurt 14; change one with a Config row `shelf_days_<kind>`, e.g. `shelf_days_berries = 5`). A carried-over item keeps its purchase day. Each night there is at most **one** flag, listing every food due and in no dinner, any day of the week, with **✓ Used <food>** for each one; **Resolve** marks them all used. Once a food is **three quarters** through its life, the flag adds a recipe from your saved Recipes that uses it (and what you'd still need) and turns Medium. A food marked use soon by hand that isn't one of these kinds is flagged at once. Food can also be marked used without a flag: each chip in Meal Plan's **On hand this week** has **✓** (used) and **×** (not here any more), and the Pantry tab lists **On hand now** at the top, with **✓ Used it** and **×** for each food (the `pantry` route returns this week's `onHand`).

### Takeouts

`Takeout Restaurants` (Name, Cuisine, Phone, Website, Rating, Notes) gains **`Last Ordered`** and **`Times Ordered`**; `Takeout Items` (Restaurant, Item, Description, Rating, Notes) gains **`For`** (Ahmed, Victoria or Both), **`Last Ordered`** and **`Times Ordered`** (`Takeouts.js`, named the first time they're written).

The screen (Home Front › Kitchen › Takeouts): cuisine chips, a card per restaurant (last ordered first) with stars you tap to rate, the cuisine and **our usual** (dishes ordered 2+ times, most first; else the 4★+ ones) with who each is for (A, V, A+V), **Last ordered … · N times**, 📞 and Menu ↗. **✓ We ordered** records today and, if you tick them, which dishes (twice in a day counts once). The dish list folds open: who it's for, stars, delete, and add a dish.

### Guests

Stays come from multi-day all-day events on the gap calendars whose title or description has a guest keyword (`getUpcomingGuests_`, PTO.js). **Hosting › Guests** (`Guests.js`, `GuestsView`) shows who's **staying now** on top (*Staying · day 2 of 5*, when they leave), then who's **coming** (*Arrives in 12 d*, dates, nights), each with links to the **guest guide** and **Meal Plan**, a headcount stepper (the household plus guests; guessed from the title, "Mom & Dad" is 2, "The Lins (4)" is 4), and the **prep list**. The list is edited once (Config `guest_prep_list`, one item per line, with a default) and every stay gets it; what's ticked for each stay and its headcount are kept in a **`Guest Prep`** tab (Stay, Item, Value, Updated), made on the first tick. **Past stays** (the last year) fold away.

### Resell

The `Resell List` tab (ID, Item, Category, Asking Price, Original Price, Platform, Priority, Status, Notes, Added Date) gains **`Listed Date`**, **`Sold Price`**, **`Sold Date`** and **`Dropped On`** (`Resell.js`, named the first time they're written). `update_resell_item` stamps them: listing sets Listed Date; selling sets Sold Date and the price it went for (`soldPrice`, else the asking price); lowering a listed item's asking price sets Dropped On; moving it back to To list clears all four.

The screen (Home Front › Savings › Resell) has counters (**Listed value**, **Sold this year**, **Listed 14 d+**) and three columns, **To list → Listed → Sold** (side by side on a computer, stacked on a phone). **List it →** and **Sold… →** (which asks the price) move a card on; a listed card shows its days listed and, 14 days after listing or the last price drop, **drop the price?**; a sold card shows what it went for against what you paid. ⋯ edits an item (including Donated, which folds away); **＋ Add an item** starts one in To list.

| Route | Params | What it does |
|---|---|---|
| `update_resell_item` | `id`, any of `item`, `category`, `askingPrice`, `originalPrice`, `platform`, `priority`, `status`, `notes`, `soldPrice` | Updates an item and returns the `stamps` it wrote |

### Chores for others

The `ChoresForOthers` tab holds jobs for the kids (or anyone) with a reward: ID, Task, Assignee, Reward, Status (Open / Done), Added Date, Notes. Two columns follow Notes (`ChoresForOthers.js`, added and named the first time they're written): **`Done Date`** (stamped by ✓ Done) and **`Paid`** (the day the reward was paid). A reward like `$10`, `10` or `$7.50` counts as money (`cfoAmount_`); anything else ("movie night") is shown but isn't totalled.

The screen (Home Front › Chores › For Others) shows counters (open, done this month, rewards owed), a person filter, **Rewards owed** per person with one **Paid $N** button, the open jobs with ✓ Done, and a **Done · N this month** fold where each money reward says paid or not, with its own Paid. The ⋯ sheet edits a job, and has **Not done yet** (for a done one) and Delete. A money reward done 7 or more days ago and still unpaid puts **"Pay Sam $15 (2 chores)"** in Needs you on the full Home (not on the lite Today).

### Vehicles

The `Vehicles` tab tracks cars/bikes with: nickname, year, make, model, VIN, license plate, driver, current mileage, oil change interval and history, registration/insurance/warranty expiry dates, emission and safety inspection expiry, tyre replacement history and interval, and service schedule. The dashboard can log oil changes, service visits, mileage updates, tyre changes, and inspection events.

**The card and renewals (#245, `Renewals.js`).** Each vehicle's card (Home Front › Vehicles, both dashboards) shows **Coming up**: every dated item and the oil and tire estimates, most urgent and soonest first. **Renewed…** writes a new expiry date to the tab, **Done…** logs a service (Last Service, and Next Service one interval on), an oil or tire change, and **📅 Remind me** downloads a calendar event a week before the deadline. History and Details fold away. A card folds to one row (our own drawn body-shape icon, the name, its most urgent item) and opens by itself when something needs you; the choice is remembered on that device. Pick the icon in Details (sedan, SUV, pickup truck, van, coupe), else VERA guesses from the model.

The nightly run raises one flag per vehicle per dated item (Registration, Insurance, both warranties, Next Service, Emission and Safety inspections) from 30 days ahead: 30–15 days Low, 14–8 Medium, 7 or fewer High, and passed High ("renewed? update the tab"). Warranties stay Low, flag only in the 30 days either side of their end, then move to History. A flag resolves once its date changes. Stale miles (over 30 days, or never dated) get a note on the card and one Low flag a month. Renewal flags carry a 📅 button in the Flags tab too. The tab gains two columns at the end: `Mileage Updated` (stamped whenever the miles change) and `Body Type`.

### Pantry + Auto-Restock

The `Purchase History` tab logs grocery and household purchases with item name, normalised name, category, quantity, unit, store, and price. When `pantry_enabled=true`, VERA uses an exponential moving average model (`pantry_ema_alpha` default 0.3) to predict when items will run out. Only **staples** (Config `pantry_staples`, marked ☆ on the Pantry screen) are added to the shopping list by themselves, `pantry_restock_days_ahead` days before predicted depletion; everything else is a suggestion you add with one tap.

**Kitchen › Pantry** (`pantry` route, `PantryView`, the same page on Victoria's lite dashboard; redesigned in #265): three tappable boxes, **Ran out** (you said so), **Running low** (VERA's guess, due within the window) and **In the pantry**, each filtering the page. A guess whose date has passed shows under **Not sure** with Ran out / Still have some, never as out. Then this week's fridge food, then the pantry by aisle, folded, with a search and a bar for how much is likely left; items not bought lately have their own fold. Ran out and Running low rows offer **🛒 Add to <usual store>** (`pantry_add`, never a duplicate) or **✓ on the <store> list**. Tapping any item opens its details: last bought, how long it lasts, **We usually buy** (e.g. "20 lb bag", "18"), **This time only** (a different size for this purchase), **That size usually lasts** (1 week … 6 months+, or Let VERA learn), plus Ran out, Still have some, Add, ☆ staple (`pantry_staple`) and Move to Home & seasonal.

Sizes (`pantry_size`, VERA State key `PANTRY_SIZES`): when you set how long the usual size lasts, that is the item's cycle; a different size this time, or a size on the receipt line, scales it (a 5 lb bag when 20 lb lasts 6 months → ~45 days). Sizes read: lb, kg, g, oz, L, ml, gallon, counts, "a dozen". Items that keep (flour, sugar, chocolate, canned goods: ~3 months; spices, salt, honey, vinegar: ~6) start from a longer first guess and are tagged **keeps long**. **Still have some** now teaches the cycle: it can never be shorter than how long that buy has already lasted.

Speed: Purchase History is read once per page (it was read twice per item), the shopping-list Doc is asked separately (`pantry_lists`, so the page shows first), and the page is kept 5 minutes in the script cache (`PANTRY_V1`), cleared by any pantry change or a new purchase.

**Home & seasonal** (HomePurchases.js): every receipt line on Done shopping and Log a grocery run is 🥕 Grocery, 🧻 Supply or 🎄 Home; VERA pre-sorts them and a tap on the chip changes it. Groceries and supplies go to the pantry and count on the Groceries budget line; Home lines (decor, holiday things, furniture, gadgets) never enter the pantry and go to the `Home Purchases` tab, counted on Finances › Groceries against a **Home & seasonal** row on the Budget tab (add that row; until then the total shows without a budget). What you paid, tax included, is shared across the three in proportion. Home lines get a season (Christmas, Halloween, Thanksgiving, Easter, Ramadan & Eid, Summer, Other), guessed from the name; about `season_remind_weeks` (8) weeks before a season, a `SEASON|` flag lists what you bought last time and what it cost. Home lines of `home_keep_min` ($50) or more get **+ Home Items** after saving. In the Pantry, Household and Other items have **Not a pantry item** (`pantry_to_home`), which moves an item bought before this existed and takes its amount off the run that counted it in groceries. Grocery Runs gains a `Home Total` column.

Each Running out soon row also has **✓ Used it** (it ran out today: the row turns *out*, a staple goes on the list straight away, and the time from the last purchase to that day becomes the newest gap the rate learns from) and **Still have some** (pushes the guess out a third of the item's cycle, at least 2 days). Both go through `pantry_used` and live in the VERA State key `PANTRY_USAGE`, not in Purchase History. Buys within 2 days of each other count as one restock, so a second store or a receipt plus a check-off no longer reads as "every ~1 day". With only one purchase, VERA guesses from the aisle (produce and bakery ~5 days, dairy and meat ~7, frozen ~21, the rest ~30) unless the item has its own default. An item that has been out longer than max(7 days, its cycle) with no purchase is **not bought lately**: it leaves Running out soon, sits in its aisle with that tag, and is never put on the list by itself.

### Coupons + Expiry

The Coupons tab (Shopping › Coupons, full and lite) lists live coupons first, soonest to expire on top. A coupon expires the day after its date; it then moves into an **Expired** group at the bottom, scratched off, with its copy buttons off, the day it goes and **Delete now**. The full dashboard shows the group open, lite keeps it closed. Seven days after expiry (Config `coupon_keep_expired_days`, 0–60) the nightly `purgeExpiredCoupons_` deletes the row, and `get_coupons` stops sending it that day even if the purge was skipped. Both use `couponIso_` and `couponState_` (Code.js), which read a sheet date, `yyyy-MM-dd` or `M/D/YYYY`. The coupon steps run early in `nightlyRun`, right after the important dates, so the time budget doesn't drop them.

**Used coupons are kept** (`Coupons.js`): ✓ Mark as Used sets Status to `Used` and fills two columns after Added, **`Used On`** and **`Saved`** (named the first time they're written). A "$5 off" coupon saves $5 by itself; a "% off" one asks how much it saved (Skip leaves it blank). Used coupons drop out of lite and Needs you (`get_coupons` sends them only with `withUsed=1`), the expiry flags and the morning email; the purge keeps them until they were used before last year.

The full screen (Home Front › Savings › Coupons) has counters (**Expire this week**, **Live**, **Saved this year**), chips for each store and **Online**, live coupons soonest first with their codes, the Expired group, and a **Used · N** fold of this year's used coupons and what each saved. A store's shopping list shows **🎟 N coupons for <store>** when it has live ones; tapping it opens Coupons on that store.

| Route | Params | What it does |
|---|---|---|
| `get_coupons` | `withUsed` (`1` for the full screen) | Coupons with `expired`, `daysLeft`, `removeOn`, `percent`; used ones (`used`, `usedOn`, `saved`) only with `withUsed=1`; `savedThisYear` |
| `mark_coupon_used` | `id`, `saved` (optional) | Keeps the coupon as Used with today and what it saved |

### Christmas wish lists: what each wish shows

On each person's wish list (People › Wish lists, `WishLists.js` `wishMarkClaims_`), a wish in the year's gift table is **claimed by <who>**, crossed out or not, and carries the table's **✓ bought** and **✓ wrapped** ticks. A wish crossed out but not in the table shows **✓ bought**. Anything else shows **not claimed**.

**The screen** (`WishListsView`, shared by both dashboards): years are chips, the upcoming one first. A ribbon of gift tags switches between **Everyone**, each person (a ring for how far their list has got and "2 not claimed" or "⚠ doubled up"), **Ours to buy** (what Ahmed and Victoria are buying, by buyer, still-to-buy first) and the **Table** (filters: person; all buyers, ours, Ahmed, Victoria, needs a buyer). Above it, the year at a glance: wishes, not claimed, doubled up, ours to buy, ours to wrap (by Dec 20). A person's card shows each wish as not claimed / claimed / bought / wrapped with a claimed → bought → wrapped ladder, "ours", **⚠ N people are buying this** when two gift rows match one wish (`w.matches`), and **needs a buyer** for a gift row with no purchaser. A gift that answers a wish shows on the wish only ("as 'Yoga Mat'" when the table words it differently); the rest are under **Also getting** and **🧦 Stocking**. Last year's "Ideas for next year" show as a nudge, with the person's past years and who's buying beside the card, and **Open doc ↗**.

**Links.** A hyperlinked entry comes through the Docs API as its words; `wishLink_` keeps its address. A Markdown link or a pasted address is split the same way (`wishLinkOf_`): the words are shown and matched, the address opens in a new tab with a ↗ chip naming the shop. An entry that is only an address is named from it (`wishSlugName_`: "/LEGO-Creator-Medieval-Castle-31120/dp/…" → "LEGO Creator Medieval Castle 31120", in italics), or reads "A link, no description" for a short link. Matching never uses the address, so two links to one shop are not the same gift.

A ticked checkbox's line-through isn't real strikethrough: Apps Script and the Docs API return a ticked and an unticked item alike. So VERA also reads each doc's Markdown export (Drive `files.export`, `text/markdown`), where a ticked item is `- [x]`, and counts those items, and ticked boxes in the gift table, as crossed out (`wishMdTicks_`, `wishApplyTicks_`). If the export fails, it falls back to strikethrough only.

### Where uploads go (VERA › Docs › Files)

`DriveSave.js` `veraDriveSave_(kind, blob)` saves each kind of upload VERA keeps into its folder:

| Kind | Folder in VERA › Docs › Files | What |
|---|---|---|
| `notes` | Notes | A picture attached to a note |
| `vault` | Vault | A picture attached to a Vault note (shown only once the note is revealed) |
| `prescriptions` | Prescriptions | Glasses / contacts prescription photos and PDFs (Health › Eyes) |
| `parking` | Parking Spots | Where you parked (travel-day box) |
| `check` | _VERA check | The Drive check's test file (saved and removed at once) |

- **Moving a note into the Vault** moves its picture into Vault, and moving it out moves the picture back to Notes. If that move fails, it's logged and the note still saves.
- **Folder IDs** are built in (`VERA_DRIVE_IDS_`). A Config row `drive_folder_<kind>` (a pasted folder link works) points a kind somewhere else.
- **A deleted folder** is made again inside Docs › Files (`drive_folder_files` overrides that parent) and remembered (state bundle `DRIVE`).
- **Permission.** VERA needs full Drive access (`https://www.googleapis.com/auth/drive`) to write into folders it didn't make. Gift card photos, Uber receipts and grocery receipts are read and then dropped, not kept.
- **API health:** every check, nightly or from the button, also shows in System › Checks › API health as the daily source `drive:save`.
- **Nightly:** `checkDriveSaving_` makes a test save and checks the folders. It raises `DRIVE|SAVE` (High) when saving fails and `DRIVE|FOLDER|<kind>` when a folder is gone. Both clear once fixed.
- **System › Checks › Checks › Drive saving** (above the ID check) has two buttons. **Check** saves and removes a test file and lists the five folders with ✓ in Docs › Files. **Fix folders** makes any missing folder again (routes `drive_check` and `drive_setup`, owner only).
- **"VERA hasn't been given permission to save files in Drive yet"** means the deployment was approved before full Drive access was asked for. On a computer, open the Apps Script project, run `veraDriveCheck`, tick the Drive box (or Select all), and choose Allow. `veraDriveCheck` asks Google for exactly that permission (`ScriptApp.requireScopes`). A prescription is saved even when only its photo fails.

### Getting to the airport: drive and park, Uber, or dropped off

A card in the trip summary (`AirportRide.js`, `TsAirportRide`) for a trip whose first flight leaves from, and whose last flight lands at, the same home airport (Config `home_airports`). A trip out of IAD and back into DCA gets no card.

- **The sums.** Parking is days × the lot's daily rate. Uber is a fare there plus the same fare back: about 12% more when you land after 10pm, and ×1.35 (UberXL) when TripMeta says two of you are travelling. Unused Uber Cash that month is taken off: the Card Perks rows named Uber Cash (Amex Gold $10, Platinum $15), read with `cardPerkIsUsed_` for the trip's month or months.
- **The verdict.** Within 10% it's a close call. A late landing leans park, and snow on the day back (Open-Meteo, inside 14 days) leans Uber. A lean only settles a close call; it never overrides a clear answer.
- **Break-even.** "Take the Uber only if each leg is under $X", where X = (parking + Uber Cash) ÷ 2.
- **Fares.** The median of your Uber rides to or from that airport since `ar_fares_since` (2026-05-01, the move; older rides came from the old address). They come from screenshots or PDFs you add with **＋ Add Uber receipt**, from Uber receipt emails each night, and from Chat ("the Uber to Dulles was $62", `ar_fare`). It starts with IAD $57.95 (Nov 6) and DCA $40.93 (Sep 25). With no rides yet, the defaults are IAD $58, DCA $41 and BWI $85.
- **Your choice.** Drive & park, Uber, or Dropped off (with an optional who), saved per trip. Tap the chosen one again to clear it.
- **Parking.** Config `ar_rate_*`, `ar_lot_*` and `ar_book_*`:
  - IAD: Garage 1/2, $21 a day, booked through reserve.flydulles.com.
  - DCA: Economy, $19 a day, booked through reserve.flyreagan.com.
  - BWI: Daily Garage, $16 a day, booked through bwiairport.com/to-from-bwi/parking.
- **Rates check.** Each night, if a trip leaves within 12 days, VERA reads that airport's rates page once (`ar_rates_page_*`, with defaults for flydulles.com, flyreagan.com and bwiairport.com). Claude picks out the lot's daily rate, and a changed rate updates Config. If the page can't be read, VERA keeps the old rate and the card says so. It reads at most one page a night.
- **Reservation emails.** Each night, mail from flydulles, flyreagan, MWAA, ParkON and BWI is read for the confirmation number, lot, entry, exit, cancellation terms and price. It's matched to the trip by airport and the day you leave. The price paid per day becomes that airport's rate.
- **Flags (`AR|`).**
  - `AR|RESERVE|<trip>`: from 7 days out, when you chose to park (or haven't chosen and parking wins) and no reservation is in. It clears when the confirmation arrives or you choose otherwise. The same line appears in the trip's Needs attention.
  - `AR|MOVED|<trip>`: a flight no longer matches the reservation. It includes the cancellation terms.
- **Travel-day box** (`ArTravelDay`):
  - On the day you leave, the reservation comes first.
  - On the day you're back, **Where you parked** (a photo and "Level 3, row F") comes first and is highlighted.
  - Where you parked shows only on a trip where you leave the car at the airport (Drive & park chosen or winning, or a parking reservation), on the day you leave and the day you're back; not on a road trip or when you take an Uber. A spot already saved stays until you clear it. The photo goes to Drive (`VERA Parking spots`), and **Got the car** clears it.
- **State.** Bundle `AIRPORTRIDE`:
  - `AR_RIDES`;
  - `AR_SEEN`;
  - `AR_CHOICE`, `AR_RES` and `AR_SPOT`, keyed by Trip ID and pruned two weeks after the trip;
  - `AR_RATECHK`, per airport.
- **Nightly step.** `checkAirportRide_`, group 3.

| Route | Params | What it does |
|---|---|---|
| `airport_ride` (GET) | `tripKey`, `tripId`, `startDate`, `endDate` | The card: `applies`, `legs`, `cfg`, `result` (verdict, sums, break-even, factors), `fareSource`, `choice`, `res`, `spot`, `rateCheck`, `reserveBy`, `moved` |
| `ar_spot_photo` (GET) | `tripKey`, `tripId` | The photo of where you parked, as a data URL |
| `ar_choice` (POST) | `tripKey`, `tripId`, `mode` (`park`/`uber`/`dropoff`/blank), `who`, `back` | Saves or clears the choice |
| `ar_ride` (POST) | `date`, `airport`, `fare` | Adds a typed fare |
| `ar_read_receipt` (POST) | `imageBase64`, `imageMimeType` | Reads Uber receipts or the app's ride list (a picture or PDF) and keeps the airport rides since the move |
| `ar_spot` / `ar_spot_clear` (POST) | `tripKey`, `tripId`, `text`, `imageBase64`, `mime`, `back` | Where you parked / Got the car |

### Gift cards

**Home Front › Savings › Gift cards** (`GiftCardsTab`, shared by both dashboards; `GiftCards.js`, tab **Gift Cards**) keeps every gift card, bonus card (a promo card with a use-by date), prepaid Visa / Amex card and store credit you and Victoria hold, plus cards bought to give. Balances never touch the Budget or net worth.

- **Numbers stay hidden.** The card number and PIN (CVV on a prepaid card) live only in the sheet. The page gets the last 4 digits; **Show** asks `gc_reveal` (a POST) for that one card and hides it again after 30 seconds; **Copy #** / **Copy PIN** copy without spaces. Chat, flags and the store notes only ever say `••••4417`.
- **Who sees what.** Both of you see every card, except one whose **Hide From** is the person asking. A card **To give** for someone who signs in (Victoria) is hidden from her by default; untick **Hide this card from Victoria** to share it. Saving a To give card adds it to that person's **People › Gift Ideas** with its price; **Given** marks the idea given there too.
- **Balance.** Typed after checking the store's site (**Check balance ↗** opens it for well-known stores), or in Chat ("I used $23.40 of the Target card" takes it off; "the Macy's card has $32 left" sets it). At $0 a card moves to **Used up & given** (folded; **Put back** returns it). Nothing is deleted.
- **Adding.** Type it; **Photo or file**: a photo of the front and back, or upload a screenshot or the PDF from an e-gift email (`gc_extract`, a PDF goes to Claude as a document; it reads the store, number, PIN, value and date; you check before saving; nothing is kept; pictures and PDFs only, up to 10 MB); **Gmail** (each night the last 3 days of mail are checked for e-gift cards you received: ads and cards you sent don't count; at most 5 are read by Claude a night, each email once; a find waits in Needs you with **Add it** / **Not a gift card**, owner only); or Chat.
- **Needs you.** A card with money left ending in 30 days (red at 7), a balance last checked over 6 months ago, and Gmail finds. The nightly `checkGiftCards_` raises a `GC|30|<id>` flag 30 days before an expiry and `GC|7|<id>` at 7 (High); used up or given clears it.
- **At the store.** `gc_nudges` (balances only, no numbers) feeds `GcStoreNote`: the shopping list shows **🎁 $85.00 Costco gift card** next to that store (it opens Gift cards in the full dashboard), the grocery run says **You have a $26.60 Target gift card. Used it?** once the store is picked, and **Shopping › Which card** starts with **Use a gift card first** (each store, plus prepaid cards for anywhere).

| Route | Params | What it does |
|---|---|---|
| `gift_cards` (GET) | — | `cards`, `toGive`, `done` (last 4 only), `totals`, `needs`, `people`, `kinds`, `known`, `viewer` |
| `gc_nudges` (GET) | — | `stores`: `{ store, balance, count, soonest, anyStore }` per store with money left |
| `gc_save` | `id?`, `store`, `kind`, `number?`, `pin?`, `balance`, `original?`, `expires`, `holder`, `forPerson`, `occasion`, `hideFrom?`, `balanceUrl`, `notes` | Adds or edits; `number` / `pin` left out keep what's there |
| `gc_reveal` | `id` | `{ number, pin }` for one card the person can see |
| `gc_balance` | `id`, `balance` or `used` | Sets it, or takes an amount off (never below $0); $0 → Used up |
| `gc_status` | `id`, `status` (`Active`, `Used up`, `Given`, `Archived`) | Given also marks the Gift Ideas entry given |
| `gc_dismiss` | `key`, `undo?` | Hides a Needs you line |
| `gc_found` | `key`, `add` | Adds a Gmail find, or drops it (owner only) |
| `gc_extract` | `imageBase64`, `imageMimeType`, `backBase64?` | Reads a card from photos |

Chat: `gc_list` (a second pass with the cards, masked), `gc_add`, `gc_used`, `gc_set`. With two cards at one store, Chat asks for the last 4 digits.

### Tax documents

**Finances › Tax** (`TaxTab`, `Tax.js`): a ring of the documents in for the tax year, **Filing due Apr 15 · N days** (the year after the tax year), per-person chips with what's still not received, and each document with a step row (**Not received → Received → Verified → Uploaded**; tap a step to set it). The first time a document leaves Not received, **`Received On`** (a column after Notes, named on first write) is stamped, so next year's copy (same form, issuer and owner) says **Usually arrives late Jan**; still missing two weeks after that, the nightly `checkTaxLate_` raises a **Medium flag** (`tax_late_<id>`), which closes once it arrives. Once every document is Verified and some aren't uploaded yet, the screen and the full Home's Needs you say **Send the documents to <preparer>** (not after the preparer's status is Filed). The preparer card, copying last year's list and the giving summary stay.

| Route | Params | What it does |
|---|---|---|
| `get_tax_documents` | `year` | Documents with `receivedOn`, and `usual` / `expected` / `daysLate` from last year's copy |
| `tax_needs` | — | The Needs you row for last tax year, or null |

### Contracts + Expiry Flagging

The `Contracts` tab tracks active agreements: name, category, counterparty, start/end dates, auto-renewal flag, notice period, monthly cost, status, and document link. `checkContracts_()` runs nightly and generates flags for contracts approaching expiry (within the notice period + a buffer) or already expired. Chat can add, update, and log actions against contracts.

**Warn me N days ahead** is the `Notice Period Days` column, per contract, **60 by default** (a blank or unreadable cell reads as 60; `ctWarnDays_`, `Contracts.js`). **Finances › Contracts** shows counters (renewing soon, active, per month), category chips, the contracts inside their own window first with **Shop around → Task** (one Task "Get quotes for …", due a week before the end, never in the past), **Renewed** (optionally a new end date) and **Cancel**; each card shows its window and lets you change it; the rest follow by end date and ended ones fold away.

---

## Slack Integration

### Channels

| Channel | Property Key | Purpose |
|---------|-------------|---------|
| `#vera-chat` | Config `slack_chat_channel_id` | Bidirectional conversational chat — Ahmed and Victoria can message VERA |
| `#vera-notifications` | Config `slack_notifications_channel_id` | Outbound flag alerts with Block Kit Acknowledge + Snooze buttons; High-urgency flags @mention Ahmed |
| `#vera-act-now` | Config `slack_act_now_channel_id` | Time-sensitive alerts only: ARIA's ✈️ Book now and 🏨 Book this stay. Turn phone notifications on for every message here. Until the ID is set, these go to #vera-notifications |
| `#vera-logs` | Config `slack_logs_channel_id` | Nightly run summary (flag counts, step warnings, elapsed time), errors, pre-trip briefing confirmations |

### Block Kit Interactive Buttons

When a new flag is posted to `#vera-notifications`, it includes two Block Kit action buttons: **Acknowledge** and **Snooze 3 days**. Button interactions are received as `application/x-www-form-urlencoded` POST payloads (not JSON) to `doPost()`, routed to `handleSlackFormPost_()`. Responses use `replace_original: true` so the button row is replaced with a confirmation message.

### User ID Mapping

VERA resolves Slack user IDs to human names via Script Properties:

| Property | Usage |
|----------|-------|
| Config `slack_ahmed_user_id` | @mention on High-urgency flags; identity resolution in chat |
| Config `slack_victoria_user_id` | Identity resolution in chat |
| Script Property `SLACK_ALLOWED_USER_IDS` | Comma-separated list of Slack user IDs authorised to chat with VERA |

### Inbound Message Flow

1. Slack sends an Events API POST to the Web App `doPost()` URL.
2. `doPost()` detects `body.type === 'event_callback'` and routes to `handleSlackEvent_()`.
3. The message is queued in `CacheService` and a one-shot trigger fires `processTelegramQueue_()` 100ms later (same async queue pattern as Telegram).
4. This returns 200 OK to Slack within the 3-second deadline.
5. The queued handler builds chat context, calls Claude, and sends the response back to `#vera-chat`.

---

## Data Model — Sheet Tabs

Every tab is created automatically by `setupVERA()` → `createSheetTabs()`. Headers are written in dark navy (`#1a1a2e`) with white text, and row 1 is frozen.

| Tab Name | Constant Key | Purpose | Auto-managed? |
|----------|-------------|---------|---------------|
| Flags | `FLAGS` | All generated flags (all states) | Written nightly by Claude + sub-modules |
| Tasks | `TASKS` | Open and completed VERA tasks | User-managed; recurring tasks auto-recreated: a preset (Daily … Yearly), a weekday, or Custom “Every N days/weeks/months/years” (the task form shows the next date; month ends stay at the end; an unreadable repeat is refused on save) |
| Metrics | `METRICS` | VERA health counts (tasks/calendar/flags) | Written nightly by `writeSummarySnapshot()` |
| Summaries | `SUMMARIES` | External life data feed (Finance, Fitness, etc.) | `[AUTO]` rows written nightly; manual rows preserved |
| Config | `CONFIG` | Key/value configuration pairs | User-managed |
| Projects | `PROJECTS` | Multi-step projects with subtasks. Project-level `Owner` (Ahmed / Victoria / Shared, blank = Shared), `Target Date` and `Context` are written on every row of the project; per-task `Completed On`, `Phase` and `Sequence`. Rows are never moved — order is the `Sequence` field, because `rowNum` is a task's identity | User + chat managed |
| Goals | `GOALS` | Yearly goals Kanban | User + chat managed |
| PTO | `PTO` | PTO balance snapshot | Written nightly by `writePTOSnapshot_()` |
| PTO Memory | `PTO_MEMORY` | Declined PTO suggestion blacklist | Auto-managed by PTO module |
| Reminders Memory | `REMINDERS_MEMORY` | Anticipator + Explorer cooldown log | Auto-managed by `hourlyCheck` |
| Shared Interests | `INTEREST_LEDGER` | Ahmed + Victoria interest log | User + chat managed |
| Bills | `BILLS` | Recurring bill tracker | User + chat managed |
| Recipes | `RECIPES` | Recipe library | User + chat managed |
| Meal Plan | `MEAL_PLAN` | Weekly dinner plan | AI + user managed; one row per dinner that exists |
| Takeout Restaurants | `TAKEOUT_RESTAURANTS` | Favourite takeout places | User + chat managed |
| Takeout Items | `TAKEOUT_ITEMS` | Menu items per restaurant | User + chat managed |
| Home Items | `HOME_ITEMS` | Warranties + service log | User + chat managed |
| Ideas | `IDEAS` | Braindump repo + Thought Inbox | User + chat managed |
| Itinerary | `ITINERARY` | Trip itinerary items | User + chat + email parser managed |
| TripMeta | `TRIP_META` | Per-trip `Context` (a short label — Anniversary Trip, Business Trip, Working Trip — picked from a menu or typed) and `Notes`, which holds the **trip briefing**: free text saying what the trip is actually for. The column keeps its original name; everywhere a person reads it, it is the briefing | User + chat managed |


**Trip briefing.** Each trip carries two separate pieces of context. The
`Context` label is a category and drives category-shaped prompt rules
("Anniversary → spas, candlelit dinners"). The **briefing** is a sentence about
this particular trip — *"visiting Sarah and Tom for the new baby; quiet and
low-key, we want to be useful"* — and it feeds the discovery engine, the packing
list, both pre-trip emails and the travel-day narrative. Where the two conflict,
the generators are told the briefing wins. Set it in the Travel tab or from chat
with `set_trip_briefing`; `dashboard-lite` shows it read-only.
| PackingItems | `PACKING_ITEMS` | Per-trip packing list | User + chat + AI managed |
| Countries | `COUNTRIES` | Countries visited (Ahmed + Victoria). A finished trip adds a row per country stayed in, linked by Trip Key (#251) | User + chat + nightly |
| Bucket List | `BUCKET_LIST` | Travel dream destinations | User + chat managed |
| TripRecommendations | `TRIP_RECOMMENDATIONS` | AI-generated activity/dining recs | Generated on demand |
| Processed Emails | `PROCESSED_EMAILS` | Email parser dedup + outcome log | Auto-managed by EmailParser |
| Morning Routine | `MORNING_ROUTINE` | Daily checklist | Reset nightly; user + AI managed |
| Gym Log | `GYM_LOG` | Gym session attendance | Auto-populated by GymTracker |
| Purchase History | `PURCHASE_HISTORY` | Grocery/household purchase log | User + chat managed; AI predictions |
| Career Position … Network (v1) | `CAREER_POSITION` … `CAREER_NETWORK` | The six v1 Career tabs | Hidden after the one-time migration |
| Career Ladder | `CAREER_LADDER` | Career ladder with tracks | Dashboard + chat managed |
| Career Criteria | `CAREER_CRITERIA` | Readiness criteria | Dashboard managed |
| Career Evidence | `CAREER_EVIDENCE` | Evidence items | Dashboard + chat + Exchange |
| Career Intents | `CAREER_INTENTS` | Career intents | Dashboard + chat managed |
| Career Package | `CAREER_PACKAGE` | Comp package history | Dashboard managed |
| Career State | `CAREER_STATE` | Career key/value state | Auto-managed |
| Career Suggestions | `CAREER_SUGGESTIONS` | Quarterly criteria suggestions | Nightly (Claude); adopted in the dashboard |
| Career Contacts | `CAREER_CONTACTS` | Network contacts | Dashboard managed |
| Career Exchange Log | `CAREER_EXCHANGE_LOG` | PIES ↔ VERA payload log | Auto-managed by Exchange |
| Career Role Matches | `CAREER_ROLE_MATCHES` | Roles in through ROLE-MATCH | Exchange; status from the Pipeline |
| Prescriptions | `PRESCRIPTIONS` | Medication tracker (Ahmed + Victoria) | User + chat managed |
| Credit Cards | `CREDIT_CARDS` | Card metadata + ownership | User managed; seeded by `populateCreditCardHub()` |
| Card Rewards | `CARD_REWARDS` | Per-card category reward rates | User managed; seeded by `populateCreditCardHub()` |
| Card Perks | `CARD_PERKS` | Monthly/annual perk tracker | User managed; seeded by `populateCreditCardHub()` |
| Loyalty Programs | `LOYALTY_PROGRAMS` | Points/miles balances | User + chat managed |
| Rewards Goals | `REWARDS_GOALS` | Redemption goal tracking | User managed |
| Gift People | `GIFT_PEOPLE` | People with gift lists | User managed; seeded with Ahmed/Victoria |
| Gift Ideas | `GIFT_IDEAS` | Gift ideas per person | User + chat managed |
| Important Dates | `IMPORTANT_DATES` | Birthdays, anniversaries, meaningful dates | User + auto-synced from Joint Chaos calendar |
| Chores | `CHORES` | Household chore checklist | User managed; reset nightly by cadence |
| Traveler Profiles | `TRAVELER_PROFILES` | Passport + traveler profiles | User managed |
| Contracts | `CONTRACTS` | Active contract tracker | User + chat managed; flagged nightly |
| Vehicles | `VEHICLES` | Vehicle maintenance tracker | User + dashboard managed |
| Financial Goals | `FINANCIAL_GOALS` | Savings/investment goal tracking | User + dashboard managed |
| Financial Scenarios | `FINANCIAL_SCENARIOS` | What-if scenario saves per goal | User + dashboard managed |
| Email Follow-ups | `EMAIL_FOLLOW_UPS` | Email thread follow-up tracking | User + chat managed |
| Books | `BOOKS` | Reading list (Ahmed + Victoria) | User + dashboard managed |
| Courses | `COURSES` | Courses and learning content | User + dashboard managed |
| Skills | `SKILLS` | Skill building + practice log | User + dashboard managed |
| Experiments | `EXPERIMENTS` | Personal experiment tracker | User + dashboard managed |
| Experiment Checkins | `EXPERIMENT_CHECKINS` | Per-experiment check-in log | User + dashboard managed |
| Resources | `RESOURCES` | Reference links + docs | User + dashboard managed |
| BucketActivities | `BUCKET_ACTIVITIES` | Activity lists per bucket destination | User + chat managed |
| Wish List | `WISH_LIST` | Aspirational purchase tracker | User + dashboard managed |
| SignalLearning | (separate constant) | Flag engagement tracking for noise filtering | Auto-managed by SignalLearning engine |
| Monthly Reviews | (separate constant) | Archived monthly life reviews | Written 1st of each month |

---

## Config Tab Reference

Add these rows to the `Config` tab (`Setting` | `Value`). All keys are read via `getConfigValues()` which caches the tab for the duration of each execution.

| Key | Default | Module | What it controls |
|-----|---------|--------|-----------------|
| `calendar_days_ahead` | `7` | Calendar | Days ahead to fetch calendar events |
| `task_age_threshold_days` | `7` | Tasks | Days before a task is considered neglected |
| `project_stall_days` | `14` | Projects | Days with no completed task before a project reads as stalled. A project with no `Completed On` stamp at all is never called stalled, so projects predating the column do not all go red at once |
| `project_at_risk_days` | `7` | Projects | Days before the target date at which a project less than half done reads as at risk |
| `max_flags_per_night` | `8` | Code | Maximum flags Claude can generate per nightly run |
| `morning_nudge_time` | `7` | Code | Hour for morning nudge email (24h, set by trigger) |
| `snooze_default_days` | `2` | Flags | Default snooze duration in days |
| `finance_review_day` | `1` | Finance | Day of month for finance review reminder |
| `active_sources` | `Calendar,Tasks,Summaries` | Code | Data sources included in nightly Claude context |
| `skip_calendars` | `Holidays in United States` | Calendar | Comma-separated calendar names to ignore |
| `calendar_label:CalName` | — | Calendar | Custom label for a specific calendar (e.g. `calendar_label:Ahmed \| personal`) |
| `pto_vacation_days` | `20` | PTO | Annual vacation allocation (days) |
| `pto_rollover_days` | `0` | PTO | Days carried over from prior year. VERA writes it at the year close (PTOYear.js) and checks it again each night through January; a number you type is final |
| `pto_year` / `victoria_pto_year` | this year | PTO | Written by VERA so you can see which year it is on. Never read: the PTO year always comes from today's date |
| `victoria_pto_rollover_days` | `0` | PTO | Days Victoria carried into this year (written at the year close, like Ahmed's) |
| `victoria_pto_max_carryover` | `0` | PTO | The most days Victoria may carry into a new year. `0`: none; blank: no limit |
| `fsa_limit_<year>`, `fsa_carryover_<year>`, `hsa_limit_self_<year>`, `hsa_limit_family_<year>` | built-in for 2026–27 | Finance | The FSA/HSA limits, one row per year. The built-in figures are copied in once; a year without its own row uses the newest earlier one, labelled "2026 limit, 2027 not set" |
| `hsa_paychecks_per_year` (or `_<year>`) | `26` | Finance | HSA paychecks a year; the per-year row wins |
| `pto_personal_hours` | `48` | PTO | Annual personal time (hours) |
| `pto_buffer_days` | `3` | PTO | Reserve days held back from planning suggestions |
| `weather_location` | `` | Weather | City name for weather ticker (e.g. `Austin, TX`) |
| `email_parser_enabled` | `false` | EmailParser | Enable 30-minute inbox travel email scan |
| `pretrip_briefing_enabled` | `true` | PreTripBriefing | Enable pre-trip briefing flags |
| `pretrip_briefing_hours` | `48` | PreTripBriefing | Hours before departure to generate briefing |
| `posttrip_capture_enabled` | `true` | PostTripCapture | Enable post-trip debrief prompt |
| `posttrip_capture_delay_days` | `1` | PostTripCapture | Days after trip end to fire the capture flag |
| `gym_tracker_enabled` | `true` | GymTracker | Enable gym session tracking from calendar |
| `gym_tracker_lookback_hours` | `24` | GymTracker | Hours to scan back for ended EXERCISE events |
| `gym_sessions_per_week` | `3` | PatternRecognition | Target gym sessions per week (used in pattern checks) |
| `fitness_enabled` | `false` | Fitness | Enable weekly consistency checks |
| `fitness_weekly_target` | `4` | Fitness | Target gym sessions per week |
| `fitness_low_flag_day` | `4` | Fitness | Day to fire Low flag if behind (1=Sun…7=Sat; 4=Wed) |
| `fitness_travel_block_time` | `07:00` | Fitness | Start time for auto-created trip gym sessions |
| `fitness_travel_block_duration` | `60` | Fitness | Duration in minutes for auto-created trip gym sessions |
| `pantry_enabled` | `false` | Pantry | Enable purchase history + auto-restock predictions |
| `pantry_restock_days_ahead` | `7` | Pantry | Days ahead to predict, auto-add staples, and show Running out soon |
| `pantry_staples` | — | Pantry | Comma-separated items VERA adds to the list by itself (set with ☆ on the Pantry screen) |
| `pantry_ema_alpha` | `0.3` | Pantry | EMA learning rate (higher = adapts faster to recent habits) |
| `pacing_enabled` | `true` | Pacing | Enable pacing and Away mode detection |
| `pacing_flag_threshold` | `3` | Pacing | Number of unacknowledged Med/High flags to trigger pacing check |
| `pacing_mode_days` | `7` | Pacing | Duration of auto-activated pacing mode (days) |
| `reminders_enabled` | `true` | Reminders | Master switch for Anticipator rules |
| `explorer_enabled` | `true` | Reminders | Master switch for daily Explorer discovery bulletin |
| `explorer_interests` | (built-in default) | Reminders | Interests injected into Explorer prompt |
| `ergonomic_interval_min` | `60` | Reminders | Ergonomic break target interval (minutes) |
| `hydration_interval_min` | `120` | Reminders | Hydration reminder interval (minutes) |
| `mobility_reminder_hour` | `20` | Reminders | 24h hour for evening mobility nudge |
| `weekend_planner_enabled` | `true` | WeekendPlanner | Master switch for Weekend Planner |
| `weekend_planner_lookahead_days` | `21` | WeekendPlanner | Days to scan for clear windows |
| `weekend_planner_hour` | `8` | WeekendPlanner | Hour on Wednesday to fire Weekend Planner |
| `weekend_planner_home_city` | `Austin, TX` | WeekendPlanner | Base city for driving-radius framing |
| `pattern_max_flags` | `2` | PatternRecognition | Max new flags per nightly pattern recognition run |
| `pattern_dedup_days` | `7` | PatternRecognition | Days before same pattern key can re-fire |
| `monthly_review_enabled` | `true` | MonthlyReview | Enable monthly life review generation on 1st of month |
| `google_tasks_enabled` | `true` | Tasks | Enable Google Tasks fetch in dashboard and chat |
| `morning_routine_enabled` | `true` | MorningRoutine | Show Morning Routine sub-tab |
| `takeouts_enabled` | `true` | Takeouts | Show Takeouts sub-tab |
| `experiments_enabled` | `true` | Experiments | Show Experiments sub-tab |
| `wish_list_enabled` | `true` | WishList | Show Wish List sub-tab |
| `wishlists_enabled` | `true` | WishList | Show Christmas Wish Lists section (People tab) |
| `finance_skip_categories` | (built-in default) | Finance | Comma-separated transaction categories to exclude from spend analysis |
| `summary_sheet:SourceName` | — | Summaries | External sheet metric hook: `SheetID\|TabName\|CellRef\|metric_name` |
| `travel_transit_buffer` | `120` | Travel card | Minutes getting to the airport (from home, or from where you stay when flying out of another airport) and getting home after landing |
| `travel_terminal_buffer` | `0` | Travel card | Minutes from the curb to the gate (security, walking) |
| `travel_boarding_buffer` | `30` | Travel card | Be at the gate this long before a domestic first flight (boarding starts) |
| `travel_boarding_buffer_intl` | `50` | Travel card | Same, when the day's first flight is international (boarding starts earlier) |
| `travel_intl_extra` | `45` | Travel card | Extra minutes going out when any of the day's legs crosses a border (counter document check, bag cut-off) |
| `travel_rush_hours` | `06:30-09:30, 15:00-19:00` | Travel card | Weekday rush hours. When the drive to the airport (or home after landing) overlaps one, the rush-hour extra is added. Weekends never count. |
| `travel_rush_extra` | `30` | Travel card | Extra drive minutes in weekday rush hour (per airport too, e.g. `travel_rush_extra_IAD`) |
| `travel_bags_buffer` | `20` | Travel card | Minutes off the plane and at the bag belt, on the way home |
| `travel_customs_buffer` | `60` | Travel card | Customs on landing, only when the last leg came from abroad (none after a US preclearance airport such as Toronto or Dublin, where it's counted before you board instead) |
| `travel_<key>_XXX` | — | Travel card | Any of the above for one airport, home or not (e.g. `travel_transit_buffer_IAD`, `travel_terminal_buffer_LHR`); otherwise the general one |

**Typical traffic to and from the airport (AirportDrive.js).** The "getting there" and "getting home" minutes come from Google's Distance Matrix, using the same Maps key as trip legs (`GOOGLE_STATIC_MAPS_API_KEY`). VERA asks for the typical travel time at the weekday and quarter hour you'd be on the road: `departure_time` plus `traffic_model=best_guess`, which uses Google's historical traffic for that slot. The answer is saved in the TravelLegs tab under a mode such as `driving@Tue-15:30` and reused for that slot.
- **Going out:** it asks twice, once to place the drive and once at that hour, and uses the slower answer.
- **Where from:** home (`home_address`) to a home airport, or where you stayed the night before to an airport anywhere else.
- **Coming home:** from the airport to home, starting after bags and customs. An overnight landing counts as the next day.
- **How you travel:** the trip's Airport Ride choice. Drive & park adds `travel_park_shuttle[_CODE]` (default 15). Uber adds `travel_uber_wait` (default 10) going out. Dropped off adds nothing.
- **When there's no choice:** Config `travel_airport_mode` (drive / park / uber / dropoff / transit), or `travel_away_mode` abroad (taxi / transit). Transit uses schedules.
- **Fallback:** with no key, no address or no answer, the card uses `travel_transit_buffer` plus the weekday rush-hour extra.

**How the travel card works it out.** *Leave by* = first departure − (getting there, + rush-hour extra on a weekday rush-hour drive, + curb to gate + international extra + boarding, domestic or international by the first flight), shown on every day with a flight; customs is never counted going out. *Est. home by* = landing + bags + customs (only from abroad) + getting home, shown only when the day ends at a home airport (Config `home_airports`). The card asks the server (`airport_countries`) which country each away airport is in, compared with Config `home_country`; an airport it can't place counts as domestic.

---

## Script Properties Reference

Script Properties hold **secrets only**, plus the two values VERA needs before it can
read anything else. Set them in the Apps Script editor: **Project Settings → Script
Properties**. Everything else, the ids, links, channel ids and email address, is a row
in the **Config tab** (next table), because the property editor lists only the first 50
properties and turns read-only past that.

| Property Key | Required | Used By | Description |
|-------------|----------|---------|-------------|
| `VERA_SHEET_ID` | Yes | Code.js | Google Sheet ID for the Life OS sheet (VERA needs it to find the Config tab) |
| `CLAUDE_API_KEY` | Yes | Claude.js | Anthropic API key |
| `VERA_WEB_TOKEN` | Yes | WebApp.js | The owner's token: every dashboard request carries it, or a person's sign-in code (`?token=...`) |
| `VERA_USER_TOKENS` | Auto | People.js | Everyone's sign-in codes, as fingerprints (SHA-256) only, with their view (#218). Written from System › People & access |
| `SLACK_VERIFICATION_TOKEN` | Optional | People.js | Slack's verification token (Slack app › Basic Information). Once set, Slack's posts to VERA must carry it |
| `SLACK_BOT_TOKEN` | No | Slack.js | Slack bot OAuth token (`xoxb-...`) |
| `SLACK_ALLOWED_USER_IDS` | No | Slack.js | Comma-separated Slack user IDs allowed to chat with VERA. Kept here on purpose: it decides who may talk to VERA |
| `AVIATIONSTACK_KEY` | No | FlightStatus.js | AviationStack API key for flight status polling |
| `WEATHER_API_KEY` | No | Weather.js | OpenWeather API key for weather ticker and destination forecasts |
| `GOOGLE_STATIC_MAPS_API_KEY` | No | TravelDayBriefing.js, TravelLegs.js | Google Maps key for the travel email's route image **and** the Distance Matrix travel times. **Restrict by API, never by referrer or IP** — see below |
| `GOOGLE_MAPS_BROWSER_KEY` | No | WebApp.js (`maps_browser_key`), docs/app.js | A **separate** key for the dashboard's interactive trip map. It ends up in the browser, so restrict it by HTTP referrer to the dashboard's address and to the Maps JavaScript API only. Only the owner is given it; the server key above is never sent to a browser. The map numbers stops in itinerary order, colours them by day (with a legend) and draws an arrowed line from each stop to the next (`tmStops_`, `TripMapView`) |
| `VERA_SEARCH_API_KEY` | No | Chat.js | Serper.dev or Tavily API key for web search in chat |

VERA also keeps its own records here: run stamps, one record per feature
(`VERA_STATE_PACING`, `VERA_STATE_PTO_BUFFER`, `VERA_STATE_MAIL`,
`VERA_STATE_CAPACITY_OVERRIDE`, `VERA_STATE_CAPACITY_INFERRED`), and one bundle of
one-time "already done" markers, `VERA_ONCE_MARKERS`. Its caches and histories (flight
status, the flight-days list, the discovery and weekend-plan histories) live in a
hidden **VERA State** tab of the sheet, one row each. You never set or edit any of these.

### Settings in the Config tab

Each is a row in the Config tab: the key in column A, the value in column B. Where the
value is a sheet, doc or file, the id or the whole link both work. Settings.js reads
the Config row first, then the old Script Property of the same name in capitals, so a
deployment that hasn't moved yet keeps working.

| Config row | Was Script Property | Description |
|-----------|---------------------|-------------|
| `morning_nudge_email` | `MORNING_NUDGE_EMAIL` | **Required.** Your email address: the morning briefing and error alerts |
| `vera_dashboard_url` | `VERA_DASHBOARD_URL` | Dashboard link for the "Open VERA Dashboard →" buttons in emails |
| `vera_logo_file_id` | `VERA_LOGO_FILE_ID` | The VERA logo image in Drive, for emails; falls back to a text banner |
| `sat_sheet_id` | `SAT_SHEET_ID` | The budget tracker sheet |
| `transactions_sheet_id` | `TRANSACTIONS_SHEET_ID` | The Transactions sheet (Empower CSV format) |
| `address_book_sheet_id` | `ADDRESS_BOOK_SHEET_ID` | The shared address book sheet. Unset simply hides the feature |
| `life_plan_doc_id` | `LIFE_PLAN_DOC_ID` | The Life Plan doc for the what-if planner |
| `shopping_list_doc_id` | `SHOPPING_LIST_DOC_ID` | The shared shopping list doc |
| `slack_chat_channel_id` | `SLACK_CHAT_CHANNEL_ID` | Channel ID for #vera-chat |
| `slack_notifications_channel_id` | `SLACK_NOTIFICATIONS_CHANNEL_ID` | Channel ID for #vera-notifications |
| `slack_act_now_channel_id` | `SLACK_ACT_NOW_CHANNEL_ID` | Channel ID for #vera-act-now (falls back to #vera-notifications) |
| `slack_logs_channel_id` | `SLACK_LOGS_CHANNEL_ID` | Channel ID for #vera-logs |
| `slack_ahmed_user_id` | `SLACK_AHMED_USER_ID` | Ahmed's Slack user ID (for @mention on High flags) |
| `slack_victoria_user_id` | `SLACK_VICTORIA_USER_ID` | Victoria's Slack user ID |
| `vera_search_engine` | `VERA_SEARCH_ENGINE` | `serper` (default) or `tavily` |
| `neighborhood_hoa_url` | `NEIGHBORHOOD_HOA_URL` | The HOA website to watch (also set from the dashboard) |
| `roster_link_aria` | `ARIA_SHEET_ID` | ARIA's Travel Tracker (the same link the Home roster uses) |

**Moving an existing deployment.** Make a backup copy of the sheet, then run
`moveSettingsToConfig()` once from the Apps Script editor. For each setting it copies the
property into its Config row only where that cell is blank, reads it back, and only then
deletes the property. A Config row that already holds a different value is left as it is,
and so is its property (the Config row wins). It also moves the one-time markers into
`VERA_ONCE_MARKERS`, each feature's state into its `VERA_STATE_*` record, and the caches
into the hidden VERA State tab, reading each back before deleting the old property. It
logs names and counts, never values, and is safe to run again. **System › Checks ›
Script Properties** has a **Move settings now** button that runs the same move without the
editor, and lists every property by name (never its value) with what it is and where it
belongs; **Remove the old copies** there deletes only copies already in their new home.
A setup placeholder (`PASTE_…`, `TODO`, `CHANGE_ME`) counts as blank: the real property
behind it is used, the move writes it over the placeholder, and a placeholder is never
copied in.

**VERA's running notes** (`Settings.js`) live in the VERA State tab too, not in Script Properties.

What counts as a running note:
- "already sent" latches: perk emails, travel-day briefings, trip mail, image dedupes;
- day plans, chat histories and place climates;
- small histories: ARIA posts, Coming up, Life and Growth, the sheet-styling progress and the email-admin window.

How it works:
- Reads go through `veraNoteGet_`: the tab first, then the old property, so nothing resends before the move.
- Writes go through `veraNoteSet_`: written, read back, then the old property dropped. If the tab can't be written, the note stays a property.
- **Move running notes** on the Script Properties page moves the old ones, then shows the count before and after.
- The nightly prune ages out notes wherever they live:
  - day plans after 7 days;
  - travel-day latches after 30 days;
  - perk latches 60 days after their period;
  - image dedupes after 7 days;
  - place climates after 180 days.

  Trip latches are never pruned, because deleting one could resend a trip's mail.

What stays a Script Property on purpose (`VERA_KEEP_PROPS_`):
- the watchdog's keys: heartbeats, trigger registry, incidents, run steps and start stamps;
- the two nightly finish stamps;
- the AviationStack backoff and API health, which are read on every poll.

Slack's debug trail is one bundle, `VERA_STATE_SLACK`.
A nightly step keeps a copy of these settings in `VERA_SETTINGS_COPY`, used only if the
Config tab can't be read at all.

> **The travel map needs TWO things, and the dashboard working tells you nothing about
> either.** They are different Google services with different keys:
>
> | | Dashboard trip map | Travel-day email |
> |---|---|---|
> | API | Maps **JavaScript** | Maps **Static** |
> | Key | `GOOGLE_MAPS_BROWSER_KEY` script property, handed to the signed-in owner by `maps_browser_key`, so every device has it; a key typed into the settings modal (`localStorage['vera_maps_key']`) overrides it on that device | `GOOGLE_STATIC_MAPS_API_KEY` script property |
>
> They cannot share a key. The dashboard's settings hint tells you to restrict its key by
> HTTP referrer — correct for a browser, and **fatal in email**, because Gmail fetches the
> image through its own proxy, which sends no referrer and an IP you cannot allowlist.
> Restrict the script property **by API only**.
>
> **Maps Static is enabled separately from Distance Matrix.** Travel times can work while
> every map is a 403, which is exactly what happened: the health entry (now
> `googlemaps-distancematrix`, renamed so it cannot be misread) was green while no travel
> email had ever shown a map.
>
> Nothing server-side ever fetches the map URL — Gmail's proxy does, when the mail is
> opened — so the rejection happens on Google's infrastructure, the error body is never
> rendered, and the reader sees a blank box. **`tbTravelDayMap()`** is the instrument:
> it fetches the URL server-side, prints Google's own words, names the cause, and for a
> bad address bisects marker by marker.

> ⚠️ **A date-shaped string written to a cell comes back as a Date.** `appendRow` and
> `setValue` apply the same parsing as typing into the cell, so `'2026-10-05'` is stored
> as a date value and `String()` on the way back gives
> `'Sun Oct 05 2026 00:00:00 GMT-0400 (EDT)'`. Any code comparing that against a
> `yyyy-MM-dd` string matches nothing.
>
> This silently broke the meal planner for its whole life: every week lookup missed, so
> reads re-seeded seven blank rows on each page load, saves appended instead of updating,
> and the planner showed an empty week over a tab full of dinners. **Read date columns
> through `dateCellToIso_` (`Trips.js`)** — it is not trip-specific, and it is the single
> implementation on purpose. `tbMealPlan()` prints the raw cell types when a tab is
> suspected of this.

> ⚠️ **The Calendar advanced service needs the Google Calendar API switched on, which the
> manifest cannot do.** `appsscript.json` declares `Calendar` under
> `enabledAdvancedServices`, and that is necessary but not sufficient: the **Google
> Calendar API** must also be enabled on the Cloud project (Cloud Console → APIs &
> Services → Library). Until it is, `Calendar.Events.list` throws "has not been used in
> project … before or it is disabled" on every calendar.
>
> The only consumer is the per-event timezone in `getUpcomingEvents` — a flight arriving
> at "11:30 PST" rather than in the script timezone — so the failure is quiet by design:
> every event simply falls back to `Session.getScriptTimeZone()`. It is now reported as
> the `googlecalendar-advanced` health source, once per scan, so it reaches the morning
> banner instead of only the execution log. `tbCalendarAccess()` prints the verdict
> directly, alongside what a cold scan costs against a warm one.
| `VERA_STATE_PACING` | Auto | Pacing.js | One record for pacing and Away mode: `VACATION_MODE_ACTIVE`/`_ENDS`, `VACATION_TRIP_NAME`, `PACING_MODE_ACTIVE`/`_ENDS`, `PACING_FIRST_DETECTED`, `PACING_OFFER_FLAG_KEY`, and the Away switch and counts (`AWAY_MANUAL`, `AWAY_UNTIL`, `AWAY_TRIP`, `AWAY_ENDED_TRIP`, `AWAY_STARTED`, `AWAY_HELD`), and `AWAY_BACK` (an ended period waiting for the "While you were away" catch-up) |
| `VERA_STATE_PTO_BUFFER` | Auto | PTO.js | The buffer-day suggestion: event id, its date, declined-until |
| `VERA_STATE_MAIL` | Auto | MailCounter.js | The mail counter: pieces, packages, last scan, last reset |
| `VERA_STATE_CAPACITY_OVERRIDE` / `VERA_STATE_CAPACITY_INFERRED` | Auto | Chat.js, Slack.js / Code.js | Your busy/light override, and the nightly run's guess, kept apart so one never undoes the other |
| `AVIATIONSTACK_BACKOFF_UNTIL` | Auto | FlightStatus.js | Timestamp (ms) for AviationStack rate-limit backoff |
| `AVIATIONSTACK_USED` | Auto | FlightStatus.js | This month's AviationStack lookups, as `yyyy-MM:count` |
| `CHAT_HISTORY_{sessionId}` | Auto | Chat.js | Stored conversation history per session (JSON, last 10 exchanges) |

---

## Calendar Event Prefixes

VERA detects special prefixes in Google Calendar event titles to trigger specific behaviours:

| Prefix | Example Title | Detected By | What Happens |
|--------|--------------|-------------|--------------|
| `DR:` | `DR: Ahmed - Annual Physical` | `HealthTracker.js` | Event is tracked as a health appointment; last-visit date and next-due date are computed; nightly flags generated when overdue or approaching |
| `DR:` | `DR: Victoria - Dentist Cleaning - Dr. Patel` | `HealthTracker.js` | Same as above; third segment after ` - ` is treated as provider name; optional `interval:N` in description overrides default interval |
| `EXERCISE` (in description), or a workout title | Any event with `EXERCISE` in the description field, or a title starting Run, Swim, Yoga, Class… | `GymTracker.js` | Session is logged to the Gym Log tab and a check-in flag is written; used for gym consistency tracking and pattern recognition |
| `TRIP:` | `TRIP: Alaska Cruise` | Convention | Calendar events prefixed with TRIP: signal a travel period; used alongside the Itinerary tab for trip organisation |
| Birthday (in Joint Chaos calendar) | `Ahmed's Birthday` | `ImportantDates.js` | Auto-synced to Important Dates tab with recurring=true and 30-day lead time |

---

### Dashboard versions: Full, Lite, Guest (#261, #262)

Each person has **one version**: Full, Lite or Guest. The sign-in code says who they are and the person says which version they get. Opening another version's link sends them quietly to their own (a Full person on Lite goes to Full, a Lite person on Full goes to Lite, a guest anywhere goes to the guest page). Only the **owner switches**, with a pill in the header (**Full ▾** / **Lite ▾**):
- **Full** and **Lite** keep the same sign-in. The code is carried to the other dashboard when it has none there, and never over another person's. The choice is remembered on that device, so Lite can be the owner's home on a phone.
- **Guest preview** asks which guest, then opens that guest's page exactly as they'd see it, with a *Previewing as … Nothing you tick here counts* banner and *Back to Full*.

**The sheet.** There is one Access tab per version: **Access · Full**, **Access · Lite** and **Access · Guest**.
- Each tab lists only that version's pages, with ids without the `full:` / `lite:` prefix (the tab says which).
- Each tab has a column for every person on that version. The owner is in all three.
- The first time the owner opens a dashboard (or the nightly run goes), the old single **Access** tab is split, keeping every tick, and renamed **Access (old)**.
- Moving someone to another version in People & access adds their column to the new tab, all ticked. The old column is kept in case they move back.

**Every page is listed.** Each Access tab has a row for every main tab and every subtab of its dashboard, Home Front, Finances and PTO Planner included (Lite: Home, Money and Health). Unticking any of them hides it: the menus (VeraTileNav, HfNav, FinNav, PTO's buttons) leave it out and move off it when it was open.
- The rows follow the dashboard's own order (each main tab, then its subtabs, group by group), so each section's coloured band stays together. Every sync puts them back in that order; ticks are matched by Id, so nothing is lost. Rows the dashboards no longer have stay, at the end.
- A page that moves keeps its ticks: Lite's **Prescriptions** moved from Family to the new **Health** tab (`lite_family/prescriptions` → `lite_health/prescriptions`, via `VERA_ACCESS_WAS`).

**The Lite Layout tab** (LiteLayout.js) says *where* each person's Lite pages sit; Access · Lite still says *whether* they show. VERA makes it once, filled with today's layout for everyone on Lite, and after that only reads it. Two sections:
- **Main tabs:** Person | Main tab | Label | Icon | Order | Top row | Bottom bar. Order sets the order (top row, All). Ticking **Top row** adds a row of tabs along the top. **Bottom bar** is a slot from 1 to 4; All is always last and the middle button is the big centre one. Label and Icon rename a tab for that person.
- **Screens:** Person | Screen | Main tab | Group | Order | Label | Note. Change **Main tab** or **Group** to move a screen (for example `shopping/cheat` → `finances`, Group `Cards`); **Order** sorts it; **Label** renames it.
- A screen with no row stays where it is; a person with no rows gets the standard Lite. Screen ids are `<tab>/<screen>`: `shopping/lists`, `home_front/meal_plan`, `finances/budget`, `travel/trips`, `family/contacts`, `health/eyes`, and so on.
- whoami sends the person's layout to dashboard-lite, which applies it (`liteLayoutPlan_`). A tab that gains or loses a screen is drawn with its own tiles; the others are unchanged.

**Guests** are added in **System › Settings › People & access**, which is grouped *Full dashboard · Lite dashboard · Guests*. **＋ Add a guest** asks for:
- Who (a label like *Sitter – Dec trip*).
- **From** and **Code ends after**, which are the stay dates the guest sees.
- What they see: House info, Sitter jobs, Stay details.
- Any extra jobs just for them.

Then:
- The code works from the day it is made through the end date, then stops by itself. *End now* ends it at once and *Renew* gives it a new end date. An ended guest leaves the list (and its Access · Guest column) 30 days after the end.
- A guest's code is kept (unlike a person's), so **💬 Text the link**, **Copy link** and **▦ QR code** work any time. The QR code is the same link as a picture to scan, with *Save picture* for a PNG. It is drawn in the page by the inlined MIT *qrcode-generator* (no CDN).
- The link is `guest.html#u=<web app>&c=<code>`. The part after `#` never reaches a server. The page keeps it on that phone and drops it from the address bar.

**The guest page** (`docs/guest.html`) has three parts and a bottom bar *House · Jobs · Stay*:
- **House:** Wi-Fi (with Copy), how things work and who to call (phone numbers call), all read from the household cheat sheet. A line marked Private, or guessed private from its label (IDs, PINs, account, policy and member numbers), never shows, and neither do money or paperwork sections.
- **Jobs:** chores ticked **🧳 For sitter** in Home › Chores (a new *For Sitter* column on the Chores tab), plus the guest's own extra jobs (*Just for you*). A sitter's tick counts as done; the Chores page shows who did it.
- **Stay:** the dates, plus the cheat sheet's guest lines (room, parking, nearby). These are the same lines Home › Hosting's guide is built from, so they are filled in once.

**The guest lock.** The server refuses a guest's code for every route except `whoami`, `guest_home` and `guest_tick` (`guestGate_`, in `doGet` and `doPost`). An ended code gets only the page that says *This link has ended*. Which parts a guest gets can also be fine-tuned piece by piece in Access · Guest. A part must be both picked and ticked there to show; anything else isn't sent at all.

---

## Dashboard API Reference

All requests must include `?token=` with the owner's `VERA_WEB_TOKEN` or a person's sign-in code (#218). All mutations use GET to avoid CORS preflight.

### GET Actions

| Action | Parameters | Returns |
|--------|-----------|---------|
| `status` | — | Flag counts (total/active/high/medium/low), last run date, travel config, dashboard feature flags |
| `flags` | `filter=active` (optional) | All flags or active-only (not acknowledged + not resolved) |
| `tasks` | — | All open VERA tasks |
| `get_google_tasks` | — | Google Tasks from all task lists |
| `complete_google_task` | `id`, `listId` | Completes a Google Task in its own list (found when `listId` is missing), changing only its status: a patch, so the title, notes and due date stay |
| `summaries` | — | Summaries tab rows |
| `acknowledge` | `id` | Sets Acknowledged=Yes on flag |
| `snooze` | `id`, `days` or `until` (yyyy-MM-dd) | Sets Snoozed Until: a date from tomorrow to a year out, or today + days |
| `resolve` | `id` | Sets Resolved=Yes and keeps its topic quiet until its date passes (`quietUntil` in the reply); works on automatic flags too (#258) |
| `flags_quiet` | — | Last night's held-back flags (each with why), muted topics and quiet ones (#258) |
| `flag_mute` / `flag_unmute` | `id` | Resolve and never raise this topic again / allow it again |
| `flag_raise_held` | `i` | Write one held-back flag after all |
| `complete_task` | `id` | Marks task Done and stamps Completed; resolves the one-off flag it was made from; auto-creates next recurrence |
| `flag_to_task` | `id` (a flag), `task`, `dueDate` (optional) | A task from a flag (its text and Due), linked in Flagged; the same open task if it has one |
| `reopen_task` | `id` | A done task back to Open (Tasks › Done this week) |
| `add_task` | `task`, `dueDate`, `recurring` | Appends new task row |
| `update_task` | `id`, `field`, `value` | Updates a single field on a task |
| `delete_task` | `id` | Removes task row |
| `shopping` | — | All shopping items grouped by store |
| `shopping_toggle` | `store`, `item` | Toggle purchased/unpurchased |
| `shopping_add` | `store`, `item` | Add shopping item |
| `shopping_delete` | `store`, `item` | Remove shopping item |
| `shopping_update` | `store`, `item`, `newItem` | Rename shopping item |
| `projects` | — | All projects with tasks |
| `complete_project_task` | `row` | Mark project task Done by row number |
| `add_project_task` | `project`, `task`, `priority`, `dueDate` | Add task to project |
| `update_project_task` | `row`, `field`, `value` | Update project task field |
| `delete_project_task` | `row` | Remove project task row |
| `goals` | — | All goals |
| `add_goal` | `title`, `description`, `category`, `year` | Add new goal |
| `update_goal` | `id`, `field`, `value` | Update goal field |
| `delete_goal` | `id` | Remove goal |
| `interests` | — | All Shared Interest Ledger entries |
| `interests_add` | `person`, `interest`, `category`, `source`, `notes` | Add interest entry |
| `interests_delete` | `id` | Remove interest entry |
| `pto` | — | PTO stats (used, remaining, pace, windows) |
| `pto_trigger_buffer` | — | Trigger PTO buffer suggestion |
| `budget` | — | SAT budget summary |
| `bills` | — | All bills with paid status |
| `bills_toggle` | `row` | Toggle bill paid status |
| `calendar_bills` | — | Calendar-based bill events |
| `bills_toggle_cal` | `id` | Toggle calendar bill |
| `bills_sync_transactions` | — | Sync bill statuses from transaction data |
| `tx_list` | — | Categorised transaction list |
| `recent_transactions` | — | Recent transactions |
| `cashflow` | `months` | Cashflow timeline |
| `tx_aliases` | — | Transaction merchant aliases |
| `set_tx_alias` | `merchant`, `alias` | Set a merchant alias |
| `recipes` | — | All recipes, with `photo`, `lastMade` and `nextPlanned` (from Meal Plan) |
| `recipe_to_shopping` | `row` | Add recipe ingredients to shopping list |
| `recipe_photos` | — | Fills the Photo of up to 8 linked recipes from their preview image; returns `filled` and `left` |
| `meal_plan` | `weekStart`, `weeks` | Meal plan; `weeks=2` returns this week and next in one call |
| `set_meal` | `day`, `weekStart`, `mealName`, `type` | Set a dinner for a day |
| `update_meal_status` | `day`, `weekStart`, `status` | Update meal status |
| `move_meal` | `fromDay`, `toDay`, `fromWeekStart`, `toWeekStart` | Move a dinner to another day; swaps if the target is taken |
| `meal_ingredients` | `weekStart` | The week's home-cooked dinners' ingredients by store: `stores [{store, tabId, items [{name, line, for, onList}]}]`, `toBuy`, `lists` |
| `meal_ingredients_add` (POST) | `items [{name, tabId}]` | Adds each to its store's list, skipping any already there; returns `added`, `skipped`, `perStore` |
| `suggest_meals` | — | AI-suggest full week of dinners |
| `takeouts` | — | Favourite takeout restaurants with items, `lastOrdered`, `timesOrdered` and each dish's `for` |
| `homesteward` | — | Home items with service status |
| `homesteward_service` | `row` | Record service for a home item |
| `home_item_links` | `row`, `item`, `receipt`, `manual` | Set a home item's receipt and manual links |
| `home_item_snooze` | `row`, `item` | Move a home item's next service a week from today |
| `household_section_checked` | `section` | Mark a cheat-sheet section as still right |
| `ideas` | — | All ideas (including Thought Inbox) |
| `add_idea` | `idea`, `category`, `tags` | Add idea |
| `update_idea` | `id`, `field`, `value` | Update idea field |
| `delete_idea` | `id` | Remove idea |
| `promote_idea` | `id` | Convert idea to open task |
| `shelve_thought` | `id`, `category` | Graduate thought to categorised idea |
| `add_bill` | `bill`, `amount`, `dueDay`, `frequency`, `category`, `account` | Add bill |
| `delete_bill` | `row` | Remove bill by row number |
| `add_recipe` | `name`, `cuisine`, `servings`, `prepTime`, `ingredients`, `tags` | Add recipe |
| `delete_recipe` | `row` | Remove recipe |
| `add_home_item` | `item`, `category`, `warrantyExpiry`, `intervalMonths`, `notes` | Add home item |
| `delete_home_item` | `row` | Remove home item |
| `itinerary` | `tripKey` | Itinerary items for a trip |
| `add_itinerary_item` | `tripKey`, `type`, `title`, `date`, `startTime`, `endTime`, `location`, `notes` | Add itinerary item |
| `update_itinerary_item` | `id`, `field`, `value` | Update itinerary item field |
| `delete_itinerary_item` | `id` | Remove itinerary item |
| `get_trip_meta` | `tripKey` | Get trip context/notes |
| `set_trip_meta` | `tripKey`, `context`, `notes`, `traveler` | Set trip meta |
| `get_packing` | `tripKey` | Packing list for a trip |
| `add_packing_item` | `tripKey`, `person`, `category`, `item` | Add packing item |
| `update_packing_item` | `id`, `field`, `value` | Update packing item |
| `delete_packing_item` | `id` | Remove packing item |
| `generate_packing` | `tripKey`, `startDate`, `endDate` | AI-generate packing list |
| `countries` | — | Countries visited |
| `add_country` | `country`, `city`, `year`, `traveller`, `notes` | Add country visited |
| `delete_country` | `id` | Remove country entry |
| `get_bucket_list` | — | Travel bucket list |
| `add_bucket_item` | `country`, `city`, `targetYear`, `traveller`, `stars`, `dreamTrip`, `notes` | Add bucket list item |
| `update_bucket_item` | `id`, `field`, `value` | Update bucket item (visited/stars) |
| `delete_bucket_item` | `id` | Remove bucket list item |
| `flight_statuses` | `tripKey` | Live flight statuses for a trip |
| `force_flight_statuses` | `tripKey` | Force-refresh flight statuses |
| `recommendations` | `tripKey` | AI trip activity/dining recommendations |
| `generate_recommendations` | `tripKey` | Generate new AI recommendations |
| `update_recommendation` | `id`, `field`, `value` | Update recommendation status |
| `accept_recommendation` | `id` | Accept recommendation → add to itinerary |
| `chat` | `message`, `session` | Send chat message, receive VERA response |
| `confirm_enrich` | — | Confirm email parser enrichment |
| `morning_routine` | — | Morning routine checklist, each item with its `list` |
| `generate_morning_routine` | `list` (Weekday / Weekend) | AI-generate one list; VERA's earlier items on it are replaced |
| `morning_routine_toggle` | `id` | Toggle routine item checked |
| `morning_routine_add` | `item` | Add routine item |
| `morning_routine_delete` | `id` | Remove routine item |
| `morning_routine_move` | `id`, `direction` | Reorder routine item |
| `gym_log` | — | Gym and workout log with `type`, `minutes`, and the weekly `target` |
| `workout_add` | `type`, `minutes`, `date` | Logs a workout you did (attended) |
| `gym_attend` | `id` | Mark gym session as attended |
| `gym_skip` | `id` | Mark gym session as skipped |
| `gym_backfill` | `startDate`, `endDate` | Backfill gym sessions from calendar |
| `purchase_history` | — | Purchase history + consumption predictions |
| `pantry` | — | Tracked items with aisle, staple, `onList`, `daysUntil` and usual `store`; the list names; the window |
| `pantry_staple` | `name`, `on` | Marks or unmarks a staple |
| `pantry_used` | `name`, `kind` (`used` \| `have`) | Ran out or Still have some (Not sure, or an item's details) |
| `pantry_size` | `name`, `size`, `lasts` (days, blank: learn), `thisTime` | What you usually buy, how long it lasts, a size this time only (#265) |
| `pantry_lists` | — | Which items are on a shopping list, asked after the page shows (#265) |
| `pantry_to_home` | `name`, `season` | Not a pantry item: moves its Purchase History rows to Home Purchases |
| `pantry_add` | `name`, `store` | Adds an item to that store's list unless a list already has it |
| `log_purchase_run` | `items` (JSON) | Log a grocery run |
| `purchase_suggestions` | — | Pantry auto-restock suggestions |
| `career` | — | The whole Career tab (ladder, readiness, evidence, intents, contacts, package, brand, exchange) |
| `career_pipeline` | — | The job agent's matches plus Exchange roles, health, pattern read, market comparison, benchmarks |

Career writes are POST actions (`body.action`): `career_save_constraints` (writes the job agent’s Settings rows in place), `career_save_rung`, `career_delete_rung`, `career_advance`, `career_save_intent`, `career_delete_intent`, `career_save_evidence`, `career_delete_evidence`, `career_set_override`, `career_save_criterion`, `career_check_role`, `career_set_status`, `career_sync_agent`, `career_wins_bank`, `career_resolve_suggestion`, `career_save_contact`, `career_delete_contact`, `career_touch_contact`, `career_save_package`, `career_save_brand`, `career_exchange_preview`, `career_exchange_import`, `career_exchange_export`.

| Action | Parameters | Description |
|--------|-----------|-------------|
| `prescriptions` | — | All prescriptions, dates as yyyy-MM-dd |
| `rx_refilled` | `id` | Last Filled today and the next Refill Date |
| `add_prescription` | `person`, `medication`, `dosage`, `frequency`, `refillDate`, `notes` | Add prescription |
| `update_prescription` | `id`, `field`, `value` | Update prescription field |
| `delete_prescription` | `id` | Remove prescription |
| `cards` | — | Credit cards with rewards, perks, loyalty programs |
| `add_card` | (card fields) | Add credit card |
| `update_card` | `id`, `field`, `value` | Update card field |
| `delete_card` | `id` | Remove card |
| `add_card_reward` / `update_card_reward` / `delete_card_reward` | (reward fields) | Manage card reward rates |
| `add_card_perk` / `delete_card_perk` / `toggle_card_perk` | (perk fields) | Manage card perks |
| `add_loyalty_program` / `update_loyalty_program` / `delete_loyalty_program` | (program fields) | Manage loyalty programs |
| `add_rewards_goal` / `update_rewards_goal` / `delete_rewards_goal` | (goal fields) | Manage rewards goals |
| `get_gift_data` | — | Gift people + ideas (with Price, Link, Given On, Occasion) |
| `add_gift_idea` | `person`, `idea`, `price`, `link` | Adds an idea |
| `update_gift_idea` | `id`, `idea`, `price`, `link` | Changes an idea |
| `gift_given` | `id`, `occasion`, `undo` | Keeps it as given (undo: back to an idea) |
| `gift_bought` | `id`, `occasion`, `giveOn`, `undo` | Keeps it as bought for an occasion, due on Give On (or moves it back) |
| `add_gift_person` / `delete_gift_person` | `name` | Manage gift people |
| `add_gift_idea` / `delete_gift_idea` | `person`, `idea` | Manage gift ideas |
| `get_important_dates` | — | All important dates |
| `add_important_date` / `update_important_date` / `delete_important_date` | (date fields) | Manage important dates |
| `preview_calendar_birthdays` | — | Preview birthdays from Joint Chaos calendar |
| `import_calendar_birthdays` | — | Import birthdays from Joint Chaos calendar |
| `get_chores` | — | All chores with cadence and check status |
| `add_chore` / `delete_chore` / `toggle_chore` / `update_chore` | (chore fields) | Manage chores |
| `get_chores_for_others` | — | Jobs for others, with Done Date, Paid and the reward as dollars (`amount`) |
| `add_chore_for_others` / `update_chore_for_others` / `complete_chore_for_others` / `delete_chore_for_others` | (job fields) | Manage jobs for others; complete stamps Done Date |
| `chore_for_others_paid` | `id` or `assignee` | Marks one job's reward paid, or all of a person's done, unpaid ones; returns the ids and total |
| `financial_goals` | — | Financial goals with progress |
| `add_financial_goal` / `update_financial_goal` / `delete_financial_goal` | (goal fields) | Manage financial goals |
| `simulate_scenario` | `goalId`, `changeType`, `amount` | What-if scenario calculation |
| `save_scenario` | `goalId`, `label`, `changeType`, `amount` | Save a scenario |
| `seed_financial_goals` | — | Seed sample financial goals |
| `get_vehicles` | — | All vehicles with service status |
| `add_vehicle` / `delete_vehicle` | (vehicle fields) | Manage vehicles |
| `vehicle_oil_change` | `id`, `date`, `mileage` | Log oil change |
| `vehicle_service` / `vehicle_mileage` / `vehicle_tire_change` | `id`, (fields) | Log vehicle events |
| `vehicle_emission_inspect` / `vehicle_safety_inspect` | `id`, `expiryDate` | Log inspection events |
| `vehicle_renew` | `id`, `item`, `date` | Renewed…: a new expiry date for registration, insurance, a warranty or an inspection (#245) |
| `vehicle_renewal_ics` | `id`, `item` | The calendar reminder for one item (#245) |
| `vehicle_body` | `id`, `body` | The card's icon: sedan, suv, truck, van or coupe (#245) |
| `get_contracts` | — | All contracts with expiry status |
| `add_contract` / `update_contract` / `delete_contract` | (contract fields) | Manage contracts |
| `log_contract_action` | `id`, `outcome` (`Renewed` / `Terminated`), `newEndDate` | Log an action against a contract (`outcome` because the route name already uses `action`) |
| `contract_shop_around` | `id` | Makes (or keeps) the Task to get quotes |
| `get_guests` | — | House guests from the calendar: `guests` (now and coming) with `stayKey`, `checked` and `people`, `past` (the last year), and the `prep` list |
| `guest_prep_check` | `stay`, `item`, `on` | Ticks or unticks a prep item for one stay |
| `guest_people` | `stay`, `n` | How many guests a stay has (1–20) |
| `guest_prep_list` | `items` (one per line) | The standard prep list every stay gets (Config `guest_prep_list`) |
| `get_profiles` / `save_profile` / `delete_profile` | (profile fields) | Manage traveler profiles |
| `get_growth` | — | Books, courses, skills |
| `add_book` / `update_book` / `delete_book` | (book fields) | Manage reading list |
| `add_course` / `update_course` / `delete_course` | (course fields) | Manage courses |
| `add_skill` / `update_skill` / `delete_skill` | (skill fields) | Manage skills |
| `record_practice` / `record_skill_practice` | `id`, `date` | Log skill practice session |
| `get_experiments` | — | All experiments with check-ins |
| `add_experiment` / `update_experiment` / `delete_experiment` | (experiment fields) | Manage experiments |
| `add_experiment_checkin` | `experimentId`, `note` | Log experiment check-in |
| `get_resources` / `add_resource` / `update_resource` / `delete_resource` | (resource fields) | Manage resource library |
| `fetch_resource_content` | `id` | Fetch and summarise a resource URL |
| `get_wish_lists` | — | Family/Christmas wish lists |
| `get_wish_list` | — | Personal wish list |
| `add_wish_item` / `update_wish_item` / `mark_wish_purchased` / `delete_wish_item` | (item fields) | Manage wish list |
| `add_bucket_activity` / `toggle_bucket_activity` / `delete_bucket_activity` | `bucketId`, `activity` | Manage bucket list activities |
| `get_pacing_status` | — | Current pacing / Away mode status |
| `away_status` | — | Away mode, and what it has held (Home banner) |
| `whoami` | `dash` (full, lite; optional) | Who the code belongs to: name, owner, version (full, lite or guest), `canSwitch` (owner only), the first page of the dashboard asking, hidden pages (#218, #261) |
| `guest_home` | `as` (owner only: preview that guest) | The guest page (#261): name, stay dates, ended, and only the parts that guest sees (House, Jobs, Stay) |
| `guest_tick` | `id`, `done` | A guest ticks a job: their own extra job, or a chore marked For sitter (shows as "Done by <guest>"). Never from a preview |
| `people_list` | — | Owner only: everyone, their view, codes, last seen and tab count |
| `agent_health` | `refresh=1` (optional) | Agent health: whether ARIA, TESS, HAILEY and VERA's own jobs ran on time |
| `get_notes`, `add_note`, `update_note`, `delete_note`, `pin_note` | — | Owner only (#252). `update_note` also takes `share`, `vault`, `hideLabel`, `backOn` (+ `backTask`) |
| `note_picture_view` | `id` | Owner only: a note's picture as a data URL |
| `run_log` | — | Owner only: VERA's scheduled runs from the Run Log, one entry per job with its last 7 runs, in VERA's time zone, which the card names (the logs sheet is moved to that zone; the retired second half of the night isn't listed) (System › Checks › Run log) |
| `trip_id_check` | — | Trip IDs (read only): rows with and without a Trip ID per trip tab, mismatches, clean since, ready for step 3, and what last reset the count (`lastReset`, #249) |
| `home_nightly` | — | Full Home's System health: when the nightly run last finished, and the step it stopped in if it didn't (read only) |
| `trip_orphans` | — | Trip IDs: the keys that name no trip, rows per tab, VERA's guess, the trips to pick from, and whether you can fix them (read only) |
| `script_props` | — | Owner only: every Script Property by name (never a value), grouped, each with what it is and where it belongs |
| `pto_strategy` | `year` (optional) | The PTO plan for this year or next: picks, budget, the accrual check, Use it before Dec 31, strategies and settings |
| `pto_close` | `preview` (optional) | January: last year's close per person (carry, Provisional/Final, Victoria's limit). December, or `preview=1`: what the close would carry and write, nothing saved. Otherwise `mode: 'none'` |
| `pto_close_set` (POST) | `person`, `carry` | Sets last year's carryover by hand (final). For Victoria her Dec 31 balance follows |
| `pto_strategy_settings` (POST) | `preset`, `overrides`, `reset` | Save the strategy and Advanced settings (Config `pto_strategy`), then re-plan |
| `pto_plan_accept` / `pto_plan_skip` / `pto_plan_remove` (POST) | `id`, `year` | Accept a break (VERA calendar + PTO Plan tab), skip or bring it back, take it off again |
| `pto_plan_follow` (POST) | `id`, `what` (`away` / `trip`), `on` | Away mode on the break's first day, or a pencilled trip in My Trips |
| `set_notif_while_away` | `key`, `value` (send/hold/due) | A notification's While away setting |
| `set_notif_delivery` | `key`, `value` (slack / email / off) | Where a kind goes (#250); check-ins slack / off, reads email / off |
| `get_visa_requirements` | `passport`, `destination` | Visa requirements lookup |
| `health_appointments` | — | All tracked health appointments with next-due dates, `doctor`, `phone`, `booked` |
| `appt_contact` | `person`, `type`, `doctor`, `phone` | Saves the typed doctor and phone |
| `appt_booked` | `person`, `type`, `on` (`''` clears) | Marks it booked (today by default) |
| `appt_book` | `person`, `type` | Makes (or keeps) the Task to call and book |
| `add_health_appointment` / `update_health_appointment` / `delete_health_appointment` | (appointment fields) | Manage health appointments |
| `log_health_visit` | `type`, `date` | Create DR: calendar event for a completed visit |
| `sync_life_plan_doc` | — | Sync Life Plan Google Doc to sheet |
| `saved_scenarios` | `goalId` | Get saved what-if scenarios for a goal |
| `dest_weather` | `destination`, `date` | Get weather forecast for a travel destination |

### POST Actions

| Action | Body Parameters | What it does |
|--------|----------------|-------------|
| `chat` | `message`, `session` | Send chat message (same as GET chat but supports longer payloads) |
| `trip_orphan_fix` | `key`, `how` (`merge` or `register`), `tripId` (merge) | Owner only: merge a key that names no trip into a trip, or register it as a past trip; then fills the Trip IDs |
| `trip_meta_repair` | `dryRun` (`yes` for the check) | Owner only: what the Trip details header repair would do, or does it and fills the Trip IDs |
| `acknowledge` | `id` | Acknowledge a flag |
| `snooze` | `id`, `days` or `until` | Snooze a flag |
| `resolve` | `id` | Resolve a flag |
| `add_takeout_restaurant` | `name`, `cuisine`, `phone`, `website`, `rating`, `notes` | Add takeout restaurant |
| `delete_takeout_restaurant` | `name` | Remove takeout restaurant and all its items |
| `takeout_ordered` (POST) | `name`, `dishes` | Records an order today on the restaurant and the dishes named |
| `update_takeout_item` (POST) | `row`, `item`, `for`, `rating` | Who a dish is for and its stars; refuses a row that moved |
| `update_takeout_restaurant` (POST) | `name`, `rating` | A restaurant's stars |
| `add_takeout_item` | `restaurantName`, `item`, `description`, `rating`, `notes` | Add item to a takeout restaurant |
| `delete_takeout_item` | `restaurantName`, `item` | Remove a takeout item |
| `log_purchase_run` | `items` (JSON array) | Log a grocery/purchase run to Purchase History |

Slack Events API payloads (Block Kit interactions and slash commands as form-encoded) and Telegram webhook payloads are handled automatically without requiring the `token` parameter.

---

## File Structure

| File | Purpose |
|------|---------|
| `Code.js` | CONFIG, TABS constants, all column headers, `nightlyRun()`, `writeFlags()`, `setupVERA()`, `setupTriggers()`, `createSheetTabs()`, `morningNudge()`, `escalateAgedFlags_()`, `getConfigValues()` |
| `WebApp.js` | `doGet()` / `doPost()` JSON API bridge — all 200+ action routes |
| `Chat.js` | Conversational AI engine — system prompt, context builder, action dispatcher, proactive insights |
| `Claude.js` | `getApiKey()`, `buildPrompt()`, `generateFlags()`, `parseFlags()` |
| `Calendar.js` | `getUpcomingEvents()` — reads all Google Calendars with label/color/status |
| `Tasks.js` | `getOpenTasks()`, `parseFlexibleDate()`, `suggestDueDates()` |
| `PTOStrategy.js` | Next year's PTO plan (#248): bridges over weekends and holidays (Verizon's yearly list, for both of you; never the work calendar's all-day events, and never a pay day) for both of you and each, strategies and Advanced settings, the budget with carryover and the month-by-month accrual cap, accept / skip, the nightly flags and the morning email's Time off section; until a year's holidays are on the work calendar, Ahmed's are assumed from Verizon's yearly list (New Year's, MLK, Memorial, Independence, Labor, Thanksgiving + Friday, Christmas) and Victoria's from the federal list |
| `FlagsTasks.js` | Automatic flags (the prefixes a nightly check keeps, and what clears each), snooze to a date, a task made from a flag, Done this week, Reopen; `taskNextId_`: a new task ID is one past the highest used that day, under the lock, so no two rows share one |
| `Slack.js` | Slack bot — send/receive messages, Block Kit builders, App Home, event/interaction handlers |
| `Summaries.js` | `writeSummarySnapshot()` — Metrics + Summaries tab auto-population |
| `Finance.js` | SAT budget reader + Transactions reader; `getFinanceSummaries()` |
| `FinancialGoals.js` | Financial goals CRUD + what-if scenario simulator |
| `PTO.js` | PTO calendar parsing, stats computation, suggestion engine |
| `Goals.js` | Goals CRUD; `getGoals_()` |
| `Projects.js` | Projects CRUD; the derived model and health verdict (`decorateProject_`, `projectHealth_`); `setProjectTaskStatus_()` keeps `Completed On` in lockstep with status; `setProjectFields_()`/`reorderProjectTasks_()`; `PROJECT_PLAN_GUIDANCE_` — the single copy of how VERA plans a project, shared by the chat prompt and the drafting endpoint; `getProjectsSummaryForContext_()`; `ensureProjectsSchema_()` widens an existing tab to the current `PROJECT_HEADERS` |
| `PatternRecognition.js` | Cross-domain pattern recognition — 7 compound patterns |
| `SignalLearning.js` | Flag engagement tracking, noise suppression, score engine |
| `Pacing.js` | Trip detection for Away mode, pacing mode, miss-rate checker, capacity mode |
| `People.js` | Sign-in codes per person (fingerprints only), one Access tab per version (Access · Full / Lite / Guest; the old Access tab split once, #261), whoami, the owner's People & access endpoints (guests: `people_add_guest`, `people_guest_update`, `people_end`), Slack's verification token; Rename (`people_rename`) changes a name in the list and its column in every Access tab together |
| `GuestPage.js` | The guest version (#261, #262): the guest lock (`guestGate_`: a guest's code opens only the guest routes), the guest page's House, Jobs and Stay from the household cheat sheet and Chores, a sitter's ticks |
| `WorkTrips.js` | Working Trips (working remotely) and Business Trips (the employer sends you), by the trip's Context; who's working (`set_trip_working`, kept by Trip ID in the VERA State tab, defaulting to the Traveller); no PTO, busy only for the people on a trip, Employer pays, and the packing and day-plan lines for working days (Config `work_hours_<name>`, 9-18) |
| `ScriptProps.js` | System › Checks › Script Properties: names in groups, never values; Move settings now; Move running notes (to the VERA State tab); Remove the old copies (only those already in their new home) |
| `Renewals.js` | Vehicle renewals: Coming up, the flags, the calendar reminder, Renewed… and the card's icon |
| `AgentHealth.js` | Agent health: each Claude agent's Run Log (read only), the Late / Failed rules, the nightly flags and #vera-logs notes |
| `Notify.js` | Notifications (#250): one home per kind, quiet hours, the daily cap, Held for this email, the count line, movement on a schedule, check-in times to the minute, #vera-act-now caps and VERA's decision deadlines |
| `Notes.js` | Notes (#252): tags, routing on explicit words, ✨ for VERA, the Vault (hidden on screen), Back on, pictures, link previews, Tidy tags; POST `note_capture`, `note_undo`, `notes_retag`, `note_link_preview`, `note_picture`, all owner-only |
| `RunLog.js` | VERA's own Run Log: a row per scheduled run, written as it starts and as the nightly steps go by, completed from the heartbeat; a run Apps Script cut off is marked Cut off with the step it died in. In the sheet set by Config `run_log_sheet_id`, a tab per job (else one Run Log tab in VERA's sheet); 30 days kept |
| `Away.js` | Away mode: the switch, the While away settings, which flags get through, the away edition of the morning email |
| `Reminders.js` | Anticipator rule engine + Explorer daily discovery bulletin; `hourlyCheck()` |
| `WeekendPlanner.js` | Weekend Decision Memo — Wednesday 8am delivery; `testWeekendMemo()` dry-runs it on demand |
| `PreTripBriefing.js` | 48-hour pre-trip briefing flag generation |
| `Trips.js` | **Trip identity.** The `Trips` registry — an immutable `TRIP-xxxxxxxxxxxx` per trip; `resolveTripId_` matches on calendar event ID, then alias, then label + date proximity, and never guesses between two candidates; `repairOrphanTripKeys_` merges trips that split before it existed |
| `PostTripCapture.js` | Post-trip debrief prompt trigger |
| `TravelDayBriefing.js` | Day-of travel briefing |
| `FlightStatus.js` | Real-time flight status polling via AviationStack |
| `EmailParser.js` | Gmail travel confirmation email scanner + Claude batch classifier |
| `EmailAdmin.js` | Email follow-up tracking |
| `HealthTracker.js` | DR: calendar appointment tracker + interval-based flagging |
| `GymTracker.js` | EXERCISE calendar event scanner → Gym Log |
| `Fitness.js` | Weekly consistency checks + travel gap detection |
| `ImportantDates.js` | Birthday auto-sync from Joint Chaos calendar; important dates flagging |
| `MonthlyReview.js` | Monthly life review generator (1st of each month) |
| `MealPlan.js` | Weekly meal plan management; move/swap between days and weeks |
| `MealBoard.js` | Meal Plan page: recipe photo, prep time and "on list x/y" on each dinner; the week's ingredients by store, and adding them |
| `Pantry.js` | Purchase history EMA model + auto-restock predictions |
| `Shopping.js` | Shopping list CRUD; recipe-to-shopping |
| `Memory.js` | Memory event log (vacation start/end, etc.) |
| `Interests.js` | Shared Interest Ledger CRUD; `getSharedInterestLedger_()` |
| `Scheduler.js` | Utility scheduling helpers |
| `Weather.js` | OpenWeather API integration for ticker and destination forecasts |
| `Growth.js` | Books, courses, skills CRUD |
| `Experiments.js` | Experiment tracker + check-in log CRUD |
| `Contracts.js` | Contract CRUD + expiry flagging (`checkContracts_()`) |
| `TestBench.js` | **The index of manual test entry points.** One `tb*` callout per user-facing feature, grouped into four sections, with knobs at the top because the Run menu cannot pass arguments. Clears the relevant dedup guard before anything that would otherwise silently no-op |
| `MyTrips.js` | Travel › My Trips: calendar trips, pencilled-in trips, a 15-month strip and past trips (#220) |
| `TripEmails.js` | Who's travelling, and per-trip Travel Day email recipients (`teResolve_`) (#233) |
| `TripShare.js` | Share or export a trip (Agenda › Share or export): the itinerary email, the printed trip sheet, the offline PDF and the .ics file, all built from the trip's own Itinerary rows. What goes out (#268): a masthead (destination, the cities, the route with nights), tables of flights, stays and trains/transfers (confirmation numbers only when ticked), then day by day with a theme per day (Departure, Arrival, To <city>, <place> day trip, Exploring <city>, Free day, Home), the items in Morning / Afternoon / Evening, a landing line the morning after an overnight flight, and where you sleep that night. Two looks, **Warm** (serif, rust) and **Clean** (black and white), picked in the share window and remembered on the device; the email uses only fonts every mail app has, the printed sheet loads the real typefaces |
| `TripIds.js` | A Trip ID column on the ten trip-keyed tabs (#239): `tripIdStampAll_` fills blanks nightly and records a clean night, `backfillTripIds()` once by hand, never overwrites an ID; `webTripIdCheck_` is the read-only System › Checks › Trip IDs panel; `webTripOrphans_`, `webTripOrphanFix_` and `webTripMetaRepair_` are its fixes (owner only) |
| `SheetStyle.js` | The VERA sheet's look as a script (#235): `styleVeraSheet()`, run by hand from the editor, re-applies headers, banding, tab colours, column formats and colour rules, and orders the tabs: Config first, Access second, Flags third, then every other tab in its coloured group (a tab no group names goes in "Other"), and VERA's own grey tabs (System Log, Run Log, VERA State…) last and hidden, since VERA reads them by name; it ends on Config; never writes a value or moves a column; new tabs get it from `ensureSheet` `sortTabsAlphabetically()` puts Config, Access and Flags first, then each dashboard area's tabs together (Today, Travel, Money, Home Front, Health, Career, Life, Other, VERA's own), alphabetical inside each group, and gives any tab with no colour its area's colour (Eye Rx with Health; Subscriptions, Gift Cards, Coupons and Resell List with Home Front). |
| `TravelerProfiles.js` · `TripReadiness.js` | Traveller documents, trusted traveller, memberships, preferences, health (last 4 digits only); per-traveller trip readiness (`trdReadiness_`) (#227) |
| `Luggage.js` · `LeavingHome.js` · `PackPlus.js` | Bag advice and Our bags (#230); leaving-home checklists and Heading out (#231); enriched packing: statuses, staples, outfits, buy list, checkout, review (#234) |
| `TripList.js` | The trip list: "Before we go" to-dos and "While we're there" stops per trip, on the Trip List tab. The owner's dated before items are mirrored as Tasks (tagged `VERA trip list:<id>`; ticking either ticks both, `tripListSync_` nightly); Victoria's dated items show on her lite Today 3 days ahead; open items in the pre-trip brief; the day's city stops in the travel-day email; chat "add X to the Lisbon trip list" (no AI); Discover's + List. Never a flag |
| `TripGifts.js` · `Places.js` · `BucketPlus.js` | Gifts per trip; Countries and the Bucket List with best months, points and long weekends (#227, #228); finished trips become Visited: each country you stayed in (layovers and home left out), the year it ended, who went, linked by Trip Key, once per trip so a deleted row stays deleted; past trips catch up a few per run (`plCloseEndedTrips_`, nightly and on opening Places, #251). Each such visit carries the city from the itinerary (`plCityFrom_`) and the trip's name as its tag (`plTripTag_`, a leading "Vacation:" dropped); your own row for that country that year with no Trip Key is linked instead of duplicated. A one-time fix (`plFixAutoVisitsOnce_`, Script Property `PL_AUTO_VISITS_FIXED`) merged the first version's duplicates. The By year card titles a visited trip by its countries, with the trip's name as the tag when there's no occasion |
| `GroceryRun.js` · `Groceries.js` | Log a grocery run from a receipt; grocery runs and spend (#229) |
| `Budget.js` · `BillSchedule.js` · `FinSummary.js` · `PhonePlan.js` · `PlannedPurchases.js` · `PlannerGoals.js` · `NetWorth.js` | Finances: budget + What-if, bills & cashflow, summary + quarterly check-in, phone plan, big buys, planner goals and net worth (#224–#226) |
| `FamilyPlanning.js` · `Cycle.js` | One shared family plan; the cycle tracker under Trying |
| `CareerCredentials.js` | Certifications and degrees, renewal reminders, shared with the job agent (#223) |
| `Life.js` · `LifeGrowth.js` · `ComingUp.js` · `QuickCapture.js` | Life: Explore, Growth, Coming up and Quick capture (#222) |
| `TechGear.js` | Tech gear in Warranties & Service: owner, model, serial, support end (looked up as an estimate), protection plan; plan / support / trade-in flags |
| `Agora.js` | AGORA, the teachers' lounge in Life › Learn: moods, levels, trips, today's free slot, the trip box and the Checks roll call |
| `PracticeLogs.js` | Language-app practice logs (ÉLISE and later apps) read each night into a Growth goal (#259) |
| `System.js` | The System tab's data |
| `appsscript.json` | OAuth scopes: Sheets, Calendar, UrlFetch, Mail, Drive, Tasks, Triggers, External requests |
| `docs/app.js` | **The dashboard source — edit this.** React app in `React.createElement` form (no JSX) |
| `docs/index.html` | Self-contained page GitHub Pages serves: CSS + inlined React bundle + a copy of `app.js`. **Generated — do not hand-edit** |
| `docs/build.js` | Regenerates `index.html` from `app.js`. `--check` verifies they match |
| `docs/dashboard-lite.html` | Victoria's lite dashboard (compiled in the browser) |
| `docs/guides/` | The user guide, cheat sheet, lite guide and System Documentation (+ PDF); `docs/guides/pdf/` holds the PDF builder |
| `docs/trip-handoffs.md` | Copy-out / paste-back formats for the travel agents |
| `docs/.nojekyll` | Tells GitHub Pages to serve all files, including ones starting with `_` |
| `babel.config.json` | **Legacy, unused.** The dashboard no longer uses Babel or JSX |
| `push.ps1` | One-command deploy: builds dashboard → pushes to Apps Script → redeploys web app → commits to GitHub |

---

## Dashboard Development

The dashboard is served by GitHub Pages from `docs/index.html` at
`https://aeraky1565.github.io/VERA-My-Chief-of-Staff/`, and talks to the Apps
Script web app over the `?action=` JSON endpoints in `WebApp.js`.

**There is no JSX and no Babel step.** The app is written directly in
`React.createElement` form. Commit `ada15e2` removed `type="text/babel"` when
the dashboard grew large enough that in-browser Babel timed out and produced a
blank page.

### Architecture

```
docs/app.js          ← THE SOURCE. Edit this for UI changes.
      │
      │  node docs/build.js
      ▼
docs/index.html      ← generated: CSS + inlined React bundle + app.js copied
                       into the final <script> block. Served by GitHub Pages.
                       Self-contained, so the dashboard has no CDN dependency.
```

`index.html` inlines everything rather than loading `app.js` with a `<script
src>`, which is why the two files must be kept in step.

### Making dashboard changes

1. Edit `docs/app.js`.
2. Run `node docs/build.js` (or just run `push.ps1`, which does it as step 0).
3. Commit **both** files. GitHub Pages picks the change up within a few minutes.

> **Never hand-edit `docs/index.html`** — `build.js` overwrites its app block.
> Run `node docs/build.js --check` to verify the two are in sync; it exits
> non-zero if they have drifted.

#### Why the build script exists

The two files used to be synced by hand, which failed silently: commit
`58c4245` updated `app.js` but not `index.html`, so a shipped feature never
reached the live dashboard and nothing caught it. `build.js` makes the sync
mechanical and `--check` makes drift detectable.

### Blank page troubleshooting

| Symptom | Likely cause | Fix |
|---------|-------------|-----|
| A change to `app.js` isn't visible on the dashboard | `index.html` wasn't rebuilt | Run `node docs/build.js`, commit both files |
| Not sure whether the two files match | — | `node docs/build.js --check` |
| Blank dark-blue page, no console errors | The app block failed to parse | Open the console; check `index.html`'s last `<script>` block is intact |
| 401 Unauthorized JSON response | The browser's saved code isn't `VERA_WEB_TOKEN` or a current sign-in code ("Sign out everywhere" stops a person's codes) | Re-enter the code via the ⚙ icon, or make a new one in System › People & access |
| Dashboard works locally but not on GitHub Pages | GitHub Pages hasn't redeployed yet | Wait 2–5 min, or check the Actions tab for deploy status |

---

## Tests

Two layers, and the distinction matters:

| | `tests/source/` | `tests/regression.spec.js` |
|---|---|---|
| Tests | the committed source | the **deployed** dashboard |
| Needs | a checkout | Pages published, `VERA_URL` + `VERA_TOKEN` |
| Runs on | every push and PR, any branch | push to `main`, after a 90s wait |
| Size | 64 files, 3115 assertions | 185 lines |

```bash
npm ci
npm test              # everything
npm run test:source   # node tests + controls — ~15s, and what gates the deploy
npm run test:ui       # the ones that render in Chromium — ~2min
node tests/run.js --list
```

### No FX Fee, and the International Travel cheat-sheet row

`Credit Cards` carries a **`No FX Fee`** Yes/No column, and the cheat sheet gained an
**International Travel** row listing the cards worth using for miscellaneous purchases
outside the US.

That row is unlike every other row in the panel. The others group **Card Rewards** rows
somebody typed; this one is **derived** from the card's FX flag, because "which card can
I use abroad" is a property of the card, not a reward category.

**Blank means not offered.** The flag is read as a boolean with unset → `false` — the
Card Perks `=== 'yes'` convention, deliberately *not* `Active`'s default-to-`'Yes'`. The
costs are asymmetric: a card wrongly offered costs ~3% of a foreign purchase, a card
wrongly withheld costs a tick in a box. **So the row is absent until cards are marked**,
which is the safe default made visible rather than an empty heading implying "no good
options".

**That safe default also made the whole feature invisible.** It shipped with no column in
the card tracker, its only on-row presence a 🌍 that renders when the flag is already
`Yes`, and the words "No FX Fee" appearing in exactly one place in the UI — a label inside
the edit modal. Nothing was marked, so nothing rendered anywhere, and there was no way to
tell from the tracker which cards still needed answering.

The tracker now has a **`No FX` column with three states**, because two were not enough:

| shows | `noFxFee` / `noFxFeeSet` | means |
|---|---|---|
| 🌍 **Yes** | `true` / `true` | no foreign transaction fee — appears under International Travel |
| **No** | `false` / `true` | answered: this card charges one |
| **Set** (amber, dashed) | `false` / `false` | **never answered** — the backlog marker |

> **`noFxFee` stays a boolean and `noFxFeeSet` is a second, display-only field.** Making
> `noFxFee` a tri-state string would have been the obvious way to get the third state and
> is the dangerous one: **`'No'` is truthy**, so `filter(c => c.active === 'Yes' &&
> c.noFxFee)` would start offering every card explicitly marked as charging a fee. For the
> same reason **nothing may filter on `noFxFeeSet`** — the moment something does, blank
> stops meaning "do not offer this one" and the asymmetry above is lost. `test_cardfx.js`
> asserts it appears in no filter, in `WebApp.js` and both dashboards.

Clicking the cell toggles the **effective** value, so an unset card goes straight to `Yes`
— the intent when working through which cards are fee-free. It is a one-field
`update_card`, so it needs no new web action and rides the route that already calls
`ensureCreditCardSchema_`: **the first toggle widens a 13-column sheet to 14 and writes the
`No FX Fee` header itself.** Nothing has to be run in the Apps Script editor. The handler
calls `e.stopPropagation()` because the row's own `onClick` opens the detail modal, which
would otherwise cover every change the moment it was made.

**The flag is the gate; the benefits decide the order.** Each qualifying card contributes
one entry, from the best basis available to it:

| tier | basis |
|---|---|
| 1 | the card's own typed `International Travel` reward row — the most explicit signal there is |
| 2 | `General Spend` / `Everything Else` — applies to *any* purchase abroad |
| 3 | a category whose name hints at travel (`travel`, `hotel`, `flight`, `airfare`, `dining`, `restaurant`, `transit`) |
| 4 | nothing — still listed, it is still free to use abroad |

**Tier beats rate, and that ordering is the point:** a card earning 2x on *everything*
abroad beats one earning 4x on dining only. A tier-3 rate is conditional, so `cheatLabel`
renders it **with its category** — `Chase Sapphire Preferred (3 x points · travel)` — and
a tier-1 or tier-2 rate carries no basis because it already applies to whatever you are
buying. Tier 3 is keyword-matched against free text, which is a heuristic; it is
acceptable *only* because the category is shown, so a questionable match is visible rather
than silently inflating what a card looks worth abroad.

> **The row is built from the card list, never from `byCat` — and that is a bug fix.**
> `byCat` groups reward rows by their free-text category and is gated only on the card
> being active; **it never looks at `noFxFee`.** Because `International Travel` is
> typeable, and because before this flag existed typing such a row *was* how you recorded
> "use this card abroad", those rows landed in `byCat` as an ordinary category. The old
> code then merged with `existing.top.concat(intl).slice(0, 2)` — two typed entries filled
> both slots, the correctly-filtered cards were appended behind them, and `slice` threw
> every one away. **The live row ended up listing exactly the cards that do charge a
> foreign transaction fee.** It was silent because `cheatLabel` formats a typed row and a
> derived entry identically. The whole reconciliation also sat inside `if (intl.length)`,
> so with nothing marked a typed row rendered alone — the one case the row must be absent.
>
> The reserved category is now **deleted** from `result` and the row rebuilt from the
> cards, so the leak is impossible rather than guarded against. It is matched on a
> **normalised** category (`trim().toLowerCase()`), because an exact `===` let
> `international travel` or a trailing space create a second, visually identical row that
> escaped every check.

Three things that are easy to get wrong here and are pinned by tests:

- **One label helper.** `copyCheatSheet` and the panel each built
  `cardName (rate rateType) | conditions` *independently*, in both dashboards. A
  fee-free card with no rate rendered `"Citi Double Cash (  )"` in every one of them, and
  fixing one would have left the Copy button disagreeing with the panel it copies. There
  is now a single `cheatLabel`.
- **Two representations meeting.** The server returns `noFxFee` as a **boolean** so the
  memo can filter on it directly, and takes `'Yes'`/`'No'` back. Without a conversion in
  the card modal the select had no matching option and saving posted `"true"`, which is
  not `'yes'` — so **editing any card silently turned its own FX flag off.**
- **The category field is free text**, so `International Travel` can also be typed as a
  real reward row. That row is **reserved**: any `byCat` row of that name is dropped and
  the heading is rebuilt from the fee-free cards, so there is exactly one of it and
  nothing in it escaped the FX gate. A typed row still counts — as tier 1 — but only for
  a card that qualifies.

> No migration: `ensureCreditCardSchema_` already widens the sheet and rewrites the
> header row whenever it does not match `CREDIT_CARD_HEADERS` — it exists because Credit
> Limit was added the same way. And `webUpdateCard_` addresses columns by **number**, so
> `test_cardfx.js` derives every expected index from the header list in both directions:
> an index that drifts writes the FX flag into Notes, and an absent entry means the edit
> form can never save it at all.

### The card-perk calendar lifecycle

September's perk reminders were still on the shared calendar in October, and nothing
could remove them. Both halves of that are worth writing down, because one of them
wasn't a bug:

| | When |
|---|---|
| flag raised | 0–14 days before the perk's period end |
| **email + calendar event** | **≤ 7 days**, once per perk per period (a `PERK_NOTIFY_*` script property gates it, after they fired up to 15 times each) |
| event deleted on mark-used | `deletePerkReminderEvent_`, and **only while the date is still in the future** |
| event deleted once lapsed | `purgePastPerkReminderEvents_`, nightly in the **tail** |

**So a monthly perk ending 31 Oct gets its calendar event on 24 Oct.** Seeing nothing
for October on the 6th was correct, not a missing run — that half of the report was a
false alarm, and it is written down here so it doesn't get reported twice.

**The deletion half was a real gap.** `deletePerkReminderEvent_` had exactly one caller
— the dashboard's mark-used toggle — and refuses anything in the past on purpose
(*"a past event is history"*). Nothing in the nightly run touched perk events at all, so
a perk never redeemed kept its reminder for ever.

Deleting those loses nothing: the events are **nudges, not records**, and the audit
trail already lives in the Flags sheet, where `closeExpiredPerkFlags_` marks every
lapsed perk `expired` and feeds `recordFlagOutcome_`.

Three things make a destructive sweep over a **shared** calendar safe:

- **Only events whose description carries `VERA-PERK:`.** Not `VERA` — `ImportantDates.js`
  writes `VERA-DATE:<id>:<year>` into birthday and anniversary descriptions, and those
  legitimately stay on the calendar after the day has passed. A loose match would delete
  someone's birthday. The test has a past-birthday fixture precisely so the loose-match
  control has something to bite on.
- **Only events strictly before today.** An all-day event on the 29th spans the 29th to
  the 30th, so a window ending at today 00:00 would catch *today's* reminder through
  `getEvents` overlap semantics — and a perk whose period ends today is still live.
- **Preview before delete.** `tbPerkEventPurgePreview()` lists the dates and perk names
  and removes nothing; `tbPerkEventPurgeRun()` is a separate function.

> **Driven off the calendar marker, not off flag state.** Hooking
> `closeExpiredPerkFlags_` looked tidier and is fragile: it skips flags already
> resolved, so it would get exactly *one* night per period to delete the event and a
> night dropped for time would orphan it for ever. A 40-day window means any missed
> night is caught by the next one.
>
> The nightly sweep lives in the **tail** because the head's three perk steps are
> already #32–34 of 37 and so among the first the budget drops. And
> `deletePerkReminderEvent_`'s past-event guard was **not** relaxed — that would have
> been the lazy way to clear September and would have broken documented behaviour with
> its own tests.

The backlog sweep is in `TestBench.js` rather than the dashboard: the Credit Card Hub is
one minified `React.createElement` line, and wedging buttons into compiled output for a
run-once operation is risk without return. The `preview_perk_event_purge` /
`run_perk_event_purge` endpoint actions exist, so wiring UI later is one step.

### A failing CI run has to say what failed

The suite went red and said nothing else. Working out *which* requests hung was only
possible from the **step timings**:

| Run | `Run regression tests` | |
|---|---|---|
| passing | 15:20:33 → 15:21:19 — **46s** | the healthy baseline |
| failing | 15:07:42 → 15:11:22 — **3m40s** | ~4 requests hanging |

With `retries: 1` and a 20s request timeout, four hung requests retried once is ≈160s
on top of a normal run — which is the arithmetic that identified the failure mode
without ever seeing the log. That is too much work for a red tick, and it was forced,
because **the step log and the uploaded artifact are both served from blob storage**
that an API client cannot follow, and `workflow_dispatch` is not available to every
token. One failure cost a whole push to identify.

Three things close it:

- **The `github` reporter** (`playwright.config.js`, CI only). Its `::error` output
  becomes **check-run annotations**, and `repos/{owner}/{repo}/check-runs/{id}/annotations`
  *does* answer — so a failure now names itself through the one reachable endpoint.
- **The Slack message lists the failing test titles**, read from the `results.json` the
  JSON reporter already writes, via `tests/failing-titles.js`. A real script rather
  than a `node -e` one-liner in the YAML, because the moment it matters is a failing
  run — the worst moment to be debugging the thing that reports failures. It is capped
  at 8 titles (a total outage fails everything; a wall of lines is not a report) and
  the payload is built with `jq`, so a quote in a test title cannot produce malformed
  JSON and lose the message.
- **Every endpoint call is timed and printed on every run**, passing or not, with a
  slowest-first summary and the never-answered actions called out by name. Same reason
  the nightly run reports its slowest steps unconditionally: a request creeping from 1s
  towards its timeout is worth seeing while it is still creeping.

And **one warm-up request** ahead of the API block, with a 45s budget and no assertion.
The suite runs immediately after the deploy re-points the Apps Script deployment, and
the first call to a new version is cold. Its printed duration is the discriminator:
slow warm-up then fast tests means cold start; slow everything means the endpoint
itself is unwell.

> Honest about what that last one is: hardening plus a measurement, not a demonstrated
> fix. The passing run above also followed a deploy.

### When the regression suite times out

`tests/regression.spec.js` calls `action=regression_test` on the live web app, which
runs nine read-only checks serially — including `CalendarApp.getAllCalendars()`, whose
latency is Google's and not ours.

It used to have no time budget at all. When the nine checks overran the spec's 60-second
patience the request simply never returned, and because the response carries the
per-check timings, **a slow check produced a timeout that named nothing**:

```
TimeoutError: apiRequestContext.get: Timeout 60000ms exceeded.
  - → GET ***?action=regression_test&token=***
```

`REGRESSION_BUDGET_MS` (45s, deliberately inside the spec's 60s — **raise them
together or not at all**) now stops it *starting* a new check once the budget is
gone. Those checks come back `status: 'skipped'`, the response is sent, and the spec
prints every check with its timing plus the total against the budget.

An overrun still fails the build — *"I ran out of time"* is not a clean bill of health
— but it now fails naming the last check that completed and how long it took. Checks
are deliberately **not** reordered cheapest-first: that would make the suite look
healthier while hiding the thing worth finding.

> Same lesson as the nightly run above, in a different place: Apps Script work that
> outgrows its time box reports as **silence**, and silence is indistinguishable from
> never having happened. Both now answer before they are cut off.

`tests/run.js` discovers `tests/source/test_*.js`, classifies each by whether it
*requires* `playwright` or `@babel/standalone`, and runs it. Classification is by
require rather than by mention, because several pure-Node tests discuss both in their
comments — `test_globals.js` greps the source for them.

**How these tests work.** They read the repo's own `.js` files, brace-match the real
function out by name, and run *that* function in a `vm` with the Apps Script surface
stubbed. Never a copy: a transcription only proves the transcription works. So
`test_perkflagclose.js` runs the actual `closeExpiredPerkFlags_` from `Code.js`, and
renaming a column header in `FLAG_HEADERS` breaks it.

**Every behaviour has a negative control.** The `ctl_*.js` runners write a mutated copy
of the source to a temp directory, point the test at it with `VERA_ROOT`, and assert
the test *fails*. A test that cannot fail is not a test, and several here have gone
vacuous after a refactor — cache moved behind a helper, a constant changed, a guard
relocated. That is why the controls run in CI beside the tests and not as an
afterthought.

**A test may declare that it is supposed to fail.** `test_triprow_control.js` is the
card layout *without* the wrap fix, so the assertions in `test_triprow.js` can be shown
to bite. It carries

```js
// EXPECT-FAILURES: 6
```

and the runner checks that count **exactly**. Too few is as much a failure as too many:
if the control ever passes clean, the thing it controls for has stopped guarding
anything.

**The deploy waits for `test:source`.** `deploy.yml` gained a `fast` job that runs the
node tests and the controls, and `deploy` needs it. Before that, the only thing between
a push and the live Apps Script project was `node --check` — syntax — so a commit that
broke the perk period keys deployed to the running assistant and was found out
afterwards. The browser tests deliberately do **not** gate it: they cannot tell you
anything about the `.js` files being pushed, and `workflow_dispatch` still forces a
deploy by hand when a test is wrong and something urgent is broken.

> Commit messages before this section existed refer to `scratchpad/test_*.js`. That is
> the same file, at `tests/source/test_*.js`; the suite lived in a temp directory until
> it was brought into the repo.

---

## Setup & Deployment

### Step 1 — Create the Life OS Google Sheet

1. Go to [sheets.google.com](https://sheets.google.com) and create a new blank spreadsheet.
2. Name it "VERA Life OS" (or anything you prefer).
3. Copy the Sheet ID from the URL: `https://docs.google.com/spreadsheets/d/`**`THIS_PART`**`/edit`.

### Step 2 — Set up clasp and push files

1. Install clasp: `npm install -g @google/clasp`
2. Log in: `clasp login`
3. In the repo directory: `clasp push`
4. Alternatively, use `push.ps1` to push to Apps Script and GitHub simultaneously.

### Step 3 — Set the Script Properties (secrets)

In the Apps Script editor: **Project Settings → Script Properties → Add property**.

Minimum required:

| Property | Value |
|----------|-------|
| `VERA_SHEET_ID` | Your Life OS Sheet ID from Step 1 |
| `CLAUDE_API_KEY` | Your Anthropic API key |
| `VERA_WEB_TOKEN` | Any random string (e.g. generate with `openssl rand -hex 16`) |

Optional, as you turn features on:

| Property | Value |
|----------|-------|
| `SLACK_BOT_TOKEN` | Slack bot OAuth token (if using Slack integration) |
| `SLACK_ALLOWED_USER_IDS` | Slack user IDs allowed to chat with VERA |
| `AVIATIONSTACK_KEY` | AviationStack API key (if using flight status) |
| `GOOGLE_STATIC_MAPS_API_KEY` | Google Maps key — the travel email's route map and point-to-point travel times |
| `WEATHER_API_KEY` | OpenWeather API key (if using weather) |
| `VERA_SEARCH_API_KEY` | Serper.dev or Tavily API key (if using web search in chat) |

Everything else goes in the Config tab once Step 4 has created it: at least
`morning_nudge_email`, then the sheet ids, logo and Slack channel ids as you need them
(see **Settings in the Config tab** above).

### Step 4 — Run setupVERA() once

In the Apps Script editor, select `setupVERA` from the function dropdown and click Run. This will:

- Create all sheet tabs with headers and default config rows
- Create the SignalLearning tab
- Install all 5 time-based triggers (`nightlyRun`, `morningNudge`, `hourlyCheck`, `checkFlightStatuses_`, `runEmailScan_`)

You will be prompted to authorise the required OAuth scopes. Approve all of them.

### Step 5 — Deploy as Web App

1. In the Apps Script editor: **Deploy → New deployment**
2. Type: **Web App**
3. Execute as: **Me**
4. Who has access: **Anyone**
5. Click **Deploy** — copy the Web App URL

### Step 6 — Set the dashboard link

1. Deploy the React dashboard to Netlify (or any static host).
2. In the Config tab, add the row `vera_dashboard_url` → your dashboard URL.
3. The morning email will now include an "Open VERA Dashboard →" button.

### Step 7 — Configure Slack (optional)

1. Create a Slack app at [api.slack.com/apps](https://api.slack.com/apps).
2. Add the `chat:write`, `channels:history`, `app_mentions:read`, and `users:read` scopes.
3. Enable the Events API. Set the request URL to your Web App URL.
4. Subscribe to the `message.channels` event type.
5. Install the app to your workspace and copy the Bot OAuth token → `SLACK_BOT_TOKEN`.
6. Add the bot to your channels and put each channel ID in its Config row (`slack_chat_channel_id`, `slack_notifications_channel_id`, `slack_act_now_channel_id`, `slack_logs_channel_id`).
7. Add the Config rows `slack_ahmed_user_id` and `slack_victoria_user_id`, and the Script Property `SLACK_ALLOWED_USER_IDS`.

### Step 8 — Add Config tab rows for customisation

After running `setupVERA()`, the Config tab will be seeded with defaults. Customise as needed:

```
calendar_label:Ahmed            | personal
calendar_label:Victoria         | household partner
calendar_label:Eraky Family     | family (shared)
skip_calendars                  | Holidays in United States, Birthdays
weather_location                | Austin, TX
weekend_planner_home_city       | Austin, TX
```

### Step 9 — Redeploying after code changes

Run `push.ps1` — it handles everything automatically:

1. Builds the dashboard — `docs/app.js` → `docs/index.html` (`node docs/build.js`)
2. Pushes all `.js` / `.html` files to Apps Script via `clasp push`
3. Creates a new Apps Script deployment version (`clasp deploy`) so the Web App picks up changes immediately
4. Commits and pushes to GitHub (GitHub Pages redeploys within 2–5 minutes)

The Web App URL never changes. Chat history is preserved in Script Properties across redeploys.

### Step 10 — Deploy cadence in CI (why most pushes do not mint a version)

A push to `main` touching a root `.js` file always runs `clasp push`. It does **not**
always run `clasp deploy`, because those two cost different things:

| | serves | cost |
|---|---|---|
| `clasp push` | time-driven triggers, the Apps Script editor, every `tb*` testbench function | free |
| `clasp deploy` | `/exec` — the web app both dashboards call | one of **200** versions |

Google caps a project at 200 versions and offers **no API to delete one**; they are
cleared by hand in the editor, and the ceiling has already blocked a deploy once. So
`.github/workflows/deploy.yml` mints a version only when one is needed:

- **`[deploy]` in a commit's SUBJECT LINE** — mark it when the change is reachable from
  `WebApp.js`'s `doGet`/`doPost` switch: a dashboard action, a reader behind one, or
  `docs/` work that calls a new action. Leave it off when the change is reached only
  from `nightlyRun`, an email, or `TestBench.js` — those run pushed head code and are
  live the moment the push lands. The subject only: a commit **body** that merely
  mentions `[deploy]` — explaining the cadence, or quoting a reverted commit — does not
  opt in, which it did once and cost a version.
- **running the workflow by hand** (Actions → Deploy to Apps Script → Run workflow) —
  the escape hatch, and how to deploy a commit whose marker was forgotten.
- **the Sunday reconcile** (`37 17 * * 0`) — it reads the sha out of the live
  deployment's description and deploys only if something `/exec` **serves** has changed
  since then. "Drift" is a diff of the same files as the push filter above, not a sha
  comparison: a commit touching only tests or docs moves `main` without changing
  anything Apps Script runs, and treating that as drift would mint a version every
  Sunday for ever. A forgotten marker therefore costs at most a week of lag, and
  nothing at all when nothing drifted.

Every skipped deploy prints a notice naming both shas — what was pushed, and what
`/exec` is still serving — so the gap is never silent. The workflow also warns once the
project passes 180 versions; the warning can never fail the job.

The description `Auto-deploy <short sha>` is **load-bearing**: the reconcile parses it
(`scripts/clasp-parse.js`, tested by `tests/source/test_deploycadence.js`). `push.ps1`
writes the same format for the same reason. The marker is read by
`scripts/deploy-marker.js`, which fails **closed** — unreadable input mints nothing —
while the drift check fails **open**. A missed marker costs a week at worst, because the
reconcile catches it; a spent version cannot be reclaimed.
