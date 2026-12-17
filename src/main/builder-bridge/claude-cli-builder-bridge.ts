/**
 * C14 ClaudeCliBuilderBridge (FR-4.5, NFR-5.5, NFR-5.7, US-24): asks the Builder, a read-only
 * `claude -p`, whether an answer key is right for the code in the student's repo.
 *
 * - Read-only: `--allowedTools Read,Grep,Glob --permission-mode dontAsk`, plus `--tools Read,Grep,Glob`
 *   (only those tools exist), `--strict-mcp-config` and deny rules for every writing tool (D-87), run in the repo with an
 *   argument array (SpawnFn has no shell at all). `--settings` turns hooks off and denies reading
 *   secret files (`builderSettings`, D-53).
 * - Pi's API key is left out of the environment (`builderEnvironment`), so Claude Code uses the
 *   student's own login and never bills Pi's key (U1a open issue).
 * - Each call reserves one Builder call in C16 first; at the cap nothing runs. A call that never
 *   started (CLI missing) gives its reservation back; one that ran is counted, even on timeout.
 * - Receipts last for the session, so C10 can skip a second check (Q9 C).
 * - Never throws: every failure is a typed BridgeError (NFR-3.2). Metadata goes to the event log;
 *   the prompt and the Builder's answer only through `logContent` (debug mode).
 */
import { CONFIG, type PiConfig } from "../../shared/config";
import { err, ok, type Result } from "../../shared/result";
import { BuilderVerdict } from "../../shared/schemas";
import { fillTemplate } from "../../shared/template";
import type { BudgetLedger } from "../budget/budget-ledger";
import type { EventLog } from "../event-log/event-log";
import type { Clock, SpawnFn, SpawnResult } from "../ports";
import { currentRepoRoot, type RepoRootSource } from "../repo-tools/repo-root";
import { fittingReplies } from "../tutor/json-reply";
import { hashAnswerKey } from "./answer-key";
import type { AnswerKeyCheckRequest, BridgeError, BuilderBridge, VerificationReceipt } from "./builder-bridge";

export interface ClaudeCliBuilderBridgeDeps {
  readonly repoRoot: RepoRootSource;
  readonly spawn: SpawnFn;
  readonly budget: BudgetLedger;
  readonly log: EventLog;
  readonly clock: Clock;
  /** The whole environment `claude -p` gets. Build it with `builderEnvironment`. */
  readonly env: Readonly<Record<string, string>>;
  readonly config?: Readonly<PiConfig>;
}

/** Pure: the process environment without unset values and without the variables config strips (Pi's key). */
export function builderEnvironment(source: Readonly<Record<string, string | undefined>>, config: Readonly<PiConfig> = CONFIG): Record<string, string> {
  const stripped = new Set(config.builder.strippedEnvVariables);
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(source)) {
    if (typeof value === "string" && !stripped.has(name)) env[name] = value;
  }
  return env;
}

/**
 * Pure: the settings the Builder's run gets through `builder.settingsFlag`: no hooks (Pi's own hooks
 * would report the Builder's run as the student's Claude Code; a project hook could write in the
 * repo), and no reading of the files Pi's own guard calls secret (`**` so any depth matches;
 * a pattern ending in "/" names a folder).
 */
export function builderSettings(config: Readonly<PiConfig> = CONFIG): { disableAllHooks: true; permissions: { deny: string[] } } {
  const secrets = config.repoTools.secretPatterns.map((pattern) => (pattern.endsWith("/") ? `Read(**/${pattern}**)` : `Read(**/${pattern})`));
  return { disableAllHooks: config.builder.disableAllHooks, permissions: { deny: [...config.builder.deniedTools, ...secrets] } };
}

/** The text of `claude -p --output-format json`, and whether Claude Code marked it an error. */
function readEnvelope(stdout: string): { text: string; isError: boolean } | undefined {
  try {
    const value: unknown = JSON.parse(stdout);
    if (value === null || typeof value !== "object") return undefined;
    const envelope = value as { result?: unknown; is_error?: unknown; subtype?: unknown };
    const text = typeof envelope.result === "string" ? envelope.result : "";
    return { text, isError: envelope.is_error === true || (typeof envelope.subtype === "string" && envelope.subtype !== "success") };
  } catch {
    return undefined;
  }
}

export class ClaudeCliBuilderBridge implements BuilderBridge {
  private readonly config: Readonly<PiConfig>;
  private readonly receipts = new Map<string, VerificationReceipt>();
  private nextId = 1;

  constructor(private readonly deps: ClaudeCliBuilderBridgeDeps) {
    this.config = deps.config ?? CONFIG;
  }

