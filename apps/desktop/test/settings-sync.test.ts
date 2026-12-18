// Settings sync between PCs (sevih 18/12): this PC's file, the other PCs'
// files, the copy kept before an import — in a temp folder.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { defaultSyncFolder, listSyncFiles, pcNameOf, readSyncFile, syncFileOf, syncFolderOf, writeSyncFile } from "../src/settings-sync.js";

const dirs: string[] = [];
const tmp = () => { const d = mkdtempSync(join(tmpdir(), "gs-sync-")); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

describe("settings sync files", () => {
  it("the folder: the one asked for when absolute, Réglages/gear-solver in the home otherwise", () => {
    expect(defaultSyncFolder("/home/u")).toBe(join("/home/u", "Réglages", "gear-solver"));
    expect(syncFolderOf("", "/home/u")).toBe(join("/home/u", "Réglages", "gear-solver"));
    expect(syncFolderOf("relative/dir", "/home/u")).toBe(join("/home/u", "Réglages", "gear-solver"));
    expect(syncFolderOf("  /data/sync  ", "/home/u")).toBe("/data/sync");
  });

  it("the PC's name fits a file name", () => {
    expect(pcNameOf("tuf")).toBe("tuf");
    expect(pcNameOf("Sevih Fixe/PC")).toBe("Sevih-Fixe-PC");
    expect(pcNameOf("///")).toBe("pc");
  });

  it("writes this PC's file and its copy before an import; lists the PCs' files, not the copies", () => {
    const d = join(tmp(), "sub"); // created on the first write
    expect(listSyncFiles(d)).toEqual([]);
    writeSyncFile(d, "tuf", JSON.stringify({ exportedAt: 10 }));
    writeSyncFile(d, "tuf", JSON.stringify({ exportedAt: 5 }), true);
    writeFileSync(join(d, "settings-fixe.json"), "{half");
    writeFileSync(join(d, "notes.txt"), "x");
    expect(listSyncFiles(d).map(({ pc, exportedAt }) => ({ pc, exportedAt }))).toEqual([
      { pc: "fixe", exportedAt: null }, { pc: "tuf", exportedAt: 10 },
    ]);
    expect(JSON.parse(readFileSync(syncFileOf(d, "tuf", true), "utf-8"))).toEqual({ exportedAt: 5 });
    expect(readSyncFile(d, "tuf")).toBe('{"exportedAt":10}');
    expect(readSyncFile(d, "nobody")).toBeNull();
    expect(readSyncFile(d, "../etc/passwd")).toBeNull();
    expect(() => writeSyncFile(d, "tuf", "not json")).toThrow();
    expect(readSyncFile(d, "tuf")).toBe('{"exportedAt":10}');
  });
});
