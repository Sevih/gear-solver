/// <reference types="node" />
// The Context's « Buffs in force », and the weapons' and accessories' questions
// under the filters (`givenBuffs.ts`, `targetGear.ts`), on the real tables.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { GameData, GearEffect, GearPiece, Inventory } from "@gear-solver/core";
import { computeFinalStats, type ScalingMap } from "../src/lib/composeBuild.js";
import { launchBuffsOf, launchOf } from "../src/lib/launchBonus.js";
import { precomputeContext } from "../src/lib/solver/engine.js";
import { gearKeys } from "../src/lib/solver/gearEffects.js";
import { GIVEN_BUFFS, readBuffs, sheetBuffsOf, withBuff, withBuffsRead, type DeclaredBuffs } from "../src/lib/solver/givenBuffs.js";
import { computeCheapRatings } from "../src/lib/solver/ratings.js";
import { againstBoss, inFight, resolveTarget, sanitizeTarget, withTargetCounted, type TargetChoice, type TargetHeroDef } from "../src/lib/solver/target.js";
import { targetGearOf } from "../src/lib/solver/targetGear.js";
import type { SolveFilters, SolveRequest } from "../src/lib/solver/types.js";
import { ContextPanel, contextCount, type ContextInput } from "../src/screens/builder/ContextPanel.js";
import { heldInWindow } from "../src/screens/builder/BuilderToolbar.js";

const derived = (f: string): unknown => JSON.parse(readFileSync(new URL(`../../../data/derived/${f}`, import.meta.url), "utf8"));
const EFFECTS = derived("gear-effects.json") as Record<string, GearEffect[]>;
const DS = "dimensional-singularity";
const GAME = {
  gearEffects: EFFECTS,
  bossTargets: { modes: { [DS]: { bosses: {
    b: { element: "CET_WATER", enemies: 1, tiers: { SSS: { def: 1000, dmgRed: 0 } } },
    hard: { element: "CET_WATER", enemies: 1, immune: ["BT_MARKING"], statImmune: ["ST_DEF"], tiers: { SSS: { def: 1000, dmgRed: 0 } } },
  } } } },
  teamBosses: { modes: [{ id: DS, name: "DS", icon: "", bosses: [{ id: "b", name: "B", image: "", windows: [] }, { id: "hard", name: "Hard", image: "", windows: [] }] }] },
} as unknown as GameData;
const hero = { element: "CET_DARK", cls: "CCT_MAGE", bestSkill: { slot: "S3", factor: 1000 }, rotation: { factorPerTurn: 1000, cycle: 2, uses: { S1: 1, S2: 0, S3: 1 }, factors: { S1: 1000, S2: 0, S3: 1000 } } } as TargetHeroDef;
const none = { baseValue: 0, evoValue: 0, awakValue: 0, awakPct: 0, transcendPct: 0, codexPct: 0, buffPct: 0, buffValue: 0 };
const axis = (baseValue: number) => ({ ...none, baseValue });
const scaling = { atk: axis(4000), def: axis(1000), hp: axis(1000), eff: axis(100), res: none, spd: { value: 100, buffPct: 0 } } as unknown as ScalingMap;
const baseline = { spd: 100, chc: 10, chd: 150, pen: 10, dmgInc: 0, dmgRed: 0 };
const piece = (setId: string, slot: "weapon" | "accessory") => ({ uid: setId, slot, setId, breakthrough: 4, main: [], subs: [] }) as unknown as GearPiece;
/** `said`: the buffs in force (`buff:…`) and what the Target keeps. `boss: null`: no target. */
const at = (said: Record<string, number>, pieces: GearPiece[] = [], o: { boss?: string | null; kit?: Parameters<typeof launchBuffsOf>[0]; game?: GameData } = {}) => {
  const is = (buff: boolean) => Object.fromEntries(Object.entries(said).filter(([k]) => k.startsWith("buff:") === buff));
  const buffs = is(true), on = is(false);
  const t = o.boss === null ? null : resolveTarget(o.game ?? GAME, { mode: DS, boss: o.boss ?? "b", ex: null, on }, hero, null, buffs)!;
  const base = { ...baseline, chc: baseline.chc + (sheetBuffsOf(buffs)[0]?.value ?? 0) };
  const f = computeFinalStats(base as never, inFight(scaling, t, buffs), pieces.map((p) => withTargetCounted(p, t)), null);
  const launch = o.kit ? launchOf(launchBuffsOf(o.kit, 9, null), hero as never, t) : undefined;
  return { t, f, r: computeCheapRatings(f, "atk", undefined, false, 1, 1, t, launch) };
};
const ofEffect = (tooltipId: number, slot: "weapon" | "accessory") =>
  piece(Object.keys(EFFECTS).find((id) => (slot === "weapon") === /^[14]0(0|1|2|3)/.test(id) && EFFECTS[id]!.some((e) => e.tooltipId === tooltipId))!, slot);

