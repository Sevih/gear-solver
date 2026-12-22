/**
 * Settings sync between PCs (sevih 18/12). On, this PC writes its backup
 * (`buildBackup`) to a folder the player chose, as `settings-<PC>.json`,
 * whenever it changed (checked every `SYNC_EVERY_MS`), and reads the other
 * PCs' files there. Another PC's file exported after the last this PC took or
 * set aside, and whose settings differ from this PC's (compared after the
 * import rules on both sides, the keys both apps know: `syncKeysOf`), is
 * offered with what importing it changes — never as « newer » (R-219). A
 * file with nothing the player made is never offered over one that has some.
 * Nothing is written without a yes; an import replaces (`replaceFromBackup`;
 * the worker count stays) after a copy of this PC's settings
 * (`settings-<PC>.previous-<time>.json`, the last five, « Restore »).
 *
 * Turned on, a PC is either the reference (it writes at once) or waits
 * (`waiting`: it writes nothing until it took or kept aside another PC's
 * settings); a PC without its own file in the folder also writes nothing
 * while an offer waits. So the other PCs never see its settings before the
 * player chose. The folder is carried by Syncthing or any file sync; the
 * desktop lists, reads and writes it (`/api/settings-sync/*`).
 */
import { buildBackup, holdsPlayerData, replaceFromBackup, syncChangesOf, syncContentOf, syncKeysOf, type BackupBundle, type SyncChange } from "../storage/transfer.js";

export const SYNC_KEY = "gs.sync";
export const SYNC_SEEN_KEY = "gs.sync.seen";
export const SYNC_ID_KEY = "gs.sync.id";
export const SYNC_EVERY_MS = 30_000;

/** On or off, the folder (no default, R-223), and whether this PC waits for
 *  another PC's settings before writing its own. */
export interface SyncConfig { enabled: boolean; folder: string; waiting: boolean }

