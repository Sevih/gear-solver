// Captures of game client 1.4.23 (patch of 2026-12-08), built by hand from the
// decompiled client — no real 1.4.23 capture yet:
// - `WSItemData.SingularityOptionID` is renamed `SpecialOptionID`; older
//   captures keep the old name, both are read.
// - On a Chaos module (`ITS_EQUIP_CHAOS_MODULE`) `SpecialOptionID` is the
//   module's Unique Effect, never a singularity option.
// - Without `chaos-equipment.json` (a cache synced before it), Chaos reactor /
//   module are left out of the inventory, never an unknown piece nor an error;
//   with it, they are read (last block). Astral Prisms always stay out.
// - `WSItemPresetData.ItemUIDList` grows to 10 (Chaos reactor and module after
//   the 8 regular slots, `CCharacterData.EquipSlotOrder`): the 8 first are kept.
// - A sub option the game data doesn't know is left out, as the client does.
import { describe, expect, it } from "vitest";
import { isGear, parseGearPiece, parseInventory, PRESET_GEAR_SLOTS, withPersonalGift } from "../src/parse.js";
import type { RawItem, RawPreset } from "../src/raw.js";
import type { GameData } from "../src/gamedata.js";
import type { Character, Inventory } from "../src/types.js";

const SING = 300121;
const REACTOR = 9100001; // made-up ids: the contract doesn't list Chaos items
const MODULE = 9100002;
const PRISM = 9100003;

const game = {
  options: {
    "160009": { st: "ST_CRITICAL_RATE", ap: "OAT_ADD", v: 30 },
    "160013": { st: "ST_SPEED", ap: "OAT_ADD", v: 3 },
    "10207": { buffId: "BID_ITEM_STAT_OOPARTS_DMG_6" }, // known IOT_BUFF row: toRolled can't resolve it
  },
  equipment: {
    "754": { slot: "weapon", grade: "unique", star: 6, classLimit: null, setId: "5", armorSetId: null, name: "Surefire Greatsword", mainGroup: "1,1001", subGroup: "101", image: null, effectIcon: null, armorSetIcon: null, class: "Striker" },
  },
  gems: {},
  singularityOptions: {
    [String(SING)]: { st: "ST_DMG_BOOST", ap: "OAT_ADD", v: 120, name: "DMG Increase", desc: null, combatOnly: false },
  },
  equipmentPassives: {},
  eePassives: {},
  buffs: {},
} as unknown as GameData;

const item = (over: Partial<RawItem>): RawItem => ({
  ItemUID: "u", CharUID: "0", ItemID: 754, Exp: 0, BreakLimitLevel: 0, Quantity: 1,
  SmeltingCount: 0, IsLock: 0, SelectSubOptionNum: 99,
  SingularityStep: 0, SingularityLevel: 0, OptionList: [], SubOptionList: [],
  ...over,
});
const ascended = { SingularityStep: 1, SingularityLevel: 5 };
const singularity = (it: RawItem) => parseGearPiece(it, game).main.filter((m) => m.source === "singularity");
const SING_MAIN = [{ stat: "dmgUp", value: 12, percent: true, fromBuff: true, source: "singularity", name: "DMG Increase", desc: null, combatOnly: false }];

describe("singularity passive — SpecialOptionID (1.4.23) and SingularityOptionID (older captures)", () => {
  it("SpecialOptionID alone → the singularity passive", () => {
    expect(singularity(item({ ...ascended, SpecialOptionID: SING, SelectOptionNum: 99, DurabilityUseCount: 0 }))).toEqual(SING_MAIN);
  });

  it("SingularityOptionID alone → unchanged", () => {
    expect(singularity(item({ ...ascended, SingularityOptionID: SING }))).toEqual(SING_MAIN);
  });

  it("neither, or 0 → no passive", () => {
    expect(singularity(item(ascended))).toEqual([]);
    expect(singularity(item({ ...ascended, SpecialOptionID: 0 }))).toEqual([]);
  });
});

