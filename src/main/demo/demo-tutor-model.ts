/**
 * The demo TutorModel (D-2): a scripted stand-in for Haiku, used when `PI_FAKE_MODEL=1`. It makes no
 * network call. It behaves like a small, well-behaved agent so the real Tutor Agent, tools and Card
 * Pipeline run unchanged:
 * - Each run reads the trigger message, picks the next scripted lesson that fits (exercises only
 *   when the turn allows them; follow-ups after a student response; "after" predictions at End
 *   session), reads the file it is about with the real `read` tool, confirms run-time keys with the
 *   real `ask_builder` tool, and calls `show_component`. When a fixed teaching rule refuses it, it
 *   tries the next lesson in the same run, as the real agent would. Lessons come from
 *   `demo-lessons.json` (data, so its line numbers aren't mistaken for tunables).
 * - `generateJson` grades written answers and judges predictions with simple word matching.
 * It reports a small pretend cost per call (config.demo), so the window's Haiku line moves.
 */
import type { Static, TSchema } from "typebox";
import { choiceAnswerKey } from "../../components/multiple-choice/schema";
import { CONFIG, conceptIds, type PiConfig } from "../../shared/config";
import { err, ok, type Result } from "../../shared/result";
import { check } from "../../shared/schemas";
import type { Clock } from "../ports";
import { messageAllowsExercises } from "../tutor/trigger-message";
import type { AgentTool, GenerateJsonRequest, ModelError, RunAgentRequest, RunAgentResult, TokenUsage, ToolCallLog, TutorModel } from "../tutor/tutor-model";
import lessonsJson from "./demo-lessons.json";

export interface DemoLesson {
  readonly exercise: boolean;
  /** A file the demo agent reads with the `read` tool before showing the lesson. */
  readonly read?: string;
  /** Confirm the key with `ask_builder` first and pass the receipt (multiple-choice and quick-time). */
  readonly askBuilder?: boolean;
  readonly component: { readonly type: string; readonly concept: string; readonly fields: Record<string, unknown> };
}

export interface DemoLessons {
  readonly nothingToTeach: string;
  readonly lessons: readonly DemoLesson[];
  readonly followUps: readonly DemoLesson[];
  readonly afterPredictions: readonly DemoLesson[];
}

export const DEMO_LESSONS: DemoLessons = lessonsJson as DemoLessons;

export interface DemoTutorModelDeps {
  readonly clock: Clock;
  readonly config?: Readonly<PiConfig>;
  readonly lessons?: DemoLessons;
}

const BAD_OUTPUT: ModelError = { kind: "bad-output", retriable: false, message: "the demo model has no scripted answer for this call" };
const STOP_WORDS = new Set(["the", "and", "for", "its", "it's", "that", "this", "with", "from", "into", "only", "gets", "get", "are", "was", "has", "have"]);

type TriggerKind = "builder-activity" | "student-response" | "end-session";

// config-ok: the demo grader's word-matching heuristic, not a tunable of Pi itself
const KEYWORD_MIN_CHARS = 5;

/** The words of a template line before its placeholder, e.g. "Student's prediction:". */
function labelBefore(template: string, placeholder: string): string {
  const before = template.slice(0, template.indexOf(`{{${placeholder}}}`));
  const lines = before.split("\n");
  const sameLine = (lines.at(-1) ?? "").trim();
  return sameLine !== "" ? sameLine : (lines.at(-2) ?? "").trim();
}

/** The value written after `label` in a filled prompt: the rest of its line, or everything after it. */
function valueAfter(filled: string, label: string, toEnd: boolean): string {
  const at = filled.lastIndexOf(label);
  if (at === -1 || label === "") return "";
  const rest = filled.slice(at + label.length);
  return (toEnd ? rest : (rest.split("\n")[0] ?? "")).trim();
}

const words = (text: string, min: number) =>
  new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9']+/)
      .filter((w) => w.length >= min && !STOP_WORDS.has(w)),
  );

export class DemoTutorModel implements TutorModel {
  private readonly config: Readonly<PiConfig>;
  private readonly lessons: DemoLesson[];
  private readonly followUps: DemoLesson[];
  private readonly afters: DemoLesson[];
  private readonly nothingToTeach: string;

  constructor(private readonly deps: DemoTutorModelDeps) {
    this.config = deps.config ?? CONFIG;
    const script = deps.lessons ?? DEMO_LESSONS;
    this.lessons = [...script.lessons];
    this.followUps = [...script.followUps];
    this.afters = [...script.afterPredictions];
    this.nothingToTeach = script.nothingToTeach;
  }

  async generateJson<S extends TSchema>(schema: S, request: GenerateJsonRequest, signal: AbortSignal): Promise<Result<{ value: Static<S>; usage: TokenUsage }, ModelError>> {
    if (signal.aborted) return err({ kind: "timeout", retriable: false, message: "aborted" });
    const prompts = this.config.prompts;
    let value: unknown;
    if (request.system === prompts.checklistGradingSystem) value = this.gradeChecklist(request.user);
    else if (request.system === prompts.predictionJudgeSystem) value = this.judgePrediction(request.user);
    else if (request.system === prompts.apiKeyCheckSystem) value = { ok: true };
    const checked = check(schema, value);
    if (!checked.ok) return err(BAD_OUTPUT);
    return ok({ value: checked.value, usage: this.usage(this.config.demo.generateJsonUsd) });
  }

