# Domain Entities: U1a Project Skeleton and Contracts

**Story:** US-33. **Components:** C1 Config, C2 Shared Schemas, C22 Composition Root, the `TutorModel` and `BuilderBridge` contracts.

## PiConfig (C1)

One read-only object in `src/shared/config.ts`. Everything we would tune, and every word sent to a model, is here.

| Group | Sections | Main values |
|---|---|---|
| Cost | `caps`, `budget`, `maxTokens` | $0.25 of model spend, 15 Builder calls; $0.01 reserved per agent run, $0.003 per JSON call |
| Time | `timeouts`, `latency`, `retry` | Plain card 15 s, Builder-checked card 60 s, Builder call 45 s, hook script 75 ms, 2 retries |
| Teaching | `agent`, `cadence`, `grading`, `mastery`, `recovery`, `session` | 8 tool calls per run, 2 exercises per turn, 20 s countdown, 2 follow-ups, 1 retest |
| Model | `model` | Haiku 5.5 by default; OpenAI `gpt-6-luna` as the supported alternative |
| Pairing | `hookServer`, `runtimeFile`, `plugin`, `hookInstaller`, `setup`, `builder`, `builderEvents` | Server on `127.0.0.1` only; runtime file mode `0600` |
| Content | `concepts`, `prompts`, `promptPlaceholders`, `windowText`, `setupText`, `toolMessages`, `agentText` | 20 concepts for the chat demo app, every prompt |

`ConceptDefinition` is `{ id, title, definition }`. A `ConfigProblem` is `{ path, message }`, where `path` names the setting, such as `caps.haikuUsd`.

API keys are never in `PiConfig`. They come from `.env` (U2).

## Shared types (C2)

| Type | Meaning |
|---|---|
| `CodeRef`, `CodeSnapshot` | Lines in the student's code; the snapshot adds the copied text, a file hash and the time |
| `Grade` | One of: right or wrong, checklist (got-it, partly, not-yet), prediction (right, wrong, no-result), skipped (by the student or by timeout) |
| `MasteryLabel` | not-yet-shown, shaky or solid |
| `CapKind` | `haikuUsd`, `builderCalls`, `videos`. The name `haikuUsd` covers the model spend on either provider |
| `HookPayload`, `BuilderEvent`, `Trigger` | What Claude Code sends, what Pi makes of it, and what starts an agent run |
| `IpcRequest`, `IpcEvent`, `CardView`, `CardPatch`, `StatusView` | Everything that passes between the window and the main process |
| `RuntimeFile` | The port and token the hook script reads |
| Model output | `ChecklistJudgement`, `PredictionJudgement`, `BuilderVerdict`, `ApiKeyCheckReply` |

## Contracts

| Contract | Promise | Implementations |
|---|---|---|
| `TutorModel` | `generateJson` returns JSON that matches a schema; `runAgent` runs the tutor with a tool list and a step limit. Both report tokens and cost | pi adapter, budget wrapper, demo, fake |
| `BuilderBridge` | `checkAnswerKey` returns a receipt (agrees or disagrees) or a typed failure, never an exception | `claude -p` adapter, demo, fake |
| `RecordSummaryForAgent` | All the agent knows about the student: concept labels, next-lesson hints, questions already asked | built by U5 |
| `FileSystem`, `SpawnFn`, `Clock` | The only ways to reach disk, subprocesses and time | real and in-memory or recorded |

`Result<T, E>` is the return shape for anything that can fail in an expected way.
