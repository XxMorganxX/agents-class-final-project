# Business Logic Model: U5 Session and Learning Record

## Getting the actual result of a prediction (changed, Q3)

1. The student locks in a prediction.
2. If Claude's latest turn had a test run, go to step 4. If not, the card waits.
3. A later test run, or a result the student types, also leads to step 4.
4. Pi judges it: right, wrong or no result.
5. If a test run gives "no result", the card goes back to waiting.

Pi never runs code itself.

## Shortening a test run (changed)

The card shows "Claude ran `npm test` and it exited with code 1. Last output:", then as much of the *end* of the output as fits in 2,000 characters. A very long command is shortened too.

## Testable properties (PBT-01, advisory)

| Property | Kind |
|---|---|
| A skip never changes a label, and "solid" needs two exercise types | Invariant (PBT-03), existing |
| The pace limits hold for any order of events | Invariant (PBT-03), existing |
| The text of a test run never passes 2,000 characters, and always holds the exit code and the last line that fits (**new**) | Invariant (PBT-03) |
