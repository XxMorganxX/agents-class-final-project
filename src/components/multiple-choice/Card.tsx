/**
 * C4 multiple-choice card (US-18), after the mock-up's main card and its "before answering" state:
 * tag, concept and file, question, View the code, options A to D, then right/wrong states, the
 * explanation, and the recovery and dispute links C9 offers (US-25, US-26).
 *
 * `ChoiceQuestionCard` is shared with the quick-time card, which is multiple choice with a countdown.
 */
import type { ReactNode } from "react";
import { check, type CardAction, type CardState, type CardView } from "../../shared/schemas";
import type { CardProps } from "../registry/CardRegistry";
import {
  AnsweredControls,
  CardMeta,
  CodeChangedNote,
  CodePeek,
  DisputedPill,
  GradingStatus,
  isAnswered,
  Links,
  RichText,
  SkippedNote,
  Tag,
  useSendOnce,
  type OptionMark,
  OptionRows,
} from "../card-parts/parts";
import { ChoiceResponse, OPTION_LETTERS, type MultipleChoiceFields } from "./schema";

/** The option the student sent, if the card's state carries a valid one. */
export function sentChoice(state: CardState): number | undefined {
  const checked = check(ChoiceResponse, state.response);
  return checked.ok ? checked.value.choice : undefined;
}

function optionMarks(fields: Pick<MultipleChoiceFields, "correctIndex">, state: CardState, picked: number | undefined): Map<number, OptionMark> {
  const marks = new Map<number, OptionMark>();
  const grade = state.grade?.kind === "right-wrong" ? state.grade : undefined;
  if (picked !== undefined) marks.set(picked, grade === undefined ? "picked" : grade.correct ? "right" : "wrong");
  if (state.revealed !== undefined || grade?.correct === true) marks.set(fields.correctIndex, "right");
  return marks;
}

function feedback(state: CardState): string | undefined {
  const grade = state.grade;
  if (grade?.kind !== "right-wrong") return undefined;
  if (grade.correct) return grade.explanation;
  if (state.revealed !== undefined) return state.revealed.explanation;
  return "Not quite.";
}

export interface ChoiceQuestionCardProps {
  readonly card: CardView<MultipleChoiceFields>;
  readonly act: (action: CardAction) => void;
  /** The tag row (tag pill, plus the countdown ring on quick-time). */
  readonly head: ReactNode;
  /** "Not now" (multiple choice) or "Skip" (quick-time), as in the mock-up. */
  readonly skipLabel: string;
  /** Locked by the card itself, for example when the quick-time countdown has run out. */
  readonly locked?: boolean;
  readonly onPick: (choice: number) => void;
  /** The option picked locally, before main has stored the response. */
  readonly localChoice?: number;
  /**
   * Skip, through the same once-guard as answering, so a pick after Skip (or a Skip after a pick)
   * sends nothing before main has patched the card (FR-3.5).
   */
  readonly onSkip: () => void;
}

export function ChoiceQuestionCard({ card, act, head, skipLabel, locked = false, onPick, localChoice, onSkip }: ChoiceQuestionCardProps) {
  const { fields, state } = card;
  const answered = isAnswered(state);
  const picked = sentChoice(state) ?? localChoice;
  const text = feedback(state);
  const compare = fields.architectureCompare;
  const pickedText = picked === undefined ? undefined : fields.options[picked];
  return (
    <>
      {head}
      <CardMeta concept={card.concept} codeRef={fields.codeRef} />
      <h3>
        <RichText text={fields.question} />
      </h3>
      <CodePeek codeRef={fields.codeRef} snapshot={card.snapshot} />
      <CodeChangedNote changed={card.codeChanged} />
      <OptionRows
        options={fields.options}
        letters={OPTION_LETTERS}
        marks={optionMarks(fields, state, picked)}
        disabled={answered || locked || picked !== undefined}
        onPick={onPick}
      />
      <GradingStatus state={state} act={act} />
      {compare !== undefined && answered && pickedText !== undefined ? (
        <div className="two">
          <div>
            <span>Your pick</span>
            <span className="text">{pickedText}</span>
          </div>
          <div>
            <span>Claude built</span>
            <span className="text">{compare.claudeBuilt}</span>
          </div>
        </div>
      ) : null}
      {text !== undefined ? (
        <p className="fb">
          <RichText text={text} />
        </p>
      ) : null}
      <SkippedNote state={state} />
      {state.phase === "answered" || state.phase === "closed" ? (
        <AnsweredControls state={state} act={act} />
      ) : state.phase === "open" && !locked && picked === undefined ? (
        <Links items={[{ label: skipLabel, onClick: onSkip }]} />
      ) : null}
    </>
  );
}

export function MultipleChoiceCard({ card, respond, act }: CardProps<MultipleChoiceFields, { choice: number }>) {
  const send = useSendOnce(card.state);
  return (
    <ChoiceQuestionCard
      card={card}
      act={act}
      head={
        <div className="head">
          <Tag>Multiple choice</Tag>
          <DisputedPill state={card.state} />
        </div>
      }
      skipLabel="Not now"
      locked={send.sent}
      onPick={(choice) => send.once(() => respond({ choice }))}
      onSkip={() => send.once(() => act("skip"))}
    />
  );
}
