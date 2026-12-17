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

## Still open

- **Live checks (Step 7).** Grading on a real Claude login passed 3 of 3 on 2026-12-16, with the final prompts, and left no session file. Writing cards with a real model was not tried: there is no API key.
- **AC-4** (a person reviews 20 real questions) and the other [review] criteria are not done.
