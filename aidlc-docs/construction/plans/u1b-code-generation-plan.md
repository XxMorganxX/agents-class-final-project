# Code Generation Plan: U1b Shared Core

**Stories:** US-13, US-27, US-32. **Depends on:** U1a. **Used by:** every later unit. **Code location:** repository root.
This plan is the single source of truth for U1b's code generation. Existing files are checked against the design; only the steps below change code. Tests are written first in every step.

## Files that match the design (keep)

| Files | Checked against |
|---|---|
| `src/components/registry/` (all) | REG-1 to REG-5 |
| `src/main/builder-events/to-builder-event.ts`, `turn-details.ts` | EVT-2, EVT-3, EVT-5, EVT-6 |
| `src/main/budget/budget-ledger.ts` (behavior) | BUD-1 to BUD-7 |
| `src/main/tutor/budgeted-tutor-model.ts` (U3's file, read only) | BUD-8 |
| `test/fixtures/hooks/` | Recorded payloads |

## Steps

- [x] **Step 1. Check a hook event by its name (EVT-7, EVT-8).** In `src/shared/schemas/hook-payload.ts` (U1a's file), add `checkHookPayload` and `hookEventLabel`. Tests in a new `src/shared/schemas/hook-payload.test.ts`: a prompt event without a prompt names `prompt`; an unknown event names `hook_event_name`; property tests that it accepts exactly what the combined schema accepts and that an unknown name always becomes "unknown".
- [x] **Step 2. Use it in the intake (EVT-7, EVT-8).** `src/main/builder-events/hook-intake.ts` and `hook-intake.test.ts`: a rejected event logs its known name and the failing field, and no value the sender chose.
- [x] **Step 3. Prove the overspend rule (BUD-2, BUD-3).** Add a property test to `src/main/budget/budget-ledger.test.ts` where calls may cost more than their estimates. Reword the comments in `budget-ledger.ts` to match US-27. Behavior changes only if the test fails.
- [x] **Step 4. Delete old debug content (LOG-5, LOG-6).** `src/main/event-log/event-log.ts` and `event-log.test.ts`: add `deletePreviousContent`. Tests: the old file is gone, the metadata log is untouched, a missing file is fine, and a failed deletion is reported once and blocks content for the session. One property test for LOG-5.
- [x] **Step 5. Launch (LOG-5, LOG-7).** `src/main/app.ts`: write `pi-started`, then delete the debug file. `src/main/electron-main.ts`: pass Pi's version in. Tests in `src/main/app.test.ts`, including demo mode.
- [x] **Step 6. Help text (LOG-8).** `debugHelp` in `src/shared/config.ts`, with a test in `config.test.ts` that it says when the file is deleted.
- [x] **Step 7. Carry decisions back.** NFR-1.1 and NFR-4.2 in the requirements, US-32's criteria, and C16 and C17 in `components.md` and `component-methods.md`. (US-27 was already reworded on 2026-12-16, as answer 2 asked.)
- [x] **Step 8. Verify.** Run typecheck, lint and the full suite, and record the real results. The hook script's occasional failures (U1a code summary) may still appear; they are fixed in U2.
- [x] **Step 9. Summarize.** Write `aidlc-docs/construction/u1b/code/code-summary.md`.

If the team picks another option for Question 6 or 7, Steps 4 and 5 and rules LOG-6 and LOG-7 change first.

## Story coverage

- [x] US-13: registry criteria are covered by existing tests. The feed and regeneration criteria are checked in U6 and U3.
- [x] US-27: cap values and accounting, with Step 3. The notice and End session are checked in U5.
- [x] US-32: Steps 2, 4, 5 and 6. The run log's contents are checked in U3 and the window notice in U6.

## Property-based testing

PBT-02: registry fields and log lines round-trip (existing). PBT-03: existing tests plus Steps 1, 3 and 4. PBT-07: uses the generators in `test/support/arbitraries.ts`. PBT-08: shrinking on, fixed seed in CI. PBT-09: decided in U1a.

## Found while checking, left for the unit that owns the file

- **U2:** `hook-server.ts` rejects bad events before the intake sees them and copies the sender's event name into the log. It should use Step 1's functions.
- **U3:** `card-pipeline.ts` logs the card type of a dropped card as the model wrote it, so an unregistered type could put model text in the metadata log. Also check that a call cancelled partway reports its full cost (BUD-8); this wasn't tested here.
- **U6:** `ipc-handler.ts` logs an unknown channel name as sent, and doesn't log the failing field yet (CHK-3).
