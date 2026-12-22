// Settings sync between PCs (sevih 18/12): this PC writes its settings when
// they change — at once as the reference, never before a choice when it waits
// or has no file yet —, offers another PC's when they differ (after the import
// rules on both sides, the keys both apps know), with what importing them
// changes; an import replaces them after a copy, restorable. The desktop
// folder is a Map here, shared by the PCs of a test.
import { beforeEach, describe, expect, it } from "vitest";
import { buildBackup, replaceFromBackup, syncContentOf, syncKeysOf, type BackupBundle } from "../src/lib/storage/transfer.js";
import {
  changesLine, dismissOffer, importOffer, readSyncConfig, restorePrevious, stillOffered, syncPass, writeSyncConfig,
  SYNC_ID_KEY, type SyncApi, type SyncConfig,
} from "../src/lib/sync/settingsSync.js";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as { localStorage?: Storage }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: () => null,
    get length() { return store.size; },
  } as Storage;
});

const NOTES = "gs.builds.notes";
const RANKS = "gs.priority.rank";
const PRESET_HEROES = "gs.presetHeroes";
const WORKERS = "gs.solver.workerCount";
const set = (k: string, v: unknown) => store.set(k, JSON.stringify(v));
const get = (k: string) => (store.has(k) ? JSON.parse(store.get(k)!) as unknown : undefined);
const REF: SyncConfig = { enabled: true, folder: "/sync", waiting: false };
const WAIT: SyncConfig = { enabled: true, folder: "/sync", waiting: true };

/** The shared folder, as the desktop would list, read and write it for `pc`. */
function folderApi(pc: string, files = new Map<string, BackupBundle>()) {
  const writes: string[] = [];
  let n = 0;
  const api: SyncApi = {
    list: async () => ({
      pc, folder: "/sync",
      files: [...files].filter(([k]) => !k.includes(".previous")).map(([k, b]) => ({ pc: k, exportedAt: b.exportedAt })),
      previous: [...files].filter(([k]) => k.startsWith(`${pc}.previous-`)).map(([k, b]) => ({ id: k.slice(`${pc}.previous-`.length), exportedAt: b.exportedAt })).reverse(),
    }),
    read: async (_f, other) => structuredClone(files.get(other)),
    readPrevious: async (_f, id) => structuredClone(files.get(`${pc}.previous-${id}`)),
    write: async (_f, bundle, previous = false) => {
      const k = previous ? `${pc}.previous-${++n}` : pc;
      writes.push(k);
      files.set(k, structuredClone(bundle));
    },
  };
  return { api, files, writes };
}
const otherPc = (exportedAt: number, values: Record<string, unknown>, keys?: string[]): BackupBundle =>
  ({ kind: "gear-solver-backup", version: 2, exportedAt, ...(keys ? { keys } : {}), ...values }) as BackupBundle;
const fresh = () => ({ content: null as string | null });

