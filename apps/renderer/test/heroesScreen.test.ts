// Heroes tab: two sub-tabs, Progress first; Progress shows the followed heroes
// only. Settings › Presets & heroes: the rarity switches and the heroes. Rendered
// server-side.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { AccountStock, Character, GameData, GearPiece, HeroGrowthTable, Inventory } from "@gear-solver/core";
import { HeroesPane } from "../src/design/settings/HeroesPane.js";
import { ALL_TRACKED, setHeroTracked, setStarTracked, type TrackedHeroes } from "../src/lib/storage/trackedHeroes.js";
import { HeroesScreen } from "../src/screens/heroes/HeroesScreen.js";
import { NO_GOALS, type HeroGoals } from "../src/lib/storage/heroGoals.js";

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

const screen = (tracked: TrackedHeroes, inv: Inventory | null = inventory, data: GameData | null = game, stock: AccountStock | null = { items: {}, gold: 0 }, goals: HeroGoals = NO_GOALS) => renderToStaticMarkup(createElement(HeroesScreen, {
  inventory: inv, game: data, userGeasLevels: null, userCodexLevel: null, heroPriority: {}, presetRank: {}, presetHeroes: {}, stock, debug: false, onOpenPreset: () => {}, onOptimize: noop,
  worklistClaims: {}, onAfterEquip: noop, applyBlockedReason: null, steam: null, onOpenSetup: noop, tracked, goals, onGoalsChange: noop, onOpenHeroSettings: noop,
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
    expect(screen(none)).toContain("No hero followed. Choose them in Settings › Presets &amp; heroes.");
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
    expect(h).toMatch(/data-mark="short"[^>]*>EE</); // what is left, in words
  });

  it("an axis can be left out of the maximum, or aimed below it, in the hero's detail (sevih, 18/12)", () => {
    expect(screen(ALL_TRACKED)).toContain('aria-label="Exclusive Equipment: aim for"');
    expect(screen(ALL_TRACKED)).not.toContain("Not counted:");
    expect(screen(ALL_TRACKED)).not.toContain('data-mark="excluded"');
    const h = screen(ALL_TRACKED, inventory, game, { items: {}, gold: 0 }, { "2000002": { axes: ["ee"] } });
    expect(h).toContain("Not counted: struck through, no cost.");
    expect(h).toContain('data-mark="excluded"');
    expect(h).toMatch(/aria-label="Exclusive Equipment: aim for"[^]*?<option value="off" selected="">/);
    const t = screen(ALL_TRACKED, inventory, game, { items: {}, gold: 0 }, { "2000002": { targets: { ee: 5 } } });
    expect(t).toContain("Target below the maximum.");
    expect(t).toMatch(/<option value="5" selected="">\+5<\/option>/);
    expect(t).toContain("> / +10</span>");
  });

  it("Personal Gift: the three trees in the hero's detail, each in or out, its nodes too (sevih, 18/12)", () => {
    const node = (id: string, tree: string, main: boolean) => ({
      id, name: main ? "Main Node" : "Sub: Amplify", tree, main, ...(main ? {} : { limitedBy: "1001" }), requireMainLevel: 0,
      levels: [1, 2, 3, 4, 5].map((level) => ({ level, gold: 1, items: [{ id: "24004", count: 1 }], personalAsset: 0 })),
    });
    const growth: HeroGrowthTable = {
      limitBreak: {}, skillUpgrade: {}, transcend: { byStar: {}, overrides: {} }, fusion: [], xpFood: [], gifts: [], preferredGiftBonus: 0.5, ee: [],
      personalGift: { nodes: [node("1001", "attack", true), node("1002", "attack", false), node("1006", "defense", true)] },
    };
    const data = { ...game, items: {}, heroGrowth: growth, chests: {} } as unknown as GameData;
    const h = screen(ALL_TRACKED, inventory, data, { items: {}, gold: 0 }, { "2000002": { gift: ["defense"] } });
    expect(h).toContain("Personal Gift");
    expect(h).toContain("Offense");
    expect(h).toContain("10 levels to go");
    expect(h).toContain("not counted");
    expect(h).toMatch(/aria-label="Defense tree"(?![^>]*checked)/);
  });

  it("a stock not read is marked, and the hero is neither ready nor short (R-194)", () => {
    const growth: HeroGrowthTable = {
      limitBreak: {}, skillUpgrade: {}, fusion: [], xpFood: [], gifts: [], preferredGiftBonus: 0.5,
      ee: [{ level: 10, items: [] }], transcend: { byStar: { "3": [{ star: 9, pieces: 450, gold: 0 }] }, overrides: {} },
    };
    const maxed = { ...char("u2", 2000002, "Vera"), exp: 1e9, trustExp: 1e9, skills: { first: 5, second: 5, ultimate: 5, chainPassive: 5 } };
    const curves = { expCharacter: Array.from({ length: 121 }, (_, i) => i), trustCharacter: Array.from({ length: 101 }, (_, i) => i) };
    const h = screen(ALL_TRACKED, { ...inventory, characters: [maxed], gear: [{ ...inventory.gear[0]!, enhanceLevel: 10 }] },
      { ...game, ...curves, items: {}, heroGrowth: growth } as unknown as GameData);
    expect(h).toContain("? in stock");
    expect(h).toContain("The app can&#x27;t tell if your stock is enough");
    expect(h).toContain("1 to raise");
    expect(h).not.toMatch(/>Ready<|data-mark="(short|pay)"/);
  });

  it("the gold counted from chests is said (R-193)", () => {
    const growth: HeroGrowthTable = { limitBreak: {}, skillUpgrade: {}, transcend: { byStar: {}, overrides: {} }, fusion: [], xpFood: [], gifts: [], preferredGiftBonus: 0.5, ee: [{ level: 10, gold: 5000, items: [] }] };
    const h = screen(ALL_TRACKED, inventory, { ...game, items: { "30138": { name: "Guild Dungeon Chest" } }, heroGrowth: growth,
      chests: { "30138": { mode: "random", gold: { min: 2000, max: 2000 }, items: [] } } } as unknown as GameData, { items: { "30138": 1820 }, gold: 10 });
    expect(h).toContain("3,640,010");
    expect(h).toContain("3,640,000 of it in chests");
    expect(h).toContain("What these chests always give, like gold, is counted; what they draw at random is not: Guild Dungeon Chest ×1,820.");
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
