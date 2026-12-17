# Build and Test Summary

This covers the whole product (Vibe Killer, commit `1857118`), tested on 2026-12-16. The earlier results of the December 7 task are in `audit.md` and in this file's Git history.

**In short:** the app builds from source, and every automated test passes. It has not been shown to work in a live session: no real model has written a card in any recorded run, and the installed Mac app wasn't checked.

## Note added after approval (2026-12-16, about 10:15 PM Eastern)

The results below were approved before this run and are unchanged, so where they say no key or live session existed, that was true at the time.

The first live session was then run on Alex's Linux laptop, with a real key, real Claude Code and the real Haiku model.

- **Worked:** `/pi:start` connected from a real session, and all four setup checks passed.
- **Failed: no card was shown.** In both tutor runs after the first task, Haiku called `show_component`, and every call was rejected: 4 of 4, then 3 of 3. The app's log gave the outcome as `nothing-to-teach` / `model-declined`, which hides the real cause. The cause isn't known yet.
- **Edits made through a shell command are never noticed.** The hook covers only Edit, Write and MultiEdit.
- **The setup screen doesn't refresh** after `/pi:start` connects. The student must press **Check again**.

All three problems are open. Nothing has been changed or fixed.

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
| Writing cards with a real model | **Never recorded.** It needs an API key, and this machine has none |
| Claude checking an answer key (`builder.live.test.ts`) | **Not run** |
| OpenAI | Only a made-up key was tried, on 2026-11-30. OpenAI refused it, as expected. No real call has been made |

## Acceptance criteria

| Criterion | Result |
|---|---|
| AC-1 Chat app built live with Claude Code | **Not done** |
| AC-2 The demo shows the app's real responses | **Not met** by the recorded demo, which uses demo mode, where the model and Claude Code are scripted |
| AC-3 Every answerable card type, the before-and-after check, no crash, tests pass | Met in demo mode by the end-to-end tests. Not tried in a live session |
| AC-4 20 generated questions, at least 90% with a right answer key | **Not done.** It needs a key and a teammate to mark the questions |
| AC-5 Works without videos | The demo runs in a fresh clone with no video tools installed. The laptop itself wasn't new. The second half doesn't apply, because videos were dropped |
| AC-6 Clean install, and hooks removed leave the settings file unchanged | **Partly.** Automated tests cover removal. No teammate has followed the README on a Mac, and the real settings file wasn't touched |

## Human reviews not done

These story criteria need a person to look at real output, so they are open: ten recorded sessions for US-11, the choice of card type (US-12), ten graded answers (US-19), and the content of cards (US-14, 15, 18, 21, 25 and 29).

## Also not tested

- `/pi:start` in a real Claude Code session with the finished code. On 2026-12-16 the launcher was seen to run from a real session, but a stand-in took the place of the app.
- The plugin and the installed hooks active together in a real session
- The hook scripts' load test on a Mac with the finished code
- Videos: not built

## Overall

- **Build:** success from source. The Mac app is not verified.
- **Automated tests:** all pass.
- **Ready for Operations:** not assessed. The project stops after Build and Test.

## Instructions

[Build](./build-instructions.md) · [unit tests](./unit-test-instructions.md) · [integration tests](./integration-test-instructions.md) · [end-to-end tests](./e2e-test-instructions.md) · [performance tests](./performance-test-instructions.md)