describe("Chaos equipment and Astral Prisms — left out without chaos-equipment.json", () => {
  const module = item({ ItemUID: "mod", ItemID: MODULE, CharUID: "77", SpecialOptionID: SING, OptionList: [160009], SubOptionList: [{ OptionID: 0, Level: 0, BaseLevel: 0 }] });
  const reactor = item({ ItemUID: "rea", ItemID: REACTOR, CharUID: "77", OptionList: [160013], SubOptionList: [{ OptionID: 15001, Level: 0, BaseLevel: 0 }, { OptionID: 0, Level: 0, BaseLevel: 0 }, { OptionID: 0, Level: 0, BaseLevel: 0 }], DurabilityUseCount: 3 });
  const prism = item({ ItemUID: "pri", ItemID: PRISM, Quantity: 4 });
  const weapon = item({ ItemUID: "w", ...ascended, SpecialOptionID: SING });
  const raw = { ItemList: [module, reactor, prism, weapon] };

  it("a Chaos module whose SpecialOptionID is also a singularity option gets no passive", () => {
    expect(singularity(module)).toEqual([]);
    expect(isGear(module, game)).toBe(false);
  });

  it("reactor, module and prism stay out of the inventory; the weapon keeps its passive", () => {
    const inv = parseInventory(raw, undefined, game);
    expect(inv.gear.map((g) => g.uid)).toEqual(["w"]);
    expect(inv.gear[0]!.main.filter((m) => m.source === "singularity")).toEqual(SING_MAIN);
  });

  it("a contract listing them under a slot the engine doesn't model still leaves them out", () => {
    const later = { ...game, equipment: { ...game.equipment, [String(MODULE)]: { ...game.equipment["754"]!, slot: "chaosModule" } } } as GameData;
    expect(isGear(module, later)).toBe(false);
    expect(parseGearPiece(module, later).main.filter((m) => m.source === "singularity")).toEqual([]);
  });

  it("without game data: no error, a prism (no SubOptionList) is left out", () => {
    const bare = { ItemList: [...raw.ItemList, item({ ItemUID: "nul", ItemID: MODULE, OptionList: null, SubOptionList: [{ OptionID: 0, Level: 0, BaseLevel: 0 }] } as unknown as Partial<RawItem>)] };
    const inv = parseInventory(bare);
    expect(inv.gear.map((g) => g.uid)).not.toContain("pri");
    expect(inv.gear.every((g) => g.slot === null && g.main.every((m) => m.source !== "singularity"))).toBe(true);
  });
});

describe("presets — 10 slots since 1.4.23", () => {
  const preset = (ItemUIDList: number[]): RawPreset => ({ PresetType: 0, Num: 1, Name: btoa("P1"), ItemUIDList, Favorites: 0 });

  it("the 8 first entries keep their meaning, the Chaos reactor and module are read apart", () => {
    const inv = parseInventory({ ItemList: [], PresetList: [preset([11, 12, 13, 14, 15, 16, 17, 18, 19, 20])] });
    expect(PRESET_GEAR_SLOTS).toBe(8);
    expect(inv.presets[0]!.itemUids).toEqual(["11", "12", "13", "14", "15", "16", "17", "18"]);
    expect(inv.presets[0]!.chaosUids).toEqual(["19", "20"]);
  });

  it("an 8-entry list (older captures) is unchanged, no Chaos piece", () => {
    const inv = parseInventory({ ItemList: [], PresetList: [preset([11, 0, 0, 0, 0, 0, 0, 18])] });
    expect(inv.presets[0]!.itemUids).toEqual(["11", "0", "0", "0", "0", "0", "0", "18"]);
    expect(inv.presets[0]!.chaosUids).toEqual(["0", "0"]);
  });
});

describe("a sub option unknown to the game data", () => {
  const subs = [
    { OptionID: 160009, Level: 1, BaseLevel: 0 },
    { OptionID: 169999, Level: 2, BaseLevel: 1 },
    { OptionID: 160013, Level: 0, BaseLevel: 0 },
  ];

  it("is left out, without error, as the client does", () => {
    const g = parseGearPiece(item({ SubOptionList: subs }), game);
    expect(g.subs.map((s) => [s.stat, s.value, s.ticks])).toEqual([["critRate", 6, 2], ["spd", 3, 1]]);
  });

  it("a KNOWN option that doesn't resolve (IOT_BUFF row) stays a 0 placeholder; an unknown one is left out", () => {
    const g = parseGearPiece(item({ SubOptionList: [{ OptionID: 10207, Level: 1, BaseLevel: 0 }, { OptionID: 169999, Level: 0, BaseLevel: 0 }] }), game);
    expect(g.subs.map((s) => [s.value, s.ticks])).toEqual([[0, 2]]);
  });

  it("without game data every line stays a 0 placeholder (its ticks still show)", () => {
    expect(parseGearPiece(item({ SubOptionList: subs })).subs.map((s) => [s.value, s.ticks])).toEqual([[0, 2], [0, 3], [0, 1]]);
  });
});

