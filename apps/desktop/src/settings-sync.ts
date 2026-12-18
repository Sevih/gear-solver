/**
 * Settings sync between PCs (sevih 18/12): each install writes its backup to a
 * folder the player chose and a file sync (Syncthing…) carries, as
 * `settings-<PC>.json`, and reads the other PCs' files there. No folder by
 * default (R-223): the sync stays off until one is chosen. The renderer
 * decides what to import, and asks first; this side only lists, reads and
 * writes. Before an import replaces this PC's settings, they are kept as
 * `settings-<PC>.previous-<time>.json`, the last `PREVIOUS_KEPT` of them.
 * Electron-free (the Vite dev middleware loads it).
 */
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { isAbsolute, join } from "node:path";
import { writeAtomic } from "./atomic-write.js";

/** Copies kept of this PC's settings before an import. */
export const PREVIOUS_KEPT = 5;

/** The folder asked for: absolute, or `~` / `~/…` in the user's home. Any
 *  other path (relative, empty) is refused with the reason, never replaced
 *  by another folder (R-221). */
export function resolveSyncFolder(asked: string | null | undefined, home = homedir()): { folder: string } | { error: string } {
  const f = asked?.trim() ?? "";
  if (!f) return { error: "Choose a folder first." };
  if (f === "~") return { folder: home };
  if (f.startsWith("~/") || f.startsWith("~\\")) return { folder: join(home, f.slice(2)) };
  if (isAbsolute(f)) return { folder: f };
  return { error: `Not a full path: ${f}. Write it from the root (or from ~, your home folder).` };
}

/** This PC's name in a file name: the host name, letters, digits, `.`, `_`
 *  and `-` only. */
export function pcNameOf(host = hostname()): string {
  const name = host.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return name || "pc";
}

const FILE = /^settings-([A-Za-z0-9._-]+)\.json$/;
const PREVIOUS = /^settings-([A-Za-z0-9._-]+)\.previous-(\d{8}-\d{6}(?:-\d+)?)\.json$/;
/** Syncthing's copies of a file both PCs changed (R-222), and this PC's
 *  copies before an import: never a PC's file. */
const NOT_A_PC = /\.sync-conflict-|\.previous(-|$)/;

/** The file of `pc`'s settings. */
export function syncFileOf(folder: string, pc: string): string {
  return join(folder, `settings-${pc}.json`);
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");
/** `YYYYMMDD-HHMMSS` of `at`, local time. */
export function stampOf(at: Date): string {
  return `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}${pad(at.getSeconds())}`;
}

export interface SyncFile { pc: string; exportedAt: number | null; mtime: number }
export interface PreviousFile { id: string; exportedAt: number | null }

function exportedAtOf(file: string): number | null {
  try {
    const v = JSON.parse(readFileSync(file, "utf-8")) as { exportedAt?: unknown };
    return typeof v.exportedAt === "number" ? v.exportedAt : null;
  } catch {
    return null; // half-synced or not JSON: listed, not importable
  }
}

/** The PCs' settings files in `folder` (conflict copies and copies before an
 *  import aside), each PC's export time as written in it (`exportedAt`, null
 *  when unreadable). No folder: none. */
export function listSyncFiles(folder: string): SyncFile[] {
  if (!existsSync(folder)) return [];
  const out: SyncFile[] = [];
  for (const name of readdirSync(folder)) {
    const m = FILE.exec(name);
    if (!m || NOT_A_PC.test(m[1]!)) continue;
    const file = join(folder, name);
    out.push({ pc: m[1]!, exportedAt: exportedAtOf(file), mtime: statSync(file).mtimeMs });
  }
  return out.sort((a, b) => a.pc.localeCompare(b.pc));
}

/** `pc`'s copies before an import, newest first (`id` = their time stamp). */
export function listPreviousFiles(folder: string, pc: string): PreviousFile[] {
  if (!existsSync(folder)) return [];
  const out: PreviousFile[] = [];
  for (const name of readdirSync(folder)) {
    const m = PREVIOUS.exec(name);
    if (!m || m[1] !== pc) continue;
    out.push({ id: m[2]!, exportedAt: exportedAtOf(join(folder, name)) });
  }
  return out.sort((a, b) => b.id.localeCompare(a.id));
}

/** `pc`'s settings file as text, or one of this PC's copies before an import
 *  (`previous` = its id); null when absent or not a valid name. */
export function readSyncFile(folder: string, pc: string, previous?: string): string | null {
  const name = previous != null ? `settings-${pc}.previous-${previous}.json` : `settings-${pc}.json`;
  if (!(previous != null ? PREVIOUS : FILE).test(name) || (previous == null && NOT_A_PC.test(pc))) return null;
  const file = join(folder, name);
  return existsSync(file) ? readFileSync(file, "utf-8") : null;
}

/** Write this PC's settings (`body`, JSON text), creating the folder; with
 *  `previousAt`, a copy before an import stamped with that time, the oldest
 *  beyond `PREVIOUS_KEPT` removed. Returns the copy's id. */
export function writeSyncFile(folder: string, pc: string, body: string, previousAt?: Date): string | null {
  JSON.parse(body); // a file the other PCs can read, or nothing
  if (!previousAt) {
    writeAtomic(syncFileOf(folder, pc), body);
    return null;
  }
  let id = stampOf(previousAt);
  const taken = new Set(listPreviousFiles(folder, pc).map((p) => p.id));
  for (let n = 1; taken.has(id); n++) id = `${stampOf(previousAt)}-${n}`;
  writeAtomic(join(folder, `settings-${pc}.previous-${id}.json`), body);
  for (const old of listPreviousFiles(folder, pc).slice(PREVIOUS_KEPT)) {
    rmSync(join(folder, `settings-${pc}.previous-${old.id}.json`), { force: true });
  }
  return id;
}
