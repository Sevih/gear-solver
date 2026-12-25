import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApiHandler, type ApiConfig } from "../src/api-handler.js";
import { createCpuCores, parseCpuSets, type RunPowershell } from "../src/cpu-cores.js";
import { withServer } from "./http-harness.js";

/** Windows' records, one per logical processor: [index, efficiency class,
 *  core (its own when left out), group]. */
function cpuSets(threads: Array<[number, number, number?, number?]>): Buffer {
  return Buffer.concat(threads.map(([index, efficiencyClass, core = index, group = 0]) => {
    const b = Buffer.alloc(32);
    b.writeUInt32LE(32, 0);
    b.writeUInt16LE(group, 12);
    b.writeUInt8(index, 14);
    b.writeUInt8(core, 15);
    b.writeUInt8(efficiencyClass, 18);
    return b;
  }));
}
const range = (from: number, to: number, cls: number) => Array.from({ length: to - from }, (_, i): [number, number] => [from + i, cls]);
/** 8 performance cores of two threads, then 12 efficiency ones. */
const PERFORMANCE = range(0, 16, 1).map(([t, cls]): [number, number, number] => [t, cls, t - (t % 2)]);
const HYBRID = cpuSets([...PERFORMANCE, ...range(16, 28, 0)]);
const E_MASK = String(0xfff0000), ALL_MASK = String(0xfffffff), NOT_2_MASK = String(0xfffffcf);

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
  it("two kinds of cores: the logical processors of each, numbered in their order", () => {
    const cores = parseCpuSets(HYBRID)!;
    expect(cores).toHaveLength(20);
    expect(cores[2]).toEqual({ threads: [4, 5], efficiency: false });
    expect(cores[8]).toEqual({ threads: [16], efficiency: true });
    expect(parseCpuSets(cpuSets([[3, 1, 1], [2, 0, 2], [1, 1, 1], [0, 0, 0]]))).toEqual([
      { threads: [0], efficiency: true }, { threads: [1, 3], efficiency: false }, { threads: [2], efficiency: true },
    ]);
  });
  it("three kinds: all but the best are efficiency cores", () => {
    expect(parseCpuSets(cpuSets([[0, 2], [1, 1], [2, 1], [3, 0]]))!.map((c) => c.efficiency)).toEqual([false, true, true, true]);
  });
  it("one kind: listed, none of them efficiency", () => {
    expect(parseCpuSets(cpuSets(range(0, 8, 0)))!.filter((c) => !c.efficiency)).toHaveLength(8);
  });
  it("one core, several groups, nothing or garbage: no choice", () => {
    expect(parseCpuSets(cpuSets([[0, 0, 0], [1, 0, 0]]))).toBeNull();
    expect(parseCpuSets(cpuSets([[0, 1], [1, 0, 1, 1]]))).toBeNull();
    expect(parseCpuSets(Buffer.alloc(0))).toBeNull();
    expect(parseCpuSets(Buffer.alloc(40))).toBeNull();
  });
});

