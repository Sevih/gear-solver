/**
 * Desktop (Electron main / Node) debug logger, gated on the `GS_DEBUG` env
 * var. The renderer's `lib/log.ts` gates on localStorage (`gs.debug.*`); the
 * main process has no localStorage, so this reads `GS_DEBUG` once at launch:
 *
 *   GS_DEBUG=*               → every channel
 *   GS_DEBUG=capture,server  → those channels only
 *
 * Off by default (unset): the call sites stay in for release with no stdout
 * noise.
 *
 * `dwarn()` is the exception: it always logs, regardless of GS_DEBUG. It's for
 * failures that currently vanish silently (a swallowed I/O error, an
 * orphan-kill fallback) — a rare, actionable diagnostic shouldn't need a flag
 * to surface.
 *
 * The packaged app has no console: `logToFile()` also writes both kinds of line
 * to `main.log`, whatever GS_DEBUG says (Help › Open logs folder).
 */
import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";
import { format } from "node:util";

export type LogChannel = "server" | "capture";

const CHANNELS: ReadonlySet<string> = (() => {
  const raw = process.env.GS_DEBUG?.trim();
  if (!raw) return new Set<string>();
  if (raw === "1" || raw === "true" || raw === "*") return new Set(["*"]);
  return new Set(raw.split(",").map((s) => s.trim()).filter(Boolean));
})();

function on(ch: LogChannel): boolean {
  return CHANNELS.has("*") || CHANNELS.has(ch);
}

/** Past this size, `main.log` becomes `main.old.log` (replaced): two files at most. */
const MAX_LOG_BYTES = 512 * 1024;

let logDir: string | null = null;
let maxBytes = MAX_LOG_BYTES;
/** Size of `main.log`, kept here so a line costs one write; null = to be read. */
let size: number | null = null;

/** Write the log lines to `<dir>/main.log` too, from now on (null = stop). */
export function logToFile(dir: string | null, limit = MAX_LOG_BYTES): void {
  logDir = dir;
  maxBytes = limit;
  size = null;
}

/** One line in the log file. Never throws: a full disk must not break what
 *  was being logged. */
function toFile(level: "info" | "warn", ch: LogChannel, args: unknown[]): void {
  if (!logDir) return;
  const file = join(logDir, "main.log");
  const line = `${new Date().toISOString()} ${level} [${ch}] ${format(...args)}\n`;
  // Twice: the folder may have been deleted since the last line.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      if (size === null) {
        mkdirSync(logDir, { recursive: true });
        size = statSync(file, { throwIfNoEntry: false })?.size ?? 0;
      }
      if (size >= maxBytes) {
        renameSync(file, join(logDir, "main.old.log"));
        size = 0;
      }
      appendFileSync(file, line);
      size += Buffer.byteLength(line);
      return;
    } catch { size = null; /* nowhere to say it */ }
  }
}

/** Gated info log — only when `GS_DEBUG` names this channel (or `*`). */
export function dlog(ch: LogChannel, ...args: unknown[]): void {
  toFile("info", ch, args);
  if (on(ch)) console.log(`[gs:${ch}]`, ...args);
}

/** Always-on diagnostic for swallowed failures — does NOT need `GS_DEBUG`. */
export function dwarn(ch: LogChannel, ...args: unknown[]): void {
  toFile("warn", ch, args);
  console.warn(`[gs:${ch}]`, ...args);
}
