# Code Generation Plan: U5 Session and Learning Record

**Stories:** US-08, US-16, US-22, US-25, US-26, US-29, US-30, US-31. **Depends on:** U1a, U1b, U4, U3. **Used by:** U6. **Code location:** repository root.
This plan is the single source of truth for U5's code generation. Only the steps below change code, and tests come first. Alex approved it on 2026-12-16 with the recommended answers (Question 2: B unless a key arrives).

## Files that match the design (keep)

`src/main/learning-record/`, `run-queue.ts`, `cadence.ts`, `recovery.ts`, `feed-sink.ts`. They cover every U5 story, except for the steps below.

## Steps

- [x] **Step 1. Keep the ending (TST-1).** `attachTestRun` in `src/main/session/session-orchestrator.ts`. Confirmed on the current code: "3 failed, 2 passed" at the end of a 3,900-character output never reaches the card. Tests: that case, a very long command, and the property test.
- [x] **Step 2. Use a test that already ran (TST-2 to TST-4; Q3).** `session-orchestrator.ts`. Confirmed on the current code: a test that finished before the student locked in is never used. Tests: before and after cards, a test that doesn't settle it, a new prompt clearing it, and the summary waiting for the judgement.
- [x] **Step 3. Carry decisions back.** US-21, US-29 and FR-5.3, and C9 in the application design.
- [x] **Step 4. Verify.** Typecheck, lint, three runs of the full suite, and the e2e tests.
- [x] **Step 5. Summarize.** Write `aidlc-docs/construction/u5/code/code-summary.md`.

**Visible changes:** see `u5/functional-design/frontend-components.md`. None in demo mode.

## Story coverage

- [x] US-08, US-16, US-22, US-25, US-26, US-30, US-31: existing tests
- [x] US-29 (and US-21 from U4): Steps 1 and 2

## Property-based testing

PBT-03: Step 1, and the existing label, pace, recovery and metric tests. PBT-02: not applicable, because the record isn't saved and read back. PBT-07, 08, 09: as decided in U1a.
