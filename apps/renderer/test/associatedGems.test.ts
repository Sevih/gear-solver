/// <reference types="node" />
// A preset's associated heroes: their EE gems serve what the preset asks — the
// stat minimums of its filters, the CHC its reference reaches — before their
// score (`presetNeeds.ts`, `bestEeGemsFor`), and an applied outfit keeps them
// (`associatedEeGems`). On the real gem table.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Character, GameData, GearPiece, Inventory, StatScaling } from "@gear-solver/core";
import { resolveStat } from "@gear-solver/core";
import { associatedEeGems } from "../src/lib/presets/associatedGems.js";
import { bestEeGemsFor, eeGemLineKey, eeGemProposals } from "../src/lib/presets/eeGems.js";
import { evaluatePresetFor, type HeroBase, type PresetEvalContext } from "../src/lib/presets/evaluate.js";
import { missedNeeds, presetNeeds } from "../src/lib/presets/presetNeeds.js";
import { presetGemHolds } from "../src/lib/presets/presetGemHolds.js";
import { changesSomething, checkedByDefault, type ReoptimizeLine } from "../src/lib/presets/reoptimize.js";
import { presetFiltersKey } from "../src/lib/storage/presetFilters.js";
import type { PresetGemsMap } from "../src/lib/storage/presetGems.js";
import { needsText } from "../src/screens/presets/needsText.js";

const derived = (f: string): unknown => JSON.parse(readFileSync(new URL(`../../../data/derived/${f}`, import.meta.url), "utf8"));
const GAME = { options: derived("options.json"), equipment: {}, sets: {}, gems: derived("gems.json"), enhance: derived("enhance.json"), characters: {} } as unknown as GameData;
const [ATK6, CRC6] = [15046, 15049];
const CHC = resolveStat(CRC6, 1, GAME.options)!.value;

function piece(slot: GearPiece["slot"], uid: string, equippedBy: string | null, gems?: number[]): GearPiece {
  const subs = (gems ?? []).flatMap((id) => { const r = id ? resolveStat(id, 1, GAME.options) : null; return r ? [{ ...r, source: "option" }] : []; });
  return {
    uid, itemId: 1, slot, setId: null, armorSetId: null, rarity: "unique", star: 6, name: uid, classLimit: null, breakthrough: 0, reforgeCount: 0, enhanceLevel: 10, singularityLevel: 0,
    ascended: false, locked: false, equippedBy, main: [], subs, ...(gems ? { gemSlots: gems } : {}),
  } as GearPiece;
}
const sc = (baseValue: number): StatScaling => ({ baseValue, evoValue: 0, awakValue: 0, awakPct: 0, transcendPct: 0, codexPct: 0, buffPct: 0, buffValue: 0 });
const base = (uid: string, over: Partial<HeroBase> = {}): HeroBase => ({
  uid, baseline: { spd: 100, chc: 100 - 2 * CHC, chd: 50, pen: 0, dmgInc: 0, dmgRed: 0 }, scaling: { atk: sc(1200), def: sc(600), hp: sc(6000), eff: sc(100), res: sc(100) },
  dmgStat: "atk", noCrit: false, skillFactor: 1, turnFactor: 1, priority: { atk: 3 }, ...over,
});

// Every hero is at 100 % CHC less two gems: R has them, the associated A and B hold ATK% on their EE.
const GEAR = [
  piece("weapon", "w", "R"), piece("ooparts", "t", "R", [0, 0, 0, 0, 0]), piece("exclusive", "eeR", "R", [CRC6, CRC6, 0, 0, 0]),
  piece("exclusive", "eeA", "A", [ATK6, ATK6, ATK6, ATK6, ATK6]), piece("exclusive", "eeB", "B", [ATK6, ATK6, ATK6, ATK6, ATK6]),
];
const PRESET = { num: 1, name: "P1", itemUids: ["w", "t"], favorite: false, presetType: 0, sortOrder: 0 };
const HEROES = { 1: { referenceUid: "R", associatedUids: ["A", "B"] } };
function world(loose: Record<number, number>, over: Record<string, Partial<HeroBase>> = {}, kept: PresetGemsMap = {}) {
  const inventory = { gear: GEAR, characters: ["R", "A", "B"].map((uid) => ({ uid, charId: 1 }) as unknown as Character), presets: [PRESET], looseGems: loose } as Inventory;
  const holds = presetGemHolds({ inventory, rank: {}, presetHeroes: HEROES, references: new Map([[1, "R"]]), kept });
  const ctx: PresetEvalContext = { inventory, game: GAME, heroes: new Map(["R", "A", "B"].map((u) => [u, base(u, over[u])])), savedBuilds: {}, presetHolds: { pieces: new Map(), rank: {}, gems: holds } as unknown as PresetEvalContext["presetHolds"] };
  return { ctx, holds };
}
const OUTFIT = GEAR.slice(0, 2);
const count = (ids: readonly number[] | undefined, id: number) => (ids ?? []).filter((x) => x === id).length;
const apply = ({ ctx, holds }: ReturnType<typeof world>, over: Partial<Parameters<typeof associatedEeGems>[0]> = {}) => associatedEeGems({
  num: 1, referenceUid: "R", associatedUids: ["A", "R", "B"], outfit: OUTFIT, own: holds.filter((h) => !h.associated), above: [], holds, ctx, ...over,
});

