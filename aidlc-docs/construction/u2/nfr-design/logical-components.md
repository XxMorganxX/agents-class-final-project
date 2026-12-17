# Logical Components: U2 Builder Pairing and Setup

| Component | Files | Depends on | Used by |
|---|---|---|---|
| Hook Server (C5) | `src/main/hook-server/` | Schemas, Event Log, Fastify | Wiring |
| Hook Installer (C6) | `src/main/hook-installer/` | Schemas, file system, Event Log | Setup Checks, U6 |
| Installed hook script | `resources/pi-hook.mjs` | Node only | Claude Code |
| `/pi:start` plugin | `plugin/` (command, launcher, hooks, hook script) | Node only | Claude Code |
| Setup Checks (C7) | `src/main/setup/`, `src/main/env.ts` | Hook Installer, the model (U3), program starter | U6 |
| Copy check | `src/main/builder-events/hook-intake.ts` (U1b's file) | Clock, config | U5 |
| Wiring | `src/main/app.ts` | All of the above | none |

The only new state is the list of events from the last 2 seconds, kept in memory. No queue, cache or database is added.
