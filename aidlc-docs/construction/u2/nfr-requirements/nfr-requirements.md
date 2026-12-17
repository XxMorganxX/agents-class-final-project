# NFR Requirements: U2 Builder Pairing and Setup

| ID | Requirement | Source | How it is checked |
|---|---|---|---|
| U2-N1 | With Pi closed, a hook exits with status 0 and no output within 200 ms | US-07 | Tests that run the real scripts |
| U2-N2 | With Pi open, a hook never waits for Pi's answer, a model or the Builder | US-07, FR-1.6 | Tests with a server that never answers and one that is busy |
| U2-N3 | On a busy laptop, events still reach Pi. Target: none lost up to two busy processes per core, with 75 ms as the script's limit | Q1, team's order change | Manual load test; numbers in `plans/u2-load-test-findings.md` |
| U2-N4 | The size of a file Claude writes doesn't affect whether its event arrives | Q2 | Test with a 2 MB write |
| U2-N5 | The server listens on `127.0.0.1` and accepts only this launch's token. Files holding the token are owner-only | NFR-5.3 | Unit and launch tests |
| U2-N6 | Every event is checked against its schema, and no sender-chosen text reaches the log | NFR-5.6, CHK-3 | Property tests |
| U2-N7 | One Claude Code event that carries an id is never paid for twice | NFR-1.1, Q3 | Property test, and a launch test that counts model runs |
| U2-N8 | The API key stays in the main process and is never passed to another program | NFR-5.8, US-01 | Unit tests |
| U2-N9 | Programs are started with argument lists, never a shell string | NFR-5.7 | Unit test on `claude auth status` |
| U2-N10 | Removing the hooks gives back the settings file byte for byte | AC-6, US-05 | Property test; by hand on a Mac in Build and Test |
| U2-N11 | Everything above works on macOS | NFR-6.1 | By hand on a Mac (below) |
| U2-N12 | No real file change is dropped as a copy | Q3 | Required tests and a property test (plan Step 3) |

**What 75 ms covers.** It limits the script's own work. Starting Node comes before it and can't be limited by the script. On a heavily overloaded laptop (four busy processes per core) the total can pass 200 ms with any option. US-07 sets 200 ms for the case where Pi isn't running.

**Not applicable:** scaling and uptime (one user, one laptop).

## Checks that need a Mac

This work is being done on Linux, so these are open until a teammate runs them:

1. The load test with the new scripts. macOS has different socket buffers, so the Linux numbers don't prove it.
2. Installing and removing the hooks on a real `~/.claude/settings.json`, compared byte for byte (AC-6).
3. One real Claude Code session with the installed hooks, one with `/pi:start`, and one with both, to confirm that the two copies carry the same id.
4. That an already installed Pi replaces its old script at launch.
