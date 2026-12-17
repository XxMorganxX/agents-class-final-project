# Design Questions: U3, U5 and U6

**Units:** U3 Tutor Agent and Card Pipeline, U5 Session and Learning Record, U6 Desktop Shell and UI.

The existing code was checked against these units' stories. Most already matches. The four answers feed the three designs and code plans. Fixes with one sensible answer have no question; they are listed in the plans.

## Question 1 (U3)
Pi has an optional setting (`PI_JSON_VIA_CLAUDE_CLI=1`, off by default) that grades through the student's own Claude Code login. On December 1, commit 46aa9c0 made those grading runs stay in Claude Code's history, so that Morgan's usage tracker can count them. They contain the student's written answers. NFR-4.2 says answers are kept only in the debug log, and only when debugging is on. What should happen?

A) Stop saving them again (recommended: it keeps the promise about student answers. The cost is that Morgan's tracker can't count these optional runs)

B) Keep saving them, and say so in the README and NFR-4.2

X) Other (please describe after [Answer]: tag below)

[Answer]: A. "because student answers should stay private"

## Question 2 (U3)
The records show no run where a real model wrote the cards. That part is tested with stand-ins, and the recorded demo is scripted. Grading was tried with real Claude on November 30, but its prompt changed today. AC-4 asks for 20 generated questions, marked by a teammate, with at least 18 right. Which live checks do we run tonight, after the code is finished?

A) Both checks (recommended if someone has an API key and a teammate can mark 20 questions: it is the only proof that the real product works). The question run costs at most $0.50 and up to 30 Claude Code calls. The grading check is a handful of calls on Alex's own Claude login

B) Only the grading check, on Alex's Claude login. No API key needed. AC-4 is recorded as not done

C) Neither. Both are recorded as not done

X) Other (please describe after [Answer]: tag below)

[Answer]: A if Alex gets an API key, otherwise B. "2A if I get a key, otherwise 2B"

## Question 3 (U5)
The prediction cards say Pi uses "a test Claude already ran". Today that works only if the student locks in their prediction *before* the test finishes. If the test finished first, Pi never uses it, and the student has to type the result or gets "no result". For the predictions after End session, Claude has always finished, so Pi never uses a test there. What should Pi do?

A) When the student locks in, use the test from Claude's latest turn, if there is one (recommended: the card does what it says. If the test doesn't settle the prediction, the card keeps waiting, as today. It costs one small model call)

B) Leave it, and change the cards' text so it promises less (this changes wording seen in the video)

C) Leave it, and record it as a known limit

X) Other (please describe after [Answer]: tag below)

[Answer]: A. "because the app should do what the card says"

## Question 4 (U6)
The window, messages and README will say "Vibe Killer". On a Mac, the installed app is a file called `Pi.app`, so the Dock and the menu bar say "Pi", and the command in Claude Code is `/pi:start`. Should those change too?

A) Keep `Pi.app` and `/pi:start`, and say so in the README (recommended: existing installs, hooks, keys and the plugin keep working, and a rename can't be tested without a Mac tonight)

B) Rename the app to `Vibe Killer.app` and keep `/pi:start` (the Dock matches the video, but the installer and the launcher change, existing users reinstall, and someone with a Mac has to test it tonight)

C) Rename both (the most work; everyone also reinstalls the plugin)

X) Other (please describe after [Answer]: tag below)

[Answer]: A. "because we can't test a rename without a Mac"
