import { cleanup, render } from "@testing-library/react";
import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { arbCardState, arbCodeSnapshot } from "../../test/support/arbitraries";
import { cardView } from "../../test/support/card-view";
import { CORE_TYPE_ARBITRARIES } from "../../test/support/component-arbitraries";
import { registerCoreCards } from "./core-cards";
import { CORE_COMPONENT_TYPE_NAMES } from "./core-types";
import { CardRegistry, FallbackCard } from "./registry/CardRegistry";

vi.mock("./system-design-graph/mermaid-render", () => ({ renderMermaid: () => Promise.resolve({ ok: false }) }));

function filledRegistry(): CardRegistry {
  const registry = new CardRegistry();
  registerCoreCards(registry);
  return registry;
}

describe("core cards in the renderer half of the registry (U4 nearest-entry check)", () => {
  it("registers a card for each of the eight types, with the same names as the main half", () => {
    expect(filledRegistry().list()).toEqual([...CORE_COMPONENT_TYPE_NAMES]);
  });

  it("never falls back to the plain-text card for a core type", () => {
    const registry = filledRegistry();
    for (const type of CORE_COMPONENT_TYPE_NAMES) expect(registry.get(type), type).not.toBe(FallbackCard);
  });

  it.each([...CORE_COMPONENT_TYPE_NAMES])("renders any valid %s fields in any card state without throwing, as text only (property)", (type) => {
    const registry = filledRegistry();
    const Card = registry.get(type);
    const fields = CORE_TYPE_ARBITRARIES[type]!.fields;
    fc.assert(
      fc.property(fields, arbCardState, fc.option(arbCodeSnapshot, { nil: undefined }), fc.boolean(), (value, state, snapshot, codeChanged) => {
        const { container } = render(
          <Card card={cardView(type, value, { snapshot, codeChanged, state })} respond={() => {}} act={() => {}} addActualResult={() => {}} />,
        );
        expect(container.querySelector("script, iframe, object, embed, a")).toBeNull();
        // Only the summary's text is all Pi's own (numbers and config titles); other cards show random model text.
        if (type === "session-summary") expect(container.textContent).not.toMatch(/NaN|undefined|Infinity/);
        cleanup();
      }),
      { numRuns: 40 },
    );
  });
});
