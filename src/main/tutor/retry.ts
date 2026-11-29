/**
 * Brief retries before a typed failure (NFR-3.1, US-28). `policy` comes from config.retry:
 * `backoffMs[i]` is the wait before retry i+1. Only errors marked `retriable` are retried, and the
 * wait stops at once when the caller aborts. Waits run on the injected Clock, so tests use a fake one.
 */
import type { Result } from "../../shared/result";
import type { Clock } from "../ports";
import type { ModelError, RetryPolicy } from "./tutor-model";

export async function withRetries<T>(
  attempt: (attemptIndex: number) => Promise<Result<T, ModelError>>,
  policy: RetryPolicy,
  clock: Clock,
  signal: AbortSignal,
): Promise<Result<T, ModelError>> {
  let result = await attempt(0);
  for (let retry = 0; retry < policy.maxRetries && !result.ok && result.error.retriable && !signal.aborted; retry++) {
    const waited = await clock.sleep(policy.backoffMs[retry] ?? policy.backoffMs.at(-1) ?? 0, signal);
    if (!waited) break;
    result = await attempt(retry + 1);
  }
  return result;
}
