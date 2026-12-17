/**
 * BudgetedTutorModel (C12, analysis 9, US-27): wraps any TutorModel so no call skips the Haiku cap.
 *
 * FD rule 7: before each call it reserves a fixed amount from config (`budget.reserveUsd.agentRun`
 * or `.generateJson`); after a success it settles the reservation to the call's actual `usage.usd`;
 * after a failure it settles to what the failure reports it spent (`ModelError.usage`, U3
 * verification: a run that times out after three turns was still billed), or releases it when
 * nothing was spent. A refused reservation returns `cap-reached` without calling the
 * model, and the ledger announces the cap once. Never throws.
 *
 * The ledger records an actual cost above its reservation (it was spent) and then counts the cap as
 * reached. The reservations are sized well above a typical Haiku call, so in practice the cap holds.
 */
import type { Static, TSchema } from "typebox";
import { CONFIG, type PiConfig } from "../../shared/config";
import { err, type Result } from "../../shared/result";
import type { BudgetLedger } from "../budget/budget-ledger";
import type { GenerateJsonRequest, ModelError, RunAgentRequest, RunAgentResult, TokenUsage, TutorModel } from "./tutor-model";

const CAP_REACHED: ModelError = { kind: "cap-reached", retriable: false, message: "The session's Haiku cap is reached." };
const NOT_SENT: ModelError = { kind: "timeout", retriable: false, message: "stopped before the call was sent" };

export class BudgetedTutorModel implements TutorModel {
  private readonly config: Readonly<PiConfig>;

  constructor(
    private readonly inner: TutorModel,
    private readonly budget: BudgetLedger,
    config?: Readonly<PiConfig>,
  ) {
    this.config = config ?? CONFIG;
  }

  generateJson<S extends TSchema>(schema: S, request: GenerateJsonRequest, signal: AbortSignal): Promise<Result<{ value: Static<S>; usage: TokenUsage }, ModelError>> {
    return this.spend(this.config.budget.reserveUsd.generateJson, signal, () => this.inner.generateJson(schema, request, signal));
  }

  runAgent(request: RunAgentRequest, signal: AbortSignal): Promise<Result<RunAgentResult, ModelError>> {
    return this.spend(this.config.budget.reserveUsd.agentRun, signal, () => this.inner.runAgent(request, signal));
  }

  private async spend<T extends { usage: TokenUsage }>(reserveUsd: number, signal: AbortSignal, call: () => Promise<Result<T, ModelError>>): Promise<Result<T, ModelError>> {
    if (signal.aborted) return err(NOT_SENT);
    const reservation = this.budget.tryReserve("haikuUsd", reserveUsd);
    if (!reservation.ok) return err(CAP_REACHED);
    let result: Result<T, ModelError>;
    try {
      result = await call();
    } catch (cause) {
      this.budget.release(reservation.value);
      return err({ kind: "server", retriable: false, message: cause instanceof Error ? cause.message : String(cause) });
    }
    if (result.ok) this.budget.settle(reservation.value, result.value.usage.usd);
    else if (result.error.usage !== undefined && result.error.kind === "timeout") {
      // Stopped partway: the provider hadn't reported the whole cost yet, so the estimate is the least it cost (COST-1).
      this.budget.settle(reservation.value, Math.max(result.error.usage.usd, reserveUsd));
    } else if (result.error.usage !== undefined && result.error.usage.usd > 0) this.budget.settle(reservation.value, result.error.usage.usd);
    else this.budget.release(reservation.value);
    return result;
  }
}
