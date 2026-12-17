# Code Summary: U3 Tutor Agent and Card Pipeline

The agent, its read-only tools, the second check by Claude and the model adapters were checked against the approved design. They matched and were kept, except for four fixes.

## Changed

| Rule | Change | Files |
|---|---|---|
| PRV-1 | Grading through the Claude login no longer leaves a Claude Code session file that holds the student's answer (Q1 A) | `src/shared/config.ts` |
| PIP-4 | The metadata log names a card type or tool only if it is a real one. Anything else is logged as "unknown", because the model could have written any text there | `src/main/session/card-pipeline.ts`, `src/main/tutor/tutor-agent.ts` |
| COST-1 | A call stopped partway is charged its estimate, or the reported cost if that is higher. A call that was never sent is free | `src/main/tutor/budgeted-tutor-model.ts` |
| COST-2 | A retried call is charged for every try | `src/main/tutor/retry.ts` |

**Tests.** Six tests failed against the old code first. One existing test changed: it used a stopped call to check that a failed call is charged what it reports, and it now uses a reply that was cut off.

**Visible changes:** the cost shown can be slightly higher after a stopped or retried call. Nothing changes in demo mode.

**Side effect of PRV-1:** a tool that counts Claude usage from session files won't see these grading calls.

## Documents updated

BUD-8 (U1b), and C10 and C12 in `components.md` and `component-methods.md`. Requirements and stories are unaffected.

## Checks (2026-12-16, Linux, Node 26.13.1)

- Typecheck and lint pass.
- The full suite has 1,312 passing tests and 1 skipped. It passed on 3 of 3 runs.
- The 4 end-to-end tests pass in the real app window, in demo mode, in a separate copy.

## Changed after approval, found in Build and Test (2026-12-16, go-ahead from Alex)

| Rule | Change | Files |
|---|---|---|
| REG-6 | The card tool's inputs are one object with `type`, `concept` and `fields`. Before, the model was told the tool takes no inputs, so no real card was ever shown | `src/components/registry/component-registry.ts` (U1b) |

| RUN-5 | Each display-only type is shown once per concept until the student answers a question on it. The agent is told what it has shown | `src/main/tutor/lesson-order.ts`, `src/main/tutor/trigger-message.ts`, `src/main/learning-record/rules.ts` (U5) |
| PIP-5 | Claude Code checks every written response's checklist (`agent.alwaysBuilderCheckedTypes`), and disagrees if any point is false or relies on something the question doesn't state | `src/main/session/card-pipeline.ts`, `src/shared/config.ts` |

**Visible changes from RUN-5 and PIP-5:** fewer repeated explanations. "Explain it back" cards can take longer to appear, and each uses one of the 15 Claude Code checks. One existing cadence test changed: its second explanation card is now a table, because a repeat is refused.

A card with another type's fields now gets past the tool, and C10 catches it: the model gets one chance to fix it, then the card is dropped (PIP-1). Before, the toolkit refused it and the model could try again in the same run. The fix-it call still accepts only the proposed type's fields.

## Changed after submission, found by the bug hunt (2026-12-17, not merged, awaiting team review)

| Rule | Change | Files |
|---|---|---|
| RUN-5 to RUN-7 | Timeouts and skips don't reset the repeat rule; replies are limited to 2,000 tokens; a cut-off reply is a failure | `src/main/learning-record/rules.ts`, `src/main/tutor/pi-tutor-model.ts` |
| PIP-1a, PIP-5 | Malformed cards are corrected in the same run. "Explain it back" cards may carry a check | `src/main/tutor/tutor-agent.ts`, `src/components/written-response/schema.ts` |
| PIP-6, PIP-7 | Verdicts after quoted code are read, verdicts that differ confirm nothing, and edits during a check are noted | `src/main/tutor/json-reply.ts`, `src/main/builder-bridge/`, `src/main/session/card-pipeline.ts` |
| PIP-8, PIP-9 | Time limits count from the run's start, and the 60 seconds hold for the whole run | `src/main/session/session-orchestrator.ts`, `src/main/session/card-pipeline.ts` |

## Still open

- **Live checks (Step 7).** Grading on a real Claude login passed 3 of 3 on 2026-12-16, with the final prompts, and left no session file. Writing cards with a real model was first tried after approval. See the [Build and Test summary](../../build-and-test/build-and-test-summary.md).
- **AC-4** (a person reviews 20 real questions) and the other [review] criteria are not done.
