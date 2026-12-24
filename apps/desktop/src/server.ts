/**
 * In-process HTTP server that hosts everything the renderer needs:
 *  - Built `apps/renderer/dist/*` at `/`
 *  - `/gamedata/*`  → DERIVED game data (data/derived in dev, bundled tree in prod)
 *  - `/captured/*`  → captured account JSON (.cache/capture-out in dev, userData in prod)
 *  - `/img/*`       → bundled sprites / disk cache / img.outerpedia.com (R2)
 *  - `/api/capture/{status,wipe}` → capture folder state / wipe
 *  - `/api/steam/{status,install,uninstall,launch}` → Steam source (BepInEx plugin)
 *  - `/api/stat-locks` GET/POST → stat regression locks
 *  - `/api/data/sync` POST, `/api/data/startup-sync` GET → game-data sync
 *
 * Everything but the renderer's own files is the shared API handler
 * (api-handler.ts) — the Vite dev middleware (apps/renderer/vite.config.ts)
 * mounts the same handler, so `npm run desktop:dev` and a packaged build
 * behave identically. ETag-based revalidation on data files keeps the
 * renderer fast after the first hit; images use a 1-day max-age.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { existsSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  BUNDLED_IMG,
  CAPTURE_OUT,
  CPU_CORES_FILE,
  DERIVED,
  IMG_CACHE_DIR,
  REPO_ROOT,
  REPO_SHA_STATE,
  IS_DEV,
  STAT_LOCKS,
  RENDERER_DIST,
  SCRATCH_DIR,
  STEAM_PLUGIN_DLL,
  findOuterpediaImagesDev,
} from "./paths.js";
import { createApiHandler, serveStatic } from "./api-handler.js";
import { createCpuCores } from "./cpu-cores.js";
import { resolveInside } from "./safe-path.js";
import { dlog, dwarn } from "./log.js";
import { getStatus as getUpdateStatus, triggerCheck as triggerUpdateCheck, installUpdate } from "./updater.js";

/**
 * Content-Security-Policy for the renderer document. The prod build ships only
 * external module scripts (no inline/eval — that's a dev-only Vite thing), so
 * `script-src 'self'` is safe and silences Electron's insecure-CSP warning for
 * good. No cross-origin hole: the fonts ship with the renderer (theme.css).
 *   - 'unsafe-inline' on styles covers React's `style={{…}}` attrs.
 *   - img-src is same-origin only: every image goes through the `/img/*`
 *     route (bundled/cache/R2 proxying happens server-side, img-cache.ts).
 *     data:/blob: cover canvas/capture-derived images.
 * Everything else (game data, captured JSON, reco/update APIs, the solver
 * worker) is same-origin and falls under 'self'.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'none'",
].join("; ");

/** The cores the window's process may use; main.ts gives it that process. */
export const cpuCores = createCpuCores({
  file: CPU_CORES_FILE,
  log: (line) => dlog("server", line),
  warn: (line) => dwarn("server", line),
});

/** The shared API (api-handler.ts) wired to the packaged paths and
 *  electron-updater. */
const api = createApiHandler({
  captureOut: CAPTURE_OUT,
  derivedDir: DERIVED,
  repoShaState: REPO_SHA_STATE,
  repoRoot: IS_DEV ? REPO_ROOT : null,
  statLocks: STAT_LOCKS,
  steamPluginDll: STEAM_PLUGIN_DLL,
  scratchDir: SCRATCH_DIR,
  img: {
    cacheDir: IMG_CACHE_DIR,
    bundledDir: BUNDLED_IMG,
    localCheckoutDir: IS_DEV ? findOuterpediaImagesDev() : null,
  },
  cpuCores,
  update: { status: getUpdateStatus, check: triggerUpdateCheck, install: installUpdate },
});

/** Request entry point. A synchronous throw in a route must not escape to
 *  Node's `uncaughtException` (Electron shows a crash dialog and the request
 *  hangs forever): answer 500 instead. */
export function handle(req: IncomingMessage, res: ServerResponse): void {
  try {
    route(req, res);
  } catch (err) {
    dwarn("server", "request failed:", err instanceof Error ? err.message : String(err));
    if (!res.headersSent) res.statusCode = 500;
    res.end();
  }
}

function route(req: IncomingMessage, res: ServerResponse): void {
  if (api(req, res)) return;
  const url = (req.url ?? "/").split("?")[0]!;

  // --- renderer (built Vite dist) ---
  // SPA fallback: any unknown path serves index.html so client-side state
  // (currently tab name in usePersistedState) survives a hard reload.
  // Lock down the renderer document (the only thing CSP governs) on both the
  // direct and the fallback index.html serves.
  const headersFor = (file: string): Record<string, string> => (file.endsWith(".html") ? { "Content-Security-Policy": CSP } : {});
  const stripped = url === "/" ? "/index.html" : url;
  const file = resolveInside(RENDERER_DIST, stripped);
  if (file && existsSync(file) && statSync(file).isFile()) {
    serveStatic(req, res, file, "etag", headersFor(file));
    return;
  }
  const index = join(RENDERER_DIST, "index.html");
  serveStatic(req, res, index, "etag", headersFor(index));
}

/** The embedded HTTP server's fixed port. The renderer's URL
 *  (`http://127.0.0.1:<APP_PORT>/`) must not change between launches:
 *  localStorage (builds, teams, Worklist, `gs.onboarding.done`…) belongs to
 *  it. Refused (taken, or reserved by Windows) → port-conflict.ts asks. */
export const APP_PORT = 17891;

/** Start the HTTP server on `127.0.0.1:<port>` (0 = any free one, for the
 *  tests). Resolves with the port so the caller can load the page; rejects
 *  with the listen error (its `code` says why). */
export function startServer(port: number = APP_PORT): Promise<{ port: number; server: Server }> {
  return new Promise((resolve, reject) => {
    mkdirSync(CAPTURE_OUT, { recursive: true });
    const server = createServer(handle);
    server.once("error", (err) => {
      dwarn("server", "listen failed:", err.message);
      reject(err);
    });
    server.listen(port, "127.0.0.1", () => {
      const addr = server.address();
      if (addr && typeof addr === "object") {
        dlog("server", `listening on 127.0.0.1:${addr.port}`);
        resolve({ port: addr.port, server });
      } else reject(new Error("failed to bind"));
    });
  });
}
