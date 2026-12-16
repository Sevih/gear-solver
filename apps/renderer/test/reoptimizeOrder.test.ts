/**
 * « Re-optimize order » (P1 + P3, sevih 16/12): the preset ranks in a panel
 * of their own — rows (`reoptimizeOrderRows`), drag (`rankAfterDrop`) and
 * arrow keys (`rankAfterStep`), and the panel's markup.
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { PresetRow } from "../src/lib/presets/presetRows.js";
import { rankAfterDrop, rankAfterStep, reoptimizeOrderRows } from "../src/lib/presets/reoptimizeOrder.js";
import { dropMarker, ReoptimizeOrderPanel } from "../src/screens/presets/ReoptimizeOrderPanel.js";

const row = (num: number, wearerUids: string[] = [], localId?: string): PresetRow =>
  ({ preset: { num, name: `P${num}` }, presentPieces: [], pieces: [], chaosPieces: [], wearerUids, missingCount: 0, sharedCount: 0, empty: true, ...(localId ? { localId } : {}) }) as unknown as PresetRow;

// Game order 1..6; 4 locked; 7 local; 5 and 6 unranked; 3 worn by "a" alone.
const ROWS = [row(1), row(2), row(3, ["a"]), row(4), row(5), row(6), row(7, [], "l1")];
const RANK = { 2: 1, 4: 2, 1: 3, 3: 4 };
const rowsOf = (rank: Record<string, number>) => reoptimizeOrderRows(ROWS, rank, [4], { 1: { referenceUid: "b", associatedUids: [] } }, new Set(["a", "b"]));

describe("reoptimizeOrderRows", () => {
  it("unlocked in-game presets by rank, the unranked last in the game's order; their Re-optimize hero", () => {
    const rows = rowsOf(RANK);
    expect(rows.map((r) => r.num)).toEqual([2, 1, 3, 5, 6]);
    expect(rows.map((r) => r.rank)).toEqual([1, 3, 4, null, null]);
    expect(rows.map((r) => r.heroUid)).toEqual([null, "b", "a", null, null]);
  });
});

describe("rankAfterDrop", () => {
  it("moving down lands below the target; the locked preset keeps its place among the ranks", () => {
    // 2 dropped on 1: 4 (locked), 1, 2, 3.
    expect(rankAfterDrop(RANK, rowsOf(RANK), "2", "1")).toEqual({ 4: 1, 1: 2, 2: 3, 3: 4 });
  });
  it("moving up lands above the target", () => {
    expect(rankAfterDrop(RANK, rowsOf(RANK), "3", "2")).toEqual({ 3: 1, 2: 2, 4: 3, 1: 4 });
  });
  it("an unranked preset dropped on a ranked one takes its place; on an unranked one, last of the ranked", () => {
    expect(rankAfterDrop(RANK, rowsOf(RANK), "6", "1")).toEqual({ 2: 1, 4: 2, 6: 3, 1: 4, 3: 5 });
    expect(rankAfterDrop(RANK, rowsOf(RANK), "2", "5")).toEqual({ 4: 1, 1: 2, 3: 3, 2: 4 });
  });
  it("on itself or off the list: nothing", () => {
    expect(rankAfterDrop(RANK, rowsOf(RANK), "2", "2")).toBeNull();
    expect(rankAfterDrop(RANK, rowsOf(RANK), "4", "2")).toBeNull();
  });
});

describe("rankAfterStep", () => {
  it("one listed place up or down, jumping a locked preset", () => {
    expect(rankAfterStep(RANK, rowsOf(RANK), "1", -1)).toEqual({ 1: 1, 2: 2, 4: 3, 3: 4 });
    expect(rankAfterStep(RANK, rowsOf(RANK), "2", 1)).toEqual({ 4: 1, 1: 2, 2: 3, 3: 4 });
  });
  it("an unranked preset goes up to the last ranked place; the ends don't move", () => {
    expect(rankAfterStep(RANK, rowsOf(RANK), "5", -1)).toEqual({ 2: 1, 4: 2, 1: 3, 3: 4, 5: 5 });
    expect(rankAfterStep(RANK, rowsOf(RANK), "5", 1)).toBeNull();
    expect(rankAfterStep(RANK, rowsOf(RANK), "2", -1)).toBeNull();
    expect(rankAfterStep(RANK, rowsOf(RANK), "3", 1)).toBeNull();
  });
});

describe("ReoptimizeOrderPanel", () => {
  it("one draggable row per listed preset, a keyboard handle, ✕ on the ranked only", () => {
    const html = renderToStaticMarkup(createElement(ReoptimizeOrderPanel, {
      rows: rowsOf(RANK), rank: RANK, onRankChange: () => {}, heroName: (uid: string) => `Hero ${uid}`,
    }));
    expect(html.match(/role="listitem" draggable="true"/g)).toHaveLength(5);
    expect(html).toContain('aria-label="Move 1. P1 (place 3): arrow up or down"');
    expect(html).toContain('aria-label="5. P5, unranked: arrow up to rank it"');
    expect(html.match(/aria-label="Unrank /g)).toHaveLength(3);
    expect(html).toContain("Hero b");
    expect(html).toContain("no reference — not re-optimized");
    expect(html).not.toContain("P4");
  });
});

describe("dropMarker (R-158)", () => {
  const rows = rowsOf(RANK); // 2, 1, 3 ranked; 5, 6 unranked
  it("on a ranked target: above it moving up, below it moving down", () => {
    expect(dropMarker(rows, "3", "2", "2")).toBe("above");
    expect(dropMarker(rows, "2", "1", "1")).toBe("below");
    expect(dropMarker(rows, "2", "1", "3")).toBeNull();
  });
  it("over an unranked row: under the last ranked one, where the drop puts it", () => {
    expect(rows.map((r) => dropMarker(rows, "2", "6", r.key))).toEqual([null, null, "below", null, null]);
    // The last ranked dragged itself: under the one before it.
    expect(rows.map((r) => dropMarker(rows, "3", "5", r.key))).toEqual([null, "below", null, null, null]);
  });
  it("nothing dragged, or over itself: no marker", () => {
    expect(dropMarker(rows, null, "1", "1")).toBeNull();
    expect(dropMarker(rows, "1", "1", "1")).toBeNull();
  });
});