describe("the buffs in force", () => {
  it("have the values of the game's own named effects", () => {
    const values = new Map(Object.values(EFFECTS).flat().filter((e) => e.tooltipId !== undefined).map((e) => [e.tooltipId!, e.effect === "marked" ? (e.values[0]! - 1000) / 10 : Math.abs(e.values[0]!) / 10]));
    const named = GIVEN_BUFFS.filter((b) => b.bucket);
    for (const b of named) expect([b.name, values.get(b.tooltipId)]).toEqual([b.name, b.value]);
    expect(values.size).toBe(named.length);
  });
  it("count on every build, the sheet unmoved but for the CHC", () => {
    const off = at({}), on = at(Object.fromEntries(GIVEN_BUFFS.filter((b) => b.bucket).map((b) => [b.key, b.value])));
    expect(off.t!.given).toBeUndefined();
    expect(on.f.fight).toMatchObject({ atk: 5200, def: 1500, spd: 130, eff: 200 });
    expect(on.f).toMatchObject({ vsPen: 30, vsCritDmg: 50, vsMarked: 15, vsTargetDef: 50, atk: off.f.atk, critRate: 60, pen: 10 });
    expect(on.f.vsCritRate).toBeUndefined();
    expect(at({ "buff:atk": 30 }).r.dmg / off.r.dmg).toBeCloseTo(1.3);
    expect(at({ "buff:marked": 15 }).r.dmg / off.r.dmg).toBeCloseTo(1.15);
    expect(at({ "buff:spd": 30 }).r.dmgs / off.r.dmgs).toBeCloseTo(1.3);
    expect(on.r.ehp).toBe(off.r.ehp);
  });
  it("don't add up with the same effect of a piece: the strongest", () => {
    const worn = ofEffect(7, "accessory"), key = gearKeys.named(7);
    expect(at({ [key]: 1, "buff:atk": 30 }, [worn]).f.fight!.atk).toBe(5200);
    expect(at({ "buff:atk": 30 }, [worn]).f.fight!.atk).toBe(5200);
    const game = { ...GAME, gearEffects: { 9001: [{ ...EFFECTS[worn.setId!]!.find((e) => e.tooltipId === 7)!, values: [400] }] } } as unknown as GameData;
    expect(at({ [key]: 1, "buff:atk": 30 }, [piece("9001", "accessory")], { game }).f.fight!.atk).toBe(5600);
  });
  it("nor does the Increased Penetration an attack carries, with a buff or with a piece", () => {
    const shared = { kitPen: [{ id: "k", value: 300, shared: true as const }] }, own = { kitPen: [{ id: "k", value: 300 }] };
    const worn = ofEffect(8, "accessory"), key = gearKeys.named(8);
    const alone = at({}, [], { kit: shared }).r;
    expect(at({ "buff:pen": 30 }, [], { kit: shared }).r).toEqual(alone);
    expect(at({ [key]: 1 }, [worn], { kit: shared }).r).toEqual(alone);
    expect(at({ "buff:pen": 30 }, [], { kit: own }).r.dmg).toBeGreaterThan(alone.dmg);
    expect(at({ "buff:pen": 30 }, [], { kit: own }).r.dmgs).toBeGreaterThan(alone.dmgs);
  });
  it("the CHC of a piece's buff: what it has over the one in force", () => {
    const worn = ofEffect(11, "accessory"), key = gearKeys.named(11);
    const chc = (r: ReturnType<typeof at>) => r.f.critRate + (r.f.vsCritRate ?? 0);
    expect(chc(at({ [key]: 1 }, [worn]))).toBe(60);
    expect(chc(at({ [key]: 1, "buff:chc": 50 }, [worn]))).toBe(60);
    expect(chc(at({ [key]: 1, "buff:chc": 41 }, [worn]))).toBe(60);
    expect(chc(at({ "buff:chc": 41 }, [worn]))).toBe(51);
  });
  it("without a boss, against the reference enemy", () => {
    const none = { boss: null }, off = at({}, [], none), chc = at({ "buff:chc": 50 }, [], none);
    expect(off.f.fight).toBeUndefined();
    // The fight changes nothing by itself: the same as 60 % CHC on the sheet.
    const plain = computeCheapRatings(computeFinalStats({ ...baseline, chc: 60 } as never, scaling, [], null), "atk", undefined, false, 1, 1);
    for (const k of Object.keys(plain) as Array<keyof typeof plain>) expect(chc.r[k], k).toBeCloseTo(plain[k], 5);
    expect(at({ "buff:atk": 30 }, [], none).r.dmg / off.r.dmg).toBeCloseTo(1.3);
    expect(at({ "buff:marked": 15 }, [], none).r.dmg / off.r.dmg).toBeCloseTo(1.15);
    expect(at({ "buff:bossDef": 50 }, [], none).r.dmg).toBeGreaterThan(off.r.dmg);
    const shared = { kitPen: [{ id: "k", value: 300, shared: true as const }] };
    expect(at({ "buff:pen": 30 }, [], { ...none, kit: shared }).r).toEqual(at({}, [], { ...none, kit: shared }).r);
  });
  it("a boss immune to it: neither the buff nor the piece's", () => {
    const off = at({}, [], { boss: "hard" }).r;
    expect(at({ "buff:bossDef": 50, "buff:marked": 15 }, [], { boss: "hard" }).r).toEqual(off);
    expect(at({ [gearKeys.named(17)]: 1, [gearKeys.named(36)]: 1 }, [ofEffect(17, "weapon"), ofEffect(36, "weapon")], { boss: "hard" }).r).toEqual(off);
  });
  it("stay from one boss to the next, with what a hidden line said", () => {
    const on = { [gearKeys.named(8)]: 1, [gearKeys.heroBuffs]: 3 };
    expect(againstBoss({ mode: DS, boss: "b", on: { ...on, rage: 1 } }, "hard", []).on).toEqual(on);
    expect(sanitizeTarget({ mode: DS, boss: "b", on })!.on).toEqual(on);
  });
});

