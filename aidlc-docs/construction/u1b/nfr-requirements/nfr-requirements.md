# NFR Requirements: U1b Shared Core

| ID | Requirement | Source | How it is checked |
|---|---|---|---|
| U1b-N1 | Model spending stops at $0.25 and Builder calls at 15 per session. Spending can pass the cap only by what calls already running cost above their estimates | NFR-1.1, NFR-1.2, Q2 | Property tests on the budget |
| U1b-N2 | Amounts are counted in whole millionths of a dollar, so many small costs add up exactly | NFR-1 | Unit and property tests |
| U1b-N3 | No hook event, however malformed, can crash Pi or stop later events | NFR-3, NFR-5.6 | Property tests |
| U1b-N4 | The metadata log holds no prompt, answer, code or sender-chosen text | NFR-4.1, CHK-3 | Unit and property tests |
| U1b-N5 | Student content is written only in debug mode and is deleted at the next launch | NFR-4.2, Q5 | Unit, property and launch tests |
| U1b-N6 | Logs stay in Pi's app-data folder, never in the student's project | NFR-4.3 | Launch test that records every write |
| U1b-N7 | A log failure never stops teaching | US-32 | Unit tests with failing disk writes |
| U1b-N8 | Reading a finished turn never blocks Pi for long: transcripts over 50 MB are skipped | NFR-2, US-07 | Unit test for the limit; measurement below |

**Not applicable:** scaling and uptime (one user, one laptop).

## Measurements (2026-12-16, Morgan's laptop)

**Transcript parsing.** Pi can't answer other hooks while it parses, so this matters to U2's time limit.

| Transcript size | Median time (5 runs) |
|---|---|
| 1 MB | 1 ms |
| 10 MB | 8 ms |
| 20 MB | 19 ms |
| 49 MB | 52 ms |

The transcripts were made up, and reading the file from disk is not included. This project's own nine Claude Code transcripts have a median of 1.8 MB and a maximum of 25.8 MB, so the usual cost is a few milliseconds. The limit stays at 50 MB. U2 must allow for this when it chooses the hook script's limit.

**Metadata log size.** The log on the same laptop holds 64 lines in 10.6 KB, and its longest text value is 24 characters. That supports keeping it (Q4).
