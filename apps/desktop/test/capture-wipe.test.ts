import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isOwnCaptureEntry, wipeCaptureFolder } from "../src/capture-wipe.js";

describe("wipeCaptureFolder — the capture folder's own entries only", () => {
  it("removes the snapshots, journal, markers, temp files and folders of the app and the plugin, keeps Syncthing's", () => {
    const out = mkdtempSync(join(tmpdir(), "gs-wipe-"));
    const own = [
      "user_item.json", "user_character.json", "item_customInfo.json", "user_item.json.tmp",
      "user_item.json.1234.0.tmp", "equip-events.ndjson",
      ".captured", ".steam-plugin.json", ".steam-plugin.json.tmp", "seen-paths.log",
      ".account-events.applied", ".equip-events.applied", ".equip-events.applied.99.3.tmp",
      ".mitm.pid", "game.flows",
    ];
    const foreign = [".stignore", ".syncthing.user_item.json.tmp", "~syncthing~user_item.json.tmp", "desktop.ini", "notes.txt"];
    for (const f of [...own, ...foreign]) writeFileSync(join(out, f), "x");
    for (const d of ["_unknown", ".stfolder", ".stversions"]) {
      mkdirSync(join(out, d));
      writeFileSync(join(out, d, "a.json"), "{}");
    }

    expect(wipeCaptureFolder(out)).toBe(own.length + 1);

    expect(readdirSync(out).sort()).toEqual([...foreign, ".stfolder", ".stversions"].sort());
    expect(existsSync(join(out, ".stfolder", "a.json"))).toBe(true);
  });

  it("tells own names from foreign ones", () => {
    for (const n of ["user_gift.json", "_unknown", ".captured"]) expect(isOwnCaptureEntry(n)).toBe(true);
    for (const n of [".stfolder", ".stignore", ".hidden.json", "~x.json", "readme.md", "folder"]) expect(isOwnCaptureEntry(n)).toBe(false);
  });
});
