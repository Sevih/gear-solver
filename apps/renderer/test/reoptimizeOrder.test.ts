/**
 * « Re-optimize order » (sevih 16/12): the preset ranks in a panel
 * of their own — rows (`reoptimizeOrderRows`), drag (`rankAfterDrop`) and
 * arrow keys (`rankAfterStep`), and the panel's markup.
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Preset } from "@gear-solver/core";
import type { PresetRow } from "../src/lib/presets/presetRows.js";
import { effectivePresetRank, orderDiffers, rankAfterDrop, rankAfterStep, reoptimizeOrderRows } from "../src/lib/presets/reoptimizeOrder.js";
import { DIFFERS_TEXT, dropMarker, ReoptimizeOrderPanel } from "../src/screens/presets/ReoptimizeOrderPanel.js";

const row = (num: number, wearerUids: string[] = [], localId?: string): PresetRow =>
  ({ preset: { num, name: `P${num}` }, presentPieces: [], pieces: [], chaosPieces: [], wearerUids, missingCount: 0, sharedCount: 0, empty: true, ...(localId ? { localId } : {}) }) as unknown as PresetRow;

// Game order 1..6; 7 local; 5 and 6 unranked; 3 worn by "a" alone.
const ROWS = [row(1), row(2), row(3, ["a"]), row(4), row(5), row(6), row(7, [], "l1")];
const RANK = { 2: 1, 4: 2, 1: 3, 3: 4 };
const rowsOf = (rank: Record<string, number>) => reoptimizeOrderRows(ROWS, rank, { 1: { referenceUid: "b", associatedUids: [] } }, new Set(["a", "b"]));

describe("reoptimizeOrderRows", () => {
  it("in-game presets by rank, the unranked last in the game's order; their Re-optimize hero", () => {
    const rows = rowsOf(RANK);
    expect(rows.map((r) => r.num)).toEqual([2, 4, 1, 3, 5, 6]);
    expect(rows.map((r) => r.rank)).toEqual([1, 2, 3, 4, null, null]);
    expect(rows.map((r) => r.heroUid)).toEqual([null, null, "b", "a", null, null]);
  });
});

describe("rankAfterDrop", () => {
  it("moving down lands below the target", () => {
    // 2 dropped on 1: 4, 1, 2, 3.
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
    expect(rankAfterDrop(RANK, rowsOf(RANK), "7", "2")).toBeNull(); // a local preset is not listed
  });
});

describe("rankAfterStep", () => {
  it("one listed place up or down", () => {
    expect(rankAfterStep(RANK, rowsOf(RANK), "1", -1)).toEqual({ 2: 1, 1: 2, 4: 3, 3: 4 });
    expect(rankAfterStep(RANK, rowsOf(RANK), "2", 1)).toEqual({ 4: 1, 2: 2, 1: 3, 3: 4 });
  });
  it("an unranked preset goes up to the last ranked place; the ends don't move", () => {
    expect(rankAfterStep(RANK, rowsOf(RANK), "5", -1)).toEqual({ 2: 1, 4: 2, 1: 3, 3: 4, 5: 5 });
    expect(rankAfterStep(RANK, rowsOf(RANK), "5", 1)).toBeNull();
    expect(rankAfterStep(RANK, rowsOf(RANK), "2", -1)).toBeNull();
    expect(rankAfterStep(RANK, rowsOf(RANK), "3", 1)).toBeNull();
  });
});

describe("effectivePresetRank, orderDiffers (sevih 17/12)", () => {
  const p = (num: number, sortOrder: number, over: Partial<Preset> = {}): Preset =>
    ({ num, name: `P${num}`, itemUids: [], favorite: false, presetType: 0, sortOrder, ...over });
  // sevih's case: ranks copied once, then the tank and the healer swapped in the game.
  const own = { 1: 1, 16: 2, 18: 3 };
  const presets = [p(16, 8), p(18, 9), p(1, 10)];

  it("following, the ranks are the game's order as imported, whatever the stored ones say", () => {
    expect(effectivePresetRank(true, own, presets)).toEqual({ 1: 1, 18: 2, 16: 3 });
    expect(effectivePresetRank(true, own, [...presets, p(4, 1, { favorite: true })])).toEqual({ 4: 1, 1: 2, 18: 3, 16: 4 });
    expect(effectivePresetRank(false, own, presets)).toBe(own);
  });

  it("a Master League preset with a regular one's number has its own place, after it", () => {
    expect(effectivePresetRank(true, {}, [p(1, 99, { presetType: 1 }), ...presets])).toEqual({ 1: 1, 18: 2, 16: 3, 1000001: 4 });
  });

  it("says when the two orders differ, local presets aside", () => {
    expect(orderDiffers(rowsOf(RANK), ROWS)).toBe(true);
    expect(orderDiffers(rowsOf({ 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6 }), ROWS)).toBe(false);
  });

  it("a Master League preset sharing a regular one's number is ranked apart (R-198)", () => {
    const twin = row(4);
    const rows = [...ROWS.slice(0, 6), { ...twin, preset: { ...twin.preset, presetType: 1 } }];
    const ordered = (rank: Record<string, number>) => reoptimizeOrderRows(rows, rank, {}, new Set());
    const game = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 1000004: 7 };
    expect(ordered(game).map((r) => r.num)).toEqual([1, 2, 3, 4, 5, 6, 1000004]);
    expect(orderDiffers(ordered(game), rows)).toBe(false);
    expect(orderDiffers(ordered({ ...game, 4: 7, 1000004: 4 }), rows)).toBe(true);
  });
});

describe("ReoptimizeOrderPanel", () => {
  const panel = (follows: boolean, differs: boolean) => renderToStaticMarkup(createElement(ReoptimizeOrderPanel, {
    follows, differs, onFollowsChange: () => {}, rows: rowsOf(RANK), numbered: new Set([5]), rank: RANK, onRankChange: () => {}, heroName: (uid: string) => `Hero ${uid}`,
  }));

  it("following the preset order: the list only shows it", () => {
    const html = panel(true, false);
    expect(html).toContain('aria-checked="true" aria-label="Same order as the presets"');
    expect(html.match(/role="listitem" draggable="false"/g)).toHaveLength(6);
    expect(html).not.toMatch(/aria-label="(Move|Unrank) /);
    expect(html).not.toContain(DIFFERS_TEXT);
    expect(panel(false, true)).toContain(DIFFERS_TEXT);
  });

  it("one draggable row per listed preset, a keyboard handle, ✕ on the ranked only", () => {
    const html = panel(false, false);
    expect(html.match(/role="listitem" draggable="true"/g)).toHaveLength(6);
    expect(html).toContain('aria-label="Move #1 P1 (place 3): arrow up or down"');
    expect(html).toContain('aria-label="#5 P5, unranked: arrow up to rank it"');
    // The number: seen only where asked, always in the hover text.
    expect(html).toContain('<span class="sr-only">#1</span> P1');
    expect(html).toMatch(/<span class="font-mono[^"]*">#5<\/span> P5/);
    expect(html).toContain('title="Preset #1 in the game"');
    expect(html.match(/aria-label="Unrank /g)).toHaveLength(4);
    expect(html).toContain("Hero b");
    expect(html).toContain("no reference — not re-optimized");
    expect(html).not.toContain("P7");
  });
});

describe("dropMarker (R-158)", () => {
  const rows = rowsOf(RANK); // 2, 4, 1, 3 ranked; 5, 6 unranked
  it("on a ranked target: above it moving up, below it moving down", () => {
    expect(dropMarker(rows, "3", "2", "2")).toBe("above");
    expect(dropMarker(rows, "2", "1", "1")).toBe("below");
    expect(dropMarker(rows, "2", "1", "3")).toBeNull();
  });
  it("over an unranked row: under the last ranked one, where the drop puts it", () => {
    expect(rows.map((r) => dropMarker(rows, "2", "6", r.key))).toEqual([null, null, null, "below", null, null]);
    // The last ranked dragged itself: under the one before it.
    expect(rows.map((r) => dropMarker(rows, "3", "5", r.key))).toEqual([null, null, "below", null, null, null]);
  });
  it("nothing dragged, or over itself: no marker", () => {
    expect(dropMarker(rows, null, "1", "1")).toBeNull();
    expect(dropMarker(rows, "1", "1", "1")).toBeNull();
  });
});
