/**
 * C4 system-design-graph card (US-15), after the mock-up's "System design graph" card: heading, the
 * diagram, a caption, Got it. Mermaid that doesn't parse shows as its text in a code block with a
 * note, and no error.
 */
import { useEffect, useState } from "react";
import type { CardProps } from "../registry/CardRegistry";
import { BigButton, CardMeta, RichText, Tag } from "../card-parts/parts";
import { CONFIG } from "../../shared/config";
import { diagramWidth, renderMermaid } from "./mermaid-render";
import type { SystemDesignGraphFields } from "./schema";

type Drawing = { readonly kind: "drawing" } | { readonly kind: "drawn"; readonly src: string; readonly width: number | undefined } | { readonly kind: "fallback" };

export function SystemDesignGraphCard({ card, act }: CardProps<SystemDesignGraphFields, never>) {
  const { title, mermaid, caption } = card.fields;
  const [drawing, setDrawing] = useState<Drawing>({ kind: "drawing" });

  useEffect(() => {
    let current = true;
    setDrawing({ kind: "drawing" });
    renderMermaid(mermaid).then(
      (result) => {
        if (!current) return;
        setDrawing(
          result.ok ? { kind: "drawn", src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(result.svg)}`, width: diagramWidth(result.svg) } : { kind: "fallback" },
        );
      },
      () => {
        if (current) setDrawing({ kind: "fallback" });
      },
    );
    return () => {
      current = false;
    };
  }, [mermaid]);

  return (
    <>
      <Tag>System design</Tag>
      <CardMeta concept={card.concept} />
      <h3>
        <RichText text={title} />
      </h3>
      {drawing.kind === "drawing" ? (
        <p className="status" role="status">
          Drawing the diagram…
        </p>
      ) : drawing.kind === "drawn" ? (
        <img
          className="diagram"
          src={drawing.src}
          alt={title}
          // Text keeps about one size from one diagram to the next: a small one isn't blown up to the card's width.
          style={drawing.width === undefined ? undefined : { maxWidth: `min(100%, ${Math.round(drawing.width * CONFIG.cards.diagramMaxScale)}px)` }}
        />
      ) : (
        <>
          <p className="note" role="note">
            Vibe Killer couldn’t draw this diagram, so here is its text.
          </p>
          <pre>{mermaid}</pre>
        </>
      )}
      {caption !== undefined ? (
        <p className="fb">
          <RichText text={caption} />
        </p>
      ) : null}
      <BigButton onClick={() => act("close")}>Got it</BigButton>
    </>
  );
}
