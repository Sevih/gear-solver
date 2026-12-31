// A hero on several in-game presets is said on their cards (sevih, 30/12: « un
// hero ne peut/doit pas etre sur plusieurs preset ») — said, never refused.
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Character, GameData, GearPiece, Inventory, Preset } from "@gear-solver/core";
import { heroesElsewhere, heroesOnSeveral, presetReferences } from "../src/lib/presets/reoptimize.js";
import { presetRows } from "../src/lib/presets/presetRows.js";
import type { PresetHeroesMap } from "../src/lib/storage/presetHeroes.js";
import { PresetsScreen } from "../src/screens/presets/PresetsScreen.js";

const stub = { getItem: () => null, setItem: () => {}, removeItem: () => {} } as unknown as Storage;
Object.assign(globalThis, { localStorage: stub, sessionStorage: stub });

const preset = (num: number): Preset => ({ num, name: `P${num}`, itemUids: [`w${num}`], favorite: false, presetType: 0, sortOrder: 0 });
// Two versions of Dianne, two heroes; L has a preset of her own.
const characters = [["d1", 2000074, "Dianne"], ["d2", 2000093, "Dianne"], ["l", 2000119, "Luna"]].map(([uid, charId, name]) => ({ uid, charId, name })) as unknown as Character[];
const inventory = { gear: [1, 2, 3].map((n) => ({ uid: `w${n}`, slot: "weapon", itemId: 1, main: [], subs: [] } as unknown as GearPiece)), characters, presets: [1, 2, 3].map(preset) } as Inventory;
const rows = presetRows(inventory);
const on = (referenceUid: string, ...associatedUids: string[]) => ({ referenceUid, associatedUids });
const severalOf = (heroes: PresetHeroesMap) => [...heroesOnSeveral(rows, heroes, presetReferences(rows, heroes, inventory, null))].map(([n, l]) => [n, l.map((x) => [x.uid, x.others.map((o) => o.num)])]);

describe("heroesOnSeveral", () => {
  it("two versions of a character are two heroes, not one on two presets", () => {
    expect(severalOf({ 1: on("d1"), 2: on("d2"), 3: on("l") })).toEqual([]);
  });
  it("reference or associated alike, with the other presets; a preset gone from the game counts for nothing", () => {
    expect(severalOf({ 1: on("d1"), 2: on("d2", "l", "d1"), 3: on("l", "l"), 23: on("l") })).toEqual([[1, [["d1", [2]]]], [2, [["l", [3]], ["d1", [1]]]], [3, [["l", [2]]]]]);
  });
});

it("heroesElsewhere: the references, picked or read from the wearer, and the associated of the other presets", () => {
  const worn = { ...inventory, gear: inventory.gear.map((g) => (g.uid === "w3" ? { ...g, equippedBy: "l" } : g)) } as Inventory;
  const its = presetRows(worn);
  const heroes = { 1: on("d1"), 2: on("d2", "d1"), 23: on("d2") };
  const of = (n: number) => [...heroesElsewhere(n, its, heroes, presetReferences(its, heroes, worn, null))].sort();
  expect([of(1), of(2), of(3)]).toEqual([["d1", "d2", "l"], ["d1", "l"], ["d1", "d2"]]);
});

// The three cards open: the sentences are in them, the folded line says it in short.
const opened = new Map([["gs.presets.open", JSON.stringify({ 1: true, 2: true, 3: true })]]);
(globalThis as { sessionStorage?: Storage }).sessionStorage = { getItem: (k: string) => opened.get(k) ?? null, setItem: () => {}, removeItem: () => {} } as unknown as Storage;

it("the card names the hero in full and the other presets", () => {
  const game = { characters: { 2000074: { name: "Dianne", nickname: null }, 2000093: { name: "Dianne", nickname: "Holy Night's Blessing" }, 2000119: { name: "Luna" } }, sets: {}, equipment: {} } as unknown as GameData;
  const render = (presetHeroes: PresetHeroesMap) => renderToStaticMarkup(createElement(PresetsScreen, {
    inventory, game, userGeasLevels: null, userCodexLevel: null, lossWarnPct: 5, heroFilters: {}, heroPriority: {},
    rankFollowsOrder: true, presetRank: {}, presetHeroes, onPresetHeroesChange: () => {},
  }));
  expect(render({ 1: on("d2"), 2: on("l"), 3: on("d2") })).toMatch(/data-hero-several=""[^>]*>[^<]*Holy Night&#x27;s Blessing[^<]* is also on [^<]*P3[^<]* — keep each hero on one preset/);
  expect(render({ 1: on("d1"), 2: on("d2"), 3: on("l") })).not.toContain("data-hero-several");
});

it("the card says an EE left in the bag", () => {
  const game = { characters: { 2000119: { name: "Luna" } }, sets: {}, equipment: {} } as unknown as GameData;
  const render = (equippedBy: string | null) => renderToStaticMarkup(createElement(PresetsScreen, {
    inventory: { ...inventory, gear: [...inventory.gear, { uid: "e", slot: "exclusive", itemId: 2000119, main: [], subs: [], equippedBy } as unknown as GearPiece] },
    game, userGeasLevels: null, userCodexLevel: null, lossWarnPct: 5, heroFilters: {}, heroPriority: {},
    rankFollowsOrder: true, presetRank: {}, presetHeroes: { 1: on("l") }, onPresetHeroesChange: () => {},
  }));
  expect(render(null)).toContain("Luna&#x27;s EE isn&#x27;t worn: equip it in the game.");
  expect(render("l")).not.toContain("data-ee-not-worn");
});
