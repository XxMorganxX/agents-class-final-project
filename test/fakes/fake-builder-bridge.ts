import { createHash } from "node:crypto";
import { err, ok, type Result } from "../../src/shared/result";
import type { Clock } from "../../src/main/ports";
import type {
  AnswerKeyCheckRequest,
  BridgeError,
  BuilderBridge,
  VerificationReceipt,
} from "../../src/main/builder-bridge/builder-bridge";
import { FakeClock } from "./fake-clock";

export type FakeVerdict = { verdict: "agrees" | "disagrees"; builderAnswer?: string } | { error: BridgeError };

export interface FakeBuilderBridgeOptions {
  /** One entry per checkAnswerKey call, in order, or a function of the request. */
  verdicts?: FakeVerdict[] | ((request: AnswerKeyCheckRequest) => FakeVerdict);
  available?: boolean;
  /** Pass U3's hashAnswerKey so receipts match what the pipeline computes. */
  hashAnswerKey?: (answerKey: { question: string; key: string }) => string;
  clock?: Clock;
}

function defaultHash({ question, key }: { question: string; key: string }): string {
  return createHash("sha256").update(question).update("\u0000").update(key).digest("hex");
}

/** A BuilderBridge that runs no `claude -p`. It returns scripted verdicts as real receipts. */
export class FakeBuilderBridge implements BuilderBridge {
  readonly calls: AnswerKeyCheckRequest[] = [];
  private readonly receipts = new Map<string, VerificationReceipt>();
  private readonly verdicts: FakeVerdict[] | ((request: AnswerKeyCheckRequest) => FakeVerdict);
  private readonly hash: (answerKey: { question: string; key: string }) => string;
  private readonly clock: Clock;
  private readonly available: boolean;
  private nextId = 1;

  constructor(options: FakeBuilderBridgeOptions = {}) {
    this.verdicts = typeof options.verdicts === "function" ? options.verdicts : [...(options.verdicts ?? [])];
    this.hash = options.hashAnswerKey ?? defaultHash;
    this.clock = options.clock ?? new FakeClock();
    this.available = options.available ?? true;
  }

  async checkAnswerKey(request: AnswerKeyCheckRequest, signal: AbortSignal): Promise<Result<VerificationReceipt, BridgeError>> {
    this.calls.push(request);
    if (signal.aborted) return err("timeout");
    const step = typeof this.verdicts === "function" ? this.verdicts(request) : this.verdicts.shift();
    if (step === undefined) throw new Error("FakeBuilderBridge: the verdict script ran out (the test expected fewer calls)");
    if ("error" in step) return err(step.error);
    const receipt: VerificationReceipt = {
      receiptId: `receipt-${this.nextId++}`,
      verdict: step.verdict,
      answerKeyHash: this.hash({ question: request.question, key: request.key }),
      builderAnswer: step.builderAnswer ?? request.key,
      at: this.clock.nowIso(),
    };
    this.receipts.set(receipt.receiptId, receipt);
    return ok(receipt);
  }

  getReceipt(receiptId: string): VerificationReceipt | undefined {
    return this.receipts.get(receiptId);
  }

  async isAvailable(): Promise<boolean> {
    return this.available;
  }
}