describe("settings sync", () => {
  it("the reference writes its settings at once, again only when they change; alone, nothing to offer", async () => {
    const { api, writes } = folderApi("tuf");
    const last = fresh();
    set(NOTES, { u1: "tank" });
    expect((await syncPass(api, REF, last, 100)).offer).toBeNull();
    await syncPass(api, REF, last, 200);
    expect(writes).toEqual(["tuf"]);
    set(NOTES, { u1: "tank", u2: "dps" });
    await syncPass(api, REF, last, 300);
    expect(writes).toEqual(["tuf", "tuf"]);
  });

  it("another PC's different settings: offered with what changes, never as newer; the import replaces them after a copy, the worker count stays", async () => {
    const { api, files, writes } = folderApi("tuf");
    const last = fresh();
    set(NOTES, { u1: "tank", u2: "dps" });
    set(WORKERS, 6);
    await syncPass(api, REF, last, 100); // this PC's file
    files.set("fixe", otherPc(500, { [NOTES]: { u1: "healer", u3: "new" }, [WORKERS]: 16 }));
    const { offer } = await syncPass(api, REF, last, 600);
    expect(offer).toMatchObject({ pc: "fixe", first: false, changes: [{ label: "Hero notes", added: 1, gone: 1, changed: 1 }] });
    expect(changesLine(offer!.changes)).toBe("Hero notes +1 −1 ~1");
    await importOffer(api, "/sync", offer!, last, 700);
    expect(get(NOTES)).toEqual({ u1: "healer", u3: "new" });
    expect(get(WORKERS)).toBe(6);
    expect(files.get("tuf.previous-1")![NOTES]).toEqual({ u1: "tank", u2: "dps" });
    const n = writes.length;
    expect((await syncPass(api, REF, last, 800)).offer).toBeNull();
    expect(writes.length).toBe(n);
  });

  it("restore: the copy comes back, the settings it replaces are kept as a copy too (R-224)", async () => {
    const { api, files } = folderApi("tuf");
    const last = fresh();
    set(NOTES, { u1: "mine" });
    await syncPass(api, REF, last, 100);
    files.set("fixe", otherPc(500, { [NOTES]: { u1: "theirs" } }));
    writeSyncConfig(REF);
    await importOffer(api, "/sync", (await syncPass(api, REF, last, 600)).offer!, last, 700);
    await restorePrevious(api, "/sync", "1", last, 800);
    expect(get(NOTES)).toEqual({ u1: "mine" });
    expect(files.get("tuf.previous-2")![NOTES]).toEqual({ u1: "theirs" });
    expect(files.get("tuf")![NOTES]).toEqual({ u1: "mine" });
  });

  it("not now: set aside until that PC saves again; the same settings are never offered", async () => {
    const { api, files } = folderApi("tuf");
    const last = fresh();
    set(NOTES, { u1: "tank" });
    await syncPass(api, REF, last, 100);
    files.set("fixe", otherPc(500, { [NOTES]: { u1: "healer" } }));
    dismissOffer((await syncPass(api, REF, last, 600)).offer!);
    expect((await syncPass(api, REF, last, 700)).offer).toBeNull();
    files.set("fixe", otherPc(900, { [NOTES]: { u1: "support" } }));
    expect((await syncPass(api, REF, last, 1000)).offer).toMatchObject({ exportedAt: 900 });
    files.set("fixe", otherPc(1100, { [NOTES]: { u1: "tank" } }));
    expect((await syncPass(api, REF, last, 1200)).offer).toBeNull();
  });

  it("a fresh install's file, with nothing the player made, is never offered over a PC that has some (R-219)", async () => {
    const { api, files } = folderApi("fixe");
    const last = fresh();
    set(NOTES, { u1: "built yesterday" });
    await syncPass(api, REF, last, 100);
    files.set("tuf", otherPc(500, { [WORKERS]: 4 }, ["gs.builds.notes", "gs.solver.workerCount"]));
    expect((await syncPass(api, REF, last, 600)).offer).toBeNull();
  });

  it("an app on an older version: only the keys both know are compared and replaced (R-220)", async () => {
    set(NOTES, { u1: "kept" });
    set(RANKS, { u1: 1 });
    const older = otherPc(500, { [RANKS]: { u2: 1 } }, [RANKS]); // knows no notes
    const keys = syncKeysOf(buildBackup(1), older);
    expect([...keys]).toEqual([RANKS]);
    replaceFromBackup(older, keys);
    expect(get(NOTES)).toEqual({ u1: "kept" });
    expect(get(RANKS)).toEqual({ u2: 1 });
    expect(syncContentOf(buildBackup(2), keys)).toBe(syncContentOf(older, keys));
  });

  it("wait: nothing written before another PC's settings arrive and the choice; keep this PC's ends the wait", async () => {
    writeSyncConfig(WAIT);
    const { api, files, writes } = folderApi("tuf");
    const last = fresh();
    set(NOTES, { u1: "mine" });
    expect((await syncPass(api, readSyncConfig(), last, 100)).offer).toBeNull();
    expect(writes).toEqual([]);
    files.set("fixe", otherPc(500, { [NOTES]: { u1: "theirs" } }));
    const { offer } = await syncPass(api, readSyncConfig(), last, 600);
    expect(offer).toMatchObject({ pc: "fixe", first: true });
    expect(writes).toEqual([]);
    dismissOffer(offer!);
    expect(readSyncConfig().waiting).toBe(false);
    await syncPass(api, readSyncConfig(), last, 700);
    expect(writes).toEqual(["tuf"]);
  });

  it("tonight: the fixe is the reference, the portable waits then imports — the fixe is never offered anything, an emptied preset entry included (R-225)", async () => {
    const folder = new Map<string, BackupBundle>();
    const pcs = { fixe: new Map<string, string>(), tuf: new Map<string, string>() };
    const on = (pc: "fixe" | "tuf") => { store.clear(); for (const [k, v] of pcs[pc]) store.set(k, v); };
    const off = (pc: "fixe" | "tuf") => { pcs[pc] = new Map(store); };
    const last = { fixe: fresh(), tuf: fresh() };
    on("fixe");
    set(NOTES, { u1: "built yesterday" });
    set(PRESET_HEROES, { "3": { referenceUid: "u1", associatedUids: [] }, "7": { referenceUid: null, associatedUids: [] } });
    off("fixe");
    on("tuf"); set(NOTES, { u1: "touched this morning" }); off("tuf");

    // The portable turned on first, waiting: it writes nothing.
    on("tuf"); writeSyncConfig(WAIT);
    const tuf = folderApi("tuf", folder);
    expect((await syncPass(tuf.api, readSyncConfig(), last.tuf, 900)).offer).toBeNull();
    off("tuf");
    on("fixe"); writeSyncConfig(REF);
    expect((await syncPass(folderApi("fixe", folder).api, readSyncConfig(), last.fixe, 1000)).offer).toBeNull();
    off("fixe");
    expect([...folder.keys()]).toEqual(["fixe"]);

    on("tuf");
    const { offer } = await syncPass(tuf.api, readSyncConfig(), last.tuf, 2000);
    expect(offer).toMatchObject({ pc: "fixe", first: true });
    expect(folder.has("tuf")).toBe(false);
    await importOffer(tuf.api, "/sync", offer!, last.tuf, 3000);
    expect(get(NOTES)).toEqual({ u1: "built yesterday" });
    expect(readSyncConfig().waiting).toBe(false);
    off("tuf");

    on("fixe");
    expect((await syncPass(folderApi("fixe", folder).api, readSyncConfig(), last.fixe, 4000)).offer).toBeNull();
    expect(get(NOTES)).toEqual({ u1: "built yesterday" });
  });

  it("another install writing this PC's file name is said (R-222)", async () => {
    const { api, files } = folderApi("tuf");
    store.set(SYNC_ID_KEY, "me");
    files.set("tuf", { ...otherPc(500, {}), installId: "someone" } as BackupBundle);
    expect((await syncPass(api, REF, fresh(), 600)).warning).toContain("another install with this PC's name");
  });

  it("waiting, another PC's file with the same settings or nothing made: the wait ends, this PC writes (R-226)", async () => {
    for (const theirs of [{ [NOTES]: { u1: "same" } }, { [WORKERS]: 4 }]) {
      store.clear();
      writeSyncConfig(WAIT);
      const { api, files, writes } = folderApi("tuf");
      set(NOTES, { u1: "same" });
      files.set("fixe", otherPc(500, theirs));
      const r = await syncPass(api, readSyncConfig(), fresh(), 600);
      expect(r.offer).toBeNull();
      expect(readSyncConfig().waiting).toBe(false);
      expect(writes).toEqual(["tuf"]);
    }
  });

  it("restore with the sync off: nothing goes to the folder but the copy (R-227)", async () => {
    const { api, files, writes } = folderApi("tuf");
    files.set("tuf.previous-0", otherPc(100, { [NOTES]: { u1: "old" } }));
    set(NOTES, { u1: "now" });
    writeSyncConfig({ enabled: false, folder: "/sync", waiting: false });
    await restorePrevious(api, "/sync", "0", fresh(), 200);
    expect(get(NOTES)).toEqual({ u1: "old" });
    expect(writes).toEqual(["tuf.previous-1"]);
  });

  it("an import asked during a pass, or a pass during an import: one after the other, nothing offered twice nor written back", async () => {
    const { api, files, writes } = folderApi("tuf");
    const last = fresh();
    set(NOTES, { u1: "mine" });
    await syncPass(api, REF, last, 100);
    files.set("fixe", otherPc(500, { [NOTES]: { u1: "theirs" } }));
    const offer = (await syncPass(api, REF, last, 600)).offer!;
    const [before, , after] = await Promise.all([
      syncPass(api, REF, last, 700),
      importOffer(api, "/sync", offer, last, 700),
      syncPass(api, REF, last, 700),
    ]);
    // The first ended before the import: its offer is no longer one by now.
    expect(before.offer && stillOffered(before.offer)).toBe(false);
    expect(after.offer).toBeNull();
    expect(get(NOTES)).toEqual({ u1: "theirs" });
    expect(files.get("tuf")![NOTES]).toEqual({ u1: "theirs" });
    expect(writes).toEqual(["tuf", "tuf.previous-1", "tuf"]);
  });

  it("set aside while a pass reads that PC's file: not offered again; a failed pass doesn't hold the next", async () => {
    const { api, files } = folderApi("tuf");
    const last = fresh();
    set(NOTES, { u1: "mine" });
    await syncPass(api, REF, last, 100);
    files.set("fixe", otherPc(500, { [NOTES]: { u1: "theirs" } }));
    const offer = (await syncPass(api, REF, last, 600)).offer!;
    const during: SyncApi = { ...api, read: async (f, pc) => { if (pc === "fixe") dismissOffer(offer); return api.read(f, pc); } };
    expect((await syncPass(during, REF, last, 700)).offer).toBeNull();
    await expect(syncPass({ ...api, list: async () => { throw new Error("down"); } }, REF, last, 800)).rejects.toThrow("down");
    expect((await syncPass(api, REF, last, 900)).offer).toBeNull();
  });
});
