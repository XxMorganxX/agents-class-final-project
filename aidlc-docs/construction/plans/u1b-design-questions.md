# Design Questions: U1b Shared Core

**Stories:** US-13 (card registry), US-27 (cost limits), US-32 (logging)
**Components:** C3 Component Registry, C8 Builder Events, C16 Budget Ledger, C17 Event Log

The answers feed U1b's Functional Design (Questions 1 to 3, 6 and 7) and NFR documents (Questions 4 and 5). Questions 1 to 5 were answered by the team on 2026-12-16, in the team's own words. Questions 6 and 7 came up while drafting and were settled by the team's approval of the design.

## Question 1
Pi can be started from inside a Claude Code session with `/pi:start`, or opened as an app. When it is opened as an app, it has no particular session to follow. Which Claude Code activity should it teach from?

A) Every Claude Code session working in the chosen project folder; with `/pi:start`, only the session that started it (what the code does now)

B) Only ever one session: the first one that sends an event after Pi opens

X) Other (please describe after [Answer]: tag below)

[Answer]: A. Opened as an app, Pi has no session to follow, so it should teach from any session in the chosen project. /pi:start is there for following just one.

## Question 2
Pi sets aside an estimated cost before each model call ($0.01 for an agent run) and corrects it afterwards. If a call costs more than its estimate, the $0.25 cap can be passed by that difference. US-27 says accounting "never goes over a cap". What should the rule be?

A) Accept it: record the true cost, treat the cap as reached, stop all further calls, and reword US-27 to say so (recommended: the money is already spent, and the overshoot is limited to calls already running)

B) Raise the estimates well above any likely cost, so passing the cap is very unlikely, and accept that Pi stops teaching earlier

X) Other (please describe after [Answer]: tag below)

[Answer]: A. Once a call has run, the money is spent, so record the true cost, stop further calls, and reword US-27 to match. Higher estimates would only end teaching early.

## Question 3
Once a limit refuses one request, should a later, smaller request that would still fit be allowed?

A) No, the limit stays closed for the session, so the student sees one clear notice (recommended; what the code does now)

B) Yes, use up whatever is left

X) Other (please describe after [Answer]: tag below)

[Answer]: A. One clear "limit reached" notice is easier to understand than Pi stopping and starting again.

## Question 4
Pi adds to the same log file every time it runs and never trims it. What should happen to old logs?

A) Keep them; the metadata log is small and useful for measuring Pi

B) Start a new metadata log at each launch and keep only the previous one

X) Other (please describe after [Answer]: tag below)

[Answer]: A. The log holds only metadata and stays small, and we need it to measure Pi across sessions.

## Question 5
With the debug setting on, a second file stores prompts and the student's own answers. It stays on disk after Pi closes. How long should it be kept?

A) Delete it at the next launch, so student content never builds up (recommended: matches NFR-4's privacy aim)

B) Keep it until the student deletes it

X) Other (please describe after [Answer]: tag below)

[Answer]: A. That file holds the student's own answers, so it shouldn't build up. Delete it at the next launch, and say so in the debug setting's help text.

# Follow-up questions (2026-12-16)

Answers 1 to 5 don't contradict each other. Two points they leave open came up while checking them against the code. The drafts are written with the recommended option for both.

## Question 6
Answer 5 says the debug file is deleted at the next launch. What should Pi do if macOS refuses to delete it?

A) Start anyway, show the existing "couldn't write its log" notice, and write no debug content for that session (recommended: teaching is never blocked by a log, and the student's answers still don't build up)

B) Start anyway and keep adding to the old file

C) Refuse to start until the file is gone

X) Other (please describe after [Answer]: tag below)

[Answer]: A. Not answered by letter. The team approved the design drafted with this recommended option ("approved lets move forward", 2026-12-16).

## Question 7
Answer 4 keeps the metadata log so you can measure Pi across sessions. Today a real launch is marked only by the hook server's start line, and demo mode doesn't write one, so a demo run looks like part of the launch before it. Should Pi write one line at each launch?

A) Yes: one `pi-started` line with Pi's version, the model provider and whether it is demo mode (recommended: every launch is then easy to find, and demo runs can be left out when you measure)

B) No: use the hook server line for real launches, and find demo runs by the gaps between times

X) Other (please describe after [Answer]: tag below)

[Answer]: A. Not answered by letter. The team approved the design drafted with this recommended option ("approved lets move forward", 2026-12-16).
