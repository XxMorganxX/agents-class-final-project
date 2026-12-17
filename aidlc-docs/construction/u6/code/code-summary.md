# Code Summary: U6 Desktop Shell and UI

The window, the setup screen, settings and the app's start and stop were checked against the approved design. They matched and were kept, except for the changes below.

## Changed

| Rule | Change |
|---|---|
| NAM-1 | Everything a user reads says "Vibe Killer": the window, setup, cards, notices, startup errors, `/pi:start`'s messages, the plugin's description (now version 1.0.1), the installer's messages, `.env.example` and the README |
| NAM-3 | The agent is told it is Vibe Killer. Nothing else in the prompts changed |
| WIN-4 | The footer names the model that runs: "Haiku", or "Model" on OpenAI |
| WIN-5 | A refused window message is logged by its name, if the app knows it, and the field that failed. Never a value |

The six pictures in `docs/images/demo/` were taken again in demo mode on Linux, at the same size.

**Tests.** The new tests failed against the old code first. `test/support/app-name.test.ts` fails if user-facing text says "Pi" again. Tests that quoted the old text changed with it.

**Not in the plan's file list:** two comments and one sentence in `.env.example`, because NAM-1 covers everything a user reads.

## What still says "pi"

- `/pi:start`, and the plugin's id, `pi@pi-sidecar`
- `Pi.app`, so also the Mac's Dock and menu bar, and its data folder `~/Library/Application Support/Pi`
- The hook script's name in the setup preview, `pi-hook.mjs`
- The `PI_` settings, the `~/.pi-sidecar` folder, the code and its comments
- The requirements and design documents, which keep it as the working name
- "Pi coding agent", the toolkit the agent is built on, which is another product

## Documents updated

A row in the requirements' table of changes, MOD-2 (U1a), and C18 and C20 in `components.md`. Stories are unaffected.

## Checks (2026-12-16, Linux, Node 26.13.1)

- Typecheck and lint pass.
- The full suite has 1,326 passing tests and 1 skipped. It passed on 3 of 3 runs.
- The 4 end-to-end tests pass in the real app window, in demo mode, in a separate copy. At the narrowest window (380 pixels) the longer name fits on one line, and the progress bar gets shorter.
- The new pictures match the old ones apart from the name and the window buttons Linux draws.

## Changed after approval, found in Build and Test (2026-12-16, go-ahead from Alex)

| Rule | Change | Files |
|---|---|---|
| WIN-6 | A refused answer, skip or typed result shows "Vibe Killer couldn't take that answer. You can go on to the next card." and, if the card has no way on, a **Next card** button | `src/renderer/Deck.tsx`, `src/shared/config.ts` |

The message is new on screen, but it shows only after a refusal.

## Changed after submission, found by the bug hunt (2026-12-17, not merged, awaiting team review)

| Rule | Change | Files |
|---|---|---|
| WIN-7 to WIN-10, SET-3 | Double-clicks, dragging out of a panel, quitting, opening the app twice, Continue | `src/renderer/`, `src/main/ports.ts`, `src/main/electron-main.ts` |

## Still open

The installed Mac app, its installer's messages and `/pi:start` in a real session haven't been checked with the new name.
