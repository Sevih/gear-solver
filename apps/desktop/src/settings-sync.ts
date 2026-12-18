/**
 * Settings sync between PCs (sevih 18/12): each install writes its backup to a
 * shared folder — `~/Réglages/gear-solver` by default, a folder Syncthing (or
 * any file sync) carries — as `settings-<PC>.json`, and reads the other PCs'
 * files there. The renderer decides what to import, and asks first; this side
 * only lists, reads and writes. Before an import replaces this PC's settings,
 * they are kept in `settings-<PC>.previous.json`. Electron-free (the Vite dev
 * middleware loads it).
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { isAbsolute, join } from "node:path";
import { writeAtomic } from "./atomic-write.js";

/** The default folder: `Réglages/gear-solver` in the user's home. */
export function defaultSyncFolder(home = homedir()): string {
  return join(home, "Réglages", "gear-solver");
}

/** The folder asked for, when absolute; the default otherwise. */
export function syncFolderOf(asked: string | null | undefined, home = homedir()): string {
  const f = asked?.trim();
  return f && isAbsolute(f) ? f : defaultSyncFolder(home);
}

/** This PC's name in a file name: the host name, letters, digits, `.`, `_`
 *  and `-` only. */
export function pcNameOf(host = hostname()): string {
  const name = host.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return name || "pc";
}

const FILE = /^settings-([A-Za-z0-9._-]+)\.json$/;

/** The file of `pc`'s settings, or of its settings before an import. */
export function syncFileOf(folder: string, pc: string, previous = false): string {
  return join(folder, `settings-${pc}${previous ? ".previous" : ""}.json`);
}

export interface SyncFile { pc: string; exportedAt: number | null; mtime: number }

/** The settings files in `folder` (`.previous` ones aside), each PC's export
 *  time as written in it (`exportedAt`, null when unreadable). No folder:
 *  none. */
export function listSyncFiles(folder: string): SyncFile[] {
  if (!existsSync(folder)) return [];
  const out: SyncFile[] = [];
  for (const name of readdirSync(folder)) {
    const m = FILE.exec(name);
    if (!m || m[1]!.endsWith(".previous")) continue;
    const file = join(folder, name);
    let exportedAt: number | null = null;
    try {
      const v = JSON.parse(readFileSync(file, "utf-8")) as { exportedAt?: unknown };
      if (typeof v.exportedAt === "number") exportedAt = v.exportedAt;
    } catch { /* half-synced or not JSON: listed, not importable */ }
    out.push({ pc: m[1]!, exportedAt, mtime: statSync(file).mtimeMs });
  }
  return out.sort((a, b) => a.pc.localeCompare(b.pc));
}

/** `pc`'s settings file as text; null when absent or `pc` isn't a name. */
export function readSyncFile(folder: string, pc: string): string | null {
  if (!FILE.test(`settings-${pc}.json`)) return null;
  const file = syncFileOf(folder, pc);
  return existsSync(file) ? readFileSync(file, "utf-8") : null;
}

/** Write this PC's settings (`body`, JSON text), or its settings before an
 *  import, creating the folder. */
export function writeSyncFile(folder: string, pc: string, body: string, previous = false): void {
  JSON.parse(body); // a file the other PCs can read, or nothing
  writeAtomic(syncFileOf(folder, pc, previous), body);
}