describe("presetNeeds", () => {
  it("the filters' stat minimums, and the CHC the reference reaches, 100 at most", () => {
    const { ctx } = world({});
    expect(presetNeeds("R", OUTFIT, ctx)).toEqual([{ key: "critRate", min: 100 }]);
    expect(presetNeeds("R", OUTFIT, ctx, { ee: [CRC6, 0, 0, 0, 0] }, { statFilters: { spd: { min: 120 }, atk: { max: 9 }, critRate: { min: 40 } } })).toEqual([{ key: "spd", min: 120 }, { key: "critRate", min: 100 - CHC }]);
    expect(presetNeeds(null, OUTFIT, ctx)).toEqual([]);
    expect(presetNeeds("R", OUTFIT, world({}, { R: { noCrit: true } }).ctx)).toEqual([]);
  });
});

describe("bestEeGemsFor with needs", () => {
  const needs = [{ key: "critRate", min: 100 }];
  it("reaches them at a lower score, the other sockets by the score", () => {
    const { ctx } = world({ [CRC6]: 5 });
    expect(bestEeGemsFor("A", OUTFIT, ctx, 1)).toBeNull();
    const ee = bestEeGemsFor("A", OUTFIT, ctx, 1, { needs })!.ee;
    expect([count(ee, CRC6), count(ee, ATK6)]).toEqual([2, 3]);
    expect(evaluatePresetFor("A", OUTFIT, ctx, ee)!.finalStats.critRate).toBe(100);
    expect(evaluatePresetFor("A", OUTFIT, ctx, ee)!.score!).toBeLessThan(evaluatePresetFor("A", OUTFIT, ctx)!.score!);
  });

  it("out of reach: as near as it gets, and what is short is said", () => {
    const { ctx } = world({ [CRC6]: 1 });
    const ee = bestEeGemsFor("A", OUTFIT, ctx, 1, { needs })!.ee;
    expect(count(ee, CRC6)).toBe(1);
    const missed = missedNeeds(needs, evaluatePresetFor("A", OUTFIT, ctx, ee));
    expect(missed).toEqual([{ key: "critRate", min: 100, value: 100 - CHC }]);
    expect(needsText(missed)).toBe(`CHC ${100 - CHC}% (needs 100%)`);
  });

  it("a minimum the EE can't reach takes no gem; of several, as many as it can hold", () => {
    const HP6 = 15048, DEF6 = 15047;
    const { ctx } = world({ [HP6]: 5, [DEF6]: 5 });
    const at = (gems: number[], k: "hp" | "def" | "atk") => evaluatePresetFor("A", OUTFIT, ctx, gems)!.finalStats[k];
    const ask = (mins: Array<{ key: string; min: number }>) => bestEeGemsFor("A", OUTFIT, ctx, 1, { needs: mins })?.ee;
    const five = (id: number) => [id, id, id, id, id];
    expect(at(five(DEF6), "def")).toBeGreaterThan(at(five(HP6), "def"));
    expect(ask([{ key: "hp", min: 1e6 }])).toBeUndefined();
    expect(ask([{ key: "hp", min: 1e6 }, { key: "def", min: at([DEF6, DEF6, 0, 0, 0], "def") }])!.filter((id) => id !== ATK6)).toEqual([DEF6, DEF6]);
    // HP takes four sockets, ATK and DEF two each: the two of them, not HP.
    const got = ask([{ key: "hp", min: at([HP6, HP6, HP6, HP6, 0], "hp") }, { key: "def", min: at([DEF6, DEF6, 0, 0, 0], "def") }, { key: "atk", min: at([ATK6, ATK6, 0, 0, 0], "atk") }])!;
    expect([count(got, HP6), count(got, DEF6), count(got, ATK6)]).toEqual([0, 2, 3]);
  });

  it("a hero who never crits is asked no CHC; one without a priority still serves the needs", () => {
    expect(bestEeGemsFor("A", OUTFIT, world({ [CRC6]: 5 }, { A: { noCrit: true } }).ctx, 1, { needs })).toBeNull();
    expect(count(bestEeGemsFor("A", OUTFIT, world({ [CRC6]: 5 }, { A: { priority: null } }).ctx, 1, { needs })!.ee, CRC6)).toBe(2);
  });

  it("the empty sockets first; a gem in place gives way only when none is left, not one a need asks for (R-614)", () => {
    const HP6 = 15048;
    const socketed = (gems: number[], ask = needs) => {
      const w = world({ [CRC6]: 5 }, { A: { priority: null } });
      const gear = GEAR.map((g) => (g.uid === "eeA" ? piece("exclusive", "eeA", "A", gems) : g));
      const ctx = { ...w.ctx, inventory: { ...w.ctx.inventory, gear } };
      return bestEeGemsFor("A", OUTFIT, ctx, 1, { needs: ask })!.ee;
    };
    expect(socketed([ATK6, 0, 0, 0, 0])).toEqual([ATK6, CRC6, CRC6, 0, 0]);
    expect(socketed([ATK6, ATK6, 0, 0, 0])).toEqual([ATK6, ATK6, CRC6, CRC6, 0]);
    expect(socketed([0, 0, 0, ATK6, ATK6])).toEqual([CRC6, CRC6, 0, ATK6, ATK6]);
    expect(socketed([ATK6, ATK6, ATK6, ATK6, 0])).toEqual([CRC6, ATK6, ATK6, ATK6, CRC6]);
    expect(socketed([HP6, ATK6, ATK6, ATK6, ATK6], [...needs, { key: "hp", min: 1e6 }])).toEqual([HP6, CRC6, CRC6, ATK6, ATK6]);
  });

  it("the gems kept for the Talisman count", () => {
    const { ctx } = world({ [CRC6]: 5 });
    expect(bestEeGemsFor("A", OUTFIT, ctx, 1, { needs, talisman: [CRC6, CRC6, 0, 0, 0] })).toBeNull();
  });

  it("on the cards: read from the reference's line, the best placed served first", () => {
    const { ctx } = world({ [CRC6]: 3 });
    const line = (heroUid: string) => ({ preset: 1, heroUid, outfit: OUTFIT, ctx, kept: false });
    const own = { referenceUid: "R", needs: (p: { ee: number[] } | null) => presetNeeds("R", OUTFIT, ctx, p) };
    const all = eeGemProposals([line("R"), { ...line("A"), ...own }, { ...line("B"), ...own }]);
    expect(["A", "B"].map((u) => count(all.get(eeGemLineKey(1, u))?.ee, CRC6))).toEqual([2, 1]);
  });
});