describe("Buff Enhancement", () => {
  const up = { "buff:enhance": 100 };
  const all = Object.fromEntries(GIVEN_BUFFS.map((b) => [b.key, b.value]));
  it("doubles the hero's stat buffs, not what is on the boss", () => {
    const { f } = at(all);
    expect(f.fight).toMatchObject({ atk: 6400, def: 2000, spd: 160, eff: 300 });
    expect(f).toMatchObject({ vsPen: 60, vsCritDmg: 100, vsMarked: 15, vsTargetDef: 50, critRate: 100, critRateUncapped: 110 });
    expect(sheetBuffsOf({ ...up, "buff:chc": 50 })[0]!.value).toBe(100);
  });
  it("alone, changes nothing", () => {
    for (const boss of ["b", null]) {
      const off = at({}, [], { boss }).r, on = at(up, [], { boss }).r;
      for (const k of Object.keys(off) as Array<keyof typeof off>) expect(on[k], k).toBeCloseTo(off[k], 8);
    }
    expect(at(up, [ofEffect(7, "accessory")]).f.fight).toEqual(at({}).f.fight);
  });
  it("doubles a piece's named buff too, and the strongest still counts once", () => {
    const worn = ofEffect(7, "accessory"), key = gearKeys.named(7);
    expect(at({ ...up, [key]: 1 }, [worn]).f.fight!.atk).toBe(6400);
    expect(at({ ...up, [key]: 1, "buff:atk": 30 }, [worn]).f.fight!.atk).toBe(6400);
    const chc = at({ ...up, [gearKeys.named(11)]: 1, "buff:chc": 50 }, [ofEffect(11, "accessory")]).f;
    expect(chc.critRateUncapped! + (chc.vsCritRate ?? 0)).toBe(110);
  });
  it("leaves the pieces' effects on the boss and those that build up", () => {
    const on = { [gearKeys.named(17)]: 1, [gearKeys.named(36)]: 1 }, worn = [ofEffect(17, "weapon"), ofEffect(36, "weapon")];
    expect(at({ ...up, ...on }, worn).r).toEqual(at(on, worn).r);
    const stacks = Object.keys(EFFECTS).find((id) => EFFECTS[id]!.some((e) => e.effect === "pen" && e.stacks))!, count = { [gearKeys.stacks(stacks)]: 5 };
    expect(at(count, [piece(stacks, "accessory")]).f.vsPen).toBeGreaterThan(0);
    expect(at({ ...up, ...count }, [piece(stacks, "accessory")]).f.vsPen).toBe(at(count, [piece(stacks, "accessory")]).f.vsPen);
  });
  it("doubles the Increased Penetration an attack carries, not its other PEN nor Skadi's", () => {
    const kit = (id: string, shared: boolean) => ({ kitPen: [{ id, value: 300, ...(shared ? { shared: true as const } : {}) }] });
    for (const boss of ["b", null]) {
      const at60 = at({ "buff:pen": 30, ...up }, [], { boss }).r, own = at(up, [], { boss, kit: kit("k", true) }).r;
      expect(own.dmg).toBeCloseTo(at60.dmg, 8);
      expect(own.dmgs).toBeCloseTo(at60.dmgs, 8);
      expect(at({ ...up, "buff:pen": 30 }, [], { boss, kit: kit("k", true) }).r.dmg).toBeCloseTo(at60.dmg, 8);
      for (const k of [kit("k", false), kit("2000114_U_2_2", true)]) expect(at(up, [], { boss, kit: k }).r.dmg).toBeCloseTo(at({}, [], { boss, kit: k }).r.dmg, 8);
    }
  });
});

