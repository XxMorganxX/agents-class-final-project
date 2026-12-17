/**
 * Shared parts of the lesson cards (U4), drawn after the Focus deck mock-up: tag pill, meta line,
 * code peek, A-D option rows, the big dark button and the link row, notes and pills.
 *
 * Renderer only (D-29). Everything here renders text as text: React escapes it, and nothing sets
 * HTML (US-10). Backtick spans in model text become <code> elements, still as text.
 */
import { useRef, useState, type ReactNode } from "react";
import { CONFIG } from "../../shared/config";
import type { CardAction, CardState, CodeRef, CodeSnapshot } from "../../shared/schemas";
import "./cards.css";

export function conceptTitle(id: string): string {
  return CONFIG.concepts.find((concept) => concept.id === id)?.title ?? id;
}

export function lineRange(ref: Pick<CodeRef, "startLine" | "endLine">): string {
  return ref.endLine > ref.startLine ? `lines ${ref.startLine}–${ref.endLine}` : `line ${ref.startLine}`;
}

/** Model text with `backtick` spans drawn in the code font. Plain text either way. */
export function RichText({ text }: { readonly text: string }) {
  const parts = text.split("`");
  // An unmatched backtick leaves an odd count of parts; the last stray part stays plain text.
  const closed = parts.length % 2 === 1 ? parts.length : parts.length - 1;
  return (
    <>
      {parts.map((part, index) =>
        index % 2 === 1 && index < closed ? <code key={index}>{part}</code> : <span key={index}>{index >= closed ? `\`${part}` : part}</span>,
      )}
    </>
  );
}

export function Tag({ children, hot = false }: { readonly children: ReactNode; readonly hot?: boolean }) {
  return <span className={hot ? "tag hot" : "tag"}>{children}</span>;
}

export function Meta({ parts }: { readonly parts: readonly string[] }) {
  return (
    <div className="meta">
      {parts.flatMap((part, index) => [
        ...(index > 0 ? [<span key={`dot-${index}`} aria-hidden="true">·</span>] : []),
        <span key={index}>{part}</span>,
      ])}
    </div>
  );
}

export function CardMeta({ concept, codeRef }: { readonly concept: string; readonly codeRef?: CodeRef }) {
  return <Meta parts={codeRef === undefined ? [conceptTitle(concept)] : [conceptTitle(concept), codeRef.filePath]} />;
}

/** "View the code, lines 12–18": shows the snippet stored when the card was made (US-23). */
export function CodePeek({ codeRef, snapshot }: { readonly codeRef: CodeRef; readonly snapshot?: CodeSnapshot }) {
  const [open, setOpen] = useState(false);
  const ref = snapshot ?? codeRef;
  if (snapshot === undefined) {
    return <span className="code-caption">{`${codeRef.filePath}, ${lineRange(codeRef)}`}</span>;
  }
  return (
    <>
      <button type="button" className="peek" aria-expanded={open} onClick={() => setOpen((was) => !was)}>
        {open ? "Hide the code" : `View the code, ${lineRange(ref)}`}
      </button>
      {open ? <pre aria-label={`${ref.filePath}, ${lineRange(ref)}`}>{snapshot.snippet}</pre> : null}
    </>
  );
}

/** FR-3.6, US-14, US-23: the card stays as it was, and says so. */
export function CodeChangedNote({ changed }: { readonly changed: boolean }) {
  if (!changed) return null;
  return (
    <p className="note" role="note">
      The code has changed since this card was made. It shows the code as it was then, and grading uses that code.
    </p>
  );
}

export type OptionMark = "picked" | "right" | "wrong";

const MARK_LABEL: Record<OptionMark, string | undefined> = { picked: undefined, right: "Correct", wrong: "Your answer" };

export function OptionRows(props: {
  readonly options: readonly string[];
  readonly letters: readonly string[];
  readonly marks: ReadonlyMap<number, OptionMark>;
  readonly disabled: boolean;
  onPick(index: number): void;
}) {
  return (
    <div className="opts" role="group" aria-label="Options">
      {props.options.map((option, index) => {
        const mark = props.marks.get(index);
        const label = mark === undefined ? undefined : MARK_LABEL[mark];
        return (
          <button
            key={index}
            type="button"
            className={mark === undefined ? "opt" : `opt ${mark}`}
            disabled={props.disabled}
            aria-pressed={mark !== undefined && mark !== "right" ? true : undefined}
            onClick={() => props.onPick(index)}
          >
            <b>{props.letters[index]}</b>
            <span>
              <RichText text={option} />
            </span>
            {label !== undefined ? <em>{label}</em> : null}
          </button>
        );
      })}
    </div>
  );
}