// Chaos equipment read through `chaos-equipment.json` (outerpedia datagen,
// 1.11.804). Ids, lines and values from the tables; the items from a capture
// of the fixe (user_item.json, 11/12).
describe("Chaos equipment — with chaos-equipment.json", () => {
  const chaosGame = {
    ...game,
    options: {
      ...game.options,
      "320019": { st: "ST_DEF", ap: "OAT_RATE", v: 40 },
      "320004": { st: "ST_ATK", ap: "OAT_RATE", v: 140 },
      "320141": { buffId: "BID_CHAOS_REACTOR_ELEMENT_FIRE_DMG_REDUCE_1" },
    },
    buffs: {
      BID_CHAOS_REACTOR_ELEMENT_FIRE_DMG_REDUCE_1: [{ st: "ST_DMG_REDUCE_RATE", ap: "OAT_ADD", v: 400, combatOnly: true, name: "Damage Reduction Against Fire Targets", targetElement: "CET_FIRE" }],
    },
    items: {
      "300000": { name: "Chaos Reactor", icon: "TI_Reactor_Attack", itemType: "IT_EQUIP", itemSubType: "ITS_EQUIP_CHAOS_REACTOR", grade: "IG_UNIQUE", canSell: true, sellPrice: 20000 },
      "310001": { name: "Defender Module", icon: "TI_Module_Defence", itemType: "IT_EQUIP", itemSubType: "ITS_EQUIP_CHAOS_MODULE", grade: "IG_UNIQUE", canSell: true, sellPrice: 20000 },
    },
    chaosEquipment: {
      reactors: { "300000": { grade: "IG_UNIQUE", slots: ["32000", "32000", "32000"] } },
      reactorGroups: { "32000": [{ id: "320004", grade: 4, weight: 27 }, { id: "320019", grade: 9, weight: 112 }, { id: "320141", grade: 1, weight: 5 }] },
      modules: {
        "310000": { grade: "IG_UNIQUE", classLimit: "CCT_ATTACKER", group: "33000" },
        "310001": { grade: "IG_UNIQUE", classLimit: "CCT_DEFENDER", group: "33100" },
      },
    },
    chaosModuleOptions: {
      "331011": {
        group: "33100", classLimit: "CCT_DEFENDER", effect: "UO_MODULE_DEFFENDER_02", level: 1, weight: 25, buffId: "BID_CHAOS_MODULE_DEFENDER_02_1",
        name: "Module Effects", desc: "Reduces damage taken by <color=#0D99DA>50%</color>.", combatOnly: false,
        combatEffects: [{ buffId: "BID_CHAOS_MODULE_DEFENDER_02_1", type: "BT_STAT_PREMIUM", st: "ST_DMG_REDUCE_RATE", ap: "OAT_ADD", v: 500, target: "ME" }],
      },
      "330010": {
        group: "33000", classLimit: "CCT_ATTACKER", effect: "UO_MODULE_ATTACKER_01", level: 10, weight: 750, buffId: "BID_CHAOS_MODULE_ATTACKER_01_10",
        name: "Module Effects", desc: "Increases Ultimate Skill damage by <color=#0D99DA>3%</color>.", combatOnly: true,
        combatEffects: [{ buffId: "BID_CHAOS_MODULE_ATTACKER_01_10", type: "BT_DMG", ap: "OAT_RATE", v: 30, target: "ME" }],
      },
    },
  } as unknown as GameData;
  const pad = { OptionID: 0, Level: 0, BaseLevel: 0 };
  const reactor = item({
    ItemUID: "6166829587", CharUID: "6010732059", ItemID: 300000, IsLock: 1, SelectOptionNum: 99, SpecialOptionID: 0, DurabilityUseCount: 1,
    OptionList: [320019, 320004, 320141], SubOptionList: [{ OptionID: 16102, Level: 0, BaseLevel: 0 }, pad, pad, pad, pad],
  });
  const defModule = item({ ItemUID: "m1", CharUID: "6010732059", ItemID: 310001, SpecialOptionID: 331011, OptionList: [0, 0, 0], SubOptionList: [{ OptionID: 16315, Level: 0, BaseLevel: 0 }, pad, pad, pad, pad] });
  const atkModule = item({ ItemUID: "m2", ItemID: 310000, SpecialOptionID: 330010, OptionList: [0, 0, 0], SubOptionList: [pad, pad, pad, pad, pad] });

  it("a reactor: its lines at table value, the ELEM line combat-only with its target element", () => {
    const g = parseGearPiece(reactor, chaosGame);
    expect(isGear(reactor, chaosGame)).toBe(true);
    expect(g).toMatchObject({ slot: "chaosReactor", rarity: "unique", name: "Chaos Reactor", equippedBy: "6010732059", locked: true, enhanceLevel: 0, star: null, subs: [] });
    expect(g.main).toEqual([
      { stat: "defPct", value: 4, percent: true, source: "option", chaosGrade: 9 },
      { stat: "atkPct", value: 14, percent: true, source: "option", chaosGrade: 4 },
      { stat: "dmgReduce", value: 40, percent: true, fromBuff: true, source: "option", combatOnly: true, name: "Damage Reduction Against Fire Targets", targetElement: "CET_FIRE", chaosGrade: 1 },
    ]);
  });

  it("a line rolled before a patch moved the reactor's groups keeps its rank; the reactor's own groups come first", () => {
    const chaos = chaosGame.chaosEquipment!;
    const ranksWith = (moved: string) => parseGearPiece(reactor, {
      ...chaosGame,
      chaosEquipment: { ...chaos, reactors: { "300000": { ...chaos.reactors["300000"]!, slots: ["32000"] } }, reactorGroups: { "30000": [{ id: "320019", grade: 6, weight: 1 }], "32000": chaos.reactorGroups["32000"]!.filter((x) => x.id !== moved) } },
    } as GameData).main.map((m) => m.chaosGrade);
    expect(ranksWith("320019")).toEqual([6, 4, 1]);
    expect(ranksWith("")).toEqual([9, 4, 1]);
  });

  it("a module effect keeps its rank when the table carries it, not its level (335001: level 1, rank 6)", () => {
    const game = {
      ...chaosGame,
      chaosModuleOptions: { "335001": { ...chaosGame.chaosModuleOptions!["330010"]!, group: "33500", level: 1, grade: 6 } },
    } as GameData;
    const g = parseGearPiece(item({ ItemUID: "m5", ItemID: 310000, SpecialOptionID: 335001, OptionList: [0, 0, 0], SubOptionList: [pad, pad, pad, pad, pad] }), game);
    expect(g.chaosEffect).toMatchObject({ level: 1, grade: 6 });
    expect(parseGearPiece(atkModule, chaosGame).chaosEffect).not.toHaveProperty("grade");
  });

  it("a module whose effect lands on the sheet: a fromBuff main, plus its effect", () => {
    const g = parseGearPiece(defModule, chaosGame);
    expect(g).toMatchObject({ slot: "chaosModule", classLimit: "CCT_DEFENDER", subs: [] });
    expect(g.main).toEqual([{ stat: "dmgReduce", value: 50, percent: true, fromBuff: true, source: "chaosModule", name: "Module Effects", desc: "Reduces damage taken by <color=#0D99DA>50%</color>." }]);
    expect(g.chaosEffect).toEqual({ effect: "UO_MODULE_DEFFENDER_02", level: 1, name: "Module Effects", desc: "Reduces damage taken by <color=#0D99DA>50%</color>.", combatOnly: false });
  });

  it("a combat-only module effect: described, no main; never a singularity passive", () => {
    const g = parseGearPiece(atkModule, chaosGame);
    expect(g.main).toEqual([]);
    expect(g.chaosEffect).toMatchObject({ effect: "UO_MODULE_ATTACKER_01", level: 10, combatOnly: true });
    expect(g.main.some((m) => m.source === "singularity")).toBe(false);
  });

  it("the damage of a module effect, on the attacks it names; none when they aren't known", () => {
    const of = (e: object) => parseGearPiece(atkModule, {
      ...chaosGame,
      chaosModuleOptions: { "330010": { ...chaosGame.chaosModuleOptions!["330010"]!, combatEffects: [{ buffId: "b", type: "BT_DMG", ap: "OAT_RATE", v: 250, target: "ME", ...e }] } },
    } as GameData).chaosEffect!.dmg;
    expect(of({ skills: ["S3"] })).toEqual([{ value: 250, skills: ["S3"] }]);
    expect(of({ cond: "CASTER_SKILL_RANGE_ALL" })).toEqual([{ value: 250, range: "ALL" }]);
    expect(of({ cond: "CASTER_SKILL_RANGE_SINGLE" })).toEqual([{ value: 250, range: "SINGLE" }]);
    expect(of({ cond: "TARGET_UNDER_COMPARE_TO_STAT_CASTER", condStat: "ST_ATK" })).toEqual([{ value: 250, atLeast: "atk" }]);
    expect(of({ cond: "TARGET_UNDER_COMPARE_TO_STAT_CASTER", condStat: "ST_BUFF_CHANCE" })).toEqual([{ value: 250, atLeast: "eff" }]);
    // A table older than the fields, the Dual Attack, an unknown condition, fixed damage.
    for (const e of [{}, { dualOnly: true }, { cond: "TARGET_UNDER_COMPARE_TO_STAT_CASTER" }, { cond: "OWNER_KILL", skills: ["S1"] }, { type: "BT_REVERSE_HEAL_BASED_TARGET", skills: ["S1"] }]) expect(of(e)).toBeUndefined();
  });

  it("parseInventory keeps them beside the gear; a prism stays out", () => {
    const inv = parseInventory({ ItemList: [reactor, defModule, atkModule, item({ ItemUID: "pri", ItemID: 16102, Quantity: 4 }), item({ ItemUID: "w" })] }, undefined, chaosGame);
    expect(inv.gear.map((g) => [g.uid, g.slot])).toEqual([["6166829587", "chaosReactor"], ["m1", "chaosModule"], ["m2", "chaosModule"], ["w", "weapon"]]);
  });

  it("Astral Prisms: read beside the piece, level = prisms of the element, never on the sheet", () => {
    const lv = (type: string, st: string, ap: string) => [50, 62, 75].map((v) => ({ st, ap, v, combatOnly: true, type }));
    const withPrisms = {
      ...chaosGame,
      buffs: {
        ...chaosGame.buffs,
        BID_ASTRAL_PRISM_SINGULARITY_ATK: lv("BT_STAT_SINGULARITY", "ST_ATK", "OAT_RATE"),
        BID_ASTRAL_PRISM_SINGULARITY_DEF: lv("BT_STAT_SINGULARITY", "ST_DEF", "OAT_RATE"),
        BID_ASTRAL_PRISM_CHAOS_LIFT_HP: lv("BT_STAT_CHAOS_LIFT", "ST_HP", "OAT_RATE"),
      },
      chaosEquipment: {
        ...chaosGame.chaosEquipment!,
        prisms: {
          "16101": { item: "16101", element: "CET_FIRE", buffId: "BID_ASTRAL_PRISM_SINGULARITY_ATK" },
          "16102": { item: "16102", element: "CET_FIRE", buffId: "BID_ASTRAL_PRISM_SINGULARITY_DEF" },
          "16315": { item: "16315", element: "CET_WATER", buffId: "BID_ASTRAL_PRISM_CHAOS_LIFT_HP" },
        },
      },
    } as unknown as GameData;
    const sub = (OptionID: number) => ({ OptionID, Level: 0, BaseLevel: 0 });
    const g = parseGearPiece({ ...reactor, SubOptionList: [sub(16101), sub(16315), sub(16102), pad, pad] }, withPrisms);
    expect(g.prisms).toEqual([
      { itemId: 16101, element: "CET_FIRE", level: 2, content: "BT_STAT_SINGULARITY", stat: "atkPct", value: 6.2, percent: true },
      { itemId: 16315, element: "CET_WATER", level: 1, content: "BT_STAT_CHAOS_LIFT", stat: "hpPct", value: 5, percent: true },
      { itemId: 16102, element: "CET_FIRE", level: 2, content: "BT_STAT_SINGULARITY", stat: "defPct", value: 6.2, percent: true },
    ]);
    // The sheet lines are the reactor's alone, as without the table.
    expect(g.main).toEqual(parseGearPiece(reactor, chaosGame).main);
    expect(g.subs).toEqual([]);
    // Without the prisms table: none read.
    expect(parseGearPiece(reactor, chaosGame).prisms).toBeUndefined();
    // More prisms of one element than the buff has levels: value and level stop at the last one.
    const four = parseGearPiece({ ...reactor, SubOptionList: [sub(16101), sub(16102), sub(16101), sub(16102), pad] }, withPrisms);
    expect(four.prisms!.map((p) => [p.level, p.value])).toEqual([[3, 7.5], [3, 7.5], [3, 7.5], [3, 7.5]]);
  });

  it("a module with an unknown SpecialOptionID: no effect, no error", () => {
    const g = parseGearPiece({ ...defModule, SpecialOptionID: 399999 }, chaosGame);
    expect(g.main).toEqual([]);
    expect(g.chaosEffect).toBeUndefined();
  });
});

