/**
 * The renderer's backend API, shared by the Electron prod server (server.ts)
 * and the Vite dev middleware (apps/renderer/vite.config.ts). Both used to
 * carry their own copy, and the copies drifted — one handler keeps dev and
 * packaged builds identical.
 *
 * Routes served here:
 *  - `/gamedata/*`  → derived game data (ETag revalidation)
 *  - `/captured/*`  → captured account JSON (a missing `.json` is `200 null`)
 *  - `/img/*`       → bundled sprites / local checkout / disk cache / R2
 *  - `/api/capture/{status,wipe}` → capture folder state / wipe
 *  - `/api/steam/{status,install,uninstall,launch}` → Steam capture plugin
 *  - `/api/cpu-cores` → the cores the window may use (cpu-cores.ts)
 *  - `/api/data/sync`, `/api/data/startup-sync`, `/api/reco/:id`, `/api/stat-locks`,
 *    `/api/captured/user-item`, `/api/update/*` — any other `/api/*` is a JSON 404
 *
 * What differs between dev and prod is injected (`ApiConfig`): the paths
 * and the auto-updater. Electron-free on purpose — nothing here imports `electron`
 * or paths.ts — so Vite can load it.
 */
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join } from "node:path";
import { writeAtomic } from "./atomic-write.js";
import { wipeCaptureFolder } from "./capture-wipe.js";
import { dlog, dwarn } from "./log.js";
import { installSteamPlugin, launchGame, steamPluginCapturing, steamPluginLive, steamStatus, uninstallSteamPlugin } from "./steam-capture.js";
import { proxyReco } from "./reco-proxy.js";
import { CORE_CHOICES, isCore, type CoreChoice, type CpuCores } from "./cpu-cores.js";
import { syncGameData } from "./data-sync.js";
import { getStartupSyncState } from "./startup.js";
import { serveImg, type ImgCacheOptions } from "./img-cache.js";
import { resolveInside } from "./safe-path.js";
import { createAccountJournalFollower } from "./account-events.js";
import { createEquipJournalFollower, EQUIP_JOURNAL } from "./equip-events.js";
import { createGameVersionRoute } from "./game-version.js";
import { listPreviousFiles, listSyncFiles, pcNameOf, readSyncFile, resolveSyncFolder, writeSyncFile } from "./settings-sync.js";

export interface ApiConfig {
  /** Captured account JSON + the Steam plugin heartbeat. */
  captureOut: string;
  /** Derived game data served under /gamedata/ and refreshed by /api/data/sync. */
  derivedDir: string;
  /** Persisted last-synced outerpedia SHA (data-sync gate). */
  repoShaState: string;
  /** Dev: the repo root, so data sync can find the outerpedia checkout through
   *  `.env.local` / a sibling dir (outerpedia-checkout.ts). Prod: null. */
  repoRoot: string | null;
  statLocks: string;
  steamPluginDll: string;
  scratchDir: string;
  img: ImgCacheOptions;
  /** `/api/update/*` — electron-updater in prod, a static "up to date" in dev. */
  update: {
    status: () => unknown;
    check: () => void;
    /** False when nothing is downloaded yet (→ 409). */
    install: () => boolean;
  };
  /** `/api/cpu-cores` — absent under Vite, whose window is not ours. */
  cpuCores?: Pick<CpuCores, "status" | "choose">;
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
  ".map": "application/json",
  ".txt": "text/plain; charset=utf-8",
};

function mime(file: string): string {
  return MIME[extname(file).toLowerCase()] ?? "application/octet-stream";
}

/** A file's ETag (size + mtime), null when it is absent. */
function etagOf(file: string): string | null {
  const st = statSync(file, { throwIfNoEntry: false });
  return st ? `W/"${st.size}-${Math.floor(st.mtimeMs)}"` : null;
}

/** Stream a static file with an ETag built from size+mtime; honor If-None-Match
 *  for cheap 304s. `headers` are added before the body (server.ts sets the
 *  renderer document's CSP through it). */
