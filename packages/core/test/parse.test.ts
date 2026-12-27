import { describe, it, expect } from "vitest";
import { parseInventory, isGear, projectMainToCeiling, comparePresets, levelFromExp } from "../src/parse.js";
import type { RawUserCharacter, RawUserItem } from "../src/raw.js";
import type { GameData } from "../src/gamedata.js";
import eePassivesJson from "../../../data/derived/ee-passives.json";
import enhanceJson from "../../../data/derived/enhance.json";
import equipmentJson from "../../../data/derived/equipment.json";
import optionsJson from "../../../data/derived/options.json";

const game: GameData = {
  options: {
    "160009": { st: "ST_CRITICAL_RATE", ap: "OAT_ADD", v: 30 }, // 30/tick, percent ÷10
    "160013": { st: "ST_SPEED", ap: "OAT_ADD", v: 3 }, // raw
    "24": { st: "ST_ATK", ap: "OAT_ADD", v: 200 }, // flat main
    "1093": { st: "ST_BUFF_CHANCE", ap: "OAT_ADD", v: 21 }, // EFF flat (accessory main)
    "10207": { buffId: "BID_ITEM_STAT_OOPARTS_DMG_6" }, // Rogue's Charm main (IOT_BUFF)
  },
  equipment: {
    "754": { slot: "weapon", grade: "unique", star: 6, classLimit: null, setId: "5", armorSetId: null, name: "Surefire Greatsword", mainGroup: "1,1001", subGroup: "101", image: "TI_Equipment_Weapon_06", effectIcon: "TI_Icon_UO_Weapon_11", armorSetIcon: null, class: "Striker" },
    "1764": { slot: "accessory", grade: "unique", star: 6, classLimit: null, setId: "1004", armorSetId: null, name: "Overdrive", mainGroup: "2014", subGroup: "201", image: null, effectIcon: null, armorSetIcon: null, class: null },
    "10203": { slot: "ooparts", grade: "unique", star: 6, classLimit: null, setId: null, armorSetId: null, name: "Rogue's Charm", mainGroup: "10002", subGroup: null, image: null, effectIcon: null, armorSetIcon: null, class: null },
  },
  sets: {},
  equipmentPassives: {},
  multiTierPassives: {},
  gems: {},
  singularityOptions: {},
  eePassives: {},
  characters: {},
  enhance: {
    enhanceFactor: 0.4,
    tierFactor: 0.05,
    maxEnhanceLevel: 10,
    singularity: { activation: 0.15, steps: [0.1, 0.1, 0.1, 0.1, 0.2] },
    expCurves: {
      "weapon|unique|6": [0, 450, 1050, 1850, 2900, 4300, 6200, 8800, 12400, 17500, 25000],
      "accessory|unique|6": [0, 450, 1050, 1850, 2900, 4300, 6200, 8800, 12400, 17500, 25000],
      // Ooparts curve — Rogue's Charm captured Exp at +10 is "infinite" (11910000), the
      // last bucket of this curve.
      "ooparts|unique|6": [0, 100000, 250000, 480000, 830000, 1360000, 2160000, 3360000, 5160000, 7860000, 11910000],
    },
  },
  expCharacter: [],
  charLevelMax: {},
  codexCurve: [],
  archiveBonus: [],
  trustCharacter: [],
  trustBuffs: [],
  subTicks: {},
  items: {},
  buffs: {
    // Lv 1..11 = enhanceLevel 0..10. v=120 at Lv11 → DMG_BOOST OAT_ADD → percent ÷10 = 12%.
    "BID_ITEM_STAT_OOPARTS_DMG_6": [
      { st: "ST_DMG_BOOST", ap: "OAT_ADD", v: 96 },
      { st: "ST_DMG_BOOST", ap: "OAT_ADD", v: 98 },
      { st: "ST_DMG_BOOST", ap: "OAT_ADD", v: 100 },
      { st: "ST_DMG_BOOST", ap: "OAT_ADD", v: 102 },
      { st: "ST_DMG_BOOST", ap: "OAT_ADD", v: 104 },
      { st: "ST_DMG_BOOST", ap: "OAT_ADD", v: 106 },
      { st: "ST_DMG_BOOST", ap: "OAT_ADD", v: 108 },
      { st: "ST_DMG_BOOST", ap: "OAT_ADD", v: 111 },
      { st: "ST_DMG_BOOST", ap: "OAT_ADD", v: 114 },
      { st: "ST_DMG_BOOST", ap: "OAT_ADD", v: 117 },
      { st: "ST_DMG_BOOST", ap: "OAT_ADD", v: 120 },
    ],
  },
};

