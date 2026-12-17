# NFR Design Plan: U1a Project Skeleton and Contracts

**Covers:** how U1a's structure meets the schema-check, contract and testing requirements

## Steps

- [x] Team answers the questions below
- [x] Write `u1a/nfr-design/nfr-design-patterns.md` (one checking helper at every boundary, contracts with one wiring point, read-only config, lint rules that keep window code away from main code)
- [x] Write `u1a/nfr-design/logical-components.md` (ports, fakes, wiring in `app.ts`)
- [x] Team approves the NFR design (2026-12-16)

**Categories:** resilience is Question 1 and security is Question 2. Scalability, performance and infrastructure parts such as queues or caches don't apply to U1a.

## Questions

## Question 1
If Pi can't start (bad setting, missing key, port already in use), it shows a "Pi can't start" system dialog with the reason, then closes. Is that the right behavior?

A) Yes, show the reason and close, so Pi never runs half-configured

B) Open the window anyway and show the problem on the setup screen, so the student can fix it and retry there

X) Other (please describe after [Answer]: tag below)

[Answer]: A. Not marked recommended in this file; A was shown to the team as the current behavior. Applied under "yes use recommended then continue"; the team confirms or changes it at the design review.

*Note (2026-12-16): confirmed with no changes when U1a was approved. See `audit.md`, 2026-12-16T20:57:57Z, which covers the six answers the agent filled in.*

## Question 2
When a message fails its schema check, Pi drops it and logs it (NFR-5.6). What should the log contain, given NFR-4 keeps student content out of normal logs?

A) Only what kind of message it was and which field was wrong, never the content

B) The content as well, but only when the debug setting is on

X) Other (please describe after [Answer]: tag below)

[Answer]: A. No option was marked recommended here. The agent applied A under the team's instruction "yes use recommended then continue"; the team confirms or changes it at the design review.

*Note (2026-12-16): confirmed with no changes when U1a was approved. See `audit.md`, 2026-12-16T20:57:57Z, which covers the six answers the agent filled in.*