export function BigButton({ children, onClick, disabled = false }: { readonly children: ReactNode; onClick(): void; readonly disabled?: boolean }) {
  return (
    <button type="button" className="big" disabled={disabled} onClick={onClick}>
      {children}
    </button>
  );
}

export interface LinkItem {
  readonly label: string;
  onClick(): void;
}

export function Links({ items }: { readonly items: readonly LinkItem[] }) {
  if (items.length === 0) return null;
  return (
    <div className="links">
      {items.map((item) => (
        <button key={item.label} type="button" className="lnk" onClick={item.onClick}>
          {item.label}
        </button>
      ))}
    </div>
  );
}

export const ACTION_LABEL: Readonly<Record<CardAction, string>> = {
  skip: "Not now",
  dispute: "Dispute grade",
  "show-answer": "Show me the answer",
  "drill-down": "Drill down",
  "accept-video": "Watch a video",
  close: "Next card",
};

/**
 * Controls once a card is answered. C9 decides what is offered (`state.offeredActions`): Show me
 * the answer and Drill down after a wrong answer or "not yet" (US-25), Dispute on a graded card
 * (US-26). Drill down, while offered and the answer isn't revealed, is the big button (as in the
 * mock-up's written-response card); otherwise the big button moves on.
 */
export function AnsweredControls({ state, act, linksOnly = false }: { readonly state: CardState; act(action: CardAction): void; readonly linksOnly?: boolean }) {
  const offered = (action: CardAction) => state.offeredActions.includes(action);
  const primary: CardAction = offered("drill-down") && state.revealed === undefined ? "drill-down" : "close";
  const links: CardAction[] = [];
  if (offered("show-answer") && state.revealed === undefined) links.push("show-answer");
  if (offered("drill-down") && primary !== "drill-down") links.push("drill-down");
  if (offered("dispute") && !state.disputed && state.grade !== undefined && state.grade.kind !== "skipped") links.push("dispute");
  if (primary !== "close") links.push("close");
  // The card already has its own big button (a prediction's "Add the result"): one per card, as in
  // the mock-up, so everything else is a link.
  if (linksOnly) links.unshift(primary);
  return (
    <>
      {linksOnly ? null : <BigButton onClick={() => act(primary)}>{ACTION_LABEL[primary]}</BigButton>}
      <Links items={links.map((action) => ({ label: ACTION_LABEL[action], onClick: () => act(action) }))} />
    </>
  );
}

/**
 * "Checking your answer", or the US-19 notice that grading will retry with the answer kept. While
 * it retries the student can move on: the grade lands on the card in the drawer.
 */
export function GradingStatus({ state, act }: { readonly state: CardState; act?(action: CardAction): void }) {
  if (state.notice === "grading-will-retry") {
    return (
      <>
        <p className="note" role="status">
          Vibe Killer couldn’t grade this yet. Your answer is saved, and grading will retry.
        </p>
        {act !== undefined && state.phase === "grading" ? <BigButton onClick={() => act("close")}>{ACTION_LABEL.close}</BigButton> : null}
      </>
    );
  }
  if (state.phase === "grading") {
    return (
      <p className="status" role="status">
        Checking your answer…
      </p>
    );
  }
  return null;
}

export function DisputedPill({ state }: { readonly state: CardState }) {
  return state.disputed ? <span className="pill none">Grade disputed</span> : null;
}

/** A skip, by the student or by the quick-time countdown, never counts against them (FR-3.5). */
export function SkippedNote({ state }: { readonly state: CardState }) {
  if (state.grade?.kind !== "skipped") return null;
  return (
    <p className="fb">
      {state.grade.reason === "timeout" ? "Time’s up. That counts as skipped, not wrong." : "Skipped. That doesn’t count against you."}
    </p>
  );
}

/** True once the card has a response or a grade: answer controls are locked. */
export function isAnswered(state: CardState): boolean {
  return state.phase !== "open" || state.grade !== undefined;
}

/**
 * Sends a response at most once per card state (US-18: a second quick response isn't sent). The
 * guard resets when main patches the card's state, for example after a grading retry.
 */
export function useSendOnce(state: CardState): { readonly sent: boolean; once(send: () => void): void } {
  const sentFor = useRef<CardState | null>(null);
  const [, rerender] = useState(0);
  return {
    sent: sentFor.current === state,
    once(send) {
      if (sentFor.current === state) return;
      sentFor.current = state;
      rerender((n) => n + 1);
      send();
    },
  };
}

/** Percent scale for bar widths and the countdown ring. */
export const PERCENT = 100; // config-ok: a percent scale, not a tunable
