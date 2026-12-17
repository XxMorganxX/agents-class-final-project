# NFR Requirements: U6 Desktop Shell and UI

| ID | Requirement | Source | How it is checked |
|---|---|---|---|
| U6-N1 | The window has no access to files, commands or other sites | NFR-5.1, 5.2 | e2e test, existing |
| U6-N2 | The log never holds text a message brought with it | NFR-4.2 | Property test |
| U6-N3 | The rename breaks no existing install, hook, key or plugin | Q4 | Installer, hook and plugin tests unchanged |
| U6-N4 | No screen or message shows the old name | NAM-1 | The name test and new pictures |
| U6-N5 | The longer name fits the smallest window, 380 pixels wide | US-16 | e2e test |

**Needs a Mac:** the installed app, its menu bar and the Dock.

**Not applicable:** scaling and uptime (one user, one laptop).
