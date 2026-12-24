import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApiHandler, type ApiConfig } from "../src/api-handler.js";
import { createCpuCores, parseCpuSets, type RunPowershell } from "../src/cpu-cores.js";
import { withServer } from "./http-harness.js";

/** Windows' records, one per logical core: [index, efficiency class, group]. */
function cpuSets(cores: Array<[number, number, number?]>): Buffer {
  return Buffer.concat(cores.map(([index, efficiencyClass, group = 0]) => {
    const b = Buffer.alloc(32);
    b.writeUInt32LE(32, 0);
    b.writeUInt16LE(group, 12);
    b.writeUInt8(index, 14);
    b.writeUInt8(efficiencyClass, 18);
    return b;
  }));
}
const range = (from: number, to: number, cls: number) => Array.from({ length: to - from }, (_, i): [number, number] => [from + i, cls]);
/** An i7-14700K: 16 performance threads, then 12 efficiency cores. */
const HYBRID = cpuSets([...range(0, 16, 1), ...range(16, 28, 0)]);
const E_MASK = String(0xfff0000), ALL_MASK = String(0xfffffff);

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "gs-cores-")); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

/** A PC that lists `sets` and keeps the masks it is given, by process. */
function pc(sets: Buffer | Error, opts: { platform?: NodeJS.Platform; refuse?: () => Error | string | null } = {}) {
  const masks: Array<[string, string]> = [];
  const run = vi.fn<RunPowershell>(async (_command, env) => {
    if (!env.GS_PID) {
      if (sets instanceof Error) throw sets;
      return sets.toString("base64");
    }
    const no = opts.refuse?.();
    if (no instanceof Error) throw no;
    if (typeof no === "string") return no;
    masks.push([env.GS_PID, env.GS_MASK!]);
    return env.GS_MASK!;
  });
  const file = join(dir, "cpu-cores.json");
  const log = vi.fn(), warn = vi.fn();
  return { file, masks, run, log, warn, make: () => createCpuCores({ file, log, warn, run, platform: opts.platform ?? "win32" }) };
}

describe("parseCpuSets", () => {
  it("two kinds of cores: the masks come from this PC's list", () => {
    expect(parseCpuSets(HYBRID)).toEqual({ efficiency: 0xfff0000n, all: 0xfffffffn, efficiencyCount: 12, totalCount: 28 });
    expect(parseCpuSets(cpuSets([[0, 0], [1, 1], [2, 0], [3, 1]]))?.efficiency).toBe(0b0101n);
  });
  it("three kinds: all but the best", () => {
    expect(parseCpuSets(cpuSets([[0, 2], [1, 1], [2, 1], [3, 0]]))).toMatchObject({ efficiency: 0b1110n, efficiencyCount: 3 });
  });
  it("core 63 fits", () => {
    expect(parseCpuSets(cpuSets([[0, 1], [63, 0]]))?.efficiency).toBe(1n << 63n);
  });
  it("one kind, several groups, nothing or garbage: no choice", () => {
    expect(parseCpuSets(cpuSets(range(0, 8, 0)))).toBeNull();
    expect(parseCpuSets(cpuSets([[0, 1], [0, 0, 1]]))).toBeNull();
    expect(parseCpuSets(Buffer.alloc(0))).toBeNull();
    expect(parseCpuSets(Buffer.alloc(40))).toBeNull();
  });
});

