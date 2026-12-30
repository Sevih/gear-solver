// A hero whose EE is in the bag is solved and read with it (sevih, 30/12).
import { describe, expect, it } from "vitest";
import type { GearPiece, Inventory } from "@gear-solver/core";
import { ownEe, ownEes } from "../src/lib/heroes/ownEe.js";
import { eeOf, withGearIndex, type PresetEvalContext } from "../src/lib/presets/evaluate.js";
import { presetWorklistFor } from "../src/lib/presets/presetWorklist.js";
import type { PresetRow } from "../src/lib/presets/presetRows.js";
import { finalizeBuilds, precomputeContext, solveChunk } from "../src/lib/solver/engine.js";
import { buildGemPool } from "../src/lib/solver/gems.js";
import type { SolveBuild, SolveRequest } from "../src/lib/solver/types.js";
import { FILTERS, GAME, INV, SKILLS } from "./abfInventory.js";

const ee = (uid: string, over: Partial<GearPiece> = {}): GearPiece => ({
  ...INV.gear[0]!, uid, itemId: 2000001, slot: "exclusive", enhanceLevel: 10, equippedBy: null,
  main: [{ stat: "atk", value: 900, percent: false }], subs: [], gemSlots: [0, 0, 0, 0, 0], ...over,
} as unknown as GearPiece);
const withEes = (...ees: GearPiece[]): Inventory => ({ ...INV, gear: [...INV.gear, ...ees] });

describe("a hero's own EE", () => {
  it("the worn one, else the most upgraded free one with the hero's id", () => {
    const [low, high, worn, other] = [ee("low", { enhanceLevel: 3 }), ee("high"), ee("worn", { enhanceLevel: 0, equippedBy: "H" }), ee("other", { itemId: 2000002, enhanceLevel: 15 })];
    expect(ownEe(withEes(low, high, other), "H")?.uid).toBe("high");
    expect(ownEe(withEes(high, worn), "H")?.uid).toBe("worn");
    expect(ownEe(withEes(other), "H")).toBeNull();
    expect(ownEe(withEes(ee("lent", { equippedBy: "X" })), "H")).toBeNull();
  });

  it("a fused hero's: either id", () => {
    const characters = [{ ...INV.characters[0]!, fusionCharId: 2700001 }];
    expect(ownEes({ gear: [ee("fused", { itemId: 2700001 })], characters }).get("H")?.uid).toBe("fused");
  });

  const solve = async (inventory: Inventory): Promise<SolveBuild> => {
    const req = {
      type: "solve", solveId: 1, mode: "score", heroUid: "H", inventory, game: GAME, userGeasLevels: null, userCodexLevel: null, heroPriority: {}, userSkills: SKILLS,
      filters: FILTERS, topN: 10, topK: 10, chunkIndex: 0, chunkCount: 1,
    } as unknown as SolveRequest;
    const ctx = { req, ...precomputeContext(req) };
    return finalizeBuilds(ctx, (await solveChunk(ctx, 0, 1, 10)).builds, "score")[0]!;
  };
  it("the solve counts it like a worn one", async () => {
    const [bag, worn, without] = [await solve(withEes(ee("e"))), await solve(withEes(ee("e", { equippedBy: "H" }))), await solve(INV)];
    expect(bag.pieceUids).toContain("e");
    expect(bag.finalStats).toEqual(worn.finalStats);
    expect(bag.gemAllocation).toEqual(worn.gemAllocation);
    expect(bag.finalStats.atk).toBeGreaterThan(without.finalStats.atk);
  });

  it("the presets read it, the Worklist queues it", () => {
    const inventory = withEes(ee("e"));
    const ctx = { inventory, game: GAME, heroes: new Map() } as unknown as PresetEvalContext;
    expect(eeOf("H", ctx)?.uid).toBe("e");
    expect(eeOf("H", withGearIndex(ctx))?.uid).toBe("e");
    const row = { presentPieces: [], chaosPieces: [], pieces: [], missingCount: 0 } as unknown as PresetRow;
    expect(presetWorklistFor("H", row, null, inventory, GAME).upg).toBe(1);
    expect(presetWorklistFor("H", row, null, withEes(ee("e", { equippedBy: "H" })), GAME).upg).toBe(0);
  });

  it("held by a preset above, its gems stay in its own hero's pool", () => {
    const gem = Number(Object.keys(GAME.gems!).at(-1));
    const pool = buildGemPool({ ...withEes(ee("e", { gemSlots: [gem] })), gemsAnyLevel: true }, {
      heroUid: "H", equippedScope: "all", heroPriority: {}, excludedHeroes: new Set(), reservedPieceUids: new Set(["e"]), gems: GAME.gems,
    });
    expect(pool.get(gem)).toBe(1);
  });
});
