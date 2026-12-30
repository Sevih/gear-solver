import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resetSolverSettings, SolverPane, type SolverSettings } from "../src/design/settings/SolverPane.js";
import { cpuCores, type Core, type CpuCoresStatus } from "../src/lib/cpuCores.js";
import { availableCores, setAllowedCores } from "../src/lib/settings.js";
import { resolveWorkerCount } from "../src/lib/solver/orchestrator.js";

/** 8 performance cores of two threads, then 12 efficiency ones. */
const CORES: Core[] = [
  ...Array.from({ length: 8 }, (_, i) => ({ threads: [2 * i, 2 * i + 1], efficiency: false })),
  ...Array.from({ length: 12 }, (_, i) => ({ threads: [16 + i], efficiency: true })),
];
const status = (over: Partial<CpuCoresStatus> = {}): CpuCoresStatus => ({ available: true, choice: "all", core: null, cores: CORES, allowed: 28, error: null, ...over });
const EFFICIENCY = { choice: "efficiency", allowed: 12 } as const, NOT_2 = { choice: "avoid", core: 2, allowed: 26 } as const;
const answer = (s: CpuCoresStatus | null) => vi.stubGlobal("fetch", vi.fn(async () => (s ? { ok: true, json: async () => s } : { ok: false })));

afterEach(() => { vi.unstubAllGlobals(); setAllowedCores(null); });

describe("the worker count follows the cores the app may use", () => {
  it("efficiency cores only, then all again", async () => {
    vi.stubGlobal("navigator", { hardwareConcurrency: 28 });
    answer(status(EFFICIENCY));
    await cpuCores("efficiency");
    expect(availableCores()).toBe(12);
    expect(resolveWorkerCount(null)).toBe(11);
    expect(resolveWorkerCount(20)).toBe(12);
    answer(status());
    await cpuCores("all");
    expect(resolveWorkerCount(null)).toBe(27);
  });
  it("all but one core", async () => {
    vi.stubGlobal("navigator", { hardwareConcurrency: 28 });
    answer(status(NOT_2));
    await cpuCores("avoid", 2);
    expect(JSON.parse((vi.mocked(fetch).mock.calls[0]![1] as { body: string }).body)).toEqual({ choice: "avoid", core: 2 });
    expect(resolveWorkerCount(null)).toBe(25);
  });
  it("not applied, or no such route: every core", async () => {
    vi.stubGlobal("navigator", { hardwareConcurrency: 28 });
    answer(status({ ...EFFICIENCY, error: "Access is denied" }));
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
    reforgeMode: "classic", setReforgeMode: noop, rerollPotential: false, setRerollPotential: noop, level6Gems: true, setLevel6Gems: noop,
    cpuCores: { status: s, choose },
  }) as unknown as SolverSettings;
  const pane = (s: CpuCoresStatus | null) => renderToStaticMarkup(createElement(SolverPane, { solver: solver(s), showAdvanced: false, onToggleAdvanced: noop }));

  it("only where the desktop app can do it", () => {
    expect(pane(null)).not.toContain("Processor cores");
    expect(pane(status({ available: false }))).not.toContain("Processor cores");
    expect(pane(status())).toContain("All · 28 threads");
    expect(pane(status())).not.toContain("Core to leave out");
    expect(pane(status(EFFICIENCY))).toContain("Efficiency · 12 of 28 threads");
  });
  it("all but one: the core left out, numbered as Windows does", () => {
    const html = pane(status(NOT_2));
    expect(html).toContain("Without core 2 · 26 of 28 threads");
    expect(html).toContain('<option value="2" selected="">Core 2 (performance, CPU 4 and 5)</option>');
    expect(html).toContain("Core 8 (efficiency, CPU 16)");
    expect(html).not.toContain("Choose a core");
  });
  it("one kind of cores: no word on efficiency", () => {
    const html = pane(status({ ...NOT_2, cores: CORES.slice(0, 8), allowed: 14 }));
    expect(html).toContain("Core 2 (CPU 4 and 5)");
    expect(html).not.toMatch(/efficiency/i);
  });
  it("cores that can't be read: the saved core stays listed", () => {
    const html = pane(status({ ...NOT_2, cores: [], allowed: 0, error: "Windows did not say which cores are which." }));
    expect(html).toContain('<option value="2" selected="">Core 2</option>');
    expect(html).toContain("Not applied: Windows did not say");
  });
  it("says why it is not applied", () => {
    expect(pane(status({ ...EFFICIENCY, error: "Windows did not accept the change." }))).toContain("Not applied: Windows did not accept the change.");
  });
  it("the pane's reset puts All back", () => {
    const choose = vi.fn();
    for (const on of [EFFICIENCY, NOT_2]) {
      resetSolverSettings(solver(status(on), choose));
      expect(choose).toHaveBeenCalledWith("all");
      choose.mockClear();
    }
    resetSolverSettings(solver(status(), choose));
    expect(choose).not.toHaveBeenCalled();
  });
});
