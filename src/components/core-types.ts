/**
 * The main half of U4's registration: the eight core lesson component types (FR-2.7), each with its
 * grader where it has one, in FR-2.7 order. The composition root registers them in C3's
 * `ComponentRegistry` (`registerCoreComponentTypes`); the window registers the matching cards from
 * `core-cards.ts`.
 *
 * Main only: it imports the graders, so the window never imports this file (dependency rule 2).
 */
import { CONFIG, type PiConfig } from "../shared/config";
import { dataGraphicDefinition } from "./data-graphic/schema";
import { explanationDefinition } from "./explanation/schema";
import { multipleChoiceType } from "./multiple-choice/grader";
import { predictionType } from "./prediction/grader";
import { quickTimeType } from "./quick-time/grader";
import type { ComponentRegistry, MainComponentType } from "./registry/component-registry";
import { sessionSummaryDefinition } from "./session-summary/schema";
import { systemDesignGraphDefinition } from "./system-design-graph/schema";
import { writtenResponseType } from "./written-response/grader";

// The registry holds definitions of every field and response type side by side.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyComponentType = MainComponentType<any, any>;

export function coreComponentTypes(config: Readonly<PiConfig> = CONFIG): AnyComponentType[] {
  return [
    explanationDefinition,
    multipleChoiceType(),
    writtenResponseType(config),
    quickTimeType(),
    systemDesignGraphDefinition,
    dataGraphicDefinition,
    predictionType(config),
    sessionSummaryDefinition,
  ];
}

export const CORE_COMPONENT_TYPE_NAMES: readonly string[] = Object.freeze(coreComponentTypes().map((def) => def.type));

export function registerCoreComponentTypes(registry: ComponentRegistry, config: Readonly<PiConfig> = CONFIG): void {
  for (const def of coreComponentTypes(config)) registry.register(def);
}
