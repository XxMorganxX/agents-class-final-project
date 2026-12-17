/**
 * C3 Component Registry, renderer half: maps a component type name to the card that draws it
 * (FR-2.2). Keyed by the same type names as the main half. An unknown type gets a plain-text
 * fallback card, so a card from a newer main process never breaks the window.
 *
 * Model text is rendered as text only (US-10): React escapes it; nothing here sets HTML.
 */
import type { ComponentType as ReactComponent } from "react";
import { CONFIG } from "../../shared/config";
import type { CardAction, CardView, ComponentType } from "../../shared/schemas";

export interface CardProps<F = unknown, R = unknown> {
  readonly card: CardView<F>;
  respond(response: R): void;
  act(action: CardAction): void;
  /**
   * Adds the actual result to a prediction card (US-21, US-29; IPC `card:addActualResult`). Optional,
   * because only the prediction card uses it; the card hides its result field without it (U4, D-31).
   */
  addActualResult?(result: { text: string }): void;
}

// Each type's card takes its own field and response types; the registry holds them side by side.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyCard = ReactComponent<CardProps<any, any>>;

export class CardRegistry {
  private readonly cards = new Map<ComponentType, AnyCard>();

  /** Throws on a duplicate type (programmer error). */
  register(type: ComponentType, Card: AnyCard): void {
    if (type.length === 0) throw new Error("A card needs a non-empty type name");
    if (this.cards.has(type)) throw new Error(`A card for "${type}" is already registered`);
    this.cards.set(type, Card);
  }

  /** The card for `type`, or the plain-text fallback card for an unknown type. */
  get(type: ComponentType): AnyCard {
    return this.cards.get(type) ?? FallbackCard;
  }

  list(): ComponentType[] {
    return [...this.cards.keys()];
  }
}

/** Shown for a card type this window doesn't know. Lets the student move on. */
export function FallbackCard({ card, act }: CardProps<unknown, never>) {
  return (
    <>
      <span className="tag">Unknown card</span>
      <p className="meta">Card type “{card.type}” isn’t available in this window.</p>
      <h3>Vibe Killer can’t show this card the usual way.</h3>
      <pre>{fieldsAsText(card.fields)}</pre>
      <button type="button" className="big" onClick={() => act("close")}>
        Next card
      </button>
    </>
  );
}

function fieldsAsText(fields: unknown): string {
  let text: string;
  try {
    text = JSON.stringify(fields, null, 2) ?? String(fields);
  } catch {
    text = "(this card's content can't be shown)";
  }
  const max = CONFIG.cards.fallbackFieldsMaxChars;
  return text.length > max ? `${text.slice(0, max)}…` : text;
}
