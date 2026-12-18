// Personal Gift in Heroes › Progress (sevih, 18/12): the three trees to their
// last level by default, trees or nodes left out, a secondary node bounded by
// its main one; the cost of the levels crossed.
import { describe, expect, it } from "vitest";
import type { Character, GameData, HeroGrowthTable, Inventory, PersonalGiftNodeCost } from "@gear-solver/core";
import { axisMarks, payHeroes, StockPool } from "../src/lib/heroes/heroCosts.js";
import { heroProgressRows } from "../src/lib/heroes/heroProgress.js";
import { giftNodes } from "../src/lib/heroes/personalGift.js";

// The shape of outerpedia's hero-growth.json › personalGift (18/12).
const NODES: PersonalGiftNodeCost[] = ["attack", "defense", "assistance"].flatMap((tree, t) =>
  [0, 1, 2, 3, 4].map((k): PersonalGiftNodeCost => {
    const main = k === 0;
    return {
      id: String(1001 + t * 5 + k), name: main ? "Main Node" : `Sub: ${tree}${k}`, tree, main,
      ...(main ? {} : { limitedBy: String(1001 + t * 5) }), requireMainLevel: 0,
      levels: [1, 2, 3, 4, 5].map((level) => ({ level, gold: main ? 100_000 : 50_000, items: [{ id: "24004", count: main ? 20 : 10 }], personalAsset: 0 })),
    };
  }));
const goalsOf = (levels: Record<string, number> = {}, out: string[] = []) =>
  Object.fromEntries(giftNodes(NODES, levels, new Set(out)).map((n) => [n.id, `${n.now}>${n.goal}${n.excluded ? " out" : ""}`]));

describe("giftNodes", () => {
  it("every node to its last level by default", () => {
    expect(Object.values(goalsOf()).every((g) => g === "0>5")).toBe(true);
  });

  it("a tree or a node left out keeps its level", () => {
    const g = goalsOf({ "1006": 2, "1002": 3, "1001": 3 }, ["defense", "1002"]);
    expect([g["1006"], g["1007"], g["1002"], g["1001"], g["1012"]]).toEqual(["2>2 out", "0>0 out", "3>3 out", "3>5", "0>5"]);
  });

  it("a secondary node aims no higher than its main node: left out, the main node's present level", () => {
    const g = goalsOf({ "1001": 2, "1002": 1, "1003": 4 }, ["1001"]);
    expect([g["1001"], g["1002"], g["1003"], g["1004"]]).toEqual(["2>2 out", "1>2", "4>4", "0>2"]);
  });
});

const growth = { limitBreak: {}, skillUpgrade: {}, ee: [], transcend: { byStar: {}, overrides: {} }, fusion: [], xpFood: [], gifts: [], preferredGiftBonus: 0, personalGift: { nodes: NODES } } as HeroGrowthTable;
const game = { characters: { "1": { name: "A", star: 3 } }, expCharacter: [0, 0], trustCharacter: [0, 0], items: {}, heroGrowth: growth } as unknown as GameData;
const hero = (personalGift?: Record<string, number>): Character => ({
  uid: "a", charId: 1, name: "A", stars: 9, locked: false, exp: 0, levelMaxStep: 0, trustExp: 0,
  skills: { first: 5, second: 5, ultimate: 5, chainPassive: 5 }, fusionCharId: 0, fusionLevel: 0, ...(personalGift ? { personalGift } : {}),
});
const rowOf = (c: Character, goals = {}) => heroProgressRows({ characters: [c], gear: [], presets: [] } as Inventory, game, {}, goals)[0]!;
const giftCost = (c: Character, goals = {}, items: Record<string, number> = {}, gold = 10_000_000) => {
  const row = rowOf(c, goals);
  return { row, cost: payHeroes([row], game, growth, new StockPool({ items, gold })).get("a")! };
};

describe("the Personal Gift axis", () => {
  it("the whole maximum: 75 levels, 900 tokens, 4.5 M gold (sevih, 18/12)", () => {
    const { row, cost } = giftCost(hero());
    expect(row.axes.find((a) => a.id === "gift")).toMatchObject({ now: "0", goal: "75", done: 0 });
    expect(cost.axes.gift!.map((l) => `${l.id ?? l.kind} ${l.need}`)).toEqual(["24004 900", "gold 4500000"]);
  });

  it("only the levels left, and only the nodes counted", () => {
    const { row, cost } = giftCost(hero({ "1001": 5, "1002": 5, "1003": 2 }), { "1": { gift: ["defense", "assistance"] } }, { "24004": 50 });
    expect(row.axes.find((a) => a.id === "gift")).toMatchObject({ now: "12", goal: "25" });
    expect(cost.axes.gift!.map((l) => `${l.id ?? l.kind} ${l.need} short ${l.short}`)).toEqual(["24004 130 short 80", "gold 650000 short 0"]);
  });

  it("every node left out: the axis is too; the gift's mark sits between affinity and EE", () => {
    const out = rowOf(hero(), { "1": { gift: ["attack", "defense", "assistance"] } });
    expect(out.axes.find((a) => a.id === "gift")).toMatchObject({ excluded: true });
    expect(out.left.map((a) => a.id)).not.toContain("gift");
    expect(axisMarks(out, null).map((m) => `${m.slot} ${m.state}`)).toContain("gift excluded");
    expect(axisMarks(out, null).map((m) => m.slot)).toEqual(["level", "skills", "affinity", "gift", "ee", "transcend"]);
  });

  it("no table, no axis", () => {
    const bare = { ...game, heroGrowth: { ...growth, personalGift: undefined } } as GameData;
    expect(heroProgressRows({ characters: [hero()], gear: [], presets: [] } as Inventory, bare, {})[0]!.axes.map((a) => a.id)).not.toContain("gift");
  });
});
