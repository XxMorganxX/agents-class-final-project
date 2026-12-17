# Tech Stack Decisions: U4 Lesson Component Types

U4 adds no library. It uses the stack approved in U1a.

| Area | Decision | Reason |
|---|---|---|
| Cards | React, one folder per type | Already in use; a new type needs no other change (REG-4) |
| Diagrams | Mermaid 12.3.0, bundled, shown as an image | An image can't run script or load anything |
| Charts | Drawn by the cards, no chart library | Small data only |
| Checks | TypeBox schemas | One definition for the check, the types and the model's tool |

## Property-based testing (PBT-09, blocking)

fast-check 4.10.2 with Vitest, as decided in U1a. **PBT-09: compliant.**
