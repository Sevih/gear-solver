// A preset with a Rogue's Charm, or a talisman with its effect, goes for 100 % CHC (sevih, 29/12).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { GameData, GearPiece } from "@gear-solver/core";
import { filterDefaults, type SolverFilters } from "../src/lib/solver/builderFilters.js";
import type { SolveBuild } from "../src/lib/solver/types.js";
import { asksForRogueCharm as asks, critChainTalismans } from "../src/lib/presets/rogueCharm.js";
import { chcFloorFilters, checkedByDefault, runPresetsReoptimize, type OutfitVerdict, type ReoptimizeLine } from "../src/lib/presets/reoptimize.js";
import { talismanFamilyKeys } from "../src/lib/reco/translateReco.js";
import { GAME } from "./abfInventory.js";

const MULTI = JSON.parse(readFileSync(new URL("../../../data/derived/multi-tier-passives.json", import.meta.url), "utf8")) as GameData["multiTierPassives"];
const IDS = critChainTalismans({ equipment: GAME.equipment, multiTierPassives: MULTI });
const asksForRogueCharm = (f: Parameters<typeof asks>[0], pieces: GearPiece[], keys: Parameters<typeof asks>[3]) => asks(f, pieces, IDS, keys);
const family = talismanFamilyKeys(GAME.equipment);
const picks = (over: SolverFilters["talismanEffectPicks"]) => ({ talismanEffectPicks: over });
const talisman = (itemId: number) => [{ uid: "t", slot: "ooparts", itemId } as unknown as GearPiece];
const required = (itemId: number) => Object.fromEntries(family(itemId).map((k) => [k, "required" as const]));
const OTHER = Number(Object.entries(GAME.equipment).find(([, d]) => d.slot === "ooparts" && d.setId && d.name === "Sage's Charm")![0]);

describe("asksForRogueCharm", () => {
  it("told by the effect: Rogue's Charm at every star, Sharp Adventurer's Talisman, not another", () => {
    const named = (name: string) => Object.entries(GAME.equipment).filter(([, d]) => d.name === name).map(([id]) => Number(id));
    expect([named("Rogue's Charm").length, named("Sharp Adventurer's Talisman").length]).toEqual([3, 1]);
    for (const id of [...named("Rogue's Charm"), ...named("Sharp Adventurer's Talisman")]) expect(asksForRogueCharm(picks({}), talisman(id), family)).toBe(true);
    expect(asksForRogueCharm(picks({}), talisman(OTHER), family)).toBe(false);
  });
  it("Sharp Adventurer's Talisman required by the filters counts like a Rogue's Charm, both required too", () => {
    expect(asksForRogueCharm(picks(required(10997)), talisman(OTHER), family)).toBe(true);
    expect(asksForRogueCharm(picks({ ...required(10997), ...required(10203) }), talisman(OTHER), family)).toBe(true);
  });
  it("the talisman the filters require goes before the one worn", () => {
    expect(asksForRogueCharm(picks(required(10203)), talisman(OTHER), family)).toBe(true);
    expect(asksForRogueCharm(picks(required(OTHER)), talisman(10203), family)).toBe(false);
    expect(asksForRogueCharm(picks({ ...required(OTHER), ...required(10203) }), talisman(10203), family)).toBe(true);
    expect(asksForRogueCharm(picks({ ...required(OTHER), ...required(10203) }), talisman(OTHER), family)).toBe(false);
    expect(asksForRogueCharm(picks(Object.fromEntries(family(10203).map((k) => [k, "excluded" as const]))), talisman(10203), family)).toBe(false);
  });
});

describe("the pass", () => {
  const build = (uid: string): SolveBuild => ({
    pieceUids: [uid], gemAllocation: { talisman: [], ee: [] }, finalStats: {} as SolveBuild["finalStats"], ratings: {} as SolveBuild["ratings"], score: 1, cp: null, upg: 0,
  });
  const base = { ...filterDefaults("disable", false), statFilters: { spd: { min: 150 } } };
  const run = async (chcToday: number, at100: boolean, verdict: OutfitVerdict = { better: true, missed: [] }) => {
    const mins: Array<[number | undefined, number | undefined]> = [];
    const [r] = await runPresetsReoptimize({
      targets: [{ presetNum: 1, presetName: "P", heroUid: "a", rule: "dmg" }], excluded: new Set(), presetPieces: new Map(),
      filtersOf: async () => ({ filters: base, floored: chcFloorFilters(base, chcToday, false, true)!, rogueCharm: { chcToday }, lowered: [{ kind: "stat", key: "critRate", from: 100, to: chcToday }] }),
      solve: async (req) => {
        const floor = req.filters.statFilters.critRate?.min;
        mins.push([floor, req.filters.statFilters.spd?.min]);
        return floor === 100 && !at100 ? { build: null, reason: "No result" } : { build: build(floor === 100 ? "crit" : "free"), reason: null };
      },
      judge: () => verdict, decide: () => "skip", shouldStop: () => false,
    });
    return { r: r!, mins };
  };

  it("the floor applies under 100 % today, never to a hero who can't crit", () => {
    expect(chcFloorFilters(base, 70, false, true)!.statFilters).toEqual({ spd: { min: 150 }, critRate: { min: 100 } });
    expect(chcFloorFilters(base, null, false, true)).not.toBeNull();
    expect(chcFloorFilters(base, 70, true, true)).toBeNull();
    expect(chcFloorFilters(base, 70, false)).toBeNull();
  });

  it("an outfit at 100 %: kept even when it does worse on the rule, without a search outside the minimums", async () => {
    const { r, mins } = await run(70, true, { better: false, missed: [] });
    expect(mins).toEqual([[100, 150]]);
    expect(r).toMatchObject({ rogueCharm: "reached", chcKept: true, build: { pieceUids: ["crit"] } });
    expect(r.lowered).toBeUndefined();
  });

  it("none: the best one without the floor, said; it had 100 % today → never recommended", async () => {
    const below = await run(70, false);
    expect(below.mins).toEqual([[100, 150], [undefined, 150]]);
    expect(below.r).toMatchObject({ rogueCharm: "missed", build: { pieceUids: ["free"] }, reason: null });
    expect([below.r.chcKept, below.r.chcDropped]).toEqual([undefined, undefined]);
    expect((await run(100, false)).r).toMatchObject({ rogueCharm: "missed", chcDropped: true });
  });

  it("Apply is recommended when it gets its 100 %, less damage or not", () => {
    const line = { build: build("crit"), changed: 1, gems: 0, before: 100, after: 80, chcKept: true, chcAfter: 100, chcDropped: false, chcGained: true, underMins: false } as unknown as ReoptimizeLine;
    expect(checkedByDefault(line)).toBe(true);
    expect(checkedByDefault({ ...line, chcGained: false })).toBe(false);
    expect(checkedByDefault({ ...line, underMins: true })).toBe(false);
  });
});