describe("createCpuCores", () => {
  it("off by default: the window is left alone", async () => {
    const p = pc(HYBRID), cores = p.make();
    cores.window(100);
    expect(await cores.status()).toEqual({ available: true, choice: "all", core: null, cores: parseCpuSets(HYBRID), allowed: 28, error: null });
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
    expect(p.warn).toHaveBeenCalledWith("processor cores not set (efficiency cores only, process 100): Access is denied");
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

  it("All refused, then efficiency again: still held, no error left", async () => {
    let no: Error | null = null;
    const p = pc(HYBRID, { refuse: () => no }), cores = p.make();
    cores.window(100);
    await cores.choose("efficiency");
    no = new Error("no");
    expect((await cores.choose("all")).error).not.toBeNull();
    expect(await cores.choose("efficiency")).toMatchObject({ choice: "efficiency", error: null });
    expect(p.masks).toEqual([["100", E_MASK]]);
  });

  it("all but one core: its two logical processors go together, and the choice is kept", async () => {
    const p = pc(HYBRID), cores = p.make();
    cores.window(100);
    expect(await cores.choose("avoid", 2)).toMatchObject({ choice: "avoid", core: 2, allowed: 26, error: null });
    expect(JSON.parse(readFileSync(p.file, "utf-8"))).toEqual({ choice: "avoid", core: 2 });
    expect(cores.canOffer()).toBe(true);
    await cores.choose("avoid", 8);
    await cores.choose("efficiency");
    await cores.choose("avoid", 2);
    await cores.choose("all");
    expect(p.masks.map(([, mask]) => mask)).toEqual([NOT_2_MASK, String(0xffeffff), E_MASK, NOT_2_MASK, ALL_MASK]);
    await cores.choose("avoid", 2);
    const next = p.make();
    next.window(200);
    expect(await next.status()).toMatchObject({ choice: "avoid", core: 2 });
    next.windowGone();
    next.window(300);
    await next.status();
    expect(p.masks.slice(-2)).toEqual([["200", NOT_2_MASK], ["300", NOT_2_MASK]]);
  });

  it("a core this PC doesn't have, or no core number: every core", async () => {
    for (const kept of [{ choice: "avoid", core: 20 }, { choice: "avoid", core: -1 }, { choice: "avoid", core: "2" }, { choice: "avoid" }, { choice: "none" }]) {
      const p = pc(HYBRID);
      writeFileSync(p.file, JSON.stringify(kept));
      const cores = p.make();
      cores.window(100);
      expect(await cores.status()).toMatchObject({ choice: "all", core: null, allowed: 28, error: null });
      expect(p.masks).toEqual([]);
    }
  });

  it("one kind of cores: all but one works, efficiency has no effect", async () => {
    const p = pc(cpuSets(range(0, 8, 0)));
    writeFileSync(p.file, JSON.stringify({ choice: "efficiency" }));
    const cores = p.make();
    cores.window(100);
    expect(await cores.status()).toMatchObject({ available: true, choice: "all", allowed: 8 });
    expect(p.masks).toEqual([]);
    expect(cores.canOffer()).toBe(false);
    expect(await cores.choose("avoid", 7)).toMatchObject({ choice: "avoid", allowed: 7 });
    expect(p.masks).toEqual([["100", String(0x7f)]]);
  });

  it("core 63 fits in the mask", async () => {
    const p = pc(cpuSets([[0, 1], [63, 0]])), cores = p.make();
    cores.window(100);
    expect(await cores.choose("avoid", 0)).toMatchObject({ allowed: 1, error: null });
    expect(p.masks).toEqual([["100", String(BigInt.asIntN(64, 1n << 63n))]]);
  });

  it("a single core, or not Windows: hidden and without effect", async () => {
    const same = pc(cpuSets([[0, 0]]));
    writeFileSync(same.file, JSON.stringify({ choice: "avoid", core: 0 }));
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
    expect(await cores.status()).toMatchObject({ available: true, allowed: 12, error: null });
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
      expect(JSON.parse((await call("/api/cpu-cores", { method: "POST", headers: json, body: '{"choice":"avoid","core":2}' })).body)).toMatchObject({ choice: "avoid", core: 2 });
      for (const body of ['{"choice":"none"}', '{"choice":"avoid"}', '{"choice":"avoid","core":-1}', '{"choice":"avoid","core":"2"}', "{", "null"]) expect((await call("/api/cpu-cores", { method: "POST", headers: json, body })).status).toBe(400);
      expect(JSON.parse((await call("/api/cpu-cores")).body)).toMatchObject({ choice: "avoid", core: 2 });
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
  it("reads the cores and keeps a process off one of them", async () => {
    const { spawn } = await import("node:child_process");
    const child = spawn(process.execPath, ["-e", "setTimeout(()=>{},60000)"], { stdio: "ignore" });
    try {
      const warn = vi.fn();
      const cores = createCpuCores({ file: join(dir, "c.json"), log: () => {}, warn });
      cores.window(child.pid!);
      const all = await cores.status();
      const s = await cores.choose("avoid", 0);
      expect(warn).not.toHaveBeenCalled();
      expect(s.error).toBeNull();
      if (s.available) expect(s.allowed).toBe(all.allowed - all.cores[0]!.threads.length);
    } finally {
      child.kill();
    }
  }, 60_000);
});