const sample: RawUserItem = {
  ItemList: [
    {
      // T4, Exp=0 (= +0), not ascended. Sub values use (Level + 1) × per-tick.
      ItemUID: "1", CharUID: "0", ItemID: 754, Exp: 0, BreakLimitLevel: 4, Quantity: 1,
      SmeltingCount: 2, IsLock: 1, SelectSubOptionNum: 99,
      SingularityOptionID: 0, SingularityStep: 0, SingularityLevel: 0,
      OptionList: [24],
      SubOptionList: [
        { OptionID: 160009, Level: 3, BaseLevel: 1 }, // crit rate, displays as LV4 → 12%
        { OptionID: 160013, Level: 0, BaseLevel: 0 }, // speed, displays as LV1 → 3 SPD (1 proc)
        { OptionID: 0, Level: 0, BaseLevel: 0 },      // padding (skipped)
      ],
    },
    {
      // Same item, T4 +10 ascended +15 (SingStep=1, SingLevel=5).
      // mult = 1 + 0.4*10 + 0.15 + 0.6 (steps) = 5.75 ; × 1.20 (T4) = 6.90
      // Subs pinned against the user's actual capture + in-game readout.
      ItemUID: "1asc", CharUID: "0", ItemID: 754, Exp: 25000, BreakLimitLevel: 4, Quantity: 1,
      SmeltingCount: 9, IsLock: 1, SelectSubOptionNum: 99,
      SingularityOptionID: 300121, SingularityStep: 1, SingularityLevel: 5,
      OptionList: [24],
      SubOptionList: [
        { OptionID: 160009, Level: 5, BaseLevel: 2 }, // LV6 → 18%
        { OptionID: 160013, Level: 3, BaseLevel: 1 }, // LV4 → 12
      ],
    },
    {
      // Overdrive accessory unique +0 T0 — ST_BUFF_CHANCE OAT_ADD v=21
      // should display flat (EFF +21), NOT 2.1%. EFF/RES are context-dependent.
      ItemUID: "od", CharUID: "0", ItemID: 1764, Exp: 0, BreakLimitLevel: 0, Quantity: 1,
      SmeltingCount: 0, IsLock: 0, SelectSubOptionNum: 99,
      SingularityOptionID: 0, SingularityStep: 0, SingularityLevel: 0,
      OptionList: [1093, 0], SubOptionList: [],
    },
    {
      // Rogue's Charm talisman unique +10 — main is IOT_BUFF (buffId), resolved per level.
      // At enhanceLevel=10, Lv11 in BuffTemplet → ST_DMG_BOOST OAT_ADD v=120 → 12% DMG_UP.
      ItemUID: "tal", CharUID: "0", ItemID: 10203, Exp: 11910000, BreakLimitLevel: 0, Quantity: 1,
      SmeltingCount: 0, IsLock: 0, SelectSubOptionNum: 99,
      SingularityOptionID: 0, SingularityStep: 0, SingularityLevel: 0,
      OptionList: [10207, 0], SubOptionList: [],
    },
    {
      // Non-gear (no equipment lookup): dropped.
      ItemUID: "2", CharUID: "0", ItemID: 1, Exp: 0, BreakLimitLevel: 0, Quantity: 50,
      SmeltingCount: 0, IsLock: 0, SelectSubOptionNum: 0,
      SingularityOptionID: 0, SingularityStep: 0, SingularityLevel: 0,
      OptionList: [0, 0], SubOptionList: [],
    },
  ],
};

