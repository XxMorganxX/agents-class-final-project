/**
 * The Tutor Agent's tool set (C11, FR-0.3, US-09): the four read tools (C13), `ask_builder` (C14)
 * and, per run, `show_component` (built in tutor-agent.ts, because it needs the run's context).
 *
 * `AgentToolSet` is the seam the video plug-in would use to add `offer_video` (U7 is out of the
 * spike, so nothing adds it). No tool writes files, runs code or talks to Claude Code's live session.
 */
import { Type, type Static } from "typebox";
import { CONFIG, type PiConfig } from "../../shared/config";
import type { BridgeError, BuilderBridge } from "../builder-bridge/builder-bridge";
import type { EventLog } from "../event-log/event-log";
import type { FileSystem } from "../ports";
import { RepoAccess } from "../repo-tools/repo-tools";
import type { RepoRootSource } from "../repo-tools/repo-root";
import type { AgentTool } from "./tutor-model";

export class AgentToolSet {
  private readonly tools = new Map<string, AgentTool>();

  constructor(tools: readonly AgentTool[] = []) {
    for (const tool of tools) this.add(tool);
  }

  /** Tools in the order they were added. */
  list(): AgentTool[] {
    return [...this.tools.values()];
  }

  /** Throws on a duplicate name (a programmer error). */
  add(tool: AgentTool): void {
    if (this.tools.has(tool.name)) throw new Error(`Agent tool "${tool.name}" is already registered`);
    this.tools.set(tool.name, tool);
  }

  /** Removing a tool that isn't there is not an error. */
  remove(name: string): void {
    this.tools.delete(name);
  }
}

export const AskBuilderParams = Type.Object(
  {
    question: Type.String({ minLength: 1 }),
    proposedKey: Type.String({ minLength: 1 }),
    filePaths: Type.Array(Type.String({ minLength: 1 })),
  },
  { additionalProperties: false },
);

function bridgeText(error: BridgeError, config: Readonly<PiConfig>): string {
  const m = config.toolMessages;
  const texts: Record<BridgeError, string> = {
    "cap-reached": m.builderCapReached,
    timeout: m.builderTimeout,
    "cli-missing": m.builderMissing,
    "not-logged-in": m.builderNotLoggedIn,
    conflicting: m.builderFailed,
    failed: m.builderFailed,
  };
  return texts[error] ?? m.builderFailed;
}

export interface AskBuilderDeps {
  readonly builder: BuilderBridge;
  readonly repoRoot: RepoRootSource;
  readonly fs: FileSystem;
  readonly log: EventLog;
  readonly config?: Readonly<PiConfig>;
}

/**
 * `ask_builder` (Q9 C): the agent confirms a run-time-dependent key while writing a card. Only file
 * paths the guard allows are named to the Builder, so it is never pointed at a secret. The result is
 * JSON the model reads: verdict, the Builder's answer and the receipt id for `show_component`.
 */
export const ASK_BUILDER = "ask_builder";

export function createAskBuilderTool(deps: AskBuilderDeps): AgentTool<typeof AskBuilderParams> {
  const config = deps.config ?? CONFIG;
  const access = new RepoAccess(deps.repoRoot, { fs: deps.fs, log: deps.log, config });
  return {
    name: ASK_BUILDER,
    description: config.prompts.toolAskBuilder,
    parameters: AskBuilderParams,
    async execute(params: Static<typeof AskBuilderParams>, signal: AbortSignal) {
      const filePaths: string[] = [];
      for (const path of params.filePaths) {
        const located = access.locate(path, "ask_builder");
        if (located.ok && !filePaths.includes(located.value.relativePath)) filePaths.push(located.value.relativePath);
      }
      try {
        const result = await deps.builder.checkAnswerKey({ question: params.question, key: params.proposedKey, filePaths }, signal);
        if (!result.ok) return { text: bridgeText(result.error, config), isError: true };
        const { verdict, builderAnswer, receiptId } = result.value;
        return { text: JSON.stringify({ verdict, builderAnswer, receiptId }) };
      } catch {
        return { text: config.toolMessages.builderFailed, isError: true };
      }
    },
  };
}
