# NFR Design Patterns: U3 Tutor Agent and Card Pipeline

| Pattern | Where | Meets |
|---|---|---|
| **Known names only (new here).** The same rule the hook log uses | `card-pipeline.ts`, `tutor-agent.ts` | U3-N1 |
| **Leave nothing behind (restored).** The command's "don't save this session" option comes back | `claudeCliTutor` in `config.ts` | U3-N2 |
| **Charge the higher number (new).** The estimate already held for a call is the least a stopped call costs | `budgeted-tutor-model.ts` | U3-N3 |
| **Add up retries (new)** | `retry.ts` | U3-N3 |
| **Time limit per run, longer once a check starts** | `tutor-agent.ts` | U3-N4 |
| **One guard for every path** | `guard-path.ts` | U3-N5 |
