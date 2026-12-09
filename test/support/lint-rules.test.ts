/**
 * Proves the ESLint rules in eslint.config.mjs bite: dependency rule 2 (process boundaries), the
 * pi-SDK rule, the video leaf rule, and the prohibited libraries of docs/technical-environment.md §6.
 */
import { ESLint } from "eslint";
import { beforeAll, describe, expect, it } from "vitest";

const eslint = new ESLint({ cwd: process.cwd() });

// ESLint's first lintText loads every plugin (0.4 to 0.8 s idle, past 5 s on a loaded machine).
// Pay that once here, with room, so no single test's timeout depends on it.
beforeAll(async () => {
  await eslint.lintText("export const warm = 1;\n", { filePath: "src/shared/warm-up.ts" });
}, 60_000);

async function problems(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).map((m) => `${m.ruleId ?? "fatal"}: ${m.message}`);
}

async function expectBlocked(filePath: string, code: string): Promise<void> {
  const found = await problems(filePath, code);
  expect(found.some((p) => /no-restricted-(imports|syntax)/.test(p)), `${filePath}\n${code}\n${found.join("\n")}`).toBe(true);
}

async function expectAllowed(filePath: string, code: string): Promise<void> {
  const found = (await problems(filePath, code)).filter((p) => /no-restricted/.test(p) || p.startsWith("fatal"));
  expect(found, `${filePath}\n${code}`).toEqual([]);
}

