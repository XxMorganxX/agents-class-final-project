# Unit Test Execution

## Run the complete unit and property suite

```bash
CI=true npm test
```

With `CI=true`, `test/setup/fast-check.ts` configures fast-check with seed `20261207`. Keep shrinking enabled and retain any failure seed/path printed by fast-check when reproducing a failure.

## Focused checks

```bash
CI=true npm test -- src/shared/schemas/schemas.test.ts
CI=true npm test -- src/main/hook-installer/pi-hook.test.ts test/support/plugin.test.ts
```

The schema tests cover the configured maximum and one character beyond it, plus generated in-bound and over-bound requests. The hook tests exercise the standalone hook process, its server interaction, and consistency between hook timeout copies and shared configuration.

## Expected results and reports

The verified run for this change passed 1,243 tests across 90 files. Test output is printed in the terminal; the repository does not configure a coverage threshold or a persistent test report. Re-run the failing test or full suite after a failure, preserving the reported fast-check seed and shrink path.
