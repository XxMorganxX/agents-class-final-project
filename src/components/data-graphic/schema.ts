/**
 * C4 data-graphic: a bar chart, line chart or table from rows written in the component (FR-2.7,
 * US-15). Display-only. There is no URL field anywhere, so nothing can be loaded from the network,
 * and the window draws it with its own elements, so nothing runs.
 */
import { Type, type Static } from "typebox";
import { CONFIG } from "../../shared/config";
import type { ComponentTypeDefinition } from "../registry/definition";

export const DATA_GRAPHIC = "data-graphic";

const Text = Type.String({ minLength: 1 });
const Caption = Type.Optional(Text);
const maxRows = CONFIG.cards.dataGraphicMaxRows;

export const DataPoint = Type.Object({ label: Text, value: Type.Number() }, { additionalProperties: false });
export type DataPoint = Static<typeof DataPoint>;

export const ChartFields = Type.Object(
  {
    kind: Type.Union([Type.Literal("bar"), Type.Literal("line")]),
    title: Text,
    /** What the numbers count, for example "sockets". */
    valueLabel: Type.Optional(Text),
    points: Type.Array(DataPoint, { minItems: 1, maxItems: maxRows }),
    caption: Caption,
  },
  { additionalProperties: false },
);
export type ChartFields = Static<typeof ChartFields>;

const Cell = Type.Union([Type.String(), Type.Number()]);

/** A row longer than the columns is refused, so no value is dropped (DAT-2); a shorter one is padded. */
export const TableFields = Type.Refine(
  Type.Object(
    {
      kind: Type.Literal("table"),
      title: Text,
      columns: Type.Array(Text, { minItems: 2, maxItems: CONFIG.cards.dataTableMaxColumns }),
      rows: Type.Array(Type.Array(Cell, { minItems: 1, maxItems: CONFIG.cards.dataTableMaxColumns }), { minItems: 1, maxItems: maxRows }),
      caption: Caption,
    },
    { additionalProperties: false },
  ),
  (table) => table.rows.every((row) => row.length <= table.columns.length),
  () => "a row has more cells than there are columns",
);
export type TableFields = Static<typeof TableFields>;

export const DataGraphicFields = Type.Union([ChartFields, TableFields]);
export type DataGraphicFields = Static<typeof DataGraphicFields>;

export const dataGraphicDefinition: ComponentTypeDefinition<DataGraphicFields, never> = {
  type: DATA_GRAPHIC,
  fields: DataGraphicFields,
  response: null,
  isExercise: false,
  refersToCode: false,
};
