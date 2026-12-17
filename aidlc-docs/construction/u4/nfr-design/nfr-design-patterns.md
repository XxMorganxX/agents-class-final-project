# NFR Design Patterns: U4 Lesson Component Types

| Pattern | Where | Meets |
|---|---|---|
| **Answer by number (new).** The model picks from a numbered list instead of copying text | `written-response/grader.ts` | U4-N1, GRD-3 |
| **Refuse, don't guess (new here).** A reply that names an unknown number fails the check for that card, so the existing retry runs | `written-response/grader.ts` | U4-N1, U4-N3, GRD-4 |
| **Decide alone first.** Exact matches and blank answers never reach the model | Both graders | U4-N2 |
| **Fall back to text, leave nothing behind (changed).** Mermaid's own error drawing is turned off | `system-design-graph/mermaid-render.ts` | U4-N3, DGM-2 |
| **Send once.** A card sends one response per state | `card-parts/parts.tsx` | CRD-2 |
| **Check at the edge.** Cards are checked before they are shown, with one repair by the model | Schemas, U3's card pipeline | U4-N4, DAT-2 |
