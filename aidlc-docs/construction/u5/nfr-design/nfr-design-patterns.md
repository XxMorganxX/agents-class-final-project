# NFR Design Patterns: U5 Session and Learning Record

| Pattern | Where | Meets |
|---|---|---|
| **Keep the end (new here).** Test tools print their summary last | A small function in `session-orchestrator.ts` | U5-N1 |
| **Remember one test run (new).** Only the latest, cleared by the next prompt | `session-orchestrator.ts` | U5-N2 |
| **Queue of one.** Runs are done one at a time, and waiting changes are merged | `run-queue.ts` | NFR-1 |
| **Keep the answer, retry later** | `session-orchestrator.ts` | U5-N3 |
| **Rules as plain functions** | `rules.ts`, `cadence.ts`, `recovery.ts` | U5-N4, property tests |
