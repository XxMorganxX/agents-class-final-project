# Code Summary: U1b Shared Core

U1b's existing code was checked against the approved design. The card registry, event translation, transcript reading and budget behavior matched and were kept.

## Changed

| Rule | Change | Files |
|---|---|---|
| EVT-7 | A rejected Claude Code event is checked against its own kind, so the log names the right field | `src/shared/schemas/hook-payload.ts`, `src/main/builder-events/hook-intake.ts` |
| EVT-8 | An event name Pi doesn't know is logged as "unknown", never as sent | same files |
| BUD-2, BUD-3 | A property test lets calls cost up to five times their estimate. It passed without a code change, so only comments changed | `src/main/budget/budget-ledger.ts` |
| LOG-5, LOG-6 | Each launch deletes the last debug file. If it can't, Pi starts, reports it once and writes no content that session | `src/main/event-log/event-log.ts`, `src/main/app.ts` |
| LOG-7 | Each launch writes a `pi-started` line with the version, provider and demo mode | `src/main/app.ts`, `src/main/electron-main.ts` |
| LOG-8 | The debug help text says when the file is deleted | `src/shared/config.ts` |

**Tests.** Created `hook-payload.test.ts`; added to the tests beside each changed file. Two launch tests in `app.test.ts` expected a launch to write nothing but its folder. They now expect the log file too (LOG-7).

## Documents updated

US-27 and US-32, NFR-1.1 and NFR-4.2, and C16 and C17 in the application design.

## Checks (2026-12-16, Node 24.4.1)

- Typecheck and lint pass.
- The full suite has 1,270 tests, 20 more than after U1a. It passed on 3 of 3 runs. The intermittent hook-script failures seen in U1a didn't appear, but they aren't fixed; that is U2's first task.
- Not checked: the deletion and the new log line in the real app window. That belongs to Build and Test.

## Changed after submission, found by the bug hunt (2026-12-17, not merged, awaiting team review)

| Rule | Change | Files |
|---|---|---|
| REG-7 | Errors about a malformed card name only the picked type's problems | `src/components/registry/component-registry.ts` |
| EVT-9 | Commands that only mention a test no longer count as test runs | `src/main/builder-events/turn-details.ts` |

## Left for later units

- **U2:** use `checkHookPayload` and `hookEventLabel` in the hook server, which rejects bad events first. Reading a very large transcript can hold Pi up for about 50 ms; allow for it in the hook script's limit.
- **U3:** log only registered card types for a dropped card. Check that a call cancelled partway reports its full cost (BUD-8).
- **U6:** log only known channel names, and the failing field, for a rejected window message.
