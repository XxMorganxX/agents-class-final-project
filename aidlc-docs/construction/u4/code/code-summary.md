# Code Summary: U4 Lesson Component Types

The eight card types were checked against the approved design. Their schemas, cards, registration and the other graders matched and were kept.

## Changed

| Rule | Change | Files |
|---|---|---|
| GRD-3, GRD-4 | The model says which checklist points an answer covers by number. A number that isn't on the list fails the check, so the answer is kept and grading retries | `src/components/written-response/grader.ts`, `src/shared/schemas/model-output.ts`, both grading prompts in `src/shared/config.ts`, `src/main/demo/demo-tutor-model.ts` |
| SUM-2 | The summary's cost line names the model that ran: "Haiku", or "Model" on OpenAI | `src/components/session-summary/` (schema, card), `src/shared/config.ts`, `src/main/learning-record/rules.ts`, `src/main/session/session-orchestrator.ts`, `src/main/app.ts` |
| DGM-2 | A diagram that can't be drawn leaves nothing in the page | `src/components/system-design-graph/mermaid-render.ts` |
| DAT-2 | A table row longer than its columns is refused, and the model is told why | `src/components/data-graphic/schema.ts` |
| CRD-5 | Each prediction card's result box has its own id | `src/components/prediction/Card.tsx` |

**Tests.** The new tests failed against the old code first. Existing tests changed where they used the old checklist reply or built a summary. One test changed its meaning: the grader used to accept a point's text with different case or spacing, and now it takes numbers.

**Visible changes:** none with Haiku or in demo mode. On OpenAI the summary says "Model $0.08".

## Documents updated

MOD-2 (U1a), C4 in `components.md` and `component-methods.md`, and US-31. US-19 and the requirements are unaffected.

## Checks (2026-12-16, Linux, Node 26.13.1)

- Typecheck and lint pass.
- The full suite has 1,307 passing tests and 1 skipped. It passed on 3 of 3 runs.
- The 4 end-to-end tests pass in the real app window, in demo mode, in a separate copy.
- The six demo screenshots match `docs/images/demo/` by eye, apart from the window buttons Linux draws. In one, the footer takes two lines because a new card arrived while the next was being prepared. U4 didn't touch the footer.

## Changed after approval, found in Build and Test (2026-12-16, go-ahead from Alex)

| Rule | Change | Files |
|---|---|---|
| GRD-9 | Haiku sometimes graded a prediction backwards. It now compares the prediction with the result in one sentence, then picks the outcome. Only the outcome is kept. The reply limit goes from 100 to 200 tokens | `src/shared/config.ts`, `src/shared/schemas/model-output.ts` |

Explain-it-back grading has no comparison step either. Its risk wasn't measured and nothing changed there. No screen changes.

## Changed after submission, found by the bug hunt (2026-12-17, not merged, awaiting team review)

| Rule | Change | Files |
|---|---|---|
| CRD-6 to CRD-8 | Typed results stay, the countdown waits while hidden, disabled buttons are solid | the cards, `src/components/card-parts/cards.css` |
| GRD-10, GRD-11 | Options that look alike | `src/components/prediction/grader.ts`, `src/components/multiple-choice/schema.ts` |
| DAT-3 | Line labels don't overlap | `src/components/data-graphic/Card.tsx` |

**Visible changes:** gray buttons are solid, and labels on a line chart can sit a little away from their line.

## Still open

1. **U3:** grading by number hasn't run against a real model. It needs an API key.
2. **U5:** a long test run loses its ending (see the plan).
3. **U6:** the footer's "Haiku" follows SUM-2.
