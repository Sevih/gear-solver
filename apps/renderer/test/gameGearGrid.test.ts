/**
 * The game's equipment screen order (`GAME_GEAR_GRID`) — shared by the Builds
 * cards, Presets and the Builder's bottom band, so a reorder shows everywhere.
 */
import { describe, expect, it } from "vitest";
import { CHAOS_GRID, GAME_GEAR_GRID, HERO_GRID, SLOTS, toDesignSlot, toEngineSlot } from "../src/design/tokens.js";

describe("GAME_GEAR_GRID", () => {
  it("holds the 8 slots once each, the Chaos reactor and module in their own row after", () => {
    expect(GAME_GEAR_GRID).toHaveLength(8);
    expect(CHAOS_GRID).toEqual(["reactor", "module"]);
    expect(HERO_GRID).toEqual([...GAME_GEAR_GRID, ...CHAOS_GRID]);
    expect([...HERO_GRID].sort()).toEqual(SLOTS.map((s) => s.id).sort());
  });

  it("the Chaos design slots map to the engine's and back", () => {
    expect(CHAOS_GRID.map(toEngineSlot)).toEqual(["chaosReactor", "chaosModule"]);
    expect(CHAOS_GRID.map(toEngineSlot).map(toDesignSlot)).toEqual([...CHAOS_GRID]);
  });

  it("starts with weapon, exclusive — the game's first row", () => {
    expect(GAME_GEAR_GRID.slice(0, 2)).toEqual(["weapon", "exclusive"]);
  });

  it("maps to engine slots and back", () => {
    expect(GAME_GEAR_GRID.map(toEngineSlot)).toContain("ooparts");
    expect(GAME_GEAR_GRID.map(toEngineSlot).map(toDesignSlot)).toEqual([...GAME_GEAR_GRID]);
  });
});
