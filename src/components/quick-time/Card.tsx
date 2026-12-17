/**
 * C4 quick-time card (US-20), after the mock-up's "Quick-time, clock running" card: an orange tag, a
 * countdown ring, and multiple-choice options. The countdown length comes from config. It starts
 * when the card is on screen; when it runs out with no answer the card sends `{ timedOut: true }`
 * once, which grades as a skip, never as wrong. It stands still while the window is hidden (CRD-7). Skip stops the clock, so a skip is never followed
 * by a timeout or an answer.
 */
import { useEffect, useRef, useState } from "react";
import { CONFIG } from "../../shared/config";
import type { CardProps } from "../registry/CardRegistry";
import { DisputedPill, isAnswered, PERCENT, Tag } from "../card-parts/parts";
import { ChoiceQuestionCard, sentChoice } from "../multiple-choice/Card";
import type { QuickTimeFields, QuickTimeResponse } from "./schema";

const TICK_MS = 1_000;

/** False while the window is minimized or hidden, when nobody can see the question. */
function useVisible(): boolean {
  const [visible, setVisible] = useState(() => document.visibilityState !== "hidden");
  useEffect(() => {
    const update = () => setVisible(document.visibilityState !== "hidden");
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  return visible;
}

export function QuickTimeCard({ card, respond, act }: CardProps<QuickTimeFields, QuickTimeResponse>) {
  const total = CONFIG.cadence.quickTimeCountdownSeconds;
  const answered = isAnswered(card.state) || sentChoice(card.state) !== undefined;
  const [left, setLeft] = useState(total);
  const [picked, setPicked] = useState<number | undefined>(undefined);
  const [skipped, setSkipped] = useState(false);
  const sent = useRef(false);
  const visible = useVisible();
  const running = !answered && picked === undefined && !skipped && left > 0 && visible;

  // Measured in time on screen, so a slow tick never stretches the countdown.
  const shownMs = useRef(0);
  useEffect(() => {
    if (!running) return;
    const before = shownMs.current;
    const started = Date.now();
    const measure = () => (shownMs.current = before + Date.now() - started);
    const timer = setInterval(() => setLeft(Math.max(0, total - Math.floor(measure() / TICK_MS))), TICK_MS);
    return () => {
      measure();
      clearInterval(timer);
    };
  }, [running, total]);

  useEffect(() => {
    if (left > 0 || answered || sent.current) return;
    sent.current = true;
    respond({ timedOut: true });
  }, [left, answered, respond]);

  function pick(choice: number) {
    if (sent.current) return;
    sent.current = true;
    setPicked(choice);
    respond({ choice });
  }

  function skip() {
    if (sent.current) return;
    sent.current = true;
    setSkipped(true);
    act("skip");
  }

  const share = (left / total) * PERCENT;
  return (
    <ChoiceQuestionCard
      card={card}
      act={act}
      head={
        <div className="head">
          <Tag hot>Quick-time</Tag>
          <DisputedPill state={card.state} />
          {answered ? null : (
            <div
              className="ring"
              role="timer"
              aria-label={`${left} seconds left`}
              style={{ background: `conic-gradient(var(--pi-hot) ${share}%, var(--pi-hot-track) 0)` }}
            >
              <b aria-hidden="true">{left}</b>
            </div>
          )}
        </div>
      }
      skipLabel="Skip"
      locked={left <= 0 || picked !== undefined || skipped}
      localChoice={picked}
      onPick={pick}
      onSkip={skip}
    />
  );
}