describe("parseInventory", () => {
  it("keeps gear (by equipment table), drops non-gear", () => {
    expect(sample.ItemList.filter((i) => isGear(i, game))).toHaveLength(4);
    expect(parseInventory(sample, undefined, game).gear).toHaveLength(4);
  });

  it("resolves identity + equipment meta", () => {
    const g = parseInventory(sample, undefined, game).gear[0]!;
    expect(g.itemId).toBe(754);
    expect(g.slot).toBe("weapon");
    expect(g.rarity).toBe("unique");
    expect(g.star).toBe(6);
    expect(g.name).toBe("Surefire Greatsword");
    expect(g.setId).toBe("5");
    expect(g.breakthrough).toBe(4);
    expect(g.reforgeCount).toBe(2);
    expect(g.singularityLevel).toBe(0);
    expect(g.ascended).toBe(false);
    expect(g.enhanceLevel).toBe(0); // Exp=0
    expect(g.locked).toBe(true);
  });

  it("resolves substats: in-game LV = Level + 1, value = LV × per-tick", () => {
    const g = parseInventory(sample, undefined, game).gear[0]!;
    // Two real subs + one padding (OptionID=0) → 2 kept.
    expect(g.subs).toHaveLength(2);
    const crit = g.subs.find((s) => s.stat === "critRate")!;
    expect(crit.value).toBe(12); // (3+1) × 30 / 10
    expect(crit.percent).toBe(true);
    expect(crit.ticks).toBe(4); // Level + 1
    expect(crit.reforgeTicks).toBe(2); // 3 - 1 (no +1 here, raw delta)
    const spd = g.subs.find((s) => s.stat === "spd")!;
    expect(spd.value).toBe(3); // (0+1) × 3 — Level=0 is a real proc, not a placeholder
    expect(spd.ticks).toBe(1);
    expect(spd.reforgeTicks).toBe(0);
  });

  it("scales main stat: T4 +0 = base × 1 × 1.20", () => {
    const g = parseInventory(sample, undefined, game).gear[0]!;
    // ATK 200 base × (1 + 0.4*0) × (1 + 0.05*4) = 200 × 1.20 = 240
    expect(g.main[0]).toMatchObject({ stat: "atk", value: 240, percent: false });
  });

  it("Talisman (ooparts) main resolves via BuffTemplet at item's enhanceLevel", () => {
    const inv = parseInventory(sample, undefined, game);
    const tal = inv.gear.find((g) => g.uid === "tal")!;
    expect(tal.slot).toBe("ooparts");
    expect(tal.enhanceLevel).toBe(10); // Exp at the last bucket of ooparts|unique|6 curve
    expect(tal.main).toHaveLength(1);
    // Lv11 row: ST_DMG_BOOST OAT_ADD v=120 → 12% DMG_UP (percent, ÷10).
    expect(tal.main[0]).toMatchObject({ stat: "dmgUp", value: 12, percent: true });
  });

  it("EFF on accessory main is FLAT (OAT_ADD → not percent)", () => {
    const inv = parseInventory(sample, undefined, game);
    const od = inv.gear.find((g) => g.uid === "od")!;
    expect(od.slot).toBe("accessory");
    expect(od.main).toHaveLength(1);
    expect(od.main[0]).toMatchObject({ stat: "eff", value: 21, percent: false });
  });

  it("scales main + subs: T4 +15 ascended Surefire pinned to in-game readout", () => {
    const g = parseInventory(sample, undefined, game).gear[1]!;
    expect(g.ascended).toBe(true);
    expect(g.enhanceLevel).toBe(15);
    expect(g.singularityLevel).toBe(5);
    // Main: 200 × (1 + 0.4*10 + 0.15 + 0.6) × 1.20 = 200 × 6.90 = 1380
    expect(g.main[0]).toMatchObject({ stat: "atk", value: 1380, percent: false });
    // Subs pinned to the user-screenshot validation: Crit LV6 = 18%, SPD LV4 = 12
    const crit = g.subs.find((s) => s.stat === "critRate")!;
    expect(crit.value).toBe(18);
    const spd = g.subs.find((s) => s.stat === "spd")!;
    expect(spd.value).toBe(12);
  });
});

