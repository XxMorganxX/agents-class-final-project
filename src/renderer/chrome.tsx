/**
 * The window's frame (C20): top bar with the window controls, the "Pi" logo, progress segments,
 * End session and the settings button. The top bar is the drag region of the frameless window;
 * every control in it opts out (styles.css).
 */
import { useEffect, useRef, type ReactNode } from "react";
import type { PiApi, WindowControl } from "../shared/schemas";
import type { SegmentKind } from "./deck-view";

const SEGMENT_CLASS: Record<SegmentKind, string> = { done: "", current: "cur", waiting: "wait" };

export function TopBar(props: {
  readonly api: PiApi;
  /** Omitted on the setup screen. */
  readonly progress?: { readonly segments: readonly SegmentKind[]; readonly label: string };
  readonly children?: ReactNode;
}) {
  const own = props.api.window.drawsOwnControls;
  return (
    <header className={own ? "top" : "top native-controls"}>
      {own ? <WindowControls control={(action) => void props.api.window.control(action).catch(() => undefined)} /> : null}
      <span className="logo">Vibe Killer</span>
      {props.progress === undefined ? (
        <div className="segs" aria-hidden="true" />
      ) : (
        <div className="segs" role="img" aria-label={props.progress.label}>
          {props.progress.segments.map((kind, i) => (
            <i key={i} className={SEGMENT_CLASS[kind]} />
          ))}
        </div>
      )}
      {props.children}
    </header>
  );
}

/** Close, minimise and expand, drawn by the window where the OS doesn't draw them (D-73). */
export function WindowControls({ control }: { control(action: WindowControl): void }) {
  return (
    <div className="win-controls">
      <button type="button" className="win-btn close" aria-label="Close Vibe Killer" onClick={() => control("close")}>
        <svg viewBox="0 0 10 10" aria-hidden="true">
          <path d="M2 2l6 6M8 2l-6 6" />
        </svg>
      </button>
      <button type="button" className="win-btn" aria-label="Minimise" onClick={() => control("minimize")}>
        <svg viewBox="0 0 10 10" aria-hidden="true">
          <path d="M2 5h6" />
        </svg>
      </button>
      <button type="button" className="win-btn" aria-label="Expand" onClick={() => control("toggle-maximize")}>
        <svg viewBox="0 0 10 10" aria-hidden="true">
          <path d="M2.5 2.5h5v5h-5z" />
        </svg>
      </button>
    </div>
  );
}

export function SettingsButton({ onClick }: { onClick(): void }) {
  return (
    <button type="button" className="icon-btn" aria-label="Settings" onClick={onClick}>
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M3.5 6h13M3.5 14h13" />
        <circle cx="7.5" cy="6" r="2" className="knob" />
        <circle cx="12.5" cy="14" r="2" className="knob" />
      </svg>
    </button>
  );
}

/** A panel that slides up over the card: the drawer and the settings. */
export function Sheet(props: { readonly title: string; onClose(): void; readonly children: ReactNode; readonly headerExtra?: ReactNode }) {
  const { onClose } = props;
  const startedInside = useRef(false);
  // A modal panel closes with Escape, as keyboard users expect of a dialog.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      className="sheet-backdrop"
      // A drag that starts in the panel, such as selecting text, also ends in a click out here (WIN-8).
      onMouseDown={(event) => (startedInside.current = event.target !== event.currentTarget)}
      onClick={() => (startedInside.current ? undefined : onClose())}
    >
      <section className="sheet" role="dialog" aria-modal="true" aria-label={props.title} onClick={(event) => event.stopPropagation()}>
        <div className="sheet-head">
          {props.headerExtra ?? <h2>{props.title}</h2>}
          <button type="button" className="lnk" onClick={props.onClose}>
            Close
          </button>
        </div>
        <div className="sheet-body">{props.children}</div>
      </section>
    </div>
  );
}
