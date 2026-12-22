# Architecture

## Overview

Four layers, connected by plain JSON:

```
 Steam client (game) ─BepInEx─▶ tools/capture-steam (plugin) ─JSON─▶ packages/core ─▶ apps/renderer ◀─hosts─ apps/desktop
   account data                  copies decoded JSON as it flows      parse + score + solve     UI         Electron shell
```

The plugin is the only capture source; the renderer can also import the same JSON files picked
by hand (manual import).

- **tools/capture-steam** — the capture source: a BepInEx plugin the app installs into the
  Steam game folder (`/api/steam/install`). It hooks the game's own HTTP layer and writes
  `user_item.json` / `user_character.json` / … into the capture folder while you
  play — no root, no proxy, no certificate. See [tools/capture-steam/README.md](../tools/capture-steam/README.md).
  What the app knows of the Steam client (appid, exe, Steam roots, the pinned BepInEx release and its
  SHA-256) comes from outerpedia's `data/curated/game-client.json`, copied as
  `apps/desktop/src/game-client.json`, bundled into each build and refreshed by `npm run data:sync` (its `bepinex` block excepted: changed by hand only, `scripts/bepinex-pin.mjs`)
  (also run daily by `.github/workflows/data-sync.yml`, see below).
  Everything OS-specific in that flow (Steam roots, the game's process, launching it, unzipping
  BepInEx, how a path reads from inside the game) sits behind `apps/desktop/src/platform.ts`:
  `win32` (registry, `tasklist.exe`, `cmd.exe`, PowerShell) and `linux` — native Steam running
  the Windows build under **Proton**: Steam roots under `HOME` (native, `~/.steam`, Flatpak), the
  game found as the Wine process carrying `OUTERPLANE.exe` in `/proc/<pid>/cmdline`, the plugin
  heartbeat matched by start time (Wine's pids aren't Linux pids), `xdg-open steam://…`,
  `unzip`, and the plugin's `OutDir` written as Wine reads it (`Z:\home\…`). BepInEx's
  `winhttp.dll` proxy only loads with the Steam launch option `WINEDLLOVERRIDES="winhttp=n,b" %command%`:
  the status reads it from `userdata/<id>/config/localconfig.vdf` and Settings → Setup shows the
  line to paste when it's missing.
- **packages/core** — pure TypeScript, no DOM, no Node APIs. The brain: wire types,
  parser (wire → domain model), stat resolution, character stat composition. Reusable
  from a Web Worker, a CLI, or the desktop shell. (The combination solver itself lives
  in `apps/renderer/src/lib/solver/`, not in core.)
- **apps/renderer** — Vite + React. Loads the JSON, drives the engine, renders results.
  Screens: **Heroes** (equipped/composed roster + Optimize→, the landing tab; a click on a gear
  slot equips or takes off a piece, `screens/heroes/SlotPicker.tsx`; with
  Gear, it shows the first-capture steps, `screens/FirstCapture.tsx`, until a snapshot
  imports), **Gear** (`screens/gear/GearScreen.tsx`, three views: **Overview** — the account
  dashboard + gear-quality distribution, `screens/gear/OverviewView.tsx` and
  `screens/gear/overview/`, its numbers computed by the pure `lib/gear/overviewStats.ts` —,
  **Pieces** — table + per-piece detail, `screens/inventory/` — and **Scrap** — the same
  screen on a list of filter rules, the grid showing the union (`lib/inventory/scrapRules.ts`),
  opened on one rule per Scrap default filter set — "Scrap 5★" and "Scrap 6★" unless the user picks
  others with Use for Scrap — with the Scrap value card),
  **Presets** (the in-game equipment presets — wearers, a reference hero and its associated
  heroes, the preset scored on each with the EE gems proposed for them, "+ Worklist" per hero;
  under them the local presets kept in GS only (`lib/storage/localPresets.ts`);
  nothing written to the game, `screens/presets/` over the pure `lib/presets/`),
  **Optimizer** (the solver — `screens/builder/`: one module per panel, the solve state in the
  `useSolverSession` hook), **Teams** (one team per fight: 1 to 4 heroes in order, each with
  their own filters and retained build, member N solved on the whole inventory minus the
  never-use pieces and the builds of members 1..N-1 — `screens/teams/` over the pure
  `lib/teams/`, stored in `lib/storage/teams.ts`; a member's "Optimize →" opens the Optimizer in
  team context, "Build team" rebuilds every member in order, "+ Worklist" queues the team's fresh builds), **Worklist** (cross-hero queue of gear changes — the Optimizer's
  "+ Worklist" pushes a build's per-slot diff here as a checklist, `equipPieces` applies it
  locally), plus a tabbed **Settings** modal (`design/settings/`, one pane per file: Setup, Data &
  updates — with the update center —, Solver, Display, Backup, Advanced). The piece
  card (`design/GearCard.tsx`) is shared by Gear, the Heroes / Presets hover tooltips and the
  Optimizer's result cards.
  Heavy solves fan out across a **pool of Web Workers** (size = `hardwareConcurrency - 1`,
  override `gs.solver.workerCount` clamped to the core count, hard cap 64 — one rule,
  `clampWorkerCount`) that import the pure engine modules in
  `apps/renderer/src/lib/solver/`. See [solver.md](solver.md) for the solver pipeline + UI
  panels, and [reference.md](reference.md) for the full formula + data-pipeline reference.
