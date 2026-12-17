# Vibe Killer

Vibe Killer is the app built in the Anti-Vibe Coding project: a learning sidecar that runs beside Claude Code and checks that you understand what Claude is building. Some names still say "pi", its working name: the `/pi:start` command and its plugin, the Mac app `Pi.app` and its data folder, the `PI_` settings, the code, and the design documents.

| Team member | Cornell NetID |
| --- | --- |
| Alexander Joos | aaj46 |
| Armand Larche | adl239 |
| Charlotte Bark | cpb222 |
| Morgan Stuart | mns66 |
| Zaid Patankar | zmp9 |

## Project overview

AI coding agents let developers build software they may struggle to explain or debug on their own. A developer might ask an agent to build a messaging app and see messages arrive instantly, yet have little idea how the app keeps track of who is connected. We’re building Vibe Killer for students learning to code with AI coding agents. These students are still building the fundamentals an agent lets them skip, so they are the most likely to ship code they can’t explain. We want them to keep the speed of working with a coding agent while gaining the judgment to evaluate its decisions. Claude Code builds and tests the software. Vibe Killer, a second agent, follows the session and helps the developer understand the engineering behind it.

Vibe Killer draws on the current task, the code Claude changed, and what the developer has already demonstrated. In the messaging app, Vibe Killer might ask what happens when one person opens the app in two browser tabs. The answer depends on how the code associates a user with an open connection. A language model can interpret a developer’s explanation in their own words and identify the assumption behind a wrong prediction. Vibe Killer can then explain the relevant lines, ask a follow-up, or skip a concept the developer already understands. Vibe Killer uses Claude Haiku 5.5 through the Anthropic API to generate questions and give feedback, and can run on OpenAI's `gpt-6-luna` instead. Vibe Killer can ask Claude Code to check its answer keys against the implementation.

## Scope for December 16

By December 16 we plan to run Vibe Killer, a teaching assistant agent, alongside one Claude Code session on a laptop. Claude Code's hooks tell Vibe Killer what Claude changed and why. Vibe Killer asks Claude, read-only, to check the answers to its own questions before the student relies on them. Vibe Killer never changes the student's code. While Claude builds and runs the code, Vibe Killer appears in a desktop chat window (an Electron app built for learning, with the pi agent harness underneath).

Everything Vibe Killer shows in that window is a lesson component. The agent picks a type from a fixed set and fills it in, and it can't produce any other UI. The MVP has these types:
- explanations of the code Claude just wrote
- multiple-choice questions
- quick-time events, which are multiple-choice questions with a countdown
- written teach-back answers, graded against a checklist drawn from the actual code
- system design graphs and small data graphics, for display only
- prediction cards for the before-and-after check
- a session summary

When an answer is wrong, Vibe Killer offers a short drill-down: up to two follow-ups and a retest.

The before-and-after check is the core of the product. Before Vibe Killer explains a concept, the student predicts what the code will do. When the session ends, they predict again in a new situation. The summary compares the two results, along with teach-back results, how much Vibe Killer interrupted and what the session cost. Vibe Killer keeps this record for one session only. It stays cheap by using Claude Haiku 5.5 and simple rules, and leaves hard technical reasoning to Claude Code.

We will build this in two weeks, which is feasible because every way of teaching shares one pipeline. Vibe Killer detects a code change, picks a concept, fills in a component and grades the answer, so each new component type is a schema and a renderer on that pipeline. We planned optional explanation videos too, but dropped them when the video unit missed its December 10 cutoff. We'll demo live on a small WebSocket chat app whose behavior we can check by running it.

Outside this release are student-drawn diagrams and pseudocode editors, difficulty scaling, videos tailored to a specific wrong answer, and detailed models of a student's prior education. The [founding idea](docs/founding-idea.md) (§10) lists these along with ideas for later versions. [`requirements.md`](aidlc-docs/inception/requirements/requirements.md) (§3) records where the plan moved on from the founding idea.

## Collaboration plan

