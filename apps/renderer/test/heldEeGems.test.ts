// R-607: the EE of a hero on two presets follows the better-ranked one. Solving
// the preset below, its gems stay on it and count; the Talisman alone is filled.
import { describe, expect, it } from "vitest";
import { resolveStat, type GearPiece, type Inventory, type Preset } from "@gear-solver/core";
import { finalizeBuilds, prepareContext, solveChunk } from "../src/lib/solver/engine.js";
import { gemDeltaOf } from "../src/lib/solver/gems.js";
import { presetHolds } from "../src/lib/presets/presetHolds.js";
import { presetGemHolds } from "../src/lib/presets/presetGemHolds.js";
import { runPresetsReoptimize } from "../src/lib/presets/reoptimize.js";
import { filterDefaults } from "../src/lib/solver/builderFilters.js";
import { presetFiltersKey } from "../src/lib/storage/presetFilters.js";
import type { PresetGemsMap } from "../src/lib/storage/presetGems.js";
import type { MemberSolveRequest } from "../src/lib/teams/buildTeam.js";
import type { SolveRequest } from "../src/lib/solver/types.js";
import { FILTERS, GAME, INV, SKILLS } from "./abfInventory.js";

const gemId = (stat: string) => Number(Object.keys(GAME.gems!).reverse().find((id) => resolveStat(Number(id), 1, GAME.options)?.stat === stat)!);
const [ATK, CHD, HP] = [gemId("atkPct"), gemId("critDmg"), gemId("hpPct")];
const five = (id: number) => Array<number>(5).fill(id);
const subsOf = (id: number) => five(id).map((x) => resolveStat(x, 1, GAME.options)!);
const talisman = { ...INV.gear.find((g) => g.slot === "ooparts")!, enhanceLevel: 10, gemSlots: five(0) };
const ee = { ...talisman, uid: "ee", slot: "exclusive", equippedBy: "H", main: [], gemSlots: five(ATK), subs: subsOf(ATK) } as unknown as GearPiece;
const presets = [1, 2].map((num): Preset => ({ num, name: `P${num}`, itemUids: [], favorite: false, presetType: 0, sortOrder: num }));
const inventory = { ...INV, gear: [...INV.gear.filter((g) => g.slot !== "ooparts"), talisman, ee], presets, looseGems: { [CHD]: 10, [HP]: 5 } } as Inventory;
const rank = { 1: 1, 2: 2 };
const references = new Map([[1, "H"], [2, "H"]]);
async function solve(over: Partial<SolveRequest>, kept: PresetGemsMap = {}) {
  const holds = { ...presetHolds(inventory, rank, references), gems: presetGemHolds({ inventory, rank, presetHeroes: {}, references, kept }) };
  const req: SolveRequest = {
    type: "solve", solveId: 1, mode: "score", heroUid: "H", game: GAME, inventory, userGeasLevels: null, userCodexLevel: null, heroPriority: {}, userSkills: SKILLS,
    topK: 50, chunkIndex: 0, chunkCount: 1, filters: { ...FILTERS, priority: { critDmg: 3 } }, presetHolds: holds, ...over,
  };
  const ctx = prepareContext(req);
  return finalizeBuilds(ctx, (await solveChunk(ctx, 0, 1, 50)).builds, "score")[0]!;
}
const chdOf = (n: number) => gemDeltaOf(Array<number>(n).fill(CHD), GAME).pct.critDmg ?? gemDeltaOf(Array<number>(n).fill(CHD), GAME).flat.critDmg!;

describe("the EE a preset above holds", () => {
  it("keeps its gems, and they count; the best-ranked preset fills it", async () => {
    const first = await solve({ targetPresetNum: 1 });
    expect(first.gemAllocation).toEqual({ talisman: five(CHD), ee: five(CHD) });
    const second = await solve({ targetPresetNum: 2 });
    expect(second.gemAllocation).toEqual({ talisman: five(CHD), ee: five(ATK) });
    expect(first.finalStats.critDmg - second.finalStats.critDmg).toBeCloseTo(chdOf(5), 5);
    expect(second.finalStats.atk).toBeGreaterThan(first.finalStats.atk);
  });

  it("with the gems planned for it, not those still socketed", async () => {
    const kept = { [presetFiltersKey(presets[0]!, "H")]: { ee: { uid: "ee", gems: five(HP) } } };
    const b = await solve({ targetPresetNum: 2 }, kept);
    expect(b.gemAllocation).toEqual({ talisman: five(CHD), ee: five(HP) });
    expect(b.finalStats.hp).toBeGreaterThan((await solve({ targetPresetNum: 2 })).finalStats.hp);
  });

  it("the pass says so itself (`heldEeGems`)", async () => {
    const b = await solve({ presetHolds: undefined, heldEeGems: five(ATK), gemReservedIds: five(ATK) });
    expect(b.gemAllocation).toEqual({ talisman: five(CHD), ee: five(ATK) });
    const asked: MemberSolveRequest[] = [];
    await runPresetsReoptimize({
      targets: [1, 2].map((n) => ({ presetNum: n, presetName: `P${n}`, heroUid: "H", rule: "dmg" as const })), excluded: new Set(), presetPieces: new Map(),
      heldEeGems: (t, decided) => (decided.size > 0 && t.presetNum === 2 ? five(ATK) : undefined),
      filtersOf: async () => ({ filters: filterDefaults("disable", false) }), solve: async (r) => { asked.push(r); return { build: null, reason: "x" }; }, decide: () => "skip", shouldStop: () => false,
    });
    expect(asked.map((r) => r.heldEeGems)).toEqual([undefined, five(ATK)]);
  });
});