describe("process boundaries (dependency rule 2)", () => {
  it("stops the renderer importing main-process code", () =>
    expectBlocked("src/renderer/App.tsx", 'import { createApp } from "../main/app";\nexport const x = createApp;\n'));

  it("stops the renderer importing preload code", () =>
    expectBlocked("src/renderer/App.tsx", 'import { api } from "../preload/preload";\nexport const x = api;\n'));

  it("stops the renderer importing Node built-ins or Electron", async () => {
    await expectBlocked("src/renderer/App.tsx", 'import { readFile } from "node:fs";\nexport const x = readFile;\n');
    await expectBlocked("src/renderer/App.tsx", 'import path from "path";\nexport const x = path;\n');
    await expectBlocked("src/renderer/App.tsx", 'import { ipcRenderer } from "electron";\nexport const x = ipcRenderer;\n');
  });

  it("stops the renderer and card files importing a grader", async () => {
    await expectBlocked("src/renderer/Feed.tsx", 'import { grade } from "../components/multiple-choice/grader";\nexport const x = grade;\n');
    await expectBlocked("src/components/quick-time/Card.tsx", 'import { grade } from "../multiple-choice/grader";\nexport const x = grade;\n');
  });

  it("lets the renderer import shared code, schemas and cards", async () => {
    await expectAllowed("src/renderer/App.tsx", 'import { CONFIG } from "../shared/config";\nexport const x = CONFIG;\n');
    await expectAllowed("src/renderer/App.tsx", 'import { Fields } from "../components/multiple-choice/schema";\nexport const x = Fields;\n');
    await expectAllowed("src/renderer/App.tsx", 'import Card from "../components/multiple-choice/Card";\nexport const x = Card;\n');
  });

  it("stops main-process code importing a Card or React", async () => {
    await expectBlocked("src/main/session/orchestrator.ts", 'import Card from "../../components/multiple-choice/Card";\nexport const x = Card;\n');
    await expectBlocked("src/main/session/orchestrator.ts", 'import Card from "../../components/multiple-choice/Card.tsx";\nexport const x = Card;\n');
    await expectBlocked("src/components/multiple-choice/grader.ts", 'import { useState } from "react";\nexport const x = useState;\n');
    await expectBlocked("src/main/app.ts", 'import { App } from "../renderer/App";\nexport const x = App;\n');
  });

  it("lets main import graders, schemas and shared code", async () => {
    await expectAllowed("src/main/session/orchestrator.ts", 'import { grade } from "../../components/multiple-choice/grader";\nexport const x = grade;\n');
  });

  it("keeps shared code and component schemas free of Node, Electron and process code", async () => {
    await expectBlocked("src/shared/config.ts", 'import { readFileSync } from "node:fs";\nexport const x = readFileSync;\n');
    await expectBlocked("src/shared/schemas/ipc.ts", 'import { app } from "electron";\nexport const x = app;\n');
    await expectBlocked("src/shared/schemas/ipc.ts", 'import { createApp } from "../../main/app";\nexport const x = createApp;\n');
    await expectBlocked("src/components/prediction/schema.ts", 'import { readFile } from "node:fs/promises";\nexport const x = readFile;\n');
  });

  it("lets the window import only schema.ts and Card.tsx from a component folder (allowlist)", async () => {
    await expectBlocked("src/renderer/Feed.tsx", 'import { helper } from "../components/multiple-choice/helpers";\nexport const x = helper;\n');
    await expectBlocked("src/renderer/Feed.tsx", 'import { grade } from "../components/written-response/grader.ts";\nexport const x = grade;\n');
    await expectAllowed("src/renderer/Feed.tsx", 'import { Fields } from "../components/written-response/schema.ts";\nexport const x = Fields;\n');
  });

  it("stops a Card.tsx importing a sibling component's helper by a relative path (allowlist, U1b verification)", async () => {
    await expectBlocked("src/components/quick-time/Card.tsx", 'import { helper } from "../multiple-choice/helpers";\nexport const x = helper;\n');
    await expectBlocked("src/components/quick-time/Card.tsx", 'import { grade } from "../multiple-choice/grader";\nexport const x = grade;\n');
    await expectBlocked("src/components/quick-time/Card.tsx", 'import { ComponentRegistry } from "../registry/component-registry";\nexport const x = ComponentRegistry;\n');
    await expectAllowed("src/components/quick-time/Card.tsx", 'import { Fields } from "../multiple-choice/schema";\nexport const x = Fields;\n');
    await expectAllowed("src/components/quick-time/Card.tsx", 'import { CardRegistry } from "../registry/CardRegistry";\nexport const x = CardRegistry;\n');
    await expectAllowed("src/components/quick-time/Card.tsx", 'import type { AnswerKey } from "../registry/definition";\nexport type X = AnswerKey;\n');
    await expectAllowed("src/components/quick-time/Card.tsx", 'import { Fields } from "./schema";\nexport const x = Fields;\n');
  });

  it("lets the window import the registry's contract and renderer half, never its main half (U1b)", async () => {
    await expectBlocked("src/renderer/Feed.tsx", 'import { ComponentRegistry } from "../components/registry/component-registry";\nexport const x = ComponentRegistry;\n');
    await expectBlocked("src/components/registry/CardRegistry.tsx", 'import { ComponentRegistry } from "./component-registry";\nexport const x = ComponentRegistry;\n');
    await expectBlocked("src/components/registry/CardRegistry.tsx", 'import { readFile } from "node:fs";\nexport const x = readFile;\n');
    await expectAllowed("src/renderer/Feed.tsx", 'import { CardRegistry } from "../components/registry/CardRegistry";\nexport const x = CardRegistry;\n');
    await expectAllowed("src/renderer/Feed.tsx", 'import type { AnswerKey } from "../components/registry/definition";\nexport type X = AnswerKey;\n');
  });

  it("keeps the registry's main half away from React and cards, and its contract process-neutral (U1b)", async () => {
    await expectBlocked("src/main/app.ts", 'import { CardRegistry } from "../components/registry/CardRegistry";\nexport const x = CardRegistry;\n');
    await expectBlocked("src/components/registry/component-registry.ts", 'import { useState } from "react";\nexport const x = useState;\n');
    await expectBlocked("src/components/registry/component-registry.ts", 'import { CardRegistry } from "./CardRegistry";\nexport const x = CardRegistry;\n');
    await expectBlocked("src/components/registry/definition.ts", 'import type { TutorModel } from "../../main/tutor/tutor-model";\nexport type X = TutorModel;\n');
    await expectBlocked("src/components/prediction/schema.ts", 'import { ComponentRegistry } from "../registry/component-registry";\nexport const x = ComponentRegistry;\n');
    await expectAllowed("src/components/prediction/schema.ts", 'import type { ComponentTypeDefinition } from "../registry/definition";\nexport type X = ComponentTypeDefinition;\n');
    await expectAllowed("src/components/registry/component-registry.ts", 'import type { TutorModel } from "../../main/tutor/tutor-model";\nexport type X = TutorModel;\n');
  });

  it("lets cards use the shared card parts, and keeps those parts out of main and shared code (U4, D-29)", async () => {
    await expectAllowed("src/components/quick-time/Card.tsx", 'import { Tag } from "../card-parts/parts";\nexport const x = Tag;\n');
    await expectAllowed("src/renderer/Feed.tsx", 'import { Tag } from "../components/card-parts/parts";\nexport const x = Tag;\n');
    await expectBlocked("src/main/session/orchestrator.ts", 'import { Tag } from "../../components/card-parts/parts";\nexport const x = Tag;\n');
    await expectBlocked("src/components/multiple-choice/grader.ts", 'import { Tag } from "../card-parts/parts";\nexport const x = Tag;\n');
    await expectBlocked("src/components/prediction/schema.ts", 'import { Tag } from "../card-parts/parts";\nexport const x = Tag;\n');
    await expectBlocked("src/components/card-parts/parts.tsx", 'import { gradeChoice } from "../multiple-choice/grader";\nexport const x = gradeChoice;\n');
    await expectBlocked("src/components/card-parts/parts.tsx", 'import { createApp } from "../../main/app";\nexport const x = createApp;\n');
  });

  it("keeps each half of U4's registration in its own process (U4)", async () => {
    await expectAllowed("src/renderer/App.tsx", 'import { registerCoreCards } from "../components/core-cards";\nexport const x = registerCoreCards;\n');
    await expectAllowed("src/main/app.ts", 'import { registerCoreComponentTypes } from "../components/core-types";\nexport const x = registerCoreComponentTypes;\n');
    await expectBlocked("src/renderer/App.tsx", 'import { coreComponentTypes } from "../components/core-types";\nexport const x = coreComponentTypes;\n');
    await expectBlocked("src/main/app.ts", 'import { registerCoreCards } from "../components/core-cards";\nexport const x = registerCoreCards;\n');
    await expectBlocked("src/components/core-types.ts", 'import { useState } from "react";\nexport const x = useState;\n');
    await expectBlocked("src/components/core-cards.ts", 'import { gradeChoice } from "./multiple-choice/grader";\nexport const x = gradeChoice;\n');
  });

  it("keeps preload away from main and renderer code", async () => {
    await expectBlocked("src/preload/preload.ts", 'import { createApp } from "../main/app";\nexport const x = createApp;\n');
    await expectAllowed("src/preload/preload.ts", 'import { contextBridge } from "electron";\nimport { IPC_EVENT_CHANNELS } from "../shared/schemas";\nexport const x = [contextBridge, IPC_EVENT_CHANNELS];\n');
  });
});