We propose meeting twice a week on Zoom and using GitHub Issues between meetings to assign work, raise questions, and record decisions. We’ll devote the first meeting to the problem, intended users, and the scope we can deliver by December 16. During Inception, one teammate will operate Claude Code for the shared workflow while all five discuss its questions and review each document before approval. For Construction, we’ll divide the work into session integration, question generation, answer evaluation and learning records, the user interface, and testing the demo. Each task will have an owner and a second teammate to review it.

See the [founding idea](docs/founding-idea.md) and the [course requirements](docs/assignment-requirements.md). The [milestone map](docs/mid-semester-milestone.md) lists every milestone deliverable with its location and status.

## AI-DLC setup

- **Coding agents:** Claude Code and GitHub Copilot
- **AI-DLC version:** v1.0.1 ([release](https://github.com/awslabs/aidlc-workflows/releases/tag/v1.0.1))
- **Rules:** `CLAUDE.md` and `.github/copilot-instructions.md` are unmodified copies of the official AI-DLC v1.0.1 `core-workflow.md`. The shared detailed rule files are in `.aidlc-rule-details/`, and Claude-specific project context is in `.claude/CLAUDE.md`.
- **Artifacts:** AI-DLC writes everything to `aidlc-docs/`, including the `audit.md` and `aidlc-state.md` record.

To start, open Claude Code in this repo and begin a prompt with "Using AI-DLC, …". The agent should show the AI-DLC welcome message and create `aidlc-docs/`.

## What Vibe Killer looks like (demo mode)

Screenshots from demo mode, where a scripted fake model and Claude Code teach on the bundled chat app in `resources/demo-repo`. They are taken by the e2e tests (`npm run test:e2e` writes them to `design/actual/`) and copied here.

| Predict before Claude's test runs | Graded multiple choice | Explanation with the code |
| :---: | :---: | :---: |
| ![Prediction card: whose sockets get Alice's message?](docs/images/demo/1-prediction.png) | ![Multiple-choice card answered wrong, offering a drill-down](docs/images/demo/2-multiple-choice-graded.png) | ![Explanation card: why broadcast skips the sender, with the lines from src/hub.js](docs/images/demo/3-explanation.png) |
| **System design diagram** | **Explain it back, graded** | **Session summary** |
| ![System design card: how the hub tracks connections](docs/images/demo/4-system-design.png) | ![Explain-it-back answer graded partly right, 2 of 3](docs/images/demo/5-explain-it-back-graded.png) | ![End-of-session summary of concepts shown](docs/images/demo/6-session-summary.png) |

## Install and run Vibe Killer (Mac app)

**This is how to run Vibe Killer.** From a clone, on a Mac with Node 24.15 or later and Claude Code installed:

```sh
npm run install:mac
```

The installer (`scripts/install-mac.sh`) installs dependencies, builds `Pi.app` for your Mac, signs it for this machine, and copies it to `/Applications` (or `~/Applications` if `/Applications` isn't writable). It also creates Vibe Killer's `.env` at `~/Library/Application Support/Pi/.env`: a copy of the repo's `.env` if you have one, otherwise `.env.example`. Run it again after pulling to update; it keeps your `.env`. The plugin has its [own update commands](#start-vibe-killer-from-claude-code-pistart).

Then:

1. Put a key in `~/Library/Application Support/Pi/.env`: `ANTHROPIC_API_KEY=...` or `OPENAI_API_KEY=...`.
2. Install the Claude Code plugin once: `claude plugin marketplace add /path/to/this/repo`, then `claude plugin install pi@pi-sidecar`.
3. In a Claude Code session in your project, type `/pi:start`. Vibe Killer opens beside it and follows that session. You can also open it from Applications or Spotlight, where it is called Pi.

To try it without a key: `open -a Pi --env PI_FAKE_MODEL=1` (demo mode).

| Installer option | What it does |
| --- | --- |
| `npm run install:mac -- --skip-setup` | Skips reinstalling dependencies (faster when `node_modules` is current) |
| `npm run install:mac -- --dmg` | Also writes `out/Pi.dmg` (drag Pi into Applications) |
| `npm run dist:mac` | Only builds `out/Pi.dmg`, without installing |

- **Another Mac:** the app is ad-hoc signed, not notarized (no Apple developer account). On a Mac that didn't build it, the first launch needs right-click → **Open**, or `xattr -dr com.apple.quarantine /Applications/Pi.app`.
- **What the installed app does differently from `npm start`:** it reads `.env` from its app-data folder (the bundle is read-only), and it takes your login shell's PATH at startup so it finds `claude` when opened from Finder. Details: [tasks/mac-installer.md](tasks/mac-installer.md).
- **Uninstall:** delete `/Applications/Pi.app`. Vibe Killer's data and `.env` are in `~/Library/Application Support/Pi`.

## Run from source (development)

For working on Vibe Killer itself. To use Vibe Killer, install the Mac app above. This branch holds a throwaway prototype of Vibe Killer built from the Inception design (log: [`tasks/spike-prototype.md`](tasks/spike-prototype.md)). It needs Node 24.15 or later (or 22.22.2+; see `engines` and `.nvmrc`) and npm 11 on macOS.

```sh
npm run setup        # npm ci --ignore-scripts, then downloads the Electron binary
npm start            # opens the Vibe Killer window (Electron Forge + Vite dev server, dev CSP)
npm run demo         # demo mode on the production build, with the strict CSP the e2e tests check
```

| Command | What it does |
| --- | --- |
| `npm run typecheck` | `tsc --noEmit` for each process project: main, preload, renderer, and tests |
| `npm run lint` | ESLint, including the import rules that keep main, preload and renderer code apart |
| `npm test` | Vitest unit and property tests. No network, no model calls, no key |
| `npm run test:e2e` | Rebuilds the production app (`electron-forge package`), then runs the Playwright Electron tests in `test/e2e/` on it from source (`electron .`). Screenshots go to `design/actual/` (gitignored) |
| `npm run test:live` | Opt-in live suite in `test/live/`: real Haiku and real `claude -p`. Reads `.env` and costs money. Never part of `npm test` |
| `npm run test:live:openai` | Spike: Vibe Killer's model on OpenAI. A made-up-key check always runs (free); real calls only with `OPENAI_API_KEY` in `.env` |

- **Secrets (from source):** copy `.env.example` to `.env` in the repo and set `ANTHROPIC_API_KEY` (or, on the `spike/openai` work, `OPENAI_API_KEY`; see below). Only the main process reads it, at launch, into its own memory (never `process.env`). Outside demo mode, a missing key stops the launch with a message naming it. `PI_FAKE_MODEL` and `PI_APP_DATA_DIR` are shell variables, not `.env` settings.
- **Demo mode:** `PI_FAKE_MODEL=1 npm start` runs the whole loop with a scripted fake model and Builder, so no key is needed. Setup installs Vibe Killer's hooks into a sandbox file in Vibe Killer's app-data folder (never `~/.claude/settings.json`); after Continue, scripted Claude Code turns on the bundled `resources/demo-repo` play one at a time, each once you have closed every card. Set `PI_APP_DATA_DIR` to a temp folder for a fresh first launch.
- **Without demo mode** the setup screen runs the real checks: choose the repo (stored in Vibe Killer's app-data folder), review and install Vibe Killer's three hooks into `~/.claude/settings.json` (backed up first; **Remove Vibe Killer hooks** restores it), `claude auth status`, and one tiny Haiku call to check the key. Vibe Killer's hook server listens on `127.0.0.1` with a per-launch token in an owner-only runtime file.
- **CSP:** `npm start` serves the window from the Vite dev server, so its policy adds `style-src 'unsafe-inline'` and `connect-src ws://localhost:*` (and nothing else; a unit test checks). `npm run demo` and the e2e tests use the strict policy.
- **Every prompt and tunable** lives in `src/shared/config.ts`. A test fails if one is written anywhere else.
- **Vibe Killer never writes to the watched repo**, and tests never touch your real `~/.claude/settings.json`: each test worker gets a throwaway `HOME`.
- **Adding a package:** npm 11.4.2 crashes with `Cannot read properties of null (reading 'edgesOut')` on some peer-dependency sets. If it does, add `--legacy-peer-deps` to that one `npm install`; `npm ci` works without it.

### Try it without a key

```sh
PI_APP_DATA_DIR="$(mktemp -d)" npm run demo
```

Click through setup, press **Continue**, and answer the cards as they come. Every card type, a wrong answer with **Drill down**, **Not now**, **Dispute grade**, **End session**, the "after" predictions and the session summary are all reachable.

### Once `ANTHROPIC_API_KEY` is in `.env`

Vibe Killer supports live Anthropic calls. Run the live checks one file at a time, cheapest first; a bare `npm run test:live` runs all three and may start with the most expensive one.

1. `cp .env.example .env`, set the key, and check `claude auth status` says you're logged in.
2. `npm run test:live -- test/live/tutor.live.test.ts`: the key check, checklist grading and one agent run against real Haiku. A few cents.
3. `npm run test:live -- test/live/builder.live.test.ts`: three `claude -p` calls on your login, including the check that the Builder stays read-only in a repo whose own settings allow writes. Don't point Vibe Killer at a real repo until this passes.
4. `npm run test:live -- test/live/ac4-review.live.test.ts`: generates 20 exercises and writes a review sheet to `out/ac4/`. At most $0.50 of Haiku and 30 `claude -p` calls.
5. **AC-4 review:** teammates mark each exercise's answer key against its code. At least 18 of 20 must be right. Prompt fixes go in `src/shared/config.ts` only; re-run step 4 after each.
6. Run the real app (`npm start`, no `PI_FAKE_MODEL`) on a throwaway repo: install the hooks, use Claude Code there for a turn or two, then **Remove Vibe Killer hooks** and check `~/.claude/settings.json` is byte-for-byte what it was (AC-6).

### Start Vibe Killer from Claude Code (`/pi:start`)

This is the main way to connect Vibe Killer. Install the plugin once, then type `/pi:start` in any Claude Code session. Vibe Killer opens beside it and follows only that session.

```sh
claude plugin marketplace add /path/to/this/repo
claude plugin install pi@pi-sidecar
```

After pulling a new version, update the plugin, then restart Claude Code:

```sh
claude plugin marketplace update pi-sidecar
claude plugin update pi@pi-sidecar
```

Without the plugin, you can install Vibe Killer's hooks from its setup screen instead. Vibe Killer then follows every Claude Code session in the folder you chose. If both are active, Vibe Killer counts each event once.

To try it without installing the plugin: `claude --plugin-dir /path/to/this/repo/plugin`. `/pi:start` opens the installed `Pi.app` when there is one (`npm run install:mac`); otherwise it runs `npm start` in this repo, which needs `npm run setup` and a key in the repo's `.env`. Details: [tasks/spike-slash-pi.md](tasks/spike-slash-pi.md).

### Grading on your Claude Code login (CLI tutor spike)

`PI_JSON_VIA_CLAUDE_CLI=1 npm start` sends Vibe Killer's grading and other one-shot JSON calls through your own headless `claude -p` (a subscription login works) instead of the API key. Card writing still uses the key. `npm run test:live:cli` checks it against your real login without reading `.env`. Details and open questions: [tasks/spike-cli-tutor.md](tasks/spike-cli-tutor.md).

The [task log's hand-off section](tasks/spike-prototype.md#hand-off-final-check-2026-11-29-read-this-first) has the details: what each check is looking for, the defaults standing in for Functional Design, the deviations from the design, and what the spike learned about the pi SDK and Claude Code's hook payloads.

## Run Vibe Killer's model on OpenAI (`spike/openai`)

Vibe Killer's own model calls (card writing, grading, the key check) can run on OpenAI's `gpt-6-luna` instead of Claude Haiku 5.5. It costs the same per token, so the session cap means the same. Put `OPENAI_API_KEY=...` in Vibe Killer's `.env` (`~/Library/Application Support/Pi/.env` for the installed app). If both keys are set, add `PI_MODEL_PROVIDER=openai`, otherwise Vibe Killer uses Anthropic. The Builder is still Claude Code. Details: [tasks/spike-openai.md](tasks/spike-openai.md).
