# NFR Requirements: U5 Session and Learning Record

| ID | Requirement | Source | How it is checked |
|---|---|---|---|
| U5-N1 | The pass or fail summary of a test run reaches the card and the judge | US-21, US-29 | Property test |
| U5-N2 | Using a test that already ran costs at most one model call per prediction and test | NFR-1 | Unit test |
| U5-N3 | A failed judgement keeps the prediction, and grading retries | NFR-3 | Unit tests, existing |
| U5-N4 | The learning record stays in memory only | NFR-4, US-08 | Unit tests, existing |

**Not applicable:** scaling and uptime (one user, one laptop).
