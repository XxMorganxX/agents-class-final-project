# Tech Stack Decisions: U3 Tutor Agent and Card Pipeline

U3 adds no library. It uses the stack approved in U1a: the pi agent harness 1.4.0 with Claude Haiku 5.5 or OpenAI `gpt-6-luna`, TypeBox for checks, and Claude Code (`claude -p`, read-only) for answer checks.

## Property-based testing (PBT-09, blocking)

fast-check 4.10.2 with Vitest, as decided in U1a. **PBT-09: compliant.**
