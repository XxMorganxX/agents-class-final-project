# Business Rules: U5 Session and Learning Record

"Q" refers to `plans/u3-u5-u6-design-questions.md`. Rules marked **new** differ from the existing code.

## Pace

- **PACE-1** Exercises appear after Claude's turn ends, at most two per turn. Explanations, and a "before" prediction, may appear while Claude works. (US-16)
- **PACE-2** A card over the limit isn't shown, and the reason is logged.
- **PACE-3 (new, 2026-12-17)** If no card could be shown right now, Pi doesn't start a paid run. What happened is kept for the next run.

## Test results

- **TST-1 (new)** When a test run is too long for a card, its beginning is cut, so the pass or fail summary at the end stays.
- **TST-2 (new)** When a student locks in a prediction and Claude's latest turn had a test run, Pi uses it at once. (Q3)
- **TST-3** If the test doesn't settle the prediction, the card keeps waiting for a later test or a typed result. Nothing is counted.
- **TST-5 (new, 2026-12-17)** If Pi gives up judging a test run, for example because the model can't be reached, the student can still type the result.
- **TST-4 (new)** A new prompt to Claude clears the remembered test, because the code is about to change. (Q3)

## After an answer

- **REC-1** A miss offers "Show me the answer" and "Drill down". (US-25)
- **REC-2** A drill-down has at most two follow-ups and one retest, then the answer is shown either way.
- **REC-3** A skip is never wrong, and a skipped question isn't asked again. (US-22)
- **REC-5 (new, 2026-12-17)** The time a card was open counts from when it became the card on screen, not while it waited behind others.
- **REC-4** A disputed grade is listed in the summary and left out of every label and number. (US-26)

## Labels and summary

- **LBL-1** "Solid" needs right answers in two different exercise types, with the latest one right. (US-30)
- **LBL-2** The summary appears after every "after" card is done or skipped and no grading is running. If a card is answered, skipped, disputed or closed after that, the summary is updated. (US-31; update added in Build and Test)
- **END-1 (new in Build and Test)** A card that was on screen before End session can still be answered, and a prediction can still get its result. Both are graded and counted. A miss shows the answer instead of starting a follow-up card.
- **END-2 (new, 2026-12-17)** End session stops a run that is preparing a card for Claude's activity or a follow-up, because that card wouldn't be shown. The student doesn't wait for it.
- **LBL-4 (new, 2026-12-17)** A closed prediction that is still being judged stays closed when the window is reloaded.
- **LBL-3** Nothing is carried into the next session. (US-08)
