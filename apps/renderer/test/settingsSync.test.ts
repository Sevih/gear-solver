// Settings sync between PCs (sevih 18/12): this PC writes its settings when
// they change, offers another PC's newer and different ones, and an import
// replaces them (deletions included) after keeping them aside — the worker
// count stays. The desktop folder is a Map here.
import { beforeEach, describe, expect, it } from "vitest";
import { buildBackup, replaceFromBackup, syncContentOf, type BackupBundle } from "../src/lib/storage/transfer.js";
import { dismissOffer, importOffer, syncPass, type SyncApi } from "../src/lib/sync/settingsSync.js";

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
const WORKERS = "gs.solver.workerCount";
const set = (k: string, v: unknown) => store.set(k, JSON.stringify(v));
const get = (k: string) => (store.has(k) ? JSON.parse(store.get(k)!) as unknown : undefined);

/** The shared folder, as the desktop would list, read and write it. */
function folderApi(pc: string) {
  const files = new Map<string, BackupBundle>();
  const writes: string[] = [];
  const api: SyncApi = {
    list: async () => ({ pc, folder: "/sync", files: [...files].filter(([n]) => !n.endsWith(".previous")).map(([n, b]) => ({ pc: n, exportedAt: b.exportedAt })) }),
    read: async (_f, other) => structuredClone(files.get(other)),
    write: async (_f, bundle, previous = false) => { const n = previous ? `${pc}.previous` : pc; writes.push(n); files.set(n, structuredClone(bundle)); },
  };
  return { api, files, writes };
}
const otherPc = (exportedAt: number, values: Record<string, unknown>): BackupBundle =>
  ({ kind: "gear-solver-backup", version: 2, exportedAt, ...values }) as BackupBundle;

describe("settings sync", () => {
  it("writes this PC's settings once, again only when they change; nothing to offer alone", async () => {
    const { api, writes } = folderApi("tuf");
    const last = { content: null as string | null };
    set(NOTES, { u1: "tank" });
    expect((await syncPass(api, "", last, 100)).offer).toBeNull();
    await syncPass(api, "", last, 200);
    expect(writes).toEqual(["tuf"]);
    set(NOTES, { u1: "tank", u2: "dps" });
    await syncPass(api, "", last, 300);
    expect(writes).toEqual(["tuf", "tuf"]);
  });

  it("another PC's newer, different settings: offered; the import replaces them, deletions included, keeps this PC's aside and its worker count", async () => {
    const { api, files, writes } = folderApi("tuf");
    const last = { content: null as string | null };
    set(NOTES, { u1: "tank", u2: "dps" });
    set(WORKERS, 6);
    files.set("fixe", otherPc(500, { [NOTES]: { u1: "healer" }, [WORKERS]: 16 }));
    const { offer } = await syncPass(api, "", last, 600);
    expect(offer).toMatchObject({ pc: "fixe", exportedAt: 500 });
    await importOffer(api, "", offer!, last, 700);
    expect(get(NOTES)).toEqual({ u1: "healer" });
    expect(get(WORKERS)).toBe(6);
    expect(files.get("tuf.previous")![NOTES]).toEqual({ u1: "tank", u2: "dps" });
    expect(syncContentOf(files.get("tuf")!)).toBe(syncContentOf(files.get("fixe")!));
    // Taken: not offered again, and nothing more to write.
    const n = writes.length;
    expect((await syncPass(api, "", last, 800)).offer).toBeNull();
    expect(writes.length).toBe(n);
  });

  it("not now: set aside until that PC exports again; the same settings are never offered", async () => {
    const { api, files } = folderApi("tuf");
    const last = { content: null as string | null };
    set(NOTES, { u1: "tank" });
    files.set("fixe", otherPc(500, { [NOTES]: { u1: "healer" } }));
    dismissOffer((await syncPass(api, "", last, 600)).offer!);
    expect((await syncPass(api, "", last, 700)).offer).toBeNull();
    files.set("fixe", otherPc(900, { [NOTES]: { u1: "support" } }));
    expect((await syncPass(api, "", last, 1000)).offer).toMatchObject({ exportedAt: 900 });
    files.set("fixe", otherPc(1100, { [NOTES]: { u1: "tank" } }));
    expect((await syncPass(api, "", last, 1200)).offer).toBeNull();
  });

  it("replaceFromBackup: a key the file doesn't hold is removed, a refused file writes nothing", () => {
    set(NOTES, { u1: "tank" });
    set(WORKERS, 6);
    expect(replaceFromBackup(otherPc(1, {}))[NOTES]).toBe(1);
    expect(get(NOTES)).toBeUndefined();
    expect(get(WORKERS)).toBe(6);
    set(NOTES, { u1: "tank" });
    expect(() => replaceFromBackup({ kind: "other" })).toThrow();
    expect(get(NOTES)).toEqual({ u1: "tank" });
    expect(syncContentOf(buildBackup(1))).toBe(syncContentOf(otherPc(2, { [NOTES]: { u1: "tank" }, [WORKERS]: 32 })));
  });
});