export function readSyncConfig(storage: Pick<Storage, "getItem"> = localStorage): SyncConfig {
  try {
    const v = JSON.parse(storage.getItem(SYNC_KEY) ?? "null") as Partial<SyncConfig> | null;
    return { enabled: v?.enabled === true, folder: typeof v?.folder === "string" ? v.folder : "", waiting: v?.waiting === true };
  } catch {
    return { enabled: false, folder: "", waiting: false };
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
const stopWaiting = () => { const c = readSyncConfig(); if (c.waiting) writeSyncConfig({ ...c, waiting: false }); };

/** This install's id, written in its file: another install writing the same
 *  file name (another PC with this host name) is told apart (R-222). */
export function installId(): string {
  try {
    const id = localStorage.getItem(SYNC_ID_KEY);
    if (id) return id;
    const fresh = Array.from({ length: 4 }, () => Math.random().toString(36).slice(2, 8)).join("");
    localStorage.setItem(SYNC_ID_KEY, fresh);
    return fresh;
  } catch {
    return "unknown";
  }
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

export interface SyncListing {
  pc: string;
  /** The folder used, absolute; null with `error` (none chosen, not a full path). */
  folder: string | null;
  error?: string;
  files: Array<{ pc: string; exportedAt: number | null }>;
  /** This PC's copies before an import, newest first. */
  previous: Array<{ id: string; exportedAt: number | null }>;
}
/** `first`: this PC has written nothing yet (no file, or waiting) — it keeps
 *  writing nothing until this choice. `changes`: what importing it changes. */
export interface SyncOffer { pc: string; exportedAt: number; bundle: BackupBundle; first: boolean; changes: SyncChange[] }

/** The desktop calls, injectable for the tests. */
export interface SyncApi {
  list(folder: string): Promise<SyncListing>;
  read(folder: string, pc: string): Promise<unknown>;
  readPrevious(folder: string, id: string): Promise<unknown>;
  write(folder: string, bundle: BackupBundle, previous?: boolean): Promise<void>;
}

async function post(op: string, body: unknown): Promise<Response> {
  const res = await fetch(`/api/settings-sync/${op}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let msg = text;
    try { msg = (JSON.parse(text) as { error?: string }).error ?? text; } catch { /* plain text */ }
    throw new Error(msg || `settings sync ${op}: ${res.status}`);
  }
  return res;
}
export const httpSyncApi: SyncApi = {
  list: async (folder) => (await post("list", { folder })).json() as Promise<SyncListing>,
  read: async (folder, pc) => (await post("read", { folder, pc })).json() as Promise<unknown>,
  readPrevious: async (folder, id) => (await post("read", { folder, previous: id })).json() as Promise<unknown>,
  write: async (folder, bundle, previous = false) => { await post("write", { folder, bundle, previous }); },
};

/** A pass's outcome: the listing, the offer for the banner, and a warning
 *  (another install writes this PC's file name). */
export interface SyncPassResult { listing: SyncListing; offer: SyncOffer | null; warning: string | null }

const ALL = (b: unknown) => syncKeysOf(b, b);

let turn: Promise<unknown> = Promise.resolve();
/** Passes, imports and restores run one at a time, in the order asked: a pass
 *  overlapping an import could offer again what was just taken, or write the
 *  settings of before it over the new ones. */
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const run = turn.then(job);
  turn = run.catch(() => undefined);
  return run;
}

/** Whether `offer` still waits for an answer: neither taken nor set aside
 *  since the pass that found it. */
export function stillOffered(offer: Pick<SyncOffer, "pc" | "exportedAt">): boolean {
  return offer.exportedAt > (readSeen()[offer.pc] ?? 0);
}

/**
 * One sync pass, on: find the other PC's file worth offering (the newest
 * exported after the last this PC took or set aside, with different
 * settings, holding something the player made when this PC does), then
 * write this PC's settings when they changed since the last write
 * (`lastWritten`: their content; the file's own the first time) — unless
 * this PC holds back (waiting, or no file of its own while an offer waits).
 * `now` is the export time.
 */
export function syncPass(api: SyncApi, config: SyncConfig, lastWritten: { content: string | null }, now: number): Promise<SyncPassResult> {
  return inTurn(() => runPass(api, config, lastWritten, now));
}

async function runPass(api: SyncApi, config: SyncConfig, lastWritten: { content: string | null }, now: number): Promise<SyncPassResult> {
  const listing = await api.list(config.folder);
  if (!listing.folder) throw new Error(listing.error ?? "No sync folder.");
  const mine = buildBackup(now);
  const id = installId();
  mine.installId = id;
  const hasOwn = listing.files.some((f) => f.pc === listing.pc);
  let warning: string | null = null;
  if (hasOwn) {
    const own = await api.read(config.folder, listing.pc).catch(() => null) as BackupBundle | null;
    if (own && typeof own === "object") {
      if (lastWritten.content == null) lastWritten.content = syncContentOf(own, ALL(own));
      if (typeof own.installId === "string" && own.installId !== id) {
        warning = `settings-${listing.pc}.json in the sync folder was written by another install with this PC's name (${listing.pc}): another PC with the same name, or an earlier install of this one. Rename one PC, or the two will overwrite each other.`;
      }
    }
  }
  const { offer, settled } = await offerOf(api, config.folder, listing, mine, config.waiting || !hasOwn);
  // Waiting, and another PC's file read with the same settings, or nothing
  // the player made: nothing to choose, the wait ends (R-226).
  const waiting = config.waiting && !(settled && !offer);
  if (!waiting && config.waiting) stopWaiting();
  if (!(waiting || (offer?.first ?? false))) {
    const content = syncContentOf(mine, ALL(mine));
    if (content !== lastWritten.content) {
      await api.write(config.folder, mine);
      lastWritten.content = content;
    }
  }
  return { listing, offer, warning };
}

/** The offer, if any; `settled`: another PC's file was read and found the
 *  same as this PC, or holding nothing the player made. */
async function offerOf(api: SyncApi, folder: string, listing: SyncListing, mine: BackupBundle, first: boolean): Promise<{ offer: SyncOffer | null; settled: boolean }> {
  let settled = false;
  const seen = readSeen();
  const others = listing.files
    .filter((f): f is { pc: string; exportedAt: number } => f.pc !== listing.pc && f.exportedAt != null && f.exportedAt > (seen[f.pc] ?? 0))
    .sort((a, b) => b.exportedAt - a.exportedAt);
  for (const f of others) {
    const bundle = await api.read(folder, f.pc).catch(() => null) as BackupBundle | null;
    if (!bundle || typeof bundle !== "object") continue;
    let keys: ReadonlySet<string>;
    try {
      keys = syncKeysOf(mine, bundle);
      if (!stillOffered(f)) continue; // set aside while its file was read
      if (syncContentOf(bundle, keys) === syncContentOf(mine, keys) || (!holdsPlayerData(bundle, keys) && holdsPlayerData(mine, keys))) {
        markSeen(f.pc, f.exportedAt);
        settled = true;
        continue;
      }
    } catch {
      continue; // a file this app can't read: never offered
    }
    return { offer: { pc: f.pc, exportedAt: f.exportedAt, bundle, first, changes: syncChangesOf(mine, bundle, keys) }, settled };
  }
  return { offer: null, settled };
}

/** This PC's settings as they are now, written aside before a replace. */
async function keepAside(api: SyncApi, folder: string, now: number): Promise<BackupBundle> {
  const before = buildBackup(now);
  before.installId = installId();
  await api.write(folder, before, true);
  return before;
}

async function writeMine(api: SyncApi, folder: string, lastWritten: { content: string | null }, now: number): Promise<void> {
  const mine = buildBackup(now);
  mine.installId = installId();
  await api.write(folder, mine);
  lastWritten.content = syncContentOf(mine, ALL(mine));
}

/** Yes to an offer: this PC's settings kept aside, the other PC's taken (the
 *  keys both apps know), then written as this PC's; no longer waiting.
 *  Returns how many kinds of settings changed. */
export function importOffer(api: SyncApi, folder: string, offer: SyncOffer, lastWritten: { content: string | null }, now: number): Promise<number> {
  return inTurn(() => takeOffer(api, folder, offer, lastWritten, now));
}

async function takeOffer(api: SyncApi, folder: string, offer: SyncOffer, lastWritten: { content: string | null }, now: number): Promise<number> {
  const before = await keepAside(api, folder, now);
  const result = replaceFromBackup(offer.bundle, syncKeysOf(before, offer.bundle));
  markSeen(offer.pc, offer.exportedAt);
  stopWaiting();
  await writeMine(api, folder, lastWritten, now);
  return Object.values(result).filter((n) => n > 0).length;
}

/** Not now, or (`first`) keep this PC's: this export is set aside, a newer
 *  one is offered again; keeping this PC's ends the wait, its file is written
 *  at the next pass. */
export function dismissOffer(offer: SyncOffer): void {
  markSeen(offer.pc, offer.exportedAt);
  if (offer.first) stopWaiting();
}

/** « Restore »: this PC's settings back to copy `id` (the keys both know),
 *  after a copy of the current ones; then written as this PC's, only while
 *  the sync is on and not waiting (R-227). */
export function restorePrevious(api: SyncApi, folder: string, id: string, lastWritten: { content: string | null }, now: number): Promise<number> {
  return inTurn(() => restoreCopy(api, folder, id, lastWritten, now));
}

async function restoreCopy(api: SyncApi, folder: string, id: string, lastWritten: { content: string | null }, now: number): Promise<number> {
  const copy = await api.readPrevious(folder, id);
  const before = await keepAside(api, folder, now);
  const result = replaceFromBackup(copy, syncKeysOf(before, copy));
  const c = readSyncConfig();
  if (c.enabled && !c.waiting) await writeMine(api, folder, lastWritten, now);
  return Object.values(result).filter((n) => n > 0).length;
}

/** « Saved builds +3 −1 ~2 · Teams −1 » — what an offer changes, by label. */
export function changesLine(changes: readonly SyncChange[]): string {
  if (changes.length === 0) return "only settings this app can't show apart";
  return changes.map((c) => {
    const parts = [c.added ? `+${c.added}` : "", c.gone ? `−${c.gone}` : "", c.changed ? `~${c.changed}` : ""].filter(Boolean);
    return `${c.label} ${parts.join(" ")}`;
  }).join(" · ");
}
