# Business Logic Model: U1b Shared Core

## From a hook event to a lesson trigger

1. Note the time the event arrived and wait for earlier events to finish.
2. Find the schema for the event's name and check the event against it. If it fails, log the kind and the field, and stop.
3. If Pi follows one session, drop events from any other.
4. If it is that session ending, announce it and stop.
5. Drop the event if no project is chosen yet, or if it happened outside the project.
6. Turn it into a Builder event. For a finished turn, read the transcript for test runs, and for Claude's closing message if the event has none.
7. Log the kind of event and hand it to the session.

The session (U5) merges waiting events into one trigger. Pi's reply to Claude Code is sent before step 1 (U2), so nothing here slows Claude Code down.

## A paid call

| Step | Cap open | Cap reached |
|---|---|---|
| Reserve | Set the estimate aside and start | Refuse; the caller gets "cap reached" |
| Call ends | Replace the estimate with the true cost. If spending now meets the cap, close it and announce it | Still charged: it was already running |
| Nothing was used | Give the estimate back | Give the estimate back |

**Example.** Spending is $0.237. An agent run reserves $0.01 and a grading call reserves $0.003, which fills the cap exactly, so both start. They really cost $0.014 and $0.004. The total is $0.255, the cap closes, and the student sees one notice. Spending passed the cap by $0.005, which is exactly what the two calls cost above their estimates.

## Launch and the logs

1. Write the `pi-started` line.
2. Delete the debug file. A missing file is fine.
3. If it can't be deleted, log that, show the notice once, and block debug content for this session.
4. Continue the launch from U1a.

## Testable properties (PBT-01, advisory)

| Component | Property | Kind |
|---|---|---|
| C3 | Valid fields survive JSON and validation unchanged | Round trip (PBT-02) |
| C3 | A component passes exactly when its type is registered and its fields are valid; validation never throws | Invariant (PBT-03) |
| C8 | Translating never throws; the project filter is exact; paths never leave the project | Invariant (PBT-03) |
| C8 | Merging in two batches gives the same files as merging once | Invariant (PBT-03) |
| C8 | Checking by event name accepts exactly what the combined schema accepts (**new**) | Oracle (PBT-05, advisory) |
| C8 | An event name Pi doesn't know never reaches the log (**new**) | Invariant (PBT-03) |
| C16 | Within estimates, spending never passes a cap | Invariant (PBT-03) |
| C16 | With any true costs, spending passes a cap by no more than the overrun of calls running when the last one was allowed, and nothing starts afterwards (**new**) | Invariant (PBT-03) |
| C16 | Settling or releasing twice changes nothing; each cap is announced at most once | Idempotence, invariant (PBT-03) |
| C17 | Every call writes one line of valid JSON, whatever the text | Round trip (PBT-02) |
| C17 | After a launch, nothing written to the debug file earlier remains (**new**) | Invariant (PBT-03) |
