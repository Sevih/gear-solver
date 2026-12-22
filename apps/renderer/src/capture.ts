/**
 * Client for the capture endpoints (Vite middleware in dev, the Electron
 * server in prod). POST /api/steam/install (the Steam plugin install) returns
 * a plain-text stream of progress lines, terminated by a `__EXIT__:<code>`
 * sentinel line, preceded by `x  <reason>` when it failed; GET /api/capture/status reports the capture folder.
 */
import type { LineupFile } from "./lib/teams/gameTeams.js";

export interface CaptureResult {
  exitCode: number;
  /** Why it failed, in the server's words (its `x  <reason>` line). */
  error: string | null;
}

/** Stream a capture task's output line by line; resolves with the exit code
 *  and, for a failure, its reason. */
export async function streamCapture(
  endpoint: "/api/steam/install",
  onLine: (line: string) => void,
  signal?: AbortSignal,
): Promise<CaptureResult> {
  const r = await fetch(endpoint, { method: "POST", signal });
  if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
  const reader = r.body.pipeThrough(new TextDecoderStream("utf-8")).getReader();
  let buf = "";
  let exitCode = -1;
  let error: string | null = null;
  // Every complete line AND the final unterminated remainder go through the
  // same check — a server that ends on `__EXIT__:0` without a newline must
  // still report exit 0, not leak the sentinel as a log line (exit -1).
  const take = (line: string) => {
    const m = line.match(/^__EXIT__:(-?\d+)\s*$/);
    if (m) { exitCode = Number(m[1]); return; }
    if (line.startsWith("x  ")) error = line.slice(3).trim();
    onLine(line);
  };
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      let nl = buf.indexOf("\n");
      while (nl !== -1) {
        take(buf.slice(0, nl));
        buf = buf.slice(nl + 1);
        nl = buf.indexOf("\n");
      }
    }
  } finally {
    try { reader.releaseLock(); } catch { /* already released */ }
  }
  if (buf.length > 0) take(buf);
  return { exitCode, error: exitCode === 0 ? null : error };
}

/** Captured files `autoImport` reads (data.ts) — the follower watches all four. */
export type ImportedSnapshot = "user_item" | "user_character" | "user_gift" | "user_archive" | "user_asset";

export interface CaptureStatus {
  captured: boolean;
  userItemMtime: number | null;
  /** mtime of each imported snapshot, null when absent. */
  mtimes: Record<ImportedSnapshot, number | null>;
  /** mtime of each saved-lineups file (plugin 0.7.0+), null when absent. */
  lineups?: Record<LineupFile, number | null>;
  /** mtime of the Chaos Rift answers (`chaos_rift.ndjson`), null when absent. */
  rift?: number | null;
}

export async function getCaptureStatus(): Promise<CaptureStatus | null> {
  try {
    const r = await fetch("/api/capture/status");
    if (!r.ok) return null;
    return (await r.json()) as CaptureStatus;
  } catch {
    return null;
  }
}
