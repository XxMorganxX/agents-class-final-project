# Domain Entities: U1b Shared Core

**Stories:** US-13, US-27, US-32. **Components:** C3 Component Registry, C8 Builder Events, C16 Budget Ledger, C17 Event Log.

## Component type (C3)

One kind of lesson card, such as a prediction or a quick-time question. It is defined once, in two halves that share its type name.

| Half | Holds |
|---|---|
| Main process | Field schema (what the agent fills in), response schema (what the student sends, or none), whether it is an exercise, whether it refers to code, and optionally a grader, an answer key, a judge for actual results and answer points |
| Window | The card that draws it |

## Builder event and trigger (C8)

| Entity | Made from | Holds |
|---|---|---|
| `file-changed` | `PostToolUse` for Edit, MultiEdit or Write | Path inside the project, Edit or Write, time received |
| `turn-ended` | `Stop` | Claude's closing message, and the test runs of that turn read from the transcript |
| `prompt-sent` | `UserPromptSubmit` | The student's prompt |
| Session ended | `SessionEnd` of the session Pi follows | The session id |
| Builder-activity trigger | Several waiting events merged | Files changed (each once), prompts, test runs, closing messages, whether a turn ended |

A test run is `{ command, exitCode, output }`. Pi reads it from what Claude Code already did and never runs a test itself.

## Budget (C16)

| Entity | Meaning |
|---|---|
| Cap | $0.25 of model spend, 15 Builder calls, 3 videos (unused, U7 dropped) |
| Reservation | Money or a call set aside before the work starts: $0.01 for an agent run, $0.003 for a JSON call, 1 for a Builder call |
| Snapshot | Used, limits, and which caps are reached |

A cap is **open** or **reached**. Reached is final for the session.

## Logs (C17)

| File | Holds | Kept |
|---|---|---|
| `events.jsonl` | One metadata line per event: kinds, ids, counts, times, tokens, cost, reasons | Always, across launches |
| `debug-content.jsonl` | Prompts, model output, the student's answers; only while the debug setting is on | Until the next launch |

An agent-run line holds the trigger, each tool call's name, time and success, the outcome, the card shown or the reason none was, total time, tokens and cost.