describe("what is stored", () => {
  it("the known buffs at the game's value, the CHC at the one typed", () => {
    expect(readBuffs({ "buff:atk": 1, "buff:chc": 41.4, "buff:spd": 0, "buff:gone": 3, x: "y" })).toEqual({ "buff:atk": 30, "buff:chc": 41 });
    for (const v of [undefined, null, 3, {}, { "buff:chc": "41" }]) expect(readBuffs(v)).toBeUndefined();
  });
  it("those a first version kept in the target move out of it", () => {
    const target = { mode: DS, boss: "b", on: { "buff:atk": 1, "buff:chc": 1, rage: 1 } } as TargetChoice;
    expect(withBuffsRead({ target, x: 1 })).toEqual({ x: 1, target: { ...target, on: { rage: 1 } }, buffs: { "buff:atk": 30, "buff:chc": 50 } });
    const f: { buffs?: DeclaredBuffs } = {};
    expect(withBuffsRead(f)).toBe(f);
  });
  it("ticking the CHC again gives the game's value", () => {
    const chc = GIVEN_BUFFS.find((b) => b.key === "buff:chc")!;
    expect(withBuff({ "buff:chc": 41 }, chc, false)).toBeUndefined();
    expect(withBuff(undefined, chc, true)).toEqual({ "buff:chc": 50 });
  });
});

