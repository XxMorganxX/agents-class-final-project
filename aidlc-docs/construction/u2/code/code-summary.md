# Code Summary: U2 Builder Pairing and Setup

U2's existing code was checked against the approved design. The setup checks, hook entries, install and remove, the launcher and the server's token check matched and were kept.

## Changed

| Rule | Change | Files |
|---|---|---|
| HKS-3 to HKS-6 | The hook script sends only the fields Pi uses and exits without waiting for Pi. The limit is still 75 ms. The plugin's copy is the same code | `resources/pi-hook.mjs`, `plugin/hooks/pi-hook.mjs` |
| SRV-4 | A rejected event is logged with the field that failed, and its name only if Pi knows it | `src/main/hook-server/hook-server.ts` |
| SRV-5, SRV-5a | A second copy of an event within 2 seconds is ignored, by Claude Code's ids. Real edits are always kept | `src/main/builder-events/hook-intake.ts`, `src/shared/schemas/hook-payload.ts`, `src/shared/config.ts` |
| INS-6 | Each launch replaces an installed hook script that is missing or out of date | `src/main/hook-installer/hook-installer.ts`, `src/main/app.ts` |
| Q5 | The plugin's version is 1.0.0, and the README has its update commands | `plugin/.claude-plugin/plugin.json`, `README.md` |

A comment in `src/main/demo/demo-driver.ts` was also corrected.

**Tests.** 31 new tests beside the changed files. Four existing ones changed:

- Two compared the script's event with the whole payload. They now expect only the fields Pi uses.
- The one in `app.test.ts` that runs the real script may now send up to three times, as the plan says.
- The full-session one in `app.test.ts` replayed an edit as a *later* edit with the same id. It now has its own id, as a real one would.

**Nothing visible changed:** no screen, text, hook entry or setup step.

## Documents updated

FR-1.4, FR-1.5, FR-1.7, FR-8.2 and NFR-5.3, with two rows in the requirements' change table. US-04 and US-06. C5 to C8 in the application design. U1b rule EVT-6. README.

## Checks (2026-12-16, Linux, Node 26.13.1)

- Typecheck and lint pass.
- The full suite has 1,300 passing tests and 1 skipped. It passed on 3 of 3 runs, and no hook test failed.
- The new script tests fail against the old script, including the lost 2 MB write.
- Load test of the real scripts: none of 100 events lost up to two busy processes per core. At four per core the installed script lost 1 and the plugin's lost 2; the old script lost all 100. With Pi too busy to read, none were lost, up to 2 MB. Numbers are in `plans/u2-load-test-findings.md`.

## Changed after submission, found by the bug hunt (2026-12-17, not merged, awaiting team review)

| Rule | Change | Files |
|---|---|---|
| BND-3 to BND-9 | Moving between sessions and projects, and starting again after a session ends | `src/main/app.ts`, `src/main/builder-events/hook-intake.ts`, `src/main/session/`, both hook scripts |
| INS-2, INS-7 | A student's own hook is kept, and hooks that point to another folder count as incomplete | `src/main/hook-installer/` |
| SET-6 to SET-8 | `.env` quirks, no value in the provider error, and a message when the data folder can't be used | `src/main/env.ts`, `src/main/app.ts`, `src/main/mac-app/data-folder.ts` |
| HKS-5 | Both hook scripts also send `reason`. The plugin's version is now 1.0.2 so updates reach people who have it | `resources/pi-hook.mjs`, `plugin/` |

## Still open

These need a Mac or a real Claude Code session:

1. The load test on a Mac.
2. Installing and removing the hooks on a real `~/.claude/settings.json`, compared byte for byte (AC-6).
3. A real session with the installed hooks, one with `/pi:start`, and one with both, to confirm that the two copies carry the same id.
4. That an already installed Pi replaces its old script at launch.

## After pulling

Run `npm run install:mac` again. If you use the plugin, also run the two update commands in the README and restart Claude Code.