describe("projectMainToCeiling", () => {
  // The +0 weapon (main ATK 240) and its +15-ascended twin (ATK 1380) are
  // pinned to the real in-game readout above — so projecting the +0 piece to
  // the ascended ceiling must reproduce exactly 1380 (re-scaled from the
  // parsed `rawBase`, against ground truth).
  const ASCENDED = { enhanceLevel: 15, ascended: true, singularityLevel: 5 };
  const CLASSIC = { enhanceLevel: 10, ascended: false, singularityLevel: 0 };

  it("projects a +0 main to the +15 ascended ceiling, matching the parsed +15 piece", () => {
    const base = parseInventory(sample, undefined, game).gear[0]!; // +0, ATK 240
    const projected = projectMainToCeiling(base, game, ASCENDED);
    expect(projected.main[0]).toMatchObject({ stat: "atk", value: 1380 });
    expect(projected.enhanceLevel).toBe(15);
    expect(projected.ascended).toBe(true);
  });

  it("projects a +0 main to the +10 classic ceiling (mult 5×1.20)", () => {
    const base = parseInventory(sample, undefined, game).gear[0]!; // +0, ATK 240
    const projected = projectMainToCeiling(base, game, CLASSIC);
    // 240 / 1.20 × (1 + 0.4*10) × 1.20 = 240 × 5 = 1200
    expect(projected.main[0]).toMatchObject({ stat: "atk", value: 1200 });
    expect(projected.enhanceLevel).toBe(10);
  });

  it("never downgrades: a +15 ascended piece previewed as classic is untouched", () => {
    const asc = parseInventory(sample, undefined, game).gear[1]!; // +15 ascended, ATK 1380
    const projected = projectMainToCeiling(asc, game, CLASSIC);
    expect(projected).toBe(asc); // identity — no change
    expect(projected.main[0]).toMatchObject({ stat: "atk", value: 1380 });
  });

  it("leaves Talisman (ooparts) mains untouched (enhance doesn't scale them)", () => {
    const tal = parseInventory(sample, undefined, game).gear.find((g) => g.uid === "tal")!;
    expect(projectMainToCeiling(tal, game, ASCENDED)).toBe(tal); // identity
  });
});

describe("EE level-gated passive — Fatal's Eclipse (2000078), the one IOT_STAT EE unique", () => {
  // Committed contract: ee-passives.json carries it since outerpedia's C20.
  const eeGame: GameData = {
    ...game,
    equipment: { ...game.equipment, "2000078": equipmentJson["2000078"] as GameData["equipment"][string] },
    eePassives: eePassivesJson as GameData["eePassives"],
    enhance: enhanceJson as GameData["enhance"],
  };
  const curve = eeGame.enhance.expCurves["exclusive|unique|6"]!;
  const eclipse = (level: number): RawUserItem => ({
    ItemList: [{
      ItemUID: `ee${level}`, CharUID: "0", ItemID: 2000078, Exp: curve[level]!, BreakLimitLevel: 0, Quantity: 1,
      SmeltingCount: 0, IsLock: 0, SelectSubOptionNum: 0,
      SingularityOptionID: 0, SingularityStep: 0, SingularityLevel: 0, OptionList: [], SubOptionList: [],
    }],
  });
  const eeMains = (level: number) => {
    const g = parseInventory(eclipse(level), undefined, eeGame).gear[0]!;
    expect(g.enhanceLevel).toBe(level);
    return g.main.filter((m) => m.source === "eePassive");
  };

  it("the contract gates CHD +30 % at +10", () => {
    expect(eeGame.eePassives["2000078"]).toEqual([{ levelThreshold: 10, st: "ST_CRITICAL_DMG_RATE", ap: "OAT_ADD", v: 300 }]);
  });

  it("+9 → no eePassive main", () => {
    expect(eeMains(9)).toEqual([]);
  });

  it("+10 → critDmg 30 %, fromBuff", () => {
    expect(eeMains(10)).toEqual([{ stat: "critDmg", value: 30, percent: true, fromBuff: true, source: "eePassive" }]);
  });
});

