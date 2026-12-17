# Code Generation Plan: U6 Desktop Shell and UI

**Stories:** US-02 and US-10, and the window checks of US-01, 03, 04, 05, 13, 16, 17, 23, 28, 29, 31 and 32. **Depends on:** all other units. **Code location:** repository root.
This plan is the single source of truth for U6's code generation. Only the steps below change code, and tests come first. Alex approved it on 2026-12-16 with the recommended answers (Question 2: B unless a key arrives).

## Files that match the design (keep)

`src/preload/`, `src/main/window/`, `connect-window.ts`, `ipc-gateway.ts`, `feed-state.ts`, `use-feed.ts`, `deck-view.ts`, and the layout of every screen.

## Steps

- [x] **Step 1. Message log (WIN-5).** `src/main/ipc/ipc-handler.ts`, with the failing-field helper U1b added (`firstFailingField`). Property test.
- [x] **Step 2. Footer (WIN-4).** Add the model's name to `StatusView` in `src/shared/schemas/ipc.ts`, fill it in `src/main/session/session-orchestrator.ts`, show it in `src/renderer/Deck.tsx`. Tests: "Haiku" and "Model".
- [x] **Step 3. The name in the window (NAM-1).** `index.html`; `window.title`, `windowText` and `setupText` in `src/shared/config.ts`; `chrome.tsx`, `SetupScreen.tsx`, `SettingsPanel.tsx` and `App.tsx` in `src/renderer/`; the card texts in `src/components/` (`prediction/Card.tsx`, `card-parts/parts.tsx`, `registry/CardRegistry.tsx`, `system-design-graph/Card.tsx`); startup errors in `src/main/app.ts` and `electron-main.ts`. Write `test/support/app-name.test.ts` first, and update tests that quote the old text.
- [x] **Step 4. The name in Claude Code and the installer (NAM-1).** Messages in `plugin/bin/pi-launch.mjs`; text in `plugin/commands/start.md`; descriptions in `plugin/hooks/hooks.json`, `plugin/.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json`; the plugin's version to 1.0.1, so updates reach people who have it; the messages in `scripts/install-mac.sh`; the description in `package.json`.
- [x] **Step 5. The name in the prompt (NAM-3).** The first sentence of the agent's instructions in `src/shared/config.ts`: "You are Vibe Killer (called Pi in these instructions)". Nothing else in the prompts changes.
- [x] **Step 6. README and demo.** README: the title "Vibe Killer", with Anti-Vibe Coding named as the project, the product description, and one line on what is still called Pi. `resources/demo-repo/README.md`. Take the six pictures in `docs/images/demo/` again in demo mode, at the same size. They are taken on Linux, so they show the app's own window buttons, as the video does.
- [x] **Step 7. Carry decisions back.** A row in the requirements' change table for the name, MOD-2 for the footer, and C18 and C20 in the application design.
- [x] **Step 8. Verify.** Typecheck, lint, three runs of the full suite, the e2e tests, the 380-pixel window, and the new pictures beside the video.
- [x] **Step 9. Summarize.** Write `aidlc-docs/construction/u6/code/code-summary.md`, with the list of what still says "pi".

**Visible changes:** see `u6/functional-design/frontend-components.md`.

## Story coverage

- [x] US-02, US-10: existing tests, with the new text
- [x] Window checks of US-01, 03, 04, 05, 13, 16, 17, 23, 28, 29, 31 and 32: existing window and e2e tests
- [ ] On a Mac: the installed app and journey J2. Recorded as not done unless a teammate does it

## Property-based testing

PBT-03: Step 1. PBT-02: the existing message and status tests, with the new field. PBT-07, 08, 09: as decided in U1a.
