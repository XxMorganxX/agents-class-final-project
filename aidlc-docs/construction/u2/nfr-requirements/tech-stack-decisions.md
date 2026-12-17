# Tech Stack Decisions: U2 Builder Pairing and Setup

U2 adds no library. It uses the stack approved in U1a.

| Area | Decision | Reason |
|---|---|---|
| Hook script | Plain Node, no dependencies, one file | It runs outside Pi, in whatever Node the student has |
| Sending the event | Node's built-in `net` socket with a hand-written HTTP request, instead of `fetch` (Q1) | Loading and using `fetch` took most of the script's time, and it waits for an answer the script doesn't need |
| Server | Fastify on `127.0.0.1` | Already in use; unchanged |
| Event checks | TypeBox schemas from U1a and U1b | One definition of each event |
| Detecting copies | A small in-memory list of recent events | Nothing to store; it only has to last 2 seconds |

## Property-based testing (PBT-09, blocking)

fast-check 4.10.2 with Vitest, as decided in U1a. **PBT-09: compliant.**
