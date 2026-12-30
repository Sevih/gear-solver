// SOLVE CP weighs the gems and the Chaos pieces on one outfit before it searches:
// the worn one, then, in a second search, the best build of the first (sevih,
// 24/12). The hero's priority steers neither. The real engine behind a worker
// pool played in the test: a naked hero, whose crit damage is worth little until
// the gear brings the crit rate.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveStat, type GearPiece, type Inventory, type RolledStat } from "@gear-solver/core";
import { finalizeBuilds, mergeResults, prepareContext, reevaluateBuilds, solveChunk, withGemsForColumn } from "../src/lib/solver/engine.js";
import type { SolveArgs } from "../src/lib/solver/orchestrator.js";
import type { SolveBuild, SolveFilters, SolveRequest, SolveRequestMsg, WorkerOutput } from "../src/lib/solver/types.js";
import { FILTERS, GAME, INV, SKILLS } from "./abfInventory.js";

const gemId = (stat: string) => Number(Object.keys(GAME.gems!).reverse().find((id) => resolveStat(Number(id), 1, GAME.options)?.stat === stat)!);
const [ATK, CHD] = [gemId("atkPct"), gemId("critDmg")];
const roll = (stat: string, value: number, percent: boolean): RolledStat => ({ stat, value, percent, ticks: 1 } as RolledStat);
const talisman = INV.gear.find((g) => g.slot === "ooparts")!;
const spare = (id: number) => ({ ...talisman, uid: `spare-${id}`, enhanceLevel: 10, main: [], gemSlots: Array<number>(5).fill(id) }) as GearPiece;
const reactor = (uid: string, main: RolledStat) => ({ ...talisman, uid, slot: "chaosReactor", main: [main], gemSlots: [] }) as GearPiece;
/** Every piece also brings 16 % CHC: 100 % with the six of them. */
const crit = INV.gear.map((g) => (g.slot === "ooparts" ? { ...g, enhanceLevel: 10, gemSlots: [0, 0, 0, 0, 0] } : { ...g, subs: [...g.subs, roll("critRate", 16, true)] }) as GearPiece);
const POOL = { ...INV, gear: [...crit, spare(ATK), spare(CHD), reactor("r-atk", roll("atkPct", 10, true)), reactor("r-chd", roll("critDmg", 10, true))] } as Inventory;

