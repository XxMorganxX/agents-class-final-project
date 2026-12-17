# NFR Requirements: U4 Lesson Component Types

| ID | Requirement | Source | How it is checked |
|---|---|---|---|
| U4-N1 | A wording difference in the model's reply never lowers a grade | US-19, Q2 | Property test; live check in U3 |
| U4-N2 | Grading makes one model call per answer, with a short reply, and none when Pi can decide alone | NFR-1 | Unit tests |
| U4-N3 | A failed grading or drawing never loses the answer or breaks the card | US-15, US-19, NFR-3 | Unit tests |
| U4-N4 | Every card and response is checked against its schema before use | NFR-5.6 | Property tests |
| U4-N5 | Nothing in a card loads from the network or runs | US-15 | Unit test; the window's content policy |
| U4-N6 | Prompts and limits are only in `src/shared/config.ts` | NFR-7.2 | The config leak test |

**Not applicable:** scaling and uptime (one user, one laptop).

**Live check.** The new grading prompt has to be tried on the real model. That happens in U3, as the unit plan says, needs an API key and costs a few cents. If it fails, U4 is reopened.
