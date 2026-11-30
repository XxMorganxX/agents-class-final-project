/**
 * C4 written-response card ("Explain it back", US-19), after the mock-up's "Written response, after
 * grading" card: the question, the student's answer (kept on screen after sending), the verdict pill
 * with points hit and missed, the revealed answer after Show me the answer (US-25), and Drill down /
 * Show me the answer / Dispute as C9 offers them.
 */
import { useState } from "react";
import { CONFIG } from "../../shared/config";
import { check, type CardState, type Grade } from "../../shared/schemas";
import type { CardProps } from "../registry/CardRegistry";
import {
  AnsweredControls,
  BigButton,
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
} from "../card-parts/parts";
import { WrittenResponse, type WrittenResponseFields } from "./schema";

type ChecklistGrade = Extract<Grade, { kind: "checklist" }>;

const VERDICT: Record<ChecklistGrade["verdict"], { label: string; tone: string }> = {
  "got-it": { label: "Got it", tone: "solid" },
  partly: { label: "Partly", tone: "partly" },
  "not-yet": { label: "Not yet", tone: "none" },
};

function sentText(state: CardState): string | undefined {
  const checked = check(WrittenResponse, state.response);
  return checked.ok ? checked.value.text : undefined;
}

function Points({ title, points }: { readonly title: string; readonly points: readonly string[] }) {
  if (points.length === 0) return null;
  return (
    <div className="fb">
      <b>{title}</b>
      <ul className="points">
        {points.map((point, index) => (
          <li key={index}>
            <RichText text={point} />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function WrittenResponseCard({ card, respond, act }: CardProps<WrittenResponseFields, WrittenResponse>) {
  const { fields, state } = card;
  const [draft, setDraft] = useState("");
  const send = useSendOnce(state);
  const kept = sentText(state);
  const locked = isAnswered(state) || send.sent || kept !== undefined;
  const grade = state.grade?.kind === "checklist" ? state.grade : undefined;
  const verdict = grade === undefined ? undefined : VERDICT[grade.verdict];

  return (
    <>
      <div className="head">
        <Tag>Explain it back</Tag>
        <DisputedPill state={state} />
        {grade !== undefined && verdict !== undefined ? (
          <span className={`pill ${verdict.tone}`}>{`${verdict.label} · ${grade.hit.length} of ${grade.hit.length + grade.missed.length}`}</span>
        ) : null}
      </div>
      <CardMeta concept={card.concept} codeRef={fields.codeRef} />
      <h3>
        <RichText text={fields.prompt} />
      </h3>
      <CodePeek codeRef={fields.codeRef} snapshot={card.snapshot} />
      <CodeChangedNote changed={card.codeChanged} />
      {state.grade?.kind === "skipped" ? null : (
        <textarea
          className="ans"
          aria-label="Your answer"
          placeholder="Explain it in your own words"
          maxLength={CONFIG.cards.writtenAnswerMaxChars}
          readOnly={locked}
          value={locked ? (kept ?? draft) : draft}
          onChange={(event) => setDraft(event.target.value)}
        />
      )}
      <GradingStatus state={state} act={act} />
      {grade !== undefined ? (
        <>
          <Points title="You got" points={grade.hit} />
          <Points title="Still missing" points={grade.missed} />
        </>
      ) : null}
      {state.revealed !== undefined ? (
        <div className="fb">
          <b>The answer</b>
          <p>
            <RichText text={state.revealed.correctAnswer} />
          </p>
          <p>
            <RichText text={state.revealed.explanation} />
          </p>
        </div>
      ) : null}
      <SkippedNote state={state} />
      {state.phase === "answered" || state.phase === "closed" ? (
        <AnsweredControls state={state} act={act} />
      ) : !locked ? (
        <>
          <BigButton disabled={draft.trim() === ""} onClick={() => send.once(() => respond({ text: draft }))}>
            Check my answer
          </BigButton>
          <Links items={[{ label: "Not now", onClick: () => send.once(() => act("skip")) }]} />
        </>
      ) : null}
    </>
  );
}
