# Frontend Components: U1b Shared Core

U1b owns only the window half of the registry. The feed is U6's and the eight cards are U4's.

| Component | What it does | Inputs |
|---|---|---|
| `CardRegistry` | Finds the card for a type | Type name |
| `FallbackCard` | Shows a card of an unknown type as plain text, cut to 2,000 characters | The card; `act("close")` from **Next card** |

Model text is always drawn as text, never as HTML (US-10). There is no form and no state. No change to existing code.
