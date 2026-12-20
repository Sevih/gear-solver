import { describe, expect, it } from "vitest";
import { EDGE_PADDING, placePopover } from "../src/design/popoverPlace.js";

const at = (top: number, left: number, size = 16) => ({ top, bottom: top + size, left, width: size });
const view = { width: 1280, height: 720 };
const pop = { width: 360, height: 150 };

describe("placePopover", () => {
  it("opens above when there is room", () => {
    expect(placePopover(at(400, 600), pop, view, 8)).toEqual({ top: 400 - 8 - 150, left: 608 - 180 });
  });

  it("opens below a trigger against the top of the window (the team banner)", () => {
    expect(placePopover(at(50, 600), pop, view, 8)).toEqual({ top: 66 + 8, left: 428 });
  });

  it("stays whole at the side edges", () => {
    expect(placePopover(at(400, 4), pop, view, 8).left).toBe(EDGE_PADDING);
    expect(placePopover(at(400, 1260), pop, view, 8).left).toBe(1280 - EDGE_PADDING - 360);
  });

  it("fits on neither side of a small window: the roomier side, inside the window", () => {
    const small = { width: 500, height: 200 };
    const p = placePopover(at(90, 100), pop, small, 8);
    expect(p.top).toBeGreaterThanOrEqual(EDGE_PADDING);
    expect(p.top + pop.height).toBeLessThanOrEqual(small.height - EDGE_PADDING);
  });

  it("right: beside the trigger, on the left when it would overflow", () => {
    expect(placePopover(at(400, 600), pop, view, 6, "right")).toEqual({ top: 408 - 75, left: 622 });
    expect(placePopover(at(400, 1200), pop, view, 6, "right").left).toBe(1200 - 6 - 360);
    expect(placePopover(at(10, 600), pop, view, 6, "right").top).toBe(EDGE_PADDING);
  });
});
