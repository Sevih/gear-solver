// A SOLVE keeps, beside its top by Score, the best builds of each rating
// column (sevih, 20/12): sorting the table on Damage shows the most damage the
// search met, so a Min — which only removes builds — can't find more. Real
// engine, real contract, every combo walked (Top % 100).
//
// The priority asks for SPD (`abfInventory`): the top by Score is all F, the
// damage is in A, the DPS between.
import { describe, expect, it } from "vitest";
import { finalizeBuilds, mergeResults, precomputeContext, RATING_COLUMNS, solveChunk } from "../src/lib/solver/engine.js";
import { FILTERS, GAME, INV, SKILLS } from "./abfInventory.js";
import type { SolveBuild, SolveFilters, SolveMode, SolveRequest } from "../src/lib/solver/types.js";

/** The rows of a solve keeping `top` builds by its objective, over `chunks`. */
async function solve(mode: SolveMode, top: number, statFilters: SolveFilters["statFilters"] = {}, chunks = 1): Promise<SolveBuild[]> {
  const req: SolveRequest = {
    type: "solve", solveId: 1, mode, heroUid: "H", game: GAME, inventory: INV,
    userGeasLevels: null, userCodexLevel: null, heroPriority: {}, userSkills: SKILLS,
    topK: top, chunkIndex: 0, chunkCount: chunks,
    filters: { ...FILTERS, statFilters },
  };
  const ctx = { req, ...precomputeContext(req) };
  const parts = await Promise.all(Array.from({ length: chunks }, (_, i) => solveChunk(ctx, i, chunks, top)));
  return mergeResults(
    finalizeBuilds(ctx, parts.flatMap((p) => p.builds), mode), finalizeBuilds(ctx, parts.flatMap((p) => p.columnBuilds), mode), mode, top,
  );
}
const best = (rows: readonly SolveBuild[], by: (typeof RATING_COLUMNS)[number]) => Math.max(...rows.map((b) => b.ratings[by]));

describe("a SOLVE keeps the best builds of each rating column", () => {
  it("finds the best of every column, as a solve that keeps every build", async () => {
    const every = await solve("score", 1000);
    expect(every.length).toBe(3 ** 6);
    const rows = await solve("score", 5);
    for (const by of RATING_COLUMNS) expect(best(rows, by)).toBe(best(every, by));
    // The five by Score alone miss the best damage.
    expect(best(every.slice(0, 5), "dmg")).toBeLessThan(best(every, "dmg"));
  });

  it("no Min on ATK finds more damage than the solve without it", async () => {
    const free = best(await solve("score", 5), "dmg");
    const atk = (await solve("score", 1000)).map((b) => b.finalStats.atk);
    const [low, high] = [Math.min(...atk), Math.max(...atk)];
    for (const k of [0.2, 0.5, 0.8, 1]) {
      const rows = await solve("score", 5, { atk: { min: low + (high - low) * k } });
      expect(rows.length).toBeGreaterThan(0);
      expect(best(rows, "dmg")).toBeLessThanOrEqual(free);
    }
  });

  it("keeps the order by Score, without doubles, whatever the split", async () => {
    const rows = await solve("score", 5);
    const scores = rows.map((b) => b.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(new Set(rows.map((b) => b.pieceUids.join())).size).toBe(rows.length);
    expect((await solve("score", 5, {}, 3)).slice(0, 5)).toEqual(rows.slice(0, 5));
    for (const by of RATING_COLUMNS) expect(best(await solve("score", 5, {}, 3), by)).toBe(best(rows, by));
  });

  it("SOLVE CP keeps its own top only", async () => {
    expect((await solve("cp", 5)).length).toBe(5);
  });
});