describe("the panel", () => {
  const input = (picked: Partial<TargetChoice> | null, buffs?: DeclaredBuffs, p: Partial<ContextInput> = {}): ContextInput =>
    ({ buffs, picked: picked && { mode: DS, boss: "b", ...picked }, hero, team: null, game: GAME, ...p });
  const html = (picked: Partial<TargetChoice> | null, p: { reads?: string[]; buffs?: DeclaredBuffs } = {}) =>
    renderToStaticMarkup(createElement(ContextPanel, { ...input(picked, p.buffs), reads: p.reads, dispatch: () => {} }));
  it("without a boss: the buffs, and where the rest is", () => {
    const out = html(null, { buffs: { "buff:atk": 30 } });
    expect(out).toContain("Buffs in force");
    expect(out).toContain("once a boss is picked in Target");
    expect(contextCount(input(null))).toBe(0);
    expect(contextCount(input(null, { "buff:atk": 30, "buff:chc": 41 }))).toBe(2);
  });
  it("Buff Enhancement: the values doubled, what it doubles said", () => {
    const out = html(null, { buffs: { "buff:atk": 30, "buff:chc": 50, "buff:enhance": 100 } });
    for (const t of ["+60% ATK", "+100% CHC", "Buff Enhancement doubles", "the gear needs none"]) expect(out).toContain(t);
    expect(out).toContain("+50% CHD");
    expect(html(null, { buffs: { "buff:atk": 30 } })).not.toContain("Buff Enhancement doubles");
    expect(readBuffs({ "buff:enhance": 1 })).toEqual({ "buff:enhance": 100 });
  });
  it("the badge counts what is declared, not what the boss is immune to nor what isn't shown", () => {
    const gear = new Map(Object.keys(EFFECTS).filter((id) => EFFECTS[id]!.some((e) => e.tooltipId === 7)).slice(0, 1).map((id) => [id, "Piece"] as const));
    const on = { [gearKeys.named(7)]: 1, "gear:gone": 1 };
    expect(contextCount(input({ on }, { "buff:atk": 30 }, { gear }))).toBe(2);
    expect(contextCount(input({ on }, { "buff:atk": 30 }))).toBe(1);
    expect(contextCount(input({ boss: "hard" }, { "buff:marked": 15 }))).toBe(0);
  });
  it("says what the CHC buff does, and a value typed before", () => {
    expect(html(null, { buffs: { "buff:chc": 50 } })).toContain("the gear only needs 50%");
    const typed = html(null, { buffs: { "buff:chc": 41 } });
    expect(typed).toContain("+41% CHC");
    expect(typed).toContain("typed for this hero in Teams");
    expect(typed).not.toContain("before doubling");
    expect(html(null, { buffs: { "buff:chc": 30, "buff:enhance": 100 } })).toContain("30% is what was typed for this hero in Teams, the value before doubling");
    expect(html(null)).not.toContain("data-context-chc");
  });
  it("is held in the window: down to the footer, slid left when it would pass the edge", () => {
    expect(heldInWindow({ left: 100, bottom: 200 }, 512, { width: 1366, height: 768 })).toEqual({ maxHeight: 524, left: 0 });
    expect(heldInWindow({ left: 700, bottom: 200 }, 512, { width: 1100, height: 720 })).toEqual({ maxHeight: 476, left: -120 });
  });
  it("DEF and Effectiveness only for a hero whose damage reads them, or when ticked", () => {
    const out = html({});
    expect(out).toContain("Buffs in force");
    expect(out).toContain("Increased Attack");
    expect(out).not.toContain("Increased Defense");
    expect(out).not.toContain("Increased Effectiveness");
    expect(html({}, { reads: ["def"] })).toContain("Increased Defense");
    expect(html({}, { buffs: { "buff:eff": 100 } })).toContain("Increased Effectiveness");
  });
  it("says what the boss is immune to", () => {
    expect(html({ boss: "hard" }).match(/this boss is immune/g)).toHaveLength(2);
    expect(html({})).not.toContain("immune");
  });
});

