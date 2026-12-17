/**
 * C4 prediction card (US-21, US-29), after the mock-up's "Prediction, before the test runs" card:
 * number tiles (or A-D rows, or a short text box), Lock in, and then the actual result beside the
 * prediction once it is in. The result comes from a test Claude already ran, or from the student
 * through the card's result field. Pi never runs code.
 */
import { useId, useState } from "react";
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
  OptionRows,
  RichText,
  SkippedNote,
  Tag,
  useSendOnce,
  type OptionMark,
} from "../card-parts/parts";
import { OPTION_LETTERS } from "../multiple-choice/schema";
import { PredictionResponse, predictionText, type PredictionFields } from "./schema";

type PredictionGrade = Extract<Grade, { kind: "prediction" }>;

const OUTCOME: Record<PredictionGrade["outcome"], { label: string; tone: string }> = {
  right: { label: "Right", tone: "solid" },
  wrong: { label: "Not this time", tone: "partly" },
  "no-result": { label: "No result", tone: "none" },
};

const HINT = {
  before: "Vibe Killer shows the real result when Claude’s test finishes, then asks again at the end of the session.",
  after: "Run it yourself and add what happened, or Vibe Killer uses a test Claude already ran.",
} as const;

function sentPrediction(state: CardState): PredictionResponse | undefined {
  const checked = check(PredictionResponse, state.response);
  return checked.ok ? checked.value : undefined;
}

/** `text` lives in the card: this field goes away while a test run is judged, and what was typed must not (CRD-6). */
function ActualResultField({ state, text, setText, add }: { readonly state: CardState; readonly text: string; setText(text: string): void; add(result: { text: string }): void }) {
  const send = useSendOnce(state);
  const id = useId();
  return (
    <>
      <label className="field-label" htmlFor={id}>
        What actually happened?
      </label>
      <textarea
        id={id}
        className="ans"
        maxLength={CONFIG.cards.actualResultMaxChars}
        value={text}
        readOnly={send.sent}
        onChange={(event) => setText(event.target.value)}
      />
      <BigButton disabled={text.trim() === "" || send.sent} onClick={() => send.once(() => add({ text }))}>
        Add the result
      </BigButton>
    </>
  );
}

export function PredictionCard({ card, respond, act, addActualResult }: CardProps<PredictionFields, PredictionResponse>) {
  const { fields, state } = card;
  const options = fields.options;
  const tiles = options !== undefined && options.every((option) => option.trim().length <= CONFIG.cards.predictionTileMaxChars);
  const sent = sentPrediction(state);
  const send = useSendOnce(state);
  const [selected, setSelected] = useState<number | undefined>(undefined);
  const [draft, setDraft] = useState("");
  const [resultDraft, setResultDraft] = useState("");
  const locked = isAnswered(state) || send.sent || sent !== undefined;
  const chosen = sent !== undefined ? ("choice" in sent ? sent.choice : undefined) : selected;
  const grade = state.grade?.kind === "prediction" ? state.grade : undefined;
  const outcome = grade === undefined ? undefined : OUTCOME[grade.outcome];
  const skipped = state.grade?.kind === "skipped";
  const actual = state.actualResult;
  const predicted = sent === undefined ? undefined : predictionText(fields, sent);
  const waitingForResult = actual === undefined && !skipped && addActualResult !== undefined && state.phase !== "grading";

  const lockLabel =
    options === undefined ? "Lock in" : chosen === undefined ? "Lock in" : `Lock in ${tiles ? (options[chosen] ?? "") : (OPTION_LETTERS[chosen] ?? "")}`;
  const canLock = options === undefined ? draft.trim() !== "" : chosen !== undefined;
  const lockIn = () =>
    send.once(() => {
      if (options === undefined) respond({ text: draft });
      else if (chosen !== undefined) respond({ choice: chosen });
    });

  const marks = new Map<number, OptionMark>();
  if (chosen !== undefined) marks.set(chosen, "picked");

  return (
    <>
      <div className="head">
        <Tag>{`Prediction · ${fields.phase}`}</Tag>
        <DisputedPill state={state} />
        {outcome !== undefined ? <span className={`pill ${outcome.tone}`}>{outcome.label}</span> : null}
      </div>
      <CardMeta concept={card.concept} codeRef={fields.codeRef} />
      <h3>
        <RichText text={fields.situation} />
      </h3>
      <CodePeek codeRef={fields.codeRef} snapshot={card.snapshot} />
      <CodeChangedNote changed={card.codeChanged} />

      {actual !== undefined ? (
        <div className="two">
          <div>
            <span>You predicted</span>
            <span className="text">{predicted ?? "Nothing locked in"}</span>
          </div>
          <div>
            <span>What happened</span>
            <span className="text">{actual.text}</span>
            <span>{actual.source === "builder-test-run" ? "From Claude’s test run" : "You entered this"}</span>
          </div>
        </div>
      ) : skipped ? null : options !== undefined && tiles ? (
        <div className="nums" role="group" aria-label="Options">
          {options.map((option, index) => (
            <button
              key={index}
              type="button"
              className={index === chosen ? "num sel" : "num"}
              aria-pressed={index === chosen}
              disabled={locked}
              onClick={() => setSelected(index)}
            >
              {option}
            </button>
          ))}
        </div>
      ) : options !== undefined ? (
        <OptionRows options={options} letters={OPTION_LETTERS} marks={marks} disabled={locked} onPick={setSelected} />
      ) : (
        <textarea
          className="ans"
          aria-label="Your prediction"
          placeholder="What do you think will happen?"
          maxLength={CONFIG.cards.predictionTextMaxChars}
          readOnly={locked}
          value={locked && sent !== undefined && "text" in sent ? sent.text : draft}
          onChange={(event) => setDraft(event.target.value)}
        />
      )}

      <GradingStatus state={state} act={act} />
      <SkippedNote state={state} />

      {!locked ? (
        <>
          <p className="fb">{HINT[fields.phase]}</p>
          <BigButton disabled={!canLock} onClick={lockIn}>
            {lockLabel}
          </BigButton>
          <Links items={[{ label: "Not now", onClick: () => send.once(() => act("skip")) }]} />
        </>
      ) : (
        <>
          {waitingForResult ? <ActualResultField state={state} text={resultDraft} setText={setResultDraft} add={addActualResult} /> : null}
          {state.phase === "answered" || state.phase === "closed" ? <AnsweredControls state={state} act={act} linksOnly={waitingForResult} /> : null}
        </>
      )}
    </>
  );
}
