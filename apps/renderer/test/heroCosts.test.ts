// Heroes › Progress: what each axis still costs, the stock handed out hero by
// hero, the chests (picked, opened, drawn) and the shopping list.
import { describe, expect, it } from "vitest";
import type { AccountStock, Character, ChestsTable, GameData, HeroGrowthTable, Inventory } from "@gear-solver/core";
import { farmRows, payableAxes, payHeroes, StockPool } from "../src/lib/heroes/heroCosts.js";
import { heroProgressRows } from "../src/lib/heroes/heroProgress.js";

const EXP = Array.from({ length: 121 }, (_, lv) => Math.max(0, lv - 1) * 100);
const TRUST = Array.from({ length: 101 }, (_, lv) => Math.max(0, lv - 1) * 10);
const growth: HeroGrowthTable = {
  limitBreak: Object.fromEntries([["3_CET_FIRE", "fire"], ["3_CET_WATER", "water"]].map(([k, itemId]) => [k, [
    { step: 1, fromLevel: 100, maxLevel: 105, itemId: itemId!, count: 10, gold: 100 },
    { step: 2, fromLevel: 105, maxLevel: 110, itemId: itemId!, count: 20, gold: 200 },
    { step: 3, fromLevel: 110, maxLevel: 120, itemId: itemId!, count: 30, gold: 300 },
  ]])),
  skillUpgrade: { "3": [2, 3, 4, 5].map((level) => ({ level, gold: 10, items: [{ id: "book", count: level }] })) },
  ee: Array.from({ length: 10 }, (_, i) => ({ level: i + 1, gold: 1, items: [{ id: "hammer", count: 1 }] })),
  transcend: {
    byStar: { "3": [{ star: 3, pieces: 250, gold: 0 }, { star: 6, pieces: 150, gold: 5 }, { star: 9, pieces: 300, gold: 5 }] },
    overrides: { "2": [{ star: 3, pieces: 250, gold: 0 }, { star: 9, pieces: 40, gold: 5 }] },
  },
  fusion: [{ baseId: "3", fusionId: "30", requiredStar: 6, levels: [1, 2, 3, 4, 5].map((level) => ({ level, items: [{ id: "core", count: 100 }] })) }],
  xpFood: [{ id: "snack", xp: 30 }, { id: "steak", xp: 500 }],
  gifts: [
    { id: "g1", points: 100, presentType: "present_01" }, { id: "g2", points: 100, presentType: "present_02" },
    { id: "mine", points: 100, presentType: "present_02", characterId: "1" }, { id: "any", points: 400, presentType: "present_max" },
  ],
  preferredGiftBonus: 0.5,
};
const chests: ChestsTable = {
  pickMemory: { mode: "choice", items: ["fire", "water"].map((id) => ({ id, min: 1, max: 1 })) },
  pickBooks: { mode: "choice", items: [{ id: "book", min: 15, max: 15 }] },
  bundle: { mode: "all", gold: { min: 50, max: 50 }, items: [{ id: "pickMemory", min: 3, max: 3 }, { id: "hammer", min: 2, max: 2 }] },
  lucky: { mode: "random", gold: { min: 7, max: 7 }, items: [{ id: "steak", min: 1, max: 1 }], assets: [{ type: "AT_GOLD", min: 999, max: 999 }] },
};
const game = {
  characters: {
    "1": { name: "Fire", star: 3, element: "CET_FIRE", gift: "present_01" },
    "2": { name: "Water", star: 3, element: "CET_WATER", gift: "present_02" },
    "3": { name: "Base", star: 3, element: "CET_FIRE", gift: "present_01" }, "30": { name: "Fused", star: 3, element: "CET_FIRE", gift: "present_01" },
  },
  expCharacter: EXP, trustCharacter: TRUST, items: {}, heroGrowth: growth, chests,
} as unknown as GameData;