describe("EE combat-only main — Accuracy vs <element> (ST_AVOID)", () => {
  // A fake EE whose main option points at the contract's accuracy buff.
  const avoidGame: GameData = {
    ...game,
    options: { ...game.options, "2999101": { buffId: "BID_CEQUIP_MAIN_ACCURACY_FIRE" } },
    equipment: {
      ...game.equipment,
      "2999001": { slot: "exclusive", grade: "unique", star: 6, classLimit: null, setId: null, armorSetId: null, name: "Test EE", mainGroup: null, subGroup: null, image: null, effectIcon: null, armorSetIcon: null, class: null },
    },
    buffs: {
      ...game.buffs,
      "BID_CEQUIP_MAIN_ACCURACY_FIRE": [{ st: "ST_AVOID", ap: "OAT_ADD", v: -30, combatOnly: true, name: "Accuracy vs Earth" }],
    },
  };
  const ee: RawUserItem = {
    ItemList: [{
      ItemUID: "acc", CharUID: "0", ItemID: 2999001, Exp: 0, BreakLimitLevel: 0, Quantity: 1,
      SmeltingCount: 0, IsLock: 0, SelectSubOptionNum: 0,
      SingularityOptionID: 0, SingularityStep: 0, SingularityLevel: 0, OptionList: [2999101], SubOptionList: [],
    }],
  };

  it("keeps the main, flagged combat-only with its contract name", () => {
    const g = parseInventory(ee, undefined, avoidGame).gear[0]!;
    expect(g.main).toEqual([
      { stat: "avoid", value: -30, percent: false, combatOnly: true, name: "Accuracy vs Earth", fromBuff: true, source: "option" },
    ]);
  });
});

describe("presets — PresetOrderList (shape from the decompiled client, no capture yet)", () => {
  const raw = (num: number, favorites = 0, presetType = 0): NonNullable<RawUserItem["PresetList"]> => [{
    PresetType: presetType, Num: num, Name: btoa(`P${num}`), ItemUIDList: [0, 0, 0, 0, 0, 0, 0, 0], Favorites: favorites,
  }];
  const list = [...raw(1), ...raw(2), ...raw(3, 1), ...raw(4, 0, 1)];

  it("a capture without a preset list says so, an empty list doesn't", () => {
    expect(parseInventory({ ItemList: [] })).toMatchObject({ presets: [], presetsUnread: true });
    expect(parseInventory({ ItemList: [], PresetList: [] })).not.toHaveProperty("presetsUnread");
  });

  it("reads each preset's SortOrder by Num; a Num without an entry is 0", () => {
    const inv = parseInventory({
      ItemList: [],
      PresetList: list,
      PresetOrderList: [
        { PresetType: 0, SortOrder: [{ Num: 1, SortOrder: 3 }, { Num: 3, SortOrder: 1 }] },
        { PresetType: 1, SortOrder: [{ Num: 4, SortOrder: 2 }] },
      ],
    });
    expect(inv.presets.map((p) => [p.num, p.name, p.sortOrder, p.presetType, p.favorite])).toEqual([
      [1, "P1", 3, 0, false], [2, "P2", 0, 0, false], [3, "P3", 1, 0, true], [4, "P4", 2, 1, false],
    ]);
  });

  it("an absent list (or entries missing fields) reads as order 0", () => {
    expect(parseInventory({ ItemList: [], PresetList: list }).presets.map((p) => p.sortOrder)).toEqual([0, 0, 0, 0]);
    const loose = parseInventory({ ItemList: [], PresetList: list, PresetOrderList: [{}, { SortOrder: null }, { SortOrder: [{ Num: 2 }] }] });
    expect(loose.presets.map((p) => p.sortOrder)).toEqual([0, 0, 0, 0]);
  });

  it("comparePresets: type, then favorites, then SortOrder descending, then Num", () => {
    const inv = parseInventory({
      ItemList: [],
      PresetList: list,
      PresetOrderList: [{ PresetType: 0, SortOrder: [{ Num: 1, SortOrder: 3 }, { Num: 4, SortOrder: 9 }] }],
    });
    expect([...inv.presets].sort(comparePresets).map((p) => p.num)).toEqual([3, 1, 2, 4]);
  });
});

