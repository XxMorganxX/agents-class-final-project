/**
 * The renderer half of U4's registration: one card per core lesson component type, keyed by the
 * same type names as `core-types.ts` (C3). The window's App (U6) calls `registerCoreCards` on its
 * CardRegistry. Renderer only: it imports React cards, so main never imports this file.
 */
import type { AnyCard, CardRegistry } from "./registry/CardRegistry";
import { DataGraphicCard } from "./data-graphic/Card";
import { DATA_GRAPHIC } from "./data-graphic/schema";
import { ExplanationCard } from "./explanation/Card";
import { EXPLANATION } from "./explanation/schema";
import { MultipleChoiceCard } from "./multiple-choice/Card";
import { MULTIPLE_CHOICE } from "./multiple-choice/schema";
import { PredictionCard } from "./prediction/Card";
import { PREDICTION } from "./prediction/schema";
import { QuickTimeCard } from "./quick-time/Card";
import { QUICK_TIME } from "./quick-time/schema";
import { SessionSummaryCard } from "./session-summary/Card";
import { SESSION_SUMMARY } from "./session-summary/schema";
import { SystemDesignGraphCard } from "./system-design-graph/Card";
import { SYSTEM_DESIGN_GRAPH } from "./system-design-graph/schema";
import { WrittenResponseCard } from "./written-response/Card";
import { WRITTEN_RESPONSE } from "./written-response/schema";

export const CORE_CARDS: ReadonlyArray<readonly [type: string, card: AnyCard]> = [
  [EXPLANATION, ExplanationCard],
  [MULTIPLE_CHOICE, MultipleChoiceCard],
  [WRITTEN_RESPONSE, WrittenResponseCard],
  [QUICK_TIME, QuickTimeCard],
  [SYSTEM_DESIGN_GRAPH, SystemDesignGraphCard],
  [DATA_GRAPHIC, DataGraphicCard],
  [PREDICTION, PredictionCard],
  [SESSION_SUMMARY, SessionSummaryCard],
];

export function registerCoreCards(registry: CardRegistry): void {
  for (const [type, card] of CORE_CARDS) registry.register(type, card);
}
