# NFR Design Patterns: U1a Project Skeleton and Contracts

| Pattern | Where | Meets |
|---|---|---|
| **Fail before starting.** Any launch problem shows a "Pi can't start" dialog with the reason, then Pi closes. It never runs half-configured | `App.start()`, `describeStartupError`, `electron-main.ts` | CFG-1, US-01 |
| **One checking helper.** Every boundary calls `check()`, so failures look the same everywhere | `src/shared/schemas/check.ts` | U1a-N1 |
| **Name the field, not the value.** A rejection logs the kind and the first failing path, cut to the log's length limit | a helper beside `check()`, used by U1b's hook intake and U6's IPC handler | U1a-N1, CHK-3 |
| **Contracts with one wiring point.** Only `app.ts` picks real classes; tests and demo mode pass replacements | `createApp(overrides)` | U1a-N4 |
| **Read-only config.** The config is frozen all the way down | `CONFIG` | U1a-N5 |
| **Rules enforced by tools.** Import boundaries, banned libraries and the no-shell rule are lint errors | `eslint.config.mjs` | U1a-N2, U1a-N3 |
| **Results instead of exceptions.** Expected failures return `Result`, so a caller must handle them | `src/shared/result.ts` | NFR-3 |

Startup messages never include a key's value.