let inventory = POOL;
const solves: SolveRequestMsg[] = [];
/** Answers held back once `hold` searches are out: a search that never ends. */
let hold = Infinity;
let cancelled = 0;
class EngineWorker {
  onmessage: ((e: MessageEvent<WorkerOutput>) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  postMessage(msg: SolveRequestMsg | { type: "init" | "cancel" }): void {
    if (msg.type === "cancel") cancelled++;
    if (msg.type !== "solve") return;
    solves.push(msg);
    if (searches().length > hold) return;
    const ctx = { req: { ...msg, game: GAME, inventory }, ...msg.precomputed };
    void solveChunk(ctx, msg.chunkIndex, msg.chunkCount, msg.topK).then(({ nearBuilds, ...r }) => this.onmessage?.({ data: {
      ...r, type: "result", solveId: msg.solveId,
      builds: finalizeBuilds(ctx, r.builds, msg.mode), columnBuilds: finalizeBuilds(ctx, withGemsForColumn(ctx, { ...r, nearBuilds }), msg.mode),
    } } as MessageEvent<WorkerOutput>));
  }
  terminate(): void {}
}
vi.mock("../src/workers/solver.worker.ts?worker", () => ({ default: EngineWorker }));
const { SolverOrchestrator } = await import("../src/lib/solver/orchestrator.js");

const args = (filters: Partial<SolveFilters> = {}, over: Partial<SolveArgs> = {}): SolveArgs => ({
  mode: "cp", heroUid: "H", inventory, game: GAME, userGeasLevels: null, userCodexLevel: null, heroPriority: {},
  userSkills: SKILLS, filters: { ...FILTERS, priority: {}, ...filters }, topN: 1000, topK: 1000, ...over,
});
const progress: Array<{ permutations: number; searched: number }> = [];
let results = 0;
function solve(a: SolveArgs, onStart?: (o: InstanceType<typeof SolverOrchestrator>) => void): Promise<SolveBuild[]> {
  solves.length = progress.length = cancelled = results = 0;
  return new Promise((resolve, reject) => {
    const o = new SolverOrchestrator({ onProgress: (p) => progress.push(p), onResult: (b) => { results++; resolve(b); }, onError: (m) => reject(new Error(m)) });
    o.solve(a);
    onStart?.(o);
  });
}
const searches = () => solves.filter((m) => m.chunkIndex === 0);
/** What one search finds, its gems and Chaos pieces weighed on `cpRef` or the worn gear. */
async function alone(msg: SolveRequestMsg): Promise<SolveBuild[]> {
  const ctx = { req: { ...msg, game: GAME, inventory }, ...msg.precomputed };
  const r = await solveChunk(ctx, 0, 1, 1000);
  return finalizeBuilds(ctx, r.builds, "cp");
}
const topCp = (rows: readonly SolveBuild[]) => Math.max(...rows.map((b) => b.cp!));

beforeEach(() => {
  inventory = POOL;
  hold = Infinity;
  vi.stubGlobal("navigator", { hardwareConcurrency: 4 }); // → 3 workers
  vi.stubGlobal("localStorage", { getItem: () => null });
});
afterEach(() => vi.unstubAllGlobals());

const row = (b: SolveBuild) => [b.pieceUids.join(), b.chaosUids?.join(), b.gemAllocation, b.cp];
const ONE_PER_SLOT = 1e-7;

describe("SOLVE CP's second search", () => {
  it("weighs the gems and the Chaos pieces on the best build of the first, and keeps the best of both", async () => {
    const rows = await solve(args());
    expect(searches()).toHaveLength(2);
    const [first, second] = [await alone(searches()[0]!), await alone(searches()[1]!)];
    // Naked, the hero takes ATK; the crit rate of the gear makes it crit damage.
    expect([first[0]!.chaosUids, new Set(first[0]!.gemAllocation.talisman)]).toEqual([["r-atk"], new Set([ATK])]);
    expect(searches()[1]!.cpRef).toEqual({ pieceUids: first[0]!.pieceUids, chaosUids: ["r-atk"], gemAllocation: first[0]!.gemAllocation });
    expect([rows[0]!.chaosUids, new Set(rows[0]!.gemAllocation.talisman)]).toEqual([["r-chd"], new Set([CHD])]);
    expect(topCp(second)).toBeGreaterThan(topCp(first));
    expect(rows[0]!.cp).toBe(topCp(second));
    // Every combination is listed once, with its higher CP.
    expect(new Set(rows.map((b) => b.pieceUids.join())).size).toBe(rows.length);
    // The changes are counted against what the hero wears, not that reference.
    expect(rows[0]!.upg).toBe(7);
  });

  it("the counters add up over the two, and one result comes out", async () => {
    await solve(args());
    const each = await Promise.all(searches().map((m) => solveChunk({ req: { ...m, game: GAME, inventory }, ...m.precomputed! }, 0, 1, 1)));
    expect(progress.at(-1)!.permutations).toBe(each[0]!.permutations + each[1]!.permutations);
    expect(progress.map((p) => p.permutations)).toEqual(progress.map((p) => p.permutations).sort((a, b) => a - b));
    expect(results).toBe(1);
  });

  it("a cancel during the second gives the rows of the first", async () => {
    hold = 1;
    const rows = await solve(args(), (o) => { void vi.waitFor(() => expect(searches()).toHaveLength(2)).then(() => o.cancel()); });
    expect(rows[0]!.cp).toBe(topCp(await alone(searches()[0]!)));
    expect(cancelled).toBeGreaterThan(0);
    expect(results).toBe(1);
  });

  it("isn't run when it would try nothing else: the hero wears the best build", async () => {
    const best = (await solve(args()))[0]!;
    const on = new Set([...best.pieceUids, ...best.chaosUids!]);
    inventory = { ...POOL, gear: POOL.gear.map((g) => (on.has(g.uid) ? { ...g, equippedBy: "H", ...(g.slot === "ooparts" ? { gemSlots: [...best.gemAllocation.talisman] } : {}) } : g)) };
    expect((await solve(args()))[0]!.cp).toBe(best.cp);
    expect(searches()).toHaveLength(1);
  });

  it("isn't run when one search is asked for", async () => {
    const rows = await solve(args({}, { oneSearch: true }));
    expect(searches()).toHaveLength(1);
    expect(rows[0]!.cp).toBe(topCp(await alone(searches()[0]!)));
  });

  it("a worse second search changes nothing", async () => {
    const [good, other] = await solve(args());
    const worse = { ...good!, cp: good!.cp! - 1 };
    expect(mergeResults([worse, other!, good!], [], "cp", 10)).toEqual([good, other]);
  });

  it("follows a search run again for the Mins, with the same pieces kept", async () => {
    // Without its crit rate, a B piece is no longer the CP's pick: only the Mins together need it.
    inventory = { ...POOL, gear: POOL.gear.map((g) => (g.uid.endsWith("-B") ? { ...g, subs: g.subs.slice(0, 2) } : g)) };
    const options = { ...FILTERS.options, noGems: true }; // ATK gems would reach the Min
    const allB = (await solve(args({ options }, { topN: 1e4, topK: 1e4 }))).find((b) => b.pieceUids.filter((u) => u.endsWith("-B")).length === 6)!;
    const statFilters = { atk: { min: allB.finalStats.atk }, spd: { min: allB.finalStats.spd } };
    const rows = await solve(args({ options, topPct: ONE_PER_SLOT, statFilters }));
    expect(searches().map((m) => [m.minRescue ?? false, m.cpRef != null])).toEqual([[false, false], [true, false], [true, true]]);
    expect(rows.length).toBeGreaterThan(0);
  });

  /** The context of a second search on `cpRef`. */
  const second = (cpRef: SolveRequest["cpRef"], topPct = 100) =>
    prepareContext({ ...args({ topPct }), solveId: 1, cpRef } as unknown as SolveRequest);

  it("keeps the pieces of its reference through the budget, whatever the hero wears", () => {
    // One piece per slot by CP, never the F one: only its pin keeps it.
    const slots = ["weapon", "helmet", "armor", "gloves", "boots", "accessory"] as const;
    inventory = { ...POOL, gear: POOL.gear.map((g) => (g.uid.endsWith("-A") ? { ...g, equippedBy: "H" } : g)) };
    const { pools } = second({ pieceUids: slots.map((s) => `${s}-F`), chaosUids: [], gemAllocation: { talisman: [], ee: [] } }, ONE_PER_SLOT);
    for (const slot of slots) expect([slot, pools[slot].length, pools[slot].some((p) => p.uid === `${slot}-F`)]).toEqual([slot, 2, true]);
  });

  it("weighs the Chaos pieces with the gems of its reference on", () => {
    inventory = { ...POOL, gear: POOL.gear.map((g) => (g.uid === "r-atk" ? reactor("r-atk", roll("atkPct", 18, true)) : g)) };
    const pieceUids = INV.gear.filter((g) => g.uid.endsWith("-A") || g.slot === "ooparts").map((g) => g.uid);
    const reactorWith = (id: number) => second({ pieceUids, chaosUids: ["r-atk"], gemAllocation: { talisman: Array<number>(5).fill(id), ee: [] } }).chaos.map((p) => p.uid);
    // The game's CP jumps past 200 % CHD: 180 % here, 200 % with the gems, so the reactor passes it.
    expect(reactorWith(ATK)).toEqual(["r-atk"]);
    expect(reactorWith(CHD)).toEqual(["r-chd"]);
  });

  it("the rows scored again on the same inventory keep their gems, Chaos pieces and CP", async () => {
    const rows = await solve(args({}, { topN: 30 }));
    const again = await reevaluateBuilds({ ...searches()[0]!, game: GAME, inventory } as SolveRequest, rows);
    expect(again.map(row)).toEqual(rows.map(row));
  });
});

describe("SOLVE CP and the hero's priority", () => {
  it("finds the same builds with one as without: pieces, gems, Chaos pieces", async () => {
    for (const topPct of [ONE_PER_SLOT, 100]) {
      const without = await solve(args({ topPct }));
      const withIt = await solve(args({ topPct, priority: { spd: 3, critRate: 2, critDmg: -1 } }));
      expect(withIt.map(row)).toEqual(without.map(row));
      // It still scores the rows.
      expect(withIt[0]!.score).not.toBe(0);
    }
  });

  it("SOLVE still follows it", async () => {
    const top = async (priority: Record<string, number>) => (await solve(args({ priority }, { mode: "score" })))[0]!;
    expect(new Set((await top({ critDmg: 3 })).gemAllocation.talisman)).toEqual(new Set([CHD]));
    expect(new Set((await top({ atk: 3 })).gemAllocation.talisman)).toEqual(new Set([ATK]));
    expect(searches()).toHaveLength(1);
  });
});

describe("Mins the picked reactor puts out of reach (GS-4)", () => {
  const worn = (g: GearPiece) => ({ ...g, equippedBy: "H" });
  const EFF = roll("eff", 20, true), RES = roll("effRes", 20, true);
  /** No crit: the CP and an ATK priority both take the ATK reactor. */
  const withReactors = (...reactors: GearPiece[]) => { inventory = { ...INV, gear: [...INV.gear, reactor("r-atk", roll("atkPct", 10, true)), ...reactors] } as Inventory; };
  const reactorsTried = () => searches().map((m) => m.precomputed!.chaos.map((p) => p.uid).join());
  /** The most of `stat` a build has with only `uid` as reactor. */
  const reach = async (stat: "eff" | "effRes", uid: string) => {
    const all = inventory;
    inventory = { ...all, gear: all.gear.filter((g) => g.slot !== "chaosReactor" || g.uid === uid) } as Inventory;
    const rows = await solve(args());
    inventory = all;
    return Math.max(...rows.map((b) => b.finalStats[stat]));
  };

  for (const mode of ["cp", "score"] as const) {
    it(`${mode}: tries the worn reactor again, and keeps it in what follows`, async () => {
      withReactors(worn(reactor("r-eff", EFF)));
      const statFilters = { eff: { min: await reach("eff", "r-eff") } };
      const a = args({ statFilters, ...(mode === "score" ? { priority: { atk: 1 } } : {}) }, { mode });
      const rows = await solve(a);
      expect(rows.length).toBeGreaterThan(0);
      expect(new Set(rows.map((b) => b.chaosUids!.join()))).toEqual(new Set(["r-eff"]));
      expect(reactorsTried().slice(0, 2)).toEqual(["r-atk", "r-eff"]);
      expect(new Set(reactorsTried().slice(1))).toEqual(new Set(["r-eff"]));
      expect(results).toBe(1);
      // Read again after an import: still weighed with that reactor.
      const req = { ...searches()[0]!, precomputed: undefined, minReactor: undefined, game: GAME, inventory } as unknown as SolveRequest;
      expect((await reevaluateBuilds(req, rows)).map(row)).toEqual(rows.map(row));
    });
  }

  it("then the one that helps the Mins most", async () => {
    withReactors(worn(reactor("r-res", RES)), reactor("r-eff-", roll("eff", 5, true)), reactor("r-eff", EFF));
    const statFilters = { eff: { min: await reach("eff", "r-eff") } };
    const rows = await solve(args({ statFilters }));
    expect(rows.length).toBeGreaterThan(0);
    // The worn one gives no EFF: not even tried.
    expect(reactorsTried().slice(0, 2)).toEqual(["r-atk", "r-eff"]);
  });

  it("one search when builds are found, or when no reactor gives more of the Mins", async () => {
    withReactors(worn(reactor("r-eff", EFF)));
    await solve(args({ statFilters: { eff: { min: 0 } }, priority: { atk: 1 } }, { mode: "score" }));
    expect(reactorsTried()).toEqual(["r-atk"]);
    expect(await solve(args({ statFilters: { spd: { min: 1e6 } }, priority: { atk: 1 } }, { mode: "score" }))).toEqual([]);
    expect(reactorsTried()).toEqual(["r-atk"]);
    // Out of reach whatever the reactor: one more search, then the answer.
    expect(await solve(args({ statFilters: { eff: { min: 1e6 } }, priority: { atk: 1 } }, { mode: "score" }))).toEqual([]);
    expect(reactorsTried()).toEqual(["r-atk", "r-eff"]);
    expect(results).toBe(1);
  });

  it("says it searches again for the Mins, and only then (R-528)", async () => {
    withReactors(worn(reactor("r-eff", EFF)));
    progress.length = 0;
    await solve(args({ statFilters: { eff: { min: 0 } }, priority: { atk: 1 } }, { mode: "score" }));
    expect(progress.some((p) => (p as { retry?: boolean }).retry)).toBe(false);
    progress.length = 0;
    await solve(args({ statFilters: { eff: { min: 1e6 } }, priority: { atk: 1 } }, { mode: "score" }));
    expect(progress.some((p) => (p as { retry?: boolean }).retry)).toBe(true);
    expect((progress.at(-1) as { retry?: boolean }).retry).toBeUndefined();
  });
});
