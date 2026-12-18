// Settings sync between PCs (sevih 18/12): the folder chosen (none by
// default), this PC's file, the other PCs' files, the copies kept before an
// import — in a temp folder.
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { listPreviousFiles, listSyncFiles, pcNameOf, PREVIOUS_KEPT, readSyncFile, resolveSyncFolder, stampOf, writeSyncFile } from "../src/settings-sync.js";

const dirs: string[] = [];
const tmp = () => { const d = mkdtempSync(join(tmpdir(), "gs-sync-")); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

describe("settings sync files", () => {
  it("the folder: absolute or from ~; none by default, a relative one refused with the reason (R-221, R-223)", () => {
    expect(resolveSyncFolder("", "/home/u")).toEqual({ error: "Choose a folder first." });
    expect(resolveSyncFolder(undefined, "/home/u")).toEqual({ error: "Choose a folder first." });
    expect(resolveSyncFolder("~/Réglages/gear-solver", "/home/u")).toEqual({ folder: join("/home/u", "Réglages/gear-solver") });
    expect(resolveSyncFolder("  /data/sync  ", "/home/u")).toEqual({ folder: "/data/sync" });
    expect(resolveSyncFolder("Sync/gs", "/home/u")).toMatchObject({ error: expect.stringContaining("Not a full path: Sync/gs") });
  });

  it("the PC's name fits a file name", () => {
    expect(pcNameOf("tuf")).toBe("tuf");
    expect(pcNameOf("Sevih Fixe/PC")).toBe("Sevih-Fixe-PC");
    expect(pcNameOf("///")).toBe("pc");
  });

  it("lists the PCs' files, never Syncthing's conflict copies nor the copies before an import (R-222)", () => {
    const d = join(tmp(), "sub"); // created on the first write
    expect(listSyncFiles(d)).toEqual([]);
    writeSyncFile(d, "tuf", JSON.stringify({ exportedAt: 10 }));
    writeSyncFile(d, "tuf", JSON.stringify({ exportedAt: 5 }), new Date(2026, 11, 18, 12, 0, 0));
    writeFileSync(join(d, "settings-fixe.json"), "{half");
    writeFileSync(join(d, "settings-fixe.sync-conflict-20261218-120000-ABCDEFG.json"), "{}");
    writeFileSync(join(d, "notes.txt"), "x");
    expect(listSyncFiles(d).map(({ pc, exportedAt }) => ({ pc, exportedAt }))).toEqual([
      { pc: "fixe", exportedAt: null }, { pc: "tuf", exportedAt: 10 },
    ]);
    expect(readSyncFile(d, "tuf")).toBe('{"exportedAt":10}');
    expect(readSyncFile(d, "nobody")).toBeNull();
    expect(readSyncFile(d, "../etc/passwd")).toBeNull();
    expect(readSyncFile(d, "fixe.sync-conflict-20261218-120000-ABCDEFG")).toBeNull();
    expect(() => writeSyncFile(d, "tuf", "not json")).toThrow();
  });

  it("keeps the last copies before an import, newest first, each readable (R-224)", () => {
    const d = tmp();
    for (let i = 0; i < PREVIOUS_KEPT + 2; i++) writeSyncFile(d, "tuf", JSON.stringify({ exportedAt: i }), new Date(2026, 11, 18, 12, 0, i));
    writeSyncFile(d, "tuf", JSON.stringify({ exportedAt: 99 }), new Date(2026, 11, 18, 12, 0, PREVIOUS_KEPT + 1)); // same second
    const prev = listPreviousFiles(d, "tuf");
    expect(prev).toHaveLength(PREVIOUS_KEPT);
    expect(prev[0]).toEqual({ id: `${stampOf(new Date(2026, 11, 18, 12, 0, PREVIOUS_KEPT + 1))}-1`, exportedAt: 99 });
    expect(readSyncFile(d, "tuf", prev[1]!.id)).toBe(`{"exportedAt":${PREVIOUS_KEPT + 1}}`);
    expect(readSyncFile(d, "tuf", "../x")).toBeNull();
    expect(listSyncFiles(d)).toEqual([]);
    expect(readdirSync(d)).toHaveLength(PREVIOUS_KEPT);
  });
});