describe("the lines under the filters", () => {
  const REAL = {
    gearEffects: EFFECTS, options: derived("options.json"), equipment: derived("equipment.json"), sets: derived("sets.json"),
    equipmentPassives: derived("equipment-passives.json"), multiTierPassives: derived("multi-tier-passives.json"),
    gems: derived("gems.json"), singularityOptions: derived("singularity-options.json"),
    eePassives: derived("ee-passives.json"), characters: derived("characters.json"), enhance: derived("enhance.json"),
    buffs: derived("buffs.json"), expCharacter: derived("exp-character.json"), charLevelMax: derived("char-level-max.json"),
    codexCurve: derived("codex-curve.json"), archiveBonus: derived("archive-bonus.json"),
    trustCharacter: derived("trust-character.json"), trustBuffs: derived("trust-buffs.json"), subTicks: derived("sub-ticks.json"),
  } as unknown as GameData;
  const byEffect = (id: string) => Number(Object.entries(REAL.equipment).find(([, d]) => (d as { setId?: string }).setId === id)![0]);
  const real = (uid: string, setId: string, slot: string, more: object = {}) => ({
    uid, itemId: byEffect(setId), slot, setId, armorSetId: null, rarity: "unique", star: 6, name: uid, classLimit: null, breakthrough: 4, reforgeCount: 0,
    enhanceLevel: 10, singularityLevel: 0, ascended: false, locked: false, equippedBy: null, main: [{ stat: "atkPct", value: 30, percent: true }], subs: [], ...more,
  }) as unknown as GearPiece;
  const char = { charId: 2000001, stars: 9, locked: false, exp: 1e12, levelMaxStep: 0, trustExp: 0, skills: { first: 5, second: 5, ultimate: 5, chainPassive: 5 }, fusionCharId: 0, fusionLevel: 0 };
  const gear = [
    real("W1", "1027", "weapon"), real("W2", "1014", "weapon", { main: [{ stat: "defPct", value: 30, percent: true }] }),
    real("A1", "2026", "accessory", { equippedBy: "H" }), real("A2", "2004", "accessory", { equippedBy: "O" }),
  ];
  const BASE: SolveFilters = {
    options: { onlyMaxed: false, reforgeMode: "disable", equippedScope: "all", keepCurrent: false, allowBrokenSets: true },
    excludedHeroes: [], statFilters: {}, ratingFilters: {}, priority: {}, topPct: 100, mainPicks: {},
    setPlans: [], excludedSets: [], weaponEffectPicks: {}, accessoryEffectPicks: {}, minQuality: null,
  };
  const req = (filters: Partial<SolveFilters> = {}, more: Partial<SolveRequest> = {}): SolveRequest => ({
    type: "solve", solveId: 1, mode: "score", heroUid: "H", game: REAL,
    inventory: { characters: [{ ...char, uid: "H", name: "H" }, { ...char, uid: "O", name: "O" }], gear, presets: [] } as unknown as Inventory,
    userGeasLevels: null, userCodexLevel: null, heroPriority: {}, userSkills: char.skills, topK: 10, chunkIndex: 0, chunkCount: 1, filters: { ...BASE, ...filters }, ...more,
  });
  /** The names shown; the same pieces the engine opens the search with. */
  const shown = (filters?: Partial<SolveFilters>, more?: Partial<SolveRequest>): string[] => {
    const r = req(filters, more), names = [...targetGearOf(r).values()];
    const { pools } = precomputeContext(r);
    expect([...pools.weapon, ...pools.accessory].map((g) => g.uid).filter(Boolean).sort()).toEqual(names);
    return names;
  };
  const opt = (o: object) => ({ options: { ...BASE.options, ...o } });
  it("only the pieces the search can take", () => {
    expect(shown()).toEqual(["A1", "A2", "W1", "W2"]);
    expect(shown({ weaponEffectPicks: { 1014: "required" } })).toEqual(["A1", "A2", "W2"]);
    expect(shown({ accessoryEffectPicks: { 2026: "excluded" } })).toEqual(["A2", "W1", "W2"]);
    expect(shown({ mainPicks: { weapon: { defPct: true } } })).toEqual(["A1", "A2", "W2"]);
    expect(shown({}, { excludedPieceUids: ["W1"] })).toEqual(["A1", "A2", "W2"]);
    expect(shown(opt({ equippedScope: "none" }))).toEqual(["A1", "W1", "W2"]);
    expect(shown(opt({ keepCurrent: true }))).toEqual(["A1", "W1", "W2"]);
    expect(shown(opt({ emptySlots: ["weapon"] }))).toEqual(["A1", "A2"]);
  });
  it("nothing without the table or the hero", () => {
    expect(targetGearOf({ ...req(), heroUid: "?" }).size).toBe(0);
    expect(targetGearOf({ ...req(), game: { ...REAL, gearEffects: undefined } }).size).toBe(0);
  });
});
