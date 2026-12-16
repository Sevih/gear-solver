/// <reference types="node" />
// Optimizer › +15 passives: the per-group catalog built from the inventory
// (what is owned), the matrix of every family the game knows (one line per
// kind, aligned across Weapon / Accessory / Armor) and the panel markup.
// Rendered server-side.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { GameData, GearPiece, Inventory } from "@gear-solver/core";
import { emptyPassivePicks, filterDefaults, solverFiltersReducer } from "../src/lib/solver/builderFilters.js";
import { passiveMatrix, stepGrade } from "../src/lib/singularityPassives.js";
import { passiveCatalogFromInventory } from "../src/screens/builder/catalogs.js";
import { PassivesPanel } from "../src/screens/builder/PassivesPanel.js";

const TABLE = JSON.parse(readFileSync(new URL("../../../data/derived/singularity-options.json", import.meta.url), "utf8")) as GameData["singularityOptions"];
const GAME = { singularityOptions: TABLE } as GameData;
const DS = "Increased DMG within Dimensional Singularity";

const piece = (slot: string, id: string | null): GearPiece => ({
  slot,
  main: id ? [{ stat: "dmgUp", value: 1, source: "singularity", name: TABLE[id]!.name, desc: TABLE[id]!.desc }] : [],
} as unknown as GearPiece);

describe("passiveCatalogFromInventory", () => {
  it("per group, the families carried, in table order, with their owned count", () => {
    // 300137 DS DMG+, 300001 vs Earth DMG+ (first family of the table), 310023 vs Fire DMG-.
    const inv = { gear: [piece("weapon", "300137"), piece("weapon", "300001"), piece("weapon", "300132"), piece("weapon", null), piece("boots", "310023"), piece("ooparts", null)] } as unknown as Inventory;
    const cat = passiveCatalogFromInventory(inv, GAME);
    expect(cat.weapon).toEqual([
      { family: "DMG Increase vs Earth", label: "vs Earth DMG+", owned: 1 },
      { family: DS, label: "DS DMG+", owned: 2 },
    ]);
    expect(cat.accessory).toEqual([]);
    expect(cat.armor).toEqual([{ family: "Reduced DMG Taken vs Fire", label: "vs Fire DMG-", owned: 1 }]);
  });
});

describe("passiveMatrix", () => {
  it("every family the game knows, one line per kind aligned across the groups; armor has no Ultimate", () => {
    const rows = passiveMatrix(GAME);
    // The elements last, rarely used (sevih, 16/12 13:07).
    expect(rows.map((r) => r.label)).toEqual(["All targets", "In Singularity", "Singularity Ult", "vs Earth", "vs Water", "vs Fire", "vs Light", "vs Dark"]);
    const fire = rows.find((r) => r.key === "fire")!;
    expect(fire.cells).toEqual({ weapon: "DMG Increase vs Fire", accessory: "DMG Increase vs Fire", armor: "Reduced DMG Taken vs Fire" });
    expect(fire.element).toBe("fire");
    const ult = rows.find((r) => r.key === "dsult")!;
    expect(ult.cells.armor).toBeNull();
    expect(ult.cells.weapon).toBe("Ultimate Skill DMG increases within Dimensional Singularity");
    expect(rows.find((r) => r.key === "ds")!.cells.armor).toBe("Reduced DMG taken within Dimensional Singularity");
  });

  it("a pick the table doesn't place gets its own line in its group; nothing without the table", () => {
    const rows = passiveMatrix(GAME, { armor: ["Old passive"], weapon: [DS] });
    expect(rows).toHaveLength(9);
    expect(rows.at(-1)).toMatchObject({ label: "Old passive", cells: { weapon: null, accessory: null, armor: "Old passive" } });
    expect(passiveMatrix(null)).toEqual([]);
  });

  it("the minimum grade steps one up or one down, held within C … S+", () => {
    expect(stepGrade("A", 1)).toBe("S");
    expect(stepGrade("A", -1)).toBe("B");
    expect(stepGrade("S+", 1)).toBe("S+");
    expect(stepGrade("C", -1)).toBe("C");
  });
});

describe("+15 passives panel", () => {
  const render = (picks = emptyPassivePicks()) => renderToStaticMarkup(createElement(PassivesPanel, {
    passives: { weapon: [{ family: DS, label: "DS DMG+", owned: 2 }], accessory: [], armor: [{ family: "Reduced DMG Taken vs Fire", label: "vs Fire DMG-", owned: 1 }] },
    passivePicks: picks, game: GAME, dispatch: () => {},
  }));
  const cell = (html: string, label: string) => html.match(new RegExp(`<button[^>]*aria-label="${label.replace(/[+]/g, "\\+")}"[^>]*>`))?.[0] ?? "";

  it("the whole matrix: Weapon / Accessory / Armor columns, 8 lines, 23 passives, a dash where armor can't roll", () => {
    const html = render();
    expect(html.indexOf(">Weapon<")).toBeLessThan(html.indexOf(">Accessory<"));
    expect(html.indexOf(">Accessory<")).toBeLessThan(html.indexOf(">Armor<"));
    expect(html.match(/>DMG\+</g)).toHaveLength(16);
    expect(html.match(/>DMG−</g)).toHaveLength(7);
    expect(html).toContain('title="This group can&#x27;t roll it"');
  });

  it("a passive you don't own: greyed, not clickable, says so on hover; one you own: clickable", () => {
    const html = render();
    const notOwned = cell(html, "Accessory · " + DS);
    expect(notOwned).toContain('aria-disabled="true"');
    expect(notOwned).toContain("You don&#x27;t own a piece with this passive");
    expect(notOwned).toContain("cursor-not-allowed");
    const owned = cell(html, "Weapon · " + DS);
    expect(owned).not.toContain("aria-disabled");
    expect(owned).toContain("click to require");
    expect(html).not.toContain("×");
  });

  it("a required passive: its minimum grade after it, left click up, right click down; excluded struck through", () => {
    const req = render({ ...emptyPassivePicks(), weapon: { [DS]: { state: "required", minGrade: "A" } } });
    expect(req).toContain(`aria-label="Minimum grade A for ${DS}"`);
    expect(req).toContain("left click: one up · right click: one down");
    expect(req).toMatch(/style="color:#f5340e"[^>]*>≥A</i);
    const exc = render({ ...emptyPassivePicks(), weapon: { [DS]: { state: "excluded", minGrade: "C" } } });
    expect(exc).not.toContain("Minimum grade");
    expect(cell(exc, "Weapon · " + DS)).toContain("line-through");
  });

  it("a pick on a passive you no longer own shows amber, a click drops it", () => {
    const html = render({ ...emptyPassivePicks(), armor: { "Reduced DMG Taken vs Dark": { state: "excluded", minGrade: "C" } } });
    const orphan = cell(html, "Armor · Reduced DMG Taken vs Dark");
    expect(orphan).toContain("border-amber-400/55");
    expect(orphan).toContain("click to drop it");
    expect(orphan).not.toContain("aria-disabled");
  });
});

describe("clearPassivePick", () => {
  it("drops a pick at once, whatever its state; nothing to drop → same state", () => {
    const s = { ...filterDefaults("classic", false), passivePicks: { ...emptyPassivePicks(), armor: { X: { state: "required" as const, minGrade: "S" as const } } } };
    const out = solverFiltersReducer(s, { type: "clearPassivePick", group: "armor", family: "X" });
    expect(out.passivePicks!.armor).toEqual({});
    expect(solverFiltersReducer(out, { type: "clearPassivePick", group: "armor", family: "X" })).toBe(out);
  });
});
