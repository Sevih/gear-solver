// Heroes tab: two sub-tabs, Progress first; Progress shows the followed heroes
// only. Settings › Heroes: the rarity switches and the heroes. Rendered
// server-side.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { AccountStock, Character, GameData, GearPiece, HeroGrowthTable, Inventory } from "@gear-solver/core";
import { HeroesPane } from "../src/design/settings/HeroesPane.js";
import { ALL_TRACKED, setHeroTracked, setStarTracked, type TrackedHeroes } from "../src/lib/storage/trackedHeroes.js";
import { HeroesScreen } from "../src/screens/heroes/HeroesScreen.js";

const noop = () => {};
const game = {
  characters: { "2000001": { name: "Kay", star: 2 }, "2000002": { name: "Vera", star: 3 } },
  expCharacter: [0, 0, 100], trustCharacter: [0, 0, 10], equipment: {}, sets: {},
} as unknown as GameData;
const char = (uid: string, charId: number, name: string): Character => ({
  uid, charId, name, stars: 3, locked: false, exp: 0, levelMaxStep: 0, trustExp: 0,
  skills: { first: 1, second: 1, ultimate: 1, chainPassive: 1 }, fusionCharId: 0, fusionLevel: 0,
});
const inventory: Inventory = {
  characters: [char("u1", 2000001, "Kay"), char("u2", 2000002, "Vera")],
  gear: [{ uid: "ee", itemId: 2000002, slot: "exclusive", enhanceLevel: 0, main: [], subs: [] } as unknown as GearPiece],
  presets: [{ num: 1, name: "P", itemUids: ["0", "0", "0", "0", "0", "0", "ee", "0"], chaosUids: ["0", "0"], favorite: false, presetType: 0, sortOrder: 0 }],
};
const roster = [{ charId: 2000001, star: 2 }, { charId: 2000002, star: 3 }];

const store: Record<string, string> = {};
beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k];
  const stub = { getItem: (k: string) => store[k] ?? null };
  vi.stubGlobal("localStorage", stub);
  vi.stubGlobal("sessionStorage", stub);
});
afterEach(() => vi.unstubAllGlobals());

const screen = (tracked: TrackedHeroes, inv: Inventory | null = inventory, data: GameData | null = game, stock: AccountStock | null = { items: {}, gold: 0 }) => renderToStaticMarkup(createElement(HeroesScreen, {
  inventory: inv, game: data, userGeasLevels: null, userCodexLevel: null, heroPriority: {}, presetRank: {}, presetHeroes: {}, stock, debug: false, onOptimize: noop,
  worklistClaims: {}, steam: null, onOpenSetup: noop, tracked, onOpenHeroSettings: noop,
}));

describe("HeroesScreen", () => {
  it("opens on Progress, the preset heroes in their own group first", () => {
    const h = screen(ALL_TRACKED);
    expect(h).toMatch(/aria-pressed="true"[^>]*>Progress</);
    expect(h.indexOf("Preset heroes")).toBeGreaterThan(-1);
    expect(h.indexOf("Preset heroes")).toBeLessThan(h.indexOf("Other heroes"));
    expect(h).toContain("2 of 2 heroes followed");
  });

  it("leaves out the heroes not followed", () => {
    const h = screen(setStarTracked(ALL_TRACKED, 2, false, roster));
    expect(h).toContain("Vera");
    expect(h).not.toContain("Kay");
    expect(h).toContain("1 of 2 heroes followed");
  });

  it("says where to choose them when none is followed", () => {
    const none = setStarTracked(setStarTracked(ALL_TRACKED, 2, false, roster), 3, false, roster);
    expect(screen(none)).toContain("No hero followed. Choose them in Settings › Heroes.");
  });

  it("tells no hero read and no game data from none followed", () => {
    const empty = screen(ALL_TRACKED, { ...inventory, characters: [] });
    expect(empty).toContain("No hero in the last capture.");
    const noGame = screen(ALL_TRACKED, inventory, null);
    expect(noGame).toContain("The game data is missing. Sync it in Settings › Data &amp; updates.");
    for (const h of [empty, noGame]) expect(h).not.toMatch(/No hero followed|heroes followed|to raise,/);
  });

  it("without the cost tables: the progress alone, and how the costs arrive", () => {
    expect(screen(ALL_TRACKED)).toContain("The costs arrive with a game data update");
  });

  it("with them: the costs of the hero shown, the shopping list and the chests left out", () => {
    const growth: HeroGrowthTable = {
      limitBreak: {}, skillUpgrade: {}, transcend: { byStar: {}, overrides: {} }, fusion: [], xpFood: [], gifts: [], preferredGiftBonus: 0.5,
      ee: [{ level: 10, gold: 5000, items: [{ id: "21004", count: 275 }] }],
    };
    const items = { "21004": { name: "Artisan's Hammer" }, "30384": { name: "Adventurer Chest" } };
    const h = screen(ALL_TRACKED, inventory, { ...game, items, heroGrowth: growth, chests: { "30384": { mode: "random", items: [] } } } as unknown as GameData,
      { items: { "21004": 300, "30384": 3026 }, gold: 1 });
    expect(h).toContain("To farm");
    expect(h).toContain("4,999 short");
    expect(h).toContain("Adventurer Chest ×3,026");
    expect(h).not.toContain("none left");
    expect(h).toContain("Stock short");
  });

  it("keeps the hero cards under Stats and gear", () => {
    store["gs.heroes.view"] = JSON.stringify("stats");
    const h = screen(ALL_TRACKED);
    expect(h).toMatch(/aria-pressed="true"[^>]*>Stats and gear</);
    expect(h).toContain("0 equipped · 2 total");
  });

  it("shows the first-capture steps without an inventory", () => {
    expect(screen(ALL_TRACKED, null)).not.toContain("Stats and gear");
  });
});

describe("HeroesPane", () => {
  const pane = (tracked: TrackedHeroes) => renderToStaticMarkup(createElement(HeroesPane, { heroes: { inventory, game, tracked, setTracked: noop } }));
  it("one switch per rarity, one button per hero", () => {
    const h = pane(setHeroTracked(ALL_TRACKED, roster[0]!, false));
    expect([...h.matchAll(/role="switch"/g)]).toHaveLength(3);
    expect(h).toContain("1 of 2");
    expect(h).toContain('title="Kay: not followed"');
    expect(h).toContain('title="Vera: followed"');
  });
});
