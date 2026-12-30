// A SOLVE whose combo budget leaves pieces out searches twice (sevih, 20/12):
// the pieces ranked by priority, then by the rating that matters for the hero
// (`SolveArgs.column`), the results merged. The real engine behind a worker
// pool played in the test; Top % 0.0000001 keeps one piece per slot, so the
// first search only walks the SPD pieces the priority asks for.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { finalizeBuilds, solveChunk, withGemsForColumn } from "../src/lib/solver/engine.js";
import { solveArgsOf } from "../src/lib/solver/solveArgs.js";
import type { SolveArgs } from "../src/lib/solver/orchestrator.js";
import type { SolveBuild, SolveRequestMsg, WorkerOutput } from "../src/lib/solver/types.js";
import { FILTERS, GAME, INV, SKILLS } from "./abfInventory.js";

const solves: SolveRequestMsg[] = [];
class EngineWorker {
  onmessage: ((e: MessageEvent<WorkerOutput>) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  postMessage(msg: SolveRequestMsg | { type: "init" | "cancel" }): void {
    if (msg.type !== "solve") return;
    solves.push(msg);
    const ctx = { req: { ...msg, game: GAME, inventory: INV }, ...msg.precomputed };
    void solveChunk(ctx, msg.chunkIndex, msg.chunkCount, msg.topK).then(({ nearBuilds, ...r }) => this.onmessage?.({ data: {
      ...r, type: "result", solveId: msg.solveId,
      builds: finalizeBuilds(ctx, r.builds, msg.mode), columnBuilds: finalizeBuilds(ctx, withGemsForColumn(ctx, { ...r, nearBuilds }), msg.mode),
    } } as MessageEvent<WorkerOutput>));
  }
  terminate(): void {}
}
vi.mock("../src/workers/solver.worker.ts?worker", () => ({ default: EngineWorker }));
const { SolverOrchestrator } = await import("../src/lib/solver/orchestrator.js");

const ONE_PER_SLOT = 1e-7;
const progress: number[] = [];
function solve(over: Partial<SolveArgs>): Promise<SolveBuild[]> {
  solves.length = 0;
  progress.length = 0;
  return new Promise((resolve, reject) => {
    new SolverOrchestrator({ onProgress: (p) => progress.push(p.searched), onResult: resolve, onError: (m) => reject(new Error(m)) }).solve({
      mode: "score", heroUid: "H", inventory: INV, game: GAME, userGeasLevels: null, userCodexLevel: null, heroPriority: {},
      userSkills: SKILLS, filters: { ...FILTERS, topPct: ONE_PER_SLOT }, topN: 1000, topK: 1000, ...over,
    });
  });
}
const best = (rows: readonly SolveBuild[], by: "dmg" | "ehp"): number => Math.max(...rows.map((b) => b.ratings[by]));
/** Searches run: the fan-outs, told by their first chunk. */
const searches = () => solves.filter((m) => m.chunkIndex === 0);

beforeEach(() => {
  vi.stubGlobal("navigator", { hardwareConcurrency: 4 }); // → 3 workers
  vi.stubGlobal("localStorage", { getItem: () => null });
});
afterEach(() => vi.unstubAllGlobals());

describe("a search that found nothing under several Mins", () => {
  it("runs again with pieces kept for all of them", async () => {
    const all = await solve({ filters: FILTERS });
    const allB = all.find((b) => b.pieceUids.filter((u) => u.endsWith("-B")).length === 6)!;
    const statFilters = { atk: { min: allB.finalStats.atk }, spd: { min: allB.finalStats.spd } };
    const rows = await solve({ filters: { ...FILTERS, topPct: ONE_PER_SLOT, statFilters } });
    expect(searches().map((m) => m.minRescue ?? false)).toEqual([false, true]);
    expect(rows.map((b) => b.pieceUids.join())).toContain(allB.pieceUids.join());
    expect(progress.at(-1)).toBeGreaterThan(0);
    // SOLVE CP ranks the B pieces first: found at once, no other search.
    const cp = await solve({ mode: "cp", filters: { ...FILTERS, topPct: ONE_PER_SLOT, statFilters } });
    expect(cp.length > 0).toBe(true);
  });

  it("doesn't when builds were found, nor without a Min", async () => {
    await solve({ filters: { ...FILTERS, topPct: ONE_PER_SLOT, statFilters: { atk: { min: 1 } } } });
    expect(searches()).toHaveLength(1);
    expect(await solve({ filters: { ...FILTERS, topPct: ONE_PER_SLOT, ratingFilters: { dmg: { min: 1e12 } } } })).toEqual([]);
    expect(searches()).toHaveLength(1);
  });
});

describe("a SOLVE's second search", () => {
  it("finds the best damage of the whole inventory, which the priority's pieces miss", async () => {
    const truth = best(await solve({ filters: FILTERS }), "dmg");
    const first = await solve({});
    expect(searches()).toHaveLength(1);
    expect(best(first, "dmg")).toBeLessThan(truth);

    const both = await solve({ column: "dmg" });
    expect(searches().map((m) => m.columnRef?.column ?? null)).toEqual([null, "dmg"]);
    expect(best(both, "dmg")).toBe(truth);
    // The priority's own results stay, first, and nothing is listed twice.
    expect(both[0]).toEqual(first[0]);
    expect(new Set(both.map((b) => b.pieceUids.join())).size).toBe(both.length);
    // The counters add up over the two searches.
    expect(progress.at(-1)).toBe(both.length);
    expect([...progress].sort((a, b) => a - b)).toEqual(progress);
  });

  it("R-234: a Min the best build meets neither loses it nor finds better", async () => {
    const rows = await solve({ column: "dmg" });
    const top = rows.reduce((m, b) => (b.ratings.dmg > m.ratings.dmg ? b : m));
    for (const k of [1, 0.9, 0.5]) {
      const bounded = await solve({ column: "dmg", filters: { ...FILTERS, topPct: ONE_PER_SLOT, statFilters: { atk: { min: top.finalStats.atk * k } } } });
      expect(best(bounded, "dmg")).toBe(top.ratings.dmg);
    }
  });

  it("starts from the equipped pieces when the first search finds nothing", async () => {
    const truth = best(await solve({ filters: FILTERS }), "dmg");
    // Only the ATK pieces reach this damage: the first search has no result.
    const ratingFilters = { dmg: { min: truth } };
    expect(await solve({ filters: { ...FILTERS, topPct: ONE_PER_SLOT, ratingFilters } })).toEqual([]);
    const rows = await solve({ column: "dmg", filters: { ...FILTERS, topPct: ONE_PER_SLOT, ratingFilters } });
    expect(best(rows, "dmg")).toBe(truth);
  });

  it("isn't run when every piece was searched, nor in SOLVE CP", async () => {
    await solve({ column: "dmg", filters: FILTERS });
    expect(searches()).toHaveLength(1);
    await solve({ column: "dmg", mode: "cp" });
    expect(searches()).toHaveLength(1);
  });

  it("follows the hero's rule; Score has no second search", () => {
    const inputs = {
      mode: "score" as const, hero: INV.characters[0]!, inventory: INV, game: GAME, userGeasLevels: null, userCodexLevel: null,
      heroPriority: {}, excludedPieceUids: undefined, worklistClaims: undefined, presetHolds: undefined, targetPresetNum: null, filters: FILTERS,
    };
    expect(solveArgsOf({ ...inputs, rule: "ehp" }, { topN: 1, topK: 1 }).column).toBe("ehp");
    expect(solveArgsOf({ ...inputs, rule: "score" }, { topN: 1, topK: 1 }).column).toBeUndefined();
  });
});
