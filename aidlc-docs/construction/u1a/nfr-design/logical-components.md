# Logical Components: U1a Project Skeleton and Contracts

| Component | Files | Depends on |
|---|---|---|
| Config (C1) | `src/shared/config.ts`, `template.ts` | Schemas |
| Schemas (C2) | `src/shared/schemas/` | TypeBox |
| Ports | `src/main/ports.ts` | Node only |
| Model contract (C12) | `src/main/tutor/tutor-model.ts` | Schemas |
| Builder contract (C14) | `src/main/builder-bridge/builder-bridge.ts` | Schemas |
| Composition root (C22) | `src/main/app.ts` | Every main-process component |
| Fakes | `test/fakes/` | The contracts |
| Guards | `eslint.config.mjs`, `test/support/config-leaks.ts` | none |

`app.ts` never imports Electron, so tests build the same object graph as the real app. Each later unit adds its own wiring there.

No queue, cache or other infrastructure is needed: Pi is one process on one laptop.
