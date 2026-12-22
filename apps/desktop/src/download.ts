/**
 * "Download → verify" primitive for runtime provisioning (BepInEx for the
 * Steam capture plugin; unzipping is OS-specific, see platform.ts). Pure Node
 * — no Electron import — so the Vite dev middleware can use it too.
 */
import { createHash } from "node:crypto";
import { createWriteStream, rmSync } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

/** Give up when nothing arrives for this long (a stalled connection, not a slow one). */
const IDLE_MS = 30_000;

/** Stream `url` to `out` while hashing; throw (and delete the file) on any
 *  mismatch so a truncated or tampered archive is never extracted. A disk error
 *  (full, file held) or a stalled connection throws too. `log` receives coarse
 *  progress lines (every ~20%). */
export async function downloadVerified(
  url: string, out: string, sha256: string, log: (line: string) => void, what = "download", idleMs = IDLE_MS,
): Promise<void> {
  const stalled = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => stalled.abort(), idleMs);
  };
  try {
    alive();
    const res = await fetch(url, { signal: stalled.signal });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const total = Number(res.headers.get("content-length")) || 0;
    const hash = createHash("sha256");
    let received = 0;
    let lastPct = 0;
    await pipeline(
      Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]),
      async function* (chunks: AsyncIterable<Uint8Array>) {
        for await (const chunk of chunks) {
          alive();
          hash.update(chunk);
          received += chunk.length;
          if (total > 0) {
            const pct = Math.floor((received / total) * 100);
            if (pct >= lastPct + 20) { lastPct = pct; log(`   ... ${pct}% (${Math.round(received / 1e5) / 10} MB)`); }
          }
          yield chunk;
        }
      },
      createWriteStream(out),
      { signal: stalled.signal },
    );
    const got = hash.digest("hex");
    if (got !== sha256) throw new Error(`checksum mismatch (got ${got}, expected ${sha256}) — refusing to install it`);
  } catch (err) {
    rmSync(out, { force: true });
    const reason = stalled.signal.aborted ? `nothing received for ${Math.round(idleMs / 1000)} s — check the connection, then retry` : (err as Error).message;
    throw new Error(`${what} failed: ${reason}`, { cause: err });
  } finally {
    clearTimeout(timer);
  }
}