  async runAgent(request: RunAgentRequest, signal: AbortSignal): Promise<Result<RunAgentResult, ModelError>> {
    if (!(await pause(this.deps.clock, this.config.demo.agentDelayMs, signal))) return err({ kind: "timeout", retriable: false, message: "aborted" });
    const kind = this.triggerKind(request.message);
    const firstLine = request.message.split("\n")[0] ?? "";
    const concept = conceptIds(this.config).find((id) => new RegExp(`(^|[\\s:])${id}([\\s.(]|$)`).test(firstLine));
    const exercisesAllowed = kind !== "builder-activity" || messageAllowsExercises(request.message, this.config);
    const list = kind === "end-session" ? this.afters : kind === "student-response" ? this.followUps : this.lessons;
    const ordered = concept === undefined ? [...list] : [...list.filter((l) => l.component.concept === concept), ...list.filter((l) => l.component.concept !== concept)];

    const toolCalls: ToolCallLog[] = [];
    const call = async (name: string, params: unknown) => {
      const tool = request.tools.find((t) => t.name === name);
      const result = tool === undefined ? undefined : await runTool(tool, params, signal);
      toolCalls.push({ name, params, ok: result !== undefined && result.isError !== true, ms: 0, endedRun: result?.endsRun === true, ...(result?.details === undefined ? {} : { details: result.details }) });
      return result;
    };
    const finish = (stopReason: RunAgentResult["stopReason"], finalText = "") => ok({ stopReason, toolCalls, usage: this.usage(this.config.demo.agentRunUsd), finalText });

    const read = new Set<string>();
    for (const lesson of ordered) {
      if (lesson.exercise && !exercisesAllowed) continue;
      if (kind === "end-session" && concept !== undefined && lesson.component.concept !== concept) continue;
      const needed = (lesson.read !== undefined && !read.has(lesson.read) ? 1 : 0) + (lesson.askBuilder === true ? 1 : 0) + 1;
      if (toolCalls.length + needed > request.maxSteps) return finish("step-limit");
      if (lesson.read !== undefined && !read.has(lesson.read)) {
        read.add(lesson.read);
        await call("read", { path: lesson.read });
      }
      const fields: Record<string, unknown> = { ...lesson.component.fields };
      if (lesson.askBuilder === true) {
        const key = choiceAnswerKey(fields as unknown as Parameters<typeof choiceAnswerKey>[0]);
        const codeRef = fields.codeRef as { filePath?: string } | undefined;
        const answer = await call("ask_builder", { question: key.question, proposedKey: key.key, filePaths: codeRef?.filePath === undefined ? [] : [codeRef.filePath] });
        const receiptId = answer !== undefined && answer.isError !== true ? (JSON.parse(answer.text) as { receiptId?: string }).receiptId : undefined;
        if (receiptId !== undefined) fields.verificationReceiptId = receiptId;
      }
      const shown = await call("show_component", { type: lesson.component.type, concept: lesson.component.concept, fields });
      if (shown?.isError === true) continue;
      list.splice(list.indexOf(lesson), 1);
      if (shown?.endsRun === true) return finish("tool-ended");
    }
    return finish("no-action", this.nothingToTeach);
  }

  private triggerKind(message: string): TriggerKind {
    const starts = (template: string) => message.startsWith(template.split("{{")[0] ?? "\u0000");
    if (starts(this.config.prompts.triggerEndSession)) return "end-session";
    if (starts(this.config.prompts.triggerStudentResponse)) return "student-response";
    return "builder-activity";
  }

  /** A checklist point counts as hit when the answer uses one of its longer words. */
  private gradeChecklist(user: string): unknown {
    const template = this.config.prompts.checklistGradingUser;
    const answer = valueAfter(user, labelBefore(template, "answer"), true);
    const checklistSection = valueAfter(user.slice(0, user.lastIndexOf(labelBefore(template, "answer"))), labelBefore(template, "checklist"), true);
    const points = checklistSection
      .split("\n")
      .filter((line) => line.startsWith("- "))
      .map((line) => line.slice(2).trim());
    const said = words(answer, KEYWORD_MIN_CHARS);
    const hit = points.filter((point) => [...words(point, KEYWORD_MIN_CHARS)].some((w) => said.has(w)));
    return { hit, missed: points.filter((point) => !hit.includes(point)) };
  }

  /** Right when the prediction and the actual result share a meaning word. */
  private judgePrediction(user: string): unknown {
    const template = this.config.prompts.predictionJudgeUser;
    const prediction = words(valueAfter(user, labelBefore(template, "prediction"), false), 3);
    const actual = words(valueAfter(user, labelBefore(template, "actual"), false), 3);
    return { outcome: [...prediction].some((w) => actual.has(w)) ? "right" : "wrong" };
  }

  private usage(usd: number): TokenUsage {
    return { inputTokens: 0, outputTokens: 0, usd };
  }
}

/** The scripted thinking time; no timer at all when it is 0. False when aborted. */
export async function pause(clock: Clock, ms: number, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return false;
  return ms > 0 ? clock.sleep(ms, signal) : true;
}

/** Runs one tool like the real adapter: parameters checked, a throw is a failed call. */
async function runTool(tool: AgentTool, params: unknown, signal: AbortSignal) {
  const checked = check(tool.parameters, params);
  if (!checked.ok) return { text: CONFIG.toolMessages.invalidParameters, isError: true };
  try {
    return await tool.execute(checked.value, signal);
  } catch {
    return { text: CONFIG.toolMessages.toolFailed, isError: true };
  }
}