export function serveStatic(
  req: IncomingMessage, res: ServerResponse, file: string, cacheMode: "etag" | "long",
  headers: Record<string, string> = {},
): void {
  if (!existsSync(file)) { res.statusCode = 404; res.end("not found"); return; }
  res.setHeader("Content-Type", mime(file));
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  if (cacheMode === "long") {
    res.setHeader("Cache-Control", "public, max-age=86400");
  } else {
    const etag = etagOf(file);
    if (etag === null) { res.statusCode = 404; res.end("not found"); return; }
    if (req.headers["if-none-match"] === etag) {
      res.statusCode = 304;
      res.end();
      return;
    }
    res.setHeader("ETag", etag);
    res.setHeader("Cache-Control", "no-cache");
    // Read at once, never streamed: while a stream holds the file open, Windows
    // refuses the write that replaces it (a snapshot folded mid-import).
    try { res.end(readFileSync(file)); } catch (err) {
      dwarn("server", `can't read ${file}:`, (err as Error).message);
      res.removeHeader("ETag");
      res.statusCode = 500;
      res.end();
    }
    return;
  }
  // Guard the stream: an EBUSY / file-vanished mid-read (common on Windows
  // when another process touches the file) would otherwise emit an
  // unhandled 'error' on the stream and crash the whole server process.
  const stream = createReadStream(file);
  stream.on("error", (err) => {
    // Surface the swallowed read failure (EBUSY / vanished file) — without
    // this the client just gets a bare 500 and the cause is invisible.
    dwarn("server", `stream error on ${file}:`, (err as Error).message);
    if (!res.headersSent) res.statusCode = 500;
    res.end();
  });
  stream.pipe(res);
}

/** `decodeURIComponent` that returns null instead of throwing `URIError` on a
 *  malformed escape (`%E0%A4%A`) — same 400 contract as img-cache.ts. */
function safeDecode(s: string): string | null {
  try { return decodeURIComponent(s); } catch { return null; }
}

/** Serve `/<prefix>/...` from a base dir, with path-traversal guard. */
function tryMount(req: IncomingMessage, res: ServerResponse, url: string, prefix: string, dir: string, cacheMode: "etag" | "long"): boolean {
  if (!url.startsWith(prefix)) return false;
  const rel = safeDecode(url.slice(prefix.length));
  if (rel === null) { res.statusCode = 400; res.end("bad path"); return true; }
  const file = resolveInside(dir, rel);
  if (!file) { res.statusCode = 403; res.end("forbidden"); return true; }
  serveStatic(req, res, file, cacheMode);
  return true;
}

/** Flip a response into unbuffered plain-text streaming mode (the capture
 *  console protocol). Idempotent. */
function beginStream(res: ServerResponse): void {
  if (res.headersSent) return;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();
}

/** `host[:port]` of a `Host` header, normalized the way `URL.host` writes an
 *  `Origin` (lowercase, default port dropped), or null when unparsable. */
function hostKey(host: string): string | null {
  try { return new URL(`http://${host}`).host; } catch { return null; }
}

/** DNS-rebinding / CSRF guard for the mutating endpoints and the account
 *  reads. A page served from another origin but pointed at 127.0.0.1 still
 *  carries its own hostname in the `Host` (and `Origin`) header, so requiring
 *  a loopback host blocks it from POSTing to `/api/capture/*` or reading
 *  `/captured/user_item.json`. When an `Origin` is sent it must be this very
 *  server — same host AND port as `Host`: the renderer is served by the server
 *  it calls (Electron's 127.0.0.1:<port>, Vite's localhost:5173), while a page
 *  of another local server (`http://localhost:3000`) is a foreign origin even
 *  though its hostname is loopback. No `Origin` (curl, a same-origin GET) →
 *  the `Host` check alone, unless the browser says another site asks
 *  (`Sec-Fetch-Site`): an `<img>` or a `no-cors` GET sends no `Origin`, can't
 *  read the answer, but would make the server work in a loop. */
export function isLocalRequest(req: IncomingMessage): boolean {
  const hostHeader = req.headers.host ?? "";
  const host = hostHeader.split(":")[0];
  if (host !== "127.0.0.1" && host !== "localhost") return false;
  const site = req.headers["sec-fetch-site"];
  if (site !== undefined && site !== "same-origin" && site !== "none") return false;
  const origin = req.headers.origin;
  if (origin) {
    try {
      const o = new URL(origin);
      if (o.protocol !== "http:" || o.host !== hostKey(hostHeader)) return false;
    } catch { return false; }
  }
  return true;
}

