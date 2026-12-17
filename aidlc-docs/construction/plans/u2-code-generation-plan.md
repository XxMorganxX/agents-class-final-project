# Code Generation Plan: U2 Builder Pairing and Setup

**Stories:** US-01, US-03 to US-07. **Depends on:** U1a, U1b, and the existing U3 model (key check) and U5 session (events). **Used by:** U5, U6. **Code location:** repository root.
This plan is the single source of truth for U2's code generation. Existing files are checked against the design; only the steps below change code. Tests are written first in every step. Steps follow the answers in `u2-design-questions.md` (A for all five).

## Files that match the design (keep)

| Files | Checked against |
|---|---|
| `src/main/hook-installer/hook-entries.ts` | INS-2, INS-4 |
| `src/main/setup/` (all), `src/main/env.ts` | SET-1 to SET-5 |
| `plugin/bin/pi-launch.mjs`, `plugin/commands/start.md`, `plugin/hooks/hooks.json` | BND-1, BND-3, HKS-1 |
| `src/main/hook-installer/hook-installer.ts` (preview, install, remove, runtime file) | INS-1 to INS-5, U2-N5 |
| `src/main/hook-server/hook-server.ts` (token, reply order, `/bind`) | SRV-1 to SRV-3, SRV-6, BND-1 |

These were read against the stories and their existing tests. No mismatch was found beyond the steps below.

## Steps

- [x] **Step 1. New hook script (HKS-3 to HKS-6; Q1, Q2).** Change `resources/pi-hook.mjs` and `plugin/hooks/pi-hook.mjs`. The limit stays 75 ms, so `timeouts.hookScriptMs` doesn't change. Tests in `src/main/hook-installer/pi-hook.test.ts`, `test/support/plugin.test.ts` and `src/main/app.test.ts`: only the listed fields arrive; a 2 MB write arrives; non-ASCII text arrives unchanged; the event arrives when Pi is busy as the script exits; invalid input sends nothing; both scripts match apart from how they find Pi. Tests that need one delivery may send up to three times, as the timing tests already do, so a busy test machine doesn't fail them. The manual load test, not these tests, measures losses.
- [x] **Step 2. Better rejection log (SRV-4).** `src/main/hook-server/hook-server.ts` and `hook-server.test.ts`: use `checkHookPayload`, `hookEventLabel` and `firstFailingField`. Property test: a name chosen by the sender never reaches the log.
- [x] **Step 3. Ignore the second copy, keep every real change (SRV-5, SRV-5a; Q3).** `src/main/builder-events/hook-intake.ts` and its tests. Name `tool_use_id` and `prompt_id` as optional fields that accept any value in `src/shared/schemas/hook-payload.ts` (U1a's file). A comment in `src/main/demo/demo-driver.ts` says the field isn't in the type; correct it. Add `builderEvents.duplicateWindowMs` (2,000) to `src/shared/config.ts`, with a test in `config.test.ts`. Required tests:
  - Two edits to the same file within 2 seconds, equal in everything but `tool_use_id`, give two events and both reach the session.
  - The same edit sent by the installed script and by the plugin's script gives one event.
  - The same holds when the installed script is the old version.
  - Two equal edits with no `tool_use_id` give two events; the same for prompts and `Stop` without their ids.
  - Two equal prompts with different `prompt_id`s give two events.
  - A second `Stop` with another closing message or `stop_hook_active` is kept.
  - The recorded session sent twice starts as many model runs as when sent once (`app.test.ts`).
  - The two property tests in Functional Design.
- [x] **Step 4. Keep the installed script current (INS-6; Q4).** Add `refreshScript` to `src/main/hook-installer/hook-installer.ts` and call it from `src/main/app.ts` at launch. Tests: an old copy is replaced, a missing one is restored, a current one isn't rewritten, nothing happens without Pi entries or in demo mode, `settings.json` is never written, and a failure doesn't stop the launch.
- [x] **Step 5. Plugin version.** `plugin/.claude-plugin/plugin.json`: `0.0.0-spike` becomes `1.0.0`, so Claude Code can see there is a new version. Add the two update commands to the README's plugin section.
- [x] **Step 6. Carry decisions back.** Requirements: FR-1.4 and FR-1.5 (the plugin, Q5) and NFR-5.3 (the pairing file). Stories: US-04 and US-06 (Q5), US-06 (copies and real edits, Q3). For Q5, the requirements, US-04, US-06 and the README present `/pi:start` first, as the main way to connect, with the installed hooks as the supported alternative. Design: C5, C6 and C7 in `components.md` and `component-methods.md`, which also miss `/bind` and existing method changes. `u1b` rule EVT-6 gets a pointer to SRV-5.
- [x] **Step 7. Verify.** Typecheck, lint, three runs of the full suite, and the load test again with the real changed scripts. Record the results as they are.
- [x] **Step 8. Summarize.** Write `aidlc-docs/construction/u2/code/code-summary.md`, with the Mac checks still open.

**Visible changes:** none. After pulling, each laptop needs `npm run install:mac` again. A laptop that uses the plugin also needs the plugin updated, and Claude Code restarted.

## Story coverage

- [x] US-01: existing tests. The window message is checked in U6.
- [x] US-03: existing tests. The path in the window is checked in U6.
- [x] US-04, US-05: existing tests and Step 4. The preview and the button are checked in U6, and the real settings file on a Mac in Build and Test.
- [x] US-06: Steps 1 to 3.
- [x] US-07: Steps 1 and 4. The video criterion is not applicable (U7 dropped).

## Property-based testing

PBT-02: install then remove (existing). PBT-03: existing tests plus Steps 2 and 3. PBT-07: uses the generators in `test/support/arbitraries.ts`. PBT-08: shrinking on, fixed seed in CI. PBT-09: decided in U1a.

## Found while checking, left for the unit that owns the file

- **U3:** commit 46aa9c0 removed `--no-session-persistence` from `claudeCliTutor.fixedArgs` without a record. With `PI_JSON_VIA_CLAUDE_CLI=1` (off by default), grading prompts with the student's answers stay in Claude Code's transcripts, outside NFR-4.2. U3 asks the team whether to keep it.
- **Carry-back:** the README still calls the code a throwaway prototype.
