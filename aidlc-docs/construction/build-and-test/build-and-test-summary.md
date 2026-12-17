# Build and Test Summary

This covers the whole product (Vibe Killer, commit `1857118`), tested on 2026-12-16. The earlier results of the December 7 task are in `audit.md` and in this file's Git history.

**In short:** the app builds from source, and every automated test passes. The first live runs found three bugs that the tests had missed, and all three are fixed. Live checking is still small, and the installed Mac app wasn't checked.

## Live runs after approval (2026-12-16, from about 10:15 PM Eastern)

Alex approved the results below before these runs. Rows that the runs changed are marked "After approval".

The live runs used Alex's Linux laptop, a real key, real Claude Code and the real Haiku model. The Claude session that coordinates this work ran them for Alex. They found three bugs, which were fixed with Alex's go-ahead.

**What worked**

- `/pi:start` connected from a real session, and all four setup checks passed.
- With bugs 1 and 2 fixed, one real session prepared 14 cards: predictions, explanations, diagrams, multiple choice and a drill-down.
- In that session a wrong prediction was graded wrong, using Claude's own test run, and a right one was graded right. Predictions were right 1 of 2 times before and 2 of 2 after, and the cost was $0.01. This session is the one in the final video. It ran before bug 3 was fixed, so the window had to be reloaded to reach the summary.

**Bug 1, fixed: no real card was ever shown.** Haiku called `show_component`, and every call was rejected: 4 of 4 in one tutor run, then 3 of 3 in the next. The tool's inputs were a list of alternatives, and the pi toolkit sends Claude only named inputs, so Haiku was told the tool takes none. The scripted model skips that step, so every automated test passed.

- Fix (REG-6): the tool's inputs are one object with `type`, `concept` and `fields`. New tests check the request pi builds for Claude and for OpenAI.
- With the fix, 3 of 3 single runs showed a prediction card, in 4.1 to 6.7 seconds.

**Bug 2, fixed: Haiku sometimes graded a prediction backwards.** In a live session a wrong prediction was graded "right". Over 5 cases, 8 tries each, 9 of 40 grades were wrong.

- Fix (GRD-9): the model compares the prediction with the result in one sentence before it picks the outcome.
- With that, 0 of 40 were wrong. It is a small check on the same 5 cases. It also required the sentence, while the app asks for it but accepts a reply without it.
- Explain-it-back grading also asks for the answer with no comparison first, so it may have the same weakness. That wasn't measured or changed.

**Bug 3, fixed: answering an open card after End session froze the window.** The app refused the answer, but the card had already locked itself, with no feedback and no **Next card**. The "after" predictions and the summary behind it couldn't be reached.

- Fix (END-1): a card already on screen can still be answered and is graded. The summary is updated if that happens after it appears (LBL-2).
- Fix (WIN-6): if the app ever refuses an answer, the card says so and offers **Next card**.
- Automated tests cover both, and they failed on the old code. At about 10:58 PM Eastern the coordinating Claude session tried it once in the real app on Alex's Linux laptop, with real Claude Code, real Haiku and scripted clicks. With a prediction open, it ended the session, answered the card and typed a result. The card was graded "Not this time", correctly, and the next card opened.

**Question generation (AC-4):** before the first fix, 50 runs made 0 questions. With it, 50 runs made 15, for $0.036. AC-4 asks for 20, and no person has marked these yet. They are in the [review sheet](./ac4-review-2026-12-16.md).

A separate Claude agent ran the code and checked the answer keys. This is an AI check, not the human review AC-4 asks for. It found 13 of 15 keys correct (86.7%), below the 90% target. The details are under the sheet. AC-4 is not met.

**Still open, not changed:**

- The log records a rejected card as `nothing-to-teach` / `model-declined`, which hides the real cause.
- Edits Claude makes through a shell command are never noticed. The hook covers only Edit, Write and MultiEdit.
- The tutor showed three nearly identical explanation cards in a row on one concept (user-to-connection mapping). Runs waiting behind each other didn't know what the earlier ones would show.
- The setup screen doesn't refresh after `/pi:start` connects. The student must press **Check again**.

## Build