const char = (uid: string, charId: number, over: Partial<Character> = {}): Character => ({
  uid, charId, name: uid, stars: 9, locked: false, exp: EXP[120]!, levelMaxStep: 3, trustExp: TRUST[100]!,
  skills: { first: 5, second: 5, ultimate: 5, chainPassive: 5 }, fusionCharId: 0, fusionLevel: 0, ...over,
});
/** Every hero with a +10 EE, unless told otherwise. */
const rowsOf = (chars: Character[], ee = 10) => heroProgressRows({
  characters: chars, presets: [],
  gear: chars.flatMap((c) => [c.charId, ...(c.fusionCharId ? [c.fusionCharId] : [])]).map((itemId) => ({ uid: `g${itemId}`, itemId, slot: "exclusive", enhanceLevel: ee })),
} as unknown as Inventory, game, {});
const pool = (items: AccountStock["items"] = {}, gold: number | null = 1_000_000) => new StockPool({ items, gold }, chests);
const pay = (chars: Character[], p = pool(), ee = 10) => payHeroes(rowsOf(chars, ee), game, growth, p);
const lines = (cost: ReturnType<typeof pay>, uid: string) => Object.values(cost.get(uid)!.axes).flat().map((l) => `${l.id ?? l.kind} ${l.need}`);

describe("the cost of each axis", () => {
  it("level: the XP left and the limit breaks not paid yet, the current level's own progress deducted", () => {
    expect(lines(pay([char("a", 1, { exp: EXP[105]! + 40, levelMaxStep: 1 })]), "a")).toEqual(["xp 1460", "fire 50", "gold 500"]);
  });

  it("skills: each skill from its own level", () => {
    expect(lines(pay([char("a", 1, { skills: { first: 4, second: 3, ultimate: 5, chainPassive: 5 } })]), "a")).toEqual(["book 14", "gold 30"]);
  });

  it("a fused hero pays its Core Fusion tiers, not its skills, and two EE", () => {
    const c = char("c", 3, { fusionCharId: 30, fusionLevel: 3, skills: { first: 1, second: 1, ultimate: 1, chainPassive: 1 } });
    expect(lines(pay([c], pool(), 8), "c")).toEqual(["core 200", "hammer 2", "gold 2", "hammer 2", "gold 2"]);
  });

  it("transcendence: the steps above the star held, the hero's own ladder first", () => {
    const c = pay([char("a", 1, { stars: 3 }), char("b", 2, { stars: 3 })]);
    expect(lines(c, "a")).toEqual(["pieces 450", "gold 10"]);
    expect(lines(c, "b")).toEqual(["pieces 40", "gold 5"]);
    expect(c.get("a")!.status).toBe("unknown");
  });

  it("a maxed hero costs nothing", () => {
    expect(pay([char("a", 1)]).get("a")).toEqual({ axes: {}, status: "maxed" });
  });
});

