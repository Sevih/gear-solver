import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { win32Platform } from "../src/platform.js";

let root: string | null = null;
afterEach(() => { if (root) rmSync(root, { recursive: true, force: true }); root = null; });

// The real PowerShell, so Windows only: the scratch folder sits under the user's
// profile, and Windows accepts all of these in a folder name.
describe.runIf(process.platform === "win32")("win32 expandZip", () => {
  it.each(["plain", "a$b", "c [x] d", "e'f", "g`h", "été"])("extracts under a folder named %s", (name) => {
    root = mkdtempSync(join(tmpdir(), "gs-zip-"));
    const dir = join(root, name);
    mkdirSync(join(dir, "src", "BepInEx"), { recursive: true });
    writeFileSync(join(dir, "src", "BepInEx", "core.txt"), "ok");
    const zip = join(dir, "in.zip");
    const made = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
      "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory($env:GS_SRC, $env:GS_ZIP)",
    ], { windowsHide: true, encoding: "utf-8", env: { ...process.env, GS_SRC: join(dir, "src"), GS_ZIP: zip } });
    expect(made.status, made.stderr).toBe(0);
    const dest = join(dir, "out");
    win32Platform().expandZip(zip, dest);
    expect(readFileSync(join(dest, "BepInEx", "core.txt"), "utf-8")).toBe("ok");
  }, 30_000);
});