describe("createCpuCores", () => {
  it("off by default: the window is left alone", async () => {
    const p = pc(HYBRID), cores = p.make();
    cores.window(100);
    expect(await cores.status()).toEqual({ available: true, choice: "all", efficiencyCores: 12, totalCores: 28, error: null });
    expect(p.masks).toEqual([]);
    expect(cores.canOffer()).toBe(true);
  });

  it("on, then off: the window's process only, and the choice is kept", async () => {
    const p = pc(HYBRID), cores = p.make();
    cores.window(100);
    expect(await cores.choose("efficiency")).toMatchObject({ choice: "efficiency", error: null });
    expect(cores.canOffer()).toBe(false);
    expect(JSON.parse(readFileSync(p.file, "utf-8"))).toEqual({ choice: "efficiency" });
    await cores.choose("all");
    expect(p.masks).toEqual([["100", E_MASK], ["100", ALL_MASK]]);
  });

  it("next launch: applied to the window, again to its new process after a crash, once per process", async () => {
    const p = pc(HYBRID);
    writeFileSync(p.file, JSON.stringify({ choice: "efficiency" }));
    const cores = p.make();
    cores.window(100);
    cores.window(100);
    await cores.status();
    cores.window(200);
    await cores.status();
    expect(p.masks).toEqual([["100", E_MASK], ["200", E_MASK]]);
  });

  it("refused by Windows, or another mask kept: said, logged, tried again at the next window", async () => {
    let no: Error | string | null = new Error("Access is denied");
    const p = pc(HYBRID, { refuse: () => no }), cores = p.make();
    cores.window(100);
    expect(await cores.choose("efficiency")).toMatchObject({ available: true, choice: "efficiency", error: "Windows did not accept the change." });
    expect(p.warn).toHaveBeenCalledWith("processor cores not set (efficiency, process 100): Access is denied");
    no = ALL_MASK;
    cores.window(100);
    expect((await cores.status()).error).toBe("Windows did not accept the change.");
    expect(p.warn).toHaveBeenLastCalledWith(expect.stringContaining("kept another set of cores"));
    no = null;
    cores.window(100);
    expect((await cores.status()).error).toBeNull();
    expect(p.masks).toEqual([["100", E_MASK]]);
  });

  it("back to All after a refusal: no error left", async () => {
    const p = pc(HYBRID, { refuse: () => new Error("no") }), cores = p.make();
    cores.window(100);
    await cores.choose("efficiency");
    expect(await cores.choose("all")).toMatchObject({ choice: "all", error: null });
  });

  it("one kind of cores, or not Windows: hidden and without effect", async () => {
    const same = pc(cpuSets(range(0, 8, 0)));
    writeFileSync(same.file, JSON.stringify({ choice: "efficiency" }));
    const cores = same.make();
    cores.window(100);
    expect(await cores.status()).toMatchObject({ available: false });
    expect(same.masks).toEqual([]);
    const linux = pc(HYBRID, { platform: "linux" }), other = linux.make();
    other.window(100);
    expect(await other.choose("efficiency")).toMatchObject({ available: false, error: null });
    expect(other.canOffer()).toBe(false);
    expect(linux.run).not.toHaveBeenCalled();
  });

  it("cores that can't be read: hidden, unless the setting is on", async () => {
    const p = pc(new Error("blocked")), cores = p.make();
    expect(await cores.status()).toMatchObject({ available: false });
    expect(p.warn).toHaveBeenCalledWith("processor cores not read: blocked");
    expect(await cores.choose("efficiency")).toMatchObject({ available: true, error: "Windows did not say which cores are which." });
  });

  it("cores read at a later try: shown, and the choice applied (R-440)", async () => {
    let blocked = true;
    const p = pc(HYBRID);
    writeFileSync(p.file, JSON.stringify({ choice: "efficiency" }));
    const cores = createCpuCores({ file: p.file, log: p.log, warn: p.warn, platform: "win32", run: (c, env) => (blocked ? Promise.reject(new Error("blocked")) : p.run(c, env)) });
    cores.window(100);
    expect((await cores.status()).error).not.toBeNull();
    blocked = false;
    expect(await cores.status()).toMatchObject({ available: true, efficiencyCores: 12, error: null });
    expect(p.masks).toEqual([["100", E_MASK]]);
    await cores.status();
    expect(p.run).toHaveBeenCalledTimes(2);
  });

  it("a new window with the dead one's process number is held too (R-441)", async () => {
    const p = pc(HYBRID), cores = p.make();
    cores.window(100);
    await cores.choose("efficiency");
    cores.windowGone();
    cores.window(100);
    await cores.status();
    expect(p.masks).toEqual([["100", E_MASK], ["100", E_MASK]]);
  });

  it("the window dies while its cores are being set: the next one with its number is held (R-444)", async () => {
    const p = pc(HYBRID);
    let finish: (() => void) | null = null;
    const cores = createCpuCores({ file: p.file, log: p.log, warn: p.warn, platform: "win32", run: async (c, env) => {
      if (env.GS_PID && p.masks.length === 0) await new Promise<void>((r) => { finish = r; });
      return p.run(c, env);
    } });
    cores.window(100);
    const chosen = cores.choose("efficiency");
    await vi.waitFor(() => expect(finish).not.toBeNull());
    cores.windowGone();
    finish!();
    await chosen;
    cores.window(100);
    await cores.status();
    expect(p.masks).toEqual([["100", E_MASK], ["100", E_MASK]]);
  });

  it("a broken file counts as All", async () => {
    const p = pc(HYBRID);
    writeFileSync(p.file, "{");
    expect((await p.make().status()).choice).toBe("all");
  });
});

describe("/api/cpu-cores", () => {
  const json = { "content-type": "application/json" };
  it("reads, changes, refuses an unknown choice", async () => {
    const cpuCores = pc(HYBRID).make();
    const api = createApiHandler({ captureOut: dir, cpuCores } as unknown as ApiConfig);
    await withServer((req, res) => { if (!api(req, res)) res.end("other"); }, async (call) => {
      expect(JSON.parse((await call("/api/cpu-cores")).body)).toMatchObject({ available: true, choice: "all" });
      expect(JSON.parse((await call("/api/cpu-cores", { method: "POST", headers: json, body: '{"choice":"efficiency"}' })).body)).toMatchObject({ choice: "efficiency" });
      for (const body of ['{"choice":"none"}', "{", "null"]) expect((await call("/api/cpu-cores", { method: "POST", headers: json, body })).status).toBe(400);
      expect(JSON.parse((await call("/api/cpu-cores")).body)).toMatchObject({ choice: "efficiency" });
    });
  });
  it("absent under Vite", async () => {
    const api = createApiHandler({ captureOut: dir } as unknown as ApiConfig);
    await withServer((req, res) => { if (!api(req, res)) res.end("other"); }, async (call) => {
      expect((await call("/api/cpu-cores")).status).toBe(404);
    });
  });
});

// The real PowerShell, on a process of our own: Windows only.
describe.runIf(process.platform === "win32")("on this PC", () => {
  it("reads the cores and holds a process on them when it has two kinds", async () => {
    const { spawn } = await import("node:child_process");
    const child = spawn(process.execPath, ["-e", "setTimeout(()=>{},60000)"], { stdio: "ignore" });
    try {
      const warn = vi.fn();
      const cores = createCpuCores({ file: join(dir, "c.json"), log: () => {}, warn });
      cores.window(child.pid!);
      const s = await cores.choose("efficiency");
      expect(warn).not.toHaveBeenCalled();
      expect(s.error).toBeNull();
      if (s.available) expect(s.efficiencyCores).toBeLessThan(s.totalCores);
    } finally {
      child.kill();
    }
  }, 60_000);
});
