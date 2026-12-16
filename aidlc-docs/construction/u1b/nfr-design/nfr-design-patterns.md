# NFR Design Patterns: U1b Shared Core

| Pattern | Where | Meets |
|---|---|---|
| **Reserve, then settle.** Money is set aside before a call and corrected after it | `BudgetLedger`, used by the model wrapper and the Builder Bridge | U1b-N1, BUD-1 to BUD-3 |
| **A cap closes once.** Once reached, it refuses everything for the session and announces itself once | `BudgetLedger` | BUD-4, BUD-7 |
| **One event at a time.** Each event waits for the one before it, and a failure doesn't break the line | `HookIntake.accept` | EVT-4, U1b-N3 |
| **Check by name, log by known name (new).** The event's name picks the one schema to check. Only names Pi knows are ever logged | `checkHookPayload` and `hookEventLabel` beside the hook schemas | EVT-7, EVT-8, U1b-N4 |
| **Allow-list for metadata.** The run log copies named fields only; other lines keep only short text, numbers and true/false | `EventLog` | LOG-1, U1b-N4 |
| **Content in its own file.** Prompts and answers have one way in, which checks the debug setting every time | `EventLog.logContent` | LOG-2, U1b-N5 |
| **Delete first (new).** The deletion goes into the same write queue ahead of any content, so nothing can be written before it. If it fails, content is blocked for the session | `EventLog.deletePreviousContent`, called by `app.ts` | LOG-5, LOG-6 |
| **Fail quietly, tell once.** Log methods never throw; the first failure shows one notice | `EventLog.onWriteFailure` | LOG-3, U1b-N7 |

`checkHookPayload` is shared code because U2's hook server rejects bad events before the intake sees them. U2 switches to it in its own loop.
