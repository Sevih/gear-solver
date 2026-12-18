/**
 * Settings sync between PCs (sevih 18/12). On, this PC writes its backup
 * (`buildBackup`) to a shared folder as `settings-<PC>.json` whenever it
 * changed (checked every `SYNC_EVERY_MS`), and reads the other PCs' files:
 * one exported after the last this PC took or set aside, and different from
 * this PC's settings, is offered — « Settings from ‹PC› are newer — import? ».
 * Nothing is written without that yes. An import replaces this PC's settings
 * (`replaceFromBackup`; the worker count stays), after keeping them in
 * `settings-<PC>.previous.json`. The folder is carried by Syncthing or any
 * file sync; the desktop lists, reads and writes it (`/api/settings-sync/*`).
 */
import { buildBackup, replaceFromBackup, syncContentOf, type BackupBundle } from "../storage/transfer.js";

export const SYNC_KEY = "gs.sync";
export const SYNC_SEEN_KEY = "gs.sync.seen";
export const SYNC_EVERY_MS = 30_000;

/** On or off, and the folder ("" = the desktop's default). */
export interface SyncConfig { enabled: boolean; folder: string }
const OFF: SyncConfig = { enabled: false, folder: "" };

export function readSyncConfig(storage: Pick<Storage, "getItem"> = localStorage): SyncConfig {
  try {
    const v = JSON.parse(storage.getItem(SYNC_KEY) ?? "null") as Partial<SyncConfig> | null;
    return { enabled: v?.enabled === true, folder: typeof v?.folder === "string" ? v.folder : "" };
  } catch {
    return OFF;
  }
}

const configListeners = new Set<() => void>();
export function writeSyncConfig(c: SyncConfig): void {
  try { localStorage.setItem(SYNC_KEY, JSON.stringify(c)); } catch { /* storage unavailable */ }
  for (const l of configListeners) l();
}
export function onSyncConfig(l: () => void): () => void {
  configListeners.add(l);
  return () => { configListeners.delete(l); };
}

/** Per other PC, the export time this PC last imported or set aside. */
function readSeen(): Record<string, number> {
  try {
    const v = JSON.parse(localStorage.getItem(SYNC_SEEN_KEY) ?? "{}") as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, number>) : {};
  } catch {
    return {};
  }
}
function markSeen(pc: string, at: number): void {
  try { localStorage.setItem(SYNC_SEEN_KEY, JSON.stringify({ ...readSeen(), [pc]: at })); } catch { /* storage unavailable */ }
}

export interface SyncListing { pc: string; folder: string; files: Array<{ pc: string; exportedAt: number | null }> }
/** `first`: this PC has no file in the folder yet — it writes none before
 *  this choice, so the other PCs are never offered its settings first. */
export interface SyncOffer { pc: string; exportedAt: number; bundle: BackupBundle; first: boolean }

/** The desktop calls, injectable for the tests. */
export interface SyncApi {
  list(folder: string): Promise<SyncListing>;
  read(folder: string, pc: string): Promise<unknown>;
  write(folder: string, bundle: BackupBundle, previous?: boolean): Promise<void>;
}

async function post(op: string, body: unknown): Promise<Response> {
  const res = await fetch(`/api/settings-sync/${op}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`settings sync ${op}: ${res.status} ${await res.text().catch(() => "")}`.trim());
  return res;
}
export const httpSyncApi: SyncApi = {
  list: async (folder) => (await post("list", { folder })).json() as Promise<SyncListing>,
  read: async (folder, pc) => (await post("read", { folder, pc })).json() as Promise<unknown>,
  write: async (folder, bundle, previous = false) => { await post("write", { folder, bundle, previous }); },
};

/**
 * One sync pass, on: return the newest other PC's file worth offering (newer
 * than the last this PC took or set aside, and different), or null, and
 * write this PC's settings when they changed since the last write
 * (`lastWritten`, their `syncContentOf`; the file's own content the first
 * time). « Newer » reads the other file's export time against what this PC
 * already took or set aside of that PC, never the time a setting changed
 * here. A PC without a file yet (sync just turned on) writes none while an
 * offer waits (`first`): the other PCs never see its settings before the
 * player chose. `now` is the export time.
 */
export async function syncPass(api: SyncApi, folder: string, lastWritten: { content: string | null }, now: number): Promise<{ listing: SyncListing; offer: SyncOffer | null }> {
  const listing = await api.list(folder);
  const mine = buildBackup(now);
  const content = syncContentOf(mine);
  const hasOwn = listing.files.some((f) => f.pc === listing.pc);
  if (lastWritten.content == null && hasOwn) {
    const own = await api.read(folder, listing.pc).catch(() => null);
    if (own && typeof own === "object") lastWritten.content = syncContentOf(own as BackupBundle);
  }
  const offer = await offerOf(api, folder, listing, content, !hasOwn);
  if (offer?.first) return { listing, offer };
  if (content !== lastWritten.content) {
    await api.write(folder, mine);
    lastWritten.content = content;
  }
  return { listing, offer };
}

async function offerOf(api: SyncApi, folder: string, listing: SyncListing, content: string, first: boolean): Promise<SyncOffer | null> {
  const seen = readSeen();
  const others = listing.files
    .filter((f): f is { pc: string; exportedAt: number } => f.pc !== listing.pc && f.exportedAt != null && f.exportedAt > (seen[f.pc] ?? 0))
    .sort((a, b) => b.exportedAt - a.exportedAt);
  for (const f of others) {
    const bundle = await api.read(folder, f.pc).catch(() => null) as BackupBundle | null;
    if (!bundle || typeof bundle !== "object") continue;
    if (syncContentOf(bundle) === content) { markSeen(f.pc, f.exportedAt); continue; }
    return { pc: f.pc, exportedAt: f.exportedAt, bundle, first };
  }
  return null;
}

/** Yes to an offer: this PC's settings kept aside, the other PC's taken, then
 *  written as this PC's. Returns how many kinds of settings changed. */
export async function importOffer(api: SyncApi, folder: string, offer: SyncOffer, lastWritten: { content: string | null }, now: number): Promise<number> {
  await api.write(folder, buildBackup(now), true);
  const result = replaceFromBackup(offer.bundle);
  markSeen(offer.pc, offer.exportedAt);
  const mine = buildBackup(now);
  await api.write(folder, mine);
  lastWritten.content = syncContentOf(mine);
  return Object.values(result).filter((n) => n > 0).length;
}

/** Not now (or, `first`, keep this PC's): this export is set aside, a newer
 *  one is offered again; the next pass writes this PC's file. */
export function dismissOffer(offer: SyncOffer): void {
  markSeen(offer.pc, offer.exportedAt);
}