describe("pi SDK and video plug-in rules", () => {
  it("lets only the pi adapter import @earendil-works packages", async () => {
    await expectBlocked("src/main/tutor/tutor-agent.ts", 'import { createAgentSession } from "@earendil-works/pi-coding-agent";\nexport const x = createAgentSession;\n');
    await expectAllowed("src/main/tutor/pi-tutor-model.ts", 'import { createAgentSession } from "@earendil-works/pi-coding-agent";\nexport const x = createAgentSession;\n');
  });

  it("stops core code importing the video plug-in", async () => {
    await expectBlocked("src/main/session/orchestrator.ts", 'import { VideoPlugin } from "../../plugins/video/video-plugin";\nexport const x = VideoPlugin;\n');
    await expectAllowed("src/main/app.ts", 'import { VideoPlugin } from "../plugins/video/video-plugin";\nexport const x = VideoPlugin;\n');
  });
});

describe("prohibited libraries (technical-environment.md §6)", () => {
  it.each([
    "@anthropic-ai/sdk",
    "openai",
    "zod",
    "express",
    "axios",
    "node-fetch",
    "lodash",
    "lodash/merge",
    "moment",
    "shelljs",
    "@electron/remote",
    "langchain",
    "@langchain/core",
    "socket.io",
    "ws",
    "jest",
    "@prisma/client",
    "@sinclair/typebox",
  ])("blocks %s everywhere", (name) => expectBlocked("src/main/anything.ts", `import x from "${name}";\nexport const y = x;\n`));

  it("blocks child_process.exec and execSync, even in ports.ts", async () => {
    await expectBlocked("src/main/ports.ts", 'import { exec } from "node:child_process";\nexport const x = exec;\n');
    await expectBlocked("src/main/ports.ts", 'import { execSync } from "child_process";\nexport const x = execSync;\n');
    await expectAllowed("src/main/ports.ts", 'import { spawn } from "node:child_process";\nexport const x = spawn;\n');
  });

  it("lets only ports.ts touch child_process, so every subprocess goes through SpawnFn (NFR-5.7)", async () => {
    await expectBlocked("src/main/session/orchestrator.ts", 'import { spawn } from "node:child_process";\nexport const x = spawn;\n');
    // A namespace or default import would otherwise reach exec without naming it.
    await expectBlocked("src/main/anything.ts", 'import * as cp from "node:child_process";\ncp.exec("ls");\n');
    await expectBlocked("src/main/anything.ts", 'import cp from "child_process";\ncp.exec("ls");\n');
  });

  it("blocks shell: true", () =>
    expectBlocked("src/main/ports.ts", 'import { spawn } from "node:child_process";\nspawn("ls", [], { shell: true });\n'));

  it("blocks a quoted shell key and a shell path, which also start a shell", async () => {
    await expectBlocked("src/main/ports.ts", 'import { spawn } from "node:child_process";\nspawn("ls", [], { "shell": true });\n');
    await expectBlocked("src/main/ports.ts", 'import { spawn } from "node:child_process";\nspawn("ls", [], { shell: "/bin/sh" });\n');
    await expectAllowed("src/main/ports.ts", 'import { spawn } from "node:child_process";\nspawn("ls", [], { shell: false });\n');
  });

  it("blocks dangerouslySetInnerHTML and innerHTML writes, so model text stays plain text (US-10)", async () => {
    await expectBlocked("src/components/explanation/Card.tsx", "export const C = (p: { t: string }) => <div dangerouslySetInnerHTML={{ __html: p.t }} />;\n");
    await expectBlocked("src/renderer/App.tsx", 'export function f(el: HTMLElement, t: string) { el.innerHTML = t; }\n');
  });

  it("blocks dangerouslySetInnerHTML passed as a createElement prop", () =>
    expectBlocked(
      "src/renderer/App.tsx",
      'import { createElement } from "react";\nexport const f = (t: string) => createElement("div", { dangerouslySetInnerHTML: { __html: t } });\n',
    ));
});
