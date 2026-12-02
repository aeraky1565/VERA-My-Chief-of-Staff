import html, os, sys
OUT = sys.argv[1]
NAVY='#14213d'; INK='#1f2a44'; MUTE='#5b6680'; LINE='#c9d1e3'; GOLD='#b8902f'; GOLDBG='#fbf4e2'
BLUE='#2f6fd6'; BLUEBG='#eaf1fd'; GREEN='#2b8a57'; GREENBG='#e8f5ee'; ORANGE='#d36b2a'; ORANGEBG='#fdf0e7'
PURPLE='#6b4fc4'; PURPLEBG='#f0ecfb'; TEAL='#1d8a8a'; TEALBG='#e6f5f5'; RED='#c0392b'; REDBG='#fbeceb'; GREY='#6f7a8f'; GREYBG='#f1f3f7'
FONT="font-family:'Helvetica Neue',Helvetica,Arial,sans-serif"
def esc(t): return html.escape(t, quote=True)
class D:
    def __init__(s, w, h): s.w, s.h, s.p = w, h, []
    def rect(s, x, y, w, h, fill='#fff', stroke=LINE, r=10, sw=1.2, dash=None):
        s.p.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"' + (f' stroke-dasharray="{dash}"' if dash else '') + '/>')
    def text(s, x, y, t, size=13, color=INK, weight=400, anchor='start', italic=False):
        s.p.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{color}" font-weight="{weight}" text-anchor="{anchor}"' + (' font-style="italic"' if italic else '') + f' style="{FONT}">{esc(t)}</text>')
    def lines(s, x, y, ts, size=12, color=INK, gap=16, weight=400, anchor='start'):
        for i, t in enumerate(ts): s.text(x, y + i * gap, t, size, color, weight, anchor)
    def box(s, x, y, w, h, title, body, color, bg, tsize=13.5, bsize=11.5, gap=15):
        s.rect(x, y, w, h, bg, color, 10, 1.4)
        s.text(x + 12, y + 22, title, tsize, color, 700)
        s.lines(x + 12, y + 41, body, bsize, INK, gap)
    def arrow(s, x1, y1, x2, y2, color=GREY, label=None, lx=None, ly=None, dash=None, lcolor=None):
        s.p.append(f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{color}" stroke-width="1.8" marker-end="url(#a{color[1:]})"' + (f' stroke-dasharray="{dash}"' if dash else '') + '/>')
        if label: s.text(lx if lx is not None else (x1 + x2) / 2, ly if ly is not None else (y1 + y2) / 2 - 6, label, 11, lcolor or color, 600, 'middle')
    def poly(s, pts, color=GREY, dash=None):
        d = ' '.join(f'{x},{y}' for x, y in pts)
        s.p.append(f'<polyline points="{d}" fill="none" stroke="{color}" stroke-width="1.8" marker-end="url(#a{color[1:]})"' + (f' stroke-dasharray="{dash}"' if dash else '') + '/>')
    def save(s, name, title):
        cols = {GREY, BLUE, GREEN, ORANGE, PURPLE, TEAL, RED, GOLD, NAVY}
        defs = ''.join(f'<marker id="a{c[1:]}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="{c}"/></marker>' for c in cols)
        svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{s.w}" height="{s.h}" viewBox="0 0 {s.w} {s.h}" role="img" aria-label="{esc(title)}">'
               f'<title>{esc(title)}</title><defs>{defs}</defs><rect width="100%" height="100%" fill="#ffffff"/>' + ''.join(s.p) + '</svg>')
        open(os.path.join(OUT, name), 'w').write(svg)

# ---------------- 1. The whole system ----------------
d = D(1240, 860)
d.text(30, 40, 'VERA: the whole system on one page', 22, NAVY, 700)
d.text(30, 62, 'Read widely, decide in one place, write narrowly, and tell you once, in the right place.', 13, MUTE)
# column headers
for x, t in [(30, 'READS'), (330, 'DECIDES  (Google Apps Script)'), (700, 'THINKS'), (950, 'TELLS AND WRITES')]:
    d.text(x, 98, t, 11.5, MUTE, 700)
# sources
src = [('Calendars', ['Joint, personal, work (PTO),', 'and VERA\'s own calendar']),
       ('Gmail', ['Bookings, receipts, e-gift', 'cards, parking, USPS']),
       ('The VERA sheet', ['80+ tabs: the database.', 'Config tab = every setting']),
       ('Drive', ['Photos, PDFs, uploads in', 'VERA › Docs › Files']),
       ('Assistants\' sheets', ['ARIA, WILLA, TESS, HAILEY,', 'AGORA teachers: read only']),
       ('The web', ['Weather, flight status,', 'search, rates pages'])]
for i, (t, b) in enumerate(src):
    y = 110 + i * 92
    d.box(30, y, 250, 78, t, b, BLUE, BLUEBG)
    d.arrow(280, y + 39, 328, 380 if i < 3 else 470, BLUE)
# decides
d.box(330, 110, 320, 118, 'Triggers', ['11 PM nightly run (in parts, self-continuing)', '7 AM morning email · hourly check', 'every 15 min: check-ins, flight status', 'every 30 min: booking emails (when on)'], NAVY, GREYBG)
d.box(330, 244, 320, 118, 'The nightly run', ['Rules first: escalation, PTO, patterns,', 'renewals, bills, pantry, trips...', 'then AI flags, then summaries and', 'the run log (one list of steps)'], NAVY, GREYBG)
d.box(330, 378, 320, 104, 'Web app and Chat', ['The dashboards\' API (owner and per', 'person sign-in), Chat on the web', 'and in Slack, actions with confirm'], NAVY, GREYBG)
d.box(330, 498, 320, 104, 'Learning', ['VERA Rules: what AI taught (photos,', 'chat, emails, inbox senders)', 'VERA State: habits, cards, stores...'], NAVY, GREYBG)
d.arrow(490, 228, 490, 244, NAVY)
# thinks
d.box(700, 236, 200, 270, 'AI gateway', ['One door for every AI call:', 'veraAiFetch_(task)', '', '1. Claude (primary)', '2. Gemini (backup)', '3. No-AI version', '   (rules, templates, history)', '', 'Mode, models, spend cap,', 'failover, Never AI:', 'System › Settings › AI'], GOLD, GOLDBG, bsize=11.5, gap=17)
d.arrow(650, 330, 698, 330, GOLD, 'asks', 674, 322)
d.arrow(698, 370, 650, 370, GOLD, 'answers', 674, 388)
# outputs
out = [('Dashboards', ['Full (you) and lite (Victoria):', 'Needs you, Flags, every area'], GREEN, GREENBG),
       ('Email', ['Morning email, trip emails,', 'weekend memo, monthly review'], GREEN, GREENBG),
       ('Slack', ['#vera-chat · #vera-notifications', '#vera-act-now · #vera-logs'], GREEN, GREENBG),
       ('The sheet', ['Flags, tasks, summaries, rows', 'you asked for, the run log'], ORANGE, ORANGEBG),
       ('VERA calendar', ['Buffer days, PTO picks,', 'settled trips'], ORANGE, ORANGEBG),
       ('Assistants', ['Requests to ARIA (watch, booked);', 'nothing else is written to theirs'], ORANGE, ORANGEBG)]
for i, (t, b, c, bg) in enumerate(out):
    y = 110 + i * 92
    d.box(950, y, 260, 78, t, b, c, bg)
    d.arrow(925, y + 39, 948, y + 39, c)
# a bus right of the gateway, fed from above it (tells) and below it (writes)
d.p.append(f'<line x1="925" y1="149" x2="925" y2="333" stroke="{GREEN}" stroke-width="1.8"/>')
d.p.append(f'<line x1="925" y1="425" x2="925" y2="609" stroke="{ORANGE}" stroke-width="1.8"/>')
d.p.append(f'<polyline points="650,170 925,170" fill="none" stroke="{GREEN}" stroke-width="1.8"/>')
d.p.append(f'<polyline points="650,560 925,560" fill="none" stroke="{ORANGE}" stroke-width="1.8"/>')
d.text(787, 162, 'tells you', 11, GREEN, 600, 'middle'); d.text(787, 552, 'writes', 11, ORANGE, 600, 'middle')
# principles band
d.rect(30, 700, 1180, 136, '#fbfcfe', LINE, 12)
d.text(48, 726, 'The design, in five rules', 14, NAVY, 700)
pr = [('1  The sheet is the database.', 'Every tab is a table you can open, edit and audit.'),
      ('2  Read widely, write narrowly.', 'Many sources in; writes only where you asked.'),
      ('3  Nothing important rests on one service.', 'Rules run first; AI has a backup and a no-AI version.'),
      ('4  Suggest, don\'t act.', 'Learned habits and no-AI results wait for you.'),
      ('5  One home per message.', 'Each kind of message goes to one place, once.')]
for i, (a, b) in enumerate(pr):
    x = 48 + (i % 3) * 390; y = 754 + (i // 3) * 44
    d.text(x, y, a, 12.5, INK, 700); d.text(x, y + 17, b, 11.5, MUTE)
d.save('system.svg', 'VERA system design: what it reads, how it decides, the AI gateway, and where it tells and writes')

# ---------------- 2. The AI gateway ----------------
d = D(1240, 878)
d.text(30, 40, 'The AI gateway: one request, start to finish', 22, NAVY, 700)
d.text(30, 62, 'Every AI call in VERA is veraAiFetch_(task, request). The caller never knows which AI answered, or whether one did.', 13, MUTE)
d.box(30, 90, 200, 150, 'A call site', ['e.g. Claude.js flags,', 'Chat.js chat, Pantry.js', 'receipt_read', '', 'Builds the same Claude-style', 'request it always did'], BLUE, BLUEBG)
d.arrow(230, 165, 310, 165, BLUE, 'task +', 270, 146)
d.text(270, 158, 'request', 11, BLUE, 600, 'middle')
d.box(312, 90, 250, 150, 'Which task?', ['AI_TASKS_ (36 tasks) gives:', '· tier: Fast or Smart', '· feature: Chat, Photos,', '  Booking emails, Flags...', '(unknown task = general)'], NAVY, GREYBG)
d.arrow(562, 165, 612, 165, NAVY)
# checks
chk = [('AI off?', 'ai_mode = off'), ('Never AI?', 'ai_never_<feature> = yes'), ('Over the cap?', 'today\'s spend >= ai_daily_cap'), ('Who can answer?', 'has a key and isn\'t resting')]
for i, (a, b) in enumerate(chk):
    y = 90 + i * 74
    d.rect(614, y, 250, 60, '#fff', NAVY, 10, 1.4)
    d.text(628, y + 24, a, 13.5, NAVY, 700); d.text(628, y + 44, b, 11.5, MUTE)
    if i < 3: d.arrow(739, y + 60, 739, y + 74, NAVY)
d.text(878, 112, 'yes → no-AI', 11.5, RED, 700); d.arrow(866, 122, 1038, 122, RED)
d.text(878, 186, 'yes → no-AI', 11.5, RED, 700); d.arrow(866, 196, 1038, 196, RED)
d.text(878, 262, 'yes → backup only,', 11.5, ORANGE, 700); d.text(878, 277, 'or no-AI (ai_cap_action)', 11.5, ORANGE, 700)
d.text(878, 334, 'nobody → no-AI', 11.5, RED, 700); d.arrow(866, 344, 1038, 344, RED)
d.box(1040, 90, 172, 270, '503 vera_ai_off', ['Nothing is sent;', 'counted as no-AI.', '', 'Callers already treat', 'a non-200 as "AI', 'failed", so each runs', 'its no-AI version:', 'readers, templates,', 'your history. Results', 'say "without AI".'], RED, REDBG)
# provider loop
d.arrow(739, 380, 739, 420, NAVY)
d.text(752, 405, 'in order: primary, then backup (ai_mode = on)', 11, NAVY, 600)
d.box(470, 426, 250, 130, 'Claude', ['The request as written,', 'with the tier\'s model', '(ai_model_claude_fast / _smart)'], BLUE, BLUEBG)
d.box(760, 426, 250, 130, 'Gemini', ['Translated to Gemini\'s shape', 'and back: text, images, PDFs,', 'tools, stop reasons. Thinking', 'off, retried once if refused'], GOLD, GOLDBG)
d.arrow(720, 490, 758, 490, GREY, 'next', 739, 482)
# outcomes
d.box(30, 600, 360, 128, '200: answered', ['Returned to the caller as a Claude-shaped', 'reply, whichever AI wrote it.', 'Usage and cost added per provider per day', '(VERA State › AI › AI_USAGE, 62 days),', 'and the provider\'s failures cleared.'], GREEN, GREENBG)
d.box(430, 600, 380, 128, 'Provider trouble', ['No connection, 401/403, 408, 429 or 5xx:', 'noted; 3 failures in 10 minutes rests that', 'provider for 15 minutes (ai_fail_count,', 'ai_fail_window_min, ai_retry_min) and tells', 'Slack (ai_notify). Then the next provider.'], ORANGE, ORANGEBG)
d.box(850, 600, 360, 128, '400: a bad request', ['The caller\'s mistake, not the AI\'s:', 'returned as-is, no failover, no no-AI', 'fallback. Bugs stay visible.'], PURPLE, PURPLEBG)
d.poly([(595, 556), (595, 580), (210, 580), (210, 598)], GREEN)
d.arrow(620, 556, 620, 598, ORANGE)
d.poly([(885, 556), (885, 580), (1030, 580), (1030, 598)], PURPLE)
# bottom: around the gateway
d.rect(30, 752, 1180, 104, '#fbfcfe', LINE, 12)
d.text(48, 778, 'Around it', 14, NAVY, 700)
d.lines(48, 800, ['System › Settings › AI (owner only): mode, presets, Fast and Smart models with Test, spend cap, failover, Never AI per feature, spend per provider.', 'Keys stay in Script Properties: CLAUDE_API_KEY, GEMINI_API_KEY (the page shows only whether each is there). Gemini models are listed from your key.', 'Switching mode: type the word, wait for running jobs (AiSwitch.js), logged to the System Log and #vera-logs, Undo for 5 minutes. A build test fails if any other file calls an AI directly.'], 11.5, INK, 17)
d.save('ai-gateway.svg', 'The AI gateway: the path of one AI request through mode, Never AI, spend cap, providers and the no-AI fallback')

# ---------------- 3. Notification routing ----------------
d = D(1240, 620)
d.text(30, 40, 'How one message finds its way out', 22, NAVY, 700)
d.text(30, 62, 'notifGate_ (Notify.js) asks these in order. The first answer wins. Every kind has one home, set in System › Settings › Notifications.', 13, MUTE)
steps = [('System message?', 'nightly summary, errors, watchdog', 'Send', GREEN),
         ('Switched off?', 'notif_<key>_delivery = off', 'Drop', GREY),
         ('A long read?', 'weekly trend, monthly review, memo', 'Email', GREEN),
         ('Home is the morning email?', 'Medium/Low flags, renewals...', 'Hold for email', ORANGE),
         ('Away mode holds it?', 'while away: hold / send / if due', 'Hold', ORANGE),
         ('A check-in?', 'morning, evening, gym', 'Send', GREEN),
         ('Quiet hours?', '21:00–07:00, unless "always"', 'Hold for email', ORANGE),
         ('Daily cap reached?', '6 pushes, unless "always"', 'Hold for email', ORANGE)]
x0, y0 = 30, 90
for i, (q, sub, res, col) in enumerate(steps):
    col_i, row = i % 4, i // 4
    x = x0 + col_i * 300; y = y0 + row * 190
    d.rect(x, y, 260, 74, '#fff', NAVY, 10, 1.4)
    d.text(x + 12, y + 26, q, 13.5, NAVY, 700); d.text(x + 12, y + 47, sub, 11.5, MUTE)
    d.text(x + 12, y + 66, 'no → next', 11, GREY)
    bg = {GREEN: GREENBG, ORANGE: ORANGEBG, GREY: GREYBG}[col]
    d.rect(x + 40, y + 104, 180, 34, bg, col, 17, 1.4)
    d.text(x + 130, y + 126, 'yes → ' + res, 12.5, col, 700, 'middle')
    d.arrow(x + 130, y + 74, x + 130, y + 102, col)
    if col_i < 3: d.arrow(x + 260, y + 37, x + 298, y + 37, GREY)
d.poly([(1190, 127), (1220, 127), (1220, 250), (10, 250), (10, 317), (28, 317)], GREY)
d.rect(30, 470, 1180, 130, '#fbfcfe', LINE, 12)
d.text(48, 496, 'None of these? Send it to its channel, and count it.', 14, GREEN, 700)
d.lines(48, 520, ['"Always" (through quiet hours and the cap): the pre-trip and travel-day briefings, leaving home, ARIA Book now, and every act-now kind', '(VERA decision deadlines, WILLA, HAILEY and TESS standouts). Act-now also has its own daily cap per assistant (act_now_cap_<who>, 3).', 'Held items wait in the next morning email under "Held for this email", with why. Each night #vera-logs gets one line: "Yesterday: 5 pushes ·', '2 check-ins · 3 held for the email".'], 11.5, INK, 17)
d.save('routing.svg', 'How one notification is routed: system, off, long read, email home, away, check-in, quiet hours, daily cap, then send')
print('ok')
