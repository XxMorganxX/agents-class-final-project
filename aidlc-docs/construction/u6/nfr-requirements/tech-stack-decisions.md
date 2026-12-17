# Tech Stack Decisions: U6 Desktop Shell and UI

U6 adds no library. It uses the stack approved in U1a: Electron, React, and Playwright for the e2e tests.

## Property-based testing (PBT-09, blocking)

fast-check 4.10.2 with Vitest, as decided in U1a. **PBT-09: compliant.**
