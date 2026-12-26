/**
 * Client for `GET /api/data/startup-sync`. The packaged app opens its window
 * before the launch-time game-data sync finishes (apps/desktop/src/startup.ts);
 * this waits for that sync so App can re-import when it brought new data.
 */

export interface StartupSyncResult {
  status: "synced" | "fresh" | "offline" | "unavailable" | "error";
  message: string;
  /** `offline` because nothing answered, not because GitHub refused. */
  noNetwork?: boolean;
}

/** Set once the offline notice was shown: kept through a window reload (after
 *  a crash), gone at the next launch. */
const OFFLINE_SAID = "gs.offlineSaid";

/** What to say when the launch started without a network, once per launch;
 *  null when there is nothing to say. `asked`: the user pressed Sync
 *  meanwhile, which has its own message. */
export function offlineNotice(r: StartupSyncResult, asked: boolean, storage: Pick<Storage, "getItem" | "setItem"> = sessionStorage): string | null {
  if (r.status !== "offline" || !r.noNetwork || asked) return null;
  try {
    if (storage.getItem(OFFLINE_SAID)) return null;
    storage.setItem(OFFLINE_SAID, "1");
  } catch { /* said again after a reload, no more */ }
  return "Offline: using the game data already on this PC";
}

interface StartupSyncState {
  phase: "pending" | "done";
  result: StartupSyncResult | null;
}

export interface WaitOptions {
  intervalMs?: number;
  /** Give up after this many polls (the sync's own timeouts are ~30 s). */
  maxPolls?: number;
  sleep?: (ms: number) => Promise<void>;
}

/** Poll until the startup sync settled; its result, or null when there is
 *  none to act on (no endpoint, sync failed, gave up). Never throws. */
export async function waitForStartupSync(opts: WaitOptions = {}): Promise<StartupSyncResult | null> {
  const { intervalMs = 1000, maxPolls = 90, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = opts;
  for (let i = 0; i < maxPolls; i++) {
    try {
      const r = await fetch("/api/data/startup-sync");
      if (!r.ok) return null;
      const s = (await r.json()) as StartupSyncState;
      if (s.phase !== "pending") return s.result ?? null;
    } catch {
      return null;
    }
    await sleep(intervalMs);
  }
  return null;
}