- **apps/desktop** — Electron shell that hosts the renderer. `main.ts` installs a minimal
  application menu (`menu.ts`: File / View / Help, no reload accelerator so Ctrl+R / F5 can't kill
  a running solve) and boots a local
  server (`server.ts`) that serves the derived data (in prod the writable cache
  `<userData>/outerpedia-cache/derived`, seeded from the bundled `data/derived`) + the capture output, exposes the
  capture HTTP endpoints (`/api/capture/{status,wipe}` and `/api/steam/*` for the plugin via
  `steam-capture.ts` — there is no Electron IPC/preload, the renderer talks plain HTTP), and accepts a `POST /api/captured/user-item` write-back (the renderer
  rewrites the captured snapshot for equip/unequip edits — the transform itself lives in core,
  so the server stays a dumb writer); in dev the Vite middleware covers the same role. At launch it
  **syncs the derived game data from the public `Sevih/outerpedia` repo** (`data-sync.ts`
  dual-mode checkout/repo, SHA-gated download of the 22 `data/generated/solver/*.json`
  artifacts emitted by outerpedia's datagen, `items.json` optional until published ; shared `/img/*` handler `img-cache.ts`
  cascading bundled sprites→checkout→disk cache→R2 bucket `img.outerpedia.com`, a cache entry
  older than 7 days served then revalidated in the background) so the
  app follows game patches **without a new build**.
  Between releases, `.github/workflows/data-sync.yml` runs the same `data/sync.mjs` every day
  against a fresh checkout of the public `Sevih/outerpedia` and, when `data/derived` or
  `game-client.json` changed, runs typecheck and tests, then commits the new tables and pushes
  them straight to `main` (no PR, nothing released from there) so the committed mirror doesn't
  lag behind a game patch. The packaged app doesn't wait for that commit: it already follows
  outerpedia at runtime (REPO mode above).
  Packaging is live: `scripts/release.mjs` refreshes `data/derived`, runs typecheck, tests and
  lint against it (a failure stops before anything is published and reverts the version bump and
  the stamped journals), then builds and publishes the Windows installer (NSIS) and the Linux
  AppImage to the same release via electron-builder (`--win --linux --publish always`,
  `extraResources` for `data/`; `latest.yml` and `latest-linux.yml`, both SHA-256 in the notes),
  and packaged builds auto-update in production (`updater.ts` / `setupAutoUpdate`). An AppImage
  updates itself only when started from its file (`APPIMAGE`) in a writable folder; otherwise the
  update card (Settings › Data & updates) goes "manual" with the reason (`appImageUpdateBlocker`).
  The installer bundles the
  plugin DLL (`resources/capture-steam`, rebuilt at every release by `scripts/fetch-binaries.mjs`,
  which refuses a DLL whose version differs from `Plugin.Version`); BepInEx itself is
  downloaded, checksum-verified, when the plugin is installed. At launch `legacy-cleanup.ts`
  deletes what the former emulator source left in `<userData>` (`capture-ca/` with its private
  key, `bin/mitmproxy/`, `manual-device.json`, the pipeline's files in `capture-out/`).

## Why this split

- The risky/fragile part (capture) is isolated; if the game changes its protocol only
  `tools/capture-steam` is affected — the engine and UI only read the JSON files it writes
  (or that the user imports by hand).
- The engine is testable in isolation and portable — it already backs both the web
  renderer and the Electron desktop shell without a rewrite.
- The UI stays thin.

## Data flow inside core

```
RawUserItem (raw.ts)
   └─ parseInventory() ──▶ Inventory { gear: GearPiece[], characters: Character[] }  (types.ts)
                              ├─ stat resolution via stats.ts (OptionID → value)
                              └─ equipment meta via gamedata.ts (slot/set/rarity/main/passive)

Inventory + filters + hero
   └─ apps/renderer/src/lib/solver/orchestrator.ts (main thread, fan-out)
        └─ apps/renderer/src/workers/solver.worker.ts × W (fan-in top-K → merged top-N)
             └─ apps/renderer/src/lib/solver/engine.ts (pure compute: precomputeContext on the main thread, then solveChunk + finalizeBuilds in the workers)
                  ├─ composeBuild.ts (computeFinalStats; typed buckets + finalStatsFromBucketArray in the hot loop, mirror in-game CalcFinalStat)
                  ├─ solver/cp.ts (calcBattlePower, mirror in-game CalcBattlePower)
                  ├─ solver/ratings.ts (8 cheap ratings + Score)
                  └─ solver/gems.ts (gem sub-solver greedy)
```

## Open dependencies

- **Engine vs UI boundary** : engine modules under `apps/renderer/src/lib/solver/` are pure
  TS (no React, no DOM) so the worker bundle stays light and the modules are testable
  standalone. `composeBuild.ts` lives one folder up because it's shared between BuildsScreen
  and the solver.
- **Stat regression locks** : `data/stat-locks.json` snapshots per-hero final stats — any
  change to `compose-stats.ts` / `composeBuild.ts` must keep these green.
