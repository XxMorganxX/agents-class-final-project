# Logical Components: U1b Shared Core

| Component | Files | Depends on | Used by |
|---|---|---|---|
| Component Registry (C3), main half | `src/components/registry/component-registry.ts`, `definition.ts` | Schemas | U4, U3, U5 |
| Card Registry (C3), window half | `src/components/registry/CardRegistry.tsx` | Schemas, React | U4, U6 |
| Builder Events (C8) | `src/main/builder-events/` | Schemas, file system, clock, Event Log | U2, U5 |
| Budget Ledger (C16) | `src/main/budget/budget-ledger.ts` | Schemas only; no disk, no clock | U3, U5 |
| Event Log (C17) | `src/main/event-log/event-log.ts` | File system, clock | Every later unit |
| Wiring | `src/main/app.ts` | All of the above | none |
| Recorded hook payloads | `test/fixtures/hooks/` | none | Tests in U1b, U2, U3, U5 |

The only queues are two in-memory ones: waiting hook events, and waiting log lines. Both are lost if Pi crashes. That's acceptable, because learning state lasts one session (FR-6.4).
