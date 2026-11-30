import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { cardView } from "../../../test/support/card-view";
import { DataGraphicCard } from "./Card";
import type { DataGraphicFields } from "./schema";

function show(fields: DataGraphicFields) {
  const act = vi.fn();
  const utils = render(<DataGraphicCard card={cardView("data-graphic", fields)} respond={vi.fn()} act={act} />);
  return { act, ...utils };
}

const bar: DataGraphicFields = {
  kind: "bar",
  title: "Sockets held per user after the test's three joins",
  valueLabel: "sockets",
  points: [
    { label: "ana", value: 1 },
    { label: "sam", value: 2 },
    { label: "lee", value: 4 },
  ],
  caption: "Sam has two tabs open and Lee has four.",
};

describe("data-graphic card (US-15)", () => {
  it("draws a bar chart from the inline rows, each bar sized against the largest", () => {
    const { container } = show(bar);
    expect(screen.getByText("Data")).toBeTruthy();
    expect(screen.getByRole("heading").textContent).toBe(bar.title);
    const widths = [...container.querySelectorAll<HTMLElement>(".bv")].map((el) => el.style.width);
    expect(widths).toEqual(["25%", "50%", "100%"]);
    expect(screen.getByText("lee")).toBeTruthy();
    expect(screen.getByText(bar.caption!)).toBeTruthy();
  });

  it("draws a line chart as an SVG with one point per row", () => {
    const { container } = show({ ...bar, kind: "line", points: [...bar.points, { label: "kim", value: -2 }] });
    const svg = container.querySelector("svg");
    expect(svg?.getAttribute("role")).toBe("img");
    expect(svg?.getAttribute("aria-label")).toContain(bar.title);
    expect(container.querySelectorAll("circle")).toHaveLength(4);
    expect(container.querySelector("polyline")?.getAttribute("points")?.split(" ")).toHaveLength(4);
    expect(screen.getByText("kim")).toBeTruthy();
  });

  it("draws a single-point line chart without dividing by zero", () => {
    const { container } = show({ ...bar, kind: "line", points: [{ label: "only", value: 5 }] });
    expect(container.querySelector("polyline")?.getAttribute("points")).not.toMatch(/NaN|Infinity/);
  });

  it("draws a table with its headings and cells, padding short rows", () => {
    const { container } = show({ kind: "table", title: "Rooms", columns: ["room", "members", "sockets"], rows: [["#general", 2, 3], ["#random"]] });
    expect([...container.querySelectorAll("th")].map((th) => th.textContent)).toEqual(["room", "members", "sockets"]);
    expect([...container.querySelectorAll("tbody tr")].map((tr) => tr.children.length)).toEqual([3, 3]);
    expect(screen.getByText("#general")).toBeTruthy();
  });

  it("right-aligns a numeric column's heading with its numbers", () => {
    const { container } = show({ kind: "table", title: "Rooms", columns: ["room", "members", "sockets"], rows: [["#general", 2, 3], ["#random", 1]] });
    expect([...container.querySelectorAll("th")].map((th) => th.className)).toEqual(["", "num-cell", ""]);
  });

  it("loads nothing and runs nothing: no images, links, scripts or frames, and model text stays text", () => {
    const { container } = show({ kind: "table", title: "<script>x()</script>", columns: ["<img src=//evil>", "b"], rows: [["<a href=//evil>x</a>", 1]] });
    expect(container.querySelector("script, img, a, iframe, object, embed")).toBeNull();
    expect(container.textContent).toContain("<img src=//evil>");
  });

  it("is display-only: Got it moves on", () => {
    const { act } = show(bar);
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    expect(act).toHaveBeenCalledWith("close");
  });
});
