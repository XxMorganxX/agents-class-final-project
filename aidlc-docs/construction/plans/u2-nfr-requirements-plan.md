# NFR Requirements Plan: U2 Builder Pairing and Setup

**Requirements in scope:** NFR-3 (reliability), NFR-4 (logging), NFR-5.3, 5.6, 5.7 and 5.8 (security), NFR-6.1 (macOS), US-07's 200 ms, PBT-09 (blocking)

## Steps

- [x] Find the NFRs that apply to U2
- [x] Reproduce the hook script failure under load (Morgan, on a Mac)
- [x] Test the socket script against Pi's real hook server, and with a Pi that is slow to read (on Linux)
- [x] Draft `u2/nfr-requirements/nfr-requirements.md` and `tech-stack-decisions.md`
- [x] Question 1 answered by Alex in `u2-design-questions.md`
- [x] NFR requirements approved (Alex, 2026-12-16)

**Question categories:** performance and reliability are Question 1. Privacy is covered by Question 2. Scalability and availability don't apply to a one-user local app. The tech stack was decided in U1a.