describe("the stock, hero by hero", () => {
  const at100 = (uid: string, id: number) => char(uid, id, { exp: EXP[120]! - 30, levelMaxStep: 1 });
  it("the first hero of the list takes what the next one then lacks", () => {
    const c = pay([at100("b", 2), at100("a", 1)], pool({ snack: 2, pickMemory: 60 }));
    expect(c.get("b")!.status).toBe("ready");
    expect(c.get("a")!.axes.level).toEqual([
      { kind: "xp", need: 30, short: 0 }, { kind: "item", id: "fire", need: 50, short: 40 }, { kind: "gold", need: 500, short: 0 },
    ]);
    expect(c.get("a")!.status).toBe("short");
  });

  it("gold absent from the capture: neither ready nor short", () => {
    const c = pay([char("a", 1)], pool({ hammer: 50 }, null), 9);
    expect(c.get("a")!.axes.ee).toEqual([{ kind: "item", id: "hammer", need: 1, short: 0 }, { kind: "gold", need: 1, short: null }]);
    expect(c.get("a")!.status).toBe("unknown");
  });

  it("presents: the favourites with the bonus, the hero's own and the universal one; never another type", () => {
    const left = (items: AccountStock["items"]) => pay([char("a", 1, { trustExp: 0 })], pool(items)).get("a")!.axes.affinity![0]!.short;
    expect(left({})).toBe(990);
    expect(left({ g1: 2 })).toBe(690);
    expect(left({ g2: 50 })).toBe(990);
    expect(left({ mine: 1, any: 1 })).toBe(490);
  });

  it("the reserved presents go first, the universal one stays for the others (R-195)", () => {
    const vow: HeroGrowthTable = { ...growth, gifts: [...growth.gifts, { id: "vow", points: 400, presentType: "present_max", characterId: "1" }] };
    const left = (need: number, items: AccountStock["items"]) => {
      const p = pool(items);
      const row = rowsOf([char("a", 1, { trustExp: TRUST[100]! - need })]);
      const short = payHeroes(row, game, vow, p).get("a")!.axes.affinity![0]!.short;
      return [short, p.take("vow", 1), p.take("any", 1), p.take("g1", 1)];
    };
    // [short, vow gone, universal kept, favourite kept]
    expect(left(400, { any: 1, vow: 1 })).toEqual([0, 1, 0, 1]);
    expect(left(100, { g1: 1, vow: 1 })).toEqual([0, 1, 1, 0]);
    expect(left(800, { any: 1, vow: 1 })).toEqual([0, 1, 1, 1]);
  });

  it("an axis aimed below its maximum costs only the way to the target (sevih, 18/12)", () => {
    const at = (c: Character, targets: Record<string, number>, ee = 4) => {
      const rows = heroProgressRows({
        characters: [c], presets: [], gear: [{ uid: "g1", itemId: c.charId, slot: "exclusive", enhanceLevel: ee }],
      } as unknown as Inventory, game, {}, { [String(c.charId)]: { targets } });
      return Object.fromEntries(Object.entries(payHeroes(rows, game, growth, pool()).get(c.uid)!.axes).map(([k, v]) => [k, v!.map((l) => `${l.id ?? l.kind} ${l.need}`)]));
    };
    const low = char("a", 1, { exp: EXP[100]!, levelMaxStep: 0, trustExp: TRUST[10]!, stars: 3, skills: { first: 2, second: 1, ultimate: 3, chainPassive: 1 } });
    expect(at(low, { level: 105, affinity: 50, skills: 3, ee: 6, transcend: 6 })).toEqual({
      level: [`xp ${EXP[105]! - EXP[100]!}`, "fire 10", "gold 100"],
      skills: ["book 13", "gold 50"],
      affinity: [`affinity ${TRUST[50]! - TRUST[10]!}`],
      transcend: ["pieces 150", "gold 5"],
      ee: ["hammer 2", "gold 2"],
    });
  });

  it("an axis left out of the maximum costs nothing (sevih, 18/12)", () => {
    const rows = heroProgressRows({ characters: [char("a", 1)], presets: [], gear: [{ uid: "g1", itemId: 1, slot: "exclusive", enhanceLevel: 4 }] } as unknown as Inventory, game, {}, { "1": { axes: ["ee"] } });
    const cost = payHeroes(rows, game, growth, pool({ hammer: 99 })).get("a")!;
    expect(cost).toEqual({ axes: {}, status: "maxed" });
  });

  it("another hero's reserved present stays where it is", () => {
    expect(pay([char("b", 2, { trustExp: 0 })], pool({ mine: 9 })).get("b")!.axes.affinity![0]!.short).toBe(990);
  });
});

describe("payableAxes: the axes the stock can max (sevih, 17/12)", () => {
  const raw = (trust: number) => ({ trustExp: TRUST[100]! - trust, skills: { first: 4, second: 5, ultimate: 5, chainPassive: 5 } });
  const ids = (chars: Character[], p: StockPool, ee = 10) => {
    const rows = rowsOf(chars, ee);
    const costs = payHeroes(rows, game, growth, p);
    return rows.map((r) => payableAxes(r, costs.get(r.char.uid)).map((a) => a.id));
  };

  it("the paid ones only, a maxed axis never", () => {
    expect(ids([char("a", 1, raw(150))], pool({ book: 5 }))).toEqual([["skills"]]);
    expect(ids([char("a", 1, raw(150))], pool({ book: 5, g1: 1 }))).toEqual([["skills", "affinity"]]);
    expect(ids([char("a", 1)], pool({ book: 5, g1: 1 }))).toEqual([[]]);
  });

  it("a present in a selection chest counts", () => {
    const picked = new StockPool({ items: { pickGift: 1 }, gold: 0 }, { pickGift: { mode: "choice", items: ["g1", "g2"].map((id) => ({ id, min: 1, max: 1 })) } });
    expect(ids([char("a", 1, { trustExp: TRUST[100]! - 150 })], picked)).toEqual([["affinity"]]);
  });

  it("the heroes before are served first", () => {
    expect(ids([char("a", 1, raw(0)), char("b", 2, raw(0))], pool({ book: 5 }))).toEqual([["skills"], []]);
  });

  it("nothing when a part of the stock isn't known, or no cost at all", () => {
    expect(ids([char("a", 1, raw(0))], pool({ book: 5 }, null))).toEqual([[]]);
    expect(ids([char("a", 1, { stars: 6 })], pool())).toEqual([[]]);
    expect(payableAxes(rowsOf([char("a", 1, raw(0))])[0]!, null)).toEqual([]);
  });
});

