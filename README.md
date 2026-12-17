# Vibe Killer

Vibe Killer is the app built in the Anti-Vibe Coding project: a learning sidecar that runs beside Claude Code and checks that you understand what Claude is building. Some names still say "pi", its working name: the `/pi:start` command and its plugin, the Mac app `Pi.app` and its data folder, the `PI_` settings, the code, and the design documents.

| Team member | Cornell NetID |
| --- | --- |
| Alexander Joos | aaj46 |
| Armand Larche | adl239 |
| Charlotte Bark | cpb222 |
| Morgan Stuart | mns66 |
| Zaid Patankar | zmp9 |

**Try it in two commands, with no key:** `npm run setup`, then `npm run demo`. See [Run it](#run-it).

[![Watch the Vibe Killer video: presentation, then product demo at 6:46, 12 minutes](docs/images/video-thumbnail.png)](https://github.com/XxMorganxX/agents-class-final-project/releases/tag/final-video)

**Final video:** [download it from the release page](https://github.com/XxMorganxX/agents-class-final-project/releases/tag/final-video). It downloads rather than plays in the browser (49 MB). The presentation runs from 0:00 to 6:46, then the demo to 12:06.

**Main documents:** [vision](docs/founding-idea.md) · [technical environment](docs/technical-environment.md) · [AI-DLC audit log](aidlc-docs/audit.md) · [AI-DLC state](aidlc-docs/aidlc-state.md) · [Build and Test summary](aidlc-docs/construction/build-and-test/build-and-test-summary.md)

## Project overview

### The problem, and why an LLM

AI coding agents let students build software they can't explain or debug on their own. A student can ask an agent for a messaging app and see messages arrive, yet not know how the app keeps track of who is connected. We built Vibe Killer for students learning to code with Claude Code. They are still building the fundamentals an agent lets them skip. We wanted them to keep the speed and still learn to judge what the agent did.

A fixed quiz can't do this, because the right question depends on the code Claude just wrote. An LLM can read that code, write a question about it, and judge an answer in the student's own words.

### How LLMs are used

- **The teaching agent** runs on the [pi agent toolkit](https://www.npmjs.com/package/@earendil-works/pi-coding-agent) with Claude Haiku 5.5, or OpenAI's `gpt-6-luna` instead. When Claude Code changes a file or finishes a turn, the agent reads the code with read-only tools and decides whether something is worth teaching. Then it picks a card type and fills it in.
- **Claude Code checks tricky answers.** If the right answer depends on how the code runs, the agent asks Claude Code, read-only, to confirm it first. If Claude disagrees, the question is dropped.
- **Grading.** Haiku marks written answers against a checklist taken from the code. It also judges predictions when the result isn't simply one of the options. Multiple-choice answers are marked by plain code.
- **Limits.** Plain code, not the model, sets the pace, keeps the record and stops new calls at $0.25 and 15 Claude checks per session. The agent can't edit files or run code.

### What we built

- **A desktop window** that follows one Claude Code session through `/pi:start`, or every session in a chosen folder.
- **Eight card types:** explanation, multiple choice, timed question, explain it back, system design diagram, small chart or table, prediction, and session summary.
- **Help after a wrong answer:** up to two follow-up questions and a retest, or the answer right away. Skipping is never counted as wrong.
- **A before-and-after check.** The student predicts what the code will do before a concept is explained, and again in a new situation at the end. The summary compares the two.
- **A demo mode** that needs no key. The model and Claude Code are scripted in it, so the questions are always the same.

**Changed from the plan:**

- The optional explanation videos were dropped when that part missed its December 10 cutoff.
- The app was renamed from Pi to Vibe Killer.
- OpenAI was added as a second choice of model.
- `/pi:start` became the main way to connect.

**Not proven yet:** all automated tests pass, but the first live runs, on December 16, found three bugs they had missed: every card the real model wrote was rejected, some predictions were graded backwards, and answering an open card after End session froze the window. All three are fixed. The last fix was tried once in the real app, with scripted clicks, and it worked. The demo in our final video shows one real session from before that fix. Claude operated the app in that session, not a student, and the end of the demo is scripted. No person has yet reviewed the questions the model writes. An AI check found 13 of 15 answer keys correct, below our 90% target. We tried new instructions for writing questions, saw no evidence that they helped, and put the original ones back. The [test summary](aidlc-docs/construction/build-and-test/build-and-test-summary.md) lists what was and wasn't checked.

Left for later: student-drawn diagrams, difficulty that adapts, and memory across sessions. The [requirements](aidlc-docs/inception/requirements/requirements.md) (§3) list every change from our [founding idea](docs/founding-idea.md).

### How we worked together

We ran one shared AI-DLC workflow, with one person driving at a time. Questions, answers and approvals are in [`audit.md`](aidlc-docs/audit.md).

| When | What | Who committed it |
| --- | --- | --- |
| Nov 17–23 | Founding idea, technical environment, Requirements | Morgan |
| Nov 18 | First README and choice of model | Armand |
| Nov 24 | User Stories, Workflow Planning | Morgan and Armand |
| Nov 24 | Application Design | Alex |
| Nov 24 | Units Generation | Zaid |
| Nov 29 – Dec 1 | A working prototype, the Mac app and the `/pi:start` plugin | Morgan |
| Dec 6–8 | A limit on typed results, and automatic tests on GitHub ([PR #2](https://github.com/XxMorganxX/agents-class-final-project/pull/2)) | Charlotte |
| Dec 16 | Construction of U1a and U1b | Morgan |
| Dec 16 | Construction of U2 to U6, Build and Test | Alex |

**The code came before its Construction designs.** The prototype was built from the Inception design, outside the Construction stages. In Construction we wrote each unit's design, compared the code with it, kept what matched and fixed what didn't, with tests first. Nearly all of Construction happened on December 16.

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

## Run it

| You want to | Do this | Key needed? |
| --- | --- | --- |
| See it work | [Demo mode](#demo-mode), on a Mac or Linux | No |
| Use it with Claude Code | [Install the Mac app](#install-the-mac-app) | Yes |

You need [Node.js](https://nodejs.org) 24.15 or later (or 22.22.2+) with npm 11, and Git. Real use also needs a Mac and [Claude Code](https://code.claude.com/docs), logged in.

### Demo mode

```sh
git clone --single-branch https://github.com/XxMorganxX/agents-class-final-project.git
cd agents-class-final-project
npm run setup     # installs the packages, then Electron
npm run demo      # builds the app and opens it
```

1. Press **Review hooks**, then **Install hooks**. In demo mode this writes to a practice file, never to your Claude Code settings.
2. Press **Continue**.
3. Answer the cards as they come. Each scripted turn starts once you have closed every card.
4. Press **End session** for the last predictions and the summary.

To start again as a new user: `PI_APP_DATA_DIR="$(mktemp -d)" npm run demo`.

### Get an API key

Outside demo mode the app needs one key. You pay the provider for what you use. A session stops making new calls at about $0.25.

- **Anthropic (default):** create a key at [platform.claude.com](https://platform.claude.com/settings/keys) and add credit. Put it after `ANTHROPIC_API_KEY=`.
- **OpenAI (instead):** create a key at [platform.openai.com](https://platform.openai.com/api-keys). Put it after `OPENAI_API_KEY=`. If you set both keys, add `PI_MODEL_PROVIDER=openai` to use this one.

The key goes in a file named `.env`, which Git ignores. Never commit it.

### Install the Mac app

```sh
npm run install:mac
```

This builds `Pi.app`, signs it for your Mac and copies it to `/Applications` (or `~/Applications`). Then:

1. Put your key in `~/Library/Application Support/Pi/.env`. The installer creates this file.
2. Install the Claude Code plugin once: `claude plugin marketplace add /path/to/this/repo`, then `claude plugin install pi@pi-sidecar`.
3. In a Claude Code session in your project, type `/pi:start`. The window opens beside it and follows that session.

You can also open it from Applications or Spotlight, where it is called Pi. For demo mode: `open -a Pi --env PI_FAKE_MODEL=1`.

- **Update:** pull, then run `npm run install:mac` again. It keeps your `.env`. The plugin has its [own update commands](#start-vibe-killer-from-claude-code-pistart).
- **Faster reinstall:** `npm run install:mac -- --skip-setup`. To build only a disk image: `npm run dist:mac`.
- **Another Mac:** the app isn't notarized by Apple. On a Mac that didn't build it, right-click it and choose **Open** the first time.
- **Uninstall:** delete `Pi.app` and `~/Library/Application Support/Pi`.

More detail: [tasks/mac-installer.md](tasks/mac-installer.md).

## Develop and test

```sh
npm start        # development window; needs a key in the repo's .env (copy .env.example)
npm test         # all unit, property and integration tests; no key, no network
npm run test:e2e # builds the app and clicks through it in demo mode
```

| Command | What it does |
| --- | --- |
| `npm run typecheck` | `tsc --noEmit` for each process project: main, preload, renderer, and tests |
| `npm run lint` | ESLint, including the import rules that keep main, preload and renderer code apart |
| `npm test` | Vitest unit and property tests. No network, no model calls, no key |
| `npm run test:e2e` | Rebuilds the production app (`electron-forge package`), then runs the Playwright Electron tests in `test/e2e/` on it from source (`electron .`). On Linux without a screen, put `xvfb-run -a` in front. Screenshots go to `design/actual/` (gitignored) |
| `npm run test:live` | Opt-in live suite in `test/live/`: real Haiku and real `claude -p`. Reads `.env` and costs money. Never part of `npm test` |
| `npm run test:live:cli` | Grading through your own Claude Code login. Four short calls, no key |
| `npm run test:live:openai` | The model on OpenAI. A made-up-key check always runs (free); real calls only with `OPENAI_API_KEY` in `.env` |

- **Secrets (from source):** copy `.env.example` to `.env` in the repo and set `ANTHROPIC_API_KEY` or `OPENAI_API_KEY`. Only the main process reads it, at launch, into its own memory (never `process.env`). Outside demo mode, a missing key stops the launch with a message naming it. `PI_FAKE_MODEL` and `PI_APP_DATA_DIR` are shell variables, not `.env` settings.
- **Demo mode:** `PI_FAKE_MODEL=1 npm start` runs the whole loop with a scripted fake model and Builder, so no key is needed. Setup installs Vibe Killer's hooks into a sandbox file in Vibe Killer's app-data folder (never `~/.claude/settings.json`); after Continue, scripted Claude Code turns on the bundled `resources/demo-repo` play one at a time, each once you have closed every card. Set `PI_APP_DATA_DIR` to a temp folder for a fresh first launch.
- **Without demo mode** the setup screen runs the real checks: choose the repo (stored in Vibe Killer's app-data folder), review and install Vibe Killer's three hooks into `~/.claude/settings.json` (backed up first; **Remove Vibe Killer hooks** restores it), `claude auth status`, and one tiny Haiku call to check the key. Vibe Killer's hook server listens on `127.0.0.1` with a per-launch token in an owner-only runtime file.
- **CSP:** `npm start` serves the window from the Vite dev server, so its policy adds `style-src 'unsafe-inline'` and `connect-src ws://localhost:*` (and nothing else; a unit test checks). `npm run demo` and the e2e tests use the strict policy.
- **Every prompt and tunable** lives in `src/shared/config.ts`. A test fails if one is written anywhere else.
- **Vibe Killer never writes to the watched repo**, and tests never touch your real `~/.claude/settings.json`: each test worker gets a throwaway `HOME`.
- **Adding a package:** npm 11.4.2 crashes with `Cannot read properties of null (reading 'edgesOut')` on some peer-dependency sets. If it does, add `--legacy-peer-deps` to that one `npm install`; `npm ci` works without it.

### Live checks, once `ANTHROPIC_API_KEY` is in `.env`

Run these one file at a time, cheapest first; a bare `npm run test:live` runs all three and may start with the most expensive one.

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

### Grading on your Claude Code login (optional)

`PI_JSON_VIA_CLAUDE_CLI=1 npm start` sends Vibe Killer's grading and other one-shot JSON calls through your own headless `claude -p` (a subscription login works) instead of the API key. Card writing still uses the key. These runs leave no session in your Claude Code history. `npm run test:live:cli` checks it against your real login without reading `.env`. Details and open questions: [tasks/spike-cli-tutor.md](tasks/spike-cli-tutor.md).

The [task log's hand-off section](tasks/spike-prototype.md#hand-off-final-check-2026-11-29-read-this-first) has the details: what each check is looking for, the defaults standing in for Functional Design, the deviations from the design, and what the spike learned about the pi SDK and Claude Code's hook payloads.

### Use OpenAI instead

Vibe Killer's own model calls (card writing, grading, the key check) can run on OpenAI's `gpt-6-luna` instead of Claude Haiku 5.5. It costs the same per token, so the session cap means the same. Put `OPENAI_API_KEY=...` in Vibe Killer's `.env` (`~/Library/Application Support/Pi/.env` for the installed app). If both keys are set, add `PI_MODEL_PROVIDER=openai`, otherwise Vibe Killer uses Anthropic. The Builder is still Claude Code. Details: [tasks/spike-openai.md](tasks/spike-openai.md).
