/**
 * The game's equipment screen order: `HERO_GRID`, 5 × 2 with the Chaos pieces
 * (`GearGrid`: Heroes, Presets, Teams, Empty slots — sevih 16/12), and
 * `GAME_GEAR_GRID` + `CHAOS_GRID` (the Optimizer's result band and Compare).
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CHAOS_GRID, GAME_GEAR_GRID, HERO_GRID, HERO_GRID_COLUMNS, HERO_GRID_NARROW, SLOTS, toDesignSlot, toEngineSlot } from "../src/design/tokens.js";
import { GearGrid } from "../src/design/GearGrid.js";
import { EmptySlotsPanel } from "../src/screens/builder/EmptySlotsPanel.js";

describe("GAME_GEAR_GRID", () => {
  it("holds the 8 slots once each; the Chaos reactor and module in their own row after (result band, Compare)", () => {
    expect(GAME_GEAR_GRID).toHaveLength(8);
    expect(CHAOS_GRID).toEqual(["reactor", "module"]);
  });

  it("HERO_GRID: the game's equipment screen with the Chaos pieces, 5 × 2 (sevih 16/12)", () => {
    expect(HERO_GRID_COLUMNS).toBe(5);
    expect(HERO_GRID.slice(0, 5)).toEqual(["weapon", "exclusive", "reactor", "helmet", "armor"]);
    expect(HERO_GRID.slice(5)).toEqual(["accessory", "talisman", "module", "gloves", "boots"]);
    expect([...HERO_GRID].sort()).toEqual(SLOTS.map((s) => s.id).sort());
  });

  it("GearGrid draws the ten cells in that order, five columns", () => {
    const html = renderToStaticMarkup(createElement(GearGrid, { cell: (slot: string) => createElement("i", null, slot) }));
    expect(html).toContain(`grid-template-columns:repeat(${HERO_GRID_COLUMNS}, minmax(0, 1fr))`);
    expect([...html.matchAll(/<i>([a-z]+)<\/i>/g)].map((m) => m[1])).toEqual([...HERO_GRID]);
  });

  it("GearGrid narrow (Compare): 3 + 3, then EE, Reactor / Talisman, Module centered (sevih 16/12 14:41)", () => {
    expect(HERO_GRID_NARROW).toEqual(["weapon", "helmet", "armor", "accessory", "gloves", "boots", "exclusive", "reactor", "talisman", "module"]);
    expect([...HERO_GRID_NARROW].sort()).toEqual([...HERO_GRID].sort());
    const html = renderToStaticMarkup(createElement(GearGrid, { layout: "narrow", cell: (slot: string) => createElement("i", null, slot) }));
    expect(html).toContain("grid-cols-6");
    expect([...html.matchAll(/<i>([a-z]+)<\/i>/g)].map((m) => m[1])).toEqual([...HERO_GRID_NARROW]);
    // The two-cell rows start at column 2 of 6: centered under the three-cell rows.
    expect([...html.matchAll(/class="([^"]*col-start-2[^"]*)"><i>([a-z]+)/g)].map((m) => m[2])).toEqual(["exclusive", "talisman"]);
  });

  it("Empty slots: the ten checkboxes in the game's layout", () => {
    const html = renderToStaticMarkup(createElement(EmptySlotsPanel, { emptySlots: ["chaosReactor"], dispatch: () => {} }));
    expect([...html.matchAll(/aria-label="([A-Za-z]+)"/g)].map((m) => m[1])).toEqual(
      ["Weapon", "Exclusive", "Reactor", "Helmet", "Armor", "Accessory", "Talisman", "Module", "Gloves", "Boots"],
    );
    expect(html).toMatch(/aria-label="Reactor"[^>]*checked=""/);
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