describe("gem lines (Talisman / EE sockets)", () => {
  // The client computes a sub line as min(OptionValue + Level × OptionFactor,
  // OptionMaxValue); every gem templet has no factor and max = value, so a gem
  // is worth its fixed value whatever the Level the wire carries on its line.
  const gemGame: GameData = {
    ...game,
    options: { ...game.options, "15051": { st: "ST_BUFF_CHANCE", ap: "OAT_RATE", v: 25 } },
    gems: { "15051": { type: "BuffChance", level: 6, st: "ST_BUFF_CHANCE", ap: "OAT_RATE", v: 25 } } as GameData["gems"],
    equipment: {
      ...game.equipment,
      "2000092": { slot: "exclusive", grade: "unique", star: 6, classLimit: null, setId: null, armorSetId: null, name: "EE", mainGroup: "2000092", subGroup: null, image: null, effectIcon: null, armorSetIcon: null, class: null },
    },
  };
  const ee = (lines: Array<{ OptionID: number; Level: number; BaseLevel: number }>): RawUserItem => ({
    ItemList: [{
      ItemUID: "ee", CharUID: "0", ItemID: 2000092, Exp: 0, BreakLimitLevel: 0, Quantity: 1,
      SmeltingCount: 0, IsLock: 0, SelectSubOptionNum: 99,
      SingularityOptionID: 0, SingularityStep: 0, SingularityLevel: 0,
      OptionList: [0, 0], SubOptionList: lines,
    }],
  });

  it("a gem line at Level 2 is worth the same as at Level 0 (ticks 1, no reforge)", () => {
    const leveled = parseInventory(ee([{ OptionID: 15051, Level: 2, BaseLevel: 2 }]), undefined, gemGame).gear[0]!;
    const plain = parseInventory(ee([{ OptionID: 15051, Level: 0, BaseLevel: 0 }]), undefined, gemGame).gear[0]!;
    expect(leveled.subs).toEqual(plain.subs);
    expect(leveled.subs[0]).toMatchObject({ stat: "eff", value: 2.5, percent: true, ticks: 1, reforgeTicks: 0 });
    expect(leveled.gemSlots).toEqual([15051, 0, 0, 0, 0]);
  });

  it("a gear substat (16xxxx) keeps its Level as ticks", () => {
    const w = parseInventory(sample, undefined, gemGame).gear[0]!;
    expect(w.subs[0]).toMatchObject({ stat: "critRate", ticks: 4, reforgeTicks: 2 });
    expect(w.subs[0]!.value).toBeCloseTo(12);
  });
});

