import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Shell } from "./Shell";

describe("Shell", () => {
  it("shows the Pi top bar and an empty card while nothing has been taught", () => {
    render(<Shell />);
    expect(screen.getByText("Pi")).toBeTruthy();
    expect(screen.getByRole("main")).toBeTruthy();
    expect(screen.getByText(/cards appear here/i)).toBeTruthy();
  });
});
