# Final Project: Build Your LLM Product with AI-DLC v1.0.1

> Source: Canvas, "Class Project: Final Submission" (https://canvas.cornell.edu/courses/91792/assignments/1036183). Copied verbatim and checked against the live page on 2026-12-16; only markdown formatting was added. The Canvas page is authoritative.
>
> Canvas page details not in the assignment text: the header shows "315 Possible Points" (criteria A–C, 3 × 105, on the group submission; the 35-point peer evaluation is scored separately). Submission is one per Class Groups group, unlimited attempts, available until Dec 16, 2026 11:59pm. Submission types offered: Web URL, Media, Upload, and others.

**Due:** Wednesday, December 16, 2026, 11:59 PM · **Points:** 350 (35% of the course grade) · One team submission, plus the internal peer evaluation

## About the project

This semester’s project is one team project, built in two stages, where your team uses an AI coding agent, guided by the AI-Driven Development Lifecycle (AI-DLC v1.0.1), to design and build a product that itself uses LLMs. In other words, you use LLMs to build a product that leverages LLMs.

In the mid-semester milestone, your team completed the Inception phase: you decided what to build and why, and the AI-DLC framework helped split your MVP into manageable units of work. For the final project, you will complete the Construction phase, which determines how to build it: AI-DLC designs and builds each unit of work, and then builds and tests the whole product. The result is (and should be) a working product that runs on your team’s laptops, plus the record of how you built it.

Reiterating previously provided guidance, the product must use LLMs as part of how it works, and we especially encourage products that use agentic patterns, where the LLM decides what steps to take, calls tools, and uses the results before it responds.

- **Mid-semester Milestone** (due Tuesday, November 24, 15% of the course grade): set up AI-DLC in your team repository, write your README and your vision and technical environment documents, then complete the Inception phase.
- **Final Project** (due Wednesday, December 16, 35% of the course grade): complete the Construction phase for every unit of work, then submit your team repository, one video with your presentation and product demo, and the internal team-based peer evaluation.

## What the final project requires from you

By the deadline, your team should have used AI-DLC v1.0.1 to complete the Construction phase for every unit of work, including Build and Test, in the same repository you used for the milestone. You will submit:

- Your team repository, with the working code, the README, and all the AI-DLC artifacts
- One video with two parts: your recorded presentation (5–7 minutes), followed by your product demo (5–7 minutes)
- The internal team-based peer evaluation (each student submits their own)

Your repository must contain:

- The AI-DLC v1.0.1 rule files for every coding agent your team used
- An updated README (see Step 5)
- Your vision document and technical environment document, updated if your scope or technology changed
- The application code, at the repository root (never inside `aidlc-docs/`)
- The Inception artifacts in `aidlc-docs/inception/`, updated with any changes carried back from Construction
- The Construction artifacts in `aidlc-docs/construction/` (see Steps 2 and 3)
- The AI-DLC record: `aidlc-docs/audit.md` and `aidlc-docs/aidlc-state.md`, covering both phases

## Choosing your tools

### Your AI coding agent

Keep using the AI coding agent of your choice (this choice will not be evaluated), as long as it loads the AI-DLC v1.0.1 rules and you apply the framework correctly. You can switch agents or use different agents across teammates, as long as the rule files for each agent your team uses are installed and committed correctly. Because AI-DLC saves its progress in `aidlc-state.md`, a new agent or a new session should be able to pick up where the last one stopped, but we encourage you to verify this.

Construction is the phase where your agent writes code, so it uses more of your agent’s capacity than Inception did. If you run out of your agent’s free or paid usage, Ollama can run some coding agents, including Claude Code and Codex, with free open models. See https://docs.ollama.com/integrations/claude-code and https://docs.ollama.com/integrations/codex. Local models need tool support and a long context window, and results depend on the model you choose.

### The LLM inside your product

Please set up and use the LLM you named in your README and technical environment document. As a reminder, you are free to use the LLMs of your choice (the specific model or provider you choose will not be evaluated), as long as they work for your product. For example, you can run free open models locally with Ollama, and your product can call them through Ollama’s API, including an OpenAI-compatible endpoint.

- Download Ollama: https://ollama.com/download
- Browse models: https://ollama.com/library
- Get started: https://docs.ollama.com/quickstart
- OpenAI-compatible API: https://docs.ollama.com/openai

Set up the model early, before Code Generation reaches the parts of your product that call it, so you can test those parts as soon as they are written.

Your product only needs to run locally; you do not need to deploy it to the cloud or host it online. If your product calls a hosted LLM provider’s API, keep the API key out of your repository, and explain in your README how an end user can obtain one.

### AI-DLC v1.0.1 resources

Please use AI-DLC v1.0.1 only. The main GitHub branch of the AI-DLC repository is now version 2, so please use these v1.0.1 links:

- Setup instructions for each coding agent: https://github.com/awslabs/aidlc-workflows/blob/v1.0.1/README.md
- Working with AI-DLC (see section 3, Construction Phase, and section 4, Never Vibe Code): https://github.com/awslabs/aidlc-workflows/blob/v1.0.1/docs/WORKING-WITH-AIDLC.md
- Every artifact AI-DLC can generate: https://github.com/awslabs/aidlc-workflows/blob/v1.0.1/docs/GENERATED_DOCS_REFERENCE.md
- The methodology (AWS DevOps Blog): https://aws.amazon.com/blogs/devops/ai-driven-development-life-cycle/

## How to work as a team

Construction involves more code than Inception, but AI-DLC still asks questions and stops for your approval at every stage, so keep making decisions together.

- **Keep running one AI-DLC workflow.** Continue the workflow your team started in the mid-semester milestone. Please do not have each member run AI-DLC separately or build parts of the product outside the AI-DLC workflow. The record in `audit.md` should show your team’s shared answers and approvals, which will be evaluated.
- **One driver at a time.** One team member runs the coding agent and commits during each working session. You can rotate the driver between sessions. If your team is comfortable with GitHub and source control, other members can commit too, for example through branches and pull requests.
- **Share the work of reviewing.** Members can take the lead on reviewing particular units of work, design documents, or code, but every approval is a team decision. Everyone should understand how the product works and why it was built that way; your presentation should show this.
- **Involve your more technical members in code review**, and make sure everyone runs the product on their own laptop at least once.
- **Start as early as you can.** Each unit of work has its own design questions, plans, and approvals, and code takes time to generate, run, and fix. Leave time at the end for the README, the video, and the peer evaluation.

## What to complete

### Step 1. Pick up where Inception ended

1. Check that `aidlc-state.md` shows Units Generation complete and Construction not started. If your Inception phase is incomplete, or the feedback provided by the course staff on your milestone calls for changes, address it first through the workflow (for example, ask the agent to revise the requirements or stories), not by editing files by hand.
2. Start a new conversation with your coding agent. It won’t remember the milestone, but AI-DLC saves everything in files (one of the reasons we use this framework), so tell it where to look, with a prompt like this:

   > Go to aidlc-docs/aidlc-state.md, find the first unchecked item, then go to the corresponding plan file and resume from that point.

3. Tell the agent your team is ready to begin Construction. AI-DLC builds the units one at a time, in the order its plan calls for, and completes each unit’s design and code before it moves to the next one. The agent will find the next stage, usually Functional Design for your first unit of work, and continue from there.

Throughout the final project, keep following the same practices as in the milestone:

- **Keep the AI-DLC record complete.** Check `audit.md` and `aidlc-state.md` at each gate. If something wasn’t logged, ask the agent to add it rather than editing the file yourself.
- **Reset the context at each gate**, and commit and push your work whenever you do. You can ask the agent: *Please commit and push all current changes to the repository.*
- **Start exploratory questions with “Do not update any documents.”** If the agent then leaves the question out of `audit.md`, ask it to add the entry once you’re done.
- **Answer every question deliberately.** Never leave an `[Answer]:` blank. As in the milestone, a short label and a reason after the letter (for example, “B — keep it local, no account needed”) give the agent useful context.
- **One topic per prompt.** Put closely related changes in one prompt, and send unrelated changes separately.

### Step 2. Design and build each unit of work

Each unit of work goes through the same steps: first design, then code. Your execution plan from the milestone (`execution-plan.md`) already says which design stages to run for each unit. As in Inception, each design stage asks questions in a plan file, which you answer, and then stops for your approval: Request Changes or Approve & Continue.

Here is what each stage covers:

- **Functional Design:** what the unit does and the rules it must follow (for example, “never suggest a recipe that contains an allergen”).
- **NFR Requirements (non-functional requirements):** how well the unit must work, such as speed or security, and which technologies to use (for example, “a reply arrives in about 30 seconds”).
- **NFR Design:** how the design will meet those targets.
- **Infrastructure Design:** how the unit maps to cloud services. Because your product runs locally, your plan may skip this stage.
- **Code Generation** always runs, and needs your approval twice:
  - **First, the plan:** a numbered list of every file the agent will create or change. Check that it covers everything in your design documents, and that application code goes at the repository root, never inside `aidlc-docs/`.
  - **Then, the code:** the agent writes the code step by step. Read it and run it before you approve.

**Please note:** If you turned on any extensions (security, resiliency, or property-based testing) during Inception, their rules are enforced during Construction.

**Read before you approve.** Please make sure to read what your agent presents to you before you approve. The design documents are the source of truth for code generation, so mistakes that slip through a design gate are harder to fix later.

**Never vibe code.** “Vibe coding” means editing the generated code yourself to make a quick fix or try something out, bypassing AI-DLC. Please do not do this, even for a one-line fix. AI-DLC treats your design documents as the source of truth: every later step (the next unit, Build and Test, a resumed session) reads the design documents, not your edits. If the code and the documents disagree, the agent works from out-of-date information, and your `audit.md` no longer shows how the code was produced, which is part of criterion A.

When you find a problem, such as a bug, a change of mind, or a new requirement, fix it through AI-DLC in three steps:

1. **Describe the problem without changing anything.** *Do not update any documents yet. I have discovered issue [describe the problem]. Review the design and help me understand where this needs to be addressed.*
2. **Fix the design first.** *Please update [the design document] to reflect [the fix]. Then check whether any upstream documents, such as the requirements or user stories, also need to be updated.*
3. **Then regenerate the code.** *The design for [unit name] has been updated. Please re-run code generation for the affected files only.*

If you ever have to edit a file directly to unblock your team, tell the agent right away so it can update the design documents and the record:

> We made a temporary direct edit to [file] to unblock the team. The fix was [description]. Please update [design document] to reflect this and verify no other documents are inconsistent.

More prompts that help in Construction (from Working with AI-DLC):

- **Set two standing rules at the start of Construction**, so the documents stay in sync without you having to remember:
  - *Every time you update a document, check whether the change impacts the requirements document and user stories, and prompt me if it does.*
  - *When you make a design decision during code generation, always make sure the documentation reflects this change before proceeding.*
- **Before code generation starts**, invite questions so ambiguities are resolved in the plan rather than in the middle of writing files: *Please ask any questions you have before proceeding.*
- **Request a targeted correction:** name the item, what is wrong, and what it should be. *The [item] should use [correct value], not [incorrect value]. Please update the [design document] accordingly.*
- **Assess a change before committing to it:** *Do not change anything. Assess the impact of [proposed change].*
- **Keep your own notes out of `aidlc-docs/`.** If you ask the agent for a summary or report for yourselves, save it in a separate folder (for example, `reports/`), because AI-DLC loads everything in `aidlc-docs/` as design input.

For each unit, AI-DLC creates these files in `aidlc-docs/construction/`:

- `plans/`: a plan file for each design stage that ran, and the approved `{unit-name}-code-generation-plan.md`
- `{unit-name}/`: a folder for each design stage that ran (for example, `functional-design/` and `nfr-requirements/`), plus `code/` with markdown summaries of the generated code

The application code itself goes at the repository root, not in `aidlc-docs/`.

### Step 3. Build and test the product

After all units are complete, AI-DLC runs Build and Test. It writes build and test instructions in `aidlc-docs/construction/build-and-test/`, such as `build-instructions.md` and `unit-test-instructions.md`, and a `build-and-test-summary.md`.

1. Follow the instructions: build the product and run the tests, yourselves or by asking the agent to run them.
2. If anything fails, fix it through the workflow, as in Step 2, and run the tests again.
3. Make sure `build-and-test-summary.md` reports your real results, including anything that still fails, before you approve it.

**Stop after Build and Test.** Its approval prompt offers to continue to the Operations phase, which is not required for this project. Approve the build and test results, and tell the agent to stop there.

### Step 4. Carry changes back to Inception

Building usually changes some earlier decisions. When code generation is finished, ask AI-DLC to update the requirements and user stories so they match what you built. Working with AI-DLC suggests:

> When you have finished polishing the code, review each unit’s final design files and propagate any changes back up the chain to requirements and user stories. Make a plan for how to do this step by step before executing.

Update your vision document and technical environment document too if your scope or technology changed.

### Step 5. Update your README

Update your `README.md` so that anyone can understand and run your product. It must include:

- Every team member’s full name and NetID
- The coding agent or agents you used, and the AI-DLC version (v1.0.1)
- An updated overview of the four areas from the milestone: the problem and the rationale for using LLMs, how LLMs are integrated in the product you built, the final scope, and how your team worked together
- How to run the product: what to install, how to set up the LLM (for example, which Ollama model to download), any settings or keys a user needs to provide (without including real keys), and the commands to start the product and run the tests

Before you submit, have a team member follow your own instructions on a laptop where the product has not been set up yet, and fix anything that is missing or unclear.

### Step 6. Record your video (presentation, then demo)

Record one video with two parts, in this order. Keep each part within its time limit, so the whole video is about 10 to 14 minutes.

**Part 1: Presentation (5–7 minutes).** Explain your product and your experience building it with AI-DLC. Cover these three areas:

- **Your product:** the problem you chose and why, who it is for, your vision for the product, and why LLMs are a good fit for it. Explain how the LLM or agent works inside your product and the main technical choices you made (for example, your technology stack and how your units of work divided the product).
- **What you planned versus what you built:** whether the finished product delivers the vision in your vision document, whether the LLM features work the way you planned, and what changed along the way and why. If what you built is different from what you planned, explain why, based on your experience. Your `audit.md` records the key answers, changes, and approvals you can point to.
- **Your experience with AI-DLC:** reflect on your experience working with AI-DLC, including how the framework helped you, or got in the way, when building a product with AI. Include a short critique: what you would do differently if you used AI-DLC again, and what you would change about the framework itself if you could.

**Part 2: Product demo (5–7 minutes).** Show your product running on a team member’s laptop, as a user would use it.

- Walk through its main features; your user stories are a good guide to what to show.
- Make sure the demo shows where the LLM or agent does its work.
- Explain what is happening on screen as you go. A viewer who has never seen your product should come away understanding what it does and how to use it.

You can record with any tool you like (for example, Zoom). Upload the video somewhere it can be viewed with a link, and check that the link works without signing in.

### Step 7. Complete the peer evaluation

Each student completes the internal team-based peer evaluation on Canvas by the deadline. Your peer evaluation score is individual: it is based on how your teammates rate you (see criterion D).

### Before you submit

- `aidlc-state.md` shows every unit’s stages and Build and Test complete, and Operations not started.
- `audit.md` shows your answers and approvals for every Construction stage.
- Each unit has its files in `aidlc-docs/construction/`, and `build-and-test-summary.md` reports your real results.
- The requirements and user stories in `aidlc-docs/inception/`, and your vision document and technical environment document, match what you built.
- Your README has every item from Step 5, and a teammate has followed its run instructions on a fresh laptop.
- No API keys or other secrets are in the repository.
- Everything is committed and pushed, and both links open in a private or incognito browser window without signing in.

## How to submit

Commit and push all your work to your team’s GitHub repository by the deadline. Then one team member submits on Canvas:

- the link to your team repository
- the link to your video (presentation and demo)

Please make sure that both links open in a private or incognito browser window without signing in. Each student also completes the peer evaluation separately (Step 7).

## Rubric (350 points)

- A. Repository (AI-DLC process and artifacts, code, updated documents, and README): 105 points (30%)
- B. Presentation: 105 points (30%)
- C. Product demo: 105 points (30%)
- D. Peer evaluation (individual): 35 points (10%)
- **Total: 350 points**

Criteria A–C are team scores: every member of a team receives the same score. Criterion D is an individual score. Each criterion is graded separately, and points within a level are at the grader’s discretion.

**How we apply the levels.** We grade each criterion against the level descriptions as a whole, not as a checklist. Work with no or very few items missing can still earn Excellent if everything else meets the Excellent description. Having every item present is not enough on its own: we also look at whether the content is specific to your product and shows your team’s thinking. For example, design documents name your product’s own components, rules, and data rather than repeating generic text; your answers to the AI’s questions show the reasoning behind important choices; and your tests check your product’s actual features rather than placeholders. These are examples, not a checklist. Content that could describe almost any product, or that shows little sign your team reviewed what the AI produced, is considered thin or generic, and earns Good or lower. When we place work below Excellent, our feedback will say which part of the description it did not meet.

### A. Repository: AI-DLC process and artifacts, code, updated documents, and README (105 points)

This criterion evaluates your team repository: whether you built the product through the AI-DLC workflow, the code that resulted, your updated documents, and your README. We use `aidlc-docs/audit.md`, `aidlc-docs/aidlc-state.md`, the artifacts, the code, the documents, and the README as evidence. We look at five things:

- **Following AI-DLC:** every unit went through the stages its plan called for, and the code was produced through the workflow. A complete and consistent record shows each stage, your answers, and your approvals, and matches the artifacts and code in your repository. A record is incomplete or inconsistent when artifacts or code exist that the record does not show being produced: for example, if code was edited by hand or written outside the workflow, or if files were produced with another tool.
- **Engagement:** you responded to every request from the AI (its questions and approval prompts), and engaged beyond approving: asking questions, pushing back, and requesting changes when a design or plan did not fit your product.
- **Artifacts and code:** every unit has its design artifacts for the stages that ran, its approved code-generation plan, and its code summaries. Build and Test ran, and `build-and-test-summary.md` reflects the real state of the product. The code runs, and it matches the design documents.
- **Updated documents:** as described in Step 4, the requirements and user stories in `aidlc-docs/inception/`, and your vision document and technical environment document, match what you built.
- **README:** it has every item listed in Step 5, and its instructions let someone else set up and run the product. The repository is organized and easy to follow.

Levels:

- **Excellent (92–105):** The AI-DLC record is complete and consistent, and shows the team engaging actively beyond approvals. The artifacts are complete, with no or very few items missing, and of high quality: Build and Test ran and its summary reflects the real state, changes were carried back, and the code runs and matches the design documents. The README is complete, and its run instructions work.
- **Good (79–91):** The work is sound, with some gaps: a few items are missing or thin, a few changes were not carried back, there is minor drift between the design and the code, or the README is missing a small item. Or every item is present, but the content is thin or generic. Every AI request was answered, but there is little engagement beyond approving what the AI proposed.
- **Fair (66–78):** Several items are missing, Build and Test is incomplete, some AI requests were not answered, some code was changed outside the workflow, or the README run instructions are incomplete.
- **Poor (0–65):** Most artifacts are missing, the record is missing or does not match the artifacts, AI-DLC was not used as required, the code does not run, or there is no usable README (for example, names or NetIDs are missing).

### B. Presentation (105 points)

This criterion evaluates Part 1 of your video. A clear presentation communicates the three areas listed in Step 6, and shows that your team understands the decisions behind the product.

- **Your product:** the problem, why you chose it, the vision, why LLMs fit, and how the LLM or agent works inside the product, including your main technical choices.
- **What you planned versus what you built:** whether the product delivers your vision, whether the LLM features work as planned, and what changed and why.
- **Your experience with AI-DLC:** how it helped or got in the way, and a thoughtful critique of the process and the framework.

Levels:

- **Excellent (92–105):** All three areas are covered clearly and specifically, within 5–7 minutes. The team explains its technical decisions and the decisions it made at AI-DLC gates with confidence, compares the product honestly against its vision, and offers a thoughtful critique of AI-DLC. Professional-quality delivery.
- **Good (79–91):** All three areas are covered, within the time limit, but one is less specific or less well explained, or the critique is brief.
- **Fair (66–78):** One area is missing or superficial, the explanations of technical decisions are vague, or the presentation is outside the time limit.
- **Poor (0–65):** The presentation is missing, or most areas are missing, unclear, or show little understanding of the product or the process.

### C. Product demo (105 points)

This criterion evaluates Part 2 of your video: the product you built, as it runs. A clear demo is easy to follow for someone who has no prior knowledge of your product.

- **Clarity:** a viewer understands what the product does and how to use it.
- **The product works:** it runs on a team member’s laptop, and its main features, as described in your user stories, work from start to finish.
- **LLM integration and technical implementation:** the demo shows where the LLM or agent does its work, and the LLM is well integrated into the product. Multiple features are implemented and work together.

Levels:

- **Excellent (92–105):** An exceptionally clear demo, within 5–7 minutes. The product demonstrates advanced technical implementation: multiple features are successfully integrated and work from start to finish, and the LLM is well integrated and central to how the product works.
- **Good (79–91):** A clear demo within the time limit. Several features work, with a clear role for the LLM, but some parts are less polished or less clearly shown.
- **Fair (66–78):** The demo is somewhat unclear or outside the time limit, the product shows a limited set of features or limited LLM use, or some main features do not work.
- **Poor (0–65):** The demo is missing or unclear, the product does not run, or it shows no meaningful LLM use.

### D. Peer evaluation (35 points, individual)

This criterion is scored individually, based on how your teammates rated you in the internal team-based peer evaluation (Step 7), so members of the same team can receive different scores.

Late work follows the syllabus policy.
