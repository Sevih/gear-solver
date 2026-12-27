// Uninstalling the capture plugin, and what an install refuses: a player's
// other mods stay, nothing moves while the game runs, and an archive with the
// wrong checksum never reaches the game folder.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { linuxPlatform, setPlatform } from "../src/platform.js";
import { installSteamPlugin, resetSteamCaches, sameDir, uninstallSteamPlugin } from "../src/steam-capture.js";

const LOADER = ["winhttp.dll", "doorstop_config.ini", ".doorstop_version", "changelog.txt"];

/** A game folder; `running` = the game's processes. */
function setup({ bepinex = true, running = false } = {}) {
  const home = mkdtempSync(join(tmpdir(), "gs-un-"));
  const steam = join(home, ".local", "share", "Steam");
  const game = join(steam, "steamapps", "common", "OUTERPLANE");
  mkdirSync(join(game, "OUTERPLANE_Data", "Managed"), { recursive: true });
  writeFileSync(join(game, "OUTERPLANE.exe"), "game");
  writeFileSync(join(steam, "steamapps", "appmanifest_4247320.acf"), `"AppState"\n{\n "installdir" "OUTERPLANE"\n "buildid" "1"\n}\n`);
  const plugins = join(game, "BepInEx", "plugins");
  const cfg = join(game, "BepInEx", "config", "outerpedia.gearsolver.capture.cfg");
  if (bepinex) {
    mkdirSync(join(game, "BepInEx", "core"), { recursive: true });
    writeFileSync(join(game, "BepInEx", "core", "BepInEx.dll"), "core");
    mkdirSync(join(plugins, "GearSolverCapture"), { recursive: true });
    writeFileSync(join(plugins, "GearSolverCapture", "GearSolverCapture.dll"), "PLUGIN");
    mkdirSync(join(game, "BepInEx", "config"));
    writeFileSync(cfg, "[Capture]\n");
    for (const f of LOADER) writeFileSync(join(game, f), "loader");
  }
  const captureOut = join(home, "capture-out");
  mkdirSync(captureOut);
  const bundledDll = join(home, "bundled.dll");
  writeFileSync(bundledDll, "PLUGIN");
  const os = linuxPlatform({ home, procDir: join(home, "no-proc") });
  const expandZip = vi.fn();
  setPlatform({ ...os, gamePids: async () => (running ? [4100] : []), expandZip });
  const lines: string[] = [];
  return { game, plugins, cfg, expandZip, lines, opts: { captureOut, bundledDll, scratchDir: join(home, "scratch"), log: (l: string) => void lines.push(l) } };
}

beforeEach(() => resetSteamCaches());
afterEach(() => { vi.unstubAllGlobals(); });
afterAll(() => setPlatform(null));

describe("uninstallSteamPlugin", () => {
  it("removes the plugin and its config, and leaves BepInEx", async () => {
    const t = setup();
    await uninstallSteamPlugin(t.opts);
    expect(readdirSync(t.plugins)).toEqual([]);
    expect(existsSync(t.cfg)).toBe(false);
    expect(existsSync(join(t.game, "winhttp.dll"))).toBe(true);
    expect(existsSync(join(t.game, "BepInEx", "core", "BepInEx.dll"))).toBe(true);
  });

  it("removes BepInEx too when asked, the game's own files untouched", async () => {
    const t = setup();
    await uninstallSteamPlugin({ ...t.opts, removeBepinex: true });
    expect(readdirSync(t.game).sort()).toEqual(["OUTERPLANE.exe", "OUTERPLANE_Data"]);
  });

  it("removes it with what BepInEx writes itself", async () => {
    const t = setup();
    const bep = join(t.game, "BepInEx");
    for (const d of ["cache", "patchers"]) mkdirSync(join(bep, d));
    for (const f of ["LogOutput.log", "config/BepInEx.cfg"]) writeFileSync(join(bep, f), "");
    await uninstallSteamPlugin({ ...t.opts, removeBepinex: true });
    expect(existsSync(bep)).toBe(false);
  });

  it.each([
    ["a folder", "OtherMod/Other.dll"], ["a lone dll", "Other.dll"], ["a disabled one", "Other.dll.disabled"],
    ["a patcher", "../patchers/Patch.dll"], ["its config", "../config/other.mod.cfg"], ["a folder of its own", "../Translation/en.txt"],
  ])("keeps BepInEx when another mod is there (%s)", async (_n, file) => {
    const t = setup();
    mkdirSync(dirname(join(t.plugins, file)), { recursive: true });
    writeFileSync(join(t.plugins, file), "OTHER");
    await uninstallSteamPlugin({ ...t.opts, removeBepinex: true });
    expect(existsSync(join(t.plugins, file))).toBe(true);
    expect(existsSync(join(t.plugins, "GearSolverCapture"))).toBe(false);
    for (const f of LOADER) expect(existsSync(join(t.game, f))).toBe(true);
    expect(t.lines.join("\n")).toMatch(/BepInEx kept/);
  });

  it("refuses while the game runs, and removes nothing", async () => {
    const t = setup({ running: true });
    await expect(uninstallSteamPlugin({ ...t.opts, removeBepinex: true })).rejects.toThrow(/close the game first/);
    expect(existsSync(join(t.plugins, "GearSolverCapture", "GearSolverCapture.dll"))).toBe(true);
    expect(existsSync(t.cfg)).toBe(true);
  });
});

describe("installSteamPlugin without BepInEx", () => {
  it("a downloaded archive with the wrong checksum is never extracted", async () => {
    const t = setup({ bepinex: false });
    vi.stubGlobal("fetch", async () => new Response("not the archive"));
    await expect(installSteamPlugin(t.opts)).rejects.toThrow(/checksum mismatch/);
    expect(t.expandZip).not.toHaveBeenCalled();
    expect(readdirSync(t.game).sort()).toEqual(["OUTERPLANE.exe", "OUTERPLANE_Data"]);
    expect(readdirSync(t.opts.scratchDir)).toEqual([]);
  });

  it("refuses while the game runs, before any download", async () => {
    const t = setup({ bepinex: false, running: true });
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await expect(installSteamPlugin(t.opts)).rejects.toThrow(/close the game, then retry/);
    expect(fetch).not.toHaveBeenCalled();
  });
});

it("the capture folder: two folders apart by case alone are one on Windows, two on Linux", () => {
  expect(sameDir("/tmp/Out", "/tmp/out", true)).toBe(true);
  expect(sameDir("/tmp/Out", "/tmp/out", false)).toBe(false);
  expect(sameDir("/tmp/out/", "/tmp/out", false)).toBe(true);
  expect(sameDir(null, "/tmp/out")).toBe(false);
});
