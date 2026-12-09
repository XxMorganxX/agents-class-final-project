/**
 * C4 system-design-graph: Mermaid text the window draws locally (FR-2.7, US-15). Display-only.
 * Text that doesn't parse shows as a plain code block with a note.
 */
import { Type, type Static } from "typebox";
import type { ComponentTypeDefinition } from "../registry/definition";

export const SYSTEM_DESIGN_GRAPH = "system-design-graph";

const Text = Type.String({ minLength: 1 });

export const SystemDesignGraphFields = Type.Object(
  {
    title: Text,
    mermaid: Text,
    /** One line under the diagram (the mock-up's "The violet step is the code Claude just wrote."). */
    caption: Type.Optional(Text),
  },
  { additionalProperties: false },
);
export type SystemDesignGraphFields = Static<typeof SystemDesignGraphFields>;

export const systemDesignGraphDefinition: ComponentTypeDefinition<SystemDesignGraphFields, never> = {
  type: SYSTEM_DESIGN_GRAPH,
  fields: SystemDesignGraphFields,
  response: null,
  isExercise: false,
  refersToCode: false,
};
