// The real solver worker (`workers/solver.worker.ts`) on its own messages, with
// the worker scope played by the test: one answer per solve, none from a solve
// superseded or cancelled, an error before `init`, and a partial `init` that
// keeps the other half. The rest of the suite plays the worker itself.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { precomputeContext } from "../src/lib/solver/engine.js";
import type { SolveRequest, WorkerInput, WorkerOutput } from "../src/lib/solver/types.js";
import { FILTERS, GAME, INV, SKILLS } from "./abfInventory.js";

const scope: { onmessage: ((e: { data: WorkerInput }) => void) | null; postMessage: (m: WorkerOutput) => void; performance: Performance } = {
  onmessage: null, postMessage: () => {}, performance,
};
let out: WorkerOutput[] = [];
const send = (data: WorkerInput) => scope.onmessage!({ data });
/** What the orchestrator sends: the lean request and the precompute of `inventory`. */
const solve = (solveId: number, inventory = INV) => {
  const lean: Omit<SolveRequest, "game" | "inventory"> = {
    type: "solve", solveId, mode: "score", heroUid: "H", userGeasLevels: null, userCodexLevel: null, heroPriority: {},
    userSkills: SKILLS, filters: FILTERS, topK: 1000, chunkIndex: 0, chunkCount: 1,
  };
  send({ ...lean, precomputed: precomputeContext({ ...lean, game: GAME, inventory }) });
};
const results = () => out.filter((m) => m.type === "result");
/** Long enough for a solve of this inventory to answer, were it going to. */
const settle = () => new Promise((r) => setTimeout(r, 200));

beforeEach(async () => {
  out = [];
  scope.postMessage = (m) => { out.push(m); };
  vi.stubGlobal("self", scope);
  vi.resetModules();
  await import("../src/workers/solver.worker.js");
});

describe("solver worker", () => {
  it("answers a solve with every build of its slice", async () => {
    send({ type: "init", game: GAME, inventory: INV });
    solve(1);
    await vi.waitFor(() => expect(results()).toHaveLength(1));
    expect(results()[0]).toMatchObject({ solveId: 1, permutations: 729 });
    expect((results()[0] as Extract<WorkerOutput, { type: "result" }>).builds).toHaveLength(729);
  });

  it("solve A then B at once: only B answers", async () => {
    send({ type: "init", game: GAME, inventory: INV });
    solve(1);
    solve(2);
    await vi.waitFor(() => expect(results()).toHaveLength(1));
    await settle();
    expect(results().map((m) => m.type === "result" && m.solveId)).toEqual([2]);
    expect(out.some((m) => m.type === "error")).toBe(false);
  });

  it("a cancelled solve answers nothing", async () => {
    send({ type: "init", game: GAME, inventory: INV });
    solve(1);
    send({ type: "cancel" });
    await settle();
    expect(results()).toEqual([]);
  });

  it("a solve before init is an error, not a silence", () => {
    solve(7);
    expect(out).toEqual([{ type: "error", solveId: 7, message: expect.stringContaining("before init") }]);
  });

  it("an init with the inventory alone keeps the tables", async () => {
    send({ type: "init", game: GAME, inventory: INV });
    const less = { ...INV, gear: INV.gear.filter((g) => !g.uid.endsWith("-F")) };
    send({ type: "init", inventory: less });
    solve(3, less);
    await vi.waitFor(() => expect(results()).toHaveLength(1));
    expect(results()[0]).toMatchObject({ solveId: 3, permutations: 64 });
  });
});
