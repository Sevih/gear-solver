/**
 * Settings › Data & updates › "Wipe captured data": the capture folder's own
 * entries removed, nothing else. What the app and the capture plugin write
 * there — the snapshots (`user_*.json`, `item_*.json`…), the journal
 * (`equip-events.ndjson`) and its followers' state, the `.captured` sentinel,
 * the `.steam-plugin.json` heartbeat, `seen-paths.log`, `_unknown/`, the
 * emulator source's leftovers, and the temp files of their atomic writes.
 *
 * Anything else stays: another program may share the folder, a sync tool
 * such as Syncthing (`.stfolder`, `.stignore`, `.stversions`, its
 * `.syncthing.*.tmp` / `~syncthing~*.tmp`). Without its `.stfolder`,
 * Syncthing stops syncing the folder ("folder marker missing").
 *
 * Electron-free (the route is in api-handler.ts, the test runs on a temp tree).
 */
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ACCOUNT_JOURNAL_STATE } from "./account-events.js";
import { EQUIP_JOURNAL_STATE } from "./equip-events.js";

/** Own entries by exact name. */
const OWN_NAMES = new Set([
  "_unknown", ".captured", ".steam-plugin.json", "seen-paths.log",
  ACCOUNT_JOURNAL_STATE, EQUIP_JOURNAL_STATE,
  // The removed emulator source (legacy-cleanup.ts).
  ".mitm.pid", "mitm.log", "mitm.log.err", "game.flows",
]);

/** A temp file of an atomic write: `<file>.tmp` (plugin) or
 *  `<file>.<pid>.<n>.tmp` (`atomic-write.ts`). */
const TMP_SUFFIX = /(\.\d+\.\d+)?\.tmp$/;

/** Whether the wipe may remove `name` (an entry of the capture folder). */
export function isOwnCaptureEntry(name: string): boolean {
  const base = name.replace(TMP_SUFFIX, "");
  if (OWN_NAMES.has(base)) return true;
  // Snapshots and journals: never a hidden or `~` name (Syncthing's).
  return !/^[.~]/.test(base) && /\.(json|ndjson)$/.test(base);
}

/** Remove the folder's own entries; returns how many went. Throws when the
 *  folder can't be read or an entry can't be removed (the route says so). */
export function wipeCaptureFolder(captureOut: string): number {
  let removed = 0;
  for (const f of readdirSync(captureOut)) {
    if (!isOwnCaptureEntry(f)) continue;
    rmSync(join(captureOut, f), { recursive: true, force: true });
    removed++;
  }
  return removed;
}
