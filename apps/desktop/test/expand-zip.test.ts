import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { win32Platform } from "../src/platform.js";

let root: string | null = null;
afterEach(() => { vi.unstubAllEnvs(); if (root) rmSync(root, { recursive: true, force: true }); root = null; });

// The real PowerShell, so Windows only: the scratch folder sits under the user's
// profile, and Windows accepts all of these in a folder name.
describe.runIf(process.platform === "win32")("win32 expandZip", () => {
  /** `<root>/<name>/in.zip`, holding `BepInEx/core.txt`. */
  function makeZip(name: string): { dir: string; zip: string } {
    root = mkdtempSync(join(tmpdir(), "gs-zip-"));
    const dir = join(root, name);
    mkdirSync(join(dir, "src", "BepInEx"), { recursive: true });
    writeFileSync(join(dir, "src", "BepInEx", "core.txt"), "ok");
    const zip = join(dir, "in.zip");
    const made = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
      "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory($env:GS_SRC, $env:GS_ZIP)",
    ], { windowsHide: true, encoding: "utf-8", env: { ...process.env, GS_SRC: join(dir, "src"), GS_ZIP: zip } });
    expect(made.status, made.stderr).toBe(0);
    return { dir, zip };
  }

  it.each(["plain", "a$b", "c [x] d", "e'f", "g`h", "été"])("extracts under a folder named %s", (name) => {
    const { dir, zip } = makeZip(name);
    const dest = join(dir, "out");
    win32Platform().expandZip(zip, dest);
    expect(readFileSync(join(dest, "BepInEx", "core.txt"), "utf-8")).toBe("ok");
  }, 30_000);

  it("ignores another PowerShell's modules (app started from a PowerShell 7 terminal)", () => {
    const { dir, zip } = makeZip("plain");
    const archive = join(dir, "modules", "Microsoft.PowerShell.Archive");
    mkdirSync(archive, { recursive: true });
    writeFileSync(join(archive, "Microsoft.PowerShell.Archive.psm1"), "function Expand-Archive { throw 'foreign module' }\nExport-ModuleMember -Function Expand-Archive\n");
    vi.stubEnv("PSModulePath", `${join(dir, "modules")};${process.env.PSModulePath ?? ""}`);
    const dest = join(dir, "out");
    win32Platform().expandZip(zip, dest);
    expect(readFileSync(join(dest, "BepInEx", "core.txt"), "utf-8")).toBe("ok");
  }, 30_000);
});
