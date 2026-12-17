# Code Generation Plan: U3 Tutor Agent and Card Pipeline

**Stories:** US-09, US-11, US-12, US-17, US-24, US-28. **Depends on:** U1a, U1b, U4. **Used by:** U5. **Code location:** repository root.
This plan is the single source of truth for U3's code generation. Only the steps below change code, and tests come first. Alex approved it on 2026-12-16 with the recommended answers (Question 2: B unless a key arrives).

## Files that match the design (keep)

`src/main/repo-tools/`, `src/main/builder-bridge/`, `trigger-message.ts`, `lesson-order.ts`, `agent-tools.ts`, `pi-tutor-model.ts`, `json-reply.ts`. They cover US-09, US-11, US-12, US-17, US-24 and US-28, except for the steps below.

## Steps

- [x] **Step 1. Student answers (PRV-1; Q1).** Put `--no-session-persistence` back in `claudeCliTutor.fixedArgs` in `src/shared/config.ts`. Update `claude-cli-tutor-model.test.ts`, which now requires its absence.
- [x] **Step 2. Known names in the log (PIP-4).** `src/main/session/card-pipeline.ts` and `src/main/tutor/tutor-agent.ts`: log a card type or tool name only if it is registered. Test with made-up names that hold other text.
- [x] **Step 3. Stopped calls (COST-1).** `src/main/tutor/budgeted-tutor-model.ts`. Property test: never charged less than reported, and free when nothing was sent.
- [x] **Step 4. Retried calls (COST-2).** `src/main/tutor/retry.ts`: add up the usage of every try. Tests: fail then succeed, and fail every time. Confirmed on the current code: a $0.01 failure before a $0.02 success is charged $0.02.
- [x] **Step 5. Carry decisions back.** BUD-8 in U1b's rules, NFR-4.2 if Q1 is B, and C10 and C12 in the application design.
- [x] **Step 6. Verify.** Typecheck, lint, three runs of the full suite, and the e2e tests.
- [x] **Step 7. Live checks (Q2).** Done as option B on 2026-12-16: the grading check passed 3 of 3. The question run for AC-4 was not done, because there is no API key. After U6's code, so the final prompts are tested. Record what was run, the cost and the marks, or record it as not done.
- [x] **Step 8. Summarize.** Write `aidlc-docs/construction/u3/code/code-summary.md`.

**Visible changes:** the cost shown can be slightly higher after a stopped or retried call. Nothing changes in demo mode.

## Story coverage

- [x] US-09, US-11, US-12, US-17, US-24: existing tests, and Step 2 for US-11
- [x] US-28: existing tests and Step 4
- [ ] [review] criteria: AC-4 in Step 7. The others (ten fixture sessions for US-11, the choice of card type for US-12, ten graded answers for US-19, and the content reviews for US-14, 15, 18, 21, 25 and 29) are recorded as not done unless teammates do them.

## Property-based testing

PBT-03: Steps 3 and 4, and the existing path and receipt tests. PBT-02: receipts and proposals (existing). PBT-07, 08, 09: as decided in U1a.
