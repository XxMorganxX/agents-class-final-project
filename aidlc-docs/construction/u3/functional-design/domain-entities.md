# Domain Entities: U3 Tutor Agent and Card Pipeline

"Q" refers to `plans/u3-u5-u6-design-questions.md`.

| Item | What it is |
|---|---|
| Run | One try at one card. It starts from a code change, the end of Claude's turn, an answer or End session |
| Proposal | The card the model asks to show: type, concept and content |
| Card record | A proposal that passed every check, with a copy of its code lines |
| Receipt | Claude Code's answer to "is this answer key right?" It lasts for the session and covers one exact question and key |
| Run outcome | Shown, nothing to teach, step limit, dropped, spending cap reached, or failed |

## Changed data

| Data | Today | U3 |
|---|---|---|
| Card type and tool names in the metadata log | Whatever the model wrote | Only names Pi knows; anything else is "unknown" |
| Cost of a call that is stopped partway | Only what was reported by then. On OpenAI that is nothing | At least Pi's estimate for the call |
| Cost of a call that is retried | Only the last try | All tries added up |
