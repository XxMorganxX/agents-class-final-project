/**
 * C14 BuilderBridge contract (NFR-7.1): read-only questions to Claude Code (FR-4.5, NFR-5.5).
 *
 * Implementations: ClaudeCliBuilderBridge (`claude -p` with read-only tools; U3) and
 * FakeBuilderBridge (test/fakes). A failure returns a typed result and never throws (NFR-3.2).
 */
import type { Result } from "../../shared/result";
import type { Iso } from "../../shared/schemas";

export interface AnswerKeyCheckRequest {
  readonly question: string;
  readonly key: string;
  /** Files the Builder should read; only these are named in the prompt. */
  readonly filePaths: readonly string[];
}

export interface VerificationReceipt {
  readonly receiptId: string;
  readonly verdict: "agrees" | "disagrees";
  /** hashAnswerKey({ question, key }) at the time of the check (C10). */
  readonly answerKeyHash: string;
  readonly builderAnswer: string;
  readonly at: Iso;
}

/** `conflicting`: the reply held verdicts that differ, so it can't confirm anything (PIP-6). */
export type BridgeError = "timeout" | "cap-reached" | "cli-missing" | "not-logged-in" | "conflicting" | "failed";

export interface BuilderBridge {
  checkAnswerKey(request: AnswerKeyCheckRequest, signal: AbortSignal): Promise<Result<VerificationReceipt, BridgeError>>;
  /** Receipts last for the session so C10 can skip a second check. */
  getReceipt(receiptId: string): VerificationReceipt | undefined;
  isAvailable(): Promise<boolean>;
}