describe("levelFromExp — template enchant cost rate (ItemEnchantCostRate)", () => {
  // Client: `RequireExp(column, rate)` = (int)((float)threshold × ((float)rate × 0.001f)),
  // the raw curve when the rate is ≤ 0. Curve = the committed weapon|unique|5 one.
  const enhance = enhanceJson as GameData["enhance"];
  const festival = { ...(equipmentJson["645"] as GameData["equipment"][string]) };
  const plain: GameData["equipment"][string] = { ...festival, enchantCostRate: undefined };

  it("the committed contract carries the rates (Festival weapon 645: 300, beginner weapon 650: 500)", () => {
    expect(festival.enchantCostRate).toBe(300);
    expect((equipmentJson["650"] as GameData["equipment"][string]).enchantCostRate).toBe(500);
  });

  it("rate 300: Exp 3 750 is +10 (raw curve would read +6), thresholds truncated", () => {
    expect(levelFromExp(festival, enhance, 3750)).toBe(10);
    expect(levelFromExp(festival, enhance, 3749)).toBe(9);
    expect(levelFromExp(festival, enhance, 67)).toBe(1); // 225 × 0.3 = 67.5 → 67
    expect(levelFromExp(festival, enhance, 66)).toBe(0);
    expect(levelFromExp(plain, enhance, 3750)).toBe(6);
  });

  it("rate 500: 6 250 is +10, 3 100 is +8", () => {
    const beginner = { ...festival, enchantCostRate: 500 };
    expect(levelFromExp(beginner, enhance, 6250)).toBe(10);
    expect(levelFromExp(beginner, enhance, 6249)).toBe(9);
    expect(levelFromExp(beginner, enhance, 3100)).toBe(8);
    expect(levelFromExp(beginner, enhance, 112)).toBe(1); // 225 × 0.5 = 112.5 → 112
  });

  it("no rate (or 0): the raw curve", () => {
    expect(levelFromExp(plain, enhance, 12500)).toBe(10);
    expect(levelFromExp(plain, enhance, 12499)).toBe(9);
    expect(levelFromExp({ ...plain, enchantCostRate: 0 }, enhance, 3750)).toBe(6);
  });

  it("parseInventory reads a Festival weapon at Exp 3 750 as +10, main ×5", () => {
    const g: GameData = { ...game, enhance, equipment: { ...game.equipment, "645": festival } };
    const piece = parseInventory({
      ItemList: [{
        ItemUID: "fest", CharUID: "0", ItemID: 645, Exp: 3750, BreakLimitLevel: 0, Quantity: 1,
        SmeltingCount: 0, IsLock: 0, SelectSubOptionNum: 0,
        SingularityOptionID: 0, SingularityStep: 0, SingularityLevel: 0, OptionList: [24], SubOptionList: [],
      }],
    }, undefined, g).gear[0]!;
    expect(piece.enhanceLevel).toBe(10);
    expect(piece.main[0]).toMatchObject({ stat: "atk", value: 1000 }); // 200 × (1 + 0.4 × 10)
  });
});

describe("EE Hit AP / Kill AP line (m_ExclusiveStatOption) from +1", () => {
  // Committed contract rows: 20001 = ST_HIT_AP ×1 cap 10, 20002 = ST_KILL_AP ×2 cap 20.
  const optionsAll = optionsJson as GameData["options"];
  const eeGame: GameData = {
    ...game,
    options: { ...game.options, "20001": optionsAll["20001"]!, "20002": optionsAll["20002"]! },
    equipment: {
      ...game.equipment,
      "2000001": equipmentJson["2000001"] as GameData["equipment"][string],
      "2000002": equipmentJson["2000002"] as GameData["equipment"][string],
    },
    enhance: enhanceJson as GameData["enhance"],
  };
  const curve = eeGame.enhance.expCurves["exclusive|unique|6"]!;
  const ee = (itemId: number, optionId: number, level: number) => parseInventory({
    ItemList: [{
      ItemUID: `ee${level}`, CharUID: "0", ItemID: itemId, Exp: curve[level]!, BreakLimitLevel: 0, Quantity: 1,
      SmeltingCount: 0, IsLock: 0, SelectSubOptionNum: 0,
      SingularityOptionID: 0, SingularityStep: 0, SingularityLevel: 0, OptionList: [optionId], SubOptionList: [],
    }],
  }, undefined, eeGame).gear[0]!;
  const apLine = (itemId: number, optionId: number, level: number) => {
    const g = ee(itemId, optionId, level);
    expect(g.enhanceLevel).toBe(level);
    return g.main.filter((m) => m.stat === "hitAp" || m.stat === "killAp");
  };

  it("the committed contract carries st / ap / f / max on the EE main rows", () => {
    expect(optionsAll["20001"]).toMatchObject({ st: "ST_HIT_AP", ap: "OAT_ADD", f: 1, max: 10 });
    expect(optionsAll["20002"]).toMatchObject({ st: "ST_KILL_AP", ap: "OAT_ADD", f: 2, max: 20 });
  });

  it("+0 → no line", () => {
    expect(apLine(2000002, 20002, 0)).toEqual([]);
  });

  it("+3 → Kill AP +6, combat-only (off the sheet and the CP)", () => {
    expect(apLine(2000002, 20002, 3)).toEqual([{ stat: "killAp", value: 6, percent: false, source: "option", combatOnly: true }]);
  });

  it("the cap holds: Kill AP +20 at +10, Hit AP +10 at +10", () => {
    expect(apLine(2000002, 20002, 10)).toEqual([{ stat: "killAp", value: 20, percent: false, source: "option", combatOnly: true }]);
    expect(apLine(2000001, 20001, 10)).toEqual([{ stat: "hitAp", value: 10, percent: false, source: "option", combatOnly: true }]);
    expect(apLine(2000001, 20001, 4)).toEqual([{ stat: "hitAp", value: 4, percent: false, source: "option", combatOnly: true }]);
  });

  it("an IOT_BUFF row without the fields (older table) adds no line", () => {
    const old: GameData = { ...eeGame, options: { ...eeGame.options, "20002": { buffId: "BID_CEQUIP_MAIN_DMG_DARK" } } };
    const g = parseInventory({
      ItemList: [{
        ItemUID: "old", CharUID: "0", ItemID: 2000002, Exp: curve[5]!, BreakLimitLevel: 0, Quantity: 1,
        SmeltingCount: 0, IsLock: 0, SelectSubOptionNum: 0,
        SingularityOptionID: 0, SingularityStep: 0, SingularityLevel: 0, OptionList: [20002], SubOptionList: [],
      }],
    }, undefined, old).gear[0]!;
    expect(g.main.filter((m) => m.stat === "killAp")).toEqual([]);
  });
});