describe("StockPool", () => {
  it("opens the chests that give everything, the chests inside too", () => {
    const p = pool({ bundle: 2 }, 0);
    expect(p.gold).toBe(100);
    expect(p.take("hammer", 5)).toBe(1);
    expect(p.take("water", 4)).toBe(0);
    expect(p.take("fire", 4)).toBe(2);
  });

  it("a chest giving several keeps the rest for later", () => {
    const p = pool({ pickBooks: 2 });
    expect(p.take("book", 20)).toBe(0);
    expect(p.take("book", 20)).toBe(10);
  });

  it("a drawn content is not counted, its certain gold is", () => {
    const p = pool({ lucky: 3 }, 0);
    expect([p.gold, p.chestGold]).toEqual([21, 21]);
    expect(p.take("steak", 1)).toBe(1);
    expect([...p.drawn]).toEqual([["lucky", 3]]);
  });

  it("pays points with whole items, the fewest wasted (sevih, 18/12)", () => {
    const units = growth.xpFood.map((f) => ({ id: f.id, value: f.xp }));
    const p = pool({ steak: 3, snack: 5 });
    expect(p.takePoints(1040, units)).toBe(0);
    expect([p.take("steak", 9), p.take("snack", 9)]).toEqual([8, 6]);
    expect(pool({ steak: 1 }).takePoints(100, units)).toBe(0);
    expect(pool({ snack: 1 }).takePoints(100, units)).toBe(70);
    // 990: the big ones first would pay 500 + 17 × 30 = 1 010; 33 × 30 is exact.
    const q = pool({ steak: 2, snack: 40 });
    expect(q.takePoints(990, units)).toBe(0);
    expect([q.take("steak", 9), q.take("snack", 99)]).toEqual([7, 92]);
  });

  it("a selection chest offering two of the units is given once, for the biggest (R-210)", () => {
    const chest = { pick: { mode: "choice" as const, items: [{ id: "a", min: 1, max: 1 }, { id: "b", min: 1, max: 1 }] } };
    for (const units of [[{ id: "a", value: 100 }, { id: "b", value: 300 }], [{ id: "b", value: 300 }, { id: "a", value: 100 }]])
      expect(new StockPool({ items: { pick: 1 }, gold: 0 }, chest).takePoints(400, units)).toBe(100);
  });
});

describe("farmRows", () => {
  it("adds the needs up against the whole stock, the memories of every element in one row", () => {
    const rows = rowsOf([char("a", 1, { exp: EXP[100]!, levelMaxStep: 0 }), char("b", 2, { exp: EXP[100]!, levelMaxStep: 0, trustExp: 0 })]);
    const stock = { fire: 10, pickMemory: 70, steak: 1, g1: 4, g2: 2 };
    const list = farmRows(rows, payHeroes(rows, game, growth, pool(stock, 700)), game, growth, pool(stock, 700));
    expect(list.map((r) => [r.kind, r.need, r.have, r.short])).toEqual([
      ["memory", 120, 80, 40], ["xp", 4000, 500, 3500], ["affinity", 990, 300, 690], ["gold", 1200, 700, 500],
    ]);
    expect(list[0]!.missing).toEqual([{ id: "water", short: 40 }]);
  });
});
