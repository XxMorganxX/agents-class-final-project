/**
 * C4 data-graphic card (US-15), after the mock-up's "Data graphic (bar)" card. Draws a bar chart,
 * a line chart (inline SVG) or a table from the rows in the component, with the window's own
 * elements: nothing is loaded and nothing runs.
 */
import type { CardProps } from "../registry/CardRegistry";
import { BigButton, CardMeta, PERCENT, RichText, Tag } from "../card-parts/parts";
import type { ChartFields, DataGraphicFields, TableFields } from "./schema";

const numberFormat = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });
const formatValue = (value: number) => numberFormat.format(value);

function BarChart({ fields }: { readonly fields: ChartFields }) {
  const largest = Math.max(0, ...fields.points.map((point) => point.value));
  return (
    <div className="bars" role="img" aria-label={describe(fields)}>
      {fields.points.map((point, index) => {
        const share = largest > 0 && point.value > 0 ? (point.value / largest) * PERCENT : 0;
        return (
          <div key={index} style={{ display: "contents" }}>
            <span>{point.label}</span>
            <div>
              <div className="bv" style={{ width: `${Number(share.toFixed(1))}%` }} />
            </div>
            <b>{formatValue(point.value)}</b>
          </div>
        );
      })}
    </div>
  );
}

// The line chart's drawing box, in SVG user units; it scales to the card's width.
const WIDTH = 320; // config-ok: SVG drawing units, not a tunable
const HEIGHT = 160; // config-ok: SVG drawing units, not a tunable
const PAD_X = 24; // config-ok: SVG drawing units, not a tunable
const PAD_TOP = 22; // config-ok: SVG drawing units, not a tunable
const PAD_BOTTOM = 26; // config-ok: SVG drawing units, not a tunable
const POINT_RADIUS = 4; // config-ok: SVG drawing units, not a tunable
const LABEL_BASELINE = 8; // config-ok: SVG drawing units, not a tunable
const VALUE_GAP = 9; // config-ok: SVG drawing units, not a tunable

const LABEL_CHAR = 6; // config-ok: about one 11 px letter in SVG units, not a tunable
const LABEL_GAP = 6; // config-ok: SVG drawing units, not a tunable
const LABEL_ROW = 14; // config-ok: SVG drawing units, not a tunable

/**
 * DAT-3: where each label under the line goes. A label that would run into the one before it moves down a
 * row, and one wider than the chart is cut (the chart's spoken text has it whole). Pure.
 */
export function placeLabels(labels: readonly string[], x: (index: number) => number): { readonly text: string; readonly x: number; readonly row: number }[] {
  const rowEnds: number[] = [];
  const most = Math.floor(WIDTH / LABEL_CHAR);
  return labels.map((label, index) => {
    const text = label.length > most ? `${label.slice(0, most - 1)}…` : label;
    const half = (text.length * LABEL_CHAR) / 2;
    const centre = Math.min(Math.max(x(index), half), WIDTH - half);
    let row = rowEnds.findIndex((end) => centre - half >= end + LABEL_GAP);
    if (row === -1) row = rowEnds.length;
    rowEnds[row] = centre + half;
    return { text, x: centre, row };
  });
}

function LineChart({ fields }: { readonly fields: ChartFields }) {
  const values = fields.points.map((point) => point.value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const plotHeight = HEIGHT - PAD_TOP - PAD_BOTTOM;
  const count = fields.points.length;
  const x = (index: number) => (count === 1 ? WIDTH / 2 : PAD_X + (index * (WIDTH - 2 * PAD_X)) / (count - 1));
  const y = (value: number) => (high === low ? PAD_TOP + plotHeight / 2 : PAD_TOP + ((high - value) / (high - low)) * plotHeight);
  const points = fields.points.map((point, index) => `${x(index).toFixed(1)},${y(point.value).toFixed(1)}`).join(" ");
  const baseline = HEIGHT - PAD_BOTTOM;
  const labels = placeLabels(fields.points.map((point) => point.label), x);
  const height = HEIGHT + Math.max(0, ...labels.map((label) => label.row)) * LABEL_ROW;
  return (
    <svg className="line-chart" viewBox={`0 0 ${WIDTH} ${height}`} role="img" aria-label={describe(fields)}>
      <line className="axis" x1={PAD_X / 2} y1={baseline} x2={WIDTH - PAD_X / 2} y2={baseline} />
      <polyline points={points} />
      {fields.points.map((point, index) => (
        <g key={index}>
          <circle cx={x(index)} cy={y(point.value)} r={POINT_RADIUS} />
          <text className="value" x={x(index)} y={y(point.value) - VALUE_GAP} textAnchor="middle">
            {formatValue(point.value)}
          </text>
          <text x={labels[index]?.x} y={HEIGHT - LABEL_BASELINE + (labels[index]?.row ?? 0) * LABEL_ROW} textAnchor="middle">
            {labels[index]?.text}
          </text>
        </g>
      ))}
    </svg>
  );
}

function DataTable({ fields }: { readonly fields: TableFields }) {
  // A column is numeric when every row has a number in it; its heading lines up with the numbers.
  const numeric = fields.columns.map((_, column) => fields.rows.length > 0 && fields.rows.every((row) => typeof row[column] === "number"));
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            {fields.columns.map((column, index) => (
              <th key={index} scope="col" className={numeric[index] === true ? "num-cell" : ""}>
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {fields.rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {fields.columns.map((_, columnIndex) => {
                const cell = row[columnIndex];
                return (
                  <td key={columnIndex} className={typeof cell === "number" ? "num-cell" : undefined}>
                    {cell === undefined ? "" : typeof cell === "number" ? formatValue(cell) : cell}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function describe(fields: ChartFields): string {
  const unit = fields.valueLabel === undefined ? "" : ` ${fields.valueLabel}`;
  return `${fields.title}: ${fields.points.map((point) => `${point.label} ${formatValue(point.value)}${unit}`).join(", ")}`;
}

export function DataGraphicCard({ card, act }: CardProps<DataGraphicFields, never>) {
  const fields = card.fields;
  return (
    <>
      <Tag>Data</Tag>
      <CardMeta concept={card.concept} />
      <h3>
        <RichText text={fields.title} />
      </h3>
      {fields.kind === "table" ? <DataTable fields={fields} /> : fields.kind === "line" ? <LineChart fields={fields} /> : <BarChart fields={fields} />}
      {fields.caption !== undefined ? (
        <p className="fb">
          <RichText text={fields.caption} />
        </p>
      ) : null}
      <BigButton onClick={() => act("close")}>Got it</BigButton>
    </>
  );
}
