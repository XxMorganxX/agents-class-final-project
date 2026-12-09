/**
 * Answer-key receipts (component-methods.md C10 "pure"; analysis 5, Q9 C).
 *
 * A receipt from the Builder covers a card only when the Builder agreed and the receipt's hash
 * matches the card's final question and key. Both the Builder Bridge (C14), which writes receipts,
 * and the Card Pipeline (C10), which checks them, use these functions. They live here, beside the
 * bridge contract, so C14 never imports C10 (dependency rule 6).
 *
 * The agent re-types a question in `ask_builder` and then again in `show_component`, so text is
 * normalised before hashing: trimmed, spacing collapsed, lower-cased. Any other change breaks
 * coverage, and the card is checked again.
 */
import { createHash } from "node:crypto";
import type { VerificationReceipt } from "./builder-bridge";

export interface AnswerKeyText {
  readonly question: string;
  readonly key: string;
}

/** Pure. */
export function normalizeAnswerText(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

/** Pure: SHA-256 of the normalised question and key, kept apart by a separator neither can contain after normalising. */
export function hashAnswerKey(answerKey: AnswerKeyText): string {
  return createHash("sha256")
    .update(JSON.stringify([normalizeAnswerText(answerKey.question), normalizeAnswerText(answerKey.key)]))
    .digest("hex");
}

/** Pure: the Builder agreed with exactly this question and key. A "disagrees" receipt never covers. */
export function receiptCovers(receipt: VerificationReceipt, answerKey: AnswerKeyText): boolean {
  return receipt.verdict === "agrees" && receipt.answerKeyHash === hashAnswerKey(answerKey);
}

/**
 * Pure: the key of a question for "already asked or skipped" (FD rule 2): the hash of its normalised
 * text with an empty key. U5's `question-asked` learning events store it, and C11 refuses a repeat.
 */
export function questionKeyOf(question: string): string {
  return hashAnswerKey({ question, key: "" });
}
