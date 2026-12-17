# NFR Requirements: U3 Tutor Agent and Card Pipeline

| ID | Requirement | Source | How it is checked |
|---|---|---|---|
| U3-N1 | No text from the model or the student reaches the metadata log | NFR-4.2 | Unit tests |
| U3-N2 | Student answers stay out of Claude Code's history | NFR-4.2, Q1 | Unit test of the command |
| U3-N3 | No call is charged less than it reported | NFR-1 | Property tests |
| U3-N4 | Cards appear within 15 seconds, or 60 with a check | NFR-2 | Tests with the stand-in model; timings in the log |
| U3-N5 | The agent can't write, run code or read secrets | NFR-5.4 to 5.7 | Property and unit tests, existing |
| U3-N6 | At least 18 of 20 generated questions have the right answer | AC-4, Q2 | A teammate marks them |

**Not applicable:** scaling and uptime (one user, one laptop).