describe("a fused hero's skill levels", () => {
  const raw = (over: object) => ({ CharList: [{ CharUID: "1", CharID: 2000003, TransStar: 9, IsLock: 0, Exp: 0, LevelMaxStep: 0, TrustExp: 0, First: 3, Second: 3, Ultimate: 4, ChainPassive: 3, ...over }] }) as unknown as RawUserCharacter;
  const skills = (over: object) => parseInventory({ ItemList: [] }, raw(over)).characters[0]!;

  it("are the Core Fusion tier's, the captured ones kept aside", () => {
    const c = skills({ FusionCharID: 2700003, FusionLevel: 5 });
    expect(c.skills).toEqual({ first: 5, second: 5, ultimate: 5, chainPassive: 5 });
    expect(c.ownSkills).toEqual({ first: 3, second: 3, ultimate: 4, chainPassive: 3 });
    expect(skills({ FusionCharID: 2700003, FusionLevel: 1 }).skills.ultimate).toBe(1);
  });

  it("stay the captured ones without a fusion", () => {
    expect(skills({})).toMatchObject({ skills: { first: 3, second: 3, ultimate: 4, chainPassive: 3 } });
    expect(skills({}).ownSkills).toBeUndefined();
  });
});

describe("gear the tables don't know, and gear fed at +0", () => {
  const raw = (over: object) => ({
    ItemUID: "1", CharUID: "0", ItemID: 754, Exp: 0, BreakLimitLevel: 0, Quantity: 1, SmeltingCount: 0, IsLock: 0,
    SelectSubOptionNum: 0, SingularityOptionID: 0, SingularityStep: 0, SingularityLevel: 0, OptionList: [24], SubOptionList: [], ...over,
  });
  const parse = (...items: object[]) => parseInventory({ ItemList: items } as unknown as RawUserItem, undefined, game);

  it("counts the unknown pieces with stats, not a stackable nor a known item", () => {
    const inv = parse(raw({}), raw({ ItemID: 999999 }), raw({ ItemID: 999998, OptionList: [0] }));
    expect(inv.gear).toHaveLength(1);
    expect(inv.unknownGear).toBe(1);
    expect(parse(raw({}))).not.toHaveProperty("unknownGear");
  });

  it("marks a +0 piece holding some experience", () => {
    expect(parse(raw({ Exp: 100 })).gear[0]).toMatchObject({ enhanceLevel: 0, fed: true });
    expect(parse(raw({ Exp: 450 })).gear[0]).not.toHaveProperty("fed");
    expect(parse(raw({})).gear[0]).not.toHaveProperty("fed");
  });
});
