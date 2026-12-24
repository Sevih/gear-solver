import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resetSolverSettings, SolverPane, type SolverSettings } from "../src/design/settings/SolverPane.js";
import { cpuCores, type CpuCoresStatus } from "../src/lib/cpuCores.js";
import { availableCores, setAllowedCores } from "../src/lib/settings.js";
import { resolveWorkerCount } from "../src/lib/solver/orchestrator.js";

const status = (over: Partial<CpuCoresStatus> = {}): CpuCoresStatus => ({ available: true, choice: "all", efficiencyCores: 12, totalCores: 28, error: null, ...over });
const answer = (s: CpuCoresStatus | null) => vi.stubGlobal("fetch", vi.fn(async () => (s ? { ok: true, json: async () => s } : { ok: false })));

afterEach(() => { vi.unstubAllGlobals(); setAllowedCores(null); });

describe("the worker count follows the cores the app may use", () => {
  it("efficiency cores only, then all again", async () => {
    vi.stubGlobal("navigator", { hardwareConcurrency: 28 });
    answer(status({ choice: "efficiency" }));
    await cpuCores("efficiency");
    expect(availableCores()).toBe(12);
    expect(resolveWorkerCount(null)).toBe(11);
    expect(resolveWorkerCount(20)).toBe(12);
    answer(status());
    await cpuCores("all");
    expect(resolveWorkerCount(null)).toBe(27);
  });
  it("not applied, or no such route: every core", async () => {
    vi.stubGlobal("navigator", { hardwareConcurrency: 28 });
    answer(status({ choice: "efficiency", error: "Access is denied" }));
    await cpuCores();
    expect(availableCores()).toBe(28);
    answer(null);
    expect(await cpuCores()).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    expect(await cpuCores()).toBeNull();
    expect(availableCores()).toBe(28);
  });
});

describe("Settings › Solver › Processor cores", () => {
  const noop = () => {};
  const solver = (s: CpuCoresStatus | null, choose = vi.fn()) => ({
    workerCount: null, setWorkerCount: noop, topN: 1000, setTopN: noop, topK: 1000, setTopK: noop,
    reforgeMode: "classic", setReforgeMode: noop, rerollPotential: false, setRerollPotential: noop,
    cpuCores: { status: s, choose },
  }) as unknown as SolverSettings;
  const pane = (s: CpuCoresStatus | null) => renderToStaticMarkup(createElement(SolverPane, { solver: solver(s), showAdvanced: false, onToggleAdvanced: noop }));

  it("only where the PC has two kinds of cores", () => {
    expect(pane(null)).not.toContain("Processor cores");
    expect(pane(status({ available: false }))).not.toContain("Processor cores");
    expect(pane(status())).toContain("All · 28 cores");
    expect(pane(status({ choice: "efficiency" }))).toContain("Efficiency · 12 of 28 cores");
  });
  it("says why it is not applied", () => {
    expect(pane(status({ choice: "efficiency", error: "Windows did not accept the change." }))).toContain("Not applied: Windows did not accept the change.");
  });
  it("the pane's reset puts All back", () => {
    const choose = vi.fn();
    resetSolverSettings(solver(status({ choice: "efficiency" }), choose));
    expect(choose).toHaveBeenCalledWith("all");
    choose.mockClear();
    resetSolverSettings(solver(status(), choose));
    expect(choose).not.toHaveBeenCalled();
  });
});
