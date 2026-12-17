# Business Logic Model: U4 Lesson Component Types

## Grading "Explain it back" (changed, Q2)

1. Pi sends the model the question, the numbered checklist, the code as it was, and the answer.
2. The model replies with the numbers of the points the answer covers, for example `{"hit": [1, 3]}`.
3. Pi checks that every number is on the list. If not, grading has failed, and Pi retries later with the answer kept.
4. Pi works out the verdict and lists the points in the card's own words.

## Judging a prediction (unchanged)

| The actual result | Outcome |
|---|---|
| Empty | No result |
| Same as the prediction | Right, no model call |
| Names another option | Wrong, no model call |
| Anything else | The model judges: right, wrong or no result |

## Testable properties (PBT-01, advisory)

| Property | Kind |
|---|---|
| Every valid card and response survives being saved and read back | Round trip (PBT-02), existing |
| A choice is right exactly when it is the answer key | Invariant (PBT-03), existing |
| For any set of numbers on the list, every point is either hit or missed, once, in the card's order (**changed**) | Invariant (PBT-03) |
| A number that isn't on the list never produces a grade (**new**) | Invariant (PBT-03) |
| A table passes its check exactly when no row is longer than its columns (**new**) | Invariant (PBT-03) |
