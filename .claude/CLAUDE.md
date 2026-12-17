# Project Context — read first

The AI-DLC v1.0.1 workflow rules live in the root `CLAUDE.md`, which is an
unmodified copy of `core-workflow.md`, and in `.aidlc-rule-details/`. Don't
edit either. Project-specific context goes in this file instead.

- **Requirements:** [`docs/final-project-requirements.md`](../docs/final-project-requirements.md) holds the final project's deliverables, deadline (2026-12-16), constraints and rubric; treat it as the hard requirements for this repo now. [`docs/assignment-requirements.md`](../docs/assignment-requirements.md) is the earlier mid-semester milestone's. The Canvas pages they cite are authoritative.
- **Core idea:** [`docs/founding-idea.md`](../docs/founding-idea.md) describes Anti-Vibe Coding, a learning sidecar ("Pi", released as "Vibe Killer") that runs beside Claude Code ("the Builder"). It is the high-level concept. Details may evolve through the AI-DLC workflow, but keep the vision and principles unless the team explicitly changes them.
- **AI-DLC version:** v1.0.1 only. Artifacts go in `aidlc-docs/`. Application code goes at the repo root, never inside `aidlc-docs/`.
- **Stop point:** stop after Build and Test. Don't start Operations; the final project doesn't need it. `aidlc-docs/aidlc-state.md` says where the work stands.
- **The app's name:** text a user reads says "Vibe Killer". The code, `/pi:start`, the plugin, `Pi.app`, its data folder and the `PI_` settings keep "pi". `test/support/app-name.test.ts` checks this.
- **Running Pi:** the supported way is the Mac app installer, `npm run install:mac` (`scripts/install-mac.sh`). It builds `Pi.app`, installs it in `/Applications`, and keeps Pi's `.env` at `~/Library/Application Support/Pi/.env`. Point people to it whenever they ask how to install, run or demo Pi, and keep it working when changing packaging (`forge.config.ts`), startup (`src/main/electron-main.ts`) or the `/pi:start` launcher. `npm start` is for development only. README section: "Install the Mac app". Log: `tasks/mac-installer.md`.