  async checkAnswerKey(request: AnswerKeyCheckRequest, signal: AbortSignal): Promise<Result<VerificationReceipt, BridgeError>> {
    const started = this.now();
    try {
      const result = await this.check(request, signal);
      this.deps.log.logEvent("builder-call", { outcome: result.ok ? result.value.verdict : result.error, ms: this.now() - started });
      return result;
    } catch {
      this.deps.log.logEvent("builder-call", { outcome: "failed", ms: this.now() - started });
      return err("failed");
    }
  }

  getReceipt(receiptId: string): VerificationReceipt | undefined {
    return this.receipts.get(receiptId);
  }

  async isAvailable(): Promise<boolean> {
    const root = currentRepoRoot(this.deps.repoRoot);
    if (root === undefined) return false;
    try {
      const result = await this.deps.spawn(this.config.builder.command, this.config.builder.availabilityArgs, {
        cwd: root,
        env: this.deps.env,
        timeoutMs: this.config.timeouts.claudeAuthStatusMs,
        maxOutputBytes: this.config.spawn.maxOutputBytes,
        killGraceMs: this.config.timeouts.spawnKillGraceMs,
      });
      return result.kind === "exited" && result.exitCode === 0;
    } catch {
      return false;
    }
  }

  private async check(request: AnswerKeyCheckRequest, signal: AbortSignal): Promise<Result<VerificationReceipt, BridgeError>> {
    const root = currentRepoRoot(this.deps.repoRoot);
    if (root === undefined) return err("failed");

    const reservation = this.deps.budget.tryReserve("builderCalls", 1);
    if (!reservation.ok) return err("cap-reached");

    const prompt = fillTemplate(this.config.prompts.builderAnswerKeyCheck, {
      filePaths: request.filePaths.length > 0 ? request.filePaths.join(", ") : this.config.builder.anyFilesText,
      question: request.question,
      key: request.key,
    });
    this.deps.log.logContent("prompt", prompt);

    const builder = this.config.builder;
    let result: SpawnResult;
    try {
      result = await this.deps.spawn(
        builder.command,
        [
          "-p",
          prompt,
          "--allowedTools",
          builder.allowedTools,
          "--permission-mode",
          builder.permissionMode,
          "--output-format",
          builder.outputFormat,
          builder.settingsFlag,
          JSON.stringify(builderSettings(this.config)),
          builder.toolsFlag,
          builder.availableTools,
          builder.strictMcpFlag,
        ],
        {
          cwd: root,
          env: this.deps.env,
          timeoutMs: this.config.timeouts.builderCallMs,
          signal,
          maxOutputBytes: this.config.spawn.maxOutputBytes,
          killGraceMs: this.config.timeouts.spawnKillGraceMs,
        },
      );
    } catch {
      this.deps.budget.release(reservation.value);
      return err("failed");
    }

    switch (result.kind) {
      case "not-found":
        this.deps.budget.release(reservation.value);
        return err("cli-missing");
      case "failed":
        this.deps.budget.release(reservation.value);
        return err("failed");
      case "timeout":
      case "aborted":
        this.deps.budget.settle(reservation.value, 1);
        return err("timeout");
      case "killed":
        this.deps.budget.settle(reservation.value, 1);
        return err("failed");
      case "exited":
        this.deps.budget.settle(reservation.value, 1);
        return this.readVerdict(request, result);
    }
  }

  private readVerdict(request: AnswerKeyCheckRequest, result: Extract<SpawnResult, { kind: "exited" }>): Result<VerificationReceipt, BridgeError> {
    const envelope = readEnvelope(result.stdout);
    const failureText = `${envelope?.text ?? ""}\n${result.stdout}\n${result.stderr}`.toLowerCase();
    if (envelope === undefined || envelope.isError || result.exitCode !== 0) {
      return err(this.config.builder.notLoggedInPatterns.some((p) => failureText.includes(p.toLowerCase())) ? "not-logged-in" : "failed");
    }
    const verdicts = fittingReplies(envelope.text, BuilderVerdict);
    const final = verdicts.at(-1);
    if (final === undefined) return err("failed");
    if (verdicts.some((other) => other.verdict !== final.verdict)) return err("conflicting");

    const builderAnswer = final.builderAnswer.slice(0, this.config.builder.maxAnswerChars);
    this.deps.log.logContent("model-output", builderAnswer);
    const receipt: VerificationReceipt = {
      receiptId: `builder-receipt-${this.nextId++}`,
      verdict: final.verdict,
      answerKeyHash: hashAnswerKey({ question: request.question, key: request.key }),
      builderAnswer,
      at: this.deps.clock.nowIso(),
    };
    this.receipts.set(receipt.receiptId, receipt);
    return ok(receipt);
  }

  private now(): number {
    try {
      return this.deps.clock.now();
    } catch {
      return 0;
    }
  }
}
