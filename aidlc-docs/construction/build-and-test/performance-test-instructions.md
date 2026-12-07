# Performance Test Instructions

## Applicable requirement

US-07 requires the Claude Code hook to exit successfully without output within 200 ms, including when its local server is unavailable or accepts a connection but does not respond. The hook's configured deadline and checked script copies are 75 ms to leave room for process startup while preserving that end-to-end limit.

## Run the existing timing checks

```bash
npm test -- src/main/hook-installer/pi-hook.test.ts
```

The test measures the real Node child-process invocation and asserts the fastest of three runs is below 200 ms for each no-runtime, unreachable-server, and silent-server case. It also checks successful event delivery and quiet exit behavior.

## Limits

The repository has no load/stress test harness or throughput target for this local hook. No synthetic load test was run; the passing US-07 timing test is the applicable performance check for this task. A lower timeout can drop hook events if Pi's local server does not acknowledge them promptly; successful handoff is covered by the existing focused test.
