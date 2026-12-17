# Domain Entities: U5 Session and Learning Record

"Q" refers to `plans/u3-u5-u6-design-questions.md`.

| Item | What it is |
|---|---|
| Session | From opening the window to closing it. It survives a Claude Code restart |
| Turn | One prompt to Claude, up to the moment Claude stops. It limits how many exercises appear |
| Learning event | One fact: asked, explained, answered, graded, skipped, disputed, closed, turn ended |
| Label | Not yet shown, shaky or solid, worked out from the events by fixed rules |
| Recovery | What follows a miss: show the answer, or drill down with up to two follow-ups and a retest |

## Changed data

| Data | Today | U5 |
|---|---|---|
| Text of a test run on a card, up to 2,000 characters | The beginning of the output | The command, and the *end* of the output, where the test summary is |
| The latest test run | Used once when the turn ends, then forgotten | Remembered until Claude's next prompt or the next test (Q3) |
