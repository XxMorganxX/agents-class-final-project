# Tech Stack Decisions: U1b Shared Core

U1b adds no library. It uses the stack approved in U1a.

| Area | Decision | Reason |
|---|---|---|
| Card schemas | TypeBox, one schema per card type. The tool given to the model is one object whose `type` and `fields` list the choices (REG-6) | The same definition checks the card and tells the model what it may propose |
| Log format | One JSON object per line | Can be added to without rewriting the file, and read with any tool |
| Log storage | Two plain files, no database or log library | One writer and small files; rotation isn't needed (Q4) |
| Money | Whole millionths of a dollar | Avoids rounding drift |
| Hook data | Payloads recorded from Claude Code 2.1.332 | Tests run on real shapes without running Claude Code |

## Property-based testing (PBT-09, blocking)

fast-check 4.10.2 with Vitest, as decided in U1a. **PBT-09: compliant.**
