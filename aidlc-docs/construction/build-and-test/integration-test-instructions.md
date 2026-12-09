# Integration Test Instructions

## Scope

There is no separate integration-test script or external service required for this task. The complete `npm test` suite includes tests that exercise interactions across the changed boundaries.

## Relevant interaction checks

Run the standalone-hook and plugin checks:

```bash
npm test -- src/main/hook-installer/pi-hook.test.ts test/support/plugin.test.ts
```

These tests launch the actual hook script as a child process, verify quiet exit behavior and deadline handling, and exercise a local HookServer with an in-memory event log. They also check that the copied hook constants match shared configuration.

Run the IPC contract checks:

```bash
npm test -- src/shared/schemas/schemas.test.ts
```

These validate that the IPC request accepts text at the configured maximum and rejects text one character over it.

## Environment and cleanup

No database, network service, API key, or persistent fixture is needed. The tests create and clean up their temporary files, local server, and child processes. If a test is interrupted, close any remaining test process before rerunning.

## Result

Both focused test groups passed in the verified CI-mode run. Run `CI=true npm test` to validate all interactions together.
