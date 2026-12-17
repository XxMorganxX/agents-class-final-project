/**
 * C4 session-summary card (US-31), after the mock-up's "Session summary" card: each concept with its
 * label pill and before-and-after results, the two-up prediction stats, and the four metrics. Built
 * by C15 from the learning record, never by the model. It is the only view of the record.
 */
import type { MasteryLabel } from "../../shared/schemas";
import type { CardProps } from "../registry/CardRegistry";
import { BigButton, conceptTitle, PERCENT, Tag } from "../card-parts/parts";
import type { PairResult, SessionSummary } from "./schema";

const LABEL: Record<MasteryLabel, { text: string; tone: string }> = {
  solid: { text: "Solid", tone: "solid" },
  shaky: { text: "Shaky", tone: "partly" },
  "not-yet-shown": { text: "Not yet shown", tone: "none" },
};

const PAIR: Record<PairResult, string> = {
  right: "right",
  wrong: "wrong",
  "no-result": "no result",
  skipped: "skipped",
  "not-asked": "not asked",
};

const SECOND_MS = 1_000;
const MINUTE_MS = 60_000; // config-ok: a unit conversion, not a tunable
const oneDecimal = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });

function duration(ms: number): string {
  return ms < MINUTE_MS ? "under 1 min" : `${Math.round(ms / MINUTE_MS)} min`;
}

function openTime(ms: number): string {
  const seconds = Math.round(ms / SECOND_MS);
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

function gainPoints(gain: number): string {
  const points = Math.round(gain * PERCENT);
  return points > 0 ? `+${points} points` : points < 0 ? `−${-points} points` : "0 points";
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

export function SessionSummaryCard({ card, act }: CardProps<SessionSummary, never>) {
  const summary = card.fields;
  const { prediction, comprehension, interruption, efficiency } = summary.metrics;
  const disputedConcepts = [...new Set(summary.disputes.map((d) => conceptTitle(d.concept)))];
  return (
    <>
      <div className="head">
        <Tag>Session summary</Tag>
        <span className="meta">{duration(summary.durationMs)}</span>
      </div>
      <h3>What you showed this session</h3>
      {summary.concepts.length === 0 ? <p className="fb">No concepts were taught this session.</p> : null}
      {summary.concepts.map((row) => (
        <div className="srow" key={row.concept}>
          <span>
            {conceptTitle(row.concept)}
            <small>{`Before: ${PAIR[row.before]} · after: ${PAIR[row.after]}`}</small>
          </span>
          <span className={`pill ${LABEL[row.label].tone}`}>{LABEL[row.label].text}</span>
        </div>
      ))}
      <div className="two">
        <div>
          <b>{`${prediction.beforeRight} of ${prediction.pairs}`}</b>
          <span>predictions right before</span>
        </div>
        <div>
          <b>{`${prediction.afterRight} of ${prediction.pairs}`}</b>
          <span>right after</span>
        </div>
      </div>
      <ul className="summary-lines">
        <li>{`${comprehension.gotItOrPartly} of ${comprehension.teachBacks} teach-backs got it or partly`}</li>
        <li>{`Cards stayed open ${openTime(interruption.medianOpenMs)} (median), ${oneDecimal.format(interruption.cardsPerTurn)} cards per Claude turn`}</li>
        <li>
          {`${summary.modelName} $${efficiency.haikuUsd.toFixed(2)}, ${plural(efficiency.builderCalls, "Builder call", "Builder calls")}, ${plural(efficiency.videos, "video", "videos")}, prediction gain ${gainPoints(efficiency.predictionGain)}`}
        </li>
        {summary.stillWeak.length > 0 ? <li>{`Still weak: ${summary.stillWeak.map(conceptTitle).join(", ")}`}</li> : null}
        {summary.disputes.length > 0 ? (
          <li>{`Disputed: ${plural(summary.disputes.length, "grade", "grades")} (${disputedConcepts.join(", ")})`}</li>
        ) : null}
      </ul>
      <p className="fb">{`${plural(summary.cardsAnswered, "card", "cards")} answered, ${interruption.skipped} skipped. Skips don’t count against you.`}</p>
      <BigButton onClick={() => act("close")}>Done</BigButton>
    </>
  );
}
