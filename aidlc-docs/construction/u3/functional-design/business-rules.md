# Business Rules: U3 Tutor Agent and Card Pipeline

"Q" refers to `plans/u3-u5-u6-design-questions.md`. Rules marked **new** differ from the existing code.

## Runs

- **RUN-1** One run shows at most one card, and it can end by showing nothing. (US-11)
- **RUN-2** A run stops at 8 steps, at its time limit or at a spending cap. Nothing half-finished is shown, and the reason is logged.
- **RUN-3** The first card on a new concept is a "before" prediction. After a miss, Pi explains first. (US-12)
- **RUN-5 (new in Build and Test)** On one concept, each display-only card type (explanation, diagram, data graphic) is shown at most once until the student answers a question on that concept. Any answer resets this, right or wrong, from the moment it is given. A timeout or a skip doesn't. (Last two sentences changed 2026-12-17) After a miss the rule doesn't apply to the explanation that RUN-3 asks for. The agent is told what it has already shown.
- **RUN-6 (new, 2026-12-17)** Each reply in a run is limited to `maxTokens.agentRun` (2,000 tokens). The setting existed but was never sent.
- **RUN-7 (new, 2026-12-17)** A run whose last reply was cut off at that limit counts as failed, with the reason `bad-output`. It isn't logged as "nothing to teach". The model did answer, so the window doesn't say it is unavailable.
- **RUN-4** The agent's only tools are read, grep, find, ls, ask Claude Code, and show a card. (US-09)

## Cards

- **PIP-1** A card has to name a concept on the list and pass its checks. The model gets one chance to fix it. (FR-2.4)
- **PIP-1a (new, 2026-12-17)** A card with missing or malformed fields goes back to the model in the same run, with its exact problems (REG-7). The one chance in PIP-1 is for problems Pi finds later, such as code that doesn't exist.
- **PIP-2** A card that depends on how the code runs is shown only after Claude Code agrees with its answer. If it disagrees, fails or takes too long, the card is dropped. (US-24)
- **PIP-5 (new in Build and Test)** Claude Code checks the checklist of every "Explain it back" card, even if the agent didn't ask. The agent may ask, or pass on a check it already had; before, such cards were refused. If it disagrees, the card is dropped. If it can't check (at the 15-call limit, missing, logged out or failed), the card is shown unchecked within the normal 15 seconds, as before. Claude Code disagrees if any single point is false or relies on something the question doesn't state.
- **PIP-3** A card is ready within 15 seconds, or 60 when Claude Code checks it. Otherwise it is dropped. (US-17)
- **PIP-6 (new, 2026-12-17)** Claude Code's reply may quote code before its verdict. Pi reads every JSON object in the reply, in the order they appear, and takes the last one that has a verdict's fields. The same goes for the model's JSON replies. If a reply holds verdicts that differ, the check has failed: the card is dropped, also an "Explain it back" card that nobody asked to check.
- **PIP-7 (new, 2026-12-17)** If the code a card is about was edited while the card was being checked, the card carries the "code changed" note from the start. (CRD-4)
- **PIP-8 (new, 2026-12-17, proposed, awaiting team review)** The time limits in PIP-3 count from the start of the run, not from the event. Before, a card was dropped because its run had waited behind another one. NFR-2.1 and US-17 still say "from the event" and need the team's decision.
- **PIP-9 (new, 2026-12-17, proposed, awaiting team review)** Once a run has started a Claude Code check, its 60 seconds hold for every card it shows, also a replacement that needs no check.
- **PIP-4 (new)** The metadata log names a dropped card's type, or a tool, only if Pi knows it. (NFR-4.2, CHK-3)

## Cost

- **COST-1 (new)** A call stopped partway is charged what it reported or Pi's estimate, whichever is higher. A call that was never sent is free. (Adds to BUD-8)
- **COST-2 (new)** A call that is retried is charged for every try.

## Privacy

- **PRV-1 (new)** Grading through the student's Claude login leaves no record in Claude Code's history. (Q1)
- **PRV-2** Claude Code's answer checks contain Pi's question and answer key, never the student's answer. They do stay in Claude Code's history.
