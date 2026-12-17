# Business Logic Model: U3 Tutor Agent and Card Pipeline

## From a trigger to a card (unchanged)

1. Build the message: what changed, what the student has shown so far, and whether exercises are allowed now.
2. The model reads code with its tools and proposes one card, or says there is nothing to teach.
3. Check the teaching order, the concept and the content. Copy the code lines.
4. If needed, ask Claude Code to check the answer.
5. Show the card, or drop it and log why.

## Charging a call (changed)

| What happened | Charged |
|---|---|
| Finished | What it cost |
| Failed, then retried | Every try |
| Stopped partway (time limit, or the app closes) | The higher of its reported cost and Pi's estimate |
| Never sent | Nothing |

## Live checks (Q2)

They run last, after U6, so they test the final prompts.

1. Grading: the new prompt on real answers, through Alex's Claude login.
2. AC-4: generate 20 questions. A teammate marks them, and at least 18 must be right. Prompt fixes are made only in the config file.

## Testable properties (PBT-01, advisory)

| Property | Kind |
|---|---|
| A path outside the repo or a secret file is always refused | Invariant (PBT-03), existing |
| A receipt covers exactly one question and key | Invariant (PBT-03), existing |
| A stopped call is never charged less than it reported (**new**) | Invariant (PBT-03) |
| The total charge of a retried call is the sum of its tries (**new**) | Invariant (PBT-03) |
