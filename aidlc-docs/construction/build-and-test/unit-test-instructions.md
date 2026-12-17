# Unit Test Instructions

```bash
npm test             # everything
CI=true npm test     # the same, with the fixed random seed GitHub CI uses (20261207)
npm test -- src/main/session          # one folder
```

**Expected:** 1,326 tests pass in 93 files. On Linux 1 more is skipped, because it reads a Mac's login shell.

These tests use no network, no real model and no key, and they never touch your real `~/.claude/settings.json`.

If a property test fails, it prints a seed and a path. Keep both, because they repeat the failure exactly. No coverage target or report is set up.