| Build | Result |
|---|---|
| From a fresh clone on Linux: `npm run setup`, then `npm run demo` | Works. The window opened on its setup screen |
| Development mode on Linux: `PI_FAKE_MODEL=1 npm start` | Works. Same |
| Mac app: `npm run install:mac` | **Not run** tonight. It was last built on 2026-11-30, before Construction |

Setup took 23 seconds. `npm ci` reports 13 known problems in packages (3 critical, 2 high, 8 moderate). Six are in packages the app ships with, and all of those come through the pi agent toolkit. The 3 critical ones are a bug that affects Windows only. Fixing them means moving to a newer toolkit version, which wasn't tried.

## Automated tests

| Check | Result |
|---|---|
| Typecheck and lint | Pass |
| Unit, property and integration tests | 1,326 passed, 0 failed, 1 skipped on Linux (it needs a Mac). Passed on 3 of 3 runs, and again in the fresh clone |
| The same suite on a Mac, in GitHub CI (Node 24.15) | Pass: [run 49957910521](https://github.com/XxMorganxX/agents-class-final-project/actions/runs/49957910521) |
| End to end in the real window, demo mode, Linux | 4 of 4 passed, in two separate copies |
| Performance: the hook scripts (Linux) | Met: 0 of 100 events lost up to two busy processes per core. At four per core, 1 and 2 of 100 were lost |

The project folder the app watches was unchanged after a full demo session (US-09, checked with `git status`).

No coverage figure is measured.

## Live checks

| Check | Result |
|---|---|
| Grading on a real Claude login, with the final prompts (`npm run test:live:cli`) | 3 of 3 passed on 2026-12-16. It is a small check: one full answer graded "got it", one wrong answer "not yet". It left no session file behind |
| Writing cards with a real model | Not recorded before approval. After approval: every card was rejected, then 3 of 3 single runs worked with the fix |
| Claude checking an answer key (`builder.live.test.ts`) | **Not run** |
| OpenAI | Only a made-up key was tried, on 2026-11-30. OpenAI refused it, as expected. No real call has been made |

## Acceptance criteria

| Criterion | Result |
|---|---|
| AC-1 Chat app built live with Claude Code | **Not done** |
| AC-2 The demo shows the app's real responses | **Partly.** The final video's demo opens with about 3.5 minutes of a real session: real Claude Code and real Haiku, with waits trimmed and some repeated cards cut. Claude operated the window and typed the answers, as Alex asked, so no teammate used it live. The last part, about 1 min 20 s, is demo mode and is labelled as scripted |
| AC-3 Every answerable card type, the before-and-after check, no crash, tests pass | Met in demo mode by the end-to-end tests. Not met live: the recorded session didn't show every type, and it froze after End session (bug 3) |
| AC-4 20 generated questions, at least 90% with a right answer key | **Not done.** After approval: 15 of 20 questions made, none marked by a person. An AI check found 13 of 15 keys correct (86.7%) |
| AC-5 Works without videos | The demo runs in a fresh clone with no video tools installed. The laptop itself wasn't new. The second half doesn't apply, because videos were dropped |
| AC-6 Clean install, and hooks removed leave the settings file unchanged | **Partly.** Automated tests cover removal. No teammate has followed the README on a Mac, and the real settings file wasn't touched |

## Human reviews not done

These story criteria need a person to look at real output, so they are open: ten recorded sessions for US-11, the choice of card type (US-12), ten graded answers (US-19), and the content of cards (US-14, 15, 18, 21, 25 and 29).

## Also not tested

- `/pi:start` in a real Claude Code session on a Mac. After approval it connected on Linux.
- The plugin and the installed hooks active together in a real session
- The hook scripts' load test on a Mac with the finished code
- Videos: not built

## Overall

- **Build:** success from source. The Mac app is not verified.
- **Automated tests:** all pass. With the three fixes, 1,339 passed and 1 was skipped on Linux.
- **Ready for Operations:** not assessed. The project stops after Build and Test.

## Instructions

[Build](./build-instructions.md) · [unit tests](./unit-test-instructions.md) · [integration tests](./integration-test-instructions.md) · [end-to-end tests](./e2e-test-instructions.md) · [performance tests](./performance-test-instructions.md)
