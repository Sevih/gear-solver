/**
 * Electron main process — gear-solver desktop shell.
 *
 * Dev (`npm run desktop:dev`):
 *   The Vite dev server on :5173 already hosts the renderer + `/api/*`
 *   middleware, so we just point the window at it and get free HMR.
 *
 * Prod (packaged build):
 *   Vite is no longer running, so we boot an in-process HTTP server
 *   (see server.ts) that mirrors every endpoint the renderer expects —
 *   `/api/*`, `/gamedata/*`, `/captured/*`, `/img/*` (disk cache +
 *   GitHub CDN), plus serving the built `apps/renderer/dist`. The window is
 *   then loaded against that local server's fixed 127.0.0.1 port.
 *   Game data syncs in the background once the window is up (startup.ts).
 */
import { app, BrowserWindow, dialog, Menu, shell } from "electron";
import type { Server } from "node:http";
import { cpSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { freemem } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { writeAtomic } from "./atomic-write.js";
import { APP_PORT, cpuCores, startServer } from "./server.js";
import { startOnPort } from "./port-conflict.js";
import { setupAutoUpdate } from "./updater.js";
import { dlog, dwarn, logToFile } from "./log.js";
import { syncGameData } from "./data-sync.js";
import { BUNDLED_DERIVED, CACHE_ROOT, CAPTURE_OUT, DERIVED, IMG_CACHE_DIR, REPO_ROOT, REPO_SHA_STATE } from "./paths.js";
import { getCurrentRef, readShaState, setCurrentRef } from "./repo-source.js";
import { prefetchImages } from "./img-cache.js";
import { runStartup } from "./startup.js";
import { removeEmulatorLeftovers } from "./legacy-cleanup.js";
import { appMenuTemplate } from "./menu.js";
import { childGoneLine, watchWindow } from "./crash-watch.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

const IS_DEV = !app.isPackaged;
const DEV_URL = process.env.GEAR_SOLVER_DEV_URL ?? "http://localhost:5173";

/** `main.log` lives here in the packaged app, which has no console. */
const LOGS_DIR = join(app.getPath("userData"), "logs");
if (!IS_DEV) logToFile(LOGS_DIR);
// Says it, then lets Electron show its own error as before.
process.on("uncaughtExceptionMonitor", (err) => dwarn("server", "uncaught:", err));

let httpServer: Server | null = null;

/** Warm the disk image cache with the equipment-icon subset the freshly-synced
 *  derived data references (item art + unique-option / set badges + gem
 *  sprites). Runs at most once per derived-data hash (guarded by a marker
 *  file, written only when no image failed to download — an offline launch
 *  retries at the next one), in the background, and is fully best-effort.
 *  Character art is intentionally left on-demand. */
async function warmImageCache(): Promise<void> {
  let hash: string | null;
  const rels = new Set<string>();
  try {
    hash = (JSON.parse(readFileSync(join(DERIVED, "version.json"), "utf-8")) as { hash?: string }).hash ?? null;
    const equipment = JSON.parse(readFileSync(join(DERIVED, "equipment.json"), "utf-8")) as
      Record<string, { image?: string | null; effectIcon?: string | null; armorSetIcon?: string | null }>;
    for (const e of Object.values(equipment)) {
      if (e.image) rels.add(`equipment/${e.image}.webp`);
      if (e.effectIcon) rels.add(`equipment/${e.effectIcon}.webp`);
      if (e.armorSetIcon) rels.add(`equipment/${e.armorSetIcon}.webp`);
    }
    const gems = JSON.parse(readFileSync(join(DERIVED, "gems.json"), "utf-8")) as
      Record<string, { type?: string; level?: number }>;
    for (const g of Object.values(gems)) {
      if (g.type && g.level) rels.add(`items/TI_GEM_${g.type}_${g.level}.webp`);
    }
  } catch { return; } // no derived yet — on-demand fetching still works
  if (!hash || rels.size === 0) return;
  const marker = join(CACHE_ROOT, "prefetch.json");
  try {
    if (existsSync(marker) && (JSON.parse(readFileSync(marker, "utf-8")) as { hash?: string }).hash === hash) return;
  } catch { /* corrupt marker → re-prefetch */ }
  const { cached: n, failed } = await prefetchImages(IMG_CACHE_DIR, [...rels], 6);
  dlog("server", `image prefetch: ${n}/${rels.size} cached @ data ${hash}${failed ? `, ${failed} failed (retried next launch)` : ""}`);
  if (failed > 0) return;
  try { writeAtomic(marker, JSON.stringify({ hash, count: n, of: rels.size })); } catch { /* best-effort */ }
}

/** Help › About: app, Electron and Chromium versions. */
function showAbout(): void {
  void dialog.showMessageBox({
    type: "info",
    title: "gear-solver",
    message: `gear-solver ${app.getVersion()}\nElectron ${process.versions.electron}\nChromium ${process.versions.chrome}`,
    buttons: ["OK"],
  });
}

async function createWindow(): Promise<void> {
  // In dev `electron.exe` runs unbranded — pass the bundled icon explicitly so
  // the window title bar + taskbar entry at least show the right artwork
  // (electron.exe itself stays default; only the packaged build can swap that).
  // In prod the .exe metadata already carries the icon via electron-builder.
  // Linux windows take a PNG (used only when build/icon.png exists).
  const iconPath = join(__dirname, "..", "build", process.platform === "linux" ? "icon.png" : "icon.ico");
  const win = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1100,
    minHeight: 720,
    backgroundColor: "#0a0a0a",
    autoHideMenuBar: true,
    icon: existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // A window that dies once loaded. One that dies while loading rejects
  // `loadURL` first: the startup catch below reports it and quits the app.
  watchWindow(win, {
    warn: (line) => dwarn("server", line),
    memory: () => {
      if (win.isDestroyed()) return null;
      const pid = win.webContents.getOSProcessId();
      const metric = app.getAppMetrics().find((m) => m.pid === pid);
      if (!metric) return null;
      const { memory } = metric;
      return { used: memory.workingSetSize / 1024, ...(metric.cpu.cumulativeCPUUsage != null ? { cpu: metric.cpu.cumulativeCPUUsage } : {}), ...(memory.privateBytes ? { committed: memory.privateBytes / 1024 } : {}), free: freemem() / 1024 ** 2 };
    },
    ask: (options) => dialog.showMessageBox(win, options).then((r) => r.response),
    offerCores: () => cpuCores.canOffer(),
  });
  win.webContents.on("render-process-gone", () => cpuCores.windowGone());
  // At each navigation, so a window reloaded after a crash, in a new process,
  // is held on the chosen cores again.
  win.webContents.on("did-navigate", () => cpuCores.window(win.webContents.getOSProcessId()));

  if (IS_DEV) {
    await win.loadURL(DEV_URL);
    win.webContents.openDevTools({ mode: "detach" });
  } else {
    const started = await startOnPort({
      port: APP_PORT,
      start: () => startServer(),
      ask: (options) => dialog.showMessageBox(win, options).then((r) => r.response),
    });
    if (!started) { app.quit(); return; }
    const { port, server } = started;
    httpServer = server;
    await win.loadURL(`http://127.0.0.1:${port}/`);
  }
}

// Single-instance lock — second launch focuses the existing window and
// exits, so two instances never race for the fixed HTTP port (and the user
// never wonders why "the new launch is empty"). The first instance owns
// the lock; the second falls through to app.quit() immediately.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(async () => {
    dlog("server", `app ready — ${app.getVersion()}, Electron ${process.versions.electron}, ${process.platform}, ${IS_DEV ? "dev (Vite)" : "prod (embedded server)"}`);
    // Replaces Electron's default menu, so its Reload / Force reload
    // accelerators (Ctrl+R, F5) no longer reload the window and kill a
    // running solve. The bar stays hidden (autoHideMenuBar) until Alt; its
    // shortcuts work regardless.
    Menu.setApplicationMenu(Menu.buildFromTemplate(appMenuTemplate({
      version: app.getVersion(),
      isDev: IS_DEV,
      openExternal: (u) => void shell.openExternal(u),
      showAbout,
      openLogs: () => { mkdirSync(LOGS_DIR, { recursive: true }); void shell.openPath(LOGS_DIR); },
    })));
    // The emulator capture source is gone: drop what it left in userData (its
    // CA with the private key, mitmdump, …). No-op once done.
    for (const p of removeEmulatorLeftovers(app.getPath("userData"), CAPTURE_OUT)) dlog("server", `removed emulator leftover ${p}`);
    // Prod first-launch seed: copy the bundled derived tree into the writable
    // cache so the renderer has working data before any network round-trip.
    if (!IS_DEV && !existsSync(join(DERIVED, "characters.json")) && existsSync(BUNDLED_DERIVED)) {
      try { cpSync(BUNDLED_DERIVED, DERIVED, { recursive: true }); dlog("server", "seeded derived from bundle"); }
      catch (err) { dwarn("server", "derived seed failed:", err instanceof Error ? err.message : String(err)); }
    }
    // Seed the data-SHA display from the last sync before serving anything.
    setCurrentRef(readShaState(REPO_SHA_STATE)?.sha ?? "main");
    // Refresh game data: checkout copy (dev) or SHA-gated CDN download (prod).
    // Prod opens the window first and syncs in the background — the renderer
    // polls /api/data/startup-sync and re-imports on new data (startup.ts).
    // Never fatal.
    await runStartup({
      isDev: IS_DEV,
      sync: () => syncGameData({ derivedDir: DERIVED, shaStateFile: REPO_SHA_STATE, force: false, repoRoot: IS_DEV ? REPO_ROOT : null })
        .catch((err: unknown) => { dwarn("server", "data sync failed:", err instanceof Error ? err.message : String(err)); throw err; }),
      afterSync: (r) => {
        if (r) dlog("server", `data sync: ${r.status} — ${r.message}`);
        // Re-pin to the SHA we just synced so Settings › Data & updates shows the snapshot.
        setCurrentRef(readShaState(REPO_SHA_STATE)?.sha ?? getCurrentRef());
        // Background: warm the small UI/equipment image subset once per repo
        // update (prod only — dev serves from the checkout). Best-effort.
        if (!IS_DEV) void warmImageCache();
      },
      createWindow,
      afterWindow: () => setupAutoUpdate(IS_DEV),
    });
  }).catch((err: unknown) => {
    // Without this, a failed startServer() bind or loadURL() rejects
    // unhandled and the user is left staring at a blank window with no clue.
    const msg = err instanceof Error ? err.message : String(err);
    dwarn("server", "startup failed:", err);
    dialog.showErrorBox("Outerpedia Gear Solver — startup failed", msg);
    app.quit();
  });

  // GPU, network, audio…: Chromium restarts them by itself, the line is enough.
  app.on("child-process-gone", (_e, details) => {
    const line = childGoneLine(details);
    if (line) dwarn("server", line);
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow();
  });
}

// On quit: close the embedded HTTP server.
app.on("before-quit", () => {
  if (httpServer) { httpServer.close(); httpServer = null; }
});
