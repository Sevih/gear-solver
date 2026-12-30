/**
 * "Build team"'s member solves (G140, lib/teams/teamSolver.ts) on a fake
 * orchestrator: the request is the Optimizer's (`solveArgsOf`) under the
 * team's piece rule — scope "all", the member's exclusion, the other members'
 * retained pieces' gems out of the gem pool (G142), no hero rank,
 * Worklist claim, preset hold or target preset — with Settings › Solver's topN
 * / topK; the best result comes back, an empty one with the solver's reason,
 * a failure with its message; dispose tears the pool down.
 */
import { describe, expect, it, vi } from "vitest";
import type { Character, GameData, Inventory } from "@gear-solver/core";
import type { SolveBuild } from "../src/lib/solver/types.js";

const orch = vi.hoisted(() => {
  type Cb = {
    onProgress: (p: { permutations: number; searched: number; poolSizes?: unknown }) => void;
    onResult: (builds: unknown[], ms: number, debug?: unknown, tick?: unknown, cause?: unknown) => void;
    onError: (msg: string) => void;
  };
  const state = { cb: null as Cb | null, solves: [] as Array<Record<string, unknown>>, disposed: 0 };
  class FakeOrchestrator {
    constructor(cb: Cb) { state.cb = cb; }
    solve(args: Record<string, unknown>) { state.solves.push(args); }
    cancel() {}
    estimate() {}
    dispose() { state.disposed++; }
  }
  return { state, FakeOrchestrator };
});
vi.mock("../src/lib/solver/orchestrator.js", () => ({ SolverOrchestrator: orch.FakeOrchestrator }));

const { createTeamSolver } = await import("../src/lib/teams/teamSolver.js");
const { runPresetsReoptimize } = await import("../src/lib/presets/reoptimize.js");
const { filterDefaults } = await import("../src/lib/solver/builderFilters.js");

const hero = { uid: "ak", charId: 7, skills: { first: 1, second: 2, ultimate: 3, chainPassive: 4 } } as unknown as Character;
const inventory = { gear: [], characters: [hero], presets: [] } as unknown as Inventory;
const game = {} as GameData;
const build = (cp: number): SolveBuild => ({
  pieceUids: ["w1", "", "", "", "", "", "", ""], gemAllocation: { talisman: [], ee: [] },
  finalStats: {} as SolveBuild["finalStats"], ratings: {} as SolveBuild["ratings"], score: cp, cp, upg: 0,
});