/** A POST that carries a body must declare it as JSON: every body the API reads
 *  is JSON, and a `text/plain` body is what a cross-origin `fetch(…, { mode:
 *  "no-cors" })` can send without a CORS preflight. Body-less POSTs (the
 *  renderer's Sync / Wipe / Install… buttons) carry no Content-Type and pass. */
function hasJsonBodyOrNone(req: IncomingMessage): boolean {
  const length = Number(req.headers["content-length"] ?? 0);
  if (req.headers["transfer-encoding"] === undefined && !(length > 0)) return true;
  const type = (req.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();
  return type === "application/json";
}

/** Run an async task while streaming its progress lines through the capture
 *  console protocol: one line per log call, then a `__EXIT__:<code>` sentinel
 *  the renderer's streamCapture() looks for. */
function streamTask(res: ServerResponse, task: (log: (line: string) => void) => Promise<void>): void {
  beginStream(res);
  const log = (line: string) => res.write(line + "\n");
  task(log).then(
    () => { res.write("\n__EXIT__:0\n"); res.end(); },
    (err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      dwarn("capture", "task failed:", msg);
      res.write(`x  ${msg}\n__EXIT__:1\n`); res.end();
    },
  );
}

/** Buffer a request body (capped) and hand the caller the raw text. On
 *  overflow it answers 413 itself and never calls `ok`. */
function readBody(req: IncomingMessage, res: ServerResponse, maxBytes: number, ok: (body: string) => void): void {
  const chunks: Buffer[] = [];
  let size = 0;
  let aborted = false;
  req.on("data", (c: Buffer) => {
    if (aborted) return;
    size += c.length;
    if (size > maxBytes) { aborted = true; res.statusCode = 413; res.end(JSON.stringify({ error: "payload too large" })); req.destroy(); return; }
    chunks.push(c);
  });
  req.on("end", () => {
    if (aborted) return;
    ok(Buffer.concat(chunks).toString("utf-8"));
  });
}

/** Captured snapshots the renderer's `autoImport` reads (apps/renderer/src/data.ts). */
const IMPORTED_SNAPSHOTS = ["user_item", "user_character", "user_gift", "user_archive", "user_asset"] as const;

/** The saved lineups (plugin 0.7.0), the World Boss ranking and the teams opened in it (0.10.0), read by the Teams tab on their own: a
 *  new one doesn't re-import the account. */
const LINEUP_SNAPSHOTS = ["lineups_singularity", "lineups_pursuit", "lineups_world_boss", "lineups_guild_raid", "lineups_world_boss_ranking", "lineups_world_boss_ranked"] as const;

/** The Chaos Rift answers of the plugin, read by the Teams tab like the lineups. */
const RIFT_FILE = "chaos_rift.ndjson";

/** Build the request handler. It returns false for a URL it doesn't own (the
 *  renderer's own files), so the caller can fall through. */
export function createApiHandler(cfg: ApiConfig): (req: IncomingMessage, res: ServerResponse) => boolean {
  const { captureOut } = cfg;
  const equipJournal = createEquipJournalFollower(captureOut);
  const accountJournal = createAccountJournalFollower(captureOut);
  const gameVersion = createGameVersionRoute();
  /** Refusals are logged once per kind: a hostile page could retry forever. */
  const warned = new Set<string>();
  const warnOnce = (kind: string, msg: string) => {
    if (warned.has(kind)) return;
    warned.add(kind);
    dwarn("server", msg);
  };

  /** GET /api/capture/status — whether a snapshot exists, and the mtime of
   *  every file the renderer's import reads (the Steam follower re-imports
   *  when any of them changes: a hero or geas level can land without a new
   *  inventory). `userItemMtime` stays for the Home "last capture" line.
   *  The renderer polls it every 5 s, so it first folds the gear moves the
   *  plugin journaled in-game into `user_item.json` (equip-events.ts): the
   *  mtime moves and the follower re-imports, no lobby needed. */
  function captureStatus(res: ServerResponse): void {
    try { equipJournal.sync(); } catch (err) { dwarn("capture", "equip journal fold failed:", (err as Error).message); }
    // Heroes, currencies, geas and Personal Gift levels (plugin 0.6.0+).
    try { accountJournal.sync(); } catch (err) { dwarn("capture", "account journal fold failed:", (err as Error).message); }
    const sentinel = join(captureOut, ".captured");
    const mtimesOf = (names: readonly string[]) => Object.fromEntries(
      names.map((name) => [name, statSync(join(captureOut, `${name}.json`), { throwIfNoEntry: false })?.mtimeMs ?? null]),
    );
    const mtimes = mtimesOf(IMPORTED_SNAPSHOTS);
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({
      captured: existsSync(sentinel),
      userItemMtime: mtimes.user_item ?? null,
      mtimes,
      lineups: mtimesOf(LINEUP_SNAPSHOTS),
      rift: statSync(join(captureOut, RIFT_FILE), { throwIfNoEntry: false })?.mtimeMs ?? null,
    }));
  }

  return (req, res) => {
    const url = (req.url ?? "/").split("?")[0]!;

    // Reject non-local Hosts up front on every mutation (all state-changing
    // endpoints are POSTs) AND on every read of account data: `/captured/*` is
    // the player's snapshot and `/api/*` GETs expose capture/Steam state —
    // a DNS-rebinding page could otherwise read them. `/img/*` holds nothing
    // private, but a miss is fetched from the bucket: another site could make
    // the app download in a loop. Static renderer files and `/gamedata/*`
    // (plain disk reads) stay open. A POST with a body
    // must then be JSON (415 otherwise): a no-cors `text/plain` request never
    // reaches a write route, on top of the Origin check.
    if ((req.method === "POST" || url.startsWith("/captured/") || url.startsWith("/api/") || url.startsWith("/img/")) && !isLocalRequest(req)) {
      warnOnce("origin", `refused ${req.method} ${url}: non-local Host/Origin (Host ${req.headers.host ?? "-"}, Origin ${req.headers.origin ?? "-"})`);
      res.statusCode = 403;
      res.end("forbidden: non-local origin");
      return true;
    }
    if (req.method === "POST" && !hasJsonBodyOrNone(req)) {
      warnOnce("content-type", `refused POST ${url}: body sent as ${req.headers["content-type"] ?? "no Content-Type"}, not application/json`);
      res.statusCode = 415;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ error: "Content-Type must be application/json" }));
      return true;
    }

    if (url === "/api/capture/status" && req.method === "GET") {
      captureStatus(res);
      return true;
    }
    // Manual "Sync game data" — pull the solver artifacts from the outerpedia repo.
    if (url === "/api/data/sync" && req.method === "POST") {
      dlog("server", "manual data sync requested");
      syncGameData({ derivedDir: cfg.derivedDir, shaStateFile: cfg.repoShaState, force: true, repoRoot: cfg.repoRoot })
        .then((r) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(r)); })
        .catch((err: Error) => { res.statusCode = 500; res.end(JSON.stringify({ status: "error", message: err.message })); });
      return true;
    }
    // Launch-time background sync (startup.ts) — the renderer polls this until
    // "done" and re-imports when the result is "synced". Dev never runs one:
    // the state stays at its `done` / null default.
    if (url === "/api/data/startup-sync" && req.method === "GET") {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(getStartupSyncState()));
      return true;
    }
    // --- auto-update — drives the update card of Settings › Data & updates. status is
    // polled; check/install are user actions (Check again / Retry / Install). ---
    if (url === "/api/update/status" && req.method === "GET") {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(cfg.update.status()));
      return true;
    }
    if (url === "/api/update/check" && req.method === "POST") {
      cfg.update.check();
      res.statusCode = 204;
      res.end();
      return true;
    }
    if (url === "/api/update/install" && req.method === "POST") {
      // 409 when nothing is downloaded yet (button shouldn't be reachable then,
      // but guard against a stale client racing the state).
      res.statusCode = cfg.update.install() ? 204 : 409;
      res.end();
      return true;
    }
    // Settings › Solver › « Processor cores ».
    const { cpuCores } = cfg;
    if (cpuCores && url === "/api/cpu-cores" && (req.method === "GET" || req.method === "POST")) {
      res.setHeader("Content-Type", "application/json");
      const answer = (status: Promise<unknown>) => void status.then(
        (s) => res.end(JSON.stringify(s)),
        (err: unknown) => { res.statusCode = 500; res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) })); },
      );
      if (req.method === "GET") { answer(cpuCores.status()); return true; }
      readBody(req, res, 10_000, (raw) => {
        let asked: { choice?: unknown; core?: unknown } | null = null;
        try { asked = JSON.parse(raw) as { choice?: unknown; core?: unknown } | null; } catch { /* refused below */ }
        const choice = asked?.choice, core = isCore(asked?.core) ? asked.core : null;
        if (!(CORE_CHOICES as readonly unknown[]).includes(choice) || (choice === "avoid" && core === null)) {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: "unknown choice" }));
          return;
        }
        answer(cpuCores.choose(choice as CoreChoice, core));
      });
      return true;
    }
    // Live game version from outerpedia's game-version.json (header subtitle) —
    // fetched here because the renderer's CSP is connect-src 'self'.
    if (url === "/api/game-version" && req.method === "GET") {
      gameVersion(res);
      return true;
    }
    // Build-reco proxy → outerpedia API (Get Preset). GET only, numeric id.
    if (url.startsWith("/api/reco/") && req.method === "GET") {
      const id = url.slice("/api/reco/".length);
      dlog("server", `proxying reco ${id}`);
      void proxyReco(id, res);
      return true;
    }
    // Settings › Data & updates › "Wipe captured data". Removes the capture
    // folder's own entries (snapshots, journal, sentinel, seen-paths.log,
    // `_unknown/`, the Steam plugin heartbeat: `wipeCaptureFolder`) so the
    // renderer reverts to its empty state; any other entry stays (a Syncthing
    // `.stfolder`…). The folder itself stays: the Steam plugin writes into it.
    // Refused while the plugin is loaded
    // in a running game (same guard as the user_item write-back): it would
    // rewrite the folder behind the wipe, heartbeat included.
    if (url === "/api/capture/wipe" && req.method === "POST") {
      res.setHeader("Content-Type", "application/json");
      void steamPluginLive(captureOut).catch(() => false).then((isLive) => {
        if (isLive) {
          res.statusCode = 409;
          res.end(JSON.stringify({ error: "Steam capture plugin live — close the game first" }));
          return;
        }
        let removed: number;
        try {
          removed = wipeCaptureFolder(captureOut);
        } catch (err) {
          dwarn("capture", "wipe failed:", (err as Error).message);
          res.statusCode = 500;
          res.end(JSON.stringify({ error: (err as Error).message }));
          return;
        }
        dlog("capture", `wiped ${removed} capture folder entr(ies)`);
        res.end(JSON.stringify({ removed }));
      });
      return true;
    }
    // --- Steam source: BepInEx plugin in the Steam client (steam-capture.ts) ---
    if (url === "/api/steam/status" && req.method === "GET") {
      steamStatus(captureOut, cfg.steamPluginDll).then((st) => {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(st));
      }).catch((err: Error) => {
        res.statusCode = 500;
        res.end(`steam status failed: ${err.message}`);
      });
      return true;
    }
    if (url === "/api/steam/install" && req.method === "POST") {
      streamTask(res, async (log) => {
        await installSteamPlugin({ captureOut, bundledDll: cfg.steamPluginDll, scratchDir: cfg.scratchDir, log });
      });
      return true;
    }
    if (url === "/api/steam/uninstall" && req.method === "POST") {
      readBody(req, res, 10_000, (raw) => {
        res.setHeader("Content-Type", "application/json");
        let removeBepinex: boolean;
        try {
          // An empty body means "plugin only" (the renderer may POST none).
          removeBepinex = raw ? Boolean((JSON.parse(raw) as { removeBepinex?: unknown } | null)?.removeBepinex) : false;
        } catch (err) {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: (err as Error).message }));
          return;
        }
        const lines: string[] = [];
        uninstallSteamPlugin({ captureOut, bundledDll: cfg.steamPluginDll, log: (l) => lines.push(l), removeBepinex })
          .then((status) => res.end(JSON.stringify({ status, lines })))
          .catch((err: Error) => {
            res.statusCode = 409;
            res.end(JSON.stringify({ error: err.message }));
          });
      });
      return true;
    }
    if (url === "/api/steam/launch" && req.method === "POST") {
      launchGame();
      res.statusCode = 204;
      res.end();
      return true;
    }

    // --- stat-locks read/write ---
    // --- settings sync between PCs (settings-sync.ts) ---
    // POST, the folder in the body: `list` this PC's name, the folder used
    // (or why none), the PCs' files and this PC's copies before an import;
    // `read` one PC's file or one copy; `write` this PC's, or a copy.
    if (url.startsWith("/api/settings-sync/") && req.method === "POST") {
      const op = url.slice("/api/settings-sync/".length);
      readBody(req, res, 20_000_000, (body) => {
        res.setHeader("Content-Type", "application/json");
        try {
          const b = JSON.parse(body || "{}") as { folder?: unknown; pc?: unknown; previous?: unknown; bundle?: unknown };
          const pc = pcNameOf();
          const at = resolveSyncFolder(typeof b.folder === "string" ? b.folder : null);
          if (op === "list") {
            res.end(JSON.stringify("error" in at
              ? { pc, folder: null, error: at.error, files: [], previous: [] }
              : { pc, folder: at.folder, files: listSyncFiles(at.folder), previous: listPreviousFiles(at.folder, pc) }));
            return;
          }
          if ("error" in at) { res.statusCode = 400; res.end(JSON.stringify({ error: at.error })); return; }
          if (op === "read" && (typeof b.pc === "string" || typeof b.previous === "string")) {
            const text = typeof b.previous === "string" ? readSyncFile(at.folder, pc, b.previous) : readSyncFile(at.folder, b.pc as string);
            if (text == null) { res.statusCode = 404; res.end(JSON.stringify({ error: "no such file" })); } else res.end(text);
          } else if (op === "write" && b.bundle && typeof b.bundle === "object") {
            const id = writeSyncFile(at.folder, pc, JSON.stringify(b.bundle), b.previous === true ? new Date() : undefined);
            res.end(JSON.stringify({ id }));
          } else {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: `bad request: ${op}` }));
          }
        } catch (err) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: (err as Error).message }));
        }
      });
      return true;
    }

    if (url === "/api/stat-locks" && req.method === "GET") {
      res.setHeader("Content-Type", "application/json");
      res.end(existsSync(cfg.statLocks) ? readFileSync(cfg.statLocks, "utf-8") : "{}");
      return true;
    }
    if (url === "/api/stat-locks" && req.method === "POST") {
      // ~1 MB — stat-locks snapshots are a few KB
      readBody(req, res, 1_000_000, (body) => {
        try {
          JSON.parse(body); // validate
          writeAtomic(cfg.statLocks, body);
          res.statusCode = 204;
          res.end();
        } catch (err) {
          res.statusCode = 400;
          res.end(`invalid body: ${(err as Error).message}`);
        }
      });
      return true;
    }

    // --- captured user_item write-back (equip / unequip edits) ---
    // The renderer applies the core equipItem/unequipItem helpers against the
    // loaded game data and POSTs the FULL rewritten user_item.json here; the
    // server just validates + writes it (it has no game data to resolve slots).
    // Refused while the Steam plugin is loaded in a running game, so its next
    // /user/item snapshot (it rewrites user_item.json at the next lobby) can't
    // clobber the edit — moves made in-game reach the snapshot through the
    // equip journal instead. Not refused when a game update broke the capture:
    // nothing follows the game then.
    // Last moves made before the game closed may still wait in the journal: they
    // are folded first, and an edit computed on the snapshot from before them
    // (`If-Match`) is refused (412, the client reads again) — written, the next
    // fold would have replayed the whole journal over it.
    if (url === "/api/captured/user-item" && req.method === "POST") {
      res.setHeader("Content-Type", "application/json");
      // The plugin probe is async (tasklist): start it now, decide once the body is in.
      const live = steamPluginCapturing(captureOut).catch(() => false);
      // ~32 MB — a large account's user_item.json
      readBody(req, res, 32_000_000, (body) => void live.then((isLive) => {
        if (isLive) {
          res.statusCode = 409;
          res.end(JSON.stringify({ error: "The game is open: the app now follows in-game moves by itself; close it to apply a local-only edit" }));
          return;
        }
        try {
          const parsed = JSON.parse(body) as { ItemList?: unknown };
          if (!Array.isArray(parsed.ItemList)) throw new Error("missing ItemList[]");
          equipJournal.sync();
          const base = req.headers["if-match"];
          if (base !== undefined && base !== etagOf(join(captureOut, "user_item.json"))) {
            res.statusCode = 412;
            res.end(JSON.stringify({ error: "The captured snapshot changed meanwhile" }));
            return;
          }
          writeAtomic(join(captureOut, "user_item.json"), body);
          equipJournal.noteSnapshotWritten();
          dlog("capture", `user_item.json rewritten (${parsed.ItemList.length} items)`);
          res.statusCode = 204;
          res.end();
        } catch (err) {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: (err as Error).message }));
        }
      }));
      return true;
    }

    // --- a manual import (files the player picked) kept as the capture ---
    // `{ userItem, userChar? }`: written as the snapshots the app reads, so the
    // import is still there at the next launch and can be edited. Only into an
    // empty place: a captured inventory (or heroes, when the import brings some)
    // is never replaced, and not while the plugin is loaded in a running game.
    if (url === "/api/capture/import" && req.method === "POST") {
      res.setHeader("Content-Type", "application/json");
      const live = steamPluginLive(captureOut).catch(() => false);
      const refuse = (status: number, error: string) => { res.statusCode = status; res.end(JSON.stringify({ error })); };
      readBody(req, res, 64_000_000, (body) => void live.then((isLive) => {
        if (isLive) { refuse(409, "the game is open and will send its own capture"); return; }
        try {
          const { userItem, userChar } = JSON.parse(body) as { userItem?: { ItemList?: unknown }; userChar?: { CharList?: unknown } };
          if (!Array.isArray(userItem?.ItemList)) { refuse(400, "missing ItemList[]"); return; }
          if (userChar && !Array.isArray(userChar.CharList)) { refuse(400, "missing CharList[]"); return; }
          const item = join(captureOut, "user_item.json");
          const char = join(captureOut, "user_character.json");
          if (existsSync(item) || (userChar && existsSync(char))) {
            refuse(409, "the capture folder already holds an account (Settings › Data & updates can wipe it)");
            return;
          }
          mkdirSync(captureOut, { recursive: true });
          // The moves of an earlier session were never about this inventory:
          // kept, they would be replayed over it. Heroes and gold take theirs first.
          accountJournal.sync();
          rmSync(join(captureOut, EQUIP_JOURNAL), { force: true });
          if (userChar) writeAtomic(char, JSON.stringify(userChar));
          writeAtomic(item, JSON.stringify(userItem));
          writeAtomic(join(captureOut, ".captured"), new Date().toISOString());
          dlog("capture", `manual import kept (${userItem.ItemList.length} items)`);
          res.statusCode = 204;
          res.end();
        } catch (err) {
          const e = err as NodeJS.ErrnoException;
          if (e.code) dwarn("capture", "manual import not kept:", e.message);
          refuse(e.code ? 500 : 400, e.message);
        }
      }));
      return true;
    }

    // --- /img/* — bundled sprites → local checkout → disk cache → R2 bucket.
    // See img-cache.ts for the full cascade + the ui/effect→equipment alias. ---
    if (url.startsWith("/img/")) {
      void serveImg(req, res, url.slice("/img/".length), cfg.img).catch((err: unknown) => {
        dwarn("server", "serveImg failed:", err instanceof Error ? err.message : String(err));
        if (!res.headersSent) { res.statusCode = 500; res.end("image error"); }
      });
      return true;
    }

    // --- data mounts ---
    if (tryMount(req, res, url, "/gamedata/", cfg.derivedDir, "etag")) return true;
    // A missing captured JSON is a normal state (the user may never have hit an
    // optional endpoint like `/archive/info`); the renderer reads null as
    // "absent". Serve 200 null instead of letting tryMount 404 — otherwise it's
    // a red console error on every load.
    if (url.startsWith("/captured/") && url.endsWith(".json")) {
      const rel = safeDecode(url.slice("/captured/".length));
      if (rel === null) { res.statusCode = 400; res.end("bad path"); return true; }
      const file = resolveInside(captureOut, rel);
      if (file && !existsSync(file)) {
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.end("null");
        return true;
      }
    }
    if (tryMount(req, res, url, "/captured/", captureOut, "etag")) return true;

    // Any other `/api/*` is a typo or a removed route: answer it here, or the
    // caller's SPA fallback (server.ts in prod, Vite in dev) would serve
    // index.html with a 200 and the caller would get HTML instead of an error.
    if (url.startsWith("/api/")) {
      res.statusCode = 404;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ error: "unknown endpoint" }));
      return true;
    }

    return false;
  };
}
