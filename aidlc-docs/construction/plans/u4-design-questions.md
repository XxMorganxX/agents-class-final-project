# Design Questions: U4 Lesson Component Types

**Stories:** US-14, US-15, US-18, US-19, US-20, US-21, US-23.
**Components:** C4, the eight card types in `src/components/`

The existing cards were checked against these stories. Most already match. The answers feed U4's Functional Design and code plan. Three small bugs have one sensible fix, so they have no question; they are listed in the code plan.

## Question 1
The session summary says "Haiku $0.08" even when Pi runs on OpenAI. Rule MOD-2 (U1a) says the student should see "model", not "Haiku". But the summary is shown in the recorded demo, and the session there runs as Haiku. What should it say?

A) "Haiku" when Haiku is running, and "Model" when OpenAI is (recommended: the screen stays as recorded, and it is never wrong. MOD-2 gets this exception, and U6 does the same for the footer)

B) Always "Model $0.08" (a one-word change that follows MOD-2 as written, but differs from the recording)

C) Leave it as "Haiku" always (no work, but wrong on OpenAI)

X) Other (please describe after [Answer]: tag below)

[Answer]: A. "so it matches the video"

## Question 2
When Pi grades an "Explain it back" answer, the model lists the checklist points the student covered by copying them out. Pi then compares the text. If the model adds a dash, drops a full stop or rewords a point, Pi counts that point as missed. In a test of the current code, an answer that covered every point was graded "Not yet" for this reason. How should the model report the points?

A) By number: Pi numbers the points, and the model answers with the numbers (recommended: nothing to copy, so nothing to get wrong; the card looks the same)

B) Keep copying, but ignore dashes and punctuation when comparing (a smaller change, but a reworded point still counts as missed)

C) Leave it

X) Other (please describe after [Answer]: tag below)

[Answer]: A. "because right answers shouldn't be marked wrong"
