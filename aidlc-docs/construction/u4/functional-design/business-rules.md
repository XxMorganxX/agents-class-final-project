# Business Rules: U4 Lesson Component Types

"Q" refers to `plans/u4-design-questions.md`. Rules marked **new** differ from the existing code.

## All cards

- **CRD-1** Text from the model is shown as text. It can't add markup, links or scripts.
- **CRD-2** Only the first response counts. A second quick click sends nothing. (US-18)
- **CRD-3** "Not now" and a timeout are skips. A skip never counts as wrong. (FR-3.5)
- **CRD-4** A question stays as it was asked when its code changes, and the card says the code changed. Grading uses the code as it was. (US-23)
- **CRD-5 (new)** Two open prediction cards never share a field name, so clicking a label always reaches its own box. Today both result boxes have the same one.
- **CRD-6 (new, 2026-12-17)** A result the student is typing stays in its box when the card is updated.
- **CRD-7 (new, 2026-12-17)** The quick-time countdown stands still while the window is hidden.
- **CRD-8 (new, 2026-12-17)** A button that can't be pressed is solid gray. Before, it was see-through, and the card showed through it.

## Grading

- **GRD-1** Multiple choice and quick-time: right exactly when the picked option is the answer key. No model call.
- **GRD-2** An architecture question shows the student's pick beside what Claude built, only after the answer. (US-18)
- **GRD-3 (new)** Explain it back: the checklist points are numbered, and the model replies with the numbers the answer covers. (Q2)
- **GRD-4 (new)** A reply with a number that isn't on the list is a failed grading, not a wrong answer. The answer is kept and grading retries, as US-19 says. (Q2)
- **GRD-5** All points: "Got it". At least half: "Partly". Otherwise: "Not yet". The card shows its own wording of each point.
- **GRD-6** A blank answer is "Not yet" without a model call.
- **GRD-7** A prediction is judged only when the actual result arrives, from a test Claude already ran or from the student. Pi never runs code. (US-21)
- **GRD-9 (changed in Build and Test)** To judge a prediction, the model first writes one sentence comparing it with what happened, then picks the outcome. Pi keeps only the outcome. The sentence is never shown or logged, because it can repeat the student's answer.
- **GRD-8** A test run about other code doesn't settle a prediction. The card keeps waiting, and with no result by the end it counts as "no result".
- **GRD-10 (new, 2026-12-17)** Prediction options that differ only in upper and lower case are different options. When the student types a letter such as "B", the judge is told what the options were.
- **GRD-11 (new, 2026-12-17)** Multiple-choice and quick-time options that differ only in spaces at the start or end are repeats, and the card fails its check. The student couldn't tell them apart.

## Diagrams and data

- **DGM-1** A diagram that can't be read or drawn shows its text and a note. (US-15)
- **DGM-2 (new)** A failed drawing leaves nothing else in the window. Today Mermaid's own error picture stays in the page.
- **DAT-1** Charts and tables use only the data in the card. Nothing is loaded and nothing runs. (US-15)
- **DAT-2 (new)** A table row with more cells than columns fails the card's check, so Pi asks the model to fix the card once, as for any invalid card. A short row is padded, as today.
- **DAT-3 (new, 2026-12-17)** The labels at the end of a line chart's lines never overlap. Close ones are moved apart.

## Session summary

- **SUM-1** The summary comes from the learning record, never from the model.
- **SUM-2 (new)** The cost line says "Haiku" when Haiku is running and "Model" when OpenAI is. (Q1, an exception to MOD-2)