describe("/gift/info PersonalGiftList: the Personal Gift levels of each hero", () => {
  const hero = (uid: string, charId: number): Character => ({
    uid, charId, name: null, stars: 6, locked: false, exp: 0, levelMaxStep: 0, trustExp: 0,
    skills: { first: 1, second: 1, ultimate: 1, chainPassive: 1 }, fusionCharId: 0, fusionLevel: 0,
  });
  const inv: Inventory = { gear: [], presets: [], characters: [hero("a", 2000093), hero("b", 2000118), hero("c", 2000001)] };
  // The capture of 12/12 08:54 (fixe), as is.
  const LIST = [
    { CharID: 2000093, GiftID: 1001, Level: 1 }, { CharID: 2000093, GiftID: 1005, Level: 1 },
    { CharID: 2000118, GiftID: 1006, Level: 1 }, { CharID: 2000118, GiftID: 1009, Level: 1 },
  ];

  it("levels by node on the hero with that CharID; a hero the list doesn't name gets none", () => {
    const out = withPersonalGift(inv, LIST);
    expect(out.characters.map((c) => c.personalGift)).toEqual([
      { "1001": 1, "1005": 1 },
      { "1006": 1, "1009": 1 },
      undefined,
    ]);
    expect(inv.characters[0]!.personalGift).toBeUndefined();
  });

  it("a Core Fusion hero: rows under the base CharID, else under fusionCharId, never both (R-074)", () => {
    const fused = (uid: string, charId: number, fusionCharId: number): Character => ({ ...hero(uid, charId), fusionCharId, fusionLevel: 1 });
    const cf: Inventory = { gear: [], presets: [], characters: [fused("v", 2000037, 2700037)] };
    const levelsOf = (list: { CharID: number; GiftID: number; Level: number }[]) =>
      withPersonalGift(cf, list).characters[0]!.personalGift;
    expect(levelsOf([{ CharID: 2000037, GiftID: 1001, Level: 2 }])).toEqual({ "1001": 2 });
    expect(levelsOf([{ CharID: 2700037, GiftID: 1001, Level: 3 }])).toEqual({ "1001": 3 });
    expect(levelsOf([
      { CharID: 2000037, GiftID: 1001, Level: 2 },
      { CharID: 2700037, GiftID: 1001, Level: 3 }, { CharID: 2700037, GiftID: 1002, Level: 1 },
    ])).toEqual({ "1001": 2 });
    // A hero that isn't fused never reads another hero's fusion ID rows.
    expect(withPersonalGift(inv, [{ CharID: 0, GiftID: 1001, Level: 1 }]).characters.map((c) => c.personalGift))
      .toEqual([undefined, undefined, undefined]);
  });

  it("no list, an empty list or only Lv 0 rows: the inventory as is", () => {
    expect(withPersonalGift(inv, undefined)).toBe(inv);
    expect(withPersonalGift(inv, [])).toBe(inv);
    expect(withPersonalGift(inv, [{ CharID: 2000093, GiftID: 1005, Level: 0 }])).toBe(inv);
  });
});
