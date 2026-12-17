# Logical Components: U3 Tutor Agent and Card Pipeline

| Component | Files | Used by |
|---|---|---|
| Tutor agent (C11) | `src/main/tutor/tutor-agent.ts` and helpers | U5 |
| Model adapters (C12) | `pi-tutor-model.ts`, `budgeted-tutor-model.ts`, `claude-cli-tutor-model.ts`, `retry.ts` | Agent, graders (U4), setup (U2) |
| Read tools (C13) | `src/main/repo-tools/` | Agent |
| Claude Code checks (C14) | `src/main/builder-bridge/` | Agent, card pipeline |
| Card pipeline (C10) | `src/main/session/card-pipeline.ts` | Agent, U5 |

No queue, cache or new component is added.
