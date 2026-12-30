/**
 * The wait between « Re-optimize presets » and its window
 * (`lib/presets/reoptimizeGate.ts`), driven through the real pass: Apply runs
 * the preset's Worklist queue before the pass goes on, Skip doesn't, Stop
 * while a preset waits ends the pass, and so does the window going away
 * (the hook's unmount). The hook only wires it (source checks).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { GearPiece } from "@gear-solver/core";
import { filterDefaults } from "../src/lib/solver/builderFilters.js";
import type { SolveBuild } from "../src/lib/solver/types.js";
import { runPresetsReoptimize, type ReoptimizeOutcome, type ReoptimizeTarget } from "../src/lib/presets/reoptimize.js";
import { createDecisionGate, type DecisionGate } from "../src/lib/presets/reoptimizeGate.js";

const build = (uids: string[]): SolveBuild => ({
  pieceUids: [...uids, ...Array(8 - uids.length).fill("")], gemAllocation: { talisman: [], ee: [] },
  finalStats: {} as SolveBuild["finalStats"], ratings: {} as SolveBuild["ratings"], score: 1, cp: 1, upg: 0,
});
const targets: ReoptimizeTarget[] = [
  { presetNum: 1, presetName: "P1", heroUid: "a", rule: "dmg" },
  { presetNum: 2, presetName: "P2", heroUid: "b", rule: "dmg" },
  { presetNum: 3, presetName: "P3", heroUid: "c", rule: "dmg" },
];

/** The pass as the hook runs it: each preset asks the gate; the « window »
 *  answers with `click(gate, index)` once the preset shows. */
async function run(click: (gate: DecisionGate, index: number) => void, opts: { stopFlag?: { v: boolean } } = {}) {
  const shown: number[] = [];
  const queued: number[] = [];
  const gate = createDecisionGate((_o, index) => { shown.push(index); queueMicrotask(() => click(gate, index)); });
  const records = await runPresetsReoptimize({
    targets, excluded: new Set(), presetPieces: new Map<number, GearPiece[]>(),
    filtersOf: async () => ({ filters: filterDefaults("classic", false) }),
    solve: async (req) => ({ build: build([`w-${req.heroUid}`]), reason: null }),
    decide: (o: ReoptimizeOutcome, index) => gate.ask(o, index, () => queued.push(o.presetNum)),
    shouldStop: () => opts.stopFlag?.v ?? false,
  });
  return { records, shown, queued, gate };
}

describe("the decision gate", () => {
  it("Apply queues the preset's entry before the pass goes on; Skip queues nothing", async () => {
    const { records, shown, queued } = await run((g, i) => (i === 1 ? g.skip() : g.apply()));
    expect(shown).toEqual([0, 1, 2]);
    expect(records.map((r) => [r.presetNum, r.decision])).toEqual([[1, "apply"], [2, "skip"], [3, "apply"]]);
    expect(queued).toEqual([1, 3]);
  });

  it("Stop while a preset waits ends the pass at once: nothing queued for it, the next not solved", async () => {
    const { records, shown, queued, gate } = await run((g, i) => (i === 1 ? g.stop() : g.apply()));
    expect(shown).toEqual([0, 1]);
    expect(records.map((r) => r.presetNum)).toEqual([1]);
    expect(queued).toEqual([1]);
    // Nothing waits any more: the buttons answer nothing.
    expect(gate.waiting()).toBe(false);
    expect([gate.apply(), gate.skip(), gate.stop()]).toEqual([false, false, false]);
  });

  it("the window going away (unmount) while a preset waits ends the pass like Stop", async () => {
    const stopFlag = { v: false };
    // The hook's unmount: the stop flag, then the gate's stop.
    const { records, queued } = await run((g, i) => { if (i === 0) { stopFlag.v = true; g.stop(); } }, { stopFlag });
    expect(records).toEqual([]);
    expect(queued).toEqual([]);
  });

  it("a second answer to the same preset is ignored", async () => {
    let second: boolean | null = null;
    const { records, queued } = await run((g) => { g.apply(); second = g.apply(); });
    expect(second).toBe(false);
    expect(queued).toEqual([1, 2, 3]);
    expect(records).toHaveLength(3);
  });

  it("R-164: a queue that throws leaves the preset waiting; Skip and Stop still answer it", async () => {
    const gate = createDecisionGate(() => {});
    const answer = gate.ask({ presetNum: 1 } as ReoptimizeOutcome, 0, () => { throw new Error("storage full"); });
    expect(() => gate.apply()).toThrow("storage full");
    expect(gate.waiting()).toBe(true);
    expect(gate.skip()).toBe(true);
    await expect(answer).resolves.toBe("skip");
    const again = gate.ask({ presetNum: 2 } as ReoptimizeOutcome, 1, () => { throw new Error("storage full"); });
    expect(() => gate.apply()).toThrow();
    expect(gate.stop()).toBe(true);
    await expect(again).resolves.toBe("stop");
    expect(gate.waiting()).toBe(false);
  });

  it("the hook wires it: decide asks the gate, the buttons answer it, the unmount stops it", () => {
    const src = readFileSync(new URL("../src/screens/presets/useReoptimizePresets.ts", import.meta.url), "utf8");
    expect(src).toContain("decide: (o, index) => gate.ask(o, index, () => {");
    expect(src).toContain("useEffect(() => () => { stopRef.current = true; gate.stop(); disposeRef.current?.(); }, [gate]);");
    expect(src).toContain("try { gate.apply(); } catch (err) {");
    expect(src).toMatch(/if \(gate\.stop\(\)\) return;\s+setPass\(.*stopping: true.*\s+abortRef\.current\?\.\(\);/);
    expect(src).toContain("abortRef.current = solver.abort;");
  });
});
