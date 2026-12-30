// Minimums out of reach are ruled out by whole branches (`outOfReach`), never a
// combo that meets them: checked against every combo of the inventory, each
// composed on its own, at the exact values it reaches.
import { describe, expect, it } from "vitest";
import { precomputeContext, solveChunk } from "../src/lib/solver/engine.js";
import type { SolveBuild, SolveFilters, SolveRequest } from "../src/lib/solver/types.js";
import { FILTERS, GAME, INV, SKILLS } from "./abfInventory.js";

const GEMS = GAME.gems as unknown as Record<string, { level: number }>;
const optionOf = (stat: string) => Number(Object.keys(GEMS).find((id) => GEMS[id]!.level === 6 && JSON.stringify((GAME.options as unknown as Record<string, unknown>)[id]).includes(stat)));
const ATK = optionOf("ST_ATK");

async function solve(statFilters: SolveFilters["statFilters"], gems: number): Promise<{ builds: SolveBuild[]; permutations: number }> {
  const req = {
    mode: "score", heroUid: "H", inventory: { ...INV, looseGems: gems ? { [ATK]: gems } : {} }, game: GAME, userGeasLevels: null, userCodexLevel: null,
    heroPriority: {}, userSkills: SKILLS, filters: { ...FILTERS, statFilters }, topN: 1000, topK: 1000,
  } as unknown as SolveRequest;
  return solveChunk({ req, ...precomputeContext(req) }, 0, 1, 1000);
}
const keys = (builds: readonly SolveBuild[]) => builds.map((b) => b.pieceUids.join()).sort();

describe("minimums out of reach", () => {
  it("keep every combo that meets them, at the exact bound", async () => {
    const all = await solve({}, 0);
    expect(all.builds).toHaveLength(3 ** 6);
    const values = [...new Set(all.builds.map((b) => b.finalStats.atk))].sort((a, b) => a - b);
    const spds = [...new Set(all.builds.map((b) => b.finalStats.spd))].sort((a, b) => a - b);
    for (const q of [0.3, 0.7, 0.95, 1]) {
      const atk = values[Math.floor(q * (values.length - 1))]!;
      const spd = spds[Math.floor((1 - q) * (spds.length - 1))]!;
      const got = await solve({ atk: { min: atk }, spd: { min: spd } }, 0);
      expect(keys(got.builds)).toEqual(keys(all.builds.filter((b) => b.finalStats.atk >= atk && b.finalStats.spd >= spd)));
      expect(got.permutations).toBe(all.permutations);
    }
  });

  it("count the gems that can still go in", async () => {
    const bare = Math.max(...(await solve({}, 0)).builds.map((b) => b.finalStats.atk));
    const best = Math.max(...(await solve({}, 10)).builds.map((b) => b.finalStats.atk));
    expect(best).toBeGreaterThan(bare);
    expect((await solve({ atk: { min: best } }, 10)).builds.length).toBeGreaterThan(0);
    const none = await solve({ atk: { min: best + 5 } }, 10);
    expect(none.builds).toHaveLength(0);
    expect(none.permutations).toBe(3 ** 6);
  });
});
