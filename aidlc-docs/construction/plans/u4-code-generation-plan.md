# Code Generation Plan: U4 Lesson Component Types

**Stories:** US-14, US-15, US-18, US-19, US-20, US-21, US-23. **Depends on:** U1a, U1b. **Used by:** U3, U5, U6. **Code location:** repository root.
This plan is the single source of truth for U4's code generation. Existing files are checked against the design; only the steps below change code. Tests are written first in every step. Steps follow the answers in `u4-design-questions.md` (A for both).

## Files that match the design (keep)

| Files | Checked against |
|---|---|
| `src/components/explanation/` | US-14, CRD-4 |
| `src/components/multiple-choice/`, `quick-time/` | US-18, US-20, GRD-1, GRD-2 |
| `src/components/prediction/` (schema, grader) | US-21, GRD-7, GRD-8 |
| `src/components/written-response/Card.tsx` | US-19 |
| `src/components/core-types.ts`, `core-cards.ts`, `card-parts/` | Nearest-entry check, CRD-1 to CRD-3 |

## Steps

- [x] **Step 1. Grade by number (GRD-3, GRD-4; Q2).** `src/components/written-response/grader.ts`, `ChecklistJudgement` in `src/shared/schemas/model-output.ts`, the two grading prompts in `src/shared/config.ts`, and the demo model's reply in `src/main/demo/demo-tutor-model.ts`. Update the tests beside them, `demo.test.ts`, and `test/live/` where it reads the reply. Tests: the numbers give the right verdict and wording; an unknown number fails grading and keeps the answer; the demo's "2 of 3" card is unchanged; the property tests in Functional Design.
- [x] **Step 2. Model name in the summary (SUM-2; Q1).** Add a display name per provider to `src/shared/config.ts` and a field to `src/components/session-summary/schema.ts`. Show it in `Card.tsx`. Fill it in `src/main/learning-record/rules.ts`, `src/main/session/session-orchestrator.ts` and `src/main/app.ts` (U5's files, this value only). Tests: "Haiku" on Anthropic and in demo mode, "Model" on OpenAI.
- [x] **Step 3. Clean up after a failed diagram (DGM-2).** Set `suppressErrorRendering` in `src/components/system-design-graph/mermaid-render.ts`. Test with the real Mermaid: after a failed drawing, the page holds nothing new.
- [x] **Step 4. Tables keep all their data (DAT-2).** `src/components/data-graphic/schema.ts`: refuse a row longer than the columns. Tests: the property test, and that Pi's one repair runs for such a card.
- [x] **Step 5. Separate field names (CRD-5).** `src/components/prediction/Card.tsx`: a unique id for each result box. Test with two cards on screen.
- [x] **Step 6. Carry decisions back.** MOD-2 in U1a's rules (Q1), C4 in `components.md` and `component-methods.md`, and US-19 and US-31 if their wording is affected.
- [x] **Step 7. Verify.** Typecheck, lint, three runs of the full suite, and, where Electron can run, the demo-mode card screenshots compared with `docs/images/demo/`. Record the results as they are.
- [x] **Step 8. Summarize.** Write `aidlc-docs/construction/u4/code/code-summary.md`.

**Visible changes:** none with Haiku or in demo mode. On OpenAI the summary says "Model". A diagram that can't be drawn no longer leaves an error picture.

## Story coverage

- [x] US-14, US-18, US-20, US-21, US-23: existing tests, and Step 5 for US-21.
- [x] US-15: existing tests, Steps 3 and 4.
- [x] US-19: Step 1. The live check is in U3.

The [review] criteria, such as whether an explanation is correct, are judged by people in U3's live run and in Build and Test.

## Property-based testing

PBT-02: cards and responses round trip (existing). PBT-03: Steps 1 and 4. PBT-07: uses `test/support/component-arbitraries.ts`. PBT-08: shrinking on, fixed seed in CI. PBT-09: decided in U1a.

## Found while checking, left for the unit that owns the file

- **U5:** a long test run loses its ending. Pi keeps the last 4,000 characters of the output, where the summary is, but `attachTestRun` in `session-orchestrator.ts` then keeps only the *first* 2,000 of those. The card and the model may never see whether the tests passed.
- **U6:** the footer's "Haiku" follows Question 1.
