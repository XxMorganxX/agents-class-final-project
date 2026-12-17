# Performance Test Instructions

| Target | How it is checked | Result |
|---|---|---|
| With the app closed, a hook ends within 200 ms and prints nothing (US-07) | `npm test -- src/main/hook-installer/pi-hook.test.ts` | Pass |
| On a busy laptop, events still arrive: none lost up to two busy processes per core (U2-N3) | Load test by hand. Method and numbers: `construction/plans/u2-load-test-findings.md` | Met on Linux. Not run on a Mac with the finished scripts |
| A card appears within 15 seconds, or 60 when Claude checks it first (NFR-2) | Needs a live session | **Not measured** |

At four busy processes per core, 79 to 84 of 100 hook runs took longer than 200 ms. Starting Node alone takes much of that time.

There is one user on one laptop, so there is no throughput target or load tool.
