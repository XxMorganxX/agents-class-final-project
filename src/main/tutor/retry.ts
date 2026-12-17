/**
 * Brief retries before a typed failure (NFR-3.1, US-28). `policy` comes from config.retry:
 * `backoffMs[i]` is the wait before retry i+1. Only errors marked `retriable` are retried, and the
 * wait stops at once when the caller aborts. The result's usage counts every try, since each was billed (COST-2). Waits run on the injected Clock, so tests use a fake one.
 */
import type { Result } from "../../shared/result";
import type { Clock } from "../ports";
import { addUsage, type ModelError, type RetryPolicy, type TokenUsage } from "./tutor-model";

export async function withRetries<T>(
  attempt: (attemptIndex: number) => Promise<Result<T, ModelError>>,
  policy: RetryPolicy,
  clock: Clock,
  signal: AbortSignal,
): Promise<Result<T, ModelError>> {
  let result = await attempt(0);
  let spent: TokenUsage | undefined;
  for (let retry = 0; retry < policy.maxRetries && !result.ok && result.error.retriable && !signal.aborted; retry++) {
    const waited = await clock.sleep(policy.backoffMs[retry] ?? policy.backoffMs.at(-1) ?? 0, signal);
    if (!waited) break;
    if (result.error.usage !== undefined) spent = spent === undefined ? result.error.usage : addUsage(spent, result.error.usage);
    result = await attempt(retry + 1);
  }
  return spent === undefined ? result : withSpent(result, spent);
}

function withSpent<T>(result: Result<T, ModelError>, spent: TokenUsage): Result<T, ModelError> {
  if (!result.ok) return { ok: false, error: { ...result.error, usage: result.error.usage === undefined ? spent : addUsage(spent, result.error.usage) } };
  const value = result.value as T & { usage?: TokenUsage };
  return value?.usage === undefined ? result : { ok: true, value: { ...value, usage: addUsage(spent, value.usage) } };
}
