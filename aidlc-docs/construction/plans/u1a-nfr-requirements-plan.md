# NFR Requirements Plan: U1a Project Skeleton and Contracts

**Requirements in scope:** NFR-5.6 (schema checks), NFR-6.1 and NFR-6.2 (macOS, local only), NFR-7.1 and NFR-7.2 (contracts, one config module), NFR-8 (testing), and PBT-09 (framework selection, blocking)

## Steps

- [x] Find the NFRs that apply to U1a
- [x] Run the current checks (2026-12-16: typecheck pass, lint pass, 1,243 of 1,243 tests pass)
- [x] Team answers the questions below
- [x] Write `u1a/nfr-requirements/nfr-requirements.md`
- [x] Write `u1a/nfr-requirements/tech-stack-decisions.md`, including the PBT-09 decision
- [x] Team approves the NFR requirements (2026-12-16)

**Already decided, not asked again:** fast-check with Vitest for property tests (NFR-8.3), the stack in `docs/technical-environment.md`, and no hosted backend (NFR-6.2).

**Categories with no question:** scalability and availability don't apply to a single-user local app. Performance limits belong to U3 and U2, where the time is spent.

## Questions

## Question 1
`package.json` needs Node 24.15 or later, but `.nvmrc` only says `24`. A laptop with an older Node 24 (Morgan's has 24.4.1) gets a warning during setup. The tests still pass there. What should a fresh setup require?

A) Put `24.15.0` in `.nvmrc`, so the documented setup installs a version that meets the requirement (recommended)

B) Lower the requirement in `package.json` to the oldest version we have tested, 24.4.1

X) Other (please describe after [Answer]: tag below)

[Answer]: A. The option marked recommended, accepted by the team ("yes use recommended then continue").

## Question 2
`npm audit` reports 13 known issues in our dependencies, 6 of them in packages that ship with Pi. The 3 critical ones trace to `cross-spawn`, used by the pi agent library; the listed issues concern Windows, and Pi runs only on macOS. The suggested fix moves the pi library from 1.4.0 to 1.10.0. What should we do before the deadline?

A) Stay on 1.4.0, record the issues and why we accept them for this release (recommended: upgrading the agent library on the last day could break the demo)

B) Upgrade to 1.10.0 now and re-test everything, including the live model

X) Other (please describe after [Answer]: tag below)

[Answer]: A. The option marked recommended, accepted by the team ("yes use recommended then continue").

## Question 3
GitHub runs typecheck, lint and the unit and property tests on every push. The four end-to-end tests, which launch the real app window, run only by hand. Where should they run?

A) By hand, as a required step in Build and Test (recommended for today)

B) On GitHub too, added now as part of U1a

X) Other (please describe after [Answer]: tag below)

[Answer]: A. The option marked recommended, accepted by the team ("yes use recommended then continue").