describe("associatedEeGems", () => {
  it("each associated hero in turn, no copy given twice", () => {
    const got = apply(world({ [CRC6]: 3 }));
    expect(got.map((g) => [g.heroUid, g.uid, count(g.gems, CRC6), g.swaps, g.missed.length])).toEqual([["A", "eeA", 2, 2, 0], ["B", "eeB", 1, 1, 1]]);
  });

  it("none for gems that stay; none on an EE a preset above holds", () => {
    expect(apply(world({}))).toEqual([]);
    const above = [{ preset: 9, uid: "eeA", gems: [ATK6, ATK6, ATK6, ATK6, ATK6] }];
    expect(apply(world({ [CRC6]: 2 }), { above }).map((g) => g.heroUid)).toEqual(["B"]);
  });

  it("the reference's « Don't take from… » is the preset's, its own EE aside; a « Never use » EE keeps its gems", () => {
    const w = world({});
    const lent = piece("exclusive", "eeZ", "Z", [CRC6, CRC6, 0, 0, 0]);
    const ctx = (over: Partial<PresetEvalContext>): PresetEvalContext => ({ ...w.ctx, inventory: { ...w.ctx.inventory, gear: [...GEAR, lent] }, ...over });
    const out = (names: string[]) => ({ excludedHeroesFor: (uid: string) => (uid === "R" ? new Set(names) : undefined) });
    expect(apply(w, { ctx: ctx({}) }).map((g) => g.heroUid)).toEqual(["A"]);
    expect(apply(w, { ctx: ctx(out(["A"])) }).map((g) => g.heroUid)).toEqual(["A"]);
    expect(apply(w, { ctx: ctx(out(["Z"])) })).toEqual([]);
    expect(apply(w, { ctx: ctx({ excludedPieces: new Set(["eeA"]) }) }).map((g) => g.heroUid)).toEqual(["B"]);
  });

  it("those kept before stay kept when nothing beats them", () => {
    const gems = [CRC6, CRC6, ATK6, ATK6, ATK6];
    const kept = { [presetFiltersKey(PRESET, "R")]: { associated: { A: { uid: "eeA", gems } } } };
    const got = apply(world({ [CRC6]: 2 }, {}, kept));
    expect(got.map((g) => [g.heroUid, g.gems, g.swaps])).toEqual([["A", gems, 0]]);
  });

  it("the filters' minimums are asked too", () => {
    const atk = Math.ceil(evaluatePresetFor("A", OUTFIT, world({}).ctx)!.finalStats.atk) + 10_000;
    expect(apply(world({}), { filters: { statFilters: { atk: { min: atk } } } })).toEqual([]);
    expect(apply(world({ [CRC6]: 2 }), { filters: { statFilters: { atk: { min: atk } } } }).every((g) => g.missed.some((m) => m.key === "atk"))).toBe(true);
  });
});

it("an outfit that only changes its associated heroes' gems can be applied, and is recommended", () => {
  const line = { build: {}, changed: 0, gems: 0, associated: 2, before: 10, after: 9, underMins: false } as unknown as ReoptimizeLine;
  expect([changesSomething(line), checkedByDefault(line)]).toEqual([true, true]);
  expect(changesSomething({ ...line, associated: 0 })).toBe(false);
});
