# NFR Design Patterns: U6 Desktop Shell and UI

| Pattern | Where | Meets |
|---|---|---|
| **Locked-down window.** Sandbox, content policy, blocked navigation | `src/main/window/` | U6-N1 |
| **Small typed bridge.** The window can call only `window.pi` | `src/preload/` | U6-N1 |
| **Known names only (new here).** The same rule and helper the hook log uses | `src/main/ipc/ipc-handler.ts` | U6-N2 |
| **Change the words, not the ids (new)** | Visible text only | U6-N3 |
| **A test for the old name (new)** | `test/support/app-name.test.ts` | U6-N4 |
