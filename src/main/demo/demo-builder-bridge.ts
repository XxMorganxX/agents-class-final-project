/**
 * The demo Builder (D-2): runs no `claude -p`. After a short scripted pause it agrees with every
 * answer key (the demo lessons' keys are right for the demo repo) and returns real receipts, so the
 * pipeline's receipt matching works as it does live. Builder calls still count toward the cap.
 */
import { CONFIG, type PiConfig } from "../../shared/config";
import { err, ok, type Result } from "../../shared/result";
import { hashAnswerKey } from "../builder-bridge/answer-key";
import type { AnswerKeyCheckRequest, BridgeError, BuilderBridge, VerificationReceipt } from "../builder-bridge/builder-bridge";
import type { BudgetLedger } from "../budget/budget-ledger";
import type { Clock } from "../ports";
import { pause } from "./demo-tutor-model";

export interface DemoBuilderBridgeDeps {
  readonly clock: Clock;
  readonly config?: Readonly<PiConfig>;
  /** When given, each check reserves a Builder call, as the real bridge does. */
  readonly budget?: BudgetLedger;
}

export class DemoBuilderBridge implements BuilderBridge {
  private readonly config: Readonly<PiConfig>;
  private readonly receipts = new Map<string, VerificationReceipt>();
  private nextId = 1;
  callCount = 0;

  constructor(private readonly deps: DemoBuilderBridgeDeps) {
    this.config = deps.config ?? CONFIG;
  }

  async checkAnswerKey(request: AnswerKeyCheckRequest, signal: AbortSignal): Promise<Result<VerificationReceipt, BridgeError>> {
    const reservation = this.deps.budget?.tryReserve("builderCalls", 1);
    if (reservation !== undefined && !reservation.ok) return err("cap-reached");
    this.callCount += 1;
    const waited = await pause(this.deps.clock, this.config.demo.builderDelayMs, signal);
    if (reservation?.ok) this.deps.budget?.settle(reservation.value, 1);
    if (!waited) return err("timeout");
    const receipt: VerificationReceipt = {
      receiptId: `demo-receipt-${this.nextId++}`,
      verdict: "agrees",
      answerKeyHash: hashAnswerKey(request),
      builderAnswer: request.key,
      at: this.deps.clock.nowIso(),
    };
    this.receipts.set(receipt.receiptId, receipt);
    return ok(receipt);
  }

  getReceipt(receiptId: string): VerificationReceipt | undefined {
    return this.receipts.get(receiptId);
  }

  async isAvailable(): Promise<boolean> {
    return true;
  }
}