describe("createTeamSolver", () => {
  it("asks the orchestrator the Optimizer's request under the team's rule, and returns the best result", async () => {
    const solver = createTeamSolver({ inventory, game, userGeasLevels: null, userCodexLevel: 12, topN: 300, topK: 40 });
    const filters = filterDefaults("classic", false);
    filters.options = { ...filters.options, equippedScope: "unequipped" as typeof filters.options.equippedScope };
    const p = solver.solve({ heroUid: "ak", filters, mode: "cp", exclusion: new Set(["x1", "w9"]), gemReserved: new Set(["t2"]), talismanMains: new Map([["atkPct", "ma"]]), talismanBuffs: [{ stat: "critDmg", value: 12, percent: true, fromBuff: true, heroUid: "ma" }], rule: "score" });
    const req = orch.state.solves.at(-1)!;
    expect(req).toMatchObject({
      mode: "cp", heroUid: "ak", inventory, game, userCodexLevel: 12, heroPriority: {}, worklistClaims: undefined,
      presetHolds: undefined, targetPresetNum: null, topN: 300, topK: 40,
      userSkills: { first: 1, second: 2, ultimate: 3, chainPassive: 4 },
    });
    expect(req.excludedPieceUids).toEqual(["x1", "w9"]);
    expect(req.gemReservedPieceUids).toEqual(["t2"]);
    // The earlier members' Talisman mains (G143), never in the member's filters.
    expect(req.reservedTalismanMains).toEqual(["atkPct"]);
    // The other members' Talisman mains its stats count (G144), without the member.
    expect(req.teamTalismanBuffs).toEqual([{ stat: "critDmg", value: 12, percent: true, fromBuff: true }]);
    expect((req.filters as { mainExcludes: Record<string, unknown> }).mainExcludes).toEqual({});
    expect((req.filters as { options: { equippedScope: string } }).options.equippedScope).toBe("all");
    expect(req).not.toHaveProperty("pinPieceUids");
    expect(req).not.toHaveProperty("oneSearch");
    orch.state.cb!.onResult([build(900), build(800)], 10, undefined, null, null);
    await expect(p).resolves.toEqual({ build: build(900), reason: null });
    solver.dispose();
    expect(orch.state.disposed).toBe(1);
  });

  it("asks for one search when the caller does (the ranking of « Suggest supporters »)", () => {
    const solver = createTeamSolver({ inventory, game, userGeasLevels: null, userCodexLevel: null, topN: 50, topK: 20 });
    void solver.solve({ heroUid: "ak", filters: filterDefaults("classic", false), mode: "cp", exclusion: new Set(), gemReserved: new Set(), talismanMains: new Map(), talismanBuffs: [], rule: "score", oneSearch: true });
    expect(orch.state.solves.at(-1)).toMatchObject({ mode: "cp", oneSearch: true });
    solver.dispose();
  });

  it("the member's rule picks among the results: the best Damage or EHP, the first for Score (demand 6)", async () => {
    const solver = createTeamSolver({ inventory, game, userGeasLevels: null, userCodexLevel: null, topN: 50, topK: 20 });
    const filters = filterDefaults("classic", false);
    const rated = (cp: number, dmg: number, ehp: number) => ({ ...build(cp), ratings: { dmg, ehp } as SolveBuild["ratings"] });
    const results = [rated(900, 10, 300), rated(800, 30, 100), rated(700, 20, 500)];
    const run = async (rule: "dmg" | "ehp" | "score") => {
      const p = solver.solve({ heroUid: "ak", filters, mode: "score", exclusion: new Set(), gemReserved: new Set(), talismanMains: new Map(), talismanBuffs: [], rule });
      orch.state.cb!.onResult(results, 1, undefined, null, null);
      return (await p).build!.cp;
    };
    expect(await run("dmg")).toBe(800);
    expect(await run("ehp")).toBe(700);
    expect(await run("score")).toBe(900);
    solver.dispose();
  });

  it("no result: the solver's reason (an emptied slot); a failure: its message; a hero gone: said so", async () => {
    const solver = createTeamSolver({ inventory, game, userGeasLevels: null, userCodexLevel: null, topN: 200, topK: 20 });
    const filters = filterDefaults("classic", false);
    const empty = solver.solve({ heroUid: "ak", filters, mode: "score", exclusion: new Set(), gemReserved: new Set(), talismanMains: new Map(), talismanBuffs: [], rule: "score" });
    orch.state.cb!.onProgress({ permutations: 0, searched: 0, poolSizes: { weapon: { hit: 0, of: 4 }, helmet: { hit: 2, of: 2 } } });
    expect(orch.state.solves.at(-1)).not.toHaveProperty("gemReservedPieceUids");
    expect(orch.state.solves.at(-1)).not.toHaveProperty("reservedTalismanMains");
    expect(orch.state.solves.at(-1)).not.toHaveProperty("teamTalismanBuffs");
    orch.state.cb!.onResult([], 5, undefined, null, null);
    await expect(empty).resolves.toEqual({ build: null, emptySlots: ["weapon"], reason: "A slot has no pieces left after filtering — Weapon: 0 pieces after filters" });
    const failed = solver.solve({ heroUid: "ak", filters, mode: "score", exclusion: new Set(), gemReserved: new Set(), talismanMains: new Map(), talismanBuffs: [], rule: "score" });
    orch.state.cb!.onError("worker 0: boom");
    await expect(failed).resolves.toEqual({ build: null, reason: "Solve failed: worker 0: boom" });
    const solves = orch.state.solves.length;
    await expect(solver.solve({ heroUid: "gone", filters, mode: "score", exclusion: new Set(), gemReserved: new Set(), talismanMains: new Map(), talismanBuffs: [], rule: "score" })).resolves.toEqual({ build: null, reason: "No longer in the roster" });
    expect(orch.state.solves.length).toBe(solves);
  });
});

// Stop in « Re-optimize presets » cuts the solve in progress (30/12: it waited for it).
it("abort ends the pass at once: the preset applied stays, the one being solved gets no decision", async () => {
  const solver = createTeamSolver({ inventory, game, userGeasLevels: null, userCodexLevel: null, topN: 10, topK: 10 });
  const before = orch.state.solves.length;
  const [asked, done, reasons] = [[] as number[], [] as number[], [] as number[]];
  let stopped = false;
  const target = (presetNum: number) => ({ presetNum, presetName: `P${presetNum}`, heroUid: "ak", rule: "score" as const });
  const pass = runPresetsReoptimize({
    targets: [target(1), { ...target(2), heroUid: "b" }, target(3)], excluded: new Set(), presetPieces: new Map(),
    filtersOf: async () => ({ filters: filterDefaults("disable", false) }), heldReason: (t) => { reasons.push(t.presetNum); return null; },
    solve: (r) => solver.solve({ ...r, heroUid: "ak" }), decide: (o) => { asked.push(o.presetNum); return "apply"; },
    shouldStop: () => stopped, onDone: (r) => done.push(r.presetNum),
  });
  await vi.waitFor(() => expect(orch.state.solves.length).toBe(before + 1));
  orch.state.cb!.onResult([build(5)], 1);
  await vi.waitFor(() => expect(orch.state.solves.length).toBe(before + 2));
  stopped = true;
  solver.abort();
  const records = await pass;
  expect(records.map((r) => [r.presetNum, r.decision, r.build?.cp])).toEqual([[1, "apply", 5]]);
  expect([asked, done, reasons]).toEqual([[1], [1], []]);
  expect(orch.state.solves.length).toBe(before + 2);
});
